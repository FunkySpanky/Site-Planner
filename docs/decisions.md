# Decisions log

Full comparison with sources: [tech decisions doc](https://claude.ai/artifact/TeJbW7K3Wdsk2U9y9s8SNx). Approved 2026-12-20.

| Area | Choice | License / cost | Why |
|------|--------|----------------|-----|
| Map engine | MapLibre GL JS | BSD-3, free, no key | One map for 2D and 3D (camera pitch), built-in terrain, native extrusions |
| 3D beams | Custom WebGL layer inside MapLibre | Our code | Radar beam shape from the model table, not editable |
| Terrain | Terrain Tiles on AWS (Terrarium PNG, mostly SRTM ~30 m) | Mostly public domain sources, free public bucket | Global, already tiled, MapLibre reads it directly |
| Terrain, later | Copernicus DEM GLO-30, self-hosted | Copernicus licence, free with source notice | More accurate; production path |
| Basemap | OpenFreeMap (OpenStreetMap vector tiles) | Free, no key, self-hostable | Street and topo map |
| Satellite | Sentinel-2 10 m, self-cut tiles for the demo area (not built yet) | Copernicus data, commercial use allowed with attribution | Only free commercial option. Sharper imagery is a company cost decision |
| Ruled out | EOxCloudless, Esri, Google, Mapbox, Bing imagery | Paid or non-commercial | Breaks the free-only rule |
| Calculation | In the browser (Web Worker), pure engine module | Our code | Interactive, no server |
| Coordinates | WGS84 for the map; local metric tangent plane per site for math | | Works worldwide (ITM only works in Israel) |
| Import | GeoJSON, KML/KMZ (togeojson 7.1.4, BSD-2); DXF as a stretch goal | Open source | Parsing is independent of the map library |
| Map library version | MapLibre GL JS 6.23.0, vendored | BSD-3 | See `vendor/README.md` |
| Storage | JSON site file (download/upload) + browser autosave | | No server for the POC |
| Hosting | Static files, no build step; runs locally for the presentation | | Any static host works later |

| Demo site | Invented yard on farmland near San Quirico d'Orcia, Tuscany | Public map data only | Rolling hills show terrain shadows clearly; not a security site |
| Screen layout (v0.2) | Dark left site panel with collapsible sections, edit form docked at its bottom, square map buttons top left, layer list top right, "Current Site" box bottom left | Our code | Matches the layout existing customers already know, so the POC does not feel foreign. Written from scratch from screenshots of the layout only, no code or assets reused |
| Vegetation in 3D | Trees (trunk + stacked crown rings) scattered inside the polygon, bushes under 3 m; MapLibre fill-extrusion | Our code | Display only. The engine still treats vegetation as a solid block of the set height |
| View from sensor | MapLibre `calculateCameraOptionsFromTo` + `jumpTo` with camera elevation, 55° field of view | Our code | Shows one sensor's seen / not seen from its own position |
