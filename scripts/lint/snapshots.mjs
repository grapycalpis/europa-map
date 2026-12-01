// 疆域快照 lint：meta（適用年份與說明）、maps（上游 NAME → 政權）、與 names 清單的涵蓋、生命週期
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ID_RE } from '../../site/js/core/markup.js';

export const name = 'snapshots';
const RELATION = new Set(['sovereign', 'member', 'vassal', 'tributary', 'personal-union', 'colony', 'occupied', 'contested']);
const KIND = new Set(['state', 'culture', 'unclaimed']);
const SNAP_RE = /^s(-?\d+)$/;

export async function lint({ root, data, strict }) {
  const errors = [], warnings = [];
  const metaById = new Map();
  for (const rec of data.metas) {
    const m = rec.json, id = rec.file.replace(/\.json$/, '');
    const E = (s) => errors.push(`${rec.rel}: ${s}`);
    const yr = SNAP_RE.exec(id);
    if (!yr) { E('檔名必須是 s<year>.json'); continue; }
    if (m.id !== id) E(`id 必須等於檔名「${id}」`);
    if (m.year !== Number(yr[1])) E('year 必須與檔名一致');
    for (const k of ['from', 'to']) if (!Number.isInteger(m[k]) || m[k] === 0) E(`${k} 必須是非 0 整數年份`);
    if (m.from >= m.to) E('from 必須早於 to（半開區間 [from, to)）');
    if (!(m.from <= m.year && m.year < m.to)) warnings.push(`${rec.rel}: 快照年份 ${m.year} 不在適用區間 [${m.from}, ${m.to}) 內`);
    if (typeof m.source !== 'string' || !m.source) E('source 必填');
    if (typeof m.caption?.zh !== 'string') E('caption.zh 必填');
    metaById.set(id, m);
  }
  const sorted = [...metaById.values()].filter((m) => Number.isInteger(m.from)).sort((a, b) => a.from - b.from);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].from < sorted[i - 1].to) errors.push(`快照適用區間重疊：${sorted[i - 1].id} [${sorted[i - 1].from}, ${sorted[i - 1].to}) 與 ${sorted[i].id} [${sorted[i].from}, ${sorted[i].to})`);
  }

  const exists = (id) => {
    const r = data.entities.get(id);
    if (r) return strict && r.json?.status === 'stub' ? 'stub' : 'ok';
    return !strict && data.inbox.has(id) ? 'ok' : 'missing';
  };

  for (const rec of data.maps) {
    const mp = rec.json, id = rec.file.replace(/\.json$/, '');
    const E = (s) => errors.push(`${rec.rel}: ${s}`);
    if (mp.snapshot !== id) E(`snapshot 必須等於檔名「${id}」`);
    if (!metaById.has(id)) (strict ? errors : warnings).push(`${rec.rel}: 缺少對應的 meta/${id}.json`);
    const meta = metaById.get(id);
    const entries = mp.map ?? {};
    for (const [nm, v] of Object.entries(entries)) {
      const P = `「${nm}」`;
      if (v?.drop === true) continue;
      if (nm.startsWith('#') && !/^#\d+$/.test(nm)) { E(`${P} 索引鍵必須是 #<數字>`); continue; }
      if (v?.merge_into !== undefined) { if (!entries[v.merge_into]) E(`${P} merge_into「${v.merge_into}」不存在`); continue; }
      if (!KIND.has(v?.kind)) { E(`${P} kind 必須是 state|culture|unclaimed`); continue; }
      if (v.kind === 'state') {
        if (!ID_RE.test(v.polity ?? '')) { E(`${P} 必須指定 polity（實體 id）`); continue; }
        const st = exists(v.polity);
        if (st === 'missing') E(`${P} polity「${v.polity}」不存在`);
        if (st === 'stub') E(`${P} polity「${v.polity}」仍是 stub（嚴格模式）`);
        if (![0, 1].includes(v.level)) E(`${P} level 必須是 0 或 1`);
        if (v.level === 1 && !ID_RE.test(v.parent ?? '')) E(`${P} level 1 必須指定 parent`);
        if (!RELATION.has(v.relation)) E(`${P} relation 不合法`);
        const suz = v.suzerain ?? v.suz;
        if (['vassal', 'tributary', 'personal-union'].includes(v.relation) && !suz) warnings.push(`${rec.rel}: ${P} 是 ${v.relation}，建議填 suzerain`);
        if (suz) { const s2 = exists(suz); if (s2 === 'missing') E(`${P} suzerain「${suz}」不存在`); if (s2 === 'stub') E(`${P} suzerain「${suz}」仍是 stub（嚴格模式）`); }
        if (v.level === 1 && v.parent) { const s3 = exists(v.parent); if (s3 === 'missing') E(`${P} parent「${v.parent}」不存在`); }
        if (!(Number.isInteger(v.label_rank) && v.label_rank >= 1 && v.label_rank <= 4)) E(`${P} label_rank 必須是 1–4`);
        // 生命週期：政權在快照適用期間內已滅亡或尚未成立
        const ent = data.entities.get(v.polity)?.json;
        if (meta && ent?.time) {
          if (Number.isInteger(ent.time.end) && ent.time.end < meta.to) warnings.push(`${rec.rel}: ${P}→${v.polity} 於 ${ent.time.end} 年滅亡，但快照適用到 ${meta.to} 年（執行期會畫暗並註明）`);
          if (Number.isInteger(ent.time.start) && ent.time.start > meta.year) warnings.push(`${rec.rel}: ${P}→${v.polity} 成立於 ${ent.time.start} 年，晚於快照年份 ${meta.year}`);
        }
      } else if (v.kind === 'culture' && typeof v.label?.zh !== 'string') E(`${P} culture 必須有 label.zh`);
    }
    // 涵蓋：names 清單中的每個 NAME 都要有對應
    try {
      const names = JSON.parse(await readFile(join(root, 'data/snapshots/names', `${id}.json`), 'utf8'));
      const missing = [...new Set((names.features ?? []).map((f, i) => (`#${i}` in entries || (f.name ?? '') in entries ? null : (f.name ?? '（無名）'))).filter((n) => n !== null))];
      if (missing.length) (strict ? errors : warnings).push(`${rec.rel}: 有 ${missing.length} 個上游名稱沒有對應：${missing.slice(0, 8).join('、')}${missing.length > 8 ? '…' : ''}`);
    } catch { /* 尚無 names 清單 */ }
  }
  return { errors, warnings };
}
