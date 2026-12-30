# Seguridad y operación

## 1. Modelo de amenazas y controles

| Amenaza | Impacto | Controles |
|---|---|---|
| Robo de refresh token de Google | Acceso a la hoja de un negocio | Cifrado AES-256-GCM en reposo, clave fuera de la base, nunca en logs/frontend, acceso mínimo `drive.file`, revocación detectable. |
| Fuga entre tenants (IDOR) | Un negocio ve datos de otro | `tenant_id` obligatorio en repositorios, guard de membresía, 404 para recursos ajenos, tests de aislamiento, revisión de queries. |
| Fuga de API Key de OpenWA | Control total de sesiones WhatsApp | Solo backend/worker la conocen; OpenWA en red interna sin puerto público; rotación de clave. |
| Sesión de WhatsApp de un tenant usada por otro | Mensajes suplantados | `:sid` UUID → lookup por `tenant_id`; nombre real de sesión generado por backend; ningún endpoint acepta nombre de sesión del cliente. |
| Webhook falso (OpenWA/pagos) | Estados falsos, activaciones gratis | Verificación de firma/secreto, allowlist de red interna para OpenWA, idempotencia (`webhook_events`), validación de payload. |
| CSRF en el panel | Acciones no deseadas | Cookie `SameSite=Lax` + `HttpOnly`, token CSRF en cabecera, verificación de `Origin` en mutaciones. |
| Fuerza bruta / abuso de API | Costo, bloqueo de cuentas | Rate limit por IP/usuario/tenant, bloqueo progresivo en login, límites de plan en backend, captcha si aparece abuso. |
| XSS almacenado (nombre de cliente, notas) | Robo de sesión | React escapa por defecto; prohibido `dangerouslySetInnerHTML` con datos de usuario; CSP estricta. |
| Comandos/inyección en Sheets | Fórmulas maliciosas al abrir la hoja | Al escribir valores que empiezan con `=`, `+`, `-`, `@`, prefijar apóstrofo o forzar `RAW` (Sheets API con `RAW` no interpreta fórmulas). |
| Hoja editada o borrada por el negocio | Datos inconsistentes o pérdida | Validación de esquema, backups periódicos, `_meta`, reparación no destructiva, aviso en panel. |
| Empleado despedido con acceso | Acciones indebidas | Roles, quitar membresía, sesiones revocables, auditoría. |
| Acceso de soporte sin control | Abuso de confianza | Impersonación con motivo, banner visible, auditoría, rol `support` sin acciones destructivas. |
| Dependencia de OpenWA (bloqueo de número) | Pérdida del canal WhatsApp | Términos claros, cola con reintentos, reconexión con otro número, camino a Cloud API oficial. |

## 2. Secretos y configuración

- Todos los secretos en variables de entorno del servidor o gestor de secretos
  (no en git, no en la imagen Docker).
- `.env.example` documenta las variables; el `.env` real solo existe en la
  máquina de desarrollo y en el servidor (en Dokploy, pestaña **Environment**
  del compose; Dokploy lo escribe en un `.env` junto al compose). Nunca se
  commitea.
- Acceso al panel de Dokploy restringido (2FA, usuarios mínimos) y backups de
  su configuración; solo los servicios `web` y `api` quedan expuestos vía
  Traefik (`pedidos.rincon-z.cl` y `/api`).
- Claves:
  - `GOOGLE_TOKEN_ENCRYPTION_KEY`: 32 bytes aleatorios en base64. Respaldar en
    lugar seguro; sin ella las conexiones de Drive no se pueden descifrar (se
    pide reconectar).
  - `SESSION_SECRET` / `CSRF_SECRET`: aleatorios de 32+ bytes.
  - `OPENWA_API_KEY`, `OPENWA_WEBHOOK_SECRET`.
  - Credenciales de pagos y correo.
- Rotación documentada: cambiar variable, reiniciar servicios; para tokens de
  Google soportar versiones de clave (`v1`, `v2`) y recifrar al usar.

## 3. Respaldos

| Qué | Frecuencia | Dónde | Retención |
|---|---|---|---|
| PostgreSQL | `pg_dump` diario cifrado + PITR/WAL si el proveedor lo permite | Almacenamiento externo cifrado (S3 compatible) | 14–30 días |
| Hojas de negocios | Copia diaria vía Sheets API (`files.copy` en el Drive del negocio o export xlsx cifrado fuera) | Drive del negocio (recomendado: queda en su poder) + copia cifrada central opcional | 14 días |
| Configuración/secretos | Al cambiar | Gestor de contraseñas del equipo | Permanente |
| Auditoría | Continua | Postgres | ≥ 12 meses |

- **Prueba de restauración** obligatoria antes de la Fase 4: restaurar Postgres
  en un entorno limpio y verificar un tenant; abrir una copia de hoja y
  comparar.
- Copia previa obligatoria antes de cualquier migración de hoja.

### Comandos de respaldo y restauración (T-406)

- **Hojas de tenants** (se ejecuta dentro del contenedor `api`; copia cada
  hoja al Drive del negocio y purga copias con más de
  `BACKUP_RETENTION_DAYS` días, por defecto 14):

  ```sh
  docker compose -p control-pedidos-saas-prod \
    -f saas/infra/docker-compose.prod.yml exec -T api \
    node tools/backups/backup-sheets.cjs
  ```

  Los scripts de Postgres aceptan `COMPOSE_PROJECT=control-pedidos-saas-prod`
  cuando el stack corre con un project name distinto al del `.env` del compose.

  Programarlo una vez al día con **Schedule Jobs** de Dokploy o cron en el VPS.
  Para probar sin escribir, pasar la variable **dentro** del contenedor:
  `docker compose ... exec -T -e BACKUP_DRY_RUN=1 api node tools/backups/backup-sheets.cjs`
  (ponerla antes de `docker compose` no la propaga al contenedor).

- **PostgreSQL**: `saas/tools/backups/backup-postgres.sh` genera un
  `pg_dump --format=custom` comprimido (y cifrado con `age` si se define
  `BACKUP_AGE_PUBLIC_KEY`) en `BACKUP_DIR` y purga según retención.

- **Restauración**: `CONFIRM=RESTORE RESTORE_FILE=<archivo>
  saas/tools/backups/restore-postgres.sh` detiene `api`/`worker`, restaura y
  los levanta. Verificar `/api/v1/readyz` y un tenant de prueba.

### Programación y evidencia (24 dic 2026)

- **Programación:** timer systemd `control-pedidos-backup.timer` en el VPS
  (diario 03:05, `Persistent=true`), que ejecuta
  `control-pedidos-backup.service` con `COMPOSE_PROJECT=control-pedidos-saas-prod`:
  primero `backup-postgres.sh` y luego `backup-sheets.cjs`. En Dokploy el
  compose corre con ese project name, distinto al `COMPOSE_PROJECT_NAME` del
  `.env`, por eso los scripts aceptan el override `COMPOSE_PROJECT`.
- **Evidencia:** ejecución manual y del servicio con exit 0; dump
  `postgres-*.dump.gz` en `/var/backups/control-pedidos-saas` (retención 14
  días); copias "Respaldo Pedidos <slug> YYYY-MM-DD" creadas en el Drive de
  cada negocio y registradas en `audit_log` (`sheet.backup`).
- **Prueba de restauración:** `pg_restore` del dump en un contenedor Postgres
  limpio (`pg-restore-test`, eliminado después) sin errores, con los mismos
  conteos que producción: 3 tenants, 2 tenant_sheets, 3 google_connections,
  3 planes. `readyz` de producción siguió `ok:true`.

## 4. Monitoreo y alertas

- Healthchecks: `GET /healthz` (proceso vivo) y `/readyz` (Postgres y Redis).
- Uptime externo sobre `https://pedidos.rincon-z.cl` y `/api/v1/readyz`.
- Errores: Sentry (API, worker, web) con `requestId` y `tenantId` (sin PII
  innecesaria ni tokens).
- Métricas mínimas:
  - API: latencia p95, tasa 5xx, errores por código (`TENANT_BUSY`,
    `GOOGLE_AUTH_REVOKED`, `GOOGLE_RATE_LIMITED`, `SHEET_SCHEMA_INVALID`).
  - Cola: tamaño `wa_outbox` pendiente, jobs `failed`/`dead`, antigüedad del
    pendiente más viejo.
  - WhatsApp: sesiones conectadas/desconectadas/error, mensajes enviados por
    día, tasa de fallo.
  - Google: llamadas por minuto, errores 401/429/5xx, tokens revocados.
- Alertas al equipo: OpenWA caído o sesiones desconectadas > 5 min; cola
  pendiente > 10 min o > N mensajes; tasa de 5xx > 1 %; backup diario fallido;
  disco/VPS > 80 %; certificado por vencer.

## 5. Runbooks (operación)

- **Hoja rota o encabezados cambiados:** el tenant pasa a `needs_repair`; usar
  `POST /drive/sheets/verify` y `repair`; si empeora, restaurar desde copia y
  avisar al negocio. Nunca sobrescribir filas de datos.
- **Token de Google revocado:** estado `revoked`; el panel muestra
  "Reconectar Drive"; el negocio vuelve a autorizar; verificar con `/verify`.
- **OpenWA caído:** los pedidos siguen funcionando; el outbox acumula
  `pending`; al volver el worker reintenta; avisar a negocios afectados si
  dura > 1 hora.
- **Mensajes duplicados:** revisar `idempotency_key` y `processing` colgados;
  corregir antes de reencolar; no borrar evidencia de `wa_outbox`.
- **Restauración de Postgres:** detener API/worker, restaurar dump/PITR,
  arrancar, verificar `/readyz` y un tenant de prueba.
- **Suspensión de tenant por impago:** `status=suspended` bloquea escrituras,
  encola aviso, cierra sesión WhatsApp (`logout`), deja lectura de datos
  según política; reactivar restablece y pide reconectar WhatsApp.

## 6. Privacidad y cumplimiento (Chile)

- Datos tratados: datos de contacto de clientes finales del negocio (nombre,
  teléfono, pedidos) y datos de usuarios del negocio (correo, nombre).
- El negocio es responsable de sus datos de clientes; el SaaS es encargado
  (encargado de tratamiento). Incluir en términos y política de privacidad:
  finalidad, conservación, derechos del titular, contacto.
- Ley 19.628 y la nueva normativa de protección de datos personales
  (Ley 21.719, con entrada en vigor diferida): implementar base de
  consentimiento/interés legítimo del negocio, minimización, derecho de acceso,
  rectificación y supresión (exportar/borrar pedidos y contacto), y registro de
  actividades de tratamiento.
- No vender ni compartir datos entre negocios. Métricas agregadas del panel
  SaaS solo con fines operativos.
- Retención: al dar de baja, la hoja queda en el Drive del negocio; en
  Postgres se eliminan/anonymizan datos personales según plazo definido
  (p. ej. 90 días) conservando solo lo contable/auditoría necesaria.
- WhatsApp: mensajes transaccionales con consentimiento del cliente final;
  opción de no recibir mensajes.

## 7. Calidad y entrega

- CI: `lint`, `typecheck`, `test` en cada push; no se despliega si falla.
- Migraciones Prisma versionadas y revisadas; nunca `db push` en producción.
- Revisión obligatoria de: aislamiento por tenant, manejo de tokens, escritura
  correcta en hojas (batch + lock), idempotencia y auditoría.
- Feature flags simples (variable o tabla) para activar WhatsApp o facturación
  por tenant sin desplegar.
