import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { User } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { getConfig } from '../config';
import { hashToken } from '../auth/auth.service';
import { invitationEmail } from '../email/email-templates';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { resolveTenantAccess, type TenantAccess } from '../tenants/tenant-access';
import { assertTenantWritable } from '../tenants/tenant-status';

export interface MemberView {
  userId: string;
  email: string;
  name: string | null;
  role: string;
  status: string;
  createdAt: Date;
}

export type InviteResult =
  | { kind: 'member'; member: MemberView }
  | { kind: 'invitation'; email: string; role: string; inviteUrl: string; expiresAt: Date };

export interface InvitationView {
  tenantName: string;
  tenantSlug: string;
  email: string;
  role: string;
  expiresAt: Date;
  accepted: boolean;
}

export interface PendingInvitationView {
  id: string;
  email: string;
  role: string;
  expiresAt: Date;
  createdAt: Date;
}

const ASSIGNABLE_ROLES = ['admin', 'operator'];
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class MembersService {
  private readonly logger = new Logger(MembersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  /** Lista los miembros del negocio (cualquier miembro activo). */
  async list(userId: string, tenantId: string): Promise<MemberView[]> {
    await this.requireMembership(userId, tenantId);
    const members = await this.prisma.membership.findMany({
      where: { tenantId },
      include: { user: true },
      orderBy: { createdAt: 'asc' },
    });
    return members.map((m) => ({
      userId: m.userId,
      email: m.user.email,
      name: m.user.name,
      role: m.role,
      status: m.status,
      createdAt: m.createdAt,
    }));
  }

  /**
   * Invita a un correo: si la cuenta existe se agrega al equipo; si no,
   * se genera un enlace de invitación para aceptar tras el primer login.
   */
  async invite(actorId: string, tenantId: string, email: string, role: string): Promise<InviteResult> {
    await this.requireMembership(actorId, tenantId, ['owner', 'admin'], true);
    if (!ASSIGNABLE_ROLES.includes(role)) {
      throw new BadRequestException(`Rol inválido. Usa: ${ASSIGNABLE_ROLES.join(' o ')}.`);
    }
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new BadRequestException('Correo inválido.');
    }
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    const [active, pending] = await Promise.all([
      this.prisma.membership.count({ where: { tenantId, status: 'active' } }),
      this.prisma.invitation.count({
        where: { tenantId, acceptedAt: null, expiresAt: { gt: new Date() } },
      }),
    ]);
    if (active + pending >= tenant.plan.maxStaff) {
      throw new ConflictException(
        `Tu plan ${tenant.plan.name} permite hasta ${tenant.plan.maxStaff} miembros. Mejora tu plan para agregar más integrantes.`,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (user) {
      const existing = await this.prisma.membership.findUnique({
        where: { tenantId_userId: { tenantId, userId: user.id } },
      });
      if (existing) throw new ConflictException('Ese usuario ya pertenece al equipo.');
      const membership = await this.prisma.membership.create({
        data: { tenantId, userId: user.id, role, status: 'active', invitedBy: actorId },
        include: { user: true },
      });
      return {
        kind: 'member',
        member: {
          userId: membership.userId,
          email: membership.user.email,
          name: membership.user.name,
          role: membership.role,
          status: membership.status,
          createdAt: membership.createdAt,
        },
      };
    }

    // Sin cuenta aún: invitación pendiente con token de un solo uso.
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
    await this.prisma.invitation.deleteMany({
      where: { tenantId, email: normalized, acceptedAt: null },
    });
    await this.prisma.invitation.create({
      data: { tenantId, email: normalized, role, tokenHash: hashToken(token), invitedBy: actorId, expiresAt },
    });
    const inviteUrl = `${getConfig().APP_URL.replace(/\/+$/, '')}/invitacion/${token}`;
    await this.sendInvitationEmail(normalized, tenant.name, role, inviteUrl, expiresAt);
    return {
      kind: 'invitation',
      email: normalized,
      role,
      inviteUrl,
      expiresAt,
    };
  }

  /** Correo con el enlace de invitación; nunca hace fallar la invitación. */
  private async sendInvitationEmail(
    to: string,
    businessName: string,
    role: string,
    inviteUrl: string,
    expiresAt: Date,
  ): Promise<void> {
    try {
      const content = invitationEmail({ businessName, role, inviteUrl, expiresAt });
      const result = await this.email.send({ to, ...content });
      if (!result.ok) this.logger.warn(`No se pudo enviar la invitación: ${result.error ?? 'error'}`);
    } catch (err) {
      this.logger.warn(`No se pudo enviar la invitación: ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Datos públicos mínimos de una invitación por token. */
  async getInvitation(token: string): Promise<InvitationView> {
    const invitation = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { tenant: true },
    });
    if (!invitation) throw new NotFoundException('Invitación no encontrada.');
    return {
      tenantName: invitation.tenant.name,
      tenantSlug: invitation.tenant.slug,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      accepted: Boolean(invitation.acceptedAt),
    };
  }

  /** Acepta una invitación (por token o por id) con la cuenta que coincida con el correo. */
  async accept(
    user: User,
    input: { token?: string; invitationId?: string },
  ): Promise<{ tenantSlug: string }> {
    const where = input.token
      ? { tokenHash: hashToken(input.token) }
      : input.invitationId
        ? { id: input.invitationId }
        : null;
    if (!where) throw new BadRequestException('Falta el token o id de la invitación.');
    const invitation = await this.prisma.invitation.findUnique({
      where,
      include: { tenant: { include: { plan: true } } },
    });
    if (!invitation) throw new NotFoundException('Invitación no encontrada.');
    if (invitation.acceptedAt) throw new ConflictException('Esta invitación ya fue usada.');
    if (invitation.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('La invitación expiró. Pide una nueva.');
    }
    if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new ForbiddenException(`Esta invitación es para ${invitation.email}.`);
    }
    await assertTenantWritable(this.prisma, invitation.tenantId);

    const existing = await this.prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId: invitation.tenantId, userId: user.id } },
    });
    if (!existing) {
      const active = await this.prisma.membership.count({
        where: { tenantId: invitation.tenantId, status: 'active' },
      });
      if (active >= invitation.tenant.plan.maxStaff) {
        throw new ConflictException(
          `Tu plan ${invitation.tenant.plan.name} permite hasta ${invitation.tenant.plan.maxStaff} miembros. Mejora tu plan para agregar más integrantes.`,
        );
      }
      await this.prisma.membership.create({
        data: {
          tenantId: invitation.tenantId,
          userId: user.id,
          role: invitation.role,
          status: 'active',
          invitedBy: invitation.invitedBy,
        },
      });
    }
    await this.prisma.invitation.update({
      where: { id: invitation.id },
      data: { acceptedAt: new Date() },
    });
    return { tenantSlug: invitation.tenant.slug };
  }

  /** Invitaciones pendientes del negocio (dueño/administrador). */
  async listInvitations(userId: string, tenantId: string): Promise<PendingInvitationView[]> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin']);
    const rows = await this.prisma.invitation.findMany({
      where: { tenantId, acceptedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      expiresAt: i.expiresAt,
      createdAt: i.createdAt,
    }));
  }

  /** Revoca una invitación pendiente. */
  async revokeInvitation(userId: string, tenantId: string, invitationId: string): Promise<{ ok: true }> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    await this.prisma.invitation.deleteMany({ where: { id: invitationId, tenantId } });
    return { ok: true };
  }

  /** Cambia el rol de un miembro (solo dueño). */
  async updateRole(actorId: string, tenantId: string, memberId: string, role: string): Promise<MemberView> {
    await this.requireMembership(actorId, tenantId, ['owner'], true);
    if (!['owner', 'admin', 'operator'].includes(role)) {
      throw new BadRequestException('Rol inválido.');
    }
    const target = await this.prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: memberId } },
      include: { user: true },
    });
    if (!target) throw new NotFoundException('Miembro no encontrado.');
    if (target.role === 'owner' && role !== 'owner') {
      await this.ensureNotLastOwner(tenantId, memberId);
    }
    const updated = await this.prisma.membership.update({
      where: { tenantId_userId: { tenantId, userId: memberId } },
      data: { role },
      include: { user: true },
    });
    return {
      userId: updated.userId,
      email: updated.user.email,
      name: updated.user.name,
      role: updated.role,
      status: updated.status,
      createdAt: updated.createdAt,
    };
  }

  /** Quita a un miembro (dueño/administrador; nunca al último dueño). */
  async remove(actorId: string, tenantId: string, memberId: string): Promise<{ ok: true }> {
    const actor = await this.requireMembership(actorId, tenantId, ['owner', 'admin'], true);
    if (actorId === memberId) {
      throw new BadRequestException('No puedes quitarte a ti mismo del equipo.');
    }
    const target = await this.prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: memberId } },
    });
    if (!target) throw new NotFoundException('Miembro no encontrado.');
    if (actor.role === 'admin' && target.role !== 'operator') {
      throw new ForbiddenException('Un administrador solo puede quitar operadores.');
    }
    if (target.role === 'owner') await this.ensureNotLastOwner(tenantId, memberId);
    await this.prisma.membership.delete({ where: { tenantId_userId: { tenantId, userId: memberId } } });
    return { ok: true };
  }

  private async ensureNotLastOwner(tenantId: string, memberId: string): Promise<void> {
    const owners = await this.prisma.membership.count({
      where: { tenantId, role: 'owner', status: 'active', NOT: { userId: memberId } },
    });
    if (owners === 0) {
      throw new ConflictException('El negocio debe conservar al menos un dueño.');
    }
  }

  private async requireMembership(
    userId: string,
    tenantId: string,
    roles?: string[],
    write = false,
  ): Promise<TenantAccess> {
    return resolveTenantAccess(this.prisma, userId, tenantId, roles, write);
  }
}
