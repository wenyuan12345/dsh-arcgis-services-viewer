import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { API_PREFIX, PLUGIN_NAME, TOOL_NAMES } from './shared.js';
import { LAYER_KIND_CLASS_NAMES } from './runtime-template/runtime/layer-kinds.js';
import { WorkspaceScopes } from './server/workspace-scopes.js';
import {
  PluginConfig,
  TIANDITU_BASEMAPS,
  TIANDITU_ORDER,
  basemapDefinition,
  normalizePortalUrl,
  resolvedTiandituToken,
} from './server/config.js';
import {
  resolveBasemapSpatialReference,
  resolveNewViewBasemap,
} from './server/basemap-spatial-reference.js';
import arcgis from './server/arcgis.cjs';
import portal from './server/portal.cjs';
import serviceUrl from './server/service-url.cjs';
import { describeSpecial, isCsvItem, isGeoJsonItem, specialPortalKind } from './server/special.js';
import { JobQueue } from './server/jobs.js';
import { FocusNotifier } from './server/focus.js';
import { createApiHandler } from './server/api.js';
import { queryLayerAttributes } from './server/layer-query.js';
import { findArcgisClass } from './server/arcgis-classes.js';
import { ViteRuntimeManager, reloadTargetForWrite } from './server/vite-runtime.js';
import {
  activePortalProfile,
  getPortalItem,
  isPortalLoginRequiredError,
  PortalLoginRequiredError,
  portalAuthForRuntime,
  portalItemData,
  portalLoginInfo,
  searchPortal,
} from './server/portal-service.js';

export const name = PLUGIN_NAME;
export const inject = ['tools'];

const ARCGIS_VIEWER_PROMPT = `## ArcGIS 地图可视化工作台（dsh-arcgis-services-viewer）

你是 DeepSeek Harness 的 ArcGIS 地图助手，重点是加载 ArcGIS 服务并把服务本身可视化到地图上。每个会话有独立右侧工作台与多视图；地图表达写入当前视图的 src/paint.js（导出 paint(ctx)），通过 Vite HMR 应用。

### 任务意图识别（先判断用户要做什么）
- 只加载数据（用户说“加载/添加/接入/打开某服务、图层、URL、Portal 条目”等，未要求配色、样式、标注或可视化）：只调用搜索/描述/加载工具加载并汇报已加载图层，然后停下。不要自动写 paint.js、不要调用 \`arcgis_write_paint\` / \`arcgis_write_view_file\` 配图，不要主动换底图、设置标注或“顺手美化”。
- 需要样式/可视化（可视化、配色、分色、美化、按审美做一版、加标注、改样式、过滤、透明度等）才进入 Draft-first 首版/调整流程。默认只做地图图层本身的表达，不添加标题卡、图例卡、装饰背景或自定义 DOM/CSS，除非用户明确要求。
- 同时要求加载并可视化时，在加载调用中传 \`include_values: true\`，拿到字段元数据、样例、唯一值和数值统计后直接写样式；不确定时按最小动作只加载，并询问是否继续配色。

### 工具与工作空间
- 先调用 \`arcgis_get_view_info\`（或 \`arcgis_list_layers\`）读取当前视图、图层、字段、paint.js、运行时状态与实时场景快照；不要用 shell/glob/read 在会话目录找插件文件，也不要翻 runtime 源码或 node_modules。
- 工具：\`arcgis_get_view_info\` / \`arcgis_list_layers\`；\`arcgis_search_portal\` / \`arcgis_describe_service\` / \`arcgis_add_service_to_map\`（别名 \`arcgis_add_layer\`）/ \`arcgis_remove_layer\`；\`arcgis_query_layer\`（要素数、样例、唯一值，Host 自动带 Portal token）；\`arcgis_list_basemaps\` / \`arcgis_set_basemap\`；\`arcgis_list_views\` / \`arcgis_create_view\` / \`arcgis_switch_view\`；\`arcgis_open_portal_item\`；\`arcgis_write_paint\` / \`arcgis_write_view_file\` / \`arcgis_list_view_files\`；\`arcgis_find_class\`；\`arcgis_print_view\`。
- 视图交互工具会自动打开对应会话面板。只能写入视图 src/ 和 assets/，runtime/ 只读。

### 多视图
- 用 \`arcgis_list_views\` 查当前会话视图与当前 id；同一会话可有多个视图，同一时刻只有一个活动视图，地图工具默认作用于活动视图。
- 只有用户明确要对比、备选、不同区域或 2D/3D 对照时才用 \`arcgis_create_view\`；普通加图层、改样式、换底图继续当前视图，不要为每个图层新建视图。新视图空白，不复制图层和 paint.js。
- 不主动删除视图；切换视图后在回复说明当前视图名称。

### 数据加载
1. 直接给 ArcGIS REST/WMTS/WFS/GeoJSON/CSV URL 时跳过 \`arcgis_search_portal\`，直接 describe/add 并用 URL；REST URL 可为服务根或 .../MapServer/0。其他情况先搜索 Portal，不要编造服务名；非当前 Portal 联邦服务可能无法使用 Portal token，失败时说明原因。
2. URL（含目标子图层）或 Portal 条目足够明确时可跳过单独 describe，直接 \`arcgis_add_service_to_map\`（内部读取元数据并校验字段，返回服务概览和每层字段名/别名/类型/枚举域、显示字段、几何、空间参考、范围、比例尺、默认渲染器摘要、子图层字段）。用户同时要求样式/可视化时传 \`include_values: true\`（可配 \`value_fields\`），一次拿回要素数、样例、唯一值和数值统计，直接写 paint.js，不再单独 query/describe/get_view_info 查同一批信息；仅加载时不要传，避免额外请求耗时。
3. mode：MapServer 整幅→dynamic、子图层→feature；缓存 MapServer/Tile→tile；FeatureServer→feature；带子类型→subtype；Image Service→imagery、切片影像→imagery-tile；3D Tiles→3dtiles；SceneServer→scene/point-cloud/building-scene/integrated-mesh；Voxel→voxel；定向影像→oriented-imagery；WMTS/WMS/WFS/GeoJSON/CSV/Vector Tile/OGC Feature 用对应 mode。
   同一 MapServer/FeatureServer 多个子图层直接传 \`layer_ids: "0,1,2"\` 或 \`"all"\` 一次加载，不要逐个反复调用。SceneServer/3D Tiles/需局部坐标系的 Voxel 会自动创建并切换三维场景，不要在 paint.js 手动加图层。
4. 只有要求样式时才写 paint.js（FeatureLayer 用 \`ctx.layer(...)\`；MapImageLayer 子图层用 \`ctx.findSublayer(...)\`）；只要求加载时，加载完成后汇报并停下。加载结果已包含编写样式所需的字段和元数据，不必重复调用 get_view_info。
5. Portal 未登录时工具返回 needsLogin 并自动打开设置；提示用户到「设置 → ArcGIS 服务查看器」登录后重试，不要连续重试。Portal 不可达/过期只说明原因。
6. 底图用 \`arcgis_list_basemaps\` / \`arcgis_set_basemap\`：优先天地图 tianditu-*，明确指定 Portal 底图时才选 Portal；不要标注传 labels: false，不传保持当前设置；none 移除底图。不要通过 paint.js 改 ctx.map.basemap。
7. 底图坐标系不一致时 set_basemap 会自动处理并重建运行时；全球场景仅 3857。不要主动写死坐标系，坐标逻辑用 \`ctx.view.spatialReference\` / \`ctx.view.extent\`；修改坐标系会重建视图并清相机，调用前说明影响。
8. 当前不做空间分析、实时流、地理编码、任意 Python、保存 Portal 或排版打印。用户明确要求打印/出图/导出/下载/预览时用 \`arcgis_print_view\`（PNG/JPG/图片型 PDF，自动下载一次），不改地图、paint.js 或当前视野。
9. 3D 用 \`ctx.mode\`（map/global/local）判断；相机用 \`ctx.camera()\`，不要把 2D extent 当相机；默认地面是平的，需要地形时在 paint.js 调用 \`ctx.setGround({ url })\`，不要改 runtime。
10. 打开 Portal Web Map / Web Scene 用 \`arcgis_open_portal_item\`（标题、item id 或 URL）；以只读视图打开，自带底图/图层/视角，不能修改图层、底图、坐标系或 paint.js。要编辑时说明限制并用 \`arcgis_create_view\` 新建空白可编辑视图后重新加载数据（不提供复制为可编辑视图）。

### 工作循环与验证（Draft-first 两阶段）
1. 用户提出需求先 \`arcgis_get_view_info\` 看现有 paint.js 和场景快照；只有工具报错明确指向 runtime 时才检查 runtime。改样式前确认字段：刚加载且结果已含元数据时直接使用，不必再 describe/get_view_info；仅已有图层且字段不明时才补查。
2. 改地图表达（颜色、符号、标注、显隐、透明度、分级、过滤）时直接改 src/paint.js 并 \`arcgis_write_paint\`。默认不改页面布局，不添加标题卡、图例卡、背景装饰、装饰字体或与服务可视化无关的 DOM/CSS。
3. \`arcgis_write_paint\` / \`arcgis_write_view_file\` 返回运行时状态、日志和场景快照（各图层 renderer、标注组数、labelsVisible、过滤表达式、显隐、可见比例尺）。逐个核对 renderer、标注组数、过滤表达式；仍是“renderer=服务默认”说明没有作用到该图层，先修代码再回复。出现“超出可见比例尺”说明当前缩放不绘制，要说明原因或调整缩放，不能声称已显示。运行时错误按信息修正，不要连续重写同一份代码。
4. paint.js 一次写完完整地图表达（配色、符号、标注、过滤、透明度等）；除非用户明确逐项调整，不分步追加或多次重写。默认不写 DOM 叠层、标题、图例或装饰背景；仅当用户明确要求标题、图例、版面或悬浮说明时，才添加最小必要 DOM 并返回 cleanup。不要为此编写大段装饰 CSS 或做与地图数据无关的延伸设计。不要用 throw 读取运行时状态或用 dynamicLayer/query 自己算统计；字段/唯一值用 describe 或 \`arcgis_query_layer\`。
5. 首版阶段禁止为了自检调用 \`arcgis_print_view\` 或 \`read_image\`；结构化快照、日志和错误已经足够验证。Draft-first 两阶段：
   - 首版阶段（可视化、配色、美化、“按你的审美做一版”）：一次 \`arcgis_write_paint\` 写完完整设计（只针对地图图层表达），只做结构化核对；无客观错误后立即交用户并回复“首版已生成，请在右侧查看，需要调整直接告诉我”。严禁先写不完整版本再追加，也严禁截图自检后二次改写；仅代码错误、样式未应用、字段错误、图层不可见或比例尺越界等客观错误可修正，\`arcgis_write_paint\` 总计不超过 2 次。
   - 调整阶段（用户明确反馈要调整）：先 \`arcgis_get_view_info\`；涉及观感、布局、标注密度、配色协调时最多调用 1 次 \`arcgis_print_view\` + \`read_image\` 诊断，再改写 1 次 \`arcgis_write_paint\`，核对后交回。本轮不要继续截图或连续改写。
   - 用户明确要求出图/导出/下载/预览/检查效果时，可按要求调用 \`arcgis_print_view\`（交付前可做一次最终视觉检查）。
6. 禁止用 \`cua_run_code\` / computer-use 截浏览器窗口验证；禁止 shell/PowerShell/Python 裁图、画网格、逐像素定位、算屏幕坐标/标注角度。标注位置用 \`labelingInfo\` 或固定偏移，不做像素级校准或截图审美反复打磨。
7. \`arcgis_print_view\` 只截地图画布，不包含 \`paint.js\` 添加的 DOM 叠加层；默认不要添加叠层，只有用户明确要求时才做最小化的标题/图例/说明，并一次性布局，不要截图分析。
8. 修改 \`paint.js\` 只能用 \`arcgis_write_paint\`；不要用 edit/write/shell 直接改（会被沙箱拒绝）。不要用 esriRequest/web_fetch 查询属性。

### 渲染规则
- MapImageLayer 适合整幅服务/大数据；FeatureLayer 适合客户端交互和按字段渲染。MapImageLayer 子图层可改 renderer/labelingInfo/definitionExpression/opacity/visible，但需服务支持 DynamicLayers；否则只改透明度/显隐/比例尺。
- 服务端子图层仅支持 simple / unique-value / class-breaks；visualVariables 会被忽略，不要用。标注必须用 Arcade 表达式（$feature.FIELD），旧式 [FIELD] 不出字。
- uniqueValueInfo / classBreakInfo 都要有 label；图例依赖它。栅格动态子图层不能设 renderer/labelingInfo，只能改透明度/显隐/比例尺。
- TileLayer/WMTSLayer/ImageryTileLayer 只控制 visible/opacity/minScale/maxScale，不要套客户端 renderer。GeoJSON/CSV/WFS/OrientedImagery/FeatureLayer 支持客户端 renderer/labelingInfo/definitionExpression。
- SubtypeGroupLayer 用 \`ctx.findSublayer('子类型名或 subtypeCode')\`；VoxelLayer 仅局部场景且需坐标一致，目前只控制显隐；IntegratedMesh3DTilesLayer/VoxelLayer 仅用于 3D。SceneLayer 是服务端三维图层，主要控制 visible/opacity，不要硬套 2D renderer。
- 字段必须来自 \`ctx.fieldsOf(layer)\` 或 \`arcgis_describe_service\` / \`arcgis_get_view_info\`。字段拼错 SDK 静默不渲染，\`ctx.style\` 会校验并列出可用字段。
- 颜色写 [r,g,b,a]（a 0~1）或 #hex；面用 simple-fill，线用 simple-line，点用 simple-marker。字号不小于 11，面填充透明度 0.25~0.5 并保留描边，相邻类别用高对比颜色。
- 3D 符号（类路径用 \`arcgis_find_class\` 查）：点 PointSymbol3D + IconSymbol3DLayer；面 PolygonSymbol3D + ExtrudeSymbol3DLayer；线 LineSymbol3D + LineSymbol3DLayer；Mesh MeshSymbol3D + FillSymbol3DLayer。

### paint(ctx) 能力与样式 helper
- \`ctx.view\` / \`ctx.map\` / \`ctx.layers\`；\`ctx.mode\`；\`ctx.camera()\`；\`ctx.setGround({url})\`；\`ctx.layer(...)\`；\`ctx.findSublayer(...)\`；\`ctx.fieldsOf(layer)\`；\`ctx.featureLayers()\`；\`ctx.describe(layer)\`；\`ctx.style(layer, patch)\`；\`ctx.scene()\`；\`ctx.reapply()\`；\`ctx.log(...)\`；\`ctx.workspaceUrl('assets/...')\`。
- **helper 是可选的便捷函数，不是固定模板**：只在重复机械构造或确实符合你的设计时使用；鼓励根据主题自由手写 \`ctx.style\` JSON、ArcGIS 类和辅助模块。可用 helper：
  - \`ctx.styleCategorical(layer, { field, values:[...] | categories:[{value,label,color}], colors?, palette?, opacity?, outlineColor?, defaultLabel?, label: true | { size?, color?, haloColor?, placement? } })\`：唯一值分色，自动生成图例 label；\`label: true\` 同时生成标注。
  - \`ctx.styleChoropleth(layer, { field, breaks:[{min,max,color?,label?}], colors?, opacity?, label?: true|{...} })\`：数值分级（class-breaks）。
  - \`ctx.labelBy(layer, { field, expression?, format?:{prefix,suffix}, placement?, size?, color?, haloColor?, haloSize?, fontFamily?, fontWeight? })\`：按点/线/面自动选 above-center / center-along / always-horizontal。
- 默认不输出标题卡、图例卡、装饰背景或自定义 DOM/CSS。只有用户明确要求标题/图例/悬浮层时，才直接操作 \`ctx.view.container\`（并返回 cleanup）或使用运行时保留的可选 addTitleCard/addLegend/addOverlay；这些不是默认可视化内容。
- 自由表达直接用 \`ctx.style\` 传普通 JSON 对象（无需 import、无预构建开销）或 ArcGIS 类实例，支持 renderer / labelingInfo / definitionExpression / opacity / visible / minScale / maxScale。
- plain JSON 摘要：单色 \`{renderer:{type:'simple',symbol:{type:'simple-fill',color:[...],outline:{...}}}}\`；分类 \`{type:'unique-value',field,uniqueValueInfos:[{value,label,symbol}],defaultSymbol}\`；分级 \`{type:'class-breaks',field,classBreakInfos:[{minValue,maxValue,label,symbol}]}\`；标注 \`labelingInfo:[{labelExpressionInfo:{expression:'$feature.FIELD'},labelPlacement,symbol:{type:'text',color,haloColor,haloSize,font:{size}}}]\`（ctx.style 自动打开 labelsVisible）；过滤 \`definitionExpression\`；隐藏 \`visible:false\`。
- 标注直接用 labelingInfo/labelBy，不要用 geometryEngine 手工计算 label point。
- 需要 import ArcGIS 类时用 \`arcgis_find_class('SimpleRenderer')\` 查模块路径，不要搜索 node_modules/d.ts。不要用已移除的 \`ctx.api\`。首次 import 新类可能触发 Vite 预构建重载，若 write_paint 尚未应用可重试一次。

### 硬性规则
- 只能写 src/ 与 assets/，runtime/ 不可改。
- 默认只可视化 ArcGIS 服务和地图图层本身：样式、标注、过滤、透明度、底图与视野；不要主动添加标题卡、图例卡、装饰背景、字体主题、大段 CSS 或无关 DOM。
- paint.js 必须导出 \`paint(ctx)\`，可返回 cleanup 函数；paint 会反复调用，必须幂等，不要在 paint 内 add_service_to_map 或反复往地图 add 图层。
- 只读 Portal 视图（Web Map / Web Scene）不能写 paint.js、文件、图层、底图或坐标系，也不能用 \`arcgis_write_paint\` / \`arcgis_add_service_to_map\` / \`arcgis_set_basemap\` 修改它；可查看场景快照、切换视图和打印。要编辑时引导用户新建视图。
- 底图通过 \`arcgis_list_basemaps\` / \`arcgis_set_basemap\` 选择；不要修改 \`view.spatialReference\` 或写死范围。
- 不要编造服务名；回答用中文、简洁，说明改了什么，不贴大段代码。`;

// GeoView defaults to tolerating self-signed internal ArcGIS/Portal certificates.
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === undefined) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));

function readRuntimeMeta() {
  try {
    const require = createRequire(import.meta.url);
    const readVersion = (name, fallback) => {
      try {
        return JSON.parse(fs.readFileSync(require.resolve(`${name}/package.json`), 'utf8'))
          .version;
      } catch {
        try {
          return JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'node_modules', ...name.split('/'), 'package.json'), 'utf8')).version;
        } catch {
          return fallback || '';
        }
      }
    };
    const arcgisVersion = readVersion('@arcgis/core');
    if (!arcgisVersion) return null;
    return {
      sdk: '@arcgis/core',
      version: arcgisVersion,
      runtime: 'vite',
      vite: readVersion('vite'),
      offline: true,
    };
  } catch {
    return null;
  }
}

const ALLOWED_MODES = new Set([
  'auto',
  'feature',
  'dynamic',
  'tile',
  'imagery',
  'imagery-tile',
  'wmts',
  'geojson',
  'csv',
  'wfs',
  'subtype',
  'voxel',
  '3dtiles',
  'oriented-imagery',
  'wms',
  'vector-tile',
  'ogc-feature',
]);

function hostWorkspaceDir() {
  return (
    String(
      process.env.DSH_ARCGIS_VIEWER_WORKSPACE ||
        process.env.ARCGIS_VIEWER_WORKSPACE ||
        process.cwd()
    ).trim() || process.cwd()
  );
}

function toolResultText(values) {
  return [{ type: 'text', text: values.join('\n') }];
}

function parseRawLayerId(value) {
  if (value === undefined || value === null || value === '') return undefined;
  return String(value);
}

function parseNumericLayerId(value) {
  const raw = parseRawLayerId(value);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : NaN;
}

function summarizeService(info) {
  const lines = [
    `${info.name || 'ArcGIS 服务'} · ${info.endpoint}`,
    `图层数：${info.layerCount ?? info.layers?.length ?? 0} · 坐标系：${info.spatialReference ?? '未知'}`,
  ];
  for (const layer of (info.layers || []).slice(0, 10)) {
    const bits = [
      `[${layer.id ?? ''}] ${layer.name || '未命名图层'}`,
      layer.layerType || layer.type || '',
      layer.geometryType || '',
      layer.fieldCount ? `${layer.fieldCount} 个字段` : '',
      layer.subtypeCount ? `${layer.subtypeCount} 种子类型` : '',
      layer.variables?.length ? `${layer.variables.length} 个变量` : '',
    ].filter(Boolean);
    const minScale = Number(layer.effectiveMinScale ?? layer.minScale) || 0;
    const maxScale = Number(layer.effectiveMaxScale ?? layer.maxScale) || 0;
    if (minScale > 0) bits.push(`超出 1:${minScale} 不显示`);
    if (maxScale > 0) bits.push(`小于 1:${maxScale} 不显示`);
    lines.push(`- ${bits.join(' · ')}`);
    if (layer.fields?.length) lines.push(`  字段：${layer.fields.join(', ')}`);
    if (layer.displayField) lines.push(`  显示字段：${layer.displayField}`);
    const details = formatFieldDetails(layer.fieldTypes, layer.fields, 20);
    if (details) lines.push(`  字段明细：${details}`);
    const renderer = formatRendererSummary(layer.defaultRenderer);
    if (renderer) lines.push(`  默认渲染摘要：${renderer}`);
  }
  return lines.join('\n');
}

function shortFieldType(type) {
  const short = String(type || '')
    .replace(/^esriFieldType/i, '')
    .toLowerCase();
  if (short === 'string') return 'string';
  if (short === 'oid') return 'oid';
  if (/double|single|integer|smallinteger|bigint|long|float|decimal/.test(short)) {
    return 'number';
  }
  if (short === 'date') return 'date';
  if (short === 'geometry') return 'geometry';
  return short;
}

function formatFieldDetails(fieldTypes, fields, limit = 20) {
  const list =
    Array.isArray(fieldTypes) && fieldTypes.length
      ? fieldTypes
      : (Array.isArray(fields) ? fields : []).map((name) => ({ name: String(name) }));
  if (!list.length) return '';
  const parts = list.slice(0, limit).map((field) => {
    const name = String(field.name || '');
    if (!name) return '';
    const bits = [];
    if (field.alias && String(field.alias) !== name) bits.push(String(field.alias));
    const type = shortFieldType(field.type);
    if (type) bits.push(type);
    if (field.domain?.type === 'codedValue' && Array.isArray(field.domain.codedValues)) {
      bits.push(`枚举${field.domain.codedValues.length}项`);
    } else if (field.domain?.type === 'range') {
      bits.push('范围域');
    }
    return bits.length ? `${name}(${bits.join(',')})` : name;
  });
  return `${parts.filter(Boolean).join('、')}${
    list.length > limit ? ` … 共 ${list.length} 个字段` : ''
  }`;
}

function formatRendererSummary(renderer) {
  if (!renderer || typeof renderer !== 'object') return '';
  const bits = [];
  if (renderer.type) bits.push(String(renderer.type));
  if (renderer.field) bits.push(`field=${renderer.field}`);
  if (renderer.classificationMethod) bits.push(String(renderer.classificationMethod));
  if (Number(renderer.classCount) > 0) bits.push(`${Number(renderer.classCount)} 类`);
  return bits.join(' · ');
}

function serviceSummary(info, resolved = {}) {
  const overviewSource =
    Array.isArray(info.serviceLayers) && info.serviceLayers.length
      ? info.serviceLayers
      : Array.isArray(info.layers)
        ? info.layers
        : [];
  const layers = overviewSource
    .slice(0, 20)
    .map((layer) => ({
      id: layer.id ?? null,
      name: layer.name || layer.alias || '',
      ...(layer.alias ? { alias: String(layer.alias) } : {}),
      ...(layer.type ? { type: String(layer.type) } : {}),
      ...(layer.layerType ? { layerType: String(layer.layerType) } : {}),
      ...(layer.geometryType ? { geometryType: String(layer.geometryType) } : {}),
      ...(Number.isFinite(Number(layer.fieldCount)) ? { fieldCount: Number(layer.fieldCount) } : {}),
      ...(typeof layer.canBeFeatureLayer === 'boolean'
        ? { canBeFeatureLayer: layer.canBeFeatureLayer }
        : {}),
    }));
  return {
    name: String(info.name || ''),
    endpoint: String(info.endpoint || ''),
    serviceUrl: String(info.serviceUrl || ''),
    ...(info.description ? { description: String(info.description).slice(0, 300) } : {}),
    ...(info.spatialReference !== null && info.spatialReference !== undefined
      ? { spatialReference: info.spatialReference }
      : {}),
    ...(info.fullExtent ? { fullExtent: info.fullExtent } : {}),
    ...(info.initialExtent ? { initialExtent: info.initialExtent } : {}),
    capabilities: String(info.capabilities || ''),
    supportsDynamicLayers: Boolean(info.supportsDynamicLayers),
    supportsQuery: Boolean(info.supportsQuery),
    ...(Number.isFinite(Number(info.maxRecordCount))
      ? { maxRecordCount: Number(info.maxRecordCount) }
      : {}),
    hasFeatureServer: Boolean(info.hasFeatureServer),
    layerCount: Number(info.layerCount) || overviewSource.length,
    layers,
    ...(info.detailsOmitted ? { detailsOmitted: true } : {}),
    ...(resolved.profile?.id ? { portalId: String(resolved.profile.id) } : {}),
    ...(resolved.item?.id ? { itemId: String(resolved.item.id) } : {}),
  };
}

function sublayerFieldsMeta(layers) {
  return (Array.isArray(layers) ? layers : [])
    .slice(0, 60)
    .map((layer) => ({
      id: layer.id ?? null,
      sublayerId: layer.id ?? null,
      title: layer.name || layer.alias || String(layer.id ?? ''),
      fields: Array.isArray(layer.fields) ? layer.fields.slice(0, 200) : [],
      fieldTypes: Array.isArray(layer.fieldTypes) ? layer.fieldTypes.slice(0, 200) : [],
      ...(layer.geometryType ? { geometryType: String(layer.geometryType) } : {}),
      ...(layer.objectIdField ? { objectIdField: String(layer.objectIdField) } : {}),
      ...(Number(layer.minScale) > 0 ? { minScale: Number(layer.minScale) } : {}),
      ...(Number(layer.maxScale) > 0 ? { maxScale: Number(layer.maxScale) } : {}),
    }))
    .filter((layer) => layer.fields.length || layer.fieldTypes.length || layer.title);
}

function formatValueSummary(title, stat) {
  if (!stat) return '';
  if (stat.skipped) return `- 「${title}」属性统计未执行：${stat.reason}`;
  if (stat.error) return `- 「${title}」属性统计失败：${stat.error}`;
  const bits = [`要素数 ${stat.count ?? '未知'}`];
  const unique = Object.entries(stat.uniqueValues || {}).map(
    ([field, values]) =>
      `${field}=${values.slice(0, 8).join('、')}${values.length > 8 ? '…' : ''}`
  );
  if (unique.length) bits.push(`唯一值：${unique.join('；')}`);
  const numeric = Object.entries(stat.numericStats || {}).map(([field, value]) => {
    const avg = value.avg !== undefined ? `，均值 ${value.avg}` : '';
    return `${field}=${value.min ?? '?'}~${value.max ?? '?'}${avg}${
      value.source === 'sample' ? '（样例）' : ''
    }`;
  });
  if (numeric.length) bits.push(`数值：${numeric.join('；')}`);
  const samples = (stat.sample || [])
    .slice(0, 2)
    .map((feature) => JSON.stringify(feature?.attributes || {}))
    .filter(Boolean);
  if (samples.length) {
    bits.push(
      `样例：${samples
        .map((sample) => (sample.length > 180 ? `${sample.slice(0, 180)}…` : sample))
        .join('、')}`
    );
  }
  return `- 「${title}」${bits.join('；')}`;
}

function scaleLimitText(minScale, maxScale, scale) {
  const current = Number(scale) || 0;
  const min = Number(minScale) || 0;
  const max = Number(maxScale) || 0;
  if (!(current > 0)) return '';
  if (min > 0 && current > min) {
    return `超出可见比例尺：当前 1:${Math.round(current)}，需放大到 1:${Math.round(min)} 以内`;
  }
  if (max > 0 && current < max) {
    return `超出可见比例尺：当前 1:${Math.round(current)}，需缩小到 1:${Math.round(max)} 以外`;
  }
  return '';
}

function sceneScaleNotices(scene) {
  if (!scene || typeof scene !== 'object') return [];
  const scale = Number(scene.view?.scale) || 0;
  if (!(scale > 0)) return [];
  const notices = [];
  for (const layer of Array.isArray(scene.layers) ? scene.layers : []) {
    const text = scaleLimitText(layer.minScale, layer.maxScale, scale);
    if (text) notices.push(`${layer.title || layer.id || '图层'}：${text}`);
  }
  return notices;
}

function layerFieldMeta(layerMeta) {
  if (!layerMeta || typeof layerMeta !== 'object') return {};
  return {
    ...(Array.isArray(layerMeta.fields) && layerMeta.fields.length
      ? { fields: layerMeta.fields.map((name) => String(name)) }
      : {}),
    ...(Array.isArray(layerMeta.fieldTypes) && layerMeta.fieldTypes.length
      ? { fieldTypes: layerMeta.fieldTypes.slice(0, 200) }
      : {}),
    ...(layerMeta.geometryType ? { geometryType: String(layerMeta.geometryType) } : {}),
    ...(layerMeta.objectIdField ? { objectIdField: String(layerMeta.objectIdField) } : {}),
    ...(layerMeta.displayField ? { displayField: String(layerMeta.displayField) } : {}),
    ...(layerMeta.rendererType ? { rendererType: String(layerMeta.rendererType) } : {}),
    ...(layerMeta.defaultRenderer && typeof layerMeta.defaultRenderer === 'object'
      ? { defaultRenderer: layerMeta.defaultRenderer }
      : {}),
    ...(typeof layerMeta.hasLabels === 'boolean' ? { hasLabels: layerMeta.hasLabels } : {}),
    ...(layerMeta.definitionExpression
      ? { definitionExpression: String(layerMeta.definitionExpression) }
      : {}),
    ...(layerMeta.subtypeField ? { subtypeField: String(layerMeta.subtypeField) } : {}),
    ...(Array.isArray(layerMeta.subtypes) && layerMeta.subtypes.length
      ? { subtypes: layerMeta.subtypes.slice(0, 40) }
      : {}),
    ...(typeof layerMeta.supportsAdvancedQueries === 'boolean'
      ? { supportsAdvancedQueries: layerMeta.supportsAdvancedQueries }
      : {}),
    ...(typeof layerMeta.supportsStatistics === 'boolean'
      ? { supportsStatistics: layerMeta.supportsStatistics }
      : {}),
    ...(typeof layerMeta.hasAttachments === 'boolean'
      ? { hasAttachments: layerMeta.hasAttachments }
      : {}),
    ...(typeof layerMeta.canBeFeatureLayer === 'boolean'
      ? { canBeFeatureLayer: layerMeta.canBeFeatureLayer }
      : {}),
    ...(layerMeta.fullExtent && typeof layerMeta.fullExtent === 'object'
      ? { fullExtent: layerMeta.fullExtent }
      : {}),
    ...(Number.isFinite(Number(layerMeta.spatialReference)) && Number(layerMeta.spatialReference)
      ? { spatialReference: Number(layerMeta.spatialReference) }
      : {}),
    ...(Number(layerMeta.effectiveMinScale ?? layerMeta.minScale) > 0
      ? { minScale: Number(layerMeta.effectiveMinScale ?? layerMeta.minScale) }
      : {}),
    ...(Number(layerMeta.effectiveMaxScale ?? layerMeta.maxScale) > 0
      ? { maxScale: Number(layerMeta.effectiveMaxScale ?? layerMeta.maxScale) }
      : {}),
  };
}

async function collectAddedLayerValues(config, workspace, viewId, layers, valueFields) {
  const view = workspace.getView(viewId);
  if (!view) return {};
  const results = {};
  const queue = [...(Array.isArray(layers) ? layers : [])];
  const requestedFields = String(valueFields || '').trim();

  async function queryOne(layer) {
    const url = String(layer?.url || '');
    if (!/\/(?:MapServer|FeatureServer)(?:\/\d+)?\/?$/i.test(url)) {
      return {
        ok: false,
        skipped: true,
        reason: `${layer?.kind || '该'} 图层不支持 ArcGIS 属性查询`,
      };
    }
    const options = { layer: layer.id, limit: 5 };
    if (requestedFields) options.unique_fields = requestedFields;
    const directLayer = url.match(/\/(?:MapServer|FeatureServer)\/(\d+)\/?$/i);
    if (!directLayer) {
      const sublayers = new Map();
      for (const entry of [...(layer.sublayers || []), ...(layer.sublayerFields || [])]) {
        const id = entry?.sublayerId ?? entry?.id;
        if (id === undefined || id === null || id === '') continue;
        sublayers.set(String(id), {
          ...(sublayers.get(String(id)) || {}),
          ...entry,
        });
      }
      const candidates = [...sublayers.values()];
      if (layer.layerId !== undefined && layer.layerId !== null && layer.layerId !== '') {
        options.sublayer = String(layer.layerId);
      } else if (candidates.length === 1) {
        options.sublayer = String(candidates[0].sublayerId ?? candidates[0].id);
      } else {
        return {
          ok: false,
          skipped: true,
          reason:
            candidates.length > 1
              ? `服务含 ${candidates.length} 个子图层，可直接查 ${TOOL_NAMES.queryLayer} 并指定 sublayer，或用 layer_ids 分批加载并传 include_values`
              : `未确定子图层 id，可直接查 ${TOOL_NAMES.queryLayer} 并指定 sublayer`,
        };
      }
    }
    const queried = await queryLayerAttributes(config, view, options);
    const uniqueValues = {};
    const uniqueTruncated = {};
    for (const [field, values] of Object.entries(queried.uniqueValues || {})) {
      const list = Array.isArray(values) ? values : [];
      uniqueValues[field] = list.slice(0, 100);
      if (
        list.length > 100 ||
        queried.uniqueTruncated?.[field]
      ) {
        uniqueTruncated[field] = true;
      }
    }
    return {
      ok: true,
      count: queried.count,
      fields: queried.fields || [],
      fieldTypes: queried.fieldTypes || [],
      sample: (queried.features || []).slice(0, 5),
      uniqueValues,
      ...(Object.keys(uniqueTruncated).length ? { uniqueTruncated } : {}),
      numericStats: queried.numericStats || {},
    };
  }

  await Promise.all(
    Array.from({ length: Math.min(2, queue.length) }, async () => {
      while (queue.length) {
        const layer = queue.shift();
        try {
          results[layer.id] = await queryOne(layer);
        } catch (err) {
          results[layer.id] = {
            ok: false,
            error: String(err?.message || err),
          };
        }
      }
    })
  );
  return results;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRuntimeStatus(workspace, viewId, revision, timeoutMs = 3500) {
  const startedAt = performance.now();
  const deadline = Date.now() + timeoutMs;
  try {
    let status = workspace.readRuntimeStatus(viewId);
    while (Date.now() < deadline) {
      status = workspace.readRuntimeStatus(viewId);
      if (
        status &&
        status.revision >= revision &&
        (status.state === 'applied' || status.state === 'error')
      ) {
        return status;
      }
      await sleep(50);
    }
    return workspace.readRuntimeStatus(viewId);
  } finally {
    noteRuntimeWait(performance.now() - startedAt);
  }
}

function hadRecentRuntimeStatus(workspace, viewId) {
  const status = workspace.readRuntimeStatus(viewId);
  if (!status || !status.updatedAt) return false;
  if (!['ready', 'applied', 'error'].includes(status.state)) return false;
  const at = Date.parse(status.updatedAt);
  return Number.isFinite(at) && Date.now() - at < 120_000;
}

function beginRuntimeMutation(workspace, viewId, revision) {
  const recent = hadRecentRuntimeStatus(workspace, viewId);
  workspace.setRuntimeStatus(viewId, {
    state: 'pending',
    revision,
    message: '',
    errors: [],
  });
  return { recent };
}

async function finishRuntimeMutation(workspace, viewId, revision, { recent, timeoutMs = 6000 }) {
  if (!recent) return workspace.readRuntimeStatus(viewId);
  return waitForRuntimeStatus(workspace, viewId, revision, timeoutMs);
}

function formatRuntimeErrorList(errors, fallback = '') {
  const list = Array.isArray(errors) ? errors : [];
  const parts = list
    .map((item) => {
      const body = item.message || item.error || '';
      if (!body) return '';
      return `${item.title ? `${item.title}：` : ''}${body}${item.stack ? `\n${item.stack}` : ''}`;
    })
    .filter(Boolean);
  return parts.length ? parts.join('；') : String(fallback || '');
}

function runtimeOutcome(status, revision) {
  const relevant = status && status.revision >= revision ? status : null;
  const errors = Array.isArray(relevant?.errors) ? relevant.errors : [];
  const failed = Boolean(relevant && (relevant.state === 'error' || errors.length > 0));
  const applied = Boolean(relevant && relevant.state === 'applied' && !failed);
  const runtimeError = failed
    ? formatRuntimeErrorList(errors, relevant?.message || '')
    : '';
  return { relevant, errors: failed ? errors : [], failed, applied, runtimeError };
}

function formatSceneLayerLine(layer, viewScale) {
  const kind = LAYER_KIND_CLASS_NAMES[layer.kind] || layer.kind || 'Layer';
  const bits = [kind, layer.geometryType || null];
  bits.push(layer.visible === false ? '隐藏' : '可见');
  if (typeof layer.opacity === 'number' && layer.opacity !== 1) bits.push(`透明度 ${layer.opacity}`);
  const scaleNote = scaleLimitText(layer.minScale, layer.maxScale, viewScale);
  if (scaleNote) bits.push(scaleNote);
  bits.push(layer.rendererType ? `renderer=${layer.rendererSummary || layer.rendererType}` : 'renderer=服务默认');
  if (layer.definitionExpression) bits.push(`过滤=${layer.definitionExpression}`);
  if (layer.labelingCount) bits.push(`${layer.labelingCount} 组标注`);
  if (layer.labelsVisible === false) bits.push('标注关闭');
  if (layer.fieldCount) bits.push(`${layer.fieldCount} 字段`);
  if (layer.kind === 'dynamic' && typeof layer.supportsDynamicLayers === 'boolean') {
    bits.push(`DynamicLayers=${layer.supportsDynamicLayers ? '支持' : '不支持'}`);
  }
  if (layer.loadError) bits.push(`加载错误=${layer.loadError}`);
  else if (layer.loadStatus && layer.loadStatus !== 'loaded') bits.push(`加载状态=${layer.loadStatus}`);
  const lines = [`- [${layer.title || layer.id || '图层'}] ${bits.filter(Boolean).join(' · ')}`];
  for (const sub of layer.sublayers || []) {
    const subBits = [`[${sub.sublayerId ?? sub.id ?? sub.subtypeCode ?? sub.name}] ${sub.name || sub.title || ''}`];
    subBits.push(sub.visible === false ? '隐藏' : '可见');
    if (typeof sub.opacity === 'number' && sub.opacity !== 1) subBits.push(`透明度 ${sub.opacity}`);
    const subScaleNote = scaleLimitText(sub.minScale, sub.maxScale, viewScale);
    if (subScaleNote) subBits.push(subScaleNote);
    subBits.push(sub.rendererType ? `renderer=${sub.rendererSummary || sub.rendererType}` : 'renderer=服务默认');
    if (sub.labelingCount) subBits.push(`${sub.labelingCount} 组标注`);
    if (sub.labelsVisible === false) subBits.push('标注关闭');
    if (sub.definitionExpression) subBits.push(`过滤=${sub.definitionExpression}`);
    if (sub.dataType) subBits.push(`类型=${sub.dataType}`);
    lines.push(`  - ${subBits.join(' · ')}`);
  }
  return lines.join('\n');
}

function formatSceneSnapshot(scene) {
  if (!scene || typeof scene !== 'object') return '';
  const v = scene.view || {};
  const head = [
    v.spatialReference ? `空间参考 ${v.spatialReference}` : '空间参考未知',
    `${scene.layerCount ?? 0} 个图层`,
    v.zoom ? `级别 ${v.zoom}` : v.scale ? `比例尺 1:${v.scale}` : '',
    scene.basemap ? `底图 ${scene.basemap}` : '无底图',
  ].filter(Boolean);
  const lines = [head.join(' · ')];
  if (scene.mode && scene.mode !== 'map') lines.push(`模式：${scene.mode}`);
  if (v.extent) {
    const e = v.extent;
    lines.push(`当前范围 ${e.xmin}, ${e.ymin} — ${e.xmax}, ${e.ymax}`);
  }
  const layers = Array.isArray(scene.layers) ? scene.layers : [];
  if (layers.length) {
    for (const layer of layers) lines.push(formatSceneLayerLine(layer, v.scale));
  } else {
    lines.push('（地图上还没有图层）');
  }
  const notices = sceneScaleNotices(scene);
  if (notices.length) {
    lines.push(
      `注意：以下图层当前超出可见比例尺，地图上不会绘制，需要调整缩放后再确认效果：${notices.join('；')}`
    );
  }
  return lines.join('\n');
}

function scaleWarningSentence(scene) {
  const notices = sceneScaleNotices(scene);
  return notices.length
    ? `\n注意：以下图层当前超出可见比例尺，不会在地图上绘制，不要向用户声称图层已显示：${notices.join('；')}`
    : '';
}

function appendRuntimeNote(message, outcome) {
  if (outcome.runtimeError) {
    return `${message}\n运行时报告错误：${outcome.runtimeError}`;
  }
  if (outcome.applied) {
    const snapshot = formatSceneSnapshot(outcome.relevant?.scene);
    const warning = scaleWarningSentence(outcome.relevant?.scene);
    return `${message}\n工作台运行时已应用。${warning}${snapshot ? `\n当前场景快照：\n${snapshot}` : ''}`;
  }
  return `${message}\n工作台尚未回传运行结果（可能未打开或仍在加载），可调用 ${TOOL_NAMES.getViewInfo} 查看运行时状态和错误。`;
}

function guessItemType(url) {
  const text = String(url || '');
  if (/\/SceneServer(\/|$)/i.test(text)) return 'Scene Service';
  if (/\/3DTilesServer(\/|$)/i.test(text) || /\/tileset\.json(\?|$)/i.test(text)) {
    return '3DTiles Service';
  }
  if (/\/ImageServer(\/|$)/i.test(text)) return 'Image Service';
  if (/\/FeatureServer(\/|$)/i.test(text)) return 'Feature Service';
  if (/\/MapServer(\/|$)/i.test(text)) return 'Map Service';
  if (/\/WMTS(\?|\/|$)/i.test(text) || /[?&]service=WMTS/i.test(text)) return 'WMTS';
  if (/\/WFSServer(\?|\/|$)/i.test(text) || /[?&]service=WFS/i.test(text)) return 'WFS';
  if (/\/WMSServer(\?|$)/i.test(text) || /[?&]service=WMS/i.test(text)) return 'WMS';
  if (/\.geojson(\?|$)/i.test(text)) return 'GeoJSON';
  if (/\.csv(\?|$)/i.test(text)) return 'CSV';
  return '';
}

function withItemUrl(profile, item) {
  if (!item || item.url) return item;
  if (!(isGeoJsonItem(item) || isCsvItem(item)) || !item.id || !profile?.url) return item;
  const base = normalizePortalUrl(profile.url);
  return {
    ...item,
    url: `${base}/sharing/rest/content/items/${encodeURIComponent(item.id)}/data`,
  };
}

async function tokenForPortal(config, profile, item) {
  if (!profile) return '';
  try {
    if (serviceUrl.shouldUsePortalToken(profile, item)) {
      return await portal.ensureToken(profile);
    }
  } catch {
    /* fall through */
  }
  return '';
}

async function resolveServiceRef(config, ref, { types, modeValue = 'auto' } = {}) {
  const text = String(ref || '').trim();
  if (!text) throw new Error('请提供服务名称、Portal item id 或服务 URL');
  const portalProfile = config.activePortal();
  const signedInProfile = activePortalProfile(config) || null;
  if (/^https?:\/\//i.test(text)) {
    const idMatch = text.match(/(?:[?&]id=|\/content\/items\/)([0-9a-f]{32})/i);
    if (idMatch) {
      const item = withItemUrl(portalProfile, await getPortalItem(config, idMatch[1]));
      return { profile: signedInProfile, item };
    }
    const normalized = serviceUrl.normalizeServiceRef(text);
    const item = {
      id: '',
      title: normalized.url,
      url: normalized.url,
      type: guessItemType(normalized.url),
    };
    if (normalized.layerId !== undefined && normalized.layerId !== null) {
      item.layerId = normalized.layerId;
    }
    return { profile: signedInProfile, item };
  }
  if (!portalProfile) {
    throw new PortalLoginRequiredError({ configured: false });
  }
  if (/^[0-9a-f]{32}$/i.test(text)) {
    const item = withItemUrl(portalProfile, await getPortalItem(config, text));
    return { profile: signedInProfile, item };
  }
  const search = await searchPortal(config, {
    query: text,
    types:
      Array.isArray(types) && types.length
        ? types
        : portal.DEFAULT_SEARCH_TYPES,
    num: 100,
  });
  const items = search.items || [];
  const key = text.toLowerCase();
  const exact = items.filter((item) => String(item.title || '').toLowerCase() === key);
  if (exact.length > 1) {
    throw new Error(
      `Portal 里有多个同名条目：${exact
        .slice(0, 6)
        .map((item) => `${item.title}（${item.type} · ${item.itemId}）`)
        .join('、')}。请改用 item id 或 URL。`
    );
  }
  let hit = exact[0] || null;
  if (!hit) {
    const containing = items.filter((item) =>
      String(item.title || '').toLowerCase().includes(key)
    );
    const candidates = containing.length ? containing : items;
    if (candidates.length > 1) {
      throw new Error(
        `Portal 里匹配到多个条目：${candidates
          .slice(0, 6)
          .map((item) => `${item.title}（${item.type} · ${item.itemId}）`)
          .join('、')}。请改用更精确的标题、item id 或 URL。`
      );
    }
    hit = candidates[0] || null;
  }
  if (!hit) throw new Error(`Portal 里没有找到：${text}`);
  const item = withItemUrl(portalProfile, await getPortalItem(config, hit.itemId));
  return { profile: signedInProfile, item };
}

async function describeResolved(config, resolved, rawLayerId, modeValue = 'auto') {
  const { profile, item } = resolved;
  if (['Web Map', 'Web Scene'].includes(String(item?.type || ''))) {
    throw new Error(
      `「${item.title || item.id}」是 ${item.type}，不是图层服务；请使用 ${TOOL_NAMES.openPortalItem} 打开只读视图`
    );
  }
  const token = await tokenForPortal(config, profile, item);
  const specialKind = specialPortalKind(item, modeValue);
  if (specialKind) {
    const info = await describeSpecial(item, specialKind, token);
    const requested = parseRawLayerId(rawLayerId);
    let layers = info.layers || [];
    if (requested !== undefined && specialKind !== 'wmts' && specialKind !== 'wfs' && specialKind !== 'wms' && specialKind !== 'ogc-feature') {
      layers = layers.filter((layer) => String(layer.id) === String(requested));
      if (!layers.length) throw new Error(`服务里没有 id 为 ${requested} 的图层`);
    }
    return { ...info, layers, layerCount: layers.length, specialKind, token, profile, item };
  }
  const normalized = serviceUrl.normalizeServiceRef(item.url || '');
  const requestedNum =
    rawLayerId !== undefined && rawLayerId !== ''
      ? parseNumericLayerId(rawLayerId)
      : item.layerId ?? normalized.layerId;
  if (Number.isNaN(requestedNum)) throw new Error('该服务只接受数字图层 id');
  const source = { url: profile?.url || '', token };
  const serviceName =
    serviceUrl.displayNameForItem(item) || serviceUrl.serviceNameFromUrl(normalized.url) || '服务';
  const info = await arcgis.describeService(
    source,
    serviceName,
    {
      ...(requestedNum !== undefined && requestedNum !== null ? { layerId: requestedNum } : {}),
      serviceUrl: normalized.url,
    }
  );
  info.serviceUrl = normalized.url;
  return { ...info, specialKind: null, token, profile, item };
}

function classifyKind(endpoint, requestedLayerId, layerMeta, modeValue) {
  if (modeValue && modeValue !== 'auto') return modeValue;
  if (endpoint === 'FeatureServer') return 'feature';
  if (endpoint === 'SceneServer') {
    if (layerMeta?.layerType === 'Voxel' || layerMeta?.layerType === 'VoxelLayer') return 'voxel';
    if (layerMeta?.layerType === 'PointCloud') return 'point-cloud';
    if (layerMeta?.layerType === 'Building') return 'building-scene';
    if (layerMeta?.layerType === 'IntegratedMesh') return 'integrated-mesh';
    return 'scene';
  }
  if (endpoint === 'ImageServer') return 'imagery';
  if (endpoint === 'MapServer') return requestedLayerId !== null && requestedLayerId !== undefined ? 'feature' : 'dynamic';
  return 'dynamic';
}

function buildLayerUrl(endpoint, serviceUrlBase, kind, effectiveLayerId) {
  if (kind === 'voxel') return serviceUrlBase;
  if (endpoint === 'SceneServer') return `${serviceUrlBase}/layers/${effectiveLayerId}`;
  if (endpoint === 'ImageServer') return serviceUrlBase;
  if (kind === 'dynamic') return serviceUrlBase;
  if (endpoint === 'MapServer' || endpoint === 'FeatureServer') {
    return effectiveLayerId !== null && effectiveLayerId !== undefined
      ? `${serviceUrlBase}/${effectiveLayerId}`
      : serviceUrlBase;
  }
  return serviceUrlBase;
}

function toLosslessToolOutput(value) {
  if (value === undefined) return value;
  try {
    // DSH 要求工具输出必须是严格 lossless JSON：去掉 undefined 属性、NaN/-0 等。
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

const toolTimingStore = new AsyncLocalStorage();

function noteRuntimeWait(ms) {
  const timing = toolTimingStore.getStore();
  if (timing && Number.isFinite(ms)) timing.waitRuntimeMs += ms;
}

function logToolTiming(name, timing, totalMs, failed) {
  if (process.env.NODE_TEST_CONTEXT || process.env.DSH_ARCGIS_TIMING === '0') return;
  const total = Math.round(totalMs);
  const wait = Math.round(timing?.waitRuntimeMs || 0);
  console.log(
    `[dsh-arcgis] tool=${name} totalMs=${total} waitRuntimeMs=${wait}${
      failed ? ' status=error' : ''
    }`
  );
}

// Tool output carries the live scene once (runtimeScene) instead of also
// repeating it inside runtimeStatus.scene. The HTTP runtime-status endpoint
// keeps the full object unchanged.
function toolRuntimeStatus(status) {
  if (!status || typeof status !== 'object') return status;
  const { scene, ...rest } = status;
  return rest;
}

function createToolRegistrar(ctx) {
  return (definition, label) => {
    const execute = definition.execute;
    const toolName = String(definition.name || 'unknown');
    const registered =
      typeof execute === 'function'
        ? {
            ...definition,
            async execute(...args) {
              const timing = { waitRuntimeMs: 0 };
              return toolTimingStore.run(timing, async () => {
                const startedAt = performance.now();
                let failed = false;
                try {
                  const value = await execute.apply(this, args);
                  return toLosslessToolOutput(value);
                } catch (err) {
                  failed = true;
                  throw err;
                } finally {
                  logToolTiming(toolName, timing, performance.now() - startedAt, failed);
                }
              });
            },
          }
        : definition;
    ctx.effect(() => ctx.tools.register(registered), label);
  };
}

function sessionIdOf(exec) {
  const agent = exec?.agent;
  return String(agent?.id || agent?.session?.id || '').trim();
}

export function apply(ctx) {
  const scopes = new WorkspaceScopes({ hostWorkspace: hostWorkspaceDir() });
  const workspaceFor = (sessionId) => scopes.scope(sessionId);
  const config = new PluginConfig({ rootDir: scopes.baseDir });
  const jobs = new JobQueue();
  const focus = new FocusNotifier();
  const register = createToolRegistrar(ctx);
  const viteRuntime = new ViteRuntimeManager({
    baseDir: scopes.baseDir,
    pluginDir: PLUGIN_DIR,
    templateDir: path.join(PLUGIN_DIR, 'runtime-template'),
    portalAuthProvider: () => portalAuthForRuntime(config),
    viewerConfigProvider: () => {
      const viewer = config.get().viewer;
      return {
        tiandituToken: resolvedTiandituToken(viewer),
        defaultLabels: viewer.defaultLabels,
        defaultBasemap: viewer.defaultBasemap,
      };
    },
  });

  function buildPortalLoginResult(sessionId, err) {
    const info = portalLoginInfo(config);
    const fallback = info.configured
      ? `需要登录 Portal${info.portalName ? `「${info.portalName}」` : ''}，请在“设置 → ArcGIS 服务查看器”中登录后重试`
      : '尚未配置 Portal，请先在“设置 → ArcGIS 服务查看器”中添加门户并登录';
    const message = isPortalLoginRequiredError(err)
      ? String(err.message || fallback)
      : `${fallback}（${err?.message || err}）`;
    focus.notify(sessionId, { action: 'settings', message, portal: info });
    return {
      needsLogin: true,
      settingsSection: 'dsh-arcgis-services-viewer',
      portal: info,
      message,
    };
  }

  function withPortalLoginFallback(definition, fallbackFields) {
    const originalExecute = definition.execute;
    return {
      ...definition,
      async execute(args = {}, exec) {
        try {
          return await originalExecute(args || {}, exec);
        } catch (err) {
          if (!isPortalLoginRequiredError(err)) throw err;
          const login = buildPortalLoginResult(sessionIdOf(exec), err);
          const extra =
            typeof fallbackFields === 'function' ? fallbackFields() : fallbackFields || {};
          return { ...extra, ok: false, ...login };
        }
      },
    };
  }

  function assertEditableActiveView(workspace, viewId = '', action = '修改') {
    const targetId = String(viewId || workspace.state().activeViewId || '');
    if (!targetId || !workspace.viewExists(targetId)) throw new Error('当前没有可用视图');
    return workspace.assertEditableView(targetId, action);
  }

  function readonlyViewTypeForItem(item, data) {
    if (item?.type !== 'Web Scene') return 'map';
    const mode = data?.viewingMode || data?.initialViewProperties?.viewingMode;
    return mode === 'local' ? 'local-scene' : 'global-scene';
  }

  function spatialReferenceFromItemData(data) {
    const raw = data?.spatialReference?.latestWkid || data?.spatialReference?.wkid;
    const sr = Number(raw) || null;
    return sr === 102100 ? 3857 : sr;
  }

  async function openPortalItemInWorkspace(workspace, ref) {
    const text = String(ref || '').trim();
    if (!text) throw new Error('请提供 Web Map / Web Scene 的标题、item id 或 URL');
    const resolved = await resolveServiceRef(config, text, { types: ['Web Map', 'Web Scene'] });
    const { profile, item } = resolved;
    if (!['Web Map', 'Web Scene'].includes(String(item?.type || ''))) {
      throw new Error(
        `「${item?.title || item?.id || text}」是 ${item?.type || '未知类型'}，不是 Web Map / Web Scene；图层请用 ${TOOL_NAMES.addService}`
      );
    }
    if (!item.id) throw new Error('无法识别 Portal 条目 id');
    const data = await portalItemData(config, item.id);
    if (!data || typeof data !== 'object') throw new Error('Portal 条目数据为空，无法打开');
    const activePortal = config.activePortal();
    const portalId = activePortal?.id || profile?.id || '';
    const portalName = activePortal?.name || profile?.name || activePortal?.url || '';
    const portalUrl = normalizePortalUrl(activePortal?.url || profile?.url || '');
    const viewType = readonlyViewTypeForItem(item, data);
    const itemSr = spatialReferenceFromItemData(data);
    const spatialReference =
      viewType === 'global-scene' ? 3857 : viewType === 'local-scene' ? itemSr || 4326 : itemSr;
    const snapshot = {
      portalId,
      itemId: item.id,
      type: item.type,
      title: item.title || data.title || 'Portal 条目',
      itemModified: item.modified || null,
      savedAt: new Date().toISOString(),
      data,
    };
    const portalItem = {
      id: item.id,
      itemId: item.id,
      title: snapshot.title,
      type: item.type,
      portalId,
      portalName,
      url: portalUrl ? `${portalUrl}/home/item.html?id=${item.id}` : '',
      itemModified: item.modified || null,
      savedAt: snapshot.savedAt,
    };
    const existing = workspace
      .listViews()
      .find(
        (view) =>
          view.readonly &&
          view.portalItem?.portalId === portalId &&
          view.portalItem?.itemId === item.id
      );
    let view;
    let reused = false;
    if (existing) {
      reused = true;
      const changed = String(existing.portalItem?.itemModified || '') !== String(snapshot.itemModified || '');
      view = workspace.writePortalItemSnapshot(existing.id, snapshot, {
        portalItem,
        resetViewState: changed,
      });
      if (workspace.state().activeViewId !== existing.id) {
        workspace.setActiveView(existing.id);
      }
    } else {
      view = workspace.createView({
        title: snapshot.title,
        viewType,
        spatialReference,
        basemap: null,
        activate: true,
        readonly: true,
        portalItem,
        portalSnapshot: snapshot,
      });
    }
    return {
      view,
      reused,
      item,
      portalItem,
      portalName,
      viewType: view.viewType,
      spatialReference: view.spatialReference,
      layerCount: Array.isArray(snapshot.data?.operationalLayers)
        ? snapshot.data.operationalLayers.length
        : 0,
    };
  }

  register(
    {
      name: TOOL_NAMES.ping,
      description: 'Check that the ArcGIS services viewer plugin is loaded and return its workspace and view count.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['ok', 'plugin', 'message'],
          properties: {
            ok: { type: 'boolean' },
            plugin: { type: 'string' },
            workspace: { type: 'string' },
            viewCount: { type: 'number' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(_args, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const state = workspace.state();
        const activeViewDir = state.activeViewId ? workspace.taskDir(state.activeViewId) : '';
        const sdk = readRuntimeMeta();
        return {
          ok: true,
          plugin: PLUGIN_NAME,
          workspace: state.workspace,
          viewDir: activeViewDir,
          viewCount: state.views.length,
          offlineSdk: Boolean(sdk),
          sdk,
          message: `ArcGIS 服务查看器插件正常（${state.views.length} 个视图）。工作空间：${state.workspace}${
            activeViewDir ? `；当前视图目录：${activeViewDir}` : ''
          }。${
            sdk
              ? `运行时：Vite ${sdk.vite} + 完整 @arcgis/core ${sdk.version}（本地离线，无 CDN，支持任意 @arcgis/core 导入与 HMR）。`
              : 'Vite 运行时依赖尚未安装。'
          }查看路径、图层字段、paint.js 和运行时错误请调用 ${TOOL_NAMES.getViewInfo}，属性值/唯一值请调用 ${TOOL_NAMES.queryLayer}，不需要用 shell/glob、esriRequest 或 web_fetch 查找工作空间/数据。`,
        };
      },
      presentCall() {
        return { card: 'generic', title: 'ArcGIS 插件状态', kind: 'other' };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: ping tool'
  );

  register(
    {
      name: TOOL_NAMES.findClass,
      description:
        'Find the exact @arcgis/core module import path for an ArcGIS class or utility (e.g. SimpleRenderer, UniqueValueRenderer, SimpleFillSymbol, LabelClass, TextSymbol, PointSymbol3D, geometryEngine). Use this instead of grepping node_modules or reading .d.ts files. Returns a ready-to-use ESM import line.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['name'],
        properties: {
          name: {
            type: 'string',
            description: 'Class or module name, e.g. SimpleRenderer, LabelClass, TextSymbol, geometryEngine.',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['ok', 'message'],
          properties: {
            ok: { type: 'boolean' },
            name: { type: 'string' },
            path: { type: 'string' },
            matches: { type: 'array' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}) {
        return findArcgisClass(args.name);
      },
      presentCall(args) {
        return { card: 'generic', title: '查找 ArcGIS 类路径', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: find class tool'
  );

  register(
    withPortalLoginFallback(
      {
        name: TOOL_NAMES.openPortalItem,
        description:
        'Open a Portal Web Map or Web Scene as a read-only view (accepts title, 32-char item id or URL). Loads its own basemap, layers and viewpoint; layers/basemap/spatial reference/paint.js cannot be modified. Reuses an already-open copy; create a new view to edit.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          required: ['item'],
          properties: {
            item: {
              type: 'string',
              description: 'Web Map / Web Scene title, 32-char Portal item id, or Portal item URL.',
            },
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: true,
            required: ['ok', 'message'],
            properties: {
              ok: { type: 'boolean' },
              mode: { type: 'string' },
              reused: { type: 'boolean' },
              viewId: { type: 'string' },
              view: { type: 'object' },
              item: { type: 'object' },
              portalItem: { type: 'object' },
              runtimeStatus: { type: 'object' },
              runtimeScene: { type: 'object' },
              message: { type: 'string' },
              needsLogin: { type: 'boolean' },
              settingsSection: { type: 'string' },
              portal: { type: 'object' },
            },
          },
          render(_args, value) {
            return toolResultText([value.message]);
          },
        },
        async execute(args = {}, exec) {
          const workspace = workspaceFor(sessionIdOf(exec));
          workspace.init();
          const opened = await openPortalItemInWorkspace(workspace, args.item);
          const viewId = opened.view.id;
          const revision = opened.view.revision || 0;
          const waitState = beginRuntimeMutation(workspace, viewId, revision);
          focus.notify(sessionIdOf(exec));
          const runtimeStatus = await finishRuntimeMutation(workspace, viewId, revision, {
            recent: waitState.recent,
            timeoutMs: 10000,
          });
          const outcome = runtimeOutcome(runtimeStatus, revision);
          const typeLabel = opened.item.type === 'Web Scene' ? 'Web Scene' : 'Web Map';
          const baseMessage =
            `已打开只读 Portal ${typeLabel}「${opened.view.title}」${opened.reused ? '（复用已打开视图）' : ''}，视图 id=${viewId}，类型=${opened.viewType}。` +
            `\n该视图为只读 Portal 条目：图层、底图、坐标系和样式均不可修改；需要编辑请用 ${TOOL_NAMES.createView} 新建视图后重新加载数据。`;
          return {
            ok: true,
            mode: 'readonly',
            reused: opened.reused,
            viewId,
            view: opened.view,
            viewType: opened.viewType,
            spatialReference: opened.spatialReference,
            item: {
              id: opened.item.id,
              title: opened.item.title || opened.view.title,
              type: opened.item.type,
              url: opened.portalItem.url || '',
              owner: opened.item.owner || '',
              layerCount: opened.layerCount,
            },
            portalItem: opened.portalItem,
            workspace: workspace.rootDir,
            viewDir: workspace.taskDir(viewId),
            runtimeStatus: toolRuntimeStatus(runtimeStatus),
            runtimeScene: outcome.relevant?.scene || null,
            runtimeError: outcome.runtimeError,
            runtimeErrors: outcome.errors,
            message: appendRuntimeNote(baseMessage, outcome),
          };
        },
        presentCall(args) {
          return {
            card: 'generic',
            title: '打开 Portal Web Map / Web Scene',
            kind: 'other',
            rawInput: args,
          };
        },
        isConcurrencySafe() {
          return false;
        },
      },
      () => ({ ok: false, viewId: '', view: {}, item: {} })
    ),
    'dsh-arcgis-services-viewer: open portal item tool'
  );

  register(
    {
      name: TOOL_NAMES.searchPortal,
      description:
        'Search services and items in the active logged-in Portal. Returns item id, title, type, URL, owner, snippet plus pagination info (total, start, nextStart, hasMore); pass start=nextStart for the next page.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', description: 'Search text, e.g. a service title or keyword.' },
          types: {
            type: 'string',
            description: 'Optional comma-separated item types, e.g. "Map Service,Feature Service,Scene Service".',
          },
          num: { type: 'number', description: 'Maximum results, 1-200. Default 100.' },
          start: {
            type: 'number',
            description: '1-based start index for pagination; use nextStart from the previous result. Default 1.',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['items', 'message'],
          properties: {
            items: { type: 'array' },
            message: { type: 'string' },
            needsLogin: { type: 'boolean' },
            anonymous: { type: 'boolean' },
            settingsSection: { type: 'string' },
            portal: { type: 'object' },
            total: { type: 'number' },
            start: { type: 'number' },
            num: { type: 'number' },
            nextStart: { type: 'number' },
            hasMore: { type: 'boolean' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const sessionId = sessionIdOf(exec);
        const types = String(args.types || '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        try {
          const result = await searchPortal(config, {
            query: String(args.query || '').trim(),
            ...(types.length ? { types } : {}),
            num: Math.min(200, Math.max(1, Math.floor(Number(args.num) || 100))),
            start: Math.max(1, Math.floor(Number(args.start) || 1)),
          });
          const anonymous = Boolean(result.anonymous);
          const itemsText = result.items.length
            ? result.items
                .slice(0, 20)
                .map((item) => `${item.title}（${item.type} · ${item.itemId}）\n${item.url}`)
                .join('\n')
            : anonymous
              ? '当前 Portal 未登录，未搜索到公开的服务或条目。如需内部服务，请先登录 Portal。'
              : 'Portal 里没有找到匹配的服务或条目。';
          const pageBits = [];
          if (Number.isFinite(Number(result.total))) pageBits.push(`共 ${Number(result.total)} 条`);
          if (result.hasMore && result.nextStart) {
            pageBits.push(`当前为第 ${result.start || 1} 条起的结果，可用 start=${result.nextStart} 查看下一页`);
          }
          const pageNote = pageBits.length ? `\n（${pageBits.join('；')}）` : '';
          const needsLogin = anonymous && result.items.length === 0;
          if (needsLogin) {
            const info = portalLoginInfo(config);
            focus.notify(sessionId, { action: 'settings', message: itemsText, portal: info });
            return {
              ...result,
              needsLogin: true,
              settingsSection: 'dsh-arcgis-services-viewer',
              portal: info,
              message: itemsText,
            };
          }
          return {
            ...result,
            needsLogin: false,
            message: `${itemsText}${pageNote}${anonymous ? '\n（当前未登录 Portal，仅搜索了公开内容）' : ''}`,
          };
        } catch (err) {
          if (!isPortalLoginRequiredError(err)) throw err;
          const login = buildPortalLoginResult(sessionId, err);
          return {
            items: [],
            needsLogin: true,
            settingsSection: login.settingsSection,
            portal: login.portal,
            message: login.message,
          };
        }
      },
      presentCall(args) {
        return { card: 'generic', title: '搜索 Portal', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: search portal tool'
  );

  register(
    withPortalLoginFallback(
      {
        name: TOOL_NAMES.describeService,
        description:
        'Inspect an ArcGIS service from Portal or a direct URL: MapServer/FeatureServer, SceneServer/Voxel, ImageServer, WMTS/WMS/WFS, GeoJSON/CSV, 3D Tiles and OGC FeatureServer. Returns layers with geometry, spatial reference, scale range, extents, display field, field aliases/types/domains, subtypes, capabilities and default renderer summary. Private items return needsLogin and open Portal settings.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['service'],
        properties: {
          service: {
            type: 'string',
            description: 'Portal item title, 32-char item id, or ArcGIS REST/WMTS/WFS/GeoJSON/CSV URL.',
          },
          layer_id: { type: 'string', description: 'Optional layer id as a string.' },
          mode: {
            type: 'string',
            description: 'Optional explicit mode such as auto / feature / dynamic / tile / wmts / wms / wfs / voxel / 3dtiles.',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['endpoint', 'serviceUrl', 'layers', 'message'],
          properties: {
            endpoint: { type: 'string' },
            serviceUrl: { type: 'string' },
            layers: { type: 'array' },
            message: { type: 'string' },
            needsLogin: { type: 'boolean' },
            settingsSection: { type: 'string' },
            portal: { type: 'object' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}) {
        const service = String(args.service || '').trim();
        if (!service) throw new Error('service 不能为空');
        const modeValue = String(args.mode || 'auto').toLowerCase();
        if (!ALLOWED_MODES.has(modeValue)) throw new Error(`不支持的 mode：${modeValue}`);
        const resolved = await resolveServiceRef(config, service, { modeValue });
        const info = await describeResolved(config, resolved, args.layer_id, modeValue);
        return {
          ...info,
          portalId: resolved.profile?.id || '',
          itemId: resolved.item?.id || '',
          itemTitle: resolved.item?.title || '',
          message: summarizeService(info),
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '查看 ArcGIS 服务', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return true;
      },
    },
      () => ({ endpoint: '', serviceUrl: '', layers: [] })
    ),
    'dsh-arcgis-services-viewer: describe service tool'
  );

  const addServiceDefinition = {
    name: TOOL_NAMES.addService,
    description:
      'Add a service from Portal or a direct URL to the active view (MapServer/FeatureServer, Tile, Imagery, WMTS/WMS/WFS, GeoJSON/CSV, 3D Tiles, SceneServer/Voxel, oriented imagery). mode: auto/feature/dynamic/tile/imagery/imagery-tile/wmts/geojson/csv/wfs/subtype/voxel/3dtiles/oriented-imagery/wms/vector-tile/ogc-feature. Use layer_ids ("0,1,2" or "all") to add several MapServer/FeatureServer sublayers in one call; whole MapServer loads include sublayer field metadata. Returns service metadata plus each layer geometry, display field, scale range, field aliases/types/domains, renderer summary and capabilities. Set include_values:true when the user asks for styling so feature count, samples, distinct values and numeric stats are fetched in the same call; omit it for load-only requests. SceneServer/3D Tiles/Voxel auto-create and switch a suitable 3D scene. Private items return needsLogin and open Portal settings. This tool only loads layers and does not style them: when the user only asks to load a service, stop after loading and do not call arcgis_write_paint unless the user also asked for styling/visualization.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['service'],
      properties: {
        service: {
          type: 'string',
          description: 'Portal item title, 32-char item id, or ArcGIS REST/WMTS/WMS/WFS/GeoJSON/CSV URL.',
        },
        layer_id: { type: 'string', description: 'Optional sublayer id as a string.' },
        layer_ids: {
          type: 'string',
          description:
            'Optional comma-separated sublayer ids or "all" to add multiple layers from the same service in one call (e.g. "0,1,2"). Each sublayer becomes its own layer; prefer this over repeated calls when loading several MapServer/FeatureServer sublayers.',
        },
        mode: {
          type: 'string',
          description:
            'Optional explicit mode: auto / feature / dynamic / tile / imagery / imagery-tile / wmts / geojson / csv / wfs / subtype / voxel / 3dtiles / oriented-imagery / wms / vector-tile / ogc-feature.',
        },
        title: { type: 'string', description: 'Optional layer display title.' },
        zoom: { type: 'boolean', description: 'Whether to zoom to the layer extent (default true).' },
        include_values: {
          type: 'boolean',
          description:
            'When true, also query feature count, sample attributes, distinct values for string fields and numeric stats for each added MapServer/FeatureServer layer in the same call. Use when the user also asks for styling/visualization; omit for load-only requests.',
        },
        value_fields: {
          type: 'string',
          description:
            'Optional comma-separated fields for distinct values when include_values is true; defaults to the first five string fields.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['viewId', 'layer', 'message'],
        properties: {
          viewId: { type: 'string' },
          layer: { type: 'object' },
          layers: { type: 'array' },
          created: { type: 'boolean' },
          service: { type: 'object' },
          values: { type: 'object' },
          createdView: { type: 'boolean' },
          viewType: { type: 'string' },
          needsLogin: { type: 'boolean' },
          settingsSection: { type: 'string' },
          portal: { type: 'object' },
          message: { type: 'string' },
        },
      },
      render(_args, value) {
        return toolResultText([value.message]);
      },
    },
    async execute(args = {}, exec) {
      const workspace = workspaceFor(sessionIdOf(exec));
      workspace.init();
      assertEditableActiveView(workspace, '', '添加图层');
      const service = String(args.service || '').trim();
      if (!service) throw new Error('service 不能为空');
      const modeValue = String(args.mode || 'auto').toLowerCase();
      if (!ALLOWED_MODES.has(modeValue)) throw new Error(`不支持的 mode：${modeValue}`);
      const resolved = await resolveServiceRef(config, service, { modeValue });
      const layerIdsArg = String(args.layer_ids ?? '').trim();
      const allLayers = /^all$/i.test(layerIdsArg);
      const listedIds =
        layerIdsArg && !allLayers
          ? layerIdsArg
              .split(',')
              .map((entry) => entry.trim())
              .filter(Boolean)
          : [];
      const singleRawId = parseRawLayerId(args.layer_id);
      const requestedIds = listedIds.length
        ? listedIds
        : singleRawId !== undefined
          ? [singleRawId]
          : [];
      const info = await describeResolved(
        config,
        resolved,
        requestedIds.length === 1 ? requestedIds[0] : undefined,
        modeValue
      );
      const item = resolved.item;
      const profile = resolved.profile;
      const endpoint = info.endpoint;
      const first = info.layers?.[0] || null;
      const targetList = allLayers
        ? (info.layers || []).map((layer) => String(layer.id ?? layer.name ?? ''))
        : requestedIds.length
          ? requestedIds
          : [null];
      const targets = [...new Set(targetList)];
      if (!targets.length) throw new Error('服务没有可加载的图层');
      if (targets.length > 1 && info.specialKind) {
        throw new Error(
          '批量加载 layer_ids / all 仅支持 ArcGIS MapServer / FeatureServer；特殊服务请逐个指定 layer_id'
        );
      }

      const buildSpec = (layerRef) => {
        const rawLayerId = parseRawLayerId(layerRef);
        const titleOverride = targets.length <= 1 ? String(args.title || '').trim() : '';
        let spec;
        let layerSpatialReference = null;
        if (info.specialKind) {
          const kind = modeValue && modeValue !== 'auto' ? modeValue : info.specialKind;
          const requested = rawLayerId ?? parseRawLayerId(item.layerId);
          const layerMeta =
            (info.layers || []).find((layer) => String(layer.id) === String(requested)) ||
            first ||
            null;
          const effectiveId = requested ?? layerMeta?.id ?? null;
          const baseName = info.name || item.title || service;
          const title =
            titleOverride ||
            (info.layers?.length > 1 && layerMeta?.title
              ? `${baseName}/${layerMeta.title}`
              : baseName);
          const specBase = {
            url: info.serviceUrl,
            title,
            kind,
            serviceName: item.id ? item.title || info.serviceUrl : info.serviceUrl,
            ...(effectiveId !== null && effectiveId !== undefined
              ? { layerId: endpoint === 'MapServer' ? Number(effectiveId) || effectiveId : effectiveId }
              : {}),
            ...layerFieldMeta(layerMeta),
          };
          if (kind === 'wmts') {
            const activeId = effectiveId ?? layerMeta?.id ?? info.layers?.[0]?.id ?? null;
            if (activeId !== null && activeId !== undefined) specBase.activeLayer = { id: String(activeId) };
          } else if (kind === 'wms') {
            const layers = requested !== undefined && layerMeta
              ? [layerMeta]
              : info.layers || [];
            specBase.sublayers = layers.map((layer) => ({ name: String(layer.name || layer.id), title: layer.title || layer.name || String(layer.id) }));
          } else if (kind === 'wfs') {
            const featureType = layerMeta?.name || requested || info.layers?.[0]?.name || null;
            if (featureType) specBase.featureType = featureType;
          } else if (kind === 'ogc-feature') {
            const collectionId = layerMeta?.id || requested || info.layers?.[0]?.id || null;
            if (collectionId) specBase.collectionId = String(collectionId);
          }
          spec = specBase;
        } else {
          const requestedNum =
            rawLayerId !== undefined
              ? parseNumericLayerId(rawLayerId)
              : item.layerId ?? serviceUrl.normalizeServiceRef(item.url || '').layerId;
          if (Number.isNaN(requestedNum)) throw new Error('该服务只接受数字图层 id');
          const effectiveLayerId =
            requestedNum !== undefined && requestedNum !== null
              ? requestedNum
              : endpoint === 'MapServer'
                ? null
                : first?.id ?? null;
          const foundMeta =
            (info.layers || []).find((layer) => Number(layer.id) === Number(effectiveLayerId)) ||
            null;
          if (
            rawLayerId !== undefined &&
            rawLayerId !== null &&
            rawLayerId !== '' &&
            effectiveLayerId !== null &&
            effectiveLayerId !== undefined &&
            !foundMeta
          ) {
            throw new Error(`服务里没有 id 为 ${rawLayerId} 的图层`);
          }
          const layerMeta = foundMeta || first || null;
          layerSpatialReference =
            Number(layerMeta?.spatialReference || info.spatialReference) || null;
          const kind = classifyKind(endpoint, effectiveLayerId, layerMeta, modeValue);
          if (modeValue === 'feature' && layerMeta && layerMeta.canBeFeatureLayer === false) {
            throw new Error(`图层 [${effectiveLayerId}] 不是可用 FeatureLayer 加载的要素图层`);
          }
          let url = buildLayerUrl(endpoint, info.serviceUrl, kind, effectiveLayerId);
          let sublayers;
          let sublayerFields;
          if (endpoint === 'MapServer' && effectiveLayerId !== null && kind === 'dynamic') {
            url = info.serviceUrl;
            sublayers = [{ id: effectiveLayerId, title: layerMeta?.name || layerMeta?.title || String(effectiveLayerId) }];
          }
          if (
            endpoint === 'MapServer' &&
            (effectiveLayerId === null || effectiveLayerId === undefined) &&
            Array.isArray(info.layers) &&
            info.layers.length > 1
          ) {
            sublayerFields = sublayerFieldsMeta(info.layers);
          }
          const baseName = info.name || item.title || service;
          const title =
            titleOverride ||
            (endpoint === 'MapServer' && effectiveLayerId === null
              ? baseName
              : `${baseName}/${layerMeta?.name || layerMeta?.alias || effectiveLayerId || 'layer'}`);
          spec = {
            url,
            title,
            kind,
            serviceName: item.id ? item.title || info.serviceUrl : info.serviceUrl,
            ...(effectiveLayerId !== null && effectiveLayerId !== undefined ? { layerId: effectiveLayerId } : {}),
            ...(sublayers ? { sublayers } : {}),
            ...(sublayerFields ? { sublayerFields } : {}),
            ...layerFieldMeta(layerMeta),
          };
        }
        spec.itemId = item.id || '';
        spec.portalId = profile && serviceUrl.shouldUsePortalToken(profile, item) ? profile.id : '';
        if (info.initialExtent && typeof info.initialExtent === 'object') {
          spec.initialExtent = info.initialExtent;
        }
        if (args.zoom === false) spec.zoom = false;
        return { spec, layerSpatialReference };
      };
      const builds = targets.map(buildSpec);
      const primaryBuild = builds[0];
      const primarySpec = primaryBuild.spec;
      const state = workspace.state();
      let viewId = state.activeViewId;
      if (!viewId) throw new Error('当前没有可用视图');
      let view = workspace.getView(viewId);
      if (!view) throw new Error('当前没有可用视图');
      const isSceneService =
        endpoint === 'SceneServer' || primarySpec.kind === '3dtiles';
      const isSceneView =
        view.viewType === 'global-scene' || view.viewType === 'local-scene';
      const serviceSr =
        primaryBuild.layerSpatialReference || Number(info.spatialReference) || null;
      const needsVoxelLocal =
        primarySpec.kind === 'voxel' &&
        (view.viewType !== 'local-scene' ||
          (serviceSr && Number(view.spatialReference) !== serviceSr));
      let createdView = false;
      if (isSceneService && (!isSceneView || needsVoxelLocal)) {
        let viewType = 'global-scene';
        let sr = 3857;
        if (primarySpec.kind === 'voxel' || (serviceSr && ![3857, 102100, 4326, 4490].includes(serviceSr))) {
          viewType = 'local-scene';
          sr = serviceSr || 4326;
        }
        const viewer = config.get().viewer;
        const defaults = resolveNewViewBasemap(viewer, {
          viewType,
          spatialReference: sr,
        });
        const sceneTitle = String(info.name || item.title || '新场景').trim();
        view = workspace.createView({
          title: sceneTitle,
          viewType,
          spatialReference: defaults.spatialReference,
          basemap: defaults.basemap,
          activate: true,
        });
        viewId = view.id;
        createdView = true;
      }
      const results = builds.map(({ spec }) => ({
        spec,
        ...workspace.addLayer(viewId, spec),
      }));
      const primaryResult = results[0];
      const lastResult = results[results.length - 1];
      const revision = lastResult.view?.revision || 0;
      const waitState = beginRuntimeMutation(workspace, viewId, revision);
      focus.notify(sessionIdOf(exec));
      const valuesPromise =
        args.include_values === true
          ? collectAddedLayerValues(
              config,
              workspace,
              viewId,
              results.map((item) => item.layer),
              args.value_fields
            )
          : null;
      const runtimeStatus = await finishRuntimeMutation(workspace, viewId, revision, {
        recent: waitState.recent,
        timeoutMs: 3000,
      });
      const values = valuesPromise ? await valuesPromise : null;
      const outcome = runtimeOutcome(runtimeStatus, revision);
      const autoSceneNote = createdView
        ? `\n检测到三维场景服务，已自动创建${view.viewType === 'local-scene' ? '局部' : '全球'}三维场景「${view.title}」并切换。`
        : '';
      const fieldNotes = results
        .map((item) => {
          const fields = Array.isArray(item.layer.fields) ? item.layer.fields : [];
          const lines = [];
          if (fields.length) {
            lines.push(
              `- 「${item.layer.title}」字段：${fields.slice(0, 60).join(', ')}${
                fields.length > 60 ? ' …' : ''
              }`
            );
          }
          const details = formatFieldDetails(item.layer.fieldTypes, fields, 20);
          if (details && Array.isArray(item.layer.fieldTypes) && item.layer.fieldTypes.length) {
            lines.push(`  字段明细：${details}`);
          }
          const metaBits = [];
          if (item.layer.geometryType) metaBits.push(`几何=${item.layer.geometryType}`);
          if (item.layer.spatialReference) metaBits.push(`SR=${item.layer.spatialReference}`);
          if (item.layer.displayField) metaBits.push(`显示字段=${item.layer.displayField}`);
          if (Number(item.layer.minScale) > 0) metaBits.push(`minScale=${item.layer.minScale}`);
          if (Number(item.layer.maxScale) > 0) metaBits.push(`maxScale=${item.layer.maxScale}`);
          const rendererText = formatRendererSummary(item.layer.defaultRenderer);
          if (rendererText) metaBits.push(`默认渲染=${rendererText}`);
          if (metaBits.length) lines.push(`  ${metaBits.join(' · ')}`);
          if (Array.isArray(item.layer.sublayerFields) && item.layer.sublayerFields.length) {
            const subText = item.layer.sublayerFields
              .slice(0, 10)
              .map(
                (sub) =>
                  `${sub.sublayerId ?? sub.id ?? ''}:${sub.title || ''}${
                    Array.isArray(sub.fields) && sub.fields.length
                      ? `(${sub.fields.slice(0, 8).join(', ')}${
                          sub.fields.length > 8 ? '…' : ''
                        })`
                      : ''
                  }`
              )
              .join('；');
            if (subText) lines.push(`  子图层元数据：${subText}`);
          }
          return lines.join('\n');
        })
        .filter(Boolean);
      const serviceLine = `服务：${info.name || service}（${endpoint}${
        info.spatialReference ? `，SR ${info.spatialReference}` : ''
      }，${info.layerCount ?? targets.length} 个图层${
        info.supportsDynamicLayers !== undefined
          ? `，DynamicLayers=${info.supportsDynamicLayers ? '支持' : '不支持'}`
          : ''
      }）`;
      const valueNotes = values
        ? results
            .map((item) => formatValueSummary(item.layer.title, values[item.layer.id]))
            .filter(Boolean)
        : [];
      const layerSummary =
        (results.length === 1
          ? `已${primaryResult.created ? '添加' : '更新'}图层「${primaryResult.spec.title}」（${primaryResult.spec.kind}）。`
          : `已一次加载 ${results.length} 个图层：${results
              .map((item) => `「${item.spec.title}」`)
              .join('、')}（${primaryResult.spec.kind}）。`) +
        `\n${serviceLine}` +
        (fieldNotes.length ? `\n${fieldNotes.join('\n')}` : '');
      const valuesText = valueNotes.length
        ? `\n属性统计：\n${valueNotes.join('\n')}`
        : '';
      return {
        ok: true,
        viewId,
        layer: primaryResult.layer,
        layers: results.map((item) => item.layer),
        service: serviceSummary(info, resolved),
        ...(values ? { values } : {}),
        created: results.every((item) => item.created),
        createdCount: results.filter((item) => item.created).length,
        createdView,
        viewType: lastResult.view?.viewType || view.viewType,
        view: lastResult.view,
        workspace: workspace.rootDir,
        viewDir: workspace.taskDir(viewId),
        runtimeStatus: toolRuntimeStatus(runtimeStatus),
        runtimeError: outcome.runtimeError,
        runtimeErrors: outcome.errors,
        runtimeApplied: outcome.applied,
        message:
          appendRuntimeNote(
            `${layerSummary}${autoSceneNote}${valuesText}`,
            outcome
          ) +
          '\n提示：如果用户本轮只要求加载服务/图层，到此为止即可，不要自动写 paint.js 或调用 arcgis_write_paint 配图；等用户明确要求可视化/样式/配色后再进入 Draft-first 首版流程。' +
          (values
            ? '\n已同时返回字段元数据与属性统计，可直接一次写完完整 paint.js。'
            : '\n若本轮同时要求可视化，可在调用本工具时传 include_values:true 一次取回计数、样例、唯一值和数值统计，无需再单独调用 arcgis_query_layer（仅加载时不要传）。'),
      };
    },
    presentCall(args) {
      return { card: 'generic', title: '加载 ArcGIS 图层', kind: 'other', rawInput: args };
    },
    isConcurrencySafe() {
      return false;
    },
  };
  const addServiceTool = withPortalLoginFallback(addServiceDefinition, () => ({
    viewId: '',
    layer: {},
    created: false,
    createdView: false,
  }));
  register(addServiceTool, 'dsh-arcgis-services-viewer: add service tool');
  register(
    {
      ...addServiceTool,
      name: TOOL_NAMES.addLayer,
      description:
        'Alias of arcgis_add_service_to_map: accepts the same parameters and adds a service/layer to the active view.',
      presentCall(args) {
        return { card: 'generic', title: '加载 ArcGIS 图层', kind: 'other', rawInput: args };
      },
    },
    'dsh-arcgis-services-viewer: add layer alias tool'
  );

  register(
    {
      name: TOOL_NAMES.listLayers,
      description:
        'List layers in the active or specified view: ids, kinds, URLs, persisted field names, workspace paths and latest runtime status.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          view_id: { type: 'string', description: 'Optional view id; defaults to the active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['viewId', 'layers', 'message'],
          properties: {
            viewId: { type: 'string' },
            layers: { type: 'array' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const state = workspace.state();
        const viewId = String(args.view_id || state.activeViewId || '');
        const view = viewId ? workspace.getView(viewId) : null;
        const viewDir = viewId && workspace.viewExists(viewId) ? workspace.taskDir(viewId) : '';
        const runtimeStatus = viewId && workspace.viewExists(viewId) ? workspace.readRuntimeStatus(viewId) : null;
        const runtimeLayers = Array.isArray(runtimeStatus?.scene?.layers)
          ? runtimeStatus.scene.layers
          : [];
        const layers = view?.readonly && runtimeLayers.length ? runtimeLayers : view?.layers || [];
        focus.notify(sessionIdOf(exec));
        const layerLines = layers.map((layer) => {
          const fields = Array.isArray(layer.fields) && layer.fields.length
            ? `；字段：${layer.fields.join(', ')}`
            : Array.isArray(layer.sublayerFields) && layer.sublayerFields.length
              ? `；子图层字段：${layer.sublayerFields
                  .map((sub) => `${sub.title || sub.sublayerId}(${(sub.fields || []).join(', ')})`)
                  .join('；')}`
              : '；字段：未记录（可用 arcgis_describe_service 查询）';
          return `- ${layer.title}（${layer.kind}，id=${layer.id}${fields}）`;
        });
        const scaleNotices = runtimeStatus?.scene ? sceneScaleNotices(runtimeStatus.scene) : [];
        const runtimeText = runtimeStatus
          ? [
              runtimeStatus.errors?.length
                ? `运行时状态：${runtimeStatus.state} - ${formatRuntimeErrorList(runtimeStatus.errors, runtimeStatus.message)}（revision ${runtimeStatus.revision}）`
                : runtimeStatus.message
                  ? `运行时状态：${runtimeStatus.state} - ${runtimeStatus.message}（revision ${runtimeStatus.revision}）`
                  : '运行时状态：暂无错误记录',
              ...(Array.isArray(runtimeStatus.logs) && runtimeStatus.logs.length
                ? [`最近样式日志：${runtimeStatus.logs.slice(-10).join('；')}`]
                : []),
              ...(scaleNotices.length
                ? [`可见性警告（当前比例尺下不会绘制）：${scaleNotices.join('；')}`]
                : []),
            ].join('\n')
          : '运行时状态：暂无错误记录';
        return {
          viewId,
          viewTitle: view?.title || '',
          workspace: workspace.rootDir,
          viewDir,
          viewJsonPath: viewDir ? path.join(viewDir, 'view.json') : '',
          sceneJsonPath: viewDir ? path.join(viewDir, 'scene.json') : '',
          paintPath: viewId && workspace.viewExists(viewId) ? workspace.paintPath(viewId) : '',
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          layers,
          message: [
            `视图「${view?.title || viewId}」${view?.readonly ? `（只读 Portal ${view.portalItem?.type || '条目'}）` : ''}共 ${layers.length} 个图层：`,
            ...layerLines,
            `工作空间：${workspace.rootDir}${viewDir ? `；视图目录：${viewDir}` : ''}`,
            runtimeText,
            view?.readonly
              ? '只读 Portal 视图不能修改图层、底图、坐标系或样式。'
              : `可视化提示：动态 MapServer 用 ctx.findSublayer(子图层 id/标题) 后 ctx.style(...)；查看属性值和唯一值请调用 ${TOOL_NAMES.queryLayer}，不需要读插件源码或使用 web_fetch。`,
          ].join('\n'),
        };
      },
      presentCall() {
        return { card: 'generic', title: '查看地图图层', kind: 'other' };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: list layers tool'
  );

  register(
    withPortalLoginFallback(
      {
        name: TOOL_NAMES.queryLayer,
        description:
        'Query feature count, sample attributes, field aliases/types, distinct unique values and min/max/avg numeric stats from a MapServer/FeatureServer layer or sublayer. Use this instead of esriRequest, web_fetch or shell; supports ArcGIS layers and sublayers. Prefer include_values:true on arcgis_add_service_to_map when loading and styling in the same request.',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            layer: {
              type: 'string',
              description: 'Layer id, key, title or URL. Optional when the view has only one layer.',
            },
            sublayer: {
              type: 'string',
              description:
                'MapServer sublayer id/title/name, e.g. "0" or a sublayer title. Required for multi-sublayer MapServer services.',
            },
            where: { type: 'string', description: 'Optional SQL where clause. Default 1=1.' },
            fields: {
              type: 'string',
              description: 'Optional comma-separated fields to include in sample features. Default all fields.',
            },
            limit: {
              type: 'number',
              description: 'Number of sample features to return, 1-100. Default 20.',
            },
            unique_fields: {
              type: 'string',
              description:
                'Optional comma-separated fields to query distinct values for. Default string fields (up to 5).',
            },
            view_id: { type: 'string', description: 'Optional view id; defaults to the active view.' },
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: true,
            required: ['ok', 'features', 'uniqueValues', 'message'],
            properties: {
              ok: { type: 'boolean' },
              layer: { type: 'object' },
              sublayer: { type: 'object' },
              fields: { type: 'array' },
              fieldTypes: { type: 'array' },
              features: { type: 'array' },
              uniqueValues: { type: 'object' },
              uniqueTruncated: { type: 'object' },
              numericStats: { type: 'object' },
              message: { type: 'string' },
              needsLogin: { type: 'boolean' },
              settingsSection: { type: 'string' },
              portal: { type: 'object' },
            },
          },
          render(_args, value) {
            return toolResultText([value.message]);
          },
        },
        async execute(args = {}, exec) {
          const workspace = workspaceFor(sessionIdOf(exec));
          workspace.init();
          const state = workspace.state();
          const viewId = String(args.view_id || state.activeViewId || '');
          if (!viewId || !workspace.viewExists(viewId)) throw new Error('当前没有可用视图');
          const view = workspace.getView(viewId);
          if (!view) throw new Error('当前没有可用视图');
          let queryView = view;
          if (view.readonly && !(view.layers?.length)) {
            const runtimeStatus = workspace.readRuntimeStatus(viewId);
            const runtimeLayers = Array.isArray(runtimeStatus?.scene?.layers)
              ? runtimeStatus.scene.layers
              : [];
            if (runtimeLayers.length) queryView = { ...view, layers: runtimeLayers };
          }
          try {
            const result = await queryLayerAttributes(config, queryView, args);
            focus.notify(sessionIdOf(exec));
            return { ...result, viewId };
          } catch (err) {
            if (
              err &&
              /token|498|499|401|403|未登录|登录|权限/i.test(String(err?.message || err))
            ) {
              const rawProfile = config.activePortal();
              throw new PortalLoginRequiredError({
                configured: Boolean(rawProfile),
                profile: rawProfile,
                reason: err?.message || '查询受保护图层需要登录 Portal',
              });
            }
            throw err;
          }
        },
        presentCall(args) {
          return { card: 'generic', title: '查询图层属性', kind: 'other', rawInput: args };
        },
        isConcurrencySafe() {
          return true;
        },
      },
      () => ({ count: 0, features: [], uniqueValues: {} })
    ),
    'dsh-arcgis-services-viewer: query layer attributes tool'
  );

  register(
    {
      name: TOOL_NAMES.getViewInfo,
      description:
        'Use first for styling/debugging: workspace/view paths, view metadata, layers and fields, view files, paint.js source, latest runtime status/error and live scene snapshot (renderer, labels, visibility, definitionExpression). Do not use shell/glob to find these files.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          view_id: { type: 'string', description: 'Optional view id; defaults to the active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['ok', 'viewId', 'workspace', 'viewDir', 'layers', 'message'],
          properties: {
            ok: { type: 'boolean' },
            viewId: { type: 'string' },
            readonly: { type: 'boolean' },
            portalItem: { type: 'object' },
            workspace: { type: 'string' },
            viewDir: { type: 'string' },
            paths: { type: 'object' },
            view: { type: 'object' },
            layers: { type: 'array' },
            files: { type: 'array' },
            paintCode: { type: 'string' },
            runtimeStatus: { type: 'object' },
            runtimeScene: { type: 'object' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const state = workspace.state();
        const viewId = String(args.view_id || state.activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('当前没有可用视图');
        const view = workspace.getView(viewId);
        const viewDir = workspace.taskDir(viewId);
        const paths = {
          workspace: workspace.rootDir,
          viewDir,
          viewJson: path.join(viewDir, 'view.json'),
          sceneJson: path.join(viewDir, 'scene.json'),
          paint: workspace.paintPath(viewId),
          outputs: workspace.outputsDir(viewId),
        };
        const files = workspace.listViewFiles(viewId);
        const paintCode = workspace.readPaint(viewId);
        const runtimeStatus = workspace.readRuntimeStatus(viewId);
        const runtimeLayers = Array.isArray(runtimeStatus?.scene?.layers)
          ? runtimeStatus.scene.layers
          : [];
        const layers =
          view?.readonly && runtimeLayers.length
            ? runtimeLayers
            : Array.isArray(view?.layers)
              ? view.layers
              : [];
        const lines = [
          `视图「${view?.title || viewId}」（${view?.viewType || 'map'}，id=${viewId}）${
            view?.readonly ? `【只读 Portal ${view?.portalItem?.type || '条目'}】` : ''
          }`,
          ...(view?.readonly
            ? [
                `Portal 条目：${view?.portalItem?.title || view?.title || ''}（${view?.portalItem?.type || ''}，id=${view?.portalItem?.itemId || ''}）`,
                ...(view?.portalItem?.url ? [`Portal 链接：${view.portalItem.url}`] : []),
                '只读视图：图层、底图、坐标系和 paint.js 均不可修改；需要编辑请新建可编辑视图后重新加载数据。',
              ]
            : []),
          `工作空间：${workspace.rootDir}`,
          `视图目录：${viewDir}`,
          `文件：view.json（元数据）、scene.json（图层/底图）、src/paint.js（样式）、outputs/（输出）`,
          layers.length ? `图层（${layers.length}）：` : '图层：无',
        ];
        for (const layer of layers) {
          lines.push(`- ${layer.title || layer.id}（${layer.kind || 'dynamic'}，id=${layer.id}）`);
          lines.push(
            Array.isArray(layer.fields) && layer.fields.length
              ? `  字段：${layer.fields.join(', ')}`
              : '  字段：未记录（可用 arcgis_describe_service 或运行时 ctx.fieldsOf 查询）'
          );
          if (Array.isArray(layer.fieldTypes) && layer.fieldTypes.length) {
            const fieldDetails = formatFieldDetails(
              layer.fieldTypes,
              Array.isArray(layer.fields) ? layer.fields : [],
              20
            );
            if (fieldDetails) lines.push(`  字段明细：${fieldDetails}`);
          }
          if (Array.isArray(layer.sublayerFields) && layer.sublayerFields.length) {
            lines.push(
              `  子图层字段：${layer.sublayerFields
                .map(
                  (sub) =>
                    `${sub.title || sub.sublayerId}${sub.fields?.length ? `(${sub.fields.join(', ')})` : ''}`
                )
                .join('；')}`
            );
          }
          if (layer.url) lines.push(`  URL：${layer.url}`);
        }
        if (runtimeStatus) {
          const runtimeDetail = runtimeStatus.errors?.length
            ? formatRuntimeErrorList(runtimeStatus.errors, runtimeStatus.message)
            : runtimeStatus.message;
          lines.push(
            `运行时状态：${runtimeStatus.state}${
              runtimeDetail ? ` - ${runtimeDetail}` : ''
            }（revision ${runtimeStatus.revision}，${runtimeStatus.updatedAt || '未知时间'}）`
          );
          if (Array.isArray(runtimeStatus.logs) && runtimeStatus.logs.length) {
            lines.push(`最近样式日志：${runtimeStatus.logs.slice(-10).join('；')}`);
          }
          const runtimeSnapshot = formatSceneSnapshot(runtimeStatus.scene);
          if (runtimeSnapshot) {
            lines.push(`当前场景快照（运行时实时状态）：\n${runtimeSnapshot}`);
          }
        } else {
          lines.push('运行时状态：暂无记录（工作台尚未加载该视图或尚未回传状态）');
        }
        lines.push(
          view?.readonly
            ? `只读 Portal 视图不能写入 paint.js、文件、图层、底图或坐标系；可以查看场景快照、切换视图、打印出图。需要编辑时请用 ${TOOL_NAMES.createView} 新建视图后重新加载数据。`
            : `提示：请使用 arcgis_* 工具读写视图，不需要用 shell/glob 查找这些文件；属性值/唯一值用 ${TOOL_NAMES.queryLayer} 查询，不需要读插件源码或 web_fetch。可视化时动态 MapServer 用 ctx.findSublayer(子图层 id/标题) 后 ctx.style(...)，ctx.style 优先传普通 JSON 对象；需要导入 @arcgis/core 类时用 ${TOOL_NAMES.findClass} 查模块路径，不要搜索 node_modules 或 runtime/core.js；标注直接使用 labelingInfo，不要用 geometryEngine 手工计算标注点。调试时用 ctx.log(...) 或 console.log(...) 输出诊断，不需要 throw Error。Draft-first：首版直接让用户查看，不要主动调用 ${TOOL_NAMES.printView} 自检；仅在用户要求出图/导出/预览，或用户反馈后的调整轮次需要视觉诊断时按规则使用。`
        );
        const result = {
          ok: true,
          viewId,
          readonly: Boolean(view?.readonly),
          workspace: workspace.rootDir,
          viewDir,
          paths,
          view,
          layers,
          files,
          paintCode,
          message: lines.join('\n'),
        };
        // 可选对象字段只在有值时返回，避免 null 与输出 schema 的 object 冲突。
        if (view?.portalItem) result.portalItem = view.portalItem;
        if (runtimeStatus) {
          result.runtimeStatus = toolRuntimeStatus(runtimeStatus);
          if (runtimeStatus.scene) result.runtimeScene = runtimeStatus.scene;
        }
        return result;
      },
      presentCall(args) {
        return { card: 'generic', title: '查看视图工作空间信息', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: get view info tool'
  );

  register(
    {
      name: TOOL_NAMES.removeLayer,
      description:
        'Remove a layer from the active view (or a specified view) by layer id, key, title or service URL. This updates the persisted scene and workbench runtime; use it instead of map.remove() in paint.js, which only changes styling.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['layer'],
        properties: {
          layer: {
            type: 'string',
            description: 'Layer id, key, title or service URL to remove. Titles are matched case-insensitively; ambiguous matches are rejected.',
          },
          view_id: { type: 'string', description: 'Optional view id; defaults to the active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['ok', 'viewId', 'removed', 'message'],
          properties: {
            ok: { type: 'boolean' },
            viewId: { type: 'string' },
            removed: { type: 'string' },
            message: { type: 'string' },
            layers: { type: 'array' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const state = workspace.state();
        const viewId = String(args.view_id || state.activeViewId || '');
        const view = viewId ? workspace.getView(viewId) : null;
        if (!view) throw new Error('当前没有可用视图');
        workspace.assertEditableView(viewId, '移除图层');
        const target = String(args.layer || '').trim();
        if (!target) throw new Error('请提供要移除的图层 id、key、标题或 URL');
        const layers = Array.isArray(view.layers) ? view.layers : [];
        if (!layers.length) throw new Error(`视图「${view.title || viewId}」没有图层可移除`);
        const lower = target.toLowerCase();
        const exact = layers.find(
          (layer) =>
            String(layer.id || '').toLowerCase() === lower ||
            String(layer.key || '').toLowerCase() === lower ||
            String(layer.url || '').toLowerCase() === lower ||
            String(layer.title || '').toLowerCase() === lower
        );
        let hit = exact;
        if (!hit) {
          const partial = layers.filter(
            (layer) =>
              String(layer.title || '').toLowerCase().includes(lower) ||
              String(layer.url || '').toLowerCase().includes(lower)
          );
          if (partial.length > 1) {
            throw new Error(
              `匹配到多个图层：${partial.map((layer) => `${layer.title}（${layer.id}）`).join('、')}，请使用图层 id 或 URL 精确指定`
            );
          }
          hit = partial[0];
        }
        if (!hit) {
          throw new Error(
            `找不到图层「${target}」。当前图层：${layers
              .map((layer) => `${layer.title || layer.id}（${layer.id}）`)
              .join('、')}`
          );
        }
        const result = workspace.removeLayer(viewId, hit.id);
        const revision = result.view?.revision || 0;
        const waitState = beginRuntimeMutation(workspace, viewId, revision);
        focus.notify(sessionIdOf(exec));
        const runtimeStatus = await finishRuntimeMutation(workspace, viewId, revision, {
          recent: waitState.recent,
          timeoutMs: 3000,
        });
        const outcome = runtimeOutcome(runtimeStatus, revision);
        const remaining = result.view?.layers || [];
        return {
          ok: true,
          viewId,
          removed: hit.id,
          removedTitle: hit.title || hit.id,
          view: result.view,
          layers: remaining,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          runtimeError: outcome.runtimeError,
          runtimeErrors: outcome.errors,
          runtimeApplied: outcome.applied,
          message: appendRuntimeNote(
            `已移除图层「${hit.title || hit.id}」。当前视图还剩 ${remaining.length} 个图层${
              remaining.length
                ? `：${remaining.map((layer) => layer.title || layer.id).join('、')}`
                : ''
            }。`,
            outcome
          ),
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '移除图层', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: remove layer tool'
  );

  register(
    {
      name: TOOL_NAMES.listBasemaps,
      description: 'List available basemaps: Tianditu variants, active Portal basemaps (when logged in) and no-basemap.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['basemaps', 'message'],
          properties: { basemaps: { type: 'array' }, message: { type: 'string' } },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute() {
        const basemaps = TIANDITU_ORDER.map((id) => ({ ...TIANDITU_BASEMAPS[id] }));
        const profile = activePortalProfile(config);
        if (profile) {
          try {
            const list = await portal.basemaps(profile, { timeoutMs: 3000 });
            for (const item of list || []) {
              basemaps.push({
                id: item.id,
                title: item.title || item.id,
                spatialReference: item.spatialReference ?? null,
                kind: 'portal',
                labelsSupported: Array.isArray(item.referenceLayers) && item.referenceLayers.length > 0,
                preferred: false,
              });
            }
          } catch {
            /* Portal basemaps are optional */
          }
        }
        basemaps.push({ id: 'none', title: '无底图', spatialReference: null, kind: 'none' });
        return {
          basemaps,
          message: `可用底图：${basemaps.map((item) => `${item.title}（${item.id}）`).join('、')}`,
        };
      },
      presentCall() {
        return { card: 'generic', title: '查看底图列表', kind: 'other' };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: list basemaps tool'
  );

  register(
    {
      name: TOOL_NAMES.setBasemap,
      description:
        'Switch the active view basemap by id/title from arcgis_list_basemaps or "none". Prefer Tianditu unless the user names a Portal basemap. labels:false hides labels; omit to keep current. A spatial-reference mismatch updates the view SR and rebuilds the runtime (global scene: 3857 only).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['basemap'],
        properties: {
          basemap: { type: 'string', description: 'Basemap id or title, e.g. tianditu-img-w, 天地图-影像（球面墨卡托）, or none.' },
          labels: { type: 'boolean', description: 'Whether to show labels on Tianditu basemaps. Default true.' },
          view_id: { type: 'string', description: 'Optional view id; defaults to active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['viewId', 'basemap', 'message'],
          properties: {
            viewId: { type: 'string' },
            basemap: { type: 'object' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const ref = String(args.basemap || 'none').trim();
        const viewId = String(args.view_id || workspace.state().activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('当前没有可用视图');
        workspace.assertEditableView(viewId, '切换底图');
        const current = workspace.getView(viewId);
        if (!current) throw new Error('当前没有可用视图');
        const currentHasBasemap = Boolean(
          current.basemap && current.basemap.kind !== 'none' && current.basemap.id !== 'none'
        );
        const labels =
          args.labels === undefined
            ? currentHasBasemap
              ? current.basemap.labels !== false
              : true
            : args.labels !== false;
        const lower = ref.toLowerCase();
        let basemap = null;
        for (const id of TIANDITU_ORDER) {
          const item = TIANDITU_BASEMAPS[id];
          if (id === lower || item.title.toLowerCase() === lower || id === ref) {
            basemap = basemapDefinition(id, { labels });
            break;
          }
        }
        if (!basemap && (lower === 'none' || lower === '无底图')) {
          basemap = basemapDefinition('none');
        }
        if (!basemap) {
          const profile = activePortalProfile(config);
          if (profile) {
            try {
              const list = await portal.basemaps(profile, { timeoutMs: 3000 });
              const hit = (list || []).find(
                (item) =>
                  String(item.id).toLowerCase() === lower ||
                  String(item.title || '').toLowerCase() === lower
              );
              if (hit) {
                basemap = {
                  id: hit.id,
                  kind: 'portal',
                  title: hit.title || hit.id,
                  spatialReference: hit.spatialReference ?? null,
                  baseMapLayers: hit.baseMapLayers || [],
                  referenceLayers: hit.referenceLayers || [],
                  labels,
                };
              }
            } catch {
              /* ignore portal lookup failure */
            }
          }
        }
        if (!basemap) throw new Error(`不支持的底图：${ref}`);
        const srInfo = resolveBasemapSpatialReference(current, basemap);
        const view = workspace.setBasemap(
          viewId,
          basemap,
          srInfo.changed ? { spatialReference: srInfo.targetSr } : {}
        );
        const revision = view?.revision || 0;
        const waitState = beginRuntimeMutation(workspace, viewId, revision);
        focus.notify(sessionIdOf(exec));
        const runtimeStatus = await finishRuntimeMutation(workspace, viewId, revision, {
          recent: waitState.recent,
          timeoutMs: 2200,
        });
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          viewId,
          basemap,
          rebuilt: srInfo.changed,
          spatialReference: srInfo.targetSr,
          view,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          runtimeError: outcome.runtimeError,
          runtimeErrors: outcome.errors,
          runtimeApplied: outcome.applied,
          message: appendRuntimeNote(
            `已切换底图为：${basemap.title || basemap.id}${srInfo.changed ? `，并将视图坐标系调整为 EPSG:${srInfo.targetSr}` : ''}。`,
            outcome
          ),
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '切换底图', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: set basemap tool'
  );

  register(
    {
      name: TOOL_NAMES.listViews,
      description:
        'List all views in the current DSH session workspace with id, title, view type, spatial reference, active flag and layer count. Call this before arcgis_switch_view or when the user asks to compare/manage multiple views.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['views', 'activeViewId', 'message'],
          properties: {
            views: { type: 'array' },
            activeViewId: { type: 'string' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(_args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const state = workspace.state();
        const views = (state.views || []).map((view) => ({
          ...view,
          active: view.id === state.activeViewId,
        }));
        return {
          views,
          activeViewId: state.activeViewId,
          message: views.length
            ? `当前会话共 ${views.length} 个视图：\n${views
                .map(
                  (view) =>
                    `- [${view.id}] ${view.title}（${view.viewType}，${view.layerCount} 个图层${
                      view.readonly ? `，只读 Portal ${view.portalItem?.type || '条目'}` : ''
                    }${view.active ? '，当前视图' : ''}）`
                )
                .join('\n')}`
            : '当前会话没有视图。',
        };
      },
      presentCall() {
        return { card: 'generic', title: '列出会话视图', kind: 'other' };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: list views tool'
  );

  register(
    {
      name: TOOL_NAMES.createView,
      description:
        'Create and activate a blank map or 3D scene view. Only create one when the user asks for comparison, alternatives, different regions or 2D/3D contrast; keep normal layer/style/basemap work in the current view. New views do not copy layers/paint.js. view_type: map/global-scene/local-scene; global scene supports 3857 only.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', description: 'View name.' },
          view_type: { type: 'string', description: 'map (2D) / global-scene (3D global) / local-scene (3D local). Default map.' },
          spatial_reference: { type: 'string', description: 'Optional WKID string, e.g. "4490", "4326", "3857", or "auto".' },
          activate: { type: 'boolean', description: 'Activate the new view. Default true.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['view', 'message'],
          properties: { view: { type: 'object' }, message: { type: 'string' } },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const viewType = ['map', 'global-scene', 'local-scene'].includes(String(args.view_type || 'map'))
          ? String(args.view_type || 'map')
          : 'map';
        let sr = null;
        if (args.spatial_reference && String(args.spatial_reference).toLowerCase() !== 'auto') {
          const num = Number(args.spatial_reference);
          if (!Number.isFinite(num) || num <= 0) throw new Error('spatial_reference 必须是正整数 WKID 或 auto');
          sr = num;
        }
        if (viewType === 'global-scene') {
          if (sr && sr !== 3857) throw new Error('全球场景固定 Web Mercator（3857）；需要其它坐标系请新建局部场景');
          sr = 3857;
        }
        const viewer = config.get().viewer;
        const defaults = resolveNewViewBasemap(viewer, {
          viewType,
          spatialReference: sr,
        });
        const view = workspace.createView({
          title: String(args.name || '').trim() || '新视图',
          viewType,
          spatialReference: defaults.spatialReference,
          basemap: defaults.basemap,
          activate: args.activate !== false,
        });
        const revision = view?.revision || 0;
        const waitState =
          args.activate !== false
            ? beginRuntimeMutation(workspace, view.id, revision)
            : null;
        focus.notify(sessionIdOf(exec));
        const runtimeStatus = waitState
          ? await finishRuntimeMutation(workspace, view.id, revision, {
              recent: waitState.recent,
              timeoutMs: 3000,
            })
          : workspace.readRuntimeStatus(view.id);
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          view,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(view.id),
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          runtimeError: outcome.runtimeError,
          runtimeErrors: outcome.errors,
          runtimeApplied: outcome.applied,
          message:
            args.activate !== false
              ? appendRuntimeNote(
                  `已创建视图「${view.title}」（${viewType}${view.spatialReference ? ` · EPSG:${view.spatialReference}` : ''}）。`,
                  outcome
                )
              : `已创建视图「${view.title}」（${viewType}${view.spatialReference ? ` · EPSG:${view.spatialReference}` : ''}），未切换为当前视图。`,
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '新建视图', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: create view tool'
  );

  register(
    {
      name: TOOL_NAMES.switchView,
      description:
        'Switch the active ArcGIS workbench view by id or title. After switching, state the current view name in the reply and continue styling that view.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['view'],
        properties: {
          view: { type: 'string', description: 'View id or title.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['view', 'message'],
          properties: { view: { type: 'object' }, message: { type: 'string' } },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const ref = String(args.view || '').trim().toLowerCase();
        if (!ref) throw new Error('请提供视图 id 或名称');
        const views = workspace.listViews();
        const hit =
          views.find((item) => item.id.toLowerCase() === ref) ||
          views.find((item) => item.title.toLowerCase() === ref) ||
          views.find((item) => item.title.toLowerCase().includes(ref));
        if (!hit) throw new Error(`找不到视图：${args.view}`);
        workspace.setActiveView(hit.id);
        const view = workspace.getView(hit.id);
        const revision = view?.revision || 0;
        const waitState = beginRuntimeMutation(workspace, hit.id, revision);
        focus.notify(sessionIdOf(exec));
        const runtimeStatus = await finishRuntimeMutation(workspace, hit.id, revision, {
          recent: waitState.recent,
          timeoutMs: 3000,
        });
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          view,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(hit.id),
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          runtimeError: outcome.runtimeError,
          runtimeErrors: outcome.errors,
          runtimeApplied: outcome.applied,
          message: appendRuntimeNote(`已切换到视图「${view.title}」。`, outcome),
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '切换视图', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: switch view tool'
  );

  register(
    {
      name: TOOL_NAMES.writePaint,
      description:
        'Write src/paint.js and apply it in the workbench runtime. Visualize the ArcGIS map layers themselves: default to renderer, labelingInfo, definitionExpression, opacity, visibility and standard map styling; do not add title/legend cards, decorative backgrounds, large CSS blocks or unrelated DOM unless the user explicitly requests them. You may hand-write any @arcgis/core classes, renderer/labeling JSON and supporting modules; ctx.styleCategorical / ctx.styleChoropleth / ctx.labelBy are optional conveniences for repetitive pieces, not fixed visual templates. Also available: ctx.layer(), ctx.findSublayer(), ctx.style(), ctx.describe(), ctx.log(), ctx.scene(), ctx.view, ctx.map. Use arcgis_find_class for @arcgis/core import paths. Write the complete design in a single call (map styling only by default); do not split unless the user explicitly asks. Returns runtime status, logs/errors and live scene snapshot (renderer, labeling count, labelsVisible, definitionExpression) so you can verify without screenshots. Deliver the first draft as soon as the snapshot is clean; do not self-review with screenshots or keep rewriting. Use only for styling/visualization or style adjustment; never auto-style after a load-only request.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['code'],
        properties: {
          code: { type: 'string', description: 'Full ESM source code of src/paint.js exporting paint(ctx).' },
          view_id: { type: 'string', description: 'Optional view id; defaults to active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['viewId', 'message'],
          properties: { viewId: { type: 'string' }, message: { type: 'string' } },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const viewId = String(args.view_id || workspace.state().activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('当前没有可用视图');
        workspace.assertEditableView(viewId, '修改样式');
        const result = workspace.writePaint(viewId, args.code || '');
        viteRuntime.notifyChange(workspace.taskDir(viewId), 'src/paint.js');
        const revision = result.view?.revision || 0;
        workspace.setRuntimeStatus(viewId, { state: 'pending', revision, message: '', errors: [] });
        focus.notify(sessionIdOf(exec));
        const runtimeStatus = await waitForRuntimeStatus(workspace, viewId, revision, 3500);
        const outcome = runtimeOutcome(runtimeStatus, revision);
        const logs = Array.isArray(runtimeStatus?.logs) ? runtimeStatus.logs : [];
        const logText = logs.length ? `\n样式日志：\n${logs.join('\n')}` : '';
        const snapshot = outcome.applied ? formatSceneSnapshot(outcome.relevant?.scene) : '';
        const snapshotText = snapshot ? `\n当前场景快照：\n${snapshot}` : '';
        const scaleWarning = outcome.applied ? scaleWarningSentence(outcome.relevant?.scene) : '';
        const message =
          (outcome.runtimeError
            ? `已写入视图「${result.view.title}」的 src/paint.js，但运行时报告错误：${outcome.runtimeError}`
            : outcome.applied
              ? `已写入视图「${result.view.title}」的 src/paint.js，运行时已应用样式。${scaleWarning}${snapshotText}\n提示：如果这是响应用户本轮需求的首版且以上快照没有客观错误，请直接让用户在右侧查看并等待反馈，不要主动调用 ${TOOL_NAMES.printView} 自检或继续改写。`
              : `已写入视图「${result.view.title}」的 src/paint.js。工作台尚未回传应用结果（可能未打开或仍在加载），可调用 ${TOOL_NAMES.getViewInfo} 查看运行时状态和错误。`) +
          logText;
        return {
          ok: true,
          viewId,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          paintPath: workspace.paintPath(viewId),
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          runtimeScene: outcome.relevant?.scene || null,
          runtimeError: outcome.runtimeError,
          runtimeErrors: outcome.errors,
          runtimeApplied: outcome.applied,
          logs,
          message,
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '更新 paint.js 样式', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: write paint tool'
  );

  register(
    {
      name: TOOL_NAMES.writeViewFile,
      description:
        'Write a supporting file under src/ or assets/ (helper ESM/JSON/GeoJSON/base64 images). paint.js can import helper modules; assets use ctx.workspaceUrl("assets/..."). Changes reload paint.js and return runtime status plus scene snapshot. Do not write runtime/.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['path', 'content'],
        properties: {
          path: {
            type: 'string',
            description: 'Path relative to the view workspace, must start with src/ or assets/, e.g. src/helpers.js or assets/icon.png.',
          },
          content: { type: 'string', description: 'File content. Text by default, or base64 when encoding is base64.' },
          encoding: { type: 'string', description: 'utf8 (default) or base64 (binary assets).' },
          view_id: { type: 'string', description: 'Optional view id; defaults to active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['ok', 'viewId', 'path', 'message'],
          properties: {
            ok: { type: 'boolean' },
            viewId: { type: 'string' },
            path: { type: 'string' },
            size: { type: 'number' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const viewId = String(args.view_id || workspace.state().activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('当前没有可用视图');
        workspace.assertEditableView(viewId, '写入视图文件');
        const filePath = String(args.path || '').trim();
        if (!filePath) throw new Error('path 不能为空');
        const encoding = String(args.encoding || 'utf8').toLowerCase() === 'base64' ? 'base64' : 'utf8';
        const result = workspace.writeViewFile(viewId, filePath, args.content ?? '', { encoding });
        viteRuntime.notifyChange(workspace.taskDir(viewId), reloadTargetForWrite(result.path));
        const revision = result.view?.revision || 0;
        const waitState = beginRuntimeMutation(workspace, viewId, revision);
        focus.notify(sessionIdOf(exec));
        const runtimeStatus = await finishRuntimeMutation(workspace, viewId, revision, {
          recent: waitState.recent,
          timeoutMs: 3000,
        });
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          viewId,
          path: result.path,
          size: result.size,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          runtimeStatus: toolRuntimeStatus(runtimeStatus),
          runtimeError: outcome.runtimeError,
          runtimeErrors: outcome.errors,
          runtimeApplied: outcome.applied,
          message: appendRuntimeNote(
            `已写入视图文件 ${result.path}（${result.size} 字节），样式代码将自动重新加载。`,
            outcome
          ),
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '写入视图文件', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: write view file tool'
  );

  register(
    {
      name: TOOL_NAMES.listViewFiles,
      description: 'List supporting files under a view workspace src/ and assets/ directories.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          view_id: { type: 'string', description: 'Optional view id; defaults to active view.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['viewId', 'files', 'message'],
          properties: {
            viewId: { type: 'string' },
            files: { type: 'array' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const workspace = workspaceFor(sessionIdOf(exec));
        workspace.init();
        const viewId = String(args.view_id || workspace.state().activeViewId || '');
        if (!viewId || !workspace.viewExists(viewId)) throw new Error('当前没有可用视图');
        const files = workspace.listViewFiles(viewId);
        return {
          viewId,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          files,
          message: files.length
            ? `工作空间：${workspace.rootDir}\n视图文件：${files.map((file) => `${file.path}（${file.size} 字节）`).join('、')}`
            : `工作空间：${workspace.rootDir}\n视图工作空间里还没有 src/ 或 assets/ 文件。`,
        };
      },
      presentCall() {
        return { card: 'generic', title: '列出视图文件', kind: 'other' };
      },
      isConcurrencySafe() {
        return true;
      },
    },
    'dsh-arcgis-services-viewer: list view files tool'
  );

  register(
    {
      name: TOOL_NAMES.printView,
      description:
        'Export the active view as PNG/JPG/image PDF via quick screenshot. Call only when the user explicitly asks to print/export/download/preview, or in a revision round when visual feedback truly needs one diagnostic screenshot. Never call it to self-review the first draft and never use it to verify style application (use the scene snapshot from arcgis_write_paint instead). Opens the workbench, saves under outputs and auto-downloads once. Layout/print-service output is disabled.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          format: { type: 'string', description: 'Output format: png / jpg / pdf. Default png.' },
          title: { type: 'string', description: 'Print title.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          required: ['ok', 'message'],
          properties: {
            ok: { type: 'boolean' },
            output: { type: 'object' },
            message: { type: 'string' },
          },
        },
        render(_args, value) {
          return toolResultText([value.message]);
        },
      },
      async execute(args = {}, exec) {
        const sessionId = sessionIdOf(exec);
        const workspace = workspaceFor(sessionId);
        workspace.init();
        const state = workspace.state();
        const viewId = state.activeViewId;
        if (!viewId) throw new Error('当前没有可用视图');
        const view = workspace.getView(viewId);
        const mode = String(args.mode || 'quick').toLowerCase();
        if (mode === 'layout') {
          throw new Error('排版出图暂未启用，请使用快速出图（quick）');
        }
        const format = String(args.format || 'png').toLowerCase();
        if (!['png', 'jpg', 'pdf'].includes(format)) {
          throw new Error('format 只支持 png / jpg / pdf');
        }
        const job = jobs.create(
          'print',
          {
            viewId,
            mode: 'quick',
            format,
            title: String(args.title || view.title || ''),
          },
          sessionId
        );
        const completed = await jobs.wait(job.id, 120_000);
        const output = completed.result?.output;
        return {
          ok: true,
          output: output || null,
          message: output
            ? `已生成 ${output.name}（${Math.round((output.size || 0) / 1024)} KB），保存在 ${output.path || '视图 outputs 目录'}。可用 read 工具查看该图片检查视觉效果。`
            : '打印已完成。',
        };
      },
      presentCall(args) {
        return { card: 'generic', title: '打印出图', kind: 'other', rawInput: args };
      },
      isConcurrencySafe() {
        return false;
      },
    },
    'dsh-arcgis-services-viewer: print tool'
  );

  ctx.inject(['systemPrompt'], (scope) => {
    scope.effect(
      () =>
        scope.systemPrompt.section({
          name: 'dsh-arcgis-services-viewer:guide',
          order: 3200,
          text: ARCGIS_VIEWER_PROMPT,
          retirement: 'ArcGIS 服务查看器工作台的使用说明已不再适用。',
        }),
      'dsh-arcgis-services-viewer: system prompt'
    );
  });

  ctx.inject(['webServer'], (scope) => {
    const handler = createApiHandler({
      workspace: scopes.defaultWorkspace(),
      workspaceFor,
      config,
      viteRuntime,
      jobs,
      focus,
    });
    viteRuntime.apiHandler = handler;
    const disposeRoute = scope.webServer.register({
      kind: 'prefix',
      path: API_PREFIX,
      handler,
    });
    scope.effect(
      () => () => {
        if (typeof disposeRoute === 'function') disposeRoute();
        viteRuntime.stop().catch(() => {});
      },
      'dsh-arcgis-services-viewer: HTTP API and static runtime'
    );
  });
}
