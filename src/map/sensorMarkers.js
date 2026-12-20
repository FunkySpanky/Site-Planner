// Sensor icons on the map (draggable), an azimuth handle for the selected sensor,
// and vertex handles for the selected building, fence or area.

import { maplibregl, map } from './mapView.js';
import { store, on, select, updateSite, findItem } from '../state.js';
import { sensorRangeM } from '../coverage.js';
import { offsetLngLat } from './siteLayers.js';

const markers = new Map(); // sensorId -> { marker, el }
let azimuthHandle = null;
let vertexHandles = [];

const RADAR_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 19a10 10 0 0 1 0-14"/><path d="M8.5 15.5a5 5 0 0 1 0-7"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>`;
const CAMERA_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 11l5-3v8l-5-3"/></svg>`;

export function startSensorMarkers() {
  on('site', sync);
  on('selection', sync);
  on('ui', (patch) => { if (patch && 'sensorView' in patch) sync(); });
  map.on('rotate', updateArrows);
  sync();
}

function sync() {
  const { site, selection } = store;
  const ids = new Set(site.sensors.map((s) => s.id));
  for (const [id, m] of markers) {
    if (!ids.has(id)) {
      m.marker.remove();
      markers.delete(id);
    }
  }
  for (const s of site.sensors) {
    let m = markers.get(s.id);
    if (!m) {
      m = createMarker(s);
      markers.set(s.id, m);
    }
    if (!m.dragging) m.marker.setLngLat([s.lon, s.lat]);
    m.el.style.setProperty('--c', s.color);
    m.el.querySelector('.sensor-label').textContent = s.name;
    m.el.querySelector('.sensor-glyph').innerHTML = s.type === 'radar' ? RADAR_ICON : CAMERA_ICON;
    m.el.classList.toggle('is-selected', selection?.kind === 'sensor' && selection.id === s.id);
    // Hidden while the camera stands at this sensor ("view from sensor").
    m.el.style.visibility = store.ui.sensorView?.sensorId === s.id ? 'hidden' : '';
    m.el.dataset.azimuth = s.azimuthDeg ?? 0;
    m.el.querySelector('.sensor-arrow').style.display = s.type === 'camera' && (s.panWidthDeg ?? 360) >= 360 ? 'none' : '';
  }
  updateArrows();
  syncAzimuthHandle();
  syncVertexHandles();
}

function createMarker(s) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'sensor-marker';
  el.innerHTML = `<span class="sensor-arrow"></span><span class="sensor-dot"><span class="sensor-glyph"></span></span><span class="sensor-label"></span>`;
  const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' }).setLngLat([s.lon, s.lat]).addTo(map);
  const entry = { marker, el, dragging: false };
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (store.ui.tool) return;
    select({ kind: 'sensor', id: s.id });
  });
  marker.on('dragstart', () => { entry.dragging = true; select({ kind: 'sensor', id: s.id }); });
  marker.on('drag', () => moveSensor(s.id, marker.getLngLat()));
  marker.on('dragend', () => { entry.dragging = false; moveSensor(s.id, marker.getLngLat()); });
  return entry;
}

function moveSensor(id, lngLat) {
  updateSite(() => {
    const s = findItem('sensor', id);
    if (s) { s.lon = round6(lngLat.lng); s.lat = round6(lngLat.lat); }
  });
}

function updateArrows() {
  const bearing = map.getBearing();
  for (const { el } of markers.values()) {
    el.querySelector('.sensor-arrow').style.transform = `rotate(${Number(el.dataset.azimuth) - bearing}deg)`;
  }
}

/** A round handle along the azimuth of the selected sensor: drag it to aim. */
function syncAzimuthHandle() {
  const sel = store.selection;
  const s = sel?.kind === 'sensor' ? findItem('sensor', sel.id) : null;
  const aimable = s && !store.ui.sensorView && !(s.type === 'camera' && (s.panWidthDeg ?? 360) >= 360);
  if (!aimable) {
    azimuthHandle?.marker.remove();
    azimuthHandle = null;
    return;
  }
  const distM = Math.max(40, sensorRangeM(s) * 0.45);
  const az = ((s.azimuthDeg ?? 0) * Math.PI) / 180;
  const pos = offsetLngLat([s.lon, s.lat], Math.sin(az) * distM, Math.cos(az) * distM);
  if (!azimuthHandle || azimuthHandle.sensorId !== s.id) {
    azimuthHandle?.marker.remove();
    const el = document.createElement('div');
    el.className = 'azimuth-handle';
    el.title = 'Drag to aim';
    const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(pos).addTo(map);
    azimuthHandle = { marker, sensorId: s.id, dragging: false };
    marker.on('dragstart', () => { azimuthHandle.dragging = true; });
    marker.on('drag', () => aimSensor(s.id, marker.getLngLat()));
    marker.on('dragend', () => { azimuthHandle.dragging = false; aimSensor(s.id, marker.getLngLat()); });
  }
  azimuthHandle.marker.getElement().style.setProperty('--c', s.color);
  if (!azimuthHandle.dragging) azimuthHandle.marker.setLngLat(pos);
}

function aimSensor(id, lngLat) {
  updateSite(() => {
    const s = findItem('sensor', id);
    if (!s) return;
    const dE = (lngLat.lng - s.lon) * 111195 * Math.cos((s.lat * Math.PI) / 180);
    const dN = (lngLat.lat - s.lat) * 111195;
    s.azimuthDeg = Math.round(((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360);
  });
}

/** Draggable corner points for the selected building, fence or area. */
function syncVertexHandles() {
  const sel = store.selection;
  const item = sel && sel.kind !== 'sensor' ? findItem(sel.kind, sel.id) : null;
  const coords = item ? (item.ring ?? item.path) : null;
  const key = item ? `${sel.kind}:${sel.id}:${coords.length}` : null;
  if (vertexHandles.key !== key) {
    vertexHandles.forEach((h) => h.marker.remove());
    vertexHandles = [];
    vertexHandles.key = key;
    if (!coords) return;
    coords.forEach((c, i) => {
      const el = document.createElement('div');
      el.className = 'vertex-handle';
      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(c).addTo(map);
      const h = { marker, dragging: false };
      marker.on('dragstart', () => { h.dragging = true; });
      marker.on('drag', () => moveVertex(sel.kind, sel.id, i, marker.getLngLat()));
      marker.on('dragend', () => { h.dragging = false; moveVertex(sel.kind, sel.id, i, marker.getLngLat()); });
      vertexHandles.push(h);
    });
    vertexHandles.key = key;
  } else if (coords) {
    coords.forEach((c, i) => { if (!vertexHandles[i].dragging) vertexHandles[i].marker.setLngLat(c); });
  }
}

function moveVertex(kind, id, i, lngLat) {
  updateSite(() => {
    const item = findItem(kind, id);
    const coords = item?.ring ?? item?.path;
    if (coords?.[i]) coords[i] = [round6(lngLat.lng), round6(lngLat.lat)];
  });
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;
