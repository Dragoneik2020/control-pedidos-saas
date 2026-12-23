import { Controller, Get, Headers, NotFoundException, Res, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { getConfig } from '../config';
import { MetricsService } from './metrics.service';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Métricas Prometheus en `/metrics` (T-209). Sin `METRICS_TOKEN` solo se
 * expone fuera de producción; con token exige `Authorization: Bearer <token>`.
 */
@Controller()
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get('metrics')
  async prometheus(@Headers('authorization') authorization: string | undefined, @Res() res: Response): Promise<void> {
    const config = getConfig();
    if (!config.METRICS_TOKEN) {
      if ((process.env.NODE_ENV ?? 'development') === 'production') {
        throw new NotFoundException();
      }
    } else {
      const provided = (authorization ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!provided || !safeEqual(provided, config.METRICS_TOKEN)) {
        throw new UnauthorizedException('Token de métricas inválido.');
      }
    }
    const body = await this.metrics.render();
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(body);
  }
}
