import { createStandaloneApplication } from './standalone/application.js';
import { installAlfonsoCoreBridge, attachAlfonsoApplication } from './alfonsoCoreBridge.js';
installAlfonsoCoreBridge();
import { startPageLocale } from './i18n/page.js';
import { describeError } from './app/errors.js';
import { t } from './i18n/index.js';
import { PHOTON_SETTING as photonSetting } from './search/photonSetting.js';

/**
 * Credentials the build did not embed. Served at runtime by the deployment's
 * edge API (Director vault or the user's own keys): nothing is bundled in dist/.
 * Any failure or non-JSON answer (e.g. a local server without these routes)
 * leaves the credential empty and the app carries on keyless.
 */
async function fetchRuntimeJson(path) {
  try {
    const response = await fetch(path, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return await response.json();
  } catch {
    return null;
  }
}
async function loadRuntimeCredentials() {
  let cesiumToken = import.meta.env.CESIUM_ION_TOKEN;
  let googleApiKey = import.meta.env.GOOGLE_MAPS_API_KEY;
  const [ion, config] = await Promise.all([
    cesiumToken ? null : fetchRuntimeJson('/api/cesium'),
    googleApiKey ? null : fetchRuntimeJson('/api/runtime-config'),
  ]);
  const clean = (value) => (typeof value === 'string' ? value.trim() : '');
  cesiumToken ||= clean(ion?.token) || clean(config?.cesiumIonToken);
  googleApiKey ||= clean(config?.googleMapsApiKey);
  return { cesiumToken, googleApiKey };
}

// The page's language loads before any view renders: its catalog, then the
// application that renders in it.
const application = startPageLocale(document).then(async () => {
  const { cesiumToken, googleApiKey } = await loadRuntimeCredentials();
  return attachAlfonsoApplication(createStandaloneApplication({
    googleApiKey,
    cesiumToken,
    geospatial:
      photonSetting === undefined
        ? {}
        : { endpoints: { photon: photonSetting } },
    allowQaRegistration: import.meta.env.DEV,
  }));
});

application
  .then((app) => app.start())
  .catch((error) => {
    console.error("God's Eye View initialization failed:", error);
    const loaderStatus = document.querySelector(
      '#loading-screen .loader-status',
    );
    loaderStatus.textContent = t('Error: {message}', {
      message: describeError(error),
    });
    loaderStatus.style.color = '#ff4444';
  });
