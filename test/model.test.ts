import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addSummary,
  checkSummaryRange,
  effectiveSummaries,
  parseMind,
  parseNodeLink,
  pruneSummaries,
  removeSummary,
  setLink,
  setSummaryText,
  createDoc,
  serializeMind,
  MindParseError,
  findNode,
  findParent,
  addChild,
  addSibling,
  addSiblingBefore,
  removeNode,
  removeNodes,
  moveNode,
  indentNode,
  outdentNode,
  moveSibling,
  moveAfterSibling,
  moveBeforeSibling,
  moveSiblingRelative,
  resolveDropPosition,
  updateText,
  toggleDone,
  setDone,
  setNodeIcon,
  setNodeWidth,
  MIN_NODE_WIDTH,
  MAX_NODE_WIDTH,
  toggleTextStyle,
  setHighlight,
  clearTextFormat,
  toggleCollapse,
  collapseAll,
  expandAll,
  expandToDepth,
  flattenVisible,
  flattenAll,
  subtreeIds,
  searchNodes,
  ancestorIds,
  expandToNode,
  setNote,
  layoutRightward,
  layoutLeftward,
  layoutMindMap,
  layoutTree,
  setDocLayout,
  setDocPalette,
  setDocTheme,
  PALETTE_KINDS,
  THEME_DEFAULT_EDGE,
  parseIndentedOutline,
  pasteIndentedOutline,
  snapNodeWidth,
  WIDTH_SNAP_THRESHOLD,
} from '../src/model.ts';
import type { MindDoc, MindNode } from '../src/model.ts';
import { MAX_NOTE_LENGTH } from '../src/model.ts';

function seed(): { doc: MindDoc; a: string; b: string; a1: string; a2: string } {
  let doc = createDoc('根');
  const a = addChild(doc, doc.root.id, 'A');
  doc = a.doc;
  const b = addChild(doc, doc.root.id, 'B');
  doc = b.doc;
  const a1 = addChild(doc, a.nodeId, 'A1');
  doc = a1.doc;
  const a2 = addChild(doc, a.nodeId, 'A2');
  doc = a2.doc;
  return { doc, a: a.nodeId, b: b.nodeId, a1: a1.nodeId, a2: a2.nodeId };
}

test('createDoc/parse/serialize 往返一致', () => {
  const doc = createDoc('中心');
  const text = serializeMind(doc);
  const parsed = parseMind(text);
  assert.equal(parsed.blank, false);
  assert.deepEqual(parsed.doc.root, doc.root);
  assert.equal(parsed.doc.format, 'obsidian-mind');
  assert.equal(parsed.doc.version, 1);
});

test('空文件返回 blank 与默认根', () => {
  const parsed = parseMind('   ');
  assert.equal(parsed.blank, true);
  assert.equal(parsed.doc.root.text, '中心主题');
});

test('非法 JSON 抛 MindParseError', () => {
  assert.throws(() => parseMind('{ not json'), MindParseError);
  assert.throws(() => parseMind('{"foo":1}'), MindParseError);
});

test('解析自动修复：缺失 id、重复 id、非法 children', () => {
  const text = JSON.stringify({
    root: {
      text: '根',
      children: [
        { id: 'dup', text: 'x' },
        { id: 'dup', text: 'y' },
        { text: 'z', children: 'not-array' },
      ],
    },
  });
  const { doc } = parseMind(text);
  const ids = flattenAll(doc).map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length, 'id 应唯一');
  assert.equal(doc.root.children.length, 3);
  const last = doc.root.children[2];
  assert.deepEqual(last.children, []);
});

test('findNode / findParent 定位正确', () => {
  const { doc, a, a1 } = seed();
  assert.equal(findNode(doc.root, a)?.text, 'A');
  assert.equal(findNode(doc.root, a1)?.text, 'A1');
  assert.equal(findParent(doc.root, a1)?.id, a);
  assert.equal(findParent(doc.root, doc.root.id), null);
});

test('addChild / addSibling / removeNode', () => {
  const { doc, a, a1, a2 } = seed();
  assert.equal(findParent(doc.root, a1)?.id, a);
  // addSibling 插在 a1 之后
  const sib = addSibling(doc, a1, 'A1b');
  const parent = findParent(sib.doc.root, sib.nodeId);
  assert.equal(parent?.id, a);
  const kids = parent!.children.map((c) => c.id);
  assert.deepEqual(kids, [a1, sib.nodeId, a2]);
  // remove
  const rm = removeNode(sib.doc, sib.nodeId);
  assert.equal(rm.removed, true);
  assert.equal(findNode(rm.doc.root, sib.nodeId), null);
  // 根不能删
  assert.equal(removeNode(doc, doc.root.id).removed, false);
});

test('addSiblingBefore：插入到目标之前，根节点无兄弟', () => {
  const { doc, a1, a2 } = seed();
  const res = addSiblingBefore(doc, a2, 'A1.5');
  assert.ok(res.nodeId);
  const parent = findParent(res.doc.root, a2)!;
  assert.deepEqual(parent.children.map((c) => c.id), [a1, res.nodeId, a2]);
  assert.equal(addSiblingBefore(doc, doc.root.id, 'x').nodeId, '');
});

test('removeNodes：批量删除、忽略根、跳过祖先已覆盖的子节点', () => {
  const { doc, a, b, a1 } = seed();
  // 删除 A 与 A1：A1 是 A 的子孙，随 A 一起删，不重复计数
  const r1 = removeNodes(doc, [a, a1]);
  assert.equal(r1.removed, true);
  assert.equal(r1.count, 1);
  assert.equal(findNode(r1.doc.root, a), null);
  assert.equal(findNode(r1.doc.root, b)?.id, b);
  // 根被忽略
  const r2 = removeNodes(doc, [doc.root.id]);
  assert.equal(r2.removed, false);
  // 空集合 / 不存在 id
  assert.equal(removeNodes(doc, []).removed, false);
  assert.equal(removeNodes(doc, ['nope']).removed, false);
});

test('更新文本若未变则返回同一引用', () => {
  const { doc, a } = seed();
  const same = updateText(doc, a, 'A');
  assert.equal(same, doc);
  const changed = updateText(doc, a, 'A改');
  assert.notEqual(changed, doc);
  assert.equal(findNode(changed.root, a)?.text, 'A改');
});

test('删除线：toggleDone 往返，不改文字与结构', () => {
  const { doc, a } = seed();
  const on = toggleDone(doc, a);
  assert.notEqual(on, doc);
  const node = findNode(on.root, a)!;
  assert.equal(node.done, true);
  assert.equal(node.text, 'A');
  assert.equal(node.children.length, 2);

  const off = toggleDone(on, a);
  assert.equal(findNode(off.root, a)?.done, undefined);
});

test('删除线：setDone 可批量设置与取反', () => {
  const { doc, a, b } = seed();
  const on = setDone(doc, [a, b], true);
  assert.equal(findNode(on.root, a)?.done, true);
  assert.equal(findNode(on.root, b)?.done, true);
  const same = setDone(on, [a], true);
  assert.equal(same, on, '已是目标状态时返回同一引用');
  const off = setDone(on, [a], false);
  assert.equal(findNode(off.root, a)?.done, undefined);
  assert.equal(findNode(off.root, b)?.done, true);
});

test('节点图标：设置 / 批量 / 清除 / 往返保留 / 解析忽略非法值', () => {
  const { doc, a, b } = seed();
  const set = setNodeIcon(doc, [a, b], 'flag-red');
  assert.equal(findNode(set.root, a)?.icon, 'flag-red');
  assert.equal(findNode(set.root, b)?.icon, 'flag-red');
  assert.equal(setNodeIcon(set, [a], 'flag-red'), set, '已是目标图标时返回同一引用');
  const cleared = setNodeIcon(set, [a], null);
  assert.equal(findNode(cleared.root, a)?.icon, undefined);
  assert.equal(findNode(cleared.root, b)?.icon, 'flag-red');
  const round = parseMind(serializeMind(set)).doc;
  assert.equal(findNode(round.root, a)?.icon, 'flag-red');
  const bad = parseMind(
    JSON.stringify({ root: { text: '根', icon: 'Bad Icon!', children: [] } }),
  ).doc;
  assert.equal(bad.root.icon, undefined);
});

test('文字样式：加粗/斜体/下划线切换，多选与往返保留', () => {
  const { doc, a, b } = seed();
  const bold = toggleTextStyle(doc, [a, b], 'bold');
  assert.equal(findNode(bold.root, a)?.bold, true);
  assert.equal(findNode(bold.root, b)?.bold, true);
  // 全部已加粗 → 再切一次全部取消
  const unbold = toggleTextStyle(bold, [a, b], 'bold');
  assert.equal(findNode(unbold.root, a)?.bold, undefined);
  // 部分已加粗 → 全部打开
  const partial = toggleTextStyle(bold, [a, b], 'bold');
  const onlyA = toggleTextStyle(bold, [a], 'bold');
  assert.equal(findNode(onlyA.root, a)?.bold, undefined);
  assert.equal(findNode(onlyA.root, b)?.bold, true);
  const mixed = toggleTextStyle(onlyA, [a, b], 'bold');
  assert.equal(findNode(mixed.root, a)?.bold, true);
  const round = parseMind(serializeMind(toggleTextStyle(mixed, [a], 'italic'))).doc;
  assert.equal(findNode(round.root, a)?.italic, true);
  assert.equal(findNode(round.root, a)?.bold, true);
  void partial;
});

test('高亮颜色：设置、切换清除、非法值忽略、往返保留', () => {
  const { doc, a, b } = seed();
  const hl = setHighlight(doc, [a, b], 'yellow');
  assert.equal(findNode(hl.root, a)?.highlight, 'yellow');
  assert.equal(findNode(hl.root, b)?.highlight, 'yellow');
  const switched = setHighlight(hl, [a], 'blue');
  assert.equal(findNode(switched.root, a)?.highlight, 'blue');
  assert.equal(findNode(switched.root, b)?.highlight, 'yellow');
  const cleared = setHighlight(switched, [a], null);
  assert.equal(findNode(cleared.root, a)?.highlight, undefined);
  const bad = setHighlight(doc, [a], 'neon' as never);
  assert.equal(findNode(bad.root, a)?.highlight, undefined);
  assert.equal(bad, doc);
  const round = parseMind(serializeMind(hl)).doc;
  assert.equal(findNode(round.root, a)?.highlight, 'yellow');
  const ignored = parseMind(
    JSON.stringify({ root: { text: '根', highlight: 'neon', children: [] } }),
  ).doc;
  assert.equal(ignored.root.highlight, undefined);
});

test('清除文字格式：清 bold/italic/underline/done/highlight，保留图标/文字/结构', () => {
  const { doc, a } = seed();
  let d = toggleTextStyle(doc, [a], 'bold');
  d = toggleTextStyle(d, [a], 'underline');
  d = setDone(d, [a], true);
  d = setHighlight(d, [a], 'green');
  d = setNodeIcon(d, [a], 'star-red');
  const cleared = clearTextFormat(d, [a]);
  const n = findNode(cleared.root, a)!;
  assert.equal(n.bold, undefined);
  assert.equal(n.italic, undefined);
  assert.equal(n.underline, undefined);
  assert.equal(n.done, undefined);
  assert.equal(n.highlight, undefined);
  assert.equal(n.icon, 'star-red');
  assert.equal(n.text, 'A');
  assert.equal(n.children.length, 2);
  assert.equal(clearTextFormat(cleared, [a]), cleared, '无格式时返回同一引用');
});

test('删除线：序列化后能往返保留', () => {
  const { doc, a } = seed();
  const on = toggleDone(doc, a);
  const round = parseMind(serializeMind(on)).doc;
  assert.equal(findNode(round.root, a)?.done, true);
});

test('moveNode：不能移进自己子树、根不能移', () => {
  const { doc, a, a1, b } = seed();
  const bad = moveNode(doc, a, a1, 0);
  assert.equal(bad, doc);
  const rootMove = moveNode(doc, doc.root.id, a, 0);
  assert.equal(rootMove, doc);
  // 合法：把 B 移到 A 下
  const legit = moveNode(doc, b, a, 0);
  assert.equal(findParent(legit.root, b)?.id, a);
});

test('indent/outdent 调整层级', () => {
  const { doc, a, b, a1 } = seed();
  // B 缩进到 A 下
  const ind = indentNode(doc, b);
  assert.equal(findParent(ind.root, b)?.id, a);
  // A1 提升：成为 A 的兄弟（根的子节点，排在 A 后）
  const out = outdentNode(doc, a1);
  assert.equal(findParent(out.root, a1)?.id, doc.root.id);
  const order = out.root.children.map((c) => c.id);
  assert.ok(order.indexOf(a1) === order.indexOf(a) + 1);
});

test('moveSibling 上下移动', () => {
  const { doc, a, b } = seed();
  const up = moveSibling(doc, b, -1);
  const order = up.root.children.map((c) => c.id);
  assert.deepEqual(order, [b, a]);
  // 已在顶部再上移无变化
  assert.equal(moveSibling(up, b, -1), up);
});

test('moveAfterSibling：同级重排/跨父移动/拒绝非法', () => {
  const { doc, a, b, a1, a2 } = seed();
  // 同父：B 移到 A 之后 → [A, B]（原位不动，引用可变）
  const keep = moveAfterSibling(doc, b, a);
  assert.deepEqual(keep.root.children.map((c) => c.id), [a, b]);
  // 同父：A 移到 B 之后 → [B, A]
  const reorder = moveAfterSibling(doc, a, b);
  assert.deepEqual(reorder.root.children.map((c) => c.id), [b, a]);
  // 跨父：A1 移到根下的 B 之后，成为根的第三个子节点
  const cross = moveAfterSibling(doc, a1, b);
  assert.deepEqual(cross.root.children.map((c) => c.id), [a, b, a1]);
  assert.equal(findParent(cross.root, a1)?.id, doc.root.id);
  // A 下只剩 A2
  const aNode = findNode(cross.root, a)!;
  assert.deepEqual(aNode.children.map((c) => c.id), [a2]);
  // 不能把 A 挪到自己后代 A1 之后
  assert.equal(moveAfterSibling(doc, a, a1), doc);
  // 根不能移动
  assert.equal(moveAfterSibling(doc, doc.root.id, a), doc);
});

test('moveBeforeSibling：同级前插/跨父/原位 no-op/拒绝非法', () => {
  const { doc, a, b, a1, a2 } = seed();
  // 同父：B 移到 A 之前 → [B, A]
  const reorder = moveBeforeSibling(doc, b, a);
  assert.deepEqual(reorder.root.children.map((c) => c.id), [b, a]);
  // 跨父：B 移到 A1 之前，成为 A 的第一个子节点
  const cross = moveBeforeSibling(doc, b, a1);
  assert.deepEqual(findNode(cross.root, a)!.children.map((c) => c.id), [b, a1, a2]);
  assert.equal(findParent(cross.root, b)?.id, a);
  // 原位：A 已在 B 之前，再移到 B 之前不产生新 doc、不生成撤销步
  assert.equal(moveBeforeSibling(doc, a, b), doc);
  // 原位：A2 已在 A1 之后，再移到 A1 之后也不产生新 doc
  assert.equal(moveAfterSibling(doc, a2, a1), doc);
  // 目标在自己的子树内：不能把 A 挪到 A1 之前
  // 不能挪到自己后代之前
  assert.equal(moveBeforeSibling(doc, a, a2), doc);
  // 根不能移动，也不能作为兄弟参照
  assert.equal(moveBeforeSibling(doc, doc.root.id, a), doc);
  assert.equal(moveBeforeSibling(doc, a, doc.root.id), doc);
  assert.equal(moveBeforeSibling(doc, a, a), doc);
});

test('moveSiblingRelative：移动进折叠父节点时自动展开', () => {
  const { doc, a, b } = seed();
  const folded = toggleCollapse(doc, a);
  // a 折叠后，把 b 插到 a1 之前 → a 的 collapsed 被清掉
  const a1 = findNode(doc.root, a)!.children[0].id;
  const next = moveSiblingRelative(folded, b, a1, 'before');
  assert.equal(findNode(next.root, a)!.collapsed, undefined);
});

test('resolveDropPosition：上缘前插/中间变子节点/下缘后插，根节点恒为子节点', () => {
  // 普通单行节点约 33px 高：边缘带约 10.56px
  assert.equal(resolveDropPosition(2, 33), 'before');
  assert.equal(resolveDropPosition(10, 33), 'before');
  assert.equal(resolveDropPosition(11, 33), 'child');
  assert.equal(resolveDropPosition(22, 33), 'child');
  assert.equal(resolveDropPosition(23, 33), 'after');
  assert.equal(resolveDropPosition(31, 33), 'after');
  // 末级节点：前后插入带为 40%，中间 20% 仍可落成子节点
  assert.equal(resolveDropPosition(5, 33, false, true), 'before');
  assert.equal(resolveDropPosition(13, 33, false, true), 'before');
  assert.equal(resolveDropPosition(14, 33, false, true), 'child');
  assert.equal(resolveDropPosition(19, 33, false, true), 'child');
  assert.equal(resolveDropPosition(20, 33, false, true), 'after');
  assert.equal(resolveDropPosition(30, 33, false, true), 'after');
  // 多行高节点（100px）：边缘带封顶 16px，中间大片都是子节点区
  assert.equal(resolveDropPosition(15, 100), 'before');
  assert.equal(resolveDropPosition(16, 100), 'child');
  assert.equal(resolveDropPosition(50, 100), 'child');
  assert.equal(resolveDropPosition(84, 100), 'child');
  assert.equal(resolveDropPosition(85, 100), 'after');
  // 缩得很小的节点（12px）：边缘带压到高度 1/3，仍保留中间区
  assert.equal(resolveDropPosition(1, 12), 'before');
  assert.equal(resolveDropPosition(6, 12), 'child');
  assert.equal(resolveDropPosition(11, 12), 'after');
  // 根节点没有兄弟：任何高度都只作为子节点落点
  assert.equal(resolveDropPosition(0, 40, true), 'child');
  assert.equal(resolveDropPosition(39, 40, true), 'child');
  // 组织结构图横向：传入 x 偏移与节点宽度（宽 100px，边缘带 16px）
  assert.equal(resolveDropPosition(5, 100), 'before');
  assert.equal(resolveDropPosition(50, 100), 'child');
  assert.equal(resolveDropPosition(95, 100), 'after');
});

test('toggleCollapse 与 flattenVisible 隐藏子树', () => {
  const { doc, a, a1 } = seed();
  const folded = toggleCollapse(doc, a);
  const vis = flattenVisible(folded).map((n) => n.id);
  assert.ok(vis.includes(a));
  assert.ok(!vis.includes(a1), '折叠后子节点不进入可见列表');
  // 展开恢复
  const open = toggleCollapse(folded, a);
  assert.ok(flattenVisible(open).map((n) => n.id).includes(a1));
});

test('subtreeIds 收集整棵子树', () => {
  const { doc, a, a1, a2 } = seed();
  const ids = subtreeIds(findNode(doc.root, a)!);
  assert.ok(ids.has(a) && ids.has(a1) && ids.has(a2));
});

test('searchNodes 按出现顺序返回命中，大小写不敏感，空关键字无结果', () => {
  let doc = createDoc('Project');
  const x = addChild(doc, doc.root.id, 'Alpha');
  doc = x.doc;
  const y = addChild(doc, doc.root.id, 'beta');
  doc = y.doc;
  const z = addChild(doc, x.nodeId, 'gamma ALPHA');
  doc = z.doc;
  assert.deepEqual(searchNodes(doc, 'alp'), [x.nodeId, z.nodeId]);
  assert.deepEqual(searchNodes(doc, 'BETA'), [y.nodeId]);
  assert.deepEqual(searchNodes(doc, '   '), []);
});

test('ancestorIds 从根往下列出祖先，expandToNode 只展开折叠的祖先', () => {
  const { doc, a, a2 } = seed();
  assert.deepEqual(ancestorIds(doc.root, a2), [doc.root.id, a]);
  assert.deepEqual(ancestorIds(doc.root, doc.root.id), []);
  // 先折叠 a 再折叠根：展开到 a 只动根，不动 a 自己；展开到 a2 才把 a 也展开
  let folded = toggleCollapse(doc, a);
  folded = toggleCollapse(folded, doc.root.id);
  const expanded = expandToNode(folded, a);
  assert.equal(findNode(expanded.root, doc.root.id)!.collapsed, undefined);
  assert.equal(findNode(expanded.root, a)!.collapsed, true);
  assert.ok(!flattenVisible(expanded).some((n) => n.id === a2));
  const full = expandToNode(expanded, a2);
  assert.ok(flattenVisible(full).some((n) => n.id === a2));
  // 已可见 / 不存在的节点返回原文档
  assert.equal(expandToNode(full, a2), full);
  assert.equal(expandToNode(full, 'nope'), full);
});

test('节点备注：setNote 设置 / 清除 / 往返保留 / 解析去空白与截断 / 可被搜索', () => {
  const { doc, a } = seed();
  const withNote = setNote(doc, a, '  第一行\r\n第二行  ');
  assert.equal(findNode(withNote.root, a)!.note, '第一行\n第二行');
  assert.equal(setNote(withNote, a, '  第一行\r\n第二行  '), withNote, '未变化返回原文档');
  assert.equal(setNote(doc, 'nope', 'x'), doc);
  const parsed = parseMind(serializeMind(withNote));
  assert.equal(findNode(parsed.doc.root, a)!.note, '第一行\n第二行');
  assert.equal(findNode(parsed.doc.root, a)!.note, flattenAll(parsed.doc).find((f) => f.id === a)!.note);
  assert.ok(searchNodes(doc, '第二行').length === 0);
  assert.deepEqual(searchNodes(withNote, '第二行'), [a]);
  const cleared = setNote(withNote, a, '   ');
  assert.equal(findNode(cleared.root, a)!.note, undefined);
  assert.ok(!serializeMind(cleared).includes('"note"'));
  const long = setNote(doc, a, 'x'.repeat(MAX_NOTE_LENGTH + 5));
  assert.equal(findNode(long.root, a)!.note!.length, MAX_NOTE_LENGTH);
});

test('布局：深度决定 x 递增，父子各成一条边', () => {
  const { doc } = seed();
  const size = (): { width: number; height: number } => ({ width: 100, height: 30 });
  const layout = layoutRightward(doc, size, { hGap: 50, vGap: 10, padding: 20 });
  // 节点数：root, A, A1, A2, B = 5
  assert.equal(layout.boxes.size, 5);
  assert.equal(layout.edges.length, 4); // root-A, root-B, A-A1, A-A2
  const root = layout.boxes.get(doc.root.id)!;
  assert.equal(root.depth, 0);
  // 同层 x 相同
  const a = layout.boxes.get(doc.root.children[0].id)!;
  const b = layout.boxes.get(doc.root.children[1].id)!;
  assert.equal(a.x, b.x);
  assert.ok(a.x > root.x);
  // 子节点在更深层
  const a1 = layout.boxes.get(doc.root.children[0].children[0].id)!;
  assert.ok(a1.x > a.x);
  assert.ok(layout.width > 0 && layout.height > 0);
});

test('布局：不同父节点的同深度节点按各自父节点宽度定位，不对齐同一左侧列', () => {
  // 根 → A(很宽,100) / B(很窄,40)；A、B 各有一个子节点，均位于深度 2
  let doc = createDoc('根');
  let cur = addChild(doc, doc.root.id, 'A');
  doc = cur.doc;
  const aId = cur.nodeId;
  cur = addChild(doc, aId, 'A1');
  doc = cur.doc;
  const a1Id = cur.nodeId;
  cur = addSibling(doc, aId, 'B');
  doc = cur.doc;
  const bId = cur.nodeId;
  cur = addChild(doc, bId, 'B1');
  doc = cur.doc;
  const b1Id = cur.nodeId;
  const widthOf = (text: string): number =>
    text === 'A' ? 100 : text === 'B' ? 40 : 60;
  const layout = layoutRightward(
    doc,
    (n) => ({ width: widthOf(n.text), height: 20 }),
    { hGap: 44, padding: 10 },
  );
  const a = layout.boxes.get(aId)!;
  const b = layout.boxes.get(bId)!;
  const a1 = layout.boxes.get(a1Id)!;
  const b1 = layout.boxes.get(b1Id)!;
  // 同父兄弟 A、B 同列
  assert.equal(a.x, b.x);
  // 同深度表亲 A1、B1 不强制对齐：各自 = 父右边 + hGap
  assert.equal(a1.depth, b1.depth);
  assert.equal(a1.x, a.x + a.width + 44);
  assert.equal(b1.x, b.x + b.width + 44);
  assert.ok(a1.x > b1.x);
});

test('布局：向左逻辑图整体镜像，根在右、子节点在左', () => {
  const { doc, a, a1 } = seed();
  const size = (): { width: number; height: number } => ({ width: 100, height: 30 });
  const right = layoutRightward(doc, size, { hGap: 50, vGap: 10, padding: 20 });
  const left = layoutLeftward(doc, size, { hGap: 50, vGap: 10, padding: 20 });
  assert.equal(left.width, right.width);
  const rRoot = right.boxes.get(doc.root.id)!;
  const lRoot = left.boxes.get(doc.root.id)!;
  assert.ok(lRoot.x > left.boxes.get(a)!.x, '向左结构根在子节点右侧');
  assert.ok(left.boxes.get(a)!.x + 100 < lRoot.x);
  // 镜像公式：x' = width - (x + width)
  for (const [id, rb] of right.boxes) {
    assert.equal(left.boxes.get(id)!.x, right.width - (rb.x + rb.width));
  }
  assert.ok(lRoot.x === right.width - (rRoot.x + rRoot.width));
  assert.ok(left.boxes.get(a1)!.x < left.boxes.get(a)!.x);
});

test('布局：思维导图根居中、子节点分列左右两侧', () => {
  let doc = createDoc('根');
  const kids: string[] = [];
  for (const t of ['一', '二', '三', '四']) {
    let res = addSibling(doc, kids.length === 0 ? doc.root.id : kids[kids.length - 1], t);
    if (kids.length === 0) {
      res = addChild(doc, doc.root.id, t);
      if (!res.nodeId) {
        res = addSibling(doc, doc.root.id, t);
      }
    }
    doc = res.doc;
    if (res.nodeId) kids.push(res.nodeId);
  }
  // 用直接构造保证 4 个根子节点
  const rootNode = doc.root;
  // seed 文档节点[0], [1] 是根子节点；让根有两个子节点各带一个子节点
  const size = (n: MindNode): { width: number; height: number } => ({
    width: 60 + n.text.length * 10,
    height: 30,
  });
  const layout = layoutMindMap(doc, size, { hGap: 40, vGap: 12, padding: 24 });
  const rb = layout.boxes.get(rootNode.id)!;
  const rootCenter = rb.x + rb.width / 2;
  const directKids = doc.root.children.map((c) => layout.boxes.get(c.id)!);
  const leftKids = directKids.filter((b) => b.x + b.width / 2 < rootCenter);
  const rightKids = directKids.filter((b) => b.x + b.width / 2 > rootCenter);
  if (doc.root.children.length >= 2) {
    assert.ok(leftKids.length >= 1 && rightKids.length >= 1, '根子节点应分列左右');
    for (const b of leftKids) assert.ok(b.x + b.width <= rb.x - 40);
    for (const b of rightKids) assert.ok(b.x >= rb.x + rb.width + 40);
  }
  assert.ok(Math.abs(rootCenter - layout.width / 2) < 0.01, '根节点横向居中');
});

test('布局：组织结构图向下排列，子节点在父节点下方同一层', () => {
  let doc = createDoc('根');
  let r = addChild(doc, doc.root.id, 'A');
  doc = r.doc;
  const a = r.nodeId;
  r = addChild(doc, doc.root.id, 'B');
  doc = r.doc;
  const b = r.nodeId;
  const size = (): { width: number; height: number } => ({ width: 80, height: 30 });
  const layout = layoutTree({ ...doc, layout: 'org' }, size, { padding: 20 });
  const root = layout.boxes.get(doc.root.id)!;
  const ab = layout.boxes.get(a)!;
  const bb = layout.boxes.get(b)!;
  assert.equal(ab.y, root.y + root.height + 44);
  assert.equal(bb.y, ab.y);
  assert.ok(bb.x - (ab.x + ab.width) >= 30);
  assert.ok(Math.abs(root.x + root.width / 2 - layout.width / 2) < 0.01);
  assert.ok(layout.height > ab.y + ab.height);
});

test('布局：左右分布根节点居中，两侧一级分支围绕根节点对齐', () => {
  let doc = createDoc('中心主题');
  const add = (parent: string, text: string): string => {
    const r = addChild(doc, parent, text);
    doc = r.doc;
    return r.nodeId!;
  };
  const a = add(doc.root.id, '产品规划');
  const b = add(doc.root.id, '设计');
  const c = add(doc.root.id, '研发');
  const d = add(doc.root.id, '上线运营');
  const a1 = add(a, '需求调研');
  add(a, '里程碑');
  add(a, '验收标准');
  add(a1, '用户访谈');
  add(a1, '竞品分析');
  add(c, '前端');
  add(c, '后端');
  add(c, '测试');
  add(d, '发布');
  add(d, '数据复盘');
  void b;
  const size = (n: MindNode): { width: number; height: number } => ({
    width: 50 + n.text.length * 10,
    height: 30,
  });
  const layout = layoutMindMap(doc, size, { hGap: 40, vGap: 10, padding: 24 });
  const root = layout.boxes.get(doc.root.id)!;
  const rootCx = root.x + root.width / 2;
  const rootCy = root.y + root.height / 2;
  assert.ok(Math.abs(rootCx - layout.width / 2) < 1e-6, '根节点横向居中');
  assert.ok(Math.abs(rootCy - layout.height / 2) < 1e-6, '根节点纵向居中');
  const direct = doc.root.children.map((n) => layout.boxes.get(n.id)!);
  const right = direct.filter((x) => x.x >= root.x + root.width).sort((p, q) => p.y - q.y);
  const left = direct.filter((x) => x.x + x.width <= root.x).sort((p, q) => p.y - q.y);
  assert.ok(left.length >= 1 && right.length >= 1);
  for (const group of [left, right]) {
    const mid =
      (group[0].y + group[0].height / 2 + group[group.length - 1].y + group[group.length - 1].height / 2) / 2;
    assert.ok(Math.abs(mid - rootCy) < 1e-6, '一级分支首尾中点对齐根节点');
  }
});

test('布局：组织结构图父节点对齐子节点中心，同层节点保持同一水平行', () => {
  let doc = createDoc('中心主题');
  const add = (parent: string, text: string): string => {
    const r = addChild(doc, parent, text);
    doc = r.doc;
    return r.nodeId!;
  };
  const a = add(doc.root.id, '产品规划');
  const b = add(doc.root.id, '设计');
  const a1 = add(a, '需求调研');
  const a2 = add(a, '里程碑');
  const a3 = add(a, '验收标准');
  add(a1, '用户访谈');
  add(a1, '竞品分析');
  add(b, '信息架构');
  void a2;
  void a3;
  const size = (n: MindNode): { width: number; height: number } => ({
    width: 50 + n.text.length * 10,
    height: n.id === a ? 76 : 30,
  });
  const layout = layoutTree({ ...doc, layout: 'org' }, size, { padding: 20 });
  const root = layout.boxes.get(doc.root.id)!;
  assert.ok(Math.abs(root.x + root.width / 2 - layout.width / 2) < 1e-6, '根节点横向居中');
  const aBox = layout.boxes.get(a)!;
  const aKids = doc.root.children
    .find((n) => n.id === a)!
    .children.map((n) => layout.boxes.get(n.id)!)
    .sort((p, q) => p.x - q.x);
  const childMid =
    (aKids[0].x + aKids[0].width / 2 + aKids[aKids.length - 1].x + aKids[aKids.length - 1].width / 2) / 2;
  assert.ok(Math.abs(aBox.x + aBox.width / 2 - childMid) < 1e-6, '父节点对齐首尾子节点中点');
  const level1 = [a, b].map((id) => layout.boxes.get(id)!);
  assert.ok(
    Math.abs(level1[0].y + level1[0].height / 2 - (level1[1].y + level1[1].height / 2)) < 1e-6,
    '同层节点中心对齐',
  );
});

test('结构设置：setDocLayout 切换与序列化往返，非法字段忽略', () => {
  const { doc } = seed();
  const left = setDocLayout(doc, { layout: 'left' });
  assert.equal(left.layout, 'left');
  assert.equal(setDocLayout(left, { layout: 'left' }), left);
  const curved = setDocLayout(left, { edgeStyle: 'curve' });
  assert.equal(curved.edgeStyle, 'curve');
  assert.equal(curved.layout, 'left');
  const round = parseMind(serializeMind(curved)).doc;
  assert.equal(round.layout, 'left');
  assert.equal(round.edgeStyle, 'curve');
  const back = setDocLayout(round, { edgeStyle: 'elbow' });
  assert.equal(back.edgeStyle, 'elbow');
  const bad = parseMind(
    JSON.stringify({ root: { text: '根', children: [] }, layout: 'spiral', edgeStyle: 'zigzag' }),
  ).doc;
  assert.equal(bad.layout, undefined);
  assert.equal(bad.edgeStyle, undefined);
});

test('布局：折叠节点不出现子节点也不连线', () => {
  const { doc, a } = seed();
  const folded = toggleCollapse(doc, a);
  const size = (): { width: number; height: number } => ({ width: 80, height: 24 });
  const layout = layoutRightward(folded, size);
  const a1 = findNode(folded.root, a)!.children[0];
  assert.equal(layout.boxes.has(a1.id), false);
  assert.equal(layout.edges.some((e) => e.toId === a1.id), false);
});

// 确认根节点没有 parent 且布局不抛错
test('布局对单节点文档安全', () => {
  const doc = createDoc('只有根');
  const layout = layoutRightward(doc, () => ({ width: 60, height: 20 }));
  assert.equal(layout.boxes.size, 1);
  const rootBox = layout.boxes.get(doc.root.id) as
    | { parentId: string | null }
    | undefined;
  assert.ok(rootBox);
  assert.equal(rootBox!.parentId, null);
});

// 防止 TS 未使用告警：引用类型
const _t: MindNode = createDoc().root;
void _t;

test('概要：新建 / 改文字 / 删除 / 端点被删后自动清理', () => {
  let doc = createDoc();
  for (const text of ['甲', '乙', '丙']) doc = addChild(doc, doc.root.id, text).doc;
  const [a, b, c] = doc.root.children.map((n) => n.id);
  const check = checkSummaryRange(doc, b, a);
  assert.ok(check);
  assert.equal(check.fromId, a);
  assert.equal(check.toId, b);
  assert.equal(check.overlap, false);
  doc = addSummary(doc, doc.root.id, a, b, '前两项', 's1');
  assert.deepEqual(effectiveSummaries(doc.root).map((x) => x.id), ['s1']);
  // 与已有概要重叠的区间不允许
  assert.equal(checkSummaryRange(doc, b, c)!.overlap, true);
  assert.equal(checkSummaryRange(doc, c, c)!.overlap, false);
  doc = setSummaryText(doc, doc.root.id, 's1', '改过的文字');
  assert.equal(doc.root.summaries![0].text, '改过的文字');
  doc = setSummaryText(doc, doc.root.id, 's1', '   ');
  assert.equal(doc.root.summaries, undefined);
  doc = addSummary(doc, doc.root.id, a, c, '全部', 's2');
  assert.equal(doc.root.summaries!.length, 1);
  // 端点被删：pruneSummaries 清掉
  const raw = structuredClone(doc);
  raw.root.children = raw.root.children.filter((n) => n.id !== c);
  assert.equal(pruneSummaries(raw).root.summaries, undefined);
  doc = removeSummary(doc, doc.root.id, 's2');
  assert.equal(doc.root.summaries, undefined);
  // JSON 往返保留概要；端点不合法的概要被丢弃
  const json = JSON.parse(serializeMind(addSummary(doc, doc.root.id, a, b, '往返', 's3')));
  json.root.summaries.push({ id: 'bad', fromId: 'nope', toId: b, text: 'x' });
  const back = parseMind(JSON.stringify(json)).doc;
  assert.deepEqual(back.root.summaries!.map((x) => x.text), ['往返']);
});

test('节点链接：设置 / 清除 / 解析 x.mind#id', () => {
  let doc = createDoc();
  doc = addChild(doc, doc.root.id, '甲').doc;
  const id = doc.root.children[0].id;
  doc = setLink(doc, id, ' https://example.com ');
  assert.equal(doc.root.children[0].link, 'https://example.com');
  assert.equal(parseMind(serializeMind(doc)).doc.root.children[0].link, 'https://example.com');
  doc = setLink(doc, id, null);
  assert.equal(doc.root.children[0].link, undefined);
  assert.deepEqual(parseNodeLink('目录/方案.mind#n_abc123'), { file: '目录/方案.mind', node: 'n_abc123' });
  assert.equal(parseNodeLink('方案.mind'), null);
  assert.equal(parseNodeLink('https://a.mind#n_ab'), null);
  assert.deepEqual(parseNodeLink('a/b.mind#n_abc'), { file: 'a/b.mind', node: 'n_abc' });
});

test('形式主题：theme 解析 / 序列化往返 / 切换与清除，非法与旧版配色值回退默认', () => {
  const { doc } = seed();
  assert.equal(doc.theme, undefined);
  const card = setDocTheme(doc, 'card');
  assert.equal(card.theme, 'card');
  assert.equal(setDocTheme(card, 'card'), card);
  assert.equal(doc.theme, undefined, '原文档不被修改');
  const round = parseMind(serializeMind(card)).doc;
  assert.equal(round.theme, 'card');
  const back = setDocTheme(round, null);
  assert.equal('theme' in back, false);
  assert.equal('theme' in JSON.parse(serializeMind(back)), false);
  const bad = parseMind(JSON.stringify({ root: { text: '根', children: [] }, theme: 'neon' })).doc;
  assert.equal(bad.theme, undefined);
  for (const legacy of ['paper', 'ink', 'sage', 'slate']) {
    const old = parseMind(JSON.stringify({ root: { text: '根', children: [] }, theme: legacy })).doc;
    assert.equal(old.theme, undefined, `旧配色 ${legacy} 回退素简`);
  }
  assert.deepEqual(THEME_DEFAULT_EDGE, { simple: 'elbow', card: 'curve', underline: 'curve' });
});

test('配色：palette 与形式主题独立，解析 / 序列化往返 / 切换与清除，非法值忽略', () => {
  const { doc } = seed();
  assert.equal(doc.palette, undefined);
  const paper = setDocPalette(doc, 'paper');
  assert.equal(paper.palette, 'paper');
  assert.equal(setDocPalette(paper, 'paper'), paper);
  assert.equal(doc.palette, undefined, '原文档不被修改');
  const round = parseMind(serializeMind(paper)).doc;
  assert.equal(round.palette, 'paper');
  assert.equal(round.theme, undefined, '配色不影响形式主题');
  const themed = setDocTheme(paper, 'card');
  assert.equal(themed.palette, 'paper');
  assert.equal(themed.theme, 'card');
  const back = setDocPalette(round, null);
  assert.equal('palette' in back, false);
  assert.equal('palette' in JSON.parse(serializeMind(back)), false);
  for (const bad of ['auto', 'moss', 'crimson', 'neon', 'paperx', 3, null]) {
    const parsed = parseMind(JSON.stringify({ root: { text: '根', children: [] }, palette: bad })).doc;
    assert.equal(parsed.palette, undefined, `非法配色 ${String(bad)} 忽略`);
  }
  assert.deepEqual([...PALETTE_KINDS], ['paper', 'mist']);
});

test('节点宽度：设置 / 清除 / 夹取范围 / 序列化往返，非法值忽略', () => {
  let doc = createDoc();
  doc = addChild(doc, doc.root.id, '一个很长的节点文字，用来测试手动拉宽后不再疯狂换行').doc;
  const id = doc.root.children[0].id;
  assert.equal(doc.root.children[0].width, undefined);

  const wide = setNodeWidth(doc, id, 420.4);
  assert.equal(wide.root.children[0].width, 420);
  assert.equal(doc.root.children[0].width, undefined, '原文档不被修改');
  assert.equal(setNodeWidth(wide, id, 420), wide, '宽度没变时返回原引用');

  // 超出范围夹到最小/最大
  assert.equal(setNodeWidth(doc, id, 10).root.children[0].width, MIN_NODE_WIDTH);
  assert.equal(setNodeWidth(doc, id, 9999).root.children[0].width, MAX_NODE_WIDTH);
  assert.equal(setNodeWidth(doc, id, Number.NaN), doc, '非法数值忽略（无宽度节点）');
  assert.equal(setNodeWidth(wide, id, Number.NaN), wide, '非法数值不会清掉已有宽度');

  // 往返保存；越界值解析时夹取；非数字忽略
  const round = parseMind(serializeMind(wide)).doc;
  assert.equal(round.root.children[0].width, 420);
  const raw = JSON.parse(serializeMind(wide));
  raw.root.children[0].width = 5000;
  assert.equal(parseMind(JSON.stringify(raw)).doc.root.children[0].width, MAX_NODE_WIDTH);
  raw.root.children[0].width = '400';
  assert.equal(parseMind(JSON.stringify(raw)).doc.root.children[0].width, undefined);

  // 清除恢复自适应，不落盘多余字段
  const reset = setNodeWidth(wide, id, null);
  assert.equal('width' in reset.root.children[0], false);
  assert.equal('width' in JSON.parse(serializeMind(reset)).root.children[0], false);

  // 改文字 / 改样式保留宽度；重置不存在的节点或无宽度节点是空操作
  assert.equal(updateText(wide, id, '改文字').root.children[0].width, 420);
  assert.equal(setNodeWidth(doc, id, null), doc);
  assert.equal(setNodeWidth(doc, 'nope', 300), doc);
});

test('层级整理：全部折叠 / 展开到第 N 层 / 全部展开（根始终可见）', () => {
  let doc = createDoc('根');
  const a = addChild(doc, doc.root.id, 'A');
  doc = a.doc;
  const a1 = addChild(doc, a.nodeId, 'A1');
  doc = a1.doc;
  doc = addChild(doc, a1.nodeId, 'A11').doc;
  const b = addSibling(doc, a.nodeId, 'B');
  doc = b.doc;
  doc = addChild(doc, b.nodeId, 'B1').doc;
  // 先随意折叠一些节点
  doc = toggleCollapse(doc, a1.nodeId);
  doc = toggleCollapse(doc, b.nodeId);

  const visibleTexts = (d: MindDoc): string[] => flattenVisible(d).map((f) => f.text);

  // 全部折叠：只剩根可见；再折叠是空操作（同一引用）
  const collapsed = collapseAll(doc);
  assert.deepEqual(visibleTexts(collapsed), ['根']);
  assert.equal(collapsed.root.collapsed, true);
  assert.equal(collapsed.root.children[0].collapsed, true);
  assert.equal(collapseAll(collapsed), collapsed);
  // 原文档不被修改
  assert.equal(doc.root.collapsed, undefined);

  // 展开到第 1 层：根 + 一级子节点
  const l1 = expandToDepth(collapsed, 1);
  assert.deepEqual(visibleTexts(l1), ['根', 'A', 'B']);
  assert.equal(expandToDepth(l1, 1), l1);
  // 展开到第 2 层：多出二级
  const l2 = expandToDepth(collapsed, 2);
  assert.deepEqual(visibleTexts(l2), ['根', 'A', 'A1', 'B', 'B1']);
  // 展开到第 3 层：三级也可见
  const l3 = expandToDepth(collapsed, 3);
  assert.deepEqual(visibleTexts(l3), ['根', 'A', 'A1', 'A11', 'B', 'B1']);
  // 第 0 层 / 负数 = 只剩根
  assert.deepEqual(visibleTexts(expandToDepth(l2, 0)), ['根']);
  assert.deepEqual(visibleTexts(expandToDepth(l2, -3)), ['根']);
  // 已展开的节点更深也不被误改
  assert.equal(l3.root.children[0].children[0].children[0].collapsed, undefined);

  // 全部展开：清掉所有折叠标记（含之前手动折叠的深层）
  const expanded = expandAll(doc);
  assert.deepEqual(visibleTexts(expanded), ['根', 'A', 'A1', 'A11', 'B', 'B1']);
  assert.equal(expanded.root.children[0].children[0].children[0].collapsed, undefined);
  assert.equal(expandAll(expanded), expanded);
  // 折叠态不影响非折叠字段
  assert.equal(expanded.root.children[0].text, 'A');

  // 序列化往返保留批量折叠结果
  const round = parseMind(serializeMind(l1)).doc;
  assert.deepEqual(visibleTexts(round), ['根', 'A', 'B']);
});

test('粘贴多行文本：解析 Markdown 列表与缩进层级', () => {
  const items = parseIndentedOutline(
    [
      '- 第一章',
      '  - 第一节',
      '    - 小节 A',
      '    - 小节 B',
      '  - 第二节',
      '- 第二章',
      '  1. 有序项',
      '',
      '     ',
      '+ 第三章',
      '  1) 括号序号',
    ].join('\n'),
  );
  assert.deepEqual(
    items.map((i) => [i.depth, i.text]),
    [
      [0, '第一章'],
      [1, '第一节'],
      [2, '小节 A'],
      [2, '小节 B'],
      [1, '第二节'],
      [0, '第二章'],
      [1, '有序项'],
      [0, '第三章'],
      [1, '括号序号'],
    ],
  );

  // 没有缩进：全部保持第 0 层（平级）
  assert.deepEqual(
    parseIndentedOutline('a\nb\n\nc').map((i) => [i.depth, i.text]),
    [
      [0, 'a'],
      [0, 'b'],
      [0, 'c'],
    ],
  );

  // 制表符缩进按层级展开
  assert.deepEqual(
    parseIndentedOutline('甲\n\t乙\n\t\t丙\n\t丁\n戊').map((i) => i.depth),
    [0, 1, 2, 1, 0],
  );

  // 任务框转删除线；没有文字的列表标记行忽略
  const tasks = parseIndentedOutline('- [ ] 待办\n- [x] 已完成\n- \n* 星号');
  assert.deepEqual(
    tasks.map((i) => [i.text, i.done]),
    [
      ['待办', false],
      ['已完成', true],
      ['星号', undefined],
    ],
  );
});

test('粘贴多行文本：按层级挂成子树（一次生成，父节点自动展开）', () => {
  let doc = createDoc('根');
  const a = addChild(doc, doc.root.id, 'A');
  doc = a.doc;
  doc = toggleCollapse(doc, a.nodeId);
  const raw = ['一级 A', '  二级 A1', '    三级 A11', '  二级 A2', '一级 B'].join('\n');
  const res = pasteIndentedOutline(doc, a.nodeId, raw);
  assert.equal(res.ids.length, 5);
  assert.notEqual(res.doc, doc);
  assert.equal(doc.root.children[0].children.length, 0, '原文档不被修改');

  const target = findNode(res.doc.root, a.nodeId)!;
  assert.equal(target.collapsed, undefined, '粘贴子节点后父节点自动展开');
  assert.deepEqual(
    target.children.map((c) => c.text),
    ['一级 A', '一级 B'],
  );
  const a1 = target.children[0];
  assert.deepEqual(
    a1.children.map((c) => c.text),
    ['二级 A1', '二级 A2'],
  );
  assert.deepEqual(
    a1.children[0].children.map((c) => c.text),
    ['三级 A11'],
  );
  assert.equal(findNode(res.doc.root, res.lastId)!.text, '一级 B');
  // 节点 id 唯一
  assert.equal(new Set(res.ids).size, 5);

  // 无缩进多行：保持平级，全部成为选中节点的直接子节点
  const flat = pasteIndentedOutline(doc, a.nodeId, 'x\ny\nz');
  assert.deepEqual(
    findNode(flat.doc.root, a.nodeId)!.children.map((c) => [c.text, c.children.length]),
    [
      ['x', 0],
      ['y', 0],
      ['z', 0],
    ],
  );

  // 空内容、不存在的父节点：空操作
  assert.equal(pasteIndentedOutline(doc, a.nodeId, ' \n\n').doc, doc);
  assert.equal(pasteIndentedOutline(doc, 'nope', 'x').ids.length, 0);

  // 序列化往返保留层级
  const round = parseMind(serializeMind(res.doc)).doc;
  assert.equal(findNode(round.root, a.nodeId)!.children[0].children[0].children[0].text, '三级 A11');
});

test('调宽吸附：±6px 内吸附到最近的参考宽度', () => {
  assert.equal(WIDTH_SNAP_THRESHOLD, 6);
  assert.deepEqual(snapNodeWidth(200, [150, 300]), { width: 200, snappedTo: null });
  assert.deepEqual(snapNodeWidth(196, [190, 300]), { width: 190, snappedTo: 190 }, '差值恰为 6 吸附');
  assert.deepEqual(snapNodeWidth(197, [190, 300]), { width: 197, snappedTo: null }, '差值 7 不吸附');
  assert.deepEqual(snapNodeWidth(100, [106, 97]), { width: 97, snappedTo: 97 }, '多个命中取最近');
  assert.deepEqual(snapNodeWidth(100, [107], 8), { width: 107, snappedTo: 107 }, '自定义阈值');
  // 参考宽度先夹到合法范围；非法值忽略
  assert.deepEqual(snapNodeWidth(200, [Number.NaN, 0, -10, 202]), { width: 202, snappedTo: 202 });
  assert.equal(snapNodeWidth(50, []).width, MIN_NODE_WIDTH);
  assert.equal(snapNodeWidth(9999, []).width, MAX_NODE_WIDTH);
  assert.deepEqual(snapNodeWidth(720, [718]), { width: 718, snappedTo: 718 });
});
