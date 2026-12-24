// HTTP API for the DSH workbench client and the iframe runtime.
import fs from 'node:fs';
import path from 'node:path';
import { API_PREFIX } from '../shared.js';
import {
  PluginConfig,
  TIANDITU_BASEMAPS,
  TIANDITU_ORDER,
  basemapDefinition,
  resolvedTiandituToken,
} from './config.js';
import {
  resolveBasemapSpatialReference,
  resolveNewViewBasemap,
} from './basemap-spatial-reference.js';
import portal from './portal.cjs';
import { JobQueue } from './jobs.js';
import { buildImagePdf, executeLayoutPrint } from './print.js';
import {
  activatePortal,
  activePortalProfile,
  checkPortalProfiles,
  portalAuthForRuntime,
  portalPrintingServices,
  removePortal,
  savePortal,
  searchPortal,
  signInPortal,
  signOutPortal,
} from './portal-service.js';

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function readPluginVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return String(pkg.version || '').trim();
  } catch {
    return '';
  }
}

export const PLUGIN_VERSION = readPluginVersion();

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.pbf': 'application/x-protobuf',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function errorWithStatus(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

// Browsers send Origin on cross-origin requests (including simple text/plain
// POSTs that bypass CORS preflight). The workbench shell and the Vite runtime
// are always same-origin with the server they call, so the Origin host must
// match Host. Requests without Origin (local CLI/tests) remain allowed.
function requestOriginAllowed(req) {
  const headers = req.headers || {};
  const site = String(headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (site === 'cross-site') return false;
  const rawOrigin = headers.origin;
  const originValue = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  if (originValue === undefined || originValue === null || String(originValue).trim() === '') {
    return true;
  }
  const origin = String(originValue).trim();
  if (!origin || origin.toLowerCase() === 'null') return false;
  let originHost = '';
  try {
    const parsed = new URL(origin);
    if (!/^https?:$/i.test(parsed.protocol)) return false;
    originHost = parsed.host.toLowerCase();
  } catch {
    return false;
  }
  const rawHost = headers.host;
  const host = String((Array.isArray(rawHost) ? rawHost[0] : rawHost) || '').trim().toLowerCase();
  return Boolean(host) && originHost === host;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const headers = req.headers || {};
    const contentLength = Number(headers['content-length']);
    const hasBody =
      (Number.isFinite(contentLength) && contentLength > 0) ||
      Boolean(headers['transfer-encoding']);
    const baseType = String(headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if ((hasBody || baseType) && baseType !== 'application/json') {
      reject(errorWithStatus('请求 Content-Type 必须为 application/json', 415));
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(errorWithStatus('请求体过大', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(errorWithStatus('请求体不是合法 JSON', 400));
      }
    });
    req.on('error', reject);
  });
}

function sendFile(res, file, { cache = 'no-store' } = {}) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    sendJson(res, 404, { ok: false, error: '文件不存在' });
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'content-type': CONTENT_TYPES[ext] || 'application/octet-stream',
    'cache-control': cache,
  });
  fs.createReadStream(file).pipe(res);
}

function printServiceList(config, portalServices) {
  const list = [...portalServices];
  const customUrl = String(config.get().print.serviceUrl || '').trim();
  if (customUrl) {
    list.push({
      id: 'custom',
      kind: 'custom',
      title: '自定义打印服务',
      url: customUrl,
    });
  }
  return list;
}

function parseTypes(value) {
  if (!value) return undefined;
  const list = String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

function requestSessionId(req, url) {
  const header = req.headers?.['x-dsh-arcgis-session'];
  const value = Array.isArray(header) ? header[0] : header;
  return String(value || url.searchParams.get('sessionId') || '').trim();
}

export function createApiHandler({
  workspace: defaultWorkspace,
  workspaceFor,
  config,
  viteRuntime = null,
  jobs,
  focus,
}) {
  const pluginConfig = config || new PluginConfig({ rootDir: defaultWorkspace.rootDir });
  const jobQueue = jobs || new JobQueue();
  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (!requestOriginAllowed(req)) {
        sendJson(res, 403, { ok: false, error: '跨站请求被拒绝' });
        return;
      }
      const sessionId = requestSessionId(req, url);
      const workspace = typeof workspaceFor === 'function' ? workspaceFor(sessionId) : defaultWorkspace;
      let route = url.pathname;
      if (route === API_PREFIX || route === `${API_PREFIX}/`) route = '/';
      else if (route.startsWith(`${API_PREFIX}/`)) route = route.slice(API_PREFIX.length);
      else {
        sendJson(res, 404, { ok: false, error: '未知接口' });
        return;
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          allow: 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        });
        res.end();
        return;
      }

      if (req.method === 'GET' && route === '/health') {
        workspace.init();
        sendJson(res, 200, {
          ok: true,
          plugin: 'dsh-arcgis-services-viewer',
          version: PLUGIN_VERSION,
          workspace: workspace.rootDir,
          activeViewId: workspace.state().activeViewId,
          config: pluginConfig.publicConfig(),
        });
        return;
      }

      if (req.method === 'GET' && route === '/state') {
        workspace.init();
        const state = workspace.state();
        let runtimeUrl = '';
        let runtimeError = '';
        if (viteRuntime && state.activeViewId && workspace.viewExists(state.activeViewId)) {
          try {
            runtimeUrl = await viteRuntime.viewUrl(workspace.taskDir(state.activeViewId));
          } catch (err) {
            runtimeError = err?.message || String(err);
          }
        }
        sendJson(res, 200, {
          ...state,
          runtimeUrl,
          ...(runtimeError ? { runtimeError } : {}),
          config: pluginConfig.publicConfig(),
        });
        return;
      }

      if (req.method === 'GET' && route === '/config') {
        sendJson(res, 200, {
          ok: true,
          version: PLUGIN_VERSION,
          config: pluginConfig.publicConfig(),
        });
        return;
      }

      if (req.method === 'POST' && route === '/config/viewer') {
        const body = await readBody(req);
        const configView = pluginConfig.setViewer(body);
        sendJson(res, 200, { ok: true, config: configView });
        return;
      }

      if (req.method === 'POST' && route === '/config/print') {
        const body = await readBody(req);
        const configView = pluginConfig.setPrint(body);
        sendJson(res, 200, { ok: true, config: configView });
        return;
      }

      if (req.method === 'GET' && route === '/portal.json') {
        const auth = await portalAuthForRuntime(pluginConfig);
        sendJson(res, 200, auth || {});
        return;
      }

      if (req.method === 'GET' && route === '/viewer-config.json') {
        const viewer = pluginConfig.get().viewer;
        sendJson(res, 200, {
          tiandituToken: resolvedTiandituToken(viewer),
          defaultLabels: viewer.defaultLabels,
          defaultBasemap: viewer.defaultBasemap,
        });
        return;
      }

      if (req.method === 'POST' && route === '/portal/save') {
        const body = await readBody(req);
        const result = savePortal(pluginConfig, body);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }
      if (req.method === 'POST' && route === '/portal/check') {
        const body = await readBody(req);
        const health = await checkPortalProfiles(pluginConfig, body.portalId || '');
        sendJson(res, 200, { ok: true, health });
        return;
      }
      if (req.method === 'POST' && route === '/portal/sign-in') {
        const body = await readBody(req);
        const result = await signInPortal(pluginConfig, body);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }
      if (req.method === 'POST' && route === '/portal/activate') {
        const body = await readBody(req);
        const result = await activatePortal(pluginConfig, body.portalId);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }
      if (req.method === 'POST' && route === '/portal/sign-out') {
        const body = await readBody(req);
        const configView = await signOutPortal(pluginConfig, body.portalId);
        sendJson(res, 200, { ok: true, config: configView });
        return;
      }
      if (req.method === 'POST' && route === '/portal/remove') {
        const body = await readBody(req);
        const configView = removePortal(pluginConfig, body.portalId);
        sendJson(res, 200, { ok: true, config: configView });
        return;
      }
      if (req.method === 'GET' && route === '/portal/search') {
        const result = await searchPortal(pluginConfig, {
          query: url.searchParams.get('q') || '',
          types: parseTypes(url.searchParams.get('types')),
          num: Math.min(200, Math.max(1, Number(url.searchParams.get('num')) || 100)),
        });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }
      if (req.method === 'GET' && route === '/portal/print-services') {
        const portalServices = await portalPrintingServices(pluginConfig);
        const services = printServiceList(pluginConfig, portalServices);
        sendJson(res, 200, {
          ok: true,
          services,
          defaultServiceId: services[0]?.id || '',
          customServiceUrl: pluginConfig.get().print.serviceUrl || '',
        });
        return;
      }

      if (req.method === 'GET' && route === '/basemaps') {
        const includePortal = url.searchParams.get('portal') === '1';
        const tianditu = TIANDITU_ORDER.map((id) => {
          const item = TIANDITU_BASEMAPS[id];
          return {
            id: item.id,
            title: item.title,
            spatialReference: item.spatialReference,
            kind: 'tianditu',
            labelsSupported: true,
            preferred: true,
          };
        });
        const portalBasemaps = [];
        if (includePortal) {
          try {
            const profile = activePortalProfile(pluginConfig);
            if (profile) {
              const list = await portal.basemaps(profile);
              for (const item of list) {
                portalBasemaps.push({
                  ...item,
                  kind: 'portal',
                  labelsSupported: item.referenceLayers?.length > 0,
                });
              }
            }
          } catch {
            /* portal basemaps are optional */
          }
        }
        sendJson(res, 200, {
          ok: true,
          basemaps: [
            ...tianditu,
            ...portalBasemaps,
            {
              id: 'none',
              title: '无底图',
              spatialReference: null,
              kind: 'none',
              labelsSupported: false,
              preferred: false,
            },
          ],
        });
        return;
      }

      if (req.method === 'GET' && route === '/print-options') {
        const portalServices = await portalPrintingServices(pluginConfig);
        const services = printServiceList(pluginConfig, portalServices);
        sendJson(res, 200, {
          ok: true,
          printServices: services,
          defaultPrintServiceId: services[0]?.id || '',
          printServiceUrl: services[0]?.url || '',
          layouts: [
            { id: 'A4 Landscape', title: 'A4 横向' },
            { id: 'A4 Portrait', title: 'A4 纵向' },
            { id: 'A3 Landscape', title: 'A3 横向' },
            { id: 'A3 Portrait', title: 'A3 纵向' },
          ],
          formats: ['pdf', 'png', 'jpg'],
        });
        return;
      }

      if (req.method === 'POST' && route === '/print/layout') {
        workspace.init();
        const body = await readBody(req);
        const viewId = String(body.viewId || workspace.state().activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('视图不存在');
        const printed = await executeLayoutPrint({
          config: pluginConfig,
          printServiceId: body.printServiceId || body.print_service || '',
          webMapJson: body.webMapJson || body.webMap || body.web_map_as_json,
          title: body.title || '',
          layout: body.layout || 'A4 Landscape',
          format: body.format || 'pdf',
        });
        const baseName = String(body.outputName || body.title || 'print')
          .replace(/[\\/:*?"<>|]+/g, '_')
          .slice(0, 80) || 'print';
        const output = workspace.writeOutput(viewId, `${baseName}-${Date.now()}.${printed.format}`, printed.buffer);
        sendJson(res, 200, {
          ok: true,
          output,
          format: printed.format,
          serviceUrl: printed.serviceUrl,
          taskUrl: printed.taskUrl,
        });
        return;
      }

      if (req.method === 'POST' && route === '/print/quick-pdf') {
        workspace.init();
        const body = await readBody(req);
        const viewId = String(body.viewId || workspace.state().activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('视图不存在');
        const match = String(body.jpegDataUrl || '').match(/^data:image\/[^;]+;base64,(.*)$/s);
        if (!match) throw new Error('缺少 JPEG 截图数据');
        const jpeg = Buffer.from(match[1], 'base64');
        const pdf = buildImagePdf(jpeg, Number(body.width) || 1000, Number(body.height) || 700);
        const baseName = String(body.name || body.title || 'print')
          .replace(/[\\/:*?"<>|]+/g, '_')
          .slice(0, 80) || 'print';
        const output = workspace.writeOutput(viewId, `${baseName}-${Date.now()}.pdf`, pdf);
        sendJson(res, 200, { ok: true, output, format: 'pdf' });
        return;
      }

      if (req.method === 'GET' && route === '/focus/pending') {
        const state = focus?.consume ? focus.consume(sessionId) : { pending: false, count: 0 };
        sendJson(res, 200, { ok: true, ...state });
        return;
      }

      if (req.method === 'GET' && route === '/jobs/pending') {
        sendJson(res, 200, { ok: true, jobs: jobQueue.listPending(sessionId) });
        return;
      }

      const jobMatch = route.match(/^\/jobs\/([^/]+)\/result$/);
      if (jobMatch && req.method === 'POST') {
        const body = await readBody(req);
        const job = jobQueue.requireScoped(decodeURIComponent(jobMatch[1]), sessionId);
        const completed = jobQueue.complete(job.id, {
          ok: body.ok !== false,
          result: body.result ?? null,
          error: body.error || '',
        });
        sendJson(res, 200, { ok: true, status: completed.status });
        return;
      }

      if (req.method === 'GET' && route === '/views') {
        workspace.init();
        sendJson(res, 200, { ok: true, views: workspace.listViews() });
        return;
      }

      if (req.method === 'POST' && route === '/views') {
        workspace.init();
        const body = await readBody(req);
        const viewer = pluginConfig.get().viewer;
        const requestedSr =
          body.spatialReference === null ||
          body.spatialReference === undefined ||
          body.spatialReference === 'auto'
            ? null
            : Number(body.spatialReference) || null;
        const defaults = resolveNewViewBasemap(viewer, {
          viewType: body.viewType || 'map',
          spatialReference: requestedSr,
        });
        const basemap =
          body.basemap !== undefined
            ? basemapDefinition(body.basemap, { labels: viewer.defaultLabels })
            : defaults.basemap;
        const view = workspace.createView({
          title: body.title,
          viewType: body.viewType,
          spatialReference: body.basemap !== undefined ? requestedSr : defaults.spatialReference,
          basemap,
          activate: body.activate !== false,
        });
        sendJson(res, 200, { ok: true, view, state: workspace.state() });
        return;
      }

      const outputMatch = route.match(/^\/views\/([^/]+)\/outputs\/(.+)$/);
      if (outputMatch && req.method === 'GET') {
        workspace.init();
        const viewId = decodeURIComponent(outputMatch[1]);
        const name = path.basename(decodeURIComponent(outputMatch[2]));
        const file = path.join(workspace.outputsDir(viewId), name);
        sendFile(res, file);
        return;
      }

      const viewMatch = route.match(
        /^\/views\/([^/]+)(?:\/(activate|basemap|view|paint|files|outputs|layers|runtime-status|layer-meta)(?:\/(.+))?)?$/
      );
      if (viewMatch) {
        workspace.init();
        const viewId = decodeURIComponent(viewMatch[1]);
        const action = viewMatch[2] || '';
        const extra = viewMatch[3] ? decodeURIComponent(viewMatch[3]) : '';

        if (!action && req.method === 'GET') {
          const view = workspace.getView(viewId);
          if (!view) {
            sendJson(res, 404, { ok: false, error: `视图不存在：${viewId}` });
            return;
          }
          sendJson(res, 200, { ok: true, view });
          return;
        }
        if (!action && req.method === 'PATCH') {
          const body = await readBody(req);
          const allowed = {};
          if (body.title !== undefined) allowed.title = String(body.title || '未命名视图').trim() || '未命名视图';
          if (body.spatialReference !== undefined) {
            workspace.assertEditableView(viewId, '修改视图坐标系');
            allowed.spatialReference =
              body.spatialReference === null || body.spatialReference === 'auto'
                ? null
                : Number(body.spatialReference) || null;
            const scene = workspace.readScene(viewId);
            scene.spatialReference = allowed.spatialReference;
            workspace.writeScene(viewId, scene);
          }
          const view = workspace.updateViewMeta(viewId, allowed);
          sendJson(res, 200, { ok: true, view, state: workspace.state() });
          return;
        }
        if (!action && req.method === 'DELETE') {
          viteRuntime?.releaseView(workspace.taskDir(viewId));
          const state = workspace.deleteView(viewId);
          sendJson(res, 200, { ok: true, state });
          return;
        }
        if (action === 'activate' && req.method === 'POST') {
          const activeViewId = workspace.setActiveView(viewId);
          sendJson(res, 200, {
            ok: true,
            activeViewId,
            view: workspace.getView(activeViewId),
            state: workspace.state(),
          });
          return;
        }
        if (action === 'basemap' && req.method === 'POST') {
          const body = await readBody(req);
          const current = workspace.getView(viewId);
          if (!current) throw new Error(`视图不存在：${viewId}`);
          const basemap =
            body.basemap && typeof body.basemap === 'object'
              ? body.basemap
              : basemapDefinition(body.id || body.basemap || 'none', {
                  labels: body.labels !== false,
                });
          const srInfo = resolveBasemapSpatialReference(current, basemap);
          const view = workspace.setBasemap(
            viewId,
            basemap,
            srInfo.changed ? { spatialReference: srInfo.targetSr } : {}
          );
          sendJson(res, 200, {
            ok: true,
            basemap,
            view,
            rebuilt: srInfo.changed,
            spatialReference: srInfo.targetSr,
            state: workspace.state(),
          });
          return;
        }
        if (action === 'view' && req.method === 'POST') {
          const body = await readBody(req);
          const view = workspace.setViewState(viewId, body.state || body.view || body);
          sendJson(res, 200, { ok: true, view });
          return;
        }
        if (action === 'paint' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, code: workspace.readPaint(viewId) });
          return;
        }
        if (action === 'paint' && (req.method === 'PUT' || req.method === 'POST')) {
          const body = await readBody(req);
          const result = workspace.writePaint(viewId, body.code ?? body.paint ?? '');
          viteRuntime?.notifyChange(workspace.taskDir(viewId), 'src/paint.js');
          const runtimeStatus = workspace.setRuntimeStatus(viewId, {
            state: 'pending',
            revision: result.view?.revision || 0,
            message: '',
          });
          sendJson(res, 200, { ok: true, ...result, runtimeStatus });
          return;
        }
        if (action === 'runtime-status' && req.method === 'GET') {
          if (!workspace.viewExists(viewId)) {
            sendJson(res, 404, { ok: false, error: `视图不存在：${viewId}` });
            return;
          }
          sendJson(res, 200, { ok: true, runtimeStatus: workspace.readRuntimeStatus(viewId) });
          return;
        }
        if (action === 'runtime-status' && req.method === 'POST') {
          if (!workspace.viewExists(viewId)) {
            sendJson(res, 404, { ok: false, error: `视图不存在：${viewId}` });
            return;
          }
          const body = await readBody(req);
          const runtimeStatus = workspace.setRuntimeStatus(viewId, body);
          sendJson(res, 200, { ok: true, runtimeStatus });
          return;
        }
        if (action === 'layer-meta' && req.method === 'POST') {
          if (!workspace.viewExists(viewId)) {
            sendJson(res, 404, { ok: false, error: `视图不存在：${viewId}` });
            return;
          }
          const body = await readBody(req);
          const layer = workspace.updateLayerMetadata(viewId, body);
          sendJson(res, 200, { ok: true, layer });
          return;
        }
        if (action === 'files' && req.method === 'GET') {
          const rel = url.searchParams.get('path') || '';
          if (!rel) {
            sendJson(res, 200, { ok: true, files: workspace.listViewFiles(viewId) });
            return;
          }
          const file = workspace.readViewFile(viewId, rel, {
            encoding: url.searchParams.get('encoding') === 'base64' ? 'base64' : undefined,
          });
          sendJson(res, 200, {
            ok: true,
            path: file.path,
            size: file.size,
            content: file.content,
          });
          return;
        }
        if (
          action === 'files' &&
          (req.method === 'PUT' || req.method === 'POST')
        ) {
          const body = await readBody(req);
          const result = workspace.writeViewFile(
            viewId,
            body.path,
            body.content ?? body.code ?? '',
            { encoding: body.encoding === 'base64' ? 'base64' : 'utf8' }
          );
          viteRuntime?.notifyChange(workspace.taskDir(viewId), result.path);
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
        if (action === 'outputs' && req.method === 'GET' && !extra) {
          sendJson(res, 200, { ok: true, outputs: workspace.listOutputs(viewId) });
          return;
        }
        if (action === 'outputs' && req.method === 'POST' && !extra) {
          const body = await readBody(req);
          const dataUrl = String(body.dataUrl || '');
          const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
          if (!match || !match[2]) throw new Error('outputs 需要 base64 dataUrl');
          const buffer = Buffer.from(match[3], 'base64');
          const written = workspace.writeOutput(viewId, body.name || `output-${Date.now()}`, buffer);
          sendJson(res, 200, { ok: true, output: written });
          return;
        }
        if (action === 'layers' && req.method === 'POST' && !extra) {
          const body = await readBody(req);
          const result = workspace.addLayer(viewId, body);
          sendJson(res, 200, { ok: true, ...result, state: workspace.state() });
          return;
        }
        if (action === 'layers' && req.method === 'PATCH' && extra) {
          const body = await readBody(req);
          const result = workspace.updateLayer(viewId, extra, body);
          sendJson(res, 200, { ok: true, ...result, state: workspace.state() });
          return;
        }
        if (action === 'layers' && req.method === 'DELETE' && extra) {
          const result = workspace.removeLayer(viewId, extra);
          sendJson(res, 200, { ok: true, ...result, state: workspace.state() });
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: `未找到接口：${req.method} ${url.pathname}` });
    } catch (err) {
      const status = Number(err?.statusCode) || 400;
      sendJson(res, status, { ok: false, error: err?.message || String(err) });
    }
  };
}
