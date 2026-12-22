import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface WaQuotaResult {
  allowed: boolean;
  reason?: string;
}

/** Límites de plan por mes: pedidos creados y mensajes de WhatsApp enviados. */
@Injectable()
export class UsageService {
  constructor(private readonly prisma: PrismaService) {}

  /** Periodo mensual (YYYY-MM) en la zona horaria del negocio. */
  periodFor(timeZone: string, now = new Date()): string {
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
      // Zona horaria inválida: cae al periodo UTC.
    }
    return now.toISOString().slice(0, 7);
  }

  /** Lanza 403 si el negocio ya alcanzó su límite mensual de pedidos. */
  async assertOrderQuota(tenantId: string): Promise<void> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });
    if (!tenant) return;
    const limit = tenant.plan.maxOrdersMonth;
    if (limit === null) return;
    const period = this.periodFor(tenant.timezone);
    const counter = await this.prisma.usageCounter.findUnique({
      where: { tenantId_period: { tenantId, period } },
    });
    if ((counter?.ordersCreated ?? 0) >= limit) {
      throw new ForbiddenException(
        `Alcanzaste el límite de ${limit} pedidos al mes de tu plan ${tenant.plan.name}. Mejora tu plan para seguir creando pedidos.`,
      );
    }
  }

  /** Suma un pedido al contador mensual del negocio. */
  async recordOrder(tenantId: string): Promise<void> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    if (!tenant) return;
    const period = this.periodFor(tenant.timezone);
    await this.prisma.usageCounter.upsert({
      where: { tenantId_period: { tenantId, period } },
      create: { tenantId, period, ordersCreated: 1 },
      update: { ordersCreated: { increment: 1 } },
    });
  }

  /** Comprueba si el negocio puede enviar un mensaje de WhatsApp más este mes. */
  async checkWaMessageQuota(tenantId: string): Promise<WaQuotaResult> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });
    if (!tenant) return { allowed: true };
    const limit = tenant.plan.maxWaMessagesMonth;
    if (limit === null) return { allowed: true };
    const period = this.periodFor(tenant.timezone);
    const counter = await this.prisma.usageCounter.findUnique({
      where: { tenantId_period: { tenantId, period } },
    });
    if ((counter?.waMessagesSent ?? 0) >= limit) {
      return {
        allowed: false,
        reason: `Alcanzaste el límite de ${limit} mensajes de WhatsApp al mes de tu plan ${tenant.plan.name}. Mejora tu plan para seguir enviando avisos.`,
      };
    }
    return { allowed: true };
  }

  /** Suma un mensaje de WhatsApp enviado al contador mensual del negocio. */
  async recordWaMessage(tenantId: string): Promise<void> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    if (!tenant) return;
    const period = this.periodFor(tenant.timezone);
    await this.prisma.usageCounter.upsert({
      where: { tenantId_period: { tenantId, period } },
      create: { tenantId, period, waMessagesSent: 1 },
      update: { waMessagesSent: { increment: 1 } },
    });
  }
}
