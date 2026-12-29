// Electron E2E smoke test for the Vite + full @arcgis/core runtime.
// Requires Electron to be available in the plugin, an ancestor node_modules,
// or the sibling geoview checkout (or DSH_ELECTRON_PATH).
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ViewerWorkspace } from '../server/workspace.js';
import { createApiHandler } from '../server/api.js';
import { JobQueue } from '../server/jobs.js';
import { FocusNotifier } from '../server/focus.js';
import { ViteRuntimeManager } from '../server/vite-runtime.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

function resolveElectron() {
  const candidates = [];
  if (process.env.DSH_ELECTRON_PATH) candidates.push(() => process.env.DSH_ELECTRON_PATH);
  candidates.push(() => require('electron'));
  // In the local GeoView + plugin checkout layout, Electron lives in the sibling geoview repo.
  const sibling = path.resolve(root, '..', 'geoview');
  if (fs.existsSync(path.join(sibling, 'package.json'))) {
    const siblingRequire = createRequire(path.join(sibling, 'package.json'));
    candidates.push(() => siblingRequire('electron'));
  }
  for (const candidate of candidates) {
    try {
      const resolved = candidate();
      if (resolved) return resolved;
    } catch {}
  }
  throw new Error(
    'Electron not found. Install Electron in this package, set DSH_ELECTRON_PATH, or keep the sibling geoview repo next to the plugin.'
  );
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function startMockArcGisService() {
  const stats = {
    activeMetadata: 0,
    maxMetadata: 0,
    requestsByLayer: [0, 0, 0],
    proxiedRequests: 0,
    secureRequests: 0,
    secureMapExports: 0,
  };
  const fields = [
    { name: 'OBJECTID', type: 'esriFieldTypeOID', alias: 'OBJECTID', nullable: false, editable: false },
    { name: 'NAME', type: 'esriFieldTypeString', alias: 'NAME', length: 64, nullable: true, editable: true },
  ];
  const extentOf = (id) => {
    const offset = id * 100000;
    return {
      xmin: 1000000 + offset,
      ymin: 1000000,
      xmax: 1100000 + offset,
      ymax: 1100000,
      spatialReference: { wkid: 3857, latestWkid: 3857 },
    };
  };
  const layerMeta = (id) => ({
    id,
    name: `Layer ${'ABC'[id] || id}`,
    type: 'Feature Layer',
    description: 'smoke service',
    copyrightText: '',
    defaultVisibility: true,
    currentVersion: 11.2,
    geometryType: 'esriGeometryPoint',
    hasAttachments: false,
    hasM: false,
    hasZ: false,
    objectIdField: 'OBJECTID',
    displayField: 'NAME',
    fields,
    spatialReference: { wkid: 3857, latestWkid: 3857 },
    extent: extentOf(id),
    fullExtent: extentOf(id),
    capabilities: 'Query',
    supportsAdvancedQueries: true,
    maxRecordCount: 100,
    supportsStatistics: true,
    drawingInfo: {
      renderer: {
        type: 'simple',
        symbol: {
          type: 'esriSMS',
          style: 'circle',
          color: [0, 128, 255, 255],
          size: 8,
          angle: 0,
          xoffset: 0,
          yoffset: 0,
          outline: {
            type: 'esriSLS',
            style: 'solid',
            color: [255, 255, 255, 255],
            width: 1,
          },
        },
        label: '',
        description: '',
      },
    },
  });
  const serviceRoot = {
    currentVersion: 11.2,
    serviceDescription: 'smoke service',
    mapName: 'Smoke',
    spatialReference: { wkid: 3857, latestWkid: 3857 },
    layers: [0, 1, 2].map((id) => ({
      id,
      name: `Layer ${'ABC'[id]}`,
      parentLayerId: -1,
      defaultVisibility: true,
      subLayerIds: null,
      minScale: 0,
      maxScale: 0,
    })),
    fullExtent: {
      xmin: 1000000,
      ymin: 1000000,
      xmax: 1300000,
      ymax: 1100000,
      spatialReference: { wkid: 3857, latestWkid: 3857 },
    },
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.headers['x-dsh-arcgis-proxy']) stats.proxiedRequests += 1;
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }
    const sendJson = (payload, status = 200) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(payload));
    };
    if (url.pathname === '/__stats') {
      sendJson(stats);
      return;
    }
    if (/\/SecureMap\/MapServer\/export$/i.test(url.pathname)) {
      stats.secureMapExports += 1;
      res.statusCode = 200;
      res.setHeader('content-type', 'image/png');
      res.end(
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64'
        )
      );
      return;
    }
    if (/\/SecureMap\/MapServer\/0$/i.test(url.pathname)) {
      sendJson(layerMeta(0));
      return;
    }
    if (/\/SecureMap\/MapServer\/?$/i.test(url.pathname)) {
      sendJson({
        currentVersion: 11.2,
        serviceDescription: 'secure map service',
        mapName: 'SecureMap',
        spatialReference: { wkid: 3857, latestWkid: 3857 },
        singleFusedMapCache: false,
        units: 'esriMeters',
        supportedImageFormatTypes: 'PNG32,PNG,JPG',
        capabilities: 'Map,Query',
        supportsDynamicLayers: true,
        layers: [
          {
            id: 0,
            name: 'Secure Layer',
            parentLayerId: -1,
            defaultVisibility: true,
            subLayerIds: null,
            minScale: 0,
            maxScale: 0,
          },
        ],
        fullExtent: {
          xmin: 1000000,
          ymin: 1000000,
          xmax: 1300000,
          ymax: 1100000,
          spatialReference: { wkid: 3857, latestWkid: 3857 },
        },
        initialExtent: {
          xmin: 1000000,
          ymin: 1000000,
          xmax: 1300000,
          ymax: 1100000,
          spatialReference: { wkid: 3857, latestWkid: 3857 },
        },
      });
      return;
    }
    const layerMatch = url.pathname.match(/\/FeatureServer\/(\d+)$/i);
    if (layerMatch) {
      const id = Number(layerMatch[1]);
      if (id < 0 || id > 2) {
        sendJson({ error: { code: 404, message: 'layer not found' } }, 404);
        return;
      }
      if (/\/Secure\/FeatureServer\//i.test(url.pathname)) {
        stats.secureRequests += 1;
        setTimeout(() => sendJson(layerMeta(id)), 20);
        return;
      }
      stats.activeMetadata += 1;
      stats.maxMetadata = Math.max(stats.maxMetadata, stats.activeMetadata);
      stats.requestsByLayer[id] += 1;
      const delay = [350, 180, 60][id] ?? 20;
      setTimeout(() => {
        stats.activeMetadata -= 1;
        sendJson(layerMeta(id));
      }, delay);
      return;
    }
    if (/\/FeatureServer\/\d+\/query$/i.test(url.pathname)) {
      sendJson({
        features: [],
        fields,
        geometryType: 'esriGeometryPoint',
        spatialReference: { wkid: 3857, latestWkid: 3857 },
      });
      return;
    }
    if (/\/FeatureServer\/?$/i.test(url.pathname)) {
      sendJson(serviceRoot);
      return;
    }
    sendJson({ error: { code: 404, message: 'not found' } }, 404);
  });
  return { server, handler: server.listeners('request')[0], stats };
}

const electronPath = resolveElectron();
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-arcgis-smoke-'));
const workspaceDir = path.join(tempDir, 'workspace');

const workspace = new ViewerWorkspace({ hostWorkspace: workspaceDir });
workspace.init();
const viewId = workspace.state().activeViewId;
workspace.writePaint(
  viewId,
  [
    "import SimpleRenderer from '@arcgis/core/renderers/SimpleRenderer.js';",
    "import Color from '@arcgis/core/Color.js';",
    'export function paint(ctx) {',
    '  const scene = ctx.scene();',
    "  if (!scene || scene.mode !== 'map' || !Array.isArray(scene.layers)) throw new Error('bad ctx.scene');",
    '  const renderer = new SimpleRenderer({ symbol: { type: "simple-marker", color: new Color([255, 0, 0, 0.5]) } });',
    '  ctx.log("smoke paint log");',
    '  window.__paintRuns = (window.__paintRuns || 0) + 1;',
    '  window.__paintSmoke = { rendererType: renderer.type, sceneMode: scene.mode, version: 1, runs: window.__paintRuns };',
    '  return () => {};',
    '}',
  ].join('\n')
);
workspace.setViewState(viewId, {
  spatialReference: 3857,
  extent: {
    xmin: 12000000,
    ymin: 4000000,
    xmax: 13000000,
    ymax: 5000000,
    spatialReference: { wkid: 3857 },
  },
  camera: null,
});

const mock = startMockArcGisService();
await listen(mock.server);
const mockBase = `http://127.0.0.1:${mock.server.address().port}`;
const secureMock = https.createServer(
  {
    key: Buffer.from(
      fs.readFileSync(path.join(root, 'tests', 'fixtures', 'self-signed-key.b64'), 'utf8'),
      'base64'
    ),
    cert: fs.readFileSync(path.join(root, 'tests', 'fixtures', 'self-signed-cert.pem')),
  },
  mock.handler
);
await listen(secureMock);
const secureMockBase = `https://127.0.0.1:${secureMock.address().port}`;

const viteRuntime = new ViteRuntimeManager({
  baseDir: path.join(workspaceDir, '.dsh-arcgis-services-viewer'),
  pluginDir: root,
  templateDir: path.join(root, 'runtime-template'),
  portalAuthProvider: () => null,
  viewerConfigProvider: () => ({ tiandituToken: '', defaultLabels: true, defaultBasemap: 'none' }),
});
const handler = createApiHandler({
  workspace,
  workspaceFor: () => workspace,
  viteRuntime,
  jobs: new JobQueue(),
  focus: new FocusNotifier(),
});
const server = http.createServer(handler);
await listen(server);
const apiBase = `http://127.0.0.1:${server.address().port}`;

try {
  const runtimeUrl = await viteRuntime.viewUrl(workspace.taskDir(viewId));
  const origin = new URL(runtimeUrl).origin;
  const url = `${runtimeUrl}?mode=map&sr=3857`;
  // Exercise the new background prewarm hook before launching the browser.
  await viteRuntime.prewarm(workspace.taskDir(viewId));

  const electronMain = path.join(root, 'scripts', 'smoke-electron-main.cjs');
  const output = await new Promise((resolve, reject) => {
    const child = spawn(electronPath, [electronMain], {
      cwd: root,
      env: {
        ...process.env,
        ELECTRON_ENABLE_LOGGING: '0',
        SMOKE_URL: url,
        SMOKE_ORIGIN: origin,
        SMOKE_PAINT: workspace.paintPath(viewId),
        SMOKE_VIEW_ID: viewId,
        SMOKE_API: apiBase,
        SMOKE_MOCK: mockBase,
        SMOKE_HTTPS_MOCK: secureMockBase,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(
        new Error(
          `Electron smoke test timed out\nSTDOUT:\n${stdout.slice(-2000)}\nSTDERR:\n${stderr.slice(-2000)}`
        )
      );
    }, 105000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ stdout, stderr });
    });
  });
  const line = output.stdout.split(/\r?\n/).find((item) => item.startsWith('SMOKE_RESULT='));
  if (!line) {
    throw new Error(`未找到冒烟结果：${output.stdout}\n${output.stderr.slice(0, 1500)}`);
  }
  const result = JSON.parse(line.slice('SMOKE_RESULT='.length));
  if (!result.ready || !result.paintSmoke || result.paintSmoke.rendererType !== 'simple') {
    throw new Error(`地图运行时冒烟失败：${JSON.stringify(result)}`);
  }
  if (result.externalRequests?.length) {
    throw new Error(`运行时仍发起外部请求：${result.externalRequests.join(', ')}`);
  }
  if (!result.localRequestCount) throw new Error('没有加载本地 Vite 运行时资源');
  if (
    !result.extent ||
    Math.abs(result.extent.ymin - 4000000) > 5000 ||
    Math.abs(result.extent.ymax - 5000000) > 5000
  ) {
    throw new Error(`视图范围未恢复：${JSON.stringify(result.extent)}`);
  }
  if (!result.hmr || result.hmr.version !== 2 || !(result.hmr.runs >= 2)) {
    throw new Error(`paint.js HMR 未生效：${JSON.stringify(result.hmr)}`);
  }
  if (!result.loaderGone) {
    throw new Error('地图首屏加载层在画布就绪后未隐藏/移除');
  }
  if (
    result.embeddedDesktop?.origin !== 'dsh-app://app' ||
    !result.embeddedDesktop?.ready ||
    !result.embeddedDesktop?.reply?.ok ||
    !result.embeddedDesktop?.syncReply?.ok ||
    (result.embeddedDesktop?.syncReply?.data?.layerCount || 0) < 2
  ) {
    throw new Error(`桌面端 dsh-app iframe 消息通道失败：${JSON.stringify(result.embeddedDesktop)}`);
  }
  if (!result.hmr.appliedScene || !Array.isArray(result.hmr.appliedScene.layers)) {
    throw new Error(`运行时 applied 事件未携带场景快照：${JSON.stringify(result.hmr)}`);
  }
  if (
    result.hmr.overlayRoots !== 1 ||
    result.hmr.overlayCount !== 2 ||
    !result.hmr.overlayText.includes('Style Helper') ||
    !result.hmr.overlayText.includes('Layers')
  ) {
    throw new Error(`paint helper 叠层未正确渲染：${JSON.stringify(result.hmr)}`);
  }
  if (
    !result.screenshot?.pngOk ||
    result.screenshot.pngFormat !== 'png' ||
    result.screenshot.pngBackground !== '#ffffff' ||
    !result.screenshot.pngFirstPixel ||
    result.screenshot.pngFirstPixel.some((value) => value !== 255)
  ) {
    throw new Error(`无底图截图未合成白色背景：${JSON.stringify(result.screenshot)}`);
  }
  if (
    !result.screenshot.jpgOk ||
    result.screenshot.jpgFormat !== 'jpeg' ||
    !result.screenshot.jpgPrefix.startsWith('data:image/jpeg')
  ) {
    throw new Error(`JPG 截图格式不正确：${JSON.stringify(result.screenshot)}`);
  }
  if (
    !result.layers?.replyOk ||
    JSON.stringify(result.layers.order) !== JSON.stringify(['Layer A', 'Layer B', 'Layer C'])
  ) {
    throw new Error(`并行图层顺序不正确：${JSON.stringify(result.layers)}`);
  }
  if (
    JSON.stringify(result.layers.sceneIds) !==
    JSON.stringify(['smoke-layer-0', 'smoke-layer-1', 'smoke-layer-2'])
  ) {
    throw new Error(`运行时图层 id 未对齐工作区 id：${JSON.stringify(result.layers)}`);
  }
  if (
    mock.stats.maxMetadata < 2 ||
    mock.stats.requestsByLayer.some((count) => count !== 1)
  ) {
    throw new Error(
      `图层元数据未并行加载或旧图层被重复加载：maxConcurrent=${mock.stats.maxMetadata}, requestsByLayer=${JSON.stringify(mock.stats.requestsByLayer)}`
    );
  }
  if (!result.layers.center || Math.abs(result.layers.center.x - 20500000) > 100000) {
    throw new Error(`未缩放到最后一个可缩放图层：${JSON.stringify(result.layers.center)}`);
  }
  if (
    !mock.stats.proxiedRequests ||
    !mock.stats.secureRequests ||
    !mock.stats.secureMapExports
  ) {
    throw new Error(
      `图层请求未经过本机代理：proxied=${mock.stats.proxiedRequests}, secure=${mock.stats.secureRequests}, exports=${mock.stats.secureMapExports}, debug=${JSON.stringify(result.proxyDebug)}`
    );
  }
  if (
    !result.assetRefresh?.ok ||
    !(result.assetRefresh.runsAfter > result.assetRefresh.runsBefore) ||
    !(result.assetRefresh.appliedAfter > result.assetRefresh.appliedBefore)
  ) {
    throw new Error(`非 JS 文件写入未触发即时重应用：${JSON.stringify(result.assetRefresh)}`);
  }
  if (
    result.assetRefresh.overlayRootsAfter !== 1 ||
    result.assetRefresh.overlayCountAfter !== 2
  ) {
    throw new Error(`重跑 paint 后 helper 叠层未清理旧节点：${JSON.stringify(result.assetRefresh)}`);
  }
  console.log(
    `[smoke] vite runtime OK: ${result.localRequestCount} local requests, boot=${JSON.stringify(result.bootMarks || {})}, paint renderer=${result.paintSmoke.rendererType}, hmr v${result.hmr.version}, layers=${result.layers.order.join('/')} (max metadata concurrency=${mock.stats.maxMetadata}, requests/layer=${mock.stats.requestsByLayer.join('/')}), asset refresh runs=${result.assetRefresh.runsBefore}->${result.assetRefresh.runsAfter}, white screenshot=${result.screenshot.pngFirstPixel.join(',')}`
  );
} finally {
  await viteRuntime.stop().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await new Promise((resolve) => mock.server.close(resolve));
  await new Promise((resolve) => secureMock.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
}
