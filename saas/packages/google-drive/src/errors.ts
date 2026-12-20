import { ERROR_CODES, type ErrorCode } from '@pedidos/shared';

/** Error de negocio de la capa Google, con código estable para la API. */
export class GoogleDriveError extends Error {
  readonly code: ErrorCode | string;
  readonly httpStatus: number | undefined;
  readonly details: unknown;

  constructor(code: ErrorCode | string, message: string, options?: { httpStatus?: number; details?: unknown }) {
    super(message);
    this.name = 'GoogleDriveError';
    this.code = code;
    this.httpStatus = options?.httpStatus;
    this.details = options?.details;
  }
}

interface GoogleLikeError {
  code?: number | string;
  status?: number;
  message?: string;
  response?: { status?: number; data?: { error?: string | { message?: string; status?: string } } };
  errors?: Array<{ reason?: string; message?: string }>;
}

/** Traduce errores de googleapis a errores tipados del dominio. */
export function mapGoogleError(err: unknown): GoogleDriveError {
  if (err instanceof GoogleDriveError) return err;
  const e = (err ?? {}) as GoogleLikeError;
  const status = typeof e.code === 'number' ? e.code : (e.response?.status ?? e.status);
  const apiError = e.response?.data?.error;
  const apiStatus = typeof apiError === 'object' ? apiError?.status : undefined;
  const apiMessage = typeof apiError === 'object' ? apiError?.message : typeof apiError === 'string' ? apiError : undefined;
  const message = apiMessage || e.message || 'Error desconocido de Google.';
  const reasons = (e.errors ?? []).map((x) => x.reason).filter(Boolean);
  const reasonText = `${apiStatus ?? ''} ${reasons.join(',')} ${message}`.toLowerCase();

  if (status === 401 || reasonText.includes('invalid_grant') || reasonText.includes('unauthorized')) {
    return new GoogleDriveError(ERROR_CODES.GOOGLE_AUTH_REVOKED, 'La autorización de Google fue revocada o venció. Reconecta tu cuenta de Drive.', { httpStatus: status, details: message });
  }
  if (status === 403 && (reasonText.includes('rate limit') || reasonText.includes('quota') || reasonText.includes('userratelimitexceeded'))) {
    return new GoogleDriveError(ERROR_CODES.GOOGLE_RATE_LIMITED, 'Google limitó temporalmente las solicitudes. Intenta nuevamente en unos segundos.', { httpStatus: status, details: message });
  }
  if (status === 404 || reasonText.includes('not found')) {
    return new GoogleDriveError(ERROR_CODES.SHEET_NOT_FOUND, 'No se encontró la hoja de cálculo en el Drive del negocio.', { httpStatus: status, details: message });
  }
  if (status === 403) {
    return new GoogleDriveError(ERROR_CODES.GOOGLE_AUTH_REVOKED, 'Sin permiso para acceder a la hoja. Reconecta tu cuenta de Drive.', { httpStatus: status, details: message });
  }
  if (typeof status === 'number' && status >= 500) {
    return new GoogleDriveError(ERROR_CODES.GOOGLE_UNAVAILABLE, 'Google no está disponible en este momento. Intenta nuevamente en unos minutos.', { httpStatus: status, details: message });
  }
  return new GoogleDriveError(ERROR_CODES.GOOGLE_UNAVAILABLE, 'No se pudo comunicar con Google Drive.', { httpStatus: status, details: message });
}
