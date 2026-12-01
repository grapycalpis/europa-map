// 時間軸：div[role=slider]，四個時代分段（寬度依年數成比例、有最小寬度、段內線性）。
//
// 參考江山時序 #scrubber-track（自製 slider、依朝代分段、沒有 0 年）：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
//
// 事件：
//   input  { year, source }  年份每次改變（拖曳、鍵盤、播放、程式）
//   change { year }          一次操作結束（放開、按鍵、播放停止）
//   play   { playing }       播放狀態改變
// 快照提示：setSnapshotInfo(text, { nearest })，階段 2 由 main.js 依選到的快照呼叫。

import { ERAS, addYears, clampYear, formatYear, eraOf } from '../core/years.js';
import { buildScale, yearToFrac, fracToYear } from '../core/timescale.js';
import { createEmitter } from '../core/emitter.js';
import { t, getLang } from '../core/i18n.js';

const SPEEDS = [5, 10, 25, 50, 100];

function h(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.append(e);
  return e;
}

function icon(kind) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 20 20');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `icon icon-${kind}`);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', kind === 'play' ? 'M6 4l10 6-10 6z' : 'M5 4h3.5v12H5zM11.5 4H15v12h-3.5z');
  s.append(p);
  return s;
}

const shortYear = (y, en) => (y < 0 ? (en ? `${-y} BCE` : `前${-y}`) : String(y));

/**
 * @param {HTMLElement} root
 * @param {{start:number, end:number, year?:number, speed?:number}} opts
 */
export function createTimeline(root, { start, end, year = 1815, speed = 10 }) {
  const em = createEmitter();
  const scale = buildScale(start, end, ERAS, 0.14);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let cur = clampYear(year, start, end);
  let playing = false, dragging = false, rate = SPEEDS.includes(speed) ? speed : 10, raf = 0, lastT = 0, acc = 0;

  root.replaceChildren();
  root.classList.add('timeline');
  // ── 上排：播放、年份、時代、快照提示、速度 ──
  const head = h('div', 'tl-head', root);
  const playBtn = h('button', 'tl-play', head);
  playBtn.type = 'button';
  playBtn.setAttribute('aria-pressed', 'false');
  const yearEl = h('output', 'tl-year', head);
  yearEl.dataset.testid = 'timeline-year';
  yearEl.setAttribute('aria-hidden', 'true'); // 螢幕閱讀器從 slider 的 valuetext 取得年份
  const eraEl = h('span', 'tl-era', head);
  const snapEl = h('span', 'tl-snap', head);
  snapEl.hidden = true;
  snapEl.setAttribute('role', 'status');
  const speedWrap = h('label', 'tl-speed', head);
  const speedText = h('span', 'tl-speed-label', speedWrap);
  const speedSel = h('select', '', speedWrap);

  // ── 軌道 ──
  const track = h('div', 'tl-track', root);
  track.setAttribute('role', 'slider');
  track.tabIndex = 0;
  track.setAttribute('aria-valuemin', String(start));
  track.setAttribute('aria-valuemax', String(end));
  track.setAttribute('aria-orientation', 'horizontal');
  const rail = h('div', 'tl-rail', track);
  const segEls = scale.segments.map((s, i) => {
    const seg = h('div', `tl-seg seg-${s.key}${i % 2 ? ' odd' : ''}`, rail);
    seg.style.left = `${s.f0 * 100}%`;
    seg.style.width = `${(s.f1 - s.f0) * 100}%`;
    const lab = h('span', 'tl-seg-label', seg);
    return { s, lab };
  });
  for (let c = Math.ceil(start / 100) * 100; c <= end; c += 100) {
    const y = c === 0 ? 1 : c;
    if (y <= start || y >= end) continue;
    const tick = h('span', `tl-tick${c % 500 === 0 ? ' major' : ''}`, rail);
    tick.style.left = `${yearToFrac(scale, y) * 100}%`;
  }
  const bounds = [start, ...scale.segments.slice(1).map((s) => s.start), end];
  const boundEls = bounds.map((y, i) => {
    const b = h('span', `tl-bound${i === 0 ? ' first' : i === bounds.length - 1 ? ' last' : ''}`, track);
    b.style.left = `${yearToFrac(scale, y) * 100}%`;
    return { y, b };
  });
  const thumb = h('div', 'tl-thumb', track);
  thumb.setAttribute('aria-hidden', 'true');

  function eraName(y) { return t(`era.${eraOf(y)}`); }

  function refreshText() {
    const en = getLang() === 'en';
    playBtn.setAttribute('aria-label', playing ? t('timeline.pause') : t('timeline.play'));
    playBtn.title = `${playing ? t('timeline.pause') : t('timeline.play')}（Space）`;
    track.setAttribute('aria-label', t('timeline.aria'));
    track.title = t('timeline.hint');
    speedText.textContent = t('timeline.speed');
    const val = String(rate);
    speedSel.replaceChildren(...SPEEDS.map((n) => {
      const o = document.createElement('option');
      o.value = String(n);
      o.textContent = t('timeline.speedOption', { n });
      return o;
    }));
    speedSel.value = val;
    for (const { s, lab } of segEls) lab.textContent = t(`era.${s.key}`);
    for (const { y, b } of boundEls) b.textContent = shortYear(y, en);
    render();
  }

  function render() {
    const lang = getLang();
    const f = yearToFrac(scale, cur);
    thumb.style.left = `${f * 100}%`;
    root.style.setProperty('--tl-frac', String(f));
    yearEl.textContent = formatYear(cur, lang);
    eraEl.textContent = eraName(cur);
    track.setAttribute('aria-valuenow', String(cur));
    track.setAttribute('aria-valuetext', t('timeline.valuetext', { year: formatYear(cur, lang), era: eraName(cur) }));
    for (const { s, lab } of segEls) lab.parentElement.classList.toggle('is-current', cur >= s.start && (cur < s.end || s.end === end));
  }

  function setYear(y, { emit = true, dir = 0, source = 'api' } = {}) {
    const v = clampYear(y, start, end, dir);
    if (v === cur) return cur;
    cur = v;
    render();
    if (emit) em.emit('input', { year: cur, source });
    return cur;
  }

  // ── 播放 ──
  function tick(now) {
    if (!playing) return;
    const dt = Math.min(250, now - lastT);
    lastT = now;
    acc += (dt / 1000) * rate;
    const n = Math.floor(acc);
    if (n >= 1) {
      acc -= n;
      const next = addYears(cur, n);
      setYear(Math.min(end, next), { source: 'play', dir: 1 });
      if (cur >= end) { setPlaying(false); return; }
    }
    raf = requestAnimationFrame(tick);
  }
  function setPlaying(on) {
    if (on === playing) return;
    playing = on;
    playBtn.setAttribute('aria-pressed', String(on));
    playBtn.replaceChildren(icon(on ? 'pause' : 'play'));
    root.classList.toggle('is-playing', on);
    cancelAnimationFrame(raf);
    if (on) {
      if (cur >= end) setYear(start, { source: 'play' });
      acc = 0;
      lastT = performance.now();
      raf = requestAnimationFrame(tick);
    }
    refreshText();
    em.emit('play', { playing });
    if (!on) em.emit('change', { year: cur });
  }
  playBtn.addEventListener('click', () => setPlaying(!playing));
  speedSel.addEventListener('change', () => { rate = Number(speedSel.value) || 10; });

  // ── 拖曳 ──
  const fracAt = (e) => {
    const r = rail.getBoundingClientRect();
    return (e.clientX - r.left) / Math.max(1, r.width);
  };
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    track.focus({ preventScroll: true });
    setPlaying(false);
    dragging = true;
    root.classList.add('is-dragging');
    try { track.setPointerCapture(e.pointerId); } catch { /* 已放開 */ }
    setYear(fracToYear(scale, fracAt(e)), { source: 'drag' });
  });
  track.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    setYear(fracToYear(scale, fracAt(e)), { source: 'drag' });
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('is-dragging');
    em.emit('change', { year: cur });
  };
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);
  track.addEventListener('lostpointercapture', endDrag);

  // ── 鍵盤（年份一律跳過 0） ──
  track.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    let next = null, dir = 0;
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowDown': next = addYears(cur, e.shiftKey ? -10 : -1); dir = -1; break;
      case 'ArrowRight': case 'ArrowUp': next = addYears(cur, e.shiftKey ? 10 : 1); dir = 1; break;
      case 'PageDown': next = addYears(cur, -100); dir = -1; break;
      case 'PageUp': next = addYears(cur, 100); dir = 1; break;
      case 'Home': next = start; break;
      case 'End': next = end; break;
      case ' ': case 'Spacebar': e.preventDefault(); setPlaying(!playing); return;
      default: return;
    }
    e.preventDefault();
    setPlaying(false);
    setYear(next, { source: 'key', dir });
    em.emit('change', { year: cur });
  });

  playBtn.replaceChildren(icon('play'));
  refreshText();
  // reduced-motion 的使用者仍可手動播放（播放是使用者主動啟動的），只是不做額外動畫
  root.classList.toggle('reduce-motion', reduce.matches);

  return {
    on: em.on,
    setYear,
    getYear: () => cur,
    isPlaying: () => playing,
    isDragging: () => dragging,
    isBusy: () => playing || dragging,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    setSpeed(n) { if (SPEEDS.includes(n)) { rate = n; speedSel.value = String(n); } },
    /** 階段 2：顯示「目前顯示 1815 年疆域」；傳 null 隱藏 */
    setSnapshotInfo(text, { nearest = false } = {}) {
      snapEl.hidden = !text;
      snapEl.textContent = text || '';
      snapEl.classList.toggle('is-nearest', !!nearest);
    },
    refreshText,
    scale,
    element: root,
    track,
  };
}
