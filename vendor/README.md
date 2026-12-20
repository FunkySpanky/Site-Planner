# Vendored libraries

Pinned copies, so the app needs no build step and no CDN at runtime.

| Library | Version | License | Files |
|---------|---------|---------|-------|
| [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) | 6.23.0 | BSD-3-Clause | `maplibre-gl/` (ES module build + its worker module, CSS) |
| [togeojson](https://github.com/placemark/togeojson) | 7.1.4 | BSD-2-Clause | `togeojson/togeojson.es.mjs` |

To update: `npm pack <name>@<version>`, copy the same files from `package/dist`, and update this table.
