import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseState, serializeState, canonicalize, panelOf, withPanel, hasProtocolParams, emptyState } from '../../site/js/core/url.js';

const parse = (s) => {
  const warnings = [];
  const state = parseState(s, { start: -509, end: 2026, warn: (m) => warnings.push(m) });
  return { state, warnings };
};

test('協議 §7 範例：?year=1815&place=vienna', () => {
  const { state, warnings } = parse('?year=1815&place=vienna');
  assert.equal(state.year, 1815);
  assert.equal(state.place, 'vienna');
  assert.deepEqual(panelOf(state), { kind: 'place', id: 'vienna' });
  assert.equal(warnings.length, 0);
});

test('協議 §7 範例：?event=battle-of-waterloo', () => {
  const { state } = parse('?event=battle-of-waterloo');
  assert.equal(state.event, 'battle-of-waterloo');
  assert.equal(state.year, null, '沒給 year，由面板決定');
});

test('協議 §7 範例：?person=napoleon&stop=3', () => {
  const { state } = parse('?person=napoleon&stop=3');
  assert.equal(state.person, 'napoleon');
  assert.equal(state.stop, 3);
});

test('協議 §7 範例：?entity=feudalism', () => {
  const { state } = parse('?entity=feudalism');
  assert.deepEqual(panelOf(state), { kind: 'entity', id: 'feudalism' });
});

test('協議 §7 範例：?entity=holy-roman-empire&layers=members', () => {
  const { state } = parse('?entity=holy-roman-empire&layers=members');
  assert.equal(state.entity, 'holy-roman-empire');
  assert.deepEqual(state.layers, ['members']);
});

test('協議 §7 範例：?year=-216&center=16.13,41.31&zoom=5&lang=en', () => {
  const { state } = parse('?year=-216&center=16.13,41.31&zoom=5&lang=en');
  assert.equal(state.year, -216);
  assert.deepEqual(state.center, [16.13, 41.31]);
  assert.equal(state.zoom, 5);
  assert.equal(state.lang, 'en');
});

test('§7 範例全部序列化往返一致', () => {
  for (const s of [
    '?year=1815&place=vienna',
    '?event=battle-of-waterloo',
    '?person=napoleon&stop=3',
    '?entity=feudalism',
    '?entity=holy-roman-empire&layers=members',
    '?year=-216&center=16.13,41.31&zoom=5&lang=en',
  ]) {
    assert.equal(serializeState(parse(s).state), s);
  }
});

test('year 的各種寫法與 0 年、範圍', () => {
  for (const [q, v] of [['-509', -509], ['509bc', -509], ['509bce', -509], ['前509', -509], ['西元前509', -509], ['1815', 1815]]) {
    assert.equal(parse(`?year=${encodeURIComponent(q)}`).state.year, v, q);
  }
  assert.equal(parse('?year=0').state.year, 1, '第一次載入沒有方向，0 改成 1');
  assert.equal(parse('?year=-3000').state.year, -509);
  assert.equal(parse('?year=9999').state.year, 2026);
  const bad = parse('?year=abc');
  assert.equal(bad.state.year, null);
  assert.equal(bad.warnings.length, 1);
});

test('lang 的各種寫法', () => {
  for (const v of ['zh-tw', 'ZH-TW', 'zh-hant', 'tw', 'hant', 'zh', 'Zh-Hant']) assert.equal(parse(`?lang=${v}`).state.lang, 'zh-TW', v);
  assert.equal(parse('?lang=EN').state.lang, 'en');
  const bad = parse('?lang=fr');
  assert.equal(bad.state.lang, null);
  assert.equal(bad.warnings.length, 1);
});

test('面板優先順序：event > person > place > entity', () => {
  let s = parse('?entity=a&place=b&person=c&event=d').state;
  assert.deepEqual(panelOf(s), { kind: 'event', id: 'd' });
  assert.equal(s.person, null);
  assert.equal(s.place, null);
  assert.equal(s.entity, null);
  s = parse('?entity=a&place=b&person=c').state;
  assert.deepEqual(panelOf(s), { kind: 'person', id: 'c' });
  s = parse('?entity=a&place=b').state;
  assert.deepEqual(panelOf(s), { kind: 'place', id: 'b' });
  s = parse('?event=waterloo&year=1700').state;
  assert.equal(s.year, 1700, '明確給的 year 為準');
});

test('非法值忽略並發出 warn', () => {
  const { state, warnings } = parse('?event=Bad%20Id&person=napoleon&stop=x&zoom=abc&center=200,10&layers=members,bogus&quiz=nope');
  assert.equal(state.event, null);
  assert.equal(state.person, 'napoleon', '高優先的參數非法時，往下一個');
  assert.equal(state.stop, null);
  assert.equal(state.zoom, null);
  assert.equal(state.center, null);
  assert.deepEqual(state.layers, ['members']);
  assert.equal(state.quiz, null);
  assert.equal(warnings.length, 6);
});

test('stop 只搭配 person', () => {
  const { state, warnings } = parse('?event=x&stop=2');
  assert.equal(state.stop, null);
  assert.equal(warnings.length, 1);
});

test('zoom 夾到 1–8；center 格式', () => {
  assert.equal(parse('?zoom=20').state.zoom, 8);
  assert.equal(parse('?zoom=0.1').state.zoom, 1);
  assert.equal(parse('?center=16.1').state.center, null);
  assert.deepEqual(parse('?center=-3.7,40.4').state.center, [-3.7, 40.4]);
});

test('一次性參數 q、quiz', () => {
  const { state } = parse('?q=%E6%8B%BF%E7%A0%B4%E5%B4%99&quiz=locate');
  assert.equal(state.q, '拿破崙');
  assert.equal(state.quiz, 'locate');
  assert.equal(serializeState(state), '?quiz=locate&q=%E6%8B%BF%E7%A0%B4%E5%B4%99');
});

test('serializeState：標準順序、預設語言省略、只輸出一個面板', () => {
  const s = { ...emptyState(), year: 1815, event: 'a', person: 'b', stop: 2, layers: ['terrain-off', 'members'], center: [16.1234, 48.2], zoom: 3.456, lang: 'zh-TW' };
  assert.equal(serializeState(s), '?year=1815&event=a&layers=members,terrain-off&center=16.12,48.2&zoom=3.46');
  assert.equal(serializeState(emptyState()), '');
  assert.equal(serializeState({ ...emptyState(), year: 0 }), '', '不輸出 0 年');
});

test('序列化往返：parse(serialize(s)) 等於 s', () => {
  const states = [
    { ...emptyState(), year: -44, person: 'julius-caesar', stop: 0, lang: 'en' },
    { ...emptyState(), year: 1648, entity: 'holy-roman-empire', layers: ['members', 'rivers-off'] },
    { ...emptyState(), place: 'vienna', year: 1683, center: [16.37, 48.21], zoom: 6 },
    { ...emptyState(), year: 2026, q: 'a b&c' },
  ];
  for (const s of states) assert.deepEqual(parse(serializeState(s)).state, s);
});

test('canonicalize：?entity= 依類型改寫', () => {
  const s = parse('?entity=battle-of-waterloo').state;
  const c = canonicalize(s, 'battle');
  assert.equal(serializeState(c), '?event=battle-of-waterloo');
  assert.equal(serializeState(canonicalize(parse('?entity=napoleon').state, 'person')), '?person=napoleon');
  assert.equal(serializeState(canonicalize(parse('?entity=peace-of-westphalia').state, 'treaty')), '?event=peace-of-westphalia');
  assert.equal(serializeState(canonicalize(parse('?entity=vienna').state, 'place', { currentYear: 1815 })), '?year=1815&place=vienna', '地點補上 year');
  assert.equal(serializeState(canonicalize(parse('?year=1683&entity=vienna').state, 'place', { currentYear: 1815 })), '?year=1683&place=vienna', '地點保留 year');
  const p = parse('?entity=feudalism&lang=en').state;
  assert.equal(canonicalize(p, 'concept'), p, 'concept 保持 entity');
  assert.equal(canonicalize(p, 'polity'), p);
  assert.equal(canonicalize(p, null), p, '類型未知時原樣回傳');
  const keep = canonicalize(parse('?entity=x&layers=members&zoom=3&lang=en').state, 'event');
  assert.equal(serializeState(keep), '?event=x&layers=members&zoom=3&lang=en', '其他參數保留');
});

test('withPanel 與 hasProtocolParams', () => {
  const s = withPanel({ ...emptyState(), event: 'a', year: 5 }, { kind: 'person', id: 'p' }, 4);
  assert.equal(s.event, null);
  assert.equal(s.person, 'p');
  assert.equal(s.stop, 4);
  assert.equal(withPanel(s, null).person, null);
  assert.ok(hasProtocolParams('?entity=x'));
  assert.ok(hasProtocolParams('?year=1'));
  assert.ok(!hasProtocolParams('?utm_source=x'));
  assert.ok(!hasProtocolParams(''));
});
