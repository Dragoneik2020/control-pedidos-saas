#!/usr/bin/env node
// Respaldos automáticos de las hojas de los tenants (T-406).
// Copia cada hoja conectada al Drive del propio negocio y purga copias antiguas.
// Se ejecuta dentro del contenedor api (donde viven Prisma, googleapis y el
// cifrado de tokens):
//   docker compose -f saas/infra/docker-compose.prod.yml exec -T api \
//     node tools/backups/backup-sheets.cjs
const { PrismaClient } = require('@prisma/client');
const { google } = require('googleapis');
const { createGoogleClients, decryptToken } = require('@pedidos/google-drive');
const { todayInTimeZone } = require('@pedidos/shared');

const RETENTION_DAYS = Math.max(1, Number(process.env.BACKUP_RETENTION_DAYS || 14));
const DRY_RUN = process.env.BACKUP_DRY_RUN === '1';
const required = ['DATABASE_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_TOKEN_ENCRYPTION_KEY'];
for (const key of required) {
  if (!process.env[key]) {
    console.error('Falta la variable de entorno ' + key);
    process.exit(1);
  }
}

async function main() {
  const prisma = new PrismaClient();
  let failures = 0;
  try {
    const connections = await prisma.googleConnection.findMany({
      where: { status: 'connected', revokedAt: null },
      include: { tenant: { include: { tenantSheets: true } } },
    });
    console.log('[backup-sheets] conexiones activas: ' + connections.length + (DRY_RUN ? ' (dry-run)' : ''));
    for (const conn of connections) {
      const tenant = conn.tenant;
      if (!tenant || tenant.tenantSheets.length === 0) continue;
      const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
      auth.setCredentials({
        refresh_token: decryptToken(conn.refreshTokenEncrypted, process.env.GOOGLE_TOKEN_ENCRYPTION_KEY),
      });
      const { drive } = createGoogleClients(auth);
      const today = todayInTimeZone(tenant.timezone);
      const prefix = 'Respaldo Pedidos ' + tenant.slug + ' ';
      for (const sheet of tenant.tenantSheets) {
        try {
          if (!DRY_RUN) {
            const copy = await drive.files.copy({
              fileId: sheet.spreadsheetId,
              requestBody: { name: prefix + today },
              fields: 'id,createdTime',
            });
            const backupId = copy.data.id;
            if (!backupId) throw new Error('Drive no devolvió el ID de la copia');
            await prisma.auditLog.create({
              data: {
                tenantId: tenant.id,
                actorType: 'system',
                action: 'sheet.backup',
                entityType: 'tenant_sheet',
                entityId: sheet.spreadsheetId,
                metadata: { backupId, backupDate: today },
              },
            });
          }
          const cutoff = new Date(Date.now() - RETENTION_DAYS * 86400000);
          const listed = await drive.files.list({
            q: 'name contains \'' + prefix + '\' and trashed = false',
            fields: 'files(id,name,createdTime)',
            pageSize: 100,
          });
          let purged = 0;
          for (const file of listed.data.files || []) {
            if (!file.name || !file.name.startsWith(prefix)) continue;
            if (!file.createdTime || new Date(file.createdTime) >= cutoff) continue;
            if (DRY_RUN) { purged += 1; continue; }
            await drive.files.delete({ fileId: file.id });
            purged += 1;
          }
          console.log('[backup-sheets] ' + tenant.slug + ' hoja=' + sheet.spreadsheetId + ' purgadas=' + purged);
        } catch (err) {
          failures += 1;
          const detail = err && typeof err === 'object' && 'response' in err && err.response && typeof err.response === 'object' && 'data' in err.response
            ? JSON.stringify(err.response.data)
            : (err instanceof Error ? err.message : String(err));
          console.error('[backup-sheets] falló ' + tenant.slug + ' hoja=' + sheet.spreadsheetId + ': ' + detail);
        }
      }
    }
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
  if (failures > 0) {
    console.error('[backup-sheets] ' + failures + ' hoja(s) con error');
    process.exit(1);
  }
  console.log('[backup-sheets] completado');
}

main().catch((err) => {
  console.error('[backup-sheets] error fatal: ' + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
