"""Descarga los tiles de elevación (Terrarium) de las zonas offline.

Los guarda en app/src/main/assets/dem/<zona>/<z>/<x>/<y>.png para que MapLibre
pueda mostrar relieve 3D sin internet. Solo zooms 10-12 (suficiente para una
vista de relieve; pesa poco).

Uso: python tools/make-dem.py
"""
import math
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
DEST = os.path.join("app", "src", "main", "assets", "dem")

# Mismas cajas que OFFLINE_ZONES de zones.js: [lon_min, lat_min, lon_max, lat_max]
ZONAS = {
    "avila": [-66.98, 10.37, -66.6, 10.63],
    "merida": [-71.4, 8.4, -70.3, 9.15],
    "pittier": [-67.9, 10.3, -67.3, 10.68],
    "margarita": [-64.2, 10.85, -63.7, 11.2],
    "roraima": [-60.95, 4.95, -60.35, 5.4],
}

ZOOMS = (10, 11)
# El Ávila (zona de uso diario) lleva un nivel más de detalle.
ZOOMS_POR_ZONA = {"avila": (10, 11, 12)}
MARGEN = 1


def deg2num(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180.0) / 360.0 * n)
    lat_r = math.radians(lat)
    y = int((1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n)
    return x, y


def tiles_de(bbox, zooms=None):
    lon_min, lat_min, lon_max, lat_max = bbox
    salida = []
    for z in (zooms or ZOOMS):
        x0, y0 = deg2num(lat_max, lon_min, z)
        x1, y1 = deg2num(lat_min, lon_max, z)
        x0 -= MARGEN
        y0 -= MARGEN
        x1 += MARGEN
        y1 += MARGEN
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                salida.append((z, x, y))
    return salida


def descargar(tarea):
    zona, z, x, y = tarea
    ruta = os.path.join(DEST, zona, str(z), str(x), f"{y}.png")
    if os.path.exists(ruta) and os.path.getsize(ruta) > 0:
        return (tarea, "ok", 0)
    os.makedirs(os.path.dirname(ruta), exist_ok=True)
    url = f"{BASE}/{z}/{x}/{y}.png"
    for intento in range(3):
        try:
            with urllib.request.urlopen(url, timeout=25) as r:
                datos = r.read()
            if datos:
                with open(ruta, "wb") as f:
                    f.write(datos)
                return (tarea, "ok", len(datos))
        except Exception as e:  # noqa: BLE001
            if intento == 2:
                return (tarea, f"error {e}", 0)
            time.sleep(1.5)
    return (tarea, "error", 0)


def main():
    tareas = []
    for zona, bbox in ZONAS.items():
        propias = tiles_de(bbox, ZOOMS_POR_ZONA.get(zona))
        tareas.extend((zona, z, x, y) for z, x, y in propias)
        print(f"{zona}: {len(propias)} tiles")
    print(f"Total: {len(tareas)} tiles")

    total_bytes = 0
    errores = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for i, (tarea, estado, tam) in enumerate(pool.map(descargar, tareas), 1):
            total_bytes += tam
            if estado != "ok":
                errores.append((tarea, estado))
            if i % 20 == 0 or i == len(tareas):
                print(f"  {i}/{len(tareas)} · {total_bytes/1024/1024:.1f} MB")

    print(f"Listo: {total_bytes/1024/1024:.1f} MB descargados")
    if errores:
        print(f"Con error: {len(errores)}")
        for t, e in errores[:10]:
            print("  ", t, e)
        sys.exit(1)


if __name__ == "__main__":
    main()
