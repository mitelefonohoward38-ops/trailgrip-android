/* TrailGrip · núcleo: estado, formato, portadas y utilidades */

const LS_KEYS = {
  favs: "trailgrip_favs",
  favsUpdated: "trailgrip_favs_updated",
  hikes: "trailgrip_hikes",
  deleted: "trailgrip_deleted_hikes",
  routes: "trailgrip_routes",
  deletedRoutes: "trailgrip_deleted_routes",
  prefs: "trailgrip_prefs",
  profile: "trailgrip_profile"
};

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }
};

let prefs = Object.assign({ units: "metric", text: "normal" }, store.get(LS_KEYS.prefs, {}));
let favorites = new Set(store.get(LS_KEYS.favs, []));
let favUpdatedAt = Number(store.get(LS_KEYS.favsUpdated, 0)) || 0;
let hikes = store.get(LS_KEYS.hikes, []);
let deletedHikes = store.get(LS_KEYS.deleted, []);
let routes = store.get(LS_KEYS.routes, []);
let deletedRoutes = store.get(LS_KEYS.deletedRoutes, []);
let profile = Object.assign({ name: "Senderista" }, store.get(LS_KEYS.profile, {}));
let routeFilter = "all";
let routeSort = "pop";
let shareTarget = null;

/* Puente nativo (null cuando la web se abre en un navegador normal). */
const ANDROID = (typeof window !== "undefined" && window.AndroidBridge) ? window.AndroidBridge : null;

const $ = (id) => document.getElementById(id);

/* ---------- Texto y números ---------- */
function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function fmtClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function fmtDuration(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

function fmtDurationShort(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  return h > 0 ? `${h}h` : `${m}m`;
}

function fmtDist(km) {
  if (prefs.units === "imperial") {
    const mi = km * 0.621371;
    return mi < 0.1 ? `${Math.round(mi * 5280)} ft` : `${mi.toFixed(2).replace(".", ",")} mi`;
  }
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace(".", ",")} km`;
}

function fmtElev(m) {
  if (prefs.units === "imperial") {
    return `${Math.round(m * 3.28084).toLocaleString("es-CO")} ft`;
  }
  return `${Math.round(m).toLocaleString("es-CO")} m`;
}

function fmtPace(secPerKm) {
  if (!isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return "--";
  let value = secPerKm;
  if (prefs.units === "imperial") value = secPerKm * 1.609344;
  const m = Math.floor(value / 60);
  const s = Math.round(value % 60);
  return `${m}:${pad2(s)} /${prefs.units === "imperial" ? "mi" : "km"}`;
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function fmtDate(ts, short) {
  const d = new Date(ts);
  const base = `${d.getDate()} ${MESES[d.getMonth()]}`;
  return short ? base : `${base} ${d.getFullYear()}`;
}

function initials(name) {
  const parts = String(name || "Senderista").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "TR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/* ---------- Datos ---------- */
function allRoutes() {
  return ROUTES.concat(routes);
}

function getRoute(id) {
  return ROUTES.find((r) => r.id === id) || routes.find((r) => r.id === id) || null;
}

function statsFromHikes() {
  const out = { count: hikes.length, km: 0, gain: 0, timeMs: 0, maxAlt: 0, earliest: null, latest: null };
  hikes.forEach((h) => {
    out.km += h.distance || 0;
    out.gain += h.gain || 0;
    out.timeMs += h.durationMs || 0;
    out.maxAlt = Math.max(out.maxAlt, h.maxAlt || 0);
    const hour = new Date(h.date).getHours();
    out.earliest = out.earliest === null ? hour : Math.min(out.earliest, hour);
    out.latest = out.latest === null ? hour : Math.max(out.latest, hour);
  });
  return out;
}

function sortedHikes() {
  return [...hikes].sort((a, b) => b.date - a.date);
}

function saveHikes() {
  store.set(LS_KEYS.hikes, hikes);
  if (typeof scheduleCloudSave === "function") scheduleCloudSave();
}

function saveFavorites() {
  store.set(LS_KEYS.favs, [...favorites]);
  favUpdatedAt = Date.now();
  store.set(LS_KEYS.favsUpdated, favUpdatedAt);
  if (typeof scheduleCloudSave === "function") scheduleCloudSave();
}

function saveDeletedHikes() {
  store.set(LS_KEYS.deleted, deletedHikes.slice(-500));
}

function saveRoutes() {
  store.set(LS_KEYS.routes, routes);
  if (typeof scheduleCloudSave === "function") scheduleCloudSave();
}

function saveDeletedRoutes() {
  store.set(LS_KEYS.deletedRoutes, deletedRoutes.slice(-500));
}

function savePrefs() {
  store.set(LS_KEYS.prefs, prefs);
}

function applyPrefs() {
  document.documentElement.classList.toggle("text-lg-app", prefs.text === "lg");
  document.documentElement.classList.toggle("text-xl-app", prefs.text === "xl");
  const unitLabel = $("unit-label");
  if (unitLabel) unitLabel.textContent = prefs.units === "imperial" ? "MI" : "KM";
  document.querySelectorAll("#unit-seg button").forEach((b) => {
    const active = b.dataset.unit === prefs.units;
    b.classList.toggle("bg-lime", active);
    b.classList.toggle("text-forest-base", active);
    b.classList.toggle("text-gray-400", !active);
  });
  document.querySelectorAll("#text-seg button").forEach((b) => {
    const active = b.dataset.size === prefs.text;
    b.classList.toggle("bg-lime", active);
    b.classList.toggle("text-forest-base", active);
    b.classList.toggle("text-gray-400", !active);
  });
}

function toggleUnits() {
  prefs.units = prefs.units === "imperial" ? "metric" : "imperial";
  savePrefs();
  applyPrefs();
  renderAll();
  if (typeof rec !== "undefined" && (rec.status === "recording" || rec.status === "paused")) {
    updateLiveUI(true);
  }
  showToast(
    prefs.units === "imperial"
      ? "Unidades en millas y pies."
      : "Unidades en kilómetros y metros."
  );
}

/* ---------- Portadas generadas con el perfil de la ruta ---------- */
function smoothPath(points) {
  if (!points.length) return "";
  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const xc = (points[i][0] + points[i + 1][0]) / 2;
    const yc = (points[i][1] + points[i + 1][1]) / 2;
    d += ` Q ${points[i][0].toFixed(1)} ${points[i][1].toFixed(1)} ${xc.toFixed(1)} ${yc.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

function coverSvg(route) {
  const w = 400;
  const h = 240;
  const pal = route.pal || ["#143C2C", "#8FE3B0"];
  const vals = route.elevation && route.elevation.length ? route.elevation : [0, 1];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const gid = `tg-sky-${route.id}`;

  const ridge = (source, baseY, amplitude, shift) => {
    const pts = source.map((v, i) => {
      const value = source[(i + shift) % source.length];
      const x = (i / (source.length - 1)) * w;
      const n = (value - min) / span;
      return [x, baseY - n * amplitude];
    });
    return smoothPath(pts) + ` L ${w} ${h} L 0 ${h} Z`;
  };

  const far = ridge([...vals].reverse(), h * 0.9, h * 0.2, 0);
  const mid = ridge(vals, h * 0.99, h * 0.28, 2);
  const near = ridge(vals, h * 1.06, h * 0.2, 5);

  return `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax slice" class="absolute inset-0 w-full h-full" aria-hidden="true">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${pal[1]}" stop-opacity="0.55"/>
          <stop offset="0.55" stop-color="${pal[0]}" stop-opacity="0.92"/>
          <stop offset="1" stop-color="#04100A"/>
        </linearGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#${gid})"/>
      <circle cx="308" cy="58" r="46" fill="${pal[1]}" opacity="0.10"/>
      <circle cx="308" cy="58" r="25" fill="${pal[1]}" opacity="0.35"/>
      <path d="${far}" fill="${pal[1]}" opacity="0.18"/>
      <path d="${mid}" fill="${pal[0]}" opacity="0.55"/>
      <path d="${mid}" fill="none" stroke="${pal[1]}" stroke-opacity="0.22" stroke-width="1.2"/>
      <path d="${near}" fill="#030C08"/>
      <g fill="none" stroke="#ffffff" stroke-opacity="0.07" stroke-width="1">
        <path d="M-20 96 C 60 60, 120 120, 200 92 S 320 62, 420 94"/>
        <path d="M-20 124 C 60 90, 120 148, 200 120 S 320 90, 420 122"/>
        <path d="M-20 152 C 60 120, 120 176, 200 150 S 320 118, 420 150"/>
      </g>
      <g stroke="#ffffff" stroke-opacity="0.22" fill="none" stroke-width="1.4" stroke-linecap="round">
        <path d="M92 74 q 4 -5 8 0"/>
        <path d="M104 66 q 4 -5 8 0"/>
        <path d="M118 78 q 3.5 -4 7 0"/>
      </g>
      <g fill="#C6F24E" opacity="0.55">
        <circle cx="338" cy="122" r="1.3"/>
        <circle cx="355" cy="140" r="1"/>
        <circle cx="60" cy="86" r="1.1"/>
      </g>
    </svg>`;
}

/* ---------- Perfil de altitud ---------- */
let profileGradientSeq = 0;

function elevationSvg(vals, opts) {
  const o = opts || {};
  const w = o.w || 360;
  const h = o.h || 96;
  if (!vals || vals.length < 2) {
    return `<div class="h-24 flex items-center justify-center text-[11px] text-gray-600">Sin datos de altitud todavía</div>`;
  }
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const pad = 6;
  const pts = vals.map((v, i) => [
    pad + (i / (vals.length - 1)) * (w - pad * 2),
    h - pad - ((v - min) / span) * (h - pad * 2)
  ]);
  const line = smoothPath(pts);
  const area = line + ` L ${w - pad} ${h} L ${pad} ${h} Z`;
  const gid = `tg-profile-${++profileGradientSeq}`;
  return `
    <svg viewBox="0 0 ${w} ${h}" class="w-full" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#C6F24E" stop-opacity="0.32"/>
          <stop offset="1" stop-color="#C6F24E" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <g stroke="#ffffff" stroke-opacity="0.06" stroke-width="1">
        <line x1="0" y1="${h * 0.25}" x2="${w}" y2="${h * 0.25}"/>
        <line x1="0" y1="${h * 0.5}" x2="${w}" y2="${h * 0.5}"/>
        <line x1="0" y1="${h * 0.75}" x2="${w}" y2="${h * 0.75}"/>
      </g>
      <path d="${area}" fill="url(#${gid})"/>
      <path d="${line}" fill="none" stroke="#C6F24E" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
}

/* ---------- Avisos ---------- */
let toastTimer = null;

function showToast(message) {
  const box = $("toast");
  const msg = $("toast-msg");
  if (!box || !msg) return;
  msg.textContent = message;
  box.classList.remove("hidden");
  callIcons();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add("hidden"), 3200);
}

let confirmResolver = null;

function confirmAction(title, text, okLabel) {
  const modal = $("confirm-modal");
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  $("confirm-ok").textContent = okLabel || "Aceptar";
  modal.classList.remove("hidden");
  callIcons();
  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}

function resolveConfirm(value) {
  $("confirm-modal").classList.add("hidden");
  const resolve = confirmResolver;
  confirmResolver = null;
  if (resolve) resolve(value);
}

/* ---------- Iconos ---------- */
function callIcons() {
  try {
    if (window.lucide) lucide.createIcons();
  } catch (e) {}
}

/* ---------- Compartir ---------- */
function codigoDe(route) {
  if (!route) return "TRL-APP";
  if (route.custom) {
    if (!route.codigo) {
      const aleatorio = Math.random().toString(36).replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase() || "X" + (Date.now() % 1000);
      route.codigo = "TRL-" + aleatorio;
      saveRoutes();
    }
    return route.codigo;
  }
  return shareCode(route);
}

function shareCode(route) {
  if (!route) return "TRL-APP";
  const idx = ROUTES.findIndex((r) => r.id === route.id) + 1;
  return `TRL-${route.id.replace(/[^a-z0-9]/gi, "").slice(0, 3).toUpperCase()}-${String(100 + idx)}`;
}

function shareMessage() {
  if (!shareTarget) {
    return "TrailGrip: senderismo gratis, GPS sin conexión y rutas ilimitadas. Descárgala y nos vemos en el sendero.";
  }
  const r = shareTarget;
  return `${r.name} · ${fmtDist(r.distance)} · desnivel +${fmtElev(r.gain)} · ${r.difficulty}. Código ${codigoDe(r)} en TrailGrip.`;
}

function openShare(routeId) {
  shareTarget = routeId ? getRoute(routeId) : null;
  const code = codigoDe(shareTarget);
  $("share-code").textContent = code;
  $("share-text").textContent = shareMessage();
  const custom = shareTarget && shareTarget.custom;
  const bloques = $("share-custom");
  if (bloques) bloques.classList.toggle("hidden", !custom);
  const estado = $("share-cloud-estado");
  if (estado) {
    if (custom && shareTarget.codigoEnNube) {
      estado.textContent = "Código activo en la nube ✔";
      estado.classList.remove("hidden");
    } else {
      estado.classList.add("hidden");
    }
  }
  const btnSubir = $("share-subir");
  if (btnSubir) btnSubir.disabled = false;
  $("share-modal").classList.remove("hidden");
  callIcons();
}

function subirRutaACodigo() {
  if (!shareTarget || !shareTarget.custom) return;
  if (!ANDROID) {
    showToast("La nube funciona en la app Android.");
    return;
  }
  if (!currentUser) {
    showToast("Inicia sesión para compartir en la nube.");
    return;
  }
  const btnTxt = $("share-subir-txt");
  if (btnTxt) btnTxt.textContent = "Subiendo...";
  try {
    ANDROID.subirRutaCompartida(JSON.stringify(shareTarget));
  } catch (e) {
    if (btnTxt) btnTxt.textContent = "Subir a la nube";
    showToast("No se pudo subir la ruta.");
  }
}

function onRutaSubida(ok, mensaje) {
  const btnTxt = $("share-subir-txt");
  if (btnTxt) btnTxt.textContent = "Subir a la nube";
  if (ok === true || ok === "true") {
    if (shareTarget) {
      shareTarget.codigoEnNube = true;
      saveRoutes();
    }
    const estado = $("share-cloud-estado");
    if (estado) {
      estado.textContent = "Código activo en la nube ✔";
      estado.classList.remove("hidden");
    }
    showToast("Código listo para compartir.");
  } else {
    showToast(mensaje || "No se pudo subir la ruta.");
  }
}

/* ---------- GPX ---------- */
function gpxDeRuta(r) {
  if (!r) return "";
  const puntos = (r.puntos || []).filter((p) => isFinite(p.lat) && isFinite(p.lon));
  const cuerpo = puntos
    .map((p) => {
      const ele = p.alt != null && isFinite(p.alt) ? `<ele>${Number(p.alt).toFixed(1)}</ele>` : "";
      return `      <trkpt lat="${Number(p.lat).toFixed(6)}" lon="${Number(p.lon).toFixed(6)}">${ele}</trkpt>`;
    })
    .join("\n");
  const nombre = escapeXml(r.name);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="TrailGrip" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${nombre}</name>
    <desc>Distancia ${fmtDist(r.distance)} · desnivel +${fmtElev(r.gain)} · TrailGrip</desc>
  </metadata>
  <trk>
    <name>${nombre}</name>
    <trkseg>
${cuerpo || "      <!-- sin puntos -->"}
    </trkseg>
  </trk>
</gpx>`;
}

function escapeXml(texto) {
  return String(texto || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function exportarGpxDeTarget() {
  if (!shareTarget) return;
  if (!shareTarget.puntos || !shareTarget.puntos.length) {
    showToast("Esta ruta del catálogo no tiene trazo GPS todavía.");
    return;
  }
  exportarGpx(shareTarget);
}

function exportarGpx(route) {
  const contenido = gpxDeRuta(route);
  if (!contenido) return;
  const nombreArchivo =
    "trailgrip-" + String(route.name || "ruta").toLowerCase().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) + ".gpx";
  if (ANDROID && ANDROID.compartirArchivo) {
    try {
      ANDROID.compartirArchivo(nombreArchivo, contenido);
      return;
    } catch (e) {}
  }
  /* En navegador: descarga directa. */
  const blob = new Blob([contenido], { type: "application/gpx+xml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombreArchivo;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("GPX generado.");
}

function openShareApp() {
  openShare(null);
}

function closeShare() {
  $("share-modal").classList.add("hidden");
}

function copyShare() {
  const text = `${codigoDe(shareTarget)} · ${shareMessage()}`;
  const done = () => showToast("Copiado al portapapeles.");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(fallbackCopy);
  } else {
    fallbackCopy();
  }
  function fallbackCopy() {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      done();
    } catch (e) {
      showToast("No se pudo copiar en este navegador.");
    }
  }
}

function nativeShare() {
  const text = shareMessage();
  if (navigator.share) {
    navigator.share({ title: "TrailGrip", text }).catch(() => {});
  } else {
    copyShare();
  }
}
