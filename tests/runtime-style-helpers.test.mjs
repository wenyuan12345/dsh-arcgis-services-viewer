import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  buildCategoricalPatch,
  buildChoroplethPatch,
  buildLabelingInfo,
  buildSymbol,
  cssColor,
  overlayPositionStyle,
  parseColor,
} from '../runtime-template/runtime/style-helpers.js';

test('style helpers: 颜色解析支持数组、hex、rgb 并拒绝非法值', () => {
  assert.deepEqual(parseColor('#355c7d', 0.4), [53, 92, 125, 0.4]);
  assert.deepEqual(parseColor([10, 20, 30, 0.25]), [10, 20, 30, 0.25]);
  assert.equal(parseColor([10, 20, 30, 128])[3], 128 / 255);
  assert.deepEqual(parseColor('rgb(12, 34, 56)', 0.8), [12, 34, 56, 0.8]);
  assert.deepEqual(parseColor('rgba(12, 34, 56, 0.3)'), [12, 34, 56, 0.3]);
  assert.equal(cssColor('#ff0000', 0.5), 'rgba(255, 0, 0, 0.5)');
  assert.throws(() => parseColor('#xyz'), /无效的颜色值/);
  assert.throws(() => parseColor([300, 0, 0]), /无效的 RGB/);
  assert.throws(() => parseColor('not-a-color'), /无效的颜色值/);
});

test('style helpers: 按几何类型生成 simple-fill / simple-line / simple-marker', () => {
  const polygon = buildSymbol({
    geometryType: 'esriGeometryPolygon',
    color: '#355c7d',
    opacity: 0.35,
    outlineColor: '#102030',
    outlineWidth: 1.5,
  });
  assert.equal(polygon.type, 'simple-fill');
  assert.deepEqual(polygon.color, [53, 92, 125, 0.35]);
  assert.deepEqual(polygon.outline.color, [16, 32, 48, 1]);
  assert.equal(polygon.outline.width, 1.5);

  const line = buildSymbol({
    geometryType: 'esriGeometryPolyline',
    color: '#4d908e',
    width: 3,
  });
  assert.equal(line.type, 'simple-line');
  assert.equal(line.width, 3);
  assert.deepEqual(line.color, [77, 144, 142, 1]);

  const point = buildSymbol({
    geometryType: 'esriGeometryPoint',
    color: '#c06c84',
    size: 10,
  });
  assert.equal(point.type, 'simple-marker');
  assert.equal(point.size, 10);
  assert.deepEqual(point.color, [192, 108, 132, 0.95]);
  assert.equal(point.outline.type, 'simple-line');

  const custom = { type: 'custom' };
  assert.equal(buildSymbol({ symbol: custom }), custom);
});

test('style helpers: 标注表达式与几何默认位置', () => {
  const point = buildLabelingInfo({ geometryType: 'esriGeometryPoint', field: 'NAME' });
  assert.equal(point.labelExpressionInfo.expression, '$feature.NAME');
  assert.equal(point.labelPlacement, 'above-center');
  assert.equal(point.symbol.type, 'text');
  assert.equal(point.symbol.font.size, 13);

  const line = buildLabelingInfo({
    geometryType: 'esriGeometryPolyline',
    field: 'NAME',
    format: { prefix: "O'", suffix: ' km' },
    size: 15,
    fontWeight: 'bold',
  });
  assert.equal(line.labelExpressionInfo.expression, `"O'" + $feature.NAME + ' km'`);
  assert.equal(line.labelPlacement, 'center-along');
  assert.equal(line.symbol.font.size, 15);
  assert.equal(line.symbol.font.weight, 'bold');

  const polygon = buildLabelingInfo({
    geometryType: 'esriGeometryPolygon',
    expression: '$feature.PROVINCE',
  });
  assert.equal(polygon.labelPlacement, 'always-horizontal');
  assert.throws(() => buildLabelingInfo({ geometryType: 'esriGeometryPoint' }), /field 或 expression/);
});

test('style helpers: 分类样式自动生成图例标签和可选标注', () => {
  const patch = buildCategoricalPatch({
    geometryType: 'esriGeometryPolygon',
    field: 'ProvinceNa',
    values: ['魏', '蜀', '吴'],
    colors: ['#264c80', '#8a3b2e', '#2a6b58'],
    opacity: 0.36,
    label: true,
  });
  assert.equal(patch.renderer.type, 'unique-value');
  assert.equal(patch.renderer.field, 'ProvinceNa');
  assert.deepEqual(
    patch.renderer.uniqueValueInfos.map((info) => [info.value, info.label]),
    [
      ['魏', '魏'],
      ['蜀', '蜀'],
      ['吴', '吴'],
    ]
  );
  assert.equal(patch.renderer.uniqueValueInfos[0].symbol.type, 'simple-fill');
  assert.equal(patch.renderer.uniqueValueInfos[0].label, '魏');
  assert.equal(patch.renderer.defaultLabel, '其他');
  assert.equal(patch.renderer.defaultSymbol.type, 'simple-fill');
  assert.equal(patch.labelingInfo.length, 1);
  assert.equal(patch.labelingInfo[0].labelExpressionInfo.expression, '$feature.ProvinceNa');

  const points = buildCategoricalPatch({
    geometryType: 'esriGeometryPoint',
    field: 'KIND',
    categories: [
      { value: 1, label: '城市', color: '#d97706' },
      { value: 2, label: '乡镇', symbol: { type: 'custom-marker' } },
    ],
    labels: { fallback: 'x' },
  });
  assert.equal(points.renderer.uniqueValueInfos[0].label, '城市');
  assert.equal(points.renderer.uniqueValueInfos[0].symbol.type, 'simple-marker');
  assert.deepEqual(points.renderer.uniqueValueInfos[1].symbol, { type: 'custom-marker' });
  assert.equal('labelingInfo' in points, false);

  assert.throws(() => buildCategoricalPatch({ values: ['A'] }), /需要 field/);
  assert.throws(
    () => buildCategoricalPatch({ field: 'KIND', values: [] }),
    /非空 categories 或 values/
  );
});

test('style helpers: 分级样式与标注组合', () => {
  const patch = buildChoroplethPatch({
    geometryType: 'esriGeometryPolygon',
    field: 'POP',
    breaks: [
      { min: 0, max: 100, color: '#e9c46a', label: '低' },
      { min: 100, max: 500, color: '#2a9d8f' },
    ],
    label: { size: 12 },
  });
  assert.equal(patch.renderer.type, 'class-breaks');
  assert.equal(patch.renderer.classBreakInfos.length, 2);
  assert.equal(patch.renderer.classBreakInfos[0].label, '低');
  assert.equal(patch.renderer.classBreakInfos[1].label, '100 – 500');
  assert.equal(patch.renderer.classBreakInfos[1].symbol.type, 'simple-fill');
  assert.equal(patch.renderer.defaultSymbol.type, 'simple-fill');
  assert.equal(patch.labelingInfo[0].labelExpressionInfo.expression, '$feature.POP');
  assert.equal(patch.labelingInfo[0].symbol.font.size, 12);

  assert.throws(() => buildChoroplethPatch({ breaks: [] }), /需要 field/);
  assert.throws(
    () => buildChoroplethPatch({ field: 'POP', breaks: [{ min: 10, max: 1 }] }),
    /min\/max 无效/
  );
});

test('style helpers: 叠层位置与运行时接线', () => {
  assert.match(overlayPositionStyle('top-left'), /top:16px;left:16px/);
  assert.match(overlayPositionStyle('bottom-right'), /bottom:16px;right:16px/);
  assert.match(overlayPositionStyle('top-center'), /translateX\(-50%\)/);
  assert.match(overlayPositionStyle('unknown'), /top:16px;left:16px/);

  const core = fs.readFileSync(
    new URL('../runtime-template/runtime/core.js', import.meta.url),
    'utf8'
  );
  assert.match(core, /from '\.\/style-helpers\.js'/);
  assert.match(core, /runHelperCleanups\(\);/);
  assert.match(core, /styleCategorical,/);
  assert.match(core, /styleChoropleth,/);
  assert.match(core, /labelBy,/);
  assert.match(core, /addTitleCard,/);
  assert.match(core, /addLegend,/);
});
