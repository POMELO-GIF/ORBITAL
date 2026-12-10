# ORBITAL · 航天任务可视化平台

面向 2026 北航 × 澳科启航黑客松的完整前端交付。包含三维地球与星座、七日过境预测、冲突优化对比、三规则排班甘特图和可追溯的本地 AI 分析。

## 运行环境

- Node.js 20.19+ 或 22.12+
- npm 10+
- 推荐使用最新版 Chrome、Edge 或 Firefox

## 启动

```bash
npm ci
npm run dev
```

打开终端显示的地址，默认是 `http://localhost:5173`。

## 生产构建

```bash
npm run build
npm run preview
```

预览地址默认是 `http://localhost:4173`。`dist/` 已包含本次验证通过的生产构建，可部署到支持静态文件的 HTTP 服务。由于页面通过 `fetch` 读取本地 JSON，请不要直接双击 `dist/index.html` 使用 `file://` 打开。

## 数据与场景

- `public/data/satellites.json`：3 星基础场景与 3 个地面站。
- `public/data/arcs.json`：基础场景七日弧段。
- `public/data/conflicts.json`：基础场景资源冲突。
- `public/data/schedule.json`：基础场景三种排班规则结果。
- `public/data/scenario/`：15 星扩展场景的独立数据。
- 根目录 JSON 与 `scenario/`：保留的原始计算结果，便于核对和再处理。

替换数据时保持字段、UTC 时间格式和 `id` 引用一致。排班结果通过 `assigned_arc_ids` 与弧段关联；`unassigned` 中保留主规则的拒绝原因。甘特图、统计卡片、AI 回答和导出文件均由同一份当前场景数据计算。

## 卫星遥测

存在本地 TLE 时，程序使用 satellite.js / SGP4 计算实时高度与速度；TLE 文件位于 `public/data/tle_cache/`，文件名与卫星配置中的 `tle_file` 对应。交付包已包含两校三星的 TLE 缓存；若缓存缺失或传播失败，页面回退到配置快照高度并明确提示，不会伪造实时速度。

三维轨道位置、拖拽与动画用于交互展示，明确区别于数据计算结果。页面中的统计数字来自本地 JSON，AI 分析使用确定性规则引擎，不依赖外部 API，也不会编造数据。

## 主要交互

- 点击卫星查看详情，悬停暂停对应卫星动画。
- 使用卫星/地面站筛选、暂停与速度控制。
- 在七日时间轴点击弧段，回放该卫星经过地面站。
- 在冲突面板播放、拖动时间轴并切换 BEFORE/AFTER。
- 在排班面板切换 3 星/15 星场景及三种规则，查看任务详情和导出 JSON。
- AI 控制台可询问规则差异、未分配原因、冲突站点和每日过境。

## 目录结构

```text
ORBITAL/
├─ src/                 React 源码与 Three.js 场景
├─ public/
│  ├─ assets/           地球纹理
│  ├─ data/             运行时 JSON 与 TLE 缓存
│  └─ fonts/            本地字体
├─ dist/                生产构建
├─ scenario/            扩展场景原始数据与说明
├─ docs/                原始增量说明
├─ package.json
├─ package-lock.json
├─ vite.config.js
└─ index.html
```

交付包不包含 `node_modules/` 和本地测试工具，首次运行执行 `npm ci` 即可安装锁定版本的依赖。
