// Viewshed: for every grid cell, can this sensor see a target standing there, and if not, why.

import { curvatureDropM, DEFAULT_K_FACTOR } from './earth.js';
import { angleDiffDeg, azimuthDeg, distanceM } from './geometry.js';
import { lineOfSight, BLOCKER } from './los.js';
import { polygonObstacleAt } from './obstacles.js';
import { beamOf, DEFAULT_SETTINGS } from './sensors.js';

/** Status of one cell for one sensor. Stored in a Uint8Array, one byte per cell. */
export const CELL = Object.freeze({
  OUT_OF_RANGE: 0, // outside range or horizontal sector: not this sensor's job
  VISIBLE: 1,
  BLOCKED_TERRAIN: 2,
  BLOCKED_BUILDING: 3,
  BLOCKED_VEGETATION: 4,
  BLOCKED_FENCE: 5,
  BELOW_BEAM: 6, // too close and low: under the vertical beam
  ABOVE_BEAM: 7, // above the vertical beam (e.g. up a steep slope)
  INSIDE_OBSTACLE: 8, // inside a building or vegetation polygon: not ground a target can stand on
});

/** Statuses that count as a blind zone: inside the sector and range, but not seen. */
export const BLIND_STATUSES = Object.freeze([
  CELL.BLOCKED_TERRAIN,
  CELL.BLOCKED_BUILDING,
  CELL.BLOCKED_VEGETATION,
  CELL.BLOCKED_FENCE,
  CELL.BELOW_BEAM,
  CELL.ABOVE_BEAM,
]);

const BLOCKER_TO_CELL = {
  [BLOCKER.TERRAIN]: CELL.BLOCKED_TERRAIN,
  [BLOCKER.BUILDING]: CELL.BLOCKED_BUILDING,
  [BLOCKER.VEGETATION]: CELL.BLOCKED_VEGETATION,
  [BLOCKER.FENCE]: CELL.BLOCKED_FENCE,
};

/**
 * Status of a single target point for a sensor. Same rules as the full viewshed;
 * useful for probing one spot and for tests.
 */
export function classifyPoint({ terrain, obstacles, sensor, point, targetHeightM, kFactor }) {
  const beam = beamOf(sensor);
  return classifyWithBeam(terrain, obstacles, beam, point, targetHeightM ?? DEFAULT_SETTINGS.targetHeightM, kFactor ?? DEFAULT_K_FACTOR);
}

/**
 * @param {object} p
 * @param {import('./terrain.js').TerrainGrid} p.terrain
 * @param {object} p.obstacles  from createObstacleSet
 * @param {object} p.sensor  a stored radar or camera (see beamOf)
 * @param {number} [p.targetHeightM]
 * @param {number} [p.kFactor]
 * @returns {{ sensorId, status: Uint8Array }}  one CELL value per terrain cell
 */
export function computeViewshed({ terrain, obstacles, sensor, targetHeightM, kFactor }) {
  const beam = beamOf(sensor);
  const tH = targetHeightM ?? DEFAULT_SETTINGS.targetHeightM;
  const k = kFactor ?? DEFAULT_K_FACTOR;
  const status = new Uint8Array(terrain.cellCount);

  // Only visit cells inside the range box.
  const iMin = Math.max(0, Math.floor((beam.e - beam.rangeM - terrain.originE) / terrain.cellSizeM));
  const iMax = Math.min(terrain.cols - 1, Math.ceil((beam.e + beam.rangeM - terrain.originE) / terrain.cellSizeM));
  const jMin = Math.max(0, Math.floor((beam.n - beam.rangeM - terrain.originN) / terrain.cellSizeM));
  const jMax = Math.min(terrain.rows - 1, Math.ceil((beam.n + beam.rangeM - terrain.originN) / terrain.cellSizeM));

  for (let j = jMin; j <= jMax; j++) {
    for (let i = iMin; i <= iMax; i++) {
      status[j * terrain.cols + i] = classifyWithBeam(terrain, obstacles, beam, terrain.cellCenter(i, j), tH, k);
    }
  }
  return { sensorId: beam.id, status };
}

function classifyWithBeam(terrain, obstacles, beam, point, targetHeightM, kFactor) {
  const dM = distanceM(beam, point);
  if (dM > beam.rangeM) return CELL.OUT_OF_RANGE;
  if (dM > 1e-6 && beam.hFovDeg < 360 && angleDiffDeg(azimuthDeg(beam, point), beam.azimuthDeg) > beam.hFovDeg / 2) {
    return CELL.OUT_OF_RANGE;
  }
  if (polygonObstacleAt(obstacles, point)) return CELL.INSIDE_OBSTACLE;

  // Vertical beam: elevation angle from antenna to target, with curvature drop.
  const antennaM = terrain.groundAt(beam.e, beam.n) + beam.mountHeightM;
  const targetM = terrain.groundAt(point.e, point.n) + targetHeightM;
  const horizM = Math.max(dM, 1e-3);
  const elevDeg = (Math.atan2(targetM - antennaM - curvatureDropM(horizM, kFactor), horizM) * 180) / Math.PI;
  if (elevDeg < beam.minElevDeg) return CELL.BELOW_BEAM;
  if (elevDeg > beam.maxElevDeg) return CELL.ABOVE_BEAM;

  const los = lineOfSight({
    terrain,
    obstacles,
    from: { e: beam.e, n: beam.n, heightAglM: beam.mountHeightM },
    to: { e: point.e, n: point.n, heightAglM: targetHeightM },
    kFactor,
  });
  return los.visible ? CELL.VISIBLE : BLOCKER_TO_CELL[los.blocker.type];
}
