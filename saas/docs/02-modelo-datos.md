# Modelo de datos

Dos almacenes con roles distintos:

1. **PostgreSQL (plano de control + caché):** tenants, usuarios, conexiones,
   sesiones, colas, facturación, auditoría e índice cacheado de pedidos.
2. **Google Sheets en el Drive de cada negocio (plano de datos):** registro
   oficial de pedidos e historial, con esquema versionado.

Convenciones: IDs `uuid` (`gen_random_uuid()`), fechas de sistema `timestamptz`,
fechas de negocio `date`/texto `YYYY-MM-DD`, montos en pesos chilenos enteros
(`integer`, sin decimales), textos en español para valores de negocio visibles
y en inglés para claves internas.

---

## 1. PostgreSQL — plano de control

### 1.1 Tenants y planes

```sql
create table plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,              -- 'trial', 'basico', 'pro'
  name text not null,
  price_clp integer not null default 0,
  max_orders_month integer,               -- null = ilimitado
  max_staff integer not null default 1,
  max_wa_sessions integer not null default 1,
  max_wa_messages_month integer,
  features jsonb not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,              -- usado en URLs del panel
  name text not null,
  status text not null default 'trial'
    check (status in ('trial','active','past_due','suspended','canceled')),
  plan_id uuid not null references plans(id),
  timezone text not null default 'America/Santiago',
  country_code text not null default 'CL', -- prefijo telefónico por defecto
  currency text not null default 'CLP',
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
```

### 1.2 Usuarios, membresías y sesiones

```sql
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  google_sub text not null unique,        -- 'sub' del ID token de Google
  name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table platform_users (
  user_id uuid primary key references users(id) on delete cascade,
  role text not null check (role in ('admin','support')),
  created_at timestamptz not null default now()
);

create table memberships (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner','admin','operator')),
  status text not null default 'active' check (status in ('active','invited','disabled')),
  invited_by uuid references users(id),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table auth_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,        -- SHA-256 del token de sesión
  impersonated_tenant_id uuid references tenants(id),
  platform_actor_id uuid references users(id),
  ip inet,
  user_agent text,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
```

> La impersonación crea una `auth_session` normal pero con
> `impersonated_tenant_id` y `platform_actor_id`; toda acción queda en
> `audit_log` con el actor real.

### 1.3 Conexión Google y hoja del negocio

```sql
create table google_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references tenants(id) on delete cascade,
  owner_user_id uuid not null references users(id),
  google_email text not null,
  refresh_token_encrypted text not null,  -- AES-256-GCM, formato v1:iv:tag:ct
  scopes text[] not null,
  status text not null default 'connected'
    check (status in ('connected','revoked','error')),
  last_error text,
  connected_at timestamptz not null default now(),
  last_refreshed_at timestamptz,
  revoked_at timestamptz
);

create table tenant_sheets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  spreadsheet_id text not null,
  spreadsheet_title text,
  schema_version integer not null default 2,
  status text not null default 'ok'
    check (status in ('ok','needs_repair','missing','error')),
  last_error text,
  installed_at timestamptz not null default now(),
  last_verified_at timestamptz,
  last_synced_at timestamptz,
  unique (tenant_id, spreadsheet_id)
);

-- Una sola hoja activa por tenant en el MVP.
create unique index tenant_sheets_one_active
  on tenant_sheets (tenant_id) where status in ('ok','needs_repair');
```

`refresh_token_encrypted` sale de `google_connections` únicamente hacia el
servicio de tokens; nunca se serializa en respuestas.

### 1.4 Configuración y WhatsApp

```sql
create table tenant_settings (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  states jsonb not null default '{}',     -- etiquetas visibles de estados
  messages jsonb not null default '{}',   -- plantillas heredadas (opcional)
  order_defaults jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table whatsapp_templates (
  tenant_id uuid not null references tenants(id) on delete cascade,
  event text not null check (event in ('nuevo','En Proceso','Completado','Entregado','Cancelado')),
  body text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, event)
);

create table wa_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  provider text not null default 'openwa',
  provider_session_name text not null unique, -- p.ej. t-<tenantId corto>-<rand> (solo alfanumérico y guiones)
  label text,
  status text not null default 'creating'
    check (status in ('creating','awaiting_qr','connected','disconnected','error','suspended')),
  phone_e164 text,
  qr_expires_at timestamptz,
  last_error text,
  last_seen_at timestamptz,
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index wa_sessions_tenant on wa_sessions (tenant_id);
```

### 1.5 Caché de pedidos y cola de mensajes

```sql
create table tenant_order_index (
  tenant_id uuid not null references tenants(id) on delete cascade,
  order_id text not null,                 -- 'PED-000123'
  location text not null check (location in ('pedidos','historial')),
  client text not null,
  phone text,
  product text not null,
  quantity numeric not null default 1,
  amount numeric not null default 0,
  order_date date,
  delivery_date date,
  status text not null,                   -- valores internos: Pendiente, En Proceso, ...
  priority text not null default 'Media',
  notes text,
  paid boolean not null default false,
  sheet_row integer,                      -- fila en la hoja (si se conoce)
  synced_at timestamptz not null default now(),
  primary key (tenant_id, order_id)
);

create index tenant_order_index_agenda
  on tenant_order_index (tenant_id, delivery_date, status);

create table wa_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  wa_session_id uuid references wa_sessions(id) on delete set null,
  order_id text,
  event text not null,
  to_phone_e164 text not null,
  body text not null,
  idempotency_key text not null unique,   -- p.ej. '<tenant>:<order>:<event>:<version>'
  status text not null default 'pending'
    check (status in ('pending','processing','sent','failed','dead','cancelled')),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  provider_message_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index wa_outbox_pendientes on wa_outbox (status, next_attempt_at);
```

`tenant_order_index` se puede vaciar y reconstruir desde la hoja. No guarda
datos que no existan en la hoja.

### 1.6 Consumo, facturación e idempotencia

```sql
create table usage_counters (
  tenant_id uuid not null references tenants(id) on delete cascade,
  period char(7) not null,                -- 'YYYY-MM' en zona horaria del tenant
  orders_created integer not null default 0,
  wa_messages_sent integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, period)
);

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  plan_id uuid not null references plans(id),
  provider text not null check (provider in ('stripe','mercadopago','manual')),
  provider_customer_id text,
  provider_subscription_id text,
  status text not null check (status in ('trialing','active','past_due','canceled','unpaid')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table webhook_events (
  id bigserial primary key,
  provider text not null,                 -- 'openwa', 'stripe', 'mercadopago'
  event_id text not null,
  type text,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)
);

create table idempotency_keys (
  tenant_id uuid not null references tenants(id) on delete cascade,
  key text not null,
  user_id uuid,
  endpoint text not null,
  request_hash text not null,
  response_status integer,
  response_body jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (tenant_id, key)
);
```

### 1.7 Auditoría

```sql
create table audit_log (
  id bigserial primary key,
  tenant_id uuid references tenants(id) on delete set null,
  actor_type text not null check (actor_type in ('user','platform_user','system','webhook')),
  actor_user_id uuid references users(id),
  action text not null,                   -- 'order.created', 'order.status_changed', ...
  entity_type text,
  entity_id text,
  metadata jsonb not null default '{}',
  ip inet,
  created_at timestamptz not null default now()
);

create index audit_log_tenant on audit_log (tenant_id, created_at desc);
```

Se audita como mínimo: login, creación/edición/borrado de pedidos, cambios de
estado y pago, cambios de equipo, conexión/revocación de Google, creación y
cierre de sesiones WhatsApp, cambios de plan, suspensión y toda impersonación.

---

## 2. Google Sheets — esquema v2 (hoja del negocio)

Una hoja de cálculo en el Drive del negocio, con tres pestañas:

### 2.1 `Pedidos` (visible)

- Fila 1: título combinado `B1:M1` = "CONTROL DE PEDIDOS".
- Filas 2–4: reservadas (notas del negocio, sin datos de la app).
- Fila 5: encabezados en `B5:M5`, en negrita, congelada:

| Col | B | C | D | E | F | G | H | I | J | K | L | M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Encabezado | ID | Cliente | Teléfono | Producto | Cantidad | Monto | Fecha Pedido | Fecha Entrega | Estado | Prioridad | Notas | **Pagado** |
| Formato | texto | texto | texto | texto | número | número | texto `YYYY-MM-DD` | texto `YYYY-MM-DD` | texto | texto | texto | booleano (`TRUE`/`FALSE`) |

- Datos desde la fila 6. Columna `M` **oculta**. Filas 1–5 congeladas.
- Los estados guardados son los valores internos (`Pendiente`, `En Proceso`,
  `Completado`, `Entregado`, `Cancelado`); las etiquetas visibles viven en
  `tenant_settings.states`.

### 2.2 `Historial` (visible)

- Fila 1: los mismos encabezados `B1:M1`, congelada.
- Datos desde la fila 2 (pedidos `Entregado` y `Cancelado`).
- Misma estructura de columnas y formatos que `Pedidos`.

### 2.3 `_meta` (oculta)

Tabla clave/valor en `A:B`:

| Clave | Ejemplo | Uso |
|---|---|---|
| `schema_version` | `2` | Versión del esquema. |
| `tenant_id` | uuid | Verifica que la hoja corresponde al tenant. |
| `next_order_seq` | `124` | Contador de IDs; solo avanza. |
| `installed_at` | ISO | Fecha de instalación. |
| `app` | `control-pedidos-saas` | Marca de la app. |

### 2.4 Reglas de la hoja

- **IDs:** `PED-` + número con al menos 3 dígitos (`PED-001`, `PED-1000`).
  Se toma `next_order_seq`, se usa y se incrementa en la misma operación bajo
  lock. Borrar un pedido nunca decrementa el contador.
- **Fechas:** siempre texto `YYYY-MM-DD`; las columnas H e I tienen formato
  texto (`@`) para que Sheets no las reconvierta a fecha. Al leer, si aparece
  un `Date`, se normaliza con la zona horaria de la hoja.
- **Monto y cantidad:** numéricos. El total mostrado es `monto * cantidad`
  (se mantiene la semántica actual).
- **Validación:** al leer se verifican encabezados, `_meta.schema_version` y
  `_meta.tenant_id`. Si algo falta, el estado pasa a `needs_repair` y la
  acción "Reparar" agrega lo faltante sin borrar filas.
- **Escritura:** `spreadsheets.values.batchUpdate` con `valueInputOption=RAW`
  (para no reinterpretar fechas) y rango explícito. Nada de escribir celda por
  celda.
- **Migración desde el esquema actual (v1):** añadir columna M `Pagado` y
  ocultarla, convertir fechas a texto, crear `_meta` con `next_order_seq =
  max(IDs existentes) + 1`. Ver `docs/09-migracion.md`.

---

## 3. Diagrama de relaciones (plano de control)

```text
plans 1───n tenants
tenants 1───n memberships n───1 users
users 1───n auth_sessions
tenants 1───1 google_connections
tenants 1───n tenant_sheets (1 activa)
tenants 1───1 tenant_settings
tenants 1───n whatsapp_templates
tenants 1───n wa_sessions
tenants 1───n tenant_order_index     (caché)
tenants 1───n wa_outbox
tenants 1───n usage_counters
tenants 1───n subscriptions n───1 plans
users 1───n platform_users
tenants 1───n audit_log
```
