#!/usr/bin/env node
// 歐陸時序 · 底圖向量：Natural Earth 10m → data/basemap/{land,lakes,rivers}.geojson（已投影，km，1 位小數）
//
// 用法：
//   node scripts/geo/basemap.mjs            # 下載（必要時）→ 解壓 → 裁切 → 簡化 → 篩選 → 投影 → 寫檔
//   node scripts/geo/basemap.mjs --stats    # 同上，另外印出各層頂點數
//
// 流程：
//   1. scripts/geo/fetch.mjs 確保 ne-land / ne-rivers / ne-rivers-europe / ne-lakes 已下載且雜湊相符，
//      解壓到 .cache/extract/<name>/（獨立空目錄；只讀取 shapefile，不執行其中任何東西）。
//   2. mapshaper（經緯度座標）裁切 → 去碎片 → 簡化（洲際比例尺：畫框 6200 km 寬）→ clean。
//      裁切範圍：「畫框外擴 MARGIN_KM」的矩形反投影成經緯度多邊形（不是 BBOX -25,20,50,72）。
//      原因：FRAME 的四角超出 BBOX（左上角約 50.6°W 62°N、右上角約 77.6°E 58°N），只裁到 BBOX
//      會讓畫框角落的陸地缺一塊、窩瓦河在 50°E 被截斷；反過來 BBOX 的東南、西南角又落在畫框外，
//      裁進來只是浪費位元組。以畫框為準才能覆蓋整個可見範圍，並與地形暈渲對齊。
//   3. 河流、湖泊依下方白名單篩選（只留歷史上重要者），河流把同名線段串接。
//   4. 用 site/js/core/projection.js 的 project() 投影成地圖座標（km，Y 向南），保留 1 位小數。
//
// 產出是確定的：同樣的輸入（鎖定檔雜湊相同）得到逐位元相同的檔案。
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, extract } from './fetch.mjs';
import { MARGIN_KM, mapshaper, readJson, lines, polys, frameClipPolygon, projectLine, ringArea, projectPolygon, stitch, serialize } from './lib.mjs';

const WORK = join(ROOT, '.cache/geo-work/basemap');
const OUT = join(ROOT, 'data/basemap');
const STATS = process.argv.includes('--stats');

// ── 參數（洲際比例尺：桌機約 3 km/px，細節圖磚 1.5 km/px）──
const LAND_SIMPLIFY = 'interval=2500'; // 公尺；Visvalingam（mapshaper 預設 weighted）
const LAND_MIN_ISLAND_KM2 = 60; // 小於此面積的島嶼捨去
const LAKE_SIMPLIFY = 'interval=1500';
const RIVER_SIMPLIFY = 'interval=2000';

// ── 河流白名單 ──
// main：ne_10m_rivers_lake_centerlines 的 name_en；eu：ne_10m_rivers_europe 的 name（補上游段、阿諾河）。
// rank：1 最主要、3 次要。review：台灣譯名待 zh-tw-editor 審。
const RIVERS = [
  { en: 'Rhine', zh: '萊茵河', rank: 1, main: ['Rhine', 'Waal', 'Nederrijn', 'Lek'] },
  { en: 'Danube', zh: '多瑙河', rank: 1, main: ['Danube', 'Chilia branch', 'Sulina branch', 'Sfântu Gheorghe branch'] },
  { en: 'Volga', zh: '窩瓦河', rank: 1, main: ['Volga'], eu: ['Volga'] },
  { en: 'Dnieper', zh: '聶伯河', rank: 1, main: ['Dnieper'], eu: ['Dnepr'] },
  { en: 'Nile', zh: '尼羅河', rank: 1, main: ['Nile', 'Rosetta Branch', 'Damietta Branch'] },
  { en: 'Tigris', zh: '底格里斯河', rank: 1, main: ['Tigris', 'Shatt al-Arab'] },
  { en: 'Euphrates', zh: '幼發拉底河', rank: 1, main: ['Euphrates'] },
  { en: 'Rhône', zh: '隆河', rank: 2, main: ['Rhône'] },
  { en: 'Po', zh: '波河', rank: 2, main: ['Po'] },
  { en: 'Elbe', zh: '易北河', rank: 2, main: ['Elbe'], eu: ['Elbe'] },
  { en: 'Oder', zh: '奧德河', rank: 2, main: ['Oder'], eu: ['Oder'] },
  { en: 'Vistula', zh: '維斯瓦河', rank: 2, main: ['Vistula'] },
  { en: 'Don', zh: '頓河', rank: 2, main: ['Don'] },
  { en: 'Loire', zh: '羅亞爾河', rank: 2, main: ['Loire'] },
  { en: 'Seine', zh: '塞納河', rank: 2, main: ['Seine'] },
  { en: 'Thames', zh: '泰晤士河', rank: 2, main: ['Thames'] },
  { en: 'Tiber', zh: '台伯河', rank: 2, main: ['Tiber'] },
  { en: 'Ebro', zh: '厄波羅河', rank: 2, main: ['Ebro'] },
  { en: 'Tagus', zh: '太加斯河', rank: 2, main: ['Tagus'] },
  { en: 'Dniester', zh: '德涅斯特河', rank: 2, main: ['Dniester'] },
  { en: 'Garonne', zh: '加龍河', rank: 3, main: ['Garonne'] },
  { en: 'Douro', zh: '斗羅河', rank: 3, main: ['Douro'] },
  { en: 'Arno', zh: '阿諾河', rank: 3, eu: ['Arno'] },
  { en: 'Daugava', zh: '道加瓦河', rank: 3, main: ['Daugava'], eu: ['Daugava'] },
  { en: 'Neman', zh: '涅曼河', rank: 3, main: ['Neman'] },
  { en: 'Weser', zh: '威悉河', rank: 3, main: ['Weser'] },
  { en: 'Meuse', zh: '默茲河', rank: 3, main: ['Meuse'], review: true },
  { en: 'Guadalquivir', zh: '瓜達幾維河', rank: 3, main: ['Guadalquivir'], review: true },
  { en: 'Maritsa', zh: '馬里查河', rank: 3, main: ['Maritsa'], eu: ['Maritsa'], review: true },
  { en: 'Tisza', zh: '提薩河', rank: 3, main: ['Tisza'], review: true },
  { en: 'Sava', zh: '薩瓦河', rank: 3, main: ['Sava'], eu: ['Sava'], review: true },
  { en: 'Southern Bug', zh: '南布格河', rank: 3, main: ['Southern Bug'], review: true },
  { en: 'Neva', zh: '涅瓦河', rank: 3, main: ['Neva'] },
  { en: 'Jordan', zh: '約旦河', rank: 3, main: ['Jordan'] },
];

// ── 湖泊白名單（ne_10m_lakes 的 name_en）──
const LAKES = [
  { en: 'Ladoga', zh: '拉多加湖' },
  { en: 'Onega', zh: '奧涅加湖' },
  { en: 'Saimaa', zh: '塞馬湖', review: true },
  { en: 'Päijänne', zh: '派延奈湖', review: true },
  { en: 'Vänern', zh: '維納恩湖' },
  { en: 'Vättern', zh: '韋特恩湖', review: true },
  { en: 'Mälaren', zh: '梅拉倫湖', review: true },
  { en: 'Peipus', zh: '楚德湖', review: true },
  { en: 'Pihkva', zh: '普斯科夫湖', review: true },
  { en: 'Ilmen', zh: '伊爾門湖', review: true },
  { en: 'IJsselmeer', zh: '艾瑟湖', review: true },
  { en: 'Neagh', zh: '內伊湖', review: true },
  { en: 'Geneva', zh: '日內瓦湖' },
  { en: 'Constance', zh: '波登湖' },
  { en: 'Garda', zh: '加爾達湖', review: true },
  { en: 'Como', zh: '科莫湖' },
  { en: 'Balaton', zh: '巴拉頓湖' },
  { en: 'Skadar', zh: '斯庫台湖', review: true },
  { en: 'Van', zh: '凡湖' },
  { en: 'Urmia', zh: '烏爾米亞湖', review: true },
  { en: 'Sevan', zh: '塞凡湖' },
  { en: 'Tuz', zh: '圖茲湖', review: true },
  { en: 'Sea of Galilee', zh: '加利利海' },
  { en: 'Dead Sea', zh: '死海' },
];

const HEADER = (layers, note) => ({
  crs: 'europa-albers-km',
  units: 'km',
  precision: 0.1,
  source: layers.map((l) => `naturalearth:${l}`),
  license: 'Public Domain (Natural Earth)',
  generator: 'scripts/geo/basemap.mjs',
  note,
});

async function main() {
  const quiet = { log: () => {} };
  const dirs = {
    land: await extract('ne-land', quiet),
    rivers: await extract('ne-rivers', quiet),
    riversEu: await extract('ne-rivers-europe', quiet),
    lakes: await extract('ne-lakes', quiet),
  };
  await rm(WORK, { recursive: true, force: true });
  await mkdir(WORK, { recursive: true });
  await mkdir(OUT, { recursive: true });

  const clip = join(WORK, 'clip.geojson');
  await writeFile(clip, JSON.stringify({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [frameClipPolygon()] } }],
  }));
  const clipD = clip;

  // ── 陸地 ──
  const landW = join(WORK, 'land.geojson');
  mapshaper([
    join(dirs.land, 'ne_10m_land.shp'),
    '-clip', clipD,
    '-explode',
    '-filter-islands', `min-area=${LAND_MIN_ISLAND_KM2}km2`,
    '-simplify', LAND_SIMPLIFY, 'keep-shapes',
    '-filter-slivers', 'min-area=20km2',
    '-clean',
    '-o', landW, 'format=geojson', 'precision=0.00001',
  ]);
  const landPolys = [];
  for (const f of (await readJson(landW)).features) for (const p of polys(f.geometry)) {
    const pp = projectPolygon(p);
    if (pp) landPolys.push(pp);
  }
  // 確定的順序：面積由大到小
  landPolys.sort((a, b) => Math.abs(ringArea(b[0])) - Math.abs(ringArea(a[0])) || a[0][0][0] - b[0][0][0] || a[0][0][1] - b[0][0][1]);
  const land = landPolys.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: p } }));
  await writeFile(join(OUT, 'land.geojson'), serialize(
    HEADER(['ne_10m_land@5.1.1'], `裁切到畫框外擴 ${MARGIN_KM} km；捨去 < ${LAND_MIN_ISLAND_KM2} km² 的島嶼；mapshaper -simplify ${LAND_SIMPLIFY}`),
    land,
  ));

  // ── 湖泊 ──
  const lakesRaw = join(WORK, 'lakes-raw.geojson');
  mapshaper([join(dirs.lakes, 'ne_10m_lakes.shp'), '-clip', clipD, '-o', lakesRaw, 'format=geojson']);
  const lakeIdx = new Map(LAKES.map((l, i) => [l.en, i]));
  const lakeSel = (await readJson(lakesRaw)).features
    .filter((f) => lakeIdx.has(f.properties.name_en))
    .map((f) => ({ type: 'Feature', properties: { name_en: f.properties.name_en }, geometry: f.geometry }));
  const lakesSelP = join(WORK, 'lakes-sel.geojson');
  await writeFile(lakesSelP, JSON.stringify({ type: 'FeatureCollection', features: lakeSel }));
  const lakesW = join(WORK, 'lakes.geojson');
  mapshaper([lakesSelP, '-dissolve', 'name_en', '-simplify', LAKE_SIMPLIFY, 'keep-shapes', '-clean', '-o', lakesW, 'format=geojson', 'precision=0.00001']);
  const lakes = [];
  const lakeFound = new Set();
  for (const f of (await readJson(lakesW)).features) {
    const def = LAKES[lakeIdx.get(f.properties.name_en)];
    const ps = polys(f.geometry).map(projectPolygon).filter(Boolean);
    if (!ps.length) continue;
    lakeFound.add(def.en);
    const props = { name_en: def.en, name_zh: def.zh, ...(def.review ? { name_zh_review: true } : {}) };
    lakes.push({ order: lakeIdx.get(def.en), type: 'Feature', properties: props,
      geometry: ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps } });
  }
  lakes.sort((a, b) => a.order - b.order);
  for (const l of lakes) delete l.order;
  const lakeMissing = LAKES.filter((l) => !lakeFound.has(l.en)).map((l) => l.en);
  if (lakeMissing.length) console.warn(`[basemap] 找不到湖泊：${lakeMissing.join(', ')}`);
  await writeFile(join(OUT, 'lakes.geojson'), serialize(
    HEADER(['ne_10m_lakes@5.0.0'], `白名單 ${LAKES.length} 個大湖；mapshaper -simplify ${LAKE_SIMPLIFY}`),
    lakes,
  ));

  // ── 河流 ──
  const rvRaw = join(WORK, 'rivers-raw.geojson');
  const rveRaw = join(WORK, 'rivers-eu-raw.geojson');
  mapshaper([join(dirs.rivers, 'ne_10m_rivers_lake_centerlines.shp'), '-clip', clipD, '-o', rvRaw, 'format=geojson']);
  mapshaper([join(dirs.riversEu, 'ne_10m_rivers_europe.shp'), '-clip', clipD, '-o', rveRaw, 'format=geojson']);
  const sel = [];
  const addFrom = async (path, field, listKey) => {
    for (const f of (await readJson(path)).features) {
      const v = f.properties[field];
      const def = RIVERS.find((r) => (r[listKey] || []).includes(v));
      if (!def) continue;
      for (const l of lines(f.geometry)) sel.push({ type: 'Feature', properties: { river: def.en }, geometry: { type: 'LineString', coordinates: l } });
    }
  };
  await addFrom(rvRaw, 'name_en', 'main');
  await addFrom(rveRaw, 'name', 'eu');
  const rvSelP = join(WORK, 'rivers-sel.geojson');
  await writeFile(rvSelP, JSON.stringify({ type: 'FeatureCollection', features: sel }));
  const rvW = join(WORK, 'rivers.geojson');
  mapshaper([rvSelP, '-simplify', RIVER_SIMPLIFY, '-o', rvW, 'format=geojson', 'precision=0.00001']);
  const segsBy = new Map();
  for (const f of (await readJson(rvW)).features) {
    for (const l of lines(f.geometry)) {
      const pl = projectLine(l);
      if (pl.length < 2) continue;
      if (!segsBy.has(f.properties.river)) segsBy.set(f.properties.river, []);
      segsBy.get(f.properties.river).push(pl);
    }
  }
  const rivers = [];
  for (const def of RIVERS) {
    const segs = segsBy.get(def.en);
    if (!segs) { console.warn(`[basemap] 找不到河流：${def.en}`); continue; }
    const st = stitch(segs);
    rivers.push({
      type: 'Feature',
      properties: { name_en: def.en, name_zh: def.zh, rank: def.rank, ...(def.review ? { name_zh_review: true } : {}) },
      geometry: st.length === 1 ? { type: 'LineString', coordinates: st[0] } : { type: 'MultiLineString', coordinates: st },
    });
  }
  rivers.sort((a, b) => a.properties.rank - b.properties.rank || RIVERS.findIndex((r) => r.en === a.properties.name_en) - RIVERS.findIndex((r) => r.en === b.properties.name_en));
  await writeFile(join(OUT, 'rivers.geojson'), serialize(
    HEADER(['ne_10m_rivers_lake_centerlines@5.0.0', 'ne_10m_rivers_europe@5.0.0'], `白名單 ${RIVERS.length} 條歷史上重要的河流（europe 圖層補上游段與阿諾河）；mapshaper -simplify ${RIVER_SIMPLIFY}`),
    rivers,
  ));

  if (STATS) {
    const count = (fs) => fs.reduce((n, f) => n + JSON.stringify(f.geometry.coordinates).split('],[').length, 0);
    console.log(`[basemap] land: ${land.length} 多邊形，約 ${count(land)} 點`);
    console.log(`[basemap] lakes: ${lakes.length}，約 ${count(lakes)} 點`);
    console.log(`[basemap] rivers: ${rivers.length}，約 ${count(rivers)} 點；線段數 ${rivers.reduce((n, f) => n + (f.geometry.type === 'LineString' ? 1 : f.geometry.coordinates.length), 0)}`);
  }
  console.log(`[basemap] ✓ data/basemap/{land,lakes,rivers}.geojson`);
}

main().catch((e) => { console.error(`[basemap] ✗ ${e.stack || e.message}`); process.exitCode = 1; });
