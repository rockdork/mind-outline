// 节点图标数据与 SVG 生成（纯函数 + 标准 DOM，不依赖 Obsidian）。

import { t } from './i18n.ts';
// 图标是独立字段 `icon`，不是 emoji 文本；导图 / 大纲 / 导出共用同一套 SVG。

export const NODE_ICON_SIZE = 16;
export const NODE_ICON_GAP = 6;

export interface NodeIconOption {
  id: string;
  label: string;
  keywords: string;
}

export interface NodeIconGroup {
  name: string;
  items: NodeIconOption[];
}

const COLORS: Record<string, string> = {
  red: '#e03e3e',
  orange: '#d9730d',
  yellow: '#cb912f',
  green: '#448361',
  teal: '#329786',
  blue: '#337ea9',
  purple: '#6940a5',
  magenta: '#a5387a',
  sky: '#4a90e2',
  gray: '#8b8b8b',
};

const COLOR_ORDER = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'magenta',
  'sky',
  'gray',
] as const;

const COLOR_CN: Record<string, string> = {
  red: '红',
  orange: '橙',
  yellow: '黄',
  green: '绿',
  teal: '青',
  blue: '蓝',
  purple: '紫',
  magenta: '洋红',
  sky: '天蓝',
  gray: '灰',
};

const COLOR_EN: Record<string, string> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  purple: 'Purple',
  magenta: 'Magenta',
  sky: 'Sky',
  gray: 'Gray',
};

const PRIORITY_COLORS: Record<string, string> = {
  bang: '#d94841',
  '0': '#c94a45',
  '1': '#d9730d',
  '2': '#c9972c',
  '3': '#448361',
  '4': '#329786',
  '5': '#337ea9',
  '6': '#6940a5',
  '7': '#a5387a',
  '8': '#4a90e2',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function buildGroups(): NodeIconGroup[] {
  const priority: NodeIconOption[] = [
    { id: 'priority-bang', label: t('紧急', 'Urgent'), keywords: '优先级 紧急 ! priority urgent' },
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `priority-${i}`,
      label: t(`优先级 ${i}`, `Priority ${i}`),
      keywords: `优先级 数字 ${i} priority number`,
    })),
  ];

  const colors = (prefix: string, kind: string, kindEn: string, kindCn: string): NodeIconOption[] =>
    COLOR_ORDER.map((c) => ({
      id: `${prefix}-${c}`,
      label: t(`${COLOR_CN[c]}色${kindCn}`, `${COLOR_EN[c]} ${kindEn}`),
      keywords: `${kind} ${kindCn} ${kindEn} ${c} ${COLOR_EN[c]}`,
    }));

  const progress: NodeIconOption[] = Array.from({ length: 11 }, (_, i) => ({
    id: `progress-${i}`,
    label: t(`进度 ${i * 10}%`, `Progress ${i * 10}%`),
    keywords: `进度 progress ${i * 10}%`,
  }));

  const months: NodeIconOption[] = MONTHS.map((m, i) => ({
    id: `month-${i + 1}`,
    label: t(`${m} · ${i + 1}月`, `${m} · month ${i + 1}`),
    keywords: `月份 月 month ${m} ${i + 1}`,
  }));

  return [
    { name: t('优先级', 'Priority'), items: priority },
    { name: t('标签', 'Tag'), items: colors('tag', 'tag', 'tag', '标签') },
    { name: t('进度', 'Progress'), items: progress },
    { name: t('旗帜', 'Flag'), items: colors('flag', 'flag', 'flag', '旗帜') },
    { name: t('星标', 'Star'), items: colors('star', 'star', 'star', '星标') },
    { name: t('月份', 'Month'), items: months },
  ];
}

export const NODE_ICON_GROUPS: NodeIconGroup[] = buildGroups();

const VALID_ICONS = new Set<string>();
for (const group of NODE_ICON_GROUPS) {
  for (const item of group.items) VALID_ICONS.add(item.id);
}

export function isValidNodeIcon(icon: string): boolean {
  return VALID_ICONS.has(icon);
}

function badge(color: string, inner: string): string {
  return `<circle cx="8" cy="8" r="7" fill="${color}"/>${inner}`;
}

function priorityContent(key: string): string {
  const color = PRIORITY_COLORS[key] ?? PRIORITY_COLORS['0'];
  const text = key === 'bang' ? '!' : key;
  const size = key === 'bang' ? 10 : 9;
  return badge(
    color,
    `<text x="8" y="8.3" font-size="${size}" font-weight="700" font-family="-apple-system, 'Segoe UI', sans-serif" text-anchor="middle" dominant-baseline="central" fill="#ffffff">${text}</text>`,
  );
}

function flagContent(color: string): string {
  return badge(
    color,
    '<path d="M4.7 3.4v9.2" fill="none" stroke="#ffffff" stroke-width="1.35" stroke-linecap="round"/>' +
      '<path d="M5.2 4.1h6.1l-1.35 2.25L11.3 8.6H5.2z" fill="#ffffff"/>',
  );
}

function starContent(color: string): string {
  return badge(
    color,
    '<polygon points="8,3.4 9.32,6.47 12.64,6.82 10.2,9.03 10.9,12.35 8,10.65 5.1,12.35 5.8,9.03 3.36,6.82 6.68,6.47" fill="#ffffff"/>',
  );
}

function progressContent(level: number): string {
  const lv = Math.max(0, Math.min(10, level));
  const bg = '#e3f3e6';
  const fg = '#4c9a5e';
  if (lv <= 0) {
    return `<circle cx="8" cy="8" r="6.6" fill="${bg}"/>`;
  }
  if (lv >= 10) {
    return (
      `<circle cx="8" cy="8" r="6.6" fill="${fg}"/>` +
      '<path d="M5.2 8.2l1.9 1.9 3.7-4.1" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
    );
  }
  const frac = lv / 10;
  const ang = -Math.PI / 2 + frac * Math.PI * 2;
  const x = (8 + 6.6 * Math.cos(ang)).toFixed(2);
  const y = (8 + 6.6 * Math.sin(ang)).toFixed(2);
  const large = frac > 0.5 ? 1 : 0;
  return (
    `<circle cx="8" cy="8" r="6.6" fill="${bg}"/>` +
    `<path d="M 8 8 L 8 1.4 A 6.6 6.6 0 ${large} 1 ${x} ${y} Z" fill="${fg}"/>`
  );
}

function monthContent(month: number): string {
  const idx = Math.max(1, Math.min(12, month)) - 1;
  return badge(
    '#5b7cfa',
    `<text x="8" y="8.2" font-size="6.6" font-weight="700" font-family="-apple-system, 'Segoe UI', sans-serif" text-anchor="middle" dominant-baseline="central" fill="#ffffff">${MONTHS[idx]}</text>`,
  );
}

const innerCache = new Map<string, string>();

/** 图标的 SVG 内部标记（16×16 坐标系）；无效 id 返回 null */
export function nodeIconSvgContent(icon: string): string | null {
  if (!VALID_ICONS.has(icon)) return null;
  const cached = innerCache.get(icon);
  if (cached !== undefined) return cached;

  let inner: string;
  if (icon.startsWith('priority-')) {
    inner = priorityContent(icon.slice('priority-'.length));
  } else if (icon.startsWith('tag-')) {
    inner = `<circle cx="8" cy="8" r="6" fill="${COLORS[icon.slice(4)] ?? COLORS.gray}"/>`;
  } else if (icon.startsWith('progress-')) {
    inner = progressContent(Number(icon.slice('progress-'.length)));
  } else if (icon.startsWith('flag-')) {
    inner = flagContent(COLORS[icon.slice(5)] ?? COLORS.gray);
  } else if (icon.startsWith('star-')) {
    inner = starContent(COLORS[icon.slice(5)] ?? COLORS.gray);
  } else if (icon.startsWith('month-')) {
    inner = monthContent(Number(icon.slice('month-'.length)));
  } else {
    return null;
  }
  innerCache.set(icon, inner);
  return inner;
}

/** 创建用于 DOM 的内联 SVG 元素 */
export function createNodeIconElement(icon: string, size = NODE_ICON_SIZE): SVGSVGElement | null {
  const inner = nodeIconSvgContent(icon);
  if (!inner) return null;
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${inner}</svg>`,
    'image/svg+xml',
  );
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg') return null;
  const svg = document.importNode(root, true) as unknown as SVGSVGElement;
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  return svg;
}
