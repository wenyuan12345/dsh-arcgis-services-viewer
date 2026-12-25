// Shared layer kind -> @arcgis/core class names. Used by the browser runtime
// and by the Host tools when formatting scene snapshots.
export const LAYER_KIND_CLASS_NAMES = {
  feature: 'FeatureLayer',
  dynamic: 'MapImageLayer',
  tile: 'TileLayer',
  wmts: 'WMTSLayer',
  'imagery-tile': 'ImageryTileLayer',
  geojson: 'GeoJSONLayer',
  csv: 'CSVLayer',
  wfs: 'WFSLayer',
  subtype: 'SubtypeGroupLayer',
  '3dtiles': 'IntegratedMesh3DTilesLayer',
  voxel: 'VoxelLayer',
  'oriented-imagery': 'OrientedImageryLayer',
  imagery: 'ImageryLayer',
  wms: 'WMSLayer',
  'vector-tile': 'VectorTileLayer',
  'ogc-feature': 'OGCFeatureLayer',
  scene: 'SceneLayer',
  'point-cloud': 'PointCloudLayer',
  'building-scene': 'BuildingSceneLayer',
  'integrated-mesh': 'IntegratedMeshLayer',
};

export const LAYER_KINDS = Object.keys(LAYER_KIND_CLASS_NAMES);
