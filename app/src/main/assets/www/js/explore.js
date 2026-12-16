/* TrailGrip · explorador de rutas: vista previa del trazo y vuelo animado */

let rmMap = null;
let rmTiles = null;
let rmLine = null;
let rmAvance = null;
let rmCasco = null;
let rmFly = null;
let rmPts = [];
let rmAcum = [];
let rmTotal = 0;
let rmProgreso = 0;
let rmJugando = false;
let rmVelocidad = 1;
let rmSeguir = true;
let rmZoomProgramatico = false;
let rmEmpujon = null;
let rmReenganche = null;
let rmFrame = null;
let rmUltimoTs = 0;
let rmRuta = null;

const RM_DURACION_BASE = 28; // segundos de vuelo a velocidad 1x

function openRouteMap(id) {
  const r = getRoute(id);
  if (!r) return;
  const pts = (r.puntos || []).filter((p) => p && isFinite(p.lat) && isFinite(p.lon));
  if (pts.length < 2) {
    showToast("Esta ruta aún no tiene trazo GPS. Graba una salida para verla en el mapa.");
    return;
  }
  rmRuta = r;
  const nombre = $("rm-nombre");
  const sub = $("rm-sub");
  if (nombre) nombre.textContent = r.name;
  if (sub) sub.textContent = `${fmtDist(r.distance)} · +${fmtElev(r.gain)} · ${r.difficulty}`;
  $("route-map-fs").classList.remove("hidden");
  setTimeout(() => montarMapaRuta(pts), 90);
}

function capaBaseRuta(pts) {
  return capaBase2D(pts);
}

function pinRuta(color, tamano) {
  return L.divIcon({
    className: "",
    html: `<span style="display:block;width:${tamano}px;height:${tamano}px;border-radius:9999px;background:${color};border:2px solid #07110C;box-shadow:0 0 0 3px rgba(255,255,255,.18)"></span>`,
    iconSize: [tamano, tamano],
    iconAnchor: [tamano / 2, tamano / 2]
  });
}

function montarMapaRuta(pts) {
  destruirMapaRuta();
  rmPts = pts;
  rmAcum = [0];
  rmTotal = 0;
  for (let i = 1; i < pts.length; i++) {
    rmTotal += haversine(pts[i - 1], pts[i]);
    rmAcum.push(rmTotal);
  }
  rmProgreso = 0;
  rmJugando = false;
  rmVelocidad = 1;
  rmUltimoTs = 0;

  const el = $("route-map");
  if (!el || typeof L === "undefined") return;
  if (el._leaflet_id !== undefined) delete el._leaflet_id;

  rmMap = L.map(el, {
    zoomControl: false,
    attributionControl: true,
    scrollWheelZoom: true,
    doubleClickZoom: true
  });

  /* Durante el vuelo se puede arrastrar, acercar y mirar alrededor: al hacerlo
     se pausa el seguimiento automático y el trazo sigue avanzando. */
  rmMap.on("dragstart", () => pausarSeguimientoRuta());
  rmMap.on("zoomstart", () => {
    if (!rmZoomProgramatico) pausarSeguimientoRuta();
  });
  rmSeguir = true;
  mostrarBotonSeguirRuta(false);

  /* Igual que en el mapa en vivo: repintar la capa vectorial al terminar cada
     gesto para evitar el desfase entre el trazo y la imagen. */
  rmMap.on("moveend", () => {
    if (!rmTiles || !rmTiles.rerenderTiles) return;
    if (rmEmpujon) clearTimeout(rmEmpujon);
    rmEmpujon = setTimeout(() => {
      if (rmTiles && rmTiles.rerenderTiles) {
        try { rmTiles.rerenderTiles(); } catch (e) {}
      }
    }, 60);
    setTimeout(() => {
      if (rmTiles && rmTiles.rerenderTiles) {
        try { rmTiles.rerenderTiles(); } catch (e) {}
      }
    }, 650);
  });

  const bounds = L.latLngBounds(pts.map((p) => [p.lat, p.lon]));
  rmMap.fitBounds(bounds, { padding: [40, 52], maxZoom: 16 });

  const base = capaBaseRuta(pts);
  rmTiles = base.layer;
  rmTiles.addTo(rmMap);
  const nota = $("rm-nota");
  if (nota) nota.textContent = base.nota;

  rmLine = L.polyline(pts.map((p) => [p.lat, p.lon]), {
    color: "#7C9A6E",
    weight: 5,
    opacity: 0.8,
    lineJoin: "round",
    lineCap: "round"
  }).addTo(rmMap);

  rmCasco = L.polyline(tramoHasta(0), {
    color: "#07110C",
    weight: 8,
    opacity: 0.5,
    lineJoin: "round",
    lineCap: "round"
  }).addTo(rmMap);

  rmAvance = L.polyline(tramoHasta(0), {
    color: "#C6F24E",
    weight: 4.5,
    opacity: 0.95,
    lineJoin: "round",
    lineCap: "round"
  }).addTo(rmMap);

  L.marker([pts[0].lat, pts[0].lon], { icon: pinRuta("#34D399", 14) }).addTo(rmMap);
  const fin = pts[pts.length - 1];
  L.marker([fin.lat, fin.lon], { icon: pinRuta("#F87171", 14) }).addTo(rmMap);
  rmFly = L.marker([pts[0].lat, pts[0].lon], {
    icon: L.divIcon({
      className: "",
      html: '<div class="pin-ubicacion"><div class="pin-flecha"></div></div>',
      iconSize: [0, 0]
    }),
    zIndexOffset: 1000,
    interactive: false
  }).addTo(rmMap);

  /* Google Maps: el primer toque en el mapa pausa el seguimiento (aunque sea
     sin arrastrar) y a los 8 s sin tocar nada se vuelve a enganchar al trazo. */
  const cont = rmMap.getContainer();
  if (!cont.__toquePausa) {
    cont.__toquePausa = true;
    cont.addEventListener(
      "pointerdown",
      () => {
        pausarSeguimientoRuta();
        armarReengancheRuta();
      },
      { passive: true }
    );
  }

  const vel = $("rm-vel");
  if (vel) vel.textContent = "1x";
  const boton3d = $("rm-3d");
  if (boton3d) {
    const disponible = typeof map3dDisponible === "function" && map3dDisponible();
    boton3d.classList.toggle("hidden", !disponible);
  }
  actualizarProgresoRuta();
  actualizarBotonVuelo();

  setTimeout(() => {
    if (rmMap) rmMap.invalidateSize();
    if (rmTiles && rmTiles.rerenderTiles) {
      try { rmTiles.rerenderTiles(); } catch (e) {}
    }
  }, 300);
  setTimeout(() => {
    if (rmTiles && rmTiles.rerenderTiles) {
      try { rmTiles.rerenderTiles(); } catch (e) {}
    }
  }, 1400);
}

function puntoEnRuta(p) {
  if (!rmPts.length) return null;
  if (!rmTotal) return rmPts[0];
  const objetivo = Math.max(0, Math.min(1, p)) * rmTotal;
  let lo = 0;
  let hi = rmAcum.length - 1;
  while (lo < hi) {
    const medio = (lo + hi) >> 1;
    if (rmAcum[medio] < objetivo) lo = medio + 1;
    else hi = medio;
  }
  if (lo === 0) return rmPts[0];
  const a = rmPts[lo - 1];
  const b = rmPts[lo];
  const tramo = rmAcum[lo] - rmAcum[lo - 1] || 1;
  const f = (objetivo - rmAcum[lo - 1]) / tramo;
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
}

/* Devuelve el tramo ya recorrido hasta el progreso p (0..1), para dibujar
   la ruta poco a poco en vez de mostrarla completa desde el inicio. */
function tramoHasta(p) {
  if (!rmPts.length) return [];
  if (!rmTotal || p <= 0) return [[rmPts[0].lat, rmPts[0].lon]];
  const objetivo = Math.max(0, Math.min(1, p)) * rmTotal;
  let lo = 0;
  let hi = rmAcum.length - 1;
  while (lo < hi) {
    const medio = (lo + hi) >> 1;
    if (rmAcum[medio] < objetivo) lo = medio + 1;
    else hi = medio;
  }
  const salida = [];
  for (let i = 0; i < lo; i++) salida.push([rmPts[i].lat, rmPts[i].lon]);
  if (lo > 0) {
    const a = rmPts[lo - 1];
    const b = rmPts[lo];
    const tramo = rmAcum[lo] - rmAcum[lo - 1] || 1;
    const f = (objetivo - rmAcum[lo - 1]) / tramo;
    salida.push([a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f]);
  }
  return salida;
}

function actualizarProgresoRuta() {
  const pos = puntoEnRuta(rmProgreso);
  if (rmFly && pos) {
    rmFly.setLatLng([pos.lat, pos.lon]);
    const el = rmFly.getElement();
    const flecha = el && el.querySelector(".pin-flecha");
    if (flecha) {
      const atras = puntoEnRuta(Math.max(0, rmProgreso - 0.006));
      if (atras) {
        flecha.style.transform =
          "translate(-50%,-100%) rotate(" + Math.round(rumboEntre(atras, pos)) + "deg)";
      }
    }
  }
  if (rmCasco) rmCasco.setLatLngs(tramoHasta(rmProgreso));
  if (rmAvance) rmAvance.setLatLngs(tramoHasta(rmProgreso));
  const pct = Math.round(rmProgreso * 100);
  const barra = $("rm-barra");
  const texto = $("rm-pct");
  if (barra) barra.style.width = pct + "%";
  if (texto) texto.textContent = pct + "%";
}

function actualizarBotonVuelo() {
  const b = $("rm-play");
  if (!b) return;
  b.innerHTML = rmJugando
    ? '<i data-lucide="pause" class="w-4 h-4"></i>'
    : '<i data-lucide="play" class="w-4 h-4"></i>';
  b.setAttribute("aria-label", rmJugando ? "Pausar vuelo" : "Reproducir vuelo");
  callIcons();
}

function enCuadroRuta(pos) {
  if (!rmMap) return true;
  try {
    const punto = rmMap.latLngToContainerPoint([pos.lat, pos.lon]);
    const size = rmMap.getSize();
    return (
      punto.x > size.x * 0.25 &&
      punto.x < size.x * 0.75 &&
      punto.y > size.y * 0.28 &&
      punto.y < size.y * 0.72
    );
  } catch (e) {
    return true;
  }
}

function pausarSeguimientoRuta() {
  if (!rmJugando || !rmSeguir) return;
  rmSeguir = false;
  mostrarBotonSeguirRuta(true);
  armarReengancheRuta();
}

/* Reenganche automático estilo Google Maps: si el usuario deja de tocar el
   mapa 8 s durante el vuelo, la cámara vuelve a engancharse al trazo. */
function armarReengancheRuta() {
  if (rmReenganche) clearTimeout(rmReenganche);
  rmReenganche = setTimeout(() => {
    rmReenganche = null;
    if (!rmMap || !rmJugando || rmSeguir) return;
    rmSeguir = true;
    mostrarBotonSeguirRuta(false);
    const pos = puntoEnRuta(rmProgreso);
    if (pos) rmMap.panTo([pos.lat, pos.lon], { animate: true });
  }, 8000);
}

function rumboEntre(a, b) {
  const rad = Math.PI / 180;
  const dLon = (b.lon - a.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function mostrarBotonSeguirRuta(ver) {
  const b = $("rm-seguir");
  if (b) b.style.display = ver ? "flex" : "none";
  callIcons();
}

function seguirRuta() {
  if (!rmMap) return;
  rmSeguir = true;
  if (rmReenganche) { clearTimeout(rmReenganche); rmReenganche = null; }
  mostrarBotonSeguirRuta(false);
  const pos = puntoEnRuta(rmProgreso);
  if (pos) rmMap.setView([pos.lat, pos.lon], Math.max(rmMap.getZoom(), 15), { animate: true });
}

function pasoVueloRuta(ts) {
  if (!rmJugando || !rmMap) return;
  if (!rmUltimoTs) rmUltimoTs = ts;
  const dt = Math.min(0.12, (ts - rmUltimoTs) / 1000);
  rmUltimoTs = ts;
  rmProgreso += (dt / RM_DURACION_BASE) * rmVelocidad;
  if (rmProgreso >= 1) {
    rmProgreso = 1;
    rmJugando = false;
    actualizarProgresoRuta();
    actualizarBotonVuelo();
    return;
  }
  actualizarProgresoRuta();
  const pos = puntoEnRuta(rmProgreso);
  if (pos && rmSeguir && !enCuadroRuta(pos)) rmMap.panTo([pos.lat, pos.lon], { animate: false });
  rmFrame = requestAnimationFrame(pasoVueloRuta);
}

function toggleVueloRuta() {
  if (!rmMap) return;
  if (rmJugando) {
    rmJugando = false;
    if (rmFrame) cancelAnimationFrame(rmFrame);
    rmFrame = null;
    actualizarBotonVuelo();
    return;
  }
  if (rmProgreso >= 1) rmProgreso = 0;
  rmJugando = true;
  rmSeguir = true;
  mostrarBotonSeguirRuta(false);
  if (rmReenganche) { clearTimeout(rmReenganche); rmReenganche = null; }
  rmUltimoTs = 0;
  /* Solo al arrancar desde el principio se ajusta el zoom: si el usuario ya
     estaba mirando el mapa, no se le resetea la vista. */
  if (rmProgreso === 0 && rmMap.getZoom() < 15) {
    rmZoomProgramatico = true;
    rmMap.setZoom(15);
    setTimeout(() => { rmZoomProgramatico = false; }, 400);
  }
  actualizarBotonVuelo();
  rmFrame = requestAnimationFrame(pasoVueloRuta);
}

function reiniciarVueloRuta() {
  if (!rmMap) return;
  rmJugando = false;
  if (rmFrame) cancelAnimationFrame(rmFrame);
  rmFrame = null;
  if (rmReenganche) { clearTimeout(rmReenganche); rmReenganche = null; }
  rmProgreso = 0;
  rmUltimoTs = 0;
  rmSeguir = true;
  mostrarBotonSeguirRuta(false);
  actualizarProgresoRuta();
  actualizarBotonVuelo();
  if (rmPts.length) {
    const bounds = L.latLngBounds(rmPts.map((p) => [p.lat, p.lon]));
    rmZoomProgramatico = true;
    rmMap.fitBounds(bounds, { padding: [40, 52], maxZoom: 16 });
    setTimeout(() => { rmZoomProgramatico = false; }, 400);
  }
}

function cambiarVelocidadRuta() {
  rmVelocidad = rmVelocidad === 1 ? 2 : rmVelocidad === 2 ? 4 : 1;
  const vel = $("rm-vel");
  if (vel) vel.textContent = rmVelocidad + "x";
}

function destruirMapaRuta() {
  if (rmReenganche) { clearTimeout(rmReenganche); rmReenganche = null; }
  if (rmMap) {
    try { rmMap.stop(); } catch (e) {}
    try { rmMap.remove(); } catch (e) {}
  }
  rmMap = null;
  rmTiles = null;
  rmLine = null;
  rmAvance = null;
  rmCasco = null;
  rmFly = null;
  const el = $("route-map");
  if (el && el._leaflet_id !== undefined) delete el._leaflet_id;
}

function closeRouteMap() {
  rmJugando = false;
  if (rmFrame) cancelAnimationFrame(rmFrame);
  rmFrame = null;
  destruirMapaRuta();
  $("route-map-fs").classList.add("hidden");
}
