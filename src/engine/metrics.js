// Coverage numbers: per sensor, combined, per coverage area, and along a perimeter.

import { pointInPolygon, polylineLengthM, samplePolyline } from './geometry.js';
import { CELL, classifyPoint } from './viewshed.js';

export const M2_PER_DUNAM = 1000;

/** A mask (1 = inside) of the cells whose centers fall inside a polygon. */
export function polygonMask(terrain, polygon) {
  const mask = new Uint8Array(terrain.cellCount);
  for (let j = 0; j < terrain.rows; j++) {
    for (let i = 0; i < terrain.cols; i++) {
      if (pointInPolygon(terrain.cellCenter(i, j), polygon)) mask[j * terrain.cols + i] = 1;
    }
  }
  return mask;
}

/**
 * Numbers for one sensor. With areaMask, only cells inside that coverage area count.
 * "In range" = inside range and sector, on open ground (not inside a building).
 */
export function sensorMetrics(terrain, viewshed, areaMask = null) {
  const cellDunam = terrain.cellAreaM2 / M2_PER_DUNAM;
  const counts = new Array(9).fill(0);
  for (let idx = 0; idx < viewshed.status.length; idx++) {
    if (areaMask && !areaMask[idx]) continue;
    counts[viewshed.status[idx]]++;
  }
  const inRange = counts.reduce((sum, c, s) => (s === CELL.OUT_OF_RANGE || s === CELL.INSIDE_OBSTACLE ? sum : sum + c), 0);
  const visible = counts[CELL.VISIBLE];
  const blind = inRange - visible;
  return {
    sensorId: viewshed.sensorId,
    inRangeDunam: inRange * cellDunam,
    visibleDunam: visible * cellDunam,
    blindDunam: blind * cellDunam,
    coveragePct: inRange ? (100 * visible) / inRange : 0,
    blindByReasonDunam: {
      terrain: counts[CELL.BLOCKED_TERRAIN] * cellDunam,
      building: counts[CELL.BLOCKED_BUILDING] * cellDunam,
      vegetation: counts[CELL.BLOCKED_VEGETATION] * cellDunam,
      fence: counts[CELL.BLOCKED_FENCE] * cellDunam,
      belowBeam: counts[CELL.BELOW_BEAM] * cellDunam,
      aboveBeam: counts[CELL.ABOVE_BEAM] * cellDunam,
    },
  };
}

/**
 * Union of several sensors. Returns a mask (1 = seen by at least one sensor) and,
 * per cell, how many sensors see it.
 */
export function combineViewsheds(terrain, viewsheds) {
  const seenCount = new Uint8Array(terrain.cellCount);
  const inAnyRange = new Uint8Array(terrain.cellCount);
  for (const v of viewsheds) {
    for (let idx = 0; idx < v.status.length; idx++) {
      const s = v.status[idx];
      if (s === CELL.VISIBLE) seenCount[idx]++;
      if (s !== CELL.OUT_OF_RANGE && s !== CELL.INSIDE_OBSTACLE) inAnyRange[idx] = 1;
    }
  }
  return { seenCount, inAnyRange };
}

/**
 * Combined numbers. With areaMask, the area is the coverage polygon (minus building interiors);
 * without it, the area is everywhere at least one sensor reaches.
 * deadDunam = area no sensor sees.
 */
export function combinedMetrics(terrain, viewsheds, areaMask = null) {
  const cellDunam = terrain.cellAreaM2 / M2_PER_DUNAM;
  const { seenCount, inAnyRange } = combineViewsheds(terrain, viewsheds);
  const insideObstacle = new Uint8Array(terrain.cellCount);
  for (const v of viewsheds) {
    for (let idx = 0; idx < v.status.length; idx++) if (v.status[idx] === CELL.INSIDE_OBSTACLE) insideObstacle[idx] = 1;
  }
  let area = 0;
  let seen = 0;
  for (let idx = 0; idx < terrain.cellCount; idx++) {
    const inArea = areaMask ? areaMask[idx] && !insideObstacle[idx] : inAnyRange[idx];
    if (!inArea) continue;
    area++;
    if (seenCount[idx] > 0) seen++;
  }
  return {
    areaDunam: area * cellDunam,
    seenDunam: seen * cellDunam,
    deadDunam: (area - seen) * cellDunam,
    coveragePct: area ? (100 * seen) / area : 0,
  };
}

/**
 * Share of a perimeter line that at least one sensor sees.
 * Samples the line every spacingM (default: one grid cell) and looks up each sample's cell.
 */
export function perimeterCoverage(terrain, viewsheds, perimeterPath, spacingM = terrain.cellSizeM) {
  const { seenCount } = combineViewsheds(terrain, viewsheds);
  const samples = samplePolyline(perimeterPath, spacingM);
  let seen = 0;
  for (const p of samples) {
    const idx = terrain.indexAt(p.e, p.n);
    if (idx >= 0 && seenCount[idx] > 0) seen++;
  }
  const lengthM = polylineLengthM(perimeterPath);
  const pct = samples.length ? (100 * seen) / samples.length : 0;
  return { lengthM, coveragePct: pct, uncoveredM: (lengthM * (100 - pct)) / 100 };
}

/**
 * Share of a perimeter line that at least one sensor sees, testing each sample point exactly
 * (not via its grid cell). Use this when a fence runs along the perimeter: a cell-based lookup
 * would land up to half a cell to either side of the fence and wrongly count it as hidden.
 */
export function perimeterCoverageExact({ terrain, obstacles, sensors, perimeterPath, spacingM = terrain.cellSizeM, targetHeightM, kFactor }) {
  const samples = samplePolyline(perimeterPath, spacingM);
  let seen = 0;
  for (const point of samples) {
    if (sensors.some((sensor) => classifyPoint({ terrain, obstacles, sensor, point, targetHeightM, kFactor }) === CELL.VISIBLE)) seen++;
  }
  const lengthM = polylineLengthM(perimeterPath);
  const pct = samples.length ? (100 * seen) / samples.length : 0;
  return { lengthM, coveragePct: pct, uncoveredM: (lengthM * (100 - pct)) / 100 };
}
