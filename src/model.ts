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
  /** 节点卡片宽度（可选，导图节点像素宽；缺省按内容自动收窄，最大 274px） */
  width?: number;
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

/** 导图节点可手动调整的宽度范围（像素，100% 缩放下的世界坐标） */
export const MIN_NODE_WIDTH = 96;
export const MAX_NODE_WIDTH = 720;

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
/** 整图形式主题（只改节点形态与默认连线，不维护独立配色）；缺省 = simple 素简 */
export const THEME_KINDS = ['simple', 'card', 'underline'] as const;
export type ThemeKind = (typeof THEME_KINDS)[number];
const THEME_SET = new Set<string>(THEME_KINDS);
/** 每套形式主题默认搭配的分支线；用户仍可单独手动切换 */
export const THEME_DEFAULT_EDGE: Record<ThemeKind, EdgeStyle> = {
  simple: 'elbow',
  card: 'curve',
  underline: 'curve',
};
/** 整图配色（独立于形式主题；缺省 = auto 跟随 Obsidian 主题强调色） */
export const PALETTE_KINDS = ['paper', 'mist'] as const;
export type PaletteKind = (typeof PALETTE_KINDS)[number];
const PALETTE_SET = new Set<string>(PALETTE_KINDS);

export interface MindDoc {
  format: typeof MIND_FORMAT;
  version: typeof MIND_VERSION;
  root: MindNode;
  /** 导图结构（可选，默认 right 向右逻辑图） */
  layout?: LayoutKind;
  /** 分支线风格（可选，默认 elbow 折线） */
  edgeStyle?: EdgeStyle;
  /** 形式主题（可选，缺省为 simple 素简） */
  theme?: ThemeKind;
  /** 配色（可选，缺省为跟随 Obsidian 主题强调色 auto） */
  palette?: PaletteKind;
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
  if (typeof obj.width === 'number' && Number.isFinite(obj.width)) {
    node.width = clampNodeWidth(obj.width);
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
  if (typeof obj.palette === 'string' && PALETTE_SET.has(obj.palette)) {
    doc.palette = obj.palette as PaletteKind;
  }
  // 旧版 paper / ink / sage / slate 配色模板已移除：读取到旧值时按默认素简处理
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
  if (doc.palette) out.palette = doc.palette;
  return JSON.stringify(out, null, 2);
}

/** 设置整图形式主题；传 null 回到默认素简 */
export function setDocTheme(doc: MindDoc, theme: ThemeKind | null): MindDoc {
  if (doc.theme === (theme ?? undefined)) return doc;
  const next = cloneDoc(doc);
  if (theme) next.theme = theme;
  else delete next.theme;
  return next;
}

/** 设置整图配色；传 null 回到默认跟随 Obsidian 主题 */
export function setDocPalette(doc: MindDoc, palette: PaletteKind | null): MindDoc {
  if (doc.palette === (palette ?? undefined)) return doc;
  const next = cloneDoc(doc);
  if (palette) next.palette = palette;
  else delete next.palette;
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

function clampNodeWidth(width: number): number {
  return Math.max(MIN_NODE_WIDTH, Math.min(MAX_NODE_WIDTH, Math.round(width)));
}

/** 设置或清除节点宽度（传 null 恢复按内容自适应）；超出范围时夹到 [MIN_NODE_WIDTH, MAX_NODE_WIDTH] */
export function setNodeWidth(doc: MindDoc, id: string, width: number | null): MindDoc {
  const node = findNode(doc.root, id);
  if (!node) return doc;
  const next = width == null ? null : Number.isFinite(width) ? clampNodeWidth(width) : undefined;
  if (next === undefined || (node.width ?? null) === next) return doc;
  const out = cloneDoc(doc);
  const target = findNode(out.root, id);
  if (!target) return doc;
  if (next == null) delete target.width;
  else target.width = next;
  return out;
}

/** 拖动节点宽度手柄时，候选宽度与其他节点宽度差值不超过该像素即吸附对齐 */
export const WIDTH_SNAP_THRESHOLD = 6;

export interface WidthSnapResult {
  /** 吸附后（或未命中参考线时原样）的宽度，已夹到 [MIN_NODE_WIDTH, MAX_NODE_WIDTH] */
  width: number;
  /** 命中的参考宽度（即吸附到的宽度）；未吸附为 null */
  snappedTo: number | null;
}

/**
 * 调宽吸附：候选宽度与任一参考宽度相差 ≤ threshold 时，吸附到差值最小的参考宽度。
 * 参考宽度一般传入其他可见节点的实测宽度；非有限值或非正数忽略。
 */
export function snapNodeWidth(
  candidate: number,
  referenceWidths: Iterable<number>,
  threshold = WIDTH_SNAP_THRESHOLD,
): WidthSnapResult {
  const width = clampNodeWidth(Number.isFinite(candidate) ? candidate : MIN_NODE_WIDTH);
  let best: number | null = null;
  let bestDiff = Infinity;
  for (const raw of referenceWidths) {
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const ref = clampNodeWidth(raw);
    const diff = Math.abs(ref - width);
    if (diff <= threshold && diff < bestDiff) {
      best = ref;
      bestDiff = diff;
    }
  }
  return best === null ? { width, snappedTo: null } : { width: best, snappedTo: best };
}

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
    if (wanted) node.highlight = wanted;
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

/**
 * 按规则批量设置折叠态：rule 返回 true 收起 / false 展开 / null 保持不变。
 * 只真有变化时才返回新文档，否则原样返回（commit 靠引用相等判断无操作）。
 */
function mapCollapsed(
  doc: MindDoc,
  rule: (node: MindNode, depth: number) => boolean | null,
): MindDoc {
  let changed = false;
  const out = cloneDoc(doc);
  const walk = (node: MindNode, depth: number): void => {
    if (node.children.length > 0) {
      const want = rule(node, depth);
      if (want === true && node.collapsed !== true) {
        node.collapsed = true;
        changed = true;
      } else if (want === false && node.collapsed) {
        delete node.collapsed;
        changed = true;
      }
    }
    for (const c of node.children) walk(c, depth + 1);
  };
  walk(out.root, 0);
  return changed ? out : doc;
}

/** 全部折叠：所有有子节点的节点收起（根节点始终可见） */
export function collapseAll(doc: MindDoc): MindDoc {
  return mapCollapsed(doc, () => true);
}

/** 全部展开：清掉所有折叠标记 */
export function expandAll(doc: MindDoc): MindDoc {
  return mapCollapsed(doc, () => false);
}

/**
 * 展开到第 level 层（根为第 0 层）：只保留 0..level 层的节点可见，
 * level 及更深的节点收起；level <= 0 等同全部折叠。
 */
export function expandToDepth(doc: MindDoc, level: number): MindDoc {
  const n = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
  return mapCollapsed(doc, (_node, depth) => depth >= n);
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

export interface OutlineLine {
  text: string;
  depth: number;
  done?: boolean;
}

/** Markdown 列表标记：`- ` / `* ` / `+ ` / `1. ` / `1) `，可跟任务框 `[ ]` / `[x]` */
const OUTLINE_MARKER_RE = /^(?:[-*+]|\d+[.)])(?:\s+(?:\[([ xX])\]\s+)?|$)/;

/** 读取行首缩进宽度：空格 1、制表符 4、全角空格 2 */
function leadingIndent(line: string): { indent: number; rest: string } {
  let indent = 0;
  let i = 0;
  for (; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === ' ') indent += 1;
    else if (ch === '\t') indent += 4;
    else if (ch === '\u3000') indent += 2;
    else break;
  }
  return { indent, rest: line.slice(i) };
}

/**
 * 解析粘贴的多行文本为带层级的条目（纯函数）：
 * - 识别缩进（空格 / 制表符 / 全角空格）与 Markdown 列表标记（- * + 1. / 1)），剥离标记与空白；
 * - 按缩进深浅栈式归层级：第 1 条为第 0 层，缩进变深进下一层、变浅回到对应祖先层；
 * - 完全没有缩进时全部保持第 0 层（平级）；空行忽略；
 * - 任务框 `[x]` 记 done，`[ ]` 记普通节点。
 */
export function parseIndentedOutline(raw: string): OutlineLine[] {
  const entries: { indent: number; text: string; done?: boolean }[] = [];
  for (const rawLine of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const { indent, rest } = leadingIndent(rawLine);
    let content = rest.trim();
    if (!content) continue;
    let done: boolean | undefined;
    const marker = content.match(OUTLINE_MARKER_RE);
    if (marker) {
      content = content.slice(marker[0].length).trim();
      if (marker[1] !== undefined) done = marker[1].toLowerCase() === 'x';
    }
    if (!content) continue;
    entries.push(done === undefined ? { indent, text: content } : { indent, text: content, done });
  }
  const levels: number[] = [];
  const out: OutlineLine[] = [];
  for (const entry of entries) {
    while (levels.length > 0 && entry.indent < levels[levels.length - 1]) levels.pop();
    if (levels.length === 0 || entry.indent > levels[levels.length - 1]) levels.push(entry.indent);
    const item: OutlineLine = { text: entry.text, depth: levels.length - 1 };
    if (entry.done !== undefined) item.done = entry.done;
    out.push(item);
  }
  return out;
}

export interface PasteOutlineResult {
  doc: MindDoc;
  /** 新建的全部节点 id（按粘贴顺序） */
  ids: string[];
  /** 最后一个新建节点 id；没有可粘贴内容时为空串 */
  lastId: string;
}

/**
 * 把多行文本按缩进层级挂成 parentId 下的子树（一次克隆、一次提交）；
 * 无缩进的文本按原有行为全部成为 parentId 的直接子节点。
 */
export function pasteIndentedOutline(doc: MindDoc, parentId: string, raw: string): PasteOutlineResult {
  const items = parseIndentedOutline(raw);
  if (items.length === 0 || !findNode(doc.root, parentId)) return { doc, ids: [], lastId: '' };
  const next = cloneDoc(doc);
  const target = findNode(next.root, parentId);
  if (!target) return { doc, ids: [], lastId: '' };
  delete target.collapsed; // 粘贴子节点时自动展开父节点
  const stack: { depth: number; node: MindNode }[] = [];
  const ids: string[] = [];
  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1].depth >= item.depth) stack.pop();
    const parent = stack.length > 0 ? stack[stack.length - 1].node : target;
    const node = createNode(item.text);
    if (item.done) node.done = true;
    parent.children.push(node);
    stack.push({ depth: item.depth, node });
    ids.push(node.id);
  }
  return { doc: next, ids, lastId: ids[ids.length - 1] };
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

/**
 * 把 id 移到 refId 的前/后，成为 refId 的同级兄弟（拖动排序与菜单上移/下移共用）。
 * 原位移动（已经紧邻目标）直接返回原 doc，不产生多余撤销步。
 */
export function moveSiblingRelative(
  doc: MindDoc,
  id: string,
  refId: string,
  position: 'before' | 'after',
): MindDoc {
  if (id === refId) return doc;
  if (doc.root.id === id) return doc;
  const node = findNode(doc.root, id);
  const ref = findNode(doc.root, refId);
  if (!node || !ref) return doc;
  if (subtreeIds(node).has(refId)) return doc; // 不能挪到自己后代前/后
  const oldParent = findParent(doc.root, id);
  const refParent = findParent(doc.root, refId);
  if (!oldParent || !refParent) return doc; // ref 是根则无兄弟

  // 原位 no-op：同父且插入位置等于当前下标
  if (oldParent.id === refParent.id) {
    const oldIdx = oldParent.children.findIndex((c) => c.id === id);
    const refIdx = refParent.children.findIndex((c) => c.id === refId);
    const insertAt = refIdx + (position === 'after' ? 1 : 0) - (oldIdx < refIdx ? 1 : 0);
    if (insertAt === oldIdx) return doc;
  }

  const next = cloneDoc(doc);
  const moving = findNode(next.root, id);
  const nOldParent = findParent(next.root, id);
  if (!moving || !nOldParent) return doc;
  nOldParent.children = nOldParent.children.filter((c) => c.id !== id);

  const nRefParent = findParent(next.root, refId);
  if (!nRefParent) return doc;
  const idx = nRefParent.children.findIndex((c) => c.id === refId);
  if (idx < 0) return doc;
  nRefParent.children.splice(position === 'before' ? idx : idx + 1, 0, moving);
  delete nRefParent.collapsed;
  return next;
}

/** 把 id 移动到 refId 之前，成为 refId 的前一个兄弟（拖动落点用） */
export function moveBeforeSibling(doc: MindDoc, id: string, refId: string): MindDoc {
  return moveSiblingRelative(doc, id, refId, 'before');
}

/** 把 id 移动到 refId 之后，成为 refId 的下一个兄弟（拖动落点用） */
export function moveAfterSibling(doc: MindDoc, id: string, refId: string): MindDoc {
  return moveSiblingRelative(doc, id, refId, 'after');
}

/**
 * 节点拖拽落点判定（屏幕像素，三区）：前缘带 → 插到目标之前，后缘带 → 插到目标之后，中间 → 成为目标子节点。
 * 右/左/思维导图兄弟上下排，传入 y 与节点高度；组织结构图兄弟左右排，传入 x 与节点宽度。
 * 边缘带取对应边长的 32%（夹在 5–16px，且不超过边长 1/3）；根节点没有兄弟，恒为 child。
 */
export type DropPosition = 'child' | 'before' | 'after';

export function resolveDropPosition(
  offset: number,
  extent: number,
  isRoot = false,
  isLeaf = false,
): DropPosition {
  if (isRoot) return 'child';
  const h = Math.max(1, extent);
  // 末级节点没有子节点：前后插入带放大到 40%，中间只留 20% 作为子节点落点
  if (isLeaf) {
    const band = h * 0.4;
    if (offset < band) return 'before';
    if (offset > h - band) return 'after';
    return 'child';
  }
  const band = Math.min(16, Math.max(5, h * 0.32), h / 3);
  if (offset < band) return 'before';
  if (offset > h - band) return 'after';
  return 'child';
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

  const shiftSubtree = (node: MindNode, dy: number): void => {
    const b = boxes.get(node.id);
    if (b) b.y += dy;
    const children = node.collapsed === true ? [] : node.children;
    for (const c of children) shiftSubtree(c, dy);
  };

  const placeGroup = (kids: MindNode[], dir: 'left' | 'right', anchor: number): void => {
    if (kids.length === 0) return;
    let cursor = -groupHeight(kids) / 2;
    for (const c of kids) {
      placeSide(c, dir, anchor, cursor, 1);
      const cb = boxes.get(c.id);
      if (cb) cb.parentId = doc.root.id;
      edges.push({ fromId: doc.root.id, toId: c.id });
      cursor += extentOf(c) + vGap;
    }
    // 让每组一级子节点的首尾中点与根节点中心对齐，避免根节点在两侧之间偏移
    const first = boxes.get(kids[0].id);
    const last = boxes.get(kids[kids.length - 1].id);
    if (!first || !last) return;
    const mid = (first.y + first.height / 2 + last.y + last.height / 2) / 2;
    if (mid !== 0) for (const c of kids) shiftSubtree(c, -mid);
  };

  const rootSize = sizeOf(doc.root);
  const kids = doc.root.collapsed === true ? [] : doc.root.children;
  const split = Math.ceil(kids.length / 2);
  const rightKids = kids.slice(0, split);
  const leftKids = kids.slice(split);
  placeGroup(leftKids, 'left', -rootSize.width / 2 - hGap);
  placeGroup(rightKids, 'right', rootSize.width / 2 + hGap);
  boxes.set(doc.root.id, {
    id: doc.root.id,
    x: -rootSize.width / 2,
    y: -rootSize.height / 2,
    width: rootSize.width,
    height: rootSize.height,
    depth: 0,
    parentId: null,
  });

  // 根节点始终位于画布中心：两侧内容到根的距离不对称时，用留白补齐较短一侧
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const b of boxes.values()) {
    minX = Math.min(minX, b.x);
    maxX = Math.max(maxX, b.x + b.width);
    minY = Math.min(minY, b.y);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const halfW = Math.max(-minX, maxX);
  const halfH = Math.max(-minY, maxY);
  const dx = padding + halfW;
  const dy = padding + halfH;
  for (const b of boxes.values()) {
    b.x += dx;
    b.y += dy;
  }
  return {
    boxes,
    edges,
    width: halfW * 2 + padding * 2,
    height: halfH * 2 + padding * 2,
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

  const visibleChildren = (node: MindNode): MindNode[] =>
    node.collapsed === true ? [] : node.children;

  // 同一层使用统一行高（取该层最高节点），多行节点不会把下一层挤成阶梯
  const rowHeights: number[] = [];
  const collectRows = (node: MindNode, depth: number): void => {
    const s = sizeOf(node);
    rowHeights[depth] = Math.max(rowHeights[depth] ?? 0, s.height);
    for (const c of visibleChildren(node)) collectRows(c, depth + 1);
  };
  collectRows(doc.root, 0);
  const levelY: number[] = [];
  let totalChildHeight = 0;
  for (let d = 0; d < rowHeights.length; d += 1) {
    levelY[d] = totalChildHeight;
    totalChildHeight += rowHeights[d];
    if (d < rowHeights.length - 1) totalChildHeight += ORG_LEVEL_GAP;
  }

  interface OrgMetric {
    width: number;
    /** 节点中心相对子树左边界的偏移 */
    rootCenter: number;
    children: { node: MindNode; offset: number }[];
  }
  const metrics = new Map<string, OrgMetric>();

  const measure = (node: MindNode): OrgMetric => {
    const cached = metrics.get(node.id);
    if (cached) return cached;
    const s = sizeOf(node);
    const kids = visibleChildren(node);
    if (kids.length === 0) {
      const m: OrgMetric = { width: s.width, rootCenter: s.width / 2, children: [] };
      metrics.set(node.id, m);
      return m;
    }
    const childInfo: { node: MindNode; offset: number; center: number; width: number }[] = [];
    let cursor = 0;
    for (const c of kids) {
      const cm = measure(c);
      childInfo.push({ node: c, offset: cursor, center: cursor + cm.rootCenter, width: cm.width });
      cursor += cm.width + ORG_SIBLING_GAP;
    }
    const childTotal = cursor - ORG_SIBLING_GAP;
    // 父节点对齐首尾子节点中心的中点，而不是整块子树宽度
    const parentCenter =
      (childInfo[0].center + childInfo[childInfo.length - 1].center) / 2;
    const left = Math.min(0, parentCenter - s.width / 2);
    const right = Math.max(childTotal, parentCenter + s.width / 2);
    const shift = -left;
    const m: OrgMetric = {
      width: right - left,
      rootCenter: parentCenter + shift,
      children: childInfo.map((ci) => ({ node: ci.node, offset: ci.offset + shift })),
    };
    metrics.set(node.id, m);
    return m;
  };

  const rootMetric = measure(doc.root);
  const halfW = Math.max(rootMetric.rootCenter, rootMetric.width - rootMetric.rootCenter);
  const blockLeft = padding + halfW - rootMetric.rootCenter;

  const place = (node: MindNode, depth: number, left: number): void => {
    const s = sizeOf(node);
    const m = metrics.get(node.id);
    if (!m) return;
    const rowH = rowHeights[depth] ?? s.height;
    boxes.set(node.id, {
      id: node.id,
      x: left + m.rootCenter - s.width / 2,
      y: padding + levelY[depth] + (rowH - s.height) / 2,
      width: s.width,
      height: s.height,
      depth,
      parentId: null,
    });
    for (const child of m.children) {
      place(child.node, depth + 1, left + child.offset);
      const cb = boxes.get(child.node.id);
      if (cb) cb.parentId = node.id;
      edges.push({ fromId: node.id, toId: child.node.id });
    }
  };
  place(doc.root, 0, blockLeft);

  return {
    boxes,
    edges,
    width: halfW * 2 + padding * 2,
    height: totalChildHeight + padding * 2,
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
