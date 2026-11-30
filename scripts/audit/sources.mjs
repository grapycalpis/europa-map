#!/usr/bin/env node
// 出處與查核稽核。
// 借用江山時序 scripts/audit_sources.js 的思路（works 登錄、紀錄必須有出處、CI 擋缺漏），
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
// 擴充：證據先行、查核結果獨立存放在 data/checks/、查核者不得是作者（以寫入帳本比對）、
//       catalog 只算 unverified、failed 一律失敗。
//
// 用法：node scripts/audit/sources.mjs [--dev]   （預設嚴格模式；--dev 時缺查核檔只發警告）
import { pathToFileURL } from 'node:url';
import { loadAll, loadLedger, sourceLists, CHECKERS, EVENTLIKE, ROOT } from '../lib/data.mjs';

export const name = 'sources';

/** 需要出處的位置：實體本身（依 type）、每個行跡站點、每筆城市沿革 */
function requiredLists(e) {
  const out = [];
  const lists = sourceLists(e);
  if (EVENTLIKE.has(e.type) || ['person', 'concept'].includes(e.type)) out.push(lists[0]);
  out.push(...lists.slice(1));
  return out;
}

export async function lint({ data, strict, ledger }) {
  ledger ??= await loadLedger(data.root);
  const errors = [], warnings = [];
  const stats = { sources: 0, verified: 0, unverified: 0, failed: 0, unchecked: 0 };
  const missing = strict ? errors : warnings;

  for (const [id, rec] of data.entities) {
    const e = rec.json;
    if (!e || e.status !== 'ready') continue;
    for (const { path, sources } of requiredLists(e)) {
      if (!sources.length) errors.push(`${rec.rel} ${path || 'sources'}: 缺少出處`);
    }
    const all = sourceLists(e).flatMap(({ path, sources }) => sources.map((s) => ({ key: path ? `${path}.${s.id}` : s.id, s })));
    if (!all.length) continue;
    for (const { key, s } of all) {
      stats.sources++;
      if (!data.works.has(s.work)) errors.push(`${rec.rel} 出處 ${key}: 引用的著作「${s.work}」未登錄於 data/sources/works/`);
    }

    // 寫入帳本：查核者不得寫過實體；authored_by 應出現在寫入者中
    const writers = ledger.get(rec.rel) ?? new Set();
    for (const w of writers) if (CHECKERS.has(w)) errors.push(`${rec.rel}: 查核者「${w}」曾寫入此實體，不得再查核它`);
    const author = e.provenance?.authored_by;
    if (writers.size && author && !writers.has(author)) warnings.push(`${rec.rel}: provenance.authored_by「${author}」不在寫入帳本的寫入者中（${[...writers].join('、')}）`);

    const chk = data.checks.get(id);
    if (!chk) { missing.push(`${rec.rel}: 尚無查核檔 data/checks/${id}.json`); stats.unchecked += all.length; continue; }
    const chkWriters = ledger.get(chk.rel) ?? new Set();
    for (const w of chkWriters) if (!CHECKERS.has(w)) errors.push(`${chk.rel}: 只有查核 agent 能寫入查核檔，帳本顯示「${w}」曾寫入`);
    const results = new Map((chk.json.results ?? []).map((r) => [r.source, r]));
    for (const { key } of all) {
      const r = results.get(key);
      if (!r) { missing.push(`${chk.rel}: 缺少出處「${key}」的查核結果`); stats.unchecked++; continue; }
      if (!CHECKERS.has(r.by)) errors.push(`${chk.rel} ${key}: by「${r.by}」不是查核 agent`);
      if (r.by === author) errors.push(`${chk.rel} ${key}: 查核者與作者相同（${author}）`);
      if (r.status === 'failed') { errors.push(`${chk.rel} ${key}: 查核失敗：${r.note ?? ''}`); stats.failed++; }
      else if (r.status === 'verified') stats.verified++;
      else stats.unverified++;
    }
    for (const k of results.keys()) if (!all.some((a) => a.key === k)) warnings.push(`${chk.rel}: 查核結果「${k}」對不到任何出處（出處可能已改動，需重新查核）`);
  }
  return { errors, warnings, stats };
}

/** 依查核結果推算實體是否含 unverified 出處（建置時使用） */
export function unverifiedKeys(e, chk) {
  const results = new Map((chk?.json?.results ?? []).map((r) => [r.source, r]));
  const out = [];
  for (const { path, sources } of sourceLists(e)) {
    for (const s of sources) {
      const key = path ? `${path}.${s.id}` : s.id;
      const r = results.get(key);
      if (!r || r.status !== 'verified') out.push(key);
    }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const strict = !process.argv.includes('--dev');
  const data = await loadAll(ROOT);
  const { errors, warnings, stats } = await lint({ data, strict });
  for (const w of warnings) console.warn(`⚠ ${w}`);
  for (const e of errors) console.error(`✗ ${e}`);
  console.log(`[sources] 出處 ${stats.sources} 筆：verified ${stats.verified}、unverified ${stats.unverified}、failed ${stats.failed}、未查核 ${stats.unchecked}`);
  console.log(`[sources] ${errors.length} 個錯誤、${warnings.length} 個警告（${strict ? '嚴格' : '開發'}模式）`);
  process.exitCode = errors.length ? 1 : 0;
}
