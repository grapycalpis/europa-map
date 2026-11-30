// viewBox 相機：把拖曳、滾輪、觸控 pinch、鍵盤輸入轉成 SVG viewBox。
//
// 做法參考江山時序 _commitStageTransform / _applyCamera / _animateCameraTo 與 docs/camera-performance.md：
// 每個輸入事件只更新相機數值（很便宜），真正寫入 DOM 的 viewBox 合併到同一個 requestAnimationFrame；
// 移動停止 120 ms 後發出 settle，標籤排版與圖磚載入都等 settle 才做；鏡頭飛行 650 ms ease-out。
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

import * as CM from '../core/camera-math.js';
import { createEmitter } from '../core/emitter.js';

const SETTLE_MS = 120;
const DRAG_THRESHOLD = 4;

const isTyping = (t) => t instanceof Element && (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') !== null);

/**
 * @param {SVGSVGElement} svg
 * @param {{frame:{x,y,width,height}, home?:{cx:number,cy:number}, pad?:number}} opts
 */
export function createCamera(svg, { frame, home, pad = 60 }) {
  const em = createEmitter();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let vp = { w: 1, h: 1 };
  let rect = { left: 0, top: 0 };
  let cam = { cx: frame.x + frame.width / 2, cy: frame.y + frame.height / 2, zoom: 1 };
  let raf = 0, settleTimer = 0, moving = false, userMove = false, flight = null;

  const clamp = (c) => CM.clampCamera(c, frame, vp, pad);

  function measure() {
    const r = svg.getBoundingClientRect();
    rect = r;
    vp = { w: Math.max(1, r.width), h: Math.max(1, r.height) };
  }

  function commit() {
    const vb = CM.viewBoxOf(cam, frame, vp);
    svg.setAttribute('viewBox', `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vb.w.toFixed(2)} ${vb.h.toFixed(2)}`);
    if (!moving) { moving = true; svg.classList.add('is-moving'); em.emit('movestart'); }
    em.emit('move', { cam: { ...cam }, vb });
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE_MS);
  }

  function settle() {
    if (flight) { settleTimer = setTimeout(settle, SETTLE_MS); return; }
    moving = false;
    svg.classList.remove('is-moving');
    const user = userMove;
    userMove = false;
    em.emit('settle', { cam: { ...cam }, user });
  }

  /** 標記需要重畫；同一個 frame 內的多次輸入只寫一次 DOM */
  function request(user = false) {
    if (user) { userMove = true; cancelFlight(); }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; commit(); });
  }

  function cancelFlight() {
    if (!flight) return;
    cancelAnimationFrame(flight.raf);
    const done = flight.done;
    flight = null;
    done(false);
  }

  /**
   * 飛到目標（地圖座標）。reduced-motion 或 instant 時直接跳過去。
   * @returns {Promise<boolean>} 正常抵達為 true，被打斷為 false
   */
  function flyTo(target, { duration = CM.FLY_MS, instant = false, user = false } = {}) {
    const to = clamp({ cx: target.cx ?? cam.cx, cy: target.cy ?? cam.cy, zoom: target.zoom ?? cam.zoom });
    cancelFlight();
    if (user) userMove = true;
    if (instant || reduceMotion.matches || duration <= 0) {
      cam = to;
      request();
      return Promise.resolve(true);
    }
    const from = { ...cam };
    const t0 = performance.now();
    return new Promise((resolve) => {
      flight = { done: resolve, raf: 0 };
      const step = (now) => {
        if (!flight) return;
        const t = Math.min(1, (now - t0) / duration);
        cam = clamp(CM.interpolateCamera(from, to, CM.easeOutCubic(t)));
        commit();
        if (t < 1) flight.raf = requestAnimationFrame(step);
        else { flight = null; resolve(true); }
      };
      flight.raf = requestAnimationFrame(step);
    });
  }

  function homeCamera() {
    const zoom = CM.coverZoom(frame, vp);
    // 起始畫面不留畫框外的餘裕（pad = 0），避免露出紙邊
    return CM.clampCamera({ cx: home?.cx ?? frame.x + frame.width / 2, cy: home?.cy ?? frame.y + frame.height / 2, zoom }, frame, vp, 0);
  }

  function zoomBy(factor, { animate = true, anchor = null } = {}) {
    const ax = anchor ? anchor[0] : vp.w / 2, ay = anchor ? anchor[1] : vp.h / 2;
    const target = CM.zoomAt(cam, factor, ax, ay, frame, vp, pad);
    return flyTo(target, { duration: animate ? 260 : 0, user: true });
  }

  // ── 指標：拖曳與 pinch ─────────────────────────────────────────
  const pointers = new Map();
  let dragOrigin = null, dragging = false, pinchPrev = null;
  const local = (e) => ({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  const pinchInfo = () => {
    const [a, b] = [...pointers.values()];
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    measure();
    pointers.set(e.pointerId, local(e));
    cancelFlight();
    if (pointers.size === 1) { dragOrigin = local(e); dragging = false; }
    if (pointers.size === 2) {
      pinchPrev = pinchInfo();
      dragging = true;
      for (const id of pointers.keys()) { try { svg.setPointerCapture(id); } catch { /* 已放開 */ } }
    }
  });

  svg.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const q = local(e);
    if (pointers.size === 1) {
      if (!dragging) {
        if (Math.hypot(q.x - dragOrigin.x, q.y - dragOrigin.y) < DRAG_THRESHOLD) return;
        dragging = true;
        svg.classList.add('is-dragging');
        // 超過門檻才擷取指標，這樣單純的點擊仍會落在原本的元素上（政權、標記）
        try { svg.setPointerCapture(e.pointerId); } catch { /* 已放開 */ }
      }
      pointers.set(e.pointerId, q);
      cam = CM.panBy(cam, q.x - prev.x, q.y - prev.y, frame, vp, pad);
      request(true);
    } else if (pointers.size >= 2) {
      pointers.set(e.pointerId, q);
      const info = pinchInfo();
      if (pinchPrev) {
        cam = CM.panBy(cam, info.mx - pinchPrev.mx, info.my - pinchPrev.my, frame, vp, pad);
        cam = CM.zoomAt(cam, info.d / pinchPrev.d, info.mx, info.my, frame, vp, pad);
        request(true);
      }
      pinchPrev = info;
    }
  });

  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size < 2) pinchPrev = null;
    if (pointers.size === 0) {
      if (dragging) svg.classList.remove('is-dragging');
      dragging = false;
    }
  };
  svg.addEventListener('pointerup', release);
  svg.addEventListener('pointercancel', release);
  svg.addEventListener('lostpointercapture', release);

  // ── 滾輪：以游標為錨點 ───────────────────────────────────────
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    measure();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vp.h : 1;
    const dy = e.deltaY * unit;
    // 觸控板 pinch 會帶 ctrlKey，數值小，要放大敏感度
    const f = Math.min(2, Math.max(0.5, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022))));
    const a = local(e);
    cam = CM.zoomAt(cam, f, a.x, a.y, frame, vp, pad);
    request(true);
  }, { passive: false });

  svg.addEventListener('dblclick', (e) => {
    e.preventDefault();
    const a = local(e);
    zoomBy(e.shiftKey ? 0.5 : 2, { anchor: [a.x, a.y] });
  });

  // ── 鍵盤 ────────────────────────────────────────────────────
  svg.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? 240 : 80;
    const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      flyTo(CM.panBy(cam, dx, dy, frame, vp, pad), { duration: 200, user: true });
    } else if (e.key === '0' || e.key === 'Home') {
      e.preventDefault();
      flyTo(homeCamera(), { user: true });
    }
  });
  // +／- 在任何地方都能縮放（輸入框除外；帶 Ctrl/⌘ 的是瀏覽器縮放，不攔截）
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.5); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.5); }
  });

  // ── 尺寸變動 ────────────────────────────────────────────────
  const ro = new ResizeObserver(() => {
    measure();
    cam = clamp(cam);
    commit();
    em.emit('resize', { vp: { ...vp } });
  });
  ro.observe(svg);
  measure();

  return {
    on: em.on,
    get: () => ({ ...cam }),
    set(c, { user = false } = {}) { cancelFlight(); cam = clamp({ ...cam, ...c }); request(user); },
    flyTo,
    zoomBy,
    home: homeCamera,
    goHome: (opts) => flyTo(homeCamera(), opts),
    viewport: () => ({ ...vp }),
    viewBox: () => CM.viewBoxOf(cam, frame, vp),
    kmPerPx: () => CM.kmPerPx(cam, frame, vp),
    screenToMap: (px, py) => CM.screenToMap(cam, px, py, frame, vp),
    mapToScreen: (x, y) => CM.mapToScreen(cam, x, y, frame, vp),
    isMoving: () => moving || dragging || !!flight,
    measure,
  };
}
