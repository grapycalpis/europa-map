#!/usr/bin/env node
// 歐陸時序 · 疆域快照的拓撲稽核（零依賴）
//
// Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
// 原檔：scripts/audit_topology.js。原檔頭（節錄）：
//   Polity Border Topology Audit for Jiangshan Atlas (江山时序)
//   Zero external dependencies. Counts, per snapshot, the places where two core polities
//   (role main, rival or protectorate) fail to share a border cleanly. Each vertex and each edge
//   midpoint of one polity is a sample point:
//     overlap  a sample point of one polity lies strictly inside another polity
//     gap      a sample point of one polity lies outside another polity but within GAP_DEG of its
//              border without sitting on it (sliver gaps and 0.01° rounding drift)
//   The counts are a ratchet: data/atlas/topology_baseline.json records the accepted count for
//   every snapshot, and --check fails when any snapshot gets worse or the baseline is stale.
// 修改：
//   - 改為 ES module；資料來源改為 data/snapshots/geo/<id>.geojson（已投影的地圖座標，km）。
//   - 稽核單位：同一快照中「不同 NAME」的 feature（同名多塊合成一個形狀；無名的視為 NAME ""）。
//     歐陸時序的政權對應由 historian 在 maps 中決定，稽核只看幾何，不受 maps 變動影響。
//   - 縫隙判斷排除「隔著水」與「中間有第三個單位」的情形（見 compareShapes）。
//   - 容差改為公尺制：縫隙 GAP_KM = 3 km；格網 25 km；頂點比對以 0.1 km 量化。
//   - 基準檔：data/snapshots/topology-baseline.json。
//   - 新增 --coast：統計沿海「無主細帶」（陸地上沒有任何 feature、寬度 < 6 km 的部分），只報告、不列入 ratchet。
//
// 用法：
//   node scripts/geo/audit-topology.mjs                    # 列出最嚴重的快照
//   node scripts/geo/audit-topology.mjs --details s1815    # 列出單一快照的每一組不吻合
//   node scripts/geo/audit-topology.mjs --check            # 與基準比對（CI）
//   node scripts/geo/audit-topology.mjs --update           # 數字變好後更新基準
//   node scripts/geo/audit-topology.mjs --update --allow-increase   # 刻意接受變差
//   node scripts/geo/audit-topology.mjs --coast            # 另外統計沿海無主細帶（較慢）
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeGrid, rasterize, erode, dilate } from './topology-raster.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE_PATH = 'data/snapshots/topology-baseline.json';
export const GAP_KM = 3;
const ON_BORDER_KM = 1e-6;
const CELL_KM = 25;

const cellOf = (v) => Math.floor(v / CELL_KM);
const pointKey = (x, y) => `${Math.round(x * 10)},${Math.round(y * 10)}`;

/** 預先計算一個形狀（多個多邊形）的環、外框、頂點集合與線段索引 */
export function indexShape(polygons) {
  const rings = polygons.flat();
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  const vertices = new Set();
  const segs = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i];
      vertices.add(pointKey(x, y));
      if (x < bbox[0]) bbox[0] = x;
      if (y < bbox[1]) bbox[1] = y;
      if (x > bbox[2]) bbox[2] = x;
      if (y > bbox[3]) bbox[3] = y;
      const [bx, by] = ring[(i + 1) % ring.length];
      if (bx !== x || by !== y) segs.push([x, y, bx, by]);
    }
  }
  // grid：線段依外框所碰到的格子（距離查詢）；bands：依 y 範圍所碰到的列（射線法判斷內外）
  const grid = new Map();
  const bands = new Map();
  segs.forEach((s, i) => {
    const [x0, x1] = s[0] < s[2] ? [s[0], s[2]] : [s[2], s[0]];
    const [y0, y1] = s[1] < s[3] ? [s[1], s[3]] : [s[3], s[1]];
    for (let cy = cellOf(y0); cy <= cellOf(y1); cy++) {
      if (!bands.has(cy)) bands.set(cy, []);
      bands.get(cy).push(i);
      for (let cx = cellOf(x0); cx <= cellOf(x1); cx++) {
        const k = `${cx},${cy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
  });
  return { rings, bbox, vertices, segs, grid, bands };
}

/** 奇偶規則的點在多邊形內判斷（包含洞與多塊） */
function contains(shape, px, py) {
  let inside = false;
  for (const i of shape.bands.get(cellOf(py)) || []) {
    const [xa, ya, xb, yb] = shape.segs[i];
    if (ya > py !== yb > py && px < ((xb - xa) * (py - ya)) / (yb - ya) + xa) inside = !inside;
  }
  return inside;
}

/** 點到形狀邊界的最近距離與最近點；超過 GAP_KM 時 d = Infinity */
function borderNearest(shape, px, py) {
  let best = Infinity, q = null;
  const seen = new Set();
  for (let cy = cellOf(py - GAP_KM); cy <= cellOf(py + GAP_KM); cy++) {
    for (let cx = cellOf(px - GAP_KM); cx <= cellOf(px + GAP_KM); cx++) {
      for (const i of shape.grid.get(`${cx},${cy}`) || []) {
        if (seen.has(i)) continue;
        seen.add(i);
        const [ax, ay, bx, by] = shape.segs[i];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        const qx = ax + t * dx, qy = ay + t * dy;
        const d = Math.hypot(px - qx, py - qy);
        if (d < best) { best = d; q = [qx, qy]; }
      }
    }
  }
  return best <= GAP_KM ? { d: best, q } : { d: Infinity, q: null };
}

/**
 * 形狀 a 對形狀 b 的重疊與縫隙取樣點數（取樣點：a 的頂點與每條邊的中點）。
 * 修改：縫隙多一道判斷——取樣點與 b 上最近點的中點若落在海上（不在 land 內），
 * 或落在第三個單位內，就不算縫隙。快照已用陸地遮罩裁切，隔著窄海峽、海灣的兩岸
 * （博斯普魯斯、的里雅斯特灣等）原本會被誤判為縫隙。
 */
export function compareShapes(a, b, { land = null, others = [] } = {}) {
  const result = { overlap: 0, gap: 0 };
  const [bx0, by0, bx1, by1] = b.bbox;
  const sample = (x, y, isVertex) => {
    if (x < bx0 - GAP_KM || x > bx1 + GAP_KM || y < by0 - GAP_KM || y > by1 + GAP_KM) return;
    if (isVertex && b.vertices.has(pointKey(x, y))) return;
    const { d, q } = borderNearest(b, x, y);
    if (d <= ON_BORDER_KM) return;
    if (contains(b, x, y)) { result.overlap++; return; }
    if (d === Infinity) return;
    const mx = (x + q[0]) / 2, my = (y + q[1]) / 2;
    if (land && !contains(land, mx, my)) return; // 隔著水
    if (others.some((o) => o !== a && o !== b && mx >= o.bbox[0] && mx <= o.bbox[2] && my >= o.bbox[1] && my <= o.bbox[3] && contains(o, mx, my))) return; // 中間是別的單位
    result.gap++;
  };
  for (const ring of a.rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x, y] = ring[i];
      const [nx, ny] = ring[i + 1];
      sample(x, y, true);
      sample((x + nx) / 2, (y + ny) / 2, false);
    }
  }
  return result;
}

const bboxesTouch = (a, b) => a[0] - GAP_KM <= b[2] && b[0] - GAP_KM <= a[2] && a[1] - GAP_KM <= b[3] && b[1] - GAP_KM <= a[3];
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

/** 同一快照的 feature 依 NAME 分組成稽核單位 */
export function unitsOf(features) {
  const by = new Map();
  for (const f of features) {
    const k = f.properties?.NAME ?? '';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(...polysOf(f.geometry));
  }
  return [...by].map(([name, polygons]) => ({ name, polygons }));
}

let LAND_SHAPE = null;
/** 底圖陸地（判斷縫隙中點是否在海上）；land 傳 null 表示不判斷 */
export function landShape(root = ROOT) {
  if (LAND_SHAPE) return LAND_SHAPE;
  const p = join(root, 'data/basemap/land.geojson');
  if (!existsSync(p)) return null;
  LAND_SHAPE = indexShape(JSON.parse(readFileSync(p, 'utf8')).features.flatMap((f) => polysOf(f.geometry)));
  return LAND_SHAPE;
}

/** 稽核一個快照：回傳 { key, overlap, gap, pairs } */
export function auditSnapshot(key, features, { land = landShape() } = {}) {
  const units = unitsOf(features).map((u) => ({ ...u, shape: indexShape(u.polygons) }));
  const shapes = units.map((u) => u.shape);
  const entry = { key, overlap: 0, gap: 0, pairs: [] };
  for (const a of units) {
    for (const b of units) {
      if (a === b || !bboxesTouch(a.shape.bbox, b.shape.bbox)) continue;
      const { overlap, gap } = compareShapes(a.shape, b.shape, { land, others: shapes });
      if (!overlap && !gap) continue;
      entry.overlap += overlap;
      entry.gap += gap;
      entry.pairs.push({ a: a.name, b: b.name, overlap, gap });
    }
  }
  return entry;
}

const SNAP_RE = /^s(-?\d+)\.geojson$/;
export function snapshotIds(root = ROOT) {
  const dir = join(root, 'data/snapshots/geo');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => SNAP_RE.test(f)).map((f) => f.replace(/\.geojson$/, ''))
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}
export const readGeo = (id, root = ROOT) => JSON.parse(readFileSync(join(root, 'data/snapshots/geo', `${id}.geojson`), 'utf8'));

export function auditAll(root = ROOT) {
  return snapshotIds(root).map((id) => auditSnapshot(id, readGeo(id, root).features));
}

export function toBaseline(report) {
  const out = {};
  for (const { key, overlap, gap } of report) if (overlap || gap) out[key] = { overlap, gap };
  return out;
}

/** 一個快照一行，基準的 diff 才好讀 */
function formatBaseline(baseline) {
  const lines = Object.entries(baseline).map(([key, v]) => `  ${JSON.stringify(key)}: { "overlap": ${v.overlap}, "gap": ${v.gap} }`);
  return lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
}
export function writeBaseline(report, root = ROOT) {
  writeFileSync(join(root, BASELINE_PATH), formatBaseline(toBaseline(report)));
}
export function readBaseline(root = ROOT) {
  const full = join(root, BASELINE_PATH);
  return existsSync(full) ? JSON.parse(readFileSync(full, 'utf8')) : {};
}

/** 與基準比較，回傳 { worse, better } 訊息清單 */
export function compareWithBaseline(report, baseline) {
  const worse = [];
  const better = [];
  const current = toBaseline(report);
  const keys = new Set(report.map((e) => e.key));
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
    if (!keys.has(key)) { better.push(`${key}: 快照已不存在`); continue; }
    const was = baseline[key] || { overlap: 0, gap: 0 };
    const now = current[key] || { overlap: 0, gap: 0 };
    for (const metric of ['overlap', 'gap']) {
      if (now[metric] > was[metric]) worse.push(`${key}: ${metric} ${was[metric]} → ${now[metric]}`);
      else if (now[metric] < was[metric]) better.push(`${key}: ${metric} ${was[metric]} → ${now[metric]}`);
    }
  }
  return { worse, better };
}

// ── 沿海無主細帶（只報告）──
const COAST_RES_KM = 1;
const THIN_CELLS = 3; // 侵蝕 3 格（3 km）後消失 → 寬度 < 6 km

export function coastalStats(id, root = ROOT, landPolys = null) {
  const land = landPolys ?? JSON.parse(readFileSync(join(root, 'data/basemap/land.geojson'), 'utf8')).features.flatMap((f) => polysOf(f.geometry));
  const feats = readGeo(id, root).features;
  const bb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of land) for (const [x, y] of p[0]) { bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], y); bb[2] = Math.max(bb[2], x); bb[3] = Math.max(bb[3], y); }
  const grid = makeGrid(bb, COAST_RES_KM);
  const landM = new Uint8Array(grid.w * grid.h);
  for (const p of land) rasterize(grid, [p], landM); // 逐塊柵格化，避免不同陸塊之間互相抵銷
  const cover = new Uint8Array(grid.w * grid.h);
  for (const f of feats) for (const p of polysOf(f.geometry)) rasterize(grid, [p], cover);
  const un = new Uint8Array(landM.length);
  let unclaimed = 0;
  for (let i = 0; i < un.length; i++) if (landM[i] && !cover[i]) { un[i] = 1; unclaimed++; }
  const opened = dilate(erode(un, grid.w, grid.h, THIN_CELLS), grid.w, grid.h, THIN_CELLS);
  // 細帶：無主、而且在開運算後消失；只算貼著海岸（3 km 內有海）的部分
  const sea = new Uint8Array(landM.length);
  for (let i = 0; i < sea.length; i++) sea[i] = landM[i] ? 0 : 1;
  const nearSea = dilate(sea, grid.w, grid.h, THIN_CELLS);
  let thin = 0;
  for (let i = 0; i < un.length; i++) if (un[i] && !opened[i] && nearSea[i]) thin++;
  const cell = COAST_RES_KM * COAST_RES_KM;
  return { id, unclaimed_km2: unclaimed * cell, coastal_thin_km2: thin * cell };
}

const formatEntry = (e) => `${e.key}: overlap=${e.overlap} gap=${e.gap}（${e.pairs.length} 組）`;

function main(argv) {
  const args = argv.slice(2);
  const report = auditAll();
  const affected = report.filter((e) => e.overlap || e.gap);
  const totals = affected.reduce((t, e) => ({ overlap: t.overlap + e.overlap, gap: t.gap + e.gap }), { overlap: 0, gap: 0 });
  const summary = `${affected.length}/${report.length} 個快照，overlap=${totals.overlap} gap=${totals.gap}`;

  const detailsAt = args.indexOf('--details');
  if (detailsAt !== -1) {
    const entry = report.find((e) => e.key === args[detailsAt + 1]);
    if (!entry) throw new Error(`未知的快照：${args[detailsAt + 1]}`);
    console.log(formatEntry(entry));
    for (const p of [...entry.pairs].sort((x, y) => y.overlap + y.gap - (x.overlap + x.gap))) console.log(`  ${p.a || '""'} → ${p.b || '""'}: overlap=${p.overlap} gap=${p.gap}`);
    return 0;
  }

  if (args.includes('--check') || args.includes('--update')) {
    const baseline = readBaseline();
    const { worse, better } = compareWithBaseline(report, baseline);
    if (args.includes('--update')) {
      const firstRun = !existsSync(join(ROOT, BASELINE_PATH));
      if (worse.length && !firstRun && !args.includes('--allow-increase')) {
        for (const w of worse) console.error(`✗ ${w}`);
        console.error('拒絕調高基準；請修正邊界，或加 --allow-increase。');
        return 1;
      }
      writeBaseline(report);
      console.log(`✓ 已寫入 ${BASELINE_PATH}（${summary}）`);
      return 0;
    }
    for (const w of worse) console.error(`✗ 變差：${w}`);
    for (const b of better) console.error(`✗ 變好但基準未更新：${b}`);
    if (worse.length || better.length) {
      if (worse.length) console.error('邊界退步；請看 node scripts/geo/audit-topology.mjs --details <id>。');
      if (better.length) console.error('請執行 node scripts/geo/audit-topology.mjs --update 更新基準。');
      return 1;
    }
    console.log(`✓ 拓撲與 ${BASELINE_PATH} 一致（${summary}）`);
    return 0;
  }

  console.log(`疆界不吻合：${summary}\n\n最嚴重的快照：`);
  for (const e of [...affected].sort((x, y) => y.overlap + y.gap - (x.overlap + x.gap)).slice(0, 15)) console.log(`  ${formatEntry(e)}`);
  if (args.includes('--coast')) {
    const land = JSON.parse(readFileSync(join(ROOT, 'data/basemap/land.geojson'), 'utf8')).features.flatMap((f) => polysOf(f.geometry));
    console.log('\n沿海無主細帶（陸地上沒有 feature、寬 < 6 km、貼著海岸）：');
    for (const id of snapshotIds()) {
      const s = coastalStats(id, ROOT, land);
      console.log(`  ${id.padEnd(7)} 無主陸地 ${String(s.unclaimed_km2).padStart(7)} km²，其中沿海細帶 ${String(s.coastal_thin_km2).padStart(6)} km²`);
    }
  }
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
