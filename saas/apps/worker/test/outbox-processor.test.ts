import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { WhatsAppError, type WhatsAppProvider } from '@pedidos/whatsapp';
import { OutboxProcessor } from '../src/outbox-processor';
import { evaluateAlerts, type AlertStats } from '../src/alerts';

const NOW = new Date('2026-12-22T12:00:00.000Z');

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'outbox-1',
    tenantId: 'tenant-1',
    waSessionId: 'session-1',
    orderId: 'PED-001',
    event: 'nuevo',
    toPhoneE164: '+56912345678',
    body: 'Hola María, tu pedido PED-001 está listo.',
    idempotencyKey: 'k-1',
    status: 'processing',
    attempts: 0,
    maxAttempts: 3,
    nextAttemptAt: NOW,
    lastError: null,
    providerMessageId: null,
    createdAt: NOW,
    sentAt: null,
    lockedAt: NOW,
    ...overrides,
  };
}

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 'session-1',
    tenantId: 'tenant-1',
    provider: 'openwa',
    providerSessionName: 't_tenant_x',
    status: 'connected',
    phoneE164: '56900000000',
    connectedAt: NOW,
    ...overrides,
  };
}

function makeTenant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tenant-1',
    status: 'active',
    timezone: 'America/Santiago',
    plan: { name: 'Básico', maxWaMessagesMonth: 100 },
    ...overrides,
  };
}

function makeHarness(options: {
  row?: ReturnType<typeof makeRow>;
  session?: ReturnType<typeof makeSession>;
  tenant?: ReturnType<typeof makeTenant>;
  remoteStatus?: string;
  counter?: number;
  setResult?: string | null;
  sendError?: Error;
  claimCount?: number;
}) {
  const row = options.row ?? makeRow();
  const session = options.session ?? makeSession();
  const tenant = options.tenant ?? makeTenant();

  const outboxUpdate = vi.fn().mockResolvedValue({});
  const outboxUpdateMany = vi.fn().mockResolvedValue({ count: options.claimCount ?? 1 });
  const sessionUpdate = vi.fn().mockResolvedValue({});
  const counterUpsert = vi.fn().mockResolvedValue({});
  const prisma = {
    waOutbox: {
      updateMany: outboxUpdateMany,
      findUnique: vi.fn().mockResolvedValue(row),
      update: outboxUpdate,
    },
    waSession: {
      findUnique: vi.fn().mockResolvedValue(session),
      findFirst: vi.fn().mockResolvedValue(session),
      update: sessionUpdate,
    },
    tenant: { findUnique: vi.fn().mockResolvedValue(tenant) },
    usageCounter: {
      findUnique: vi.fn().mockResolvedValue({ waMessagesSent: options.counter ?? 0 }),
      upsert: counterUpsert,
    },
  } as unknown as PrismaClient;

  const provider = {
    listSessions: vi.fn().mockResolvedValue([
      {
        id: 'remote-1',
        name: 't_tenant_x',
        status: options.remoteStatus ?? 'connected',
        phoneE164: '56900000000',
      },
    ]),
    sendText: options.sendError
      ? vi.fn().mockRejectedValue(options.sendError)
      : vi.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
  } as unknown as WhatsAppProvider & { sendText: ReturnType<typeof vi.fn>; listSessions: ReturnType<typeof vi.fn> };

  const redis = { set: vi.fn().mockResolvedValue(options.setResult === undefined ? 'OK' : options.setResult) };
  const processor = new OutboxProcessor({
    prisma,
    provider,
    redis,
    config: { sendIntervalMs: 1200, lockTimeoutMs: 300_000 },
    now: () => NOW,
    jitterMs: () => 0,
    logger: () => undefined,
  });

  return {
    processor,
    provider,
    redis,
    outboxUpdate,
    outboxUpdateMany,
    sessionUpdate,
    counterUpsert,
  };
}

describe('OutboxProcessor (worker wa-outbox)', () => {
  it('envía el mensaje cuando la sesión está lista y registra envío + uso', async () => {
    const h = makeHarness({});
    const result = await h.processor.process('outbox-1');

    expect(result).toEqual({ ok: true, status: 'sent', providerMessageId: 'msg-1' });
    expect(h.provider.sendText).toHaveBeenCalledWith(
      'remote-1',
      '+56912345678',
      'Hola María, tu pedido PED-001 está listo.',
    );
    expect(h.redis.set).toHaveBeenCalledWith('wa:outbox:rate:session-1', '1', 'PX', 1200, 'NX');
    expect(h.outboxUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'outbox-1' },
        data: expect.objectContaining({ status: 'sent', providerMessageId: 'msg-1', attempts: { increment: 1 } }),
      }),
    );
    expect(h.counterUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { waMessagesSent: { increment: 1 } } }),
    );
  });

  it('no gasta intentos y reprograma si la sesión no está conectada', async () => {
    const h = makeHarness({ remoteStatus: 'disconnected' });
    const result = await h.processor.process('outbox-1');

    expect(result.ok).toBe(false);
    expect((result as { status: string }).status).toBe('rescheduled');
    expect(h.provider.sendText).not.toHaveBeenCalled();
    const data = (h.outboxUpdate.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data.status).toBe('pending');
    expect(data.attempts).toBeUndefined();
    expect((data.nextAttemptAt as Date).getTime()).toBeGreaterThan(NOW.getTime());
  });

  it('respeta el rate limit por sesión sin consumir intentos', async () => {
    const h = makeHarness({ setResult: null });
    const result = await h.processor.process('outbox-1');

    expect((result as { status: string }).status).toBe('rescheduled');
    expect(h.provider.sendText).not.toHaveBeenCalled();
  });

  it('marca dead al agotar maxAttempts tras un error de envío', async () => {
    const h = makeHarness({
      row: makeRow({ attempts: 2, maxAttempts: 3 }),
      sendError: new WhatsAppError('WHATSAPP_UNAVAILABLE', 'OpenWA respondió 500'),
    });
    const result = await h.processor.process('outbox-1');

    expect((result as { status: string }).status).toBe('dead');
    const data = (h.outboxUpdate.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data.status).toBe('dead');
    expect(data.attempts).toBe(3);
    expect(String(data.lastError)).toContain('OpenWA respondió 500');
  });

  it('descarta de inmediato si se alcanzó la cuota mensual del plan', async () => {
    const h = makeHarness({ counter: 100 });
    const result = await h.processor.process('outbox-1');

    expect((result as { status: string }).status).toBe('dead');
    expect(h.provider.sendText).not.toHaveBeenCalled();
    const data = (h.outboxUpdate.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data.status).toBe('dead');
    expect(String(data.lastError)).toContain('límite de 100 mensajes');
  });

  it('cancela mensajes de negocios suspendidos y no reclama dos veces', async () => {
    const h = makeHarness({ tenant: makeTenant({ status: 'suspended' }) });
    const result = await h.processor.process('outbox-1');
    expect((result as { status: string }).status).toBe('cancelled');
    expect(h.provider.listSessions).not.toHaveBeenCalled();

    const skipped = makeHarness({ claimCount: 0 });
    const res2 = await skipped.processor.process('outbox-1');
    expect(res2).toEqual({ ok: false, status: 'skipped', reason: 'No está pendiente.' });
  });

  it('recupera mensajes colgados en processing', async () => {
    const outboxUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const processor = new OutboxProcessor({
      prisma: { waOutbox: { updateMany: outboxUpdateMany } } as unknown as PrismaClient,
      provider: null,
      redis: { set: vi.fn() },
      config: { sendIntervalMs: 0, lockTimeoutMs: 300_000 },
      now: () => NOW,
    });
    const recovered = await processor.recoverStuck();
    expect(recovered).toBe(2);
    const args = outboxUpdateMany.mock.calls[0]?.[0] as { where: { lockedAt: { lt: Date } }; data: { status: string } };
    expect(args.where.lockedAt.lt.getTime()).toBe(NOW.getTime() - 300_000);
    expect(args.data.status).toBe('pending');
  });
});

describe('alertas básicas del worker', () => {
  const base: AlertStats = {
    disconnectedSessions: 0,
    pendingCount: 0,
    oldestPendingSeconds: null,
    deadLastHour: 0,
    sentLastHour: 10,
  };

  it('no alerta cuando la cola y las sesiones están sanas', () => {
    expect(evaluateAlerts(base)).toEqual([]);
  });

  it('alerta sesiones desconectadas, cola vieja/creciente y tasa alta de descartados', () => {
    const alerts = evaluateAlerts({
      disconnectedSessions: 1,
      pendingCount: 120,
      oldestPendingSeconds: 1200,
      deadLastHour: 4,
      sentLastHour: 2,
    });
    expect(alerts).toHaveLength(4);
    expect(alerts.join(' ')).toContain('desconectadas');
    expect(alerts.join(' ')).toContain('pendiente hace 20 min');
    expect(alerts.join(' ')).toContain('creciente: 120');
    expect(alerts.join(' ')).toContain('Tasa alta');
  });
});
