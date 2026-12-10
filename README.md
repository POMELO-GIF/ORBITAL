# ORBITAL · 两校卫星轨道门户与地面站测控窗口调度原型

2026 启航黑客松赛道二参赛项目。
队伍：倪进海（数据／算法／独立复核／后端／部署）；刘越（前端／视觉／演示视频）。

## 链接与提交材料

- 公网演示：https://pomelo-gif.github.io/ （常驻托管，数据快照冻结 2026-12-05）
- 演示视频：`submission/演示视频-28s.mp4`（28s，1280×720，含配音）
- 提交稿：`submission/选题设想-提交版.docx`
- 材料清单：`submission/提交说明.md`

## 成果口径（冻结 12-05 快照）

- 基线：280 弧段／7 组冲突全部调解／273 次联络排定／21/21 每日联络／天线利用率 97.6%。
- 15 星压力测试：1148 弧／608 冲突／100/105（可证上界 105＝15×7）；其中 12 颗为公开在轨外部业务星（演示），不冒充两校卫星。
- 求解秒级：基线 2s／扩容 1s；独立复核脚本逐条通过。
- 外部一致性：与 Heavens-Above 3 样本核对，边界差 ≤2 秒（11-26 核对）。
- 展望（CP-SAT、5→50 星规模曲线）仅为规划，不在已完成成果内。

## 目录结构

| 目录／文件 | 内容 |
|---|---|
| `arcs.py` `conflicts.py` `schedule.py` | 过境弧段计算 → 冲突建模 → 贪心排班 |
| `verify_schedule.py` `verify_conflicts.py` | 独立复核脚本 |
| `refresh_data.py` `refresh_task.py` | 数据刷新管线（站点曾按小时刷新，后冻结） |
| `*.json` | 基线与 15 星扩容场景的输入／结果快照；`arcs-20261124.json` 为 11-24 历史快照 |
| `tle_cache/` | 冻结 TLE 缓存 |
| `backend/` | 问小星 FastAPI 后端（阿里云 FC 部署）；`deploy_fc.py` 从环境变量读密钥 |
| `frontend/` | 前端源码（React 19 + Vite + three.js／satellite.js，刘越）；不含 node_modules 与构建产物 |
| `docs/` | 提交稿 md、TLE 核实、扩容结果、答辩稿、接口说明、路演视频总稿 |
| `submission/` | 12-11 初审提交材料 |

## 本地复现

```bash
pip install -r requirements.txt   # 后端依赖；算法层另需 skyfield（校园网建议加清华镜像 -i）
python arcs.py && python conflicts.py && python schedule.py && python verify_schedule.py
cd backend && python test_local.py          # 后端本地自测
cd frontend && npm install && npm run dev   # 前端开发服务
```

扩容场景 json 为已实测快照，口径与过程见 `docs/扩容场景-结果.md`。

## 安全说明

仓库不含任何密钥。FC 部署与百炼调用从环境变量 `FC_AK_SECRET`、`DASHSCOPE_API_KEY` 读取；`fc_config.json`（含 AccessKey ID）不入仓库。