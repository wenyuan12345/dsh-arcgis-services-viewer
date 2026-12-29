import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import portal from '../server/portal.cjs';
import arcgis from '../server/arcgis.cjs';
import { PluginConfig } from '../server/config.js';
import { portalAuthForRuntime, searchPortal } from '../server/portal-service.js';

async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

test('portal: 底图库并发去重、短时缓存与查询词转义', async () => {
  const requests = { total: 0, self: 0, groups: 0, search: 0, data: 0 };
  let lastSearchQ = '';
  const mock = await startServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    requests.total += 1;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    if (url.pathname === '/portal/sharing/rest/portals/self') {
      requests.self += 1;
      res.end(
        JSON.stringify({
          defaultBasemap: null,
          basemapGalleryGroupQuery: 'title:"Basemaps"',
        })
      );
      return;
    }
    if (url.pathname === '/portal/sharing/rest/community/groups') {
      requests.groups += 1;
      res.end(JSON.stringify({ results: [{ id: 'grp1' }] }));
      return;
    }
    if (url.pathname === '/portal/sharing/rest/search') {
      requests.search += 1;
      lastSearchQ = String(url.searchParams.get('q') || '');
      res.end(
        JSON.stringify({
          results: [
            { id: 'wm1', type: 'Web Map', title: 'Basemap One' },
            { id: 'wm2', type: 'Web Map', title: 'Basemap Two' },
            { id: 'fs1', type: 'Feature Service', title: 'Not a basemap' },
          ],
        })
      );
      return;
    }
    if (url.pathname === '/portal/sharing/rest/content/items/wm1/data') {
      requests.data += 1;
      res.end(
        JSON.stringify({
          baseMap: { baseMapLayers: [{ url: 'https://tiles.example/one' }] },
          spatialReference: { wkid: 3857 },
        })
      );
      return;
    }
    if (url.pathname === '/portal/sharing/rest/content/items/wm2/data') {
      requests.data += 1;
      res.end(
        JSON.stringify({
          baseMap: { baseMapLayers: [{ url: 'https://tiles.example/two' }] },
          spatialReference: { wkid: 3857 },
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  try {
    const source = { url: `${mock.base}/portal`, token: 'token-a' };
    const [first, second] = await Promise.all([
      portal.basemaps(source),
      portal.basemaps(source),
    ]);
    assert.deepEqual(first.map((item) => item.id), ['wm1', 'wm2']);
    assert.equal(first[0].baseMapLayers[0].url, 'https://tiles.example/one');
    assert.equal(first[1].baseMapLayers[0].url, 'https://tiles.example/two');
    assert.equal(second, first);
    assert.equal(requests.self, 1);
    assert.equal(requests.groups, 1);
    assert.equal(requests.search, 1);
    assert.equal(requests.data, 2);

    // Same portal + account hits the short-lived cache even if the token changed.
    const totalBeforeCached = requests.total;
    const cached = await portal.basemaps({
      url: `${mock.base}/portal/`,
      token: 'token-b',
    });
    assert.equal(cached, first);
    assert.equal(requests.total, totalBeforeCached);

    // Quotes and backslashes in the search query must be escaped inside Lucene.
    lastSearchQ = '';
    await portal.searchItems(source, { query: 'a"b\\c', types: ['Web Map'] });
    assert.equal(
      lastSearchQ,
      '(type:"Web Map") AND (title:"a\\"b\\\\c" OR tags:"a\\"b\\\\c")'
    );
  } finally {
    await closeServer(mock.server);
  }
});

test('portal: 可选底图查询支持短超时并缓存失败，避免重复阻塞', async () => {
  let requests = 0;
  const mock = await startServer((_req, res) => {
    requests += 1;
    const timer = setTimeout(() => {
      if (res.destroyed || res.writableEnded) return;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ defaultBasemap: null }));
    }, 500);
    timer.unref?.();
  });
  try {
    const source = { url: `${mock.base}/portal`, token: 'token' };
    const startedAt = Date.now();
    await assert.rejects(() => portal.basemaps(source, { timeoutMs: 80 }), /超时/);
    assert.ok(Date.now() - startedAt < 400, '首次查询应在短超时内返回');
    const requestsAfterFirst = requests;
    const cachedAt = Date.now();
    await assert.rejects(() => portal.basemaps(source, { timeoutMs: 80 }), /超时/);
    assert.ok(Date.now() - cachedAt < 60, '失败缓存的第二次调用应立即返回');
    assert.equal(requests, requestsAfterFirst, '失败缓存期间不应重新请求 Portal');
  } finally {
    mock.server.closeAllConnections?.();
    await closeServer(mock.server);
  }
});

test('portal: 运行时认证在 Portal 无响应时快速返回不可用', async () => {
  let connections = 0;
  const mock = await startServer((_req, res) => {
    connections += 1;
    const timer = setTimeout(() => {
      if (res.destroyed || res.writableEnded) return;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ token: 'late-token' }));
    }, 3000);
    timer.unref?.();
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-portal-auth-'));
  try {
    const config = new PluginConfig({ rootDir: dir });
    const profile = config.upsertPortal({
      url: `${mock.base}/portal`,
      username: 'tester',
      password: 'secret',
    });
    config.updatePortal(profile.id, { signedIn: true });
    const startedAt = Date.now();
    const auth = await portalAuthForRuntime(config, { timeoutMs: 500 });
    assert.equal(auth.url, `${mock.base}/portal`);
    assert.equal(auth.token, '');
    assert.equal(auth.unavailable, true);
    assert.ok(Date.now() - startedAt < 1800, '运行时认证不应等待 Portal 30 秒超时');
    assert.ok(connections >= 1);
  } finally {
    mock.server.closeAllConnections?.();
    await closeServer(mock.server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('arcgis: 服务目录缓存有容量上限，过期来源不会无限增长', async () => {
  let requests = 0;
  const mock = await startServer((req, res) => {
    requests += 1;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ folders: [], services: [] }));
  });
  try {
    for (let index = 0; index < 130; index += 1) {
      await arcgis.listServices({ url: `${mock.base}/s${index}`, token: '' }, '');
    }
    assert.equal(requests, 130);
    // The oldest entry was evicted once the 128-entry limit was exceeded.
    await arcgis.listServices({ url: `${mock.base}/s0`, token: '' }, '');
    assert.equal(requests, 131);
    // The newest entry is still cached.
    await arcgis.listServices({ url: `${mock.base}/s129`, token: '' }, '');
    assert.equal(requests, 131);
  } finally {
    await closeServer(mock.server);
  }
});

test('portal: 搜索分页返回 total/nextStart 并支持 start 翻页', async () => {
  let lastQuery = {};
  const mock = await startServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    if (url.pathname !== '/portal/sharing/rest/search') {
      res.statusCode = 404;
      res.end('{}');
      return;
    }
    lastQuery = Object.fromEntries(url.searchParams.entries());
    const start = Number(url.searchParams.get('start') || 1);
    const makeItem = (id, title) => ({
      id,
      title,
      type: 'Map Service',
      url: `https://example.test/${id}/MapServer`,
    });
    if (start <= 1) {
      res.end(
        JSON.stringify({
          total: 3,
          start: 1,
          num: 2,
          nextStart: 3,
          results: [makeItem('a', 'Service A'), makeItem('b', 'Service B')],
        })
      );
      return;
    }
    res.end(
      JSON.stringify({
        total: 3,
        start,
        num: 2,
        nextStart: -1,
        results: [makeItem('c', 'Service C')],
      })
    );
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-portal-page-'));
  try {
    const source = { url: `${mock.base}/portal`, token: 'token' };
    const first = await portal.searchItemsPage(source, {
      query: '',
      types: ['Map Service'],
      num: 2,
      start: 1,
    });
    assert.equal(lastQuery.start, '1');
    assert.equal(lastQuery.num, '2');
    assert.equal(first.total, 3);
    assert.equal(first.items.length, 2);
    assert.equal(first.nextStart, 3);
    assert.equal(first.hasMore, true);

    const second = await portal.searchItemsPage(source, {
      query: '',
      types: ['Map Service'],
      num: 2,
      start: first.nextStart,
    });
    assert.equal(lastQuery.start, '3');
    assert.equal(second.total, 3);
    assert.deepEqual(second.items.map((item) => item.id), ['c']);
    assert.equal(second.nextStart, null);
    assert.equal(second.hasMore, false);
    assert.deepEqual(await portal.searchItems(source, { start: 1, num: 2 }), first.items);

    const config = new PluginConfig({ rootDir: dir });
    config.upsertPortal({ url: `${mock.base}/portal`, username: 'public' });
    const result = await searchPortal(config, { query: 'service', num: 2, start: 1 });
    assert.equal(result.total, 3);
    assert.equal(result.start, 1);
    assert.equal(result.nextStart, 3);
    assert.equal(result.hasMore, true);
    assert.deepEqual(result.items.map((item) => item.itemId), ['a', 'b']);
  } finally {
    await closeServer(mock.server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
