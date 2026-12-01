// buildSnapshots：以小型夾具驗證 #i 優先、合併、merge_into、drop、母體溶解、文化區、名稱與色調來源、index.json。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSnapshots, colorFor, PALETTE, slugify } from '../../scripts/build/snapshots.mjs';
import { decodeLine } from '../../site/js/core/codec.js';

const sq = (x, y, s = 100) => ({ type: 'Polygon', coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]] });
const feat = (NAME, geometry) => ({ type: 'Feature', properties: { NAME, SUBJECTO: null, PARTOF: null, BORDERPRECISION: 1, src: 'test' }, geometry });
const geo = (id, features) => ({ type: 'FeatureCollection', crs: 'europa-albers-km', snapshot: id, source: 'test', features });

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'europa-snap-'));
  const w = async (rel, obj) => { await mkdir(join(root, rel, '..'), { recursive: true }); await writeFile(join(root, rel), JSON.stringify(obj)); };
  await w('data/snapshots/geo/s100.geojson', geo('s100', [
    feat('A', sq(0, 0)),          // 0
    feat('A', sq(100, 0)),        // 1：與 0 相鄰，應溶解成一塊
    feat('B', sq(0, 100)),        // 2：#2 指定給 c-polity（優先於 NAME）
    feat('B', sq(100, 100)),      // 3
    feat('X', sq(200, 0)),        // 4：merge_into A
    feat('?', sq(300, 0)),        // 5：drop
    feat(null, sq(0, 300)),       // 6：無名 → "" → 文化區
    feat('M1', sq(400, 0)),       // 7：成員
    feat('M2', sq(500, 0)),       // 8：成員；母體 empire-p 沒有自己的 feature
    feat('Z', sq(700, 0)),        // 9：沒有對應
  ]));
  await w('data/snapshots/maps/s100.json', { snapshot: 's100', source: 'test', map: {
    A: { polity: 'a-polity', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1, group: 'g-states' },
    '#2': { polity: 'c-polity', level: 0, relation: 'vassal', kind: 'state', label_rank: 3, suzerain: 'a-polity' },
    B: { polity: 'b-polity', level: 0, relation: 'sovereign', kind: 'state', label_rank: 2, group: 'g-states' },
    X: { merge_into: 'A' },
    '?': { drop: true },
    '': { polity: null, kind: 'culture', label: { zh: '某文化', en: 'Foo Culture' } },
    M1: { polity: 'm1', level: 1, parent: 'empire-p', relation: 'member', kind: 'state', label_rank: 4 },
    M2: { polity: 'm2', level: 1, parent: 'empire-p', relation: 'member', kind: 'state', label_rank: 4 },
  } });
  await w('data/snapshots/meta/s100.json', { id: 's100', year: 100, from: 50, to: 150, source: 'test', caption: { zh: '百年', en: 'AD 100' } });
  // 第二個快照涵蓋 1815 → first
  await w('data/snapshots/geo/s1815.geojson', geo('s1815', [feat('A', sq(0, 0))]));
  await w('data/snapshots/maps/s1815.json', { snapshot: 's1815', source: 'test', map: { A: { polity: 'a-polity', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 } } });
  await w('data/snapshots/meta/s1815.json', { id: 's1815', year: 1815, from: 1800, to: 1830, source: 'test', caption: { zh: '1815', en: '1815' } });
  // 只有 geo、沒有 maps/meta → 略過
  await w('data/snapshots/geo/s200.geojson', geo('s200', [feat('A', sq(0, 0))]));
  await w('data/entities/polity/a-polity.json', { id: 'a-polity', type: 'polity', name: { zh: '甲國', en: 'Alpha' }, time: { start: 10, end: 1900 }, detail: { tint: '#123456' } });
  await w('data/inbox/historian-classical/b-polity.json', { id: 'b-polity', type: 'polity', name: { zh: '乙國', en: 'Beta' } });
  return root;
}

const ringArea = (flat) => {
  let a = 0;
  const n = flat.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += (flat[2 * j] - flat[2 * i]) * (flat[2 * j + 1] + flat[2 * i + 1]);
  return Math.abs(a / 2);
};

test('buildSnapshots：對應、合併、溶解、文化區與 index', async () => {
  const root = await fixture();
  const out = join(root, 'out');
  const logs = [];
  try {
    const res = await buildSnapshots({ root, out, cfg: {}, check: false, log: (m) => logs.push(m) });
    assert.deepEqual(res.skipped, ['s200（缺 meta、maps）']);
    const index = JSON.parse(await readFile(join(out, 'data/snapshots/index.json'), 'utf8'));
    assert.equal(index.v, 1);
    assert.equal(index.first, 's1815.json');
    assert.deepEqual(index.snapshots.map((s) => s.id), ['s100', 's1815']);
    assert.deepEqual(Object.keys(index.snapshots[0]), ['id', 'year', 'from', 'to', 'file', 'caption', 'note']);
    // 政權 → 快照（level 0 與 level 1，依年份；culture 不列）
    assert.deepEqual(index.polities['a-polity'], ['s100', 's1815']);
    assert.deepEqual(index.polities.m1, ['s100']);
    assert.deepEqual(index.polities['empire-p'], ['s100']);
    assert.ok(!Object.keys(index.polities).some((k) => k.startsWith('culture:')));

    const s = JSON.parse(await readFile(join(out, 'data/snapshots/s100.json'), 'utf8'));
    assert.equal(s.id, 's100');
    assert.equal(s.year, 100);
    const byId = Object.fromEntries(s.polities.map((p) => [p.id, p]));

    // A + merge_into X：三塊相鄰正方形溶解成一個多邊形，面積 30000 km²
    const a = byId['a-polity'];
    assert.equal(a.area, 30000);
    assert.equal(a.rings.length, 1);
    assert.equal(ringArea(decodeLine(a.rings[0][0])), 30000);
    assert.equal(a.zh, '甲國');
    assert.equal(a.en, 'Alpha');
    assert.equal(a.color, '#123456');
    assert.equal(a.start, 10);
    assert.equal(a.end, 1900);
    assert.equal(a.rank, 1);
    assert.equal(a.rel, 'sovereign');
    const [lx, ly] = a.label;
    assert.ok(lx > 0 && lx < 300 && ly > 0 && ly < 100, `label ${a.label}`);

    // #2 優先：B 的第一塊給 c-polity，第二塊給 b-polity
    assert.equal(byId['c-polity'].area, 10000);
    assert.equal(byId['c-polity'].rel, 'vassal');
    assert.equal(byId['c-polity'].suz, 'a-polity');
    assert.equal(byId['c-polity'].zh, 'c-polity'); // 沒有實體也不在 inbox
    assert.ok(PALETTE.includes(byId['c-polity'].color));
    assert.equal(byId['c-polity'].color, colorFor('c-polity'));
    assert.equal(byId['b-polity'].area, 10000);
    assert.equal(byId['b-polity'].zh, '乙國'); // 來自 inbox

    // drop 與沒有對應的 feature 不輸出
    assert.equal(s.polities.reduce((t, p) => t + p.area, 0), 30000 + 10000 + 10000 + 10000 + 20000);
    assert.ok(logs.some((m) => m.includes('沒有對應')));

    // 文化區：id = culture:<slug>，排在最前面
    assert.equal(s.polities[0].id, `culture:${slugify('Foo Culture')}`);
    assert.equal(s.polities[0].id, 'culture:foo-culture');
    assert.equal(s.polities[0].kind, 'culture');
    assert.equal(s.polities[0].zh, '某文化');

    // 母體外框：empire-p 由兩個成員溶解而成
    assert.equal(byId['empire-p'].area, 20000);
    assert.equal(byId['empire-p'].rings.length, 1);
    assert.deepEqual(s.members.map((m) => [m.id, m.parent]).sort(), [['m1', 'empire-p'], ['m2', 'empire-p']]);

    // state 依面積由大到小
    const states = s.polities.filter((p) => p.kind === 'state').map((p) => p.area);
    assert.deepEqual(states, [...states].sort((x, y) => y - x));

    // 小邦群組
    assert.deepEqual(s.groups.map((g) => g.id), ['g-states']);
    assert.equal(s.groups[0].label.length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('merge_into 循環會報錯', async () => {
  const root = await fixture();
  try {
    const p = join(root, 'data/snapshots/maps/s100.json');
    const m = JSON.parse(await readFile(p, 'utf8'));
    m.map.X = { merge_into: 'Y' };
    m.map.Y = { merge_into: 'X' };
    await writeFile(p, JSON.stringify(m));
    await assert.rejects(buildSnapshots({ root, out: join(root, 'out'), cfg: {}, check: false, log: () => {} }), /循環/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('parent 有自己的殘餘 feature 又有成員：外框 = 殘餘 ∪ 成員，成員仍在 members', async () => {
  const root = await mkdtemp(join(tmpdir(), 'europa-snap-'));
  const w = async (rel, obj) => { await mkdir(join(root, rel, '..'), { recursive: true }); await writeFile(join(root, rel), JSON.stringify(obj)); };
  try {
    await w('data/snapshots/geo/s1715.geojson', geo('s1715', [
      feat('Holy Roman Empire', sq(0, 0)), // 殘餘的 level 0 feature
      feat('Saxony', sq(100, 0)),
      feat('Bavaria', sq(0, 100)),
      feat('France', sq(-100, 0)),
    ]));
    await w('data/snapshots/maps/s1715.json', { snapshot: 's1715', source: 'test', map: {
      'Holy Roman Empire': { polity: 'holy-roman-empire', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 },
      Saxony: { polity: 'electorate-of-saxony', level: 1, parent: 'holy-roman-empire', relation: 'member', kind: 'state', label_rank: 3 },
      Bavaria: { polity: 'electorate-of-bavaria', level: 1, parent: 'holy-roman-empire', relation: 'member', kind: 'state', label_rank: 3 },
      France: { polity: 'kingdom-of-france', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 },
    } });
    await w('data/snapshots/meta/s1715.json', { id: 's1715', year: 1715, from: 1715, to: 1740, source: 'test', caption: { zh: '1715', en: '1715' } });
    await buildSnapshots({ root, out: join(root, 'out'), cfg: {}, check: false, log: () => {} });
    const s = JSON.parse(await readFile(join(root, 'out/data/snapshots/s1715.json'), 'utf8'));
    const hre = s.polities.filter((p) => p.id === 'holy-roman-empire');
    assert.equal(hre.length, 1, '母體只輸出一次');
    assert.equal(hre[0].area, 30000);
    assert.equal(hre[0].rings.length, 1, '殘餘與成員溶解成一塊，沒有破洞');
    assert.equal(hre[0].rings[0].length, 1);
    assert.equal(hre[0].rank, 1);
    assert.equal(hre[0].rel, 'sovereign');
    assert.deepEqual(s.members.map((m) => m.id).sort(), ['electorate-of-bavaria', 'electorate-of-saxony']);
    assert.ok(s.members.every((m) => m.parent === 'holy-roman-empire' && m.area === 10000));
    assert.equal(s.polities.find((p) => p.id === 'kingdom-of-france').area, 10000);
    const idx = JSON.parse(await readFile(join(root, 'out/data/snapshots/index.json'), 'utf8'));
    assert.deepEqual(idx.polities['holy-roman-empire'], ['s1715']);
    assert.deepEqual(idx.polities['electorate-of-saxony'], ['s1715']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('同政權、不同 relation：occupied／contested 部分獨立輸出，其餘合併', async () => {
  const root = await mkdtemp(join(tmpdir(), 'europa-snap-'));
  const w = async (rel, obj) => { await mkdir(join(root, rel, '..'), { recursive: true }); await writeFile(join(root, rel), JSON.stringify(obj)); };
  try {
    await w('data/snapshots/geo/s2025.geojson', geo('s2025', [
      feat('Ukraine', sq(0, 0)),
      feat('Ukraine', sq(100, 0)),            // 同政權、同 relation → 與上一塊合併
      feat('Crimean Peninsula', sq(0, 100)), // 同政權、occupied → 獨立單位
      feat('Russia', sq(200, 0)),
      feat('Golan Heights', sq(400, 0)),     // 與本國不相鄰的 occupied
      feat('Syria', sq(600, 0)),
      feat('Disputed Bit', sq(800, 0)),
    ]));
    await w('data/snapshots/maps/s2025.json', { snapshot: 's2025', source: 'test', map: {
      Ukraine: { polity: 'ukraine', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 },
      'Crimean Peninsula': { polity: 'ukraine', level: 0, relation: 'occupied', kind: 'state', label_rank: 3 },
      Russia: { polity: 'russia', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 },
      'Golan Heights': { polity: 'syria', level: 0, relation: 'occupied', kind: 'state', label_rank: 4 },
      Syria: { polity: 'syria', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 },
      'Disputed Bit': { polity: 'syria', level: 0, relation: 'contested', kind: 'state', label_rank: 4 },
    } });
    await w('data/snapshots/meta/s2025.json', { id: 's2025', year: 2025, from: 1991, to: 2027, source: 'test', caption: { zh: '今', en: 'Now' } });
    await buildSnapshots({ root, out: join(root, 'out'), cfg: {}, check: false, log: () => {} });
    const s = JSON.parse(await readFile(join(root, 'out/data/snapshots/s2025.json'), 'utf8'));
    const ua = s.polities.filter((p) => p.id === 'ukraine');
    assert.deepEqual(ua.map((p) => [p.rel, p.area]).sort(), [['occupied', 10000], ['sovereign', 20000]]);
    const occ = ua.find((p) => p.rel === 'occupied');
    assert.equal(occ.rank, 3);
    assert.ok(occ.label[1] > 100 && occ.label[1] < 200, '占領單位的 label 在它自己的範圍內');
    assert.equal(ua.find((p) => p.rel === 'sovereign').rings.length, 1, '同 relation 的兩塊溶解成一塊');
    const sy = s.polities.filter((p) => p.id === 'syria');
    assert.deepEqual(sy.map((p) => p.rel).sort(), ['contested', 'occupied', 'sovereign']);
    const idx = JSON.parse(await readFile(join(root, 'out/data/snapshots/index.json'), 'utf8'));
    assert.deepEqual(idx.polities.ukraine, ['s2025'], 'index 的 polities 以 id 去重');
    assert.deepEqual(idx.polities.syria, ['s2025']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('母體外框不受成員 relation 影響；母體自己的 occupied 部分獨立輸出', async () => {
  const root = await mkdtemp(join(tmpdir(), 'europa-snap-'));
  const w = async (rel, obj) => { await mkdir(join(root, rel, '..'), { recursive: true }); await writeFile(join(root, rel), JSON.stringify(obj)); };
  try {
    await w('data/snapshots/geo/s1800.geojson', geo('s1800', [
      feat('Empire', sq(0, 0)),
      feat('Member A', sq(100, 0)),
      feat('Member B', sq(200, 0)),
      feat('Empire occupied', sq(0, 100)),
    ]));
    await w('data/snapshots/maps/s1800.json', { snapshot: 's1800', source: 'test', map: {
      Empire: { polity: 'empire', level: 0, relation: 'sovereign', kind: 'state', label_rank: 1 },
      'Member A': { polity: 'member-a', level: 1, parent: 'empire', relation: 'member', kind: 'state', label_rank: 3 },
      'Member B': { polity: 'member-b', level: 1, parent: 'empire', relation: 'occupied', kind: 'state', label_rank: 3 },
      'Empire occupied': { polity: 'empire', level: 0, relation: 'occupied', kind: 'state', label_rank: 4 },
    } });
    await w('data/snapshots/meta/s1800.json', { id: 's1800', year: 1800, from: 1800, to: 1810, source: 'test', caption: { zh: '1800', en: '1800' } });
    await buildSnapshots({ root, out: join(root, 'out'), cfg: {}, check: false, log: () => {} });
    const s = JSON.parse(await readFile(join(root, 'out/data/snapshots/s1800.json'), 'utf8'));
    const emp = s.polities.filter((p) => p.id === 'empire');
    assert.deepEqual(emp.map((p) => [p.rel, p.area]).sort(), [['occupied', 10000], ['sovereign', 30000]]);
    assert.equal(emp.find((p) => p.rel === 'sovereign').rings.length, 1, '外框 = 自己 ∪ 兩個成員（含 occupied 成員）');
    assert.deepEqual(s.members.map((m) => [m.id, m.rel]).sort(), [['member-a', 'member'], ['member-b', 'occupied']]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
