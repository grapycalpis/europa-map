// 疆域快照的純函式（不碰 DOM）。格式見 docs/snapshot-format.md。
//
// 選快照：年份落在 [from, to) 內就用該快照；落在空檔就用「區間最接近」的那張（同距離取較早的），
// 並回報 exact = false 讓時間軸提示「本期無快照，顯示最近的○○年」。
// 年份一律是歷史紀年（沒有 0 年），距離在天文紀年下計算。

import { toAstro } from './years.js';

/** 依 from 排序（不改動原陣列） */
export function sortSnapshots(list) {
  return (list || []).filter((s) => s && Number.isFinite(s.from)).slice().sort((a, b) => a.from - b.from);
}

/** 年份到快照區間 [from, to) 的距離（年）；在區間內為 0 */
export function distanceToSnapshot(s, year) {
  const y = toAstro(year);
  const a = toAstro(s.from);
  const b = toAstro(Number.isFinite(s.to) && s.to > s.from ? s.to : s.from + 1); // 不含
  if (y < a) return a - y;
  if (y >= b) return y - (b - 1);
  return 0;
}

/**
 * 依年份選快照。
 * @param {object[]} list index.json 的 snapshots（需已依 from 排序；未排序也能用，只是較慢）
 * @param {number} year
 * @returns {{snapshot:object, index:number, exact:boolean, distance:number} | null}
 */
export function selectSnapshot(list, year) {
  if (!list?.length || !Number.isFinite(year)) return null;
  let best = null;
  for (let i = 0; i < list.length; i++) {
    const d = distanceToSnapshot(list[i], year);
    if (d === 0) return { snapshot: list[i], index: i, exact: true, distance: 0 };
    // 同距離時取較早的（較早的疆域在空檔期間仍延續），所以只在嚴格更近時取代
    if (!best || d < best.distance || (d === best.distance && list[i].from < best.snapshot.from)) {
      best = { snapshot: list[i], index: i, exact: false, distance: d };
    }
  }
  return best;
}

/** 相鄰快照（預取用）：前一張與後一張 */
export function neighborSnapshots(list, index) {
  return [list?.[index - 1], list?.[index + 1]].filter(Boolean);
}

/**
 * 政權生命週期：目前年份晚於 polity.end（滅亡）時畫暗。
 * @returns {{ended:boolean, endYear:number|null}}
 */
export function lifecycle(p, year) {
  const end = Number.isFinite(p?.end) ? p.end : null;
  return { ended: end !== null && Number.isFinite(year) && year > end, endYear: end };
}

/** 填色：附庸、朝貢用宗主的色相；沒有顏色時依 id 雜湊挑色 */
export const PALETTE = Object.freeze([
  '#b97a57', '#7f9a62', '#b39b4f', '#8a7aa6', '#5f8ea3', '#b86f6f', '#9c7d52', '#6e9c8a', '#a8789f', '#8f9a4e', '#c08a4a', '#6f7fa8',
]);

export function hashColor(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return PALETTE[h % PALETTE.length];
}

const DEPENDENT = new Set(['vassal', 'tributary']);
export const isDependent = (p) => DEPENDENT.has(p?.rel) && !!p?.suz;

export function resolveFill(p, byId) {
  if (isDependent(p)) {
    const suz = byId?.get(p.suz);
    if (suz) return suz.color || hashColor(suz.id);
  }
  return p?.color || hashColor(p?.id ?? '');
}

/** 繪製順序：先 culture、unclaimed，再 state；state 依面積由大到小（小政權疊在上層、點得到） */
export function drawOrder(polities) {
  const w = (p) => (p.kind === 'culture' ? 0 : p.kind === 'unclaimed' ? 1 : 2);
  return (polities || []).slice().sort((a, b) => w(a) - w(b) || (b.area || 0) - (a.area || 0));
}

/**
 * 某個 rank 的標籤在這個縮放層級（zoomLevel 1–4）是否顯示。
 * 層級 1 顯示 rank ≤ 2；層級 2 顯示 ≤ 3；層級 3 以上全部顯示。
 */
export function rankVisible(rank, zl) {
  return (rank || 4) <= Math.min(4, zl + 1);
}

/** 成員標籤：rank ≤ 2 一律顯示；其餘放大到層級 3 才顯示 */
export function memberRankVisible(rank, zl) {
  return (rank || 4) <= 2 || zl >= 3;
}

/** 標籤優先序（越小越優先）：rank 為主、面積為輔 */
export function labelPriority(p) {
  const area = Math.max(1, p?.area || 1);
  return (p?.rank || 4) * 100 - Math.log10(area) * 10;
}

/**
 * 標籤字級（px）：隨面積在螢幕上的線性尺寸變大，介於 min 與 max 之間。
 * @param {number} area km²
 * @param {number} k 每 px 幾 km
 */
export function labelSize(area, k, min = 10.5, max = 22) {
  const linearPx = Math.sqrt(Math.max(0, area || 0)) / Math.max(1e-6, k);
  return Math.min(max, Math.max(min, 9 + linearPx * 0.045));
}

/** 政權在螢幕上的線性尺寸（px），太小時不標名 */
export function screenSpan(area, k) {
  return Math.sqrt(Math.max(0, area || 0)) / Math.max(1e-6, k);
}
