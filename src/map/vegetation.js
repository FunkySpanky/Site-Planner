// 3D look of vegetation and fences, built as small extruded shapes (MapLibre fill-extrusion).
//
// Vegetation: trees are scattered inside each vegetation polygon on a jittered grid. Each tree
// is a trunk plus three stacked crown rings that get narrower toward the top. Under 3 m the
// polygon is drawn as bushes instead. Tree tops reach the polygon's height, the same height
// the engine uses to block line of sight, so what you see matches what is computed.
//
// Fences: a post every few meters plus a see-through mesh panel between them.
//
// Display only. The engine still treats vegetation as a solid block of the given height.

import { offsetLngLat } from './siteLayers.js';

const M_PER_DEG_LAT = 111195;
const MAX_TREES_PER_POLYGON = 1500;
const MAX_FENCE_POSTS = 4000;
export const BUSH_MAX_HEIGHT_M = 3;

const TRUNK = '#6b4f35';
const CROWNS = ['#4f7f3f', '#5a8c46', '#467339', '#62954d'];
const BUSHES = ['#6f9a4f', '#7aa65a', '#668f48'];

const fc = (features) => ({ type: 'FeatureCollection', features });

/** Deterministic pseudo-random numbers, so trees do not jump around on every redraw. */
function rng(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A regular polygon of `sides` around a lon/lat center, radius in meters. */
function ringAround(center, radiusM, sides = 8, rotationRad = 0) {
  const ring = [];
  for (let k = 0; k <= sides; k++) {
    const a = rotationRad + (k % sides) * ((2 * Math.PI) / sides);
    ring.push(offsetLngLat(center, Math.cos(a) * radiusM, Math.sin(a) * radiusM));
  }
  return ring;
}

const part = (ring, baseM, topM, color) => ({
  type: 'Feature',
  properties: { baseM, topM, color },
  geometry: { type: 'Polygon', coordinates: [ring] },
});

/** Tree and bush shapes for every vegetation polygon in the site. */
export function treesGeoJson(site) {
  const features = [];
  for (const v of site.buildings) {
    if (v.kind !== 'vegetation' || v.ring.length < 3) continue;
    const heightM = Math.max(0.5, v.heightM);
    const isBush = heightM < BUSH_MAX_HEIGHT_M;

    // Work in meters around the first vertex.
    const [lon0, lat0] = v.ring[0];
    const kx = M_PER_DEG_LAT * Math.cos((lat0 * Math.PI) / 180);
    const ringM = v.ring.map(([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * M_PER_DEG_LAT]);
    const xs = ringM.map((p) => p[0]);
    const ys = ringM.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const areaM2 = Math.abs(ringM.reduce((a, p, i) => { const q = ringM[(i + 1) % ringM.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);

    let spacingM = isBush ? 3.5 : Math.min(12, Math.max(5, heightM * 0.55));
    spacingM = Math.max(spacingM, Math.sqrt(areaM2 / MAX_TREES_PER_POLYGON));
    const random = rng(v.id);

    for (let y = minY + spacingM / 2; y < maxY; y += spacingM) {
      for (let x = minX + spacingM / 2; x < maxX; x += spacingM) {
        const px = x + (random() - 0.5) * spacingM * 0.8;
        const py = y + (random() - 0.5) * spacingM * 0.8;
        if (!pointInRing(px, py, ringM)) continue;
        const center = [lon0 + px / kx, lat0 + py / M_PER_DEG_LAT];
        const h = heightM * (0.82 + random() * 0.18); // never taller than the set height
        const r = spacingM * (0.48 + random() * 0.14);
        const rot = random() * Math.PI;
        if (isBush) {
          const color = BUSHES[Math.floor(random() * BUSHES.length)];
          features.push(part(ringAround(center, r, 7, rot), 0, h * 0.7, color));
          features.push(part(ringAround(center, r * 0.65, 7, rot), h * 0.7, h, color));
        } else {
          const color = CROWNS[Math.floor(random() * CROWNS.length)];
          features.push(part(ringAround(center, Math.max(0.25, r * 0.12), 4, rot), 0, h * 0.4, TRUNK));
          features.push(part(ringAround(center, r, 8, rot), h * 0.3, h * 0.62, color));
          features.push(part(ringAround(center, r * 0.74, 8, rot + 0.2), h * 0.6, h * 0.86, color));
          features.push(part(ringAround(center, r * 0.42, 8, rot + 0.4), h * 0.84, h, color));
        }
      }
    }
  }
  return fc(features);
}

/** Fence posts (solid) and mesh panels (see-through), as two collections for two layers. */
export function fence3dGeoJson(site) {
  const posts = [];
  const panels = [];
  const totalM = site.fences.reduce((sum, f) => sum + pathLengthM(f.path), 0);
  const postSpacingM = Math.max(3, totalM / MAX_FENCE_POSTS);
  for (const f of site.fences) {
    for (let i = 1; i < f.path.length; i++) {
      const a = f.path[i - 1];
      const b = f.path[i];
      const kx = M_PER_DEG_LAT * Math.cos((a[1] * Math.PI) / 180);
      const dE = (b[0] - a[0]) * kx;
      const dN = (b[1] - a[1]) * M_PER_DEG_LAT;
      const len = Math.hypot(dE, dN);
      if (len < 0.01) continue;
      const uE = dE / len, uN = dN / len;
      // Mesh panel: 6 cm thick.
      const t = 0.03;
      panels.push(part([
        offsetLngLat(a, -uN * t, uE * t), offsetLngLat(b, -uN * t, uE * t),
        offsetLngLat(b, uN * t, -uE * t), offsetLngLat(a, uN * t, -uE * t), offsetLngLat(a, -uN * t, uE * t),
      ], 0, f.heightM, '#d9dde1'));
      // Posts, including both ends.
      const n = Math.max(1, Math.round(len / postSpacingM));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const p = offsetLngLat(a, (dE * k) / n, (dN * k) / n);
        posts.push(part(ringAround(p, 0.12, 4, Math.atan2(uN, uE) + Math.PI / 4), 0, f.heightM + 0.1, '#5b5f64'));
      }
    }
  }
  return { posts: fc(posts), panels: fc(panels) };
}

function pathLengthM(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const kx = M_PER_DEG_LAT * Math.cos((path[i][1] * Math.PI) / 180);
    total += Math.hypot((path[i][0] - path[i - 1][0]) * kx, (path[i][1] - path[i - 1][1]) * M_PER_DEG_LAT);
  }
  return total;
}

// ---------- 2D map symbols, drawn on a canvas once ----------

/** Fence symbol for a line-pattern: two wires and a post, repeated along the line. */
export function fencePatternImage(ratio = 2) {
  const w = 18 * ratio, h = 10 * ratio;
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(0, 2.5 * ratio, w, 5 * ratio);
  g.fillStyle = '#6b4f2a';
  g.fillRect(0, 3 * ratio, w, 1.2 * ratio);
  g.fillRect(0, 6 * ratio, w, 1.2 * ratio);
  g.fillStyle = '#4a3519';
  g.fillRect(1 * ratio, 0.5 * ratio, 2.2 * ratio, 9 * ratio);
  return { width: w, height: h, data: g.getImageData(0, 0, w, h).data };
}

/** Tree-tops symbol for a fill-pattern over vegetation polygons. */
export function treePatternImage(ratio = 2) {
  const s = 22 * ratio;
  const c = new OffscreenCanvas(s, s);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(111, 154, 79, 0.45)';
  g.fillRect(0, 0, s, s);
  const tree = (x, y, r) => {
    g.fillStyle = 'rgba(52, 92, 40, 0.9)';
    g.beginPath(); g.arc(x * ratio, y * ratio, r * ratio, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(140, 190, 100, 0.85)';
    g.beginPath(); g.arc((x - r * 0.3) * ratio, (y - r * 0.3) * ratio, r * 0.45 * ratio, 0, Math.PI * 2); g.fill();
  };
  tree(6, 6, 4); tree(17, 12, 4.4); tree(7, 18, 3.6);
  return { width: s, height: s, data: g.getImageData(0, 0, s, s).data };
}
