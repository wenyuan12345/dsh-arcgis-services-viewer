// Spatial-reference rules for basemaps, matching GeoView:
// the view's spatial reference is authoritative; when a selected basemap uses
// another SR, the view SR is switched and the runtime is rebuilt.
import { TIANDITU_BASEMAPS, basemapDefinition } from './config.js';

export function basemapSpatialReference(basemap) {
  if (!basemap || basemap.kind === 'none' || String(basemap.id || '') === 'none') return null;
  const direct = Number(basemap.spatialReference);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const id = String(basemap.id || '');
  if (basemap.kind === 'tianditu' || id.startsWith('tianditu-')) {
    return id.endsWith('-w') ? 3857 : Number(TIANDITU_BASEMAPS[id]?.spatialReference) || 4490;
  }
  const layerSr = Number(basemap.baseMapLayers?.[0]?.spatialReference);
  return Number.isFinite(layerSr) && layerSr > 0 ? layerSr : null;
}

export function effectiveViewSpatialReference(view) {
  const explicit =
    view?.spatialReference === null || view?.spatialReference === undefined
      ? null
      : Number(view.spatialReference) || null;
  if (explicit) return explicit;
  return view?.viewType === 'local-scene' ? 4326 : 3857;
}

export function resolveBasemapSpatialReference(view, basemap) {
  const currentSr = effectiveViewSpatialReference(view);
  const targetSr = basemapSpatialReference(basemap);
  if (!targetSr) return { currentSr, targetSr: currentSr, changed: false };
  if (view?.viewType === 'global-scene' && targetSr !== 3857) {
    throw new Error('全球场景只能使用球面墨卡托（3857）底图');
  }
  return { currentSr, targetSr, changed: currentSr !== targetSr };
}

// Pick a compatible default basemap for a newly created view. An explicit view
// SR wins; otherwise the configured basemap's SR becomes the view SR.
export function resolveNewViewBasemap(viewer = {}, { viewType = 'map', spatialReference = null } = {}) {
  const requested =
    spatialReference === null || spatialReference === undefined
      ? null
      : Number(spatialReference) || null;
  const labels = viewer.defaultLabels !== false;
  const none = basemapDefinition('none');
  const configuredId = String(viewer.defaultBasemap || 'none');
  if (configuredId === 'none' || !TIANDITU_BASEMAPS[configuredId]) {
    return { spatialReference: requested, basemap: none };
  }
  if (requested && requested !== 3857 && requested !== 4490) {
    return { spatialReference: requested, basemap: none };
  }
  let id = configuredId;
  const wantW = requested === 3857 || (!requested && viewType === 'global-scene');
  if (wantW && !id.endsWith('-w')) id = `${id}-w`;
  if (requested === 4490 && id.endsWith('-w')) id = id.slice(0, -2);
  const item = TIANDITU_BASEMAPS[id];
  if (!item) return { spatialReference: requested, basemap: none };
  if (viewType === 'global-scene' && item.spatialReference !== 3857) {
    return { spatialReference: requested, basemap: none };
  }
  return {
    spatialReference: requested ?? item.spatialReference,
    basemap: basemapDefinition(id, { labels }),
  };
}
