# Paneles: SaaS y del negocio

Un solo proyecto `apps/web` (Next.js) servido en `https://pedidos.rincon-z.cl`
con dos áreas separadas por rol y layout:

- `/:tenantSlug/...` → panel del negocio (móvil primero). Ej.:
  `/negocio1`, `/negocio1/historial`, `/negocio1/agenda`,
  `/negocio1/configuracion`.
- `/admin/...` → panel SaaS (escritorio primero).
- `/` → redirige a `/login` si no hay sesión, o al panel del negocio del
  usuario.
- `/login` → inicio de sesión con Google.
- `/onboarding` → asistente de alta de negocio.
- `/invitacion/:token` → aceptar invitación a un equipo.

**Slugs reservados** (no se pueden usar como nombre de negocio): `admin`,
`api`, `login`, `logout`, `onboarding`, `invitacion`, `auth`, `app`, `static`,
`assets`, `_next`, `health`, `healthz`, `readyz`, `terminos`, `privacidad`,
`ayuda`, `soporte`, `bienvenida`, `precios`, `registro`.
**Formato del slug:** minúsculas `a-z`, dígitos y guiones, 3–40 caracteres, sin
guion al inicio ni al final, único; se valida en el backend al crear o
renombrar el negocio. Un slug inexistente o reservado responde 404.

La sesión es una cookie host-only de `pedidos.rincon-z.cl`; en cada petición
el backend valida que el usuario sea miembro activo del tenant dueño del slug
de la URL.

---

## 1. Matriz de permisos

| Acción | platform_admin | platform_support | owner | admin | operator |
|---|---|---|---|---|---|
| Ver panel SaaS y métricas | ✅ | ✅ | — | — | — |
| Gestionar planes y precios | ✅ | — | — | — | — |
| Suspender/reactivar negocio | ✅ | — | — | — | — |
| Impersonar negocio (con motivo) | ✅ | ✅ | — | — | — |
| Ver/editar pedidos | — | — | ✅ | ✅ | ✅ |
| Crear pedidos | — | — | ✅ | ✅ | ✅ |
| Cambiar estado / marcar pagado | — | — | ✅ | ✅ | ✅ |
| Eliminar pedidos | — | — | ✅ | ✅ | — |
| Ver agenda e historial | — | — | ✅ | ✅ | ✅ |
| Configurar estados y mensajes | — | — | ✅ | ✅ | — |
| Invitar/editar equipo | — | — | ✅ | ✅ | — |
| Conectar Drive / crear hoja | — | — | ✅ | ✅ | — |
| Desconectar Drive | — | — | ✅ | — | — |
| Conectar/reconectar WhatsApp (QR) | — | — | ✅ | ✅ | — |
| Eliminar sesión WhatsApp | — | — | ✅ | — | — |
| Ver/editar facturación y plan | — | — | ✅ | — | — |
| Dar de baja el negocio | — | — | ✅ | — | — |

`platform_support` no puede cambiar planes, facturación ni suspender; puede
impersonar con motivo para soporte, dejando auditoría.

---

## 2. Panel del negocio (`https://pedidos.rincon-z.cl/<slug>`, ej. `/negocio1`)

### 2.1 Navegación inferior (móvil)

`Activos` · `Historial` · **(+ Nuevo)** · `Agenda` · `Configuración`

Cabecera: nombre del negocio + estado de conexiones (iconos de Drive y
WhatsApp con color) + botón "Actualizar" (sincroniza con la hoja).

### 2.2 Pedidos activos

- KPIs: Pedidos activos, Listos (Completado), Ingresos entregados del mes,
  Por cobrar (no pagados activos o entregados no pagados — definir etiqueta).
- Buscador (cliente, producto, ID) y filtro por estado.
- Tarjetas ordenadas por fecha de entrega más próxima:
  - ID, cliente, badge `Pagado` si corresponde, producto x cantidad, fecha de
    entrega, total (`monto * cantidad`), prioridad con color.
  - Selector rápido de estado (dispara `PATCH /status`).
  - Acciones: Pagado / No pagado (etiqueta clara según estado actual), abrir
    WhatsApp (`wa.me`), editar, eliminar (con confirmación).
  - Indicador del último mensaje WhatsApp (en cola / enviado / error).
- Estado vacío claro y estado de error con botón "Reintentar".
- Aviso si la hoja está desactualizada o hay que reconectar Drive.

### 2.3 Historial

- Pedidos `Entregado` y `Cancelado`, más recientes primero.
- Buscador y filtro por estado. Acciones: editar, marcar pagado (para cobrar
  entregados), reabrir cambiando estado.

### 2.4 Agenda

- Calendario mensual (lunes a domingo) con puntos/eventos por día según
  `deliveryDate`, contador por día y color por prioridad alta.
- Al tocar un día se abre un panel (modal/bottom sheet) con el resumen del día
  (total, activos, entregados, cancelados, monto) y la lista de pedidos del
  día con las mismas acciones que las tarjetas.
- Navegación de meses y botón "Hoy".

### 2.5 Nuevo / editar pedido

- Campos: cliente*, teléfono, producto*, cantidad (≥1), monto (≥0), fecha
  pedido (hoy por defecto), fecha entrega*, estado, prioridad, notas.
- Validación en línea; botón guardar con estado de carga y bloqueo doble envío.
- Al guardar: toast con resultado; si WhatsApp quedó en cola se indica.

### 2.6 Configuración (secciones)

1. **Estados y mensajes:** etiquetas visibles de los 5 estados y plantillas
   de WhatsApp por evento con vista previa y variables.
2. **Google Drive:** estado de la conexión (cuenta conectada, hoja, versión de
   esquema, última sincronización); acciones: conectar, crear hoja nueva,
   elegir hoja existente (Picker), reparar, reconectar, desconectar.
3. **WhatsApp:** sesión del negocio (estado, número conectado, última
   actividad); botones conectar / reconectar (abre modal QR), cerrar sesión,
   eliminar; último error y enlace a la cola de mensajes con errores.
4. **Equipo:** lista de miembros y roles, invitar por correo, cambiar rol,
   quitar. Quien invita no puede dejar al negocio sin `owner`.
5. **Facturación:** plan actual, uso del mes vs límites, botón cambiar plan /
   portal de cliente, historial de pagos (si el proveedor lo permite).

### 2.7 Onboarding (asistente de 4 pasos)

1. **Tu negocio:** nombre, slug, zona horaria, país/prefijo telefónico.
2. **Google Drive:** conectar cuenta y crear hoja (recomendado) o elegir una
   existente. Sin este paso no se pueden crear pedidos.
3. **WhatsApp (opcional):** conectar con QR o "lo hago después".
4. **Listo:** resumen y botón "Crear mi primer pedido".

Se puede retomar: el panel muestra un checklist de configuración mientras el
tenant esté en `trial` y falten pasos.

---

## 3. Panel SaaS (`/admin`)

### 3.1 Métricas

- Negocios activos / trial / suspendidos; altas y bajas del mes.
- Pedidos creados por mes (suma de `usage_counters`), mensajes enviados.
- Sesiones WhatsApp conectadas / con error.
- Ingresos del mes (suscripciones activas) y próximos cobros.

### 3.2 Negocios

- Tabla con búsqueda y filtros por estado/plan: negocio, plan, estado, Drive
  (ok/error), WhatsApp (estado), último pedido, uso del mes.
- Detalle de negocio:
  - Datos y estado; acciones: cambiar plan, suspender/reactivar (motivo),
    impersonar (motivo).
  - Suscripción y eventos de facturación.
  - Conexiones: email de Google conectado, estado, hoja vinculada (enlace),
        última sincronización, errores.
  - Sesiones WhatsApp: estado, teléfono, última actividad, reintentos de cola.
  - Auditoría reciente del tenant.
  - Botón "Reintentar mensajes fallidos".

### 3.3 Planes

- CRUD de planes: código, nombre, precio CLP, límites (pedidos/mes, usuarios,
  sesiones, mensajes/mes), características (JSON simple) y activo/inactivo.

### 3.4 Auditoría

- Filtros por tenant, acción, actor y rango de fechas. Toda impersonación
  resaltada con actor real y motivo.

### 3.5 Tu cuenta

- Sesión, cerrar sesión; si estás impersonando, banner permanente con botón
  "Salir de la impersonación".

---

## 4. Principios de interfaz

- **Móvil primero** en el panel del negocio: botones táctiles grandes, dock
  inferior, sin tablas anchas; el dueño lo usa de pie en el local.
- **Claridad de estado:** cada conexión (Drive, WhatsApp) tiene estados
  explícitos y una acción siguiente concreta ("Reconectar", "Generar nuevo
  QR", "Reparar hoja").
- **Sin errores silenciosos:** todo error muestra qué pasó y qué hacer; los
  toasts no son el único lugar donde se ve un fallo (persistir banner cuando
  aplique).
- **Identidad visual:** se puede reutilizar la línea de la app actual (tema
  oscuro, tarjetas, acento índigo/verde) en una base de componentes propia
  (p. ej. Tailwind + componentes accesibles) para no arrastrar el HTML único.
- **Accesibilidad:** contraste, foco visible, navegación por teclado en
  formularios y modales, etiquetas en inputs, `aria-live` para toasts.
- **Textos en español**, fechas y montos en formato `es-CL` (`$18.000`,
  `22 dic 2026`).
