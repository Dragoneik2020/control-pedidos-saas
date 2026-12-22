import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface MemberView {
  userId: string;
  email: string;
  name: string | null;
  role: string;
  status: string;
  createdAt: Date;
}

const ASSIGNABLE_ROLES = ['admin', 'operator'];

@Injectable()
export class MembersService {
  constructor(private readonly prisma: PrismaService) {}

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

  /** Invita por correo a un usuario ya registrado (respeta el límite del plan). */
  async invite(actorId: string, tenantId: string, email: string, role: string): Promise<MemberView> {
    await this.requireMembership(actorId, tenantId, ['owner', 'admin']);
    if (!ASSIGNABLE_ROLES.includes(role)) {
      throw new BadRequestException(`Rol inválido. Usa: ${ASSIGNABLE_ROLES.join(' o ')}.`);
    }
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) {
      throw new NotFoundException('No existe una cuenta con ese correo. Pídele que entre una vez con Google.');
    }
    const existing = await this.prisma.membership.findUnique({
      where: { tenantId_userId: { tenantId, userId: user.id } },
    });
    if (existing) throw new ConflictException('Ese usuario ya pertenece al equipo.');

    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    const active = await this.prisma.membership.count({ where: { tenantId, status: 'active' } });
    if (active >= tenant.plan.maxStaff) {
      throw new ConflictException(`Tu plan ${tenant.plan.name} permite hasta ${tenant.plan.maxStaff} miembros.`);
    }

    const membership = await this.prisma.membership.create({
      data: { tenantId, userId: user.id, role, status: 'active', invitedBy: actorId },
      include: { user: true },
    });
    return {
      userId: membership.userId,
      email: membership.user.email,
      name: membership.user.name,
      role: membership.role,
      status: membership.status,
      createdAt: membership.createdAt,
    };
  }

  /** Cambia el rol de un miembro (solo dueño). */
  async updateRole(actorId: string, tenantId: string, memberId: string, role: string): Promise<MemberView> {
    await this.requireMembership(actorId, tenantId, ['owner']);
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
    const actor = await this.requireMembership(actorId, tenantId, ['owner', 'admin']);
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

  private async requireMembership(userId: string, tenantId: string, roles?: string[]) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, tenantId, status: 'active' },
    });
    if (!membership) throw new NotFoundException('Negocio no encontrado.');
    if (roles && !roles.includes(membership.role)) {
      throw new ForbiddenException('Tu rol no permite esta acción.');
    }
    return membership;
  }
}
