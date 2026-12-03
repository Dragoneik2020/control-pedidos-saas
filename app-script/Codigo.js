// CONFIGURACIÓN: Si prefieres enlazar por ID, pégalo aquí entre las comillas. Si está vacío, usa la hoja activa.
var SPREADSHEET_ID = '1nYaAqDBlrdVI_bQ9F9QUzcILWnxmi3MoZDDWH-Hm6eU'; 

function getSS() {
  if (SPREADSHEET_ID && SPREADSHEET_ID !== '') {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

// FUNCIÓN OBLIGATORIA PARA LA APLICACIÓN WEB
function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle('Control de Pedidos')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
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

function mensajePedido(pedido, motivo) {
  var total = montoTotal(pedido).toLocaleString('es-CL');
  var entrega = pedido.fechaEntrega || 'a confirmar';
  var encabezado = 'Hola ' + (pedido.cliente || '') + ' 👋\n';
  var detalle = 'Pedido ' + pedido.id + ': ' + (pedido.producto || '') + ' x' + (pedido.cantidad || 1) +
                '\nTotal: $' + total + '\nEntrega: ' + entrega + '\n';

  if (motivo === 'nuevo') {
    return encabezado + '✅ Recibimos tu pedido.\n' + detalle + 'Te avisaremos cuando esté listo. ¡Gracias!';
  }
  if (motivo === 'En Proceso') {
    return encabezado + '🔵 Tu pedido está en preparación.\n' + detalle + 'Te avisaremos cuando esté entregado.';
  }
  if (motivo === 'Entregado') {
    return encabezado + '🟢 Tu pedido fue entregado.\n' + detalle + '¡Gracias por confiar en nosotros!';
  }
  if (motivo === 'Cancelado') {
    return encabezado + '🔴 Tu pedido fue cancelado.\n' + detalle + 'Si crees que es un error, escríbenos.';
  }
  return encabezado + detalle;
}

function resolverSesionOpenWA(base, apiKey, session) {
  var props = PropertiesService.getScriptProperties();
  if (!base) base = (props.getProperty('OPENWA_BASE_URL') || '').replace(/\/$/, '');
  if (!apiKey) apiKey = props.getProperty('OPENWA_API_KEY') || '';
  if (!session) session = props.getProperty('OPENWA_SESSION') || '';

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(session)) return session;

  var cache = CacheService.getScriptCache();
  var cacheKey = 'OPENWA_ID_' + session;
  var guardado = cache.get(cacheKey);
  if (guardado) return guardado;

  try {
    var opciones = {
      method: 'get',
      headers: { 'X-API-Key': String(apiKey || '') },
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
    var props = PropertiesService.getScriptProperties();
    var base = (props.getProperty('OPENWA_BASE_URL') || '').replace(/\/$/, '');
    var session = props.getProperty('OPENWA_SESSION') || '';
    var apiKey = props.getProperty('OPENWA_API_KEY') || '';
    if (!base || !session || !apiKey || !telefono || !texto) return false;

    var numero = String(telefono).replace(/[^0-9]/g, '');
    if (!numero) return false;
    if (numero.length === 9 && numero.charAt(0) !== '0') numero = '56' + numero;
    else if (numero.length === 10 && numero.charAt(0) === '0') numero = '56' + numero.substring(1);

    var sessionId = resolverSesionOpenWA(base, apiKey, session);
    var opciones = {
      method: 'post',
      contentType: 'application/json',
      headers: { 'X-API-Key': String(apiKey || '') },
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
  SpreadsheetApp.getUi()
      .createMenu('🚀 Gestión de Pedidos')
      .addItem('Abrir Panel', 'abrirApp')
      .addItem('Sincronizar Calendario', 'sincronizarEventosCalendario')
      .addToUi();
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
                 ['En Proceso', 'Entregado', 'Cancelado'].indexOf(pedido.estado) !== -1) {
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