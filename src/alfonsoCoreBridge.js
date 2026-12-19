/**
 * Alfonso Studio OS <-> God's Eye View Official Core Contract (window.__OJO_CORE__)
 * Archivo aislado en C:\dev\AlfonsoOjoDeDios\src\alfonsoCoreBridge.js
 * - Expone acceso directo al Pinia singleton, CesiumJS Viewer, estilos, mapa base,
 *   paneles, historias y cockpit sin hacking de DOM ni inspeccion de __vue_app__.
 * - Mantiene el 99.9% del codigo upstream intacto para merges limpios desde GitHub.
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
  return Boolean(obj && obj.scene && obj.camera && obj.camera.positionWC);
}

export function installAlfonsoCoreBridge() {
  if (typeof window === 'undefined') return null;
  if (window.__OJO_CORE__?.__installed) return window.__OJO_CORE__;

  const pinia = applicationPinia();
  let cachedViewer = null;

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
    for (const cand of [window.__aosCesiumViewer, window.__gevViewer, window.gevViewer, window.viewer]) {
      if (isCesiumViewerLike(cand) && !cand.isDestroyed?.()) {
        cachedViewer = cand;
        return cand;
      }
    }
    try {
      for (const st of pinia?._s?.values?.() || []) {
        if (!st || typeof st !== 'object') continue;
        for (const k of ['viewer', 'cesiumViewer', 'globeViewer', 'mapViewer']) {
          if (isCesiumViewerLike(st[k]) && !st[k].isDestroyed?.()) {
            cachedViewer = st[k];
            return st[k];
          }
        }
      }
    } catch (_) {}
    return null;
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
    version: '1.0.0',
    pinia,
    store: getStore,
    listStores,
    unwrapRef,
    getViewer,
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
