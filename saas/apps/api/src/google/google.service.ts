import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { google } from 'googleapis';
import {
  createGoogleClients,
  decryptToken,
  encryptToken,
  TenantSheetsClient,
} from '@pedidos/google-drive';
import type { GoogleConnection, Membership } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { assertTenantWritable } from '../tenants/tenant-status';

/** Scopes mínimos: crear/leer la hoja propia del negocio. */
const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
];
const STATE_TTL_SECONDS = 600;

export interface DriveStatus {
  connected: boolean;
  googleEmail: string | null;
  status: string;
  sheet: {
    spreadsheetId: string;
    schemaVersion: number;
    status: string;
    lastSyncedAt: Date | null;
  } | null;
}

@Injectable()
export class GoogleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** URL de consentimiento de Google para conectar Drive (offline, con state en Redis). */
  async buildConnectUrl(userId: string, tenantId: string): Promise<string> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const state = randomBytes(32).toString('hex');
    await this.redis.client.set(
      `oauth:drive:${state}`,
      JSON.stringify({ tenantId, userId }),
      'EX',
      STATE_TTL_SECONDS,
    );
    const client = this.oauthClient();
    return client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: true,
      scope: DRIVE_SCOPES,
      state,
    });
  }

  /** Canjea el código OAuth y guarda el refresh token cifrado. Devuelve el slug para volver al panel. */
  async handleCallback(state: string, code: string): Promise<{ tenantSlug: string }> {
    const key = `oauth:drive:${state}`;
    const raw = await this.redis.client.get(key);
    await this.redis.client.del(key);
    if (!raw) throw new BadRequestException('La solicitud expiró. Inténtalo de nuevo desde el panel.');
    const { tenantId, userId } = JSON.parse(raw) as { tenantId: string; userId: string };
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);

    const client = this.oauthClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token) {
      throw new BadRequestException('Google no entregó acceso permanente. Vuelve a conectar desde el panel.');
    }
    const email = readIdTokenEmail(tokens.id_token ?? '');
    const config = getConfig();
    const encrypted = encryptToken(tokens.refresh_token, config.GOOGLE_TOKEN_ENCRYPTION_KEY);
    const scopes = tokens.scope ? tokens.scope.split(' ') : DRIVE_SCOPES;

    await this.prisma.googleConnection.upsert({
      where: { tenantId },
      create: {
        tenantId,
        ownerUserId: userId,
        googleEmail: email,
        refreshTokenEncrypted: encrypted,
        scopes,
        status: 'connected',
      },
      update: {
        ownerUserId: userId,
        googleEmail: email,
        refreshTokenEncrypted: encrypted,
        scopes,
        status: 'connected',
        lastError: null,
        revokedAt: null,
        connectedAt: new Date(),
      },
    });

    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    return { tenantSlug: tenant?.slug ?? '' };
  }

  /** Estado de Drive y de la hoja del negocio (nunca devuelve tokens). */
  async status(userId: string, tenantId: string): Promise<DriveStatus> {
    await this.requireMembership(userId, tenantId);
    const [connection, sheet] = await Promise.all([
      this.prisma.googleConnection.findUnique({ where: { tenantId } }),
      this.prisma.tenantSheet.findFirst({ where: { tenantId }, orderBy: { installedAt: 'desc' } }),
    ]);
    const connected = Boolean(connection && connection.status === 'connected' && !connection.revokedAt);
    return {
      connected,
      googleEmail: connection?.googleEmail ?? null,
      status: connected ? 'connected' : (connection?.status ?? 'disconnected'),
      sheet: sheet
        ? {
            spreadsheetId: sheet.spreadsheetId,
            schemaVersion: sheet.schemaVersion,
            status: sheet.status,
            lastSyncedAt: sheet.lastSyncedAt,
          }
        : null,
    };
  }

  /** Crea la hoja de pedidos en el Drive del negocio y la vincula. */
  async createSheet(
    userId: string,
    tenantId: string,
  ): Promise<{ spreadsheetId: string; spreadsheetUrl: string | null; title: string }> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    const connection = await this.prisma.googleConnection.findUnique({ where: { tenantId } });
    if (!connection || connection.status !== 'connected' || connection.revokedAt) {
      throw new BadRequestException('Primero conecta tu cuenta de Google Drive.');
    }

    const auth = this.authorizedClient(connection);
    const { sheets } = createGoogleClients(auth);
    const sheetClient = new TenantSheetsClient(sheets);
    const result = await sheetClient.createSpreadsheet({
      title: `Pedidos - ${tenant.name}`,
      tenantId,
      timeZone: tenant.timezone,
    });

    await this.prisma.tenantSheet.create({
      data: {
        tenantId,
        spreadsheetId: result.spreadsheetId,
        spreadsheetTitle: result.title,
        schemaVersion: 2,
        status: 'ok',
        lastVerifiedAt: new Date(),
      },
    });

    return {
      spreadsheetId: result.spreadsheetId,
      spreadsheetUrl: result.spreadsheetUrl,
      title: result.title,
    };
  }

  /** Verifica la estructura de la hoja y actualiza su estado. */
  async verifySheet(
    userId: string,
    tenantId: string,
  ): Promise<{ ok: boolean; issues: Array<{ code: string; message: string }>; title: string }> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const { client, spreadsheetId } = await this.getSheetClient(tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    await this.saveSheetState(tenantId, spreadsheetId, state.issues);
    return { ok: state.issues.length === 0, issues: state.issues, title: state.title };
  }

  /** Repara encabezados/pestañas faltantes sin borrar datos y revalida. */
  async repairSheet(
    userId: string,
    tenantId: string,
  ): Promise<{ ok: boolean; issues: Array<{ code: string; message: string }> }> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const { client, spreadsheetId } = await this.getSheetClient(tenantId);
    await client.repairSchema(spreadsheetId, tenantId);
    const state = await client.readState(spreadsheetId, { tenantId });
    await this.saveSheetState(tenantId, spreadsheetId, state.issues);
    return { ok: state.issues.length === 0, issues: state.issues };
  }

  private async saveSheetState(
    tenantId: string,
    spreadsheetId: string,
    issues: Array<{ code: string; message: string }>,
  ): Promise<void> {
    const sheet = await this.prisma.tenantSheet.findFirst({
      where: { tenantId, spreadsheetId },
      orderBy: { installedAt: 'desc' },
    });
    if (!sheet) return;
    await this.prisma.tenantSheet.update({
      where: { id: sheet.id },
      data: {
        status: issues.length === 0 ? 'ok' : 'needs_repair',
        lastVerifiedAt: new Date(),
        lastError: issues[0]?.message ?? null,
      },
    });
  }

  /** Desconecta Drive: revoca el token en Google (mejor esfuerzo) y marca la conexión. */
  async disconnect(userId: string, tenantId: string): Promise<{ ok: true }> {
    await this.requireMembership(userId, tenantId, ['owner']);
    const connection = await this.prisma.googleConnection.findUnique({ where: { tenantId } });
    if (!connection || connection.revokedAt) return { ok: true };
    try {
      const client = this.authorizedClient(connection);
      await client.revokeCredentials();
    } catch {
      // Mejor esfuerzo: si Google no responde, igual desconectamos localmente.
    }
    await this.prisma.googleConnection.update({
      where: { tenantId },
      data: { status: 'revoked', revokedAt: new Date() },
    });
    return { ok: true };
  }

  /** Cliente de hoja autorizado del negocio (exige Drive conectado y hoja vinculada). */
  async getSheetClient(
    tenantId: string,
  ): Promise<{ client: TenantSheetsClient; spreadsheetId: string }> {
    const connection = await this.prisma.googleConnection.findUnique({ where: { tenantId } });
    if (!connection || connection.status !== 'connected' || connection.revokedAt) {
      throw new BadRequestException('Google Drive no está conectado.');
    }
    const sheet = await this.prisma.tenantSheet.findFirst({
      where: { tenantId },
      orderBy: { installedAt: 'desc' },
    });
    if (!sheet) throw new BadRequestException('El negocio no tiene hoja de pedidos.');
    const auth = this.authorizedClient(connection);
    const { sheets } = createGoogleClients(auth);
    return { client: new TenantSheetsClient(sheets), spreadsheetId: sheet.spreadsheetId };
  }

  /** Cliente OAuth autorizado con el refresh token cifrado del negocio. */
  private authorizedClient(connection: GoogleConnection) {
    const config = getConfig();
    const client = this.oauthClient();
    client.setCredentials({
      refresh_token: decryptToken(connection.refreshTokenEncrypted, config.GOOGLE_TOKEN_ENCRYPTION_KEY),
    });
    return client;
  }

  private oauthClient() {
    const config = getConfig();
    if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
      throw new ServiceUnavailableException('Google OAuth no está configurado en el servidor.');
    }
    return new google.auth.OAuth2(
      config.GOOGLE_CLIENT_ID,
      config.GOOGLE_CLIENT_SECRET,
      config.GOOGLE_REDIRECT_URI_DRIVE,
    );
  }

  /** Verifica que el usuario sea miembro activo (y opcionalmente de ciertos roles). */
  async requireMembership(userId: string, tenantId: string, roles?: string[], write = false): Promise<Membership> {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, tenantId, status: 'active' },
    });
    if (!membership) throw new NotFoundException('Negocio no encontrado.');
    if (roles && !roles.includes(membership.role)) {
      throw new ForbiddenException('Tu rol no permite esta acción.');
    }
    if (write) await assertTenantWritable(this.prisma, tenantId);
    return membership;
  }
}

function readIdTokenEmail(idToken: string): string | null {
  const [, payload] = idToken.split('.');
  if (!payload) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { email?: unknown };
    return typeof data.email === 'string' ? data.email : null;
  } catch {
    return null;
  }
}
