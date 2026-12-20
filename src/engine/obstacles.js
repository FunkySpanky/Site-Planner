// Buildings (polygons) and fences (polylines) with heights above ground.
// Dense forest is drawn as a building polygon with kind 'vegetation', as in the existing workflow.
//
// Obstacles are tested exactly against each ray (segment crossings), not rasterized,
// so a 2 m fence is as precise as a 50 m building, whatever the grid size.

import { boundsOf, pointInPolygon, segmentIntersection, segmentTouchesBounds } from './geometry.js';

export const OBSTACLE_TYPE = Object.freeze({
  BUILDING: 'building',
  VEGETATION: 'vegetation',
  FENCE: 'fence',
});

/**
 * @param {object} p
 * @param {Array<{id, footprint: {e,n}[], heightM: number, kind?: 'building'|'vegetation'}>} [p.buildings]
 * @param {Array<{id, path: {e,n}[], heightM: number}>} [p.fences]
 */
export function createObstacleSet({ buildings = [], fences = [] } = {}) {
  return {
    buildings: buildings.map((b) => ({
      id: b.id,
      type: b.kind === OBSTACLE_TYPE.VEGETATION ? OBSTACLE_TYPE.VEGETATION : OBSTACLE_TYPE.BUILDING,
      heightM: b.heightM,
      footprint: b.footprint,
      box: boundsOf(b.footprint),
    })),
    fences: fences.map((f) => ({
      id: f.id,
      type: OBSTACLE_TYPE.FENCE,
      heightM: f.heightM,
      path: f.path,
      box: boundsOf(f.path),
    })),
  };
}

/** The building or vegetation polygon containing a point, or null. */
export function polygonObstacleAt(obstacles, p) {
  for (const b of obstacles.buildings) {
    if (p.e < b.box.minE || p.e > b.box.maxE || p.n < b.box.minN || p.n > b.box.maxN) continue;
    if (pointInPolygon(p, b.footprint)) return b;
  }
  return null;
}

/**
 * Every place the ray from a to b crosses an obstacle edge.
 * Returns [{ fraction, obstacle, e, n }] where fraction is 0 at a and 1 at b.
 * A polygon that contains a (a sensor mounted on that roof) is skipped.
 */
export function obstacleCrossings(obstacles, a, b) {
  const hits = [];
  for (const bld of obstacles.buildings) {
    if (!segmentTouchesBounds(a, b, bld.box)) continue;
    if (pointInPolygon(a, bld.footprint)) continue;
    const ring = bld.footprint;
    for (let i = 0; i < ring.length; i++) {
      const q1 = ring[i];
      const q2 = ring[(i + 1) % ring.length];
      if (q1.e === q2.e && q1.n === q2.n) continue; // closing point repeated
      const hit = segmentIntersection(a, b, q1, q2);
      if (hit) hits.push(crossing(a, b, hit.t, bld));
    }
  }
  for (const fence of obstacles.fences) {
    if (!segmentTouchesBounds(a, b, fence.box)) continue;
    for (let i = 1; i < fence.path.length; i++) {
      const hit = segmentIntersection(a, b, fence.path[i - 1], fence.path[i]);
      if (hit) hits.push(crossing(a, b, hit.t, fence));
    }
  }
  return hits;
}

function crossing(a, b, t, obstacle) {
  return { fraction: t, obstacle, e: a.e + (b.e - a.e) * t, n: a.n + (b.n - a.n) * t };
}
