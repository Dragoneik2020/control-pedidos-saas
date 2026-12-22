import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { WhatsappService, type WhatsappStatus } from './whatsapp.service';

@Controller('tenants/:tenantId/whatsapp')
@UseGuards(AuthGuard)
export class WhatsappController {
  constructor(private readonly whatsapp: WhatsappService) {}

  /** Estado de la sesión WhatsApp del negocio. */
  @Get('status')
  async status(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<WhatsappStatus> {
    return this.whatsapp.status(user.id, tenantId);
  }

  /** Inicia la sesión y devuelve el QR de vinculación. */
  @Post('session')
  async connect(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<WhatsappStatus> {
    return this.whatsapp.connect(user.id, tenantId);
  }

  /** Detiene la sesión del negocio. */
  @Post('session/close')
  async close(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<{ ok: true }> {
    return this.whatsapp.close(user.id, tenantId);
  }
}
