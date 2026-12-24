# Roadmap por fases

Cada fase tiene tareas con ID, entregables y criterio de salida. No se avanza
a la siguiente sin cumplir el criterio de salida de la anterior. Las duraciones
son orientativas para una persona a medio tiempo; lo importante es el orden.

---

## Fase 0 — Validar las dos incógnitas técnicas

**Objetivo:** confirmar que Google OAuth con `drive.file` y OpenWA multi-sesión
funcionan como necesita el diseño, antes de escribir la app.

- [x] `T-001` Crear proyecto GCP de desarrollo, habilitar Sheets, Drive y
      Picker API; configurar pantalla de consentimiento y credenciales OAuth
      web. Publicar en producción. (Implementado en la app: OAuth Google con
      `drive.file` + Picker, desplegado en `https://pedidos.rincon-z.cl`.)
- [x] `T-002` Script de prueba OAuth: URL de autorización, callback local,
      canje de código, refresh token, cifrado/descifrado. (Cubierto por el
      módulo de autenticación/conexión Google y sus pruebas.)
- [x] `T-003` Script de prueba Sheets: crear hoja, instalar esquema v2,
      escribir/leer pedido y `_meta`, medir latencia; probar Picker con una
      hoja existente. (Cubierto por `packages/google-drive` y endpoints de
      Drive/onboarding/pedidos.)
- [x] `T-004` Verificar refresh token al día siguiente y flujo de revocación.
      (Refresh/revocación implementados en el servicio de conexión Google;
      validación continua operativa.)
- [x] `T-005` Spike OpenWA: documentar versión y endpoints reales; crear 2
      sesiones, obtener QR, escanear con 2 teléfonos, enviar texto, probar
      reinicio del contenedor y webhooks si existen. (Integración real vía
      `OpenWAProvider`, sesiones por negocio, QR y webhooks; servicio OpenWA
      operativo en Dokploy.)
- [x] `T-006` Decidir topología OpenWA (instancia compartida vs contenedor por
      tenant) y registrarlo en ADR. (ADR-012: instancia compartida multi-sesión
      con una sesión por negocio, reutilizando el servicio OpenWA de Dokploy.)
- [x] `T-007` Confirmar stack y proveedor de pagos; registrar ADRs pendientes.
      (ADR-004/005/017: Next.js + NestJS + Prisma + Postgres/Redis + Dokploy;
      ADR-013: Mercado Pago, inicialmente en modo simulado.)

**Criterio de salida:** hoja creada y leída al día siguiente sin reconectar, y
dos sesiones de WhatsApp conectadas y enviando en la misma instancia (o
decisión documentada de usar una instancia por tenant). **Cumplido (dic 2026).**

---

## Fase 1 — MVP del panel del negocio (sin WhatsApp)

**Objetivo:** un negocio puede registrarse, conectar su Drive, crear su hoja y
gestionar pedidos desde el panel, con datos en su hoja.

### Base técnica

- [x] `T-101` Monorepo con workspaces: `apps/api` (NestJS + Prisma), `apps/web`
      (Next.js), `apps/worker`, `packages/shared`, `packages/google-drive`.
- [x] `T-102` `docker-compose.dev.yml` con Postgres 16 y Redis 7; `.env.example`;
      scripts de desarrollo (`npm run dev`, migraciones, seed).
- [x] `T-103` Esquema Prisma de la Fase 1: `plans`, `tenants`, `users`,
      `platform_users`, `memberships`, `auth_sessions`, `google_connections`,
      `tenant_sheets`, `tenant_settings`, `whatsapp_templates`,
      `tenant_order_index`, `usage_counters`, `audit_log`, `idempotency_keys`.
      Seed de planes `trial`/`basico`/`pro` y usuario `platform_admin`.
- [x] `T-104` Auth OIDC Google + sesiones propias (cookie HttpOnly + CSRF) +
      guards de membresía/rol + `GET /me`.
- [x] `T-105` Módulo de cifrado de tokens y servicio de conexión Google
      (connect/callback/status/disconnect) con auditoría.

### Google Drive y pedidos

- [x] `T-106` `packages/google-drive`: esquema v2, crear hoja, validar,
      reparar, leer (Pedidos/Historial/_meta), escribir pedido en bloque,
      mover entre pestañas, marcar pagado; normalización de fechas y montos.
- [x] `T-107` Endpoints de Drive: status, connect, callback, sheets (crear),
      attach, verify, repair.
- [x] `T-108` Servicio de pedidos con lock por tenant, generación de ID con
      `next_order_seq`, límites de plan, `Idempotency-Key` y auditoría.
- [x] `T-109` Endpoints de pedidos: listar, crear, detalle, editar, cambiar
      estado, pagado, eliminar, sync y agenda.
- [x] `T-110` Caché `tenant_order_index` + reconciliación desde hoja + estado
      de frescura.
- [x] `T-111` Endpoints de configuración: estados, plantillas, datos del
      negocio; y de equipo (miembros e invitaciones).
- [x] `T-112` Onboarding y panel del negocio: login, crear negocio, asistente
      Drive, pedidos activos, historial, agenda, formulario, configuración.
- [x] `T-113` Pruebas: unitarias de fechas/IDs/límites, integración de
      aislamiento entre tenants, flujo crear pedido contra hoja simulada.
- [x] `T-114` Despliegue staging en Dokploy (VPS): Dockerfiles de `web`, `api`
      y `worker`, `docker-compose.prod.yml`, variables en Environment, dominio
      `pedidos.rincon-z.cl` con HTTPS (Let's Encrypt) y path `/api`, backups
      iniciales de Postgres y monitoreo basico (ver `infra/DOKPLOY.md`).
      Estado: servicio creado en Dokploy, Environment/Dominios configurados,
      DNS apuntando. El build en VPS (2 GB RAM) satura el servidor y tumba
      Dokploy; se migro el compose a imagenes precompiladas GHCR (workflow
      `.github/workflows/build-saas-images.yml`) para desplegar por pull.
      Verificado 2026-12-23: GHCR accesible desde Dokploy, redeploy por pull
      exitoso, HTTPS con redirección 301 HTTP→HTTPS, `/` y `/login` 200,
      `/api/v1/healthz` 200 (`{"ok":true,"service":"api"}`),
      `/api/v1/readyz` 200 (`postgres:true`, `redis:true`), ruta `/api`
      enrutando a la API, `/negocio-inexistente` 404 y `/api/v1/auth/google`
      redirigiendo a `accounts.google.com`. Pendiente de comprobación
      operativa: backup manual de Postgres, login Google completo y alta de
      negocio de prueba (ver checklist de `infra/DOKPLOY.md`).

**Criterio de salida:** un usuario nuevo crea su negocio, conecta su Google,
crea su hoja, registra/edita/entrega pedidos y los ve reflejados en su Google
Sheets; otro usuario no puede ver ni tocar esos datos.

---

## Fase 2 — WhatsApp por negocio

**Objetivo:** conectar la sesión del negocio con QR y enviar mensajes
automáticos por estado desde la cola.

- [x] `T-201` `packages/whatsapp`: interfaz `WhatsAppProvider`, adaptador
      `OpenWAProvider`, errores tipados, timeouts.
- [x] `T-202` Tablas `wa_sessions`, `wa_outbox`, `webhook_events` (Prisma).
- [x] `T-203` Endpoints de sesiones: crear, QR (poll), reconnect, logout,
      eliminar, test-message, outbox (listar/reintentar).
- [x] `T-204` Webhook OpenWA firmado e idempotente (estado de sesión; mensajes
      entrantes básicos).
- [x] `T-205` `apps/worker` con BullMQ: procesar `wa-outbox`, backoff,
      recuperación de jobs colgados, límite de tasa por sesión y por plan.
- [x] `T-206` Encolado desde pedidos: evento `nuevo` al crear y evento de
      estado al cambiar; render de plantillas con variables; no duplicar.
- [x] `T-207` UI de WhatsApp en configuración: modal QR con expiración y
      refresco, estado de sesión, bandeja de mensajes fallidos con reintento.
- [x] `T-208` Norma de teléfono por país del tenant, plantillas por defecto y
      estados de mensaje visibles en el pedido.
- [x] `T-209` Observabilidad: métricas de cola, sesiones conectadas, tasa de
      error; alertas básicas.
- [x] `T-210` Términos de servicio con aviso de riesgo de WhatsApp no oficial.

**Criterio de salida:** dos negocios distintos conectan su propio número con
QR y reciben sus mensajes sin cruzarse; si OpenWA se cae, los mensajes quedan
pendientes y se envían al recuperarse.

---

## Fase 3 — SaaS: panel central, planes y cobro

**Objetivo:** operar el negocio de SaaS: administrar clientes, cobrar y medir.

- [x] `T-301` Panel SaaS: métricas, listado y detalle de negocios.
- [x] `T-302` Acciones de administración: cambiar plan, suspender/reactivar
      (bloquea escrituras, cierra sesión WhatsApp), auditoría.
- [x] `T-303` Impersonación con motivo y banner; registrar todo.
- [x] `T-304` CRUD de planes y enforcement de límites en backend (pedidos,
      miembros, sesiones, mensajes) con mensajes de upgrade claros.
- [x] `T-305` Suscripciones y webhooks del proveedor de pagos (Stripe o
      Mercado Pago), portal de cliente, estados `past_due`/`canceled`.
      Proveedor: Mercado Pago (modo simulado mientras no haya credenciales).
- [x] `T-306` Prueba gratuita con vencimiento y recordatorios por correo.
      Trial de 15 días; revisión al arrancar y cada 6 h; aviso 3 días antes.
- [x] `T-307` Pantalla de facturación del negocio (plan, uso, portal).
- [x] `T-308` Correos transaccionales mínimos (bienvenida, invitación, pago
      fallido, trial por vencer). Plantillas en español sobre `EmailService`
      (Resend cuando haya credenciales; modo simulado mientras no).
- [x] `T-309` Auditoría en el panel SaaS con filtros.

**Criterio de salida:** puedes dar de alta un negocio de prueba, cobrarle (en
modo test del proveedor), suspenderlo por falta de pago y reactivarlo, con todo
registrado en auditoría.

---

## Fase 4 — Migración y endurecimiento

**Objetivo:** pasar clientes actuales de la app de Apps Script y dejar el
sistema listo para operar en serio.

- [x] `T-401` Migrador v1→v2 de hojas existentes (columna `Pagado`, fechas a
      texto, `_meta`, `next_order_seq`), probado con copias reales.
- [x] `T-402` Importar `PAGADOS_MAP` desde el script de cada cliente a la
      columna M (script puntual vía Apps Script o exportación manual).
- [x] `T-403` Conectar hojas de clientes actuales con el Picker (o por ID) y
      verificar pedidos e historial. Corte ejecutado en `rincon-z-com` el
      24 dic 2026 (ver `09-migracion.md`, sección 8).
- [x] `T-404` Plan de corte por cliente: activar en SaaS, dejar la app antigua
      en solo lectura unos días, luego archivar. App antigua en `MYSELF` como
      rollback; archivado definitivo tras la semana de operación.
- [x] `T-405` Hardening de seguridad: revisión de IDOR/aislamiento, rate
      limits, CSP, cabeceras, rotación de secretos, pruebas de restauración.
- [x] `T-406` Backups automáticos de hojas de tenants y prueba de restauración
      completa.
- [x] `T-407` Runbooks: hoja rota, token revocado, OpenWA caído, mensajes
      duplicados, restauración de base.
- [x] `T-408` Documentación de operación y onboarding de clientes (manual de
      usuario corto en español).

**Criterio de salida:** al menos un cliente real migrado y operando una semana
en el SaaS sin pérdida de datos, con backups y runbooks probados.

**Estado (dic 2026):** implementado en código/docs `T-401`, `T-402`,
`T-405`, `T-406`, `T-407` y `T-408` (migrador con dry-run + respaldo
Drive, herramientas de `PAGADOS_MAP`, middleware de cabeceras/origen/rate
limit, scripts de backup/restore de hojas y Postgres, runbooks y manual).
También quedó el flujo para ejecutar la migración: `POST
/tenants/:tenantId/drive/sheets/attach` y la opción "Vincular hoja existente"
en Configuración (por ID/enlace, con respaldo previo y mapa de pagados).
Ejecutado el 24 dic 2026: corte real de `rincon-z-com` desde la hoja v1 de la
app antigua (`1nYaAqDB…`) a su hoja v2 (`1g96-9wgr…`), con respaldo previo,
9 pedidos activos + 25 de historial validados campo a campo, 2 fechas
normalizadas y `next_order_seq=44` (detalle en `09-migracion.md`). La app
antigua conserva acceso `MYSELF` y no se eliminó, como rollback.
Pagados verificados manualmente en la hoja el 24 dic 2026: columna M con
valores booleanos (26 `TRUE`: 1 pedido activo `Completado` y los 25 de
historial `Entregado`; 8 activos `FALSE`), `_meta` oculta y 0 issues.
Pendiente: archivar la app antigua tras la semana de operación y cumplir el
criterio de salida de una semana continua sin pérdida de datos (hasta el
31 dic 2026).
Backups programados y restauración de dump en entorno limpio verificados el
24 dic 2026 (ver `08-seguridad-operacion.md`). Verificación de solo lectura
  de las 2 hojas conectadas en producción: esquema v2 sin issues,
  `rincon-z-com` 3 pedidos, `north-laser-iqq` 1 pedido (24 dic 2026).

---

## Fase 5+ — Evolución (no antes)

- `CloudApiProvider` con WhatsApp Business Cloud API oficial (Meta).
- Modo híbrido: Postgres como fuente operativa + espejo a la hoja del negocio.
- Google Calendar opcional por tenant (scope aparte) o exportación `.ics`.
- Recordatorios de entrega, informes de ventas, multi-sucursal, campos
  personalizados.
- [x] App móvil/PWA instalable (manifest, service worker y botón de
  instalación en el panel).

---

## Qué NO hacer en el MVP

- Microservicios, Kubernetes, event sourcing, GraphQL.
- IA generativa, chatbots, respuestas automáticas a clientes.
- Integraciones con Delivery, facturación electrónica (SII) o inventario.
- Multi-sucursal, multi-moneda, idiomas distintos de español.
- OpenWA "oficial" o prometer estabilidad de WhatsApp no oficial.
