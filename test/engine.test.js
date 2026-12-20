// Engine tests. Each case has an answer that can be worked out by hand; the working is in the comments.
// Run: npm test   (Node 20+, no dependencies)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TerrainGrid, createObstacleSet, createLocalFrame, curvatureDropM, lineOfSight, heightProfile,
  classifyPoint, computeViewshed, sensorMetrics, combinedMetrics, perimeterCoverage, polygonMask,
  CELL, BLOCKER, perimeterCoverageExact, tiltToTargetDeg, tiltRecommended, aiServersNeeded, samplePolyline, angleDiffDeg, azimuthDeg,
} from '../src/engine/index.js';

const close = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} expected ${expected} ± ${tol}, got ${actual}`);

function flatTerrain(halfSizeM, cellSizeM = 5, heightM = 0) {
  return TerrainGrid.fromSampler({
    minE: -halfSizeM, minN: -halfSizeM, maxE: halfSizeM, maxN: halfSizeM, cellSizeM,
    sampleGroundM: () => heightM, sourceLabel: 'test flat',
  });
}

const noObstacles = createObstacleSet();

// ---------- basics ----------

test('curvature drop at 10 km with k = 4/3 is 5.89 m', () => {
  // d^2 / (2 k R) = 1e8 / (2 * 4/3 * 6371008.8) = 5.886 m
  close(curvatureDropM(10_000), 5.886, 0.001);
});

test('tilt example from the spec: 22.31 m over 140.56 m is 9.0 degrees', () => {
  close(tiltToTargetDeg({ antennaHeightM: 122.31, targetHeightM: 100, horizontalDistanceM: 140.56 }), 9.02, 0.01);
  assert.equal(tiltRecommended(99), false);
  assert.equal(tiltRecommended(101), true);
});

test('AI servers: one per 10 cameras, ratio is a setting', () => {
  assert.equal(aiServersNeeded(0), 0);
  assert.equal(aiServersNeeded(10), 1);
  assert.equal(aiServersNeeded(25), 3);
  assert.equal(aiServersNeeded(25, 5), 5);
});

test('local frame round-trips and 1/1000 degree of latitude is ~111 m', () => {
  const frame = createLocalFrame(31.5, 34.9);
  const p = frame.toLocal(31.501, 34.9);
  close(p.n, 111.19, 0.01);
  const back = frame.toLatLon(p.e, p.n);
  close(back.latDeg, 31.501, 1e-9);
});

test('geometry helpers', () => {
  assert.equal(angleDiffDeg(350, 10), 20);
  assert.equal(angleDiffDeg(90, 270), 180);
  close(azimuthDeg({ e: 0, n: 0 }, { e: 1, n: 0 }), 90, 1e-9);
  const pts = samplePolyline([{ e: 0, n: 0 }, { e: 10, n: 0 }], 3).map((p) => p.e);
  assert.deepEqual(pts, [0, 3, 6, 9, 10]);
});

// ---------- line of sight ----------

test('Earth curvature hides a ground target beyond the radio horizon', () => {
  // Antenna 2 m, target at 0 m, flat Earth surface.
  // Blocked when the bulge d(D-d)/(2kR) exceeds the ray 2(D-d)/D for some d < D,
  // i.e. when D > sqrt(4 k R) = 5,829 m.
  const terrain = TerrainGrid.fromSampler({
    minE: -100, minN: -100, maxE: 100, maxN: 7000, cellSizeM: 100, sampleGroundM: () => 0,
  });
  const from = { e: 0, n: 0, heightAglM: 2 };
  assert.equal(lineOfSight({ terrain, obstacles: noObstacles, from, to: { e: 0, n: 5600, heightAglM: 0 } }).visible, true);
  const far = lineOfSight({ terrain, obstacles: noObstacles, from, to: { e: 0, n: 6100, heightAglM: 0 } });
  assert.equal(far.visible, false);
  assert.equal(far.blocker.type, BLOCKER.TERRAIN);
});

test('height profile reports the fence as the first blocker', () => {
  const terrain = flatTerrain(600);
  const obstacles = createObstacleSet({ fences: [{ id: 'f1', path: [{ e: -300, n: 100 }, { e: 300, n: 100 }], heightM: 2.5 }] });
  const prof = heightProfile({
    terrain, obstacles, from: { e: 0, n: 0, heightAglM: 3 }, to: { e: 0, n: 300, heightAglM: 1 },
  });
  assert.equal(prof.blocker.type, BLOCKER.FENCE);
  assert.equal(prof.blocker.id, 'f1');
  close(prof.blocker.distanceM, 100, 1e-6);
  assert.equal(prof.crossings.length, 1);
  assert.equal(prof.points.length, 201);
});

// ---------- per-point classification ----------

const radarAtOrigin = (overrides = {}) => ({
  id: 'r1', type: 'radar', model: 'SR500', e: 0, n: 0, mountHeightM: 3, azimuthDeg: 0, ...overrides,
});

test('fence shadow length matches the hand calculation', () => {
  // Radar 3 m, fence 2.5 m at 100 m, target 1 m. The ray clears the fence when
  // 3 - (3 - 1) * 100 / D >= 2.5, i.e. D >= 400 m. So the shadow runs from 100 m to 400 m.
  const terrain = flatTerrain(600);
  const obstacles = createObstacleSet({ fences: [{ id: 'f1', path: [{ e: -300, n: 100 }, { e: 300, n: 100 }], heightM: 2.5 }] });
  const at = (n) => classifyPoint({ terrain, obstacles, sensor: radarAtOrigin(), point: { e: 0, n }, targetHeightM: 1 });
  assert.equal(at(90), CELL.VISIBLE);
  assert.equal(at(150), CELL.BLOCKED_FENCE);
  assert.equal(at(390), CELL.BLOCKED_FENCE);
  assert.equal(at(410), CELL.VISIBLE);
});

test('building shadow uses the far edge of the roof', () => {
  // Radar 20 m, building 10 m tall from 100 m to 120 m, target 1.7 m.
  // Far edge: 20 - 18.3 * 120 / D >= 10  ->  D >= 219.6 m (the near edge alone would give 183 m).
  const terrain = flatTerrain(400);
  const obstacles = createObstacleSet({
    buildings: [{ id: 'b1', heightM: 10, footprint: [{ e: -50, n: 100 }, { e: 50, n: 100 }, { e: 50, n: 120 }, { e: -50, n: 120 }] }],
  });
  const sensor = radarAtOrigin({ model: 'SR250', mountHeightM: 20 });
  const at = (n) => classifyPoint({ terrain, obstacles, sensor, point: { e: 0, n } });
  assert.equal(at(110), CELL.INSIDE_OBSTACLE);
  assert.equal(at(200), CELL.BLOCKED_BUILDING);
  assert.equal(at(215), CELL.BLOCKED_BUILDING);
  assert.equal(at(225), CELL.VISIBLE);
});

test('vegetation drawn as a polygon blocks like a building but reports its own reason', () => {
  const terrain = flatTerrain(400);
  const obstacles = createObstacleSet({
    buildings: [{ id: 'v1', kind: 'vegetation', heightM: 12, footprint: [{ e: -50, n: 100 }, { e: 50, n: 100 }, { e: 50, n: 140 }, { e: -50, n: 140 }] }],
  });
  assert.equal(classifyPoint({ terrain, obstacles, sensor: radarAtOrigin(), point: { e: 0, n: 200 } }), CELL.BLOCKED_VEGETATION);
});

test('a radar mounted on a roof is not blocked by its own building', () => {
  const terrain = flatTerrain(400);
  const obstacles = createObstacleSet({
    buildings: [{ id: 'b1', heightM: 10, footprint: [{ e: -10, n: -10 }, { e: 10, n: -10 }, { e: 10, n: 10 }, { e: -10, n: 10 }] }],
  });
  const sensor = radarAtOrigin({ mountHeightM: 13 }); // 10 m roof + 3 m pole
  assert.equal(classifyPoint({ terrain, obstacles, sensor, point: { e: 0, n: 200 } }), CELL.VISIBLE);
});

test('near blind ring under the 30 degree vertical beam', () => {
  // Radar 10 m, target 1.7 m, level beam: lower edge at -15 degrees.
  // Under the beam while 8.3 / d > tan(15)  ->  d < 31.0 m.
  const terrain = flatTerrain(200);
  const sensor = radarAtOrigin({ mountHeightM: 10 });
  const at = (n) => classifyPoint({ terrain, obstacles: noObstacles, sensor, point: { e: 0, n } });
  assert.equal(at(28), CELL.BELOW_BEAM);
  assert.equal(at(34), CELL.VISIBLE);
});

test('tilting the radar down shrinks the near blind ring', () => {
  // Tilt 10 degrees: lower edge at -25 degrees -> ring ends at 8.3 / tan(25) = 17.8 m.
  const terrain = flatTerrain(200);
  const sensor = radarAtOrigin({ mountHeightM: 10, tiltDeg: 10 });
  const at = (n) => classifyPoint({ terrain, obstacles: noObstacles, sensor, point: { e: 0, n } });
  assert.equal(at(28), CELL.VISIBLE);
  assert.equal(at(16), CELL.BELOW_BEAM);
});

test('a steep slope can rise above the beam', () => {
  // Ground jumps to 100 m at 100 m north. Target at 150 m: atan(96.7 / 150) = 32.8 degrees > 15.
  const terrain = TerrainGrid.fromSampler({
    minE: -200, minN: -200, maxE: 200, maxN: 200, cellSizeM: 5, sampleGroundM: (e, n) => (n > 100 ? 100 : 0),
  });
  const sensor = radarAtOrigin({ mountHeightM: 5 });
  assert.equal(classifyPoint({ terrain, obstacles: noObstacles, sensor, point: { e: 0, n: 150 } }), CELL.ABOVE_BEAM);
});

test('a ridge hides what is behind it but its top is visible', () => {
  // 30 m ridge between 300 m and 320 m north, radar 5 m.
  const terrain = TerrainGrid.fromSampler({
    minE: -100, minN: -100, maxE: 100, maxN: 600, cellSizeM: 5,
    sampleGroundM: (e, n) => (n >= 300 && n <= 320 ? 30 : 0),
  });
  const sensor = radarAtOrigin({ mountHeightM: 5 });
  const at = (n) => classifyPoint({ terrain, obstacles: noObstacles, sensor, point: { e: 0, n } });
  assert.equal(at(200), CELL.VISIBLE);
  assert.equal(at(310), CELL.VISIBLE);
  assert.equal(at(420), CELL.BLOCKED_TERRAIN);
});

test('range and sector limits', () => {
  const terrain = flatTerrain(400);
  const sensor = radarAtOrigin({ model: 'SR250' });
  const at = (e, n) => classifyPoint({ terrain, obstacles: noObstacles, sensor, point: { e, n } });
  assert.equal(at(0, 260), CELL.OUT_OF_RANGE); // beyond 250 m
  assert.equal(at(0, -100), CELL.OUT_OF_RANGE); // behind
  assert.equal(at(100, 100), CELL.VISIBLE); // 45 degrees, inside the 120 degree sector
  assert.equal(at(100, 40), CELL.OUT_OF_RANGE); // 68 degrees, outside
});

// ---------- full viewshed and metrics ----------

test('open ground: covered area equals the sector area', () => {
  // SR250, 120 degree sector: area = (120/360) * pi * 250^2 = 65,450 m^2 = 65.45 dunam.
  // Mount = target height, so there is no near ring.
  const terrain = flatTerrain(300, 5);
  const sensor = radarAtOrigin({ model: 'SR250', mountHeightM: 1.7 });
  const vs = computeViewshed({ terrain, obstacles: noObstacles, sensor });
  const m = sensorMetrics(terrain, vs);
  close(m.inRangeDunam, 65.45, 65.45 * 0.03, 'sector area');
  close(m.coveragePct, 100, 0.5);
});

test('fence shadow area matches the integral of the hand calculation', () => {
  // From the fence case: in direction theta the shadow runs from 100/cos(theta)
  // to min(400/cos(theta), 500). Area = integral of (r2^2 - r1^2)/2 over the 120 degree sector.
  const terrain = flatTerrain(550, 5);
  const obstacles = createObstacleSet({ fences: [{ id: 'f1', path: [{ e: -400, n: 100 }, { e: 400, n: 100 }], heightM: 2.5 }] });
  const vs = computeViewshed({ terrain, obstacles, sensor: radarAtOrigin(), targetHeightM: 1 });
  const m = sensorMetrics(terrain, vs);

  let expectedM2 = 0;
  const steps = 2000;
  const half = Math.PI / 3;
  for (let s = 0; s < steps; s++) {
    const theta = -half + ((s + 0.5) / steps) * 2 * half;
    const r1 = 100 / Math.cos(theta);
    const r2 = Math.min(400 / Math.cos(theta), 500);
    expectedM2 += ((r2 * r2 - r1 * r1) / 2) * ((2 * half) / steps);
  }
  close(m.blindByReasonDunam.fence, expectedM2 / 1000, (expectedM2 / 1000) * 0.03, 'fence shadow');
});

test('two radars facing each other cover each other\'s shadow', () => {
  // A short wall between them: each radar is blind behind it, the pair is not.
  const terrain = flatTerrain(300, 5);
  const obstacles = createObstacleSet({ fences: [{ id: 'w', path: [{ e: -20, n: 0 }, { e: 20, n: 0 }], heightM: 4 }] });
  const south = { id: 's', type: 'radar', model: 'SR150', e: 0, n: -100, mountHeightM: 3, azimuthDeg: 0 };
  const north = { id: 'n', type: 'radar', model: 'SR150', e: 0, n: 100, mountHeightM: 3, azimuthDeg: 180 };
  const vsS = computeViewshed({ terrain, obstacles, sensor: south });
  const vsN = computeViewshed({ terrain, obstacles, sensor: north });
  const area = polygonMask(terrain, [{ e: -30, n: -40 }, { e: 30, n: -40 }, { e: 30, n: 40 }, { e: -30, n: 40 }]);

  assert.ok(sensorMetrics(terrain, vsS, area).blindByReasonDunam.fence > 0);
  assert.ok(sensorMetrics(terrain, vsN, area).blindByReasonDunam.fence > 0);
  const both = combinedMetrics(terrain, [vsS, vsN], area);
  close(both.coveragePct, 100, 0.01);
  assert.equal(both.deadDunam, 0);
});

test('perimeter coverage: line partly in a fence shadow', () => {
  // Same fence case. A line from 300 m to 450 m north: 300-400 m is in shadow, so about 1/3 of it is seen.
  const terrain = flatTerrain(550, 5);
  const obstacles = createObstacleSet({ fences: [{ id: 'f1', path: [{ e: -400, n: 100 }, { e: 400, n: 100 }], heightM: 2.5 }] });
  const vs = computeViewshed({ terrain, obstacles, sensor: radarAtOrigin(), targetHeightM: 1 });
  const p = perimeterCoverage(terrain, [vs], [{ e: 0, n: 300 }, { e: 0, n: 450 }]);
  close(p.lengthM, 150, 1e-9);
  close(p.coveragePct, 33.3, 5);
  close(p.uncoveredM, 100, 8);
});

test('perimeter on a fence line: exact sampling counts the fence line itself as seen', () => {
  // Square yard with a 2.5 m fence along its edge, radar 5 m high in the middle facing north.
  // Every point on the north fence line is in range, in sector and not behind anything
  // (fences within 0.5 m of the target are ignored), so the north side is 100% seen.
  const terrain = flatTerrain(300, 10);
  const north = [{ e: -60, n: 100 }, { e: 60, n: 100 }];
  const obstacles = createObstacleSet({ fences: [{ id: 'f', path: north, heightM: 2.5 }] });
  const sensor = { id: 'r', type: 'radar', model: 'SR250', e: 0, n: 0, mountHeightM: 5, azimuthDeg: 0 };
  const exact = perimeterCoverageExact({ terrain, obstacles, sensors: [sensor], perimeterPath: north, spacingM: 5 });
  close(exact.coveragePct, 100, 1e-9);
});
