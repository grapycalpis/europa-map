// 疆域快照圖層：#grp-polities（level 0）與 #grp-members（level 1）。格式見 docs/snapshot-format.md。
//
// - state：半透明填色（color）＋細描邊；附庸、朝貢：宗主色相＋斜紋；culture：只畫淡色斜紋、標籤斜體。
// - 生命週期：目前年份 > polity.end 時畫暗。
// - 切換快照時的 ghost diff 借用江山時序 #grp-ghost-diff：新邊界直接換上，舊外框 2.8 s 淡出：
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

import { decodeLine, flatToPath } from '../core/codec.js';
import {
  drawOrder, resolveFill, isDependent, lifecycle, rankVisible, memberRankVisible, labelPriority, labelSize, screenSpan,
} from '../core/snapshots.js';

const NS = 'http://www.w3.org/2000/svg';
const GHOST_MS = 2800;

function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
  if (parent) parent.append(e);
  return e;
}

function ringsToPath(rings) {
  let d = '';
  for (const poly of rings || []) for (const ring of poly || []) d += flatToPath(decodeLine(ring), true);
  return d;
}

/**
 * @param {{defs:SVGDefsElement, gPolities:SVGGElement, gMembers:SVGGElement}} opts
 */
export function createPolityLayer({ defs, gPolities, gMembers }) {
  // 紋理：斜紋（culture）與附庸斜紋；大小在 settle 時換算成地圖單位，讓螢幕上的線距固定
  const patterns = ['pat-culture', 'pat-hatch'].map((id) => {
    const p = svgEl('pattern', { id, patternUnits: 'userSpaceOnUse', width: 8, height: 8, patternTransform: 'rotate(45)' }, defs);
    const r = svgEl('rect', { class: `${id}-line`, x: 0, y: 0, width: 2, height: 8 }, p);
    return { p, r, px: id === 'pat-culture' ? 6 : 5, line: id === 'pat-culture' ? 1.1 : 1.6 };
  });

  const gFill = svgEl('g', { class: 'polities-fill' }, gPolities);
  const gGhost = svgEl('g', { class: 'ghost-diff', 'aria-hidden': 'true' }, gPolities);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let snap = null;
  let byId = new Map();      // level 0
  let memberById = new Map(); // level 1
  let groups = [];
  let entries = [];          // [{ p, el, hatch, d }]
  let year = null;
  let endedKey = '';

  function render(next, { ghost = false } = {}) {
    const prevEntries = entries;
    snap = next || null;
    byId = new Map((snap?.polities || []).map((p) => [p.id, p]));
    memberById = new Map((snap?.members || []).map((p) => [p.id, p]));
    groups = snap?.groups || [];

    const frag = document.createDocumentFragment();
    entries = [];
    for (const p of drawOrder(snap?.polities)) {
      if (p.kind === 'unclaimed') continue;
      const d = ringsToPath(p.rings);
      if (!d) continue;
      const dep = isDependent(p);
      const el = svgEl('path', {
        d, class: `polity kind-${p.kind || 'state'} rel-${p.rel || 'sovereign'}${p.rank ? ` rank-${p.rank}` : ''}`, 'fill-rule': 'evenodd',
      });
      el.dataset.polity = p.id;
      el.style.setProperty('--polity-fill', resolveFill(p, byId));
      frag.append(el);
      let hatch = null;
      if (dep) {
        hatch = svgEl('path', { d, class: 'polity-hatch', 'fill-rule': 'evenodd' });
        frag.append(hatch);
      }
      entries.push({ p, el, hatch, d });
    }
    gFill.replaceChildren(frag);

    const mfrag = document.createDocumentFragment();
    for (const p of drawOrder(snap?.members)) {
      const d = ringsToPath(p.rings);
      if (!d) continue;
      const el = svgEl('path', { d, class: `member rank-${p.rank || 4}`, 'fill-rule': 'evenodd' });
      el.dataset.polity = p.id;
      el.dataset.member = '1';
      mfrag.append(el);
    }
    gMembers.replaceChildren(mfrag);

    if (ghost && prevEntries.length && !reduceMotion.matches) addGhosts(prevEntries);
    endedKey = '';
    if (year !== null) applyLifecycle(year);
  }

  /** 舊快照中消失或形狀改變的外框，畫成淡出的描邊 */
  function addGhosts(prev) {
    const nowD = new Map(entries.map((e) => [e.p.id, e.d]));
    const frag = document.createDocumentFragment();
    for (const e of prev) {
      if (e.p.kind === 'culture') continue;
      if (nowD.get(e.p.id) === e.d) continue;
      frag.append(svgEl('path', { d: e.d, class: 'ghost' }));
    }
    if (!frag.childNodes.length) return;
    const g = svgEl('g', { class: 'ghost-batch' });
    g.append(frag);
    gGhost.replaceChildren(g); // 只保留最近一批，避免連續切換時堆積
    setTimeout(() => g.remove(), GHOST_MS + 100);
  }

  function clearGhosts() { gGhost.replaceChildren(); }

  /** 依年份把已滅亡的政權畫暗；回傳是否有變動（決定要不要重排標籤） */
  function applyLifecycle(y) {
    year = y;
    const ended = [];
    for (const e of entries) {
      const on = lifecycle(e.p, y).ended;
      if (on) ended.push(e.p.id);
      if (e.el.classList.contains('is-ended') !== on) {
        e.el.classList.toggle('is-ended', on);
        e.hatch?.classList.toggle('is-ended', on);
      }
    }
    const key = ended.join(',');
    const changed = key !== endedKey;
    endedKey = key;
    return changed;
  }

  function updatePatterns(k) {
    for (const { p, r, px, line } of patterns) {
      const s = (px * k).toFixed(3);
      p.setAttribute('width', s);
      p.setAttribute('height', s);
      r.setAttribute('width', (line * k).toFixed(3));
      r.setAttribute('height', s);
    }
  }

  /** 標籤候選（給 map 的 addLabelSource） */
  function labelCands({ k, zl, lang, members }) {
    if (!snap) return [];
    const en = lang === 'en';
    const langTag = en ? 'en' : 'zh-Hant-TW';
    const out = [];
    const groupHidden = new Set();
    const push = (p, extra) => {
      if (!Array.isArray(p.label)) return;
      const text = en ? p.en || p.zh : p.zh || p.en;
      if (!text) return;
      const rank = p.rank || 4;
      out.push({
        id: `polity:${p.id}`, x: p.label[0], y: p.label[1], text, lang: langTag,
        // 中文政權名在大國拉開字距（古地圖的寫法）；拉丁字母只微調
        size: labelSize(p.area, k), spacing: !/[\u2e80-\u9fff]/.test(text) ? 0.05 : rank === 1 ? 0.3 : rank === 2 ? 0.18 : 0.06,
        priority: labelPriority(p),
        cls: `lbl-polity r${rank} kind-${p.kind || 'state'}${year !== null && lifecycle(p, year).ended ? ' is-ended' : ''}`,
        ...extra,
      });
    };
    for (const e of entries) {
      const p = e.p;
      const rank = p.rank || 4;
      if (!rankVisible(rank, zl)) {
        if (rank === 4 && p.group) groupHidden.add(p.group);
        continue;
      }
      // 在螢幕上太小的政權不標名（rank 1 例外）
      if (rank > 1 && screenSpan(p.area, k) < 16) continue;
      push(p);
    }
    // 群組標籤（例如「義大利諸邦」）在縮小時取代 rank 4 的個別標籤
    for (const g of groups) {
      if (!groupHidden.has(g.id) || !Array.isArray(g.label)) continue;
      out.push({
        id: `group:${g.id}`, x: g.label[0], y: g.label[1], text: en ? g.en || g.zh : g.zh || g.en, lang: langTag,
        size: 12, spacing: en ? 0.06 : 0.25, priority: 250, cls: 'lbl-group',
      });
    }
    if (members) {
      for (const p of memberById.values()) {
        if (!memberRankVisible(p.rank, zl) || screenSpan(p.area, k) < 14) continue;
        push(p, { size: Math.min(13, labelSize(p.area, k)), priority: 300 + labelPriority(p), cls: `lbl-member r${p.rank || 4}` });
      }
    }
    return out;
  }

  /** 依 id 取得政權（含成員）與它的宗主、所屬群組 */
  function info(id) {
    const p = byId.get(id) || memberById.get(id);
    if (!p) return null;
    return {
      polity: p,
      level: byId.has(id) ? 0 : 1,
      suzerain: p.suz ? byId.get(p.suz) || null : null,
      parent: p.parent ? byId.get(p.parent) || null : null,
      group: p.group ? groups.find((g) => g.id === p.group) || null : null,
      lifecycle: lifecycle(p, year),
      snapshot: snap ? { id: snap.id, year: snap.year } : null,
    };
  }

  return {
    render,
    applyLifecycle,
    updatePatterns,
    labelCands,
    clearGhosts,
    info,
    get: () => snap,
  };
}
