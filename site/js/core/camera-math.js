// viewBox 相機的數學（純函式，不碰 DOM）
//
// 相機狀態 cam = { cx, cy, zoom }：畫面中心的地圖座標（km，Y 向南）與縮放倍率。
// zoom = 1 時整個畫框（frame）剛好完整放進視窗（contain）；zoom 範圍 1–8。
// 視窗 vp = { w, h }（CSS px）。
// 思路參考江山時序 _applyCamera / _animateCameraTo：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 8;
export const FLY_MS = 650;

export const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number.isFinite(z) ? z : ZOOM_MIN));

/** zoom = 1 時每個 CSS px 代表幾 km */
export function baseKmPerPx(frame, vp) {
  return Math.max(frame.width / Math.max(1, vp.w), frame.height / Math.max(1, vp.h));
}

export function kmPerPx(cam, frame, vp) {
  return baseKmPerPx(frame, vp) / cam.zoom;
}

/** 讓畫框剛好鋪滿視窗（cover）所需的 zoom */
export function coverZoom(frame, vp) {
  const base = baseKmPerPx(frame, vp);
  const cover = Math.min(frame.width / Math.max(1, vp.w), frame.height / Math.max(1, vp.h));
  return clampZoom(base / cover);
}

/** 目前的 viewBox（地圖座標） */
export function viewBoxOf(cam, frame, vp) {
  const k = kmPerPx(cam, frame, vp);
  const w = vp.w * k, h = vp.h * k;
  return { x: cam.cx - w / 2, y: cam.cy - h / 2, w, h };
}

/**
 * 把相機限制在畫框內（可加 pad km 的餘裕）。
 * 視窗在某一軸比畫框大時，該軸置中；否則讓視窗邊緣不超出畫框。
 */
export function clampCamera(cam, frame, vp, pad = 0) {
  const zoom = clampZoom(cam.zoom);
  const k = baseKmPerPx(frame, vp) / zoom;
  const vw = vp.w * k, vh = vp.h * k;
  const bx = frame.x - pad, by = frame.y - pad, bw = frame.width + 2 * pad, bh = frame.height + 2 * pad;
  const fit = (c, v, b0, bs) => (v >= bs ? b0 + bs / 2 : Math.min(b0 + bs - v / 2, Math.max(b0 + v / 2, c)));
  const cx = Number.isFinite(cam.cx) ? cam.cx : frame.x + frame.width / 2;
  const cy = Number.isFinite(cam.cy) ? cam.cy : frame.y + frame.height / 2;
  return { cx: fit(cx, vw, bx, bw), cy: fit(cy, vh, by, bh), zoom };
}

/** 螢幕座標（相對於地圖元素左上角的 CSS px）→ 地圖座標 */
export function screenToMap(cam, px, py, frame, vp) {
  const k = kmPerPx(cam, frame, vp);
  return [cam.cx + (px - vp.w / 2) * k, cam.cy + (py - vp.h / 2) * k];
}

/** 地圖座標 → 螢幕座標 */
export function mapToScreen(cam, x, y, frame, vp) {
  const k = kmPerPx(cam, frame, vp);
  return [(x - cam.cx) / k + vp.w / 2, (y - cam.cy) / k + vp.h / 2];
}

/** 平移（拖曳 dx, dy 個 px：地圖跟著指標走） */
export function panBy(cam, dx, dy, frame, vp, pad = 0) {
  const k = kmPerPx(cam, frame, vp);
  return clampCamera({ cx: cam.cx - dx * k, cy: cam.cy - dy * k, zoom: cam.zoom }, frame, vp, pad);
}

/**
 * 以螢幕上的錨點 (ax, ay) 縮放 factor 倍：錨點下的地圖位置保持不動（除非被畫框限制）。
 */
export function zoomAt(cam, factor, ax, ay, frame, vp, pad = 0) {
  const zoom = clampZoom(cam.zoom * factor);
  const [mx, my] = screenToMap(cam, ax, ay, frame, vp);
  const k2 = baseKmPerPx(frame, vp) / zoom;
  const next = { cx: mx - (ax - vp.w / 2) * k2, cy: my - (ay - vp.h / 2) * k2, zoom };
  return clampCamera(next, frame, vp, pad);
}

/** 讓 bounds（地圖座標 {x,y,width,height}）放進視窗，四周留 padPx */
export function fitBounds(bounds, frame, vp, padPx = 24) {
  const w = Math.max(1, vp.w - 2 * padPx), h = Math.max(1, vp.h - 2 * padPx);
  const k = Math.max(bounds.width / w, bounds.height / h, 1e-9);
  const zoom = clampZoom(baseKmPerPx(frame, vp) / k);
  return clampCamera({ cx: bounds.x + bounds.width / 2, cy: bounds.y + bounds.height / 2, zoom }, frame, vp);
}

export const easeOutCubic = (t) => 1 - (1 - t) ** 3;

/** 相機內插：縮放在對數空間內插，中心線性內插 */
export function interpolateCamera(a, b, t) {
  return {
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
    zoom: a.zoom * (b.zoom / a.zoom) ** t,
  };
}

/** 依縮放決定的層級（1–4），給河流與標籤的顯示門檻用 */
export function zoomLevel(zoom) {
  return zoom < 1.8 ? 1 : zoom < 3 ? 2 : zoom < 5 ? 3 : 4;
}

/** 好讀的比例尺長度：給定每 px 幾 km 與目標像素寬，回傳 { km, px } */
export function niceScale(kmPerPxValue, targetPx = 100) {
  const raw = kmPerPxValue * targetPx;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  const nice = (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  return { km: nice, px: nice / kmPerPxValue };
}
