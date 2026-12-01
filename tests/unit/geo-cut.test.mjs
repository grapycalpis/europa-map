// prepare-snapshot 的爭議區切分（cutFeatures）：經緯度小型案例。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutFeatures } from '../../scripts/geo/prepare-snapshot.mjs';
import { project } from '../../site/js/core/projection.js';

const box = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
const feat = (NAME, _fid, geometry) => ({ type: 'Feature', properties: { NAME, _fid }, geometry });
const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
// 投影後的面積（km²），只用來比較相對大小
function area(g) {
  let s = 0;
  for (const p of polys(g)) {
    p.forEach((ring, k) => {
      const r = ring.map(([x, y]) => project(x, y));
      let a = 0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
      s += (k ? -1 : 1) * Math.abs(a / 2);
    });
  }
  return s;
}
const bboxOf = (g) => {
  const pts = polys(g).flat(2);
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
};
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

const base = () => [
  feat('A', 0, box(10, 45, 11, 46)),
  feat('B', 1, box(11, 45, 12, 46)),
  feat('C', 2, box(13, 45, 14, 46)),
];
const cutGeom = box(10.5, 45, 11.5, 46);
const props = { NAME: 'Disputed', SUBJECTO: null, PARTOF: null, BORDERPRECISION: 3, src: 'ne:breakaway_disputed_areas' };

test('只從 from 指定的 feature 切出；其他 feature 不動，順序與 _fid 保留', async () => {
  const { features, added } = await cutFeatures(base(), [{ geometry: cutGeom, from: ['A'], props }]);
  assert.deepEqual(features.map((f) => [f.properties.NAME, f.properties._fid]), [['A', 0], ['B', 1], ['C', 2]]);
  assert.ok(near(bboxOf(features[0].geometry), [10, 45, 10.5, 46]), '被切的 A 剩下西半');
  assert.ok(near(bboxOf(features[1].geometry), [11, 45, 12, 46]), 'B 不在 from 內，不動');
  assert.equal(added.length, 1);
  assert.equal(added[0].properties.NAME, 'Disputed');
  assert.equal(added[0].properties.src, 'ne:breakaway_disputed_areas');
  assert.equal(added[0].properties._fid, 'cut0');
  assert.ok(near(bboxOf(added[0].geometry), [10.5, 45, 11, 46]), '新 feature = A ∩ 爭議區');
  const total = area(features[0].geometry) + area(added[0].geometry);
  assert.ok(Math.abs(total - area(box(10, 45, 11, 46))) < 1e-3 * total, '切分前後面積守恆（容許切點造成的弦差）');
});

test('沒有 from 時從所有相交的 feature 切出，新 feature 溶解成一塊', async () => {
  const { features, added } = await cutFeatures(base(), [{ geometry: cutGeom, props }]);
  assert.ok(near(bboxOf(features[0].geometry), [10, 45, 10.5, 46]));
  assert.ok(near(bboxOf(features[1].geometry), [11.5, 45, 12, 46]));
  assert.ok(near(bboxOf(features[2].geometry), [13, 45, 14, 46]));
  assert.equal(added[0].geometry.type, 'Polygon', '跨兩國的爭議區溶解成一塊');
  assert.ok(near(bboxOf(added[0].geometry), [10.5, 45, 11.5, 46]));
});

test('整個被切光的 feature 會消失；多個 cut 依序追加', async () => {
  const { features, added } = await cutFeatures(base(), [
    { geometry: box(12.9, 44.9, 14.1, 46.1), from: ['C'], props: { ...props, NAME: 'All of C' } },
    { geometry: cutGeom, from: ['B'], props: { ...props, NAME: 'Part of B' } },
  ]);
  assert.deepEqual(features.map((f) => f.properties.NAME), ['A', 'B']);
  assert.deepEqual(added.map((f) => [f.properties.NAME, f.properties._fid]), [['All of C', 'cut0'], ['Part of B', 'cut1']]);
  assert.ok(near(bboxOf(added[0].geometry), [13, 45, 14, 46]));
  assert.ok(near(bboxOf(features[1].geometry), [11.5, 45, 12, 46]));
});

test('from 指定的 feature 不存在時，不產生新 feature', async () => {
  const { features, added } = await cutFeatures(base(), [{ geometry: cutGeom, from: ['Nowhere'], props }]);
  assert.equal(features.length, 3);
  assert.deepEqual(added, [null]);
});
