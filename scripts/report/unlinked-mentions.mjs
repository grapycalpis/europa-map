#!/usr/bin/env node
// 未加連結提及報告：掃描所有富文本，找出「提到已知實體名稱或別名、但沒有加 [[ ]] 連結」的地方。
// 規則：
//   - 名稱來源：name.zh 與 aliases.zh（長度 ≥ 2）；以最長比對避免「羅馬」吃掉「羅馬共和」。
//   - 已連結的片段、連結到自己的實體名稱不算。
//   - 同一段落中已經連結過該實體，後面的提及不報（只需連結第一次提及）。
//   - 被多個實體共用的名稱、單字名稱列入「歧義」清單，不建議自動連結。
// 輸出：reports/unlinked-mentions.md 與 reports/unlinked-mentions.json；不擋建置。
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadAll, textFields, metaTextFields, ROOT } from '../lib/data.mjs';
import { parseRich, paragraphs } from '../../site/js/core/markup.js';

const data = await loadAll(ROOT);
const nameMap = new Map(); // 名稱 → Set<id>
const add = (n, id) => { if (typeof n !== 'string' || Array.from(n).length < 1) return; if (!nameMap.has(n)) nameMap.set(n, new Set()); nameMap.get(n).add(id); };
for (const [id, rec] of data.entities) {
  if (rec.json?.redirect) continue;
  add(rec.json?.name?.zh, id);
  for (const a of rec.json?.aliases?.zh ?? []) add(a, id);
}
const ambiguous = [...nameMap].filter(([n, ids]) => ids.size > 1 || Array.from(n).length < 2);
const names = [...nameMap].filter(([n, ids]) => ids.size === 1 && Array.from(n).length >= 2).map(([n, ids]) => [n, [...ids][0]]).sort((a, b) => b[0].length - a[0].length);

const findings = [];
function scan(file, field, text, selfId) {
  for (const [pi, para] of paragraphs(text).entries()) {
    const { nodes } = parseRich(para);
    const linked = new Set(nodes.filter((n) => n.t === 'link').map((n) => n.id));
    const reported = new Set();
    for (const n of nodes) {
      if (n.t !== 'text') continue;
      let s = n.v;
      for (const [name, id] of names) {
        if (id === selfId || linked.has(id) || reported.has(id)) continue;
        const idx = s.indexOf(name);
        if (idx < 0) continue;
        findings.push({ file, field, paragraph: pi, name, id, context: s.slice(Math.max(0, idx - 12), idx + name.length + 12) });
        reported.add(id);
        s = s.slice(0, idx) + '□'.repeat(name.length) + s.slice(idx + name.length); // 遮掉已比對的片段，避免短名稱重複命中
      }
    }
  }
}
for (const [id, rec] of data.entities) for (const f of textFields(rec.json)) if (f.prose && f.lang === 'zh') scan(rec.rel, f.path, f.text, id);
for (const rec of data.metas) for (const f of metaTextFields(rec.json)) if (f.lang === 'zh') scan(rec.rel, f.path, f.text, null);

await mkdir(join(ROOT, 'reports'), { recursive: true });
await writeFile(join(ROOT, 'reports/unlinked-mentions.json'), JSON.stringify({ findings, ambiguous: ambiguous.map(([n, ids]) => ({ name: n, ids: [...ids] })) }, null, 2) + '\n');
const md = [
  '# 未加連結提及報告', '',
  `產生時間：${new Date().toISOString()}｜實體 ${data.entities.size}｜可比對名稱 ${names.length}｜發現 ${findings.length} 處｜歧義名稱 ${ambiguous.length} 個`, '',
  '## 建議補上連結（每段第一次提及）', '',
  '| 檔案 | 欄位 | 名稱 | 建議連結 | 上下文 |', '|---|---|---|---|---|',
  ...findings.map((f) => `| ${f.file} | ${f.field} ¶${f.paragraph + 1} | ${f.name} | \`[[${f.id}|${f.name}]]\` | …${f.context.replace(/\|/g, '\\|')}… |`),
  '', '## 歧義名稱（不自動建議）', '',
  ...ambiguous.map(([n, ids]) => `- 「${n}」→ ${[...ids].join('、')}`), '',
].join('\n');
await writeFile(join(ROOT, 'reports/unlinked-mentions.md'), md);
console.log(`[unlinked] 發現 ${findings.length} 處未加連結的提及、${ambiguous.length} 個歧義名稱 → reports/unlinked-mentions.md`);
