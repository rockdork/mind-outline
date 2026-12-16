import { App, Modal } from 'obsidian';
import {
  NODE_ICON_GROUPS,
  createNodeIconElement,
  type NodeIconOption,
} from './nodeIconData';

export interface IconPickerOptions {
  current?: string | null;
  onPick: (icon: string | null) => void;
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
    this.modalEl.addClass('om-modal-shell');
    this.modalEl.addClass('om-icon-shell');
    this.titleEl.setText('节点图标');
    contentEl.empty();
    contentEl.addClass('om-modal');

    const top = contentEl.createDiv({ cls: 'om-icon-top' });
    const search = top.createEl('input', {
      cls: 'om-modal-input om-icon-search',
      type: 'text',
      attr: { placeholder: '搜索图标（优先级 / 标签 / 进度 / 旗帜 / 星标 / 月份）' },
    });
    if (this.opts.current) {
      const clear = top.createEl('button', {
        cls: 'om-icon-clear',
        text: '移除',
        attr: { type: 'button', title: '移除节点图标' },
      });
      clear.addEventListener('click', () => this.pick(null));
    }

    const list = contentEl.createDiv({ cls: 'om-icon-list' });
    const groups = NODE_ICON_GROUPS.map((g) => {
      const section = list.createDiv({ cls: 'om-icon-group' });
      const head = section.createEl('button', {
        cls: 'om-icon-group-head',
        attr: { type: 'button', 'aria-expanded': 'true' },
      });
      const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chev.setAttribute('viewBox', '0 0 24 24');
      chev.classList.add('om-icon-chevron');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M9 6l6 6-6 6');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '2');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      chev.appendChild(path);
      head.appendChild(chev);
      head.createSpan({ text: g.name });
      const grid = section.createDiv({ cls: 'om-icon-grid' });
      const records: { btn: HTMLButtonElement; item: NodeIconOption }[] = [];
      for (const item of g.items) {
        const btn = grid.createEl('button', {
          cls: 'om-icon-item',
          attr: { type: 'button', title: item.label, 'aria-label': item.label },
        });
        if (item.id === this.opts.current) btn.addClass('is-active');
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

    const filter = (): void => {
      const q = search.value.trim().toLowerCase();
      for (const g of groups) {
        let shown = 0;
        for (const { btn, item } of g.records) {
          const hit =
            q === '' ||
            item.label.toLowerCase().includes(q) ||
            item.keywords.toLowerCase().includes(q);
          btn.style.display = hit ? '' : 'none';
          if (hit) shown += 1;
        }
        g.section.style.display = shown > 0 ? '' : 'none';
        if (q !== '' && shown > 0 && this.collapsed.has(g.name)) {
          // 搜索时自动展开有命中的分组
          g.section.removeClass('is-collapsed');
          g.head.setAttribute('aria-expanded', 'true');
        }
      }
    };
    search.addEventListener('input', filter);

    search.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const q = search.value.trim();
        if (q === '') return;
        const first = list.querySelector(
          '.om-icon-item:not([style*="display: none"])',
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
