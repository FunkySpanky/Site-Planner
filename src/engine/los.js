// Line of sight between an antenna and a target, over terrain and obstacles,
// with Earth curvature and refraction.
//
// The ray is a straight line from antenna to target. At each point along it we compare
// the ray height with the obstacle height plus the Earth bulge at that point.

import { curvatureBulgeM, DEFAULT_K_FACTOR } from './earth.js';
import { distanceM } from './geometry.js';
import { obstacleCrossings } from './obstacles.js';

/**
 * A target standing within this distance of a fence is treated as seen: fences are thin,
 * and a grid cell that falls exactly on a fence line should not count as hidden by it.
 */
export const FENCE_TARGET_CLEARANCE_M = 0.5;

export const BLOCKER = Object.freeze({
  TERRAIN: 'terrain',
  BUILDING: 'building',
  VEGETATION: 'vegetation',
  FENCE: 'fence',
});

/**
 * @param {object} p
 * @param {import('./terrain.js').TerrainGrid} p.terrain
 * @param {object} p.obstacles  from createObstacleSet
 * @param {{e,n,heightAglM}} p.from  antenna
 * @param {{e,n,heightAglM}} p.to    target
 * @param {number} [p.kFactor]
 * @param {number} [p.stepM]  terrain sampling step; defaults to half a grid cell
 * @returns {{ visible: boolean, distanceM: number, blocker: null | {type, id, distanceM, e, n, topM} }}
 *   topM is the blocker's absolute top height (before curvature).
 */
export function lineOfSight({ terrain, obstacles, from, to, kFactor = DEFAULT_K_FACTOR, stepM }) {
  const ray = makeRay(terrain, from, to);
  const blocker = firstBlocker(ray, terrain, obstacles, kFactor, stepM ?? terrain.cellSizeM / 2);
  return { visible: blocker === null, distanceM: ray.totalM, blocker };
}

/**
 * The height profile between an antenna and a target, for the cross-section view.
 * Returns ground samples, the ray, every obstacle crossing, and the first blocker.
 */
export function heightProfile({ terrain, obstacles, from, to, kFactor = DEFAULT_K_FACTOR, samples = 200 }) {
  const ray = makeRay(terrain, from, to);
  const points = [];
  for (let s = 0; s <= samples; s++) {
    const f = s / samples;
    const d = ray.totalM * f;
    const e = from.e + (to.e - from.e) * f;
    const n = from.n + (to.n - from.n) * f;
    const groundM = terrain.groundAt(e, n);
    points.push({
      distanceM: d,
      groundM,
      // ground as the ray "sees" it, raised by the Earth bulge
      apparentGroundM: groundM + curvatureBulgeM(d, ray.totalM - d, kFactor),
      rayM: ray.heightAt(f),
    });
  }
  const crossings = obstacleCrossings(obstacles, from, to).map((c) => ({
    distanceM: c.fraction * ray.totalM,
    type: c.obstacle.type,
    id: c.obstacle.id,
    topM: terrain.groundAt(c.e, c.n) + c.obstacle.heightM,
  }));
  const blocker = firstBlocker(ray, terrain, obstacles, kFactor, terrain.cellSizeM / 2);
  return {
    totalM: ray.totalM,
    antennaM: ray.startM,
    targetM: ray.endM,
    points,
    crossings: crossings.sort((x, y) => x.distanceM - y.distanceM),
    blocker,
  };
}

function makeRay(terrain, from, to) {
  const startM = terrain.groundAt(from.e, from.n) + from.heightAglM;
  const endM = terrain.groundAt(to.e, to.n) + to.heightAglM;
  return {
    from,
    to,
    startM,
    endM,
    totalM: distanceM(from, to),
    heightAt(fraction) {
      return startM + (endM - startM) * fraction;
    },
  };
}

/** The nearest point along the ray where something rises above it, or null. */
function firstBlocker(ray, terrain, obstacles, kFactor, stepM) {
  const { from, to, totalM } = ray;
  let best = null;

  // Obstacles: exact edge crossings.
  for (const c of obstacleCrossings(obstacles, from, to)) {
    const d = c.fraction * totalM;
    if (c.obstacle.type === BLOCKER.FENCE && totalM - d < FENCE_TARGET_CLEARANCE_M) continue;
    const topM = terrain.groundAt(c.e, c.n) + c.obstacle.heightM;
    if (topM + curvatureBulgeM(d, totalM - d, kFactor) > ray.heightAt(c.fraction)) {
      if (!best || d < best.distanceM) {
        best = { type: c.obstacle.type, id: c.obstacle.id, distanceM: d, e: c.e, n: c.n, topM };
      }
    }
  }

  // Terrain: march from antenna toward target, skipping the end points themselves.
  const steps = Math.floor(totalM / stepM);
  for (let s = 1; s < steps; s++) {
    const d = s * stepM;
    if (best && d >= best.distanceM) break;
    const f = d / totalM;
    const e = from.e + (to.e - from.e) * f;
    const n = from.n + (to.n - from.n) * f;
    const groundM = terrain.groundAt(e, n);
    if (groundM + curvatureBulgeM(d, totalM - d, kFactor) > ray.heightAt(f)) {
      best = { type: BLOCKER.TERRAIN, id: null, distanceM: d, e, n, topM: groundM };
      break;
    }
  }
  return best;
}
