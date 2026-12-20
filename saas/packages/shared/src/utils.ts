import {
  COUNTRY_PHONE_PREFIX,
  DEFAULT_COUNTRY_CODE,
  ORDER_STATUSES,
  RESERVED_SLUGS,
  type OrderStatus,
} from './constants';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valida una fecha de negocio `YYYY-MM-DD` (año, mes y día reales). */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function partsInTimeZone(date: Date, timeZone: string): string {
  // en-CA produce YYYY-MM-DD; se pide por partes para no depender del formato de locale.
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Fecha de negocio de "hoy" en la zona horaria del tenant. */
export function todayInTimeZone(timeZone = 'America/Santiago', now: Date = new Date()): string {
  return partsInTimeZone(now, timeZone);
}

/** Formatea un Date (p. ej. celda fecha de Sheets) como YYYY-MM-DD en la zona del tenant. */
export function formatDateInTimeZone(date: Date, timeZone = 'America/Santiago'): string {
  return partsInTimeZone(date, timeZone);
}

/** Convierte un serial de fecha de Google Sheets (epoch 1899-12-30) a YYYY-MM-DD. */
export function sheetsSerialToDateString(serial: number): string {
  const days = Math.floor(serial);
  const d = new Date(Date.UTC(1899, 11, 30) + days * 86_400_000);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Normaliza un valor de celda de fecha a texto `YYYY-MM-DD`.
 * - Texto `YYYY-MM-DD` válido: se devuelve tal cual.
 * - Date: se formatea en la zona horaria del tenant.
 * - Número (serial de Sheets): se convierte con el epoch de Sheets.
 * - Texto ISO con hora: se interpreta como instante y se formatea en la zona.
 * Devuelve null si no es una fecha reconocible.
 */
export function normalizeSheetDate(
  value: unknown,
  timeZone = 'America/Santiago',
): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (isValidDateString(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
      const d = new Date(trimmed);
      if (!Number.isNaN(d.getTime())) return formatDateInTimeZone(d, timeZone);
    }
    return null;
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return formatDateInTimeZone(value, timeZone);
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return sheetsSerialToDateString(value);
  }
  return null;
}

/** Suma (o resta) días a una fecha `YYYY-MM-DD` sin usar la zona horaria local. */
export function addDays(dateStr: string, days: number): string {
  const m = DATE_RE.exec(dateStr);
  if (!m) throw new Error(`Fecha inválida: ${dateStr}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Rango [inicio, fin] de un mes calendario (`month` 1..12). */
export function monthRange(year: number, month: number): { from: string; to: string } {
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from, to };
}

/** Periodo `YYYY-MM` en la zona horaria del tenant (para usage_counters). */
export function currentPeriod(timeZone = 'America/Santiago', now: Date = new Date()): string {
  return todayInTimeZone(timeZone, now).slice(0, 7);
}

/** Normaliza un teléfono a E.164 (`+56...`) según el país del tenant. */
export function normalizePhoneE164(
  raw: unknown,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  if (raw === null || raw === undefined) return null;
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;
  const cc = countryCode.toUpperCase();
  const prefix = COUNTRY_PHONE_PREFIX[cc] ?? cc.replace(/\D/g, '');
  if (!prefix) return null;

  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length < 8 || digits.length > 15) {
    // Un número local puede tener 8-9 dígitos; con prefijo país, hasta 15.
    if (digits.length < 8) return null;
  }

  let normalized: string;
  if (digits.startsWith(prefix) && digits.length >= prefix.length + 8) {
    normalized = `+${digits}`;
  } else if (digits.startsWith('0')) {
    const rest = digits.replace(/^0+/, '');
    if (!rest) return null;
    normalized = rest.startsWith(prefix) && rest.length >= prefix.length + 8
      ? `+${rest}`
      : `+${prefix}${rest}`;
  } else {
    normalized = `+${prefix}${digits}`;
  }

  const totalDigits = normalized.length - 1;
  if (totalDigits < 8 || totalDigits > 15) return null;
  return normalized;
}

/** Formato legible E.164 para mostrar (p. ej. `+56 9 1234 5678` no se intenta; se conserva E.164). */
export function isValidSlug(slug: unknown): slug is string {
  if (typeof slug !== 'string') return false;
  if (slug.length < 3 || slug.length > 40) return false;
  if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) return false;
  return true;
}

export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug.toLowerCase());
}

/** Sugiere un slug válido a partir del nombre del negocio. */
export function slugify(input: string): string {
  const base = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : base.padEnd(3, '0').slice(0, 40);
}

/** Etiqueta por defecto de un estado (coincide con la app actual). */
export const DEFAULT_STATE_LABELS: Record<OrderStatus, string> = {
  Pendiente: 'Pendiente',
  'En Proceso': 'En Proceso',
  Completado: 'Completado',
  Entregado: 'Entregado',
  Cancelado: 'Cancelado',
};

/** Plantillas por defecto de WhatsApp (copiadas de la app actual). */
export const DEFAULT_WA_TEMPLATES: Record<(typeof import('./constants').WA_EVENTS)[number], string> = {
  nuevo:
    'Hola {cliente} 👋\n✅ Recibimos tu pedido.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nTe avisaremos cuando esté listo. ¡Gracias!',
  'En Proceso':
    'Hola {cliente} 👋\n🔵 Tu pedido está en preparación.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nTe avisaremos cuando esté entregado.',
  Completado:
    'Hola {cliente} 👋\n🟣 Tu pedido está listo.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nCoordina la entrega cuando quieras. ¡Gracias!',
  Entregado:
    'Hola {cliente} 👋\n🟢 Tu pedido fue entregado.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\n¡Gracias por confiar en nosotros!',
  Cancelado:
    'Hola {cliente} 👋\n🔴 Tu pedido fue cancelado.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nSi crees que es un error, escríbenos.',
};

export interface TemplateOrderVars {
  id: string;
  client: string;
  product: string;
  quantity: number;
  amount: number;
  deliveryDate: string | null;
}

/** Formatea un entero con separador de miles chileno (punto): 18000 -> "18.000". */
export function formatClpNumber(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? '-' : '';
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function orderTotal(order: Pick<TemplateOrderVars, 'amount' | 'quantity'>): number {
  return Math.round(Number(order.amount) || 0) * (Number(order.quantity) || 0);
}

/** Reemplaza las variables de una plantilla de WhatsApp. */
export function renderTemplate(template: string, order: TemplateOrderVars): string {
  const map: Record<string, string> = {
    '{cliente}': String(order.client ?? ''),
    '{id}': String(order.id ?? ''),
    '{producto}': String(order.product ?? ''),
    '{cantidad}': String(order.quantity ?? 1),
    '{total}': formatClpNumber(orderTotal(order)),
    '{entrega}': order.deliveryDate || 'a confirmar',
  };
  let out = String(template ?? '');
  for (const [key, value] of Object.entries(map)) {
    out = out.split(key).join(value);
  }
  return out;
}

/** ID de pedido: `PED-001`, `PED-1000` (mínimo 3 dígitos). */
export function formatOrderId(seq: number): string {
  const n = Math.max(1, Math.trunc(seq));
  return `PED-${String(n).padStart(3, '0')}`;
}

/** Extrae el número de secuencia de un ID `PED-###`; null si no corresponde. */
export function parseOrderId(id: string): number | null {
  const m = /^PED-(\d{3,})$/.exec(id);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

export { ORDER_STATUSES };
