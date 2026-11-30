#!/usr/bin/env node
// 首屏效能預算（讀 dist/，不寫檔；--update 才更新基準）。
// 借用江山時序 scripts/perf_budget.js 的 gzip ratchet 機制：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.
// 差異：計算 ES module 的靜態 import 圖（不含動態 import），另外計 CSS、首屏資料與地形概覽圖。
//
// 用法：node scripts/perf-budget.mjs [--dist dist] [--update]
import { readFile, writeFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join, dirname, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dist = resolve(ROOT, args.includes('--dist') ? args[args.indexOf('--dist') + 1] : 'dist');
const update = args.includes('--update');
const BUDGET_FILE = join(ROOT, 'data/perf-budget.json');
const HEADROOM = 10 * 1024;

const gz = (buf) => gzipSync(buf, { level: 9 }).length;
const readMaybe = (p) => readFile(p).catch(() => null);
const strip = (u) => u.replace(/[?#].*$/, '').replace(/^\.\//, '');

async function moduleGraph(entryRel) {
  const seen = new Set();
  const queue = [entryRel];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    const src = await readMaybe(join(dist, rel));
    if (!src) continue;
    seen.add(rel);
    const code = src.toString('utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    const re = /(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(code))) {
      if (!m[1].startsWith('.')) continue;
      queue.push(posix.normalize(posix.join(posix.dirname(rel), strip(m[1]))));
    }
  }
  return [...seen];
}

const html = (await readFile(join(dist, 'index.html'), 'utf8').catch(() => { console.error('✗ 找不到 dist/index.html，請先 npm run build'); process.exit(1); }));
const entry = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
const jsFiles = entry ? await moduleGraph(strip(entry)) : [];
let eagerJsGz = 0;
for (const f of jsFiles) eagerJsGz += gz(await readFile(join(dist, f)));
let cssGz = 0;
for (const m of html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)) { const b = await readMaybe(join(dist, strip(m[1]))); if (b) cssGz += gz(b); }
const cfg = JSON.parse(await readFile(join(dist, 'data/config.json'), 'utf8').catch(() => '{}'));
const firstData = ['data/config.json', 'data/basemap.json', 'i18n/zh-TW.json'];
const snapIndex = JSON.parse(await readFile(join(dist, 'data/snapshots/index.json'), 'utf8').catch(() => 'null'));
if (snapIndex?.first) firstData.push(`data/snapshots/${snapIndex.first}`);
let firstDataGz = 0;
for (const f of firstData) { const b = await readMaybe(join(dist, f)); if (b) firstDataGz += gz(b); }
const htmlGz = gz(Buffer.from(html));
const terrain = (await stat(join(dist, 'assets/terrain/overview.webp')).catch(() => null))?.size ?? 0;
const firstScreen = htmlGz + eagerJsGz + cssGz + firstDataGz + terrain;

const cur = { eagerJsGz, cssGz, firstDataGz, terrainBytes: terrain, firstScreenBytes: firstScreen };
const budget = JSON.parse(await readFile(BUDGET_FILE, 'utf8'));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
let fail = false;
console.log(`[perf] 首屏同步 JS（${jsFiles.length} 個模組）gzip ${kb(eagerJsGz)}`);
for (const [k, label] of [['eagerJsGz', '首屏同步 JS gzip'], ['cssGz', 'CSS gzip'], ['firstDataGz', '首屏資料 gzip'], ['terrainBytes', '地形概覽圖'], ['firstScreenBytes', '首屏總傳輸量']]) {
  const max = budget.max[k];
  const base = budget.baseline?.[k];
  let status = '✓';
  if (max !== undefined && cur[k] > max) { status = '✗ 超過預算'; fail = true; }
  else if (base !== undefined && cur[k] > base + HEADROOM) { status = `✗ 比基準增加超過 ${kb(HEADROOM)}`; fail = true; }
  console.log(`  ${status.startsWith('✗') ? '✗' : '✓'} ${label}：${kb(cur[k])}（預算 ${max !== undefined ? kb(max) : '—'}；基準 ${base !== undefined ? kb(base) : '—'}）${status.startsWith('✗') ? ' ' + status : ''}`);
}
if (update) {
  budget.baseline = { ...cur };
  await writeFile(BUDGET_FILE, JSON.stringify(budget, null, 2) + '\n');
  console.log('[perf] 已更新基準');
}
process.exitCode = fail ? 1 : 0;
