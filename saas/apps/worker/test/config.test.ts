import { describe, expect, it } from 'vitest';
import { loadWorkerConfig, workerEnvSchema } from '../src/config';

const baseEnv = {
  REDIS_URL: 'redis://localhost:6379',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
};

describe('configuración del worker', () => {
  it('aplica valores por defecto y valida REDIS_URL/DATABASE_URL', () => {
    const cfg = loadWorkerConfig(baseEnv as NodeJS.ProcessEnv);
    expect(cfg.WA_OUTBOX_QUEUE).toBe('wa-outbox');
    expect(cfg.WORKER_CONCURRENCY).toBe(4);
    expect(cfg.WA_SEND_INTERVAL_MS).toBe(1200);
    expect(cfg.WA_RECOVERY_INTERVAL_MS).toBe(60000);
    const bad = workerEnvSchema.safeParse({} as NodeJS.ProcessEnv);
    expect(bad.success).toBe(false);
    expect(workerEnvSchema.safeParse({ REDIS_URL: 'redis://x' } as NodeJS.ProcessEnv).success).toBe(false);
  });
});
