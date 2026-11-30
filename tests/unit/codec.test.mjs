import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeLine, decodeLine } from '../../site/js/core/codec.js';

test('codec 來回轉換在 0.1 km 量化內不失真', () => {
  const pts = [[-2799.96, -4800], [0, 0], [3399.94, 399.9], [12.34, -56.78], [12.34, -56.78], [-0.05, 0.05]];
  const flat = decodeLine(encodeLine(pts));
  const dedup = [[-2799.96, -4800], [0, 0], [3399.94, 399.9], [12.34, -56.78], [-0.05, 0.05]];
  assert.equal(flat.length, dedup.length * 2);
  dedup.forEach(([x, y], i) => {
    assert.ok(Math.abs(flat[2 * i] - x) <= 0.05 + 1e-9);
    assert.ok(Math.abs(flat[2 * i + 1] - y) <= 0.05 + 1e-9);
  });
});

test('codec 輸出只含 JSON 安全字元', () => {
  const s = encodeLine([[1e4, -1e4], [-1e4, 1e4], [0.1, 0.2]]);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
});
