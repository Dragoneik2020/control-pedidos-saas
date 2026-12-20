# Arquitectura

## 1. Contexto

El SaaS permite a varios negocios (tenants) gestionar pedidos desde una app
web móvil. Cada negocio mantiene sus registros en una hoja de Google Sheets de
**su propio Drive**, conectada mediante OAuth. El equipo del SaaS administra
clientes, planes y sesiones desde un panel central. Cada negocio puede vincular
su WhatsApp escaneando un QR en una sesión propia dentro de la instancia de
OpenWA del SaaS.

Lo que cambia respecto de la app actual:

- Ya no hay una copia de Apps Script por cliente.
- Un backend central es dueño de la lógica, la autenticación y la integración.
- Google Sheets/Drive pasa a ser el almacén de datos del negocio, accedido por
  API con el token OAuth del negocio.

## 2. Vista de componentes

```text
                         Internet (HTTPS)
                                │
                    ┌───────────▼────────────┐
                    │ Traefik (Dokploy)      │
                    └───────┬────────┬───────┘
                            │        │
               ┌────────────▼──┐  ┌──▼─────────────┐
               │ apps/web      │  │ apps/api       │
               │ Next.js       │─▶│ NestJS         │
               │ /<slug>       │  │ REST /api/v1   │
               │ /admin (SaaS) │  │ OAuth, webhooks│
               └───────────────┘  └──┬──────┬──────┘
                                     │      │
                 ┌───────────────────┘      └─────────────────┐
                 ▼                                            ▼
      ┌─────────────────────┐                     ┌────────────────────┐
      │ PostgreSQL 16       │                     │ Redis 7            │
      │ plano de control +  │                     │ locks por tenant,  │
      │ caché de pedidos    │                     │ caché corta, colas │
      └──────────┬──────────┘                     └─────────┬──────────┘
                 │                                          │
                 │                              ┌───────────▼──────────┐
                 │                              │ apps/worker          │
                 │                              │ BullMQ: outbox WSP,  │
                 │                              │ sync, backups        │
                 │                              └─────┬──────────┬─────┘
                 │                                    │          │
                 ▼                                    ▼          ▼
     ┌────────────────────────┐         ┌──────────────────┐  ┌─────────────────┐
     │ Google APIs            │         │ OpenWA (red      │  │ Proveedor pagos │
     │ OAuth, Sheets, Picker  │         │ privada, 1 sesión│  │ Stripe/MercadoPago│
     │ (Drive de cada negocio)│         │ por negocio)     │  └─────────────────┘
     └────────────────────────┘         └──────────────────┘
```

### Responsabilidades

| Componente | Hace | No hace |
|---|---|---|
| `apps/web` | Interfaz de negocio y de administración; consume la API. | No habla con Google ni OpenWA directamente. |
| `apps/api` | Auth, RBAC, validación, OAuth Google, lectura/escritura de hojas, gestión de sesiones WhatsApp, webhooks, reglas de plan. | No envía mensajes en la petición HTTP (encola). |
| `apps/worker` | Procesa la cola `wa_outbox`, reintentos, sincronizaciones programadas, copias de seguridad. | No atiende HTTP público. |
| `packages/google-drive` | Cliente de Sheets/Drive, esquema de hoja v2, validación y reparación. | No conoce HTTP ni sesiones. |
| `packages/whatsapp` | Interfaz `WhatsAppProvider` + adaptador `OpenWAProvider`. | No conoce pedidos ni tenants. |
| PostgreSQL | Control plane y caché indexada. | No es fuente de verdad de pedidos. |
| Redis | Locks, caché corta, colas BullMQ. | No guarda datos permanentes. |
| OpenWA | Mantiene sesiones de WhatsApp y entrega mensajes. | No es accesible desde Internet público. |

## 3. Multi-tenancy

- Modelo: **una base de datos compartida con columna `tenant_id`** en todas las
  tablas de negocio. Simple, barato y suficiente para cientos de negocios.
- El acceso se valida en dos capas:
  1. Guard de autenticación + guard de membresía (`MembershipGuard`) que
     comprueba `users ↔ memberships ↔ tenant` en cada request.
  2. Repositorios que siempre reciben `tenantId` y lo incluyen en `WHERE`.
- Pruebas obligatorias de fuga entre tenants en los endpoints principales.
- Cuando un tenant crece mucho (o un cliente exige base dedicada) se puede
  migrar a esquema/base propia; no se diseña para eso ahora.

## 4. Roles y permisos

| Rol | Ámbito | Puede |
|---|---|---|
| `platform_admin` | SaaS | Todo el panel SaaS: tenants, planes, suspender, impersonar, auditoría. |
| `platform_support` | SaaS | Ver tenants y estado; impersonar con motivo; no cambia planes ni facturación. |
| `owner` | Negocio | Todo en su negocio, equipo, conexiones Google/WhatsApp, facturación y baja. |
| `admin` | Negocio | Pedidos, agenda, configuración y equipo (no facturación ni conexión Drive). |
| `operator` | Negocio | Crear/editar pedidos y cambiar estados. No configuración ni conexiones. |

La matriz detallada de permisos está en `docs/06-paneles.md`.

## 5. Flujos clave

### 5.1 Login y onboarding de un negocio

1. El usuario inicia sesión con Google (OIDC: `openid email profile`). Se
   crea/actualiza `users` y se abre sesión propia (cookie HttpOnly + token en
   Postgres).
2. Si no pertenece a ningún negocio, ve la pantalla "Crear mi negocio".
   Se crea `tenant` (estado `trial`, plan de prueba) y `membership(owner)`.
3. Asistente de configuración:
   - **Google Drive:** botón "Conectar mi Drive" → OAuth con `drive.file` +
     `offline`. Luego "Crear hoja nueva" o "Elegir hoja existente" (Picker).
     El backend instala/valida el esquema v2 y guarda `google_connections` y
     `tenant_sheets`.
   - **WhatsApp:** "Conectar WhatsApp" → crea sesión en OpenWA y muestra el QR.
   - **Datos del negocio:** nombre, teléfono, país (prefijo), plantillas.
4. Al completar, el tenant pasa a `active` (o sigue en `trial` con límites).

### 5.2 Crear un pedido

```text
Web ──POST /tenants/:id/orders──▶ API
  API: valida sesión, membresía, rol, plan y payload (Zod)
  API: toma lock Redis lock:tenant:{id} (TTL corto, espera máxima acotada)
  API: lee _meta (schema_version, next_order_seq) de la hoja
  API: escribe fila en Pedidos (batchUpdate: B..M) y actualiza _meta
  API: actualiza caché tenant_order_index + usage_counters
  API: encola wa_outbox si hay plantilla "nuevo" y teléfono
  API: libera lock y responde 201 con el pedido
Worker: envía WhatsApp, registra resultado
```

- Si falla la escritura en la hoja, no se actualiza la caché ni se encola
  mensaje: se devuelve error y el usuario reintenta.
- Si falla el envío de WhatsApp, el pedido ya existe; la cola reintenta y el
  estado del mensaje se ve en el detalle del pedido.

### 5.3 Cambiar estado

- Los estados `Entregado` y `Cancelado` mueven la fila de `Pedidos` a
  `Historial` (se borra la fila origen y se escribe en la primera fila libre a
  partir de la 2). Volver a un estado activo hace el camino inverso.
- Se encola el mensaje correspondiente si el estado cambió y hay plantilla.
- La operación es idempotente por `Idempotency-Key` y se ejecuta bajo lock.

### 5.4 Conectar WhatsApp (QR)

```text
Web ──POST /tenants/:id/whatsapp/sessions──▶ API ──▶ OpenWA: crear sesión
Web ◀── { sessionId, status: awaiting_qr }
Web ──GET .../sessions/:sid/qr (poll cada 3–5 s)──▶ API ──▶ OpenWA: QR
Web muestra QR ──▶ usuario escanea
OpenWA ──webhook (firma)──▶ API: status=connected, phone
Web ve estado connected en el siguiente poll
```

Detalle en `docs/05-whatsapp-openwa.md`.

### 5.5 Leer pedidos

- `GET /orders` sirve desde `tenant_order_index` (caché) si está fresca.
- `POST /orders/sync` (y un job periódico opcional) relee la hoja, reconcilia
  la caché y devuelve el resultado. La UI muestra "Actualizado hace X".
- La vista de agenda se calcula con los pedidos activos + historial del rango.

## 6. Fallos y recuperación

| Fallo | Efecto | Respuesta |
|---|---|---|
| Google revoca el token o caduca | No se puede leer/escribir la hoja | Estado `google_connection = revoked/error`; banner en el panel con botón "Reconectar Drive"; las lecturas usan caché marcada como desactualizada. |
| Hoja editada/rota por el usuario | Lectura inválida | Validación de esquema; estado `needs_repair`; acción "Reparar estructura" que añade encabezados/columnas faltantes sin borrar datos. |
| OpenWA caído | No se conecta ni envía | Estado de sesión `error`; outbox retiene y reintenta con backoff; alerta al equipo SaaS; los pedidos siguen funcionando. |
| WhatsApp bloquea el número | Sesión desconectada | Sesión `error`, se avisa al negocio y se ofrece reconectar con otro número; camino a Cloud API oficial. |
| Redis caído | Sin locks ni colas | La API rechaza escrituras con 503 controlado (no escribe sin lock); las lecturas desde Postgres siguen. |
| Postgres caído | Todo caído | Backups + recuperación PITR. |
| Worker detenido | Mensajes se acumulan | Outbox persistente; al reiniciar procesa pendientes; alerta de cola creciente. |
| Cuota de Sheets API excedida | 429 de Google | Backoff, caché y agrupación de escrituras; solicitar aumento de cuota al proyecto GCP. |

## 7. Despliegue

- Un VPS (Hetzner/DigitalOcean, 2–4 vCPU, 4–8 GB) con **Dokploy** instalado
  (incluye Traefik + Let's Encrypt) y un servicio **Docker Compose** con:
  `web`, `api`, `worker`, `postgres`, `redis`, `openwa`. Guía paso a paso en
  `infra/DOKPLOY.md`.
- Proyecto en Dokploy desde Git, compose `saas/infra/docker-compose.prod.yml`
  (se crea en Fase 1), Watch Paths `saas/**` y Auto Deploy opcional.
- Redes Docker: solo `web` y `api` reciben tráfico de Traefik; `worker`,
  `postgres`, `redis` y `openwa` quedan en la red interna del compose, sin
  dominio ni puertos publicados. Recomendado activar *Isolated Deployments* de
  Dokploy para no compartir red con otras apps del mismo VPS.
- HTTPS automático (Traefik + Let's Encrypt). Dominio único
  `https://pedidos.rincon-z.cl` configurado en la pestaña **Domains** del
  compose: `/` → `web:3000` y path `/api` (sin strip path) → `api:3001`. Así la
  API responde en `https://pedidos.rincon-z.cl/api/v1`, el panel SaaS en
  `/admin` y cada negocio en `/<slug>` (p. ej.
  `https://pedidos.rincon-z.cl/negocio1`). Un solo registro DNS y un solo
  certificado; sin CORS entre panel y API en producción.
- Subdominios por tenant (`negocio1.pedidos.rincon-z.cl`) quedan como evolución
  futura (DNS comodín `*.pedidos.rincon-z.cl` + TLS comodín) si se necesita
  aislar cookies o permitir dominios propios; no se usan en el MVP.
- Variables en la pestaña **Environment** del compose en Dokploy (Dokploy las
  escribe en un `.env` junto al compose; el compose debe referenciarlas con
  `${VAR}` o `env_file: .env`). Nunca en git. Ver `infra/.env.example`.
- Volúmenes nombrados para `postgres`, `redis` y `openwa` (los bind mounts
  relativos al repo se pierden entre deployments). Backups: Volume Backups de
  Dokploy o schedule de `pg_dump` cifrado + copia periódica de hojas de tenants
  vía Sheets API.
- Entornos: `dev` local (`docker-compose.dev.yml`), `staging` opcional (otro
  compose/rama en Dokploy con proyectos GCP/OpenWA de prueba) y `production`.
- CI básico: lint + typecheck + tests antes de desplegar. El deploy lo hace
  Dokploy (Auto Deploy por webhook de Git o botón manual); tras cambiar
  dominios en un compose hay que redeployar para que Dokploy regenere las
  etiquetas de Traefik.

## 8. Escalabilidad

- **10–100 negocios:** un VPS con el compose anterior sobra. Cuello de botella
  real: cuotas de Google Sheets API por proyecto (agrupar escrituras, cachear,
  pedir aumento de cuota).
- **100–1000 negocios:** separar Postgres gestionado, workers dedicados,
  OpenWA en un nodo aparte (o contenedor por tenant si el aislamiento lo exige),
  CDN para el frontend, réplicas de lectura de caché.
- **Qué no hacer aún:** microservicios, Kubernetes, event sourcing, multi-región.

## 9. Alternativas descartadas

- **Seguir con Apps Script por cliente:** no da panel SaaS, ni auth central, ni
  control de sesiones, ni cobro; actualizar clientes es manual y frágil.
- **Google Apps Script como backend del SaaS:** cuotas y límites por cuenta,
  sin control de infraestructura, sin colas persistentes ni secretos adecuados.
- **Base de datos central como dueña de los pedidos:** contradice el requisito
  de que los registros queden en el Drive del negocio; se puede adoptar como
  modo híbrido más adelante (ADR abierto).
- **Un contenedor de OpenWA por cliente desde el día 1:** más aislamiento pero
  más costo operativo; se evaluará según el consumo medido en Fase 0.
