// Owns the ArcGIS IdentityManager credentials and request interceptor for the
// active DSH Portal. Kept free of browser globals so it can be unit-tested.

const DEFAULT_PORTAL_URL = 'https://www.arcgis.com';

function normalizePortalUrl(value) {
  let url = String(value || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  url = url.replace(/\/sharing\/rest$/i, '').replace(/\/home$/i, '');
  return url.replace(/\/+$/, '');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createPortalAuthManager({
  esriConfig,
  IdentityManager,
  defaultPortalUrl = DEFAULT_PORTAL_URL,
} = {}) {
  let currentUrl = '';
  let currentToken = '';
  let interceptor = null;

  function removeOwnInterceptor() {
    if (!interceptor) return;
    const list = esriConfig?.request?.interceptors;
    if (Array.isArray(list)) {
      const index = list.indexOf(interceptor);
      if (index >= 0) list.splice(index, 1);
    }
    interceptor = null;
  }

  function destroyCredentials() {
    if (typeof IdentityManager?.destroyCredentials !== 'function') return;
    try {
      IdentityManager.destroyCredentials();
    } catch {
      /* best effort: clearing stale credentials must not break the viewer */
    }
  }

  function resetPortalUrl() {
    if (!esriConfig) return;
    try {
      esriConfig.portalUrl = defaultPortalUrl;
    } catch {
      /* ignore */
    }
  }

  function clearSession() {
    destroyCredentials();
    removeOwnInterceptor();
    currentUrl = '';
    currentToken = '';
    resetPortalUrl();
    return false;
  }

  function apply(auth) {
    const rawUrl = String(auth?.url || '').trim();
    const rawToken = String(auth?.token || '').trim();
    let parsed = null;
    try {
      parsed = rawUrl ? new URL(rawUrl) : null;
    } catch {
      parsed = null;
    }
    if (
      !parsed ||
      !rawToken ||
      !/^https?:$/i.test(parsed.protocol) ||
      !parsed.host
    ) {
      if (currentUrl || currentToken || interceptor) {
        return clearSession();
      }
      resetPortalUrl();
      return false;
    }

    const url = normalizePortalUrl(rawUrl);
    const token = rawToken;
    if (currentUrl === url && currentToken === token && interceptor) {
      return true;
    }

    // Never keep the old portal's credentials or interceptors around: a new
    // portal's token must not be sent to a previously configured portal host.
    destroyCredentials();
    removeOwnInterceptor();
    currentUrl = url;
    currentToken = token;

    if (esriConfig) {
      try {
        esriConfig.portalUrl = url;
      } catch {
        /* ignore */
      }
    }

    const registerToken =
      typeof IdentityManager?.registerToken === 'function'
        ? IdentityManager.registerToken.bind(IdentityManager)
        : null;
    if (registerToken) {
      registerToken({ server: url, token });
      registerToken({ server: `${url}/sharing/rest`, token });
      try {
        registerToken({ server: `${parsed.origin}/server/rest/services`, token });
      } catch {
        /* malformed origin already rejected above; keep parity with old behavior */
      }
    }

    const interceptors = esriConfig?.request?.interceptors;
    if (Array.isArray(interceptors)) {
      const host = parsed.host.toLowerCase();
      const hostPattern = new RegExp(`^https?://${escapeRegExp(host)}(?:/|$)`, 'i');
      interceptor = {
        urls: hostPattern,
        before: (params) => {
          if (!currentToken || !currentUrl) return;
          try {
            if (new URL(params.url).host.toLowerCase() !== new URL(currentUrl).host.toLowerCase()) {
              return;
            }
          } catch {
            return;
          }
          if (!params.requestOptions) params.requestOptions = {};
          params.requestOptions.query = {
            ...(params.requestOptions.query || {}),
            token: currentToken,
          };
        },
      };
      interceptors.push(interceptor);
    }

    return true;
  }

  return {
    apply,
    state: () => ({ url: currentUrl, token: currentToken, active: Boolean(interceptor) }),
  };
}
