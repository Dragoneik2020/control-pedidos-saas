import { Controller, Delete, Get, Param, Post, Put, Body, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { WhatsappService, type TemplateView, type WhatsappStatus } from './whatsapp.service';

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

  /** Plantillas de mensajes del negocio. */
  @Get('templates')
  async templates(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<TemplateView[]> {
    return this.whatsapp.listTemplates(user.id, tenantId);
  }

  /** Guarda la plantilla de un evento. */
  @Put('templates/:event')
  async saveTemplate(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('event') event: string,
    @Body() body: unknown,
  ): Promise<TemplateView> {
    return this.whatsapp.saveTemplate(user.id, tenantId, event, body);
  }

  /** Restaura la plantilla por defecto de un evento. */
  @Delete('templates/:event')
  async resetTemplate(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('event') event: string,
  ): Promise<TemplateView> {
    return this.whatsapp.resetTemplate(user.id, tenantId, event);
  }
}
