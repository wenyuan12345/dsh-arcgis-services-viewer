# dsh-arcgis-services-viewer

English | [中文](#中文)

## Screenshots / 截图

![ArcGIS workbench in DeepSeek Harness](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/workbench.png)

![Styled map visualization](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/visualization.png)

## English

A DeepSeek Harness (DSH) plugin that opens a map workbench in the right sidebar, browses Portal / ArcGIS services, lets the Agent visualize map data on request, and supports quick map export.

### Features

- **Right-side map workbench**
  - Docked as a DSH right-sidebar tab, taking about half the screen without covering the conversation
  - Each DSH session keeps its own views, layers, basemaps, styles and outputs
  - The **ArcGIS** button in the session header opens/focuses the panel for that session; map-related Agent tools open it automatically
- **Multi-view**
  - View tabs support switching, closing and double-click renaming
  - Right-click a view tab to refresh, print, rename or delete the view
  - Remembers each view's 2D extent / 3D viewpoint
- **Portal and ArcGIS services**
  - Portal search, login and automatic token refresh
  - Public services work without signing in; private content prompts login and jumps to the settings page
  - Supports common ArcGIS services and data sources: MapServer, FeatureServer, SceneServer, Voxel, ImageServer, WMTS, WMS, WFS, GeoJSON, CSV, 3D Tiles and more
  - Automatically switches to a 3D view when loading 3D services; Voxel creates a local scene with the matching coordinate system
  - Opens Portal Web Map / Web Scene items as read-only views with their own basemap, layers and viewpoint; read-only views cannot be edited
- **Map visualization**
  - Describe the colors, labels, classification, filtering, opacity or 3D effects you want in the conversation and let the Agent style the map
  - Supports 2D maps, 3D global scenes and local scenes
  - The Agent can query layer fields, sample data and unique values to help design the styling
- **Basemaps**
  - Six Tianditu basemaps plus no basemap, with a labels toggle; Portal basemaps are available after signing in
  - Automatically adjusts when basemap and view coordinate systems differ; global scenes always use Web Mercator
- **Print / export**
  - Opened from the view tab right-click menu; provides quick export only (PNG / JPG / image PDF) and downloads once automatically
  - Uses a white background when there is no basemap; JPG / PDF are always white-backed
- **Global settings**
  - Location: **Settings → ArcGIS Services Viewer**
  - Manage Portals (add, edit, set current, sign in/out, delete, refresh status)
  - Configure the default basemap for new views, labels visibility and Tianditu Token

### Install in DeepSeek Harness

Install from npm (recommended):

```bash
dsh plugin --profile web add dsh-arcgis-services-viewer@latest
dsh web
```

Or install from a local tarball:

```bash
npm pack
dsh plugin --profile web add ./dsh-arcgis-services-viewer-<version>.tgz
dsh web
```

- Restart any running `dsh web` process after installing or upgrading
- Compatible with DeepSeek Harness `0.3.0-rc.2` (web profile), Node.js >= 22.5
- Source and issues: <https://github.com/wenyuan12345/dsh-arcgis-services-viewer>

> If the first install reports `ERR_PNPM_IGNORED_BUILDS` (or `Ignored build scripts`), add the following to the profile's `pnpm-workspace.yaml` and install again (it only ignores an optional statistics script and does not affect functionality):
>
> ```yaml
> allowBuilds:
>   '@vaadin/vaadin-usage-statistics': false
> ```

### Usage

1. Open any Harness session and click the **ArcGIS** button in the session header to open the ArcGIS panel on the right.
2. To access private Portal content, go to **Settings → ArcGIS Services Viewer** and add/sign in to a Portal; public services can be used directly.
3. Ask the Agent in the conversation to add a service, style the map or export an image, for example: "Load the service named ... from the Portal", "Color by province and show name labels", or "Export the current view as PNG".
4. Right-click a view tab to refresh, rename, delete or print the current view.

### Current limitations

- The first time a map opens, it may take a few seconds to load map resources; later opens are faster
- Attribute queries only support ArcGIS MapServer / FeatureServer layers; some special services are not supported
- Quick export captures the map view only and does not include custom DOM overlays such as legend cards
- Intranet services with self-signed certificates or CORS disabled may be blocked by browser security policies
- Layout printing, print service configuration and Save to Portal are not enabled yet
- Portal Web Map / Web Scene are opened read-only; copying to an editable view is not supported yet — create a new view and reload the data if editing is needed
- Layer load failures are currently summarized as a single banner in the view

---

## 中文

DeepSeek Harness（DSH）的 ArcGIS 服务查看器插件：在会话右侧打开地图工作台，浏览 Portal / ArcGIS 服务，让 Agent 按你的要求完成地图可视化，并支持快速出图。

### 功能

- **右侧栏地图工作台**
  - 以 DSH 右侧栏标签停靠，地图面板约占半屏，不遮挡对话
  - 每个 DSH 会话独立保存自己的视图、图层、底图、样式和输出
  - 会话头部 **ArcGIS** 按钮打开/聚焦当前会话面板；涉及地图操作的 Agent 工具会自动打开面板
- **多视图**
  - 视图标签支持切换、关闭、双击重命名
  - 右键视图标签可刷新、打印、重命名或删除视图
  - 自动记住每个视图的 2D 范围 / 3D 视角
- **Portal 与 ArcGIS 服务**
  - 支持 Portal 搜索、登录和 Token 自动刷新
  - 未登录时可直接使用公开服务；访问私有内容时会提示登录并跳转到设置页
  - 支持常见 ArcGIS 服务与数据源：MapServer、FeatureServer、SceneServer、Voxel、ImageServer、WMTS、WMS、WFS、GeoJSON、CSV、3D Tiles 等
  - 加载三维场景服务时自动切换到三维视图；Voxel 自动创建匹配坐标系的局部场景
  - 支持以只读视图打开 Portal Web Map / Web Scene，保留其自带底图、图层和视角；只读视图不能修改图层、底图或样式
- **地图可视化**
  - 在对话中描述你想要的配色、标注、分类、过滤、透明度或 3D 效果，由 Agent 完成地图样式调整
  - 支持 2D 地图、3D 全球场景和局部场景
  - 可让 Agent 查询图层字段、样例数据和唯一值，辅助设计样式
- **底图**
  - 支持天地图 6 种底图和无底图，可开关标注；登录 Portal 后可选 Portal 底图
  - 底图坐标系与视图不一致时会自动调整；全球场景固定使用 Web Mercator
- **打印/出图**
  - 从视图标签右键菜单打开，只提供快速出图（PNG / JPG / 图片型 PDF），出图后自动下载一次
  - 无底图时自动使用白色背景；JPG / PDF 始终为白底
- **全局设置**
  - 位置：**设置 → ArcGIS 服务查看器**
  - 管理 Portal（添加、编辑、设为当前、登录/退出、删除、刷新状态）
  - 配置新视图默认底图、是否显示标注和天地图 Token

### 安装到 DeepSeek Harness

从 npm 安装（推荐）：

```bash
dsh plugin --profile web add dsh-arcgis-services-viewer@latest
dsh web
```

也可以从本地 tarball 安装：

```bash
npm pack
dsh plugin --profile web add ./dsh-arcgis-services-viewer-<version>.tgz
dsh web
```

- 安装或升级后，如果已有运行中的 `dsh web`，需要重启后才会加载新版本
- 兼容 DeepSeek Harness `0.3.0-rc.2`（web profile），Node.js >= 22.5
- 源码与问题反馈：<https://github.com/wenyuan12345/dsh-arcgis-services-viewer>

> 首次安装如果提示 `ERR_PNPM_IGNORED_BUILDS`（或 `Ignored build scripts`），在 profile 的 `pnpm-workspace.yaml` 中加入下面的配置后重新安装即可（只是忽略一个可选的统计脚本，不影响功能）：
>
> ```yaml
> allowBuilds:
>   '@vaadin/vaadin-usage-statistics': false
> ```

### 如何使用

1. 打开任意 Harness 会话，点击会话头部的 **ArcGIS** 按钮，右侧会打开 ArcGIS 面板。
2. 如需访问私有 Portal 内容，到 **设置 → ArcGIS 服务查看器** 添加并登录 Portal；公开服务可以直接使用。
3. 在对话中让 Agent 添加服务、可视化样式或打印出图，例如“把 Portal 里的某某服务加载进来”“按省份分色并显示名称标注”“把当前视图导出成 PNG”。
4. 右键点击视图标签，可以刷新视图、重命名、删除或打印当前视图。

### 当前限制

- 首次打开地图时可能需要等待几秒加载地图资源，之后会更快
- 属性查询仅支持 ArcGIS MapServer / FeatureServer 图层，部分特殊服务不支持
- 快速出图只截取地图画面，不包含自定义叠加在页面上的图例卡片等元素
- 访问内网自签证书或未开启跨域的服务时，可能受浏览器安全策略限制
- 排版出图、打印服务配置和保存到 Portal 功能暂未启用
- Portal Web Map / Web Scene 目前只支持只读查看，暂不支持复制为可编辑视图；需要编辑时请新建视图后重新加载数据
- 图层加载失败目前会在视图内汇总为一条提示
