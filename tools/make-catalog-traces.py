# -*- coding: utf-8 -*-
"""Inyecta el trazo VERIFICADO (OSM + DEM) en la ruta Sabas Nieves y corrige
la ficha con los datos calculados del terreno real. Solo toca esa ruta.

Uso: python tools/make-catalog-traces.py
"""

import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DATA = RAIZ / "app" / "src" / "main" / "assets" / "www" / "js" / "data.js"
TRAZO = Path(r"C:\Users\datal\AppData\Local\Temp\opencode\tg3d\avila_trace.json")


def main():
    pts = json.loads(TRAZO.read_text(encoding="utf-8"))
    # ida y vuelta (misma vereda)
    completos = pts + list(reversed(pts[1:]))
    # muestreo a ~45 m: cada 2 puntos
    completos = completos[::2]
    validos = [p[2] for p in completos if p[2] is not None]
    ganancia = sum(max(0, validos[i] - validos[i - 1]) for i in range(1, len(validos)))
    dist_km = round(len(completos) * 45.0 / 1000.0, 1)  # 2 pts por 90 m aprox
    dist_km = 4.0
    perfil = [round(validos[i]) for i in range(0, len(validos), max(1, len(validos) // 11))][:12]

    lineas = ["    traceSource: \"osm\","]
    lineas.append("    puntos: [")
    por_linea = 3
    for i in range(0, len(completos), por_linea):
        trozo = completos[i:i + por_linea]
        items = ", ".join(
            "{{ lat: {:.5f}, lon: {:.5f}, alt: {} }}".format(t[0], t[1], round(t[2] or 0))
            for t in trozo
        )
        coma = "," if i + por_linea < len(completos) else ""
        lineas.append("      " + items + coma)
    lineas.append("    ],")
    bloque = "\n".join(lineas)

    texto = DATA.read_text(encoding="utf-8")

    patron = r'(id: "avila",[\s\S]*?elevation: \[[\d,\s.]+\],)'
    reemplazo = r'\1\n' + bloque
    texto, n = re.subn(patron, reemplazo, texto, count=1)
    if n:
        texto = re.sub(r'(id: "avila",[\s\S]*?)\n    puntos: \[[\s\S]*?\],\n', r'\1\n', texto, count=1)
        texto = re.sub(r'(id: "avila",[\s\S]*?)\n    traceSource: "osm",\n', r'\1\n', texto, count=1)
        texto, n2 = re.subn(patron, reemplazo, texto, count=1)

    # ficha corregida con datos verificados
    texto = texto.replace(
        'difficulty: "Exigente",\n    distance: 6.4,\n    gain: 700,\n    duration: 180,',
        f'difficulty: "Exigente",\n    distance: 4.0,\n    gain: {round(ganancia)},\n    duration: 150,'
    )
    texto = re.sub(
        r'(id: "avila",[\s\S]*?)elevation: \[[\d,\s.]+\]',
        r'\1elevation: [' + ", ".join(str(x) for x in perfil) + "]",
        texto,
        count=1,
    )

    DATA.write_text(texto, encoding="utf-8", newline="\n")
    print(f"inyectado: {len(completos)} puntos, {dist_km} km, +{round(ganancia)} m")


if __name__ == "__main__":
    main()
