// 歷史紀年工具（不碰 DOM）
//
// 歷史紀年：負數為西元前，沒有 0 年（西元前 1 年的下一年是西元 1 年）。
// 內部換算用「天文紀年」：西元前 1 年 = 0、西元前 2 年 = -1……，這樣加減才是線性的。

/** 時代分段（年份為歷史紀年；start 含、end 不含，最後一段的 end 含） */
export const ERAS = Object.freeze([
  Object.freeze({ key: 'classical', start: -509, end: 476 }),
  Object.freeze({ key: 'medieval', start: 476, end: 1492 }),
  Object.freeze({ key: 'early-modern', start: 1492, end: 1789 }),
  Object.freeze({ key: 'modern', start: 1789, end: 2026 }),
]);

/** 歷史紀年 → 天文紀年（-1 → 0） */
export const toAstro = (y) => (y < 0 ? y + 1 : y);
/** 天文紀年 → 歷史紀年（0 → -1） */
export const fromAstro = (a) => (a <= 0 ? a - 1 : a);

/** 年份加減，跨過 0 年時自動略過：addYears(-1, 1) === 1 */
export function addYears(y, n) {
  return fromAstro(toAstro(fixZero(y)) + n);
}

/** 兩個年份之間相差幾年（b - a），已扣除不存在的 0 年 */
export function yearsBetween(a, b) {
  return toAstro(b) - toAstro(a);
}

/** 0 年修正：往移動方向改成 -1 或 1；沒有方向（dir = 0）時一律改成 1 */
export function fixZero(y, dir = 0) {
  if (y !== 0) return y;
  return dir < 0 ? -1 : 1;
}

/** 夾到 [start, end]，並修正 0 年 */
export function clampYear(y, start = ERAS[0].start, end = ERAS[ERAS.length - 1].end, dir = 0) {
  if (!Number.isFinite(y)) return start;
  const v = Math.round(Math.min(end, Math.max(start, y)));
  return fixZero(v, dir);
}

/**
 * 解析年份字串。支援：-509、509bc、509bce、509 BC、前509、西元前509、公元前509、509年、西元1815年、+1815。
 * 回傳整數（可能是 0，由呼叫端依方向修正），無法解析時回傳 null。
 */
export function parseYear(input) {
  if (typeof input === 'number') return Number.isInteger(input) ? input : null;
  if (typeof input !== 'string') return null;
  let s = input.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  let neg = false;
  const pre = /^(?:西元|公元)?前/;
  if (pre.test(s)) { neg = true; s = s.replace(pre, ''); }
  else s = s.replace(/^(?:西元|公元)/, '');
  s = s.replace(/年$/, '');
  const suf = /(?:bce|bc|b\.c\.e\.|b\.c\.)$/;
  if (suf.test(s)) { neg = true; s = s.replace(suf, ''); }
  else s = s.replace(/(?:ce|ad|c\.e\.|a\.d\.)$/, '');
  const m = /^([+-]?)(\d{1,5})$/.exec(s);
  if (!m) return null;
  let v = Number(m[2]);
  if (m[1] === '-') { if (neg) return null; neg = true; }
  return neg ? -v : v;
}

/** 顯示年份：中文「西元前509年」「1815年」；英文「509 BCE」「1815」 */
export function formatYear(y, lang = 'zh-TW') {
  if (!Number.isFinite(y)) return '';
  const en = typeof lang === 'string' && lang.toLowerCase().startsWith('en');
  if (en) return y < 0 ? `${-y} BCE` : `${y}`;
  return y < 0 ? `西元前${-y}年` : `${y}年`;
}

/** 年份所屬的時代 key */
export function eraOf(y, eras = ERAS) {
  for (let i = 0; i < eras.length; i++) {
    if (y < eras[i].end) return eras[i].key;
  }
  return eras[eras.length - 1].key;
}
