import test from 'node:test';
import assert from 'node:assert/strict';
import { addChild, createDoc, updateText, type MindDoc } from '../src/model.ts';
import {
  PERSIST_UNDO_MAX_BYTES,
  PERSIST_UNDO_MAX_ITEMS,
  decodeUndoCache,
  encodeUndoCache,
  undoCacheKey,
} from '../src/undoStore.ts';

function states(n: number): MindDoc[] {
  let doc = createDoc('根');
  const out: MindDoc[] = [doc];
  for (let i = 0; i < n; i += 1) {
    const res = addChild(doc, doc.root.id, `节点 ${i}`);
    doc = res.doc;
    out.push(doc);
  }
  return out;
}

test('撤销缓存键：稳定、随路径区分、只含安全字符', () => {
  const a = undoCacheKey('目录/方案.mind');
  assert.equal(a, undoCacheKey('目录/方案.mind'));
  assert.match(a, /^u-[0-9a-f]{16}$/);
  assert.notEqual(a, undoCacheKey('目录/方案 2.mind'));
  assert.notEqual(a, undoCacheKey('other/方案.mind'));
});

test('撤销缓存：编码 / 解码往返，保留 undo 与 redo 栈顺序', () => {
  const list = states(6);
  const doc = list[2];
  const undo = [list[0], list[1]];
  const redo = [list[4], list[5]];
  const json = encodeUndoCache('a/b.mind', doc, undo, redo);
  assert.ok(json);
  const decoded = decodeUndoCache(json!, 'a/b.mind', doc);
  assert.ok(decoded);
  assert.deepEqual(decoded!.undo.map((d) => d.root.children.length), [0, 1]);
  assert.deepEqual(decoded!.redo.map((d) => d.root.children.length), [4, 5]);
  // 快照里带完整节点内容
  assert.equal(decoded!.undo[1].root.children[0].text, '节点 0');
});

test('撤销缓存：空栈不落盘；路径或文档内容对不上则放弃恢复', () => {
  const list = states(2);
  const doc = list[2];
  assert.equal(encodeUndoCache('a.mind', doc, [], []), null);

  const json = encodeUndoCache('a.mind', doc, [list[0]], [list[1]])!;
  assert.equal(decodeUndoCache(json, 'b.mind', doc), null, '路径不匹配');
  // 文件在关闭期间被外部改过：文档文本与缓存记录不一致，不恢复旧历史
  const edited = updateText(doc, doc.root.children[0].id, '外部改动');
  assert.equal(decodeUndoCache(json, 'a.mind', edited), null);

  // 损坏 / 非法缓存返回 null，不抛错
  assert.equal(decodeUndoCache('', 'a.mind', doc), null);
  assert.equal(decodeUndoCache('{not json', 'a.mind', doc), null);
  assert.equal(decodeUndoCache('null', 'a.mind', doc), null);
  assert.equal(decodeUndoCache(JSON.stringify({ format: 'other', version: 1 }), 'a.mind', doc), null);
  const badSnap = JSON.parse(json);
  badSnap.undo = ['{broken'];
  assert.equal(decodeUndoCache(JSON.stringify(badSnap), 'a.mind', doc), null);
  badSnap.undo = [123];
  assert.equal(decodeUndoCache(JSON.stringify(badSnap), 'a.mind', doc), null);
});

test('撤销缓存：步数上限丢最旧快照，保留最近若干步', () => {
  const list = states(29);
  const doc = list[29];
  const undo = list.slice(0, 29); // 29 步
  const json = encodeUndoCache('cap.mind', doc, undo, [], { maxItems: PERSIST_UNDO_MAX_ITEMS })!;
  const decoded = decodeUndoCache(json, 'cap.mind', doc)!;
  assert.equal(decoded.undo.length, PERSIST_UNDO_MAX_ITEMS);
  // 保留的是最新的 20 步（栈顶仍是第 28 步，可连续撤销到第 9 步）
  assert.equal(decoded.undo.length - 1, PERSIST_UNDO_MAX_ITEMS - 1);
  assert.equal(decoded.undo[decoded.undo.length - 1].root.children.length, 28);
  assert.equal(decoded.undo[0].root.children.length, 29 - PERSIST_UNDO_MAX_ITEMS);
  // redo 保留离现在最近的（栈顶不变）
  const redo = states(24).slice(1); // 24 个未来状态（子节点数 1..24）
  const json2 = encodeUndoCache('cap2.mind', createDoc('根'), [], redo)!;
  const decoded2 = decodeUndoCache(json2, 'cap2.mind', createDoc('根'));
  assert.equal(decoded2, null, '当前文档与写入时不一致时放弃（这里根 id 不同）');
  const base = createDoc('根');
  const json3 = encodeUndoCache('cap3.mind', base, [], redo)!;
  const d3 = decodeUndoCache(json3, 'cap3.mind', base)!;
  assert.equal(d3.redo.length, PERSIST_UNDO_MAX_ITEMS);
  assert.equal(d3.redo[d3.redo.length - 1].root.children.length, 24, '栈顶（下一步重做）保留');
});

test('撤销缓存：字节上限触发裁剪，最旧快照先丢且总大小不超上限', () => {
  const list = states(10);
  const doc = list[10];
  const json = encodeUndoCache('bytes.mind', doc, list.slice(0, 10), [], { maxBytes: 3000 })!;
  assert.ok(new TextEncoder().encode(json).length <= 3000);
  const decoded = decodeUndoCache(json, 'bytes.mind', doc)!;
  assert.ok(decoded.undo.length >= 1);
  assert.ok(decoded.undo.length < 10, '确实裁剪了最旧的快照');
  assert.equal(decoded.undo[decoded.undo.length - 1].root.children.length, 9, '最新的撤销步保留');
  // 上限小到连一条快照都放不下：返回 null
  assert.equal(encodeUndoCache('bytes.mind', doc, [list[0]], [], { maxBytes: 10 }), null);
  assert.ok(PERSIST_UNDO_MAX_BYTES >= 64 * 1024);
});
