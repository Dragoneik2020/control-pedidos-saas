import {
  BadRequestException,
  ConflictException,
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
import { SHEET_TABS } from '@pedidos/shared';
import { Prisma } from '@prisma/client';
import type { GoogleConnection, Membership } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { resolveTenantAccess, type TenantAccess } from '../tenants/tenant-access';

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

export interface AttachSheetInput {
  spreadsheetId?: unknown;
  dryRun?: unknown;
  pagadosMap?: unknown;
}

export interface AttachSheetResult {
  ok: boolean;
  dryRun: boolean;
  spreadsheetId: string;
  title: string;
  migrated: boolean;
  backupId: string | null;
  backupUrl: string | null;
  plan?: {
    valid: boolean;
    counts: { ordersBefore: number; ordersAfter: number; historyBefore: number; historyAfter: number };
    paidImported: number;
    paidUnavailable: boolean;
    datesNormalized: number;
    warnings: string[];
  };
  errors?: string[];
  issues: Array<{ code: string; message: string }>;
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
    const { sheets, drive } = createGoogleClients(auth);
    const sheetClient = new TenantSheetsClient(sheets, drive);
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

  /**
   * Vincula una hoja existente del negocio (por ID o enlace) y la deja lista:
   * si es v1 la migra a v2 (con copia de respaldo previa) y si ya es v2 solo
   * la valida. Con `dryRun` no escribe nada y devuelve el plan.
   */
  async attachSheet(userId: string, tenantId: string, input: AttachSheetInput): Promise<AttachSheetResult> {
    await this.requireMembership(userId, tenantId, ['owner', 'admin'], true);
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');

    const spreadsheetId = parseSpreadsheetId(typeof input.spreadsheetId === 'string' ? input.spreadsheetId : '');
    if (!spreadsheetId) {
      throw new BadRequestException('Indica el enlace o ID de la hoja de Google Sheets.');
    }
    const connection = await this.prisma.googleConnection.findUnique({ where: { tenantId } });
    if (!connection || connection.status !== 'connected' || connection.revokedAt) {
      throw new BadRequestException('Primero conecta tu cuenta de Google Drive.');
    }

    const existing = await this.prisma.tenantSheet.findFirst({
      where: { tenantId },
      orderBy: { installedAt: 'desc' },
    });
    if (existing && existing.spreadsheetId !== spreadsheetId) {
      throw new ConflictException('Este negocio ya tiene una hoja vinculada. Elimínala antes de vincular otra.');
    }

    const auth = this.authorizedClient(connection);
    const { sheets, drive } = createGoogleClients(auth);
    const client = new TenantSheetsClient(sheets, drive);
    const info = await client.getInfo(spreadsheetId);
    const dryRun = input.dryRun === true;
    const pagadosMap = parsePagadosMap(input.pagadosMap);
    const isV2 = info.tabs.some((tab) => tab.title === SHEET_TABS.meta);

    if (isV2) {
      const state = await client.readState(spreadsheetId, { tenantId });
      if (!dryRun) {
        await this.saveAttachedSheet(tenantId, spreadsheetId, info.title, state.issues, userId, 'sheet.attached', {});
      }
      return {
        ok: state.issues.length === 0,
        dryRun,
        spreadsheetId,
        title: info.title,
        migrated: false,
        backupId: null,
        backupUrl: null,
        issues: state.issues,
      };
    }

    const result = await client.migrateV1ToV2({
      spreadsheetId,
      tenantId,
      timeZone: tenant.timezone,
      ...(pagadosMap ? { pagadosMap } : {}),
      dryRun,
    });
    const plan = {
      valid: result.plan.valid,
      counts: result.plan.counts,
      paidImported: result.plan.paidImported,
      paidUnavailable: result.plan.paidUnavailable,
      datesNormalized: result.plan.datesNormalized,
      warnings: result.plan.warnings,
    };
    if (dryRun || !result.ok) {
      return {
        ok: result.plan.valid && result.errors.length === 0,
        dryRun,
        spreadsheetId,
        title: info.title,
        migrated: false,
        backupId: result.backupId,
        backupUrl: result.backupUrl,
        plan,
        errors: result.errors,
        issues: [],
      };
    }

    const state = await client.readState(spreadsheetId, { tenantId });
    await this.saveAttachedSheet(tenantId, spreadsheetId, info.title, state.issues, userId, 'sheet.migrated_v1_v2', {
      backupId: result.backupId,
      backupUrl: result.backupUrl,
      counts: result.plan.counts,
      paidImported: result.plan.paidImported,
      datesNormalized: result.plan.datesNormalized,
    });
    return {
      ok: state.issues.length === 0,
      dryRun: false,
      spreadsheetId,
      title: info.title,
      migrated: true,
      backupId: result.backupId,
      backupUrl: result.backupUrl,
      plan,
      issues: state.issues,
    };
  }

  /** Guarda la hoja vinculada en `tenant_sheets` y audita la acción. */
  private async saveAttachedSheet(
    tenantId: string,
    spreadsheetId: string,
    title: string,
    issues: Array<{ code: string; message: string }>,
    userId: string,
    action: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    const data = {
      spreadsheetTitle: title,
      schemaVersion: 2,
      status: issues.length === 0 ? 'ok' : 'needs_repair',
      lastVerifiedAt: new Date(),
      lastError: issues[0]?.message ?? null,
    };
    const existing = await this.prisma.tenantSheet.findFirst({ where: { tenantId, spreadsheetId } });
    const saved = existing
      ? await this.prisma.tenantSheet.update({ where: { id: existing.id }, data })
      : await this.prisma.tenantSheet.create({ data: { tenantId, spreadsheetId, ...data } });
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorType: 'user',
        actorUserId: userId,
        action,
        entityType: 'tenant_sheet',
        entityId: saved.id,
        metadata: metadata as Prisma.InputJsonValue,
      },
    });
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
    const { sheets, drive } = createGoogleClients(auth);
    return { client: new TenantSheetsClient(sheets, drive), spreadsheetId: sheet.spreadsheetId };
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
  async requireMembership(userId: string, tenantId: string, roles?: string[], write = false): Promise<TenantAccess> {
    return resolveTenantAccess(this.prisma, userId, tenantId, roles, write);
  }
}

/**
 * Extrae el ID de una hoja desde un enlace de Google Sheets o un ID pegado.
 * Devuelve null si no es un ID válido (20–80 caracteres alfanuméricos, `-` o `_`).
 */
export function parseSpreadsheetId(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const fromUrl = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(value)?.[1];
  const candidate = fromUrl ?? value;
  return /^[a-zA-Z0-9_-]{20,80}$/.test(candidate) ? candidate : null;
}

/**
 * Normaliza el mapa de pagados de la app antigua: acepta `{ "PED-001": true }`,
 * un arreglo de IDs o un texto con IDs `PED-###` separados por coma/espacios.
 */
export function parsePagadosMap(raw: unknown): Record<string, true> | string[] | undefined {
  if (Array.isArray(raw)) {
    const ids = raw
      .filter((v): v is string => typeof v === 'string' && /^PED-\d+$/i.test(v.trim()))
      .map((v) => v.trim().toUpperCase());
    return ids.length > 0 ? ids : undefined;
  }
  if (typeof raw === 'string') {
    const ids = raw
      .split(/[\s,;]+/)
      .map((v) => v.trim())
      .filter((v) => /^PED-\d+$/i.test(v))
      .map((v) => v.toUpperCase());
    return ids.length > 0 ? ids : undefined;
  }
  if (raw && typeof raw === 'object') {
    const out: Record<string, true> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      const id = key.trim().toUpperCase();
      if (/^PED-\d+$/.test(id) && (value === true || value === 'true')) out[id] = true;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return undefined;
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
