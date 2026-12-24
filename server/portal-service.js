// Portal operations backed by the plugin config file.
import portal from './portal.cjs';
import { normalizePortalUrl } from './config.js';

function sourceOf(profile) {
  return {
    id: profile?.id || '',
    name: profile?.name || '',
    url: profile?.url || '',
    username: profile?.username || '',
    password: profile?.password || '',
    signedIn: Boolean(profile?.signedIn),
  };
}

export class PortalLoginRequiredError extends Error {
  constructor({ configured = true, profile = null, reason = '' } = {}) {
    const name = profile?.name || profile?.url || '';
    const message = !configured
      ? '尚未配置 Portal，请先在“设置 → ArcGIS 服务查看器”中添加门户并登录'
      : `需要登录 Portal${name ? `「${name}」` : ''}，请在“设置 → ArcGIS 服务查看器”中登录后重试`;
    super(reason ? `${message}（${reason}）` : message);
    this.name = 'PortalLoginRequiredError';
    this.code = 'PORTAL_LOGIN_REQUIRED';
    this.needsLogin = true;
    this.configured = configured;
    this.profile = profile;
  }
}

export function isPortalLoginRequiredError(err) {
  return Boolean(err && (err.code === 'PORTAL_LOGIN_REQUIRED' || err.needsLogin === true));
}

export function portalLoginInfo(config) {
  const profile = config.activePortal();
  return {
    configured: Boolean(profile),
    signedIn: Boolean(profile?.signedIn),
    portalId: profile?.id || '',
    portalName: profile?.name || profile?.url || '',
    portalUrl: profile?.url || '',
  };
}

function loginErrorFor(profile, reason = '') {
  return new PortalLoginRequiredError(
    profile
      ? { configured: true, profile, reason }
      : { configured: false, reason }
  );
}

function isAuthFailure(err) {
  return Boolean(
    portal.isAuthTokenError?.(err) || portal.classifyPortalError?.(err) === 'auth-required'
  );
}

function anonymousSource(profile) {
  return { url: profile?.url || '' };
}

function publicProfile(profile) {
  if (!profile) return null;
  const { password: _password, ...rest } = profile;
  return { ...rest, hasPassword: Boolean(profile.password) };
}

export function activePortalProfile(config) {
  const profile = config.activePortal();
  return profile && profile.signedIn ? profile : null;
}

export function requirePortalProfile(config) {
  const profile = config.activePortal();
  if (!profile) throw loginErrorFor(null);
  if (!profile.signedIn) throw loginErrorFor(profile);
  return profile;
}

export async function signInPortal(config, input = {}) {
  const url = normalizePortalUrl(input.url);
  const username = String(input.username || '').trim();
  const password = String(input.password || '');
  const previous = input.id ? config.getPortal(input.id) : null;
  const sameIdentity = Boolean(
    previous &&
      previous.url === url &&
      String(previous.username || '').trim() === username
  );
  const effectivePassword = password || (sameIdentity ? previous?.password || '' : '');
  if (!/^https?:\/\//i.test(url)) throw new Error('Portal 地址必须以 http:// 或 https:// 开头');
  if (!username) throw new Error('请填写 Portal 用户名');
  if (!effectivePassword) {
    throw new Error(
      previous && !sameIdentity
        ? '修改门户地址或用户名后需要重新输入密码'
        : '请填写 Portal 用户名和密码'
    );
  }
  const info = await portal.signIn({ url, username, password: effectivePassword });
  const profile = config.upsertPortal({
    ...(previous || {}),
    name: String(input.name || previous?.name || info.portalName || url).trim(),
    url,
    username,
    password: effectivePassword,
    signedIn: true,
    fullName: info.fullName || username,
    role: info.role || '',
    portalVersion: info.portalVersion || '',
    lastLoginAt: new Date().toISOString(),
    makeActive: input.makeActive !== false || !config.get().activePortal,
  });
  return {
    profile: publicProfile(config.getPortal(profile.id)),
    config: config.publicConfig(),
  };
}

export async function signOutPortal(config, portalId) {
  const profile = config.getPortal(portalId || config.get().activePortal);
  if (!profile) throw new Error('Portal 不存在');
  portal.clearToken(sourceOf(profile));
  config.updatePortal(profile.id, { signedIn: false });
  return config.publicConfig();
}

export async function activatePortal(config, portalId) {
  const profile = config.setActivePortal(portalId);
  return { profile: publicProfile(profile), config: config.publicConfig() };
}

export function removePortal(config, portalId) {
  const profile = config.getPortal(portalId);
  if (profile) portal.clearToken(sourceOf(profile));
  return config.removePortal(portalId);
}

export function savePortal(config, input = {}) {
  const url = normalizePortalUrl(input.url);
  const username = String(input.username || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('Portal 地址必须以 http:// 或 https:// 开头');
  if (!username) throw new Error('请填写 Portal 用户名');
  const previous = input.id ? config.getPortal(input.id) : null;
  const sameIdentity = Boolean(
    previous &&
      previous.url === url &&
      String(previous.username || '').trim() === username
  );
  const password = String(input.password || '') || (sameIdentity ? previous?.password || '' : '');
  const profile = config.upsertPortal({
    ...(input.id ? { id: input.id } : {}),
    name: String(input.name || previous?.name || url).trim(),
    url,
    username,
    password,
    makeActive: input.makeActive === true || !config.get().activePortal,
  });
  return {
    profile: publicProfile(config.getPortal(profile.id)),
    config: config.publicConfig(),
  };
}

export async function checkPortalProfiles(config, portalId = '') {
  const profiles = portalId
    ? [config.getPortal(portalId)].filter(Boolean)
    : config.get().portals || [];
  if (portalId && !profiles.length) throw new Error('Portal 不存在');
  const result = {};
  await Promise.all(
    profiles.map(async (profile) => {
      const source = sourceOf(profile);
      if (profile.signedIn && profile.password) {
        try {
          source.token = await portal.ensureToken(source);
        } catch {
          /* token check still falls back to anonymous reachability check */
        }
      }
      result[profile.id] = await portal.checkPortal(source);
    })
  );
  return result;
}

export async function searchPortal(config, { query = '', types, num = 100 } = {}) {
  const profile = config.activePortal();
  if (!profile) throw loginErrorFor(null);
  const list = Array.isArray(types) && types.length
    ? types
    : ['Map Service', 'Feature Service', 'Image Service', 'Scene Service', 'WMS', 'WMTS', 'WFS', 'Vector Tile Service', 'OGCFeatureServer', 'Web Map', 'Web Scene', '3DTiles Service', 'Oriented Imagery Layer', 'GeoJSON', 'CSV'];
  const lookupSource = profile.signedIn ? sourceOf(profile) : anonymousSource(profile);
  try {
    const items = await portal.searchItems(lookupSource, { query, types: list, num });
    return {
      portal: { id: profile.id, name: profile.name, url: profile.url },
      signedIn: Boolean(profile.signedIn),
      anonymous: !profile.signedIn,
      items: items.map((item) => ({
        itemId: item.id || '',
        title: item.title || item.url || '',
        type: item.type || '',
        url: item.url || '',
        owner: item.owner || '',
        snippet: item.snippet || '',
      })),
    };
  } catch (err) {
    const message = err?.message || String(err);
    if (profile.signedIn && isAuthFailure(err)) {
      config.updatePortal(profile.id, { signedIn: false });
      throw loginErrorFor(profile, message);
    }
    if (!profile.signedIn && isAuthFailure(err)) {
      throw loginErrorFor(profile, message);
    }
    throw new Error(`Portal 搜索失败：${message}`);
  }
}

export async function getPortalItem(config, itemId) {
  const profile = config.activePortal();
  if (!profile) throw loginErrorFor(null);
  const lookupSource = profile.signedIn ? sourceOf(profile) : anonymousSource(profile);
  try {
    return await portal.getItem(lookupSource, itemId);
  } catch (err) {
    const message = err?.message || String(err);
    const inaccessible =
      isAuthFailure(err) ||
      /not\s*found|does not exist|inaccessible|permission|拒绝访问|无权|不存在/i.test(message);
    if (inaccessible) {
      if (profile.signedIn && isAuthFailure(err)) {
        config.updatePortal(profile.id, { signedIn: false });
        throw loginErrorFor(profile, message);
      }
      if (!profile.signedIn) throw loginErrorFor(profile, message);
    }
    throw err;
  }
}

export async function portalItemData(config, itemId) {
  const profile = config.activePortal();
  if (!profile) throw loginErrorFor(null);
  const lookupSource = profile.signedIn ? sourceOf(profile) : anonymousSource(profile);
  try {
    return await portal.itemData(lookupSource, itemId);
  } catch (err) {
    const message = err?.message || String(err);
    const inaccessible =
      isAuthFailure(err) ||
      /not\s*found|does not exist|inaccessible|permission|拒绝访问|无权|不存在/i.test(message);
    if (inaccessible) {
      if (profile.signedIn && isAuthFailure(err)) {
        config.updatePortal(profile.id, { signedIn: false });
        throw loginErrorFor(profile, message);
      }
      if (!profile.signedIn) throw loginErrorFor(profile, message);
    }
    throw err;
  }
}

export async function portalAuthForRuntime(config) {
  const profile = activePortalProfile(config);
  if (!profile) return null;
  try {
    const token = await portal.ensureToken(sourceOf(profile));
    if (!token) return null;
    return { url: profile.url, token };
  } catch {
    return { url: profile.url, token: '', unavailable: true };
  }
}

export async function portalPrintingServices(config) {
  const profile = activePortalProfile(config);
  if (!profile) return [];
  try {
    const list = await portal.printingServices(sourceOf(profile));
    return (list || []).map((service, index) => ({
      id: `portal:${profile.id}:${index}`,
      kind: 'portal',
      title: `${profile.name || profile.url} · 打印服务`,
      url: service.url,
      portalId: profile.id,
      portalName: profile.name || profile.url,
    }));
  } catch {
    return [];
  }
}

export async function portalTokenForService(config, url) {
  const profile = activePortalProfile(config);
  if (!profile) return '';
  try {
    const portalHost = new URL(profile.url).host.toLowerCase();
    const serviceHost = new URL(url).host.toLowerCase();
    if (portalHost !== serviceHost) return '';
    return await portal.ensureToken(sourceOf(profile));
  } catch {
    return '';
  }
}
