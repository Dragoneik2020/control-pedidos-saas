import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Tenant } from '@prisma/client';
import { DEFAULT_WA_TEMPLATES, WA_EVENTS, whatsappTemplateSchema, type WaEvent } from '@pedidos/shared';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { resolveTenantAccess } from '../tenants/tenant-access';

interface OpenwaSession {
  id: string;
  name: string;
  status: string;
  phone: string | null;
  pushName: string | null;
  connectedAt: string | null;
  lastError: string | null;
}

export interface WhatsappStatus {
  connected: boolean;
  status: string;
  phone: string | null;
  qrCode: string | null;
}

export interface TemplateView {
  event: WaEvent;
  body: string;
  enabled: boolean;
  custom: boolean;
}

@Injectable()
export class WhatsappService {
  constructor(private readonly prisma: PrismaService) {}

  /** Estado de la sesión WhatsApp del negocio. */
  async status(userId: string, tenantId: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId);
    const wa = await this.prisma.waSession.findFirst({ where: { tenantId } });
    if (!wa) return { connected: false, status: 'sin_sesion', phone: null, qrCode: null };
    const remote = await this.findRemote(wa.providerSessionName);
    if (!remote) return { connected: false, status: 'sin_sesion', phone: null, qrCode: null };
    await this.syncLocal(wa.id, remote);
    return {
      connected: remote.status === 'ready',
      status: mapStatus(remote.status),
      phone: remote.phone,
      qrCode: null,
    };
  }

  /** Crea/reutiliza la sesión del negocio y devuelve el QR para vincular el teléfono. */
  async connect(userId: string, tenantId: string): Promise<WhatsappStatus> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    let wa = await this.prisma.waSession.findFirst({ where: { tenantId } });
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

    let remote = await this.findRemote(wa.providerSessionName);
    if (!remote) {
      const res = await this.openwa('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ name: wa.providerSessionName }),
      });
      if (!res.ok) throw new ServiceUnavailableException('No se pudo crear la sesión en OpenWA.');
      remote = (await res.json()) as OpenwaSession;
    }
    if (remote.status !== 'ready' && remote.status !== 'qr_ready') {
      await this.openwa(`/api/sessions/${remote.id}/start`, { method: 'POST' });
      remote = (await this.getRemote(remote.id)) ?? remote;
    }

    let qrCode: string | null = null;
    if (remote.status !== 'ready') {
      const qrRes = await this.openwa(`/api/sessions/${remote.id}/qr`);
      if (qrRes.ok) {
        const data = (await qrRes.json()) as { qrCode?: string };
        qrCode = data.qrCode ?? null;
      }
    }

    await this.syncLocal(wa.id, remote);
    return {
      connected: remote.status === 'ready',
      status: mapStatus(remote.status),
      phone: remote.phone,
      qrCode,
    };
  }

  /** Detiene la sesión del negocio (mantiene la vinculación del teléfono). */
  async close(userId: string, tenantId: string): Promise<{ ok: true }> {
    await this.requireMembership(userId, tenantId, ['owner']);
    await this.stopForTenant(tenantId);
    return { ok: true };
  }

  /** Detiene la sesión en OpenWA y la marca desconectada (sin exigir usuario; uso interno/plataforma). */
  async stopForTenant(tenantId: string): Promise<void> {
    const wa = await this.prisma.waSession.findFirst({ where: { tenantId } });
    if (!wa) return;
    try {
      const remote = await this.findRemote(wa.providerSessionName);
      if (remote) {
        const stop = await this.openwa(`/api/sessions/${remote.id}/stop`, { method: 'POST' });
        if (!stop.ok) await this.openwa(`/api/sessions/${remote.id}/logout`, { method: 'POST' });
      }
    } finally {
      await this.prisma.waSession.update({ where: { id: wa.id }, data: { status: 'disconnected' } });
    }
  }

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

  private async openwa(path: string, init?: RequestInit): Promise<Response> {
    const config = getConfig();
    if (!config.OPENWA_BASE_URL || !config.OPENWA_API_KEY) {
      throw new ServiceUnavailableException('OpenWA no está configurado en el servidor.');
    }
    const base = config.OPENWA_BASE_URL.replace(/\/+$/, '');
    try {
      return await fetch(`${base}${path}`, {
        ...init,
        headers: {
          'x-api-key': config.OPENWA_API_KEY,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
    } catch {
      throw new ServiceUnavailableException('OpenWA no responde.');
    }
  }

  private async listRemote(): Promise<OpenwaSession[]> {
    const res = await this.openwa('/api/sessions');
    if (!res.ok) throw new ServiceUnavailableException('OpenWA no responde.');
    return (await res.json()) as OpenwaSession[];
  }

  private async findRemote(name: string): Promise<OpenwaSession | null> {
    const sessions = await this.listRemote();
    return sessions.find((s) => s.name === name) ?? null;
  }

  private async getRemote(id: string): Promise<OpenwaSession | null> {
    const res = await this.openwa(`/api/sessions/${id}`);
    if (!res.ok) return null;
    return (await res.json()) as OpenwaSession;
  }

  private async syncLocal(waId: string, remote: OpenwaSession): Promise<void> {
    await this.prisma.waSession.update({
      where: { id: waId },
      data: {
        status: mapStatus(remote.status),
        phoneE164: remote.phone,
        lastError: remote.lastError,
        lastSeenAt: new Date(),
        connectedAt: remote.connectedAt ? new Date(remote.connectedAt) : null,
      },
    });
  }

  private async requireMembership(userId: string, tenantId: string, roles?: string[], write = false) {
    return resolveTenantAccess(this.prisma, userId, tenantId, roles, write);
  }
}

function sessionName(tenant: Tenant): string {
  return `tenant-${tenant.slug}`;
}

/** Traduce los estados de OpenWA a los permitidos por la tabla wa_sessions. */
function mapStatus(status: string): string {
  switch (status) {
    case 'ready':
      return 'connected';
    case 'qr_ready':
      return 'awaiting_qr';
    case 'created':
    case 'initializing':
      return 'creating';
    case 'stopped':
    case 'disconnected':
    case 'logged_out':
      return 'disconnected';
    default:
      return 'error';
  }
}
