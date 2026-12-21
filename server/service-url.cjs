// ArcGIS REST 服务 URL 的规范化和主机判断。
// Agent 可以直接把服务 URL 传给 add_service_to_map / describe_service。
const REST_ENDPOINTS = 'MapServer|FeatureServer|SceneServer|ImageServer|VectorTileServer|OGCFeatureServer';

function hostOf(value) {
  try {
    return new URL(String(value)).host.toLowerCase();
  } catch {
    return '';
  }
}

// 同一个主机的 Portal 和 Server 视为可信：把活动 Portal token 发给它。
function samePortalHost(portalUrl, serviceUrl) {
  const portalHost = hostOf(portalUrl);
  const serviceHost = hostOf(serviceUrl);
  return Boolean(portalHost && serviceHost && portalHost === serviceHost);
}

// Portal item（有 item id）属于当前 Portal，即使服务在联邦服务器上也可以用 token。
// 裸 URL 只有和活动 Portal 同主机时才用 token，避免把 token 发到任意地址。
function shouldUsePortalToken(profile, item) {
  if (!profile) return false;
  if (item?.id) return true;
  return samePortalHost(profile.url, item?.url);
}

// 服务根 / 子图层 URL → { url, layerId }
//   .../MapServer                 → 根
//   .../MapServer/0               → 根 + 0
//   .../SceneServer/layers/1      → 根 + 1
//   .../MapServer/WMSServer?...   → 保留 WMS 查询串，不拆子图层
function normalizeServiceRef(value) {
  const raw = String(value || '').trim();
  if (!/^https?:\/\//i.test(raw)) return { url: raw, layerId: undefined };

  let url;
  try {
    url = new URL(raw);
  } catch {
    return { url: raw.replace(/\/+$/, ''), layerId: undefined };
  }

  const path = url.pathname.replace(/\/+$/, '');
  const pattern = new RegExp(
    `^(.*?\\/(?:${REST_ENDPOINTS}))(?:\\/(?:layers\\/)?(\\d+))?$`,
    'i'
  );
  const match = path.match(pattern);
  if (!match) return { url: url.toString().replace(/\/+$/, ''), layerId: undefined };

  const basePath = match[1];
  const layerId = match[2] !== undefined ? Number(match[2]) : undefined;
  const isWms = /\/WMSServer$/i.test(basePath) || /[?&]service=WMS/i.test(url.search);

  if (!isWms) {
    // 服务根地址不需要 f / token 查询参数；describeService 会自己拼。
    url.searchParams.delete('f');
    url.searchParams.delete('token');
  }
  url.pathname = basePath;
  url.hash = '';

  return { url: url.toString().replace(/\/+$/, ''), layerId };
}

// .../services/USA/MapServer → USA；.../services/Hosted/sanguof/FeatureServer → sanguof
function serviceNameFromUrl(value) {
  const raw = String(value || '');
  try {
    if (/\/WMTS(\?|\/|$)/i.test(raw) || /[?&]service=WMTS/i.test(raw)) return 'WMTS';
    if (/\/WFSServer(\?|\/|$)/i.test(raw) || /[?&]service=WFS/i.test(raw)) return 'WFS';
    const path = new URL(raw)
      .pathname.replace(/\/+$/, '')
      .replace(/\/WMSServer$/i, '')
      .replace(/\/(?:layers\/)?\d+$/i, '');
    if (/\.geojson$/i.test(path)) {
      const name = path.split('/').pop().replace(/\.geojson$/i, '');
      return name || 'GeoJSON';
    }
    if (/\.csv$/i.test(path)) {
      const name = path.split('/').pop().replace(/\.csv$/i, '');
      return name || 'CSV';
    }
    const match = path.match(
      /\/([^/]+)\/(?:MapServer|FeatureServer|SceneServer|ImageServer|VectorTileServer|OGCFeatureServer)$/i
    );
    if (match) return decodeURIComponent(match[1]);
    return /\/WMSServer$/i.test(raw) ? 'WMS' : '';
  } catch {
    return '';
  }
}

// 原始 URL 的 item.title 就是 URL；优先用服务元数据里的 mapName，再退回 URL 里的服务名。
function displayNameForItem(item, info) {
  const title = String(item?.title || '').trim();
  if (title && !/^https?:\/\//i.test(title)) return title;
  const mapName = String(info?.mapName || '').trim();
  if (mapName) return mapName;
  return serviceNameFromUrl(item?.url) || '服务';
}

module.exports = {
  hostOf,
  samePortalHost,
  shouldUsePortalToken,
  normalizeServiceRef,
  serviceNameFromUrl,
  displayNameForItem,
};
