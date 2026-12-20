// File actions from the Site section: new, open, save, import, demo. Also their dialogs.

import { store } from '../state.js';
import { map, flyToSite } from '../map/mapView.js';
import { downloadSite, openSiteFile, newSite, readShapes, addShapes } from '../io/siteFile.js';
import { loadDemoSite } from '../demo.js';
import { $, esc, toast } from './dom.js';

export function startFileActions() {
  $('#openInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const site = await openSiteFile(file);
      flyToSite(site);
      toast(`Opened “${site.name}”`);
    } catch (err) {
      toast(err.message || 'Could not open that file.');
    }
  });
  $('#importInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) importFlow(file);
  });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  });
}

/** Run one of the Site section's file actions. */
export function fileAction(act) {
  if (act === 'save') save();
  if (act === 'open') $('#openInput').click();
  if (act === 'import') $('#importInput').click();
  if (act === 'new') askNew();
  if (act === 'demo') askNew(true);
}

function save() {
  const c = map.getCenter();
  downloadSite(store.site, { center: [c.lng, c.lat], zoom: map.getZoom() });
  toast('Site file downloaded');
}

function askNew(demoFirst = false) {
  const dlg = $('#importDialog');
  dlg.innerHTML = `<form method="dialog">
    <div class="dialog-body"><h2 class="dialog-title">${demoFirst ? 'Load the demo site?' : 'Start a new site?'}</h2>
      <div>The current site stays in your downloads only if you saved it. Start empty, or load the demo site.</div></div>
    <div class="dialog-foot"><button class="btn" value="cancel">Cancel</button>${demoFirst ? '<button class="btn" value="new">New empty site</button><button class="btn-primary" value="demo">Load demo site</button>' : '<button class="btn" value="demo">Load demo site</button><button class="btn-primary" value="new">New empty site</button>'}</div>
  </form>`;
  dlg.onclose = async () => {
    if (dlg.returnValue === 'new') { newSite(); toast('New site. Add a radar to start.'); }
    if (dlg.returnValue === 'demo') { const site = await loadDemoSite(); flyToSite(site); }
  };
  dlg.showModal();
}

async function importFlow(file) {
  let shapes;
  try {
    shapes = await readShapes(file);
  } catch (err) {
    toast(`Could not read ${file.name}: ${err.message}`);
    return;
  }
  const { polygons, lines, points } = shapes;
  if (!polygons.length && !lines.length && !points.length) { toast('No shapes found in that file.'); return; }
  const dlg = $('#importDialog');
  dlg.innerHTML = `<form method="dialog">
    <div class="dialog-body"><h2 class="dialog-title">Import ${esc(file.name)}</h2>
      <div class="field-hint">Found ${polygons.length} polygon${polygons.length === 1 ? '' : 's'}, ${lines.length} line${lines.length === 1 ? '' : 's'} and ${points.length} point${points.length === 1 ? '' : 's'}.</div>
      ${polygons.length ? `<div class="field"><label>Import polygons as</label><select class="select" name="polys">
        <option value="building">Buildings</option><option value="vegetation">Dense vegetation</option><option value="area">Coverage areas</option></select></div>` : ''}
      ${lines.length ? '<div class="field-hint">Lines become fences (2.5 m unless the file has a height).</div>' : ''}
      ${points.length ? '<label class="check"><input type="checkbox" name="points" checked> Import points as radars (SR500, 4 m)</label>' : ''}
    </div>
    <div class="dialog-foot"><button class="btn" value="cancel">Cancel</button><button class="btn-primary" value="ok">Import</button></div>
  </form>`;
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    const form = dlg.querySelector('form');
    addShapes(shapes, { polygonsAs: form.polys?.value ?? 'building', pointsAsRadars: !!form.points?.checked });
    const all = [...polygons.flatMap((p) => p.ring), ...lines.flatMap((l) => l.path), ...points.map((p) => p.lonLat)];
    if (all.length) {
      const lons = all.map((c) => c[0]);
      const lats = all.map((c) => c[1]);
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 100, maxZoom: 17 });
    }
    toast('Imported');
  };
  dlg.showModal();
}
