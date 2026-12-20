// Site files: save and open (.siteplan.json), browser autosave, and GeoJSON / KML import.

import { kml as kmlToGeoJson } from '../../vendor/togeojson/togeojson.es.mjs';
import { store, on, emptySite, replaceSite, updateSite, newId, nextName, nextSensorColor, SITE_FORMAT } from '../state.js';

// Bump the key when the demo site changes, so browsers pick up the new demo once.
const AUTOSAVE_KEY = 'site-planner:autosave:v2';

export function startAutosave() {
  let t = null;
  on('site', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(store.site)); } catch { /* storage full or blocked */ }
    }, 400);
  });
}

export function loadAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    return raw ? normalizeSite(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Check and fill in a site object read from a file. Throws with a readable message when it is not a site. */
export function normalizeSite(data) {
  if (!data || data.format !== SITE_FORMAT) throw new Error('This is not a Site Planner file.');
  const base = emptySite();
  return {
    ...base,
    ...data,
    settings: { ...base.settings, ...data.settings },
    sensors: data.sensors ?? [],
    buildings: data.buildings ?? [],
    fences: data.fences ?? [],
    areas: data.areas ?? [],
  };
}

export function downloadSite(site, mapView) {
  const copy = { ...site, view: mapView ?? site.view };
  const blob = new Blob([JSON.stringify(copy, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${slug(site.name) || 'site'}.siteplan.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function openSiteFile(file) {
  const site = normalizeSite(JSON.parse(await file.text()));
  replaceSite(site);
  return site;
}

export function newSite() {
  replaceSite(emptySite());
}

/**
 * Read GeoJSON or KML/KMZ into plain features.
 * Returns { polygons: [ring...], lines: [path...], points: [{lonLat, name}], names }.
 */
export async function readShapes(file) {
  const name = file.name.toLowerCase();
  let geojson;
  if (name.endsWith('.kml')) {
    geojson = kmlToGeoJson(new DOMParser().parseFromString(await file.text(), 'text/xml'));
  } else if (name.endsWith('.kmz')) {
    geojson = await readKmz(file);
  } else {
    geojson = JSON.parse(await file.text());
  }
  const out = { polygons: [], lines: [], points: [] };
  const visit = (geom, props) => {
    if (!geom) return;
    const label = props?.name ?? props?.Name ?? null;
    const height = Number(props?.height ?? props?.heightM ?? props?.HEIGHT) || null;
    switch (geom.type) {
      case 'Polygon': out.polygons.push({ ring: strip(geom.coordinates[0]), name: label, heightM: height }); break;
      case 'MultiPolygon': geom.coordinates.forEach((p) => out.polygons.push({ ring: strip(p[0]), name: label, heightM: height })); break;
      case 'LineString': out.lines.push({ path: geom.coordinates.map(xy), name: label, heightM: height }); break;
      case 'MultiLineString': geom.coordinates.forEach((l) => out.lines.push({ path: l.map(xy), name: label, heightM: height })); break;
      case 'Point': out.points.push({ lonLat: xy(geom.coordinates), name: label }); break;
      case 'GeometryCollection': geom.geometries.forEach((g) => visit(g, props)); break;
      default: break;
    }
  };
  const features = geojson.type === 'FeatureCollection' ? geojson.features : geojson.type === 'Feature' ? [geojson] : [{ geometry: geojson, properties: {} }];
  for (const f of features) visit(f.geometry, f.properties);
  return out;
}

/** Add imported shapes to the site. polygonsAs: 'building' | 'vegetation' | 'area'. */
export function addShapes(shapes, { polygonsAs = 'building', pointsAsRadars = false }) {
  updateSite((site) => {
    for (const p of shapes.polygons) {
      if (p.ring.length < 3) continue;
      if (polygonsAs === 'area') {
        site.areas.push({ id: newId('area'), name: p.name ?? nextName('Coverage area', site.areas), ring: p.ring, sensorIds: null });
      } else {
        const label = polygonsAs === 'vegetation' ? 'Vegetation' : 'Building';
        site.buildings.push({
          id: newId(polygonsAs === 'vegetation' ? 'veg' : 'bldg'), kind: polygonsAs,
          name: p.name ?? nextName(label, site.buildings), heightM: p.heightM ?? (polygonsAs === 'vegetation' ? 12 : 8), ring: p.ring,
        });
      }
    }
    for (const l of shapes.lines) {
      if (l.path.length < 2) continue;
      site.fences.push({ id: newId('fence'), name: l.name ?? nextName('Fence', site.fences), heightM: l.heightM ?? 2.5, path: l.path });
    }
    if (pointsAsRadars) {
      for (const p of shapes.points) {
        site.sensors.push({
          id: newId('radar'), type: 'radar', name: p.name ?? nextName('Radar', site.sensors), color: nextSensorColor(),
          lon: p.lonLat[0], lat: p.lonLat[1], model: 'SR500', mountHeightM: 4, azimuthDeg: 0, tiltDeg: 0,
        });
      }
    }
  });
}

// KMZ is a zip with a .kml inside. Read it with the browser's own decompressor (no library needed).
async function readKmz(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(buf.buffer);
  let p = 0;
  while (p + 30 < buf.length && view.getUint32(p, true) === 0x04034b50) {
    const method = view.getUint16(p + 8, true);
    const compSize = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const extraLen = view.getUint16(p + 28, true);
    const name = new TextDecoder().decode(buf.subarray(p + 30, p + 30 + nameLen));
    const dataStart = p + 30 + nameLen + extraLen;
    const data = buf.subarray(dataStart, dataStart + compSize);
    if (name.toLowerCase().endsWith('.kml')) {
      const text = method === 0 ? new TextDecoder().decode(data)
        : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return kmlToGeoJson(new DOMParser().parseFromString(text, 'text/xml'));
    }
    p = dataStart + compSize;
  }
  throw new Error('No KML found inside the KMZ file.');
}

const xy = (c) => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6];
const strip = (ring) => {
  const r = ring.map(xy);
  if (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop();
  return r;
};
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
