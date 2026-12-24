import test from 'node:test';
import assert from 'node:assert/strict';
import { createPortalAuthManager } from '../runtime-template/runtime/portal-auth.js';

function createFakeSdk() {
  const calls = { destroy: 0, register: [], order: [] };
  const esriConfig = {
    portalUrl: 'https://www.arcgis.com',
    request: { interceptors: [] },
  };
  const IdentityManager = {
    registerToken({ server, token }) {
      calls.register.push({ server, token });
      calls.order.push(`register:${server}`);
    },
    destroyCredentials() {
      calls.destroy += 1;
      calls.order.push('destroy');
    },
  };
  return { esriConfig, IdentityManager, calls };
}

function queryAfter(interceptor, url, existing = {}) {
  const params = { url, requestOptions: { query: { ...existing } } };
  interceptor.before(params);
  return params.requestOptions.query;
}

test('portal-auth: 登录注册三项 token 与单个限定主机的拦截器', () => {
  const { esriConfig, IdentityManager, calls } = createFakeSdk();
  const manager = createPortalAuthManager({ esriConfig, IdentityManager });

  assert.equal(
    manager.apply({ url: 'https://portal-a.example.com/arcgis', token: 'token-a' }),
    true
  );
  assert.equal(esriConfig.portalUrl, 'https://portal-a.example.com/arcgis');
  assert.equal(calls.destroy, 1);
  assert.deepEqual(calls.register, [
    { server: 'https://portal-a.example.com/arcgis', token: 'token-a' },
    { server: 'https://portal-a.example.com/arcgis/sharing/rest', token: 'token-a' },
    { server: 'https://portal-a.example.com/server/rest/services', token: 'token-a' },
  ]);
  assert.equal(esriConfig.request.interceptors.length, 1);
  const interceptor = esriConfig.request.interceptors[0];
  assert.match(
    'https://portal-a.example.com/arcgis/rest/services/Demo/MapServer?f=json',
    interceptor.urls
  );
  assert.doesNotMatch(
    'https://portal-a.example.com.evil.test/arcgis/rest/services/Demo/MapServer',
    interceptor.urls
  );
  assert.doesNotMatch(
    'https://evil.test/?next=https://portal-a.example.com/arcgis',
    interceptor.urls
  );
  assert.deepEqual(
    queryAfter(interceptor, 'https://portal-a.example.com/arcgis/rest/services/Demo', {
      existing: '1',
    }),
    { existing: '1', token: 'token-a' }
  );
  assert.deepEqual(
    queryAfter(interceptor, 'https://portal-a.example.com.evil.test/arcgis/rest/services/Demo'),
    {}
  );
  // Same token again is idempotent.
  assert.equal(
    manager.apply({ url: 'https://portal-a.example.com/arcgis', token: 'token-a' }),
    true
  );
  assert.equal(calls.destroy, 1);
  assert.equal(calls.register.length, 3);
  assert.equal(esriConfig.request.interceptors.length, 1);
});

test('portal-auth: 切换门户先清旧凭据和旧拦截器，只向当前主机注入新 token', () => {
  const { esriConfig, IdentityManager, calls } = createFakeSdk();
  const manager = createPortalAuthManager({ esriConfig, IdentityManager });
  manager.apply({ url: 'https://portal-a.example.com/arcgis', token: 'token-a' });
  const oldInterceptor = esriConfig.request.interceptors[0];
  const orderBefore = calls.order.length;

  assert.equal(
    manager.apply({ url: 'https://portal-b.example.com/arcgis', token: 'token-b' }),
    true
  );
  assert.equal(calls.destroy, 2);
  assert.deepEqual(calls.order.slice(orderBefore), [
    'destroy',
    'register:https://portal-b.example.com/arcgis',
    'register:https://portal-b.example.com/arcgis/sharing/rest',
    'register:https://portal-b.example.com/server/rest/services',
  ]);
  assert.equal(esriConfig.request.interceptors.length, 1);
  const newInterceptor = esriConfig.request.interceptors[0];
  assert.notEqual(newInterceptor, oldInterceptor);
  assert.equal(esriConfig.request.interceptors.includes(oldInterceptor), false);
  assert.equal(esriConfig.portalUrl, 'https://portal-b.example.com/arcgis');

  assert.deepEqual(
    queryAfter(newInterceptor, 'https://portal-b.example.com/arcgis/rest/services/Demo'),
    { token: 'token-b' }
  );
  assert.deepEqual(
    queryAfter(newInterceptor, 'https://portal-a.example.com/arcgis/rest/services/Old'),
    {}
  );
  assert.equal(calls.register.at(-1).token, 'token-b');
});

test('portal-auth: token 刷新替换拦截器，退出登录清空全部运行时凭据', () => {
  const { esriConfig, IdentityManager, calls } = createFakeSdk();
  const manager = createPortalAuthManager({ esriConfig, IdentityManager });
  manager.apply({ url: 'https://portal-b.example.com/arcgis', token: 'token-b1' });
  const firstInterceptor = esriConfig.request.interceptors[0];

  manager.apply({ url: 'https://portal-b.example.com/arcgis', token: 'token-b2' });
  assert.equal(calls.destroy, 2);
  assert.equal(esriConfig.request.interceptors.length, 1);
  assert.notEqual(esriConfig.request.interceptors[0], firstInterceptor);
  assert.deepEqual(
    queryAfter(esriConfig.request.interceptors[0], 'https://portal-b.example.com/arcgis/rest'),
    { token: 'token-b2' }
  );

  assert.equal(manager.apply(null), false);
  assert.equal(calls.destroy, 3);
  assert.equal(esriConfig.request.interceptors.length, 0);
  assert.equal(esriConfig.portalUrl, 'https://www.arcgis.com');
  assert.deepEqual(manager.state(), { url: '', token: '', active: false });

  // Repeated unauthenticated apply is a no-op.
  assert.equal(manager.apply({ url: '', token: '' }), false);
  assert.equal(calls.destroy, 3);

  // Re-login works after sign-out.
  assert.equal(
    manager.apply({ url: 'https://portal-a.example.com/arcgis', token: 'token-a2' }),
    true
  );
  assert.equal(esriConfig.request.interceptors.length, 1);
  assert.deepEqual(
    queryAfter(esriConfig.request.interceptors[0], 'https://portal-a.example.com/arcgis/rest'),
    { token: 'token-a2' }
  );
});
