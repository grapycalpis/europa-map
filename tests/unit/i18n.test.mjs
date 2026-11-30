import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDictionary, t, normalizeLang, htmlLang, getLang } from '../../site/js/core/i18n.js';

const load = (l) => JSON.parse(readFileSync(new URL(`../../site/i18n/${l}.json`, import.meta.url), 'utf8'));

test('兩份字典的 key 完全相同', () => {
  const zh = Object.keys(load('zh-TW')).sort();
  const en = Object.keys(load('en')).sort();
  assert.deepEqual(zh, en);
});

test('中文字典用全形標點，不含常見中國大陸用語', () => {
  const zh = load('zh-TW');
  for (const [k, v] of Object.entries(zh)) {
    if (/^[\x00-\x7f]*$/.test(v)) continue; // 純英文字串（例如副標、EN 按鈕）略過
    assert.ok(!/[,;:?!](?![\d])/.test(v.replace(/\{\w+\}/g, '')), `${k} 含半形標點：${v}`);
    assert.ok(!/(信息|視頻|默認|奧斯曼|意大利|鼠標|界面)/.test(v), `${k} 含中國大陸用語：${v}`);
  }
});

test('t() 代入變數並退回備援', () => {
  setDictionary('en', { a: 'Hello {name}' }, { b: '備援' });
  assert.equal(getLang(), 'en');
  assert.equal(t('a', { name: 'Rome' }), 'Hello Rome');
  assert.equal(t('b'), '備援');
  assert.equal(t('missing'), 'missing');
  assert.equal(t('a', {}), 'Hello {name}');
});

test('normalizeLang 與 htmlLang', () => {
  assert.equal(normalizeLang('TW'), 'zh-TW');
  assert.equal(normalizeLang('en'), 'en');
  assert.equal(normalizeLang('ja'), null);
  assert.equal(htmlLang('zh-TW'), 'zh-Hant-TW');
  assert.equal(htmlLang('en'), 'en');
});
