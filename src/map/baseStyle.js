// A quiet, light basemap so coverage colors stand out.
// Data: OpenStreetMap vector tiles served by OpenFreeMap (free, no key). Terrain: Terrain Tiles on AWS.

import { DEM_TILE_URL, DEM_ATTRIBUTION } from './dem.js';

const OSM_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

const C = {
  land: '#f4f3ef',
  water: '#c9dcea',
  waterLine: '#a9c6dc',
  green: '#e3ead8',
  wood: '#d8e3cc',
  farmland: '#efeee6',
  residential: '#ecebe6',
  roadMajor: '#ffffff',
  roadMajorCase: '#d6d3cb',
  roadMinor: '#ffffff',
  roadMinorCase: '#dedbd3',
  track: '#c9c2b2',
  building: '#e2dfd8',
  buildingLine: '#d2cec5',
  label: '#4b5563',
  labelHalo: 'rgba(255,255,255,0.9)',
};

const demSource = (withAttribution) => ({
  type: 'raster-dem',
  tiles: [DEM_TILE_URL],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: 14,
  ...(withAttribution ? { attribution: DEM_ATTRIBUTION } : {}),
});

export function baseStyle() {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    // Sky and haze for 3D views that look toward the horizon.
    sky: {
      'sky-color': '#a9c4e0',
      'horizon-color': '#e8eef3',
      'fog-color': '#eef1f3',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.6,
      'atmosphere-blend': 0,
    },
    sources: {
      osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: OSM_ATTRIBUTION },
      // Two DEM sources: MapLibre recommends separate sources for 3D terrain and hillshade.
      terrainDem: demSource(true),
      hillshadeDem: demSource(false),
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': C.land } },
      {
        id: 'landcover-wood', type: 'fill', source: 'osm', 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'forest']]],
        paint: { 'fill-color': C.wood },
      },
      {
        id: 'landcover-grass', type: 'fill', source: 'osm', 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['grass', 'scrub']]],
        paint: { 'fill-color': C.green, 'fill-opacity': 0.7 },
      },
      {
        id: 'landuse-residential', type: 'fill', source: 'osm', 'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'suburb', 'neighbourhood', 'industrial', 'commercial']]],
        paint: { 'fill-color': C.residential },
      },
      {
        id: 'hillshade', type: 'hillshade', source: 'hillshadeDem',
        paint: {
          'hillshade-exaggeration': 0.7,
          'hillshade-shadow-color': '#5c6470',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#8a8f96',
        },
      },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': C.water } },
      {
        id: 'waterway', type: 'line', source: 'osm', 'source-layer': 'waterway',
        paint: { 'line-color': C.waterLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 16, 2.5] },
      },
      {
        id: 'road-track', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 13,
        filter: ['in', ['get', 'class'], ['literal', ['track', 'path']]],
        paint: { 'line-color': C.track, 'line-width': 1, 'line-dasharray': [2, 2] },
      },
      {
        id: 'road-minor-case', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 12,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMinorCase, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 17, 9] },
      },
      {
        id: 'road-minor', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 12,
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMinor, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.5, 17, 7] },
      },
      {
        id: 'road-major-case', type: 'line', source: 'osm', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMajorCase, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1, 17, 14] },
      },
      {
        id: 'road-major', type: 'line', source: 'osm', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadMajor, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 17, 11] },
      },
      {
        id: 'osm-building', type: 'fill', source: 'osm', 'source-layer': 'building', minzoom: 14,
        paint: { 'fill-color': C.building, 'fill-outline-color': C.buildingLine },
      },
      {
        id: 'place-label', type: 'symbol', source: 'osm', 'source-layer': 'place',
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'hamlet']]],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 12],
        },
        paint: { 'text-color': C.label, 'text-halo-color': C.labelHalo, 'text-halo-width': 1.4 },
      },
    ],
  };
}
