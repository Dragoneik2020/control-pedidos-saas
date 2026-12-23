import {
  DEFAULT_TIMEZONE,
  ORDER_HEADERS,
  SCHEMA_VERSION,
  SHEET_TABS,
  isValidDateString,
  normalizeSheetDate,
  parseOrderId,
} from '@pedidos/shared';
import { GoogleDriveError } from './errors';
import {
  defaultMeta,
  maxOrderSeq,
  metaToValues,
  orderToSheetRow,
  parseOrderRow,
  parseSheetMeta,
  type OrderRecord,
} from './sheet-schema';

/** Encabezados de la hoja v1 en B..L (antes de agregar M = Pagado). */
export const V1_HEADERS: readonly string[] = ORDER_HEADERS.slice(0, 11);

export type MigrationTab = 'pedidos' | 'historial';
type Cell = string | number | boolean;

export interface V1MigrationInput {
  spreadsheetId: string;
  tenantId: string;
  timeZone?: string;
  /** Pedidos!B1:L (encabezados en fila 5, datos desde fila 6). */
  ordersValues: unknown[][];
  /** Historial!B1:L (encabezados en fila 1, datos desde fila 2). */
  historyValues: unknown[][];
  /** _meta!A:B si la pestaña ya existe. */
  existingMetaValues?: unknown[][];
  /** Mapa PAGADOS_MAP exportado de Apps Script o lista de IDs pagados. */
  pagadosMap?: Record<string, unknown> | readonly string[];
  now?: Date;
}

export interface V1MigrationPlan {
  spreadsheetId: string;
  tenantId: string;
  timeZone: string;
  backupRequired: boolean;
  valueUpdates: Array<{ range: string; values: Cell[][] }>;
  metaValues: string[][];
  nextOrderSeq: number;
  counts: {
    ordersBefore: number;
    ordersAfter: number;
    historyBefore: number;
    historyAfter: number;
  };
  paidImported: number;
  paidUnavailable: boolean;
  datesNormalized: number;
  sample: Array<{ id: string; tab: MigrationTab; row: number; equal: boolean; differences: string[] }>;
  warnings: string[];
  valid: boolean;
  /** Estado esperado tras la migración, para validar la escritura en Google Sheets. */
  expected: {
    orders: Array<{ id: string; amount: number; status: string }>;
    history: Array<{ id: string; amount: number; status: string }>;
  };
}

const DATE_COLUMNS = [6, 7] as const;

function padRow(row: unknown[] | undefined, length = 11): unknown[] {
  const out = new Array<unknown>(length).fill('');
  for (let i = 0; i < length; i += 1) out[i] = row?.[i] ?? '';
  return out;
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

/** Normaliza DD/MM/YYYY y textos ya ISO; para seriales y Date delega en @pedidos/shared. */
export function normalizeV1Date(value: unknown, timeZone = DEFAULT_TIMEZONE): string | null {
  if (isBlank(value)) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const dm = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
    if (dm) {
      const iso = dm[3] + '-' + dm[2].padStart(2, '0') + '-' + dm[1].padStart(2, '0');
      return isValidDateString(iso) ? iso : null;
    }
  }
  return normalizeSheetDate(value, timeZone);
}

function normalizeV1Row(row: unknown[] | undefined, timeZone: string): unknown[] {
  const padded = padRow(row);
  const out = [...padded];
  for (const index of DATE_COLUMNS) {
    if (!isBlank(padded[index])) {
      const iso = normalizeV1Date(padded[index], timeZone);
      out[index] = iso ?? String(padded[index]).trim();
    }
  }
  return out;
}

function parsePagadosMap(map?: Record<string, unknown> | readonly string[]): Set<string> | null {
  if (!map) return null;
  const ids = new Set<string>();
  if (Array.isArray(map)) {
    for (const entry of map) {
      const id = String(entry ?? '').trim();
      if (id) ids.add(id);
    }
  } else if (typeof map === 'object') {
    for (const [id, value] of Object.entries(map as Record<string, unknown>)) {
      if (value === true || value === 1 || (typeof value === 'string' && value.toLowerCase() === 'true')) {
        ids.add(id.trim());
      }
    }
  }
  return ids;
}

function headersMatchV1(row: unknown[] | undefined): boolean {
  const padded = padRow(row);
  return V1_HEADERS.every((expected, index) => String(padded[index] ?? '').trim() === expected);
}

function tabRange(tab: MigrationTab): string {
  return tab === 'pedidos' ? SHEET_TABS.orders : SHEET_TABS.history;
}

function tabRowPrefix(tab: MigrationTab): { firstHeader: number; firstData: number } {
  return tab === 'pedidos' ? { firstHeader: 4, firstData: 5 } : { firstHeader: 0, firstData: 1 };
}

const COMPARED_FIELDS: Array<keyof OrderRecord> = [
  'id', 'client', 'phone', 'product', 'quantity', 'amount',
  'orderDate', 'deliveryDate', 'status', 'priority', 'notes',
];

function compareRecords(before: OrderRecord, after: OrderRecord): string[] {
  const differences: string[] = [];
  for (const field of COMPARED_FIELDS) {
    if (before[field] !== after[field]) differences.push(field);
  }
  return differences;
}

/**
 * Construye un plan determinista y sin efectos secundarios para migrar una hoja
 * v1 a v2. Sirve tanto para dry-run como para la migración real.
 */
export function buildV1MigrationPlan(input: V1MigrationInput): V1MigrationPlan {
  const timeZone = input.timeZone || DEFAULT_TIMEZONE;
  const ordersValues = input.ordersValues ?? [];
  const historyValues = input.historyValues ?? [];
  const existingMeta = parseSheetMeta(input.existingMetaValues ?? []);

  if (!headersMatchV1(ordersValues[4])) {
    throw new GoogleDriveError(
      'SHEET_SCHEMA_INVALID',
      'Los encabezados de Pedidos (B5:L5) no coinciden con el esquema v1.',
    );
  }
  if (!headersMatchV1(historyValues[0])) {
    throw new GoogleDriveError(
      'SHEET_SCHEMA_INVALID',
      'Los encabezados de Historial (B1:L1) no coinciden con el esquema v1.',
    );
  }
  if (existingMeta.schemaVersion >= SCHEMA_VERSION) {
    throw new GoogleDriveError('SHEET_SCHEMA_INVALID', 'La hoja ya usa el esquema v2; no requiere migración.');
  }
  if (existingMeta.tenantId && existingMeta.tenantId !== input.tenantId) {
    throw new GoogleDriveError(
      'SHEET_SCHEMA_INVALID',
      'La hoja pertenece a otro negocio (_meta.tenant_id distinto). No se modificó.',
    );
  }

  const paidSet = parsePagadosMap(input.pagadosMap);
  const valueUpdates: V1MigrationPlan['valueUpdates'] = [
    { range: SHEET_TABS.orders + '!M5', values: [['Pagado']] },
    { range: SHEET_TABS.history + '!M1', values: [['Pagado']] },
  ];
  const sample: V1MigrationPlan['sample'] = [];
  const warnings: string[] = [];
  const beforeByTab: Record<MigrationTab, OrderRecord[]> = { pedidos: [], historial: [] };
  const afterByTab: Record<MigrationTab, OrderRecord[]> = { pedidos: [], historial: [] };
  let datesNormalized = 0;
  let paidImported = 0;

  const tabs: Array<{ tab: MigrationTab; values: unknown[][] }> = [
    { tab: 'pedidos', values: ordersValues },
    { tab: 'historial', values: historyValues },
  ];

  for (const { tab, values } of tabs) {
    const { firstData } = tabRowPrefix(tab);
    for (let i = firstData; i < values.length; i += 1) {
      const rowNumber = i + 1;
      const raw = padRow(values[i]);
      if (!parseOrderId(String(raw[0] ?? '').trim())) continue;

      const normalized = normalizeV1Row(raw, timeZone);
      for (const index of DATE_COLUMNS) {
        if (!isBlank(raw[index]) && normalizeV1Date(raw[index], timeZone) !== String(raw[index]).trim()) {
          datesNormalized += 1;
        }
        if (!isBlank(raw[index]) && normalizeV1Date(raw[index], timeZone) === null) {
          warnings.push('Fecha no reconocible en ' + tab + ' fila ' + rowNumber + ' columna ' + (index === 6 ? 'H' : 'I') + ': se conservó el texto original.');
        }
      }

      const before = parseOrderRow([...normalized, ''], rowNumber, timeZone, tab);
      if (!before) continue;
      const paid = paidSet ? paidSet.has(before.id) : false;
      if (paid) paidImported += 1;
      const afterRow = orderToSheetRow({
        id: before.id,
        client: before.client,
        phone: before.phone,
        product: before.product,
        quantity: before.quantity,
        amount: before.amount,
        orderDate: before.orderDate,
        deliveryDate: before.deliveryDate,
        status: before.status,
        priority: before.priority,
        notes: before.notes,
        paid,
      });
      const after = parseOrderRow(afterRow, rowNumber, timeZone, tab);
      if (!after) continue;

      beforeByTab[tab].push(before);
      afterByTab[tab].push(after);
      valueUpdates.push({ range: tabRange(tab) + '!B' + rowNumber + ':M' + rowNumber, values: [afterRow] });

      if (sample.length < 20) {
        const differences = compareRecords(before, after);
        sample.push({ id: before.id, tab, row: rowNumber, equal: differences.length === 0, differences });
      }
    }
  }

  const allRecords = [...afterByTab.pedidos, ...afterByTab.historial];
  const nextOrderSeq = Math.max(existingMeta.nextOrderSeq, maxOrderSeq(allRecords) + 1, 1);
  const now = input.now ?? new Date();
  const meta = defaultMeta(input.tenantId, now.toISOString(), nextOrderSeq);
  const metaValues = metaToValues(meta);
  valueUpdates.push({ range: SHEET_TABS.meta + '!A1:B5', values: metaValues });

  if (paidSet === null) {
    warnings.push('No se entregó PAGADOS_MAP: la columna M queda en FALSE y los pagados deben marcarse manualmente.');
  }

  const counts = {
    ordersBefore: beforeByTab.pedidos.length,
    ordersAfter: afterByTab.pedidos.length,
    historyBefore: beforeByTab.historial.length,
    historyAfter: afterByTab.historial.length,
  };
  const valid =
    counts.ordersBefore === counts.ordersAfter &&
    counts.historyBefore === counts.historyAfter &&
    sample.every((s) => s.equal);

  return {
    spreadsheetId: input.spreadsheetId,
    tenantId: input.tenantId,
    timeZone,
    backupRequired: true,
    valueUpdates,
    metaValues,
    nextOrderSeq,
    counts,
    paidImported,
    paidUnavailable: paidSet === null,
    datesNormalized,
    sample,
    warnings,
    valid,
    expected: {
      orders: afterByTab.pedidos.map((o) => ({ id: o.id, amount: o.amount, status: o.status })),
      history: afterByTab.historial.map((o) => ({ id: o.id, amount: o.amount, status: o.status })),
    },
  };
}
