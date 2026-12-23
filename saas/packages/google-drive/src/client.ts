import {
  DEFAULT_TIMEZONE,
  ORDER_HEADERS,
  SCHEMA_VERSION,
  SHEET_TABS,
  todayInTimeZone,
} from '@pedidos/shared';
import { google, type Auth, type drive_v3, type sheets_v4 } from 'googleapis';
import { GoogleDriveError, mapGoogleError } from './errors';
import { buildV1MigrationPlan, type V1MigrationInput, type V1MigrationPlan } from './migrate';
import {
  defaultMeta,
  headersMatch,
  maxOrderSeq,
  metaToValues,
  orderToSheetRow,
  parseOrderRow,
  parseSheetMeta,
  type OrderRecord,
  type SheetLocation,
  type SheetMeta,
  type SheetValidationIssue,
} from './sheet-schema';

export interface GoogleClients {
  sheets: sheets_v4.Sheets;
  drive: import('googleapis').drive_v3.Drive;
}

export function createGoogleClients(auth: Auth.OAuth2Client): GoogleClients {
  return {
    sheets: google.sheets({ version: 'v4', auth }),
    drive: google.drive({ version: 'v3', auth }),
  };
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  index: number;
  hidden: boolean;
  frozenRowCount: number;
  rowCount: number;
  columnCount: number;
}

export interface SheetInfo {
  spreadsheetId: string;
  title: string;
  timeZone: string;
  tabs: SheetTabInfo[];
}

export interface SheetState {
  spreadsheetId: string;
  title: string;
  timeZone: string;
  info: SheetInfo;
  meta: SheetMeta;
  orders: OrderRecord[];
  history: OrderRecord[];
  issues: SheetValidationIssue[];
  /** Siguiente secuencia efectiva: nunca menor que el máximo ID existente + 1. */
  nextOrderSeq: number;
}

export interface CreateSpreadsheetInput {
  title: string;
  tenantId: string;
  timeZone?: string;
  now?: Date;
}

export interface CreateSpreadsheetResult {
  spreadsheetId: string;
  spreadsheetUrl: string | null;
  title: string;
  timeZone: string;
}

const ORDER_TITLE = 'CONTROL DE PEDIDOS';
const DATA_ROW_COUNT = 1000;
const COLUMN_COUNT = 13; // A..M

type ValueRow = Array<string | number | boolean>;

function emptyRow(): string[] {
  return new Array<string>(12).fill('');
}

/**
 * Cliente de la hoja de cálculo de un negocio (esquema v2).
 * No conoce HTTP ni tenants: recibe spreadsheetId y datos ya validados.
 */
export interface V1MigrationResult {
  ok: boolean;
  dryRun: boolean;
  /** ID de la copia de respaldo creada en el Drive del negocio antes de escribir. */
  backupId: string | null;
  backupUrl: string | null;
  plan: V1MigrationPlan;
  errors: string[];
}

export class TenantSheetsClient {
  constructor(
    private readonly sheets: sheets_v4.Sheets,
    private readonly drive?: drive_v3.Drive,
  ) {}

  async getInfo(spreadsheetId: string): Promise<SheetInfo> {
    try {
      const res = await this.sheets.spreadsheets.get({
        spreadsheetId,
        fields:
          'properties(title,timeZone),sheets(properties(sheetId,title,index,hidden,gridProperties(rowCount,columnCount,frozenRowCount)))',
      });
      const props = res.data.properties ?? {};
      const tabs: SheetTabInfo[] = (res.data.sheets ?? [])
        .map((s) => {
          const p = s.properties;
          return {
            sheetId: p?.sheetId ?? 0,
            title: p?.title ?? '',
            index: p?.index ?? 0,
            hidden: Boolean(p?.hidden),
            frozenRowCount: p?.gridProperties?.frozenRowCount ?? 0,
            rowCount: p?.gridProperties?.rowCount ?? 0,
            columnCount: p?.gridProperties?.columnCount ?? 0,
          };
        })
        .filter((t) => t.title.length > 0);
      return {
        spreadsheetId,
        title: props.title ?? '',
        timeZone: props.timeZone || DEFAULT_TIMEZONE,
        tabs,
      };
    } catch (err) {
      throw mapGoogleError(err);
    }
  }

  /**
   * Lee la hoja completa (Pedidos, Historial, _meta) y valida el esquema.
   * No lanza error por problemas de esquema: los devuelve en `issues`
   * para que el llamador marque `needs_repair`. Los errores de transporte sí lanzan.
   */
  async readState(
    spreadsheetId: string,
    opts: { tenantId?: string; defaultTimeZone?: string } = {},
  ): Promise<SheetState> {
    const info = await this.getInfo(spreadsheetId);
    const tabs = new Map(info.tabs.map((t) => [t.title, t]));
    const issues: SheetValidationIssue[] = [];

    const hasOrders = tabs.has(SHEET_TABS.orders);
    const hasHistory = tabs.has(SHEET_TABS.history);
    const hasMeta = tabs.has(SHEET_TABS.meta);

    const ranges: string[] = [];
    if (hasOrders) ranges.push(`${SHEET_TABS.orders}!B1:M`);
    if (hasHistory) ranges.push(`${SHEET_TABS.history}!B1:M`);
    if (hasMeta) ranges.push(`${SHEET_TABS.meta}!A:B`);

    let valueRanges: sheets_v4.Schema$ValueRange[] = [];
    if (ranges.length > 0) {
      try {
        const res = await this.sheets.spreadsheets.values.batchGet({
          spreadsheetId,
          ranges,
          valueRenderOption: 'UNFORMATTED_VALUE',
          dateTimeRenderOption: 'FORMATTED_STRING',
        });
        valueRanges = res.data.valueRanges ?? [];
      } catch (err) {
        throw mapGoogleError(err);
      }
    }

    let cursor = 0;
    const ordersValues = hasOrders ? (valueRanges[cursor++]?.values ?? []) : [];
    const historyValues = hasHistory ? (valueRanges[cursor++]?.values ?? []) : [];
    const metaValues = hasMeta ? (valueRanges[cursor++]?.values ?? []) : [];

    const timeZone = info.timeZone || opts.defaultTimeZone || DEFAULT_TIMEZONE;

    if (!hasOrders) issues.push({ code: 'MISSING_TAB', message: 'Falta la pestaña Pedidos.' });
    if (!hasHistory) issues.push({ code: 'MISSING_TAB', message: 'Falta la pestaña Historial.' });
    if (!hasMeta) issues.push({ code: 'MISSING_TAB', message: 'Falta la pestaña _meta.' });

    if (hasOrders && !headersMatch(ordersValues[4])) {
      issues.push({
        code: 'INVALID_HEADERS',
        message: 'Los encabezados de Pedidos (fila 5, B:M) no coinciden con el esquema v2.',
      });
    }
    if (hasHistory && !headersMatch(historyValues[0])) {
      issues.push({
        code: 'INVALID_HEADERS',
        message: 'Los encabezados de Historial (fila 1, B:M) no coinciden con el esquema v2.',
      });
    }

    const meta = parseSheetMeta(metaValues);
    if (hasMeta) {
      if (meta.schemaVersion !== SCHEMA_VERSION) {
        issues.push({
          code: 'SCHEMA_VERSION_MISMATCH',
          message: `La hoja usa schema_version ${meta.schemaVersion || 'desconocida'}; se esperaba ${SCHEMA_VERSION}.`,
        });
      }
      if (opts.tenantId && !meta.tenantId) {
        issues.push({
          code: 'META_TENANT_MISSING',
          message: 'La pestaña _meta no tiene tenant_id.',
        });
      } else if (opts.tenantId && meta.tenantId !== opts.tenantId) {
        issues.push({
          code: 'TENANT_MISMATCH',
          message: 'La hoja pertenece a otro negocio según _meta.tenant_id.',
        });
      }
    }

    const orders: OrderRecord[] = [];
    ordersValues.slice(5).forEach((row, index) => {
      const parsed = parseOrderRow(row, 6 + index, timeZone, 'pedidos');
      if (parsed) orders.push(parsed);
    });
    const history: OrderRecord[] = [];
    historyValues.slice(1).forEach((row, index) => {
      const parsed = parseOrderRow(row, 2 + index, timeZone, 'historial');
      if (parsed) history.push(parsed);
    });

    const maxSeq = maxOrderSeq([...orders, ...history]);
    const nextOrderSeq = Math.max(meta.nextOrderSeq, maxSeq + 1);

    return {
      spreadsheetId,
      title: info.title,
      timeZone,
      info,
      meta,
      orders,
      history,
      issues,
      nextOrderSeq,
    };
  }

  /** Crea una hoja nueva con el esquema v2 completo en el Drive del usuario conectado. */
  async createSpreadsheet(input: CreateSpreadsheetInput): Promise<CreateSpreadsheetResult> {
    const timeZone = input.timeZone || DEFAULT_TIMEZONE;
    const now = input.now ?? new Date();
    const meta = defaultMeta(input.tenantId, now.toISOString(), 1);

    try {
      const created = await this.sheets.spreadsheets.create({
        requestBody: {
          properties: { title: input.title, timeZone, locale: 'es_CL' },
          sheets: [
            {
              properties: {
                title: SHEET_TABS.orders,
                index: 0,
                gridProperties: { rowCount: DATA_ROW_COUNT, columnCount: COLUMN_COUNT, frozenRowCount: 5 },
              },
            },
            {
              properties: {
                title: SHEET_TABS.history,
                index: 1,
                gridProperties: { rowCount: DATA_ROW_COUNT, columnCount: COLUMN_COUNT, frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: SHEET_TABS.meta,
                index: 2,
                gridProperties: { rowCount: 10, columnCount: 2 },
              },
            },
          ],
        },
        fields: 'spreadsheetId,spreadsheetUrl,sheets(properties(sheetId,title))',
      });
      const spreadsheetId = created.data.spreadsheetId;
      if (!spreadsheetId) {
        throw new GoogleDriveError('GOOGLE_UNAVAILABLE', 'Google no devolvió el ID de la hoja creada.');
      }
      const createdSheets = (created.data.sheets ?? [])
        .map((s) => ({ sheetId: s.properties?.sheetId ?? 0, title: s.properties?.title ?? '' }))
        .filter((s) => s.title.length > 0);
      const byTitle = new Map(createdSheets.map((s) => [s.title, s.sheetId]));
      const ordersId = byTitle.get(SHEET_TABS.orders);
      const historyId = byTitle.get(SHEET_TABS.history);
      const metaId = byTitle.get(SHEET_TABS.meta);
      if (ordersId === undefined || historyId === undefined || metaId === undefined) {
        throw new GoogleDriveError('GOOGLE_UNAVAILABLE', 'La hoja creada no tiene las pestañas esperadas.');
      }

      // Valores iniciales: título, encabezados y _meta (una sola llamada RAW).
      await this.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: [
            { range: `${SHEET_TABS.orders}!B1`, values: [[ORDER_TITLE]] },
            { range: `${SHEET_TABS.orders}!B5:M5`, values: [[...ORDER_HEADERS]] },
            { range: `${SHEET_TABS.history}!B1:M1`, values: [[...ORDER_HEADERS]] },
            { range: `${SHEET_TABS.meta}!A1:B5`, values: metaToValues(meta) },
          ],
        },
      });

      // Formato y estructura (una sola llamada batchUpdate).
      const requests: sheets_v4.Schema$Request[] = [];
      for (const extra of createdSheets) {
        if (![SHEET_TABS.orders, SHEET_TABS.history, SHEET_TABS.meta].includes(extra.title as never)) {
          requests.push({ deleteSheet: { sheetId: extra.sheetId } });
        }
      }
      requests.push(
        {
          mergeCells: {
            range: {
              sheetId: ordersId,
              startRowIndex: 0,
              endRowIndex: 1,
              startColumnIndex: 1,
              endColumnIndex: COLUMN_COUNT,
            },
            mergeType: 'MERGE_ROWS',
          },
        },
        {
          repeatCell: {
            range: {
              sheetId: ordersId,
              startRowIndex: 0,
              endRowIndex: 1,
              startColumnIndex: 1,
              endColumnIndex: COLUMN_COUNT,
            },
            cell: {
              userEnteredFormat: {
                textFormat: { bold: true, fontSize: 14 },
                horizontalAlignment: 'CENTER',
                verticalAlignment: 'MIDDLE',
              },
            },
            fields: 'userEnteredFormat(textFormat,horizontalAlignment,verticalAlignment)',
          },
        },
        headerFormatRequest(ordersId, 4, 5),
        headerFormatRequest(historyId, 0, 1),
        textDateFormatRequest(ordersId),
        textDateFormatRequest(historyId),
        hideColumnRequest(ordersId),
        hideColumnRequest(historyId),
        freezeRowsRequest(ordersId, 5),
        freezeRowsRequest(historyId, 1),
        { updateSheetProperties: { properties: { sheetId: metaId, hidden: true }, fields: 'hidden' } },
      );
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests },
      });

      return {
        spreadsheetId,
        spreadsheetUrl: created.data.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        title: input.title,
        timeZone,
      };
    } catch (err) {
      throw mapGoogleError(err);
    }
  }

  /**
   * Repara de forma no destructiva: crea pestañas faltantes, reescribe solo
   * encabezados, título, `_meta` y formato. Nunca toca filas de datos.
   */
  async repairSchema(spreadsheetId: string, tenantId: string, now: Date = new Date()): Promise<void> {
    try {
      let info = await this.getInfo(spreadsheetId);
      let titles = new Set(info.tabs.map((t) => t.title));
      const missing: sheets_v4.Schema$Request[] = [];
      if (!titles.has(SHEET_TABS.orders)) {
        missing.push({
          addSheet: {
            properties: {
              title: SHEET_TABS.orders,
              index: 0,
              gridProperties: { rowCount: DATA_ROW_COUNT, columnCount: COLUMN_COUNT, frozenRowCount: 5 },
            },
          },
        });
      }
      if (!titles.has(SHEET_TABS.history)) {
        missing.push({
          addSheet: {
            properties: {
              title: SHEET_TABS.history,
              index: 1,
              gridProperties: { rowCount: DATA_ROW_COUNT, columnCount: COLUMN_COUNT, frozenRowCount: 1 },
            },
          },
        });
      }
      if (!titles.has(SHEET_TABS.meta)) {
        missing.push({
          addSheet: {
            properties: {
              title: SHEET_TABS.meta,
              index: 2,
              gridProperties: { rowCount: 10, columnCount: 2 },
            },
          },
        });
      }
      if (missing.length > 0) {
        await this.sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: { requests: missing },
        });
        info = await this.getInfo(spreadsheetId);
        titles = new Set(info.tabs.map((t) => t.title));
      }

      // Leer el estado actual para respetar next_order_seq y no pisar otro tenant.
      const ranges = [
        `${SHEET_TABS.orders}!B1:M`,
        `${SHEET_TABS.history}!B1:M`,
        `${SHEET_TABS.meta}!A:B`,
      ];
      const current = await this.sheets.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges,
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'FORMATTED_STRING',
      });
      const [ordersRange, historyRange, metaRange] = current.data.valueRanges ?? [];
      const meta = parseSheetMeta(metaRange?.values ?? []);
      if (meta.tenantId && meta.tenantId !== tenantId) {
        throw new GoogleDriveError(
          'SHEET_SCHEMA_INVALID',
          'La hoja pertenece a otro negocio (tenant_id distinto en _meta). No se modificó.',
        );
      }
      const orders: OrderRecord[] = [];
      (ordersRange?.values ?? []).slice(5).forEach((row, i) => {
        const o = parseOrderRow(row, 6 + i, info.timeZone, 'pedidos');
        if (o) orders.push(o);
      });
      const history: OrderRecord[] = [];
      (historyRange?.values ?? []).slice(1).forEach((row, i) => {
        const o = parseOrderRow(row, 2 + i, info.timeZone, 'historial');
        if (o) history.push(o);
      });
      const nextSeq = Math.max(meta.nextOrderSeq, maxOrderSeq([...orders, ...history]) + 1, 1);
      const repairedMeta: SheetMeta = {
        schemaVersion: SCHEMA_VERSION,
        tenantId,
        nextOrderSeq: nextSeq,
        installedAt: meta.installedAt || now.toISOString(),
        app: 'control-pedidos-saas',
      };

      await this.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: [
            { range: `${SHEET_TABS.orders}!B1`, values: [[ORDER_TITLE]] },
            { range: `${SHEET_TABS.orders}!B5:M5`, values: [[...ORDER_HEADERS]] },
            { range: `${SHEET_TABS.history}!B1:M1`, values: [[...ORDER_HEADERS]] },
            { range: `${SHEET_TABS.meta}!A1:B5`, values: metaToValues(repairedMeta) },
          ],
        },
      });

      const ordersTab = info.tabs.find((t) => t.title === SHEET_TABS.orders);
      const historyTab = info.tabs.find((t) => t.title === SHEET_TABS.history);
      const metaTab = info.tabs.find((t) => t.title === SHEET_TABS.meta);
      const requests: sheets_v4.Schema$Request[] = [];
      if (ordersTab) {
        requests.push(
          headerFormatRequest(ordersTab.sheetId, 4, 5),
          textDateFormatRequest(ordersTab.sheetId),
          hideColumnRequest(ordersTab.sheetId),
          freezeRowsRequest(ordersTab.sheetId, 5),
        );
      }
      if (historyTab) {
        requests.push(
          headerFormatRequest(historyTab.sheetId, 0, 1),
          textDateFormatRequest(historyTab.sheetId),
          hideColumnRequest(historyTab.sheetId),
          freezeRowsRequest(historyTab.sheetId, 1),
        );
      }
      if (metaTab) {
        requests.push({ updateSheetProperties: { properties: { sheetId: metaTab.sheetId, hidden: true }, fields: 'hidden' } });
      }
      if (requests.length > 0) {
        await this.sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
      }
    } catch (err) {
      throw mapGoogleError(err);
    }
  }

  /** Escribe un pedido nuevo en `Pedidos` y actualiza `next_order_seq` en una sola llamada. */
  async appendOrder(input: {
    spreadsheetId: string;
    row: number;
    order: Omit<OrderRecord, 'location' | 'sheetRow'>;
    nextOrderSeq: number;
  }): Promise<void> {
    await this.batchWrite(input.spreadsheetId, [
      {
        range: `${SHEET_TABS.orders}!B${input.row}:M${input.row}`,
        values: [orderToSheetRow(input.order) as ValueRow],
      },
      { range: `${SHEET_TABS.meta}!B3`, values: [[input.nextOrderSeq]] },
    ]);
  }

  async updateOrderRow(input: {
    spreadsheetId: string;
    location: SheetLocation;
    row: number;
    order: Omit<OrderRecord, 'location' | 'sheetRow'>;
  }): Promise<void> {
    const tab = input.location === 'pedidos' ? SHEET_TABS.orders : SHEET_TABS.history;
    await this.batchWrite(input.spreadsheetId, [
      { range: `${tab}!B${input.row}:M${input.row}`, values: [orderToSheetRow(input.order) as ValueRow] },
    ]);
  }

  /**
   * Mueve un pedido entre pestañas sin usar deleteRow: escribe la fila destino
   * y limpia la fila origen en un solo batchUpdate.
   */
  async moveOrderRow(input: {
    spreadsheetId: string;
    from: SheetLocation;
    fromRow: number;
    to: SheetLocation;
    toRow: number;
    order: Omit<OrderRecord, 'location' | 'sheetRow'>;
  }): Promise<void> {
    if (input.from === input.to) {
      throw new GoogleDriveError('VALIDATION_ERROR', 'La pestaña de origen y destino deben ser distintas.');
    }
    const fromTab = input.from === 'pedidos' ? SHEET_TABS.orders : SHEET_TABS.history;
    const toTab = input.to === 'pedidos' ? SHEET_TABS.orders : SHEET_TABS.history;
    await this.batchWrite(input.spreadsheetId, [
      { range: `${toTab}!B${input.toRow}:M${input.toRow}`, values: [orderToSheetRow(input.order) as ValueRow] },
      { range: `${fromTab}!B${input.fromRow}:M${input.fromRow}`, values: [emptyRow()] },
    ]);
  }

  async clearOrderRow(input: { spreadsheetId: string; location: SheetLocation; row: number }): Promise<void> {
    const tab = input.location === 'pedidos' ? SHEET_TABS.orders : SHEET_TABS.history;
    await this.batchWrite(input.spreadsheetId, [
      { range: `${tab}!B${input.row}:M${input.row}`, values: [emptyRow()] },
    ]);
  }

  async setPaid(input: { spreadsheetId: string; location: SheetLocation; row: number; paid: boolean }): Promise<void> {
    const tab = input.location === 'pedidos' ? SHEET_TABS.orders : SHEET_TABS.history;
    try {
      await this.sheets.spreadsheets.values.update({
        spreadsheetId: input.spreadsheetId,
        range: `${tab}!M${input.row}`,
        valueInputOption: 'RAW',
        requestBody: { values: [[Boolean(input.paid)]] },
      });
    } catch (err) {
      throw mapGoogleError(err);
    }
  }

  async writeNextOrderSeq(spreadsheetId: string, nextOrderSeq: number): Promise<void> {
    try {
      await this.sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${SHEET_TABS.meta}!B3`,
        valueInputOption: 'RAW',
        requestBody: { values: [[nextOrderSeq]] },
      });
    } catch (err) {
      throw mapGoogleError(err);
    }
  }


/**
 * Migra una hoja v1 (B..L, Pagado en PAGADOS_MAP) a v2 (M = Pagado, fechas
 * texto ISO, _meta). Crea siempre una copia de respaldo antes de escribir.
 * En dryRun solo informa el plan sin tocar la hoja ni crear la copia.
 */
  async migrateV1ToV2(
  input: Omit<V1MigrationInput, 'ordersValues' | 'historyValues'> & { dryRun?: boolean },
): Promise<V1MigrationResult> {
  const dryRun = Boolean(input.dryRun);
  if (!dryRun && !this.drive) {
    throw new GoogleDriveError(
      'GOOGLE_UNAVAILABLE',
      'Se requiere acceso a Drive para crear el respaldo previo a la migración.',
    );
  }

  const info = await this.getInfo(input.spreadsheetId);
  const tabs = new Map(info.tabs.map((t) => [t.title, t]));
  if (!tabs.has(SHEET_TABS.orders) || !tabs.has(SHEET_TABS.history)) {
    throw new GoogleDriveError(
      'SHEET_SCHEMA_INVALID',
      'La hoja debe tener las pestañas Pedidos e Historial para migrar.',
    );
  }
  const timeZone = input.timeZone || info.timeZone || DEFAULT_TIMEZONE;
  const hasMeta = tabs.has(SHEET_TABS.meta);
  const ranges = [
    SHEET_TABS.orders + '!B1:L',
    SHEET_TABS.history + '!B1:L',
  ];
  if (hasMeta) ranges.push(SHEET_TABS.meta + '!A:B');

  const fetched = await this.sheets.spreadsheets.values
    .batchGet({
      spreadsheetId: input.spreadsheetId,
      ranges,
      valueRenderOption: 'UNFORMATTED_VALUE',
      dateTimeRenderOption: 'SERIAL_NUMBER',
    })
    .catch((err: unknown) => {
      throw mapGoogleError(err);
    });
  const valueRanges = fetched.data.valueRanges ?? [];
  const plan = buildV1MigrationPlan({
    ...input,
    timeZone,
    ordersValues: valueRanges[0]?.values ?? [],
    historyValues: valueRanges[1]?.values ?? [],
    existingMetaValues: hasMeta ? (valueRanges[2]?.values ?? []) : [],
  });

  if (dryRun) {
    return { ok: plan.valid, dryRun: true, backupId: null, backupUrl: null, plan, errors: [] };
  }
  if (!plan.valid) {
    return {
      ok: false, dryRun: false, backupId: null, backupUrl: null, plan,
      errors: ['El plan de migración no pasó la validación; no se escribió en la hoja.'],
    };
  }

  // Paso 1: respaldo obligatorio en el Drive del negocio.
  let backupId: string | null = null;
  let backupUrl: string | null = null;
  try {
    const copy = await this.drive!.files.copy({
      fileId: input.spreadsheetId,
      requestBody: {
        name: 'Pedidos — respaldo pre-migración ' + todayInTimeZone(timeZone),
      },
      fields: 'id,webViewLink',
    });
    backupId = copy.data.id ?? null;
    backupUrl = copy.data.webViewLink ?? null;
  } catch (err) {
    throw mapGoogleError(err);
  }
  if (!backupId) {
    throw new GoogleDriveError('GOOGLE_UNAVAILABLE', 'Drive no devolvió el ID del respaldo; no se migró.');
  }

  try {
    // Paso 2: crear _meta si la hoja v1 no lo tiene.
    if (!hasMeta) {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: input.spreadsheetId,
        requestBody: {
          requests: [{
            addSheet: {
              properties: {
                title: SHEET_TABS.meta,
                index: 2,
                gridProperties: { rowCount: 10, columnCount: 2 },
              },
            },
          }],
        },
      });
    }

    // Paso 3: escribir encabezados, filas normalizadas y _meta en RAW.
    await this.sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: input.spreadsheetId,
      requestBody: { valueInputOption: 'RAW', data: plan.valueUpdates },
    });

    // Paso 4: formato de columnas, ocultar M y _meta, congelar filas.
    const updated = await this.getInfo(input.spreadsheetId);
    const byTitle = new Map(updated.tabs.map((t) => [t.title, t.sheetId]));
    const ordersId = byTitle.get(SHEET_TABS.orders);
    const historyId = byTitle.get(SHEET_TABS.history);
    const metaId = byTitle.get(SHEET_TABS.meta);
    const requests: sheets_v4.Schema$Request[] = [];
    if (ordersId !== undefined) {
      requests.push(
        headerFormatRequest(ordersId, 4, 5),
        textDateFormatRequest(ordersId),
        hideColumnRequest(ordersId),
        freezeRowsRequest(ordersId, 5),
      );
    }
    if (historyId !== undefined) {
      requests.push(
        headerFormatRequest(historyId, 0, 1),
        textDateFormatRequest(historyId),
        hideColumnRequest(historyId),
        freezeRowsRequest(historyId, 1),
      );
    }
    if (metaId !== undefined) {
      requests.push({ updateSheetProperties: { properties: { sheetId: metaId, hidden: true }, fields: 'hidden' } });
    }
    if (requests.length > 0) {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: input.spreadsheetId,
        requestBody: { requests },
      });
    }
  } catch (err) {
    throw mapGoogleError(err);
  }

  // Paso 5: validación posterior leyendo el estado v2.
  const state = await this.readState(input.spreadsheetId, {
    tenantId: input.tenantId,
    defaultTimeZone: timeZone,
  });
  const errors: string[] = [];
  const checkTab = (
    label: string,
    actual: OrderRecord[],
    expected: V1MigrationPlan['expected']['orders'],
  ): void => {
    const byId = new Map(actual.map((o) => [o.id, o]));
    if (actual.length !== expected.length) {
      errors.push('El número de filas en ' + label + ' cambió tras la migración.');
    }
    for (const exp of expected) {
      const got = byId.get(exp.id);
      if (!got) errors.push('Falta el pedido ' + exp.id + ' en ' + label + '.');
      else if (got.amount !== exp.amount || got.status !== exp.status) {
        errors.push('El monto o estado de ' + exp.id + ' no coincide en ' + label + '.');
      }
    }
  };
  checkTab('Pedidos', state.orders, plan.expected.orders);
  checkTab('Historial', state.history, plan.expected.history);
  if (state.meta.schemaVersion !== SCHEMA_VERSION) errors.push('_meta.schema_version no es 2.');
  if (state.meta.tenantId !== input.tenantId) errors.push('_meta.tenant_id no coincide con el tenant.');
  if (state.issues.some((i) => i.code === 'INVALID_HEADERS')) {
    errors.push('Los encabezados v2 no son válidos tras la migración.');
  }

  return {
    ok: errors.length === 0,
    dryRun: false,
    backupId,
    backupUrl,
    plan,
    errors,
  };
}

  private async batchWrite(
    spreadsheetId: string,
    data: Array<{ range: string; values: ValueRow[] }>,
  ): Promise<void> {
    try {
      await this.sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: { valueInputOption: 'RAW', data },
      });
    } catch (err) {
      throw mapGoogleError(err);
    }
  }
}

function headerFormatRequest(sheetId: number, startRowIndex: number, endRowIndex: number): sheets_v4.Schema$Request {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex,
        endRowIndex,
        startColumnIndex: 1,
        endColumnIndex: COLUMN_COUNT,
      },
      cell: {
        userEnteredFormat: {
          textFormat: { bold: true },
          backgroundColor: { red: 0.93, green: 0.95, blue: 1 },
          verticalAlignment: 'MIDDLE',
        },
      },
      fields: 'userEnteredFormat(textFormat,backgroundColor,verticalAlignment)',
    },
  };
}

function textDateFormatRequest(sheetId: number): sheets_v4.Schema$Request {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: 0,
        endRowIndex: DATA_ROW_COUNT,
        startColumnIndex: 7, // H Fecha Pedido
        endColumnIndex: 9, // I Fecha Entrega (exclusivo)
      },
      cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' } } },
      fields: 'userEnteredFormat.numberFormat',
    },
  };
}

function hideColumnRequest(sheetId: number): sheets_v4.Schema$Request {
  return {
    updateDimensionProperties: {
      range: {
        sheetId,
        dimension: 'COLUMNS',
        startIndex: 12, // M Pagado
        endIndex: 13,
      },
      properties: { hiddenByUser: true },
      fields: 'hiddenByUser',
    },
  };
}

function freezeRowsRequest(sheetId: number, frozenRowCount: number): sheets_v4.Schema$Request {
  return {
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount } },
      fields: 'gridProperties.frozenRowCount',
    },
  };
}
