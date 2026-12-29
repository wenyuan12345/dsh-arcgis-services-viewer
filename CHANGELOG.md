# Changelog

All notable changes to `dsh-arcgis-services-viewer` are documented in this file.

## 0.20.5

- Allow the Electron desktop shell origin `dsh-app://app` through the runtime command gate (with strict exact-origin validation); desktop iframes now post `ready` and accept `syncView` / command messages instead of leaving views stuck in `pending`.
- Route browser-side ArcGIS service requests through a per-server authenticated same-origin host proxy: supports both `http://` and `https://` services, forwards self-signed HTTPS despite Chromium certificate rejection, preserves active Portal tokens, and keeps redirects inside the proxy.
- Add an embedded Electron smoke scenario that loads the runtime inside a `dsh-app://app` parent page and verifies both `ready` and `cmd-reply` across the iframe message channel.
- Extend proxy/Electron smoke coverage for HTTP services, self-signed HTTPS services, and MapImageLayer export rendering.

## 0.20.4

- Bound runtime Portal authentication to 1.5 s (`portalAuthForRuntime`) when the active Portal cannot be reached, returning an unavailable auth state instead of blocking map startup for 30 s; regular Portal operations keep the 30 s default timeout.
- Stop waiting for initial scene layer preloading inside `view.when()` before reporting `ready`, so slow or unreachable Portal/layer requests cannot hold the loading overlay indefinitely; layer syncing continues through the shell `syncView` flow, and a timer fallback ensures the loader is removed even when `requestAnimationFrame` is suspended in hidden windows.
- Add a regression test for an unresponsive Portal during runtime auth and update runtime smoke coverage for the shell-driven layer sync path.

## 0.20.3

- Add optional runtime style helpers (`ctx.styleCategorical`, `ctx.styleChoropleth`, `ctx.labelBy`, `ctx.addTitleCard`, `ctx.addLegend`, `ctx.addOverlay`) with automatic cleanup of their overlays; helpers are explicitly optional and do not replace hand-written renderer JSON, `@arcgis/core` imports or custom code.
- Keep map visualization focused on the ArcGIS service layers: the prompt and tool descriptions now default to renderer/labels/filters/opacity and forbid automatic title/legend cards, decorative backgrounds, large CSS blocks or unrelated DOM unless the user explicitly requests them.
- Enrich service and layer metadata in `arcgis_describe_service` / `arcgis_add_service_to_map`: field aliases/types/coded domains, display field, geometry, spatial reference, full extent, scale range, subtype info, capabilities, default renderer summary, service layer overview and total layer count. Whole MapServer loads persist all sublayer field metadata, and runtime metadata hydration preserves aliases/domains.
- Add optional `include_values` and `value_fields` to `arcgis_add_service_to_map` to fetch feature count, samples, distinct values and numeric min/max/avg in the same tool call; extend `arcgis_query_layer` with field metadata and parallel numeric statistics (with sample fallback).
- Compress the system prompt (about 13.2k → 9.0k characters) and tool descriptions (about 9.5k → 6.6k characters), and stop repeating `runtimeStatus.scene` / `viewMeta` / full view payloads in tool results; the live scene is returned once as `runtimeScene`.
- Add per-tool timing logs (`[dsh-arcgis] tool=... totalMs=... waitRuntimeMs=...`); set `DSH_ARCGIS_TIMING=0` to disable them.
- Improve first-paint behavior: show an immediate staged loading overlay in the map iframe, prefetch initial metadata and modules in parallel, preload the active scene's layers before ready, and dismiss the loader after the first rendered frame. Keep 2D `WebMap`/`MapView` in the static module graph while lazy-loading 3D `WebScene`/`SceneView`, `Basemap`, `Ground` and `ElevationLayer`.
- Wait for Vite dependency optimization to settle before exposing the iframe runtime URL, avoiding a blank first load caused by Vite's post-optimization full reload; add stage boot marks for diagnostics.
- Fix runtime layer id alignment so `ctx.layer()` accepts the stable workspace layer id returned by `arcgis_get_view_info` (in addition to title and URL), preventing a full `paint.js` rewrite after a false “layer not found” error.
- Reduce non-style startup/tool stalls: optional Portal basemap lookups now use a 3 s timeout and a 60 s failure cache, and non-critical runtime-status waits were shortened (`set_basemap` 2.2 s; other mutations 3 s).
- Expand tests to 42 cases (style helpers, service metadata/domains, numeric query stats, tool timing, Portal basemap timeout/cache) and extend Electron E2E coverage for helper overlays, workspace layer id mapping, initial-scene preloading and loader removal.

## 0.20.2

- Reuse already-loaded layers during scene sync: `syncLayers` now fingerprints layer definitions and only loads/reloads new or changed layers, instead of tearing down and reloading every existing layer whenever one layer is added, removed or a basemap changes. This removes repeated ArcGIS metadata/feature requests and map flash when loading several sublayers one by one.
- Add batch sublayer loading to `arcgis_add_service_to_map` / `arcgis_add_layer` via `layer_ids` (e.g. `"0,1,2"` or `"all"` for ArcGIS MapServer / FeatureServer): multiple sublayers are added in one tool call and one runtime sync, and the result message lists each layer's persisted fields so the assistant can write styles without another inspection round.
- Update the prompt to prefer one batch load for multi-sublayer services and to skip a separate `arcgis_describe_service` call when a direct URL/Portal item is already clear enough for `arcgis_add_service_to_map`.
- Cache `describeService` metadata per source/token/layer/URL for 60 s (bounded, cloned results) to avoid repeating the same ArcGIS REST metadata requests between describe and add calls.
- Poll `/state` at 500 ms while the workbench is visible (3 s hidden), shortening runtime sync detection after Host mutations.
- Extend the Electron E2E smoke test to add layers in two sync steps (`[A,B]` then `[A,B,C]`) and assert every layer's metadata is requested exactly once while the first two requests run in parallel.

## 0.20.1

- Expand the Electron runtime E2E smoke test (`npm run smoke:runtime`) into a regression suite covering: real `paint.js` file edit -> Vite HMR -> applied scene snapshot; PNG/JPG screenshot export; parallel multi-layer sync against a mock CORS ArcGIS FeatureServer with reversed response delays (asserts max metadata concurrency 3, scene layer order A/B/C and zoom to the last zoomable layer); non-JS asset write through the Host HTTP API -> immediate paint rerun via `reloadTargetForWrite`; and zero external network requests.
- Move the Electron main-process harness into `scripts/smoke-electron-main.cjs` (configured via `SMOKE_*` env vars), prewarm Vite before launching Electron, and include captured stdout/stderr when the child times out.

## 0.20.0

- Add full UI localization for the workbench and settings page via `src/i18n.js`: all static labels, placeholders, status messages and client-side errors now follow the DSH locale (zh/en), with basemap titles translated by id/text and Chinese kept as the fallback.
- Add Portal search pagination: `portal.searchItemsPage` / `searchPortal` accept a 1-based `start` and return `total`, `nextStart`, `hasMore`; `arcgis_search_portal` (and `GET /portal/search`) accept `start`, include pagination info in the result, and tell the assistant the next `start` value.
- Make non-JS asset/file writes update promptly: writing `assets/*` or non-JS files under `src/` now nudges the Vite HMR boundary for `src/paint.js` (`reloadTargetForWrite`), so `writeViewFile` gets an immediate runtime applied report instead of waiting for the `/state` poll + `reapply` path. JS/ESM helpers are still hot-reloaded directly.
- Add tests for i18n dictionaries, Portal search pagination and non-JS write reload targets (32 tests total).

## 0.19.3

- Warm up the Vite runtime earlier: the session header launcher calls `POST /prewarm` as soon as it mounts, which starts Vite and pre-transforms the active view's `runtime/core.js` and `src/paint.js` (including dependency optimization) in the background before the ArcGIS panel is opened.
- Add `GET /pending` combining pending jobs and focus signals into one request; the launcher now polls this single endpoint every 600 ms when visible (3 s when hidden, first poll 300 ms) instead of two endpoints every 1.2 s, shortening agent-triggered panel auto-open latency.
- `ViteRuntimeManager.prewarm` deduplicates concurrent calls per view, caches warmed views and clears the cache when the view is released or the runtime stops.

## 0.19.2

- Add an explicit task-intent gate to the prompt: "load/add a service" requests must stop after loading and must not auto-style or write `paint.js`; styling/visualization only starts when the user asks for colors, styles, labels or visualization (or asks to load and style together).
- Clarify in the `arcgis_add_service_to_map` result that a load-only request ends there, and align the `arcgis_add_service_to_map` / `arcgis_write_paint` tool descriptions so the assistant never auto-styles after a load-only request.

## 0.19.1

- Replace the styling "1+1" prompt with a Draft-first two-phase workflow: the first draft is written as one complete `paint.js` design and handed to the user for review without screenshot self-review or self-initiated rewrites; only user-requested previews/exports or a user-feedback adjustment round may use one `arcgis_print_view` + `read_image` diagnosis followed by one responsive rewrite.
- Align tool wording with Draft-first: remove "Only change one aspect per call" from `arcgis_write_paint`, state that `arcgis_print_view` must never be used to self-review the first draft, and append a first-draft hand-off reminder to successful `arcgis_write_paint` results and the `get_view_info` hint.

## 0.19.0

- Remove the disabled layout-printing and Portal-writing code paths: dropped legacy server/GP-server print helpers, the `/print/layout`, `/print/options` and `/portal/print-services` APIs, the runtime `printMap` command chain and unused Portal write/token-refresh/3D-basemap helpers. Quick screenshot export (PNG/JPG/image PDF) is unchanged.
- Consolidate shared logic: Portal URL normalization now lives in `server/portal-url.cjs`, default Portal search item types are exported once from `portal.cjs`, and layer kind to ArcGIS class names live in `runtime-template/runtime/layer-kinds.js` for both Host tools and the browser runtime.
- Shorten the duplicated `arcgis_add_layer` alias description so tool schemas share less repeated text.
- CI and npm publish workflows now run `git diff --exit-code -- client.js` after `npm run build`, catching stale committed client bundles.

## 0.18.11

- Speed up `arcgis_query_layer`: count, sample and distinct-value queries now run concurrently (up to 5 distinct fields in parallel) instead of stacking round trips.
- Speed up style debugging: the workbench fetches `/state` immediately when the runtime reports `applied` / `error`, reports the fresh revision so HMR results reach the waiting tool without the 1-second poll delay, and skips the duplicate `reapply` once HMR already applied that revision.
- Poll host-side runtime status every 50 ms instead of 120 ms while a tool is waiting for paint application.

## 0.18.10

- Cache workspace state in memory (invalidated on every workspace mutation) and slow UI polling while the page is hidden, reducing idle CPU and disk reads.
- Skip no-op camera/extent writes and stop creating `.bak` copies for per-view state persistence; the workbench also skips unchanged view-state posts.
- Load synced layers with bounded concurrency (4 at a time), preserve `scene.json` layer order afterwards and zoom once to the last zoomable layer.
- Cache Portal basemap galleries per portal/account with TTL, in-flight deduplication and bounded parallel Web Map data fetches; bound the ArcGIS service directory caches to avoid growth after token refresh.
- Escape quotes/backslashes in Portal search queries, reject ambiguous service title matches instead of silently picking the first result, report the actual Portal item layer count, and keep the current basemap label setting when `arcgis_set_basemap` omits `labels`.

## 0.18.9

- Harden the runtime Portal credential lifecycle: switching portals or signing out now clears old `IdentityManager` credentials and replaces the request interceptor, scoped to the active portal host only.
- Repair corrupt JSON files from `.bak` and stop overwriting a valid backup with corrupt primary content on the next write.
- Enforce same-origin (`Origin`/`Host`, `Sec-Fetch-Site`) and JSON `Content-Type` checks on the local HTTP API; remove wildcard CORS headers and add `nosniff`.
- Authenticate shell <-> runtime `postMessage` commands with a per-workbench token, explicit parent origin and `targetOrigin`.
- Resolve the Tianditu token in one server-side place (custom token can be cleared from settings; the runtime no longer carries the default key) and stop reusing a stored Portal password after the portal URL or username changes.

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
