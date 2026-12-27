import { FileView, Menu, Notice, Scope, TFile, WorkspaceLeaf } from 'obsidian';
import type MindPlugin from './main';
import type {
  EdgeStyle,
  HighlightColor,
  DropPosition,
  LayoutKind,
  LayoutResult,
  MindDoc,
  MindNode,
  NodeSize,
  PaletteKind,
  TextStyleKey,
  ThemeKind,
} from './model';
import {
  HIGHLIGHT_COLORS,
  MAX_UNDO,
  ORG_LEVEL_GAP,
  addChild,
  addSibling,
  addSiblingBefore,
  ancestorIds,
  clearTextFormat,
  collapseAll,
  createDoc,
  expandAll,
  expandToDepth,
  expandToNode,
  findNode,
  findParent,
  flattenAll,
  flattenVisible,
  indentNode,
  layoutTree,
  moveAfterSibling,
  moveBeforeSibling,
  moveNode,
  moveSibling,
  resolveDropPosition,
  outdentNode,
  parseMind,
  pasteIndentedOutline,
  removeNode,
  removeNodes,
  searchNodes,
  serializeMind,
  setCollapsed,
  setDocLayout,
  setDocPalette,
  setDocTheme,
  snapNodeWidth,
  PALETTE_KINDS,
  THEME_DEFAULT_EDGE,
  THEME_KINDS,
  setDone,
  setHighlight,
  setNodeIcon,
  setNodeWidth,
  setNote,
  addSummary,
  checkSummaryRange,
  effectiveSummaries,
  parseNodeLink,
  pruneSummaries,
  removeSummary,
  setLink,
  setSummaryText,
  summaryRange,
  MAX_LINK_LENGTH,
  MIN_NODE_WIDTH,
  MAX_SUMMARY_LENGTH,
  generateId,
  toggleTextStyle,
  MindParseError,
  subtreeIds,
  toggleCollapse,
  updateText,
} from './model';
import {
  autoTextMaxWidth,
  buildEdgePaths,
  buildExportSvg,
  createNodeEl,
  downloadBlob,
  editorBoxWidth,
  measureExpandedLayout,
  measureTextWidth,
  NOTE_GAP,
  NOTE_SIZE,
  summaryBracketPath,
  summaryGeometries,
  SUMMARY_ARM,
  SUMMARY_LABEL_GAP,
  rasterizeSvgToPng,
} from './render';
import { createStructurePreviewSvg, createThemePreviewSvg } from './structurePreview';
import type { Rect } from './render';
import type { SummaryGeometry } from './render';
import { MIND_ICON_ID, icon } from './icons';
import { IconPickerModal } from './iconPicker';
import { NODE_ICON_GAP, NODE_ICON_SIZE, createNodeIconElement } from './nodeIconData';
import { joinVaultPath, sanitizeFileName } from './modals';
import { exportBranchMarkdown } from './interop';
import { decodeUndoCache, encodeUndoCache, undoCacheKey } from './undoStore';
import { activeLanguage, t } from './i18n';

export const VIEW_TYPE_MIND = 'obsidian-mind-view';
export const MIND_EXTENSION = 'mind';
const SAVE_DELAY = 300;
/** 大纲每层缩进步长（px）与祖先竖线 x（与圆点中心对齐） */
const OUTLINE_INDENT = 22;
const OUTLINE_GUIDE_X = 39;

const LAYOUT_OPTIONS: { kind: LayoutKind; getLabel: () => string }[] = [
  { kind: 'right', getLabel: () => t('向右逻辑图', 'Right logic chart') },
  { kind: 'left', getLabel: () => t('向左逻辑图', 'Left logic chart') },
  { kind: 'mindmap', getLabel: () => t('思维导图（左右分布）', 'Mind map (split)') },
  { kind: 'org', getLabel: () => t('组织结构图（向下）', 'Org chart (down)') },
];

const THEME_OPTIONS: { kind: ThemeKind; label: string; getLabel: () => string }[] = [
  { kind: 'simple', label: 'simple', getLabel: () => t('素简', 'Simple') },
  { kind: 'card', label: 'card', getLabel: () => t('卡片', 'Card') },
  { kind: 'underline', label: 'underline', getLabel: () => t('下划线', 'Underline') },
];

const EDGE_OPTIONS: { style: EdgeStyle; getLabel: () => string }[] = [
  { style: 'elbow', getLabel: () => t('折线', 'Elbow') },
  { style: 'curve', getLabel: () => t('曲线', 'Curve') },
];

type PaletteChoice = 'auto' | PaletteKind;
const PALETTE_OPTIONS: { kind: PaletteChoice; getLabel: () => string }[] = [
  { kind: 'auto', getLabel: () => t('跟随主题', 'Auto') },
  { kind: 'paper', getLabel: () => t('纸墨', 'Paper') },
  { kind: 'mist', getLabel: () => t('雾蓝', 'Mist') },
];

const HIGHLIGHT_LABELS: Record<HighlightColor, () => string> = {
  yellow: () => t('黄色', 'Yellow'),
  green: () => t('绿色', 'Green'),
  blue: () => t('蓝色', 'Blue'),
  purple: () => t('紫色', 'Purple'),
  pink: () => t('粉色', 'Pink'),
};

interface HelpRow {
  label: string;
  keys: string[];
}

function helpRows(): HelpRow[] {
  return [
    { label: t('选中节点', 'Select node'), keys: [t('单击', 'Click')] },
    { label: t('多选节点', 'Multi-select'), keys: ['Shift/⌘', t('单击', 'Click')] },
    { label: t('框选节点', 'Marquee select'), keys: [t('拖空白', 'Drag canvas')] },
    { label: t('编辑文字', 'Edit text'), keys: [t('双击', 'Double-click'), 'F2'] },
    { label: t('直接打字替换', 'Type to replace'), keys: [t('字符键', 'Any key')] },
    { label: t('粘贴为子节点', 'Paste as children'), keys: ['Ctrl/⌘', 'V'] },
    { label: t('撤销 / 重做', 'Undo / Redo'), keys: ['Ctrl/⌘', 'Z'] },
    { label: t('加子节点', 'Add child'), keys: ['Tab'] },
    { label: t('加兄弟节点', 'Add sibling'), keys: ['Enter'] },
    { label: t('提升一级', 'Outdent'), keys: ['Shift', 'Tab'] },
    { label: t('降级为子节点', 'Indent'), keys: ['Ctrl/⌘', ']'] },
    { label: t('折叠 / 展开', 'Collapse / Expand'), keys: [t('空格', 'Space')] },
    { label: t('划线', 'Strikethrough'), keys: ['F3'] },
    { label: t('删除节点', 'Delete node'), keys: ['Delete'] },
    { label: t('上下移动兄弟', 'Move sibling'), keys: ['Alt', '↑↓'] },
    { label: t('设置节点图标', 'Set node icon'), keys: ['Ctrl/⌘', 'E'] },
    { label: t('拖动改层级', 'Drag to restructure'), keys: [t('拖节点', 'Drag node')] },
    { label: t('平移画布', 'Pan canvas'), keys: [t('滚轮', 'Wheel')] },
    { label: t('缩放画布', 'Zoom canvas'), keys: ['Ctrl/⌘', t('滚轮', 'Wheel')] },
    { label: t('适配视图', 'Fit view'), keys: ['Ctrl/⌘', '0'] },
    { label: t('查找节点', 'Find nodes'), keys: ['Ctrl/⌘', 'F'] },
    { label: t('聚焦 / 退出聚焦分支', 'Focus / unfocus branch'), keys: ['F4'] },
  ];
}

type Mode = 'map' | 'outline';

type Interaction =
  | { kind: 'pan'; startX: number; startY: number; startTx: number; startTy: number }
  | { kind: 'node'; id: string; startX: number; startY: number; moved: boolean }
  | { kind: 'resize'; id: string; startX: number; startWidth: number; moved: boolean }
  | { kind: 'marquee'; startX: number; startY: number; base: Set<string> };

export class MindFileView extends FileView {
  plugin: MindPlugin;

  private doc: MindDoc = createDoc();
  private mode: Mode = 'map';
  private selectedId: string | null = null;
  private selectedIds: Set<string> = new Set();
  private editingId: string | null = null;
  private editCaret: number | null = null;
  private finishEdit: ((commit: boolean) => void) | null = null;

  private undoStack: MindDoc[] = [];
  private redoStack: MindDoc[] = [];
  private lastCommitToken = '';
  /** 刚新建并进入编辑的节点：其首次文字提交不再单独入撤销栈（与建节点合并一步） */
  private mergeUndoId: string | null = null;
  /** 撤销历史落盘：防抖句柄与串行写链（缓存写在插件目录下，不碰 .mind 本身） */
  private historyTimer: number | null = null;
  private historyChain: Promise<void> = Promise.resolve();

  private loadError: string | null = null;
  private loadedOnce = false;
  private dirty = false;
  private lastSavedText = '';
  private writing = false;
  private saveTimer: number | null = null;
  /** 串行写盘链：避免保存与根节点改名交错、避免并发写同一文件 */
  private saveChain: Promise<void> = Promise.resolve();
  /** 每次加载/卸载文件递增，用来中止旧文件遗留的异步改名 */
  private loadSeq = 0;

  private scale = 1;
  private tx = 0;
  private ty = 0;
  /** 用户是否手动调过缩放（没动过则每次打开仍自动适配窗口） */
  private zoomTouched = false;
  private zoomSaveTimer: number | null = null;
  private resizeTimer: number | null = null;
  private layout: LayoutResult | null = null;
  /** 折叠/展开后保持屏幕位置不动的锚点节点（被操作的那个节点） */
  private pendingAnchorId: string | null = null;
  private readonly sizes = new Map<string, NodeSize>();
  private interaction: Interaction | null = null;
  /** 自行判定节点双击：不依赖浏览器 dblclick（可能被重定向/吞掉） */
  private lastDownId: string | null = null;
  private lastDownTime = 0;
  private lastDownX = 0;
  private lastDownY = 0;
  private dropTargetId: string | null = null;
  private dropTargetMode: DropPosition | null = null;
  /** 根节点改名后同步重命名 .mind 文件（防抖 + 串行，避免连续输入时反复改名） */
  private renameTimer: number | null = null;
  private renameChain: Promise<void> = Promise.resolve();
  private marqueeEl: HTMLElement | null = null;
  private keydownBound = false;
  /** transform 的 rAF 合帧句柄：wheel/拖拽高频事件合并到每帧一次 */
  private frameHandle: number | null = null;

  private toolbarEl!: HTMLElement;
  private mainEl!: HTMLElement;
  private zoomDockEl!: HTMLElement;
  private zoomLabelEl!: HTMLButtonElement;
  private structureBtnEl!: HTMLButtonElement;
  private structurePanelEl!: HTMLElement;
  private structureOptionBtns = {} as Record<LayoutKind, HTMLButtonElement>;
  private edgeOptionBtns = {} as Record<EdgeStyle, HTMLButtonElement>;
  private themeOptionBtns = new Map<ThemeKind, HTMLButtonElement>();
  private paletteOptionBtns = new Map<PaletteChoice, HTMLButtonElement>();
  private bodyEl!: HTMLElement;
  private mapAreaEl!: HTMLElement;
  private worldEl!: HTMLElement;
  private edgeSvgEl!: SVGSVGElement;
  private nodesLayerEl!: HTMLElement;
  private outlineEl!: HTMLElement;
  private hintEl!: HTMLElement;
  /** 选中节点的底部悬浮操作条 */
  private nodeDockEl!: HTMLElement;
  private stylePanelEl!: HTMLElement;
  private dockStyleToggleBtn!: HTMLButtonElement;
  private dockStyleBtns!: Record<TextStyleKey, HTMLButtonElement>;
  private dockHighlightBtns!: Record<HighlightColor, HTMLButtonElement>;
  private dockStrikeBtn!: HTMLButtonElement;
  private dockClearBtn!: HTMLButtonElement;
  private dockEditBtn!: HTMLButtonElement;
  private dockIconBtn!: HTMLButtonElement;
  private dockAddChildBtn!: HTMLButtonElement;
  private dockAddSiblingBtn!: HTMLButtonElement;
  private dockNoteBtn!: HTMLButtonElement;
  private dockMoreBtn!: HTMLButtonElement;

  private modeMapBtn!: HTMLButtonElement;
  private modeOutlineBtn!: HTMLButtonElement;
  /** 拖动调宽吸附对齐时显示的竖向参考线 */
  private widthGuideEl: HTMLElement | null = null;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private topbarEl!: HTMLElement;
  private moreMenuEl!: HTMLElement;
  private moreGridBtn!: HTMLButtonElement;
  private moreBtn!: HTMLButtonElement;
  private renderedLang = '';

  /** 查找条：命中节点高亮、其余变暗；Enter / Shift+Enter 逐个跳转 */
  private findEl: HTMLElement | null = null;
  private findInputEl: HTMLInputElement | null = null;
  private findCountEl: HTMLElement | null = null;
  private findPrevBtn: HTMLButtonElement | null = null;
  private findNextBtn: HTMLButtonElement | null = null;
  private findHits: string[] = [];
  private findIndex = -1;
  /** 画布激活时接管 ⌘/Ctrl+F（压过 Obsidian 的「搜索当前文件」） */
  private findScope: Scope | null = null;
  /** 聚焦分支：只亮这个节点的子树，祖先半透明、其余淡化 */
  private focusId: string | null = null;
  /** 文字样式是否应用到选中节点的整个分支（含所有下级） */
  private branchScope = false;
  private branchScopeBtn!: HTMLButtonElement;
  /** 节点备注编辑浮层（同一时间只开一个） */
  private notePopEl: HTMLElement | null = null;
  private summarySvgEl!: SVGSVGElement;
  private summaryLayerEl!: HTMLElement;
  /** 链接 / 概要共用的单行编辑浮层 */
  private linePopEl: HTMLElement | null = null;
  private linePopOutside: ((ev: MouseEvent) => void) | null = null;
  /** 通过 `obsidian://mind-outline?file=x.mind&node=id` 打开时等待文件加载后要定位的节点 */
  pendingRevealId: string | null = null;
  private notePopId: string | null = null;
  private noteOutsideHandler: ((e: MouseEvent) => void) | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: MindPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = true;

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        this.syncFindScope(leaf ? leaf.view === this : undefined);
        if (!leaf || leaf.view !== this) return;
        if (this.mode !== 'map' || this.editingId) return;
        const ae = document.activeElement;
        if (!ae || ae === document.body || !this.contentEl.contains(ae)) {
          this.mapAreaEl?.focus();
        }
      }),
    );
  }

  private popFindScope(): void {
    if (!this.findScope) return;
    this.app.keymap.popScope(this.findScope);
    this.findScope = null;
  }

  /** 画布是当前标签页时接管 ⌘/Ctrl+F；离开标签页即让出 */
  private syncFindScope(active?: boolean): void {
    const isActive = active ?? this.isActiveView();
    if (isActive && !this.findScope && this.findEl) {
      const scope = new Scope(this.app.scope);
      scope.register(['Mod'], 'f', (evt) => {
        evt.preventDefault();
        this.openFind();
        return false;
      });
      this.app.keymap.pushScope(scope);
      this.findScope = scope;
    } else if (!isActive && this.findScope) {
      this.popFindScope();
    }
  }

  /** 当前视图是否就是工作区里激活的叶子（不直接读已弃用的 workspace.activeLeaf） */
  private isActiveView(): boolean {
    const active = this.app.workspace.getMostRecentLeaf();
    return !!active && active === this.leaf;
  }

  private bindViewKeydownOnce(): void {
    if (this.keydownBound) return;
    this.keydownBound = true;
    this.contentEl.addEventListener('keydown', (e) => this.onViewKeydown(e), true);
    this.contentEl.addEventListener('paste', (e) => this.onViewPaste(e), true);
    this.contentEl.addEventListener(
      'pointerdown',
      (e) => {
        const t = e.target as HTMLElement;
        if (this.isStylePanelOpen()) {
          if (!t.closest('.om-style-panel') && !t.closest('.om-dock-style-btn')) {
            this.closeStylePanel();
          }
        }
        if (this.isStructurePanelOpen()) {
          if (t.closest('.om-structure-panel') || t.closest('.om-structure-btn')) return;
          this.closeStructurePanel();
        }
      },
      true,
    );
  }

  /**
   * 选中节点但没在编辑（焦点不在输入框/可编辑文本）时，粘贴剪贴板文本：
   * 按缩进 / 制表符 / Markdown 列表层级挂成子树，无缩进时每行作为一个新子节点（空行忽略）。
   */
  private onViewPaste(e: ClipboardEvent): void {
    if (this.editingId || !this.loadedOnce || this.loadError) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, textarea, [contenteditable="true"], .om-node-input, .om-ol-text')) {
      return; // 正在编辑：走原生粘贴
    }
    const raw = e.clipboardData?.getData('text/plain') ?? '';
    if (!raw.trim()) return;

    const parentId =
      this.selectedId && findNode(this.doc.root, this.selectedId)
        ? this.selectedId
        : this.doc.root.id;
    const res = pasteIndentedOutline(this.doc, parentId, raw);
    if (res.ids.length === 0) return;

    e.preventDefault();
    this.commit(res.doc);
    this.setSelected(res.lastId);
    if (this.mode === 'map') this.mapAreaEl.focus();
    else this.focusOutlineNode(res.lastId);
  }

  getViewType(): string {
    return VIEW_TYPE_MIND;
  }

  getDisplayText(): string {
    return this.file?.basename ?? t('思维导图', 'Mind map');
  }

  getIcon(): string {
    return MIND_ICON_ID;
  }

  canAcceptExtension(extension: string): boolean {
    return extension.toLowerCase() === MIND_EXTENSION;
  }

  async onClose(): Promise<void> {
    if (this.finishEdit) this.finishEdit(true);
    this.popFindScope();
    await this.settlePendingRename();
    await this.flushSave();
    await this.persistUndoHistoryNow();
    this.clearHistoryTimer();
    this.persistZoomNow();
    this.persistModeNow();
    this.clearZoomSaveTimer();
    this.clearResizeTimer();
    this.loadSeq += 1;
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.frameHandle !== null) {
      window.cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
  }

  async onUnloadFile(_file: TFile): Promise<void> {
    if (this.finishEdit) this.finishEdit(true);
    await this.settlePendingRename();
    await this.flushSave();
    await this.persistUndoHistoryNow();
    this.clearHistoryTimer();
    this.persistZoomNow();
    this.persistModeNow();
    this.clearZoomSaveTimer();
    this.clearResizeTimer();
    this.loadSeq += 1;
    this.clearRenameTimer();
    this.closeNoteEditor();
    this.closeLineEditor();
    this.popFindScope();
    this.findHits = [];
    this.findIndex = -1;
    this.focusId = null;
    if (this.saveTimer) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.interaction = null;
    this.dropTargetId = null;
    this.dropTargetMode = null;
    this.lastDownId = null;
    this.editingId = null;
    this.loadedOnce = false;
    this.sizes.clear();
    this.layout = null;
    this.pendingAnchorId = null;
  }

  /**
   * 插件更新/启用时，Obsidian 会先执行 onload 注册视图并重新打开导图标签，
   * 再异步注入 styles.css。样式到位前 .om-node 会退回普通块元素撑满容器，
   * 此时量出的节点宽度会把布局撑散；等样式生效后再首次渲染（最多等 1 秒）。
   */
  private async waitForPluginStyles(): Promise<void> {
    const ready = (): boolean => {
      const probe = createDiv({ cls: 'om-root' });
      probe.setCssStyles({
        position: 'absolute',
        left: '-9999px',
        top: '-9999px',
        visibility: 'hidden',
        pointerEvents: 'none',
      });
      document.body.appendChild(probe);
      const ok = getComputedStyle(probe).getPropertyValue('--om-root-bg').trim() !== '';
      probe.remove();
      return ok;
    };
    if (ready()) return;
    const seq = this.loadSeq;
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline && seq === this.loadSeq) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      if (ready()) return;
    }
  }

  async onLoadFile(_file: TFile): Promise<void> {
    this.loadSeq += 1;
    this.clearRenameTimer();
    if (this.frameHandle !== null) {
      window.cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.interaction = null;
    this.dropTargetId = null;
    this.dropTargetMode = null;
    this.marqueeEl = null;
    this.lastDownId = null;
    this.lastDownTime = 0;
    this.mergeUndoId = null;
    this.clearHistoryTimer();
    this.selectedId = null;
    this.selectedIds = new Set();
    this.editingId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.lastCommitToken = '';
    this.loadError = null;
    this.loadedOnce = false;
    this.dirty = false;
    this.writing = false;
    // 恢复上次离开时的视图模式（每个文件单独记忆；缺省为导图）
    this.mode = this.readSavedMode() ?? 'map';
    this.mapAreaEl?.classList.remove('om-editing');
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.zoomTouched = false;
    this.clearZoomSaveTimer();
    this.clearResizeTimer();
    this.doc = createDoc();
    this.sizes.clear();
    this.layout = null;
    this.pendingAnchorId = null;
    this.focusId = null;
    this.branchScope = false;

    this.buildShell();
    this.syncFindScope();

    let text = '';
    try {
      if (!this.file) throw new Error(t('没有关联文件', 'No file attached'));
      text = await this.app.vault.read(this.file);
    } catch (e) {
      this.loadError = t(
        `读取文件失败：${e instanceof Error ? e.message : String(e)}`,
        `Failed to read file: ${e instanceof Error ? e.message : String(e)}`,
      );
      this.renderCurrent();
      return;
    }
    this.lastSavedText = text;

    let parsed;
    try {
      parsed = parseMind(text);
    } catch (e) {
      this.loadError =
        e instanceof MindParseError
          ? t(
              `文件解析失败：${e.message}（文件内容未被改动）`,
              `Failed to parse file: ${e.message} (file left untouched)`,
            )
          : t(
              `文件解析失败：${e instanceof Error ? e.message : String(e)}`,
              `Failed to parse file: ${e instanceof Error ? e.message : String(e)}`,
            );
      this.renderCurrent();
      return;
    }

    if (parsed.blank) {
      // 空文件：默认显示「中心主题」；关闭该设置时显示空根节点（首次编辑才落盘）
      if (!this.plugin.settings.applyTemplateToBlank) parsed.doc.root.text = '';
      this.doc = parsed.doc;
      this.selectedId = this.doc.root.id;
      this.selectedIds = new Set([this.selectedId]);
    } else {
      this.doc = parsed.doc;
      this.selectedId = this.doc.root.id;
      this.selectedIds = new Set([this.selectedId]);
    }
    const seq = this.loadSeq;
    await this.waitForPluginStyles();
    if (seq !== this.loadSeq) return;
    this.loadedOnce = true;
    this.renderCurrent();
    void this.restoreUndoHistory();
    const savedZoom = this.readSavedZoom();
    const restoredMode = this.mode;
    window.setTimeout(() => {
      if (restoredMode === 'map') {
        if (savedZoom !== null) this.applyCenteredZoom(savedZoom);
        else this.fitView(false);
      }
      if (this.pendingRevealId) {
        const id = this.pendingRevealId;
        this.pendingRevealId = null;
        this.revealNode(id);
      } else if (this.isActiveView() && !this.editingId) {
        if (restoredMode === 'outline' && this.selectedId) this.focusOutlineNode(this.selectedId);
        else this.mapAreaEl?.focus();
      }
    }, 0);
  }

  // -------------------------------------------------------------------------
  // 外壳与工具栏
  // -------------------------------------------------------------------------

  private buildShell(): void {
    this.contentEl.empty();
    this.contentEl.addClass('om-root');
    this.bindViewKeydownOnce();

    // 主体占满；左侧工具栏作为悬浮胶囊浮在画布左上角（不占版面、不是竖向功能区）
    this.mainEl = this.contentEl.createDiv({ cls: 'om-main' });
    this.toolbarEl = this.mainEl.createDiv({ cls: 'om-toolbar om-rail' });

    const mk = (
      name: Parameters<typeof icon>[0],
      label: string,
      onClick: () => void,
      host: HTMLElement = this.toolbarEl,
    ): HTMLButtonElement => {
      const b = host.createEl('button', {
        cls: 'om-tbtn',
        attr: { type: 'button', 'aria-label': label, title: label },
      });
      b.appendChild(icon(name));
      b.addEventListener('click', onClick);
      return b;
    };

    // 左上胶囊：视图切换（导图 / 大纲两个图标按钮常显，当前视图高亮）+ 结构/分支线
    const viewSwitch = this.toolbarEl.createDiv({
      cls: 'om-view-switch',
      attr: { role: 'group', 'aria-label': t('视图切换', 'View switch') },
    });
    const mkModeBtn = (mode: Mode, iconName: Parameters<typeof icon>[0], label: string): HTMLButtonElement => {
      const b = mk(iconName, label, () => this.setMode(mode), viewSwitch);
      b.classList.add('om-mode-btn');
      b.setAttribute('aria-pressed', 'false');
      return b;
    };
    this.modeMapBtn = mkModeBtn('map', 'map', t('导图', 'Map'));
    this.modeOutlineBtn = mkModeBtn('outline', 'list', t('大纲', 'Outline'));
    this.toolbarEl.createDiv({ cls: 'om-sep' });
    const structureWrap = this.toolbarEl.createDiv({ cls: 'om-structure-wrap' });
    this.structureBtnEl = mk(
      'layout',
      t('结构与分支线', 'Structure & branch line'),
      () => this.toggleStructurePanel(),
      structureWrap,
    );
    this.structureBtnEl.classList.add('om-structure-btn');
    this.structureBtnEl.setAttribute('aria-expanded', 'false');

    // 右上胶囊：撤销 / 重做 / 导出 / 更多（网格背景、导入、设置中心）
    // 聚焦分支保留 F4、右键菜单与命令面板入口，不再占胶囊位置
    this.topbarEl = this.mainEl.createDiv({ cls: 'om-topbar' });
    this.undoBtn = mk('undo', t('撤销 (Cmd/Ctrl+Z)', 'Undo (Cmd/Ctrl+Z)'), () => this.undo(), this.topbarEl);
    this.redoBtn = mk('redo', t('重做 (Cmd/Ctrl+Shift+Z)', 'Redo (Cmd/Ctrl+Shift+Z)'), () => this.redo(), this.topbarEl);
    this.topbarEl.createDiv({ cls: 'om-sep' });

    // 查找条：浮在画布顶部居中；命中节点高亮，其余变暗
    this.findEl = this.mainEl.createDiv({ cls: 'om-find', attr: { role: 'search' } });
    this.findEl.hide();
    this.findEl.appendChild(icon('search', 'om-find-ic'));
    this.findInputEl = this.findEl.createEl('input', {
      cls: 'om-find-input',
      attr: {
        type: 'text',
        placeholder: t('查找节点', 'Find nodes'),
        'aria-label': t('查找节点', 'Find nodes'),
        spellcheck: 'false',
      },
    });
    this.findInputEl.addEventListener('input', () => this.runFind());
    this.findInputEl.addEventListener('keydown', (e) => this.onFindKeydown(e));
    this.findCountEl = this.findEl.createSpan({ cls: 'om-find-count' });
    const mkFindNav = (name: Parameters<typeof icon>[0], label: string, onClick: () => void): HTMLButtonElement => {
      const b = this.findEl!.createEl('button', {
        cls: 'om-tbtn om-find-btn',
        attr: { type: 'button', 'aria-label': label, title: label },
      });
      b.appendChild(icon(name));
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        onClick();
      });
      return b;
    };
    this.findPrevBtn = mkFindNav('chevronUp', t('上一个 (Shift+Enter)', 'Previous (Shift+Enter)'), () =>
      this.goToFindHit(this.findIndex - 1, true),
    );
    this.findNextBtn = mkFindNav('chevronDown', t('下一个 (Enter)', 'Next (Enter)'), () =>
      this.goToFindHit(this.findIndex + 1, true),
    );
    this.findEl.createEl('button', {
      cls: 'om-tbtn om-find-btn',
      attr: { type: 'button', 'aria-label': t('关闭 (Esc)', 'Close (Esc)'), title: t('关闭 (Esc)', 'Close (Esc)') },
    }).addEventListener('click', (ev) => {
      ev.preventDefault();
      this.closeFind();
    });
    this.findEl.querySelector('.om-find-btn:last-child')!.appendChild(icon('x'));

    const mkMenu = (
      name: Parameters<typeof icon>[0],
      label: string,
      items: { title: string; onClick: () => void; icon?: string; separatorBefore?: boolean }[],
      host: HTMLElement = this.topbarEl,
    ): HTMLButtonElement => {
      const b = host.createEl('button', {
        cls: 'om-tbtn',
        attr: { type: 'button', 'aria-label': label, title: label },
      });
      b.appendChild(icon(name));
      b.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        const menu = new Menu();
        for (const it of items) {
          if (it.separatorBefore) menu.addSeparator();
          menu.addItem((item) => {
            item.setTitle(it.title).onClick(() => {
              it.onClick();
            });
            if (it.icon) item.setIcon(it.icon);
            return item;
          });
        }
        menu.showAtMouseEvent(evt);
      });
      return b;
    };

    // 导出：图片 + 通用格式（独立按钮，不进三点菜单）
    mkMenu('download', t('导出', 'Export'), [
      {
        title: t('导出为 PNG 图片', 'Export as PNG'),
        icon: 'image',
        onClick: () => void this.exportImage('png'),
      },
      {
        title: t('导出为 SVG 图片', 'Export as SVG'),
        icon: 'download',
        onClick: () => void this.exportImage('svg'),
      },
      {
        title: t('导出为 Markdown 大纲（.md）', 'Export as Markdown outline (.md)'),
        icon: 'file-text',
        separatorBefore: true,
        onClick: () => void this.plugin.exportExternal('markdown'),
      },
      {
        title: t('导出为 OPML（幕布 / MindNode 等）', 'Export as OPML (Mubu / MindNode etc.)'),
        icon: 'file-text',
        onClick: () => void this.plugin.exportExternal('opml'),
      },
      {
        title: t('导出为 FreeMind（.mm）', 'Export as FreeMind (.mm)'),
        icon: 'file-text',
        onClick: () => void this.plugin.exportExternal('freemind'),
      },
      {
        title: t('导出为 Mermaid mindmap（.mmd）', 'Export as Mermaid mindmap (.mmd)'),
        icon: 'file-text',
        onClick: () => void this.plugin.exportExternal('mermaid'),
      },
    ]);

    // 整理层级：放到左侧竖向胶囊（在结构按钮下方），一个图标 + 下拉菜单
    this.toolbarEl.createDiv({ cls: 'om-sep' });
    mkMenu(
      'chevronsUpDown',
      t('整理层级', 'Organize levels'),
      [
        { title: t('全部折叠', 'Collapse all'), icon: 'chevronDown', onClick: () => this.publicCollapseAll() },
        { title: t('展开到第 1 层', 'Expand to level 1'), onClick: () => this.publicExpandToDepth(1) },
        { title: t('展开到第 2 层', 'Expand to level 2'), onClick: () => this.publicExpandToDepth(2) },
        { title: t('展开到第 3 层', 'Expand to level 3'), onClick: () => this.publicExpandToDepth(3) },
        { title: t('全部展开', 'Expand all'), icon: 'chevronUp', separatorBefore: true, onClick: () => this.publicExpandAll() },
      ],
      this.toolbarEl,
    );

    // 更多：网格背景 / 导入 / 设置中心
    const moreWrap = this.topbarEl.createDiv({ cls: 'om-more-group' });
    this.moreBtn = moreWrap.createEl('button', {
      cls: 'om-tbtn om-more-btn',
      attr: {
        type: 'button',
        'aria-label': t('更多', 'More'),
        title: t('更多', 'More'),
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
      },
    });
    this.moreBtn.appendChild(icon('moreHorizontal'));
    this.moreMenuEl = moreWrap.createDiv({
      cls: 'om-more-menu',
      attr: { role: 'menu' },
    });
    this.moreMenuEl.hide();
    const mkMoreItem = (
      iconName: Parameters<typeof icon>[0] | null,
      label: string,
    ): HTMLButtonElement => {
      const b = this.moreMenuEl.createEl('button', {
        cls: 'om-more-item',
        attr: { type: 'button', role: 'menuitem' },
      });
      if (iconName) b.appendChild(icon(iconName));
      b.createSpan({ cls: 'om-more-label', text: label });
      return b;
    };
    this.moreGridBtn = mkMoreItem('grid', t('显示网格背景', 'Show grid background'));
    this.moreGridBtn.classList.add('om-more-toggle');
    this.moreGridBtn.setAttribute('role', 'menuitemcheckbox');
    const checkEl = this.moreGridBtn.createSpan({ cls: 'om-more-check' });
    checkEl.appendChild(icon('check'));
    this.moreGridBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.toggleGridBackground();
    });
    this.moreMenuEl.createDiv({ cls: 'om-more-sep' });
    const mkMoreAction = (iconName: Parameters<typeof icon>[0] | null, label: string, run: () => void): void => {
      const b = mkMoreItem(iconName, label);
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.closeMoreMenu();
        run();
      });
    };

    // 导入：读取库内文件，在源文件同目录生成新的 .mind（不改当前图）；菜单里只剩导入，不再单独加分组标题
    mkMoreAction('fileText', t('从 Markdown 大纲导入（.md）', 'Import Markdown outline (.md)'), () =>
      this.plugin.pickImportFile('markdown'),
    );
    mkMoreAction('fileText', t('从 OPML 导入（幕布 / MindNode 等）', 'Import OPML (Mubu / MindNode etc.)'), () =>
      this.plugin.pickImportFile('opml'),
    );
    mkMoreAction('fileText', t('从 FreeMind 导入（.mm）', 'Import FreeMind (.mm)'), () =>
      this.plugin.pickImportFile('freemind'),
    );

    // 设置中心：打开 Obsidian 设置面板并定位到本插件页
    this.moreMenuEl.createDiv({ cls: 'om-more-sep' });
    mkMoreAction('settings', t('设置中心', 'Settings'), () => this.openPluginSettings());
    this.moreBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (this.moreMenuEl.isShown()) this.closeMoreMenu();
      else this.openMoreMenu();
    });

    this.bodyEl = this.mainEl.createDiv({ cls: 'om-body' });

    this.mapAreaEl = this.bodyEl.createDiv({ cls: 'om-map' });
    this.mapAreaEl.tabIndex = 0;
    this.worldEl = this.mapAreaEl.createDiv({ cls: 'om-world' });

    this.edgeSvgEl = createSvg('svg', { cls: 'om-edges', parent: this.worldEl });
    this.summarySvgEl = createSvg('svg', { cls: 'om-summary-svg', parent: this.worldEl });
    this.summaryLayerEl = this.worldEl.createDiv({ cls: 'om-summaries' });
    this.nodesLayerEl = this.worldEl.createDiv({ cls: 'om-nodes' });
    this.summaryLayerEl.addEventListener('contextmenu', (e) => {
      const label = (e.target as HTMLElement).closest<HTMLElement>('.om-summary');
      if (!label?.dataset.id) return;
      e.preventDefault();
      e.stopPropagation();
      this.showSummaryMenu(e, label.dataset.parent ?? '', label.dataset.id);
    });

    this.outlineEl = this.bodyEl.createDiv({ cls: 'om-outline' });
    this.outlineEl.hide();

    // 画布右下角悬浮缩放条
    this.zoomDockEl = this.bodyEl.createDiv({ cls: 'om-zoom-dock' });
    mk('zoomOut', t('缩小 (Cmd/Ctrl+-)', 'Zoom out (Cmd/Ctrl+-)'), () => this.zoomBy(1 / 1.2), this.zoomDockEl);
    this.zoomLabelEl = this.zoomDockEl.createEl('button', {
      cls: 'om-tbtn om-zoom-label',
      attr: { type: 'button', title: t('重置为 100%', 'Reset to 100%'), 'aria-label': t('缩放比例，点击重置为 100%', 'Zoom level, click to reset to 100%') },
    });
    this.zoomLabelEl.setText('100%');
    this.zoomLabelEl.addEventListener('click', () => this.resetZoom());
    mk('zoomIn', t('放大 (Cmd/Ctrl+=)', 'Zoom in (Cmd/Ctrl+=)'), () => this.zoomBy(1.2), this.zoomDockEl);
    mk('fit', t('适配视图', 'Fit view'), () => this.fitView(), this.zoomDockEl);
    this.zoomDockEl.createDiv({ cls: 'om-dock-sep' });

    // 右下角缩放条里的快捷键入口：悬停向上展开两列键帽面板
    const helpWrap = this.zoomDockEl.createDiv({ cls: 'om-help' });
    const helpBtn = helpWrap.createEl('button', {
      cls: 'om-tbtn om-help-btn',
      attr: { type: 'button', 'aria-label': t('快捷键一览', 'Shortcuts'), 'aria-describedby': 'om-help-panel' },
    });
    helpBtn.appendChild(icon('keyboard'));
    const helpPanel = helpWrap.createDiv({
      cls: 'om-help-panel',
      attr: { id: 'om-help-panel', role: 'tooltip' },
    });
    const helpCard = helpPanel.createDiv({ cls: 'om-help-card' });
    const helpHead = helpCard.createDiv({ cls: 'om-help-head' });
    helpHead.createSpan({ cls: 'om-help-title', text: t('快捷键', 'Shortcuts') });
    helpHead.createSpan({ cls: 'om-help-sub', text: t('导图画布', 'Map canvas') });
    const helpGrid = helpCard.createDiv({ cls: 'om-help-grid' });
    for (const row of helpRows()) {
      const r = helpGrid.createDiv({ cls: 'om-help-row' });
      r.createSpan({ cls: 'om-help-label', text: row.label });
      const keys = r.createSpan({ cls: 'om-keys' });
      for (const k of row.keys) keys.createEl('kbd', { text: k });
    }

    // 结构 / 分支线选择浮层（由左栏结构图标展开，浮在图标右侧）
    this.structurePanelEl = structureWrap.createDiv({
      cls: 'om-structure-panel',
      attr: { role: 'dialog', 'aria-label': t('结构与分支线', 'Structure & branch line') },
    });
    this.structurePanelEl.hide();
    const mkSection = (title: string): HTMLElement => {
      const sec = this.structurePanelEl.createDiv({ cls: 'om-structure-section' });
      sec.createDiv({ cls: 'om-structure-title', text: title });
      return sec;
    };
    const layoutSec = mkSection(t('结构', 'Structure'));
    const layoutGrid = layoutSec.createDiv({ cls: 'om-structure-options' });
    for (const opt of LAYOUT_OPTIONS) {
      const b = layoutGrid.createEl('button', {
        cls: 'om-structure-option',
        attr: {
          type: 'button',
          title: opt.getLabel(),
          'aria-label': opt.getLabel(),
          'aria-pressed': 'false',
        },
      });
      b.appendChild(createStructurePreviewSvg(opt.kind));
      b.createSpan({ cls: 'om-structure-label', text: opt.getLabel() });
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.applyLayout(opt.kind);
      });
      this.structureOptionBtns[opt.kind] = b;
    }
    const edgeSec = mkSection(t('分支线', 'Branch line'));
    const edgeGrid = edgeSec.createDiv({ cls: 'om-structure-options om-edge-options' });
    for (const opt of EDGE_OPTIONS) {
      const b = edgeGrid.createEl('button', {
        cls: 'om-edge-option',
        attr: {
          type: 'button',
          title: opt.getLabel(),
          'aria-label': opt.getLabel(),
          'aria-pressed': 'false',
        },
      });
      b.appendChild(createStructurePreviewSvg(opt.style));
      b.createSpan({ cls: 'om-structure-label', text: opt.getLabel() });
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.applyEdgeStyle(opt.style);
      });
      this.edgeOptionBtns[opt.style] = b;
    }
    const themeSec = mkSection(t('主题', 'Theme'));
    const themeGrid = themeSec.createDiv({ cls: 'om-structure-options om-theme-options' });
    for (const opt of THEME_OPTIONS) {
      const b = themeGrid.createEl('button', {
        cls: 'om-theme-option',
        attr: {
          type: 'button',
          title: opt.getLabel(),
          'aria-label': opt.getLabel(),
          'aria-pressed': 'false',
          'data-theme': opt.label,
        },
      });
      b.appendChild(createThemePreviewSvg(opt.kind));
      b.createSpan({ cls: 'om-structure-label', text: opt.getLabel() });
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.applyTheme(opt.kind);
      });
      this.themeOptionBtns.set(opt.kind, b);
    }
    const paletteSec = mkSection(t('配色', 'Palette'));
    const paletteGrid = paletteSec.createDiv({ cls: 'om-palette-options' });
    for (const opt of PALETTE_OPTIONS) {
      const b = paletteGrid.createEl('button', {
        cls: 'om-palette-option',
        attr: {
          type: 'button',
          title: opt.getLabel(),
          'aria-label': opt.getLabel(),
          'aria-pressed': 'false',
          'data-palette': opt.kind,
        },
      });
      b.createSpan({ cls: 'om-palette-swatch' });
      b.createSpan({ cls: 'om-structure-label', text: opt.getLabel() });
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.applyPalette(opt.kind);
      });
      this.paletteOptionBtns.set(opt.kind, b);
    }

    // 节点操作浮窗：紧凑胶囊（A 样式 / 完成 / 加子节点 / 加同级 / 图标 / 更多）
    this.nodeDockEl = this.bodyEl.createDiv({ cls: 'om-node-dock' });
    this.nodeDockEl.hide();
    const mkDock = (
      name: Parameters<typeof icon>[0],
      label: string,
      onClick: (ev: MouseEvent) => void,
    ): HTMLButtonElement => {
      const b = this.nodeDockEl.createEl('button', {
        cls: 'om-dock-btn',
        attr: { type: 'button', 'aria-label': label, title: label, 'aria-pressed': 'false' },
      });
      b.appendChild(icon(name));
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onClick(ev);
      });
      return b;
    };
    this.dockStyleToggleBtn = this.nodeDockEl.createEl('button', {
      cls: 'om-dock-btn om-dock-style-btn',
      text: 'A',
      attr: {
        type: 'button',
        title: t('文字样式', 'Text style'),
        'aria-label': t('文字样式', 'Text style'),
        'aria-expanded': 'false',
        'aria-pressed': 'false',
      },
    });
    this.dockStyleToggleBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.toggleStylePanel();
    });
    this.dockStrikeBtn = mkDock('checkCircle', t('划线 / 取消划线', 'Strikethrough / clear'), () => this.dockToggleStrike());
    this.dockEditBtn = mkDock('pencil', t('编辑文字', 'Edit text'), () => this.dockEdit());
    this.dockAddChildBtn = mkDock('plus', t('添加子节点', 'Add child'), () => {
      if (this.selectedId) this.addChildAction();
    });
    this.dockAddSiblingBtn = mkDock('listPlus', t('添加同级节点', 'Add sibling'), () => {
      if (this.selectedId) this.addSiblingAction();
    });
    this.dockIconBtn = mkDock('tag', t('设置图标', 'Set icon'), () => this.openIconPicker());
    this.dockNoteBtn = mkDock('note', t('备注', 'Note'), () => {
      if (this.selectedId) this.openNoteEditor(this.selectedId);
    });
    this.dockMoreBtn = mkDock('moreHorizontal', t('更多操作', 'More actions'), (ev) => this.openDockMoreMenu(ev));

    // 文字样式二级浮层：B / I / U / 清除格式 + 5 色高亮
    this.stylePanelEl = this.bodyEl.createDiv({
      cls: 'om-style-panel',
      attr: { role: 'dialog', 'aria-label': t('文字样式', 'Text style') },
    });
    this.stylePanelEl.hide();
    const styleRow = this.stylePanelEl.createDiv({ cls: 'om-style-row' });
    const mkStyleBtn = (
      name: Parameters<typeof icon>[0],
      label: string,
      onClick: () => void,
    ): HTMLButtonElement => {
      const b = styleRow.createEl('button', {
        cls: 'om-dock-btn om-style-btn',
        attr: { type: 'button', 'aria-label': label, title: label, 'aria-pressed': 'false' },
      });
      b.appendChild(icon(name));
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        onClick();
      });
      return b;
    };
    this.dockStyleBtns = {
      bold: mkStyleBtn('bold', t('加粗', 'Bold'), () => this.dockToggleStyle('bold')),
      italic: mkStyleBtn('italic', t('斜体', 'Italic'), () => this.dockToggleStyle('italic')),
      underline: mkStyleBtn('underline', t('下划线', 'Underline'), () => this.dockToggleStyle('underline')),
    };
    styleRow.createDiv({ cls: 'om-dock-sep' });
    this.dockClearBtn = mkStyleBtn('eraser', t('清除文字格式', 'Clear formatting'), () => this.dockClearFormat());
    styleRow.createDiv({ cls: 'om-dock-sep' });
    // 样式作用范围：只给选中节点 / 给选中节点的整个分支（含所有下级）
    this.branchScopeBtn = styleRow.createEl('button', {
      cls: 'om-dock-btn om-style-btn om-branch-scope-btn',
      attr: {
        type: 'button',
        title: t('应用到整个分支', 'Apply to whole branch'),
        'aria-label': t('应用到整个分支', 'Apply to whole branch'),
        'aria-pressed': 'false',
      },
    });
    this.branchScopeBtn.appendChild(icon('gitBranch'));
    this.branchScopeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.branchScope = !this.branchScope;
      this.updateNodeDock();
    });
    const swatchRow = this.stylePanelEl.createDiv({ cls: 'om-style-row om-style-swatches' });
    const highlightBtns = {} as Record<HighlightColor, HTMLButtonElement>;
    for (const color of HIGHLIGHT_COLORS) {
      const label = t(`高亮：${HIGHLIGHT_LABELS[color]()}`, `Highlight: ${HIGHLIGHT_LABELS[color]()}`);
      const b = swatchRow.createEl('button', {
        cls: `om-dock-swatch om-sw-${color}`,
        attr: { type: 'button', 'aria-label': label, title: label, 'aria-pressed': 'false' },
      });
      b.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.dockToggleHighlight(color);
      });
      highlightBtns[color] = b;
    }
    this.dockHighlightBtns = highlightBtns;

    // 仅用于显示加载/解析错误；正常状态下隐藏
    this.hintEl = this.contentEl.createDiv({ cls: 'om-hint' });

    this.renderedLang = activeLanguage();
    this.applyGridBackground();
    this.refreshMoreMenu();
    this.wireEvents();
  }

  private wireEvents(): void {
    // 窗口变窄/变宽会改变自动折行宽度（40vw clamp），防抖后重新测量并排布连线
    this.registerDomEvent(window, 'resize', () => {
      if (this.resizeTimer !== null) window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => {
        this.resizeTimer = null;
        if (this.mode !== 'map' || !this.loadedOnce || this.loadError || this.editingId) return;
        this.renderMap();
      }, 120);
    });
    this.contentEl.addEventListener(
      'pointerdown',
      (e) => {
        const tgt = e.target as HTMLElement;
        if (this.moreMenuEl?.isShown() && !tgt.closest('.om-more-group')) {
          this.closeMoreMenu();
        }
      },
      true,
    );
    this.mapAreaEl.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.mapAreaEl.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.mapAreaEl.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.mapAreaEl.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // 指针捕获只在确实开始拖动后才设置（见 onPointerMove）：若在 pointerdown 时捕获，
    // 浏览器会把后续 click/dblclick/contextmenu 的 target 重定向到 mapArea，
    // 导致拿不到节点、双击不进入编辑、右键菜单也不出现。
    this.mapAreaEl.addEventListener('dblclick', (e) => {
      const t = e.target as HTMLElement;
      const rz = t.closest<HTMLElement>('.om-node-resize');
      if (rz) {
        // 双击宽度手柄：恢复按内容自适应宽度
        const el = rz.closest<HTMLElement>('.om-node');
        const id = el?.dataset.id;
        if (id) {
          const next = setNodeWidth(this.doc, id, null);
          if (next !== this.doc) this.commit(next);
          this.setSelected(id);
        }
        return;
      }
      if (
        t.closest('.om-collapse') ||
        t.closest('.om-node-input') ||
        t.closest('.om-quick') ||
        t.closest('.om-note') ||
        t.closest('.om-link') ||
        t.closest('.om-fork-hit')
      ) {
        return;
      }
      let el = t.closest<HTMLElement>('.om-node');
      if (!el) {
        const hit = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
        if (
          hit?.closest('.om-collapse') ||
          hit?.closest('.om-node-input') ||
          hit?.closest('.om-quick') ||
          hit?.closest('.om-note') ||
          hit?.closest('.om-link') ||
          hit?.closest('.om-fork-hit')
        ) {
          return;
        }
        el = hit?.closest('.om-node') ?? null;
      }
      if (!el?.dataset.id) return;
      // pointerdown 已经判定过双击并进入编辑时，不要重复 startEdit
      if (this.editingId === el.dataset.id && this.worldEl.querySelector('.om-node-input')) return;
      const textEl = el.querySelector<HTMLElement>('.om-node-text');
      const caret = this.caretOffsetAt(textEl, e.clientX, e.clientY);
      e.preventDefault();
      this.startEdit(el.dataset.id, caret ?? undefined);
    });
    this.mapAreaEl.addEventListener('contextmenu', (e) => this.onContextMenu(e));
    this.nodesLayerEl.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const quick = t.closest<HTMLElement>('.om-quick, .om-note, .om-link');
      if (quick) {
        const el = quick.closest<HTMLElement>('.om-node');
        const id = el?.dataset.id;
        if (id) {
          this.setSelected(id);
          if (quick.dataset.quick === 'child') this.addChildAction();
          else if (quick.dataset.quick === 'note') this.openNoteEditor(id);
          else if (quick.dataset.quick === 'link') this.openNodeLink(id);
        }
        return;
      }
      if (t.closest('.om-collapse')) {
        const el = t.closest<HTMLElement>('.om-node');
        if (el?.dataset.id) this.collapseAction(el.dataset.id);
      }
    });

    this.outlineEl.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.om-ol-caret')) {
        const row = t.closest<HTMLElement>('.om-ol-row');
        const id = row?.dataset.id;
        if (id) {
          this.setSelected(id);
          this.collapseAction(id);
          this.focusOutlineNode(id);
        }
        return;
      }
      if (t.closest('.om-ol-bullet')) {
        const row = t.closest<HTMLElement>('.om-ol-row');
        const id = row?.dataset.id;
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        // 收起态的光晕圆点：点击直接展开（菜单走右键或悬浮箭头）
        if (t.closest('.om-ol-bullet.is-collapsed')) {
          this.setSelected(id);
          this.collapseAction(id);
          this.focusOutlineNode(id);
          return;
        }
        this.setSelected(id);
        this.showNodeMenu(e, id);
        return;
      }
      if (t.closest('.om-ol-link')) {
        const row = t.closest<HTMLElement>('.om-ol-row');
        if (row?.dataset.id) this.openNodeLink(row.dataset.id);
        return;
      }
      if (t.closest('.om-ol-summary')) {
        const label = t.closest('.om-ol-summary') as HTMLElement;
        this.openSummaryEditor(label.dataset.parent ?? '', label.dataset.id ?? '');
        return;
      }
      if (t.closest('.om-ol-note')) {
        const row = t.closest<HTMLElement>('.om-ol-row');
        if (row?.dataset.id) {
          this.setSelected(row.dataset.id);
          this.openNoteEditor(row.dataset.id);
        }
        return;
      }
      // 点在行内空白（圆点与文字之间、行尾空白）时，把光标放到该行文字末尾
      const row = t.closest<HTMLElement>('.om-ol-row');
      if (row?.dataset.id && !t.closest('.om-ol-text')) {
        this.focusOutlineNode(row.dataset.id);
      }
    });
    this.outlineEl.addEventListener('input', (e) => this.onOutlineInput(e));
    this.outlineEl.addEventListener('keydown', (e) => this.onOutlineKeydown(e));
    this.outlineEl.addEventListener('contextmenu', (e) => this.onOutlineContextMenu(e));
    this.outlineEl.addEventListener('focusin', (e) => {
      const el = e.target as HTMLElement;
      if (!el.classList?.contains('om-ol-text')) return;
      const id = el.dataset.id;
      if (id && (this.selectedId !== id || this.selectedIds.size !== 1)) {
        this.setSelected(id);
      }
    });
    this.outlineEl.addEventListener('focusout', (e) => {
      const el = e.target as HTMLElement;
      if (el.classList?.contains('om-ol-text')) {
        this.lastCommitToken = '';
        if (this.mergeUndoId && el.dataset.id === this.mergeUndoId) this.mergeUndoId = null;
      }
    });
  }

  /** 打开 Obsidian 设置面板并定位到本插件的设置页（设置中心） */
  private openPluginSettings(): void {
    const setting = (
      this.app as unknown as {
        setting?: { open: () => void; openTabById: (id: string) => void };
      }
    ).setting;
    if (!setting) {
      new Notice(t('无法打开设置面板', 'Unable to open settings'));
      return;
    }
    setting.open();
    setting.openTabById(this.plugin.manifest.id);
  }

  private openMoreMenu(): void {
    this.moreMenuEl.show();
    this.moreBtn.setAttribute('aria-expanded', 'true');
    this.refreshMoreMenu();
  }

  private closeMoreMenu(): void {
    if (!this.moreMenuEl) return;
    this.moreMenuEl.hide();
    this.moreBtn?.setAttribute('aria-expanded', 'false');
  }

  private refreshMoreMenu(): void {
    if (!this.moreGridBtn) return;
    const on = this.plugin.settings.gridBackground !== false;
    this.moreGridBtn.classList.toggle('is-on', on);
    this.moreGridBtn.setAttribute('aria-checked', on ? 'true' : 'false');
    this.moreGridBtn.title = on ? t('隐藏网格背景', 'Hide grid background') : t('显示网格背景', 'Show grid background');
  }

  /** 切换画布点阵网格背景（与设置面板里的「显示网格背景」同步） */
  toggleGridBackground(): void {
    this.plugin.settings.gridBackground = this.plugin.settings.gridBackground === false;
    void this.plugin.saveSettings();
    this.applyGridBackground();
    this.refreshMoreMenu();
  }

  private applyGridBackground(): void {
    const on = this.plugin.settings.gridBackground !== false;
    if (this.mapAreaEl) this.mapAreaEl.classList.toggle('is-grid-off', !on);
  }

  /** 设置变化（语言 / 网格背景）后刷新当前视图 */
  refreshFromSettings(): void {
    const lang = activeLanguage();
    if (this.renderedLang && lang !== this.renderedLang && this.loadedOnce && !this.loadError) {
      this.finishEdit?.(true);
      this.editingId = null;
      this.buildShell();
      this.renderCurrent();
      this.applyGridBackground();
      this.renderedLang = lang;
      return;
    }
    this.applyGridBackground();
    this.refreshMoreMenu();
  }

  private updateToolbar(): void {
    this.undoBtn.disabled = this.undoStack.length === 0;
    this.redoBtn.disabled = this.redoStack.length === 0;
    for (const [btn, mode] of [
      [this.modeMapBtn, 'map'],
      [this.modeOutlineBtn, 'outline'],
    ] as const) {
      const active = this.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    this.updateNodeDock();
    this.updateStructurePanel();
  }

  /** 刷新结构 / 分支线面板的选中态 */
  private isStructurePanelOpen(): boolean {
    return !!this.structurePanelEl && this.structurePanelEl.isShown();
  }

  private updateStructurePanel(): void {
    if (!this.structurePanelEl) return;
    const layout = this.doc.layout ?? 'right';
    const edge = this.doc.edgeStyle ?? 'elbow';
    for (const kind of Object.keys(this.structureOptionBtns) as LayoutKind[]) {
      const btn = this.structureOptionBtns[kind];
      const active = kind === layout;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const style of Object.keys(this.edgeOptionBtns) as EdgeStyle[]) {
      const btn = this.edgeOptionBtns[style];
      const active = style === edge;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const [kind, btn] of this.themeOptionBtns) {
      const active = kind === (this.doc.theme ?? 'simple');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const [kind, btn] of this.paletteOptionBtns) {
      const active = kind === (this.doc.palette ?? 'auto');
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  /** 把当前文档的形式主题与配色写到容器 class 上；缺省按素简 + 跟随主题处理 */
  private applyThemeClass(): void {
    for (const k of THEME_KINDS) this.contentEl.removeClass(`om-theme-${k}`);
    this.contentEl.addClass(`om-theme-${this.doc.theme ?? 'simple'}`);
    for (const k of PALETTE_KINDS) this.contentEl.removeClass(`om-palette-${k}`);
    if (this.doc.palette) this.contentEl.addClass(`om-palette-${this.doc.palette}`);
  }

  private applyTheme(kind: ThemeKind): void {
    if ((this.doc.theme ?? 'simple') === kind) return;
    let next = setDocTheme(this.doc, kind);
    next = setDocLayout(next, { edgeStyle: THEME_DEFAULT_EDGE[kind] });
    this.commit(next, { render: false });
    this.applyThemeClass();
    this.renderCurrent();
    this.updateStructurePanel();
  }

  private applyPalette(kind: PaletteChoice): void {
    const next = setDocPalette(this.doc, kind === 'auto' ? null : kind);
    if (next !== this.doc) this.commit(next, { render: false });
    this.applyThemeClass();
    this.renderCurrent();
    this.updateStructurePanel();
  }

  private toggleStructurePanel(): void {
    if (this.isStructurePanelOpen()) this.closeStructurePanel();
    else this.openStructurePanel();
  }

  private openStructurePanel(): void {
    if (this.mode !== 'map' || this.loadError) return;
    this.structurePanelEl.show();
    this.structureBtnEl.classList.add('is-active');
    this.structureBtnEl.setAttribute('aria-expanded', 'true');
    this.updateStructurePanel();
  }

  private closeStructurePanel(): void {
    if (!this.structurePanelEl) return;
    this.structurePanelEl.hide();
    this.structureBtnEl?.classList.remove('is-active');
    this.structureBtnEl?.setAttribute('aria-expanded', 'false');
  }

  private applyLayout(kind: LayoutKind): void {
    const next = setDocLayout(this.doc, { layout: kind });
    if (next !== this.doc) {
      this.commit(next);
      this.fitView(false);
    }
    this.updateStructurePanel();
  }

  private applyEdgeStyle(style: EdgeStyle): void {
    const next = setDocLayout(this.doc, { edgeStyle: style });
    if (next !== this.doc) this.commit(next);
    this.updateStructurePanel();
  }

  /** 刷新底部紧凑节点操作条与文字样式浮层 */
  private updateNodeDock(): void {
    if (!this.nodeDockEl) return;
    const ids = this.selectionIds().filter((id) => findNode(this.doc.root, id) !== null);
    const show = !this.loadError && this.loadedOnce && ids.length > 0;
    this.nodeDockEl.toggle(show);
    if (!show) {
      this.closeStylePanel();
      if (this.stylePanelEl) this.stylePanelEl.hide();
      return;
    }
    const primary =
      this.selectedId && ids.includes(this.selectedId) ? this.selectedId : ids[0];
    const sel = findNode(this.doc.root, primary);
    const isRoot = primary === this.doc.root.id;
    const nodes = ids.map((id) => findNode(this.doc.root, id)).filter((n): n is MindNode => !!n);
    const strikeActive = nodes.length > 0 && nodes.every((n) => n.done === true);
    this.dockStrikeBtn.classList.toggle('is-active', strikeActive);
    this.dockStrikeBtn.setAttribute('aria-pressed', strikeActive ? 'true' : 'false');
    for (const key of ['bold', 'italic', 'underline'] as TextStyleKey[]) {
      const btn = this.dockStyleBtns[key];
      const active = nodes.length > 0 && nodes.every((n) => n[key] === true);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    const firstHl = nodes[0]?.highlight ?? null;
    const uniformHl =
      nodes.length > 0 && nodes.every((n) => (n.highlight ?? null) === firstHl)
        ? firstHl
        : null;
    for (const color of HIGHLIGHT_COLORS) {
      const btn = this.dockHighlightBtns[color];
      const active = uniformHl === color;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    const anyFormat = nodes.some(
      (n) => !!(n.bold || n.italic || n.underline || n.done || n.highlight),
    );
    this.dockClearBtn.disabled = !anyFormat;
    this.dockStyleToggleBtn.classList.toggle('has-format', anyFormat);
    this.dockStyleToggleBtn.disabled = !sel;
    this.dockEditBtn.disabled = !sel || ids.length > 1;
    this.dockStrikeBtn.disabled = !sel;
    this.dockIconBtn.disabled = !sel;
    this.dockAddChildBtn.disabled = !sel;
    this.dockAddSiblingBtn.disabled = !sel || isRoot;
    this.dockNoteBtn.disabled = !sel || ids.length > 1;
    this.dockMoreBtn.disabled = !sel;
    this.branchScopeBtn.classList.toggle('is-active', this.branchScope);
    this.branchScopeBtn.setAttribute('aria-pressed', this.branchScope ? 'true' : 'false');
    this.branchScopeBtn.disabled = !sel || !nodes.some((n) => n.children.length > 0);
    this.dockStyleToggleBtn.classList.toggle('is-active', this.isStylePanelOpen());
    this.dockStyleToggleBtn.setAttribute('aria-pressed', this.isStylePanelOpen() ? 'true' : 'false');
    if (!sel) this.closeStylePanel();
  }

  private isStylePanelOpen(): boolean {
    return !!this.stylePanelEl && this.stylePanelEl.isShown();
  }

  private toggleStylePanel(): void {
    if (this.isStylePanelOpen()) this.closeStylePanel();
    else this.openStylePanel();
  }

  private openStylePanel(): void {
    if (!this.nodeDockEl.isShown()) return;
    this.stylePanelEl.show();
    this.positionStylePanel();
    this.dockStyleToggleBtn.classList.add('is-active');
    this.dockStyleToggleBtn.setAttribute('aria-expanded', 'true');
    this.dockStyleToggleBtn.setAttribute('aria-pressed', 'true');
  }

  /** 把文字样式小浮窗定位在底部浮条的 A 按钮正上方，并让尖角指向 A 按钮 */
  private positionStylePanel(): void {
    if (!this.stylePanelEl || !this.dockStyleToggleBtn) return;
    const bodyRect = this.bodyEl.getBoundingClientRect();
    const dockRect = this.nodeDockEl.getBoundingClientRect();
    const btnRect = this.dockStyleToggleBtn.getBoundingClientRect();
    if (bodyRect.width === 0) return;
    const panelW = this.stylePanelEl.offsetWidth || 204;
    const gap = 8;
    // 左边缘对齐 A 按钮，超出视口则收回来
    let left = btnRect.left - bodyRect.left;
    left = Math.max(8, Math.min(left, bodyRect.width - panelW - 8));
    // 尖角水平位置：指向 A 按钮中心
    const arrowX = btnRect.left + btnRect.width / 2 - (bodyRect.left + left);
    // 底边贴在底栏上方一格、左边缘对齐 A、尖角指向 A —— 一次写入 CSS 变量与样式
    this.stylePanelEl.setCssProps({
      '--om-style-arrow': `${Math.round(arrowX)}px`,
      bottom: `${Math.round(bodyRect.bottom - dockRect.top + gap)}px`,
      left: `${Math.round(left)}px`,
    });
  }

  private closeStylePanel(): void {
    if (!this.stylePanelEl) return;
    this.stylePanelEl.hide();
    this.dockStyleToggleBtn?.classList.remove('is-active');
    this.dockStyleToggleBtn?.setAttribute('aria-expanded', 'false');
    this.dockStyleToggleBtn?.setAttribute('aria-pressed', 'false');
  }

  /** 更多操作菜单（分组）：编辑 / 折叠展开 / 升降级 / 链接与复制分支 / 删除 */
  private openDockMoreMenu(ev: MouseEvent): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    const primary =
      this.selectedId && ids.includes(this.selectedId) ? this.selectedId : ids[0];
    const node = findNode(this.doc.root, primary);
    if (!node) return;
    const parent = findParent(this.doc.root, primary);
    const grand = parent ? findParent(this.doc.root, parent.id) : null;
    const isRoot = primary === this.doc.root.id;
    const multi = ids.length > 1;
    const anyNonRoot = ids.some((id) => id !== this.doc.root.id);
    const hasPrevSibling = parent
      ? parent.children.findIndex((c) => c.id === primary) > 0
      : false;
    const menu = new Menu();
    if (!multi) {
      menu.addItem((item) =>
        item
          .setTitle(t('编辑文字', 'Edit text'))
          .setIcon('pencil')
          .onClick(() => this.dockEdit()),
      );
      menu.addSeparator();
    }
    if (!multi && node.children.length > 0) {
      menu.addItem((item) =>
        item
          .setTitle(node.collapsed ? t('展开子节点', 'Expand children') : t('折叠子节点', 'Collapse children'))
          .setIcon(node.collapsed ? 'chevrons-down-up' : 'chevrons-up-down')
          .onClick(() => this.dockRun(() => this.collapseAction(primary))),
      );
      menu.addSeparator();
    }
    menu.addItem((item) =>
      item
        .setTitle(t('降级为子节点', 'Indent'))
        .setIcon('indent')
        .setDisabled(multi ? !anyNonRoot : !hasPrevSibling)
        .onClick(() => this.dockRun(() => this.indentAction())),
    );
    menu.addItem((item) =>
      item
        .setTitle(t('提升一级', 'Outdent'))
        .setIcon('outdent')
        .setDisabled(multi ? !anyNonRoot : !grand)
        .onClick(() => this.dockRun(() => this.outdentAction())),
    );
    if (!multi) {
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle(node.link ? t('编辑链接…', 'Edit link…') : t('添加链接…', 'Add link…'))
          .setIcon('link')
          .onClick(() => this.openLinkEditor(primary)),
      );
      if (node.link) {
        menu.addItem((item) =>
          item
            .setTitle(t('清除链接', 'Remove link'))
            .setIcon('link')
            .onClick(() => this.dockRun(() => this.commit(setLink(this.doc, primary, null)))),
        );
      }
      menu.addItem((item) =>
        item
          .setTitle(t('复制节点链接', 'Copy node link'))
          .setIcon('link')
          .onClick(() => {
            this.copyNodeLink(primary);
            this.restoreDockFocus();
          }),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('复制分支为 Markdown', 'Copy branch as Markdown'))
          .setIcon('copy')
          .onClick(() => {
            this.copyBranchMarkdown(primary);
            this.restoreDockFocus();
          }),
      );
    }
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle(multi ? t(`删除 ${ids.filter((id) => id !== this.doc.root.id).length} 个节点`, `Delete ${ids.filter((id) => id !== this.doc.root.id).length} nodes`) : t('删除节点', 'Delete node'))
        .setIcon('trash')
        .setDisabled(multi ? !anyNonRoot : isRoot)
        .onClick(() => this.dockRun(() => this.deleteAction())),
    );
    menu.showAtMouseEvent(ev);
  }

  private restoreDockFocus(): void {
    const id =
      this.selectedId && findNode(this.doc.root, this.selectedId)
        ? this.selectedId
        : this.selectionIds()[0] ?? null;
    if (this.mode === 'map') this.mapAreaEl?.focus();
    else if (id) this.focusOutlineNode(id);
  }

  private dockRun(fn: () => void): void {
    fn();
    this.restoreDockFocus();
  }

  private dockToggleStyle(key: TextStyleKey): void {
    if (this.selectionIds().length === 0) return;
    // 作用范围内全开则全关，否则全开（选中已开而下级未开时，第一次点把整支补齐）
    const next = toggleTextStyle(this.doc, this.styleTargetIds(), key);
    if (next !== this.doc) this.commit(next);
    this.restoreDockFocus();
  }

  private dockToggleStrike(): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    const allDone = ids.every((id) => findNode(this.doc.root, id)?.done === true);
    const next = setDone(this.doc, this.styleTargetIds(), !allDone);
    if (next !== this.doc) this.commit(next);
    this.restoreDockFocus();
  }

  private dockToggleHighlight(color: HighlightColor): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    const allSame =
      ids.length > 0 &&
      ids.every((id) => findNode(this.doc.root, id)?.highlight === color);
    const next = setHighlight(this.doc, this.styleTargetIds(), allSame ? null : color);
    if (next !== this.doc) this.commit(next);
    this.restoreDockFocus();
  }

  private dockClearFormat(): void {
    const targets = this.styleTargetIds();
    if (targets.length === 0) return;
    const next = clearTextFormat(this.doc, targets);
    if (next !== this.doc) this.commit(next);
    this.restoreDockFocus();
  }

  private dockEdit(): void {
    const ids = this.selectionIds();
    const id =
      this.selectedId && ids.includes(this.selectedId) ? this.selectedId : ids[0] ?? null;
    if (!id) return;
    if (this.mode === 'outline') this.focusOutlineNode(id, true);
    else this.startEdit(id);
  }

  private selectionIds(): string[] {
    const order = flattenAll(this.doc).map((f) => f.id);
    return order.filter((id) => this.selectedIds.has(id));
  }

  /** 样式作用目标：选中节点；开启「应用到整个分支」时连同各自全部下级 */
  private styleTargetIds(): string[] {
    const base = this.selectionIds();
    if (!this.branchScope) return base;
    const wanted = new Set<string>();
    for (const id of base) {
      const n = findNode(this.doc.root, id);
      if (n) for (const s of subtreeIds(n)) wanted.add(s);
    }
    return flattenAll(this.doc)
      .map((f) => f.id)
      .filter((id) => wanted.has(id));
  }

  // -------------------------------------------------------------------------
  // 节点备注
  // -------------------------------------------------------------------------

  /** 打开备注编辑浮层：锚在节点（导图）或行（大纲）下方；输入即保存，Esc / Ctrl+Enter 关闭 */
  private openNoteEditor(id: string): void {
    if (!findNode(this.doc.root, id)) return;
    this.closeNoteEditor();
    if (this.editingId && this.finishEdit) this.finishEdit(true);
    const pop = this.mainEl.createDiv({ cls: 'om-note-pop' });
    this.notePopEl = pop;
    this.notePopId = id;
    const head = pop.createDiv({ cls: 'om-note-head' });
    head.createSpan({ cls: 'om-note-title', text: t('备注', 'Note') });
    const delBtn = head.createEl('button', {
      cls: 'om-tbtn om-note-del',
      attr: {
        type: 'button',
        'aria-label': t('删除备注', 'Delete note'),
        title: t('删除备注', 'Delete note'),
      },
    });
    delBtn.appendChild(icon('trash'));
    delBtn.createSpan({ text: t('删除备注', 'Delete note') });
    const syncDelBtn = (hasText: boolean): void => delBtn.toggleClass('is-hidden', !hasText);
    delBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!this.notePopId) return;
      const next = setNote(this.doc, this.notePopId, '');
      if (next !== this.doc) this.commit(next, { coalesce: `note:${this.notePopId}` });
      this.closeNoteEditor();
    });
    const closeBtn = head.createEl('button', {
      cls: 'om-tbtn om-note-close',
      attr: { type: 'button', 'aria-label': t('关闭 (Esc)', 'Close (Esc)'), title: t('关闭 (Esc)', 'Close (Esc)') },
    });
    closeBtn.appendChild(icon('x'));
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      this.closeNoteEditor();
    });
    const area = pop.createEl('textarea', {
      cls: 'om-note-area',
      attr: { placeholder: t('写点补充说明…', 'Add a note…'), spellcheck: 'false' },
    });
    area.value = findNode(this.doc.root, id)?.note ?? '';
    syncDelBtn(area.value.length > 0);
    area.addEventListener('input', () => {
      if (!this.notePopId) return;
      syncDelBtn(area.value.length > 0);
      const next = setNote(this.doc, this.notePopId, area.value);
      if (next !== this.doc) this.commit(next, { coalesce: `note:${this.notePopId}` });
    });
    area.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeNoteEditor();
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        this.closeNoteEditor();
      }
    });
    // 点浮层外关闭
    const onDoc = (ev: MouseEvent): void => {
      const t = ev.target as HTMLElement | null;
      if (t && (pop.contains(t) || t.closest('.om-note') || t.closest('.om-ol-note') || t.closest('.menu'))) return;
      this.closeNoteEditor();
    };
    this.noteOutsideHandler = onDoc;
    document.addEventListener('mousedown', onDoc, true);
    this.positionNotePop(id);
    window.requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    });
  }

  /** 浮层贴着节点 / 行下方；超出视图左右时回收，下方不够时放到上方 */
  private positionNotePop(id: string): void {
    const pop = this.notePopEl;
    if (!pop) return;
    const anchor =
      this.mode === 'map'
        ? this.nodesLayerEl.querySelector<HTMLElement>(`.om-node[data-id="${id}"]`)
        : this.outlineEl.querySelector<HTMLElement>(`.om-ol-row[data-id="${id}"]`);
    const host = this.mode === 'map' ? this.mapAreaEl : this.outlineEl;
    if (!anchor || !host) return;
    const a = anchor.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    // 浮层挂在 mainEl 下，坐标换算到 mainEl；可用范围按画布 / 大纲区域算
    const m = this.mainEl.getBoundingClientRect();
    const baseLeft = h.left - m.left;
    const baseTop = h.top - m.top;
    const pw = pop.offsetWidth || 280;
    const ph = pop.offsetHeight || 120;
    let left = baseLeft + a.left - h.left;
    if (a.left - h.left + pw > h.width - 8) left = baseLeft + Math.max(8, h.width - 8 - pw);
    left = Math.max(baseLeft + 8, left);
    let top = baseTop + a.bottom - h.top + 8;
    if (a.bottom - h.top + 8 + ph > h.height - 8) top = baseTop + Math.max(8, a.top - h.top - ph - 8);
    pop.setCssStyles({ left: `${left}px`, top: `${top}px` });
  }

  private closeNoteEditor(): void {
    if (this.noteOutsideHandler) {
      document.removeEventListener('mousedown', this.noteOutsideHandler, true);
      this.noteOutsideHandler = null;
    }
    this.notePopEl?.remove();
    this.notePopEl = null;
    this.notePopId = null;
  }

  // -------------------------------------------------------------------------
  // 概要
  // -------------------------------------------------------------------------

  /** 在导图画布上画概要括线与文字标签（大纲视图另有行内显示） */
  private renderSummaries(layout: LayoutResult): void {
    this.summarySvgEl.empty();
    this.summaryLayerEl.empty();
    this.summarySvgEl.setAttribute('width', String(Math.ceil(layout.width)));
    this.summarySvgEl.setAttribute('height', String(Math.ceil(layout.height)));
    this.summarySvgEl.setAttribute('viewBox', `0 0 ${Math.ceil(layout.width)} ${Math.ceil(layout.height)}`);
    const geos: SummaryGeometry[] = summaryGeometries(this.doc, layout);
    for (const g of geos) {
      createSvg('path', {
        cls: 'om-summary-bracket',
        attr: { d: summaryBracketPath(g), fill: 'none', 'data-id': g.summaryId },
        parent: this.summarySvgEl,
      });
      const label = this.summaryLayerEl.createDiv({ cls: 'om-summary' });
      label.dataset.parent = g.parentId;
      label.dataset.id = g.summaryId;
      if (!g.right) label.addClass('is-left');
      label.textContent = g.text;
      const x = g.right ? g.x + SUMMARY_ARM + SUMMARY_LABEL_GAP : g.x - SUMMARY_ARM - SUMMARY_LABEL_GAP;
      label.setCssStyles({ left: `${x}px`, top: `${(g.top + g.bottom) / 2}px` });
      label.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openSummaryEditor(g.parentId, g.summaryId);
      });
      label.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.openSummaryEditor(g.parentId, g.summaryId);
      });
    }
  }

  /** 当前选区能否加概要：多选且同父 → 覆盖这几个节点；单选有 ≥2 个子节点 → 覆盖全部子节点 */
  private summaryCandidate(): { parentId: string; fromId: string; toId: string } | null {
    const ids = this.selectionIds();
    if (ids.length >= 2) {
      const first = checkSummaryRange(this.doc, ids[0], ids[ids.length - 1]);
      // 必须全是同一父节点的子节点
      const parentId = findParent(this.doc.root, ids[0])?.id;
      const sameParent = parentId && ids.every((id) => findParent(this.doc.root, id)?.id === parentId);
      if (first && sameParent && !first.overlap) {
        return { parentId: first.parentId ?? '', fromId: first.fromId, toId: first.toId };
      }
      return null;
    }
    const id = this.selectedId;
    if (!id) return null;
    const node = findNode(this.doc.root, id);
    if (!node || node.children.length < 2) return null;
    const check = checkSummaryRange(this.doc, node.children[0].id, node.children[node.children.length - 1].id);
    if (!check || check.overlap) return null;
    return { parentId: id, fromId: check.fromId, toId: check.toId };
  }

  private addSummaryAction(): void {
    const range = this.summaryCandidate();
    if (!range) return;
    const id = generateId();
    const next = addSummary(this.doc, range.parentId, range.fromId, range.toId, t('概要', 'Summary'), id);
    if (next === this.doc) return;
    this.commit(next);
    this.openSummaryEditor(range.parentId, id, true);
  }

  private openSummaryEditor(parentId: string, summaryId: string, selectAll = false): void {
    const parent = findNode(this.doc.root, parentId);
    const summary = parent?.summaries?.find((x) => x.id === summaryId);
    if (!summary) return;
    this.closeNoteEditor();
    this.openLineEditor({
      title: t('概要', 'Summary'),
      value: summary.text,
      anchor: this.summaryLayerEl.querySelector<HTMLElement>(`.om-summary[data-id="${summaryId}"]`),
      hint: t('概括这几个分支…', 'Summarize these branches…'),
      maxLength: MAX_SUMMARY_LENGTH,
      selectAll,
      onChange: (value) => this.commit(setSummaryText(this.doc, parentId, summaryId, value), { coalesce: `summary:${summaryId}` }),
    });
  }

  private showSummaryMenu(e: MouseEvent, parentId: string, summaryId: string): void {
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle(t('编辑概要', 'Edit summary'))
        .setIcon('pencil')
        .onClick(() => this.openSummaryEditor(parentId, summaryId)),
    );
    menu.addItem((item) =>
      item
        .setTitle(t('删除概要', 'Remove summary'))
        .setIcon('trash-2')
        .onClick(() => this.commit(removeSummary(this.doc, parentId, summaryId))),
    );
    menu.showAtMouseEvent(e);
  }

  // -------------------------------------------------------------------------
  // 链接
  // -------------------------------------------------------------------------

  /** 打开节点链接：`x.mind#节点id` 打开对应导图并定位；网址交给系统；其余按 Obsidian 内链打开 */
  private openNodeLink(id: string): void {
    const node = findNode(this.doc.root, id);
    const link = node?.link;
    if (!link) return;
    if (/^https?:\/\//i.test(link)) {
      window.open(link, '_blank');
      return;
    }
    const internal = parseNodeLink(link);
    if (internal) {
      void this.plugin.openMindNode(internal.file, internal.node);
      return;
    }
    void this.app.workspace.openLinkText(link, this.file?.path ?? '', false);
  }

  private openLinkEditor(id: string): void {
    const node = findNode(this.doc.root, id);
    if (!node) return;
    this.closeNoteEditor();
    this.openLineEditor({
      title: t('链接', 'Link'),
      value: node.link ?? '',
      anchor:
        this.mode === 'map'
          ? this.nodesLayerEl.querySelector<HTMLElement>(`.om-node[data-id="${id}"]`)
          : this.outlineEl.querySelector<HTMLElement>(`.om-ol-row[data-id="${id}"]`),
      hint: t('网址、笔记路径，或 x.mind#节点id', 'URL, note path, or x.mind#nodeId'),
      maxLength: MAX_LINK_LENGTH,
      onChange: (value) => this.commit(setLink(this.doc, id, value || null), { coalesce: `link:${id}` }),
    });
  }

  /** 链接 / 概要共用的单行编辑浮层：贴着锚点，输入即存，Esc / Enter / 点外部关闭 */
  private openLineEditor(opts: {
    title: string;
    value: string;
    anchor: HTMLElement | null;
    hint: string;
    maxLength: number;
    selectAll?: boolean;
    onChange: (value: string) => void;
  }): void {
    this.closeLineEditor();
    if (this.editingId && this.finishEdit) this.finishEdit(true);
    const pop = this.mainEl.createDiv({ cls: 'om-note-pop om-line-pop' });
    this.linePopEl = pop;
    const head = pop.createDiv({ cls: 'om-note-head' });
    head.createSpan({ cls: 'om-note-title', text: opts.title });
    const closeBtn = head.createEl('button', {
      cls: 'om-tbtn om-note-close',
      attr: { type: 'button', 'aria-label': t('关闭 (Esc)', 'Close (Esc)') },
    });
    closeBtn.appendChild(icon('x'));
    closeBtn.addEventListener('click', () => this.closeLineEditor());
    const input = pop.createEl('input', {
      cls: 'om-line-input',
      attr: { type: 'text', placeholder: opts.hint, spellcheck: 'false', maxlength: String(opts.maxLength) },
    });
    input.value = opts.value;
    input.addEventListener('input', () => opts.onChange(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.closeLineEditor();
      }
    });
    const onDoc = (ev: MouseEvent): void => {
      const t = ev.target as HTMLElement | null;
      if (t && (pop.contains(t) || t.closest('.om-menu, .menu'))) return;
      this.closeLineEditor();
    };
    this.linePopOutside = onDoc;
    document.addEventListener('mousedown', onDoc, true);
    // 贴着锚点下方；没有锚点（大纲）时贴着画布底部居中
    const m = this.mainEl.getBoundingClientRect();
    const h = this.mode === 'map' ? this.mapAreaEl.getBoundingClientRect() : this.outlineEl.getBoundingClientRect();
    const a = opts.anchor?.getBoundingClientRect();
    const pw = 300;
    let left = a ? a.left - m.left : h.left - m.left + h.width / 2 - pw / 2;
    left = Math.max(h.left - m.left + 8, Math.min(left, h.left - m.left + h.width - pw - 8));
    let top = a ? a.bottom - m.top + 8 : h.top - m.top + h.height - 120;
    top = Math.max(h.top - m.top + 8, Math.min(top, h.top - m.top + h.height - 70));
    pop.setCssStyles({ left: `${left}px`, top: `${top}px`, width: `${pw}px` });
    window.requestAnimationFrame(() => {
      input.focus();
      if (opts.selectAll || !input.value) input.select();
      else input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  private closeLineEditor(): void {
    if (this.linePopOutside) {
      document.removeEventListener('mousedown', this.linePopOutside, true);
      this.linePopOutside = null;
    }
    this.linePopEl?.remove();
    this.linePopEl = null;
  }

  /** 复制指向某个节点的链接（可在另一张导图的节点链接里粘贴） */
  private copyNodeLink(id: string): void {
    const link = `${this.file?.path ?? ''}#${id}`;
    void navigator.clipboard.writeText(link);
    new Notice(t('已复制节点链接', 'Node link copied'));
  }

  /** 写文本到剪贴板：优先 navigator.clipboard，失败时退回隐藏 textarea + execCommand */
  private async writeClipboard(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* 回退 */
    }
    try {
      const ta = createEl('textarea');
      ta.value = text;
      ta.setCssStyles({ position: 'fixed', left: '-9999px', top: '0', opacity: '0' });
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  /** 复制节点分支为 Markdown（# 根 + 缩进列表，与整图导出同一套规则） */
  private copyBranchMarkdown(id: string): void {
    const md = exportBranchMarkdown(this.doc, id);
    if (md === null) return;
    void this.writeClipboard(md).then((ok) => {
      if (ok) new Notice(t('已复制分支为 Markdown', 'Branch copied as Markdown'));
      else new Notice(t('复制失败：剪贴板不可用', 'Copy failed: clipboard unavailable'));
    });
  }

  /** 把节点分支下载为独立的 Markdown 文件（整图导出入口不变） */
  private exportBranchFile(id: string): void {
    const md = exportBranchMarkdown(this.doc, id);
    if (md === null) return;
    const node = findNode(this.doc.root, id);
    const base = (this.file?.basename ?? 'mindmap').replace(/\.mind$/i, '');
    const part = [...sanitizeFileName(node?.text ?? '')].slice(0, 40).join('').trim() || 'branch';
    const name = `${base}-${part}.md`;
    try {
      downloadBlob(new Blob([md], { type: 'text/markdown' }), name);
      new Notice(t(`已导出 ${name}`, `Exported ${name}`));
    } catch (e) {
      new Notice(t(`导出失败：${e instanceof Error ? e.message : String(e)}`, `Export failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  /** 文件已加载就立即定位，否则记下来等加载完成后再定位 */
  revealWhenReady(id: string): void {
    if (this.loadedOnce && !this.loadError) this.revealNode(id);
    else this.pendingRevealId = id;
  }

  /** 展开祖先、选中并适配到该节点所在分支（通过链接 / 协议跳转进来时调用） */
  revealNode(id: string): void {
    if (!findNode(this.doc.root, id)) return;
    if (this.mode !== 'map') this.toggleMode();
    let next = this.doc;
    for (const anc of ancestorIds(this.doc.root, id)) next = expandToNode(next, anc);
    if (next !== this.doc) this.commit(next);
    this.setSelected(id);
    this.fitToBranch(id);
    this.mapAreaEl?.focus();
  }

  // -------------------------------------------------------------------------
  // 查找节点
  // -------------------------------------------------------------------------

  private openFind(): void {
    if (!this.findEl || !this.findInputEl || this.loadError || !this.loadedOnce) return;
    if (this.editingId && this.finishEdit) this.finishEdit(true);
    this.findEl.show();
    this.findInputEl.focus();
    this.findInputEl.select();
    this.runFind();
  }

  private closeFind(): void {
    if (!this.findEl) return;
    this.findEl.hide();
    this.findHits = [];
    this.findIndex = -1;
    this.applyHighlightState();
    if (this.mode === 'map') this.mapAreaEl.focus();
    else if (this.selectedId) this.focusOutlineNode(this.selectedId);
  }

  private isFindOpen(): boolean {
    return !!this.findEl && this.findEl.isShown();
  }

  /** 输入变化：重算命中；不改动折叠状态，只把第一个命中设为选中 */
  private runFind(): void {
    const query = this.findInputEl?.value ?? '';
    this.findHits = searchNodes(this.doc, query);
    if (this.findHits.length === 0) {
      this.findIndex = -1;
    } else {
      const current = this.selectedId && this.findHits.includes(this.selectedId)
        ? this.findHits.indexOf(this.selectedId)
        : 0;
      this.findIndex = current;
    }
    this.applyHighlightState();
    this.updateFindCount();
    if (this.findIndex >= 0) this.setSelected(this.findHits[this.findIndex]);
  }

  /** 跳到第 index 个命中（循环）；expand=true 时自动展开它被折叠的祖先 */
  private goToFindHit(index: number, expand: boolean): void {
    const n = this.findHits.length;
    if (n === 0) return;
    this.findIndex = ((index % n) + n) % n;
    const id = this.findHits[this.findIndex];
    if (expand && !flattenVisible(this.doc).some((f) => f.id === id)) {
      const next = expandToNode(this.doc, id);
      if (next !== this.doc) this.commit(next);
    }
    this.setSelected(id);
    this.applyHighlightState();
    this.ensureVisible(id);
    this.updateFindCount();
  }

  private updateFindCount(): void {
    if (!this.findCountEl) return;
    const n = this.findHits.length;
    this.findCountEl.setText(
      n === 0 ? (this.findInputEl?.value ? t('无结果', 'No results') : '') : `${this.findIndex + 1} / ${n}`,
    );
    if (this.findPrevBtn) this.findPrevBtn.disabled = n === 0;
    if (this.findNextBtn) this.findNextBtn.disabled = n === 0;
  }

  private onFindKeydown(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      this.goToFindHit(this.findIndex + (e.shiftKey ? -1 : 1), true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closeFind();
    } else {
      // 查找框内的按键（Tab / 字符 / 方向键）不触发画布快捷键
      e.stopPropagation();
    }
  }

  // -------------------------------------------------------------------------
  // 聚焦分支
  // -------------------------------------------------------------------------

  /** 开关聚焦：已聚焦则退出；否则聚焦到 id（缺省为当前选中节点） */
  private toggleFocus(id: string | null = null): void {
    if (this.loadError || !this.loadedOnce) return;
    if (this.focusId && (id === null || id === this.focusId)) {
      this.exitFocus();
      return;
    }
    const target = id ?? this.selectedId ?? this.doc.root.id;
    if (!target || target === this.doc.root.id || !findNode(this.doc.root, target)) {
      new Notice(t('根节点就是整张图，请先选中一个分支', 'The root is the whole map; select a branch first'));
      return;
    }
    this.focusId = target;
    this.setSelected(target);
    this.applyHighlightState();
    this.fitToBranch(target);
    this.updateToolbar();
  }

  private exitFocus(): void {
    if (!this.focusId) return;
    this.focusId = null;
    this.applyHighlightState();
    this.updateToolbar();
  }

  /** 聚焦状态下切到同一父节点的上一个 / 下一个分支 */
  private switchFocusBranch(delta: -1 | 1): void {
    if (!this.focusId) return;
    const parent = findParent(this.doc.root, this.focusId);
    if (!parent) return;
    const idx = parent.children.findIndex((c) => c.id === this.focusId);
    if (idx < 0) return;
    const next = parent.children[(idx + delta + parent.children.length) % parent.children.length];
    this.focusId = next.id;
    this.setSelected(next.id);
    this.applyHighlightState();
    this.fitToBranch(next.id);
  }

  /** 把某个节点的可见子树适配到窗口（不放大超过 1.2×） */
  private fitToBranch(id: string): void {
    if (!this.layout || this.mode !== 'map') return;
    const branch = findNode(this.doc.root, id);
    if (!branch) return;
    const ids = subtreeIds(branch);
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const bid of ids) {
      const b = this.layout.boxes.get(bid);
      if (!b) continue;
      left = Math.min(left, b.x);
      top = Math.min(top, b.y);
      right = Math.max(right, b.x + b.width);
      bottom = Math.max(bottom, b.y + b.height);
    }
    if (!Number.isFinite(left)) return;
    const area = this.mapAreaEl.getBoundingClientRect();
    if (area.width === 0) return;
    const padLeft = 70;
    const pad = 40;
    const w = Math.max(1, right - left);
    const h = Math.max(1, bottom - top);
    const scale = Math.max(0.15, Math.min(1.2, (area.width - padLeft - pad) / w, (area.height - pad * 2) / h));
    this.scale = scale;
    this.tx = padLeft + (area.width - padLeft - pad - w * scale) / 2 - left * scale;
    this.ty = (area.height - h * scale) / 2 - top * scale;
    this.zoomTouched = true;
    this.schedulePersistZoom();
    this.applyTransform();
  }

  /** 把查找命中与聚焦分支的淡化状态同步到当前视图（导图或大纲） */
  private applyHighlightState(): void {
    const searching = this.isFindOpen() && this.findHits.length > 0;
    const hits = new Set(searching ? this.findHits : []);
    const focusNode = this.focusId ? findNode(this.doc.root, this.focusId) : null;
    const branch = focusNode ? subtreeIds(focusNode) : null;
    const ancestors = this.focusId ? new Set(ancestorIds(this.doc.root, this.focusId)) : new Set<string>();
    const mark = (el: HTMLElement): void => {
      const id = el.dataset.id;
      if (!id) return;
      el.toggleClass('is-search-hit', hits.has(id));
      el.toggleClass('in-branch', !!branch && branch.has(id));
      el.toggleClass('is-ancestor', ancestors.has(id));
    };
    if (this.mode === 'map') {
      this.worldEl.toggleClass('is-search-dim', searching);
      this.worldEl.toggleClass('is-focus', !!branch);
      this.nodesLayerEl.querySelectorAll<HTMLElement>('.om-node').forEach(mark);
      // 概要标签跟随其父节点的命中 / 聚焦状态
      this.summarySvgEl.querySelectorAll<SVGElement>('.om-summary-bracket[data-id]').forEach((p) => {
        const parent = this.summaryLayerEl.querySelector<HTMLElement>(`.om-summary[data-id="${p.dataset.id}"]`)?.dataset.parent;
        p.classList.toggle('in-branch', !!parent && !!branch && branch.has(parent));
      });
      this.summaryLayerEl.querySelectorAll<HTMLElement>('.om-summary').forEach((el) => {
        el.toggleClass('is-search-hit', hits.has(el.dataset.parent ?? ''));
        el.toggleClass('in-branch', !!branch && branch.has(el.dataset.parent ?? ''));
        el.toggleClass('is-ancestor', ancestors.has(el.dataset.parent ?? ''));
      });
      this.edgeSvgEl.querySelectorAll<SVGElement>('.om-edge[data-from]').forEach((p) => {
        p.classList.toggle('in-branch', !!branch && !!p.dataset.from && branch.has(p.dataset.from));
      });
    } else {
      this.outlineEl.toggleClass('is-search-dim', searching);
      this.outlineEl.toggleClass('is-focus', !!branch);
      this.outlineEl.querySelectorAll<HTMLElement>('.om-ol-row').forEach(mark);
      this.outlineEl.querySelectorAll<HTMLElement>('.om-ol-summary').forEach((el) => {
        el.toggleClass('is-search-hit', hits.has(el.dataset.parent ?? ''));
        el.toggleClass('in-branch', !!branch && branch.has(el.dataset.parent ?? ''));
        el.toggleClass('is-ancestor', ancestors.has(el.dataset.parent ?? ''));
      });
    }
  }

  private toggleMode(): void {
    this.setMode(this.mode === 'map' ? 'outline' : 'map');
  }

  /** 切到指定视图（导图 / 大纲按钮点击与命令面板共用），已经是该视图时不动 */
  private setMode(next: Mode): void {
    if (next === this.mode) return;
    // 编辑中切换视图：先提交/结束当前输入，避免丢字
    if (this.finishEdit) this.finishEdit(true);
    this.editingId = null;
    this.clearWidthGuide();
    this.mode = next;
    this.persistModeNow();
    this.renderCurrent();
    if (this.mode === 'map') {
      this.mapAreaEl?.focus();
    } else if (this.selectedId) {
      // 切入大纲后直接把焦点放到当前节点行，Tab/Enter 立刻可用
      this.focusOutlineNode(this.selectedId);
    }
  }

  // -------------------------------------------------------------------------
  // 渲染入口
  // -------------------------------------------------------------------------

  private renderCurrent(): void {
    this.applyThemeClass();
    if (this.loadError || this.mode !== 'map') this.closeStructurePanel();
    if (this.loadError) this.closeStylePanel();
    this.updateToolbar();
    if (this.loadError) {
      this.mapAreaEl.hide();
      this.outlineEl.hide();
      this.zoomDockEl.hide();
      this.hintEl.setText(this.loadError);
      this.hintEl.addClass('is-error');
      return;
    }
    this.hintEl.removeClass('is-error');
    this.hintEl.setText('');
    if (this.mode === 'map') {
      this.mapAreaEl.show();
      this.outlineEl.hide();
      this.zoomDockEl.show();
      this.renderMap();
    } else {
      this.mapAreaEl.hide();
      this.outlineEl.show();
      this.zoomDockEl.hide();
      this.pendingAnchorId = null;
      this.renderOutline();
    }
  }

  // -------------------------------------------------------------------------
  // 导图渲染
  // -------------------------------------------------------------------------

  private renderMap(): void {
    this.clearWidthGuide();
    this.nodesLayerEl.empty();
    this.edgeSvgEl.empty();
    this.sizes.clear();
    this.dropTargetId = null;
    this.dropTargetMode = null;
    if (!this.editingId) {
      this.worldEl.querySelectorAll('.om-node-input').forEach((n) => n.remove());
    }

    const nodeById = new Map<string, MindNode>();
    const collectNodes = (node: MindNode): void => {
      nodeById.set(node.id, node);
      for (const c of node.children) collectNodes(c);
    };
    collectNodes(this.doc.root);

    const flat = flattenVisible(this.doc);
    for (const f of flat) {
      const node = nodeById.get(f.id);
      if (!node) continue;
      const el = createNodeEl({
        id: f.id,
        text: node.text,
        isRoot: f.id === this.doc.root.id,
        hasChildren: f.hasChildren,
        collapsed: f.collapsed,
        depth: f.depth,
        hiddenCount: f.collapsed ? subtreeIds(node).size - 1 : undefined,
        done: node.done === true,
        icon: node.icon,
        bold: node.bold,
        italic: node.italic,
        underline: node.underline,
        highlight: node.highlight,
        width: node.width,
        note: !!node.note,
        link: !!node.link,
      });
      if (this.selectedIds.has(f.id)) el.addClass('is-selected');
      if (this.selectedId === f.id) el.addClass('is-primary');
      this.nodesLayerEl.appendChild(el);
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      this.sizes.set(f.id, {
        width: w > 0 ? w : 80,
        height: h > 0 ? h : 32,
      });
    }

    const prevBoxes = this.layout?.boxes ?? null;
    const layout = layoutTree(this.doc, (n: MindNode) => {
      return this.sizes.get(n.id) ?? { width: Math.max(60, n.text.length * 14 + 28), height: 32 };
    });
    this.layout = layout;

    // 折叠/展开会让整棵树重新居中排布，世界坐标整体漂移；
    // 补偿平移量，让「被操作的节点（或选中节点、根节点）」在屏幕上停在原地。
    const anchorId =
      this.pendingAnchorId ??
      (this.selectedId && layout.boxes.has(this.selectedId) ? this.selectedId : null) ??
      this.doc.root.id;
    this.pendingAnchorId = null;
    if (prevBoxes) {
      const prev = prevBoxes.get(anchorId);
      const now = layout.boxes.get(anchorId);
      if (prev && now) {
        this.tx -= (now.x - prev.x) * this.scale;
        this.ty -= (now.y - prev.y) * this.scale;
      }
    }

    // 绝对定位每个节点
    for (const box of layout.boxes.values()) {
      const el = this.nodesLayerEl.querySelector<HTMLElement>(
        `.om-node[data-id="${box.id}"]`,
      );
      if (!el) continue;
      el.setCssStyles({ left: `${box.x}px`, top: `${box.y}px` });
    }

    // 收起/展开按钮放到子节点分叉（共用干线）处
    this.positionCollapseButtons(layout);

    // 连线（SVG overflow visible，收起徽标的连接短线超出 layout 边界也能显示）
    this.edgeSvgEl.setAttribute('width', String(Math.ceil(layout.width)));
    this.edgeSvgEl.setAttribute('height', String(Math.ceil(layout.height)));
    this.edgeSvgEl.setAttribute('viewBox', `0 0 ${Math.ceil(layout.width)} ${Math.ceil(layout.height)}`);
    const childrenOf = new Map<string, Rect[]>();
    for (const edge of layout.edges) {
      const to = layout.boxes.get(edge.toId);
      if (!to) continue;
      const arr = childrenOf.get(edge.fromId);
      if (arr) arr.push(to);
      else childrenOf.set(edge.fromId, [to]);
    }
    for (const [fromId, kids] of childrenOf) {
      const from = layout.boxes.get(fromId);
      if (!from) continue;
      // 一个父节点的所有线段合成单条 path：共用干线只描一次边，
      // 拆成多条会把竖线重复叠加，看起来发粗、像重叠。
      createSvg('path', {
        cls: 'om-edge',
        attr: { d: buildEdgePaths(from, kids, this.doc.edgeStyle ?? 'elbow').join(' '), fill: 'none', 'data-from': fromId },
        parent: this.edgeSvgEl,
      });
    }
    this.renderSummaries(layout);
    this.applyHighlightState();

    // 布局刚变，必须同步生效，走下一帧会闪一下错位
    if (this.frameHandle !== null) {
      window.cancelAnimationFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.applyTransformNow();
    if (this.editingId) this.mountEditor(this.editingId);
  }

  /** 按当前结构把折叠按钮放到分叉点，并给节点打上方向类以摆放快捷插入控件 */
  private positionCollapseButtons(layout: LayoutResult): void {
    const structure: LayoutKind = this.doc.layout ?? 'right';
    const rootBox = layout.boxes.get(this.doc.root.id);
    const rootCenterX = rootBox ? rootBox.x + rootBox.width / 2 : 0;
    const childrenOf = new Map<string, LayoutResult['boxes'] extends Map<string, infer V> ? V[] : never>();
    for (const edge of layout.edges) {
      const to = layout.boxes.get(edge.toId);
      if (!to) continue;
      const arr = childrenOf.get(edge.fromId);
      if (arr) arr.push(to);
      else childrenOf.set(edge.fromId, [to]);
    }
    for (const box of layout.boxes.values()) {
      const el = this.nodesLayerEl.querySelector<HTMLElement>(
        `.om-node[data-id="${box.id}"]`,
      );
      if (!el) continue;
      let side: 'left' | 'right' | 'down' = 'right';
      if (structure === 'left') side = 'left';
      else if (structure === 'org') side = 'down';
      else if (structure === 'mindmap') {
        if (box.id !== this.doc.root.id) {
          const childBoxes = childrenOf.get(box.id) ?? [];
          if (childBoxes.length > 0) {
            const c = childBoxes[0];
            side = c.x + c.width / 2 < box.x + box.width / 2 ? 'left' : 'right';
          } else {
            side = box.x + box.width / 2 < rootCenterX - 0.5 ? 'left' : 'right';
          }
        }
      }
      for (const c of [
        'om-dir-left',
        'om-dir-right',
        'om-dir-down',
        'om-fork-left',
        'om-fork-right',
        'om-fork-down',
      ]) {
        el.classList.remove(c);
      }
      el.classList.add(`om-dir-${side}`, `om-fork-${side}`);
      const btn = el.querySelector<HTMLElement>('.om-collapse');
      if (!btn) continue;
      if (side === 'down') {
        btn.setCssStyles({
          right: 'auto',
          left: `${box.width / 2}px`,
          top: `${box.height + ORG_LEVEL_GAP / 2}px`,
        });
      } else if (side === 'left') {
        btn.setCssStyles({ right: 'auto', left: `${-22}px`, top: '' });
      } else {
        btn.setCssStyles({ right: 'auto', left: `${box.width + 22}px`, top: '' });
      }
      el.setCssProps({ '--om-bridge': '22px' });

      // 收起态：子节点被隐藏后布局里没有连线，父节点到数量徽标之间补一条短线，
      // 让数字和节点连在一起、不再像悬空在远处。
      if (el.classList.contains('is-collapsed')) {
        const cy = box.y + box.height / 2;
        let d: string;
        if (side === 'down') {
          const cx = box.x + box.width / 2;
          d = `M ${cx} ${box.y + box.height} V ${box.y + box.height + ORG_LEVEL_GAP / 2}`;
        } else if (side === 'left') {
          d = `M ${box.x} ${cy} H ${box.x - 22}`;
        } else {
          d = `M ${box.x + box.width} ${cy} H ${box.x + box.width + 22}`;
        }
        createSvg('path', {
          cls: 'om-edge',
          attr: { d, fill: 'none' },
          parent: this.edgeSvgEl,
        });
      }
    }
  }

  /** 立即写入 transform（用于布局刚变、必须同步生效的场合） */
  private applyTransformNow(): void {
    // 平移取整到像素，避免半像素偏移让文字边缘发虚
    const tx = Math.round(this.tx * 100) / 100;
    const ty = Math.round(this.ty * 100) / 100;
    this.worldEl.setCssStyles({ transform: `translate(${tx}px, ${ty}px) scale(${this.scale})` });
    if (this.zoomLabelEl) this.zoomLabelEl.setText(`${Math.round(this.scale * 100)}%`);
  }

  /**
   * 合并到下一帧写入 transform。
   * 触控板捏合每秒可产生上百个 wheel 事件，逐个同步写 style 会反复触发布局与重绘，
   * 表现为缩放发涩、跟手性差。
   */
  private applyTransform(): void {
    if (this.frameHandle !== null) return;
    this.frameHandle = window.requestAnimationFrame(() => {
      this.frameHandle = null;
      this.applyTransformNow();
    });
  }

  private static readonly MIN_ZOOM = 0.1;
  private static readonly MAX_ZOOM = 3;

  /** 以视口中心为锚点缩放到指定比例 */
  private setZoom(next: number): void {
    const area = this.mapAreaEl.getBoundingClientRect();
    const px = area.width / 2;
    const py = area.height / 2;
    const wx = (px - this.tx) / this.scale;
    const wy = (py - this.ty) / this.scale;
    this.scale = Math.max(MindFileView.MIN_ZOOM, Math.min(MindFileView.MAX_ZOOM, next));
    this.tx = px - wx * this.scale;
    this.ty = py - wy * this.scale;
    this.zoomTouched = true;
    this.applyTransform();
    this.schedulePersistZoom();
  }

  zoomBy(factor: number): void {
    if (!this.layout) return;
    this.setZoom(this.scale * factor);
  }

  resetZoom(): void {
    if (!this.layout) return;
    this.setZoom(1);
  }

  private fitView(persist = true): void {
    if (!this.layout) return;
    const area = this.mapAreaEl.getBoundingClientRect();
    if (area.width === 0 || area.height === 0) return;
    // 左上角悬浮工具栏留出避让空间，适配后导图不会被图标胶囊压住
    const padLeft = 70;
    const pad = 40;
    const availW = Math.max(1, area.width - padLeft - pad);
    const availH = Math.max(1, area.height - pad * 2);
    const sx = availW / Math.max(1, this.layout.width);
    const sy = availH / Math.max(1, this.layout.height);
    this.scale = Math.max(0.15, Math.min(1.2, Math.min(sx, sy)));
    this.tx = padLeft + (availW - this.layout.width * this.scale) / 2;
    this.ty = (area.height - this.layout.height * this.scale) / 2;
    if (persist) {
      this.zoomTouched = true;
      this.schedulePersistZoom();
    }
    this.applyTransform();
  }

  /** 恢复上次缩放比例：保持比例，把整张图居中到视口 */
  private applyCenteredZoom(scale: number): void {
    if (!this.layout) return;
    const area = this.mapAreaEl.getBoundingClientRect();
    if (area.width === 0 || area.height === 0) return;
    this.scale = Math.max(MindFileView.MIN_ZOOM, Math.min(MindFileView.MAX_ZOOM, scale));
    // 与 fitView 一致：左侧留出悬浮胶囊的避让空间后再居中
    const padLeft = 70;
    const availW = Math.max(1, area.width - padLeft);
    this.tx = padLeft + (availW - this.layout.width * this.scale) / 2;
    this.ty = (area.height - this.layout.height * this.scale) / 2;
    this.applyTransformNow();
  }

  private zoomStorageKey(path: string): string {
    return `obsidian-mind:zoom:${path}`;
  }

  private readZoomForPath(path: string): number | null {
    try {
      const key = this.zoomStorageKey(path);
      const raw: unknown = this.app.loadLocalStorage(key);
      if (raw === null || raw === undefined) return null;
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(n) || n <= 0) return null;
      return Math.max(MindFileView.MIN_ZOOM, Math.min(MindFileView.MAX_ZOOM, n));
    } catch {
      return null;
    }
  }

  private readSavedZoom(): number | null {
    const path = this.file?.path;
    return path ? this.readZoomForPath(path) : null;
  }

  private persistZoomNow(): void {
    if (!this.zoomTouched || !this.loadedOnce) return;
    const path = this.file?.path;
    if (!path) return;
    try {
      const key = this.zoomStorageKey(path);
      this.app.saveLocalStorage(key, this.scale);
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }

  private schedulePersistZoom(): void {
    if (!this.zoomTouched || !this.loadedOnce) return;
    this.clearZoomSaveTimer();
    this.zoomSaveTimer = window.setTimeout(() => {
      this.zoomSaveTimer = null;
      this.persistZoomNow();
    }, 300);
  }

  private clearZoomSaveTimer(): void {
    if (this.zoomSaveTimer !== null) {
      window.clearTimeout(this.zoomSaveTimer);
      this.zoomSaveTimer = null;
    }
  }

  private clearResizeTimer(): void {
    if (this.resizeTimer !== null) {
      window.clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
  }

  /** 文件被重命名时迁移缩放记录 */
  private moveSavedZoom(oldPath: string, newPath: string): void {
    if (oldPath === newPath) return;
    try {
      const raw: unknown = this.app.loadLocalStorage(this.zoomStorageKey(oldPath));
      if (raw === null || raw === undefined) return;
      this.app.saveLocalStorage(this.zoomStorageKey(newPath), raw);
      this.app.saveLocalStorage(this.zoomStorageKey(oldPath), null);
    } catch {
      /* 忽略 */
    }
  }

  private modeStorageKey(path: string): string {
    return `obsidian-mind:mode:${path}`;
  }

  private readSavedMode(): Mode | null {
    const path = this.file?.path;
    if (!path) return null;
    try {
      const key = this.modeStorageKey(path);
      const raw: unknown = this.app.loadLocalStorage(key);
      return raw === 'outline' || raw === 'map' ? raw : null;
    } catch {
      return null;
    }
  }

  private persistModeNow(): void {
    const path = this.file?.path;
    if (!path || !this.loadedOnce) return;
    try {
      const key = this.modeStorageKey(path);
      this.app.saveLocalStorage(key, this.mode);
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }

  /** 文件被重命名时迁移视图模式记录 */
  private moveSavedMode(oldPath: string, newPath: string): void {
    if (oldPath === newPath) return;
    try {
      const raw: unknown = this.app.loadLocalStorage(this.modeStorageKey(oldPath));
      if (raw === null || raw === undefined) return;
      this.app.saveLocalStorage(this.modeStorageKey(newPath), raw);
      this.app.saveLocalStorage(this.modeStorageKey(oldPath), null);
    } catch {
      /* 忽略 */
    }
  }

  // -------------------------------------------------------------------------
  // 大纲渲染
  // -------------------------------------------------------------------------

  private renderOutline(): void {
    const prevScrollTop = this.outlineEl.scrollTop;
    this.outlineEl.empty();
    const rows = flattenVisible(this.doc);
    // 概要行要等被覆盖的最后一个子节点的整棵子树画完再显示：按「挂在哪个节点行之后」建表
    const summaryAfter = new Map<string, { parentId: string; id: string; text: string }[]>();
    const allRows = flattenAll(this.doc);
    const indexOf = new Map(allRows.map((r, i) => [r.id, i]));
    for (const parent of allRows) {
      const node = findNode(this.doc.root, parent.id);
      if (!node?.summaries?.length) continue;
      for (const sm of effectiveSummaries(node)) {
        const range = summaryRange(node, sm);
        const start = range ? indexOf.get(node.children[range.to].id) : undefined;
        if (start === undefined) continue;
        let end = start;
        while (end + 1 < allRows.length && allRows[end + 1].depth > allRows[start].depth) end += 1;
        if (!allRows[start].hasChildren) {
          // 可见行列表里可能不含折叠隐藏的子树，按可见行重新定位
          const vis = rows.findIndex((r) => r.id === allRows[end].id);
          if (vis < 0) continue;
        }
        const key = allRows[end].id;
        const list = summaryAfter.get(key) ?? [];
        list.push({ parentId: node.id, id: sm.id, text: sm.text });
        summaryAfter.set(key, list);
      }
    }
    for (const f of rows) {
      const row = this.outlineEl.createDiv({ cls: 'om-ol-row' });
      row.dataset.id = f.id;
      row.setCssStyles({ paddingLeft: `${8 + f.depth * OUTLINE_INDENT}px` });
      if (this.selectedIds.has(f.id)) row.addClass('is-selected');

      // 祖先列竖线（每层一条，与祖先圆点中心精确对齐）
      for (let a = 0; a < f.depth; a += 1) {
        const guide = row.createDiv({ cls: 'om-ol-guide' });
        guide.setCssStyles({ left: `${OUTLINE_GUIDE_X + a * OUTLINE_INDENT}px` });
      }

      if (f.hasChildren) {
        // 折叠三角固定放在圆点左侧这一列：展开态悬浮/聚焦行时出现，收起态常显
        const caret = row.createEl('button', {
          cls: `om-ol-caret${f.collapsed ? ' is-collapsed' : ' is-expanded'}`,
          attr: {
            type: 'button',
            'aria-label': f.collapsed ? t('展开', 'Expand') : t('折叠', 'Collapse'),
            title: f.collapsed ? t('展开', 'Expand') : t('折叠', 'Collapse'),
          },
        });
        const g = createSvg('svg', {
          attr: { viewBox: '0 0 24 24' },
          parent: caret,
        });
        createSvg('path', {
          attr: {
            d: 'M9 6l6 6-6 6',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': '2',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          },
          parent: g,
        });
      } else {
        row.createSpan({ cls: 'om-ol-caret-slot' });
      }

      // 可点击圆点：展开态点击打开操作菜单；收起态圆点带一圈光晕，点击展开
      const bullet = row.createEl('button', {
        cls: `om-ol-bullet${f.collapsed ? ' is-collapsed' : ''}`,
        attr: {
          type: 'button',
          title: f.collapsed ? t('展开', 'Expand') : t('点击：更多操作', 'Click: more actions'),
          'aria-label': f.collapsed ? t('展开', 'Expand') : t('更多操作', 'More actions'),
        },
      });
      bullet.createSpan({ cls: 'om-ol-bullet-dot' });

      if (f.icon) {
        const iconSvg = createNodeIconElement(f.icon);
        if (iconSvg) {
          const iconWrap = row.createSpan({ cls: 'om-ol-icon' });
          iconWrap.appendChild(iconSvg);
        }
      }

      const text = row.createDiv({ cls: 'om-ol-text' });
      if (f.bold) text.addClass('is-bold');
      if (f.italic) text.addClass('is-italic');
      if (f.underline) text.addClass('is-underline');
      if (f.done) text.addClass('is-done');
      if (f.highlight) text.addClass(`om-hl-${f.highlight}`);
      text.contentEditable = 'true';
      text.dataset.id = f.id;
      text.spellcheck = false;
      text.setText(f.text.length === 0 ? '' : f.text);
      if (f.link) {
        const mark = row.createEl('button', {
          cls: 'om-ol-link',
          attr: { type: 'button', title: t('打开链接', 'Open link'), 'aria-label': t('链接', 'Link') },
        });
        mark.appendChild(icon('link', 'om-note-ic'));
      }
      if (f.note) {
        const mark = row.createEl('button', {
          cls: 'om-ol-note',
          attr: { type: 'button', title: t('查看备注', 'View note'), 'aria-label': t('备注', 'Note') },
        });
        mark.appendChild(icon('note', 'om-note-ic'));
      }
      // 概要：显示在被覆盖的最后一个子节点的整棵子树之后（见上面的 summaryAfter）
      for (const sm of summaryAfter.get(f.id) ?? []) {
        const sr = this.outlineEl.createDiv({ cls: 'om-ol-summary' });
        sr.dataset.parent = sm.parentId;
        sr.dataset.id = sm.id;
        sr.setCssStyles({ paddingLeft: `${8 + (f.depth + 1) * OUTLINE_INDENT}px` });
        sr.createSpan({ cls: 'om-ol-summary-bracket', text: '⟿' });
        sr.createSpan({ cls: 'om-ol-summary-text', text: sm.text });
      }
    }
    this.applyHighlightState();
    this.outlineEl.scrollTop = prevScrollTop;
  }

  private onOutlineInput(e: Event): void {
    const el = e.target as HTMLElement;
    if (!el.classList?.contains('om-ol-text')) return;
    const id = el.dataset.id;
    if (!id) return;
    const text = el.textContent ?? '';
    if (this.selectedId !== id) this.setSelected(id);
    const next = updateText(this.doc, id, text);
    if (next !== this.doc) {
      // 新建节点后的首次输入：与建节点合并成一步撤销
      const mergeUndo = this.mergeUndoId === id;
      if (mergeUndo) this.mergeUndoId = null;
      this.commit(next, { coalesce: `ol:${id}`, render: false, skipUndoPush: mergeUndo });
    }
  }

  private onOutlineKeydown(e: KeyboardEvent): void {
    if (e.isComposing) return; // 输入法组合中，不拦截
    const el = e.target as HTMLElement;
    if (!el.classList?.contains('om-ol-text')) return;
    const id = el.dataset.id;
    if (!id) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      const focusId =
        this.selectedId && findNode(this.doc.root, this.selectedId) ? this.selectedId : this.doc.root.id;
      this.focusOutlineNode(focusId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.redo();
      const focusId =
        this.selectedId && findNode(this.doc.root, this.selectedId) ? this.selectedId : this.doc.root.id;
      this.focusOutlineNode(focusId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      e.stopPropagation();
      this.selectAllOutlineContent();
      return;
    }
    if (mod && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      this.setSelected(id);
      this.openIconPicker();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      this.focusOutlineNode(id, true);
      return;
    }
    if (e.key === 'F3') {
      e.preventDefault();
      this.toggleDoneAction([id]);
      this.focusOutlineNode(id);
      return;
    }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      this.outlineCommitRow(id);
      const next = moveSibling(this.doc, id, e.key === 'ArrowUp' ? -1 : 1);
      if (next !== this.doc) {
        this.commit(next);
        this.focusOutlineNode(id);
      }
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !mod) {
      // 光标在首行按 ↑ / 末行按 ↓ 时跨行移动焦点（与导图方向键导航一致）
      const down = e.key === 'ArrowDown';
      if (this.outlineCaretAtEdge(el, down ? 'last' : 'first')) {
        const flat = flattenVisible(this.doc);
        const idx = flat.findIndex((f) => f.id === id);
        const target = flat[idx + (down ? 1 : -1)];
        if (target) {
          e.preventDefault();
          this.focusOutlineNode(target.id, false, down);
          return;
        }
      }
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.outlineCommitRow(id);
      const res = addSibling(this.doc, id, '');
      if (res.nodeId) {
        this.commit(res.doc);
        this.mergeUndoId = res.nodeId;
        this.focusOutlineNode(res.nodeId);
      } else if (id === this.doc.root.id) {
        // 根节点没有同级：Enter 退化为加子节点
        const child = addChild(this.doc, id, '');
        if (child.nodeId) {
          this.commit(child.doc);
          this.mergeUndoId = child.nodeId;
          this.focusOutlineNode(child.nodeId);
        }
      }
    } else if (e.key === 'Tab') {
      // 大纲视图遵循标准大纲器：Tab = 缩进为上一个兄弟的子节点，Shift+Tab = 取消缩进
      // （不再用 Tab 新建子节点，避免误触改坏结构）
      e.preventDefault();
      this.outlineCommitRow(id);
      const next = e.shiftKey ? outdentNode(this.doc, id) : indentNode(this.doc, id);
      if (next !== this.doc) {
        this.commit(next);
        this.focusOutlineNode(id);
      }
    } else if (mod && (e.key === ']' || e.key === '}')) {
      e.preventDefault();
      this.outlineCommitRow(id);
      const next = indentNode(this.doc, id);
      if (next !== this.doc) {
        this.commit(next);
        this.focusOutlineNode(id);
      }
    } else if (mod && (e.key === '[' || e.key === '{')) {
      e.preventDefault();
      this.outlineCommitRow(id);
      const next = outdentNode(this.doc, id);
      if (next !== this.doc) {
        this.commit(next);
        this.focusOutlineNode(id);
      }
    } else if (e.key === 'Backspace' && (el.textContent ?? '') === '') {
      e.preventDefault();
      if (this.doc.root.id === id) return;
      const parent = findParent(this.doc.root, id);
      let prevSiblingId: string | null = null;
      if (parent) {
        const idx = parent.children.findIndex((c) => c.id === id);
        if (idx > 0) prevSiblingId = parent.children[idx - 1].id;
      }
      const res = removeNode(this.doc, id);
      if (res.removed) {
        this.commit(res.doc);
        this.focusOutlineNode(prevSiblingId ?? parent?.id ?? this.doc.root.id);
      }
    }
  }

  /** 大纲视图全选：跨行选中所有可见节点文字（含概要），而不是只选当前 contenteditable 行 */
  private selectAllOutlineContent(): void {
    const items = Array.from(
      this.outlineEl.querySelectorAll<HTMLElement>('.om-ol-text, .om-ol-summary-text'),
    );
    if (items.length === 0) return;
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    const first = items[0];
    const last = items[items.length - 1];
    range.setStart(first, 0);
    range.setEnd(last, last.childNodes.length);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /** 光标是否在该行文字的首行（first）或末行（last） */
  private outlineCaretAtEdge(el: HTMLElement, edge: 'first' | 'last'): boolean {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    if (!range.collapsed || !el.contains(range.startContainer)) return false;
    const contentRange = document.createRange();
    contentRange.selectNodeContents(el);
    const lineRects = Array.from(contentRange.getClientRects()).filter((r) => r.height > 0);
    let firstTop: number;
    let lastBottom: number;
    if (lineRects.length === 0) {
      const box = el.getBoundingClientRect();
      firstTop = box.top;
      lastBottom = box.bottom;
    } else {
      firstTop = Math.min(...lineRects.map((r) => r.top));
      lastBottom = Math.max(...lineRects.map((r) => r.bottom));
    }
    const caret = range.getBoundingClientRect();
    if (caret.width === 0 && caret.height === 0 && caret.top === 0) return true;
    const caretMid = caret.top + caret.height / 2;
    if (edge === 'first') return caretMid <= firstTop + 6;
    return caretMid >= lastBottom - 6;
  }

  private outlineCommitRow(id: string): void {
    const el = this.outlineEl.querySelector<HTMLElement>(
      `.om-ol-text[data-id="${id}"]`,
    );
    if (!el) return;
    const text = el.textContent ?? '';
    const next = updateText(this.doc, id, text);
    if (next !== this.doc) this.commit(next, { render: false });
  }

  private focusOutlineNode(id: string, selectAll = false, toStart = false): void {
    window.setTimeout(() => {
      const el = this.outlineEl.querySelector<HTMLElement>(
        `.om-ol-text[data-id="${id}"]`,
      );
      if (!el) return;
      el.focus();
      el.scrollIntoView({ block: 'nearest' });
      const range = document.createRange();
      if (selectAll) {
        range.selectNodeContents(el);
      } else {
        range.selectNodeContents(el);
        range.collapse(toStart);
      }
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      this.setSelected(id);
    }, 0);
  }

  // -------------------------------------------------------------------------
  // 选择 / 编辑
  // -------------------------------------------------------------------------

  private setSelected(id: string | null): void {
    this.applySelection(id ? new Set([id]) : new Set(), id);
  }

  private toggleSelected(id: string): void {
    const ids = new Set(this.selectedIds);
    let primary = this.selectedId;
    if (ids.has(id)) {
      ids.delete(id);
      if (primary === id) primary = ids.values().next().value ?? null;
    } else {
      ids.add(id);
      primary = id;
    }
    this.applySelection(ids, primary);
  }

  private applySelection(
    ids: Set<string>,
    primary: string | null,
    opts: { ensureVisible?: boolean } = {},
  ): void {
    this.selectedIds = ids;
    this.selectedId = primary;
    // 聚焦状态下点到分支外的节点：改为聚焦那个节点（根节点 / 取消选中则退出聚焦）
    if (this.focusId) {
      const branch = findNode(this.doc.root, this.focusId);
      if (!branch || !primary) this.exitFocus();
      else if (!subtreeIds(branch).has(primary)) {
        if (primary === this.doc.root.id) this.exitFocus();
        else this.focusId = primary;
      }
    }
    this.refreshSelectionClasses();
    this.applyHighlightState();
    this.updateToolbar();
    if (primary && opts.ensureVisible !== false) this.ensureVisible(primary);
  }

  private refreshSelectionClasses(): void {
    if (this.mode === 'map') {
      this.nodesLayerEl.querySelectorAll('.om-node.is-selected').forEach((n) => {
        n.removeClass('is-selected');
      });
      this.nodesLayerEl.querySelectorAll('.om-node.is-primary').forEach((n) => {
        n.removeClass('is-primary');
      });
      this.selectedIds.forEach((id) => {
        const el = this.nodesLayerEl.querySelector<HTMLElement>(
          `.om-node[data-id="${id}"]`,
        );
        el?.addClass('is-selected');
        if (id === this.selectedId) el?.addClass('is-primary');
      });
    } else {
      this.outlineEl.querySelectorAll('.om-ol-row.is-selected').forEach((n) => {
        n.removeClass('is-selected');
      });
      this.selectedIds.forEach((id) => {
        const row = this.outlineEl.querySelector<HTMLElement>(
          `.om-ol-row[data-id="${id}"]`,
        );
        row?.addClass('is-selected');
      });
    }
  }

  private pruneHiddenSelection(): void {
    const vis = new Set(flattenVisible(this.doc).map((f) => f.id));
    const ids = this.selectionIds().filter((id) => vis.has(id));
    if (ids.length === 0) {
      this.applySelection(new Set([this.doc.root.id]), this.doc.root.id);
      return;
    }
    const primary =
      this.selectedId && vis.has(this.selectedId) ? this.selectedId : ids[0];
    this.applySelection(new Set(ids), primary);
  }

  private ensureVisible(id: string): void {
    if (this.mode !== 'map' || !this.layout) return;
    const box = this.layout.boxes.get(id);
    if (!box) return;
    const area = this.mapAreaEl.getBoundingClientRect();
    if (area.width === 0) return;
    const left = this.tx + box.x * this.scale;
    const top = this.ty + box.y * this.scale;
    const right = left + box.width * this.scale;
    const bottom = top + box.height * this.scale;
    const pad = 48;
    const padLeft = 68; // 左上角悬浮胶囊的避让宽度
    let dx = 0;
    let dy = 0;
    if (left < padLeft) dx = padLeft - left;
    else if (right > area.width - pad) dx = area.width - pad - right;
    if (top < pad) dy = pad - top;
    else if (bottom > area.height - pad) dy = area.height - pad - bottom;
    if (dx !== 0 || dy !== 0) {
      this.tx += dx;
      this.ty += dy;
      this.applyTransform();
    }
  }

  private startEdit(id: string, caret?: number): void {
    if (this.finishEdit) this.finishEdit(true);
    if (!findNode(this.doc.root, id)) return;
    this.selectedId = id;
    this.selectedIds = new Set([id]);
    this.editingId = id;
    this.editCaret = caret ?? null;
    this.mapAreaEl.classList.add('om-editing');
    this.renderMap();
  }

  private mountEditor(id: string): void {
    const box = this.layout?.boxes.get(id);
    const node = findNode(this.doc.root, id);
    if (!box || !node) return;
    // 防止重复挂载编辑框
    this.worldEl.querySelectorAll('.om-node-input').forEach((n) => n.remove());
    // 用多行 textarea 而不是单行 input：长内容在编辑中就能正常折行、随输入实时变宽变高，不被裁切
    const input = createEl('textarea', { cls: 'om-node-input' });
    input.value = node.text;
    input.rows = 1;
    input.wrap = 'soft';
    input.spellcheck = false;

    // 与节点正文对齐排版（字号/字重/行高/内边距），图标与备注/链接按节点占位从内边距预留，
    // 编辑框起点与节点等宽、文字起点一致，输入时再按文字宽度实时伸缩。
    const nodeEl = this.nodesLayerEl.querySelector<HTMLElement>(`.om-node[data-id="${id}"]`);
    const bodyEl = nodeEl?.querySelector<HTMLElement>('.om-node-body') ?? null;
    const bodyStyle = bodyEl ? getComputedStyle(bodyEl) : null;
    const px = (v: string | undefined): number => {
      const n = parseFloat(v ?? '');
      return Number.isFinite(n) ? n : 0;
    };
    // 图标 / 备注 / 链接在节点里实际占的横向空间（优先按已渲染 DOM 实测，拿不到时退回常量）
    const gapX = bodyStyle ? px(bodyStyle.columnGap) : 6;
    const iconEl = bodyEl?.querySelector<HTMLElement>('.om-node-icon') ?? null;
    const markEls = bodyEl ? Array.from(bodyEl.querySelectorAll<HTMLElement>('.om-note, .om-link')) : [];
    const iconReserve = iconEl
      ? iconEl.offsetWidth + gapX
      : node.icon
        ? NODE_ICON_SIZE + NODE_ICON_GAP
        : 0;
    const markReserve = markEls.length
      ? markEls.reduce((sum, el) => sum + el.offsetWidth + px(getComputedStyle(el).marginLeft) + gapX, 0)
      : (node.note ? NOTE_SIZE + NOTE_GAP : 0) + (node.link ? NOTE_SIZE + NOTE_GAP : 0);
    const basePadTop = bodyStyle ? px(bodyStyle.paddingTop) : 8;
    const basePadBottom = bodyStyle ? px(bodyStyle.paddingBottom) : 8;
    const basePadLeft = bodyStyle ? px(bodyStyle.paddingLeft) : 14;
    const basePadRight = bodyStyle ? px(bodyStyle.paddingRight) : 14;
    const padLeft = basePadLeft + iconReserve;
    const padRight = basePadRight + markReserve;
    // 编辑框左右边框各 1px（见 .om-node-input）
    const EDITOR_BORDER_X = 2;
    const chromeWidth = padLeft + padRight + EDITOR_BORDER_X;
    const fixedWidth = node.width && node.width > 0 ? node.width : undefined;

    const initialStyles: Record<string, string> = {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${Math.max(box.width, 80)}px`,
      height: `${box.height}px`,
      padding: `${basePadTop}px ${padRight}px ${basePadBottom}px ${padLeft}px`,
    };
    if (bodyStyle) {
      initialStyles.fontSize = bodyStyle.fontSize;
      initialStyles.fontWeight = bodyStyle.fontWeight;
      initialStyles.fontStyle = bodyStyle.fontStyle;
      initialStyles.fontFamily = bodyStyle.fontFamily;
      initialStyles.lineHeight = bodyStyle.lineHeight;
    }
    input.setCssStyles(initialStyles);

    // 按当前输入文字计算编辑框尺寸：自适应节点随文字变宽，到折行上限后只增高；手动固定宽度节点只增高
    const fit = (): void => {
      const cs = getComputedStyle(input);
      const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      let textWidth = 0;
      for (const line of input.value.split('\n')) {
        textWidth = Math.max(textWidth, measureTextWidth(line, font));
      }
      const maxTextWidth = fixedWidth ?? Math.max(MIN_NODE_WIDTH, autoTextMaxWidth(window.innerWidth) - iconReserve);
      const width = editorBoxWidth(textWidth, chromeWidth, fixedWidth, MIN_NODE_WIDTH, maxTextWidth);
      input.setCssStyles({ width: `${width}px`, height: 'auto' });
      input.setCssStyles({ height: `${Math.ceil(Math.max(box.height, input.scrollHeight + EDITOR_BORDER_X))}px` });
    };

    let done = false;
    const cleanup = (): void => {
      input.removeEventListener('keydown', onKey);
      input.removeEventListener('blur', onBlur);
      input.removeEventListener('input', fit);
    };
    const finish = (commitValue: boolean): void => {
      if (done) return;
      done = true;
      if (this.finishEdit === finish) this.finishEdit = null;
      const value = input.value;
      const mergeUndo = this.mergeUndoId === id;
      if (mergeUndo) this.mergeUndoId = null;
      this.editingId = null;
      this.mapAreaEl.classList.remove('om-editing');
      cleanup();
      input.remove();
      if (commitValue) {
        const next = updateText(this.doc, id, value);
        if (next !== this.doc) this.commit(next, { skipUndoPush: mergeUndo });
      } else {
        this.renderMap();
      }
      this.mapAreaEl.focus();
    };
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.isComposing) return; // 输入法组合中，Enter/Esc 交给输入法
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(false);
      }
    };
    const onBlur = (): void => finish(true);
    input.addEventListener('keydown', onKey);
    input.addEventListener('blur', onBlur);
    input.addEventListener('input', fit);
    this.finishEdit = finish;

    this.worldEl.appendChild(input);
    // 入 DOM 后按实际字体与文字宽度定一次尺寸（向上取整，避免与节点取整误差导致一进入编辑就折行）
    fit();

    const len = input.value.length;
    const pos = this.editCaret === null ? len : Math.max(0, Math.min(this.editCaret, len));
    this.editCaret = null;
    const focusInput = (): void => {
      if (done || !input.isConnected) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(pos, pos);
      if (document.activeElement !== input) {
        // 兜底：若焦点仍被别处抢走，下一帧与宏任务各再试一次
        window.requestAnimationFrame(() => {
          if (!done && input.isConnected && document.activeElement !== input) {
            input.focus({ preventScroll: true });
            input.setSelectionRange(pos, pos);
          }
        });
      }
    };
    // 立即聚焦一次，再在双击事件余波结束后补一次
    focusInput();
    window.setTimeout(focusInput, 0);
  }

  private caretOffsetAt(el: HTMLElement | null, x: number, y: number): number | null {
    if (!el) return null;
    const d = el.ownerDocument;
    const anyDoc = d as unknown as {
      caretRangeFromPoint?: (cx: number, cy: number) => Range | null;
      caretPositionFromPoint?: (cx: number, cy: number) => { offsetNode: Node; offset: number } | null;
    };
    let range: Range | null = null;
    if (typeof anyDoc.caretRangeFromPoint === 'function') {
      range = anyDoc.caretRangeFromPoint(x, y);
    } else if (typeof anyDoc.caretPositionFromPoint === 'function') {
      const pos = anyDoc.caretPositionFromPoint(x, y);
      if (pos) {
        range = d.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || !el.contains(range.startContainer)) return null;
    const pre = d.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    return pre.toString().length;
  }

  // -------------------------------------------------------------------------
  // 交互：指针
  // -------------------------------------------------------------------------

  /** 除被调宽节点外，其他可见节点的实测宽度（吸附对齐的参考宽度） */
  private otherNodeWidths(excludeId: string): number[] {
    const out: number[] = [];
    if (!this.layout) return out;
    for (const box of this.layout.boxes.values()) {
      if (box.id !== excludeId) out.push(box.width);
    }
    return out;
  }

  /** 调宽吸附命中的参考宽度：在当前节点右边缘画竖向参考线（同列同宽节点一并覆盖），未吸附则清掉 */
  private showWidthGuide(id: string, snappedTo: number | null): void {
    this.clearWidthGuide();
    if (snappedTo === null || this.mode !== 'map' || !this.layout) return;
    const box = this.layout.boxes.get(id);
    if (!box) return;
    const sameCol = [...this.layout.boxes.values()].filter(
      (b) =>
        (b.id === id || Math.abs(b.width - snappedTo) <= 0.5) &&
        Math.abs(b.x - box.x) <= 0.5,
    );
    const span = sameCol.length > 0 ? sameCol : [box];
    const top = Math.min(...span.map((b) => b.y)) - 14;
    const bottom = Math.max(...span.map((b) => b.y + b.height)) + 14;
    const el = this.nodesLayerEl.createDiv({ cls: 'om-width-guide' });
    el.setCssStyles({
      left: `${Math.round((box.x + snappedTo) * 100) / 100}px`,
      top: `${Math.round(top * 100) / 100}px`,
      height: `${Math.round((bottom - top) * 100) / 100}px`,
    });
    this.widthGuideEl = el;
  }

  private clearWidthGuide(): void {
    this.widthGuideEl?.remove();
    this.widthGuideEl = null;
  }

  private onPointerDown(e: PointerEvent): void {
    const target = e.target as HTMLElement;
    // 节点右下角宽度手柄：进入拖拽调宽（不进入选中/拖动改层级；拖动超过阈值才捕获指针，保住双击复位）
    const resizeHandle = target.closest<HTMLElement>('.om-node-resize');
    if (resizeHandle && e.button === 0) {
      const el = resizeHandle.closest<HTMLElement>('.om-node');
      const id = el?.dataset.id;
      if (id) {
        e.preventDefault();
        e.stopPropagation();
        // 先量当前宽度：finishEdit 重绘会替换节点 DOM，脱挂后的 offsetWidth 为 0
        const startWidth = el?.offsetWidth || 120;
        if (this.editingId && this.finishEdit) this.finishEdit(true);
        // 只选中不 ensureVisible：否则贴近视口边缘的节点会被平移，双击手柄时第二次点击就落空了
        if (!(this.selectedId === id && this.selectedIds.size === 1 && this.selectedIds.has(id))) {
          this.applySelection(new Set([id]), id, { ensureVisible: false });
        }
        this.mapAreaEl.focus();
        this.lastCommitToken = '';
        this.mergeUndoId = null;
        this.interaction = {
          kind: 'resize',
          id,
          startX: e.clientX,
          startWidth,
          moved: false,
        };
      }
      return;
    }
    // 点在编辑框内：交给输入框处理
    if (
      target.closest('.om-node-input') ||
      target.closest('.om-quick') ||
      target.closest('.om-note') ||
      target.closest('.om-link') ||
      target.closest('.om-summary') ||
      target.closest('.om-link') ||
      target.closest('.om-fork-hit')
    ) {
      return;
    }
    // 编辑中点了别处：先提交当前编辑，再继续选择/平移
    if (this.editingId && this.finishEdit) this.finishEdit(true);
    // 右键不进入拖拽/选中流程，交给 contextmenu 处理（否则 pointer capture 会让菜单拿不到节点）
    if (e.button === 2) {
      this.lastDownId = null;
      this.lastDownTime = 0;
      return;
    }
    if (target.closest('.om-collapse')) return;

    const nodeEl = target.closest<HTMLElement>('.om-node');
    const nodeId = nodeEl?.dataset.id ?? null;
    const multiMod = e.shiftKey || e.metaKey || e.ctrlKey;

    if (nodeId && !multiMod && e.button === 0) {
      const now = performance.now();
      const isDouble =
        this.lastDownId === nodeId &&
        now - this.lastDownTime < 500 &&
        Math.hypot(e.clientX - this.lastDownX, e.clientY - this.lastDownY) < 8;
      this.lastDownId = nodeId;
      this.lastDownTime = now;
      this.lastDownX = e.clientX;
      this.lastDownY = e.clientY;
      if (isDouble) {
        const textEl = nodeEl?.querySelector('.om-node-text') as HTMLElement | null;
        const caret = this.caretOffsetAt(textEl, e.clientX, e.clientY);
        this.lastDownId = null;
        this.lastDownTime = 0;
        e.preventDefault();
        this.startEdit(nodeId, caret ?? undefined);
        return;
      }
    } else {
      this.lastDownId = null;
      this.lastDownTime = 0;
    }

    this.mapAreaEl.focus();

    if (nodeId) {
      if (multiMod) {
        // Shift/Cmd/Ctrl 点选：加入或移除多选，不触发拖动
        this.toggleSelected(nodeId);
        return;
      }
      this.setSelected(nodeId);
      this.interaction = {
        kind: 'node',
        id: nodeId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
      return;
    }

    // 空白区域：中键拖动 = 平移；左键拖动 = 框选
    if (e.button === 1) {
      this.mapAreaEl.setPointerCapture(e.pointerId);
      this.interaction = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        startTx: this.tx,
        startTy: this.ty,
      };
      return;
    }
    if (e.button !== 0) return;
    const base = multiMod ? new Set(this.selectedIds) : new Set<string>();
    if (!multiMod) this.applySelection(new Set(), null);
    this.mapAreaEl.setPointerCapture(e.pointerId);
    this.startMarquee(e.clientX, e.clientY, base);
  }

  private startMarquee(x: number, y: number, base: Set<string>): void {
    this.interaction = { kind: 'marquee', startX: x, startY: y, base };
    this.removeMarquee();
    const el = this.mapAreaEl.createDiv({ cls: 'om-marquee' });
    el.hide();
    this.marqueeEl = el;
  }

  private removeMarquee(): void {
    this.marqueeEl?.remove();
    this.marqueeEl = null;
  }

  private updateMarquee(clientX: number, clientY: number): void {
    const it = this.interaction;
    if (!it || it.kind !== 'marquee') return;
    const area = this.mapAreaEl.getBoundingClientRect();
    const left = Math.min(it.startX, clientX) - area.left;
    const top = Math.min(it.startY, clientY) - area.top;
    const width = Math.abs(clientX - it.startX);
    const height = Math.abs(clientY - it.startY);
    const el = this.marqueeEl;
    if (el) {
      el.show();
      el.setCssStyles({
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
    }
    const rect = {
      left: Math.min(it.startX, clientX),
      top: Math.min(it.startY, clientY),
      right: Math.max(it.startX, clientX),
      bottom: Math.max(it.startY, clientY),
    };
    const want = new Set(it.base);
    this.nodesLayerEl.querySelectorAll('.om-node').forEach((n) => {
      const id = (n as HTMLElement).dataset.id;
      if (!id) return;
      const r = n.getBoundingClientRect();
      const hit = !(
        r.right < rect.left ||
        r.left > rect.right ||
        r.bottom < rect.top ||
        r.top > rect.bottom
      );
      if (hit) want.add(id);
      if (want.has(id)) n.addClass('is-selected');
      else n.removeClass('is-selected');
    });
    this.selectedIds = want;
    if (want.size === 0) {
      this.selectedId = null;
    } else if (!this.selectedId || !want.has(this.selectedId)) {
      this.selectedId = want.values().next().value ?? null;
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const it = this.interaction;
    if (!it) return;
    if (it.kind === 'pan') {
      this.tx = it.startTx + (e.clientX - it.startX);
      this.ty = it.startTy + (e.clientY - it.startY);
      this.applyTransform();
    } else if (it.kind === 'marquee') {
      this.updateMarquee(e.clientX, e.clientY);
    } else if (it.kind === 'resize') {
      const dx = e.clientX - it.startX;
      if (!it.moved) {
        if (Math.abs(dx) < 3) return;
        it.moved = true;
        try {
          this.mapAreaEl.setPointerCapture(e.pointerId);
        } catch {
          /* 指针可能已失效 */
        }
      }
      const raw = it.startWidth + dx / this.scale;
      const snap = snapNodeWidth(raw, this.otherNodeWidths(it.id));
      const next = setNodeWidth(this.doc, it.id, snap.width);
      if (next !== this.doc) this.commit(next, { coalesce: `rs:${it.id}` });
      this.showWidthGuide(it.id, snap.snappedTo);
    } else {
      const dx = e.clientX - it.startX;
      const dy = e.clientY - it.startY;
      if (!it.moved && Math.hypot(dx, dy) > 4) {
        it.moved = true;
        // 只有在真正拖动后才捕获指针，普通点击/双击目标保持为节点本身
        try {
          this.mapAreaEl.setPointerCapture(e.pointerId);
        } catch {
          /* 指针可能已失效 */
        }
        const el = this.nodesLayerEl.querySelector<HTMLElement>(
          `.om-node[data-id="${it.id}"]`,
        );
        el?.addClass('is-dragging');
      }
      if (it.moved) this.updateDropTarget(it.id, e.clientX, e.clientY);
    }
  }

  /**
   * 统一计算拖动落点（拖动过程与松手共用，保证高亮与结果一致）：
   * 指针落在目标上缘带 → 插到目标之前；下缘带 → 插到目标之后；中间 → 成为目标子节点。
   * 根节点无兄弟只接受成为子节点；拖到自己或自己的子树内无效。
   */
  private resolveDropAt(
    dragId: string,
    clientX: number,
    clientY: number,
  ): { targetId: string; mode: DropPosition } | null {
    if (dragId === this.doc.root.id) return null;
    const moving = findNode(this.doc.root, dragId);
    if (!moving) return null;
    const subtree = subtreeIds(moving);
    // 组织结构图兄弟左右排（看 x）；其余结构兄弟上下排（看 y）
    const horizontal = (this.doc.layout ?? 'right') === 'org';
    const hit = document.elementFromPoint(clientX, clientY);
    const el = hit ? hit.closest<HTMLElement>('.om-node') : null;
    const targetId = el?.dataset.id;
    if (!el || !targetId) return this.resolveDropGap(subtree, clientX, clientY, horizontal);
    if (targetId === dragId || subtree.has(targetId)) return null;
    const rect = el.getBoundingClientRect();
    const targetNode = findNode(this.doc.root, targetId);
    const mode = resolveDropPosition(
      horizontal ? clientX - rect.left : clientY - rect.top,
      horizontal ? rect.width : rect.height,
      targetId === this.doc.root.id,
      (targetNode?.children.length ?? 0) === 0,
    );
    return { targetId, mode };
  }

  /**
   * 空白缝隙兜底：指针没落在节点上时，找同一列（或同一行）最近节点的间隙，
   * 落在它下方/右方 → 插到它后面，上方/左方 → 插到它前面。
   * 解决末级节点下方空白处无法「拖到它后面」的问题。
   */
  private resolveDropGap(
    subtree: Set<string>,
    clientX: number,
    clientY: number,
    horizontal: boolean,
  ): { targetId: string; mode: DropPosition } | null {
    let best: { targetId: string; mode: DropPosition; gap: number } | null = null;
    const maxGap = 28;
    for (const n of Array.from(this.nodesLayerEl.querySelectorAll<HTMLElement>('.om-node'))) {
      const id = n.dataset.id;
      if (!id || id === this.doc.root.id || subtree.has(id)) continue;
      const r = n.getBoundingClientRect();
      let gap: number;
      let mode: DropPosition;
      if (horizontal) {
        if (clientY < r.top - 4 || clientY > r.bottom + 4) continue;
        if (clientX > r.right) {
          gap = clientX - r.right;
          mode = 'after';
        } else if (clientX < r.left) {
          gap = r.left - clientX;
          mode = 'before';
        } else continue;
      } else {
        if (clientX < r.left - 8 || clientX > r.right + 8) continue;
        if (clientY > r.bottom) {
          gap = clientY - r.bottom;
          mode = 'after';
        } else if (clientY < r.top) {
          gap = r.top - clientY;
          mode = 'before';
        } else continue;
      }
      if (gap > maxGap) continue;
      if (!best || gap < best.gap) best = { targetId: id, mode, gap };
    }
    return best ? { targetId: best.targetId, mode: best.mode } : null;
  }

  private updateDropTarget(dragId: string, clientX: number, clientY: number): void {
    const drop = this.resolveDropAt(dragId, clientX, clientY);
    const id = drop?.targetId ?? null;
    const mode = drop?.mode ?? null;
    if (id === this.dropTargetId && mode === this.dropTargetMode) return;
    this.clearDropTarget();
    if (id && mode) {
      const el = this.nodesLayerEl.querySelector<HTMLElement>(
        `.om-node[data-id="${id}"]`,
      );
      if (!el) return;
      this.dropTargetId = id;
      this.dropTargetMode = mode;
      el.addClass(mode === 'child' ? 'is-drop-child' : `is-drop-${mode}`);
    }
  }

  private clearDropTarget(): void {
    if (!this.dropTargetId) return;
    const el = this.nodesLayerEl.querySelector<HTMLElement>(
      `.om-node[data-id="${this.dropTargetId}"]`,
    );
    el?.removeClass('is-drop-child');
    el?.removeClass('is-drop-before');
    el?.removeClass('is-drop-after');
    this.dropTargetId = null;
    this.dropTargetMode = null;
  }

  private onPointerUp(e: PointerEvent): void {
    const it = this.interaction;
    this.interaction = null;
    try {
      this.mapAreaEl.releasePointerCapture(e.pointerId);
    } catch {
      /* 指针可能已释放 */
    }
    // 必须在清掉 .is-dragging / 插入线之前算落点：被拖节点仍 pointer-events:none，能命中原目标
    const drop = it?.kind === 'node' && it.moved ? this.resolveDropAt(it.id, e.clientX, e.clientY) : null;
    this.clearDropTarget();
    if (!it) return;
    if (it.kind === 'marquee') {
      this.removeMarquee();
      this.applySelection(this.selectedIds, this.selectedId);
      return;
    }
    if (it.kind === 'resize') {
      // 结束一次调宽：清掉对齐参考线，重置 coalesce，下一次拖拽单独算一步撤销
      this.clearWidthGuide();
      this.lastCommitToken = '';
      return;
    }
    if (it.kind === 'node') {
      const el = this.nodesLayerEl.querySelector<HTMLElement>(
        `.om-node[data-id="${it.id}"]`,
      );
      el?.removeClass('is-dragging');
      if (it.moved) this.performDrop(it.id, drop);
    }
  }

  // -------------------------------------------------------------------------
  // 右键菜单
  // -------------------------------------------------------------------------

  private onContextMenu(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    let nodeEl = t.closest<HTMLElement>('.om-node');
    if (!nodeEl?.dataset.id) {
      // 兜底：某些情况下事件 target 被重定向到画布，按坐标找回节点
      const hit = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      nodeEl = hit?.closest('.om-node') ?? null;
    }
    if (!nodeEl?.dataset.id) return; // 空白处不接管，保留 Obsidian 默认菜单
    e.preventDefault();
    e.stopPropagation();
    this.showNodeMenu(e, nodeEl.dataset.id);
  }

  private onOutlineContextMenu(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const row = t.closest<HTMLElement>('.om-ol-row');
    if (!row?.dataset.id) return; // 行外空白保留 Obsidian 默认菜单
    e.preventDefault();
    e.stopPropagation();
    this.showNodeMenu(e, row.dataset.id);
  }

  private showNodeMenu(e: MouseEvent, id: string): void {
    const node = findNode(this.doc.root, id);
    if (!node) return;

    // 右键未选中的节点时，先把它设为选中，菜单动作才不会作用到别处
    if (!this.selectedIds.has(id)) this.setSelected(id);

    const ids = this.selectionIds();
    const multi = ids.length > 1;
    const isRoot = id === this.doc.root.id;
    const allDone = ids.every((n) => findNode(this.doc.root, n)?.done === true);

    const menu = new Menu();

    if (!multi) {
      menu.addItem((item) =>
        item
          .setTitle(t('重命名', 'Rename'))
          .setIcon('pencil')
          .onClick(() => {
            if (this.mode === 'outline') this.focusOutlineNode(id, true);
            else this.startEdit(id);
          }),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('添加子节点', 'Add child'))
          .setIcon('plus')
          .onClick(() => {
            this.setSelected(id);
            this.addChildAction();
          }),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('设置图标…', 'Set icon…'))
          .setIcon('tag')
          .onClick(() => {
            this.setSelected(id);
            this.openIconPicker();
          }),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('添加同级节点', 'Add sibling'))
          .setIcon('list-plus')
          .setDisabled(isRoot)
          .onClick(() => {
            this.setSelected(id);
            this.addSiblingAction();
          }),
      );
      const sibParent = findParent(this.doc.root, id);
      const sibIdx = sibParent ? sibParent.children.findIndex((c) => c.id === id) : -1;
      menu.addItem((item) =>
        item
          .setTitle(t('上移一位', 'Move up'))
          .setIcon('arrow-up')
          .setDisabled(isRoot || sibIdx <= 0)
          .onClick(() => {
            this.setSelected(id);
            this.moveSiblingAction(-1);
          }),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('下移一位', 'Move down'))
          .setIcon('arrow-down')
          .setDisabled(
            isRoot || !sibParent || sibIdx < 0 || sibIdx >= sibParent.children.length - 1,
          )
          .onClick(() => {
            this.setSelected(id);
            this.moveSiblingAction(1);
          }),
      );
      menu.addSeparator();
    }

    menu.addItem((item) =>
      item
        .setTitle(allDone ? t('取消划线', 'Remove strikethrough') : t('划线', 'Strikethrough'))
        .setIcon('strikethrough')
        .onClick(() => this.toggleDoneAction(ids)),
    );

    if (!multi) {
      menu.addItem((item) =>
        item
          .setTitle(node.collapsed ? t('展开', 'Expand') : t('收起', 'Collapse'))
          .setIcon(node.collapsed ? 'chevrons-down-up' : 'chevrons-up-down')
          .setDisabled(node.children.length === 0)
          .onClick(() => this.collapseAction(id)),
      );
      menu.addItem((item) =>
        item
          .setTitle(node.note ? t('编辑备注', 'Edit note') : t('添加备注', 'Add note'))
          .setIcon('sticky-note')
          .onClick(() => this.openNoteEditor(id)),
      );
      if (node.note) {
        menu.addItem((item) =>
          item
            .setTitle(t('删除备注', 'Remove note'))
            .setIcon('sticky-note')
            .onClick(() => this.commit(setNote(this.doc, id, null))),
        );
      }
      menu.addItem((item) =>
        item
          .setTitle(node.link ? t('编辑链接…', 'Edit link…') : t('添加链接…', 'Add link…'))
          .setIcon('link')
          .onClick(() => this.openLinkEditor(id)),
      );
      if (node.link) {
        menu.addItem((item) =>
          item
            .setTitle(t('清除链接', 'Remove link'))
            .setIcon('unlink')
            .onClick(() => this.commit(setLink(this.doc, id, null))),
        );
      }
      menu.addItem((item) =>
        item
          .setTitle(t('复制节点链接', 'Copy node link'))
          .setIcon('link-2')
          .onClick(() => this.copyNodeLink(id)),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('复制分支为 Markdown', 'Copy branch as Markdown'))
          .setIcon('copy')
          .onClick(() => this.copyBranchMarkdown(id)),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('导出分支为 Markdown 文件…', 'Export branch as Markdown file…'))
          .setIcon('file-text')
          .onClick(() => this.exportBranchFile(id)),
      );
      menu.addSeparator();
      // 概要：多选同级节点覆盖选区；单选有 ≥2 个子节点时覆盖全部子节点
      const canSummary = this.summaryCandidate() !== null;
      menu.addItem((item) =>
        item
          .setTitle(
            multi
              ? t('为所选节点添加概要', 'Add summary for selection')
              : t('为子节点添加概要', 'Add summary for children'),
          )
          .setIcon('braces')
          .setDisabled(!canSummary)
          .onClick(() => this.addSummaryAction()),
      );
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle(t('聚焦此分支 (F4)', 'Focus this branch (F4)'))
          .setIcon('crosshair')
          .setDisabled(id === this.doc.root.id)
          .onClick(() => this.toggleFocus(id)),
      );
      menu.addSeparator();
      const parent = findParent(this.doc.root, id);
      const grand = parent ? findParent(this.doc.root, parent.id) : null;
      menu.addItem((item) =>
        item
          .setTitle(t('升级一级', 'Outdent'))
          .setIcon('outdent')
          .setDisabled(!grand)
          .onClick(() => this.outdentAction()),
      );
      menu.addItem((item) =>
        item
          .setTitle(t('降级为子节点', 'Indent'))
          .setIcon('indent')
          .onClick(() => this.indentAction()),
      );
      menu.addSeparator();
    }

    const deletable = ids.filter((n) => n !== this.doc.root.id);
    menu.addItem((item) =>
      item
        .setTitle(multi ? t(`删除 ${deletable.length} 个节点`, `Delete ${deletable.length} nodes`) : t('删除节点', 'Delete node'))
        .setIcon('trash')
        .setDisabled(deletable.length === 0)
        .onClick(() => this.deleteAction()),
    );

    if (e.clientX || e.clientY) {
      menu.showAtMouseEvent(e);
    } else {
      const r = (e.target as HTMLElement).getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom + 4 });
    }
  }

  private toggleDoneAction(ids: string[]): void {
    if (ids.length === 0) return;
    // 若全都已划掉，则整体取消；否则整体划掉
    const allDone = ids.every((id) => findNode(this.doc.root, id)?.done === true);
    const next = setDone(this.doc, ids, !allDone);
    if (next === this.doc) return;
    this.commit(next);
  }

  private performDrop(
    dragId: string,
    drop: { targetId: string; mode: DropPosition } | null,
  ): void {
    if (!drop) {
      this.renderMap();
      return;
    }
    const { targetId, mode } = drop;
    const next =
      mode === 'child'
        ? moveNode(this.doc, dragId, targetId, Number.MAX_SAFE_INTEGER)
        : mode === 'before'
          ? moveBeforeSibling(this.doc, dragId, targetId)
          : moveAfterSibling(this.doc, dragId, targetId);
    if (next !== this.doc) {
      this.commit(next);
      this.setSelected(dragId);
    } else {
      this.renderMap();
    }
  }

  /** 归一化 wheel 位移：触控板是像素模式，鼠标滚轮可能是「行」模式 */
  private static wheelPixels(e: WheelEvent): number {
    // deltaMode: 0=像素 1=行 2=页
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    return e.deltaY * unit;
  }

  private onWheel(e: WheelEvent): void {
    if (!this.layout) return;
    e.preventDefault();
    const zoomMod = e.ctrlKey || e.metaKey;
    if (!zoomMod) {
      // 默认：滚轮平移（触控板双指滑动），不做阻尼，保持 1:1 跟手
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      this.tx -= e.deltaX * unit;
      this.ty -= e.deltaY * unit;
      this.applyTransform();
      return;
    }

    // 缩放：围绕指针锚定。指数映射让触控板的小 delta 也能细腻缩放。
    const area = this.mapAreaEl.getBoundingClientRect();
    const px = e.clientX - area.left;
    const py = e.clientY - area.top;
    const delta = MindFileView.wheelPixels(e);
    // 捏合时触控板 delta 通常很小（1~10），用较大的灵敏度系数保持跟手
    const factor = Math.exp(-delta * 0.006);
    const newScale = Math.max(
      MindFileView.MIN_ZOOM,
      Math.min(MindFileView.MAX_ZOOM, this.scale * factor),
    );
    if (newScale === this.scale) return;
    const wx = (px - this.tx) / this.scale;
    const wy = (py - this.ty) / this.scale;
    this.scale = newScale;
    this.tx = px - wx * newScale;
    this.ty = py - wy * newScale;
    this.zoomTouched = true;
    this.applyTransform();
    this.schedulePersistZoom();
  }

  // -------------------------------------------------------------------------
  // 交互：键盘（导图）
  // -------------------------------------------------------------------------

  private onViewKeydown(e: KeyboardEvent): void {
    if (!this.mapAreaEl) return;
    if (e.isComposing) return;
    const tgt = e.target as HTMLElement | null;
    if (tgt && tgt.closest('.om-find')) return; // 查找框内按键由查找条自己处理
    const modKey = e.metaKey || e.ctrlKey;
    if (modKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      this.openFind();
      return;
    }
    if (e.key === 'F4') {
      e.preventDefault();
      this.toggleFocus();
      return;
    }
    if (e.key === 'Escape' && this.isFindOpen()) {
      e.preventDefault();
      this.closeFind();
      return;
    }
    if (e.key === 'Escape') {
      if (this.moreMenuEl?.isShown()) {
        e.preventDefault();
        this.closeMoreMenu();
        return;
      }
      if (this.isStylePanelOpen()) {
        e.preventDefault();
        this.closeStylePanel();
        return;
      }
      if (this.mode === 'map' && this.isStructurePanelOpen()) {
        e.preventDefault();
        this.closeStructurePanel();
        return;
      }
    }
    if (this.mode !== 'map') return;
    if (this.editingId) return;
    const t = e.target as HTMLElement | null;
    if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    this.onMapKeydown(e);
  }

  private onMapKeydown(e: KeyboardEvent): void {
    if (this.editingId) return;
    if (e.key === 'Escape' && this.moreMenuEl?.isShown()) {
      e.preventDefault();
      this.closeMoreMenu();
      return;
    }
    if (e.key === 'Escape' && this.isStructurePanelOpen()) {
      e.preventDefault();
      this.closeStructurePanel();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.redo();
      return;
    }
    if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      this.zoomBy(1.2);
      return;
    }
    if (mod && e.key === '-') {
      e.preventDefault();
      this.zoomBy(1 / 1.2);
      return;
    }
    if (mod && e.key === '0') {
      e.preventDefault();
      this.fitView();
      return;
    }
    if (mod && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      this.openIconPicker();
      return;
    }

    if (!this.selectedId) this.setSelected(this.doc.root.id);
    const id = this.selectedId;
    if (!id) return;

    // 聚焦分支时：Shift+↑/↓ 切到上一个 / 下一个同级分支
    if (this.focusId && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      this.switchFocusBranch(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }

    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      this.moveSiblingAction(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }

    if (mod && (e.key === ']' || e.key === '}')) {
      e.preventDefault();
      this.indentAction();
      return;
    }
    if (mod && (e.key === '[' || e.key === '{')) {
      e.preventDefault();
      this.outdentAction();
      return;
    }

    switch (e.key) {
      case 'Tab': {
        e.preventDefault();
        // 幕布语义：Tab 在选中节点下加子节点；Shift+Tab 把它提升一级
        if (e.shiftKey) this.outdentAction();
        else this.addChildAction();
        break;
      }
      case 'Enter': {
        e.preventDefault();
        this.addSiblingAction();
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        this.navRelative(-1);
        break;
      }
      case 'ArrowDown': {
        e.preventDefault();
        this.navRelative(1);
        break;
      }
      case 'ArrowLeft': {
        e.preventDefault();
        const p = findParent(this.doc.root, id);
        if (p) this.setSelected(p.id);
        break;
      }
      case 'ArrowRight': {
        e.preventDefault();
        const n = findNode(this.doc.root, id);
        if (n && n.children.length > 0 && !n.collapsed) {
          this.setSelected(n.children[0].id);
        } else if (n && n.collapsed && n.children.length > 0) {
          this.collapseAction(n.id);
        }
        break;
      }
      case 'F2': {
        e.preventDefault();
        this.startEdit(id);
        break;
      }
      case 'F3': {
        // 划掉 / 取消划掉（与右键「删除线」同一动作）
        e.preventDefault();
        this.toggleDoneAction(this.selectionIds());
        break;
      }
      case ' ': {
        e.preventDefault();
        if (this.selectedIds.size > 1) this.collapseSelectedAction();
        else this.collapseAction(id);
        break;
      }
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        this.deleteAction();
        break;
      }
      case 'Escape': {
        this.setSelected(null);
        break;
      }
      default: {
        // 直接打字即编辑：可打印字符
        if (e.key.length === 1 && !mod && !e.altKey) {
          e.preventDefault();
          this.startEdit(id);
          const input = this.worldEl.querySelector<HTMLInputElement>('.om-node-input');
          if (input) {
            input.value = e.key;
            input.setSelectionRange(1, 1);
          }
        }
      }
    }
  }

  private navRelative(delta: number): void {
    const flat = flattenVisible(this.doc);
    const idx = flat.findIndex((f) => f.id === this.selectedId);
    if (idx < 0) return;
    const next = flat[idx + delta];
    if (next) this.setSelected(next.id);
  }

  /** 给选中节点设置/移除前置图标（独立字段，非 emoji 文本）；多选可批量 */
  private openIconPicker(): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    const primary =
      this.selectedId && ids.includes(this.selectedId) ? this.selectedId : ids[0];
    const current = findNode(this.doc.root, primary)?.icon ?? null;
    const targets = this.styleTargetIds();
    new IconPickerModal(this.app, {
      current,
      count: targets.length,
      onPick: (icon) => {
        const next = setNodeIcon(this.doc, targets, icon);
        if (next !== this.doc) this.commit(next);
        if (this.mode === 'map') this.mapAreaEl.focus();
        else this.focusOutlineNode(primary);
      },
    }).open();
  }

  // -------------------------------------------------------------------------
  // 结构操作（供按钮与键盘复用）
  // -------------------------------------------------------------------------

  private addChildAction(): void {
    const id = this.selectedId;
    if (!id) return;
    const res = addChild(this.doc, id, '');
    if (!res.nodeId) return;
    this.commit(res.doc);
    this.setSelected(res.nodeId);
    this.mergeUndoId = res.nodeId;
    if (this.mode === 'outline') this.focusOutlineNode(res.nodeId);
    else this.startEdit(res.nodeId);
  }

  private addSiblingAction(before = false): void {
    const id = this.selectedId;
    if (!id) return;
    // 根节点没有同级：Enter 落到根节点上时退化为加子节点，而不是什么都不发生
    if (id === this.doc.root.id) {
      this.addChildAction();
      return;
    }
    const res = before ? addSiblingBefore(this.doc, id, '') : addSibling(this.doc, id, '');
    if (!res.nodeId) return;
    this.commit(res.doc);
    this.setSelected(res.nodeId);
    this.mergeUndoId = res.nodeId;
    if (this.mode === 'outline') this.focusOutlineNode(res.nodeId);
    else this.startEdit(res.nodeId);
  }

  private deleteAction(): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    if (ids.length === 1) {
      const id = ids[0];
      if (id === this.doc.root.id) return;
      const parent = findParent(this.doc.root, id);
      const res = removeNode(this.doc, id);
      if (!res.removed) return;
      this.commit(res.doc);
      this.setSelected(parent ? parent.id : this.doc.root.id);
      return;
    }
    const res = removeNodes(this.doc, ids);
    if (!res.removed) return;
    this.commit(res.doc);
    this.setSelected(null);
  }

  private indentAction(): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    let next = this.doc;
    // 逆序处理，避免前面的节点移动影响后面的同级判断
    for (const id of [...ids].reverse()) {
      if (id === next.root.id) continue;
      const moved = indentNode(next, id);
      if (moved !== next) next = moved;
    }
    if (next !== this.doc) {
      this.commit(next);
      this.applySelection(this.selectedIds, this.selectedId);
    }
  }

  private outdentAction(): void {
    const ids = this.selectionIds();
    if (ids.length === 0) return;
    let next = this.doc;
    for (const id of ids) {
      if (id === next.root.id) continue;
      const moved = outdentNode(next, id);
      if (moved !== next) next = moved;
    }
    if (next !== this.doc) {
      this.commit(next);
      this.applySelection(this.selectedIds, this.selectedId);
    }
  }

  private collapseAction(id: string): void {
    const next = toggleCollapse(this.doc, id);
    if (next === this.doc) return;
    this.pendingAnchorId = id;
    this.commit(next);
    this.pruneHiddenSelection();
  }

  private collapseSelectedAction(): void {
    const ids = this.selectionIds().filter((id) => {
      const n = findNode(this.doc.root, id);
      return !!n && n.children.length > 0;
    });
    if (ids.length === 0) {
      if (this.selectedId) this.collapseAction(this.selectedId);
      return;
    }
    const anyExpanded = ids.some((id) => {
      const n = findNode(this.doc.root, id);
      return !!n && !n.collapsed;
    });
    let next = this.doc;
    for (const id of ids) next = setCollapsed(next, id, anyExpanded);
    if (next === this.doc) return;
    this.pendingAnchorId = ids[0];
    this.commit(next);
    this.pruneHiddenSelection();
  }

  /** 一键整理层级：应用新的折叠状态，保持当前可见选中节点在屏幕上的位置不变 */
  private applyCollapseLevel(next: MindDoc): void {
    if (next === this.doc) return;
    const vis = new Set(flattenVisible(next).map((f) => f.id));
    this.pendingAnchorId = this.selectedId && vis.has(this.selectedId) ? this.selectedId : null;
    this.commit(next);
    this.pruneHiddenSelection();
  }

  private moveSiblingAction(delta: -1 | 1): void {
    const id = this.selectedId;
    if (!id) return;
    const next = moveSibling(this.doc, id, delta);
    if (next !== this.doc) {
      this.commit(next);
      this.setSelected(id);
    }
  }

  // -------------------------------------------------------------------------
  // 提交 / 保存 / 撤销
  // -------------------------------------------------------------------------

  private commit(
    next: MindDoc,
    opts: { coalesce?: string; render?: boolean; skipUndoPush?: boolean } = {},
  ): void {
    next = pruneSummaries(next);
    if (next === this.doc) return;
    const prevRootText = this.doc.root.text;
    // 同一编辑会话内（token 相同）的连续文本修改合并为一步撤销；
    // token 由结构操作、失焦、撤销/重做重置。
    const coalesce = !!opts.coalesce && opts.coalesce === this.lastCommitToken;
    if (!coalesce && !opts.skipUndoPush) {
      this.undoStack.push(this.doc);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    }
    this.lastCommitToken = opts.coalesce ?? '';
    this.redoStack = [];
    this.doc = next;
    this.dirty = true;
    this.scheduleSave();
    this.schedulePersistHistory();
    if (opts.render !== false) this.renderCurrent();
    if (next.root.text !== prevRootText) this.scheduleRootRename();
  }

  private clearRenameTimer(): void {
    if (this.renameTimer !== null) {
      window.clearTimeout(this.renameTimer);
      this.renameTimer = null;
    }
  }

  /** 根节点文字连续输入时防抖，停止编辑后再改名，避免逐字重命名文件 */
  private scheduleRootRename(): void {
    this.clearRenameTimer();
    this.renameTimer = window.setTimeout(() => {
      this.renameTimer = null;
      this.queueRootRename();
    }, 400);
  }

  private queueRootRename(): void {
    this.renameChain = this.renameChain
      .then(() => this.performRootRename())
      .catch((e) => {
        new Notice(t(`重命名文件失败：${e instanceof Error ? e.message : String(e)}`, `Rename failed: ${e instanceof Error ? e.message : String(e)}`));
      });
  }

  /** 卸载/关闭前把待执行的根节点改名落定，避免刚改完根节点就关标签页导致名字没同步 */
  private async settlePendingRename(): Promise<void> {
    if (this.renameTimer !== null) {
      this.clearRenameTimer();
      this.queueRootRename();
    }
    await this.renameChain;
  }

  private async performRootRename(): Promise<void> {
    if (!this.loadedOnce || !this.file) return;
    const seq = this.loadSeq;
    await this.flushSave();
    if (seq !== this.loadSeq || !this.file) return;
    await this.renameFileToRootText(seq);
  }

  /**
   * 根节点文字修改后，把当前 .mind 文件重命名为「根节点文字.mind」
   * （保留所在文件夹；同名冲突自动加序号；空/非法文件名不改）。
   */
  private async renameFileToRootText(seq: number): Promise<void> {
    if (seq !== this.loadSeq) return;
    const file = this.file;
    if (!file || !this.loadedOnce) return;
    const clean = [...sanitizeFileName(this.doc.root.text)].slice(0, 80).join('').trim();
    if (!clean) return;
    const folder = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
    let candidate = joinVaultPath(folder, clean);
    if (candidate.toLowerCase() === file.path.toLowerCase()) return;
    let n = 1;
    while (true) {
      const existing = this.app.vault.getAbstractFileByPath(candidate);
      if (!existing || existing.path.toLowerCase() === file.path.toLowerCase()) break;
      candidate = joinVaultPath(folder, `${clean} ${n}`);
      n += 1;
    }
    try {
      const oldPath = file.path;
      await this.app.fileManager.renameFile(file, candidate);
      if (seq !== this.loadSeq) return;
      const moved = this.app.vault.getAbstractFileByPath(candidate);
      if (moved instanceof TFile) this.file = moved;
      this.moveSavedZoom(oldPath, candidate);
      this.moveSavedMode(oldPath, candidate);
      this.moveUndoCache(oldPath, candidate);
    } catch (e) {
      new Notice(t(`重命名文件失败：${e instanceof Error ? e.message : String(e)}`, `Rename failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, SAVE_DELAY);
  }

  /** 写盘串行化；出错时保留 lastSavedText 旧值，下次还能重试同一份内容 */
  private flushSave(): Promise<void> {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saveChain = this.saveChain.then(() => this.writeDirtyOnce());
    return this.saveChain;
  }

  private async writeDirtyOnce(): Promise<void> {
    if (!this.dirty || !this.file || !this.loadedOnce) return;
    const file = this.file;
    const text = serializeMind(this.doc);
    if (text === this.lastSavedText) {
      this.dirty = false;
      return;
    }
    this.dirty = false;
    this.writing = true;
    try {
      await this.app.vault.modify(file, text);
      this.lastSavedText = text;
    } catch (e) {
      this.dirty = true;
      new Notice(t(`保存失败：${e instanceof Error ? e.message : String(e)}`, `Save failed: ${e instanceof Error ? e.message : String(e)}`));
    } finally {
      this.writing = false;
    }
  }

  private undo(): void {
    if (this.undoStack.length === 0) return;
    const prevRootText = this.doc.root.text;
    this.redoStack.push(this.doc);
    this.doc = this.undoStack.pop() as MindDoc;
    this.editingId = null;
    this.lastCommitToken = '';
    this.dirty = true;
    this.scheduleSave();
    this.schedulePersistHistory();
    this.ensureSelectionValid();
    this.renderCurrent();
    if (this.doc.root.text !== prevRootText) this.scheduleRootRename();
  }

  private redo(): void {
    if (this.redoStack.length === 0) return;
    const prevRootText = this.doc.root.text;
    this.undoStack.push(this.doc);
    this.doc = this.redoStack.pop() as MindDoc;
    this.editingId = null;
    this.lastCommitToken = '';
    this.dirty = true;
    this.scheduleSave();
    this.schedulePersistHistory();
    this.ensureSelectionValid();
    this.renderCurrent();
    if (this.doc.root.text !== prevRootText) this.scheduleRootRename();
  }

  private ensureSelectionValid(): void {
    if (this.focusId && !findNode(this.doc.root, this.focusId)) this.focusId = null;
    const valid = new Set(
      [...this.selectedIds].filter((id) => findNode(this.doc.root, id)),
    );
    if (valid.size === 0) {
      this.selectedId = this.doc.root.id;
      this.selectedIds = new Set([this.doc.root.id]);
      return;
    }
    this.selectedIds = valid;
    if (!this.selectedId || !valid.has(this.selectedId)) {
      this.selectedId = valid.values().next().value ?? null;
    }
  }

  handleExternalModify(): void {
    if (this.writing || !this.file) return;
    if (!this.loadedOnce) {
      if (this.loadError) void this.reloadFromDisk();
      return;
    }
    if (this.dirty || this.saveTimer) {
      void this.flushSave();
      return;
    }
    void this.reloadFromDisk();
  }

  private async reloadFromDisk(): Promise<void> {
    if (!this.file) return;
    let text: string;
    try {
      text = await this.app.vault.read(this.file);
    } catch {
      return;
    }
    if (text === this.lastSavedText) return;
    try {
      const parsed = parseMind(text);
      this.lastSavedText = text;
      this.doc = parsed.doc;
      this.loadError = null;
      this.loadedOnce = true;
      this.dirty = false;
      this.lastCommitToken = '';
      this.undoStack = [];
      this.redoStack = [];
      this.clearHistoryTimer();
      this.schedulePersistHistory();
      this.sizes.clear();
      this.ensureSelectionValid();
      this.renderCurrent();
    } catch (e) {
      new Notice(t(`外部修改无法解析：${e instanceof Error ? e.message : String(e)}`, `External change could not be parsed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  // -------------------------------------------------------------------------
  // 导出
  // -------------------------------------------------------------------------

  private readExportTheme(): Parameters<typeof buildExportSvg>[2] {
    const cs = getComputedStyle(this.contentEl);
    const v = (name: string, fallback: string): string =>
      cs.getPropertyValue(name).trim() || fallback;
    const baseSize = parseFloat(cs.fontSize) || 16;
    const rawLh = cs.lineHeight;
    let lineHeight = 1.6;
    if (rawLh.endsWith('px')) {
      const n = parseFloat(rawLh);
      if (Number.isFinite(n) && baseSize > 0) lineHeight = n / baseSize;
    } else if (rawLh !== 'normal') {
      const n = parseFloat(rawLh);
      if (Number.isFinite(n) && n > 0) lineHeight = n;
    }
    // cs.fontFamily 已是解析后的实际字体栈（custom property 会返回未解析的 var(...) 不能直接用）
    const fontFamily = cs.fontFamily && cs.fontFamily !== '' ? cs.fontFamily : undefined;
    return {
      background: v('--om-export-bg', '#ffffff'),
      edge: v('--om-export-edge', '#9aa0a6'),
      nodeFill: v('--om-export-node-bg', '#f1f2f4'),
      nodeStroke: v('--om-export-node-border', '#dfe1e5'),
      text: v('--om-export-text', '#222222'),
      rootFill: v('--om-export-root-bg', '#5b6cf5'),
      rootText: v('--om-export-root-text', '#ffffff'),
      accent: v('--om-accent', '#5b6cf5'),
      fontFamily,
      fontSize: baseSize * 0.9,
      rootFontSize: baseSize * 0.95,
      lineHeight,
    };
  }

  async exportImage(kind: 'png' | 'svg'): Promise<void> {
    if (this.loadError || !this.loadedOnce) {
      new Notice(t('没有可导出的导图', 'Nothing to export'));
      return;
    }
    const base = (this.file?.basename ?? 'mindmap').replace(/\.mind$/i, '');
    const theme = this.readExportTheme();
    const pad = 24;
    // 导出永远按展开态布局，不把折叠隐藏的子树丢掉
    const { layout, doc } = this.buildExpandedExportLayout();
    const svg = buildExportSvg(layout, doc, theme, pad);
    const width = Math.ceil(layout.width + pad * 2);
    const height = Math.ceil(layout.height + pad * 2);
    try {
      if (kind === 'svg') {
        downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${base}.svg`);
        new Notice(t('已导出 SVG', 'Exported SVG'));
      } else {
        const blob = await rasterizeSvgToPng(svg, width, height, theme.background, 2);
        downloadBlob(blob, `${base}.png`);
        new Notice(t('已导出 PNG', 'Exported PNG'));
      }
    } catch (e) {
      new Notice(t(`导出失败：${e instanceof Error ? e.message : String(e)}`, `Export failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  /** 导出用布局：克隆并清掉所有折叠标记，补测被折叠隐藏的节点尺寸 */
  private buildExpandedExportLayout(): { layout: LayoutResult; doc: MindDoc } {
    return measureExpandedLayout(this.doc);
  }

  // 供 main.ts 命令调用
  focusMap(): void {
    this.mapAreaEl?.focus();
  }

  publicToggleMode(): void {
    this.toggleMode();
  }

  publicToggleFocus(): void {
    this.toggleFocus();
  }

  publicExport(kind: 'png' | 'svg'): void {
    void this.exportImage(kind);
  }

  /** 命令面板入口：一键整理层级 */
  publicCollapseAll(): void {
    this.applyCollapseLevel(collapseAll(this.doc));
  }

  publicExpandAll(): void {
    this.applyCollapseLevel(expandAll(this.doc));
  }

  publicExpandToDepth(level: number): void {
    this.applyCollapseLevel(expandToDepth(this.doc, level));
  }

  /** 命令面板入口：复制当前选中节点（无选中用根节点）的分支为 Markdown */
  publicCopyBranch(): void {
    const id = this.selectedId && findNode(this.doc.root, this.selectedId) ? this.selectedId : this.doc.root.id;
    this.copyBranchMarkdown(id);
  }

  // -------------------------------------------------------------------------
  // 撤销历史持久化（插件目录 undo-cache/，每个文件一个缓存，原子写入）
  // -------------------------------------------------------------------------

  private historyDir(): string {
    const base = this.plugin.manifest.dir ?? `.obsidian/plugins/${this.plugin.manifest.id}`;
    return `${base}/undo-cache`;
  }

  private historyCacheFile(path: string): string {
    return `${this.historyDir()}/${undoCacheKey(path)}.json`;
  }

  private clearHistoryTimer(): void {
    if (this.historyTimer !== null) {
      window.clearTimeout(this.historyTimer);
      this.historyTimer = null;
    }
  }

  private schedulePersistHistory(): void {
    if (!this.loadedOnce || this.loadError || !this.file) return;
    this.clearHistoryTimer();
    this.historyTimer = window.setTimeout(() => {
      this.historyTimer = null;
      void this.persistUndoHistoryNow();
    }, 500);
  }

  /** 立即把当前 undo/redo 栈写入（或清理）缓存文件；按调用顺序串行 */
  private persistUndoHistoryNow(): Promise<void> {
    this.clearHistoryTimer();
    const path = this.file?.path;
    if (!path || !this.loadedOnce || this.loadError) return Promise.resolve();
    const encoded = encodeUndoCache(path, this.doc, this.undoStack, this.redoStack);
    this.historyChain = this.historyChain
      .then(() => this.writeUndoCacheFile(path, encoded))
      .catch(() => {
        /* 缓存写失败不影响编辑与保存 */
      });
    return this.historyChain;
  }

  private async writeUndoCacheFile(path: string, encoded: string | null): Promise<void> {
    const adapter = this.app.vault.adapter;
    const dir = this.historyDir();
    const file = this.historyCacheFile(path);
    try {
      if (encoded === null) {
        if (await adapter.exists(file)) await adapter.remove(file);
        return;
      }
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      const tmp = `${file}.tmp`;
      await adapter.write(tmp, encoded);
      try {
        await adapter.rename(tmp, file);
      } catch {
        await adapter.write(file, encoded);
        if (await adapter.exists(tmp)) await adapter.remove(tmp);
      }
    } catch {
      /* 忽略：只是撤销历史缓存，不能影响正文保存 */
    }
  }

  /** 重开文件时尝试恢复上次的撤销 / 重做栈（文档文本与缓存记录一致才恢复） */
  private async restoreUndoHistory(): Promise<void> {
    const file = this.file;
    if (!file || this.loadError || !this.loadedOnce) return;
    const path = file.path;
    const seq = this.loadSeq;
    try {
      const adapter = this.app.vault.adapter;
      const cacheFile = this.historyCacheFile(path);
      if (!(await adapter.exists(cacheFile))) return;
      const text = await adapter.read(cacheFile);
      if (seq !== this.loadSeq || this.loadError || !this.loadedOnce) return;
      if (this.dirty || this.undoStack.length > 0 || this.redoStack.length > 0) return;
      const decoded = decodeUndoCache(text, path, this.doc);
      if (!decoded) return;
      this.undoStack = decoded.undo;
      this.redoStack = decoded.redo;
      this.updateToolbar();
    } catch {
      /* 缓存损坏或不可读：当作没有历史 */
    }
  }

  /** 根节点改名导致文件路径变化时，把撤销缓存迁移到新路径对应的文件 */
  private moveUndoCache(oldPath: string, newPath: string): void {
    if (oldPath === newPath) return;
    const from = this.historyCacheFile(oldPath);
    const to = this.historyCacheFile(newPath);
    const dir = this.historyDir();
    this.historyChain = this.historyChain
      .then(async () => {
        try {
          const adapter = this.app.vault.adapter;
          if (!(await adapter.exists(from))) return;
          if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
          if (await adapter.exists(to)) await adapter.remove(to);
          await adapter.rename(from, to);
        } catch {
          /* 忽略 */
        }
      })
      .catch(() => {
        /* 忽略 */
      });
  }

  publicFit(): void {
    this.fitView();
  }

  /** 供外部格式导出读取当前内存中的文档（含未落盘的编辑） */
  publicDoc(): MindDoc {
    return this.doc;
  }
}
