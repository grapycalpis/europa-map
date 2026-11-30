// 時間軸刻度（不碰 DOM）
//
// 參考江山時序的做法：每個時代占一段，寬度依年數成比例，但每段有最小寬度；段內線性換算。
// 換算一律在天文紀年下進行，所以西元前 1 年與西元 1 年在刻度上相鄰，不會留出 0 年的空隙。

import { ERAS, toAstro, fromAstro, clampYear } from './years.js';

/** 依比例分配寬度，但每段至少 minFrac（水位填充法） */
export function allocate(spans, minFrac) {
  const n = spans.length;
  if (!n) return [];
  const mf = Math.min(minFrac, 1 / n);
  const fixed = new Array(n).fill(false);
  let fracs = new Array(n).fill(0);
  for (let guard = 0; guard <= n; guard++) {
    const free = spans.reduce((s, v, i) => (fixed[i] ? s : s + v), 0);
    const rest = 1 - mf * fixed.filter(Boolean).length;
    fracs = spans.map((v, i) => (fixed[i] ? mf : free > 0 ? (v / free) * rest : rest / n));
    let changed = false;
    fracs.forEach((f, i) => { if (!fixed[i] && f < mf) { fixed[i] = true; changed = true; } });
    if (!changed) break;
  }
  return fracs;
}

/**
 * 建立刻度。回傳 { start, end, segments:[{key,start,end,f0,f1}] }。
 * start/end 為歷史紀年；segments 依時代切分並裁切到 [start, end]。
 */
export function buildScale(start, end, eras = ERAS, minFrac = 0.14) {
  const segs = eras
    .map((e) => ({ key: e.key, start: Math.max(e.start, start), end: Math.min(e.end, end) }))
    .filter((s) => s.end > s.start);
  if (!segs.length) segs.push({ key: eras[0]?.key ?? 'all', start, end });
  segs[0].start = start;
  segs[segs.length - 1].end = end;
  const spans = segs.map((s) => toAstro(s.end) - toAstro(s.start));
  const fracs = allocate(spans, minFrac);
  let acc = 0;
  const segments = segs.map((s, i) => {
    const seg = { ...s, f0: acc, f1: acc + fracs[i] };
    acc += fracs[i];
    return seg;
  });
  segments[segments.length - 1].f1 = 1;
  return { start, end, segments };
}

/** 年份 → 0..1 位置 */
export function yearToFrac(scale, y) {
  const v = clampYear(y, scale.start, scale.end);
  const segs = scale.segments;
  let seg = segs[segs.length - 1];
  for (const s of segs) { if (v < s.end) { seg = s; break; } }
  const a0 = toAstro(seg.start), a1 = toAstro(seg.end);
  const t = a1 === a0 ? 0 : (toAstro(v) - a0) / (a1 - a0);
  return seg.f0 + t * (seg.f1 - seg.f0);
}

/** 0..1 位置 → 年份（整數、略過 0 年） */
export function fracToYear(scale, f) {
  const x = Math.min(1, Math.max(0, f));
  const segs = scale.segments;
  let seg = segs[segs.length - 1];
  for (const s of segs) { if (x < s.f1) { seg = s; break; } }
  const a0 = toAstro(seg.start), a1 = toAstro(seg.end);
  const t = seg.f1 === seg.f0 ? 0 : (x - seg.f0) / (seg.f1 - seg.f0);
  return clampYear(fromAstro(Math.round(a0 + t * (a1 - a0))), scale.start, scale.end);
}
