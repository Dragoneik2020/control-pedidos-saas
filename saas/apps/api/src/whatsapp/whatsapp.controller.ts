import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  WhatsappService,
  type OutboxQuery,
  type OutboxView,
  type TemplateView,
  type WaSessionView,
  type WhatsappStatus,
} from './whatsapp.service';

@Controller('tenants/:tenantId/whatsapp')
@UseGuards(AuthGuard)
export class WhatsappController {
  constructor(private readonly whatsapp: WhatsappService) {}

  // ── Compatibilidad con el panel anterior ─────────────────────────────────

  /** Estado de la última sesión WhatsApp del negocio. */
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

  // ── Sesiones ─────────────────────────────────────────────────────────────

  /** Sesiones del tenant con estado, teléfono y última actividad. */
  @Get('sessions')
  async listSessions(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
  ): Promise<WaSessionView[]> {
    return this.whatsapp.listSessions(user.id, tenantId);
  }

  /** Crea la sesión en OpenWA y devuelve estado + QR. */
  @Post('sessions')
  async createSession(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
  ): Promise<WhatsappStatus> {
    return this.whatsapp.connect(user.id, tenantId);
  }

  /** Estado + QR vigente de una sesión (poll cada 3–5 s). */
  @Get('sessions/:sid/qr')
  async qr(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('sid') sid: string,
  ): Promise<WhatsappStatus> {
    return this.whatsapp.getQr(user.id, tenantId, sid);
  }

  /** Reinicia el flujo de QR. */
  @Post('sessions/:sid/reconnect')
  async reconnect(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('sid') sid: string,
  ): Promise<WhatsappStatus> {
    return this.whatsapp.reconnect(user.id, tenantId, sid);
  }

  /** Cierra sesión en WhatsApp (desvincula el teléfono). */
  @Post('sessions/:sid/logout')
  async logout(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('sid') sid: string,
  ): Promise<WhatsappStatus> {
    return this.whatsapp.logout(user.id, tenantId, sid);
  }

  /** Cierra y elimina la sesión en OpenWA (solo owner). */
  @Delete('sessions/:sid')
  async removeSession(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('sid') sid: string,
  ): Promise<{ ok: true }> {
    return this.whatsapp.remove(user.id, tenantId, sid);
  }

  /** Encola un mensaje de prueba a un número indicado. */
  @Post('sessions/:sid/test-message')
  async testMessage(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('sid') sid: string,
    @Body() body: unknown,
  ): Promise<{ ok: true; id: string }> {
    return this.whatsapp.testMessage(user.id, tenantId, sid, body);
  }

  // ── Outbox ───────────────────────────────────────────────────────────────

  /** Últimos mensajes encolados/enviados, con error y reintentos. */
  @Get('outbox')
  async outbox(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Query() query: OutboxQuery,
  ): Promise<OutboxView[]> {
    return this.whatsapp.listOutbox(user.id, tenantId, query ?? {});
  }

  /** Reencola un mensaje fallido o descartado. */
  @Post('outbox/:id/retry')
  async retryOutbox(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('id') id: string,
  ): Promise<{ ok: true; id: string; status: string }> {
    return this.whatsapp.retryOutbox(user.id, tenantId, id);
  }

  // ── Plantillas ───────────────────────────────────────────────────────────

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
