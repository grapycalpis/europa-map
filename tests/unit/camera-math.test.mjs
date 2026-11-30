import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as CM from '../../site/js/core/camera-math.js';
import { FRAME } from '../../site/js/core/projection.js';

const VP = { w: 1280, h: 650 };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('zoom = 1 時整個畫框完整放進視窗', () => {
  const cam = CM.clampCamera({ cx: 0, cy: 0, zoom: 1 }, FRAME, VP);
  const vb = CM.viewBoxOf(cam, FRAME, VP);
  assert.ok(vb.w >= FRAME.width - 1e-6 && vb.h >= FRAME.height - 1e-6);
  assert.ok(near(vb.x + vb.w / 2, FRAME.x + FRAME.width / 2));
  assert.ok(near(vb.y + vb.h / 2, FRAME.y + FRAME.height / 2));
});

test('縮放範圍 1–8', () => {
  assert.equal(CM.clampZoom(0.2), 1);
  assert.equal(CM.clampZoom(20), 8);
  assert.equal(CM.clampZoom(NaN), 1);
  const c = CM.zoomAt({ cx: 0, cy: -2000, zoom: 7 }, 4, 100, 100, FRAME, VP);
  assert.equal(c.zoom, 8);
});

test('限制在畫框內：視窗不超出畫框', () => {
  for (const zoom of [1.5, 2, 4, 8]) {
    for (const [cx, cy] of [[-1e5, -1e5], [1e5, 1e5], [-1e5, 1e5], [0, -2000]]) {
      const cam = CM.clampCamera({ cx, cy, zoom }, FRAME, VP);
      const vb = CM.viewBoxOf(cam, FRAME, VP);
      if (vb.w <= FRAME.width) {
        assert.ok(vb.x >= FRAME.x - 1e-6 && vb.x + vb.w <= FRAME.x + FRAME.width + 1e-6, `x zoom=${zoom}`);
      }
      if (vb.h <= FRAME.height) {
        assert.ok(vb.y >= FRAME.y - 1e-6 && vb.y + vb.h <= FRAME.y + FRAME.height + 1e-6, `y zoom=${zoom}`);
      }
    }
  }
});

test('限制在畫框內：pad 允許多看一點', () => {
  const cam = CM.clampCamera({ cx: -1e5, cy: 0, zoom: 4 }, FRAME, VP, 60);
  const vb = CM.viewBoxOf(cam, FRAME, VP);
  assert.ok(near(vb.x, FRAME.x - 60));
});

test('以游標為錨點縮放：錨點下的地圖位置不動', () => {
  const cam = { cx: 200, cy: -2200, zoom: 2.5 };
  for (const [ax, ay] of [[640, 325], [300, 200], [1000, 500]]) {
    for (const f of [1.3, 0.8, 2]) {
      const before = CM.screenToMap(cam, ax, ay, FRAME, VP);
      const next = CM.zoomAt(cam, f, ax, ay, FRAME, VP);
      const after = CM.screenToMap(next, ax, ay, FRAME, VP);
      assert.ok(near(before[0], after[0], 1e-6) && near(before[1], after[1], 1e-6), `anchor ${ax},${ay} f=${f}`);
      assert.ok(near(next.zoom, cam.zoom * f));
    }
  }
});

test('screenToMap 與 mapToScreen 互逆；panBy 讓地圖跟著指標', () => {
  const cam = { cx: 100, cy: -2000, zoom: 3 };
  const [x, y] = CM.screenToMap(cam, 123, 456, FRAME, VP);
  const [px, py] = CM.mapToScreen(cam, x, y, FRAME, VP);
  assert.ok(near(px, 123) && near(py, 456));
  const moved = CM.panBy(cam, 50, -20, FRAME, VP);
  const [qx, qy] = CM.mapToScreen(moved, x, y, FRAME, VP);
  assert.ok(near(qx, 173) && near(qy, 436));
});

test('coverZoom 讓畫框鋪滿視窗', () => {
  const z = CM.coverZoom(FRAME, VP);
  const vb = CM.viewBoxOf({ cx: 0, cy: 0, zoom: z }, FRAME, VP);
  assert.ok(vb.w <= FRAME.width + 1e-6 && vb.h <= FRAME.height + 1e-6);
  assert.ok(near(vb.w, FRAME.width) || near(vb.h, FRAME.height));
});

test('內插與 easing', () => {
  assert.equal(CM.easeOutCubic(0), 0);
  assert.equal(CM.easeOutCubic(1), 1);
  assert.ok(CM.easeOutCubic(0.5) > 0.5);
  const a = { cx: 0, cy: 0, zoom: 1 }, b = { cx: 100, cy: 50, zoom: 4 };
  assert.deepEqual(CM.interpolateCamera(a, b, 0), a);
  assert.deepEqual(CM.interpolateCamera(a, b, 1), b);
  assert.ok(near(CM.interpolateCamera(a, b, 0.5).zoom, 2));
  assert.equal(CM.FLY_MS, 650);
});

test('fitBounds 與 niceScale', () => {
  const b = { x: -200, y: -2300, width: 400, height: 300 };
  const cam = CM.fitBounds(b, FRAME, VP, 20);
  const vb = CM.viewBoxOf(cam, FRAME, VP);
  assert.ok(vb.x <= b.x && vb.x + vb.w >= b.x + b.width && vb.y <= b.y && vb.y + vb.h >= b.y + b.height);
  const s = CM.niceScale(4.84, 100);
  assert.ok([100, 200, 500, 1000].includes(s.km) || s.km === 200);
  assert.ok(s.px > 30 && s.px <= 100);
});
