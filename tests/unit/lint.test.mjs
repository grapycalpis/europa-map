// lint 規則的回歸測試：在暫存目錄建立最小資料，確認各規則抓得到錯誤
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, cp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadAll } from '../../scripts/lib/data.mjs';
import * as schema from '../../scripts/lint/schema.mjs';
import * as markup from '../../scripts/lint/markup.mjs';
import * as zhtw from '../../scripts/lint/zh-tw.mjs';
import * as summary from '../../scripts/lint/summary-length.mjs';
import * as dag from '../../scripts/lint/prereq-dag.mjs';
import * as wiki from '../../scripts/lint/wiki-url.mjs';
import * as sources from '../../scripts/audit/sources.mjs';

async function fixture(entities, extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'europa-lint-'));
  for (const e of entities) {
    await mkdir(join(root, 'data/entities', e.type), { recursive: true });
    await writeFile(join(root, 'data/entities', e.type, `${e.id}.json`), JSON.stringify(e));
  }
  await mkdir(join(root, 'data/glossary'), { recursive: true });
  await cp(new URL('../../data/glossary/mainland-terms.json', import.meta.url), join(root, 'data/glossary/mainland-terms.json'));
  for (const [rel, obj] of Object.entries(extra)) {
    await mkdir(join(root, rel, '..'), { recursive: true });
    await writeFile(join(root, rel), typeof obj === 'string' ? obj : JSON.stringify(obj));
  }
  return { root, data: await loadAll(root) };
}

const base = (o) => ({ status: 'ready', name: { zh: '測試', en: 'Test' }, provenance: { authored_by: 'historian-classical' }, summary: { zh: '這是一段足夠長的測試用摘要文字，用來通過最短長度的提醒。' }, ...o });
const src = [{ id: 's1', work: 'livy', loc: '22.47', claim: '日期' }];

test('schema：沒有 0 年、id 必須等於檔名、事件必須有補課區塊', async () => {
  const { root, data } = await fixture([
    base({ id: 'bad-year', type: 'person', time: { start: 0 }, sources: src }),
    base({ id: 'no-lesson', type: 'event', time: { start: -216 }, sources: src, detail: { level: 'minor' } }),
  ]);
  const { errors } = await schema.lint({ root, data, strict: false });
  assert.ok(errors.some((e) => e.includes('bad-year') && e.includes('非 0')));
  assert.ok(errors.some((e) => e.includes('no-lesson') && e.includes('補課')));
});

test('markup：未知 id 失敗；開發模式接受 stub，嚴格模式不接受', async () => {
  const ents = [
    base({ id: 'a', type: 'concept', summary: { zh: '提到[[b|乙]]與[[ghost]]。這段摘要長度足夠，不會觸發太短的提醒。' }, detail: { category: 'politics', body: { zh: '…' } }, sources: src }),
    { id: 'b', type: 'concept', status: 'stub', name: { zh: '乙', en: 'B' }, provenance: { authored_by: 'x' } },
  ];
  const { root, data } = await fixture(ents);
  const dev = await markup.lint({ root, data, strict: false });
  assert.ok(dev.errors.some((e) => e.includes('ghost')));
  assert.ok(!dev.errors.some((e) => e.includes('「b」')));
  const strict = await markup.lint({ root, data, strict: true });
  assert.ok(strict.errors.some((e) => e.includes('stub「b」')));
});

test('markup：禁止 HTML 與網址', async () => {
  const { root, data } = await fixture([base({ id: 'c', type: 'concept', summary: { zh: '請見 <b>粗體</b> 與 https://example.com 這兩種都不行，摘要長度足夠。' }, detail: { category: 'law', body: { zh: '…' } }, sources: src })]);
  const { errors } = await markup.lint({ root, data, strict: false });
  assert.ok(errors.some((e) => e.includes('HTML')));
  assert.ok(errors.some((e) => e.includes('網址')));
});

test('zh-tw：抓到簡體字與中國大陸用語，例外樣式放行「奧斯曼一世」，別名不檢查用語', async () => {
  const { root, data } = await fixture([
    base({ id: 'd', type: 'person', name: { zh: '奧斯曼一世', en: 'Osman I' }, aliases: { zh: ['奧斯曼帝國開國者'] }, time: { start: 1258 }, summary: { zh: '他建立的国家後來稱為奧斯曼帝國，在意大利也有影響力。這段摘要夠長。' }, sources: src }),
  ]);
  const { errors } = await zhtw.lint({ root, data });
  assert.ok(errors.some((e) => e.includes('簡體字「国」')));
  assert.ok(errors.some((e) => e.includes('summary.zh') && e.includes('奧斯曼')));
  assert.ok(errors.some((e) => e.includes('意大利')));
  assert.ok(!errors.some((e) => e.includes('name.zh') && e.includes('奧斯曼')));
  assert.ok(!errors.some((e) => e.includes('aliases')));
});

test('zh-tw：繁體合法字（后、里、干、台）不誤判', async () => {
  const { root, data } = await fixture([base({ id: 'e', type: 'concept', summary: { zh: '皇后在鄉里干預政事，台灣讀者都看得懂這句話的每一個字。' }, detail: { category: 'society', body: { zh: '…' } }, sources: src })]);
  const { errors } = await zhtw.lint({ root, data });
  assert.ok(!errors.some((e) => e.includes('簡體字')), errors.join('\n'));
});

test('summary-length：展開 [[id]] 後計算字數', async () => {
  const long = 'X'.repeat(118);
  const { root, data } = await fixture([
    base({ id: 'f', type: 'concept', summary: { zh: `${long}[[g]]` }, detail: { category: 'law', body: { zh: '…' } }, sources: src }),
    base({ id: 'g', type: 'concept', name: { zh: '很長的名稱', en: 'G' }, detail: { category: 'law', body: { zh: '…' } }, sources: src }),
  ]);
  const { errors } = await summary.lint({ root, data, strict: true });
  assert.ok(errors.some((e) => e.includes('f.json') && e.includes('123 字')));
});

test('prereq-dag：偵測循環', async () => {
  const lesson = (pre) => ({ level: 'minor', lesson: { prereq: [{ id: pre, why: { zh: '…' } }], background: { zh: '…' }, consequences: { zh: '…' }, key_people: ['p'] } });
  const { root, data } = await fixture([
    base({ id: 'x', type: 'event', time: { start: 1 }, detail: lesson('y'), sources: src }),
    base({ id: 'y', type: 'event', time: { start: 2 }, detail: lesson('x'), sources: src }),
  ]);
  const { errors } = await dag.lint({ root, data });
  assert.ok(errors.some((e) => e.includes('循環')));
});

test('wiki-url：data/ 中禁止手寫維基網址', async () => {
  const { root, data } = await fixture([base({ id: 'h', type: 'concept', summary: { zh: '見 zh.wikipedia.org/wiki/封建制度 這是錯誤示範，摘要長度夠。' }, detail: { category: 'law', body: { zh: '…' } }, sources: src })]);
  const { errors } = await wiki.lint({ root, data });
  assert.equal(errors.length, 1);
});

test('sources：查核者不得是作者、failed 失敗、catalog 不得 verified、帳本顯示查核者寫過實體即失敗', async () => {
  const ent = base({ id: 'k', type: 'concept', detail: { category: 'law', body: { zh: '…' } }, sources: src });
  const { root, data } = await fixture([ent], {
    'data/sources/works/livy.json': { id: 'livy', kind: 'primary', title: 'Ab Urbe Condita', access: 'open' },
    'data/checks/k.json': { entity: 'k', results: [{ source: 's1', status: 'failed', method: 'fulltext', by: 'fact-checker', at: '2026-12-01', note: 'loc 錯誤' }] },
    'data/ledger/writes.jsonl': JSON.stringify({ agent: 'fact-checker', file: 'data/entities/concept/k.json' }) + '\n',
  });
  const { loadLedger } = await import('../../scripts/lib/data.mjs');
  const ledger = await loadLedger(root);
  const { errors } = await sources.lint({ data, strict: true, ledger });
  assert.ok(errors.some((e) => e.includes('查核失敗')));
  assert.ok(errors.some((e) => e.includes('曾寫入此實體')));
});
