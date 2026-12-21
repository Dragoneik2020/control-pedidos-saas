import { cookies } from 'next/headers';

export const INTERNAL_API = (
  process.env.API_INTERNAL_URL ??
  process.env.API_URL ??
  'http://localhost:3001'
).replace(/\/+$/, '');

export const PUBLIC_API = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

/** GET a la API reenviando la cookie de sesión del navegador. */
export async function apiGet<T>(path: string): Promise<ApiResult<T>> {
  try {
    const cookie = (await cookies()).toString();
    const res = await fetch(`${INTERNAL_API}${path}`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

/** Formatea montos en pesos chilenos. */
export function formatClp(value: number): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(value);
}

/** Formatea una fecha YYYY-MM-DD como "22 dic". */
export function formatDay(value: string | null): string {
  if (!value) return 'Sin fecha';
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short' }).format(date);
}
