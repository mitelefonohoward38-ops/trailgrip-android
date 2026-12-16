/* TrailGrip · mapas offline por zona (PMTiles de OpenStreetMap) */

/* Las zonas incluidas en el APK viven en assets/maps y se sirven desde
   https://appassets.androidplatform.net/zones/. Las que se descargan a futuro
   (Firebase Hosting) caen en el almacenamiento privado de la app. */
const OFFLINE_ZONES = [
  {
    id: "avila",
    name: "El Ávila y Caracas",
    detail: "De Caracas a Galipán, Sabas Nieves y Los Venados",
    sizeMB: 8.7,
    bbox: [-66.98, 10.37, -66.6, 10.63]
  },
  {
    id: "merida",
    name: "Mérida · Mucubají, El Águila y La Culata",
    detail: "Páramos, lagunas y el páramo de La Culata",
    sizeMB: 6.7,
    bbox: [-71.4, 8.4, -70.3, 9.15]
  },
  {
    id: "pittier",
    name: "Henri Pittier y Choroní",
    detail: "Rancho Grande, Choroní y la costa hasta Chuao",
    sizeMB: 2.5,
    bbox: [-67.9, 10.3, -67.3, 10.68]
  },
  {
    id: "margarita",
    name: "Margarita · Cerro El Copey",
    detail: "Cerro El Copey y la isla oriental",
    sizeMB: 3.3,
    bbox: [-64.2, 10.85, -63.7, 11.2]
  },
  {
    id: "roraima",
    name: "Roraima · Paraitepuy",
    detail: "De Paraitepuy al Monte Roraima",
    sizeMB: 2.1,
    bbox: [-60.95, 4.95, -60.35, 5.4]
  }
];

const LS_KEYS_ZONES = "trailgrip_zones";
let zonesState = store.get(LS_KEYS_ZONES, {});
let zoneProgress = {};

/* ---------- Relieve 3D offline (teselas DEM Terrarium de AWS, gratis) ----------
   Las teselas se descargan al almacenamiento privado de la app y se sirven por
   el servidor local (ServidorZonas). La lista de teselas por zona es la misma
   que usaba tools/make-dem.py: bbox + zooms + 1 tesela de margen. */
const DEM_MB = { avila: 4.3, merida: 6.5, pittier: 3.0, margarita: 1.7, roraima: 2.7 };
const DEM_ZOOMS = { avila: [10, 11, 12] }; // el resto: zooms 10 y 11
let demProgress = {};
let demInstaladasCache = null;

function demSincronizar() {
  if (typeof ANDROID !== "undefined" && ANDROID && ANDROID.listDemZones) {
    try {
      const lista = JSON.parse(ANDROID.listDemZones());
      demInstaladasCache = Array.isArray(lista) ? lista : [];
    } catch (e) {
      demInstaladasCache = [];
    }
  } else {
    /* Navegador (arnés de pruebas): lista simulada. */
    demInstaladasCache = Array.isArray(window.MOCK_DEM_INSTALADAS) ? window.MOCK_DEM_INSTALADAS.slice() : [];
  }
  return demInstaladasCache;
}

function demZonaInstalada(id) {
  if (demInstaladasCache == null) demSincronizar();
  return demInstaladasCache.indexOf(id) >= 0;
}

function demProgressDe(id) {
  return demProgress[id] != null ? demProgress[id] : null;
}

function demTamanoMB(id) {
  return DEM_MB[id] || null;
}

function demDeg2num(lat, lon, z) {
  const n = Math.pow(2, z);
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [x, y];
}

function demTeselasDe(zona) {
  const b = zona.bbox;
  const zooms = DEM_ZOOMS[zona.id] || [10, 11];
  const salida = [];
  for (const z of zooms) {
    let p0 = demDeg2num(b[3], b[0], z);
    let p1 = demDeg2num(b[1], b[2], z);
    let x0 = p0[0] - 1, y0 = p0[1] - 1, x1 = p1[0] + 1, y1 = p1[1] + 1;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) salida.push(z + "/" + x + "/" + y + ".png");
    }
  }
  return salida;
}

/* En el APK las zonas vienen incluidas, así que ya están "instaladas". */
function zonesIncluidas() {
  if (!ANDROID) return OFFLINE_ZONES.map((z) => z.id); // mock de navegador
  return ANDROID.listBundledZones ? JSON.parse(ANDROID.listBundledZones()) : [];
}

function zoneUrl(id) {
  /* El mock de navegador define una base alternativa para las pruebas. */
  if (typeof window !== "undefined" && window.MOCK_ZONE_BASE) {
    return window.MOCK_ZONE_BASE + id + ".pmtiles";
  }
  if (ANDROID && ANDROID.zoneBaseUrl) {
    return ANDROID.zoneBaseUrl() + "/" + id + ".pmtiles";
  }
  if (ANDROID) return "https://appassets.androidplatform.net/zones/" + id + ".pmtiles";
  return "http://127.0.0.1:8782/zones/" + id + ".pmtiles"; // solo pruebas
}

function zoneInstalled(id) {
  return zonesIncluidas().indexOf(id) >= 0 || !!zonesState[id];
}

function zoneSaveState() {
  store.set(LS_KEYS_ZONES, zonesState);
}

/* ¿Qué zona cubre estas coordenadas? Devuelve la zona solo si está instalada. */
function zoneForCoords(lat, lon) {
  for (const z of OFFLINE_ZONES) {
    if (!zoneInstalled(z.id)) continue;
    if (lon >= z.bbox[0] && lat >= z.bbox[1] && lon <= z.bbox[2] && lat <= z.bbox[3]) {
      return z;
    }
  }
  return null;
}

function renderZones() {
  const cont = $("zones-list");
  if (!cont) return;
  const incluidas = zonesIncluidas();
  cont.innerHTML = OFFLINE_ZONES.map((z) => {
    const instalada = zoneInstalled(z.id);
    const incluida = incluidas.indexOf(z.id) >= 0;
    const prog = zoneProgress[z.id];
    let boton;
    if (prog != null) {
      boton = `<div class="h-2 bg-forest-base rounded-full overflow-hidden border border-forest-border"><div class="h-full bg-lime transition-all" style="width:${prog}%"></div></div><p class="text-[9px] text-gray-500 text-right">Descargando ${prog}%</p>`;
    } else if (instalada) {
      const incluida = incluidas.indexOf(z.id) >= 0;
      const liberar = !incluida
        ? `<button onclick="deleteZone('${z.id}')" class="text-[10px] font-bold text-gray-500 hover:text-danger">Liberar</button>`
        : "";
      boton = `<div class="flex items-center justify-between gap-2"><span class="text-[10px] font-bold text-lime flex items-center gap-1"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> ${incluida ? "Incluida en la app" : "Descargada"}</span>${liberar}</div>`;
    } else {
      boton = `<button onclick="downloadZone('${z.id}')" class="w-full bg-forest-base hover:bg-forest-soft border border-forest-border text-gray-300 font-bold py-2 rounded-xl text-[11px] transition flex items-center justify-center gap-1.5"><i data-lucide="download" class="w-3.5 h-3.5"></i> Descargar · ${z.sizeMB} MB</button>`;
    }
    return `<div class="bg-forest-base border border-forest-border rounded-xl p-3 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-extrabold leading-snug">${z.name}</p>
        <span class="text-[9px] font-black uppercase text-gray-500 shrink-0">${z.sizeMB} MB</span>
      </div>
      <p class="text-[10px] text-gray-500 leading-snug">${z.detail}</p>
      ${boton}
      ${filaDem(z)}
    </div>`;
  }).join("");
  callIcons();
}

/* Fila de "Relieve 3D" dentro de la tarjeta de cada zona: descarga opcional
   del DEM para ver el 3D sin datos. El mapa 2D offline ya viene incluido. */
function filaDem(z) {
  const instalado = demZonaInstalada(z.id);
  const prog = demProgressDe(z.id);
  let control;
  if (prog != null) {
    control = `<div class="flex-1 h-1.5 bg-forest-card rounded-full overflow-hidden border border-forest-border"><div class="h-full bg-lime transition-all" style="width:${prog}%"></div></div><span class="text-[9px] text-gray-500 num shrink-0">${prog}%</span>`;
  } else if (instalado) {
    control = `<span class="text-[10px] font-bold text-lime flex items-center gap-1 shrink-0"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i>Listo</span><button onclick="deleteDem('${z.id}')" class="text-[10px] font-bold text-gray-500 hover:text-danger shrink-0 ml-1">Liberar</button>`;
  } else {
    control = `<button onclick="downloadDem('${z.id}')" class="text-[10px] font-bold text-lime hover:text-lime-dark shrink-0 flex items-center gap-1"><i data-lucide="download" class="w-3.5 h-3.5"></i>Descargar · ${String(DEM_MB[z.id] || "").replace(".", ",")} MB</button>`;
  }
  return `<div class="flex items-center justify-between gap-2 pt-2 border-t border-forest-border/70">
    <span class="text-[10px] text-gray-400 flex items-center gap-1 shrink-0"><i data-lucide="mountain" class="w-3.5 h-3.5"></i>Relieve 3D</span>
    <div class="flex items-center gap-1.5 flex-1 justify-end min-w-0">${control}</div>
  </div>`;
}

function downloadZone(id) {
  const zona = OFFLINE_ZONES.find((z) => z.id === id);
  if (!zona || zoneInstalled(id)) return;
  if (zoneProgress[id] != null) return;
  if (!ANDROID) {
    /* Simulación en navegador: la "descarga" ya está disponible en el servidor de pruebas. */
    zonesState[id] = { sizeBytes: Math.round(zona.sizeMB * 1024 * 1024), downloadedAt: Date.now() };
    zoneSaveState();
    renderZones();
    showToast("Mapa offline listo (simulado).");
    return;
  }
  zoneProgress[id] = 0;
  renderZones();
  try {
    ANDROID.downloadMapZone(id, "https://trailgrip-cfe90.web.app/maps/" + id + ".pmtiles");
  } catch (e) {
    delete zoneProgress[id];
    renderZones();
    showToast("No se pudo iniciar la descarga.");
  }
}

function onZoneProgress(json) {
  let p = {};
  try { p = JSON.parse(json || "{}"); } catch (e) { return; }
  if (!p.id) return;
  zoneProgress[p.id] = Number(p.pct) || 0;
  renderZones();
}

function onZoneReady(json) {
  let p = {};
  try { p = JSON.parse(json || "{}"); } catch (e) { return; }
  if (!p.id) return;
  delete zoneProgress[p.id];
  if (p.ok) {
    zonesState[p.id] = { sizeBytes: Number(p.sizeBytes) || 0, downloadedAt: Date.now() };
    zoneSaveState();
    showToast("Mapa offline descargado.");
  } else {
    showToast(p.mensaje || "No se pudo descargar el mapa.");
  }
  renderZones();
}

function deleteZone(id) {
  if (!zoneInstalled(id)) return;
  delete zonesState[id];
  zoneSaveState();
  if (ANDROID && ANDROID.deleteMapZone) {
    try {
      ANDROID.deleteMapZone(id);
    } catch (e) {}
  }
  renderZones();
  showToast("Mapa liberado. Puedes descargarlo de nuevo cuando quieras.");
}

/* ---------- Descarga del relieve 3D por zona (mapa completo sin datos) ---------- */

function downloadDem(id) {
  const zona = OFFLINE_ZONES.find((z) => z.id === id);
  if (!zona || demZonaInstalada(id) || demProgress[id] != null) return;
  const teselas = demTeselasDe(zona);
  demProgress[id] = 0;
  renderZones();
  avisarDem3D();

  if (typeof ANDROID === "undefined" || !ANDROID || !ANDROID.downloadDem) {
    /* Simulación en navegador (arnés de pruebas). */
    const pasos = [20, 55, 85, 100];
    let i = 0;
    const tick = () => {
      if (!Array.isArray(window.MOCK_DEM_INSTALADAS)) window.MOCK_DEM_INSTALADAS = [];
      if (i < pasos.length) {
        demProgress[id] = pasos[i++];
        renderZones();
        avisarDem3D();
        setTimeout(tick, 220);
        return;
      }
      delete demProgress[id];
      if (window.MOCK_DEM_INSTALADAS.indexOf(id) < 0) window.MOCK_DEM_INSTALADAS.push(id);
      demSincronizar();
      renderZones();
      demAvisarCambio3D();
      showToast("Relieve 3D listo sin datos (simulado).");
    };
    setTimeout(tick, 220);
    return;
  }

  try {
    ANDROID.downloadDem(id, JSON.stringify(teselas));
  } catch (e) {
    delete demProgress[id];
    renderZones();
    avisarDem3D();
    showToast("No se pudo iniciar la descarga del relieve.");
  }
}

function avisarDem3D() {
  if (typeof onDemProgress3D === "function") {
    try { onDemProgress3D(); } catch (e) {}
  }
}

function demAvisarCambio3D() {
  if (typeof onDemCambio3D === "function") {
    try { onDemCambio3D(); } catch (e) {}
  }
}

/* Llamados desde Android (MainActivity) al avanzar y al terminar la descarga. */
function onDemProgress(json) {
  let p = {};
  try { p = JSON.parse(json || "{}"); } catch (e) { return; }
  if (!p.id) return;
  const pct = Math.max(0, Math.min(99, Number(p.pct) || 0));
  demProgress[p.id] = pct;
  renderZones();
  avisarDem3D();
}

function onDemReady(json) {
  let p = {};
  try { p = JSON.parse(json || "{}"); } catch (e) { return; }
  if (!p.id) return;
  delete demProgress[p.id];
  if (p.ok) {
    demSincronizar();
    showToast("Relieve 3D descargado: el 3D ya funciona sin datos.");
  } else {
    showToast(p.mensaje || "No se pudo descargar el relieve.");
  }
  renderZones();
  demAvisarCambio3D();
}

function deleteDem(id) {
  if (!demZonaInstalada(id)) return;
  if (typeof ANDROID !== "undefined" && ANDROID && ANDROID.deleteDem) {
    try { ANDROID.deleteDem(id); } catch (e) {}
  } else if (Array.isArray(window.MOCK_DEM_INSTALADAS)) {
    window.MOCK_DEM_INSTALADAS = window.MOCK_DEM_INSTALADAS.filter((z) => z !== id);
  }
  demSincronizar();
  renderZones();
  demAvisarCambio3D();
  showToast("Relieve 3D liberado. El mapa 2D offline sigue en el teléfono.");
}
