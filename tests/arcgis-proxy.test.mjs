import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { createArcgisProxy, ARCGIS_PROXY_PREFIX } from '../server/arcgis-proxy.js';
import {
  createArcgisProxyInterceptor,
  isProxyableServiceUrl,
  toProxiedServiceUrl,
} from '../runtime-template/runtime/request-proxy.js';

const fixtureDir = fileURLToPath(new URL('./fixtures/', import.meta.url));
const fixtureKey = Buffer.from(
  fs.readFileSync(`${fixtureDir}self-signed-key.b64`, 'utf8'),
  'base64'
);
const fixtureCert = fs.readFileSync(`${fixtureDir}self-signed-cert.pem`);

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function startProxyServer(proxy) {
  const server = http.createServer((req, res) => {
    Promise.resolve(proxy.handle(req, res)).catch((err) => {
      if (!res.headersSent) res.statusCode = 500;
      res.end(String(err?.message || err));
    });
  });
  return server;
}

test('arcgis-proxy: forwards http POST, query and body and strips browser CORS metadata', async () => {
  const upstream = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('access-control-allow-origin', '*');
      res.end(
        JSON.stringify({
          method: req.method,
          url: req.url,
          body: Buffer.concat(chunks).toString('utf8'),
          headers: req.headers,
        })
      );
    });
  });
  await listen(upstream);
  const upstreamPort = upstream.address().port;
  const proxy = createArcgisProxy({ token: 'test-token' });
  const proxyServer = startProxyServer(proxy);
  await listen(proxyServer);
  const proxyPort = proxyServer.address().port;
  try {
    const proxyUrl =
      `http://127.0.0.1:${proxyPort}${proxy.basePath}/http/` +
      `${encodeURIComponent(`127.0.0.1:${upstreamPort}`)}/arcgis/rest/services/Test/MapServer?f=json`;
    assert.equal(proxyUrl.includes('/__arcgis_proxy/test-token/http/'), true);
    const res = await fetch(proxyUrl, {
      method: 'POST',
      headers: {
        'content-type': 'text/plain',
        'x-test-header': 'hello',
        origin: 'https://should-not-forward.example',
      },
      body: 'payload=1',
      redirect: 'manual',
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    const data = await res.json();
    assert.equal(data.method, 'POST');
    assert.equal(data.url, '/arcgis/rest/services/Test/MapServer?f=json');
    assert.equal(data.body, 'payload=1');
    assert.equal(data.headers['x-test-header'], 'hello');
    assert.equal(data.headers.origin, undefined);
    assert.equal(data.headers.host, `127.0.0.1:${upstreamPort}`);
  } finally {
    proxy.close();
    await close(proxyServer);
    await close(upstream);
  }
});

test('arcgis-proxy: forwards self-signed https upstream despite invalid certificate', async () => {
  const upstream = https.createServer({ key: fixtureKey, cert: fixtureCert }, (req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  await listen(upstream);
  const upstreamPort = upstream.address().port;
  const proxy = createArcgisProxy({ token: 'tls-token' });
  const proxyServer = startProxyServer(proxy);
  await listen(proxyServer);
  const proxyPort = proxyServer.address().port;
  try {
    const proxyUrl =
      `http://127.0.0.1:${proxyPort}${proxy.basePath}/https/` +
      `${encodeURIComponent(`127.0.0.1:${upstreamPort}`)}/arcgis/rest/services/Secure/FeatureServer/0?f=json`;
    const res = await fetch(proxyUrl);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.path, '/arcgis/rest/services/Secure/FeatureServer/0?f=json');
  } finally {
    proxy.close();
    await close(proxyServer);
    await close(upstream);
  }
});

test('arcgis-proxy: rewrites redirects and rejects invalid tokens/targets', async () => {
  const upstream = http.createServer((req, res) => {
    res.statusCode = 302;
    res.setHeader('location', 'https://example.com/new/path?x=1');
    res.end();
  });
  await listen(upstream);
  const upstreamPort = upstream.address().port;
  const proxy = createArcgisProxy({ token: 'redirect-token' });
  const proxyServer = startProxyServer(proxy);
  await listen(proxyServer);
  const proxyPort = proxyServer.address().port;
  try {
    const suffix = `${encodeURIComponent(`127.0.0.1:${upstreamPort}`)}/old`;
    const res = await fetch(`http://127.0.0.1:${proxyPort}${proxy.basePath}/http/${suffix}`, {
      redirect: 'manual',
    });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `${proxy.basePath}/https/example.com/new/path?x=1`);

    const forbidden = await fetch(
      `http://127.0.0.1:${proxyPort}${ARCGIS_PROXY_PREFIX}/wrong/http/${suffix}`
    );
    assert.equal(forbidden.status, 403);
    const badScheme = await fetch(
      `http://127.0.0.1:${proxyPort}${proxy.basePath}/ftp/example.com/a`
    );
    assert.equal(badScheme.status, 400);
  } finally {
    proxy.close();
    await close(proxyServer);
    await close(upstream);
  }
});

test('request-proxy: builds proxy URLs for both https and http services', () => {
  const options = {
    runtimeOrigin: 'http://127.0.0.1:43210',
    proxyBasePath: '/__arcgis_proxy/abc',
  };
  assert.equal(
    toProxiedServiceUrl(
      'https://localhost:6443/arcgis/rest/services/snaguo/MapServer?token=t',
      options
    ),
    'http://127.0.0.1:43210/__arcgis_proxy/abc/https/localhost%3A6443/arcgis/rest/services/snaguo/MapServer?token=t'
  );
  assert.equal(
    toProxiedServiceUrl('http://example.com:8080/arcgis/rest/services/Demo/MapServer/0', options),
    'http://127.0.0.1:43210/__arcgis_proxy/abc/http/example.com%3A8080/arcgis/rest/services/Demo/MapServer/0'
  );
  assert.equal(
    isProxyableServiceUrl('http://127.0.0.1:43210/views/a/index.html', options),
    false
  );
  assert.equal(
    toProxiedServiceUrl('http://127.0.0.1:43210/views/a/index.html', options),
    'http://127.0.0.1:43210/views/a/index.html'
  );
  assert.equal(toProxiedServiceUrl('data:text/plain,hello', options), 'data:text/plain,hello');

  const interceptor = createArcgisProxyInterceptor(options);
  const params = {
    url: 'https://localhost:6443/arcgis/rest/services/snaguo/MapServer/export?f=image',
    requestOptions: { query: { token: 'keep-me' } },
  };
  interceptor.before(params);
  assert.equal(
    params.url,
    'http://127.0.0.1:43210/__arcgis_proxy/abc/https/localhost%3A6443/arcgis/rest/services/snaguo/MapServer/export?f=image'
  );
  assert.deepEqual(params.requestOptions.query, { token: 'keep-me' });

  const portalInterceptor = createArcgisProxyInterceptor({
    ...options,
    getPortalAuth: () => ({
      active: true,
      url: 'https://portal.example.com/portal',
      token: 'portal-token',
    }),
  });
  const portalParams = {
    url: 'https://portal.example.com/server/rest/services/Demo/MapServer/0?f=json',
    requestOptions: {},
  };
  portalInterceptor.before(portalParams);
  assert.equal(
    portalParams.url,
    'http://127.0.0.1:43210/__arcgis_proxy/abc/https/portal.example.com/server/rest/services/Demo/MapServer/0?f=json'
  );
  assert.equal(portalParams.requestOptions.query.token, 'portal-token');

  const alreadyTokenized = {
    url: 'https://portal.example.com/server/rest/services/Demo/MapServer/0?token=keep',
    requestOptions: {},
  };
  portalInterceptor.before(alreadyTokenized);
  assert.equal(alreadyTokenized.requestOptions.query, undefined);
});
