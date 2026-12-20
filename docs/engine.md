# Calculation engine

Everything in `src/engine/` is plain JavaScript with no DOM, map or network code. The app runs it in a Web Worker; tests run it in Node.

## Coordinates

The map works in WGS84. The engine works in meters on a local tangent plane centered on the site (`createLocalFrame`). Points are `{ e, n }`: meters east and north of the origin. Error stays under 1 m within about 10 km of the origin, which covers one site. This works anywhere in the world, unlike a national grid such as ITM.

## Inputs

| Input | Shape | Notes |
|-------|-------|-------|
| Terrain | `TerrainGrid` | Ground height per cell, above sea level. Filled by the map layer from DEM tiles. `sourceLabel` feeds the assumptions panel |
| Radar | `{ id, type: 'radar', e, n, model, mountHeightM, azimuthDeg, tiltDeg? }` | Range and beam come from the model table |
| Camera | `{ id, type: 'camera', e, n, mountHeightM, azimuthDeg, panWidthDeg, rangeM, tiltDownLimitDeg?, tiltUpLimitDeg? }` | Lens parameters are not documented yet, so these are generic |
| Building / vegetation | `{ id, footprint: [{e,n}], heightM, kind? }` | Height above ground. `kind: 'vegetation'` for forest drawn as a polygon |
| Fence | `{ id, path: [{e,n}], heightM }` | Height above ground |
| Settings | `targetHeightM` (1.7), `kFactor` (4/3), `camerasPerAiServer` (10) | All user-changeable |

## Rules for one target cell

Checked in this order; the first that applies is the cell's status.

1. **Out of range**: farther than the range, or outside the horizontal sector. Not counted as blind.
2. **Inside obstacle**: the cell is inside a building or vegetation polygon. Not ground a target stands on; excluded from area metrics.
3. **Below / above beam**: the elevation angle from antenna to target (with curvature drop) is outside the vertical beam. For a radar the beam is `-tilt ± vFov/2`. This makes the near blind ring under a pole-mounted radar.
4. **Line of sight**: a straight ray from antenna (ground + mount height) to target (ground + target height).
   - Terrain is sampled every half cell. A point blocks when ground + Earth bulge rises above the ray. Bulge at a point d1 from one end and d2 from the other is `d1 * d2 / (2 k R)`.
   - Buildings, vegetation and fences are intersected exactly with the ray. Each crossing blocks when obstacle top + bulge is above the ray. A sensor inside a polygon (mounted on that roof) ignores it. A fence within 0.5 m of the target is ignored, so cells on a fence line are not counted as hidden by it.
   - The nearest blocker gives the reason: terrain, building, vegetation or fence.

## Known simplifications

- Ground under a building is read at its edges; a building on a steep slope is treated as having a flat top at edge ground + height.
- The DEM (SRTM) is a surface model: some trees and buildings are already in the heights. Drawing them as obstacles too can double-count. To be documented per data source.
- Partial attenuation through vegetation is not modeled; vegetation blocks fully.
- Tangential movement (zero Doppler) is deliberately not modeled or shown.

## Outputs

- `computeViewshed` → `{ sensorId, status: Uint8Array }`, one `CELL` value per terrain cell.
- `sensorMetrics` → in-range, visible and blind area in dunams, coverage %, blind area by reason.
- `combinedMetrics` → union coverage and dead area for a coverage polygon, or for everywhere any sensor reaches.
- `perimeterCoverageExact` → share of a perimeter line seen by at least one sensor, testing each sample point exactly. The app uses this, because the perimeter often runs along a fence. `perimeterCoverage` is the faster cell-based version.
- `heightProfile` → ground, apparent ground (with bulge), ray, obstacle crossings and the first blocker, for the cross-section view.
- `tiltToTargetDeg` → tilt in degrees below the horizon that aims the beam center at a point.
