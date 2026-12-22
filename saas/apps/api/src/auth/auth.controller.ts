import { Controller, Get, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService, SESSION_TTL_MS } from './auth.service';

export const SESSION_COOKIE = 'saas_session';
const STATE_COOKIE = 'saas_oauth_state';
const STATE_PATH = '/api/v1/auth/google';

interface MeMembership {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: string;
  status: string;
}

interface MeMemberInvitation {
  id: string;
  tenantName: string;
  tenantSlug: string;
  role: string;
  expiresAt: Date;
}

interface MeResponse {
  user: { id: string; email: string; name: string | null; avatarUrl: string | null };
  platformRole: string | null;
  impersonation: { tenantId: string; tenantSlug: string; tenantName: string } | null;
  memberships: MeMembership[];
  pendingInvitations: MeMemberInvitation[];
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  /** Inicia el flujo OAuth: redirige a Google con un state anti-CSRF en cookie. */
  @Get('google')
  start(@Res() res: Response): void {
    const config = getConfig();
    if (!this.auth.isGoogleLoginEnabled) {
      res.redirect(`${config.APP_URL}/login?error=google_no_configurado`);
      return;
    }
    const state = randomBytes(24).toString('base64url');
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      maxAge: 10 * 60 * 1000,
      path: STATE_PATH,
    });
    res.redirect(this.auth.buildAuthorizationUrl(state));
  }

  /** Callback de Google: valida state, canjea el código, crea sesión y vuelve a la app. */
  @Get('google/callback')
  async callback(@Req() req: Request, @Res() res: Response): Promise<void> {
    const config = getConfig();
    const fail = (reason: string): void => {
      res.redirect(`${config.APP_URL}/login?error=${reason}`);
    };
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const expected = (req.cookies as Record<string, string | undefined> | undefined)?.[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { path: STATE_PATH });
    if (!code || !state || !expected || state !== expected) {
      fail('oauth_invalido');
      return;
    }
    try {
      const profile = await this.auth.exchangeCode(code);
      const user = await this.auth.upsertUser(profile);
      const { token } = await this.auth.createSession(user.id, req.ip, req.get('user-agent'));
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.NODE_ENV === 'production',
        maxAge: SESSION_TTL_MS,
        path: '/',
      });
      res.redirect(config.APP_URL);
    } catch {
      // No se registra el detalle para no filtrar tokens.
      fail('oauth_fallido');
    }
  }

  /** Usuario de la sesión actual con sus membresías activas. */
  @Get('me')
  async me(@Req() req: Request): Promise<MeResponse> {
    const token = readSessionToken(req);
    const found = token ? await this.auth.findSession(token) : null;
    if (!found) throw new UnauthorizedException('Sesión inválida o expirada.');
    const { user, session } = found;
    const [memberships, platformUser, pending, impersonatedTenant] = await Promise.all([
      this.prisma.membership.findMany({
        where: { userId: user.id, status: 'active' },
        include: { tenant: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.platformUser.findUnique({ where: { userId: user.id } }),
      this.prisma.invitation.findMany({
        where: { email: user.email.toLowerCase(), acceptedAt: null, expiresAt: { gt: new Date() } },
        include: { tenant: true },
        orderBy: { createdAt: 'desc' },
      }),
      session.impersonatedTenantId
        ? this.prisma.tenant.findUnique({
            where: { id: session.impersonatedTenantId },
            select: { id: true, slug: true, name: true },
          })
        : Promise.resolve(null),
    ]);
    return {
      user: { id: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl },
      platformRole: platformUser?.role ?? null,
      impersonation: impersonatedTenant
        ? {
            tenantId: impersonatedTenant.id,
            tenantSlug: impersonatedTenant.slug,
            tenantName: impersonatedTenant.name,
          }
        : null,
      memberships: memberships.map((m) => ({
        tenantId: m.tenantId,
        tenantSlug: m.tenant.slug,
        tenantName: m.tenant.name,
        role: m.role,
        status: m.status,
      })),
      pendingInvitations: pending.map((i) => ({
        id: i.id,
        tenantName: i.tenant.name,
        tenantSlug: i.tenant.slug,
        role: i.role,
        expiresAt: i.expiresAt,
      })),
    };
  }

  /** Cierra la sesión actual y vuelve al inicio. */
  @Post('logout')
  async logout(@Req() req: Request, @Res() res: Response): Promise<void> {
    const config = getConfig();
    const token = readSessionToken(req);
    if (token) await this.auth.revokeSession(token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.redirect(config.APP_URL);
  }
}

function readSessionToken(req: Request): string | undefined {
  return (req.cookies as Record<string, string | undefined> | undefined)?.[SESSION_COOKIE];
}
