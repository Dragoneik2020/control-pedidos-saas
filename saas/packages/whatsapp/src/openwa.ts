import { ERROR_CODES } from '@pedidos/shared';
import {
  WhatsAppError,
  mapWhatsAppError,
  type OpenWASessionInfo,
  type QrInfo,
  type SessionStatus,
  type WaSessionStatus,
  type WhatsAppProvider,
} from './provider';

export interface OpenWAProviderConfig {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  /** Rutas configurables: los endpoints de crear/QR/estado/logout deben confirmarse en Fase 0. */
  paths?: Partial<OpenWAPaths>;
  chatIdFormat?: string;
  fetchFn?: typeof fetch;
}

export interface OpenWAPaths {
  list: string;
  create: string;
  status: string;
  qr: string;
  start: string;
  stop: string;
  logout: string;
  delete: string;
  send: string;
}

export const DEFAULT_OPENWA_PATHS: OpenWAPaths = {
  list: '/api/sessions',
  create: '/api/sessions',
  status: '/api/sessions/{id}',
  qr: '/api/sessions/{id}/qr',
  start: '/api/sessions/{id}/start',
  stop: '/api/sessions/{id}/stop',
  logout: '/api/sessions/{id}/logout',
  delete: '/api/sessions/{id}',
  send: '/api/sessions/{id}/messages/send-text',
};

const DEFAULT_CHAT_ID_FORMAT = '{phone}@c.us';

function normalizeStatus(raw: unknown): WaSessionStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (['connected', 'ready', 'open', 'authenticated', 'online'].includes(s)) return 'connected';
  if (['awaiting_qr', 'awaitingqr', 'qr_ready', 'qr', 'pairing', 'waiting_qr', 'scan_qr', 'pending'].includes(s)) return 'awaiting_qr';
  if (['disconnected', 'closed', 'close', 'logged_out', 'logout', 'offline', 'stopped', 'stop'].includes(s)) return 'disconnected';
  if (['error', 'failed', 'failure', 'action_required'].includes(s)) return 'error';
  if (['creating', 'created', 'starting', 'initializing', 'initializing_session', 'authenticating'].includes(s)) return 'creating';
  return 'disconnected';
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

function extractQrImage(data: Record<string, unknown>): string | undefined {
  const nested = (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>;
  const qrObj = (data.qr && typeof data.qr === 'object' ? data.qr : {}) as Record<string, unknown>;
  const rawQrCode = typeof data.qrCode === 'string' ? data.qrCode : undefined;
  const qrCodeAsImage =
    rawQrCode && (rawQrCode.startsWith('data:image') || rawQrCode.length > 100) ? rawQrCode : undefined;
  return firstString(
    data.qrImage,
    data.qrBase64,
    data.qrCodeBase64,
    data.base64,
    qrCodeAsImage,
    typeof data.qr === 'string' ? data.qr : undefined,
    qrObj.imageBase64,
    qrObj.base64,
    qrObj.image,
    nested.qrImage,
    nested.qrBase64,
    nested.qr,
  );
}

function extractQrCode(data: Record<string, unknown>): string | undefined {
  const qrObj = (data.qr && typeof data.qr === 'object' ? data.qr : {}) as Record<string, unknown>;
  return firstString(data.qrCode, data.qrText, qrObj.code, qrObj.text);
}

/**
 * Adaptador HTTP de OpenWA. Solo lo usan api/worker en el servidor: la API Key,
 * la URL y el nombre real de sesión nunca se envían al navegador.
 */
export class OpenWAProvider implements WhatsAppProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly paths: OpenWAPaths;
  private readonly chatIdFormat: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: OpenWAProviderConfig) {
    if (!config.baseUrl) throw new WhatsAppError(ERROR_CODES.WHATSAPP_UNAVAILABLE, 'Falta OPENWA_BASE_URL.');
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.paths = { ...DEFAULT_OPENWA_PATHS, ...(config.paths ?? {}) };
    this.chatIdFormat = config.chatIdFormat || DEFAULT_CHAT_ID_FORMAT;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  private path(template: string, id?: string): string {
    return id ? template.replace('{id}', encodeURIComponent(id)) : template;
  }

  private async request(
    method: 'GET' | 'POST' | 'DELETE',
    template: string,
    options: { id?: string; body?: unknown } = {},
  ): Promise<Record<string, unknown>> {
    const url = `${this.baseUrl}${this.path(template, options.id)}`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw mapWhatsAppError(err);
    }
    const text = await res.text();
    let parsed: unknown = undefined;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
    }
    if (!res.ok) {
      const messageFromBody =
        parsed && typeof parsed === 'object'
          ? firstString((parsed as Record<string, unknown>).message, (parsed as Record<string, unknown>).error)
          : undefined;
      if (res.status === 401 || res.status === 403) {
        throw new WhatsAppError(
          ERROR_CODES.WHATSAPP_UNAVAILABLE,
          'OpenWA rechazó la API Key configurada en el servidor.',
          res.status,
        );
      }
      const suffix = messageFromBody ? `: ${messageFromBody}` : '';
      throw new WhatsAppError(
        ERROR_CODES.WHATSAPP_UNAVAILABLE,
        `OpenWA respondió ${res.status}${suffix}`,
        res.status,
      );
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return parsed === undefined ? {} : { data: parsed };
  }

  /** Lista sesiones existentes (GET /api/sessions). */
  async listSessions(): Promise<OpenWASessionInfo[]> {
    const res = await this.request('GET', this.paths.list);
    const raw = Array.isArray(res) ? res : res.data ?? res.sessions;
    if (!Array.isArray(raw)) return [];
    const out: OpenWASessionInfo[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const id = firstString(s.id, s.sessionId, s.name);
      const name = firstString(s.name, s.sessionName, s.id);
      if (!id || !name) continue;
      const phoneE164 = firstString(s.phone, s.phoneNumber, s.phoneE164);
      const lastError = firstString(s.lastError, s.error);
      const connectedAt = firstString(s.connectedAt);
      out.push({
        id,
        name,
        status: normalizeStatus(s.status ?? s.state),
        ...(phoneE164 ? { phoneE164 } : {}),
        ...(lastError ? { lastError } : {}),
        ...(connectedAt ? { connectedAt } : {}),
      });
    }
    return out;
  }

  async createSession(input: { name: string }): Promise<{ providerSessionId: string }> {
    const res = await this.request('POST', this.paths.create, { body: { name: input.name } });
    const nested = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
    const providerSessionId = firstString(res.id, res.sessionId, res.name, nested.id, nested.sessionId, nested.name);
    if (!providerSessionId) {
      throw new WhatsAppError(ERROR_CODES.WHATSAPP_UNAVAILABLE, 'OpenWA no devolvió el identificador de la sesión.');
    }
    return { providerSessionId };
  }

  async getQr(providerSessionId: string): Promise<QrInfo> {
    const res = await this.request('GET', this.paths.qr, { id: providerSessionId });
    const nested = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
    const qrObj = (res.qr && typeof res.qr === 'object' ? res.qr : {}) as Record<string, unknown>;
    const rawStatus = res.status ?? res.state ?? nested.status ?? nested.state;
    const imageBase64 = extractQrImage(res);
    const code = extractQrCode(res);
    const hasQr = Boolean(imageBase64 || code);
    const status = rawStatus ? normalizeStatus(rawStatus) : hasQr ? 'awaiting_qr' : 'disconnected';
    const expiresAt = firstString(res.expiresAt, res.qrExpiresAt, nested.expiresAt, qrObj.expiresAt);
    const phoneE164 = firstString(res.phone, res.phoneNumber, res.phoneE164, nested.phone, nested.phoneE164);
    return {
      status,
      ...(imageBase64 || code
        ? { qr: { ...(imageBase64 ? { imageBase64 } : {}), ...(code ? { code } : {}), ...(expiresAt ? { expiresAt } : {}) } }
        : {}),
      ...(phoneE164 ? { phoneE164 } : {}),
    };
  }

  async getStatus(providerSessionId: string): Promise<SessionStatus> {
    const res = await this.request('GET', this.paths.status, { id: providerSessionId });
    const nested = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
    const status = normalizeStatus(res.status ?? res.state ?? nested.status ?? nested.state);
    const phoneE164 = firstString(res.phone, res.phoneNumber, res.phoneE164, nested.phone, nested.phoneE164);
    const lastError = firstString(res.lastError, res.error, nested.lastError);
    return { status, ...(phoneE164 ? { phoneE164 } : {}), ...(lastError ? { lastError } : {}) };
  }

  async start(providerSessionId: string): Promise<void> {
    await this.request('POST', this.paths.start, { id: providerSessionId });
  }

  async stop(providerSessionId: string): Promise<void> {
    await this.request('POST', this.paths.stop, { id: providerSessionId });
  }

  async logout(providerSessionId: string): Promise<void> {
    await this.request('POST', this.paths.logout, { id: providerSessionId });
  }

  async deleteSession(providerSessionId: string): Promise<void> {
    await this.request('DELETE', this.paths.delete, { id: providerSessionId });
  }

  buildChatId(toE164: string): string {
    const digits = String(toE164).replace(/\D/g, '');
    return this.chatIdFormat.split('{phone}').join(digits).split('{e164}').join(`+${digits}`);
  }

  async sendText(
    providerSessionId: string,
    toE164: string,
    text: string,
  ): Promise<{ providerMessageId?: string }> {
    const res = await this.request('POST', this.paths.send, {
      id: providerSessionId,
      body: { chatId: this.buildChatId(toE164), text },
    });
    const nested = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, unknown>;
    const providerMessageId = firstString(res.id, res.messageId, nested.id, nested.messageId);
    return providerMessageId ? { providerMessageId } : {};
  }
}
