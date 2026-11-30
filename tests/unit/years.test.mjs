import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addYears, yearsBetween, fixZero, clampYear, parseYear, formatYear, eraOf, toAstro, fromAstro, ERAS } from '../../site/js/core/years.js';

test('天文紀年互換：沒有 0 年', () => {
  assert.equal(toAstro(-1), 0);
  assert.equal(toAstro(1), 1);
  assert.equal(fromAstro(0), -1);
  assert.equal(fromAstro(-508), -509);
  for (const y of [-509, -2, -1, 1, 2, 1815]) assert.equal(fromAstro(toAstro(y)), y);
});

test('addYears 跨過 0 年時算對', () => {
  assert.equal(addYears(-1, 1), 1);
  assert.equal(addYears(1, -1), -1);
  assert.equal(addYears(-5, 10), 6);
  assert.equal(addYears(5, -10), -6);
  assert.equal(addYears(-509, 509), 1);
  assert.equal(addYears(-509, 984), 476);
  assert.equal(addYears(1815, 0), 1815);
  assert.equal(addYears(-44, -100), -144);
  assert.equal(addYears(0, 1), 2, '0 先修正為 1');
});

test('yearsBetween 扣除 0 年', () => {
  assert.equal(yearsBetween(-1, 1), 1);
  assert.equal(yearsBetween(-509, 476), 984);
  assert.equal(yearsBetween(1492, 1789), 297);
});

test('fixZero 依方向修正', () => {
  assert.equal(fixZero(0), 1);
  assert.equal(fixZero(0, 1), 1);
  assert.equal(fixZero(0, -1), -1);
  assert.equal(fixZero(-3, -1), -3);
});

test('clampYear 夾到範圍並修正 0 年', () => {
  assert.equal(clampYear(-1000, -509, 2026), -509);
  assert.equal(clampYear(3000, -509, 2026), 2026);
  assert.equal(clampYear(0, -509, 2026), 1);
  assert.equal(clampYear(0, -509, 2026, -1), -1);
  assert.equal(clampYear(1815.4, -509, 2026), 1815);
  assert.equal(clampYear(NaN, -509, 2026), -509);
});

test('parseYear 支援協議列出的所有寫法', () => {
  const cases = {
    '-509': -509, '509bc': -509, '509bce': -509, '509BC': -509, '509 BCE': -509, '509 B.C.': -509,
    '前509': -509, '西元前509': -509, '西元前509年': -509, '公元前509': -509, '西元前 509 年': -509,
    '1815': 1815, '+1815': 1815, '1815年': 1815, '西元1815年': 1815, '1815ad': 1815, '1815 CE': 1815,
    '０': 0, '0': 0, '-1': -1, '１８１５': 1815, ' 476 ': 476,
  };
  for (const [s, v] of Object.entries(cases)) assert.equal(parseYear(s), v, s);
  for (const bad of ['', 'abc', '15.5', '1815-06', '--5', '-509bc', '前-5', null, undefined, {}]) assert.equal(parseYear(bad), null, String(bad));
  assert.equal(parseYear(1815), 1815);
  assert.equal(parseYear(1.5), null);
});

test('formatYear 中英文格式', () => {
  assert.equal(formatYear(-509, 'zh-TW'), '西元前509年');
  assert.equal(formatYear(1815, 'zh-TW'), '1815年');
  assert.equal(formatYear(-509, 'en'), '509 BCE');
  assert.equal(formatYear(1815, 'en'), '1815');
  assert.equal(formatYear(-1), '西元前1年');
  assert.equal(formatYear(1, 'en'), '1');
});

test('時代分段', () => {
  assert.deepEqual(ERAS.map((e) => [e.key, e.start, e.end]), [
    ['classical', -509, 476], ['medieval', 476, 1492], ['early-modern', 1492, 1789], ['modern', 1789, 2026],
  ]);
  assert.equal(eraOf(-509), 'classical');
  assert.equal(eraOf(475), 'classical');
  assert.equal(eraOf(476), 'medieval');
  assert.equal(eraOf(1491), 'medieval');
  assert.equal(eraOf(1492), 'early-modern');
  assert.equal(eraOf(1789), 'modern');
  assert.equal(eraOf(2026), 'modern');
});
