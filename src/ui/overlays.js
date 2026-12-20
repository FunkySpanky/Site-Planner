// Things floating over the map: the square map buttons, tool hint, "view from sensor" bar,
// layer list, current-site box, assumptions line and the height-profile panel.

import { store, on, setUi, setLayers, findItem } from '../state.js';
import { setTool, TOOL_HINTS, clearProbe } from '../map/tools.js';
import { map, flyToSite } from '../map/mapView.js';
import { exitSensorView, turnSensorView, setSensorViewLevel, VIEW_LEVELS } from '../map/sensorView.js';
import { SEEN_ALL, BLIND_ALL, SEEN_FOCUS, BLIND_FOCUS } from '../map/coverageImage.js';
import { DEM_LABEL } from '../map/dem.js';
import { $, esc, fmt, ICONS } from './dom.js';

export function startOverlays() {
  renderButtons();
  $('#mapButtons').addEventListener('click', onButton);
  $('#toolHint').addEventListener('click', (e) => { if (e.target.closest('button')) setUi({ tool: null }); });
  $('#sensorView').addEventListener('click', onSensorViewClick);
  startLayers();
  $('#profile').addEventListener('click', (e) => { if (e.target.closest('[data-act=close-profile]')) clearProbe(); });

  on('ui', () => { renderButtons(); renderHint(); renderSensorView(); });
  map.on('rotate', () => {
    const c = $('#mapButtons [data-act=north] span');
    if (c) c.style.transform = `rotate(${-map.getBearing()}deg)`;
  });
  on('results', () => { renderSiteBox(); renderAssumptions(); });
  on('site', () => { renderSiteBox(); renderAssumptions(); renderSensorView(); });
  on('selection', renderSiteBox);
  on('profile', renderProfile);
  window.addEventListener('resize', () => store.profile && renderProfile());
  renderHint();
  renderSiteBox();
  renderAssumptions();
}

// ---------- square map buttons, top left ----------

function renderButtons() {
  const { view3d, tool } = store.ui;
  const b = (act, icon, tip, active = false) => `<button class="mbtn ${active ? 'is-active' : ''}" data-act="${act}" data-tip="${tip}" aria-label="${tip}">${icon}</button>`;
  $('#mapButtons').innerHTML = [
    b('panel', ICONS.menu, 'Show or hide the site panel'),
    b('home', ICONS.home, 'Zoom to the site'),
    b('view', view3d ? '2D' : '3D', view3d ? 'Back to 2D' : 'Show in 3D'),
    b('probe', ICONS.probe, 'Height profile from the selected sensor', tool === 'probe'),
    '<span class="mbtn-gap"></span>',
    b('zoom-in', ICONS.plus, 'Zoom in'),
    b('zoom-out', ICONS.minus, 'Zoom out'),
    b('north', `<span style="display:grid;transform:rotate(${-map?.getBearing?.() || 0}deg)">${ICONS.compass}</span>`, 'Reset to north'),
  ].join('');
}

function onButton(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'panel') {
    const panel = $('#panel');
    if (window.matchMedia('(max-width: 720px)').matches) panel.classList.toggle('is-collapsed');
    else { panel.hidden = !panel.hidden; map.resize(); }
  }
  if (act === 'home') { exitSensorView(); flyToSite({ ...store.site, view: null }, true); }
  if (act === 'view') { if (store.ui.sensorView) exitSensorView(); setUi({ view3d: !store.ui.view3d }); }
  if (act === 'probe') setTool('probe');
  if (act === 'zoom-in') map.zoomIn();
  if (act === 'zoom-out') map.zoomOut();
  if (act === 'north') map.easeTo({ bearing: 0, pitch: store.ui.view3d ? map.getPitch() : 0 });
}

function renderHint() {
  const el = $('#toolHint');
  const hint = TOOL_HINTS[store.ui.tool];
  el.hidden = !hint;
  if (hint) el.innerHTML = `<span>${hint}</span><button type="button">Cancel</button>`;
}

// ---------- "view from sensor" bar ----------

function renderSensorView() {
  const el = $('#sensorView');
  const sv = store.ui.sensorView;
  const s = sv && findItem('sensor', sv.sensorId);
  if (!s || store.ui.tool) { el.hidden = true; return; }
  const facing = (((s.azimuthDeg ?? 0) + sv.turnDeg) % 360 + 360) % 360;
  el.hidden = false;
  el.innerHTML = `<span><span class="sv-title">View from ${esc(s.name)}</span>
      <span class="sv-sub">· facing ${Math.round(facing)}°</span></span>
    <span class="sv-turn">${VIEW_LEVELS.map((lv, i) => `<button data-level="${i}" class="${i === sv.level ? 'is-on' : ''}">${lv.label}</button>`).join('')}</span>
    <span class="sv-legend"><span><i style="background:${SEEN_FOCUS}"></i>Seen</span><span><i style="background:${BLIND_FOCUS}"></i>Not seen</span></span>
    <span class="sv-turn"><button data-turn="-20" aria-label="Look left">${ICONS.arrowLeft}</button><button data-turn="20" aria-label="Look right">${ICONS.arrowRight}</button></span>
    <button data-act="exit">Back to map</button>`;
  for (const svg of el.querySelectorAll('svg')) Object.assign(svg.style, { width: '14px', height: '14px', fill: 'none', stroke: 'currentColor', strokeWidth: '2.5', verticalAlign: '-2px' });
}

function onSensorViewClick(e) {
  const t = e.target.closest('[data-turn],[data-act],[data-level]');
  if (!t) return;
  if (t.dataset.level) setSensorViewLevel(Number(t.dataset.level));
  if (t.dataset.turn) turnSensorView(Number(t.dataset.turn));
  if (t.dataset.act === 'exit') exitSensorView();
}

// ---------- layer list, top right ----------

const LAYER_GROUPS = [
  ['Coverage', [
    ['coverage', 'Seen by a sensor', SEEN_ALL],
    ['notSeen', 'Not seen (blind zones)', BLIND_ALL],
    ['colorBySensor', 'Color coverage by sensor', 'linear-gradient(90deg,#2f6fed 50%,#e5793b 50%)'],
    ['blindPerSensor', 'Hatch blind zones per sensor', 'repeating-linear-gradient(135deg,#9aa3ad 0 2px,transparent 2px 5px)'],
    ['ranges', 'Sensor range outline', 'transparent;border:1.5px solid #9aa3ad'],
    ['beams', 'Selected radar beam (3D)', 'rgba(255,255,255,.3);border:1px solid #fff'],
  ]],
  ['Map', [
    ['hillshade', 'Terrain shading', 'linear-gradient(135deg,#fff,#6c7075)'],
  ]],
];

function startLayers() {
  const root = $('#layers');
  root.innerHTML = `<button class="mbtn layers-btn" aria-expanded="false" aria-label="Layers" data-tip="">${ICONS.layers}</button><div class="layers-pop" hidden></div>`;
  const btn = root.querySelector('.layers-btn');
  const pop = root.querySelector('.layers-pop');
  const render = () => {
    pop.innerHTML = LAYER_GROUPS.map(([group, items]) => `<div class="group">${group}</div>${items.map(([k, label, chip]) =>
      `<label class="lyr"><input type="checkbox" data-layer="${k}" ${store.ui.layers[k] ? 'checked' : ''}><span class="lbl">${label}</span><span class="legend-chip" style="background:${chip}"></span></label>`).join('')}`).join('');
  };
  btn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    btn.setAttribute('aria-expanded', String(!pop.hidden));
    btn.classList.toggle('is-active', !pop.hidden);
    render();
  });
  pop.addEventListener('change', (e) => {
    const k = e.target.dataset.layer;
    if (k) setLayers({ [k]: e.target.checked });
  });
  document.addEventListener('click', (e) => {
    if (!root.contains(e.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('is-active'); }
  });
}

// ---------- "current site" box, bottom left ----------

function renderSiteBox() {
  const el = $('#siteBox');
  const { site } = store;
  const r = store.results;
  const when = new Date(site.updatedAt);
  const lines = `<div class="sb-line">Current Site: <b>${esc(site.name)}</b></div>
    <div class="sb-line">Last Modified: ${Number.isNaN(when.getTime()) ? '–' : when.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</div>`;
  if (!r) { el.innerHTML = lines; return; }
  const sel = store.selection;
  const area = (sel?.kind === 'area' ? findItem('area', sel.id) : null) ?? site.areas.find((a) => r.areaStats[a.id]);
  const st = area ? r.areaStats[area.id] : null;
  const kpi = (v, l) => `<div><div class="kpi-value">${v}</div><div class="kpi-label">${l}</div></div>`;
  el.innerHTML = lines + (st
    ? `<div class="kpis" title="${esc(area.name)}">${kpi(fmt.pct(st.combined.coveragePct), 'Area seen')}${kpi(`${fmt.dunam(st.combined.deadDunam)}<small>dunam</small>`, 'Dead area')}${kpi(fmt.pct(st.perimeter.coveragePct), 'Perimeter seen')}</div>`
    : `<div class="kpis">${kpi(fmt.pct(r.overall.coveragePct), 'Seen in range')}${kpi(`${fmt.dunam(r.overall.deadDunam)}<small>dunam</small>`, 'Not seen')}</div>`);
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
  if (!p) { el.hidden = true; return; }
  const sensor = findItem('sensor', p.sensorId);
  const d = p.data;
  el.hidden = false;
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
  const ticks = niceTicks(lo, hi, 4).map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#3b3e41"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10.5" fill="#8e9398">${v}</text>`).join('');
  const xt = niceTicks(0, d.totalM, 5).filter((v) => v <= d.totalM).map((v) => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle" font-size="10.5" fill="#8e9398">${v} m</text>`).join('');
  const obstacles = d.crossings.map((c) => `<line x1="${x(c.distanceM)}" x2="${x(c.distanceM)}" y1="${y(c.topM - (c.type === 'fence' ? 2.5 : 0))}" y2="${y(c.topM)}" stroke="${c.type === 'vegetation' ? '#7fb069' : c.type === 'fence' ? '#c8a26a' : '#9aa3ad'}" stroke-width="${c.type === 'fence' ? 2 : 4}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Height profile">
    ${ticks}
    <polygon points="${groundArea}" fill="#4a4540"/>
    <polyline points="${ground}" fill="none" stroke="#a89f8a" stroke-width="1.5"/>
    ${obstacles}
    ${bd != null
      ? `<line x1="${x(0)}" y1="${y(d.antennaM)}" x2="${x(bd)}" y2="${y(rayEnd(bd))}" stroke="${color}" stroke-width="2.2"/>
         <line x1="${x(bd)}" y1="${y(rayEnd(bd))}" x2="${x(d.totalM)}" y2="${y(d.targetM)}" stroke="#e5484d" stroke-width="2" stroke-dasharray="5 4"/>
         <circle cx="${x(bd)}" cy="${y(d.blocker.topM)}" r="5" fill="#e5484d" stroke="#26282a" stroke-width="2"/>`
      : `<line x1="${x(0)}" y1="${y(d.antennaM)}" x2="${x(d.totalM)}" y2="${y(d.targetM)}" stroke="${color}" stroke-width="2.2"/>`}
    <circle cx="${x(0)}" cy="${y(d.antennaM)}" r="5" fill="${color}" stroke="#26282a" stroke-width="2"/>
    <rect x="${x(d.totalM) - 3}" y="${y(d.targetM)}" width="6" height="${Math.max(2, y(d.targetM - store.site.settings.targetHeightM) - y(d.targetM))}" rx="2" fill="#ffffff"/>
    ${xt}
    <text x="${pad.l}" y="${pad.t + 2}" font-size="10.5" fill="#8e9398" dy="8"> m above sea level · ground includes Earth curvature</text>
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
