import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Prisma, Tenant, WaOutbox, WaSession } from '@prisma/client';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { OpenWAProvider, WhatsAppError, type OpenWASessionInfo } from '@pedidos/whatsapp';
import {
  DEFAULT_WA_TEMPLATES,
  WA_EVENTS,
  normalizePhoneE164,
  whatsappTemplateSchema,
  type WaEvent,
} from '@pedidos/shared';
import { getConfig } from '../config';
import { OutboxQueueService } from '../notifications/outbox-queue.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolveTenantAccess } from '../tenants/tenant-access';

const QR_TTL_MS = 60_000;
const OUTBOX_STATUSES = ['pending', 'processing', 'sent', 'failed', 'dead', 'cancelled'];
const RETRYABLE_STATUSES = ['failed', 'dead'];
const SESSION_STATUSES = ['creating', 'awaiting_qr', 'connected', 'disconnected', 'error', 'suspended'];

export interface WhatsappStatus {
  sessionId: string | null;
  connected: boolean;
  status: string;
  phone: string | null;
  qrCode: string | null;
  qrExpiresAt: string | null;
}

export interface WaSessionView {
  id: string;
  status: string;
  phoneE164: string | null;
  lastError: string | null;
  lastSeenAt: string | null;
  connectedAt: string | null;
  qrExpiresAt: string | null;
  createdAt: string;
}

export interface OutboxView {
  id: string;
  orderId: string | null;
  event: string;
  toPhoneE164: string;
  body: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  providerMessageId: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface OutboxQuery {
  status?: string;
  orderId?: string;
  limit?: string;
}

export interface TemplateView {
  event: WaEvent;
  body: string;
  enabled: boolean;
  custom: boolean;
}

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: OutboxQueueService,
  ) {}

  // ── Sesiones ─────────────────────────────────────────────────────────────

  /** Estado de la última sesión WhatsApp del negocio (tolerante a caídas de OpenWA). */
  async status(userId: string, tenantId: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId);
    const wa = await this.latestSession(tenantId);
    if (!wa) return this.emptyStatus();
    try {
      const provider = this.provider();
      const remote = await this.findRemoteByName(provider, wa.providerSessionName);
      if (!remote) {
        const updated = await this.prisma.waSession.update({
          where: { id: wa.id },
          data: { status: 'disconnected', qrExpiresAt: null, lastSeenAt: new Date() },
        });
        return this.localView(updated);
      }
      await this.syncLocal(wa.id, remote);
      return this.toView(wa, remote, null, null);
    } catch (err) {
      if (err instanceof ServiceUnavailableException || err instanceof WhatsAppError) {
        return this.localView(wa);
      }
      throw err;
    }
  }

  /** Lista las sesiones del negocio (sin exponer nombres internos de OpenWA). */
  async listSessions(userId: string, tenantId: string): Promise<WaSessionView[]> {
    await this.requireMembership(userId, tenantId);
    const rows = await this.prisma.waSession.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((s) => this.sessionView(s));
  }

  /** Crea (o reutiliza) la sesión del negocio y devuelve el QR vigente. */
  async connect(userId: string, tenantId: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    let wa = await this.latestSession(tenantId);
    if (!wa) {
      const existingSessions = await this.prisma.waSession.count({ where: { tenantId } });
      if (existingSessions >= tenant.plan.maxWaSessions) {
        throw new ForbiddenException(
          `Tu plan ${tenant.plan.name} permite hasta ${tenant.plan.maxWaSessions} sesión(es) de WhatsApp. Mejora tu plan para conectar más.`,
        );
      }
      wa = await this.prisma.waSession.create({
        data: {
          tenantId,
          provider: 'openwa',
          providerSessionName: sessionName(tenant),
          status: 'creating',
        },
      });
    }
    const { status } = await this.beginLink(wa);
    return status;
  }

  /** Consulta el QR vigente de una sesión (poll cada 3–5 s desde el panel). */
  async getQr(userId: string, tenantId: string, sid: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin']);
    const wa = await this.findSession(tenantId, sid);
    const provider = this.provider();
    const remote = await this.findRemoteByName(provider, wa.providerSessionName);
    if (!remote) {
      const updated = await this.prisma.waSession.update({
        where: { id: wa.id },
        data: { status: 'disconnected', qrExpiresAt: null },
      });
      return this.localView(updated);
    }
    if (remote.status === 'connected') {
      await this.syncLocal(wa.id, remote);
      return this.toView(wa, remote, null, null);
    }
    const { qrCode, expiresAt } = await this.fetchQr(provider, remote.id, wa.qrExpiresAt);
    const merged: OpenWASessionInfo = {
      ...remote,
      status: qrCode ? 'awaiting_qr' : remote.status,
      ...(remote.phoneE164 ? { phoneE164: remote.phoneE164 } : {}),
    };
    await this.syncLocal(wa.id, merged, expiresAt);
    return this.toView(wa, merged, qrCode, expiresAt);
  }

  /** Reinicia el flujo de vinculación para generar un QR nuevo. */
  async reconnect(userId: string, tenantId: string, sid: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const wa = await this.findSession(tenantId, sid);
    const provider = this.provider();
    const remote = await this.findRemoteByName(provider, wa.providerSessionName);
    if (remote?.status === 'connected') {
      await this.syncLocal(wa.id, remote);
      return this.toView(wa, remote, null, null);
    }
    if (remote) {
      try {
        await provider.stop(remote.id);
      } catch (err) {
        if (!(err instanceof WhatsAppError)) throw err;
      }
    }
    const { status } = await this.beginLink(wa);
    return status;
  }

  /** Cierra sesión en WhatsApp (desvincula el teléfono). */
  async logout(userId: string, tenantId: string, sid: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const wa = await this.findSession(tenantId, sid);
    const provider = this.provider();
    const remote = await this.findRemoteByName(provider, wa.providerSessionName);
    if (remote) {
      try {
        await provider.logout(remote.id);
      } catch (err) {
        // Si OpenWA ya no la tiene o falla, igualmente desconectamos en local.
        this.logger.warn(
          `No se pudo hacer logout remoto de WhatsApp (${wa.id}): ${err instanceof Error ? err.message : err}`,
        );
      }
    }
    const updated = await this.prisma.waSession.update({
      where: { id: wa.id },
      data: { status: 'disconnected', phoneE164: null, qrExpiresAt: null, lastError: null },
    });
    return this.localView(updated);
  }

  /** Elimina la sesión del negocio y cancela sus mensajes pendientes. */
  async remove(userId: string, tenantId: string, sid: string): Promise<{ ok: true }> {
    await this.requireMembership(userId, tenantId, ['owner'], true);
    const wa = await this.findSession(tenantId, sid);
    try {
      const provider = this.provider();
      const remote = await this.findRemoteByName(provider, wa.providerSessionName);
      if (remote) {
        await provider.logout(remote.id).catch(() => undefined);
        await provider.deleteSession(remote.id);
      }
    } catch (err) {
      this.logger.warn(
        `No se pudo limpiar la sesión remota de WhatsApp: ${err instanceof Error ? err.message : err}`,
      );
    }
    await this.prisma.waOutbox.updateMany({
      where: { waSessionId: wa.id, status: { in: ['pending', 'processing'] } },
      data: { status: 'cancelled', lastError: 'Sesión de WhatsApp eliminada.' },
    });
    await this.prisma.waSession.delete({ where: { id: wa.id } });
    return { ok: true };
  }

  /** Legacy (UI anterior): detiene la sesión sin desvincular el teléfono. */
  async close(userId: string, tenantId: string): Promise<{ ok: true }> {
    await this.requireMembership(userId, tenantId, ['owner'], true);
    await this.stopForTenant(tenantId);
    return { ok: true };
  }

  /** Detiene las sesiones en OpenWA y las marca desconectadas (suspensión de plataforma). */
  async stopForTenant(tenantId: string): Promise<void> {
    const sessions = await this.prisma.waSession.findMany({ where: { tenantId } });
    if (sessions.length === 0) return;
    let provider: OpenWAProvider | null = null;
    try {
      provider = this.provider();
    } catch {
      provider = null;
    }
    for (const wa of sessions) {
      if (provider) {
        try {
          const remote = await this.findRemoteByName(provider, wa.providerSessionName);
          if (remote) await provider.stop(remote.id);
        } catch (err) {
          this.logger.warn(
            `No se pudo detener la sesión WhatsApp ${wa.id}: ${err instanceof Error ? err.message : err}`,
          );
        }
      }
      await this.prisma.waSession.update({
        where: { id: wa.id },
        data: { status: 'disconnected', qrExpiresAt: null },
      });
    }
  }

  /**
   * Elimina las sesiones remotas del negocio en OpenWA antes de borrarlo en la
   * base (limpieza de plataforma). Tolera fallos de OpenWA: nunca impide borrar
   * los datos locales. Devuelve cuántas sesiones remotas se eliminaron.
   */
  async deleteForTenant(tenantId: string): Promise<{ remoteCleaned: number }> {
    const sessions = await this.prisma.waSession.findMany({ where: { tenantId } });
    if (sessions.length === 0) return { remoteCleaned: 0 };
    let provider: OpenWAProvider | null = null;
    try {
      provider = this.provider();
    } catch {
      provider = null;
    }
    let remoteCleaned = 0;
    if (!provider) return { remoteCleaned };
    for (const wa of sessions) {
      try {
        const remote = await this.findRemoteByName(provider, wa.providerSessionName);
        if (!remote) continue;
        await provider.logout(remote.id).catch(() => undefined);
        await provider.deleteSession(remote.id);
        remoteCleaned += 1;
      } catch (err) {
        this.logger.warn(
          `No se pudo eliminar la sesión remota de WhatsApp ${wa.id}: ${err instanceof Error ? err.message : err}`,
        );
      }
    }
    return { remoteCleaned };
  }

  // ── Outbox ───────────────────────────────────────────────────────────────

  /** Últimos mensajes encolados/enviados del negocio (con filtro opcional de estado/pedido). */
  async listOutbox(userId: string, tenantId: string, query: OutboxQuery = {}): Promise<OutboxView[]> {
    await this.requireMembership(userId, tenantId);
    const where: Prisma.WaOutboxWhereInput = { tenantId };
    if (query.status) {
      const statuses = query.status
        .split(',')
        .map((s) => s.trim())
        .filter((s) => OUTBOX_STATUSES.includes(s));
      if (statuses.length === 0) throw new BadRequestException('Estado de mensaje inválido.');
      where.status = { in: statuses };
    }
    if (query.orderId) where.orderId = query.orderId;
    const parsedLimit = Number(query.limit);
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, Math.trunc(parsedLimit))) : 20;
    const rows = await this.prisma.waOutbox.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((row) => this.outboxView(row));
  }

  /** Reencola un mensaje fallido o descartado (auditado). */
  async retryOutbox(userId: string, tenantId: string, outboxId: string): Promise<{ ok: true; id: string; status: string }> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const row = await this.prisma.waOutbox.findFirst({ where: { id: outboxId, tenantId } });
    if (!row) throw new NotFoundException('Mensaje no encontrado.');
    if (!RETRYABLE_STATUSES.includes(row.status)) {
      throw new BadRequestException('Solo se pueden reintentar mensajes fallidos o descartados.');
    }
    const nextAttemptAt = new Date();
    await this.prisma.waOutbox.update({
      where: { id: row.id },
      data: {
        status: 'pending',
        attempts: 0,
        nextAttemptAt,
        lastError: null,
        lockedAt: null,
      },
    });
    await this.queue.enqueue(row.id, nextAttemptAt);
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorType: 'user',
        actorUserId: userId,
        action: 'outbox.retry',
        entityType: 'wa_outbox',
        entityId: row.id,
        metadata: { previousStatus: row.status, event: row.event, orderId: row.orderId },
      },
    });
    return { ok: true, id: row.id, status: 'pending' };
  }

  /** Encola un mensaje de prueba a un número indicado. */
  async testMessage(
    userId: string,
    tenantId: string,
    sid: string,
    input: unknown,
  ): Promise<{ ok: true; id: string }> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const wa = await this.findSession(tenantId, sid);
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    const to = typeof raw.to === 'string' ? normalizePhoneE164(raw.to, tenant.countryCode) : null;
    if (!to) throw new BadRequestException('Indica un número de teléfono válido.');
    const text =
      typeof raw.text === 'string' && raw.text.trim()
        ? raw.text.trim().slice(0, 1000)
        : 'Mensaje de prueba de Control de Pedidos.';
    const row = await this.prisma.waOutbox.create({
      data: {
        tenantId,
        waSessionId: wa.id,
        event: 'test',
        toPhoneE164: to,
        body: text,
        idempotencyKey: `test:${randomUUID()}`,
      },
    });
    await this.queue.enqueue(row.id, row.nextAttemptAt);
    return { ok: true, id: row.id };
  }

  // ── Webhook OpenWA ───────────────────────────────────────────────────────

  /**
   * Webhook firmado e idempotente de OpenWA. Contrato real:
   * cabeceras `X-OpenWA-Signature: sha256=<hex>`, `X-OpenWA-Event`,
   * `X-OpenWA-Idempotency-Key`; cuerpo `{ event, timestamp, sessionId,
   * idempotencyKey, deliveryId, data }`.
   */
  async handleWebhook(
    body: unknown,
    signature: string,
    rawBody?: string,
    idempotencyKeyHeader?: string,
    eventHeader?: string,
  ): Promise<{ ok: true; verified: boolean; duplicate?: boolean }> {
    let payload: Record<string, unknown>;
    if (typeof body === 'string') {
      try {
        const parsed: unknown = JSON.parse(body);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new BadRequestException('Cuerpo de webhook inválido.');
        }
        payload = parsed as Record<string, unknown>;
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException('Cuerpo de webhook inválido.');
      }
    } else if (body && typeof body === 'object' && !Array.isArray(body)) {
      payload = body as Record<string, unknown>;
    } else {
      throw new BadRequestException('Cuerpo de webhook inválido.');
    }

    const raw = rawBody ?? (typeof body === 'string' ? body : JSON.stringify(body ?? {}));
    const secret = getConfig().OPENWA_WEBHOOK_SECRET;
    if (!verifyOpenwaSignature(raw, signature, secret, process.env.NODE_ENV ?? 'development')) {
      throw new UnauthorizedException('Firma de webhook inválida.');
    }

    const eventType = firstString(payload.event, eventHeader, payload.type) ?? 'unknown';
    const data: Record<string, unknown> =
      payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
        ? (payload.data as Record<string, unknown>)
        : payload;
    const eventId =
      firstString(payload.idempotencyKey, idempotencyKeyHeader, payload.deliveryId, payload.eventId, payload.id) ??
      createHash('sha256').update(raw).digest('hex').slice(0, 32);

    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: 'openwa', eventId } },
    });
    if (existing?.processedAt) return { ok: true, verified: true, duplicate: true };

    if (!existing) {
      try {
        await this.prisma.webhookEvent.create({
          data: {
            provider: 'openwa',
            eventId,
            type: eventType,
            payload: payload as Prisma.InputJsonValue,
          },
        });
      } catch {
        // Otro proceso registró el mismo evento a la vez: es idempotente.
        return { ok: true, verified: true, duplicate: true };
      }
    }

    if (/session|disconnected/i.test(eventType)) {
      const rawStatus = firstString(data.status, payload.status, data.state, payload.state);
      let name = firstString(data.sessionName, data.name, payload.sessionName);
      let phone = firstString(data.phone, data.phoneNumber, data.phoneE164);
      const remoteId = firstString(payload.sessionId, data.sessionId);
      if (!name && remoteId) {
        try {
          const provider = this.provider();
          const remote = (await provider.listSessions()).find((s) => s.id === remoteId);
          if (remote) {
            name = remote.name;
            phone = phone ?? remote.phoneE164;
          }
        } catch (err) {
          this.logger.warn(
            `Webhook OpenWA sin sesión local resoluble (${remoteId}): ${err instanceof Error ? err.message : err}`,
          );
        }
      }
      if (name && rawStatus) {
        const mapped = mapRemoteStatus(rawStatus);
        const lastError = firstString(data.lastError, data.error);
        await this.prisma.waSession.updateMany({
          where: { providerSessionName: name },
          data: {
            status: mapped,
            lastSeenAt: new Date(),
            ...(phone ? { phoneE164: phone } : {}),
            lastError: lastError ?? null,
            ...(mapped === 'connected' ? { connectedAt: new Date(), qrExpiresAt: null } : {}),
          },
        });
      }
    } else if (/message/i.test(eventType)) {
      this.logger.log(`Evento de webhook OpenWA recibido: ${eventType}`);
    }

    await this.prisma.webhookEvent.update({
      where: { provider_eventId: { provider: 'openwa', eventId } },
      data: { processedAt: new Date() },
    });
    return { ok: true, verified: true };
  }

  // ── Plantillas ───────────────────────────────────────────────────────────

  /** Plantillas de mensajes del negocio (personalizadas o por defecto). */
  async listTemplates(userId: string, tenantId: string): Promise<TemplateView[]> {
    await this.requireMembership(userId, tenantId);
    const rows = await this.prisma.whatsappTemplate.findMany({ where: { tenantId } });
    const byEvent = new Map(rows.map((r) => [r.event, r]));
    return WA_EVENTS.map((event) => ({
      event,
      body: byEvent.get(event)?.body ?? DEFAULT_WA_TEMPLATES[event],
      enabled: byEvent.get(event)?.enabled ?? true,
      custom: byEvent.has(event),
    }));
  }

  /** Guarda la plantilla de un evento. */
  async saveTemplate(
    userId: string,
    tenantId: string,
    event: string,
    input: unknown,
  ): Promise<TemplateView> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const parsedEvent = WA_EVENTS.find((e) => e === event);
    if (!parsedEvent) throw new BadRequestException('Evento inválido.');
    const parsed = whatsappTemplateSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join(' '));
    }
    await this.prisma.whatsappTemplate.upsert({
      where: { tenantId_event: { tenantId, event: parsedEvent } },
      create: { tenantId, event: parsedEvent, body: parsed.data.body, enabled: parsed.data.enabled },
      update: { body: parsed.data.body, enabled: parsed.data.enabled },
    });
    return { event: parsedEvent, body: parsed.data.body, enabled: parsed.data.enabled, custom: true };
  }

  /** Restaura la plantilla por defecto de un evento. */
  async resetTemplate(userId: string, tenantId: string, event: string): Promise<TemplateView> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const parsedEvent = WA_EVENTS.find((e) => e === event);
    if (!parsedEvent) throw new BadRequestException('Evento inválido.');
    await this.prisma.whatsappTemplate.deleteMany({ where: { tenantId, event: parsedEvent } });
    return { event: parsedEvent, body: DEFAULT_WA_TEMPLATES[parsedEvent], enabled: true, custom: false };
  }

  // ── Internos ─────────────────────────────────────────────────────────────

  private provider(): OpenWAProvider {
    const config = getConfig();
    if (!config.OPENWA_BASE_URL || !config.OPENWA_API_KEY) {
      throw new ServiceUnavailableException('OpenWA no está configurado en el servidor.');
    }
    return new OpenWAProvider({
      baseUrl: config.OPENWA_BASE_URL,
      apiKey: config.OPENWA_API_KEY,
      chatIdFormat: config.OPENWA_CHAT_ID_FORMAT,
    });
  }

  private async findRemoteByName(
    provider: OpenWAProvider,
    name: string,
  ): Promise<OpenWASessionInfo | null> {
    try {
      const sessions = await provider.listSessions();
      return sessions.find((s) => s.name === name) ?? null;
    } catch (err) {
      if (err instanceof WhatsAppError) {
        throw new ServiceUnavailableException('OpenWA no responde.');
      }
      throw err;
    }
  }

  /** Busca/crea la sesión remota, la inicia y devuelve el QR si hace falta. */
  private async beginLink(wa: WaSession): Promise<{ status: WhatsappStatus }> {
    const provider = this.provider();
    let remote = await this.findRemoteByName(provider, wa.providerSessionName);
    if (!remote) {
      const created = await provider.createSession({ name: wa.providerSessionName });
      const st = await provider.getStatus(created.providerSessionId);
      remote = {
        id: created.providerSessionId,
        name: wa.providerSessionName,
        status: st.status,
        phoneE164: st.phoneE164,
        lastError: st.lastError,
      };
    }
    if (remote.status !== 'connected' && remote.status !== 'awaiting_qr') {
      await provider.start(remote.id);
      const st = await provider.getStatus(remote.id);
      remote = {
        ...remote,
        status: st.status,
        phoneE164: st.phoneE164 ?? remote.phoneE164,
        lastError: st.lastError,
      };
    }
    let qrCode: string | null = null;
    let expiresAt: Date | null = null;
    if (remote.status !== 'connected') {
      const fetched = await this.fetchQr(provider, remote.id, wa.qrExpiresAt);
      qrCode = fetched.qrCode;
      expiresAt = fetched.expiresAt;
      if (qrCode) remote = { ...remote, status: 'awaiting_qr' };
    }
    await this.syncLocal(wa.id, remote, expiresAt);
    return { status: this.toView(wa, remote, qrCode, expiresAt) };
  }

  private async fetchQr(
    provider: OpenWAProvider,
    providerSessionId: string,
    currentExpiresAt?: Date | null,
  ): Promise<{ qrCode: string | null; expiresAt: Date | null }> {
    try {
      const qr = await provider.getQr(providerSessionId);
      const qrCode = qr.qr?.imageBase64 ?? qr.qr?.code ?? null;
      if (!qrCode) return { qrCode: null, expiresAt: null };
      const fromProvider = parseDate(qr.qr?.expiresAt);
      const stillValid =
        currentExpiresAt && currentExpiresAt.getTime() > Date.now() ? currentExpiresAt : null;
      const expiresAt = fromProvider ?? stillValid ?? new Date(Date.now() + QR_TTL_MS);
      return { qrCode, expiresAt };
    } catch (err) {
      if (err instanceof WhatsAppError) return { qrCode: null, expiresAt: null };
      throw err;
    }
  }

  private async latestSession(tenantId: string): Promise<WaSession | null> {
    return this.prisma.waSession.findFirst({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
  }

  private async findSession(tenantId: string, sid: string): Promise<WaSession> {
    const wa = await this.prisma.waSession.findFirst({ where: { id: sid, tenantId } });
    if (!wa) throw new NotFoundException('Sesión de WhatsApp no encontrada.');
    return wa;
  }

  private async syncLocal(waId: string, remote: OpenWASessionInfo, qrExpiresAt?: Date | null): Promise<void> {
    const now = new Date();
    await this.prisma.waSession.update({
      where: { id: waId },
      data: {
        status: remote.status,
        phoneE164: remote.phoneE164 ?? null,
        lastError: remote.lastError ?? null,
        lastSeenAt: now,
        connectedAt: remote.status === 'connected' ? (parseDate(remote.connectedAt) ?? now) : null,
        qrExpiresAt: remote.status === 'connected' ? null : qrExpiresAt,
      },
    });
  }

  private emptyStatus(): WhatsappStatus {
    return { sessionId: null, connected: false, status: 'sin_sesion', phone: null, qrCode: null, qrExpiresAt: null };
  }

  private localView(wa: WaSession): WhatsappStatus {
    return {
      sessionId: wa.id,
      connected: wa.status === 'connected',
      status: wa.status,
      phone: wa.phoneE164,
      qrCode: null,
      qrExpiresAt: wa.status === 'connected' ? null : (wa.qrExpiresAt?.toISOString() ?? null),
    };
  }

  private toView(
    wa: WaSession,
    remote: OpenWASessionInfo,
    qrCode: string | null,
    expiresAt: Date | null,
  ): WhatsappStatus {
    const connected = remote.status === 'connected';
    return {
      sessionId: wa.id,
      connected,
      status: remote.status,
      phone: remote.phoneE164 ?? wa.phoneE164 ?? null,
      qrCode: connected ? null : qrCode,
      qrExpiresAt: connected ? null : (expiresAt?.toISOString() ?? null),
    };
  }

  private sessionView(s: WaSession): WaSessionView {
    return {
      id: s.id,
      status: s.status,
      phoneE164: s.phoneE164,
      lastError: s.lastError,
      lastSeenAt: s.lastSeenAt?.toISOString() ?? null,
      connectedAt: s.connectedAt?.toISOString() ?? null,
      qrExpiresAt: s.qrExpiresAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
    };
  }

  private outboxView(row: WaOutbox): OutboxView {
    return {
      id: row.id,
      orderId: row.orderId,
      event: row.event,
      toPhoneE164: row.toPhoneE164,
      body: row.body,
      status: row.status,
      attempts: row.attempts,
      maxAttempts: row.maxAttempts,
      lastError: row.lastError,
      providerMessageId: row.providerMessageId,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString() ?? null,
    };
  }

  private async requireMembership(userId: string, tenantId: string, roles?: string[], write = false) {
    return resolveTenantAccess(this.prisma, userId, tenantId, roles, write);
  }
}

function sessionName(tenant: Tenant): string {
  // Nombre interno aleatorio: el usuario nunca lo ve ni lo elige.
  // OpenWA solo acepta nombres alfanuméricos con guiones (nada de guiones bajos).
  return `t-${tenant.id.slice(0, 8)}-${randomBytes(3).toString('hex')}`;
}

function parseDate(raw: string | undefined | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

/** Traduce los estados crudos de OpenWA a los permitidos por `wa_sessions.status`. */
export function mapRemoteStatus(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (['connected', 'ready', 'open', 'authenticated', 'online'].includes(s)) return 'connected';
  if (['awaiting_qr', 'awaitingqr', 'qr_ready', 'qr', 'pairing', 'waiting_qr', 'scan_qr', 'pending'].includes(s)) return 'awaiting_qr';
  if (['creating', 'created', 'starting', 'initializing', 'initializing_session', 'authenticating'].includes(s)) return 'creating';
  if (['error', 'failed', 'failure', 'action_required'].includes(s)) return 'error';
  if (['suspended'].includes(s)) return 'suspended';
  return SESSION_STATUSES.includes(s) ? s : 'disconnected';
}

/** Verifica la firma HMAC-SHA256 del webhook OpenWA (sin secreto en producción se rechaza). */
export function verifyOpenwaSignature(
  rawBody: string,
  signature: string,
  secret: string,
  nodeEnv: string,
): boolean {
  if (!secret) return nodeEnv !== 'production';
  const provided = signature.trim().replace(/^sha256=/, '');
  if (!provided) return false;
  try {
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(provided);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
