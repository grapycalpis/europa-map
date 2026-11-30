// 內文標記與參照完整性：[[id|文字]] 必須解析得到實體；禁止其他標記；結構化參照必須存在
import { parseRich, linksOf, paragraphs } from '../../site/js/core/markup.js';
import { textFields, metaTextFields, structuredRefs } from '../lib/data.mjs';

export const name = 'markup';

export async function lint({ data, strict }) {
  const errors = [], warnings = [];
  const resolve = (id) => {
    const rec = data.entities.get(id);
    if (rec) {
      if (rec.json?.status === 'stub') return strict ? `指向 stub「${id}」（嚴格模式不允許）` : null;
      return null;
    }
    if (!strict && data.inbox.has(id)) return null;
    return `指向不存在的實體「${id}」`;
  };
  const checkProse = (where, text, selfId) => {
    const { nodes, errors: perr } = parseRich(text);
    perr.forEach((m) => errors.push(`${where}: ${m}`));
    for (const n of nodes) {
      if (n.t === 'link') {
        const r = resolve(n.id);
        if (r) errors.push(`${where}: ${r}`);
        if (n.id === selfId) warnings.push(`${where}: 連結到自己「${n.id}」`);
      } else {
        if (/<\/?[a-z][^>]*>/i.test(n.v)) errors.push(`${where}: 不允許 HTML 標記`);
        if (/https?:\/\//.test(n.v)) errors.push(`${where}: 內文不允許網址`);
        if (/\*\*|__|\]\(/.test(n.v)) errors.push(`${where}: 不允許 Markdown 標記`);
      }
    }
  };
  for (const [id, rec] of data.entities) {
    const e = rec.json;
    for (const f of textFields(e)) if (f.prose) checkProse(`${rec.rel} ${f.path}`, f.text, id);
    for (const { path, id: ref } of structuredRefs(e)) {
      const r = resolve(ref);
      if (r) errors.push(`${rec.rel} ${path}: ${r}`);
    }
    if (strict && e.status === 'ready') {
      for (const [i, s] of (e.detail?.journey?.stops ?? []).entries()) if (linksOf(s?.desc?.zh ?? '').length === 0) errors.push(`${rec.rel} detail.journey.stops[${i}].desc.zh: 每個行跡站點至少要有一個 [[ ]] 連結`);
      for (const [i, g] of (e.detail?.genealogy ?? []).entries()) if (linksOf(g?.note?.zh ?? '').length === 0) errors.push(`${rec.rel} detail.genealogy[${i}].note.zh: 每筆城市沿革至少要有一個 [[ ]] 連結`);
    }
    // 每段第一次提及才連結：同段重複連結同一 id 給警告
    for (const f of textFields(e)) {
      if (!f.prose) continue;
      for (const para of paragraphs(f.text)) {
        const ids = linksOf(para);
        const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
        if (dup.length) warnings.push(`${rec.rel} ${f.path}: 同一段落重複連結 ${[...new Set(dup)].join('、')}（只需連結第一次提及）`);
      }
    }
  }
  for (const rec of data.metas) for (const f of metaTextFields(rec.json)) checkProse(`${rec.rel} ${f.path}`, f.text, null);
  return { errors, warnings };
}
