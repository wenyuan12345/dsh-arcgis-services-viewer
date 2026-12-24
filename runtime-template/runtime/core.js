// Runtime Core：由 GeoTask 提供，Agent 不应修改本目录。
// 职责：地图初始化、命令通道、用户代码宿主、HMR 接收、场景回读。
import esriConfig from '@arcgis/core/config.js';
import WebMap from '@arcgis/core/WebMap.js';
import WebScene from '@arcgis/core/WebScene.js';
import Basemap from '@arcgis/core/Basemap.js';
import Ground from '@arcgis/core/Ground.js';
import ElevationLayer from '@arcgis/core/layers/ElevationLayer.js';
import IdentityManager from '@arcgis/core/identity/IdentityManager.js';
import Extent from '@arcgis/core/geometry/Extent.js';
import * as print from '@arcgis/core/rest/print.js';
import PrintTemplate from '@arcgis/core/rest/support/PrintTemplate.js';
import PrintParameters from '@arcgis/core/rest/support/PrintParameters.js';

import * as userModule from '../src/paint.js';
import { createPortalAuthManager } from './portal-auth.js';
import { createCommandGate } from './command-gate.js';

// 导出单页时由页面注入 __GEOVIEW_EXPORT__，不依赖工作空间文件和外层窗口。
const EXPORT = globalThis.__GEOVIEW_EXPORT__ || null;
const PLUGIN_PARAMS = new URLSearchParams(location.search);
const PLUGIN_VIEW_ID = PLUGIN_PARAMS.get('viewId') || '';
const PLUGIN_SESSION_ID = PLUGIN_PARAMS.get('sessionId') || '';
const PLUGIN_API_PREFIX = '/api/dsh-arcgis-services-viewer';
const COMMAND_GATE = createCommandGate({
  embedded: Boolean(window.parent && window.parent !== window),
  token: PLUGIN_PARAMS.get('cmdToken') || '',
  parentOrigin: PLUGIN_PARAMS.get('parentOrigin') || '',
  selfWindow: window,
  parentWindow: window.parent,
});

// 用什么拿什么：视图类和图层类都按实际需要动态加载。
// 静态的 import() 说明符能让 Vite 预构建扫描到，不会在第一次使用时触发重载。
const VIEW_LOADERS = {
  map: () => import('@arcgis/core/views/MapView.js'),
  scene: () => import('@arcgis/core/views/SceneView.js'),
};

const LAYER_LOADERS = {
  feature: () => import('@arcgis/core/layers/FeatureLayer.js'),
  dynamic: () => import('@arcgis/core/layers/MapImageLayer.js'),
  tile: () => import('@arcgis/core/layers/TileLayer.js'),
  wmts: () => import('@arcgis/core/layers/WMTSLayer.js'),
  'imagery-tile': () => import('@arcgis/core/layers/ImageryTileLayer.js'),
  geojson: () => import('@arcgis/core/layers/GeoJSONLayer.js'),
  csv: () => import('@arcgis/core/layers/CSVLayer.js'),
  wfs: () => import('@arcgis/core/layers/WFSLayer.js'),
  subtype: () => import('@arcgis/core/layers/SubtypeGroupLayer.js'),
  '3dtiles': () => import('@arcgis/core/layers/IntegratedMesh3DTilesLayer.js'),
  voxel: () => import('@arcgis/core/layers/VoxelLayer.js'),
  'oriented-imagery': () => import('@arcgis/core/layers/OrientedImageryLayer.js'),
  scene: () => import('@arcgis/core/layers/SceneLayer.js'),
  'point-cloud': () => import('@arcgis/core/layers/PointCloudLayer.js'),
  'building-scene': () => import('@arcgis/core/layers/BuildingSceneLayer.js'),
  'integrated-mesh': () => import('@arcgis/core/layers/IntegratedMeshLayer.js'),
  imagery: () => import('@arcgis/core/layers/ImageryLayer.js'),
  wms: () => import('@arcgis/core/layers/WMSLayer.js'),
  'vector-tile': () => import('@arcgis/core/layers/VectorTileLayer.js'),
  'ogc-feature': () => import('@arcgis/core/layers/OGCFeatureLayer.js'),
};

async function loadLayerClass(kind) {
  const loader = LAYER_LOADERS[kind];
  if (!loader) throw new Error(`不支持的图层类型：${kind}`);
  return (await loader()).default;
}

// 导出页面的 SDK 来自官方 CDN，assetsPath 交给 SDK 按模块地址推导；
// 应用内仍然用打包时复制到 public/assets 的静态资源。
if (!globalThis.__GEOVIEW_EXPORT_BUILD__) esriConfig.assetsPath = '/assets';

const MODE = (() => {
  const value = String(
    new URLSearchParams(location.search).get('mode') || EXPORT?.mode || 'map'
  );
  return value === 'global' || value === 'local' ? value : 'map';
})();

const TASK_SR = (() => {
  const raw = String(
    new URLSearchParams(location.search).get('sr') ?? EXPORT?.sr ?? ''
  ).trim();
  if (!raw || raw.toLowerCase() === 'auto') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
})();

const ViewClass = (await (MODE === 'map' ? VIEW_LOADERS.map() : VIEW_LOADERS.scene())).default;

const INITIAL_EXTENTS = {
  4326: {
    xmin: 73,
    ymin: 18,
    xmax: 135,
    ymax: 54,
    spatialReference: { wkid: 4326 },
  },
  4490: {
    xmin: 90.9842980887858,
    ymin: 21.571933695084,
    xmax: 122.96477417578762,
    ymax: 42.794532425031434,
    spatialReference: { wkid: 4490 },
  },
  3857: {
    xmin: 10128325.73342705,
    ymin: 2460207.7007711087,
    xmax: 13688376.046758553,
    ymax: 5280749.695699376,
    spatialReference: { wkid: 3857 },
  },
};

const INITIAL_CAMERAS = {
  4326: {
    position: { x: 108.94, y: 34.32, z: 2500, spatialReference: { wkid: 4326 } },
    heading: 0,
    tilt: 45,
  },
  4490: {
    position: { x: 108.94, y: 34.32, z: 2500, spatialReference: { wkid: 4490 } },
    heading: 0,
    tilt: 45,
  },
  3857: {
    position: { x: 12127000, y: 4070000, z: 2500, spatialReference: { wkid: 3857 } },
    heading: 0,
    tilt: 45,
  },
};

const GLOBAL_CAMERA = {
  position: { latitude: 34.32, longitude: 108.94, z: 2_000_000 },
  heading: 0,
  tilt: 45,
};

// 3D 场景在创建 SceneView 前就要有底图，否则 SceneView 可能一直等空间参考。
// scene.json 由主进程在创建视图时写入默认底图；Agent 后续切换会更新同一字段。
const INITIAL_SCENE = globalThis.__GEOVIEW_EXPORT_BUILD__
  ? EXPORT?.scene || null
  : await fetch('scene.json')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);

// 服务查看器全局配置：天地图浏览器端 Token 等，由主进程通过本地接口提供。
// 导出页面没有本地服务，改从内联 payload 读取；缺省回退到内置 Token。
const VIEWER_CONFIG = globalThis.__GEOVIEW_EXPORT_BUILD__
  ? EXPORT?.viewerConfig || null
  : await fetch('/viewer-config.json')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);

// 3D 场景图层通常带 Portal item，SDK 会额外读取门户项目；把活动 Portal 的
// token 注入到同源请求，避免在 iframe 里弹登录框，也让 3D 服务请求带认证。
// 导出页面不携带任何凭据：私有图层由使用者在浏览器里自行登录或无法访问。
const portalAuth = createPortalAuthManager({ esriConfig, IdentityManager });

function applyPortalAuth(auth) {
  if (globalThis.__GEOVIEW_EXPORT_BUILD__) return false;
  return portalAuth.apply(auth);
}

async function refreshPortalAuth() {
  if (globalThis.__GEOVIEW_EXPORT_BUILD__) return false;
  try {
    const res = await fetch('/portal.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const auth = await res.json();
    return applyPortalAuth(auth);
  } catch {
    return false;
  }
}

const PORTAL_AUTH = globalThis.__GEOVIEW_EXPORT_BUILD__
  ? null
  : await fetch('/portal.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
applyPortalAuth(PORTAL_AUTH);

// 导出页面只带门户地址，不带 token；这样私有图层会向正确的 Portal 请求登录，
// 而不是弹到默认的 www.arcgis.com。
if (EXPORT?.portalUrl) {
  try {
    esriConfig.portalUrl = String(EXPORT.portalUrl).replace(/\/+$/, '');
  } catch {
    /* 地址不合法时保留 SDK 默认值 */
  }
}

const INITIAL_BASEMAP = INITIAL_SCENE?.basemap
  ? await portalBasemapFrom(INITIAL_SCENE.basemap)
  : null;
const INITIAL_BASEMAP_SR = Number(INITIAL_SCENE?.basemap?.spatialReference) || null;

// 只读 Portal 条目：主进程把 item data 写成 portal-item.json，运行时直接按
// WebMap / WebScene 文档加载，避免把每个图层都转换成 GeoView 的 scene.json。
const PORTAL_SNAPSHOT = globalThis.__GEOVIEW_EXPORT_BUILD__
  ? EXPORT?.portalItem || null
  : await fetch('portal-item.json')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
const READONLY_PORTAL_ITEM = Boolean(PORTAL_SNAPSHOT?.data);

const map = READONLY_PORTAL_ITEM
  ? String(PORTAL_SNAPSHOT.type) === 'Web Scene'
    ? WebScene.fromJSON(PORTAL_SNAPSHOT.data)
    : WebMap.fromJSON(PORTAL_SNAPSHOT.data)
  : MODE === 'map'
    ? new WebMap({ basemap: INITIAL_BASEMAP })
    : new WebScene({ basemap: INITIAL_BASEMAP, ground: new Ground({}) });
// 注意：上面的 WebMap / WebScene 都是 ArcGIS 的 Map 子类；
// key → layer 的索引要用原生 Map
const layerKeys = new globalThis.Map();

let view;
if (MODE === 'map') {
  const options = {
    container: 'viewDiv',
    map,
    constraints: { rotationEnabled: false, snapToZoom: false },
    popup: { dockEnabled: false, autoOpenEnabled: false },
  };
  if (READONLY_PORTAL_ITEM) {
    // 只读 Portal 条目：初始视点由 WebMap 的 initialState 提供。
    if (TASK_SR) options.spatialReference = { wkid: TASK_SR };
  } else if (TASK_SR) {
    // 显式坐标系：已知坐标系才给初始范围
    options.spatialReference = { wkid: TASK_SR };
    if (INITIAL_EXTENTS[TASK_SR]) {
      options.extent = new Extent(INITIAL_EXTENTS[TASK_SR]);
    }
  } else if (INITIAL_BASEMAP && INITIAL_BASEMAP_SR) {
    // 自动坐标系：从 Portal 默认底图的声明 SR 初始化，避免底图瓦片加载失败时
    // MapView 推导不到 SR 而一直不 ready；这个 SR 不写回视图配置。
    options.spatialReference = { wkid: INITIAL_BASEMAP_SR };
    if (INITIAL_EXTENTS[INITIAL_BASEMAP_SR]) {
      options.extent = new Extent(INITIAL_EXTENTS[INITIAL_BASEMAP_SR]);
    }
  } else if (!INITIAL_BASEMAP) {
    // 无底图时 View 推导不出空间参考，会卡在 preconditionsReady=false。
    // 显式给 Web Mercator 世界视图兜底；这个 3857 和范围不会写进视图配置。
    options.spatialReference = { wkid: 3857 };
    options.extent = new Extent(INITIAL_EXTENTS[3857]);
  }
  view = new ViewClass(options);
} else {
  const options = {
    container: 'viewDiv',
    map,
    viewingMode: MODE,
    popup: { dockEnabled: false, autoOpenEnabled: false },
  };
  if (READONLY_PORTAL_ITEM) {
    // 只读场景：相机由 WebScene 的 initialState 提供。
    if (TASK_SR && MODE === 'local') options.spatialReference = { wkid: TASK_SR };
  } else if (MODE === 'global') {
    // 全球场景固定 Web Mercator；没有底图时必须显式给空间参考，
    // 否则 SceneView 会一直等待 SDK 推导空间参考而不 ready。
    options.spatialReference = { wkid: 3857 };
    options.camera = GLOBAL_CAMERA;
  } else if (TASK_SR) {
    options.spatialReference = { wkid: TASK_SR };
    if (INITIAL_CAMERAS[TASK_SR]) options.camera = INITIAL_CAMERAS[TASK_SR];
  } else if (INITIAL_BASEMAP && INITIAL_BASEMAP_SR) {
    // 自动局部场景：用底图声明的 SR 初始化，避免底图瓦片失败时 SceneView 不 ready。
    options.spatialReference = { wkid: INITIAL_BASEMAP_SR };
    options.camera = INITIAL_CAMERAS[4326];
  } else if (!INITIAL_BASEMAP) {
    // 自动局部场景没有底图时用 4326 兜底，避免 SceneView 等不到空间参考。
    options.spatialReference = { wkid: 4326 };
    options.camera = INITIAL_CAMERAS[4326];
  } else {
    // 自动局部场景有底图时不写死 SR，但给一个本地的默认相机，避免落到全球尺度。
    options.camera = INITIAL_CAMERAS[4326];
  }
  view = new ViewClass(options);
}

view.ui.move('zoom', 'top-right');

if (!READONLY_PORTAL_ITEM && MODE !== 'map') {
  map.initialViewProperties.viewingMode = MODE === 'local' ? 'local' : 'global';
  if (TASK_SR) {
    map.initialViewProperties.spatialReference = { wkid: TASK_SR };
  }
  // 局部场景默认平面地面，使用椭球高；避免 Scene Viewer 打开时缺少高程模型。
  if (MODE === 'local') {
    map.heightModelInfo = { heightModel: 'ellipsoidal', heightUnit: 'meters' };
  }
}

// 调试句柄：外壳可以在同一个页面里做隔离实验（不改代码即可复现/对比）。
// 导出页面不需要，去掉后 IdentityManager 等应用内依赖也能被裁掉。
if (!globalThis.__GEOVIEW_EXPORT_BUILD__) {
  window.__scene = {
    map,
    view,
    WebMap,
    WebScene,
    esriConfig,
    IdentityManager,
    mode: MODE,
  };
}

// ---------- 底图 ----------
// 天地图经纬度切片（TILEMATRIXSET=c，4490）与视图的空间参考一致：
// 换底图不需要重投影，也不会改动 view.extent。
let TIANDITU_KEY = String(VIEWER_CONFIG?.tiandituToken || '').trim();
const TIANDITU_MAX_LEVEL = 18;
const TIANDITU_SUBDOMAINS = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'];

const BASEMAPS = {
  none: { title: '无底图', base: [], reference: [], tileSet: 'c', crs: null },
  'tianditu-vec': {
    title: '天地图矢量',
    tileSet: 'c',
    crs: 4490,
    base: [['vec', '天地图矢量']],
    reference: [['cva', '天地图矢量注记']],
  },
  'tianditu-img': {
    title: '天地图影像',
    tileSet: 'c',
    crs: 4490,
    base: [['img', '天地图影像']],
    reference: [['cia', '天地图影像注记']],
  },
  'tianditu-ter': {
    title: '天地图地形',
    tileSet: 'c',
    crs: 4490,
    base: [['ter', '天地图地形']],
    reference: [['cta', '天地图地形注记']],
  },
  'tianditu-vec-w': {
    title: '天地图矢量',
    tileSet: 'w',
    crs: 3857,
    base: [['vec', '天地图矢量']],
    reference: [['cva', '天地图矢量注记']],
  },
  'tianditu-img-w': {
    title: '天地图影像',
    tileSet: 'w',
    crs: 3857,
    base: [['img', '天地图影像']],
    reference: [['cia', '天地图影像注记']],
  },
  'tianditu-ter-w': {
    title: '天地图地形',
    tileSet: 'w',
    crs: 3857,
    base: [['ter', '天地图地形']],
    reference: [['cta', '天地图地形注记']],
  },
};

// 天地图 c 投影：原点左上 (-180, 90)，每级 2 张 256 像素切片，
// levelValue 从 1 开始（TILEMATRIX 是 1 基的）。
async function tiandituTileInfo(tileSet = 'c') {
  const { default: TileInfo } = await import('@arcgis/core/layers/support/TileInfo.js');
  if (tileSet === 'w') {
    // Web Mercator：TILEMATRIX=1 是 2×2 张 256 像素切片，原点在左上角。
    const scale0 = 295829355.4545656;
    const resolution0 = 78271.5169639;
    const lods = Array.from({ length: TIANDITU_MAX_LEVEL }, (_, i) => ({
      level: i,
      levelValue: i + 1,
      resolution: resolution0 / 2 ** i,
      scale: scale0 / 2 ** i,
    }));
    return new TileInfo({
      rows: 256,
      cols: 256,
      dpi: 96,
      format: 'PNG',
      compressionQuality: 0,
      origin: { x: -20037508.342789244, y: 20037508.342789244 },
      spatialReference: { wkid: 3857, latestWkid: 3857 },
      lods,
    });
  }

  const lods = Array.from({ length: TIANDITU_MAX_LEVEL }, (_, i) => ({
    level: i,
    levelValue: i + 1,
    resolution: 0.703125 / 2 ** i,
    scale: 295828763.7958547 / 2 ** i,
  }));
  return new TileInfo({
    rows: 256,
    cols: 256,
    dpi: 96,
    format: 'PNG',
    compressionQuality: 0,
    origin: { x: -180, y: 90 },
    spatialReference: { wkid: 4490, latestWkid: 4490 },
    lods,
  });
}

async function tiandituLayer(id, title, tileSet = 'c') {
  const { default: WebTileLayer } = await import('@arcgis/core/layers/WebTileLayer.js');
  const webMercator = tileSet === 'w';
  const sr = webMercator ? 3857 : 4490;
  return new WebTileLayer({
    urlTemplate:
      `https://{subDomain}.tianditu.gov.cn/${id}_${tileSet}/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile` +
      `&LAYER=${id}&STYLE=default&FORMAT=tiles&TILEMATRIXSET=${tileSet}` +
      `&TILEMATRIX={level}&TILEROW={row}&TILECOL={col}&tk=${TIANDITU_KEY}`,
    subDomains: TIANDITU_SUBDOMAINS,
    title,
    copyright: '天地图',
    tileInfo: await tiandituTileInfo(tileSet),
    spatialReference: { wkid: sr },
    fullExtent: webMercator
      ? {
          xmin: -20037508.342789244,
          ymin: -20037508.342789244,
          xmax: 20037508.342789244,
          ymax: 20037508.342789244,
          spatialReference: { wkid: 3857 },
        }
      : {
          xmin: -180,
          ymin: -90,
          xmax: 180,
          ymax: 90,
          spatialReference: { wkid: 4490 },
        },
  });
}

let currentBasemapId = 'none';
let currentBasemapLabels = true;
// 外壳已经明确指定过就不再套默认底图（用户可能选的是"无底图"）
let basemapChosen = false;
let lastPluginBasemapJson = JSON.stringify(INITIAL_SCENE?.basemap || null);

if (READONLY_PORTAL_ITEM) {
  // 只读 Portal 条目自带底图，不要在外壳启动时覆盖成无底图。
  currentBasemapId = 'portal';
  basemapChosen = true;
} else if (INITIAL_BASEMAP) {
  currentBasemapId = 'portal';
  basemapChosen = true;
}

// 底图挂在 map.basemap 上：不进 map.layers，Agent 的图层列表和样式不会被底图污染。
async function portalBasemapFrom(def) {
  const convert = async (item) => {
    if (!item) return null;
    if (item.type === 'vector-tile' && item.styleUrl) {
      const VectorTileLayer = await loadLayerClass('vector-tile');
      return new VectorTileLayer({
        styleUrl: item.styleUrl,
        title: item.title,
        opacity: typeof item.opacity === 'number' ? item.opacity : 1,
      });
    }
    if (item.type === 'scene' && item.url) {
      const SceneLayer = await loadLayerClass('scene');
      return new SceneLayer({
        url: item.url,
        title: item.title,
        opacity: typeof item.opacity === 'number' ? item.opacity : 1,
      });
    }
    if (item.url) {
      const MapImageLayer = await loadLayerClass('dynamic');
      return new MapImageLayer({
        url: item.url,
        title: item.title,
        opacity: typeof item.opacity === 'number' ? item.opacity : 1,
      });
    }
    return null;
  };

  const baseLayers = [];
  for (const item of def.baseMapLayers || []) {
    const layer = await convert(item);
    if (layer) baseLayers.push(layer);
  }
  if (!baseLayers.length) return null;
  const referenceLayers =
    def.labels === false
      ? []
      : (
          await Promise.all(
            (def.referenceLayers || []).map((item) => convert(item))
          )
        ).filter(Boolean);
  return new Basemap({
    title: def.title || 'Portal 默认底图',
    baseLayers,
    ...(referenceLayers.length ? { referenceLayers } : {}),
  });
}

async function setBasemap(id, labels = true, portalDef = null) {
  if (READONLY_PORTAL_ITEM) throw new Error('只读 Portal 视图不能修改底图');
  if (portalDef && Array.isArray(portalDef.baseMapLayers)) {
    const basemap = await portalBasemapFrom(portalDef);
    if (basemap) {
      currentBasemapId = 'portal';
      currentBasemapLabels = labels !== false;
      basemapChosen = true;
      map.basemap = basemap;
      return currentBasemapId;
    }
  }

  const key = BASEMAPS[id] ? id : 'none';
  const spec = BASEMAPS[key];
  currentBasemapId = key;
  currentBasemapLabels = labels !== false;
  basemapChosen = true;

  if (spec.base.length === 0) {
    map.basemap = null;
    return currentBasemapId;
  }

  const baseLayers = await Promise.all(
    spec.base.map(([layerId, title]) => tiandituLayer(layerId, title, spec.tileSet))
  );
  const referenceLayers = currentBasemapLabels
    ? await Promise.all(
        spec.reference.map(([layerId, title]) => tiandituLayer(layerId, title, spec.tileSet))
      )
    : [];
  map.basemap = new Basemap({
    title: spec.title,
    baseLayers,
    referenceLayers,
  });
  return currentBasemapId;
}

// 普通视图的 scene.json 可能保存了天地图底图；启动时立即应用，避免被
// view.when 中的“默认无底图”覆盖后，syncView 又误判底图未变化而跳过。
if (!globalThis.__GEOVIEW_EXPORT_BUILD__ && !READONLY_PORTAL_ITEM && INITIAL_SCENE?.basemap) {
  const initial = INITIAL_SCENE.basemap;
  const initialId = String(initial.id || '');
  if (initial.kind === 'tianditu' || initialId.startsWith('tianditu-')) {
    await setBasemap(initialId, initial.labels !== false);
  }
}

// 设置页修改天地图 Token 后无需整页重载：重新拉取配置并重建当前天地图底图。
async function refreshViewerConfig() {
  let cfg = null;
  if (globalThis.__GEOVIEW_EXPORT_BUILD__) {
    cfg = EXPORT?.viewerConfig || null;
  } else {
    try {
      cfg = await fetch('/viewer-config.json', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null);
    } catch {
      cfg = null;
    }
  }
  const token = String(cfg?.tiandituToken || '').trim();
  TIANDITU_KEY = token;
  if (currentBasemapId && String(currentBasemapId).startsWith('tianditu-')) {
    await setBasemap(currentBasemapId, currentBasemapLabels);
  }
  return { basemap: currentBasemapId, labels: currentBasemapLabels };
}

// 3D 地形：默认平面；Agent 需要时通过 ctx.setGround({ url }) 添加 ElevationLayer。
function setGround(def) {
  if (!def || !def.url) {
    map.ground = new Ground({});
    return { kind: 'flat' };
  }
  map.ground = new Ground({
    layers: [new ElevationLayer({ url: def.url, title: def.title || '地形' })],
  });
  return { kind: 'elevation', url: def.url };
}

// ---------- 与外壳通信 ----------
function post(message) {
  if (COMMAND_GATE.embedded) {
    if (!COMMAND_GATE.canPost()) return;
    try {
      window.parent.postMessage(
        { source: 'dsh-arcgis-scene', ...message },
        COMMAND_GATE.targetOrigin()
      );
    } catch {
      /* parent unreachable or invalid target origin */
    }
    return;
  }
  // 导出为单页时没有外壳，页面通过 DOM 事件接收 ready / error 并更新状态条。
  try {
    window.dispatchEvent(new CustomEvent('geoview:scene', { detail: message }));
  } catch {
    /* 忽略不支持 CustomEvent 的环境 */
  }
}

function formatLogArgs(args) {
  return args
    .map((value) => {
      if (typeof value === 'string') return value;
      if (value instanceof Error) return value.stack || value.message || String(value);
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    })
    .join(' ')
    .slice(0, 1000);
}

function emitLog(args) {
  post({ type: 'log', message: formatLogArgs(args) });
}

async function reportLayerMetadata(spec, layer) {
  if (!PLUGIN_VIEW_ID || !spec || !layer) return;
  const fieldTypes = (layer.fields || []).slice(0, 200).map((field) => ({
    name: field.name,
    type: field.type,
    alias: field.alias,
  }));
  const spatialReference =
    Number(layer.spatialReference?.latestWkid || layer.spatialReference?.wkid) || null;
  const meta = {
    id: spec.id || '',
    key: spec.key || '',
    url: spec.url || '',
    fields: fieldsOf(layer),
    ...(fieldTypes.length ? { fieldTypes } : {}),
    ...(layer.geometryType ? { geometryType: String(layer.geometryType) } : {}),
    ...(layer.objectIdField ? { objectIdField: String(layer.objectIdField) } : {}),
    ...(spatialReference ? { spatialReference } : {}),
  };
  const subs = layer.allSublayers ? layer.allSublayers.toArray() : layer.sublayers?.toArray?.() || [];
  if (subs.length && !subs.some((sub) => Array.isArray(sub.fields) && sub.fields.length)) {
    await Promise.all(subs.slice(0, 30).map((sub) => sub.load?.().catch?.(() => {})));
  }
  if (subs.length) {
    meta.sublayerFields = subs.slice(0, 60).map((sub) => ({
      id: sub.id ?? sub.sublayerId ?? null,
      sublayerId: sub.sublayerId ?? sub.id ?? null,
      title: sub.title || sub.name || '',
      fields: fieldsOf(sub),
      fieldTypes: (sub.fields || []).slice(0, 200).map((field) => ({
        name: field.name,
        type: field.type,
        alias: field.alias,
      })),
      ...(sub.geometryType ? { geometryType: String(sub.geometryType) } : {}),
      ...(sub.objectIdField ? { objectIdField: String(sub.objectIdField) } : {}),
    }));
  }
  if (!meta.fields.length && !(meta.sublayerFields || []).some((sub) => sub.fields.length)) return;
  const url = new URL(
    `${PLUGIN_API_PREFIX}/views/${encodeURIComponent(PLUGIN_VIEW_ID)}/layer-meta`,
    location.origin
  );
  if (PLUGIN_SESSION_ID) url.searchParams.set('sessionId', PLUGIN_SESSION_ID);
  fetch(url.toString(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(meta),
  }).catch(() => {});
}

// ---------- 图层辅助 ----------
// kind：feature = 客户端渲染的 FeatureLayer；dynamic = 服务端出图的 MapImageLayer
const SCENE_KINDS = new Set(['scene', 'point-cloud', 'building-scene', 'integrated-mesh']);

function isSceneKind(kind) {
  return SCENE_KINDS.has(kind);
}

function layerKind(layer) {
  if (layer?.type === 'feature') return 'feature';
  if (layer?.type === 'tile') return 'tile';
  if (layer?.type === 'wmts') return 'wmts';
  if (layer?.type === 'imagery-tile') return 'imagery-tile';
  if (layer?.type === 'geojson') return 'geojson';
  if (layer?.type === 'csv') return 'csv';
  if (layer?.type === 'wfs') return 'wfs';
  if (layer?.type === 'subtype-group') return 'subtype';
  if (layer?.type === 'integrated-mesh-3dtiles') return '3dtiles';
  if (layer?.type === 'voxel') return 'voxel';
  if (layer?.type === 'oriented-imagery') return 'oriented-imagery';
  if (layer?.type === 'scene') return 'scene';
  if (layer?.type === 'point-cloud') return 'point-cloud';
  if (layer?.type === 'building-scene') return 'building-scene';
  if (layer?.type === 'integrated-mesh') return 'integrated-mesh';
  if (layer?.type === 'imagery') return 'imagery';
  if (layer?.type === 'wms') return 'wms';
  if (layer?.type === 'vector-tile') return 'vector-tile';
  if (layer?.type === 'ogc-feature') return 'ogc-feature';
  return 'dynamic';
}

function fieldsOf(layer) {
  return (layer?.fields || []).map((f) => f.name);
}

// @arcgis/core 5.x uses sublayer.id while GeoView-era paint code and our
// host workspace use sublayerId. Expose a compatible alias on live sublayers.
function normalizeSublayerCompat(layer) {
  const subs = layer?.allSublayers?.toArray?.() || layer?.sublayers?.toArray?.() || [];
  for (const sub of subs) {
    if (sub.sublayerId !== undefined || sub.id === undefined) continue;
    try {
      Object.defineProperty(sub, 'sublayerId', {
        get() {
          return this.id;
        },
        configurable: true,
        enumerable: true,
      });
    } catch {
      try {
        sub.sublayerId = sub.id;
      } catch {
        /* ignore read-only sublayer objects */
      }
    }
  }
}

function layerLabel(layer) {
  return layer?.title || layer?.url || `#${layer?.id}`;
}

function rendererSummary(renderer) {
  if (!renderer) return null;
  const type = renderer.type;
  const fields = [];
  const addField = (f) => {
    if (typeof f === 'string' && f && !fields.includes(f)) fields.push(f);
  };
  if (Array.isArray(renderer.fields)) renderer.fields.forEach(addField);
  addField(renderer.field);
  addField(renderer.field2);
  addField(renderer.field3);

  switch (type) {
    case 'simple': {
      const symbol = renderer.symbol;
      const color = symbol?.color?.toHex?.();
      return `${symbol?.type || 'symbol'}${color ? ` ${color}` : ''}`;
    }
    case 'unique-value':
      return `按 ${fields.join('+') || '?'} 分 ${renderer.uniqueValueInfos?.length ?? 0} 类`;
    case 'class-breaks':
      return `按 ${renderer.field || '?'} 分 ${renderer.classBreakInfos?.length ?? 0} 段`;
    case 'heatmap':
      return `热力图 ${renderer.field || ''}`.trim();
    case 'dot-density':
      return `点密度 ${renderer.attributes?.map((a) => a.field).join('+') || ''}`.trim();
    default:
      return type;
  }
}

function describeLayer(layer) {
  const kind = layerKind(layer);
  const sublayers = layer.allSublayers
    ? layer.allSublayers.toArray()
    : layer.sublayers?.toArray?.() || [];
  const out = {
    id: layer.id,
    title: layer.title,
    url: layer.url,
    // 用 MapServer 子图层地址建的 FeatureLayer，SDK 会把 url 归一到服务根，
    // 真正的图层靠 layerId 定位，两个一起给才不会误导。
    layerId: typeof layer.layerId === 'number' ? layer.layerId : null,
    kind,
    layerCount: map.layers.length,
    rendererType: layer.renderer?.type ?? null,
    sublayers: sublayers.map((s) => ({
      id: s.id ?? s.sublayerId ?? null,
      sublayerId: s.sublayerId ?? s.id ?? null,
      name: s.title ?? s.sublayerId ?? s.id,
      visible: s.visible !== false,
      geometryType: s.geometryType ?? null,
      rendererType: s.renderer?.type ?? null,
      labelingCount: s.labelingInfo?.length ?? 0,
      fieldCount: s.fields?.length ?? 0,
      source: s.source
        ? {
            type: s.source.type,
            dataSource: s.source.dataSource || null,
          }
        : null,
    })),
  };
  if (
    kind === 'feature' ||
    kind === 'ogc-feature' ||
    kind === 'geojson' ||
    kind === 'csv' ||
    kind === 'wfs' ||
    kind === 'subtype' ||
    kind === 'oriented-imagery'
  ) {
    out.geometryType = layer.geometryType ?? null;
    out.objectIdField = layer.objectIdField ?? null;
    out.fieldCount = layer.fields?.length ?? 0;
    out.collectionId = layer.collectionId || null;
  }
  if (isSceneKind(kind)) {
    out.geometryType = layer.geometryType ?? null;
    out.layerType = layer.type || null;
    out.fieldCount = layer.fields?.length ?? 0;
  }
  if (kind === 'imagery' || kind === 'imagery-tile') {
    out.pixelType = layer.pixelType || null;
    out.bandCount = layer.bandIds?.length ?? 0;
  }
  if (kind === 'wmts') {
    out.wmtsLayer = layer.activeLayer?.id || null;
  }
  if (kind === 'wms') {
    out.version = layer.version || null;
  }
  return out;
}

function findLayer(idOrTitle) {
  const target = String(idOrTitle);
  return (
    map.layers.toArray().find(
      (l) => String(l.id) === target || l.title === target || l.url === target
    ) || null
  );
}

function findSublayer(name) {
  const target = String(name);
  for (const layer of map.layers.toArray()) {
    const subs = layer.allSublayers
      ? layer.allSublayers.toArray()
      : layer.sublayers?.toArray?.() || [];
    const hit = subs.find(
      (s) =>
        s.title === target ||
        String(s.sublayerId ?? '') === target ||
        String(s.id) === target ||
        String(s.subtypeCode ?? '') === target
    );
    if (hit) return hit;
  }
  return null;
}

// ---------- 场景回读（给 Agent 的文字/结构快照，替代截图） ----------
function extentSummary(extent) {
  if (!extent) return null;
  const r = (n) => Math.round(n * 1000) / 1000;
  return { xmin: r(extent.xmin), ymin: r(extent.ymin), xmax: r(extent.xmax), ymax: r(extent.ymax) };
}

// 图层可见比例尺：minScale 是缩得最远还能显示的比例尺（view.scale > minScale 时隐藏），
// maxScale 是放得最大还能显示的比例尺（view.scale < maxScale 时隐藏）；0 表示不限制。
function scaleRangeOf(layer) {
  const minScale = Number(layer?.minScale) > 0 ? Number(layer.minScale) : 0;
  const maxScale = Number(layer?.maxScale) > 0 ? Number(layer.maxScale) : 0;
  return { minScale, maxScale };
}

function isOutOfVisibleScale(layer, scale = view.scale) {
  const current = Number(scale) || 0;
  if (current <= 0) return false;
  const { minScale, maxScale } = scaleRangeOf(layer);
  if (minScale > 0 && current > minScale) return true;
  if (maxScale > 0 && current < maxScale) return true;
  return false;
}

function describeForScene(layer) {
  const isSublayer = Boolean(
    layer &&
      (typeof layer.sublayerId === 'number' ||
        layer.type === 'sublayer' ||
        // OGCFeatureLayer / FeatureLayer / GeoJSONLayer 也有 source，但它们是顶层图层
        (layer.source &&
          ![
            'ogc-feature',
            'feature',
            'geojson',
            'csv',
            'wfs',
            'subtype-group',
            'oriented-imagery',
          ].includes(layer.type)))
  );
  if (isSublayer) {
    const dataSource = layer.source?.dataSource || null;
    return {
      id: layer.id ?? layer.sublayerId ?? null,
      sublayerId: layer.sublayerId ?? layer.id ?? null,
      title: layer.title,
      kind: 'dynamic',
      sublayer: true,
      visible: layer.visible !== false,
      opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
      minScale: layer.minScale ?? 0,
      maxScale: layer.maxScale ?? 0,
      outOfScale: isOutOfVisibleScale(layer),
      geometryType: layer.geometryType ?? null,
      rendererType: layer.renderer?.type ?? null,
      rendererSummary: rendererSummary(layer.renderer),
      definitionExpression: layer.definitionExpression || null,
      labelingCount: layer.labelingInfo?.length ?? 0,
      labelsVisible: layer.labelsVisible !== false,
      sourceType: layer.source?.type || null,
      dataType: dataSource?.type || null,
      fieldCount: layer.fields?.length ?? 0,
      fields: fieldsOf(layer).slice(0, 40),
    };
  }

  const kind = layerKind(layer);
  const item = {
    id: layer.id,
    title: layer.title,
    kind,
    visible: layer.visible !== false,
    opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
    minScale: layer.minScale ?? 0,
    maxScale: layer.maxScale ?? 0,
    outOfScale: isOutOfVisibleScale(layer),
    loadStatus: layer.loadStatus || null,
    loadError: layer.loadError?.message || null,
    rendererType: layer.renderer?.type ?? null,
    rendererSummary: rendererSummary(layer.renderer),
  };

  if (
    kind === 'feature' ||
    kind === 'ogc-feature' ||
    kind === 'geojson' ||
    kind === 'csv' ||
    kind === 'wfs' ||
    kind === 'subtype' ||
    kind === 'oriented-imagery' ||
    isSceneKind(kind)
  ) {
    item.url = layerPublicUrl(layer);
    item.geometryType = layer.geometryType ?? null;
    item.objectIdField = layer.objectIdField ?? null;
    item.definitionExpression = layer.definitionExpression || null;
    item.labelingCount = layer.labelingInfo?.length ?? 0;
    item.fieldCount = layer.fields?.length ?? 0;
    item.fields = fieldsOf(layer).slice(0, 40);
    if (kind === 'subtype') {
      const subs = layer.sublayers?.toArray?.() || layer.allSublayers?.toArray?.() || [];
      item.sublayers = subs.map((sub) => ({
        id: sub.id ?? sub.sublayerId ?? null,
        sublayerId: sub.sublayerId ?? sub.id ?? null,
        subtypeCode: sub.subtypeCode ?? sub.sublayerId ?? sub.id ?? null,
        name: sub.title ?? sub.name ?? sub.subtypeCode ?? '',
        visible: sub.visible !== false,
        rendererType: sub.renderer?.type ?? null,
      }));
    }
  } else {
    const subs = layer.allSublayers ? layer.allSublayers.toArray() : [];
    item.url = layerPublicUrl(layer);
    item.supportsDynamicLayers = Boolean(layer.supportsDynamicLayers);
    item.sublayers = subs.map((s) => ({
      id: s.id ?? s.sublayerId ?? null,
      sublayerId: s.sublayerId ?? s.id ?? null,
      name: s.title ?? s.sublayerId ?? s.id,
      geometryType: s.geometryType ?? null,
      visible: s.visible !== false,
      opacity: typeof s.opacity === 'number' ? s.opacity : 1,
      minScale: s.minScale ?? 0,
      maxScale: s.maxScale ?? 0,
      outOfScale: isOutOfVisibleScale(s),
      rendererType: s.renderer?.type ?? null,
      rendererSummary: rendererSummary(s.renderer),
      labelingCount: s.labelingInfo?.length ?? 0,
      labelsVisible: s.labelsVisible !== false,
      definitionExpression: s.definitionExpression || null,
      fieldCount: s.fields?.length ?? 0,
      sourceType: s.source?.type ?? null,
      dataType: s.source?.dataSource?.type ?? null,
    }));
  }
  return item;
}

function currentSceneSnapshot() {
  try {
    return getScene();
  } catch {
    return null;
  }
}

function getScene() {
  const viewInfo = {
    ready: view.ready,
    updating: view.updating,
    scale: Math.round(view.scale || 0),
    // 非 Web Mercator（4490 这类）没有 LOD，view.zoom 会是 -1，别当成缩放级别报出去
    zoom: view.zoom > 0 ? Math.round(view.zoom * 100) / 100 : null,
    spatialReference: view.spatialReference?.wkid ?? null,
    extent: extentSummary(view.extent),
    width: view.width,
    height: view.height,
  };
  if (MODE !== 'map') {
    viewInfo.camera = view.camera?.toJSON?.() || null;
  }
  return {
    mode: MODE,
    view: viewInfo,
    basemap: currentBasemapId === 'none' ? null : currentBasemapId,
    basemapLabels: currentBasemapLabels,
    layerCount: map.layers.length,
    layers: map.layers.toArray().map(describeForScene),
  };
}

// 导出当前视图为 Portal Web Map / Web Scene 文档。
// 视图本身用 WebMap / WebScene 承载，toJSON 会把图层、底图、渲染器、地面一起序列化；
// 这里只补上当前视野（initialViewProperties），保存后打开就是用户看到的视角。
function normalizeWebMapViewpoint(data, view) {
  if (!data) return;
  if (!data.initialState) data.initialState = {};
  if (!data.initialState.viewpoint) data.initialState.viewpoint = {};
  const viewpoint = data.initialState.viewpoint;
  const target = viewpoint.targetGeometry;
  if (!target && view.extent) {
    viewpoint.targetGeometry = { ...view.extent.toJSON(), type: 'extent' };
  } else if (target) {
    if (target.xmin !== undefined) target.type = 'extent';
    else if (target.x !== undefined || target.longitude !== undefined) target.type = 'point';
  }
  if (viewpoint.rotation == null) viewpoint.rotation = view.rotation || 0;
  if (viewpoint.scale == null && view.scale) viewpoint.scale = view.scale;
  if (!data.spatialReference) data.spatialReference = view.spatialReference?.toJSON?.() || null;
}

// 去掉 SDK 内部结构，补上 Web Map / Web Scene 规范的默认字段。
function stripUrlToken(url) {
  if (typeof url !== 'string') return url;
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.has('token')) return url;
    parsed.searchParams.delete('token');
    return parsed.toString();
  } catch {
    return url;
  }
}

function normalizePortalDocument(data) {
  if (!data) return;
  for (const layer of data.operationalLayers || []) {
    if (layer.visibility === undefined) layer.visibility = true;
    if (layer.opacity === undefined) layer.opacity = 1;
  }
  for (const layer of data.baseMap?.baseMapLayers || []) {
    if (layer.visibility === undefined) layer.visibility = true;
    if (layer.opacity === undefined) layer.opacity = 1;
  }
  const strip = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 12) return;
    if (Array.isArray(value)) {
      value.forEach((item) => strip(item, depth + 1));
      return;
    }
    delete value.uniqueValueGroups;
    // token 只属于当前会话，不能写进 Portal item。
    if (value.customParameters && typeof value.customParameters === 'object') {
      delete value.customParameters.token;
      if (!Object.keys(value.customParameters).length) delete value.customParameters;
    }
    for (const key of ['url', 'styleUrl', 'mapUrl', 'featureInfoUrl']) {
      if (value[key]) value[key] = stripUrlToken(value[key]);
    }
    Object.values(value).forEach((item) => strip(item, depth + 1));
  };
  strip(data);
}

async function portalItemDocument() {
  // SDK 自己的 updateFrom 会生成规范的 initialState / viewpoint / spatialReference。
  // 手动 clone viewpoint 在某些版本会产出缺少 type 的 targetGeometry，Map Viewer 会打不开。
  try {
    if (typeof map.updateFrom === 'function') {
      await map.updateFrom(view);
    }
  } catch {
    /* updateFrom 失败时继续用手动 viewpoint 兜底 */
  }
  const initial = map.initialViewProperties;
  if (initial) {
    if (!initial.viewpoint) initial.viewpoint = view.viewpoint?.clone?.() || null;
    if (!initial.spatialReference) initial.spatialReference = view.spatialReference || null;
    if (MODE !== 'map') {
      initial.viewingMode = MODE === 'local' ? 'local' : 'global';
    }
  }
  const data = map.toJSON();
  if (MODE === 'map') normalizeWebMapViewpoint(data, view);
  normalizePortalDocument(data);
  return {
    type: MODE === 'map' ? 'Web Map' : 'Web Scene',
    mode: MODE,
    spatialReference: view.spatialReference?.wkid ?? null,
    extent: view.extent?.toJSON?.() || null,
    data,
  };
}

// ---------- 字段校验 ----------
// SDK 对不存在的字段是静默不渲染（既不报错也不画），
// 所以样式写入前自己校验一遍，把错误变成可读的异常。
const EXPR_KEYWORDS = new Set([
  'AND', 'OR', 'NOT', 'IN', 'LIKE', 'IS', 'NULL', 'BETWEEN', 'CASE', 'WHEN', 'THEN', 'ELSE',
  'END', 'TRUE', 'FALSE', 'SELECT', 'FROM', 'WHERE', 'DATE', 'TIMESTAMP', 'CURRENT_TIMESTAMP',
  'CURRENT_DATE', 'UPPER', 'LOWER', 'CONCAT', 'ROUND', 'ABS', 'CEIL', 'FLOOR', 'LENGTH', 'CHAR_LENGTH',
  'SUBSTRING', 'SUBSTR', 'COALESCE', 'NULLIF', 'IIF', 'IF', 'LEFT', 'RIGHT', 'TRIM', 'LTRIM', 'RTRIM',
  'REPLACE', 'EXTRACT', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'CAST', 'AS', 'DECIMAL',
  'INTEGER', 'BIGINT', 'FLOAT', 'DOUBLE', 'STRING', 'DISTINCT', 'GROUP', 'ORDER', 'BY', 'HAVING',
  'ASC', 'DESC', 'SUM', 'COUNT', 'MIN', 'MAX', 'AVG', 'STDDEV', 'VAR', 'RANK', 'TOP', 'LIMIT',
]);

function expressionFields(expression) {
  const cleaned = String(expression || '')
    .replace(/'(?:[^']|'')*'/g, ' ') // 单引号字符串（值，不是字段）
    .replace(/\$feature\.([A-Za-z_][A-Za-z0-9_]*)/g, ' $1 ')
    .replace(/\[([^\]]+)\]/g, ' $1 '); // SQL92 方括号字段名
  const tokens = cleaned.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
  const out = [];
  for (const token of tokens) {
    if (EXPR_KEYWORDS.has(token.toUpperCase())) continue;
    if (!out.includes(token)) out.push(token);
  }
  return out;
}

function assertFields(target, names, where) {
  const wanted = names.filter(Boolean);
  if (wanted.length === 0) return;
  const known = fieldsOf(target);
  if (known.length === 0) return; // 没有元数据可对照，跳过校验
  const missing = wanted.filter((n) => !known.includes(n));
  if (missing.length === 0) return;
  throw new Error(
    `${where}引用了不存在的字段：${missing.join(', ')}。${layerLabel(target)} 可用字段：${known
      .slice(0, 30)
      .join(', ')}${known.length > 30 ? ' …' : ''}`
  );
}

function rendererFields(renderer) {
  if (!renderer) return [];
  const out = [];
  const add = (f) => {
    if (typeof f === 'string' && f && !out.includes(f)) out.push(f);
  };
  if (Array.isArray(renderer.fields)) renderer.fields.forEach(add);
  add(renderer.field);
  add(renderer.field2);
  add(renderer.field3);
  add(renderer.normalizationField);
  for (const vv of renderer.visualVariables || []) add(vv.field);
  if (renderer.attributes) for (const a of renderer.attributes) add(a.field);
  const infos = [
    ...(renderer.uniqueValueInfos || []),
    ...(renderer.classBreakInfos || []),
    ...(renderer.uniqueValueGroups || []).flatMap((g) => g.classes || []),
  ];
  for (const info of infos) {
    add(info.field);
    for (const vv of info.visualVariables || []) add(vv.field);
  }
  return out;
}

function labelingFields(labelingInfo) {
  const out = [];
  const add = (f) => {
    if (typeof f === 'string' && f && !out.includes(f)) out.push(f);
  };
  for (const labelClass of labelingInfo || []) {
    for (const info of labelClass.fieldInfos || []) add(info.fieldName || info.field);
    if (!labelClass.fieldInfos?.length && labelClass.labelExpression) {
      expressionFields(labelClass.labelExpression).forEach(add);
    }
  }
  return out;
}

// ---------- 用户代码宿主 ----------
let cleanup = null;
let activeModule = userModule;
let applyQueue = Promise.resolve();
let applyToken = 0;

// 等画面稳定：一次 applied 之后补一条 settled，纯诊断用途，绝不阻塞 applied。
// 不用 view.watch（4.32 起已废弃），轮询 updating 就够，且不受 rAF 节流影响。
function whenNotUpdating(timeoutMs = 6000) {
  return new Promise((resolve) => {
    if (!view.updating) {
      resolve('idle');
      return;
    }
    const startedAt = Date.now();
    const tick = () => {
      if (!view.updating) {
        resolve('idle');
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        resolve('timeout');
        return;
      }
      setTimeout(tick, 120);
    };
    setTimeout(tick, 60);
  });
}

async function doApply() {
  if (READONLY_PORTAL_ITEM) {
    // 只读 Portal 条目不能写 paint.js，但仍上报场景快照供外壳和 Agent 读取。
    post({
      type: 'applied',
      ms: 0,
      layerCount: map.layers.length,
      drawHint: view.updating ? 'drawing' : 'idle',
      skipped: 'readonly-portal-item',
      scene: currentSceneSnapshot(),
    });
    return { skipped: 'readonly-portal-item' };
  }
  const mod = activeModule;
  const startedAt = performance.now();

  if (typeof cleanup === 'function') {
    try {
      cleanup();
    } catch (err) {
      console.warn('[scene] cleanup 抛出异常', err);
    }
  }
  cleanup = null;

  const captureConsole = (...args) => emitLog(args);
  const originalConsole = { log: console.log, warn: console.warn, error: console.error };
  try {
    const fn = mod?.paint || mod?.default;
    if (typeof fn !== 'function') {
      throw new Error('src/paint.js 必须导出一个 paint(ctx) 函数');
    }
    console.log = captureConsole;
    console.warn = captureConsole;
    console.error = captureConsole;
    try {
      const result = fn(ctx);
      cleanup = typeof result === 'function' ? result : null;
    } finally {
      console.log = originalConsole.log;
      console.warn = originalConsole.warn;
      console.error = originalConsole.error;
    }
  } catch (err) {
    post({
      type: 'error',
      message: `样式代码执行失败：${err?.message || err}`,
      stack: String(err?.stack || '').slice(0, 1500),
    });
    return;
  }

  const token = (applyToken += 1);
  post({
    type: 'applied',
    ms: Math.round(performance.now() - startedAt),
    layerCount: map.layers.length,
    drawHint: view.updating ? 'drawing' : 'idle',
    scene: currentSceneSnapshot(),
  });

  // 不阻塞：画面稳定后再补一条，用于诊断"已应用但没画出来"
  const settledFrom = Date.now();
  whenNotUpdating().then((state) => {
    if (token !== applyToken) return; // 期间又有新的 apply，丢掉过期信号
    post({ type: 'settled', state, ms: Date.now() - settledFrom, layerCount: map.layers.length });
  });
}

// 串行化：两次快速修改不会互相穿插 cleanup / paint
function applyNow(mod) {
  if (mod) activeModule = mod;
  applyQueue = applyQueue.then(() => doApply()).catch((err) => {
    console.warn('[scene] apply 异常', err);
  });
  return applyQueue;
}

// ---------- 命令通道 ----------
function inferKind(url, kind) {
  if (
    kind === 'feature' ||
    kind === 'dynamic' ||
    kind === 'tile' ||
    kind === 'wmts' ||
    kind === 'imagery-tile' ||
    kind === 'geojson' ||
    kind === 'csv' ||
    kind === 'wfs' ||
    kind === 'subtype' ||
    kind === 'oriented-imagery' ||
    kind === '3dtiles' ||
    kind === 'voxel' ||
    kind === 'scene' ||
    kind === 'point-cloud' ||
    kind === 'building-scene' ||
    kind === 'integrated-mesh' ||
    kind === 'imagery' ||
    kind === 'wms' ||
    kind === 'vector-tile' ||
    kind === 'ogc-feature'
  ) {
    return kind;
  }
  const text = String(url || '');
  if (/\/WMTS(\?|\/|$)/i.test(text) || /[?&]service=WMTS/i.test(text)) return 'wmts';
  if (/\.geojson(\?|$)/i.test(text)) return 'geojson';
  if (/\.csv(\?|$)/i.test(text)) return 'csv';
  if (/\/3DTilesServer(\/|\?|$)/i.test(text) || /\/tileset\.json(\?|$)/i.test(text)) {
    return '3dtiles';
  }
  if (
    /\/WFSServer(\?|\/|$)/i.test(text) ||
    /[?&]service=WFS/i.test(text) ||
    /\/wfs(\?|\/|$)/i.test(text)
  ) {
    return 'wfs';
  }
  if (/\/ImageServer(\/|$)/i.test(text)) return 'imagery';
  if (/\/VectorTileServer(\/|$)/i.test(text)) return 'vector-tile';
  if (/\/OGCFeatureServer(\/|$)/i.test(text)) return 'ogc-feature';
  if (/\/WMSServer(\?|$)/i.test(text) || /[?&]service=WMS/i.test(text)) return 'wms';
  if (/\/SceneServer(\/|$)/i.test(text)) return 'scene';
  return /\/\d+\/?$/.test(text) ? 'feature' : 'dynamic';
}

// 受保护的服务靠 IdentityManager 带 token，不能把 token 拼进图层地址：
// 图层地址会出现在 getScene / 日志 / 用户代码里。
// server 根地址从图层地址里截出来，兼容 /arcgis/rest 以外的自定义上下文。
function registerToken(url, token) {
  if (!token) return null;
  let origin = null;
  let pathname = '';
  try {
    const parsed = new URL(url);
    origin = parsed.origin;
    pathname = parsed.pathname || '';
  } catch {
    return null;
  }
  const match = pathname.match(/^(.*?\/rest\/services)(?:\/|$)/i);
  const server = match ? `${origin}${match[1]}` : `${origin}/rest/services`;
  IdentityManager.registerToken({ server, token });
  return server;
}

// SceneLayer 的 layerId 会从 URL 里解析出来：url 变成服务根，子图层在 layerId 上。
// 对外统一回 /layers/<id>，避免把 SceneServer 拼成 MapServer 的 /0。
function sceneLayerUrl(layer) {
  if (typeof layer?.layerId !== 'number') return null;
  const root = String(layer.url || '').replace(/\/layers\/\d+$/i, '').replace(/\/+$/, '');
  return root ? `${root}/layers/${layer.layerId}` : null;
}

function layerPublicUrl(layer) {
  if (isSceneKind(layerKind(layer))) return sceneLayerUrl(layer) || layer?.url;
  return typeof layer?.layerId === 'number' ? `${layer.url}/${layer.layerId}` : layer?.url;
}

function layerMatchesUrl(layer, normalized, collectionId) {
  const direct = String(layer?.url || '').replace(/\/+$/, '');
  if (collectionId || layer?.collectionId) {
    return (
      direct === normalized &&
      String(layer?.collectionId || '') === String(collectionId || '')
    );
  }
  if (direct === normalized) return true;
  if (typeof layer?.layerId !== 'number') return false;
  if (isSceneKind(layerKind(layer))) return sceneLayerUrl(layer) === normalized;
  return `${direct}/${layer.layerId}` === normalized;
}

function extentFromSpec(spec) {
  if (!spec || typeof spec !== 'object') return null;
  const xmin = Number(spec.xmin);
  const ymin = Number(spec.ymin);
  const xmax = Number(spec.xmax);
  const ymax = Number(spec.ymax);
  if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) return null;
  const wkid =
    Number(spec.spatialReference?.latestWkid ?? spec.spatialReference?.wkid ?? spec.spatialReference) || null;
  try {
    return new Extent({
      xmin,
      ymin,
      xmax,
      ymax,
      ...(wkid ? { spatialReference: { wkid } } : {}),
    });
  } catch {
    return null;
  }
}

// 缩放不阻塞命令返回：地图隐藏/后台时 goTo 可能长时间不 settle。
// 体素常带垂直夸张，按 2D 范围贴近缩放会把整块体渲染铺满甚至裁切，留一点余量。
// 如果图层带 minScale / maxScale，定位到全范围后超出可见比例尺时，
// 再把视图夹到图层允许的比例尺范围（保持中心不变）。
async function zoomToLayerExtent(layer, mode, initialExtent) {
  if (!layer) return;
  const base = extentFromSpec(initialExtent) || layer.initialExtent || layer.fullExtent;
  if (!base) return;
  const target = mode === 'voxel' && base.clone ? base.clone().expand(1.6) : base;
  try {
    await view.goTo(target);
  } catch {
    return;
  }
  if (MODE !== 'map' || !isOutOfVisibleScale(layer, view.scale)) return;
  const { minScale, maxScale } = scaleRangeOf(layer);
  const current = Number(view.scale) || 0;
  const center = target.center || target.extent?.center || view.center;
  if (!center) return;
  let nextScale = 0;
  if (minScale > 0 && current > minScale) nextScale = minScale * 0.8;
  else if (maxScale > 0 && current < maxScale) nextScale = maxScale * 1.25;
  if (minScale > 0 && maxScale > 0 && nextScale < maxScale) nextScale = maxScale * 1.25;
  if (!(nextScale > 0)) return;
  try {
    await view.goTo({ center, scale: nextScale });
  } catch {
    /* 夹取失败时保留 fullExtent 视图 */
  }
}

async function addLayer(
  {
    url,
    title,
    kind = 'auto',
    zoom = true,
    initialExtent,
    outFields,
    token,
    sublayers,
    collectionId,
    activeLayer,
    featureType,
    id,
    key,
    timeoutMs,
  } = {},
  { reapply = true } = {}
) {
  if (READONLY_PORTAL_ITEM) throw new Error('只读 Portal 视图不能修改图层');
  if (!url) throw new Error('缺少服务地址');
  const layerLoadTimeoutMs =
    Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Number(timeoutMs)
      : 115_000;

  const normalized = String(url).replace(/\/+$/, '');
  const keyed = key ? layerKeys.get(key) : null;
  if (keyed) {
    // 同一个引擎的数据集变了：整层重建，子图层顺序以 Workspace 为准
    try {
      map.remove(keyed);
    } catch {
      /* 已经不在 map 上就继续 */
    }
    layerKeys.delete(key);
  }

  // 去重：同一个服务/子图层不要叠两份。FeatureLayer 的 url 会被 SDK 归一到
  // 服务根，真正的子图层在 layerId 上，所以两种写法都要比。
  const existing = key
    ? null
    : map.layers.toArray().find((l) => layerMatchesUrl(l, normalized, collectionId));
  if (existing) {
    if (zoom) zoomToLayerExtent(existing, layerKind(existing), initialExtent).catch(() => {});
    return describeLayer(existing);
  }

  const tokenServer = registerToken(url, token);
  const mode = inferKind(url, kind);
  const name = title || url;
  const hasSublayers = Array.isArray(sublayers) && sublayers.length;
  let layer;
  if (mode === 'feature') {
    const FeatureLayer = await loadLayerClass('feature');
    layer = new FeatureLayer({
      url,
      title: name,
      // 字段不预取的话，renderer / labelingInfo 依赖的字段拿不到，画面会是空白
      outFields: Array.isArray(outFields) && outFields.length ? outFields : ['*'],
    });
  } else if (mode === 'tile') {
    const TileLayer = await loadLayerClass('tile');
    layer = new TileLayer({
      url,
      title: name,
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'wmts') {
    const WMTSLayer = await loadLayerClass('wmts');
    const active =
      activeLayer && typeof activeLayer === 'object'
        ? activeLayer
        : activeLayer
          ? { id: String(activeLayer) }
          : null;
    layer = new WMTSLayer({
      url,
      title: name,
      ...(active ? { activeLayer: active } : {}),
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'imagery-tile') {
    const ImageryTileLayer = await loadLayerClass('imagery-tile');
    layer = new ImageryTileLayer({
      url,
      title: name,
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'geojson') {
    const GeoJSONLayer = await loadLayerClass('geojson');
    layer = new GeoJSONLayer({
      url,
      title: name,
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'csv') {
    const CSVLayer = await loadLayerClass('csv');
    layer = new CSVLayer({
      url,
      title: name,
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'wfs') {
    const WFSLayer = await loadLayerClass('wfs');
    layer = new WFSLayer({
      url,
      title: name,
      ...(featureType ? { name: String(featureType) } : {}),
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'subtype') {
    const SubtypeGroupLayer = await loadLayerClass('subtype');
    layer = new SubtypeGroupLayer({ url, title: name });
  } else if (mode === '3dtiles') {
    const IntegratedMesh3DTilesLayer = await loadLayerClass('3dtiles');
    layer = new IntegratedMesh3DTilesLayer({ url, title: name });
  } else if (mode === 'voxel') {
    const VoxelLayer = await loadLayerClass('voxel');
    layer = new VoxelLayer({ url, title: name });
  } else if (mode === 'oriented-imagery') {
    const OrientedImageryLayer = await loadLayerClass('oriented-imagery');
    layer = new OrientedImageryLayer({ url, title: name });
  } else if (mode === 'scene') {
    const SceneLayer = await loadLayerClass('scene');
    layer = new SceneLayer({ url, title: name });
  } else if (mode === 'point-cloud') {
    const PointCloudLayer = await loadLayerClass('point-cloud');
    layer = new PointCloudLayer({ url, title: name });
  } else if (mode === 'building-scene') {
    const BuildingSceneLayer = await loadLayerClass('building-scene');
    layer = new BuildingSceneLayer({ url, title: name });
  } else if (mode === 'integrated-mesh') {
    const IntegratedMeshLayer = await loadLayerClass('integrated-mesh');
    layer = new IntegratedMeshLayer({ url, title: name });
  } else if (mode === 'imagery') {
    const ImageryLayer = await loadLayerClass('imagery');
    layer = new ImageryLayer({ url, title: name });
  } else if (mode === 'wms') {
    const WMSLayer = await loadLayerClass('wms');
    layer = new WMSLayer({
      url,
      title: name,
      ...(hasSublayers ? { sublayers } : {}),
      // WMS 地址不一定在 /rest/services 下，IdentityManager 可能匹配不到；
      // 直接把 token 作为 WMS 请求参数带上。
      ...(token ? { customParameters: { token } } : {}),
    });
  } else if (mode === 'vector-tile') {
    const VectorTileLayer = await loadLayerClass('vector-tile');
    layer = new VectorTileLayer({ url, title: name });
  } else if (mode === 'ogc-feature') {
    if (!collectionId) throw new Error('OGCFeatureLayer 缺少 collectionId');
    const OGCFeatureLayer = await loadLayerClass('ogc-feature');
    layer = new OGCFeatureLayer({ url, title: name, collectionId });
  } else {
    const MapImageLayer = await loadLayerClass('dynamic');
    layer = new MapImageLayer({
      url,
      title: name,
      ...(hasSublayers ? { sublayers } : {}),
    });
  }

  try {
    let timer = null;
    try {
      await Promise.race([
        layer.load(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(`加载超时（${Math.max(1, Math.round(layerLoadTimeoutMs / 1000))} 秒）`)
            );
          }, layerLoadTimeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    const labels = {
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
      scene: 'SceneLayer',
      'point-cloud': 'PointCloudLayer',
      'building-scene': 'BuildingSceneLayer',
      'integrated-mesh': 'IntegratedMeshLayer',
      imagery: 'ImageryLayer',
      wms: 'WMSLayer',
      'vector-tile': 'VectorTileLayer',
      'ogc-feature': 'OGCFeatureLayer',
    };
    throw new Error(`${labels[mode] || '图层'} 加载失败：${err?.message || err}`);
  }

  // 动态数据子图层的字段要单独 load() 才有；有了字段后 ctx.style 才能校验
  if (hasSublayers && layer.allSublayers) {
    await Promise.all(
      layer.allSublayers
        .toArray()
        .filter((sub) => typeof sub.load === 'function')
        .map((sub) => sub.load().catch(() => {}))
    );
  }
  normalizeSublayerCompat(layer);

  // VoxelLayer 只支持局部场景，且不重投影：场景坐标系必须和体素服务一致。
  // 提前给出明确错误，避免图层显示为已加载但 LayerView 创建失败、画面空白。
  if (mode === 'voxel') {
    const serviceWkid =
      Number(layer.spatialReference?.latestWkid || layer.spatialReference?.wkid) || null;
    const viewWkid =
      Number(view.spatialReference?.latestWkid || view.spatialReference?.wkid) || null;
    if (MODE !== 'local') {
      throw new Error(
        `VoxelLayer 仅支持局部场景（local-scene）${
          serviceWkid ? `，请新建坐标系为 EPSG:${serviceWkid} 的局部场景` : ''
        }`
      );
    }
    if (serviceWkid && viewWkid && serviceWkid !== viewWkid) {
      throw new Error(
        `VoxelLayer 要求场景坐标系与服务一致：服务为 EPSG:${serviceWkid}，当前场景为 EPSG:${viewWkid}；请新建坐标系为 EPSG:${serviceWkid} 的局部场景`
      );
    }
  }

  // 局部场景里，服务端 3D 图层常用重力相关高程（EGM96/EGM2008）。
  // 默认椭球高程会让 LayerView 直接拒绝渲染，所以在 map.add 之前先把场景高程模型对齐。
  // 全球场景固定椭球高程，不做这个切换。VoxelLayer 没有 heightModelInfo 时 SDK
  // 按 gravity-related-height 校验，也要对齐。
  if (MODE === 'local' && (isSceneKind(mode) || mode === 'voxel')) {
    const targetHeightModel =
      layer.heightModelInfo?.clone?.() ||
      layer.heightModelInfo ||
      (mode === 'voxel' ? { heightModel: 'gravity-related-height', heightUnit: 'meters' } : null);
    const sceneModel = map.heightModelInfo;
    if (
      targetHeightModel &&
      (!sceneModel ||
        sceneModel.heightModel !== targetHeightModel.heightModel ||
        sceneModel.heightUnit !== targetHeightModel.heightUnit)
    ) {
      map.heightModelInfo = targetHeightModel;
    }
  }

  map.add(layer);
  if (key) layerKeys.set(key, layer);
  reportLayerMetadata({ id, key, url, title, kind: mode }, layer).catch(() => {});

  if (zoom) zoomToLayerExtent(layer, mode, initialExtent).catch(() => {});

  // 新图层到位后重新应用用户代码，让样式立刻生效（只等 paint 执行，不等画面）
  if (reapply) await applyNow(activeModule);

  return { ...describeLayer(layer), key: key || null, tokenServer };
}

function getState() {
  return {
    spatialReference: view.spatialReference?.wkid ?? null,
    scale: Math.round(view.scale || 0),
    zoom: Number.isFinite(view.zoom) ? view.zoom : null,
    layerCount: map.layers.length,
    layers: map.layers.toArray().map((l) => ({
      id: l.id,
      title: l.title,
      url: l.url,
      type: l.type,
      kind: layerKind(l),
    })),
  };
}

function removeLayer({ key, url, title } = {}) {
  if (READONLY_PORTAL_ITEM) throw new Error('只读 Portal 视图不能修改图层');
  let layer = key ? layerKeys.get(key) : null;
  if (!layer) {
    const normalized = url ? String(url).replace(/\/+$/, '') : '';
    layer = map.layers.toArray().find((item) => {
      if (normalized && layerMatchesUrl(item, normalized)) return true;
      return Boolean(title) && item.title === title;
    });
  }
  if (layer) {
    map.remove(layer);
    if (key && layerKeys.get(key) === layer) layerKeys.delete(key);
  }
  return getState();
}

// 按 scene.json 对账：scene 里没有的图层移除，存在的图层整层重建。
const LAYER_SYNC_CONCURRENCY = 4;

async function syncLayers({ layers = [] } = {}) {
  const desired = [];
  for (const spec of Array.isArray(layers) ? layers : []) {
    if (!spec?.url) continue;
    const key =
      spec.key || `url:${String(spec.url).replace(/\/+$/, '')}`;
    desired.push({ ...spec, key });
  }
  const desiredKeys = new Set(desired.map((item) => item.key));
  const keyByLayer = new Map();
  for (const [key, layer] of layerKeys.entries()) keyByLayer.set(layer, key);

  for (const layer of map.layers.toArray()) {
    const key = keyByLayer.get(layer);
    if (key && desiredKeys.has(key)) continue;
    try {
      map.remove(layer);
    } catch {
      /* 已不在 map 上 */
    }
    if (key) layerKeys.delete(key);
  }

  // 图层加载是网络瓶颈：受限并发加载，全部完成后再按 scene.json 顺序重排，
  // 并只对最后一个需要定位的图层执行一次缩放，避免并发 goTo 互相覆盖。
  const errors = new Array(desired.length).fill('');
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < desired.length) {
      const index = nextIndex;
      nextIndex += 1;
      const spec = desired[index];
      try {
        await addLayer({ ...spec, zoom: false }, { reapply: false });
      } catch (err) {
        errors[index] = `${spec.title || spec.url}：${err?.message || err}`;
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(LAYER_SYNC_CONCURRENCY, desired.length) }, () => worker())
  );

  if (desired.length && typeof map.reorder === 'function') {
    const ordered = [];
    for (const spec of desired) {
      const layer = layerKeys.get(spec.key);
      if (layer) ordered.push(layer);
    }
    for (let index = 0; index < ordered.length; index += 1) {
      try {
        map.reorder(ordered[index], index);
      } catch {
        /* keep current order when reorder is unsupported */
      }
    }
  }
  for (let index = desired.length - 1; index >= 0; index -= 1) {
    const spec = desired[index];
    if (spec.zoom === false) continue;
    const layer = layerKeys.get(spec.key);
    if (!layer) continue;
    zoomToLayerExtent(layer, layerKind(layer), spec.initialExtent).catch(() => {});
    break;
  }

  await applyNow(activeModule);
  const failed = errors.filter(Boolean);
  if (failed.length) throw new Error(`场景同步失败：${failed.join('；')}`);
  return getState();
}

// ---------- 打印 ----------
// 打印服务在服务端取瓦片和图层，必须使用服务端能访问的地址：
// - 天地图浏览器端 tk 要换成服务端 tk
// - localhost / 127.0.0.1 要换成本机主机名（本机 ArcGIS Server 会拒绝回环地址）
// 直接生成 Web_Map_as_JSON 再提交，避免依赖 SDK 内部请求配置的模块单例。
function swapBasemapToken(value, basemapToken) {
  if (typeof value !== 'string' || !basemapToken) {
    return value;
  }
  if (TIANDITU_KEY && value.includes(TIANDITU_KEY)) {
    return value.split(TIANDITU_KEY).join(basemapToken);
  }
  if (basemapToken === TIANDITU_KEY) return value;
  return value;
}

function rewritePrintUrls(value, localHost) {
  if (typeof value !== 'string' || !localHost) return value;
  return value.replace(
    /(https?:\/\/)(?:localhost|127\.0\.0\.1)(?=[:/])/gi,
    (_match, scheme) => `${scheme}${localHost}`
  );
}

// 天地图 WebTileLayer 在打印服务的 Web_Map_as_JSON 里没有 tileInfo，
// 服务会按 Web Mercator 解释 4490 的 c 瓦片，底图整体错位。
// 打印时把天地图瓦片层换成 WMTS 层，让服务按服务自身声明的矩阵集取图。
function tiandituWmtsLayer(layer, serverToken) {
  const template = String(layer?.urlTemplate || '');
  if (!/tianditu\.gov\.cn/i.test(template)) return null;
  const hit = template.match(/tianditu\.gov\.cn\/([a-z0-9]+)_([cw])\/wmts/i);
  if (!hit) return null;

  const layerId = hit[1];
  const tileMatrixSet = hit[2];
  const query = template.split('?')[1] || '';
  const params = new URLSearchParams(query);
  const token = serverToken || params.get('tk') || '';
  const converted = {
    type: 'wmts',
    url: `https://t0.tianditu.gov.cn/${layerId}_${tileMatrixSet}/wmts`,
    layer: layerId,
    style: params.get('STYLE') || 'default',
    format: params.get('FORMAT') || 'tiles',
    tileMatrixSet,
    id: layer.id,
    title: layer.title,
    opacity: layer.opacity ?? 1,
    minScale: layer.minScale ?? 0,
    maxScale: layer.maxScale ?? 0,
  };
  if (token) converted.customParameters = { tk: token };
  if (layer.isReference || /^(cva|cia|cta)$/i.test(layerId)) converted.isReference = true;
  return converted;
}

function legendLabelFromValues(values) {
  if (!Array.isArray(values) || !values.length) return '';
  return values
    .map((value) => (Array.isArray(value) ? value.join(' / ') : String(value ?? '')))
    .filter(Boolean)
    .join(' / ');
}

// 打印服务的图例依赖 renderer 分类的 label；旧 paint.js 经常只写 value/symbol，
// 图例就会出现一排没有文字的面状色块。这里在提交前补上标签。
function fillPrintLegendLabels(webMap) {
  const renderers = [];
  const collect = (layer) => {
    if (!layer) return;
    const renderer =
      layer.layerDefinition?.drawingInfo?.renderer ||
      layer.drawingInfo?.renderer ||
      layer.renderer;
    if (renderer) renderers.push(renderer);
    for (const child of layer.layers || []) collect(child);
  };
  for (const layer of webMap.operationalLayers || []) collect(layer);

  for (const renderer of renderers) {
    if (renderer.type === 'uniqueValue') {
      for (const group of renderer.uniqueValueGroups || []) {
        for (const item of group.classes || []) {
          if (!item.label) item.label = legendLabelFromValues(item.values);
        }
      }
      for (const info of renderer.uniqueValueInfos || []) {
        if (!info.label) info.label = String(info.value ?? '');
      }
    } else if (renderer.type === 'classBreaks') {
      for (const info of renderer.classBreakInfos || []) {
        if (!info.label) {
          info.label = `${info.minValue ?? ''} – ${info.maxValue ?? ''}`;
        }
      }
    }
    if (renderer.defaultSymbol && !renderer.defaultLabel) {
      renderer.defaultLabel = '其他';
    }
  }
  return webMap;
}

function convertTiandituBasemaps(webMap, serverToken) {
  const baseLayers = [];
  const operational = [];
  const lists = [];
  if (Array.isArray(webMap.operationalLayers)) lists.push(webMap.operationalLayers);
  if (Array.isArray(webMap.baseMap?.baseMapLayers)) lists.push(webMap.baseMap.baseMapLayers);

  for (const list of lists) {
    for (const layer of list) {
      if (layer?.type !== 'WebTiledLayer') {
        operational.push(layer);
        continue;
      }
      const hit = String(layer.urlTemplate || '').match(/tianditu\.gov\.cn\/([a-z0-9]+)_([cw])\/wmts/i);
      if (hit && hit[2] === 'w') {
        // Web Mercator 的 WebTiledLayer 交给打印服务当底图：
        // 它默认按 Web Mercator 解释，正好匹配 _w；放进 baseMap 才不会盖住业务图层。
        const baseLayer = { ...layer };
        if (/^(cva|cia|cta)$/i.test(hit[1])) baseLayer.isReference = true;
        baseLayers.push(baseLayer);
        continue;
      }
      const converted = tiandituWmtsLayer(layer, serverToken);
      operational.push(converted || layer);
    }
  }

  // 无论底图是否走 baseMap，都要把转换后的 operationalLayers 写回去；
  // 4490 的 c 瓦片会转换成 WMTS 图层，仍放在 operationalLayers 里。
  webMap.operationalLayers = operational;
  if (baseLayers.length) {
    webMap.baseMap = {
      ...(webMap.baseMap || {}),
      title: webMap.baseMap?.title || '天地图',
      baseMapLayers: baseLayers,
    };
  }
  return webMap;
}

function printExecuteUrl(url) {
  let root = String(url || '').trim().replace(/\/+$/, '');
  if (!root) return '';
  if (/\/GPServer$/i.test(root)) {
    root = /utility\.arcgisonline\.com/i.test(root)
      ? `${root}/Export Web Map Task`
      : `${root}/Export Web Map`;
  }
  if (!/\/execute$/i.test(root)) root = `${root}/execute`;
  return root.replace(/ /g, '%20');
}

// 快速出图：截取当前 2D / 3D 视图画面，返回 data URL 给主进程保存或合成 PDF。
// 无底图时视图画布是透明的，直接导出会得到透明背景；统一合成白色背景，避免图片查看器显示为黑色。
async function takeViewScreenshot({ scale = 1, format = 'png', quality = 0.92 } = {}) {
  await view.when();
  const ratio = Math.max(1, Math.min(2, Number(scale) || 1));
  const width = Math.max(1, Math.round((Number(view.width) || 1) * ratio));
  const height = Math.max(1, Math.round((Number(view.height) || 1) * ratio));
  const shot = await view.takeScreenshot({ format: 'png', width, height });
  let source = null;
  if (shot?.dataUrl) {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('截图数据加载失败'));
      img.src = shot.dataUrl;
    });
    source = img;
  } else if (shot?.data?.data?.length) {
    const tmp = document.createElement('canvas');
    tmp.width = shot.data.width;
    tmp.height = shot.data.height;
    tmp.getContext('2d').putImageData(shot.data, 0, 0);
    source = tmp;
  }
  if (!source) throw new Error('当前视图没有返回截图数据');

  const outWidth = Math.max(1, Math.round(source.naturalWidth || source.width || width));
  const outHeight = Math.max(1, Math.round(source.naturalHeight || source.height || height));
  const requested = String(format || 'png').toLowerCase();
  const outputFormat = requested === 'jpg' || requested === 'jpeg' ? 'jpeg' : 'png';
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const context = canvas.getContext('2d');
  const needsWhiteBackground = currentBasemapId === 'none' || outputFormat === 'jpeg';
  if (needsWhiteBackground) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, outWidth, outHeight);
  }
  context.drawImage(source, 0, 0, outWidth, outHeight);
  const dataUrl =
    outputFormat === 'jpeg'
      ? canvas.toDataURL('image/jpeg', Math.max(0.1, Math.min(1, Number(quality) || 0.92)))
      : canvas.toDataURL('image/png');
  return {
    dataUrl,
    format: outputFormat,
    width: outWidth,
    height: outHeight,
    background: needsWhiteBackground ? '#ffffff' : null,
    spatialReference: view.spatialReference?.wkid || null,
    scale: Math.round(view.scale || 0),
  };
}

async function readPrintJson(response) {
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* 非 JSON 响应在下面给出状态码 */
  }
  if (!response.ok || data?.error) {
    const error = data?.error || {};
    const details = Array.isArray(error.details) && error.details.length ? `：${error.details.join('；')}` : '';
    throw new Error(`${error.message || `打印服务 HTTP ${response.status}`}${details}`);
  }
  return data;
}

function outputUrlOf(data) {
  const item = (data?.results || []).find(
    (result) => result?.paramName === 'Output_File' || result?.dataType === 'GPDataFile'
  );
  const value = item?.value;
  return typeof value === 'string' ? value : value?.url || '';
}

async function waitForPrintJob(taskUrl, jobId) {
  const jobUrl = `${taskUrl.replace(/\/execute$/i, '')}/jobs/${jobId}`;
  for (let i = 0; i < 120; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const response = await fetch(`${jobUrl}?f=json`, { signal: AbortSignal.timeout(30_000) });
    const data = await readPrintJson(response);
    const status = data.jobStatus || '';
    if (status === 'esriJobSucceeded') {
      const resultResponse = await fetch(`${jobUrl}/results/Output_File?f=json`, {
        signal: AbortSignal.timeout(60_000),
      });
      return outputUrlOf(await readPrintJson(resultResponse));
    }
    if (status === 'esriJobFailed' || status === 'esriJobCancelled' || status === 'esriJobTimedOut') {
      const messages = (data.messages || []).map((message) => message.description).filter(Boolean);
      throw new Error(`打印任务失败${messages.length ? `：${messages.join('；')}` : ''}`);
    }
  }
  throw new Error('打印任务等待超时');
}

function printableLayerUrl(value) {
  return String(value || '')
    .split('?')[0]
    .replace(/\/+$/, '')
    .toLowerCase();
}

function imageBase64FromDataUrl(dataUrl) {
  const text = String(dataUrl || '');
  const comma = text.indexOf(',');
  return comma >= 0 ? text.slice(comma + 1) : '';
}

// 部分 Portal 打印服务访问内网 HTTPS 图层会失败（证书/网络隔离）。
// 自动重试时把失败图层替换为客户端渲染的截图图层，打印服务只负责排版。
async function replaceFailingLayersWithScreenshots(webMapData, screenshotUrls) {
  const wanted = new Set(
    (Array.isArray(screenshotUrls) ? screenshotUrls : [])
      .map(printableLayerUrl)
      .filter(Boolean)
  );
  if (!wanted.size || !Array.isArray(webMapData?.operationalLayers)) return [];
  const layers = map.layers.toArray();
  const replacements = new Map();
  for (const layer of layers) {
    const layerUrl = printableLayerUrl(layer.url);
    if (!layerUrl) continue;
    const targets = [...wanted].filter(
      (url) =>
        url === layerUrl ||
        url.startsWith(`${layerUrl}/`) ||
        layerUrl.startsWith(`${url}/`)
    );
    if (!targets.length || targets.every((url) => replacements.has(url))) continue;
    try {
      const width = Math.max(2, Math.round(Number(view.width) || 1));
      const height = Math.max(2, Math.round(Number(view.height) || 1));
      const shot = await view.takeScreenshot({
        format: 'png',
        width,
        height,
        layers: [layer],
        ignoreBackground: true,
        ignorePadding: true,
      });
      const imageData = imageBase64FromDataUrl(shot?.dataUrl);
      const extent = view.extent?.clone?.()?.normalize?.(true)?.toJSON?.() || view.extent?.toJSON?.();
      if (!imageData || !extent) continue;
      const replacement = {
        type: 'image',
        imageData,
        extent,
        opacity: typeof layer.opacity === 'number' ? layer.opacity : 1,
        minScale: 0,
        maxScale: 0,
      };
      for (const target of targets) replacements.set(target, replacement);
    } catch (err) {
      console.warn(
        '[print] 图层截图回退失败:',
        layer.title || layer.url,
        err?.message || err
      );
    }
  }
  if (!replacements.size) return [];
  const next = [];
  const replaced = [];
  for (const item of webMapData.operationalLayers) {
    const itemUrl = printableLayerUrl(item?.url);
    const target = itemUrl
      ? [...replacements.keys()].find(
          (url) =>
            itemUrl === url ||
            itemUrl.startsWith(`${url}/`) ||
            url.startsWith(`${itemUrl}/`)
        )
      : '';
    if (!target) {
      next.push(item);
      continue;
    }
    next.push({
      ...replacements.get(target),
      id: item.id || target,
      title: item.title || target,
    });
    replaced.push(target);
  }
  if (next.length) webMapData.operationalLayers = next;
  return replaced;
}

// 整幅地图截图回退：打印服务无法访问底图或图层时，直接提交当前浏览器画面，
// 打印服务只负责图框、标题、比例尺和导出，不再请求任何外部服务。
async function replaceWithFullMapScreenshot(webMapData) {
  try {
    const width = Math.max(2, Math.round(Number(view.width) || 1));
    const height = Math.max(2, Math.round(Number(view.height) || 1));
    const shot = await view.takeScreenshot({
      format: 'png',
      width,
      height,
      ignorePadding: true,
    });
    const imageData = imageBase64FromDataUrl(shot?.dataUrl);
    const extent = view.extent?.clone?.()?.normalize?.(true)?.toJSON?.() || view.extent?.toJSON?.();
    if (!imageData || !extent) return false;
    delete webMapData.baseMap;
    webMapData.operationalLayers = [
      {
        id: 'geoview-map-screenshot',
        title: '地图',
        type: 'image',
        imageData,
        extent,
        opacity: 1,
        minScale: 0,
        maxScale: 0,
      },
    ];
    if (webMapData.layoutOptions) {
      webMapData.layoutOptions = {
        ...webMapData.layoutOptions,
        legendOptions: { operationalLayers: [] },
      };
    }
    return true;
  } catch (err) {
    console.warn('[print] 整幅地图截图回退失败:', err?.message || err);
    return false;
  }
}

async function printMap({
  url,
  token,
  basemapToken,
  localHost,
  legend,
  template: spec = {},
  deferRequest = false,
  screenshotUrls = [],
  fullMapScreenshot = false,
} = {}) {
  if (!url) throw new Error('printMap 缺少打印服务地址');
  if (typeof print.getGpPrintParams !== 'function') {
    throw new Error('当前 ArcGIS SDK 不支持打印参数生成');
  }
  await view.when();

  const layout = String(spec.layout || 'A4 Landscape');
  const format = String(spec.format || 'pdf').toLowerCase() === 'png'
    ? 'png32'
    : String(spec.format || 'pdf').toLowerCase();
  const template = new PrintTemplate({
    layout,
    format,
    layoutOptions: spec.layoutOptions || {},
    ...(spec.exportOptions ? { exportOptions: spec.exportOptions } : {}),
  });
  const params = new PrintParameters({ view, template });
  // getGpPrintParams 是 SDK 的打印参数生成器；缓存对象需要完整的图层/截图数组
  const cache = {
    is11xService: false,
    legendLayerNameMap: {},
    legendLayers: [],
    screenshotLayers: [],
  };

  let gp;
  try {
    gp = await print.getGpPrintParams(params, cache);
  } catch (err) {
    throw new Error(`生成打印参数失败：${err?.message || err}`);
  }

  let webMapData;
  try {
    webMapData = JSON.parse(String(gp.Web_Map_as_JSON || '{}'));
  } catch {
    throw new Error('打印参数不是有效 JSON');
  }
  if (legend === false) {
    webMapData.layoutOptions = {
      ...(webMapData.layoutOptions || {}),
      legendOptions: { operationalLayers: [] },
    };
  } else {
    fillPrintLegendLabels(webMapData);
  }
  const screenshotFallbackUrls = await replaceFailingLayersWithScreenshots(
    webMapData,
    screenshotUrls
  );
  const fullMapScreenshotApplied = fullMapScreenshot
    ? await replaceWithFullMapScreenshot(webMapData)
    : false;
  const webMap = rewritePrintUrls(
    swapBasemapToken(JSON.stringify(convertTiandituBasemaps(webMapData, basemapToken)), basemapToken),
    localHost
  );
  if (!webMap || webMap === '{}') throw new Error('打印参数为空');

  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(gp)) {
    if (value !== undefined && value !== null && key !== 'Web_Map_as_JSON') {
      body.set(key, String(value));
    }
  }
  body.set('Web_Map_as_JSON', webMap);
  if (token) body.set('token', String(token));
  body.set('f', 'json');

  const executeUrl = printExecuteUrl(url);
  if (deferRequest) {
    return {
      __printRequest: {
        url: executeUrl,
        body: body.toString(),
      },
      layout,
      format,
      scale: Math.round(view.scale || 0),
      screenshotFallbackUrls,
      fullMapScreenshot: fullMapScreenshotApplied,
    };
  }
  let data;
  try {
    const response = await fetch(executeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(240_000),
    });
    data = await readPrintJson(response);
  } catch (err) {
    throw new Error(`打印服务请求失败：${err?.message || err}`);
  }

  const resultUrl = data.jobId
    ? await waitForPrintJob(executeUrl, data.jobId)
    : outputUrlOf(data);
  if (!resultUrl) throw new Error('打印服务没有返回成果地址');

  return {
    url: resultUrl,
    layout,
    format,
    scale: Math.round(view.scale || 0),
  };
}

// 恢复离开视图时的范围（2D）或相机（3D）。命令通道和导出单页共用。
async function applyView(args = {}) {
  if (MODE !== 'map' && args.camera) {
    // SceneView.goTo(camera) 在 basemap 空间参考未解析时会抛错，
    // 直接赋 camera 更稳，也符合“恢复离开时的相机”语义。
    view.camera = args.camera;
    return getState();
  }
  const extent = args.extent;
  if (!extent) throw new Error('setView 缺少 extent 或 camera');
  const rawSr = args.spatialReference || extent.spatialReference || view.spatialReference;
  const spatialReference =
    typeof rawSr === 'number' ? { wkid: rawSr } : rawSr;
  await view.goTo(
    new Extent({
      xmin: extent.xmin,
      ymin: extent.ymin,
      xmax: extent.xmax,
      ymax: extent.ymax,
      spatialReference,
    })
  );
  return getState();
}

async function syncViewCompat(viewData, { forceBasemap = false } = {}) {
  if (!viewData) return getState();
  if (READONLY_PORTAL_ITEM) return { ...getState(), skipped: 'readonly-portal-item', errors: [] };
  const errors = [];
  const nextBasemap = JSON.stringify(viewData.basemap || null);
  const def = viewData.basemap;
  const isPortalDef = Boolean(def && def.kind === 'portal' && Array.isArray(def.baseMapLayers));
  const desiredBasemapId =
    !def || def.kind === 'none' || def.id === 'none'
      ? 'none'
      : isPortalDef
        ? 'portal'
        : String(def.id || 'none');
  const basemapMissing =
    desiredBasemapId !== 'none' && (!map.basemap || !(map.basemap.baseLayers?.length > 0));
  if (
    forceBasemap ||
    basemapMissing ||
    nextBasemap !== lastPluginBasemapJson ||
    currentBasemapId !== desiredBasemapId
  ) {
    try {
      if (!def || def.kind === 'none' || def.id === 'none') {
        await setBasemap('none', false);
      } else if (isPortalDef) {
        await setBasemap('portal', def.labels !== false, def);
      } else {
        await setBasemap(def.id, def.labels !== false);
      }
      lastPluginBasemapJson = nextBasemap;
    } catch (err) {
      errors.push({
        key: 'basemap',
        title: '底图',
        stage: 'basemap',
        error: err?.message || String(err),
      });
    }
  }
  try {
    await syncLayers({ layers: viewData.layers || [] });
  } catch (err) {
    errors.push({
      key: 'layers',
      title: '图层',
      stage: 'layer',
      error: err?.message || String(err),
    });
  }
  return { ...getState(), errors };
}

async function handleCommand(cmd, args = {}) {
  switch (cmd) {
    case 'addLayer':
      return addLayer(args);
    case 'syncLayers':
      return syncLayers(args);
    case 'syncView':
      return syncViewCompat(args.view, { forceBasemap: args.forceBasemap === true });
    case 'reloadPaint':
      await applyNow(activeModule);
      return { ok: true };
    case 'getViewState':
      return {
        spatialReference: view.spatialReference?.wkid ?? null,
        extent: view.extent?.toJSON?.() || null,
        camera: MODE === 'map' ? null : view.camera?.toJSON?.() || null,
      };
    case 'getState':
      return getState();
    case 'getScene':
      return getScene();
    case 'exportPortalItem':
      return portalItemDocument();
    case 'removeLayer':
      return removeLayer(args);
    case 'printMap':
      return printMap(args);
    case 'takeScreenshot':
      return takeViewScreenshot(args);
    case 'reapply':
      await applyNow(activeModule);
      return getState();
    case 'setBasemap':
      return {
        id: await setBasemap(args.id, args.labels !== false, args.basemap || null),
        basemap: currentBasemapId === 'none' ? null : currentBasemapId,
        labels: currentBasemapLabels,
      };
    case 'setView':
      return applyView(args);
    case 'reloadViewerConfig':
      return refreshViewerConfig();
    case 'reloadPortalAuth':
      return { ok: await refreshPortalAuth() };
    case 'getBasemap':
      return {
        id: currentBasemapId,
        title: BASEMAPS[currentBasemapId]?.title || '',
        labels: currentBasemapLabels,
        options: Object.entries(BASEMAPS).map(([id, spec]) => ({
          id,
          title: spec.title,
          crs: spec.crs,
        })),
      };
    default:
      throw new Error(`未知的场景命令：${cmd}`);
  }
}

// 导出单页没有外壳，不需要命令通道；把整条分发链留给 tree-shaking。
if (!globalThis.__GEOVIEW_EXPORT_BUILD__) {
  window.addEventListener('message', async (event) => {
    const msg = event.data;
    if (!msg || msg.source !== 'dsh-arcgis-shell' || msg.type !== 'cmd') return;
    if (!COMMAND_GATE.isAllowed(event, msg)) return;

    try {
      const data = await handleCommand(msg.cmd, msg.args);
      post({ type: 'cmd-reply', id: msg.id, ok: true, data });
    } catch (err) {
      post({ type: 'cmd-reply', id: msg.id, ok: false, error: err?.message || String(err) });
    }
  });

  // 点击地图 iframe 内部时通知外壳收起底图菜单等浮层（iframe 内事件不会冒泡到父页面）。
  window.addEventListener(
    'pointerdown',
    () => {
      post({ type: 'interact' });
    },
    true
  );
}

// ---------- 用户代码可用的上下文 ----------
function resolveTarget(target) {
  if (target && typeof target === 'object') return target;
  const hit = findLayer(target);
  if (hit) return hit;
  const titles = map.layers.toArray().map((l) => l.title || l.url);
  throw new Error(
    `找不到图层：${target}。当前图层：${titles.length ? titles.join(' | ') : '（空）'}`
  );
}

function parentLayerOf(item) {
  for (const layer of map?.layers?.toArray?.() || []) {
    if (!layer || layer === item) continue;
    const subs = layer.allSublayers?.toArray?.() || layer.sublayers?.toArray?.() || [];
    if (subs.includes(item)) return layer;
  }
  return null;
}

function style(target, patch = {}) {
  const item = resolveTarget(target);
  const p = patch || {};
  const applied = {};
  const isSublayer = Boolean(
    item &&
      (typeof item.sublayerId === 'number' || item.type === 'sublayer' || item.source)
  );
  const isRaster = item?.source?.dataSource?.type === 'raster';

  if (item.type === 'map-image') {
    if (p.renderer || p.labelingInfo) {
      throw new Error(
        `${layerLabel(item)} 是整幅 MapImageLayer，不能直接改 renderer / labelingInfo。` +
          '请改它的子图层（ctx.findSublayer(name)），或改用 FeatureLayer 重新加载该图层。'
      );
    }
  }

  if (isRaster && (p.renderer || p.labelingInfo)) {
    throw new Error(
      `${layerLabel(item)} 是栅格动态子图层，不能设 renderer / labelingInfo。只能改 opacity / visible / minScale / maxScale。`
    );
  }

  if (p.renderer) {
    const vv = p.renderer.visualVariables;
    if (isSublayer && vv && (vv.length || vv.size)) {
      throw new Error(
        '服务端子图层不支持 visualVariables（会被 ArcGIS Server 忽略）。' +
          '请改用 unique-value / class-breaks 的 symbol，或把该图层改成 FeatureLayer。'
      );
    }
    assertFields(item, rendererFields(p.renderer), 'renderer ');
    // 图例依赖分类 label；Agent 经常只写 value/symbol，这里兜底补上
    if (p.renderer.type === 'uniqueValue') {
      for (const info of p.renderer.uniqueValueInfos || []) {
        if (!info.label) info.label = String(info.value ?? '');
      }
    } else if (p.renderer.type === 'classBreaks') {
      for (const info of p.renderer.classBreakInfos || []) {
        if (!info.label) info.label = `${info.minValue ?? ''} – ${info.maxValue ?? ''}`;
      }
    }
    if (p.renderer.defaultSymbol && !p.renderer.defaultLabel) {
      p.renderer.defaultLabel = '其他';
    }
    item.renderer = p.renderer;
    applied.renderer = p.renderer.type;
  }

  if (p.labelingInfo) {
    const list = Array.isArray(p.labelingInfo) ? p.labelingInfo : [p.labelingInfo];
    assertFields(item, labelingFields(list), 'labelingInfo ');
    item.labelingInfo = list;
    // MapImageLayer 的子图层必须显式打开 labelsVisible，否则 labelingInfo 不生效
    if (isSublayer) item.labelsVisible = true;
    applied.labelingCount = list.length;
  }

  if (p.definitionExpression !== undefined) {
    const expression = String(p.definitionExpression ?? '').trim();
    if (expression) assertFields(item, expressionFields(expression), 'definitionExpression ');
    item.definitionExpression = expression || null;
    applied.definitionExpression = expression || null;
  }

  if (typeof p.opacity === 'number') {
    item.opacity = Math.min(1, Math.max(0, p.opacity));
    applied.opacity = item.opacity;
  }

  if (typeof p.visible === 'boolean') {
    item.visible = p.visible;
    applied.visible = p.visible;
  }

  if (typeof p.minScale === 'number') {
    item.minScale = p.minScale;
    applied.minScale = p.minScale;
  }

  if (typeof p.maxScale === 'number') {
    item.maxScale = p.maxScale;
    applied.maxScale = p.maxScale;
  }

  if (Object.keys(applied).length === 0) {
    throw new Error(
      'style 没有收到任何可用的改动。支持的键：renderer / labelingInfo / definitionExpression / opacity / visible / minScale / maxScale'
    );
  }
  if (
    isSublayer &&
    ('renderer' in applied || 'labelingCount' in applied || 'definitionExpression' in applied)
  ) {
    const parent = parentLayerOf(item);
    if (parent && typeof parent.refresh === 'function') {
      try {
        Promise.resolve(parent.refresh()).catch(() => {});
      } catch {
        /* ignore refresh failure */
      }
    }
  }
  return applied;
}

function describe(target) {
  const item = resolveTarget(target);
  const base = describeForScene(item);
  if (base.kind === 'feature' || base.sublayer) {
    base.fieldDetails = (item.fields || [])
      .slice(0, 40)
      .map((f) => ({ name: f.name, type: f.type, alias: f.alias }));
  }
  return base;
}

const ctx = {
  view,
  map,
  mode: MODE,
  get layers() {
    return map.layers.toArray();
  },
  featureLayers: () =>
    map.layers
      .toArray()
      .filter((l) =>
        ['feature', 'geojson', 'csv', 'wfs', 'subtype-group', 'oriented-imagery'].includes(
          l.type
        )
      ),
  layer: (idOrTitle) => findLayer(idOrTitle),
  findSublayer,
  describeLayer,
  describe,
  fieldsOf,
  style,
  camera: () => (MODE === 'map' ? null : view.camera?.toJSON?.() || null),
  setGround: (def) => setGround(def),
  reapply: () => applyNow(activeModule),
  log: (...args) => emitLog(args),
  workspaceUrl: (relPath) => workspaceAssetUrl(relPath),
  assetUrl: (relPath) => workspaceAssetUrl(relPath),
  scene: getScene,
};

// Use document.baseURI (the view root) instead of `new URL(\`../${rel}\`, import.meta.url)`.
// Vite statically expands the latter into an import glob of every file in the view
// directory, which breaks module loading when blocked files exist there.
function workspaceAssetUrl(relPath) {
  const clean = String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^\.\//, '');
  if (!clean || clean.includes('..')) return '';
  const encoded = clean
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return new URL(encoded, document.baseURI).href;
}

// ---------- HMR ----------
if (import.meta.hot) {
  import.meta.hot.accept('../src/paint.js', (mod) => {
    if (mod) applyNow(mod);
  });

  import.meta.hot.on('vite:error', (payload) => {
    post({
      type: 'error',
      source: 'vite',
      message: payload?.err?.message || '用户代码编译失败',
      stack: String(payload?.err?.stack || '').slice(0, 1500),
    });
  });
}

// ---------- 启动 ----------
let booted = false;

// 导出单页没有外壳：视图 ready 后自己按内联的 scene.json 恢复图层和视野。
async function bootStandalone() {
  try {
    if (!READONLY_PORTAL_ITEM) {
      const layers = Array.isArray(INITIAL_SCENE?.layers) ? INITIAL_SCENE.layers : [];
      if (layers.length) await syncLayers({ layers });
    }
    if (INITIAL_SCENE?.view) await applyView(INITIAL_SCENE.view);
    post({ type: 'standalone-ready', layerCount: map.layers.length });
  } catch (err) {
    post({ type: 'error', message: `导出页面初始化失败：${err?.message || err}` });
  }
}

view
  .when(() => {
    booted = true;
    // 默认无底图，外壳随后按用户上次的选择覆盖（换底图不改 view.extent）。
    // 导出页面没有外壳，保留 scene.json 里已经挂上的底图。
    if (!globalThis.__GEOVIEW_EXPORT_BUILD__ && !basemapChosen) setBasemap('none').catch(() => {});
    if (!globalThis.__GEOVIEW_EXPORT_BUILD__ && INITIAL_SCENE?.view) {
      applyView(INITIAL_SCENE.view).catch(() => {});
    }
    post({
      type: 'ready',
      spatialReference: view.spatialReference.wkid,
      basemap: currentBasemapId,
      labels: currentBasemapLabels,
      scene: currentSceneSnapshot(),
    });
    applyNow(activeModule);
    if (globalThis.__GEOVIEW_EXPORT_BUILD__) bootStandalone();
  })
  .catch((err) => {
    post({ type: 'error', message: `地图初始化失败：${err?.message || err}` });
  });

// 看门狗：应用内 20 秒还没 ready 就把现场信息报上去，避免静默卡死。
// 导出页面由自身 HTML 的加载超时提示负责，不需要这段诊断。
if (!globalThis.__GEOVIEW_EXPORT_BUILD__) {
  setTimeout(() => {
    if (booted) return;
    const box = document.getElementById('viewDiv')?.getBoundingClientRect();
    post({
      type: 'error',
      message: `地图 20 秒内未完成初始化（容器 ${Math.round(box?.width || 0)}×${Math.round(box?.height || 0)}）`,
      detail: {
        baseURI: document.baseURI,
        assetsPath: esriConfig.assetsPath,
        mapLoaded: map.loaded,
        viewReady: view.ready,
        viewUpdating: view.updating,
        viewInteracting: view.interacting,
        scale: Math.round(view.scale || 0),
        sr: view.spatialReference?.wkid,
        containerW: view.container?.offsetWidth,
        containerH: view.container?.offsetHeight,
      },
    });
  }, 20_000);
}
