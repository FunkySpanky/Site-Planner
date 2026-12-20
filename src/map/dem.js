// Global terrain from Terrain Tiles on AWS (Terrarium PNG encoding, mostly SRTM ~30 m).
// Free public bucket, no key. See docs/decisions.md.
//
// Builds an engine TerrainGrid in local meters by sampling the tiles bilinearly.

import { TerrainGrid } from '../engine/terrain.js';

export const DEM_TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const DEM_LABEL = 'SRTM ~30 m';
export const DEM_ATTRIBUTION =
  'Terrain: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles on AWS</a> (SRTM, USGS and others)';

// Zoom 12 is ~38 m per pixel at the equator (~28 m at 43° latitude): matches the 30 m source.
const DEM_ZOOM = 12;
const TILE_PX = 256;

const tileCache = new Map(); // "x/y" -> Promise<Float32Array>

function decodeTerrarium(rgba) {
  const heights = new Float32Array(TILE_PX * TILE_PX);
  for (let p = 0, q = 0; p < heights.length; p++, q += 4) {
    heights[p] = rgba[q] * 256 + rgba[q + 1] + rgba[q + 2] / 256 - 32768;
  }
  return heights;
}

async function fetchTile(x, y) {
  const url = DEM_TILE_URL.replace('{z}', DEM_ZOOM).replace('{x}', x).replace('{y}', y);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Terrain tile ${x}/${y}: HTTP ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(TILE_PX, TILE_PX) : Object.assign(document.createElement('canvas'), { width: TILE_PX, height: TILE_PX });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return decodeTerrarium(ctx.getImageData(0, 0, TILE_PX, TILE_PX).data);
}

function getTile(x, y) {
  const key = `${x}/${y}`;
  if (!tileCache.has(key)) {
    const p = fetchTile(x, y);
    p.catch(() => tileCache.delete(key)); // allow a retry later
    tileCache.set(key, p);
  }
  return tileCache.get(key);
}

/** Global pixel position (at DEM_ZOOM) of a WGS84 point, Web Mercator. */
function worldPixel(latDeg, lonDeg) {
  const scale = TILE_PX * 2 ** DEM_ZOOM;
  const latRad = (latDeg * Math.PI) / 180;
  return {
    x: ((lonDeg + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale,
  };
}

/**
 * Terrain grid covering a local box.
 * @param {object} p
 * @param {object} p.frame  createLocalFrame result
 * @param {number} p.minE, p.minN, p.maxE, p.maxN  box in local meters
 * @param {number} p.cellSizeM
 */
export async function loadTerrainGrid({ frame, minE, minN, maxE, maxN, cellSizeM }) {
  // Which tiles the box touches (with one pixel of margin for bilinear sampling).
  const corners = [
    frame.toLatLon(minE, minN), frame.toLatLon(maxE, minN), frame.toLatLon(minE, maxN), frame.toLatLon(maxE, maxN),
  ].map((c) => worldPixel(c.latDeg, c.lonDeg));
  const tx0 = Math.floor((Math.min(...corners.map((c) => c.x)) - 1) / TILE_PX);
  const tx1 = Math.floor((Math.max(...corners.map((c) => c.x)) + 1) / TILE_PX);
  const ty0 = Math.floor((Math.min(...corners.map((c) => c.y)) - 1) / TILE_PX);
  const ty1 = Math.floor((Math.max(...corners.map((c) => c.y)) + 1) / TILE_PX);

  const tiles = new Map();
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(getTile(tx, ty).then((h) => tiles.set(`${tx}/${ty}`, h)));
    }
  }
  await Promise.all(jobs);

  const pixelHeight = (px, py) => {
    const tx = Math.floor(px / TILE_PX);
    const ty = Math.floor(py / TILE_PX);
    const tile = tiles.get(`${tx}/${ty}`);
    if (!tile) return 0;
    return tile[(py - ty * TILE_PX) * TILE_PX + (px - tx * TILE_PX)];
  };

  const sampleGroundM = (e, n) => {
    const { latDeg, lonDeg } = frame.toLatLon(e, n);
    const p = worldPixel(latDeg, lonDeg);
    // pixel centers sit at +0.5
    const x = p.x - 0.5;
    const y = p.y - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const top = pixelHeight(x0, y0) * (1 - fx) + pixelHeight(x0 + 1, y0) * fx;
    const bottom = pixelHeight(x0, y0 + 1) * (1 - fx) + pixelHeight(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };

  return TerrainGrid.fromSampler({ minE, minN, maxE, maxN, cellSizeM, sampleGroundM, sourceLabel: DEM_LABEL });
}
