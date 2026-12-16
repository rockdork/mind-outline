import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEdgePaths, edgePath } from '../src/render.ts';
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
