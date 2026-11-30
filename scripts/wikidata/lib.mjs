// Wikidata 快取格式與維基網址解析（建置、lint、前端資料共用）
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const CACHE_REL = 'data/cache/wikidata.json';
export const UA = 'europa-map-build/0.1 (static atlas build script)';

export async function loadCache(root) {
  try { return JSON.parse(await readFile(join(root, CACHE_REL), 'utf8')); }
  catch { return { entities: {} }; }
}

/** zhwiki 優先（以 /zh-tw/ 顯示台灣用字），沒有則退回 enwiki；都沒有回傳 null */
export function wikiUrl(rec) {
  if (!rec) return null;
  const enc = (t) => encodeURIComponent(t.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':');
  if (rec.zhwiki) return { lang: 'zh', url: `https://zh.wikipedia.org/zh-tw/${enc(rec.zhwiki)}` };
  if (rec.enwiki) return { lang: 'en', url: `https://en.wikipedia.org/wiki/${enc(rec.enwiki)}` };
  return null;
}

/** Wikidata 時間值 → { y, precision }。Wikidata 的西元前年份以負號表示（-0216 = 前 216 年）。 */
export function parseWdTime(v) {
  if (!v || typeof v.time !== 'string') return null;
  const m = /^([+-])(\d+)-/.exec(v.time);
  if (!m) return null;
  let y = Number(m[2]) * (m[1] === '-' ? -1 : 1);
  if (y === 0) y = -1;
  return { y, precision: v.precision ?? 9 };
}

/** 依精度回傳年份容差 */
export function yearTolerance(precision, base) {
  if (precision <= 6) return 1000;
  if (precision === 7) return 100;
  if (precision === 8) return 10;
  return base;
}
