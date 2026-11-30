// 投影一致性：scripts/geo/terrain.py（Python）與 site/js/core/projection.js（JS）必須逐點一致。
// CI 沒有 Python，所以這裡只讀 Python 預先輸出的 fixture（data/basemap/projection-fixture.json），不呼叫 Python。
// 重新產生 fixture：uv run scripts/geo/terrain.py --fixture-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, unproject, PROJ } from '../../site/js/core/projection.js';

const fx = JSON.parse(readFileSync(new URL('../../data/basemap/projection-fixture.json', import.meta.url), 'utf8'));

test('fixture 的投影參數與 projection.js 相同', () => {
  for (const k of ['R', 'lon0', 'lat0', 'lat1', 'lat2']) assert.equal(fx.params[k], PROJ[k], k);
  assert.equal(fx.crs, 'europa-albers-km');
  assert.ok(fx.project.length >= 20, '至少 20 個正算測試點');
});

test('正算：Python 與 JS 誤差 < 1e-6 km', () => {
  for (const p of fx.project) {
    const [x, y] = project(p.lon, p.lat);
    assert.ok(Math.abs(x - p.x) < 1e-6 && Math.abs(y - p.y) < 1e-6, `${p.name}: JS (${x}, ${y}) vs Py (${p.x}, ${p.y})`);
  }
});

test('反算：Python 與 JS 誤差 < 1e-9 度', () => {
  for (const p of fx.unproject) {
    const [lon, lat] = unproject(p.x, p.y);
    assert.ok(Math.abs(lon - p.lon) < 1e-9 && Math.abs(lat - p.lat) < 1e-9, `(${p.x}, ${p.y}): JS (${lon}, ${lat}) vs Py (${p.lon}, ${p.lat})`);
  }
});
