import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sortSnapshots, selectSnapshot, distanceToSnapshot, neighborSnapshots, lifecycle, resolveFill, hashColor, PALETTE,
  drawOrder, rankVisible, memberRankVisible, labelPriority, labelSize, isDependent,
} from '../../site/js/core/snapshots.js';

const LIST = sortSnapshots([
  { id: 's1815', year: 1815, from: 1815, to: 1830 },
  { id: 's-500', year: -500, from: -509, to: -400 },
  { id: 's-1', year: -1, from: -30, to: 14 },
  { id: 's1000', year: 1000, from: 962, to: 1050 },
  { id: 's1880', year: 1880, from: 1871, to: 1914 },
]);
const pick = (y) => selectSnapshot(LIST, y);

test('依 from 排序', () => {
  assert.deepEqual(LIST.map((s) => s.id), ['s-500', 's-1', 's1000', 's1815', 's1880']);
});

test('落在 [from, to) 內：exact', () => {
  assert.equal(pick(1815).snapshot.id, 's1815');
  assert.equal(pick(1829).snapshot.id, 's1815');
  assert.ok(pick(1829).exact);
  assert.equal(pick(-509).snapshot.id, 's-500');
  assert.equal(pick(-401).snapshot.id, 's-500');
});

test('邊界：to 不含', () => {
  const r = pick(1830);
  assert.equal(r.snapshot.id, 's1815');
  assert.equal(r.exact, false);
  assert.equal(r.distance, 1);
  assert.equal(pick(-400).exact, false);
});

test('跨 0 年：區間 [-30, 14) 包含西元前 1 年與西元 1 年', () => {
  for (const y of [-30, -1, 1, 13]) assert.equal(pick(y).snapshot.id, 's-1', `y=${y}`);
  assert.ok(pick(1).exact);
  assert.equal(distanceToSnapshot({ from: 1, to: 10 }, -1), 1, '西元前 1 年到西元 1 年只差 1 年');
  assert.equal(distanceToSnapshot({ from: -10, to: -1 }, 1), 2, '區間最後一年是西元前 2 年');
});

test('空檔：取區間最接近的一張，並標示非 exact', () => {
  let r = pick(1840); // 距 s1815 的最後一年 1829 為 11，距 s1880 的 1871 為 31
  assert.equal(r.snapshot.id, 's1815');
  assert.equal(r.exact, false);
  assert.equal(r.distance, 11);
  r = pick(1860); // 31 vs 11
  assert.equal(r.snapshot.id, 's1880');
  r = pick(500); // 距 s-1 的 13 為 487；距 s1000 的 962 為 462
  assert.equal(r.snapshot.id, 's1000');
  r = pick(2026);
  assert.equal(r.snapshot.id, 's1880');
  assert.equal(r.distance, 2026 - 1913);
});

test('空檔：同距離取較早的', () => {
  const list = sortSnapshots([{ id: 'a', from: 1, to: 11 }, { id: 'b', from: 21, to: 30 }]);
  // 區間 a 的最後一年 10，b 從 21；15 距兩者皆為 5
  assert.equal(selectSnapshot(list, 15).snapshot.id, 'a');
  assert.equal(selectSnapshot(list, 16).snapshot.id, 'b');
});

test('沒有快照或年份非法時回傳 null', () => {
  assert.equal(selectSnapshot([], 1815), null);
  assert.equal(selectSnapshot(null, 1815), null);
  assert.equal(selectSnapshot(LIST, NaN), null);
});

test('相鄰快照', () => {
  const r = pick(1815);
  assert.deepEqual(neighborSnapshots(LIST, r.index).map((s) => s.id), ['s1000', 's1880']);
  assert.deepEqual(neighborSnapshots(LIST, 0).map((s) => s.id), ['s-1']);
});

test('生命週期：年份晚於 end 才畫暗', () => {
  assert.deepEqual(lifecycle({ end: 1806 }, 1806), { ended: false, endYear: 1806 });
  assert.deepEqual(lifecycle({ end: 1806 }, 1807), { ended: true, endYear: 1806 });
  assert.deepEqual(lifecycle({ end: null }, 2000), { ended: false, endYear: null });
  assert.equal(lifecycle({ end: -27 }, 1).ended, true);
});

test('填色：附庸與朝貢用宗主色相', () => {
  const byId = new Map([['ottoman-empire', { id: 'ottoman-empire', color: '#aa5533' }]]);
  assert.equal(resolveFill({ id: 'tunis', rel: 'vassal', suz: 'ottoman-empire', color: '#000000' }, byId), '#aa5533');
  assert.equal(resolveFill({ id: 'x', rel: 'tributary', suz: 'ottoman-empire' }, byId), '#aa5533');
  assert.equal(resolveFill({ id: 'x', rel: 'sovereign', color: '#123456' }, byId), '#123456');
  assert.equal(resolveFill({ id: 'x', rel: 'vassal', suz: 'missing', color: '#123456' }, byId), '#123456');
  assert.ok(PALETTE.includes(resolveFill({ id: 'no-color' }, byId)));
  assert.equal(hashColor('abc'), hashColor('abc'));
  assert.ok(isDependent({ rel: 'vassal', suz: 'a' }));
  assert.ok(!isDependent({ rel: 'personal-union', suz: 'a' }));
});

test('繪製順序：culture 在前，state 依面積由大到小', () => {
  const order = drawOrder([
    { id: 'small', kind: 'state', area: 10 },
    { id: 'cul', kind: 'culture', area: 999 },
    { id: 'big', kind: 'state', area: 1000 },
  ]).map((p) => p.id);
  assert.deepEqual(order, ['cul', 'big', 'small']);
});

test('標籤顯示門檻與優先序', () => {
  assert.ok(rankVisible(1, 1) && rankVisible(2, 1) && !rankVisible(3, 1));
  assert.ok(rankVisible(3, 2) && !rankVisible(4, 2));
  assert.ok(rankVisible(4, 3));
  assert.ok(memberRankVisible(2, 1) && !memberRankVisible(3, 2) && memberRankVisible(4, 3));
  assert.ok(labelPriority({ rank: 1, area: 1000 }) < labelPriority({ rank: 2, area: 5e6 }));
  assert.ok(labelPriority({ rank: 2, area: 5e5 }) < labelPriority({ rank: 2, area: 1e4 }));
  assert.ok(labelSize(7e6, 4.8) > labelSize(1e4, 4.8));
  assert.ok(labelSize(1e4, 1) > labelSize(1e4, 4.8));
  assert.equal(labelSize(1e9, 0.1), 22);
  assert.equal(labelSize(1, 10), 10.5);
});
