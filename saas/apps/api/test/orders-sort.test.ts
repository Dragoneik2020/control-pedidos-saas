import { describe, expect, it } from 'vitest';
import type { OrderRecord } from '@pedidos/google-drive';
import { sortOrdersByDelivery } from '../src/orders/orders.service';

function order(overrides: Partial<OrderRecord>): OrderRecord {
  return {
    id: 'P-0001',
    client: 'Cliente',
    phone: null,
    product: 'Torta',
    quantity: 1,
    amount: 1000,
    orderDate: '2026-12-20',
    deliveryDate: '2026-12-24',
    status: 'Pendiente',
    priority: 'Normal',
    notes: null,
    paid: false,
    location: 'pedidos',
    sheetRow: 2,
    ...overrides,
  };
}

describe('sortOrdersByDelivery', () => {
  it('ordena por fecha de entrega y deja los sin fecha al final', () => {
    const items = [
      order({ id: 'C', deliveryDate: null, sheetRow: 6 }),
      order({ id: 'A', deliveryDate: '2026-12-23', sheetRow: 4 }),
      order({ id: 'B', deliveryDate: '2026-12-21', sheetRow: 2 }),
    ];
    expect(sortOrdersByDelivery(items).map((o) => o.id)).toEqual(['B', 'A', 'C']);
  });

  it('mantiene el orden de ingreso cuando comparten fecha de entrega', () => {
    const items = [
      order({ id: 'A', deliveryDate: '2026-12-22', sheetRow: 5 }),
      order({ id: 'B', deliveryDate: '2026-12-22', sheetRow: 3 }),
    ];
    expect(sortOrdersByDelivery(items).map((o) => o.id)).toEqual(['B', 'A']);
  });
});
