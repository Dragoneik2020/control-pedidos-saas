# Despliegue en Dokploy

Guía operativa para publicar el SaaS en el Dokploy propio (ADR-017), con
dominio único `https://pedidos.rincon-z.cl` y cada negocio en
`https://pedidos.rincon-z.cl/<slug>` (ADR-016).

> El compose de producción (`docker-compose.prod.yml`), los Dockerfiles
> (`docker/Dockerfile.{web,api,worker}`) y la plantilla de variables
> (`.env.production.example`) ya están en la Fase 1 (tarea `T-114`). Esta guía
> fija cómo se configura todo en Dokploy para que el compose nazca con la
> forma correcta.

## 1. Topología

```text
Internet (HTTPS :443)
        │
   Traefik (Dokploy)  ── Let's Encrypt
        │
        ├── pedidos.rincon-z.cl /        ──▶ web:3000   (Next.js)
        ├── pedidos.rincon-z.cl /api/*   ──▶ api:3001   (NestJS)
        │                                        │
        │                          red interna del compose SaaS
        │                     ┌──────────────┬───┴──────────┬──────────────┐
        │                     ▼              ▼              ▼              ▼
        │                  api:3001       worker       postgres:5432   redis:6379
        │                     │              │
        │                     └──────┬───────┘
        │                            ▼
        │              OpenWA (ya corre en el mismo Dokploy;
        │              se consume por https://openwa.rincon-z.cl con X-API-Key
        │              o por red interna si se integra al compose en Fase 2)
```

- Solo `web` y `api` (y OpenWA si tiene dominio) reciben tráfico de Traefik.
  `worker`, `postgres` y `redis` **no** tienen dominio ni puertos publicados.
- **OpenWA ya está desplegado** como servicio aparte en el mismo Dokploy: el
  compose del SaaS no lo duplica en el MVP. `OPENWA_BASE_URL` y
  `OPENWA_API_KEY` solo viven en el entorno de `api` y `worker`.

### 1.1 OpenWA existente en el mismo Dokploy

- **Fase 0 (spike):** usar la instancia actual. Desde el PC de desarrollo debe
  ser alcanzable: lo más simple es darle un dominio en Dokploy (p. ej.
  `openwa.rincon-z.cl` con HTTPS Let's Encrypt) y poner en `saas/.env`:
  `OPENWA_BASE_URL=https://openwa.rincon-z.cl` y `OPENWA_API_KEY=<clave>`.
  Alternativa sin exponerlo: publicar su puerto solo en `127.0.0.1` y abrir un
  túnel SSH (`ssh -N -L 8000:127.0.0.1:8000 usuario@vps`).
- **Producción (Fase 2):** dos opciones, a decidir con el resultado del spike:
  - **A. OpenWA como servicio aparte con dominio HTTPS** y `X-API-Key` fuerte;
    restringir el acceso (middleware/allowlist o Cloudflare Access) porque solo
    lo llaman `api`/`worker` desde el VPS. `OPENWA_BASE_URL` = su URL.
  - **B. Integrar OpenWA al compose del SaaS** como servicio `openwa`
    (volumen migrado, sin dominio, solo en la red interna).
- Con **Isolated Deployments** activado en el compose del SaaS, otro proyecto
  de Dokploy (OpenWA) no se resuelve por nombre de servicio: usar su dominio
  HTTPS o compartir red explícitamente.
- Webhooks de OpenWA (si existen): `https://pedidos.rincon-z.cl/api/v1/webhooks/openwa`
  a través de Traefik.
- No dejar nunca OpenWA sin API Key ni con una clave débil; rotarla si se
  sospecha exposición.

## 2. Requisitos previos

- [ ] Dokploy funcionando en el VPS (Traefik con entrypoints `web` y
      `websecure` activos, que es lo predeterminado).
- [ ] DNS: registro `A` (y `AAAA` si hay IPv6) de `pedidos.rincon-z.cl` →
      IP pública del VPS. Verificar propagación antes de activar HTTPS.
- [ ] Puertos `80` y `443` abiertos en el firewall del VPS.
- [ ] Repositorio Git accesible desde Dokploy (GitHub/GitLab/Bitbucket o Git
      público/privado con credenciales configuradas en Dokploy).
- [ ] Proyecto GCP con OAuth y Picker listos para producción (ver
      `docs/04-google-drive.md`), con origen y redirecciones de
      `https://pedidos.rincon-z.cl`.
- [ ] Instancia de OpenWA decidida en Fase 0 (imagen, volumen y puerto).

## 3. Crear el servicio en Dokploy

1. **Project** → crear proyecto `control-pedidos-saas` (entorno
   `production`).
2. **Create Service** → **Docker Compose** → conectar el repositorio y la rama
   (p. ej. `main`).
3. **General / Source**:
   - Compose Path: `saas/infra/docker-compose.prod.yml`.
   - Watch Paths: `saas/**` (evita redeploys por cambios en la app antigua de
     Apps Script).
   - Auto Deploy: activar si se quiere desplegar al hacer push. Recomendado en VPS chico: desplegar cuando el workflow `Build SaaS images` ya haya publicado las imagenes en GHCR (el compose hace pull, no build).
   - Si la version de Dokploy lo ofrece, activar **Isolated Deployments** para que la red del compose no se comparta con otras apps del VPS.
   - **Imagenes (recomendado para VPS chicos):** `saas/infra/docker-compose.prod.yml` usa `ghcr.io/dragoneik2020/control-pedidos-saas-{api,web,worker}:latest`, publicadas por `.github/workflows/build-saas-images.yml`. Asi el VPS solo hace pull y no compila Next/Nest. Para compilar en la maquina, usar `docker-compose.prod.yml` + `docker-compose.build.yml`. Si el paquete GHCR es privado, configurar registry auth en Dokploy o hacerlo publico.

4. **Environment**: pegar las variables de `saas/infra/.env.production.example`
   (misma lista que `.env.example`, con valores de producción) con valores reales:
   - `NODE_ENV=production`, `APP_URL` y `API_URL` =
     `https://pedidos.rincon-z.cl`.
   - `API_INTERNAL_URL=http://api:3001` (el compose ya lo fija en `web`).
   - `DATABASE_URL` con host `postgres` y `REDIS_URL` con host `redis`.
     También `POSTGRES_USER`, `POSTGRES_PASSWORD` y `POSTGRES_DB` para el
     servicio `postgres` (misma contraseña que en `DATABASE_URL`).
   - Claves aleatorias: `SESSION_SECRET`, `CSRF_SECRET`,
     `GOOGLE_TOKEN_ENCRYPTION_KEY` (32 bytes en base64).
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
     `GOOGLE_REDIRECT_URI_LOGIN=https://pedidos.rincon-z.cl/api/v1/auth/google/callback`,
     `GOOGLE_REDIRECT_URI_DRIVE=https://pedidos.rincon-z.cl/api/v1/google/callback`,
     `GOOGLE_PICKER_API_KEY`, `GOOGLE_PROJECT_NUMBER`.
   - `PLATFORM_ADMIN_EMAILS`: correo(s) del dueño separados por coma para el
     rol `platform_admin` al iniciar sesión.
   - `OPENWA_BASE_URL`, `OPENWA_API_KEY`, `OPENWA_WEBHOOK_SECRET` (si aplica).
   - Proveedor de pagos y correo cuando se definan (ADR-013/014).
   - Importante: Dokploy guarda esto en un `.env` junto al compose, pero
     **no lo inyecta solo en los contenedores**: el compose debe usar
     `env_file: [.env]` o referenciar `${VAR}` en cada servicio. El
     `docker-compose.prod.yml` usa `env_file: [.env]` en `api` y `worker`
     (sin exponer secretos de backend al contenedor `web`), `${POSTGRES_*}`
     en `postgres` y solo `APP_URL`/`API_URL` en `web`.
5. **Domains** → agregar dos entradas:

| Host | Path | Strip Path | Internal Path | Servicio | Container Port | HTTPS |
|---|---|---|---|---|---|---|
| `pedidos.rincon-z.cl` | `/` (vacío) | No | vacío | `web` | `3000` | Sí, Let's Encrypt |
| `pedidos.rincon-z.cl` | `/api` | No | vacío | `api` | `3001` | Sí, Let's Encrypt |

   - El path `/api` **no** se recorta: la API recibe `/api/v1/...` tal cual
     (prefijo global de NestJS) y Traefik prioriza la regla más larga
     (`/api` gana sobre `/`).
   - No agregar dominios para `postgres`, `redis`, `openwa` ni `worker`.
   - En Docker Compose, los cambios de dominios requieren **redeploy** para que
     Dokploy regenere las etiquetas de Traefik.
6. **Deploy** y revisar logs de construcción de cada servicio.

## 4. Volúmenes y backups

- Usar **volúmenes nombrados** para `postgres`, `redis` y `openwa` (permiten
  Volume Backups de Dokploy y sobreviven a redeploys). Evitar bind mounts
  relativos al repo (`./datos`): Dokploy limpia el directorio en cada
  despliegue; si se necesita un archivo de configuración, usar **Advanced →
  Mounts** o `../files`.
- Backups de Postgres:
  - Opción A: **Volume Backups** de Dokploy hacia un destino S3 compatible.
  - Opción B: **Schedule Jobs** con `pg_dump` cifrado hacia almacenamiento
    externo.
  - Complementar con copia periódica de las hojas de cada negocio vía Sheets
    API (ver `docs/08-seguridad-operacion.md`).
- Probar al menos una restauración antes de la Fase 4.

## 5. Configuración de Google Cloud para producción

En el cliente OAuth web del proyecto GCP del SaaS:

- **Orígenes autorizados de JavaScript**:
  `https://pedidos.rincon-z.cl` (mantener `http://localhost:3000` para dev).
- **URIs de redireccionamiento autorizados**:
  - `https://pedidos.rincon-z.cl/api/v1/auth/google/callback`
  - `https://pedidos.rincon-z.cl/api/v1/google/callback`
  - `http://localhost:3001/api/v1/auth/google/callback` (dev)
  - `http://localhost:3001/api/v1/google/callback` (dev)
  - `http://localhost:53682/callback` (spike Fase 0)
- **API key de Picker**: restringida a Google Picker API y al referente
  `https://pedidos.rincon-z.cl/*`.
- Pantalla de consentimiento en **Producción** (no *Testing*).

## 6. Verificación tras el despliegue

```text
GET https://pedidos.rincon-z.cl/                     -> carga el panel (login o redirección)
GET https://pedidos.rincon-z.cl/api/v1/healthz       -> 200 de la API
GET https://pedidos.rincon-z.cl/api/v1/readyz        -> 200 (Postgres y Redis OK)
GET https://pedidos.rincon-z.cl/negocio-inexistente  -> 404
```

- [ ] Certificado Let's Encrypt emitido para `pedidos.rincon-z.cl` y
      redirección HTTP → HTTPS activa.
- [ ] Login con Google completa el callback por
      `https://pedidos.rincon-z.cl/api/v1/auth/google/callback`.
- [ ] Crear negocio de prueba → `/negocio-prueba` funciona; crear pedido y
      verlo en la hoja del Drive de prueba.
- [ ] `postgres`, `redis` y `openwa` no responden desde Internet (solo por la
      red del compose).
- [ ] Backup manual de Postgres ejecutado y visible en el destino configurado.

## 7. Notas y problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| 404 en `/api/v1/...` | Falta el dominio con path `/api` o se añadió strip path | Agregar la entrada de dominio con path `/api`, sin strip path, puerto 3001; redeployar. |
| El dominio nuevo no enruta | Dokploy solo aplica cambios de dominios en Compose al desplegar | Ejecutar Redeploy. |
| Variables vacías dentro del contenedor | Dokploy no inyecta el `.env` automáticamente | Usar `env_file: [.env]` o `${VAR}` en cada servicio del compose. |
| Certificado no emitido | DNS no apunta al VPS o puerto 80/443 cerrado | Revisar DNS/firewall y logs de Traefik en Dokploy; volver a desplegar. |
| `redirect_uri_mismatch` en Google | URI de producción no registrada | Agregar `https://pedidos.rincon-z.cl/api/v1/...` en el cliente OAuth. |
| Un servicio del compose choca con otra app (`api`, `db`) | Red compartida `dokploy-network` | Activar **Isolated Deployments** o renombrar servicios; mantener solo `web` y `api` expuestos. |
| Datos perdidos tras redeploy | Bind mount a ruta del repo | Usar volúmenes nombrados y respaldarlos. |
