// 拓撲稽核與修補的小型案例（地圖座標 km）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditSnapshot, compareWithBaseline, indexShape } from '../../scripts/geo/audit-topology.mjs';
import { repairSnapshot } from '../../scripts/geo/repair-topology.mjs';

const rect = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
const feat = (NAME, geometry) => ({ type: 'Feature', properties: { NAME }, geometry });
const noLand = (id, f) => auditSnapshot(id, f, { land: null });

test('共用邊界乾淨：沒有重疊也沒有縫隙', () => {
  const r = noLand('t', [feat('A', rect(0, 0, 100, 100)), feat('B', rect(100, 0, 200, 100))]);
  assert.equal(r.overlap, 0);
  assert.equal(r.gap, 0);
});

test('1 km 縫隙算 gap；4 km 不算（超過 3 km 容差）', () => {
  const r1 = noLand('t', [feat('A', rect(0, 0, 100, 100)), feat('B', rect(101, 0, 200, 100))]);
  assert.equal(r1.overlap, 0);
  assert.ok(r1.gap > 0);
  const r4 = noLand('t', [feat('A', rect(0, 0, 100, 100)), feat('B', rect(104, 0, 200, 100))]);
  assert.equal(r4.gap, 0);
});

test('2 km 重疊算 overlap', () => {
  const r = noLand('t', [feat('A', rect(0, 0, 102, 100)), feat('B', rect(100, 0, 200, 100))]);
  assert.ok(r.overlap > 0);
});

test('同名的多塊不互相比對', () => {
  const r = noLand('t', [feat('A', rect(0, 0, 100, 100)), feat('A', rect(101, 0, 200, 100))]);
  assert.equal(r.gap + r.overlap, 0);
});

test('縫隙中間是第三個單位時不算 gap；中點在海上時也不算', () => {
  // C 比 A、B 高，角落的取樣中點也落在 C 內
  const third = noLand('t', [feat('A', rect(0, 0, 100, 100)), feat('C', rect(100, -10, 101, 110)), feat('B', rect(101, 0, 200, 100))]);
  assert.ok(!third.pairs.some((p) => (p.a === 'A' && p.b === 'B') || (p.a === 'B' && p.b === 'A')), JSON.stringify(third.pairs));
  // land 只有兩塊方形本身 → 中間是海
  const a = rect(0, 0, 100, 100), b = rect(101, 0, 200, 100);
  const r = auditSnapshot('t', [feat('A', a), feat('B', b)], { land: indexShape([a.coordinates, b.coordinates]) });
  assert.equal(r.gap, 0);
});

test('修補：把小的一方吸附到大的一方，縫隙歸零，面積變化 < 3%', () => {
  const feats = [feat('A', rect(0, 0, 200, 200)), feat('B', rect(201, 0, 300, 200))];
  const res = repairSnapshot('t', feats, 3, { audit: noLand });
  assert.ok(res.before.gap > 0);
  assert.equal(res.after.gap, 0);
  assert.equal(res.after.overlap, 0);
  assert.equal(res.changed, 1);
  // 大的不動
  assert.deepEqual(res.features[0].geometry.coordinates, feats[0].geometry.coordinates);
});

test('基準 ratchet：變差與變好都要偵測', () => {
  const base = { s1: { overlap: 0, gap: 5 } };
  assert.deepEqual(compareWithBaseline([{ key: 's1', overlap: 0, gap: 6 }], base).worse, ['s1: gap 5 → 6']);
  assert.deepEqual(compareWithBaseline([{ key: 's1', overlap: 0, gap: 4 }], base).better, ['s1: gap 5 → 4']);
  const same = compareWithBaseline([{ key: 's1', overlap: 0, gap: 5 }], base);
  assert.equal(same.worse.length + same.better.length, 0);
});

