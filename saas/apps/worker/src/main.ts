import { PrismaClient } from '@prisma/client';
import { Queue, Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import { collectAlertStats, evaluateAlerts } from './alerts';
import { getWorkerConfig } from './config';
import { OutboxProcessor, buildProvider } from './outbox-processor';

interface WaOutboxJob {
  outboxId?: string;
}

/**
 * Worker de la cola `wa-outbox` (T-205): procesa los mensajes encolados por la
 * API, aplica reintentos con backoff, rate limit por sesión y cuota del plan.
 * Además barre periódicamente pendientes vencidos, recupera jobs colgados y
 * evalúa alertas básicas (T-209), para que una caída de OpenWA o del worker
 * no pierda mensajes.
 */
async function main(): Promise<void> {
  const config = getWorkerConfig();
  const prisma = new PrismaClient();
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const queue = new Queue(config.WA_OUTBOX_QUEUE, { connection });
  const provider = buildProvider(config);
  const processor = new OutboxProcessor({
    prisma,
    provider,
    redis: connection,
    config: {
      sendIntervalMs: config.WA_SEND_INTERVAL_MS,
      lockTimeoutMs: config.WA_LOCK_TIMEOUT_MS,
    },
  });

  const worker = new Worker<WaOutboxJob>(
    config.WA_OUTBOX_QUEUE,
    async (job: Job<WaOutboxJob>) => {
      const outboxId = job.data?.outboxId;
      if (!outboxId) return { skipped: true };
      return processor.process(outboxId);
    },
    { connection, concurrency: config.WORKER_CONCURRENCY },
  );

  worker.on('ready', () => console.log(`[worker] escuchando la cola ${config.WA_OUTBOX_QUEUE}`));
  worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id ?? '?'} falló: ${err.message}`));
  worker.on('error', (err) => console.error(`[worker] error de cola: ${err.message}`));
  connection.on('error', (err) => console.error(`[worker] error de Redis: ${err.message}`));

  let activeAlerts = new Set<string>();

  /** Reencola pendientes vencidos, recupera colgados y evalúa alertas. */
  const sweep = async (): Promise<void> => {
    try {
      const recovered = await processor.recoverStuck();
      const due = await prisma.waOutbox.findMany({
        where: { status: 'pending', nextAttemptAt: { lte: new Date() } },
        orderBy: { nextAttemptAt: 'asc' },
        take: 100,
        select: { id: true, nextAttemptAt: true },
      });
      for (const row of due) {
        const jobId = `${row.id}-${row.nextAttemptAt.getTime()}`;
        await queue.add(
          'send',
          { outboxId: row.id },
          { jobId, attempts: 1, removeOnComplete: 500, removeOnFail: 500 },
        );
      }
      if (recovered > 0 || due.length > 0) {
        console.log(`[worker] barrido: ${recovered} recuperado(s), ${due.length} pendiente(s) reencolado(s)`);
      }
    } catch (err) {
      console.error(`[worker] falló el barrido: ${err instanceof Error ? err.message : err}`);
    }

    try {
      const alerts = evaluateAlerts(await collectAlertStats(prisma));
      const nextAlerts = new Set(alerts);
      for (const alert of alerts) {
        if (!activeAlerts.has(alert)) console.warn(`[worker][ALERTA] ${alert}`);
      }
      for (const previous of activeAlerts) {
        if (!nextAlerts.has(previous)) console.log('[worker] alerta resuelta.');
      }
      activeAlerts = nextAlerts;
    } catch (err) {
      console.error(`[worker] no se pudieron evaluar alertas: ${err instanceof Error ? err.message : err}`);
    }
  };

  const timer = setInterval(() => void sweep(), config.WA_RECOVERY_INTERVAL_MS);
  void sweep();

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[worker] recibida señal ${signal}, cerrando…`);
    clearInterval(timer);
    await worker.close().catch(() => undefined);
    await queue.close().catch(() => undefined);
    connection.disconnect();
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error('[worker] no se pudo iniciar:', err instanceof Error ? err.message : err);
  process.exit(1);
});
