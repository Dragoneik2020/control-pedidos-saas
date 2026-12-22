/** Utilidades de formato seguras para componentes de servidor y cliente. */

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
