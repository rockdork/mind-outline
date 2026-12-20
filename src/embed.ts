// 笔记内嵌入的纯逻辑：尺寸解析与缩放 / 平移视图计算。
// 不依赖 Obsidian / DOM，Node 测试可直接使用。

export interface EmbedSize {
  /** 0 表示未指定（宽度走 100%） */
  width: number;
  /** 0 表示未指定（高度按内容比例或默认值） */
  height: number;
}

/** 视图状态：k 是相对「适应窗口」的缩放倍数；cx / cy 是视口中心对应的内容坐标（像素） */
export interface EmbedViewState {
  k: number;
  cx: number;
  cy: number;
}

export interface EmbedTransform {
  scale: number;
  tx: number;
  ty: number;
}

export const EMBED_MIN_K = 0.5;
export const EMBED_MAX_K = 8;
/** 未指定尺寸时嵌入视口高度上限 */
export const EMBED_DEFAULT_HEIGHT = 320;
/** 只指定宽度时，按内容比例算出的高度上限 */
export const EMBED_AUTO_MAX_HEIGHT = 900;

const SIZE_TOKEN_RE = /^\s*([0-9]+)\s*(?:x\s*([0-9]+)\s*)?$/;

/** 解析单个尺寸串：`400` / `400x300`；非法返回 null */
export function parseSizeToken(token: string | null | undefined): EmbedSize | null {
  if (!token) return null;
  const m = SIZE_TOKEN_RE.exec(token.trim());
  if (!m) return null;
  const width = Number.parseInt(m[1], 10);
  if (!Number.isFinite(width) || width <= 0) return null;
  const height = m[2] ? Number.parseInt(m[2], 10) : 0;
  return { width, height: Number.isFinite(height) && height > 0 ? height : 0 };
}

/**
 * 读取 Obsidian 写在嵌入容器上的尺寸。
 * 实时预览与阅读视图都会把 `![[x.mind|400]]` / `![[x.mind|400x300]]` 写成 width / height 属性；
 * 退化情况下再读 alt 里的 `|400` / `400x300`。
 */
export function parseEmbedSize(el: { getAttribute(name: string): string | null }): EmbedSize {
  const w = Number.parseInt(el.getAttribute('width') ?? '', 10);
  const h = Number.parseInt(el.getAttribute('height') ?? '', 10);
  if (Number.isFinite(w) && w > 0) {
    return { width: w, height: Number.isFinite(h) && h > 0 ? h : 0 };
  }
  const alt = el.getAttribute('alt') ?? '';
  const bar = alt.lastIndexOf('|');
  if (bar !== -1) {
    const parsed = parseSizeToken(alt.slice(bar + 1));
    if (parsed) return parsed;
  }
  return parseSizeToken(alt) ?? { width: 0, height: 0 };
}

/**
 * 计算嵌入视口的尺寸。
 * - 指定宽度：宽度取指定值；高度指定了就用，否则按内容比例算（限制在 [120, 900]）
 * - 未指定宽度：宽度 100%；高度取指定值或默认值
 */
export function embedViewportSize(
  contentW: number,
  contentH: number,
  size: EmbedSize,
  defaultHeight = EMBED_DEFAULT_HEIGHT,
): { width: number; height: number; customWidth: boolean } {
  const ratio = contentW > 0 && contentH > 0 ? contentH / contentW : 0.6;
  if (size.width > 0) {
    const height =
      size.height > 0
        ? size.height
        : Math.max(120, Math.min(EMBED_AUTO_MAX_HEIGHT, Math.round(size.width * ratio)));
    return { width: size.width, height, customWidth: true };
  }
  return { width: 0, height: size.height > 0 ? size.height : defaultHeight, customWidth: false };
}

/** 让内容完整落在视口内所需的缩放比例（不会放大到超过 1 倍内容尺寸由调用方决定） */
export function fitScale(contentW: number, contentH: number, viewW: number, viewH: number): number {
  if (contentW <= 0 || contentH <= 0 || viewW <= 0 || viewH <= 0) return 1;
  return Math.min(viewW / contentW, viewH / contentH);
}

export function initialViewState(contentW: number, contentH: number): EmbedViewState {
  return { k: 1, cx: contentW / 2, cy: contentH / 2 };
}

export function embedTransform(
  state: EmbedViewState,
  fit: number,
  viewW: number,
  viewH: number,
): EmbedTransform {
  const scale = fit * state.k;
  return { scale, tx: viewW / 2 - state.cx * scale, ty: viewH / 2 - state.cy * scale };
}

/** 以视口内一点 (px, py) 为锚点缩放，保持该点下的内容不动 */
export function embedZoomAt(
  state: EmbedViewState,
  fit: number,
  viewW: number,
  viewH: number,
  px: number,
  py: number,
  factor: number,
  minK = EMBED_MIN_K,
  maxK = EMBED_MAX_K,
): EmbedViewState {
  const k = Math.min(maxK, Math.max(minK, state.k * factor));
  if (k === state.k) return state;
  const { scale, tx, ty } = embedTransform(state, fit, viewW, viewH);
  const ux = (px - tx) / scale;
  const uy = (py - ty) / scale;
  const newScale = fit * k;
  // 让光标下的内容点在缩放后仍停在光标下
  return { k, cx: ux + (viewW / 2 - px) / newScale, cy: uy + (viewH / 2 - py) / newScale };
}

/** 拖动平移：dx / dy 是屏幕像素位移 */
export function embedPanBy(state: EmbedViewState, fit: number, dx: number, dy: number): EmbedViewState {
  const scale = fit * state.k;
  if (scale <= 0) return state;
  return { k: state.k, cx: state.cx - dx / scale, cy: state.cy - dy / scale };
}