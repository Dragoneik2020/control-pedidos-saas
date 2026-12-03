"""Servidor local que emula las funciones de Apps Script de la app de pedidos."""

import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE = Path(__file__).resolve().parent
DATA = BASE / "pedidos.json"
NOTIF = BASE / "notificaciones.json"
HIST = BASE / "historial.json"
CONFIG = BASE / "config.json"


def monto_total(p):
    return float(p.get("monto") or 0) * float(p.get("cantidad") or 1)


def mensaje_wsp(p, motivo):
    total = ("{:,.0f}".format(monto_total(p))).replace(",", ".")
    entrega = p.get("fechaEntrega") or "a confirmar"
    encabezado = "Hola " + str(p.get("cliente") or "") + " 👋\n"
    detalle = (
        "Pedido " + str(p.get("id")) + ": " + str(p.get("producto") or "")
        + " x" + str(p.get("cantidad") or 1)
        + "\nTotal: $" + total + "\nEntrega: " + entrega + "\n"
    )
    if motivo == "nuevo":
        return encabezado + "✅ Recibimos tu pedido.\n" + detalle + "Te avisaremos cuando esté listo. ¡Gracias!"
    if motivo == "En Proceso":
        return encabezado + "🔵 Tu pedido está en preparación.\n" + detalle + "Te avisaremos cuando esté entregado."
    if motivo == "Completado":
        return encabezado + "🟣 Tu pedido está listo.\n" + detalle + "Coordina la entrega cuando quieras. ¡Gracias!"
    if motivo == "Entregado":
        return encabezado + "🟢 Tu pedido fue entregado.\n" + detalle + "¡Gracias por confiar en nosotros!"
    if motivo == "Cancelado":
        return encabezado + "🔴 Tu pedido fue cancelado.\n" + detalle + "Si crees que es un error, escríbenos."
    return encabezado + detalle


def registrar_notif(p, motivo):
    reg = json.loads(NOTIF.read_text(encoding="utf-8")) if NOTIF.exists() else []
    reg.append({
        "telefono": str(p.get("telefono") or ""),
        "motivo": motivo,
        "texto": mensaje_wsp(p, motivo),
    })
    NOTIF.write_text(json.dumps(reg, ensure_ascii=False, indent=2), encoding="utf-8")


class Handler(BaseHTTPRequestHandler):
    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _leer(self):
        n = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(n) or b"{}")

    def _pedidos(self):
        if not DATA.exists():
            return []
        return json.loads(DATA.read_text(encoding="utf-8-sig"))

    def _historial(self):
        if not HIST.exists():
            return []
        return json.loads(HIST.read_text(encoding="utf-8-sig"))

    def _guardar(self, datos):
        DATA.write_text(json.dumps(datos, ensure_ascii=False, indent=2), encoding="utf-8")

    def _guardar_historial(self, datos):
        HIST.write_text(json.dumps(datos, ensure_ascii=False, indent=2), encoding="utf-8")

    def _config_default(self):
        return {
            "estados": {
                "Pendiente": {"label": "Pendiente"},
                "En Proceso": {"label": "En Proceso"},
                "Completado": {"label": "Completado"},
                "Entregado": {"label": "Entregado"},
                "Cancelado": {"label": "Cancelado"},
            },
            "mensajes": {
                "nuevo": "Hola {cliente} 👋\n✅ Recibimos tu pedido.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nTe avisaremos cuando esté listo. ¡Gracias!",
                "En Proceso": "Hola {cliente} 👋\n🔵 Tu pedido está en preparación.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nTe avisaremos cuando esté entregado.",
                "Completado": "Hola {cliente} 👋\n🟣 Tu pedido está listo.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nCoordina la entrega cuando quieras. ¡Gracias!",
                "Entregado": "Hola {cliente} 👋\n🟢 Tu pedido fue entregado.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\n¡Gracias por confiar en nosotros!",
                "Cancelado": "Hola {cliente} 👋\n🔴 Tu pedido fue cancelado.\nPedido {id}: {producto} x{cantidad}\nTotal: ${total}\nEntrega: {entrega}\nSi crees que es un error, escríbenos.",
            },
            "openwa": {"baseUrl": "http://panel-openwa-7e9e2b-45-239-216-170.sslip.io", "session": "pedidos", "apiKey": ""},
        }

    def _config(self):
        cfg = self._config_default()
        if CONFIG.exists():
            try:
                guardada = json.loads(CONFIG.read_text(encoding="utf-8-sig"))
                for k in cfg["estados"]:
                    if isinstance(guardada.get("estados", {}).get(k), dict):
                        lbl = guardada["estados"][k].get("label")
                        if lbl: cfg["estados"][k]["label"] = str(lbl)
                for k in cfg["mensajes"]:
                    m = guardada.get("mensajes", {}).get(k)
                    if isinstance(m, str) and m.strip(): cfg["mensajes"][k] = m
                ow = guardada.get("openwa", {})
                if isinstance(ow, dict):
                    if ow.get("baseUrl"): cfg["openwa"]["baseUrl"] = str(ow["baseUrl"])
                    if ow.get("session"): cfg["openwa"]["session"] = str(ow["session"])
                    if isinstance(ow.get("apiKey"), str): cfg["openwa"]["apiKey"] = ow["apiKey"]
            except Exception:
                pass
        return cfg

    def _config_publica(self, cfg):
        k = str(cfg["openwa"].get("apiKey") or "")
        return {
            "estados": cfg["estados"],
            "mensajes": cfg["mensajes"],
            "openwa": {
                "baseUrl": cfg["openwa"].get("baseUrl", ""),
                "session": cfg["openwa"].get("session", "pedidos"),
                "apiKeySet": bool(k),
                "apiKeyMask": ("••••" + k[-4:]) if k else "",
            },
        }

    def do_POST(self):
        if self.path.startswith("/api/obtenerPedidos"):
            return self._json(self._pedidos())
        if self.path.startswith("/api/obtenerHistorial"):
            return self._json(self._historial())

        try:
            body = self._leer()
        except Exception as e:
            return self._json({"error": "JSON inválido: " + str(e)}, 400)

        if self.path.startswith("/api/guardarPedido"):
            pedidos = self._pedidos()
            historial = self._historial()
            p = dict(body)
            idx = -1
            origen = "pedidos"
            for i, x in enumerate(pedidos):
                if str(x.get("id", "")).strip() == str(p.get("id", "")).strip():
                    idx = i
                    origen = "pedidos"
                    break
            if idx == -1:
                for i, x in enumerate(historial):
                    if str(x.get("id", "")).strip() == str(p.get("id", "")).strip():
                        idx = i
                        origen = "historial"
                        break

            era_nuevo = idx == -1
            fuente = pedidos if origen == "pedidos" else historial
            estado_anterior = str(fuente[idx].get("estado", "")) if not era_nuevo else ""
            telefono = str(p.get("telefono") or (fuente[idx].get("telefono") if not era_nuevo else "") or "")

            es_historial = p.get("estado") in ("Entregado", "Cancelado")
            destino = historial if es_historial else pedidos

            if not era_nuevo:
                fuente.pop(idx)

            if not p.get("id") or str(p.get("id")).strip() == "":
                max_id = 0
                for x in pedidos + historial:
                    m = re.match(r"^PED-(\d+)$", str(x.get("id", "")))
                    if m:
                        max_id = max(max_id, int(m.group(1)))
                p["id"] = "PED-" + ("00" + str(max_id + 1))[-3:]

            destino.append(p)
            self._guardar(pedidos)
            self._guardar_historial(historial)

            if telefono:
                if era_nuevo and estado_anterior == "":
                    registrar_notif(p, "nuevo")
                elif p.get("estado") != estado_anterior and p.get("estado") in ("En Proceso", "Completado", "Entregado", "Cancelado"):
                    registrar_notif(p, p.get("estado"))

            return self._json({"result": "Pedido " + p["id"] + " guardado con éxito"})

        if self.path.startswith("/api/eliminarPedido"):
            pid = str(body.get("id", "")).strip()
            pedidos = [x for x in self._pedidos() if str(x.get("id", "")).strip() != pid]
            historial = [x for x in self._historial() if str(x.get("id", "")).strip() != pid]
            self._guardar(pedidos)
            self._guardar_historial(historial)
            return self._json({"result": "Pedido " + pid + " eliminado"})

        if self.path.startswith("/api/sincronizarEventosCalendario"):
            activos = [
                x for x in self._pedidos()
                if x.get("estado") not in ("Entregado", "Cancelado") and x.get("fechaEntrega")
            ]
            return self._json({
                "result": str(len(activos)) + " entregas sincronizadas con Google Calendar"
            })

        if self.path.startswith("/api/obtenerConfiguracion"):
            cfg = self._config()
            return self._json({"result": self._config_publica(cfg)})

        if self.path.startswith("/api/guardarConfiguracion"):
            actual = self._config()
            entrada = body if isinstance(body, dict) else {}
            for k in actual["estados"]:
                lbl = ((entrada.get("estados") or {}).get(k) or {}).get("label")
                if isinstance(lbl, str) and lbl.strip(): actual["estados"][k]["label"] = lbl.strip()
            for k in actual["mensajes"]:
                m = (entrada.get("mensajes") or {}).get(k)
                if isinstance(m, str) and m.strip(): actual["mensajes"][k] = m
            ow = entrada.get("openwa") or {}
            if isinstance(ow.get("baseUrl"), str): actual["openwa"]["baseUrl"] = ow["baseUrl"].strip()
            if isinstance(ow.get("session"), str): actual["openwa"]["session"] = ow["session"].strip() or "pedidos"
            if isinstance(ow.get("apiKey"), str) and ow["apiKey"].strip(): actual["openwa"]["apiKey"] = ow["apiKey"].strip()
            CONFIG.write_text(json.dumps(actual, ensure_ascii=False, indent=2), encoding="utf-8")
            return self._json({"result": {"ok": True, "mensaje": "Configuración guardada", "config": self._config_publica(actual)}})

        return self._json({"error": "Ruta no encontrada"}, 404)

    def do_GET(self):
        if self.path.startswith("/api/obtenerPedidos"):
            return self._json(self._pedidos())
        if self.path.startswith("/api/obtenerHistorial"):
            return self._json(self._historial())
        ruta = self.path.split("?")[0].lstrip("/") or "Index_local.html"
        archivo = BASE / ruta
        if not archivo.exists():
            self.send_error(404)
            return
        datos = archivo.read_bytes()
        tipo = "text/html; charset=utf-8" if archivo.suffix == ".html" else "application/javascript; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(datos)))
        self.end_headers()
        self.wfile.write(datos)

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    print("Servidor local en http://localhost:8765")
    ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
