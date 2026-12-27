import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { apply, name as pluginName, inject as pluginInject } from '../index.js';
import { API_PREFIX, PLUGIN_NAME } from '../shared.js';
import { ViewerWorkspace } from '../server/workspace.js';
import { WorkspaceScopes, sessionScopeKey } from '../server/workspace-scopes.js';
import { JobQueue } from '../server/jobs.js';
import { FocusNotifier } from '../server/focus.js';
import { createApiHandler } from '../server/api.js';
import { describeService, normalizeServiceRef } from '../server/arcgis.js';
import { buildImagePdf } from '../server/print.js';
import {
  DEFAULT_TIANDITU_KEY,
  PluginConfig,
  basemapDefinition,
  resolvedTiandituToken,
} from '../server/config.js';
import { savePortal, signInPortal } from '../server/portal-service.js';
import {
  resolveBasemapSpatialReference,
  resolveNewViewBasemap,
} from '../server/basemap-spatial-reference.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

// 与 DSH 工具输出校验一致的 lossless JSON 检查：拒绝 undefined、NaN/Infinity、-0、
// 非 plain 对象、稀疏数组、symbol 键和循环引用。
function isLosslessJson(value, seen = new Set()) {
  if (value === null) return true;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return true;
  if (type === 'number') return Number.isFinite(value) && !Object.is(value, -0);
  if (type !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) return false;
      if (Reflect.ownKeys(value).length !== value.length + 1) return false;
      for (let i = 0; i < value.length; i += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, i)) return false;
        if (!isLosslessJson(value[i], seen)) return false;
      }
      return true;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') return false;
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (!desc?.enumerable) return false;
      if (!isLosslessJson(value[key], seen)) return false;
    }
    return true;
  } finally {
    seen.delete(value);
  }
}

test('workspace: 默认视图、图层持久化和损坏回退', () => {
  const dir = tempDir('dsh-arcgis-ws-');
  try {
    const workspace = new ViewerWorkspace({ hostWorkspace: dir });
    workspace.init();
    const state = workspace.state();
    assert.equal(state.views.length, 1);
    assert.ok(state.activeViewId);
    const viewId = state.activeViewId;
    const added = workspace.addLayer(viewId, {
      url: 'https://example.com/arcgis/rest/services/Test/MapServer',
      title: 'Test Layer',
      kind: 'dynamic',
      fields: ['OBJECTID', 'NAME'],
    });
    assert.equal(added.created, true);
    assert.equal(workspace.state().view.layers.length, 1);
    assert.deepEqual(workspace.state().view.layers[0].fields, ['OBJECTID', 'NAME']);
    assert.equal(workspace.readRuntimeStatus(viewId), null);
    const initialRevision = workspace.getView(viewId).revision;
    workspace.setViewState(viewId, {
      spatialReference: 3857,
      extent: { xmin: 1, ymin: 2, xmax: 3, ymax: 4 },
      camera: null,
    });
    assert.equal(workspace.getView(viewId).revision, initialRevision);
    assert.equal(workspace.getView(viewId).extent.xmin, 1);
    const hydratedRevision = workspace.getView(viewId).revision;
    const hydrated = workspace.updateLayerMetadata(viewId, {
      layerId: added.layer.id,
      fields: ['OBJECTID', 'NAME', 'CODE'],
      geometryType: 'esriGeometryPoint',
    });
    assert.deepEqual(hydrated.fields, ['OBJECTID', 'NAME', 'CODE']);
    assert.equal(workspace.getView(viewId).revision, hydratedRevision);
    workspace.setRuntimeStatus(viewId, {
      state: 'error',
      revision: 3,
      message: 'PAINT_DEBUG',
      errors: [
        { title: 'Test Layer', stage: 'layer', message: 'load failed', stack: 'Error: load failed' },
      ],
    });
    const runtimeStatus = workspace.readRuntimeStatus(viewId);
    assert.equal(runtimeStatus.state, 'error');
    assert.equal(runtimeStatus.message, 'PAINT_DEBUG');
    assert.equal(runtimeStatus.errors[0].message, 'load failed');
    assert.equal(runtimeStatus.errors[0].title, 'Test Layer');
    assert.deepEqual(runtimeStatus.logs, []);
    workspace.setRuntimeStatus(viewId, {
      state: 'applied',
      revision: 4,
      logs: ['debug log one', 'debug log two'],
    });
    assert.deepEqual(workspace.readRuntimeStatus(viewId).logs, ['debug log one', 'debug log two']);

    const sceneFile = path.join(dir, '.dsh-arcgis-services-viewer', 'views', viewId, 'scene.json');
    fs.writeFileSync(sceneFile, '{ broken', 'utf8');
    const recovered = workspace.readScene(viewId);
    assert.equal(Array.isArray(recovered.layers), true);
    // scene.json 损坏时从 .bak 恢复最近一次有效场景（包含已添加图层）。
    assert.equal(recovered.layers.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('arcgis: 服务 URL 规范化和 Voxel SceneServer 回退', async () => {
  assert.deepEqual(normalizeServiceRef('https://host/arcgis/rest/services/A/MapServer/2'), {
    url: 'https://host/arcgis/rest/services/A/MapServer',
    layerId: 2,
  });
  const mock = await startServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    if (url.pathname === '/SceneServer') {
      res.end(JSON.stringify({ name: 'VoxelTest', layerType: 'Voxel', serviceVersion: '3.0' }));
      return;
    }
    if (url.pathname === '/SceneServer/layers') {
      res.end(
        JSON.stringify({
          layers: [
            {
              layerType: 'Voxel',
              name: 'VoxelTest',
              spatialReference: { wkid: 3310, latestWkid: 3310 },
              variables: [{ id: 0, name: 'temperature', description: 'Temperature' }],
              volumes: [{ id: 0 }],
            },
          ],
        })
      );
      return;
    }
    if (url.pathname === '/SceneServer/layers/0') {
      res.end(JSON.stringify({ error: { code: 500, message: 'root.json missing' } }));
      return;
    }
    if (url.pathname === '/SceneServer/layers/0/layer') {
      res.end(
        JSON.stringify({
          id: 0,
          layerType: 'Voxel',
          name: 'VoxelTest',
          spatialReference: { wkid: 3310, latestWkid: 3310 },
          variables: [{ id: 0, name: 'temperature', description: 'Temperature' }],
          volumes: [{ id: 0 }],
        })
      );
      return;
    }
    if (url.pathname === '/MapServer') {
      res.end(
        JSON.stringify({
          name: 'World',
          spatialReference: { wkid: 3857 },
          layers: [{ id: 0, name: 'Cities', type: 'Feature Layer', geometryType: 'esriGeometryPoint' }],
        })
      );
      return;
    }
    if (url.pathname === '/MapServer/0') {
      res.end(
        JSON.stringify({
          id: 0,
          name: 'Cities',
          type: 'Feature Layer',
          geometryType: 'esriGeometryPoint',
          objectIdField: 'OBJECTID',
          fields: [{ name: 'OBJECTID', type: 'esriFieldTypeOID' }],
          spatialReference: { wkid: 3857 },
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  try {
    const voxel = await describeService(
      { url: mock.base, token: '' },
      'VoxelTest',
      { serviceUrl: `${mock.base}/SceneServer` }
    );
    assert.equal(voxel.endpoint, 'SceneServer');
    assert.equal(voxel.spatialReference, 3310);
    assert.equal(voxel.layers[0].id, 0);
    assert.equal(voxel.layers[0].layerType, 'Voxel');
    assert.equal(voxel.layers[0].variables[0].name, 'temperature');

    const map = await describeService(
      { url: mock.base, token: '' },
      'World',
      { serviceUrl: `${mock.base}/MapServer` }
    );
    assert.equal(map.endpoint, 'MapServer');
    assert.equal(map.layers[0].name, 'Cities');
    assert.equal(map.layers[0].canBeFeatureLayer, true);
  } finally {
    await new Promise((resolve) => mock.server.close(resolve));
  }
});

test('host plugin: 注册工具并把图层写入工作空间', async () => {
  const dir = tempDir('dsh-arcgis-host-');
  const mock = await startServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    if (url.pathname === '/MapServer') {
      res.end(
        JSON.stringify({
          name: 'World',
          spatialReference: { wkid: 3857 },
          initialExtent: {
            xmin: -117.22,
            ymin: 34.04,
            xmax: -117.16,
            ymax: 34.08,
            spatialReference: { wkid: 4326 },
          },
          layers: [{ id: 0, name: 'Cities', minScale: 150000 }],
        })
      );
      return;
    }
    if (url.pathname === '/MapServer/0') {
      res.end(
        JSON.stringify({
          id: 0,
          name: 'Cities',
          type: 'Feature Layer',
          objectIdField: 'OBJECTID',
          minScale: 150000,
          maxScale: 0,
          fields: [
            { name: 'OBJECTID', type: 'esriFieldTypeOID' },
            { name: 'NAME', type: 'esriFieldTypeString', alias: '名称' },
          ],
        })
      );
      return;
    }
    if (url.pathname === '/MapServer/0/query') {
      if (url.searchParams.get('returnCountOnly') === 'true') {
        res.end(JSON.stringify({ count: 3 }));
        return;
      }
      if (url.searchParams.get('returnDistinctValues') === 'true') {
        res.end(
          JSON.stringify({
            features: [{ attributes: { NAME: 'Alpha' } }, { attributes: { NAME: 'Beta' } }],
          })
        );
        return;
      }
      res.end(
        JSON.stringify({
          features: [
            { attributes: { OBJECTID: 1, NAME: 'Alpha' } },
            { attributes: { OBJECTID: 2, NAME: 'Beta' } },
            { attributes: { OBJECTID: 3, NAME: 'Alpha' } },
          ],
        })
      );
      return;
    }
    if (url.pathname === '/SceneServer') {
      res.end(
        JSON.stringify({
          name: 'SceneWorld',
          serviceVersion: '1.9',
          spatialReference: { wkid: 3857 },
          layers: [
            {
              id: 0,
              name: 'Buildings',
              layerType: '3DObject',
              spatialReference: { wkid: 3857 },
            },
          ],
        })
      );
      return;
    }
    if (url.pathname === '/SceneServer/layers/0') {
      res.end(
        JSON.stringify({
          id: 0,
          name: 'Buildings',
          layerType: '3DObject',
          spatialReference: { wkid: 3857 },
          fields: [],
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const oldEnv = process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
  process.env.DSH_ARCGIS_VIEWER_WORKSPACE = dir;
  try {
    const tools = [];
    const routes = [];
    const disposers = [];
    const promptSections = [];
    const ctx = {
      effect(fn) {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
      },
      tools: {
        register(definition) {
          tools.push(definition);
        },
      },
      inject(deps, fn) {
        if (deps.includes('webServer')) {
          fn({
            webServer: {
              register(route) {
                routes.push(route);
                return () => {};
              },
            },
            effect(fn2) {
              const dispose = fn2();
              if (typeof dispose === 'function') disposers.push(dispose);
            },
          });
        }
        if (deps.includes('systemPrompt')) {
          fn({
            systemPrompt: {
              section(section) {
                promptSections.push(section);
                return () => {};
              },
            },
            effect(fn2) {
              const dispose = fn2();
              if (typeof dispose === 'function') disposers.push(dispose);
            },
          });
        }
      },
    };
    apply(ctx);
    assert.equal(pluginName, PLUGIN_NAME);
    assert.deepEqual(pluginInject, ['tools']);
    assert.equal(promptSections.length, 1);
    assert.equal(promptSections[0].name, 'dsh-arcgis-services-viewer:guide');
    assert.match(promptSections[0].text, /arcgis_find_class/);
    assert.match(promptSections[0].text, /ctx\.style/);
    assert.match(promptSections[0].text, /ctx\.styleCategorical/);
    assert.match(promptSections[0].text, /ctx\.styleChoropleth/);
    assert.match(promptSections[0].text, /ctx\.labelBy/);
    assert.match(promptSections[0].text, /默认只做地图图层本身的表达/);
    assert.match(promptSections[0].text, /默认不输出标题卡/);
    assert.doesNotMatch(promptSections[0].text, /ctx\.addTitleCard/);
    assert.doesNotMatch(promptSections[0].text, /ctx\.addLegend/);
    assert.match(promptSections[0].text, /labelingInfo/);
    assert.match(promptSections[0].text, /不要.*shell/);
    assert.match(promptSections[0].text, /visualVariables/);
    assert.match(promptSections[0].text, /\$feature\.FIELD/);
    assert.match(promptSections[0].text, /多视图/);
    assert.match(promptSections[0].text, /SceneLayer/);
    assert.match(promptSections[0].text, /场景快照/);
    assert.match(promptSections[0].text, /spatialReference/);
    assert.match(promptSections[0].text, /arcgis_print_view/);
    assert.match(promptSections[0].text, /超出可见比例尺/);
    assert.match(promptSections[0].text, /Draft-first 两阶段/);
    assert.match(promptSections[0].text, /任务意图识别/);
    assert.match(promptSections[0].text, /只加载数据/);
    assert.match(promptSections[0].text, /不要自动写 paint\.js/);
    assert.match(promptSections[0].text, /加载完成后汇报并停下/);
    assert.match(promptSections[0].text, /首版阶段禁止为了自检调用/);
    assert.match(promptSections[0].text, /写完完整设计/);
    assert.match(promptSections[0].text, /调整阶段/);
    assert.match(promptSections[0].text, /最多调用 1 次/);
    assert.match(promptSections[0].text, /总计不超过 2 次/);
    assert.match(promptSections[0].text, /cua_run_code/);
    assert.match(promptSections[0].text, /像素级校准/);
    assert.match(promptSections[0].text, /不包含 \\?`paint\.js\\?` 添加的 DOM 叠加层/);
    assert.match(promptSections[0].text, /只能用 \\?`arcgis_write_paint\\?`/);
    const writePaintDef = tools.find((tool) => tool.name === 'arcgis_write_paint');
    assert.match(writePaintDef.description, /Write the complete design in a single call/);
    assert.match(writePaintDef.description, /styleCategorical/);
    assert.doesNotMatch(writePaintDef.description, /Only change one aspect per call/);
    assert.match(writePaintDef.description, /never auto-style after a load-only request/);
    const addServiceDef = tools.find((tool) => tool.name === 'arcgis_add_service_to_map');
    assert.match(addServiceDef.description, /This tool only loads layers and does not style them/);
    const printViewDef = tools.find((tool) => tool.name === 'arcgis_print_view');
    assert.match(printViewDef.description, /Never call it to self-review the first draft/);
    // 没有 runtime 状态时 get_view_info 不能返回 null 的可选对象字段，且输出必须是 lossless JSON。
    const earlyViewInfoTool = tools.find((tool) => tool.name === 'arcgis_get_view_info');
    const earlyViewInfo = await earlyViewInfoTool.execute({}, { agent: { id: 'session-early' } });
    assert.equal(earlyViewInfo.ok, true);
    assert.equal('portalItem' in earlyViewInfo, false);
    assert.equal('runtimeStatus' in earlyViewInfo, false);
    assert.equal('runtimeScene' in earlyViewInfo, false);
    assert.equal('viewMeta' in earlyViewInfo, false);
    assert.equal('scene' in earlyViewInfo, false);
    assert.equal(isLosslessJson(earlyViewInfo), true);
    const names = tools.map((tool) => tool.name);
    assert.ok(names.includes('arcgis_ping'));
    assert.ok(names.includes('arcgis_describe_service'));
    assert.ok(names.includes('arcgis_add_layer'));
    assert.ok(names.includes('arcgis_remove_layer'));
    assert.ok(names.includes('arcgis_write_view_file'));
    assert.ok(names.includes('arcgis_list_view_files'));
    assert.ok(names.includes('arcgis_get_view_info'));
    assert.ok(names.includes('arcgis_query_layer'));
    assert.ok(names.includes('arcgis_find_class'));
    assert.ok(names.includes('arcgis_list_views'));
    assert.equal(routes.length, 1);
    assert.equal(routes[0].path, API_PREFIX);

    const findClass = tools.find((tool) => tool.name === 'arcgis_find_class');
    const simpleRenderer = await findClass.execute({ name: 'SimpleRenderer' });
    assert.equal(simpleRenderer.ok, true);
    assert.equal(simpleRenderer.path, '@arcgis/core/renderers/SimpleRenderer.js');
    assert.match(simpleRenderer.message, /import SimpleRenderer from '@arcgis\/core\/renderers\/SimpleRenderer\.js'/);
    const geometryEngine = await findClass.execute({ name: 'geometryEngine' });
    assert.equal(geometryEngine.ok, true);
    assert.equal(geometryEngine.path, '@arcgis/core/geometry/geometryEngine.js');
    assert.match(geometryEngine.message, /import \* as geometryEngine from/);
    const fuzzyClass = await findClass.execute({ name: 'SimpleFill' });
    assert.equal(fuzzyClass.ok, true);
    assert.ok(fuzzyClass.matches.some((item) => item.includes('SimpleFillSymbol')));
    const missingClass = await findClass.execute({ name: 'NoSuchArcgisClassXYZ' });
    assert.equal(missingClass.ok, false);

    const listViewsTool = tools.find((tool) => tool.name === 'arcgis_list_views');
    const viewsList = await listViewsTool.execute({});
    assert.equal(viewsList.views.length, 1);
    assert.equal(viewsList.views[0].active, true);
    assert.equal(viewsList.views[0].id, viewsList.activeViewId);
    assert.match(viewsList.message, /当前会话共 1 个视图/);

    const ping = tools.find((tool) => tool.name === 'arcgis_ping');
    const pingResult = await ping.execute({});
    assert.equal(pingResult.ok, true);
    assert.equal(pingResult.viewCount, 1);
    assert.equal(pingResult.offlineSdk, true);
    assert.equal(pingResult.sdk.runtime, 'vite');
    assert.equal(pingResult.sdk.version, '5.2.9');

    const describe = tools.find((tool) => tool.name === 'arcgis_describe_service');
    const info = await describe.execute({ service: `${mock.base}/MapServer` });
    assert.equal(info.endpoint, 'MapServer');
    assert.equal(info.layers[0].name, 'Cities');
    assert.equal(info.layers[0].minScale, 150000);
    assert.equal(info.layers[0].effectiveMinScale, 150000);
    assert.equal(info.layers[0].effectiveMaxScale, 0);
    assert.match(info.message, /超出 1:150000 不显示/);
    assert.equal(info.initialExtent.xmin, -117.22);
    assert.equal(info.initialExtent.spatialReference, 4326);
    assert.equal(isLosslessJson(info), true);

    const add = tools.find((tool) => tool.name === 'arcgis_add_layer');
    const added = await add.execute({ service: `${mock.base}/MapServer`, title: 'World Layer' });
    assert.equal(added.ok, true);
    assert.match(added.message, /只要求加载服务/);
    assert.equal(added.layer.kind, 'dynamic');
    assert.equal(added.view.layers.length, 1);
    assert.deepEqual(added.layer.fields, ['OBJECTID', 'NAME']);
    assert.equal(added.layer.objectIdField, 'OBJECTID');
    assert.equal(added.layer.minScale, 150000);
    assert.equal(added.layer.initialExtent.xmin, -117.22);
    assert.equal(added.view.layers[0].initialExtent.spatialReference, 4326);
    assert.equal(isLosslessJson(added), true);

    const list = tools.find((tool) => tool.name === 'arcgis_list_layers');
    const listed = await list.execute({});
    assert.equal(listed.layers.length, 1);
    assert.equal(listed.layers[0].title, 'World Layer');
    assert.ok(listed.workspace);
    assert.ok(listed.viewDir);
    assert.match(listed.message, /字段：OBJECTID, NAME/);

    const viewInfoTool = tools.find((tool) => tool.name === 'arcgis_get_view_info');
    const viewInfo = await viewInfoTool.execute({});
    assert.equal(viewInfo.ok, true);
    assert.equal(viewInfo.viewId, added.viewId);
    assert.ok(fs.existsSync(viewInfo.paths.viewJson));
    assert.ok(fs.existsSync(viewInfo.paths.sceneJson));
    assert.ok(viewInfo.paintCode.includes('export function paint(ctx)'));
    assert.match(viewInfo.paintCode, /arcgis_find_class/);
    assert.match(viewInfo.paintCode, /ctx\.style/);
    assert.deepEqual(viewInfo.layers[0].fields, ['OBJECTID', 'NAME']);
    assert.match(viewInfo.message, /视图目录：/);
    assert.match(viewInfo.message, /字段：OBJECTID, NAME/);
    assert.match(viewInfo.message, /arcgis_query_layer/);
    assert.equal('viewMeta' in viewInfo, false);
    assert.equal('scene' in viewInfo, false);
    assert.equal(isLosslessJson(viewInfo), true);

    const queryLayerTool = tools.find((tool) => tool.name === 'arcgis_query_layer');
    const sampled = await queryLayerTool.execute({ sublayer: '0' });
    assert.equal(sampled.ok, true);
    assert.equal(sampled.count, 3);
    assert.equal(sampled.features.length, 3);
    assert.deepEqual(sampled.uniqueValues.NAME, ['Alpha', 'Beta']);
    assert.match(sampled.message, /唯一值：NAME = Alpha、Beta/);
    assert.match(sampled.message, /ctx\.findSublayer\("0"\)/);
    await assert.rejects(() => queryLayerTool.execute({}), /子图层|sublayer/);

    // Tool calls in different DSH sessions use isolated workspaces.
    const execA = { agent: { id: 'session-a' } };
    const execB = { agent: { id: 'session-b' } };
    const addedA = await add.execute({ service: `${mock.base}/MapServer`, title: 'Session A' }, execA);
    assert.equal(addedA.ok, true);
    const listedA = await list.execute({}, execA);
    const listedB = await list.execute({}, execB);
    assert.equal(listedA.layers.length, 1);
    assert.equal(listedA.layers[0].title, 'Session A');
    assert.equal(listedB.layers.length, 0);
    assert.notEqual(listedA.viewId, listedB.viewId);

    // View-interacting tool calls wake the corresponding session's panel.
    const api = await startServer(routes[0].handler);
    try {
      // Drain earlier tool notifications, then verify a new tool call wakes only its session.
      for (const sid of ['session-a', 'session-b']) {
        await fetch(`${api.base}${API_PREFIX}/focus/pending`, {
          headers: { 'x-dsh-arcgis-session': sid },
        });
      }
      await add.execute({ service: `${mock.base}/MapServer`, title: 'Focus A' }, execA);
      const focusA = await fetch(`${api.base}${API_PREFIX}/focus/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      const focusB = await fetch(`${api.base}${API_PREFIX}/focus/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-b' },
      }).then((res) => res.json());
      assert.equal(focusA.pending, true);
      assert.equal(focusB.pending, false);

      const removeTool = tools.find((tool) => tool.name === 'arcgis_remove_layer');
      const removed = await removeTool.execute({ layer: 'Focus A' }, execA);
      assert.equal(removed.ok, true);
      assert.equal(removed.layers.some((layer) => layer.title === 'Focus A'), false);
      await assert.rejects(
        () => removeTool.execute({ layer: '不存在的图层' }, execA),
        /没有图层|找不到图层/
      );

      const writeFile = tools.find((tool) => tool.name === 'arcgis_write_view_file');
      const written = await writeFile.execute(
        { path: 'src/helpers.js', content: 'export const markerColor = [0, 255, 0];\n' },
        execA
      );
      assert.equal(written.ok, true);
      assert.equal(written.path, 'src/helpers.js');
      const listFiles = tools.find((tool) => tool.name === 'arcgis_list_view_files');
      const listedFiles = await listFiles.execute({}, execA);
      assert.ok(listedFiles.files.some((file) => file.path === 'src/helpers.js'));

      const searchTool = tools.find((tool) => tool.name === 'arcgis_search_portal');
      const searchNeedsLogin = await searchTool.execute({ query: 'sanguo1' }, execA);
      assert.equal(searchNeedsLogin.needsLogin, true);
      assert.equal(searchNeedsLogin.settingsSection, 'dsh-arcgis-services-viewer');
      assert.equal(searchNeedsLogin.portal.configured, false);
      assert.match(searchNeedsLogin.message, /尚未配置 Portal|需要登录 Portal/);
      const describeTool = tools.find((tool) => tool.name === 'arcgis_describe_service');
      const describeNeedsLogin = await describeTool.execute({ service: 'sanguo1' }, execA);
      assert.equal(describeNeedsLogin.needsLogin, true);
      const loginFocus = await fetch(`${api.base}${API_PREFIX}/focus/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      assert.equal(loginFocus.action, 'settings');
      await assert.rejects(
        () => writeFile.execute({ path: '../escape.js', content: 'x' }, execA),
        /允许|拒绝/
      );

      // Adding a SceneServer to a 2D map view auto-creates and activates a 3D scene view.
      const sceneAdded = await add.execute(
        { service: `${mock.base}/SceneServer`, title: 'Scene Buildings' },
        execA
      );
      assert.equal(sceneAdded.ok, true);
      assert.equal(sceneAdded.createdView, true);
      assert.equal(sceneAdded.viewType, 'global-scene');
      assert.equal(sceneAdded.view.viewType, 'global-scene');
      assert.equal(sceneAdded.view.layers.length, 1);
      const listedScene = await list.execute({}, execA);
      assert.equal(listedScene.viewId, sceneAdded.viewId);
      assert.ok(listedScene.viewTitle);
      assert.equal(listedScene.layers.length, 1);

      // Runtime errors are persisted per view/session and visible to Agent tools.
      const statusRes = await fetch(
        `${api.base}${API_PREFIX}/views/${encodeURIComponent(listedScene.viewId)}/runtime-status`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dsh-arcgis-session': 'session-a' },
          body: JSON.stringify({
            state: 'error',
            revision: 9,
            message: 'PAINT_DEBUG boom',
            errors: [{ title: 'Scene', stage: 'layer', message: 'PAINT_DEBUG boom' }],
          }),
        }
      ).then((res) => res.json());
      assert.equal(statusRes.ok, true);
      assert.equal(statusRes.runtimeStatus.message, 'PAINT_DEBUG boom');
      assert.equal(statusRes.runtimeStatus.errors[0].stage, 'layer');
      const infoWithError = await viewInfoTool.execute({}, execA);
      assert.equal(infoWithError.runtimeStatus.state, 'error');
      assert.equal(infoWithError.runtimeStatus.errors.length, 1);
      assert.match(infoWithError.message, /PAINT_DEBUG boom/);
      const statusB = await fetch(
        `${api.base}${API_PREFIX}/views/${encodeURIComponent(listedScene.viewId)}/runtime-status`,
        { headers: { 'x-dsh-arcgis-session': 'session-b' } }
      ).then((res) => res.json());
      assert.equal(statusB.ok, false);

      // write_paint waits for the workbench runtime status and returns paint errors to the Agent.
      const writePaintTool = tools.find((tool) => tool.name === 'arcgis_write_paint');
      const paintPromise = writePaintTool.execute(
        { code: "export function paint(ctx) { throw new Error('PAINT_DEBUG boom'); }" },
        execA
      );
      let pendingStatus = null;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        pendingStatus = await fetch(
          `${api.base}${API_PREFIX}/views/${encodeURIComponent(listedScene.viewId)}/runtime-status`,
          { headers: { 'x-dsh-arcgis-session': 'session-a' } }
        ).then((res) => res.json());
        if (pendingStatus.runtimeStatus?.state === 'pending') break;
      }
      assert.equal(pendingStatus.runtimeStatus.state, 'pending');
      const paintRevision = pendingStatus.runtimeStatus.revision;
      await fetch(
        `${api.base}${API_PREFIX}/views/${encodeURIComponent(listedScene.viewId)}/runtime-status`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dsh-arcgis-session': 'session-a' },
          body: JSON.stringify({
            state: 'error',
            revision: paintRevision,
            message: '样式代码执行失败：PAINT_DEBUG boom',
            logs: ['paint log line'],
          }),
        }
      );
      const paintResult = await paintPromise;
      assert.equal(paintResult.ok, true);
      assert.equal(paintResult.runtimeStatus.state, 'error');
      assert.deepEqual(paintResult.logs, ['paint log line']);
      assert.match(paintResult.runtimeError, /PAINT_DEBUG boom/);
      assert.match(paintResult.message, /PAINT_DEBUG boom/);
      assert.match(paintResult.message, /paint log line/);

      // Successful paint returns the live scene snapshot for style verification.
      const sceneSnapshot = {
        mode: 'map',
        view: {
          spatialReference: 3857,
          scale: 5000000,
          extent: { xmin: 1, ymin: 2, xmax: 3, ymax: 4 },
        },
        basemap: 'none',
        layerCount: 1,
        layers: [
          {
            id: 'layer-1',
            title: 'Scene Buildings',
            kind: 'dynamic',
            visible: true,
            opacity: 1,
            minScale: 150000,
            maxScale: 0,
            outOfScale: true,
            supportsDynamicLayers: true,
            rendererType: 'simple',
            rendererSummary: 'simple',
            sublayers: [
              {
                id: 0,
                sublayerId: 0,
                name: 'Cities',
                visible: true,
                minScale: 150000,
                maxScale: 0,
                outOfScale: true,
                rendererType: 'unique-value',
                rendererSummary: 'unique-value',
                labelingCount: 1,
                labelsVisible: true,
              },
            ],
          },
        ],
      };
      const paintOkPromise = writePaintTool.execute(
        { code: 'export function paint(ctx) { ctx.log("paint ok"); }' },
        execA
      );
      let pendingOk = null;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        pendingOk = await fetch(
          `${api.base}${API_PREFIX}/views/${encodeURIComponent(listedScene.viewId)}/runtime-status`,
          { headers: { 'x-dsh-arcgis-session': 'session-a' } }
        ).then((res) => res.json());
        if (pendingOk.runtimeStatus?.state === 'pending') break;
      }
      assert.equal(pendingOk.runtimeStatus.state, 'pending');
      await fetch(
        `${api.base}${API_PREFIX}/views/${encodeURIComponent(listedScene.viewId)}/runtime-status`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-dsh-arcgis-session': 'session-a' },
          body: JSON.stringify({
            state: 'applied',
            revision: pendingOk.runtimeStatus.revision,
            logs: ['paint ok'],
            scene: sceneSnapshot,
          }),
        }
      );
      const paintOk = await paintOkPromise;
      assert.equal(paintOk.runtimeApplied, true);
      assert.equal(paintOk.runtimeScene.layers[0].sublayers[0].rendererType, 'unique-value');
      assert.equal('view' in paintOk, false);
      assert.equal('scene' in paintOk.runtimeStatus, false);
      assert.match(paintOk.message, /当前场景快照/);
      assert.match(paintOk.message, /renderer=unique-value/);
      assert.match(paintOk.message, /1 组标注/);
      assert.match(paintOk.message, /不要向用户声称图层已显示/);
      assert.match(paintOk.message, /超出可见比例尺：当前 1:5000000，需放大到 1:150000 以内/);
      const infoWithScene = await viewInfoTool.execute({}, execA);
      assert.equal(infoWithScene.runtimeScene.layers[0].sublayers[0].rendererType, 'unique-value');
      assert.equal('scene' in infoWithScene.runtimeStatus, false);
      assert.match(infoWithScene.message, /当前场景快照（运行时实时状态）/);
      assert.match(infoWithScene.message, /renderer=unique-value/);
      assert.match(infoWithScene.message, /超出可见比例尺/);
      const listedWithScene = await list.execute({}, execA);
      assert.match(listedWithScene.message, /可见性警告/);
    } finally {
      await new Promise((resolve) => api.server.close(resolve));
    }
  } finally {
    if (oldEnv === undefined) delete process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
    else process.env.DSH_ARCGIS_VIEWER_WORKSPACE = oldEnv;
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('portal item: 只读打开 Portal Web Map / Web Scene', async () => {
  const webmapId = 'a'.repeat(32);
  const websceneId = 'b'.repeat(32);
  const mock = await startServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    if (url.pathname.endsWith('/sharing/rest/search')) {
      res.end(
        JSON.stringify({
          results: [
            { id: webmapId, title: 'Demo WebMap', type: 'Web Map', owner: 'public' },
            { id: websceneId, title: 'Demo WebScene', type: 'Web Scene', owner: 'public' },
          ],
        })
      );
      return;
    }
    if (url.pathname.endsWith(`/sharing/rest/content/items/${webmapId}`)) {
      res.end(
        JSON.stringify({
          id: webmapId,
          title: 'Demo WebMap',
          type: 'Web Map',
          owner: 'public',
          modified: 1,
        })
      );
      return;
    }
    if (url.pathname.endsWith(`/sharing/rest/content/items/${webmapId}/data`)) {
      res.end(
        JSON.stringify({
          operationalLayers: [],
          baseMap: { baseMapLayers: [] },
          spatialReference: { wkid: 3857 },
        })
      );
      return;
    }
    if (url.pathname.endsWith(`/sharing/rest/content/items/${websceneId}`)) {
      res.end(
        JSON.stringify({
          id: websceneId,
          title: 'Demo WebScene',
          type: 'Web Scene',
          owner: 'public',
          modified: 2,
        })
      );
      return;
    }
    if (url.pathname.endsWith(`/sharing/rest/content/items/${websceneId}/data`)) {
      res.end(
        JSON.stringify({
          viewingMode: 'local',
          spatialReference: { wkid: 4490 },
          operationalLayers: [],
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const dir = tempDir('dsh-arcgis-portal-item-');
  const oldEnv = process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
  process.env.DSH_ARCGIS_VIEWER_WORKSPACE = dir;
  try {
    const baseDir = path.join(dir, '.dsh-arcgis-services-viewer');
    fs.mkdirSync(baseDir, { recursive: true });
    const seedConfig = new PluginConfig({ rootDir: baseDir });
    seedConfig.upsertPortal({
      url: `${mock.base}/portal`,
      name: 'Mock Portal',
      username: 'public',
      makeActive: true,
    });
    const tools = [];
    const ctx = {
      effect(fn) {
        fn();
      },
      tools: {
        register(definition) {
          tools.push(definition);
        },
      },
      inject() {},
    };
    apply(ctx);
    const openTool = tools.find((tool) => tool.name === 'arcgis_open_portal_item');
    assert.ok(openTool);
    const exec = { agent: { id: 'session-portal-item' } };

    const opened = await openTool.execute({ item: 'Demo WebMap' }, exec);
    assert.equal(opened.ok, true);
    assert.equal(opened.mode, 'readonly');
    assert.equal(opened.reused, false);
    assert.equal(opened.view.readonly, true);
    assert.equal(opened.viewType, 'map');
    assert.equal(opened.portalItem.itemId, webmapId);
    assert.equal(opened.item.layerCount, 0);
    assert.ok(fs.existsSync(path.join(opened.viewDir, 'portal-item.json')));
    const snapshot = JSON.parse(
      fs.readFileSync(path.join(opened.viewDir, 'portal-item.json'), 'utf8')
    );
    assert.equal(snapshot.itemId, webmapId);
    assert.equal(snapshot.data.spatialReference.wkid, 3857);

    const reused = await openTool.execute({ item: webmapId }, exec);
    assert.equal(reused.ok, true);
    assert.equal(reused.reused, true);
    assert.equal(reused.viewId, opened.viewId);
    await assert.rejects(() => openTool.execute({ item: 'Demo' }, exec), /匹配到多个条目/);

    const scene = await openTool.execute({ item: websceneId }, exec);
    assert.equal(scene.ok, true);
    assert.equal(scene.mode, 'readonly');
    assert.equal(scene.viewType, 'local-scene');
    assert.equal(scene.spatialReference, 4490);

    const writePaint = tools.find((tool) => tool.name === 'arcgis_write_paint');
    await assert.rejects(
      () => writePaint.execute({ code: 'export function paint(ctx) {}' }, exec),
      /只读/
    );
    const writeFile = tools.find((tool) => tool.name === 'arcgis_write_view_file');
    await assert.rejects(
      () => writeFile.execute({ path: 'src/helper.js', content: 'export const x = 1;' }, exec),
      /只读/
    );
    const addLayer = tools.find((tool) => tool.name === 'arcgis_add_layer');
    await assert.rejects(
      () => addLayer.execute({ service: `${mock.base}/MapServer` }, exec),
      /只读/
    );
    const setBasemap = tools.find((tool) => tool.name === 'arcgis_set_basemap');
    await assert.rejects(() => setBasemap.execute({ basemap: 'tianditu-img-w' }, exec), /只读/);
    const describe = tools.find((tool) => tool.name === 'arcgis_describe_service');
    await assert.rejects(
      () => describe.execute({ service: webmapId }, exec),
      /arcgis_open_portal_item/
    );

    const listLayers = tools.find((tool) => tool.name === 'arcgis_list_layers');
    const listed = await listLayers.execute({}, exec);
    assert.match(listed.message, /只读 Portal Web Scene/);
    const getInfo = tools.find((tool) => tool.name === 'arcgis_get_view_info');
    const info = await getInfo.execute({}, exec);
    assert.equal(info.readonly, true);
    assert.match(info.message, /只读/);
    const listViews = tools.find((tool) => tool.name === 'arcgis_list_views');
    const views = await listViews.execute({}, exec);
    assert.equal(views.views.filter((view) => view.readonly).length, 2);
    assert.ok(views.views.some((view) => view.readonly && view.portalItem?.itemId === webmapId));
  } finally {
    if (oldEnv === undefined) delete process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
    else process.env.DSH_ARCGIS_VIEWER_WORKSPACE = oldEnv;
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api: health / state / 添加图层 / Vite 运行时模板', async () => {
  const dir = tempDir('dsh-arcgis-api-');
  const workspace = new ViewerWorkspace({ hostWorkspace: dir });
  workspace.init();
  const fakeViteRuntime = {
    viewUrl: async (viewDir) => `http://127.0.0.1:5199/${path.basename(viewDir)}/`,
  };
  const handler = createApiHandler({ workspace, viteRuntime: fakeViteRuntime });
  const mock = await startServer(handler);
  try {
    const packageVersion = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')
    ).version;
    const health = await fetch(`${mock.base}${API_PREFIX}/health`).then((res) => res.json());
    assert.equal(health.ok, true);
    assert.equal(health.plugin, PLUGIN_NAME);
    assert.equal(health.version, packageVersion);
    const configResponse = await fetch(`${mock.base}${API_PREFIX}/config`).then((res) => res.json());
    assert.equal(configResponse.ok, true);
    assert.equal(configResponse.version, packageVersion);

    const state = await fetch(`${mock.base}${API_PREFIX}/state`).then((res) => res.json());
    assert.equal(state.ok, true);
    const viewId = state.activeViewId;
    assert.ok(viewId);
    assert.match(state.runtimeUrl, /^http:\/\/127\.0\.0\.1:5199\//);

    const added = await fetch(`${mock.base}${API_PREFIX}/views/${viewId}/layers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: 'https://example.com/arcgis/rest/services/Demo/MapServer',
        title: 'Demo',
        kind: 'dynamic',
      }),
    }).then((res) => res.json());
    assert.equal(added.ok, true);
    assert.equal(added.view.layers.length, 1);

    // Runtime metadata hydration updates fields without bumping the view revision.
    const beforeMetaRevision = added.view.revision;
    const meta = await fetch(`${mock.base}${API_PREFIX}/views/${viewId}/layer-meta`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        layerId: added.layer.id,
        fields: ['OBJECTID', 'NAME'],
        geometryType: 'esriGeometryPoint',
      }),
    }).then((res) => res.json());
    assert.equal(meta.ok, true);
    assert.deepEqual(meta.layer.fields, ['OBJECTID', 'NAME']);
    const afterMeta = await fetch(`${mock.base}${API_PREFIX}/views/${viewId}`).then((res) =>
      res.json()
    );
    assert.equal(afterMeta.view.revision, beforeMetaRevision);
    assert.deepEqual(afterMeta.view.layers[0].fields, ['OBJECTID', 'NAME']);

    const statusPosted = await fetch(
      `${mock.base}${API_PREFIX}/views/${viewId}/runtime-status`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          state: 'error',
          revision: beforeMetaRevision,
          message: 'layer failed',
          errors: [{ title: 'Demo', stage: 'layer', message: 'layer failed', stack: 'Error' }],
          scene: {
            mode: 'map',
            view: { spatialReference: 3857, scale: 50000 },
            layerCount: 1,
            layers: [
              {
                id: 'demo-layer',
                title: 'Demo',
                kind: 'dynamic',
                visible: true,
                rendererType: 'simple',
                sublayers: [{ id: 0, name: 'Demo sub', rendererType: 'simple', labelingCount: 0 }],
              },
            ],
          },
        }),
      }
    ).then((res) => res.json());
    assert.equal(statusPosted.runtimeStatus.errors[0].message, 'layer failed');
    assert.equal(statusPosted.runtimeStatus.scene.layers[0].id, 'demo-layer');
    assert.equal(statusPosted.runtimeStatus.scene.layers[0].sublayers[0].name, 'Demo sub');
    const statusFetched = await fetch(
      `${mock.base}${API_PREFIX}/views/${viewId}/runtime-status`
    ).then((res) => res.json());
    assert.equal(statusFetched.runtimeStatus.errors[0].stage, 'layer');
    assert.equal(statusFetched.runtimeStatus.scene.layers[0].rendererType, 'simple');

    const templateIndex = fs.readFileSync(path.join(ROOT, 'runtime-template', 'index.html'), 'utf8');
    assert.match(templateIndex, /\/assets\/esri\/themes\/light\/main\.css/);
    assert.match(templateIndex, /id="mapLoading"/);
    assert.doesNotMatch(templateIndex, /js\.arcgis\.com/);
    const templateCore = fs.readFileSync(
      path.join(ROOT, 'runtime-template', 'runtime', 'core.js'),
      'utf8'
    );
    assert.match(templateCore, /from '@arcgis\/core\/WebMap\.js'/);
    assert.match(templateCore, /import\.meta\.hot/);
    assert.match(templateCore, /source: 'dsh-arcgis-scene'/);
    assert.match(templateCore, /fetch\('\/portal\.json'/);
    assert.match(templateCore, /scene: currentSceneSnapshot\(\)/);
    assert.doesNotMatch(templateCore, /js\.arcgis\.com/);

    const removed = await fetch(
      `${mock.base}${API_PREFIX}/views/${viewId}/layers/${encodeURIComponent(added.layer.id)}`,
      { method: 'DELETE' }
    ).then((res) => res.json());
    assert.equal(removed.ok, true);
    assert.equal(removed.view.layers.length, 0);
  } finally {
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace-scopes: 每个 DSH 会话拥有独立视图、图层、活动视图和任务', async () => {
  const dir = tempDir('dsh-arcgis-scopes-');
  try {
    // Legacy root workspace from before session isolation is claimed once.
    const legacy = new ViewerWorkspace({ hostWorkspace: dir });
    legacy.init();
    const legacyView = legacy.state().activeViewId;

    const scopes = new WorkspaceScopes({ hostWorkspace: dir });
    assert.equal(sessionScopeKey('session/a'), sessionScopeKey('session/a'));
    assert.notEqual(sessionScopeKey('session/a'), sessionScopeKey('session/b'));

    const a = scopes.scope('session-a');
    a.init();
    const b = scopes.scope('session-b');
    b.init();
    assert.equal(a.state().activeViewId, legacyView);
    assert.notEqual(b.state().activeViewId, legacyView);
    assert.equal(b.state().views.length, 1);

    const createdB = b.createView({ title: 'B 专属视图' });
    assert.equal(b.state().views.length, 2);
    assert.equal(a.state().views.some((v) => v.id === createdB.id), false);
    a.addLayer(a.state().activeViewId, {
      url: 'https://example.com/arcgis/rest/services/OnlyA/MapServer',
      title: 'Only A',
      kind: 'dynamic',
    });
    assert.equal(b.getView(b.state().activeViewId).layers.length, 0);
    assert.equal(scopes.scope('session-a'), a);
    assert.notEqual(a.rootDir, b.rootDir);

    const jobs = new JobQueue();
    const focus = new FocusNotifier();
    const handler = createApiHandler({
      workspace: scopes.defaultWorkspace(),
      workspaceFor: (sessionId) => scopes.scope(sessionId),
      jobs,
      focus,
    });
    const mock = await startServer(handler);
    try {
      const stateA = await fetch(`${mock.base}${API_PREFIX}/state`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      const stateB = await fetch(`${mock.base}${API_PREFIX}/state`, {
        headers: { 'x-dsh-arcgis-session': 'session-b' },
      }).then((res) => res.json());
      assert.equal(stateA.views.length, 1);
      assert.equal(stateB.views.length, 2);
      assert.equal(stateA.view.layers.length, 1);
      assert.equal(stateB.view.layers.length, 0);

      const created = await fetch(`${mock.base}${API_PREFIX}/views`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-dsh-arcgis-session': 'session-b' },
        body: JSON.stringify({ title: 'B 再建一个视图' }),
      }).then((res) => res.json());
      assert.equal(created.ok, true);
      const stateAAfter = await fetch(`${mock.base}${API_PREFIX}/state`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      assert.equal(stateAAfter.views.some((v) => v.id === created.view.id), false);

      jobs.create('print', { viewId: 'v1' }, 'session-a');
      const jobsA = await fetch(`${mock.base}${API_PREFIX}/jobs/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      const jobsB = await fetch(`${mock.base}${API_PREFIX}/jobs/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-b' },
      }).then((res) => res.json());
      assert.equal(jobsA.jobs.length, 1);
      assert.equal(jobsB.jobs.length, 0);

      focus.notify('session-a');
      const focusA = await fetch(`${mock.base}${API_PREFIX}/focus/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      assert.equal(focusA.pending, true);
      const focusA2 = await fetch(`${mock.base}${API_PREFIX}/focus/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-a' },
      }).then((res) => res.json());
      assert.equal(focusA2.pending, false);
      const focusB = await fetch(`${mock.base}${API_PREFIX}/focus/pending`, {
        headers: { 'x-dsh-arcgis-session': 'session-b' },
      }).then((res) => res.json());
      assert.equal(focusB.pending, false);

      // Multi-module workspace: helper modules and assets are served with rewritten imports.
      const viewB = created.view.id;
      const headersB = { 'content-type': 'application/json', 'x-dsh-arcgis-session': 'session-b' };
      const helperWrite = await fetch(
        `${mock.base}${API_PREFIX}/views/${viewB}/files`,
        {
          method: 'PUT',
          headers: headersB,
          body: JSON.stringify({
            path: 'src/helpers.js',
            content: "import SimpleRenderer from '@arcgis/core/renderers/SimpleRenderer.js';\nexport const make = () => new SimpleRenderer();\n",
          }),
        }
      ).then((res) => res.json());
      assert.equal(helperWrite.ok, true);
      await fetch(`${mock.base}${API_PREFIX}/views/${viewB}/files`, {
        method: 'PUT',
        headers: headersB,
        body: JSON.stringify({
          path: 'src/paint.js',
          content: "import { make } from './helpers.js';\nexport function paint(ctx) { return make(); }\n",
        }),
      });
      const helperRes = await fetch(
        `${mock.base}${API_PREFIX}/views/${viewB}/files?path=src/helpers.js`,
        { headers: headersB }
      ).then((res) => res.json());
      assert.equal(helperRes.ok, true);
      assert.match(helperRes.content, /import SimpleRenderer from '@arcgis\/core\/renderers\/SimpleRenderer\.js'/);
      const paintRes = await fetch(`${mock.base}${API_PREFIX}/views/${viewB}/paint`, {
        headers: headersB,
      }).then((res) => res.json());
      assert.equal(paintRes.ok, true);
      assert.match(paintRes.code, /from '\.\/helpers\.js'/);
      const badWrite = await fetch(`${mock.base}${API_PREFIX}/views/${viewB}/files`, {
        method: 'PUT',
        headers: headersB,
        body: JSON.stringify({ path: '../escape.js', content: 'x' }),
      }).then((res) => res.json());
      assert.equal(badWrite.ok, false);
    } finally {
      await new Promise((resolve) => mock.server.close(resolve));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace: 多视图、底图、paint、输出目录和配置', () => {
  const dir = tempDir('dsh-arcgis-ext-');
  try {
    const workspace = new ViewerWorkspace({ hostWorkspace: dir });
    workspace.init();
    const first = workspace.state().activeViewId;
    const second = workspace.createView({
      title: '三维视图',
      viewType: 'global-scene',
      spatialReference: 3857,
      basemap: { id: 'none', kind: 'none' },
    });
    assert.equal(second.viewType, 'global-scene');
    assert.equal(workspace.state().views.length, 2);
    const withBasemap = workspace.setBasemap(
      first,
      { id: 'tianditu-img-w', kind: 'tianditu' },
      { spatialReference: 4490 }
    );
    assert.equal(withBasemap.basemap.id, 'tianditu-img-w');
    assert.equal(withBasemap.spatialReference, 4490);
    workspace.writePaint(first, 'export function paint(ctx) {}\n');
    assert.match(workspace.readPaint(first), /export function paint/);
    const output = workspace.writeOutput(first, 'demo.txt', Buffer.from('hello'));
    assert.equal(output.size, 5);
    assert.equal(workspace.listOutputs(first)[0].name, 'demo.txt');

    const config = new PluginConfig({ rootDir: workspace.rootDir });
    config.setViewer({ defaultBasemap: 'tianditu-img-w', defaultLabels: false });
    assert.equal(config.get().viewer.defaultBasemap, 'tianditu-img-w');
    assert.equal(config.get().viewer.defaultLabels, false);
    config.setPrint({ serviceUrl: 'https://example.com/PrintingTools/GPServer' });
    assert.equal(config.publicConfig().print.serviceUrl, 'https://example.com/PrintingTools/GPServer');
    const masked = config.publicConfig();
    assert.equal(Object.prototype.hasOwnProperty.call(masked.portals[0] || {}, 'password'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runtime-template: 使用完整 @arcgis/core 与 Vite HMR', () => {
  const source = fs.readFileSync(
    path.join(ROOT, 'runtime-template', 'runtime', 'core.js'),
    'utf8'
  );
  assert.match(source, /import \* as userModule from '\.\.\/src\/paint\.js'/);
  assert.match(source, /import\.meta\.hot\.accept\('\.\.\/src\/paint\.js'/);
  assert.match(source, /from '@arcgis\/core\/views\/MapView\.js'/);
  assert.match(source, /import\('@arcgis\/core\/layers\/FeatureLayer\.js'\)/);
  assert.match(source, /function syncViewCompat/);
  assert.match(source, /case 'getViewState'/);
  assert.match(source, /currentSceneSnapshot/);
  assert.match(source, /post\(\{ type: 'interact' \}\)/);
  assert.match(source, /skipped: 'readonly-portal-item'/);
  assert.match(source, /只读 Portal 视图不能修改图层/);
  assert.match(source, /只读 Portal 视图不能修改底图/);
  assert.match(source, /skipped: 'readonly-portal-item', errors: \[\]/);
  assert.match(source, /initial\.kind === 'tianditu'/);
  assert.match(source, /await setBasemap\(initialId, initial\.labels !== false\)/);
  assert.match(source, /currentBasemapId !== desiredBasemapId/);
  assert.match(source, /async function syncViewCompat\(viewData, \{ forceBasemap = false \} = \{\}\)/);
  assert.match(source, /basemapMissing/);
  assert.match(source, /args\.forceBasemap === true/);
  assert.match(source, /function isOutOfVisibleScale\(layer, scale = view\.scale\)/);
  assert.match(source, /outOfScale: isOutOfVisibleScale\(layer\)/);
  assert.match(source, /function extentFromSpec\(spec\)/);
  assert.match(source, /async function zoomToLayerExtent\(layer, mode, initialExtent\)/);
  assert.match(source, /extentFromSpec\(initialExtent\) \|\| layer\.initialExtent \|\| layer\.fullExtent/);
  assert.match(source, /nextScale = minScale \* 0\.8/);
  assert.match(source, /await view\.goTo\(\{ center, scale: nextScale \}\)/);
  assert.match(source, /if \(zoom\) zoomToLayerExtent\(layer, mode, initialExtent\)/);
  assert.match(source, /ctx\.log|log: \(\.\.\.args\)/);
  const pluginSource = fs.readFileSync(path.join(ROOT, 'src', 'plugin.js'), 'utf8');
  assert.match(pluginSource, /pendingBasemapForceRef/);
  assert.match(pluginSource, /forceBasemap/);
  assert.match(source, /from '\.\/portal-auth\.js'/);
  assert.match(source, /from '\.\/command-gate\.js'/);
  assert.match(source, /from '\.\/layer-kinds\.js'/);
  assert.match(source, /portalAuth\.apply\(auth\)/);
  assert.match(source, /COMMAND_GATE\.isAllowed\(event, msg\)/);
  assert.match(source, /COMMAND_GATE\.targetOrigin\(\)/);
  assert.doesNotMatch(source, /92e35665230f386808adcc605caf9f72/);
  assert.doesNotMatch(source, /DEFAULT_TIANDITU_KEY/);
  assert.doesNotMatch(source, /@arcgis\/core\/rest\/print/);
  assert.doesNotMatch(source, /function printMap\b/);
  assert.match(source, /LAYER_KINDS\.includes\(kind\)/);
  assert.match(pluginSource, /cmdTokenRef/);
  assert.match(pluginSource, /parentOrigin/);
  assert.match(pluginSource, /token: cmdTokenRef\.current/);
  assert.match(pluginSource, /persistedViewStateRef/);
  assert.match(pluginSource, /from '\.\/i18n\.js'/);
  assert.match(pluginSource, /function tr\(/);
  assert.match(pluginSource, /tr\('关闭'\)/);
  assert.match(pluginSource, /document\.hidden \? 3000/);
  assert.match(pluginSource, /api\('\/prewarm'/);
  assert.match(pluginSource, /api\('\/pending'/);
  assert.match(pluginSource, /document\.hidden \? 3000 : 600/);
  assert.match(pluginSource, /hmrAppliedRevisionRef/);
  assert.match(pluginSource, /reportRuntimeEvent/);
  assert.match(pluginSource, /if \(hmrApplied && !sceneChanged && !forceBasemap\)/);
  assert.match(source, /LAYER_SYNC_CONCURRENCY/);
  assert.match(source, /map\.reorder\(ordered\[index\], index\)/);
  assert.match(source, /initialPreloadPromise/);
  assert.match(source, /scheduleHideBootLoading/);
  const portalAuthSource = fs.readFileSync(
    path.join(ROOT, 'runtime-template', 'runtime', 'portal-auth.js'),
    'utf8'
  );
  assert.match(portalAuthSource, /destroyCredentials\(\)/);
  assert.match(portalAuthSource, /interceptors\.push\(interceptor\)/);
  assert.doesNotMatch(source, /new URL\(`\.\.\/\$\{/);
  assert.doesNotMatch(source, /js\.arcgis\.com/);
  const viteRuntimeSource = fs.readFileSync(
    path.join(ROOT, 'server', 'vite-runtime.js'),
    'utf8'
  );
  assert.match(viteRuntimeSource, /findNodeModulesDir/);
  assert.match(viteRuntimeSource, /COMMON_ARCGIS_ENTRIES/);
  assert.match(viteRuntimeSource, /waitForOptimizeDeps/);
  assert.match(viteRuntimeSource, /@arcgis\/core\/renderers\/SimpleRenderer\.js/);
  assert.match(viteRuntimeSource, /@arcgis\/core\/symbols\/TextSymbol\.js/);
  assert.match(viteRuntimeSource, /'\*\*\/scene\.json'/);
  assert.match(viteRuntimeSource, /'\*\*\/runtime-status\.json'/);
});

test('basemap: 坐标系不一致时切换视图坐标系，全球场景仅允许 3857', () => {
  const mapView = { viewType: 'map', spatialReference: null };
  const same = resolveBasemapSpatialReference(
    mapView,
    basemapDefinition('tianditu-vec-w', { labels: true })
  );
  assert.equal(same.currentSr, 3857);
  assert.equal(same.targetSr, 3857);
  assert.equal(same.changed, false);

  const cgcs = resolveBasemapSpatialReference(
    mapView,
    basemapDefinition('tianditu-vec', { labels: true })
  );
  assert.equal(cgcs.currentSr, 3857);
  assert.equal(cgcs.targetSr, 4490);
  assert.equal(cgcs.changed, true);

  assert.throws(
    () =>
      resolveBasemapSpatialReference(
        { viewType: 'global-scene', spatialReference: 3857 },
        basemapDefinition('tianditu-img', { labels: true })
      ),
    /全球场景/
  );

  const new4490 = resolveNewViewBasemap(
    { defaultBasemap: 'tianditu-vec-w', defaultLabels: true },
    { viewType: 'map', spatialReference: 4490 }
  );
  assert.equal(new4490.basemap.id, 'tianditu-vec');
  assert.equal(new4490.spatialReference, 4490);

  const new3857 = resolveNewViewBasemap(
    { defaultBasemap: 'tianditu-img', defaultLabels: true },
    { viewType: 'map', spatialReference: 3857 }
  );
  assert.equal(new3857.basemap.id, 'tianditu-img-w');
  assert.equal(new3857.spatialReference, 3857);
});

test('print: 最小图片型 PDF 生成合法 PDF 头尾', () => {
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdf = buildImagePdf(fakeJpeg, 100, 50);
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(pdf.subarray(-20).toString('latin1'), /%%EOF/);
  assert.match(pdf.toString('latin1'), /\/MediaBox \[0 0 595\.28/);
});

test('client: client.js 注册正确的模块 id 和 slots', async () => {
  const clientFile = path.join(ROOT, 'client.js');
  assert.equal(fs.existsSync(clientFile), true, '请先运行 npm run build 生成 client.js');
  const source = fs.readFileSync(clientFile, 'utf8');
  assert.match(source, /pluginVersion/);
  assert.match(source, /setPluginVersion\(String\(cfg\.version/);
  assert.match(source, /cmdTokenRef/);
  assert.match(source, /parentOrigin/);
  assert.match(source, /hmrAppliedRevisionRef/);
  const pluginSource = fs.readFileSync(path.join(ROOT, 'src', 'plugin.js'), 'utf8');
  assert.match(pluginSource, /插件版本/);
  let captured = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(config) {
          captured = config;
        },
      },
    },
    console,
    setTimeout,
    clearTimeout,
    fetch,
  };
  vm.runInNewContext(source, sandbox, { filename: clientFile });
  assert.ok(captured);
  assert.equal(captured.id, PLUGIN_NAME);
  class FakeComponent {}
  const fakeReact = {
    Component: FakeComponent,
    createElement: () => ({}),
    useState: (value) => [value, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
  };
  const plugin = captured.factory((id) => {
    if (id === 'react') return fakeReact;
    throw new Error(`unexpected require: ${id}`);
  });
  assert.ok(plugin.inject.includes('slots'));
  assert.ok(plugin.inject.includes('sidebarRight'));
  const slots = [];
  const ctx = {
    get() {
      return undefined;
    },
    sidebarRight: {},
    locale: {
      register() {
        return () => {};
      },
    },
    effect(fn) {
      fn();
    },
    slots: {
      inject(_name, fn) {
        fn();
      },
      register(meta) {
        slots.push(meta);
        return () => {};
      },
    },
  };
  plugin.apply(ctx);
  assert.deepEqual(
    slots.map((slot) => slot.name).sort(),
    ['conversation.session.header.utilities', 'settings.section', 'sidebar.right.pane.tab']
  );
  const settingsSlot = slots.find((slot) => slot.name === 'settings.section');
  assert.equal(settingsSlot.id, 'dsh-arcgis-services-viewer');
  const paneSlot = slots.find((slot) => slot.name === 'sidebar.right.pane.tab');
  assert.equal(paneSlot.key, 'dsh-arcgis-services-viewer/tab');
});

function rawRequest(base, method, route, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(route, base);
    const payload =
      body === null || body === undefined ? null : Buffer.from(String(body), 'utf8');
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method,
        headers: {
          ...(payload
            ? {
                'content-type': 'application/json',
                'content-length': String(payload.length),
              }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('api security: 来源校验、OPTIONS 与 JSON Content-Type', async () => {
  const dir = tempDir('dsh-arcgis-api-sec-');
  const workspace = new ViewerWorkspace({ rootDir: path.join(dir, '.dsh-arcgis-services-viewer') });
  workspace.init();
  const config = new PluginConfig({ rootDir: workspace.rootDir });
  const handler = createApiHandler({ workspace, config });
  const api = await startServer(handler);
  const base = api.base;
  try {
    const health = await rawRequest(base, 'GET', `${API_PREFIX}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.headers['x-content-type-options'], 'nosniff');

    // Cross-origin state-changing requests are rejected and change nothing.
    const cross = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: 'https://evil.example' },
      body: JSON.stringify({ defaultLabels: false }),
    });
    assert.equal(cross.status, 403);
    assert.equal(cross.json.ok, false);
    assert.equal(config.get().viewer.defaultLabels, true);

    const nullOrigin = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: 'null' },
      body: JSON.stringify({ defaultLabels: false }),
    });
    assert.equal(nullOrigin.status, 403);

    const crossSite = await rawRequest(base, 'GET', `${API_PREFIX}/config`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    assert.equal(crossSite.status, 403);

    const preflightCross = await rawRequest(base, 'OPTIONS', `${API_PREFIX}/state`, {
      headers: { origin: 'https://evil.example' },
    });
    assert.equal(preflightCross.status, 403);
    const preflightSame = await rawRequest(base, 'OPTIONS', `${API_PREFIX}/state`, {
      headers: { origin: base },
    });
    assert.equal(preflightSame.status, 204);
    assert.equal(preflightSame.headers['access-control-allow-origin'], undefined);
    assert.equal(preflightSame.headers['access-control-allow-methods'], undefined);

    // Same-origin browser POST and no-Origin local requests remain allowed.
    const same = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: base },
      body: JSON.stringify({ defaultLabels: false }),
    });
    assert.equal(same.status, 200);
    assert.equal(same.json.ok, true);
    assert.equal(config.get().viewer.defaultLabels, false);

    const noOrigin = await rawRequest(base, 'GET', `${API_PREFIX}/config`);
    assert.equal(noOrigin.status, 200);
    assert.equal(noOrigin.json.ok, true);

    // A text/plain body is a simple cross-site request vector: reject it.
    const plain = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: base, 'content-type': 'text/plain' },
      body: JSON.stringify({ defaultLabels: true }),
    });
    assert.equal(plain.status, 415);
    assert.equal(plain.json.ok, false);
    assert.equal(config.get().viewer.defaultLabels, false);

    const badJson = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: base, 'content-type': 'application/json' },
      body: '{bad',
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.json.ok, false);

    // /viewer-config.json resolves the built-in default until a custom token is set.
    const initial = await rawRequest(base, 'GET', `${API_PREFIX}/viewer-config.json`);
    assert.equal(initial.json.tiandituToken, DEFAULT_TIANDITU_KEY);

    const setToken = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: base },
      body: JSON.stringify({ tiandituToken: 'custom-key-1' }),
    });
    assert.equal(setToken.status, 200);
    assert.equal(setToken.json.config.viewer.hasTiandituToken, true);
    const custom = await rawRequest(base, 'GET', `${API_PREFIX}/viewer-config.json`);
    assert.equal(custom.json.tiandituToken, 'custom-key-1');

    const persisted = new PluginConfig({ rootDir: workspace.rootDir });
    assert.equal(persisted.get().viewer.tiandituToken, 'custom-key-1');

    const clearToken = await rawRequest(base, 'POST', `${API_PREFIX}/config/viewer`, {
      headers: { origin: base },
      body: JSON.stringify({ clearTiandituToken: true }),
    });
    assert.equal(clearToken.status, 200);
    assert.equal(clearToken.json.config.viewer.hasTiandituToken, false);
    const fallback = await rawRequest(base, 'GET', `${API_PREFIX}/viewer-config.json`);
    assert.equal(fallback.json.tiandituToken, DEFAULT_TIANDITU_KEY);
  } finally {
    await new Promise((resolve) => api.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('config: 天地图 Token 的默认、自定义与清空语义', () => {
  const dir = tempDir('dsh-arcgis-config-');
  try {
    const config = new PluginConfig({ rootDir: dir });
    assert.equal(config.get().viewer.tiandituToken, '');
    assert.equal(config.publicConfig().viewer.hasTiandituToken, false);
    assert.equal(resolvedTiandituToken(config.get().viewer), DEFAULT_TIANDITU_KEY);

    config.setViewer({ tiandituToken: 'custom-123' });
    assert.equal(config.get().viewer.tiandituToken, 'custom-123');
    assert.equal(config.publicConfig().viewer.hasTiandituToken, true);
    assert.equal(resolvedTiandituToken(config.get().viewer), 'custom-123');

    // Blank without the explicit clear flag keeps the current custom token.
    config.setViewer({ tiandituToken: '' });
    assert.equal(config.get().viewer.tiandituToken, 'custom-123');

    config.setViewer({ clearTiandituToken: true });
    assert.equal(config.get().viewer.tiandituToken, '');
    assert.equal(config.publicConfig().viewer.hasTiandituToken, false);
    assert.equal(resolvedTiandituToken(config.get().viewer), DEFAULT_TIANDITU_KEY);

    // A saved value equal to the built-in token is treated as "unset".
    config.setViewer({ tiandituToken: DEFAULT_TIANDITU_KEY });
    assert.equal(config.get().viewer.tiandituToken, '');
    assert.equal(config.publicConfig().viewer.hasTiandituToken, false);

    // Legacy config.json files that persisted the default token migrate to unset.
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ viewer: { tiandituToken: DEFAULT_TIANDITU_KEY } }),
      'utf8'
    );
    const legacy = new PluginConfig({ rootDir: dir });
    assert.equal(legacy.get().viewer.tiandituToken, '');
    assert.equal(legacy.publicConfig().viewer.hasTiandituToken, false);
    assert.equal(resolvedTiandituToken(legacy.get().viewer), DEFAULT_TIANDITU_KEY);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('portal credentials: 换了地址或用户名不会沿用旧密码', async () => {
  const dir = tempDir('dsh-arcgis-portal-cred-');
  try {
    const config = new PluginConfig({ rootDir: dir });
    const saved = config.upsertPortal({
      url: 'https://portal-a.example.com/portal',
      username: 'alice',
      password: 'secret-a',
      signedIn: true,
      name: 'Portal A',
      fullName: 'Alice',
    });
    assert.ok(saved.id);
    assert.equal(saved.password, 'secret-a');

    // Same normalized URL + username: blank password keeps the stored one.
    const same = savePortal(config, {
      id: saved.id,
      name: 'Portal A renamed',
      url: 'https://portal-a.example.com/portal/',
      username: 'alice',
      password: '',
    });
    assert.equal(same.profile.hasPassword, true);
    assert.equal(Object.prototype.hasOwnProperty.call(same.profile, 'password'), false);
    assert.equal(config.getPortal(saved.id).password, 'secret-a');
    assert.equal(config.getPortal(saved.id).signedIn, true);
    assert.equal(config.getPortal(saved.id).name, 'Portal A renamed');

    // Changed URL with blank password: old password and login state are cleared.
    const moved = savePortal(config, {
      id: saved.id,
      url: 'https://portal-b.example.com/portal',
      username: 'alice',
      password: '',
    });
    assert.equal(moved.profile.hasPassword, false);
    assert.equal(config.getPortal(saved.id).password, '');
    assert.equal(config.getPortal(saved.id).signedIn, false);
    assert.equal(config.getPortal(saved.id).fullName, '');

    // Signing in to the changed identity without a new password is rejected
    // before any network request is made.
    config.upsertPortal({
      id: saved.id,
      url: 'https://portal-b.example.com/portal',
      username: 'alice',
      password: 'secret-b',
      signedIn: true,
    });
    await assert.rejects(
      () =>
        signInPortal(config, {
          id: saved.id,
          url: 'https://portal-c.example.com/portal',
          username: 'alice',
          password: '',
        }),
      /修改门户地址或用户名后需要重新输入密码/
    );
    assert.equal(config.getPortal(saved.id).password, 'secret-b');
    await assert.rejects(
      () =>
        signInPortal(config, {
          url: 'https://portal-c.example.com/portal',
          username: 'alice',
          password: '',
        }),
      /请填写 Portal 用户名和密码/
    );

    // Changed username with blank password clears the old secret too.
    const renamed = savePortal(config, {
      id: saved.id,
      url: 'https://portal-b.example.com/portal',
      username: 'bob',
      password: '',
    });
    assert.equal(renamed.profile.hasPassword, false);
    assert.equal(config.getPortal(saved.id).password, '');
    assert.equal(config.getPortal(saved.id).signedIn, false);

    // Defense in depth at the config layer as well.
    const direct = config.upsertPortal({
      id: saved.id,
      url: 'https://portal-b.example.com/portal',
      username: 'bob',
      password: 'secret-bob',
    });
    assert.equal(direct.password, 'secret-bob');
    const directChanged = config.upsertPortal({
      id: saved.id,
      url: 'https://portal-other.example.com/portal',
      username: 'bob',
      password: '',
    });
    assert.equal(directChanged.password, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace: 状态缓存随写入失效，视图状态未变化时不落盘', async () => {
  const dir = tempDir('dsh-arcgis-state-cache-');
  try {
    const workspace = new ViewerWorkspace({ hostWorkspace: dir });
    workspace.init();
    const viewId = workspace.state().activeViewId;
    assert.equal(workspace.state().view.layers.length, 0);
    workspace.addLayer(viewId, {
      url: 'https://example.com/arcgis/rest/services/CacheTest/MapServer',
      title: 'Cache Layer',
      kind: 'dynamic',
    });
    assert.equal(workspace.state().view.layers.length, 1);

    const sceneFile = path.join(
      dir,
      '.dsh-arcgis-services-viewer',
      'views',
      viewId,
      'scene.json'
    );
    fs.rmSync(`${sceneFile}.bak`, { force: true });
    const nextState = {
      spatialReference: 3857,
      extent: { xmin: 1, ymin: 2, xmax: 3, ymax: 4 },
      camera: null,
    };
    workspace.setViewState(viewId, nextState);
    assert.equal(workspace.state().view.extent.xmin, 1);
    assert.equal(fs.existsSync(`${sceneFile}.bak`), false);

    const mtimeBefore = fs.statSync(sceneFile).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 30));
    workspace.setViewState(viewId, {
      spatialReference: 3857,
      extent: { xmin: 1, ymin: 2, xmax: 3, ymax: 4 },
      camera: null,
    });
    assert.equal(fs.statSync(sceneFile).mtimeMs, mtimeBefore);
    assert.equal(fs.existsSync(`${sceneFile}.bak`), false);

    workspace.setViewState(viewId, {
      spatialReference: 3857,
      extent: { xmin: 1, ymin: 2, xmax: 5, ymax: 4 },
      camera: null,
    });
    assert.equal(workspace.state().view.extent.xmax, 5);
    assert.equal(fs.existsSync(`${sceneFile}.bak`), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api: /pending 聚合任务与聚焦信号，/prewarm 触发运行时预热', async () => {
  const dir = tempDir('dsh-arcgis-api-pending-');
  const workspace = new ViewerWorkspace({
    rootDir: path.join(dir, '.dsh-arcgis-services-viewer'),
  });
  workspace.init();
  const config = new PluginConfig({ rootDir: workspace.rootDir });
  const jobs = new JobQueue();
  const focus = new FocusNotifier();
  const warmed = [];
  const fakeVite = {
    viewUrl: async () => '',
    prewarm: async (viewDir) => {
      warmed.push(viewDir);
      return true;
    },
  };
  const handler = createApiHandler({
    workspace,
    workspaceFor: () => workspace,
    config,
    viteRuntime: fakeVite,
    jobs,
    focus,
  });
  const api = await startServer(handler);
  const headers = { 'x-dsh-arcgis-session': 'session-a', origin: api.base };
  try {
    jobs.create('print', { viewId: 'x' }, 'session-a');
    focus.notify('session-a', { action: 'view' });
    const first = await fetch(`${api.base}${API_PREFIX}/pending`, { headers }).then((res) =>
      res.json()
    );
    assert.equal(first.ok, true);
    assert.equal(first.jobs.length, 1);
    assert.equal(first.focus.pending, true);
    const second = await fetch(`${api.base}${API_PREFIX}/pending`, { headers }).then((res) =>
      res.json()
    );
    assert.equal(second.focus.pending, false);
    assert.equal(second.jobs.length, 1);

    const prewarm = await fetch(`${api.base}${API_PREFIX}/prewarm`, {
      method: 'POST',
      headers,
    }).then((res) => res.json());
    assert.equal(prewarm.ok, true);
    assert.equal(prewarm.warming, true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(warmed, [workspace.taskDir(workspace.state().activeViewId)]);
  } finally {
    await new Promise((resolve) => api.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('i18n: 英文词典覆盖 UI 文案且中文回退为原文', async () => {
  const { en, zh } = await import('../src/i18n.js');
  assert.equal(en['关闭'], 'Close');
  assert.equal(en['打印出图'], 'Print / Export');
  assert.equal(en['插件版本'], 'Plugin version');
  assert.equal(en['搜索'], undefined);
  assert.equal(zh['关闭'], '关闭');
  assert.equal(zh['打印出图'], '打印出图');
  assert.ok(Object.keys(en).length > 90);
  for (const [key, value] of Object.entries(en)) {
    assert.ok(key.length > 0);
    assert.equal(typeof value, 'string');
    assert.ok(value.length > 0);
    assert.equal(zh[key], key);
  }
});
