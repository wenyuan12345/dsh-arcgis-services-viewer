// Electron main process for the runtime E2E smoke test. Driven by
// scripts/smoke-runtime.mjs through SMOKE_* environment variables.
const fs = require('node:fs');
const { app, BrowserWindow, nativeImage, protocol } = require('electron');

const url = process.env.SMOKE_URL;
const origin = process.env.SMOKE_ORIGIN;
const paintPath = process.env.SMOKE_PAINT;
const viewId = process.env.SMOKE_VIEW_ID;
const apiBase = process.env.SMOKE_API;
const mockBase = process.env.SMOKE_MOCK;
const httpsMockBase = process.env.SMOKE_HTTPS_MOCK || '';
const apiPrefix = '/api/dsh-arcgis-services-viewer';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'dsh-app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

const PAINT_V2 = [
  "import SimpleRenderer from '@arcgis/core/renderers/SimpleRenderer.js';",
  'export function paint(ctx) {',
  '  const scene = ctx.scene();',
  '  if (!scene || scene.mode !== "map" || !Array.isArray(scene.layers)) throw new Error("bad ctx.scene");',
  '  const renderer = new SimpleRenderer({ symbol: { type: "simple-marker", color: [0, 128, 255, 0.5] } });',
  '  ctx.addTitleCard({ id: "smoke-title", eyebrow: "SMOKE", title: "Style Helper", subtitle: "overlay" });',
  '  ctx.addLegend({ id: "smoke-legend", title: "Layers", items: [{ label: "A", color: "#355c7d" }, { label: "B", color: "#c06c84", shape: "dot" }] });',
  '  ctx.log("smoke paint log hmr");',
  '  window.__paintRuns = (window.__paintRuns || 0) + 1;',
  '  window.__paintSmoke = { rendererType: renderer.type, sceneMode: scene.mode, version: 2, runs: window.__paintRuns };',
  '  return () => {};',
  '}',
].join('\n');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runEmbeddedDesktopOriginScenario() {
  const token = 'smoke-desktop-origin-token';
  const parentHtml = `<!doctype html>
<html><body style="margin:0">
<script>
const runtimeUrl = ${JSON.stringify(url)};
const httpsMockBase = ${JSON.stringify(httpsMockBase)};
const cmdToken = ${JSON.stringify(token)};
const runtimeOrigin = new URL(runtimeUrl).origin;
window.__desktopOrigin = window.location.origin;
window.__embeddedReady = null;
window.__embeddedReply = null;
window.__embeddedSyncReply = null;
window.__allMessages = [];
window.__frameLoaded = false;
const frame = document.createElement('iframe');
frame.style.width = '100%';
frame.style.height = '100vh';
frame.addEventListener('load', () => {
  window.__frameLoaded = true;
});
window.addEventListener('message', (event) => {
  window.__allMessages.push({ origin: event.origin, type: event.data && event.data.type });
  if (event.source !== frame.contentWindow) return;
  if (event.origin !== runtimeOrigin) return;
  const msg = event.data || {};
  if (msg.type === 'ready') {
    window.__embeddedReady = { type: msg.type };
    frame.contentWindow.postMessage(
      {
        source: 'dsh-arcgis-shell',
        type: 'cmd',
        id: 'embedded-check',
        cmd: 'getState',
        args: {},
        token: cmdToken,
      },
      runtimeOrigin
    );
  }
  if (msg.type === 'cmd-reply' && msg.id === 'embedded-check') {
    window.__embeddedReply = msg;
    if (msg.ok && httpsMockBase) {
      frame.contentWindow.postMessage(
        {
          source: 'dsh-arcgis-shell',
          type: 'cmd',
          id: 'embedded-sync',
          cmd: 'syncView',
          args: {
            view: {
              basemap: null,
              layers: [
                {
                  key: 'secure-layer',
                  id: 'secure-layer',
                  title: 'Secure Layer',
                  url: httpsMockBase + '/arcgis/rest/services/Secure/FeatureServer/0',
                  kind: 'feature',
                  visible: true,
                  zoom: false,
                },
                {
                  key: 'secure-map',
                  id: 'secure-map',
                  title: 'Secure Map',
                  url: httpsMockBase + '/arcgis/rest/services/SecureMap/MapServer',
                  kind: 'dynamic',
                  visible: true,
                  zoom: false,
                },
              ],
            },
            forceBasemap: false,
          },
          token: cmdToken,
        },
        runtimeOrigin
      );
    }
  }
  if (msg.type === 'cmd-reply' && msg.id === 'embedded-sync') {
    window.__embeddedSyncReply = msg;
  }
});
frame.src =
  runtimeUrl +
  '&parentOrigin=' +
  encodeURIComponent(window.location.origin) +
  '&cmdToken=' +
  encodeURIComponent(cmdToken);
document.body.appendChild(frame);
</script>
</body></html>`;

  const embeddedWin = new BrowserWindow({
    show: false,
    width: 900,
    height: 700,
    webPreferences: { backgroundThrottling: false },
  });
  const diagnostics = [];
  embeddedWin.webContents.on('console-message', (event, level, message) => {
    const text = typeof event?.message === 'string' ? event.message : message;
    diagnostics.push(String(text || ''));
  });
  embeddedWin.webContents.on('did-fail-load', (_event, code, description, failedUrl) => {
    diagnostics.push(`did-fail-load ${code} ${description} ${failedUrl}`);
  });
  try {
    await protocol.handle('dsh-app', (request) => {
      const pathname = new URL(request.url).pathname;
      if (pathname !== '/parent.html') {
        return new Response('Not found', { status: 404 });
      }
      return new Response(parentHtml, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    });
    await embeddedWin.loadURL('dsh-app://app/parent.html');
    const deadline = Date.now() + 12000;
    for (;;) {
      const state = await embeddedWin.webContents.executeJavaScript(`({
        origin: window.__desktopOrigin || '',
        ready: window.__embeddedReady || null,
        reply: window.__embeddedReply || null,
        syncReply: window.__embeddedSyncReply || null,
        frameLoaded: Boolean(window.__frameLoaded),
        allMessages: window.__allMessages || [],
      })`);
      if (state.ready && state.reply && state.syncReply) {
        const exportDeadline = Date.now() + 8000;
        while (Date.now() < exportDeadline) {
          const stats = await fetch(`${mockBase}/__stats`)
            .then((res) => (res.ok ? res.json() : null))
            .catch(() => null);
          if (stats?.secureMapExports > 0) return state;
          await sleep(150);
        }
        return state;
      }
      if (Date.now() > deadline) {
        const frames = embeddedWin.webContents.mainFrame.framesInSubtree || [];
        const frameStates = [];
        for (const frame of frames) {
          if (frame === embeddedWin.webContents.mainFrame) continue;
          try {
            frameStates.push(
              await frame.executeJavaScript(`({
                href: location.href,
                origin: location.origin,
                readyState: document.readyState,
                loadingText: document.getElementById('mapLoadingText')?.textContent || '',
                bootMarks: window.__bootMarks || null,
                hasScene: Boolean(window.__scene),
                postToDshApp: (() => {
                  try {
                    window.parent.postMessage({ type: 'diag-dsh-app' }, 'dsh-app://app');
                    return 'sent';
                  } catch (err) {
                    return err.name + ': ' + err.message;
                  }
                })(),
                postToWildcard: (() => {
                  try {
                    window.parent.postMessage({ type: 'diag-wildcard' }, '*');
                    return 'sent';
                  } catch (err) {
                    return err.name + ': ' + err.message;
                  }
                })(),
              })`)
            );
          } catch (err) {
            frameStates.push({ error: String(err?.message || err) });
          }
        }
        await sleep(500);
        state.allMessages = await embeddedWin.webContents.executeJavaScript(
          'window.__allMessages || []'
        );
        state.frameStates = frameStates;
        state.diagnostics = diagnostics;
        return state;
      }
      await sleep(150);
    }
  } finally {
    if (!embeddedWin.isDestroyed()) embeddedWin.destroy();
  }
}

async function runScenario(win) {
  const run = (code) => win.webContents.executeJavaScript(code, true);
  const waitFor = async (label, expression, timeoutMs = 20000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      let ok = false;
      try {
        ok = Boolean(await run(`Boolean((${expression}))`));
      } catch {
        ok = false;
      }
      if (ok) return;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await sleep(150);
    }
  };

  await run(`(() => {
    window.__smokeEvents = window.__smokeEvents || [];
    if (!window.__smokeListener) {
      window.__smokeListener = true;
      window.addEventListener('geoview:scene', (event) => window.__smokeEvents.push(event.detail));
    }
    window.__smokeCall = (cmd, args, timeoutMs) => new Promise((resolve) => {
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
        resolve({ timeout: true, error: 'command timeout' });
      }, timeoutMs || 60000);
    });
    return true;
  })()`);

  await waitFor(
    'initial paint ready',
    `window.__paintSmoke && window.__scene && window.__scene.view && window.__scene.view.ready`,
    45000
  );
  await waitFor(
    'saved extent restored',
    `(() => {
      const e = window.__scene && window.__scene.view && window.__scene.view.extent;
      return Boolean(e && Math.abs(e.ymin - 4000000) < 5000 && Math.abs(e.ymax - 5000000) < 5000);
    })()`,
    15000
  );
  const initial = await run(`(() => {
    const view = window.__scene && window.__scene.view;
    return {
      ready: Boolean(view && view.ready),
      extent: view && view.extent ? view.extent.toJSON() : null,
      paintSmoke: window.__paintSmoke || null,
      bootMarks: window.__bootMarks || {},
      proxyDebug: {
        basePath: window.__scene?.proxyBasePath || '',
        interceptors: (window.__scene?.esriConfig?.request?.interceptors || []).map((item) => ({
          urls: String(item.urls || ''),
          hasBefore: typeof item.before === 'function',
        })),
      },
    };
  })()`);

  // 1) Real file change -> Vite HMR -> paint re-applied with scene snapshot.
  fs.writeFileSync(paintPath, PAINT_V2, 'utf8');
  await waitFor(
    'paint HMR v2',
    `window.__paintSmoke && window.__paintSmoke.version === 2 && window.__paintSmoke.runs >= 2`,
    30000
  );
  await waitFor(
    'HMR applied event',
    `window.__smokeEvents.some((e) => e && e.type === 'applied' && e.scene)`,
    15000
  );
  const hmr = await run(`(() => {
    const applied = [...window.__smokeEvents].reverse().find((e) => e && e.type === 'applied' && e.scene) || null;
    const overlays = document.querySelector('.dsh-paint-overlays');
    return {
      version: (window.__paintSmoke && window.__paintSmoke.version) || 0,
      rendererType: (window.__paintSmoke && window.__paintSmoke.rendererType) || null,
      runs: (window.__paintSmoke && window.__paintSmoke.runs) || 0,
      appliedScene: applied ? applied.scene : null,
      overlayRoots: document.querySelectorAll('.dsh-paint-overlays').length,
      overlayCount: overlays ? overlays.children.length : 0,
      overlayText: overlays ? overlays.textContent || '' : '',
    };
  })()`);

  // 2) Quick export screenshots (PNG + JPG) through the runtime command channel.
  const screenshot = await run(`(async () => {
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
  })()`);
  const pngImage = screenshot.pngDataUrl
    ? nativeImage.createFromDataURL(screenshot.pngDataUrl)
    : null;
  if (pngImage) {
    const bitmap = pngImage.toBitmap();
    screenshot.pngSize = pngImage.getSize();
    screenshot.pngFirstPixel = [bitmap[0], bitmap[1], bitmap[2], bitmap[3]];
  }
  delete screenshot.pngDataUrl;

  // 3) Parallel multi-layer sync: delayed metadata responses finish in reverse
  // order, yet map order must follow the scene and the view zooms to the last
  // zoomable layer.
  const layerSpecs = [0, 1, 2].map((index) => ({
    key: `smoke-layer-${index}`,
    id: `smoke-layer-${index}`,
    title: `Layer ${'ABC'[index]}`,
    url: `${mockBase}/arcgis/rest/services/Points/FeatureServer/${index}`,
    kind: 'feature',
    visible: true,
    zoom: true,
    ...(index === 2
      ? {
          initialExtent: {
            xmin: 20000000,
            ymin: 2000000,
            xmax: 21000000,
            ymax: 3000000,
            spatialReference: { wkid: 3857 },
          },
        }
      : {}),
  }));
  // First sync two layers together (parallel metadata fetch); then add the
  // third layer in a later sync and verify the first two are reused.
  const firstReply = await run(
    `window.__smokeCall('syncView', ${JSON.stringify({
      view: { basemap: null, layers: layerSpecs.slice(0, 2) },
      forceBasemap: false,
    })}, 60000)`
  );
  if (!firstReply?.ok) {
    throw new Error(`首次 syncView 失败：${JSON.stringify(firstReply)}`);
  }
  try {
    await waitFor(
      'first two layers A,B',
      `(() => {
        const list = window.__scene && window.__scene.map ? window.__scene.map.layers.toArray() : [];
        return list.length === 2 && list[0].title === 'Layer A' && list[1].title === 'Layer B';
      })()`,
      15000
    );
  } catch (err) {
    const state = await run(`({
      layers: window.__scene.map.layers.toArray().map((l) => ({ id: l.id, title: l.title, loaded: l.loaded })),
    })`);
    throw new Error(`${err.message}; state=${JSON.stringify(state)}; reply=${JSON.stringify(firstReply)}`);
  }
  const syncReply = await run(
    `window.__smokeCall('syncView', ${JSON.stringify({
      view: { basemap: null, layers: layerSpecs },
      forceBasemap: false,
    })}, 60000)`
  );
  if (!syncReply?.ok) {
    throw new Error(`第二次 syncView 失败：${JSON.stringify(syncReply)}`);
  }

  try {
    await waitFor(
      'layer order A,B,C',
      `(() => {
        const list = window.__scene && window.__scene.map ? window.__scene.map.layers.toArray() : [];
        return list.length === 3 && list[0].title === 'Layer A' && list[1].title === 'Layer B' && list[2].title === 'Layer C';
      })()`,
      15000
    );
  } catch (err) {
    const state = await run(`(window.__scene.map.layers.toArray().map((l) => ({ id: l.id, title: l.title, loaded: l.loaded })))`);
    throw new Error(`${err.message}; layers=${JSON.stringify(state)}; reply=${JSON.stringify(syncReply)}`);
  }
  await waitFor(
    'zoom to last layer C',
    `(() => {
      const e = window.__scene && window.__scene.view && window.__scene.view.extent;
      if (!e) return false;
      const cx = (e.xmin + e.xmax) / 2;
      const cy = (e.ymin + e.ymax) / 2;
      return Math.abs(cx - 20500000) < 100000 && Math.abs(cy - 2500000) < 100000;
    })()`,
    20000
  );
  const layersState = await run(`(() => {
    const list = window.__scene.map.layers.toArray().map((layer) => ({
      title: layer.title,
      loaded: Boolean(layer.loaded),
      type: layer.type,
    }));
    const e = window.__scene.view.extent;
    return {
      order: list.map((layer) => layer.title),
      layers: list,
      center: e ? { x: (e.xmin + e.xmax) / 2, y: (e.ymin + e.ymax) / 2 } : null,
    };
  })()`);
  const sceneReply = await run(`window.__smokeCall('getScene', {}, 10000)`);
  const sceneIds = Array.isArray(sceneReply.data?.layers)
    ? sceneReply.data.layers.map((layer) => layer.id)
    : [];

  // 4) Non-JS asset write through the Host API must trigger an immediate paint
  // reapply via the paint.js HMR boundary (reloadTargetForWrite).
  const before = await run(`({
    runs: window.__paintRuns || 0,
    applied: window.__smokeEvents.filter((e) => e && e.type === 'applied').length,
  })`);
  const putRes = await fetch(
    `${apiBase}${apiPrefix}/views/${encodeURIComponent(viewId)}/files`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'assets/smoke-note.txt', content: 'asset refresh' }),
    }
  );
  const putJson = await putRes.json().catch(() => ({}));
  await waitFor(
    'asset-triggered paint rerun',
    `(window.__paintRuns || 0) > ${before.runs}`,
    20000
  );
  await waitFor(
    'asset-triggered applied event',
    `window.__smokeEvents.filter((e) => e && e.type === 'applied').length > ${before.applied}`,
    10000
  );
  const after = await run(`({
    runs: window.__paintRuns || 0,
    applied: window.__smokeEvents.filter((e) => e && e.type === 'applied').length,
    overlayRoots: document.querySelectorAll('.dsh-paint-overlays').length,
    overlayCount: document.querySelectorAll('.dsh-paint-overlays > *').length,
  })`);
  const assetRefresh = {
    ok: Boolean(putJson.ok),
    status: putRes.status,
    runsBefore: before.runs,
    runsAfter: after.runs,
    appliedBefore: before.applied,
    appliedAfter: after.applied,
    overlayRootsAfter: after.overlayRoots,
    overlayCountAfter: after.overlayCount,
  };
  const loaderGone = await run(`document.getElementById('mapLoading') === null`);
  const embeddedDesktop = await runEmbeddedDesktopOriginScenario();

  return {
    ready: initial.ready,
    extent: initial.extent,
    paintSmoke: initial.paintSmoke,
    bootMarks: initial.bootMarks,
    proxyDebug: initial.proxyDebug,
    loaderGone,
    embeddedDesktop,
    hmr,
    screenshot,
    layers: {
      replyOk: Boolean(firstReply.ok && syncReply.ok),
      replyError: firstReply.error || syncReply.error || null,
      order: layersState.order,
      layers: layersState.layers,
      center: layersState.center,
      sceneIds,
    },
    assetRefresh,
  };
}

app.whenReady().then(() => {
  const win = new BrowserWindow({
    show: false,
    width: 1000,
    height: 700,
    webPreferences: { backgroundThrottling: false },
  });
  const external = [];
  const localRequests = [];
  win.webContents.session.webRequest.onCompleted({ urls: ['*://*/*'] }, (details) => {
    const target = details.url || '';
    if (
      target.startsWith(`${origin}/`) ||
      target.startsWith(`${apiBase}/`) ||
      target.startsWith(`${mockBase}/`)
    ) {
      localRequests.push(target);
    } else {
      external.push(target);
    }
  });
  let runSeq = 0;
  win.webContents.on('did-finish-load', async () => {
    const seq = ++runSeq;
    await sleep(1600);
    if (seq !== runSeq) return;
    try {
      const out = await runScenario(win);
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
  }, 90000);
});
