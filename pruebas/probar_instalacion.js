// Pruebas locales de la lógica de instalación de la plantilla (sin Google).
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'plantilla', 'Codigo.js'), 'utf8');

// ---- Mocks mínimos de Apps Script ----
class FakeRange {
  constructor(sheet, row, col, nRows, nCols) {
    this.sheet = sheet; this.row = row; this.col = col;
    this.nRows = nRows; this.nCols = nCols;
  }
  merge() { return this; }
  setValue(v) { this.value = v; this.sheet.escribir(this); return this; }
  setValues(v) { this.values = v; this.sheet.escribir(this); return this; }
  setFontSize() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
  setVerticalAlignment() { return this; }
  setHorizontalAlignment() { return this; }
  getValues() { return this.sheet.leer(this); }
}
class FakeSheet {
  constructor(name) { this.name = name; this.celdas = new Map(); this.frozen = 0; }
  getName() { return this.name; }
  getLastRow() {
    let max = 0;
    for (const k of this.celdas.keys()) max = Math.max(max, Number(k.split(':')[0]));
    return max;
  }
  getRange(row, col, nRows = 1, nCols = 1) { return new FakeRange(this, row, col, nRows, nCols); }
  setRowHeight() {}
  setFrozenRows(n) { this.frozen = n; }
  escribir(r) {
    if (r.values) {
      for (let i = 0; i < r.values.length; i++)
        for (let j = 0; j < r.values[i].length; j++)
          this.celdas.set((r.row + i) + ':' + (r.col + j), r.values[i][j]);
    } else if (r.value !== undefined) {
      this.celdas.set(r.row + ':' + r.col, r.value);
    }
  }
  leer(r) {
    const out = [];
    for (let i = 0; i < r.nRows; i++) {
      const fila = [];
      for (let j = 0; j < r.nCols; j++) fila.push(this.celdas.get((r.row + i) + ':' + (r.col + j)) || '');
      out.push(fila);
    }
    return out;
  }
}
class FakeSpreadsheet {
  constructor(id) { this.id = id; this.hojas = [new FakeSheet('Hoja 1')]; }
  getId() { return this.id; }
  getName() { return 'Hoja de prueba'; }
  getSheetByName(n) { return this.hojas.find(h => h.name === n) || null; }
  insertSheet(n, pos) {
    const h = new FakeSheet(n);
    if (pos === 0) this.hojas.unshift(h); else this.hojas.push(h);
    return h;
  }
  getSheets() { return this.hojas.slice(); }
}

function crearEntorno() {
  const props = new Map();
  const hojas = new Map();
  const estado = { activa: null };

  const ssPorId = id => {
    if (!hojas.has(id)) hojas.set(id, new FakeSpreadsheet(id));
    return hojas.get(id);
  };

  const ui = {
    createMenu: () => ({
      addItem: function () { return this; },
      addToUi: () => {}
    }),
    alert: () => {},
  };

  const contexto = {
    console,
    Logger: { log: () => {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => estado.activa,
      openById: id => ssPorId(id),
      create: nombre => ssPorId('CREADO_' + nombre),
      getUi: () => ui,
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => props.has(k) ? props.get(k) : null,
        setProperty: (k, v) => props.set(k, v),
      }),
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: { formatDate: () => '2026-01-01', base64Encode: b => b },
    Session: { getScriptTimeZone: () => 'America/Santiago' },
    HtmlService: {},
    CalendarApp: {},
    UrlFetchApp: {},
  };
  vm.createContext(contexto);
  vm.runInContext(codigo, contexto, { filename: 'Codigo.js' });

  return { contexto, props, hojas, estado, ssPorId };
}

function comprobar(nombre, condicion) {
  console.log((condicion ? 'OK   ' : 'FALLA') + '  ' + nombre);
  if (!condicion) process.exitCode = 1;
}

const ENCABEZADO = ['ID', 'Cliente', 'Teléfono', 'Producto', 'Cantidad', 'Monto',
  'Fecha Pedido', 'Fecha Entrega', 'Estado', 'Prioridad', 'Notas'];

// ---- Caso 1: instalación desde la hoja (menú), con hoja activa ----
{
  const { contexto, props, estado, ssPorId } = crearEntorno();
  const ss = ssPorId('HOJA_MENU');
  estado.activa = ss;
  comprobar('menú: antes no está instalada', contexto.estaInstalada() === false);
  comprobar('menú: instalarPlantilla devuelve ok', contexto.instalarPlantilla() === 'ok');
  comprobar('menú: guarda el ID de la hoja', props.get('SPREADSHEET_ID') === 'HOJA_MENU');
  comprobar('menú: queda instalada', contexto.estaInstalada() === true);
  const pedidos = ss.getSheetByName('Pedidos');
  comprobar('menú: crea Pedidos con encabezado en fila 5',
    JSON.stringify(pedidos.leer({ row: 5, col: 2, nRows: 1, nCols: 11 })[0]) === JSON.stringify(ENCABEZADO));
  comprobar('menú: congela 5 filas', pedidos.frozen === 5);
  comprobar('menú: crea Historial con encabezado en fila 1',
    JSON.stringify(ss.getSheetByName('Historial').leer({ row: 1, col: 2, nRows: 1, nCols: 11 })[0]) === JSON.stringify(ENCABEZADO));
}

// ---- Caso 2: web app sin hoja activa ni ID -> error claro, y luego URL ----
{
  const { contexto, props, ssPorId } = crearEntorno();
  const ss = ssPorId('HOJA_WEB');
  comprobar('web: sin hoja no está instalada', contexto.estaInstalada() === false);

  let fallo = null;
  try { contexto.instalarPlantilla(); } catch (e) { fallo = e.message; }
  comprobar('web: sin hoja da error explicativo', !!fallo && /menú|URL/i.test(fallo));

  const url = 'https://docs.google.com/spreadsheets/d/HOJA_WEB/edit#gid=0';
  comprobar('web: extrae el ID de la URL', contexto.extraerIdHoja_(url) === 'HOJA_WEB');
  comprobar('web: instalarPlantillaConUrl devuelve ok', contexto.instalarPlantillaConUrl(url) === 'ok');
  comprobar('web: guarda el ID elegido', props.get('SPREADSHEET_ID') === 'HOJA_WEB');
  comprobar('web: queda instalada', contexto.estaInstalada() === true);
  comprobar('web: crea Pedidos en la hoja indicada', !!ss.getSheetByName('Pedidos'));
}

// ---- Caso 3: onOpen guarda el ID sin instalar todavía ----
{
  const { contexto, props, estado, ssPorId } = crearEntorno();
  estado.activa = ssPorId('HOJA_OPEN');
  contexto.onOpen();
  comprobar('onOpen: guarda el ID de la hoja', props.get('SPREADSHEET_ID') === 'HOJA_OPEN');
  comprobar('onOpen: no instala por sí solo', contexto.estaInstalada() === false);
}

// ---- Caso 4: configuración por defecto neutral ----
{
  const { contexto, props, estado, ssPorId } = crearEntorno();
  estado.activa = ssPorId('HOJA_CFG');
  contexto.instalarPlantilla();
  const cfg = JSON.parse(props.get('APP_CONFIG'));
  comprobar('config: incluye Completado', !!cfg.estados.Completado);
  comprobar('config: OpenWA vacío por defecto', cfg.openwa.baseUrl === '');
}

console.log('\nPruebas terminadas.');
