import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PluginConfig } from '../server/config.js';
import { queryLayerAttributes } from '../server/layer-query.js';

async function startServer(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('layer-query: 计数、样例和唯一值查询并行执行', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-layer-query-'));
  const config = new PluginConfig({ rootDir: dir });
  let active = 0;
  let maxActive = 0;
  const mock = await startServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname !== '/MapServer/0/query') {
      res.statusCode = 404;
      res.end('{}');
      return;
    }
    active += 1;
    maxActive = Math.max(maxActive, active);
    const mode =
      url.searchParams.get('returnCountOnly') === 'true'
        ? 'count'
        : url.searchParams.get('returnDistinctValues') === 'true'
          ? 'distinct'
          : 'sample';
    setTimeout(() => {
      active -= 1;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (mode === 'count') {
        res.end(JSON.stringify({ count: 3 }));
        return;
      }
      if (mode === 'distinct') {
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
          ],
        })
      );
    }, 60);
  });
  try {
    const view = {
      layers: [
        {
          id: 'l1',
          title: 'Demo',
          url: `${mock.base}/MapServer`,
          kind: 'feature',
          layerId: 0,
          fields: ['OBJECTID', 'NAME'],
          fieldTypes: [
            { name: 'OBJECTID', type: 'esriFieldTypeOID' },
            { name: 'NAME', type: 'esriFieldTypeString' },
          ],
        },
      ],
    };
    const result = await queryLayerAttributes(config, view, { layer: 'l1' });
    assert.equal(result.ok, true);
    assert.equal(result.count, 3);
    assert.deepEqual(result.uniqueValues.NAME, ['Alpha', 'Beta']);
    assert.equal(result.features.length, 2);
    assert.ok(maxActive >= 3, `expected parallel queries, maxActive=${maxActive}`);
  } finally {
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
