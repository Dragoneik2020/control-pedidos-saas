// Servidor local para capturar webhooks de OpenWA durante el spike.
// Uso: npm run webhook:listen  (escucha en http://0.0.0.0:8788 por defecto)
import http from 'node:http';
import fs from 'node:fs';
import { loadEnv, statePath, info } from './lib.mjs';

loadEnv();

const port = Number(process.env.WEBHOOK_PORT || 8788);
const host = process.env.WEBHOOK_HOST || '0.0.0.0';
const logFile = statePath('webhooks.log');

const server = http.createServer((req, res) => {
  let body = '';
  let tooBig = false;
  req.on('data', (chunk) => {
    if (tooBig) return;
    body += chunk;
    if (body.length > 1_000_000) {
      tooBig = true;
      req.destroy();
    }
  });
  req.on('end', () => {
    const entry = {
      receivedAt: new Date().toISOString(),
      method: req.method,
      path: req.url,
      headers: req.headers,
      bodyBytes: Buffer.byteLength(body),
      body: body.slice(0, 20000),
    };
    try {
      fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', 'utf8');
    } catch (e) {
      console.error('No se pudo escribir el log:', e.message);
    }
    console.log('');
    console.log(`[${entry.receivedAt}] ${entry.method} ${entry.path} (${entry.bodyBytes} bytes)`);
    console.log(JSON.stringify(entry.headers, null, 2));
    console.log(entry.body || '(sin cuerpo)');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
});

server.listen(port, host, () => {
  info(`Escuchando webhooks en http://${host}:${port}`);
  info(`Log: ${logFile}`);
  console.log('Configura en OpenWA una URL de webhook que apunte a esta dirección (o usa una URL pública si OpenWA no está en la misma máquina).');
  console.log('Cada petición se imprime en pantalla y se agrega a .spike/webhooks.log');
});
