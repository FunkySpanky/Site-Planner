// The map: base style, site layers, coverage image, 2D/3D switching.

import * as maplibregl from '../../vendor/maplibre-gl/maplibre-gl.mjs';
import { baseStyle } from './baseStyle.js';
import { areasGeoJson, buildingsGeoJson, fencesGeoJson, fenceWallsGeoJson, rangesGeoJson, polesGeoJson } from './siteLayers.js';
import { paintCoverage, gridCorners } from './coverageImage.js';
import { createBeamLayer } from './beamLayer.js';
import { store, on } from '../state.js';

export { maplibregl };

const EMPTY = { type: 'FeatureCollection', features: [] };
const TRANSPARENT_PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const INK = '#1f2937';
const ACCENT = '#2f6fed';

export let map;
export let beams;

export function createMap(container) {
  const site = store.site;
  map = new maplibregl.Map({
    container,
    style: baseStyle(),
    center: site.view?.center ?? [11.6, 43.06],
    zoom: site.view?.zoom ?? 14.5,
    pitch: 0,
    maxPitch: 75,
    attributionControl: { compact: true },
    doubleClickZoom: true,
    dragRotate: true,
    pitchWithRotate: true,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  map.on('load', () => {
    addSiteLayers();
    syncSite();
    syncUi();
    on('site', syncSite);
    on('selection', syncSite);
    on('results', syncCoverage);
    on('ui', syncUi);
    on('terrain', () => { syncCoverage(); beams.refresh(); });
  });
  return map;
}

function addSiteLayers() {
  const before = 'place-label';
  for (const id of ['areas', 'buildings', 'fences', 'fenceWalls', 'ranges', 'poles', 'draft', 'probe']) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
  }
  map.addSource('coverage', { type: 'image', url: TRANSPARENT_PX, coordinates: [[0, 0.0001], [0.0001, 0.0001], [0.0001, 0], [0, 0]] });

  // Coverage areas: a light wash and a dark dashed outline.
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': INK, 'fill-opacity': ['case', ['get', 'selected'], 0.08, 0.03] } }, before);
  map.addLayer({ id: 'coverage', type: 'raster', source: 'coverage', paint: { 'raster-opacity': 1, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, before);
  map.addLayer({
    id: 'area-line', type: 'line', source: 'areas',
    paint: { 'line-color': ['case', ['get', 'selected'], ACCENT, INK], 'line-width': ['case', ['get', 'selected'], 2.5, 1.6], 'line-dasharray': [3, 2] },
  }, before);
  map.addLayer({
    id: 'range-line', type: 'line', source: 'ranges',
    paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.8, 'line-dasharray': [2, 2] },
  }, before);

  // Buildings and vegetation: flat in 2D, extruded in 3D.
  const bColor = ['case', ['==', ['get', 'bkind'], 'vegetation'], '#6f9a64', '#8b95a5'];
  map.addLayer({
    id: 'building-fill', type: 'fill', source: 'buildings',
    paint: { 'fill-color': bColor, 'fill-opacity': 0.75 },
  }, before);
  map.addLayer({
    id: 'building-line', type: 'line', source: 'buildings',
    paint: { 'line-color': ['case', ['get', 'selected'], ACCENT, '#4b5563'], 'line-width': ['case', ['get', 'selected'], 2.5, 1] },
  }, before);
  map.addLayer({
    id: 'building-3d', type: 'fill-extrusion', source: 'buildings', layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': ['case', ['get', 'selected'], ACCENT, bColor],
      'fill-extrusion-height': ['get', 'heightM'],
      'fill-extrusion-opacity': 0.92,
    },
  });

  // Fences.
  map.addLayer({
    id: 'fence-line', type: 'line', source: 'fences',
    paint: { 'line-color': ['case', ['get', 'selected'], ACCENT, '#374151'], 'line-width': ['case', ['get', 'selected'], 3.5, 2.2] },
  }, before);
  map.addLayer({
    id: 'fence-hit', type: 'line', source: 'fences', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 14 },
  }, before);
  map.addLayer({
    id: 'fence-3d', type: 'fill-extrusion', source: 'fenceWalls', layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': '#4b5563', 'fill-extrusion-height': ['get', 'heightM'], 'fill-extrusion-opacity': 0.95 },
  });

  // Sensor poles (3D only) and beams.
  map.addLayer({
    id: 'pole-3d', type: 'fill-extrusion', source: 'poles', layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'heightM'], 'fill-extrusion-opacity': 1 },
  });
  beams = createBeamLayer(maplibregl);
  map.addLayer(beams.layer);

  // Height-profile line and the drawing preview.
  map.addLayer({ id: 'probe-line', type: 'line', source: 'probe', paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [1, 1.5] } });
  map.addLayer({ id: 'draft-fill', type: 'fill', source: 'draft', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ACCENT, 'fill-opacity': 0.12 } });
  map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': ACCENT, 'line-width': 2, 'line-dasharray': [2, 1] } });
  map.addLayer({
    id: 'draft-points', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 2 },
  });
}

function syncSite() {
  if (!map?.getSource('areas')) return;
  const { site, selection } = store;
  map.getSource('areas').setData(areasGeoJson(site, selection));
  map.getSource('buildings').setData(buildingsGeoJson(site, selection));
  map.getSource('fences').setData(fencesGeoJson(site, selection));
  map.getSource('fenceWalls').setData(fenceWallsGeoJson(site));
  map.getSource('ranges').setData(rangesGeoJson(site));
  map.getSource('poles').setData(polesGeoJson(site));
  beams.setSensors(site.sensors, selection?.kind === 'sensor' ? selection.id : null);
  syncCoverage();
}

function syncCoverage() {
  const src = map?.getSource('coverage');
  if (!src) return;
  const r = store.results;
  if (!r) {
    src.updateImage({ url: TRANSPARENT_PX, coordinates: [[0, 0.0001], [0.0001, 0.0001], [0.0001, 0], [0, 0]] });
    return;
  }
  const focusId = store.selection?.kind === 'sensor' ? store.selection.id : null;
  const canvas = paintCoverage({ grid: r.grid, viewsheds: r.viewsheds, sensors: store.site.sensors, layers: store.ui.layers, focusId });
  src.updateImage({ url: canvas.toDataURL(), coordinates: gridCorners(r.grid, r.frame) });
}

let lastView3d = null;
function syncUi() {
  if (!map?.getLayer('coverage')) return;
  const { view3d, layers } = store.ui;
  const vis = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('hillshade', layers.hillshade);
  vis('range-line', layers.ranges);
  vis('building-fill', !view3d);
  vis('building-3d', view3d);
  vis('fence-3d', view3d);
  vis('pole-3d', view3d);
  beams.setVisible(view3d && layers.beams);

  if (view3d !== lastView3d) {
    if (view3d) {
      map.setTerrain({ source: 'terrainDem', exaggeration: 1 });
      map.easeTo({ pitch: 62, bearing: map.getBearing() || -20, duration: 900 });
      map.once('idle', () => beams.refresh());
    } else if (lastView3d !== null) {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, duration: 700 });
    }
    lastView3d = view3d;
  }
  syncCoverage();
}

export function setDraft(geojson) {
  map?.getSource('draft')?.setData(geojson ?? EMPTY);
}

export function setProbeLine(geojson) {
  map?.getSource('probe')?.setData(geojson ?? EMPTY);
}

export function flyToSite(site) {
  if (site.view) {
    map.jumpTo({ center: site.view.center, zoom: site.view.zoom });
    return;
  }
  const pts = [...site.sensors.map((s) => [s.lon, s.lat]), ...site.areas.flatMap((a) => a.ring)];
  if (!pts.length) return;
  const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
  pts.forEach((p) => b.extend(p));
  map.fitBounds(b, { padding: 80, duration: 0, maxZoom: 16 });
}
