export const APP_NAME = 'Control de Pedidos';
export const APP_ID = 'control-pedidos-saas';
export const SCHEMA_VERSION = 2;

/** Estados internos guardados en la hoja (columna J) y en la caché. */
export const ORDER_STATUSES = [
  'Pendiente',
  'En Proceso',
  'Completado',
  'Entregado',
  'Cancelado',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Estados que viven en la pestaña Historial. */
export const HISTORY_STATUSES = ['Entregado', 'Cancelado'] as const satisfies readonly OrderStatus[];
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];

/** Estados que viven en la pestaña Pedidos. */
export const ACTIVE_STATUSES = ['Pendiente', 'En Proceso', 'Completado'] as const satisfies readonly OrderStatus[];
export type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

export const PRIORITIES = ['Baja', 'Media', 'Alta'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Eventos de WhatsApp y claves de plantillas (coinciden con el nombre del estado destino). */
export const WA_EVENTS = ['nuevo', 'En Proceso', 'Completado', 'Entregado', 'Cancelado'] as const;
export type WaEvent = (typeof WA_EVENTS)[number];

export const ORDER_PRIORITY_DEFAULT: Priority = 'Media';
export const ORDER_STATUS_DEFAULT: OrderStatus = 'Pendiente';

export const DEFAULT_TIMEZONE = 'America/Santiago';
export const DEFAULT_COUNTRY_CODE = 'CL';
export const DEFAULT_CURRENCY = 'CLP';

/** Prefijo telefónico por código de país (ISO 3166-1 alfa-2). */
export const COUNTRY_PHONE_PREFIX: Record<string, string> = {
  CL: '56',
  AR: '54',
  BO: '591',
  BR: '55',
  CO: '57',
  CR: '506',
  EC: '593',
  MX: '52',
  PA: '507',
  PE: '51',
  PY: '595',
  UY: '598',
  VE: '58',
};

/** Slugs que no puede usar un negocio (ADR-016 y docs/06-paneles.md). */
export const RESERVED_SLUGS = [
  'admin',
  'api',
  'login',
  'logout',
  'onboarding',
  'invitacion',
  'auth',
  'app',
  'static',
  'assets',
  '_next',
  'health',
  'healthz',
  'readyz',
  'terminos',
  'privacidad',
  'ayuda',
  'soporte',
  'bienvenida',
  'precios',
  'registro',
] as const;

/** Nombres de pestañas y rangos de la hoja v2. */
export const SHEET_TABS = {
  orders: 'Pedidos',
  history: 'Historial',
  meta: '_meta',
} as const;

export const SHEET_LAYOUT = {
  orders: {
    titleRow: 1,
    reservedRows: [2, 3, 4] as const,
    headerRow: 5,
    firstDataRow: 6,
    columns: 'B:M',
  },
  history: {
    headerRow: 1,
    firstDataRow: 2,
    columns: 'B:M',
  },
  meta: {
    range: 'A:B',
  },
} as const;

/** Columnas B..M: índice 0 = B, ..., 11 = M (Pagado oculta). */
export const ORDER_HEADERS = [
  'ID',
  'Cliente',
  'Teléfono',
  'Producto',
  'Cantidad',
  'Monto',
  'Fecha Pedido',
  'Fecha Entrega',
  'Estado',
  'Prioridad',
  'Notas',
  'Pagado',
] as const;

export const ORDER_COLUMN = {
  id: 0,
  client: 1,
  phone: 2,
  product: 3,
  quantity: 4,
  amount: 5,
  orderDate: 6,
  deliveryDate: 7,
  status: 8,
  priority: 9,
  notes: 10,
  paid: 11,
} as const;

/** Claves de la pestaña `_meta` (A:B). */
export const META_KEYS = {
  schemaVersion: 'schema_version',
  tenantId: 'tenant_id',
  nextOrderSeq: 'next_order_seq',
  installedAt: 'installed_at',
  app: 'app',
} as const;

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CSRF_INVALID: 'CSRF_INVALID',
  SLUG_RESERVED: 'SLUG_RESERVED',
  SLUG_TAKEN: 'SLUG_TAKEN',
  TENANT_BUSY: 'TENANT_BUSY',
  PLAN_LIMIT_ORDERS: 'PLAN_LIMIT_ORDERS',
  PLAN_LIMIT_STAFF: 'PLAN_LIMIT_STAFF',
  PLAN_LIMIT_WA_SESSIONS: 'PLAN_LIMIT_WA_SESSIONS',
  PLAN_LIMIT_WA_MESSAGES: 'PLAN_LIMIT_WA_MESSAGES',
  SHEET_NOT_CONNECTED: 'SHEET_NOT_CONNECTED',
  SHEET_NOT_FOUND: 'SHEET_NOT_FOUND',
  SHEET_SCHEMA_INVALID: 'SHEET_SCHEMA_INVALID',
  DRIVE_NEEDS_REPAIR: 'DRIVE_NEEDS_REPAIR',
  GOOGLE_AUTH_REVOKED: 'GOOGLE_AUTH_REVOKED',
  GOOGLE_RATE_LIMITED: 'GOOGLE_RATE_LIMITED',
  GOOGLE_UNAVAILABLE: 'GOOGLE_UNAVAILABLE',
  GOOGLE_NOT_CONNECTED: 'GOOGLE_NOT_CONNECTED',
  WHATSAPP_NOT_CONNECTED: 'WHATSAPP_NOT_CONNECTED',
  WHATSAPP_UNAVAILABLE: 'WHATSAPP_UNAVAILABLE',
  WEBHOOK_INVALID: 'WEBHOOK_INVALID',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const TENANT_STATUSES = ['trial', 'active', 'past_due', 'suspended', 'canceled'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const TENANT_ROLES = ['owner', 'admin', 'operator'] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

export const PLATFORM_ROLES = ['admin', 'support'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];
