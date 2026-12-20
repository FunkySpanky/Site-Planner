// GeoJSON for the site's own features (areas, buildings, fences, sensor ranges, 3D poles).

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

/** Fences as thin wall polygons (0.6 m wide) so they can be extruded in 3D. */
export function fenceWallsGeoJson(site) {
  const features = [];
  for (const f of site.fences) {
    for (let i = 1; i < f.path.length; i++) {
      const a = f.path[i - 1];
      const b = f.path[i];
      const latScale = M_PER_DEG_LAT;
      const lonScale = M_PER_DEG_LAT * Math.cos((a[1] * Math.PI) / 180);
      const dE = (b[0] - a[0]) * lonScale;
      const dN = (b[1] - a[1]) * latScale;
      const len = Math.hypot(dE, dN) || 1;
      const half = 0.3;
      const oE = (-dN / len) * half;
      const oN = (dE / len) * half;
      const ring = [offsetLngLat(a, oE, oN), offsetLngLat(b, oE, oN), offsetLngLat(b, -oE, -oN), offsetLngLat(a, -oE, -oN)];
      features.push({ type: 'Feature', properties: { heightM: f.heightM }, geometry: { type: 'Polygon', coordinates: [closed(ring)] } });
    }
  }
  return fc(features);
}

/** Nominal range sector of each sensor, as an outline (shown in 2D as "range only"). */
export function rangesGeoJson(site) {
  return fc(site.sensors.map((s) => {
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
export function polesGeoJson(site) {
  return fc(site.sensors.map((s) => {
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
