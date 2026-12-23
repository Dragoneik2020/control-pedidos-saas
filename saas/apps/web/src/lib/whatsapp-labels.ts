/** Etiquetas en español para estados de sesión, eventos y mensajes de WhatsApp. */

export const WA_SESSION_STATUS_LABEL: Record<string, string> = {
  sin_sesion: 'Sin conectar',
  creating: 'Iniciando…',
  awaiting_qr: 'Esperando escaneo del QR',
  connected: 'Conectado',
  disconnected: 'Desconectado',
  error: 'Error de conexión',
  suspended: 'Suspendido',
};

export const WA_EVENT_LABEL: Record<string, string> = {
  nuevo: 'Pedido nuevo',
  'En Proceso': 'En preparación',
  Completado: 'Listo / completado',
  Entregado: 'Entregado',
  Cancelado: 'Cancelado',
  test: 'Mensaje de prueba',
};

export const WA_MESSAGE_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendiente de envío',
  processing: 'Enviando…',
  sent: 'Enviado',
  failed: 'Fallido',
  dead: 'Descartado tras reintentos',
  cancelled: 'Cancelado',
};

export function formatDateTimeCl(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}
