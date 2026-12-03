"""Convierte la hoja 'Historial' (B:L desde la fila 2) en historial.json para el simulador.

Uso:
  python importar_historial.py
  python importar_historial.py "https://docs.google.com/spreadsheets/d/ID/edit?gid=..."
"""

import csv
import datetime
import io
import json
import re
import sys
import urllib.request
from pathlib import Path

BASE = Path(__file__).resolve().parent
SALIDA = BASE / "historial.json"
URL_POR_DEFECTO = (
    "https://docs.google.com/spreadsheets/d/"
    "1nYaAqDBlrdVI_bQ9F9QUzcILWnxmi3MoZDDWH-Hm6eU/gviz/tq?tqx=out:csv&sheet=Historial"
)


def texto(v):
    if v is None:
        return ""
    if isinstance(v, (datetime.datetime, datetime.date)):
        return v.strftime("%Y-%m-%d")
    return str(v).strip()


def fecha(v):
    s = texto(v)
    if not s:
        return ""
    barra = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)
    if barra:
        return "%s-%s-%s" % (barra.group(3), barra.group(2).zfill(2), barra.group(1).zfill(2))
    try:
        n = float(s)
        if 1 < n < 100000:
            return (datetime.datetime(1899, 12, 30) + datetime.timedelta(days=n)).strftime("%Y-%m-%d")
    except (ValueError, TypeError):
        pass
    return s[:10] if len(s) >= 10 else s


def numero(v, por_defecto):
    s = texto(v).replace("$", "").replace(",", "").strip()
    try:
        return float(s) if "." in s else int(s)
    except (ValueError, TypeError):
        return por_defecto


def url_desde_entrada(ruta):
    if "gviz/tq" in ruta:
        return ruta
    if "docs.google.com/spreadsheets" in ruta:
        return ruta.split("/edit")[0] + "/gviz/tq?tqx=out:csv&sheet=Historial"
    return ruta


def main():
    url = URL_POR_DEFECTO
    if len(sys.argv) > 1:
        url = url_desde_entrada(sys.argv[1])

    with urllib.request.urlopen(url, timeout=30) as respuesta:
        filas = list(csv.reader(io.StringIO(respuesta.read().decode("utf-8-sig"))))

    salida = []
    for fila in filas:
        fila = list(fila) + [""] * (12 - len(fila))
        primer_campo = texto(fila[1]).lower()
        if not primer_campo:
            continue
        # Saltar fila de encabezado si existe (algunas respuestas la incluyen y otras no).
        if primer_campo in ("código pedido", "codigo pedido", "id", "código", "codigo"):
            continue
        salida.append({
            "id": texto(fila[1]),
            "cliente": texto(fila[2]),
            "telefono": texto(fila[3]),
            "producto": texto(fila[4]),
            "cantidad": numero(fila[5], 1),
            "monto": numero(fila[6], 0),
            "fechaPedido": fecha(fila[7]),
            "fechaEntrega": fecha(fila[8]),
            "estado": texto(fila[9]) or "Entregado",
            "prioridad": texto(fila[10]) or "Media",
            "notas": texto(fila[11]),
        })

    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Historial importado: %d registros a %s" % (len(salida), SALIDA))


if __name__ == "__main__":
    main()
