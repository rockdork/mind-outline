import { App, Modal } from 'obsidian';

/** 常用 emoji，按主题分组。够用即可，不做全量 Unicode 表。 */
const GROUPS: { name: string; items: string[] }[] = [
  {
    name: '状态',
    items: ['✅', '☑️', '❌', '⏳', '🔄', '⏸️', '🚧', '🎯', '🔥', '⚡', '💡', '⚠️', '❗', '❓', '🆕', '⭐', '🌟', '✨'],
  },
  {
    name: '进度',
    items: ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪'],
  },
  {
    name: '工作',
    items: ['📌', '📎', '📝', '📄', '📁', '📂', '🗂️', '📊', '📈', '📉', '🗓️', '⏰', '🔔', '🔍', '🔗', '💻', '🖥️', '⌨️'],
  },
  {
    name: '人物',
    items: ['👤', '👥', '🙋', '💬', '💭', '🤝', '👍', '👎', '👀', '🧑‍💻', '🧠', '❤️', '💪', '🎉', '🏆', '🚀'],
  },
  {
    name: '符号',
    items: ['✔️', '➕', '➖', '❎', '⭕', '➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '🔸', '🔹', '▪️', '▫️', '•', '§', '¶'],
  },
];

export class EmojiPickerModal extends Modal {
  private onPick: (emoji: string) => void;

  constructor(app: App, onPick: (emoji: string) => void) {
    super(app);
    this.onPick = onPick;
  }

  onOpen(): void {
    const { contentEl } = this;
    this.modalEl.addClass('om-modal-shell');
    this.titleEl.setText('插入 Emoji');
    contentEl.empty();
    contentEl.addClass('om-modal');

    const search = contentEl.createEl('input', {
      cls: 'om-modal-input',
      type: 'text',
      attr: { placeholder: '搜索或直接输入 emoji，回车插入' },
    });

    const list = contentEl.createDiv({ cls: 'om-emoji-list' });
    const groups = GROUPS.map((g) => {
      const wrap = list.createDiv({ cls: 'om-emoji-group' });
      wrap.createDiv({ cls: 'om-emoji-group-name', text: g.name });
      const grid = wrap.createDiv({ cls: 'om-emoji-grid' });
      const btns: HTMLButtonElement[] = [];
      for (const e of g.items) {
        const b = grid.createEl('button', {
          cls: 'om-emoji-btn',
          text: e,
          attr: { type: 'button', 'aria-label': e },
        });
        b.dataset.emoji = e;
        b.addEventListener('click', () => this.pick(e));
        btns.push(b);
      }
      return { wrap, btns };
    });

    const filter = (): void => {
      const q = search.value.trim();
      for (const { wrap, btns } of groups) {
        let shown = 0;
        for (const b of btns) {
          const hit = q === '' || (b.dataset.emoji ?? '').includes(q);
          b.style.display = hit ? '' : 'none';
          if (hit) shown += 1;
        }
        wrap.style.display = shown > 0 ? '' : 'none';
      }
    };
    search.addEventListener('input', filter);

    search.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const q = search.value.trim();
        if (q === '') return;
        // 直接输入 emoji 原样插入；否则取第一个可见的匹配项
        const first = list.querySelector(
          '.om-emoji-btn:not([style*="display: none"])',
        ) as HTMLButtonElement | null;
        this.pick(first?.dataset.emoji ?? q);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        this.close();
      }
    });

    window.setTimeout(() => search.focus(), 0);
  }

  private pick(emoji: string): void {
    this.onPick(emoji);
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
