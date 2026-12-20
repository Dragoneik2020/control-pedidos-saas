// Spike de Google Sheets: crea hoja con esquema v2, escribe/lee un pedido, valida y mide latencia.
// Uso: node src/sheets-spike.mjs <create|write-order|read|verify|bench> [--sheet ID] [n]
import crypto from 'node:crypto';
import {
  loadEnv,
  statePath,
  readJson,
  writeJson,
  todayInTimeZone,
  addDays,
  ok,
  info,
  warn,
} from './lib.mjs';
import { getAccessToken } from './google-auth.mjs';

const HEADERS = [
  'ID', 'Cliente', 'Teléfono', 'Producto', 'Cantidad', 'Monto',
  'Fecha Pedido', 'Fecha Entrega', 'Estado', 'Prioridad', 'Notas', 'Pagado',
];

function defaultTimeZone() {
  loadEnv();
  return process.env.SPIKE_TIMEZONE || 'America/Santiago';
}

function sheetStateFile() {
  return statePath('sheet.json');
}

async function api(path, { method = 'GET', body } = {}) {
  const token = await getAccessToken();
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`https://sheets.googleapis.com/v4/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const detail = data?.error?.message || text || `HTTP ${res.status}`;
    let msg = `Sheets API ${res.status}: ${detail}`;
    if (res.status === 401) {
      msg += '\nSugerencia: el access token puede estar revocado o vencido. Prueba npm run google:refresh o npm run google:login.';
    }
    if (res.status === 429) {
      msg += '\nSugerencia: cuota de Sheets API excedida; revisa cuotas en Google Cloud Console.';
    }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

function resolveContext() {
  const idx = process.argv.indexOf('--sheet');
  const argSheet = idx >= 0 ? process.argv[idx + 1] : null;
  const state = readJson(sheetStateFile(), null) || {};
  const spreadsheetId = argSheet || state.spreadsheetId;
  if (!spreadsheetId) {
    console.error('No hay hoja en .spike/sheet.json. Ejecuta primero: npm run sheets:create');
    process.exit(1);
  }
  return {
    spreadsheetId,
    timeZone: state.timeZone || defaultTimeZone(),
    tenantId: state.tenantId || null,
  };
}

function normalizeDateCell(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Número de serie de Sheets (época 1899-12-30).
    const ms = Math.round((value - 25569) * 86400 * 1000);
    return new Date(ms).toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return s;
}

function mapOrder(row) {
  return {
    id: String(row[0] ?? '').trim(),
    client: row[1] ?? '',
    phone: row[2] ?? '',
    product: row[3] ?? '',
    quantity: Number(row[4] ?? 1),
    amount: Number(row[5] ?? 0),
    orderDate: normalizeDateCell(row[6]),
    deliveryDate: normalizeDateCell(row[7]),
    status: String(row[8] ?? 'Pendiente'),
    priority: String(row[9] ?? 'Media'),
    notes: String(row[10] ?? ''),
    paid: row[11] === true || String(row[11]).toUpperCase() === 'TRUE',
  };
}

function parseOrders(values, dataStartRow) {
  const headers = values.length ? values[0].map((v) => String(v ?? '').trim()) : [];
  const dataRows = values.slice(1);
  const orders = [];
  dataRows.forEach((row, idx) => {
    const id = String(row?.[0] ?? '').trim();
    if (!id) return;
    orders.push({ sheetRow: dataStartRow + idx, ...mapOrder(row) });
  });
  return { headers, dataRows, orders };
}

function parseMeta(values) {
  const meta = {};
  const rows = {};
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i]?.[0] ?? '').trim();
    if (!key) continue;
    meta[key] = values[i]?.[1];
    rows[key] = i + 1; // fila real (1-based): values[0] es la fila 1
  }
  return { meta, rows };
}

async function readAll(spreadsheetId) {
  const params = new URLSearchParams({
    valueRenderOption: 'UNFORMATTED_VALUE',
    dateTimeRenderOption: 'FORMATTED_STRING',
  });
  params.append('ranges', 'Pedidos!B5:M');
  params.append('ranges', 'Historial!B1:M');
  params.append('ranges', '_meta!A1:C');
  const res = await api(`spreadsheets/${spreadsheetId}/values:batchGet?${params.toString()}`);
  const [pRange = {}, hRange = {}, mRange = {}] = res.valueRanges || [];
  const pedidos = parseOrders(pRange.values || [], 6);
  const historial = parseOrders(hRange.values || [], 2);
  const meta = parseMeta((mRange.values || []).slice());
  // No se usa el estado para la zona horaria aquí: las fechas ya son texto.
  return { pedidos, historial, meta };
}

function buildCreateRequests(ids) {
  const { pedidos, historial, meta } = ids;
  const reqs = [];

  // Título B1:M1 en Pedidos
  const titleRange = {
    sheetId: pedidos, startRowIndex: 0, endRowIndex: 1,
    startColumnIndex: 1, endColumnIndex: 13,
  };
  reqs.push({ mergeCells: { range: titleRange, mergeType: 'MERGE_ALL' } });
  reqs.push({
    repeatCell: {
      range: titleRange,
      cell: {
        userEnteredFormat: {
          horizontalAlignment: 'CENTER',
          textFormat: { bold: true, fontSize: 16 },
        },
      },
      fields: 'userEnteredFormat(horizontalAlignment,textFormat)',
    },
  });

  // Encabezados con estilo (Pedidos fila 5, Historial fila 1) + formato texto
  for (const [sheetId, headerRow] of [[pedidos, 4], [historial, 0]]) {
    const range = {
      sheetId, startRowIndex: headerRow, endRowIndex: headerRow + 1,
      startColumnIndex: 1, endColumnIndex: 13,
    };
    reqs.push({
      repeatCell: {
        range,
        cell: {
          userEnteredFormat: {
            textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
            backgroundColor: { red: 0.118, green: 0.161, blue: 0.231 },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(textFormat,backgroundColor,verticalAlignment)',
      },
    });
  }

  // Columnas H:I (fechas) como texto en ambas pestañas
  for (const [sheetId, startRow] of [[pedidos, 4], [historial, 0]]) {
    reqs.push({
      repeatCell: {
        range: {
          sheetId, startRowIndex: startRow, endRowIndex: 1000,
          startColumnIndex: 7, endColumnIndex: 9,
        },
        cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' } } },
        fields: 'userEnteredFormat.numberFormat',
      },
    });
  }

  // Ocultar columna M (índice 12) en Pedidos e Historial
  for (const sheetId of [pedidos, historial]) {
    reqs.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: 12, endIndex: 13 },
        properties: { hidden: true },
        fields: 'hidden',
      },
    });
  }

  // _meta: primera columna en negrita
  reqs.push({
    repeatCell: {
      range: { sheetId: meta, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 3 },
      cell: { userEnteredFormat: { textFormat: { bold: true } } },
      fields: 'userEnteredFormat.textFormat',
    },
  });

  return reqs;
}

async function create() {
  loadEnv();
  const timeZone = defaultTimeZone();
  const title = `Pedidos — Spike SaaS ${new Date().toISOString().slice(0, 10)}`;
  const ss = await api('spreadsheets', {
    method: 'POST',
    body: {
      properties: { title, locale: 'es_CL', timeZone },
      sheets: [
        {
          properties: {
            title: 'Pedidos', sheetType: 'GRID',
            gridProperties: { rowCount: 1000, columnCount: 13, frozenRowCount: 5 },
          },
        },
        {
          properties: {
            title: 'Historial', sheetType: 'GRID',
            gridProperties: { rowCount: 1000, columnCount: 13, frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: '_meta', sheetType: 'GRID', hidden: true,
            gridProperties: { rowCount: 30, columnCount: 4 },
          },
        },
      ],
    },
  });

  const spreadsheetId = ss.spreadsheetId;
  const sheetIdByTitle = Object.fromEntries(
    (ss.sheets || []).map((s) => [s.properties.title, s.properties.sheetId])
  );
  ok(`Hoja creada: ${spreadsheetId}`);

  await api(`spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: {
      requests: buildCreateRequests({
        pedidos: sheetIdByTitle.Pedidos,
        historial: sheetIdByTitle.Historial,
        meta: sheetIdByTitle._meta,
      }),
    },
  });
  ok('Formato aplicado (encabezados, fechas como texto, columna M oculta, _meta oculta).');

  const tenantId = crypto.randomUUID();
  const metaRows = [
    ['clave', 'valor', 'nota'],
    ['schema_version', 2, 'Versión del esquema de la hoja'],
    ['tenant_id', tenantId, 'UUID del tenant en el SaaS (spike)'],
    ['next_order_seq', 1, 'Siguiente número para ID de pedido'],
    ['installed_at', new Date().toISOString(), 'Fecha de instalación'],
    ['app', 'control-pedidos-saas', 'Aplicación que gestiona la hoja'],
  ];

  await api(`spreadsheets/${spreadsheetId}/values:batchUpdate`, {
    method: 'POST',
    body: {
      valueInputOption: 'RAW',
      data: [
        { range: 'Pedidos!B1', values: [['CONTROL DE PEDIDOS']] },
        { range: 'Pedidos!B5:M5', values: [HEADERS] },
        { range: 'Historial!B1:M1', values: [HEADERS] },
        { range: '_meta!A1:C6', values: metaRows },
      ],
    },
  });
  ok('Encabezados y _meta escritos.');

  const url = ss.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const state = {
    spreadsheetId,
    spreadsheetUrl: url,
    title,
    timeZone,
    tenantId,
    createdAt: new Date().toISOString(),
  };
  writeJson(sheetStateFile(), state);

  console.log('');
  info('Guarda esta URL para revisarla en el navegador:');
  console.log('  ' + url);
  console.log('');
  console.log('Siguientes pasos:');
  console.log('  npm run sheets:write    (escribe un pedido de prueba y actualiza next_order_seq)');
  console.log('  npm run sheets:read     (lee y muestra el contenido)');
  console.log('  npm run sheets:verify   (valida esquema y metadatos)');
  console.log('  npm run sheets:bench    (mide latencia de lectura)');
}

async function writeOrder() {
  loadEnv();
  const ctx = resolveContext();
  const all = await readAll(ctx.spreadsheetId);

  const nextSeq = Number(all.meta.meta.next_order_seq) || 1;
  const orderId = `PED-${String(nextSeq).padStart(3, '0')}`;

  let offset = all.pedidos.dataRows.findIndex((r) => !r || !String(r?.[0] ?? '').trim());
  if (offset === -1) offset = all.pedidos.dataRows.length;
  const sheetRow = 6 + offset;

  const today = todayInTimeZone(ctx.timeZone);
  const order = {
    id: orderId,
    client: 'Cliente de prueba',
    phone: '+56912345678',
    product: 'Producto de prueba (spike)',
    quantity: 2,
    amount: 9000,
    orderDate: today,
    deliveryDate: addDays(today, 2),
    status: 'Pendiente',
    priority: 'Media',
    notes: '=NO ES FORMULA (prueba RAW)',
    paid: true,
  };
  const row = [
    order.id, order.client, order.phone, order.product, order.quantity, order.amount,
    order.orderDate, order.deliveryDate, order.status, order.priority, order.notes, order.paid,
  ];

  const data = [{ range: `Pedidos!B${sheetRow}:M${sheetRow}`, values: [row] }];
  const metaRow = all.meta.rows.next_order_seq;
  if (metaRow) {
    data.push({ range: `_meta!B${metaRow}`, values: [[nextSeq + 1]] });
  } else {
    warn('No se encontró next_order_seq en _meta; no se actualiza el contador.');
  }

  const t0 = performance.now();
  const res = await api(`spreadsheets/${ctx.spreadsheetId}/values:batchUpdate`, {
    method: 'POST',
    body: { valueInputOption: 'RAW', data },
  });
  const elapsed = Math.round(performance.now() - t0);
  ok(
    `Pedido ${order.id} escrito en Pedidos fila ${sheetRow} en ${elapsed} ms ` +
      `(celdas actualizadas: ${res.totalUpdatedCells ?? '?'})`
  );

  const after = await readAll(ctx.spreadsheetId);
  const found = after.pedidos.orders.find((o) => o.id === order.id);
  if (!found) {
    warn('No se encontró el pedido al releer la hoja.');
    process.exitCode = 1;
    return;
  }
  ok(
    'Lectura de verificación: ' +
      JSON.stringify({
        id: found.id,
        orderDate: found.orderDate,
        deliveryDate: found.deliveryDate,
        paid: found.paid,
        amount: found.amount,
      })
  );
  if (found.notes === order.notes) {
    ok('Prueba RAW: el texto que empieza con "=" se guardó literal (no es fórmula).');
  } else {
    warn(`Prueba RAW FALLÓ: se esperaba "${order.notes}" y se leyó "${found.notes}".`);
  }
  info(`next_order_seq ahora es: ${after.meta.meta.next_order_seq}`);
}

async function read() {
  loadEnv();
  const ctx = resolveContext();
  const all = await readAll(ctx.spreadsheetId);
  console.log('Pedidos (activos):', all.pedidos.orders.length);
  console.log('Historial:', all.historial.orders.length);
  console.log('_meta:', JSON.stringify(all.meta.meta, null, 2));
  console.log('\nPrimeros pedidos activos:');
  console.log(JSON.stringify(all.pedidos.orders.slice(0, 3), null, 2));
  if (all.historial.orders.length) {
    console.log('\nPrimeros pedidos del historial:');
    console.log(JSON.stringify(all.historial.orders.slice(0, 3), null, 2));
  }
}

async function verify() {
  loadEnv();
  const ctx = resolveContext();
  const all = await readAll(ctx.spreadsheetId);
  const problems = [];

  const sameHeaders = (h) =>
    h.length === HEADERS.length && h.every((v, i) => v === HEADERS[i]);
  if (!sameHeaders(all.pedidos.headers)) {
    problems.push(`Encabezados de Pedidos no coinciden: ${JSON.stringify(all.pedidos.headers)}`);
  }
  if (!sameHeaders(all.historial.headers)) {
    problems.push(`Encabezados de Historial no coinciden: ${JSON.stringify(all.historial.headers)}`);
  }
  const meta = all.meta.meta;
  if (Number(meta.schema_version) !== 2) problems.push(`schema_version esperado 2, leído ${meta.schema_version}`);
  if (meta.app !== 'control-pedidos-saas') problems.push(`app esperada control-pedidos-saas, leída ${meta.app}`);
  if (ctx.tenantId && meta.tenant_id !== ctx.tenantId) {
    problems.push(`tenant_id de _meta (${meta.tenant_id}) no coincide con la hoja local (${ctx.tenantId})`);
  }
  const seq = Number(meta.next_order_seq);
  if (!Number.isInteger(seq) || seq < 1) problems.push(`next_order_seq inválido: ${meta.next_order_seq}`);

  const ids = [...all.pedidos.orders, ...all.historial.orders].map((o) => o.id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) problems.push(`IDs duplicados: ${[...new Set(dup)].join(', ')}`);

  const maxNum = Math.max(0, ...ids.map((id) => {
    const m = /^PED-(\d+)$/.exec(id);
    return m ? Number(m[1]) : 0;
  }));
  if (maxNum >= seq) problems.push(`next_order_seq (${seq}) debe ser mayor que el mayor ID existente (${maxNum})`);

  console.log('Resumen de verificación:');
  console.log(`  Pedidos activos: ${all.pedidos.orders.length}`);
  console.log(`  Historial:       ${all.historial.orders.length}`);
  console.log(`  schema_version:  ${meta.schema_version}`);
  console.log(`  next_order_seq:  ${meta.next_order_seq}`);
  console.log('');

  if (problems.length) {
    console.error('VERIFICACIÓN CON PROBLEMAS:');
    problems.forEach((p) => console.error(' - ' + p));
    process.exitCode = 1;
  } else {
    ok('Esquema v2 válido, _meta correcta, IDs únicos y contador consistente.');
  }
}

async function bench() {
  loadEnv();
  const ctx = resolveContext();
  const n = Math.max(1, Number(process.argv[3]) || 10);
  const times = [];
  info(`Midiendo ${n} lecturas completas (Pedidos + Historial + _meta) contra Sheets API...`);
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    await readAll(ctx.spreadsheetId);
    const ms = Math.round(performance.now() - t0);
    times.push(ms);
    console.log(`  #${i + 1}: ${ms} ms`);
  }
  const sorted = [...times].sort((a, b) => a - b);
  const avg = Math.round(times.reduce((a, b) => a + b, 0) / n);
  const p95 = sorted[Math.min(n - 1, Math.ceil(n * 0.95) - 1)];
  console.log('');
  console.log(`Latencia lectura completa: avg=${avg} ms  min=${sorted[0]} ms  max=${sorted[n - 1]} ms  p95=${p95} ms`);
  console.log(`Techo aproximado de lecturas/min (1 request por lectura, secuencial): ~${Math.round(60000 / Math.max(1, p95))}`);
  info('Registra estos números en saas/spike/RESULTADOS.md (incluyendo la latencia de escritura de sheets:write).');
}

const commands = { create, 'write-order': writeOrder, read, verify, bench };
const command = process.argv[2];
if (!command || !commands[command]) {
  console.log('Uso: node src/sheets-spike.mjs <create|write-order|read|verify|bench> [--sheet ID] [n]');
  process.exit(1);
}

Promise.resolve(commands[command]()).catch((e) => {
  console.error('\nERROR:', e.message);
  process.exit(1);
});
