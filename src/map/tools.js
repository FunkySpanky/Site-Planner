// Map tools: select by click, place sensors, draw shapes, probe a height profile, aim tilt at a point.

import { map, setDraft, setProbeLine } from './mapView.js';
import { store, on, emit, setUi, select, updateSite, newId, nextName, nextSensorColor, findItem } from '../state.js';
import { requestProfile, groundAt } from '../coverage.js';
import { tiltToTargetDeg } from '../engine/sensors.js';

const DRAW_TOOLS = {
  'draw-building': { min: 3, closed: true },
  'draw-vegetation': { min: 3, closed: true },
  'draw-area': { min: 3, closed: true },
  'draw-fence': { min: 2, closed: false },
};

export const TOOL_HINTS = {
  'place-radar': 'Click the map to place the radar.',
  'place-camera': 'Click the map to place the camera.',
  'draw-building': 'Click to add corners. Double-click or press Enter to finish.',
  'draw-vegetation': 'Click to outline the vegetation. Double-click or press Enter to finish.',
  'draw-area': 'Click to outline the coverage area. Double-click or press Enter to finish.',
  'draw-fence': 'Click to add fence points. Double-click or press Enter to finish.',
  probe: 'Click any point to see the height profile from the selected sensor.',
  aim: 'Click the point the beam center should aim at.',
};

let draft = [];
let cursor = null;

export function startTools() {
  map.on('click', onClick);
  map.on('dblclick', onDoubleClick);
  map.on('mousemove', (e) => {
    if (DRAW_TOOLS[store.ui.tool] && draft.length) {
      cursor = [e.lngLat.lng, e.lngLat.lat];
      renderDraft();
    }
  });
  window.addEventListener('keydown', onKey);
  on('ui', (patch) => {
    if (patch && 'tool' in patch) {
      draft = [];
      cursor = null;
      renderDraft();
      map.getCanvas().style.cursor = store.ui.tool ? 'crosshair' : '';
      if (store.ui.tool && DRAW_TOOLS[store.ui.tool]) map.doubleClickZoom.disable();
      else map.doubleClickZoom.enable();
    }
  });
  // Hover cursor over selectable features.
  for (const layer of ['building-fill', 'building-3d', 'fence-hit', 'area-fill']) {
    map.on('mouseenter', layer, () => { if (!store.ui.tool) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', layer, () => { if (!store.ui.tool) map.getCanvas().style.cursor = ''; });
  }
}

export function setTool(tool) {
  setUi({ tool: store.ui.tool === tool ? null : tool });
}

function onClick(e) {
  const tool = store.ui.tool;
  const ll = [round6(e.lngLat.lng), round6(e.lngLat.lat)];
  if (!tool) return selectAt(e.point);
  if (tool === 'place-radar' || tool === 'place-camera') return placeSensor(tool === 'place-radar' ? 'radar' : 'camera', ll);
  if (DRAW_TOOLS[tool]) {
    // Clicking the first point closes a polygon.
    if (DRAW_TOOLS[tool].closed && draft.length >= 3) {
      const first = map.project(draft[0]);
      if (Math.hypot(first.x - e.point.x, first.y - e.point.y) < 10) return finishDraft();
    }
    draft.push(ll);
    renderDraft();
    return;
  }
  if (tool === 'probe') return probeAt(e.lngLat);
  if (tool === 'aim') return aimAt(e.lngLat);
}

function onDoubleClick(e) {
  if (DRAW_TOOLS[store.ui.tool]) {
    e.preventDefault();
    // The double-click's second click already added a point at the same place.
    if (draft.length > 1) {
      const [a, b] = draft.slice(-2);
      if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) draft.pop();
    }
    finishDraft();
  }
}

function onKey(e) {
  if (e.target.closest?.('input, textarea, select')) return;
  if (e.key === 'Escape') {
    if (store.ui.tool) setUi({ tool: null });
    else if (store.selection) select(null);
  } else if (e.key === 'Enter' && DRAW_TOOLS[store.ui.tool]) {
    finishDraft();
  } else if (e.key === 'Backspace' && DRAW_TOOLS[store.ui.tool] && draft.length) {
    draft.pop();
    renderDraft();
    e.preventDefault();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && store.selection && !store.ui.tool) {
    deleteSelected();
    e.preventDefault();
  }
}

export function deleteSelected() {
  const sel = store.selection;
  if (!sel) return;
  const listName = { sensor: 'sensors', building: 'buildings', fence: 'fences', area: 'areas' }[sel.kind];
  updateSite((site) => {
    site[listName] = site[listName].filter((x) => x.id !== sel.id);
    if (sel.kind === 'sensor') for (const a of site.areas) if (a.sensorIds) a.sensorIds = a.sensorIds.filter((id) => id !== sel.id);
  });
  select(null);
}

function selectAt(point) {
  const pad = 4;
  const box = [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]];
  const layers = ['fence-hit', 'building-3d', 'building-fill', 'area-fill'].filter((l) => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
  const hits = map.queryRenderedFeatures(box, { layers });
  const order = ['fence', 'building', 'area'];
  hits.sort((a, b) => order.indexOf(a.properties.kind) - order.indexOf(b.properties.kind));
  const hit = hits[0];
  select(hit ? { kind: hit.properties.kind, id: hit.properties.id } : null);
}

function placeSensor(type, [lon, lat]) {
  const id = newId(type === 'radar' ? 'radar' : 'cam');
  updateSite((site) => {
    const base = { id, type, lon, lat, color: nextSensorColor(), mountHeightM: 4, azimuthDeg: 0 };
    if (type === 'radar') {
      site.sensors.push({ ...base, name: nextName('Radar', site.sensors.filter((s) => s.type === 'radar')), model: 'SR500', tiltDeg: 0 });
    } else {
      site.sensors.push({
        ...base, name: nextName('Camera', site.sensors.filter((s) => s.type === 'camera')), mountHeightM: 6,
        panWidthDeg: 360, rangeM: 300, tiltDownLimitDeg: 90, tiltUpLimitDeg: 20,
      });
    }
  });
  setUi({ tool: null, panel: 'sensors' });
  select({ kind: 'sensor', id });
}

function finishDraft() {
  const tool = store.ui.tool;
  const spec = DRAW_TOOLS[tool];
  if (!spec || draft.length < spec.min) return;
  const coords = draft.slice();
  let sel;
  updateSite((site) => {
    if (tool === 'draw-fence') {
      const id = newId('fence');
      site.fences.push({ id, name: nextName('Fence', site.fences), heightM: 2.5, path: coords });
      sel = { kind: 'fence', id };
    } else if (tool === 'draw-area') {
      const id = newId('area');
      site.areas.push({ id, name: nextName('Coverage area', site.areas), ring: coords, sensorIds: null });
      sel = { kind: 'area', id };
    } else {
      const kind = tool === 'draw-vegetation' ? 'vegetation' : 'building';
      const id = newId(kind === 'vegetation' ? 'veg' : 'bldg');
      const label = kind === 'vegetation' ? 'Vegetation' : 'Building';
      site.buildings.push({ id, kind, name: nextName(label, site.buildings.filter((b) => b.kind === kind)), heightM: kind === 'vegetation' ? 12 : 8, ring: coords });
      sel = { kind: 'building', id };
    }
  });
  setUi({ tool: null, panel: tool === 'draw-area' ? 'areas' : tool === 'draw-fence' || tool.startsWith('draw-b') || tool === 'draw-vegetation' ? 'obstacles' : store.ui.panel });
  select(sel);
}

function renderDraft() {
  const tool = store.ui.tool;
  if (!DRAW_TOOLS[tool] || !draft.length) return setDraft(null);
  const pts = cursor ? [...draft, cursor] : draft;
  const features = draft.map((c) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }));
  if (DRAW_TOOLS[tool].closed && pts.length >= 3) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] } });
  } else if (pts.length >= 2) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
  }
  setDraft({ type: 'FeatureCollection', features });
}

/** The sensor a probe or aim should use: the selected one, or the first. */
function activeSensor(radarOnly = false) {
  const sel = store.selection;
  const s = sel?.kind === 'sensor' ? findItem('sensor', sel.id) : null;
  if (s && (!radarOnly || s.type === 'radar')) return s;
  return store.site.sensors.find((x) => !radarOnly || x.type === 'radar') ?? null;
}

export async function probeAt(lngLat) {
  const sensor = activeSensor();
  if (!sensor) return;
  setProbeLine({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { color: sensor.color }, geometry: { type: 'LineString', coordinates: [[sensor.lon, sensor.lat], [lngLat.lng, lngLat.lat]] } }],
  });
  try {
    const profile = await requestProfile(sensor, lngLat);
    store.profile = { sensorId: sensor.id, lngLat: { lng: lngLat.lng, lat: lngLat.lat }, data: profile };
    emit('profile');
  } catch (err) {
    console.error(err);
  }
}

export function clearProbe() {
  store.profile = null;
  setProbeLine(null);
  emit('profile');
}

function aimAt(lngLat) {
  const sensor = activeSensor(true);
  if (!sensor) return;
  const antennaGround = groundAt({ lng: sensor.lon, lat: sensor.lat });
  const targetGround = groundAt(lngLat);
  if (antennaGround == null || targetGround == null) return;
  const dE = (lngLat.lng - sensor.lon) * 111195 * Math.cos((sensor.lat * Math.PI) / 180);
  const dN = (lngLat.lat - sensor.lat) * 111195;
  const tilt = tiltToTargetDeg({ antennaHeightM: antennaGround + sensor.mountHeightM, targetHeightM: targetGround, horizontalDistanceM: Math.hypot(dE, dN) });
  updateSite(() => { sensor.tiltDeg = Math.round(tilt * 10) / 10; });
  setUi({ tool: null });
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;
