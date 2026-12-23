import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addChild,
  addSibling,
  addSummary,
  createDoc,
  findNode,
  setDone,
  setLink,
  setNote,
  toggleCollapse,
} from '../src/model.ts';
import type { MindDoc } from '../src/model.ts';
import {
  InteropError,
  exportBranchMarkdown,
  exportFreeMind,
  exportMarkdown,
  exportMermaid,
  exportOpml,
  importFreeMind,
  importMarkdown,
  importOpml,
} from '../src/interop.ts';

function sample(): MindDoc {
  let doc = createDoc('项目计划');
  const a = addChild(doc, doc.root.id, '设计 & 调研');
  doc = a.doc;
  const a1 = addChild(doc, a.nodeId, '用户 <访谈>');
  doc = a1.doc;
  const a2 = addSibling(doc, a1.nodeId, '竞品分析 (A/B)');
  doc = a2.doc;
  const b = addSibling(doc, a.nodeId, '开发');
  doc = b.doc;
  const b1 = addChild(doc, b.nodeId, '已完成项 ✅');
  doc = b1.doc;
  doc = setDone(doc, [b1.nodeId], true);
  // 折叠只是视图态，导出仍应包含子节点
  doc = toggleCollapse(doc, a.nodeId);
  return doc;
}

const shape = (doc: MindDoc) =>
  JSON.stringify(
    {
      text: doc.root.text,
      done: doc.root.done === true,
      children: doc.root.children.map((c) => ({
        text: c.text,
        done: c.done === true,
        children: c.children.map((g) => ({
          text: g.text,
          done: g.done === true,
          children: g.children.length,
        })),
      })),
    },
    null,
    2,
  );

const expectedShape = JSON.stringify(
  {
    text: '项目计划',
    done: false,
    children: [
      {
        text: '设计 & 调研',
        done: false,
        children: [
          { text: '用户 <访谈>', done: false, children: 0 },
          { text: '竞品分析 (A/B)', done: false, children: 0 },
        ],
      },
      {
        text: '开发',
        done: false,
        children: [{ text: '已完成项 ✅', done: true, children: 0 }],
      },
    ],
  },
  null,
  2,
);

test('Markdown 导出：标题 + 列表 + 任务框删除线', () => {
  const md = exportMarkdown(sample());
  const lines = md.trimEnd().split('\n');
  assert.equal(lines[0], '# 项目计划');
  assert.equal(lines[1], '- 设计 & 调研');
  assert.equal(lines[2], '  - 用户 <访谈>');
  assert.equal(lines[3], '  - 竞品分析 (A/B)');
  assert.equal(lines[4], '- 开发');
  assert.equal(lines[5], '  - [x] 已完成项 ✅');
});

test('Markdown 往返：结构、文字、删除线保留（折叠为视图态不保留）', () => {
  const doc = importMarkdown(exportMarkdown(sample()));
  assert.equal(shape(doc), expectedShape);
  assert.equal(findNode(doc.root, doc.root.id)?.collapsed, undefined);
});

test('备注互操作：Markdown 引用块与 OPML _note 双向保留', () => {
  let doc = createDoc('根');
  const a = addChild(doc, doc.root.id, 'A');
  doc = a.doc;
  const a1 = addChild(doc, a.nodeId, 'A1');
  doc = a1.doc;
  doc = setNote(doc, a.nodeId, '第一行\n第二行');
  doc = setNote(doc, a1.nodeId, '带 "引号" & <标签>');
  const md = exportMarkdown(doc);
  assert.ok(md.includes('- A\n  > 第一行\n  > 第二行\n  - A1'));
  const back = importMarkdown(md);
  assert.equal(findNode(back.root, ...(() => { const ids = back.root.children.map((c) => c.id); return [ids[0]] as [string] })())!.note, '第一行\n第二行');
  assert.equal(back.root.children[0].children[0].note, '带 "引号" & <标签>');
  const opml = exportOpml(doc);
  assert.ok(opml.includes('_note="第一行&#10;第二行"'));
  const fromOpml = importOpml(opml);
  assert.equal(fromOpml.root.children[0].note, '第一行\n第二行');
  assert.equal(fromOpml.root.children[0].children[0].note, '带 "引号" & <标签>');
});

test('Markdown 导入：多级标题、纯列表、frontmatter、代码块', () => {
  const md = [
    '---',
    'title: ignore',
    '---',
    '# 根',
    '## 子一',
    '### 孙',
    '## 子二',
    '',
    '```md',
    '# 代码块里的不算',
    '- 也不算',
    '```',
  ].join('\n');
  const doc = importMarkdown(md);
  assert.equal(doc.root.text, '根');
  assert.deepEqual(
    doc.root.children.map((c) => c.text),
    ['子一', '子二'],
  );
  assert.equal(doc.root.children[0].children[0].text, '孙');

  const bulletsOnly = ['- 甲', '  - 甲1', '  - 甲2', '- 乙'].join('\n');
  const doc2 = importMarkdown(bulletsOnly);
  assert.equal(doc2.root.text, '中心主题');
  assert.deepEqual(
    doc2.root.children.map((c) => c.text),
    ['甲', '乙'],
  );
  assert.equal(doc2.root.children[0].children.length, 2);
});

test('Markdown 导入：任务框 [x] 生成删除线，[ ] 为普通节点；有序列表可读', () => {
  const md = ['- [x] 完成', '- [ ] 未完成', '1. 编号一', '  2) 编号二'].join('\n');
  const doc = importMarkdown(md);
  // 多个顶层列表项 → 包一层根
  assert.equal(doc.root.text, '中心主题');
  assert.equal(doc.root.children.length, 3);
  const done = doc.root.children[0];
  assert.equal(done.text, '完成');
  assert.equal(done.done, true);
  const undone = doc.root.children[1];
  assert.equal(undone.text, '未完成');
  assert.equal(undone.done, undefined);
  const ordered = doc.root.children[2];
  assert.equal(ordered.text, '编号一');
  assert.equal(ordered.children[0].text, '编号二');
});

test('Markdown 导入：空内容 / 无结构抛 InteropError', () => {
  assert.throws(() => importMarkdown(''), InteropError);
  assert.throws(() => importMarkdown('只是普通段落\n没有列表'), InteropError);
});

test('OPML 导出：合法结构 + 属性转义', () => {
  const opml = exportOpml(sample());
  assert.ok(opml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(opml.includes('<title>项目计划</title>'));
  assert.ok(opml.includes('<outline text="设计 &amp; 调研">'));
  assert.ok(opml.includes('<outline text="用户 &lt;访谈&gt;"/>'));
  assert.ok(opml.includes('<outline text="竞品分析 (A/B)"/>'));
});

const stripDone = (d: MindDoc): MindDoc => {
  const clone = structuredClone(d);
  const walk = (n: MindDoc['root']): void => {
    delete n.done;
    n.children.forEach(walk);
  };
  walk(clone.root);
  return clone;
};

test('OPML 往返：结构、文字、折叠为视图态不保留（删除线不进入 OPML）', () => {
  const doc = importOpml(exportOpml(sample()));
  // 外部格式只有文本树：opml 不携带 done
  assert.equal(shape(doc), shape(stripDone(sample())));
  assert.equal(findNode(doc.root, doc.root.id)?.collapsed, undefined);
});

test('OPML 导入：单引号属性、实体、自闭合、_text 回退、多根包裹', () => {
  const xml = `<?xml version="1.0"?>
  <opml version="1.0">
    <head><title>t</title></head>
    <body>
      <outline text='根 &amp; 节点'>
        <outline _text="子 &#x4E00; &quot;q&quot;" />
        <outline text="子二">
          <outline text="孙"/>
        </outline>
      </outline>
    </body>
  </opml>`;
  const doc = importOpml(xml);
  assert.equal(doc.root.text, '根 & 节点');
  assert.equal(doc.root.children[0].text, '子 一 "q"');
  assert.equal(doc.root.children[1].children[0].text, '孙');

  const multi = '<opml><body><outline text="A"/><outline text="B"/></body></opml>';
  const d2 = importOpml(multi);
  assert.equal(d2.root.text, '中心主题');
  assert.deepEqual(
    d2.root.children.map((c) => c.text),
    ['A', 'B'],
  );
});

test('FreeMind 导出：map/node/TEXT 与 XML 转义', () => {
  const mm = exportFreeMind(sample());
  assert.ok(mm.startsWith('<map version="1.0.1">'));
  assert.ok(mm.includes('<node TEXT="项目计划">'));
  assert.ok(mm.includes('<node TEXT="用户 &lt;访谈&gt;"/>'));
  assert.ok(mm.includes('<node TEXT="竞品分析 (A/B)"/>'));
  assert.ok(mm.endsWith('</map>\n'));
});

test('FreeMind 往返：结构与文字一致，大小写 TEXT 与 HTML 实体均可解析', () => {
  const doc = importFreeMind(exportFreeMind(sample()));
  // 纯文本树：done 不进入 FreeMind
  assert.equal(shape(doc), shape(stripDone(sample())));
  // 折叠状态不进入外部格式
  assert.equal(findNode(doc.root, doc.root.id)?.collapsed, undefined);

  const lower = `<map version="1.0.1"><node text="根"><node text="甲"/><node text="乙"/></node></map>`;
  const d2 = importFreeMind(lower);
  assert.equal(d2.root.text, '根');
  assert.deepEqual(
    d2.root.children.map((c) => c.text),
    ['甲', '乙'],
  );
});

test('OPML / FreeMind：注释、CDATA、非法内容安全处理', () => {
  const opml = `<!-- <outline text="假"/> -->
  <opml><body><![CDATA[<outline text="假"/>]]><outline text="真"/></body></opml>`;
  const doc = importOpml(opml);
  assert.equal(doc.root.text, '真');

  assert.throws(() => importOpml('<opml><body></body></opml>'), InteropError);
  assert.throws(() => importFreeMind('<map></map>'), InteropError);
});

test('Mermaid 导出：缩进层级、特殊字符替换、空节点占位', () => {
  const doc = createDoc('根(含括号)');
  const a = addChild(doc, doc.root.id, '分支 [一]');
  const b = addChild(a.doc, a.nodeId, '');
  const mmd = exportMermaid(b.doc);
  const lines = mmd.trimEnd().split('\n');
  assert.equal(lines[0], 'mindmap');
  assert.equal(lines[1], '  根（含括号）');
  assert.equal(lines[2], '    分支 ［一］');
  assert.equal(lines[3], '      未命名');
});

test('各格式导出均包含整棵树（忽略折叠）', () => {
  const doc = sample();
  for (const out of [exportMarkdown(doc), exportOpml(doc), exportFreeMind(doc), exportMermaid(doc)]) {
    assert.ok(out.includes('用户 <访谈>') || out.includes('用户 &lt;访谈&gt;') || out.includes('用户 ＜访谈＞'));
  }
});

test('概要与链接互操作：Markdown / OPML / FreeMind 往返保留', () => {
  const doc = sample();
  const parent = doc.root.children[0];
  const from = parent.children[0].id;
  const to = parent.children[1].id;
  const withSummary = addSummary(doc, parent.id, from, to, '前两点要点', 's1');
  const linked = doc.root.children[1].children[0].id;
  const withLink = setLink(withSummary, linked, 'https://example.com/doc');
  // Markdown：概要行紧跟覆盖的最后一个子节点，带链接的节点写成 [文字](链接)
  const md = exportMarkdown(withLink);
  assert.ok(md.includes('- ⟦概要⟧ 前两点要点'));
  assert.ok(md.includes('](https://example.com/doc)'));
  const fromMd = importMarkdown(md);
  assert.equal(fromMd.root.children[0].summaries![0].text, '前两点要点');
  assert.equal(fromMd.root.children[1].children[0].link, 'https://example.com/doc');
  // OPML：下标区间 + url 属性
  const opml = exportOpml(withLink);
  assert.ok(opml.includes('_summary="0-1:前两点要点"'));
  assert.ok(opml.includes('url="https://example.com/doc"'));
  const fromOpml = importOpml(opml);
  assert.equal(fromOpml.root.children[0].summaries![0].text, '前两点要点');
  assert.equal(fromOpml.root.children[1].children[0].link, 'https://example.com/doc');
  // FreeMind：LINK 属性
  const fromMm = importFreeMind(exportFreeMind(withLink));
  assert.equal(fromMm.root.children[1].children[0].link, 'https://example.com/doc');
});

test('分支导出 Markdown：以选中节点为 # 根，保留删除线 / 链接 / 备注 / 概要，并可往返导入', () => {
  let doc = sample();
  const branch = doc.root.children[0]; // 设计 & 调研
  doc = setLink(doc, branch.children[0].id, 'https://example.com/a');
  doc = setNote(doc, branch.children[0].id, '访谈要点\n第二行');
  doc = addSummary(doc, branch.id, branch.children[0].id, branch.children[1].id, '调研要点', 's-branch');

  const md = exportBranchMarkdown(doc, branch.id)!;
  const lines = md.trimEnd().split('\n');
  assert.equal(lines[0], '# 设计 & 调研');
  assert.ok(md.includes('- [设计 & 调研链接](https://example.com/a)') || md.includes('](https://example.com/a)'));
  assert.ok(md.includes('  > 访谈要点'));
  assert.ok(md.includes('  > 第二行'));
  assert.ok(md.includes('- ⟦概要⟧ 调研要点'));
  // 不包含兄弟分支及祖先内容
  assert.ok(!md.includes('开发'));
  assert.ok(!md.includes('项目计划'));

  // 粘贴为文本再导入：结构、文字、链接、备注、概要都回来（根就是该分支节点）
  const back = importMarkdown(md);
  assert.equal(back.root.text, '设计 & 调研');
  assert.deepEqual(
    back.root.children.map((c) => c.text),
    branch.children.map((c) => c.text),
  );
  assert.equal(back.root.children[0].link, 'https://example.com/a');
  assert.equal(back.root.children[0].note, '访谈要点\n第二行');
  assert.equal(back.root.summaries?.[0]?.text, '调研要点');
  // 叶子 / 根节点分支导出同样合法；找不到节点返回 null
  const leaf = branch.children[0];
  assert.equal(exportBranchMarkdown(doc, leaf.id), `# ${leaf.text}\n`);
  assert.equal(exportBranchMarkdown(doc, 'nope'), null);
  // 折叠状态不影响分支导出
  const folded = toggleCollapse(doc, branch.id);
  assert.equal(exportBranchMarkdown(folded, branch.id), md);
});
