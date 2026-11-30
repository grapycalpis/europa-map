// 台灣繁中檢查：簡體字、中國大陸用語、半形標點、彎引號
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { textFields, metaTextFields } from '../lib/data.mjs';
import { simplifiedOnlySet } from '../lib/zhchars.mjs';

export const name = 'zh-tw';

const readJson = async (p, fallback) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; } };

export async function lint({ root, data }) {
  const errors = [], warnings = [];
  const simp = await simplifiedOnlySet();
  const terms = (await readJson(join(root, 'data/glossary/mainland-terms.json'), { terms: [] })).terms ?? [];
  const allow = (await readJson(join(root, 'data/glossary/lint-allowlist.json'), { allow: [] })).allow ?? [];
  const glossary = (await readJson(join(root, 'data/glossary/zh-tw.json'), { entries: [] })).entries ?? [];
  const compiled = terms.map((t) => ({ ...t, re: new RegExp(escape(t.term), 'g') }));
  const allowed = (file, field, term) => allow.some((a) => a.file === file && (a.field === field || a.field === '*') && a.term === term);

  const checkText = (file, field, text, display) => {
    const bad = [...new Set(Array.from(text).filter((c) => simp.has(c)))];
    if (bad.length) errors.push(`${file} ${field}: 含簡體字「${bad.join('')}」`);
    for (const t of compiled) {
      if (!display && t.fields !== 'all') continue;
      t.re.lastIndex = 0;
      if (t.except_regex) {
        // except_regex 是完整的「例外」樣式：先把例外遮掉再比對
        const masked = text.replace(new RegExp(t.except_regex, 'g'), (s) => '□'.repeat(s.length));
        if (!masked.includes(t.term)) continue;
      } else if (!t.re.test(text)) continue;
      if (allowed(file, field, t.term)) continue;
      const msg = `${file} ${field}: 中國大陸用語「${t.term}」→ 請用「${t.prefer}」`;
      (t.severity === 'error' ? errors : warnings).push(msg);
    }
    if (display) {
      if (/[“”]/.test(text)) warnings.push(`${file} ${field}: 請用「」取代彎引號 “ ”`);
      const half = text.match(/[㐀-鿿][,;:?!](?=[㐀-鿿\s]|$)|[㐀-鿿]\((?=[㐀-鿿])/u);
      if (half) warnings.push(`${file} ${field}: 中文之間請用全形標點（「${half[0]}」）`);
    }
  };

  for (const rec of data.entities.values()) {
    for (const f of textFields(rec.json)) if (f.lang === 'zh') checkText(rec.rel, f.path, f.text, f.display);
    // 譯名一致：name.zh 應等於 glossary 中對應 entity 的 zh_tw
    const g = glossary.find((x) => x.entity === rec.json?.id);
    if (g && rec.json?.name?.zh !== g.zh_tw) errors.push(`${rec.rel} name.zh「${rec.json?.name?.zh}」與譯名表標準寫法「${g.zh_tw}」不一致`);
  }
  for (const rec of data.metas) for (const f of metaTextFields(rec.json)) if (f.lang === 'zh') checkText(rec.rel, f.path, f.text, true);
  for (const [i, g] of glossary.entries()) {
    if (!g.zh_tw || !g.en) errors.push(`data/glossary/zh-tw.json entries[${i}]: en 與 zh_tw 必填`);
    if (!['naer', 'textbook', 'common'].includes(g.basis)) errors.push(`data/glossary/zh-tw.json entries[${i}]（${g.zh_tw}）: basis 必須是 naer|textbook|common`);
    if (g.zh_tw) checkText('data/glossary/zh-tw.json', `entries[${i}].zh_tw`, g.zh_tw, true);
  }
  // 介面字串
  const ui = await readJson(join(root, 'site/i18n/zh-TW.json'), null);
  if (ui) for (const [k, v] of flatten(ui)) if (typeof v === 'string') checkText('site/i18n/zh-TW.json', k, v, true);
  return { errors, warnings };
}

function escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function* flatten(o, p = '') { for (const [k, v] of Object.entries(o)) { const q = p ? `${p}.${k}` : k; if (v && typeof v === 'object') yield* flatten(v, q); else yield [q, v]; } }
