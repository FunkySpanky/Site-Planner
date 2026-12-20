// Paints coverage results into a canvas that MapLibre shows as an image layer over the terrain.
//
// Each grid cell becomes a 4x4 block of pixels, which leaves room for diagonal hatching
// on per-sensor blind zones.

import { CELL, BLIND_STATUSES } from '../engine/viewshed.js';

const PX = 4; // pixels per grid cell

// Two calm colors: pale for "seen", red for "not seen". A selected sensor (or the
// "view from sensor" mode) switches to green and red, so its own view stands out.
export const SEEN_ALL = '#dbe6f6';
export const BLIND_ALL = '#e5484d';
export const SEEN_FOCUS = '#3fbf7f';
export const BLIND_FOCUS = '#e5484d';
const BLIND = new Set(BLIND_STATUSES);

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * @param {object} p
 * @param {import('../engine/terrain.js').TerrainGrid} p.grid
 * @param {Map<string, Uint8Array>} p.viewsheds  sensorId -> CELL status per cell
 * @param {Array} p.sensors  stored sensors (for color and order)
 * @param {object} p.layers  { coverage, colorBySensor, blindPerSensor, notSeen }
 * @param {string|null} p.focusId  when set, only that sensor is drawn
 * @returns {HTMLCanvasElement}
 */
export function paintCoverage({ grid, viewsheds, sensors, layers, focusId }) {
  const { cols, rows } = grid;
  const canvas = document.createElement('canvas');
  canvas.width = cols * PX;
  canvas.height = rows * PX;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(canvas.width, canvas.height);
  const data = img.data;

  const shown = sensors.filter((s) => viewsheds.has(s.id) && (!focusId || s.id === focusId));
  const colors = shown.map((s) => hexToRgb(s.color));
  const seenAll = hexToRgb(SEEN_ALL);
  const blindAll = hexToRgb(BLIND_ALL);
  const seenFocus = hexToRgb(SEEN_FOCUS);
  const blindFocus = hexToRgb(BLIND_FOCUS);
  const statuses = shown.map((s) => viewsheds.get(s.id));
  const n = shown.length;

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const idx = j * cols + i;
      let firstSeen = -1;
      let seenCount = 0;
      let firstBlind = -1;
      let inRange = false;
      for (let k = 0; k < n; k++) {
        const s = statuses[k][idx];
        if (s === CELL.VISIBLE) {
          seenCount++;
          if (firstSeen < 0) firstSeen = k;
        } else if (BLIND.has(s)) {
          if (firstBlind < 0) firstBlind = k;
        }
        if (s !== CELL.OUT_OF_RANGE && s !== CELL.INSIDE_OBSTACLE) inRange = true;
      }
      if (!inRange) continue;

      // Pick the cell's fill and an optional hatch.
      let fill = null;
      let fillAlpha = 0;
      let hatch = null;
      if (seenCount > 0 && layers.coverage) {
        if (focusId) { fill = seenFocus; fillAlpha = 120; }
        else if (layers.colorBySensor) { fill = colors[firstSeen]; fillAlpha = seenCount > 1 ? 120 : 92; }
        else { fill = seenAll; fillAlpha = seenCount > 1 ? 165 : 125; }
      } else if (seenCount === 0 && layers.notSeen) {
        fill = focusId ? blindFocus : blindAll;
        fillAlpha = focusId ? 115 : 95;
      }
      if (layers.blindPerSensor && firstBlind >= 0) hatch = colors[firstBlind];

      // Rows run south to north in the grid, north to south in the image.
      const py0 = (rows - 1 - j) * PX;
      const px0 = i * PX;
      for (let dy = 0; dy < PX; dy++) {
        for (let dx = 0; dx < PX; dx++) {
          const px = px0 + dx;
          const py = py0 + dy;
          const o = (py * canvas.width + px) * 4;
          const onStripe = hatch && (px + py) % 8 < 2;
          if (onStripe) {
            data[o] = hatch[0]; data[o + 1] = hatch[1]; data[o + 2] = hatch[2]; data[o + 3] = 210;
          } else if (fill) {
            data[o] = fill[0]; data[o + 1] = fill[1]; data[o + 2] = fill[2]; data[o + 3] = fillAlpha;
          }
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Image corners [NW, NE, SE, SW] as [lon, lat], covering whole cells. */
export function gridCorners(grid, frame) {
  const half = grid.cellSizeM / 2;
  const w = grid.originE - half;
  const s = grid.originN - half;
  const e = grid.originE + (grid.cols - 1) * grid.cellSizeM + half;
  const n = grid.originN + (grid.rows - 1) * grid.cellSizeM + half;
  const ll = (x, y) => {
    const p = frame.toLatLon(x, y);
    return [p.lonDeg, p.latDeg];
  };
  return [ll(w, n), ll(e, n), ll(e, s), ll(w, s)];
}
