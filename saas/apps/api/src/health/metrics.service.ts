import { Injectable } from '@nestjs/common';
import { OutboxQueueService, type OutboxQueueCounts } from '../notifications/outbox-queue.service';
import { PrismaService } from '../prisma/prisma.service';

const SESSION_STATUS_KEYS = ['connected', 'awaiting_qr', 'creating', 'disconnected', 'error', 'suspended'];
const OUTBOX_STATUS_KEYS = ['pending', 'processing', 'sent', 'dead', 'failed', 'cancelled'];
const QUEUE_STATES = ['waiting', 'active', 'delayed', 'failed', 'completed', 'paused'] as const;

export interface MetricsSnapshot {
  sessionsByStatus: Record<string, number>;
  outboxByStatus: Record<string, number>;
  connectedTenants: number;
  oldestPendingSeconds: number;
  errorRatio: number;
  queue: OutboxQueueCounts | null;
}

/** Escapa un valor de etiqueta Prometheus. */
function labelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/** Renderiza el snapshot en formato texto de Prometheus (testeable sin DB). */
export function formatPrometheusMetrics(stats: MetricsSnapshot): string {
  const lines: string[] = [];
  const metric = (name: string, help: string, type: 'gauge' | 'counter', samples: Array<{ labels?: Record<string, string>; value: number }>): void => {
    lines.push(`# HELP ${name} ${help}`);
    lines.push(`# TYPE ${name} ${type}`);
    for (const sample of samples) {
      const label = sample.labels
        ? `{${Object.entries(sample.labels)
            .map(([k, v]) => `${k}="${labelValue(v)}"`)
            .join(',')}}`
        : '';
      lines.push(`${name}${label} ${Number.isFinite(sample.value) ? sample.value : 0}`);
    }
  };

  const sessionKeys = [...new Set([...SESSION_STATUS_KEYS, ...Object.keys(stats.sessionsByStatus)])];
  metric(
    'pedidos_wa_sessions_total',
    'Sesiones de WhatsApp por estado.',
    'gauge',
    sessionKeys.map((status) => ({ labels: { status }, value: stats.sessionsByStatus[status] ?? 0 })),
  );

  const outboxKeys = [...new Set([...OUTBOX_STATUS_KEYS, ...Object.keys(stats.outboxByStatus)])];
  metric(
    'pedidos_wa_outbox_total',
    'Mensajes de WhatsApp (wa_outbox) por estado.',
    'gauge',
    outboxKeys.map((status) => ({ labels: { status }, value: stats.outboxByStatus[status] ?? 0 })),
  );

  metric('pedidos_wa_tenants_connected', 'Negocios con al menos una sesión de WhatsApp conectada.', 'gauge', [
    { value: stats.connectedTenants },
  ]);
  metric('pedidos_wa_outbox_oldest_pending_seconds', 'Antigüedad en segundos del mensaje pendiente más antiguo.', 'gauge', [
    { value: stats.oldestPendingSeconds },
  ]);
  metric('pedidos_wa_outbox_error_ratio', 'Proporción de mensajes descartados o fallidos sobre los procesados.', 'gauge', [
    { value: Number(stats.errorRatio.toFixed(4)) },
  ]);

  metric('pedidos_wa_queue_available', '1 si Redis/BullMQ respondió al leer la cola.', 'gauge', [
    { value: stats.queue ? 1 : 0 },
  ]);
  metric(
    'pedidos_wa_queue_jobs',
    'Jobs en la cola BullMQ wa-outbox por estado.',
    'gauge',
    QUEUE_STATES.map((state) => ({ labels: { state }, value: stats.queue ? stats.queue[state] : 0 })),
  );

  return `${lines.join('\n')}\n`;
}

@Injectable()
export class MetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: OutboxQueueService,
  ) {}

  /** Consulta el estado actual de cola, sesiones y mensajes. */
  async snapshot(now = new Date()): Promise<MetricsSnapshot> {
    const [sessionGroups, outboxGroups, connectedTenants, oldestPending, queue] = await Promise.all([
      this.prisma.waSession.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.waOutbox.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.waSession.findMany({
        where: { status: 'connected' },
        distinct: ['tenantId'],
        select: { tenantId: true },
      }),
      this.prisma.waOutbox.findFirst({
        where: { status: 'pending' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.queue.getJobCounts(),
    ]);

    const sessionsByStatus: Record<string, number> = {};
    for (const row of sessionGroups) sessionsByStatus[row.status] = row._count._all;
    const outboxByStatus: Record<string, number> = {};
    for (const row of outboxGroups) outboxByStatus[row.status] = row._count._all;

    const failedCount = (outboxByStatus.dead ?? 0) + (outboxByStatus.failed ?? 0);
    const sentCount = outboxByStatus.sent ?? 0;
    const processed = failedCount + sentCount;
    const oldestPendingSeconds = oldestPending
      ? Math.max(0, Math.round((now.getTime() - oldestPending.createdAt.getTime()) / 1000))
      : 0;

    return {
      sessionsByStatus,
      outboxByStatus,
      connectedTenants: connectedTenants.length,
      oldestPendingSeconds,
      errorRatio: processed > 0 ? failedCount / processed : 0,
      queue,
    };
  }

  async render(): Promise<string> {
    return formatPrometheusMetrics(await this.snapshot());
  }
}
