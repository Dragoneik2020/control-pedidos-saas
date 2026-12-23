import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WA_TEMPLATES,
  addDays,
  currentPeriod,
  formatClpNumber,
  formatOrderId,
  isReservedSlug,
  isValidDateString,
  isValidSlug,
  monthRange,
  normalizePhoneE164,
  normalizeSheetDate,
  orderTotal,
  parseOrderId,
  renderTemplate,
  slugify,
  todayInTimeZone,
} from '../src';

describe('fechas de negocio', () => {
  it('valida fechas reales YYYY-MM-DD', () => {
    expect(isValidDateString('2026-12-22')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('22-12-2026')).toBe(false);
  });

  it('calcula hoy en la zona del tenant (sin corrimiento UTC)', () => {
    // 2026-12-21 02:30 UTC = 2026-12-20 23:30 en Santiago (UTC-3 en verano)
    const now = new Date('2026-12-21T02:30:00.000Z');
    expect(todayInTimeZone('America/Santiago', now)).toBe('2026-12-20');
    expect(todayInTimeZone('UTC', now)).toBe('2026-12-21');
  });

  it('normaliza Date, serial y texto ISO sin perder el día', () => {
    const sheetDate = new Date(Date.UTC(2026, 11, 22, 2, 0, 0));
    expect(normalizeSheetDate(sheetDate, 'America/Santiago')).toBe('2026-12-21');
    expect(normalizeSheetDate('2026-12-22', 'America/Santiago')).toBe('2026-12-22');
    expect(normalizeSheetDate(46378)).toBe('2026-12-22');
    expect(normalizeSheetDate('no es fecha')).toBeNull();
  });

  it('suma días y calcula rangos de mes', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(monthRange(2024, 2)).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(currentPeriod('America/Santiago', new Date('2027-01-01T02:30:00.000Z'))).toBe('2026-12');
  });
});

describe('teléfonos', () => {
  it('normaliza a E.164 con prefijo país', () => {
    expect(normalizePhoneE164('+56 9 1234 5678')).toBe('+56912345678');
    expect(normalizePhoneE164('912345678', 'CL')).toBe('+56912345678');
    expect(normalizePhoneE164('0912345678', 'CL')).toBe('+56912345678');
    expect(normalizePhoneE164('56 9 1234 5678', 'CL')).toBe('+56912345678');
    expect(normalizePhoneE164('0056 9 1234 5678', 'CL')).toBe('+56912345678');
    expect(normalizePhoneE164('11 9876 5432', 'AR')).toBe('+541198765432');
    expect(normalizePhoneE164('')).toBeNull();
    expect(normalizePhoneE164('123')).toBeNull();
  });
});

describe('slugs', () => {
  it('valida formato y reservados', () => {
    expect(isValidSlug('panaderia-rosa')).toBe(true);
    expect(isValidSlug('ab')).toBe(false);
    expect(isValidSlug('-abc')).toBe(false);
    expect(isValidSlug('Mayus')).toBe(false);
    expect(isReservedSlug('admin')).toBe(true);
    expect(isReservedSlug('negocio1')).toBe(false);
  });

  it('sugiere un slug desde el nombre', () => {
    expect(slugify('Panadería La Rosa')).toBe('panaderia-la-rosa');
    expect(slugify('Ñandú & Cía.')).toBe('nandu-cia');
    expect(slugify('A')).toBe('a00');
  });
});

describe('IDs y montos', () => {
  it('genera y lee IDs PED-###', () => {
    expect(formatOrderId(1)).toBe('PED-001');
    expect(formatOrderId(1000)).toBe('PED-1000');
    expect(parseOrderId('PED-00124')).toBe(124);
    expect(parseOrderId('PED-12')).toBeNull();
  });

  it('calcula total y formato chileno', () => {
    expect(orderTotal({ amount: 18000, quantity: 2 })).toBe(36000);
    expect(formatClpNumber(18000)).toBe('18.000');
    expect(formatClpNumber(1234567)).toBe('1.234.567');
  });
});

describe('plantillas de WhatsApp', () => {
  it('reemplaza todas las variables', () => {
    const out = renderTemplate(DEFAULT_WA_TEMPLATES.nuevo, {
      id: 'PED-001',
      client: 'María',
      product: 'Torta',
      quantity: 2,
      amount: 9000,
      deliveryDate: '2026-12-22',
    });
    expect(out).toContain('Hola María');
    expect(out).toContain('Pedido PED-001: Torta x2');
    expect(out).toContain('Total: $18.000');
    expect(out).toContain('Entrega: 2026-12-22');
    expect(out).not.toContain('{');
  });

  it('usa "a confirmar" si no hay fecha de entrega', () => {
    const out = renderTemplate('Entrega: {entrega}', {
      id: 'PED-002',
      client: 'Ana',
      product: 'Pan',
      quantity: 1,
      amount: 1000,
      deliveryDate: null,
    });
    expect(out).toBe('Entrega: a confirmar');
  });
});

describe('normalizePhoneE164', () => {
  it('antepone el prefijo del país a un móvil local de 9 dígitos', () => {
    expect(normalizePhoneE164('9 1234 5678', 'CL')).toBe('+56912345678');
  });

  it('quita el 0 inicial local antes de aplicar el prefijo', () => {
    expect(normalizePhoneE164('0912345678', 'CL')).toBe('+56912345678');
  });

  it('respeta un número que ya trae el prefijo del país', () => {
    expect(normalizePhoneE164('+56 9 1234 5678', 'CL')).toBe('+56912345678');
    expect(normalizePhoneE164('+51 987 654 321', 'PE')).toBe('+51987654321');
  });

  it('devuelve null si no hay dígitos o el número es inválido', () => {
    expect(normalizePhoneE164('', 'CL')).toBeNull();
    expect(normalizePhoneE164('abc', 'CL')).toBeNull();
    expect(normalizePhoneE164('123', 'CL')).toBeNull();
  });
});
