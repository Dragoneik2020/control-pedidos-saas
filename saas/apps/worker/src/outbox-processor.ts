import type { PrismaClient, WaOutbox } from '@prisma/client';
import {
  OpenWAProvider,
  WhatsAppError,
  type OpenWASessionInfo,
  type WhatsAppProvider,
} from '@pedidos/whatsapp';

/** Backoff tras un fallo de envío: 1 min, 5 min, 15 min, 1 h, 4 h. */
const BACKOFF_MS = [60_000, 300_000, 900_000, 3_600_000, 14_400_000];
/** Un mensaje sin sesión conectada se cancela tras este tiempo. */
const MAX_PENDING_MS = 7 * 24 * 60 * 60 * 1000;
/** Si la sesión no está lista, se reintenta la comprobación sin gastar intentos. */
const NOT_READY_DELAY_MS = 60_000;

export interface RateLimiter {
  set(key: string, value: string, mode: 'PX', ms: number, nx: 'NX'): Promise<unknown>;
}

export interface OutboxProcessorDeps {
  prisma: PrismaClient;
  provider: WhatsAppProvider | null;
  redis: RateLimiter;
  config: {
    sendIntervalMs: number;
    lockTimeoutMs: number;
  };
  now?: () => Date;
  jitterMs?: () => number;
  logger?: (message: string) => void;
}

export type ProcessResult =
  | { ok: true; status: 'sent'; providerMessageId: string | null }
  | { ok: false; status: 'skipped' | 'rescheduled' | 'retry' | 'dead' | 'cancelled'; reason: string };

/**
 * Procesa un mensaje de `wa_outbox`: reclama el registro, comprueba sesión,
 * cuota y rate limit, envía con WhatsAppProvider y actualiza estado/contador.
 */
export class OutboxProcessor {
  private readonly now: () => Date;
  private readonly jitterMs: () => number;
  private readonly log: (message: string) => void;

  constructor(private readonly deps: OutboxProcessorDeps) {
    this.now = deps.now ?? (() => new Date());
    this.jitterMs = deps.jitterMs ?? (() => Math.floor(Math.random() * 10_000));
    this.log = deps.logger ?? ((m) => console.log(`[worker] ${m}`));
  }

  /** Reclama y procesa un mensaje por id (idempotente). */
  async process(outboxId: string): Promise<ProcessResult> {
    const { prisma } = this.deps;
    const now = this.now();
    const claimed = await prisma.waOutbox.updateMany({
      where: { id: outboxId, status: 'pending' },
      data: { status: 'processing', lockedAt: now },
    });
    if (claimed.count === 0) return { ok: false, status: 'skipped', reason: 'No está pendiente.' };

    const row = await prisma.waOutbox.findUnique({ where: { id: outboxId } });
    if (!row) return { ok: false, status: 'skipped', reason: 'Mensaje inexistente.' };

    try {
      return await this.send(row);
    } catch (err) {
      // Error inesperado: se trata como fallo de envío reintentable.
      return await this.fail(row, err instanceof Error ? err.message : 'Error inesperado');
    }
  }

  /** Devuelve a `pending` los mensajes que quedaron colgados en `processing`. */
  async recoverStuck(): Promise<number> {
    const threshold = new Date(this.now().getTime() - this.deps.config.lockTimeoutMs);
    const res = await this.deps.prisma.waOutbox.updateMany({
      where: { status: 'processing', lockedAt: { lt: threshold } },
      data: {
        status: 'pending',
        lockedAt: null,
        nextAttemptAt: this.now(),
        lastError: 'Recuperado tras una caída del worker.',
      },
    });
    return res.count;
  }

  private async send(row: WaOutbox): Promise<ProcessResult> {
    const { prisma, provider, redis } = this.deps;
    const now = this.now();

    const tenant = await prisma.tenant.findUnique({
      where: { id: row.tenantId },
      include: { plan: true },
    });
    if (!tenant) return this.cancel(row, 'Negocio inexistente.');
    if (['suspended', 'canceled'].includes(tenant.status)) {
      return this.cancel(row, 'El negocio está suspendido o cancelado.');
    }

    if (!provider) {
      return this.reschedule(row, now, 'OpenWA no está configurado en el servidor.');
    }

    const session = row.waSessionId
      ? await prisma.waSession.findUnique({ where: { id: row.waSessionId } })
      : await prisma.waSession.findFirst({
          where: { tenantId: row.tenantId },
          orderBy: { createdAt: 'desc' },
        });
    if (!session) {
      if (now.getTime() - row.createdAt.getTime() > MAX_PENDING_MS) {
        return this.cancel(row, 'Sin sesión de WhatsApp asociada.');
      }
      return this.reschedule(row, now, 'Sin sesión de WhatsApp asociada.');
    }

    // Comprobar sesión real en OpenWA (el estado local puede estar desactualizado).
    let remote: OpenWASessionInfo | null = null;
    try {
      const sessions = await provider.listSessions();
      remote = sessions.find((s) => s.name === session.providerSessionName) ?? null;
    } catch (err) {
      const reason = err instanceof WhatsAppError ? err.message : 'OpenWA no responde.';
      return this.reschedule(row, now, reason);
    }
    if (!remote || remote.status !== 'connected') {
      const mapped = remote?.status ?? 'disconnected';
      if (session.status !== mapped) {
        await prisma.waSession.update({
          where: { id: session.id },
          data: { status: mapped === 'disconnected' ? 'disconnected' : mapped, lastSeenAt: now },
        });
      }
      if (now.getTime() - row.createdAt.getTime() > MAX_PENDING_MS) {
        return this.cancel(row, 'La sesión de WhatsApp no estuvo conectada por más de 7 días.');
      }
      return this.reschedule(row, now, 'WhatsApp no está conectado.');
    }
    if (session.status !== 'connected' || session.phoneE164 !== (remote.phoneE164 ?? session.phoneE164)) {
      await prisma.waSession.update({
        where: { id: session.id },
        data: {
          status: 'connected',
          phoneE164: remote.phoneE164 ?? session.phoneE164,
          lastSeenAt: now,
          connectedAt: session.connectedAt ?? now,
        },
      });
    }

    // Cuota mensual del plan.
    const limit = tenant.plan.maxWaMessagesMonth;
    const period = periodFor(tenant.timezone, now);
    if (limit !== null) {
      const counter = await prisma.usageCounter.findUnique({
        where: { tenantId_period: { tenantId: row.tenantId, period } },
      });
      if ((counter?.waMessagesSent ?? 0) >= limit) {
        return this.fail(
          row,
          `Alcanzaste el límite de ${limit} mensajes de WhatsApp al mes de tu plan ${tenant.plan.name}. Mejora tu plan para seguir enviando avisos.`,
          true,
        );
      }
    }

    // Rate limit por sesión: un envío cada WA_SEND_INTERVAL_MS.
    if (this.deps.config.sendIntervalMs > 0) {
      const key = `wa:outbox:rate:${session.id}`;
      const acquired = await redis.set(key, '1', 'PX', this.deps.config.sendIntervalMs, 'NX');
      if (acquired !== 'OK') {
        return this.reschedule(row, now, 'Esperando turno de envío (rate limit por sesión).', 2_000);
      }
    }

    let providerMessageId: string | null = null;
    try {
      const res = await provider.sendText(remote.id, row.toPhoneE164, row.body);
      providerMessageId = res.providerMessageId ?? null;
    } catch (err) {
      const reason = err instanceof WhatsAppError ? err.message : 'Error de red al enviar.';
      return this.fail(row, reason);
    }

    const sentAt = this.now();
    await prisma.waOutbox.update({
      where: { id: row.id },
      data: {
        status: 'sent',
        attempts: { increment: 1 },
        sentAt,
        providerMessageId,
        lastError: null,
        lockedAt: null,
      },
    });
    await prisma.usageCounter.upsert({
      where: { tenantId_period: { tenantId: row.tenantId, period } },
      create: { tenantId: row.tenantId, period, waMessagesSent: 1 },
      update: { waMessagesSent: { increment: 1 } },
    });
    return { ok: true, status: 'sent', providerMessageId };
  }

  private async reschedule(
    row: WaOutbox,
    now: Date,
    reason: string,
    delayMs = NOT_READY_DELAY_MS,
  ): Promise<ProcessResult> {
    const nextAttemptAt = new Date(now.getTime() + delayMs + this.jitterMs());
    await this.deps.prisma.waOutbox.update({
      where: { id: row.id },
      data: {
        status: 'pending',
        nextAttemptAt,
        lockedAt: null,
        lastError: reason.slice(0, 500),
      },
    });
    this.log(`Mensaje ${row.id} reprogramado: ${reason}`);
    return { ok: false, status: 'rescheduled', reason };
  }

  private async cancel(row: WaOutbox, reason: string): Promise<ProcessResult> {
    await this.deps.prisma.waOutbox.update({
      where: { id: row.id },
      data: { status: 'cancelled', lockedAt: null, lastError: reason.slice(0, 500) },
    });
    this.log(`Mensaje ${row.id} cancelado: ${reason}`);
    return { ok: false, status: 'cancelled', reason };
  }

  private async fail(row: WaOutbox, reason: string, immediateDead = false): Promise<ProcessResult> {
    const attempts = row.attempts + 1;
    const dead = immediateDead || attempts >= row.maxAttempts;
    const base = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
    const delay = base + this.jitterMs();
    await this.deps.prisma.waOutbox.update({
      where: { id: row.id },
      data: {
        status: dead ? 'dead' : 'pending',
        attempts,
        lastError: reason.slice(0, 500),
        lockedAt: null,
        nextAttemptAt: new Date(this.now().getTime() + delay),
      },
    });
    this.log(`Mensaje ${row.id} falló (${attempts}/${row.maxAttempts}): ${reason}`);
    return { ok: false, status: dead ? 'dead' : 'retry', reason };
  }
}

/** Periodo mensual (YYYY-MM) en la zona horaria del negocio. */
export function periodFor(timeZone: string, now: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    if (year && month) return `${year}-${month}`;
  } catch {
    // Zona inválida: cae al periodo UTC.
  }
  return now.toISOString().slice(0, 7);
}

/** Crea el proveedor OpenWA si hay configuración completa. */
export function buildProvider(config: {
  OPENWA_BASE_URL: string;
  OPENWA_API_KEY: string;
  OPENWA_CHAT_ID_FORMAT: string;
}): OpenWAProvider | null {
  if (!config.OPENWA_BASE_URL || !config.OPENWA_API_KEY) return null;
  return new OpenWAProvider({
    baseUrl: config.OPENWA_BASE_URL,
    apiKey: config.OPENWA_API_KEY,
    chatIdFormat: config.OPENWA_CHAT_ID_FORMAT,
  });
}
