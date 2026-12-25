import { API_PREFIX } from '../shared.js';
import { BASE_CSS } from './styles.js';
import { zh as zhText, en as enText } from './i18n.js';

const NS = 'dshArcgisViewer';
const zh = {
  launcher: 'ArcGIS',
  title: 'ArcGIS 服务查看器',
  tab: 'ArcGIS',
  settingsTitle: 'ArcGIS 服务查看器',
  enter: '打开 ArcGIS 侧栏面板',
  exit: '退出工作台',
  ...zhText,
};
const en = {
  launcher: 'ArcGIS',
  title: 'ArcGIS services viewer',
  tab: 'ArcGIS',
  settingsTitle: 'ArcGIS services viewer',
  enter: 'Open ArcGIS side panel',
  exit: 'Exit workbench',
  ...enText,
};

let translateText = (text) => text;

function tr(text, vars) {
  const raw = String(text ?? '');
  let out = '';
  try {
    out = translateText(raw);
  } catch {
    out = raw;
  }
  if (typeof out !== 'string' || !out) out = raw;
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      out = out
        .split(`{${key}}`)
        .join(value === undefined || value === null ? '' : String(value));
    }
  }
  return out;
}

const BASEMAP_FALLBACKS = [
  { id: 'tianditu-vec-w', title: '天地图-矢量（球面墨卡托）' },
  { id: 'tianditu-vec', title: '天地图-矢量（CGCS2000）' },
  { id: 'tianditu-img-w', title: '天地图-影像（球面墨卡托）' },
  { id: 'tianditu-img', title: '天地图-影像（CGCS2000）' },
  { id: 'tianditu-ter-w', title: '天地图-地形（球面墨卡托）' },
  { id: 'tianditu-ter', title: '天地图-地形（CGCS2000）' },
  { id: 'none', title: '无底图' },
];

let React;
let h;
let OverlayBoundary = null;
let commandSeq = 0;
const TAB_ID = 'dsh-arcgis-services-viewer/tab';
const TAB_KIND = 'dsh-arcgis-services-viewer';
let tabTitleText = 'ArcGIS';

function normalizeRuntimeErrors(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => {
      if (typeof item === 'string') {
        const message = item.trim();
        return message ? { message } : null;
      }
      if (!item || typeof item !== 'object') return null;
      const message = String(item.message || item.error || '').trim();
      if (!message) return null;
      return {
        ...(item.key ? { key: String(item.key) } : {}),
        ...(item.title ? { title: String(item.title) } : {}),
        ...(item.stage ? { stage: String(item.stage) } : {}),
        message,
        ...(item.stack ? { stack: String(item.stack).slice(0, 1500) } : {}),
      };
    })
    .filter(Boolean);
}

function normalizeRuntimeLogs(list) {
  return (Array.isArray(list) ? list : [])
    .map((item) => String(item || '').trim().slice(0, 1000))
    .filter(Boolean)
    .slice(-30);
}

function formatRuntimeErrors(errors) {
  return normalizeRuntimeErrors(errors)
    .map(
      (item) =>
        `${item.title ? `${item.title}：` : ''}${item.message}${item.stack ? `\n${item.stack}` : ''}`
    )
    .join('；');
}

function arcgisTabInSession(sidebar, sessionId = '') {
  if (!sidebar) return null;
  try {
    if (typeof sidebar.tabsIn === 'function') {
      const target = sessionId || sidebar.mounted?.getSnapshot?.();
      if (target) {
        const tabs = sidebar.tabsIn(target);
        if (Array.isArray(tabs)) {
          const hit = tabs.find((tab) => tab && tab.kind === TAB_KIND && tab.id);
          if (hit) return hit;
        }
      }
    }
  } catch {
    /* fall back to opening the tab */
  }
  return null;
}

function ensureArcgisTabType(runtime) {
  const tabs = runtime?.get?.('sidebarRightTabs');
  if (!tabs || typeof tabs.register !== 'function') return false;
  try {
    if (typeof tabs.get === 'function' && tabs.get(TAB_KIND)) return true;
  } catch {
    /* fall through and try registering */
  }
  try {
    const dispose = tabs.register({
      id: TAB_ID,
      kind: TAB_KIND,
      title: () => tabTitleText,
    });
    if (typeof runtime.effect === 'function') runtime.effect(() => dispose);
    return true;
  } catch (err) {
    console.warn('[dsh-arcgis] could not register sidebar tab type', err);
    return false;
  }
}

function openArcgisPanel(runtime, sessionId) {
  ensureArcgisTabType(runtime);
  try {
    const sidebar = runtime?.sidebarRight;
    if (!sidebar) return false;
    const mounted = sidebar.mounted?.getSnapshot?.();
    const targetSession = sessionId || mounted || '';
    const existing = arcgisTabInSession(sidebar, targetSession);
    if (sessionId && mounted && mounted !== sessionId && typeof sidebar.openTabIn === 'function') {
      sidebar.openTabIn(sessionId, TAB_KIND);
    } else if (existing) {
      try {
        sidebar.focus?.(existing.id);
      } catch {
        // Focusing a stale tab can fail; opening by kind reveals/creates it instead.
        sidebar.openTab?.(TAB_KIND);
      }
    } else {
      sidebar.openTab(TAB_KIND);
    }
    if (typeof sidebar.isExpanded === 'function' && !sidebar.isExpanded()) {
      sidebar.toggleExpanded();
    }
    return true;
  } catch (err) {
    console.warn('[dsh-arcgis] could not open sidebar panel', err);
    return false;
  }
}

function openArcgisSettings() {
  if (typeof document === 'undefined') return;
  const selectSection = () => {
    const dialog = document.querySelector('[role="dialog"], dialog');
    if (!dialog) return false;
    const target = [...dialog.querySelectorAll('button')].find((button) =>
      /ArcGIS 服务查看器|ArcGIS services viewer/i.test(button.innerText || '')
    );
    if (!target) return false;
    target.click();
    return true;
  };
  if (selectSection()) return;
  try {
    const isMac = /mac/i.test(navigator.platform || '');
    const event = new KeyboardEvent('keydown', {
      key: ',',
      code: 'Comma',
      ctrlKey: !isMac,
      metaKey: isMac,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
  } catch {
    /* best effort */
  }
  setTimeout(selectSection, 220);
  setTimeout(selectSection, 700);
}

function requestOpenArcgisSettings() {
  try {
    window.dispatchEvent(new CustomEvent('dsh-arcgis-open-settings'));
  } catch {
    /* dispatch is best effort */
  }
  openArcgisSettings();
}

function toggleArcgisPanel(runtime, sessionId) {
  ensureArcgisTabType(runtime);
  try {
    const sidebar = runtime?.sidebarRight;
    if (!sidebar) return false;
    const mounted = sidebar.mounted?.getSnapshot?.();
    const active = typeof sidebar.active === 'function' ? sidebar.active() : null;
    const currentSession = sessionId || mounted || '';
    const existing = arcgisTabInSession(sidebar, currentSession);
    if (
      existing &&
      sidebar.isExpanded?.() &&
      mounted === currentSession &&
      active?.id === existing.id
    ) {
      sidebar.toggleExpanded();
      return true;
    }
  } catch {
    /* fall through to open */
  }
  return openArcgisPanel(runtime, sessionId);
}

async function api(path, options = {}, sessionId = '') {
  const init = { ...options, headers: { ...(options.headers || {}) } };
  if (init.body && !init.headers['content-type']) {
    init.headers['content-type'] = 'application/json';
  }
  if (sessionId) init.headers['x-dsh-arcgis-session'] = String(sessionId);
  const res = await fetch(`${API_PREFIX}${path}`, init);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || tr('请求失败（HTTP {status}）', { status: res.status }));
  }
  return data;
}

function safeFileName(value, fallback = 'print') {
  return (
    String(value || fallback)
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
      .slice(0, 80) || fallback
  );
}

function makeCommandToken() {
  try {
    if (globalThis.crypto?.getRandomValues) {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    /* fall through to Math.random */
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random()
    .toString(36)
    .slice(2)}`;
}

function downloadOutput(viewId, output, sessionId = '') {
  if (!output?.name) return;
  const anchor = document.createElement('a');
  const suffix = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
  anchor.href = `${API_PREFIX}/views/${encodeURIComponent(viewId)}/outputs/${encodeURIComponent(output.name)}${suffix}`;
  anchor.download = output.name;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => anchor.remove(), 1000);
}

function MapIcon({ size = 14 }) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    h('path', { d: 'M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3Z' }),
    h('path', { d: 'M9 3v15M15 6v15' })
  );
}

function ArcGisStyle() {
  return h('style', { 'data-dsh-arcgis-services-viewer': 'styles' }, BASE_CSS);
}

function Modal({ title, onClose, children, footer }) {
  return h(
    'div',
    {
      className: 'dsh-arcgis-modal-backdrop',
      onMouseDown: (e) => {
        if (e.target === e.currentTarget) onClose?.();
      },
    },
    h(
      'div',
      { className: 'dsh-arcgis-modal', role: 'dialog', 'aria-label': title },
      h(
        'div',
        { className: 'dsh-arcgis-modal-head' },
        h('span', null, title),
        h('button', { type: 'button', className: 'dsh-arcgis-btn', onClick: onClose }, tr('关闭'))
      ),
      h('div', { className: 'dsh-arcgis-modal-body' }, children),
      footer ? h('div', { className: 'dsh-arcgis-modal-foot' }, footer) : null
    )
  );
}

function PrintDialog({ view, onClose, onSubmit, sessionId = '' }) {
  const [format, setFormat] = React.useState('png');
  const [title, setTitle] = React.useState(view?.title || '');
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState('');

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setStatus(tr('正在生成图片…'));
    try {
      const res = await onSubmit({
        format,
        title: title || view?.title || '',
      });
      setStatus(tr('已生成 {name}', { name: res.output?.name || tr('输出文件') }));
      if (res.output) downloadOutput(view?.id, res.output, sessionId);
    } catch (err) {
      setStatus(tr('打印失败：{error}', { error: err?.message || err }));
    } finally {
      setBusy(false);
    }
  };

  return h(
    Modal,
    {
      title: tr('打印出图'),
      onClose,
      footer: [
        h(
          'button',
          { key: 'cancel', type: 'button', className: 'dsh-arcgis-btn', onClick: onClose },
          tr('关闭')
        ),
        h(
          'button',
          {
            key: 'submit',
            type: 'button',
            className: 'dsh-arcgis-btn dsh-arcgis-btn-primary',
            disabled: busy,
            onClick: submit,
          },
          busy ? tr('正在出图…') : tr('快速出图')
        ),
      ],
    },
    h(
      'div',
      { className: 'dsh-arcgis-field' },
      h('label', null, tr('标题')),
      h('input', {
        value: title,
        onChange: (e) => setTitle(e.target.value),
        placeholder: tr('默认使用视图名称'),
      })
    ),
    h(
      'div',
      { className: 'dsh-arcgis-field' },
      h('label', null, tr('输出格式')),
      h(
        'select',
        { value: format, onChange: (e) => setFormat(e.target.value) },
        h('option', { key: 'png', value: 'png' }, tr('PNG 图片')),
        h('option', { key: 'jpg', value: 'jpg' }, tr('JPG 图片')),
        h('option', { key: 'pdf', value: 'pdf' }, tr('PDF 文档（图片型）'))
      )
    ),
    h(
      'div',
      { className: 'dsh-arcgis-muted' },
      tr('快速出图直接截取当前视图画面，支持 PNG、JPG 和图片型 PDF。')
    ),
    status
      ? h(
          'div',
          { className: 'dsh-arcgis-muted', 'data-error': String(/失败|fail/i.test(status)) },
          status
        )
      : null
  );
}

function SettingsPanel({ onChanged }) {
  const [config, setConfig] = React.useState(null);
  const [pluginVersion, setPluginVersion] = React.useState('');
  const [basemaps, setBasemaps] = React.useState(BASEMAP_FALLBACKS);
  const [status, setStatus] = React.useState('');
  const [portalFormOpen, setPortalFormOpen] = React.useState(false);
  const [editingPortalId, setEditingPortalId] = React.useState('');
  const [portalForm, setPortalForm] = React.useState({
    name: '',
    url: '',
    username: '',
    password: '',
    hasPassword: false,
  });
  const [portalMenuId, setPortalMenuId] = React.useState('');
  const [healthById, setHealthById] = React.useState({});
  const [viewerForm, setViewerForm] = React.useState({
    defaultBasemap: 'none',
    defaultLabels: true,
    tiandituToken: '',
  });

  const reload = React.useCallback(async () => {
    try {
      const [cfg, bm] = await Promise.all([
        api('/config'),
        api('/basemaps').catch(() => null),
      ]);
      const next = cfg.config;
      setConfig(next);
      setPluginVersion(String(cfg.version || '').trim());
      if (bm?.basemaps?.length) setBasemaps(bm.basemaps);
      setViewerForm({
        defaultBasemap: next?.viewer?.defaultBasemap || 'none',
        defaultLabels: next?.viewer?.defaultLabels !== false,
        tiandituToken: '',
      });
    } catch (err) {
      setStatus(tr('读取设置失败：{error}', { error: err?.message || err }));
    }
  }, []);

  React.useEffect(() => {
    reload();
  }, [reload]);

  const act = async (fn, successText) => {
    setStatus(tr('请稍候…'));
    try {
      await fn();
      setStatus(tr(successText));
      await reload();
      onChanged?.();
      try {
        window.dispatchEvent(new CustomEvent('dsh-arcgis-config-changed'));
      } catch {
        /* event dispatch is best effort */
      }
    } catch (err) {
      setStatus(tr('操作失败：{error}', { error: err?.message || err }));
    }
  };

  const openAddPortal = () => {
    setEditingPortalId('');
    setPortalForm({ name: '', url: '', username: '', password: '', hasPassword: false });
    setPortalFormOpen(true);
    setPortalMenuId('');
    setStatus('');
  };

  const openEditPortal = (portal) => {
    setEditingPortalId(portal.id);
    setPortalForm({
      name: portal.name && portal.name !== portal.url ? portal.name : '',
      url: portal.url || '',
      username: portal.username || '',
      password: '',
      hasPassword: Boolean(portal.hasPassword),
    });
    setPortalFormOpen(true);
    setPortalMenuId('');
    setStatus('');
  };

  const closePortalForm = () => {
    setPortalFormOpen(false);
    setEditingPortalId('');
    setPortalForm({ name: '', url: '', username: '', password: '', hasPassword: false });
    setStatus('');
  };

  const portalPayload = () => ({
    ...(editingPortalId ? { id: editingPortalId } : {}),
    name: portalForm.name.trim(),
    url: portalForm.url.trim(),
    username: portalForm.username.trim(),
    password: portalForm.password,
  });

  const portalAct = async (fn, successText, after) => {
    setStatus(tr('请稍候…'));
    try {
      await fn();
      await reload();
      onChanged?.();
      try {
        window.dispatchEvent(new CustomEvent('dsh-arcgis-config-changed'));
      } catch {
        /* event dispatch is best effort */
      }
      after?.();
      setStatus(tr(successText));
    } catch (err) {
      setStatus(tr('操作失败：{error}', { error: err?.message || err }));
    }
  };

  const submitPortalSignIn = () =>
    portalAct(
      () =>
        api('/portal/sign-in', {
          method: 'POST',
          body: JSON.stringify({
            ...portalPayload(),
            makeActive: !config?.activePortal || editingPortalId === config?.activePortal,
          }),
        }),
      '已登录并保存 Portal',
      closePortalForm
    );

  const submitPortalSave = () =>
    portalAct(
      () =>
        api('/portal/save', {
          method: 'POST',
          body: JSON.stringify(portalPayload()),
        }),
      '已保存门户',
      closePortalForm
    );

  const refreshPortalHealth = async () => {
    setPortalMenuId('');
    setStatus(tr('正在刷新门户状态…'));
    try {
      const res = await api('/portal/check', { method: 'POST', body: JSON.stringify({}) });
      setHealthById(res.health || {});
      setStatus(tr('门户状态已刷新'));
    } catch (err) {
      setStatus(tr('操作失败：{error}', { error: err?.message || err }));
    }
  };

  const signInExistingPortal = (portal) => {
    setPortalMenuId('');
    if (!portal.hasPassword) {
      openEditPortal(portal);
      setStatus(tr('这个门户还没有保存密码，请补充密码后登录'));
      return;
    }
    portalAct(
      () =>
        api('/portal/sign-in', {
          method: 'POST',
          body: JSON.stringify({
            id: portal.id,
            url: portal.url,
            username: portal.username,
            password: '',
            makeActive: portal.id === config?.activePortal,
          }),
        }),
      'Portal 已登录',
      closePortalForm
    );
  };

  const activateExistingPortal = (portal) => {
    setPortalMenuId('');
    portalAct(
      () =>
        api('/portal/activate', {
          method: 'POST',
          body: JSON.stringify({ portalId: portal.id }),
        }),
      tr('已切换到门户：{name}', { name: portal.name || portal.url })
    );
  };

  const signOutExistingPortal = (portal) => {
    setPortalMenuId('');
    portalAct(
      () =>
        api('/portal/sign-out', {
          method: 'POST',
          body: JSON.stringify({ portalId: portal.id }),
        }),
      '已退出登录'
    );
  };

  const removeExistingPortal = (portal) => {
    setPortalMenuId('');
    if (
      typeof window.confirm === 'function' &&
      !window.confirm(tr('删除门户「{name}」？', { name: portal.name || portal.url }))
    ) {
      return;
    }
    portalAct(
      () =>
        api('/portal/remove', {
          method: 'POST',
          body: JSON.stringify({ portalId: portal.id }),
        }),
      '已删除门户',
      () => {
        if (editingPortalId === portal.id) closePortalForm();
      }
    );
  };

  const saveViewer = () =>
    act(
      () =>
        api('/config/viewer', {
          method: 'POST',
          body: JSON.stringify({
            defaultBasemap: viewerForm.defaultBasemap,
            defaultLabels: viewerForm.defaultLabels,
            ...(viewerForm.tiandituToken.trim()
              ? { tiandituToken: viewerForm.tiandituToken.trim() }
              : {}),
          }),
        }),
      '底图设置已保存'
    );

  const clearTiandituToken = () =>
    act(
      () =>
        api('/config/viewer', {
          method: 'POST',
          body: JSON.stringify({ clearTiandituToken: true }),
        }),
      '已恢复内置默认 Token'
    );

  const portals = config?.portals || [];

  return h(
    React.Fragment,
    null,
    status
      ? h(
          'div',
          { className: 'dsh-arcgis-settings-status', 'data-error': String(/失败|fail/i.test(status)) },
          status
        )
      : null,
    h(
      'div',
      { className: 'dsh-arcgis-card' },
      h(
        'div',
        { className: 'dsh-arcgis-card-head' },
        h('div', { className: 'dsh-arcgis-card-title' }, tr('插件版本')),
        h(
          'span',
          { className: 'dsh-arcgis-muted' },
          pluginVersion ? `v${pluginVersion}` : tr('未知')
        )
      ),
      h(
        'div',
        { className: 'dsh-arcgis-muted' },
        tr('当前安装的 ArcGIS 服务查看器版本；升级并重启后会在这里显示新版本。')
      )
    ),
    h(
      'div',
      { className: 'dsh-arcgis-card' },
      h(
        'div',
        { className: 'dsh-arcgis-card-head' },
        h('div', { className: 'dsh-arcgis-card-title' }, tr('门户')),
        h(
          'span',
          { className: 'dsh-arcgis-muted' },
          portals.length
            ? tr('{count} 个门户 · 当前：{name} · {state}', {
                count: portals.length,
                name:
                  portals.find((portal) => portal.id === config?.activePortal)?.name ||
                  portals.find((portal) => portal.id === config?.activePortal)?.url ||
                  tr('未选择'),
                state: portals.find((portal) => portal.id === config?.activePortal)?.signedIn
                  ? tr('已登录')
                  : tr('未登录'),
              })
            : tr('未配置')
        )
      ),
      h(
        'div',
        { className: 'dsh-arcgis-muted' },
        tr('登录 ArcGIS Enterprise Portal 后使用地图和三维服务数据源；Portal 账号和图层的服务凭据仅保存在本地。')
      ),
      h(
        'div',
        { className: 'dsh-arcgis-row' },
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-arcgis-btn',
            style: { flex: 'none' },
            onClick: openAddPortal,
          },
          tr('添加门户')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-arcgis-btn',
            style: { flex: 'none' },
            onClick: refreshPortalHealth,
          },
          tr('刷新')
        )
      ),
      portals.length
        ? portals.map((portal) => {
            const health = healthById[portal.id];
            const healthText = health
              ? tr(
                  { online: '在线', offline: '离线', 'auth-required': '需登录', error: '异常' }[
                    health.status
                  ] || health.status
                )
              : '';
            return h(
              'div',
              {
                key: portal.id,
                className: 'dsh-arcgis-portal-row',
                'data-active': String(portal.id === config?.activePortal),
              },
              h(
                'div',
                { className: 'dsh-arcgis-portal-head' },
                h(
                  'span',
                  { className: 'dsh-arcgis-layer-title', title: portal.url || portal.name || '' },
                  portal.url || portal.name || tr('未命名门户')
                ),
                portal.id === config?.activePortal
                  ? h('span', { className: 'dsh-arcgis-badge dsh-arcgis-badge-active' }, tr('当前门户'))
                  : null,
                h(
                  'span',
                  { className: 'dsh-arcgis-badge' },
                  portal.signedIn ? tr('已登录') : tr('未登录')
                ),
                healthText
                  ? h(
                      'span',
                      {
                        className: 'dsh-arcgis-badge',
                        title: health?.error || '',
                        'data-state': health?.status || '',
                      },
                      healthText
                    )
                  : null
              ),
              h(
                'div',
                { className: 'dsh-arcgis-muted' },
                [
                  tr('登录身份：{identity}', {
                    identity: portal.fullName || portal.username || tr('未填写用户名'),
                  }),
                  portal.name && portal.name !== portal.url ? portal.name : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              ),
              h(
                'div',
                { className: 'dsh-arcgis-menu-wrap dsh-arcgis-portal-more' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-arcgis-btn dsh-arcgis-btn-ghost',
                    title: tr('门户操作'),
                    'aria-label': tr('{name} 操作', { name: portal.name || portal.url }),
                    'aria-haspopup': 'menu',
                    onClick: () =>
                      setPortalMenuId((current) => (current === portal.id ? '' : portal.id)),
                  },
                  '⋯'
                ),
                portalMenuId === portal.id
                  ? h(
                      'div',
                      { className: 'dsh-arcgis-menu', role: 'menu' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-arcgis-menu-item',
                          onClick: () => openEditPortal(portal),
                        },
                        tr('编辑')
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-arcgis-menu-item',
                          disabled: portal.id === config?.activePortal,
                          onClick: () => activateExistingPortal(portal),
                        },
                        tr('设为当前门户')
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-arcgis-menu-item',
                          onClick: () =>
                            portal.signedIn
                              ? signOutExistingPortal(portal)
                              : signInExistingPortal(portal),
                        },
                        portal.signedIn ? tr('退出登录') : tr('登录')
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dsh-arcgis-menu-item dsh-arcgis-menu-item-danger',
                          onClick: () => removeExistingPortal(portal),
                        },
                        tr('删除')
                      )
                    )
                  : null
              )
            );
          })
        : h(
            'div',
            { className: 'dsh-arcgis-empty' },
            tr('还没有保存门户；点「添加门户」填写地址和账号后登录。')
          ),
      portalFormOpen
        ? h(
            'div',
            { className: 'dsh-arcgis-portal-form' },
            h(
              'div',
              { className: 'dsh-arcgis-card-title' },
              editingPortalId ? tr('编辑门户') : tr('添加门户')
            ),
            h(
              'div',
              { className: 'dsh-arcgis-row' },
              h(
                'div',
                { className: 'dsh-arcgis-field' },
                h('label', null, tr('名称（可选）')),
                h('input', {
                  value: portalForm.name,
                  placeholder: tr('例如 GeoScene Enterprise'),
                  onChange: (e) => setPortalForm({ ...portalForm, name: e.target.value }),
                })
              ),
              h(
                'div',
                { className: 'dsh-arcgis-field' },
                h('label', null, tr('门户地址')),
                h('input', {
                  value: portalForm.url,
                  placeholder: 'https://host/portal',
                  onChange: (e) => setPortalForm({ ...portalForm, url: e.target.value }),
                })
              )
            ),
            h(
              'div',
              { className: 'dsh-arcgis-row' },
              h(
                'div',
                { className: 'dsh-arcgis-field' },
                h('label', null, tr('用户名')),
                h('input', {
                  value: portalForm.username,
                  placeholder: 'portaladmin',
                  onChange: (e) => setPortalForm({ ...portalForm, username: e.target.value }),
                })
              ),
              h(
                'div',
                { className: 'dsh-arcgis-field' },
                h('label', null, tr('密码')),
                h('input', {
                  type: 'password',
                  value: portalForm.password,
                  placeholder:
                    editingPortalId && portalForm.hasPassword
                      ? tr('已保存，留空表示不修改')
                      : tr('登录密码'),
                  onChange: (e) => setPortalForm({ ...portalForm, password: e.target.value }),
                })
              )
            ),
            h(
              'div',
              { className: 'dsh-arcgis-row' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-arcgis-btn dsh-arcgis-btn-primary',
                  style: { flex: 'none' },
                  onClick: submitPortalSignIn,
                },
                tr('登录并保存')
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-arcgis-btn',
                  style: { flex: 'none' },
                  onClick: submitPortalSave,
                },
                tr('保存')
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-arcgis-btn',
                  style: { flex: 'none' },
                  onClick: closePortalForm,
                },
                tr('取消')
              )
            )
          )
        : null
    ),
    h(
      'div',
      { className: 'dsh-arcgis-card' },
      h('div', { className: 'dsh-arcgis-card-title' }, tr('新视图默认底图')),
      h(
        'div',
        { className: 'dsh-arcgis-row' },
        h(
          'div',
          { className: 'dsh-arcgis-field' },
          h('label', null, tr('默认底图')),
          h(
            'select',
            {
              value: viewerForm.defaultBasemap,
              onChange: (e) => setViewerForm({ ...viewerForm, defaultBasemap: e.target.value }),
            },
            basemaps.map((item) =>
              h('option', { key: item.id, value: item.id }, tr(item.title || item.id))
            )
          )
        ),
        h(
          'div',
          { className: 'dsh-arcgis-field' },
          h('label', null, tr('天地图浏览器端 Token（留空保持当前）')),
          h('input', {
            value: viewerForm.tiandituToken,
            placeholder: config?.viewer?.hasTiandituToken
              ? tr('已配置自定义 Token，输入新值可替换')
              : tr('当前使用内置默认 Token，可选填自定义 Token'),
            onChange: (e) => setViewerForm({ ...viewerForm, tiandituToken: e.target.value }),
          }),
          h(
            'div',
            { className: 'dsh-arcgis-muted' },
            config?.viewer?.hasTiandituToken ? tr('已使用自定义 Token') : tr('使用内置默认 Token')
          )
        )
      ),
      h(
        'label',
        { className: 'dsh-arcgis-check' },
        h('input', {
          type: 'checkbox',
          checked: viewerForm.defaultLabels,
          onChange: (e) => setViewerForm({ ...viewerForm, defaultLabels: e.target.checked }),
        }),
        h('span', null, tr('默认显示天地图标注'))
      ),
      h(
        'div',
        { className: 'dsh-arcgis-row' },
        config?.viewer?.hasTiandituToken
          ? h(
              'button',
              {
                type: 'button',
                className: 'dsh-arcgis-btn',
                style: { flex: 'none' },
                onClick: clearTiandituToken,
              },
              tr('恢复内置默认 Token')
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-arcgis-btn',
            style: { flex: 'none' },
            onClick: saveViewer,
          },
          tr('保存底图设置')
        )
      )
    )
  );
}

function ArcGisSettingsPage() {
  return h(
    React.Fragment,
    null,
    h(ArcGisStyle),
    h(
      'div',
      { className: 'dsh-arcgis-settings-page' },
      h(
        'div',
        { className: 'dsh-arcgis-muted' },
        tr('配置 ArcGIS Portal 与新视图默认底图。保存后已打开的地图视图会自动刷新 Portal 认证。')
      ),
      h(SettingsPanel, null)
    )
  );
}

function RenameDialog({ view, onClose, onSubmit }) {
  const [value, setValue] = React.useState(view?.title || '');
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef(null);

  React.useEffect(() => {
    inputRef.current?.focus?.();
    inputRef.current?.select?.();
  }, []);

  const submit = async () => {
    const title = value.trim();
    if (!title || busy) return;
    setBusy(true);
    try {
      await onSubmit(title);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return h(
    Modal,
    {
      title: tr('重命名视图'),
      onClose,
      footer: [
        h(
          'button',
          { key: 'cancel', type: 'button', className: 'dsh-arcgis-btn', onClick: onClose },
          tr('取消')
        ),
        h(
          'button',
          {
            key: 'save',
            type: 'button',
            className: 'dsh-arcgis-btn dsh-arcgis-btn-primary',
            disabled: busy || !value.trim(),
            onClick: submit,
          },
          busy ? tr('保存中…') : tr('保存')
        ),
      ],
    },
    h(
      'div',
      { className: 'dsh-arcgis-field' },
      h('label', null, tr('视图名称')),
      h('input', {
        ref: inputRef,
        value,
        placeholder: tr('输入视图名称'),
        onChange: (e) => setValue(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter') submit();
        },
      })
    )
  );
}

function Workbench({ runtime, sessionId }) {
  const [state, setState] = React.useState(null);
  const [error, setError] = React.useState('');
  const [runtimeError, setRuntimeError] = React.useState('');
  const [lastMessage, setLastMessage] = React.useState('');
  const [frameReady, setFrameReady] = React.useState(false);
  const [refreshTick, setRefreshTick] = React.useState(0);
  const [basemapOpen, setBasemapOpen] = React.useState(false);
  const [basemaps, setBasemaps] = React.useState(BASEMAP_FALLBACKS);
  const [tabMenu, setTabMenu] = React.useState(null);
  const [renameTarget, setRenameTarget] = React.useState(null);
  const [printOpen, setPrintOpen] = React.useState(false);
  const [frameReload, setFrameReload] = React.useState(0);
  const [runtimeGeneration, setRuntimeGeneration] = React.useState(0);

  const iframeRef = React.useRef(null);
  const workbenchRef = React.useRef(null);
  const frameReadyRef = React.useRef(false);
  const syncedKeyRef = React.useRef('');
  const syncedRevisionRef = React.useRef(0);
  const syncedSceneRef = React.useRef('');
  const syncedBasemapRef = React.useRef('');
  const pendingBasemapForceRef = React.useRef(false);
  const pendingHmrErrorRef = React.useRef(null);
  const activeViewIdRef = React.useRef('');
  const activeRevisionRef = React.useRef(0);
  const lastActiveViewIdRef = React.useRef('');
  const revisionErrorsRef = React.useRef([]);
  const revisionLogsRef = React.useRef([]);
  const pendingCmdsRef = React.useRef(new Map());
  const processingJobsRef = React.useRef(new Set());
  const stateRef = React.useRef(null);
  const processJobRef = React.useRef(null);
  const cmdTokenRef = React.useRef('');
  if (!cmdTokenRef.current) cmdTokenRef.current = makeCommandToken();
  const runtimeOriginRef = React.useRef('');
  const persistedViewStateRef = React.useRef(new Map());
  const hmrAppliedRevisionRef = React.useRef(null);

  const activeViewId = state?.activeViewId || '';
  const activeView = state?.view || null;
  const activeSpatialReference = activeView?.spatialReference ?? '';
  const activeRevision = activeView?.revision || 0;
  const activeBasemapId = activeView?.basemap?.id || 'none';
  const runtimeUrl = state?.runtimeUrl || '';
  let runtimeOrigin = '';
  try {
    runtimeOrigin = runtimeUrl ? new URL(runtimeUrl).origin : '';
  } catch {
    runtimeOrigin = '';
  }
  runtimeOriginRef.current = runtimeOrigin;
  stateRef.current = state;
  activeViewIdRef.current = activeViewId;
  activeRevisionRef.current = activeRevision;

  const refresh = React.useCallback(() => setRefreshTick((value) => value + 1), []);
  const call = React.useCallback(
    (path, options) => api(path, options || {}, sessionId),
    [sessionId]
  );
  const reportRuntimeStatus = React.useCallback(
    (status, message = '', revision, errors = [], logs = [], scene = null) => {
      const viewId = activeViewIdRef.current;
      if (!viewId) return;
      const rev = Number.isFinite(revision)
        ? revision
        : syncedRevisionRef.current || activeRevisionRef.current;
      call(`/views/${encodeURIComponent(viewId)}/runtime-status`, {
        method: 'POST',
        body: JSON.stringify({
          state: status,
          revision: rev,
          message,
          errors: normalizeRuntimeErrors(errors),
          logs: normalizeRuntimeLogs(logs),
          ...(scene && typeof scene === 'object' ? { scene } : {}),
        }),
      }).catch(() => {
        /* runtime diagnostics reporting is best effort */
      });
    },
    [call]
  );

  const addRuntimeErrors = React.useCallback((incoming) => {
    const list = normalizeRuntimeErrors(incoming);
    const current = revisionErrorsRef.current;
    for (const entry of list) {
      if (
        !current.some(
          (item) =>
            item.message === entry.message &&
            (item.stack || '') === (entry.stack || '') &&
            (item.title || '') === (entry.title || '')
        )
      ) {
        current.push(entry);
      }
    }
    return list.length > 0;
  }, []);

  const sendCommand = React.useCallback((cmd, args = {}, timeoutMs = 30000) => {
    return new Promise((resolve, reject) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) {
        reject(new Error(tr('地图运行时尚未就绪')));
        return;
      }
      const targetOrigin = runtimeOriginRef.current;
      if (!targetOrigin) {
        reject(new Error(tr('地图运行时地址无效')));
        return;
      }
      const id = `cmd-${(commandSeq += 1)}`;
      const timer = setTimeout(() => {
        pendingCmdsRef.current.delete(id);
        reject(new Error(tr('运行时命令超时：{cmd}', { cmd })));
      }, timeoutMs);
      pendingCmdsRef.current.set(id, { resolve, reject, timer });
      win.postMessage(
        {
          source: 'dsh-arcgis-shell',
          type: 'cmd',
          id,
          cmd,
          args,
          token: cmdTokenRef.current,
        },
        targetOrigin
      );
    });
  }, []);

  const persistViewState = React.useCallback(
    async (viewId) => {
      if (!viewId || !frameReadyRef.current) return false;
      try {
        const state = await sendCommand('getViewState', {}, 2000);
        if (!state) return false;
        const next = {
          spatialReference: state.spatialReference ?? null,
          extent: state.extent || null,
          camera: state.camera || null,
        };
        if (!next.extent && !next.camera) return false;
        const fingerprint = JSON.stringify(next);
        if (persistedViewStateRef.current.get(viewId) === fingerprint) return true;
        await call(`/views/${encodeURIComponent(viewId)}/view`, {
          method: 'POST',
          body: JSON.stringify({ state: next }),
        });
        persistedViewStateRef.current.set(viewId, fingerprint);
        return true;
      } catch {
        return false;
      }
    },
    [call, sendCommand]
  );

  // Poll workspace state.
  React.useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = async () => {
      try {
        const data = await call('/state');
        if (!alive) return;
        const previousViewId = lastActiveViewIdRef.current;
        if (previousViewId && data.activeViewId && data.activeViewId !== previousViewId) {
          await persistViewState(previousViewId);
          if (!alive) return;
          lastActiveViewIdRef.current = data.activeViewId;
        } else if (data.activeViewId && !previousViewId) {
          lastActiveViewIdRef.current = data.activeViewId;
        }
        setState(data);
        setError('');
      } catch (err) {
        if (alive) setError(err?.message || String(err));
      } finally {
        if (alive) timer = setTimeout(load, document.hidden ? 3000 : 1000);
      }
    };
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [refreshTick, call, persistViewState]);

  React.useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener('dsh-arcgis-focus', onFocus);
    return () => window.removeEventListener('dsh-arcgis-focus', onFocus);
  }, [refresh]);

  // Reset runtime state when switching active view or its spatial reference.
  React.useEffect(() => {
    frameReadyRef.current = false;
    setFrameReady(false);
    syncedKeyRef.current = '';
    syncedRevisionRef.current = 0;
    syncedSceneRef.current = '';
    syncedBasemapRef.current = '';
    pendingBasemapForceRef.current = false;
    pendingHmrErrorRef.current = null;
    hmrAppliedRevisionRef.current = null;
    revisionErrorsRef.current = [];
    revisionLogsRef.current = [];
    setRuntimeError('');
    for (const [, pending] of pendingCmdsRef.current) {
      clearTimeout(pending.timer);
      pending.reject(new Error(tr('视图已切换')));
    }
    pendingCmdsRef.current.clear();
  }, [activeViewId, activeSpatialReference]);

  React.useEffect(() => {
    // HMR can apply a new paint.js before the periodic /state poll delivers the
    // new view revision. Fetch /state once on runtime events so the applied /
    // error status is reported with the new revision immediately, and remember
    // it so the later UI sync does not re-run the same paint.js a second time.
    const reportRuntimeEvent = async (status, message, errors, logs, scene) => {
      const targetViewId = activeViewIdRef.current;
      if (!targetViewId) return;
      let revision = syncedRevisionRef.current || activeRevisionRef.current;
      try {
        const data = await call('/state');
        if (activeViewIdRef.current !== targetViewId) return;
        if (data?.activeViewId === targetViewId) {
          const incoming = Number(data?.view?.revision) || 0;
          if (incoming > revision) {
            hmrAppliedRevisionRef.current = { viewId: targetViewId, revision: incoming };
            revision = incoming;
          }
        }
      } catch {
        /* fall back to the last known revision */
      }
      reportRuntimeStatus(status, message, revision, errors, logs, scene);
    };
    const onMessage = (event) => {
      const msg = event.data;
      if (!msg || msg.source !== 'dsh-arcgis-scene') return;
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      if (!runtimeOriginRef.current || event.origin !== runtimeOriginRef.current) return;
      if (msg.type === 'ready') {
        frameReadyRef.current = true;
        setFrameReady(true);
        syncedKeyRef.current = '';
        syncedSceneRef.current = '';
        syncedBasemapRef.current = '';
        setRuntimeGeneration((value) => value + 1);
        setRuntimeError('');
        reportRuntimeStatus('ready', '', activeRevisionRef.current, [], [], msg.scene || null);
      } else if (msg.type === 'log') {
        const message = String(msg.message || '').trim().slice(0, 1000);
        if (message && !revisionLogsRef.current.includes(message)) {
          revisionLogsRef.current.push(message);
          if (revisionLogsRef.current.length > 30) revisionLogsRef.current.shift();
        }
      } else if (msg.type === 'error') {
        const message = msg.message || tr('ArcGIS 运行时错误');
        if (msg.source === 'vite') {
          pendingHmrErrorRef.current = {
            message,
            stack: String(msg.stack || '').slice(0, 1500),
            at: Date.now(),
          };
        }
        const incoming =
          Array.isArray(msg.errors) && msg.errors.length
            ? msg.errors
            : [
                {
                  stage: /paint\.js|样式代码/.test(message) ? 'paint' : 'runtime',
                  message,
                  stack: msg.stack || '',
                },
              ];
        addRuntimeErrors(incoming);
        setRuntimeError(message);
        reportRuntimeEvent(
          'error',
          message,
          [...revisionErrorsRef.current],
          [...revisionLogsRef.current],
          null
        );
      } else if (msg.type === 'applied') {
        // A successful apply starts a fresh diagnostics slate: errors left
        // over from a previous failed HMR update must not fail this revision.
        revisionErrorsRef.current = [];
        const logs = [...revisionLogsRef.current];
        setRuntimeError('');
        reportRuntimeEvent('applied', '', [], logs, msg.scene || null);
      } else if (msg.type === 'cmd-reply') {
        const pending = pendingCmdsRef.current.get(msg.id);
        if (!pending) return;
        pendingCmdsRef.current.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.ok) pending.resolve(msg.data);
        else pending.reject(new Error(msg.error || tr('{id} 执行失败', { id: msg.id })));
      } else if (msg.type === 'interact') {
        setBasemapOpen(false);
        setTabMenu(null);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [reportRuntimeStatus, addRuntimeErrors, call]);

  const runQuickPrint = React.useCallback(
    async (viewId, args, fallback = false) => {
      const wanted = String(args.format || 'png').toLowerCase();
      const format = ['png', 'jpg', 'pdf'].includes(wanted) ? wanted : 'png';
      const shotFormat = format === 'pdf' || format === 'jpg' ? 'jpg' : 'png';
      const shot = await sendCommand(
        'takeScreenshot',
        { format: shotFormat, quality: 92 },
        60000
      );
      const baseName = safeFileName(args.title || 'print');
      let res;
      if (format === 'pdf') {
        res = await call('/print/quick-pdf', {
          method: 'POST',
          body: JSON.stringify({
            viewId,
            jpegDataUrl: shot.dataUrl,
            width: shot.width,
            height: shot.height,
            name: baseName,
            title: args.title || '',
          }),
        });
      } else {
        const ext = format === 'jpg' ? 'jpg' : 'png';
        res = await call(`/views/${encodeURIComponent(viewId)}/outputs`, {
          method: 'POST',
          body: JSON.stringify({
            name: `${baseName}-${Date.now()}.${ext}`,
            dataUrl: shot.dataUrl,
          }),
        });
      }
      return { output: res.output, format, fallback };
    },
    [sendCommand, call]
  );

  const runPrint = React.useCallback(
    async (viewId, args = {}) => {
      if (String(args.mode || 'quick').toLowerCase() === 'layout') {
        throw new Error(tr('排版出图暂未启用，请使用快速出图'));
      }
      const format = String(args.format || 'png').toLowerCase();
      return runQuickPrint(viewId, { ...args, format }, false);
    },
    [runQuickPrint]
  );

  // Sync workspace view state into the runtime when revision changes.
  React.useEffect(() => {
    if (!frameReady || !activeViewId || !activeView) return;
    const key = `${activeViewId}:${activeRevision}:${runtimeGeneration}`;
    if (syncedKeyRef.current === key) return;
    syncedKeyRef.current = key;
    syncedRevisionRef.current = activeRevision;
    if (activeView.readonly) {
      // 只读 Portal Web Map / Web Scene 由 portal-item.json 决定图层与底图，
      // 不能套用工作空间 scene.json 的同步逻辑。
      revisionErrorsRef.current = [];
      revisionLogsRef.current = [];
      setRuntimeError('');
      return;
    }
    const basemapJson = JSON.stringify(activeView.basemap || null);
    const sceneKey = JSON.stringify({
      basemap: activeView.basemap || null,
      layers: activeView.layers || [],
    });
    const firstSync = !syncedSceneRef.current;
    const sceneChanged = syncedSceneRef.current !== sceneKey;
    const basemapChanged = syncedBasemapRef.current !== basemapJson;
    const forceBasemap =
      firstSync || basemapChanged || pendingBasemapForceRef.current;
    pendingBasemapForceRef.current = false;
    syncedSceneRef.current = sceneKey;
    syncedBasemapRef.current = basemapJson;
    const hmrMark = hmrAppliedRevisionRef.current;
    if (hmrMark) {
      if (hmrMark.viewId !== activeViewId || hmrMark.revision <= activeRevision) {
        hmrAppliedRevisionRef.current = null;
      }
    }
    const hmrApplied =
      hmrMark &&
      hmrMark.viewId === activeViewId &&
      hmrMark.revision === activeRevision;
    if (hmrApplied) hmrAppliedRevisionRef.current = null;
    if (hmrApplied && !sceneChanged && !forceBasemap) {
      // The runtime already applied this revision through HMR; only sync the
      // bookkeeping, no duplicate reapply command.
      pendingHmrErrorRef.current = null;
      revisionErrorsRef.current = [];
      revisionLogsRef.current = [];
      return;
    }
    const pendingHmr = pendingHmrErrorRef.current;
    if (pendingHmr && Date.now() - pendingHmr.at < 15000) {
      pendingHmrErrorRef.current = null;
    }
    revisionErrorsRef.current = [];
    revisionLogsRef.current = [];
    if (pendingHmr && Date.now() - pendingHmr.at < 15000) {
      addRuntimeErrors([
        { stage: 'paint', message: pendingHmr.message, stack: pendingHmr.stack || '' },
      ]);
    }
    setRuntimeError('');
    (async () => {
      try {
        if (sceneChanged || forceBasemap) {
          const syncResult = await sendCommand(
            'syncView',
            { view: activeView, forceBasemap },
            60000
          );
          const layerErrors = normalizeRuntimeErrors(
            (syncResult?.errors || []).map((item) => ({
              key: item.key,
              title: item.title,
              stage: item.stage || 'layer',
              message: item.error || item.message || String(item),
            }))
          );
          if (layerErrors.length) addRuntimeErrors(layerErrors);
        } else {
          await sendCommand('reapply', {}, 30000);
        }
        if (syncedKeyRef.current === key && revisionErrorsRef.current.length) {
          const errors = [...revisionErrorsRef.current];
          const logs = [...revisionLogsRef.current];
          const message = formatRuntimeErrors(errors);
          setRuntimeError(errors[0]?.message || message);
          reportRuntimeStatus('error', message, activeRevision, errors, logs);
        }
      } catch (err) {
        const message = err?.message || String(err);
        const stale =
          syncedKeyRef.current !== key ||
          /视图已切换|视图已选择|视图已删除|View switched|View selected|View deleted/.test(message);
        if (!stale) {
          syncedKeyRef.current = '';
          addRuntimeErrors([{ stage: 'runtime', message, stack: err?.stack || '' }]);
          const errors = [...revisionErrorsRef.current];
          const logs = [...revisionLogsRef.current];
          setRuntimeError(message);
          reportRuntimeStatus('error', message, activeRevision, errors, logs);
        }
      }
    })();
  }, [
    frameReady,
    activeViewId,
    activeRevision,
    activeView,
    runtimeGeneration,
    sendCommand,
    reportRuntimeStatus,
    addRuntimeErrors,
  ]);

  // Persist the current 2D extent / 3D camera periodically and when the page hides.
  React.useEffect(() => {
    if (!frameReady || !activeViewId) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) persistViewState(activeViewId).catch(() => {});
    }, 8000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistViewState(activeViewId).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [frameReady, activeViewId, activeSpatialReference, persistViewState]);

  React.useEffect(() => {
    const onConfigChanged = () => {
      refresh();
      if (frameReadyRef.current) {
        sendCommand('reloadPortalAuth', {}, 15000).catch(() => {});
      }
    };
    window.addEventListener('dsh-arcgis-config-changed', onConfigChanged);
    return () => window.removeEventListener('dsh-arcgis-config-changed', onConfigChanged);
  }, [refresh, sendCommand]);

  const waitForRuntimeReady = React.useCallback(async (timeoutMs = 30000) => {
    if (frameReadyRef.current) return;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (frameReadyRef.current) return;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    throw new Error(
      tr('地图运行时在 {seconds} 秒内未就绪，请确认 ArcGIS 面板已打开后重试', {
        seconds: Math.round(timeoutMs / 1000),
      })
    );
  }, []);

  // Process host-side jobs (print requests from Agent tools).
  processJobRef.current = async (job) => {
    try {
      const current = stateRef.current;
      const args = job.args || {};
      const targetViewId = args.viewId || current?.activeViewId;
      if (!targetViewId) throw new Error(tr('当前没有可用视图'));
      if (current?.activeViewId !== targetViewId) {
        await call(`/views/${encodeURIComponent(targetViewId)}/activate`, { method: 'POST' });
        refresh();
        return;
      }
      try {
        openArcgisPanel(runtime, sessionId);
      } catch {
        /* panel may already be open */
      }
      await waitForRuntimeReady(30000);
      if (job.type === 'print') {
        const res = await runPrint(targetViewId, args);
        await call(`/jobs/${encodeURIComponent(job.id)}/result`, {
          method: 'POST',
          body: JSON.stringify({ ok: true, result: res }),
        });
        setLastMessage(
          tr('出图完成：{name}{fallback}', {
            name: res.output?.name || '',
            fallback: res.fallback ? tr('（已回退截图）') : '',
          })
        );
        refresh();
        return;
      }
      throw new Error(tr('不支持的任务类型：{type}', { type: job.type }));
    } catch (err) {
      try {
        await call(`/jobs/${encodeURIComponent(job.id)}/result`, {
          method: 'POST',
          body: JSON.stringify({ ok: false, error: err?.message || String(err) }),
        });
      } catch {
        /* ignore report failure */
      }
      setLastMessage(tr('任务失败：{error}', { error: err?.message || err }));
    } finally {
      processingJobsRef.current.delete(job.id);
    }
  };

  React.useEffect(() => {
    let alive = true;
    let timer = 0;
    const tick = async () => {
      if (alive) {
        try {
          const res = await call('/jobs/pending');
          for (const job of res.jobs || []) {
            if (processingJobsRef.current.has(job.id)) continue;
            processingJobsRef.current.add(job.id);
            Promise.resolve(processJobRef.current?.(job)).catch(() => {
              processingJobsRef.current.delete(job.id);
            });
          }
        } catch {
          /* polling is best effort */
        }
      }
      if (alive) timer = setTimeout(tick, document.hidden ? 3000 : 900);
    };
    timer = setTimeout(tick, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [call]);

  const activeBasemapInfo = React.useMemo(() => {
    if (!activeView) return tr('无底图');
    if (activeView.readonly) return tr('Portal 底图（只读）');
    const def = activeView.basemap;
    if (!def || def.id === 'none') return tr('无底图');
    return tr(def.title || def.id || '底图');
  }, [activeView]);
  const activeBasemapDef = activeView?.basemap || null;
  const basemapLabels = activeBasemapDef?.labels !== false;
  const basemapLabelsTogglable = Boolean(
    activeBasemapDef &&
      activeBasemapDef.id !== 'none' &&
      (activeBasemapDef.kind === 'tianditu' ||
        String(activeBasemapDef.id || '').startsWith('tianditu-') ||
        (activeBasemapDef.kind === 'portal' && activeBasemapDef.labelsSupported === true))
  );

  const activateView = async (viewId) => {
    try {
      await persistViewState(activeViewId);
      await call(`/views/${encodeURIComponent(viewId)}/activate`, { method: 'POST' });
      lastActiveViewIdRef.current = viewId;
      refresh();
    } catch (err) {
      setError(err?.message || String(err));
    }
  };

  const deleteView = async (viewId) => {
    const views = state?.views || [];
    if (views.length <= 1) return;
    const target = views.find((item) => item.id === viewId);
    try {
      if (
        typeof window.confirm === 'function' &&
        !window.confirm(tr('删除视图「{title}」？', { title: target?.title || viewId }))
      ) {
        return;
      }
      await call(`/views/${encodeURIComponent(viewId)}`, { method: 'DELETE' });
      persistedViewStateRef.current.delete(viewId);
      setTabMenu(null);
      refresh();
    } catch (err) {
      setError(err?.message || String(err));
    }
  };

  const renameView = async (viewId, title) => {
    try {
      await call(`/views/${encodeURIComponent(viewId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      refresh();
    } catch (err) {
      setError(err?.message || String(err));
      throw err;
    }
  };

  const chooseBasemap = async (option) => {
    setBasemapOpen(false);
    if (!activeViewId) return;
    try {
      const res = await call(`/views/${encodeURIComponent(activeViewId)}/basemap`, {
        method: 'POST',
        body: JSON.stringify({ id: option.id, labels: basemapLabels }),
      });
      pendingBasemapForceRef.current = true;
      refresh();
      setLastMessage(
        res?.rebuilt
          ? tr('已切换底图：{title}，视图坐标系已调整为 EPSG:{sr}', {
              title: tr(option.title || option.id),
              sr: res.spatialReference,
            })
          : tr('已切换底图：{title}', { title: tr(option.title || option.id) })
      );
    } catch (err) {
      setError(err?.message || String(err));
    }
  };

  const setBasemapLabels = async (visible) => {
    if (!activeViewId || !activeBasemapDef || activeBasemapDef.id === 'none') return;
    try {
      await call(`/views/${encodeURIComponent(activeViewId)}/basemap`, {
        method: 'POST',
        body: JSON.stringify({ basemap: { ...activeBasemapDef, labels: Boolean(visible) } }),
      });
      pendingBasemapForceRef.current = true;
      refresh();
      setLastMessage(visible ? tr('已显示底图标注') : tr('已隐藏底图标注'));
    } catch (err) {
      setError(err?.message || String(err));
    }
  };

  const openBasemapMenu = async () => {
    if (activeView?.readonly) return;
    const next = !basemapOpen;
    setBasemapOpen(next);
    if (!next) return;
    try {
      const res = await call('/basemaps');
      if (res.basemaps?.length) setBasemaps(res.basemaps);
    } catch {
      /* keep fallback list */
    }
  };

  const openPrintDialog = () => {
    setPrintOpen(true);
  };

  React.useEffect(() => {
    const onLoginNotice = (event) => {
      const message = event?.detail?.message;
      if (message) setLastMessage(String(message));
    };
    window.addEventListener('dsh-arcgis-login-required', onLoginNotice);
    return () => window.removeEventListener('dsh-arcgis-login-required', onLoginNotice);
  }, []);

  // 点击工作台内其它空白区域或按 Esc 时收起底图菜单；点击地图 iframe 内部由 interact 消息处理。
  React.useEffect(() => {
    if (!basemapOpen) return undefined;
    const onPointerDown = (event) => {
      const wrap = workbenchRef.current?.querySelector?.('.dsh-arcgis-menu-wrap');
      if (wrap && event.target instanceof Node && wrap.contains(event.target)) return;
      setBasemapOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setBasemapOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [basemapOpen]);

  React.useEffect(() => {
    setBasemapOpen(false);
    setTabMenu(null);
  }, [activeViewId, sessionId]);

  React.useEffect(() => {
    if (!lastMessage) return undefined;
    const timer = setTimeout(() => setLastMessage(''), 5000);
    return () => clearTimeout(timer);
  }, [lastMessage]);

  const reloadRuntime = () => {
    frameReadyRef.current = false;
    setFrameReady(false);
    syncedKeyRef.current = '';
    syncedSceneRef.current = '';
    syncedBasemapRef.current = '';
    pendingBasemapForceRef.current = false;
    pendingHmrErrorRef.current = null;
    revisionErrorsRef.current = [];
    revisionLogsRef.current = [];
    setRuntimeError('');
    setLastMessage('');
    setFrameReload((value) => value + 1);
  };

  const refreshView = async (viewId) => {
    setTabMenu(null);
    try {
      if (viewId !== activeViewId) {
        await persistViewState(activeViewId);
        await call(`/views/${encodeURIComponent(viewId)}/activate`, { method: 'POST' });
        lastActiveViewIdRef.current = viewId;
        refresh();
      } else {
        await persistViewState(activeViewId);
        reloadRuntime();
      }
      setLastMessage(tr('已刷新视图'));
    } catch (err) {
      setError(err?.message || String(err));
    }
  };

  const bannerError = error || runtimeError;
  const bannerText = error
    ? tr('接口错误：{error}', { error })
    : runtimeError
      ? runtimeError
      : lastMessage;

  return h(
    'div',
    { ref: workbenchRef, className: 'dsh-arcgis-workbench' },
    h(ArcGisStyle),
    h(
      'div',
      { className: 'dsh-arcgis-viewbar' },
      h(
        'div',
        { className: 'dsh-arcgis-view-tabs', role: 'tablist', 'aria-label': tr('视图列表') },
        (state?.views || []).map((view) => {
          const active = view.id === activeViewId;
          const is3d = view.viewType === 'global-scene' || view.viewType === 'local-scene';
          const onlyOne = (state?.views?.length || 0) <= 1;
          return h(
            'div',
            {
              key: view.id,
              role: 'tab',
              tabIndex: 0,
              className: 'dsh-arcgis-view-tab',
              'data-active': String(active),
              title: tr('{title}\n右键可打印 / 重命名 / 删除', {
                title: view.title || tr('未命名视图'),
              }),
              onClick: () => {
                if (!active) activateView(view.id);
              },
              onDoubleClick: () => setRenameTarget(view),
              onContextMenu: (e) => {
                e.preventDefault();
                const rect = workbenchRef.current?.getBoundingClientRect?.();
                setTabMenu({
                  viewId: view.id,
                  x: Math.max(4, e.clientX - (rect?.left || 0)),
                  y: Math.max(4, e.clientY - (rect?.top || 0)),
                });
              },
              onKeyDown: (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!active) activateView(view.id);
                }
              },
            },
            h('span', { className: 'dsh-arcgis-view-tab-name' }, view.title || tr('未命名视图')),
            view.readonly
              ? h(
                  'span',
                  { className: 'dsh-arcgis-view-tab-kind', title: tr('只读 Portal Web Map / Web Scene') },
                  tr('只读')
                )
              : null,
            is3d
              ? h(
                  'span',
                  { className: 'dsh-arcgis-view-tab-kind' },
                  view.viewType === 'local-scene' ? tr('局部') : '3D'
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-arcgis-view-tab-close',
                disabled: onlyOne,
                title: onlyOne ? tr('至少保留一个视图') : tr('删除视图'),
                'aria-label': tr('关闭视图 {title}', { title: view.title || view.id }),
                onClick: (e) => {
                  e.stopPropagation();
                  deleteView(view.id);
                },
              },
              '×'
            )
          );
        })
      ),
      h(
        'div',
        { className: 'dsh-arcgis-viewbar-actions' },
        h(
          'div',
          { className: 'dsh-arcgis-menu-wrap' },
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-arcgis-btn dsh-arcgis-btn-ghost',
              title: activeView?.readonly
                ? tr('只读 Portal 视图不能修改底图')
                : tr('底图：{basemap}', { basemap: activeBasemapInfo }),
              onClick: openBasemapMenu,
              disabled: !activeViewId || Boolean(activeView?.readonly),
            },
            tr('底图')
          ),
          basemapOpen
            ? h(
                'div',
                { className: 'dsh-arcgis-menu', role: 'menu' },
                h(
                  'div',
                  { className: 'dsh-arcgis-menu-head' },
                  h('span', null, tr('底图')),
                  h(
                    'label',
                    { className: 'dsh-arcgis-check dsh-arcgis-menu-check' },
                    h('input', {
                      type: 'checkbox',
                      checked: basemapLabels,
                      disabled: !basemapLabelsTogglable,
                      onChange: (e) => setBasemapLabels(e.target.checked),
                    }),
                    h('span', null, tr('显示标注'))
                  )
                ),
                activeBasemapDef?.kind === 'portal'
                  ? h(
                      'div',
                      { className: 'dsh-arcgis-muted dsh-arcgis-menu-note' },
                      tr('当前使用 Portal 底图：{title}', {
                        title: tr(activeBasemapDef.title || '未命名底图'),
                      })
                    )
                  : null,
                basemaps.map((item) =>
                  h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      className: 'dsh-arcgis-menu-item',
                      'data-active': String(item.id === activeBasemapId),
                      onClick: () => chooseBasemap(item),
                    },
                    h('span', null, tr(item.title || item.id)),
                    item.id === activeBasemapId ? h('span', null, '✓') : null
                  )
                )
              )
            : null
        )
      )
    ),
    h(
      'div',
      { className: 'dsh-arcgis-body' },
      h(
        'div',
        { className: 'dsh-arcgis-map-wrap' },
        activeViewId && runtimeUrl
          ? h('iframe', {
              key: `${sessionId || ''}:${activeViewId}:${activeSpatialReference}:${frameReload}:${runtimeUrl}:${activeView?.readonly ? activeView?.portalItem?.savedAt || activeView?.portalItem?.itemModified || '' : ''}`,
              ref: iframeRef,
              className: 'dsh-arcgis-map-frame',
              title: tr('ArcGIS 地图'),
              src: `${runtimeUrl}?mode=${encodeURIComponent(
                activeView?.viewType === 'global-scene'
                  ? 'global'
                  : activeView?.viewType === 'local-scene'
                    ? 'local'
                    : 'map'
              )}${activeView?.spatialReference ? `&sr=${encodeURIComponent(activeView.spatialReference)}` : ''}${activeViewId ? `&viewId=${encodeURIComponent(activeViewId)}` : ''}${sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : ''}&parentOrigin=${encodeURIComponent(window.location.origin)}&cmdToken=${encodeURIComponent(cmdTokenRef.current)}`,
            })
          : h(
              'div',
              { className: 'dsh-arcgis-map-placeholder' },
              activeViewId
                ? state?.runtimeError
                  ? tr('Vite 运行时启动失败：{error}', { error: state.runtimeError })
                  : tr('正在启动本地 Vite 运行时…')
                : tr('正在准备视图…')
            ),
        h(
          'div',
          {
            className: 'dsh-arcgis-banner',
            'data-kind': bannerError ? 'error' : 'info',
            hidden: !bannerText,
          },
          h('span', null, bannerText),
          runtimeError
            ? h(
                'button',
                { type: 'button', className: 'dsh-arcgis-btn', onClick: reloadRuntime },
                tr('重新加载')
              )
            : null,
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-arcgis-btn',
              onClick: () => {
                setError('');
                setRuntimeError('');
                setLastMessage('');
              },
            },
            tr('关闭')
          )
        )
      )
    ),
    printOpen
      ? h(PrintDialog, {
          view: activeView,
          sessionId,
          onClose: () => setPrintOpen(false),
          onSubmit: async (args) => {
            const res = await runPrint(activeViewId, args);
            refresh();
            return res;
          },
        })
      : null,
    tabMenu
      ? [
          h('div', {
            key: 'backdrop',
            className: 'dsh-arcgis-context-backdrop',
            onClick: () => setTabMenu(null),
          }),
          h(
            'div',
            {
              key: 'menu',
              className: 'dsh-arcgis-menu dsh-arcgis-context-menu',
              role: 'menu',
              style: { left: tabMenu.x, top: tabMenu.y },
            },
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-arcgis-menu-item',
                onClick: () => {
                  const targetId = tabMenu.viewId;
                  refreshView(targetId);
                },
              },
              tr('刷新视图')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-arcgis-menu-item',
                onClick: async () => {
                  const targetId = tabMenu.viewId;
                  setTabMenu(null);
                  if (targetId !== activeViewId) await activateView(targetId);
                  openPrintDialog();
                },
              },
              tr('打印出图')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-arcgis-menu-item',
                onClick: () => {
                  const target = (state?.views || []).find((item) => item.id === tabMenu.viewId);
                  setTabMenu(null);
                  if (target) setRenameTarget(target);
                },
              },
              tr('重命名视图')
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-arcgis-menu-item dsh-arcgis-menu-item-danger',
                disabled: (state?.views?.length || 0) <= 1,
                onClick: () => {
                  const targetId = tabMenu.viewId;
                  setTabMenu(null);
                  deleteView(targetId);
                },
              },
              tr('删除视图')
            )
          ),
        ]
      : null,
    renameTarget
      ? h(RenameDialog, {
          view: renameTarget,
          onClose: () => setRenameTarget(null),
          onSubmit: (title) => renameView(renameTarget.id, title),
        })
      : null
  );
}

function makeLauncher(runtime, t) {
  return function DshArcgisLauncher(props) {
    const sessionId = props?.sessionId;
    React.useEffect(() => {
      let alive = true;
      let timer = 0;
      // Start Vite + pre-transform the runtime in the background as soon as the
      // session header mounts, so the first ArcGIS panel open is much faster.
      api('/prewarm', { method: 'POST' }, sessionId).catch(() => {});
      const tick = async () => {
        if (alive) {
          try {
            const pending = await api('/pending', {}, sessionId).catch(() => null);
            const focusRes = pending?.focus || null;
            const jobsRes = pending?.jobs?.length ? pending : null;
            if (focusRes?.pending) {
              openArcgisPanel(runtime, sessionId);
              try {
                window.dispatchEvent(
                  new CustomEvent('dsh-arcgis-focus', { detail: focusRes })
                );
              } catch {
                /* best effort */
              }
              if (focusRes.action === 'settings') {
                requestOpenArcgisSettings();
                try {
                  window.dispatchEvent(
                    new CustomEvent('dsh-arcgis-login-required', { detail: focusRes })
                  );
                } catch {
                  /* best effort */
                }
              }
            }
            if ((jobsRes?.jobs || []).length) {
              openArcgisPanel(runtime, sessionId);
            }
          } catch {
            /* best effort */
          }
        }
        if (alive) timer = setTimeout(tick, document.hidden ? 3000 : 600);
      };
      timer = setTimeout(tick, 300);
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [sessionId]);
    return h(
      React.Fragment,
      null,
      h(ArcGisStyle),
      h(
        'button',
        {
          type: 'button',
          className: 'dsh-arcgis-launcher',
          title: t('enter'),
          'aria-label': t('enter'),
          onClick: () => openArcgisPanel(runtime, sessionId),
        },
        h(MapIcon, { size: 13 }),
        h('span', null, t('launcher'))
      )
    );
  };
}

function makeTab(runtime) {
  return function DshArcgisTabEntry(props) {
    const sessionId = props?.sessionId || '';
    return h(
      'div',
      { className: 'dsh-arcgis-tab-root' },
      h(
        OverlayBoundary,
        { key: sessionId || 'default' },
        h(Workbench, { key: sessionId || 'default', runtime, sessionId })
      )
    );
  };
}

function makeSettingsPage() {
  return function DshArcgisSettingsEntry() {
    return h(ArcGisSettingsPage, null);
  };
}

export function createPlugin(ReactRuntime) {
  React = ReactRuntime;
  h = React.createElement;

  OverlayBoundary = class OverlayBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { failed: false, attempt: 0 };
      this.retry = this.retry.bind(this);
    }

    static getDerivedStateFromError() {
      return { failed: true };
    }

    componentDidCatch(error) {
      console.error('[dsh-arcgis-services-viewer] workbench render failed', error);
    }

    retry() {
      this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }));
    }

    render() {
      if (!this.state.failed) {
        return h(
          'div',
          { className: 'dsh-arcgis-overlay-body', 'data-attempt': this.state.attempt },
          this.props.children
        );
      }
      return h(
        'div',
        { className: 'dsh-arcgis-fallback', role: 'alert' },
        h(
          'div',
          { className: 'dsh-arcgis-fallback-card' },
          h('div', { className: 'dsh-arcgis-brand-title' }, tr('ArcGIS 视图界面异常')),
          h(
            'div',
            { className: 'dsh-arcgis-empty' },
            tr('地图服务仍在运行，可以重新渲染这个面板。')
          ),
          h(
            'div',
            { className: 'dsh-arcgis-fallback-actions' },
            h(
              'button',
              { type: 'button', className: 'dsh-arcgis-btn', onClick: this.retry },
              tr('重新渲染')
            ),
            this.props.onExit
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-arcgis-btn dsh-arcgis-btn-primary',
                    onClick: this.props.onExit,
                  },
                  tr('退出工作台')
                )
              : null
          )
        )
      );
    }
  };

  function apply(ctx) {
    const t =
      typeof ctx.locale?.bind === 'function'
        ? ctx.locale.bind(NS)
        : (key) => zh[key] || key;
    translateText = (text) => {
      try {
        const value = t(text);
        return typeof value === 'string' && value ? value : text;
      } catch {
        return text;
      }
    };
    if (ctx.locale?.register) {
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'dsh-arcgis-services-viewer: dictionaries'
      );
    }
    tabTitleText = t('tab');
    ensureArcgisTabType(ctx);
    ctx.slots.inject('sidebar.right.pane.tab', () =>
      ctx.slots.register(
        {
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          ...(ctx.locale ? { locale: NS } : {}),
        },
        makeTab(ctx)
      )
    );
    ctx.slots.inject('conversation.session.header.utilities', () =>
      ctx.slots.register(
        {
          name: 'conversation.session.header.utilities',
          id: 'dsh-arcgis-services-viewer-launcher',
          order: 45,
          ...(ctx.locale ? { locale: NS } : {}),
        },
        makeLauncher(ctx, t)
      )
    );
    ctx.slots.inject('settings.section', () =>
      ctx.slots.register(
        {
          name: 'settings.section',
          id: 'dsh-arcgis-services-viewer',
          order: 80,
          label: () => t('settingsTitle'),
          ...(ctx.locale ? { locale: NS } : {}),
        },
        makeSettingsPage()
      )
    );
  }

  return {
    inject: ['slots', 'locale', 'sidebarRight'],
    apply,
  };
}
