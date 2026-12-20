# apps/

Aplicaciones del monorepo (Fase 1; ver tareas T-101 a T-114):

| Carpeta | Stack | Rol |
|---|---|---|
| `web/` | Next.js 15 + React 19 + TypeScript | Panel del negocio (`/<slug>`, ej. `/negocio1`) y panel SaaS (`/admin`). |
| `api/` | NestJS 11 + Prisma 6 + Zod | API REST `/api/v1`, auth, OAuth Google, Sheets, OpenWA, webhooks. |
| `worker/` | Node + BullMQ | Cola `wa-outbox`, reintentos, sincronizaciones y respaldos. |

Estado actual: esqueleto de Fase 1 con health checks (`/api/v1/healthz`,
`/api/v1/readyz`), migración inicial de Postgres + seed de planes, páginas
iniciales del panel y worker suscrito a la cola `wa-outbox`. La lógica de
negocio (login Google, Drive, pedidos, WhatsApp) se agrega en las tareas
siguientes de `../docs/07-roadmap.md`.
