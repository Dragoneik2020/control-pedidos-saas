import { z } from 'zod';

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: z.string().min(1, 'REDIS_URL es obligatoria.'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatoria.'),
  WA_OUTBOX_QUEUE: z.string().default('wa-outbox'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(4),
  OPENWA_BASE_URL: z.string().default(''),
  OPENWA_API_KEY: z.string().default(''),
  OPENWA_CHAT_ID_FORMAT: z.string().default('{phone}@c.us'),
  /** Espacio mínimo entre envíos a una misma sesión (rate limit por sesión). */
  WA_SEND_INTERVAL_MS: z.coerce.number().int().min(0).max(60000).default(1200),
  /** Cada cuánto se recuperan jobs colgados y se barrén pendientes vencidos. */
  WA_RECOVERY_INTERVAL_MS: z.coerce.number().int().min(5000).max(600000).default(60000),
  /** Tiempo tras el cual un mensaje en `processing` se considera colgado. */
  WA_LOCK_TIMEOUT_MS: z.coerce.number().int().min(30000).max(3600000).default(300000),
});

export type WorkerConfig = z.infer<typeof workerEnvSchema>;

function loadLocalEnv(): void {
  if (process.env.NODE_ENV === 'production') return;
  try {
    process.loadEnvFile?.('../../.env');
  } catch {
    // Sin .env local: se usan las variables del entorno.
  }
}

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = workerEnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; ');
    throw new Error(`Configuración del worker inválida: ${details}`);
  }
  return parsed.data;
}

export function getWorkerConfig(): WorkerConfig {
  loadLocalEnv();
  return loadWorkerConfig(process.env);
}
