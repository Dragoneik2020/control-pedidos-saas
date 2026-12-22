import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { MembersService, type InviteResult, type MemberView, type PendingInvitationView } from './members.service';

@Controller('tenants/:tenantId/members')
@UseGuards(AuthGuard)
export class MembersController {
  constructor(private readonly members: MembersService) {}

  /** Miembros del negocio. */
  @Get()
  async list(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<MemberView[]> {
    return this.members.list(user.id, tenantId);
  }

  /** Invita por correo: agrega al equipo o genera un enlace de invitación. */
  @Post()
  async invite(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Body() body: { email?: unknown; role?: unknown },
  ): Promise<InviteResult> {
    const email = typeof body.email === 'string' ? body.email : '';
    const role = typeof body.role === 'string' ? body.role : '';
    return this.members.invite(user.id, tenantId, email, role);
  }

  /** Invitaciones pendientes del negocio. */
  @Get('invitations')
  async invitations(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
  ): Promise<PendingInvitationView[]> {
    return this.members.listInvitations(user.id, tenantId);
  }

  /** Revoca una invitación pendiente. */
  @Delete('invitations/:invitationId')
  async revokeInvitation(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('invitationId') invitationId: string,
  ): Promise<{ ok: true }> {
    return this.members.revokeInvitation(user.id, tenantId, invitationId);
  }

  /** Cambia el rol de un miembro. */
  @Patch(':memberId')
  async updateRole(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('memberId') memberId: string,
    @Body() body: { role?: unknown },
  ): Promise<MemberView> {
    const role = typeof body.role === 'string' ? body.role : '';
    return this.members.updateRole(user.id, tenantId, memberId, role);
  }

  /** Quita a un miembro. */
  @Delete(':memberId')
  async remove(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('memberId') memberId: string,
  ): Promise<{ ok: true }> {
    return this.members.remove(user.id, tenantId, memberId);
  }
}
