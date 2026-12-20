import { describe, expect, it } from 'vitest';
import { loadWorkerConfig, workerEnvSchema } from '../src/config';

describe('configuración del worker', () => {
  it('aplica valores por defecto y valida REDIS_URL', () => {
    const cfg = loadWorkerConfig({ REDIS_URL: 'redis://localhost:6379' } as NodeJS.ProcessEnv);
    expect(cfg.WA_OUTBOX_QUEUE).toBe('wa-outbox');
    expect(cfg.WORKER_CONCURRENCY).toBe(4);
    const bad = workerEnvSchema.safeParse({} as NodeJS.ProcessEnv);
    expect(bad.success).toBe(false);
  });
});
