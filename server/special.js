// Non-standard ArcGIS Portal item kinds (WMTS / WMS / WFS / GeoJSON / CSV / 3D Tiles ...).
function xmlText(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

async function fetchText(url, token = '') {
  const target = new URL(url);
  if (token) target.searchParams.set('token', token);
  const res = await fetch(target.toString(), { signal: AbortSignal.timeout(30_000) });
  return res.text();
}

async function fetchJson(url, token = '') {
  const text = await fetchText(url, token);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`服务返回非 JSON：${text.slice(0, 160)}`);
  }
}

export function isGeoJsonItem(item = {}) {
  return /^geojson$/i.test(String(item.type || ''));
}

export function isCsvItem(item = {}) {
  return /^csv$/i.test(String(item.type || ''));
}

export function specialPortalKind(item = {}, modeValue = 'auto') {
  const url = String(item.url || '');
  const type = String(item.type || '');
  if (modeValue === 'tile' || /^tile layer$/i.test(type)) return 'tile';
  if (
    modeValue === 'wmts' ||
    /^wmts$/i.test(type) ||
    /\/WMTS(\?|\/|$)/i.test(url) ||
    /[?&]service=WMTS/i.test(url)
  ) {
    return 'wmts';
  }
  if (isGeoJsonItem(item) || /\.geojson(\?|$)/i.test(url) || modeValue === 'geojson') return 'geojson';
  if (modeValue === 'csv' || isCsvItem(item) || /\.csv(\?|$)/i.test(url)) return 'csv';
  if (
    modeValue === 'wfs' ||
    /^wfs$/i.test(type) ||
    /\/WFSServer(\?|\/|$)/i.test(url) ||
    /[?&]service=WFS/i.test(url) ||
    /\/wfs(\?|\/|$)/i.test(url)
  ) {
    return 'wfs';
  }
  if (
    modeValue === '3dtiles' ||
    /^3dtiles service$/i.test(type) ||
    /\/3DTilesServer(\/|\?|$)/i.test(url) ||
    /\/tileset\.json(\?|$)/i.test(url)
  ) {
    return '3dtiles';
  }
  if (/^imagery tile layer$/i.test(type)) return 'imagery-tile';
  if (
    modeValue === 'imagery-tile' &&
    (/^image service$/i.test(type) || /\/ImageServer(\/|$)/i.test(url))
  ) {
    return 'imagery-tile';
  }
  if (/^image service$/i.test(type) || /\/ImageServer(\/|$)/i.test(url)) return 'imagery';
  if (/^wms$/i.test(type) || /\/WMSServer(\?|$)/i.test(url) || /[?&]service=WMS/i.test(url)) {
    return 'wms';
  }
  if (/^vector tile service$/i.test(type) || /\/VectorTileServer(\/|$)/i.test(url)) {
    return 'vector-tile';
  }
  if (/^ogcfeatureserver$/i.test(type) || /\/OGCFeatureServer(\/|$)/i.test(url)) {
    return 'ogc-feature';
  }
  return null;
}

function parseWmtsLayers(xml) {
  const out = [];
  const seen = new Set();
  const re = /<(?:ows:)?Layer\b[^>]*>([\s\S]*?)<\/(?:ows:)?Layer>/gi;
  let match;
  while ((match = re.exec(xml))) {
    const block = match[1];
    const id = block.match(/<(?:ows:)?Identifier>([\s\S]*?)<\/(?:ows:)?Identifier>/i);
    if (!id) continue;
    const identifier = xmlText(id[1]);
    if (!identifier || seen.has(identifier)) continue;
    seen.add(identifier);
    const title = block.match(/<(?:ows:)?Title>([\s\S]*?)<\/(?:ows:)?Title>/i);
    out.push({
      id: identifier,
      name: identifier,
      title: title ? xmlText(title[1]) : identifier,
      type: 'WMTS',
      layerType: 'WMTSLayer',
      geometryType: null,
      canBeFeatureLayer: false,
    });
  }
  return out;
}

function parseWfsFeatureTypes(xml) {
  const out = [];
  const seen = new Set();
  const re = /<(?:[a-z0-9]+:)?FeatureType\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?FeatureType>/gi;
  let match;
  while ((match = re.exec(xml))) {
    const block = match[1];
    const nameNode = block.match(/<(?:[a-z0-9]+:)?Name>([\s\S]*?)<\/(?:[a-z0-9]+:)?Name>/i);
    if (!nameNode) continue;
    const name = xmlText(nameNode[1]);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const titleNode = block.match(/<(?:[a-z0-9]+:)?Title>([\s\S]*?)<\/(?:[a-z0-9]+:)?Title>/i);
    out.push({
      id: name,
      name,
      title: titleNode ? xmlText(titleNode[1]) : name,
      type: 'WFS',
      layerType: 'WFSLayer',
      geometryType: null,
      canBeFeatureLayer: false,
    });
  }
  return out;
}

function parseWmsLayers(xml) {
  const out = [];
  const seen = new Set();
  const re = /<Layer\b[^>]*>([\s\S]*?)<\/Layer>/gi;
  let match;
  while ((match = re.exec(xml))) {
    const name = match[1].match(/<Name>([\s\S]*?)<\/Name>/i);
    if (!name) continue;
    const id = xmlText(name[1]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title = match[1].match(/<Title>([\s\S]*?)<\/Title>/i);
    out.push({
      id,
      name: id,
      title: title ? xmlText(title[1]) : id,
      type: 'WMS',
      layerType: 'WMSLayer',
      geometryType: null,
      canBeFeatureLayer: false,
    });
  }
  return out;
}

export async function describeSpecial(item, kind, token = '') {
  const base = String(item.url || '').replace(/\/+$/, '');
  const serviceTitle = item.title || base || kind;
  if (kind === 'wmts') {
    let layers = [];
    let version = '';
    try {
      const target = new URL(base);
      if (!/getcapabilities/i.test(target.searchParams.get('request') || '')) {
        target.searchParams.set('SERVICE', 'WMTS');
        target.searchParams.set('REQUEST', 'GetCapabilities');
        if (!target.searchParams.has('VERSION')) target.searchParams.set('VERSION', '1.0.0');
      }
      const xml = await fetchText(target.toString(), token);
      version = xml.match(/version=["']([^"']+)["']/i)?.[1] || '';
      layers = parseWmtsLayers(xml);
    } catch {
      /* fall through to fallback layer */
    }
    if (!layers.length) {
      layers = [{ id: null, name: serviceTitle, title: serviceTitle, type: 'WMTS', layerType: 'WMTSLayer', canBeFeatureLayer: false }];
    }
    return { name: serviceTitle, endpoint: 'WMTS', serviceUrl: base, version, layerCount: layers.length, layers };
  }
  if (kind === 'wfs') {
    let layers = [];
    let version = '';
    try {
      const target = new URL(base);
      if (!/getcapabilities/i.test(target.searchParams.get('request') || '')) {
        target.searchParams.set('service', 'WFS');
        target.searchParams.set('request', 'GetCapabilities');
        if (!target.searchParams.has('version')) target.searchParams.set('version', '2.0.0');
      }
      const xml = await fetchText(target.toString(), token);
      version = xml.match(/version=["']([^"']+)["']/i)?.[1] || '';
      layers = parseWfsFeatureTypes(xml);
    } catch {
      /* fall back */
    }
    if (!layers.length) {
      layers = [{ id: null, name: null, title: serviceTitle, type: 'WFS', layerType: 'WFSLayer', canBeFeatureLayer: false }];
    }
    return { name: serviceTitle, endpoint: 'WFS', serviceUrl: base, version, layerCount: layers.length, layers };
  }
  if (kind === 'wms') {
    const target = new URL(base);
    if (!/getcapabilities/i.test(target.searchParams.get('request') || '')) {
      target.searchParams.set('service', 'WMS');
      target.searchParams.set('request', 'GetCapabilities');
      if (!target.searchParams.has('version')) target.searchParams.set('version', '1.3.0');
    }
    const xml = await fetchText(target.toString(), token);
    const layers = parseWmsLayers(xml);
    if (!layers.length) throw new Error('WMS GetCapabilities 没有解析到图层');
    return { name: serviceTitle, endpoint: 'WMS', serviceUrl: base, capabilities: 'GetCapabilities', layerCount: layers.length, layers };
  }
  if (kind === 'geojson' || kind === 'csv') {
    const label = kind === 'csv' ? 'CSV' : 'GeoJSON';
    return {
      name: serviceTitle,
      endpoint: label,
      serviceUrl: base,
      layerCount: 1,
      layers: [{ id: 0, name: serviceTitle, title: serviceTitle, type: label, layerType: label === 'CSV' ? 'CSVLayer' : 'GeoJSONLayer', canBeFeatureLayer: false }],
    };
  }
  if (kind === '3dtiles') {
    return {
      name: serviceTitle,
      endpoint: '3D Tiles',
      serviceUrl: base,
      layerCount: 1,
      layers: [{ id: 0, name: serviceTitle, title: serviceTitle, type: '3D Tiles', layerType: 'IntegratedMesh3DTilesLayer', canBeFeatureLayer: false }],
    };
  }
  if (kind === 'imagery' || kind === 'imagery-tile') {
    const data = await fetchJson(`${base}?f=json`, token).catch(() => ({}));
    const tileKind = kind === 'imagery-tile';
    return {
      name: serviceTitle,
      endpoint: 'ImageServer',
      serviceUrl: base,
      spatialReference: data.spatialReference?.latestWkid ?? data.spatialReference?.wkid ?? null,
      layerCount: 1,
      layers: [{ id: 0, name: serviceTitle, title: serviceTitle, type: 'Raster', layerType: tileKind ? 'ImageryTileLayer' : 'ImageryLayer', canBeFeatureLayer: false }],
    };
  }
  if (kind === 'vector-tile') {
    const data = await fetchJson(`${base}?f=json`, token).catch(() => ({}));
    return {
      name: serviceTitle,
      endpoint: 'VectorTileServer',
      serviceUrl: base,
      spatialReference: data.tileInfo?.spatialReference?.latestWkid ?? data.tileInfo?.spatialReference?.wkid ?? null,
      layerCount: 1,
      layers: [{ id: 0, name: serviceTitle, title: serviceTitle, type: 'VectorTile', layerType: 'VectorTileLayer', canBeFeatureLayer: false }],
    };
  }
  if (kind === 'ogc-feature') {
    const data = await fetchJson(`${base}/collections?f=json`, token);
    const layers = (data.collections || []).map((collection) => ({
      id: collection.id,
      name: collection.id,
      title: collection.title || collection.id,
      type: 'OGCFeature',
      layerType: 'OGCFeatureLayer',
      canBeFeatureLayer: false,
    }));
    if (!layers.length) throw new Error('OGC FeatureServer 没有 collection');
    return { name: serviceTitle, endpoint: 'OGCFeatureServer', serviceUrl: base, layerCount: layers.length, layers };
  }
  if (kind === 'tile') {
    const data = await fetchJson(`${base}?f=json`, token).catch(() => ({}));
    return {
      name: serviceTitle,
      endpoint: 'MapServer',
      serviceUrl: base,
      spatialReference: data.tileInfo?.spatialReference?.latestWkid ?? data.tileInfo?.spatialReference?.wkid ?? null,
      layerCount: 1,
      layers: [{ id: 0, name: serviceTitle, title: serviceTitle, type: 'Tile Layer', layerType: 'TileLayer', canBeFeatureLayer: false }],
    };
  }
  return null;
}
