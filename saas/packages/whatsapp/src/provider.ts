import { ERROR_CODES, type ErrorCode } from '@pedidos/shared';

export type WaSessionStatus = 'creating' | 'awaiting_qr' | 'connected' | 'disconnected' | 'error';

export interface QrInfo {
  status: WaSessionStatus;
  qr?: {
    imageBase64?: string;
    code?: string;
    expiresAt?: string;
  };
  phoneE164?: string;
}

export interface SessionStatus {
  status: WaSessionStatus;
  phoneE164?: string;
  lastError?: string;
}

export interface OpenWASessionInfo {
  id: string;
  name: string;
  status: WaSessionStatus;
  phoneE164?: string;
  lastError?: string;
  connectedAt?: string;
}

export interface WhatsAppProvider {
  listSessions(): Promise<OpenWASessionInfo[]>;
  createSession(input: { name: string }): Promise<{ providerSessionId: string }>;
  getQr(providerSessionId: string): Promise<QrInfo>;
  getStatus(providerSessionId: string): Promise<SessionStatus>;
  start(providerSessionId: string): Promise<void>;
  stop(providerSessionId: string): Promise<void>;
  logout(providerSessionId: string): Promise<void>;
  deleteSession(providerSessionId: string): Promise<void>;
  sendText(
    providerSessionId: string,
    toE164: string,
    text: string,
  ): Promise<{ providerMessageId?: string }>;
}

export class WhatsAppError extends Error {
  readonly code: ErrorCode | string;
  readonly providerStatus: number | undefined;

  constructor(code: ErrorCode | string, message: string, providerStatus?: number) {
    super(message);
    this.name = 'WhatsAppError';
    this.code = code;
    this.providerStatus = providerStatus;
  }
}

export function mapWhatsAppError(err: unknown): WhatsAppError {
  if (err instanceof WhatsAppError) return err;
  const e = err as { name?: string; message?: string; status?: number };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return new WhatsAppError(ERROR_CODES.WHATSAPP_UNAVAILABLE, 'OpenWA no respondió a tiempo.');
  }
  return new WhatsAppError(ERROR_CODES.WHATSAPP_UNAVAILABLE, 'No se pudo comunicar con OpenWA.');
}
