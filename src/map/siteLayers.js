// GeoJSON for the site's own features (areas, buildings, fences, sensor ranges, 3D poles).
// Trees and fence posts for 3D are in vegetation.js.

import { RADAR_MODELS } from '../engine/sensors.js';
import { sensorRangeM } from '../coverage.js';

const M_PER_DEG_LAT = 111195;

/** Offset a lon/lat point by meters east/north (fine for the few km of one site). */
export function offsetLngLat([lon, lat], eM, nM) {
  return [lon + eM / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)), lat + nM / M_PER_DEG_LAT];
}

const fc = (features) => ({ type: 'FeatureCollection', features });
const closed = (ring) => (ring.length && (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ? [...ring, ring[0]] : ring);

export function areasGeoJson(site, selection) {
  return fc(site.areas.filter((a) => a.ring.length >= 3).map((a) => ({
    type: 'Feature', id: hashId(a.id),
    properties: { id: a.id, kind: 'area', name: a.name, selected: selection?.id === a.id },
    geometry: { type: 'Polygon', coordinates: [closed(a.ring)] },
  })));
}

export function buildingsGeoJson(site, selection) {
  return fc(site.buildings.filter((b) => b.ring.length >= 3).map((b) => ({
    type: 'Feature', id: hashId(b.id),
    properties: { id: b.id, kind: 'building', bkind: b.kind, name: b.name, heightM: b.heightM, selected: selection?.id === b.id },
    geometry: { type: 'Polygon', coordinates: [closed(b.ring)] },
  })));
}

export function fencesGeoJson(site, selection) {
  return fc(site.fences.filter((f) => f.path.length >= 2).map((f) => ({
    type: 'Feature', id: hashId(f.id),
    properties: { id: f.id, kind: 'fence', name: f.name, heightM: f.heightM, selected: selection?.id === f.id },
    geometry: { type: 'LineString', coordinates: f.path },
  })));
}

/** Nominal range sector of each sensor as an outline. With focusId, only that sensor. */
export function rangesGeoJson(site, focusId = null) {
  return fc(site.sensors.filter((s) => !focusId || s.id === focusId).map((s) => {
    const rangeM = sensorRangeM(s);
    const widthDeg = s.type === 'radar' ? RADAR_MODELS[s.model]?.hFovDeg ?? 120 : s.panWidthDeg ?? 360;
    const center = [s.lon, s.lat];
    const pts = [];
    const steps = Math.max(12, Math.round(widthDeg / 3));
    const full = widthDeg >= 360;
    if (!full) pts.push(center);
    for (let k = 0; k <= steps; k++) {
      const az = ((s.azimuthDeg ?? 0) - widthDeg / 2 + (widthDeg * k) / steps) * (Math.PI / 180);
      pts.push(offsetLngLat(center, Math.sin(az) * rangeM, Math.cos(az) * rangeM));
    }
    return {
      type: 'Feature',
      properties: { id: s.id, color: s.color },
      geometry: { type: 'Polygon', coordinates: [closed(pts)] },
    };
  }));
}

/** A slim pole under each sensor, extruded to its mount height in 3D. */
export function polesGeoJson(site, hiddenId = null) {
  return fc(site.sensors.filter((s) => s.id !== hiddenId).map((s) => {
    const c = [s.lon, s.lat];
    const r = 0.6;
    const ring = [offsetLngLat(c, -r, -r), offsetLngLat(c, r, -r), offsetLngLat(c, r, r), offsetLngLat(c, -r, r)];
    return { type: 'Feature', properties: { id: s.id, color: s.color, heightM: s.mountHeightM }, geometry: { type: 'Polygon', coordinates: [closed(ring)] } };
  }));
}

// MapLibre feature-state needs numeric ids.
function hashId(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}
