#!/usr/bin/env node
// 建置總管：site/ → dist/，再依序執行各資料建置步驟，最後注入 import map。
// 用法：
//   node scripts/build/build.mjs                 # 輸出到 dist/（只有主 session 執行 npm run build）
//   node scripts/build/build.mjs --out <dir>     # subagent 請輸出到自己的 .cache/build-<agent>/，避免互相覆蓋
//   node scripts/build/build.mjs --check         # 建到暫存目錄，只驗證、不留下產物
// 各步驟是可選的模組：檔案不存在就略過（各階段逐步加入）。
import { cp, mkdir, rm, writeFile, readFile, mkdtemp, access } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const out = check ? await mkdtemp(join(tmpdir(), 'europa-build-')) : resolve(ROOT, outArg || 'dist');

const exists = (p) => access(p).then(() => true, () => false);
const t0 = Date.now();
const log = (m) => console.log(`[build] ${m}`);

// 依序執行的步驟：[模組路徑, 匯出函式名, 說明]
const STEPS = [
  ['scripts/build/basemap.mjs', 'buildBasemap', '底圖向量'],
  ['scripts/build/snapshots.mjs', 'buildSnapshots', '疆域快照'],
  ['scripts/build/entities.mjs', 'buildEntities', '實體索引與明細'],
  ['scripts/build/topics.mjs', 'buildTopics', '靜態專題頁'],
  ['scripts/build/importmap.mjs', 'injectImportMap', 'import map 與快取雜湊'],
];

try {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await cp(join(ROOT, 'site'), out, { recursive: true });
  const cfg = JSON.parse(await readFile(join(ROOT, 'site.config.json'), 'utf8'));
  await mkdir(join(out, 'data'), { recursive: true });
  await writeFile(join(out, 'data/config.json'), JSON.stringify(cfg) + '\n');
  log(`site/ → ${out}`);

  const ctx = { root: ROOT, out, cfg, check, log };
  for (const [mod, fn, label] of STEPS) {
    const p = join(ROOT, mod);
    if (!(await exists(p))) continue;
    const m = await import(pathToFileURL(p).href);
    if (typeof m[fn] !== 'function') throw new Error(`${mod} 沒有匯出 ${fn}()`);
    const t = Date.now();
    await m[fn](ctx);
    log(`${label} ✓ (${Date.now() - t} ms)`);
  }
  log(`完成，用時 ${Date.now() - t0} ms${check ? '（--check：產物已丟棄）' : ''}`);
} catch (err) {
  console.error(`[build] ✗ ${err.stack || err.message}`);
  process.exitCode = 1;
} finally {
  if (check) await rm(out, { recursive: true, force: true });
}
