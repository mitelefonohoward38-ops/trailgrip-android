/* TrailGrip · vista 3D (MapLibre GL + relieve Terrarium online o descargado) */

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

/* Relieve 3D: teselas Terrarium gratuitas de AWS Terrain Tiles. Con datos se
   piden a internet; si el usuario descargó el relieve de la zona desde
   "Mapas offline", se sirven desde el teléfono sin conexión. */
const DEM_ONLINE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const DEM_ONLINE_MAXZOOM = 14;

/* Mapa 3D: estilo vectorial Liberty de OpenFreeMap (datos de OpenStreetMap,
   gratis y sin claves) con relieve real. Sin conexión se usa la base vectorial
   offline ya incluida en la app (assets/maps) con el mismo relieve. */
const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const OPENFREEMAP_GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const OSM_RASTER = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ESRI_IMAGERY = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const ESRI_ATRIB = "Im&aacute;genes &copy; Esri, Maxar, Earthstar Geographics";
const OSM_ATRIB = "&copy; OpenStreetMap";

let m3Generacion = 0;
let m3LibertadCache = null;

function map3dDisponible() {
  return typeof maplibregl !== "undefined" && typeof pmtiles !== "undefined";
}

function demLocalBase(zoneId) {
  if (typeof window !== "undefined" && window.MOCK_DEM_BASE) return window.MOCK_DEM_BASE + zoneId;
  if (typeof ANDROID !== "undefined" && ANDROID && ANDROID.demBaseUrl) {
    return ANDROID.demBaseUrl() + "/" + zoneId;
  }
  return location.origin + "/relieve/" + zoneId;
}

function fuenteDem(zona) {
  const id = zona && zona.id;
  if (id && typeof demZonaInstalada === "function" && demZonaInstalada(id)) {
    return {
      type: "raster-dem",
      tiles: [demLocalBase(id) + "/{z}/{x}/{y}.png"],
      encoding: "terrarium",
      tileSize: 256,
      minzoom: 10,
      maxzoom: DEM_MAXZOOM[id] || 11
    };
  }
  return {
    type: "raster-dem",
    tiles: [DEM_ONLINE],
    encoding: "terrarium",
    tileSize: 256,
    maxzoom: DEM_ONLINE_MAXZOOM
  };
}

function registrarProtocolo3D() {
  if (m3Protocolo || typeof pmtiles === "undefined") return;
  try {
    const protocolo = new pmtiles.Protocol();
    maplibregl.addProtocol("pmtiles", protocolo.tile);
    m3Protocolo = true;
  } catch (e) {}
}

function cargarEstiloLiberty() {
  if (m3LibertadCache) return Promise.resolve(m3LibertadCache);
  return new Promise((resolve, reject) => {
    let cerrado = false;
    const reloj = setTimeout(() => {
      if (cerrado) return;
      cerrado = true;
      reject(new Error("tiempo agotado"));
    }, 8000);
    fetch(OPENFREEMAP_STYLE)
      .then((r) => {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then((json) => {
        if (cerrado) return;
        cerrado = true;
        clearTimeout(reloj);
        m3LibertadCache = json;
        resolve(json);
      })
      .catch((e) => {
        if (cerrado) return;
        cerrado = true;
        clearTimeout(reloj);
        reject(e);
      });
  });
}

/* Cielo azul de atmósfera (MapLibre 4 usa la propiedad raíz `sky`). */
function cielo3D() {
  return {
    "sky-color": "#7fb8ea",
    "horizon-color": "#e6f0f8",
    "fog-color": "#c9dcea",
    "sky-horizon-blend": 0.6,
    "horizon-fog-blend": 0.7,
    "fog-ground-blend": 0.5,
    "atmosphere-blend": 0.8
  };
}

function sombra3D() {
  return {
    id: "trailgrip-relieve",
    type: "hillshade",
    source: "dem",
    paint: {
      "hillshade-exaggeration": 0.48,
      "hillshade-shadow-color": "#1c2a20",
      "hillshade-highlight-color": "#f3f6ec",
      "hillshade-accent-color": "#7d8f74"
    }
  };
}

/* Estilo Liberty de OpenFreeMap (online) + relieve real, sombreado y cielo.
   El sombreado va encima de la tierra y debajo de carreteras y etiquetas. */
function estiloLibertad3D(zona, base) {
  const estilo = JSON.parse(JSON.stringify(base));
  estilo.sources = estilo.sources || {};
  estilo.layers = estilo.layers || [];
  estilo.sources.dem = fuenteDem(zona);
  const capas = estilo.layers;
  let idx = capas.findIndex((l) => /^road_.*_casing$/.test(l.id || ""));
  if (idx < 0) idx = capas.findIndex((l) => l.type === "symbol");
  const sombra = sombra3D();
  if (idx >= 0) capas.splice(idx, 0, sombra);
  else capas.push(sombra);
  estilo.terrain = { source: "dem", exaggeration: 1.45 };
  estilo.sky = cielo3D();
  return estilo;
}

/* Capas de etiquetas (calles y lugares) sobre la base vectorial offline. */
function capasNombres3D() {
  return [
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
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 9.5, 16, 12],
        "text-letter-spacing": 0.08,
        "text-max-angle": 35
      },
      paint: {
        "text-color": "#e6e2d3",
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
        "text-font": ["Noto Sans Regular"],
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
  ];
}

/* Base raster (satélite o relieve offline ya incluido en la app) con relieve. */
function estiloRaster3D(zona, modo) {
  const sources = {};
  const layers = [
    { id: "fondo", type: "background", paint: { "background-color": "#0b1a13" } }
  ];
  if (modo === "satelite") {
    sources.base = {
      type: "raster",
      tiles: [ESRI_IMAGERY],
      tileSize: 256,
      maxzoom: 19,
      attribution: ESRI_ATRIB
    };
  } else {
    sources.base = {
      type: "raster",
      tiles: [reliefUrl(zona.id) + "/{z}/{x}/{y}.jpg"],
      tileSize: 256,
      minzoom: 10,
      maxzoom: RELIEF_MAXZOOM[zona.id] || 11,
      attribution: "Relieve offline &copy; TrailGrip · OpenStreetMap"
    };
  }
  layers.push({
    id: "base-raster",
    type: "raster",
    source: "base",
    paint: { "raster-opacity": modo === "satelite" ? 0.96 : 1 }
  });

  sources.dem = fuenteDem(zona);
  if (modo === "satelite") layers.push(sombra3D());

  if (zona) {
    sources.etiquetas = {
      type: "vector",
      url: "pmtiles://" + zoneUrl(zona.id),
      attribution: OSM_ATRIB
    };
    layers.push(...capasNombres3D());
  }

  const estilo = { version: 8, sources, layers };
  if (zona) estilo.glyphs = OPENFREEMAP_GLYPHS;
  estilo.terrain = { source: "dem", exaggeration: 1.45 };
  return estilo;
}

/* Base vectorial offline ya incluida en la app (PMTiles de OSM) + relieve.
   Se usa cuando no hay internet o el estilo online no carga. Sin conexión las
   etiquetas no se descargan (sus glifos son online), pero el mapa y el 3D sí. */
function estiloOffline3D(zona) {
  const modo = basemapActual();
  const sources = {};
  const layers = [
    { id: "fondo", type: "background", paint: { "background-color": "#0b1a13" } }
  ];

  if (!zona) {
    /* Ruta fuera de las zonas descargables: mapa estándar de OSM online. */
    sources.base = {
      type: "raster",
      tiles: [modo === "satelite" ? ESRI_IMAGERY : OSM_RASTER],
      tileSize: 256,
      maxzoom: 19,
      attribution: modo === "satelite" ? ESRI_ATRIB : OSM_ATRIB
    };
    layers.push({
      id: "base-raster",
      type: "raster",
      source: "base",
      paint: { "raster-opacity": 0.9 }
    });
    sources.dem = fuenteDem(null);
    layers.push(sombra3D());
    const estilo = { version: 8, sources, layers };
    estilo.terrain = { source: "dem", exaggeration: 1.45 };
    return estilo;
  }

  sources.base = {
    type: "vector",
    url: "pmtiles://" + zoneUrl(zona.id),
    attribution: OSM_ATRIB
  };
  sources.dem = fuenteDem(zona);
  layers.push(
    {
      id: "tierra",
      type: "fill",
      source: "base",
      "source-layer": "earth",
      paint: { "fill-color": "#17281d" }
    },
    {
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
    sombra3D(),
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

  const estilo = { version: 8, sources, layers };
  if (typeof navigator === "undefined" || navigator.onLine !== false) {
    sources.etiquetas = {
      type: "vector",
      url: "pmtiles://" + zoneUrl(zona.id),
      attribution: OSM_ATRIB
    };
    layers.push(...capasNombres3D());
    estilo.glyphs = OPENFREEMAP_GLYPHS;
  }
  estilo.terrain = { source: "dem", exaggeration: 1.4 };
  return estilo;
}

/* Elige el estilo 3D: Liberty online para mapa/relieve, raster para satélite
   y base vectorial offline si no hay conexión. Devuelve null si no es posible. */
async function construirEstilo3D(zona) {
  const modo = basemapActual();
  if (modo === "satelite" || (modo === "relieve" && zona)) {
    return estiloRaster3D(zona, modo);
  }
  const sinRed = typeof navigator !== "undefined" && navigator.onLine === false;
  if (!sinRed) {
    try {
      const base = await cargarEstiloLiberty();
      return estiloLibertad3D(zona, base);
    } catch (e) {}
  }
  return zona ? estiloOffline3D(zona) : null;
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
  setTimeout(() => montarMapa3D(false), 120);
}

/* Monta (o vuelve a montar, si conservar) el mapa 3D del vuelo. El estilo se
   resuelve antes de crear el mapa: Liberty online con relieve, base raster en
   satélite/relieve, u offline con la base incluida si no hay conexión. */
async function montarMapa3D(conservar) {
  const generacion = ++m3Generacion;
  const previo = conservar
    ? { pts: m3Pts.slice(), prog: m3Prog, jugando: m3Jugando, vel: m3Vel }
    : null;
  destruirMapa3D();
  const el = $("map3d");
  if (!el) return;
  registrarProtocolo3D();

  m3Pts = previo && previo.pts.length >= 2 ? previo.pts : (rmPts || []).slice();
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
  m3Prog = previo ? previo.prog : 0;
  m3Jugando = false;
  m3Seguir = true;
  m3Vel = previo ? previo.vel : 1;
  m3UltimoTs = 0;
  m3PinVuelo = null;
  mostrarBotonSeguir3D(false);
  const vel = $("m3d-vel");
  if (vel) vel.textContent = m3Vel + "x";

  const medio = m3Pts[Math.floor(m3Pts.length / 2)];
  m3Zona = zoneForCoords(medio.lat, medio.lon);
  if (!m3Zona && ultimaPosicion) m3Zona = zoneForCoords(ultimaPosicion.lat, ultimaPosicion.lon);

  const nota = $("m3d-nota");
  if (nota) nota.textContent = "Cargando mapa 3D…";
  actualizarBotonDem3D();

  const estilo = await construirEstilo3D(m3Zona);
  if (generacion !== m3Generacion) return;
  if (!estilo) {
    showToast("Sin conexión: el 3D necesita internet la primera vez. Sigues en el mapa 2D offline.");
    closeMap3D();
    return;
  }
  if ($("map3d-fs").classList.contains("hidden")) return;

  try {
    m3Map = new maplibregl.Map({
      container: "map3d",
      style: estilo,
      center: [medio.lon, medio.lat],
      zoom: 13,
      pitch: 55,
      bearing: 0,
      maxPitch: 75,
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

    if (previo) {
      const pos = punto3D(m3Prog);
      if (pos) {
        m3Map.jumpTo({
          center: [pos.lon, pos.lat],
          zoom: 13.9,
          pitch: 58,
          bearing: -18 + m3Prog * 36
        });
      }
    } else {
      const bounds = new maplibregl.LngLatBounds();
      m3Pts.forEach((p) => bounds.extend([p.lon, p.lat]));
      m3Map.fitBounds(bounds, {
        padding: { top: 100, bottom: 150, left: 44, right: 44 },
        maxZoom: 15,
        pitch: 55,
        bearing: 0,
        duration: 0
      });
    }

    const relieveLocal = m3Zona && typeof demZonaInstalada === "function" && demZonaInstalada(m3Zona.id);
    if (nota) {
      nota.textContent = m3Zona
        ? (relieveLocal
            ? "Relieve 3D offline · " + m3Zona.name
            : "Mapa 3D online · relieve gratis descargable · " + m3Zona.name)
        : "Mapa 3D online · esta ruta está fuera de las zonas descargables";
    }
    actualizarBotonDem3D();
    actualizarProgreso3D();
    actualizarTrazo3D(true);
    actualizarBoton3D();
    if (previo && previo.jugando) {
      m3Jugando = false;
      toggleVuelo3D();
    }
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
  m3Generacion++;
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

/* Reconstruye el mapa 3D con la base elegida (Mapa/Satélite/Relieve) o tras
   descargar/liberar el relieve, conservando el progreso del vuelo. */
function reestilar3D() {
  const caja = $("map3d-fs");
  if (!caja || caja.classList.contains("hidden")) return;
  montarMapa3D(true);
}

/* ---------- Relieve 3D sin datos (descarga por zona) ---------- */

/* Botón de la vista 3D: descarga el relieve de la zona abierta para tener 3D
   sin conexión. Oculta el botón si la zona ya está descargada o si la ruta
   queda fuera de las zonas descargables. */
function actualizarBotonDem3D() {
  const b = $("m3d-dem");
  if (!b) return;
  if (!m3Zona || typeof demZonaInstalada !== "function" || demZonaInstalada(m3Zona.id)) {
    b.classList.add("hidden");
    b.classList.remove("flex");
    return;
  }
  const prog = typeof demProgressDe === "function" ? demProgressDe(m3Zona.id) : null;
  b.classList.remove("hidden");
  b.classList.add("flex");
  if (prog != null) {
    b.disabled = true;
    b.innerHTML = '<i data-lucide="download" class="w-3.5 h-3.5"></i> Descargando relieve… ' + prog + '%';
  } else {
    b.disabled = false;
    const mb = typeof demTamanoMB === "function" ? demTamanoMB(m3Zona.id) : null;
    b.innerHTML =
      '<i data-lucide="download" class="w-3.5 h-3.5"></i> Descargar relieve 3D sin datos' +
      (mb ? " · " + String(mb).replace(".", ",") + " MB" : "");
  }
  if (typeof callIcons === "function") callIcons();
}

function descargarDem3D() {
  if (!m3Zona || typeof downloadDem !== "function") return;
  downloadDem(m3Zona.id);
}

function onDemProgress3D() {
  actualizarBotonDem3D();
}

/* Tras descargar o liberar el relieve de una zona: reestila el mapa para que
   use la copia local (o vuelva a internet) sin reabrir la vista. */
function onDemCambio3D() {
  actualizarBotonDem3D();
  const caja = $("map3d-fs");
  if (caja && !caja.classList.contains("hidden") && m3Pts.length >= 2) {
    try { reestilar3D(); } catch (e) {}
  }
  const live = $("live3d");
  if (live && !live.classList.contains("hidden") && typeof r3Reestilar === "function") {
    try { r3Reestilar(); } catch (e) {}
  }
}
