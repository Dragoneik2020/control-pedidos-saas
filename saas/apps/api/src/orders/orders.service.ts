import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  isHistoryStatus,
  nextSheetRow,
  type OrderRecord,
} from '@pedidos/google-drive';
import {
  changeStatusSchema,
  createOrderSchema,
  formatOrderId,
  markPaidSchema,
  updateOrderSchema,
} from '@pedidos/shared';
import type { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { GoogleService } from '../google/google.service';
import { NotificationsService } from '../notifications/notifications.service';
import { resolveTenantAccess } from '../tenants/tenant-access';
import { UsageService } from '../usage/usage.service';

export type OrderScope = 'active' | 'history' | 'all';
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;
export type MarkPaidInput = z.infer<typeof markPaidSchema>;

export interface OrdersListResult {
  items: OrderRecord[];
  issues: Array<{ code: string; message: string }>;
  nextOrderSeq: number;
}

export interface AgendaDay {
  date: string;
  orders: OrderRecord[];
}

/** Último estado de un aviso WhatsApp del pedido (visible en su detalle). */
export interface OrderMessageStatus {
  id: string;
  event: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

export type OrderDetail = OrderRecord & { whatsappMessages: OrderMessageStatus[] };

interface LocatedOrder {
  order: OrderRecord;
  location: OrderRecord['location'];
}

const WRITE_ROLES = ['owner', 'admin', 'operator'];

/** Ordena pedidos activos por fecha de entrega (los sin fecha al final). */
export function sortOrdersByDelivery(items: OrderRecord[]): OrderRecord[] {
  return [...items].sort((a, b) => {
    const da = a.deliveryDate ?? '9999-12-31';
    const db = b.deliveryDate ?? '9999-12-31';
    return da.localeCompare(db) || a.sheetRow - b.sheetRow;
  });
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly google: GoogleService,
    private readonly notifications: NotificationsService,
    private readonly usage: UsageService,
  ) {}

  /** Lista pedidos leyendo la hoja del negocio (requiere membresía activa). */
  async list(userId: string, tenantId: string, scope: OrderScope): Promise<OrdersListResult> {
    await this.requireAccess(userId, tenantId);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const raw =
      scope === 'history'
        ? state.history
        : scope === 'all'
          ? [...state.orders, ...state.history]
          : state.orders;
    const items = scope === 'active' ? sortOrdersByDelivery(raw) : raw;
    return { items, issues: state.issues, nextOrderSeq: state.nextOrderSeq };
  }

  /** Pedidos agrupados por fecha de entrega para el calendario. */
  async agenda(userId: string, tenantId: string, from?: string, to?: string): Promise<AgendaDay[]> {
    const { items } = await this.list(userId, tenantId, 'all');
    const days = new Map<string, OrderRecord[]>();
    for (const order of items) {
      const date = order.deliveryDate;
      if (!date) continue;
      if (from && date < from) continue;
      if (to && date > to) continue;
      const list = days.get(date) ?? [];
      list.push(order);
      days.set(date, list);
    }
    return [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, orders]) => ({ date, orders }));
  }

  /** Crea un pedido en la hoja y avanza el contador de IDs. */
  async create(userId: string, tenantId: string, input: CreateOrderInput): Promise<OrderRecord> {
    await this.requireAccess(userId, tenantId, WRITE_ROLES, true);
    await this.usage.assertOrderQuota(tenantId);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    if (state.issues.some((i) => i.code === 'TENANT_MISMATCH')) {
      throw new BadRequestException('La hoja vinculada pertenece a otro negocio.');
    }
    const seq = state.nextOrderSeq;
    const row = nextSheetRow(state.orders, 'pedidos');
    const order: Omit<OrderRecord, 'location' | 'sheetRow'> = {
      id: formatOrderId(seq),
      client: input.client,
      phone: input.phone ?? null,
      product: input.product,
      quantity: input.quantity,
      amount: input.amount,
      orderDate: input.orderDate ?? new Date().toISOString().slice(0, 10),
      deliveryDate: input.deliveryDate,
      status: input.status,
      priority: input.priority,
      notes: input.notes ?? null,
      paid: input.paid,
    };
    await client.appendOrder({ spreadsheetId, row, order, nextOrderSeq: seq + 1 });
    const created: OrderRecord = { ...order, location: 'pedidos', sheetRow: row };
    await this.usage.recordOrder(tenantId);
    const event = input.status === 'Pendiente' ? 'nuevo' : input.status;
    await this.notifications.enqueueForOrder(tenantId, created, event);
    return created;
  }

  /** Cambia el estado y mueve el pedido entre Pedidos e Historial si corresponde. */
  async changeStatus(
    userId: string,
    tenantId: string,
    orderId: string,
    input: ChangeStatusInput,
  ): Promise<OrderRecord> {
    await this.requireAccess(userId, tenantId, WRITE_ROLES, true);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const found = findOrder(state.orders, state.history, orderId);
    if (!found) throw new NotFoundException('Pedido no encontrado.');

    const { location, sheetRow, ...base } = found.order;
    const updated = { ...base, status: input.status };
    const target = isHistoryStatus(input.status) ? 'historial' : 'pedidos';
    let finalRow = sheetRow;
    if (target === location) {
      await client.updateOrderRow({ spreadsheetId, location, row: sheetRow, order: updated });
    } else {
      const targetRows = target === 'historial' ? state.history : state.orders;
      const toRow = nextSheetRow(targetRows, target);
      await client.moveOrderRow({
        spreadsheetId,
        from: location,
        fromRow: sheetRow,
        to: target,
        toRow,
        order: updated,
      });
      finalRow = toRow;
    }
    const result: OrderRecord = { ...updated, location: target, sheetRow: finalRow };
    if (input.status !== found.order.status && input.status !== 'Pendiente') {
      await this.notifications.enqueueForOrder(tenantId, result, input.status);
    }
    return result;
  }

  /** Marca o desmarca el pago de un pedido. */
  async setPaid(userId: string, tenantId: string, orderId: string, input: MarkPaidInput): Promise<OrderRecord> {
    await this.requireAccess(userId, tenantId, WRITE_ROLES, true);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const found = findOrder(state.orders, state.history, orderId);
    if (!found) throw new NotFoundException('Pedido no encontrado.');
    await client.setPaid({
      spreadsheetId,
      location: found.location,
      row: found.order.sheetRow,
      paid: input.paid,
    });
    return { ...found.order, paid: input.paid };
  }

  /** Detalle de un pedido por ID, con el estado de sus avisos de WhatsApp. */
  async getOne(userId: string, tenantId: string, orderId: string): Promise<OrderDetail> {
    await this.requireAccess(userId, tenantId);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const found = findOrder(state.orders, state.history, orderId);
    if (!found) throw new NotFoundException('Pedido no encontrado.');
    const rows = await this.prisma.waOutbox.findMany({
      where: { tenantId, orderId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        event: true,
        status: true,
        attempts: true,
        maxAttempts: true,
        lastError: true,
        createdAt: true,
        sentAt: true,
      },
    });
    return {
      ...found.order,
      whatsappMessages: rows.map((row) => ({
        id: row.id,
        event: row.event,
        status: row.status,
        attempts: row.attempts,
        maxAttempts: row.maxAttempts,
        lastError: row.lastError,
        createdAt: row.createdAt.toISOString(),
        sentAt: row.sentAt?.toISOString() ?? null,
      })),
    };
  }

  /** Edita campos del pedido (no el estado; para eso está changeStatus). */
  async update(
    userId: string,
    tenantId: string,
    orderId: string,
    input: UpdateOrderInput,
  ): Promise<OrderRecord> {
    await this.requireAccess(userId, tenantId, WRITE_ROLES, true);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const found = findOrder(state.orders, state.history, orderId);
    if (!found) throw new NotFoundException('Pedido no encontrado.');
    const { location, sheetRow, ...base } = found.order;
    const changes = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    const updated = { ...base, ...changes };
    await client.updateOrderRow({ spreadsheetId, location, row: sheetRow, order: updated });
    return { ...updated, location, sheetRow };
  }

  /** Elimina el pedido de la hoja (no toca el contador de IDs). */
  async remove(userId: string, tenantId: string, orderId: string): Promise<{ ok: true }> {
    await this.requireAccess(userId, tenantId, ['owner', 'admin'], true);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const found = findOrder(state.orders, state.history, orderId);
    if (!found) throw new NotFoundException('Pedido no encontrado.');
    await client.clearOrderRow({
      spreadsheetId,
      location: found.location,
      row: found.order.sheetRow,
    });
    return { ok: true };
  }

  private async requireAccess(
    userId: string,
    tenantId: string,
    roles?: string[],
    write = false,
  ): Promise<void> {
    await resolveTenantAccess(this.prisma, userId, tenantId, roles, write);
  }
}

function findOrder(orders: OrderRecord[], history: OrderRecord[], orderId: string): LocatedOrder | null {
  const inOrders = orders.find((o) => o.id === orderId);
  if (inOrders) return { order: inOrders, location: 'pedidos' };
  const inHistory = history.find((o) => o.id === orderId);
  if (inHistory) return { order: inHistory, location: 'historial' };
  return null;
}
