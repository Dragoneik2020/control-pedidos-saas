/**
 * Exportación puntual de PAGADOS_MAP para migrar a la columna M (T-402).
 * Pegar este archivo en el editor de Apps Script del negocio y ejecutar
 * exportarPagadosParaMigracion(). No modifica la hoja ni ScriptProperties.
 * Entregar el JSON resultante a quien opera la migración.
 */
function exportarPagadosParaMigracion() {
  var raw = PropertiesService.getScriptProperties().getProperty('PAGADOS_MAP') || '{}';
  var mapa;
  try {
    mapa = JSON.parse(raw);
  } catch (e) {
    throw new Error('PAGADOS_MAP no es JSON válido: ' + e);
  }
  if (!mapa || typeof mapa !== 'object') mapa = {};
  var ids = Object.keys(mapa)
    .filter(function (id) { return mapa[id] === true; })
    .sort();
  var salida = {
    spreadsheetId: SpreadsheetApp.getActiveSpreadsheet().getId(),
    exportadoEn: new Date().toISOString(),
    total: ids.length,
    ids: ids,
    mapa: mapa,
  };
  Logger.log(JSON.stringify(salida, null, 2));
  return salida;
}
