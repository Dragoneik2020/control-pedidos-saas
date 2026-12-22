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

export interface PlatformDetails {
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    planName: string;
    createdAt: Date;
  }>;
  users: Array<{
    id: string;
    name: string | null;
    email: string;
    platformRole: string | null;
    createdAt: Date;
    lastLoginAt: Date | null;
  }>;
  memberships: Array<{
    tenantName: string;
    tenantSlug: string;
    userName: string | null;
    userEmail: string;
    role: string;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    tenantName: string;
    tenantSlug: string;
    role: string;
    expiresAt: Date;
  }>;
  drive: Array<{
    tenantName: string;
    tenantSlug: string;
    googleEmail: string | null;
    status: string;
    connectedAt: Date;
  }>;
  whatsapp: Array<{
    tenantName: string;
    tenantSlug: string;
    status: string;
    phoneE164: string | null;
    connectedAt: Date | null;
  }>;
  sheets: Array<{
    tenantName: string;
    tenantSlug: string;
    spreadsheetId: string;
    spreadsheetTitle: string | null;
    status: string;
    installedAt: Date;
  }>;
  subscriptions: Array<{
    tenantName: string;
    tenantSlug: string;
    planName: string;
    priceClp: number;
    status: string;
    currentPeriodEnd: Date | null;
  }>;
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

  /** Detalle real detrás de cada tarjeta del resumen. */
  async details(): Promise<PlatformDetails> {
    const now = new Date();
    const [tenants, users, memberships, invitations, drive, whatsapp, sheets, subscriptions] =
      await Promise.all([
        this.prisma.tenant.findMany({ include: { plan: true }, orderBy: { createdAt: 'desc' } }),
        this.prisma.user.findMany({
          include: { platformUser: true },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.membership.findMany({
          where: { status: 'active' },
          include: { tenant: true, user: true },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.invitation.findMany({
          where: { acceptedAt: null, expiresAt: { gt: now } },
          include: { tenant: true },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.googleConnection.findMany({
          where: { revokedAt: null, status: 'connected' },
          include: { tenant: true },
          orderBy: { connectedAt: 'desc' },
        }),
        this.prisma.waSession.findMany({
          where: { status: 'connected' },
          include: { tenant: true },
          orderBy: { connectedAt: 'desc' },
        }),
        this.prisma.tenantSheet.findMany({
          include: { tenant: true },
          orderBy: { installedAt: 'desc' },
        }),
        this.prisma.subscription.findMany({
          where: { status: 'active', currentPeriodEnd: { gt: now } },
          include: { plan: true, tenant: true },
          orderBy: { currentPeriodEnd: 'asc' },
        }),
      ]);

    return {
      tenants: tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        status: t.status,
        planName: t.plan.name,
        createdAt: t.createdAt,
      })),
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        platformRole: u.platformUser?.role ?? null,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
      })),
      memberships: memberships.map((m) => ({
        tenantName: m.tenant.name,
        tenantSlug: m.tenant.slug,
        userName: m.user.name,
        userEmail: m.user.email,
        role: m.role,
      })),
      invitations: invitations.map((i) => ({
        id: i.id,
        email: i.email,
        tenantName: i.tenant.name,
        tenantSlug: i.tenant.slug,
        role: i.role,
        expiresAt: i.expiresAt,
      })),
      drive: drive.map((g) => ({
        tenantName: g.tenant.name,
        tenantSlug: g.tenant.slug,
        googleEmail: g.googleEmail,
        status: g.status,
        connectedAt: g.connectedAt,
      })),
      whatsapp: whatsapp.map((w) => ({
        tenantName: w.tenant.name,
        tenantSlug: w.tenant.slug,
        status: w.status,
        phoneE164: w.phoneE164,
        connectedAt: w.connectedAt,
      })),
      sheets: sheets.map((s) => ({
        tenantName: s.tenant.name,
        tenantSlug: s.tenant.slug,
        spreadsheetId: s.spreadsheetId,
        spreadsheetTitle: s.spreadsheetTitle,
        status: s.status,
        installedAt: s.installedAt,
      })),
      subscriptions: subscriptions.map((s) => ({
        tenantName: s.tenant.name,
        tenantSlug: s.tenant.slug,
        planName: s.plan.name,
        priceClp: s.plan.priceClp,
        status: s.status,
        currentPeriodEnd: s.currentPeriodEnd,
      })),
    };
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
