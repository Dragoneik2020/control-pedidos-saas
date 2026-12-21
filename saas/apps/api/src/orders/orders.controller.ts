import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { OrdersService, type AgendaDay, type OrderScope, type OrdersListResult } from './orders.service';

@Controller('tenants/:tenantId')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Pedidos del negocio (activos, historial o todos) leídos de la hoja. */
  @Get('orders')
  async list(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Query('scope') scope?: string,
  ): Promise<OrdersListResult> {
    const normalized: OrderScope = scope === 'history' || scope === 'all' ? scope : 'active';
    return this.orders.list(user.id, tenantId, normalized);
  }

  /** Pedidos agrupados por fecha de entrega. */
  @Get('agenda')
  async agenda(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<AgendaDay[]> {
    return this.orders.agenda(user.id, tenantId, from, to);
  }
}
