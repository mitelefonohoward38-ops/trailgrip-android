# -*- coding: utf-8 -*-
"""Extrae los senderos reales (OpenStreetMap) de los PMTiles de cada zona.

Lee `assets/maps/<zona>.pmtiles` y escribe `tools/trails/<zona>.geojson` con
los trazos OSM de la capa `roads` (kind: path/track) y los nombres, para
construir los trazos del catálogo con geometría verificada, no inventada.

Uso: python tools/extract-trails.py [zona ...]
"""

import gzip
import json
import math
import struct
import sys
from pathlib import Path

from pmtiles.reader import Reader, MmapSource

RAIZ = Path(__file__).resolve().parent.parent
MAPAS = RAIZ / "app" / "src" / "main" / "assets" / "maps"
SALIDA = RAIZ / "tools" / "trails"

ZONAS = {
    "avila": [-66.98, 10.37, -66.6, 10.63],
    "merida": [-71.4, 8.4, -70.3, 9.15],
    "pittier": [-67.9, 10.3, -67.3, 10.68],
    "margarita": [-64.2, 10.85, -63.7, 11.2],
    "roraima": [-61.4, 4.9, -60.6, 5.4],
}

Z_EXTRACTO = 14


def varint(buf, pos):
    resultado = 0
    shift = 0
    while True:
        b = buf[pos]
        pos += 1
        resultado |= (b & 0x7F) << shift
        if not (b & 0x80):
            return resultado, pos
        shift += 7


def zigzag(v):
    return (v >> 1) ^ -(v & 1)


def decodificar_mvt(data):
    """Decodificador MVT mínimo: devuelve capas con features."""
    pos = 0
    capas = []
    while pos < len(data):
        tag, pos = varint(data, pos)
        campo, wire = tag >> 3, tag & 7
        if wire == 2:
            largo, pos = varint(data, pos)
            cuerpo = data[pos:pos + largo]
            pos += largo
            if campo == 3:
                capas.append(leer_capa(bytes(cuerpo)))
        elif wire == 0:
            _, pos = varint(data, pos)
        elif wire == 5:
            pos += 4
        elif wire == 1:
            pos += 8
        else:
            break
    return capas


def leer_capa(cuerpo):
    capa = {"nombre": "", "features": [], "claves": [], "valores": []}
    pos = 0
    pendientes = []
    while pos < len(cuerpo):
        tag, pos = varint(cuerpo, pos)
        campo, wire = tag >> 3, tag & 7
        if wire == 2:
            largo, pos = varint(cuerpo, pos)
            trozo = bytes(cuerpo[pos:pos + largo])
            pos += largo
            if campo == 1:
                capa["nombre"] = trozo.decode("utf-8", "ignore")
            elif campo == 2:
                pendientes.append(trozo)
            elif campo == 3:
                capa["claves"].append(trozo.decode("utf-8", "ignore"))
            elif campo == 4:
                capa["valores"].append(decodificar_valor(trozo))
        elif wire == 0:
            _, pos = varint(cuerpo, pos)
        elif wire == 5:
            pos += 4
        elif wire == 1:
            pos += 8
        else:
            break
    for trozo in pendientes:
        capa["features"].append(leer_feature(trozo, capa["claves"], capa["valores"]))
    return capa


def decodificar_valor(cuerpo):
    pos = 0
    valor = None
    while pos < len(cuerpo):
        tag, pos = varint(cuerpo, pos)
        campo, wire = tag >> 3, tag & 7
        if wire == 2:
            largo, pos = varint(cuerpo, pos)
            trozo = cuerpo[pos:pos + largo]
            pos += largo
            if campo in (1, 2, 3, 4, 5):
                valor = trozo.decode("utf-8", "ignore")
        elif wire == 0:
            v, pos = varint(cuerpo, pos)
            if campo in (3, 4, 6):
                valor = v
        elif wire == 5:
            if campo == 2:
                valor = struct.unpack("<f", cuerpo[pos:pos + 4])[0]
            pos += 4
        elif wire == 1:
            if campo == 3:
                valor = struct.unpack("<d", cuerpo[pos:pos + 8])[0]
            pos += 8
        else:
            break
    return valor


def leer_feature(cuerpo, claves, valores):
    f = {"props": {}, "tipo": 0, "geo": []}
    pos = 0
    tags = None
    while pos < len(cuerpo):
        tag, pos = varint(cuerpo, pos)
        campo, wire = tag >> 3, tag & 7
        if wire == 2:
            largo, pos = varint(cuerpo, pos)
            trozo = cuerpo[pos:pos + largo]
            pos += largo
            if campo == 2:
                tags = trozo
            elif campo == 4:
                f["geo"] = trozo
        elif wire == 0:
            v, pos = varint(cuerpo, pos)
            if campo == 3:
                f["tipo"] = v
        elif wire == 5:
            pos += 4
        elif wire == 1:
            pos += 8
        else:
            break
    if tags:
        i = 0
        while i < len(tags):
            k, i = varint(tags, i)
            v, i = varint(tags, i)
            if k < len(claves) and v < len(valores):
                f["props"][claves[k]] = valores[v]
    return f


def geometrias_linestring(geo_raw, extent, z, x, y, n_lon, n_lat):
    """Convierte comandos MVT en [lon, lat] reales; devuelve cada LineString."""
    pos = 0
    resultados = []
    cur = []
    cx, cy = 0, 0
    while pos < len(geo_raw):
        cmd, pos = varint(geo_raw, pos)
        comando, cuenta = cmd & 7, cmd >> 3
        if comando == 1:
            for _ in range(cuenta):
                dx, pos = varint(geo_raw, pos)
                dy, pos = varint(geo_raw, pos)
                cx += zigzag(dx)
                cy += zigzag(dy)
                if cur:
                    resultados.append(cur)
                cur = [[cx, cy]]
        elif comando == 2:
            for _ in range(cuenta):
                dx, pos = varint(geo_raw, pos)
                dy, pos = varint(geo_raw, pos)
                cx += zigzag(dx)
                cy += zigzag(dy)
                cur.append([cx, cy])
        elif comando == 7:
            if cur:
                cur.append(cur[0])
        else:
            break
    if cur:
        resultados.append(cur)

    salida = []
    escala = 360.0 / (extent * (2 ** z))
    lon0 = x / (2 ** z) * 360 - 180
    lat_rad = math.pi * (1 - 2 * y / (2 ** z))
    lat0 = math.degrees(math.atan(math.sinh(lat_rad)))
    lat1 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / (2 ** z)))))
    for cur in resultados:
        if len(cur) < 2:
            continue
        linea = []
        for px, py in cur:
            lon = lon0 + px * escala
            # y del tile va de lat1 (top) a lat0 (bottom)
            lat = lat1 - (py / extent) * (lat1 - lat0)
            linea.append([round(lon, 6), round(lat, 6)])
        salida.append(linea)
    return salida


def leer_rango(ruta, offset, length):
    with open(ruta, "rb") as f:
        f.seek(offset)
        return f.read(length)


def extraer_zona(zona, bbox):
    ruta_pmtiles = MAPAS / f"{zona}.pmtiles"
    if not ruta_pmtiles.exists():
        print(f"  !! no existe {ruta_pmtiles.name}")
        return
    lector = Reader(lambda offset, length: leer_rango(ruta_pmtiles, offset, length))
    cabecera = lector.header()
    max_zoom = int(cabecera.get("max_zoom") or 0)
    z = min(Z_EXTRACTO, max_zoom)
    if z < 10:
        print(f"  !! {zona}: max_zoom {max_zoom} inesperado")
        return
    lon_w, lat_s, lon_e, lat_n = bbox

    def tile_xy(lon, lat):
        xt = (lon + 180) / 360 * (2 ** z)
        yt = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * (2 ** z)
        return int(xt), int(yt)

    x0, y1 = tile_xy(lon_w, lat_n)
    x1, y0 = tile_xy(lon_e, lat_s)

    features = []
    vistos = set()
    for ty in range(y1, y0 + 1):
        for tx in range(x0, x1 + 1):
            tile = lector.get(z, tx, ty)
            if not tile:
                continue
            if bytes(tile[:2]) == b"\x1f\x8b":
                tile = gzip.decompress(bytes(tile))
            try:
                capas = decodificar_mvt(bytes(tile))
            except Exception:
                continue
            for capa in capas:
                if capa["nombre"] != "roads":
                    continue
                for f in capa["features"]:
                    kind = f["props"].get("kind", "")
                    if kind not in ("path", "track"):
                        continue
                    for linea in geometrias_linestring(f["geo"], 4096, z, tx, ty, 0, 0):
                        llave = json.dumps(linea[0]) + json.dumps(linea[-1]) + str(len(linea))
                        if llave in vistos:
                            continue
                        vistos.add(llave)
                        props = {
                            k: f["props"].get(k)
                            for k in ("name", "name2", "kind", "kind_detail", "sac_scale", "trail_visibility")
                            if f["props"].get(k) is not None
                        }
                        features.append({"type": "Feature", "properties": props,
                                         "geometry": {"type": "LineString", "coordinates": linea}})
    SALIDA.mkdir(exist_ok=True)
    destino = SALIDA / f"{zona}.geojson"
    destino.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")
    con_nombre = sum(1 for f in features if f["properties"].get("name"))
    print(f"  {zona}: {len(features)} tramos de sendero ({con_nombre} con nombre) z{z} tiles {x1-x0+1}x{y0-y1+1}")


def main():
    zonas = sys.argv[1:] or list(ZONAS)
    for zona in zonas:
        extraer_zona(zona, ZONAS[zona])
    print("Listo.")


if __name__ == "__main__":
    main()
