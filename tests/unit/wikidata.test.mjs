import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOne, labelMatches } from '../../scripts/wikidata/check.mjs';
import { wikiUrl, parseWdTime } from '../../scripts/wikidata/lib.mjs';

const napoleonWd = { label_en: 'Napoleon', aliases_en: ['Napoleon Bonaparte', 'Napoleon I'], enwiki: 'Napoleon', zhwiki: '拿破仑一世', p31: ['Q5'], P569: { y: 1769, precision: 11 }, P570: { y: 1821, precision: 11 } };

test('標籤比對：去除變音符號、token 包含', () => {
  assert.ok(labelMatches({ name: { en: 'Napoleon' } }, napoleonWd));
  assert.ok(labelMatches({ name: { en: 'Charles V, Holy Roman Emperor' } }, { label_en: 'Charles V', aliases_en: [] }));
  assert.ok(labelMatches({ name: { en: 'Kraków' } }, { label_en: 'Krakow', aliases_en: [] }));
  assert.ok(!labelMatches({ name: { en: 'Battle of Cannae' } }, { label_en: 'Battle of Waterloo', aliases_en: [] }));
});

test('人物：生卒年相符無問題；錯配到別人時兩項不符', () => {
  assert.deepEqual(checkOne({ type: 'person', name: { en: 'Napoleon' }, time: { start: 1769, end: 1821 } }, napoleonWd).issues, []);
  const r = checkOne({ type: 'person', name: { en: 'Charlemagne' }, time: { start: 748, end: 814 } }, napoleonWd);
  assert.ok(r.issues.length >= 2);
});

test('人物的 P31 不是 Q5 → 硬錯誤', () => {
  assert.ok(checkOne({ type: 'person', name: { en: 'Napoleon' }, time: { start: 1769, end: 1821 } }, { ...napoleonWd, p31: ['Q11424'] }).hard);
});

test('戰役：座標超過 50 km 會被抓到', () => {
  const r = checkOne({ type: 'battle', name: { en: 'Battle of Waterloo' }, time: { start: 1815 }, geo: { coord: [2.35, 48.85] } }, { label_en: 'Battle of Waterloo', p31: ['Q178561'], P585: { y: 1815, precision: 11 }, P625: [4.41, 50.68] });
  assert.ok(r.issues.some((m) => m.includes('座標')));
});

test('維基網址：zhwiki 優先，以 /zh-tw/ 顯示；沒有中文則退回英文', () => {
  assert.equal(wikiUrl(napoleonWd).url, 'https://zh.wikipedia.org/zh-tw/%E6%8B%BF%E7%A0%B4%E4%BB%91%E4%B8%80%E4%B8%96');
  assert.equal(wikiUrl({ enwiki: 'Peace of Westphalia' }).url, 'https://en.wikipedia.org/wiki/Peace_of_Westphalia');
  assert.equal(wikiUrl({}), null);
});

test('Wikidata 時間：西元前年份', () => {
  assert.deepEqual(parseWdTime({ time: '-0216-08-02T00:00:00Z', precision: 11 }), { y: -216, precision: 11 });
});
