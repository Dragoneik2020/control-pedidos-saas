/* Emulación local de google.script.run para probar la app fuera de Apps Script. */
(function() {
  function llamar(nombre, datos, onSuccess, onFailure) {
    var cuerpo = (typeof datos === 'string') ? { id: datos } : (datos || {});
    fetch('/api/' + nombre, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(cuerpo)
    })
      .then(function(r) { return r.json(); })
      .then(function(j) {
        if (j && j.error) {
          console.error('Error simulado del servidor:', j.error);
          if (onFailure) onFailure({ message: j.error });
        } else if (onSuccess) {
          var valor = (j && Object.prototype.hasOwnProperty.call(j, 'result')) ? j.result : j;
          onSuccess(valor);
        }
      })
      .catch(function(e) {
        console.error('Error de red local:', e);
        if (onFailure) onFailure({ message: e.message });
      });
  }

  function Runner() {}

  Runner.prototype.withSuccessHandler = function(fn) {
    this._ok = fn;
    return this;
  };

  Runner.prototype.withFailureHandler = function(fn) {
    this._ko = fn;
    return this;
  };

  ['obtenerPedidos', 'obtenerHistorial', 'guardarPedido', 'eliminarPedido', 'sincronizarEventosCalendario', 'obtenerConfiguracion', 'guardarConfiguracion'].forEach(function(nombre) {
    Runner.prototype[nombre] = function(arg) {
      llamar(nombre, arg, this._ok, this._ko);
    };
  });

  window.google = window.google || {};
  window.google.script = { run: new Runner() };
})();
