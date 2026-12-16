# Mind Outline · 思维导图

[**English**](README.md) | 简体中文

Mind Outline is an Obsidian plugin that turns each standalone `.mind` file into a Mubu-style mind map. Outline and canvas are two live views of the same tree: edits sync both ways, layout is computed automatically, and everything can be exported as PNG/SVG or exchanged with Markdown, OPML, FreeMind, and Mermaid.

中文说明：一个 `.mind` 文件就是一张幕布式思维导图，**大纲与导图是同一份数据的两种视图**，双向同步、位置自动排布（不存坐标），可导出 PNG / SVG。浅色/深色主题独立调校了画布点阵、节点层级样式、连线、折叠钮与浮层配色；默认仅根节点与一级子节点带底色卡片，二级及更深节点为无边框无填充的极简文本（对齐飞书简约风格）。

## 是什么

- **单文件存储**：`读书笔记.mind` 里就是 `{ format, version, root }`，整棵树（含折叠状态）都在里面，不产生额外文件。
- **幕布模型**：只维护父子层级与顺序，导图位置由层级自动向右排布；没有自由拖拽坐标，所以不会「越拖越乱」。
- **双视图**：同一数据在「导图」和「大纲」间切换，任一侧的增删改都即时反映到另一侧。
- **自动右向树布局**：根在左、子节点紧跟各自父节点右侧展开；同一父节点的兄弟同列，不同父节点的同深度节点不强行对齐同一左侧列（避免宽节点撑开整层空白）；折叠时隐藏子树并重排。
- **完整键盘流**：Tab 加子节点、Enter 加兄弟、Shift+Tab 升级、Cmd/Ctrl+] 降级、方向键在树里移动、空格折叠、F2 改名、Delete 删除、Cmd/Ctrl+Z 撤销。
- **统一导出菜单**：工具栏单个「导出」按钮，菜单内分图片（PNG / SVG，跟随主题配色、始终按展开态导出整棵树）与通用格式（Markdown 大纲、OPML、FreeMind `.mm`、Mermaid mindmap）；`.mind` 仍是唯一权威源。
- **导入**：放在命令面板（Markdown / OPML / FreeMind）。
- **新建**：左侧栏图标 / 命令「新建思维导图」直接创建 `未命名.mind` 并打开，不弹命名框；重名依次 `未命名 1`、`未命名 2`…，之后在文件列表右键重命名即可。
- **打开方式**：文件浏览器里直接点 `.mind` 文件；或命令面板「Mind Outline：新建思维导图」/ 左侧栏分支图标。

## 有什么

```text
mind-outline/
├── manifest.json         插件清单
├── main.js               构建产物（esbuild 打包）
├── styles.css            样式（跟随 Obsidian 主题变量，含暗色适配）
├── versions.json
├── src/
│   ├── model.ts          纯数据模型 + 右向树布局算法（不依赖 Obsidian/DOM）
│   ├── render.ts         节点/连线渲染、文本换行与测量、导出 SVG/PNG
│   ├── view.ts           MindFileView：FileView 子类，注册 .mind 扩展名，导图/大纲渲染与交互
│   ├── modals.ts         新建文件 / 改名 / 文件选择弹窗与路径工具
│   ├── interop.ts        Markdown / OPML / FreeMind / Mermaid 导入导出适配（纯函数）
│   ├── icons.ts          内联 SVG 图标（Lucide 线性风格）
│   └── main.ts           插件入口：命令、设置、文件事件
├── test/
│   ├── model.test.ts     模型与布局单元测试（node --test）
│   ├── render.test.ts    连线路径单元测试
│   └── interop.test.ts   互操作格式往返与解析边界测试
├── esbuild.config.mjs
├── tsconfig.json
└── docs/PRD.md           产品与功能状态（唯一规格）
```

## 从哪开始

```bash
npm install
npm test                 # 模型单元测试
npm run build            # tsc 类型检查 + esbuild 产出 main.js
npm run dev              # watch 模式（开发时用）
```

安装到库：把 `main.js`、`manifest.json`、`styles.css` 三个文件放进 `<vault>/.obsidian/plugins/mind-outline/`，在 Obsidian 设置 → 第三方插件里启用「Mind Outline」。也可用 `bash scripts/install.sh "<vault 目录>" [--enable]`。

## 数据格式（.mind）

```json
{
  "format": "obsidian-mind",
  "version": 1,
  "root": {
    "id": "n_…",
    "text": "中心主题",
    "collapsed": false,
    "children": [
      { "id": "n_…", "text": "分支一", "collapsed": false, "children": [] }
    ]
  }
}
```

- 每个节点：`id`（自动生成）、`text`、`icon`（可选前置 SVG 图标 id）、`bold` / `italic` / `underline`（可选文字样式）、`highlight`（可选高亮：yellow/green/blue/purple/pink）、`collapsed`（是否折叠）、`done`（划线）、`children`（子节点数组）。
- 文档可选字段：`layout`（`right` / `left` / `mindmap` / `org`，默认 `right`）、`edgeStyle`（`elbow` / `curve`，默认 `elbow`）。
- 顺序即兄弟顺序；位置不入库，由层级算出。
- 解析时自动修复：缺失/重复 id 重新生成，`children` 非法时归零，空文件按空白文档处理（首次编辑才落盘）。

## 导入 / 导出其他格式

命令面板搜「Mind Outline」：

| 格式 | 方向 | 说明 |
|---|---|---|
| Markdown 大纲 | 双向 | 导出为 `# 根` + 缩进列表，划掉的节点写为 `- [x]`；导入兼容标题+列表、多级标题、纯列表、frontmatter 与删除线任务框 |
| OPML | 双向 | 与幕布、MindNode、XMind 等互通；只映射文本树，折叠/删除线不携带 |
| FreeMind `.mm` | 双向 | XML `<map><node TEXT>`；只映射文本树，折叠/删除线不携带 |
| Mermaid `mindmap` | 只导出 | 输出 `.mmd`，GitHub/GitLab 可原生渲染；括号等语法字符会替换为全角 |

- **导入**：命令选择库内对应格式的文件 → 在原文件同目录生成同名 `.mind`（重名自动加 `-1`），然后打开；原文件不改动。
- **导出**：对当前打开的 `.mind` 导出，下载到系统下载目录；导出内容包含整棵树（折叠只是视图态，不会丢节点）。
- `.mind` 仍是唯一权威源；导入是一次性转换，不做外部文件实时同步。

## 交互速查

| 操作 | 方式 |
|---|---|
| 选中节点 | 单击 |
| 多选节点 | Shift/Cmd/Ctrl + 单击切换单个；在空白处拖拽框选（按住 Shift 为追加框选）；Esc 清空 |
| 批量操作 | 多选后 Delete 批量删除、空格批量折叠/展开、Cmd/Ctrl+] / [ 批量降级/升级 |
| 编辑文字 | 双击，或选中后按 F2 / 直接打字；Enter 确认，Esc 取消；**改根节点文字会同步重命名 `.mind` 文件** |
| 加子节点 | Tab、工具栏 ＋，或**选中节点右侧的圆形加号**（节点上下不再有虚点） |
| 粘贴为子节点 | 选中节点但未在编辑时直接 `Cmd/Ctrl+V`，剪贴板每行文本变成一个新子节点（空行忽略）；编辑中仍是原生粘贴 |
| 加兄弟 | Enter |
| 升级 / 降级 | 导图：Shift+Tab 升级、Cmd/Ctrl+] 降级；大纲：Tab 缩进为上一个兄弟的子节点、Shift+Tab 取消缩进 |
| 树上移动 | 方向键 |
| 上下移兄弟 | Alt+↑ / Alt+↓ |
| 折叠 / 展开 | 空格，或点节点右前方分叉干线上的圆点按钮（− / 收起数量）；展开态「−」只在鼠标移到右侧连线时出现，与「＋」不同时显示 |
| 划线 | F3，或右键「划线/取消划线」（多选可批量） |
| 节点操作浮窗 | 选中/聚焦节点后画布底部居中悬浮的紧凑胶囊，只留 6 项：A 文字样式（展开 B/I/U/清除格式 + 5 色高亮，有格式时 A 带小圆点）、○✓ 划线、＋ 加子节点、列表＋ 加同级、标签 图标、… 更多（编辑文字/折叠展开/降级/提升/删除）；点击外部或 Esc 收起二级样式浮层；多选时格式/删除可批量 |
| 设置节点图标 | Cmd/Ctrl+E、工具栏标签图标，或节点右键「设置图标…」；弹窗按优先级 / 标签 / 进度 / 旗帜 / 星标 / 月份分组提供彩色 SVG 图标（支持搜索、多选批量、移除），存为独立 `icon` 字段而非 emoji 文本 |
| 右键菜单 | 导图节点 / 大纲行上右键：重命名 / 加子节点 / 加同级 / 设置图标 / 划线 / 收起展开 / 升降级 / 删除；空白处右键保留 Obsidian 默认菜单 |
| 删除 | Delete / Backspace（根节点不可删） |
| 拖动改层级 | 拖节点到目标：落在目标右半区→成为其子节点（实心高亮）；落在左半区→成为其下一个兄弟（下方插入线） |
| 视图模式记忆 | 每个 `.mind` 文件单独记住上次离开时是导图还是大纲，重新打开/重启后仍以该模式进入 |
| 平移 / 缩放 | 滚轮或触控板双指滑动平移；空白处按住中键拖动平移；Ctrl/Cmd + 滚轮（或双指捏合）缩放；**比例控件悬浮在画布右下角**（− / 百分比 / ＋ / 适配）；每个文件单独记住上次缩放比例（重新打开时保持比例并居中，未手动缩放过仍自动适配） |
| 撤销 / 重做 | 工具栏按钮，或 Cmd/Ctrl+Z、Cmd/Ctrl+Shift+Z、Ctrl/Cmd+Y；**新建节点后立即输入合并为一步撤销**（导图与大纲均生效） |
| 大纲视图 | 工具栏首按钮切换；Tab/Shift+Tab 缩进/取消缩进、Enter 新建同级（根节点退化为子节点）、方向键在行间移动；收起态圆点带光晕（点击展开），折叠三角在圆点左侧一列（无论展开还是收起都只在鼠标悬浮/聚焦行时显示）；每行有可点击圆点（点击打开节点更多操作菜单）；按层级绘制缩进竖线并与祖先圆点对齐；文字可直接编辑、聚焦行无特殊高亮；行右键同导图菜单，F2 全选文字、F3 划线、Ctrl/⌘+E 设置节点图标、Alt+↑↓ 移动兄弟，撤销/重做后焦点回到当前行 |
| 适配视图 | 画布右下角悬浮条「适配」按钮或命令 |
| 结构与分支线 | 左上悬浮胶囊里的结构图标：点击向右弹出「结构 / 分支线」面板；结构支持向右逻辑图、向左逻辑图、思维导图（左右分布）、组织结构图（向下），分支线支持折线（共干线圆角折线）与曲线（贝塞尔分支）；选择随 `.mind` 文件保存，导出同步 |
| 左侧悬浮胶囊 | 浮在画布左上角（不占版面），只保留没有替代方案的入口：视图切换、结构与分支线、撤销/重做、导出；快捷键入口在右下角缩放条内；加节点/删除/升降级/图标等已由底部节点浮窗与节点内联控件承担 |

## 已知限制

- 撤销栈只在本次会话内存中，重开文件清空；不持久化。
- 不做自由坐标 / 手动拖拽摆放（幕布模型刻意如此）。
- 不做跨文件引用、公式、协作、评论、多导图合并。
- 导出 PNG 取 2 倍像素密度；超大树一次性导出会占较多内存。
- 外部修改检测依赖 Obsidian `modify` 事件；本地有未保存改动时以本地为准先落盘。

## License

MIT — see [LICENSE](LICENSE).
