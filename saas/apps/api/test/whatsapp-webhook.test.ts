import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formatPrometheusMetrics } from '../src/health/metrics.service';
import { mapRemoteStatus, verifyOpenwaSignature } from '../src/whatsapp/whatsapp.service';

describe('webhook OpenWA (T-204)', () => {
  const secret = 'secreto-de-prueba-1234';
  const body = JSON.stringify({
    event: 'session.status',
    sessionId: 'remote-1',
    idempotencyKey: 'ik-1',
    data: { sessionId: 'remote-1', status: 'ready' },
  });
  const sign = (payload: string, key = secret) => `sha256=${createHmac('sha256', key).update(payload).digest('hex')}`;

  it('acepta la firma HMAC sha256 del cuerpo crudo y rechaza firma inválida o ausente', () => {
    expect(verifyOpenwaSignature(body, sign(body), secret, 'production')).toBe(true);
    expect(verifyOpenwaSignature(body, sign(body, 'otro-secreto'), secret, 'production')).toBe(false);
    expect(verifyOpenwaSignature(body, '', secret, 'production')).toBe(false);
    expect(verifyOpenwaSignature(`${body} `, sign(body), secret, 'production')).toBe(false);
  });

  it('sin secreto configurado rechaza en producción y permite en desarrollo', () => {
    expect(verifyOpenwaSignature(body, sign(body, ''), '', 'production')).toBe(false);
    expect(verifyOpenwaSignature(body, '', '', 'development')).toBe(true);
  });

  it('mapea todos los estados del contrato real de OpenWA', () => {
    expect(mapRemoteStatus('ready')).toBe('connected');
    expect(mapRemoteStatus('qr_ready')).toBe('awaiting_qr');
    expect(mapRemoteStatus('initializing')).toBe('creating');
    expect(mapRemoteStatus('authenticating')).toBe('creating');
    expect(mapRemoteStatus('failed')).toBe('error');
    expect(mapRemoteStatus('action_required')).toBe('error');
    expect(mapRemoteStatus('disconnected')).toBe('disconnected');
    expect(mapRemoteStatus('suspended')).toBe('suspended');
  });
});

describe('métricas Prometheus (T-209)', () => {
  it('expone sesiones, outbox, tasa de error y cola BullMQ', () => {
    const out = formatPrometheusMetrics({
      sessionsByStatus: { connected: 2, disconnected: 1 },
      outboxByStatus: { pending: 3, sent: 10, dead: 2 },
      connectedTenants: 2,
      oldestPendingSeconds: 125,
      errorRatio: 2 / 12,
      queue: { waiting: 3, active: 1, delayed: 0, failed: 0, completed: 10, paused: 0 },
    });
    expect(out).toContain('# TYPE pedidos_wa_sessions_total gauge');
    expect(out).toContain('pedidos_wa_sessions_total{status="connected"} 2');
    expect(out).toContain('pedidos_wa_sessions_total{status="awaiting_qr"} 0');
    expect(out).toContain('pedidos_wa_outbox_total{status="pending"} 3');
    expect(out).toContain('pedidos_wa_outbox_total{status="dead"} 2');
    expect(out).toContain('pedidos_wa_tenants_connected 2');
    expect(out).toContain('pedidos_wa_outbox_oldest_pending_seconds 125');
    expect(out).toContain('pedidos_wa_outbox_error_ratio 0.1667');
    expect(out).toContain('pedidos_wa_queue_available 1');
    expect(out).toContain('pedidos_wa_queue_jobs{state="waiting"} 3');
  });

  it('reporta cola no disponible sin romper la salida', () => {
    const out = formatPrometheusMetrics({
      sessionsByStatus: {},
      outboxByStatus: {},
      connectedTenants: 0,
      oldestPendingSeconds: 0,
      errorRatio: 0,
      queue: null,
    });
    expect(out).toContain('pedidos_wa_queue_available 0');
    expect(out).toContain('pedidos_wa_queue_jobs{state="waiting"} 0');
  });
});
