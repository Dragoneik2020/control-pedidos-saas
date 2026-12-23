# Migración de clientes actuales (Apps Script → SaaS)

## 1. Punto de partida

La app actual usa, por cada negocio, una hoja de Google con:

- Pestaña **Pedidos**: título en fila 1, encabezados en fila 5
  (`B5:L5` = ID, Cliente, Teléfono, Producto, Cantidad, Monto, Fecha Pedido,
  Fecha Entrega, Estado, Prioridad, Notas) y datos desde la fila 6 en `B:L`.
- Pestaña **Historial**: encabezados en fila 1 (`B1:L1`) y datos desde la
  fila 2 en `B:L`.
- Marca de **Pagado** guardada fuera de la hoja, en `ScriptProperties`
  (`PAGADOS_MAP`) del Apps Script de cada cliente (v87).
- Estados internos: `Pendiente`, `En Proceso`, `Completado`, `Entregado`,
  `Cancelado`.
- La app antigua se actualizaba con `admin/consola.js` y se registra en
  `admin/clientes.json`.

## 2. Esquema destino (v2)

Resumen (detalle en `docs/02-modelo-datos.md`):

- Columna **M = Pagado** (booleana, oculta) en `Pedidos` e `Historial`.
- Fechas (`H`, `I`) como texto `YYYY-MM-DD` con formato de celda texto.
- Pestaña oculta **`_meta`** con `schema_version=2`, `tenant_id`,
  `next_order_seq`, `installed_at`, `app`.
- Sin cambios en filas ni en las columnas B–L existentes.

La migración **no borra ni reordena filas**: solo agrega la columna M, normaliza
fechas y crea `_meta`.

## 3. Procedimiento de migración de una hoja v1

1. **Respaldo previo obligatorio:** `files.copy` en el Drive del negocio con
   nombre `Pedidos — respaldo pre-migración YYYY-MM-DD`. Guardar el ID de la
   copia en `audit_log.metadata`.
2. **Leer** `Pedidos!B5:L`, `Pedidos!B6:L`, `Historial!B1:L`, `Historial!B2:L`
   con `valueRenderOption=UNFORMATTED_VALUE` y
   `dateTimeRenderOption=SERIAL_NUMBER`. Las fechas llegan como número de serie
   de Sheets; convertirlas a `YYYY-MM-DD` usando la zona horaria de la hoja
   (época 1899-12-30).
3. **Escribir encabezado M** en `Pedidos!M5` e `Historial!M1` = `Pagado`.
4. **Valores de pagado:** si se exportó `PAGADOS_MAP`, escribir `TRUE` en `M`
   de las filas cuyo ID figure en el mapa (en ambas pestañas). Si no se pudo
   exportar, dejar `FALSE` y avisar al negocio que debe marcar manualmente los
   pagados (no inventar datos).
5. **Convertir fechas existentes:** escribir `H` e `I` como texto
   `YYYY-MM-DD` (con `RAW`) y aplicar formato `@` a las columnas de datos.
6. **Crear `_meta`** (hoja oculta) con:
   - `schema_version = 2`
   - `tenant_id` = UUID del tenant en el SaaS
   - `next_order_seq` = máximo número de `PED-(\d+)` en Pedidos e Historial + 1
     (si no hay IDs numéricos, `1`)
   - `installed_at`, `app = control-pedidos-saas`
7. **Ocultar columna M** (dimensión COLUMNS índice 12) y congelar filas
   (Pedidos 5, Historial 1). No tocar el título combinado existente si ya está.
8. **Validación:** mismo número de filas con ID antes y después, mismos
   importes y estados, muestra de 20 filas comparada campo a campo. Si algo no
   coincide, no marcar `ok`: restaurar/avisar.
9. Registrar en `audit_log` (acción `sheet.migrated_v1_v2`) y en
   `tenant_sheets` (`schema_version=2`, `status=ok`).

El migrador vive en `packages/google-drive` como
`TenantSheetsClient.migrateV1ToV2({ spreadsheetId, tenantId, pagadosMap?, dryRun? })`,
construido sobre la función pura `buildV1MigrationPlan`. Crea la copia de
respaldo con `drive.files.copy` antes de cualquier escritura y devuelve
`{ ok, backupId, backupUrl, plan, errors }`. En `dryRun: true` solo devuelve
el plan (no crea respaldo ni escribe). Pruebas en
`packages/google-drive/test/migrate-v1-v2.test.ts`.

## 4. Exportar `PAGADOS_MAP` de los clientes actuales

Herramientas en `saas/tools/migracion/`:

1. Pegar `exportar-pagados.gs` en el editor de Apps Script del negocio y
   ejecutar `exportarPagadosParaMigracion()` (no modifica la hoja ni las
   propiedades). Copiar el JSON del visor de registros a un archivo, p.. ej.
   `pagados-<negocio>.json`.
2. Normalizar y validar los IDs antes de migrar:

   ```sh
   node saas/tools/migracion/importar-pagados.mjs pagados-<negocio>.json > pagados-map.json
   ```

   El script descarta claves que no sean `PED-###` y valores distintos de
   `true`, y escribe un objeto `{ "PED-001": true }` listo para pasar como
   `pagadosMap` a `migrateV1ToV2`. Si el archivo contiene `{ ids: [...] }`
   o un arreglo de IDs también lo acepta.

Opciones, de mejor a peor:

1. Añadir temporalmente a la app antigua una función de menú
   **"Exportar pagados"** que lea `PAGADOS_MAP` y muestre/descargue el JSON; el
   cliente o tú la ejecutan y entregan el archivo (se importa en la migración).
2. Si tienes acceso al proyecto Apps Script del cliente (editor en
   `admin/clientes.json`), ejecutar esa función desde el editor con la cuenta
   adecuada (las propiedades son por proyecto, no accesibles vía clasp sin
   ejecutar código).
3. Último recurso: preguntar al negocio qué pedidos están pagados y marcarlos
   en el panel tras migrar.

Para clientes nuevos no aplica: la marca vive en la columna M desde el inicio.

## 5. Alta del cliente en el SaaS

Por cada cliente de `admin/clientes.json`:

1. Crear tenant (`POST /tenants`), plan según acuerdo, invitar al dueño.
2. El dueño inicia sesión con su cuenta Google y conecta Drive (OAuth
   `drive.file`).
3. Vincular la hoja existente desde **Configuración → Google Drive → Vincular hoja
   existente** (enlace o ID). El backend detecta v1 y la migra a v2 creando antes
   el respaldo; si ya es v2 solo la valida. Se pueden pegar los IDs pagados
   exportados para conservarlos.
4. Verificar pedidos activos, historial, agenda y totales contra la app
   antigua.
5. Conectar WhatsApp con QR en el SaaS y probar un mensaje de prueba.
6. Configurar etiquetas y plantillas (se pueden copiar de la app vieja).

## 6. Corte y rollback

- **Corte:** durante unos días la app antigua queda en solo lectura (no
  eliminar el deployment todavía) mientras el negocio opera en el SaaS. No usar
  ambas para escribir (riesgo de desincronización).
- **Rollback:** la hoja v2 sigue teniendo las columnas B–L que la app antigua
  entiende (las columnas extra y `_meta` se ignoran); si algo falla, se puede
  volver a apuntar el cliente a su app antigua o a la copia de respaldo previa
  a la migración.
- **Archivo:** cuando el cliente esté estable en el SaaS, archivar su
  deployment/apps script y quitarlo de `admin/clientes.json` (o marcarlo
  `migrado`).
- La carpeta `saas/` no modifica nada de la app antigua hasta que se ejecute
  una migración explícita.

## 7. Lista de verificación por cliente migrado

- [ ] Copia de respaldo creada y registrada.
- [ ] Encabezado M y columna oculta en ambas pestañas.
- [ ] Pagados importados o decisión registrada de marcarlos después.
- [ ] Fechas normalizadas a texto `YYYY-MM-DD` y verificadas (sin desplazamiento
      de día).
- [ ] `_meta` creada con `schema_version=2`, `tenant_id` y `next_order_seq`.
- [ ] Conteos, sumas y muestra de filas coinciden con la app antigua.
- [ ] `tenant_sheets.status = ok` y `last_synced_at` actualizado.
- [ ] WhatsApp conectado y mensaje de prueba recibido.
- [ ] App antigua en solo lectura y luego archivada.
