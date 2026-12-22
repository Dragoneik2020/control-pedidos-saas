import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import type { Plan } from '@prisma/client';
import { PlatformGuard, type PlatformRequest } from './platform.guard';
import {
  PlatformService,
  type AuditQuery,
  type AuditResult,
  type PlatformDetails,
  type PlatformMetrics,
  type PlatformTenant,
  type UpdateTenantInput,
} from './platform.service';

@Controller('platform')
@UseGuards(PlatformGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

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
}
