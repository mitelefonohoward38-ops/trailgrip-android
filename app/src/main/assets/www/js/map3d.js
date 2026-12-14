/* TrailGrip · vista 3D experimental (MapLibre GL + relieve offline) */

let m3Map = null;
let m3Pts = [];
let m3Acum = [];
let m3Total = 0;
let m3Prog = 0;
let m3Jugando = false;
let m3Vel = 1;
let m3Frame = null;
let m3UltimoTs = 0;
let m3Zona = null;
let m3PinVuelo = null;
let m3Protocolo = false;
let m3UltimoTrazo = 0;
let m3Seguir = true;
let m3BrujulaActiva = false;
let m3BrujulaSensor = null;
let m3Reenganche = null;

const M3_DURACION = 26; // segundos de vuelo a 1x
const DEM_MAXZOOM = { avila: 12, merida: 11, pittier: 11, margarita: 11, roraima: 11 };
const TINT_MAXZOOM = { avila: 12, merida: 11, pittier: 11, margarita: 11, roraima: 11 };

function map3dDisponible() {
  return typeof maplibregl !== "undefined" && typeof pmtiles !== "undefined";
}

function demBase(zoneId) {
  if (typeof window !== "undefined" && window.MOCK_DEM_BASE) return window.MOCK_DEM_BASE + zoneId;
  return location.origin + "/assets/dem/" + zoneId;
}

function tintBase(zoneId) {
  if (typeof window !== "undefined" && window.MOCK_TINT_BASE) return window.MOCK_TINT_BASE + zoneId;
  return location.origin + "/assets/tint/" + zoneId;
}

/* Glifos de texto (Noto Sans) empaquetados para etiquetas offline. */
function glifosUrl() {
  if (typeof window !== "undefined" && window.MOCK_GLYPHS_BASE) {
    return window.MOCK_GLYPHS_BASE + "{fontstack}/{range}.pbf";
  }
  return location.origin + "/assets/glyphs/{fontstack}/{range}.pbf";
}

function registrarProtocolo3D() {
  if (m3Protocolo || typeof pmtiles === "undefined") return;
  try {
    const protocolo = new pmtiles.Protocol();
    maplibregl.addProtocol("pmtiles", protocolo.tile);
    m3Protocolo = true;
  } catch (e) {}
}

function estilo3D(zona) {
  const modo = basemapActual();
  const sources = {};
  const layers = [
    { id: "fondo", type: "background", paint: { "background-color": "#0b1a13" } }
  ];

  if (zona && modo === "satelite") {
    sources.base = {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Im&aacute;genes &copy; Esri, Maxar, Earthstar Geographics"
    };
    layers.push({
      id: "base-raster",
      type: "raster",
      source: "base",
      paint: { "raster-opacity": 0.96 }
    });
  } else if (zona && modo === "relieve") {
    sources.base = {
      type: "raster",
      tiles: [reliefUrl(zona.id) + "/{z}/{x}/{y}.jpg"],
      tileSize: 256,
      minzoom: 10,
      maxzoom: RELIEF_MAXZOOM[zona.id] || 11,
      attribution: "Relieve offline &copy; TrailGrip · OpenStreetMap"
    };
    layers.push({
      id: "base-raster",
      type: "raster",
      source: "base",
      paint: { "raster-opacity": 1 }
    });
  } else if (zona) {
    sources.base = {
      type: "vector",
      url: "pmtiles://" + zoneUrl(zona.id),
      attribution: "&copy; OpenStreetMap"
    };
    sources.tinte = {
      type: "raster",
      tiles: [tintBase(zona.id) + "/{z}/{x}/{y}.jpg"],
      tileSize: 256,
      minzoom: 10,
      maxzoom: TINT_MAXZOOM[zona.id] || 11
    };
    layers.push(
      {
        id: "tierra",
        type: "fill",
        source: "base",
        "source-layer": "earth",
        paint: { "fill-color": "#17281d" }
      },
      {
        id: "tinte",
        type: "raster",
        source: "tinte",
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 11, 0.95, 13, 0.9, 15, 0.62]
        }
      },      {
        id: "agua",
        type: "fill",
        source: "base",
        "source-layer": "water",
        paint: { "fill-color": "#0e2b31" }
      },
      {
        id: "uso",
        type: "fill",
        source: "base",
        "source-layer": "landuse",
        paint: { "fill-color": "#1d3123", "fill-opacity": 0.45 }
      },
      {
        id: "natural",
        type: "fill",
        source: "base",
        "source-layer": "natural",
        paint: { "fill-color": "#14261a", "fill-opacity": 0.4 }
      },
      {
        id: "senderos",
        type: "line",
        source: "base",
        "source-layer": "roads",
        filter: ["==", ["get", "kind"], "path"],
        paint: {
          "line-color": "#cfe0b4",
          "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 17, 1.8],
          "line-dasharray": [2, 1.5]
        }
      },
      {
        id: "calles",
        type: "line",
        source: "base",
        "source-layer": "roads",
        filter: [
          "in",
          ["get", "kind"],
          ["literal", ["highway", "major_road", "medium_road", "minor_road", "service_road"]]
        ],
        paint: {
          "line-color": "#7d8c72",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 17, 3.2]
        }
      },
      {
        id: "limites",
        type: "line",
        source: "base",
        "source-layer": "boundaries",
        paint: { "line-color": "#3a4f3f", "line-width": 0.8, "line-dasharray": [3, 2] }
      }
    );
  } else {
    sources.base = {
      type: "raster",
      tiles:
        basemapActual() === "satelite"
          ? ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"]
          : ["https://a.tile.opentopomap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 17,
      attribution:
        basemapActual() === "satelite"
          ? "Im&aacute;genes &copy; Esri, Maxar, Earthstar Geographics"
          : "&copy; OpenStreetMap · OpenTopoMap"
    };
    layers.push({
      id: "base-raster",
      type: "raster",
      source: "base",
      paint: { "raster-opacity": 0.9 }
    });
  }

  if (zona) {
    sources.dem = {
      type: "raster-dem",
      tiles: [demBase(zona.id) + "/{z}/{x}/{y}.png"],
      encoding: "terrarium",
      tileSize: 256,
      minzoom: 10,
      maxzoom: DEM_MAXZOOM[zona.id] || 11
    };
    /* En modo relieve las teselas ya traen el sombreado cocido; añadir el
       hillshade encima duplica el efecto y genera artefactos. */
    if (modo !== "relieve") {
      layers.push({
        id: "relieve",
        type: "hillshade",
        source: "dem",
        paint: {
          "hillshade-exaggeration": 0.45,
          "hillshade-shadow-color": "#050a08",
          "hillshade-highlight-color": "#b7c4a6"
        }
      });
    }
  }

  const estilo = { version: 8, sources, layers };

  if (zona) {
    /* Etiquetas de calles y lugares en todos los modos (se dibujan encima del
       mapa, del satélite o del relieve). Los glifos van empaquetados. */
    estilo.glyphs = glifosUrl();
    sources.etiquetas = {
      type: "vector",
      url: "pmtiles://" + zoneUrl(zona.id),
      attribution: "&copy; OpenStreetMap"
    };
    layers.push(
      {
        id: "nombres-calles",
        type: "symbol",
        source: "etiquetas",
        "source-layer": "roads",
        minzoom: 14,
        filter: [
          "in",
          ["get", "kind"],
          ["literal", ["highway", "major_road", "medium_road", "minor_road", "service_road", "path", "track"]]
        ],
        layout: {
          "symbol-placement": "line",
          "symbol-spacing": 240,
          "text-field": ["coalesce", ["get", "name2"], ["get", "name"]],
          "text-font": ["noto-sans"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 9.5, 16, 12],
          "text-letter-spacing": 0.08,
          "text-max-angle": 35
        },
        paint: {
          "text-color": "#d9e0c8",
          "text-halo-color": "#07110C",
          "text-halo-width": 1.3,
          "text-halo-blur": 0.5
        }
      },
      {
        id: "nombres-lugares",
        type: "symbol",
        source: "etiquetas",
        "source-layer": "places",
        minzoom: 10,
        filter: ["has", "name"],
        layout: {
          "text-field": ["coalesce", ["get", "name2"], ["get", "name"]],
          "text-font": ["noto-sans"],
          "text-size": [
            "match",
            ["get", "kind"],
            "city", 14,
            "state_capital", 14,
            "town", 12,
            "village", 11,
            10.5
          ],
          "text-max-width": 9
        },
        paint: {
          "text-color": "#EDE7D9",
          "text-halo-color": "#07110C",
          "text-halo-width": 1.4
        }
      }
    );
    estilo.terrain = { source: "dem", exaggeration: 1.4 };
    estilo.fog = { range: [0.6, 9], color: "#0b1a13", "horizon-blend": 0.12 };
  }
  return estilo;
}

/* ---------- Brújula ---------- */
/* Aguja que gira con el rumbo del mapa; al pulsarla se activa la brújula
   interactiva: el sensor del teléfono orienta el mapa (tu rumbo queda arriba)
   y la aguja apunta al norte real. Otro toque la apaga. */
function engancharSensorRumbo(callback) {
  let suave = null;
  let sinDatos = 0;

  const aplicar = (bruto) => {
    if (bruto == null || !isFinite(bruto)) return;
    if (suave == null) {
      suave = bruto;
    } else {
      const delta = ((bruto - suave + 540) % 360) - 180;
      if (Math.abs(delta) < 1.5) return;
      suave = (suave + delta * 0.45 + 360) % 360;
    }
    sinDatos = 0;
    callback(suave);
  };

  const manejar = (e) => {
    let h = null;
    if (e && typeof e.webkitCompassHeading === "number" && isFinite(e.webkitCompassHeading)) {
      h = e.webkitCompassHeading;
    } else if (e && e.absolute === true && typeof e.alpha === "number" && isFinite(e.alpha)) {
      h = (360 - e.alpha) % 360;
    }
    aplicar(h);
  };

  window.addEventListener("deviceorientationabsolute", manejar, true);
  window.addEventListener("deviceorientation", manejar, true);
  const vigia = setInterval(() => {
    sinDatos += 1;
    if (sinDatos >= 4) {
      clearInterval(vigia);
      showToast("Este teléfono no reporta la brújula al WebView.");
    }
  }, 900);

  return () => {
    clearInterval(vigia);
    window.removeEventListener("deviceorientationabsolute", manejar, true);
    window.removeEventListener("deviceorientation", manejar, true);
  };
}

function montarBrujula(mapa, boton) {
  if (!mapa || !boton) return;
  const aguja = boton.querySelector(".aguja");
  const pintar = () => {
    if (aguja) {
      aguja.style.transform =
        "rotate(" + (-Math.round(mapa.getBearing() * 10) / 10) + "deg)";
    }
  };
  mapa.on("rotate", pintar);
  pintar();
}

function norte3D() {
  if (!m3Map) return;
  /* Salto directo: easeTo a veces no completa el giro, y el norte debe
     responder siempre al primer toque. */
  m3Map.jumpTo({ bearing: 0 });
}

/* Brújula interactiva en el vuelo 3D: el sensor del teléfono manda. */
function alternarBrujula3D() {
  if (!m3Map) return;
  if (m3BrujulaActiva) {
    m3BrujulaActiva = false;
    if (m3BrujulaSensor) m3BrujulaSensor();
    m3BrujulaSensor = null;
    m3Map.jumpTo({ bearing: 0 });
    showToast("Brújula interactiva apagada.");
    return;
  }
  if (m3Jugando) toggleVuelo3D();
  m3BrujulaActiva = true;
  m3Seguir = true;
  mostrarBotonSeguir3D(false);
  const mapa = m3Map;
  m3BrujulaSensor = engancharSensorRumbo((h) => {
    if (!m3Map || m3Map !== mapa || !m3BrujulaActiva) return;
    m3Map.jumpTo({ bearing: h });
  });
  showToast("Brújula interactiva: gira el teléfono y el mapa te acompaña.");
}

function agregarPin3D(p, color, tamano) {  const el = document.createElement("div");
  el.style.cssText =
    "width:" + tamano + "px;height:" + tamano + "px;border-radius:9999px;background:" +
    color + ";border:2px solid #07110C;box-shadow:0 0 0 3px rgba(255,255,255,.18)";
  return new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(m3Map);
}

function openRoute3D() {
  if (!map3dDisponible()) {
    showToast("La vista 3D no está disponible en esta versión.");
    return;
  }
  if (!rmPts || rmPts.length < 2) {
    showToast("Abre primero el explorador de la ruta.");
    return;
  }
  if (rmJugando) toggleVueloRuta();
  const nombre = $("m3d-nombre");
  if (nombre) nombre.textContent = rmRuta ? rmRuta.name : "Ruta";
  $("map3d-fs").classList.remove("hidden");
  setTimeout(montarMapa3D, 120);
}

function montarMapa3D() {
  destruirMapa3D();
  const el = $("map3d");
  if (!el) return;
  registrarProtocolo3D();

  m3Pts = (rmPts || []).slice();
  if (m3Pts.length < 2) {
    closeMap3D();
    return;
  }
  m3Acum = [0];
  m3Total = 0;
  for (let i = 1; i < m3Pts.length; i++) {
    m3Total += haversine(m3Pts[i - 1], m3Pts[i]);
    m3Acum.push(m3Total);
  }
  m3Prog = 0;
  m3Jugando = false;
  m3Seguir = true;
  m3Vel = 1;
  m3UltimoTs = 0;
  m3PinVuelo = null;
  mostrarBotonSeguir3D(false);

  const medio = m3Pts[Math.floor(m3Pts.length / 2)];
  m3Zona = zoneForCoords(medio.lat, medio.lon);
  if (!m3Zona && ultimaPosicion) m3Zona = zoneForCoords(ultimaPosicion.lat, ultimaPosicion.lon);

  try {
    m3Map = new maplibregl.Map({
      container: "map3d",
      style: estilo3D(m3Zona),
      center: [medio.lon, medio.lat],
      zoom: 13,
      pitch: 55,
      bearing: 0,
      antialias: true,
      attributionControl: true
    });
  } catch (e) {
    m3Map = null;
    showToast("No se pudo abrir la vista 3D.");
    closeMap3D();
    return;
  }

  m3Map.on("error", () => {});
  montarBrujula(m3Map, $("m3d-brujula"));

  /* Un gesto real del usuario (arrastrar, pellizcar, girar) pausa la cámara;
     con "Seguir" se retoma. Los cambios programáticos no traen originalEvent. */
  ["dragstart", "zoomstart", "rotatestart", "pitchstart"].forEach((ev) => {
    m3Map.on(ev, (e) => {
      if (e && e.originalEvent) pausarSeguimiento3D();
    });
  });

  /* El primer toque pausa la cámara, aunque sea sin arrastrar. */
  const cont = m3Map.getContainer();
  if (!cont.__toquePausa) {
    cont.__toquePausa = true;
    cont.addEventListener(
      "pointerdown",
      () => {
        pausarSeguimiento3D();
        armarReenganche3D();
      },
      { passive: true }
    );
  }

  m3Map.on("load", () => {
    if (!m3Map) return;
    const coords = m3Pts.map((p) => [p.lon, p.lat]);
    m3Map.addSource("ruta", {
      type: "geojson",
      data: {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: coords }
      }
    });
    m3Map.addSource("ruta-avance", {
      type: "geojson",
      data: {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: coords.slice(0, 1) }
      }
    });
    m3Map.addLayer({
      id: "ruta-completa",
      type: "line",
      source: "ruta",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": "#B7C9A6",
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 4, 15, 6],
        "line-opacity": 0.95
      }
    });
    m3Map.addLayer({
      id: "ruta-borde",
      type: "line",
      source: "ruta-avance",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": "#07110C",
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 10, 15, 14],
        "line-opacity": 0.85
      }
    });
    m3Map.addLayer({
      id: "ruta-linea",
      type: "line",
      source: "ruta-avance",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": "#C6F24E",
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 5.5, 15, 8]
      }
    });

    agregarPin3D(m3Pts[0], "#34D399", 14);
    agregarPin3D(m3Pts[m3Pts.length - 1], "#F87171", 14);
    m3PinVuelo = agregarPin3D(m3Pts[0], "#FFFFFF", 16);

    const bounds = new maplibregl.LngLatBounds();
    m3Pts.forEach((p) => bounds.extend([p.lon, p.lat]));
    m3Map.fitBounds(bounds, {
      padding: { top: 100, bottom: 150, left: 44, right: 44 },
      maxZoom: 15,
      pitch: 55,
      bearing: 0,
      duration: 0
    });

    const nota = $("m3d-nota");
    if (nota) {
      nota.textContent = m3Zona
        ? "Relieve 3D offline · " + m3Zona.name + " · experimental"
        : "Esta ruta está fuera de las zonas con relieve descargado: usa el mapa online.";
    }

    const vel = $("m3d-vel");
    if (vel) vel.textContent = "1x";
    actualizarProgreso3D();
    actualizarTrazo3D(true);
    actualizarBoton3D();
    setTimeout(() => { if (m3Map) m3Map.resize(); }, 300);
  });
}

function punto3D(p) {
  if (!m3Pts.length) return null;
  if (!m3Total) return m3Pts[0];
  const objetivo = Math.max(0, Math.min(1, p)) * m3Total;
  let lo = 0;
  let hi = m3Acum.length - 1;
  while (lo < hi) {
    const medio = (lo + hi) >> 1;
    if (m3Acum[medio] < objetivo) lo = medio + 1;
    else hi = medio;
  }
  if (lo === 0) return m3Pts[0];
  const a = m3Pts[lo - 1];
  const b = m3Pts[lo];
  const tramo = m3Acum[lo] - m3Acum[lo - 1] || 1;
  const f = (objetivo - m3Acum[lo - 1]) / tramo;
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
}

/* Tramo ya recorrido hasta p (0..1) en formato [lon, lat] para MapLibre. */
function tramo3DHasta(p) {
  if (!m3Pts.length) return [];
  if (!m3Total || p <= 0) return [[m3Pts[0].lon, m3Pts[0].lat]];
  const objetivo = Math.max(0, Math.min(1, p)) * m3Total;
  let lo = 0;
  let hi = m3Acum.length - 1;
  while (lo < hi) {
    const medio = (lo + hi) >> 1;
    if (m3Acum[medio] < objetivo) lo = medio + 1;
    else hi = medio;
  }
  const salida = [];
  for (let i = 0; i < lo; i++) salida.push([m3Pts[i].lon, m3Pts[i].lat]);
  if (lo > 0) {
    const a = m3Pts[lo - 1];
    const b = m3Pts[lo];
    const tramo = m3Acum[lo] - m3Acum[lo - 1] || 1;
    const f = (objetivo - m3Acum[lo - 1]) / tramo;
    salida.push([a.lon + (b.lon - a.lon) * f, a.lat + (b.lat - a.lat) * f]);
  }
  return salida;
}

function actualizarTrazo3D(forzar) {
  if (!m3Map) return;
  const ahora = performance.now();
  if (!forzar && m3Prog < 1 && ahora - m3UltimoTrazo < 70) return;
  try {
    const src = m3Map.getSource("ruta-avance");
    if (!src) return;
    src.setData({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: tramo3DHasta(m3Prog) }
    });
    m3UltimoTrazo = ahora;
  } catch (e) {}
}

function actualizarProgreso3D() {
  const pos = punto3D(m3Prog);
  if (m3PinVuelo && pos) m3PinVuelo.setLngLat([pos.lon, pos.lat]);
  actualizarTrazo3D(false);
  const pct = Math.round(m3Prog * 100);
  const barra = $("m3d-barra");
  const texto = $("m3d-pct");
  if (barra) barra.style.width = pct + "%";
  if (texto) texto.textContent = pct + "%";
}

function actualizarBoton3D() {
  const b = $("m3d-play");
  if (!b) return;
  b.innerHTML = m3Jugando
    ? '<i data-lucide="pause" class="w-4 h-4"></i>'
    : '<i data-lucide="play" class="w-4 h-4"></i>';
  b.setAttribute("aria-label", m3Jugando ? "Pausar vuelo 3D" : "Reproducir vuelo 3D");
  callIcons();
}

function pasoVuelo3D(ts) {
  if (!m3Jugando || !m3Map) return;
  if (!m3UltimoTs) m3UltimoTs = ts;
  const dt = Math.min(0.12, (ts - m3UltimoTs) / 1000);
  m3UltimoTs = ts;
  m3Prog += (dt / M3_DURACION) * m3Vel;
  if (m3Prog >= 1) {
    m3Prog = 1;
    m3Jugando = false;
    actualizarProgreso3D();
    actualizarBoton3D();
    return;
  }
  actualizarProgreso3D();
  const pos = punto3D(m3Prog);
  if (pos && m3Seguir) {
    m3Map.jumpTo({
      center: [pos.lon, pos.lat],
      zoom: 13.9,
      pitch: 58,
      bearing: -18 + m3Prog * 36
    });
  }
  m3Frame = requestAnimationFrame(pasoVuelo3D);
}

function pausarSeguimiento3D() {
  if (!m3Jugando || !m3Seguir) return;
  m3Seguir = false;
  mostrarBotonSeguir3D(true);
  armarReenganche3D();
}

/* Reenganche automático a los 8 s sin tocar nada (estilo Google Maps). */
function armarReenganche3D() {
  if (m3Reenganche) clearTimeout(m3Reenganche);
  m3Reenganche = setTimeout(() => {
    m3Reenganche = null;
    if (!m3Map || !m3Jugando || m3Seguir) return;
    m3Seguir = true;
    mostrarBotonSeguir3D(false);
  }, 8000);
}

function mostrarBotonSeguir3D(ver) {
  const b = $("m3d-seguir");
  if (b) b.style.display = ver ? "flex" : "none";
  callIcons();
}

function seguir3D() {
  if (!m3Map) return;
  m3Seguir = true;
  mostrarBotonSeguir3D(false);
  const pos = punto3D(m3Prog);
  if (pos) {
    m3Map.easeTo({
      center: [pos.lon, pos.lat],
      zoom: Math.max(m3Map.getZoom(), 13.4),
      pitch: 58,
      bearing: m3Map.getBearing(),
      duration: 600
    });
  }
}

function toggleVuelo3D() {
  if (!m3Map) return;
  if (m3BrujulaActiva) {
    m3BrujulaActiva = false;
    if (m3BrujulaSensor) m3BrujulaSensor();
    m3BrujulaSensor = null;
  }
  if (m3Jugando) {
    m3Jugando = false;
    if (m3Frame) cancelAnimationFrame(m3Frame);
    m3Frame = null;
    actualizarBoton3D();
    return;
  }
  if (m3Prog >= 1) {
    m3Prog = 0;
    actualizarTrazo3D(true);
  }
  m3Jugando = true;
  m3Seguir = true;
  mostrarBotonSeguir3D(false);
  m3UltimoTs = 0;
  actualizarBoton3D();
  m3Frame = requestAnimationFrame(pasoVuelo3D);
}

function reiniciar3D() {
  if (!m3Map) return;
  m3Jugando = false;
  if (m3Frame) cancelAnimationFrame(m3Frame);
  m3Frame = null;
  m3Prog = 0;
  m3UltimoTs = 0;
  m3Seguir = true;
  mostrarBotonSeguir3D(false);
  actualizarProgreso3D();
  actualizarTrazo3D(true);
  actualizarBoton3D();
  if (m3Pts.length) {
    const bounds = new maplibregl.LngLatBounds();
    m3Pts.forEach((p) => bounds.extend([p.lon, p.lat]));
    m3Map.fitBounds(bounds, {
      padding: { top: 100, bottom: 150, left: 44, right: 44 },
      maxZoom: 15,
      pitch: 55,
      bearing: 0,
      duration: 400
    });
  }
}

function cambiarVel3D() {
  m3Vel = m3Vel === 1 ? 2 : m3Vel === 2 ? 4 : 1;
  const vel = $("m3d-vel");
  if (vel) vel.textContent = m3Vel + "x";
}

function destruirMapa3D() {
  if (m3Map) {
    try { m3Map.remove(); } catch (e) {}
  }
  m3Map = null;
  m3PinVuelo = null;
}

function closeMap3D() {
  m3Jugando = false;
  if (m3Frame) cancelAnimationFrame(m3Frame);
  m3Frame = null;
  m3Seguir = true;
  mostrarBotonSeguir3D(false);
  if (m3Reenganche) { clearTimeout(m3Reenganche); m3Reenganche = null; }
  m3BrujulaActiva = false;
  if (m3BrujulaSensor) m3BrujulaSensor();
  m3BrujulaSensor = null;
  destruirMapa3D();
  $("map3d-fs").classList.add("hidden");
}

/* Reconstruye el mapa 3D con la base elegida (Mapa/Satélite/Relieve),
   conservando el progreso del vuelo. */
function reestilar3D() {
  if (!m3Map) return;
  const prog = m3Prog;
  const jugando = m3Jugando;
  const vel = m3Vel;
  m3Jugando = false;
  if (m3Frame) cancelAnimationFrame(m3Frame);
  m3Frame = null;
  montarMapa3D();
  m3Prog = prog;
  m3Vel = vel;
  actualizarProgreso3D();
  actualizarTrazo3D(true);
  if (jugando) toggleVuelo3D();
}
