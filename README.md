# dsh-arcgis-services-viewer

English | [中文](#中文)

## Screenshots / 截图

![Loading a Portal service into the ArcGIS workbench](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/start.png)

![Styled map visualization in conversation](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/ksh.png)

![3D scene service view](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/qx.png)

![View tab context menu](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/gn.png)

![ArcGIS services viewer global settings](https://raw.githubusercontent.com/wenyuan12345/dsh-arcgis-services-viewer/main/docs/screenshots/shezhi.png)

## English

A DeepSeek Harness (DSH) plugin that opens a map workbench in the right sidebar, browses Portal / ArcGIS services, lets the Agent visualize map data on request, and supports quick map export.

### Features

- **Right-side map workbench**
  - Docked as a DSH right-sidebar tab, taking about half the screen without covering the conversation
  - Each DSH session keeps its own views, layers, basemaps, styles and outputs
  - The **ArcGIS** button in the session header opens/focuses the panel for that session; map-related Agent tools open it automatically
  - Opening a session's map shows a loading indicator and enters the map automatically once ready
- **Multi-view**
  - View tabs support switching, closing and double-click renaming
  - Right-click a view tab to refresh, print, rename or delete the view
  - Remembers each view's 2D extent / 3D viewpoint
- **Portal and ArcGIS services**
  - Portal search, login and automatic token refresh
  - Portal search results are paged
  - Public services work without signing in; private content prompts login and jumps to the settings page
  - Supports common ArcGIS services, OGC services and data sources; see **Supported services** below for the full list
  - Loading a service gives the Agent the layer details it needs (geometry, fields, display field, scale limits, extent and capabilities) so styling takes fewer follow-up steps
  - Loading and attribute queries can include feature counts, sample data, distinct values and numeric ranges in one request, reducing waiting time
  - Automatically switches to a 3D view when loading 3D services; Voxel creates a local scene with the matching coordinate system
  - Opens Portal Web Map / Web Scene items as read-only views with their own basemap, layers and viewpoint; read-only views cannot be edited
- **Map visualization**
  - Describe the colors, labels, classification, filtering, opacity or 3D effects you want in the conversation and let the Agent style the map layers themselves
  - By default only the map layers are styled; the Agent does not decorate the page with title cards, legends or background elements. Ask for a title, legend, callout or layout if you want one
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
  - Manage Portals and configure defaults for new views; see **Global settings** below for details

### Supported services

**ArcGIS services**

- **MapServer** — dynamic map services, feature layers, tiled map services and subtype group layers
- **FeatureServer** — feature services and hosted feature layers, with attribute queries
- **SceneServer** — scene services, point clouds, building scenes and integrated mesh / photogrammetry layers
- **Voxel** — voxel layers; automatically creates and switches to a local scene with a matching coordinate system
- **ImageServer** — dynamic imagery services and imagery tile services
- **Oriented Imagery** — oriented imagery layers

**OGC and standard services**

- **WMTS**
- **WMS**
- **WFS**
- **Vector Tile Service**
- **OGC FeatureServer**

**Data sources**

- **GeoJSON**
- **CSV**
- **3D Tiles**

**Portal items**

- **Web Map** — opened as a read-only view, keeping its own basemap, layers and viewpoint
- **Web Scene** — opened as a read-only view, keeping its own basemap, layers, viewpoint and 3D mode
- Portal items for the services above, including Map Service, Feature Service, Scene Service, Image Service, WMTS, WMS, WFS, Vector Tile Service, OGC FeatureServer, 3D Tiles, Oriented Imagery, GeoJSON, CSV and Tile Layer
- Public items work without signing in; private items prompt for login and open the settings page

Notes:

- 3D services switch to a 3D view automatically
- Attribute queries currently support ArcGIS MapServer / FeatureServer layers only
- Special services support viewing and basic controls; full client-side styling is not available for every type

### Global settings

Global settings apply to every DSH session in the current host workspace. Each session still keeps its own views, layers, basemaps, styles and outputs.

#### From the settings page (recommended)

Open **Settings → ArcGIS Services Viewer** in DeepSeek Harness to:

- Add, edit, activate, sign in/out, refresh and delete Portals
- Choose the default basemap for new views
- Turn basemap labels on/off by default
- Set a custom Tianditu Token, or leave it empty / restore the built-in default Token

Changes made on the settings page take effect without restarting `dsh web`.

#### From config.json (advanced)

The global configuration file is stored at:

```text
<host workspace>/.dsh-arcgis-services-viewer/config.json
```

`<host workspace>` is the directory where you start `dsh web`. Restart `dsh web` after editing the file manually.

Example:

```json
{
  "portals": [
    {
      "id": "portal_xxxxxxxxxx",
      "name": "My Portal",
      "url": "https://portal.example.com/portal",
      "username": "user",
      "password": "******"
    }
  ],
  "activePortal": "portal_xxxxxxxxxx",
  "viewer": {
    "tiandituToken": "",
    "defaultBasemap": "none",
    "defaultLabels": true
  },
  "print": {
    "serviceUrl": "",
    "token": "",
    "tiandituToken": ""
  }
}
```

| Field | Description |
| --- | --- |
| `viewer.defaultBasemap` | Default basemap for new views: `none`, `tianditu-vec-w`, `tianditu-vec`, `tianditu-img-w`, `tianditu-img`, `tianditu-ter-w`, `tianditu-ter` |
| `viewer.defaultLabels` | Whether basemap labels are shown by default on new views |
| `viewer.tiandituToken` | Tianditu Token; leave empty to use the built-in default token, or set your own token for production use |
| `portals[]` | Portal list; recommended to manage from the settings page |
| `activePortal` | ID of the active Portal |
| `print.serviceUrl` / `print.token` / `print.tiandituToken` | Reserved for print service configuration; quick export does not require them |

Notes:

- Portal passwords are stored in this local configuration file; do not share or commit it
- Default basemap and labels only affect views created afterwards; existing views are not overwritten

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

- The first time a map opens in a session, it can take a few seconds to finish loading; a loading message is shown, and later opens are faster
- Attribute queries only support ArcGIS MapServer / FeatureServer layers; some special services are not supported
- Quick export captures the map canvas only and does not include optional title or legend overlays
- Intranet services with self-signed certificates or CORS disabled may be blocked by browser security policies
- Layout printing, print service configuration in the UI and Save to Portal are not enabled yet; quick export does not require a print service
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
  - 打开某会话的地图时会显示加载提示，准备完成后自动进入地图
- **多视图**
  - 视图标签支持切换、关闭、双击重命名
  - 右键视图标签可刷新、打印、重命名或删除视图
  - 自动记住每个视图的 2D 范围 / 3D 视角
- **Portal 与 ArcGIS 服务**
  - 支持 Portal 搜索、登录和 Token 自动刷新
  - Portal 搜索结果支持分页
  - 未登录时可直接使用公开服务；访问私有内容时会提示登录并跳转到设置页
  - 支持常见 ArcGIS 服务、OGC 服务与数据源，完整列表见下方“支持的服务”
  - 加载服务时会同时提供图层几何、字段、显示字段、比例尺、范围和能力等信息，减少后续查询次数
  - 加载与属性查询可在一次请求中返回要素数、属性样例、唯一值和数值范围，缩短样式准备时间
  - 加载三维场景服务时自动切换到三维视图；Voxel 自动创建匹配坐标系的局部场景
  - 支持以只读视图打开 Portal Web Map / Web Scene，保留其自带底图、图层和视角；只读视图不能修改图层、底图或样式
- **地图可视化**
  - 在对话中描述你想要的配色、标注、分类、过滤、透明度或 3D 效果，由 Agent 完成地图图层本身的样式调整
  - 默认只调整地图图层本身，不主动给页面添加标题卡、图例卡或装饰背景；需要标题、图例、说明或版面时直接告诉 Agent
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
  - 管理 Portal，并配置新视图的默认参数；详细说明见下方“全局设置”

### 支持的服务

**ArcGIS 服务**

- **MapServer**：动态地图服务、要素图层、切片地图服务、子类型组图层
- **FeatureServer**：要素服务 / 托管要素图层，支持属性查询
- **SceneServer**：场景服务、点云、建筑场景、倾斜摄影 / IntegratedMesh
- **Voxel**：体素服务，自动创建并切换到匹配坐标系的局部场景
- **ImageServer**：动态影像服务、影像切片服务
- **Oriented Imagery**：定向影像图层

**OGC / 标准服务**

- **WMTS**
- **WMS**
- **WFS**
- **Vector Tile Service**
- **OGC FeatureServer**

**数据源**

- **GeoJSON**
- **CSV**
- **3D Tiles**

**Portal 条目**

- **Web Map**：以只读视图打开，保留自带底图、图层和视角
- **Web Scene**：以只读视图打开，保留自带底图、图层、视角和三维模式
- Portal 中的 Map Service、Feature Service、Scene Service、Image Service、WMTS、WMS、WFS、Vector Tile Service、OGC FeatureServer、3D Tiles、Oriented Imagery、GeoJSON、CSV、Tile Layer 等条目
- 公开条目无需登录；私有条目会提示登录并跳转到设置页

说明：

- 加载三维场景服务时会自动切换到三维视图
- 属性查询目前仅支持 ArcGIS MapServer / FeatureServer 图层
- 特殊服务支持浏览和基础控制，并非所有类型都支持完整的客户端样式设置

### 全局设置

全局设置作用于当前宿主工作区下的所有 DSH 会话；每个会话仍独立保存自己的视图、图层、底图、样式和输出。

#### 通过设置页修改（推荐）

在 DeepSeek Harness 中打开 **设置 → ArcGIS 服务查看器**，可以：

- 添加、编辑、设为当前、登录/退出、刷新状态和删除 Portal
- 选择新视图的默认底图
- 设置新视图是否默认显示底图标注
- 设置自定义天地图 Token，或留空/恢复内置默认 Token

在设置页中修改后无需重启 `dsh web` 即可生效。

#### 通过 config.json 修改（高级）

全局配置文件位置：

```text
<宿主工作区>/.dsh-arcgis-services-viewer/config.json
```

`<宿主工作区>` 是启动 `dsh web` 时所在的目录。手动编辑配置文件后需要重启 `dsh web` 才会生效。

示例：

```json
{
  "portals": [
    {
      "id": "portal_xxxxxxxxxx",
      "name": "My Portal",
      "url": "https://portal.example.com/portal",
      "username": "user",
      "password": "******"
    }
  ],
  "activePortal": "portal_xxxxxxxxxx",
  "viewer": {
    "tiandituToken": "",
    "defaultBasemap": "none",
    "defaultLabels": true
  },
  "print": {
    "serviceUrl": "",
    "token": "",
    "tiandituToken": ""
  }
}
```

| 配置项 | 说明 |
| --- | --- |
| `viewer.defaultBasemap` | 新视图默认底图：`none`、`tianditu-vec-w`、`tianditu-vec`、`tianditu-img-w`、`tianditu-img`、`tianditu-ter-w`、`tianditu-ter` |
| `viewer.defaultLabels` | 新视图是否默认显示底图标注 |
| `viewer.tiandituToken` | 天地图 Token；留空时使用内置默认 Token，正式使用建议填写自己的 Token |
| `portals[]` | Portal 配置列表；建议通过设置页维护 |
| `activePortal` | 当前使用的 Portal id |
| `print.serviceUrl` / `print.token` / `print.tiandituToken` | 打印服务预留配置；当前快速出图不依赖这些参数 |

说明：

- Portal 密码保存在本机配置文件中，请勿公开或提交该文件
- 默认底图和标注只影响之后新建的视图，不会覆盖已有视图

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

- 首次打开某个会话的地图时可能需要几秒完成加载，期间会显示加载提示，之后打开会更快
- 属性查询仅支持 ArcGIS MapServer / FeatureServer 图层，部分特殊服务不支持
- 快速出图只截取地图画面，不包含可选的标题、图例等叠加元素
- 访问内网自签证书或未开启跨域的服务时，可能受浏览器安全策略限制
- 排版出图、界面中的打印服务配置和保存到 Portal 功能暂未启用；快速出图不需要打印服务配置
- Portal Web Map / Web Scene 目前只支持只读查看，暂不支持复制为可编辑视图；需要编辑时请新建视图后重新加载数据
- 图层加载失败目前会在视图内汇总为一条提示
