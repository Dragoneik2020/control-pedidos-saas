import {
  DEFAULT_TIMEZONE,
  DEFAULT_WA_TEMPLATES,
  ORDER_HEADERS,
  ORDER_STATUSES,
  PRIORITIES,
  SHEET_LAYOUT,
  SCHEMA_VERSION,
  type OrderStatus,
  type Priority,
  normalizeSheetDate,
  parseOrderId,
} from '@pedidos/shared';

export type SheetLocation = 'pedidos' | 'historial';

/** Pedido tal como vive en la hoja (columnas B..M). */
export interface OrderRecord {
  id: string;
  client: string;
  phone: string | null;
  product: string;
  quantity: number;
  amount: number;
  orderDate: string | null;
  deliveryDate: string | null;
  status: OrderStatus;
  priority: Priority;
  notes: string | null;
  paid: boolean;
  location: SheetLocation;
  sheetRow: number;
}

export interface SheetMeta {
  schemaVersion: number;
  tenantId: string | null;
  nextOrderSeq: number;
  installedAt: string | null;
  app: string | null;
}

export interface SheetValidationIssue {
  code: string;
  message: string;
}

function padRow(row: unknown[] | undefined, length = 12): unknown[] {
  const out = new Array<unknown>(length).fill('');
  for (let i = 0; i < length; i += 1) out[i] = row?.[i] ?? '';
  return out;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const normalized = value.trim().replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
    if (!normalized) return fallback;
    const n = Number(normalized);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function parsePaid(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    return v === 'true' || v === '1' || v === 'si' || v === 'sí' || v === 'pagado';
  }
  return false;
}

/**
 * Convierte una fila de la hoja (rango B..M) en un pedido.
 * Devuelve null si la fila no tiene un ID de pedido válido (`PED-###`).
 */
export function parseOrderRow(
  rawRow: unknown[] | undefined,
  rowNumber: number,
  timeZone = DEFAULT_TIMEZONE,
  location: SheetLocation = 'pedidos',
): OrderRecord | null {
  const row = padRow(rawRow);
  const id = String(row[0] ?? '').trim();
  if (!id || parseOrderId(id) === null) return null;

  const statusRaw = String(row[8] ?? '').trim();
  const status: OrderStatus = (ORDER_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as OrderStatus)
    : location === 'historial'
      ? 'Entregado'
      : 'Pendiente';
  const priorityRaw = String(row[9] ?? '').trim();
  const priority: Priority = (PRIORITIES as readonly string[]).includes(priorityRaw)
    ? (priorityRaw as Priority)
    : 'Media';

  const phoneRaw = String(row[2] ?? '').trim();
  const notesRaw = String(row[10] ?? '').trim();

  return {
    id,
    client: String(row[1] ?? '').trim(),
    phone: phoneRaw || null,
    product: String(row[3] ?? '').trim(),
    quantity: toFiniteNumber(row[4], 1),
    amount: toFiniteNumber(row[5], 0),
    orderDate: normalizeSheetDate(row[6], timeZone),
    deliveryDate: normalizeSheetDate(row[7], timeZone),
    status,
    priority,
    notes: notesRaw || null,
    paid: parsePaid(row[11]),
    location,
    sheetRow: rowNumber,
  };
}

/** Convierte un pedido a la fila B..M que se escribe en la hoja (RAW). */
export function orderToSheetRow(order: Omit<OrderRecord, 'location' | 'sheetRow'>): Array<string | number | boolean> {
  return [
    order.id,
    order.client,
    order.phone ?? '',
    order.product,
    order.quantity,
    order.amount,
    order.orderDate ?? '',
    order.deliveryDate ?? '',
    order.status,
    order.priority,
    order.notes ?? '',
    Boolean(order.paid),
  ];
}

/** Lee `_meta` (rango A:B) a partir de las filas devueltas por Sheets. */
export function parseSheetMeta(rows: unknown[][] | undefined): SheetMeta {
  const map = new Map<string, string>();
  for (const row of rows ?? []) {
    const key = String(row?.[0] ?? '').trim();
    if (!key) continue;
    const value = row?.[1];
    map.set(key, value === null || value === undefined ? '' : String(value));
  }
  const version = Number.parseInt(map.get('schema_version') ?? '', 10);
  const seq = Number.parseInt(map.get('next_order_seq') ?? '', 10);
  return {
    schemaVersion: Number.isFinite(version) ? version : 0,
    tenantId: map.get('tenant_id')?.trim() || null,
    nextOrderSeq: Number.isFinite(seq) && seq >= 1 ? seq : 1,
    installedAt: map.get('installed_at')?.trim() || null,
    app: map.get('app')?.trim() || null,
  };
}

/** Filas para escribir la tabla completa `_meta!A1:B5`. */
export function metaToValues(meta: SheetMeta): string[][] {
  return [
    ['schema_version', String(meta.schemaVersion)],
    ['tenant_id', meta.tenantId ?? ''],
    ['next_order_seq', String(meta.nextOrderSeq)],
    ['installed_at', meta.installedAt ?? ''],
    ['app', meta.app ?? ''],
  ];
}

/** Compara los encabezados de una fila (B..M) con los esperados por el esquema v2. */
export function headersMatch(row: unknown[] | undefined): boolean {
  const padded = padRow(row);
  return ORDER_HEADERS.every((expected, index) => String(padded[index] ?? '').trim() === expected);
}

/** Siguiente fila libre al final de la pestaña (Pedidos desde 6, Historial desde 2). */
export function nextSheetRow(records: Array<Pick<OrderRecord, 'sheetRow'>>, location: SheetLocation): number {
  const first = location === 'pedidos' ? SHEET_LAYOUT.orders.firstDataRow : SHEET_LAYOUT.history.firstDataRow;
  const max = records.reduce((acc, r) => Math.max(acc, r.sheetRow), first - 1);
  return max + 1;
}

/** Máximo número de secuencia usado en los IDs de pedidos presentes (0 si no hay). */
export function maxOrderSeq(orders: Array<Pick<OrderRecord, 'id'>>): number {
  return orders.reduce((acc, o) => Math.max(acc, parseOrderId(o.id) ?? 0), 0);
}

export function isHistoryStatus(status: OrderStatus): boolean {
  return status === 'Entregado' || status === 'Cancelado';
}

export function defaultMeta(tenantId: string, installedAt: string, nextSeq = 1): SheetMeta {
  return {
    schemaVersion: SCHEMA_VERSION,
    tenantId,
    nextOrderSeq: Math.max(1, Math.trunc(nextSeq)),
    installedAt,
    app: 'control-pedidos-saas',
  };
}

export function defaultWaTemplateBody(event: keyof typeof DEFAULT_WA_TEMPLATES): string {
  return DEFAULT_WA_TEMPLATES[event];
}
