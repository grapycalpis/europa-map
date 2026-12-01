// 疆域快照幾何與 names 清單的一致性（只讀已 commit 的檔案）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GEO = join(ROOT, 'data/snapshots/geo');
const NAMES = join(ROOT, 'data/snapshots/names');
const ids = existsSync(GEO) ? readdirSync(GEO).filter((f) => f.endsWith('.geojson')).map((f) => f.slice(0, -8)).sort() : [];

test('快照 id 格式為 s<year>，且 geo 與 names 成對', () => {
  for (const id of ids) {
    assert.match(id, /^s-?[1-9]\d*$/, id);
    assert.ok(existsSync(join(NAMES, `${id}.json`)), `缺 names/${id}.json`);
  }
});

for (const id of ids) {
  test(`${id}：geo 與 names 一一對應、座標 1 位小數、依面積排序`, () => {
    const g = JSON.parse(readFileSync(join(GEO, `${id}.geojson`), 'utf8'));
    const n = JSON.parse(readFileSync(join(NAMES, `${id}.json`), 'utf8'));
    assert.equal(g.crs, 'europa-albers-km');
    assert.equal(g.snapshot, id);
    assert.equal(n.snapshot, id);
    assert.equal(n.source, g.source);
    assert.equal(g.features.length, n.features.length);
    assert.ok(Array.isArray(n.dropped));
    // 依 overrides 切出的爭議區（src 不同於快照來源）追加在最後；有切分的快照，被切的 feature 面積變小，
    // 排序是依切分前的面積，所以只對沒有切分的快照檢查遞減
    const isCut = (f) => f.properties.src !== g.source;
    const firstCut = g.features.findIndex(isCut);
    if (firstCut >= 0) assert.ok(g.features.slice(firstCut).every(isCut), '切出的 feature 必須都在最後');
    let prev = Infinity;
    g.features.forEach((f, i) => {
      const p = f.properties, r = n.features[i];
      assert.deepEqual(Object.keys(p), ['NAME', 'SUBJECTO', 'PARTOF', 'BORDERPRECISION', 'src']);
      if (isCut(f)) assert.equal(p.src, 'ne:breakaway_disputed_areas');
      assert.equal(p.NAME, r.name);
      if (firstCut < 0) assert.ok(r.area_km2 <= prev, '依面積由大到小');
      prev = r.area_km2;
      assert.ok(Array.isArray(r.point) && r.point.length === 2);
      assert.ok(['Polygon', 'MultiPolygon'].includes(f.geometry.type));
      const walk = (a) => (typeof a[0] === 'number' ? assert.ok(Math.round(a[0] * 10) / 10 === a[0] && Math.round(a[1] * 10) / 10 === a[1]) : a.forEach(walk));
      walk(f.geometry.coordinates);
    });
  });
}
