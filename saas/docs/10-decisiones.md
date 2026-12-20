# Registro de decisiones (ADR)

Cada decisión relevante queda aquí con estado: **Aceptado**, **Propuesto**
(pendiente de confirmar por el dueño del producto) o **Abierto** (sin decidir).
Las decisiones propuestas se pueden cambiar; lo importante es que el cambio
quede registrado.

| ID | Decisión | Estado |
|---|---|---|
| ADR-001 | Backend central propio en vez de Apps Script por cliente | Aceptado |
| ADR-002 | Hoja de Drive del negocio como fuente de verdad + caché en Postgres | Aceptado |
| ADR-003 | OAuth por negocio con scope `drive.file` + Google Picker | Aceptado |
| ADR-004 | Monolito modular TypeScript: Next.js + NestJS + Prisma | Aceptado |
| ADR-005 | PostgreSQL 16 + Redis 7 + BullMQ | Aceptado |
| ADR-006 | OpenWA detrás de `WhatsAppProvider`, con riesgo asumido temporalmente | Aceptado |
| ADR-007 | `Pagado` en columna oculta M de la hoja (reemplaza `PAGADOS_MAP`) | Aceptado |
| ADR-008 | Fechas de negocio como texto `YYYY-MM-DD` en la hoja | Aceptado |
| ADR-009 | Google Calendar fuera del MVP (agenda propia; `.ics` o Calendar después) | Propuesto |
| ADR-010 | Multi-tenant con base compartida y `tenant_id` | Aceptado |
| ADR-011 | Impersonación de soporte con motivo y auditoría | Aceptado |
| ADR-012 | Topología de OpenWA (instancia compartida vs contenedor por tenant) | Abierto (Fase 0) |
| ADR-013 | Proveedor de pagos (Stripe vs Mercado Pago) | Abierto |
| ADR-014 | Proveedor de correo transaccional (Resend/Postmark/SES) | Abierto |
| ADR-015 | Modo híbrido Postgres+Drive cuando crezca el volumen | Abierto |
| ADR-016 | Dominio único `pedidos.rincon-z.cl` con negocios por ruta (`/<slug>`) | Aceptado |
| ADR-017 | Despliegue en Dokploy (Docker Compose + Traefik + Let's Encrypt) | Aceptado |

---

## ADR-001 — Backend central propio

**Contexto:** la app actual copia Apps Script por cliente; no hay panel
central, ni roles, ni facturación, y cada actualización es manual.

**Decisión:** un backend central multi-tenant (API + worker) propio; los
clientes no tienen copia del código.

**Consecuencias:** una sola actualización para todos; control de cuotas y
sesiones; requiere operar servidor, base y respaldos. La app antigua se
mantiene hasta migrar.

## ADR-002 — Drive del negocio como fuente de verdad

**Contexto:** requisito del producto: los registros siguen en el Drive del
negocio. Sheets no es una base de datos transaccional.

**Decisión:** la hoja del negocio es el registro oficial; Postgres guarda un
índice cacheado (`tenant_order_index`) y el plano de control. Toda escritura
va primero a la hoja (bajo lock) y luego a la caché.

**Consecuencias:** el negocio es dueño de sus datos; la app depende de las
cuotas y latencia de Sheets API; hay que cachear y agrupar escrituras. Si el
volumen crece, evaluar ADR-015.

## ADR-003 — OAuth `drive.file` + Picker

**Contexto:** se necesita acceso al Drive de cada negocio sin pedir permisos
sobre todo su Drive.

**Decisión:** scope `drive.file` por negocio con `access_type=offline` y
`prompt=consent`; para hojas existentes, Google Picker en el frontend.

**Consecuencias:** consentimiento menos invasivo y menor exigencia de
verificación de Google; solo funciona con archivos creados por la app o
elegidos por el usuario; hay que publicar la app OAuth en producción para que
los refresh tokens no caduquen a los 7 días; documentar bloqueo en Workspace.

## ADR-004 — Monolito modular TypeScript (aceptado)

**Decisión:** Next.js (web, App Router) + NestJS (API) + Prisma + PostgreSQL;
worker Node con BullMQ. Un solo lenguaje y tipos compartidos en
`packages/shared`. `packages/*` se compilan a CommonJS para compartirse entre
NestJS, el worker y Next.js sin duplicar código.

**Alternativas descartadas:** Next.js full-stack con API routes (más simple,
pero mezcla worker/colas y crece peor); FastAPI + React (dos lenguajes).
Aceptada por el dueño (dic 2026) al iniciar la Fase 1; versiones fijadas en
`saas/package.json` (Next.js 15.5, React 19.1, NestJS 11.2, Prisma 6.19,
TypeScript 5.9, BullMQ 5.81, Zod 4.6).

**Consecuencias:** el panel web no accede a secretos: habla con la API por
rutas relativas `/api/v1` (Traefik enruta `/api` a `api:3001` en producción).
La API y el worker comparten Prisma y paquetes internos.

## ADR-005 — PostgreSQL + Redis + BullMQ (aceptado)

**Decisión:** Postgres para persistencia; Redis para locks por tenant, caché
corta y colas BullMQ. Se puede empezar con Postgres/Redis gestionados o en el
mismo VPS.

**Consecuencias:** aceptada por el dueño (dic 2026) junto con ADR-004; en la
Fase 1 ambos corren como servicios del compose en Dokploy (Postgres 16,
Redis 7 con AOF). La caché `tenant_order_index` y los locks son aceleradores:
la fuente de verdad sigue en la hoja del negocio (ADR-002). Si el VPS crece,
se puede pasar a instancias gestionadas sin cambiar el código.

## ADR-006 — OpenWA detrás de una interfaz

**Contexto:** OpenWA usa librerías no oficiales de WhatsApp; riesgo de bloqueo
y de cambios de API.

**Decisión:** integrar únicamente a través de `WhatsAppProvider`; adaptador
inicial `OpenWAProvider`; el resto del sistema no conoce OpenWA. Avisar el
riesgo en los términos del servicio.

**Consecuencias:** se puede migrar a la Cloud API oficial de Meta sin tocar
pedidos, plantillas ni panel; mientras tanto, asumir bloqueos puntuales y tener
reconexión con otro número.

## ADR-007 — `Pagado` en la columna M oculta

**Contexto:** la app actual guarda los pagados en `ScriptProperties`
(`PAGADOS_MAP`), que tiene límite de tamaño y se desincroniza al borrar o
reutilizar IDs.

**Decisión:** columna M `Pagado` (booleana) oculta en `Pedidos` e `Historial`,
dentro de la hoja del negocio.

**Consecuencias:** el dato viaja con la hoja y no tiene límite práctico; la
migración v1→v2 debe agregar la columna e importar el mapa si se puede.

## ADR-008 — Fechas como texto `YYYY-MM-DD`

**Contexto:** `new Date('YYYY-MM-DD')` interpreta UTC y en `America/Santiago`
retrocede un día; las celdas fecha de Sheets devuelven objetos `Date`.

**Decisión:** escribir fechas como texto `YYYY-MM-DD` en columnas con formato
texto; al leer, normalizar cualquier `Date`/serial con la zona horaria de la
hoja/tenant.

**Consecuencias:** se elimina el bug de desfase; las fórmulas de Sheets que
esperen fechas reales no funcionarán sobre esas columnas (aceptable).

## ADR-009 — Google Calendar fuera del MVP (propuesto)

**Contexto:** Calendar exige scope sensible (`calendar.events`) y verificación
adicional; el valor principal está en la agenda del panel.

**Decisión propuesta:** agenda propia en el panel; ofrecer exportación `.ics`
o conexión opcional de Calendar más adelante, como flujo separado por tenant.

## ADR-010 — Multi-tenant con base compartida

**Decisión:** una base Postgres con `tenant_id` en todas las tablas de
negocio; aislamiento en aplicación + tests. Base dedicada solo si un cliente
lo exige.

## ADR-011 — Impersonación auditada

**Decisión:** `platform_admin`/`support` pueden impersonar con motivo
obligatorio; la sesión impersonada registra actor real, muestra banner visible
y toda acción queda en `audit_log`.

## ADR-016 — Dominio único con negocios por ruta

**Contexto:** se dispone del dominio `rincon-z.cl` y se quiere publicar el panel
en `https://pedidos.rincon-z.cl`, con cada negocio en una ruta
(`https://pedidos.rincon-z.cl/negocio1`).

**Decisión:** un solo origen `https://pedidos.rincon-z.cl`:
- `/` → entrada/redirección; `/login`, `/onboarding`, `/invitacion/:token`.
- `/<slug>` → panel del negocio (slug `negocio1`, …).
- `/admin` → panel SaaS.
- `/api/v1` → API NestJS (proxy inverso de Traefik/Dokploy; mismo origen, sin CORS).
- Slugs reservados (`admin`, `api`, `login`, `onboarding`, …) y validación
  `a-z0-9-` (3–40), únicos; cookie de sesión host-only del dominio.
- Google OAuth: origen `https://pedidos.rincon-z.cl`; redirecciones
  `https://pedidos.rincon-z.cl/api/v1/auth/google/callback` y
  `https://pedidos.rincon-z.cl/api/v1/google/callback`.

**Consecuencias:** un solo registro DNS y un solo certificado TLS con
Traefik/Dokploy (Let's Encrypt); sin CORS en producción; enlaces de invitación
y Picker en el mismo origen. El
nombre del negocio queda visible en la URL; cambiarlo implica redirigir desde
el slug anterior (opcional). Pasar a subdominios por tenant requiere DNS y TLS
comodín y revisar cookies/redirecciones (no necesario en el MVP).

## ADR-017 — Despliegue en Dokploy

**Contexto:** ya se opera un Dokploy propio en el VPS; se quiere desplegar el
SaaS allí junto con otras aplicaciones sin administrar a mano proxy y TLS.

**Decisión:** desplegar como un servicio **Docker Compose** en Dokploy:
- Compose `saas/infra/docker-compose.prod.yml` (Fase 1) con `web`, `api`,
  `worker`, `postgres`, `redis` y `openwa`, con volúmenes nombrados.
- Traefik (incluido en Dokploy) + Let's Encrypt en la pestaña **Domains**:
  `pedidos.rincon-z.cl` `/` → `web:3000`; `pedidos.rincon-z.cl` path `/api`
  (sin strip path) → `api:3001`.
- Variables y secretos en **Environment** del compose (Dokploy las escribe en
  `.env`; el compose las referencia con `${VAR}` o `env_file: .env`).
- `postgres`, `redis` y `worker` sin dominio ni puertos publicados; OpenWA ya
  existe como servicio aparte en el mismo Dokploy (se reutiliza vía URL con
  `X-API-Key`, sin duplicarlo en el compose en el MVP); activar *Isolated
  Deployments* si la versión de Dokploy lo permite.
- Auto Deploy por webhook de Git con Watch Paths `saas/**`. Tras cambiar
  dominios de un compose hay que redeployar.
- Backups con Volume Backups de Dokploy o `pg_dump` programado; no usar bind
  mounts relativos al repo para datos.

**Consecuencias:** no se usa Caddy ni configuración manual de Nginx/Traefik;
hay que proveer Dockerfiles multi-stage para `web`, `api` y `worker` (contexto
de build: `saas/`). La guía operativa está en `infra/DOKPLOY.md`. El proveedor
del VPS y el DNS siguen siendo decisión abierta.

## Abiertas (requieren decisión del dueño)

1. **ADR-012 Topología OpenWA:** ¿una instancia multi-sesión compartida o un
   contenedor por tenant? Depende del spike de Fase 0 (aislamiento, consumo,
   persistencia). Si la instancia compartida es estable, empezar por ahí.
2. **ADR-013 Proveedor de pagos:** Stripe (internacional, fácil suscripciones)
   vs Mercado Pago (más usado en Chile, permite cobrar en CLP con medios
   locales). Decidir antes de Fase 3.
3. **ADR-014 Correo transaccional:** Resend, Postmark o Amazon SES; decidir
   antes de Fase 3.
4. **ADR-015 Modo híbrido:** disparador sugerido: más de ~100 negocios
   activos, latencia de Sheets que afecte la UX o cuotas de Sheets API
   insuficientes. Consistiría en Postgres como fuente operativa con espejo a
   la hoja del negocio.
5. **VPS y DNS:** el despliegue será en Dokploy (ADR-017); falta definir el
   proveedor del VPS y crear el registro DNS A/AAAA de `pedidos.rincon-z.cl`
   hacia la IP del servidor (Dokploy emite TLS con Let's Encrypt). El dominio y
   la estructura de rutas ya están en ADR-016.
6. **Planes y precios:** definir límites concretos de `trial`, `basico`, `pro`
   antes de Fase 3.
7. **Estructura de la hoja en clientes nuevos:** se asume esquema v2 (columnas
   B–M + `_meta`); confirmar si se quiere una hoja más "limpia" para clientes
   nuevos (sin filas 2–4 reservadas) o mantener compatibilidad total con v1.
