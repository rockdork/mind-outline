// 结构与分支线选择面板的小预览图标（静态 SVG，DOM 用 DOMParser 创建）。

import type { ThemeKind } from './model';

const SVG_NS = 'http://www.w3.org/2000/svg';

interface PreviewDef {
  viewBox: string;
  markup: string;
}

// 统一 64×36 画布：节点用细小的圆角块，连线用 1.6px 线，观感干净、与飞书面板一致
const R = 'rx="2.5"';

const RIGHT_MARKUP =
  `<rect x="4" y="14" width="13" height="8" ${R}/>` +
  `<rect x="47" y="4" width="13" height="8" ${R}/>` +
  `<rect x="47" y="14" width="13" height="8" ${R}/>` +
  `<rect x="47" y="24" width="13" height="8" ${R}/>` +
  '<path d="M17 18H30M30 8V28M30 8H47M30 18H47M30 28H47"/>';

const PREVIEWS: Record<string, PreviewDef> = {
  right: {
    viewBox: '0 0 64 36',
    markup: RIGHT_MARKUP,
  },
  left: {
    viewBox: '0 0 64 36',
    markup: `<g transform="translate(64 0) scale(-1 1)">${RIGHT_MARKUP}</g>`,
  },
  mindmap: {
    viewBox: '0 0 64 36',
    markup:
      `<rect x="26" y="14" width="12" height="8" ${R}/>` +
      `<rect x="4" y="5" width="12" height="8" ${R}/>` +
      `<rect x="4" y="23" width="12" height="8" ${R}/>` +
      `<rect x="48" y="5" width="12" height="8" ${R}/>` +
      `<rect x="48" y="23" width="12" height="8" ${R}/>` +
      '<path d="M26 18H22M22 9V27M22 9H16M22 27H16M38 18H42M42 9V27M42 9H48M42 27H48"/>',
  },
  org: {
    viewBox: '0 0 64 36',
    markup:
      `<rect x="26" y="4" width="12" height="8" ${R}/>` +
      `<rect x="4" y="24" width="12" height="8" ${R}/>` +
      `<rect x="26" y="24" width="12" height="8" ${R}/>` +
      `<rect x="48" y="24" width="12" height="8" ${R}/>` +
      '<path d="M32 12V18M10 18H54M10 18V24M32 18V24M54 18V24"/>',
  },
  elbow: {
    viewBox: '0 0 64 36',
    markup:
      `<path d="M6 18H18"/><rect x="4" y="14" width="14" height="8" ${R}/><rect x="52" y="6" width="8" height="8" ${R}/><rect x="52" y="22" width="8" height="8" ${R}/><path d="M18 18H22Q26 18 26 14V12Q26 8 30 8H52M18 18H22Q26 18 26 22V24Q26 28 30 28H52"/>`,
  },
  curve: {
    viewBox: '0 0 64 36',
    markup:
      `<rect x="4" y="14" width="14" height="8" ${R}/><rect x="50" y="6" width="10" height="8" ${R}/><rect x="50" y="22" width="10" height="8" ${R}/><path d="M18 18C32 18 34 10 46 10H50M18 18C32 18 34 26 46 26H50"/>`,
  },
};

export function createStructurePreviewSvg(kind: string): SVGSVGElement {
  const def = PREVIEWS[kind] ?? PREVIEWS.right;
  // 线稿风格：节点是圆角细线框，连线是 1.6px 细线，颜色走 currentColor
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}" viewBox="${def.viewBox}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${def.markup}</svg>`,
    'image/svg+xml',
  );
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  svg.classList.add('om-structure-svg');
  return svg;
}

// 形式主题预览：把节点形态与默认连线放在同一张小图里，不靠色点区分
const THEME_PREVIEWS: Record<ThemeKind, string> = {
  simple:
    `<path d="M17 18H25Q29 18 29 14V12Q29 9 32 9H40M17 18H25Q29 18 29 22V24Q29 27 32 27H40"/>` +
    `<rect x="3" y="12" width="14" height="12" rx="4" fill="currentColor" stroke="none" opacity="0.9"/>` +
    `<rect x="40" y="4" width="21" height="10" rx="5" fill="currentColor" stroke="none" opacity="0.22"/>` +
    `<rect x="40" y="22" width="21" height="10" rx="5" fill="currentColor" stroke="none" opacity="0.22"/>`,
  card:
    `<path d="M17 18C28 18 27 9 40 9M17 18C28 18 27 27 40 27"/>` +
    `<rect x="3" y="12" width="14" height="12" rx="3" fill="currentColor" stroke="none" opacity="0.9"/>` +
    `<rect x="40" y="4" width="21" height="10" rx="2.5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-opacity="0.8" stroke-width="1.2"/>` +
    `<rect x="40" y="22" width="21" height="10" rx="2.5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-opacity="0.8" stroke-width="1.2"/>`,
  underline:
    `<path d="M17 18C28 18 27 9 40 9M17 18C28 18 27 27 40 27"/>` +
    `<rect x="3" y="12" width="14" height="3.5" rx="1.75" fill="currentColor" stroke="none" opacity="0.92"/>` +
    `<rect x="3" y="20" width="17" height="2" rx="1" fill="currentColor" stroke="none" opacity="0.92"/>` +
    `<rect x="40" y="5" width="20" height="3" rx="1.5" fill="currentColor" stroke="none" opacity="0.78"/>` +
    `<rect x="40" y="10" width="21" height="1.8" rx="0.9" fill="currentColor" stroke="none" opacity="0.52"/>` +
    `<rect x="40" y="23" width="19" height="2.5" rx="1.25" fill="currentColor" stroke="none" opacity="0.55"/>` +
    `<rect x="40" y="27.5" width="21" height="1.4" rx="0.7" fill="currentColor" stroke="none" opacity="0.3"/>`,
};

export function createThemePreviewSvg(kind: ThemeKind): SVGSVGElement {
  const markup = THEME_PREVIEWS[kind] ?? THEME_PREVIEWS.simple;
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}" viewBox="0 0 64 36" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${markup}</svg>`,
    'image/svg+xml',
  );
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  svg.classList.add('om-theme-preview');
  return svg;
}
