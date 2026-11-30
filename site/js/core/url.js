// 深連結 URL 協議（純函式，不碰 DOM）。規格見 docs/url-protocol.md。
//
// 參數文法沿用江山時序（_restoreFromQuery / _urlStateParams），補上 entity、優先順序與 BASE 規則：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

import { parseYear, clampYear } from './years.js';
import { normalizeLang, DEFAULT_LANG } from './i18n.js';

/** 面板參數，依優先順序排列：event > person > place > entity */
export const PANEL_PARAMS = Object.freeze(['event', 'person', 'place', 'entity']);
/** 本協議認得的全部參數；router 用它判斷連結是否該在頁內攔截 */
export const PROTOCOL_PARAMS = Object.freeze(['year', 'place', 'person', 'event', 'entity', 'stop', 'lang', 'layers', 'center', 'zoom', 'quiz', 'q']);
/** 認得的圖層開關，序列化時依此順序輸出 */
export const KNOWN_LAYERS = Object.freeze(['members', 'terrain-off', 'rivers-off', 'labels-off']);
/** 實體類型 → 標準參數 */
export const CANONICAL_PARAM = Object.freeze({
  battle: 'event', event: 'event', treaty: 'event', person: 'person', place: 'place', polity: 'entity', concept: 'entity',
});
export const ZOOM_RANGE = Object.freeze([1, 8]);
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/;

export function emptyState() {
  return { year: null, place: null, person: null, event: null, entity: null, stop: null, lang: null, layers: null, center: null, zoom: null, quiz: null, q: null };
}

const toParams = (search) =>
  search instanceof URLSearchParams ? search : new URLSearchParams(typeof search === 'string' ? search : '');

/**
 * 解析網址查詢字串。
 * @param {string|URLSearchParams} search 例如 location.search
 * @param {{start?:number, end?:number, warn?:(msg:string)=>void}} [opts] 年份範圍；非法值以 warn 回報
 * @returns {{year,place,person,event,entity,stop,lang,layers,center,zoom,quiz,q}}
 *   已套用優先順序：只會留下一個面板參數；stop 只在 person 生效時保留。
 */
export function parseState(search, opts = {}) {
  const { start = -509, end = 2026, warn = () => {} } = opts;
  const p = toParams(search);
  const s = emptyState();
  const get = (k) => { const v = p.get(k); return v === null ? null : v.trim(); };

  const rawYear = get('year');
  if (rawYear !== null) {
    const y = parseYear(rawYear);
    if (y === null) warn(`year=${rawYear} 無法解析，已忽略`);
    else s.year = clampYear(y, start, end, 0); // 0 年在沒有移動方向時一律改成 1
  }

  for (const k of PANEL_PARAMS) {
    const v = get(k);
    if (v === null) continue;
    if (!ID_RE.test(v)) { warn(`${k}=${v} 不是合法的實體 id，已忽略`); continue; }
    s[k] = v;
    break; // 只採用最優先的一個
  }

  const rawStop = get('stop');
  if (rawStop !== null) {
    if (!s.person) warn('stop 只能搭配 person 使用，已忽略');
    else if (/^\d{1,4}$/.test(rawStop)) s.stop = Number(rawStop);
    else warn(`stop=${rawStop} 不是從 0 起算的整數，已忽略`);
  }

  const rawLang = get('lang');
  if (rawLang !== null) {
    s.lang = normalizeLang(rawLang);
    if (!s.lang) warn(`lang=${rawLang} 不支援，已忽略`);
  }

  const rawLayers = get('layers');
  if (rawLayers !== null) {
    const set = new Set();
    for (const tok of rawLayers.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean)) {
      if (KNOWN_LAYERS.includes(tok)) set.add(tok);
      else warn(`layers 中的 ${tok} 不認得，已忽略`);
    }
    if (set.size) s.layers = KNOWN_LAYERS.filter((l) => set.has(l));
  }

  const rawCenter = get('center');
  if (rawCenter !== null) {
    const parts = rawCenter.split(',');
    const [lon, lat] = parts.map((x) => (x.trim() === '' ? NaN : Number(x)));
    if (parts.length === 2 && Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90) s.center = [lon, lat];
    else warn(`center=${rawCenter} 不是合法的「經度,緯度」，已忽略`);
  }

  const rawZoom = get('zoom');
  if (rawZoom !== null) {
    const z = rawZoom === '' ? NaN : Number(rawZoom);
    if (Number.isFinite(z)) s.zoom = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], z));
    else warn(`zoom=${rawZoom} 不是數字，已忽略`);
  }

  const rawQuiz = get('quiz');
  if (rawQuiz !== null) {
    if (rawQuiz.toLowerCase() === 'locate') s.quiz = 'locate';
    else warn(`quiz=${rawQuiz} 不支援，已忽略`);
  }

  const rawQ = get('q');
  if (rawQ) s.q = rawQ.slice(0, 200);

  return s;
}

/** 目前生效的面板：{ kind:'event'|'person'|'place'|'entity', id } 或 null */
export function panelOf(state) {
  for (const k of PANEL_PARAMS) if (state?.[k]) return { kind: k, id: state[k] };
  return null;
}

/** 換上另一個面板（或 null 關閉），清掉其他面板參數與 stop */
export function withPanel(state, panel, stop = null) {
  const s = { ...state };
  for (const k of PANEL_PARAMS) s[k] = null;
  s.stop = null;
  if (panel && PANEL_PARAMS.includes(panel.kind)) {
    s[panel.kind] = panel.id;
    if (panel.kind === 'person' && Number.isInteger(stop)) s.stop = stop;
  }
  return s;
}

const num = (v, d) => String(Number(v.toFixed(d)));
const enc = (v) => encodeURIComponent(v).replace(/%2C/gi, ',');

/**
 * 序列化成標準查詢字串（含開頭的 ?；沒有參數時回傳空字串）。
 * 順序：year, event, person, stop, place, entity, layers, center, zoom, lang, quiz, q。
 * lang 為預設語言時省略。
 */
export function serializeState(state, opts = {}) {
  const { defaultLang = DEFAULT_LANG } = opts;
  const out = [];
  const push = (k, v) => out.push(`${k}=${enc(v)}`);
  if (Number.isInteger(state.year) && state.year !== 0) push('year', String(state.year));
  const panel = panelOf(state);
  if (panel) {
    push(panel.kind, panel.id);
    if (panel.kind === 'person' && Number.isInteger(state.stop) && state.stop >= 0) push('stop', String(state.stop));
  }
  if (Array.isArray(state.layers) && state.layers.length) {
    const ls = KNOWN_LAYERS.filter((l) => state.layers.includes(l));
    if (ls.length) push('layers', ls.join(','));
  }
  if (Array.isArray(state.center) && state.center.every(Number.isFinite)) push('center', `${num(state.center[0], 2)},${num(state.center[1], 2)}`);
  if (Number.isFinite(state.zoom)) push('zoom', num(state.zoom, 2));
  if (state.lang && state.lang !== defaultLang) push('lang', state.lang);
  if (state.quiz) push('quiz', state.quiz);
  if (state.q) push('q', state.q);
  return out.length ? `?${out.join('&')}` : '';
}

/**
 * ?entity= 改寫成該實體類型的標準參數。
 * @param {object} state parseState 的結果
 * @param {string|null} entityType person、battle、event、treaty、polity、place、concept；未知時原樣回傳
 * @param {{currentYear?:number}} [opts] 地點需要「保留或補上 year」，沒給 year 時用目前年份
 * @returns 新的 state；不需要改寫時回傳原物件（可用 === 判斷是否改變）
 */
export function canonicalize(state, entityType, opts = {}) {
  if (!state?.entity || !entityType) return state;
  const param = CANONICAL_PARAM[entityType];
  if (!param || param === 'entity') return state;
  const s = withPanel(state, { kind: param, id: state.entity });
  if (param === 'place' && !Number.isInteger(s.year) && Number.isInteger(opts.currentYear)) s.year = opts.currentYear;
  return s;
}

/** 是否含有本協議的任何參數（決定站內連結是否攔截） */
export function hasProtocolParams(search) {
  const p = toParams(search);
  return PROTOCOL_PARAMS.some((k) => p.has(k));
}
