# apps/

Aplicaciones del monorepo (se crean en la Fase 1, tareas T-101 a T-104):

| Carpeta | Stack previsto | Rol |
|---|---|---|
| `web/` | Next.js + TypeScript | Panel del negocio (`/<slug>`, ej. `/negocio1`) y panel SaaS (`/admin`). |
| `api/` | NestJS + Prisma + Zod | API REST `/api/v1`, auth, OAuth Google, Sheets, OpenWA, webhooks. |
| `worker/` | Node + BullMQ | Cola `wa-outbox`, reintentos, sincronizaciones y respaldos. |

Aún no hay código aquí: primero se ejecuta la Fase 0 (spike de Google OAuth y
OpenWA) descrita en `../docs/07-roadmap.md`.
