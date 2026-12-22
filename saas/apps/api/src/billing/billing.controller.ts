import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PlatformService } from '../platform/platform.service';

/** Rutas de facturación por negocio: /tenants/:tenantId/billing, checkout y portal. */
@Controller('tenants/:tenantId')
@UseGuards(AuthGuard)
export class BillingController {
  constructor(private readonly platform: PlatformService) {}

  /** Estado de la suscripción y del plan del negocio. */
  @Get('billing')
  async getBilling(@CurrentUser() user: User, @Param('tenantId') tenantId: string) {
    return this.platform.getBilling(user.id, tenantId);
  }

  /** Crea una sesión de pago (preferencia) en el proveedor de pagos. */
  @Post('billing/checkout')
  async checkout(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Body() body: { planId?: string },
  ) {
    return this.platform.createSubscription(user.id, tenantId, body?.planId ?? '');
  }

  /** Enlace al portal de cliente del proveedor. */
  @Post('billing/portal')
  async portal(@CurrentUser() user: User, @Param('tenantId') tenantId: string) {
    return this.platform.getPortalUrl(user.id, tenantId);
  }
}
