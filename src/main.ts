import {
  Notice,
  Plugin,
  PluginSettingTab,
  TFile,
  addIcon,
  normalizePath,
} from 'obsidian';
import type { SettingDefinitionItem } from 'obsidian';
import { MIND_EXTENSION, VIEW_TYPE_MIND, MindFileView } from './view';
import { MIND_ICON_ID, MIND_ICON_SVG } from './icons';
import { createDoc, serializeMind } from './model';
import { FilePickModal, joinVaultPath } from './modals';
import {
  exportFreeMind,
  exportMarkdown,
  exportMermaid,
  exportOpml,
  importFreeMind,
  importMarkdown,
  importOpml,
} from './interop';
import { downloadBlob } from './render';

type ImportKind = 'markdown' | 'opml' | 'freemind';
type ExportKind = 'markdown' | 'opml' | 'freemind' | 'mermaid';

const IMPORT_EXTS: Record<ImportKind, string[]> = {
  markdown: ['md', 'markdown'],
  opml: ['opml'],
  freemind: ['mm'],
};

const IMPORT_LABELS: Record<ImportKind, string> = {
  markdown: 'Markdown 大纲',
  opml: 'OPML',
  freemind: 'FreeMind（.mm）',
};

interface MindPluginSettings {
  /** 新建 .mind 文件时默认放在这个文件夹（空 = 库根目录） */
  newFileFolder: string;
  /** 打开空 .mind 文件时是否直接呈现默认根节点（首次编辑才落盘） */
  applyTemplateToBlank: boolean;
}

const DEFAULT_SETTINGS: MindPluginSettings = {
  newFileFolder: '',
  applyTemplateToBlank: true,
};

export default class MindPlugin extends Plugin {
  settings: MindPluginSettings = { ...DEFAULT_SETTINGS };

  async onload(): Promise<void> {
    await this.loadSettings();

    addIcon(MIND_ICON_ID, MIND_ICON_SVG);

    this.registerView(VIEW_TYPE_MIND, (leaf) => new MindFileView(leaf, this));
    this.registerExtensions([MIND_EXTENSION], VIEW_TYPE_MIND);

    this.addRibbonIcon(MIND_ICON_ID, '新建思维导图', () => {
      void this.createNewMind();
    });

    this.addCommand({
      id: 'create-mind',
      name: '新建思维导图',
      callback: () => {
        void this.createNewMind();
      },
    });

    this.addCommand({
      id: 'toggle-view',
      name: '切换 导图 / 大纲',
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicToggleMode();
        return true;
      },
    });

    this.addCommand({
      id: 'fit-view',
      name: '适配视图到窗口',
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicFit();
        return true;
      },
    });

    this.addCommand({
      id: 'export-png',
      name: '导出为 PNG 图片',
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicExport('png');
        return true;
      },
    });

    this.addCommand({
      id: 'export-svg',
      name: '导出为 SVG 图片',
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicExport('svg');
        return true;
      },
    });

    const exportCommands: { id: string; name: string; kind: ExportKind }[] = [
      { id: 'export-markdown', name: '导出为 Markdown 大纲', kind: 'markdown' },
      { id: 'export-opml', name: '导出为 OPML（幕布 / MindNode 等）', kind: 'opml' },
      { id: 'export-freemind', name: '导出为 FreeMind（.mm）', kind: 'freemind' },
      { id: 'export-mermaid', name: '导出为 Mermaid mindmap', kind: 'mermaid' },
    ];
    for (const c of exportCommands) {
      this.addCommand({
        id: c.id,
        name: c.name,
        checkCallback: (checking) => {
          const view = this.getActiveMind();
          if (!view) return false;
          if (!checking) void this.exportExternal(c.kind);
          return true;
        },
      });
    }

    const importCommands: { id: string; name: string; kind: ImportKind }[] = [
      { id: 'import-markdown', name: '从 Markdown 大纲导入为 .mind', kind: 'markdown' },
      { id: 'import-opml', name: '从 OPML 导入为 .mind', kind: 'opml' },
      { id: 'import-freemind', name: '从 FreeMind（.mm）导入为 .mind', kind: 'freemind' },
    ];
    for (const c of importCommands) {
      this.addCommand({
        id: c.id,
        name: c.name,
        callback: () => {
          this.pickImportFile(c.kind);
        },
      });
    }

    // 外部修改 .mind 文件时刷新已打开的视图
    this.registerEvent(
      this.app.vault.on('modify', (file) => {
        if (!(file instanceof TFile)) return;
        if (file.extension.toLowerCase() !== MIND_EXTENSION) return;
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_MIND)) {
          const view = leaf.view;
          if (view instanceof MindFileView && view.file?.path === file.path) {
            view.handleExternalModify();
          }
        }
      }),
    );

    this.addSettingTab(new MindSettingTab(this.app, this));
  }

  private getActiveMind(): MindFileView | null {
    const view = this.app.workspace.getActiveViewOfType(MindFileView);
    if (view instanceof MindFileView) return view;
    // 焦点不在 .mind 视图上时（例如刚点了侧栏），退回到最近活跃的叶子里找
    const recent = this.app.workspace.getMostRecentLeaf();
    if (recent?.view instanceof MindFileView) return recent.view;
    return null;
  }

  async loadSettings(): Promise<void> {
    // loadData() 返回 any：按字段类型收窄后再合并，避免把未知结构直接当设置用
    const data: unknown = await this.loadData();
    const next = { ...DEFAULT_SETTINGS };
    if (data && typeof data === 'object') {
      const rec = data as Record<string, unknown>;
      if (typeof rec.newFileFolder === 'string') next.newFileFolder = rec.newFileFolder;
      if (typeof rec.applyTemplateToBlank === 'boolean') {
        next.applyTemplateToBlank = rec.applyTemplateToBlank;
      }
    }
    this.settings = next;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async openMindFile(file: TFile, newLeaf: boolean): Promise<void> {
    const leaf = this.app.workspace.getLeaf(newLeaf);
    await leaf.openFile(file);
    await this.app.workspace.revealLeaf(leaf);
  }

  // -------------------------------------------------------------------------
  // 外部格式互操作（Markdown / OPML / FreeMind / Mermaid）
  // -------------------------------------------------------------------------

  async exportExternal(kind: ExportKind): Promise<void> {
    const view = this.getActiveMind();
    if (!view) {
      new Notice('请先打开一个 .mind 文件');
      return;
    }
    const doc = view.publicDoc();
    const base = (view.file?.basename ?? 'mindmap').replace(/\.mind$/i, '');
    let content: string;
    let ext: string;
    let mime: string;
    switch (kind) {
      case 'markdown':
        content = exportMarkdown(doc);
        ext = 'md';
        mime = 'text/markdown';
        break;
      case 'opml':
        content = exportOpml(doc);
        ext = 'opml';
        mime = 'text/x-opml';
        break;
      case 'freemind':
        content = exportFreeMind(doc);
        ext = 'mm';
        mime = 'text/xml';
        break;
      case 'mermaid':
        content = exportMermaid(doc);
        ext = 'mmd';
        mime = 'text/plain';
        break;
    }
    try {
      downloadBlob(new Blob([content], { type: mime }), `${base}.${ext}`);
      new Notice(`已导出 ${base}.${ext}`);
    } catch (e) {
      new Notice(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  pickImportFile(kind: ImportKind): void {
    const exts = IMPORT_EXTS[kind];
    const files = this.app.vault
      .getFiles()
      .filter((f) => exts.includes(f.extension.toLowerCase()))
      .sort((a, b) => a.path.localeCompare(b.path));
    if (files.length === 0) {
      new Notice(`库里没有 .${exts[0]} 文件可导入`);
      return;
    }
    new FilePickModal(
      this.app,
      files,
      `选择要导入的 ${IMPORT_LABELS[kind]} 文件`,
      (file) => {
        void this.importExternalFile(file, kind);
      },
    ).open();
  }

  private async importExternalFile(file: TFile, kind: ImportKind): Promise<void> {
    let raw: string;
    try {
      raw = await this.app.vault.read(file);
    } catch (e) {
      new Notice(`读取失败：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    let doc;
    try {
      if (kind === 'markdown') doc = importMarkdown(raw);
      else if (kind === 'opml') doc = importOpml(raw);
      else doc = importFreeMind(raw);
    } catch (e) {
      new Notice(`导入失败：${e instanceof Error ? e.message : String(e)}`);
      return;
    }

    const folder = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
    const base = file.basename;
    let path = joinVaultPath(folder, base);
    let n = 1;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = joinVaultPath(folder, `${base}-${n}`);
      n += 1;
    }
    try {
      const created = await this.app.vault.create(path, serializeMind(doc));
      new Notice(`已导入为 ${path}`);
      await this.openMindFile(created, false);
    } catch (e) {
      new Notice(`创建 .mind 失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async createNewMind(): Promise<void> {
    const folder = this.settings.newFileFolder.trim();
    const targetFolder = normalizePath(folder || '/');
    try {
      if (folder) {
        const dir = this.app.vault.getAbstractFileByPath(targetFolder);
        if (!dir) await this.app.vault.createFolder(targetFolder);
      }
      // 不弹命名框：默认「未命名」，重名依次「未命名 1」「未命名 2」…，之后在文件列表右键重命名即可
      let path = joinVaultPath(folder, '未命名');
      let n = 1;
      while (this.app.vault.getAbstractFileByPath(path)) {
        path = joinVaultPath(folder, `未命名 ${n}`);
        n += 1;
      }
      const file = await this.app.vault.create(path, serializeMind(createDoc()));
      await this.openMindFile(file, false);
    } catch (e) {
      new Notice(`新建失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

class MindSettingTab extends PluginSettingTab {
  plugin: MindPlugin;

  constructor(app: Plugin['app'], plugin: MindPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /**
   * 声明式设置（Obsidian 1.13+）：可被设置面板的搜索索引到，值自动读写 plugin.settings。
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: '新建文件默认文件夹',
        desc: '新建 .mind 文件时放到这个文件夹；留空表示库根目录。',
        control: { type: 'text', key: 'newFileFolder', placeholder: '例如 导图/' },
      },
      {
        name: '空文件默认显示根节点',
        desc: '打开一个空的 .mind 文件时，直接显示「中心主题」根节点（首次编辑后才写入文件）。',
        control: { type: 'toggle', key: 'applyTemplateToBlank', defaultValue: true },
      },
    ];
  }
}
