# Mind Outline · Mind Map

[简体中文](README.zh.md) | **English**

Mind Outline is an Obsidian plugin that turns each standalone `.mind` file into a Mubu-style mind map. Outline and canvas are two live views of the same tree: edits sync both ways, layout is computed automatically, and everything can be exported as PNG/SVG or exchanged with Markdown, OPML, FreeMind, and Mermaid.

Each `.mind` file is one diagram. The outline and the mind map are **two views of one data source**, synced in both directions, with positions computed automatically (no coordinates stored). Light and dark themes blend with Obsidian's theme tokens; by default only the root and first-level children have a filled card, deeper levels are plain borderless text (minimal style). The plugin remembers each file's last view mode (outline or map) and zoom level.

## What it is

- **Single-file storage**: `reading-notes.mind` holds `{ format, version, root }` — the whole tree (with collapse state) lives inside; no sidecar files.
- **Mubu model**: only parent/child hierarchy and sibling order are stored; the layout is computed rightward. There are no freely positioned coordinates, so it never gets messy.
- **Dual views**: toggle between mind map and outline on the same data; edits on either side reflect immediately on the other.
- **Automatic rightward tree layout**: root on the left, each node's children sit just right of it; siblings share a column, cousins under different parents are not forced into one global column (so a wide node doesn't push a whole level); collapsing hides the subtree and re-flows.
- **Full keyboard flow**: `Tab` add child, `Enter` add sibling, `Shift+Tab` outdent, `Cmd/Ctrl+]` indent, arrow keys navigate, `Space` collapse, `F2` rename, `Delete` remove, `Cmd/Ctrl+Z` undo.
- **Unified export menu**: one Export button in the toolbar with a menu for images (PNG/SVG, theme-aware, always exports the whole expanded tree) and portable formats (Markdown outline, OPML, FreeMind `.mm`, Mermaid mindmap). `.mind` stays the single source of truth.
- **Import**: the left-rail More menu (Markdown outline / OPML (Mubu / MindNode etc.) / FreeMind; creates a new `.mind` file); command palette entries remain; Settings at the bottom of the menu opens this plugin's settings page.
- **Create**: the ribbon icon or the "新建思维导图" command creates `未命名.mind` immediately (no naming dialog); duplicates become `未命名 1`, `未命名 2`…, rename later with Obsidian's own file rename.
- **Open**: click any `.mind` file in the file explorer, or use the command palette.

## Project layout

```text
mind-outline/
├── manifest.json         plugin manifest
├── main.js               build output (esbuild bundle)
├── styles.css            styles (follows Obsidian theme variables, light/dark)
├── versions.json
├── src/
│   ├── model.ts          pure data model + tree layout (no Obsidian/DOM imports)
│   ├── render.ts         node/edge rendering, text wrap/measure, SVG/PNG export
│   ├── view.ts           MindFileView: FileView subclass, .mind registration, map/outline UI
│   ├── modals.ts         file picker / path helpers
│   ├── interop.ts        Markdown / OPML / FreeMind / Mermaid adapters (pure functions)
│   ├── icons.ts          inline SVG icons (Lucide-style)
│   └── main.ts           plugin entry: commands, settings, vault events
├── test/
│   ├── model.test.ts     model & layout unit tests (node --test)
│   ├── render.test.ts    edge path unit tests
│   └── interop.test.ts   round-trip and edge-case interop tests
├── esbuild.config.mjs
├── tsconfig.json
└── docs/PRD.md           product spec & feature status (Chinese)
```

## Getting started

```bash
npm install
npm test                 # unit tests
npm run build            # tsc type-check + esbuild -> main.js
npm run dev              # watch mode
```

Install into a vault: copy `main.js`, `manifest.json`, `styles.css` into `<vault>/.obsidian/plugins/mind-outline/`, then enable **Mind Outline** in Settings → Community plugins. Or run `bash scripts/install.sh "<vault path>" [--enable]`.

## Data format (.mind)

```json
{
  "format": "obsidian-mind",
  "version": 1,
  "root": {
    "id": "n_…",
    "text": "Center topic",
    "collapsed": false,
    "children": [
      { "id": "n_…", "text": "Branch 1", "collapsed": false, "children": [] }
    ]
  }
}
```

- Node fields: `id` (generated), `text`, `icon` (optional leading SVG icon id), `bold` / `italic` / `underline` (optional text styles), `highlight` (optional: `yellow|green|blue|purple|pink`), `width` (optional map node width, 96–720px; auto-sized when omitted), `collapsed`, `done` (strikethrough), `children` (ordered array).
- Document fields: optional `layout` (`right` / `left` / `mindmap` / `org`, default `right`) and `edgeStyle` (`elbow` / `curve`, default `elbow`).
- Order is sibling order; positions are never stored.
- The parser repairs missing/duplicate ids and invalid `children`; an empty file is treated as a blank doc (written only after first edit).

## Import / Export

Command palette → search "Mind Outline":

| Format | Direction | Notes |
|---|---|---|
| Markdown outline | both | Export as `# root` + indented list; done nodes become `- [x]`. Import supports heading+list, nested headings, plain lists, frontmatter and task checkboxes |
| OPML | both | Works with Mubu, MindNode, XMind etc.; maps the text tree only (collapse/strikethrough not carried) |
| FreeMind `.mm` | both | XML `<map><node TEXT>`; text tree only |
| Mermaid `mindmap` | export only | `.mmd` renderable on GitHub/GitLab; bracket characters are replaced with full-width variants |

- **Import**: from the More menu or command palette, pick a vault file of the matching type → a `.mind` with the same name is created next to it (duplicates get `-1`); the original file is untouched.
- **Export**: from the Export button in the left rail or the command palette, exports the currently open `.mind` to your Downloads folder; the whole tree is always included (collapse is view state only).
- `.mind` remains the single source of truth; import is a one-time conversion, no live sync.

## Interaction cheat sheet

| Action | How |
|---|---|
| Select node | Click |
| Multi-select | Shift/Cmd/Ctrl + click to toggle; drag on empty canvas to marquee (Shift appends); Esc clears |
| Batch actions | Delete removes selected; Space collapses/expands selected; Cmd/Ctrl+] / [ indents/outdents selected |
| Edit text | Double-click, or F2 on selection, or just start typing; the inline box matches the node width and grows with what you type (wraps at 420px, or 40vw on narrow windows, never clipped); Enter confirms, Esc cancels; **renaming the root renames the `.mind` file too** |
| Resize node width | Map nodes are content-sized by default and wrap only after 420px (or 40vw on narrow windows, min 280px); hover or select a node and drag the small corner grip at its bottom-right to override the width (96–720px) with live reflow; within ±6px of another node's width it snaps to align and shows a vertical guide line; double-click the grip to reset to auto; stored in the node's optional `width` field, survives undo/redo and reopening, stays consistent across map/outline, and applies to export and embeds |
| Add child | Tab, the dock ＋, or the **round + on the right of the selected node** |
| Paste as children | With a node selected (not editing), `Cmd/Ctrl+V` parses indentation / tabs / Markdown list markers (`-` `*` `+` `1.`) into a subtree under the selected node (deeper indent = child level, markers stripped, `- [x]` becomes strikethrough, blank lines skipped); without indentation each line stays a flat direct child; while editing it's native paste |
| Add sibling | Enter |
| Outdent / Indent | Map: Shift+Tab outdents, Cmd/Ctrl+] indents. Outline: Tab indents under previous sibling, Shift+Tab outdents |
| Navigate tree | Arrow keys |
| Move sibling up/down | Alt+↑ / Alt+↓ |
| Collapse / expand | Space, or the button at the branch junction (shows − or hidden count); the − appears only when hovering the right connector, never together with + |
| Strikethrough | F3, or right-click → 划线/取消划线 (works on multi-select) |
| Find nodes | Cmd/Ctrl+F opens the find bar at the top of the canvas: hits stay bright, everything else dims; Enter / Shift+Enter jump between hits (collapsed ancestors expand), Esc closes; works in map and outline |
| Focus branch | F4, right-click → 聚焦此分支, or the command palette: only the selected subtree stays bright (ancestors half, rest dimmed) and the branch is fitted to the window; Shift+↑↓ switches to a sibling branch; selecting a node outside refocuses, selecting the root or deselecting exits |
| Apply style to whole branch | Toggle the branch button at the end of the text-style popover: bold / italic / underline / strike / highlight / clear / icon then apply to the selected nodes plus all their descendants (disabled when the selection has no children) |
| Node note | Click the note marker on a node, right-click → 添加备注, or the note button on an outline row to open a popover; typing saves immediately and consecutive typing undoes as one step; Esc / Ctrl+Enter / click outside closes; find also searches note text; Markdown export writes the note as an indented quote under the node, OPML uses `_note` |
| Embed in notes | `![[map.mind]]` in a note renders a read-only thumbnail (fully expanded, theme colors). Size the viewport with `![[map.mind\|480]]` / `![[map.mind\|480x320]]`; zoom with the toolbar buttons or `Ctrl(⌘)+wheel`, drag to pan, use fit-to-window; auto-refreshes when the map changes while keeping zoom/pan; click to open the map in both reading view and Live Preview |
| Summary | Select several sibling nodes (or one node with 2+ children) and right-click → 添加概要: a bracket with a label appears beside the covered subtrees; click the label to edit, right-click to remove; the outline shows it as a muted line after the subtree; kept in Markdown / OPML round-trips |
| Node link | Right-click → 添加链接… to set a URL, a note path, or `x.mind#nodeId`; the small link icon on the node jumps there (node links open the map and reveal the node); 复制节点链接 copies `path#nodeId`, and `obsidian://mind-outline?file=x.mind&node=nodeId` reveals a node directly |
| Node dock | Compact pill at bottom-center when a node is selected/focused: A text style (B/I/U/clear + 5 highlight colors; dot when formatted), edit text, ✓ strike, ＋ add child, list＋ add sibling, tag icon, note, … more (grouped: collapse/expand, indent/outdent, add/edit/clear link, copy node link, copy branch as Markdown, delete); click outside or Esc closes the style popover; multi-select supports batch format/delete while edit/note/link are single-node only |
| Node icon | Cmd/Ctrl+E, toolbar tag icon, or right-click → 设置图标…; grouped color SVG icons (priority/tag/progress/flag/star/month) with search, batch, remove; stored as `icon` field, not emoji text |
| Context menu | Right-click a map node or outline row: rename / add child / add sibling / move up one / move down one / set icon / strikethrough / collapse or expand / indent / outdent / copy branch as Markdown / export branch as Markdown / delete; blank right-click keeps Obsidian’s default menu |
| Copy / export branch | Right-click a node → 复制分支为 Markdown (or command palette: Copy selected branch as Markdown): the node becomes `# root` plus an indented list using the same rules as full export (strikethrough / links / notes / summaries); paste into a note as structured text or import it back into `.mind`; 导出分支为 Markdown 文件… downloads a `.md` file |
| Tidy levels | Left vertical pill Tidy levels icon menu or command palette: collapse all, expand to level 1 / 2 / 3, expand all; works in both map and outline, root always stays visible |
| Delete | Delete / Backspace (root cannot be deleted) |
| Drag to restructure | Drop on a target using vertical zones: top edge → insert before target (top insertion line), bottom edge → insert after target (bottom insertion line), middle → become its child (highlight); leaf targets get 40% before/after bands; dropping in blank space within 28px below/above a node (left/right in the org-chart layout) also snaps to insert after/before it; the root only accepts children; dropping far in blank space or inside the dragged subtree cancels; no-op drops create no extra undo step |
| View mode memory | Each `.mind` remembers whether you left it in map or outline and reopens in that mode |
| Pan / zoom | Wheel or two-finger scroll pans; middle-drag pans; Ctrl/Cmd + wheel (or pinch) zooms; **zoom pill at bottom-right** (− / % / + / fit); zoom level is remembered per file |
| Undo / redo | Toolbar buttons or Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl/Cmd+Y; creating a node and typing right away merges into one undo step; undo/redo history is persisted per file in the plugin cache directory, so reopening the file or restarting Obsidian keeps the last several steps (discarded if the file was changed externally while closed) |
| Outline view | Pick Map / Outline directly from the two icon buttons in the top-left capsule (active view highlighted, no cycling, hover tooltip shows the name); Tab/Shift+Tab indent/outdent, Enter adds sibling (root falls back to child), arrow keys move between rows; collapsed rows show a haloed dot (click to expand); the caret triangle left of the dot shows only on row hover/focus; clickable bullet opens the node menu; indent guide lines align with ancestor dots; right-click shares the map menu; F2 selects the row text, Ctrl/⌘+A selects all visible outline text across rows, F3 strikes, Ctrl/⌘+E sets icon, Alt+↑↓ moves sibling |
| Fit view | Bottom-right "fit" button or command |
| Structure, branch lines & style | Structure icon in the top-left floating capsule opens a panel to the right: layouts Right / Left / Mind map (split) / Org chart (down), branch styles Elbow / Curve, and four plain style presets (Paper / Ink / Sage / Slate; default follows the Obsidian theme) with very light shadows and gradient root; saved in the `.mind` and mirrored by export and embeds |
| Top-left capsule | Floats at the top-left of the canvas: two view icon buttons (Map / Outline, always visible, active one highlighted, hover tooltip shows the name) and structure/branch |
| Left vertical capsule | One floating vertical toolbar at the top-left, top to bottom: map / outline | structure, tidy levels (own icon menu: collapse all / expand to levels 1–3 / expand all) | undo, redo | export (own menu: PNG / SVG / Markdown outline / OPML / FreeMind / Mermaid), more (show/hide grid background; import — Markdown outline / OPML (Mubu / MindNode etc.) / FreeMind, creating a new `.mind` file; Settings opens this plugin's settings page); focus stays on F4 / right-click / command palette instead of a button; the More menu opens to the right of the rail, click outside or Esc to close |
| Settings | See [Settings](#settings) |

## Settings

| Setting | Description |
|---|---|
| Interface language | `Auto` (follows Obsidian), `简体中文`, `English`; applies immediately |
| Default folder for new files | Pick an existing vault folder (including Vault root); existing files are not moved |
| Apply default template to empty files | Show the "Center topic" root node when opening an empty `.mind` file |
| Show grid background | Dot grid on the canvas; synced with the More menu |
| GitHub repository | Opens the source repository |
| Feedback | Opens GitHub Issues |

## Data & privacy

- `.mind` files and settings stay in your local vault. The plugin has no telemetry, accounts, uploads, or remote sync.
- External links open only when you click **GitHub repository** or **Feedback**; they use `noopener,noreferrer`.
- Import reads only the file you choose; export writes the files you choose or your Downloads folder through Obsidian/the system.
- Undo history cache lives in the vault config directory under `plugins/mind-outline/undo-cache/`; it holds at most 20 snapshots per file (≤512KB), never touches `.mind`, is removed when history is empty, and is not involved in sync.

## Known limitations

- Undo history keeps at most 20 steps per stack and 512KB per file on disk; if the file changed while closed the old history is safely discarded, and history never crosses files.
- No free-form positioning / manual drag placement (by design, Mubu model).
- No cross-file references, formulas, collaboration, comments, or multi-map merging.
- PNG export uses 2× density; very large maps may use significant memory.
- External-modify detection relies on Obsidian's `modify` event; if local edits are pending, local wins and is saved first.

## License

MIT — see [LICENSE](LICENSE).
