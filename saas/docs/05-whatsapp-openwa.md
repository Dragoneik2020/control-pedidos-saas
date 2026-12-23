# WhatsApp: sesiones por negocio en OpenWA

## 1. Principio

- Una **sesión de WhatsApp por negocio** (tenant) dentro de la instancia
  OpenWA del SaaS. El nombre real de la sesión lo genera el backend
  (`t-<tenantShortId>-<random>`; OpenWA solo acepta nombres alfanuméricos
  con guiones), nunca el usuario.
- El navegador **solo habla con nuestra API**; la URL, la API Key y el nombre
  real de la sesión de OpenWA no salen del backend.
- Los envíos **no se hacen en la petición HTTP**: se encolan en `wa_outbox` y
  los procesa `apps/worker`.
- Todo OpenWA vive detrás de la interfaz `WhatsAppProvider` para poder cambiar
  a WhatsApp Cloud API oficial (Meta) sin tocar pedidos.

> **Contrato verificado contra la instancia real** (sonda del 2026-12-22):
> `GET /api/sessions` devuelve `[{ id, name, status, phone, pushName,
> connectedAt, lastActive, createdAt, updatedAt, lastError, restriction,
> engineLoaded }]`; `GET /api/sessions/{id}/qr` devuelve
> `{ qrCode: "data:image/...", status }`; `POST /api/sessions` crea,
> `POST /api/sessions/{id}/start|stop|logout` controlan la sesión y
> `POST /api/sessions/{id}/messages/send-text` envía. Los webhooks usan
> `X-OpenWA-Signature: sha256=<hex>` (HMAC-SHA256 del cuerpo crudo),
> `X-OpenWA-Event` y `X-OpenWA-Idempotency-Key`, con cuerpo
> `{ event, timestamp, sessionId, idempotencyKey, deliveryId, data }`.
> `OpenWAProvider` traduce los estados (`ready`→`connected`,
> `initializing`→`creating`, `qr_ready`→`awaiting_qr`, `failed`→`error`).

## 2. Interfaz `WhatsAppProvider`

```ts
export interface WhatsAppProvider {
  listSessions(): Promise<OpenWASessionInfo[]>;
  createSession(input: { name: string }): Promise<{ providerSessionId: string }>;
  getQr(providerSessionId: string): Promise<{
    status: 'creating' | 'awaiting_qr' | 'connected' | 'disconnected' | 'error';
    qr?: { imageBase64?: string; code?: string; expiresAt?: string };
    phoneE164?: string;
  }>;
  getStatus(providerSessionId: string): Promise<SessionStatus>;
  start(providerSessionId: string): Promise<void>;
  stop(providerSessionId: string): Promise<void>;
  logout(providerSessionId: string): Promise<void>;
  deleteSession(providerSessionId: string): Promise<void>;
  sendText(providerSessionId: string, toE164: string, text: string): Promise<{
    providerMessageId?: string;
  }>;
}
```

Adaptador inicial: `OpenWAProvider` (HTTP + `X-API-Key`, `muteHttpExceptions` →
timeouts y errores tipados). Futuro: `CloudApiProvider`.

## 3. Máquina de estados de una sesión (`wa_sessions.status`)

```text
creating ──▶ awaiting_qr ──(escaneo)──▶ connected
    │              │                        │
    │              ├─(QR expira)──▶ awaiting_qr (nuevo QR)
    │              └─(timeout/error)──▶ error / disconnected
    └─(fallo crear)──▶ error
connected ──(cierre remoto / caída)──▶ disconnected ──(reconnect)──▶ awaiting_qr
cualquiera ──(tenant suspendido/baja)──▶ suspended
```

- `qr_expires_at` se guarda para no mostrar QRs vencidos.
- `phone_e164` se guarda al conectar (normalizado con el prefijo país del
  tenant; por defecto +56).
- Al suspender un tenant se cierra su sesión (`logout`) y se marca
  `suspended`; al reactivar se pide reconectar con QR.

## 4. Flujo de conexión con QR (lado backend)

1. `POST /tenants/:id/whatsapp/sessions` (owner/admin):
   - Verifica plan (`max_wa_sessions`) y que no haya una sesión activa si el
     plan es de una sola.
   - Llama a `provider.createSession({ name })`.
   - Inserta `wa_sessions(status='creating')` y luego consulta estado/QR.
   - Responde `201 { id, status }`.
2. El frontend muestra el modal QR y hace polling a
   `GET /tenants/:id/whatsapp/sessions/:sid/qr` cada 3–5 s (o SSE en el futuro).
   - Si `status=awaiting_qr` devuelve el QR (base64/imagen) y `expiresAt`.
   - Si el QR expiró, el backend pide uno nuevo al proveedor.
   - Si `status=connected` devuelve teléfono y el frontend cierra el modal.
3. Al escanear, OpenWA emite webhook (o el poll detecta `connected`):
   - `POST /internal/webhooks/openwa` valida firma/secreto + idempotencia
     (`webhook_events`), actualiza `wa_sessions`.
4. Reconectar: `POST .../reconnect` → llama a logout/reinicio de sesión en el
   proveedor y vuelve a `awaiting_qr`.
5. Desconectar: `POST .../logout`; eliminar: `DELETE` (solo owner).

**UX del QR:** instrucciones claras (WhatsApp → Dispositivos vinculados →
Vincular dispositivo), cuenta regresiva, botón "Generar nuevo QR", aviso de que
no cierre la ventana, y estado de éxito con el número conectado.

## 5. Envíos: outbox y worker

### 5.1 Encolado

Al crear un pedido (evento `nuevo`) o cambiar de estado (evento = estado
nuevo) con teléfono presente y plantilla habilitada, la API inserta en
`wa_outbox`:

- `idempotency_key` = `<tenantId>:<orderId>:<event>:<status>` para no
  duplicar si se reintenta la petición (evento `nuevo` si se crea en
  `Pendiente`; si no, el estado inicial).
- `body` ya renderizado con las variables (`{cliente}`, `{id}`, `{producto}`,
  `{cantidad}`, `{total}`, `{entrega}`).
- `to_phone_e164` normalizado (limpiar no dígitos; aplicar prefijo país del
  tenant si el número tiene largo local; guardar siempre E.164).

### 5.2 Procesamiento (BullMQ + worker)

- Cola `wa-outbox`; job por mensaje o lotes pequeños.
- Antes de enviar: comprobar estado de sesión (`connected`); si no, dejar
  `pending` con `next_attempt_at` y no gastar intentos (o marcar `cancelled`
  tras N horas).
- Límite de tasa por sesión (un envío cada `WA_SEND_INTERVAL_MS`, 1,2 s por
  defecto, con candado `SET NX PX` en Redis) y cuota mensual del plan
  (`max_wa_messages_month` en `usage_counters`).
- Reintentos con backoff + jitter (1m, 5m, 15m, 1h, 4h) hasta `max_attempts`;
  luego `dead` y visible en el panel para reintento manual. Los mensajes
  `pending` sin sesión se reprograman cada minuto sin gastar intentos y se
  cancelan a los 7 días; los de negocios `suspended`/`canceled` se cancelan.
- Registrar `provider_message_id`, `sent_at`, `attempts`, `last_error`.
- Incrementar `usage_counters.wa_messages_sent` solo al enviar con éxito.
- Idempotencia frente a caídas: marcar `processing` con `locked_at`; si el
  worker muere, un job de recuperación devuelve a `pending` los vencidos.

### 5.3 Webhooks entrantes de OpenWA

- `POST /api/v1/internal/webhooks/openwa` verifica `X-OpenWA-Signature:
  sha256=<hex>` con HMAC-SHA256 del cuerpo crudo (`rawBody: true` en Nest) y
  `OPENWA_WEBHOOK_SECRET`; en producción sin secreto responde `401`.
- Idempotencia con `webhook_events(provider, event_id)` usando
  `idempotencyKey`/`X-OpenWA-Idempotency-Key`; si un evento quedó sin
  `processedAt` se reprocesa.
- Eventos: `session.status` / `session.disconnected` actualizan
  `wa_sessions` por nombre de sesión (resolviendo `sessionId` remoto si hace
  falta); `message.*` se registran y quedan listos para respuestas/opt-out.
- Responder 2xx rápido; procesar en cola si es pesado.

## 6. Normas de teléfono y mensajes

- Normalización: quitar todo lo que no sea dígito. Si quedan 9 dígitos y no
  empieza en 0 → prefijo país del tenant (`56`). Si son 10 y empieza en 0 →
  quitar el 0 y prefijo. Si ya viene con prefijo, respetar. Guardar E.164
  (`+56...`) y enviar a OpenWA en el formato que exija (`<numero>@c.us`,
  confirmar en spike).
- Plantillas por defecto: las 5 actuales (nuevo, En Proceso, Completado,
  Entregado, Cancelado). El evento `nuevo` solo se envía en creación (no en
  ediciones); los cambios de estado solo si el estado realmente cambió.
- Si un pedido se crea ya en `Entregado`/`Cancelado`, enviar la plantilla de
  ese estado, no la de `nuevo`.
- No se envían mensajes a pedidos sin teléfono o con plantilla deshabilitada.
- Opt-out: si el negocio lo pide o un contacto responde "baja", marcar y no
  volver a enviar (implementación futura con `message.received`).

## 7. Fase 0: spike obligatorio de OpenWA

Antes de construir la integración, verificar contra la instancia real:

- [x] Versión de OpenWA y documentación/OpenAPI disponible (`/api/docs-json`).
- [x] Listar sesiones: `GET /api/sessions` con `X-API-Key`.
- [ ] Crear 2 sesiones distintas y confirmar que coexisten en una instancia.
- [x] Obtener QR de cada sesión (`GET /api/sessions/{id}/qr` → `data:` URL).
- [ ] Escanear con 2 teléfonos, confirmar estado `connected` y número.
- [x] Enviar texto con `POST /api/sessions/{id}/messages/send-text` y formato
      de `chatId` (`{phone}@c.us` por defecto).
- [x] Comprobar soporte de webhooks (URL, firma HMAC, eventos, reintentos).
- [ ] Probar reinicio del contenedor: ¿las sesiones siguen conectadas?
      (persistencia de volumen).
- [ ] Medir CPU/RAM por sesión conectada y límites prácticos por instancia.
- [ ] Definir si se usa una instancia compartida (multi-sesión) o un
      contenedor por tenant; registrar la decisión como ADR.

## 8. Despliegue de OpenWA

- **Estado actual:** OpenWA ya corre en el mismo Dokploy del SaaS como servicio
  aparte. El MVP la reutiliza (no se duplica en el compose): `OPENWA_BASE_URL`
  apunta a su URL alcanzable (idealmente HTTPS con `X-API-Key` fuerte; ver
  `infra/DOKPLOY.md` §1.1) y `OPENWA_API_KEY` solo vive en backend/worker.
  Alternativa futura: incluirlo como servicio del compose para que quede solo
  en la red interna.
- Volumen persistente para el estado de autenticación.
- `OPENWA_BASE_URL` y `OPENWA_API_KEY` solo en el entorno del backend/worker.
- Healthcheck y métricas (sesiones conectadas, errores, latencia de envío).
- Si OpenWA no aísla bien sesiones: evaluar un contenedor por tenant con
  límites de recursos, gestionado por el worker/API.
- Alertas: sesión desconectada > 5 min, cola `pending` creciente, tasa de
  `failed` alta.

## 9. Riesgos y camino a la API oficial

- OpenWA se apoya en librerías no oficiales de WhatsApp: **riesgo de bloqueo
  del número y de incumplimiento de términos**. Un SaaS comercial debe
  informarlo en los términos del servicio y ofrecer reconexión con otro número.
- Mitigación de producto: planes con límite de mensajes, buena reputación de
  envío, no enviar spam, mensajes transaccionales.
- Migración futura: implementar `CloudApiProvider` (WhatsApp Business Cloud
  API de Meta) con número verificado, plantillas aprobadas y webhooks propios.
  El outbox, las plantillas y el panel no cambian; solo el adaptador y el
  onboarding de WhatsApp (número dedicado + verificación de Meta).
- Registrar en ADR cuando se decida migrar (criterio: > X negocios pagando o
  bloqueos frecuentes).
