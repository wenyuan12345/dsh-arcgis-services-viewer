import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ViteRuntimeManager, reloadTargetForWrite } from '../server/vite-runtime.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('vite-runtime: prewarm 并发去重并缓存已预热的视图', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-vite-prewarm-'));
  const baseDir = path.join(tmp, '.dsh-arcgis-services-viewer');
  const viewDir = path.join(baseDir, 'views', 'view_test');
  fs.mkdirSync(path.join(viewDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(viewDir, 'src', 'paint.js'), 'export function paint() {}\n');
  const manager = new ViteRuntimeManager({
    baseDir,
    pluginDir: ROOT,
    templateDir: path.join(ROOT, 'runtime-template'),
  });
  const calls = [];
  manager.server = {
    warmupRequest: async (url) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      calls.push(url);
    },
  };
  manager.baseUrl = 'http://127.0.0.1:4321';
  manager.viewUrl = async () => 'http://127.0.0.1:4321/views/view_test/';
  try {
    const [first, second] = await Promise.all([
      manager.prewarm(viewDir),
      manager.prewarm(viewDir),
    ]);
    assert.equal(first, true);
    assert.equal(second, true);
    assert.deepEqual(calls, [
      '/views/view_test/runtime/core.js',
      '/views/view_test/src/paint.js',
    ]);
    // Cached after a successful warmup.
    assert.equal(await manager.prewarm(viewDir), true);
    assert.equal(calls.length, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('vite-runtime: 非 JS 资源写入通过刷新 paint.js 触发即时重应用', () => {
  assert.equal(reloadTargetForWrite('src/paint.js'), 'src/paint.js');
  assert.equal(reloadTargetForWrite('src/helpers.js'), 'src/helpers.js');
  assert.equal(reloadTargetForWrite('src\\utils\\format.mjs'), 'src/utils/format.mjs');
  assert.equal(reloadTargetForWrite('src/data.json'), 'src/paint.js');
  assert.equal(reloadTargetForWrite('assets/logo.png'), 'src/paint.js');
  assert.equal(reloadTargetForWrite('/assets/icon.svg'), 'src/paint.js');
});
