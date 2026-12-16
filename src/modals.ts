import { App, FuzzySuggestModal, TFile, normalizePath } from 'obsidian';

// ---------------------------------------------------------------------------
// 文件选择（导入外部格式时选择库内源文件）
// ---------------------------------------------------------------------------

export class FilePickModal extends FuzzySuggestModal<TFile> {
  private readonly files: TFile[];
  private readonly onPick: (file: TFile) => void;

  constructor(app: App, files: TFile[], placeholder: string, onPick: (file: TFile) => void) {
    super(app);
    this.files = files;
    this.onPick = onPick;
    this.setPlaceholder(placeholder);
  }

  getItems(): TFile[] {
    return this.files;
  }

  getItemText(item: TFile): string {
    return item.path;
  }

  onChooseItem(item: TFile): void {
    this.onPick(item);
  }
}

// ---------------------------------------------------------------------------
// 文件名与路径
// ---------------------------------------------------------------------------

export function sanitizeFileName(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\\/:*?"<>|#^[\]]/g, '')
    .replace(/^[\s.]+/, '')
    .replace(/[\s.]+$/, '')
    .trim();
}

export function ensureMindExtension(name: string): string {
  return /\.mind$/i.test(name) ? name : `${name}.mind`;
}

export function joinVaultPath(folder: string, name: string): string {
  const cleanFolder = folder.trim() ? normalizePath(folder.trim()) : '';
  const cleanName = ensureMindExtension(name.trim());
  return cleanFolder ? normalizePath(`${cleanFolder}/${cleanName}`) : cleanName;
}
