// 结构与分支线选择面板的小预览图标（静态 SVG，DOM 用 DOMParser 创建）。

const SVG_NS = 'http://www.w3.org/2000/svg';

interface PreviewDef {
  viewBox: string;
  markup: string;
}

const PREVIEWS: Record<string, PreviewDef> = {
  right: {
    viewBox: '0 0 56 32',
    markup:
      '<circle cx="7" cy="16" r="3" fill="currentColor" stroke="none"/>' +
      '<path d="M9.5 16h4.5c4 0 4.5-8.5 9-8.5H44M9.5 16H44M9.5 16h4.5c4 0 4.5 8.5 9 8.5H44"/>',
  },
  left: {
    viewBox: '0 0 56 32',
    markup:
      '<g transform="translate(56 0) scale(-1 1)">' +
      '<circle cx="7" cy="16" r="3" fill="currentColor" stroke="none"/>' +
      '<path d="M9.5 16h4.5c4 0 4.5-8.5 9-8.5H44M9.5 16H44M9.5 16h4.5c4 0 4.5 8.5 9 8.5H44"/>' +
      '</g>',
  },
  mindmap: {
    viewBox: '0 0 56 32',
    markup:
      '<circle cx="28" cy="16" r="3" fill="currentColor" stroke="none"/>' +
      '<path d="M25.5 16h-3c-4 0-4.5-8-9-8H4M22.5 16H4M25.5 16h-3c-4 0-4.5 8-9 8H4"/>' +
      '<g transform="translate(56 0) scale(-1 1)">' +
      '<path d="M25.5 16h-3c-4 0-4.5-8-9-8H4M22.5 16H4M25.5 16h-3c-4 0-4.5 8-9 8H4"/>' +
      '</g>',
  },
  org: {
    viewBox: '0 0 56 32',
    markup:
      '<circle cx="28" cy="5" r="3" fill="currentColor" stroke="none"/>' +
      '<path d="M28 8v3c0 3-2 4-5 4h-9M28 11c0 3 2 4 5 4h9M28 11v4"/>' +
      '<path d="M6 25h11M22.5 25h11M39 25h11" stroke-width="3.2"/>',
  },
  elbow: {
    viewBox: '0 0 72 32',
    markup:
      '<path d="M6 16h20M26 16V9.5c0-1.8 1.2-2.8 3-2.8h19M26 16v6.5c0 1.8 1.2 2.8 3 2.8h19"/>',
  },
  curve: {
    viewBox: '0 0 72 32',
    markup:
      '<path d="M6 16h22M28 16c10 0 11-9.5 23-9.5M28 16c10 0 11 9.5 23 9.5"/>',
  },
};

export function createStructurePreviewSvg(kind: string): SVGSVGElement {
  const def = PREVIEWS[kind] ?? PREVIEWS.right;
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}" viewBox="${def.viewBox}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${def.markup}</svg>`,
    'image/svg+xml',
  );
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  svg.classList.add('om-structure-svg');
  return svg;
}
