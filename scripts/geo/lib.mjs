// 歐陸時序 · 地理處理共用函式（scripts/geo/basemap.mjs、prepare-snapshot.mjs 共用）
//
// 用法：import { mapshaper, frameClipPolygon, projectPolygon, serialize, ... } from './lib.mjs';
// 內容：mapshaper 執行器、畫框裁切多邊形、投影＋0.1 km 量化、環面積、線段串接、GeoJSON 輸出格式。
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './fetch.mjs';
import { project, unproject, FRAME } from '../../site/js/core/projection.js';

const MAPSHAPER = join(ROOT, 'node_modules/.bin/mapshaper');

/** 畫框外擴（km）：底圖與快照共用同一個裁切範圍 */
export const MARGIN_KM = 100;

export const r1 = (v) => Math.round(v * 10) / 10 || 0; // 1 位小數，避免 -0

export function mapshaper(args) {
  execFileSync(MAPSHAPER, [...args, '-quiet'], { stdio: ['ignore', 'inherit', 'inherit'] });
}
export const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
export const lines = (g) => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
export const polys = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

/** 畫框外擴 MARGIN_KM 的矩形，沿邊每 20 km 取點後反投影成經緯度多邊形 */
export function frameClipPolygon() {
  const x0 = FRAME.x - MARGIN_KM, y0 = FRAME.y - MARGIN_KM;
  const x1 = FRAME.x + FRAME.width + MARGIN_KM, y1 = FRAME.y + FRAME.height + MARGIN_KM;
  const pts = [];
  const edge = (ax, ay, bx, by) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 20);
    for (let i = 0; i < n; i++) pts.push(unproject(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n));
  };
  edge(x0, y0, x1, y0); edge(x1, y0, x1, y1); edge(x1, y1, x0, y1); edge(x0, y1, x0, y0);
  pts.push(pts[0]);
  return pts.map(([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)]);
}

/** 投影一個環／線，四捨五入到 0.1 km，移除連續重複點 */
export function projectLine(coords) {
  const out = [];
  for (const [lon, lat] of coords) {
    const [x, y] = project(lon, lat);
    const p = [r1(x), r1(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

export function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

export function projectPolygon(rings) {
  const out = [];
  for (const [i, ring] of rings.entries()) {
    const pr = projectLine(ring);
    const f = pr[0], l = pr[pr.length - 1];
    if (pr.length > 1 && f[0] === l[0] && f[1] === l[1]) pr.pop(); // 先去掉閉合點再判斷
    if (pr.length < 3 || Math.abs(ringArea(pr)) < 0.5) {
      if (i === 0) return null; // 外環退化 → 整個多邊形捨去
      continue;
    }
    pr.push(pr[0]);
    out.push(pr);
  }
  return out;
}

/** 把端點相接的線段串成較長的線（同一條河），減少線段數 */
export function stitch(segs) {
  const key = (p) => `${p[0]},${p[1]}`;
  let list = segs.map((s) => s.slice());
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        const a = list[i], b = list[j];
        const ae = key(a[a.length - 1]), as = key(a[0]), bs = key(b[0]), be = key(b[b.length - 1]);
        let c = null;
        if (ae === bs) c = a.concat(b.slice(1));
        else if (ae === be) c = a.concat(b.slice().reverse().slice(1));
        else if (as === be) c = b.concat(a.slice(1));
        else if (as === bs) c = b.slice().reverse().concat(a.slice(1));
        if (c) {
          list = list.filter((_, k) => k !== i && k !== j);
          list.push(c);
          merged = true;
          break outer;
        }
      }
    }
  }
  // 確定的順序：依起點排序
  return list.sort((p, q) => p[0][0] - q[0][0] || p[0][1] - q[0][1] || p.length - q.length);
}

// ── 輸出：兩格縮排，每個環／線的座標壓成一行 ──
export function serialize(header, features) {
  const head = Object.entries(header).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
  const feats = features.map((f) => {
    const { type, coordinates } = f.geometry;
    let coordStr;
    if (type === 'LineString') coordStr = JSON.stringify(coordinates);
    else if (type === 'MultiLineString' || type === 'Polygon')
      coordStr = '[\n' + coordinates.map((r) => '          ' + JSON.stringify(r)).join(',\n') + '\n        ]';
    else if (type === 'MultiPolygon')
      coordStr = '[\n' + coordinates.map((p) => '          [\n' + p.map((r) => '            ' + JSON.stringify(r)).join(',\n') + '\n          ]').join(',\n') + '\n        ]';
    return [
      '    {',
      '      "type": "Feature",',
      `      "properties": ${JSON.stringify(f.properties)},`,
      '      "geometry": {',
      `        "type": ${JSON.stringify(type)},`,
      `        "coordinates": ${coordStr}`,
      '      }',
      '    }',
    ].join('\n');
  });
  return `{\n  "type": "FeatureCollection",\n${head}\n  "features": [\n${feats.join(',\n')}\n  ]\n}\n`;
}
