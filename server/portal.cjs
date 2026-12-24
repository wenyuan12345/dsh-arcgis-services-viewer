// ArcGIS Enterprise Portal 客户端：账号密码换 token、搜索服务条目。
// 只做 Portal 内容浏览；服务的元数据和图层仍由 arcgis.cjs 处理。
const { fetchWithFallback, describeFetchError } = require('./net.cjs');

const tokenCache = new Map(); // portal|username -> { token, expiresAt }
const tokenRefreshListeners = new Set();

function onTokenRefresh(listener) {
  if (typeof listener !== 'function') return () => {};
  tokenRefreshListeners.add(listener);
  return () => tokenRefreshListeners.delete(listener);
}

function notifyTokenRefresh(portal, username) {
  const payload = { url: normalizePortalUrl(portal), username: String(username || '') };
  for (const listener of tokenRefreshListeners) {
    try {
      listener(payload);
    } catch {
      /* ignore */
    }
  }
}

function isAuthTokenError(err) {
  const code = Number(err?.code);
  if ([401, 403, 498, 499].includes(code)) return true;
  return /invalid.*token|token.*(?:invalid|expired|required|过期|无效)|498|499/i.test(
    String(err?.message || '')
  );
}

function normalizePortalUrl(value) {
  let url = String(value || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  url = url.replace(/\/sharing\/rest$/i, '').replace(/\/home$/i, '');
  return url.replace(/\/+$/, '');
}

function tokenKey(portal, username) {
  return `${normalizePortalUrl(portal)}|${String(username || '').trim()}`;
}

function clearToken(source) {
  const portal = normalizePortalUrl(source?.url);
  const username = String(source?.username || '').trim();
  if (portal) tokenCache.delete(tokenKey(portal, username));
}

async function generateToken(portal, username, password) {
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
      signal: AbortSignal.timeout(30_000),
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
  notifyTokenRefresh(base, username);
  return entry;
}

async function ensureToken(source, { force = false } = {}) {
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
  const entry = await generateToken(portal, username, password);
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

// Portal 写入接口（addItem / update / share）用 POST 表单。
async function portalPost(url, token, params = {}) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) body.set(key, value.join(','));
    else if (typeof value === 'object') body.set(key, JSON.stringify(value));
    else body.set(key, String(value));
  }
  if (token) body.set('token', token);
  body.set('f', 'json');
  let res;
  try {
    res = await fetchWithFallback(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(60_000),
    });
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
    const err = new Error(data.error.message || 'Portal 写入失败');
    err.code = data.error.code;
    throw err;
  }
  return data;
}

async function portalUser(source, token) {
  const base = normalizePortalUrl(source.url);
  const self = await portalJson(`${base}/sharing/rest/portals/self`, token);
  const username = String(self?.user?.username || '').trim();
  if (!username) throw new Error('Portal 未返回当前用户，请重新登录后再保存');
  return { base, username, self };
}

// 在当前用户内容里新建 item。Web Map / Web Scene 的 data 稍后单独 update。
async function addItem(source, fields = {}) {
  return withPortalToken(source, async (token) => {
    const { base, username } = await portalUser(source, token);
    const result = await portalPost(
      `${base}/sharing/rest/content/users/${encodeURIComponent(username)}/addItem`,
      token,
      fields
    );
    if (!result?.success || !result.id) {
      throw new Error(result?.message || 'Portal 创建条目失败');
    }
    return { id: String(result.id), owner: username, ...fields };
  });
}

// 更新 item 元数据或 data；同一接口，data 作为 JSON 字符串提交。
async function updateItem(source, itemId, fields = {}) {
  return withPortalToken(source, async (token) => {
    const { base, username } = await portalUser(source, token);
    const result = await portalPost(
      `${base}/sharing/rest/content/users/${encodeURIComponent(username)}/items/${encodeURIComponent(itemId)}/update`,
      token,
      fields
    );
    if (!result?.success) throw new Error(result?.message || 'Portal 更新条目失败');
    return result;
  });
}

async function shareItem(source, itemId, { access = 'private' } = {}) {
  return withPortalToken(source, async (token) => {
    const base = normalizePortalUrl(source.url);
    const org = access === 'org' || access === 'public';
    const everyone = access === 'public';
    const result = await portalPost(
      `${base}/sharing/rest/content/items/${encodeURIComponent(itemId)}/share`,
      token,
      { org, everyone, groups: '' }
    );
    // Portal 的 share 接口没有 success 字段，成功时返回 itemId 和 notSharedWith。
    if (!result?.itemId) throw new Error(result?.message || 'Portal 共享设置失败');
    if (Array.isArray(result.notSharedWith) && result.notSharedWith.length) {
      throw new Error(`部分内容未能共享：${result.notSharedWith.join('、')}`);
    }
    return result;
  });
}

function luceneQuoted(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

async function searchItems(source, { query = '', types = ['Map Service', 'Feature Service'], num = 100 } = {}) {
  const portal = normalizePortalUrl(source.url);
  if (!portal) throw new Error('Portal 地址不能为空');
  const typeQuery = types.map((type) => `type:"${luceneQuoted(type)}"`).join(' OR ');
  let q = `(${typeQuery})`;
  const text = String(query || '').trim();
  if (text) {
    const term = luceneQuoted(text);
    q += ` AND (title:"${term}" OR tags:"${term}")`;
  }
  const url =
    `${portal}/sharing/rest/search?q=${encodeURIComponent(q)}` +
    `&num=${num}&sortField=title&sortOrder=asc`;
  const data = await withOptionalPortalToken(source, (token) => portalJson(url, token));
  return (Array.isArray(data.results) ? data.results : []).filter((item) => item && item.id);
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

// Portal 的组织默认底图：优先 defaultBasemap（栅格），其次 defaultVectorBasemap。
async function defaultBasemap(source) {
  const base = normalizePortalUrl(source.url);
  const self = await withPortalToken(source, (token) =>
    portalJson(`${base}/sharing/rest/portals/self`, token)
  );
  const raw = self?.defaultBasemap || self?.defaultVectorBasemap;
  return normalizeBaseMap(raw);
}

// Portal 底图库：basemapGalleryGroupQuery 是一个 group 查询，组内条目通常是 Web Map。
// 逐个读取 Web Map 的 data.baseMap，得到标题、空间参考和底图图层。
const BASEMAPS_CACHE_TTL_MS = 5 * 60_000;
const BASEMAPS_CACHE_MAX = 32;
const BASEMAPS_FETCH_CONCURRENCY = 4;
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

async function basemaps(source) {
  const url = normalizePortalUrl(source?.url);
  if (!url) return [];
  const username = String(source?.username || '').trim();
  const key = `${url}|${username}`;
  const now = Date.now();
  const hit = basemapsCache.get(key);
  if (hit) {
    if (hit.pending) return hit.pending;
    if (hit.expiresAt > now) return hit.value;
    basemapsCache.delete(key);
  }
  const entry = { expiresAt: 0, value: null, pending: null };
  entry.pending = loadBasemaps(source).then(
    (value) => {
      entry.pending = null;
      entry.value = value;
      entry.expiresAt = Date.now() + BASEMAPS_CACHE_TTL_MS;
      return value;
    },
    (err) => {
      if (basemapsCache.get(key) === entry) basemapsCache.delete(key);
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

// Portal 3D 底图库：3DBasemapGalleryGroupQuery 组内是 Web Scene，取 baseMap。
async function sceneBasemaps(source) {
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

  const groupQuery =
    self?.['3DBasemapGalleryGroupQuery'] || self?.default3DBasemapQuery || '';
  const base2d = normalizeBaseMap(self?.defaultBasemap)?.baseMapLayers || [];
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
        for (const item of items.results || []) {
          if (item.type !== 'Web Scene') continue;
          try {
            const data = await portalJson(
              `${base}/sharing/rest/content/items/${item.id}/data`,
              token
            );
            const def = normalizeBaseMap(data?.baseMap);
            if (!def) continue;
            // 3D 底图的 VectorTileLayer 在离线/无 token 时常常 invalid style；
            // 用 Portal 2D 默认底图铺底，保留 3D 的 SceneLayer（标注/建筑）。
            const layers = def.baseMapLayers.filter((layer) => layer.type !== 'vector-tile');
            const baseMapLayers = [...base2d, ...layers];
            if (!baseMapLayers.length) continue;
            const id = String(item.id);
            if (seen.has(id)) continue;
            seen.add(id);
            list.push({
              id,
              title: item.title || def.title,
              spatialReference:
                Number(data?.spatialReference?.latestWkid || data?.spatialReference?.wkid) ||
                def.spatialReference,
              baseMapLayers,
              ...(def.referenceLayers ? { referenceLayers: def.referenceLayers } : {}),
            });
          } catch {
            /* 单个 Web Scene 读取失败不影响其他底图 */
          }
        }
      }
    } catch {
      /* 没有 3D 底图组时只返回默认底图 */
    }
  }
  if (!list.length && self?.defaultBasemap) {
    add({ id: 'default', baseMap: self.defaultBasemap, title: self.defaultBasemap.title });
  }
  return list;
}

function extractPrintingServices(self, base) {
  const helper = self?.helperServices || {};
  const raw = [];
  const keys = new Set(['printingService', 'printingService2D', 'print', 'printTask']);
  for (const key of Object.keys(helper)) {
    if (/print/i.test(key)) keys.add(key);
  }
  for (const key of keys) {
    const value = helper[key];
    if (!value) continue;
    if (Array.isArray(value)) raw.push(...value);
    else raw.push(value);
  }
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    const rawUrl =
      typeof entry === 'string'
        ? entry.trim()
        : String(entry?.url || entry?.serviceUrl || '').trim();
    if (!rawUrl) continue;
    let url = '';
    try {
      url = new URL(rawUrl, base.endsWith('/') ? base : `${base}/`).toString();
    } catch {
      continue;
    }
    if (!/^https?:\/\//i.test(url)) continue;
    url = url.replace(/\/+$/, '');
    const key = url.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      url,
      title: String(entry?.title || entry?.name || '').trim(),
    });
  }
  return out;
}

// 登录 Portal 后读取 portals/self 的 helperServices.printingService，
// 自动发现门户配套的 PrintingTools 打印服务地址。
async function printingServices(source = {}) {
  const base = normalizePortalUrl(source?.url);
  if (!base || !source?.signedIn) return [];
  const self = await withPortalToken(source, (token) =>
    portalJson(`${base}/sharing/rest/portals/self`, token)
  );
  return extractPrintingServices(self, base);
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
  normalizePortalUrl,
  generateToken,
  ensureToken,
  clearToken,
  checkPortal,
  classifyPortalError,
  searchItems,
  itemData,
  getItem,
  addItem,
  updateItem,
  shareItem,
  defaultBasemap,
  basemaps,
  sceneBasemaps,
  printingServices,
  portalInfo,
  signIn,
  onTokenRefresh,
  isAuthTokenError,
};
