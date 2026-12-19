// 纯数据模型：不依赖 obsidian / DOM，可在 Node 测试里直接跑。
// 所有变更函数都返回新文档（不可变），视图用旧引用当撤销快照。
//
// 数据格式（.mind）：
//   { "format": "obsidian-mind", "version": 1, "root": { id, text, collapsed?, done?, icon?, note?, children: [...] } }
// 一张图 = 一棵大纲树。导图是这棵树按层级自动排布出来的投影，不存坐标。

export const MIND_FORMAT = 'obsidian-mind' as const;
export const MIND_VERSION = 1 as const;
export const MAX_UNDO = 100;

export interface MindNode {
  id: string;
  text: string;
  /** 折叠状态（可选，默认展开） */
  collapsed?: boolean;
  /** 删除线（可选，默认无）。只影响样式，不影响层级与文字 */
  done?: boolean;
  /** 节点前置图标 id（可选；内置彩色 SVG 图标，非文字/emoji） */
  icon?: string;
  /** 文字样式（可选）：加粗 / 斜体 / 下划线 / 高亮颜色 */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  highlight?: HighlightColor;
  /** 节点备注（可选，纯文本，可多行）；导图上只显示一个小标记 */
  note?: string;
  /** 跳转链接（可选）：网址、笔记路径或 `x.mind#节点id`；导图上显示小链图标 */
  link?: string;
  /** 子节点概要：给连续的若干个子节点加一段括注文字 */
  summaries?: NodeSummary[];
  children: MindNode[];
}

/** 概要：覆盖 parent 的 children 中从 fromId 到 toId（含）的连续区间 */
export interface NodeSummary {
  id: string;
  fromId: string;
  toId: string;
  text: string;
}

/** 概要文字最大长度（字符） */
export const MAX_SUMMARY_LENGTH = 200;
/** 链接最大长度（字符） */
export const MAX_LINK_LENGTH = 2000;
/** Markdown 导出里概要行的前缀标记（导入时识别还原） */
export const SUMMARY_MARK = '⟦概要⟧';

/** 备注最大长度（字符），超出部分截断 */
export const MAX_NOTE_LENGTH = 20000;

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'purple', 'pink'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];
const HIGHLIGHT_SET = new Set<string>(HIGHLIGHT_COLORS);
export type TextStyleKey = 'bold' | 'italic' | 'underline';

export const LAYOUT_KINDS = ['right', 'left', 'mindmap', 'org'] as const;
export type LayoutKind = (typeof LAYOUT_KINDS)[number];
export const EDGE_STYLES = ['elbow', 'curve'] as const;
export type EdgeStyle = (typeof EDGE_STYLES)[number];
const LAYOUT_SET = new Set<string>(LAYOUT_KINDS);
const EDGE_STYLE_SET = new Set<string>(EDGE_STYLES);
/** 整图样式模板（素朴配色）；缺省 = 跟随 Obsidian 主题 */
export const THEME_KINDS = ['paper', 'ink', 'sage', 'slate'] as const;
export type ThemeKind = (typeof THEME_KINDS)[number];
const THEME_SET = new Set<string>(THEME_KINDS);

export interface MindDoc {
  format: typeof MIND_FORMAT;
  version: typeof MIND_VERSION;
  root: MindNode;
  /** 导图结构（可选，默认 right 向右逻辑图） */
  layout?: LayoutKind;
  /** 分支线风格（可选，默认 elbow 折线） */
  edgeStyle?: EdgeStyle;
  /** 样式模板（可选，缺省跟随主题） */
  theme?: ThemeKind;
}

export class MindParseError extends Error {}

let idCounter = 0;
export function generateId(): string {
  idCounter += 1;
  return `n_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function createNode(text = ''): MindNode {
  return { id: generateId(), text, children: [] };
}

export function createDoc(rootText = '中心主题'): MindDoc {
  return { format: MIND_FORMAT, version: MIND_VERSION, root: createNode(rootText) };
}

export function cloneDoc(doc: MindDoc): MindDoc {
  return structuredClone(doc);
}

// ---------------------------------------------------------------------------
// 解析 / 序列化（含自动修复）
// ---------------------------------------------------------------------------

export interface ParseResult {
  doc: MindDoc;
  blank: boolean;
}

function sanitizeNode(raw: unknown, seen: Set<string>): MindNode {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let id = typeof obj.id === 'string' && obj.id ? obj.id : generateId();
  while (seen.has(id)) id = generateId();
  seen.add(id);
  const text = typeof obj.text === 'string' ? obj.text : obj.text == null ? '' : String(obj.text);
  const childrenRaw = Array.isArray(obj.children) ? obj.children : [];
  const children = childrenRaw.map((c) => sanitizeNode(c, seen));
  const node: MindNode = { id, text, children };
  if (obj.collapsed === true) node.collapsed = true;
  if (obj.done === true) node.done = true;
  if (typeof obj.icon === 'string' && /^[a-z0-9-]{1,40}$/.test(obj.icon)) node.icon = obj.icon;
  if (obj.bold === true) node.bold = true;
  if (obj.italic === true) node.italic = true;
  if (obj.underline === true) node.underline = true;
  if (typeof obj.highlight === 'string' && HIGHLIGHT_SET.has(obj.highlight)) {
    node.highlight = obj.highlight as HighlightColor;
  }
  if (typeof obj.note === 'string') {
    const note = obj.note.replace(/\r\n?/g, '\n').trim().slice(0, MAX_NOTE_LENGTH);
    if (note) node.note = note;
  }
  if (typeof obj.link === 'string') {
    const link = obj.link.trim().slice(0, MAX_LINK_LENGTH);
    if (link) node.link = link;
  }
  if (Array.isArray(obj.summaries)) {
    const ids = new Set(children.map((c) => c.id));
    const summaries: NodeSummary[] = [];
    for (const raw of obj.summaries) {
      if (!raw || typeof raw !== 'object') continue;
      const o = raw as Record<string, unknown>;
      const fromId = typeof o.fromId === 'string' ? o.fromId : '';
      const toId = typeof o.toId === 'string' ? o.toId : '';
      const text = typeof o.text === 'string' ? o.text.trim().slice(0, MAX_SUMMARY_LENGTH) : '';
      if (!ids.has(fromId) || !ids.has(toId) || !text) continue;
      summaries.push({ id: typeof o.id === 'string' && o.id ? o.id : generateId(), fromId, toId, text });
    }
    if (summaries.length) node.summaries = summaries;
  }
  return node;
}

// ---------------------------------------------------------------------------
// 概要 / 链接
// ---------------------------------------------------------------------------

/** 概要在当前子节点顺序下的起止下标；端点已不是该节点的子节点时返回 null */
export function summaryRange(parent: MindNode, summary: NodeSummary): { from: number; to: number } | null {
  const from = parent.children.findIndex((c) => c.id === summary.fromId);
  const to = parent.children.findIndex((c) => c.id === summary.toId);
  if (from < 0 || to < 0) return null;
  return { from: Math.min(from, to), to: Math.max(from, to) };
}

/** 当前仍有效的概要（按子节点顺序） */
export function effectiveSummaries(parent: MindNode): NodeSummary[] {
  return (parent.summaries ?? []).filter((s) => summaryRange(parent, s) !== null);
}

/** 丢掉端点已不存在的概要（节点被删除 / 移走后） */
export function pruneSummaries(doc: MindDoc): MindDoc {
  let changed = false;
  const walk = (node: MindNode): void => {
    if (node.summaries) {
      const kept = effectiveSummaries(node);
      if (kept.length !== node.summaries.length) {
        changed = true;
        if (kept.length) node.summaries = kept;
        else delete node.summaries;
      }
    }
    for (const c of node.children) walk(c);
  };
  const next = cloneDoc(doc);
  walk(next.root);
  return changed ? next : doc;
}

export interface SummaryRangeCheck {
  parentId: string | null;
  fromId: string;
  toId: string;
  overlap: boolean;
}

/** 检查两个节点能否加概要：须同一个父节点、且区间不与已有概要重叠 */
export function checkSummaryRange(doc: MindDoc, firstId: string, lastId: string): SummaryRangeCheck | null {
  const parent = findParent(doc.root, firstId);
  if (!parent) return null;
  const parentId = parent.id;
  const a = parent.children.findIndex((c) => c.id === firstId);
  const b = parent.children.findIndex((c) => c.id === lastId);
  if (a < 0 || b < 0) return null;
  const from = Math.min(a, b);
  const to = Math.max(a, b);
  const overlap = effectiveSummaries(parent).some((s) => {
    const r = summaryRange(parent, s);
    if (!r) return false;
    return r.from <= to && from <= r.to;
  });
  return {
    parentId,
    fromId: parent.children[from].id,
    toId: parent.children[to].id,
    overlap,
  };
}

/** 新建概要（调用方先用 checkSummaryRange 校验；文字为空时立即进入编辑） */
export function addSummary(doc: MindDoc, parentId: string, fromId: string, toId: string, text: string, id: string): MindDoc {
  const next = cloneDoc(doc);
  const parent = findNode(next.root, parentId);
  if (!parent) return doc;
  const cleaned = text.trim().slice(0, MAX_SUMMARY_LENGTH);
  if (!cleaned) return doc;
  const summary: NodeSummary = { id, fromId, toId, text: cleaned };
  parent.summaries = [...effectiveSummaries(parent), summary];
  return next;
}

export function setSummaryText(doc: MindDoc, parentId: string, summaryId: string, text: string): MindDoc {
  const parent = findNode(doc.root, parentId);
  if (!parent?.summaries) return doc;
  const cleaned = text.trim().slice(0, MAX_SUMMARY_LENGTH);
  const current = parent.summaries.find((s) => s.id === summaryId);
  if (!current) return doc;
  if (current.text === cleaned) return doc;
  const next = cloneDoc(doc);
  const np = findNode(next.root, parentId);
  if (!np?.summaries) return doc;
  if (cleaned) {
    const s = np.summaries.find((x) => x.id === summaryId);
    if (s) s.text = cleaned;
  } else {
    np.summaries = np.summaries.filter((s) => s.id !== summaryId);
    if (!np.summaries.length) delete np.summaries;
  }
  return next;
}

export function removeSummary(doc: MindDoc, parentId: string, summaryId: string): MindDoc {
  const parent = findNode(doc.root, parentId);
  if (!parent?.summaries?.some((s) => s.id === summaryId)) return doc;
  const next = cloneDoc(doc);
  const np = findNode(next.root, parentId);
  if (!np?.summaries) return doc;
  np.summaries = np.summaries.filter((s) => s.id !== summaryId);
  if (!np.summaries.length) delete np.summaries;
  return next;
}

/** 设置节点链接（null 删除） */
export function setLink(doc: MindDoc, id: string, link: string | null): MindDoc {
  const current = findNode(doc.root, id);
  if (!current) return doc;
  const cleaned = (link ?? '').trim().slice(0, MAX_LINK_LENGTH);
  if ((current.link ?? '') === cleaned) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, id);
  if (!node) return doc;
  if (cleaned) node.link = cleaned;
  else delete node.link;
  return next;
}

/** 解析节点链接：`x.mind#节点id` → { file, node }；其他返回 null */
export function parseNodeLink(link: string): { file: string; node: string } | null {
  const m = link.match(/^(.+?\.mind)#([A-Za-z0-9_-]{5,})$/);
  if (!m) return null;
  return { file: m[1], node: m[2] };
}


export function parseMind(text: string): ParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { doc: createDoc(), blank: true };

  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch (e) {
    throw new MindParseError(`不是合法的 JSON：${e instanceof Error ? e.message : String(e)}`);
  }
  if (!raw || typeof raw !== 'object') throw new MindParseError('根数据不是对象');
  const obj = raw as Record<string, unknown>;
  if (!obj.root || typeof obj.root !== 'object') throw new MindParseError('缺少 root 节点');
  const root = sanitizeNode(obj.root, new Set());
  const doc: MindDoc = { format: MIND_FORMAT, version: MIND_VERSION, root };
  if (typeof obj.layout === 'string' && LAYOUT_SET.has(obj.layout)) {
    doc.layout = obj.layout as LayoutKind;
  }
  if (typeof obj.edgeStyle === 'string' && EDGE_STYLE_SET.has(obj.edgeStyle)) {
    doc.edgeStyle = obj.edgeStyle as EdgeStyle;
  }
  if (typeof obj.theme === 'string' && THEME_SET.has(obj.theme)) {
    doc.theme = obj.theme as ThemeKind;
  }
  return { doc, blank: false };
}

export function serializeMind(doc: MindDoc): string {
  const out: Record<string, unknown> = {
    format: MIND_FORMAT,
    version: MIND_VERSION,
    root: doc.root,
  };
  if (doc.layout) out.layout = doc.layout;
  if (doc.edgeStyle) out.edgeStyle = doc.edgeStyle;
  if (doc.theme) out.theme = doc.theme;
  return JSON.stringify(out, null, 2);
}

/** 设置整图样式模板；传 null 回到「跟随主题」 */
export function setDocTheme(doc: MindDoc, theme: ThemeKind | null): MindDoc {
  if (doc.theme === (theme ?? undefined)) return doc;
  const next = cloneDoc(doc);
  if (theme) next.theme = theme;
  else delete next.theme;
  return next;
}

/** 设置导图结构与分支线风格（不传的字段保持原值；视觉设置也会落盘） */
export function setDocLayout(
  doc: MindDoc,
  patch: { layout?: LayoutKind; edgeStyle?: EdgeStyle },
): MindDoc {
  const nextLayout =
    patch.layout && LAYOUT_SET.has(patch.layout) ? patch.layout : doc.layout;
  const nextEdge =
    patch.edgeStyle && EDGE_STYLE_SET.has(patch.edgeStyle)
      ? patch.edgeStyle
      : doc.edgeStyle;
  if (nextLayout === doc.layout && nextEdge === doc.edgeStyle) return doc;
  const next = cloneDoc(doc);
  if (nextLayout) next.layout = nextLayout;
  else delete next.layout;
  if (nextEdge) next.edgeStyle = nextEdge;
  else delete next.edgeStyle;
  return next;
}

// ---------------------------------------------------------------------------
// 查询
// ---------------------------------------------------------------------------

export function findNode(root: MindNode, id: string): MindNode | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const r = findNode(c, id);
    if (r) return r;
  }
  return null;
}

export function findParent(root: MindNode, id: string): MindNode | null {
  for (const c of root.children) {
    if (c.id === id) return root;
    const r = findParent(c, id);
    if (r) return r;
  }
  return null;
}

export function subtreeIds(node: MindNode, out = new Set<string>()): Set<string> {
  out.add(node.id);
  for (const c of node.children) subtreeIds(c, out);
  return out;
}

export interface FlatNode {
  id: string;
  text: string;
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
  collapsed: boolean;
  done?: boolean;
  icon?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  highlight?: HighlightColor;
  note?: string;
  link?: string;
}

export function flattenVisible(doc: MindDoc): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (node: MindNode, depth: number, parentId: string | null): void => {
    out.push({
      id: node.id,
      text: node.text,
      depth,
      parentId,
      hasChildren: node.children.length > 0,
      collapsed: node.collapsed === true,
      done: node.done,
      icon: node.icon,
      bold: node.bold,
      italic: node.italic,
      underline: node.underline,
      highlight: node.highlight,
      note: node.note,
      link: node.link,
    });
    if (node.collapsed !== true) {
      for (const c of node.children) walk(c, depth + 1, node.id);
    }
  };
  walk(doc.root, 0, null);
  return out;
}

// 全部节点（无视折叠），大纲视图与搜索用
export function flattenAll(doc: MindDoc): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (node: MindNode, depth: number, parentId: string | null): void => {
    out.push({
      id: node.id,
      text: node.text,
      depth,
      parentId,
      hasChildren: node.children.length > 0,
      collapsed: node.collapsed === true,
      done: node.done,
      icon: node.icon,
      bold: node.bold,
      italic: node.italic,
      underline: node.underline,
      highlight: node.highlight,
      note: node.note,
      link: node.link,
    });
    for (const c of node.children) walk(c, depth + 1, node.id);
  };
  walk(doc.root, 0, null);
  return out;
}

/** 按出现顺序返回文字包含关键字的节点 id（大小写不敏感；空关键字返回空） */
export function searchNodes(doc: MindDoc, query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return flattenAll(doc)
    .filter((f) => f.text.toLowerCase().includes(q) || (f.note ?? '').toLowerCase().includes(q))
    .map((f) => f.id);
}

/** 从根到目标节点父级的祖先 id（不含目标本身），按从根往下顺序 */
export function ancestorIds(root: MindNode, id: string): string[] {
  const path: string[] = [];
  const walk = (node: MindNode): boolean => {
    if (node.id === id) return true;
    for (const c of node.children) {
      if (walk(c)) {
        path.push(node.id);
        return true;
      }
    }
    return false;
  };
  walk(root);
  return path.reverse();
}

/** 展开到目标节点：把它所有已折叠的祖先展开；无需改动或找不到节点时返回原文档 */
export function expandToNode(doc: MindDoc, id: string): MindDoc {
  if (!findNode(doc.root, id)) return doc;
  const collapsed = ancestorIds(doc.root, id).filter(
    (a) => findNode(doc.root, a)?.collapsed === true,
  );
  if (collapsed.length === 0) return doc;
  const next = cloneDoc(doc);
  for (const a of collapsed) {
    const node = findNode(next.root, a);
    if (node) delete node.collapsed;
  }
  return next;
}

// ---------------------------------------------------------------------------
// 变更（不可变）
// ---------------------------------------------------------------------------

export function updateText(doc: MindDoc, id: string, text: string): MindDoc {
  if (findNode(doc.root, id)?.text === text) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, id);
  if (!node) return doc;
  node.text = text;
  return next;
}

/** 切换删除线（幕布式「划掉」），只改样式不影响结构 */
export function toggleDone(doc: MindDoc, id: string): MindDoc {
  const target = findNode(doc.root, id);
  if (!target) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, id);
  if (!node) return doc;
  if (node.done) delete node.done;
  else node.done = true;
  return next;
}

/** 切换文字样式（加粗 / 斜体 / 下划线）：全为真则全部取消，否则全部打开 */
export function toggleTextStyle(doc: MindDoc, ids: string[], key: TextStyleKey): MindDoc {
  const targets = [...new Set(ids)].filter((id) => findNode(doc.root, id) !== null);
  if (targets.length === 0) return doc;
  const allOn = targets.every((id) => findNode(doc.root, id)?.[key] === true);
  const next = cloneDoc(doc);
  let changed = false;
  for (const id of targets) {
    const node = findNode(next.root, id);
    if (!node) continue;
    if (allOn) {
      if (node[key]) {
        delete node[key];
        changed = true;
      }
    } else if (node[key] !== true) {
      node[key] = true;
      changed = true;
    }
  }
  return changed ? next : doc;
}

/** 设置或清除节点文字高亮颜色（传 null 清除）；支持多选批量 */
export function setHighlight(
  doc: MindDoc,
  ids: string[],
  color: HighlightColor | null,
): MindDoc {
  const wanted = color && HIGHLIGHT_SET.has(color) ? color : null;
  const targets = [...new Set(ids)].filter((id) => {
    const node = findNode(doc.root, id);
    if (!node) return false;
    return (node.highlight ?? null) !== wanted;
  });
  if (targets.length === 0) return doc;
  const next = cloneDoc(doc);
  for (const id of targets) {
    const node = findNode(next.root, id);
    if (!node) continue;
    if (wanted) node.highlight = wanted as HighlightColor;
    else delete node.highlight;
  }
  return next;
}

/** 清除文字格式（加粗、斜体、下划线、划线、高亮），保留图标/文字/结构 */
export function clearTextFormat(doc: MindDoc, ids: string[]): MindDoc {
  const targets = [...new Set(ids)].filter((id) => {
    const node = findNode(doc.root, id);
    if (!node) return false;
    return !!(node.bold || node.italic || node.underline || node.done || node.highlight);
  });
  if (targets.length === 0) return doc;
  const next = cloneDoc(doc);
  for (const id of targets) {
    const node = findNode(next.root, id);
    if (!node) continue;
    delete node.bold;
    delete node.italic;
    delete node.underline;
    delete node.done;
    delete node.highlight;
  }
  return next;
}

/** 设置/清除节点前置图标（传 null 清除）；支持多选批量 */
export function setNodeIcon(doc: MindDoc, ids: string[], icon: string | null): MindDoc {
  const wanted = icon && /^[a-z0-9-]{1,40}$/.test(icon) ? icon : null;
  const targets = ids.filter((id) => {
    const n = findNode(doc.root, id);
    if (!n) return false;
    return (n.icon ?? null) !== wanted;
  });
  if (targets.length === 0) return doc;
  const next = cloneDoc(doc);
  for (const id of targets) {
    const node = findNode(next.root, id);
    if (!node) continue;
    if (wanted) node.icon = wanted;
    else delete node.icon;
  }
  return next;
}

/** 批量设置删除线；value 省略表示逐个取反 */
/** 设置节点备注（去除首尾空白；空字符串即删除）；未变化返回原文档 */
export function setNote(doc: MindDoc, id: string, note: string | null): MindDoc {
  const current = findNode(doc.root, id);
  if (!current) return doc;
  const cleaned = (note ?? '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_NOTE_LENGTH);
  if ((current.note ?? '') === cleaned) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, id);
  if (!node) return doc;
  if (cleaned) node.note = cleaned;
  else delete node.note;
  return next;
}

export function setDone(doc: MindDoc, ids: string[], value?: boolean): MindDoc {
  let next = doc;
  for (const id of ids) {
    const node = findNode(next.root, id);
    if (!node) continue;
    const want = value ?? !node.done;
    if ((node.done === true) === want) continue;
    next = toggleDone(next, id);
  }
  return next;
}

export function toggleCollapse(doc: MindDoc, id: string): MindDoc {
  const target = findNode(doc.root, id);
  if (!target || target.children.length === 0) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, id);
  if (!node) return doc;
  if (node.collapsed) delete node.collapsed;
  else node.collapsed = true;
  return next;
}

export function setCollapsed(doc: MindDoc, id: string, collapsed: boolean): MindDoc {
  const target = findNode(doc.root, id);
  if (!target || target.children.length === 0) return doc;
  if ((target.collapsed === true) === collapsed) return doc;
  const next = cloneDoc(doc);
  const node = findNode(next.root, id);
  if (!node) return doc;
  if (collapsed) node.collapsed = true;
  else delete node.collapsed;
  return next;
}

export interface AddResult {
  doc: MindDoc;
  nodeId: string;
}

export function addChild(doc: MindDoc, parentId: string, text = ''): AddResult {
  const parent = findNode(doc.root, parentId);
  if (!parent) return { doc, nodeId: '' };
  const next = cloneDoc(doc);
  const target = findNode(next.root, parentId);
  if (!target) return { doc, nodeId: '' };
  const child = createNode(text);
  target.children.push(child);
  delete target.collapsed; // 新增子节点时自动展开父节点
  return { doc: next, nodeId: child.id };
}

export function addSibling(doc: MindDoc, siblingId: string, text = ''): AddResult {
  const parent = findParent(doc.root, siblingId);
  if (!parent) return { doc, nodeId: '' }; // 根节点没有兄弟
  const next = cloneDoc(doc);
  const target = findParent(next.root, siblingId);
  if (!target) return { doc, nodeId: '' };
  const idx = target.children.findIndex((c) => c.id === siblingId);
  const node = createNode(text);
  target.children.splice(idx + 1, 0, node);
  return { doc: next, nodeId: node.id };
}

/** 在指定节点之前插入同级节点（与 addSibling 对应） */
export function addSiblingBefore(doc: MindDoc, siblingId: string, text = ''): AddResult {
  const parent = findParent(doc.root, siblingId);
  if (!parent) return { doc, nodeId: '' };
  const next = cloneDoc(doc);
  const target = findParent(next.root, siblingId);
  if (!target) return { doc, nodeId: '' };
  const idx = target.children.findIndex((c) => c.id === siblingId);
  const node = createNode(text);
  target.children.splice(idx, 0, node);
  return { doc: next, nodeId: node.id };
}

export interface RemoveResult {
  doc: MindDoc;
  removed: boolean;
}

export function removeNode(doc: MindDoc, id: string): RemoveResult {
  if (doc.root.id === id) return { doc, removed: false };
  if (!findNode(doc.root, id)) return { doc, removed: false };
  const next = cloneDoc(doc);
  const parent = findParent(next.root, id);
  if (!parent) return { doc, removed: false };
  parent.children = parent.children.filter((c) => c.id !== id);
  return { doc: next, removed: true };
}

export interface RemoveManyResult {
  doc: MindDoc;
  removed: boolean;
  count: number;
}

/** 批量删除：忽略根节点，并自动跳过“祖先也在集合里”的节点（删除祖先时子节点随之移除）。 */
export function removeNodes(doc: MindDoc, ids: Iterable<string>): RemoveManyResult {
  const set = new Set(ids);
  set.delete(doc.root.id);
  if (set.size === 0) return { doc, removed: false, count: 0 };

  const targets = [...set].filter((id) => {
    if (!findNode(doc.root, id)) return false;
    let p = findParent(doc.root, id);
    while (p) {
      if (set.has(p.id)) return false;
      p = findParent(doc.root, p.id);
    }
    return true;
  });
  if (targets.length === 0) return { doc, removed: false, count: 0 };

  const next = cloneDoc(doc);
  let count = 0;
  for (const id of targets) {
    const parent = findParent(next.root, id);
    if (!parent) continue;
    parent.children = parent.children.filter((c) => c.id !== id);
    count++;
  }
  return count > 0
    ? { doc: next, removed: true, count }
    : { doc, removed: false, count: 0 };
}

export function moveNode(doc: MindDoc, id: string, newParentId: string, index: number): MindDoc {
  if (id === newParentId) return doc;
  const node = findNode(doc.root, id);
  if (!node) return doc;
  if (doc.root.id === id) return doc; // 根节点不能移动
  if (subtreeIds(node).has(newParentId)) return doc; // 不能移进自己的子树
  if (!findNode(doc.root, newParentId)) return doc;

  const next = cloneDoc(doc);
  const oldParent = findParent(next.root, id);
  const moving = findNode(next.root, id);
  if (!oldParent || !moving) return doc;
  oldParent.children = oldParent.children.filter((c) => c.id !== id);
  const newParent = findNode(next.root, newParentId);
  if (!newParent) return doc;
  const clamped = Math.max(0, Math.min(index, newParent.children.length));
  newParent.children.splice(clamped, 0, moving);
  delete newParent.collapsed;
  return next;
}

/** 缩进（幕布 Tab）：成为上一个兄弟节点的最后一个子节点 */
export function indentNode(doc: MindDoc, id: string): MindDoc {
  const parent = findParent(doc.root, id);
  if (!parent) return doc;
  const idx = parent.children.findIndex((c) => c.id === id);
  if (idx <= 0) return doc;
  const prevId = parent.children[idx - 1].id;

  const next = cloneDoc(doc);
  const nParent = findParent(next.root, id);
  if (!nParent) return doc;
  const nIdx = nParent.children.findIndex((c) => c.id === id);
  const [moving] = nParent.children.splice(nIdx, 1);
  const prev = findNode(next.root, prevId);
  if (!moving || !prev) return doc;
  prev.children.push(moving);
  delete prev.collapsed;
  return next;
}

/** 提升（幕布 Shift+Tab）：移动到父节点之后，成为父节点的兄弟 */
export function outdentNode(doc: MindDoc, id: string): MindDoc {
  const parent = findParent(doc.root, id);
  if (!parent) return doc;
  const grand = findParent(doc.root, parent.id);
  if (!grand) return doc; // 父节点是根，无法提升

  const next = cloneDoc(doc);
  const nParent = findParent(next.root, id);
  if (!nParent) return doc;
  const nIdx = nParent.children.findIndex((c) => c.id === id);
  const [moving] = nParent.children.splice(nIdx, 1);
  const nGrand = findParent(next.root, nParent.id);
  if (!moving || !nGrand) return doc;
  const pIdx = nGrand.children.findIndex((c) => c.id === nParent.id);
  nGrand.children.splice(pIdx + 1, 0, moving);
  return next;
}

/** 同级上下移动；delta=-1 上移，+1 下移 */
export function moveSibling(doc: MindDoc, id: string, delta: -1 | 1): MindDoc {
  const parent = findParent(doc.root, id);
  if (!parent) return doc;
  const idx = parent.children.findIndex((c) => c.id === id);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= parent.children.length) return doc;
  const next = cloneDoc(doc);
  const nParent = findParent(next.root, id);
  if (!nParent) return doc;
  const [item] = nParent.children.splice(idx, 1);
  nParent.children.splice(target, 0, item);
  return next;
}

/** 把 id 移动到 refId 之后，成为 refId 的下一个兄弟（拖动落点用） */
export function moveAfterSibling(doc: MindDoc, id: string, refId: string): MindDoc {
  if (id === refId) return doc;
  if (doc.root.id === id) return doc;
  const node = findNode(doc.root, id);
  const ref = findNode(doc.root, refId);
  if (!node || !ref) return doc;
  if (subtreeIds(node).has(refId)) return doc; // 不能挪到自己后代之后
  if (!findParent(doc.root, refId)) return doc; // ref 是根则无兄弟

  const next = cloneDoc(doc);
  const moving = findNode(next.root, id);
  const oldParent = findParent(next.root, id);
  if (!moving || !oldParent) return doc;
  oldParent.children = oldParent.children.filter((c) => c.id !== id);

  const nRefParent = findParent(next.root, refId);
  const nRef = findNode(next.root, refId);
  if (!nRef || !nRefParent) return doc;
  const idx = nRefParent.children.findIndex((c) => c.id === refId);
  nRefParent.children.splice(idx + 1, 0, moving);
  delete nRefParent.collapsed;
  return next;
}

// ---------------------------------------------------------------------------
// 布局（纯函数）：向右的逻辑树。sizes 由视图测量后传入，测试里传桩值。
// ---------------------------------------------------------------------------

export interface NodeSize {
  width: number;
  height: number;
}

export interface LayoutBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  parentId: string | null;
}

export interface LayoutEdge {
  fromId: string;
  toId: string;
}

export interface LayoutResult {
  boxes: Map<string, LayoutBox>;
  edges: LayoutEdge[];
  width: number;
  height: number;
}

export interface LayoutOptions {
  hGap?: number;
  vGap?: number;
  padding?: number;
}

export const ORG_LEVEL_GAP = 44;
export const ORG_SIBLING_GAP = 32;
/** 同级节点上下间距默认值（向右/向左/左右分布共用）；较紧凑，避免长列表下拉伸过散 */
export const DEFAULT_VGAP = 10;

function makeExtent(sizeOf: (node: MindNode) => NodeSize, vGap: number): (node: MindNode) => number {
  const cache = new Map<string, number>();
  const extentOf = (node: MindNode): number => {
    const cached = cache.get(node.id);
    if (cached !== undefined) return cached;
    const own = sizeOf(node).height;
    if (node.collapsed === true || node.children.length === 0) {
      cache.set(node.id, own);
      return own;
    }
    let sum = 0;
    node.children.forEach((c, i) => {
      sum += extentOf(c);
      if (i < node.children.length - 1) sum += vGap;
    });
    const result = Math.max(own, sum);
    cache.set(node.id, result);
    return result;
  };
  return extentOf;
}

function makeTreeWidth(sizeOf: (node: MindNode) => NodeSize, hGap: number): (node: MindNode) => number {
  const cache = new Map<string, number>();
  const widthOf = (node: MindNode): number => {
    const cached = cache.get(node.id);
    if (cached !== undefined) return cached;
    const own = sizeOf(node).width;
    if (node.collapsed === true || node.children.length === 0) {
      cache.set(node.id, own);
      return own;
    }
    let maxChild = 0;
    for (const c of node.children) maxChild = Math.max(maxChild, widthOf(c));
    const result = own + hGap + maxChild;
    cache.set(node.id, result);
    return result;
  };
  return widthOf;
}

function layoutRightwardWith(
  doc: MindDoc,
  sizeOf: (node: MindNode) => NodeSize,
  opts: LayoutOptions,
): LayoutResult {
  const hGap = opts.hGap ?? 44;
  const vGap = opts.vGap ?? DEFAULT_VGAP;
  const padding = opts.padding ?? 32;
  const boxes = new Map<string, LayoutBox>();
  const edges: LayoutEdge[] = [];
  const extentOf = makeExtent(sizeOf, vGap);

  // 每一组兄弟节点紧跟在各自父节点右侧（同一父节点的兄弟同列，
  // 不同父节点的同深度节点不强行对齐同一列，避免宽节点撑开整层空白）
  const place = (node: MindNode, depth: number, x: number, top: number): void => {
    const s = sizeOf(node);
    const ext = extentOf(node);
    const visibleChildren = node.collapsed === true ? [] : node.children;

    if (visibleChildren.length === 0) {
      const y = top + (ext - s.height) / 2;
      boxes.set(node.id, {
        id: node.id,
        x,
        y,
        width: s.width,
        height: s.height,
        depth,
        parentId: null,
      });
      return;
    }

    let childrenSum = 0;
    visibleChildren.forEach((c, i) => {
      childrenSum += extentOf(c);
      if (i < visibleChildren.length - 1) childrenSum += vGap;
    });
    const childX = x + s.width + hGap;
    let cursor = top + (ext - childrenSum) / 2;
    let firstCenterY = 0;
    let lastCenterY = 0;
    visibleChildren.forEach((c, i) => {
      place(c, depth + 1, childX, cursor);
      const cb = boxes.get(c.id);
      if (cb) {
        const cy = cb.y + cb.height / 2;
        if (i === 0) firstCenterY = cy;
        lastCenterY = cy;
        edges.push({ fromId: node.id, toId: c.id });
        cb.parentId = node.id;
      }
      cursor += extentOf(c) + vGap;
    });

    const centerY = (firstCenterY + lastCenterY) / 2;
    boxes.set(node.id, {
      id: node.id,
      x,
      y: centerY - s.height / 2,
      width: s.width,
      height: s.height,
      depth,
      parentId: null,
    });
  };

  place(doc.root, 0, padding, padding);

  let width = 0;
  let height = 0;
  boxes.forEach((b) => {
    width = Math.max(width, b.x + b.width);
    height = Math.max(height, b.y + b.height);
  });
  width += padding;
  height += padding;
  return { boxes, edges, width, height };
}

/** 向右逻辑图（默认）：父在左，子节点在右 */
export function layoutRightward(
  doc: MindDoc,
  sizeOf: (node: MindNode) => NodeSize,
  opts: LayoutOptions = {},
): LayoutResult {
  return layoutRightwardWith(doc, sizeOf, opts);
}

/** 向左逻辑图：向右布局整体水平镜像 */
export function layoutLeftward(
  doc: MindDoc,
  sizeOf: (node: MindNode) => NodeSize,
  opts: LayoutOptions = {},
): LayoutResult {
  const base = layoutRightwardWith(doc, sizeOf, opts);
  const boxes = new Map<string, LayoutBox>();
  for (const [id, b] of base.boxes) {
    boxes.set(id, { ...b, x: base.width - (b.x + b.width) });
  }
  return { boxes, edges: base.edges, width: base.width, height: base.height };
}

/** 思维导图（左右分布）：根居中，前一半子节点在右、后一半在左，各自向外展开 */
export function layoutMindMap(
  doc: MindDoc,
  sizeOf: (node: MindNode) => NodeSize,
  opts: LayoutOptions = {},
): LayoutResult {
  const hGap = opts.hGap ?? 44;
  const vGap = opts.vGap ?? DEFAULT_VGAP;
  const padding = opts.padding ?? 32;
  const boxes = new Map<string, LayoutBox>();
  const edges: LayoutEdge[] = [];
  const extentOf = makeExtent(sizeOf, vGap);
  const treeWidth = makeTreeWidth(sizeOf, hGap);

  const placeSide = (
    node: MindNode,
    dir: 'left' | 'right',
    anchor: number,
    top: number,
    depth: number,
  ): void => {
    const s = sizeOf(node);
    const ext = extentOf(node);
    const x = dir === 'right' ? anchor : anchor - s.width;
    const children = node.collapsed === true ? [] : node.children;
    if (children.length === 0) {
      boxes.set(node.id, {
        id: node.id,
        x,
        y: top + (ext - s.height) / 2,
        width: s.width,
        height: s.height,
        depth,
        parentId: null,
      });
      return;
    }
    let childrenSum = 0;
    children.forEach((c, i) => {
      childrenSum += extentOf(c);
      if (i < children.length - 1) childrenSum += vGap;
    });
    const childAnchor = dir === 'right' ? x + s.width + hGap : x - hGap;
    let cursor = top + (ext - childrenSum) / 2;
    let firstCy = 0;
    let lastCy = 0;
    children.forEach((c, i) => {
      placeSide(c, dir, childAnchor, cursor, depth + 1);
      const cb = boxes.get(c.id);
      if (cb) {
        const cy = cb.y + cb.height / 2;
        if (i === 0) firstCy = cy;
        lastCy = cy;
        cb.parentId = node.id;
        edges.push({ fromId: node.id, toId: c.id });
      }
      cursor += extentOf(c) + vGap;
    });
    const centerY = (firstCy + lastCy) / 2;
    boxes.set(node.id, {
      id: node.id,
      x,
      y: centerY - s.height / 2,
      width: s.width,
      height: s.height,
      depth,
      parentId: null,
    });
  };

  const groupHeight = (nodes: MindNode[]): number => {
    if (nodes.length === 0) return 0;
    let h = 0;
    nodes.forEach((n, i) => {
      h += extentOf(n);
      if (i < nodes.length - 1) h += vGap;
    });
    return h;
  };

  const rootSize = sizeOf(doc.root);
  const kids = doc.root.collapsed === true ? [] : doc.root.children;
  const split = Math.ceil(kids.length / 2);
  const rightKids = kids.slice(0, split);
  const leftKids = kids.slice(split);
  const rightW = rightKids.reduce((m, n) => Math.max(m, treeWidth(n)), 0);
  const leftW = leftKids.reduce((m, n) => Math.max(m, treeWidth(n)), 0);
  const rightH = groupHeight(rightKids);
  const leftH = groupHeight(leftKids);
  const contentH = Math.max(rootSize.height, rightH, leftH);
  const rootLeft =
    padding + leftW + (leftKids.length > 0 ? hGap : 0);
  const rootRight = rootLeft + rootSize.width;
  const contentW =
    leftW +
    (leftKids.length > 0 ? hGap : 0) +
    rootSize.width +
    (rightKids.length > 0 ? hGap : 0) +
    rightW;
  const centerY = padding + contentH / 2;

  if (leftKids.length > 0) {
    const leftAnchor = rootLeft - hGap;
    let cursor = centerY - leftH / 2;
    for (const c of leftKids) {
      placeSide(c, 'left', leftAnchor, cursor, 1);
      const cb = boxes.get(c.id);
      if (cb) cb.parentId = doc.root.id;
      edges.push({ fromId: doc.root.id, toId: c.id });
      cursor += extentOf(c) + vGap;
    }
  }
  if (rightKids.length > 0) {
    const rightAnchor = rootRight + hGap;
    let cursor = centerY - rightH / 2;
    for (const c of rightKids) {
      placeSide(c, 'right', rightAnchor, cursor, 1);
      const cb = boxes.get(c.id);
      if (cb) cb.parentId = doc.root.id;
      edges.push({ fromId: doc.root.id, toId: c.id });
      cursor += extentOf(c) + vGap;
    }
  }
  boxes.set(doc.root.id, {
    id: doc.root.id,
    x: rootLeft,
    y: centerY - rootSize.height / 2,
    width: rootSize.width,
    height: rootSize.height,
    depth: 0,
    parentId: null,
  });

  return {
    boxes,
    edges,
    width: contentW + padding * 2,
    height: contentH + padding * 2,
  };
}

/** 组织结构图（向下）：根在上，子节点横向排在父节点下方并各自居中 */
export function layoutOrg(
  doc: MindDoc,
  sizeOf: (node: MindNode) => NodeSize,
  opts: LayoutOptions = {},
): LayoutResult {
  const padding = opts.padding ?? 32;
  const boxes = new Map<string, LayoutBox>();
  const edges: LayoutEdge[] = [];
  const widthCache = new Map<string, number>();
  const heightCache = new Map<string, number>();

  const subtreeWidth = (node: MindNode): number => {
    const cached = widthCache.get(node.id);
    if (cached !== undefined) return cached;
    const own = sizeOf(node).width;
    const children = node.collapsed === true ? [] : node.children;
    if (children.length === 0) {
      widthCache.set(node.id, own);
      return own;
    }
    let sum = 0;
    children.forEach((c, i) => {
      sum += subtreeWidth(c);
      if (i < children.length - 1) sum += ORG_SIBLING_GAP;
    });
    const result = Math.max(own, sum);
    widthCache.set(node.id, result);
    return result;
  };

  const subtreeHeight = (node: MindNode): number => {
    const cached = heightCache.get(node.id);
    if (cached !== undefined) return cached;
    const own = sizeOf(node).height;
    const children = node.collapsed === true ? [] : node.children;
    if (children.length === 0) {
      heightCache.set(node.id, own);
      return own;
    }
    let maxChild = 0;
    for (const c of children) maxChild = Math.max(maxChild, subtreeHeight(c));
    const result = own + ORG_LEVEL_GAP + maxChild;
    heightCache.set(node.id, result);
    return result;
  };

  const place = (node: MindNode, blockLeft: number, top: number, depth: number): void => {
    const s = sizeOf(node);
    const bw = subtreeWidth(node);
    const x = blockLeft + (bw - s.width) / 2;
    boxes.set(node.id, {
      id: node.id,
      x,
      y: top,
      width: s.width,
      height: s.height,
      depth,
      parentId: null,
    });
    const children = node.collapsed === true ? [] : node.children;
    if (children.length === 0) return;
    let total = 0;
    children.forEach((c, i) => {
      total += subtreeWidth(c);
      if (i < children.length - 1) total += ORG_SIBLING_GAP;
    });
    let cursor = blockLeft + (bw - total) / 2;
    const childTop = top + s.height + ORG_LEVEL_GAP;
    for (const c of children) {
      const cw = subtreeWidth(c);
      place(c, cursor, childTop, depth + 1);
      const cb = boxes.get(c.id);
      if (cb) cb.parentId = node.id;
      edges.push({ fromId: node.id, toId: c.id });
      cursor += cw + ORG_SIBLING_GAP;
    }
  };

  const rootW = subtreeWidth(doc.root);
  const rootH = subtreeHeight(doc.root);
  place(doc.root, padding, padding, 0);
  return {
    boxes,
    edges,
    width: rootW + padding * 2,
    height: rootH + padding * 2,
  };
}

/** 按文档记录的结构选择布局（缺省向右逻辑图） */
export function layoutTree(
  doc: MindDoc,
  sizeOf: (node: MindNode) => NodeSize,
  opts: LayoutOptions = {},
): LayoutResult {
  switch (doc.layout ?? 'right') {
    case 'left':
      return layoutLeftward(doc, sizeOf, opts);
    case 'mindmap':
      return layoutMindMap(doc, sizeOf, opts);
    case 'org':
      return layoutOrg(doc, sizeOf, opts);
    default:
      return layoutRightward(doc, sizeOf, opts);
  }
}
