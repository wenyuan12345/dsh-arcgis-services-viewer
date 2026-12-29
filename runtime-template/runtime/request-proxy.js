// Routes browser HTTP(S) service requests through the DSH host proxy.
// Keeps layer URLs untouched in the scene; only esriRequest URLs are rewritten.

function parseUrl(url, runtimeOrigin) {
  try {
    return new URL(String(url), runtimeOrigin || undefined);
  } catch {
    return null;
  }
}

export function isProxyableServiceUrl(
  url,
  { runtimeOrigin = '', proxyBasePath = '' } = {}
) {
  if (!proxyBasePath) return false;
  const parsed = parseUrl(url, runtimeOrigin);
  if (!parsed || !/^https?:$/i.test(parsed.protocol)) return false;
  if (runtimeOrigin && parsed.origin === runtimeOrigin) return false;
  if (parsed.pathname.startsWith(proxyBasePath)) return false;
  return true;
}

export function toProxiedServiceUrl(url, options = {}) {
  if (!isProxyableServiceUrl(url, options)) return url;
  const parsed = parseUrl(url, options.runtimeOrigin);
  const scheme = parsed.protocol.slice(0, -1).toLowerCase();
  return `${options.runtimeOrigin}${options.proxyBasePath}/${scheme}/${encodeURIComponent(
    parsed.host
  )}${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function createArcgisProxyInterceptor(options = {}) {
  const getPortalAuth =
    typeof options.getPortalAuth === 'function' ? options.getPortalAuth : null;
  return {
    before(params) {
      if (!params || typeof params.url !== 'string') return;
      const originalUrl = params.url;
      // ArcGIS only executes the first matching interceptor, so the proxy
      // interceptor also applies the active Portal token before rewriting.
      if (getPortalAuth) {
        try {
          const auth = getPortalAuth();
          if (auth?.active && auth.url && auth.token) {
            const target = new URL(originalUrl, options.runtimeOrigin || undefined);
            const portal = new URL(auth.url);
            const hasToken =
              /[?&]token=/i.test(target.search) ||
              Boolean(params.requestOptions?.query?.token);
            if (
              target.host.toLowerCase() === portal.host.toLowerCase() &&
              !hasToken
            ) {
              if (!params.requestOptions) params.requestOptions = {};
              params.requestOptions.query = {
                ...(params.requestOptions.query || {}),
                token: auth.token,
              };
            }
          }
        } catch {
          /* malformed URLs are left untouched */
        }
      }
      const next = toProxiedServiceUrl(originalUrl, options);
      if (next !== params.url) params.url = next;
    },
  };
}
