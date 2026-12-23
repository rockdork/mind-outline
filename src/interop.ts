// 互操作适配层：外部通用格式 ↔ `.mind` 内部树。
// 纯函数，不依赖 Obsidian / DOM，可在 Node 测试里直接跑。
// 原则：`.mind` 是唯一权威源；外部格式只做一次性的导入 / 导出快照。
// 目前支持：Markdown 大纲（双向）、OPML（双向）、FreeMind .mm（双向）、Mermaid mindmap（只导出）。

import { MIND_FORMAT, MIND_VERSION, SUMMARY_MARK, createNode, effectiveSummaries, findNode, summaryRange } from './model.ts';
import type { MindDoc, MindNode, NodeSummary } from './model.ts';

export class InteropError extends Error {}

/** 导入中间树：只保留文本 + 删除线，结构转换完再映射成 MindDoc */
interface InNode {
  text: string;
  done?: boolean;
  /** 节点备注（纯文本） */
  note?: string;
  /** 跳转链接 */
  link?: string;
  /** 概要（按子节点下标区间，转成 MindNode 时再换成 id） */
  summaries?: { from: number; to: number; text: string }[];
  children: InNode[];
}

function toMindNode(n: InNode): MindNode {
  const node = createNode(n.text);
  if (n.done) node.done = true;
  if (n.note) node.note = n.note;
  if (n.link) node.link = n.link;
  node.children = n.children.map(toMindNode);
  if (n.summaries?.length) {
    const summaries = n.summaries
      .filter((sm) => node.children[sm.from] && node.children[sm.to])
      .map((sm) => ({
        id: createNode('').id,
        fromId: node.children[sm.from].id,
        toId: node.children[sm.to].id,
        text: sm.text,
      }));
    if (summaries.length) node.summaries = summaries;
  }
  return node;
}

/** 列表项文字是 `[文字](链接)` 时拆出链接 */
function splitMarkdownLink(text: string): { text: string; link: string } | null {
  const m = text.match(/^\[(.+)\]\(([^)\s]+)\)$/);
  if (!m) return null;
  return { text: m[1].trim(), link: m[2] };
}

function finish(top: InNode[]): MindDoc {
  if (top.length === 0) throw new InteropError('没有找到可导入的节点');
  const root: InNode =
    top.length === 1 ? top[0] : { text: '中心主题', children: top };
  return { format: MIND_FORMAT, version: MIND_VERSION, root: toMindNode(root) };
}

function plainText(text: string): string {
  return text.replace(/\r?\n/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Markdown 大纲
// ---------------------------------------------------------------------------

/** 导出：`# 根` + 缩进无序列表；划掉的节点写为 `- [x]`（任务框），其余为普通列表项 */
export function exportMarkdown(doc: MindDoc): string {
  const lines: string[] = [];
  const rootText = plainText(doc.root.text) || '中心主题';
  lines.push(`# ${rootText}`);

  const walk = (node: MindNode, depth: number): void => {
    const summaries = effectiveSummaries(node)
      .map((sm) => ({ sm, range: summaryRange(node, sm) }))
      .filter((x): x is { sm: NodeSummary; range: { from: number; to: number } } => x.range !== null);
    node.children.forEach((c, index) => {
      const indent = '  '.repeat(Math.max(0, depth - 1));
      const task = c.done === true ? '[x] ' : '';
      const text = plainText(c.text);
      // 带链接的节点写成 Markdown 链接，导入时还原
      lines.push(c.link ? `${indent}- ${task}[${text}](${c.link})` : `${indent}- ${task}${text}`);
      // 备注写成紧随其后的缩进引用块（一行一条），不会被当成子节点
      if (c.note) {
        for (const nl of c.note.split('\n')) lines.push(`${indent}  > ${nl}`);
      }
      walk(c, depth + 1);
      // 概要紧跟它覆盖的最后一个子节点之后，写在子节点同级，用标记前缀识别
      for (const x of summaries) {
        if (x.range.to === index) lines.push(`${indent}- ${SUMMARY_MARK} ${plainText(x.sm.text)}`);
      }
    });
  };
  walk(doc.root, 1);

  return `${lines.join('\n')}\n`;
}

/**
 * 导出单个分支为 Markdown：以选中节点为 `# 根`、下级为缩进列表，
 * 规则与整图导出完全一致（删除线、链接、备注、概要）。找不到节点返回 null。
 */
export function exportBranchMarkdown(doc: MindDoc, id: string): string | null {
  const node = findNode(doc.root, id);
  if (!node) return null;
  return exportMarkdown({ ...doc, root: node });
}

interface MdItem {
  level: number;
  text: string;
  done?: boolean;
  note?: string;
  link?: string;
  isSummary?: boolean;
}

const MD_QUOTE_RE = /^(\s*)>\s?(.*)$/;

const MD_HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const MD_BULLET_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;
const MD_TASK_RE = /^\[([ xX])\]\s*(.*)$/;

/** 导入：兼容「# 标题 + 嵌套列表」（本插件/markmap 风格）与纯多级标题、纯列表 */
export function importMarkdown(markdown: string): MindDoc {
  const raw = markdown.replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');

  // 跳过 frontmatter
  let start = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0) start = end + 1;
  }

  const items: MdItem[] = [];
  let inFence = false;
  let lastHeadingLevel = 0;

  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const h = line.match(MD_HEADING_RE);
    if (h) {
      const level = h[1].length;
      const text = h[2].trim();
      if (!text) continue;
      lastHeadingLevel = level;
      items.push({ level, text });
      continue;
    }

    // 引用块 → 上一项的备注（多行拼接）
    const q = line.match(MD_QUOTE_RE);
    if (q && items.length > 0) {
      const last = items[items.length - 1];
      const nl = q[2].trim();
      last.note = last.note ? `${last.note}\n${nl}` : nl;
      continue;
    }

    const b = line.match(MD_BULLET_RE);
    if (b) {
      const indent = b[1].replace(/\t/g, '  ').length;
      let text = b[2].trim();
      const isSummary = text.startsWith(SUMMARY_MARK);
      if (isSummary) text = text.slice(SUMMARY_MARK.length).trim();
      let done: boolean | undefined;
      const t = text.match(MD_TASK_RE);
      if (t) {
        text = t[2].trim();
        if (t[1] !== ' ') done = true;
      }
      const level = (lastHeadingLevel || 0) + 1 + Math.floor(indent / 2);
      const link = splitMarkdownLink(text);
      if (link) items.push({ level, text: link.text, link: link.link });
      else items.push({ level, text, done, isSummary });
      continue;
    }
  }

  if (items.length === 0) {
    throw new InteropError('没有找到 Markdown 标题或列表项');
  }

  // 按 level 建树：新项的 level 不大于栈顶时逐层弹出
  const top: InNode[] = [];
  const stack: { level: number; node: InNode }[] = [];
  for (const it of items) {
    while (stack.length > 0 && stack[stack.length - 1].level >= it.level) {
      stack.pop();
    }
    const parent = stack.length > 0 ? stack[stack.length - 1].node : null;
    // 概要行：挂到父节点上，覆盖从上一个概要之后到当前最后一个子节点
    if (it.isSummary) {
      if (parent && it.text && parent.children.length > 0) {
        const prev = parent.summaries ?? [];
        const from = prev.length ? prev[prev.length - 1].to + 1 : 0;
        const to = parent.children.length - 1;
        if (from <= to) {
          parent.summaries = [...prev, { from, to, text: it.text }];
        }
      }
      continue;
    }
    const node: InNode = {
      text: it.text,
      children: [],
    };
    if (it.done) node.done = true;
    if (it.note) node.note = it.note;
    if (it.link) node.link = it.link;
    if (stack.length === 0) {
      top.push(node);
    } else {
      parent!.children.push(node);
    }
    stack.push({ level: it.level, node });
  }

  return finish(top);
}

// ---------------------------------------------------------------------------
// 极简 XML 扫描（OPML / FreeMind 共用）
// ---------------------------------------------------------------------------

interface XmlTag {
  name: string;
  attrs: Record<string, string>;
  closing: boolean;
  selfClosing: boolean;
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, ent: string) => {
    switch (ent) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const code = ent.startsWith('#x')
          ? parseInt(ent.slice(2), 16)
          : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : `&${ent};`;
      }
    }
  });
}

function escapeXmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(s: string): string {
  return escapeXmlText(s).replace(/"/g, '&quot;').replace(/\r?\n/g, ' ');
}

const XML_ATTR_RE = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  XML_ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = XML_ATTR_RE.exec(raw)) !== null) {
    attrs[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function* scanTags(xml: string): Generator<XmlTag> {
  let i = 0;
  const len = xml.length;
  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) return;
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end < 0) return;
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) return;
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<?', lt) || xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      if (end < 0) return;
      i = end + 1;
      continue;
    }
    // 找标签结束的 '>'，跳过引号内的 '>'
    let j = lt + 1;
    let quote: string | null = null;
    while (j < len) {
      const ch = xml[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= len) return;
    const inner = xml.slice(lt + 1, j).trim();
    i = j + 1;
    if (!inner) continue;

    const closing = inner.startsWith('/');
    const body = closing ? inner.slice(1).trim() : inner;
    const selfClosing = !closing && body.endsWith('/');
    const core = selfClosing ? body.slice(0, -1).trim() : body;
    const nameMatch = core.match(/^([A-Za-z_:][\w:.-]*)/);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    const attrs = parseAttrs(core.slice(name.length));
    yield { name, attrs, closing, selfClosing };
  }
}

function attrCI(attrs: Record<string, string>, name: string): string | undefined {
  const want = name.toLowerCase();
  for (const k of Object.keys(attrs)) {
    if (k.toLowerCase() === want) return attrs[k];
  }
  return undefined;
}

/** 从 <outline>/<node> 流构建树（按嵌套关系） */
function readNested(
  xml: string,
  tagName: string,
  pickText: (attrs: Record<string, string>) => string,
  pickNote?: (attrs: Record<string, string>) => string,
  pickExtra?: (attrs: Record<string, string>) => { link?: string; summaries?: string },
): MindDoc {
  const want = tagName.toLowerCase();
  const top: InNode[] = [];
  const stack: InNode[] = [];
  for (const tag of scanTags(xml)) {
    if (tag.name.toLowerCase() !== want) continue;
    if (tag.closing) {
      stack.pop();
      continue;
    }
    // 备注保留换行（属性值里的 &#10; 已由实体解码还原；这里只统一换行符并去首尾空白）
    const note = pickNote
      ? pickNote(tag.attrs).replace(/&#10;/gi, '\n').replace(/\r\n?/g, '\n').trim()
      : '';
    const node: InNode = {
      text: plainText(pickText(tag.attrs)),
      children: [],
    };
    if (note) node.note = note;
    const extra = pickExtra?.(tag.attrs);
    if (extra?.link) node.link = extra.link;
    if (extra?.summaries) {
      // `_summary="起-止:文字|起-止:文字"`，下标按子节点顺序
      node.summaries = [];
      for (const part of extra.summaries.split('|')) {
        const m = part.match(/^(\d+)-(\d+):(.*)$/);
        if (m) node.summaries.push({ from: Number(m[1]), to: Number(m[2]), text: m[3] });
      }
      if (!node.summaries.length) delete node.summaries;
    }
    if (stack.length > 0) stack[stack.length - 1].children.push(node);
    else top.push(node);
    if (!tag.selfClosing) stack.push(node);
  }
  return finish(top);
}

// ---------------------------------------------------------------------------
// OPML
// ---------------------------------------------------------------------------

export function exportOpml(doc: MindDoc): string {
  const title = plainText(doc.root.text) || '中心主题';
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<opml version="2.0">');
  lines.push('  <head>');
  lines.push(`    <title>${escapeXmlText(title)}</title>`);
  lines.push('  </head>');
  lines.push('  <body>');

  const walk = (node: MindNode, depth: number): void => {
    const indent = '  '.repeat(depth);
    const text = escapeXmlAttr(plainText(node.text) || '');
    // 备注用 OPML 约定的 `_note` 属性（换行转 &#10;）
    const note = node.note
      ? ` _note="${escapeXmlText(node.note).replace(/"/g, '&quot;').replace(/\n/g, '&#10;')}"`
      : '';
    const link = node.link ? ` url="${escapeXmlAttr(node.link)}"` : '';
    // 概要用私有属性按子节点下标记录：`_summary="起-止:文字|…"`
    const sm = effectiveSummaries(node)
      .map((x) => ({ x, r: summaryRange(node, x) }))
      .filter((y): y is { x: NodeSummary; r: { from: number; to: number } } => y.r !== null)
      .map((y) => `${y.r.from}-${y.r.to}:${y.x.text}`)
      .join('|');
    const summary = sm ? ` _summary="${escapeXmlAttr(sm)}"` : '';
    if (node.children.length === 0) {
      lines.push(`${indent}<outline text="${text}"${note}${link}${summary}/>`);
      return;
    }
    lines.push(`${indent}<outline text="${text}"${note}${link}${summary}>`);
    for (const c of node.children) walk(c, depth + 1);
    lines.push(`${indent}</outline>`);
  };
  walk(doc.root, 2);

  lines.push('  </body>');
  lines.push('</opml>');
  return `${lines.join('\n')}\n`;
}

export function importOpml(opml: string): MindDoc {
  return readNested(
    opml,
    'outline',
    (attrs) => attrs.text ?? attrs._text ?? attrs.title ?? '',
    (attrs) => attrs._note ?? '',
    (attrs) => ({ link: attrs.url ?? undefined, summaries: attrs._summary ?? undefined }),
  );
}

// ---------------------------------------------------------------------------
// FreeMind .mm
// ---------------------------------------------------------------------------

export function exportFreeMind(doc: MindDoc): string {
  const lines: string[] = [];
  lines.push('<map version="1.0.1">');

  const walk = (node: MindNode, depth: number): void => {
    const indent = '  '.repeat(depth);
    const text = escapeXmlAttr(plainText(node.text) || '');
    const link = node.link ? ` LINK="${escapeXmlAttr(node.link)}"` : '';
    if (node.children.length === 0) {
      lines.push(`${indent}<node TEXT="${text}"${link}/>`);
      return;
    }
    lines.push(`${indent}<node TEXT="${text}"${link}>`);
    for (const c of node.children) walk(c, depth + 1);
    lines.push(`${indent}</node>`);
  };
  walk(doc.root, 1);

  lines.push('</map>');
  return `${lines.join('\n')}\n`;
}

export function importFreeMind(mm: string): MindDoc {
  return readNested(
    mm,
    'node',
    (attrs) => attrCI(attrs, 'TEXT') ?? '',
    undefined,
    (attrs) => ({ link: attrCI(attrs, 'LINK') ?? undefined }),
  );
}

// ---------------------------------------------------------------------------
// Mermaid mindmap（只导出）
// ---------------------------------------------------------------------------

/** Mermaid mindmap 对括号/引号等语法字符敏感，替换为全角以保持可读 */
function mermaidText(text: string): string {
  const clean = plainText(text);
  if (!clean) return '未命名';
  const mapped = clean
    .replace(/\(/g, '（')
    .replace(/\)/g, '）')
    .replace(/\[/g, '［')
    .replace(/\]/g, '］')
    .replace(/\{/g, '｛')
    .replace(/\}/g, '｝')
    .replace(/"/g, '＂');
  // 行首 :: 会被当作 class 语法
  return mapped.startsWith('::') ? `：${mapped.slice(1)}` : mapped;
}

export function exportMermaid(doc: MindDoc): string {
  const lines: string[] = ['mindmap'];
  const walk = (node: MindNode, depth: number): void => {
    lines.push(`${'  '.repeat(depth + 1)}${mermaidText(node.text)}`);
    for (const c of node.children) walk(c, depth + 1);
  };
  walk(doc.root, 0);
  return `${lines.join('\n')}\n`;
}
