#!/usr/bin/env node
// 歐陸時序 · 疆域快照幾何：上游幾何 → data/snapshots/geo/<id>.geojson ＋ data/snapshots/names/<id>.json
//
// 用法：
//   node scripts/geo/prepare-snapshot.mjs                 # 處理 SNAPSHOTS 全部
//   node scripts/geo/prepare-snapshot.mjs s1815 s-500     # 只處理指定快照
//   node scripts/geo/prepare-snapshot.mjs --stats s1815   # 另外印出建置後 gzip 大小估計
//   node scripts/geo/prepare-snapshot.mjs --list          # 列出快照與來源
//   node scripts/geo/prepare-snapshot.mjs --no-repair     # 不做邊界修補
//   node scripts/geo/prepare-snapshot.mjs --overrides <dir>  # overrides 目錄（預設 data/snapshots/overrides）
//
// 來源：
//   s<year>（36 個）：aourednik/historical-basemaps @ 4b5039e5 的 geojson/world_<year>.geojson（西元前為 world_bc<n>）。
//   s2025：Natural Earth ne_10m_admin_0_countries（預設的 de facto 版本）；NAME_EN（缺則 ADMIN）→ NAME，
//          SOVEREIGNT → SUBJECTO，PARTOF 留空，BORDERPRECISION = 3（現代法定邊界）。
//
// 流程（每個快照）：
//   1. scripts/geo/fetch.mjs 確保已下載且 sha256 與鎖定檔相符。
//   2. mapshaper 裁切到「畫框外擴 100 km」的反投影多邊形（與底圖相同，見 lib.mjs）。
//   3. 屬性正規化為 NAME / SUBJECTO / PARTOF / BORDERPRECISION，並記下上游 feature 序號。
//   4. mapshaper：-clean overlap-rule=min-area（修復無效幾何；重疊處歸給較小的 feature，
//      因為上游常把小政權疊在大政權上，例如 1920 年的烏克蘭疊在蘇俄上；預設規則會把小的吞掉）→ -simplify（保留共用邊界的拓撲、keep-shapes）→
//      用 data/basemap/land.geojson（反投影回經緯度）遮罩裁切 → -filter-slivers → -clean → 移除空幾何。
//      簡化放在陸地遮罩「之前」：這樣快照的海岸線就是底圖 land 的海岸線本身（逐點相同），
//      前端疊上去不會有海岸錯位；若先遮罩再簡化，海岸會被二次簡化而偏離底圖 1–2 km。
//   4b. 依 data/snapshots/overrides/<id>.json 的 cut 切出爭議區：
//      { "cut": [{ "source": "ne-disputed", "name": "Crimea" | ["West Bank", "East Jerusalem"], "admin"?: "Morocco",
//                  "from"?: ["Russia"], "as"?: "新 feature 的 NAME" }] }
//      幾何取自來源圖層（CUT_SOURCES；目前只有 Natural Earth ne_10m_admin_0_disputed_areas），不自行繪製。
//      被切的 feature = 原幾何 − 爭議區；新 feature = 原幾何 ∩ 爭議區，NAME 預設為 NE 的 NAME_EN，src = ne:breakaway_disputed_areas。
//      新 feature 依 cut 的順序追加在最後、不參與面積排序；既有 feature 依「切分前」的面積排序，所以 #索引不變。
//   5. 投影成地圖座標（km，Y 向南，1 位小數）；面積在 Albers 等積座標上計算（km²）。
//   6. geo 與 names 都依面積由大到小排序（兩者一一對應：geo.features[i] ↔ names.features[i]）。
//      names 另有 dropped：畫框內的上游 feature 經裁切與清理後變成空幾何者（被其他 feature 完全覆蓋、
//      只落在海上、或小於去碎片門檻），附畫框內的原始面積，讓 historian 知道它們存在。
//   7. 邊界修補：repair-topology.mjs 的 repairSnapshot（吸附 3 km；面積變化 > 3% 或修改帶 > 6 km 的 feature 凍結），
//      保留第 6 步的順序，只調整幾何並重算面積。加 --no-repair 可略過。
//
// 產出是確定的：同樣的輸入得到逐位元相同的檔案。
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { ROOT, ensure, extract, hbItem, HB_SHA } from './fetch.mjs';
import { MARGIN_KM, mapshaper, readJson, polys, frameClipPolygon, projectPolygon, ringArea, serialize } from './lib.mjs';
import { unproject } from '../../site/js/core/projection.js';
import { encodeLine } from '../../site/js/core/codec.js';
import { repairSnapshot, shapeArea } from './repair-topology.mjs';
import ms from 'mapshaper';

const WORK = join(ROOT, '.cache/geo-work/snapshots');
const OUT_GEO = join(ROOT, 'data/snapshots/geo');
const OUT_NAMES = join(ROOT, 'data/snapshots/names');

// ── 參數 ──
// 目標：單一快照建置後 gzip ≤ 40 KB（以 1815 這種碎片化年份估計）
// 公尺；只影響內陸邊界（海岸線來自底圖 land）。NE admin-0 的邊界沿河道、細節多，要更粗才放得進預算。
const SIMPLIFY = { hb: 'interval=4000', ne: 'interval=6000' };
const SLIVER_KM2 = 3; // 去碎片門檻

const HB_YEARS = [-500, -400, -323, -300, -200, -100, -1, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200,
  1300, 1400, 1492, 1530, 1600, 1650, 1715, 1783, 1800, 1815, 1880, 1914, 1920, 1938, 1945, 1960, 1994];

const HB_SHORT = HB_SHA.slice(0, 8);
export const SNAPSHOTS = [
  ...HB_YEARS.map((y) => ({
    id: `s${y}`, year: y, item: hbItem(y), kind: 'hb',
    source: `hb:${hbItem(y).slice(3)}@${HB_SHORT}`,
  })),
  { id: 's2025', year: 2025, item: 'ne-admin0', kind: 'ne', source: 'naturalearth:ne_10m_admin_0_countries@5.1.1' },
];

const args = process.argv.slice(2);
const STATS = args.includes('--stats');
const NO_REPAIR = args.includes('--no-repair');
const OVR_AT = args.indexOf('--overrides');
const OVERRIDES = OVR_AT >= 0 ? resolve(args[OVR_AT + 1]) : join(ROOT, 'data/snapshots/overrides');

/**
 * 切分來源：overrides 的 cut[].source → 下載項目與欄位。
 *   name：比對 nameField（可為字串或陣列）；admin：另外比對 adminField（同名多塊時用來區分）。
 */
export const CUT_SOURCES = {
  'ne-disputed': {
    item: 'ne-disputed', shp: 'ne_10m_admin_0_disputed_areas.shp', nameField: 'BRK_NAME', adminField: 'ADMIN',
    label: (p) => p.NAME_EN ?? p.BRK_NAME, src: 'ne:breakaway_disputed_areas',
  },
};

const str = (v) => (v === undefined || v === null ? null : String(v));
const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));

/** 上游屬性 → 統一欄位 */
function normalize(kind, p) {
  if (kind === 'ne') {
    return { NAME: str(p.NAME_EN ?? p.ADMIN), SUBJECTO: str(p.SOVEREIGNT), PARTOF: null, BORDERPRECISION: 3 };
  }
  return { NAME: str(p.NAME), SUBJECTO: str(p.SUBJECTO), PARTOF: str(p.PARTOF), BORDERPRECISION: num(p.BORDERPRECISION) };
}

/** data/basemap/land.geojson（km）反投影回經緯度，當作 mapshaper 的陸地遮罩 */
async function writeLandMask(path) {
  const g = await readJson(join(ROOT, 'data/basemap/land.geojson'));
  const unp = (ring) => ring.map(([x, y]) => unproject(x, y).map((v) => +v.toFixed(7)));
  await writeFile(path, JSON.stringify({
    type: 'FeatureCollection',
    features: g.features.map((f) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: f.geometry.coordinates.map(unp) } })),
  }));
}

const polygonsOfGeom = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
/** 經緯度幾何投影後的面積（km²） */
function projectedArea(geom) {
  return polygonsOfGeom(geom).map(projectPolygon).filter(Boolean)
    .reduce((s, p) => s + Math.abs(ringArea(p[0])) - p.slice(1).reduce((h, r) => h + Math.abs(ringArea(r)), 0), 0);
}

/** mapshaper 輸出可能是 FeatureCollection，也可能是（沒有屬性時的）GeometryCollection：統一成 features */
const asFeatures = (j) => j.features ?? (j.geometries ?? []).map((g) => ({ type: 'Feature', properties: {}, geometry: g }));
/** 多個 Polygon／MultiPolygon 合成一個幾何 */
function mergeGeoms(geoms) {
  const ps = geoms.flatMap(polygonsOfGeom);
  return !ps.length ? null : ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps };
}

async function msRun(cmd, inputs) {
  const out = await ms.applyCommands(`${cmd} -o out.json`, inputs);
  return asFeatures(JSON.parse(String(out['out.json'])));
}

/**
 * 依來源切出爭議區（經緯度座標，記憶體內以 mapshaper 處理）。
 * features：[{properties:{NAME, _fid, ...}, geometry}]；cuts：[{ geometry, from?: [NAME], props }]。
 * 每個 cut：被切的 feature（NAME 在 from 內；沒給 from 就是全部）= 原幾何 − cut；新 feature = (原幾何 ∩ cut) 溶解成一塊。
 * 兩者都由同一個 cut 幾何計算，共用邊界一致。回傳 { features, added }，features 保留原順序與 _fid（切光的會消失）。
 */
export async function cutFeatures(features, cuts) {
  let cur = features;
  const added = [];
  for (const [k, cut] of cuts.entries()) {
    const isHost = (f) => !cut.from || cut.from.includes(f.properties.NAME);
    const hosts = cur.filter(isHost);
    const d = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: cut.geometry }] };
    const hfc = { type: 'FeatureCollection', features: hosts };
    if (!hosts.length) { added.push(null); continue; }
    const piece = await msRun('-i hosts.json -clip d.json -dissolve', { 'hosts.json': hfc, 'd.json': d });
    const erased = await msRun('-i hosts.json -erase d.json -filter remove-empty', { 'hosts.json': hfc, 'd.json': d });
    const byFid = new Map(erased.map((f) => [f.properties._fid, f]));
    cur = cur.flatMap((f) => (isHost(f) ? (byFid.has(f.properties._fid) ? [byFid.get(f.properties._fid)] : []) : [f]));
    const g = mergeGeoms(piece.map((f) => f.geometry));
    added.push(g ? { type: 'Feature', properties: { ...cut.props, _fid: `cut${k}` }, geometry: g } : null);
  }
  return { features: cur, added };
}

/** 讀 overrides/<id>.json 的 cut，從來源取出幾何（簡化到與快照相同的間隔） */
async function loadCuts(snap, work, clip) {
  const p = join(OVERRIDES, `${snap.id}.json`);
  let ovr;
  try { ovr = JSON.parse(await readFile(p, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const cuts = [];
  const cache = new Map();
  for (const c of ovr.cut ?? []) {
    const S = CUT_SOURCES[c.source];
    if (!S) throw new Error(`${p}：未知的 cut.source「${c.source}」`);
    if (!cache.has(c.source)) {
      const shp = join(await extract(S.item, { log: () => {} }), S.shp);
      const out = join(work, `cut-${c.source}.geojson`);
      mapshaper([shp, '-clip', clip, '-filter', 'remove-empty', '-o', out, 'format=geojson', 'precision=0.000001']);
      cache.set(c.source, (await readJson(out)).features);
    }
    const names = [].concat(c.name);
    const sel = cache.get(c.source).filter((f) => names.includes(f.properties[S.nameField]) && (!c.admin || f.properties[S.adminField] === c.admin));
    if (!sel.length) throw new Error(`${p}：在 ${c.source} 找不到 ${names.join('、')}${c.admin ? `（${c.admin}）` : ''}`);
    const d = join(work, `cut-${cuts.length}.geojson`);
    await writeFile(d, JSON.stringify({ type: 'FeatureCollection', features: sel }));
    const ds = join(work, `cut-${cuts.length}-s.geojson`);
    mapshaper([d, '-dissolve', '-simplify', SIMPLIFY[snap.kind], 'keep-shapes', '-o', ds, 'format=geojson', 'precision=0.000001']);
    const geom = mergeGeoms(asFeatures(await readJson(ds)).map((f) => f.geometry));
    if (!geom) continue;
    cuts.push({
      geometry: geom,
      from: c.from ?? null,
      props: { NAME: c.as ?? S.label(sel[0].properties), SUBJECTO: null, PARTOF: null, BORDERPRECISION: 3, src: S.src },
    });
  }
  return cuts;
}

async function prepare(snap, clip, landLL) {
  const work = join(WORK, snap.id);
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });

  // 1. 來源
  let input;
  if (snap.kind === 'ne') input = join(await extract(snap.item, { log: () => {} }), 'ne_10m_admin_0_countries.shp');
  else input = await ensure(snap.item, { log: () => {} });

  // 2. 裁切到畫框
  const a = join(work, 'a.geojson');
  mapshaper([input, '-clip', clip, '-filter', 'remove-empty', '-o', a, 'format=geojson', 'precision=0.000001']);

  // 3. 屬性正規化（記下上游序號 _fid，確保排序穩定）
  const ga = await readJson(a);
  const feats = ga.features
    .filter((f) => f.geometry)
    .map((f, i) => ({ type: 'Feature', properties: { ...normalize(snap.kind, f.properties || {}), _fid: i }, geometry: f.geometry }));
  const b = join(work, 'b.geojson');
  await writeFile(b, JSON.stringify({ type: 'FeatureCollection', features: feats }));

  // 4. 修復 → 簡化 → 陸地遮罩 → 去碎片 → 修復 → 代表點
  const c = join(work, 'c.geojson');
  mapshaper([
    b,
    '-clean', 'overlap-rule=min-area',
    '-simplify', SIMPLIFY[snap.kind], 'keep-shapes',
    '-clip', landLL,
    '-filter-slivers', `min-area=${SLIVER_KM2}km2`,
    '-clean', 'overlap-rule=min-area',
    '-filter', 'remove-empty',
    '-each', 'pt_lon=this.innerX, pt_lat=this.innerY',
    '-o', c, 'format=geojson', 'precision=0.000001',
  ]);

  // 4b. 依 overrides 切出爭議區（新 feature 追加在最後，不參與面積排序，以免改動既有的 #索引）
  let cFeats = (await readJson(c)).features;
  const preArea = new Map(cFeats.map((f) => [f.properties._fid, projectedArea(f.geometry)]));
  const cuts = await loadCuts(snap, work, clip);
  let added = [];
  if (cuts.length) {
    const r = await cutFeatures(cFeats, cuts);
    const c2 = join(work, 'c2.geojson');
    await writeFile(c2, JSON.stringify({ type: 'FeatureCollection', features: [...r.features, ...r.added.filter(Boolean)] }));
    const c3 = join(work, 'c3.geojson');
    mapshaper([c2, '-clean', 'overlap-rule=min-area', '-filter', 'remove-empty', '-each', 'pt_lon=this.innerX, pt_lat=this.innerY', '-o', c3, 'format=geojson', 'precision=0.000001']);
    const all = (await readJson(c3)).features;
    cFeats = all.filter((f) => typeof f.properties._fid === 'number');
    added = all.filter((f) => typeof f.properties._fid === 'string').sort((x, y) => Number(x.properties._fid.slice(3)) - Number(y.properties._fid.slice(3)));
  }

  // 5. 投影、面積
  const rows = [];
  const addedRows = [];
  for (const f of [...cFeats, ...added]) {
    const ps = polys(f.geometry).map(projectPolygon).filter(Boolean);
    if (!ps.length) continue;
    const area = ps.reduce((s, p) => s + Math.abs(ringArea(p[0])) - p.slice(1).reduce((h, r) => h + Math.abs(ringArea(r)), 0), 0);
    const p = f.properties;
    (typeof p._fid === 'string' ? addedRows : rows).push({
      fid: p._fid, area, sortArea: preArea.get(p._fid) ?? area,
      props: { NAME: p.NAME ?? null, SUBJECTO: p.SUBJECTO ?? null, PARTOF: p.PARTOF ?? null, BORDERPRECISION: p.BORDERPRECISION ?? null, src: p.src ?? snap.source },
      point: [+(+p.pt_lon).toFixed(3), +(+p.pt_lat).toFixed(3)],
      geometry: ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps },
    });
  }
  // 6. 面積由大到小（切分前的面積）；同面積依上游序號；切出的新 feature 依 overrides 順序追加在最後
  rows.sort((x, y) => y.sortArea - x.sortArea || x.fid - y.fid);
  rows.push(...addedRows);

  // 7. 邊界修補（scripts/geo/repair-topology.mjs）：保留上面的順序，只調整幾何並重算面積
  let repair = null;
  if (!NO_REPAIR) {
    const rep = repairSnapshot(snap.id, rows.map((r) => ({ type: 'Feature', properties: r.props, geometry: r.geometry })));
    rows.forEach((r, i) => { r.geometry = rep.features[i].geometry; r.area = shapeArea(r.geometry); });
    repair = { before: rep.before.overlap + rep.before.gap, after: rep.after.overlap + rep.after.gap, changed: rep.changed };
  }

  const header = {
    crs: 'europa-albers-km',
    units: 'km',
    precision: 0.1,
    snapshot: snap.id,
    source: snap.source,
    license: snap.kind === 'ne' ? 'Public Domain (Natural Earth)' : 'GPL-3.0 (aourednik/historical-basemaps)',
    generator: 'scripts/geo/prepare-snapshot.mjs',
    note: `裁切到畫框外擴 ${MARGIN_KM} km；mapshaper -clean overlap-rule=min-area → -simplify ${SIMPLIFY[snap.kind]} keep-shapes → 以 data/basemap/land.geojson 遮罩 → -filter-slivers ${SLIVER_KM2} km² → -clean → repair-topology（吸附 3 km）。${cuts.length ? `依 overrides 以 Natural Earth 爭議區幾何切出 ${addedRows.length} 塊（追加在最後）。` : ''}示意性近似，非測繪邊界。`,
  };
  const geoText = serialize(header, rows.map((r) => ({ type: 'Feature', properties: r.props, geometry: r.geometry })));
  await writeFile(join(OUT_GEO, `${snap.id}.geojson`), geoText);

  // 上游有、但裁切與清理後變成空幾何的 feature：另列 dropped，讓 historian 知道它們存在
  const kept = new Set(rows.map((r) => r.fid));
  if (cuts.length && addedRows.length !== cuts.length) console.warn(`[snapshot] ${snap.id}：${cuts.length} 個 cut 只切出 ${addedRows.length} 塊`);
  const dropped = feats
    .filter((f) => !kept.has(f.properties._fid))
    .map((f) => {
      const ps = polys(f.geometry).map(projectPolygon).filter(Boolean);
      const area = ps.reduce((s, p) => s + Math.abs(ringArea(p[0])), 0);
      const q = f.properties;
      return { name: q.NAME, subjecto: q.SUBJECTO, partof: q.PARTOF, borderprecision: q.BORDERPRECISION, area_km2_in_frame: Math.round(area), fid: q._fid };
    })
    .sort((x, y) => y.area_km2_in_frame - x.area_km2_in_frame || x.fid - y.fid)
    .map(({ fid, ...d }) => d);

  const names = {
    snapshot: snap.id,
    source: snap.source,
    features: rows.map((r) => ({
      name: r.props.NAME, subjecto: r.props.SUBJECTO, partof: r.props.PARTOF, borderprecision: r.props.BORDERPRECISION,
      area_km2: Math.round(r.area), point: r.point,
    })),
    dropped,
  };
  await writeFile(join(OUT_NAMES, `${snap.id}.json`), namesJson(names));

  // 建置後大小估計：每個 feature 的名稱＋各環 encodeLine
  const est = JSON.stringify(rows.map((r) => ({ n: r.props.NAME, g: polys(r.geometry).map((p) => p.map((ring) => encodeLine(ring.slice(0, -1)))) })));
  return {
    id: snap.id,
    features: rows.length,
    names: new Set(rows.map((r) => r.props.NAME)).size,
    geoBytes: Buffer.byteLength(geoText),
    estGz: gzipSync(est, { level: 9 }).length,
    dropped: dropped.length,
    repair,
    bp: rows.reduce((m, r) => ((m[r.props.BORDERPRECISION] = (m[r.props.BORDERPRECISION] || 0) + 1), m), {}),
  };
}

/** names JSON：兩格縮排，每個 feature 一行 */
function namesJson(n) {
  const list = (a) => (a.length ? `[\n${a.map((f) => '    ' + JSON.stringify(f)).join(',\n')}\n  ]` : '[]');
  return `{\n  "snapshot": ${JSON.stringify(n.snapshot)},\n  "source": ${JSON.stringify(n.source)},\n  "features": ${list(n.features)},\n  "dropped": ${list(n.dropped)}\n}\n`;
}

async function main() {
  if (args.includes('--list')) {
    for (const s of SNAPSHOTS) console.log(`${s.id.padEnd(7)} ${s.item.padEnd(20)} ${s.source}`);
    return;
  }
  const ids = args.filter((a, i) => !a.startsWith('--') && !(OVR_AT >= 0 && i === OVR_AT + 1));
  const todo = ids.length ? ids.map((id) => SNAPSHOTS.find((s) => s.id === id) || (() => { throw new Error(`未知的快照 ${id}`); })()) : SNAPSHOTS;

  await mkdir(WORK, { recursive: true });
  await mkdir(OUT_GEO, { recursive: true });
  await mkdir(OUT_NAMES, { recursive: true });
  const clip = join(WORK, 'clip.geojson');
  await writeFile(clip, JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [frameClipPolygon()] } }] }));
  const landLL = join(WORK, 'land-lonlat.geojson');
  await writeLandMask(landLL);

  const results = [];
  for (const s of todo) {
    const r = await prepare(s, clip, landLL);
    results.push(r);
    const extra = STATS ? `  dropped ${r.dropped}  修補 ${r.repair ? `${r.repair.before}→${r.repair.after}（${r.repair.changed}）` : '略過'}  建置估計 gzip ${(r.estGz / 1024).toFixed(1)} KB  BORDERPRECISION ${JSON.stringify(r.bp)}` : '';
    console.log(`[snapshot] ${r.id.padEnd(7)} features ${String(r.features).padStart(4)}  names ${String(r.names).padStart(4)}  geo ${(r.geoBytes / 1024).toFixed(1).padStart(6)} KB${extra}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(`[snapshot] ✗ ${e.stack || e.message}`); process.exitCode = 1; });
}
