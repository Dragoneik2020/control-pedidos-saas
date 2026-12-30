import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Plan } from '@prisma/client';
import { hashToken } from '../auth/auth.service';
import { getConfig } from '../config';
import { paymentFailedEmail } from '../email/email-templates';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsageService } from '../usage/usage.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { MercadoPagoService } from '../billing/mercado-pago.service';
import { resolveTenantAccess } from '../tenants/tenant-access';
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

export interface DeleteTenantResult {
  ok: true;
  id: string;
  slug: string;
  name: string;
  counts: {
    memberships: number;
    invitations: number;
    orders: number;
    sheets: number;
    waSessions: number;
    subscriptions: number;
  };
  whatsappRemoteCleaned: number;
}

export interface DeleteUserResult {
  ok: true;
  id: string;
  email: string;
  memberships: number;
  sessions: number;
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

export interface BillingPlan {
  id: string;
  code: string;
  name: string;
  priceClp: number;
  maxOrdersMonth: number | null;
  maxStaff: number;
  maxWaSessions: number;
  maxWaMessagesMonth: number | null;
}

export interface BillingResult {
  ok: true;
  plan: BillingPlan;
  subscription?: {
    id: string;
    planCode: string;
    planName: string;
    status: string;
    provider: string;
    providerSubscriptionId: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  usage: { period: string; ordersCreated: number; waMessagesSent: number };
  plans: BillingPlan[];
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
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
    memberships: Array<{ tenantName: string; tenantSlug: string; role: string; status: string }>;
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
    private readonly mercadoPago: MercadoPagoService,
    private readonly usageService: UsageService,
    private readonly email: EmailService,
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
          include: {
            platformUser: true,
            memberships: {
              include: { tenant: { select: { name: true, slug: true } } },
              orderBy: { createdAt: 'asc' },
            },
          },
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
        memberships: u.memberships.map((m) => ({
          tenantName: m.tenant.name,
          tenantSlug: m.tenant.slug,
          role: m.role,
          status: m.status,
        })),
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

  /**
   * Elimina un negocio y todos sus datos relacionados (solo admin de
   * plataforma). Exige confirmar escribiendo el slug exacto del negocio.
   * Antes intenta borrar la sesión remota de WhatsApp (tolerante a fallos);
   * el borrado local es en cascada y deja registro en auditoría sin tenant.
   */
  async deleteTenant(
    actorRole: string,
    actorUserId: string,
    tenantId: string,
    confirmRaw: unknown,
  ): Promise<DeleteTenantResult> {
    if (actorRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede eliminar negocios.');
    }
    if (!UUID_RE.test(tenantId)) throw new NotFoundException('Negocio no encontrado.');
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        plan: { select: { code: true } },
        _count: {
          select: {
            memberships: true,
            invitations: true,
            orderIndex: true,
            tenantSheets: true,
            waSessions: true,
            subscriptions: true,
          },
        },
      },
    });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    const confirm = typeof confirmRaw === 'string' ? confirmRaw.trim().toLowerCase() : '';
    if (confirm !== tenant.slug.toLowerCase()) {
      throw new BadRequestException(`Para eliminar el negocio escribe su enlace exacto: ${tenant.slug}`);
    }

    const counts = {
      memberships: tenant._count.memberships,
      invitations: tenant._count.invitations,
      orders: tenant._count.orderIndex,
      sheets: tenant._count.tenantSheets,
      waSessions: tenant._count.waSessions,
      subscriptions: tenant._count.subscriptions,
    };

    let whatsappRemoteCleaned = 0;
    try {
      const cleaned = await this.whatsapp.deleteForTenant(tenantId);
      whatsappRemoteCleaned = cleaned.remoteCleaned;
    } catch (err) {
      this.logger.warn(
        `No se pudieron eliminar las sesiones remotas de WhatsApp del negocio ${tenant.slug}: ${
          err instanceof Error ? err.message : 'error'
        }`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.tenant.delete({ where: { id: tenantId } });
      await tx.auditLog.create({
        data: {
          tenantId: null,
          actorType: 'platform_user',
          actorUserId,
          action: 'tenant.deleted',
          entityType: 'tenant',
          entityId: tenantId,
          metadata: {
            tenantId,
            slug: tenant.slug,
            name: tenant.name,
            planCode: tenant.plan.code,
            counts,
            whatsappRemoteCleaned,
            actorRole,
          },
        },
      });
    });

    return { ok: true, id: tenantId, slug: tenant.slug, name: tenant.name, counts, whatsappRemoteCleaned };
  }

  /**
   * Elimina una cuenta de usuario (solo admin de plataforma). Exige confirmar
   * con el correo exacto. Protege la propia cuenta, las cuentas de plataforma,
   * las cuentas dueñas de conexiones de Drive y las que son único dueño activo
   * de algún negocio (para no dejar negocios huérfanos).
   */
  async deleteUser(
    actorRole: string,
    actorUserId: string,
    userId: string,
    confirmRaw: unknown,
  ): Promise<DeleteUserResult> {
    if (actorRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede eliminar cuentas.');
    }
    if (!UUID_RE.test(userId)) throw new NotFoundException('Cuenta no encontrada.');
    if (userId === actorUserId) {
      throw new BadRequestException('No puedes eliminar tu propia cuenta desde el panel.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        platformUser: true,
        googleConnections: { include: { tenant: { select: { name: true } } } },
        memberships: { include: { tenant: { select: { name: true, slug: true } } } },
        _count: { select: { authSessions: true } },
      },
    });
    if (!user) throw new NotFoundException('Cuenta no encontrada.');

    if (user.platformUser) {
      throw new BadRequestException(
        'No se puede eliminar una cuenta con acceso al panel de plataforma. Quítale primero el rol de plataforma.',
      );
    }

    const confirm = typeof confirmRaw === 'string' ? confirmRaw.trim().toLowerCase() : '';
    if (confirm !== user.email.toLowerCase()) {
      throw new BadRequestException(`Para eliminar la cuenta escribe su correo exacto: ${user.email}`);
    }

    if (user.googleConnections.length > 0) {
      const names = user.googleConnections.map((g) => g.tenant.name).join(', ');
      throw new ConflictException(
        `La cuenta es dueña de la conexión de Google Drive de: ${names}. Elimina primero ese negocio antes de borrar la cuenta.`,
      );
    }

    const ownerMemberships = user.memberships.filter((m) => m.role === 'owner' && m.status === 'active');
    if (ownerMemberships.length > 0) {
      const tenantIds = ownerMemberships.map((m) => m.tenantId);
      const otherOwners = await this.prisma.membership.findMany({
        where: { tenantId: { in: tenantIds }, role: 'owner', status: 'active', userId: { not: userId } },
        select: { tenantId: true },
      });
      const covered = new Set(otherOwners.map((o) => o.tenantId));
      const orphaned = ownerMemberships.filter((m) => !covered.has(m.tenantId)).map((m) => m.tenant.name);
      if (orphaned.length > 0) {
        throw new ConflictException(
          `La cuenta es la única dueña de: ${orphaned.join(', ')}. Agrega otro dueño o elimina ese negocio antes de borrar la cuenta.`,
        );
      }
    }

    const membershipSummary = user.memberships.map((m) => ({
      tenantId: m.tenantId,
      tenantSlug: m.tenant.slug,
      tenantName: m.tenant.name,
      role: m.role,
      status: m.status,
    }));
    const memberships = membershipSummary.length;
    const sessions = user._count.authSessions;

    await this.prisma.$transaction(async (tx) => {
      await tx.user.delete({ where: { id: userId } });
      await tx.auditLog.create({
        data: {
          tenantId: null,
          actorType: 'platform_user',
          actorUserId,
          action: 'user.deleted',
          entityType: 'user',
          entityId: userId,
          metadata: {
            userId,
            email: user.email,
            name: user.name,
            memberships: membershipSummary,
            sessions,
            actorRole,
          },
        },
      });
    });

    return { ok: true, id: userId, email: user.email, memberships, sessions };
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

  /** Estado de facturación: plan actual, uso del mes, suscripción y planes disponibles. */
  async getBilling(userId: string, tenantId: string): Promise<BillingResult> {
    await resolveTenantAccess(this.prisma, userId, tenantId, ['owner']);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    const [sub, plans] = await Promise.all([
      this.prisma.subscription.findFirst({ where: { tenantId } }),
      this.prisma.plan.findMany({ where: { active: true }, orderBy: { priceClp: 'asc' } }),
    ]);

    const period = this.usageService.periodFor(tenant.timezone);
    const counter = await this.prisma.usageCounter.findUnique({
      where: { tenantId_period: { tenantId, period } },
    });

    return {
      ok: true,
      plan: this.planView(tenant.plan),
      subscription: sub
        ? {
            id: sub.id,
            planCode: plans.find((p) => p.id === sub.planId)?.code ?? '',
            planName: plans.find((p) => p.id === sub.planId)?.name ?? '',
            status: sub.status,
            provider: sub.provider,
            providerSubscriptionId: sub.providerSubscriptionId,
            currentPeriodStart: sub.currentPeriodStart?.toISOString() ?? null,
            currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          }
        : null,
      usage: {
        period,
        ordersCreated: counter?.ordersCreated ?? 0,
        waMessagesSent: counter?.waMessagesSent ?? 0,
      },
      plans: plans.map((p) => this.planView(p)),
    };
  }

  private planView(p: Plan): BillingPlan {
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      priceClp: p.priceClp,
      maxOrdersMonth: p.maxOrdersMonth,
      maxStaff: p.maxStaff,
      maxWaSessions: p.maxWaSessions,
      maxWaMessagesMonth: p.maxWaMessagesMonth,
    };
  }

  /** Crea una preferencia de pago en el proveedor y guarda la suscripción (trial de 30 días). */
  async createSubscription(
    userId: string,
    tenantId: string,
    planId: string,
  ): Promise<{ ok: true; preferenceId: string; initPoint?: string; error?: string }> {
    await resolveTenantAccess(this.prisma, userId, tenantId, ['owner'], true);
    const plan = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan no encontrado.');
    if (plan.code === 'trial') throw new BadRequestException('El plan trial no admite suscripciones; elige basico o pro.');
    if (!plan.active) throw new BadRequestException('El plan no está activo.');

    const apiUrl = getConfig().API_URL;
    const result = await this.mercadoPago.createPreference(
      tenantId,
      plan.code,
      `${apiUrl}/tenants/${tenantId}/billing/success`,
      `${apiUrl}/tenants/${tenantId}/billing/failure`,
    );
    if (!result.ok) return { ok: true, preferenceId: '', error: result.error };

    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const existing = await this.prisma.subscription.findFirst({ where: { tenantId } });
    if (existing) {
      await this.prisma.subscription.update({
        where: { id: existing.id },
        data: {
          planId: plan.id,
          provider: 'mercadopago',
          providerSubscriptionId: result.preferenceId,
          status: 'trialing',
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
        },
      });
      await this.recordSubscriptionAudit(tenantId, 'subscription.updated', existing.id, {
        provider: 'mercadopago',
        planCode: plan.code,
        preferenceId: result.preferenceId,
      });
    } else {
      const created = await this.prisma.subscription.create({
        data: {
          tenantId,
          planId: plan.id,
          provider: 'mercadopago',
          providerCustomerId: '',
          providerSubscriptionId: result.preferenceId,
          status: 'trialing',
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        },
      });
      await this.recordSubscriptionAudit(tenantId, 'subscription.created', created.id, {
        provider: 'mercadopago',
        planCode: plan.code,
        preferenceId: result.preferenceId,
      });
    }

    return { ok: true, preferenceId: result.preferenceId ?? '', initPoint: result.initPoint };
  }

  /** Enlace al portal de cliente del proveedor. */
  async getPortalUrl(userId: string, tenantId: string): Promise<{ ok: true; url: string }> {
    await resolveTenantAccess(this.prisma, userId, tenantId, ['owner']);
    const url = process.env.MERCADO_PAGO_PORTAL_URL ?? 'https://www.mercadopago.com';
    return { ok: true, url };
  }

  /** Webhook firmado del proveedor de pagos (interno). */
  async handleWebhook(body: unknown, signature: string): Promise<{ ok: true; verified: boolean }> {
    const verified = this.mercadoPago.verifyWebhookSignature(
      typeof body === 'string' ? body : JSON.stringify(body ?? {}),
      signature,
    );
    if (!verified) throw new UnauthorizedException('Firma de webhook inválida.');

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

    const eventType =
      typeof payload.type === 'string'
        ? payload.type
        : typeof payload.event === 'string'
          ? payload.event
          : 'unknown';
    const data: Record<string, unknown> =
      payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
        ? (payload.data as Record<string, unknown>)
        : payload;

    // Idempotencia: registrar cada evento una sola vez (provider + eventId).
    const eventId =
      typeof payload.id === 'string'
        ? payload.id
        : typeof payload.eventId === 'string'
          ? payload.eventId
          : eventType;
    const existingEvent = await this.prisma.webhookEvent.findUnique({
      where: { provider_eventId: { provider: 'mercadopago', eventId } },
    });
    if (!existingEvent) {
      await this.prisma.webhookEvent.create({
        data: {
          provider: 'mercadopago',
          eventId,
          type: eventType,
          payload: payload as Prisma.InputJsonValue,
        },
      });
    }

    // Buscar la suscripción asociada (por providerSubscriptionId o tenantId).
    const providerSubId =
      typeof data.providerSubscriptionId === 'string'
        ? data.providerSubscriptionId
        : typeof data.id === 'string'
          ? data.id
          : null;
    let sub = providerSubId
      ? await this.prisma.subscription.findFirst({ where: { providerSubscriptionId: providerSubId } })
      : null;
    if (!sub) {
      const tenantId = typeof data.tenantId === 'string' ? data.tenantId : null;
      if (tenantId) sub = await this.prisma.subscription.findFirst({ where: { tenantId } });
    }

    // Determinar el nuevo estado de la suscripción.
    let status: string | null = null;
    if (typeof data.status === 'string') status = data.status;
    if (!status) {
      if (/cancel/i.test(eventType)) status = 'canceled';
      else if (/delay|past_due/i.test(eventType)) status = 'past_due';
      else if (/create|new|subscription/i.test(eventType)) status = 'trialing';
      else status = 'active';
    }
    const SUB_STATUSES = ['trialing', 'active', 'past_due', 'canceled', 'unpaid'];
    if (!status || !SUB_STATUSES.includes(status)) {
      throw new BadRequestException('Estado de suscripción inválido.');
    }

    if (sub) {
      const updated = await this.prisma.subscription.update({
        where: { id: sub.id },
        data: {
          status,
          currentPeriodStart:
            typeof data.currentPeriodStart === 'string'
              ? new Date(data.currentPeriodStart)
              : sub.currentPeriodStart,
          currentPeriodEnd:
            typeof data.currentPeriodEnd === 'string'
              ? new Date(data.currentPeriodEnd)
              : sub.currentPeriodEnd,
          cancelAtPeriodEnd:
            typeof data.cancelAtPeriodEnd === 'boolean'
              ? data.cancelAtPeriodEnd
              : sub.cancelAtPeriodEnd,
        },
      });
      await this.recordSubscriptionAudit(sub.tenantId, 'subscription.updated', updated.id, {
        provider: 'mercadopago',
        event: eventType,
        eventId,
        status: updated.status,
      });
      if (updated.status === 'past_due') {
        await this.sendPaymentFailedEmail(sub.tenantId);
      }
    }

    return { ok: true, verified: true };
  }

  /** Aviso de pago fallido al dueño del negocio; nunca hace fallar el webhook. */
  private async sendPaymentFailedEmail(tenantId: string): Promise<void> {
    try {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        include: {
          memberships: {
            where: { role: 'owner', status: 'active' },
            include: { user: { select: { email: true } } },
          },
        },
      });
      const to = tenant?.memberships[0]?.user.email;
      if (!tenant || !to) return;
      const content = paymentFailedEmail({
        businessName: tenant.name,
        billingUrl: `${getConfig().APP_URL.replace(/\/+$/, '')}/${tenant.slug}/facturacion`,
      });
      const result = await this.email.send({ to, ...content });
      if (!result.ok) this.logger.warn(`No se pudo avisar el pago fallido: ${result.error ?? 'error'}`);
    } catch (err) {
      this.logger.warn(`No se pudo avisar el pago fallido: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Registra una auditoría para la suscripción. */
  private async recordSubscriptionAudit(
    tenantId: string,
    action: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorType: 'user',
        actorUserId: null,
        action,
        entityType: 'subscription',
        entityId,
        metadata: metadata as Prisma.InputJsonValue,
      },
    });
  }
}
