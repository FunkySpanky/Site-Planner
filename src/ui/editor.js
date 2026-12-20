// Edit form docked at the bottom of the left panel: fields and coverage numbers for the
// selected sensor, building, fence or area, or the site settings.

import { store, on, select, updateSite, selectedItem, SENSOR_COLORS } from '../state.js';
import { RADAR_MODELS, aiServersNeeded, tiltRecommended } from '../engine/sensors.js';
import { deleteSelected, setTool } from '../map/tools.js';
import { toggleSensorView } from '../map/sensorView.js';
import { groundAt } from '../coverage.js';
import { $, esc, fmt, ICONS } from './dom.js';

const REASONS = [
  ['terrain', 'Terrain'],
  ['building', 'Buildings'],
  ['vegetation', 'Vegetation'],
  ['fence', 'Fences'],
  ['belowBeam', 'Under the beam'],
  ['aboveBeam', 'Above the beam'],
];

export function startEditor() {
  const root = $('#editor');
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  root.addEventListener('click', onClick);
  on('selection', render);
  on('results', renderStats);
  on('ui', (patch) => { if (patch && 'sensorView' in patch) render(); });
  on('site', () => { if (!root.contains(document.activeElement) || document.activeElement === root) render(); else renderStats(); });
  render();
}

function render() {
  const root = $('#editor');
  const kind = store.selection?.kind;
  if (kind === 'site') {
    root.hidden = false;
    root.innerHTML = sitePanel();
    return;
  }
  const item = selectedItem();
  if (!item) { root.hidden = true; root.innerHTML = ''; return; }
  root.hidden = false;
  root.innerHTML = { sensor: sensorPanel, building: buildingPanel, fence: fencePanel, area: areaPanel }[kind](item);
  renderStats();
}

function head(item, kindLabel, icon, color) {
  return `<div class="ed-head">
    <div class="ed-mode">Edit ${esc(kindLabel)}<span class="sp"></span><button class="close-btn" data-act="close" title="Done (Esc)">${ICONS.close}</button></div>
    <div class="ed-name"><span class="ic" ${color ? `style="--c:${esc(color)}"` : ''}>${ICONS[icon]}</span><input class="input" data-f="name" value="${esc(item.name)}" aria-label="Name"></div>
  </div>`;
}

const num = (f, v, unit, attrs = '') =>
  `<div class="unit-input"><input class="input" type="number" data-f="${f}" value="${v ?? ''}" ${attrs}><span>${unit}</span></div>`;

function sensorPanel(s) {
  const isRadar = s.type === 'radar';
  const model = RADAR_MODELS[s.model];
  const ground = groundAt({ lng: s.lon, lat: s.lat });
  const viewing = store.ui.sensorView?.sensorId === s.id;
  const colors = SENSOR_COLORS.map((c) => `<button class="color-dot ${c === s.color ? 'is-active' : ''}" style="--c:${c}" data-color="${c}" aria-label="Color ${c}"></button>`).join('');
  const aim = s.type === 'camera' && (s.panWidthDeg ?? 360) >= 360 ? '' : `
      <div class="field"><label>Azimuth</label>
        <div class="range-row"><input type="range" min="0" max="359" step="1" data-f="azimuthDeg" value="${s.azimuthDeg ?? 0}">${num('azimuthDeg', s.azimuthDeg ?? 0, '°', 'min="0" max="359" step="1"')}</div></div>
      <div class="field-hint">0° is north. You can also drag the round handle on the map.</div>`;
  return `${head(s, isRadar ? 'Radar' : 'Camera', s.type, s.color)}
    <div class="section">
      <div class="actions-row">
        <button class="${viewing ? 'btn-primary' : 'btn'}" data-act="view">${ICONS.eye}${viewing ? 'Back to map' : 'View from sensor'}</button>
        <button class="btn" data-act="probe">${ICONS.probe}Profile</button>
      </div>
    </div>
    <div class="section" id="insp-stats"></div>
    <div class="section">
      <div class="section-title">${isRadar ? 'Sensor properties' : 'Lens and limits'}</div>
      ${isRadar ? `
        <div class="field"><label>Model</label><select class="select" data-f="model">${Object.keys(RADAR_MODELS).map((m) => `<option ${m === s.model ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        <div class="specs"><div class="spec"><b>${model.rangeM} m</b><span>Range</span></div><div class="spec"><b>${model.hFovDeg}°</b><span>Horizontal</span></div><div class="spec"><b>${model.vFovDeg}°</b><span>Vertical</span></div></div>
        <div class="field-hint">Range and beam come from the model.</div>` : `
        <div class="field"><label>Range</label>${num('rangeM', s.rangeM, 'Meter', 'min="10" step="10"')}</div>
        <div class="field"><label>Pan width</label>${num('panWidthDeg', s.panWidthDeg ?? 360, '°', 'min="10" max="360" step="5"')}</div>
        <div class="field"><label>Tilt down limit</label>${num('tiltDownLimitDeg', s.tiltDownLimitDeg ?? 90, '°', 'min="0" max="90"')}</div>
        <div class="field"><label>Tilt up limit</label>${num('tiltUpLimitDeg', s.tiltUpLimitDeg ?? 20, '°', 'min="0" max="90"')}</div>
        <div class="note">Lens-specific PTZ values are not documented yet. These are generic limits.</div>`}
      <div class="field"><label>Color</label><div class="colors">${colors}</div></div>
    </div>
    <div class="section">
      <div class="section-title">Installation</div>
      <div class="field"><label>Height</label>${num('mountHeightM', s.mountHeightM, 'Meter', 'min="0.5" step="0.5"')}</div>
      <div class="field-hint">Above ground. On a roof, include the building height.</div>
      ${aim}
      ${isRadar ? `
      <div class="field"><label>Tilt</label>
        <div class="range-row"><input type="range" min="-10" max="45" step="0.5" data-f="tiltDeg" value="${s.tiltDeg ?? 0}">${num('tiltDeg', s.tiltDeg ?? 0, '°', 'min="-10" max="45" step="0.1"')}</div></div>
      <div class="field-hint">Degrees below the horizon. 0 is level.</div>
      <button class="btn btn-block" data-act="aim">${ICONS.target}Aim beam center at a point</button>
      <div id="tilt-note"></div>` : ''}
      <div class="field-hint">Position ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}${ground != null ? ` · ground ${Math.round(ground)} m above sea level` : ''}. Drag the icon to move.</div>
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete ${isRadar ? 'radar' : 'camera'}</button></div>`;
}

function buildingPanel(b) {
  const isVeg = b.kind === 'vegetation';
  return `${head(b, isVeg ? 'Vegetation' : 'Building', isVeg ? 'vegetation' : 'building', isVeg ? '#7fb069' : '#9aa3ad')}
    <div class="section">
      <div class="field"><label>Type</label><select class="select" data-f="kind"><option value="building" ${!isVeg ? 'selected' : ''}>Building</option><option value="vegetation" ${isVeg ? 'selected' : ''}>Trees / bushes</option></select></div>
      <div class="field"><label>Height</label>${num('heightM', b.heightM, 'Meter', 'min="0.5" step="0.5"')}</div>
      <div class="field-hint">Footprint ${Math.round(ringAreaM2(b.ring)).toLocaleString('en')} m². Drag the corner points on the map to reshape.</div>
      ${isVeg ? `<div class="note">${b.heightM < 3 ? 'Under 3 m it is drawn as bushes.' : 'Drawn as trees in 3D, at this height.'} Vegetation blocks line of sight fully, like a wall of this height. Seeing partly through foliage is not modeled.</div>` : ''}
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete</button></div>`;
}

function fencePanel(f) {
  return `${head(f, 'Fence', 'fence', '#c8a26a')}
    <div class="section">
      <div class="field"><label>Height</label>${num('heightM', f.heightM, 'Meter', 'min="0.5" step="0.1"')}</div>
      <div class="field-hint">Length ${Math.round(pathLengthM(f.path)).toLocaleString('en')} m, ${f.path.length} points.</div>
      <div class="note">A fence is a line you draw point by point. It blocks the view of anything close behind it, up to its height. Drag the square points on the map to reshape it.</div>
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete</button></div>`;
}

function areaPanel(a) {
  const all = !a.sensorIds;
  const checks = store.site.sensors.map((s) => `<label class="check"><input type="checkbox" data-attach="${esc(s.id)}" ${all || a.sensorIds.includes(s.id) ? 'checked' : ''}><span class="reason-dot" style="background:${esc(s.color)}"></span>${esc(s.name)}</label>`).join('');
  return `${head(a, 'Area', 'area', '#e3e5e7')}
    <div class="section" id="insp-stats"></div>
    <div class="section">
      <div class="section-title">Sensors watching this area</div>
      ${checks ? `<div class="check-list">${checks}</div>` : '<div class="field-hint">No sensors yet.</div>'}
      <div class="field-hint">Area ${fmt.dunam(ringAreaM2(a.ring) / 1000)} dunam · perimeter ${Math.round(pathLengthM([...a.ring, a.ring[0]])).toLocaleString('en')} m. The outline is used as the perimeter.</div>
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete</button></div>`;
}

function sitePanel() {
  const { site } = store;
  const cams = site.sensors.filter((s) => s.type === 'camera').length;
  const radars = site.sensors.length - cams;
  const st = site.settings;
  return `<div class="ed-head"><div class="ed-mode">Site settings<span class="sp"></span><button class="close-btn" data-act="close" title="Done (Esc)">${ICONS.close}</button></div></div>
    <div class="section">
      <div class="field"><label>Target height</label>${num('s.targetHeightM', st.targetHeightM, 'Meter', 'min="0" max="5" step="0.1"')}</div>
      <div class="field-hint">What must be seen. 1.7 m is a standing person, about 0.5 m a crawling one.</div>
      <div class="field"><label>Analysis grid</label>
        <select class="select" data-f="s.gridCellM">${[5, 10, 20].map((v) => `<option value="${v}" ${v === st.gridCellM ? 'selected' : ''}>${v} m cells${v === 10 ? ' (recommended)' : ''}</option>`).join('')}</select></div>
      <div class="field-hint">Terrain data is about 30 m, so finer cells mainly sharpen building and fence shadows.</div>
      <div class="field"><label>Cameras per AI server</label>${num('s.camerasPerAiServer', st.camerasPerAiServer, '', 'min="1" step="1"')}</div>
    </div>
    <div class="section">
      <table class="table">
        <tr><td>Radars</td><td class="num">${radars}</td></tr>
        <tr><td>Cameras</td><td class="num">${cams}</td></tr>
        <tr><td>AI servers needed</td><td class="num">${aiServersNeeded(cams, st.camerasPerAiServer)}</td></tr>
      </table>
    </div>`;
}

function renderStats() {
  const box = $('#insp-stats');
  if (!box) return;
  const sel = store.selection;
  const r = store.results;
  if (sel?.kind === 'sensor') {
    const st = r?.sensorStats?.[sel.id];
    const s = selectedItem();
    if (!st || !s) { box.innerHTML = '<div class="field-hint">Calculating coverage…</div>'; return; }
    box.innerHTML = `<div class="section-title">Coverage</div>
      <div class="stat-big"><span class="v">${fmt.pct(st.coveragePct)}</span><span class="l">of ${fmt.dunam(st.inRangeDunam)} dunam in range is seen</span></div>
      <div class="bar" style="--c:${esc(s.color)}"><i style="width:${Math.min(100, st.coveragePct)}%"></i></div>
      ${blindTable(st)}`;
    const note = $('#tilt-note');
    if (note && s.type === 'radar') {
      const diff = s.mountHeightM + st.antennaGroundM - st.minGroundM;
      note.innerHTML = tiltRecommended(diff) ? `<div class="note warn">Ground in range drops ${Math.round(diff)} m below the antenna. Consider tilting the radar down.</div>` : '';
    }
  } else if (sel?.kind === 'area') {
    const st = r?.areaStats?.[sel.id];
    if (!st) { box.innerHTML = '<div class="field-hint">Calculating coverage…</div>'; return; }
    const rows = store.site.sensors.filter((s) => st.perSensor[s.id]).map((s) => {
      const ps = st.perSensor[s.id];
      return `<tr><td><span class="reason-dot" style="background:${esc(s.color)}"></span>${esc(s.name)}</td><td class="num">${fmt.pct(ps.coveragePct)}</td><td class="num" style="color:var(--p-muted)">${fmt.dunam(ps.blindDunam)}</td></tr>`;
    }).join('');
    box.innerHTML = `<div class="section-title">Coverage of this area</div>
      <div class="stat-big"><span class="v">${fmt.pct(st.combined.coveragePct)}</span><span class="l">seen by at least one sensor</span></div>
      <div class="bar"><i style="width:${Math.min(100, st.combined.coveragePct)}%"></i></div>
      <table class="table">
        <tr><td>Dead area</td><td class="num">${fmt.dunam(st.combined.deadDunam)} dunam</td></tr>
        <tr><td>Perimeter seen</td><td class="num">${fmt.pct(st.perimeter.coveragePct)}</td></tr>
        <tr><td>Perimeter not seen</td><td class="num">${fmt.m(st.perimeter.uncoveredM)}</td></tr>
      </table>
      ${rows ? `<div class="section-title" style="margin-top:4px">Per sensor <span style="float:right;text-transform:none;letter-spacing:0">seen · blind dunam</span></div><table class="table">${rows}</table>` : ''}`;
  }
}

function blindTable(st) {
  const rows = REASONS.filter(([k]) => st.blindByReasonDunam[k] > 0.05)
    .map(([k, label]) => `<tr><td style="padding-left:10px">${label}</td><td class="num">${fmt.dunam(st.blindByReasonDunam[k])} dunam</td></tr>`).join('');
  return rows ? `<table class="table"><tr><td style="color:var(--p-muted)">Blind, by cause</td><td class="num">${fmt.dunam(st.blindDunam)} dunam</td></tr>${rows}</table>` : '<div class="field-hint">No blind zones inside the range.</div>';
}

function onInput(e) {
  const el = e.target;
  const f = el.dataset.f;
  if (el.dataset.attach) return toggleAttach(el.dataset.attach, el.checked);
  if (!f) return;
  const isNum = el.type === 'number' || el.type === 'range' || f === 's.gridCellM';
  let v = isNum ? Number(el.value) : el.value;
  if (isNum && (el.value === '' || Number.isNaN(v))) return;
  if (e.type === 'input' && el.tagName === 'SELECT') return;

  if (f.startsWith('s.')) {
    updateSite((site) => { site.settings[f.slice(2)] = v; });
    return;
  }
  const item = selectedItem();
  if (!item) return;
  if (f === 'azimuthDeg') v = ((Math.round(v) % 360) + 360) % 360;
  updateSite(() => { item[f] = v; });
  // Keep the paired slider and number box in step.
  for (const other of document.querySelectorAll(`#editor [data-f="${f}"]`)) if (other !== el) other.value = v;
  if (f === 'model' || f === 'kind' || f === 'panWidthDeg') render();
}

function toggleAttach(sensorId, checked) {
  const area = selectedItem();
  updateSite((site) => {
    const ids = area.sensorIds ?? site.sensors.map((s) => s.id);
    const next = checked ? [...new Set([...ids, sensorId])] : ids.filter((id) => id !== sensorId);
    area.sensorIds = next.length === site.sensors.length ? null : next;
  });
}

function onClick(e) {
  const t = e.target.closest('[data-act],[data-color]');
  if (!t) return;
  if (t.dataset.color) {
    const item = selectedItem();
    updateSite(() => { item.color = t.dataset.color; });
    render();
    return;
  }
  const act = t.dataset.act;
  if (act === 'close') select(null);
  if (act === 'delete') deleteSelected();
  if (act === 'aim') setTool('aim');
  if (act === 'probe') setTool('probe');
  if (act === 'view') toggleSensorView(store.selection.id);
}

function ringAreaM2(ring) {
  if (!ring?.length) return 0;
  const lat0 = ring[0][1];
  const kx = 111195 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 111195;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
  return Math.abs(a / 2);
}

function pathLengthM(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const kx = 111195 * Math.cos((path[i][1] * Math.PI) / 180);
    total += Math.hypot((path[i][0] - path[i - 1][0]) * kx, (path[i][1] - path[i - 1][1]) * 111195);
  }
  return total;
}

