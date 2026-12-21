import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { Request } from 'express';
import { AuthService } from './auth.service';

export interface AuthenticatedRequest extends Request {
  user: User;
}

/** Exige una sesión válida (cookie HttpOnly) y adjunta el usuario a la petición. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = (req.cookies as Record<string, string | undefined> | undefined)?.['saas_session'];
    const user = token ? await this.auth.findSessionUser(token) : null;
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar.');
    req.user = user;
    return true;
  }
}
