import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_URL: z.string().url().default('http://localhost:3000'),
  API_URL: z.string().url().default('http://localhost:3001'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatoria.'),
  REDIS_URL: z.string().min(1, 'REDIS_URL es obligatoria.'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET debe tener al menos 16 caracteres.'),
  CSRF_SECRET: z.string().min(16, 'CSRF_SECRET debe tener al menos 16 caracteres.'),
  GOOGLE_TOKEN_ENCRYPTION_KEY: z.string().min(1, 'GOOGLE_TOKEN_ENCRYPTION_KEY es obligatoria.'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI_LOGIN: z
    .string()
    .default('http://localhost:3001/api/v1/auth/google/callback'),
  GOOGLE_REDIRECT_URI_DRIVE: z.string().default('http://localhost:3001/api/v1/google/callback'),
  GOOGLE_PICKER_API_KEY: z.string().default(''),
  GOOGLE_PROJECT_NUMBER: z.string().default(''),
  /** Correos que reciben platform_admin al iniciar sesión (separados por coma). */
  PLATFORM_ADMIN_EMAILS: z.string().default(''),
  OPENWA_BASE_URL: z.string().default(''),
  OPENWA_API_KEY: z.string().default(''),
  OPENWA_WEBHOOK_SECRET: z.string().default(''),
  OPENWA_CHAT_ID_FORMAT: z.string().default('{phone}@c.us'),
  /** Nombre de la cola BullMQ de mensajes WhatsApp (la consume apps/worker). */
  WA_OUTBOX_QUEUE: z.string().min(1).default('wa-outbox'),
  /** Token opcional para exponer GET /metrics; sin token en producción la ruta responde 404. */
  METRICS_TOKEN: z.string().default(''),
  API_INTERNAL_URL: z.string().default('http://localhost:3001'),
  SENTRY_DSN: z.string().default(''),
  /** Días de prueba gratuita al crear un negocio. */
  TRIAL_DAYS: z.coerce.number().int().min(1).max(90).default(15),
  /** Días antes del vencimiento en que se envía el recordatorio. */
  TRIAL_REMINDER_DAYS: z.coerce.number().int().min(1).max(30).default(3),
  /** Cada cuántas horas corre la revisión de trials. */
  TRIALS_INTERVAL_HOURS: z.coerce.number().int().min(1).max(24).default(6),
  /** Proveedor de correo transaccional (ADR-014 abierto): Resend si hay clave. */
  RESEND_API_KEY: z.string().default(''),
  MAIL_FROM: z.string().default(''),
});

export type AppConfig = z.infer<typeof envSchema> & { platformAdminEmails: string[] };

let cached: AppConfig | null = null;

/** Carga y valida la configuración. No incluye valores de secretos en los errores. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(raíz)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración de entorno inválida: ${details}`);
  }
  const data = parsed.data;
  return {
    ...data,
    platformAdminEmails: data.PLATFORM_ADMIN_EMAILS.split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  };
}

export function getConfig(): AppConfig {
  if (!cached) cached = loadConfig(process.env);
  return cached;
}

/** Solo para pruebas unitarias. */
export function resetConfigCache(): void {
  cached = null;
}
