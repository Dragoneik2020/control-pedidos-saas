import { Injectable, Logger } from '@nestjs/common';
import type { OrderRecord } from '@pedidos/google-drive';
import { DEFAULT_WA_TEMPLATES, normalizePhoneE164, renderTemplate, type WaEvent } from '@pedidos/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OutboxQueueService } from './outbox-queue.service';

/**
 * Avisos por WhatsApp: renderiza la plantilla del negocio, encola el mensaje
 * en `wa_outbox` y lo entrega a la cola BullMQ `wa-outbox`. El envío real lo
 * hace apps/worker (con reintentos, cuota y rate limit).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: OutboxQueueService,
  ) {}

  /** Encola un aviso al cliente si el negocio tiene una sesión de WhatsApp conectada. */
  async enqueueForOrder(tenantId: string, order: OrderRecord, event: WaEvent): Promise<string | null> {
    if (!order.phone) return null;
    try {
      const [tenant, wa] = await Promise.all([
        this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { countryCode: true } }),
        this.prisma.waSession.findFirst({ where: { tenantId, status: 'connected' } }),
      ]);
      if (!tenant || !wa) return null;
      const toE164 = normalizePhoneE164(order.phone, tenant.countryCode);
      if (!toE164) {
        this.logger.warn(`Teléfono inválido en el pedido ${order.id}; no se encola aviso.`);
        return null;
      }
      const template = await this.prisma.whatsappTemplate.findUnique({
        where: { tenantId_event: { tenantId, event } },
      });
      if (template && !template.enabled) return null;
      const body = renderTemplate(template?.body ?? DEFAULT_WA_TEMPLATES[event], {
        id: order.id,
        client: order.client,
        product: order.product,
        quantity: order.quantity,
        amount: order.amount,
        deliveryDate: order.deliveryDate,
      });
      if (!body.trim()) return null;
      const idempotencyKey = `${tenantId}:${order.id}:${event}:${order.status}`;
      const row = await this.prisma.waOutbox.upsert({
        where: { idempotencyKey },
        create: {
          tenantId,
          waSessionId: wa.id,
          orderId: order.id,
          event,
          toPhoneE164: toE164,
          body,
          idempotencyKey,
        },
        update: {},
      });
      if (row.status === 'pending') await this.queue.enqueue(row.id, row.nextAttemptAt);
      return row.id;
    } catch (err) {
      this.logger.warn(`No se pudo encolar el aviso: ${err instanceof Error ? err.message : 'error'}`);
      return null;
    }
  }
}
