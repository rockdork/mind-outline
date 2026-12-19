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
import { Component, type SettingDefinitionItem } from 'obsidian';
import { resolveLanguage, setLanguage, t } from './i18n';
import { MIND_EXTENSION, VIEW_TYPE_MIND, MindFileView } from './view';
import { MIND_ICON_ID, MIND_ICON_SVG } from './icons';
import { createDoc, parseMind, serializeMind, type MindDoc } from './model';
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
import { buildExportSvg, downloadBlob, measureExpandedLayout } from './render';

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

/** 仓库与问题反馈（统一走 GitHub） */
const REPO_URL = 'https://github.com/rockdork/mind-outline';
const ISSUES_URL = `${REPO_URL}/issues`;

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

    // obsidian://mind-outline?file=x.mind&node=节点id：打开导图并定位到节点（「复制节点链接」的协议形式）
    this.registerObsidianProtocolHandler('mind-outline', (params) => {
      const file = params.file ?? params.file;
      if (!file) return;
      void this.openMindNode(file, params.node ?? null);
    });

    this.registerView(VIEW_TYPE_MIND, (leaf) => new MindFileView(leaf, this));
    this.registerExtensions([MIND_EXTENSION], VIEW_TYPE_MIND);

    // 被笔记嵌入（![[x.mind]]）：渲染只读缩略图，点击打开原文件
    // embedRegistry 未在官方类型里声明，按 Obsidian 实际接口调用
    const registry = (this.app as unknown as {
      embedRegistry: {
        registerExtension: (
          ext: string,
          handler: (
            ctx: {
              containerEl: HTMLElement;
              sourcePath: string;
              displayMode: boolean;
            },
            file: TFile,
            subpath: string,
          ) => Component,
        ) => void;
        unregisterExtension: (ext: string) => void;
      };
    }).embedRegistry;
    registry.registerExtension(MIND_EXTENSION, (ctx, file, _subpath) =>
      this.buildMindEmbed(file, ctx.containerEl, ctx.sourcePath, ctx.displayMode),
    );
    this.register(() => registry.unregisterExtension(MIND_EXTENSION));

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

  /** 打开某个导图文件并定位到节点（文件未加载完时由视图在加载后补定位） */
  async openMindNode(path: string, nodeId: string | null): Promise<void> {
    const normalized = path.replace(/\\/g, '/');
    const lower = normalized.toLowerCase();
    const file =
      this.app.vault.getAbstractFileByPath(normalized) ??
      this.app.vault.getFiles().find((f) => f.path.toLowerCase().endsWith(`/${lower}`) || f.path.toLowerCase() === lower);
    if (!(file instanceof TFile)) {
      new Notice(t(`找不到导图：${path}`, `Mind map not found: ${path}`));
      return;
    }
    const leaf = this.app.workspace.getLeaf(false);
    await leaf.openFile(file);
    const view = leaf.view;
    if (view instanceof MindFileView && nodeId) view.revealWhenReady(nodeId);
  }

  // -------------------------------------------------------------------------
  // 被笔记嵌入
  // -------------------------------------------------------------------------

  private buildMindEmbed(
    file: TFile,
    el: HTMLElement,
    sourcePath: string,
    displayMode: boolean,
  ): Component {
    const comp = new Component();
    // 嵌入框架要求组件带 loadFile()，实际渲染在下面同步完成
    (comp as unknown as { loadFile: () => void }).loadFile = () => {};
    const host = document.createElement('div');
    host.className = 'om-root om-embed';
    el.appendChild(host);
    void (async () => {
      let doc: MindDoc;
      try {
        doc = parseMind(await this.app.vault.read(file)).doc;
      } catch {
        const err = document.createElement('span');
        err.className = 'om-embed-error';
        err.textContent = t('导图解析失败', 'Failed to parse mind map');
        host.appendChild(err);
        return;
      }
      if (doc.theme) host.addClass(`om-theme-${doc.theme}`);
      const { layout, doc: expanded, fontFamily } = measureExpandedLayout(doc);
      const cs = getComputedStyle(host);
      const v = (name: string, fallback: string): string =>
        cs.getPropertyValue(name).trim() || fallback;
      const baseSize = parseFloat(cs.fontSize) || 16;
      const theme = {
        background: v('--om-export-bg', '#ffffff'),
        edge: v('--om-export-edge', '#9aa0a6'),
        nodeFill: v('--om-export-node-bg', '#f1f2f4'),
        nodeStroke: v('--om-export-node-border', '#dfe1e5'),
        text: v('--om-export-text', '#222222'),
        rootFill: v('--om-export-root-bg', '#5b6cf5'),
        rootText: v('--om-export-root-text', '#ffffff'),
        fontFamily,
        fontSize: baseSize * 0.9,
        rootFontSize: baseSize * 0.95,
        lineHeight: 1.6,
      };
      const pad = 12;
      const svg = buildExportSvg(layout, expanded, theme, pad);
      const wrap = document.createElement('div');
      wrap.className = 'om-embed-svg';
      wrap.innerHTML = svg;
      host.appendChild(wrap);
      const svgEl = wrap.querySelector('svg');
      if (svgEl) {
        svgEl.removeAttribute('width');
        svgEl.removeAttribute('height');
        svgEl.setAttribute('preserveAspectRatio', 'xMidYMin meet');
      }
      // 阅读态整块可点打开原文件；行内显示（displayMode=false）不拦截
      if (displayMode) host.addEventListener('click', () => this.app.workspace.openLinkText(file.path, sourcePath, false));
    })();
    return comp;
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
   * 结构：界面语言 → 默认文件夹 → 空文件模板 → 网格背景 → GitHub 仓库 → 问题反馈。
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
    const openExternal = (url: string): void => {
      try {
        window.open(url, '_blank', 'noopener,noreferrer');
      } catch {
        new Notice(t('无法打开链接', 'Unable to open link'));
      }
    };
    return [
      {
        name: t('界面语言', 'Interface language'),
        desc: t('默认跟随 Obsidian。', 'Follow Obsidian by default.'),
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
          '从库内已有文件夹中选择；旧文件不会自动迁移。',
          'Pick an existing vault folder; existing files are not moved.',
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
          '打开空 .mind 文件时直接显示「中心主题」根节点。',
          'Show the "Center topic" root node when opening an empty .mind file.',
        ),
        control: { type: 'toggle', key: 'applyTemplateToBlank', defaultValue: true },
      },
      {
        name: t('显示网格背景', 'Show grid background'),
        desc: t(
          '画布点阵网格，与右上菜单同步。',
          'Dot grid on the canvas; synced with the top-right menu.',
        ),
        control: { type: 'toggle', key: 'gridBackground', defaultValue: true },
      },
      {
        name: t('GitHub 仓库', 'GitHub repository'),
        desc: t('查看源码与更新。', 'View the source and releases.'),
        action: (): void => openExternal(REPO_URL),
      },
      {
        name: t('问题反馈', 'Feedback'),
        desc: t(
          '遇到问题或有建议，请在 GitHub 提交 Issue。',
          'Found a bug or have a suggestion? Open an issue on GitHub.',
        ),
        action: (): void => openExternal(ISSUES_URL),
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
