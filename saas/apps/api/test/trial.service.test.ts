import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailService } from '../src/email/email.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { TrialService } from '../src/trials/trial.service';
import { resetConfigCache } from '../src/config';

const baseEnv = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_SECRET: 'a'.repeat(32),
  CSRF_SECRET: 'b'.repeat(32),
  GOOGLE_TOKEN_ENCRYPTION_KEY: 'c'.repeat(44),
};

function tenant(overrides: Record<string, unknown>) {
  return {
    id: 't1',
    slug: 'panaderia',
    name: 'Panadería',
    timezone: 'America/Santiago',
    trialEndsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    memberships: [{ user: { email: 'duena@negocio.cl' } }],
    ...overrides,
  };
}

describe('TrialService', () => {
  beforeEach(() => {
    process.env = { ...process.env, ...baseEnv } as NodeJS.ProcessEnv;
    resetConfigCache();
  });

  it('avisa por correo el trial por vencer y pasa a past_due los vencidos', async () => {
    const expiring = tenant({ id: 't1' });
    const expired = tenant({
      id: 't2',
      slug: 'kiosco',
      name: 'Kiosco',
      trialEndsAt: new Date(Date.now() - 60 * 1000),
    });

    const auditCreate = vi.fn().mockResolvedValue({});
    const tenantUpdate = vi.fn().mockResolvedValue({});
    const prisma = {
      tenant: {
        findMany: vi.fn().mockResolvedValueOnce([expiring]).mockResolvedValueOnce([expired]),
        update: tenantUpdate,
      },
      auditLog: { findFirst: vi.fn().mockResolvedValue(null), create: auditCreate },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({ tenant: { update: tenantUpdate }, auditLog: { create: auditCreate } }),
      ),
    } as unknown as PrismaService;

    const send = vi.fn().mockResolvedValue({ ok: true, simulated: true });
    const email = { send } as unknown as EmailService;

    const service = new TrialService(prisma, email);
    const result = await service.run('admin-1');

    expect(result).toEqual({ reminded: 1, expired: 1, errors: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(tenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 't2' }, data: { status: 'past_due' } }),
    );
    const actions = auditCreate.mock.calls.map((c) => (c[0] as { data: { action: string } }).data.action);
    expect(actions).toContain('trial.reminder_sent');
    expect(actions).toContain('tenant.trial_expired');
    expect(actions).toContain('trial.run');
  });

  it('no repite el aviso si ya se envió en las últimas 24 h', async () => {
    const prisma = {
      tenant: {
        findMany: vi.fn().mockResolvedValueOnce([tenant({})]).mockResolvedValueOnce([]),
        update: vi.fn(),
      },
      auditLog: { findFirst: vi.fn().mockResolvedValue({ id: 1n }), create: vi.fn() },
      $transaction: vi.fn(),
    } as unknown as PrismaService;
    const send = vi.fn().mockResolvedValue({ ok: true, simulated: true });
    const service = new TrialService(prisma, { send } as unknown as EmailService);

    const result = await service.run();

    expect(result).toEqual({ reminded: 0, expired: 0, errors: 0 });
    expect(send).not.toHaveBeenCalled();
  });
});
