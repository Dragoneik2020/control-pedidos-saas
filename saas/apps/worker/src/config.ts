import { z } from 'zod';

export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: z.string().min(1, 'REDIS_URL es obligatoria.'),
  WA_OUTBOX_QUEUE: z.string().default('wa-outbox'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(4),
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
