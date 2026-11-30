#!/usr/bin/env node
// Wikidata 防幻覺檢查（只讀快取，不連網；也作為 lint 模組）。
// 分級：單項不符 → 警告；兩項以上不符，或人物的 P31 不是 Q5 → 錯誤。
// 例外：實體寫 "wikidata_override": "理由" 時，降為警告；例外總數有上限（ratchet）。
// 用法：node scripts/wikidata/check.mjs [--labels]   （--labels 另外輸出 zh-tw 譯名差異報告）
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAll, EVENTLIKE, ROOT } from '../lib/data.mjs';
import { haversineKm } from '../../site/js/core/projection.js';
import { loadCache, yearTolerance } from './lib.mjs';

export const name = 'wikidata';
export const MAX_OVERRIDES = 15;

const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(the|of|and|de|von|van|la|le)\b/g, ' ').split(/\s+/).filter(Boolean);
const subset = (a, b) => a.length > 0 && a.every((t) => b.includes(t));

export function labelMatches(e, w) {
  const ours = [e.name?.en, ...(e.aliases?.en ?? [])].map(norm).filter((t) => t.length);
  const theirs = [w.label_en, ...(w.aliases_en ?? []), w.enwiki].map(norm).filter((t) => t.length);
  return ours.some((a) => theirs.some((b) => subset(a, b) || subset(b, a)));
}

export function checkOne(e, w) {
  const issues = [];
  let hard = false;
  if (!labelMatches(e, w)) issues.push(`英文名稱「${e.name?.en}」對不上 Wikidata 標籤「${w.label_en}」`);
  const t = e.time ?? {};
  const yearCheck = (p, ours, base, label) => {
    const v = w[p];
    if (!v || !Number.isInteger(ours)) return;
    const tol = yearTolerance(v.precision, base);
    if (Math.abs(v.y - ours) > tol) issues.push(`${label}：Wikidata ${p}=${v.y}，本站 ${ours}（容差 ±${tol}）`);
  };
  if (e.type === 'person') {
    if (!(w.p31 ?? []).includes('Q5')) { issues.push(`人物的 P31 不是 Q5（${(w.p31 ?? []).join(',') || '無'}）`); hard = true; }
    yearCheck('P569', t.start, 2, '出生年');
    yearCheck('P570', t.end, 2, '卒年');
  } else if (EVENTLIKE.has(e.type)) {
    if (w.P585) yearCheck('P585', t.start, 1, '事件年份');
    else { yearCheck('P580', t.start, 1, '起始年'); yearCheck('P582', t.end ?? t.start, 1, '結束年'); }
    if ((w.p31 ?? []).includes('Q5')) { issues.push('事件對應到人物（P31=Q5）'); hard = true; }
  }
  if (['place', 'battle'].includes(e.type) && w.P625 && Array.isArray(e.geo?.coord)) {
    const d = haversineKm(e.geo.coord[0], e.geo.coord[1], w.P625[0], w.P625[1]);
    if (d > 50) issues.push(`座標相距 ${Math.round(d)} km（上限 50 km）`);
  }
  const soft = [];
  if (e.type === 'polity') {
    if (w.P571 && Number.isInteger(t.start) && Math.abs(w.P571.y - t.start) > yearTolerance(w.P571.precision, 25)) soft.push(`成立年：Wikidata ${w.P571.y}，本站 ${t.start}`);
    if (w.P576 && Number.isInteger(t.end) && Math.abs(w.P576.y - t.end) > yearTolerance(w.P576.precision, 25)) soft.push(`滅亡年：Wikidata ${w.P576.y}，本站 ${t.end}`);
  }
  return { issues, hard, soft };
}

export async function lint({ root, data, strict }) {
  const errors = [], warnings = [];
  const cache = await loadCache(root);
  let overrides = 0;
  for (const rec of data.entities.values()) {
    const e = rec.json;
    if (!e?.wikidata) continue;
    const w = cache.entities?.[e.wikidata];
    if (!w) { (strict ? errors : warnings).push(`${rec.rel}: ${e.wikidata} 不在快取中，請執行 node scripts/wikidata/resolve.mjs`); continue; }
    const { issues, hard, soft } = checkOne(e, w);
    soft.forEach((m) => warnings.push(`${rec.rel} (${e.wikidata}): ${m}`));
    if (!issues.length) continue;
    const msg = `${rec.rel} (${e.wikidata}): ${issues.join('；')}`;
    if (e.wikidata_override) { overrides++; warnings.push(`${msg}（已註記例外：${e.wikidata_override}）`); }
    else if (hard || issues.length >= 2) errors.push(msg);
    else warnings.push(msg);
  }
  if (overrides > MAX_OVERRIDES) errors.push(`wikidata_override 共 ${overrides} 個，超過上限 ${MAX_OVERRIDES}`);
  return { errors, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = await loadAll(ROOT);
  const { errors, warnings } = await lint({ root: ROOT, data, strict: true });
  warnings.forEach((w) => console.warn(`⚠ ${w}`));
  errors.forEach((e) => console.error(`✗ ${e}`));
  if (process.argv.includes('--labels')) {
    const cache = await loadCache(ROOT);
    const rows = [];
    for (const rec of data.entities.values()) {
      const w = cache.entities?.[rec.json?.wikidata];
      if (w?.label_zh_tw && w.label_zh_tw !== rec.json.name?.zh) rows.push(`| ${rec.json.id} | ${rec.json.name?.zh} | ${w.label_zh_tw} |`);
    }
    await mkdir(join(ROOT, 'reports'), { recursive: true });
    await writeFile(join(ROOT, 'reports/zh-tw-label-diff.md'), ['# 本站譯名與 Wikidata zh-tw 標籤差異（僅供參考）', '', '| id | 本站 | Wikidata zh-tw |', '|---|---|---|', ...rows, ''].join('\n'));
    console.log(`[wikidata] 譯名差異 ${rows.length} 筆 → reports/zh-tw-label-diff.md`);
  }
  console.log(`[wikidata] ${errors.length} 錯誤、${warnings.length} 警告`);
  process.exitCode = errors.length ? 1 : 0;
}
