// Prueba local de la logica de instalacion de la plantilla (sin Google).
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'plantilla', 'Codigo.js'), 'utf8');

// ---- Mocks minimos de Apps Script ----
class FakeRange {
  constructor(sheet, row, col, nRows, nCols) {
    this.sheet = sheet; this.row = row; this.col = col;
    this.nRows = nRows; this.nCols = nCols;
  }
  merge() { this.merged = true; return this; }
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
  getSheetByName(n) { return this.hojas.find(h => h.name === n) || null; }
  insertSheet(n, pos) {
    const h = new FakeSheet(n);
    if (pos === 0) this.hojas.unshift(h); else this.hojas.push(h);
    return h;
  }
  getSheets() { return this.hojas.slice(); }
}

const props = new Map();
const hojasCreadas = new Map();
const contexto = {
  console,
  Logger: { log: () => {} },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => null,
    openById: (id) => hojasCreadas.get(id) || null,
    create: (nombre) => { const s = new FakeSpreadsheet('FAKE_ID'); hojasCreadas.set('FAKE_ID', s); return s; },
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: k => props.has(k) ? props.get(k) : null,
      setProperty: (k, v) => props.set(k, v),
    }),
  },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  Utilities: {
    formatDate: () => '2026-01-01',
    base64Encode: b => b,
  },
  Session: { getScriptTimeZone: () => 'America/Santiago' },
  HtmlService: {},
  CalendarApp: {},
  UrlFetchApp: {},
};
vm.createContext(contexto);
vm.runInContext(codigo, contexto, { filename: 'Codigo.js' });

console.log('estaInstalada (antes):', contexto.estaInstalada());
const r = contexto.instalarPlantilla();
console.log('instalarPlantilla ->', r);
console.log('SPREADSHEET_ID guardado:', props.get('SPREADSHEET_ID'));
console.log('estaInstalada (despues):', contexto.estaInstalada());

const ss = contexto.getSS();
const pedidos = ss.getSheetByName('Pedidos');
const historial = ss.getSheetByName('Historial');
console.log('Hoja Pedidos existe:', !!pedidos, '| congeladas:', pedidos && pedidos.frozen);
console.log('Encabezado Pedidos fila 5:', pedidos && pedidos.leer({ row: 5, col: 2, nRows: 1, nCols: 11 })[0]);
console.log('Titulo Pedidos B1:', pedidos && pedidos.leer({ row: 1, col: 2, nRows: 1, nCols: 1 })[0][0]);
console.log('Encabezado Historial fila 1:', historial && historial.leer({ row: 1, col: 2, nRows: 1, nCols: 11 })[0]);
console.log('Config guardada:', JSON.parse(props.get('APP_CONFIG')).estados);

