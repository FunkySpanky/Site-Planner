// Things floating over the map: tool bar, tool hint, layer switches, summary card,
// assumptions line and the height-profile panel.

import { store, on, setUi, setLayers, findItem } from '../state.js';
import { setTool, TOOL_HINTS, clearProbe } from '../map/tools.js';
import { DEM_LABEL } from '../map/dem.js';
import { $, esc, fmt, ICONS } from './dom.js';

const TOOLS = [
  ['place-radar', 'radar', 'Add radar'],
  ['place-camera', 'camera', 'Add camera'],
  null,
  ['draw-building', 'building', 'Draw building'],
  ['draw-vegetation', 'vegetation', 'Draw dense vegetation'],
  ['draw-fence', 'fence', 'Draw fence'],
  ['draw-area', 'area', 'Draw coverage area'],
  null,
  ['probe', 'probe', 'Height profile'],
];

const LAYERS = [
  ['coverage', 'Seen (line of sight)', 'linear-gradient(135deg,#2f6fed 50%,#e5793b 50%)'],
  ['notSeen', 'Not seen by any sensor', '#e5484d'],
  ['blindPerSensor', 'Blind zones per sensor', 'repeating-linear-gradient(135deg,#2f6fed 0 2px,transparent 2px 5px)'],
  ['ranges', 'Nominal range outline', 'transparent;border:1.5px dashed #6b7280'],
  ['hillshade', 'Terrain shading', 'linear-gradient(135deg,#fff,#8a8f96)'],
  ['beams', 'Radar beams (3D)', 'rgba(47,111,237,.25);border:1.5px solid #2f6fed'],
];

export function startOverlays() {
  renderToolbar();
  $('#toolbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (b) setTool(b.dataset.tool);
  });
  $('#toolHint').addEventListener('click', (e) => { if (e.target.closest('button')) setUi({ tool: null }); });
  startLayers();
  $('#profile').addEventListener('click', (e) => { if (e.target.closest('[data-act=close-profile]')) clearProbe(); });

  on('ui', () => { renderToolbar(); renderHint(); });
  on('results', () => { renderSummary(); renderAssumptions(); });
  on('site', () => { renderSummary(); renderAssumptions(); });
  on('selection', renderSummary);
  on('profile', renderProfile);
  window.addEventListener('resize', () => store.profile && renderProfile());
  renderHint();
  renderSummary();
  renderAssumptions();
}

function renderToolbar() {
  $('#toolbar').innerHTML = TOOLS.map((t) => (t
    ? `<button class="tool ${store.ui.tool === t[0] ? 'is-active' : ''}" data-tool="${t[0]}" data-tip="${t[2]}" aria-label="${t[2]}" aria-pressed="${store.ui.tool === t[0]}">${ICONS[t[1]]}</button>`
    : '<span class="tool-sep"></span>')).join('');
}

function renderHint() {
  const el = $('#toolHint');
  const hint = TOOL_HINTS[store.ui.tool];
  el.hidden = !hint;
  if (hint) el.innerHTML = `<span>${hint}</span><button type="button">Cancel</button>`;
}

function startLayers() {
  const root = $('#layers');
  root.innerHTML = `<button class="layers-btn" aria-expanded="false">${ICONS.layers}<span>Layers</span></button><div class="layers-pop" hidden></div>`;
  const btn = root.querySelector('.layers-btn');
  const pop = root.querySelector('.layers-pop');
  const render = () => {
    pop.innerHTML = LAYERS.map(([k, label, chip]) => `<label class="toggle"><input type="checkbox" data-layer="${k}" ${store.ui.layers[k] ? 'checked' : ''}><span class="sw"></span><span class="lbl">${label}</span><span class="legend-chip" style="background:${chip}"></span></label>`).join('');
  };
  btn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    btn.setAttribute('aria-expanded', String(!pop.hidden));
    render();
  });
  pop.addEventListener('change', (e) => {
    const k = e.target.dataset.layer;
    if (k) setLayers({ [k]: e.target.checked });
  });
  document.addEventListener('click', (e) => { if (!root.contains(e.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
}

function renderSummary() {
  const el = $('#summary');
  const r = store.results;
  if (!r || store.profile) { el.hidden = true; return; }
  const sel = store.selection;
  const area = (sel?.kind === 'area' ? findItem('area', sel.id) : null) ?? store.site.areas.find((a) => r.areaStats[a.id]);
  const st = area ? r.areaStats[area.id] : null;
  el.hidden = false;
  if (st) {
    el.innerHTML = `<div class="summary-head"><span class="summary-title">${esc(area.name)}</span></div>
      <div class="kpis">
        <div><div class="kpi-value">${fmt.pct(st.combined.coveragePct)}</div><div class="kpi-label">Area seen</div></div>
        <div><div class="kpi-value">${fmt.dunam(st.combined.deadDunam)}<small>dunam</small></div><div class="kpi-label">Dead area</div></div>
        <div><div class="kpi-value">${fmt.pct(st.perimeter.coveragePct)}</div><div class="kpi-label">Perimeter seen</div></div>
      </div>`;
  } else {
    el.innerHTML = `<div class="summary-head"><span class="summary-title">All sensors, inside their range</span></div>
      <div class="kpis" style="grid-template-columns:repeat(2,auto)">
        <div><div class="kpi-value">${fmt.pct(r.overall.coveragePct)}</div><div class="kpi-label">Seen</div></div>
        <div><div class="kpi-value">${fmt.dunam(r.overall.deadDunam)}<small>dunam</small></div><div class="kpi-label">Not seen</div></div>
      </div>`;
  }
}

function renderAssumptions() {
  const { site } = store;
  const heights = site.sensors.map((s) => s.mountHeightM);
  const hText = heights.length ? (Math.min(...heights) === Math.max(...heights) ? `${heights[0]} m` : `${Math.min(...heights)}–${Math.max(...heights)} m`) : '–';
  $('#assumptions').innerHTML = `<span class="pill">Planning aid, not a performance guarantee</span>
    <span>Target height <b>${site.settings.targetHeightM} m</b></span>
    <span>Install heights <b>${hText}</b> above ground</span>
    <span>Terrain <b>${DEM_LABEL}</b></span>
    <span>Grid <b>${site.settings.gridCellM} m</b></span>
    <span>Earth curvature <b>k = 4/3</b></span>`;
}

function renderProfile() {
  const el = $('#profile');
  const p = store.profile;
  if (!p) { el.hidden = true; renderSummary(); return; }
  const sensor = findItem('sensor', p.sensorId);
  const d = p.data;
  el.hidden = false;
  $('#summary').hidden = true;
  const verdict = d.blocker
    ? `<span class="verdict bad">Blocked by ${d.blocker.type} at ${Math.round(d.blocker.distanceM)} m</span>`
    : '<span class="verdict ok">Clear line of sight</span>';
  el.innerHTML = `<div class="profile-head"><div class="profile-title">Height profile from ${esc(sensor?.name ?? 'sensor')} ${verdict}
      <span class="field-hint">${fmt.m(d.totalM)} · target ${store.site.settings.targetHeightM} m tall</span></div>
      <button class="close-btn" data-act="close-profile" title="Close">${ICONS.close}</button></div>
    ${profileSvg(d, sensor?.color ?? '#2f6fed', el.clientWidth - 28)}`;
}

function profileSvg(d, color, width) {
  const W = Math.max(280, width);
  const H = 170;
  const pad = { l: 44, r: 12, t: 10, b: 22 };
  const heights = [...d.points.flatMap((p) => [p.apparentGroundM, p.rayM]), ...d.crossings.map((c) => c.topM)];
  let lo = Math.min(...heights);
  let hi = Math.max(...heights);
  const span = Math.max(10, hi - lo);
  lo -= span * 0.08;
  hi += span * 0.12;
  const x = (m) => pad.l + (m / d.totalM) * (W - pad.l - pad.r);
  const y = (h) => pad.t + (1 - (h - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ground = d.points.map((p) => `${x(p.distanceM).toFixed(1)},${y(p.apparentGroundM).toFixed(1)}`).join(' ');
  const groundArea = `${x(0)},${H - pad.b} ${ground} ${x(d.totalM)},${H - pad.b}`;
  const bd = d.blocker?.distanceM;
  const rayEnd = (m) => d.antennaM + (d.targetM - d.antennaM) * (m / d.totalM);
  const ticks = niceTicks(lo, hi, 4).map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#eef0f3"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10.5" fill="#6b7280">${v}</text>`).join('');
  const xt = niceTicks(0, d.totalM, 5).filter((v) => v <= d.totalM).map((v) => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle" font-size="10.5" fill="#6b7280">${v} m</text>`).join('');
  const obstacles = d.crossings.map((c) => `<line x1="${x(c.distanceM)}" x2="${x(c.distanceM)}" y1="${y(c.topM - (c.type === 'fence' ? 2.5 : 0))}" y2="${y(c.topM)}" stroke="${c.type === 'vegetation' ? '#4d7c0f' : '#475569'}" stroke-width="${c.type === 'fence' ? 2 : 4}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Height profile">
    ${ticks}
    <polygon points="${groundArea}" fill="#e9e4d8"/>
    <polyline points="${ground}" fill="none" stroke="#a89f8a" stroke-width="1.5"/>
    ${obstacles}
    ${bd != null
      ? `<line x1="${x(0)}" y1="${y(d.antennaM)}" x2="${x(bd)}" y2="${y(rayEnd(bd))}" stroke="${color}" stroke-width="2.2"/>
         <line x1="${x(bd)}" y1="${y(rayEnd(bd))}" x2="${x(d.totalM)}" y2="${y(d.targetM)}" stroke="#e5484d" stroke-width="2" stroke-dasharray="5 4"/>
         <circle cx="${x(bd)}" cy="${y(d.blocker.topM)}" r="5" fill="#e5484d" stroke="#fff" stroke-width="2"/>`
      : `<line x1="${x(0)}" y1="${y(d.antennaM)}" x2="${x(d.totalM)}" y2="${y(d.targetM)}" stroke="${color}" stroke-width="2.2"/>`}
    <circle cx="${x(0)}" cy="${y(d.antennaM)}" r="5" fill="${color}" stroke="#fff" stroke-width="2"/>
    <rect x="${x(d.totalM) - 3}" y="${y(d.targetM)}" width="6" height="${Math.max(2, y(d.targetM - store.site.settings.targetHeightM) - y(d.targetM))}" rx="2" fill="#111827"/>
    ${xt}
    <text x="${pad.l}" y="${pad.t + 2}" font-size="10.5" fill="#9ca3af" dy="8"> m above sea level · ground includes Earth curvature</text>
  </svg>`;
}

function niceTicks(lo, hi, count) {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Math.round(v));
  return out;
}
