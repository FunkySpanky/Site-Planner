// Entry point: wires the store, map, worker and panels together.

import { store, replaceSite } from './state.js';
import { createMap, flyToSite, map } from './map/mapView.js';
import { startTools } from './map/tools.js';
import { startSensorMarkers } from './map/sensorMarkers.js';
import { startCoverage } from './coverage.js';
import { startAutosave, loadAutosave } from './io/siteFile.js';
import { loadDemoSite } from './demo.js';
import { startSensorView } from './map/sensorView.js';
import { startFileActions } from './ui/fileActions.js';
import { startPanel } from './ui/panel.js';
import { startEditor } from './ui/editor.js';
import { startOverlays } from './ui/overlays.js';

async function boot() {
  const saved = loadAutosave();
  if (saved) replaceSite(saved);
  else await loadDemoSite().catch((err) => console.warn('Demo site not loaded', err));

  createMap(document.getElementById('map'));
  startFileActions();
  startPanel();
  startEditor();
  startOverlays();
  startSensorView();
  startAutosave();

  map.on('load', () => {
    startTools();
    startSensorMarkers();
    startCoverage();
    flyToSite(store.site);
  });

  // For debugging in the browser console.
  window.sitePlanner = { store, map };
}

boot();
