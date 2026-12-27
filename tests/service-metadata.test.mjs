import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../index.js';
import { describeService } from '../server/arcgis.js';
import { ViewerWorkspace } from '../server/workspace.js';
import { sessionScopeKey } from '../server/workspace-scopes.js';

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
      fn();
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
          effect(callback) {
            callback();
          },
          systemPrompt: {
            section(definition) {
              promptSections.push(definition);
              return () => {};
            },
          },
        });
      }
      if (deps.includes('webServer')) {
        fn({
          effect(callback) {
            callback();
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

function layerMeta(id) {
  const isPolygon = id === 0;
  return {
    id,
    name: isPolygon ? 'Districts' : 'Cities',
    type: 'Feature Layer',
    geometryType: isPolygon ? 'esriGeometryPolygon' : 'esriGeometryPoint',
    objectIdField: 'OBJECTID',
    displayField: 'NAME',
    spatialReference: { wkid: 3857, latestWkid: 3857 },
    supportsAdvancedQueries: true,
    supportsStatistics: true,
    hasAttachments: true,
    minScale: isPolygon ? 150000 : 0,
    maxScale: 0,
    fullExtent: {
      xmin: 100,
      ymin: 200,
      xmax: 300,
      ymax: 400,
      spatialReference: { wkid: 3857 },
    },
    ...(isPolygon
      ? {
          subtypeField: 'KIND',
          types: [
            { id: 1, name: '城区' },
            { id: 2, name: '郊区' },
          ],
          drawingInfo: {
            renderer: {
              type: 'class-breaks',
              field: 'POP',
              classificationMethod: 'quantile',
              classBreakInfos: [{}, {}, {}],
            },
            labelingInfo: [{ labelExpressionInfo: { expression: '$feature.NAME' } }],
          },
        }
      : {}),
    fields: [
      { name: 'OBJECTID', type: 'esriFieldTypeOID', alias: 'ID' },
      { name: 'NAME', type: 'esriFieldTypeString', alias: '名称' },
      ...(isPolygon
        ? [
            { name: 'POP', type: 'esriFieldTypeDouble', alias: '人口' },
            {
              name: 'KIND',
              type: 'esriFieldTypeString',
              alias: '类型',
              domain: {
                type: 'codedValue',
                codedValues: [
                  { name: '城区', code: 'urban' },
                  { name: '郊区', code: 'rural' },
                ],
              },
            },
          ]
        : []),
    ],
  };
}

test('service metadata: describe/add 一次返回字段域、显示字段、范围与默认渲染摘要', async () => {
  const mock = await startServer((req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    res.setHeader('content-type', 'application/json; charset=utf-8');
    if (url.pathname === '/rest/services/Rich/MapServer') {
      res.end(
        JSON.stringify({
          name: 'Rich',
          spatialReference: { wkid: 3857 },
          capabilities: 'Map,Query,Data',
          supportsDynamicLayers: true,
          maxRecordCount: 1000,
          fullExtent: {
            xmin: 0,
            ymin: 0,
            xmax: 1000,
            ymax: 1000,
            spatialReference: { wkid: 3857 },
          },
          initialExtent: {
            xmin: 50,
            ymin: 60,
            xmax: 500,
            ymax: 600,
            spatialReference: { wkid: 3857 },
          },
          layers: [
            { id: 0, name: 'Districts' },
            { id: 1, name: 'Cities' },
          ],
        })
      );
      return;
    }
    const detail = url.pathname.match(/^\/rest\/services\/Rich\/MapServer\/(\d+)$/);
    if (detail) {
      res.end(JSON.stringify(layerMeta(Number(detail[1]))));
      return;
    }
    const query = url.pathname.match(/^\/rest\/services\/Rich\/MapServer\/0\/query$/);
    if (query) {
      if (url.searchParams.get('outStatistics')) {
        res.end(
          JSON.stringify({
            features: [{ attributes: { min_0: 10, max_0: 500, avg_0: 180.5 } }],
          })
        );
        return;
      }
      if (url.searchParams.get('returnCountOnly') === 'true') {
        res.end(JSON.stringify({ count: 12 }));
        return;
      }
      if (url.searchParams.get('returnDistinctValues') === 'true') {
        const field = url.searchParams.get('outFields');
        res.end(
          JSON.stringify({
            features:
              field === 'KIND'
                ? [{ attributes: { KIND: 'urban' } }, { attributes: { KIND: 'rural' } }]
                : [{ attributes: { NAME: '东城' } }, { attributes: { NAME: '西城' } }],
          })
        );
        return;
      }
      res.end(
        JSON.stringify({
          features: [
            { attributes: { OBJECTID: 1, NAME: '东城', POP: 10, KIND: 'urban' } },
            { attributes: { OBJECTID: 2, NAME: '西城', POP: 500, KIND: 'rural' } },
          ],
        })
      );
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-arcgis-rich-'));
  const oldEnv = process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
  process.env.DSH_ARCGIS_VIEWER_WORKSPACE = dir;
  try {
    const described = await describeService(
      { url: mock.base, token: '' },
      'Rich',
      { serviceUrl: `${mock.base}/rest/services/Rich/MapServer` }
    );
    const polygon = described.layers[0];
    assert.equal(polygon.displayField, 'NAME');
    assert.equal(polygon.fullExtent.xmin, 100);
    assert.deepEqual(polygon.subtypes, [
      { code: 1, name: '城区' },
      { code: 2, name: '郊区' },
    ]);
    assert.deepEqual(polygon.defaultRenderer, {
      type: 'class-breaks',
      field: 'POP',
      classificationMethod: 'quantile',
      classCount: 3,
    });
    assert.equal(polygon.supportsStatistics, true);
    assert.equal(polygon.hasLabels, true);
    const kindField = polygon.fieldTypes.find((field) => field.name === 'KIND');
    assert.equal(kindField.alias, '类型');
    assert.equal(kindField.domain.type, 'codedValue');
    assert.deepEqual(kindField.domain.codedValues, [
      { name: '城区', code: 'urban' },
      { name: '郊区', code: 'rural' },
    ]);

    const { ctx, tools, promptSections } = makeCtx();
    apply(ctx);
    assert.equal(promptSections.length, 1);
    assert.match(promptSections[0].text, /helper 是可选的/);
    assert.match(promptSections[0].text, /include_values/);
    assert.doesNotMatch(promptSections[0].text, /优先用 helper/);
    const addTool = tools.find((tool) => tool.name === 'arcgis_add_service_to_map');
    assert.match(addTool.description, /include_values:true/);
    assert.match(addTool.description, /field aliases\/types\/domains/);
    const writePaintTool = tools.find((tool) => tool.name === 'arcgis_write_paint');
    assert.match(writePaintTool.description, /optional conveniences/);
    assert.match(writePaintTool.description, /not fixed visual templates/);

    const exec = { agent: { id: 'session-rich' } };
    const added = await addTool.execute(
      {
        service: `${mock.base}/rest/services/Rich/MapServer`,
        layer_id: '0',
        include_values: true,
        value_fields: 'KIND',
      },
      exec
    );
    assert.equal(added.ok, true);
    assert.equal(added.service.endpoint, 'MapServer');
    assert.equal(added.service.supportsDynamicLayers, true);
    assert.equal(added.service.supportsQuery, true);
    assert.equal(added.service.layerCount, 2);
    assert.equal(added.service.layers.length, 2);
    assert.equal(added.service.layers[0].geometryType, 'esriGeometryPolygon');
    assert.equal(added.layer.displayField, 'NAME');
    assert.equal(added.layer.defaultRenderer.field, 'POP');
    assert.equal(added.layer.fieldTypes.find((field) => field.name === 'KIND').domain.type, 'codedValue');
    assert.match(added.message, /显示字段=NAME/);
    assert.match(added.message, /字段明细：.*NAME\(名称,string\)/);
    assert.match(added.message, /属性统计/);
    assert.match(added.message, /KIND=urban、rural/);
    assert.match(added.message, /POP=10~500，均值 180\.5/);
    const values = added.values[added.layer.id];
    assert.equal(values.ok, true);
    assert.equal(values.count, 12);
    assert.equal(values.sample.length, 2);
    assert.deepEqual(values.uniqueValues.KIND, ['urban', 'rural']);
    assert.deepEqual(values.numericStats.POP, {
      min: 10,
      max: 500,
      avg: 180.5,
      source: 'query',
    });
    assert.equal(values.fieldTypes.find((field) => field.name === 'NAME').alias, '名称');

    // 未传 include_values 时不做属性查询，但加载结果仍带完整元数据。
    const loadOnly = await addTool.execute(
      {
        service: `${mock.base}/rest/services/Rich/MapServer`,
        layer_id: '1',
      },
      exec
    );
    assert.equal('values' in loadOnly, false);
    assert.equal(loadOnly.layer.displayField, 'NAME');
    assert.match(loadOnly.message, /include_values:true/);

    // 整幅 MapServer 加载时持久化所有子图层字段，方便直接 findSublayer / query。
    const whole = await addTool.execute(
      { service: `${mock.base}/rest/services/Rich/MapServer` },
      exec
    );
    assert.equal(whole.ok, true);
    assert.equal(whole.layer.kind, 'dynamic');
    assert.equal(whole.layer.sublayerFields.length, 2);
    assert.deepEqual(whole.layer.sublayerFields[0].fields, ['OBJECTID', 'NAME', 'POP', 'KIND']);
    assert.match(whole.message, /子图层元数据/);

    // Runtime 后续上报的字段类型缺少 domain 时，不能覆盖已保存的编码域。
    const workspace = new ViewerWorkspace({
      rootDir: path.join(
        dir,
        '.dsh-arcgis-services-viewer',
        'sessions',
        sessionScopeKey('session-rich')
      ),
    });
    workspace.init();
    const viewId = whole.viewId;
    const polygonLayer = workspace
      .getView(viewId)
      .layers.find((layer) => layer.title.includes('Districts'));
    assert.ok(polygonLayer);
    workspace.updateLayerMetadata(viewId, {
      layerId: polygonLayer.id,
      fields: ['OBJECTID', 'NAME', 'POP', 'KIND'],
      fieldTypes: [
        { name: 'OBJECTID', type: 'esriFieldTypeOID' },
        { name: 'NAME', type: 'esriFieldTypeString' },
        { name: 'POP', type: 'esriFieldTypeDouble' },
        { name: 'KIND', type: 'esriFieldTypeString' },
      ],
    });
    const afterHydrate = workspace.getView(viewId).layers.find((layer) => layer.id === polygonLayer.id);
    const hydratedKind = afterHydrate.fieldTypes.find((field) => field.name === 'KIND');
    assert.equal(hydratedKind.alias, '类型');
    assert.equal(hydratedKind.domain.type, 'codedValue');

    workspace.updateLayerMetadata(viewId, {
      layerId: whole.layer.id,
      sublayerFields: [
        {
          id: 0,
          sublayerId: 0,
          title: 'Districts',
          fields: ['OBJECTID', 'NAME', 'POP', 'KIND'],
          fieldTypes: [{ name: 'KIND', type: 'esriFieldTypeString' }],
        },
      ],
    });
    const hydratedWhole = workspace
      .getView(viewId)
      .layers.find((layer) => layer.id === whole.layer.id);
    const subKind = hydratedWhole.sublayerFields
      .find((sub) => String(sub.sublayerId) === '0')
      .fieldTypes.find((field) => field.name === 'KIND');
    assert.equal(subKind.alias, '类型');
    assert.equal(subKind.domain.type, 'codedValue');
  } finally {
    if (oldEnv === undefined) delete process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
    else process.env.DSH_ARCGIS_VIEWER_WORKSPACE = oldEnv;
    await new Promise((resolve) => mock.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
