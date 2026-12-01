// 建置步驟：import map、modulepreload 與快取雜湊。
//
// 1. 計算 out/js/**/*.js 每個檔案的 sha256（前 8 碼）。
// 2. 產生 import map：{"./js/ui/map.js": "./js/ui/map.js?v=<hash>"}，列入所有模組，
//    這樣巢狀的相對 import（解析後的網址）也會對應到帶雜湊的網址。
// 3. 從 js/main.js 靜態分析 import 圖，對整張圖產生 <link rel="modulepreload">。
// 4. CSS 連結與入口 module script 加上 ?v=。
// 5. 注入 #build-info（存在的資料檔與雜湊），前端據此只抓存在的檔案、並讓資料檔也能快取失效。
//    範圍：data/*.json、data/**/index.json、data/snapshots/*.json、i18n/*.json、assets/terrain/index.json。
// 寫回 out/index.html 的 <!-- build:importmap --> 與 <!-- build:modulepreload --> 兩個標記。
// import map 必須在第一個 module script 之前。
//
// 快取雜湊的做法參考江山時序 scripts/sync_version.js：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { join, relative, sep, posix } from 'node:path';

const MARK_MAP = '<!-- build:importmap -->';
const MARK_PRELOAD = '<!-- build:modulepreload -->';
const ENTRY = 'js/main.js';

export const hash8 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 8);
const toPosix = (p) => p.split(sep).join('/');

async function exists(p) {
  try { await stat(p); return true; } catch { return false; }
}

async function walk(dir, pred, recursive = true) {
  const out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (recursive) out.push(...(await walk(p, pred, recursive))); }
    else if (pred(e.name, p)) out.push(p);
  }
  return out.sort();
}

/**
 * 找出原始碼中的靜態 import／re-export 的相對路徑（不含動態 import()）。
 * @param {string} src
 * @returns {string[]}
 */
export function findStaticImports(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const re = /(?:^|[;\n}])\s*(?:import\s*(?:[\w$*{}\s,]+?\s*from\s*)?|export\s*(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\})\s*from\s*)(['"])([^'"\n]+)\1/g;
  const out = [];
  let m;
  while ((m = re.exec(code))) out.push(m[2]);
  return out;
}

/** 從入口走訪靜態 import 圖，回傳 posix 相對路徑（相對於 out），依走訪順序 */
export async function staticGraph(out, entry = ENTRY) {
  const seen = new Set();
  const order = [];
  const queue = [entry];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const abs = join(out, rel);
    if (!(await exists(abs))) throw new Error(`importmap：找不到模組 ${rel}`);
    order.push(rel);
    const src = await readFile(abs, 'utf8');
    for (const spec of findStaticImports(src)) {
      if (!spec.startsWith('./') && !spec.startsWith('../')) continue;
      queue.push(posix.normalize(posix.join(posix.dirname(rel), spec)));
    }
  }
  return order;
}

const escJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

export async function injectImportMap(ctx) {
  const { out, log = () => {} } = ctx;
  const htmlPath = join(out, 'index.html');
  let html = await readFile(htmlPath, 'utf8');
  if (!html.includes(MARK_MAP) || !html.includes(MARK_PRELOAD)) throw new Error('importmap：index.html 缺少 build 標記');
  const firstModule = html.search(/<script\b[^>]*\btype=["']module["']/i);
  if (firstModule >= 0 && html.indexOf(MARK_MAP) > firstModule) throw new Error('importmap：import map 標記必須在第一個 module script 之前');
  if (html.indexOf(MARK_PRELOAD) < html.indexOf(MARK_MAP)) throw new Error('importmap：modulepreload 標記必須在 import map 之後');

  // 1–2. 所有模組的雜湊與 import map
  const files = await walk(join(out, 'js'), (n) => n.endsWith('.js'));
  const hashes = new Map();
  for (const f of files) hashes.set(toPosix(relative(out, f)), hash8(await readFile(f)));
  const imports = {};
  for (const [rel, h] of hashes) imports[`./${rel}`] = `./${rel}?v=${h}`;

  // 3. 首屏靜態 import 圖
  const graph = await staticGraph(out);
  const preload = graph.filter((r) => r !== ENTRY);
  const preloadTags = preload.map((r) => `<link rel="modulepreload" href="./${r}?v=${hashes.get(r)}">`).join('\n');

  // 4. CSS 與入口 script 加上 ?v=
  const cssHash = async (href) => {
    const p = join(out, href.replace(/^\.\//, ''));
    return (await exists(p)) ? hash8(await readFile(p)) : null;
  };
  for (const m of [...html.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi)]) {
    const tag = m[0];
    const hm = /\bhref=["'](\.\/[^"'?#]+\.css)["']/.exec(tag);
    if (!hm) continue;
    const h = await cssHash(hm[1]);
    if (h) html = html.replace(tag, tag.replace(hm[1], `${hm[1]}?v=${h}`));
  }
  html = html.replace(/(<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["'])\.\/(js\/[^"'?#]+\.js)(["'])/gi, (all, a, rel, b) =>
    hashes.has(rel) ? `${a}./${rel}?v=${hashes.get(rel)}${b}` : all);

  // 5. 資料檔清單：data/*.json、data/**/index.json、i18n/*.json、assets/terrain/index.json
  const dataFiles = [
    ...(await walk(join(out, 'data'), (n) => n.endsWith('.json'), false)),
    ...(await walk(join(out, 'data'), (n, p) => n === 'index.json' && toPosix(relative(join(out, 'data'), p)).includes('/'))),
    // 疆域快照檔（數十個）：列入清單才能延遲載入時帶雜湊、且不去抓不存在的檔案
    ...(await walk(join(out, 'data/snapshots'), (n) => n.endsWith('.json') && n !== 'index.json', false)),
    ...(await walk(join(out, 'i18n'), (n) => n.endsWith('.json'), false)),
    ...((await exists(join(out, 'assets/terrain/index.json'))) ? [join(out, 'assets/terrain/index.json')] : []),
  ];
  const manifest = {};
  for (const f of dataFiles) manifest[toPosix(relative(out, f))] = hash8(await readFile(f));
  const buildInfo = { v: 1, built: new Date().toISOString(), files: manifest };

  html = html
    .replace(MARK_MAP, `<script type="importmap">${escJson({ imports })}</script>\n<script type="application/json" id="build-info">${escJson(buildInfo)}</script>`)
    .replace(MARK_PRELOAD, preloadTags);
  await writeFile(htmlPath, html);

  // 首屏同步 JS（main.js 加上靜態 import 圖）gzip 大小
  let raw = 0, gz = 0;
  for (const r of graph) {
    const buf = await readFile(join(out, r));
    raw += buf.length;
    gz += gzipSync(buf, { level: 9 }).length;
  }
  log(`import map：${hashes.size} 個模組，modulepreload ${preload.length} 個；首屏 JS ${(raw / 1024).toFixed(1)} KB（gzip ${(gz / 1024).toFixed(1)} KB）；資料檔 ${Object.keys(manifest).length} 個`);
  return { modules: hashes.size, preload, firstPaintGzip: gz, manifest };
}
