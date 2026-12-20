# Site Planner (POC)

A web tool for planning radar and PTZ camera layouts on real terrain. It shows where terrain, buildings, fences and vegetation cut each sensor's line of sight, in 2D and 3D, instead of a flat nominal range on a map.

This is a proof of concept built so the company can assess the idea before committing R&D effort. Results are a planning aid for illustration, not a guarantee of detection performance.

## Status

| Part | State |
|------|-------|
| Calculation engine (`src/engine/`) | Done, with tests |
| Map app, 2D/3D (`index.html`, `src/map/`, `src/ui/`) | Next |
| Handoff docs (`docs/`) | In progress |

## Run the tests

Needs Node 20 or later. No install step, no dependencies.

```
npm test
```

## Layout

```
src/engine/      pure calculation module: no DOM, no map library, no network
  earth.js       curvature with refraction (k = 4/3), local metric frame
  geometry.js    points, polygons, segment crossings, polylines
  terrain.js     TerrainGrid: ground heights on a regular grid
  sensors.js     radar models, camera limits, tilt, AI server ratio
  obstacles.js   buildings, vegetation polygons, fences
  los.js         line of sight and height profile between two points
  viewshed.js    per-cell status for one sensor (visible, or why not)
  metrics.js     coverage %, dead area in dunams, perimeter coverage
test/            Node tests, each with a hand-checkable expected answer
docs/            decisions log and engine notes
```

## How the engine works

See [docs/engine.md](docs/engine.md). In short: each sensor's range box is sampled on the terrain grid. For each cell, the engine checks range, horizontal sector, vertical beam, then line of sight. Terrain is sampled along the ray; buildings and fences are intersected exactly with the ray. Each cell gets a status: visible, or blind with a reason (terrain, building, vegetation, fence, below beam, above beam). Blind zones are per sensor, and the metrics combine them.

A 1 km radar on a 10 m grid with 50 buildings computes in about 30 ms in Node.

## Rules for contributors

See [CLAUDE.md](CLAUDE.md): free-only dependencies, clean room, synthetic data, tests for every algorithm change.
