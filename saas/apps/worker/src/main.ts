import { Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import { getWorkerConfig } from './config';

interface WaOutboxJob {
  outboxId?: string;
}

/**
 * Worker de la cola `wa-outbox`. En la Fase 1 solo mantiene la cola viva;
 * el procesamiento real de envíos (OpenWA, reintentos, rate limit) llega en Fase 2.
 */
async function main(): Promise<void> {
  const config = getWorkerConfig();
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

  const worker = new Worker<WaOutboxJob>(
    config.WA_OUTBOX_QUEUE,
    async (job: Job<WaOutboxJob>) => {
      // Fase 2 (T-205): cargar wa_outbox, comprobar sesión, enviar vía WhatsAppProvider,
      // actualizar estado/attempts/backoff y usage_counters.
      console.log(`[worker] job ${job.id} recibido en ${config.WA_OUTBOX_QUEUE} (sin procesar en Fase 1)`);
      return { skipped: true, outboxId: job.data?.outboxId ?? null };
    },
    { connection, concurrency: config.WORKER_CONCURRENCY },
  );

  worker.on('ready', () => console.log(`[worker] escuchando la cola ${config.WA_OUTBOX_QUEUE}`));
  worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id ?? '?'} falló: ${err.message}`));
  worker.on('error', (err) => console.error(`[worker] error de cola: ${err.message}`));

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[worker] recibida señal ${signal}, cerrando…`);
    await worker.close();
    connection.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error('[worker] no se pudo iniciar:', err instanceof Error ? err.message : err);
  process.exit(1);
});
