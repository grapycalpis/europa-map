// 介面字串（不碰 DOM）
//
// 字典由 ui 層載入（fetch ./i18n/<lang>.json）後以 setDictionary() 注入；key 與語言無關。
// t(key, vars) 以 {name} 代入變數；找不到 key 時依序退回備援字典、再退回 key 本身。

export const LANGS = Object.freeze(['zh-TW', 'en']);
export const DEFAULT_LANG = 'zh-TW';

const ALIASES = { 'zh-tw': 'zh-TW', 'zh-hant': 'zh-TW', tw: 'zh-TW', hant: 'zh-TW', zh: 'zh-TW', 'zh-hant-tw': 'zh-TW', en: 'en' };

/** 正規化語言代碼；不認得時回傳 null */
export function normalizeLang(s) {
  if (typeof s !== 'string') return null;
  return ALIASES[s.trim().toLowerCase()] ?? null;
}

/** BCP 47 標籤，給 <html lang> 用 */
export const htmlLang = (lang) => (lang === 'en' ? 'en' : 'zh-Hant-TW');

let current = DEFAULT_LANG;
let dict = {};
let fallback = {};

export function setDictionary(lang, d, fb = {}) {
  current = normalizeLang(lang) ?? DEFAULT_LANG;
  dict = d || {};
  fallback = fb || {};
}

export const getLang = () => current;

export function has(key) {
  return Object.hasOwn(dict, key) || Object.hasOwn(fallback, key);
}

export function t(key, vars) {
  let s = Object.hasOwn(dict, key) ? dict[key] : Object.hasOwn(fallback, key) ? fallback[key] : key;
  if (vars && typeof s === 'string') {
    s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
  }
  return s;
}
