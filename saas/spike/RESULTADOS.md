# Resultados del spike — Fase 0

Completar al terminar las pruebas. Una vez decidido ADR-012, actualizar
`saas/docs/10-decisiones.md`.

## Entorno

- Fecha:
- Máquina / sistema:
- Versión de Node:
- Proyecto GCP (ID):
- Estado de la app OAuth (Testing / Producción):
- OpenWA: versión / imagen / repo:
- OpenWA host: [ ] local [ ] VPS (proveedor):
- OpenWA topología probada: [ ] una instancia multi-sesión [ ] otra:

## 1. Google OAuth

- [ ] Login completado con cuenta de prueba:
- [ ] `drive.file` concedido (scopes reales):
- [ ] Refresh token recibido y guardado cifrado:
- [ ] Cifrado/descifrado roundtrip OK:
- [ ] `google:whoami` OK:
- [ ] `google:refresh` forzado OK:
- [ ] `google:refresh` al día siguiente (sin login) OK: [ ] sí [ ] no
- [ ] `google:revoke` + `google:refresh` dio `invalid_grant`: [ ] sí [ ] no
- Notas / errores encontrados:

## 2. Google Sheets (esquema v2)

- Spreadsheet ID / URL de prueba:
- [ ] `sheets:create` OK (tiempo):
- [ ] `sheets:write` OK: tiempo de escritura: ___ ms
- [ ] `sheets:verify` OK
- [ ] Segunda escritura generó `PED-002` sin pisar `PED-001`
- [ ] Columna M oculta, `_meta` oculta, fechas como texto `YYYY-MM-DD`
- [ ] Nota que empieza con `=` quedó literal (RAW)
- Latencia `sheets:bench` (10 lecturas): avg ___ ms / p95 ___ ms / max ___ ms
- Observaciones de cuotas en GCP (lecturas/escrituras por minuto):
- Notas:

## 3. OpenWA

### Endpoints reales descubiertos

| Acción | Método | Ruta | ¿Funcionó? |
|---|---|---|---|
| Listar sesiones | GET | `/api/sessions` | |
| Crear sesión | | | |
| Estado de sesión | | | |
| Obtener QR | | | |
| Enviar texto | | | |
| Logout | | | |
| Eliminar sesión | | | |
| Webhooks | | | |

Variables `OPENWA_*` ajustadas en `.env`:

### Sesiones

- [ ] `spike-1` creada y conectada por QR:
- [ ] `spike-2` creada y conectada por QR simultáneamente:
- [ ] Ambas envían mensajes desde números distintos:
- [ ] Formato real del QR: [ ] imagen base64 [ ] código [ ] URL
- [ ] Formato de `chatId` aceptado:
- [ ] `spike-1` y `spike-2` aisladas (no se cruzan mensajes):
- [ ] Tras reiniciar OpenWA, las sesiones siguen conectadas: [ ] sí [ ] no
- [ ] Tras reiniciar, el envío funciona:
- [ ] Webhooks recibidos: [ ] sí [ ] no — eventos / firma / cabeceras:
- Consumo observado (CPU/RAM por sesión):
- Tiempo de reconexión tras reinicio:
- Notas / errores:

## 4. Decisiones preliminares

- **ADR-012 Topología OpenWA:**
  - [ ] Una instancia compartida multi-sesión (si las sesiones son estables y
        el consumo es razonable).
  - [ ] Un contenedor por tenant (si hay fugas entre sesiones, inestabilidad o
        límites bajos).
  - Justificación:
- **ADR-006 (riesgo OpenWA / camino a Cloud API):** cambios o notas:
- **Ajustes al plan** (Fase 1 / Fase 2) que surgen de los resultados:
- **Bloqueos pendientes:**
