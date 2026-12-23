import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { getConfig } from '../config';
import { RedisService } from '../redis/redis.service';

export interface RateLimitRule {
  name: string;
  limit: number;
  windowSeconds: number;
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Cache-Control': 'no-store',
};

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Compara el origen de una petición con el origen configurado de la app. */
export function originAllowed(origin: string | undefined, appUrl: string): boolean {
  if (!origin) return true; // Llamadas server-to-server o sin cabecera Origin
  try {
    return origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}

/** Elige la regla de límite según la ruta; null para rutas exentas. */
export function rateLimitBucket(pathname: string): RateLimitRule | null {
  if (
    pathname === '/api/v1/healthz' ||
    pathname === '/api/v1/readyz' ||
    pathname === '/api/v1/metrics'
  ) {
    return null;
  }
  if (pathname.startsWith('/api/v1/auth/') || pathname === '/api/v1/google/connect') {
    return { name: 'auth', limit: 20, windowSeconds: 60 };
  }
  if (pathname.startsWith('/api/v1/webhooks/')) {
    return { name: 'webhook', limit: 120, windowSeconds: 60 };
  }
  return { name: 'api', limit: 300, windowSeconds: 60 };
}

/** IP del cliente detrás de un único proxy inverso (Traefik / Cloudflare). */
export function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const first = typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : '';
  return first || req.ip || 'unknown';
}

/** Cabeceras, protección CSRF por origen y rate limit distribuido en Redis (T-405). */
@Injectable()
export class SecurityMiddleware implements NestMiddleware {
  private readonly logger = new Logger(SecurityMiddleware.name);

  constructor(private readonly redis: RedisService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    void this.handle(req, res, next);
  }

  private async handle(req: Request, res: Response, next: NextFunction): Promise<void> {
    const config = getConfig();
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(key, value);
    }
    if (config.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const pathname = (req.originalUrl || req.url || '').split('?')[0];
    const method = (req.method || 'GET').toUpperCase();

    // Los webhooks se autentican por firma y no usan cookie de sesión.
    if (MUTATING_METHODS.has(method) && !pathname.startsWith('/api/v1/webhooks/')) {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      const fetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'] : undefined;
      if (!originAllowed(origin, config.APP_URL) || fetchSite === 'cross-site') {
        res.status(403).json({
          statusCode: 403,
          error: 'Forbidden',
          message: 'Origen no permitido.',
        });
        return;
      }
    }

    const rule = rateLimitBucket(pathname);
    if (rule) {
      const key = 'rl:' + rule.name + ':' + clientIp(req);
      try {
        const count = await this.redis.client.incr(key);
        if (count === 1) await this.redis.client.expire(key, rule.windowSeconds);
        res.setHeader('X-RateLimit-Limit', String(rule.limit));
        res.setHeader('X-RateLimit-Remaining', String(Math.max(0, rule.limit - count)));
        if (count > rule.limit) {
          res.setHeader('Retry-After', String(rule.windowSeconds));
          res.status(429).json({
            statusCode: 429,
            error: 'Too Many Requests',
            message: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.',
          });
          return;
        }
      } catch (err) {
        // Fallo abierto: no tumbar la API si Redis no está disponible.
        this.logger.warn('Rate limit no disponible: ' + (err instanceof Error ? err.message : 'error'));
      }
    }

    next();
  }
}
