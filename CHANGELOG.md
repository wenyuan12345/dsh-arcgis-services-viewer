# Changelog

All notable changes to `dsh-arcgis-services-viewer` are documented in this file.

## 0.17.7

- Prebundle common `@arcgis/core` style modules (renderers, symbols, LabelClass, geometryEngine, etc.) in Vite `optimizeDeps.include` to reduce first-paint full reloads when `paint.js` imports them.
- Normalize `package.json` metadata with `npm pkg fix`.
- Add screenshots to the bilingual README.
- Add this changelog.

## 0.17.6

- Make README bilingual (English and Chinese).
- Use the `latest` npm dist-tag in README install instructions.

## 0.17.5

- Simplify README to a user-facing guide without programming/implementation details.

## 0.17.4

- Split documentation into a user-facing README and developer guide (developer guide later removed from the public repository).

## 0.17.3

- Close the basemap menu when clicking outside it, clicking inside the map iframe, pressing Esc, or switching views/sessions.

## 0.17.2

- Composite a white background for no-basemap PNG/JPG/PDF quick exports and fix JPEG data used in image PDFs.

## 0.17.1

- Add `arcgis_list_views`.

## 0.17.0

- Port the GeoView system prompt guide and add live scene snapshots to runtime status and mutation tool results.

## 0.16.0

- Add the ArcGIS paint guide prompt and `arcgis_find_class` tool.

## 0.15.0

- Switch the map runtime to local Vite with the full local `@arcgis/core` package.
