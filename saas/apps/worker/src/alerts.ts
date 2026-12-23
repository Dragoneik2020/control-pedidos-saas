import type { PrismaClient } from '@prisma/client';

export interface AlertStats {
  /** Sesiones en disconnected/error con más de 5 minutos sin actualizarse. */
  disconnectedSessions: number;
  /** Mensajes en estado pending. */
  pendingCount: number;
  /** Antigüedad del pendiente más antiguo (segundos), null si no hay. */
  oldestPendingSeconds: number | null;
  /** Mensajes descartados/fallidos creados en la última hora. */
  deadLastHour: number;
  /** Mensajes enviados en la última hora. */
  sentLastHour: number;
}

export const ALERT_THRESHOLDS = {
  disconnectedMinutes: 5,
  oldestPendingMinutes: 15,
  pendingCount: 100,
  deadLastHour: 3,
  deadRate: 0.3,
};

/** Evalúa alertas básicas de WhatsApp (T-209). Devuelve mensajes legibles. */
export function evaluateAlerts(stats: AlertStats): string[] {
  const alerts: string[] = [];
  if (stats.disconnectedSessions > 0) {
    alerts.push(
      `Sesión(es) de WhatsApp desconectadas o con error hace más de ${ALERT_THRESHOLDS.disconnectedMinutes} min: ${stats.disconnectedSessions}.`,
    );
  }
  if (stats.oldestPendingSeconds !== null && stats.oldestPendingSeconds > ALERT_THRESHOLDS.oldestPendingMinutes * 60) {
    const minutes = Math.round(stats.oldestPendingSeconds / 60);
    alerts.push(`Cola de WhatsApp pendiente hace ${minutes} min (${stats.pendingCount} mensaje(s)).`);
  }
  if (stats.pendingCount > ALERT_THRESHOLDS.pendingCount) {
    alerts.push(`Cola de WhatsApp pendiente creciente: ${stats.pendingCount} mensajes.`);
  }
  const processed = stats.sentLastHour + stats.deadLastHour;
  const rate = processed > 0 ? stats.deadLastHour / processed : 0;
  if (stats.deadLastHour >= ALERT_THRESHOLDS.deadLastHour && rate >= ALERT_THRESHOLDS.deadRate) {
    alerts.push(
      `Tasa alta de mensajes de WhatsApp descartados: ${stats.deadLastHour} en la última hora (${stats.sentLastHour} enviados).`,
    );
  }
  return alerts;
}

/** Recoge las métricas de alerta desde Postgres. */
export async function collectAlertStats(prisma: PrismaClient, now = new Date()): Promise<AlertStats> {
  const fiveMinutesAgo = new Date(now.getTime() - ALERT_THRESHOLDS.disconnectedMinutes * 60_000);
  const oneHourAgo = new Date(now.getTime() - 60 * 60_000);
  const [disconnectedSessions, pendingCount, oldestPending, deadLastHour, sentLastHour] = await Promise.all([
    prisma.waSession.count({
      where: { status: { in: ['disconnected', 'error'] }, updatedAt: { lt: fiveMinutesAgo } },
    }),
    prisma.waOutbox.count({ where: { status: 'pending' } }),
    prisma.waOutbox.findFirst({
      where: { status: 'pending' },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    prisma.waOutbox.count({
      where: { status: { in: ['dead', 'failed'] }, createdAt: { gte: oneHourAgo } },
    }),
    prisma.waOutbox.count({ where: { status: 'sent', sentAt: { gte: oneHourAgo } } }),
  ]);
  return {
    disconnectedSessions,
    pendingCount,
    oldestPendingSeconds: oldestPending
      ? Math.max(0, Math.round((now.getTime() - oldestPending.createdAt.getTime()) / 1000))
      : null,
    deadLastHour,
    sentLastHour,
  };
}
