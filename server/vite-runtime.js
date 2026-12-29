// Local Vite runtime for the DSH ArcGIS viewer plugin.
// Serves workspace views with the full local @arcgis/core package and HMR,
// while keeping the plugin HTTP API on the DSH host server.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { ARCGIS_PROXY_PREFIX, createArcgisProxy } from './arcgis-proxy.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.wasm': 'application/wasm',
  '.pbf': 'application/x-protobuf',
  '.txt': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const toPosix = (value) => String(value || '').replace(/\\/g, '/');

// JS/ESM helper modules are hot-reloaded directly; assets and other files are
// not Vite modules, so nudge the paint.js entry to re-apply the view promptly.
export function reloadTargetForWrite(relPath) {
  const rel = toPosix(relPath).replace(/^\/+/, '');
  return /^src\/.*\.(?:m?js)$/i.test(rel) ? rel : 'src/paint.js';
}

function resolvePackageRoot(name, fromFile) {
  const require = createRequire(fromFile);
  const candidates = [
    `${name}/package.json`,
    `${name}/WebMap.js`,
    `${name}/index.js`,
    name,
  ];
  for (const candidate of candidates) {
    try {
      const resolved = require.resolve(candidate);
      let dir = path.dirname(resolved);
      for (let i = 0; i < 8; i += 1) {
        const pkgFile = path.join(dir, 'package.json');
        if (fs.existsSync(pkgFile)) {
          try {
            const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
            if (pkg?.name === name) return dir;
          } catch {
            /* keep walking up */
          }
        }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    } catch {
      /* try next candidate */
    }
  }
  throw new Error(`无法定位依赖包：${name}`);
}

const COMMON_ARCGIS_ENTRIES = [
  '@arcgis/core/Color.js',
  '@arcgis/core/geometry/geometryEngine.js',
  '@arcgis/core/layers/support/LabelClass.js',
  '@arcgis/core/renderers/ClassBreaksRenderer.js',
  '@arcgis/core/renderers/SimpleRenderer.js',
  '@arcgis/core/renderers/UniqueValueRenderer.js',
  '@arcgis/core/symbols/ExtrudeSymbol3DLayer.js',
  '@arcgis/core/symbols/FillSymbol3DLayer.js',
  '@arcgis/core/symbols/IconSymbol3DLayer.js',
  '@arcgis/core/symbols/LineSymbol3D.js',
  '@arcgis/core/symbols/LineSymbol3DLayer.js',
  '@arcgis/core/symbols/MeshSymbol3D.js',
  '@arcgis/core/symbols/PointSymbol3D.js',
  '@arcgis/core/symbols/PolygonSymbol3D.js',
  '@arcgis/core/symbols/SimpleFillSymbol.js',
  '@arcgis/core/symbols/SimpleLineSymbol.js',
  '@arcgis/core/symbols/SimpleMarkerSymbol.js',
  '@arcgis/core/symbols/TextSymbol.js',
];

function scanArcgisEntries(templateDir) {
  const found = new Set();
  const pattern =
    /(?:from|import)\s*\(\s*['"](@arcgis\/core\/[^'"]+)['"]|from\s+['"](@arcgis\/core\/[^'"]+)['"]/g;
  let text = '';
  try {
    text = fs.readFileSync(path.join(templateDir, 'runtime', 'core.js'), 'utf8');
  } catch {
    return [];
  }
  let match;
  while ((match = pattern.exec(text)) !== null) {
    found.add(match[1] || match[2]);
  }
  return [...found].sort();
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function findNodeModulesDir(startDir, deps) {
  let dir = path.resolve(startDir);
  for (;;) {
    const nodeModules = path.join(dir, 'node_modules');
    if (deps.every((name) => fs.existsSync(path.join(nodeModules, ...name.split('/'))))) {
      return nodeModules;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(path.resolve(startDir), 'node_modules');
}

function ensureNodeModulesLink(baseDir, targetDir) {
  const link = path.join(baseDir, 'node_modules');
  const target = path.resolve(targetDir);
  try {
    const stat = fs.lstatSync(link);
    if (!stat.isSymbolicLink()) return;
    let current = '';
    try {
      current = path.resolve(baseDir, fs.readlinkSync(link).replace(/^\\\\\?\\/, ''));
    } catch {
      current = '';
    }
    if (current === target) return;
    fs.unlinkSync(link);
  } catch {
    /* link does not exist yet */
  }
  if (!fs.existsSync(target)) {
    console.warn('[dsh-arcgis] 找不到运行时依赖目录:', target);
    return;
  }
  try {
    fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (err) {
    console.warn('[dsh-arcgis] 无法创建运行时依赖链接:', err?.message || err);
  }
}

function copyFileIfChanged(source, target) {
  const sourceBuffer = fs.readFileSync(source);
  try {
    const targetBuffer = fs.readFileSync(target);
    if (sourceBuffer.equals(targetBuffer)) return false;
  } catch {
    /* target missing */
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, sourceBuffer);
  return true;
}

function copyTemplateTree(templateDir, viewDir) {
  const walk = (dir, prefix = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? path.join(prefix, entry.name) : entry.name;
      const from = path.join(dir, entry.name);
      const to = path.join(viewDir, rel);
      if (entry.isDirectory()) walk(from, rel);
      else if (entry.isFile()) copyFileIfChanged(from, to);
    }
  };
  walk(templateDir);
}

function sendFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME_TYPES[ext] || 'application/octet-stream',
    'cache-control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}

export class ViteRuntimeManager {
  constructor({
    baseDir,
    pluginDir,
    templateDir,
    portalAuthProvider = null,
    viewerConfigProvider = null,
  }) {
    this.baseDir = path.resolve(baseDir);
    this.pluginDir = path.resolve(pluginDir);
    this.templateDir = path.resolve(templateDir);
    this.portalAuthProvider = portalAuthProvider;
    this.viewerConfigProvider = viewerConfigProvider;
    this.server = null;
    this.baseUrl = '';
    this.startPromise = null;
    this.ensuredViews = new Set();
    this.warmedViews = new Set();
    this.prewarmPromises = new Map();
    this.apiHandler = null;
    this.arcgisProxy = null;
  }

  ensureViewRuntime(viewDir) {
    const dir = path.resolve(viewDir);
    if (this.ensuredViews.has(dir)) return;
    if (!fs.existsSync(dir)) throw new Error(`视图目录不存在：${dir}`);
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    copyTemplateTree(this.templateDir, dir);
    this.ensuredViews.add(dir);
  }

  async ensureServer() {
    if (this.server && this.baseUrl) return this.baseUrl;
    if (!this.startPromise) {
      this.startPromise = this._start().catch((err) => {
        this.startPromise = null;
        throw err;
      });
    }
    return this.startPromise;
  }

  async _start() {
    fs.mkdirSync(this.baseDir, { recursive: true });
    const nodeModulesDir = findNodeModulesDir(this.pluginDir, ['@arcgis/core', 'vite']);
    ensureNodeModulesLink(this.baseDir, nodeModulesDir);
    const arcgisRoot = resolvePackageRoot('@arcgis/core', path.join(this.pluginDir, 'package.json'));
    const assetsRoot = path.join(arcgisRoot, 'assets');
    const cacheDir = path.join(this.baseDir, '.vite-cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    const entries = [...new Set([...scanArcgisEntries(this.templateDir), ...COMMON_ARCGIS_ENTRIES])].sort();
    const port = await findFreePort();
    const manager = this;
    const allow = [
      toPosix(this.baseDir),
      toPosix(this.pluginDir),
      toPosix(nodeModulesDir),
      toPosix(arcgisRoot),
    ];
    try {
      allow.push(toPosix(fs.realpathSync(nodeModulesDir)));
    } catch {
      /* ignore */
    }
    const server = await createServer({
      configFile: false,
      root: this.baseDir,
      appType: 'spa',
      publicDir: false,
      cacheDir,
      clearScreen: false,
      define: {
        'globalThis.__GEOVIEW_EXPORT_BUILD__': 'false',
      },
      optimizeDeps: {
        include: entries,
      },
      server: {
        host: '127.0.0.1',
        port,
        strictPort: false,
        hmr: { overlay: false },
        fs: { allow },
        watch: {
          ignored: [
            '**/.vite-cache/**',
            '**/outputs/**',
            '**/node_modules/**',
            '**/scene.json',
            '**/scene.json.bak',
            '**/view.json',
            '**/view.json.bak',
            '**/runtime-status.json',
            '**/portal-item.json',
            '**/portal-item.json.bak',
            '**/config.json',
            '**/config.json.bak',
            '**/*.tmp-*',
          ],
        },
      },
      plugins: [
        {
          name: 'dsh-arcgis-vite-runtime',
          configureServer(vite) {
            vite.middlewares.use(async (req, res, next) => {
              let pathname = '';
              try {
                pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
              } catch {
                next();
                return;
              }
              if (pathname.startsWith(ARCGIS_PROXY_PREFIX)) {
                if (manager.arcgisProxy && (await manager.arcgisProxy.handle(req, res))) {
                  return;
                }
                res.statusCode = 403;
                res.end('Forbidden');
                return;
              }
              if (
                /(?:^|\/)(?:config\.json(?:\.bak)?|state\.json(?:\.bak)?|runtime-status\.json)(?:$|\/)/i.test(
                  pathname
                ) ||
                /\/\.dsh-arcgis-services-viewer\/(?:config\.json|sessions\/[^/]+\/state\.json)/i.test(
                  pathname
                )
              ) {
                res.statusCode = 404;
                res.end('Not found');
                return;
              }
              if (pathname.startsWith('/api/dsh-arcgis-services-viewer')) {
                if (typeof manager.apiHandler === 'function') {
                  await manager.apiHandler(req, res);
                } else {
                  res.statusCode = 503;
                  res.end(JSON.stringify({ ok: false, error: '插件 API 尚未就绪' }));
                }
                return;
              }
              if (pathname === '/portal.json') {
                let auth = null;
                try {
                  auth = manager.portalAuthProvider ? await manager.portalAuthProvider() : null;
                } catch {
                  auth = null;
                }
                res.writeHead(200, {
                  'content-type': 'application/json; charset=utf-8',
                  'cache-control': 'no-store',
                });
                res.end(JSON.stringify(auth || {}));
                return;
              }
              if (pathname === '/viewer-config.json') {
                let cfg = null;
                try {
                  cfg = manager.viewerConfigProvider ? await manager.viewerConfigProvider() : null;
                } catch {
                  cfg = null;
                }
                res.writeHead(200, {
                  'content-type': 'application/json; charset=utf-8',
                  'cache-control': 'no-store',
                });
                res.end(
                  JSON.stringify({
                    ...(cfg || {}),
                    ...(manager.arcgisProxy
                      ? { arcgisProxy: { basePath: manager.arcgisProxy.basePath } }
                      : {}),
                  })
                );
                return;
              }
              if (pathname.startsWith('/assets/')) {
                const rel = pathname.slice('/assets/'.length);
                const abs = path.resolve(assetsRoot, rel);
                if (abs !== assetsRoot && !abs.startsWith(`${assetsRoot}${path.sep}`)) {
                  res.statusCode = 403;
                  res.end('Forbidden');
                  return;
                }
                if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
                  sendFile(res, abs);
                  return;
                }
                res.statusCode = 404;
                res.end('Not found');
                return;
              }
              next();
            });
          },
        },
      ],
    });
    const proxy = createArcgisProxy();
    try {
      await server.listen();
    } catch (err) {
      proxy.close();
      throw err;
    }
    this.arcgisProxy = proxy;
    const url =
      server.resolvedUrls?.local?.[0] || `http://127.0.0.1:${server.config.server.port}/`;
    this.server = server;
    this.baseUrl = url.replace(/\/$/, '');
    return this.baseUrl;
  }

  async viewUrl(viewDir) {
    const base = await this.ensureServer();
    // Vite can discover/optimize dependencies after listen() resolves. If the
    // iframe loads before that settles, Vite full-reloads the page once the
    // browserHash changes, leaving the user staring at a blank map. Wait for
    // the client optimizer to settle before exposing a URL to the shell.
    await this.waitForOptimizeDeps();
    this.ensureViewRuntime(viewDir);
    const rel = toPosix(path.relative(this.baseDir, path.resolve(viewDir)));
    if (!rel || rel.startsWith('..')) {
      throw new Error('视图目录不在运行时工作空间内');
    }
    const encoded = rel
      .split('/')
      .filter(Boolean)
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${base}/${encoded}/`;
  }

  async waitForOptimizeDeps(timeoutMs = 20_000) {
    const environment = this.server?.environments?.client;
    const optimizer = environment?.depsOptimizer;
    if (!optimizer) return;
    const deadline = Date.now() + timeoutMs;
    try {
      if (optimizer.initState === 'idle' && typeof optimizer.init === 'function') {
        await optimizer.init();
      }
    } catch {
      return;
    }
    while (Date.now() < deadline) {
      try {
        if (optimizer.scanProcessing) {
          await Promise.race([
            optimizer.scanProcessing.catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 120)),
          ]);
          continue;
        }
        const pending = [
          ...new Set(
            Object.values(optimizer.metadata?.discovered || {})
              .map((entry) => entry?.processing)
              .filter(Boolean)
          ),
        ];
        if (pending.length) {
          await Promise.race([
            Promise.allSettled(pending),
            new Promise((resolve) => setTimeout(resolve, 120)),
          ]);
          continue;
        }
        // Give a just-scheduled rerun a chance to publish its batch.
        await new Promise((resolve) => setTimeout(resolve, 40));
        const after = Object.values(optimizer.metadata?.discovered || {}).some(
          (entry) => entry?.processing
        );
        if (!after && !optimizer.scanProcessing) return;
      } catch {
        return;
      }
    }
  }

  // Start Vite and pre-transform the runtime entry + paint.js in the background
  // so the first time the panel opens most transform/optimize work is already
  // done. Safe to call repeatedly and concurrently.
  prewarm(viewDir) {
    const dir = path.resolve(viewDir);
    if (this.warmedViews.has(dir)) return Promise.resolve(true);
    const existing = this.prewarmPromises.get(dir);
    if (existing) return existing;
    const task = this._prewarm(dir)
      .catch(() => false)
      .then((ok) => {
        if (ok) this.warmedViews.add(dir);
        return ok;
      })
      .finally(() => {
        this.prewarmPromises.delete(dir);
      });
    this.prewarmPromises.set(dir, task);
    return task;
  }

  async _prewarm(viewDir) {
    const viewUrl = await this.viewUrl(viewDir);
    const server = this.server;
    if (!server || typeof server.warmupRequest !== 'function') return false;
    const base = this.baseUrl.replace(/\/$/, '');
    if (!viewUrl.startsWith(`${base}/`)) return false;
    const rel = viewUrl.slice(base.length).replace(/^\/+/, '');
    if (!rel) return false;
    await server.warmupRequest(`/${rel}runtime/core.js`);
    await server.warmupRequest(`/${rel}src/paint.js`);
    await this.waitForOptimizeDeps();
    return true;
  }

  notifyChange(viewDir, relPath = 'src/paint.js') {
    if (!this.server?.watcher) return false;
    try {
      const abs = path.resolve(viewDir, relPath);
      this.server.watcher.emit('change', abs.replace(/\\/g, '/'));
      return true;
    } catch {
      return false;
    }
  }

  releaseView(viewDir) {
    this.server?.watcher &&
      (() => {
        const dir = path.resolve(viewDir);
        try {
          for (const key of this.server.watcher._closers?.keys?.() || []) {
            const value = String(key);
            if (value === dir || value.startsWith(`${dir}${path.sep}`)) {
              try {
                this.server.watcher.unwatch(value);
              } catch {
                /* ignore */
              }
            }
          }
          this.server.watcher.unwatch(dir);
        } catch {
          /* best effort */
        }
        this.ensuredViews.delete(dir);
        this.warmedViews.delete(dir);
        this.prewarmPromises.delete(dir);
      })();
  }

  async stop() {
    const server = this.server;
    const proxy = this.arcgisProxy;
    this.server = null;
    this.arcgisProxy = null;
    this.baseUrl = '';
    this.startPromise = null;
    this.warmedViews.clear();
    this.prewarmPromises.clear();
    proxy?.close();
    if (!server) return;
    try {
      await server.close();
    } catch (err) {
      console.warn('[dsh-arcgis] 关闭 Vite 运行时失败:', err?.message || err);
    }
  }
}
