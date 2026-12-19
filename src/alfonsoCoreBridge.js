/**
 * Alfonso Studio OS <-> God's Eye View Official Core Contract (window.__OJO_CORE__)
 * Archivo aislado en C:\dev\AlfonsoOjoDeDios\src\alfonsoCoreBridge.js
 */
import { watch } from 'vue';
import { applicationPinia } from './ui/vueRuntime.js';

function unwrapRef(val) {
  if (val && typeof val === 'object' && 'value' in val && ('__v_isRef' in val || Object.keys(val).length <= 3)) {
    return val.value;
  }
  return val;
}

function isCesiumViewerLike(obj) {
  return Boolean(
    obj &&
    typeof obj === 'object' &&
    obj.scene &&
    obj.camera &&
    typeof obj.camera.flyTo === 'function' &&
    obj.camera.positionWC
  );
}

function extractViewerFromObject(root, depth = 0, seen = new Set()) {
  if (!root || typeof root !== 'object' || depth > 3 || seen.has(root)) return null;
  if (isCesiumViewerLike(root)) return root;
  seen.add(root);
  const priorityKeys = ['viewer', 'cesiumViewer', 'globeViewer', 'mapViewer', '_viewer', 'scene', 'controls', 'renderer'];
  for (const k of priorityKeys) {
    try {
      const val = root[k];
      if (isCesiumViewerLike(val)) return val;
    } catch (_) {}
  }
  for (const k of priorityKeys) {
    try {
      const val = root[k];
      if (val && typeof val === 'object' && !seen.has(val)) {
        const hit = extractViewerFromObject(val, depth + 1, seen);
        if (hit) return hit;
      }
    } catch (_) {}
  }
  try {
    for (const val of Object.values(root)) {
      if (val && typeof val === 'object' && !seen.has(val)) {
        const hit = extractViewerFromObject(val, depth + 1, seen);
        if (hit) return hit;
      }
    }
  } catch (_) {}
  return null;
}

let attachedApp = null;
let cachedViewer = null;
let cachedControls = null;

export function attachAlfonsoApplication(app) {
  if (!app || typeof app !== 'object') return app;
  attachedApp = app;

  const syncFromApp = () => {
    try {
      const comps = typeof app.getComponents === 'function' ? app.getComponents() : null;
      if (!comps) return;
      if (comps.controls) cachedControls = comps.controls;
      const v = extractViewerFromObject(comps.scene) || extractViewerFromObject(comps.controls) || extractViewerFromObject(comps);
      if (isCesiumViewerLike(v) && !v.isDestroyed?.()) {
        cachedViewer = v;
        try { window.__aosCesiumViewer = v; } catch (_) {}
        try { window.dispatchEvent(new CustomEvent('ojo:viewer-ready', { detail: { ready: true } })); } catch (_) {}
      }
    } catch (_) {}
  };

  syncFromApp();
  try {
    if (typeof app.subscribe === 'function') {
      app.subscribe(() => syncFromApp());
    }
  } catch (_) {}
  let tries = 0;
  const iv = setInterval(() => {
    syncFromApp();
    if (cachedViewer || ++tries > 80) clearInterval(iv);
  }, 150);

  return app;
}

export function installAlfonsoCoreBridge() {
  if (typeof window === 'undefined') return null;
  if (window.__OJO_CORE__?.__installed) return window.__OJO_CORE__;

  const pinia = applicationPinia();

  function getStore(id) {
    try {
      return pinia?._s?.get?.(id) || null;
    } catch (_) {
      return null;
    }
  }

  function listStores() {
    try {
      return pinia?._s ? Array.from(pinia._s.keys()) : [];
    } catch (_) {
      return [];
    }
  }

  function getViewer() {
    if (isCesiumViewerLike(cachedViewer) && !cachedViewer.isDestroyed?.()) {
      return cachedViewer;
    }
    if (attachedApp && typeof attachedApp.getComponents === 'function') {
      try {
        const comps = attachedApp.getComponents();
        const v = extractViewerFromObject(comps?.scene) || extractViewerFromObject(comps?.controls) || extractViewerFromObject(comps);
        if (isCesiumViewerLike(v) && !v.isDestroyed?.()) {
          cachedViewer = v;
          try { window.__aosCesiumViewer = v; } catch (_) {}
          return v;
        }
      } catch (_) {}
    }
    for (const cand of [window.__aosCesiumViewer, window.__gevViewer, window.gevViewer, window.viewer]) {
      if (isCesiumViewerLike(cand) && !cand.isDestroyed?.()) {
        cachedViewer = cand;
        return cand;
      }
    }
    return null;
  }

  function getControls() {
    if (cachedControls) return cachedControls;
    try {
      const comps = attachedApp?.getComponents?.();
      if (comps?.controls) {
        cachedControls = comps.controls;
        return cachedControls;
      }
    } catch (_) {}
    return null;
  }

  function stopAutoMotion() {
    const ctrl = getControls();
    try { ctrl?.orbitController?.stop?.(); } catch (_) {}
    try { ctrl?._locationNavigation?.orbitController?.stop?.(); } catch (_) {}
    try { ctrl?._locationNavigation?.services?.interruptGlobeRotation?.('user-location'); } catch (_) {}
    try { ctrl?._locationNavigation?.services?.interruptCameraMotion?.('user-location'); } catch (_) {}
    try { ctrl?.interruptCameraMotion?.('user-location'); } catch (_) {}
  }

  function flyTo({
    lat,
    lon,
    height = 1400,
    headingDeg = 0,
    pitchDeg = -42,
    duration = 3.0,
    onComplete = null,
    onCancel = null,
  } = {}) {
    const viewer = getViewer();
    if (!viewer || !viewer.camera) return false;
    const latN = Number(lat);
    const lonN = Number(lon);
    const altM = Math.max(120, Number(height) || 1400);
    if (!Number.isFinite(latN) || !Number.isFinite(lonN)) return false;

    const C3 = window.Cesium?.Cartesian3 || viewer.camera?.positionWC?.constructor;
    if (!C3 || typeof C3.fromDegrees !== 'function') return false;

    const DEG = Math.PI / 180;
    const headingRad = (Number(headingDeg) || 0) * DEG;
    const pitchClamped = Math.max(-89.5, Math.min(-15, Number(pitchDeg) || -42));
    const pitchRad = pitchClamped * DEG;

    // Compensar desplazamiento horizontal segun pitch oblicuo para que (lat, lon) quede al centro de pantalla
    const rawOffsetM = Math.abs(pitchClamped) < 88 ? altM / Math.tan(Math.abs(pitchRad)) : 0;
    const groundOffsetM = Math.min(rawOffsetM, 42000);
    const latOffDeg = (groundOffsetM / 111320) * Math.cos(headingRad);
    const lonScale = 111320 * Math.max(0.15, Math.cos(latN * DEG));
    const lonOffDeg = (groundOffsetM / lonScale) * Math.sin(headingRad);

    const camLat = Math.max(-89.5, Math.min(89.5, latN - latOffDeg));
    const camLon = lonN - lonOffDeg;
    const destination = C3.fromDegrees(camLon, camLat, altM);

    try {
      stopAutoMotion();
      viewer.camera.cancelFlight?.();
      viewer.camera.flyTo({
        destination,
        orientation: { heading: headingRad, pitch: pitchRad, roll: 0 },
        duration: Math.max(0.4, Number(duration) || 3.0),
        complete: () => { try { onComplete?.(); } catch (_) {} },
        cancel: () => { try { onCancel?.(); } catch (_) {} },
      });
      viewer.scene?.requestRender?.();
      return true;
    } catch (_) {
      return false;
    }
  }

  function getCameraPose() {
    const viewer = getViewer();
    if (!viewer || !viewer.camera) return null;
    try {
      const carto = viewer.camera.positionCartographic;
      if (!carto) return null;
      const RAD2DEG = 180 / Math.PI;
      return {
        lat: carto.latitude * RAD2DEG,
        lon: carto.longitude * RAD2DEG,
        heightM: carto.height,
        headingDeg: viewer.camera.heading * RAD2DEG,
        pitchDeg: viewer.camera.pitch * RAD2DEG,
      };
    } catch (_) {
      return null;
    }
  }

  function watchStore(storeId, getter, callback, options = {}) {
    const startWatch = (st) => {
      try {
        return watch(() => getter(st), callback, { immediate: Boolean(options.immediate) });
      } catch (_) {
        return () => {};
      }
    };
    const existing = getStore(storeId);
    if (existing) return startWatch(existing);

    let stopInner = null;
    let cancelled = false;
    let tries = 0;
    const poll = setInterval(() => {
      if (cancelled) { clearInterval(poll); return; }
      const st = getStore(storeId);
      if (st) {
        clearInterval(poll);
        stopInner = startWatch(st);
      } else if (++tries > 80) {
        clearInterval(poll);
      }
    }, 150);

    return () => {
      cancelled = true;
      clearInterval(poll);
      try { stopInner?.(); } catch (_) {}
    };
  }

  const core = {
    __installed: true,
    version: '1.1.0',
    pinia,
    store: getStore,
    listStores,
    unwrapRef,
    getViewer,
    getControls,
    attachApplication: attachAlfonsoApplication,
    flyTo,
    getCameraPose,
    watchStore,
    stores: {
      get display() { return getStore('gev-display'); },
      get panels() { return getStore('gev-panels'); },
      get cockpit() { return getStore('gev-cockpit'); },
      get stories() { return getStore('stories'); },
      get context() { return getStore('gev-context'); },
      get hud() { return getStore('gev-hud'); },
      get omnibar() { return getStore('gev-omnibar'); },
      get globeActions() { return getStore('gev-globe-actions'); },
      get worldTime() { return getStore('gev-world-time'); },
      get bhoteKoshi() { return getStore('gev-bhote-koshi-panel'); },
      get scenes() { return getStore('gev-scenes'); },
      get radio() { return getStore('gev-radio'); },
      get voice() { return getStore('gev-voice'); },
      get entityCard() { return getStore('gev-entity-card'); },
    },
    styles: {
      getActive() {
        const st = getStore('gev-display');
        const obj = st ? unwrapRef(st.style) : null;
        return {
          name: String(obj?.name || 'normal').toLowerCase(),
          label: String(obj?.label || 'NORMAL'),
        };
      },
      set(name) {
        const st = getStore('gev-display');
        if (st && typeof st.act === 'function') {
          st.act('setStyle', String(name || 'normal'));
          return true;
        }
        return false;
      },
    },
    basemap: {
      getState() {
        const st = getStore('gev-display');
        const mapSource = st ? unwrapRef(st.mapSource) : null;
        const mapLayers = st ? unwrapRef(st.mapLayers) : null;
        return {
          statusText: String(mapSource?.status?.text || ''),
          chips: Array.isArray(mapSource?.chips) ? mapSource.chips : [],
          layers: Array.isArray(mapLayers) ? mapLayers : [],
        };
      },
      select(id) {
        const st = getStore('gev-display');
        const controls = st ? unwrapRef(st.mapSourceControls) : null;
        if (controls && typeof controls.select === 'function') {
          return Promise.resolve(controls.select(id));
        }
        return Promise.resolve(false);
      },
    },
    panels: {
      getSides() {
        const st = getStore('gev-panels');
        return st?.sides || { left: [], right: [] };
      },
      openPanelId(side) {
        const st = getStore('gev-panels');
        return typeof st?.openPanelId === 'function' ? st.openPanelId(side) : null;
      },
      isOpen(id) {
        const st = getStore('gev-panels');
        return typeof st?.isOpen === 'function' ? Boolean(st.isOpen(id)) : false;
      },
    },
    stories: {
      getStore: () => getStore('stories'),
      getMode: () => String(getStore('stories')?.mode || 'closed'),
      isOpen: () => {
        const m = getStore('stories')?.mode;
        return Boolean(m && m !== 'closed');
      },
    },
    cockpit: {
      getStore: () => getStore('gev-cockpit'),
      isActive: () => document.body.classList.contains('cockpit-mode'),
      exit() {
        const btn = document.getElementById('map-view-switch');
        if (btn) { btn.click(); return true; }
        return false;
      },
    },
  };

  window.__OJO_CORE__ = core;
  try {
    window.dispatchEvent(new CustomEvent('ojo:core-ready', { detail: { version: core.version } }));
  } catch (_) {}
  return core;
}
