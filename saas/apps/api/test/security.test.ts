import { describe, expect, it } from 'vitest';
import { SECURITY_HEADERS, clientIp, originAllowed, rateLimitBucket } from '../src/common/security.middleware';

describe('hardening de la API (T-405)', () => {
  it('fija cabeceras de seguridad sin exponer tecnología', () => {
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY');
    expect(SECURITY_HEADERS['Cache-Control']).toBe('no-store');
    expect(SECURITY_HEADERS['Content-Security-Policy']).toContain("frame-ancestors 'none'");
  });

  it('solo permite el origen configurado de la app', () => {
    expect(originAllowed(undefined, 'https://pedidos.rincon-z.cl')).toBe(true);
    expect(originAllowed('https://pedidos.rincon-z.cl', 'https://pedidos.rincon-z.cl')).toBe(true);
    expect(originAllowed('https://otro.cl', 'https://pedidos.rincon-z.cl')).toBe(false);
    expect(originAllowed('https://pedidos.rincon-z.cl.evil.com', 'https://pedidos.rincon-z.cl')).toBe(false);
  });

  it('aplica límites más estrictos a auth y exime health', () => {
    expect(rateLimitBucket('/api/v1/healthz')).toBeNull();
    expect(rateLimitBucket('/api/v1/readyz')).toBeNull();
    expect(rateLimitBucket('/api/v1/metrics')).toBeNull();
    expect(rateLimitBucket('/api/v1/auth/google')?.limit).toBe(20);
    expect(rateLimitBucket('/api/v1/google/connect')?.limit).toBe(20);
    expect(rateLimitBucket('/api/v1/webhooks/openwa')?.limit).toBe(120);
    expect(rateLimitBucket('/api/v1/tenants/t1/orders')?.limit).toBe(300);
  });

  it('toma la IP del cliente detrás del proxy inverso', () => {
    expect(clientIp({ headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }, ip: '10.0.0.1' } as never)).toBe('203.0.113.5');
    expect(clientIp({ headers: {}, ip: '127.0.0.1' } as never)).toBe('127.0.0.1');
  });
});
