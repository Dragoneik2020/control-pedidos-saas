import { Controller, Get, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { getConfig } from '../config';
import { AuthService, SESSION_TTL_MS } from './auth.service';

export const SESSION_COOKIE = 'saas_session';
const STATE_COOKIE = 'saas_oauth_state';
const STATE_PATH = '/api/v1/auth/google';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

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

  /** Usuario de la sesión actual. */
  @Get('me')
  async me(@Req() req: Request): Promise<{ user: { id: string; email: string; name: string | null } }> {
    const token = readSessionToken(req);
    const user = token ? await this.auth.findSessionUser(token) : null;
    if (!user) throw new UnauthorizedException('Sesión inválida o expirada.');
    return { user: { id: user.id, email: user.email, name: user.name } };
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
