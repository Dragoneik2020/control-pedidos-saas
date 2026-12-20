# Control de Pedidos — SaaS multi-negocio

Proyecto nuevo: SaaS de gestión de pedidos con panel de administración central,
un panel por negocio, datos en el Google Drive de cada negocio y sesiones de
WhatsApp por negocio en OpenWA.

> La app antigua de Apps Script (`app-script/`, `plantilla/`, `admin/`, `local-test/`)
> se mantiene intacta mientras se construye este proyecto. La migración de clientes
> actuales se describe en `docs/09-migracion.md`.

## Documentación

| Documento | Contenido |
|---|---|
| `docs/00-constitucion.md` | Reglas inviolables del proyecto. |
| `docs/01-arquitectura.md` | Componentes, flujos y despliegue. |
| `docs/02-modelo-datos.md` | Tablas de Postgres y esquema de la hoja del negocio. |
| `docs/03-api.md` | Convenciones y contratos de la API. |
| `docs/04-google-drive.md` | OAuth, tokens, Google Picker y Sheets API. |
| `docs/05-whatsapp-openwa.md` | Sesiones QR, webhooks y cola de envíos. |
| `docs/06-paneles.md` | Pantallas y roles del panel SaaS y del panel del negocio. |
| `docs/07-roadmap.md` | Fases, tareas y criterios de salida. |
| `docs/08-seguridad-operacion.md` | Amenazas, controles, backups y monitoreo. |
| `docs/09-migracion.md` | Cómo pasar los clientes actuales de Apps Script. |
| `docs/10-decisiones.md` | ADRs y decisiones abiertas. |
| `infra/DOKPLOY.md` | Despliegue en Dokploy: compose, dominios, variables y backups. |

## Estructura del monorepo

```text
saas/
  apps/
    web/          Next.js + TypeScript (panel del negocio en /<slug> y panel SaaS en /admin)
    api/          NestJS (API HTTP, auth, OAuth Google, acceso a Sheets, OpenWA)
    worker/       Procesos en segundo plano (BullMQ: outbox WhatsApp, sync, backups)
  packages/
    shared/       Tipos, esquemas Zod, constantes y utilidades comunes
    google-drive/ Cliente de Sheets/Drive, esquema de hoja, cifrado de tokens y validaciones
    whatsapp/     Interfaz WhatsAppProvider + adaptador OpenWA
  infra/
    docker/                    Dockerfiles de web, api y worker
    docker-compose.dev.yml     Postgres + Redis para desarrollo local
    docker-compose.prod.yml    Compose de producción para Dokploy
    .env.example               Plantilla de variables para desarrollo
    .env.production.example    Plantilla de variables para Dokploy
    DOKPLOY.md                 Guía de despliegue en Dokploy
  docs/
```

Comandos principales (desde `saas/`):

```bash
npm install
npm run build          # compila paquetes y apps
npm run typecheck
npm test               # pruebas unitarias (vitest)
npm run db:generate    # genera Prisma Client
npm run db:migrate     # aplica migraciones (requiere Postgres)
npm run db:seed        # crea planes trial/basico/pro
```

## Stack (ADR-004 y ADR-005 aceptados)

- TypeScript en todo el proyecto. Node 24.
- Frontend: Next.js 15 (App Router) + React 19.
- Backend: NestJS 11 + Prisma 6 + PostgreSQL 16.
- Colas y locks: Redis 7 + BullMQ.
- Infraestructura: Dokploy en VPS (Docker Compose + Traefik + Let's Encrypt);
  dominio único `https://pedidos.rincon-z.cl` con negocios en `/<slug>`.
- WhatsApp: OpenWA detrás de la interfaz `WhatsAppProvider`.
- Pagos: Stripe o Mercado Pago (Chile) — por definir (ADR-013).

## Estado

- [x] Documentación base y decisiones iniciales (dominio `pedidos.rincon-z.cl` y despliegue en Dokploy).
- [x] Fase 1 (en curso): monorepo, paquetes `shared`/`google-drive`/`whatsapp`, API con health checks y migración inicial, worker BullMQ, páginas iniciales del panel y compose de Dokploy.
- [ ] Fase 0: spike de Google OAuth (`drive.file`) y de sesiones QR en OpenWA (pendiente de `OPENWA_API_KEY` y URIs de redirección).
- [ ] Fase 1 (resto): login Google, conexión Drive, pedidos, agenda y configuración.
- [ ] Fase 2: sesiones WhatsApp y cola de envíos.
- [ ] Fase 3: panel SaaS, planes y facturación.
- [ ] Fase 4: migración de clientes actuales y hardening.
