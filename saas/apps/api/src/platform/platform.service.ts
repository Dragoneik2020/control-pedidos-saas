import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Plan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface PlatformMetrics {
  tenants: { total: number; byStatus: Record<string, number> };
  users: number;
  memberships: number;
  pendingInvitations: number;
  whatsappConnected: number;
  driveConnected: number;
  sheets: number;
  ordersIndexed: number;
  monthlyRevenueClp: number;
}

export interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  status: string;
  plan: { code: string; name: string };
  members: number;
  driveConnected: boolean;
  waStatus: string | null;
  createdAt: Date;
}

const VALID_STATUSES = ['trial', 'active', 'past_due', 'suspended', 'canceled'];

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService) {}

  /** Métricas reales de la plataforma. */
  async metrics(): Promise<PlatformMetrics> {
    const [tenantCount, byStatus, users, memberships, pendingInvitations, whatsappConnected, driveConnected, sheets, ordersIndexed, subscriptions] =
      await Promise.all([
        this.prisma.tenant.count(),
        this.prisma.tenant.groupBy({ by: ['status'], _count: { _all: true } }),
        this.prisma.user.count(),
        this.prisma.membership.count({ where: { status: 'active' } }),
        this.prisma.invitation.count({ where: { acceptedAt: null, expiresAt: { gt: new Date() } } }),
        this.prisma.waSession.count({ where: { status: 'connected' } }),
        this.prisma.googleConnection.count({ where: { revokedAt: null, status: 'connected' } }),
        this.prisma.tenantSheet.count(),
        this.prisma.tenantOrderIndex.count(),
        this.prisma.subscription.findMany({
          where: { status: 'active', currentPeriodEnd: { gt: new Date() } },
          include: { plan: true },
        }),
      ]);

    const statusMap: Record<string, number> = {};
    for (const row of byStatus) statusMap[row.status] = row._count._all;

    return {
      tenants: { total: tenantCount, byStatus: statusMap },
      users,
      memberships,
      pendingInvitations,
      whatsappConnected,
      driveConnected,
      sheets,
      ordersIndexed,
      monthlyRevenueClp: subscriptions.reduce((sum, s) => sum + s.plan.priceClp, 0),
    };
  }

  /** Negocios con sus conexiones y cantidad de miembros. */
  async tenants(): Promise<PlatformTenant[]> {
    const rows = await this.prisma.tenant.findMany({
      include: {
        plan: true,
        _count: { select: { memberships: true } },
        googleConnection: true,
        waSessions: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      status: t.status,
      plan: { code: t.plan.code, name: t.plan.name },
      members: t._count.memberships,
      driveConnected: Boolean(
        t.googleConnection && t.googleConnection.status === 'connected' && !t.googleConnection.revokedAt,
      ),
      waStatus: t.waSessions[0]?.status ?? null,
      createdAt: t.createdAt,
    }));
  }

  /** Planes de la plataforma. */
  async plans(): Promise<Plan[]> {
    return this.prisma.plan.findMany({ orderBy: { priceClp: 'asc' } });
  }

  /** Suspende o reactiva un negocio (solo admin de plataforma). */
  async setTenantStatus(
    actorRole: string,
    tenantId: string,
    status: string,
  ): Promise<{ id: string; status: string }> {
    if (actorRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede cambiar el estado.');
    }
    if (!VALID_STATUSES.includes(status)) {
      throw new BadRequestException(`Estado inválido. Usa: ${VALID_STATUSES.join(', ')}.`);
    }
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    const updated = await this.prisma.tenant.update({
      where: { id: tenantId },
      data: { status },
    });
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorType: 'platform',
        action: 'tenant.status_changed',
        entityType: 'tenant',
        entityId: tenantId,
        metadata: { from: tenant.status, to: status, actorRole },
      },
    });
    return { id: updated.id, status: updated.status };
  }
}
