#!/usr/bin/env node
// 零依賴靜態伺服器：在 /europa-map/ 前綴下提供 dist/（或 --dir 指定的資料夾），與 GitHub Pages 路徑一致。
// 用法：node scripts/serve.mjs [--dir dist|site] [--port 8787] [--base /europa-map/]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const root = resolve(process.cwd(), opt('dir', 'dist'));
const port = Number(opt('port', process.env.PORT || 8787));
const cfg = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8'));
const base = opt('base', cfg.basePath);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json', '.geojson': 'application/geo+json',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (!url.pathname.startsWith(base)) {
    res.writeHead(302, { Location: base + url.search });
    return res.end();
  }
  let rel = decodeURIComponent(url.pathname.slice(base.length));
  let file = normalize(join(root, rel));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end('forbidden'); }
  try {
    let s = await stat(file);
    if (s.isDirectory()) { file = join(file, 'index.html'); s = await stat(file); }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});
server.listen(port, () => console.log(`serving ${root} at http://localhost:${port}${base}`));
