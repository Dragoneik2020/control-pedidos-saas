import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { AuthSession, User } from '@prisma/client';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';

export interface SessionWithUser {
  session: AuthSession;
  user: User;
}

/** Duración de la sesión propia (cookie HttpOnly). */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  /** El login con Google solo funciona si hay Client ID y Client Secret. */
  get isGoogleLoginEnabled(): boolean {
    const config = getConfig();
    return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
  }

  /** URL de consentimiento de Google (OIDC, scopes básicos). */
  buildAuthorizationUrl(state: string): string {
    const config = getConfig();
    const params = new URLSearchParams({
      client_id: config.GOOGLE_CLIENT_ID,
      redirect_uri: config.GOOGLE_REDIRECT_URI_LOGIN,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
      access_type: 'online',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /** Canjea el código de Google por el perfil del usuario. */
  async exchangeCode(code: string): Promise<GoogleProfile> {
    const config = getConfig();
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.GOOGLE_CLIENT_ID,
        client_secret: config.GOOGLE_CLIENT_SECRET,
        redirect_uri: config.GOOGLE_REDIRECT_URI_LOGIN,
        grant_type: 'authorization_code',
      }),
    });
    if (!response.ok) {
      throw new Error(`Google error en token (HTTP ${response.status})`);
    }
    const tokens = (await response.json()) as { id_token?: string; error?: string };
    // Si Google devolvió error en lugar de tokens (ej. prompt=none sin sesión activa)
    if (tokens.error) {
      throw new Error(`Google OAuth error: ${tokens.error}`);
    }
    if (!tokens.id_token) throw new Error('Google no devolvió id_token.');
    // El id_token viene directo del endpoint de Google por TLS; se lee su payload
    // sin reverificar firma (práctica indicada por Google para este flujo).
    const payload = decodeJwtPayload(tokens.id_token);
    const sub = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    if (!sub || !email) throw new Error('El id_token de Google no trae sub/email.');
    return {
      sub,
      email,
      name: typeof payload.name === 'string' ? payload.name : undefined,
      picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    };
  }

  /** Crea o actualiza el usuario de la plataforma a partir del perfil de Google. */
  async upsertUser(profile: GoogleProfile): Promise<User> {
    const now = new Date();
    return this.prisma.user.upsert({
      where: { googleSub: profile.sub },
      update: {
        email: profile.email,
        name: profile.name ?? null,
        avatarUrl: profile.picture ?? null,
        lastLoginAt: now,
      },
      create: {
        email: profile.email,
        googleSub: profile.sub,
        name: profile.name ?? null,
        avatarUrl: profile.picture ?? null,
        lastLoginAt: now,
      },
    });
  }

  /** Crea una sesión propia y devuelve el token en claro (solo se guarda su hash). */
  async createSession(
    userId: string,
    ip?: string,
    userAgent?: string,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.prisma.authSession.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt,
        ip: ip ?? null,
        userAgent: userAgent?.slice(0, 500) ?? null,
      },
    });
    return { token, expiresAt };
  }

  /** Devuelve sesión y usuario si el token es válido y no expiró. */
  async findSession(token: string): Promise<SessionWithUser | null> {
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;
    const { user, ...rest } = session;
    return { session: rest, user };
  }

  /** Devuelve el usuario dueño de la sesión si el token es válido y no expiró. */
  async findSessionUser(token: string): Promise<User | null> {
    const found = await this.findSession(token);
    return found?.user ?? null;
  }

  /** Revoca la sesión (logout). */
  async revokeSession(token: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const [, payload] = jwt.split('.');
  if (!payload) throw new Error('id_token con formato inválido.');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
}
