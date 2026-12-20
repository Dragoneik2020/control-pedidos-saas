import { describe, expect, it } from 'vitest';
import { ORDER_HEADERS, SCHEMA_VERSION } from '@pedidos/shared';
import {
  TokenCryptoError,
  decryptToken,
  defaultMeta,
  encryptToken,
  generateEncryptionKey,
  headersMatch,
  maxOrderSeq,
  metaToValues,
  nextSheetRow,
  orderToSheetRow,
  parseOrderRow,
  parseSheetMeta,
  tokenKeyVersion,
} from '../src';

describe('cifrado de tokens (AES-256-GCM)', () => {
  it('cifra y descifra un refresh token con formato versionado', () => {
    const key = generateEncryptionKey();
    const token = encryptToken('1//0gRefreshTokenDePrueba', key);
    expect(token.startsWith('v1:')).toBe(true);
    expect(token.split(':')).toHaveLength(4);
    expect(tokenKeyVersion(token)).toBe('v1');
    expect(decryptToken(token, key)).toBe('1//0gRefreshTokenDePrueba');
  });

  it('detecta alteraciones, clave incorrecta y formato inválido', () => {
    const key = generateEncryptionKey();
    const token = encryptToken('refresh-token', key);
    const parts = token.split(':');
    parts[3] = Buffer.from('otro contenido').toString('base64');
    expect(() => decryptToken(parts.join(':'), key)).toThrow(TokenCryptoError);
    expect(() => decryptToken(token, generateEncryptionKey())).toThrow(TokenCryptoError);
    expect(() => decryptToken('formato-malo', key)).toThrow(TokenCryptoError);
    expect(() => encryptToken('x', 'corta')).toThrow(TokenCryptoError);
  });

  it('soporta rotación de claves v1/v2', () => {
    const oldKey = generateEncryptionKey();
    const newKey = generateEncryptionKey();
    const tokenV1 = encryptToken('token-1', oldKey, 'v1');
    const tokenV2 = encryptToken('token-2', newKey, 'v2');
    const keyMap = { v1: oldKey, v2: newKey };
    expect(decryptToken(tokenV1, keyMap)).toBe('token-1');
    expect(decryptToken(tokenV2, keyMap)).toBe('token-2');
  });
});

describe('esquema de hoja v2', () => {
  it('valida encabezados exactos B..M', () => {
    expect(headersMatch([...ORDER_HEADERS])).toBe(true);
    expect(headersMatch([...ORDER_HEADERS].slice(0, 11))).toBe(false);
    expect(headersMatch(['ID', 'Cliente'])).toBe(false);
  });

  it('escribe y relee una fila de pedido sin corrimiento de fechas', () => {
    const order = {
      id: 'PED-007',
      client: 'María Pérez',
      phone: '+56912345678',
      product: 'Torta de chocolate',
      quantity: 2,
      amount: 18000,
      orderDate: '2026-12-20',
      deliveryDate: '2026-12-22',
      status: 'Pendiente' as const,
      priority: 'Media' as const,
      notes: 'Sin nueces',
      paid: false,
    };
    const row = orderToSheetRow(order);
    expect(row).toHaveLength(12);
    expect(row[6]).toBe('2026-12-20');
    expect(row[11]).toBe(false);
    const parsed = parseOrderRow(row, 6, 'America/Santiago', 'pedidos');
    expect(parsed).toMatchObject({ ...order, location: 'pedidos', sheetRow: 6 });
  });

  it('normaliza fechas Date/serial y teléfono vacío al leer', () => {
    const row = [
      'PED-008',
      'Ana',
      '',
      'Pan',
      1,
      2500,
      new Date(Date.UTC(2026, 11, 20, 15, 0, 0)),
      46378,
      'Completado',
      'Alta',
      '',
      'TRUE',
    ];
    const parsed = parseOrderRow(row, 9, 'America/Santiago', 'pedidos');
    expect(parsed?.orderDate).toBe('2026-12-20');
    expect(parsed?.deliveryDate).toBe('2026-12-22');
    expect(parsed?.phone).toBeNull();
    expect(parsed?.paid).toBe(true);
    expect(parsed?.notes).toBeNull();
  });

  it('ignora filas sin ID de pedido válido', () => {
    expect(parseOrderRow(['', 'nota', '', '', '', '', '', '', '', '', '', ''], 6)).toBeNull();
    expect(parseOrderRow(['PED-12', 'X', '', 'P', 1, 0, '', '', '', '', '', ''], 6)).toBeNull();
  });

  it('lee y escribe _meta conservando el contador', () => {
    const meta = defaultMeta('tenant-1', '2026-12-20T12:00:00.000Z', 124);
    expect(meta).toMatchObject({ schemaVersion: SCHEMA_VERSION, tenantId: 'tenant-1', nextOrderSeq: 124 });
    const parsed = parseSheetMeta(metaToValues(meta));
    expect(parsed).toEqual(meta);
    expect(parseSheetMeta([])).toMatchObject({ schemaVersion: 0, nextOrderSeq: 1, tenantId: null });
  });

  it('calcula siguiente fila y secuencia máxima', () => {
    expect(nextSheetRow([], 'pedidos')).toBe(6);
    expect(nextSheetRow([], 'historial')).toBe(2);
    expect(nextSheetRow([{ sheetRow: 8 }, { sheetRow: 12 }], 'pedidos')).toBe(13);
    expect(nextSheetRow([{ sheetRow: 2 }, { sheetRow: 5 }], 'historial')).toBe(6);
    expect(maxOrderSeq([{ id: 'PED-001' }, { id: 'PED-0124' }, { id: 'otro' }])).toBe(124);
  });
});
