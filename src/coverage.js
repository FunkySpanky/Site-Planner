// Keeps coverage results in step with the site: loads terrain for the area in use,
// converts the site to local meters, and asks the worker to recompute after each change.

import { createLocalFrame } from './engine/earth.js';
import { RADAR_MODELS } from './engine/sensors.js';
import { loadTerrainGrid } from './map/dem.js';
import { store, emit, on, setUi } from './state.js';

const TERRAIN_MARGIN_M = 300; // extra terrain around the furthest range, so small moves do not reload
const worker = new Worker(new URL('./workers/coverage.worker.js', import.meta.url), { type: 'module' });

let jobCounter = 0;
let latestComputeJob = 0;
const pendingProfiles = new Map();
let debounceTimer = null;
let terrainLoad = null; // in-flight promise

worker.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === 'result') {
    if (msg.jobId !== latestComputeJob) return; // a newer edit is already being computed
    const viewsheds = new Map(msg.viewsheds.map((v) => [v.sensorId, v.status]));
    store.results = { viewsheds, sensorStats: msg.sensorStats, areaStats: msg.areaStats, overall: msg.overall, grid: store.terrain.grid, frame: store.terrain.frame };
    setUi({ status: '' });
    emit('results');
  } else if (msg.type === 'profile') {
    pendingProfiles.get(msg.jobId)?.resolve(msg.profile);
    pendingProfiles.delete(msg.jobId);
  } else if (msg.type === 'error') {
    console.error('Coverage worker:', msg.message);
    pendingProfiles.get(msg.jobId)?.reject(new Error(msg.message));
    setUi({ status: 'Calculation error' });
  }
};

export function startCoverage() {
  on('site', () => scheduleCompute());
  scheduleCompute();
}

export function scheduleCompute(delayMs = 120) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => computeNow().catch(reportError), delayMs);
}

function reportError(err) {
  console.error(err);
  setUi({ status: 'Terrain unavailable. Check the connection.' });
}

/** Sensor range for a stored sensor, in meters. */
export function sensorRangeM(sensor) {
  return sensor.type === 'radar' ? RADAR_MODELS[sensor.model]?.rangeM ?? 0 : sensor.rangeM ?? 0;
}

/** Bounding box (lon/lat) of everything that needs terrain: sensors with their range, and areas. */
function neededBounds(site) {
  const pts = [];
  const metersPerDegLat = 111195;
  for (const s of site.sensors) {
    const r = sensorRangeM(s) + TERRAIN_MARGIN_M / 3;
    const dLat = r / metersPerDegLat;
    const dLon = r / (metersPerDegLat * Math.cos((s.lat * Math.PI) / 180));
    pts.push([s.lon - dLon, s.lat - dLat], [s.lon + dLon, s.lat + dLat]);
  }
  for (const a of site.areas) pts.push(...a.ring);
  for (const b of site.buildings) pts.push(...b.ring);
  for (const f of site.fences) pts.push(...f.path);
  if (!pts.length) return null;
  return {
    west: Math.min(...pts.map((p) => p[0])),
    east: Math.max(...pts.map((p) => p[0])),
    south: Math.min(...pts.map((p) => p[1])),
    north: Math.max(...pts.map((p) => p[1])),
  };
}

function terrainCovers(t, bounds, cellSizeM) {
  if (!t || t.grid.cellSizeM !== cellSizeM) return false;
  const sw = t.frame.toLocal(bounds.south, bounds.west);
  const ne = t.frame.toLocal(bounds.north, bounds.east);
  const g = t.grid;
  return sw.e >= g.originE && sw.n >= g.originN && ne.e <= g.originE + (g.cols - 1) * g.cellSizeM && ne.n <= g.originN + (g.rows - 1) * g.cellSizeM;
}

async function ensureTerrain(bounds, cellSizeM) {
  if (terrainCovers(store.terrain, bounds, cellSizeM)) return store.terrain;
  if (terrainLoad) await terrainLoad.catch(() => {});
  if (terrainCovers(store.terrain, bounds, cellSizeM)) return store.terrain;

  setUi({ status: 'Loading terrain…' });
  const frame = createLocalFrame((bounds.south + bounds.north) / 2, (bounds.west + bounds.east) / 2);
  const sw = frame.toLocal(bounds.south, bounds.west);
  const ne = frame.toLocal(bounds.north, bounds.east);
  terrainLoad = loadTerrainGrid({
    frame,
    minE: Math.floor(sw.e - TERRAIN_MARGIN_M), minN: Math.floor(sw.n - TERRAIN_MARGIN_M),
    maxE: Math.ceil(ne.e + TERRAIN_MARGIN_M), maxN: Math.ceil(ne.n + TERRAIN_MARGIN_M),
    cellSizeM,
  });
  const grid = await terrainLoad;
  terrainLoad = null;
  store.terrain = { grid, frame };
  worker.postMessage({
    type: 'terrain',
    grid: { originE: grid.originE, originN: grid.originN, cellSizeM: grid.cellSizeM, cols: grid.cols, rows: grid.rows, heightsM: grid.heightsM, sourceLabel: grid.sourceLabel },
  });
  emit('terrain');
  return store.terrain;
}

/** The site in local meters, as the engine expects it. */
export function toScene(site, frame) {
  const pt = ([lon, lat]) => frame.toLocal(lat, lon);
  return {
    settings: site.settings,
    sensors: site.sensors.map((s) => ({ ...s, ...frame.toLocal(s.lat, s.lon) })),
    buildings: site.buildings.map((b) => ({ id: b.id, kind: b.kind, heightM: b.heightM, footprint: b.ring.map(pt) })),
    fences: site.fences.map((f) => ({ id: f.id, heightM: f.heightM, path: f.path.map(pt) })),
    areas: site.areas.filter((a) => a.ring.length >= 3).map((a) => ({ id: a.id, sensorIds: a.sensorIds, ring: a.ring.map(pt) })),
  };
}

async function computeNow() {
  const site = store.site;
  const bounds = neededBounds(site);
  if (!bounds || site.sensors.length === 0) {
    store.results = null;
    emit('results');
    return;
  }
  const { frame } = await ensureTerrain(bounds, site.settings.gridCellM);
  latestComputeJob = ++jobCounter;
  setUi({ status: 'Calculating…' });
  worker.postMessage({ type: 'compute', jobId: latestComputeJob, scene: toScene(site, frame) });
}

/** Height profile from a sensor to a map point. Resolves with the engine's heightProfile result. */
export async function requestProfile(sensor, lngLat) {
  const bounds = neededBounds(store.site);
  const { frame } = await ensureTerrain(bounds, store.site.settings.gridCellM);
  const jobId = ++jobCounter;
  const from = { ...frame.toLocal(sensor.lat, sensor.lon), heightAglM: sensor.mountHeightM };
  const to = { ...frame.toLocal(lngLat.lat, lngLat.lng), heightAglM: store.site.settings.targetHeightM };
  return new Promise((resolve, reject) => {
    pendingProfiles.set(jobId, { resolve, reject });
    worker.postMessage({ type: 'profile', jobId, scene: toScene(store.site, frame), from, to });
  });
}

/** Ground height at a point from the loaded terrain, or null when not loaded there. */
export function groundAt(lngLat) {
  const t = store.terrain;
  if (!t) return null;
  const p = t.frame.toLocal(lngLat.lat, lngLat.lng);
  const g = t.grid;
  if (p.e < g.originE || p.n < g.originN || p.e > g.originE + (g.cols - 1) * g.cellSizeM || p.n > g.originN + (g.rows - 1) * g.cellSizeM) return null;
  return g.groundAt(p.e, p.n);
}
