import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { User } from '@prisma/client';
import type { OrderRecord } from '@pedidos/google-drive';
import { changeStatusSchema, createOrderSchema, markPaidSchema, updateOrderSchema } from '@pedidos/shared';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  OrdersService,
  type AgendaDay,
  type OrderDetail,
  type OrderScope,
  type OrdersListResult,
} from './orders.service';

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

  /** Crea un pedido en la hoja. */
  @Post('orders')
  async create(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Body() body: unknown,
  ): Promise<OrderRecord> {
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join(' '));
    }
    return this.orders.create(user.id, tenantId, parsed.data);
  }

  /** Detalle de un pedido. */
  @Get('orders/:orderId')
  async getOne(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('orderId') orderId: string,
  ): Promise<OrderDetail> {
    return this.orders.getOne(user.id, tenantId, orderId);
  }

  /** Edita campos de un pedido. */
  @Patch('orders/:orderId')
  async update(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ): Promise<OrderRecord> {
    const parsed = updateOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join(' '));
    }
    return this.orders.update(user.id, tenantId, orderId, parsed.data);
  }

  /** Elimina un pedido de la hoja. */
  @Delete('orders/:orderId')
  async remove(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('orderId') orderId: string,
  ): Promise<{ ok: true }> {
    return this.orders.remove(user.id, tenantId, orderId);
  }

  /** Cambia el estado (y mueve entre pestañas si hace falta). */
  @Patch('orders/:orderId/status')
  async changeStatus(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ): Promise<OrderRecord> {
    const parsed = changeStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join(' '));
    }
    return this.orders.changeStatus(user.id, tenantId, orderId, parsed.data);
  }

  /** Marca o desmarca pagado. */
  @Patch('orders/:orderId/paid')
  async markPaid(
    @CurrentUser() user: User,
    @Param('tenantId') tenantId: string,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ): Promise<OrderRecord> {
    const parsed = markPaidSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join(' '));
    }
    return this.orders.setPaid(user.id, tenantId, orderId, parsed.data);
  }
}
