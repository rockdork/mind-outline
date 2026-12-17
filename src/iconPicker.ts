import { App, Modal } from 'obsidian';
import { icon } from './icons';
import { t } from './i18n';
import {
  NODE_ICON_GROUPS,
  createNodeIconElement,
  type NodeIconOption,
} from './nodeIconData';

export interface IconPickerOptions {
  current?: string | null;
  /** 选中节点数量（多选时提示批量应用） */
  count?: number;
  onPick: (icon: string | null) => void;
}

function svgEl(markup: string, cls: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${markup}</svg>`,
    'image/svg+xml',
  );
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  svg.classList.add(cls);
  return svg;
}

export class IconPickerModal extends Modal {
  private opts: IconPickerOptions;
  private collapsed = new Set<string>();

  constructor(app: App, opts: IconPickerOptions) {
    super(app);
    this.opts = opts;
  }

  onOpen(): void {
    const { contentEl } = this;
    this.modalEl.addClass('om-modal-shell', 'om-icon-shell');
    this.titleEl.setText(t('选择节点图标', 'Choose node icon'));
    contentEl.empty();
    contentEl.addClass('om-icon-content');
    contentEl.setAttribute('aria-label', t('选择节点图标', 'Choose node icon'));

    const count = this.opts.count ?? 1;
    const header = contentEl.createDiv({ cls: 'om-icon-header' });
    header.createDiv({ cls: 'om-icon-title', text: t('选择节点图标', 'Choose node icon') });
    header.createDiv({
      cls: 'om-icon-subtitle',
      text:
        count > 1
          ? t(`点击应用到选中的 ${count} 个节点`, `Click to apply to ${count} selected nodes`)
          : t('作为前导图标显示在节点文字之前', 'Shown as a leading icon before the node text'),
    });

    const top = contentEl.createDiv({ cls: 'om-icon-top' });
    const searchWrap = top.createDiv({ cls: 'om-icon-search-wrap' });
    searchWrap.appendChild(
      svgEl(
        '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
        'om-icon-search-ic',
      ),
    );
    // 不写 type="text"：Obsidian 主题与用户片段用 input[type=text] 全局描边，省略 type 即默认文本输入，避开它们
    const search = searchWrap.createEl('input', {
      cls: 'om-icon-search',
      attr: { placeholder: t('搜索图标…', 'Search icons…'), 'aria-label': t('搜索图标', 'Search icons') },
    });
    search.spellcheck = false;

    if (this.opts.current) {
      const clear = top.createEl('button', {
        cls: 'om-icon-clear',
        attr: { type: 'button', title: t('移除当前图标', 'Remove icon'), 'aria-label': t('移除当前图标', 'Remove icon') },
      });
      clear.appendChild(icon('eraser'));
      clear.addEventListener('click', () => this.pick(null));
    }

    const list = contentEl.createDiv({ cls: 'om-icon-list' });
    const groups = NODE_ICON_GROUPS.map((g) => {
      const section = list.createDiv({ cls: 'om-icon-group' });
      const head = section.createEl('button', {
        cls: 'om-icon-group-head',
        attr: { type: 'button', 'aria-expanded': 'true' },
      });
      head.appendChild(
        svgEl('<path d="m9 6 6 6-6 6"/>', 'om-icon-chevron'),
      );
      head.createSpan({ cls: 'om-icon-group-name', text: g.name });
      head.createSpan({
        cls: 'om-icon-count',
        text: String(g.items.length),
        attr: { 'aria-hidden': 'true' },
      });
      const grid = section.createDiv({ cls: 'om-icon-grid' });
      const records: { btn: HTMLButtonElement; item: NodeIconOption }[] = [];
      for (const item of g.items) {
        const btn = grid.createEl('button', {
          cls: 'om-icon-item',
          attr: { type: 'button', title: item.label, 'aria-label': item.label },
        });
        if (item.id === this.opts.current) {
          btn.addClass('is-active');
          btn.setAttribute('aria-pressed', 'true');
        }
        const svg = createNodeIconElement(item.id);
        if (svg) btn.appendChild(svg);
        btn.addEventListener('click', () => this.pick(item.id));
        records.push({ btn, item });
      }
      head.addEventListener('click', () => {
        if (this.collapsed.has(g.name)) this.collapsed.delete(g.name);
        else this.collapsed.add(g.name);
        const collapsed = this.collapsed.has(g.name);
        section.toggleClass('is-collapsed', collapsed);
        head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
      return { section, head, records, name: g.name };
    });

    const empty = contentEl.createDiv({
      cls: 'om-icon-empty',
      text: t('没有匹配的图标', 'No matching icons'),
    });
    empty.hide();

    const filter = (): void => {
      const q = search.value.trim().toLowerCase();
      let totalShown = 0;
      for (const g of groups) {
        let shown = 0;
        for (const { btn, item } of g.records) {
          const hit =
            q === '' ||
            item.label.toLowerCase().includes(q) ||
            item.keywords.toLowerCase().includes(q);
          btn.toggleClass('is-filtered', !hit);
          if (hit) shown += 1;
        }
        g.section.toggleClass('is-filtered', shown === 0);
        totalShown += shown;
        if (q !== '' && shown > 0 && this.collapsed.has(g.name)) {
          // 搜索时自动展开有命中的分组
          g.section.removeClass('is-collapsed');
          g.head.setAttribute('aria-expanded', 'true');
        }
      }
      empty.toggle(totalShown === 0);
    };
    search.addEventListener('input', filter);

    search.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (search.value.trim() === '') return;
        const first = list.querySelector(
          '.om-icon-item:not(.is-filtered)',
        ) as HTMLButtonElement | null;
        if (first) first.click();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        this.close();
      }
    });

    window.setTimeout(() => search.focus(), 0);
  }

  private pick(icon: string | null): void {
    this.opts.onPick(icon);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
