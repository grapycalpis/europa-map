#!/usr/bin/env node
// lint 總管（唯讀，不寫任何檔案）。
//   npm run check  → 開發模式：允許 stub／inbox 連結，缺查核檔只警告
//   npm run lint   → 嚴格模式（CI）：不允許 stub/draft、連結必須解析、出處必須查核
// 用法：node scripts/lint/index.mjs [--strict] [--only name,name] [--quiet]
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAll, loadLedger, ROOT } from '../lib/data.mjs';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const quiet = args.includes('--quiet');
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;

const MODULES = [
  'scripts/lint/schema.mjs',
  'scripts/lint/markup.mjs',
  'scripts/lint/wiki-url.mjs',
  'scripts/lint/zh-tw.mjs',
  'scripts/lint/summary-length.mjs',
  'scripts/lint/prereq-dag.mjs',
  'scripts/lint/snapshots.mjs',   // 階段 2
  'scripts/audit/sources.mjs',
  'scripts/wikidata/check.mjs',   // 階段 2（只讀快取）
];

const exists = (p) => access(p).then(() => true, () => false);
const data = await loadAll(ROOT);
const ledger = await loadLedger(ROOT);
let totalE = 0, totalW = 0;
for (const rel of MODULES) {
  const p = join(ROOT, rel);
  if (!(await exists(p))) continue;
  const m = await import(pathToFileURL(p).href);
  if (typeof m.lint !== 'function') continue;
  if (only && !only.has(m.name)) continue;
  const { errors = [], warnings = [] } = await m.lint({ root: ROOT, data, strict, ledger });
  totalE += errors.length; totalW += warnings.length;
  if (!quiet) for (const w of warnings) console.warn(`  ⚠ [${m.name}] ${w}`);
  for (const e of errors) console.error(`  ✗ [${m.name}] ${e}`);
  console.log(`${errors.length ? '✗' : '✓'} ${m.name}: ${errors.length} 錯誤、${warnings.length} 警告`);
}
console.log(`\n[lint] ${strict ? '嚴格' : '開發'}模式｜實體 ${data.entities.size}、著作 ${data.works.size}、查核檔 ${data.checks.size}｜共 ${totalE} 錯誤、${totalW} 警告`);
process.exitCode = totalE ? 1 : 0;
