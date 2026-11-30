// 歐陸時序 · 投影模組（不碰 DOM，瀏覽器與 Node 共用）
//
// Albers 等積圓錐投影（球體近似），參數同 ESRI:102013 Europe Albers：
//   中央經線 10°E、標準緯線 43°N / 62°N、原點緯度 30°N。
// 地圖座標（map units）：1 單位 = 1 km；X 向東，Y 向南（與 SVG 一致，Y = -northing）。
// 幾何在建置時就投影並量化為 0.1 km 整數；瀏覽器只在「指標 ↔ 經緯度」時呼叫本模組。
// Python 版（scripts/geo/terrain.py）必須與本檔一致，tests/unit/projection.test.mjs 以固定點互相核對。

export const PROJ = Object.freeze({
  name: 'europe-albers-sphere',
  R: 6371.0088, // km，平均地球半徑
  lon0: 10,
  lat0: 30,
  lat1: 43,
  lat2: 62,
});

const D2R = Math.PI / 180;
const n = (Math.sin(PROJ.lat1 * D2R) + Math.sin(PROJ.lat2 * D2R)) / 2;
const C = Math.cos(PROJ.lat1 * D2R) ** 2 + 2 * n * Math.sin(PROJ.lat1 * D2R);
const rho0 = (PROJ.R * Math.sqrt(C - 2 * n * Math.sin(PROJ.lat0 * D2R))) / n;

/** 經緯度 → 地圖座標 [X, Y]（km，Y 向南） */
export function project(lon, lat) {
  const theta = n * (lon - PROJ.lon0) * D2R;
  const rho = (PROJ.R * Math.sqrt(C - 2 * n * Math.sin(lat * D2R))) / n;
  const x = rho * Math.sin(theta);
  const y = rho0 - rho * Math.cos(theta);
  return [x, -y];
}

/** 地圖座標 [X, Y] → 經緯度 [lon, lat] */
export function unproject(X, Y) {
  const x = X;
  const y = -Y;
  const dy = rho0 - y;
  const rho = Math.hypot(x, dy);
  const theta = Math.atan2(x, dy);
  const s = (C - ((rho * n) / PROJ.R) ** 2) / (2 * n);
  const lat = Math.asin(Math.max(-1, Math.min(1, s))) / D2R;
  const lon = PROJ.lon0 + theta / n / D2R;
  return [lon, lat];
}

/** 資料涵蓋範圍（經緯度） */
export const BBOX = Object.freeze({ west: -25, east: 50, south: 20, north: 72 });

/**
 * 地圖畫框（map units，矩形）。由 BBOX 邊界投影後取外接矩形再微調而得；
 * 數值固定寫死，避免各處各自計算而不一致（單元測試會檢查它涵蓋所有關鍵地點）。
 */
export const FRAME = Object.freeze({ x: -2800, y: -4800, width: 6200, height: 5200 });

/** 量化：map units → 0.1 km 整數 */
export const QUANT = 10;
export const quantize = (v) => Math.round(v * QUANT);
export const dequantize = (q) => q / QUANT;

/** 兩點大圓距離（km），供測驗、Wikidata 座標檢查共用 */
export function haversineKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * D2R;
  const dLon = (lon2 - lon1) * D2R;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(dLon / 2) ** 2;
  return 2 * PROJ.R * Math.asin(Math.min(1, Math.sqrt(a)));
}
