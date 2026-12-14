"""Genera teselas de color por altitud (tintes hipsométricos) a partir del DEM.

Lee los tiles Terrarium de `assets/dem` y escribe JPEGs coloreados en
`assets/tint`, con el mismo z/x/y. MapLibre los pinta como capa raster debajo
del relieve (hillshade), así la montaña se lee: verde abajo, ocre arriba.

Además genera en `assets/relief` las mismas teselas combinando el tinte con
un sombreado por pendiente (hillshade). Esas teselas son el mapa 2D "Relieve"
del selector de bases y la base por defecto del modo relieve en 3D.

Uso: python tools/make-tint.py
"""

import math
import os
import re
import sys

import numpy as np
from PIL import Image

DEM = os.path.join("app", "src", "main", "assets", "dem")
DEST = os.path.join("app", "src", "main", "assets", "tint")
RELIEF = os.path.join("app", "src", "main", "assets", "relief")

PATRON = re.compile(r"([a-z]+)/(\d+)/(\d+)/(\d+)\.png$", re.IGNORECASE)

# Ramps: (metros, R, G, B) de menor a mayor altitud. Paleta del tema bosque.
RAMP = [
    (0, 0x11, 0x33, 0x22),
    (500, 0x16, 0x3C, 0x26),
    (800, 0x1E, 0x4A, 0x2C),
    (1100, 0x2B, 0x5A, 0x31),
    (1300, 0x3F, 0x66, 0x31),
    (1500, 0x5D, 0x72, 0x33),
    (1700, 0x7D, 0x7A, 0x3A),
    (1900, 0x96, 0x7F, 0x48),
    (2100, 0xA8, 0x91, 0x6A),
    (2300, 0xB9, 0xA8, 0x8E),
    (2500, 0xCF, 0xC5, 0xB4),
    (2800, 0xE8, 0xE2, 0xD6),
]

AZIMUT = np.deg2rad(315)   # luz desde el noroeste, como en los mapas clásicos
ALTURA = np.deg2rad(45)


def rampa(elev):
    alturas = np.array([p[0] for p in RAMP], dtype=np.float32)
    canales = [np.array([p[i] for p in RAMP], dtype=np.float32) for i in (1, 2, 3)]
    salida = np.empty(elev.shape + (3,), dtype=np.uint8)
    for c, valores in enumerate(canales):
        salida[..., c] = np.clip(np.interp(elev, alturas, valores), 0, 255).astype(np.uint8)
    return salida


def metros_por_pixel(z, y, ancho=256):
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / ancho))))
    return 40075016.7 * math.cos(math.radians(lat)) / (256 * (2 ** z))


def sombreado(elev, mpp):
    gy, gx = np.gradient(elev)
    pendiente = np.pi / 2 - np.arctan(np.hypot(gx * mpp, gy * mpp))
    aspecto = np.arctan2(gy * mpp, -gx * mpp)
    luz = (
        np.sin(ALTURA) * np.cos(pendiente)
        + np.cos(ALTURA) * np.sin(pendiente) * np.cos(AZIMUT - aspecto)
    )
    return np.clip(0.42 + 0.72 * luz, 0.32, 1.35)


def procesar(ruta_in, ruta_tint, ruta_relief):
    img = np.asarray(Image.open(ruta_in).convert("RGB"), dtype=np.float32)
    elev = (img[..., 0] * 256.0 + img[..., 1] + img[..., 2] / 256.0) - 32768.0
    rgb = rampa(elev)

    os.makedirs(os.path.dirname(ruta_tint), exist_ok=True)
    Image.fromarray(rgb, "RGB").save(ruta_tint, "JPEG", quality=84, optimize=True)

    m = PATRON.search(ruta_in.replace("\\", "/"))
    if m:
        z, y = int(m.group(2)), int(m.group(4))
        factor = sombreado(elev, metros_por_pixel(z, y))
        relieve = np.clip(rgb.astype(np.float32) * factor[..., None], 0, 255).astype(np.uint8)
        os.makedirs(os.path.dirname(ruta_relief), exist_ok=True)
        Image.fromarray(relieve, "RGB").save(ruta_relief, "JPEG", quality=84, optimize=True)
        return os.path.getsize(ruta_tint) + os.path.getsize(ruta_relief)
    return os.path.getsize(ruta_tint)


def main():
    if not os.path.isdir(DEM):
        print("No hay DEM. Ejecuta antes: python tools/make-dem.py")
        sys.exit(1)
    total_in = 0
    total_out = 0
    cuenta = 0
    for raiz, _, archivos in os.walk(DEM):
        for nombre in archivos:
            if not nombre.lower().endswith(".png"):
                continue
            ruta_in = os.path.join(raiz, nombre)
            rel = os.path.relpath(ruta_in, DEM)
            base = os.path.splitext(rel)[0]
            ruta_tint = os.path.join(DEST, base) + ".jpg"
            ruta_relief = os.path.join(RELIEF, base) + ".jpg"
            total_in += os.path.getsize(ruta_in)
            total_out += procesar(ruta_in, ruta_tint, ruta_relief)
            cuenta += 1
            if cuenta % 50 == 0:
                print(f"  {cuenta} · {total_out / 1024 / 1024:.1f} MB generados")
    print(f"Listo: {cuenta} teselas · DEM {total_in / 1024 / 1024:.1f} MB "
          f"-> tintes+relieve {total_out / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()
