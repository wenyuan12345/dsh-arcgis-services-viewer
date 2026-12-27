// Per-host-workspace persistence for ArcGIS views and scenes.
import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE_DIR_NAME } from '../shared.js';
import { readJsonFile, writeJsonFile } from './json-file.js';

const INITIAL_PAINT_CODE = `// 这是你的地图表达代码。保存后地图会通过 Vite HMR 立即更新，不会重载。
//
// paint.js 是普通 ESM：需要 ArcGIS 类时直接 import 模块路径。
// 不确定类在哪个模块时，让 Agent 调用 arcgis_find_class，例如：
//   SimpleRenderer → @arcgis/core/renderers/SimpleRenderer.js
//
// ctx = {
//   view / map / layers            MapView、Map、当前图层数组
//   mode                           map / global / local
//   featureLayers()                所有 FeatureLayer / GeoJSONLayer / CSVLayer / WFSLayer 等
//   layer('标题或 id 或 url')       按名称找图层
//   findSublayer(name)             在 MapImageLayer 里找子图层（id / 标题）
//   fieldsOf(layer)                字段名数组
//   describe(layer)                图层详情（geometryType / objectIdField / fields / rendererType ...）
//   style(layer, patch)            写样式并校验字段，patch 支持
//                                  renderer / labelingInfo / definitionExpression / opacity / visible / minScale / maxScale
//   scene()                        当前场景快照
//   camera()                       3D 当前相机（2D 返回 null）
//   setGround({ url })             添加地形；不传 url 恢复平面
//   log(...args)                   输出诊断日志（会随运行时状态回传）
//   workspaceUrl(rel) / assetUrl(rel)  引用视图 assets/ 下的静态资源
//   reapply()                      重新执行当前 paint
// }
//
// 返回一个函数，它会在下一次更新前被调用，用来撤销你本次做的改动。

// import SimpleRenderer from '@arcgis/core/renderers/SimpleRenderer.js';
// import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol.js';

export function paint(ctx) {
  // 示例：把一个面图层画成半透明蓝色
  //
  // const layer = ctx.featureLayers()[0];
  // if (!layer) return () => {};
  //
  // ctx.style(layer, {
  //   renderer: new SimpleRenderer({
  //     symbol: new SimpleFillSymbol({
  //       color: [77, 107, 254, 0.35],
  //       outline: { color: [77, 107, 254, 0.8], width: 1 },
  //     }),
  //   }),
  // });
  //
  // const fields = ctx.fieldsOf(layer);

  return () => {
    // 撤销逻辑写在这里
  };
}
`;

function nowIso() {
  return new Date().toISOString();
}

function slugId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizePortalItemMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const itemId = String(raw.itemId || raw.id || '');
  return {
    id: String(raw.id || itemId),
    itemId,
    title: String(raw.title || ''),
    type: String(raw.type || ''),
    portalId: String(raw.portalId || ''),
    portalName: String(raw.portalName || ''),
    url: String(raw.url || ''),
    itemModified: raw.itemModified ? String(raw.itemModified) : null,
    savedAt: raw.savedAt ? String(raw.savedAt) : '',
  };
}

function normalizeRuntimeScene(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const layers = Array.isArray(raw.layers) ? raw.layers.slice(0, 100) : [];
  return {
    mode: String(raw.mode || ''),
    view: raw.view && typeof raw.view === 'object' ? raw.view : null,
    basemap: raw.basemap ?? null,
    basemapLabels: raw.basemapLabels ?? null,
    layerCount: Number(raw.layerCount) || layers.length,
    layers,
  };
}

function normalizeRuntimeLogs(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => String(item || '').trim().slice(0, 1000))
    .filter(Boolean)
    .slice(-30);
}

function normalizeRuntimeErrors(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, 20)) {
    if (typeof item === 'string' && item.trim()) {
      out.push({ message: item.trim() });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const message = String(item.message || item.error || '').trim();
    if (!message) continue;
    out.push({
      ...(item.key ? { key: String(item.key) } : {}),
      ...(item.title ? { title: String(item.title) } : {}),
      ...(item.stage ? { stage: String(item.stage) } : {}),
      message,
      ...(item.stack ? { stack: String(item.stack).slice(0, 1500) } : {}),
    });
  }
  return out;
}

function normalizeExtentSpec(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const xmin = Number(raw.xmin);
  const ymin = Number(raw.ymin);
  const xmax = Number(raw.xmax);
  const ymax = Number(raw.ymax);
  if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) return null;
  const wkid = Number(raw.spatialReference?.latestWkid ?? raw.spatialReference?.wkid ?? raw.spatialReference);
  return {
    xmin,
    ymin,
    xmax,
    ymax,
    ...(Number.isFinite(wkid) && wkid ? { spatialReference: wkid } : {}),
  };
}

function mergeFieldTypes(existing, incoming) {
  const previous = new Map(
    (Array.isArray(existing) ? existing : [])
      .filter((field) => field && field.name)
      .map((field) => [String(field.name), field])
  );
  return incoming.slice(0, 200).map((field) => {
    if (!field || !field.name) return field;
    const old = previous.get(String(field.name));
    if (!old) return field;
    return {
      ...old,
      ...field,
      ...(old.alias && !field.alias ? { alias: old.alias } : {}),
      ...(old.domain && !field.domain ? { domain: old.domain } : {}),
    };
  });
}

function mergeSublayerFields(existing, incoming) {
  const previous = new Map(
    (Array.isArray(existing) ? existing : [])
      .filter((item) => item && (item.sublayerId ?? item.id) !== undefined)
      .map((item) => [String(item.sublayerId ?? item.id), item])
  );
  return incoming.slice(0, 60).map((item) => {
    const id = item?.sublayerId ?? item?.id;
    const old = id === undefined || id === null ? null : previous.get(String(id));
    if (!old) return item;
    return {
      ...old,
      ...item,
      ...(Array.isArray(item.fields) && item.fields.length
        ? { fields: item.fields }
        : old.fields
          ? { fields: old.fields }
          : {}),
      ...(Array.isArray(item.fieldTypes) && item.fieldTypes.length
        ? { fieldTypes: mergeFieldTypes(old.fieldTypes, item.fieldTypes) }
        : old.fieldTypes
          ? { fieldTypes: old.fieldTypes }
          : {}),
      ...(old.geometryType && !item.geometryType ? { geometryType: old.geometryType } : {}),
      ...(old.objectIdField && !item.objectIdField ? { objectIdField: old.objectIdField } : {}),
      ...(Number(old.minScale) > 0 && !Number(item.minScale) ? { minScale: old.minScale } : {}),
      ...(Number(old.maxScale) > 0 && !Number(item.maxScale) ? { maxScale: old.maxScale } : {}),
    };
  });
}

function normalizeLayer(spec = {}) {
  const url = String(spec.url || '').trim();
  if (!url) throw new Error('图层缺少 url');
  const initialExtent = normalizeExtentSpec(spec.initialExtent);
  const fullExtent = normalizeExtentSpec(spec.fullExtent);
  return {
    id: String(spec.id || slugId('layer')),
    key: String(spec.key || spec.id || url.replace(/\/+$/, '')),
    title: String(spec.title || spec.serviceName || url).trim(),
    url,
    kind: String(spec.kind || 'dynamic'),
    visible: spec.visible !== false,
    ...(spec.layerId !== undefined && spec.layerId !== null ? { layerId: spec.layerId } : {}),
    ...(spec.serviceName ? { serviceName: String(spec.serviceName) } : {}),
    ...(spec.itemId ? { itemId: String(spec.itemId) } : {}),
    ...(spec.portalId ? { portalId: String(spec.portalId) } : {}),
    ...(spec.zoom === false ? { zoom: false } : {}),
    ...(Array.isArray(spec.sublayers) && spec.sublayers.length ? { sublayers: spec.sublayers } : {}),
    ...(spec.collectionId ? { collectionId: String(spec.collectionId) } : {}),
    ...(spec.activeLayer ? { activeLayer: spec.activeLayer } : {}),
    ...(spec.featureType ? { featureType: String(spec.featureType) } : {}),
    ...(Array.isArray(spec.fields) && spec.fields.length
      ? { fields: spec.fields.map((name) => String(name)) }
      : {}),
    ...(Array.isArray(spec.fieldTypes) && spec.fieldTypes.length
      ? { fieldTypes: spec.fieldTypes.slice(0, 200) }
      : {}),
    ...(spec.displayField ? { displayField: String(spec.displayField) } : {}),
    ...(spec.rendererType ? { rendererType: String(spec.rendererType) } : {}),
    ...(spec.defaultRenderer && typeof spec.defaultRenderer === 'object'
      ? { defaultRenderer: spec.defaultRenderer }
      : {}),
    ...(typeof spec.hasLabels === 'boolean' ? { hasLabels: spec.hasLabels } : {}),
    ...(spec.definitionExpression
      ? { definitionExpression: String(spec.definitionExpression) }
      : {}),
    ...(spec.subtypeField ? { subtypeField: String(spec.subtypeField) } : {}),
    ...(Array.isArray(spec.subtypes) && spec.subtypes.length
      ? { subtypes: spec.subtypes.slice(0, 40) }
      : {}),
    ...(typeof spec.supportsAdvancedQueries === 'boolean'
      ? { supportsAdvancedQueries: spec.supportsAdvancedQueries }
      : {}),
    ...(typeof spec.supportsStatistics === 'boolean'
      ? { supportsStatistics: spec.supportsStatistics }
      : {}),
    ...(typeof spec.hasAttachments === 'boolean'
      ? { hasAttachments: spec.hasAttachments }
      : {}),
    ...(typeof spec.canBeFeatureLayer === 'boolean'
      ? { canBeFeatureLayer: spec.canBeFeatureLayer }
      : {}),
    ...(Array.isArray(spec.sublayerFields) && spec.sublayerFields.length
      ? { sublayerFields: spec.sublayerFields.slice(0, 60) }
      : {}),
    ...(spec.geometryType ? { geometryType: String(spec.geometryType) } : {}),
    ...(spec.objectIdField ? { objectIdField: String(spec.objectIdField) } : {}),
    ...(Number.isFinite(Number(spec.spatialReference)) && Number(spec.spatialReference)
      ? { spatialReference: Number(spec.spatialReference) }
      : {}),
    ...(Number(spec.minScale) > 0 ? { minScale: Number(spec.minScale) } : {}),
    ...(Number(spec.maxScale) > 0 ? { maxScale: Number(spec.maxScale) } : {}),
    ...(initialExtent ? { initialExtent } : {}),
    ...(fullExtent ? { fullExtent } : {}),
    ...(spec.style && typeof spec.style === 'object' ? { style: spec.style } : {}),
    addedAt: spec.addedAt || nowIso(),
  };
}

export class ViewerWorkspace {
  constructor({ hostWorkspace = process.cwd(), dirName = WORKSPACE_DIR_NAME, rootDir } = {}) {
    this.hostWorkspace = path.resolve(hostWorkspace);
    this.rootDir = rootDir ? path.resolve(rootDir) : path.join(this.hostWorkspace, dirName);
    this.viewsDir = path.join(this.rootDir, 'views');
    this.stateFile = path.join(this.rootDir, 'state.json');
    this.initialized = false;
    this.stateCache = null;
  }

  invalidateState() {
    this.stateCache = null;
  }

  init() {
    if (this.initialized) return this;
    fs.mkdirSync(this.viewsDir, { recursive: true });
    let state = readJsonFile(this.stateFile, { fallback: null });
    if (!state || typeof state !== 'object') {
      state = { activeViewId: '' };
      writeJsonFile(this.stateFile, state, { backup: false });
    }
    if (!this.listViews().length) {
      this.createView({ title: '默认视图', viewType: 'map' });
    } else if (!state.activeViewId || !this.viewExists(state.activeViewId)) {
      const first = this.listViews()[0];
      this.setActiveView(first.id);
    }
    this.initialized = true;
    this.invalidateState();
    return this;
  }

  assertViewId(id) {
    const value = String(id || '').trim();
    if (!/^[a-z0-9_]+$/i.test(value)) throw new Error('非法视图 ID');
    return value;
  }

  taskDir(id) {
    const viewId = this.assertViewId(id);
    const dir = path.join(this.viewsDir, viewId);
    if (path.resolve(path.dirname(dir)) !== path.resolve(this.viewsDir)) {
      throw new Error('拒绝访问视图目录');
    }
    return dir;
  }

  viewExists(id) {
    try {
      return fs.existsSync(path.join(this.taskDir(id), 'view.json'));
    } catch {
      return false;
    }
  }

  readViewMeta(id) {
    if (!this.viewExists(id)) return null;
    const dir = this.taskDir(id);
    const meta = readJsonFile(path.join(dir, 'view.json'), { fallback: null });
    if (!meta || typeof meta !== 'object') return null;
    return {
      id: String(meta.id || id),
      title: String(meta.title || '未命名视图'),
      viewType: String(meta.viewType || 'map'),
      spatialReference:
        meta.spatialReference === null || meta.spatialReference === undefined
          ? null
          : Number(meta.spatialReference) || null,
      revision: Number(meta.revision) || 1,
      readonly: Boolean(meta.readonly),
      portalItem: normalizePortalItemMeta(meta.portalItem),
      createdAt: String(meta.createdAt || nowIso()),
      updatedAt: String(meta.updatedAt || meta.createdAt || nowIso()),
    };
  }

  readScene(id) {
    const dir = this.taskDir(id);
    const scene = readJsonFile(path.join(dir, 'scene.json'), { fallback: null });
    if (!scene || typeof scene !== 'object') {
      return {
        type: 'map',
        spatialReference: null,
        basemap: null,
        view: null,
        layers: [],
      };
    }
    return {
      type: String(scene.type || 'map'),
      spatialReference:
        scene.spatialReference === null || scene.spatialReference === undefined
          ? null
          : Number(scene.spatialReference) || null,
      basemap: scene.basemap && typeof scene.basemap === 'object' ? scene.basemap : null,
      view: scene.view && typeof scene.view === 'object' ? scene.view : null,
      layers: Array.isArray(scene.layers) ? scene.layers : [],
    };
  }

  writeScene(id, scene, { backup = true } = {}) {
    const viewId = this.assertViewId(id);
    if (!this.viewExists(viewId)) throw new Error(`视图不存在：${viewId}`);
    writeJsonFile(path.join(this.taskDir(viewId), 'scene.json'), {
      type: String(scene.type || 'map'),
      spatialReference:
        scene.spatialReference === null || scene.spatialReference === undefined
          ? null
          : Number(scene.spatialReference) || null,
      basemap: scene.basemap && typeof scene.basemap === 'object' ? scene.basemap : null,
      view: scene.view && typeof scene.view === 'object' ? scene.view : null,
      layers: Array.isArray(scene.layers) ? scene.layers : [],
    }, { backup });
    this.invalidateState();
    return this.getView(viewId);
  }

  getView(id) {
    const viewId = String(id || '').trim();
    const meta = this.readViewMeta(viewId);
    if (!meta) return null;
    const scene = this.readScene(viewId);
    return {
      ...meta,
      type: scene.type,
      spatialReference: scene.spatialReference ?? meta.spatialReference,
      basemap: scene.basemap,
      camera: scene.view?.camera || null,
      extent: scene.view?.extent || null,
      layers: scene.layers,
    };
  }

  listViews() {
    if (!fs.existsSync(this.viewsDir)) return [];
    const views = [];
    for (const entry of fs.readdirSync(this.viewsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const view = this.readViewMeta(entry.name);
      if (view) views.push(view);
    }
    // Keep view tabs in stable creation order; editing a view must not reorder tabs.
    views.sort(
      (a, b) =>
        String(a.createdAt).localeCompare(String(b.createdAt)) ||
        String(a.id).localeCompare(String(b.id))
    );
    return views;
  }

  readState() {
    const state = readJsonFile(this.stateFile, { fallback: { activeViewId: '' } }) || {};
    return { activeViewId: String(state.activeViewId || '') };
  }

  setActiveView(id) {
    const viewId = this.assertViewId(id);
    if (!this.viewExists(viewId)) throw new Error(`视图不存在：${viewId}`);
    writeJsonFile(this.stateFile, { activeViewId: viewId });
    this.invalidateState();
    return viewId;
  }

  createView({
    title = '',
    viewType = 'map',
    spatialReference = null,
    basemap = null,
    activate = true,
    readonly = false,
    portalItem = null,
    portalSnapshot = null,
  } = {}) {
    const allowed = new Set(['map', 'global-scene', 'local-scene']);
    let type = allowed.has(viewType) ? viewType : 'map';
    let sr =
      spatialReference === null || spatialReference === undefined || spatialReference === 'auto'
        ? null
        : Number(spatialReference) || null;
    if (type === 'global-scene') {
      sr = 3857;
    }
    const id = slugId('view');
    const dir = this.taskDir(id);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'outputs'), { recursive: true });
    const now = nowIso();
    const portalMeta = readonly ? normalizePortalItemMeta(portalItem) : null;
    const meta = {
      id,
      title: String(title || '未命名视图').trim() || '未命名视图',
      viewType: type,
      spatialReference: sr,
      revision: 1,
      ...(readonly ? { readonly: true, portalItem: portalMeta } : {}),
      createdAt: now,
      updatedAt: now,
    };
    writeJsonFile(path.join(dir, 'view.json'), meta, { backup: false });
    if (readonly && portalSnapshot && typeof portalSnapshot === 'object') {
      writeJsonFile(path.join(dir, 'portal-item.json'), portalSnapshot, { backup: false });
    }
    writeJsonFile(
      path.join(dir, 'scene.json'),
      {
        type,
        spatialReference: sr,
        basemap: readonly ? null : basemap || null,
        view: null,
        layers: [],
      },
      { backup: false }
    );
    const paintFile = path.join(dir, 'src', 'paint.js');
    if (!fs.existsSync(paintFile)) {
      fs.writeFileSync(paintFile, INITIAL_PAINT_CODE, 'utf8');
    }
    if (activate) this.setActiveView(id);
    this.invalidateState();
    return this.getView(id);
  }

  assertEditableView(id, action = '修改') {
    const viewId = this.assertViewId(id);
    const meta = this.readViewMeta(viewId);
    if (!meta) throw new Error(`视图不存在：${viewId}`);
    if (meta.readonly) {
      const kind = meta.portalItem?.type || 'Portal 条目';
      throw new Error(
        `当前视图是只读 Portal ${kind}（${meta.title}），不能${action}；请新建可编辑视图后重新加载数据`
      );
    }
    return meta;
  }

  portalItemPath(id) {
    return path.join(this.taskDir(id), 'portal-item.json');
  }

  readPortalItem(id) {
    return readJsonFile(this.portalItemPath(id), { fallback: null });
  }

  writePortalItemSnapshot(id, snapshot, { portalItem = null, resetViewState = false } = {}) {
    const viewId = this.assertViewId(id);
    if (!this.viewExists(viewId)) throw new Error(`视图不存在：${viewId}`);
    const meta = this.readViewMeta(viewId);
    if (!meta?.readonly) throw new Error(`视图不是只读 Portal 视图：${viewId}`);
    writeJsonFile(this.portalItemPath(viewId), snapshot, { backup: false });
    if (resetViewState) {
      const scene = this.readScene(viewId);
      scene.view = null;
      this.writeScene(viewId, scene);
    }
    return this.updateViewMeta(viewId, {
      ...(portalItem ? { portalItem: normalizePortalItemMeta(portalItem) } : {}),
    });
  }

  updateViewMeta(id, patch = {}) {
    const viewId = this.assertViewId(id);
    const meta = this.readViewMeta(viewId);
    if (!meta) throw new Error(`视图不存在：${viewId}`);
    const next = {
      ...meta,
      ...patch,
      id: viewId,
      revision: (meta.revision || 1) + 1,
      updatedAt: nowIso(),
    };
    writeJsonFile(path.join(this.taskDir(viewId), 'view.json'), next);
    this.invalidateState();
    return this.getView(viewId);
  }

  deleteView(id) {
    const viewId = this.assertViewId(id);
    const views = this.listViews();
    if (views.length <= 1) throw new Error('至少保留一个视图');
    if (!this.viewExists(viewId)) throw new Error(`视图不存在：${viewId}`);
    fs.rmSync(this.taskDir(viewId), { recursive: true, force: true });
    const state = this.readState();
    if (state.activeViewId === viewId) {
      this.setActiveView(this.listViews()[0].id);
    }
    this.invalidateState();
    return this.state();
  }

  setBasemap(id, basemap, { spatialReference } = {}) {
    const viewId = this.assertViewId(id);
    this.assertEditableView(viewId, '切换底图');
    const scene = this.readScene(viewId);
    scene.basemap = basemap && typeof basemap === 'object' ? basemap : null;
    const updateSr = spatialReference !== undefined;
    if (updateSr) {
      scene.spatialReference =
        spatialReference === null || spatialReference === undefined
          ? null
          : Number(spatialReference) || null;
    }
    this.writeScene(viewId, scene);
    return this.touchView(
      viewId,
      updateSr ? { spatialReference: scene.spatialReference } : {}
    );
  }

  setViewState(id, viewState) {
    const viewId = this.assertViewId(id);
    if (!this.viewExists(viewId)) throw new Error(`视图不存在：${viewId}`);
    const scene = this.readScene(viewId);
    const nextView = viewState && typeof viewState === 'object' ? viewState : null;
    // Unchanged camera/extent is common (periodic persistence ticks); skip the
    // disk write entirely in that case.
    if (JSON.stringify(scene.view ?? null) === JSON.stringify(nextView)) {
      return this.getView(viewId);
    }
    scene.view = nextView;
    // View camera/extent is runtime persistence, not a workspace revision:
    // updating it must not trigger a runtime sync/reload loop.
    this.writeScene(viewId, scene, { backup: false });
    return this.getView(viewId);
  }

  updateLayerMetadata(viewId, meta = {}) {
    const id = this.assertViewId(viewId);
    if (!this.viewExists(id)) throw new Error(`视图不存在：${id}`);
    const targetId = String(meta.layerId || meta.id || meta.key || '');
    const targetKey = String(meta.key || '');
    const targetUrl = String(meta.url || '');
    const scene = this.readScene(id);
    const layer = scene.layers.find(
      (entry) =>
        (targetId && entry.id === targetId) ||
        (targetKey && entry.key === targetKey) ||
        (targetUrl && entry.url === targetUrl)
    );
    if (!layer) return null;
    if (Array.isArray(meta.fields) && meta.fields.length) {
      layer.fields = meta.fields.map((name) => String(name));
    }
    if (Array.isArray(meta.fieldTypes) && meta.fieldTypes.length) {
      layer.fieldTypes = mergeFieldTypes(layer.fieldTypes, meta.fieldTypes);
    }
    if (Array.isArray(meta.sublayerFields) && meta.sublayerFields.length) {
      layer.sublayerFields = mergeSublayerFields(layer.sublayerFields, meta.sublayerFields);
    }
    if (meta.geometryType) layer.geometryType = String(meta.geometryType);
    if (meta.objectIdField) layer.objectIdField = String(meta.objectIdField);
    if (meta.displayField) layer.displayField = String(meta.displayField);
    if (meta.rendererType) layer.rendererType = String(meta.rendererType);
    if (meta.defaultRenderer && typeof meta.defaultRenderer === 'object') {
      layer.defaultRenderer = meta.defaultRenderer;
    }
    if (typeof meta.hasLabels === 'boolean') layer.hasLabels = meta.hasLabels;
    if (meta.definitionExpression !== undefined) {
      layer.definitionExpression = String(meta.definitionExpression || '');
    }
    if (meta.subtypeField) layer.subtypeField = String(meta.subtypeField);
    if (Array.isArray(meta.subtypes) && meta.subtypes.length) {
      layer.subtypes = meta.subtypes.slice(0, 40);
    }
    if (typeof meta.supportsAdvancedQueries === 'boolean') {
      layer.supportsAdvancedQueries = meta.supportsAdvancedQueries;
    }
    if (typeof meta.supportsStatistics === 'boolean') {
      layer.supportsStatistics = meta.supportsStatistics;
    }
    if (typeof meta.hasAttachments === 'boolean') {
      layer.hasAttachments = meta.hasAttachments;
    }
    if (typeof meta.canBeFeatureLayer === 'boolean') {
      layer.canBeFeatureLayer = meta.canBeFeatureLayer;
    }
    const fullExtent = normalizeExtentSpec(meta.fullExtent);
    if (fullExtent) layer.fullExtent = fullExtent;
    if (Number.isFinite(Number(meta.spatialReference)) && Number(meta.spatialReference)) {
      layer.spatialReference = Number(meta.spatialReference);
    }
    // Metadata hydration must not bump the view revision (no runtime reload loop).
    writeJsonFile(path.join(this.taskDir(id), 'scene.json'), scene);
    this.invalidateState();
    return layer;
  }

  updateLayer(viewId, layerRef, patch = {}) {
    const id = this.assertViewId(viewId);
    this.assertEditableView(id, '修改图层');
    const target = String(layerRef || '');
    const scene = this.readScene(id);
    const layer = scene.layers.find(
      (entry) => entry.id === target || entry.key === target || entry.url === target
    );
    if (!layer) throw new Error(`图层不存在：${target}`);
    if (patch.visible !== undefined) layer.visible = Boolean(patch.visible);
    if (patch.title !== undefined) layer.title = String(patch.title || layer.title);
    if (patch.style !== undefined) layer.style = patch.style;
    if (patch.sublayers !== undefined) layer.sublayers = patch.sublayers;
    this.writeScene(id, scene);
    return { view: this.touchView(id, {}), layer };
  }

  paintPath(id) {
    return path.join(this.taskDir(id), 'src', 'paint.js');
  }

  normalizeViewFilePath(id, relPath) {
    const root = this.taskDir(id);
    const raw = String(relPath || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim();
    if (!raw) throw new Error('文件路径不能为空');
    const normalized = path.posix.normalize(raw);
    if (
      normalized.startsWith('../') ||
      normalized === '..' ||
      path.isAbsolute(normalized) ||
      /^[a-z]:/i.test(normalized)
    ) {
      throw new Error('拒绝访问视图目录之外的文件');
    }
    if (!normalized.startsWith('src/') && !normalized.startsWith('assets/')) {
      throw new Error('只允许访问视图的 src/ 或 assets/ 目录');
    }
    const abs = path.resolve(root, ...normalized.split('/'));
    if (abs !== root && !abs.startsWith(`${root}${path.sep}`)) {
      throw new Error('拒绝访问视图目录之外的文件');
    }
    return { rel: normalized, abs };
  }

  viewFileExists(id, relPath) {
    try {
      const { abs } = this.normalizeViewFilePath(id, relPath);
      return fs.existsSync(abs) && fs.statSync(abs).isFile();
    } catch {
      return false;
    }
  }

  readViewFile(id, relPath, { encoding } = {}) {
    const { abs, rel } = this.normalizeViewFilePath(id, relPath);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error(`文件不存在：${rel}`);
    }
    const buffer = fs.readFileSync(abs);
    return {
      path: rel,
      absolute: abs,
      buffer,
      content: encoding === 'base64' ? buffer.toString('base64') : buffer.toString('utf8'),
      size: buffer.length,
    };
  }

  listViewFiles(id) {
    const root = this.taskDir(id);
    const out = [];
    const walk = (dir, prefix) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(abs, rel);
        else if (entry.isFile()) {
          const stat = fs.statSync(abs);
          out.push({ path: rel, size: stat.size, updatedAt: stat.mtime.toISOString() });
        }
      }
    };
    walk(path.join(root, 'src'), 'src');
    walk(path.join(root, 'assets'), 'assets');
    out.sort((a, b) => a.path.localeCompare(b.path));
    return out;
  }

  writeViewFile(id, relPath, content, { encoding = 'utf8' } = {}) {
    this.assertEditableView(id, '写入视图文件');
    const { abs, rel } = this.normalizeViewFilePath(id, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const buffer =
      encoding === 'base64'
        ? Buffer.from(String(content ?? ''), 'base64')
        : Buffer.from(String(content ?? ''), 'utf8');
    const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, buffer);
    fs.renameSync(tmp, abs);
    const view = this.touchView(id, {});
    return {
      view,
      path: rel,
      size: buffer.length,
      updatedAt: new Date().toISOString(),
    };
  }

  readPaint(id) {
    const file = this.paintPath(id);
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  }

  writePaint(id, code) {
    const view = this.writeViewFile(id, 'src/paint.js', code);
    return { view: view.view, path: `src/paint.js` };
  }

  runtimeStatusPath(id) {
    return path.join(this.taskDir(id), 'runtime-status.json');
  }

  readRuntimeStatus(id) {
    const raw = readJsonFile(this.runtimeStatusPath(id), { fallback: null });
    if (!raw || typeof raw !== 'object') return null;
    return {
      state: String(raw.state || 'idle'),
      revision: Number(raw.revision) || 0,
      message: String(raw.message || ''),
      errors: normalizeRuntimeErrors(raw.errors),
      logs: normalizeRuntimeLogs(raw.logs),
      scene: normalizeRuntimeScene(raw.scene),
      updatedAt: String(raw.updatedAt || ''),
    };
  }

  setRuntimeStatus(id, status = {}) {
    if (!this.viewExists(id)) throw new Error(`视图不存在：${id}`);
    const allowed = new Set(['idle', 'pending', 'applied', 'error', 'ready']);
    const next = {
      state: allowed.has(String(status.state || '')) ? String(status.state) : 'idle',
      revision: Number(status.revision) || 0,
      message: String(status.message || ''),
      errors: normalizeRuntimeErrors(status.errors),
      logs: normalizeRuntimeLogs(status.logs),
      scene: normalizeRuntimeScene(status.scene),
      updatedAt: nowIso(),
    };
    writeJsonFile(this.runtimeStatusPath(id), next, { backup: false });
    this.invalidateState();
    return next;
  }

  outputsDir(id) {
    const dir = path.join(this.taskDir(id), 'outputs');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  listOutputs(id) {
    const dir = this.outputsDir(id);
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const stat = fs.statSync(path.join(dir, entry.name));
        return { name: entry.name, size: stat.size, updatedAt: stat.mtime.toISOString() };
      })
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  writeOutput(id, filename, buffer) {
    const dir = this.outputsDir(id);
    const safeName = path.basename(String(filename || `output-${Date.now()}`));
    const abs = path.join(dir, safeName);
    fs.writeFileSync(abs, buffer);
    this.touchView(id, {});
    return { path: abs, name: safeName, size: fs.statSync(abs).size };
  }

  touchView(id, patch = {}) {
    const meta = this.readViewMeta(id);
    if (!meta) throw new Error(`视图不存在：${id}`);
    const next = {
      ...meta,
      ...patch,
      id: meta.id || id,
      revision: (meta.revision || 1) + 1,
      updatedAt: nowIso(),
    };
    delete next.layers;
    delete next.type;
    delete next.basemap;
    delete next.camera;
    delete next.extent;
    writeJsonFile(path.join(this.taskDir(id), 'view.json'), next);
    this.invalidateState();
    return this.getView(id);
  }

  addLayer(viewId, spec = {}) {
    const id = this.assertViewId(viewId);
    this.assertEditableView(id, '添加图层');
    if (!this.viewExists(id)) throw new Error(`视图不存在：${id}`);
    const layer = normalizeLayer(spec);
    const scene = this.readScene(id);
    const existing = scene.layers.find(
      (entry) => entry.url === layer.url && entry.kind === layer.kind
    );
    let created = true;
    if (existing) {
      created = false;
      existing.title = layer.title || existing.title;
      existing.visible = layer.visible;
      if (layer.fields?.length) existing.fields = layer.fields;
      if (layer.fieldTypes?.length) existing.fieldTypes = layer.fieldTypes;
      if (layer.displayField) existing.displayField = layer.displayField;
      if (layer.rendererType) existing.rendererType = layer.rendererType;
      if (layer.defaultRenderer) existing.defaultRenderer = layer.defaultRenderer;
      if (typeof layer.hasLabels === 'boolean') existing.hasLabels = layer.hasLabels;
      if (layer.definitionExpression) {
        existing.definitionExpression = layer.definitionExpression;
      }
      if (layer.subtypeField) existing.subtypeField = layer.subtypeField;
      if (layer.subtypes?.length) existing.subtypes = layer.subtypes;
      if (typeof layer.supportsAdvancedQueries === 'boolean') {
        existing.supportsAdvancedQueries = layer.supportsAdvancedQueries;
      }
      if (typeof layer.supportsStatistics === 'boolean') {
        existing.supportsStatistics = layer.supportsStatistics;
      }
      if (typeof layer.hasAttachments === 'boolean') {
        existing.hasAttachments = layer.hasAttachments;
      }
      if (typeof layer.canBeFeatureLayer === 'boolean') {
        existing.canBeFeatureLayer = layer.canBeFeatureLayer;
      }
      if (layer.sublayerFields?.length) existing.sublayerFields = layer.sublayerFields;
      if (layer.geometryType) existing.geometryType = layer.geometryType;
      if (layer.objectIdField) existing.objectIdField = layer.objectIdField;
      if (Number.isFinite(layer.spatialReference) && layer.spatialReference) {
        existing.spatialReference = layer.spatialReference;
      }
      if (Number.isFinite(layer.minScale) && layer.minScale > 0) existing.minScale = layer.minScale;
      if (Number.isFinite(layer.maxScale) && layer.maxScale > 0) existing.maxScale = layer.maxScale;
      if (layer.initialExtent) existing.initialExtent = layer.initialExtent;
      if (layer.fullExtent) existing.fullExtent = layer.fullExtent;
    } else {
      scene.layers.push(layer);
    }
    writeJsonFile(path.join(this.taskDir(id), 'scene.json'), scene);
    const view = this.touchView(id, {});
    return {
      view,
      layer: existing || layer,
      created,
    };
  }

  removeLayer(viewId, layerRef) {
    const id = this.assertViewId(viewId);
    this.assertEditableView(id, '移除图层');
    if (!this.viewExists(id)) throw new Error(`视图不存在：${id}`);
    const target = String(layerRef || '');
    const scene = this.readScene(id);
    const before = scene.layers.length;
    scene.layers = scene.layers.filter(
      (layer) => layer.id !== target && layer.key !== target && layer.url !== target
    );
    if (scene.layers.length === before) throw new Error(`图层不存在：${target}`);
    writeJsonFile(path.join(this.taskDir(id), 'scene.json'), scene);
    const view = this.touchView(id, {});
    return { view, removed: before - scene.layers.length };
  }

  state() {
    if (this.stateCache) return this.stateCache;
    const state = this.readState();
    const views = this.listViews();
    const activeViewId = state.activeViewId || views[0]?.id || '';
    this.stateCache = {
      ok: true,
      workspace: this.rootDir,
      activeViewId,
      views: views.map((view) => ({
        id: view.id,
        title: view.title,
        viewType: view.viewType,
        spatialReference: view.spatialReference,
        revision: view.revision,
        readonly: Boolean(view.readonly),
        portalItem: view.portalItem || null,
        layerCount: view.readonly
          ? this.readRuntimeStatus(view.id)?.scene?.layerCount || 0
          : this.readScene(view.id).layers.length,
        updatedAt: view.updatedAt,
      })),
      view: activeViewId ? this.getView(activeViewId) : null,
    };
    return this.stateCache;
  }
}
