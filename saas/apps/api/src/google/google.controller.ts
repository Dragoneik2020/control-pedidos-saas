import { Body, Controller, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { Response } from 'express';
import { getConfig } from '../config';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { GoogleService, type AttachSheetInput, type AttachSheetResult, type DriveStatus } from './google.service';

@Controller()
export class GoogleController {
  constructor(private readonly google: GoogleService) {}

  /** Inicia la conexión de Drive para el negocio y redirige a Google. */
  @Get('tenants/:tenantId/google/connect')
  @UseGuards(AuthGuard)
  async connect(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.google.buildConnectUrl(user.id, tenantId);
    res.redirect(url);
  }

  /** Callback OAuth de Google Drive: guarda la conexión y vuelve al panel. */
  @Get('google/callback')
  async callback(
    @Query('state') state: string | undefined,
    @Query('code') code: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const config = getConfig();
    if (error || !state || !code) {
      res.redirect(`${config.APP_URL}/?drive=cancelado`);
      return;
    }
    try {
      const { tenantSlug } = await this.google.handleCallback(state, code);
      res.redirect(`${config.APP_URL}/${tenantSlug}?drive=conectado`);
    } catch {
      // Sin detalle para no filtrar tokens ni datos de la cuenta.
      res.redirect(`${config.APP_URL}/?drive=error`);
    }
  }

  /** Estado de la conexión Drive y de la hoja del negocio. */
  @Get('tenants/:tenantId/google/status')
  @UseGuards(AuthGuard)
  async status(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<DriveStatus> {
    return this.google.status(user.id, tenantId);
  }

  /** Crea la hoja de pedidos en el Drive conectado. */
  @Post('tenants/:tenantId/drive/sheets')
  @UseGuards(AuthGuard)
  async createSheet(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
  ): Promise<{ spreadsheetId: string; spreadsheetUrl: string | null; title: string }> {
    return this.google.createSheet(user.id, tenantId);
  }

  /** Vincula una hoja existente (por ID o enlace) y la migra a v2 si hace falta. */
  @Post('tenants/:tenantId/drive/sheets/attach')
  @UseGuards(AuthGuard)
  async attachSheet(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Body() body: AttachSheetInput,
  ): Promise<AttachSheetResult> {
    return this.google.attachSheet(user.id, tenantId, body ?? {});
  }

  /** Verifica la estructura de la hoja. */
  @Post('tenants/:tenantId/drive/sheets/verify')
  @UseGuards(AuthGuard)
  async verifySheet(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
  ): Promise<{ ok: boolean; issues: Array<{ code: string; message: string }>; title: string }> {
    return this.google.verifySheet(user.id, tenantId);
  }

  /** Repara la hoja sin borrar datos. */
  @Post('tenants/:tenantId/drive/sheets/repair')
  @UseGuards(AuthGuard)
  async repairSheet(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
  ): Promise<{ ok: boolean; issues: Array<{ code: string; message: string }> }> {
    return this.google.repairSheet(user.id, tenantId);
  }

  /** Desconecta la cuenta de Google del negocio (solo dueño). */
  @Post('tenants/:tenantId/google/disconnect')
  @UseGuards(AuthGuard)
  async disconnect(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<{ ok: true }> {
    return this.google.disconnect(user.id, tenantId);
  }
}
