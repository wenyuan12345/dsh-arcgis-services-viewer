# dsh-arcgis-services-viewer

DeepSeek Harness（DSH）的 ArcGIS 服务查看器插件：在会话右侧打开地图工作台，浏览 Portal / ArcGIS 服务，让 Agent 按你的要求完成地图可视化，并支持快速出图。

## 功能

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

## 安装到 DeepSeek Harness

从 npm 安装（推荐）：

```bash
dsh plugin --profile web add dsh-arcgis-services-viewer@0.17.5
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

## 如何使用

1. 打开任意 Harness 会话，点击会话头部的 **ArcGIS** 按钮，右侧会打开 ArcGIS 面板。
2. 如需访问私有 Portal 内容，到 **设置 → ArcGIS 服务查看器** 添加并登录 Portal；公开服务可以直接使用。
3. 在对话中让 Agent 添加服务、可视化样式或打印出图，例如“把 Portal 里的某某服务加载进来”“按省份分色并显示名称标注”“把当前视图导出成 PNG”。
4. 右键点击视图标签，可以刷新视图、重命名、删除或打印当前视图。

## 当前限制

- 首次打开地图时可能需要等待几秒加载地图资源，之后会更快
- 属性查询仅支持 ArcGIS MapServer / FeatureServer 图层，部分特殊服务不支持
- 快速出图只截取地图画面，不包含自定义叠加在页面上的图例卡片等元素
- 访问内网自签证书或未开启跨域的服务时，可能受浏览器安全策略限制
- 排版出图、打印服务配置和保存到 Portal 功能暂未启用
- 图层加载失败目前会在视图内汇总为一条提示
