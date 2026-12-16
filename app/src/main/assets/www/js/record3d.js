/* TrailGrip · vista 3D en vivo durante la grabación (experimental) */

let r3Map = null;
let r3Pin = null;
let r3Zona = null;
let r3Seguir = true;
let r3Pts = [];
let r3UltimoPintado = 0;
let r3NorteFijo = false;
let r3BrujulaActiva = false;
let r3BrujulaSensor = null;
let r3Reenganche = null;
let r3Generacion = 0;

const R3_ZOOM = 14.2;
const R3_PITCH = 60;

function r3Disponible() {
  return typeof maplibregl !== "undefined" && typeof pmtiles !== "undefined";
}

function r3Activo() {
  const caja = $("live3d");
  return !!(r3Map && caja && !caja.classList.contains("hidden"));
}

function r3Coleccion() {
  const pts = r3Pts || [];
  if (pts.length < 2) return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: {
          type: "LineString",
          coordinates: pts.map((p) => [p.lon, p.lat])
        }
      }
    ]
  };
}

/* Reutiliza el estilo del vuelo 3D (Liberty online u offline, con relieve) y
   añade el trazo que va creciendo con la grabación. */
async function r3Estilo(zona) {
  const estilo = await construirEstilo3D(zona);
  if (!estilo) return null;
  estilo.sources.vivo = { type: "geojson", data: r3Coleccion() };
  estilo.layers.push(
    {
      id: "vivo-borde",
      type: "line",
      source: "vivo",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#07110C", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 10, 15, 14], "line-opacity": 0.85 }
    },
    {
      id: "vivo-linea",
      type: "line",
      source: "vivo",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": "#C6F24E", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 5.5, 15, 8] }
    }
  );
  return estilo;
}

function r3Rumbo() {
  if (r3Pts.length < 2) return 0;
  const a = r3Pts[r3Pts.length - 2];
  const b = r3Pts[r3Pts.length - 1];
  const rad = Math.PI / 180;
  const dLon = (b.lon - a.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function r3PintarPin() {
  const p = r3Pts[r3Pts.length - 1];
  if (!r3Map || !p) return;
  if (!r3Pin) {
    const el = document.createElement("div");
    el.style.cssText = "width:18px;height:18px;position:relative";
    el.innerHTML = '<span class="leaflet-pulse"></span>';
    r3Pin = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([p.lon, p.lat])
      .addTo(r3Map);
  } else {
    r3Pin.setLngLat([p.lon, p.lat]);
  }
}

function r3PintarTrazo(forzar) {
  if (!r3Map) return;
  const ahora = performance.now();
  if (!forzar && ahora - r3UltimoPintado < 900) return;
  r3UltimoPintado = ahora;
  try {
    const src = r3Map.getSource("vivo");
    if (src) src.setData(r3Coleccion());
  } catch (e) {}
}

async function montar3DEnVivo(ptsGuardados) {
  if (r3Map) return;
  const generacion = ++r3Generacion;
  if (!r3Disponible()) {
    showToast("La vista 3D no está disponible en esta versión.");
    return;
  }
  registrarProtocolo3D();
  r3Pts = ptsGuardados
    ? ptsGuardados.slice()
    : (rec.points || []).filter((p) => p && isFinite(p.lat) && isFinite(p.lon));
  const ultimo = r3Pts.length ? r3Pts[r3Pts.length - 1] : ultimaPosicion;
  if (!ultimo) {
    showToast("Esperando la primera señal GPS para el 3D.");
    return;
  }
  r3Zona = zoneForCoords(ultimo.lat, ultimo.lon);
  r3Seguir = true;
  const nota = $("fs-nota");
  if (nota) nota.textContent = "Cargando vista 3D…";

  let estilo = null;
  try { estilo = await r3Estilo(r3Zona); } catch (e) { estilo = null; }
  if (generacion !== r3Generacion) return;
  const cajaLive = $("live3d");
  if (!cajaLive || cajaLive.classList.contains("hidden")) return;
  if (!estilo) {
    detener3DEnVivo();
    showToast("Sin conexión: el 3D en vivo necesita internet la primera vez. Sigues en el mapa 2D.");
    return;
  }

  try {
    r3Map = new maplibregl.Map({
      container: "live3d",
      style: estilo,
      center: [ultimo.lon, ultimo.lat],
      zoom: R3_ZOOM,
      pitch: R3_PITCH,
      bearing: r3Rumbo(),
      maxPitch: 75,
      antialias: true,
      attributionControl: true
    });
  } catch (e) {
    r3Map = null;
    showToast("No se pudo abrir el 3D en vivo.");
    detener3DEnVivo();
    return;
  }

  r3Map.on("error", () => {});
  montarBrujula(r3Map, $("fs-brujula"));
  r3Map.on("load", () => {
    if (!r3Map) return;
    r3PintarTrazo(true);
    r3PintarPin();
    setTimeout(() => { if (r3Map) r3Map.resize(); }, 250);
  });

  ["dragstart", "zoomstart", "rotatestart", "pitchstart"].forEach((ev) => {
    r3Map.on(ev, (e) => {
      if (e && e.originalEvent) {
        r3Seguir = false;
        r3NorteFijo = false;
        armarReenganche3DEnVivo();
      }
    });
  });

  /* El primer toque pausa el seguimiento, aunque sea sin arrastrar. */
  const cont = r3Map.getContainer();
  if (!cont.__toquePausa) {
    cont.__toquePausa = true;
    cont.addEventListener(
      "pointerdown",
      () => {
        r3Seguir = false;
        r3NorteFijo = false;
        armarReenganche3DEnVivo();
      },
      { passive: true }
    );
  }

  if (nota) {
    const local = r3Zona && typeof demZonaInstalada === "function" && demZonaInstalada(r3Zona.id);
    nota.textContent = r3Zona
      ? (local
          ? "3D en vivo sin datos · relieve de " + r3Zona.name + " descargado"
          : "3D en vivo · " + r3Zona.name + " · relieve online")
      : "3D en vivo · esta ruta está fuera de las zonas descargables";
  }
  setTimeout(() => { if (r3Map) r3Map.resize(); }, 260);
}

async function alternar3DEnVivo() {
  const caja = $("live3d");
  const holder = $("map-fs-holder");
  if (!caja || !holder) return;

  if (!caja.classList.contains("hidden")) {
    detener3DEnVivo();
    return;
  }

  caja.classList.remove("hidden");
  holder.classList.add("hidden");
  const btn = $("fs-3d");
  if (btn) btn.textContent = "2D";
  await montar3DEnVivo();
  if (!r3Activo()) {
    caja.classList.add("hidden");
    holder.classList.remove("hidden");
    if (btn) btn.textContent = "3D";
    const brujulaApagada = $("fs-brujula");
    if (brujulaApagada) brujulaApagada.style.display = "none";
    return;
  }
  const brujula = $("fs-brujula");
  if (brujula) brujula.style.display = "flex";
  callIcons();
}

function abrirMapa3D() {
  if (!$("map-fs")) return;
  if (!mapaEnPantallaCompleta) toggleMapFull();
  const caja = $("live3d");
  if (caja && caja.classList.contains("hidden")) {
    setTimeout(() => {
      if (mapaEnPantallaCompleta) alternar3DEnVivo();
    }, 320);
  }
}

function detener3DEnVivo() {
  r3Generacion++;
  if (r3Map) {
    try { r3Map.remove(); } catch (e) {}
  }
  r3Map = null;
  r3Pin = null;
  r3Zona = null;
  r3Pts = [];
  r3UltimoPintado = 0;
  r3NorteFijo = false;
  r3BrujulaActiva = false;
  if (r3Reenganche) { clearTimeout(r3Reenganche); r3Reenganche = null; }
  if (r3BrujulaSensor) r3BrujulaSensor();
  r3BrujulaSensor = null;
  const caja = $("live3d");
  if (caja) caja.classList.add("hidden");
  const holder = $("map-fs-holder");
  if (holder) holder.classList.remove("hidden");
  const btn = $("fs-3d");
  if (btn) btn.textContent = "3D";
  const brujula = $("fs-brujula");
  if (brujula) brujula.style.display = "none";
  const nota = $("fs-nota");
  if (nota) nota.textContent = "La grabación sigue aunque salgas de esta pantalla.";
}

/* Llamado desde updateMap() con cada punto nuevo del GPS. */
function actualizar3DEnVivo(point) {
  if (!r3Activo() || !point || !isFinite(point.lat) || !isFinite(point.lon)) return;
  const ultimo = r3Pts[r3Pts.length - 1];
  if (ultimo && ultimo.lat === point.lat && ultimo.lon === point.lon) return;

  r3Pts.push({ lat: point.lat, lon: point.lon });
  if (r3Pts.length > 6000) r3Pts = r3Pts.slice(-6000);

  if (!r3Zona) {
    const zona = zoneForCoords(point.lat, point.lon);
    if (zona) r3Zona = zona;
  }

  r3PintarTrazo(false);
  r3PintarPin();
  if (r3Seguir) {
    try {
      r3Map.easeTo({
        center: [point.lon, point.lat],
        /* Con la brújula fijada al norte, la cámara sigue el punto pero sin
           girar el rumbo con cada tramo. */
        bearing: r3NorteFijo ? undefined : r3Rumbo(),
        duration: 850,
        essential: true
      });
    } catch (e) {}
  }
}

/* Reenganche automático a los 8 s sin tocar nada (estilo Google Maps). */
function armarReenganche3DEnVivo() {
  if (r3Reenganche) clearTimeout(r3Reenganche);
  r3Reenganche = setTimeout(() => {
    r3Reenganche = null;
    if (!r3Map || r3Seguir) return;
    if (rec.status !== "recording" && rec.status !== "paused") return;
    r3Seguir = true;
    const p = r3Pts[r3Pts.length - 1];
    if (p) {
      try {
        r3Map.easeTo({ center: [p.lon, p.lat], duration: 700, essential: true });
      } catch (e) {}
    }
  }, 8000);
}

function norte3DEnVivo() {  if (!r3Map) return;
  r3NorteFijo = true;
  /* Salto directo al norte (easeTo a veces no completa el giro). */
  r3Map.jumpTo({ bearing: 0 });
}

/* Brújula interactiva durante la grabación: el sensor del teléfono orienta
   el mapa (tu rumbo queda arriba). Otro toque en la brújula la apaga. */
function alternarBrujulaEnVivo() {
  if (!r3Map) return;
  if (r3BrujulaActiva) {
    r3BrujulaActiva = false;
    if (r3BrujulaSensor) r3BrujulaSensor();
    r3BrujulaSensor = null;
    r3NorteFijo = false;
    r3Map.jumpTo({ bearing: 0 });
    showToast("Brújula interactiva apagada.");
    return;
  }
  r3BrujulaActiva = true;
  r3NorteFijo = true;
  const mapa = r3Map;
  r3BrujulaSensor = engancharSensorRumbo((h) => {
    if (!r3Map || r3Map !== mapa || !r3BrujulaActiva) return;
    r3Map.jumpTo({ bearing: h });
  });
  showToast("Brújula interactiva: gira el teléfono y el mapa te acompaña.");
}

function seguirEn3D() {
  if (!r3Map) return;
  const p = r3Pts[r3Pts.length - 1] || ultimaPosicion;
  if (!p) return;
  r3Seguir = true;
  if (r3Reenganche) { clearTimeout(r3Reenganche); r3Reenganche = null; }
  try {
    r3Map.easeTo({
      center: [p.lon, p.lat],
      zoom: Math.max(r3Map.getZoom(), 13.4),
      pitch: R3_PITCH,
      bearing: r3Rumbo(),
      duration: 650,
      essential: true
    });
  } catch (e) {}
}

/* Reconstruye el 3D en vivo con la base elegida (Mapa/Satélite/Relieve) o tras
   descargar/liberar el relieve, conservando el trazo ya grabado. */
function r3Reestilar() {
  const caja = $("live3d");
  if (!caja || caja.classList.contains("hidden")) return;
  const pts = r3Pts.slice();
  if (!pts.length) return;
  if (r3Map) {
    try { r3Map.remove(); } catch (e) {}
    r3Map = null;
    r3Pin = null;
  }
  /* Invalida cualquier montaje en curso (cambio de base durante la carga). */
  r3Generacion++;
  montar3DEnVivo(pts);
}
