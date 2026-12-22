import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedRequest } from '../auth/auth.guard';

export interface PlatformRequest extends AuthenticatedRequest {
  platformRole: string;
}

/** Exige sesión válida y rol de plataforma (admin/support). */
@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PlatformRequest>();
    const token = (req.cookies as Record<string, string | undefined> | undefined)?.['saas_session'];
    const user = token ? await this.auth.findSessionUser(token) : null;
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar.');
    const platformUser = await this.prisma.platformUser.findUnique({ where: { userId: user.id } });
    if (!platformUser) throw new ForbiddenException('No tienes acceso al panel de plataforma.');
    req.user = user;
    req.platformRole = platformUser.role;
    return true;
  }
}
