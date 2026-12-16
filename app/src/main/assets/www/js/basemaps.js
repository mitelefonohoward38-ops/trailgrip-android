/* TrailGrip · selector de base: Mapa / Satélite / Relieve (compartido por
   el mapa en vivo, el explorador de ruta y las vistas 3D) */

const BASEMAPA_LS = "trailgrip_basemap";
const BASEMODOS = ["mapa", "satelite", "relieve"];

/* Zoom nativo máximo de las teselas de relieve offline (igual que el DEM). */
const RELIEF_MAXZOOM = { avila: 12, merida: 11, pittier: 11, margarita: 11, roraima: 11 };

function basemapActual() {
  try {
    const modo = store.get(BASEMAPA_LS, null);
    if (modo && BASEMODOS.indexOf(modo) >= 0) return modo;
  } catch (e) {}
  return baseMemoria;
}

/* Respaldo en memoria por si `store` falla (p. ej. en las páginas de prueba). */
let baseMemoria = "mapa";

function elegirBase(modo) {
  if (BASEMODOS.indexOf(modo) < 0) return;
  baseMemoria = modo;
  try { store.set(BASEMAPA_LS, modo); } catch (e) {}
  pintarPillsBase();
  recargarBaseActiva();
}

function pintarPillsBase() {
  const modo = basemapActual();
  document.querySelectorAll("button[data-base]").forEach((b) => {
    const activo = b.getAttribute("data-base") === modo;
    b.classList.toggle("bg-lime", activo);
    b.classList.toggle("text-forest-base", activo);
    b.classList.toggle("text-gray-300", !activo);
  });
}

/* ---------- Capas Leaflet (2D) ---------- */

function capaSatelite() {
  const capa = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 19,
      attribution: "Imágenes &copy; Esri, Maxar, Earthstar Geographics"
    }
  );
  capa.on("tileerror", () => {
    if (typeof mapTileErrors === "number") mapTileErrors += 1;
    if (typeof mapTileErrors === "number" && mapTileErrors > 5) {
      showToast("Sin conexión: el satélite necesita internet. El trazo se sigue dibujando.");
    }
  });
  return capa;
}

function reliefUrl(id) {
  if (typeof window !== "undefined" && window.MOCK_RELIEF_BASE) {
    return window.MOCK_RELIEF_BASE + id;
  }
  return location.origin + "/assets/relief/" + id;
}

function capaRelieve(zona) {
  return L.tileLayer(reliefUrl(zona.id) + "/{z}/{x}/{y}.jpg", {
    tileSize: 256,
    minzoom: 10,
    maxNativeZoom: RELIEF_MAXZOOM[zona.id] || 11,
    maxZoom: 17,
    attribution: "Relieve offline &copy; TrailGrip · OpenStreetMap"
  });
}

/* Devuelve { layer, nota, modo } para el mapa 2D del explorador. */
function capaBase2D(pts) {
  const modo = basemapActual();
  const medio = pts[Math.floor(pts.length / 2)];
  let zona = zoneForCoords(medio.lat, medio.lon);
  if (!zona && typeof ultimaPosicion !== "undefined" && ultimaPosicion) {
    zona = zoneForCoords(ultimaPosicion.lat, ultimaPosicion.lon);
  }

  if (modo === "satelite") {
    return {
      layer: capaSatelite(),
      nota: "Satélite en línea (Esri). Necesita conexión; el trazo siempre se ve.",
      modo: modo
    };
  }
  if (modo === "relieve" && zona) {
    return {
      layer: capaRelieve(zona),
      nota: "Relieve offline: " + zona.name,
      modo: modo
    };
  }
  if (modo === "relieve" && !zona) {
    return {
      layer: capaTopoBase(),
      nota: "Relieve offline no cubre aquí (descarga la zona). Mapa online de respaldo.",
      modo: "mapa"
    };
  }
  if (zona && typeof protomapsL !== "undefined") {
    try {
      return {
        layer: protomapsL.leafletLayer({
          url: zoneUrl(zona.id),
          flavor: "grayscale",
          maxDataZoom: 15,
          attribution: "&copy; OpenStreetMap · Mapa offline"
        }),
        nota: "Mapa offline: " + zona.name,
        modo: "mapa"
      };
    } catch (e) {}
  }
  return { layer: capaTopoBase(), nota: "Mapa online (necesita conexión). El trazo siempre se ve.", modo: "mapa" };
}

function capaTopoBase() {
  return L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution: "&copy; OpenStreetMap · OpenTopoMap"
  });
}

/* ---------- Reaplicar la base a lo que esté abierto ---------- */

function recargarBaseActiva() {
  /* Mapa en vivo de la grabación (Leaflet) */
  if (typeof liveMap !== "undefined" && liveMap) {
    if (typeof tipoMapaActual !== "undefined") tipoMapaActual = null;
    if (typeof verificarFuenteMapa === "function") verificarFuenteMapa();
  }

  /* Explorador de ruta (Leaflet) */
  if (typeof rmMap !== "undefined" && rmMap && rmPts.length) {
    if (rmTiles) {
      try { rmMap.removeLayer(rmTiles); } catch (e) {}
      rmTiles = null;
    }
    const base = capaBase2D(rmPts);
    rmTiles = base.layer;
    rmTiles.addTo(rmMap);
    if (rmTiles.bringToBack) rmTiles.bringToBack();
    const nota = $("rm-nota");
    if (nota) nota.textContent = base.nota;
  }

  /* Vista 3D del explorador (también mientras está cargando) */
  if (typeof reestilar3D === "function") {
    const caja3d = $("map3d-fs");
    if (caja3d && !caja3d.classList.contains("hidden")) reestilar3D();
  }

  /* 3D en vivo durante la grabación (también mientras está cargando) */
  const live3d = $("live3d");
  if (live3d && !live3d.classList.contains("hidden") && typeof r3Reestilar === "function") {
    r3Reestilar();
  }
}
