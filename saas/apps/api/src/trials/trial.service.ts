import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { getConfig } from '../config';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';

export interface TrialRunResult {
  reminded: number;
  expired: number;
  errors: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Prueba gratuita con vencimiento y recordatorios por correo (T-306).
 * Corre al arrancar y cada TRIALS_INTERVAL_HOURS horas:
 * - avisa a los negocios cuyo trial vence dentro de TRIAL_REMINDER_DAYS días,
 * - pasa a `past_due` los trials vencidos (no bloquea escrituras; solo avisa).
 * Todo queda auditado y los avisos no se repiten antes de 24 h.
 */
@Injectable()
export class TrialService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TrialService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  onApplicationBootstrap(): void {
    const hours = getConfig().TRIALS_INTERVAL_HOURS;
    void this.safeRun('arranque');
    this.timer = setInterval(() => void this.safeRun('programado'), hours * 60 * 60 * 1000);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async safeRun(origen: string): Promise<void> {
    try {
      const result = await this.run();
      if (result.reminded || result.expired || result.errors) {
        this.logger.log(
          `Revisión de trials (${origen}): ${result.reminded} aviso(s), ${result.expired} vencido(s), ${result.errors} error(es).`,
        );
      }
    } catch (err) {
      this.logger.error(`Falló la revisión de trials (${origen}): ${err instanceof Error ? err.message : err}`);
    }
  }

  /** Ejecuta la revisión completa; devuelve cuántos avisos y vencimientos procesó. */
  async run(actorUserId?: string): Promise<TrialRunResult> {
    const now = new Date();
    const config = getConfig();
    const reminderLimit = new Date(now.getTime() + config.TRIAL_REMINDER_DAYS * DAY_MS);
    let errors = 0;

    const ownerInclude = {
      memberships: {
        where: { role: 'owner', status: 'active' },
        include: { user: { select: { email: true } } },
      },
    } as const;

    // 1) Recordatorios: trial por vencer y sin aviso en las últimas 24 h.
    const expiring = await this.prisma.tenant.findMany({
      where: { status: 'trial', trialEndsAt: { gt: now, lte: reminderLimit } },
      include: ownerInclude,
    });

    let reminded = 0;
    for (const tenant of expiring) {
      const recent = await this.prisma.auditLog.findFirst({
        where: {
          tenantId: tenant.id,
          action: 'trial.reminder_sent',
          createdAt: { gte: new Date(now.getTime() - DAY_MS) },
        },
        select: { id: true },
      });
      if (recent) continue;

      const to = tenant.memberships[0]?.user.email;
      if (!to || !tenant.trialEndsAt) continue;
      const daysLeft = Math.max(1, Math.ceil((tenant.trialEndsAt.getTime() - now.getTime()) / DAY_MS));
      const endsOn = new Intl.DateTimeFormat('es-CL', {
        dateStyle: 'long',
        timeZone: tenant.timezone,
      }).format(tenant.trialEndsAt);

      const result = await this.email.send({
        to,
        subject: `Tu prueba de "${tenant.name}" termina en ${daysLeft} día${daysLeft === 1 ? '' : 's'}`,
        text: [
          'Hola,',
          '',
          `La prueba gratuita de "${tenant.name}" en Control de Pedidos termina el ${endsOn}.`,
          '',
          'Para seguir registrando pedidos después de esa fecha, elige un plan en la configuración de tu negocio:',
          `${config.APP_URL}/${tenant.slug}/configuracion`,
          '',
          'Si ya tienes un plan activo, ignora este mensaje.',
          '',
          '— Control de Pedidos',
        ].join('\n'),
      });
      if (!result.ok) {
        errors++;
        continue;
      }

      await this.prisma.auditLog.create({
        data: {
          tenantId: tenant.id,
          actorType: 'system',
          action: 'trial.reminder_sent',
          entityType: 'tenant',
          entityId: tenant.id,
          metadata: { daysLeft, endsOn, simulated: result.simulated ?? false },
        },
      });
      reminded++;
    }

    // 2) Vencidos: pasan de trial a past_due (sin bloquear escrituras).
    const expiredRows = await this.prisma.tenant.findMany({
      where: { status: 'trial', trialEndsAt: { lte: now } },
      include: ownerInclude,
    });

    let expired = 0;
    for (const tenant of expiredRows) {
      await this.prisma.$transaction(async (tx) => {
        await tx.tenant.update({ where: { id: tenant.id }, data: { status: 'past_due' } });
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            actorType: 'system',
            action: 'tenant.trial_expired',
            entityType: 'tenant',
            entityId: tenant.id,
            metadata: { from: 'trial', to: 'past_due', trialEndsAt: tenant.trialEndsAt?.toISOString() ?? null },
          },
        });
      });

      const to = tenant.memberships[0]?.user.email;
      if (to) {
        const result = await this.email.send({
          to,
          subject: `La prueba de "${tenant.name}" terminó`,
          text: [
            'Hola,',
            '',
            `La prueba gratuita de "${tenant.name}" en Control de Pedidos terminó.`,
            'Puedes seguir entrando al panel, pero elige un plan para mantener tu servicio al día:',
            `${config.APP_URL}/${tenant.slug}/configuracion`,
            '',
            '— Control de Pedidos',
          ].join('\n'),
        });
        if (!result.ok) errors++;
      }
      expired++;
    }

    if (actorUserId) {
      await this.prisma.auditLog.create({
        data: {
          actorType: 'platform_user',
          actorUserId,
          action: 'trial.run',
          entityType: 'system',
          metadata: { reminded, expired, errors },
        },
      });
    }

    return { reminded, expired, errors };
  }
}
