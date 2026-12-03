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
    console.error('Faltan datos: ' + faltan.map(f => '--' + f).join(', '));
    process.exit(1);
  }
  const reg = leerRegistro();
  if (reg.clientes.some(c => c.id === opts.id)) {
    console.error('Ya existe un cliente con id "' + opts.id + '".');
    process.exit(1);
  }
  reg.clientes.push({
    id: opts.id,
    negocio: opts.negocio,
    contacto: opts.contacto || '',
    hojaId: opts.hoja || '',
    scriptId: opts.script,
    deploymentId: opts.deployment,
    estado: opts.estado || 'activo',
    alta: new Date().toISOString().slice(0, 10),
    ultimaVersion: null,
    ultimaActualizacion: null,
    huella: null,
    notas: opts.notas || ''
  });
  guardarRegistro(reg);
  console.log('Cliente agregado: ' + opts.id);
}

function estado(opts) {
  const reg = leerRegistro();
  const lista = (reg.clientes || []).filter(c => !opts || !opts.id || c.id === opts.id);
  if (!lista.length) {
    console.log(opts && opts.id ? 'No existe el cliente "' + opts.id + '".' : 'No hay clientes registrados.');
    return;
  }
  const actual = huellaPlantilla();
  console.log('Codigo actual de la plantilla: ' + actual + '\n');
  console.log(pad('ID', 18) + pad('DEPLOY', 10) + pad('ULTIMA', 8) + pad('CODIGO', 9) + 'RESULTADO');
  console.log('-'.repeat(78));
  for (const c of lista) {
    if (c.estado && c.estado !== 'activo') {
      console.log(pad(c.id, 18) + pad('-', 10) + pad('-', 8) + pad('-', 9) + 'omitido (' + c.estado + ')');
      continue;
    }
    try {
      const dir = prepararCarpeta(c);
      clasp(['pull'], dir);
      verificarEstructura(dir, c);
      const deploy = versionDeployment(dir, c.deploymentId);
      const ultima = ultimaVersion(dir);
      const alDia = c.huella === actual;
      console.log(
        pad(c.id, 18) +
        pad(deploy == null ? '?' : '@' + deploy, 10) +
        pad('v' + ultima, 8) +
        pad(alDia ? 'igual' : 'distinto', 9) +
        (alDia ? 'al dia' : 'DESACTUALIZADO')
      );
    } catch (e) {
      console.log(pad(c.id, 18) + pad('-', 10) + pad('-', 8) + pad('-', 9) + 'ERROR: ' + primeraLinea(e.message));
    }
  }
}

function actualizar(opts) {
  const reg = leerRegistro();
  const actual = huellaPlantilla();
  const activos = reg.clientes.filter(c =>
    (!opts.id || c.id === opts.id) && (!c.estado || c.estado === 'activo')
  );
  const alDia = activos.filter(c => c.huella === actual);
  // Por defecto solo actualiza a quien esta atrasado; --todos fuerza a todos.
  const objetivo = opts.todos ? activos : activos.filter(c => c.huella !== actual);

  if (!objetivo.length) {
    console.log(activos.length
      ? 'Todos los clientes activos ya estan al dia. Usa --todos para forzar.'
      : 'No hay clientes que coincidan.');
    return;
  }
  if (alDia.length && objetivo.length !== activos.length && !opts.todos) {
    console.log('Omitidos por estar al dia: ' + alDia.map(c => c.id).join(', '));
  }
  if (!opts.confirmar) {
    console.log('SIMULACION (agrega --confirmar para ejecutar de verdad)\n');
    for (const c of objetivo) {
      const ok = c.scriptId && c.deploymentId;
      console.log('  ' + pad(c.id, 18) + (ok ? 'se actualizaria' : 'SIN scriptId/deploymentId'));
    }
    return;
  }

  const descripcion = 'Actualizacion automatica ' + new Date().toISOString().slice(0, 10);
  let ok = 0, fallos = 0;

  for (const c of objetivo) {
    process.stdout.write('-> ' + c.id + ' ... ');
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
      console.log('OK (version ' + version + ' publicada)');
      ok++;
    } catch (e) {
      c.ultimoError = primeraLinea(e.message);
      guardarRegistro(reg);
      console.log('FALLO: ' + c.ultimoError);
      fallos++;
    }
  }
  console.log('\nResumen: ' + ok + ' actualizados, ' + fallos + ' con error.');
}

function revertir(clienteId, version) {
  const reg = leerRegistro();
  const c = reg.clientes.find(x => x.id === clienteId);
  if (!c) {
    console.error('No existe el cliente "' + clienteId + '".');
    process.exit(1);
  }
  const n = Number(version);
  if (!n) {
    console.error('Indica un numero de version valido.');
    process.exit(1);
  }
  const dir = prepararCarpeta(c);
  clasp(['update-deployment', c.deploymentId, '-V', String(n)], dir);
  c.ultimaVersion = n;
  c.ultimaActualizacion = new Date().toISOString().slice(0, 16).replace('T', ' ');
  c.huella = null;
  guardarRegistro(reg);
  console.log(c.id + ' volvio a la version ' + n + '.');
}

function quitar(clienteId) {
  if (!clienteId) {
    console.error('Indica el id del cliente a quitar del registro.');
    process.exit(1);
  }
  const reg = leerRegistro();
  const antes = reg.clientes.length;
  reg.clientes = reg.clientes.filter(c => c.id !== clienteId);
  if (reg.clientes.length === antes) {
    console.error('No existe el cliente "' + clienteId + '".');
    process.exit(1);
  }
  guardarRegistro(reg);
  console.log('Cliente "' + clienteId + '" quitado del registro (no se borro nada en Google).');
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

function main() {
  const [comando, ...resto] = process.argv.slice(2);
  const opts = parseArgs(resto);
  switch (comando) {
    case 'listar': return listar();
    case 'agregar': return agregar(opts);
    case 'estado': return estado(opts);
    case 'actualizar': return actualizar(opts);
    case 'revertir': return revertir(resto[0], resto[1]);
    case 'quitar': return quitar(resto[0]);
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
        ''
      ].join('\n'));
  }
}

main();
