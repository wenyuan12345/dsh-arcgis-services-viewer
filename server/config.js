// Plugin-level configuration stored beside the host workspace views.
import crypto from 'node:crypto';
import { readJsonFile, writeJsonFile } from './json-file.js';

export const DEFAULT_TIANDITU_KEY = '92e35665230f386808adcc605caf9f72';
export const DEFAULT_TIANDITU_SERVER_KEY = DEFAULT_TIANDITU_KEY;

export const VIEWER_BASEMAPS = new Set([
  'none',
  'tianditu-vec',
  'tianditu-img',
  'tianditu-ter',
  'tianditu-vec-w',
  'tianditu-img-w',
  'tianditu-ter-w',
]);

export const TIANDITU_BASEMAPS = {
  'tianditu-vec-w': { id: 'tianditu-vec-w', title: '天地图-矢量（球面墨卡托）', spatialReference: 3857, tileSet: 'w', kind: 'tianditu', labelsSupported: true, preferred: true },
  'tianditu-vec': { id: 'tianditu-vec', title: '天地图-矢量（CGCS2000）', spatialReference: 4490, tileSet: 'c', kind: 'tianditu', labelsSupported: true, preferred: true },
  'tianditu-img-w': { id: 'tianditu-img-w', title: '天地图-影像（球面墨卡托）', spatialReference: 3857, tileSet: 'w', kind: 'tianditu', labelsSupported: true, preferred: true },
  'tianditu-img': { id: 'tianditu-img', title: '天地图-影像（CGCS2000）', spatialReference: 4490, tileSet: 'c', kind: 'tianditu', labelsSupported: true, preferred: true },
  'tianditu-ter-w': { id: 'tianditu-ter-w', title: '天地图-地形（球面墨卡托）', spatialReference: 3857, tileSet: 'w', kind: 'tianditu', labelsSupported: true, preferred: true },
  'tianditu-ter': { id: 'tianditu-ter', title: '天地图-地形（CGCS2000）', spatialReference: 4490, tileSet: 'c', kind: 'tianditu', labelsSupported: true, preferred: true },
};

export const TIANDITU_ORDER = [
  'tianditu-vec-w',
  'tianditu-vec',
  'tianditu-img-w',
  'tianditu-img',
  'tianditu-ter-w',
  'tianditu-ter',
];

export function basemapDefinition(id, { labels = true } = {}) {
  const key = String(id || 'none');
  if (key === 'none' || !TIANDITU_BASEMAPS[key]) {
    return { id: 'none', kind: 'none', title: '无底图', spatialReference: null, labels: false };
  }
  const item = TIANDITU_BASEMAPS[key];
  return {
    id: item.id,
    kind: 'tianditu',
    title: item.title,
    spatialReference: item.spatialReference,
    tileSet: item.tileSet,
    labels: labels !== false,
  };
}

export function defaultBasemapForNewView(viewer = {}) {
  const id = String(viewer.defaultBasemap || 'none');
  return basemapDefinition(id, { labels: viewer.defaultLabels !== false });
}

// Resolve the token the browser runtime should actually use: a user-provided
// token always wins, otherwise fall back to the built-in one.
export function resolvedTiandituToken(viewer = {}) {
  const custom = String(viewer?.tiandituToken || '').trim();
  return custom || DEFAULT_TIANDITU_KEY;
}

function nowIso() {
  return new Date().toISOString();
}

export function hashId(prefix, text) {
  return `${prefix}_${crypto.createHash('sha1').update(String(text || '')).digest('hex').slice(0, 10)}`;
}

export function normalizePortalUrl(value) {
  let url = String(value || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  url = url.replace(/\/sharing\/rest$/i, '').replace(/\/home$/i, '');
  return url.replace(/\/+$/, '');
}

function normalizeViewer(raw = {}) {
  const user = raw && typeof raw === 'object' ? raw : {};
  const basemap = String(user.defaultBasemap || 'none').trim();
  const customToken = String(user.tiandituToken ?? '').trim();
  return {
    // Only persist a custom token; empty (or the legacy value equal to the
    // built-in default) means "use the built-in default".
    tiandituToken: customToken === DEFAULT_TIANDITU_KEY ? '' : customToken,
    defaultBasemap: VIEWER_BASEMAPS.has(basemap) ? basemap : 'none',
    defaultLabels: user.defaultLabels !== false,
  };
}

function normalizePrint(raw = {}) {
  const user = raw && typeof raw === 'object' ? raw : {};
  let serviceUrl = String(user.serviceUrl || '').trim().replace(/\/+$/, '');
  // ArcGIS Online 的旧 PrintingTools 地址不再作为默认打印服务使用。
  if (/arcgisonline\.com\/.*PrintingTools/i.test(serviceUrl)) serviceUrl = '';
  return {
    serviceUrl,
    token: String(user.token || '').trim(),
    tiandituToken: String(user.tiandituToken || '').trim(),
  };
}

function normalizePortal(raw = {}) {
  const url = normalizePortalUrl(raw.url);
  const username = String(raw.username || '').trim();
  if (!url || !username) return null;
  const id = String(raw.id || '').trim() || hashId('portal', `${url.toLowerCase()}|${username.toLowerCase()}`);
  return {
    id,
    name: String(raw.name || '').trim() || url,
    url,
    username,
    password: String(raw.password || ''),
    signedIn: Boolean(raw.signedIn),
    fullName: String(raw.fullName || ''),
    role: String(raw.role || ''),
    portalVersion: String(raw.portalVersion || ''),
    lastLoginAt: String(raw.lastLoginAt || ''),
  };
}

function normalizeConfig(raw = {}) {
  const user = raw && typeof raw === 'object' ? raw : {};
  const portals = [];
  const seen = new Set();
  for (const entry of Array.isArray(user.portals) ? user.portals : []) {
    const portal = normalizePortal(entry);
    if (!portal || seen.has(portal.id)) continue;
    seen.add(portal.id);
    portals.push(portal);
  }
  let activePortal = String(user.activePortal || '');
  if (!portals.some((portal) => portal.id === activePortal)) {
    activePortal = portals[0]?.id || '';
  }
  return {
    portals,
    activePortal,
    viewer: normalizeViewer(user.viewer),
    print: normalizePrint(user.print),
  };
}

export class PluginConfig {
  constructor({ rootDir }) {
    this.rootDir = rootDir;
    this.file = `${rootDir}/config.json`;
    this.data = normalizeConfig(readJsonFile(this.file, { fallback: {} }));
  }

  reload() {
    this.data = normalizeConfig(readJsonFile(this.file, { fallback: {} }));
    return this.data;
  }

  save() {
    writeJsonFile(this.file, this.data, { backup: true });
    return this.data;
  }

  get() {
    return this.data;
  }

  publicConfig() {
    const data = this.data;
    const active = data.portals.find((portal) => portal.id === data.activePortal) || null;
    return {
      activePortal: data.activePortal,
      activePortalName: active?.name || '',
      activePortalUrl: active?.url || '',
      portals: data.portals.map((portal) => ({
        id: portal.id,
        name: portal.name,
        url: portal.url,
        username: portal.username,
        signedIn: portal.signedIn,
        hasPassword: Boolean(portal.password),
        fullName: portal.fullName,
        role: portal.role,
        portalVersion: portal.portalVersion,
        lastLoginAt: portal.lastLoginAt,
      })),
      viewer: {
        defaultBasemap: data.viewer.defaultBasemap,
        defaultLabels: data.viewer.defaultLabels,
        hasTiandituToken: Boolean(data.viewer.tiandituToken),
      },
      print: {
        serviceUrl: data.print.serviceUrl,
        hasToken: Boolean(data.print.token),
        hasTiandituToken: Boolean(data.print.tiandituToken),
      },
    };
  }

  setViewer(patch = {}) {
    const current = this.data.viewer;
    const next = { ...current };
    if (patch.clearTiandituToken === true) {
      next.tiandituToken = '';
    } else if (patch.tiandituToken !== undefined) {
      const value = String(patch.tiandituToken || '').trim();
      if (value) next.tiandituToken = value;
    }
    if (patch.defaultBasemap !== undefined) {
      const value = String(patch.defaultBasemap || 'none');
      if (VIEWER_BASEMAPS.has(value)) next.defaultBasemap = value;
    }
    if (patch.defaultLabels !== undefined) next.defaultLabels = Boolean(patch.defaultLabels);
    this.data.viewer = normalizeViewer(next);
    this.save();
    return this.publicConfig();
  }

  setPrint(patch = {}) {
    const current = this.data.print;
    const next = { ...current };
    if (patch.serviceUrl !== undefined) next.serviceUrl = String(patch.serviceUrl || '').trim();
    if (patch.token !== undefined) {
      const value = String(patch.token || '').trim();
      if (value) next.token = value;
      else if (patch.clearToken) next.token = '';
    }
    if (patch.tiandituToken !== undefined) {
      const value = String(patch.tiandituToken || '').trim();
      if (value) next.tiandituToken = value;
      else if (patch.clearTiandituToken) next.tiandituToken = '';
    }
    this.data.print = normalizePrint(next);
    this.save();
    return this.publicConfig();
  }

  activePortal() {
    return this.data.portals.find((portal) => portal.id === this.data.activePortal) || null;
  }

  getPortal(id) {
    return this.data.portals.find((portal) => portal.id === String(id || '')) || null;
  }

  upsertPortal(raw = {}) {
    const previous = raw.id ? this.getPortal(raw.id) : null;
    const url = normalizePortalUrl(raw.url || previous?.url || '');
    const username = String(raw.username ?? previous?.username ?? '').trim();
    const sameIdentity = Boolean(
      previous &&
        previous.url === url &&
        String(previous.username || '').trim() === username
    );
    const password =
      String(raw.password || '') || (sameIdentity ? previous?.password || '' : '');
    const base = previous ? { ...previous } : {};
    if (previous && !sameIdentity) {
      // The saved metadata belonged to another portal/account; never carry it
      // over to a different host or username.
      base.signedIn = false;
      base.fullName = '';
      base.role = '';
      base.portalVersion = '';
      base.lastLoginAt = '';
    }
    const profile = normalizePortal({
      ...base,
      ...raw,
      id: previous?.id || (raw.id ? raw.id : ''),
      url,
      username,
      password,
    });
    if (!profile) throw new Error('Portal 地址和用户名不能为空');
    const list = this.data.portals.filter((portal) => portal.id !== profile.id);
    list.push(profile);
    this.data.portals = list;
    if (!this.data.activePortal || raw.makeActive === true) {
      this.data.activePortal = profile.id;
    }
    this.save();
    return profile;
  }

  updatePortal(id, patch = {}) {
    const portal = this.getPortal(id);
    if (!portal) throw new Error('Portal 不存在');
    Object.assign(portal, patch);
    this.save();
    return portal;
  }

  setActivePortal(id) {
    const portal = this.getPortal(id);
    if (!portal) throw new Error('Portal 不存在');
    this.data.activePortal = portal.id;
    this.save();
    return portal;
  }

  removePortal(id) {
    this.data.portals = this.data.portals.filter((portal) => portal.id !== id);
    if (this.data.activePortal === id) {
      this.data.activePortal = this.data.portals[0]?.id || '';
    }
    this.save();
    return this.publicConfig();
  }
}
