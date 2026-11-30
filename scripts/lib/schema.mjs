// 實體、著作、查核檔的結構驗證（手寫規則，不依賴 JSON Schema 函式庫）。
// 規格見 .claude/skills/content-pipeline/SKILL.md 與 docs/PLAN.md §4。
import { ID_RE } from '../../site/js/core/markup.js';
import { ENTITY_TYPES, EVENTLIKE } from './data.mjs';

const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isYear = (v) => Number.isInteger(v) && v !== 0 && v >= -3000 && v <= 2100;
const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const isCoord = (c) => Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n)) && c[0] >= -40 && c[0] <= 70 && c[1] >= 10 && c[1] <= 80;
const isLangText = (o, required = true) => o && typeof o === 'object' && (!required || isStr(o.zh));

const TOP_KEYS = new Set(['id', 'type', 'status', 'name', 'aliases', 'wikidata', 'wikidata_override', 'time', 'geo', 'summary', 'related', 'tags', 'detail', 'sources', 'provenance', 'redirect', 'unverified_note']);
const STATUS = new Set(['stub', 'draft', 'ready']);
const NEEDS_TIME = new Set(['person', 'event', 'battle', 'treaty', 'polity']);
const NEEDS_SOURCES = new Set(['person', 'event', 'battle', 'treaty', 'concept']);
const PLACE_STATUS = new Set(['capital', 'city', 'town', 'port', 'fortress', 'ruin']);
const ROUTE_KIND = new Set(['march', 'naval', 'retreat', 'pursuit']);
const CONCEPT_CAT = new Set(['politics', 'religion', 'economy', 'military', 'society', 'culture', 'law']);
export const WORK_KIND = new Set(['primary', 'secondary', 'reference', 'dataset']);
export const WORK_ACCESS = new Set(['open', 'preview', 'closed']);
export const CHECK_STATUS = new Set(['verified', 'unverified', 'failed']);
export const CHECK_METHOD = new Set(['fulltext', 'preview', 'catalog']);

function checkDate(d, path, E) {
  if (d === undefined) return;
  if (!d || typeof d !== 'object') return E(`${path} 必須是 {y,m,d,calendar}`);
  if (!isYear(d.y)) E(`${path}.y 必須是非 0 整數年份（歷史紀年）`);
  if (d.m !== undefined && !(Number.isInteger(d.m) && d.m >= 1 && d.m <= 12)) E(`${path}.m 必須是 1–12`);
  if (d.d !== undefined && !(Number.isInteger(d.d) && d.d >= 1 && d.d <= 31)) E(`${path}.d 必須是 1–31`);
  if (!['julian', 'gregorian'].includes(d.calendar)) E(`${path}.calendar 必須是 julian 或 gregorian`);
}

function checkTime(t, path, E) {
  if (!t || typeof t !== 'object') return E(`${path} 必須是物件`);
  if (!isYear(t.start)) E(`${path}.start 必須是非 0 整數年份（西元前用負數）`);
  if (t.end !== undefined && t.end !== null) {
    if (!isYear(t.end)) E(`${path}.end 必須是非 0 整數年份`);
    else if (isYear(t.start) && t.end < t.start) E(`${path}.end 早於 start`);
  }
  checkDate(t.date, `${path}.date`, E);
  checkDate(t.end_date, `${path}.end_date`, E);
  if (t.date && isYear(t.start) && t.date.y !== t.start) E(`${path}.date.y 與 start 不一致`);
}

function checkSources(list, path, E, W, needed) {
  if (list === undefined) { if (needed) E(`${path} 缺少出處（至少一筆）`); return; }
  if (!Array.isArray(list)) return E(`${path} 必須是陣列`);
  if (needed && list.length === 0) E(`${path} 至少要有一筆出處`);
  const ids = new Set();
  for (const [i, s] of list.entries()) {
    const p = `${path}[${i}]`;
    if (!s || typeof s !== 'object') { E(`${p} 必須是物件`); continue; }
    if (!isStr(s.id)) E(`${p}.id 必填（例如 "s1"）`);
    else if (ids.has(s.id)) E(`${p}.id「${s.id}」重複`);
    else ids.add(s.id);
    if (!isStr(s.work)) E(`${p}.work 必填`);
    if (!isStr(s.loc)) E(`${p}.loc 必填（章節或頁碼）`);
    if (!isStr(s.claim)) E(`${p}.claim 必填（這筆出處支持的主張）`);
    if (s.evidence !== undefined) {
      if (!s.evidence || !/^https?:\/\//.test(s.evidence.url ?? '')) E(`${p}.evidence.url 必須是 http(s) 網址`);
      const q = String(s.evidence?.quote ?? '');
      const words = q.trim().split(/\s+/).filter(Boolean).length;
      const cjk = (q.match(/[㐀-鿿]/g) ?? []).length;
      if (!q.trim()) W(`${p}.evidence.quote 是空的`);
      else if (words > 25 && cjk < 10) E(`${p}.evidence.quote 超過 25 個英文詞`);
      else if (cjk > 25) E(`${p}.evidence.quote 超過 25 個中文字`);
    }
    for (const k of Object.keys(s)) if (!['id', 'work', 'loc', 'claim', 'evidence', 'note'].includes(k)) W(`${p} 有未知欄位「${k}」`);
  }
}

/**
 * 驗證一個實體。
 * @returns {{errors:string[], warnings:string[]}}
 */
export function validateEntity(rec, { strict = false } = {}) {
  const e = rec.json;
  const errors = [];
  const warnings = [];
  const E = (m) => errors.push(m);
  const W = (m) => warnings.push(m);
  if (!e || typeof e !== 'object') return { errors: ['不是 JSON 物件'], warnings };

  if (!ID_RE.test(e.id ?? '')) E(`id「${e.id}」必須是 kebab-case ASCII`);
  if (e.id !== rec.idFromFile) E(`id「${e.id}」必須等於檔名「${rec.idFromFile}」`);
  if (!ENTITY_TYPES.includes(e.type)) E(`type「${e.type}」不合法`);
  else if (e.type !== rec.dirType) E(`type「${e.type}」與所在目錄「${rec.dirType}」不一致`);
  if (!STATUS.has(e.status)) E(`status 必須是 stub|draft|ready`);
  if (!isStr(e.name?.zh)) E('name.zh 必填');
  if (!isStr(e.name?.en)) E('name.en 必填');
  if (e.name?.orig !== undefined) {
    if (!Array.isArray(e.name.orig)) E('name.orig 必須是 [{lang,text}] 陣列');
    else e.name.orig.forEach((o, i) => { if (!isStr(o?.lang) || !isStr(o?.text)) E(`name.orig[${i}] 需要 lang 與 text`); });
  }
  if (e.aliases !== undefined) {
    for (const k of Object.keys(e.aliases)) if (!Array.isArray(e.aliases[k])) E(`aliases.${k} 必須是陣列`);
  }
  if (!isStr(e.provenance?.authored_by)) E('provenance.authored_by 必填');
  if (e.wikidata !== undefined && e.wikidata !== null && !/^Q[1-9]\d*$/.test(e.wikidata)) E(`wikidata「${e.wikidata}」格式錯誤`);
  for (const k of Object.keys(e)) if (!TOP_KEYS.has(k)) W(`未知的頂層欄位「${k}」`);
  if (e.redirect !== undefined) { if (!ID_RE.test(e.redirect)) E('redirect 必須是實體 id'); return { errors, warnings }; }

  const ready = e.status === 'ready';
  const draftish = e.status !== 'stub';
  if (strict && e.status === 'stub') E('嚴格模式不允許 stub：請補成 ready 或刪除');
  if (strict && e.status === 'draft') E('嚴格模式不允許 draft：請完成後改為 ready');

  if (e.time !== undefined) checkTime(e.time, 'time', E);
  else if (ready && NEEDS_TIME.has(e.type)) E(`${e.type} 必須有 time`);
  if (e.geo !== undefined) {
    if (!isCoord(e.geo?.coord)) E('geo.coord 必須是 [經度, 緯度]');
  } else if (ready && ['battle', 'place'].includes(e.type)) E(`${e.type} 必須有 geo.coord`);

  if (ready && !isStr(e.summary?.zh)) E('summary.zh 必填');
  if (draftish && e.related !== undefined && !Array.isArray(e.related)) E('related 必須是陣列');
  checkSources(e.sources, 'sources', E, W, ready && NEEDS_SOURCES.has(e.type));

  const d = e.detail ?? {};
  if (e.detail !== undefined && (typeof e.detail !== 'object' || Array.isArray(e.detail))) E('detail 必須是物件');

  if (EVENTLIKE.has(e.type) && draftish) {
    if (ready && !['major', 'minor'].includes(d.level)) E('detail.level 必須是 major 或 minor');
    const L = d.lesson;
    if (!L) { if (ready) E('事件類實體必須有補課區塊 detail.lesson'); }
    else {
      if (!Array.isArray(L.prereq) || (ready && L.prereq.length === 0)) E('detail.lesson.prereq 至少要有 1 個先修項目');
      else L.prereq.forEach((p, i) => { if (!ID_RE.test(p?.id ?? '')) E(`detail.lesson.prereq[${i}].id 不合法`); if (!isLangText(p?.why)) E(`detail.lesson.prereq[${i}].why.zh 必填`); });
      if (ready && !isLangText(L.background)) E('detail.lesson.background.zh 必填（前因）');
      if (ready && !isLangText(L.consequences)) E('detail.lesson.consequences.zh 必填（後果）');
      if (!Array.isArray(L.key_people) || (ready && L.key_people.length === 0)) E('detail.lesson.key_people 至少要有 1 人');
    }
    if (e.type === 'battle' && ready) {
      if (!Array.isArray(d.sides) || d.sides.length < 2) E('battle 的 detail.sides 至少要有兩方');
      const keys = new Set();
      for (const [i, s] of (d.sides ?? []).entries()) {
        if (!isStr(s?.key)) E(`detail.sides[${i}].key 必填`); else keys.add(s.key);
        if (!isLangText(s?.label)) E(`detail.sides[${i}].label.zh 必填`);
        if (!Array.isArray(s?.polities)) E(`detail.sides[${i}].polities 必須是陣列`);
        if (!Array.isArray(s?.commanders)) E(`detail.sides[${i}].commanders 必須是陣列`);
        if (s?.color !== undefined && !isHex(s.color)) E(`detail.sides[${i}].color 必須是 #rrggbb`);
      }
      for (const [i, r] of (d.routes ?? []).entries()) {
        if (!keys.has(r?.side)) E(`detail.routes[${i}].side「${r?.side}」不在 sides 中`);
        if (!ROUTE_KIND.has(r?.kind)) E(`detail.routes[${i}].kind 必須是 march|naval|retreat|pursuit`);
        if (!Array.isArray(r?.path) || r.path.length < 2 || !r.path.every(isCoord)) E(`detail.routes[${i}].path 至少要有 2 個合法座標`);
        else if (r.path.length > 12) W(`detail.routes[${i}].path 超過 12 個點（只畫戰略層級）`);
        for (const [j, p] of (r?.prongs ?? []).entries()) if (!Array.isArray(p) || p.length < 2 || !p.every(isCoord)) E(`detail.routes[${i}].prongs[${j}] 座標不合法`);
      }
      if (!isLangText(d.outcome)) E('battle 必須有 detail.outcome.zh');
    }
    if (e.type === 'treaty' && ready) {
      if (!Array.isArray(d.parties) || d.parties.length < 2) E('treaty 的 detail.parties 至少要有兩方');
      if (!isLangText(d.terms)) E('treaty 必須有 detail.terms.zh');
    }
  }

  if (e.type === 'person' && d.journey !== undefined) {
    const j = d.journey;
    if (!isLangText(j?.title)) E('detail.journey.title.zh 必填');
    if (j?.color !== undefined && !isHex(j.color)) E('detail.journey.color 必須是 #rrggbb');
    if (!Array.isArray(j?.stops) || j.stops.length < 2) E('detail.journey.stops 至少要有 2 站');
    let prev = -Infinity;
    for (const [i, s] of (j?.stops ?? []).entries()) {
      const p = `detail.journey.stops[${i}]`;
      if (!s?.time) E(`${p}.time 必填`); else { checkTime(s.time, `${p}.time`, E); if (s.time.start < prev) E(`${p} 的年份早於前一站（站點須依時間排序）`); prev = s.time.start ?? prev; }
      if (!isCoord(s?.coord)) E(`${p}.coord 必須是 [經度, 緯度]`);
      if (!isLangText(s?.title)) E(`${p}.title.zh 必填`);
      if (!isLangText(s?.desc)) E(`${p}.desc.zh 必填`);
      for (const [k, v] of (s?.via ?? []).entries()) if (!isCoord(v)) E(`${p}.via[${k}] 座標不合法`);
      checkSources(s?.sources, `${p}.sources`, E, W, ready);
    }
  }
  if (e.type === 'person' && d.roles !== undefined && !Array.isArray(d.roles)) E('detail.roles 必須是陣列');

  if (e.type === 'place' && d.genealogy !== undefined) {
    if (!Array.isArray(d.genealogy)) E('detail.genealogy 必須是陣列');
    let prevTo = null;
    for (const [i, g] of (d.genealogy ?? []).entries()) {
      const p = `detail.genealogy[${i}]`;
      if (!isYear(g?.from)) E(`${p}.from 必須是非 0 整數年份`);
      if (g?.to !== undefined && g.to !== null && !isYear(g.to)) E(`${p}.to 必須是非 0 整數年份或 null`);
      if (isYear(g?.from) && isYear(g?.to) && g.to < g.from) E(`${p}.to 早於 from`);
      if (prevTo !== null && isYear(g?.from) && g.from < prevTo) E(`${p} 與前一筆時段重疊`);
      prevTo = g?.to ?? null;
      if (!isStr(g?.name_zh)) E(`${p}.name_zh 必填`);
      if (!isStr(g?.name_orig)) E(`${p}.name_orig 必填`);
      if (!isStr(g?.lang)) E(`${p}.lang 必填`);
      if (!PLACE_STATUS.has(g?.status)) E(`${p}.status 必須是 ${[...PLACE_STATUS].join('|')}`);
      if (!isLangText(g?.note)) E(`${p}.note.zh 必填`);
      checkSources(g?.sources, `${p}.sources`, E, W, ready);
    }
  }

  if (e.type === 'polity') {
    if (d.tint !== undefined && !isHex(d.tint)) E('detail.tint 必須是 #rrggbb');
    for (const [i, c] of (d.capitals ?? []).entries()) if (!ID_RE.test(c?.place ?? '')) E(`detail.capitals[${i}].place 必須是地點 id`);
  }

  if (e.type === 'concept' && ready) {
    if (!CONCEPT_CAT.has(d.category)) E(`detail.category 必須是 ${[...CONCEPT_CAT].join('|')}`);
    if (!isLangText(d.body)) E('concept 必須有 detail.body.zh');
  }
  return { errors, warnings };
}

export function validateWork(rec) {
  const w = rec.json, errors = [], warnings = [];
  const id = rec.file.replace(/\.json$/, '');
  if (w?.id !== id) errors.push(`id 必須等於檔名「${id}」`);
  if (!ID_RE.test(w?.id ?? '')) errors.push('id 必須是 kebab-case ASCII');
  if (!WORK_KIND.has(w?.kind)) errors.push(`kind 必須是 ${[...WORK_KIND].join('|')}`);
  if (!isStr(w?.title)) errors.push('title 必填');
  if (!WORK_ACCESS.has(w?.access)) errors.push(`access 必須是 ${[...WORK_ACCESS].join('|')}`);
  if (w?.url !== undefined && !/^https?:\/\//.test(w.url)) errors.push('url 必須是 http(s) 網址');
  if (w?.kind === 'secondary' && !w.isbn && !w.url) warnings.push('現代著作建議填 isbn');
  return { errors, warnings };
}
