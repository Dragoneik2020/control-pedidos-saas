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

## Estructura propuesta del monorepo

```text
saas/
  apps/
    web/          Next.js + TypeScript (panel del negocio en /<slug> y panel SaaS en /admin)
    api/          NestJS (API HTTP, auth, OAuth Google, acceso a Sheets, OpenWA)
    worker/       Procesos en segundo plano (BullMQ: outbox WhatsApp, sync, backups)
  packages/
    shared/       Tipos, esquemas Zod, constantes y utilidades comunes
    google-drive/ Cliente de Sheets/Drive, esquema de hoja y validaciones
    whatsapp/     Interfaz WhatsAppProvider + adaptador OpenWA
  infra/
    docker-compose.dev.yml   Postgres + Redis para desarrollo local
    .env.example
    DOKPLOY.md               Guía de despliegue en Dokploy
  docs/
```

La estructura de carpetas aún no tiene código: primero se valida la Fase 0
(ver `docs/07-roadmap.md`) y se confirman las decisiones abiertas de
`docs/10-decisiones.md`.

## Stack propuesto (pendiente de confirmar)

- TypeScript en todo el proyecto. Node 24.
- Frontend: Next.js (App Router) + React.
- Backend: NestJS + Prisma + PostgreSQL 16.
- Colas y locks: Redis 7 + BullMQ.
- Infraestructura: Dokploy en VPS (Docker Compose + Traefik + Let's Encrypt);
  dominio único `https://pedidos.rincon-z.cl` con negocios en `/<slug>`.
- WhatsApp: OpenWA detrás de la interfaz `WhatsAppProvider`.
- Pagos: Stripe o Mercado Pago (Chile) — por definir.

## Estado

- [x] Documentación base y decisiones iniciales (dominio `pedidos.rincon-z.cl` y despliegue en Dokploy).
- [ ] Fase 0: spike de Google OAuth (`drive.file`) y de sesiones QR en OpenWA.
- [ ] Fase 1: MVP del panel del negocio con datos en el Drive del negocio.
- [ ] Fase 2: sesiones WhatsApp y cola de envíos.
- [ ] Fase 3: panel SaaS, planes y facturación.
- [ ] Fase 4: migración de clientes actuales y hardening.
