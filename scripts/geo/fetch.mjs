#!/usr/bin/env node
// 歐陸時序 · 通用下載器：下載資料來源到 .cache/downloads/<source>/，並以 sha256 鎖定在
// data/sources/downloads.lock.json。
//
// 用法：
//   node scripts/geo/fetch.mjs                 # 下載清單裡的所有預設項目（ITEMS）
//   node scripts/geo/fetch.mjs ne-land ne-sr-hr # 只下載指定項目
//   node scripts/geo/fetch.mjs hb-world_1650 hb-world_bc500   # historical-basemaps（釘在 HB_SHA）
//   node scripts/geo/fetch.mjs --list           # 列出清單
//   node scripts/geo/fetch.mjs --extract ne-sr-hr  # 下載（必要時）並解壓到 .cache/extract/<name>/
//
// 規則：
//   - 只下載 data/SOURCES.md 已登記、授權已確認的來源（Natural Earth、historical-basemaps）。
//   - 鎖定檔已有紀錄：下載後比對 sha256，不一致就失敗（不覆寫紀錄）。
//   - 本機已有檔案且雜湊與紀錄相符：直接跳過。
//   - 下載回來的檔案一律視為不受信任的資料；解壓請用 extract()，它會解到獨立的空目錄。
//   - 可重複執行；鎖定檔以鍵排序輸出，fetched_at 只在第一次下載時寫入。
//
// 程式也可匯入：
//   import { ensure, extract } from './fetch.mjs';
//   const zip = await ensure('ne-land');            // 確保已下載且雜湊相符，回傳本機路徑
//   const dir = await extract('ne-land');           // 解壓到 .cache/extract/ne-land/（每次清空重建）
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DOWNLOADS = join(ROOT, '.cache/downloads');
export const EXTRACT = join(ROOT, '.cache/extract');
const LOCK = join(ROOT, 'data/sources/downloads.lock.json');

const NE = 'https://naciscdn.org/naturalearth';
const NE_LICENSE = 'Public Domain (Natural Earth Terms of Use)';

/** historical-basemaps 釘選的 commit（data/SOURCES.md） */
export const HB_SHA = '4b5039e50d8d2464b065bd76ad6086cd4597108d';
const HB_LICENSE = 'GPL-3.0 (aourednik/historical-basemaps)';

/** 固定清單：name → { source, url, license, file? } */
export const ITEMS = {
  'ne-land': { source: 'natural-earth', url: `${NE}/10m/physical/ne_10m_land.zip`, license: NE_LICENSE },
  'ne-rivers': { source: 'natural-earth', url: `${NE}/10m/physical/ne_10m_rivers_lake_centerlines.zip`, license: NE_LICENSE },
  'ne-rivers-europe': { source: 'natural-earth', url: `${NE}/10m/physical/ne_10m_rivers_europe.zip`, license: NE_LICENSE },
  'ne-lakes': { source: 'natural-earth', url: `${NE}/10m/physical/ne_10m_lakes.zip`, license: NE_LICENSE },
  'ne-sr-hr': { source: 'natural-earth', url: `${NE}/10m/raster/SR_HR.zip`, license: NE_LICENSE },
  // 現今國界（s2025）：Natural Earth 預設的 de facto 版本
  'ne-admin0': { source: 'natural-earth', url: `${NE}/10m/cultural/ne_10m_admin_0_countries.zip`, license: NE_LICENSE },
  // 爭議區（Natural Earth 主題「Breakaway and disputed areas」）。naciscdn 上的實際檔名是
  // ne_10m_admin_0_disputed_areas.zip；ne_10m_admin_0_breakaway_disputed_areas.zip 不存在（HTTP 403）。
  'ne-disputed': { source: 'natural-earth', url: `${NE}/10m/cultural/ne_10m_admin_0_disputed_areas.zip`, license: NE_LICENSE },
};

/** 年份 → historical-basemaps 下載項目名稱（西元前 n 年 → world_bc<n>；-1 → world_bc1，已對照上游 index.json） */
export const hbItem = (year) => (year < 0 ? `hb-world_bc${-year}` : `hb-world_${year}`);

/**
 * 動態項目（不必預先列舉）：
 *   hb-world_<year>    → historical-basemaps geojson/world_<year>.geojson
 *   hb-world_bc<year>  → historical-basemaps geojson/world_bc<year>.geojson（西元前）
 */
export function resolveItem(name) {
  if (ITEMS[name]) return { name, ...ITEMS[name] };
  const m = /^hb-(world_(?:bc)?\d+)$/.exec(name);
  if (m) {
    return {
      name,
      source: 'historical-basemaps',
      url: `https://raw.githubusercontent.com/aourednik/historical-basemaps/${HB_SHA}/geojson/${m[1]}.geojson`,
      license: HB_LICENSE,
    };
  }
  throw new Error(`fetch: 未知的下載項目 ${name}（只允許 data/SOURCES.md 已登記的來源）`);
}

const fileName = (item) => item.file || decodeURIComponent(new URL(item.url).pathname.split('/').pop());
export const localPath = (item) => join(DOWNLOADS, item.source, fileName(item));

async function readLock() {
  try { return JSON.parse(await readFile(LOCK, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}
async function writeLock(lock) {
  const sorted = Object.fromEntries(Object.keys(lock).sort().map((k) => [k, lock[k]]));
  await mkdir(dirname(LOCK), { recursive: true });
  await writeFile(LOCK, JSON.stringify(sorted, null, 2) + '\n');
}

async function sha256File(p) {
  const h = createHash('sha256');
  await pipeline(createReadStream(p), h);
  return h.digest('hex');
}

const exists = (p) => stat(p).then((s) => s.isFile(), () => false);

/** 確保項目已下載且雜湊與鎖定檔相符；回傳本機路徑 */
export async function ensure(name, { log = console.log } = {}) {
  const item = resolveItem(name);
  const dest = localPath(item);
  const lock = await readLock();
  const rec = lock[name];
  if (rec && rec.url !== item.url) throw new Error(`fetch: ${name} 的網址與鎖定檔不一致（鎖定：${rec.url}）`);

  if (await exists(dest)) {
    const sha = await sha256File(dest);
    if (rec && rec.sha256 === sha) { log(`[fetch] ${name} 已存在且雜湊相符，跳過`); return dest; }
    if (rec) log(`[fetch] ${name} 本機檔案雜湊不符，重新下載`);
  }

  await mkdir(dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  log(`[fetch] ${name} ← ${item.url}`);
  const res = await fetch(item.url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`fetch: ${name} HTTP ${res.status}`);
  const h = createHash('sha256');
  let bytes = 0;
  const body = Readable.fromWeb(res.body);
  body.on('data', (c) => { h.update(c); bytes += c.length; });
  await pipeline(body, createWriteStream(tmp));
  const sha = h.digest('hex');

  if (rec) {
    if (rec.sha256 !== sha || rec.bytes !== bytes) {
      await rm(tmp, { force: true });
      throw new Error(`fetch: ${name} 雜湊不一致！鎖定 ${rec.sha256} (${rec.bytes} B)，實得 ${sha} (${bytes} B)`);
    }
  } else {
    lock[name] = { url: item.url, sha256: sha, bytes, fetched_at: new Date().toISOString(), license: item.license };
    await writeLock(lock);
    log(`[fetch] ${name} 已登錄鎖定檔 sha256=${sha.slice(0, 12)}… (${bytes} B)`);
  }
  await rename(tmp, dest);
  return dest;
}

/**
 * 解壓 zip 到 .cache/extract/<name>/（每次先清空，確保是獨立的空目錄）。
 * 只解壓、不執行其中任何檔案；unzip 預設拒絕 ../ 與絕對路徑。
 */
export async function extract(name, opts) {
  const zip = await ensure(name, opts);
  const dir = join(EXTRACT, name);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zip, '-d', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
  return dir;
}

// ── CLI ──
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    for (const [k, v] of Object.entries(ITEMS)) console.log(`${k.padEnd(18)} ${v.url}  [${v.license}]`);
    console.log(`hb-world_<year>    historical-basemaps@${HB_SHA.slice(0, 8)} geojson/world_<year>.geojson（西元前：hb-world_bc<year>）`);
  } else {
    const doExtract = args.includes('--extract');
    const rest = args.filter((a) => a !== '--extract');
    const names = rest.length ? rest : Object.keys(ITEMS);
    try {
      for (const n of names) {
        if (doExtract) console.log(`[fetch] ${n} → ${await extract(n)}`);
        else await ensure(n);
      }
    } catch (e) {
      console.error(`[fetch] ✗ ${e.message}`);
      process.exitCode = 1;
    }
  }
}
