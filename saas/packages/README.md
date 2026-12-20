# packages/

Librerías compartidas del monorepo (compiladas a CommonJS en `dist/`):

| Carpeta | Contenido |
|---|---|
| `shared/` | Tipos, esquemas Zod, constantes de estados/eventos, utilidades de fechas y teléfonos. |
| `google-drive/` | Cliente de Sheets/Drive, esquema v2, validación, reparación, migrador v1→v2 y cifrado de tokens. |
| `whatsapp/` | Interfaz `WhatsAppProvider` y adaptador `OpenWAProvider`. |

Reglas y contratos en `../docs/02-modelo-datos.md`, `../docs/04-google-drive.md`
y `../docs/05-whatsapp-openwa.md`.
