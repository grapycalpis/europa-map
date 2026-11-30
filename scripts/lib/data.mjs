// 資料載入與走訪工具（lint、稽核、建置、報告共用）
import { readdir, readFile, access } from 'node:fs/promises';
import { join, basename, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const ENTITY_TYPES = ['person', 'place', 'polity', 'event', 'battle', 'treaty', 'concept'];
export const EVENTLIKE = new Set(['event', 'battle', 'treaty']);
export const CHECKERS = new Set(['fact-checker']);

const exists = (p) => access(p).then(() => true, () => false);

async function readJsonDir(dir, root = ROOT) {
  if (!(await exists(dir))) return [];
  const out = [];
  for (const f of (await readdir(dir)).sort()) {
    if (!f.endsWith('.json')) continue;
    const path = join(dir, f);
    const raw = await readFile(path, 'utf8');
    let json = null, error = null;
    try { json = JSON.parse(raw); } catch (e) { error = e.message; }
    out.push({ file: f, path, rel: relative(root, path).split('\\').join('/'), json, error, raw });
  }
  return out;
}

/** 載入所有資料。回傳 { entities: Map<id, rec>, works, checks, inbox, metas, maps, files } */
export async function loadAll(root = ROOT) {
  const entities = new Map();
  const parseErrors = [];
  const files = [];
  for (const type of ENTITY_TYPES) {
    for (const rec of await readJsonDir(join(root, 'data/entities', type), root)) {
      files.push(rec);
      if (rec.error) { parseErrors.push(`${rec.rel}: JSON 解析失敗：${rec.error}`); continue; }
      rec.dirType = type;
      rec.idFromFile = basename(rec.file, '.json');
      const id = rec.json?.id ?? rec.idFromFile;
      if (entities.has(id)) parseErrors.push(`${rec.rel}: id「${id}」與 ${entities.get(id).rel} 重複`);
      else entities.set(id, rec);
    }
  }
  const load = async (sub) => {
    const recs = await readJsonDir(join(root, sub), root);
    for (const r of recs) if (r.error) parseErrors.push(`${r.rel}: JSON 解析失敗：${r.error}`);
    return recs.filter((r) => !r.error);
  };
  const works = new Map((await load('data/sources/works')).map((r) => [basename(r.file, '.json'), r]));
  const checks = new Map((await load('data/checks')).map((r) => [basename(r.file, '.json'), r]));
  const metas = await load('data/snapshots/meta');
  const maps = await load('data/snapshots/maps');
  const inbox = new Map();
  const inboxRoot = join(root, 'data/inbox');
  if (await exists(inboxRoot)) {
    for (const agent of await readdir(inboxRoot)) {
      for (const r of await load(`data/inbox/${agent}`)) inbox.set(basename(r.file, '.json'), { ...r, agent });
    }
  }
  return { root, entities, works, checks, metas, maps, inbox, parseErrors };
}

/** 讀取寫入帳本：Map<file, Set<agent>> */
export async function loadLedger(root = ROOT) {
  const map = new Map();
  const p = join(root, 'data/ledger/writes.jsonl');
  if (!(await exists(p))) return map;
  for (const line of (await readFile(p, 'utf8')).split('\n')) {
    if (!line.trim()) continue;
    try {
      const { agent, file } = JSON.parse(line);
      if (!map.has(file)) map.set(file, new Set());
      map.get(file).add(agent);
    } catch { /* 略過壞行 */ }
  }
  return map;
}

/**
 * 走訪實體中所有中文／英文文字欄位。
 * 回呼參數：{ path, lang, text, prose, display }
 *   prose：可含 [[ ]] 的富文本欄位
 *   display：會顯示給讀者的中文欄位（別名、原文名除外），套用中國大陸用語檢查
 */
export function* textFields(e) {
  const L = (obj, path, prose, display = true) => {
    if (!obj || typeof obj !== 'object') return [];
    return ['zh', 'en'].filter((k) => typeof obj[k] === 'string').map((k) => ({ path: `${path}.${k}`, lang: k, text: obj[k], prose, display: k === 'zh' && display }));
  };
  yield* L(e.name, 'name', false);
  for (const [i, a] of (e.aliases?.zh ?? []).entries()) yield { path: `aliases.zh[${i}]`, lang: 'zh', text: a, prose: false, display: false };
  yield* L(e.summary, 'summary', true);
  const d = e.detail ?? {};
  if (d.lesson) {
    for (const k of ['background', 'course', 'consequences']) yield* L(d.lesson[k], `detail.lesson.${k}`, true);
    for (const [i, p] of (d.lesson.prereq ?? []).entries()) yield* L(p?.why, `detail.lesson.prereq[${i}].why`, true);
  }
  yield* L(d.outcome, 'detail.outcome', true);
  yield* L(d.terms, 'detail.terms', true);
  yield* L(d.body, 'detail.body', true);
  for (const [i, s] of (d.sides ?? []).entries()) yield* L(s?.label, `detail.sides[${i}].label`, false);
  for (const [i, r] of (d.routes ?? []).entries()) yield* L(r?.label, `detail.routes[${i}].label`, false);
  for (const [i, r] of (d.roles ?? []).entries()) yield* L(r?.title, `detail.roles[${i}].title`, false);
  if (d.journey) {
    yield* L(d.journey.title, 'detail.journey.title', false);
    for (const [i, s] of (d.journey.stops ?? []).entries()) {
      yield* L(s?.title, `detail.journey.stops[${i}].title`, false);
      yield* L(s?.desc, `detail.journey.stops[${i}].desc`, true);
    }
  }
  for (const [i, g] of (d.genealogy ?? []).entries()) {
    if (typeof g?.name_zh === 'string') yield { path: `detail.genealogy[${i}].name_zh`, lang: 'zh', text: g.name_zh, prose: false, display: true };
    yield* L(g?.note, `detail.genealogy[${i}].note`, true);
  }
  if (typeof d.modern?.country === 'string') yield { path: 'detail.modern.country', lang: 'zh', text: d.modern.country, prose: false, display: true };
}

/** 快照 meta 的文字欄位 */
export function* metaTextFields(m) {
  for (const k of ['caption', 'note']) {
    for (const lang of ['zh', 'en']) {
      if (typeof m?.[k]?.[lang] === 'string') yield { path: `${k}.${lang}`, lang, text: m[k][lang], prose: true, display: lang === 'zh' };
    }
  }
}

/** 實體中所有「出處清單」的位置：[{ path, sources }] */
export function sourceLists(e) {
  const out = [{ path: '', sources: e.sources ?? [] }];
  for (const [i, s] of (e.detail?.journey?.stops ?? []).entries()) out.push({ path: `journey.stops[${i}]`, sources: s?.sources ?? [] });
  for (const [i, g] of (e.detail?.genealogy ?? []).entries()) out.push({ path: `genealogy[${i}]`, sources: g?.sources ?? [] });
  return out;
}

/** 實體中所有指向其他實體的結構化參照：[{ path, id }] */
export function* structuredRefs(e) {
  const d = e.detail ?? {};
  const R = function* (path, v) { if (typeof v === 'string' && v) yield { path, id: v }; };
  const RA = function* (path, arr) { for (const [i, v] of (Array.isArray(arr) ? arr : []).entries()) yield* R(`${path}[${i}]`, v); };
  yield* RA('related', e.related);
  yield* R('geo.place', e.geo?.place);
  if (d.lesson) {
    for (const [i, p] of (d.lesson.prereq ?? []).entries()) yield* R(`detail.lesson.prereq[${i}].id`, p?.id);
    yield* RA('detail.lesson.key_people', d.lesson.key_people);
  }
  for (const [i, s] of (d.sides ?? []).entries()) { yield* RA(`detail.sides[${i}].polities`, s?.polities); yield* RA(`detail.sides[${i}].commanders`, s?.commanders); }
  yield* RA('detail.parties', d.parties);
  for (const [i, r] of (d.roles ?? []).entries()) yield* R(`detail.roles[${i}].polity`, r?.polity);
  for (const [i, s] of (d.journey?.stops ?? []).entries()) yield* R(`detail.journey.stops[${i}].place`, s?.place);
  for (const [i, g] of (d.genealogy ?? []).entries()) yield* R(`detail.genealogy[${i}].polity`, g?.polity);
  for (const [i, c] of (d.capitals ?? []).entries()) yield* R(`detail.capitals[${i}].place`, c?.place);
  yield* RA('detail.predecessors', d.predecessors);
  yield* RA('detail.successors', d.successors);
  yield* R('detail.parent', d.parent);
  yield* RA('detail.members', d.members);
  yield* RA('detail.see_also', d.see_also);
}
