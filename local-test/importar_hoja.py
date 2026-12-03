"""Convierte la hoja 'Pedidos' (B:L desde la fila 6) en pedidos.json para el simulador.

Orden real de columnas de la hoja:
B=ID, C=Cliente, D=Teléfono, E=Producto, F=Cantidad, G=Monto,
H=Fecha pedido, I=Fecha entrega, J=Estado, K=Prioridad, L=Notas.
"""

import csv
import datetime
import json
import re
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
SALIDA = BASE / "pedidos.json"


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


def desde_xlsx(ruta):
    import openpyxl
    wb = openpyxl.load_workbook(ruta, data_only=True)
    ws = wb["Pedidos"] if "Pedidos" in wb.sheetnames else wb.active
    return list(ws.iter_rows(min_row=6, min_col=1, max_col=12, values_only=True))


def desde_csv(ruta):
    with open(ruta, newline="", encoding="utf-8-sig") as f:
        return [fila + [""] * (12 - len(fila)) for fila in list(csv.reader(f))[5:]]


def main():
    if len(sys.argv) < 2:
        print("Uso: python importar_hoja.py ruta\\archivo.xlsx o archivo.csv o URL")
        sys.exit(1)

    ruta = sys.argv[1]
    if ruta.lower().startswith("http"):
        import io
        import urllib.request
        url = ruta
        if "export?format=csv" not in url:
            url = url.split("/edit")[0] + "/export?format=csv&gid=0"
        with urllib.request.urlopen(url, timeout=30) as respuesta:
            contenido = respuesta.read().decode("utf-8-sig")
        filas = list(csv.reader(io.StringIO(contenido)))[5:]
        filas = [fila + [""] * (12 - len(fila)) for fila in filas]
    elif ruta.lower().endswith(".xlsx"):
        filas = desde_xlsx(ruta)
    else:
        filas = desde_csv(ruta)

    pedidos = []
    for fila in filas:
        fila = list(fila) + [""] * (12 - len(fila))
        if not texto(fila[1]):
            continue
        pedidos.append({
            "id": texto(fila[1]),
            "cliente": texto(fila[2]),
            "telefono": texto(fila[3]),
            "producto": texto(fila[4]),
            "cantidad": numero(fila[5], 1),
            "monto": numero(fila[6], 0),
            "fechaPedido": fecha(fila[7]),
            "fechaEntrega": fecha(fila[8]),
            "estado": texto(fila[9]) or "Pendiente",
            "prioridad": texto(fila[10]) or "Media",
            "notas": texto(fila[11]),
        })

    SALIDA.write_text(json.dumps(pedidos, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Importados %d pedidos a %s" % (len(pedidos), SALIDA))


if __name__ == "__main__":
    main()
