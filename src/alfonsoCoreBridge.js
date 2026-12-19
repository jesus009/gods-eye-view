import * as CesiumMod from 'cesium';
/**
 * Alfonso Studio OS <-> God's Eye View Official Core Contract (window.__OJO_CORE__ v1.2.0)
 * - Expone Pinia singleton, CesiumJS Viewer real, flyTo oblicuo centrado y
 *   marcador nativo 3D de Ubicación Real estilo Google Maps (punto azul + aro precisión).
 */
import { watch } from 'vue';
import { applicationPinia } from './ui/vueRuntime.js';

function getCesium() {
  return CesiumMod || window.Cesium;
}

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

// Icono SVG estilo Google Maps (halo suave + borde blanco nítido + núcleo azul)
const USER_DOT_SVG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">' +
  '<defs><radialGradient id="g" cx="50%" cy="50%" r="50%">' +
  '<stop offset="0%" stop-color="#4285F4" stop-opacity="0.45"/>' +
  '<stop offset="70%" stop-color="#4285F4" stop-opacity="0.16"/>' +
  '<stop offset="100%" stop-color="#4285F4" stop-opacity="0"/>' +
  '</radialGradient></defs>' +
  '<circle cx="28" cy="28" r="26" fill="url(#g)"/>' +
  '<circle cx="28" cy="28" r="11.5" fill="#ffffff" fill-opacity="0.98"/>' +
  '<circle cx="28" cy="28" r="8.2" fill="#1A73E8"/>' +
  '<circle cx="25.8" cy="25.6" r="2.2" fill="#93C5FD" fill-opacity="0.85"/>' +
  '</svg>'
);

const USER_NET_SVG = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">' +
  '<defs><radialGradient id="gn" cx="50%" cy="50%" r="50%">' +
  '<stop offset="0%" stop-color="#C5A059" stop-opacity="0.42"/>' +
  '<stop offset="72%" stop-color="#C5A059" stop-opacity="0.14"/>' +
  '<stop offset="100%" stop-color="#C5A059" stop-opacity="0"/>' +
  '</radialGradient></defs>' +
  '<circle cx="28" cy="28" r="26" fill="url(#gn)"/>' +
  '<circle cx="28" cy="28" r="10.5" fill="#ffffff" fill-opacity="0.92"/>' +
  '<circle cx="28" cy="28" r="7.2" fill="#C5A059"/>' +
  '</svg>'
);

let attachedApp = null;
let cachedViewer = null;
let cachedControls = null;
let userLocDataSource = null;
let userDotEntity = null;
let userRingEntity = null;
let clampSeq = 0;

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

  function ensureUserLocLayer(viewer) {
    const C = getCesium();
    if (!viewer || !C || !viewer.dataSources) return null;
    if (userLocDataSource && viewer.dataSources.contains(userLocDataSource)) {
      return userLocDataSource;
    }
    try {
      userLocDataSource = new C.CustomDataSource('alfonso-user-location');
      viewer.dataSources.add(userLocDataSource);
      return userLocDataSource;
    } catch (_) {
      return null;
    }
  }

  function setUserLocationMarker({ lat, lon, accuracyM = 35, source = 'gps', label = 'Tu ubicación' } = {}) {
    const viewer = getViewer();
    const C = getCesium();
    if (!viewer || !C || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return false;
    const ds = ensureUserLocLayer(viewer);
    if (!ds) return false;

    const latN = Number(lat);
    const lonN = Number(lon);
    const isGps = source === 'gps';
    const radiusM = isGps
      ? Math.max(12, Math.min(2500, Number(accuracyM) || 35))
      : Math.max(1200, Math.min(7500, Number(accuracyM) || 3500));
    const ringHex = isGps ? '#4285F4' : '#C5A059';
    const ringAlpha = isGps ? 0.16 : 0.10;
    const outlineAlpha = isGps ? 0.62 : 0.48;
    const dotImg = isGps ? USER_DOT_SVG : USER_NET_SVG;
    const basePos = C.Cartesian3.fromDegrees(lonN, latN, 4);

    if (!userRingEntity) {
      userRingEntity = ds.entities.add({
        id: 'aos-user-loc-ring',
        name: isGps ? 'Precisión GPS' : 'Zona aproximada por red',
        position: basePos,
        ellipse: {
          semiMajorAxis: radiusM,
          semiMinorAxis: radiusM,
          material: C.Color.fromCssColorString(ringHex).withAlpha(ringAlpha),
          outline: true,
          outlineColor: C.Color.fromCssColorString(ringHex).withAlpha(outlineAlpha),
          outlineWidth: 1.5,
          classificationType: C.ClassificationType?.BOTH,
        },
      });
    } else {
      userRingEntity.position = basePos;
      userRingEntity.name = isGps ? 'Precisión GPS' : 'Zona aproximada por red';
      if (userRingEntity.ellipse) {
        userRingEntity.ellipse.semiMajorAxis = radiusM;
        userRingEntity.ellipse.semiMinorAxis = radiusM;
        userRingEntity.ellipse.material = C.Color.fromCssColorString(ringHex).withAlpha(ringAlpha);
        userRingEntity.ellipse.outlineColor = C.Color.fromCssColorString(ringHex).withAlpha(outlineAlpha);
      }
    }

    if (!userDotEntity) {
      userDotEntity = ds.entities.add({
        id: 'aos-user-loc-dot',
        name: label,
        position: basePos,
        billboard: {
          image: dotImg,
          width: 44,
          height: 44,
          verticalOrigin: C.VerticalOrigin.CENTER,
          horizontalOrigin: C.HorizontalOrigin.CENTER,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          scaleByDistance: new C.NearFarScalar(150, 1.05, 8_000_000, 0.58),
        },
      });
    } else {
      userDotEntity.position = basePos;
      userDotEntity.name = label;
      if (userDotEntity.billboard) userDotEntity.billboard.image = dotImg;
    }

    // Ajustar suavemente a la altura real de Google 3D Tiles / terreno sin bloquear
    const seq = ++clampSeq;
    if (typeof viewer.scene?.clampToHeightMostDetailed === 'function') {
      Promise.resolve(viewer.scene.clampToHeightMostDetailed([basePos]))
        .then((clamped) => {
          if (seq !== clampSeq || !userDotEntity || !clamped?.[0]) return;
          userDotEntity.position = clamped[0];
          viewer.scene?.requestRender?.();
        })
        .catch(() => {});
    }

    viewer.scene?.requestRender?.();
    return true;
  }

  function clearUserLocationMarker() {
    const viewer = getViewer();
    try {
      if (userLocDataSource) {
        userLocDataSource.entities.removeAll();
        if (viewer?.dataSources?.contains?.(userLocDataSource)) {
          viewer.dataSources.remove(userLocDataSource, true);
        }
      }
    } catch (_) {}
    userLocDataSource = null;
    userDotEntity = null;
    userRingEntity = null;
    viewer?.scene?.requestRender?.();
  }

  function flyTo({
    lat,
    lon,
    height = 1150,
    headingDeg = 0,
    pitchDeg = -44,
    duration = 2.9,
    onComplete = null,
    onCancel = null,
  } = {}) {
    const viewer = getViewer();
    if (!viewer || !viewer.camera) return false;
    const latN = Number(lat);
    const lonN = Number(lon);
    const altM = Math.max(120, Number(height) || 1150);
    if (!Number.isFinite(latN) || !Number.isFinite(lonN)) return false;

    const C = getCesium();
    const C3 = C?.Cartesian3 || viewer.camera?.positionWC?.constructor;
    if (!C3 || typeof C3.fromDegrees !== 'function') return false;

    const DEG = Math.PI / 180;
    const headingRad = (Number(headingDeg) || 0) * DEG;
    const pitchClamped = Math.max(-89.5, Math.min(-15, Number(pitchDeg) || -44));
    const pitchRad = pitchClamped * DEG;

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
        duration: Math.max(0.4, Number(duration) || 2.9),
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
    version: '1.2.0',
    pinia,
    store: getStore,
    listStores,
    unwrapRef,
    getViewer,
    getControls,
    attachApplication: attachAlfonsoApplication,
    setUserLocationMarker,
    clearUserLocationMarker,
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
