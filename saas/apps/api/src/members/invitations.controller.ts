import { BadRequestException, Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { MembersService, type InvitationView } from './members.service';

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly members: MembersService) {}

  /** Datos de la invitación por token (para la página de aceptación). */
  @Get(':token')
  async get(@Param('token') token: string): Promise<InvitationView> {
    return this.members.getInvitation(token);
  }

  /** Acepta la invitación con la cuenta autenticada. */
  @Post('accept')
  @UseGuards(AuthGuard)
  async accept(
    @CurrentUser() user: User,
    @Body() body: { token?: unknown },
  ): Promise<{ tenantSlug: string }> {
    const token = typeof body.token === 'string' ? body.token : '';
    if (!token) throw new BadRequestException('Falta el token de la invitación.');
    return this.members.accept(user, token);
  }
}
