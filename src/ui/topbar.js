// Top bar: site name, status, 2D/3D switch, file actions. Also the import and new-site dialogs.

import { store, on, setUi, updateSite } from '../state.js';
import { map, flyToSite } from '../map/mapView.js';
import { downloadSite, openSiteFile, newSite, readShapes, addShapes } from '../io/siteFile.js';
import { loadDemoSite } from '../demo.js';
import { $, esc, toast } from './dom.js';

export function startTopbar() {
  const name = $('#siteName');
  name.addEventListener('input', () => updateSite((s) => { s.name = name.value || 'Untitled site'; }));
  on('site', () => { if (document.activeElement !== name) name.value = store.site.name; });
  name.value = store.site.name;

  on('ui', renderStatus);
  renderStatus();

  document.querySelector('.segmented').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) setUi({ view3d: b.dataset.view === '3d' });
  });
  on('ui', () => {
    for (const b of document.querySelectorAll('.segmented [data-view]')) b.classList.toggle('is-active', (b.dataset.view === '3d') === store.ui.view3d);
  });

  document.querySelector('.top-actions').addEventListener('click', (e) => {
    const act = e.target.closest('[data-action]')?.dataset.action;
    if (act === 'save') save();
    if (act === 'open') $('#openInput').click();
    if (act === 'import') $('#importInput').click();
    if (act === 'new') askNew();
  });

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

function renderStatus() {
  const el = $('#status');
  const s = store.ui.status;
  el.textContent = s || 'Saved in this browser';
  el.classList.toggle('is-busy', /…$/.test(s));
}

function save() {
  const c = map.getCenter();
  downloadSite(store.site, { center: [c.lng, c.lat], zoom: map.getZoom() });
  toast('Site file downloaded');
}

function askNew() {
  const dlg = $('#importDialog');
  dlg.innerHTML = `<form method="dialog">
    <div class="dialog-body"><h2 class="dialog-title">Start a new site?</h2>
      <div>The current site stays in your downloads only if you saved it. Start empty, or load the demo site.</div></div>
    <div class="dialog-foot"><button class="btn" value="cancel">Cancel</button><button class="btn" value="demo">Load demo site</button><button class="btn-primary" value="new">New empty site</button></div>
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
