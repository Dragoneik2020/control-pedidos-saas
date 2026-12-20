# Integración con Google: login, Drive y Sheets

## 1. Principio

- **Login** y **conexión de datos** son dos consentimientos distintos:
  - Login: `openid email profile` (identifica al usuario).
  - Datos: `https://www.googleapis.com/auth/drive.file` + `access_type=offline`
    (permite crear y acceder solo a los archivos que el negocio elige o que la
    app crea en su Drive).
- El negocio es dueño de la hoja. La app solo tiene el acceso mínimo necesario.
- Se usa un **cliente OAuth de tipo "Aplicación web"** con `client_id` y
  `client_secret` guardados en el servidor.

## 2. Configuración en Google Cloud (una vez)

1. Crear proyecto GCP `control-pedidos-saas` (y otro para pruebas si se quiere).
2. Habilitar APIs:
   - Google Sheets API
   - Google Drive API
   - Google Picker API
   - Google Identity / OIDC (no requiere API aparte; se usa el flujo OAuth web)
3. Pantalla de consentimiento OAuth:
   - Tipo: Externo.
   - Scopes: `openid`, `email`, `profile`, `.../auth/drive.file`.
   - Dominio autorizado, política de privacidad y términos.
   - **Publicar en producción**: en estado *Testing* los refresh tokens
     caducan a los ~7 días y solo pueden entrar usuarios de prueba. Confirmar
     en la consola si con `drive.file` (no sensible) se exige verificación de
     marca o nada; si en el futuro se añade `calendar.events` o
     `spreadsheets`, habrá revisión de scopes sensibles.
4. Credenciales OAuth:
   - Orígenes autorizados de JavaScript: `https://pedidos.rincon-z.cl`,
     `http://localhost:3000` (desarrollo).
   - Redirecciones: `https://pedidos.rincon-z.cl/api/v1/auth/google/callback`,
     `https://pedidos.rincon-z.cl/api/v1/google/callback`,
     `http://localhost:3001/api/v1/...` en desarrollo.
5. Google Picker: crear **API key** restringida a Picker API y al dominio, y
   usar el **número de proyecto** (`appId`). El Picker se abre en el frontend;
   el `spreadsheetId` resultante se envía al backend (que ya tiene `drive.file`
   concedido por el flujo OAuth del negocio).
6. En Google Workspace de clientes, el administrador puede bloquear apps
   externas; documentar en el onboarding que si el negocio usa Workspace y ve
   "app bloqueada", pida a su admin permitirla.

## 3. Flujos OAuth

### 3.1 Login (usuario del panel)

```text
Navegador ──GET /api/v1/auth/google──▶ API: genera state + PKCE, guarda en cookie/Redis
Navegador ◀──302 accounts.google.com/o/oauth2/v2/auth?scope=openid email profile&...
Google ──302 /api/v1/auth/google/callback?code&state──▶ API
API: valida state, canjea code por tokens, valida id_token, upsert users
API: crea auth_sessions, set-cookie cp_session (HttpOnly) y cp_csrf
API ──302 / (onboarding o /<slug>)──▶ Navegador
```

### 3.2 Conexión de Drive (negocio)

```text
Panel (owner/admin) ──POST /tenants/:id/google/connect──▶ API
API: guarda state de un uso {tenantId, userId, intent:'drive_connect'} (10 min)
API ◀── { authUrl } con scope=drive.file, access_type=offline, prompt=consent
Navegador ──▶ Google (consentimiento del negocio)
Google ──302 /api/v1/google/callback?code&state──▶ API
API: valida state, canjea code, obtiene refresh_token + email
API: cifra refresh_token, guarda google_connections (status connected)
API ──302 /<slug>/configuracion/drive?connected=1──▶ Navegador
```

- `prompt=consent` garantiza que Google entregue `refresh_token` aunque el
  usuario ya hubiera autorizado antes.
- Si por alguna razón no llega `refresh_token`, se responde error explicando
  que hay que revocar el acceso en la cuenta de Google y reintentar (o usar
  `prompt=select_account consent`).
- Solo `owner` o `admin` pueden iniciar la conexión; la cuenta que conecta
  queda como `owner_user_id`. Recomendación al negocio: conectar con la
  **cuenta Google del negocio**, no con una cuenta personal de un empleado.
- Si el token se revoca o falla (`invalid_grant`), `google_connections.status`
  pasa a `revoked`/`error`, se registra en auditoría y el panel muestra
  "Reconectar Drive".

## 4. Manejo de tokens

- Cifrado en reposo: AES-256-GCM. Formato guardado:
  `v1:<iv_base64>:<tag_base64>:<ciphertext_base64>`.
- Clave: `GOOGLE_TOKEN_ENCRYPTION_KEY` (32 bytes aleatorios en base64) en el
  gestor de secretos. Rotación: soportar `v1`, `v2` con clave nueva y
  recifrado perezoso al usar el token.
- Se descifra solo en memoria, en el servicio de Google, por el tiempo de la
  llamada. Nunca en logs ni en respuestas.
- Refresh: `google-auth-library` renueva el access token automáticamente.
  Guardar `last_refreshed_at` solo como diagnóstico (sin token).
- Al desconectar: llamar a `https://oauth2.googleapis.com/revoke?token=...`
  (best effort), borrar el token cifrado y marcar `revoked`.

## 5. Crear o conectar la hoja

### 5.1 Crear hoja nueva (`POST /drive/sheets`)

1. `spreadsheets.create` con título sugerido `Pedidos - <nombre del negocio>`.
   Google la crea en el Drive del usuario que conectó (dueño del token).
2. Crear pestañas `Pedidos`, `Historial`, `_meta` con el esquema v2 de
   `docs/02-modelo-datos.md` (encabezados, formatos, filas congeladas, columna
   M oculta, fechas como texto).
3. Guardar en `_meta`: `schema_version=2`, `tenant_id`, `next_order_seq=1`,
   `installed_at`, `app`.
4. Guardar `tenant_sheets` (`status=ok`), auditar y devolver el enlace.

### 5.2 Conectar hoja existente (`POST /drive/sheets/attach`)

- El frontend abre Google Picker con `drive.file`; el usuario elige la hoja;
  se envía `spreadsheetId`.
- Backend lee estructura:
  - Si ya es v2 y el `tenant_id` coincide (o está vacío): rellenar `_meta` y
    activar.
  - Si es v1 (estructura actual de la app de pedidos): ejecutar migración v1→v2
    (`docs/09-migracion.md`).
  - Si es una hoja arbitraria incompatible: responder 422 con el detalle y no
    tocarla.
- Una sola hoja activa por tenant en el MVP. Cambiar de hoja es una acción
  explícita que deja la anterior intacta.

## 6. Cliente de Sheets (`packages/google-drive`)

Operaciones permitidas (siempre con `spreadsheetId` y token del tenant):

| Operación | API | Notas |
|---|---|---|
| Leer pedidos e historial | `spreadsheets.values.batchGet` (`Pedidos!B6:M`, `Historial!B2:M`, `_meta!A:B`) | `valueRenderOption=UNFORMATTED_VALUE`, `dateTimeRenderOption=FORMATTED_STRING`. Normalizar fechas. |
| Escribir pedido (alta/edición) | `spreadsheets.values.batchUpdate` con `valueInputOption=RAW` | Un solo request: fila + `_meta` si cambia contador. |
| Mover entre pestañas | `batchUpdate` (insertar fila destino) + `values.batchUpdate` (limpiar origen) | Preferible a `deleteRow` para evitar desplazamientos costosos; si se usa `deleteDimension`, hacerlo en el mismo batch. |
| Marcar pagado | `values.update` de `M{fila}` | Booleano. |
| Aplicar formato/Estructura | `spreadsheets.batchUpdate` | Solo en creación, reparación o migración. |
| Estado de la hoja | `spreadsheets.get` con `fields` mínimos | Para validar pestañas. |

Reglas:

- **Agrupar**: ninguna operación de negocio debe hacer más de 3 llamadas a la
  API de Google. Prohibido `setValue` por celda.
- **Leer caché**: `tenant_order_index` evita leer la hoja en cada render. Al
  escribir se actualiza la caché en la misma transacción lógica.
- **Reconciliación**: `POST /orders/sync` lee la hoja completa, valida y
  reemplaza la caché del tenant (diff para auditoría).
- **Lock por tenant** (`Redis SET lock:tenant:{id} NX PX 15000`) alrededor de
  toda escritura; si no se obtiene en ~3 s → 409 `TENANT_BUSY`.
- **Cuotas**: Google Sheets API tiene límites por proyecto (del orden de
  cientos de peticiones por minuto; confirmar valores vigentes) y por usuario.
  Diseñar para < 2 requests por acción de usuario, cachear y solicitar aumento
  de cuota en GCP cuando haya > ~50 negocios activos.
- **Errores de Google** se traducen a códigos propios: `GOOGLE_RATE_LIMITED`
  (429/backoff), `GOOGLE_AUTH_REVOKED` (401 → marcar conexión revocada),
  `SHEET_NOT_FOUND`, `SHEET_SCHEMA_INVALID`, `GOOGLE_UNAVAILABLE` (5xx).

## 7. Fechas y zona horaria

- Zona horaria de la hoja: la del negocio (se fija en `spreadsheets.create` o
  se respeta la existente y se guarda en `tenant_sheets`/tenant).
- Fechas de negocio se escriben como texto `YYYY-MM-DD` en columnas con
  formato texto (`@`). Así se evita el bug clásico de `new Date('YYYY-MM-DD')`
  (UTC) desplazando un día en `America/Santiago`.
- Al leer, si una celda llega como `Date` (hoja editada a mano), se formatea con
  la zona horaria de la hoja: `Utilities`-equivalente en Node usando
  `Intl.DateTimeFormat('en-CA', { timeZone })`.
- "Hoy" para el panel se calcula en la zona horaria del tenant.

## 8. Google Calendar (fuera del MVP)

La app actual crea eventos de entrega en Google Calendar. En el SaaS:

- Requiere scope `calendar.events` (sensible) y otro flujo de consentimiento,
  además de verificación de Google. **No entra en el MVP**: la agenda vive en
  el panel (`/agenda`).
- Camino futuro (ADR abierto): conexión opcional "Google Calendar" por tenant
  con su propio flujo OAuth, o exportación `.ics` descargable para el evento.

## 9. Lista de verificación para la Fase 0 (spike)

- [ ] Proyecto GCP creado, APIs habilitadas, pantalla de consentimiento en
      producción con `drive.file`.
- [ ] Script de prueba: genera URL, canjea código, crea hoja, escribe/lee una
      fila y `_meta`, mide latencia desde Chile.
- [ ] Confirmar que `drive.file` permite leer/escribir una hoja creada por la
      app y otra elegida por el Picker.
- [ ] Confirmar que el refresh token sigue funcionando al día siguiente (app
      publicada, no en Testing).
- [ ] Probar revocación desde la cuenta Google y detectar `invalid_grant`.
- [ ] Verificar cuotas actuales de Sheets API en la consola GCP.
