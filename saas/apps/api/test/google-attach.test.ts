import { describe, expect, it } from 'vitest';
import { parsePagadosMap, parseSpreadsheetId } from '../src/google/google.service';

describe('vincular hoja existente (T-403)', () => {
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';

  it('acepta un ID o un enlace de Google Sheets y rechaza valores inválidos', () => {
    expect(parseSpreadsheetId(id)).toBe(id);
    expect(parseSpreadsheetId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id);
    expect(parseSpreadsheetId(`  ${id}  `)).toBe(id);
    expect(parseSpreadsheetId('')).toBeNull();
    expect(parseSpreadsheetId('no-es-un-id')).toBeNull();
    expect(parseSpreadsheetId('https://example.com/abc')).toBeNull();
  });

  it('normaliza los IDs pagados importados de la app antigua', () => {
    expect(parsePagadosMap('ped-001, PED-002; xxx')).toEqual(['PED-001', 'PED-002']);
    expect(parsePagadosMap(['PED-003', 'malo'])).toEqual(['PED-003']);
    expect(parsePagadosMap({ 'PED-004': true, 'PED-005': false })).toEqual({ 'PED-004': true });
    expect(parsePagadosMap(null)).toBeUndefined();
    expect(parsePagadosMap('sin ids')).toBeUndefined();
  });
});
