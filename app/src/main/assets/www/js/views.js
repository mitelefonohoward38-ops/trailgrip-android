/* TrailGrip · vistas y modales */

function difficultyBadgeClass(d) {
  if (d === "Fácil") return "bg-lime/15 text-lime border border-lime/30";
  if (d === "Exigente") return "bg-sand/15 text-sand border border-sand/30";
  return "bg-mint/15 text-mint border border-mint/30";
}

function fmtKm(km) {
  if (prefs.units === "imperial") return `${(km * 0.621371).toFixed(1).replace(".", ",")} mi`;
  return `${km.toFixed(1).replace(".", ",")} km`;
}

function routeCard(r) {
  const fav = favorites.has(r.id);
  const etiqueta = r.custom
    ? `<span class="text-[10px] text-lime flex items-center gap-0.5 shrink-0"><i data-lucide="footprints" class="w-3 h-3"></i>Tuya</span>`
    : r.rating
      ? `<span class="text-[10px] text-sand flex items-center gap-0.5 shrink-0"><i data-lucide="star" class="w-3 h-3 fill-current"></i>${r.rating.toFixed(1)}</span>`
      : `<span class="text-[10px] text-mint flex items-center gap-0.5 shrink-0"><i data-lucide="map" class="w-3 h-3"></i>Verificada</span>`;
  return `
    <article class="card overflow-hidden group cursor-pointer hover:border-lime/40 transition" onclick="openRoute('${r.id}')">
      <div class="relative h-40">
        ${coverSvg(r)}
        <span class="absolute top-3 left-3 ${difficultyBadgeClass(r.difficulty)} text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-full">${r.difficulty}</span>
        <button onclick="event.stopPropagation();toggleFav('${r.id}')" aria-label="${fav ? "Quitar de favoritas" : "Guardar en favoritas"}"
          class="absolute top-3 right-3 w-8 h-8 rounded-full glass border border-white/10 flex items-center justify-center ${fav ? "text-lime" : "text-white/70"} transition">
          <i data-lucide="star" class="w-4 h-4 ${fav ? "fill-current" : ""}"></i>
        </button>
        <span class="absolute bottom-3 left-3 text-[9px] font-bold uppercase tracking-wider text-white/85 bg-black/35 backdrop-blur px-2 py-1 rounded-full">${r.type}</span>
      </div>
      <div class="p-4 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <h3 class="text-sm font-extrabold leading-tight">${escapeHtml(r.name)}</h3>
          ${etiqueta}
        </div>
        <p class="text-[11px] text-gray-500 flex items-center gap-1"><i data-lucide="map-pin" class="w-3 h-3 shrink-0"></i>${escapeHtml(r.place)}</p>
        <div class="grid grid-cols-3 gap-1 pt-1.5 border-t border-forest-border/60">
          <div><p class="text-[9px] uppercase text-gray-600 font-bold">Dist.</p><p class="text-[11px] font-bold">${fmtDist(r.distance)}</p></div>
          <div><p class="text-[9px] uppercase text-gray-600 font-bold">Desnivel</p><p class="text-[11px] font-bold">+${fmtElev(r.gain)}</p></div>
          <div><p class="text-[9px] uppercase text-gray-600 font-bold">Tiempo</p><p class="text-[11px] font-bold">${fmtDurationShort(r.duration)}</p></div>
        </div>
      </div>
    </article>`;
}

/* ---------- Inicio ---------- */
function renderHome() {
  const featured = getRoute("avila") || ROUTES[0] || null;
  if (featured) {
    $("hero-cover").innerHTML = coverSvg(featured);
  } else {
    $("hero-cover").innerHTML = `<div class="w-full h-full bg-forest-card flex items-center justify-center"><i data-lucide="mountain" class="w-10 h-10 text-forest-border"></i></div>`;
  }

  const s = statsFromHikes();
  $("home-stats").innerHTML = `
    <div class="stat-tile"><span class="stat-label">Kilómetros</span><span class="text-base font-extrabold num">${fmtKm(s.km)}</span></div>
    <div class="stat-tile"><span class="stat-label">Desnivel +</span><span class="text-base font-extrabold num">${fmtElev(s.gain)}</span></div>
    <div class="stat-tile"><span class="stat-label">Salidas</span><span class="text-base font-extrabold num">${s.count}</span></div>`;

  const near = [...allRoutes()].sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 3);
  $("home-near").innerHTML = near.length
    ? near.map(routeCard).join("")
    : `<div class="col-span-full card p-5 text-center space-y-2">
        <i data-lucide="map-plus" class="w-6 h-6 text-lime mx-auto"></i>
        <p class="text-sm font-extrabold">Aún no hay rutas en tu catálogo</p>
        <p class="text-[11px] text-gray-500">Graba la primera, importa un GPX o canjea un código.</p>
        <button onclick="switchTab('routes')" class="text-[11px] font-bold text-lime mt-1">Ir a Rutas</button>
      </div>`;

  const last = sortedHikes()[0];
  $("home-last-wrap").innerHTML = last
    ? `<div class="flex items-end justify-between">
         <h2 class="text-lg font-extrabold">Última salida</h2>
         <button onclick="switchTab('diary')" class="text-[11px] font-bold text-lime flex items-center gap-1">Diario <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
       </div>
       <button class="card w-full p-4 flex items-center gap-3 text-left hover:border-lime/40 transition" onclick="openHike(${last.id})">
         <span class="w-11 h-11 rounded-xl bg-lime/10 text-lime flex items-center justify-center shrink-0"><i data-lucide="footprints" class="w-5 h-5"></i></span>
         <span class="flex-1 min-w-0">
           <span class="block text-sm font-extrabold truncate">${escapeHtml(last.name)}</span>
           <span class="block text-[10px] text-gray-500">${fmtDate(last.date)} · ${fmtDist(last.distance)} · +${fmtElev(last.gain)}</span>
         </span>
         <i data-lucide="chevron-right" class="w-4 h-4 text-gray-600"></i>
       </button>`
    : `<div class="card p-5 text-center space-y-2">
         <i data-lucide="footprints" class="w-6 h-6 text-lime mx-auto"></i>
         <p class="text-sm font-extrabold">Aún no has grabado tu primera salida</p>
         <p class="text-[11px] text-gray-500">Toca el botón central y deja que el GPS haga el resto.</p>
         <button onclick="switchTab('record')" class="bg-lime text-forest-base font-extrabold px-4 py-2 rounded-xl text-xs mt-1">Comenzar ahora</button>
       </div>`;
  callIcons();
}

/* ---------- Catálogo ---------- */
function filteredRoutes() {
  const q = normalize($("route-search") ? $("route-search").value : "");
  let list = allRoutes().filter((r) => {
    if (routeFilter === "fav" && !favorites.has(r.id)) return false;
    if (routeFilter !== "all" && routeFilter !== "fav" && r.difficulty !== routeFilter) return false;
    if (!q) return true;
    const haystack = [r.name, r.place, r.area, r.difficulty, r.type, ...(r.tags || []), ...(r.pois || []).map((p) => p.name)].join(" ");
    return normalize(haystack).includes(q);
  });
  if (routeSort === "distance") list.sort((a, b) => a.distance - b.distance);
  else if (routeSort === "gain") list.sort((a, b) => b.gain - a.gain);
  else if (routeSort === "duration") list.sort((a, b) => a.duration - b.duration);
  else list.sort((a, b) => b.pop - a.pop);
  return list;
}

function renderRoutes() {
  const list = filteredRoutes();
  const count = $("route-count");
  if (count) count.textContent = `${list.length} ${list.length === 1 ? "ruta encontrada" : "rutas encontradas"}`;
  const grid = $("routes-grid");
  if (!grid) return;
  if (!allRoutes().length && routeFilter === "all" && !($("route-search") ? $("route-search").value : "")) {
    /* Catálogo vacío: el contenido lo llenan los usuarios. */
    if (count) count.textContent = "";
    grid.innerHTML = `<div class="col-span-full card p-8 text-center space-y-3">
      <i data-lucide="map-plus" class="w-7 h-7 text-lime mx-auto"></i>
      <p class="text-sm font-extrabold">Tu catálogo está esperando sus primeras rutas</p>
      <p class="text-[11px] text-gray-500 leading-relaxed">Llénalo tú: graba una salida, importa un GPX que ya tengas o canjea el código que te pasó otro caminante.</p>
      <div class="flex flex-col gap-2 pt-1">
        <button onclick="switchTab('record')" class="bg-lime text-forest-base font-extrabold py-3 rounded-xl text-xs">Grabar una ruta</button>
        <button onclick="importarGpx()" class="bg-forest-base hover:bg-forest-soft border border-forest-border text-gray-300 font-bold py-3 rounded-xl text-xs">Importar GPX</button>
        <button onclick="openCanje()" class="bg-forest-base hover:bg-forest-soft border border-forest-border text-gray-300 font-bold py-3 rounded-xl text-xs">Canjear un código</button>
      </div>
    </div>`;
    callIcons();
    return;
  }
  if (!list.length) {
    grid.innerHTML = `<div class="col-span-full card p-8 text-center space-y-2">
      <i data-lucide="search-x" class="w-7 h-7 text-gray-600 mx-auto"></i>
      <p class="text-sm font-extrabold">Sin resultados</p>
      <p class="text-[11px] text-gray-500">Prueba con otra búsqueda o quita los filtros.</p>
      <button onclick="resetRouteFilters()" class="text-[11px] font-bold text-lime">Quitar filtros</button>
    </div>`;
  } else {
    grid.innerHTML = list.map(routeCard).join("");
  }
  callIcons();
}

function clearRouteSearch() {
  const input = $("route-search");
  if (!input) return;
  input.value = "";
  $("route-search-clear").classList.add("hidden");
  renderRoutes();
}

/* Oculta el selector de ruta en Grabar si el catálogo está vacío. */
function actualizarSelectorRutas() {
  const select = $("record-route-select");
  if (!select) return;
  const vacio = allRoutes().length === 0;
  const caja = select.parentElement;
  if (caja) caja.classList.toggle("hidden", vacio);
}

function resetRouteFilters() {  routeFilter = "all";
  clearRouteSearch();
  document.querySelectorAll("#diff-chips button").forEach((b) => b.classList.toggle("active", b.dataset.diff === "all"));
  const sort = $("route-sort");
  if (sort) sort.value = "pop";
  routeSort = "pop";
  renderRoutes();
}

/* ---------- Ficha de ruta ---------- */
function favStarHtml(fav, big) {
  const size = big ? "w-5 h-5" : "w-4 h-4";
  return `<i data-lucide="star" class="${size} ${fav ? "fill-current" : ""}"></i>`;
}

function openRoute(id) {
  const r = getRoute(id);
  if (!r) return;
  const fav = favorites.has(r.id);
  const minE = Math.min(...r.elevation);  const maxE = Math.max(...r.elevation);
  $("route-body").innerHTML = `
    <div class="relative h-72 sm:h-80">
      ${coverSvg(r)}
      <div class="absolute inset-0 bg-gradient-to-t from-forest-base via-forest-base/25 to-transparent"></div>
      <div class="absolute top-4 inset-x-4 flex items-center justify-between">
        <button onclick="closeRoute()" class="w-10 h-10 rounded-full glass border border-white/15 flex items-center justify-center text-white" aria-label="Volver">
          <i data-lucide="arrow-left" class="w-5 h-5"></i>
        </button>
        <div class="flex gap-2">
          <button onclick="toggleFav('${r.id}')" id="route-fav-btn" class="w-10 h-10 rounded-full glass border border-white/15 flex items-center justify-center ${fav ? "text-lime" : "text-white/80"}" aria-label="Favorita">
            ${favStarHtml(fav, true)}
          </button>
          <button onclick="openShare('${r.id}')" class="w-10 h-10 rounded-full glass border border-white/15 flex items-center justify-center text-white/80" aria-label="Compartir ruta">
            <i data-lucide="share-2" class="w-4 h-4"></i>
          </button>
        </div>
      </div>
      <div class="absolute bottom-4 inset-x-5 space-y-2">
        <div class="flex flex-wrap gap-1.5">
          <span class="${difficultyBadgeClass(r.difficulty)} text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-full">${r.difficulty}</span>
          <span class="text-[9px] font-bold uppercase tracking-wider text-white/85 bg-black/35 backdrop-blur px-2 py-1 rounded-full">${r.type}</span>
          <span class="text-[9px] font-bold uppercase tracking-wider text-white/85 bg-black/35 backdrop-blur px-2 py-1 rounded-full">${escapeHtml(r.area)}</span>
        </div>
        <h1 class="text-2xl sm:text-3xl font-black leading-tight">${escapeHtml(r.name)}</h1>
        <p class="text-xs text-gray-300 flex items-center gap-1.5 flex-wrap">
          <i data-lucide="map-pin" class="w-3.5 h-3.5 text-lime"></i> ${escapeHtml(r.place)}
          ${r.custom
            ? `<span class="text-gray-500">·</span><span class="text-lime flex items-center gap-0.5"><i data-lucide="footprints" class="w-3.5 h-3.5"></i> Ruta tuya</span>`
            : r.rating
              ? `<span class="text-gray-500">·</span>
                 <span class="text-sand flex items-center gap-0.5"><i data-lucide="star" class="w-3 h-3 fill-current"></i> ${r.rating.toFixed(1)}</span>
                 <span class="text-gray-500">(${r.reviews})</span>`
              : `<span class="text-gray-500">·</span>
                 <span class="text-mint flex items-center gap-0.5"><i data-lucide="map" class="w-3 h-3"></i> Verificada</span>`}
        </p>
      </div>
    </div>

    <div class="px-5 pt-5 pb-28 space-y-5">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div class="stat-tile"><span class="stat-label">Distancia</span><span class="stat-value num">${fmtDist(r.distance)}</span></div>
        <div class="stat-tile"><span class="stat-label">Desnivel +</span><span class="stat-value num">${fmtElev(r.gain)}</span></div>
        <div class="stat-tile"><span class="stat-label">Duración</span><span class="stat-value num">${fmtDurationShort(r.duration)}</span></div>
        <div class="stat-tile"><span class="stat-label">Tipo</span><span class="stat-value text-sm">${r.type}</span></div>
      </div>

      <div class="card p-4">
        <div class="flex items-center justify-between mb-1">
          <span class="stat-label">Perfil de altitud</span>
          <span class="text-[10px] text-gray-500">${fmtElev(minE)} → ${fmtElev(maxE)}</span>
        </div>
        ${elevationSvg(r.elevation)}
      </div>

      ${(r.puntos && r.puntos.length > 1) ? `
      <p class="text-[10px] text-gray-500 flex items-center gap-1.5 px-1">
        <i data-lucide="info" class="w-3.5 h-3.5 shrink-0"></i>
        ${r.traceSource === "osm"
          ? "Trazo de referencia · OpenStreetMap. Verifica en el terreno y con los guardaparques."
          : "Trazo de la ruta. Verifica en el terreno."}
      </p>
      <button onclick="openRouteMap('${r.id}')" class="w-full bg-forest-card hover:bg-forest-soft border border-forest-border text-gray-200 font-bold py-3 rounded-xl text-xs transition flex items-center justify-center gap-2">
        <i data-lucide="map" class="w-4 h-4 text-lime"></i> Explorar en el mapa
      </button>` : ""}

      <div class="space-y-2">
        <h2 class="text-sm font-extrabold">Sobre la ruta</h2>
        <p class="text-xs text-gray-400 leading-relaxed">${escapeHtml(r.desc || "")}</p>
        ${r.custom && r.author ? `<p class="text-[10px] text-gray-500">Grabada por ${escapeHtml(r.author)} el ${fmtDate(r.createdAt || Date.now())}.</p>` : ""}
      </div>

      <div class="card divide-y divide-forest-border/70">
        <div class="flex items-center gap-3 p-3.5">
          <span class="w-9 h-9 rounded-xl bg-mint/10 text-mint flex items-center justify-center shrink-0"><i data-lucide="droplet" class="w-4 h-4"></i></span>
          <div><p class="text-[10px] uppercase text-gray-500 font-bold">Agua</p><p class="text-xs">${escapeHtml(r.water || "—")}</p></div>
        </div>
        <div class="flex items-center gap-3 p-3.5">
          <span class="w-9 h-9 rounded-xl bg-sand/10 text-sand flex items-center justify-center shrink-0"><i data-lucide="signal" class="w-4 h-4"></i></span>
          <div><p class="text-[10px] uppercase text-gray-500 font-bold">Señal</p><p class="text-xs">${escapeHtml(r.signal || "—")}</p></div>
        </div>
        <div class="flex items-center gap-3 p-3.5">
          <span class="w-9 h-9 rounded-xl bg-lime/10 text-lime flex items-center justify-center shrink-0"><i data-lucide="calendar-days" class="w-4 h-4"></i></span>
          <div><p class="text-[10px] uppercase text-gray-500 font-bold">Mejor época</p><p class="text-xs">${escapeHtml(r.season || "—")}</p></div>
        </div>
      </div>

      ${(r.pois && r.pois.length) ? `
      <div class="space-y-2">
        <h2 class="text-sm font-extrabold">Puntos de interés</h2>
        <div class="space-y-2">
          ${r.pois.map((p) => `
            <div class="flex items-start gap-3">
              <span class="w-8 h-8 rounded-lg bg-forest-card border border-forest-border text-lime flex items-center justify-center shrink-0"><i data-lucide="${p.icon}" class="w-3.5 h-3.5"></i></span>
              <div class="min-w-0"><p class="text-xs font-bold">${escapeHtml(p.name)}</p><p class="text-[11px] text-gray-500">${escapeHtml(p.note)}</p></div>
            </div>`).join("")}
        </div>
      </div>` : ""}

      <div class="space-y-2">
        <h2 class="text-sm font-extrabold">Equipo recomendado</h2>
        <div class="flex flex-wrap gap-1.5">
          ${(r.equipment || []).map((e) => `<span class="text-[11px] bg-forest-card border border-forest-border px-2.5 py-1.5 rounded-lg text-gray-300">${escapeHtml(e)}</span>`).join("")}
        </div>
      </div>

      ${(r.tags || []).length ? `
      <div class="flex flex-wrap gap-1.5">
        ${r.tags.map((t) => `<span class="text-[10px] uppercase tracking-wider font-bold text-gray-500">#${escapeHtml(t)}</span>`).join("")}
      </div>` : ""}
    </div>

    <div class="sticky bottom-0 glass border-t border-forest-border p-4 flex gap-2">
      ${r.custom
        ? `<button onclick="deleteRoute('${r.id}')" class="flex-1 bg-forest-card border border-danger/30 text-danger font-bold py-3 rounded-xl text-xs flex items-center justify-center gap-2">
             <i data-lucide="trash-2" class="w-4 h-4"></i> Eliminar ruta
           </button>`
        : `<button onclick="toggleFav('${r.id}')" id="route-save-btn" class="flex-1 bg-forest-card border border-forest-border text-gray-300 font-bold py-3 rounded-xl text-xs flex items-center justify-center gap-2">
             ${favStarHtml(fav)} <span>${fav ? "Guardada" : "Guardar"}</span>
           </button>`}
      <button onclick="startRoute('${r.id}')" class="flex-[1.4] bg-lime text-forest-base font-extrabold py-3 rounded-xl text-xs flex items-center justify-center gap-2">
        <i data-lucide="play" class="w-4 h-4"></i> Iniciar esta ruta
      </button>
    </div>`;

  $("route-modal").classList.remove("hidden");
  $("route-modal").scrollTop = 0;
  callIcons();
}

function closeRoute() {
  $("route-modal").classList.add("hidden");
}

async function deleteRoute(id) {
  const r = getRoute(id);
  if (!r || !r.custom) return;
  const ok = await confirmAction(
    "¿Eliminar esta ruta?",
    "Se quita de tu catálogo y dejará de sincronizarse. Las salidas ya guardadas en el diario no se borran.",
    "Eliminar"
  );
  if (!ok) return;
  routes = routes.filter((x) => x.id !== id);
  deletedRoutes = [...new Set([...deletedRoutes, String(id)])];
  saveDeletedRoutes();
  saveRoutes();
  favorites.delete(id);
  saveFavorites();
  closeRoute();
  renderAll();
  showToast("Ruta eliminada.");
}

/* ---------- Canjear códigos e importar GPX (V3) ---------- */
function openCanje() {
  $("redeem-input").value = "";
  $("redeem-modal").classList.remove("hidden");
  callIcons();
  setTimeout(() => { const i = $("redeem-input"); if (i) i.focus(); }, 250);
}

function closeCanje() {
  $("redeem-modal").classList.add("hidden");
}

function canjearCodigo() {
  const codigo = ($("redeem-input").value || "").trim().toUpperCase();
  if (!/^TRL-[A-Z0-9-]{2,20}$/.test(codigo)) {
    showToast("Escribe un código válido (TRL-...).");
    return;
  }
  if (!ANDROID) {
    showToast("El canje funciona en la app Android.");
    return;
  }
  closeCanje();
  showToast("Buscando la ruta...");
  try {
    ANDROID.obtenerRutaCompartida(codigo);
  } catch (e) {
    showToast("No se pudo buscar la ruta.");
  }
}

function onRutaCompartida(json) {
  let p = {};
  try { p = JSON.parse(json || "{}"); } catch (e) {}
  const codigo = (p.codigo || "").toUpperCase();

  if (p.ok) {
    let ruta = {};
    try { ruta = JSON.parse(p.rutaJson || "{}"); } catch (e) {}
    if (!ruta || !ruta.name) {
      showToast("La ruta compartida está vacía.");
      return;
    }
    ruta.id = codigo;
    ruta.custom = true;
    ruta.compartida = true;
    ruta.codigo = codigo;
    ruta.codigoEnNube = true;
    if (ruta.puntos) ruta.puntos = ruta.puntos.filter((x) => isFinite(x.lat) && isFinite(x.lon));
    const existe = routes.some((x) => x.id === codigo);
    if (!existe) {
      routes.unshift(ruta);
      saveRoutes();
    }
    renderAll();
    openRoute(codigo);
    showToast(existe ? "Ya tenías esta ruta." : "Ruta añadida a tu catálogo.");
    return;
  }

  /* No está en la nube: ¿es un código de las rutas del catálogo? */
  const muestra = allRoutes().find((r) => codigoDe(r).toUpperCase() === codigo);
  if (muestra) {
    openRoute(muestra.id);
    showToast("Ruta del catálogo de TrailGrip.");
    return;
  }
  showToast("No se encontró ese código.");
}


function rutaDesdeGpx(nombreArchivo, texto) {
  let doc;
  try {
    doc = new DOMParser().parseFromString(texto, "application/xml");
  } catch (e) {
    return null;
  }
  if (doc.getElementsByTagName("parsererror").length) return null;
  let nodos = Array.from(doc.getElementsByTagName("trkpt"));
  if (!nodos.length) nodos = Array.from(doc.getElementsByTagName("rtept"));
  if (!nodos.length) nodos = Array.from(doc.getElementsByTagName("wpt"));
  if (nodos.length < 3) return null;

  const puntos = nodos
    .map((n) => {
      const lat = parseFloat(n.getAttribute("lat"));
      const lon = parseFloat(n.getAttribute("lon"));
      const ele = n.getElementsByTagName("ele")[0];
      const alt = ele ? parseFloat(ele.textContent) : null;
      return { lat: lat, lon: lon, alt: isFinite(alt) ? alt : null, t: 0 };
    })
    .filter((p) => isFinite(p.lat) && isFinite(p.lon));
  if (puntos.length < 3) return null;

  let distancia = 0;
  for (let i = 1; i < puntos.length; i++) {
    distancia += haversine(puntos[i - 1], puntos[i]);
  }
  let gain = 0;
  let suave = null;
  puntos.forEach((p) => {
    if (p.alt == null) return;
    if (suave != null && p.alt - suave > 1.5) gain += p.alt - suave;
    suave = suave == null ? p.alt : suave * 0.75 + p.alt * 0.25;
  });

  const trk = doc.getElementsByTagName("trk")[0];
  const nombreTag = trk && trk.getElementsByTagName("name")[0];
  const nombre = (nombreTag ? nombreTag.textContent : "") || nombreArchivo.replace(/\.gpx$/i, "") || "Ruta importada";
  const km = distancia / 1000;
  const dificultad = km < 6 && gain < 350 ? "Fácil" : gain < 800 ? "Moderada" : "Exigente";

  return {
    id: "u" + Date.now(),
    codigo: null,
    name: nombre,
    place: "Importada (GPX)",
    area: "De otro senderista o app",
    type: "Ida y vuelta",
    difficulty: dificultad,
    distance: Math.round(km * 100) / 100,
    gain: Math.round(gain),
    duration: Math.max(1, Math.round(km * 12)),
    season: "Todo el año",
    water: "Consulta antes de salir",
    signal: "Según la zona",
    custom: true,
    importada: true,
    createdAt: Date.now(),
    author: "Importada",
    desc: "Ruta importada desde un archivo GPX. Revisa la distancia y el desnivel calculados del trazo antes de salir.",
    elevation: muestrear(
      puntos.map((p) => p.alt).filter((v) => v != null),
      12
    ),
    pois: [],
    equipment: ["Calzado con agarre", "Agua según el calor"],
    tags: ["Importada"],
    puntos: muestrearPuntos(puntos, 400)
  };
}

function onGpxImportado(json) {
  let p = {};
  try { p = JSON.parse(json || "{}"); } catch (e) {}
  const ruta = rutaDesdeGpx(p.nombre || "", p.contenido || "");
  if (!ruta) {
    showToast("El archivo no parece un GPX con recorrido.");
    return;
  }
  routes.unshift(ruta);
  saveRoutes();
  renderAll();
  switchTab("routes");
  openRoute(ruta.id);
  showToast("Ruta importada: " + ruta.name);
}

function importarGpx() {
  if (!ANDROID || !ANDROID.importarGpx) {
    showToast("La importación funciona en la app Android.");
    return;
  }
  try {
    ANDROID.importarGpx();
  } catch (e) {
    showToast("No se pudo abrir el selector de archivos.");
  }
}

function toggleFav(id) {
  if (favorites.has(id)) {
    favorites.delete(id);
    showToast("Ruta quitada de favoritas.");
  } else {
    favorites.add(id);
    showToast("Ruta guardada en favoritas.");
  }
  saveFavorites();
  renderAll();

  const fav = favorites.has(id);
  const starBtn = $("route-fav-btn");
  const saveBtn = $("route-save-btn");
  if (starBtn) {
    starBtn.classList.toggle("text-lime", fav);
    starBtn.classList.toggle("text-white/80", !fav);
    starBtn.innerHTML = favStarHtml(fav, true);
  }
  if (saveBtn) {
    saveBtn.innerHTML = `${favStarHtml(fav)} <span>${fav ? "Guardada" : "Guardar"}</span>`;
  }
  callIcons();
}

/* ---------- Diario ---------- */
function renderDiary() {
  const s = statsFromHikes();
  $("diary-count").textContent = `${s.count} ${s.count === 1 ? "salida" : "salidas"}`;
  $("diary-totals").innerHTML = `
    <div class="stat-tile"><span class="stat-label">Total</span><span class="text-base font-extrabold num">${fmtKm(s.km)}</span></div>
    <div class="stat-tile"><span class="stat-label">Desnivel +</span><span class="text-base font-extrabold num">${fmtElev(s.gain)}</span></div>
    <div class="stat-tile"><span class="stat-label">Tiempo</span><span class="text-base font-extrabold num">${s.timeMs >= 3600000 ? Math.round(s.timeMs / 3600000) + " h" : Math.round(s.timeMs / 60000) + " min"}</span></div>`;

  const list = $("diary-list");
  if (!hikes.length) {
    list.innerHTML = `<div class="card p-8 text-center space-y-3">
      <span class="w-14 h-14 rounded-2xl bg-lime/10 text-lime flex items-center justify-center mx-auto"><i data-lucide="footprints" class="w-7 h-7"></i></span>
      <p class="text-sm font-extrabold">Tu diario está esperando</p>
      <p class="text-[11px] text-gray-500 max-w-xs mx-auto">Cada salida que grabes se guarda aquí con sus estadísticas. Funciona sin conexión.</p>
      <button onclick="switchTab('record')" class="bg-lime text-forest-base font-extrabold px-4 py-2.5 rounded-xl text-xs">Grabar mi primera salida</button>
    </div>`;
  } else {
    list.innerHTML = sortedHikes().map((h) => {
      const route = h.routeId ? getRoute(h.routeId) : null;
      return `<article class="card p-4 flex items-center gap-3 cursor-pointer hover:border-lime/40 transition" onclick="openHike(${h.id})">
        <span class="w-11 h-11 rounded-xl bg-lime/10 text-lime flex items-center justify-center shrink-0"><i data-lucide="footprints" class="w-5 h-5"></i></span>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-extrabold truncate">${escapeHtml(h.name)}</p>
          <p class="text-[10px] text-gray-500 truncate">${fmtDate(h.date, true)}${route ? " · " + escapeHtml(route.place) : " · Salida libre"}</p>
          <p class="text-[10px] text-gray-400 mt-0.5">${fmtDist(h.distance)} · +${fmtElev(h.gain)} · ${fmtClock(h.durationMs)}</p>
        </div>
        <i data-lucide="chevron-right" class="w-4 h-4 text-gray-600 shrink-0"></i>
      </article>`;
    }).join("");
  }
  callIcons();
}

function openHike(id) {
  const h = hikes.find((x) => x.id === id);
  if (!h) return;
  const route = h.routeId ? getRoute(h.routeId) : null;
  const pace = h.distance > 0 ? h.durationMs / 1000 / h.distance : 0;
  $("hike-body").innerHTML = `
    <div class="relative bg-forest-base">
      <canvas id="hike-track" class="w-full h-44 block topo"></canvas>
      <div class="absolute inset-0 bg-gradient-to-t from-forest-base/95 via-transparent to-transparent pointer-events-none"></div>
      <button onclick="closeHike()" class="absolute top-2.5 right-2.5 w-8 h-8 rounded-full glass border border-white/15 flex items-center justify-center text-white" aria-label="Cerrar">
        <i data-lucide="x" class="w-4 h-4"></i>
      </button>
      <div class="absolute bottom-3 left-4 right-4 pointer-events-none">
        <p class="text-[9px] font-black uppercase tracking-wider text-lime">${route ? "Ruta" : "Salida libre"}</p>
        <h2 class="text-lg font-black leading-tight">${escapeHtml(h.name)}</h2>
        <p class="text-[10px] text-gray-400">${fmtDate(h.date)}${route ? " · " + escapeHtml(route.place) : ""}</p>
      </div>
    </div>
    <div class="p-5 space-y-4">
      <div class="grid grid-cols-2 gap-2">
        <div class="stat-tile"><span class="stat-label">Distancia</span><span class="stat-value num">${fmtDist(h.distance)}</span></div>
        <div class="stat-tile"><span class="stat-label">Desnivel +</span><span class="stat-value num">${fmtElev(h.gain)}</span></div>
        <div class="stat-tile"><span class="stat-label">Tiempo</span><span class="stat-value num">${fmtClock(h.durationMs)}</span></div>
        <div class="stat-tile"><span class="stat-label">Ritmo medio</span><span class="stat-value num">${fmtPace(pace)}</span></div>
      </div>
      ${h.maxAlt ? `<p class="text-[11px] text-gray-500 flex items-center gap-1.5"><i data-lucide="mountain" class="w-3.5 h-3.5 text-mint"></i> Altitud máxima: ${fmtElev(h.maxAlt)}</p>` : ""}
      <div class="flex gap-2">
        <button onclick="deleteHike(${h.id})" class="bg-danger/10 hover:bg-danger/20 border border-danger/30 text-danger font-bold px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Borrar
        </button>
        <button onclick="closeHike()" class="flex-1 bg-forest-base border border-forest-border text-gray-300 font-bold py-2.5 rounded-xl text-xs">Listo</button>
      </div>
    </div>`;
  $("hike-modal").classList.remove("hidden");
  callIcons();
  requestAnimationFrame(() => drawTrack($("hike-track"), h.points || []));
}

function closeHike() {
  $("hike-modal").classList.add("hidden");
}

async function deleteHike(id) {
  const ok = await confirmAction("¿Borrar esta salida?", "Se eliminará del diario y de las estadísticas de este teléfono. Esta acción no se puede deshacer.", "Borrar");
  if (!ok) return;
  hikes = hikes.filter((h) => h.id !== id);
  deletedHikes = [...new Set([...deletedHikes, String(id)])];
  saveDeletedHikes();
  saveHikes();
  closeHike();
  renderAll();
  showToast("Salida borrada.");
}

/* ---------- Perfil ---------- */
function achievementsFor(s) {
  return [
    { icon: "footprints", label: "Primera salida", ok: s.count >= 1 },
    { icon: "flame", label: "5 salidas", ok: s.count >= 5 },
    { icon: "map", label: "10 salidas", ok: s.count >= 10 },
    { icon: "route", label: "10 km", ok: s.km >= 10 },
    { icon: "globe", label: "50 km", ok: s.km >= 50 },
    { icon: "trending-up", label: "1.000 m", ok: s.gain >= 1000 },
    { icon: "mountain", label: "5.000 m", ok: s.gain >= 5000 },
    { icon: "snowflake", label: "3.000 m alt.", ok: s.maxAlt >= 3000 },
    { icon: "sunrise", label: "Madrugador", ok: s.earliest !== null && s.earliest < 7 },
    { icon: "moon", label: "Nocturno", ok: s.latest !== null && s.latest >= 18 }
  ];
}

function renderProfile() {
  const s = statsFromHikes();
  $("prof-avatar").textContent = initials(profile.name);
  $("account-avatar").textContent = initials(profile.name);
  $("prof-name").textContent = profile.name;
  $("account-name").textContent = profile.name;
  $("prof-mode").textContent =
    typeof currentUser !== "undefined" && currentUser
      ? `Cuenta: ${currentUser.email}`
      : s.count
        ? `Modo local · ${s.count} ${s.count === 1 ? "salida guardada" : "salidas guardadas"} en este teléfono`
        : "Modo local · datos solo en este teléfono";
  $("prof-km").textContent = fmtKm(s.km);
  $("prof-gain").textContent = fmtElev(s.gain);
  $("prof-time").textContent = s.timeMs >= 3600000 ? `${(s.timeMs / 3600000).toFixed(1).replace(".", ",")} h` : `${Math.round(s.timeMs / 60000)} min`;
  $("prof-hikes").textContent = s.count;

  const list = achievementsFor(s);
  const unlocked = list.filter((a) => a.ok).length;
  $("prof-badges").textContent = `${unlocked}/${list.length}`;
  $("achievements").innerHTML = list.map((a) => `
    <div class="rounded-xl border p-2 flex flex-col items-center justify-center gap-1 text-center ${a.ok ? "bg-lime/10 border-lime/30 text-lime" : "bg-forest-base border-forest-border text-gray-600"}" title="${escapeHtml(a.label)}">
      <i data-lucide="${a.ok ? a.icon : "lock"}" class="w-4 h-4"></i>
      <span class="text-[9px] font-bold leading-tight">${escapeHtml(a.label)}</span>
    </div>`).join("");
  if (typeof renderAccountUI === "function") renderAccountUI();
  if (typeof renderZones === "function") renderZones();
  callIcons();
}

/* ---------- Global ---------- */
function renderAll() {
  renderHome();
  renderRoutes();
  renderDiary();
  renderProfile();
  fillRouteSelect();
  applyPrefs();
}
