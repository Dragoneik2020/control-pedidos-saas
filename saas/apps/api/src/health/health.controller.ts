import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** Liveness: el proceso de la API está vivo. */
  @Get('healthz')
  healthz(): { ok: true; service: string; ts: string } {
    return { ok: true, service: 'api', ts: new Date().toISOString() };
  }

  /** Readiness: Postgres y Redis responden. 503 si algo falla. */
  @Get('readyz')
  async readyz(@Res() res: Response): Promise<void> {
    const [postgres, redis] = await Promise.all([this.prisma.ping(), this.redis.ping()]);
    const ok = postgres && redis;
    const requestId = randomUUID();
    res.status(ok ? 200 : 503).json({
      ok,
      checks: { postgres, redis },
      ...(ok ? {} : { error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Una dependencia no está disponible.', requestId } }),
    });
  }
}
