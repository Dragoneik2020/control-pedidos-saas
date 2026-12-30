import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Plan } from '@prisma/client';
import type { Request } from 'express';
import { PlatformGuard, type PlatformRequest } from './platform.guard';
import { TrialService, type TrialRunResult } from '../trials/trial.service';
import {
  PlatformService,
  type AuditQuery,
  type AuditResult,
  type DeleteTenantResult,
  type DeleteUserResult,
  type PlatformDetails,
  type PlatformMetrics,
  type PlatformTenant,
  type UpdateTenantInput,
} from './platform.service';

@Controller('platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly trials: TrialService,
  ) {}

  /** Métricas de la plataforma. */
  @Get('metrics')
  async metrics(): Promise<PlatformMetrics> {
    return this.platform.metrics();
  }

  /** Detalle real detrás de cada métrica. */
  @Get('details')
  async details(): Promise<PlatformDetails> {
    return this.platform.details();
  }

  /** Negocios con sus conexiones. */
  @Get('tenants')
  async tenants(): Promise<PlatformTenant[]> {
    return this.platform.tenants();
  }

  /** Planes disponibles. */
  @Get('plans')
  async plans(): Promise<Plan[]> {
    return this.platform.plans();
  }

  /** Registro de auditoría con filtros (negocio, acción, actor, fechas) y paginación. */
  @Get('audit')
  async audit(@Query() query: AuditQuery): Promise<AuditResult> {
    return this.platform.audit(query ?? {});
  }

  /** Edita nombre, slug y plan de un negocio. */
  @Patch('tenants/:tenantId')
  async updateTenant(
    @Req() req: PlatformRequest,
    @Param('tenantId') tenantId: string,
    @Body() body: UpdateTenantInput,
  ): Promise<PlatformTenant> {
    return this.platform.updateTenant(req.platformRole, req.user.id, tenantId, body ?? {});
  }

  /** Cambia el estado de un negocio (suspender/reactivar). */
  @Patch('tenants/:tenantId/status')
  async setStatus(
    @Req() req: PlatformRequest,
    @Param('tenantId') tenantId: string,
    @Body() body: { status?: unknown },
  ): Promise<{ id: string; status: string; whatsappClosed: boolean }> {
    const status = typeof body.status === 'string' ? body.status : '';
    return this.platform.setTenantStatus(req.platformRole, req.user.id, tenantId, status);
  }

  /** Elimina un negocio y todos sus datos (requiere confirmar con el slug). */
  @Delete('tenants/:tenantId')
  async deleteTenant(
    @Req() req: PlatformRequest,
    @Param('tenantId') tenantId: string,
    @Body() body: { confirm?: unknown },
  ): Promise<DeleteTenantResult> {
    return this.platform.deleteTenant(req.platformRole, req.user.id, tenantId, body?.confirm);
  }

  /** Elimina una cuenta de usuario (requiere confirmar con el correo). */
  @Delete('users/:userId')
  async deleteUser(
    @Req() req: PlatformRequest,
    @Param('userId') userId: string,
    @Body() body: { confirm?: unknown },
  ): Promise<DeleteUserResult> {
    return this.platform.deleteUser(req.platformRole, req.user.id, userId, body?.confirm);
  }

  /** Entra al panel de un negocio (impersonación) con motivo obligatorio. */
  @Post('tenants/:tenantId/impersonate')
  async impersonate(
    @Req() req: PlatformRequest,
    @Param('tenantId') tenantId: string,
    @Body() body: { reason?: unknown },
  ): Promise<{ ok: true; tenant: { id: string; slug: string; name: string } }> {
    return this.platform.startImpersonation(
      req.platformRole,
      req.user.id,
      tenantId,
      body?.reason,
      readSessionToken(req),
    );
  }

  /** Sale de la impersonación activa y vuelve al panel de plataforma. */
  @Delete('impersonation')
  async endImpersonation(@Req() req: PlatformRequest): Promise<{ ok: true; ended: boolean }> {
    return this.platform.endImpersonation(req.user.id, readSessionToken(req));
  }

  /** Ejecuta ahora la revisión de trials: avisos por correo y vencimientos. */
  @Post('trials/run')
  async runTrials(@Req() req: PlatformRequest): Promise<TrialRunResult> {
    if (req.platformRole !== 'admin') {
      throw new ForbiddenException('Solo un administrador de plataforma puede ejecutar la revisión de trials.');
    }
    return this.trials.run(req.user.id);
  }
}

function readSessionToken(req: Request): string | null {
  return (req.cookies as Record<string, string | undefined> | undefined)?.['saas_session'] ?? null;
}
