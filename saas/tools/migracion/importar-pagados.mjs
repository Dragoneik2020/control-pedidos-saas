#!/usr/bin/env node
// Normaliza la exportación de PAGADOS_MAP (T-402) al mapa que consume
// buildV1MigrationPlan / migrateV1ToV2: { "PED-001": true, ... }
// Uso: node importar-pagados.mjs exportacion.json > pagados.json
//      cat exportacion.json | node importar-pagados.mjs > pagados.json
import { readFileSync } from 'node:fs';

const ID_RE = /^PED-\d{3,}$/;

function leerEntrada() {
  const archivo = process.argv[2];
  if (archivo && archivo !== '-') return readFileSync(archivo, 'utf8');
  return readFileSync(0, 'utf8');
}

function extraerMapa(datos) {
  if (Array.isArray(datos)) {
    const ids = datos.every((x) => typeof x === 'string') ? datos : datos.map((x) => x && x.id);
    return Object.fromEntries(ids.filter(Boolean).map((id) => [String(id).trim(), true]));
  }
  if (datos && typeof datos === 'object') {
    if (datos.mapa && typeof datos.mapa === 'object') return datos.mapa;
    if (Array.isArray(datos.ids)) {
      return Object.fromEntries(datos.ids.filter(Boolean).map((id) => [String(id).trim(), true]));
    }
    return datos;
  }
  throw new Error('Formato no reconocido: se esperaba un objeto PAGADOS_MAP, { ids: [...] } o un arreglo de IDs.');
}

function main() {
  const crudo = leerEntrada().trim();
  if (!crudo) throw new Error('La entrada está vacía.');
  const datos = JSON.parse(crudo);
  const extraido = extraerMapa(datos);
  const limpio = {};
  const ignorados = [];
  for (const [id, valor] of Object.entries(extraido)) {
    const normalizado = String(id ?? '').trim();
    if (!ID_RE.test(normalizado)) {
      ignorados.push(normalizado || '(vacío)');
      continue;
    }
    if (valor === true || valor === 1 || (typeof valor === 'string' && valor.toLowerCase() === 'true')) {
      limpio[normalizado] = true;
    }
  }
  const ordenado = Object.fromEntries(Object.keys(limpio).sort().map((id) => [id, true]));
  process.stderr.write(
    'Pagados válidos: ' + Object.keys(ordenado).length +
    (ignorados.length ? ' | Ignorados: ' + ignorados.length + ' (' + ignorados.slice(0, 5).join(', ') + ')' : '') + '\n',
  );
  process.stdout.write(JSON.stringify(ordenado, null, 2) + '\n');
}

try {
  main();
} catch (err) {
  process.stderr.write('Error: ' + (err instanceof Error ? err.message : String(err)) + '\n');
  process.exit(1);
}
