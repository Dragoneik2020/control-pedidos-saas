// Utilidades comunes del spike de Fase 0 (sin dependencias externas).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SPIKE_DIR = path.resolve(here, '..');
export const SAAS_DIR = path.resolve(SPIKE_DIR, '..');
export const STATE_DIR = path.join(SPIKE_DIR, '.spike');

let envLoaded = false;

/** Carga saas/.env y luego saas/spike/.env (sin sobrescribir variables ya definidas). */
export function loadEnv() {
  if (envLoaded) return;
  envLoaded = true;
  const files = [path.join(SAAS_DIR, '.env'), path.join(SPIKE_DIR, '.env')];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let value = m[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      } else {
        const hash = value.indexOf(' #');
        if (hash >= 0) value = value.slice(0, hash).trim();
      }
      if (!(m[1] in process.env)) process.env[m[1]] = value;
    }
  }
}

export function requireEnv(names) {
  loadEnv();
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    console.error(`\nFaltan variables de entorno: ${missing.join(', ')}`);
    console.error('Revisa saas/infra/.env.example y copia los valores a saas/.env (o saas/spike/.env).\n');
    process.exit(1);
  }
}

export function ensureStateDir() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  return STATE_DIR;
}

export function statePath(name) {
  ensureStateDir();
  return path.join(STATE_DIR, name);
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, data, mode = 0o600) {
  ensureStateDir();
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode });
}

export function ok(msg) {
  console.log(`[OK] ${msg}`);
}
export function info(msg) {
  console.log(`[INFO] ${msg}`);
}
export function warn(msg) {
  console.warn(`[WARN] ${msg}`);
}

/** Devuelve la fecha de hoy en la zona horaria indicada como YYYY-MM-DD. */
export function todayInTimeZone(timeZone = 'America/Santiago') {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/** Suma días a una fecha YYYY-MM-DD (sin depender de la zona horaria local). */
export function addDays(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Normaliza teléfono a dígitos con prefijo país (por defecto Chile +56). */
export function normalizePhone(raw, countryCode = '56') {
  let digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.length === 9 && digits.charAt(0) !== '0') digits = countryCode + digits;
  else if (digits.length === 10 && digits.charAt(0) === '0') digits = countryCode + digits.substring(1);
  return digits;
}

export function truncate(text, max = 3000) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return s.slice(0, max) + `\n... (${s.length - max} caracteres más)`;
}
