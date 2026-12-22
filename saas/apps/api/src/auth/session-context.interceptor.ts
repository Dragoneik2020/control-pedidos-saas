import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { AuthService } from './auth.service';
import { sessionContext, type SessionContext } from './session-context';

/**
 * Resuelve la sesión de la cookie al inicio de cada petición y la publica en
 * AsyncLocalStorage para que los servicios conozcan la impersonación activa.
 */
@Injectable()
export class SessionContextInterceptor implements NestInterceptor {
  constructor(private readonly auth: AuthService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<Request>();
    const token = (req.cookies as Record<string, string | undefined> | undefined)?.['saas_session'] ?? null;
    const session = token ? await this.auth.findSession(token) : null;
    const store: SessionContext = {
      token,
      userId: session?.user.id ?? null,
      impersonatedTenantId: session?.session.impersonatedTenantId ?? null,
      platformActorId: session?.session.platformActorId ?? null,
    };

    return new Observable((subscriber) => {
      const subscription = sessionContext.run(store, () => next.handle().subscribe(subscriber));
      return () => subscription.unsubscribe();
    });
  }
}
