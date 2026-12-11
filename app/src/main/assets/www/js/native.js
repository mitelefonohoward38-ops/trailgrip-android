/* TrailGrip · cuenta, nube y sincronización con Firestore */

let currentUser = null;
let syncState = "local";
let cloudTimer = null;
let cloudLoaded = false;

/* Cuenta obligatoria: la app no se usa sin sesión, pero la sesión queda
   guardada y la app abre sin conexión. */
let authResolved = false;
const OWNER_KEY = "trailgrip_owner_uid";
let ownerUid = null;
try {
  ownerUid = localStorage.getItem(OWNER_KEY) || null;
} catch (e) {}

const SYNC_LABELS = {
  local: "Local",
  syncing: "Sincronizando",
  ok: "Al día",
  error: "Sin conexión"
};

function setSyncState(state) {
  if (SYNC_LABELS[state]) syncState = state;
  renderAccountUI();
}

function renderAccountUI() {
  const loggedIn = !!currentUser;
  const out = $("cloud-logged-out");
  const inn = $("cloud-logged-in");
  if (out) out.classList.toggle("hidden", loggedIn);
  if (inn) inn.classList.toggle("hidden", !loggedIn);

  const title = $("cloud-title");
  const sub = $("cloud-sub");
  if (title) title.textContent = loggedIn ? (currentUser.name || "Tu cuenta") : "Cuenta y nube";
  if (sub) {
    sub.textContent = loggedIn
      ? currentUser.email
      : "Inicia sesión para respaldar tus salidas";
  }

  const badge = $("cloud-badge");
  if (badge) {
    const label = loggedIn ? SYNC_LABELS[syncState] || "Local" : "Local";
    badge.textContent = label;
    badge.className =
      "text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-full border " +
      (!loggedIn
        ? "text-gray-500 bg-forest-base border-forest-border"
        : syncState === "error"
          ? "text-danger bg-danger/10 border-danger/30"
          : syncState === "ok"
            ? "text-lime bg-lime/10 border-lime/25"
            : "text-sand bg-sand/10 border-sand/25");
  }

  const email = $("cloud-email");
  if (email) email.textContent = loggedIn ? currentUser.email : "";

  const verify = $("cloud-verify");
  if (verify) {
    const pendiente =
      loggedIn && currentUser.provider !== "google" && !currentUser.emailVerified;
    verify.classList.toggle("hidden", !pendiente);
  }

  const nombre = currentUser && currentUser.name ? currentUser.name : profile.name;
  const avatar = $("account-avatar");
  const nombreCabecera = $("account-name");
  if (avatar) avatar.textContent = initials(nombre);
  if (nombreCabecera) nombreCabecera.textContent = nombre;
  callIcons();
}

/* ---------- Puerta de acceso ---------- */
function actualizarPuerta() {
  const gate = $("auth-gate");
  if (!gate) return;
  if (!ANDROID) {
    gate.classList.add("hidden");
    return;
  }
  const abierta = !currentUser;
  gate.classList.toggle("hidden", !abierta);
  if (!abierta) return;
  const cargando = $("auth-gate-loading");
  const cuerpo = $("auth-gate-body");
  if (cargando) cargando.classList.toggle("hidden", authResolved);
  if (cuerpo) cuerpo.classList.toggle("hidden", !authResolved);
  callIcons();
}

function toggleAyudaAcceso() {
  const ayuda = $("auth-gate-ayuda");
  if (ayuda) ayuda.classList.toggle("hidden");
}

function limpiarDatosDeCuenta(nombre) {
  hikes = [];
  deletedHikes = [];
  routes = [];
  deletedRoutes = [];
  favorites = new Set();
  favUpdatedAt = 0;
  profile = { name: nombre || "Senderista" };
  store.set(LS_KEYS.hikes, hikes);
  store.set(LS_KEYS.deleted, deletedHikes);
  store.set(LS_KEYS.routes, routes);
  store.set(LS_KEYS.deletedRoutes, deletedRoutes);
  store.set(LS_KEYS.favs, []);
  store.set(LS_KEYS.favsUpdated, 0);
  store.set(LS_KEYS.profile, profile);
  cloudLoaded = false;
}

function refrescarTrasCuenta() {
  if (typeof document === "undefined" || document.readyState === "loading") return;
  try { renderAccountUI(); } catch (e) {}
  try { if (typeof renderProfile === "function") renderProfile(); } catch (e) {}
  try { if (typeof renderAll === "function") renderAll(); } catch (e) {}
  actualizarPuerta();
}

function setUser(json) {
  let usuario = {};
  try {
    usuario = JSON.parse(json || "{}");
  } catch (e) {}
  const nuevo = usuario && usuario.uid ? usuario : null;
  const anterior = currentUser ? currentUser.uid : null;
  currentUser = nuevo;
  authResolved = true;

  /* Primer inicio de sesión en este teléfono: se adoptan los datos locales
     (por ejemplo, una salida grabada antes de crear la cuenta). Si entra
     otra persona, sus datos no se mezclan con los de la anterior. */
  if (nuevo) {
    if (!ownerUid) {
      ownerUid = nuevo.uid;
      try { localStorage.setItem(OWNER_KEY, ownerUid); } catch (e) {}
    } else if (ownerUid !== nuevo.uid) {
      limpiarDatosDeCuenta(nuevo.name);
      ownerUid = nuevo.uid;
      try { localStorage.setItem(OWNER_KEY, ownerUid); } catch (e) {}
    }
  }

  if (nuevo && nuevo.name) {
    profile.name = nuevo.name;
    store.set(LS_KEYS.profile, profile);
  }

  if (nuevo && nuevo.uid !== anterior) {
    cloudLoaded = false;
    refrescarTrasCuenta();
    requestCloudSync();
  } else if (!nuevo && anterior) {
    cloudLoaded = false;
    setSyncState("local");
    refrescarTrasCuenta();
  } else {
    renderAccountUI();
    actualizarPuerta();
  }
}

function openLogin() {
  if (!ANDROID) {
    showToast("Las cuentas están disponibles en la app Android.");
    return;
  }
  if (currentUser) {
    switchTab("profile");
    return;
  }
  ANDROID.openLogin();
}

async function logout() {
  if (!currentUser) return;
  const ok = await confirmAction(
    "¿Cerrar sesión?",
    "Tus salidas quedan guardadas en tu cuenta. Si vuelves a entrar con la misma cuenta, las recuperas.",
    "Cerrar sesión"
  );
  if (!ok) return;
  currentUser = null;
  cloudLoaded = false;
  setSyncState("local");
  if (typeof renderProfile === "function") renderProfile();
  try {
    ANDROID.logout();
  } catch (e) {}
  actualizarPuerta();
  showToast("Sesión cerrada.");
}

function editAccountName() {
  if (!ANDROID || !currentUser) return;
  ANDROID.editName();
}

function changePassword() {
  if (!ANDROID || !currentUser) return;
  ANDROID.changePassword();
}

function deleteAccount() {
  if (!ANDROID || !currentUser) return;
  ANDROID.deleteAccount();
}

function verifyEmail() {
  if (!ANDROID || !currentUser) return;
  ANDROID.sendVerificationEmail();
}

function syncNow() {
  if (!currentUser) {
    openLogin();
    return;
  }
  if (!ANDROID) {
    showToast("La sincronización funciona en la app Android.");
    return;
  }
  setSyncState("syncing");
  requestCloudSync();
  showToast("Sincronizando con la nube...");
}

function requestCloudSync() {
  if (!ANDROID || !currentUser) return;
  setSyncState("syncing");
  try {
    ANDROID.requestCloudData();
  } catch (e) {
    setSyncState("error");
  }
}

function scheduleCloudSave() {
  if (!ANDROID || !currentUser) return;
  pushCloudData(false);
}

function pushCloudData(immediate) {
  if (!ANDROID || !currentUser) return;
  if (cloudTimer) clearTimeout(cloudTimer);
  const enviar = () => {
    if (!currentUser) return;
    setSyncState("syncing");
    try {
      ANDROID.saveCloudData(
        JSON.stringify({
          hikes: hikes,
          favorites: [...favorites],
          favoritesUpdatedAt: favUpdatedAt,
          deletedHikes: deletedHikes.slice(-500),
          routes: routes,
          deletedRoutes: deletedRoutes.slice(-500),
          profile: { name: profile.name }
        })
      );
    } catch (e) {
      setSyncState("error");
    }
  };
  if (immediate) enviar();
  else cloudTimer = setTimeout(enviar, 1500);
}

function mergeHikes(local, cloud, listaBorrados) {
  const mapa = new Map();
  (local || []).forEach((h) => {
    if (h && h.id != null) mapa.set(String(h.id), h);
  });
  (cloud || []).forEach((h) => {
    if (h && h.id != null && !mapa.has(String(h.id))) mapa.set(String(h.id), h);
  });
  (listaBorrados || []).forEach((id) => mapa.delete(String(id)));
  return [...mapa.values()].sort((a, b) => (b.date || 0) - (a.date || 0));
}

function onCloudData(json) {
  let payload = {};
  try {
    payload = JSON.parse(json || "{}");
  } catch (e) {}
  if (!payload || payload.ok !== true) {
    setSyncState("error");
    return;
  }

  const nubeHikes = Array.isArray(payload.hikes) ? payload.hikes : [];
  const nubeFavs = Array.isArray(payload.favorites)
    ? payload.favorites.filter((id) => typeof id === "string")
    : [];
  const nubeBorrados = Array.isArray(payload.deletedHikes) ? payload.deletedHikes : [];

  deletedHikes = [...new Set([...deletedHikes, ...nubeBorrados].map(String))];
  saveDeletedHikes();

  const nubeRoutes = Array.isArray(payload.routes) ? payload.routes : [];
  const nubeRoutesBorradas = Array.isArray(payload.deletedRoutes) ? payload.deletedRoutes : [];
  deletedRoutes = [...new Set([...deletedRoutes, ...nubeRoutesBorradas].map(String))];
  saveDeletedRoutes();

  hikes = mergeHikes(hikes, nubeHikes, deletedHikes);
  store.set(LS_KEYS.hikes, hikes);

  const localRoutes = mergeHikes(routes, nubeRoutes, deletedRoutes).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  routes = localRoutes;
  saveRoutes();

  const nubeFavTs = Number(payload.favoritesUpdatedAt) || 0;
  if (nubeFavTs > favUpdatedAt) {
    favorites = new Set(nubeFavs);
    favUpdatedAt = nubeFavTs;
    store.set(LS_KEYS.favs, [...favorites]);
    store.set(LS_KEYS.favsUpdated, favUpdatedAt);
  }

  if (
    payload.profile &&
    payload.profile.name &&
    (!profile.name || profile.name === "Senderista")
  ) {
    profile.name = payload.profile.name;
    store.set(LS_KEYS.profile, profile);
  }

  cloudLoaded = true;
  setSyncState("ok");
  renderAll();
  pushCloudData(true);
}

function onCloudSaved(ok) {
  const bien = ok === true || ok === "true";
  setSyncState(bien ? "ok" : "error");
}

function onAccountResult(accion, ok, mensaje) {
  if (accion === "delete" && (ok === true || ok === "true")) {
    currentUser = null;
    cloudLoaded = false;
    setSyncState("local");
    limpiarDatosDeCuenta("Senderista");
    ownerUid = null;
    try { localStorage.removeItem(OWNER_KEY); } catch (e) {}
    if (typeof renderProfile === "function") renderProfile();
    if (typeof renderAll === "function") renderAll();
    actualizarPuerta();
  }
}
