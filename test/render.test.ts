import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEXT_MAX_WIDTH,
  TEXT_MAX_WIDTH_FLOOR,
  autoNodeBoxWidth,
  autoTextMaxWidth,
  autoTextMaxWidthCss,
  buildEdgePaths,
  buildExportSvg,
  edgePath,
  editorBoxWidth,
  wrapTextLines,
} from '../src/render.ts';
import { addChild, createDoc, layoutTree } from '../src/model.ts';
import type { Rect } from '../src/render.ts';

const rect = (x: number, y: number, w = 100, h = 30): Rect => ({ x, y, width: w, height: h });

test('连线：单个子节点走圆角折线，不画干线', () => {
  const paths = buildEdgePaths(rect(0, 100), [rect(200, 220)]);
  assert.equal(paths.length, 1);
  assert.match(paths[0], /^M 100 115 /);
  assert.ok(paths[0].includes('Q'));
});

test('连线：多个子节点共用一根竖直干线', () => {
  const parent = rect(0, 100);
  const kids = [rect(200, 0), rect(200, 200), rect(200, 400)];
  const paths = buildEdgePaths(parent, kids);
  // 父→干线 1 条 + 子分支 3 条 + 干线 1 条
  assert.equal(paths.length, 5);
  const trunk = paths.find((p) => p.includes('V') && !p.includes('H'))!;
  assert.ok(trunk, '存在竖直干线');
  // 干线裁到首末分支的圆角切点，不能多出越过首末分支的线头
  const m = trunk.match(/^M [\d.]+ ([\d.]+) V ([\d.]+)$/)!;
  const top = Number(m[1]);
  const bottom = Number(m[2]);
  assert.ok(top > 15, `干线上端 ${top} 应在首个子节点中心 15 之下`);
  assert.ok(bottom < 415, `干线下端 ${bottom} 应在末个子节点中心 415 之上`);
  // 但仍须覆盖父节点的接线高度
  assert.ok(top <= 115 && bottom >= 115, '干线须覆盖父节点连线高度');
});

test('连线：每条分支都是小圆角折线（飞书式）', () => {
  const parent = rect(0, 100);
  const kids = [rect(200, 0), rect(200, 200), rect(200, 400)];
  const paths = buildEdgePaths(parent, kids);
  const branches = paths.filter((p) => p.includes('H 200'));
  assert.equal(branches.length, 3);
  assert.ok(
    branches.every((p) => p.includes('Q')),
    '所有分支都应由竖段经小圆角拐向子节点',
  );
});

test('连线：干线 x 落在父与子之间', () => {
  const parent = rect(0, 100);
  const trunk = buildEdgePaths(parent, [rect(300, 0), rect(300, 300)]).find((p) =>
    /^M [\d.]+ [\d.]+ V /.test(p),
  )!;
  const x = Number(trunk.split(' ')[1]);
  assert.ok(x > 100 && x < 300, `干线 x=${x} 应在 100~300 之间`);
});

test('连线：只有一个子节点时 edgePath 与 buildEdgePaths 一致', () => {
  const from = rect(0, 60);
  const to = rect(160, 120);
  assert.equal(edgePath(from, to), buildEdgePaths(from, [to])[0]);
});

test('连线：曲线风格用三次贝塞尔，左右镜像与向下转置均输出合法路径', () => {
  const parent = rect(0, 100);
  const rightKids = [rect(200, 0), rect(200, 200)];
  const curved = buildEdgePaths(parent, rightKids, 'curve');
  assert.equal(curved.length, 2);
  assert.ok(curved.every((p) => p.includes('C')));
  assert.ok(curved.every((p) => /^M [\d.-]+ [\d.-]+ C /.test(p)));
  // 向右的折线仍保留干线
  assert.equal(buildEdgePaths(parent, rightKids, 'elbow').length, 4);
  // 向左：父在右、子在左
  const lParent = rect(300, 100);
  const leftPaths = buildEdgePaths(lParent, [rect(100, 100)], 'elbow');
  assert.ok(leftPaths[0].startsWith('M 300 '), '从父节点左边缘出发');
  assert.ok(leftPaths[0].includes('200'), '到达子节点右边缘 x=200');
  // 向下：结构图父下子，单子成竖线
  const oParent = rect(0, 0);
  const down = buildEdgePaths(oParent, [rect(0, 74)], 'elbow');
  assert.equal(down.length, 1);
  assert.equal(down[0], 'M 50 30 L 50 74');
});

test('连线：无子节点返回空数组', () => {
  assert.deepEqual(buildEdgePaths(rect(0, 0), []), []);
});

test('连线：多子节点时父节点到干线是水平直线，不因均值偏移而拐弯', () => {
  // 子节点分布不均，平均值不等于父节点中心
  const parent = rect(0, 490, 100, 30);
  const kids = [rect(200, 0), rect(200, 110), rect(200, 990)];
  const paths = buildEdgePaths(parent, kids);
  const connector = paths.find((p) => p.startsWith('M 100 505 H '));
  assert.ok(connector, '父节点到干线应有水平直线段');
  assert.ok(!connector!.includes('Q'), '父节点到干线不应拐弯');
});

test('自动宽度上限：宽窗口取 420px，窄窗口按 40vw 收缩且不低于 280px', () => {
  assert.equal(autoTextMaxWidth(1440), TEXT_MAX_WIDTH);
  assert.equal(autoTextMaxWidth(1024), Math.round(1024 * 0.4));
  assert.equal(autoTextMaxWidth(600), TEXT_MAX_WIDTH_FLOOR);
  assert.equal(autoTextMaxWidth(390), TEXT_MAX_WIDTH_FLOOR);
  assert.equal(autoTextMaxWidth(0), TEXT_MAX_WIDTH, '非法视口回退宽窗口上限');
  assert.equal(autoTextMaxWidth(Number.NaN), TEXT_MAX_WIDTH);
});

test('自动宽度 CSS：与常量同源，带图标预留时用 calc 扣除', () => {
  assert.equal(autoTextMaxWidthCss(), 'clamp(280px, 40vw, 420px)');
  assert.equal(autoTextMaxWidthCss(22), 'calc(clamp(280px, 40vw, 420px) - 22px)');
});

test('节点自动宽度：短文本贴合单行，超宽封顶折行，空节点保留最小宽度', () => {
  const chrome = 30;
  assert.equal(autoNodeBoxWidth(80, chrome, 96), 110, '短文本宽度 = 文字宽 + 固定占位');
  assert.equal(autoNodeBoxWidth(0, chrome, 96), 96, '空文本不低于最小宽度');
  assert.equal(autoNodeBoxWidth(600, chrome, 96, 420), 450, '超过 420px 后宽度封顶，改为折行');
  assert.equal(autoNodeBoxWidth(420, chrome, 96, 420), 450, '刚好等于上限时不额外加宽');
});

test('编辑框宽度：随输入实时变宽，到上限封顶；手动固定宽度覆盖自适应', () => {
  const chrome = 30;
  const at = (textWidth: number) => editorBoxWidth(textWidth, chrome, undefined, 96, 420);
  assert.equal(at(40), 96, '很短的输入不低于最小宽度');
  assert.ok(at(120) > at(60), '输入变长时编辑框变宽');
  assert.equal(at(120), 150);
  assert.equal(at(250), 280);
  assert.equal(at(900), 450, '超过最大文字宽度后宽度不再增长（交给折行与增高）');
  assert.equal(editorBoxWidth(900, chrome, 320, 96, 420), 320, '手动固定宽度不随输入变化');
  assert.equal(editorBoxWidth(40, chrome, 320, 96, 420), 320);
});

test('超宽折行：最大宽度内保持单行，超过后按宽度分行', () => {
  // Node 环境没有 canvas，measureTextWidth 回退为每字 14 * 0.6 = 8.4px
  const font = '14px sans-serif';
  const short = '这是一段没有超过最大宽度的短文字';
  assert.equal(wrapTextLines(short, 420, font).length, 1);
  const long = short.repeat(4);
  const lines = wrapTextLines(long, 420, font);
  assert.ok(lines.length > 1, '超过最大宽度后应折成多行');
  for (const l of lines) {
    assert.ok(l.length * 8.4 <= 420, `每行宽度不超过上限：${l}`);
  }
  assert.equal(lines.join(''), long, '折行不丢字');
  // 窄窗口缩小上限后，原本单行的文字会提前折行
  assert.equal(wrapTextLines(short, 280, font).length, 1);
  const medium = short.repeat(5); // 80 字，约 672px：420px 上限折 2 行，280px 上限折 3 行
  assert.ok(wrapTextLines(medium, 280, font).length > wrapTextLines(medium, 420, font).length);
});

test('导出同步形式主题：素简只画根/一级底，卡片全部描边，下划线无框且各层带下划线', () => {
  let doc = createDoc('根');
  doc = addChild(doc, doc.root.id, '一级').doc;
  doc = addChild(doc, doc.root.children[0].id, '二级').doc;
  const layout = layoutTree(doc, () => ({ width: 80, height: 30 }));
  const theme = {
    background: '#ffffff',
    edge: '#999999',
    nodeFill: '#f0f0f0',
    nodeStroke: '#d0d0d0',
    text: '#111111',
    rootFill: '#3366ff',
    rootText: '#ffffff',
    accent: '#123456',
  };

  const simple = buildExportSvg(layout, { ...doc, theme: 'simple' }, theme, 0);
  assert.match(simple, /rx="11" fill="#3366ff"/, '素简根节点实心');
  assert.match(simple, /rx="10" fill="#f0f0f0"/, '素简一级浅底');
  assert.equal((simple.match(/rx="10"/g) ?? []).length, 1, '素简深层不画卡片');

  assert.equal((simple.match(/font-weight="500"/g) ?? []).length, 1, '素简一级字重 500');

  const card = buildExportSvg(layout, { ...doc, theme: 'card' }, theme, 0);
  assert.equal((card.match(/stroke="#d0d0d0"/g) ?? []).length, 2, '卡片主题所有非根节点都描边');
  assert.match(card, /rx="8" fill="#3366ff"/, '卡片主题根节点为实心卡片');
  assert.equal((card.match(/font-weight="600"/g) ?? []).length, 2, '卡片根与一级字重 600');
  assert.equal((card.match(/font-weight="400"/g) ?? []).length, 1, '卡片深层字重 400');

  const underline = buildExportSvg(layout, { ...doc, theme: 'underline' }, theme, 0);
  assert.ok(!/<rect[^>]*rx=/.test(underline), '下划线主题不画任何节点框');
  assert.equal((underline.match(/font-weight="700"/g) ?? []).length, 1, '下划线根字重 700');
  assert.equal((underline.match(/font-weight="600"/g) ?? []).length, 1, '下划线一级字重 600');
  assert.equal((underline.match(/font-weight="400"/g) ?? []).length, 1, '下划线深层字重 400');
  const underlines = underline.match(/<line [^>]*\/>/g) ?? [];
  assert.equal(underlines.length, 3, '下划线主题每个节点都画底线');
  assert.ok(
    underlines.some((l) => l.includes('stroke="#123456"') && l.includes('stroke-width="2"') && l.includes('opacity="1"')),
    '根节点为主题色加粗下划线',
  );
  assert.ok(
    underlines.some((l) => l.includes('stroke="#123456"') && l.includes('stroke-width="2"') && l.includes('opacity="0.6"')),
    '一级节点为主题色下划线',
  );
  assert.ok(
    underlines.some((l) => l.includes('stroke="#111111"') && l.includes('stroke-width="1"') && l.includes('opacity="0.24"')),
    '二级节点为低对比细下划线',
  );
  assert.equal((underline.match(/<text /g) ?? []).length, 3, '节点文字仍全部导出');
});
