// Resolve ArcGIS module paths under the locally installed @arcgis/core package.
// Agents use this instead of grepping node_modules or reading type declarations.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const SKIP_DIRS = new Set(['assets', 'chunks', 'libs']);

function resolveSdkRoot() {
  try {
    const require = createRequire(import.meta.url);
    return path.dirname(require.resolve('@arcgis/core/package.json'));
  } catch {
    let dir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
    for (;;) {
      const candidate = path.join(dir, 'node_modules', '@arcgis', 'core');
      if (fs.existsSync(candidate)) return candidate;
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return '';
  }
}

let cachedIndex = null;
let cachedRoot = '';

function buildClassIndex() {
  if (cachedIndex) return cachedIndex;
  const root = resolveSdkRoot();
  const index = new Map();
  if (!root) {
    cachedIndex = index;
    cachedRoot = '';
    return index;
  }
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(abs);
        continue;
      }
      if (!entry.name.endsWith('.js')) continue;
      const name = entry.name.slice(0, -3);
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      const modulePath = `@arcgis/core/${rel}`;
      if (!index.has(name)) index.set(name, []);
      index.get(name).push(modulePath);
    }
  };
  walk(root);
  cachedRoot = root;
  cachedIndex = index;
  return index;
}

function uniqueSorted(paths) {
  return [...new Set(paths)].sort(
    (a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)
  );
}

function importLine(name, modulePath) {
  if (/^[A-Z]/.test(name)) {
    return `import ${name} from '${modulePath}';`;
  }
  return `import * as ${name} from '${modulePath}';`;
}

export function findArcgisClass(name) {
  const query = String(name || '').trim();
  if (!query) {
    return { ok: false, name: '', matches: [], message: 'name 不能为空' };
  }
  const index = buildClassIndex();
  if (!index.size) {
    return {
      ok: false,
      name: query,
      matches: [],
      message: '找不到本地 @arcgis/core 依赖，请确认插件依赖已安装',
    };
  }

  const exact = uniqueSorted(index.get(query) || []);
  if (exact.length) {
    const first = exact[0];
    const lines = [importLine(query, first), ...exact.slice(1).map((item) => `- ${item}`)];
    return {
      ok: true,
      name: query,
      path: first,
      matches: exact,
      message: lines.join('\n'),
    };
  }

  const lower = query.toLowerCase();
  const fuzzy = uniqueSorted(
    [...index.entries()]
      .filter(([key]) => key.toLowerCase().includes(lower))
      .flatMap(([, paths]) => paths)
  ).slice(0, 20);
  if (!fuzzy.length) {
    return {
      ok: false,
      name: query,
      matches: [],
      message: `没有找到与「${query}」匹配的 @arcgis/core 模块，请换一个类名或关键词（例如 SimpleRenderer、SimpleFillSymbol、LabelClass、TextSymbol）。`,
    };
  }
  return {
    ok: true,
    name: query,
    path: fuzzy[0],
    matches: fuzzy,
    message: `没有精确匹配「${query}」，相近模块：\n${fuzzy.map((item) => `- ${item}`).join('\n')}`,
  };
}

export function arcgisSdkVersion() {
  try {
    const require = createRequire(import.meta.url);
    return JSON.parse(fs.readFileSync(require.resolve('@arcgis/core/package.json'), 'utf8'))
      .version;
  } catch {
    try {
      if (cachedRoot) {
        return JSON.parse(fs.readFileSync(path.join(cachedRoot, 'package.json'), 'utf8')).version;
      }
    } catch {
      /* ignore */
    }
    return '';
  }
}
