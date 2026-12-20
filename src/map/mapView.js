// The map: base style, site layers, coverage image, 2D/3D switching.

import * as maplibregl from '../../vendor/maplibre-gl/maplibre-gl.mjs';
import { baseStyle } from './baseStyle.js';
import { areasGeoJson, buildingsGeoJson, fencesGeoJson, rangesGeoJson, polesGeoJson } from './siteLayers.js';
import { treesGeoJson, fence3dGeoJson, fencePatternImage, treePatternImage } from './vegetation.js';
import { paintCoverage, gridCorners } from './coverageImage.js';
import { createBeamLayer } from './beamLayer.js';
import { store, on } from '../state.js';

export { maplibregl };

const EMPTY = { type: 'FeatureCollection', features: [] };
const TRANSPARENT_PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const INK = '#2a2d30';
const ACCENT = '#f39c32'; // selection and drawing, same orange as the edit mode
const BUILDING = '#9aa3ad';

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
    maxPitch: 85,
    attributionControl: { compact: true },
    doubleClickZoom: true,
    dragRotate: true,
    pitchWithRotate: true,
  });
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

  map.on('load', () => {
    addSiteLayers();
    syncSite();
    syncUi();
    on('site', syncSite);
    on('selection', syncSite);
    on('results', syncCoverage);
    on('ui', (patch) => { if (patch && 'sensorView' in patch) syncSite(); syncUi(); });
    on('terrain', () => { syncCoverage(); beams.refresh(); });
    let vegKey = '';
    on('site', () => {
      // Trees are rebuilt only when vegetation or fences change, not on every edit.
      const key = JSON.stringify([store.site.buildings.filter((b) => b.kind === 'vegetation'), store.site.fences]);
      if (key !== vegKey) { vegKey = key; syncVegetation(); }
    });
    syncVegetation();
  });
  return map;
}

function addSiteLayers() {
  const before = 'place-label';
  for (const id of ['areas', 'buildings', 'fences', 'ranges', 'poles', 'trees', 'fencePosts', 'fencePanels', 'draft', 'probe']) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
  }
  map.addSource('coverage', { type: 'image', url: TRANSPARENT_PX, coordinates: [[0, 0.0001], [0.0001, 0.0001], [0.0001, 0], [0, 0]] });
  map.addImage('fence-pattern', fencePatternImage(2), { pixelRatio: 2 });
  map.addImage('tree-pattern', treePatternImage(2), { pixelRatio: 2 });

  const isVeg = ['==', ['get', 'bkind'], 'vegetation'];
  const notVeg = ['!=', ['get', 'bkind'], 'vegetation'];

  // Coverage areas: a faint wash and a thin dashed outline (an orange outline when selected).
  map.addLayer({ id: 'area-fill', type: 'fill', source: 'areas', paint: { 'fill-color': INK, 'fill-opacity': ['case', ['get', 'selected'], 0.1, 0.03] } }, before);
  map.addLayer({ id: 'coverage', type: 'raster', source: 'coverage', paint: { 'raster-opacity': 1, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, before);
  map.addLayer({
    id: 'area-line', type: 'line', source: 'areas',
    paint: { 'line-color': ['case', ['get', 'selected'], ACCENT, INK], 'line-width': ['case', ['get', 'selected'], 2.5, 1], 'line-opacity': ['case', ['get', 'selected'], 1, 0.6], 'line-dasharray': [4, 3] },
  }, before);
  map.addLayer({
    id: 'range-line', type: 'line', source: 'ranges',
    paint: { 'line-color': ['get', 'color'], 'line-width': 1.3, 'line-opacity': 0.85 },
  }, before);

  // Vegetation: a tree-tops pattern on the ground (2D and 3D) and 3D trees.
  map.addLayer({ id: 'veg-fill', type: 'fill', source: 'buildings', filter: isVeg, paint: { 'fill-pattern': 'tree-pattern' } }, before);
  map.addLayer({
    id: 'veg-line', type: 'line', source: 'buildings', filter: isVeg,
    paint: { 'line-color': ['case', ['get', 'selected'], ACCENT, '#3f6b30'], 'line-width': ['case', ['get', 'selected'], 2.5, 1] },
  }, before);

  // Buildings: flat in 2D, extruded in 3D.
  map.addLayer({ id: 'building-fill', type: 'fill', source: 'buildings', filter: notVeg, paint: { 'fill-color': BUILDING, 'fill-opacity': 0.9 } }, before);
  map.addLayer({
    id: 'building-line', type: 'line', source: 'buildings', filter: notVeg,
    paint: { 'line-color': ['case', ['get', 'selected'], ACCENT, '#5b636c'], 'line-width': ['case', ['get', 'selected'], 2.5, 1] },
  }, before);

  // Fences: a fence symbol (wires and posts) along the line in 2D.
  map.addLayer({
    id: 'fence-select', type: 'line', source: 'fences', filter: ['get', 'selected'],
    layout: { 'line-join': 'round' }, paint: { 'line-color': ACCENT, 'line-width': 12, 'line-opacity': 0.55 },
  }, before);
  map.addLayer({
    id: 'fence-line', type: 'line', source: 'fences',
    layout: { 'line-join': 'round' }, paint: { 'line-pattern': 'fence-pattern', 'line-width': 10 },
  }, before);
  map.addLayer({
    id: 'fence-hit', type: 'line', source: 'fences', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 14 },
  }, before);

  // 3D-only layers.
  map.addLayer({
    id: 'building-3d', type: 'fill-extrusion', source: 'buildings', filter: notVeg, layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': ['case', ['get', 'selected'], ACCENT, '#b3b9c0'], 'fill-extrusion-height': ['get', 'heightM'], 'fill-extrusion-opacity': 0.95 },
  });
  const part3d = (id, source, opacity) => map.addLayer({
    id, type: 'fill-extrusion', source, layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-base': ['get', 'baseM'], 'fill-extrusion-height': ['get', 'topM'], 'fill-extrusion-opacity': opacity },
  });
  part3d('trees-3d', 'trees', 1);
  part3d('fence-posts-3d', 'fencePosts', 1);
  part3d('fence-panels-3d', 'fencePanels', 0.22);
  map.addLayer({
    id: 'pole-3d', type: 'fill-extrusion', source: 'poles', layout: { visibility: 'none' },
    paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'heightM'], 'fill-extrusion-opacity': 1 },
  });
  beams = createBeamLayer(maplibregl);
  map.addLayer(beams.layer);

  // Height-profile line and the drawing preview.
  map.addLayer({ id: 'probe-line', type: 'line', source: 'probe', paint: { 'line-color': ACCENT, 'line-width': 2.5, 'line-dasharray': [1, 1.5] } });
  map.addLayer({ id: 'draft-fill', type: 'fill', source: 'draft', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': ACCENT, 'fill-opacity': 0.15 } });
  map.addLayer({ id: 'draft-line', type: 'line', source: 'draft', filter: ['!=', ['geometry-type'], 'Point'], paint: { 'line-color': ACCENT, 'line-width': 2, 'line-dasharray': [2, 1] } });
  map.addLayer({
    id: 'draft-points', type: 'circle', source: 'draft', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 4.5, 'circle-color': '#fff', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 2 },
  });
}

function syncVegetation() {
  if (!map?.getSource('trees')) return;
  map.getSource('trees').setData(treesGeoJson(store.site));
  const { posts, panels } = fence3dGeoJson(store.site);
  map.getSource('fencePosts').setData(posts);
  map.getSource('fencePanels').setData(panels);
}

function syncSite() {
  if (!map?.getSource('areas')) return;
  const { site, selection } = store;
  map.getSource('areas').setData(areasGeoJson(site, selection));
  map.getSource('buildings').setData(buildingsGeoJson(site, selection));
  map.getSource('fences').setData(fencesGeoJson(site, selection));
  const focusId = selection?.kind === 'sensor' ? selection.id : null;
  map.getSource('ranges').setData(rangesGeoJson(site, focusId));
  map.getSource('poles').setData(polesGeoJson(site, store.ui.sensorView?.sensorId));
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
  for (const id of ['trees-3d', 'fence-posts-3d', 'fence-panels-3d', 'pole-3d']) vis(id, view3d);
  beams.setVisible(view3d && layers.beams && !store.ui.sensorView);

  if (view3d !== lastView3d) {
    if (view3d) {
      map.setTerrain({ source: 'terrainDem', exaggeration: 1 });
      if (!store.ui.sensorView) map.easeTo({ pitch: 62, bearing: map.getBearing() || -20, duration: 900 });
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

export function flyToSite(site, animate = false) {
  if (site.view && !animate) {
    map.jumpTo({ center: site.view.center, zoom: site.view.zoom });
    return;
  }
  const pts = [...site.sensors.map((s) => [s.lon, s.lat]), ...site.areas.flatMap((a) => a.ring)];
  if (!pts.length) return;
  const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
  pts.forEach((p) => b.extend(p));
  map.fitBounds(b, { padding: 80, duration: animate ? 800 : 0, maxZoom: 16, pitch: store.ui.view3d ? 62 : 0 });
}
