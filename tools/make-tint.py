"""Genera teselas de color por altitud (tintes hipsomÃ©tricos) a partir del DEM.

Lee los tiles Terrarium de `assets/dem` y escribe PNGs coloreados en
`assets/tint`, con el mismo z/x/y. MapLibre los pinta como capa raster debajo
del relieve (hillshade), asÃ­ la montaÃ±a se lee: verde abajo, ocre arriba.

Uso: python tools/make-tint.py
"""

import os
import sys

import numpy as np
from PIL import Image

DEM = os.path.join("app", "src", "main", "assets", "dem")
DEST = os.path.join("app", "src", "main", "assets", "tint")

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


def rampa(elev):
    alturas = np.array([p[0] for p in RAMP], dtype=np.float32)
    canales = [np.array([p[i] for p in RAMP], dtype=np.float32) for i in (1, 2, 3)]
    salida = np.empty(elev.shape + (3,), dtype=np.uint8)
    for c, valores in enumerate(canales):
        salida[..., c] = np.clip(np.interp(elev, alturas, valores), 0, 255).astype(np.uint8)
    return salida


def procesar(ruta_in, ruta_out):
    img = np.asarray(Image.open(ruta_in).convert("RGB"), dtype=np.float32)
    elev = (img[..., 0] * 256.0 + img[..., 1] + img[..., 2] / 256.0) - 32768.0
    rgb = rampa(elev)
    os.makedirs(os.path.dirname(ruta_out), exist_ok=True)
    Image.fromarray(rgb, "RGB").save(ruta_out, "JPEG", quality=84, optimize=True)
    return os.path.getsize(ruta_out)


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
            ruta_out = os.path.splitext(os.path.join(DEST, rel))[0] + ".jpg"
            total_in += os.path.getsize(ruta_in)
            total_out += procesar(ruta_in, ruta_out)
            cuenta += 1
            if cuenta % 50 == 0:
                print(f"  {cuenta} Â· {total_out / 1024 / 1024:.1f} MB generados")
    print(f"Listo: {cuenta} teselas Â· DEM {total_in / 1024 / 1024:.1f} MB "
          f"-> tintes {total_out / 1024 / 1024:.1f} MB")


if __name__ == "__main__":
    main()

