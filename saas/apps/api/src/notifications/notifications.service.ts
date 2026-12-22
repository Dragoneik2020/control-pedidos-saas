import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { WaOutbox } from '@prisma/client';
import type { OrderRecord } from '@pedidos/google-drive';
import { DEFAULT_WA_TEMPLATES, renderTemplate, type WaEvent } from '@pedidos/shared';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { UsageService } from '../usage/usage.service';

const POLL_MS = 15_000;
const BATCH = 5;

interface OpenwaSession {
  id: string;
  name: string;
  status: string;
}

/**
 * Avisos por WhatsApp: encola mensajes al cliente en `wa_outbox` y los envía
 * a OpenWA en segundo plano (reintentos con backoff dentro de la API).
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly usage: UsageService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.processOutbox(), POLL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Encola un aviso al cliente si el negocio tiene una sesión de WhatsApp conectada. */
  async enqueueForOrder(tenantId: string, order: OrderRecord, event: WaEvent): Promise<void> {
    if (!order.phone) return;
    try {
      const wa = await this.prisma.waSession.findFirst({
        where: { tenantId, status: 'connected' },
      });
      if (!wa) return;
      const template = await this.prisma.whatsappTemplate.findUnique({
        where: { tenantId_event: { tenantId, event } },
      });
      if (template && !template.enabled) return;
      const body = renderTemplate(template?.body ?? DEFAULT_WA_TEMPLATES[event], {
        id: order.id,
        client: order.client,
        product: order.product,
        quantity: order.quantity,
        amount: order.amount,
        deliveryDate: order.deliveryDate,
      });
      if (!body.trim()) return;
      const idempotencyKey = `${tenantId}:${order.id}:${event}:${order.status}`;
      await this.prisma.waOutbox.upsert({
        where: { idempotencyKey },
        create: {
          tenantId,
          waSessionId: wa.id,
          orderId: order.id,
          event,
          toPhoneE164: order.phone,
          body,
          idempotencyKey,
        },
        update: {},
      });
    } catch (err) {
      this.logger.warn(`No se pudo encolar el aviso: ${err instanceof Error ? err.message : 'error'}`);
    }
  }

  /** Procesa mensajes pendientes de la cola (una tanda por ciclo). */
  async processOutbox(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const rows = await this.prisma.waOutbox.findMany({
        where: { status: 'pending', nextAttemptAt: { lte: new Date() } },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      for (const row of rows) {
        // Reclamo atómico: solo un proceso puede tomar el mensaje.
        const claimed = await this.prisma.waOutbox.updateMany({
          where: { id: row.id, status: 'pending' },
          data: { status: 'processing', lockedAt: new Date() },
        });
        if (claimed.count === 0) continue;
        await this.send(row);
      }
    } catch (err) {
      this.logger.warn(`Cola de WhatsApp: ${err instanceof Error ? err.message : 'error'}`);
    } finally {
      this.running = false;
    }
  }

  private async send(row: WaOutbox): Promise<void> {
    const config = getConfig();
    const wa = row.waSessionId
      ? await this.prisma.waSession.findUnique({ where: { id: row.waSessionId } })
      : null;
    if (!wa || !config.OPENWA_BASE_URL || !config.OPENWA_API_KEY) {
      await this.fail(row, 'Sesión de WhatsApp no disponible');
      return;
    }
    const remote = await this.findRemote(wa.providerSessionName);
    if (!remote || remote.status !== 'ready') {
      await this.fail(row, 'WhatsApp no está conectado');
      return;
    }
    const quota = await this.usage.checkWaMessageQuota(row.tenantId);
    if (!quota.allowed) {
      await this.prisma.waOutbox.update({
        where: { id: row.id },
        data: {
          status: 'dead',
          attempts: { increment: 1 },
          lastError: (quota.reason ?? 'Límite mensual de mensajes alcanzado. Mejora tu plan.').slice(0, 500),
        },
      });
      return;
    }
    const chatId = config.OPENWA_CHAT_ID_FORMAT.replace('{phone}', row.toPhoneE164.replace(/\D/g, ''));
    const base = config.OPENWA_BASE_URL.replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/sessions/${remote.id}/messages/send-text`, {
        method: 'POST',
        headers: { 'x-api-key': config.OPENWA_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId, text: row.body }),
      });
      if (!res.ok) {
        await this.fail(row, `OpenWA respondió HTTP ${res.status}`);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { messageId?: string };
      await this.prisma.waOutbox.update({
        where: { id: row.id },
        data: {
          status: 'sent',
          sentAt: new Date(),
          providerMessageId: data.messageId ?? null,
          attempts: { increment: 1 },
        },
      });
      await this.usage.recordWaMessage(row.tenantId);
    } catch (err) {
      await this.fail(row, err instanceof Error ? err.message : 'Error de red');
    }
  }

  private async fail(row: WaOutbox, reason: string): Promise<void> {
    const attempts = row.attempts + 1;
    const dead = attempts >= row.maxAttempts;
    // Backoff: 1 min, 4 min, 9 min… con tope de 30 min.
    const backoffMs = Math.min(attempts * attempts * 60_000, 30 * 60_000);
    await this.prisma.waOutbox.update({
      where: { id: row.id },
      data: {
        status: dead ? 'dead' : 'pending',
        attempts,
        lastError: reason.slice(0, 500),
        nextAttemptAt: new Date(Date.now() + backoffMs),
      },
    });
  }

  private async findRemote(name: string): Promise<OpenwaSession | null> {
    const config = getConfig();
    if (!config.OPENWA_BASE_URL || !config.OPENWA_API_KEY) return null;
    const base = config.OPENWA_BASE_URL.replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/sessions`, {
        headers: { 'x-api-key': config.OPENWA_API_KEY },
      });
      if (!res.ok) return null;
      const sessions = (await res.json()) as OpenwaSession[];
      return sessions.find((s) => s.name === name) ?? null;
    } catch {
      return null;
    }
  }
}
