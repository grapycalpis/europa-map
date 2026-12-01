#!/usr/bin/env node
// 歐陸時序 · 疆域快照的邊界修補（零依賴）
//
// Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
// 原檔：scripts/repair_topology.js。原檔頭（節錄）：
//   Polity Border Repair for Jiangshan Atlas (江山时序)
//   Zero external dependencies. Closes sliver gaps and shallow overlaps between core polities
//   (role main, rival or protectorate) in the given snapshots by rewriting data/atlas sources.
//   Within a snapshot, polities are ranked main > rival > protectorate, then by area. Each polity
//   keeps the borders of the higher-ranked polities processed before it:
//     1. Every vertex within the tolerance of a higher-ranked border moves onto it (onto the nearest
//        vertex when one is close, otherwise onto the segment, rounded to 0.01°).
//     2. Between two such vertices on the same border, the polity follows that border's vertices.
//     3. A rounded point that lands on a segment is also inserted into that segment of every
//        polity sharing it, and border vertices lying on the polity's segments are inserted into
//        the polity, so both sides of a shared border end up with the same vertex chain.
//     4. Back-and-forth spikes and small pinched loops left by steps 2–3 are removed.
//   A feature whose change makes any snapshot worse, adds spikes or loops to the feature, or moves
//   a piece of territory wider than ~6 km, is frozen (kept as is and used as a fixed reference).
//   Overlaps deeper than the tolerance are left alone and listed.
// 修改：
//   - 改為 ES module；資料是 data/snapshots/geo/<id>.geojson 的 feature（地圖座標 km，0.1 km 量化）。
//   - 沒有 role：同一快照內的 feature 依面積由大到小排序（大的先定、小的貼過去）。
//   - 快照之間不共用 feature，所以「影響其他快照」的檢查只看自己這個快照。
//   - 容差改為公尺制：吸附 3 km、優先吸到 1.5 km 內的既有頂點、小環 100 km²、凍結條件為
//     面積變化 > 3% 或修改帶寬度 > 6 km（1 km 柵格侵蝕 3 格）。
//   - 寫回時保留 feature 順序（maps 的 "#<索引>" 鍵依賴它），並同步 names/<id>.json 的 area_km2。
//   - 已被兩個以上 feature 共用的頂點鎖住不動（見 repairShapes）。
//   - 沿海「無主細帶」的併入先不做（只在 audit-topology.mjs --coast 統計）。
//
// 用法：
//   node scripts/geo/repair-topology.mjs <id>...              # 試跑：只報告會改什麼
//   node scripts/geo/repair-topology.mjs <id>... --write      # 寫回 geo／names，並調低基準
//   node scripts/geo/repair-topology.mjs all --write          # 全部快照
//   node scripts/geo/repair-topology.mjs s1815 --tolerance 2  # 吸附距離（km，預設 3）
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, auditSnapshot, snapshotIds, readGeo, readBaseline, writeBaseline, compareWithBaseline } from './audit-topology.mjs';
import { makeGrid, rasterize, erode } from './topology-raster.mjs';
import { serialize } from './lib.mjs';

export const DEFAULT_TOLERANCE = 3; // km
const VERTEX_SNAP_KM = 1.5;
// 修改：插入參考頂點的容差改為 0.15 km（約 1.5 個量化單位）。吸附後的點已四捨五入到 0.1 km，
// 只差量化誤差；原本用吸附容差（3 km）會把鄰國附近但不在共用邊界上的頂點也插進來，造成重疊。
const INSERT_TOL_KM = 0.15;
const MAX_CHAIN_VERTICES = 60;
export const MAX_AREA_CHANGE = 0.03;
const MAX_LOOP_VERTICES = 30;
const MAX_LOOP_AREA = 100; // km²：更大的夾縫環視為真實領土
const CELL_KM = 25;
const RASTER_KM = 1;
const THIN_CELLS = 3; // 侵蝕 3 格後必須消失，也就是修改帶寬度 < 6 km

const round1 = (v) => Math.round(v * 10) / 10 || 0;
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const pointKey = (p) => `${p[0]},${p[1]}`;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cellOf = (v) => Math.floor(v / CELL_KM);

function nearestOnSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  const q = [a[0] + t * dx, a[1] + t * dy];
  return { t, q, d: distance(p, q) };
}

const polygonsOf = (coordinates, type) => (type === 'Polygon' ? [coordinates] : coordinates);
const openRing = (ring) => (ring.length > 1 && samePoint(ring[0], ring[ring.length - 1]) ? ring.slice(0, -1) : ring.slice());
const closeRing = (pts) => [...pts.map((p) => [p[0], p[1]]), [pts[0][0], pts[0][1]]];

function ringArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return Math.abs(a / 2);
}
const polygonArea = (rings) => rings.reduce((sum, r, i) => sum + (i === 0 ? 1 : -1) * ringArea(r), 0);
export const shapeArea = (shape) => polygonsOf(shape.coordinates, shape.type).reduce((s, rings) => s + polygonArea(rings.map(openRing)), 0);

function bboxOf(pts) {
  const bb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    if (x < bb[0]) bb[0] = x;
    if (y < bb[1]) bb[1] = y;
    if (x > bb[2]) bb[2] = x;
    if (y > bb[3]) bb[3] = y;
  }
  return bb;
}

/** 參考線段的格網（{ ref, i } = ref 的第 i 段），供最近邊界查詢 */
function segmentGrid(refs) {
  const grid = new Map();
  for (const ref of refs) {
    const n = ref.pts.length;
    for (let i = 0; i < n; i++) {
      const a = ref.pts[i];
      const b = ref.pts[(i + 1) % n];
      for (let cy = cellOf(Math.min(a[1], b[1])); cy <= cellOf(Math.max(a[1], b[1])); cy++) {
        for (let cx = cellOf(Math.min(a[0], b[0])); cx <= cellOf(Math.max(a[0], b[0])); cx++) {
          const k = `${cx},${cy}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push({ ref, i });
        }
      }
    }
  }
  return grid;
}

function nearestBorder(p, grid, tol) {
  let best = null;
  for (let cy = cellOf(p[1] - tol); cy <= cellOf(p[1] + tol); cy++) {
    for (let cx = cellOf(p[0] - tol); cx <= cellOf(p[0] + tol); cx++) {
      for (const { ref, i } of grid.get(`${cx},${cy}`) || []) {
        const s = nearestOnSegment(p, ref.pts[i], ref.pts[(i + 1) % ref.pts.length]);
        if (s.d <= tol && (!best || s.d < best.d)) best = { ...s, ref, i };
      }
    }
  }
  return best;
}

/**
 * posA 與 posB（線段索引 + t）之間的參考頂點，走較短的方向。
 * 修改：長度把起點 pa 與終點 pb 也算進去，而且「兩點之間沒有頂點」（空鏈）也是合法候選、長度為兩點直線距離。
 * 原版跳過空鏈，當兩點落在相鄰頂點上時會改走另一側、繞過整個鄰國。
 */
function chainBetween(ref, posA, posB, maxLength, pa, pb) {
  const n = ref.pts.length;
  const fwd = (x, y) => (((y - x) % n) + n) % n;
  const walk = (forward) => {
    const span = forward ? fwd(posA, posB) : fwd(posB, posA);
    const out = [];
    for (let j = 1; j <= MAX_CHAIN_VERTICES + 1; j++) {
      const idx = forward ? (Math.floor(posA) + j) % n : (((Math.ceil(posA) - j) % n) + n) % n;
      if ((forward ? fwd(posA, idx) : fwd(idx, posA)) >= span) return out;
      out.push(ref.pts[idx]);
    }
    return null;
  };
  let best = null;
  for (const forward of [true, false]) {
    const pts = walk(forward);
    if (!pts) continue;
    let length = 0;
    let prev = pa;
    for (const q of [...pts, pb]) {
      length += distance(prev, q);
      prev = q;
    }
    if (length <= maxLength && (!best || length < best.length)) best = { pts, length };
  }
  return best ? best.pts : [];
}

/** 把一個開放環吸附到參考邊界上；需要插入線段的點記在 pending */
function snapRing(pts, grid, tol, pending, locked) {
  const out = [];
  for (const p of pts) {
    // 修改：已與其他 feature 共用的頂點（乾淨的共用邊界）不移動
    const hit = locked?.has(pointKey(p)) ? null : nearestBorder(p, grid, tol);
    if (!hit) {
      out.push({ p });
      continue;
    }
    const { ref, i, t, q } = hit;
    const n = ref.pts.length;
    const a = ref.pts[i];
    const b = ref.pts[(i + 1) % n];
    let v;
    let pos;
    if (distance(q, a) <= VERTEX_SNAP_KM && distance(q, a) <= distance(q, b)) [v, pos] = [a, i];
    else if (distance(q, b) <= VERTEX_SNAP_KM) [v, pos] = [b, (i + 1) % n];
    else {
      v = [round1(q[0]), round1(q[1])];
      if (samePoint(v, a)) pos = i;
      else if (samePoint(v, b)) pos = (i + 1) % n;
      else {
        pos = i + t;
        if (!ref.frozen) addPending(pending, ref, i, t, v);
      }
    }
    out.push({ p: [v[0], v[1]], ref, pos });
  }
  const result = [];
  for (let k = 0; k < out.length; k++) {
    const cur = out[k];
    const next = out[(k + 1) % out.length];
    result.push(cur.p);
    if (cur.ref && cur.ref === next.ref) {
      const maxLength = 3 * distance(pts[k], pts[(k + 1) % pts.length]) + 2 * tol;
      for (const q of chainBetween(cur.ref, cur.pos, next.pos, maxLength, cur.p, next.p)) result.push([q[0], q[1]]);
    }
  }
  return dedupe(result);
}

function addPending(pending, ref, i, t, q) {
  if (!pending.has(ref)) pending.set(ref, new Map());
  const segs = pending.get(ref);
  if (!segs.has(i)) segs.set(i, []);
  segs.get(i).push({ t, q });
}

/** 把待插入的點插進它的線段，以及其他共用同一線段的參考環 */
function applyPending(pending, refs) {
  const bySegment = new Map();
  for (const ref of refs) {
    const n = ref.pts.length;
    for (let i = 0; i < n; i++) {
      const k = `${pointKey(ref.pts[i])}|${pointKey(ref.pts[(i + 1) % n])}`;
      if (!bySegment.has(k)) bySegment.set(k, []);
      bySegment.get(k).push({ ref, i });
    }
  }
  for (const [ref, segs] of [...pending]) {
    for (const [i, items] of [...segs]) {
      const a = ref.pts[i];
      const b = ref.pts[(i + 1) % ref.pts.length];
      for (const other of bySegment.get(`${pointKey(b)}|${pointKey(a)}`) || []) {
        if (other.ref.frozen) continue;
        for (const { t, q } of items) addPending(pending, other.ref, other.i, 1 - t, q);
      }
      for (const other of bySegment.get(`${pointKey(a)}|${pointKey(b)}`) || []) {
        if (other.ref.frozen || (other.ref === ref && other.i === i)) continue;
        for (const { t, q } of items) addPending(pending, other.ref, other.i, t, q);
      }
    }
  }
  for (const [ref, segs] of pending) {
    const n = ref.pts.length;
    const next = [];
    // 環上其他位置已經有的點不再插入，否則會夾出一個環
    const seen = new Set(ref.pts.map(pointKey));
    for (let i = 0; i < n; i++) {
      next.push(ref.pts[i]);
      const items = segs.get(i);
      if (!items) continue;
      for (const { q } of items.sort((x, y) => x.t - y.t)) {
        if (seen.has(pointKey(q))) continue;
        seen.add(pointKey(q));
        next.push(q);
      }
    }
    ref.pts = next;
    ref.bb = bboxOf(next);
  }
  pending.clear();
}

/** 把落在環線段 tol 內的參考頂點插進環裡，讓共用邊界兩側的頂點鏈一致 */
function insertReferenceVertices(pts, refs, tol) {
  const grid = new Map();
  for (const ref of refs) {
    for (const q of ref.pts) {
      const k = `${cellOf(q[0])},${cellOf(q[1])}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(q);
    }
  }
  const out = [];
  const onRing = new Set(pts.map(pointKey));
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    out.push(a);
    const hits = new Map();
    for (let cy = cellOf(Math.min(a[1], b[1]) - tol); cy <= cellOf(Math.max(a[1], b[1]) + tol); cy++) {
      for (let cx = cellOf(Math.min(a[0], b[0]) - tol); cx <= cellOf(Math.max(a[0], b[0]) + tol); cx++) {
        for (const q of grid.get(`${cx},${cy}`) || []) {
          if (onRing.has(pointKey(q))) continue;
          const s = nearestOnSegment(q, a, b);
          if (s.d <= tol && s.t > 1e-9 && s.t < 1 - 1e-9) hits.set(pointKey(q), { t: s.t, q });
        }
      }
    }
    for (const { q } of [...hits.values()].sort((x, y) => x.t - y.t)) out.push([q[0], q[1]]);
  }
  return dedupe(out);
}

function dedupe(pts) {
  const out = pts.filter((p, i) => i === 0 || !samePoint(p, pts[i - 1]));
  while (out.length > 1 && samePoint(out[0], out[out.length - 1])) out.pop();
  return out;
}

/** a → b → c 沿同一直線折返 */
function isSpike(a, b, c) {
  const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
  return Math.abs(cross) < 1e-9 && dot < 0;
}

/** 開放環在幾步之內回到同一頂點、夾出細環時，回傳 [j, i] */
function findSmallLoop(pts) {
  const seen = new Map();
  for (let i = 0; i < pts.length; i++) {
    const k = pointKey(pts[i]);
    const j = seen.get(k);
    if (j !== undefined && i - j <= MAX_LOOP_VERTICES && ringArea(pts.slice(j, i)) <= MAX_LOOP_AREA) return [j, i];
    seen.set(k, i);
  }
  return null;
}

/** 開放環的尖刺與重複頂點（夾點）數 */
function countDefects(pts) {
  const n = pts.length;
  let count = 0;
  for (let i = 0; i < n; i++) if (isSpike(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n])) count++;
  return count + n - new Set(pts.map(pointKey)).size;
}

/** 移除沿著鄰居頂點鏈走時留下的折返尖刺與夾出的細環 */
function cleanRing(pts) {
  let out = dedupe(pts);
  for (let changed = true; changed && out.length >= 3; ) {
    changed = false;
    const kept = [];
    for (let i = 0; i < out.length; i++) {
      const prev = kept.length ? kept[kept.length - 1] : out[out.length - 1];
      if (isSpike(prev, out[i], out[(i + 1) % out.length])) changed = true;
      else kept.push(out[i]);
    }
    out = dedupe(kept);
    const loop = findSmallLoop(out);
    if (loop) {
      out.splice(loop[0] + 1, loop[1] - loop[0]);
      changed = true;
    }
  }
  return out;
}

/**
 * 修補一個快照的 feature（shapes：[{ title, shape:{type, coordinates} }]）。frozen 內的索引當作固定參考。
 * 回傳 { changes: Map(索引 → coordinates), rejected: [title] }，不修改 shapes。
 */
export function repairShapes(shapes, tol, frozen = new Set()) {
  const idxs = shapes.map((_, i) => i);
  const area = new Map(idxs.map((i) => [i, shapeArea(shapes[i].shape)]));
  idxs.sort((x, y) => frozen.has(y) - frozen.has(x) || area.get(y) - area.get(x) || x - y);

  // 已被兩個以上 feature 共用的頂點：上游經 mapshaper -clean 後的共用邊界本來就是乾淨的，鎖住不動，
  // 只移動「只屬於一個 feature」的頂點（縫隙、海岸交界處）。否則吸附會把三國交界拉離第三方，反而產生重疊。
  const owners = new Map();
  shapes.forEach((s, i) => {
    for (const rings of polygonsOf(s.shape.coordinates, s.shape.type)) for (const r of rings) for (const q of r) {
      const k = pointKey(q);
      if (!owners.has(k)) owners.set(k, new Set());
      owners.get(k).add(i);
    }
  });
  const locked = new Set([...owners].filter(([, o]) => o.size > 1).map(([k]) => k));

  const refs = [];
  const owned = new Map();
  const rejected = [];
  for (const idx of idxs) {
    const { type, coordinates } = shapes[idx].shape;
    const original = polygonsOf(coordinates, type).map((rings) => rings.map(openRing));
    let snapped = original;
    if (refs.length && !frozen.has(idx)) {
      const grid = segmentGrid(refs);
      const pending = new Map();
      snapped = original.map((rings) => rings.map((pts) => cleanRing(snapRing(pts, grid, tol, pending, locked))));
      const newArea = snapped.reduce((s, rings) => s + polygonArea(rings), 0);
      const tooSmall = snapped.some((rings) => rings.some((pts) => pts.length < 3));
      if (tooSmall || Math.abs(newArea - area.get(idx)) > MAX_AREA_CHANGE * area.get(idx)) {
        rejected.push(shapes[idx].title);
        snapped = original;
      } else {
        applyPending(pending, refs);
        snapped = snapped.map((rings) => rings.map((pts) => cleanRing(insertReferenceVertices(pts, refs, INSERT_TOL_KM))));
      }
    }
    const polys = snapped.map((rings) => rings.map((pts) => ({ owner: idx, pts, bb: bboxOf(pts), frozen: frozen.has(idx) })));
    for (const rings of polys) refs.push(...rings);
    owned.set(idx, polys);
  }

  const changes = new Map();
  for (const [idx, polys] of owned) {
    if (frozen.has(idx)) continue;
    const { type, coordinates } = shapes[idx].shape;
    const rebuilt = polys.map((rings) => rings.map((r) => closeRing(r.pts)));
    const next = type === 'Polygon' ? rebuilt[0] : rebuilt;
    if (JSON.stringify(next) !== JSON.stringify(coordinates)) changes.set(idx, next);
  }
  return { changes, rejected };
}

/** 兩版幾何的差異是否有任何地方寬於約 6 km（搬動了一塊領土，而不只是貼齊邊界） */
export function hasThickChange(before, after, type) {
  const edges = (coords) => {
    const set = new Map();
    for (const r of polygonsOf(coords, type).flat()) {
      for (let i = 0; i < r.length - 1; i++) {
        const [a, b] = [pointKey(r[i]), pointKey(r[i + 1])];
        set.set(a < b ? `${a}|${b}` : `${b}|${a}`, [r[i], r[i + 1]]);
      }
    }
    return set;
  };
  const eb = edges(before);
  const ea = edges(after);
  const diff = [];
  for (const [k, e] of eb) if (!ea.has(k)) diff.push(...e);
  for (const [k, e] of ea) if (!eb.has(k)) diff.push(...e);
  if (!diff.length) return false;
  const [x0, y0, x1, y1] = bboxOf(diff);
  const grid = makeGrid([x0 - 5, y0 - 5, x1 + 5, y1 + 5], RASTER_KM);
  const mb = rasterize(grid, polygonsOf(before, type));
  const ma = rasterize(grid, polygonsOf(after, type));
  for (let i = 0; i < mb.length; i++) mb[i] ^= ma[i];
  return erode(mb, grid.w, grid.h, THIN_CELLS).some((v) => v);
}

/** 修補一個快照；回傳 { before, after, features（修補後）, changed, conflicts, rejected } */
export function repairSnapshot(id, features, tol = DEFAULT_TOLERANCE, { audit = auditSnapshot } = {}) {
  const feats = features.map((f) => ({ ...f, geometry: { ...f.geometry } }));
  const shapes = feats.map((f, i) => ({ title: `#${i} ${f.properties?.NAME ?? ''}`, shape: f.geometry }));
  const before = audit(id, feats);
  let current = before;
  const frozen = new Set();
  const conflicts = [];
  let applied = new Set();
  let rejectedOut = [];
  for (;;) {
    const { changes, rejected } = repairShapes(shapes, tol, frozen);
    const originals = new Map([...changes.keys()].map((i) => [i, shapes[i].shape.coordinates]));
    for (const [i, c] of changes) shapes[i].shape.coordinates = c;
    const after = audit(id, feats);
    const worse = after.overlap > current.overlap || after.gap > current.gap;
    const defects = (coords, type) => polygonsOf(coords, type).flat().reduce((s, r) => s + countDefects(openRing(r)), 0);
    const spiky = [...changes.keys()].filter((i) => defects(shapes[i].shape.coordinates, shapes[i].shape.type) > defects(originals.get(i), shapes[i].shape.type));
    const thick = [...changes.keys()].filter((i) => !spiky.includes(i) && hasThickChange(originals.get(i), shapes[i].shape.coordinates, shapes[i].shape.type));
    if (!worse && !spiky.length && !thick.length) {
      const gain = before.overlap + before.gap - (after.overlap + after.gap);
      if (gain > 0) { applied = new Set(changes.keys()); current = after; rejectedOut = rejected; }
      else for (const [i, c] of originals) shapes[i].shape.coordinates = c; // 沒有改善就不動，避免無謂的變動
      break;
    }
    for (const [i, c] of originals) shapes[i].shape.coordinates = c;
    const blamed = new Set();
    for (const i of spiky) { blamed.add(i); conflicts.push(`${shapes[i].title}（會產生尖刺或夾環）`); }
    for (const i of thick) { blamed.add(i); conflicts.push(`${shapes[i].title}（會搬動領土：修改帶寬於約 6 km）`); }
    if (!blamed.size) break; // 這次修補會讓快照本身變差：不動
    blamed.forEach((i) => frozen.add(i));
  }
  return { before, after: current, features: feats, changed: applied.size, conflicts, rejected: rejectedOut };
}

function main(argv) {
  const args = argv.slice(2);
  const tolAt = args.indexOf('--tolerance');
  const tol = tolAt === -1 ? DEFAULT_TOLERANCE : Number(args[tolAt + 1]);
  if (!(tol > 0 && tol <= 10)) throw new Error('--tolerance 必須介於 0 與 10 km');
  const names = args.filter((a, i) => !a.startsWith('--') && !(tolAt !== -1 && i === tolAt + 1));
  if (!names.length) {
    console.log('用法：node scripts/geo/repair-topology.mjs <id|all>... [--write] [--tolerance km]');
    return 1;
  }
  const all = snapshotIds();
  const targets = names.includes('all') ? all : names;
  for (const t of targets) if (!all.includes(t)) throw new Error(`未知的快照：${t}`);
  const write = args.includes('--write');
  let total = { before: 0, after: 0, changed: 0 };
  const results = new Map();
  for (const id of targets) {
    const g = readGeo(id);
    const r = repairSnapshot(id, g.features, tol);
    results.set(id, { g, r });
    total = { before: total.before + r.before.overlap + r.before.gap, after: total.after + r.after.overlap + r.after.gap, changed: total.changed + r.changed };
    console.log(`${id}: overlap ${r.before.overlap} → ${r.after.overlap}，gap ${r.before.gap} → ${r.after.gap}${r.changed ? `（改了 ${r.changed} 個 feature）` : ''}`);
    for (const c of r.conflicts) console.log(`  保持原狀：${c}`);
    for (const t of r.rejected) console.log(`  略過（面積會變動 > ${MAX_AREA_CHANGE * 100}%）：${t}`);
  }
  console.log(`\n${targets.length} 個快照：不吻合 ${total.before} → ${total.after}，改了 ${total.changed} 個 feature。`);
  if (!write) { console.log('試跑；加 --write 才會寫回 geo、names 並調低基準。'); return 0; }

  for (const [id, { g, r }] of results) {
    if (!r.changed) continue;
    const { type, features, ...header } = g;
    writeFileSync(join(ROOT, 'data/snapshots/geo', `${id}.geojson`), serialize(header, r.features));
    const np = join(ROOT, 'data/snapshots/names', `${id}.json`);
    const names = JSON.parse(readFileSync(np, 'utf8'));
    names.features.forEach((row, i) => { row.area_km2 = Math.round(shapeArea(r.features[i].geometry)); });
    const list = (a) => (a.length ? `[\n${a.map((f) => '    ' + JSON.stringify(f)).join(',\n')}\n  ]` : '[]');
    writeFileSync(np, `{\n  "snapshot": ${JSON.stringify(names.snapshot)},\n  "source": ${JSON.stringify(names.source)},\n  "features": ${list(names.features)},\n  "dropped": ${list(names.dropped ?? [])}\n}\n`);
  }
  const report = all.map((id) => auditSnapshot(id, readGeo(id).features));
  const { worse } = compareWithBaseline(report, readBaseline());
  if (worse.length) throw new Error(`寫回後有快照變差：${worse.join('；')}`);
  writeBaseline(report);
  console.log('✓ 已寫回 geo／names，並調低 data/snapshots/topology-baseline.json');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv);
  } catch (err) {
    console.error(`✗ ${err.message}`);
    process.exitCode = 1;
  }
}
