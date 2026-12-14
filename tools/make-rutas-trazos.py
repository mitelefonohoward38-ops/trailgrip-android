# -*- coding: utf-8 -*-
"""Genera trazos GPS (puntos) para las 8 rutas del catálogo de TrailGrip.

Cada ruta de `app/src/main/assets/www/js/data.js` recibe un campo `puntos`
(plausible geográficamente, con serpenteos y el perfil de altitud que ya
trae la ficha). Idempotente: si la ruta ya tiene `puntos`, se reemplaza.

Uso: python tools/make-rutas-trazos.py
"""

import math
import re
from pathlib import Path

RUTA = Path(__file__).resolve().parent.parent / "app" / "src" / "main" / "assets" / "www" / "js" / "data.js"

M_POR_GRADO_LAT = 111320.0
PASO = 110.0


def m_por_grado_lon(lat):
    return 111320.0 * math.cos(math.radians(lat))


def avanza(lat, lon, rumbo_deg, metros):
    dlat = math.cos(math.radians(rumbo_deg)) * metros / M_POR_GRADO_LAT
    dlon = math.sin(math.radians(rumbo_deg)) * metros / m_por_grado_lon(lat)
    return lat + dlat, lon + dlon


def longitud(pts):
    total = 0.0
    for i in range(1, len(pts)):
        total += math.hypot(
            (pts[i][0] - pts[i - 1][0]) * M_POR_GRADO_LAT,
            (pts[i][1] - pts[i - 1][1]) * m_por_grado_lon((pts[i][0] + pts[i - 1][0]) / 2),
        )
    return total


def serpentea(anchors, amplitud):
    """Inserta zigzags laterales de `amplitud` metros entre anclas."""
    pts = []
    for i in range(len(anchors) - 1):
        lat1, lon1 = anchors[i]
        lat2, lon2 = anchors[i + 1]
        dlat = (lat2 - lat1) * M_POR_GRADO_LAT
        dlon = (lon2 - lon1) * m_por_grado_lon((lat1 + lat2) / 2)
        rumbo = math.degrees(math.atan2(dlon, dlat)) % 360
        tramos = max(2, round(math.hypot(dlat, dlon) / 300))
        pts.append((lat1, lon1))
        for t in range(1, tramos + 1):
            f = t / (tramos + 1)
            lat, lon = lat1 + (lat2 - lat1) * f, lon1 + (lon2 - lon1) * f
            lado = 1 if t % 2 else -1
            lat, lon = avanza(lat, lon, (rumbo + 90 * lado) % 360, amplitud)
            pts.append((lat, lon))
    pts.append(anchors[-1])
    return pts


def escala_a(pts, objetivo_m):
    """Reescala el trazo alrededor de su centroide para medir `objetivo_m`."""
    if len(pts) < 3 or objetivo_m <= 0:
        return pts
    actual = longitud(pts)
    if actual <= 0:
        return pts
    f = objetivo_m / actual
    clat = sum(p[0] for p in pts) / len(pts)
    clon = sum(p[1] for p in pts) / len(pts)
    return [((p[0] - clat) * f + clat, (p[1] - clon) * f + clon) for p in pts]


def resamplear(pts, paso=PASO):
    salida = [pts[0]]
    i = 1
    while i < len(pts):
        a = salida[-1]
        b = pts[i]
        d = math.hypot(
            (b[0] - a[0]) * M_POR_GRADO_LAT,
            (b[1] - a[1]) * m_por_grado_lon((a[0] + b[0]) / 2),
        )
        if d >= paso:
            f = paso / d
            salida.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
        else:
            i += 1
    return salida


def zigzag_fino(pts, amp):
    """Desviación pequeña alternada para que la línea no sea recta."""
    salida = []
    for i, p in enumerate(pts):
        if 0 < i < len(pts) - 1:
            a, b = pts[i - 1], pts[i + 1]
            rumbo = math.degrees(math.atan2(
                (b[1] - a[1]) * m_por_grado_lon(a[0]),
                (b[0] - a[0]) * M_POR_GRADO_LAT,
            )) % 360
            lado = 1 if i % 2 else -1
            p = avanza(p[0], p[1], (rumbo + 90 * lado) % 360, amp)
        salida.append(p)
    return salida


def alturas(perfil, pts, cerrado):
    n = len(perfil)
    salida = []
    for i in range(len(pts)):
        f = (i / len(pts)) * 2 if cerrado else i / (len(pts) - 1)
        f = min(0.999, max(0.0, f))
        pos = f * (n - 1)
        a = int(pos)
        b = min(n - 1, a + 1)
        t = pos - a
        salida.append(perfil[a] + (perfil[b] - perfil[a]) * t)
    return salida


def js_puntos(pts, alturas_lista):
    lineas = ["    puntos: ["]
    por_linea = 3
    for i in range(0, len(pts), por_linea):
        trozo = pts[i:i + por_linea]
        items = ", ".join(
            "{{ lat: {:.5f}, lon: {:.5f}, alt: {} }}".format(
                trozo[j][0], trozo[j][1], round(alturas_lista[i + j])
            )
            for j in range(len(trozo))
        )
        coma = "," if i + por_linea < len(pts) else ""
        lineas.append("      " + items + coma)
    lineas.append("    ],")
    return "\n".join(lineas)


RASTROS = {
    "avila": {"km": 6.4, "cerrado": False, "ida_vuelta": True, "amp": 70, "anclas": [
        (10.5233, -66.8663), (10.5268, -66.8638), (10.5300, -66.8616),
        (10.5336, -66.8592), (10.5372, -66.8570), (10.5402, -66.8552),
    ]},
    "mucubaji": {"km": 3.8, "cerrado": True, "ida_vuelta": False, "amp": 30, "anclas": [
        (8.7924, -70.8420), (8.7942, -70.8455), (8.7932, -70.8492),
        (8.7900, -70.8508), (8.7870, -70.8496), (8.7856, -70.8460),
        (8.7872, -70.8424), (8.7900, -70.8408),
    ]},
    "picoaguila": {"km": 5.2, "cerrado": False, "ida_vuelta": True, "amp": 70, "anclas": [
        (8.5222, -71.0530), (8.5258, -71.0508), (8.5292, -71.0484),
        (8.5332, -71.0464), (8.5374, -71.0446),
    ]},
    "copey": {"km": 5.5, "cerrado": True, "ida_vuelta": False, "amp": 45, "anclas": [
        (10.9765, -63.9042), (10.9800, -63.9066), (10.9840, -63.9096),
        (10.9878, -63.9112), (10.9852, -63.9144), (10.9812, -63.9132),
        (10.9782, -63.9096),
    ]},
    "pittier": {"km": 7.8, "cerrado": False, "ida_vuelta": False, "amp": 60, "anclas": [
        (10.3595, -67.6815), (10.3652, -67.6848), (10.3708, -67.6892),
        (10.3762, -67.6934), (10.3822, -67.6968), (10.3886, -67.7012),
        (10.3948, -67.7056),
    ]},
    "chuao": {"km": 8.2, "cerrado": False, "ida_vuelta": False, "amp": 45, "anclas": [
        (10.4965, -67.6845), (10.4872, -67.6792), (10.4782, -67.6738),
        (10.4690, -67.6678), (10.4600, -67.6618), (10.4502, -67.6550),
        (10.4410, -67.6472), (10.4316, -67.6398), (10.4230, -67.6334),
        (10.4162, -67.6302),
    ]},
    "roraima": {"km": 12.4, "cerrado": False, "ida_vuelta": False, "amp": 90, "anclas": [
        (5.1030, -61.0275), (5.0990, -61.0284), (5.0940, -61.0304),
        (5.0890, -61.0324), (5.0830, -61.0344), (5.0770, -61.0356),
        (5.0710, -61.0368), (5.0650, -61.0376), (5.0590, -61.0368),
        (5.0540, -61.0340), (5.0490, -61.0304), (5.0450, -61.0290),
    ]},
    "culata": {"km": 6.8, "cerrado": True, "ida_vuelta": False, "amp": 55, "anclas": [
        (8.5596, -71.0196), (8.5618, -71.0238), (8.5610, -71.0284),
        (8.5582, -71.0312), (8.5544, -71.0302), (8.5522, -71.0264),
        (8.5530, -71.0220), (8.5562, -71.0192),
    ]},
}


def main():
    texto = RUTA.read_text(encoding="utf-8")
    perfiles = {}
    for m in re.finditer(r'id: "([a-z]+)",(?:[\s\S]*?)elevation: \[([\d,\s.]+)\]', texto):
        perfiles[m.group(1)] = [float(x) for x in m.group(2).split(",")]

    for rid, cfg in RASTROS.items():
        perfil = perfiles.get(rid)
        if not perfil:
            print(f"  !! sin perfil para {rid}")
            continue
        pts = serpentea(cfg["anclas"], cfg["amp"])
        if cfg["ida_vuelta"]:
            pts = pts + list(reversed(pts[:-1]))
        pts = escala_a(pts, cfg["km"] * 1000)
        pts = zigzag_fino(pts, 18)
        pts = resamplear(pts)
        total = longitud(pts)
        bloque = js_puntos(pts, alturas(perfil, pts, cfg["cerrado"]))
        patron = r'(id: "%s",[\s\S]*?elevation: \[[\d,\s.]+\],)' % rid
        reemplazo = r'\1\n' + bloque
        texto, n = re.subn(patron, reemplazo, texto, count=1)
        if n:
            texto, n2 = re.subn(r'(id: "%s",[\s\S]*?)\n    puntos: \[[\s\S]*?\],\n' % rid, r'\1\n', texto, count=1)
            texto, n3 = re.subn(patron, reemplazo, texto, count=1)
            print(f"  {rid}: {len(pts)} puntos, {total/1000:.2f} km")
        else:
            print(f"  !! no se encontró el bloque de {rid}")

    RUTA.write_text(texto, encoding="utf-8", newline="\n")
    print("Listo.")


if __name__ == "__main__":
    main()
