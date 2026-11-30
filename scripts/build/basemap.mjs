// 建置步驟 · 底圖向量：data/basemap/{land,lakes,rivers}.geojson → <out>/data/basemap.json
//
// 由 scripts/build/build.mjs 呼叫：export async function buildBasemap(ctx)，ctx = {root, out, cfg, check, log}。
// 原始 GeoJSON 已投影（"crs":"europa-albers-km"，km，1 位小數），由 scripts/geo/basemap.mjs 產生並 commit。
//
// 資料契約（前端照這個格式讀取）：
//   { "v": 1, "crs": "europa-albers-km", "q": 10,
//     "land":   [ ["<外環編碼>", "<洞編碼>", ...], ... ],
//     "lakes":  [ ["<外環>", ...], ... ],
//     "rivers": [ { "en": "Danube", "zh": "多瑙河", "r": 1, "l": ["<線編碼>", ...] }, ... ] }
// 編碼：site/js/core/codec.js 的 encodeLine（delta + zigzag + base64url VLQ，0.1 km 整數）。
// 多邊形環在編碼時去掉重複的閉合點（前端畫 path 時以 Z 閉合）。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeLine, Q } from '../../site/js/core/codec.js';

const CRS = 'europa-albers-km';

async function readLayer(root, name) {
  const g = JSON.parse(await readFile(join(root, 'data/basemap', `${name}.geojson`), 'utf8'));
  if (g.crs !== CRS) throw new Error(`data/basemap/${name}.geojson 的 crs 不是 ${CRS}`);
  return g.features;
}

const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const lines = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);

/** 環：去掉閉合點後編碼 */
function encodeRing(ring) {
  const r = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  return encodeLine(r);
}

function encodePolygons(features) {
  const out = [];
  for (const f of features) for (const p of polys(f.geometry)) out.push(p.map(encodeRing));
  return out;
}

export async function buildBasemap(ctx) {
  const { root, out, log } = ctx;
  const [land, lakes, rivers] = await Promise.all(['land', 'lakes', 'rivers'].map((n) => readLayer(root, n)));
  const data = {
    v: 1,
    crs: CRS,
    q: Q,
    land: encodePolygons(land),
    lakes: encodePolygons(lakes),
    rivers: rivers.map((f) => ({
      en: f.properties.name_en,
      zh: f.properties.name_zh,
      r: f.properties.rank,
      l: lines(f.geometry).map((l) => encodeLine(l)),
    })),
  };
  const json = JSON.stringify(data);
  await mkdir(join(out, 'data'), { recursive: true });
  await writeFile(join(out, 'data/basemap.json'), json + '\n');
  log?.(`basemap.json：陸地 ${data.land.length}、湖泊 ${data.lakes.length}、河流 ${data.rivers.length}，${(json.length / 1024).toFixed(1)} KB`);
}
