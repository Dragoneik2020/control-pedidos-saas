import { describe, expect, it } from 'vitest';
import { envSchema, loadConfig } from '../src/config';

const baseEnv = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_SECRET: 'a'.repeat(32),
  CSRF_SECRET: 'b'.repeat(32),
  GOOGLE_TOKEN_ENCRYPTION_KEY: 'c'.repeat(44),
};

describe('configuración de la API', () => {
  it('acepta el entorno mínimo y normaliza correos de plataforma', () => {
    const cfg = loadConfig({
      ...baseEnv,
      PLATFORM_ADMIN_EMAILS: 'Admin@Ejemplo.cl, soporte@ejemplo.cl',
      API_PORT: '4000',
    } as NodeJS.ProcessEnv);
    expect(cfg.API_PORT).toBe(4000);
    expect(cfg.platformAdminEmails).toEqual(['admin@ejemplo.cl', 'soporte@ejemplo.cl']);
  });

  it('falla sin secretos obligatorios y no filtra valores', () => {
    const res = envSchema.safeParse({ ...baseEnv, DATABASE_URL: '', SESSION_SECRET: 'corta' });
    expect(res.success).toBe(false);
    expect(() => loadConfig({ ...baseEnv, DATABASE_URL: '' } as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...baseEnv, SESSION_SECRET: 'corta' } as NodeJS.ProcessEnv)).toThrow(/SESSION_SECRET/);
    try {
      loadConfig({ ...baseEnv, SESSION_SECRET: 'x' } as NodeJS.ProcessEnv);
    } catch (err) {
      expect(String(err)).not.toContain(baseEnv.GOOGLE_TOKEN_ENCRYPTION_KEY);
    }
  });
});
