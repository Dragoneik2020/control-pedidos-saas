# Runbooks (operación)

Procedimientos cortos para incidentes comunes. Todos asumen acceso al VPS/Dokploy
y al repositorio. **Nunca pegar secretos en tickets ni chats.**

## Antes de tocar producción

- Confirmar impacto: ¿un tenant o todos? ¿solo WhatsApp, solo Sheets o toda la app?
- Revisar `/api/v1/healthz` y `/api/v1/readyz`.
- Revisar logs de `api`, `worker`, `web` y del servicio OpenWA en Dokploy.
- Si el cambio es riesgoso, tomar respaldo fresco antes (ver T-406).

## 1. La API responde 503 / `readyz` falla

**Síntomas:** `/api/v1/readyz` devuelve `ok:false` o `postgres:false` /
`redis:false`.

1. Verificar contenedores del compose `control-pedidos-saas-prod` en Dokploy.
2. Revisar logs de `postgres` y `redis`.
3. Si Postgres falla por credenciales (`P1000`): confirmar que el Environment de
   Dokploy tiene `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` y
   `DATABASE_URL` coherentes con el volumen actual. No recrear el volumen.
4. Si Redis falla: reiniciar solo `redis`; la API puede arrancar pero las
   escrituras y el rate limit fallan en modo degradado.
5. Validar recuperación: `GET /api/v1/readyz` debe devolver `{"ok":true,...}`.

## 2. OpenWA caído o sesión de WhatsApp desconectada

**Síntomas:** `/health/whatsapp` (o panel admin) muestra `not_configured` /
desconectado; los mensajes quedan en `pending`/`retry` en la cola.

1. Verificar `https://openwa.rincon-z.cl/` responde 200.
2. Revisar el servicio OpenWA en Dokploy y sus logs.
3. En el panel del negocio (`/<slug>/whatsapp`) revisar el estado de sesión.
4. Si la sesión perdió vínculo: generar/revisar QR desde el flujo de conexión y
   volver a vincular el número del negocio.
5. No borrar la sesión salvo indicación explícita: borrar obliga a reescanear QR.
6. El worker reintenta con backoff (ver `WA_OUTBOX_*`). Tras recuperar OpenWA,
   confirmar que los mensajes pendientes pasan a `sent` o quedan con error claro.
7. Si hay urgencia operativa, el negocio puede seguir usando la hoja en Drive
   mientras WhatsApp se recupera.

## 3. Token de Google revocado / Sheets sin acceso

**Síntomas:** errores `GOOGLE_RECONNECT_REQUIRED`, `GOOGLE_FORBIDDEN` o
`SHEET_NOT_FOUND` al listar/crear pedidos.

1. Confirmar qué tenant está afectado (no asumir que es global).
2. Pedir al dueño/admin del negocio iniciar sesión y usar "Conectar Google" en
   `/<slug>/configuracion`.
3. Verificar que la cuenta de Google sea la dueña de la hoja vinculada.
4. Si la hoja fue movida/eliminada: vincular la hoja correcta o restaurar desde
   respaldo (ver runbook 4).
5. Revisar `audit_log`/logs de API para el `tenant_id` afectado (sin exponer
   tokens).

## 4. Restaurar respaldo

### PostgreSQL

1. Elegir el archivo `.dump.gz` (o `.dump.gz.age`) correcto en `BACKUP_DIR`.
2. Ejecutar en el VPS:
   `COMPOSE_PROJECT=control-pedidos-saas-prod CONFIRM=RESTORE
   RESTORE_FILE=/ruta/al/respaldo saas/tools/backups/restore-postgres.sh`
3. El script detiene `api` y `worker`, restaura y los levanta.
4. Verificar `/api/v1/readyz` y un flujo real (login, listar pedidos).

### Hoja de un negocio

1. Ubicar la copia "Respaldo Pedidos <slug> YYYY-MM-DD" en el Drive del negocio.
2. Revisar conteos y montos contra la hoja actual.
3. Si se restaura como hoja nueva, actualizar el `spreadsheet_id` vinculado al
   tenant (operación de plataforma, con registro en auditoría) y validar con
   `dry-run` de migración si la copia es v1.

## 5. Rotar secretos

Rotar de a uno cuando sea posible y registrar fecha/responsable.

- **`GOOGLE_TOKEN_ENCRYPTION_KEY`**: requiere plan de re-cifrado; no rotar a ciegas
  porque deja ilegibles los refresh tokens guardados. Implementar re-cifrado antes
  de rotar en producción.
- **`SESSION_SECRET` / `SESSION_HASH_SECRET`**: rotar en Environment de Dokploy y
  redesplegar; invalida sesiones activas (usuarios deben volver a entrar).
- **Credenciales Google OAuth**: crear nuevo secreto en Google Cloud, actualizar
  `GOOGLE_CLIENT_ID/SECRET` en Dokploy, redesplegar y probar login.
- **Credenciales DB/Redis**: coordinar con el volumen/servicio; actualizar
  `DATABASE_URL`/variables Postgres/Redis y redesplegar. Confirmar `readyz`.
- **OpenWA**: rotar API key en el servicio OpenWA y actualizar
  `OPENWA_API_KEY` en la API; probar `/health/whatsapp`.

Después de cada rotación: `/api/v1/readyz`, login Google, lectura de una hoja y
(prueba controlada) envío WhatsApp.

## 6. Despliegue / rollback

- El deploy es por imágenes GHCR (sin build en VPS). Ver `saas/infra/DOKPLOY.md`.
- Rollback: fijar temporalmente un tag `sha-*` conocido en `IMAGE_TAG` o en el
  compose del servicio y redesplegar.
- Nunca borrar el volumen `control-pedidos-pgdata`.
