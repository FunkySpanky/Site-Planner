# Site Planner POC: working rules

A web tool for planning radar and PTZ camera layouts in 2D and 3D, showing how terrain, buildings and fences cut line of sight. This is a proof of concept. If the company approves it, its R&D team builds the product, so the code must be easy to read and hand over.

## Hard rules

- **Free only.** Every library, basemap and data source must be free for commercial use with no API key and no per-use billing, now or as usage grows. No paid ESRI, Google, Mapbox or Cesium ion services. Record each choice and its license in `docs/decisions.md`.
- **Clean room.** No code, internal structure or data from the company's existing tool. Work from the requirements and open libraries.
- **Synthetic or public data only.** No real security sites, no customer data.
- **Illustration, not a promise.** Every screen that shows coverage states its assumptions: target height, install height, DEM source and resolution.
- **English UI.** Multi-language support is not a priority. Must also work on a phone.

## Code principles

- `src/engine/` is pure JavaScript: no DOM, no map library, no network. It runs in the browser, in a Web Worker, and in Node for tests.
- Every algorithm change adds an analytic test case in `test/` (for example, an obstacle of known height at a known distance makes a dead zone whose length can be computed by hand).
- Units are meters and degrees. Never mix meters and degrees without an explicit conversion and a variable name that says which (`distanceM`, `azimuthDeg`).
- No build step and no bundler. Plain ES modules, third-party code pinned in `vendor/`.
- Small, focused changes, one commit per step.
- Ask before big architecture changes (render engine, data model, server).

## Domain facts

Radar models (the model sets range and beam; the user does not set them separately):

| Model | Range | Horizontal beam | Vertical beam |
|-------|-------|-----------------|---------------|
| SR150 | 150 m | 120° | 30° |
| SR250 | 250 m | 120° | 30° |
| SR500 | 500 m | 120° | 30° |
| SR1000 | 1000 m | 100° | 30° |

- Install height is above ground (AGL). A radar on a building includes the building height.
- Antenna height in calculations = DEM ground height + install height.
- Tilt defaults to 0 (level). Tilt = atan(height difference / horizontal distance), in degrees below the horizon, aiming the beam center at the target point.
- Earth curvature with refraction uses k = 4/3.
- Blind zones are computed per sensor, plus a combined view of what no sensor sees.
- Metrics: coverage % within range, perimeter coverage, dead area in dunams (1 dunam = 1,000 m²).
- One AI server per 10 cameras. This ratio is a setting, not a constant in code.
- Tangential (zero Doppler) movement is not shown or flagged in the tool.

## Out of scope for the POC

Report export and screenshots, MASS YAML import/export, BOM, user accounts and cloud storage, a terrain type layer, detection probability.
