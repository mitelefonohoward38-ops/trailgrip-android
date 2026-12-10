# Regenera los mapas offline por zona (PMTiles) del APK.
#
# Datos: OpenStreetMap vía los builds diarios de Protomaps (gratis, licencia
# ODbL). Solo se descargan las baldosas del recuadro de cada zona.
#
# Uso:  powershell -File tools\make-zones.ps1
# Requiere: tools\pmtiles\pmtiles.exe (github.com/protomaps/go-pmtiles)

$ErrorActionPreference = "Stop"
$raiz = Split-Path $PSScriptRoot -Parent
$pmtiles = Join-Path $PSScriptRoot "pmtiles\pmtiles.exe"
$origen = "https://build.protomaps.com/" + (Get-Date -Format yyyyMMdd) + ".pmtiles"
$salida = Join-Path $PSScriptRoot "..\app\src\main\assets\maps"

# Recuadros: min_lon, min_lat, max_lon, max_lat
$zonas = @(
  @{ id = "avila";     bbox = "-66.98,10.37,-66.60,10.63" },   # El Ávila y Caracas
  @{ id = "merida";    bbox = "-71.40,8.40,-70.30,9.15" },     # Mucubají, El Águila, La Culata
  @{ id = "pittier";   bbox = "-67.90,10.30,-67.30,10.68" },   # Henri Pittier y Choroní
  @{ id = "margarita"; bbox = "-64.20,10.85,-63.70,11.20" },   # Cerro El Copey
  @{ id = "roraima";   bbox = "-60.95,4.95,-60.35,5.40" }      # Roraima · Paraitepuy
)

if (-not (Test-Path $salida)) { New-Item -ItemType Directory $salida | Out-Null }

foreach ($z in $zonas) {
  Write-Host "Extrayendo zona $($z.id)..."
  & $pmtiles extract $origen (Join-Path $salida "$($z.id).pmtiles") `
    --bbox=$($z.bbox) --maxzoom=15 --download-threads=4
}

Write-Host "Listo. Archivos en $salida"
