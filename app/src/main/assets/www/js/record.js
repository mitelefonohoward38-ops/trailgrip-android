/* TrailGrip · grabación GPS, mapa en vivo y dibujo de recorridos */

const rec = {
  status: "idle",
  routeId: null,
  startedAt: 0,
  pausedAt: 0,
  pausedTotal: 0,
  points: [],
  distance: 0,
  gain: 0,
  altSmooth: null,
  maxAlt: null,
  minAlt: null,
  profile: [],
  accuracy: null,
  watchId: null,
  timerId: null
};

let pendingHike = null;
let liveMap = null;
let liveMapTiles = null;
let liveMapLine = null;
let liveMapMarker = null;
let mapTileErrors = 0;
let wakeLock = null;
let lastProfilePoint = 0;

/* Grabación nativa (Android). En navegador se usa la geolocalización web. */
let nativeTrack = false;
let pendingStart = { active: false, routeId: null };

function fillRouteSelect() {
  const select = $("record-route-select");
  if (!select) return;
  const current = select.value;
  select.innerHTML =
    '<option value="">Salida libre (sin ruta)</option>' +
    allRoutes().map((r) => `<option value="${r.id}">${escapeHtml(r.name)} · ${fmtDist(r.distance)}</option>`).join("");
  if (current) select.value = current;
}

function startRoute(id) {
  if (rec.status === "recording" || rec.status === "paused") {
    showToast("Ya hay una salida en curso.");
    closeRoute();
    switchTab("record");
    return;
  }
  closeRoute();
  switchTab("record");
  const select = $("record-route-select");
  if (select) select.value = id;
  startRecording(id);
}

function elapsedMs() {
  if (!rec.startedAt) return 0;
  const end = rec.pausedAt || Date.now();
  return Math.max(0, end - rec.startedAt - rec.pausedTotal);
}

function haversine(a, b) {
  const R = 6371000;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function startRecording(routeId) {
  const select = $("record-route-select");
  const wanted = routeId || (select ? select.value : "") || "";

  if (ANDROID && !ANDROID.hasLocationPermission()) {
    pendingStart = { active: true, routeId: wanted };
    ANDROID.requestLocationPermission();
    showToast("Permite la ubicación para grabar la salida.");
    return;
  }
  pendingStart = { active: false, routeId: null };

  if (!ANDROID && !navigator.geolocation) {
    showToast("Este teléfono no tiene GPS disponible.");
    return;
  }

  rec.status = "recording";
  rec.routeId = wanted || null;
  rec.startedAt = Date.now();
  rec.pausedAt = 0;
  rec.pausedTotal = 0;
  rec.points = [];
  rec.distance = 0;
  rec.gain = 0;
  rec.altSmooth = null;
  rec.maxAlt = null;
  rec.minAlt = null;
  rec.profile = [];
  rec.accuracy = null;
  rec.watchId = null;
  rec.timerId = null;
  pendingHike = null;
  lastProfilePoint = 0;

  destroyLiveMap();
  syncRecordUI();
  updateLiveUI();
  ensureLiveMap();
  const inicio = ultimaPosicion || { lat: 10.5061, lon: -66.8336 };
  centerMap(inicio, ultimaPosicion ? 15 : 14);
  startTimer();

  if (ANDROID) {
    nativeTrack = true;
    let respuesta = {};
    try {
      respuesta = JSON.parse(ANDROID.startTrack(wanted || "") || "{}");
    } catch (e) {}
    if (!respuesta.ok) {
      nativeTrack = false;
      rec.status = "idle";
      stopTimer();
      syncRecordUI();
      showToast(respuesta.error || "No se pudo iniciar el GPS.");
      return;
    }
    try {
      applyNativeState(JSON.parse(ANDROID.getTrackState()));
    } catch (e) {}
    if (ANDROID.setRecordingScreen) ANDROID.setRecordingScreen(true);
  } else {
    bindWatch();
    requestWakeLock();
  }

  showToast(rec.routeId ? "Grabando: " + getRoute(rec.routeId).name : "Salida libre iniciada.");
}

function bindWatch() {
  if (rec.watchId !== null) return;
  rec.watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, {
    enableHighAccuracy: true,
    maximumAge: 2000,
    timeout: 20000
  });
}

function onPositionError(err) {
  const message =
    err.code === 1
      ? "Permiso de ubicación denegado. Actívalo en los ajustes del teléfono."
      : err.code === 2
        ? "Sin señal GPS. Busca cielo abierto e inténtalo de nuevo."
        : "El GPS está tardando en responder. Sigue caminando.";
  if (rec.status === "recording") showToast(message);
}

function onPosition(pos) {
  if (rec.status !== "recording") return;
  const c = pos.coords;
  const point = {
    lat: c.latitude,
    lon: c.longitude,
    alt: isFinite(c.altitude) ? c.altitude : null,
    acc: isFinite(c.accuracy) ? c.accuracy : 999,
    t: Date.now()
  };
  rec.accuracy = point.acc;

  const last = rec.points[rec.points.length - 1];
  if (!last) {
    rec.points.push(point);
    rec.maxAlt = point.alt;
    rec.minAlt = point.alt;
    rec.altSmooth = point.alt;
    rec.profile.push(point.alt);
    recordarPosicion(point);
    centerMap(point, 15);
    updateLiveUI(true);
    return;
  }

  const d = haversine(last, point);
  if (d >= 2 && d <= 120) {
    rec.distance += d;
    rec.points.push(point);

    if (point.alt != null) {
      if (rec.altSmooth == null) {
        rec.altSmooth = point.alt;
      } else {
        const delta = point.alt - rec.altSmooth;
        if (delta > 1.5) rec.gain += delta;
        rec.altSmooth = rec.altSmooth * 0.75 + point.alt * 0.25;
      }
      rec.maxAlt = rec.maxAlt == null ? point.alt : Math.max(rec.maxAlt, point.alt);
      rec.minAlt = rec.minAlt == null ? point.alt : Math.min(rec.minAlt, point.alt);
      if (rec.points.length - lastProfilePoint >= 3) {
        lastProfilePoint = rec.points.length;
        rec.profile.push(rec.altSmooth);
        if (rec.profile.length > 160) rec.profile = rec.profile.slice(-160);
        renderLiveProfile();
      }
    }

    updateMap(point);
    updateLiveUI(true);
  } else {
    updateLiveUI();
  }
}

function parseJsonSafe(text) {
  try {
    return JSON.parse(text || "{}");
  } catch (e) {
    return {};
  }
}

/* ---------- Puente con la grabación nativa ---------- */
function applyNativeState(st) {
  if (!st || !st.status || st.status === "idle") return;
  nativeTrack = true;
  rec.startedAt = Number(st.startedAt) || rec.startedAt;
  rec.pausedAt = Number(st.pausedAt) || 0;
  rec.pausedTotal = Number(st.pausedTotal) || 0;
  rec.distance = Number(st.distance) || 0;
  rec.gain = Number(st.gain) || 0;
  rec.maxAlt = st.maxAlt == null ? null : Number(st.maxAlt);
  rec.minAlt = st.minAlt == null ? null : Number(st.minAlt);
  rec.accuracy = st.accuracy == null ? null : Number(st.accuracy);
  rec.routeId = st.routeId || rec.routeId || null;
  rec.altSmooth = st.smoothAlt == null ? rec.altSmooth : Number(st.smoothAlt);
  rec.status =
    st.status === "finished"
      ? "finished"
      : st.status === "paused"
        ? "paused"
        : "recording";
}

function rebuildProfileFromPoints() {
  const alts = rec.points.map((p) => p.alt).filter((v) => v != null && isFinite(v));
  rec.profile = [];
  if (!alts.length) return;
  const step = Math.max(1, Math.floor(alts.length / 120));
  for (let i = 0; i < alts.length; i += step) rec.profile.push(alts[i]);
  if (rec.profile[rec.profile.length - 1] !== alts[alts.length - 1]) {
    rec.profile.push(alts[alts.length - 1]);
  }
}

function rebuildLiveMap() {
  destroyLiveMap();
  ensureLiveMap();
  if (!liveMap) return;
  if (!rec.points.length) return;
  if (liveMapLine) liveMapLine.setLatLngs(rec.points.map((p) => [p.lat, p.lon]));
  centerMap(rec.points[rec.points.length - 1], 15);
  if (liveMapLine) {
    try {
      liveMap.fitBounds(liveMapLine.getBounds(), { padding: [24, 24], maxZoom: 16 });
    } catch (e) {}
  }
  if (rec.profile.length >= 2) renderLiveProfile();
}

function applyNativeFull(data) {
  if (!data) return;
  nativeTrack = true;
  rec.points = (data.points || []).map((p) => ({
    lat: Number(p.lat),
    lon: Number(p.lon),
    alt: p.alt == null ? null : Number(p.alt),
    acc: p.acc == null ? 999 : Number(p.acc),
    t: Number(p.t) || Date.now()
  }));
  applyNativeState(data);
  rebuildProfileFromPoints();
  /* Actualizar el recorrido sin destruir el mapa: recrearlo aborta el render
     de los tiles del mapa offline en plena grabación. */
  if (liveMap && rec.points.length) {
    const ultimo = rec.points[rec.points.length - 1];
    recordarPosicion(ultimo);
    /* Revalidar la capa: al empezar a grabar sin puntos el mapa nace online y
       debe pasar a la zona offline en cuanto llega la primera posición. */
    verificarFuenteMapa();
    if (liveMapLine) liveMapLine.setLatLngs(rec.points.map((p) => [p.lat, p.lon]));
    if (liveMapMarker) {
      if (!liveMap.hasLayer(liveMapMarker)) liveMapMarker.addTo(liveMap);
      liveMapMarker.setLatLng([ultimo.lat, ultimo.lon]);
    }
    if (!liveMapCentrado) {
      liveMap.setView([ultimo.lat, ultimo.lon], Math.max(liveMap.getZoom(), 15), { animate: false });
      liveMapCentrado = true;
    } else if (!seguirPunto(ultimo)) {
      liveMap.panTo([ultimo.lat, ultimo.lon], { animate: false });
    }
    if (rec.profile.length >= 2) renderLiveProfile();
  } else {
    rebuildLiveMap();
  }
}

function pushProfileAlt(alt) {
  if (alt == null || !isFinite(alt)) return;
  rec.profile.push(Number(alt));
  if (rec.profile.length > 160) rec.profile = rec.profile.slice(-160);
  if (rec.profile.length >= 2) renderLiveProfile();
}

function buildPendingFromRec() {
  const route = rec.routeId ? getRoute(rec.routeId) : null;
  pendingHike = {
    id: Date.now(),
    date: rec.startedAt || Date.now(),
    routeId: rec.routeId,
    name: route ? route.name : "Salida libre",
    distance: rec.distance / 1000,
    gain: rec.gain,
    durationMs: elapsedMs(),
    points: rec.points.slice(),
    maxAlt: rec.maxAlt,
    minAlt: rec.minAlt
  };
  rec.status = "finished";
  renderFinished();
}

function onTrackUpdate(json) {
  const st = typeof json === "string" ? parseJsonSafe(json) : json;
  if (!st || !st.status || st.status === "idle") return;
  if (rec.status === "finished" && pendingHike) return;

  const count = Number(st.count) || 0;
  const mismaSesion = rec.startedAt === Number(st.startedAt);
  applyNativeState(st);

  if (!mismaSesion || count !== rec.points.length) {
    if (ANDROID && count !== rec.points.length) {
      try {
        applyNativeFull(parseJsonSafe(ANDROID.getTrackPoints()));
      } catch (e) {
        applyNativeState(st);
      }
    }
  } else if (st.last) {
    const last = rec.points[rec.points.length - 1];
    if (!last || Number(last.t) !== Number(st.last.t)) {
      const point = {
        lat: Number(st.last.lat),
        lon: Number(st.last.lon),
        alt: st.last.alt == null ? null : Number(st.last.alt),
        acc: st.last.acc == null ? 999 : Number(st.last.acc),
        t: Number(st.last.t) || Date.now()
      };
      rec.points.push(point);
      pushProfileAlt(st.smoothAlt);
      updateMap(point);
    }
  }

  if (rec.status === "finished") {
    if (!pendingHike) buildPendingFromRec();
  } else if (rec.status === "paused") {
    stopTimer();
  } else {
    startTimer();
  }
  syncRecordUI();
  updateLiveUI(true);
}

function onTrackState(json) {
  const st = typeof json === "string" ? parseJsonSafe(json) : json;
  if (!st || !st.status) return;

  if (st.status === "idle") {
    if (nativeTrack && rec.status !== "finished") {
      nativeTrack = false;
      resetRecording();
    }
    return;
  }

  if (pendingHike) return;

  try {
    if (
      Number(st.count) !== rec.points.length ||
      rec.startedAt !== Number(st.startedAt)
    ) {
      applyNativeFull(parseJsonSafe(ANDROID.getTrackPoints()));
    } else {
      applyNativeState(st);
    }
  } catch (e) {
    applyNativeState(st);
  }

  if (rec.status === "finished") {
    buildPendingFromRec();
  }
  syncRecordUI();
  updateLiveUI(true);

  if (rec.status === "recording" || rec.status === "paused") {
    ensureLiveMap();
    setTimeout(() => {
      if (liveMap) liveMap.invalidateSize();
      updateLiveUI(true);
    }, 200);
    if (rec.status === "paused") stopTimer();
    else startTimer();
  }
}

function onLocationPermission(concedido) {
  const ok = concedido === true || concedido === "true";
  if (!ok) {
    pendingStart = { active: false, routeId: null };
    showToast("Sin permiso de ubicación no se puede grabar la salida.");
    return;
  }
  if (pendingStart.active) {
    const routeId = pendingStart.routeId;
    pendingStart = { active: false, routeId: null };
    startRecording(routeId);
  }
}

function onNotificationOpen() {
  switchTab("record");
}

function startTimer() {
  if (rec.timerId) clearInterval(rec.timerId);
  rec.timerId = setInterval(updateLiveUI, 1000);
}

function stopTimer() {
  if (rec.timerId) clearInterval(rec.timerId);
  rec.timerId = null;
}

function togglePause() {
  if (ANDROID && nativeTrack) {
    let st = {};
    try {
      st = parseJsonSafe(
        rec.status === "recording" ? ANDROID.pauseTrack() : ANDROID.resumeTrack()
      );
    } catch (e) {}
    applyNativeState(st);
    if (rec.status === "paused") stopTimer();
    else startTimer();
    syncRecordUI();
    updateLiveUI(true);
    showToast(rec.status === "paused" ? "Salida en pausa." : "Grabación reanudada.");
    return;
  }

  if (rec.status === "recording") {
    rec.status = "paused";
    rec.pausedAt = Date.now();
    if (rec.watchId !== null) {
      navigator.geolocation.clearWatch(rec.watchId);
      rec.watchId = null;
    }
    stopTimer();
    showToast("Salida en pausa.");
  } else if (rec.status === "paused") {
    rec.pausedTotal += Date.now() - rec.pausedAt;
    rec.pausedAt = 0;
    rec.status = "recording";
    bindWatch();
    startTimer();
    showToast("Grabación reanudada.");
  }
  syncRecordUI();
  updateLiveUI(true);
}

async function finishRecording() {
  if (rec.status !== "recording" && rec.status !== "paused") return;
  if (rec.distance < 5 || rec.points.length < 2) {
    const ok = await confirmAction("¿Descartar la salida?", "Todavía no se registró movimiento suficiente para guardarla.", "Descartar");
    if (ok) resetRecording();
    return;
  }
  const ok = await confirmAction(
    "¿Finalizar la salida?",
    `Llevas ${fmtDist(rec.distance / 1000)} y ${fmtElev(rec.gain)} de desnivel. Se guardará en tu diario.`,
    "Finalizar"
  );
  if (!ok) return;

  if (ANDROID && nativeTrack) {
    let full = null;
    try {
      full = parseJsonSafe(ANDROID.stopTrack());
    } catch (e) {}
    if (full && full.points) applyNativeFull(full);
    stopRecordingHardware();
    buildPendingFromRec();
    syncRecordUI();
    showToast("Salida finalizada. Revisa los datos.");
    return;
  }

  const durationMs = elapsedMs();
  const route = rec.routeId ? getRoute(rec.routeId) : null;
  pendingHike = {
    id: Date.now(),
    date: Date.now(),
    routeId: rec.routeId,
    name: route ? route.name : "Salida libre",
    distance: rec.distance / 1000,
    gain: rec.gain,
    durationMs,
    points: rec.points.slice(),
    maxAlt: rec.maxAlt,
    minAlt: rec.minAlt
  };

  stopRecordingHardware();
  rec.status = "finished";
  renderFinished();
  syncRecordUI();
}

function stopRecordingHardware() {
  if (!ANDROID || !nativeTrack) {
    if (rec.watchId !== null) {
      navigator.geolocation.clearWatch(rec.watchId);
      rec.watchId = null;
    }
    releaseWakeLock();
  }
  if (ANDROID && ANDROID.setRecordingScreen) ANDROID.setRecordingScreen(false);
  stopTimer();
}

function renderFinished() {
  if (!pendingHike) return;
  const pace = pendingHike.distance > 0 ? pendingHike.durationMs / 1000 / pendingHike.distance : 0;
  $("fin-route").textContent = pendingHike.name;
  $("fin-dist").textContent = fmtDist(pendingHike.distance);
  $("fin-gain").textContent = fmtElev(pendingHike.gain);
  $("fin-time").textContent = fmtClock(pendingHike.durationMs);
  $("fin-pace").textContent = fmtPace(pace);
  $("fin-name").value = pendingHike.name === "Salida libre" ? "" : pendingHike.name;
  $("fin-name").placeholder = pendingHike.routeId ? "Nombre de la salida" : `Salida del ${fmtDate(pendingHike.date, true)}`;
}

function saveFinished() {
  if (!pendingHike) return;
  const typed = ($("fin-name").value || "").trim();
  pendingHike.name = typed || (pendingHike.routeId ? getRoute(pendingHike.routeId).name : `Salida del ${fmtDate(pendingHike.date, true)}`);
  hikes.push(pendingHike);
  saveHikes();
  pendingHike = null;
  resetRecording();
  renderAll();
  switchTab("diary");
  showToast("Salida guardada en tu diario.");
}

function discardFinished() {
  pendingHike = null;
  resetRecording();
  switchTab("home");
  showToast("Salida descartada.");
}

/* ---------- Guardar la salida como ruta propia ---------- */
function muestrear(lista, n) {
  if (lista.length <= n) return lista.slice();
  const paso = lista.length / n;
  const out = [];
  for (let i = 0; i < n; i++) out.push(lista[Math.min(lista.length - 1, Math.floor(i * paso))]);
  out[out.length - 1] = lista[lista.length - 1];
  return out;
}

function muestrearPuntos(lista, n) {
  const limpios = (lista || []).filter((p) => isFinite(p.lat) && isFinite(p.lon));
  if (limpios.length <= n) return limpios;
  const paso = limpios.length / n;
  const out = [];
  for (let i = 0; i < n; i++) out.push(limpios[Math.min(limpios.length - 1, Math.floor(i * paso))]);
  out[out.length - 1] = limpios[limpios.length - 1];
  return out;
}

function saveFinishedAsRoute() {
  if (!pendingHike) return;
  const typed = ($("fin-name").value || "").trim();
  const nombre =
    typed ||
    (pendingHike.routeId ? getRoute(pendingHike.routeId).name : `Salida del ${fmtDate(pendingHike.date, true)}`);

  const km = pendingHike.distance || 0;
  const gain = pendingHike.gain || 0;
  const dificultad = km < 6 && gain < 350 ? "Fácil" : gain < 800 ? "Moderada" : "Exigente";

  const alts = (pendingHike.points || [])
    .map((p) => p.alt)
    .filter((v) => v != null && isFinite(v));
  const elevation = alts.length >= 3 ? muestrear(alts, 12) : [pendingHike.minAlt || 0, pendingHike.maxAlt || alts[alts.length - 1] || 0];

  const ruta = {
    id: "u" + Date.now(),
    codigo: null, // se genera al compartir
    name: nombre,
    place: "Ruta propia",
    area: "Grabada con TrailGrip",
    type: "Ida y vuelta",
    difficulty: dificultad,
    distance: Math.round(km * 100) / 100,
    gain: Math.round(gain),
    duration: Math.max(1, Math.round((pendingHike.durationMs || 0) / 60000)),
    season: "Todo el año",
    water: "Consulta antes de salir",
    signal: "Según la zona",
    custom: true,
    createdAt: Date.now(),
    author: profile.name || "Tú",
    desc: "Ruta grabada por ti con el GPS de TrailGrip. La distancia, el desnivel y el perfil son los reales de tu caminata: úsala para repetir este camino o compartirlo después.",
    elevation: elevation,
    pois: [],
    equipment: ["Calzado con agarre", "Agua según el calor"],
    tags: ["Propia"],
    puntos: muestrearPuntos(pendingHike.points || [], 250)
  };

  routes.push(ruta);
  saveRoutes();

  pendingHike.name = nombre;
  hikes.push(pendingHike);
  saveHikes();
  pendingHike = null;
  resetRecording();
  renderAll();
  switchTab("routes");
  showToast("Ruta añadida a tu catálogo.");
}

function resetRecording() {
  if (ANDROID && nativeTrack) {
    try {
      ANDROID.discardTrack();
    } catch (e) {}
  }
  stopRecordingHardware();
  nativeTrack = false;
  rec.status = "idle";
  rec.routeId = null;
  rec.startedAt = 0;
  rec.pausedAt = 0;
  rec.pausedTotal = 0;
  rec.points = [];
  rec.distance = 0;
  rec.gain = 0;
  rec.altSmooth = null;
  rec.maxAlt = null;
  rec.minAlt = null;
  rec.profile = [];
  rec.accuracy = null;
  detener3DEnVivo();
  destroyLiveMap();
  syncRecordUI();
}

function syncRecordUI() {
  if (typeof actualizarSelectorRutas === "function") actualizarSelectorRutas();
  const idle = $("record-idle");
  const live = $("record-live");
  const finished = $("record-finished");
  if (!idle || !live || !finished) return;

  idle.classList.toggle("hidden", rec.status !== "idle");
  live.classList.toggle("hidden", rec.status !== "recording" && rec.status !== "paused");
  finished.classList.toggle("hidden", rec.status !== "finished");

  const active = rec.status === "recording" || rec.status === "paused";
  const banner = $("rec-banner");
  const onRecordScreen = !$("screen-record").classList.contains("hidden");
  banner.classList.toggle("hidden", !active || onRecordScreen);

  const pauseBtn = $("record-pause");
  if (pauseBtn) {
    pauseBtn.innerHTML =
      rec.status === "paused"
        ? '<i data-lucide="play" class="w-4 h-4"></i> Reanudar'
        : '<i data-lucide="pause" class="w-4 h-4"></i> Pausar';
  }

  const status = $("live-status");
  if (status) {
    status.innerHTML =
      rec.status === "paused"
        ? '<span class="w-1.5 h-1.5 rounded-full bg-sand"></span> En pausa'
        : '<span class="w-1.5 h-1.5 rounded-full bg-lime pulse-dot"></span> Grabando';
    status.classList.toggle("text-sand", rec.status === "paused");
    status.classList.toggle("bg-sand/10", rec.status === "paused");
    status.classList.toggle("border-sand/25", rec.status === "paused");
    status.classList.toggle("text-lime", rec.status !== "paused");
    status.classList.toggle("bg-lime/10", rec.status !== "paused");
    status.classList.toggle("border-lime/25", rec.status !== "paused");
  }

  callIcons();
}

function centrarMapa() {
  if (r3Activo()) {
    seguirEn3D();
    return;
  }
  liveMapSeguir = true;
  if (!liveMap) return;
  if (!rec.points.length) {
    showToast("Esperando la primera señal GPS...");
    return;
  }
  const ultimo = rec.points[rec.points.length - 1];
  liveMap.setView([ultimo.lat, ultimo.lon], Math.max(liveMap.getZoom(), 15), { animate: true });
}

/* ---------- Mapa a pantalla completa ---------- */
/* Se mueve el mismo contenedor Leaflet: no se recrea el mapa ni se pierde
   el recorrido dibujado. */
let mapaEnPantallaCompleta = false;

function toggleMapFull() {
  const overlay = $("map-fs");
  const holder = $("map-fs-holder");
  const el = $("live-map");
  if (!overlay || !holder || !el || !liveMap) return;
  mapaEnPantallaCompleta = !mapaEnPantallaCompleta;

  if (mapaEnPantallaCompleta) {
    holder.appendChild(el);
    el.classList.remove("h-72");
    el.classList.add("h-full");
    overlay.classList.remove("hidden");
  } else {
    detener3DEnVivo();
    const shell = $("map-shell");
    shell.insertBefore(el, shell.firstChild);
    el.classList.add("h-72");
    el.classList.remove("h-full");
    overlay.classList.add("hidden");
  }
  setTimeout(() => {
    if (liveMap) liveMap.invalidateSize();
    if (liveMap && rec.points.length) {
      const ultimo = rec.points[rec.points.length - 1];
      if (!seguirPunto(ultimo)) liveMap.panTo([ultimo.lat, ultimo.lon], { animate: false });
    }
  }, 250);
  callIcons();
}

function updateLiveUI(force) {
  if (rec.status !== "recording" && rec.status !== "paused") return;
  const elapsed = elapsedMs();
  const clock = fmtClock(elapsed);
  $("live-clock").textContent = clock;
  $("rec-banner-text").textContent = clock;
  $("live-dist").textContent = fmtDist(rec.distance / 1000);
  $("live-gain").textContent = fmtElev(rec.gain);
  const pace = rec.distance > 20 ? elapsed / rec.distance : 0;
  $("live-pace").textContent = fmtPace(pace);
  $("live-alt").textContent = rec.altSmooth != null ? fmtElev(rec.altSmooth) : "--";
  $("live-acc").textContent = rec.accuracy != null ? `±${Math.round(rec.accuracy)} m` : "--";
  const fsDist = $("fs-dist");
  const fsClock = $("fs-clock");
  if (fsDist) fsDist.textContent = fmtDist(rec.distance / 1000);
  if (fsClock) fsClock.textContent = clock;

  if (force) {
    const hours = elapsed / 3600000;
    const kmh = hours > 0.002 ? rec.distance / 1000 / hours : 0;
    $("live-sub").textContent = rec.points.length
      ? `${rec.points.length} puntos · ${kmh.toFixed(1).replace(".", ",")} km/h`
      : "Esperando primera señal GPS...";
  }

  if (rec.status === "recording" && !$("rec-banner").classList.contains("hidden")) {
    $("rec-banner").classList.remove("hidden");
  }
  if (rec.profile.length >= 2) renderLiveProfile();
}

function renderLiveProfile() {
  const box = $("live-profile");
  if (!box || rec.profile.length < 2) return;
  box.innerHTML = elevationSvg(rec.profile.slice(-120), { h: 80 });
  const min = Math.min(...rec.profile);
  const max = Math.max(...rec.profile);
  const range = $("live-alt-range");
  if (range) range.textContent = `${fmtElev(min)} → ${fmtElev(max)}`;
}

/* ---------- Mapa en vivo (Leaflet) ---------- */
/* Fuente preferida: mapa offline de la zona si está instalada y cubre la
   ubicación. Si no, OpenTopoMap online. Se reevalúa en cada punto para
   cambiar solo cuando entres o salgas de una zona descargada. */
let tipoMapaActual = null;
let liveMapCentrado = false;
let liveMapSeguir = true;
let rumboReciente = null;

/* Última posición conocida: permite abrir el mapa offline correcto al empezar
   a grabar, antes de que llegue el primer fix del GPS. */
const LS_ULTIMA_POS = "trailgrip_last_pos";
let ultimaPosicion = store.get(LS_ULTIMA_POS, null);
let ultimaPosGuardada = 0;

function recordarPosicion(p) {
  if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return;
  ultimaPosicion = { lat: p.lat, lon: p.lon };
  const ahora = Date.now();
  if (ahora - ultimaPosGuardada > 20000) {
    ultimaPosGuardada = ahora;
    store.set(LS_ULTIMA_POS, ultimaPosicion);
  }
}

function mapaOfflineDisponible() {
  if (typeof protomapsL === "undefined") return null;
  /* Primero: la zona que cubre la posición actual. Si estás en Chacao con la
     ruta de Mucubají seleccionada, el mapa debe mostrar Chacao. */
  const centro = rec.points.length
    ? rec.points[rec.points.length - 1]
    : ultimaPosicion;
  if (centro) {
    const zona = zoneForCoords(centro.lat, centro.lon);
    if (zona) return { zona: zona, pmtiles: zoneUrl(zona.id) };
  }
  /* Respaldo: la zona de la ruta elegida (útil antes del primer fix GPS:
     muestra el área de la ruta; con el primer fix se cambia a tu zona). */
  const ruta = rec.routeId ? getRoute(rec.routeId) : null;
  if (ruta && ruta.zone && zoneInstalled(ruta.zone)) {
    const zr = OFFLINE_ZONES.find((z) => z.id === ruta.zone);
    if (zr) return { zona: zr, pmtiles: zoneUrl(zr.id) };
  }
  return null;
}

function capaTopo() {
  const capa = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution: '&copy; OpenStreetMap · OpenTopoMap'
  });
  capa.on("tileerror", () => {
    mapTileErrors += 1;
    if (mapTileErrors > 5 && liveMap && liveMapTiles) {
      try { liveMap.removeLayer(liveMapTiles); } catch (e) {}
      const note = $("map-offline-note");
      if (note) {
        note.innerHTML = '<i data-lucide="wifi-off" class="w-3.5 h-3.5 shrink-0"></i> <span>Sin conexión: buscando el mapa offline de tu zona…</span>';
        note.classList.remove("hidden");
        callIcons();
      }
    }
  });
  return capa;
}

function capaOffline(offline) {
  try {
    return protomapsL.leafletLayer({
      url: offline.pmtiles,
      flavor: "grayscale",
      maxDataZoom: 15,
      attribution: '&copy; OpenStreetMap · Mapa offline'
    });
  } catch (e) {
    return null;
  }
}

function pintarNota(zona, prefijo) {
  const note = $("map-offline-note");
  if (!note) return;
  if (zona) {
    note.innerHTML =
      '<i data-lucide="map" class="w-3.5 h-3.5 shrink-0"></i> <span>' +
      (prefijo || "Mapa offline: ") +
      escapeHtml(zona.name) +
      "</span>";
    note.classList.remove("hidden");
  } else if (basemapActual() === "satelite") {
    note.innerHTML =
      '<i data-lucide="satellite" class="w-3.5 h-3.5 shrink-0"></i> <span>Satélite en línea (Esri): necesita conexión.</span>';
    note.classList.remove("hidden");
  } else {
    note.classList.add("hidden");
  }
  callIcons();
}

function verificarFuenteMapa() {
  if (!liveMap) return;
  const modo = basemapActual();
  const offline = mapaOfflineDisponible();
  let nuevoTipo;
  let capa;
  let notaZona = null;
  let notaPrefijo = "Mapa offline: ";

  if (modo === "satelite") {
    nuevoTipo = "satelite";
    capa = capaSatelite();
  } else if (modo === "relieve" && offline) {
    nuevoTipo = "relieve";
    capa = capaRelieve(offline.zona);
    notaZona = offline.zona;
    notaPrefijo = "Relieve offline: ";
  } else {
    nuevoTipo = offline ? "offline" : "topo";
    capa = offline ? capaOffline(offline) : capaTopo();
    notaZona = offline ? offline.zona : null;
  }

  if (nuevoTipo === tipoMapaActual) {
    if (notaZona || modo === "satelite") pintarNota(notaZona, notaPrefijo);
    return;
  }
  if (liveMapTiles) {
    try { liveMap.removeLayer(liveMapTiles); } catch (e) {}
    liveMapTiles = null;
  }
  liveMapTiles = capa;
  capa.addTo(liveMap);
  tipoMapaActual = nuevoTipo;
  mapTileErrors = 0;
  pintarNota(notaZona, notaPrefijo);

  /* El primer render de los tiles vectoriales a veces se queda colgado en el
     teléfono hasta que algo lo empuja (un zoom, un pellizco). Aquí el empujón
     es automático: re-render forzado a los 0,7 s y 2,2 s. */
  if (nuevoTipo === "offline") {
    setTimeout(empujonRender, 250);
    setTimeout(empujonRender, 800);
    setTimeout(empujonRender, 2200);
  }
}

/* Empujón de render para la capa vectorial offline: tras el primer render y
   después de cada zoom (los tiles a veces se quedan congelados o a un zoom
   viejo hasta que se les fuerza un repintado). */
let empujonPendiente = null;

function empujonRender() {
  if (liveMapTiles && liveMapTiles.rerenderTiles) {
    try { liveMapTiles.rerenderTiles(); } catch (e) {}
  }
  if (liveMap) liveMap.invalidateSize();
}

function ensureLiveMap() {
  const el = $("live-map");
  if (!el || liveMap || typeof L === "undefined") return;
  try {
    const vista = ultimaPosicion
      ? [ultimaPosicion.lat, ultimaPosicion.lon]
      : [10.5061, -66.8336];
    liveMap = L.map(el, {
      zoomControl: false,
      attributionControl: true,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      dragging: true
    }).setView(vista, ultimaPosicion ? 15 : 14);

    liveMapCentrado = false;
    liveMapSeguir = true;
    tipoMapaActual = null;
    verificarFuenteMapa();

    /* Si el usuario arrastra el mapa, se deja de recentrar solo; el botón
       "Centrar en mi ubicación" vuelve a activar el seguimiento. */
    liveMap.on("dragstart", () => {
      liveMapSeguir = false;
    });

  /* Tras un zoom o un paneo, la capa vectorial offline puede quedar dibujada
     con una transformación vieja (la línea GPS correcta y la imagen desplazada
     hasta que se repinta). Se empuja un repintado en cuanto termina el gesto
     y un segundo pase por si el atlas de etiquetas terminó más tarde. */
  liveMap.on("moveend", () => {
    if (!liveMapTiles || !liveMapTiles.rerenderTiles) return;
    if (empujonPendiente) clearTimeout(empujonPendiente);
    empujonPendiente = setTimeout(empujonRender, 60);
    setTimeout(() => {
      if (liveMapTiles && liveMapTiles.rerenderTiles) {
        try { liveMapTiles.rerenderTiles(); } catch (e) {}
      }
    }, 650);
  });

    liveMapLine = L.polyline([], {
      color: "#C6F24E",
      weight: 5,
      opacity: 0.95,
      lineJoin: "round",
      lineCap: "round"
    }).addTo(liveMap);

    liveMapMarker = L.marker([10.5061, -66.8336], {
      interactive: false,
      icon: L.divIcon({
        className: "",
        html: '<div class="pin-ubicacion"><div class="pin-cono"></div><div class="pin-punto"></div></div>',
        iconSize: [0, 0]
      })
    });

    /* Google Maps: el primer toque en el mapa deja de recentrar solo; a los
       8 s sin tocar nada se reengancha a tu posición. */
    const cont = liveMap.getContainer();
    if (!cont.__toquePausa) {
      cont.__toquePausa = true;
      cont.addEventListener(
        "pointerdown",
        () => {
          liveMapSeguir = false;
          armarReengancheGrabando();
        },
        { passive: true }
      );
    }

    setTimeout(() => { if (liveMap) liveMap.invalidateSize(); }, 250);
  } catch (e) {
    liveMap = null;
  }
}

function centerMap(point, zoom) {
  ensureLiveMap();
  if (!liveMap) return;
  liveMapSeguir = true;
  liveMap.setView([point.lat, point.lon], zoom || 15);
  if (liveMapMarker && !liveMap.hasLayer(liveMapMarker)) liveMapMarker.addTo(liveMap);
  liveMapMarker.setLatLng([point.lat, point.lon]);
  liveMapCentrado = true;
  verificarFuenteMapa();
}

/* Modo seguir: centra solo cuando el punto se acerca al borde del mapa.
   Recentrar en cada punto reinicia el render de los tiles del mapa offline. */
let reengancheRec = null;

function armarReengancheGrabando() {
  if (reengancheRec) clearTimeout(reengancheRec);
  reengancheRec = setTimeout(() => {
    reengancheRec = null;
    if (!liveMap || liveMapSeguir) return;
    if (rec.status !== "recording" && rec.status !== "paused") return;
    liveMapSeguir = true;
    const ultimo = rec.points.length ? rec.points[rec.points.length - 1] : ultimaPosicion;
    if (ultimo) liveMap.panTo([ultimo.lat, ultimo.lon], { animate: true });
  }, 8000);
}

function seguirPunto(point) {
  if (!liveMap) return false;
  try {
    const objetivo = liveMap.latLngToContainerPoint([point.lat, point.lon]);
    const size = liveMap.getSize();
    const margenX = size.x * 0.28;
    const margenY = size.y * 0.3;
    const dentro =
      objetivo.x > margenX &&
      objetivo.x < size.x - margenX &&
      objetivo.y > margenY &&
      objetivo.y < size.y - margenY;
    return dentro;
  } catch (e) {
    return true;
  }
}

function updateMap(point) {
  if (!liveMap) return;
  recordarPosicion(point);
  verificarFuenteMapa();
  if (liveMapLine) liveMapLine.addLatLng([point.lat, point.lon]);
  if (liveMapMarker) {
    if (!liveMap.hasLayer(liveMapMarker)) liveMapMarker.addTo(liveMap);
    liveMapMarker.setLatLng([point.lat, point.lon]);
    /* Cono de rumbo estilo Google: apunta hacia donde vas (últimos puntos). */
    if (rec.points.length >= 2) {
      const a = rec.points[rec.points.length - 2];
      if (haversine(a, point) > 3) rumboReciente = rumboEntre(a, point);
      const el = liveMapMarker.getElement();
      const cono = el && el.querySelector(".pin-cono");
      if (cono && rumboReciente != null) {
        cono.style.transform =
          "translate(-50%,-100%) rotate(" + Math.round(rumboReciente) + "deg)";
      }
    }
  }
  const primera = rec.points.length <= 1;
  if (primera) {
    /* Con el primer punto fiable, centrar de cerca para ver calles y senderos. */
    liveMap.setView([point.lat, point.lon], Math.max(liveMap.getZoom(), 15), { animate: false });
    liveMapCentrado = true;
  } else if (liveMapSeguir && !seguirPunto(point)) {
    liveMap.panTo([point.lat, point.lon], { animate: false });
  }
  actualizar3DEnVivo(point);
}

function destroyLiveMap() {
  if (reengancheRec) { clearTimeout(reengancheRec); reengancheRec = null; }
  if (liveMap) {
    try { liveMap.stop(); } catch (e) {}
    try { liveMap.remove(); } catch (e) {}
  }
  liveMap = null;
  tipoMapaActual = null;
  liveMapCentrado = false;
  /* Si el remove() falló a media animación, el contenedor queda marcado como
     inicializado y el próximo ensureLiveMap lanzaría "already initialized". */
  const el = $("live-map");
  if (el && el._leaflet_id !== undefined) delete el._leaflet_id;
  liveMapTiles = null;
  liveMapLine = null;
  liveMapMarker = null;
  mapTileErrors = 0;
  const note = $("map-offline-note");
  if (note) note.classList.add("hidden");
}

/* ---------- Recorrido dibujado en canvas ---------- */
function drawTrack(canvas, points, opts) {
  if (!canvas) return;
  const options = opts || {};
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 176;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const pts = (points || []).filter((p) => p && p.lat != null && p.lon != null && (!p.acc || p.acc < 100));

  if (pts.length < 2) {
    ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("Sin recorrido guardado", w / 2, h / 2);
    return;
  }

  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  pts.forEach((p) => {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLon = Math.min(minLon, p.lon);
    maxLon = Math.max(maxLon, p.lon);
  });

  const cos = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180) || 1;
  const dx = (maxLon - minLon) * cos;
  const dy = maxLat - minLat;
  const pad = 22;
  const scale = Math.min((w - pad * 2) / (dx || 1), (h - pad * 2) / (dy || 1));
  const sx = (w - dx * scale) / 2;
  const sy = (h - dy * scale) / 2;
  const xy = (p) => [sx + (p.lon - minLon) * cos * scale, sy + (maxLat - p.lat) * scale];

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.beginPath();
  pts.forEach((p, i) => {
    const [x, y] = xy(p);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  if (options.fill !== false) {
    ctx.save();
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(198, 242, 78, 0.10)";
    ctx.stroke();
    ctx.restore();
  }

  ctx.shadowColor = "rgba(198, 242, 78, 0.6)";
  ctx.shadowBlur = 9;
  ctx.strokeStyle = "#C6F24E";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.shadowBlur = 0;

  const start = xy(pts[0]);
  const end = xy(pts[pts.length - 1]);
  ctx.fillStyle = "#5EEAD4";
  ctx.beginPath();
  ctx.arc(start[0], start[1], 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#C6F24E";
  ctx.strokeStyle = "#07110C";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(end[0], end[1], 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/* ---------- Pantalla encendida (si el WebView lo permite) ---------- */
async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    }
  } catch (e) {}
}

function releaseWakeLock() {
  try {
    if (wakeLock) wakeLock.release();
  } catch (e) {}
  wakeLock = null;
}
