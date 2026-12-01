// 歐陸時序 · 拓撲檢查用的小型柵格工具（零依賴）
//
// Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
// 原檔：scripts/topology_raster.js。原檔頭：
//   Small raster helpers for topology checks (zero dependencies). Masks are Uint8Array grids with
//   one byte per cell; cell (i, j) covers [x0 + i·res, x0 + (i+1)·res) × (y1 - (j+1)·res, y1 - j·res].
// 修改：改為 ES module；座標改為地圖座標（km，Y 向南），所以列 j 由上（y0）往下：
//   cell (i, j) 涵蓋 [x0 + i·res, x0 + (i+1)·res) × [y0 + j·res, y0 + (j+1)·res)。
//
// 用法：import { makeGrid, rasterize, dilate, erode } from './topology-raster.mjs';

export function makeGrid(bbox, res) {
  const [x0, y0, x1, y1] = bbox;
  const w = Math.max(1, Math.ceil((x1 - x0) / res));
  const h = Math.max(1, Math.ceil((y1 - y0) / res));
  return { x0, y0, res, w, h };
}

/** 把多邊形（所有環以奇偶規則）內、中心點落在其中的格子設為 value */
export function rasterize(grid, polygons, mask = new Uint8Array(grid.w * grid.h), value = 1) {
  const { x0, y0, res, w, h } = grid;
  const rows = Array.from({ length: h }, () => []);
  for (const rings of polygons) {
    for (const ring of rings) {
      for (let i = 0, n = ring.length; i < n - 1; i++) {
        const [ax, ay] = ring[i];
        const [bx, by] = ring[i + 1];
        if (ay === by) continue;
        // 中心線 y = y0 + (j + 0.5)·res 與這條邊相交的列（y 方向半開區間）
        const lo = Math.min(ay, by);
        const hi = Math.max(ay, by);
        const jFrom = Math.max(0, Math.ceil((lo - y0) / res - 0.5));
        const jTo = Math.min(h - 1, Math.floor((hi - y0) / res - 0.5));
        for (let j = jFrom; j <= jTo; j++) {
          const y = y0 + (j + 0.5) * res;
          if (y < lo || y >= hi) continue;
          rows[j].push(ax + ((y - ay) * (bx - ax)) / (by - ay));
        }
      }
    }
  }
  for (let j = 0; j < h; j++) {
    const xs = rows[j].sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const iFrom = Math.max(0, Math.ceil((xs[k] - x0) / res - 0.5));
      const iTo = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / res - 0.5));
      for (let i = iFrom; i <= iTo; i++) mask[j * w + i] = value;
    }
  }
  return mask;
}

/**
 * 方形膨脹（半徑 r 內任一格為 1）或侵蝕（半徑 r 內全為 1）。以滑動和分兩個方向處理，
 * 成本與 r 無關。網格外視為 0。
 */
function morph(mask, w, h, r, isMax) {
  if (r <= 0) return mask.slice();
  const win = 2 * r + 1;
  const pass = (src, len, count, stride, step) => {
    const dst = new Uint8Array(src.length);
    for (let line = 0; line < count; line++) {
      const base = line * stride;
      let sum = 0;
      for (let k = 0; k < Math.min(r, len); k++) sum += src[base + k * step];
      for (let k = 0; k < len; k++) {
        const add = k + r;
        const drop = k - r - 1;
        if (add < len) sum += src[base + add * step];
        if (drop >= 0) sum -= src[base + drop * step];
        dst[base + k * step] = isMax ? (sum > 0 ? 1 : 0) : sum === win ? 1 : 0;
      }
    }
    return dst;
  };
  const rowsDone = pass(mask, w, h, w, 1);
  return pass(rowsDone, h, w, 1, w);
}

export const dilate = (mask, w, h, r) => morph(mask, w, h, r, true);
export const erode = (mask, w, h, r) => morph(mask, w, h, r, false);
