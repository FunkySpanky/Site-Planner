// "View from sensor": a 3D camera that stands at the sensor and looks along its azimuth.
// Only that sensor's coverage is drawn (seen and not seen), so you see the site the way the
// sensor does. Three camera heights: just behind and above the sensor (default, easiest to
// read), higher up, and eye level at the install height. Left and right buttons turn the view;
// "Back to map" restores the camera you had before.

import { map } from './mapView.js';
import { store, on, setUi, select, findItem } from '../state.js';
import { groundAt, sensorRangeM } from '../coverage.js';
import { offsetLngLat } from './siteLayers.js';

const NORMAL_MAX_PITCH = 85;
const EYE_ABOVE_MOUNT_M = 0.5; // just above the sensor, so its own pole is not in the way

// Camera placements, as fractions of the sensor range R: step back, rise, and look-at distance.
export const VIEW_LEVELS = [
  { label: 'Eye level', backR: 0, upR: 0, lookR: 0.35 },
  { label: 'Above', backR: 0.15, upR: 0.12, lookR: 0.45 },
  { label: 'High', backR: 0.35, upR: 0.32, lookR: 0.5 },
];
const DEFAULT_LEVEL = 1;
const VIEW_FOV_DEG = 55; // wider than the map's usual 37°, closer to what a sensor covers
let saved = null; // camera and 2D/3D state before entering the view

export function startSensorView() {
  on('site', () => { if (store.ui.sensorView) applyCamera(); });
  on('selection', () => {
    const sv = store.ui.sensorView;
    if (!sv) return;
    const sel = store.selection;
    if (sel?.kind === 'sensor' && sel.id !== sv.sensorId) enterSensorView(sel.id);
    else if (sel?.kind !== 'sensor') exitSensorView();
  });
  on('terrain', () => { if (store.ui.sensorView) applyCamera(); });
}

export function toggleSensorView(sensorId) {
  if (store.ui.sensorView?.sensorId === sensorId) exitSensorView();
  else enterSensorView(sensorId);
}

export function enterSensorView(sensorId) {
  if (!findItem('sensor', sensorId)) return;
  if (!saved) {
    saved = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), view3d: store.ui.view3d, fovDeg: map.getVerticalFieldOfView() };
  }
  map.setVerticalFieldOfView(VIEW_FOV_DEG);
  map.setMaxPitch(110);
  map.setCenterClampedToGround(false);
  const level = store.ui.sensorView?.level ?? DEFAULT_LEVEL;
  setUi({ tool: null, sensorView: { sensorId, turnDeg: 0, level }, view3d: true });
  if (store.selection?.id !== sensorId) select({ kind: 'sensor', id: sensorId });
  applyCamera();
}

export function turnSensorView(deltaDeg) {
  const sv = store.ui.sensorView;
  if (!sv) return;
  setUi({ sensorView: { ...sv, turnDeg: sv.turnDeg + deltaDeg } });
  applyCamera();
}

export function setSensorViewLevel(level) {
  const sv = store.ui.sensorView;
  if (!sv) return;
  setUi({ sensorView: { ...sv, level } });
  applyCamera();
}

export function exitSensorView() {
  if (!store.ui.sensorView) return;
  const back = saved;
  saved = null;
  setUi({ sensorView: null, view3d: back ? back.view3d : store.ui.view3d });
  map.setCenterClampedToGround(true);
  if (back) map.setVerticalFieldOfView(back.fovDeg);
  if (back) {
    map.easeTo({ center: back.center, zoom: back.zoom, pitch: Math.min(back.pitch, NORMAL_MAX_PITCH), bearing: back.bearing, duration: 700 });
    map.once('moveend', () => map.setMaxPitch(NORMAL_MAX_PITCH));
  } else {
    map.setMaxPitch(NORMAL_MAX_PITCH);
  }
}

/** Camera at (or behind and above) the sensor, looking at a ground point along its azimuth. */
function applyCamera() {
  const sv = store.ui.sensorView;
  const s = sv && findItem('sensor', sv.sensorId);
  if (!s) return;
  const lv = VIEW_LEVELS[sv.level] ?? VIEW_LEVELS[DEFAULT_LEVEL];
  const rangeM = sensorRangeM(s);
  const sensorAt = [s.lon, s.lat];
  const ground = (ll, fallback) => groundAt({ lng: ll[0], lat: ll[1] }) ?? map.queryTerrainElevation?.(ll) ?? fallback;
  const groundSensorM = ground(sensorAt, 0);
  const azRad = (((s.azimuthDeg ?? 0) + sv.turnDeg) * Math.PI) / 180;
  const dirE = Math.sin(azRad);
  const dirN = Math.cos(azRad);

  const backM = lv.backR * rangeM;
  const from = offsetLngLat(sensorAt, -dirE * backM, -dirN * backM);
  const fromM = Math.max(ground(from, groundSensorM) + 2, groundSensorM + s.mountHeightM + EYE_ABOVE_MOUNT_M + lv.upR * rangeM);
  const lookM = Math.min(lv.backR ? Infinity : 350, Math.max(60, lv.lookR * rangeM));
  const to = offsetLngLat(sensorAt, dirE * lookM, dirN * lookM);
  const cam = map.calculateCameraOptionsFromTo(from, fromM, to, ground(to, groundSensorM));
  // jumpTo, not easeTo: easeTo ignores the camera elevation that this view needs.
  map.jumpTo(cam);
}
