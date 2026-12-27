// 导图渲染工具：只做 DOM / SVG 产出，不含业务状态。
// 模型布局在 model.ts，这里负责把布局画出来，以及导出 SVG / PNG。

import { cloneDoc, effectiveSummaries, layoutTree, summaryRange, type EdgeStyle, type LayoutResult, type MindDoc, type MindNode, type NodeSize } from './model.ts';
import {
  NODE_ICON_GAP,
  NODE_ICON_SIZE,
  createNodeIconElement,
  nodeIconSvgContent,
} from './nodeIconData.ts';
import { icon } from './icons.ts';
import { t } from './i18n.ts';

export const NODE_FONT_SIZE = 14;
export const ROOT_FONT_SIZE = 15;
export const LINE_HEIGHT = 1.45;
/** 含 1px 透明/实线边框在内的内容内边距（导出时按同样规则排版） */
export const PAD_X = 15;
export const ROOT_PAD_X = 17;
export const DEEP_PAD_X = 9;
/** 形式主题的水平文字占位（含 1px 边框）；与 styles.css 中的对应内边距保持一致 */
export const CARD_PAD_X = 13;
export const CARD_ROOT_PAD_X = 14;
export const UNDERLINE_PAD_X = 8;
export const UNDERLINE_ROOT_PAD_X = 9;
export const PAD_Y = 8;
/** 自动宽度下节点文字折行前的最大宽度（宽窗口 420px；窄窗口按 40vw 收缩，见 autoTextMaxWidth） */
export const TEXT_MAX_WIDTH = 420;
/** 窄窗口下自动折行宽度仍保留的下限，避免窄窗口里文字被折得太碎 */
export const TEXT_MAX_WIDTH_FLOOR = 280;
/** 自动折行宽度占主窗口宽度的比例（40vw，clamp 在 FLOOR 与 TEXT_MAX_WIDTH 之间） */
export const TEXT_MAX_WIDTH_VIEWPORT_RATIO = 0.4;
export const NODE_RADIUS = 10;
export const ROOT_RADIUS = 11;

/** 自动宽度下节点文字的最大宽度：窗口宽时取 TEXT_MAX_WIDTH，窗口窄时按视口比例收缩，最低 TEXT_MAX_WIDTH_FLOOR */
export function autoTextMaxWidth(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return TEXT_MAX_WIDTH;
  const byViewport = Math.round(viewportWidth * TEXT_MAX_WIDTH_VIEWPORT_RATIO);
  return Math.max(TEXT_MAX_WIDTH_FLOOR, Math.min(TEXT_MAX_WIDTH, byViewport));
}

/** 自动宽度上限的 CSS 表达式（随窗口宽度实时生效，与 autoTextMaxWidth 同一组常量）；reserve 为图标等占位，从文字可用宽度里扣除 */
export function autoTextMaxWidthCss(reserve = 0): string {
  const ratio = Math.round(TEXT_MAX_WIDTH_VIEWPORT_RATIO * 100);
  const base = `clamp(${TEXT_MAX_WIDTH_FLOOR}px, ${ratio}vw, ${TEXT_MAX_WIDTH}px)`;
  return reserve > 0 ? `calc(${base} - ${reserve}px)` : base;
}

/**
 * 节点（编辑框）自动宽度：短文字贴合单行，超过最大文字宽度后按上限折行；
 * chromeWidth 是文字以外的固定占位（水平内边距 + 边框 + 图标/标记预留），minWidth 对应空节点最小宽度。
 */
export function autoNodeBoxWidth(
  textWidth: number,
  chromeWidth: number,
  minWidth: number,
  maxTextWidth = TEXT_MAX_WIDTH,
): number {
  const maxWidth = maxTextWidth + chromeWidth;
  const natural = textWidth + chromeWidth;
  return Math.ceil(Math.max(minWidth, Math.min(maxWidth, natural)));
}

/** 编辑框宽度：手动固定宽度节点保持原宽；自适应节点随输入文字增长，到最大文字宽度为止 */
export function editorBoxWidth(
  textWidth: number,
  chromeWidth: number,
  fixedWidth: number | undefined,
  minWidth: number,
  maxTextWidth = TEXT_MAX_WIDTH,
): number {
  if (fixedWidth && fixedWidth > 0) return Math.round(fixedWidth);
  return autoNodeBoxWidth(textWidth, chromeWidth, minWidth, maxTextWidth);
}

// 离屏 canvas，仅用于测量文字宽度（导出时按同样规则换行）
let measureCtx: CanvasRenderingContext2D | null = null;
function ctx(): CanvasRenderingContext2D | null {
  if (measureCtx) return measureCtx;
  if (typeof createEl !== 'function') return null; // Node 单测环境没有 DOM，退回按字数估算
  const canvas = createEl('canvas');
  measureCtx = canvas.getContext('2d');
  return measureCtx;
}

export function measureTextWidth(text: string, font: string): number {
  const c = ctx();
  if (!c) return text.length * NODE_FONT_SIZE * 0.6;
  c.font = font;
  return c.measureText(text).width;
}

/** 切词：拉丁词不拆，CJK 逐字，空格单独成词 */
function tokenize(s: string): string[] {
  const tokens: string[] = [];
  let buf = '';
  for (const ch of s) {
    if (ch === ' ') {
      if (buf) {
        tokens.push(buf);
        buf = '';
      }
      tokens.push(' ');
    } else if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) {
      if (buf) {
        tokens.push(buf);
        buf = '';
      }
      tokens.push(ch);
    } else {
      buf += ch;
    }
  }
  if (buf) tokens.push(buf);
  return tokens;
}

/** 贪心换行：优先在空格处断，CJK 逐字断。返回至少一行。 */
export function wrapTextLines(text: string, maxWidth: number, font: string): string[] {
  const content = text.length === 0 ? ' ' : text;
  const lines: string[] = [];
  for (const paragraph of content.split('\n')) {
    if (paragraph === '') {
      lines.push('');
      continue;
    }
    let line = '';
    const tokens = tokenize(paragraph);
    for (const token of tokens) {
      const candidate = line + token;
      if (line !== '' && measureTextWidth(candidate, font) > maxWidth) {
        lines.push(line);
        line = token.replace(/^\s+/, '');
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// 实时节点 DOM（纯标准 DOM，不依赖 obsidian 的 DOM 扩展）
// ---------------------------------------------------------------------------

export interface NodeElParams {
  id: string;
  text: string;
  isRoot: boolean;
  hasChildren: boolean;
  collapsed: boolean;
  hiddenCount?: number;
  /** 删除线 */
  done?: boolean;
  /** 前置图标 id */
  icon?: string;
  /** 节点深度（0 根 / 1 一级子节点 / ≥2 简约文本） */
  depth?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  highlight?: string;
  /** 手动指定的节点宽度（像素）；缺省按文字内容自动收窄 */
  width?: number;
  /** 有备注时在文字后显示一个小标记按钮 */
  note?: boolean;
  /** 有链接时在文字后显示一个小链图标按钮 */
  link?: boolean;
}

/** 备注标记尺寸（导图 DOM 与导出图一致） */
export const NOTE_SIZE = 14;
export const NOTE_GAP = 6;

export function createNodeEl(p: NodeElParams): HTMLElement {
  const node = createDiv({ cls: 'om-node' });
  if (p.isRoot) node.classList.add('is-root');
  else node.classList.add((p.depth ?? 1) === 1 ? 'om-depth-1' : 'om-depth-deep');
  node.dataset.id = p.id;

  const body = createDiv({ cls: 'om-node-body' });
  let hasIcon = false;
  if (p.icon) {
    const iconSvg = createNodeIconElement(p.icon);
    if (iconSvg) {
      hasIcon = true;
      const iconWrap = createSpan({ cls: 'om-node-icon' });
      iconWrap.appendChild(iconSvg);
      body.appendChild(iconWrap);
    }
  }
  const span = createSpan({ cls: 'om-node-text' });
  const isEmpty = p.text.trim().length === 0;
  if (isEmpty) node.classList.add('is-empty');
  if (p.done) node.classList.add('is-done');
  if (p.bold) node.classList.add('is-bold');
  if (p.italic) node.classList.add('is-italic');
  if (p.underline) node.classList.add('is-underline');
  if (p.highlight) span.classList.add(`om-hl-${p.highlight}`);
  span.textContent = isEmpty ? t('空白', 'Empty') : p.text;
  const reserve = hasIcon ? NODE_ICON_SIZE + NODE_ICON_GAP : 0;
  if (p.width && p.width > 0) {
    // 手动拉宽：节点容器固定宽度，文字按容器剩余宽度换行
    node.classList.add('has-width');
    node.setCssStyles({ width: `${p.width}px`, maxWidth: 'none' });
    span.setCssStyles({ maxWidth: 'none' });
  } else {
    // 自动宽度：单行贴合内容，超过上限（随视口 clamp）才折行
    span.setCssStyles({ maxWidth: autoTextMaxWidthCss(reserve) });
  }
  body.appendChild(span);
  if (p.link) {
    // 链接标记：点击跳转
    const mark = createEl('button', {
      cls: 'om-link',
      attr: { type: 'button', 'aria-label': t('链接', 'Link'), title: t('打开链接', 'Open link') },
    });
    mark.dataset.quick = 'link';
    mark.appendChild(icon('link', 'om-link-ic'));
    body.appendChild(mark);
  }
  if (p.note) {
    // 备注标记：默认低调，悬浮 / 选中时提亮；点击打开备注编辑
    node.classList.add('has-note');
    const mark = createEl('button', {
      cls: 'om-note',
      attr: { type: 'button', 'aria-label': t('备注', 'Note'), title: t('查看备注', 'View note') },
    });
    mark.dataset.quick = 'note';
    mark.appendChild(icon('note', 'om-note-ic'));
    body.appendChild(mark);
  }
  node.appendChild(body);

  if (p.hasChildren) {
    // DOM 顺序：感应区 → 收起按钮 → 加号按钮，CSS 用相邻/通用兄弟选择器替代 :has
    const forkHit = createDiv({ cls: 'om-fork-hit' });
    node.appendChild(forkHit);
    const toggle = createEl('button', {
      cls: 'om-collapse',
      attr: { type: 'button', 'aria-label': p.collapsed ? t('展开', 'Expand') : t('折叠', 'Collapse') },
    });
    if (p.collapsed) {
      // 收起态：节点本身也带标记，按钮常显（不依赖悬浮）
      node.classList.add('is-collapsed');
      toggle.classList.add('is-collapsed');
      const n = p.hiddenCount ?? 0;
      toggle.textContent = String(n);
      toggle.title = t(`展开（${n} 个下级）`, `Expand (${n} hidden)`);
    } else {
      toggle.textContent = '\u2212';
      toggle.title = t('折叠', 'Collapse');
    }
    node.appendChild(toggle);
  }

  // 聚焦节点右侧只留一个「＋」加子节点；收起「−」由分叉线悬浮触发（见 CSS）
  const add = createEl('button', {
    cls: 'om-quick om-quick-add',
    attr: { type: 'button', 'aria-label': t('添加子节点', 'Add child') },
  });
  add.dataset.quick = 'child';
  add.title = t('添加子节点', 'Add child');
  // 用 SVG 图标而不是文字「+」，保证在圆形按钮里水平垂直都严格居中
  add.appendChild(icon('plus', 'om-quick-ic'));
  node.appendChild(add);
  // 右下角宽度拖拽手柄：拖动拉宽/收窄节点，双击恢复按内容自适应
  const resize = createDiv({
    cls: 'om-node-resize',
    attr: {
      title: t('拖动调整宽度（双击恢复自动）', 'Drag to resize width (double-click to reset)'),
    },
  });
  node.appendChild(resize);
  return node;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const EDGE_RADIUS = 12;
/** 干线距子节点列左侧的固定距离；只由子节点列决定，与父节点宽度无关 */
const TRUNK_GUTTER = 22;

/**
 * 干线 x：只取决于子节点所在列。
 * 同一层的父节点宽窄不同，若按各自宽度算干线，同层会出现两根几乎重合的竖线，
 * 看起来就是「竖线重叠」。
 */
export function trunkXFor(from: Rect, childX: number): number {
  const x1 = from.x + from.width;
  return Math.min(Math.max(childX - TRUNK_GUTTER, x1 + 8), childX - 8);
}

/** 父 → 单个子节点：一条圆角折线，竖段落在干线位置上（向右坐标系） */
function elbowPath(from: Rect, child: Rect): string {
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const x2 = child.x;
  const y2 = child.y + child.height / 2;
  const dx = x2 - x1;
  if (dx <= 0.5) return `M ${x1} ${y1} L ${x2} ${y2}`;
  if (Math.abs(y2 - y1) < 0.5) return `M ${x1} ${y1} H ${x2}`;
  const cx = trunkXFor(from, x2);
  const dir = y2 > y1 ? 1 : -1;
  const rStem = Math.min(EDGE_RADIUS, Math.max(0, cx - x1 - 1), Math.abs(y2 - y1) / 2);
  const rBranch = Math.min(EDGE_RADIUS, Math.max(0, x2 - cx - 1), Math.abs(y2 - y1) / 2);
  return [
    `M ${x1} ${y1}`,
    `H ${cx - rStem}`,
    `Q ${cx} ${y1} ${cx} ${y1 + dir * rStem}`,
    `V ${y2 - dir * rBranch}`,
    `Q ${cx} ${y2} ${cx + rBranch} ${y2}`,
    `H ${x2}`,
  ].join(' ');
}

function smoothPath(from: Rect, child: Rect): string {
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const x2 = child.x;
  const y2 = child.y + child.height / 2;
  if (Math.abs(y2 - y1) < 0.5) return `M ${x1} ${y1} H ${x2}`;
  const dx = Math.max(0, x2 - x1);
  const bend = Math.max(14, dx * 0.55);
  return `M ${x1} ${y1} C ${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
}

/** 向右坐标系下的全部子节点连线（已排序、共用干线只在 elbow 模式） */
function rightwardPaths(from: Rect, children: Rect[], style: EdgeStyle): string[] {
  if (children.length === 0) return [];
  if (style === 'curve') {
    return children.map((c) => smoothPath(from, c));
  }
  if (children.length === 1) return [elbowPath(from, children[0])];

  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const items = children
    .map((c) => ({ x: c.x, cy: c.y + c.height / 2 }))
    .sort((a, b) => a.cy - b.cy);

  const childX = Math.min(...items.map((i) => i.x));
  const trunkX = trunkXFor(from, childX);
  const top = items[0].cy;
  const bottom = items[items.length - 1].cy;

  // 分支圆角：受水平余量、竖直余量共同约束
  const room = Math.max(0, childX - trunkX);
  const radial = (cy: number): number =>
    Math.min(EDGE_RADIUS, room / 2, Math.abs(cy - y1) / 2 + EDGE_RADIUS, (bottom - top) / 2 || EDGE_RADIUS);

  const paths: string[] = [];
  for (const it of items) {
    const towards = it.cy > y1 + 0.5 ? 1 : it.cy < y1 - 0.5 ? -1 : 0;
    if (towards === 0) {
      paths.push(`M ${trunkX} ${it.cy} H ${it.x}`);
      continue;
    }
    const r = radial(it.cy);
    paths.push(
      `M ${trunkX} ${it.cy - towards * r} Q ${trunkX} ${it.cy} ${trunkX + r} ${it.cy} H ${it.x}`,
    );
  }

  const rTop = radial(top);
  const rBottom = radial(bottom);
  const trunkTop = Math.min(top + rTop, y1);
  const trunkBottom = Math.max(bottom - rBottom, y1);
  if (trunkBottom - trunkTop > 0.5) {
    paths.push(`M ${trunkX} ${trunkTop} V ${trunkBottom}`);
  }
  paths.push(`M ${x1} ${y1} H ${trunkX}`);
  return paths;
}

function fmtCoord(n: number): string {
  const r = Math.round(n * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

/** 把绝对坐标路径按映射函数转换（H/V 会转成 L；用于水平镜像与转置成自上而下） */
function mapPathCoords(path: string, map: (x: number, y: number) => [number, number]): string {
  const tokens = path.trim().split(/\s+/);
  const out: string[] = [];
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let i = 0;
  const pushPt = (tag: string, x: number, y: number): void => {
    const [nx, ny] = map(x, y);
    out.push(tag, fmtCoord(nx), fmtCoord(ny));
  };
  while (i < tokens.length) {
    const tok = tokens[i];
    if (/^[A-Z]$/.test(tok)) {
      cmd = tok;
      i += 1;
      continue;
    }
    if (cmd === 'M' || cmd === 'L') {
      const x = Number(tokens[i++]);
      const y = Number(tokens[i++]);
      cx = x;
      cy = y;
      pushPt(cmd, x, y);
    } else if (cmd === 'H') {
      const x = Number(tokens[i++]);
      cx = x;
      pushPt('L', x, cy);
    } else if (cmd === 'V') {
      const y = Number(tokens[i++]);
      cy = y;
      pushPt('L', cx, y);
    } else if (cmd === 'Q') {
      const x1 = Number(tokens[i++]);
      const y1 = Number(tokens[i++]);
      const x2 = Number(tokens[i++]);
      const y2 = Number(tokens[i++]);
      pushPt('Q', x1, y1);
      pushPt('', x2, y2);
      out.splice(out.length - 3, 1); // 去掉 pushPt('') 插入的空标记
      cx = x2;
      cy = y2;
    } else if (cmd === 'C') {
      const x1 = Number(tokens[i++]);
      const y1 = Number(tokens[i++]);
      const x2 = Number(tokens[i++]);
      const y2 = Number(tokens[i++]);
      const x3 = Number(tokens[i++]);
      const y3 = Number(tokens[i++]);
      out.push('C');
      const pts = [map(x1, y1), map(x2, y2), map(x3, y3)];
      for (const p of pts) out.push(fmtCoord(p[0]), fmtCoord(p[1]));
      cx = x3;
      cy = y3;
    } else {
      i += 1;
    }
  }
  return out.join(' ');
}

function mirrorRect(r: Rect): Rect {
  return { x: -(r.x + r.width), y: r.y, width: r.width, height: r.height };
}

function transposeRect(r: Rect): Rect {
  return { x: r.y, y: r.x, width: r.height, height: r.width };
}

/**
 * 父节点到子节点的连线：支持向右 / 向左 / 左右混合 / 向下四种拓扑。
 * 折线 = 共用干线 + 小圆角；曲线 = 每条分支独立三次贝塞尔（飞书分支线两种风格）。
 */
export function buildEdgePaths(
  from: Rect,
  children: Rect[],
  style: EdgeStyle = 'elbow',
): string[] {
  if (children.length === 0) return [];
  const isRight = (c: Rect): boolean => c.x >= from.x + from.width - 0.5;
  const isLeft = (c: Rect): boolean => c.x + c.width <= from.x + 0.5;
  const isDown = (c: Rect): boolean => c.y >= from.y + from.height - 0.5;

  const allRight = children.every(isRight);
  const allLeft = children.every(isLeft);
  const allHorizontal = children.every((c) => isRight(c) || isLeft(c));

  if (allRight) return rightwardPaths(from, children, style);
  if (allLeft) {
    const tFrom = mirrorRect(from);
    const tKids = children.map(mirrorRect);
    return rightwardPaths(tFrom, tKids, style).map((p) =>
      mapPathCoords(p, (x, y) => [-x, y]),
    );
  }
  if (allHorizontal) {
    // 思维导图根节点：左右两侧各自成组
    const rightKids = children.filter(isRight);
    const leftKids = children.filter(isLeft);
    const out: string[] = [];
    if (rightKids.length > 0) out.push(...rightwardPaths(from, rightKids, style));
    if (leftKids.length > 0) {
      const tFrom = mirrorRect(from);
      const tKids = leftKids.map(mirrorRect);
      for (const p of rightwardPaths(tFrom, tKids, style)) {
        out.push(mapPathCoords(p, (x, y) => [-x, y]));
      }
    }
    return out;
  }
  if (children.every(isDown)) {
    // 组织结构图：转置成向右坐标系计算，再转置回自上而下
    const tFrom = transposeRect(from);
    const tKids = children.map(transposeRect);
    return rightwardPaths(tFrom, tKids, style).map((p) =>
      mapPathCoords(p, (x, y) => [y, x]),
    );
  }

  // 兜底：按各子节点相对位置分组
  const rightKids = children.filter(isRight);
  const leftKids = children.filter(isLeft);
  const downKids = children.filter((c) => !isRight(c) && !isLeft(c) && isDown(c));
  const out: string[] = [];
  if (rightKids.length > 0) out.push(...rightwardPaths(from, rightKids, style));
  if (leftKids.length > 0) {
    const tFrom = mirrorRect(from);
    const tKids = leftKids.map(mirrorRect);
    for (const p of rightwardPaths(tFrom, tKids, style)) {
      out.push(mapPathCoords(p, (x, y) => [-x, y]));
    }
  }
  if (downKids.length > 0) {
    const tFrom = transposeRect(from);
    const tKids = downKids.map(transposeRect);
    for (const p of rightwardPaths(tFrom, tKids, style)) {
      out.push(mapPathCoords(p, (x, y) => [y, x]));
    }
  }
  return out;
}

/** 兼容旧调用：单条父子线 */
export function edgePath(from: Rect, to: Rect): string {
  return buildEdgePaths(from, [to])[0] ?? '';
}

// ---------------------------------------------------------------------------
// 导出 SVG / PNG
// ---------------------------------------------------------------------------

export interface ExportTheme {
  background: string;
  edge: string;
  nodeFill: string;
  nodeStroke: string;
  text: string;
  rootFill: string;
  rootText: string;
  /** 强调色（下划线主题的一级节点下划线使用） */
  accent?: string;
  /** 与画布实际渲染一致的正文字体、字号、根节点字号与行高（缺省回退到默认值） */
  fontFamily?: string;
  fontSize?: number;
  rootFontSize?: number;
  lineHeight?: number;
}

// 末尾补上 emoji 字体，否则导出图里的 emoji 会退化成黑白轮廓或豆腐块
const EXPORT_FAMILY = `-apple-system, "PingFang SC", "Microsoft YaHei", system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const EXPORT_HIGHLIGHTS: Record<string, { bg: string; text: string }> = {
  yellow: { bg: '#ffe58a', text: '#332a00' },
  green: { bg: '#b8e6c1', text: '#143b20' },
  blue: { bg: '#bcd9ff', text: '#122f4f' },
  purple: { bg: '#dccbff', text: '#2d1c4f' },
  pink: { bg: '#ffc9de', text: '#4a172c' },
};

// 按全展开态测量并布局（导出、嵌入缩略图共用）。
// 返回的 doc 是去掉折叠状态的副本，原图不受影响。
export function measureExpandedLayout(doc: MindDoc): {
  layout: LayoutResult;
  doc: MindDoc;
  fontFamily?: string;
} {
  const expanded = cloneDoc(doc);
  const all: { node: MindNode; depth: number }[] = [];
  const walk = (node: MindNode, depth: number): void => {
    delete node.collapsed;
    all.push({ node, depth });
    for (const c of node.children) walk(c, depth + 1);
  };
  walk(expanded.root, 0);

  const sizes = new Map<string, NodeSize>();
  let fontFamily: string | undefined;
  const fallbackSize = (n: MindNode): NodeSize => ({
    width: Math.max(60, n.text.length * 14 + 28),
    height: 32,
  });
  // 全部重新测量（大纲模式下文字可能改过而导图 DOM 未重绘，缓存宽度会过期）。
  // 测量层挂在 body 上并给足宽度，嵌入容器尚未入 DOM / 宽度为 0 时也能量到单行宽
  const layer = createDiv();
  layer.className = `om-root om-measure-layer om-theme-${expanded.theme ?? 'simple'}${expanded.palette ? ` om-palette-${expanded.palette}` : ''}`;
  document.body.appendChild(layer);
  try {
    for (const { node: n, depth } of all) {
      const el = createNodeEl({
        id: n.id,
        text: n.text,
        isRoot: n.id === expanded.root.id,
        depth,
        hasChildren: n.children.length > 0,
        collapsed: false,
        done: n.done === true,
        icon: n.icon,
        bold: n.bold,
        italic: n.italic,
        underline: n.underline,
        highlight: n.highlight,
        width: n.width,
        note: !!n.note,
      });
      layer.appendChild(el);
      if (!fontFamily) {
        fontFamily = getComputedStyle(el.querySelector('.om-node-text') ?? el).fontFamily || undefined;
      }
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const fb = fallbackSize(n);
      // offsetWidth 取整会截掉小数，CJK 字宽刚好等于可用宽度时会被误判成需要换行，向上取整
      sizes.set(n.id, {
        width: w > 0 ? Math.ceil(w) : fb.width,
        height: h > 0 ? Math.ceil(h) : fb.height,
      });
      layer.removeChild(el);
    }
  } finally {
    layer.remove();
  }

  const layout = layoutTree(expanded, (n: MindNode) => sizes.get(n.id) ?? fallbackSize(n));
  return { layout, doc: expanded, fontFamily };
}

/** 概要括注的几何：贴着被覆盖子树的外侧边缘，上下端取子树的上下边界 */
export interface SummaryGeometry {
  parentId: string;
  summaryId: string;
  text: string;
  /** 子节点在父节点的哪一侧 */
  right: boolean;
  /** 括线所在 x */
  x: number;
  top: number;
  bottom: number;
}

export const SUMMARY_GAP = 10;
export const SUMMARY_ARM = 6;
export const SUMMARY_LABEL_GAP = 8;
export const SUMMARY_LABEL_MAX_WIDTH = 160;

export function summaryGeometries(doc: MindDoc, layout: LayoutResult): SummaryGeometry[] {
  const out: SummaryGeometry[] = [];
  const subtree = (id: string): string[] => {
    const ids: string[] = [];
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      ids.push(cur);
      const box = layout.boxes.get(cur);
      if (!box) continue;
      // 子节点关系从布局边取，避免再遍历整棵树
      for (const e of layout.edges) if (e.fromId === cur) stack.push(e.toId);
    }
    return ids;
  };
  for (const parent of layout.boxes.values()) {
    const node = doc.root.id === parent.id ? doc.root : findNodeById(doc.root, parent.id);
    if (!node?.summaries?.length) continue;
    for (const sm of effectiveSummaries(node)) {
      const range = summaryRange(node, sm);
      if (!range) continue;
      const ids = node.children.slice(range.from, range.to + 1).flatMap((c) => subtree(c.id));
      const boxes = ids.map((id) => layout.boxes.get(id)).filter((b): b is NonNullable<typeof b> => !!b);
      if (!boxes.length) continue;
      const parentBox = layout.boxes.get(parent.id);
      if (!parentBox) continue;
      const parentCx = parentBox.x + parentBox.width / 2;
      const right = boxes.every((b) => b.x >= parentCx);
      const top = Math.min(...boxes.map((b) => b.y));
      const bottom = Math.max(...boxes.map((b) => b.y + b.height));
      const x = right
        ? Math.max(...boxes.map((b) => b.x + b.width)) + SUMMARY_GAP
        : Math.min(...boxes.map((b) => b.x)) - SUMMARY_GAP;
      out.push({ parentId: parent.id, summaryId: sm.id, text: sm.text, right, x, top, bottom });
    }
  }
  return out;
}

function findNodeById(root: MindNode, id: string): MindNode | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const hit = findNodeById(c, id);
    if (hit) return hit;
  }
  return null;
}

/** 概要括线 path（两侧通用） */
export function summaryBracketPath(g: SummaryGeometry): string {
  const arm = g.right ? SUMMARY_ARM : -SUMMARY_ARM;
  const x0 = g.right ? g.x - SUMMARY_GAP + 2 : g.x + SUMMARY_GAP - 2;
  return `M${x0} ${g.top} L${g.x + arm} ${g.top} L${g.x + arm} ${g.bottom} L${x0} ${g.bottom}`;
}

export function buildExportSvg(layout: LayoutResult, doc: MindDoc, theme: ExportTheme, pad = 24): string {
  const form = doc.theme ?? 'simple';
  const nodeFont = theme.fontSize ?? NODE_FONT_SIZE;
  const rootFont = theme.rootFontSize ?? ROOT_FONT_SIZE;
  const lineHeight = theme.lineHeight ?? LINE_HEIGHT;
  const family = theme.fontFamily
    ? `${theme.fontFamily}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`
    : EXPORT_FAMILY;
  // 概要括注可能超出布局右 / 左边界，先算出来给画布留位
  const geos = summaryGeometries(doc, layout);
  const summaryFont = `${nodeFont}px ${family}`;
  const summaryLines = new Map<string, string[]>();
  let extraRight = 0;
  let extraLeft = 0;
  for (const g of geos) {
    const lines = wrapTextLines(g.text, SUMMARY_LABEL_MAX_WIDTH, summaryFont);
    summaryLines.set(g.summaryId, lines);
    const lw = Math.max(...lines.map((l) => measureTextWidth(l || ' ', summaryFont)));
    const need = g.right
      ? g.x + SUMMARY_ARM + SUMMARY_LABEL_GAP + lw - layout.width
      : -g.x + SUMMARY_ARM + SUMMARY_LABEL_GAP + lw;
    if (g.right) extraRight = Math.max(extraRight, need + pad);
    else extraLeft = Math.max(extraLeft, need + pad);
  }
  extraRight = Math.max(0, Math.ceil(extraRight));
  extraLeft = Math.max(0, Math.ceil(extraLeft));
  const w = Math.ceil(layout.width + pad * 2 + extraRight + extraLeft);
  const h = Math.ceil(layout.height + pad * 2);
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${family.replace(/"/g, "'")}">`,
  );
  parts.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${theme.background}"/>`);
  parts.push(`<g transform="translate(${pad + extraLeft},${pad})">`);

  parts.push('<g fill="none" stroke-linecap="round">');
  const childrenOf = new Map<string, Rect[]>();
  for (const e of layout.edges) {
    const to = layout.boxes.get(e.toId);
    if (!to) continue;
    const arr = childrenOf.get(e.fromId);
    if (arr) arr.push(to);
    else childrenOf.set(e.fromId, [to]);
  }
  for (const [fromId, kids] of childrenOf) {
    const from = layout.boxes.get(fromId);
    if (!from) continue;
    const d = buildEdgePaths(from, kids, doc.edgeStyle ?? 'elbow').join(' ');
    parts.push(`<path d="${d}" stroke="${theme.edge}" stroke-width="1.5"/>`);
  }
  parts.push('</g>');

  const rootId = doc.root.id;
  const nodeById = new Map<string, MindNode>();
  const collectNodes = (node: MindNode): void => {
    nodeById.set(node.id, node);
    for (const c of node.children) collectNodes(c);
  };
  collectNodes(doc.root);
  for (const box of layout.boxes.values()) {
    const node = nodeById.get(box.id);
    const text = node ? node.text : '';
    const isRoot = box.id === rootId;
    const textColor = isRoot && form !== 'underline' ? theme.rootText : theme.text;
    const fontSize = isRoot ? rootFont : nodeFont;
    const depth = box.depth;
    const isLevel1 = depth === 1;
    // 节点形态随主题：素简 = 根/一级带底，卡片 = 全部描边卡片，下划线 = 全无框 + 一级下划线
    if (form === 'card') {
      if (isRoot) {
        parts.push(
          `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="8" fill="${theme.rootFill}"/>`,
        );
      } else {
        parts.push(
          `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="8" fill="${theme.nodeFill}" stroke="${theme.nodeStroke}" stroke-width="1"/>`,
        );
      }
    } else if (form === 'underline') {
      // 下划线主题给每个节点画底部横线：根节点主题色加粗 / 一级主题色 / 二级以下低对比细线
      const accent = theme.accent ?? theme.rootFill;
      const lineColor = isRoot || isLevel1 ? accent : theme.text;
      const lineWidth = isRoot || isLevel1 ? 2 : 1;
      const lineOpacity = isRoot ? 1 : isLevel1 ? 0.6 : 0.24;
      parts.push(
        `<line x1="${box.x}" y1="${box.y + box.height - 1}" x2="${box.x + box.width}" y2="${box.y + box.height - 1}" stroke="${lineColor}" stroke-width="${lineWidth}" opacity="${lineOpacity}"/>`,
      );
    } else if (isRoot || isLevel1) {
      parts.push(
        `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${isRoot ? ROOT_RADIUS : NODE_RADIUS}" fill="${isRoot ? theme.rootFill : theme.nodeFill}"/>`,
      );
    }
    const padX =
      form === 'card'
        ? isRoot
          ? CARD_ROOT_PAD_X
          : CARD_PAD_X
        : form === 'underline'
          ? isRoot
            ? UNDERLINE_ROOT_PAD_X
            : UNDERLINE_PAD_X
          : isRoot
            ? ROOT_PAD_X
            : isLevel1
              ? PAD_X
              : DEEP_PAD_X;
    const iconInner = node?.icon ? nodeIconSvgContent(node.icon) : null;
    const iconReserve = iconInner ? NODE_ICON_SIZE + NODE_ICON_GAP : 0;
    const noteReserve = node?.note ? NOTE_SIZE + NOTE_GAP : 0;
    const linkReserve = node?.link ? NOTE_SIZE + NOTE_GAP : 0;
    if (iconInner) {
      const iy = box.y + (box.height - NODE_ICON_SIZE) / 2;
      parts.push(
        `<svg x="${box.x + padX}" y="${iy}" width="${NODE_ICON_SIZE}" height="${NODE_ICON_SIZE}" viewBox="0 0 16 16">${iconInner}</svg>`,
      );
    }
    const textLeft = box.x + padX + iconReserve;
    const textWidth = Math.max(10, box.width - padX * 2 - iconReserve - noteReserve - linkReserve);
    const isBold = node?.bold === true;
    const isItalic = node?.italic === true;
    const isUnderline = node?.underline === true;
    const isDone = node?.done === true;
    const weight = isBold
      ? 700
      : isRoot
        ? form === 'underline'
          ? 700
          : 600
        : isLevel1
          ? form === 'underline' || form === 'card'
            ? 600
            : 500
          : 400;
    const font = `${isItalic ? 'italic ' : ''}${weight} ${fontSize}px ${family}`;
    // 留 1px 容差：CJK 字宽与可用宽度相等时，取整误差会把整行误判成需要换行
    const lines = wrapTextLines(text, textWidth + 1, font);
    const lineH = fontSize * lineHeight;
    const totalH = lines.length * lineH;
    const startY = box.y + box.height / 2 - totalH / 2 + lineH / 2;
    const cx = textLeft + textWidth / 2;
    const hl = node?.highlight ? EXPORT_HIGHLIGHTS[node.highlight] : null;
    if (hl) {
      lines.forEach((line, i) => {
        const lw = Math.max(6, measureTextWidth(line === '' ? ' ' : line, font));
        const y = startY + i * lineH - lineH / 2;
        parts.push(
          `<rect x="${(cx - lw / 2 - 3).toFixed(2)}" y="${y.toFixed(2)}" width="${(lw + 6).toFixed(2)}" height="${lineH.toFixed(2)}" rx="4" fill="${hl.bg}"/>`,
        );
      });
    }
    const deco = [isUnderline ? 'underline' : '', isDone ? 'line-through' : '']
      .filter(Boolean)
      .join(' ');
    const textFill = hl ? hl.text : textColor;
    parts.push(
      `<text x="${cx}" y="${startY}" fill="${textFill}" font-size="${fontSize}" font-weight="${weight}" font-style="${isItalic ? 'italic' : 'normal'}" text-anchor="middle" dominant-baseline="central"${
        deco ? ` text-decoration="${deco}"` : ''
      }${isDone ? ' opacity="0.6"' : ''}>`,
    );
    lines.forEach((line, i) => {
      const safe = escapeXml(line === '' ? ' ' : line);
      parts.push(`<tspan x="${cx}" y="${startY + i * lineH}">${safe}</tspan>`);
    });
    parts.push('</text>');
    if (node?.note) {
      // 备注标记：文字右侧的小便签图标（与导图 DOM 同位）
      const nx = box.x + box.width - padX - NOTE_SIZE - linkReserve;
      const ny = box.y + (box.height - NOTE_SIZE) / 2;
      parts.push(
        `<svg x="${nx}" y="${ny}" width="${NOTE_SIZE}" height="${NOTE_SIZE}" viewBox="0 0 24 24" fill="none" stroke="${theme.edge}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"><path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11l5-5V5a2 2 0 0 0-2-2Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/></svg>`,
      );
    }
    if (node?.link) {
      const lx = box.x + box.width - padX - NOTE_SIZE;
      const ly = box.y + (box.height - NOTE_SIZE) / 2;
      parts.push(
        `<svg x="${lx}" y="${ly}" width="${NOTE_SIZE}" height="${NOTE_SIZE}" viewBox="0 0 24 24" fill="none" stroke="${theme.edge}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"><path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><path d="M8 12h8"/></svg>`,
      );
    }
  }

  // 概要：外侧括线 + 竖向居中的文字
  for (const g of geos) {
    parts.push(`<path d="${summaryBracketPath(g)}" fill="none" stroke="${theme.edge}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`);
    const lines = summaryLines.get(g.summaryId) ?? [g.text];
    const lineH = nodeFont * lineHeight;
    const midY = (g.top + g.bottom) / 2 - ((lines.length - 1) * lineH) / 2;
    const tx = g.right ? g.x + SUMMARY_ARM + SUMMARY_LABEL_GAP : g.x - SUMMARY_ARM - SUMMARY_LABEL_GAP;
    parts.push(
      `<text x="${tx}" y="${midY}" fill="${theme.text}" font-size="${nodeFont}" text-anchor="${g.right ? 'start' : 'end'}" dominant-baseline="central">`,
    );
    lines.forEach((line, i) => {
      parts.push(`<tspan x="${tx}" y="${midY + i * lineH}">${escapeXml(line === '' ? ' ' : line)}</tspan>`);
    });
    parts.push('</text>');
  }

  parts.push('</g></svg>');
  return parts.join('');
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = createEl('a', { attr: { download: filename } });
  a.href = url;
  a.hide();
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 把 SVG 光栅化成 PNG。scale=2 输出高清图。 */
export async function rasterizeSvgToPng(
  svg: string,
  width: number,
  height: number,
  background: string,
  scale = 2,
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = createEl('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const c = canvas.getContext('2d');
      if (!c) {
        reject(new Error(t('无法创建画布', 'Could not create canvas')));
        return;
      }
      c.fillStyle = background;
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error(t('PNG 生成失败', 'PNG generation failed')));
      }, 'image/png');
    };
    img.onerror = () => reject(new Error(t('SVG 转图片失败', 'SVG to image failed')));
    img.src = svgToDataUrl(svg);
  });
}
