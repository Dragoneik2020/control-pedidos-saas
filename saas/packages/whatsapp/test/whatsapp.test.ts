import { describe, expect, it, vi } from 'vitest';
import { OpenWAProvider, WhatsAppError } from '../src';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('OpenWAProvider', () => {
  it('envía texto con X-API-Key y chatId en el formato verificado', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ id: 'msg-1' }));
    const provider = new OpenWAProvider({
      baseUrl: 'https://openwa.example/',
      apiKey: 'secreta',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const result = await provider.sendText('t_abc_1', '+56912345678', 'Hola');
    expect(result).toEqual({ providerMessageId: 'msg-1' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openwa.example/api/sessions/t_abc_1/messages/send-text');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('secreta');
    expect(JSON.parse(String(init.body))).toEqual({ chatId: '56912345678@c.us', text: 'Hola' });
  });

  it('mapea 401 a error tipado sin filtrar la API Key', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ message: 'API key is required' }, 401));
    const provider = new OpenWAProvider({
      baseUrl: 'https://openwa.example',
      apiKey: 'secreta',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await expect(provider.listSessions()).rejects.toBeInstanceOf(WhatsAppError);
    await expect(provider.listSessions()).rejects.not.toThrow(/secreta/);
  });

  it('interpreta estado y QR de la respuesta', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ status: 'awaiting_qr', qr: { base64: 'data:image/png;base64,AAA', expiresAt: '2026-12-20T12:00:00Z' } }),
    );
    const provider = new OpenWAProvider({
      baseUrl: 'https://openwa.example',
      apiKey: 'k',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const info = await provider.getQr('ses');
    expect(info.status).toBe('awaiting_qr');
    expect(info.qr?.imageBase64).toContain('base64');
    expect(info.qr?.expiresAt).toBe('2026-12-20T12:00:00Z');
  });

  it('interpreta el contrato real de OpenWA (qrCode data URL, qr_ready, initializing)', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.endsWith('/qr')) {
        return jsonResponse({ qrCode: 'data:image/png;base64,BBB', status: 'qr_ready' });
      }
      return jsonResponse([
        { id: 's1', name: 'tenant-x', status: 'initializing', phone: '56911111111' },
        { id: 's2', name: 'tenant-y', status: 'ready', phone: '56922222222' },
      ]);
    });
    const provider = new OpenWAProvider({
      baseUrl: 'https://openwa.example',
      apiKey: 'k',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    const sessions = await provider.listSessions();
    expect(sessions).toEqual([
      { id: 's1', name: 'tenant-x', status: 'creating', phoneE164: '56911111111' },
      { id: 's2', name: 'tenant-y', status: 'connected', phoneE164: '56922222222' },
    ]);
    const info = await provider.getQr('s1');
    expect(info.status).toBe('awaiting_qr');
    expect(info.qr?.imageBase64).toBe('data:image/png;base64,BBB');
  });
});
