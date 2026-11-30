import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScale, yearToFrac, fracToYear, allocate } from '../../site/js/core/timescale.js';

test('allocate：依比例但有最小寬度，總和為 1', () => {
  const f = allocate([985, 1016, 297, 237], 0.14);
  assert.ok(Math.abs(f.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(f.every((x) => x >= 0.14 - 1e-9));
  assert.ok(f[1] > f[0], '中世紀比古典長');
  assert.equal(f[2], 0.14);
  assert.equal(f[3], 0.14);
});

test('刻度：分段相接、頭尾為 0 與 1', () => {
  const s = buildScale(-509, 2026);
  assert.equal(s.segments.length, 4);
  assert.equal(s.segments[0].f0, 0);
  assert.equal(s.segments[3].f1, 1);
  for (let i = 1; i < 4; i++) assert.equal(s.segments[i].f0, s.segments[i - 1].f1);
  assert.equal(yearToFrac(s, -509), 0);
  assert.equal(yearToFrac(s, 2026), 1);
  assert.ok(Math.abs(yearToFrac(s, 476) - s.segments[1].f0) < 1e-12);
  assert.ok(Math.abs(yearToFrac(s, 1789) - s.segments[3].f0) < 1e-12);
});

test('刻度：單調遞增，西元前 1 年與西元 1 年相鄰', () => {
  const s = buildScale(-509, 2026);
  let prev = -1;
  for (let y = -509; y <= 2026; y++) {
    if (y === 0) continue;
    const f = yearToFrac(s, y);
    assert.ok(f > prev, `y=${y}`);
    prev = f;
  }
  const step = yearToFrac(s, -2) - yearToFrac(s, -3);
  assert.ok(Math.abs(yearToFrac(s, 1) - yearToFrac(s, -1) - step) < 1e-9);
});

test('刻度：位置 → 年份往返，且不會回傳 0', () => {
  const s = buildScale(-509, 2026);
  for (const y of [-509, -216, -44, -1, 1, 476, 800, 1492, 1648, 1789, 1815, 1914, 2026]) {
    assert.equal(fracToYear(s, yearToFrac(s, y)), y, `y=${y}`);
  }
  for (let i = 0; i <= 1000; i++) assert.notEqual(fracToYear(s, i / 1000), 0);
  assert.equal(fracToYear(s, -0.5), -509);
  assert.equal(fracToYear(s, 1.5), 2026);
});
