// ArcGIS Enterprise Portal 客户端：账号密码换 token、搜索服务条目。
// 只做 Portal 内容浏览；服务的元数据和图层仍由 arcgis.cjs 处理。
const { fetchWithFallback, describeFetchError } = require('./net.cjs');
const { normalizePortalUrl } = require('./portal-url.cjs');

const tokenCache = new Map(); // portal|username -> { token, expiresAt }
const DEFAULT_SEARCH_TYPES = [
  'Map Service',
  'Feature Service',
  'Scene Service',
  'Image Service',
  'WMS',
  'WMTS',
  'WFS',
  'Vector Tile Service',
  'OGCFeatureServer',
  '3DTiles Service',
  'Oriented Imagery Layer',
  'GeoJSON',
  'CSV',
  'Tile Layer',
  'Web Map',
  'Web Scene',
];

function isAuthTokenError(err) {
  const code = Number(err?.code);
  if ([401, 403, 498, 499].includes(code)) return true;
  return /invalid.*token|token.*(?:invalid|expired|required|过期|无效)|498|499/i.test(
    String(err?.message || '')
  );
}

function tokenKey(portal, username) {
  return `${normalizePortalUrl(portal)}|${String(username || '').trim()}`;
}

function clearToken(source) {
  const portal = normalizePortalUrl(source?.url);
  const username = String(source?.username || '').trim();
  if (portal) tokenCache.delete(tokenKey(portal, username));
}

async function generateToken(portal, username, password, { timeoutMs = 30_000 } = {}) {
  const base = normalizePortalUrl(portal);
  if (!base) throw new Error('Portal 地址不能为空');
  if (!username || !password) throw new Error('Portal 需要用户名和密码');
  const body = new URLSearchParams({
    username,
    password,
    referer: new URL(base).origin,
    expiration: '60',
    f: 'json',
  });
  let res;
  try {
    res = await fetchWithFallback(`${base}/sharing/rest/generateToken`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(Math.max(500, Number(timeoutMs) || 30_000)),
    });
  } catch (err) {
    throw new Error(`无法连接 Portal（${base}）：${describeFetchError(err)}`);
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Portal 返回非 JSON：${text.slice(0, 200)}`);
  }
  if (!data.token) {
    const msg = data?.error?.message || data?.message || text.slice(0, 200);
    throw new Error(`Portal 登录失败：${msg}`);
  }
  const entry = {
    token: data.token,
    expiresAt: Number(data.expires) || Date.now() + 30 * 60_000,
  };
  tokenCache.set(tokenKey(base, username), entry);
  return entry;
}

async function ensureToken(source, { force = false, timeoutMs = 30_000 } = {}) {
  const portal = normalizePortalUrl(source?.url);
  const username = String(source?.username || '').trim();
  const password = String(source?.password || '');
  if (!force) {
    const hit = tokenCache.get(tokenKey(portal, username));
    if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token;
    if (source?.token) return String(source.token);
  }
  if (!username || !password) {
    if (source?.token) return String(source.token);
    throw new Error('Portal 连接缺少用户名/密码或 Token');
  }
  const entry = await generateToken(portal, username, password, { timeoutMs });
  return entry.token;
}

async function withOptionalPortalToken(source, fn) {
  if (!source?.token && !String(source?.username || '').trim()) return fn('');
  if (!source?.token && !String(source?.password || '')) return fn('');
  return withPortalToken(source, fn);
}

// 用当前 token 执行操作；遇到 token 失效时清缓存、重新换 token 并重试一次。
async function withPortalToken(source, fn) {
  try {
    const token = await ensureToken(source);
    return await fn(token);
  } catch (err) {
    if (!isAuthTokenError(err) || !source?.username || !source?.password) throw err;
    clearToken(source);
    const token = await ensureToken(source, { force: true });
    return fn(token);
  }
}

function classifyPortalError(err) {
  const code = String(err?.code || err?.cause?.code || '').toUpperCase();
  const message = String(err?.message || err || '');
  const text = `${code} ${message}`;
  if (
    /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|UND_ERR_CONNECT_TIMEOUT/.test(
      text
    )
  ) {
    return 'offline';
  }
  if (
    /CERT|SSL|TLS|SELF_SIGNED|certificate/i.test(text) ||
    /证书|证书验证|self-signed/i.test(message)
  ) {
    return 'error';
  }
  if (
    [401, 403, 498, 499].includes(Number(err?.code)) ||
    /登录失败|缺少用户名|未登录|token|过期|invalid.*token/i.test(message)
  ) {
    return 'auth-required';
  }
  return 'error';
}

function healthErrorMessage(err) {
  return describeFetchError(err);
}

// 检查门户是否可达、token 是否有效。只做轻量请求，不读写业务数据。
async function checkPortal(source = {}) {
  const base = normalizePortalUrl(source.url);
  const started = Date.now();
  if (!base) {
    return {
      status: 'offline',
      url: '',
      error: 'Portal 地址为空',
      code: '',
      latencyMs: 0,
      checkedAt: Date.now(),
    };
  }

  try {
    const res = await fetchWithFallback(`${base}/sharing/rest/info?f=json`, {
      signal: AbortSignal.timeout(12_000),
    });
    const text = await res.text();
    if (res.status >= 500) {
      return {
        status: 'error',
        url: base,
        error: `Portal 返回 HTTP ${res.status}`,
        httpStatus: res.status,
        latencyMs: Date.now() - started,
        checkedAt: Date.now(),
      };
    }
    try {
      JSON.parse(text);
    } catch {
      return {
        status: 'error',
        url: base,
        error: 'Portal 返回的不是 JSON',
        latencyMs: Date.now() - started,
        checkedAt: Date.now(),
      };
    }
  } catch (err) {
    return {
      status: 'offline',
      url: base,
      error: healthErrorMessage(err),
      code: err?.cause?.code || err?.code || '',
      latencyMs: Date.now() - started,
      checkedAt: Date.now(),
    };
  }

  // 已登录或配置了账号密码时，再验证一次 token；否则只确认门户可达。
  if (source.signedIn || (source.username && source.password)) {
    try {
      const self = await withPortalToken(source, (token) =>
        portalJson(`${base}/sharing/rest/portals/self`, token)
      );
      return {
        status: 'online',
        url: base,
        signedIn: true,
        userName: self?.user?.username || source.username || '',
        fullName: self?.user?.fullName || '',
        latencyMs: Date.now() - started,
        checkedAt: Date.now(),
      };
    } catch (err) {
      return {
        status: classifyPortalError(err),
        url: base,
        signedIn: false,
        error: healthErrorMessage(err),
        code: err?.code || '',
        latencyMs: Date.now() - started,
        checkedAt: Date.now(),
      };
    }
  }

  return {
    status: 'online',
    url: base,
    signedIn: false,
    latencyMs: Date.now() - started,
    checkedAt: Date.now(),
  };
}

async function portalJson(url, token, { force = false } = {}) {
  const target = new URL(url);
  target.searchParams.set('f', 'json');
  if (token) target.searchParams.set('token', token);
  let res;
  try {
    res = await fetchWithFallback(target.toString(), { signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new Error(`无法连接 Portal：${describeFetchError(err)}`);
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Portal 返回非 JSON：${text.slice(0, 200)}`);
  }
  if (data?.error) {
    const err = new Error(data.error.message || 'Portal 请求失败');
    err.code = data.error.code;
    throw err;
  }
  return data;
}

function luceneQuoted(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

async function searchItemsPage(
  source,
  { query = '', types = DEFAULT_SEARCH_TYPES, num = 100, start = 1 } = {}
) {
  const portal = normalizePortalUrl(source.url);
  if (!portal) throw new Error('Portal 地址不能为空');
  const pageStart =
    Number.isFinite(Number(start)) && Number(start) >= 1 ? Math.floor(Number(start)) : 1;
  const pageNum =
    Number.isFinite(Number(num)) && Number(num) > 0 ? Math.floor(Number(num)) : 100;
  const typeQuery = types.map((type) => `type:"${luceneQuoted(type)}"`).join(' OR ');
  let q = `(${typeQuery})`;
  const text = String(query || '').trim();
  if (text) {
    const term = luceneQuoted(text);
    q += ` AND (title:"${term}" OR tags:"${term}")`;
  }
  const url =
    `${portal}/sharing/rest/search?q=${encodeURIComponent(q)}` +
    `&num=${pageNum}&start=${pageStart}&sortField=title&sortOrder=asc`;
  const data = await withOptionalPortalToken(source, (token) => portalJson(url, token));
  const items = (Array.isArray(data.results) ? data.results : []).filter(
    (item) => item && item.id
  );
  const rawTotal = Number(data.total);
  const total =
    Number.isFinite(rawTotal) && rawTotal >= 0 ? Math.floor(rawTotal) : items.length;
  let nextStart = null;
  const rawNext = Number(data.nextStart);
  if (Number.isFinite(rawNext) && rawNext > pageStart) {
    nextStart = rawNext;
  } else if (items.length > 0 && pageStart + items.length - 1 < total) {
    nextStart = pageStart + items.length;
  }
  return {
    items,
    total,
    start: pageStart,
    num: pageNum,
    nextStart,
    hasMore: nextStart !== null,
  };
}

async function searchItems(source, options = {}) {
  const page = await searchItemsPage(source, options);
  return page.items;
}

async function itemData(source, itemId) {
  const portal = normalizePortalUrl(source.url);
  return withOptionalPortalToken(source, (token) =>
    portalJson(`${portal}/sharing/rest/content/items/${encodeURIComponent(itemId)}/data`, token)
  );
}

async function getItem(source, itemId) {
  const base = normalizePortalUrl(source.url);
  return withOptionalPortalToken(source, (token) =>
    portalJson(`${base}/sharing/rest/content/items/${encodeURIComponent(itemId)}`, token)
  );
}

// 把 Portal 的 baseMap / Web Map 的 baseMap 统一成运行时可用的底图定义。
function normalizeBaseMap(raw) {
  if (!raw || !Array.isArray(raw.baseMapLayers)) return null;
  const layers = [];
  const referenceLayers = [];
  let spatialReference = 3857;
  const convert = (item) => {
    if (!item) return null;
    if (item.styleUrl && (item.layerType === 'VectorTileLayer' || item.type === 'VectorTileLayer')) {
      return {
        type: 'vector-tile',
        styleUrl: item.styleUrl,
        title: item.title || '底图',
        opacity: item.opacity ?? 1,
      };
    }
    if (!item.url) return null;
    // 3D 底图里的 ArcGISSceneServiceLayer 是 SceneLayer，不是 MapImageLayer
    if (/\/SceneServer\//i.test(item.url)) {
      return {
        type: 'scene',
        url: item.url,
        title: item.title || '底图',
        opacity: item.opacity ?? 1,
      };
    }
    return {
      type: 'map-image',
      url: item.url,
      title: item.title || '底图',
      opacity: item.opacity ?? 1,
    };
  };
  for (const item of raw.baseMapLayers) {
    const layer = convert(item);
    if (!layer) continue;
    layers.push(layer);
    if (item.url) {
      const sr =
        item.resourceInfo?.fullExtent?.spatialReference?.latestWkid ||
        item.resourceInfo?.fullExtent?.spatialReference?.wkid ||
        item.tileInfo?.spatialReference?.latestWkid ||
        item.tileInfo?.spatialReference?.wkid;
      if (sr === 4490 || sr === 3857 || sr === 102100) {
        spatialReference = sr === 102100 ? 3857 : sr;
      }
    }
  }
  if (Array.isArray(raw.referenceLayers)) {
    for (const item of raw.referenceLayers) {
      const layer = convert(item);
      if (layer) referenceLayers.push(layer);
    }
  }
  if (!layers.length) return null;
  return {
    title: raw.title || 'Portal 默认底图',
    spatialReference,
    baseMapLayers: layers,
    ...(referenceLayers.length ? { referenceLayers } : {}),
  };
}

// Portal 底图库：basemapGalleryGroupQuery 是一个 group 查询，组内条目通常是 Web Map。
// 逐个读取 Web Map 的 data.baseMap，得到标题、空间参考和底图图层。
const BASEMAPS_CACHE_TTL_MS = 5 * 60_000;
const BASEMAPS_CACHE_MAX = 32;
const BASEMAPS_FETCH_CONCURRENCY = 4;
const BASEMAPS_FAILURE_TTL_MS = 60_000;
const basemapsCache = new Map(); // portal|username -> { expiresAt, value, pending }

async function loadBasemaps(source) {
  const base = normalizePortalUrl(source.url);
  const token = await ensureToken(source);
  const self = await withPortalToken(source, (t) =>
    portalJson(`${base}/sharing/rest/portals/self`, t)
  );
  const list = [];
  const seen = new Set();

  const add = (item) => {
    const def = normalizeBaseMap(item?.baseMap || item);
    if (!def) return;
    const id = String(item?.id || item?.itemId || def.title);
    if (seen.has(id)) return;
    seen.add(id);
    list.push({ id, ...def });
  };

  add({ id: 'default', baseMap: self?.defaultBasemap, title: self?.defaultBasemap?.title });
  if (self?.defaultVectorBasemap) {
    add({ id: 'default-vector', baseMap: self.defaultVectorBasemap, title: self.defaultVectorBasemap.title });
  }

  const groupQuery =
    self?.basemapGalleryGroupQuery || self?.vectorBasemapGalleryGroupQuery || '';
  if (groupQuery) {
    try {
      const groups = await portalJson(
        `${base}/sharing/rest/community/groups?q=${encodeURIComponent(groupQuery)}&num=20`,
        token
      );
      const group = (groups.results || [])[0];
      if (group) {
        const items = await portalJson(
          `${base}/sharing/rest/search?q=${encodeURIComponent(`group:${group.id}`)}&num=100`,
          token
        );
        const webMaps = (items.results || []).filter((item) => item && item.type === 'Web Map');
        const loaded = new Array(webMaps.length).fill(null);
        let cursor = 0;
        const worker = async () => {
          while (cursor < webMaps.length) {
            const index = cursor;
            cursor += 1;
            const item = webMaps[index];
            try {
              const data = await portalJson(
                `${base}/sharing/rest/content/items/${item.id}/data`,
                token
              );
              const def = normalizeBaseMap(data?.baseMap);
              if (def) loaded[index] = { item, data, def };
            } catch {
              /* 单个 Web Map 读取失败不影响其他底图 */
            }
          }
        };
        await Promise.all(
          Array.from(
            { length: Math.min(BASEMAPS_FETCH_CONCURRENCY, webMaps.length) },
            () => worker()
          )
        );
        for (const entry of loaded) {
          if (!entry) continue;
          const { item, data, def } = entry;
          const id = String(item.id);
          if (seen.has(id)) continue;
          seen.add(id);
          list.push({
            id,
            title: item.title || def.title,
            spatialReference:
              Number(data?.spatialReference?.latestWkid || data?.spatialReference?.wkid) ||
              def.spatialReference,
            baseMapLayers: def.baseMapLayers,
            ...(def.referenceLayers ? { referenceLayers: def.referenceLayers } : {}),
          });
        }
      }
    } catch {
      /* 没有底图组时只返回默认底图 */
    }
  }
  return list;
}

async function basemaps(source, options = {}) {
  const url = normalizePortalUrl(source?.url);
  if (!url) return [];
  const username = String(source?.username || '').trim();
  const key = `${url}|${username}`;
  const now = Date.now();
  const timeoutMs =
    Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
      ? Math.floor(Number(options.timeoutMs))
      : 0;
  const hit = basemapsCache.get(key);
  if (hit) {
    if (hit.pending) return hit.pending;
    if (hit.expiresAt > now) {
      if (hit.error) throw hit.error;
      return hit.value;
    }
    basemapsCache.delete(key);
  }
  const entry = { expiresAt: 0, value: null, pending: null, error: null };
  const work = loadBasemaps(source);
  let timer = null;
  const limited =
    timeoutMs > 0
      ? Promise.race([
          work,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              const error = new Error(`Portal 底图库查询超时（${timeoutMs} ms）`);
              error.code = 'ETIMEDOUT';
              reject(error);
            }, timeoutMs);
            timer.unref?.();
          }),
        ])
      : work;
  entry.pending = limited.then(
    (value) => {
      if (timer) clearTimeout(timer);
      entry.pending = null;
      entry.value = value;
      entry.error = null;
      entry.expiresAt = Date.now() + BASEMAPS_CACHE_TTL_MS;
      return value;
    },
    (err) => {
      if (timer) clearTimeout(timer);
      if (basemapsCache.get(key) === entry) {
        entry.pending = null;
        entry.value = null;
        entry.error = err;
        entry.expiresAt = Date.now() + BASEMAPS_FAILURE_TTL_MS;
      }
      throw err;
    }
  );
  basemapsCache.set(key, entry);
  for (const [cacheKey, item] of basemapsCache) {
    if (cacheKey !== key && !item.pending && item.expiresAt <= now) basemapsCache.delete(cacheKey);
  }
  while (basemapsCache.size > BASEMAPS_CACHE_MAX) {
    const oldest = basemapsCache.keys().next().value;
    if (oldest === key) break;
    basemapsCache.delete(oldest);
  }
  return entry.pending;
}

// 登录成功后读取门户和用户信息，供标题栏账户菜单显示。
async function portalInfo(portal, token) {
  const base = normalizePortalUrl(portal);
  const self = await portalJson(`${base}/sharing/rest/portals/self`, token);
  const user = await portalJson(`${base}/sharing/rest/community/self`, token).catch(() => null);
  return {
    portalName: String(self?.name || self?.portalName || '').trim() || base,
    portalVersion: String(self?.currentVersion || '').trim(),
    username: String(user?.username || '').trim(),
    fullName: String(user?.fullName || user?.username || '').trim(),
    role: String(user?.role || '').trim(),
  };
}

async function signIn(profile = {}) {
  const base = normalizePortalUrl(profile.url);
  const username = String(profile.username || '').trim();
  const password = String(profile.password || '');
  const entry = await generateToken(base, username, password);
  const info = await portalInfo(base, entry.token);
  return { token: entry.token, expiresAt: entry.expiresAt, ...info };
}

module.exports = {
  DEFAULT_SEARCH_TYPES,
  normalizePortalUrl,
  generateToken,
  ensureToken,
  clearToken,
  checkPortal,
  classifyPortalError,
  searchItems,
  searchItemsPage,
  itemData,
  getItem,
  basemaps,
  portalInfo,
  signIn,
  isAuthTokenError,
};
