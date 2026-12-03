#!/usr/bin/env node
/**
 * Panel gráfico local para administrar clientes de Control de Pedidos.
 * Solo escucha en 127.0.0.1. No expone credenciales ni datos a la red.
 */
process.noDeprecation = true;
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const consola = require('./consola.js');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || process.argv[2] || 8787);
const PANEL_HTML = path.join(__dirname, 'panel.html');

let operacionActiva = null; // { tipo, inicio }

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function leerBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 1024 * 1024) {
        reject(new Error('Cuerpo demasiado grande'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); }
      catch (e) { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

function servirPanel(res) {
  fs.readFile(PANEL_HTML, (err, buf) => {
    if (err) return json(res, 500, { error: 'No se pudo leer panel.html' });
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  });
}

function obtenerClientes() {
  const reg = consola.leerRegistro();
  return { clientes: reg.clientes || [], huellaPlantilla: consola.huellaPlantilla() };
}

function streamComando(res, args) {
  if (operacionActiva) {
    return json(res, 409, {
      error: 'Ya hay una operación en curso: ' + operacionActiva.tipo + '. Espera a que termine.',
    });
  }
  operacionActiva = { tipo: args[0], inicio: Date.now() };
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });

  const hijo = spawn(process.execPath, [path.join(__dirname, 'consola.js'), ...args, '--jsonl'], {
    cwd: __dirname,
    env: process.env,
    windowsHide: true,
  });

  let buffer = '';
  const enviar = obj => {
    try { res.write(JSON.stringify(obj) + '\n'); } catch (_) {}
  };

  hijo.stdout.on('data', chunk => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const linea = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!linea) continue;
      try {
        res.write(linea + '\n');
      } catch (_) {}
    }
  });

  hijo.stderr.on('data', chunk => {
    const msg = chunk.toString('utf8').trim();
    if (msg) enviar({ type: 'log', msg });
  });

  hijo.on('close', code => {
    if (buffer.trim()) {
      try { res.write(buffer.trim() + '\n'); } catch (_) {}
    }
    operacionActiva = null;
    if (code !== 0) {
      enviar({ type: 'done', ok: false, code });
    } else {
      enviar({ type: 'done', ok: true, code: 0 });
    }
    res.end();
  });

  hijo.on('error', err => {
    operacionActiva = null;
    enviar({ type: 'error', error: err.message || String(err) });
    enviar({ type: 'done', ok: false, code: 1 });
    res.end();
  });
}

async function manejarApi(req, res, url) {
  const metodo = req.method.toUpperCase();
  const pathname = url.pathname;

  if (metodo === 'GET' && pathname === '/api/clientes') {
    return json(res, 200, obtenerClientes());
  }

  if (metodo === 'POST' && pathname === '/api/clientes') {
    const body = await leerBody(req);
    try {
      const cliente = consola.agregar({
        id: body.id, negocio: body.negocio, hoja: body.hojaId,
        script: body.scriptId, deployment: body.deploymentId,
        contacto: body.contacto, notas: body.notas, estado: body.estado,
      });
      return json(res, 200, { ok: true, cliente, ...obtenerClientes() });
    } catch (e) {
      return json(res, 400, { error: e.message || String(e) });
    }
  }

  if (metodo === 'PATCH' && /^\/api\/clientes\/[a-zA-Z0-9._-]+$/.test(pathname)) {
    const id = pathname.split('/').pop();
    const body = await leerBody(req);
    const reg = consola.leerRegistro();
    const c = reg.clientes.find(x => x.id === id);
    if (!c) return json(res, 404, { error: 'Cliente no encontrado' });
    const campos = ['negocio', 'contacto', 'hojaId', 'scriptId', 'deploymentId', 'estado', 'notas'];
    for (const campo of campos) {
      if (body[campo] !== undefined) c[campo] = String(body[campo]).trim();
    }
    consola.guardarRegistro(reg);
    return json(res, 200, { ok: true, cliente: c, ...obtenerClientes() });
  }

  if (metodo === 'DELETE' && /^\/api\/clientes\/[a-zA-Z0-9._-]+$/.test(pathname)) {
    const id = pathname.split('/').pop();
    try {
      consola.quitar(id);
      return json(res, 200, { ok: true, ...obtenerClientes() });
    } catch (e) {
      return json(res, 400, { error: e.message || String(e) });
    }
  }

  if (metodo === 'GET' && pathname === '/api/estado') {
    const args = ['estado'];
    if (url.searchParams.get('id')) args.push('--id', url.searchParams.get('id'));
    return streamComando(res, args);
  }

  if (metodo === 'GET' && pathname === '/api/actualizar') {
    const args = ['actualizar'];
    if (url.searchParams.get('confirmar') === '1') args.push('--confirmar');
    if (url.searchParams.get('todos') === '1') args.push('--todos');
    if (url.searchParams.get('id')) args.push('--id', url.searchParams.get('id'));
    return streamComando(res, args);
  }

  if (metodo === 'POST' && pathname === '/api/revertir') {
    const body = await leerBody(req);
    const id = String(body.id || '').trim();
    const version = String(body.version || '').trim();
    if (!id || !version) return json(res, 400, { error: 'Faltan id o version' });
    if (operacionActiva) return json(res, 409, { error: 'Hay una operación en curso. Espera a que termine.' });
    operacionActiva = { tipo: 'revertir', inicio: Date.now() };
    try {
      const r = consola.revertir(id, version);
      operacionActiva = null;
      return json(res, 200, { ok: true, ...r, ...obtenerClientes() });
    } catch (e) {
      operacionActiva = null;
      return json(res, 400, { error: e.message || String(e) });
    }
  }

  if (metodo === 'GET' && pathname === '/api/salud') {
    return json(res, 200, { ok: true, operacionActiva });
  }

  return json(res, 404, { error: 'No encontrado' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + HOST + ':' + PORT);
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return servirPanel(res);
    }
    if (url.pathname.startsWith('/api/')) {
      return await manejarApi(req, res, url);
    }
    return json(res, 404, { error: 'No encontrado' });
  } catch (e) {
    return json(res, 500, { error: e.message || String(e) });
  }
});

server.listen(PORT, HOST, () => {
  const url = 'http://' + HOST + ':' + PORT;
  console.log('Panel de administración listo en ' + url);
  console.log('Presiona Ctrl+C para detenerlo.');
  // Abrir navegador en Windows solo si no se pide lo contrario.
  if (process.env.NO_OPEN !== '1') {
    try {
      const { exec } = require('child_process');
      exec('start "" "' + url + '"', { windowsHide: true });
    } catch (_) {}
  }
});
