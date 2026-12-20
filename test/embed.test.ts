import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMBED_DEFAULT_HEIGHT,
  EMBED_MAX_K,
  EMBED_MIN_K,
  embedPanBy,
  embedTransform,
  embedViewportSize,
  embedZoomAt,
  fitScale,
  initialViewState,
  parseEmbedSize,
  parseSizeToken,
} from '../src/embed.ts';

function fakeEl(attrs: Record<string, string | null>) {
  return { getAttribute: (name: string) => attrs[name] ?? null };
}

test('parseSizeToken：宽度 / 宽x高 / 非法值', () => {
  assert.deepEqual(parseSizeToken('400'), { width: 400, height: 0 });
  assert.deepEqual(parseSizeToken(' 400 x 300 '), { width: 400, height: 300 });
  assert.equal(parseSizeToken('400x'), null);
  assert.equal(parseSizeToken('abc'), null);
  assert.equal(parseSizeToken('0'), null);
  assert.equal(parseSizeToken(''), null);
});

test('parseEmbedSize：优先读 width / height 属性，退化读 alt', () => {
  assert.deepEqual(parseEmbedSize(fakeEl({ width: '300' })), { width: 300, height: 0 });
  assert.deepEqual(parseEmbedSize(fakeEl({ width: '320', height: '200' })), { width: 320, height: 200 });
  assert.deepEqual(parseEmbedSize(fakeEl({ alt: '400' })), { width: 400, height: 0 });
  assert.deepEqual(parseEmbedSize(fakeEl({ alt: '说明|360' })), { width: 360, height: 0 });
  assert.deepEqual(parseEmbedSize(fakeEl({ alt: '400x300' })), { width: 400, height: 300 });
  assert.deepEqual(parseEmbedSize(fakeEl({ alt: '普通说明' })), { width: 0, height: 0 });
  assert.deepEqual(parseEmbedSize(fakeEl({})), { width: 0, height: 0 });
});

test('embedViewportSize：默认 / 只宽 / 宽高 / 只高', () => {
  assert.deepEqual(embedViewportSize(645, 386, { width: 0, height: 0 }), {
    width: 0,
    height: EMBED_DEFAULT_HEIGHT,
    customWidth: false,
  });
  const byWidth = embedViewportSize(645, 386, { width: 300, height: 0 });
  assert.equal(byWidth.width, 300);
  assert.equal(byWidth.height, 180); // 300 * 386 / 645
  assert.equal(byWidth.customWidth, true);
  assert.deepEqual(embedViewportSize(645, 386, { width: 300, height: 250 }), {
    width: 300,
    height: 250,
    customWidth: true,
  });
  assert.deepEqual(embedViewportSize(645, 386, { width: 0, height: 420 }), {
    width: 0,
    height: 420,
    customWidth: false,
  });
});

test('fitScale + embedTransform：适应窗口后内容居中', () => {
  const fit = fitScale(600, 300, 300, 300);
  assert.equal(fit, 0.5);
  const state = initialViewState(600, 300);
  const t = embedTransform(state, fit, 300, 300);
  assert.equal(t.scale, 0.5);
  assert.equal(t.tx, 0);
  assert.equal(t.ty, 75);
});

test('embedZoomAt：以光标为锚点缩放，锚点下的内容不动', () => {
  const fit = 0.5;
  const vw = 400;
  const vh = 300;
  const state = initialViewState(600, 300);
  const px = 120;
  const py = 80;
  const before = embedTransform(state, fit, vw, vh);
  const ux = (px - before.tx) / before.scale;
  const uy = (py - before.ty) / before.scale;

  const zoomed = embedZoomAt(state, fit, vw, vh, px, py, 2);
  assert.equal(zoomed.k, 2);
  const after = embedTransform(zoomed, fit, vw, vh);
  assert.ok(Math.abs((px - after.tx) / after.scale - ux) < 1e-9);
  assert.ok(Math.abs((py - after.ty) / after.scale - uy) < 1e-9);
});

test('embedZoomAt：缩放倍数有上下限', () => {
  const state = initialViewState(600, 300);
  const maxed = embedZoomAt(state, 0.5, 400, 300, 200, 150, 100);
  assert.equal(maxed.k, EMBED_MAX_K);
  const mined = embedZoomAt(state, 0.5, 400, 300, 200, 150, 0.0001);
  assert.equal(mined.k, EMBED_MIN_K);
});

test('embedPanBy：向右拖动内容，视口中心对应的内容坐标左移', () => {
  const state = { k: 2, cx: 300, cy: 150 };
  const panned = embedPanBy(state, 0.5, 40, -20);
  // scale = fit * k = 1；cx - dx/scale = 260，cy - dy/scale = 170
  assert.deepEqual(panned, { k: 2, cx: 260, cy: 170 });
});