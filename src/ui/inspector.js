// Right panel: details and settings for the selected item, or the site when nothing is selected.

import { store, on, select, updateSite, selectedItem, setUi, SENSOR_COLORS } from '../state.js';
import { RADAR_MODELS, aiServersNeeded, tiltRecommended } from '../engine/sensors.js';
import { deleteSelected, setTool } from '../map/tools.js';
import { groundAt } from '../coverage.js';
import { $, esc, fmt, ICONS } from './dom.js';

const REASONS = [
  ['terrain', 'Terrain', '#a16207'],
  ['building', 'Buildings', '#64748b'],
  ['vegetation', 'Vegetation', '#4d7c0f'],
  ['fence', 'Fences', '#374151'],
  ['belowBeam', 'Under the beam', '#7c3aed'],
  ['aboveBeam', 'Above the beam', '#0891b2'],
];

export function startInspector() {
  const root = $('#inspector');
  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  root.addEventListener('click', onClick);
  on('selection', render);
  on('results', renderStats);
  on('site', () => { if (!root.contains(document.activeElement) || document.activeElement === root) render(); else renderStats(); });
  render();
}

function render() {
  const root = $('#inspector');
  const item = selectedItem();
  const kind = store.selection?.kind;
  if (!item) {
    root.innerHTML = window.matchMedia('(max-width: 720px)').matches ? '' : sitePanel();
    return;
  }
  root.innerHTML = { sensor: sensorPanel, building: buildingPanel, fence: fencePanel, area: areaPanel }[kind](item);
  renderStats();
}

function head(item, kindLabel, swatch) {
  return `<div class="insp-head">${swatch}
    <div style="flex:1;min-width:0"><input data-f="name" value="${esc(item.name)}" aria-label="Name"><div class="insp-kind">${kindLabel}</div></div>
    <button class="close-btn" data-act="close" title="Close (Esc)">${ICONS.close}</button></div>`;
}

const num = (f, v, unit, attrs = '') =>
  `<div class="unit-input"><input class="input" type="number" data-f="${f}" value="${v ?? ''}" ${attrs}><span>${unit}</span></div>`;

function sensorPanel(s) {
  const isRadar = s.type === 'radar';
  const model = RADAR_MODELS[s.model];
  const ground = groundAt({ lng: s.lon, lat: s.lat });
  const colors = SENSOR_COLORS.map((c) => `<button class="color-dot ${c === s.color ? 'is-active' : ''}" style="--c:${c}" data-color="${c}" aria-label="Color ${c}"></button>`).join('');
  const aim = s.type === 'camera' && (s.panWidthDeg ?? 360) >= 360 ? '' : `
      <div class="field"><label>Azimuth <span class="field-hint">0° = north</span></label>
        <div class="range-row"><input type="range" min="0" max="359" step="1" data-f="azimuthDeg" value="${s.azimuthDeg ?? 0}">${num('azimuthDeg', s.azimuthDeg ?? 0, '°', 'min="0" max="359" step="1"')}</div></div>`;
  return `${head(s, isRadar ? 'Radar' : 'PTZ camera', `<span class="swatch" style="--c:${esc(s.color)}">${ICONS[s.type]}</span>`)}
    <div class="section" id="insp-stats"></div>
    <div class="section">
      <div class="section-title">${isRadar ? 'Model' : 'Lens and limits'}</div>
      ${isRadar ? `
        <div class="field"><select class="select" data-f="model">${Object.keys(RADAR_MODELS).map((m) => `<option ${m === s.model ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
        <div class="specs"><div class="spec"><b>${model.rangeM} m</b><span>Range</span></div><div class="spec"><b>${model.hFovDeg}°</b><span>Horizontal</span></div><div class="spec"><b>${model.vFovDeg}°</b><span>Vertical</span></div></div>
        <div class="field-hint">Range and beam come from the model and cannot be edited.</div>` : `
        <div class="row2">
          <div class="field"><label>Range</label>${num('rangeM', s.rangeM, 'm', 'min="10" step="10"')}</div>
          <div class="field"><label>Pan width</label>${num('panWidthDeg', s.panWidthDeg ?? 360, '°', 'min="10" max="360" step="5"')}</div>
        </div>
        <div class="row2">
          <div class="field"><label>Tilt down limit</label>${num('tiltDownLimitDeg', s.tiltDownLimitDeg ?? 90, '°', 'min="0" max="90"')}</div>
          <div class="field"><label>Tilt up limit</label>${num('tiltUpLimitDeg', s.tiltUpLimitDeg ?? 20, '°', 'min="0" max="90"')}</div>
        </div>
        <div class="note">Lens-specific PTZ values are not documented yet. These are generic limits.</div>`}
    </div>
    <div class="section">
      <div class="section-title">Installation</div>
      <div class="field"><label>Mount height <span class="field-hint">above ground</span></label>${num('mountHeightM', s.mountHeightM, 'm', 'min="0.5" step="0.5"')}
        <div class="field-hint">On a roof, include the building height.</div></div>
      ${aim}${aim ? '<div class="field-hint" style="margin-top:-6px">Or drag the round handle on the map.</div>' : ''}
      ${isRadar ? `
      <div class="field"><label>Tilt <span class="field-hint">degrees below the horizon</span></label>
        <div class="range-row"><input type="range" min="-10" max="45" step="0.5" data-f="tiltDeg" value="${s.tiltDeg ?? 0}">${num('tiltDeg', s.tiltDeg ?? 0, '°', 'min="-10" max="45" step="0.1"')}</div>
        <button class="btn btn-block" data-act="aim">${ICONS.target}Aim beam center at a point</button>
        <div id="tilt-note"></div></div>` : ''}
      <div class="field"><label>Color</label><div class="colors">${colors}</div></div>
      <div class="field-hint">Position ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}${ground != null ? ` · ground ${Math.round(ground)} m above sea level` : ''}. Drag the icon to move.</div>
    </div>
    <div class="section"><div class="actions-row">
      <button class="btn" data-act="probe" style="flex:1">${ICONS.probe}Height profile</button>
      <button class="btn btn-danger" data-act="delete">${ICONS.trash}Delete</button></div></div>`;
}

function buildingPanel(b) {
  const isVeg = b.kind === 'vegetation';
  return `${head(b, isVeg ? 'Vegetation' : 'Building', `<span class="swatch is-shape">${ICONS[isVeg ? 'vegetation' : 'building']}</span>`)}
    <div class="section">
      <div class="field"><label>Type</label><select class="select" data-f="kind"><option value="building" ${!isVeg ? 'selected' : ''}>Building</option><option value="vegetation" ${isVeg ? 'selected' : ''}>Dense vegetation</option></select></div>
      <div class="field"><label>Height <span class="field-hint">above ground</span></label>${num('heightM', b.heightM, 'm', 'min="0.5" step="0.5"')}</div>
      <div class="field-hint">Footprint ${Math.round(ringAreaM2(b.ring)).toLocaleString('en')} m². Drag the corner points to reshape.</div>
      ${isVeg ? '<div class="note">Vegetation blocks fully, like a building. Partial see-through is not modeled.</div>' : ''}
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete</button></div>`;
}

function fencePanel(f) {
  return `${head(f, 'Fence', `<span class="swatch is-shape">${ICONS.fence}</span>`)}
    <div class="section">
      <div class="field"><label>Height <span class="field-hint">above ground</span></label>${num('heightM', f.heightM, 'm', 'min="0.5" step="0.1"')}</div>
      <div class="field-hint">Length ${Math.round(pathLengthM(f.path)).toLocaleString('en')} m. Drag the points to reshape.</div>
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete</button></div>`;
}

function areaPanel(a) {
  const all = !a.sensorIds;
  const checks = store.site.sensors.map((s) => `<label class="check"><input type="checkbox" data-attach="${esc(s.id)}" ${all || a.sensorIds.includes(s.id) ? 'checked' : ''}><span class="reason-dot" style="background:${esc(s.color)}"></span>${esc(s.name)}</label>`).join('');
  return `${head(a, 'Coverage area', `<span class="swatch is-shape">${ICONS.area}</span>`)}
    <div class="section" id="insp-stats"></div>
    <div class="section">
      <div class="section-title">Sensors watching this area</div>
      ${checks ? `<div class="check-list">${checks}</div>` : '<div class="field-hint">No sensors yet.</div>'}
      <div class="field-hint">Area ${fmt.dunam(ringAreaM2(a.ring) / 1000)} dunam · perimeter ${Math.round(pathLengthM([...a.ring, a.ring[0]])).toLocaleString('en')} m.</div>
    </div>
    <div class="section"><button class="btn btn-danger btn-block" data-act="delete">${ICONS.trash}Delete</button></div>`;
}

function sitePanel() {
  const { site } = store;
  const cams = site.sensors.filter((s) => s.type === 'camera').length;
  const radars = site.sensors.length - cams;
  const st = site.settings;
  return `<div class="insp-head"><div style="flex:1"><div style="font-weight:650;font-size:15px">Site settings</div><div class="insp-kind" style="padding:0">Applies to every sensor</div></div></div>
    <div class="section">
      <div class="field"><label>Target height <span class="field-hint">what must be seen</span></label>${num('s.targetHeightM', st.targetHeightM, 'm', 'min="0" max="5" step="0.1"')}
        <div class="field-hint">1.7 m is a standing person. Use about 0.5 m for a crawling person.</div></div>
      <div class="field"><label>Analysis grid</label>
        <select class="select" data-f="s.gridCellM">${[5, 10, 20].map((v) => `<option value="${v}" ${v === st.gridCellM ? 'selected' : ''}>${v} m cells${v === 10 ? ' (recommended)' : ''}</option>`).join('')}</select>
        <div class="field-hint">Terrain data is about 30 m, so finer cells mainly sharpen building and fence shadows.</div></div>
      <div class="field"><label>Cameras per AI server</label>${num('s.camerasPerAiServer', st.camerasPerAiServer, '', 'min="1" step="1"')}</div>
    </div>
    <div class="section">
      <div class="section-title">This site</div>
      <table class="table">
        <tr><td>Radars</td><td class="num">${radars}</td></tr>
        <tr><td>Cameras</td><td class="num">${cams}</td></tr>
        <tr><td>AI servers needed</td><td class="num">${aiServersNeeded(cams, st.camerasPerAiServer)}</td></tr>
        <tr><td>Buildings and vegetation</td><td class="num">${site.buildings.length}</td></tr>
        <tr><td>Fences</td><td class="num">${site.fences.length}</td></tr>
      </table>
    </div>
    <div class="section"><div class="note">Select a sensor or area on the map or in the list to see its coverage. Keyboard: Esc cancels, Delete removes the selection.</div></div>`;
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
      note.innerHTML = tiltRecommended(diff) ? `<div class="note warn" style="margin-top:8px">Ground in range drops ${Math.round(diff)} m below the antenna. Consider tilting the radar down.</div>` : '';
    }
  } else if (sel?.kind === 'area') {
    const st = r?.areaStats?.[sel.id];
    if (!st) { box.innerHTML = '<div class="field-hint">Calculating coverage…</div>'; return; }
    const rows = store.site.sensors.filter((s) => st.perSensor[s.id]).map((s) => {
      const ps = st.perSensor[s.id];
      return `<tr><td><span class="reason-dot" style="background:${esc(s.color)}"></span>${esc(s.name)}</td><td class="num">${fmt.pct(ps.coveragePct)}</td><td class="num" style="color:var(--muted)">${fmt.dunam(ps.blindDunam)}</td></tr>`;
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
    .map(([k, label, color]) => `<tr><td><span class="reason-dot" style="background:${color}"></span>${label}</td><td class="num">${fmt.dunam(st.blindByReasonDunam[k])} dunam</td></tr>`).join('');
  return rows ? `<table class="table"><tr><td style="color:var(--muted)">Blind, by cause</td><td class="num">${fmt.dunam(st.blindDunam)} dunam</td></tr>${rows}</table>` : '<div class="field-hint">No blind zones inside the range.</div>';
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
  for (const other of document.querySelectorAll(`#inspector [data-f="${f}"]`)) if (other !== el) other.value = v;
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

export { setUi };
