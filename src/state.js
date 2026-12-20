// App state: the site being planned, what is selected, UI toggles, and the latest results.
// One small store with topic-based change events. No framework.

export const SITE_FORMAT = 'site-planner/1';

export const SENSOR_COLORS = ['#2f6fed', '#e5793b', '#16a37f', '#9b5de5', '#d94f8c', '#0ea5c6', '#c99a06', '#5b6b7f'];

export function newId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptySite() {
  return {
    format: SITE_FORMAT,
    name: 'Untitled site',
    updatedAt: new Date().toISOString(),
    view: null, // { center: [lon, lat], zoom, pitch, bearing }
    settings: { targetHeightM: 1.7, gridCellM: 10, kFactor: 4 / 3, camerasPerAiServer: 10 },
    sensors: [],
    buildings: [], // { id, name, kind: 'building'|'vegetation', heightM, ring: [[lon,lat], ...] }
    fences: [], // { id, name, heightM, path: [[lon,lat], ...] }
    areas: [], // { id, name, ring: [[lon,lat], ...], sensorIds: [] | null (null = all sensors) }
  };
}

const listeners = new Map(); // topic -> Set(fn)

export const store = {
  site: emptySite(),
  selection: null, // { kind: 'sensor'|'building'|'fence'|'area', id }
  ui: {
    view3d: false,
    tool: null, // null | 'place-radar' | 'place-camera' | 'draw-building' | 'draw-vegetation' | 'draw-fence' | 'draw-area' | 'probe' | 'aim'
    closedSections: [], // ids of collapsed sections in the site panel
    layers: { coverage: true, colorBySensor: false, blindPerSensor: false, notSeen: true, ranges: true, hillshade: true, beams: true },
    sensorView: null, // { sensorId, turnDeg } while looking out from a sensor in 3D
    status: '', // short text shown under the site name (e.g. "Loading terrain…")
  },
  terrain: null, // { grid: TerrainGrid, frame } on the main thread
  results: null, // last worker result
  profile: null, // last height profile
};

export function on(topic, fn) {
  if (!listeners.has(topic)) listeners.set(topic, new Set());
  listeners.get(topic).add(fn);
  return () => listeners.get(topic).delete(fn);
}

export function emit(topic, detail) {
  for (const fn of listeners.get(topic) ?? []) fn(detail);
}

/** Change the site. Every site change triggers a recompute and an autosave. */
export function updateSite(mutate) {
  mutate(store.site);
  store.site.updatedAt = new Date().toISOString();
  emit('site');
}

export function replaceSite(site) {
  store.site = site;
  store.selection = null;
  store.results = null;
  store.profile = null;
  emit('site', { replaced: true });
  emit('selection');
}

export function select(selection) {
  store.selection = selection;
  emit('selection');
}

export function setUi(patch) {
  Object.assign(store.ui, patch);
  emit('ui', patch);
}

export function setLayers(patch) {
  Object.assign(store.ui.layers, patch);
  emit('ui', { layers: patch });
}

export function findItem(kind, id) {
  const list = { sensor: store.site.sensors, building: store.site.buildings, fence: store.site.fences, area: store.site.areas }[kind];
  return list?.find((x) => x.id === id) ?? null;
}

export function selectedItem() {
  return store.selection ? findItem(store.selection.kind, store.selection.id) : null;
}

export function nextSensorColor() {
  const used = new Set(store.site.sensors.map((s) => s.color));
  return SENSOR_COLORS.find((c) => !used.has(c)) ?? SENSOR_COLORS[store.site.sensors.length % SENSOR_COLORS.length];
}

export function nextName(prefix, list) {
  let n = list.length + 1;
  const names = new Set(list.map((x) => x.name));
  while (names.has(`${prefix} ${n}`)) n++;
  return `${prefix} ${n}`;
}
