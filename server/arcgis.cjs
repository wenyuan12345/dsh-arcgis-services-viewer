// ArcGIS Server 的 REST 客户端：目录枚举 + 服务元数据。
// 数据源可以是公开服务，也可以带 token；token 只拼在请求 URL 上，
// 绝不会出现在交给地图的图层地址里（那里走 IdentityManager 注册）。

const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 128;
const { fetchWithFallback } = require('./net.cjs');
const cache = new Map(); // 源指纹 -> { at, services }
const featureServerCache = new Map(); // 源指纹|name -> { at, value }
const describeCache = new Map(); // 源指纹|name|layer|url -> { at, value }

// Token refresh changes the cache key suffix, so unbounded Maps would keep
// growing for the lifetime of the host process. Keep them bounded and drop
// expired entries first.
function cacheSet(map, key, value, maxEntries = CACHE_MAX_ENTRIES) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size <= maxEntries) return;
  const now = Date.now();
  for (const [entryKey, entry] of map) {
    if (entryKey !== key && entry && now - entry.at >= CACHE_TTL_MS) map.delete(entryKey);
  }
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest === key) break;
    map.delete(oldest);
  }
}

// SceneServer / ImageServer 暂不支持，只收这两种
const WANTED_TYPES = new Set(['MapServer', 'FeatureServer']);

// 调用方既可以传一个地址字符串，也可以传 { url, token } 数据源对象
function sourceOf(source) {
  if (typeof source === 'string') {
    return { url: source.replace(/\/+$/, ''), token: '', name: source, id: '' };
  }
  const url = String(source?.url || '').replace(/\/+$/, '');
  return {
    url,
    token: String(source?.token || ''),
    name: String(source?.name || url),
    id: String(source?.id || ''),
  };
}

// token 指纹只用于缓存键：换 token 就该重新取目录，但不能把 token 留在键里
function sourceKey(src) {
  return src.token ? `${src.url}|${src.token.slice(-8)}` : src.url;
}

function withToken(url, token) {
  if (!token) return url;
  const sep = String(url).includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}

async function fetchJsonOnce(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchWithFallback(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.error) {
      const code = data.error.code ?? '';
      const hint = code === 498 || code === 499 ? '（token 无效或已过期）' : '';
      throw new Error(`${data.error.message || 'ArcGIS 错误'}${hint}`);
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const error = new Error(`请求超时：${url.split('?')[0]}`);
      error.transient = true;
      throw error;
    }
    if (err instanceof TypeError) err.transient = true; // fetch 网络错误
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// 本机 ArcGIS Server 偶尔会十几秒不响应同一个 REST 请求；只读目录查询重试一次。
async function fetchJson(url, timeoutMs = 15000) {
  try {
    return await fetchJsonOnce(url, timeoutMs);
  } catch (err) {
    if (!err.transient) throw err;
    return fetchJsonOnce(url, timeoutMs);
  }
}

// 同一个服务可能同时有 MapServer 和 FeatureServer（例如 dmpoint），
// 所以按名称合并，类型放进 types 数组，而不是按 name 去重挤掉其中一个。
async function collectServices(src) {
  const root = await fetchJson(withToken(`${src.url}/rest/services?f=json`, src.token));
  const folders = Array.isArray(root.folders) ? root.folders : [];

  const folderResults = await Promise.all(
    folders.map(async (folder) => {
      try {
        const data = await fetchJson(
          withToken(`${src.url}/rest/services/${folder}?f=json`, src.token)
        );
        return { folder, services: data.services || [] };
      } catch {
        return { folder, services: [] };
      }
    })
  );

  const groups = [{ folder: '', services: root.services || [] }, ...folderResults];
  const byName = new Map();

  for (const { folder, services: list } of groups) {
    for (const item of list) {
      if (!WANTED_TYPES.has(item.type)) continue;
      // 文件夹里的服务名可能已经带了文件夹前缀（Hosted/ 下就返回 "Hosted/cfx"），
      // 再拼一次会得到 Hosted/Hosted/cfx 这种取不到元数据的地址
      const prefix = String(item.name).startsWith(`${folder}/`);
      const name = folder && !prefix ? `${folder}/${item.name}` : item.name;
      const entry = byName.get(name) || { name, folder, types: [] };
      if (!entry.types.includes(item.type)) entry.types.push(item.type);
      byName.set(name, entry);
    }
  }

  const services = [...byName.values()];
  for (const s of services) s.types.sort();
  services.sort((a, b) => a.name.localeCompare(b.name));
  return services;
}

async function listServices(source, keyword) {
  const src = sourceOf(source);
  const now = Date.now();
  const key = sourceKey(src);
  const hit = cache.get(key);
  let services;

  if (hit && now - hit.at < CACHE_TTL_MS) {
    services = hit.services;
  } else {
    services = await collectServices(src);
    cacheSet(cache, key, { at: Date.now(), services });
  }

  const kw = String(keyword || '').trim().toLowerCase();
  const filtered = kw ? services.filter((s) => s.name.toLowerCase().includes(kw)) : services;

  return { total: services.length, services: filtered, source: { id: src.id, name: src.name, url: src.url } };
}

// 该服务是否有可用的 FeatureServer 入口（sanguo 没有，直接问会返回
// "Server object extension 'featureserver' not found"；dmpoint 的入口能打开
// 但图层明细报 "GISService not instantiated"，所以还要验证一层）。结果缓存，避免反复探测。
async function hasFeatureServerUrl(src, serviceUrl) {
  const url = String(serviceUrl || '').replace(/\/+$/, '');
  if (!url) return false;
  if (/\/FeatureServer$/i.test(url)) return true;
  const featureUrl = url.replace(/\/MapServer$/i, '/FeatureServer');
  if (featureUrl === url) return false;

  try {
    const data = await fetchJson(withToken(`${featureUrl}?f=json`, src.token), 8000);
    const first = Array.isArray(data.layers) ? data.layers[0] : null;
    if (!first) return false;
    const detail = await fetchJson(withToken(`${featureUrl}/${first.id}?f=json`, src.token), 8000);
    return Array.isArray(detail.fields) && detail.fields.length > 0;
  } catch {
    return false;
  }
}

async function hasFeatureServer(source, serviceName) {
  const src = sourceOf(source);
  const key = `${sourceKey(src)}|${serviceName}`;
  const hit = featureServerCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const value = await hasFeatureServerUrl(
    src,
    `${src.url}/rest/services/${serviceName}/MapServer`
  );

  cacheSet(featureServerCache, key, { at: Date.now(), value });
  return value;
}

const DETAIL_LIMIT = 12;
const FIELD_LIMIT = 200;
const DOMAIN_CODE_LIMIT = 40;

function summarizeDomain(domain) {
  if (!domain || typeof domain !== 'object') return null;
  if (Array.isArray(domain.codedValues) && domain.codedValues.length) {
    return {
      type: 'codedValue',
      codedValues: domain.codedValues.slice(0, DOMAIN_CODE_LIMIT).map((entry) => ({
        name: String(entry?.name ?? entry?.code ?? ''),
        code: entry?.code ?? entry?.name ?? '',
      })),
      ...(domain.codedValues.length > DOMAIN_CODE_LIMIT ? { truncated: true } : {}),
    };
  }
  if (Array.isArray(domain.range) && domain.range.length >= 2) {
    const min = Number(domain.range[0]);
    const max = Number(domain.range[1]);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return { type: 'range', range: [min, max] };
    }
  }
  return null;
}

function summarizeField(field) {
  const out = {
    name: field.name,
    type: field.type,
    alias: field.alias || '',
  };
  const domain = summarizeDomain(field.domain);
  if (domain) out.domain = domain;
  return out;
}

function summarizeRenderer(renderer) {
  if (!renderer || typeof renderer !== 'object') return null;
  const out = { type: renderer.type || null };
  for (const key of [
    'field',
    'field2',
    'field3',
    'normalizationField',
    'classificationMethod',
    'valueExpression',
  ]) {
    if (typeof renderer[key] === 'string' && renderer[key].trim()) {
      out[key] = renderer[key];
    }
  }
  const classCount =
    renderer.uniqueValueInfos?.length ?? renderer.classBreakInfos?.length ?? null;
  if (Number.isFinite(Number(classCount)) && Number(classCount) > 0) {
    out.classCount = Number(classCount);
  }
  return out;
}

function normalizeLayer(d) {
  const rawFields = Array.isArray(d.fields) ? d.fields : [];
  const fields = rawFields.map((f) => f.name);
  // MapServer 的子图层 JSON 里没有 objectIdField 这个键（只有 FeatureServer 有），
  // 得自己从字段类型里找 esriFieldTypeOID；没有它就不能建 FeatureLayer。
  const oidField = d.objectIdField || rawFields.find((f) => f.type === 'esriFieldTypeOID')?.name || null;
  const renderer = summarizeRenderer(d.drawingInfo?.renderer);
  const subtypes = Array.isArray(d.types)
    ? d.types.slice(0, 40).map((entry) => ({
        code: entry?.code ?? entry?.id ?? null,
        name: entry?.name || '',
      }))
    : [];
  const fullExtent = extentInfo(d.fullExtent || d.extent);
  return {
    id: d.id,
    name: d.name || d.alias || d.description || String(d.id),
    alias: d.alias || '',
    type: d.type || null,
    layerType: d.layerType || null,
    subtypeField: d.subtypeField || null,
    subtypeCount: Array.isArray(d.types) ? d.types.length : 0,
    ...(subtypes.length ? { subtypes } : {}),
    geometryType: d.geometryType || null,
    spatialReference: d.spatialReference?.latestWkid ?? d.spatialReference?.wkid ?? null,
    ...(d.displayField ? { displayField: String(d.displayField) } : {}),
    ...(d.definitionExpression ? { definitionExpression: String(d.definitionExpression) } : {}),
    ...(fullExtent ? { fullExtent } : {}),
    ...(d.defaultVisibility !== undefined
      ? { defaultVisibility: d.defaultVisibility !== false }
      : {}),
    ...(Array.isArray(d.variables) && d.variables.length
      ? {
          variables: d.variables.slice(0, 24).map((v) => ({
            id: v.id ?? null,
            name: v.name || '',
            description: v.description || '',
            unit: v.unit || '',
          })),
        }
      : {}),
    ...(Array.isArray(d.volumes) && d.volumes.length ? { volumeCount: d.volumes.length } : {}),
    parentLayerId: d.parentLayerId ?? -1,
    minScale: d.minScale ?? 0,
    maxScale: d.maxScale ?? 0,
    effectiveMinScale: d.effectiveMinScale ?? d.minScale ?? 0,
    effectiveMaxScale: d.effectiveMaxScale ?? d.maxScale ?? 0,
    capabilities: Array.isArray(d.capabilities)
      ? d.capabilities.join(',')
      : d.capabilities || '',
    objectIdField: oidField,
    supportsAdvancedQueries: Boolean(d.supportsAdvancedQueries),
    supportsStatistics: Boolean(d.supportsStatistics),
    hasAttachments: Boolean(d.hasAttachments),
    fieldCount: fields.length,
    fields: fields.slice(0, FIELD_LIMIT),
    fieldTypes: rawFields.slice(0, FIELD_LIMIT).map(summarizeField),
    rendererType: d.drawingInfo?.renderer?.type || null,
    ...(renderer ? { defaultRenderer: renderer } : {}),
    hasLabels: Boolean(d.drawingInfo?.labelingInfo?.length),
    // 只有要素图层且有序号字段才能建成 FeatureLayer 做客户端渲染
    canBeFeatureLayer: d.type === 'Feature Layer' && Boolean(oidField),
  };
}

// 服务级元数据里没有字段信息，逐层拉一次；层数太多就只给基础信息
function basicLayer(l) {
  return {
    id: l.id,
    name: l.name || l.alias || l.description || String(l.id),
    alias: l.alias || '',
    type: l.type || null,
    layerType: l.layerType || null,
    subtypeField: l.subtypeField || null,
    subtypeCount: Array.isArray(l.subtypes) ? l.subtypes.length : 0,
    ...(l.displayField ? { displayField: String(l.displayField) } : {}),
    geometryType: l.geometryType || null,
    spatialReference: l.spatialReference?.latestWkid ?? l.spatialReference?.wkid ?? null,
    ...(extentInfo(l.fullExtent || l.extent) ? { fullExtent: extentInfo(l.fullExtent || l.extent) } : {}),
    ...(Array.isArray(l.variables) && l.variables.length
      ? {
          variables: l.variables.slice(0, 24).map((v) => ({
            id: v.id ?? null,
            name: v.name || '',
            description: v.description || '',
            unit: v.unit || '',
          })),
        }
      : {}),
    ...(Array.isArray(l.volumes) && l.volumes.length ? { volumeCount: l.volumes.length } : {}),
    parentLayerId: l.parentLayerId ?? -1,
    minScale: l.minScale ?? 0,
    maxScale: l.maxScale ?? 0,
    effectiveMinScale: l.effectiveMinScale ?? l.minScale ?? 0,
    effectiveMaxScale: l.effectiveMaxScale ?? l.maxScale ?? 0,
    // 没有明细时按类型做保守判断，实际能否建成 FeatureLayer 由加载时的 load() 确认
    canBeFeatureLayer: l.type === 'Feature Layer',
    detailOmitted: true,
  };
}

function extentInfo(extent) {
  if (!extent || typeof extent !== 'object') return null;
  const xmin = Number(extent.xmin);
  const ymin = Number(extent.ymin);
  const xmax = Number(extent.xmax);
  const ymax = Number(extent.ymax);
  if (![xmin, ymin, xmax, ymax].every(Number.isFinite)) return null;
  const wkid =
    Number(extent.spatialReference?.latestWkid ?? extent.spatialReference?.wkid) || null;
  return { xmin, ymin, xmax, ymax, ...(wkid ? { spatialReference: wkid } : {}) };
}

// 服务入口：优先 MapServer（能整幅叠加、能 DynamicLayers），
// 退而用 FeatureServer（Hosted/ 下的托管要素服务只有这一个入口）
const SERVICE_ENDPOINTS = ['MapServer', 'FeatureServer'];

function endpointOfUrl(url) {
  if (/\/SceneServer\/?$/i.test(String(url || ''))) return 'SceneServer';
  return /\/FeatureServer\/?$/i.test(String(url || '')) ? 'FeatureServer' : 'MapServer';
}

async function serviceDocument(src, name, { serviceUrl } = {}) {
  // Portal 条目直接给出完整的 MapServer / FeatureServer 地址，不再拼 rest/services。
  if (serviceUrl) {
    const base = String(serviceUrl).replace(/\/+$/, '');
    const endpoint = endpointOfUrl(base);
    const data = await fetchJson(withToken(`${base}?f=json`, src.token));
    let layers = Array.isArray(data.layers) ? data.layers : [];
    // 部分 Enterprise SceneServer（例如 Voxel）根文档只有 layerType，没有 layers；
    // 图层清单在 /layers，单图层描述在 /layer。
    if (endpoint === 'SceneServer' && layers.length === 0) {
      for (const suffix of ['/layers?f=json', '/layer?f=json']) {
        try {
          const alt = await fetchJson(withToken(`${base}${suffix}`, src.token));
          if (Array.isArray(alt.layers) && alt.layers.length) {
            // /layers 清单里的图层通常不带 id，按数组顺序对应 SceneServer 图层号。
            layers = alt.layers.map((layer, index) => ({
              ...layer,
              id: layer.id ?? index,
            }));
            break;
          }
          if (alt && (alt.layerType || alt.name)) {
            layers = [{ ...alt, id: alt.id ?? 0 }];
            break;
          }
        } catch {
          /* 继续尝试下一个端点 */
        }
      }
    }
    if (layers.length === 0) throw new Error('服务没有图层');
    return { endpoint, data, layers, base };
  }

  let lastError = null;
  for (const endpoint of SERVICE_ENDPOINTS) {
    try {
      const data = await fetchJson(
        withToken(`${src.url}/rest/services/${name}/${endpoint}?f=json`, src.token)
      );
      const layers = Array.isArray(data.layers) ? data.layers : [];
      if (layers.length === 0) {
        lastError = new Error(`${endpoint} 没有图层`);
        continue;
      }
      return { endpoint, data, layers };
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(lastError?.message || '没有可用图层');
}

async function describeServiceUncached(source, serviceName, { layerId, serviceUrl } = {}) {
  const src = sourceOf(source);
  const name = String(serviceName || '').trim().replace(/^\/+/, '');
  const doc = await serviceDocument(src, name, { serviceUrl });
  const { endpoint, data, layers: rawLayers } = doc;
  const base = doc.base || `${src.url}/rest/services/${name}/${endpoint}`;
  const selectedOnly =
    layerId !== undefined && layerId !== null && String(layerId).trim() !== '';

  let layers = [];
  let detailsOmitted = false;

  // SceneServer 的子图层在 /layers/0，不是 MapServer 的 /0；
  // 直接请求 /0 会拿到服务级文档，类型、字段和空间参考都不对。
  // Voxel 的 /layers/0 依赖 root.json，部分 Enterprise 服务缺失该文件时
  // 只暴露 /layers/0/layer 或 /layer，这里依次回退。
  const layerDocUrls = (id) =>
    endpoint === 'SceneServer'
      ? [
          `${base}/layers/${id}?f=json`,
          `${base}/layers/${id}/layer?f=json`,
          `${base}/layer?f=json`,
        ]
      : [`${base}/${id}?f=json`];
  const fetchLayerDetail = async (id, raw) => {
    let lastError = null;
    for (const url of layerDocUrls(id)) {
      try {
        const detail = await fetchJson(withToken(url, src.token));
        return normalizeLayer({ ...detail, id: detail.id ?? id });
      } catch (err) {
        lastError = err;
      }
    }
    // 图层清单已经带完整描述时（Voxel 的 /layers 就是如此），直接使用清单项。
    if (raw && (raw.layerType || raw.fullExtent || raw.fields || raw.spatialReference)) {
      return normalizeLayer({ ...raw, id: raw.id ?? id });
    }
    throw lastError || new Error(`无法读取图层 ${id}`);
  };

  if (selectedOnly) {
    const id = Number(layerId);
    const target = rawLayers.find((l) => l.id === id);
    if (!target) throw new Error(`服务 ${name} 里没有 id 为 ${id} 的图层`);
    layers = [await fetchLayerDetail(id, target)];
  } else if (rawLayers.length <= DETAIL_LIMIT) {
    layers = await Promise.all(
      rawLayers.map(async (l) => {
        try {
          return await fetchLayerDetail(l.id, l);
        } catch {
          return basicLayer(l);
        }
      })
    );
  } else {
    layers = rawLayers.map(basicLayer);
    detailsOmitted = true;
  }

  const capabilities = Array.isArray(data.capabilities)
    ? data.capabilities.join(',')
    : data.capabilities || '';
  const hasFs = doc.base
    ? await hasFeatureServerUrl(src, base).catch(() => false)
    : await hasFeatureServer(src, name).catch(() => false);

  return {
    name,
    source: { id: src.id, name: src.name, url: src.url },
    endpoint,
    serviceUrl: base,
    mapName: data.mapName,
    description: data.serviceDescription || data.description || '',
    spatialReference:
      data.spatialReference?.latestWkid ??
      data.spatialReference?.wkid ??
      layers.find((layer) => layer.spatialReference != null)?.spatialReference ??
      null,
    fullExtent: data.fullExtent
      ? {
          xmin: data.fullExtent.xmin,
          ymin: data.fullExtent.ymin,
          xmax: data.fullExtent.xmax,
          ymax: data.fullExtent.ymax,
        }
      : null,
    // 服务的默认初始视野；fullExtent 可能被离群点拉大，自动定位优先用它
    initialExtent: extentInfo(data.initialExtent),
    capabilities,
    supportsDynamicLayers: Boolean(data.supportsDynamicLayers),
    supportsQuery: capabilities.split(',').includes('Query'),
    maxRecordCount: data.maxRecordCount ?? null,
    hasFeatureServer: hasFs,
    // layerId 筛选时 layers 只包含目标子图层，服务总图层数仍以原始清单为准。
    layerCount: rawLayers.length,
    detailsOmitted,
    detailLimit: DETAIL_LIMIT,
    ...(selectedOnly
      ? {
          serviceLayers: rawLayers.slice(0, 60).map((raw) => {
            const detail = layers.find((item) => String(item.id) === String(raw.id));
            if (!detail) return basicLayer(raw);
            return {
              ...basicLayer(raw),
              name: detail.name || raw.name || String(raw.id),
              alias: detail.alias || '',
              type: detail.type || null,
              layerType: detail.layerType || null,
              geometryType: detail.geometryType || null,
              spatialReference: detail.spatialReference ?? null,
              fieldCount: detail.fieldCount,
              canBeFeatureLayer: detail.canBeFeatureLayer,
            };
          }),
        }
      : {}),
    layers,
  };
}

function cloneJson(value) {
  if (value === null || value === undefined) return value;
  return typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

async function describeService(source, serviceName, options = {}) {
  const src = sourceOf(source);
  const name = String(serviceName || '').trim().replace(/^\/+/, '');
  const key = `${sourceKey(src)}|${name}|${options.layerId ?? ''}|${options.serviceUrl || ''}`;
  const hit = describeCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return cloneJson(hit.value);
  }
  const value = await describeServiceUncached(source, serviceName, options);
  cacheSet(describeCache, key, { at: Date.now(), value });
  return cloneJson(value);
}

module.exports = {
  listServices,
  describeService,
  hasFeatureServer,
  hasFeatureServerUrl,
  fetchJson,
  withToken,
  sourceOf,
};
