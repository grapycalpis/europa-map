#!/usr/bin/env node
// Wikidata 解析（唯一會連網的資料步驟）：把實體引用的 QID 抓進 data/cache/wikidata.json。
// 用法：
//   node scripts/wikidata/resolve.mjs                  # 抓取快取中還沒有的 QID
//   node scripts/wikidata/resolve.mjs --refresh        # 重抓所有 QID
//   node scripts/wikidata/resolve.mjs --search <id>... # 為實體列出候選 QID（不寫入實體；由 entity-linker 判斷後填入）
// 規則：每批最多 50 個、批次之間間隔 1 秒；User-Agent 用通用名稱，不含個人資訊。
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { loadAll, ROOT } from '../lib/data.mjs';
import { loadCache, parseWdTime, CACHE_REL, UA } from './lib.mjs';

const API = 'https://www.wikidata.org/w/api.php';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params, attempt = 0) {
  const url = `${API}?${new URLSearchParams({ format: 'json', ...params })}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
  if ((res.status === 429 || res.status >= 500) && attempt < 4) { await sleep(2000 * 2 ** attempt); return api(params, attempt + 1); }
  if (!res.ok) throw new Error(`Wikidata API ${res.status}`);
  return res.json();
}

const claimVals = (c, p) => (c?.[p] ?? []).map((s) => s.mainsnak?.datavalue?.value).filter((v) => v !== undefined);

function compact(e) {
  const c = e.claims ?? {};
  const t = (p) => { const v = claimVals(c, p)[0]; return v ? parseWdTime(v) : null; };
  const coord = claimVals(c, 'P625')[0];
  const rec = {
    label_en: e.labels?.en?.value ?? null,
    aliases_en: (e.aliases?.en ?? []).map((a) => a.value),
    desc_en: e.descriptions?.en?.value ?? null,
    label_zh_tw: e.labels?.['zh-tw']?.value ?? e.labels?.['zh-hant']?.value ?? null,
    label_zh: e.labels?.zh?.value ?? null,
    enwiki: e.sitelinks?.enwiki?.title ?? null,
    zhwiki: e.sitelinks?.zhwiki?.title ?? null,
    p31: claimVals(c, 'P31').map((v) => v.id),
  };
  for (const p of ['P569', 'P570', 'P585', 'P580', 'P582', 'P571', 'P576']) { const v = t(p); if (v) rec[p] = v; }
  if (coord) rec.P625 = [Math.round(coord.longitude * 1e4) / 1e4, Math.round(coord.latitude * 1e4) / 1e4];
  return rec;
}

async function getEntities(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const j = await api({ action: 'wbgetentities', ids: batch.join('|'), props: 'labels|aliases|descriptions|sitelinks|claims', languages: 'en|zh|zh-tw|zh-hant', sitefilter: 'enwiki|zhwiki' });
    for (const [q, e] of Object.entries(j.entities ?? {})) if (!e.missing) out[q] = compact(e);
    if (i + 50 < ids.length) await sleep(1000);
  }
  return out;
}

const args = process.argv.slice(2);
const data = await loadAll(ROOT);

if (args[0] === '--search') {
  for (const id of args.slice(1)) {
    const rec = data.entities.get(id);
    const q = rec?.json?.name?.en ?? id.replace(/-/g, ' ');
    const s = await api({ action: 'wbsearchentities', search: q, language: 'en', type: 'item', limit: '7' });
    const cands = (s.search ?? []).map((x) => x.id);
    const det = cands.length ? await getEntities(cands) : {};
    console.log(`\n## ${id}（${rec?.json?.name?.zh ?? '?'} / ${q}；time ${JSON.stringify(rec?.json?.time ?? null)}；geo ${JSON.stringify(rec?.json?.geo?.coord ?? null)}）`);
    for (const qid of cands) {
      const d = det[qid] ?? {};
      const yrs = ['P569', 'P570', 'P585', 'P580', 'P582', 'P571', 'P576'].filter((p) => d[p]).map((p) => `${p}=${d[p].y}`).join(' ');
      console.log(`- ${qid} | ${d.label_en ?? ''} | ${d.desc_en ?? ''} | zh-tw:${d.label_zh_tw ?? '-'} | P31:${(d.p31 ?? []).slice(0, 3).join(',')} | ${yrs} | ${d.P625 ? 'coord ' + d.P625.join(',') : ''}`);
    }
    await sleep(1000);
  }
  process.exit(0);
}

const cache = await loadCache(ROOT);
cache.entities ??= {};
const wanted = [...new Set([...data.entities.values()].map((r) => r.json?.wikidata).filter(Boolean))];
const todo = args.includes('--refresh') ? wanted : wanted.filter((q) => !cache.entities[q]);
console.log(`[wikidata] 實體引用 ${wanted.length} 個 QID，需抓取 ${todo.length} 個`);
if (todo.length) {
  Object.assign(cache.entities, await getEntities(todo));
  cache.fetched_at = new Date().toISOString().slice(0, 10);
}
// 移除不再引用的 QID，並排序，讓 diff 穩定
cache.entities = Object.fromEntries(Object.entries(cache.entities).filter(([q]) => wanted.includes(q)).sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1))));
await mkdir(join(ROOT, 'data/cache'), { recursive: true });
await writeFile(join(ROOT, CACHE_REL), JSON.stringify(cache, null, 2) + '\n');
console.log(`[wikidata] 快取共 ${Object.keys(cache.entities).length} 筆 → ${CACHE_REL}`);
