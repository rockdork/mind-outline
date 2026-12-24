# Mind Outline · Mind Map & Outline / 幕布式思维导图

## English

Mind Outline turns each standalone `.mind` file into a Mubu-style mind map. **The mind map and the outline are two live views of the same tree**, synced both ways, with positions computed automatically from hierarchy (no stored coordinates). It supports keyboard-first editing, node notes, summaries, links, note embeds, and import/export with Markdown, OPML, FreeMind, Mermaid, PNG, and SVG — built for reading notes, writing outlines, project breakdowns, and knowledge organization.

**Keywords:** Obsidian mind map · Mubu-style outline · outline view · mind map view · tree editor · knowledge notes · writing outline · Markdown / OPML / FreeMind / Mermaid import/export

![Mind Outline map view with structure and style panel](assets/mind-map.png)

*Map view: automatic rightward layout, with structure (right / left / mind map / org chart), branch style, and theme panel on the left.*

![Mind Outline outline view with import menu](assets/outline.png)

*Outline view: the same tree as the map; the top-right More menu imports Markdown outlines, OPML, and FreeMind, or opens settings.*

### Highlights

- **Single `.mind` file**: one `.mind` stores the whole tree (`{ format, version, root }`, including collapse state) — no split notes or sidecar files.
- **Map ↔ outline views**: edits on either side update the other immediately; structure (right / left / split mind map / org chart), branch style (elbow / curve), and theme presets are saved into the `.mind`.
- **Automatic layout with drag reordering**: the root sits on the left and children flow to the right; collapsing re-flows the tree. Drop on a node's top / middle / bottom zone to insert before, after, or as a child.
- **Keyboard-first editing**: `Tab` adds a child, `Enter` adds a sibling, `Shift+Tab` outdents, `Cmd/Ctrl+]` indents, arrow keys navigate, `Space` collapses, `F2` renames, `Delete` removes, `Cmd/Ctrl+Z` undoes.
- **Fast organization**: paste multi-line indented text or Markdown lists to build a subtree; tidy levels (collapse all / expand to levels 1, 2, 3 / expand all); apply bold, italic, underline, strikethrough, highlights, and icons to a whole branch; find, focus a branch, and multi-select.
- **Node extras**: node notes, node links (URL / note path / `x.mind#nodeId`), icons, done strikethrough, sibling summaries, and drag-to-resize node widths with alignment guides.
- **Copy and embed**: copy / export a branch as Markdown; embed a read-only thumbnail in a note with `![[map.mind]]`, or set its viewport with `![[map.mind|480]]` / `![[map.mind|480x320]]`; supports zoom, pan, and auto-refresh.
- **Import and export**: import Markdown outlines, OPML (Mubu / MindNode etc.), and FreeMind `.mm`; export the whole tree as PNG, SVG, Markdown outline, OPML, FreeMind `.mm`, or Mermaid mindmap. Import reads only the chosen file and creates a new `.mind`.
- **Reliable editing state**: debounced atomic writes; per-file undo / redo history (up to 20 steps, 512 KB); each file remembers its last map / outline mode and zoom level.
- **Bilingual UI**: follows Obsidian by default (Simplified Chinese / English elsewhere), or force 简体中文 / English in settings.

### Installation

Manual: copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/mind-outline/`, restart Obsidian, and enable **Mind Outline** under Community plugins.

```text
<your-vault>/.obsidian/plugins/mind-outline/
├── main.js
├── manifest.json
└── styles.css
```

Or run the repository script: `bash scripts/install.sh "<vault path>" [--enable]`.

### Usage

1. Click the branch icon in the ribbon, or run **New mind map**, to create `未命名.mind`; you can also create a `.mind` file in any folder.
2. Use the top-left capsule to switch Map / Outline and open the structure panel; the top-right capsule has undo, redo, export, import, and settings.
3. Double-click a node or press `F2` to edit text; right-click a node for the full menu (add child / note / icon / link / summary / copy branch / export branch).
4. Top-right More → import Markdown outline / OPML / FreeMind; top-right Export → PNG / SVG / Markdown / OPML / FreeMind / Mermaid.
5. Write `![[name.mind]]` inside any note to embed a read-only mind map thumbnail.

### Platform and privacy

- Obsidian 1.13.0 or later (manifest does not restrict to desktop).
- `.mind` files and settings stay in your local vault; no accounts, telemetry, uploads, or remote sync. External links open only when you click them.
- Undo history cache lives in `<vault>/.obsidian/plugins/mind-outline/undo-cache/` and never modifies `.mind` files.

### Known limitations

- No free-form positioning or manual drag placement (Mubu model: positions are derived from hierarchy).
- No cross-file references, formulas, collaboration comments, or multi-map merging.
- Undo history keeps at most 20 steps / 512 KB per file; old history is safely discarded if the file changed externally while closed.

Feedback: <https://github.com/rockdork/mind-outline/issues> · Product spec: [docs/PRD.md](docs/PRD.md) · [MIT License](LICENSE)

---

## 简体中文

Mind Outline 把每个独立的 `.mind` 文件变成一张幕布式思维导图：**导图和大纲是同一份数据的两种视图**，双向实时同步，位置按层级自动排布（不存坐标）。支持键盘流编辑、节点备注、概要、链接、嵌入笔记，以及 Markdown / OPML / FreeMind / Mermaid / PNG / SVG 导入导出。适合读书笔记、写作大纲、项目拆解和知识整理。

**关键词**：Obsidian 思维导图 · 幕布大纲 · 大纲视图 · 导图视图 · 脑图 · 知识整理 · 写作大纲 · Markdown / OPML / FreeMind / Mermaid 导入导出

![Mind Outline 导图视图与结构样式面板](assets/mind-map.png)

*导图视图：自动向右排布，左侧面板可切换右向 / 左向 / 左右分布 / 组织架构，以及折线 / 曲线和主题样式。*

![Mind Outline 大纲视图与导入菜单](assets/outline.png)

*大纲视图：与导图共用同一棵树；右上「更多」可导入 Markdown 大纲、OPML、FreeMind，或打开设置中心。*

### 核心能力

- **单文件 `.mind`**：一个 `.mind` 文件保存整棵树（`{ format, version, root }`，含折叠状态），不拆分笔记、不产生旁路文件。
- **导图 ↔ 大纲双视图**：任一侧的增删改即时同步到另一侧；切换结构（右向 / 左向 / 左右分布 / 组织架构）、分支连线（折线 / 曲线）和主题样式后写入 `.mind`。
- **自动布局与拖拽重排**：根在左、子节点紧跟父节点向右展开，折叠后自动重排；拖拽节点可按上 / 中 / 下区域插入到目标前、后或成为子节点。
- **键盘流编辑**：`Tab` 加子节点、`Enter` 加兄弟、`Shift+Tab` 升级、`Cmd/Ctrl+]` 降级、方向键移动、`Space` 折叠、`F2` 改名、`Delete` 删除、`Cmd/Ctrl+Z` 撤销。
- **高效整理**：粘贴多行缩进文本或 Markdown 列表直接生成子树；一键整理层级（全部折叠 / 展开到 1、2、3 级 / 全部展开）；整分支应用粗体、斜体、下划线、删除线、高亮与图标；查找、聚焦分支、多选批量操作。
- **节点增强**：节点备注、节点链接（URL / 笔记路径 / `x.mind#nodeId`）、图标、完成划线、同级节点概要；节点宽度可拖动调整并支持参考线吸附。
- **复制与嵌入**：复制 / 导出分支为 Markdown；在笔记中写 `![[map.mind]]` 嵌入只读缩略图，可用 `![[map.mind|480]]` / `![[map.mind|480x320]]` 控制尺寸，支持缩放、平移和自动刷新。
- **导入导出**：导入 Markdown 大纲、OPML（幕布 / MindNode 等）和 FreeMind `.mm`；导出整棵树为 PNG、SVG、Markdown 大纲、OPML、FreeMind `.mm` 或 Mermaid mindmap。导入只读所选文件并新建 `.mind`，不改原文件。
- **可靠的编辑状态**：防抖 + 原子写盘；按文件持久化撤销 / 重做历史（最多 20 步、512 KB）；每个文件记住上次的导图 / 大纲模式与缩放比例。
- **双语界面**：默认跟随 Obsidian（简体中文 / 其他语言显示英文），也可在设置中固定为中文或 English。

### 安装

手动：将 `main.js`、`manifest.json`、`styles.css` 放入 `<你的库>/.obsidian/plugins/mind-outline/`，重启 Obsidian 并在「第三方插件」中启用 **Mind Outline**。

```text
<your-vault>/.obsidian/plugins/mind-outline/
├── main.js
├── manifest.json
└── styles.css
```

也可以使用仓库内脚本：`bash scripts/install.sh "<vault path>" [--enable]`。

### 使用

1. 点击左侧栏分支图标，或执行命令「新建思维导图」，直接创建 `未命名.mind`；也可以在任意文件夹新建 `.mind` 文件。
2. 左上胶囊切换「导图 / 大纲」、打开结构面板；右上胶囊提供撤销、重做、导出、导入与设置。
3. 双击节点或按 `F2` 编辑文字；右键节点打开完整菜单（加子节点 / 备注 / 图标 / 链接 / 概要 / 复制分支 / 导出分支）。
4. 右上「更多」→ 导入 Markdown 大纲 / OPML / FreeMind；右上「导出」→ PNG / SVG / Markdown / OPML / FreeMind / Mermaid。
5. 在普通笔记中写 `![[文件名.mind]]` 即可嵌入思维导图缩略图。

### 平台与隐私

- 支持 Obsidian 1.13.0 及以上（manifest 未限制桌面端）。
- `.mind` 文件和设置都保存在本地库；无账号、无遥测、无上传、无远程同步；外部链接只在你主动点击时打开。
- 撤销历史缓存在 `<vault>/.obsidian/plugins/mind-outline/undo-cache/`，不修改 `.mind` 文件。

### 已知限制

- 不支持自由拖拽坐标定位（幕布模型，导图位置由层级自动计算）。
- 不支持跨文件引用、公式、协作评论或多张导图合并。
- 撤销历史每个文件最多 20 步 / 512 KB；关闭期间文件被外部修改时会安全丢弃旧历史。

反馈与问题：<https://github.com/rockdork/mind-outline/issues> · 产品规格见 [docs/PRD.md](docs/PRD.md) · [MIT License](LICENSE)
