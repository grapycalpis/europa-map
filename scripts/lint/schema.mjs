// 結構驗證：實體、著作、查核檔
import { validateEntity, validateWork, CHECK_STATUS, CHECK_METHOD } from '../lib/schema.mjs';

export const name = 'schema';
export async function lint({ data, strict }) {
  const errors = [...data.parseErrors], warnings = [];
  for (const rec of data.entities.values()) {
    const r = validateEntity(rec, { strict });
    r.errors.forEach((m) => errors.push(`${rec.rel}: ${m}`));
    r.warnings.forEach((m) => warnings.push(`${rec.rel}: ${m}`));
  }
  for (const rec of data.works.values()) {
    const r = validateWork(rec);
    r.errors.forEach((m) => errors.push(`${rec.rel}: ${m}`));
    r.warnings.forEach((m) => warnings.push(`${rec.rel}: ${m}`));
  }
  for (const [id, rec] of data.checks) {
    const c = rec.json;
    if (c?.entity !== id) errors.push(`${rec.rel}: entity 必須等於檔名「${id}」`);
    if (!data.entities.has(id)) errors.push(`${rec.rel}: 對應的實體「${id}」不存在`);
    if (!Array.isArray(c?.results)) { errors.push(`${rec.rel}: results 必須是陣列`); continue; }
    c.results.forEach((x, i) => {
      if (!x?.source) errors.push(`${rec.rel}: results[${i}].source 必填`);
      if (!CHECK_STATUS.has(x?.status)) errors.push(`${rec.rel}: results[${i}].status 必須是 verified|unverified|failed`);
      if (!CHECK_METHOD.has(x?.method)) errors.push(`${rec.rel}: results[${i}].method 必須是 fulltext|preview|catalog`);
      if (x?.status === 'verified' && x?.method === 'catalog') errors.push(`${rec.rel}: results[${i}] 只確認書目存在（catalog）不得判為 verified`);
      if (!x?.by) errors.push(`${rec.rel}: results[${i}].by 必填`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x?.at ?? '')) errors.push(`${rec.rel}: results[${i}].at 必須是 YYYY-MM-DD`);
    });
  }
  // 重複的 Wikidata QID
  const qids = new Map();
  for (const [id, rec] of data.entities) {
    const q = rec.json?.wikidata;
    if (!q) continue;
    if (qids.has(q)) errors.push(`${rec.rel}: Wikidata ${q} 已被「${qids.get(q)}」使用`);
    else qids.set(q, id);
  }
  return { errors, warnings };
}
