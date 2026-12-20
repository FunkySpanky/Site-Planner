// Left panel: lists of sensors, obstacles and coverage areas, with add buttons.

import { store, on, select, setUi } from '../state.js';
import { RADAR_MODELS } from '../engine/sensors.js';
import { setTool } from '../map/tools.js';
import { $, esc, fmt, ICONS } from './dom.js';

const TABS = [
  { id: 'sensors', label: 'Sensors' },
  { id: 'obstacles', label: 'Obstacles' },
  { id: 'areas', label: 'Areas' },
];

export function startSidebar() {
  const root = $('#sidebar');
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab],[data-select],[data-tool],.sheet-handle');
    if (!t) return;
    if (t.classList.contains('sheet-handle')) return root.classList.toggle('is-collapsed');
    if (t.dataset.tab) { setUi({ panel: t.dataset.tab }); root.classList.remove('is-collapsed'); }
    if (t.dataset.select) {
      const [kind, id] = t.dataset.select.split(':');
      select({ kind, id });
    }
    if (t.dataset.tool) setTool(t.dataset.tool);
  });
  for (const topic of ['site', 'selection', 'results', 'ui']) on(topic, render);
  render();
}

function render() {
  const root = $('#sidebar');
  const { site, ui } = store;
  const counts = { sensors: site.sensors.length, obstacles: site.buildings.length + site.fences.length, areas: site.areas.length };
  const scroll = root.scrollTop;
  root.innerHTML = `
    <button class="sheet-handle" aria-label="Expand or collapse panel"></button>
    <div class="tabs" role="tablist">
      ${TABS.map((t) => `<button class="tab ${ui.panel === t.id ? 'is-active' : ''}" role="tab" data-tab="${t.id}">${t.label}<span class="count">${counts[t.id]}</span></button>`).join('')}
    </div>
    <div class="panel-body">${{ sensors: sensorsPanel, obstacles: obstaclesPanel, areas: areasPanel }[ui.panel]()}</div>`;
  root.scrollTop = scroll;
}

const isSel = (kind, id) => store.selection?.kind === kind && store.selection.id === id;

function item({ kind, id, swatch, title, sub, meta = '' }) {
  return `<button class="list-item ${isSel(kind, id) ? 'is-selected' : ''}" data-select="${kind}:${esc(id)}">
    ${swatch}<span style="min-width:0"><div class="title">${esc(title)}</div><div class="sub">${esc(sub)}</div></span><span class="meta">${meta}</span>
  </button>`;
}

function sensorsPanel() {
  const { site, results } = store;
  const stats = results?.sensorStats ?? {};
  const rows = site.sensors.map((s) => {
    const sub = s.type === 'radar'
      ? `${s.model} · ${RADAR_MODELS[s.model]?.rangeM ?? '?'} m · ${fmt.num(s.mountHeightM, 1)} m high`
      : `PTZ camera · ${s.rangeM} m · ${fmt.num(s.mountHeightM, 1)} m high`;
    return item({
      kind: 'sensor', id: s.id, title: s.name, sub,
      swatch: `<span class="swatch" style="--c:${esc(s.color)}">${ICONS[s.type]}</span>`,
      meta: stats[s.id] ? fmt.pct(stats[s.id].coveragePct) : '',
    });
  }).join('');
  return `
    <div class="list-add">
      <button class="btn" data-tool="place-radar">${ICONS.radar}Add radar</button>
      <button class="btn" data-tool="place-camera">${ICONS.camera}Add camera</button>
    </div>
    ${rows ? `<div class="list">${rows}</div>` : '<div class="empty">No sensors yet. Add a radar, then click the map to place it.</div>'}
    ${site.sensors.length ? '<div class="field-hint" style="padding:0 4px">Percent is the share of each sensor\'s range it actually sees.</div>' : ''}`;
}

function obstaclesPanel() {
  const { site } = store;
  const bld = site.buildings.map((b) => item({
    kind: 'building', id: b.id, title: b.name, sub: `${b.kind === 'vegetation' ? 'Vegetation' : 'Building'} · ${fmt.num(b.heightM, 1)} m tall`,
    swatch: `<span class="swatch is-shape">${ICONS[b.kind === 'vegetation' ? 'vegetation' : 'building']}</span>`,
  })).join('');
  const fen = site.fences.map((f) => item({
    kind: 'fence', id: f.id, title: f.name, sub: `Fence · ${fmt.num(f.heightM, 1)} m tall`,
    swatch: `<span class="swatch is-shape">${ICONS.fence}</span>`,
  })).join('');
  return `
    <div class="list-add" style="grid-template-columns:1fr 1fr 1fr">
      <button class="btn" data-tool="draw-building">${ICONS.building}Building</button>
      <button class="btn" data-tool="draw-vegetation">${ICONS.vegetation}Trees</button>
      <button class="btn" data-tool="draw-fence">${ICONS.fence}Fence</button>
    </div>
    ${bld ? `<div class="group-title">Buildings and vegetation</div><div class="list">${bld}</div>` : ''}
    ${fen ? `<div class="group-title">Fences</div><div class="list">${fen}</div>` : ''}
    ${!bld && !fen ? '<div class="empty">Draw buildings, dense vegetation and fences. Each blocks line of sight up to its height.</div>' : ''}`;
}

function areasPanel() {
  const { site, results } = store;
  const rows = site.areas.map((a) => {
    const st = results?.areaStats?.[a.id];
    const n = a.sensorIds ? a.sensorIds.length : site.sensors.length;
    return item({
      kind: 'area', id: a.id, title: a.name, sub: `${n} sensor${n === 1 ? '' : 's'} attached${st ? ` · ${fmt.dunam(st.combined.deadDunam)} dunam dead` : ''}`,
      swatch: `<span class="swatch is-shape">${ICONS.area}</span>`,
      meta: st ? fmt.pct(st.combined.coveragePct) : '',
    });
  }).join('');
  return `
    <div class="list-add" style="grid-template-columns:1fr">
      <button class="btn" data-tool="draw-area">${ICONS.area}Draw coverage area</button>
    </div>
    ${rows ? `<div class="list">${rows}</div>` : '<div class="empty">A coverage area is the zone that must be watched. Its outline is used as the perimeter.</div>'}`;
}
