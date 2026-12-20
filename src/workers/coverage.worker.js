// Runs the engine off the main thread so the map stays smooth while coverage recomputes.
//
// Messages in:
//   { type: 'terrain', grid: {originE, originN, cellSizeM, cols, rows, heightsM, sourceLabel} }
//   { type: 'compute', jobId, scene }       scene in local meters, see src/coverage.js
//   { type: 'profile', jobId, scene, from, to }
// Messages out:
//   { type: 'result', jobId, viewsheds: [{sensorId, status}], sensorStats, areaStats, overall }
//   { type: 'profile', jobId, profile }

import {
  TerrainGrid, createObstacleSet, computeViewshed, sensorMetrics, combinedMetrics,
  polygonMask, heightProfile, beamOf, CELL, perimeterCoverageExact,
} from '../engine/index.js';

let terrain = null;

self.onmessage = (event) => {
  const msg = event.data;
  try {
    if (msg.type === 'terrain') {
      terrain = new TerrainGrid(msg.grid);
    } else if (msg.type === 'compute') {
      self.postMessage(compute(msg), collectBuffers());
    } else if (msg.type === 'profile') {
      self.postMessage({ type: 'profile', jobId: msg.jobId, profile: profile(msg) });
    }
  } catch (err) {
    self.postMessage({ type: 'error', jobId: msg.jobId, message: String(err?.message ?? err) });
  }
};

let pendingBuffers = [];
function collectBuffers() {
  const b = pendingBuffers;
  pendingBuffers = [];
  return b;
}

function compute({ jobId, scene }) {
  if (!terrain) throw new Error('No terrain loaded');
  const obstacles = createObstacleSet(scene);
  const opts = { targetHeightM: scene.settings.targetHeightM, kFactor: scene.settings.kFactor };

  const viewsheds = scene.sensors.map((sensor) => computeViewshed({ terrain, obstacles, sensor, ...opts }));

  const sensorStats = {};
  scene.sensors.forEach((sensor, k) => {
    sensorStats[sensor.id] = { ...sensorMetrics(terrain, viewsheds[k]), ...groundRange(sensor, viewsheds[k]) };
  });

  const areaStats = {};
  for (const area of scene.areas) {
    const mask = polygonMask(terrain, area.ring);
    const attached = viewsheds.filter((v) => !area.sensorIds || area.sensorIds.includes(v.sensorId));
    areaStats[area.id] = {
      combined: combinedMetrics(terrain, attached, mask),
      perimeter: perimeterCoverageExact({
        terrain, obstacles, ...opts,
        sensors: scene.sensors.filter((s) => !area.sensorIds || area.sensorIds.includes(s.id)),
        perimeterPath: [...area.ring, area.ring[0]],
      }),
      perSensor: Object.fromEntries(attached.map((v) => [v.sensorId, sensorMetrics(terrain, v, mask)])),
    };
  }

  const overall = combinedMetrics(terrain, viewsheds);
  for (const v of viewsheds) pendingBuffers.push(v.status.buffer);
  return { type: 'result', jobId, viewsheds, sensorStats, areaStats, overall };
}

/** Lowest ground inside the sensor's coverage, to suggest tilt on hilly sites. */
function groundRange(sensor, viewshed) {
  const beam = beamOf(sensor);
  const antennaGroundM = terrain.groundAt(beam.e, beam.n);
  let minGroundM = Infinity;
  for (let idx = 0; idx < viewshed.status.length; idx++) {
    const s = viewshed.status[idx];
    if (s === CELL.OUT_OF_RANGE || s === CELL.INSIDE_OBSTACLE) continue;
    const h = terrain.heightsM[idx];
    if (h < minGroundM) minGroundM = h;
  }
  return { antennaGroundM, minGroundM: Number.isFinite(minGroundM) ? minGroundM : antennaGroundM };
}

function profile({ scene, from, to }) {
  if (!terrain) throw new Error('No terrain loaded');
  const obstacles = createObstacleSet(scene);
  return heightProfile({ terrain, obstacles, from, to, kFactor: scene.settings.kFactor, samples: 240 });
}
