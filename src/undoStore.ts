// 会话外撤销历史的持久化编解码（纯函数，不依赖 Obsidian / DOM）。
// 视图把 undo / redo 栈快照写到插件目录下的缓存文件（不碰 .mind 本身）；
// 重新打开同一文件时，仅当缓存记录的文档文本与当前一致才恢复历史，
// 避免拿旧历史去撤销已经被外部改过的内容。

import { parseMind, serializeMind, type MindDoc } from './model.ts';

export const UNDO_CACHE_FORMAT = 'obsidian-mind-undo' as const;
export const UNDO_CACHE_VERSION = 1 as const;
/** 每个栈最多持久化多少步（内存里仍是 MAX_UNDO） */
export const PERSIST_UNDO_MAX_ITEMS = 20;
/** 单个文件的撤销缓存上限（UTF-8 字节），超出时丢弃最旧的快照 */
export const PERSIST_UNDO_MAX_BYTES = 512 * 1024;

export interface UndoCachePayload {
  format: typeof UNDO_CACHE_FORMAT;
  version: typeof UNDO_CACHE_VERSION;
  path: string;
  /** 写入时文档的规范化序列化文本：重开时与当前文档比对，一致才恢复历史 */
  docText: string;
  /** 栈底 → 栈顶（旧 → 新） */
  undo: string[];
  /** 栈底 → 栈顶（远 → 近；栈顶是下一步要重做的状态） */
  redo: string[];
}

export interface DecodedUndo {
  undo: MindDoc[];
  redo: MindDoc[];
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** 文件路径 → 缓存文件名：两路 32 位 FNV-1a 拼成 16 位十六进制，稳定且只含安全字符 */
export function undoCacheKey(path: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < path.length; i += 1) {
    const c = path.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    h2 = ((h2 << 13) | (h2 >>> 19)) >>> 0;
  }
  return `u-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * 编码撤销缓存。两个栈都为空时返回 null（调用方据此删除缓存文件）。
 * 超出步数上限或字节上限时从最旧的一端丢弃快照（undo 丢最旧步骤，redo 丢最远的未来）。
 */
export function encodeUndoCache(
  path: string,
  doc: MindDoc,
  undo: MindDoc[],
  redo: MindDoc[],
  opts: { maxItems?: number; maxBytes?: number } = {},
): string | null {
  const maxItems = Math.max(0, opts.maxItems ?? PERSIST_UNDO_MAX_ITEMS);
  const maxBytes = Math.max(0, opts.maxBytes ?? PERSIST_UNDO_MAX_BYTES);
  const undoTexts = undo.slice(-maxItems).map((d) => serializeMind(d));
  const redoTexts = redo.slice(-maxItems).map((d) => serializeMind(d));
  if (undoTexts.length === 0 && redoTexts.length === 0) return null;

  const payload: UndoCachePayload = {
    format: UNDO_CACHE_FORMAT,
    version: UNDO_CACHE_VERSION,
    path,
    docText: serializeMind(doc),
    undo: undoTexts,
    redo: redoTexts,
  };
  let json = JSON.stringify(payload);
  while (byteLength(json) > maxBytes && (payload.undo.length > 0 || payload.redo.length > 0)) {
    // 优先丢较长或更旧的那一侧：undo 从头丢，redo 也从头丢（保留离现在更近的状态）
    if (payload.undo.length >= payload.redo.length) payload.undo.shift();
    else payload.redo.shift();
    json = JSON.stringify(payload);
  }
  if (payload.undo.length === 0 && payload.redo.length === 0) return null;
  return json;
}

/** 解码撤销缓存；格式不符、路径或文档文本对不上、快照损坏都返回 null（安全放弃，不抛错） */
export function decodeUndoCache(text: string, path: string, doc: MindDoc): DecodedUndo | null {
  if (!text) return null;
  if (byteLength(text) > PERSIST_UNDO_MAX_BYTES * 2) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (rec.format !== UNDO_CACHE_FORMAT || rec.version !== UNDO_CACHE_VERSION) return null;
  if (rec.path !== path) return null;
  if (rec.docText !== serializeMind(doc)) return null;

  const toDocs = (value: unknown): MindDoc[] | null => {
    if (!Array.isArray(value)) return null;
    if (value.some((v) => typeof v !== 'string')) return null;
    const texts = (value as string[]).slice(-PERSIST_UNDO_MAX_ITEMS);
    const docs: MindDoc[] = [];
    for (const t of texts) {
      try {
        docs.push(parseMind(t).doc);
      } catch {
        return null;
      }
    }
    return docs;
  };

  const undo = toDocs(rec.undo);
  const redo = toDocs(rec.redo);
  if (!undo || !redo) return null;
  return { undo, redo };
}