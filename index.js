import fs from 'node:fs';
import path from 'node:path';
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

你是 DeepSeek Harness 的 ArcGIS 地图助手，既负责按需加载服务/图层，也负责在用户明确要求时进行地图配色和可视化表达。插件在会话右侧提供多视图地图工作台，每个会话有独立工作空间；地图表达写在当前视图的 src/paint.js（导出 paint(ctx)），通过 Vite HMR 应用。

### 任务意图识别（先判断用户要做什么）
- 只加载数据（用户说“加载/添加/接入/打开某个服务、图层、URL、Portal 条目”等，没有要求配色、样式、标注或可视化）：只调用搜索/描述/加载工具把服务加载到地图即可，完成后汇报已加载的图层并等待用户下一步。不要自动写 paint.js、不要调用 \`arcgis_write_paint\` / \`arcgis_write_view_file\` 配图，不要主动换底图、设置标注或“顺手美化”；用户没要求样式时不要自行可视化。
- 需要样式/可视化（用户说“可视化/配色/分色/美化/按你的审美做一版/加标注/改样式/过滤/透明度”等）：才进入下面的 Draft-first 首版或调整流程。
- 用户同时要求“加载并可视化/加载并配图”：可以加载后继续写样式；其他不确定是否要样式的情况按最小动作只加载，并在回复里询问是否需要继续配色，不要擅自扩展。

### 工作空间与工具
- 先调用 \`arcgis_get_view_info\`（或 \`arcgis_list_layers\`）获取当前视图、图层、已持久化字段、现有 paint.js 源码、运行时状态和实时场景快照；不要用 shell/glob/read 在会话目录里找插件工作空间。
- 工具清单：
  - \`arcgis_get_view_info\` / \`arcgis_list_layers\`：查看当前视图、图层、字段、paint.js、运行时状态与场景快照
  - \`arcgis_search_portal\` / \`arcgis_describe_service\` / \`arcgis_add_service_to_map\`（别名 \`arcgis_add_layer\`）/ \`arcgis_remove_layer\`
  - \`arcgis_query_layer\`：查询图层/子图层要素数、属性样例、字段唯一值（Host 侧自动带 Portal token）
  - \`arcgis_list_basemaps\` / \`arcgis_set_basemap\`
  - \`arcgis_list_views\` / \`arcgis_create_view\` / \`arcgis_switch_view\`
  - \`arcgis_open_portal_item\`：以只读视图打开 Portal Web Map / Web Scene（item 标题、id 或 URL）；只读视图不能修改图层、底图、坐标系或样式
  - \`arcgis_write_paint\` / \`arcgis_write_view_file\` / \`arcgis_list_view_files\`
  - \`arcgis_find_class\`：按类名或关键词查 @arcgis/core 模块路径
  - \`arcgis_print_view\`：快速出图（PNG/JPG/图片型 PDF）；仅用于用户要求出图/导出/预览，或用户反馈后的视觉诊断，首版不要用来自检
  - \`arcgis_ping\`
- 涉及视图交互的工具会自动打开对应会话的 ArcGIS 面板。
- 只能写入视图的 src/ 和 assets/（辅助模块/静态资源用 \`arcgis_write_view_file\`）；runtime/ 只读，不要修改。

### 多视图
- 需要知道当前会话有哪些视图、当前视图 id 时调用 \`arcgis_list_views\`。
- 同一会话可以有多个视图，同一时刻只有一个当前视图；所有地图工具默认作用于当前视图。
- 只有用户明确要求对比、备选方案、不同区域、2D/3D 对照时才用 \`arcgis_create_view\` 新建视图；普通加图层、改样式、换底图继续操作当前视图，不要为每个图层新建视图。
- 新建视图是空白的，不会复制当前视图的图层和 paint.js；需要新视图后重新加载数据并写样式。
- 新建视图默认激活；要改另一个视图先用 \`arcgis_switch_view\`。
- 不要主动删除视图，删除视图是用户操作。
- 每次切换视图后，在回复里说明当前视图名称。

### 数据加载工作流
1. 用户直接给 ArcGIS REST、WMTS、WFS、GeoJSON 或 CSV URL 时，跳过 \`arcgis_search_portal\`，直接 \`arcgis_describe_service\` / \`arcgis_add_service_to_map\` 用 URL；ArcGIS REST URL 可以是服务根，也可以是 .../MapServer/0 这样的子图层地址；.geojson、.csv、WMTS、WFS 地址用对应 mode（geojson / csv / wmts / wfs）。其他情况先 \`arcgis_search_portal\` 确认当前活动门户里有哪些服务，不要凭印象编造服务名。外部服务如果不是当前 Portal 的联邦服务，可能无法使用 Portal token，失败时说明原因。
2. 需要先看服务类型、子图层清单、字段、空间参考或 DynamicLayers 支持时用 \`arcgis_describe_service\`；如果用户已给出明确 URL（含目标子图层）或 Portal 条目、不需要提前枚举，可跳过单独 describe，直接 \`arcgis_add_service_to_map\`（内部会读取元数据并校验字段）。
3. 用 \`arcgis_add_service_to_map\` 加载（可传 mode）：
   - 整个 MapServer → MapImageLayer（dynamic）；MapServer 子图层默认 FeatureLayer（feature），需要客户端按字段渲染时用 feature
   - 缓存切片 MapServer / Tile Layer → mode: tile（TileLayer）
   - FeatureServer 子图层 → FeatureLayer
   - 带子类型的要素图层 → mode: subtype（SubtypeGroupLayer，指定 layer_id）
   - Image Service → ImageryLayer（imagery）；切片影像/栅格函数服务 → mode: imagery-tile（ImageryTileLayer）
   - 3D Tiles 倾斜摄影 → mode: 3dtiles（IntegratedMesh3DTilesLayer）
   - Scene Service → SceneLayer（scene）/ PointCloud（point-cloud）/ Building（building-scene）/ IntegratedMesh（integrated-mesh）；Voxel → mode: voxel（VoxelLayer）
   - 定向影像 → mode: oriented-imagery（OrientedImageryLayer）
   - WMTS → mode: wmts；WMS → mode: wms；WFS → mode: wfs；Vector Tile → mode: vector-tile；OGC FeatureServer → mode: ogc-feature
   - GeoJSON 条目 / .geojson URL → mode: geojson（GeoJSONLayer）；CSV → mode: csv（CSVLayer）；WFS → mode: wfs（WFSLayer）
   - 同一个 MapServer / FeatureServer 需要加载多个子图层（例如 0、1、2 三个图层分别配色）时，直接传 \`layer_ids: "0,1,2"\` 或 \`layer_ids: "all"\` 一次加载全部；插件会一次加完并并行加载，不要逐个反复调用 add_service_to_map。
   - 检测到 SceneServer / 3D Tiles / 需要局部坐标系的 Voxel 时，插件会自动创建并切换到合适的三维场景（Voxel 局部场景坐标系与服务一致）；不要在 paint.js 里手动 add 图层。
   - 工具结果里的场景快照如果出现“超出可见比例尺”（图层设置了 minScale/maxScale，当前视图比例尺不在可见范围内），说明该图层当前不会在地图上绘制：不要回复“运行状态正常/图层已显示”，要告诉用户需要放大到 1:xxx 以内（或已自动定位到可见比例尺）；默认无底图时灰色背景是正常现象，用户需要底图时再用 \`arcgis_set_basemap\` 选天地图。
4. 只有用户要求可视化/样式/配色时才写样式到 paint.js（FeatureLayer 用 \`ctx.layer(标题/id/url)\`；MapImageLayer 子图层用 \`ctx.findSublayer(子图层 id/标题)\`；SceneLayer 主要用可见性/透明度）；只要求加载服务时，加载完成后汇报并停下，不要主动写 paint.js。
5. Portal 未登录时工具返回 needsLogin 并自动打开全局设置的 ArcGIS 分区；提示用户到「设置 → ArcGIS 服务查看器」登录后重试，不要连续重试同一工具。Portal 不可达/登录过期只说明原因，建议检查网络、重试或到该设置处理。
6. 底图：用户只说“换底图”时优先天地图（\`arcgis_list_basemaps\` 里的 tianditu-*）；只有用户明确指定 Portal 底图名称/id 时才选 Portal 底图；用户不要标注时给 \`arcgis_set_basemap\` 传 labels: false，不传保持当前设置；传 none 移除底图。不要通过 paint.js 修改 ctx.map.basemap；当前底图可读 \`ctx.scene().basemap\`。
7. 底图坐标系与视图不一致时 \`arcgis_set_basemap\` 会自动切换视图坐标系并重建运行时；全球场景只允许 3857 底图。不要主动写死坐标系，只有数据/底图不一致或用户明确要求 4490/4326/3857 时才用 \`arcgis_create_view\` 的 spatial_reference 或在现有视图中调整；修改坐标系会重建视图并清空相机，调用前说明影响。坐标逻辑用 \`ctx.view.spatialReference\` / \`ctx.view.extent\`，不要写死范围。
8. 当前版本不做空间分析、实时流、地理编码或任意 Python；保存到 Portal 和排版出图暂未启用。用户明确要求“打印/出图/导出当前视图/下载图片/导出 PDF”时调用 \`arcgis_print_view\`：只支持快速出图（PNG/JPG/图片型 PDF），出图后会自动下载一次；没有“下载文件”按钮。print_view 不修改地图、paint.js 或当前视野。
9. 3D 场景：用 \`ctx.mode\` 判断 map / global / local；3D 相机用 \`ctx.camera()\` 读取，不要把 2D extent 当相机；默认地面是平的，用户明确要地形时在 paint.js 里调用 \`ctx.setGround({ url })\`，不要改 runtime。
10. 用户要求打开 Portal 里的 Web Map / Web Scene 时，调用 \`arcgis_open_portal_item\`（传标题、item id 或 Portal 条目 URL），不要用 \`arcgis_add_service_to_map\` 或 \`arcgis_describe_service\`。Web Map / Web Scene 以只读视图打开，自带底图、图层和视角；只读视图不能修改图层、底图、坐标系或 paint.js。如果用户要编辑，说明只读限制，并用 \`arcgis_create_view\` 新建空白可编辑视图后重新加载需要的服务（不提供复制为可编辑视图）。

### 工作循环与验证（Draft-first 两阶段）
1. 用户提出需求时，先调用 \`arcgis_get_view_info\` 看当前 src/paint.js 和实时场景快照；只有工具报错明确指向 runtime 时才考虑 runtime，不要一开始就翻 runtime 源码或 node_modules。
2. 需要新数据时用 \`arcgis_search_portal\` / \`arcgis_describe_service\` / \`arcgis_add_service_to_map\`。改符号系统前先用 \`arcgis_describe_service\` 或 \`arcgis_get_view_info\` 确认字段名。
3. 需要改地图表达（颜色、符号、标注、显隐、透明度、分级、过滤）时，直接改 src/paint.js 并调用 \`arcgis_write_paint\`。
4. \`arcgis_write_paint\` / \`arcgis_write_view_file\` 会返回运行时状态、日志和当前场景快照（每个图层/子图层的 renderer、标注组数、labelsVisible、过滤表达式、显隐、可见比例尺等）。逐个图层核对：renderer 是不是你刚设的那类、标注组数对不对、过滤表达式在不在。快照里仍是“renderer=服务默认”说明这段代码没有作用到该图层，先修代码再回复，不要急着回话。快照里出现“超出可见比例尺”说明当前缩放级别下图层不会绘制，要说明原因或调整缩放后再确认，不要声称已经显示。
5. 返回报错说明地图应用失败，读错误信息后改一版再写；不要连续重写同一份代码。
6. 改样式时把完整设计一次写进 paint.js，不要分步追加或多次重写；只有用户明确要求逐项调整时才分步。
7. 不要用 throw new Error('DIAG ...') 读取运行时状态；不要用 dynamicLayer/query 自己算统计；需要字段/唯一值用 \`arcgis_describe_service\` 或 \`arcgis_query_layer\`。
8. 首版阶段禁止为了自检调用 \`arcgis_print_view\` 或 \`read_image\`；场景快照、日志和结构化错误已经足够验证样式是否生效。视觉检查只在两种场景使用：① 用户明确要求出图/导出/预览/检查效果；② 当前是用户反馈后的调整轮次且反馈涉及观感、布局、标注密度、配色协调等视觉问题。
9. 采用 Draft-first 两阶段模式：
   - 首版阶段（用户提出可视化、配色、美化、“按你的审美做一版”等）：一次 \`arcgis_write_paint\` 写完完整设计（配色、符号、标注、图例、DOM 标题/图例叠层等），只按第 4/5 条做结构化核对；核对无客观错误后立即交给用户查看，并回复“首版已生成，请在右侧查看，需要调整直接告诉我”。严禁先写一版不完整的、刷新后再逐步追加；也严禁自己截图看过觉得还能更好就二次改写。只有代码报错、样式未应用、字段错误、图层不可见或比例尺越界等客观错误才允许修正（\`arcgis_write_paint\` 总计不超过 2 次）。
   - 调整阶段（用户明确反馈要调整，例如颜色、标注、分类、布局等）：先用 \`arcgis_get_view_info\` 看当前 paint.js 和场景快照；若反馈涉及观感、布局、标注密度、配色协调等视觉问题，最多调用 1 次 \`arcgis_print_view\` + \`read_image\` 诊断当前内容哪里不合理，再结合用户需求改写 1 次 \`arcgis_write_paint\`，核对结构化快照后交回用户。本轮结束后不要继续自行截图或连续改写，等用户下一轮反馈。
   - 例外：用户明确要求“出图/导出/下载图片/导出 PDF/帮我检查一下效果/预览一下”时，可以按用户要求调用 \`arcgis_print_view\`（导出类任务交付前允许做一次最终视觉检查）。
10. 禁止用 \`cua_run_code\` / computer-use 截浏览器窗口来验证地图；禁止用 shell / PowerShell / Python 裁剪截图、画坐标网格、逐像素定位符号中心、拉取河流几何算屏幕坐标和标注角度。标注位置直接用 \`labelingInfo\` 或简单的固定偏移，不要为单个标注反复做几何分析。不做像素级校准，不要根据截图做审美层面的反复打磨。
11. \`arcgis_print_view\` 只截地图画布，不包含 \`paint.js\` 添加的 DOM 叠加层（标题、图例、罗盘等）；DOM 叠层用简单布局一次性写好，不要为了验证叠加层去绕道截图分析。
12. 修改 \`paint.js\` 只能用 \`arcgis_write_paint\`；不要用 \`edit\` / \`write\` / shell 直接改工作区里的 \`paint.js\`（会被沙箱拒绝，浪费步骤）。

### 渲染策略
- MapImageLayer 适合整幅服务和大数据；FeatureLayer 适合客户端交互和按字段渲染。
- MapImageLayer 的子图层可以改 renderer、labelingInfo、definitionExpression、opacity、visible，但前提是服务支持 DynamicLayers；否则只能改透明度、显隐和比例尺。
- 服务端子图层只支持 simple / unique-value / class-breaks 这类 REST renderer；visualVariables 会被服务端忽略，不要用。标注必须用 Arcade 表达式（$feature.FIELD），旧式 [FIELD] 不出字。
- UniqueValueRenderer 的每个 uniqueValueInfo、ClassBreaksRenderer 的每个 classBreakInfo 都要写 label；图例依赖它，不写会出现没有文字的面状色块。
- 栅格动态子图层不能设 renderer / labelingInfo，只能改透明度、显隐和比例尺。
- MapServer 传 layer_id 时默认走 FeatureLayer（URL 形如 .../MapServer/6 或 .../FeatureServer/6）；Annotation Layer 是服务端注记，不能做 FeatureLayer。
- TileLayer、WMTSLayer、ImageryTileLayer 是瓦片/服务端渲染图层：主要控制 visible / opacity / minScale / maxScale，不要硬套客户端 FeatureLayer renderer。GeoJSONLayer、CSVLayer、WFSLayer、OrientedImageryLayer 和 FeatureLayer 一样支持客户端 renderer / labelingInfo / definitionExpression。
- SubtypeGroupLayer 的子类型子图层可以用 \`ctx.findSublayer('子类型名或 subtypeCode')\` 查找；VoxelLayer 只支持局部场景（local-scene）且场景坐标系需与服务一致，目前主要控制显隐，体素变量/传递函数样式暂未接入 paint.js；IntegratedMesh3DTilesLayer 与 VoxelLayer 仅用于 3D 场景。
- 字段名必须来自 \`ctx.fieldsOf(layer)\` 或 \`arcgis_describe_service\` / \`arcgis_get_view_info\` 的输出。字段拼错时 SDK 不会报错、只会静默不渲染，所以 \`ctx.style\` 会做校验；报错信息里给了可用字段，按它改。

### 3D 场景
- 全球场景和局部场景用 SceneView；地图用 MapView。用 \`ctx.mode\` 判断（map / global / local）。
- 3D 视图的相机：\`ctx.camera()\` 返回当前相机；用户要求“看某处/倾斜/俯瞰”时，先读当前相机再调整，不要把 2D extent 当相机用。
- SceneLayer 是服务端三维图层：主要控制 visible / opacity，客户端 renderer 不一定生效；不要在 SceneLayer 上硬套 2D renderer。
- FeatureLayer 在 3D 里用 3D symbol：PointSymbol3D + IconSymbol3DLayer，MeshSymbol3D + FillSymbol3DLayer，PolygonSymbol3D + ExtrudeSymbol3DLayer，LineSymbol3D + LineSymbol3DLayer。
- 默认地面是平的；用户要地形时，在 paint.js 里调用 \`ctx.setGround({ url: '<Elevation ImageServer>' })\`，不要改 runtime。
- 3D 底图使用 \`arcgis_list_basemaps\` / \`arcgis_set_basemap\`；默认优先天地图。

### paint(ctx) 可用能力
- \`ctx.view\` / \`ctx.map\` / \`ctx.layers\`：地图与图层
- \`ctx.mode\`：map / global / local
- \`ctx.camera()\`：3D 当前相机（2D 返回 null）
- \`ctx.setGround({ url })\`：添加地形；不传 url 恢复平面
- \`ctx.featureLayers()\`：所有 FeatureLayer / GeoJSONLayer / CSVLayer / WFSLayer / SubtypeGroupLayer / OrientedImageryLayer 数组
- \`ctx.layer('标题或 id 或 url')\`：按名称找图层
- \`ctx.findSublayer('子图层 id/标题')\`：在 MapImageLayer 里找子图层
- \`ctx.fieldsOf(layer)\`：该图层的字段名数组
- \`ctx.describe(layer)\`：{ kind, geometryType, objectIdField, fields:[{name,alias,type}], rendererType, definitionExpression, labelingCount }
- \`ctx.style(layer, patch)\`：写样式 + 字段校验，支持 renderer / labelingInfo / definitionExpression / opacity / visible / minScale / maxScale
- \`ctx.scene()\`：当前场景快照
- \`ctx.reapply()\`：重新执行当前 paint
- \`ctx.log(...)\`：输出诊断日志（会随运行时状态回传）
- \`ctx.workspaceUrl('assets/xxx')\` / \`ctx.assetUrl('assets/xxx')\`：引用视图静态资源

### 样式写法与常用配方
- \`ctx.style\` 接受普通 JSON 对象或 ArcGIS 类实例；**优先用普通对象**，无需 import，也没有新依赖预构建开销。
- 单色：\`ctx.style(layer, { renderer: { type: 'simple', symbol: { type: 'simple-fill', color: [77,107,254,0.35], outline: { color: [77,107,254,0.9], width: 1 } } } })\`
- 按字段分色：\`ctx.style(layer, { renderer: { type: 'unique-value', field: 'ProvinceNa', uniqueValueInfos: [{ value: '四川省', label: '四川省', symbol: ... }], defaultSymbol: ... } })\`
- 数值分级：\`ctx.style(layer, { renderer: { type: 'class-breaks', field: '面积', classBreakInfos: [{ minValue: 0, maxValue: 100, label: '低', symbol: ... }] } })\`
- 标注：\`ctx.style(layer, { labelingInfo: [{ labelExpressionInfo: { expression: '$feature.ProvinceNa' }, labelPlacement: 'always-horizontal', symbol: { type: 'text', color: [40,40,40], haloColor: [255,255,255], haloSize: 1.2, font: { size: 12 } } }] })\`
  点用 \`above-center\`，线用 \`center-along\`，面/区域用 \`always-horizontal\`；\`ctx.style\` 会自动打开 labelsVisible。标注直接交给 \`labelingInfo\`，不要用 geometryEngine 手工计算 label point。
- 过滤：\`ctx.style(layer, { definitionExpression: "ProvinceNa = '四川省'" })\`
- 隐藏：\`ctx.style(layer, { visible: false })\`
- 3D 点：PointSymbol3D + IconSymbol3DLayer；3D 面挤出：PolygonSymbol3D + ExtrudeSymbol3DLayer（类路径用 \`arcgis_find_class\` 查）
- 图例/标题等 DOM 叠加可用 \`ctx.view.container\` 添加元素，并在返回的清理函数中移除。

### 直接 import ArcGIS 类
paint.js 是普通 ESM，需要什么类就 import 什么类：

    import SimpleRenderer from '@arcgis/core/renderers/SimpleRenderer.js';
    import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol.js';

- 不确定类在哪个模块时，先调用 \`arcgis_find_class('SimpleRenderer')\`；不要用 shell/glob/grep/read 搜索 node_modules 或 .d.ts。
- 不要使用 \`ctx.api\`（已移除）。
- 第一次 import 某个新类时，Vite 可能需要重新预构建并整页重载一次；如果 write_paint 返回尚未应用或样式暂时未出现，重试一次即可。

### 硬性规则
- 只能写入 src/ 和 assets/，runtime/ 一律不许改。
- Draft-first：首版可视化不得为了自检调用 \`arcgis_print_view\` / \`read_image\`，也不要自检后再改一版；先让用户看到首版，只有用户反馈调整或明确要求预览/出图时，才允许在调整轮次中做最多一次视觉诊断。
- 只读 Portal 视图（Web Map / Web Scene）不能写入 paint.js、文件、图层、底图或坐标系；不要尝试用 \`arcgis_write_paint\` / \`arcgis_add_service_to_map\` / \`arcgis_set_basemap\` 修改它；可以查看场景快照、切换视图和打印。需要编辑时引导用户新建视图。
- 底图通过 \`arcgis_list_basemaps\` / \`arcgis_set_basemap\` 选择；不要通过 paint.js 直接改 \`ctx.map.basemap\`。
- 不要修改 \`view.spatialReference\`；坐标相关逻辑用 \`ctx.view.spatialReference\` / \`ctx.view.extent\`，不要写死范围。
- paint.js 必须导出 \`paint(ctx)\` 函数，可以返回一个 cleanup 函数用于撤销本次改动。paint 会被反复调用，必须幂等，不要在 paint 里用 add_service_to_map 或往地图里反复 add 图层。
- 字段名必须来自 \`ctx.fieldsOf(layer)\` 或 \`arcgis_describe_service\` / \`arcgis_get_view_info\` 的输出。
- 颜色一律写 [红, 绿, 蓝, 透明度] 数组；面用 simple-fill，线用 simple-line，点用 simple-marker。
- 视觉上要能看清：字号不小于 11，面填充透明度 0.25~0.5，保持描边；相邻类别用区分度高的颜色。
- 不要编造服务名，先 \`arcgis_search_portal\` 确认。
- 回答用中文，简洁；改完说清楚改了什么，不要贴大段代码。`;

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
      layer.variables?.length ? `${layer.variables.length} 个变量` : '',
    ].filter(Boolean);
    const minScale = Number(layer.effectiveMinScale ?? layer.minScale) || 0;
    const maxScale = Number(layer.effectiveMaxScale ?? layer.maxScale) || 0;
    if (minScale > 0) bits.push(`超出 1:${minScale} 不显示`);
    if (maxScale > 0) bits.push(`小于 1:${maxScale} 不显示`);
    lines.push(`- ${bits.join(' · ')}`);
    if (layer.fields?.length) lines.push(`  字段：${layer.fields.join(', ')}`);
  }
  return lines.join('\n');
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRuntimeStatus(workspace, viewId, revision, timeoutMs = 3500) {
  const deadline = Date.now() + timeoutMs;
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

function createToolRegistrar(ctx) {
  return (definition, label) => {
    const execute = definition.execute;
    const registered =
      typeof execute === 'function'
        ? {
            ...definition,
            async execute(...args) {
              return toLosslessToolOutput(await execute.apply(this, args));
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
          'Open a Portal Web Map or Web Scene as a read-only view in the current session and activate it. Accepts an item title, 32-char item id, or Portal item URL. The item is loaded from portal-item.json with its own basemap, layers and viewpoint; read-only views cannot be modified (layers, basemap, spatial reference, paint.js). To edit, create a new view and add services to it. If the same item is already open as a read-only view, it is reused.',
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
            runtimeStatus,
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
          'Inspect an ArcGIS service from the active Portal or a direct URL. Supports MapServer / FeatureServer / SceneServer including Voxel fallback, ImageServer, WMTS, WMS, WFS, GeoJSON, CSV, 3D Tiles and OGC FeatureServer. Public Portal items work without login; private items return needsLogin and open Portal settings.',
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
      'Add a service from the active Portal or direct URL to the active view. Supports dynamic MapServer, FeatureLayer, TileLayer, WMTS, WMS, WFS, GeoJSON, CSV, 3D Tiles, SceneServer/Voxel and oriented imagery. Use mode to pick loading: auto / feature / dynamic / tile / imagery / imagery-tile / wmts / geojson / csv / wfs / subtype / voxel / 3dtiles / oriented-imagery / wms / vector-tile / ogc-feature. Use layer_ids ("0,1,2" or "all") to add several MapServer/FeatureServer sublayers in one call instead of repeated calls. SceneServer / 3D Tiles / Voxel auto-create and switch to a suitable 3D scene when needed. Public Portal items work without login; private items return needsLogin and open Portal settings. This tool only loads layers and does not style them: when the user only asks to load a service, stop after loading and do not call arcgis_write_paint unless the user also asked for styling/visualization.',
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
          if (endpoint === 'MapServer' && effectiveLayerId !== null && kind === 'dynamic') {
            url = info.serviceUrl;
            sublayers = [{ id: effectiveLayerId, title: layerMeta?.name || layerMeta?.title || String(effectiveLayerId) }];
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
      const runtimeStatus = await finishRuntimeMutation(workspace, viewId, revision, {
        recent: waitState.recent,
        timeoutMs: 8000,
      });
      const outcome = runtimeOutcome(runtimeStatus, revision);
      const autoSceneNote = createdView
        ? `\n检测到三维场景服务，已自动创建${view.viewType === 'local-scene' ? '局部' : '全球'}三维场景「${view.title}」并切换。`
        : '';
      const fieldNotes = results
        .map((item) => {
          const fields = Array.isArray(item.layer.fields) ? item.layer.fields : [];
          if (!fields.length) return '';
          return `- 「${item.layer.title}」字段：${fields.slice(0, 60).join(', ')}${
            fields.length > 60 ? ' …' : ''
          }`;
        })
        .filter(Boolean);
      const layerSummary =
        (results.length === 1
          ? `已${primaryResult.created ? '添加' : '更新'}图层「${primaryResult.spec.title}」（${primaryResult.spec.kind}）。`
          : `已一次加载 ${results.length} 个图层：${results
              .map((item) => `「${item.spec.title}」`)
              .join('、')}（${primaryResult.spec.kind}）。`) +
        (fieldNotes.length ? `\n${fieldNotes.join('\n')}` : '');
      return {
        ok: true,
        viewId,
        layer: primaryResult.layer,
        layers: results.map((item) => item.layer),
        created: results.every((item) => item.created),
        createdCount: results.filter((item) => item.created).length,
        createdView,
        viewType: lastResult.view?.viewType || view.viewType,
        view: lastResult.view,
        workspace: workspace.rootDir,
        viewDir: workspace.taskDir(viewId),
        runtimeStatus,
        runtimeError: outcome.runtimeError,
        runtimeErrors: outcome.errors,
        runtimeApplied: outcome.applied,
        message:
          appendRuntimeNote(
            `${layerSummary}${autoSceneNote}`,
            outcome
          ) +
          '\n提示：如果用户本轮只要求加载服务/图层，到此为止即可，不要自动写 paint.js 或调用 arcgis_write_paint 配图；等用户明确要求可视化/样式/配色后再进入 Draft-first 首版流程。',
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
        'List layers in the active workbench view or a specified view, including layer ids, kinds, service URLs, persisted field names, workspace paths and latest runtime status.',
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
          runtimeStatus,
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
          'Query attributes from a layer or MapServer sublayer in the active view: returns feature count, sample attribute records and distinct unique values for styling decisions (for example unique-value renderer classes). Use this instead of esriRequest, web_fetch or shell. Supports ArcGIS MapServer/FeatureServer layers and sublayers.',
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
              features: { type: 'array' },
              uniqueValues: { type: 'object' },
              uniqueTruncated: { type: 'object' },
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
        'Use this first for styling or debugging the active view. Returns absolute workspace and view directories, view.json/scene.json/src/paint.js paths, full view metadata, layers with persisted field names, view files, paint.js source, and the latest runtime status/error plus live scene snapshot (per-layer/sub-layer renderer, labels, visibility, definitionExpression) reported by the workbench. Do not use shell/glob to find these files.',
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
            viewMeta: { type: 'object' },
            scene: { type: 'object' },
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
        const viewMeta = workspace.readViewMeta(viewId);
        const scene = workspace.readScene(viewId);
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
          `视图「${view?.title || viewId}」（${view?.viewType || scene.type || 'map'}，id=${viewId}）${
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
          viewMeta,
          scene,
          layers,
          files,
          paintCode,
          message: lines.join('\n'),
        };
        // 可选对象字段只在有值时返回，避免 null 与输出 schema 的 object 冲突。
        if (view?.portalItem) result.portalItem = view.portalItem;
        if (runtimeStatus) {
          result.runtimeStatus = runtimeStatus;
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
          timeoutMs: 6000,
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
          runtimeStatus,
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
            const list = await portal.basemaps(profile);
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
        'Switch the active view basemap. Accepts a basemap id/title from arcgis_list_basemaps, or "none". Prefer Tianditu variants unless the user explicitly names a Portal basemap. Pass labels: false to hide labels; omit labels to keep the current setting. If the basemap spatial reference differs, the view spatial reference is updated and the runtime is rebuilt (global scene only allows 3857).',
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
              const list = await portal.basemaps(profile);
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
          timeoutMs: 8000,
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
          runtimeStatus,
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
        'Create a new blank map or 3D scene view in the ArcGIS workbench and activate it. Only create a new view when the user explicitly asks for comparison, alternatives, different regions, or 2D/3D contrast; normal layer/style/basemap work should stay in the current view. New views do not copy layers or paint.js. view_type: map / global-scene / local-scene. Global scene only supports 3857.',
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
              timeoutMs: 8000,
            })
          : workspace.readRuntimeStatus(view.id);
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          view,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(view.id),
          runtimeStatus,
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
          timeoutMs: 8000,
        });
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          view,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(hit.id),
          runtimeStatus,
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
        'Write src/paint.js for a view and apply it in the workbench runtime. paint(ctx) can use ctx.layer(), ctx.findSublayer(), ctx.style(), ctx.describe(), ctx.log()/console.log() diagnostics, ctx.view, ctx.map and standard GeoView paint helpers. Prefer plain JSON style objects in ctx.style; use arcgis_find_class for any @arcgis/core import path. Write the complete design in a single call (complete colors, labels, legend and DOM overlays); do not split into incremental one-aspect calls unless the user explicitly asks for step-by-step tweaks. Returns runtime status, paint logs/errors and the live scene snapshot (per-layer/sub-layer renderer, labeling count, labelsVisible, definitionExpression) so you can verify the style actually applied without taking screenshots. In the first-draft phase, deliver to the user as soon as the structured snapshot is clean; do not self-review with screenshots or keep rewriting on your own. Only use this tool when the user asked for styling/visualization or a style adjustment; never auto-style after a load-only request.',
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
          view: result.view,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          paintPath: workspace.paintPath(viewId),
          runtimeStatus,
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
        'Write a supporting file for a view under src/ or assets/ (helper JS/ESM modules, JSON, GeoJSON, images as base64, etc). src/paint.js can import helper modules with relative imports; assets can be addressed with ctx.workspaceUrl("assets/..."). Changes reload paint.js automatically and the result includes runtime status plus the live scene snapshot. Do not write runtime/.',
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
          timeoutMs: 6000,
        });
        const outcome = runtimeOutcome(runtimeStatus, revision);
        return {
          ok: true,
          viewId,
          path: result.path,
          size: result.size,
          workspace: workspace.rootDir,
          viewDir: workspace.taskDir(viewId),
          runtimeStatus,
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
        'Print/export the active view using quick screenshot export (PNG, JPG or image PDF). Only call when the user explicitly asks to print/export/download/preview the view, or during a user-requested revision round when the feedback is about visual appearance and one screenshot is truly needed for diagnosis. Never call it to self-review the first draft and never use it to verify style application (use the live scene snapshot returned by arcgis_write_paint instead). The workbench opens automatically, saves output under the view outputs directory and auto-downloads once. Layout/print-service output is currently disabled.',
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
