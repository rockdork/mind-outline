> 🔴 **本仓只是工作区的一部分——公共内容在上一层 `~/Projects/`，不在这里。**
>
> **每次对话开始，先读 `~/Projects/AGENTS.md`（工作区红线）。** 其余按场景往上找：
>
> | 我正在做 | 去上层 `~/Projects/` 找 |
> |---|---|
> | commit / push / 发版 / 双推 | `infra/remotes.md` + `scripts/publish.sh` |
> | 部署 / nginx / systemd / 换服务器 | `infra/server.md`（另见 `AGENTS.md` 部署红线） |
> | 建仓 / token / SSH key / 远端地址 | `infra/remotes.md` |
> | 新建项目 / 接入新仓 / 换机器 | `AGENTS.md` §九 |
> | 拿不准某个做法是否被禁止 | `AGENTS.md` |
> | 跨产品规划 / 动到别处 | `docs/` |
> | 做插件 / 插件命名·版本·发版 / 插件通用规范 | `docs/plugin-standard.md` |

# AGENTS.md · mind-outline（Mind Outline）

> Obsidian 思维导图插件（幕布式：大纲 ↔ 导图双向）。产品规格见 [docs/PRD.md](docs/PRD.md)，怎么用见 [README.md](README.md)。
> 通用插件规则见 `~/Projects/docs/plugin-standard.md`，本文件只写本仓专属约束。

## 约束

- **单文件存储是底线**：一个 `.mind` 文件同时装整棵大纲树（`{format, version, root}`），🚫 不得把节点拆成独立笔记或旁路 JSON。
- **模型与布局是纯函数**：`src/model.ts` 不依赖 Obsidian / DOM，节点增删改移、折叠、解析修复、右向布局算法都在这里并补单测；视图只做渲染与接线。布局要测「深度→x 递增、父子连线、折叠隐藏子树」。
- **不存坐标**：导图位置由层级自动算（幕布模型）；🚫 不往文件里写 x/y，避免重排漂移。
- **数据安全优先**：写盘 250~300ms 防抖 + 原子整体重写；解析失败显示错误页、**不改动原文件**；导出/外部修改不得覆盖本地未保存改动。
- **产物三件套**：改完必须 `npm test && npm run build`，并把 `main.js`、`manifest.json`、`styles.css` 装进目标库插件目录。🚫 不得只拷 `main.js`。
- **验证用隔离测试库**：实机验证用仓内 `.tmp/test-vault` + 独立 `--user-data-dir` 的 Obsidian 实例，🚫 不得把开发版装进用户的 `知识仓库` / `写作仓库`，不得 kill 用户正在运行的 Obsidian。
- **渲染自研**：不引入导图内核库（如 simple-mind-map）或 UI 框架。
- **工具链**：TypeScript 严格模式（`noUnusedLocals` / `noUnusedParameters` 开启）；esbuild 打包。
