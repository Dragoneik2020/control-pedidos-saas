import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Plan } from '@prisma/client';
import { hashToken } from '../auth/auth.service';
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

export interface AuditQuery {
  tenantId?: string;
  action?: string;
  actor?: string;
  from?: string;
  to?: string;
  page?: string;
  limit?: string;
}

export interface AuditItem {
  id: string;
  createdAt: Date;
  action: string;
  actorType: string;
  actor: { id: string; name: string | null; email: string } | null;
  tenant: { id: string; name: string; slug: string } | null;
  entityType: string | null;
  entityId: string | null;
  metadata: unknown;
}

export interface AuditResult {
  items: AuditItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  actions: string[];
}

export interface PlanInput {
  code?: unknown;
  name?: unknown;
  priceClp?: unknown;
  maxOrdersMonth?: unknown;
  maxStaff?: unknown;
  maxWaSessions?: unknown;
  maxWaMessagesMonth?: unknown;
  active?: unknown;
}

export interface PlatformPlan extends Plan {
  tenantsCount: number;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PLAN_CODE_RE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  /** Planes de la plataforma con la cantidad de negocios que los usan. */
  async plans(): Promise<PlatformPlan[]> {
    const rows = await this.prisma.plan.findMany({
      orderBy: { priceClp: 'asc' },
      include: { _count: { select: { tenants: true } } },
    });
    return rows.map(({ _count, ...plan }) => ({ ...plan, tenantsCount: _count.tenants }));
  }

  /** Crea un plan (solo admin de plataforma). */
  async createPlan(actorRole: string, actorUserId: string, input: PlanInput): Promise<PlatformPlan> {
    this.requirePlatformAdmin(actorRole, 'crear planes');
    const data = this.parsePlanInput(input ?? {}, false);
    const code = data.code as string;
    const existing = await this.prisma.plan.findUnique({ where: { code } });
    if (existing) throw new ConflictException('Ya existe un plan con ese código.');

    const created = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.create({
        data: {
          code,
          name: data.name as string,
          priceClp: (data.priceClp as number | undefined) ?? 0,
          maxOrdersMonth: (data.maxOrdersMonth as number | null | undefined) ?? null,
          maxStaff: (data.maxStaff as number | undefined) ?? 1,
          maxWaSessions: (data.maxWaSessions as number | undefined) ?? 1,
          maxWaMessagesMonth: (data.maxWaMessagesMonth as number | null | undefined) ?? null,
          active: (data.active as boolean | undefined) ?? true,
        },
      });
      await tx.auditLog.create({
        data: {
          actorType: 'platform_user',
          actorUserId,
          action: 'plan.created',
          entityType: 'plan',
          entityId: plan.id,
          metadata: {
            code: plan.code,
            name: plan.name,
            priceClp: plan.priceClp,
            maxOrdersMonth: plan.maxOrdersMonth,
            maxStaff: plan.maxStaff,
            maxWaSessions: plan.maxWaSessions,
            maxWaMessagesMonth: plan.maxWaMessagesMonth,
          },
        },
      });
      return plan;
    });
    return { ...created, tenantsCount: 0 };
  }

  /** Edita un plan existente (solo admin de plataforma). */
  async updatePlan(
    actorRole: string,
    actorUserId: string,
    planId: string,
    input: PlanInput,
  ): Promise<PlatformPlan> {
    this.requirePlatformAdmin(actorRole, 'editar planes');
    if (!UUID_RE.test(planId)) throw new NotFoundException('Plan no encontrado.');
    const current = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!current) throw new NotFoundException('Plan no encontrado.');

    const data = this.parsePlanInput(input ?? {}, true);
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('Envía al menos un campo para actualizar.');
    }
    if (typeof data.code === 'string' && data.code !== current.code) {
      const taken = await this.prisma.plan.findUnique({ where: { code: data.code } });
      if (taken) throw new ConflictException('Ya existe un plan con ese código.');
    }

    const changes: Record<
      string,
      { from: string | number | boolean | null; to: string | number | boolean | null }
    > = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        const from = current[key as keyof Plan] as string | number | boolean | null;
        changes[key] = { from, to: value as string | number | boolean | null };
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.update({
        where: { id: planId },
        data,
        include: { _count: { select: { tenants: true } } },
      });
      await tx.auditLog.create({
        data: {
          actorType: 'platform_user',
          actorUserId,
          action: 'plan.updated',
          entityType: 'plan',
          entityId: planId,
          metadata: { code: plan.code, changes },
        },
      });
      return plan;
    });
    const { _count, ...plan } = updated;
    return { ...plan, tenantsCount: _count.tenants };
  }

  /** Elimina un plan que no tenga negocios ni suscripciones asociadas. */
  async deletePlan(actorRole: string, actorUserId: string, planId: string): Promise<{ ok: true }> {
    this.requirePlatformAdmin(actorRole, 'eliminar planes');
    if (!UUID_RE.test(planId)) throw new NotFoundException('Plan no encontrado.');
    const plan = await this.prisma.plan.findUnique({
      where: { id: planId },
      include: { _count: { select: { tenants: true, subscriptions: true } } },
    });
    if (!plan) throw new NotFoundException('Plan no encontrado.');
    const used = plan._count.tenants + plan._count.subscriptions;
    if (used > 0) {
      throw new ConflictException(
        `No se puede eliminar el plan "${plan.name}" porque está en uso por ${plan._count.tenants} negocio(s). Desactívalo en su lugar.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.plan.delete({ where: { id: planId } });
      await tx.auditLog.create({
        data: {
          actorType: 'platform_user',
          actorUserId,
          action: 'plan.deleted',
          entityType: 'plan',
          entityId: planId,
          metadata: { code: plan.code, name: plan.name },
        },
      });
    });
    return { ok: true };
  }

  private requirePlatformAdmin(actorRole: string, action: string): void {
    if (actorRole !== 'admin') {
      throw new ForbiddenException(`Solo un administrador de plataforma puede ${action}.`);
    }
  }

  /** Valida y normaliza los campos de un plan. */
  private parsePlanInput(input: PlanInput, partial: boolean): Record<string, unknown> {
    const data: Record<string, unknown> = {};

    if (input.code !== undefined) {
      if (typeof input.code !== 'string') throw new BadRequestException('Código de plan inválido.');
      const code = input.code.trim().toLowerCase();
      if (code.length < 2 || code.length > 30 || !PLAN_CODE_RE.test(code)) {
        throw new BadRequestException('El código del plan debe tener 2 a 30 caracteres (minúsculas, números y guiones).');
      }
      data.code = code;
    } else if (!partial) {
      throw new BadRequestException('El código del plan es obligatorio.');
    }

    if (input.name !== undefined) {
      if (typeof input.name !== 'string') throw new BadRequestException('Nombre de plan inválido.');
      const name = input.name.trim();
      if (name.length < 2 || name.length > 60) {
        throw new BadRequestException('El nombre del plan debe tener entre 2 y 60 caracteres.');
      }
      data.name = name;
    } else if (!partial) {
      throw new BadRequestException('El nombre del plan es obligatorio.');
    }

    if (input.priceClp !== undefined) {
      const n = parseInteger(input.priceClp);
      if (n === null || n < 0 || n > 100_000_000) {
        throw new BadRequestException('El precio mensual debe ser un entero entre 0 y 100.000.000 CLP.');
      }
      data.priceClp = n;
    }

    if (input.maxOrdersMonth !== undefined) {
      data.maxOrdersMonth = parseNullableLimit(input.maxOrdersMonth, 'pedidos por mes', 10_000_000);
    }

    if (input.maxStaff !== undefined) {
      const n = parseInteger(input.maxStaff);
      if (n === null || n < 1 || n > 1000) {
        throw new BadRequestException('El máximo de miembros debe ser un entero entre 1 y 1000.');
      }
      data.maxStaff = n;
    } else if (!partial) {
      throw new BadRequestException('El máximo de miembros es obligatorio.');
    }

    if (input.maxWaSessions !== undefined) {
      const n = parseInteger(input.maxWaSessions);
      if (n === null || n < 1 || n > 100) {
        throw new BadRequestException('El máximo de sesiones de WhatsApp debe ser un entero entre 1 y 100.');
      }
      data.maxWaSessions = n;
    } else if (!partial) {
      throw new BadRequestException('El máximo de sesiones de WhatsApp es obligatorio.');
    }

    if (input.maxWaMessagesMonth !== undefined) {
      data.maxWaMessagesMonth = parseNullableLimit(input.maxWaMessagesMonth, 'mensajes de WhatsApp por mes', 10_000_000);
    }

    if (input.active !== undefined) {
      if (typeof input.active !== 'boolean') throw new BadRequestException('El campo "activo" debe ser booleano.');
      data.active = input.active;
    }

    return data;
  }

  /** Registro de auditoría con filtros y paginación (solo lectura). */
  async audit(query: AuditQuery): Promise<AuditResult> {
    const tenantId = (query.tenantId ?? '').trim();
    if (tenantId && !UUID_RE.test(tenantId)) throw new BadRequestException('Negocio inválido.');

    const action = (query.action ?? '').trim();
    if (action.length > 80) throw new BadRequestException('Acción inválida.');
    const actor = (query.actor ?? '').trim();
    if (actor.length > 120) throw new BadRequestException('Búsqueda de actor demasiado larga.');

    const from = this.parseDate(query.from, 'desde');
    const to = this.parseDate(query.to, 'hasta');
    if (from && to) {
      const endOfDay = new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1);
      if (from.getTime() > endOfDay.getTime()) {
        throw new BadRequestException('La fecha "desde" no puede ser posterior a "hasta".');
      }
    }

    const parsedPage = Number.parseInt(query.page ?? '', 10);
    const parsedLimit = Number.parseInt(query.limit ?? '', 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 100) : 25;

    const where: {
      tenantId?: string;
      action?: string;
      createdAt?: { gte?: Date; lte?: Date };
      actorUser?: { is: { OR: Array<{ email?: { contains: string; mode: 'insensitive' }; name?: { contains: string; mode: 'insensitive' } }> } };
    } = {};
    if (tenantId) where.tenantId = tenantId;
    if (action) where.action = action;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = from;
      if (to) where.createdAt.lte = new Date(to.getTime() + 24 * 60 * 60 * 1000 - 1);
    }
    if (actor) {
      where.actorUser = {
        is: {
          OR: [
            { email: { contains: actor, mode: 'insensitive' } },
            { name: { contains: actor, mode: 'insensitive' } },
          ],
        },
      };
    }

    const [rows, total, actionRows] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          tenant: { select: { id: true, name: true, slug: true } },
          actorUser: { select: { id: true, email: true, name: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.groupBy({ by: ['action'], orderBy: { action: 'asc' } }),
    ]);

    return {
      items: rows.map((row) => ({
        id: String(row.id),
        createdAt: row.createdAt,
        action: row.action,
        actorType: row.actorType,
        actor: row.actorUser,
        tenant: row.tenant,
        entityType: row.entityType,
        entityId: row.entityId,
        metadata: row.metadata,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      actions: actionRows.map((a) => a.action),
    };
  }

  /** Convierte YYYY-MM-DD en fecha UTC de inicio de día; lanza 400 si es inválida. */
  private parseDate(value: string | undefined, label: string): Date | null {
    const raw = (value ?? '').trim();
    if (!raw) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      throw new BadRequestException(`Fecha "${label}" inválida (usa AAAA-MM-DD).`);
    }
    const date = new Date(`${raw}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
      throw new BadRequestException(`Fecha "${label}" inválida.`);
    }
    return date;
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

  /** Inicia una impersonación del negocio con motivo obligatorio (solo admin de plataforma). */
  async startImpersonation(
    actorRole: string,
    actorUserId: string,
    tenantId: string,
    reasonRaw: unknown,
    token: string | null,
  ): Promise<{ ok: true; tenant: { id: string; slug: string; name: string } }> {
    if (actorRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede entrar como negocio.');
    }
    const reason = typeof reasonRaw === 'string' ? reasonRaw.trim() : '';
    if (reason.length < 5 || reason.length > 300) {
      throw new BadRequestException('Indica un motivo de entre 5 y 300 caracteres para la impersonación.');
    }
    if (!UUID_RE.test(tenantId)) throw new NotFoundException('Negocio no encontrado.');
    if (!token) throw new UnauthorizedException('Sesión inválida o expirada.');

    const tokenHash = hashToken(token);
    const [tenant, session] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, slug: true, name: true } }),
      this.prisma.authSession.findUnique({ where: { tokenHash } }),
    ]);
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now() || session.userId !== actorUserId) {
      throw new UnauthorizedException('Sesión inválida o expirada.');
    }
    if (session.impersonatedTenantId) {
      throw new BadRequestException('Ya hay una impersonación activa. Sal de ella antes de iniciar otra.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.authSession.update({
        where: { id: session.id },
        data: { impersonatedTenantId: tenantId, platformActorId: actorUserId },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          actorType: 'platform_user',
          actorUserId,
          action: 'tenant.impersonation_started',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: { reason },
        },
      });
    });

    return { ok: true, tenant };
  }

  /** Termina la impersonación activa de la sesión actual. */
  async endImpersonation(actorUserId: string, token: string | null): Promise<{ ok: true; ended: boolean }> {
    if (!token) throw new UnauthorizedException('Sesión inválida o expirada.');
    const session = await this.prisma.authSession.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Sesión inválida o expirada.');
    }
    const tenantId = session.impersonatedTenantId;
    if (!tenantId) return { ok: true, ended: false };

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, slug: true, name: true },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.authSession.update({
        where: { id: session.id },
        data: { impersonatedTenantId: null, platformActorId: null },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          actorType: 'platform_user',
          actorUserId,
          action: 'tenant.impersonation_ended',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: { tenantSlug: tenant?.slug ?? null, tenantName: tenant?.name ?? null },
        },
      });
    });

    return { ok: true, ended: true };
  }
}

function parseInteger(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isInteger(n) ? n : null;
  }
  return null;
}

function parseNullableLimit(value: unknown, label: string, max: number): number | null {
  if (value === null || value === '') return null;
  const n = parseInteger(value);
  if (n === null || n < 1 || n > max) {
    throw new BadRequestException(
      `El límite de ${label} debe ser un entero entre 1 y ${max}, o quedar vacío para ilimitado.`,
    );
  }
  return n;
}
