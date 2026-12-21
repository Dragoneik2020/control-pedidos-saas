import { Injectable, NotFoundException } from '@nestjs/common';
import type { OrderRecord } from '@pedidos/google-drive';
import { PrismaService } from '../prisma/prisma.service';
import { GoogleService } from '../google/google.service';

export type OrderScope = 'active' | 'history' | 'all';

export interface OrdersListResult {
  items: OrderRecord[];
  issues: Array<{ code: string; message: string }>;
  nextOrderSeq: number;
}

export interface AgendaDay {
  date: string;
  orders: OrderRecord[];
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly google: GoogleService,
  ) {}

  /** Lista pedidos leyendo la hoja del negocio (requiere membresía activa). */
  async list(userId: string, tenantId: string, scope: OrderScope): Promise<OrdersListResult> {
    await this.requireAccess(userId, tenantId);
    const { client, spreadsheetId } = await this.google.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    const items =
      scope === 'history'
        ? state.history
        : scope === 'all'
          ? [...state.orders, ...state.history]
          : state.orders;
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

  private async requireAccess(userId: string, tenantId: string): Promise<void> {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, tenantId, status: 'active' },
    });
    if (!membership) throw new NotFoundException('Negocio no encontrado.');
  }
}
