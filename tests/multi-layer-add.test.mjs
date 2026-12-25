import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { apply, name as pluginName } from '../index.js';

async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

function makeCtx() {
  const tools = [];
  const promptSections = [];
  const ctx = {
    effect(fn) {
      const dispose = fn();
      if (typeof dispose === 'function') dispose();
    },
    tools: {
      register(definition) {
        tools.push(definition);
        return () => {};
      },
    },
    inject(deps, fn) {
      if (deps.includes('systemPrompt')) {
        fn({
          effect(fn2) {
            fn2();
          },
          systemPrompt: {
            section(def) {
              promptSections.push(def);
              return () => {};
            },
          },
        });
      }
      if (deps.includes('webServer')) {
        fn({
          effect(fn2) {
            fn2();
          },
          webServer: {
            register() {
              return () => {};
            },
          },
        });
      }
    },
  };
  return { ctx, tools, promptSections };
}

test('add_service_to_map: layer_ids 一次加载多个 MapServer 子图层', async () => {
  const layerMeta = (id) => ({
    id,
    name: `Layer${id}`,
    type: 'Feature Layer',
    geometryType: 'esriGeometryPolygon',
    objectIdField: 'OBJECTID',
    spatialReference: { wkid: 3857, latestWkid: 3857 },
    minScale: 0,
    maxScale: 0,
    fields: [
      { name: 'OBJECTID', type: 'esriFieldTypeOID' },
      { name: 'NAME', type: 'esriFieldTypeString', alias: '名称' },
    ],
  });
  const mock = await startServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    const base = '/rest/services/Multi/MapServer';
    if (url.pathname === base) {
      res.end(
        JSON.stringify({
          name: 'Multi',
          spatialReference: { wkid: 3857 },
          fullExtent: {
            xmin: 1,
            ymin: 2,
            xmax: 3,
            ymax: 4,
            spatialReference: { wkid: 3857 },
          },
          layers: [0, 1, 2].map((id) => ({ id, name: `Layer${id}` })),
        })
      );
      return;
    }
    const layerMatch = url.pathname.match(/^\/rest\/services\/Multi\/MapServer\/(\d+)$/);
    if (layerMatch) {
      const id = Number(layerMatch[1]);
      res.end(JSON.stringify(layerMeta(id)));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 404, message: 'not found' } }));
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-arcgis-multi-'));
  const oldEnv = process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
  process.env.DSH_ARCGIS_VIEWER_WORKSPACE = dir;
  try {
    assert.equal(pluginName, 'dsh-arcgis-services-viewer');
    const { ctx, tools, promptSections } = makeCtx();
    apply(ctx);
    assert.equal(promptSections.length, 1);
    const addTool = tools.find((tool) => tool.name === 'arcgis_add_service_to_map');
    assert.ok(addTool);
    assert.match(addTool.description, /layer_ids/);
    const exec = { agent: { id: 'session-multi' } };
    const added = await addTool.execute(
      { service: `${mock.base}/rest/services/Multi/MapServer`, layer_ids: '0,1,2' },
      exec
    );
    assert.equal(added.ok, true);
    assert.equal(added.layers.length, 3);
    assert.equal(added.createdCount, 3);
    assert.deepEqual(
      added.layers.map((layer) => layer.url),
      [0, 1, 2].map((id) => `${mock.base}/rest/services/Multi/MapServer/${id}`)
    );
    assert.deepEqual(
      added.view.layers.map((layer) => layer.title),
      ['Multi/Layer0', 'Multi/Layer1', 'Multi/Layer2']
    );
    assert.match(added.message, /已一次加载 3 个图层/);
    assert.match(added.message, /Layer0/);

    const addedAll = await addTool.execute(
      { service: `${mock.base}/rest/services/Multi/MapServer`, layer_ids: 'all' },
      exec
    );
    assert.equal(addedAll.ok, true);
    assert.equal(addedAll.layers.length, 3);
    assert.equal(addedAll.createdCount, 0);
    assert.equal(addedAll.view.layers.length, 3);
  } finally {
    if (oldEnv === undefined) delete process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
    else process.env.DSH_ARCGIS_VIEWER_WORKSPACE = oldEnv;
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
