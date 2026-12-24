# Changelog

All notable changes to `dsh-arcgis-services-viewer` are documented in this file.

## 0.18.8

- Tighten the styling prompt to the "1+1" mode: write the complete design in the first `arcgis_write_paint` call, allow at most one visual check, and at most one corrective rewrite (total writes <= 2).
- Align the general styling guidance so complete designs are written in one pass instead of incrementally refreshing step by step.

## 0.18.7

- Add prompt convergence rules for ordinary map styling tasks: cap `arcgis_write_paint` and visual-check rounds, deliver a draft first, and refine only on request.
- Forbid using computer-use / screenshot cropping / pixel-level coordinate calibration to fine-tune labels or DOM overlays during normal styling.
- Clarify that `arcgis_print_view` captures the map canvas only (no `paint.js` DOM overlays) and that `paint.js` must be edited via `arcgis_write_paint`.

## 0.18.6

- Fix `arcgis_get_view_info` returning `null` for optional object fields (`portalItem`, `runtimeStatus`, `runtimeScene`), which failed DSH tool output validation before the runtime reported status.
- Fix `arcgis_describe_service` returning non-lossless JSON (`layerId: undefined` on URL services), and sanitize all tool outputs to strict lossless JSON.
- Read the service `initialExtent` from ArcGIS metadata, persist it with the layer, and prefer it when auto-zooming after adding a layer (falling back to `fullExtent`, then still clamping to `minScale` / `maxScale`).

## 0.18.5

- Respect layer `minScale` / `maxScale` when auto-zooming after adding a layer: if fitting the layer extent would put the view outside the layer's visible scale range, clamp the view to an allowed scale around the layer center.
- Report per-layer and per-sublayer scale limits (`minScale`, `maxScale`, `outOfScale`) in the runtime scene snapshot.
- Surface out-of-scale warnings in `arcgis_add_service_to_map`, `arcgis_write_paint`, `arcgis_list_layers`, `arcgis_get_view_info` and the Agent prompt so hidden layers are not reported as visible.
- Read `effectiveMinScale` / `effectiveMaxScale` from ArcGIS service metadata, show scale limits in `arcgis_describe_service` summaries, and persist `minScale` / `maxScale` in `scene.json`.

## 0.18.4

- Force basemap reapplication on the first runtime sync after a view is (re)mounted, such as after closing and reopening the ArcGIS sidebar tab.
- Reapply basemaps when the live map has no basemap base layers.
- Force basemap updates triggered by manual basemap selection or label toggles.

## 0.18.3

- Fix Tianditu basemaps disappearing after reloading a normal view, including when switching back from a read-only Portal view.
- Apply persisted Tianditu basemaps during runtime startup and reapply basemaps when the live runtime basemap is out of sync.

## 0.18.2

- Show the current plugin version in the global settings page.
- Expose the plugin version from `/health` and `/config` API responses, read from `package.json`.

## 0.18.1

- Expand the bilingual README with a categorized list of supported ArcGIS, OGC, data-source and Portal item types.
- Document global settings, including the settings page workflow, `config.json` location, example configuration and field reference.

## 0.18.0

- Add read-only Portal Web Map / Web Scene support via `arcgis_open_portal_item`.
- Read-only Portal items load from `portal-item.json` with their own basemap, layers and viewpoint; reuse an existing read-only view for the same item.
- Read-only views reject layer, basemap, spatial reference, paint and file mutations in Host tools, API and the workbench; the map iframe shows a read-only badge and disables the basemap menu.
- Anonymous Portal item data reads are supported for public Web Map / Web Scene items.
- Runtime keeps the Web Map / Web Scene basemap and layers intact, reports the live scene snapshot, and ignores `portal-item.json` writes in the Vite watcher.
- `arcgis_list_layers`, `arcgis_get_view_info`, `arcgis_list_views` and `arcgis_query_layer` show/use runtime layers for read-only views.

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
