// 底圖向量與地形索引的資料契約檢查（只讀已 commit 的檔案，不連網、不呼叫 Python）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRAME } from '../../site/js/core/projection.js';
import { decodeLine } from '../../site/js/core/codec.js';
import { buildBasemap } from '../../scripts/build/basemap.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const layer = (n) => JSON.parse(readFileSync(join(ROOT, 'data/basemap', `${n}.geojson`), 'utf8'));
const MARGIN = 150;

function* coords(g) {
  const walk = function* (a) { if (typeof a[0] === 'number') yield a; else for (const b of a) yield* walk(b); };
  yield* walk(g.coordinates);
}

test('底圖 GeoJSON：crs、1 位小數、落在畫框附近', () => {
  for (const n of ['land', 'lakes', 'rivers']) {
    const g = layer(n);
    assert.equal(g.crs, 'europa-albers-km', n);
    assert.ok(g.features.length > 0, n);
    for (const f of g.features) for (const [x, y] of coords(f.geometry)) {
      assert.equal(Math.round(x * 10) / 10, x);
      assert.equal(Math.round(y * 10) / 10, y);
      assert.ok(x >= FRAME.x - MARGIN && x <= FRAME.x + FRAME.width + MARGIN && y >= FRAME.y - MARGIN && y <= FRAME.y + FRAME.height + MARGIN, `${n} (${x}, ${y})`);
    }
  }
});

test('河流：20–35 條，properties 為 {name_en, name_zh, rank}', () => {
  const rv = layer('rivers').features;
  assert.ok(rv.length >= 20 && rv.length <= 35, `${rv.length} 條`);
  for (const { properties: p } of rv) {
    assert.ok(p.name_en && p.name_zh && [1, 2, 3].includes(p.rank), JSON.stringify(p));
  }
  for (const en of ['Rhine', 'Danube', 'Rhône', 'Po', 'Tiber', 'Nile', 'Tigris', 'Euphrates']) assert.ok(rv.some((f) => f.properties.name_en === en), en);
});

test('buildBasemap：輸出符合契約且可解碼', async () => {
  const out = await mkdtemp(join(tmpdir(), 'europa-basemap-'));
  try {
    await buildBasemap({ root: ROOT, out, cfg: {}, check: true, log: () => {} });
    const d = JSON.parse(await readFile(join(out, 'data/basemap.json'), 'utf8'));
    assert.equal(d.v, 1);
    assert.equal(d.crs, 'europa-albers-km');
    assert.equal(d.q, 10);
    for (const k of ['land', 'lakes']) {
      assert.ok(Array.isArray(d[k]) && d[k].length > 0);
      for (const poly of d[k]) {
        assert.ok(Array.isArray(poly) && poly.length >= 1);
        for (const ring of poly) assert.ok(decodeLine(ring).length >= 6, `${k} 環至少 3 點`);
      }
    }
    for (const r of d.rivers) {
      assert.deepEqual(Object.keys(r), ['en', 'zh', 'r', 'l']);
      for (const l of r.l) assert.ok(decodeLine(l).length >= 4);
    }
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test('地形 index.json：契約與圖磚檔案存在', () => {
  const p = join(ROOT, 'site/assets/terrain/index.json');
  const idx = JSON.parse(readFileSync(p, 'utf8'));
  assert.deepEqual(idx.frame, { x: FRAME.x, y: FRAME.y, width: FRAME.width, height: FRAME.height });
  assert.deepEqual(idx.overview, { src: 'overview.webp', w: 2048, h: 1718 });
  assert.deepEqual(idx.mobile, { src: 'overview-mobile.webp', w: 1024, h: 859 });
  assert.equal(idx.tileSize, 512);
  assert.ok(idx.levels.length >= 1);
  for (const lv of idx.levels) {
    assert.ok(lv.kmPerPx >= 1.5 - 1e-9, '不得超過來源原生解析度');
    assert.ok(lv.cols * idx.tileSize * lv.kmPerPx >= FRAME.width && lv.rows * idx.tileSize * lv.kmPerPx >= FRAME.height);
    for (const [x, y] of lv.tiles) {
      assert.ok(x >= 0 && x < lv.cols && y >= 0 && y < lv.rows);
      assert.ok(existsSync(join(ROOT, 'site/assets/terrain/t', String(lv.z), String(x), `${y}.webp`)), `${lv.z}/${x}/${y}`);
    }
  }
});
