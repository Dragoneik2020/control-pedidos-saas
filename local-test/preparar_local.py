"""Genera la vista previa local (Index_local.html) desde app-script/Index.html.

Inyecta mock.js para que la app funcione sin Apps Script, usando el
servidor local (servidor.py) como backend.

Uso:
  python preparar_local.py
"""

from pathlib import Path

BASE = Path(__file__).resolve().parent
ORIGEN = BASE.parent / "app-script" / "Index.html"
DESTINO = BASE / "Index_local.html"
MOCK = '<script src="mock.js"></script>'


def main():
    texto = ORIGEN.read_text(encoding="utf-8-sig")
    if MOCK not in texto:
        marcador = "\n  <script>\n"
        idx = texto.find(marcador)
        if idx == -1:
            raise SystemExit("No se encontro el bloque <script> principal en " + str(ORIGEN))
        texto = texto[:idx] + "\n  " + MOCK + texto[idx:]
    DESTINO.write_text(texto, encoding="utf-8")
    print("Vista previa generada: %s" % DESTINO)


if __name__ == "__main__":
    main()
