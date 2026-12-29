// Same-origin HTTP proxy for browser-side ArcGIS service requests.
// The Electron desktop shell cannot bypass Chromium certificate errors for
// self-signed internal services, so the DSH host process forwards those
// requests instead. Supports both http:// and https:// upstreams, including
// self-signed HTTPS certificates.
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

export const ARCGIS_PROXY_PREFIX = '/__arcgis_proxy';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

// Browser metadata headers should not leak to the upstream service. CORS is
// irrelevant because the browser only talks to this same-origin proxy.
const STRIPPED_REQUEST_HEADERS = new Set([
  ...HOP_BY_HOP_HEADERS,
  'host',
  'origin',
  'referer',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest',
  'sec-fetch-user',
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform',
]);

function filterResponseHeaders(headers, basePath, upstreamUrl) {
  const out = {};
  for (const [rawKey, value] of Object.entries(headers || {})) {
    const key = rawKey.toLowerCase();
    if (!key || HOP_BY_HOP_HEADERS.has(key) || key.startsWith('access-control-')) continue;
    if (key === 'location' && typeof value === 'string') {
      try {
        const resolved = new URL(value, upstreamUrl);
        if (/^https?:$/i.test(resolved.protocol)) {
          const scheme = resolved.protocol.slice(0, -1);
          out[rawKey] = `${basePath}/${scheme}/${encodeURIComponent(resolved.host)}${resolved.pathname}${resolved.search}${resolved.hash}`;
          continue;
        }
      } catch {
        /* keep the original location */
      }
    }
    out[rawKey] = value;
  }
  return out;
}

export function createArcgisProxy({
  token = crypto.randomBytes(16).toString('hex'),
  requestTimeoutMs = 120_000,
} = {}) {
  const basePath = `${ARCGIS_PROXY_PREFIX}/${token}`;
  const prefixWithSlash = `${basePath}/`;
  const httpAgent = new http.Agent({ keepAlive: true });
  const httpsAgent = new https.Agent({ keepAlive: true, rejectUnauthorized: false });

  function parseTarget(rawUrl) {
    const queryIndex = rawUrl.indexOf('?');
    const rawPath = queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
    const rawQuery = queryIndex >= 0 ? rawUrl.slice(queryIndex) : '';
    if (!rawPath.startsWith(prefixWithSlash)) return null;
    const rest = rawPath.slice(prefixWithSlash.length);
    const schemeEnd = rest.indexOf('/');
    if (schemeEnd <= 0) return null;
    const scheme = rest.slice(0, schemeEnd).toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return null;
    const afterScheme = rest.slice(schemeEnd + 1);
    const authorityEnd = afterScheme.indexOf('/');
    const rawAuthority = authorityEnd >= 0 ? afterScheme.slice(0, authorityEnd) : afterScheme;
    const targetPath = authorityEnd >= 0 ? afterScheme.slice(authorityEnd) : '/';
    if (!rawAuthority) return null;
    let authority;
    try {
      authority = decodeURIComponent(rawAuthority);
    } catch {
      return null;
    }
    if (!authority || /[\/\\?#@\s]/.test(authority)) return null;
    let upstreamUrl;
    try {
      upstreamUrl = new URL(`${scheme}://${authority}${targetPath}${rawQuery}`);
    } catch {
      return null;
    }
    if (upstreamUrl.protocol !== `${scheme}:`) return null;
    if (upstreamUrl.host.toLowerCase() !== authority.toLowerCase()) return null;
    return upstreamUrl;
  }

  async function handle(req, res) {
    const rawUrl = String(req.url || '');
    const rawPath = rawUrl.split('?', 1)[0];
    if (!rawPath.startsWith(ARCGIS_PROXY_PREFIX)) return false;
    if (!rawPath.startsWith(prefixWithSlash)) {
      res.statusCode = 403;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { code: 403, message: '代理令牌无效' } }));
      return true;
    }
    const upstreamUrl = parseTarget(rawUrl);
    if (!upstreamUrl) {
      res.statusCode = 400;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { code: 400, message: '代理地址无效' } }));
      return true;
    }
    const hostname = upstreamUrl.hostname.toLowerCase();
    if (hostname === '169.254.169.254' || hostname === 'metadata.google.internal') {
      res.statusCode = 403;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { code: 403, message: '不允许代理该地址' } }));
      return true;
    }

    const headers = {};
    for (const [rawKey, value] of Object.entries(req.headers || {})) {
      const key = rawKey.toLowerCase();
      if (STRIPPED_REQUEST_HEADERS.has(key)) continue;
      if (value !== undefined) headers[rawKey] = value;
    }
    headers.host = upstreamUrl.host;
    headers['x-dsh-arcgis-proxy'] = '1';

    const isHttps = upstreamUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const upstreamReq = transport.request(
      upstreamUrl,
      {
        method: req.method,
        headers,
        agent: isHttps ? httpsAgent : httpAgent,
        ...(isHttps ? { rejectUnauthorized: false } : {}),
      },
      (upstreamRes) => {
        const status = upstreamRes.statusCode || 502;
        const responseHeaders = filterResponseHeaders(
          upstreamRes.headers,
          basePath,
          upstreamUrl
        );
        res.writeHead(status, responseHeaders);
        upstreamRes.pipe(res);
        upstreamRes.on('error', () => {
          if (!res.writableEnded) res.destroy();
        });
      }
    );

    upstreamReq.setTimeout(requestTimeoutMs, () => {
      upstreamReq.destroy(new Error(`上游服务 ${requestTimeoutMs}ms 未响应`));
    });
    upstreamReq.on('error', (err) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.statusCode = 502;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end(
        JSON.stringify({
          error: { code: 502, message: `代理请求失败：${err?.message || err}` },
        })
      );
    });
    req.on('aborted', () => upstreamReq.destroy());
    res.on('close', () => {
      if (!res.writableEnded) upstreamReq.destroy();
    });
    req.pipe(upstreamReq);
    return true;
  }

  function close() {
    httpAgent.destroy();
    httpsAgent.destroy();
  }

  return { token, basePath, handle, close };
}
