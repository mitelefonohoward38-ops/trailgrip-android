/* TrailGrip · navegación, ajustes y arranque */

const SCREENS = ["home", "routes", "record", "diary", "profile"];
let currentScreen = "home";

function switchTab(name) {
  if (!SCREENS.includes(name)) name = "home";
  currentScreen = name;

  SCREENS.forEach((s) => {
    const section = $("screen-" + s);
    if (section) section.classList.toggle("hidden", s !== name);
  });

  SCREENS.forEach((s) => {
    const btn = $("nav-" + s);
    if (!btn) return;
    const active = s === name;
    btn.classList.toggle("text-lime", active);
    btn.classList.toggle("bg-forest-card", active);
    btn.classList.toggle("border", active);
    btn.classList.toggle("border-forest-border", active);
    btn.classList.toggle("text-gray-400", !active);
    btn.classList.toggle("hover:text-white", !active);
  });

  SCREENS.forEach((s) => {
    const btn = $("mnav-" + s);
    if (btn) btn.classList.toggle("active", s === name);
  });

  if (name === "home") renderHome();
  if (name === "routes") renderRoutes();
  if (name === "diary") renderDiary();
  if (name === "profile") renderProfile();
  if (name === "record") {
    syncRecordUI();
    if (rec.status === "recording" || rec.status === "paused") {
      ensureLiveMap();
      setTimeout(() => {
        if (liveMap) liveMap.invalidateSize();
        updateLiveUI(true);
      }, 250);
    }
  } else if (typeof syncRecordUI === "function") {
    syncRecordUI();
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function boot() {
  applyPrefs();
  renderAll();

  const search = $("route-search");
  if (search) {
    search.addEventListener("input", () => {
      const clear = $("route-search-clear");
      if (clear) clear.classList.toggle("hidden", !search.value);
      renderRoutes();
    });
  }

  const chips = $("diff-chips");
  if (chips) {
    chips.querySelectorAll("button[data-diff]").forEach((btn) => {
      btn.addEventListener("click", () => {
        routeFilter = btn.dataset.diff;
        chips.querySelectorAll("button[data-diff]").forEach((b) => b.classList.toggle("active", b === btn));
        renderRoutes();
      });
    });
  }

  const sort = $("route-sort");
  if (sort) {
    sort.addEventListener("change", () => {
      routeSort = sort.value;
      renderRoutes();
    });
  }

  const unitSeg = $("unit-seg");
  if (unitSeg) {
    unitSeg.querySelectorAll("button[data-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        prefs.units = btn.dataset.unit;
        savePrefs();
        applyPrefs();
        renderAll();
        showToast(prefs.units === "imperial" ? "Unidades en millas y pies." : "Unidades en kilómetros y metros.");
      });
    });
  }

  const textSeg = $("text-seg");
  if (textSeg) {
    textSeg.querySelectorAll("button[data-size]").forEach((btn) => {
      btn.addEventListener("click", () => {
        prefs.text = btn.dataset.size;
        savePrefs();
        applyPrefs();
        showToast("Tamaño de letra actualizado.");
      });
    });
  }

  const start = $("record-start");
  if (start) start.addEventListener("click", () => startRecording());

  const pause = $("record-pause");
  if (pause) pause.addEventListener("click", togglePause);

  const finish = $("record-finish");
  if (finish) finish.addEventListener("click", finishRecording);

  const saveBtn = $("fin-save");
  if (saveBtn) saveBtn.addEventListener("click", saveFinished);

  const finName = $("fin-name");
  if (finName) {
    finName.addEventListener("keydown", (e) => {
      if (e.key === "Enter") saveFinished();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.handleAndroidBack();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && ANDROID && ANDROID.getTrackState) {
      try {
        window.onTrackState(ANDROID.getTrackState());
      } catch (e) {}
    }
    if (!document.hidden && (rec.status === "recording" || rec.status === "paused")) {
      updateLiveUI(true);
    }
  });

  window.handleAndroidBack = function () {
    const gate = $("auth-gate");
    if (gate && !gate.classList.contains("hidden")) return false;

    const map3d = $("map3d-fs");
    if (map3d && !map3d.classList.contains("hidden")) {
      closeMap3D();
      return true;
    }

    const routeMap = $("route-map-fs");
    if (routeMap && !routeMap.classList.contains("hidden")) {
      closeRouteMap();
      return true;
    }

    const confirmModal = $("confirm-modal");
    const shareModal = $("share-modal");
    const hikeModal = $("hike-modal");
    const routeModal = $("route-modal");

    if (confirmModal && !confirmModal.classList.contains("hidden")) {
      resolveConfirm(false);
      return true;
    }
    if (shareModal && !shareModal.classList.contains("hidden")) {
      closeShare();
      return true;
    }
    if (hikeModal && !hikeModal.classList.contains("hidden")) {
      closeHike();
      return true;
    }
    if (routeModal && !routeModal.classList.contains("hidden")) {
      closeRoute();
      return true;
    }
    const mapFs = $("map-fs");
    if (mapFs && !mapFs.classList.contains("hidden")) {
      toggleMapFull();
      return true;
    }
    if (currentScreen !== "home") {
      switchTab("home");
      return true;
    }
    return false;
  };

  switchTab("home");
  callIcons();
  pintarPillsBase();

  if (ANDROID) {
    const ayuda = $("battery-help");
    if (ayuda) ayuda.classList.remove("hidden");
    try {
      window.onTrackState(ANDROID.getTrackState());
    } catch (e) {}
    if (rec.status === "finished") switchTab("record");
  }

  /* Cuenta obligatoria: si el estado de sesión no llega, se muestra igual el
     botón para entrar (nunca se deja la pantalla bloqueada). */
  if (typeof actualizarPuerta === "function") {
    actualizarPuerta();
    setTimeout(() => {
      if (!authResolved) {
        authResolved = true;
        actualizarPuerta();
      }
    }, 3000);
  }
}

document.addEventListener("DOMContentLoaded", boot);
