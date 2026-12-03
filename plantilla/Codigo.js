// CONFIGURACIÓN (PLANTILLA)
// Déjalo vacío: la app usa la hoja donde vive el script o, si el script es
// independiente, la hoja que crea el instalador. También puedes pegar un ID.
var SPREADSHEET_ID = '';

function getSS() {
  var id = SPREADSHEET_ID;
  if (!id) {
    id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '';
  }
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (e) {
      Logger.log('No se pudo abrir la hoja configurada: ' + e.message);
    }
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

// FUNCIÓN OBLIGATORIA PARA LA APLICACIÓN WEB
function doGet(e) {
  if (!estaInstalada()) {
    return HtmlService.createHtmlOutput(bienvenidaHtml_())
        .setTitle('Control de Pedidos')
        .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle('Control de Pedidos')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ===== INSTALACIÓN DE LA PLANTILLA =====

function estaInstalada() {
  var ss = getSS();
  if (!ss) return false;
  return !!(ss.getSheetByName('Pedidos') && ss.getSheetByName('Historial'));
}

function instalarPlantilla() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = getSS();
    if (!ss) {
      throw new Error('No encontré la hoja. Abre tu hoja de cálculo y usa el menú "🚀 Gestión de Pedidos → Preparar hoja / Instalar", o pega la URL de tu hoja en la pantalla de bienvenida.');
    }
    // Guarda el ID para que el web app (sin hoja activa) sepa cuál es su hoja.
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());

    crearHojaPedidos_(ss);
    crearHojaHistorial_(ss);
    if (ss.getSheets().length > 2) {
      var sobrantes = ss.getSheets().filter(function(h) {
        return ['Pedidos', 'Historial'].indexOf(h.getName()) === -1;
      });
      // No se borran hojas: podrían tener datos del usuario.
      sobrantes.forEach(function(h) { /* se dejan intactas */ });
    }

    if (!PropertiesService.getScriptProperties().getProperty('APP_CONFIG')) {
      PropertiesService.getScriptProperties()
          .setProperty('APP_CONFIG', JSON.stringify(configPorDefecto()));
    }

    return 'ok';
  } finally {
    lock.releaseLock();
  }
}

// Acepta la URL completa de una hoja de Sheets o solo su ID.
function extraerIdHoja_(texto) {
  var t = String(texto || '').trim();
  if (!t) return '';
  var m = t.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(t)) return t;
  return '';
}

// Instalación desde la pantalla de bienvenida: el web app no tiene hoja
// activa, así que se le indica cuál es la hoja del negocio.
function instalarPlantillaConUrl(url) {
  var id = extraerIdHoja_(url);
  if (!id) throw new Error('Pega la URL completa de tu hoja de Google Sheets.');
  try {
    var ss = SpreadsheetApp.openById(id);
    ss.getName(); // comprueba acceso real
  } catch (e) {
    throw new Error('No pude abrir esa hoja. Revisa que sea tuya y que la URL esté completa.');
  }
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', id);
  return instalarPlantilla();
}

function encabezados_() {  return ['ID', 'Cliente', 'Teléfono', 'Producto', 'Cantidad', 'Monto',
          'Fecha Pedido', 'Fecha Entrega', 'Estado', 'Prioridad', 'Notas'];
}

function aplicarFormatoEncabezado_(sheet, fila) {
  var rango = sheet.getRange(fila, 2, 1, 11);
  rango.setValues([encabezados_()]);
  rango.setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff')
      .setVerticalAlignment('middle');
  sheet.setRowHeight(fila, 28);
}

function crearHojaPedidos_(ss) {
  var sheet = ss.getSheetByName('Pedidos');
  if (!sheet) sheet = ss.insertSheet('Pedidos', 0);
  if (sheet.getLastRow() < 5) {
    sheet.getRange(1, 2, 1, 11).merge()
        .setValue('CONTROL DE PEDIDOS')
        .setFontSize(16)
        .setFontWeight('bold')
        .setHorizontalAlignment('center');
    aplicarFormatoEncabezado_(sheet, 5);
    sheet.setFrozenRows(5);
  }
  return sheet;
}

function crearHojaHistorial_(ss) {
  var sheet = ss.getSheetByName('Historial');
  if (!sheet) sheet = ss.insertSheet('Historial');
  if (sheet.getLastRow() < 1) {
    aplicarFormatoEncabezado_(sheet, 1);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function bienvenidaHtml_() {
  return [
    '<!DOCTYPE html><html><head><base target="_top">',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    '<style>',
    'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;',
    'background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:24px;}',
    '.card{max-width:440px;width:100%;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);',
    'border-radius:20px;padding:32px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.35);}',
    'h1{font-size:1.4rem;margin:0 0 10px;}p{color:#94a3b8;font-size:.95rem;line-height:1.5;margin:0 0 18px;}',
    'input{width:100%;box-sizing:border-box;background:#0b1220;border:1px solid rgba(255,255,255,.15);',
    'color:#e2e8f0;padding:12px 14px;border-radius:10px;font-size:.9rem;margin:0 0 12px;outline:none;}',
    'input:focus{border-color:#6366f1;}',
    'button{background:#6366f1;color:#fff;border:0;padding:14px 24px;border-radius:12px;font-size:1rem;',
    'font-weight:600;cursor:pointer;width:100%;}button:hover{background:#4f46e5;}',
    'button:disabled{opacity:.6;cursor:wait;}#msg{margin-top:14px;font-size:.85rem;color:#a5b4fc;min-height:18px;}',
    '.hint{font-size:.78rem;color:#64748b;margin:18px 0 0;}',
    '</style></head><body><div class="card">',
    '<h1>📦 Control de Pedidos</h1>',
    '<p>Pega la URL de <b>tu hoja de Google Sheets</b>. Se crearán las pestañas ',
    '<b>Pedidos</b> e <b>Historial</b> con su formato y la configuración inicial.</p>',
    '<input id="url" type="url" placeholder="https://docs.google.com/spreadsheets/d/..." autocomplete="off">',
    '<button id="btn" onclick="instalar()">Preparar mi hoja</button>',
    '<div id="msg"></div>',
    '<p class="hint">También puedes abrir la hoja y usar el menú ',
    '<b>🚀 Gestión de Pedidos → Preparar hoja / Instalar</b>.</p>',
    '</div><script>',
    'function instalar(){',
    '  var b=document.getElementById("btn"),m=document.getElementById("msg"),u=document.getElementById("url");',
    '  b.disabled=true;b.textContent="Preparando...";m.textContent="";',
    '  google.script.run.withSuccessHandler(function(){',
    '    m.textContent="¡Listo! Abriendo la app...";location.reload();',
    '  }).withFailureHandler(function(e){',
    '    b.disabled=false;b.textContent="Preparar mi hoja";m.textContent="Error: "+(e&&e.message?e.message:e);',
    '  }).instalarPlantillaConUrl(u.value);',
    '}',
    '</script></body></html>'
  ].join('');
}

function formatearFecha(valor) {
  if (!valor) return '';
  try {
    if (valor instanceof Date) {
      if (isNaN(valor.getTime())) return '';
      return Utilities.formatDate(valor, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    }
    var texto = String(valor).trim();
    var partes = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (partes) {
      return partes[3] + '-' + ('0' + partes[2]).slice(-2) + '-' + ('0' + partes[1]).slice(-2);
    }
    var fecha = new Date(valor);
    if (isNaN(fecha.getTime())) return '';
    return Utilities.formatDate(fecha, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  } catch (e) {
    return '';
  }
}

function montoTotal(pedido) {
  return (Number(pedido.monto) || 0) * (Number(pedido.cantidad) || 1);
}

function configPorDefecto() {
  return {
    estados: {
      'Pendiente': { label: 'Pendiente' },
      'En Proceso': { label: 'En Proceso' },
      'Completado': { label: 'Completado' },
      'Entregado': { label: 'Entregado' },
      'Cancelado': { label: 'Cancelado' }
    },
    mensajes: {
      'nuevo': 'Hola {cliente} 👋\n✅ Recibimos tu pedido.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nTe avisaremos cuando esté listo. ¡Gracias!',
      'En Proceso': 'Hola {cliente} 👋\n🔵 Tu pedido está en preparación.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nTe avisaremos cuando esté entregado.',
      'Completado': 'Hola {cliente} 👋\n🟣 Tu pedido está listo.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nCoordina la entrega cuando quieras. ¡Gracias!',
      'Entregado': 'Hola {cliente} 👋\n🟢 Tu pedido fue entregado.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\n¡Gracias por confiar en nosotros!',
      'Cancelado': 'Hola {cliente} 👋\n🔴 Tu pedido fue cancelado.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nSi crees que es un error, escríbenos.'
    },
    openwa: {
      baseUrl: '',
      session: 'pedidos',
      apiKey: ''
    }
  };
}

function obtenerConfigApp() {
  var def = configPorDefecto();
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty('APP_CONFIG');
    if (raw) {
      var guardada = JSON.parse(raw);
      if (guardada.estados) {
        Object.keys(def.estados).forEach(function(k) {
          if (guardada.estados[k] && guardada.estados[k].label) def.estados[k].label = String(guardada.estados[k].label);
        });
      }
      if (guardada.mensajes) {
        Object.keys(def.mensajes).forEach(function(k) {
          if (typeof guardada.mensajes[k] === 'string' && guardada.mensajes[k].trim()) def.mensajes[k] = guardada.mensajes[k];
        });
      }
      if (guardada.openwa) {
        if (guardada.openwa.baseUrl) def.openwa.baseUrl = String(guardada.openwa.baseUrl);
        if (guardada.openwa.session) def.openwa.session = String(guardada.openwa.session);
        if (typeof guardada.openwa.apiKey === 'string') def.openwa.apiKey = guardada.openwa.apiKey;
      }
    }
    // Compatibilidad con propiedades antiguas
    var oldBase = props.getProperty('OPENWA_BASE_URL') || props.getProperty('OPENWA_URL');
    var oldSession = props.getProperty('OPENWA_SESSION');
    var oldKey = props.getProperty('OPENWA_API_KEY');
    if (!def.openwa.baseUrl && oldBase) def.openwa.baseUrl = oldBase;
    if ((!def.openwa.session || def.openwa.session === 'pedidos') && oldSession) def.openwa.session = oldSession;
    if (!def.openwa.apiKey && oldKey) def.openwa.apiKey = oldKey;
  } catch (e) {
    Logger.log('Error leyendo APP_CONFIG: ' + e.message);
  }
  return def;
}

function obtenerConfiguracion() {
  var cfg = obtenerConfigApp();
  return {
    estados: cfg.estados,
    mensajes: cfg.mensajes,
    openwa: {
      baseUrl: cfg.openwa.baseUrl,
      session: cfg.openwa.session,
      apiKeySet: !!cfg.openwa.apiKey,
      apiKeyMask: cfg.openwa.apiKey ? ('••••' + String(cfg.openwa.apiKey).slice(-4)) : ''
    }
  };
}

function guardarConfiguracion(cfg) {
  try {
    var actual = obtenerConfigApp();
    var def = configPorDefecto();

    if (cfg && cfg.estados) {
      Object.keys(def.estados).forEach(function(k) {
        if (cfg.estados[k] && typeof cfg.estados[k].label === 'string' && cfg.estados[k].label.trim()) {
          actual.estados[k].label = cfg.estados[k].label.trim();
        }
      });
    }
    if (cfg && cfg.mensajes) {
      Object.keys(def.mensajes).forEach(function(k) {
        if (typeof cfg.mensajes[k] === 'string' && cfg.mensajes[k].trim()) {
          actual.mensajes[k] = cfg.mensajes[k];
        }
      });
    }
    if (cfg && cfg.openwa) {
      if (typeof cfg.openwa.baseUrl === 'string') actual.openwa.baseUrl = cfg.openwa.baseUrl.trim();
      if (typeof cfg.openwa.session === 'string') actual.openwa.session = cfg.openwa.session.trim();
      if (typeof cfg.openwa.apiKey === 'string' && cfg.openwa.apiKey.trim()) {
        actual.openwa.apiKey = cfg.openwa.apiKey.trim();
      }
    }

    PropertiesService.getScriptProperties().setProperty('APP_CONFIG', JSON.stringify(actual));
    return { ok: true, mensaje: 'Configuración guardada', config: obtenerConfiguracion() };
  } catch (e) {
    return { ok: false, mensaje: 'Error al guardar configuración: ' + e.message };
  }
}

function aplicarPlantilla(texto, pedido) {
  var mapa = {
    '{cliente}': String(pedido.cliente || ''),
    '{id}': String(pedido.id || ''),
    '{producto}': String(pedido.producto || ''),
    '{cantidad}': String(pedido.cantidad || 1),
    '{total}': montoTotal(pedido).toLocaleString('es-CL'),
    '{entrega}': String(pedido.fechaEntrega || 'a confirmar')
  };
  var out = String(texto || '');
  Object.keys(mapa).forEach(function(k) { out = out.split(k).join(mapa[k]); });
  return out;
}

function mensajePedido(pedido, motivo) {
  var cfg = obtenerConfigApp();
  var plantilla = cfg.mensajes[motivo];
  if (plantilla) return aplicarPlantilla(plantilla, pedido);
  return aplicarPlantilla(configPorDefecto().mensajes[motivo] || 'Pedido {id}: {producto}', pedido);
}

function resolverSesionOpenWA(base, apiKey, session) {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(session)) return session;

  var cache = CacheService.getScriptCache();
  var cacheKey = 'OPENWA_ID_' + session;
  var guardado = cache.get(cacheKey);
  if (guardado) return guardado;

  try {
    var opciones = {
      method: 'get',
      headers: { 'X-API-Key': apiKey },
      muteHttpExceptions: true
    };
    var respuesta = UrlFetchApp.fetch(base + '/api/sessions', opciones);
    if (respuesta.getResponseCode() !== 200) return session;
    var lista = JSON.parse(respuesta.getContentText());
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].id === session || lista[i].name === session) {
        cache.put(cacheKey, lista[i].id, 3600);
        return lista[i].id;
      }
    }
  } catch (e) {
    Logger.log('No se pudo resolver la sesión OpenWA: ' + e.message);
  }
  return session;
}

function enviarWhatsApp(telefono, texto) {
  try {
    var cfg = obtenerConfigApp();
    var base = String(cfg.openwa.baseUrl || '').replace(/\/$/, '');
    var session = String(cfg.openwa.session || 'pedidos');
    var apiKey = String(cfg.openwa.apiKey || '');
    if (!apiKey) { Logger.log('OpenWA: falta API Key en configuración'); return false; }
    if (!base || !session || !telefono || !texto) return false;

    var numero = String(telefono).replace(/[^0-9]/g, '');
    if (!numero) return false;
    if (numero.length === 9 && numero.charAt(0) !== '0') numero = '56' + numero;
    else if (numero.length === 10 && numero.charAt(0) === '0') numero = '56' + numero.substring(1);

    var sessionId = resolverSesionOpenWA(base, apiKey, session);
    var opciones = {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-API-Key': apiKey },
      payload: JSON.stringify({ chatId: numero + '@c.us', text: texto }),
      muteHttpExceptions: true
    };
    var endpoint = base + '/api/sessions/' + encodeURIComponent(sessionId) + '/messages/send-text';
    var respuesta = UrlFetchApp.fetch(endpoint, opciones);
    var codigo = respuesta.getResponseCode();
    if (codigo < 200 || codigo >= 300) {
      Logger.log('OpenWA HTTP ' + codigo + ': ' + respuesta.getContentText());
      return false;
    }
    return true;
  } catch (e) {
    Logger.log('Error OpenWA: ' + e.message);
    return false;
  }
}

function onOpen() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) {
      var props = PropertiesService.getScriptProperties();
      if (!props.getProperty('SPREADSHEET_ID')) {
        props.setProperty('SPREADSHEET_ID', ss.getId());
      }
    }
  } catch (e) {
    Logger.log('onOpen: no se pudo guardar el ID de la hoja: ' + e.message);
  }
  SpreadsheetApp.getUi()
      .createMenu('🚀 Gestión de Pedidos')
      .addItem('Abrir Panel', 'abrirAppMenu')
      .addItem('Preparar hoja / Instalar', 'instalarDesdeMenu')
      .addItem('Sincronizar Calendario', 'sincronizarEventosCalendario')
      .addToUi();
}

function instalarDesdeMenu() {
  instalarPlantilla();
  SpreadsheetApp.getUi().alert('Hoja preparada. Ya puedes usar el panel.');
}

function abrirAppMenu() {
  if (!estaInstalada()) instalarPlantilla();
  abrirApp();
}

function abrirApp() {
  var html = HtmlService.createHtmlOutputFromFile('Index')
      .setTitle('Control de Pedidos')
      .setWidth(1000)
      .setHeight(700);
  SpreadsheetApp.getUi().showModalDialog(html, 'Panel de Control de Pedidos');
}

function obtenerPedidos() {
  try {
    var ss = getSS();
    if (!ss) {
      Logger.log('obtenerPedidos: no hay hoja activa ni SPREADSHEET_ID válido');
      return [];
    }
    var sheet = ss.getSheetByName('Pedidos');
    if (!sheet) return [];
    
    var lastRow = sheet.getLastRow();
    if (lastRow < 6) return [];
    
    var range = sheet.getRange(6, 2, lastRow - 5, 11);
    var values = range.getValues();
    var pedidos = [];
    
    for (var i = 0; i < values.length; i++) {
      var row = values[i];
      if (row[0] && String(row[0]).trim() !== "") {
        pedidos.push({
          id: String(row[0]),
          cliente: row[1] || "",
          telefono: row[2] || "",
          producto: row[3] || "",
          cantidad: row[4] || 1,
          monto: row[5] || 0,
          fechaPedido: formatearFecha(row[6]),
          fechaEntrega: formatearFecha(row[7]),
          estado: row[8] || "Pendiente",
          prioridad: row[9] || "Media",
          notas: row[10] || ""
        });
      }
    }
    return pedidos;
  } catch(e) {
    Logger.log('Error en obtenerPedidos: ' + (e && e.message ? e.message : String(e)));
    return [];
  }
}

function obtenerHistorial() {
  try {
    var ss = getSS();
    if (!ss) return [];
    var sheet = ss.getSheetByName('Historial');
    if (!sheet) return [];

    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];

    var values = sheet.getRange(2, 2, lastRow - 1, 11).getValues();
    var historial = [];
    for (var i = 0; i < values.length; i++) {
      var row = values[i];
      if (!row[0] || String(row[0]).trim() === '') continue;
      historial.push({
        id: String(row[0]),
        cliente: row[1] || "",
        telefono: row[2] || "",
        producto: row[3] || "",
        cantidad: row[4] || 1,
        monto: row[5] || 0,
        fechaPedido: formatearFecha(row[6]),
        fechaEntrega: formatearFecha(row[7]),
        estado: row[8] || "Entregado",
        prioridad: row[9] || "Media",
        notas: row[10] || ""
      });
    }
    return historial;
  } catch(e) {
    Logger.log('Error en obtenerHistorial: ' + (e && e.message ? e.message : String(e)));
    return [];
  }
}

function guardarPedido(pedido) {
  try {
    var ss = getSS();
    var sheetPedidos = ss.getSheetByName('Pedidos');
    if (!sheetPedidos) return "Error: No se encontró la hoja Pedidos";
    var sheetHistorial = ss.getSheetByName('Historial');

    var sheet = sheetPedidos;
    var filaInicio = 6;
    var rowIndex = -1;

    if (pedido.id && pedido.id !== "") {
      var hojasBuscar = [{ sh: sheetPedidos, inicio: 6 }];
      if (sheetHistorial) hojasBuscar.push({ sh: sheetHistorial, inicio: 2 });
      for (var b = 0; b < hojasBuscar.length; b++) {
        var hb = hojasBuscar[b];
        var lastB = hb.sh.getLastRow();
        if (lastB < hb.inicio) continue;
        var idsB = hb.sh.getRange(hb.inicio, 2, lastB - hb.inicio + 1, 1).getValues();
        for (var i = 0; i < idsB.length; i++) {
          if (String(idsB[i][0]).trim() === String(pedido.id).trim()) {
            sheet = hb.sh;
            filaInicio = hb.inicio;
            rowIndex = i + hb.inicio;
            break;
          }
        }
        if (rowIndex !== -1) break;
      }
    }

    var eraNuevo = (rowIndex === -1);
    var estadoAnterior = '';
    var telefonoDestino = pedido.telefono || '';
    if (!eraNuevo) {
      var filaAnterior = sheet.getRange(rowIndex, 2, 1, 11).getValues()[0];
      estadoAnterior = String(filaAnterior[8] || '');
      if (!telefonoDestino) telefonoDestino = filaAnterior[2] || '';
    }

    var esHistorial = (pedido.estado === 'Entregado' || pedido.estado === 'Cancelado');
    var destSheet = esHistorial ? (sheetHistorial || sheetPedidos) : sheetPedidos;
    var destInicio = (esHistorial && sheetHistorial) ? 2 : 6;

    if (!eraNuevo && destSheet.getName() !== sheet.getName()) {
      sheet.deleteRow(rowIndex);
      sheet = destSheet;
      filaInicio = destInicio;
      rowIndex = -1;
      eraNuevo = false;
    } else if (eraNuevo) {
      sheet = destSheet;
      filaInicio = destInicio;
    } else {
      sheet = destSheet;
      filaInicio = destInicio;
    }

    if (rowIndex === -1) {
      var lastRow = sheet.getLastRow();
      rowIndex = filaInicio;
      while (rowIndex <= lastRow + 1) {
        var val = sheet.getRange(rowIndex, 2).getValue();
        if (!val || String(val).trim() === "") break;
        rowIndex++;
      }

      if (!pedido.id || String(pedido.id).trim() === "") {
        var maxId = 0;
        var hojasId = [{ sh: sheetPedidos, inicio: 6 }];
        if (sheetHistorial) hojasId.push({ sh: sheetHistorial, inicio: 2 });
        for (var hi = 0; hi < hojasId.length; hi++) {
          var hId = hojasId[hi];
          var lrId = hId.sh.getLastRow();
          if (lrId < hId.inicio) continue;
          var valsId = hId.sh.getRange(hId.inicio, 2, lrId - hId.inicio + 1, 1).getValues();
          valsId.forEach(function(r) {
            var match = String(r[0]).match(/^PED-(\d+)$/);
            if (match) maxId = Math.max(maxId, parseInt(match[1], 10));
          });
        }
        pedido.id = "PED-" + ("00" + (maxId + 1)).slice(-3);
      }
    }

    sheet.getRange(rowIndex, 2).setValue(pedido.id);
    sheet.getRange(rowIndex, 3).setValue(pedido.cliente);
    sheet.getRange(rowIndex, 4).setValue(pedido.telefono || "");
    sheet.getRange(rowIndex, 5).setValue(pedido.producto);
    sheet.getRange(rowIndex, 6).setValue(Number(pedido.cantidad));
    sheet.getRange(rowIndex, 7).setValue(Number(pedido.monto));
    sheet.getRange(rowIndex, 8).setValue(pedido.fechaPedido);
    sheet.getRange(rowIndex, 9).setValue(pedido.fechaEntrega);
    sheet.getRange(rowIndex, 10).setValue(pedido.estado);
    sheet.getRange(rowIndex, 11).setValue(pedido.prioridad);
    sheet.getRange(rowIndex, 12).setValue(pedido.notas || "");

    crearEventoCalendario(pedido);

    if (telefonoDestino) {
      if (eraNuevo && estadoAnterior === '') {
        enviarWhatsApp(telefonoDestino, mensajePedido(pedido, 'nuevo'));
      } else if (pedido.estado !== estadoAnterior &&
                 ['En Proceso', 'Completado', 'Entregado', 'Cancelado'].indexOf(pedido.estado) !== -1) {
        enviarWhatsApp(telefonoDestino, mensajePedido(pedido, pedido.estado));
      }
    }
    return "Pedido " + pedido.id + " guardado con éxito";
  } catch(err) {
    return "Error al guardar: " + err.message;
  }
}

function eliminarPedido(id) {
  try {
    var ss = getSS();
    var hojas = [{ nombre: 'Pedidos', inicio: 6 }, { nombre: 'Historial', inicio: 2 }];
    for (var j = 0; j < hojas.length; j++) {
      var sheet = ss.getSheetByName(hojas[j].nombre);
      if (!sheet || sheet.getLastRow() < hojas[j].inicio) continue;
      var inicio = hojas[j].inicio;
      var values = sheet.getRange(inicio, 2, sheet.getLastRow() - inicio + 1, 1).getValues();
      for (var i = 0; i < values.length; i++) {
        if (String(values[i][0]).trim() === String(id).trim()) {
          sheet.deleteRow(i + inicio);
          return "Pedido " + id + " eliminado";
        }
      }
    }
    return "ID no encontrado";
  } catch(e) {
    return "Error al eliminar";
  }
}

function crearEventoCalendario(pedido) {
  try {
    if (!pedido.fechaEntrega) return;
    var cal = CalendarApp.getDefaultCalendar();
    var partes = pedido.fechaEntrega.split('-');
    var fechaEntrega = new Date(partes[0], partes[1] - 1, partes[2], 9, 0, 0);
    var fechaFin = new Date(partes[0], partes[1] - 1, partes[2], 10, 0, 0);
    
    var titulo = "📦 Entrega: " + pedido.cliente + " (" + pedido.producto + ")";
    var descripcion = "ID: " + pedido.id + "\nCliente: " + pedido.cliente + "\nProducto: " + pedido.producto +
                      "\nMonto: $" + pedido.monto + "\nEstado: " + pedido.estado;
    
    var eventos = cal.getEventsForDay(fechaEntrega);
    var actualizado = false;
    
    for (var i = 0; i < eventos.length; i++) {
      if (eventos[i].getDescription().indexOf(pedido.id) !== -1) {
        eventos[i].setTitle(titulo);
        eventos[i].setDescription(descripcion);
        eventos[i].setTime(fechaEntrega, fechaFin);
        actualizado = true;
        break;
      }
    }
    if (!actualizado) {
      cal.createEvent(titulo, fechaEntrega, fechaFin, { description: descripcion });
    }
  } catch(e) {
    Logger.log('Error al sincronizar calendario: ' + e.message);
  }
}

function sincronizarEventosCalendario() {
  var pedidos = obtenerPedidos();
  var count = 0;
  pedidos.forEach(function(p) {
    if (p.estado !== 'Entregado' && p.estado !== 'Cancelado' && p.fechaEntrega) {
      crearEventoCalendario(p);
      count++;
    }
  });
  return count + " entregas sincronizadas con Google Calendar";
}