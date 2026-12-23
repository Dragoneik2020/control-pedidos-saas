import { describe, expect, it } from 'vitest';
import { ORDER_HEADERS, SCHEMA_VERSION } from '@pedidos/shared';
import { GoogleDriveError } from '../src/errors';
import { buildV1MigrationPlan, normalizeV1Date, V1_HEADERS } from '../src/migrate';
import { TenantSheetsClient } from '../src/client';

const V1_ORDER_HEADERS = ORDER_HEADERS.slice(0, 11);
const NOW = new Date('2026-12-23T12:00:00.000Z');

function v1Orders(): unknown[][] {
  return [
    ['CONTROL DE PEDIDOS'],
    [],
    [],
    [],
    [...V1_ORDER_HEADERS],
    ['PED-001', 'María Pérez', '+56912345678', 'Torta', 1, 18000, 46377, 46378, 'Pendiente', 'Media', 'Sin nueces'],
    ['PED-002', 'Juan Soto', '', 'Pan', 2, 5000, '20/12/2026', '', 'Entregado', 'Baja', ''],
  ];
}

function v1History(): unknown[][] {
  return [
    [...V1_ORDER_HEADERS],
    ['PED-003', 'Ana Díaz', '+56987654321', 'Empanadas', 12, 24000, 46370, 46371, 'Entregado', 'Alta', ''],
  ];
}

describe('migración v1 → v2', () => {
  it('normaliza fechas seriales, ISO y DD/MM/YYYY sin corrimiento', () => {
    expect(normalizeV1Date(46377)).toBe('2026-12-21');
    expect(normalizeV1Date(46378)).toBe('2026-12-22');
    expect(normalizeV1Date('2026-12-20')).toBe('2026-12-20');
    expect(normalizeV1Date('20/12/2026')).toBe('2026-12-20');
    expect(normalizeV1Date('31/02/2026')).toBeNull();
    expect(normalizeV1Date('')).toBeNull();
  });

  it('construye un plan con columna M, fechas ISO, pagados y _meta', () => {
    const plan = buildV1MigrationPlan({
      spreadsheetId: 'sheet-1',
      tenantId: 'tenant-1',
      ordersValues: v1Orders(),
      historyValues: v1History(),
      pagadosMap: { 'PED-001': true, 'PED-003': true },
      now: NOW,
    });
    expect(plan.valid).toBe(true);
    expect(plan.counts).toEqual({ ordersBefore: 2, ordersAfter: 2, historyBefore: 1, historyAfter: 1 });
    expect(plan.paidImported).toBe(2);
    expect(plan.datesNormalized).toBeGreaterThanOrEqual(3);
    expect(plan.nextOrderSeq).toBe(4);
    expect(plan.metaValues).toEqual([
      ['schema_version', String(SCHEMA_VERSION)],
      ['tenant_id', 'tenant-1'],
      ['next_order_seq', '4'],
      ['installed_at', NOW.toISOString()],
      ['app', 'control-pedidos-saas'],
    ]);
    const firstRow = plan.valueUpdates.find((u) => u.range === 'Pedidos!B6:M6');
    expect(firstRow?.values[0]).toEqual([
      'PED-001', 'María Pérez', '+56912345678', 'Torta', 1, 18000,
      '2026-12-21', '2026-12-22', 'Pendiente', 'Media', 'Sin nueces', true,
    ]);
    const header = plan.valueUpdates.find((u) => u.range === 'Historial!M1');
    expect(header?.values[0]).toEqual(['Pagado']);
    expect(plan.sample.every((s) => s.equal)).toBe(true);
    expect(plan.expected.orders.map((o) => o.id)).toEqual(['PED-001', 'PED-002']);
  });

  it('deja pagados en FALSE y avisa cuando no hay PAGADOS_MAP', () => {
    const plan = buildV1MigrationPlan({
      spreadsheetId: 'sheet-1',
      tenantId: 'tenant-1',
      ordersValues: v1Orders(),
      historyValues: v1History(),
      now: NOW,
    });
    expect(plan.paidUnavailable).toBe(true);
    expect(plan.paidImported).toBe(0);
    expect(plan.warnings.some((w) => w.includes('PAGADOS_MAP'))).toBe(true);
  });

  it('rechaza encabezados distintos de v1, hojas ya v2 y tenant ajeno', () => {
    const base = { spreadsheetId: 's', tenantId: 'tenant-1', historyValues: v1History(), now: NOW };
    expect(() => buildV1MigrationPlan({ ...base, ordersValues: [[]] })).toThrow(GoogleDriveError);
    expect(() => buildV1MigrationPlan({
      ...base,
      ordersValues: v1Orders(),
      existingMetaValues: [['schema_version', '2'], ['tenant_id', 'tenant-1']],
    })).toThrow(GoogleDriveError);
    expect(() => buildV1MigrationPlan({
      ...base,
      ordersValues: v1Orders(),
      existingMetaValues: [['tenant_id', 'otro-tenant']],
    })).toThrow(GoogleDriveError);
  });

  it('en dryRun no crea respaldo ni escribe en la hoja', async () => {
    const batchGet = async () => ({
      data: { valueRanges: [
        { values: v1Orders() },
        { values: v1History() },
        { values: [['schema_version', '1'], ['tenant_id', 'tenant-1']] },
      ] },
    });
    let writes = 0;
    const sheets = { spreadsheets: { values: { batchGet }, batchUpdate: async () => { writes += 1; return { data: {} }; } } };
    const drive = { files: { copy: async () => { throw new Error('no debería llamarse'); } } };
    const client = new TenantSheetsClient(sheets as never, drive as never);
    const infoCalls: string[] = [];
    client.getInfo = async () => {
      infoCalls.push('getInfo');
      return { spreadsheetId: 's', title: 'Pedidos', timeZone: 'America/Santiago', tabs: [
        { sheetId: 1, title: 'Pedidos', index: 0, hidden: false, frozenRowCount: 5, rowCount: 1000, columnCount: 13 },
        { sheetId: 2, title: 'Historial', index: 1, hidden: false, frozenRowCount: 1, rowCount: 1000, columnCount: 13 },
        { sheetId: 3, title: '_meta', index: 2, hidden: true, frozenRowCount: 0, rowCount: 10, columnCount: 2 },
      ] };
    };
    const res = await client.migrateV1ToV2({
      spreadsheetId: 's', tenantId: 'tenant-1', ordersValues: [], historyValues: [], dryRun: true, now: NOW,
    });
    expect(res.dryRun).toBe(true);
    expect(res.ok).toBe(true);
    expect(res.backupId).toBeNull();
    expect(writes).toBe(0);
  });
});
