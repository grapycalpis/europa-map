// 禁止在 data/ 手寫維基百科網址：維基連結一律由建置時從 Wikidata sitelinks 解析
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const name = 'wiki-url';
const SKIP = new Set(['cache', 'ledger']);

async function* walk(dir, rel = '') {
  for (const ent of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) { if (!(rel === '' && SKIP.has(ent.name))) yield* walk(join(dir, ent.name), r); }
    else if (/\.(json|jsonl|geojson|md)$/.test(ent.name) && ent.name !== 'SOURCES.md') yield { path: join(dir, ent.name), rel: `data/${r}` };
  }
}

export async function lint({ root }) {
  const errors = [];
  for await (const f of walk(join(root, 'data'))) {
    const text = await readFile(f.path, 'utf8');
    const m = text.match(/[a-z-]*\.?wikipedia\.org[^\s"']*/i);
    if (m) errors.push(`${f.rel}: 禁止手寫維基百科網址（${m[0].slice(0, 60)}）；請改由 Wikidata QID 解析`);
  }
  return { errors, warnings: [] };
}
