// Spike de OpenWA: sesiones, QR, estado, envío, logout y exploración cruda.
// Uso: node src/openwa-spike.mjs <comando> ...
// Comandos: list | create <name> | status <name> | qr <name> [--wait] [--timeout N]
//           wait <name> [segundos] | send <name> <phone> <texto...> | logout <name>
//           delete <name> | raw <GET|POST|PATCH|DELETE> <path> [json]
import fs from 'node:fs';
import {
  loadEnv,
  requireEnv,
  statePath,
  readJson,
  writeJson,
  normalizePhone,
  ok,
  info,
  warn,
  truncate,
} from './lib.mjs';

function baseUrl() {
  return String(process.env.OPENWA_BASE_URL || '').replace(/\/+$/, '');
}

function paths() {
  return {
    list: process.env.OPENWA_LIST_PATH || '/api/sessions',
    create: process.env.OPENWA_CREATE_PATH || '/api/sessions',
    status: process.env.OPENWA_STATUS_PATH || '/api/sessions/{id}',
    qr: process.env.OPENWA_QR_PATH || '/api/sessions/{id}/qr',
    logout: process.env.OPENWA_LOGOUT_PATH || '/api/sessions/{id}/logout',
    delete: process.env.OPENWA_DELETE_PATH || '/api/sessions/{id}',
    send: process.env.OPENWA_SEND_PATH || '/api/sessions/{id}/messages/send-text',
  };
}

function fillPath(template, id) {
  return template.replace('{id}', encodeURIComponent(id));
}

function stateFile() {
  return statePath('openwa.json');
}

function loadState() {
  return readJson(stateFile(), { sessions: {} });
}

function saveState(state) {
  writeJson(stateFile(), state, 0o600);
}

async function call(method, path, body) {
  requireEnv(['OPENWA_BASE_URL', 'OPENWA_API_KEY']);
  const url = baseUrl() + path;
  const headers = { 'X-API-Key': process.env.OPENWA_API_KEY, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    throw new Error(`No se pudo conectar con OpenWA (${method} ${url}): ${e.message}`);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data, text, contentType: res.headers.get('content-type') || '' };
}

function printResult(res) {
  console.log(`HTTP ${res.status} ${res.contentType}`);
  if (res.data !== null) console.log(truncate(JSON.stringify(res.data, null, 2), 4000));
  else console.log(truncate(res.text, 4000));
}

function resolveId(name) {
  const state = loadState();
  return state.sessions?.[name]?.id || name;
}

function extractId(data) {
  const candidates = [
    data?.id, data?.sessionId, data?.session?.id, data?.session?.name,
    data?.data?.id, data?.data?.sessionId, data?.data?.session?.id,
  ];
  return candidates.find((v) => typeof v === 'string' && v.trim()) || null;
}

function pickString(obj, keys) {
  for (const k of keys) {
    const parts = k.split('.');
    let v = obj;
    for (const p of parts) v = v == null ? undefined : v[p];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

function extractStatus(data) {
  const value = pickString(data, [
    'status', 'state', 'session.status', 'session.state', 'data.status', 'data.state',
  ]);
  return value ? value.toLowerCase() : null;
}

function extractPhone(data) {
  const value = pickString(data, [
    'phone', 'phoneNumber', 'phone_number', 'session.phone', 'me.id', 'session.me.id',
    'data.phone', 'data.phoneNumber', 'wid.user', 'session.wid.user',
  ]);
  if (!value) return null;
  return value.replace(/@.*$/, '').replace(/[^0-9]/g, '') || null;
}

function findQrValue(node, depth = 0, seen = new Set()) {
  if (!node || typeof node !== 'object' || depth > 4 || seen.has(node)) return null;
  seen.add(node);
  for (const [k, v] of Object.entries(node)) {
    const key = k.toLowerCase();
    if (typeof v === 'string' && v.trim().length > 8) {
      const isQrKey = ['qr', 'qrcode', 'qr_code', 'qrimage', 'qr_image', 'base64', 'qrcodebase64', 'qrbase64'].includes(key);
      const isCodeKey = key === 'code' && v.trim().length > 20;
      if (isQrKey || isCodeKey) return v.trim();
    }
    if (v && typeof v === 'object') {
      const nested = findQrValue(v, depth + 1, seen);
      if (nested) return nested;
    }
  }
  return null;
}

function saveQrArtifacts(name, value) {
  const safeName = String(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  const qrFile = statePath(`qr-${safeName}.png`);
  const txtFile = statePath(`qr-${safeName}.txt`);
  const htmlFile = statePath(`qr-${safeName}.html`);
  let b64 = value;

  if (value.startsWith('data:image')) {
    b64 = value.slice(value.indexOf(',') + 1);
  } else if (/^https?:\/\//i.test(value)) {
    return { type: 'url', value };
  } else {
    const looksBase64 = value.length > 200 && /^[A-Za-z0-9+/=\r\n]+$/.test(value);
    if (!looksBase64) {
      // Código QR en crudo (p. ej. cadena de Baileys). Guardarlo y generar HTML para verlo.
      fs.writeFileSync(txtFile, value, 'utf8');
      const safeCode = JSON.stringify(value).replace(/</g, '\\u003c');
      fs.writeFileSync(
        htmlFile,
        `<!doctype html><html lang="es"><meta charset="utf-8"><title>QR ${safeName}</title>` +
          `<body style="font-family:system-ui;background:#0f172a;color:#eee;text-align:center;padding:24px">` +
          `<h2>QR de la sesión ${safeName}</h2><div id="qr"></div>` +
          `<p id="estado">Cargando generador de QR...</p>` +
          `<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>` +
          `<script>var code=${safeCode};try{new QRCode(document.getElementById('qr'),{text:code,width:300,height:300});document.getElementById('estado').textContent='Escanea con WhatsApp. Si el QR expira, vuelve a ejecutar el comando.';}catch(e){document.getElementById('estado').textContent='Error: '+e.message;}</script>` +
          `</body></html>`,
        'utf8'
      );
      return { type: 'code', txtFile, htmlFile };
    }
  }

  fs.writeFileSync(qrFile, Buffer.from(b64, 'base64'));
  return { type: 'image', qrFile };
}

async function saveQrFromValue(name, value) {
  if (/^https?:\/\//i.test(value)) {
    try {
      const res = await fetch(value, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const safeName = String(name).replace(/[^a-zA-Z0-9._-]/g, '_');
      const file = statePath(`qr-${safeName}.png`);
      fs.writeFileSync(file, buf);
      return { type: 'image', qrFile: file };
    } catch (e) {
      return { type: 'url', value, error: e.message };
    }
  }
  return saveQrArtifacts(name, value);
}

function describeQrArtifacts(art) {
  if (art.type === 'image') {
    ok(`QR guardado como imagen: ${art.qrFile} (ábrelo para escanear).`);
  } else if (art.type === 'code') {
    ok(`QR (código) guardado en: ${art.txtFile}`);
    ok(`Ábrelo escaneable en el navegador: ${art.htmlFile}`);
  } else if (art.type === 'url') {
    ok(`El QR viene como URL: ${art.value}${art.error ? ' (no se pudo descargar: ' + art.error + ')' : ''}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function list() {
  const res = await call('GET', paths().list);
  printResult(res);
}

async function create(name) {
  if (!name) {
    console.error('Uso: node src/openwa-spike.mjs create <nombre>');
    process.exit(1);
  }
  const res = await call('POST', paths().create, { name });
  printResult(res);
  if (!res.ok) {
    console.error('\nNo se pudo crear la sesión. Revisa OPENWA_CREATE_PATH y el método esperado por tu versión de OpenWA.');
    console.error('Prueba explorar con: npm run openwa:raw -- GET /api/sessions');
    process.exitCode = 1;
    return;
  }
  const id = extractId(res.data) || name;
  const state = loadState();
  state.sessions[name] = { id, createdAt: new Date().toISOString(), lastStatus: extractStatus(res.data) };
  saveState(state);
  ok(`Sesión "${name}" registrada localmente con id "${id}".`);
  console.log(`Siguiente: npm run openwa:qr -- ${name} --wait`);
}

async function status(name) {
  if (!name) {
    console.error('Uso: node src/openwa-spike.mjs status <nombre>');
    process.exit(1);
  }
  const id = resolveId(name);
  const res = await call('GET', fillPath(paths().status, id));
  printResult(res);
}

async function qr(name, flags) {
  if (!name) {
    console.error('Uso: node src/openwa-spike.mjs qr <nombre> [--wait] [--timeout N]');
    process.exit(1);
  }
  const wait = flags.includes('--wait');
  const idx = flags.indexOf('--timeout');
  const timeoutSec = idx >= 0 ? Number(flags[idx + 1]) || 150 : 150;
  const id = resolveId(name);
  const path = fillPath(paths().qr, id);

  let lastQr = null;
  const startedAt = Date.now();
  while (true) {
    const res = await call('GET', path);
    const statusValue = extractStatus(res.data);
    const qrValue = res.ok ? findQrValue(res.data) : null;

    if (!res.ok) {
      printResult(res);
      console.error('\nEl endpoint de QR devolvió error. Ajusta OPENWA_QR_PATH o revisa con npm run openwa:raw.');
      process.exitCode = 1;
      return;
    }
    if (statusValue === 'connected') {
      const phone = extractPhone(res.data);
      const st = loadState();
      st.sessions[name] = { ...(st.sessions[name] || {}), id, lastStatus: 'connected', phone };
      saveState(st);
      ok(`Sesión "${name}" CONECTADA${phone ? ' — teléfono: ' + phone : ''}.`);
      return;
    }
    if (qrValue && qrValue !== lastQr) {
      lastQr = qrValue;
      const art = await saveQrFromValue(name, qrValue);
      describeQrArtifacts(art);
      if (art.type === 'code') {
        info(`Código QR (inicio): ${truncate(qrValue, 80)}`);
      }
    } else if (qrValue && qrValue === lastQr) {
      info('El QR sigue vigente (sin cambios).');
    } else {
      info(`Estado actual: ${statusValue || 'desconocido'} (respuesta sin QR visible).`);
      if (!wait) printResult(res);
    }

    const st = loadState();
    st.sessions[name] = { ...(st.sessions[name] || {}), id, lastStatus: statusValue || 'awaiting_qr' };
    saveState(st);

    if (!wait) return;
    if (Date.now() - startedAt > timeoutSec * 1000) {
      warn(`Tiempo de espera agotado (${timeoutSec}s) sin conexión.`);
      process.exitCode = 1;
      return;
    }
    await sleep(4000);
  }
}

async function wait(name, secondsArg) {
  if (!name) {
    console.error('Uso: node src/openwa-spike.mjs wait <nombre> [segundos]');
    process.exit(1);
  }
  const timeoutSec = Number(secondsArg) || 120;
  const id = resolveId(name);
  const path = fillPath(paths().status, id);
  const startedAt = Date.now();
  while (true) {
    const res = await call('GET', path);
    if (res.ok) {
      const statusValue = extractStatus(res.data);
      const phone = extractPhone(res.data);
      console.log(`[${new Date().toLocaleTimeString('es-CL')}] estado: ${statusValue || 'desconocido'}${phone ? ' teléfono: ' + phone : ''}`);
      if (statusValue && statusValue.includes('connected')) {
        const st = loadState();
        st.sessions[name] = { ...(st.sessions[name] || {}), id, lastStatus: statusValue, phone };
        saveState(st);
        ok(`Sesión "${name}" conectada.`);
        return;
      }
    } else {
      printResult(res);
      warn('El endpoint de estado devolvió error. Revisa OPENWA_STATUS_PATH o usa npm run openwa:list.');
      process.exitCode = 1;
      return;
    }
    if (Date.now() - startedAt > timeoutSec * 1000) {
      warn(`Tiempo de espera agotado (${timeoutSec}s).`);
      process.exitCode = 1;
      return;
    }
    await sleep(4000);
  }
}

async function send(name, phoneRaw, textParts) {
  if (!name || !phoneRaw || !textParts.length) {
    console.error('Uso: node src/openwa-spike.mjs send <nombre> <telefono> <texto...>');
    process.exit(1);
  }
  const country = process.env.OPENWA_COUNTRY_CODE || '56';
  const phone = normalizePhone(phoneRaw, country);
  if (!phone) {
    console.error('Teléfono inválido.');
    process.exit(1);
  }
  const format = process.env.OPENWA_CHAT_ID_FORMAT || '{phone}@c.us';
  const chatId = format.replace('{phone}', phone).replace('{plusphone}', '+' + phone);
  const text = textParts.join(' ');
  const id = resolveId(name);
  const res = await call('POST', fillPath(paths().send, id), { chatId, text });
  printResult(res);
  if (!res.ok) {
    console.error('\nEnvío fallido. Verifica OPENWA_SEND_PATH, OPENWA_CHAT_ID_FORMAT y que la sesión esté conectada.');
    process.exitCode = 1;
    return;
  }
  ok(`Mensaje enviado a ${chatId} (revisa también el teléfono de destino).`);
}

async function logout(name) {
  if (!name) {
    console.error('Uso: node src/openwa-spike.mjs logout <nombre>');
    process.exit(1);
  }
  const id = resolveId(name);
  const res = await call('POST', fillPath(paths().logout, id), {});
  printResult(res);
  if (res.ok) {
    const st = loadState();
    if (st.sessions[name]) {
      st.sessions[name].lastStatus = 'disconnected';
      saveState(st);
    }
  }
}

async function remove(name) {
  if (!name) {
    console.error('Uso: node src/openwa-spike.mjs delete <nombre>');
    process.exit(1);
  }
  const id = resolveId(name);
  const res = await call('DELETE', fillPath(paths().delete, id));
  printResult(res);
  if (res.ok) {
    const st = loadState();
    delete st.sessions[name];
    saveState(st);
    ok(`Sesión "${name}" eliminada del estado local.`);
  }
}

async function raw(method, path, bodyText) {
  if (!method || !path) {
    console.error('Uso: node src/openwa-spike.mjs raw <GET|POST|PATCH|DELETE> <path> [json]');
    process.exit(1);
  }
  let body;
  if (bodyText !== undefined) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      console.error('El cuerpo debe ser JSON válido.');
      process.exit(1);
    }
  }
  const res = await call(method.toUpperCase(), path, body);
  printResult(res);
}

loadEnv();

const [command, ...args] = process.argv.slice(2);
const commands = {
  list: () => list(),
  create: () => create(args[0]),
  status: () => status(args[0]),
  qr: () => qr(args[0], args.slice(1)),
  wait: () => wait(args[0], args[1]),
  send: () => send(args[0], args[1], args.slice(2)),
  logout: () => logout(args[0]),
  delete: () => remove(args[0]),
  raw: () => raw(args[0], args[1], args[2]),
};

if (!command || !commands[command]) {
  console.log('Uso: node src/openwa-spike.mjs <list|create|status|qr|wait|send|logout|delete|raw> ...');
  console.log('Ejemplos:');
  console.log('  node src/openwa-spike.mjs list');
  console.log('  node src/openwa-spike.mjs create spike-1');
  console.log('  node src/openwa-spike.mjs qr spike-1 --wait');
  console.log('  node src/openwa-spike.mjs send spike-1 +56912345678 Hola desde el spike');
  process.exit(1);
}

Promise.resolve(commands[command]()).catch((e) => {
  console.error('\nERROR:', e.message);
  process.exit(1);
});
