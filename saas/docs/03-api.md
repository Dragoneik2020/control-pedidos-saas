# Contratos de API (v1)

## 1. Convenciones generales

- Base: `https://pedidos.rincon-z.cl/api/v1` (mismo dominio que el panel; en
  desarrollo `http://localhost:3001/api/v1`). Al compartir origen en producción
  no hay CORS entre panel y API.
- Formato: JSON UTF-8. Fechas de negocio `YYYY-MM-DD`; timestamps ISO 8601.
- Autenticación del panel: cookie de sesión `HttpOnly`, `Secure`,
  `SameSite=Lax` (nombre `cp_session`). La API también acepta
  `Authorization: Bearer <token>` para integraciones futuras.
- CSRF: doble submit. La cookie `cp_csrf` (legible por JS) debe enviarse en
  la cabecera `X-CSRF-Token` en todo método no seguro (`POST`, `PATCH`, `PUT`,
  `DELETE`).
- Todas las rutas bajo `/tenants/:tenantId/...` verifican que el usuario
  autenticado sea miembro activo del tenant (o `platform_admin`/`support`
  impersonando) y que su rol permita la acción.
- Errores uniformes:

```json
{
  "error": {
    "code": "ORDER_VALIDATION_ERROR",
    "message": "Falta la fecha de entrega.",
    "details": [{ "field": "deliveryDate", "issue": "required" }],
    "requestId": "req_01J..."
  }
}
```

- Códigos HTTP: 200/201/204, 400 validación, 401 sin sesión, 403 sin permiso,
  404 no encontrado (también para recursos de otro tenant), 409 conflicto o
  límite de plan, 422 regla de negocio, 429 rate limit, 503 dependencia caída.
- Paginación por cursor: `?limit=50&cursor=<opaque>` →
  `{ "items": [...], "nextCursor": "..." | null }`.
- Idempotencia: cabecera `Idempotency-Key` en `POST` de pedidos y cambios de
  estado. Misma clave + mismo cuerpo → misma respuesta; misma clave + cuerpo
  distinto → 409.
- Rate limit por usuario y por tenant (cabeceras `X-RateLimit-*`).

## 2. Autenticación y sesión

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/auth/google` | Inicia login OIDC (redirige a Google). `state` de un solo uso. |
| `GET` | `/auth/google/callback` | Canjea código, crea/actualiza usuario, abre sesión y redirige al panel. |
| `POST` | `/auth/logout` | Revoca la sesión actual. |
| `GET` | `/me` | Usuario, membresías activas (`tenant`, `role`), flag de plataforma y sesión de impersonación si existe. |

Respuesta de `/me`:

```json
{
  "user": { "id": "uuid", "email": "ana@negocio.cl", "name": "Ana", "avatarUrl": "..." },
  "platformRole": null,
  "memberships": [
    { "tenantId": "uuid", "tenantSlug": "panaderia-rosa", "tenantName": "Panadería La Rosa", "role": "owner", "status": "active" }
  ],
  "impersonating": null
}
```

## 3. Negocios (tenants)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `POST` | `/tenants` | usuario autenticado | Crea un negocio (tenant `trial`, plan `trial`, membership `owner`). |
| `GET` | `/tenants/:tenantId` | miembro | Datos del negocio, estado, plan, uso del mes y estado de conexiones. |
| `PATCH` | `/tenants/:tenantId` | `owner` | Nombre, zona horaria, prefijo país, moneda. |
| `POST` | `/tenants/:tenantId/onboarding/complete` | `owner` | Marca el onboarding como terminado. |

Crear negocio (body):

```json
{ "name": "Panadería La Rosa", "slug": "panaderia-rosa", "timezone": "America/Santiago", "countryCode": "CL" }
```

## 4. Google Drive (conexión y hoja)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/tenants/:tenantId/google/status` | miembro | `{ connected, googleEmail, status, sheet: { spreadsheetId, schemaVersion, status, lastSyncedAt } }`. Nunca devuelve tokens. |
| `POST` | `/tenants/:tenantId/google/connect` | `owner`, `admin` | Devuelve `{ authUrl }` para iniciar OAuth con `drive.file` + `offline`. |
| `GET` | `/google/callback` | — | Callback OAuth: valida `state`, canjea código, cifra refresh token, guarda `google_connections`. Redirige al panel. |
| `POST` | `/tenants/:tenantId/google/disconnect` | `owner` | Revoca token en Google (best effort) y marca `revoked`. |
| `POST` | `/tenants/:tenantId/drive/sheets` | `owner`, `admin` | Crea una hoja nueva en el Drive del negocio e instala esquema v2. |
| `POST` | `/tenants/:tenantId/drive/sheets/attach` | `owner`, `admin` | Vincula una hoja elegida con Google Picker (`{ spreadsheetId }`). Valida o migra. |
| `POST` | `/tenants/:tenantId/drive/sheets/verify` | `owner`, `admin` | Revalida esquema y estado; opcionalmente repara. |
| `POST` | `/tenants/:tenantId/drive/sheets/repair` | `owner`, `admin` | Agrega encabezados/columnas/`_meta` faltantes sin borrar datos. |

`authUrl` se genera con `state` aleatorio (32 bytes), guardado en Redis/DB con
`{ tenantId, userId, intent: 'drive_connect', expiresAt }` por 10 minutos.

## 5. Pedidos

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/tenants/:tenantId/orders` | miembro | Lista pedidos (activos e historial según filtros). `?scope=active|history|all&status=&q=&from=&to=&paid=&limit=&cursor=`. Con `scope=active` devuelve los pedidos ordenados por fecha de entrega ascendente (los sin fecha al final). Sirve de caché si está fresca. |
| `POST` | `/tenants/:tenantId/orders` | `owner`, `admin`, `operator` | Crea pedido. Requiere `Idempotency-Key`. |
| `GET` | `/tenants/:tenantId/orders/:orderId` | miembro | Detalle del pedido + último estado de sus mensajes WhatsApp. |
| `PATCH` | `/tenants/:tenantId/orders/:orderId` | `owner`, `admin`, `operator` | Edita campos (no estado; para estado usar el endpoint siguiente). |
| `PATCH` | `/tenants/:tenantId/orders/:orderId/status` | `owner`, `admin`, `operator` | Cambia estado (mueve entre `Pedidos` e `Historial` y encola WhatsApp). Requiere `Idempotency-Key`. |
| `PATCH` | `/tenants/:tenantId/orders/:orderId/paid` | `owner`, `admin`, `operator` | Marca/desmarca pagado (columna M). |
| `DELETE` | `/tenants/:tenantId/orders/:orderId` | `owner`, `admin` | Elimina de la hoja y de la caché. No toca el contador de IDs. |
| `POST` | `/tenants/:tenantId/orders/sync` | miembro | Relee la hoja y reconcilia la caché. Devuelve `{ synced, created, updated, removed, syncedAt }`. |
| `GET` | `/tenants/:tenantId/agenda?from=&to=` | miembro | Pedidos agrupados por fecha de entrega para el calendario. |

Crear pedido (body):

```json
{
  "client": "María Pérez",
  "phone": "+56912345678",
  "product": "Torta de chocolate",
  "quantity": 1,
  "amount": 18000,
  "orderDate": "2026-12-20",
  "deliveryDate": "2026-12-22",
  "status": "Pendiente",
  "priority": "Media",
  "notes": "Sin nueces",
  "paid": false
}
```

Respuesta `201`:

```json
{
  "id": "PED-00124",
  "client": "María Pérez",
  "phone": "+56912345678",
  "product": "Torta de chocolate",
  "quantity": 1,
  "amount": 18000,
  "total": 18000,
  "orderDate": "2026-12-20",
  "deliveryDate": "2026-12-22",
  "status": "Pendiente",
  "priority": "Media",
  "notes": "Sin nueces",
  "paid": false,
  "location": "pedidos",
  "whatsapp": { "queued": true, "outboxId": "uuid" },
  "updatedAt": "2026-12-20T15:04:11.000Z"
}
```

Reglas de validación principales:

- `client`, `product`, `deliveryDate` obligatorios.
- `status` ∈ `Pendiente | En Proceso | Completado | Entregado | Cancelado`
  (los dos últimos van a `Historial`).
- `priority` ∈ `Baja | Media | Alta`.
- `quantity` entero ≥ 1; `amount` entero ≥ 0.
- Fechas `YYYY-MM-DD` válidas; si `orderDate` falta se usa la fecha local del
  tenant.
- Límite del plan: si `usage_counters.orders_created >= max_orders_month` →
  409 `PLAN_LIMIT_ORDERS`.
- Si el tenant no tiene hoja conectada → 422 `SHEET_NOT_CONNECTED`.

## 6. Configuración y equipo

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/tenants/:tenantId/settings` | miembro | Etiquetas de estados, mensajes y preferencias. |
| `PUT` | `/tenants/:tenantId/settings/states` | `owner`, `admin` | Etiquetas visibles de los 5 estados. |
| `GET` | `/tenants/:tenantId/settings/templates` | miembro | Plantillas WhatsApp por evento. |
| `PUT` | `/tenants/:tenantId/settings/templates/:event` | `owner`, `admin` | Edita/activa plantilla. Variables: `{cliente}`, `{id}`, `{producto}`, `{cantidad}`, `{total}`, `{entrega}`. |
| `GET` | `/tenants/:tenantId/members` | miembro | Equipo. |
| `POST` | `/tenants/:tenantId/members/invitations` | `owner`, `admin` | Invita por correo (enlace con token de un uso, expira 7 días). |
| `PATCH` | `/tenants/:tenantId/members/:userId` | `owner`, `admin` | Cambia rol o estado (no puede quedar el tenant sin `owner`). |
| `DELETE` | `/tenants/:tenantId/members/:userId` | `owner`, `admin` | Quita miembro (no a sí mismo si es el único `owner`). |

## 7. WhatsApp (OpenWA)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/tenants/:tenantId/whatsapp/sessions` | miembro | Sesiones del tenant con estado, teléfono y última actividad. |
| `POST` | `/tenants/:tenantId/whatsapp/sessions` | `owner`, `admin` | Crea sesión en OpenWA (`name` interno generado). Límite `max_wa_sessions`. |
| `GET` | `/tenants/:tenantId/whatsapp/sessions/:sid/qr` | `owner`, `admin` | Estado + QR vigente (`{ status, qr: { base64?, expiresAt? } | null }`). Poll cada 3–5 s. |
| `POST` | `/tenants/:tenantId/whatsapp/sessions/:sid/reconnect` | `owner`, `admin` | Reinicia el flujo de QR. |
| `POST` | `/tenants/:tenantId/whatsapp/sessions/:sid/logout` | `owner`, `admin` | Cierra sesión en WhatsApp. |
| `DELETE` | `/tenants/:tenantId/whatsapp/sessions/:sid` | `owner` | Cierra y elimina la sesión en OpenWA. |
| `POST` | `/tenants/:tenantId/whatsapp/sessions/:sid/test-message` | `owner`, `admin` | Encola un mensaje de prueba a un número indicado. |
| `GET` | `/tenants/:tenantId/outbox?status=&cursor=` | miembro | Últimos mensajes encolados/enviados con error y reintentos. |
| `POST` | `/tenants/:tenantId/outbox/:id/retry` | `owner`, `admin` | Reencola un mensaje `failed`/`dead`. |
| `POST` | `/internal/webhooks/openwa` | interno | Webhook firmado de OpenWA (estado de sesión, mensajes entrantes). No es público para usuarios. |

La UI nunca recibe el nombre de sesión con fines de seguridad ni la URL/API
Key de OpenWA; el backend traduce `:sid` (UUID) a la sesión real.

## 8. Panel SaaS (solo `platform_admin` / `platform_support`)

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/admin/tenants?status=&q=&limit=&cursor=` | plataforma | Listado de negocios con plan, uso y salud de conexiones. |
| `GET` | `/admin/tenants/:tenantId` | plataforma | Detalle: suscripción, uso, conexiones, sesiones, últimos errores. |
| `POST` | `/admin/tenants/:tenantId/suspend` | `platform_admin` | Suspende el servicio (motivo obligatorio). |
| `POST` | `/admin/tenants/:tenantId/reactivate` | `platform_admin` | Reactiva. |
| `PATCH` | `/admin/tenants/:tenantId/plan` | `platform_admin` | Cambia plan manualmente. |
| `POST` | `/admin/tenants/:tenantId/impersonate` | plataforma | Crea sesión impersonada (motivo obligatorio, auditoría). |
| `POST` | `/admin/impersonate/end` | plataforma | Termina impersonación. |
| `GET` | `/admin/metrics` | plataforma | Negocios activos, trials, ingresos, pedidos/mes, mensajes/mes, sesiones conectadas. |
| `GET/POST/PATCH` | `/admin/plans`, `/admin/plans/:id` | `platform_admin` | CRUD de planes. |
| `GET` | `/admin/audit?tenantId=&action=&from=&to=` | plataforma | Log de auditoría. |
| `POST` | `/admin/tenants/:tenantId/outbox/retry` | plataforma | Reintento manual de mensajes. |
| `POST` | `/platform/trials/run` | `platform_admin` | Revisión manual de trials: envía recordatorios pendientes y pasa a `past_due` los vencidos (también corre sola cada `TRIALS_INTERVAL_HOURS`). |

## 9. Facturación

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| `GET` | `/tenants/:tenantId/billing` | `owner` | Plan, suscripción, uso y próxima fecha de cobro. |
| `POST` | `/tenants/:tenantId/billing/checkout` | `owner` | Crea sesión de pago del proveedor (Stripe/Mercado Pago). |
| `POST` | `/tenants/:tenantId/billing/portal` | `owner` | Enlace al portal de cliente del proveedor. |
| `POST` | `/internal/webhooks/billing` | interno | Webhook firmado del proveedor de pagos. |

Prueba gratuita (T-306): al crear un negocio se fija `trial_ends_at` a
`TRIAL_DAYS` (15 por defecto). La API revisa los trials al arrancar y cada
`TRIALS_INTERVAL_HOURS`: envía un recordatorio por correo
`TRIAL_REMINDER_DAYS` antes del vencimiento y pasa el negocio a `past_due`
al vencer (no bloquea escrituras; `suspended`/`canceled` sí). Sin proveedor
de correo configurado (`RESEND_API_KEY` + `MAIL_FROM`, ADR-014 abierto) los
correos se registran en el log en modo simulado. Todo queda en `audit_log`
(`trial.reminder_sent`, `tenant.trial_expired`, `trial.run`).

Correos transaccionales (T-308), todos en texto plano y en español mediante
`EmailService` (modo simulado si falta el proveedor):

| Momento | Destinatario | Contenido |
|---|---|---|
| Alta de negocio (`POST /tenants`) | `owner` | Bienvenida, enlace al panel y fin del trial. |
| Invitación a equipo (`POST .../members/invitations`) | correo invitado | Rol, enlace de aceptación y vencimiento (7 días). |
| Webhook de pago fallido (`past_due`) | `owner` | Aviso de pago pendiente y enlace a `/<slug>/facturacion`. |
| Trial por vencer (`TrialService`) | `owner` | Días restantes, fecha de fin y enlace a configuración. |

Los fallos al enviar correo se registran en el log y nunca bloquean la
operación que los origina (alta, invitación o webhook).

## 10. Salud y operación

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/healthz` | `{ ok: true }` (liveness). |
| `GET` | `/readyz` | Comprueba Postgres/Redis; 503 si algo falla. |
| `GET` | `/metrics` | Métricas Prometheus (protegido por red interna o token). |
