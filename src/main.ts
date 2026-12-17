import {
  Notice,
  Plugin,
  PluginSettingTab,
  TFolder,
  TFile,
  addIcon,
  getLanguage,
  normalizePath,
} from 'obsidian';
import type { SettingDefinitionItem } from 'obsidian';
import { resolveLanguage, setLanguage, t } from './i18n';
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

const IMPORT_LABELS: Record<ImportKind, () => string> = {
  markdown: () => t('Markdown 大纲', 'Markdown outline'),
  opml: () => 'OPML',
  freemind: () => t('FreeMind（.mm）', 'FreeMind (.mm)'),
};

/** 反馈表单（与 Grid Multitable 共用同一份腾讯文档收集表） */
const FEEDBACK_FORM_URL =
  'https://docs.qq.com/smartsheet/form/AdcPaBcltOKC%2Ft00i2h%2FvJ4raj?tab=t00i2h';

export interface MindPluginSettings {
  /** 新建 .mind 文件时默认放在这个文件夹（空 = 库根目录） */
  newFileFolder: string;
  /** 打开空 .mind 文件时是否直接呈现默认根节点（首次编辑才落盘） */
  applyTemplateToBlank: boolean;
  /** 画布是否显示点阵网格背景 */
  gridBackground: boolean;
  /** 界面语言：auto 跟随 Obsidian / zh / en */
  language: string;
}

const DEFAULT_SETTINGS: MindPluginSettings = {
  newFileFolder: '',
  applyTemplateToBlank: true,
  gridBackground: true,
  language: 'auto',
};

function obsidianLocale(): string {
  try {
    return typeof getLanguage === 'function' ? getLanguage() : '';
  } catch {
    return '';
  }
}

export default class MindPlugin extends Plugin {
  settings: MindPluginSettings = { ...DEFAULT_SETTINGS };

  async onload(): Promise<void> {
    await this.loadSettings();
    setLanguage(resolveLanguage(this.settings.language, obsidianLocale()));

    addIcon(MIND_ICON_ID, MIND_ICON_SVG);

    this.registerView(VIEW_TYPE_MIND, (leaf) => new MindFileView(leaf, this));
    this.registerExtensions([MIND_EXTENSION], VIEW_TYPE_MIND);

    this.addRibbonIcon(MIND_ICON_ID, t('新建思维导图', 'New mind map'), () => {
      void this.createNewMind();
    });

    this.addCommand({
      id: 'create-mind',
      name: t('新建思维导图', 'New mind map'),
      callback: () => {
        void this.createNewMind();
      },
    });

    this.addCommand({
      id: 'toggle-view',
      name: t('切换 导图 / 大纲', 'Toggle map / outline'),
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicToggleMode();
        return true;
      },
    });

    this.addCommand({
      id: 'fit-view',
      name: t('适配视图到窗口', 'Fit view to window'),
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicFit();
        return true;
      },
    });

    this.addCommand({
      id: 'export-png',
      name: t('导出为 PNG 图片', 'Export as PNG'),
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicExport('png');
        return true;
      },
    });

    this.addCommand({
      id: 'export-svg',
      name: t('导出为 SVG 图片', 'Export as SVG'),
      checkCallback: (checking) => {
        const view = this.getActiveMind();
        if (!view) return false;
        if (!checking) view.publicExport('svg');
        return true;
      },
    });

    const exportCommands: { id: string; name: string; kind: ExportKind }[] = [
      { id: 'export-markdown', name: t('导出为 Markdown 大纲', 'Export as Markdown outline'), kind: 'markdown' },
      { id: 'export-opml', name: t('导出为 OPML（幕布 / MindNode 等）', 'Export as OPML'), kind: 'opml' },
      { id: 'export-freemind', name: t('导出为 FreeMind（.mm）', 'Export as FreeMind (.mm)'), kind: 'freemind' },
      { id: 'export-mermaid', name: t('导出为 Mermaid mindmap', 'Export as Mermaid mindmap'), kind: 'mermaid' },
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
      { id: 'import-markdown', name: t('从 Markdown 大纲导入为 .mind', 'Import Markdown outline to .mind'), kind: 'markdown' },
      { id: 'import-opml', name: t('从 OPML 导入为 .mind', 'Import OPML to .mind'), kind: 'opml' },
      { id: 'import-freemind', name: t('从 FreeMind（.mm）导入为 .mind', 'Import FreeMind (.mm) to .mind'), kind: 'freemind' },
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
      if (typeof rec.gridBackground === 'boolean') next.gridBackground = rec.gridBackground;
      if (rec.language === 'auto' || rec.language === 'zh' || rec.language === 'en') {
        next.language = rec.language;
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
      new Notice(t('请先打开一个 .mind 文件', 'Open a .mind file first'));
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
      new Notice(t(`已导出 ${base}.${ext}`, `Exported ${base}.${ext}`));
    } catch (e) {
      new Notice(t(`导出失败：${e instanceof Error ? e.message : String(e)}`, `Export failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  pickImportFile(kind: ImportKind): void {
    const exts = IMPORT_EXTS[kind];
    const files = this.app.vault
      .getFiles()
      .filter((f) => exts.includes(f.extension.toLowerCase()))
      .sort((a, b) => a.path.localeCompare(b.path));
    if (files.length === 0) {
      new Notice(t(`库里没有 .${exts[0]} 文件可导入`, `No .${exts[0]} files in the vault to import`));
      return;
    }
    new FilePickModal(
      this.app,
      files,
      t(`选择要导入的 ${IMPORT_LABELS[kind]()} 文件`, `Choose a ${IMPORT_LABELS[kind]()} file to import`),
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
      new Notice(t(`读取失败：${e instanceof Error ? e.message : String(e)}`, `Read failed: ${e instanceof Error ? e.message : String(e)}`));
      return;
    }
    let doc;
    try {
      if (kind === 'markdown') doc = importMarkdown(raw);
      else if (kind === 'opml') doc = importOpml(raw);
      else doc = importFreeMind(raw);
    } catch (e) {
      new Notice(t(`导入失败：${e instanceof Error ? e.message : String(e)}`, `Import failed: ${e instanceof Error ? e.message : String(e)}`));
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
      new Notice(t(`已导入为 ${path}`, `Imported to ${path}`));
      await this.openMindFile(created, false);
    } catch (e) {
      new Notice(t(`创建 .mind 失败：${e instanceof Error ? e.message : String(e)}`, `Failed to create .mind: ${e instanceof Error ? e.message : String(e)}`));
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
      const untitled = t('未命名', 'Untitled');
      let path = joinVaultPath(folder, untitled);
      let n = 1;
      while (this.app.vault.getAbstractFileByPath(path)) {
        path = joinVaultPath(folder, `${untitled} ${n}`);
        n += 1;
      }
      const file = await this.app.vault.create(path, serializeMind(createDoc()));
      await this.openMindFile(file, false);
    } catch (e) {
      new Notice(t(`新建失败：${e instanceof Error ? e.message : String(e)}`, `Create failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  /** 设置变化后刷新所有已打开的 .mind 视图（语言、网格开关等） */
  refreshViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_MIND)) {
      const view = leaf.view;
      if (view instanceof MindFileView) view.refreshFromSettings();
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
   * 语言 / 文件夹 / 开关加反馈入口，与 Grid Multitable 的设置面板保持一致。
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    const currentFolder = (this.plugin.settings.newFileFolder || '').trim();
    const folderOptions: Record<string, string> = { '': t('库根目录', 'Vault root') };
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder && !!f.path && f.path !== '/')
      .map((f) => f.path)
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }));
    for (const f of folders) folderOptions[f] = f;
    if (currentFolder && !(currentFolder in folderOptions)) {
      folderOptions[currentFolder] = currentFolder;
    }
    const languageOptions: Record<string, string> = {
      auto: t('自动（跟随 Obsidian）', 'Auto (follow Obsidian)'),
      zh: '简体中文',
      en: 'English',
    };
    return [
      {
        name: t('界面语言', 'Interface language'),
        desc: t(
          '默认跟随 Obsidian 语言：简体中文使用中文，其他语言一律使用英文；也可以手动指定。',
          'Follows Obsidian language by default: Simplified Chinese uses Chinese; all other languages use English. You can also choose manually.',
        ),
        control: {
          type: 'dropdown',
          key: 'language',
          options: languageOptions,
          defaultValue: 'auto',
        },
      },
      {
        name: t('新建文件的默认文件夹', 'Default folder for new files'),
        desc: t(
          '从库内已有文件夹中选择；选择「库根目录」表示直接放在库根目录。',
          'Pick an existing vault folder; choose Vault root to put new files at the vault root.',
        ),
        control: {
          type: 'dropdown',
          key: 'newFileFolder',
          options: folderOptions,
          defaultValue: '',
        },
      },
      {
        name: t('空文件自动套用默认模板', 'Apply default template to empty files'),
        desc: t(
          '打开一个空的 .mind 文件时，直接显示「中心主题」根节点（首次编辑后才写入文件）。',
          'When opening an empty .mind file, show the "Center topic" root node right away (written only after the first edit).',
        ),
        control: { type: 'toggle', key: 'applyTemplateToBlank', defaultValue: true },
      },
      {
        name: t('显示网格背景', 'Show grid background'),
        desc: t(
          '在画布上显示点阵网格。画布右上角的全局操作菜单里的开关和这里保持同步。',
          'Show the dot grid on the canvas. The toggle in the top-right canvas menu stays in sync with this.',
        ),
        control: { type: 'toggle', key: 'gridBackground', defaultValue: true },
      },
      {
        name: t('问题反馈', 'Feedback'),
        desc: t(
          '遇到问题或有优化建议，可以提交反馈表单。',
          'Found a bug or have a suggestion? Open the feedback form.',
        ),
        action: (): void => {
          try {
            window.open(FEEDBACK_FORM_URL, '_blank', 'noopener,noreferrer');
          } catch {
            new Notice(t('无法打开链接', 'Unable to open link'));
          }
        },
      },
    ];
  }

  /** 设置项写入 plugin.settings 后触发副作用（切语言重绘、刷新视图） */
  async setControlValue(key: string, value: unknown): Promise<void> {
    const settings = this.plugin.settings as unknown as Record<string, unknown>;
    if (key === 'newFileFolder' && typeof value === 'string') {
      settings.newFileFolder = value.trim();
    } else {
      settings[key] = value;
    }
    await this.plugin.saveSettings();
    if (key === 'language') {
      setLanguage(resolveLanguage(this.plugin.settings.language, obsidianLocale()));
      this.update();
    }
    if (key === 'language' || key === 'gridBackground') {
      this.plugin.refreshViews();
    }
  }
}
