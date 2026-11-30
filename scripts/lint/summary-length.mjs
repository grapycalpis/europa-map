// 摘要長度：把 [[id]] 展開成對方名稱後計算，上限 120 字；概念說明上限 600 字；事件補課字數下限
import { expandText, charLength } from '../../site/js/core/markup.js';
import { EVENTLIKE } from '../lib/data.mjs';

export const name = 'summary-length';
export const SUMMARY_MAX = 120;
export const CONCEPT_BODY_MAX = 600;
export const LESSON_MIN = { major: 150, minor: 60 };

export async function lint({ data, strict }) {
  const errors = [], warnings = [];
  const nameOf = (id) => data.entities.get(id)?.json?.name?.zh ?? id;
  const report = strict ? errors : warnings;
  for (const rec of data.entities.values()) {
    const e = rec.json;
    if (!e || e.status === 'stub') continue;
    const s = e.summary?.zh;
    if (typeof s === 'string') {
      const n = charLength(expandText(s, nameOf));
      if (n > SUMMARY_MAX) report.push(`${rec.rel} summary.zh: 展開後 ${n} 字，超過 ${SUMMARY_MAX} 字上限`);
      if (n < 20 && e.status === 'ready') warnings.push(`${rec.rel} summary.zh: 只有 ${n} 字，可能太短`);
    }
    const body = e.detail?.body?.zh;
    if (typeof body === 'string') {
      const n = charLength(expandText(body, nameOf));
      if (n > CONCEPT_BODY_MAX) report.push(`${rec.rel} detail.body.zh: 展開後 ${n} 字，超過 ${CONCEPT_BODY_MAX} 字上限`);
    }
    if (EVENTLIKE.has(e.type) && e.status === 'ready' && e.detail?.lesson) {
      const L = e.detail.lesson;
      const n = charLength(expandText(L.background?.zh ?? '', nameOf)) + charLength(expandText(L.consequences?.zh ?? '', nameOf));
      const min = LESSON_MIN[e.detail.level] ?? LESSON_MIN.minor;
      if (n < min) report.push(`${rec.rel} detail.lesson: 前因加後果共 ${n} 字，${e.detail.level ?? 'minor'} 事件至少要 ${min} 字`);
    }
  }
  return { errors, warnings };
}
