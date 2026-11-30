import { test } from 'node:test';
import assert from 'node:assert/strict';
import { project, unproject, FRAME, haversineKm } from '../../site/js/core/projection.js';

const KEY = {
  里斯本: [-9.14, 38.72], 雷克雅維克: [-21.9, 64.15], 北角: [25.8, 71.17], 莫斯科: [37.6, 55.75], 巴格達: [44.4, 33.3],
  開羅: [31.2, 30.0], 馬拉喀什: [-8, 31.6], 耶路撒冷: [35.2, 31.8], 羅馬: [12.48, 41.9], 君士坦丁堡: [28.98, 41.01],
};

test('投影正算與反算往返誤差 < 1e-9 度', () => {
  for (const [lon, lat] of Object.values(KEY)) {
    const [x, y] = project(lon, lat);
    const [l2, a2] = unproject(x, y);
    assert.ok(Math.abs(l2 - lon) < 1e-9 && Math.abs(a2 - lat) < 1e-9);
  }
});

test('地圖畫框涵蓋所有關鍵地點', () => {
  for (const [name, [lon, lat]] of Object.entries(KEY)) {
    const [x, y] = project(lon, lat);
    assert.ok(x > FRAME.x && x < FRAME.x + FRAME.width && y > FRAME.y && y < FRAME.y + FRAME.height, `${name} 超出畫框`);
  }
});

test('Y 軸向南：羅馬在莫斯科下方', () => {
  assert.ok(project(12.48, 41.9)[1] > project(37.6, 55.75)[1]);
});

test('等積投影下的距離大致保真（羅馬—君士坦丁堡約 1370 km）', () => {
  const d = haversineKm(12.48, 41.9, 28.98, 41.01);
  assert.ok(Math.abs(d - 1370) < 30, `haversine ${d}`);
  const [x1, y1] = project(12.48, 41.9), [x2, y2] = project(28.98, 41.01);
  assert.ok(Math.abs(Math.hypot(x2 - x1, y2 - y1) - d) / d < 0.03);
});
