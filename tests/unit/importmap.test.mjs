import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { findStaticImports, staticGraph, injectImportMap } from '../../scripts/build/importmap.mjs';

test('findStaticImports：只抓靜態 import 與 re-export', () => {
  const src = `
    // import nope from './comment.js';
    /* import nope2 from './block.js'; */
    import a from './a.js';
    import { b, c as d } from "../b.js";
    import * as ns from './ns.js';
    import './side.js';
    import {
      x,
      y,
    } from './multi.js';
    export { z } from './re.js';
    export * from './star.js';
    const s = 'http://www.w3.org/2000/svg';
    const lazy = import('./lazy.js');
    export function f() { return 1; }
  `;
  assert.deepEqual(findStaticImports(src), ['./a.js', '../b.js', './ns.js', './side.js', './multi.js', './re.js', './star.js']);
});

test('injectImportMap：雜湊、import map、modulepreload、CSS 與資料清單', async () => {
  const out = await mkdtemp(join(tmpdir(), 'europa-im-'));
  try {
    await mkdir(join(out, 'js/core'), { recursive: true });
    await mkdir(join(out, 'js/ui'), { recursive: true });
    await mkdir(join(out, 'css'), { recursive: true });
    await mkdir(join(out, 'data'), { recursive: true });
    await mkdir(join(out, 'i18n'), { recursive: true });
    await writeFile(join(out, 'js/main.js'), "import { m } from './ui/map.js';\nconst p = import('./ui/panel.js');\n");
    await writeFile(join(out, 'js/ui/map.js'), "import { c } from '../core/codec.js';\nexport const m = 1;\n");
    await writeFile(join(out, 'js/ui/panel.js'), 'export const p = 1;\n');
    await writeFile(join(out, 'js/core/codec.js'), 'export const c = 1;\n');
    await writeFile(join(out, 'css/style.css'), 'body{}\n');
    await writeFile(join(out, 'data/config.json'), '{}\n');
    await writeFile(join(out, 'i18n/en.json'), '{}\n');
    await writeFile(join(out, 'index.html'), [
      '<!doctype html><html><head>',
      '<link rel="stylesheet" href="./css/style.css">',
      '<!-- build:importmap -->',
      '<!-- build:modulepreload -->',
      '<script type="module" src="./js/main.js"></script>',
      '</head><body></body></html>',
    ].join('\n'));

    assert.deepEqual(await staticGraph(out), ['js/main.js', 'js/ui/map.js', 'js/core/codec.js']);
    const res = await injectImportMap({ out, log: () => {} });
    const html = await readFile(join(out, 'index.html'), 'utf8');
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)[1]);
    assert.deepEqual(Object.keys(map.imports).sort(), ['./js/core/codec.js', './js/main.js', './js/ui/map.js', './js/ui/panel.js']);
    for (const [k, v] of Object.entries(map.imports)) assert.match(v, new RegExp(`^${k.replace(/\./g, '\\.')}\\?v=[0-9a-f]{8}$`));
    assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'), 'import map 在第一個 module script 之前');
    assert.ok(html.indexOf('type="importmap"') < html.indexOf('modulepreload'));
    assert.match(html, /<link rel="modulepreload" href="\.\/js\/ui\/map\.js\?v=[0-9a-f]{8}">/);
    assert.match(html, /<link rel="modulepreload" href="\.\/js\/core\/codec\.js\?v=[0-9a-f]{8}">/);
    assert.ok(!/modulepreload" href="\.\/js\/ui\/panel\.js/.test(html), '動態 import 不預載');
    assert.match(html, /href="\.\/css\/style\.css\?v=[0-9a-f]{8}"/);
    assert.match(html, /src="\.\/js\/main\.js\?v=[0-9a-f]{8}"/);
    assert.ok(!html.includes('build:'));
    const info = JSON.parse(/<script type="application\/json" id="build-info">(.*?)<\/script>/s.exec(html)[1]);
    assert.deepEqual(Object.keys(info.files).sort(), ['data/config.json', 'i18n/en.json']);
    assert.ok(res.firstPaintGzip > 0);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test('injectImportMap：標記順序錯誤時失敗', async () => {
  const out = await mkdtemp(join(tmpdir(), 'europa-im-'));
  try {
    await mkdir(join(out, 'js'), { recursive: true });
    await writeFile(join(out, 'js/main.js'), '');
    await writeFile(join(out, 'index.html'), '<script type="module" src="./js/main.js"></script>\n<!-- build:importmap -->\n<!-- build:modulepreload -->');
    await assert.rejects(injectImportMap({ out }), /之前/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
