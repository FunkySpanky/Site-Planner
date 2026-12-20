// Writes data/demo-site.json: an invented logistics yard on rolling hills in rural Tuscany.
// Coordinates are laid out in meters around an origin, then converted to lon/lat.
// Run: node tools/make-demo-site.mjs
import { writeFileSync } from 'node:fs';
import { createLocalFrame } from '../src/engine/earth.js';

const frame = createLocalFrame(43.06, 11.6);
const ll = (e, n) => { const p = frame.toLatLon(e, n); return [round(p.lonDeg), round(p.latDeg)]; };
const round = (v) => Math.round(v * 1e6) / 1e6;
const rect = (e0, n0, e1, n1) => [ll(e0, n0), ll(e1, n0), ll(e1, n1), ll(e0, n1)];

const perimeter = [[-720, -230], [80, -260], [110, 40], [60, 260], [-560, 280], [-740, 120]];

const site = {
  format: 'site-planner/1',
  name: 'Demo: Hillside Logistics Yard (synthetic)',
  updatedAt: new Date().toISOString(),
  view: { center: ll(-250, 40), zoom: 14.6 },
  settings: { targetHeightM: 1.7, gridCellM: 10, kFactor: 4 / 3, camerasPerAiServer: 10 },
  sensors: [
    { id: 'radar-nw', type: 'radar', name: 'Radar North-West', color: '#2f6fed', ...pos(-660, 150), model: 'SR500', mountHeightM: 5, azimuthDeg: 110, tiltDeg: 0 },
    { id: 'radar-se', type: 'radar', name: 'Radar South-East', color: '#e5793b', ...pos(70, -230), model: 'SR500', mountHeightM: 5, azimuthDeg: 305, tiltDeg: 0 },
    { id: 'radar-ridge', type: 'radar', name: 'Radar Ridge', color: '#16a37f', ...pos(-330, -560), model: 'SR1000', mountHeightM: 6, azimuthDeg: 5, tiltDeg: 0 },
    { id: 'cam-gate', type: 'camera', name: 'Gate camera', color: '#9b5de5', ...pos(100, 30), mountHeightM: 8, azimuthDeg: 270, panWidthDeg: 360, rangeM: 350, tiltDownLimitDeg: 90, tiltUpLimitDeg: 20 },
  ],
  buildings: [
    { id: 'bldg-warehouse', kind: 'building', name: 'Warehouse', heightM: 11, ring: rect(-380, -60, -240, 10) },
    { id: 'bldg-office', kind: 'building', name: 'Office', heightM: 9, ring: rect(-120, 60, -70, 110) },
    { id: 'bldg-store', kind: 'building', name: 'Cold store', heightM: 8, ring: rect(-560, 120, -470, 170) },
    { id: 'veg-wood', kind: 'vegetation', name: 'Oak wood', heightM: 14, ring: [ll(-660, -170), ll(-540, -190), ll(-500, -90), ll(-600, -40), ll(-680, -80)] },
  ],
  fences: [
    { id: 'fence-perimeter', name: 'Perimeter fence', heightM: 2.5, path: [...perimeter, perimeter[0]].map(([e, n]) => ll(e, n)) },
  ],
  areas: [
    { id: 'area-yard', name: 'Protected yard', ring: perimeter.map(([e, n]) => ll(e, n)), sensorIds: null },
  ],
};

function pos(e, n) { const [lon, lat] = ll(e, n); return { lon, lat }; }

writeFileSync(new URL('../data/demo-site.json', import.meta.url), JSON.stringify(site, null, 2) + '\n');
console.log('wrote data/demo-site.json');
