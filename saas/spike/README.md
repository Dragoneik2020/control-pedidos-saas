# Spike de Fase 0 — Google OAuth/Sheets y OpenWA

Scripts Node **sin dependencias externas** (solo Node 24+) para validar las dos
incógnitas técnicas del SaaS antes de escribir la aplicación:

1. Que OAuth con `drive.file` + Sheets API permite crear y leer una hoja en el
   Drive del negocio, con refresh token que sobrevive al día siguiente.
2. Que OpenWA permite **dos sesiones simultáneas** con QR, envío de mensajes y
   saber si sobreviven a un reinicio (base para ADR-012).

Resultados esperados y checklist al final: `RESULTADOS.md`.

> Seguridad: todo lo que generan los scripts (tokens cifrados, hoja de estado,
> QR, logs) queda en `saas/spike/.spike/`, que está ignorado por git. No lo
> compartas ni lo subas. No ejecutes esto con la cuenta Google de un cliente
> real: usa una cuenta de prueba.

---

## 1. Preparación

```powershell
# Desde la raíz del repo
Copy-Item saas/infra/.env.example saas/.env
# Generar 3 claves aleatorias (repetir 3 veces y pegar cada salida en saas/.env)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Edita `saas/.env` y completa:

- `GOOGLE_TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, `CSRF_SECRET` (las 3 claves
  generadas; la primera debe ser de 32 bytes en base64).
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
- `GOOGLE_SPIKE_REDIRECT_URI=http://localhost:53682/callback` (ya está en el
  `.env.example`; debe coincidir con la URI registrada en Google Cloud).
- `OPENWA_BASE_URL` (host sin `/` final, p. ej. `http://localhost:8000`) y
  `OPENWA_API_KEY`.

No hace falta `npm install`: los scripts solo usan módulos nativos de Node.

---

## 2. Google Cloud (una vez)

1. Entra a https://console.cloud.google.com y crea un proyecto de pruebas
   (p. ej. `control-pedidos-saas-spike`).
2. **APIs y servicios → Biblioteca**: habilita
   - Google Sheets API
   - Google Drive API
   - Google Picker API (para la prueba posterior con hojas existentes)
3. **Pantalla de consentimiento OAuth**:
   - Tipo de usuario: **Externo**.
   - Agrega los scopes `openid`, `email`, `profile` y
     `https://www.googleapis.com/auth/drive.file`.
   - Agrega tu cuenta como usuario de prueba mientras configuras.
   - **Publica la app en Producción** (si queda en *Testing*, el refresh token
     caduca a los ~7 días). Con `drive.file` (no sensible) normalmente no
     necesitas verificación; Google puede mostrar el aviso de "app no
     verificada" → *Configuración avanzada → Ir a la app*.
   - Completa nombre de app, correo de soporte y política de privacidad (puede
     ser una URL simple).
4. **Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web**:
   - Orígenes autorizados de JavaScript: `http://localhost:3000` (no se usa en
     este spike, pero lo necesitarás después).
   - URIs de redireccionamiento autorizadas:
     `http://localhost:53682/callback`
   - Copia `client_id` y `client_secret` a `saas/.env`.
5. Opcional (Picker): crea una **API key** restringida a Google Picker API.

> ¿Otra app de Google Cloud distinta a la de la app antigua de Apps Script?
> Sí, se recomienda un proyecto GCP propio para el SaaS.

---

## 3. Prueba de Google OAuth y cifrado de tokens

```powershell
cd saas/spike
npm run google:login
```

- Abre en el navegador la URL que imprime la terminal e inicia sesión con la
  cuenta Google de prueba.
- Acepta los permisos (solo `drive.file` + perfil).
- La terminal debe mostrar: cuenta, `refresh token recibido y guardado CIFRADO`,
  `Prueba de cifrado/descifrado: OK` y el archivo `.spike/google-tokens.json`.

Comandos de verificación:

```powershell
npm run google:status    # muestra metadatos, sin secretos
npm run google:whoami    # usa el access token contra la API de Google
npm run google:refresh   # fuerza renovación con el refresh token cifrado
```

**Prueba del día siguiente (obligatoria):** al día siguiente (o tras reiniciar
el PC) ejecuta `npm run google:refresh` **sin** volver a hacer login. Debe
funcionar. Si falla con `invalid_grant`, la app OAuth probablemente quedó en
*Testing* o se revocó el acceso.

**Prueba de revocación:**

```powershell
npm run google:revoke    # revoca el token en Google
npm run google:refresh   # DEBE fallar con invalid_grant
npm run google:login     # reconecta para seguir con las pruebas
```

---

## 4. Prueba de Google Sheets (esquema v2)

```powershell
npm run sheets:create          # crea "Pedidos — Spike SaaS ..." en tu Drive
npm run sheets:write           # escribe PED-001 (batchUpdate) y sube next_order_seq
npm run sheets:read            # muestra pedidos, historial y _meta
npm run sheets:verify          # valida encabezados, _meta, IDs y contador
npm run sheets:bench -- 10     # 10 lecturas completas y latencia p95
```

Qué revisar manualmente en la hoja (se imprime la URL):

- [ ] Pestañas `Pedidos`, `Historial` y `_meta` (oculta).
- [ ] Encabezados en `Pedidos!B5:M5` y `Historial!B1:M1`; columna `M` oculta.
- [ ] Fechas `H` e `I` guardadas como texto `YYYY-MM-DD` (sin desfase de día).
- [ ] Fila 6 de `Pedidos` con `PED-001`, `Pagado` = `TRUE`, y la nota
      `=NO ES FORMULA (prueba RAW)` como texto literal (no como fórmula).
- [ ] `_meta` con `schema_version=2`, `tenant_id`, `next_order_seq=2`, etc.
- [ ] Ejecutar `npm run sheets:write` una segunda vez crea `PED-002` sin
      pisar `PED-001`.
- [ ] Con `--sheet <ID>` se puede apuntar a otra hoja; el estado se guarda en
      `.spike/sheet.json`.

Prueba opcional con hoja existente (Picker): requiere abrir el Picker en un
navegador; se probará al integrar el frontend. Por ahora basta confirmar que
`drive.file` da acceso a la hoja creada por la app.

---

## 5. Prueba de OpenWA (sesiones por QR)

Si OpenWA corre en un VPS sin puerto público, abre un túnel SSH desde tu PC:

```powershell
ssh -N -L 8000:127.0.0.1:8000 usuario@tu-vps
# y en saas/.env: OPENWA_BASE_URL=http://localhost:8000
```

Comandos:

```powershell
npm run openwa:list                              # GET /api/sessions
npm run openwa:raw -- GET /api/sessions          # explorar la API real
npm run openwa:create -- spike-1                 # POST /api/sessions {name}
npm run openwa:create -- spike-2                 # segunda sesión simultánea
npm run openwa:qr -- spike-1 --wait              # muestra QR y espera conexión
```

El QR se guarda como `.spike/qr-spike-1.png` (si viene como imagen) o como
`.spike/qr-spike-1.html` + `.txt` (si viene como código; abre el HTML en el
navegador para verlo escaneable). Escanea con WhatsApp → Dispositivos
vinculados → Vincular dispositivo.

```powershell
npm run openwa:wait -- spike-1 120               # estado hasta "connected"
npm run openwa:send -- spike-1 +56912345678 Hola desde el spike
npm run openwa:list                              # ver ambas sesiones
```

Repite `qr --wait` y `send` con `spike-2` (y un segundo teléfono si tienes).
Ambas sesiones deben coexistir conectadas y enviar desde números distintos.

**Reinicio:** reinicia el contenedor/servicio de OpenWA y luego:

```powershell
npm run openwa:list         # ¿siguen las 2 sesiones conectadas?
npm run openwa:send -- spike-1 +56912345678 Prueba tras reinicio
```

**Webhooks (si la versión los soporta):**

```powershell
npm run webhook:listen      # escucha en http://0.0.0.0:8788 y guarda .spike/webhooks.log
```

Expón el puerto con una URL pública temporal (cloudflared/ngrok) o pruébalo
desde el mismo servidor, configura el webhook en OpenWA (con `openwa:raw` o su
panel) y observa qué eventos llegan, cabeceras y si hay firma.

**Cierre y limpieza:**

```powershell
npm run openwa:logout -- spike-1
npm run openwa:delete -- spike-2
```

### Si un endpoint no existe (404/405)

OpenWA puede variar entre versiones. Todas las rutas son configurables en
`saas/.env`:

| Variable | Por defecto |
|---|---|
| `OPENWA_LIST_PATH` | `/api/sessions` |
| `OPENWA_CREATE_PATH` | `/api/sessions` (POST `{ "name": "..." }`) |
| `OPENWA_STATUS_PATH` | `/api/sessions/{id}` |
| `OPENWA_QR_PATH` | `/api/sessions/{id}/qr` |
| `OPENWA_LOGOUT_PATH` | `/api/sessions/{id}/logout` |
| `OPENWA_DELETE_PATH` | `/api/sessions/{id}` (DELETE) |
| `OPENWA_SEND_PATH` | `/api/sessions/{id}/messages/send-text` |
| `OPENWA_CHAT_ID_FORMAT` | `{phone}@c.us` (también `{plusphone}`) |
| `OPENWA_COUNTRY_CODE` | `56` |

Usa `npm run openwa:raw -- GET /ruta` (o POST/PATCH/DELETE con JSON) para
descubrir las rutas reales, y luego escríbelas en `saas/.env`.

---

## 6. Qué registrar

Al terminar, completa `saas/spike/RESULTADOS.md` con:

- Fecha, versión de OpenWA y si se usó VPS local o remoto.
- Resultados de Google: login, refresh al día siguiente, latencias de
  `sheets:bench` y `sheets:write`, cuota observada.
- Resultados de OpenWA: endpoints reales encontrados, comportamiento de 2
  sesiones, persistencia tras reinicio, formato de QR y de `chatId`, webhooks.
- Decisión preliminar de ADR-012 (instancia compartida vs contenedor por
  tenant) y cualquier ajuste a ADR-006.

---

## 7. Problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `redirect_uri_mismatch` | La URI no está registrada o el puerto cambió | Registrar `http://localhost:53682/callback` en el cliente OAuth; si cambias `GOOGLE_SPIKE_REDIRECT_URI`, registra la nueva. |
| "Google no ha verificado esta app" | App en producción sin verificación | *Configuración avanzada → Ir a la app (no seguro)*; es esperable con `drive.file`. |
| No llega `refresh_token` | Ya habías autorizado la app | Revoca en https://myaccount.google.com/permissions y repite `google:login`; confirma `prompt=consent` y `access_type=offline`. |
| `invalid_grant` al día siguiente | App en *Testing* (tokens duran ~7 días) o acceso revocado | Publicar la pantalla de consentimiento en Producción y volver a iniciar sesión. |
| `403 accessNotConfigured` | Falta habilitar la API | Habilita Google Sheets API / Drive API en el proyecto correcto. |
| `429` en Sheets | Cuota excedida | Espera, baja el número de lecturas o solicita aumento de cuota en GCP. |
| `401` de OpenWA | API Key incorrecta o ausente | Revisa `OPENWA_API_KEY` y la cabecera `X-API-Key`. |
| `404` de OpenWA | Ruta distinta según versión | Explora con `openwa:raw` y ajusta las variables `OPENWA_*_PATH`. |
| El QR no aparece | El endpoint devuelve otro formato | Ejecuta `openwa:raw -- GET /api/sessions/{id}/qr` y revisa la respuesta; ajusta `OPENWA_QR_PATH`. |
| El contenedor no persiste sesiones | Sin volumen para el estado de autenticación | Monta un volumen persistente en OpenWA y repite la prueba de reinicio. |
