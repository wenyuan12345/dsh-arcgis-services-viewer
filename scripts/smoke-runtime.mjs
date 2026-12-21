// Minimal Electron E2E smoke test for the Vite + full @arcgis/core runtime.
// Requires Electron to be available in an ancestor node_modules (e.g. the repo root).
import fs from 'node:fs';
import http from 'node:http';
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

const electronPath = resolveElectron();
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-arcgis-smoke-'));
const workspaceDir = path.join(tempDir, 'workspace');
const electronMain = path.join(tempDir, 'main.cjs');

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
    '  window.__paintSmoke = { rendererType: renderer.type, sceneMode: scene.mode };',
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
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const apiPort = server.address().port;

try {
  const runtimeUrl = await viteRuntime.viewUrl(workspace.taskDir(viewId));
  const origin = new URL(runtimeUrl).origin;
  const url = `${runtimeUrl}?mode=map&sr=3857`;

  fs.writeFileSync(
    electronMain,
    `const fs = require('fs');
const { app, BrowserWindow, nativeImage } = require('electron');
const url = ${JSON.stringify(url)};
const origin = ${JSON.stringify(origin)};
const paintPath = ${JSON.stringify(workspace.paintPath(viewId))};
app.whenReady().then(() => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { backgroundThrottling: false } });
  const external = [];
  const localRequests = [];
  win.webContents.session.webRequest.onCompleted({ urls: ['*://*/*'] }, (details) => {
    if (details.url.startsWith(origin + '/') || details.url.startsWith('http://127.0.0.1:${apiPort}/')) {
      localRequests.push(details.url);
    } else {
      external.push(details.url);
    }
  });
  let runSeq = 0;
  win.webContents.on('did-finish-load', async () => {
    const seq = ++runSeq;
    await new Promise((resolve) => setTimeout(resolve, 1800));
    if (seq !== runSeq) return;
    try {
      const out = await win.webContents.executeJavaScript(\`(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        window.__smokeEvents = [];
        window.addEventListener('geoview:scene', (event) => {
          window.__smokeEvents.push(event.detail);
        });
        for (let i = 0; i < 150 && !(window.__paintSmoke && window.__scene?.view?.ready); i += 1) await wait(300);
        const view = window.__scene && window.__scene.view;
        for (let i = 0; i < 30 && view?.extent; i += 1) {
          if (
            Math.abs(view.extent.ymin - 4000000) < 5000 &&
            Math.abs(view.extent.ymax - 5000000) < 5000
          ) {
            break;
          }
          await wait(300);
        }
        return {
          ready: Boolean(view && view.ready),
          extent: view && view.extent ? view.extent.toJSON() : null,
          paintSmoke: window.__paintSmoke || null,
        };
      })()\`);
      fs.writeFileSync(
        paintPath,
        [
          "import SimpleRenderer from '@arcgis/core/renderers/SimpleRenderer.js';",
          'export function paint(ctx) {',
          '  const scene = ctx.scene();',
          '  if (!scene || scene.mode !== "map" || !Array.isArray(scene.layers)) throw new Error("bad ctx.scene");',
          '  const renderer = new SimpleRenderer({ symbol: { type: "simple-marker", color: [0, 128, 255, 0.5] } });',
          '  ctx.log("smoke paint log hmr");',
          '  window.__paintSmoke = { rendererType: renderer.type, sceneMode: scene.mode, version: 2 };',
          '  return () => {};',
          '}',
        ].join('\\n'),
        'utf8'
      );
      out.hmr = await win.webContents.executeJavaScript(\`(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        for (let i = 0; i < 60 && window.__paintSmoke?.version !== 2; i += 1) await wait(250);
        for (let i = 0; i < 40 && !window.__smokeEvents.some((e) => e?.type === 'applied' && e.scene); i += 1) await wait(250);
        const applied = [...window.__smokeEvents].reverse().find((e) => e?.type === 'applied' && e.scene) || null;
        return {
          version: window.__paintSmoke?.version || 0,
          rendererType: window.__paintSmoke?.rendererType || null,
          appliedScene: applied ? applied.scene : null,
        };
      })()\`);
      out.screenshot = await win.webContents.executeJavaScript(\`(async () => {
        const call = (cmd, args) => new Promise((resolve) => {
          const id = 'smoke-' + cmd + '-' + Math.random().toString(36).slice(2);
          const onEvent = (event) => {
            const msg = event.detail;
            if (!msg || msg.type !== 'cmd-reply' || msg.id !== id) return;
            window.removeEventListener('geoview:scene', onEvent);
            resolve(msg);
          };
          window.addEventListener('geoview:scene', onEvent);
          window.postMessage({ source: 'dsh-arcgis-shell', type: 'cmd', id, cmd, args }, '*');
          setTimeout(() => {
            window.removeEventListener('geoview:scene', onEvent);
            resolve({ timeout: true });
          }, 30000);
        });
        const png = await call('takeScreenshot', { format: 'png' });
        const jpg = await call('takeScreenshot', { format: 'jpg', quality: 0.9 });
        return {
          pngOk: Boolean(png.ok),
          pngFormat: png.data?.format || null,
          pngBackground: png.data?.background || null,
          pngDataUrl: png.data?.dataUrl || '',
          pngError: png.error || null,
          jpgOk: Boolean(jpg.ok),
          jpgFormat: jpg.data?.format || null,
          jpgPrefix: String(jpg.data?.dataUrl || '').slice(0, 24),
          jpgError: jpg.error || null,
        };
      })()\`);
      const pngImage = out.screenshot.pngDataUrl
        ? nativeImage.createFromDataURL(out.screenshot.pngDataUrl)
        : null;
      if (pngImage) {
        const bitmap = pngImage.toBitmap();
        out.screenshot.pngSize = pngImage.getSize();
        out.screenshot.pngFirstPixel = [bitmap[0], bitmap[1], bitmap[2], bitmap[3]];
      }
      delete out.screenshot.pngDataUrl;
      out.localRequestCount = localRequests.length;
      out.externalRequests = external.slice(0, 5);
      console.log('SMOKE_RESULT=' + JSON.stringify(out));
    } catch (err) {
      console.log('SMOKE_ERROR=' + JSON.stringify({ message: err && err.message ? err.message : String(err) }));
    } finally {
      if (seq === runSeq) app.quit();
    }
  });
  win.loadURL(url);
  setTimeout(() => {
    console.error('SMOKE_TIMEOUT');
    app.quit();
  }, 60000);
});`,
    'utf8'
  );

  const output = await new Promise((resolve, reject) => {
    const child = spawn(electronPath, [electronMain], {
      cwd: root,
      env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Electron smoke test timed out'));
    }, 75000);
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
  if (!result.hmr || result.hmr.version !== 2) {
    throw new Error(`paint.js HMR 未生效：${JSON.stringify(result.hmr)}`);
  }
  if (!result.hmr.appliedScene || !Array.isArray(result.hmr.appliedScene.layers)) {
    throw new Error(`运行时 applied 事件未携带场景快照：${JSON.stringify(result.hmr)}`);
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
  console.log(
    `[smoke] vite runtime OK: ${result.localRequestCount} local requests, paint renderer=${result.paintSmoke.rendererType}, hmr v${result.hmr.version}, scene layers=${result.hmr.appliedScene.layers.length}, white screenshot=${result.screenshot.pngFirstPixel.join(',')}`
  );
} finally {
  await viteRuntime.stop().catch(() => {});
  server.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
