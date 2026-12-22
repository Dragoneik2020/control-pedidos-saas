import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Plan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { WRITE_BLOCKED_STATUSES } from '../tenants/tenant-status';

export interface PlatformMetrics {
  tenants: { total: number; byStatus: Record<string, number> };
  users: number;
  memberships: number;
  pendingInvitations: number;
  whatsappConnected: number;
  driveConnected: number;
  sheets: number;
  ordersIndexed: number;
}

export interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  status: string;
  planId: string;
  plan: { code: string; name: string };
  members: number;
  driveConnected: boolean;
  waStatus: string | null;
  createdAt: Date;
}

export interface UpdateTenantInput {
  name?: unknown;
  slug?: unknown;
  planId?: unknown;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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
}

const VALID_STATUSES = ['trial', 'active', 'past_due', 'suspended', 'canceled'];

@Injectable()
export class PlatformService {
  private readonly logger = new Logger(PlatformService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsappService,
  ) {}

  /** Métricas reales de la plataforma. */
  async metrics(): Promise<PlatformMetrics> {
    const [tenantCount, byStatus, users, memberships, pendingInvitations, whatsappConnected, driveConnected, sheets, ordersIndexed] =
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
      planId: t.planId,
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
    const [tenants, users, memberships, invitations, drive, whatsapp, sheets] =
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
    };
  }

  /** Edita los datos básicos y el plan de un negocio (solo admin de plataforma). */
  async updateTenant(
    actorRole: string,
    actorUserId: string,
    tenantId: string,
    input: UpdateTenantInput,
  ): Promise<PlatformTenant> {
    if (actorRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede editar negocios.');
    }
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        plan: true,
        _count: { select: { memberships: true } },
        googleConnection: true,
        waSessions: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    const data: { name?: string; slug?: string; planId?: string } = {};

    if (input.name !== undefined) {
      if (typeof input.name !== 'string') throw new BadRequestException('Nombre inválido.');
      const name = input.name.trim();
      if (name.length < 2 || name.length > 80) {
        throw new BadRequestException('El nombre debe tener entre 2 y 80 caracteres.');
      }
      if (name !== tenant.name) data.name = name;
    }

    if (input.slug !== undefined) {
      if (typeof input.slug !== 'string') throw new BadRequestException('Slug inválido.');
      const slug = input.slug.trim().toLowerCase();
      if (slug.length < 2 || slug.length > 50 || !SLUG_RE.test(slug)) {
        throw new BadRequestException('El slug solo admite minúsculas, números y guiones (2 a 50 caracteres).');
      }
      if (slug !== tenant.slug) {
        const taken = await this.prisma.tenant.findUnique({ where: { slug } });
        if (taken && taken.id !== tenant.id) {
          throw new BadRequestException('Ese slug ya está en uso por otro negocio.');
        }
        data.slug = slug;
      }
    }

    let nextPlanName: string | null = null;
    if (input.planId !== undefined) {
      if (typeof input.planId !== 'string' || !input.planId) throw new BadRequestException('Plan inválido.');
      if (input.planId !== tenant.planId) {
        const plan = await this.prisma.plan.findUnique({ where: { id: input.planId } });
        if (!plan) throw new BadRequestException('El plan seleccionado no existe.');
        data.planId = plan.id;
        nextPlanName = plan.name;
      }
    }

    if (Object.keys(data).length === 0) {
      return this.tenantView(tenant);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.tenant.update({
        where: { id: tenantId },
        data,
        include: {
          plan: true,
          _count: { select: { memberships: true } },
          googleConnection: true,
          waSessions: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          actorType: 'platform_user',
          actorUserId,
          action: 'tenant.updated',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: {
            changes: {
              name: data.name ? { from: tenant.name, to: data.name } : undefined,
              slug: data.slug ? { from: tenant.slug, to: data.slug } : undefined,
              plan: nextPlanName ? { from: tenant.plan.name, to: nextPlanName } : undefined,
            },
            actorRole,
          },
        },
      });
      return row;
    });

    return this.tenantView(updated);
  }

  private tenantView(t: {
    id: string;
    slug: string;
    name: string;
    status: string;
    planId: string;
    plan: { code: string; name: string };
    createdAt: Date;
    _count: { memberships: number };
    googleConnection: { status: string; revokedAt: Date | null } | null;
    waSessions: Array<{ status: string }>;
  }): PlatformTenant {
    return {
      id: t.id,
      slug: t.slug,
      name: t.name,
      status: t.status,
      planId: t.planId,
      plan: { code: t.plan.code, name: t.plan.name },
      members: t._count.memberships,
      driveConnected: Boolean(
        t.googleConnection && t.googleConnection.status === 'connected' && !t.googleConnection.revokedAt,
      ),
      waStatus: t.waSessions[0]?.status ?? null,
      createdAt: t.createdAt,
    };
  }

  /** Planes de la plataforma. */
  async plans(): Promise<Plan[]> {
    return this.prisma.plan.findMany({ orderBy: { priceClp: 'asc' } });
  }

  /** Suspende o reactiva un negocio (solo admin de plataforma). */
  async setTenantStatus(
    actorRole: string,
    actorUserId: string,
    tenantId: string,
    status: string,
  ): Promise<{ id: string; status: string; whatsappClosed: boolean }> {
    if (actorRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede cambiar el estado.');
    }
    if (!VALID_STATUSES.includes(status)) {
      throw new BadRequestException(`Estado inválido. Usa: ${VALID_STATUSES.join(', ')}.`);
    }
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    // Al suspender/cancelar se cierra la sesión de WhatsApp para que deje de enviar avisos.
    let whatsappClosed = false;
    if (WRITE_BLOCKED_STATUSES.includes(status) && tenant.status !== status) {
      try {
        await this.whatsapp.stopForTenant(tenantId);
        whatsappClosed = true;
      } catch (err) {
        this.logger.warn(
          `No se pudo cerrar la sesión de WhatsApp del negocio ${tenant.slug}: ${
            err instanceof Error ? err.message : 'error'
          }`,
        );
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.tenant.update({
        where: { id: tenantId },
        data: { status },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          actorType: 'platform_user',
          actorUserId,
          action: 'tenant.status_changed',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: { from: tenant.status, to: status, actorRole, whatsappClosed },
        },
      });
      return row;
    });
    return { id: updated.id, status: updated.status, whatsappClosed };
  }
}
