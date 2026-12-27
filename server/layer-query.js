// Host-side attribute sampling for Agent visualization workflows. Queries
// ArcGIS REST MapServer/FeatureServer layers through the plugin's own Portal
// token handling, so Agent paint.js code does not need esriRequest/web_fetch.
import { fetchJson } from './arcgis.js';
import { portalTokenForService } from './portal-service.js';

function normalizeList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function findLayer(view, layerRef) {
  const layers = Array.isArray(view?.layers) ? view.layers : [];
  if (!layers.length) throw new Error(`视图「${view?.title || view?.id || ''}」还没有图层`);
  const ref = String(layerRef || '').trim();
  if (!ref) {
    if (layers.length === 1) return layers[0];
    throw new Error(
      `当前视图有多个图层，请用 layer 指定：${layers
        .map((layer) => `${layer.title || layer.id}（${layer.id}）`)
        .join('、')}`
    );
  }
  const lower = ref.toLowerCase();
  const exact = layers.find(
    (layer) =>
      String(layer.id || '').toLowerCase() === lower ||
      String(layer.key || '').toLowerCase() === lower ||
      String(layer.url || '').toLowerCase() === lower ||
      String(layer.title || '').toLowerCase() === lower
  );
  if (exact) return exact;
  const partial = layers.filter(
    (layer) =>
      String(layer.title || '').toLowerCase().includes(lower) ||
      String(layer.url || '').toLowerCase().includes(lower)
  );
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new Error(
      `匹配到多个图层：${partial.map((layer) => `${layer.title}（${layer.id}）`).join('、')}，请用图层 id 或标题精确指定`
    );
  }
  throw new Error(
    `找不到图层「${ref}」。当前图层：${layers
      .map((layer) => `${layer.title || layer.id}（${layer.id}）`)
      .join('、')}`
  );
}

function sublayerCandidates(layer) {
  const map = new Map();
  for (const item of [...(layer.sublayers || []), ...(layer.sublayerFields || [])]) {
    if (!item || typeof item !== 'object') continue;
    const rawId = item.id ?? item.sublayerId;
    if (rawId === undefined || rawId === null) continue;
    const key = String(rawId);
    const previous = map.get(key) || {};
    map.set(key, {
      ...previous,
      ...item,
      id: item.id ?? previous.id ?? rawId,
      sublayerId: item.sublayerId ?? previous.sublayerId ?? rawId,
    });
  }
  return [...map.values()].sort(
    (a, b) => Number(a.sublayerId ?? a.id) - Number(b.sublayerId ?? b.id)
  );
}

function matchSublayer(candidates, ref) {
  const target = String(ref ?? '').trim();
  if (!target) return null;
  const lower = target.toLowerCase();
  return (
    candidates.find(
      (item) =>
        String(item.id) === target ||
        String(item.sublayerId) === target ||
        String(item.title || '').toLowerCase() === lower ||
        String(item.name || '').toLowerCase() === lower
    ) || null
  );
}

function sublayerLabel(item) {
  const id = item.sublayerId ?? item.id;
  const title = item.title || item.name || '';
  return `${id}${title ? `: ${title}` : ''}${item.geometryType ? `（${item.geometryType}）` : ''}`;
}

function resolveTarget(layer, sublayerRef) {
  const kind = String(layer.kind || 'dynamic');
  const baseUrl = String(layer.url || '').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new Error(`图层「${layer.title || layer.id}」缺少可查询的 ArcGIS REST 地址`);
  }
  const candidates = sublayerCandidates(layer);
  const directMatch = baseUrl.match(/\/(?:MapServer|FeatureServer)\/(\d+)$/i);
  if (directMatch) {
    const id = Number(directMatch[1]);
    const meta = matchSublayer(candidates, String(id)) || candidates.find((item) => Number(item.id ?? item.sublayerId) === id) || null;
    return {
      queryUrl: `${baseUrl}/query`,
      sublayer: meta
        ? { ...meta, id: meta.id ?? id, sublayerId: meta.sublayerId ?? id }
        : { id, sublayerId: id, title: '', fields: Array.isArray(layer.fields) ? layer.fields : [] },
    };
  }
  if (!/\/(?:MapServer|FeatureServer)$/i.test(baseUrl)) {
    throw new Error(
      `图层「${layer.title || layer.id}」类型 ${kind} 暂不支持属性查询；arcgis_query_layer 支持 ArcGIS MapServer / FeatureServer 子图层`
    );
  }
  let id = null;
  let meta = null;
  if (sublayerRef !== undefined && sublayerRef !== null && String(sublayerRef).trim() !== '') {
    const target = String(sublayerRef).trim();
    meta = matchSublayer(candidates, target);
    if (meta) {
      id = meta.sublayerId ?? meta.id;
    } else if (/^\d+$/.test(target)) {
      id = Number(target);
      meta = candidates.find((item) => Number(item.id ?? item.sublayerId) === id) || null;
    } else {
      throw new Error(
        `找不到子图层「${target}」。可用子图层：${
          candidates.length ? candidates.map(sublayerLabel).join('；') : '未记录（请先加载服务或调用 arcgis_describe_service）'
        }`
      );
    }
  } else if (layer.layerId !== undefined && layer.layerId !== null && layer.layerId !== '') {
    id = Number(layer.layerId);
    meta = candidates.find((item) => Number(item.id ?? item.sublayerId) === id) || null;
  } else if (candidates.length === 1) {
    meta = candidates[0];
    id = meta.sublayerId ?? meta.id;
  } else if (candidates.length > 1) {
    throw new Error(
      `该服务有多个子图层，请用 sublayer 指定：${candidates.map(sublayerLabel).join('；')}`
    );
  }
  if (id === null || id === undefined) {
    throw new Error('无法确定要查询的子图层 id，请用 sublayer 指定（例如 0）');
  }
  return {
    queryUrl: `${baseUrl}/${id}/query`,
    sublayer: meta
      ? { ...meta, id: meta.id ?? id, sublayerId: meta.sublayerId ?? id }
      : { id, sublayerId: id, title: '', fields: Array.isArray(layer.fields) ? layer.fields : [] },
  };
}

function authError(err) {
  return /token|498|499|401|403|未登录|登录|权限/i.test(String(err?.message || err));
}

async function queryRest(config, layerUrl, queryUrl, params, timeoutMs = 20000) {
  const target = new URL(queryUrl);
  for (const [key, value] of Object.entries(params || {})) {
    if (value === undefined || value === null || value === '') continue;
    target.searchParams.set(key, String(value));
  }
  target.searchParams.set('f', 'json');
  const token = await portalTokenForService(config, layerUrl || queryUrl);
  if (token) target.searchParams.set('token', token);
  return fetchJson(target.toString(), timeoutMs);
}

function fieldNamesOf(layer, sublayer) {
  if (Array.isArray(sublayer?.fields) && sublayer.fields.length) {
    return sublayer.fields.map((name) => String(name));
  }
  if (Array.isArray(layer?.fields) && layer.fields.length) {
    return layer.fields.map((name) => String(name));
  }
  const types = Array.isArray(layer?.fieldTypes) ? layer.fieldTypes : [];
  return types.map((item) => String(item?.name || '')).filter(Boolean);
}

function fieldTypesOf(layer, sublayer) {
  const types = Array.isArray(sublayer?.fieldTypes)
    ? sublayer.fieldTypes
    : Array.isArray(layer?.fieldTypes)
      ? layer.fieldTypes
      : [];
  return types;
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function isNumericField(type) {
  const text = String(type || '').toLowerCase();
  if (!text) return false;
  if (text.includes('oid') || text.includes('geometry') || text.includes('date')) return false;
  return /(double|single|integer|smallinteger|bigint|long|float|decimal)/.test(text);
}

function targetFieldTypes(fieldTypes, fields) {
  const byName = new Map(
    (Array.isArray(fieldTypes) ? fieldTypes : [])
      .filter((item) => item && item.name)
      .map((item) => [String(item.name), item])
  );
  return fields
    .map((name) => byName.get(String(name)))
    .filter(Boolean)
    .map((item) => {
      const out = {
        name: String(item.name),
        type: String(item.type || ''),
        alias: String(item.alias || ''),
      };
      if (item.domain && typeof item.domain === 'object') out.domain = item.domain;
      return out;
    });
}

function fieldTypeLabel(type) {
  const short = String(type || '')
    .replace(/^esriFieldType/i, '')
    .toLowerCase();
  if (short === 'string') return 'string';
  if (short === 'oid') return 'oid';
  if (/double|single|integer|smallinteger|bigint|long|float|decimal/.test(short)) {
    return 'number';
  }
  if (short === 'date') return 'date';
  if (short === 'geometry') return 'geometry';
  return short;
}

function fieldDetailsText(fieldTypes, fields, limit = 20) {
  const meta = targetFieldTypes(fieldTypes, fields);
  if (!meta.length) return '';
  const parts = meta.slice(0, limit).map((item) => {
    const bits = [];
    if (item.alias && item.alias !== item.name) bits.push(item.alias);
    const type = fieldTypeLabel(item.type);
    if (type) bits.push(type);
    if (item.domain?.type === 'codedValue' && Array.isArray(item.domain.codedValues)) {
      bits.push(`枚举 ${item.domain.codedValues.length} 项`);
    } else if (item.domain?.type === 'range') {
      bits.push('数值范围域');
    }
    return bits.length ? `${item.name}(${bits.join(',')})` : item.name;
  });
  return `${parts.join('、')}${
    meta.length > limit ? ` … 共 ${meta.length} 个字段` : ''
  }`;
}

function formatAttributes(attributes) {
  const text = JSON.stringify(attributes || {});
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  );
  return results;
}

export async function queryLayerAttributes(config, view, options = {}) {
  const layer = findLayer(view, options.layer);
  const { queryUrl, sublayer } = resolveTarget(layer, options.sublayer);
  const where = String(options.where || '1=1').trim() || '1=1';
  const limitRaw = Number(options.limit);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.round(limitRaw))) : 20;
  const requestedFields = normalizeList(options.fields);
  const targetFields = fieldNamesOf(layer, sublayer);
  const outFields = requestedFields.length
    ? requestedFields.join(',')
    : targetFields.length
      ? targetFields.join(',')
      : '*';

  const requestedUniqueFields = normalizeList(options.unique_fields);
  const fieldTypes = fieldTypesOf(layer, sublayer);
  const targetTypes = targetFieldTypes(fieldTypes, targetFields);
  const autoStringFields = targetFields
    .filter((name) => {
      const meta = fieldTypes.find((item) => String(item?.name || '') === name);
      const type = String(meta?.type || '').toLowerCase();
      return type === 'string' || type === 'esrifieldtypestring';
    })
    .slice(0, 5);
  const uniqueFields = requestedUniqueFields.length ? requestedUniqueFields : autoStringFields;
  const oidFields = new Set([
    String(layer?.objectIdField || ''),
    String(sublayer?.objectIdField || ''),
  ]);
  const numericFields = targetFields
    .map((name) => ({
      name,
      type: fieldTypes.find((item) => String(item?.name || '') === name)?.type || '',
    }))
    .filter((item) => !oidFields.has(item.name) && isNumericField(item.type))
    .slice(0, 12);
  const statsDefinitions = numericFields.flatMap((item, index) => [
    { field: item.name, key: `min_${index}`, statisticType: 'min' },
    { field: item.name, key: `max_${index}`, statisticType: 'max' },
    { field: item.name, key: `avg_${index}`, statisticType: 'avg' },
  ]);

  // Count, sample and distinct-value queries are independent; run them in
  // parallel (bounded to 5 distinct queries at once, covering the default
  // five auto-detected string fields in one round) instead of stacking round
  // trips one after another.
  const countTask = queryRest(config, layer.url, queryUrl, {
    where,
    returnCountOnly: true,
  })
    .then((data) => {
      const value = Number(data?.count);
      return Number.isFinite(value) ? value : null;
    })
    .catch((err) => {
      if (authError(err)) throw err;
      return null;
    });
  const sampleTask = queryRest(config, layer.url, queryUrl, {
    where,
    outFields,
    returnGeometry: false,
    resultRecordCount: limit,
  });
  const statsTask =
    statsDefinitions.length && layer.supportsStatistics !== false
      ? queryRest(config, layer.url, queryUrl, {
          where,
          returnGeometry: false,
          outStatistics: JSON.stringify(
            statsDefinitions.map((item) => ({
              statisticType: item.statisticType,
              onStatisticField: item.field,
              outStatisticFieldName: item.key,
            }))
          ),
        }).then(
          (data) => ({ data, error: null }),
          (error) => ({ data: null, error })
        )
      : Promise.resolve({ data: null, error: null });
  const uniqueTask = mapWithConcurrency(uniqueFields, 5, async (field) => {
    try {
      const distinct = await queryRest(config, layer.url, queryUrl, {
        where,
        outFields: field,
        returnDistinctValues: true,
        returnGeometry: false,
        orderByFields: field,
        resultRecordCount: 200,
      });
      const values = [];
      for (const feature of distinct?.features || []) {
        const value = feature?.attributes?.[field];
        if (value === null || value === undefined) continue;
        if (!values.includes(value)) values.push(value);
      }
      return {
        field,
        values: values.slice(0, 200),
        truncated: Boolean(distinct?.exceededTransferLimit || values.length > 200),
        error: null,
      };
    } catch (error) {
      return { field, values: [], truncated: false, error };
    }
  });
  const [countSettled, sampleSettled, statsSettled, uniqueResults] = await Promise.all([
    countTask.then(
      (value) => ({ value, error: null }),
      (error) => ({ value: null, error })
    ),
    sampleTask.then(
      (value) => ({ value, error: null }),
      (error) => ({ value: null, error })
    ),
    statsTask,
    uniqueTask,
  ]);
  if (sampleSettled.error) throw sampleSettled.error;
  if (countSettled.error) throw countSettled.error;
  if (statsSettled.error && authError(statsSettled.error)) throw statsSettled.error;
  const count = countSettled.value;
  const sampleData = sampleSettled.value;
  const rawFeatures = Array.isArray(sampleData?.features) ? sampleData.features : [];
  const features = rawFeatures.slice(0, limit).map((feature) => ({
    attributes: feature?.attributes && typeof feature.attributes === 'object' ? feature.attributes : {},
  }));

  const numericStats = {};
  const statsAttributes = statsSettled.data?.features?.[0]?.attributes || {};
  numericFields.forEach((item, index) => {
    const min = finiteNumber(statsAttributes[`min_${index}`]);
    const max = finiteNumber(statsAttributes[`max_${index}`]);
    const avg = finiteNumber(statsAttributes[`avg_${index}`]);
    if (min !== null || max !== null || avg !== null) {
      numericStats[item.name] = {
        ...(min !== null ? { min } : {}),
        ...(max !== null ? { max } : {}),
        ...(avg !== null ? { avg: Math.round(avg * 1000) / 1000 } : {}),
        source: 'query',
      };
    }
  });
  for (const item of numericFields) {
    if (numericStats[item.name]) continue;
    const values = features
      .map((feature) => finiteNumber(feature.attributes?.[item.name]))
      .filter((value) => value !== null);
    if (!values.length) continue;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    numericStats[item.name] = {
      min,
      max,
      avg: Math.round(avg * 1000) / 1000,
      source: 'sample',
    };
  }

  const uniqueValues = {};
  const uniqueTruncated = {};
  for (const result of uniqueResults) {
    const field = result.field;
    if (!result.error) {
      uniqueValues[field] = result.values;
      if (result.truncated) uniqueTruncated[field] = true;
      continue;
    }
    if (authError(result.error)) throw result.error;
    const values = [];
    for (const feature of features) {
      const value = feature.attributes?.[field];
      if (value === null || value === undefined) continue;
      if (!values.includes(value)) values.push(value);
    }
    uniqueValues[field] = values.slice(0, 200);
  }

  const id = sublayer?.sublayerId ?? sublayer?.id ?? null;
  const title = sublayer?.title || sublayer?.name || '';
  const lines = [
    `图层「${layer.title || layer.id}」${id !== null ? `子图层 ${id}${title ? `（${title}）` : ''}` : ''}`,
    `要素总数：${count ?? '未知'}`,
    targetFields.length ? `字段：${targetFields.join(', ')}` : '字段：未记录',
  ];
  const details = fieldDetailsText(fieldTypes, targetFields, 20);
  if (details) lines.push(`字段明细：${details}`);
  const numericEntries = Object.entries(numericStats);
  if (numericEntries.length) {
    lines.push(
      `数值统计：${numericEntries
        .map(([field, stat]) => {
          const min = stat.min !== undefined ? stat.min : '?';
          const max = stat.max !== undefined ? stat.max : '?';
          const avg = stat.avg !== undefined ? `，均值 ${stat.avg}` : '';
          return `${field} ${min}~${max}${avg}${stat.source === 'sample' ? '（样例）' : ''}`;
        })
        .join('；')}`
    );
  }
  const uniqueEntries = Object.entries(uniqueValues);
  if (uniqueEntries.length) {
    lines.push(
      `唯一值：${uniqueEntries
        .map(
          ([field, values]) =>
            `${field} = ${values.slice(0, 30).join('、')}${values.length > 30 ? ' …' : ''}${
              uniqueTruncated[field] ? '（结果已截断）' : ''
            }`
        )
        .join('；')}`
    );
  }
  if (features.length) {
    lines.push(`样例属性（前 ${Math.min(features.length, 5)} 条，共返回 ${features.length} 条）：`);
    for (const feature of features.slice(0, 5)) {
      lines.push(`- ${formatAttributes(feature.attributes)}`);
    }
  } else {
    lines.push('样例属性：无匹配要素');
  }
  lines.push(
    `可视化提示：在 paint.js 中用 ctx.findSublayer(${id !== null ? JSON.stringify(String(id)) : '"子图层id"'}) 获取子图层，再用 ctx.style(sublayer, { renderer, labelingInfo, ... }) 设置样式；不需要用 esriRequest 或 web_fetch 查询属性。`
  );

  return {
    ok: true,
    layer: {
      id: layer.id,
      title: layer.title || layer.id,
      url: layer.url,
      kind: layer.kind || 'dynamic',
    },
    sublayer: sublayer
      ? {
          id: sublayer.id ?? id,
          sublayerId: id,
          title,
          geometryType: sublayer.geometryType || null,
          fields: targetFields,
        }
      : null,
    count,
    fields: targetFields,
    fieldTypes: targetTypes,
    features,
    uniqueValues,
    uniqueTruncated,
    numericStats,
    message: lines.join('\n'),
  };
}
