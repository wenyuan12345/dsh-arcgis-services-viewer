/** Shared constants between Host tools, HTTP API and the client workbench. */
export const PLUGIN_NAME = 'dsh-arcgis-services-viewer';
export const API_PREFIX = '/api/dsh-arcgis-services-viewer';
export const WORKSPACE_DIR_NAME = '.dsh-arcgis-services-viewer';
export const RUNTIME_PATH = `${API_PREFIX}/runtime/index.html`;

export const TOOL_NAMES = {
  ping: 'arcgis_ping',
  searchPortal: 'arcgis_search_portal',
  describeService: 'arcgis_describe_service',
  addLayer: 'arcgis_add_layer',
  addService: 'arcgis_add_service_to_map',
  listLayers: 'arcgis_list_layers',
  queryLayer: 'arcgis_query_layer',
  removeLayer: 'arcgis_remove_layer',
  listBasemaps: 'arcgis_list_basemaps',
  setBasemap: 'arcgis_set_basemap',
  createView: 'arcgis_create_view',
  listViews: 'arcgis_list_views',
  switchView: 'arcgis_switch_view',
  printView: 'arcgis_print_view',
  writePaint: 'arcgis_write_paint',
  writeViewFile: 'arcgis_write_view_file',
  listViewFiles: 'arcgis_list_view_files',
  getViewInfo: 'arcgis_get_view_info',
  findClass: 'arcgis_find_class',
  openPortalItem: 'arcgis_open_portal_item',
};
