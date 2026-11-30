// URL router：把網址與畫面狀態互相同步。規格見 docs/url-protocol.md。
//
// - 使用者第一次互動（pointerdown、keydown、wheel）之前不寫回網址（沿用江山時序的做法）。
// - 時間軸、鏡頭、圖層：replaceState，延遲 400 ms；播放或拖動時暫停寫入。
// - 開關面板、切換實體：pushState。
// - popstate：重新解析網址並還原，不再寫回。
// - 攔截頁內帶協議參數的 <a>；按著修飾鍵或中鍵時不攔截。
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

import { parseState, serializeState, canonicalize, hasProtocolParams } from '../core/url.js';

const DEBOUNCE_MS = 400;

/**
 * @param {{
 *   start:number, end:number,
 *   getState: () => object,                         // 目前畫面狀態（parseState 的形狀）
 *   applyState: (state:object, ctx:{source:'initial'|'pop'|'link'}) => void,
 *   isBusy?: () => boolean,                         // 播放、拖動、鏡頭移動中
 * }} opts
 */
export function createRouter({ start, end, getState, applyState, isBusy = () => false }) {
  let interacted = false;
  let timer = 0;
  const warn = (m) => console.warn(`[url] ${m}`);
  const parse = (search) => parseState(search, { start, end, warn });
  const here = () => location.pathname + location.search + location.hash;
  const urlFor = (state) => location.pathname + serializeState(state) + location.hash;

  const INTERACTIONS = ['pointerdown', 'keydown', 'wheel'];
  const markInteracted = () => {
    interacted = true;
    for (const type of INTERACTIONS) window.removeEventListener(type, markInteracted, true);
  };
  for (const type of INTERACTIONS) window.addEventListener(type, markInteracted, { capture: true, passive: true });

  function flushReplace() {
    timer = 0;
    if (!interacted) return;
    if (isBusy()) { timer = setTimeout(flushReplace, DEBOUNCE_MS); return; }
    const url = urlFor(getState());
    if (url !== here()) history.replaceState(history.state, '', url);
  }

  /** 時間軸、鏡頭、圖層變動後呼叫：400 ms 後 replaceState */
  function scheduleReplace() {
    if (!interacted) return;
    clearTimeout(timer);
    timer = setTimeout(flushReplace, DEBOUNCE_MS);
  }

  /** 開關面板、切換實體：pushState（使用者動作，不受「第一次互動」限制） */
  function push(state = getState()) {
    clearTimeout(timer);
    timer = 0;
    const url = urlFor(state);
    if (url !== here()) history.pushState({ europa: 1 }, '', url);
  }

  /** 以新的頁內網址導覽（攔截到的連結、程式呼叫） */
  function navigate(search) {
    const state = parse(search);
    push(state);
    applyState(state, { source: 'link' });
  }

  /**
   * ?entity= 的改寫：知道實體類型後呼叫，以 replaceState 改成標準參數。
   * @returns {object} 改寫後的 state（未改寫時為原 state）
   */
  function canonicalizeEntity(entityType, currentYear) {
    const s0 = parse(location.search);
    const s1 = canonicalize(s0, entityType, { currentYear });
    if (s1 !== s0) history.replaceState(history.state, '', urlFor(s1));
    return s1;
  }

  window.addEventListener('popstate', () => {
    clearTimeout(timer);
    timer = 0;
    applyState(parse(location.search), { source: 'pop' });
  });

  const samePage = (url) => {
    const strip = (p) => p.replace(/index\.html$/, '');
    return url.origin === location.origin && strip(url.pathname) === strip(location.pathname);
  };
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    let url;
    try { url = new URL(a.getAttribute('href'), location.href); } catch { return; }
    if (!samePage(url) || !hasProtocolParams(url.search)) return;
    e.preventDefault();
    navigate(url.search);
  });

  return {
    /** 解析目前網址（初次載入用） */
    initial: () => parse(location.search),
    parse,
    scheduleReplace,
    flush: () => { if (timer) { clearTimeout(timer); flushReplace(); } },
    push,
    navigate,
    canonicalizeEntity,
    hasInteracted: () => interacted,
  };
}
