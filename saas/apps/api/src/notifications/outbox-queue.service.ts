import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { getConfig } from '../config';

export interface OutboxQueueCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
  paused: number;
}

/**
 * Cola BullMQ `wa-outbox`: la API encola aquí el id del mensaje y el worker
 * (apps/worker) se encarga de enviarlo a OpenWA. Si Redis falla, el mensaje
 * sigue guardado en `wa_outbox` y el barrido periódico del worker lo recoge.
 */
@Injectable()
export class OutboxQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(OutboxQueueService.name);
  private readonly connection: Redis;
  private readonly queue: Queue;

  constructor() {
    const config = getConfig();
    this.connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    this.connection.on('error', (err) => this.logger.warn(`Redis de la cola: ${err.message}`));
    this.queue = new Queue(config.WA_OUTBOX_QUEUE, { connection: this.connection });
    this.queue.on('error', (err) => this.logger.warn(`Cola ${config.WA_OUTBOX_QUEUE}: ${err.message}`));
  }

  /**
   * Agrega un job para el mensaje `wa_outbox.id`. El id del job incluye la
   * hora de `nextAttemptAt` para deduplicar encolados simultáneos del mismo
   * intento sin bloquear los reintentos posteriores (que tienen nueva hora).
   */
  async enqueue(outboxId: string, nextAttemptAt?: Date | string): Promise<boolean> {
    const due = nextAttemptAt ? new Date(nextAttemptAt).getTime() : Date.now();
    const jobId = `${outboxId}-${Number.isFinite(due) ? due : Date.now()}`;
    try {
      await this.queue.add(
        'send',
        { outboxId },
        {
          jobId,
          attempts: 1,
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      );
      return true;
    } catch (err) {
      this.logger.warn(`No se pudo encolar ${outboxId}: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }

  /** Contadores de la cola BullMQ para métricas; null si Redis no responde. */
  async getJobCounts(): Promise<OutboxQueueCounts | null> {
    try {
      const counts = await this.queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed', 'paused');
      return {
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        delayed: counts.delayed ?? 0,
        failed: counts.failed ?? 0,
        completed: counts.completed ?? 0,
        paused: counts.paused ?? 0,
      };
    } catch (err) {
      this.logger.warn(`No se pudieron leer contadores de la cola: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close().catch(() => undefined);
    this.connection.disconnect();
  }
}
