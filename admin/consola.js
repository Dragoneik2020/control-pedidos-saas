#!/usr/bin/env node
/*
 * Consola de administración de "Control de Pedidos".
 *
 * Requisitos:
 *  - clasp instalado y con sesión iniciada (tu cuenta administradora).
 *  - Tu cuenta debe tener acceso de EDICIÓN al proyecto Apps Script de cada cliente.
 *  - Cada cliente debe ser una copia de la plantilla (script vinculado a su hoja).
 *
 * Uso:
 *   node consola.js listar
 *   node consola.js agregar --id negocio --negocio "Nombre" --hoja ID --script ID --deployment ID
 *   node consola.js estado
 *   node consola.js actualizar --confirmar [--id negocio]
 *   node consola.js revertir negocio 12
 */
process.noDeprecation = true;
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const BASE = __dirname;
const REGISTRO = path.join(BASE, 'clientes.json');
const PLANTILLA = path.join(BASE, '..', 'plantilla');
const TRABAJO = path.join(os.homedir(), '.control-pedidos-admin');
const ARCHIVOS = ['Codigo.js', 'Index.html'];

// ---------- utilidades ----------

function leerRegistro() {
  if (!fs.existsSync(REGISTRO)) return { clientes: [] };
  return JSON.parse(fs.readFileSync(REGISTRO, 'utf8'));
}

function guardarRegistro(reg) {
  fs.writeFileSync(REGISTRO, JSON.stringify(reg, null, 2) + '\n', 'utf8');
}

function huellaPlantilla() {
  const h = crypto.createHash('sha256');
  for (const f of ARCHIVOS) h.update(fs.readFileSync(path.join(PLANTILLA, f)));
  return h.digest('hex').slice(0, 12);
}

function clasp(args, cwd) {
  // En Windows clasp es un .cmd y exige shell; por eso hay que citar los
  // argumentos con espacios (por ejemplo, la descripcion de la version).
  const argsSeguros = args.map(a => {
    const t = String(a);
    return /[\s"]/.test(t) ? '"' + t.replace(/"/g, '\\"') + '"' : t;
  });
  const r = spawnSync('clasp', argsSeguros, { cwd, encoding: 'utf8', shell: true });
  const salida = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0) {
    throw new Error(salida.trim() || ('clasp ' + args[0] + ' fallo'));
  }
  return salida;
}

function prepararCarpeta(cliente) {
  const dir = path.join(TRABAJO, cliente.id);
  fs.mkdirSync(dir, { recursive: true });
  // La copia local es desechable: se limpia antes de cada pull para no
  // re-subir archivos que ya se hayan borrado en el proyecto remoto.
  for (const entrada of fs.readdirSync(dir)) {
    if (entrada === '.clasp.json') continue;
    fs.rmSync(path.join(dir, entrada), { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(dir, '.clasp.json'), JSON.stringify({
    scriptId: cliente.scriptId,
    rootDir: '',
    scriptExtensions: ['.js', '.gs'],
    htmlExtensions: ['.html'],
    jsonExtensions: ['.json'],
    filePushOrder: [],
    skipSubdirectories: false
  }, null, 2));
  return dir;
}

function verificarEstructura(dir, cliente) {
  const archivos = fs.readdirSync(dir);
  const js = archivos.filter(f => /\.(js|gs)$/i.test(f) && f !== 'appsscript.json');
  const html = archivos.filter(f => /\.html?$/i.test(f));
  if (!js.includes('Codigo.js') || !html.includes('Index.html')) {
    if (js.length || html.length) {
      throw new Error(
        'El proyecto de "' + cliente.id + '" no usa los nombres esperados ' +
        '(Codigo.js / Index.html). Archivos: ' + archivos.join(', ') +
        '. Revisalo a mano antes de actualizar.'
      );
    }
  }
}

function ultimaVersion(dir) {
  const salida = clasp(['list-versions'], dir);
  const nums = [...salida.matchAll(/^(\d+)\s*-/gm)].map(m => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

function versionDeployment(dir, deploymentId) {
  const salida = clasp(['list-deployments'], dir);
  const re = /^-\s+(\S+)\s+@(\S+)/gm;
  let m;
  while ((m = re.exec(salida))) {
    if (m[1] === deploymentId) return m[2];
  }
  return null;
}

// ---------- comandos ----------

function listar() {
  const { clientes } = leerRegistro();
  if (!clientes.length) {
    console.log('No hay clientes registrados. Usa "agregar".');
    return;
  }
  console.log(pad('ID', 18) + pad('NEGOCIO', 26) + pad('ESTADO', 10) + pad('VERSION', 10) + 'HOJA');
  console.log('-'.repeat(90));
  for (const c of clientes) {
    console.log(
      pad(c.id, 18) +
      pad(c.negocio || '', 26) +
      pad(c.estado || 'activo', 10) +
      pad(c.ultimaVersion != null ? String(c.ultimaVersion) : '-', 10) +
      (c.hojaId || '-')
    );
  }
}

function agregar(opts) {
  const requeridos = ['id', 'negocio', 'script', 'deployment'];
  const faltan = requeridos.filter(k => !opts[k]);
  if (faltan.length) {
    throw new Error('Faltan datos: ' + faltan.map(f => '--' + f).join(', '));
  }
  const id = String(opts.id || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,48}$/i.test(id)) {
    throw new Error('El id debe tener 2-49 caracteres y solo usar letras, números, punto, guion o guion bajo.');
  }
  const reg = leerRegistro();
  if (reg.clientes.some(c => c.id === id)) {
    throw new Error('Ya existe un cliente con id "' + id + '".');
  }
  const cliente = {
    id,
    negocio: String(opts.negocio || '').trim(),
    contacto: String(opts.contacto || '').trim(),
    hojaId: String(opts.hoja || '').trim(),
    scriptId: String(opts.script || '').trim(),
    deploymentId: String(opts.deployment || '').trim(),
    estado: String(opts.estado || 'activo').trim() || 'activo',
    alta: new Date().toISOString().slice(0, 10),
    ultimaVersion: null,
    ultimaActualizacion: null,
    huella: null,
    notas: String(opts.notas || '').trim()
  };
  reg.clientes.push(cliente);
  guardarRegistro(reg);
  return cliente;
}

function estado(opts, log) {
  log = log || (() => {});
  const reg = leerRegistro();
  const lista = (reg.clientes || []).filter(c => !opts || !opts.id || c.id === opts.id);
  if (!lista.length) {
    const msg = opts && opts.id ? 'No existe el cliente "' + opts.id + '".' : 'No hay clientes registrados.';
    log(msg);
    return { huellaPlantilla: huellaPlantilla(), resultados: [], mensaje: msg };
  }
  const actual = huellaPlantilla();
  log('Codigo actual de la plantilla: ' + actual);
  const resultados = [];

  for (const c of lista) {
    if (c.estado && c.estado !== 'activo') {
      const r = {
        id: c.id, negocio: c.negocio, estado: c.estado,
        deploy: null, ultimaRemota: null, codigo: '-', resultado: 'omitido', detalle: 'omitido (' + c.estado + ')'
      };
      resultados.push(r);
      log(c.id + ': omitido (' + c.estado + ')');
      continue;
    }
    try {
      log(c.id + ': consultando...');
      const dir = prepararCarpeta(c);
      clasp(['pull'], dir);
      verificarEstructura(dir, c);
      const deploy = versionDeployment(dir, c.deploymentId);
      const ultima = ultimaVersion(dir);
      const alDia = c.huella === actual;
      const r = {
        id: c.id, negocio: c.negocio, estado: c.estado,
        deploy, ultimaRemota: ultima, codigo: alDia ? 'igual' : 'distinto',
        resultado: alDia ? 'al dia' : 'desactualizado',
        detalle: alDia ? 'Al día' : 'Desactualizado'
      };
      resultados.push(r);
      log(c.id + ': ' + (alDia ? 'al día' : 'desactualizado') + ' (deploy ' + (deploy == null ? '?' : '@' + deploy) + ', remota v' + ultima + ')');
    } catch (e) {
      const detalle = primeraLinea(e.message);
      const r = {
        id: c.id, negocio: c.negocio, estado: c.estado,
        deploy: null, ultimaRemota: null, codigo: '-', resultado: 'error', detalle
      };
      resultados.push(r);
      log(c.id + ': ERROR - ' + detalle);
    }
  }
  return { huellaPlantilla: actual, resultados };
}

function actualizar(opts, log) {
  log = log || (() => {});
  opts = opts || {};
  const reg = leerRegistro();
  const actual = huellaPlantilla();
  const activos = reg.clientes.filter(c =>
    (!opts.id || c.id === opts.id) && (!c.estado || c.estado === 'activo')
  );
  const alDia = activos.filter(c => c.huella === actual);
  // Por defecto solo actualiza a quien esta atrasado; --todos fuerza a todos.
  const objetivo = opts.todos ? activos : activos.filter(c => c.huella !== actual);

  if (!objetivo.length) {
    const msg = activos.length
      ? 'Todos los clientes activos ya están al día. Usa --todos para forzar.'
      : 'No hay clientes que coincidan.';
    log(msg);
    return { ok: 0, fallos: 0, omitidos: alDia.length, mensaje: msg, resultados: [] };
  }
  if (alDia.length && objetivo.length !== activos.length && !opts.todos) {
    log('Omitidos por estar al día: ' + alDia.map(c => c.id).join(', '));
  }
  if (!opts.confirmar) {
    log('Simulación (agrega --confirmar para ejecutar de verdad)');
    const resultados = objetivo.map(c => ({
      id: c.id, estado: 'simulado', detalle: (c.scriptId && c.deploymentId) ? 'Se actualizaría' : 'Falta scriptId/deploymentId'
    }));
    resultados.forEach(r => log('  ' + r.id + ': ' + r.detalle));
    return { ok: 0, fallos: 0, omitidos: alDia.length, simulacion: true, resultados };
  }

  const descripcion = 'Actualizacion automatica ' + new Date().toISOString().slice(0, 10);
  let ok = 0, fallos = 0;
  const resultados = [];

  for (const c of objetivo) {
    log('-> ' + c.id + ' ...');
    try {
      if (!c.scriptId || !c.deploymentId) throw new Error('falta scriptId o deploymentId');
      const dir = prepararCarpeta(c);

      // Trae el estado remoto (incluye su appsscript.json, que NO se sobrescribe).
      clasp(['pull'], dir);
      verificarEstructura(dir, c);

      // Sobrescribe solo el codigo de la app.
      for (const f of ARCHIVOS) {
        fs.copyFileSync(path.join(PLANTILLA, f), path.join(dir, f));
      }

      clasp(['push', '--force'], dir);
      const salida = clasp(['create-version', descripcion], dir);
      const m = salida.match(/Created version (\d+)/);
      if (!m) throw new Error('no se pudo leer la version creada');
      const version = Number(m[1]);

      clasp(['update-deployment', c.deploymentId, '-V', String(version)], dir);

      c.ultimaVersion = version;
      c.ultimaActualizacion = new Date().toISOString().slice(0, 16).replace('T', ' ');
      c.huella = actual;
      delete c.ultimoError;
      guardarRegistro(reg);
      log('   OK: ' + c.id + ' publicada en versión ' + version);
      resultados.push({ id: c.id, estado: 'ok', version, detalle: 'Versión ' + version + ' publicada' });
      ok++;
    } catch (e) {
      c.ultimoError = primeraLinea(e.message);
      guardarRegistro(reg);
      log('   FALLO: ' + c.id + ' - ' + c.ultimoError);
      resultados.push({ id: c.id, estado: 'error', detalle: c.ultimoError });
      fallos++;
    }
  }
  log('Resumen: ' + ok + ' actualizados, ' + fallos + ' con error.');
  return { ok, fallos, omitidos: alDia.length, resultados };
}

function revertir(clienteId, version) {
  const reg = leerRegistro();
  const c = reg.clientes.find(x => x.id === clienteId);
  if (!c) throw new Error('No existe el cliente "' + clienteId + '".');
  const n = Number(version);
  if (!n) throw new Error('Indica un numero de version valido.');
  const dir = prepararCarpeta(c);
  clasp(['update-deployment', c.deploymentId, '-V', String(n)], dir);
  c.ultimaVersion = n;
  c.ultimaActualizacion = new Date().toISOString().slice(0, 16).replace('T', ' ');
  c.huella = null;
  guardarRegistro(reg);
  return { id: c.id, version: n };
}

function quitar(clienteId) {
  if (!clienteId) throw new Error('Indica el id del cliente a quitar del registro.');
  const reg = leerRegistro();
  const antes = reg.clientes.length;
  reg.clientes = reg.clientes.filter(c => c.id !== clienteId);
  if (reg.clientes.length === antes) throw new Error('No existe el cliente "' + clienteId + '".');
  guardarRegistro(reg);
  return { id: clienteId };
}

// ---------- CLI ----------

function pad(texto, ancho) {
  texto = String(texto);
  while (texto.length < ancho) texto += ' ';
  return texto;
}

function primeraLinea(t) {
  return String(t || '').split('\n')[0].slice(0, 160);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const clave = a.slice(2);
    const siguiente = argv[i + 1];
    if (siguiente && !siguiente.startsWith('--')) {
      opts[clave] = siguiente;
      i++;
    } else {
      opts[clave] = true;
    }
  }
  return opts;
}

function imprimirEstado(res) {
  if (!res || !res.resultados) return;
  console.log('\n' + pad('ID', 18) + pad('DEPLOY', 10) + pad('ULTIMA', 8) + pad('CODIGO', 9) + 'RESULTADO');
  console.log('-'.repeat(78));
  for (const r of res.resultados) {
    console.log(
      pad(r.id, 18) +
      pad(r.deploy == null ? '-' : '@' + r.deploy, 10) +
      pad(r.ultimaRemota == null ? '-' : 'v' + r.ultimaRemota, 8) +
      pad(r.codigo || '-', 9) +
      (r.detalle || r.resultado)
    );
  }
}

function emitirJsonl(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function main() {
  const [comando, ...resto] = process.argv.slice(2);
  const opts = parseArgs(resto);
  const jsonl = !!opts.jsonl;
  const log = jsonl ? (msg => emitirJsonl({ type: 'log', msg: String(msg) })) : (msg => console.log(msg));
  try {
    switch (comando) {
      case 'listar': {
        if (jsonl) return emitirJsonl({ type: 'result', clientes: leerRegistro().clientes, huellaPlantilla: huellaPlantilla() });
        return listar();
      }
      case 'agregar': {
        const c = agregar(opts);
        if (jsonl) return emitirJsonl({ type: 'result', ok: true, cliente: c });
        console.log('Cliente agregado: ' + c.id);
        return;
      }
      case 'estado': {
        const res = estado(opts, log);
        if (jsonl) return emitirJsonl({ type: 'result', ok: true, ...res });
        imprimirEstado(res);
        return;
      }
      case 'actualizar': {
        const res = actualizar(opts, log);
        if (jsonl) return emitirJsonl({ type: 'result', ok: true, ...res });
        return;
      }
      case 'revertir': {
        const r = revertir(resto.filter(a => !a.startsWith('--'))[0], resto.filter(a => !a.startsWith('--'))[1]);
        if (jsonl) return emitirJsonl({ type: 'result', ok: true, ...r });
        console.log(r.id + ' volvio a la version ' + r.version + '.');
        return;
      }
      case 'quitar': {
        const r = quitar(resto.filter(a => !a.startsWith('--'))[0]);
        if (jsonl) return emitirJsonl({ type: 'result', ok: true, ...r });
        console.log('Cliente "' + r.id + '" quitado del registro (no se borro nada en Google).');
        return;
      }
      default:
        console.log([
          'Consola de administracion - Control de Pedidos',
          '',
          '  node consola.js listar',
          '  node consola.js agregar --id <id> --negocio "<nombre>" --hoja <idHoja> --script <idScript> --deployment <idDeployment> [--contacto <dato>] [--estado <estado>]',
          '  node consola.js estado [--id <id>]',
          '  node consola.js actualizar [--confirmar] [--id <id>] [--todos]',
          '  node consola.js revertir <id> <version>',
          '  node consola.js quitar <id>',
          '',
          'Panel grafico:',
          '  node panel-servidor.js',
          ''
        ].join('\n'));
    }
  } catch (e) {
    if (jsonl) {
      emitirJsonl({ type: 'error', error: e.message || String(e) });
      process.exit(1);
    }
    console.error('Error: ' + (e.message || e));
    process.exit(1);
  }
}

module.exports = {
  leerRegistro,
  guardarRegistro,
  huellaPlantilla,
  prepararCarpeta,
  verificarEstructura,
  ultimaVersion,
  versionDeployment,
  agregar,
  estado,
  actualizar,
  revertir,
  quitar,
  ARCHIVOS,
  PLANTILLA,
  REGISTRO,
  TRABAJO,
};

if (require.main === module) main();
