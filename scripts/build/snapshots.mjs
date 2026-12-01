// 建置步驟 · 疆域快照：data/snapshots/{geo,maps,meta} ＋ 政權實體 → <out>/data/snapshots/{index.json,<id>.json}
//
// 由 scripts/build/build.mjs 呼叫：export async function buildSnapshots(ctx)，ctx = {root, out, cfg, check, log}。
// 執行期格式見 docs/snapshot-format.md。
//
// 規則：
//   - 只輸出 meta、maps、geo 三者都存在的快照；缺 maps 或 meta 的略過並 log。
//   - feature 對應：maps.map["#<i>"]（i = geo／names 的 features 索引）優先，否則 maps.map[NAME]（NAME 為 null 或空字串用 ""）。
//   - merge_into：沿著鍵追到最終的對應（最多 16 層，偵測循環）；drop：捨棄；沒有對應的 feature 略過並 log。
//   - kind=state：id = polity；level 0 → polities，level 1 → members（帶 parent）。
//     kind=culture：id = "culture:<slug>"；kind=unclaimed：id = "unclaimed:<slug>"（slug 取 label.en，否則鍵）。
//   - 合併單位是「polity + relation」：同一個 id 的多個 feature 以 mapshaper -dissolve 溶解成一個多塊多邊形，
//     但 relation 為 occupied／contested 的部分另成一個單位（id 相同、rel 不同），以免被併入本國而失去占領／爭議標記。
//     label 放在每個單位最大的那一塊；index.json 的 polities 對照以 id 去重。
//   - 凡是有 level 1 成員的 parent：level 0 外框 = parent 自己的 level 0 feature（若有，不含其 occupied／contested 部分）∪ 所有成員
//     （不論成員的 relation），一起溶解後放進 polities
//     （屬性取自 parent 自己的對應；沒有自己的 feature 時用預設值）。成員本身仍輸出在 members。
//   - label：溶解後幾何的內部點（mapshaper innerX/innerY，落在最大的那一塊）；area：Albers 等積座標下的 km²。
//   - color：政權實體 detail.tint；沒有就依 id 雜湊從雅致色盤挑。
//   - 名稱：data/entities/polity/<id>.json 的 name；不存在時看 data/inbox/*/<id>.json 的 name；再不然用 maps 的 label 或 id。
//   - 繪製順序：culture → unclaimed → state（依面積由大到小）。
//   - index.json 的 first 指向涵蓋預設年份 1815 的快照；沒有就取第一個。
//   - index.json 的 polities：{ <政權 id>: [含該政權的快照 id，依年份排序] }，level 0 與 level 1 都算，culture／unclaimed 不列。
//   - 座標：polity.label、group.label 皆為地圖座標（km，Y 向南，0.1 km）。
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import mapshaper from 'mapshaper';
import { encodeLine } from '../../site/js/core/codec.js';

export const DEFAULT_YEAR = 1815;
/** 這些 relation 的部分不併入同政權的其他部分，獨立輸出（id 不變、rel 保留） */
export const SEPARATE_REL = new Set(['occupied', 'contested']);
const GZ_BUDGET = 40 * 1024;

/** 雅致色盤（低彩度、適合半透明疊在羊皮紙底圖上） */
export const PALETTE = [
  '#8c6d4f', '#5a7d9a', '#9a5a5a', '#6b8e5a', '#a3804a', '#7a6a9a', '#4f7f7a', '#a06a7f',
  '#7f7a4f', '#5f6f8f', '#8f5f4f', '#6f8f7f', '#9a7a5a', '#5a6a7a', '#7a8f5a', '#8a5a7a',
];

export function colorFor(id) {
  let h = 0x811c9dc5; // FNV-1a
  for (const ch of id) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return PALETTE[h % PALETTE.length];
}

export const slugify = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unnamed';

const SNAP_RE = /^s(-?\d+)$/;
const r1 = (v) => Math.round(v * 10) / 10 || 0;

async function readJsonSafe(p) {
  try { return JSON.parse(await readFile(p, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${p}: ${e.message}`); }
}
async function listJson(dir) {
  try { return (await readdir(dir)).filter((f) => f.endsWith('.json') || f.endsWith('.geojson')).sort(); } catch { return []; }
}

/** 政權名稱、存續年份與色調：實體優先，inbox 次之 */
async function loadPolities(root) {
  const ent = new Map();
  for (const f of await listJson(join(root, 'data/entities/polity'))) {
    const j = await readJsonSafe(join(root, 'data/entities/polity', f));
    if (j?.id) ent.set(j.id, j);
  }
  const inbox = new Map();
  let agents = [];
  try { agents = (await readdir(join(root, 'data/inbox'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort(); } catch { /* 無 inbox */ }
  for (const a of agents) {
    for (const f of await listJson(join(root, 'data/inbox', a))) {
      const id = f.replace(/\.json$/, '');
      if (inbox.has(id)) continue;
      const j = await readJsonSafe(join(root, 'data/inbox', a, f));
      if (j) inbox.set(id, j);
    }
  }
  return { ent, inbox };
}

function polityInfo(id, pol) {
  const e = pol.ent.get(id);
  if (e) return { zh: e.name?.zh ?? null, en: e.name?.en ?? null, start: e.time?.start ?? null, end: e.time?.end ?? null, tint: e.detail?.tint ?? null };
  const i = pol.inbox.get(id);
  if (i) return { zh: i.name?.zh ?? null, en: i.name?.en ?? null, start: i.time?.start ?? null, end: i.time?.end ?? null, tint: null };
  return null;
}

/** 解析 feature i 的對應（#i 優先，再 NAME；沿 merge_into 追到底） */
export function resolveEntry(map, i, name) {
  let key = `#${i}` in map ? `#${i}` : (name ?? '');
  if (!(key in map)) return { entry: null, key };
  const seen = new Set();
  let e = map[key];
  while (e && e.merge_into !== undefined) {
    if (seen.has(key) || seen.size > 16) throw new Error(`merge_into 形成循環：${[...seen].join(' → ')}`);
    seen.add(key);
    key = e.merge_into;
    e = map[key];
  }
  return { entry: e ?? null, key };
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return Math.abs(a / 2);
}
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const polyArea = (p) => ringArea(p[0]) - p.slice(1).reduce((s, r) => s + ringArea(r), 0);

/** 環：去掉閉合點後編碼 */
function encodeRing(ring) {
  const n = ring.length;
  const r = n > 1 && ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1] ? ring.slice(0, -1) : ring;
  return encodeLine(r);
}

/** 以 mapshaper 依 g 溶解；回傳 Map<g, {polys, label}> */
async function dissolve(features) {
  if (!features.length) return new Map();
  // 加一個遠方的小方塊，確保 mapshaper 判定為平面座標（km），不會誤當經緯度
  const guard = { type: 'Feature', properties: { g: '\u0000guard' }, geometry: { type: 'Polygon', coordinates: [[[-9000, -9000], [-8999, -9000], [-8999, -8999], [-9000, -8999], [-9000, -9000]]] } };
  const fc = { type: 'FeatureCollection', features: [...features, guard] };
  const out = await mapshaper.applyCommands('-i in.json -dissolve g -each "lx=this.innerX, ly=this.innerY" -o out.json precision=0.1', { 'in.json': fc });
  const res = new Map();
  for (const f of JSON.parse(String(out['out.json'])).features) {
    if (f.properties.g === '\u0000guard') continue;
    const polys = polysOf(f.geometry);
    if (!polys.length) continue;
    res.set(f.properties.g, { polys, label: [r1(f.properties.lx), r1(f.properties.ly)] });
  }
  return res;
}

/** 處理單一快照，回傳執行期物件；warn 收集警告 */
export async function buildOne({ id, geo, maps, pol, warn }) {
  const year = Number(SNAP_RE.exec(id)[1]);
  const map = maps.map ?? {};
  const groupsDef = maps.groups ?? {};
  const units = new Map(); // `${layer}|${uid}` → {layer, uid, entry, key, feats:[{geometry, area}]}
  let unmapped = 0;
  const unmappedNames = new Set();

  geo.features.forEach((f, i) => {
    const name = f.properties.NAME;
    const { entry, key } = resolveEntry(map, i, name);
    if (!entry) { unmapped++; unmappedNames.add(name ?? ''); return; }
    if (entry.drop === true) return;
    let uid, layer;
    if (entry.kind === 'culture') { uid = `culture:${slugify(entry.label?.en ?? key)}`; layer = 'polities'; }
    else if (entry.kind === 'unclaimed') { uid = `unclaimed:${slugify(entry.label?.en ?? (key || 'unclaimed'))}`; layer = 'polities'; }
    else if (entry.kind === 'state' && entry.polity) { uid = entry.polity; layer = entry.level === 1 ? 'members' : 'polities'; }
    else { unmapped++; unmappedNames.add(name ?? ''); return; }
    // 合併單位 = polity + relation：同一政權的 occupied／contested 部分獨立成單位，其餘合併
    const sep = entry.kind === 'state' && SEPARATE_REL.has(entry.relation) ? `|${entry.relation}` : '';
    const k = `${layer}|${uid}${sep}`;
    if (!units.has(k)) units.set(k, { layer, uid, entries: [], feats: [] });
    const u = units.get(k);
    const area = polysOf(f.geometry).reduce((s, p) => s + polyArea(p), 0);
    u.feats.push({ geometry: f.geometry, area });
    u.entries.push({ entry, key, area });
  });
  if (unmapped) warn(`${id}：${unmapped} 個 feature 沒有對應，略過（${[...unmappedNames].slice(0, 6).map((n) => n || '""').join('、')}${unmappedNames.size > 6 ? '…' : ''}）`);

  // 母體外框：有 level 1 成員的 parent = 自己的 level 0 feature（若有）∪ 所有成員
  const parentFeats = new Map();
  for (const u of units.values()) {
    if (u.layer !== 'members') continue;
    const parent = u.entries[0].entry.parent;
    if (!parent) continue;
    if (!parentFeats.has(parent)) parentFeats.set(parent, []);
    parentFeats.get(parent).push(...u.feats);
  }
  for (const [p, fs] of parentFeats) {
    const own = units.get(`polities|${p}`);
    if (own) fs.push(...own.feats);
  }

  // 溶解：一般單位一次處理整個快照；母體外框另外處理（與成員幾何重疊，不能放在同一次溶解）
  const dfeats = [];
  for (const [k, u] of units) for (const f of u.feats) dfeats.push({ type: 'Feature', properties: { g: k }, geometry: f.geometry });
  const pfeats = [];
  for (const [p, fs] of parentFeats) for (const f of fs) pfeats.push({ type: 'Feature', properties: { g: `parent|${p}` }, geometry: f.geometry });
  const geoms = await dissolve(dfeats);
  for (const [k, v] of await dissolve(pfeats)) geoms.set(k, v);

  const record = (uid, { entry, key }, g, extra = {}) => {
    const info = entry.kind === 'state' ? polityInfo(uid, pol) : null;
    if (entry.kind === 'state' && !info) warn(`${id}：政權「${uid}」沒有實體也不在 inbox，名稱暫用 id`);
    const area = Math.round(g.polys.reduce((s, p) => s + polyArea(p), 0));
    return {
      id: uid,
      zh: info?.zh ?? entry.label?.zh ?? (entry.kind === 'state' ? uid : key),
      en: info?.en ?? entry.label?.en ?? (entry.kind === 'state' ? uid : key),
      kind: entry.kind,
      rel: entry.kind === 'state' ? (entry.relation ?? null) : null,
      suz: entry.suzerain ?? entry.suz ?? null,
      rank: entry.label_rank ?? (entry.kind === 'state' ? 3 : 4),
      group: entry.group ?? null,
      color: info?.tint ?? colorFor(uid),
      start: info?.start ?? null,
      end: info?.end ?? null,
      label: g.label,
      area,
      rings: g.polys.map((p) => p.map(encodeRing)),
      ...extra,
    };
  };

  const polities = [], members = [];
  for (const [k, u] of units) {
    if (k === `polities|${u.uid}` && parentFeats.has(u.uid)) continue; // 由下面的母體外框取代（占領／爭議部分仍獨立輸出）
    const g = geoms.get(k);
    if (!g) continue;
    // 屬性取自面積最大的那一塊的對應
    const main = [...u.entries].sort((a, b) => b.area - a.area)[0];
    if (u.layer === 'members') members.push(record(u.uid, main, g, { parent: main.entry.parent ?? null }));
    else polities.push(record(u.uid, main, g));
  }
  for (const [p] of parentFeats) {
    const g = geoms.get(`parent|${p}`);
    if (!g) continue;
    const own = units.get(`polities|${p}`);
    const main = own ? [...own.entries].sort((a, b) => b.area - a.area)[0] : { entry: { kind: 'state', relation: 'sovereign', label_rank: 1 }, key: p };
    polities.push(record(p, main, g));
  }

  const ORDER = { culture: 0, unclaimed: 1, state: 2 };
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  const byOrder = (a, b) => ORDER[a.kind] - ORDER[b.kind] || b.area - a.area || cmp(a.id, b.id) || cmp(a.rel ?? '', b.rel ?? '');
  polities.sort(byOrder);
  members.sort(byOrder);

  // 小邦群組：標籤取群組成員標籤的面積加權平均
  const groupIds = [...new Set([...polities, ...members].map((p) => p.group).filter(Boolean))].sort();
  const groups = groupIds.map((gid) => {
    const ms = [...polities, ...members].filter((p) => p.group === gid);
    const A = ms.reduce((s, p) => s + p.area, 0) || 1;
    const label = [r1(ms.reduce((s, p) => s + p.label[0] * p.area, 0) / A), r1(ms.reduce((s, p) => s + p.label[1] * p.area, 0) / A)];
    const info = polityInfo(gid, pol);
    const def = groupsDef[gid] ?? {};
    return { id: gid, zh: def.zh ?? info?.zh ?? gid, en: def.en ?? info?.en ?? gid, label };
  });

  return { id, year, polities, members, groups };
}

export async function buildSnapshots(ctx) {
  const { root, out } = ctx;
  const log = ctx.log ?? (() => {});
  const warn = (m) => log(`⚠ ${m}`);
  const dir = (s) => join(root, 'data/snapshots', s);
  const geoIds = (await listJson(dir('geo'))).map((f) => f.replace(/\.geojson$/, '')).filter((id) => SNAP_RE.test(id));
  const pol = await loadPolities(root);

  const entries = [];
  const skipped = [];
  await mkdir(join(out, 'data/snapshots'), { recursive: true });
  for (const id of geoIds) {
    const [meta, maps] = await Promise.all([readJsonSafe(join(dir('meta'), `${id}.json`)), readJsonSafe(join(dir('maps'), `${id}.json`))]);
    if (!meta || !maps) { skipped.push(`${id}（缺 ${[!meta && 'meta', !maps && 'maps'].filter(Boolean).join('、')}）`); continue; }
    const geo = JSON.parse(await readFile(join(dir('geo'), `${id}.geojson`), 'utf8'));
    const snap = await buildOne({ id, geo, maps, pol, warn });
    const json = JSON.stringify(snap);
    await writeFile(join(out, 'data/snapshots', `${id}.json`), json + '\n');
    const gz = gzipSync(json, { level: 9 }).length;
    if (gz > GZ_BUDGET) warn(`${id}.json gzip ${(gz / 1024).toFixed(1)} KB，超過 ${GZ_BUDGET / 1024} KB 目標`);
    entries.push({
      id, year: snap.year, from: meta.from, to: meta.to, file: `${id}.json`,
      caption: meta.caption ?? null, note: meta.note ?? null,
      _stats: { polities: snap.polities.length, members: snap.members.length, bytes: json.length, gz },
      _ids: [...new Set([...snap.polities, ...snap.members].filter((p) => p.kind === 'state').map((p) => p.id))],
    });
  }
  entries.sort((a, b) => a.from - b.from || a.year - b.year);
  const first = entries.find((e) => e.from <= DEFAULT_YEAR && DEFAULT_YEAR < e.to) ?? entries[0] ?? null;
  // 政權 → 含有它的快照（level 0 與 level 1；不含 culture／unclaimed），依年份排序
  const byPolity = new Map();
  for (const e of [...entries].sort((a, b) => a.year - b.year)) {
    for (const pid of e._ids) {
      if (!byPolity.has(pid)) byPolity.set(pid, []);
      byPolity.get(pid).push(e.id);
    }
  }
  const polities = Object.fromEntries([...byPolity].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const index = { v: 1, first: first ? first.file : null, snapshots: entries.map(({ _stats, _ids, ...e }) => e), polities };
  await writeFile(join(out, 'data/snapshots/index.json'), JSON.stringify(index) + '\n');

  if (skipped.length) log(`快照略過 ${skipped.length} 個：${skipped.join('、')}`);
  for (const e of entries) log(`  ${e.id}：政權 ${e._stats.polities}、成員 ${e._stats.members}，${(e._stats.bytes / 1024).toFixed(1)} KB（gzip ${(e._stats.gz / 1024).toFixed(1)} KB）`);
  log(`快照輸出 ${entries.length} 個；first = ${index.first}`);
  return { index, stats: entries.map((e) => ({ id: e.id, ...e._stats })), skipped };
}
