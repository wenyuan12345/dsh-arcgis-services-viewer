// Compatibility ESM wrapper around the GeoView ArcGIS REST client.
import arcgis from './arcgis.cjs';
import serviceUrl from './service-url.cjs';

export const describeService = arcgis.describeService;
export const hasFeatureServer = arcgis.hasFeatureServer;
export const hasFeatureServerUrl = arcgis.hasFeatureServerUrl;
export const fetchJson = arcgis.fetchJson;
export const normalizeServiceRef = serviceUrl.normalizeServiceRef;
export const serviceNameFromUrl = serviceUrl.serviceNameFromUrl;
export const shouldUsePortalToken = serviceUrl.shouldUsePortalToken;
export const displayNameForItem = serviceUrl.displayNameForItem;
