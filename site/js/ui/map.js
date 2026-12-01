// 地圖引擎：單一 <svg>，固定圖層，viewBox 相機。
//
// 圖層由下而上（與江山時序相同的思路：固定 <g> 順序、只改 viewBox）：
//   1 #grp-ocean  2 #grp-terrain  3 #grp-land  4 #grp-lakes  5 #grp-rivers
//   6 #grp-polities  7 #grp-members  8 #grp-routes  9 #grp-markers  10 #grp-labels
//   Adapted from jiangshan-map (© 2026 DeanChensj, GPL-3.0) @ f2dbc59a; modified for europa-map, 2026-12.

import { decodeLine, flatToPath } from '../core/codec.js';
import { project } from '../core/projection.js';
import { SEAS } from '../core/seas.js';
import { zoomLevel, niceScale } from '../core/camera-math.js';
import { createEmitter } from '../core/emitter.js';
import { getLang } from '../core/i18n.js';
import { createCamera } from './camera.js';
import { placeLabels, renderLabels } from './labels.js';
import { formatYear } from '../core/years.js';

const NS = 'http://www.w3.org/2000/svg';
export const LAYER_IDS = Object.freeze([
  'grp-ocean', 'grp-terrain', 'grp-land', 'grp-lakes', 'grp-rivers',
  'grp-polities', 'grp-members', 'grp-routes', 'grp-markers', 'grp-labels',
]);

function svgEl(tag, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) e.setAttribute(k, String(v));
  if (parent) parent.append(e);
  return e;
}

/** 多邊形（[外環, 洞...] 的編碼字串）→ path d */
function polygonsToPath(polys) {
  let d = '';
  for (const poly of polys || []) for (const ring of poly || []) d += flatToPath(decodeLine(ring), true);
  return d;
}

/** 經緯網（每 10°），在瀏覽器以 project() 計算，只有幾百個點 */
function graticulePath() {
  const parts = [];
  const line = (pts) => parts.push('M' + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L'));
  for (let lon = -30; lon <= 60; lon += 10) {
    const pts = [];
    for (let lat = 10; lat <= 80; lat += 1) pts.push(project(lon, lat));
    line(pts);
  }
  for (let lat = 20; lat <= 70; lat += 10) {
    const pts = [];
    for (let lon = -40; lon <= 70; lon += 1) pts.push(project(lon, lat));
    line(pts);
  }
  return parts.join('');
}

/** 沿線每隔 step km 取一個標籤候選點，並算出切線角度（保持文字正立） */
function lineAnchors(flat, step) {
  const n = flat.length / 2;
  if (n < 2) return [];
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]));
  const total = cum[n - 1];
  if (total < 120) return [];
  const at = (s) => {
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
    return [flat[2 * i - 2] + (flat[2 * i] - flat[2 * i - 2]) * t, flat[2 * i - 1] + (flat[2 * i + 1] - flat[2 * i - 1]) * t];
  };
  const count = Math.max(1, Math.floor(total / step));
  const out = [];
  for (let j = 0; j < count; j++) {
    const s = (total * (j + 0.5)) / count;
    const [x, y] = at(s);
    const [x0, y0] = at(Math.max(0, s - 40));
    const [x1, y1] = at(Math.min(total, s + 40));
    let ang = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    out.push({ x, y, angle: ang });
  }
  return out;
}

/**
 * @param {HTMLElement} container 地圖區（.map）
 * @param {{frame:{x,y,width,height}, home?:{cx,cy}, scaleEl?:HTMLElement, tipEl?:HTMLElement, t?:(key:string,vars?:object)=>string}} opts
 */
export function createMap(container, { frame, home, scaleEl = null, tipEl = null, t = (k) => k }) {
  const em = createEmitter();
  const svg = svgEl('svg', {
    id: 'atlas', class: 'atlas', tabindex: '0', role: 'application',
    preserveAspectRatio: 'xMidYMid meet', viewBox: `${frame.x} ${frame.y} ${frame.width} ${frame.height}`,
  });
  svg.dataset.zl = '1';
  const defs = svgEl('defs', {}, svg);
  const clip = svgEl('clipPath', { id: 'clip-frame' }, defs);
  svgEl('rect', { x: frame.x, y: frame.y, width: frame.width, height: frame.height }, clip);

  const L = {};
  for (const id of LAYER_IDS) L[id] = svgEl('g', { id, class: id.replace('grp-', 'layer-') }, svg);
  L['grp-terrain'].setAttribute('clip-path', 'url(#clip-frame)');
  L['grp-land'].setAttribute('clip-path', 'url(#clip-frame)');

  // 1 海洋底色與畫框
  svgEl('rect', { class: 'ocean', x: frame.x, y: frame.y, width: frame.width, height: frame.height }, L['grp-ocean']);

  // 3 陸地：外暈（沿海水線）在下、填色在上、海岸描邊
  const coastHalo = svgEl('path', { class: 'coast-halo' }, L['grp-land']);
  const landFill = svgEl('path', { class: 'land', 'fill-rule': 'evenodd' }, L['grp-land']);
  const graticule = svgEl('path', { class: 'graticule', d: graticulePath() }, L['grp-land']);
  graticule.setAttribute('aria-hidden', 'true');
  const lakesPath = svgEl('path', { class: 'lake', 'fill-rule': 'evenodd' }, L['grp-lakes']);
  const riverGroups = [1, 2, 3].map((r) => svgEl('g', { class: `rivers r${r}` }, L['grp-rivers']));
  // 畫框（雙線，古地圖的圖廓）放在最上層的標籤群組之前，不擋點擊
  const neat = svgEl('g', { class: 'neatline', 'aria-hidden': 'true' });
  svgEl('rect', { class: 'neat-in', x: frame.x, y: frame.y, width: frame.width, height: frame.height }, neat);
  svgEl('rect', { class: 'neat-out', x: frame.x - 24, y: frame.y - 24, width: frame.width + 48, height: frame.height + 48 }, neat);
  svg.insertBefore(neat, L['grp-labels']);

  container.prepend(svg);
  const camera = createCamera(svg, { frame, home });
  // 疆域圖層（polities.js 與 core/snapshots.js）延後載入：快照本來就在首屏之後才到
  let polities = null, politiesLoading = null, currentYear = null;
  const ensurePolities = () => (politiesLoading ??= import('./polities.js').then((m) => {
    polities = m.createPolityLayer({ defs, gPolities: L['grp-polities'], gMembers: L['grp-members'] });
    return polities;
  }));

  // ── 狀態 ──
  let rivers = [];           // [{en, zh, r, anchors:[...]}]
  const labelSources = new Map(); // 名稱 → () => cands（階段 2 的政權標籤由此掛入）
  let terrainIndex = null, terrainBase = './assets/terrain/', tileLayer = null, tileLoading = null;
  const layerState = { terrain: true, rivers: true, labels: true, members: false };

  const seaCands = SEAS.map((s) => {
    const [x, y] = project(s.lon, s.lat);
    return { ...s, x, y };
  });

  // ── 縮放層級（給 CSS 決定河流顯示） ──
  camera.on('move', ({ cam }) => {
    const zl = String(zoomLevel(cam.zoom));
    if (svg.dataset.zl !== zl) svg.dataset.zl = zl;
  });
  camera.on('movestart', () => hideTip());
  camera.on('settle', () => {
    polities?.updatePatterns(camera.kmPerPx());
    layout();
    updateScale();
    updateTiles();
    em.emit('settle', camera.get());
  });
  camera.on('resize', () => { updateScale(); });

  // ── 標籤 ──
  function layout() {
    const g = L['grp-labels'];
    if (!layerState.labels) { g.replaceChildren(); return; }
    const k = camera.kmPerPx();
    const vb = camera.viewBox();
    const vp = camera.viewport();
    const zl = zoomLevel(camera.get().zoom);
    const en = getLang() === 'en';
    const lang = en ? 'en' : 'zh-Hant-TW';
    const cands = [];
    // 沒有底圖時不標海名（只有經緯網，海名會漂浮在空白中）
    for (const s of svg.classList.contains('has-basemap') ? seaCands : []) {
      if (s.rank > zl) continue;
      cands.push({
        id: `sea:${s.id}`, x: s.x, y: s.y, text: en ? s.en : s.zh, angle: s.angle || 0, lang,
        size: s.rank === 1 ? 15 : s.rank === 2 ? 13 : 12, spacing: en ? 0.12 : 0.5, priority: 100 + s.rank, cls: `lbl-sea r${s.rank}`,
      });
    }
    if (layerState.rivers) {
      const cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
      for (const r of rivers) {
        // 主要河流 zl≥1 標名；次要 zl≥3；細小 zl≥4
        if ((r.r === 1 && zl < 1) || (r.r === 2 && zl < 3) || (r.r >= 3 && zl < 4)) continue;
        const text = en ? r.en : r.zh || r.en;
        if (!text) continue;
        // 每條河只標一次：取最靠近畫面中心、且在畫面內的候選點；其餘留作碰撞時的備案
        const inView = r.anchors.filter((a) => a.x > vb.x && a.x < vb.x + vb.w && a.y > vb.y && a.y < vb.y + vb.h);
        inView.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
        inView.slice(0, 3).forEach((a, i) => cands.push({
          id: `river:${r.en}:${i}`, group: `river:${r.en}`, x: a.x, y: a.y, angle: a.angle, oy: -6, text, lang,
          size: r.r === 1 ? 11.5 : 10.5, spacing: en ? 0.06 : 0.25, priority: 200 + r.r * 10 + i, cls: `lbl-river r${r.r}`,
        }));
      }
    }
    if (layerState.labels && polities) cands.push(...polities.labelCands({ k, zl, lang: getLang(), members: layerState.members }));
    for (const fn of labelSources.values()) {
      try { cands.push(...(fn({ k, vb, zl, lang: getLang() }) || [])); } catch (err) { console.error(err); }
    }
    // 同一條河最多保留一個標籤
    // 底部留給比例尺與署名列，標籤不放進去
    const placed = placeLabels(cands, { vb, k, vp, edgeBottom: 28 });
    const seen = new Set();
    renderLabels(g, placed.filter((p) => !p.group || (!seen.has(p.group) && seen.add(p.group))), k);
  }

  // ── 比例尺 ──
  function updateScale() {
    if (!scaleEl) return;
    const { km, px } = niceScale(camera.kmPerPx(), 96);
    scaleEl.style.setProperty('--scale-px', `${px.toFixed(1)}px`);
    const label = scaleEl.querySelector('.map-scale-label');
    if (label) label.textContent = getLang() === 'en' ? `${km.toLocaleString('en')} km` : `${km.toLocaleString('zh-TW')} 公里`;
  }

  // ── 地形圖磚（延後載入的模組） ──
  function tilesWanted() {
    if (!terrainIndex?.levels?.length || !layerState.terrain) return false;
    const c = navigator.connection;
    if (c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || ''))) return false;
    return true;
  }
  async function updateTiles() {
    if (!tilesWanted()) { tileLayer?.hide(); return; }
    try {
      if (!tileLayer) {
        tileLoading ??= import('./terrain-tiles.js').then((m) => m.createTileLayer(L['grp-terrain'], terrainIndex, terrainBase));
        tileLayer = await tileLoading;
      }
      if (camera.isMoving()) return; // 正在移動時延後；下一次 settle 會再呼叫
      tileLayer.update({ vb: camera.viewBox(), k: camera.kmPerPx(), dpr: window.devicePixelRatio || 1, overviewKmPerPx: overviewRes() });
    } catch (err) {
      console.warn('[map] 地形圖磚載入失敗', err);
    }
  }
  let overviewImg = null, overviewW = 0;
  const overviewRes = () => (terrainIndex && overviewW ? terrainIndex.frame.width / overviewW : Infinity);

  // ── 點擊：政權與成員 ──
  const polityHit = (target) => {
    const hit = target instanceof Element ? target.closest('[data-polity]') : null;
    return hit && (L['grp-polities'].contains(hit) || L['grp-members'].contains(hit)) ? hit : null;
  };
  svg.addEventListener('click', (e) => {
    const hit = polityHit(e.target);
    if (!hit) return;
    const info = polities?.info(hit.dataset.polity) ?? null;
    em.emit('polityclick', { id: hit.dataset.polity, layer: hit.dataset.member ? 'members' : 'polities', year: info?.snapshot?.year ?? null, info });
  });

  // ── 懸停提示（只給滑鼠；觸控以點擊開卡片） ──
  let tipRaf = 0, tipId = null, tipPos = [0, 0];
  function hideTip() {
    tipId = null;
    if (tipEl) tipEl.hidden = true;
  }
  function renderTip() {
    tipRaf = 0;
    if (!tipEl || !tipId) return;
    const info = polities?.info(tipId);
    if (!info) { hideTip(); return; }
    const p = info.polity;
    const en = getLang() === 'en';
    const lines = [en ? p.en || p.zh : p.zh || p.en];
    if (p.kind === 'culture') lines.push(t('polity.kind.culture'));
    else if (Number.isFinite(p.start) || Number.isFinite(p.end)) {
      lines.push(t('polity.span', { start: Number.isFinite(p.start) ? formatYear(p.start, getLang()) : '?', end: Number.isFinite(p.end) ? formatYear(p.end, getLang()) : '' }));
    }
    if (info.suzerain && info.polity.rel !== 'sovereign') lines.push(t('polity.suzerainOf', { name: en ? info.suzerain.en : info.suzerain.zh, rel: t(`rel.${p.rel}`) }));
    if (info.lifecycle.ended) lines.push(t('polity.ended', { year: formatYear(info.lifecycle.endYear, getLang()) }));
    tipEl.replaceChildren(...lines.map((s, i) => {
      const el = document.createElement(i === 0 ? 'strong' : 'span');
      el.textContent = s;
      if (i > 0 && info.lifecycle.ended && i === lines.length - 1) el.className = 'tip-ended';
      return el;
    }));
    tipEl.hidden = false;
    const r = svg.getBoundingClientRect();
    const x = Math.min(tipPos[0] - r.left + 14, r.width - tipEl.offsetWidth - 8);
    const y = tipPos[1] - r.top + 16 + tipEl.offsetHeight > r.height ? tipPos[1] - r.top - tipEl.offsetHeight - 10 : tipPos[1] - r.top + 16;
    tipEl.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
  }
  svg.addEventListener('pointermove', (e) => {
    if (!tipEl || e.pointerType !== 'mouse' || e.buttons || camera.isMoving()) { if (tipId) hideTip(); return; }
    const hit = polityHit(e.target);
    if (!hit) { if (tipId) hideTip(); return; }
    tipId = hit.dataset.polity;
    tipPos = [e.clientX, e.clientY];
    if (!tipRaf) tipRaf = requestAnimationFrame(renderTip);
  });
  svg.addEventListener('pointerleave', hideTip);

  const api = {
    svg, camera, layers: L,
    on: em.on,

    /** 底圖：{ land:[[外環,洞...],...], lakes:[...], rivers:[{en,zh,r,l:[線...]}] }（環與線皆為 codec 編碼字串） */
    setBasemap(bm) {
      if (!bm) return;
      const landD = polygonsToPath(bm.land);
      landFill.setAttribute('d', landD);
      coastHalo.setAttribute('d', landD);
      lakesPath.setAttribute('d', polygonsToPath(bm.lakes));
      rivers = [];
      const frags = [0, 1, 2].map(() => document.createDocumentFragment());
      for (const rv of bm.rivers || []) {
        const r = Math.min(3, Math.max(1, rv.r | 0 || 3));
        let d = '';
        const anchors = [];
        for (const line of rv.l || []) {
          const flat = decodeLine(line);
          d += flatToPath(flat, false);
          anchors.push(...lineAnchors(flat, r === 1 ? 320 : 240));
        }
        if (!d) continue;
        const p = svgEl('path', { d, class: 'river' });
        p.dataset.river = rv.en || '';
        frags[r - 1].append(p);
        rivers.push({ en: rv.en || '', zh: rv.zh || '', r, anchors });
      }
      riverGroups.forEach((g, i) => g.replaceChildren(frags[i]));
      svg.classList.add('has-basemap');
      layout();
    },

    /** 地形：index.json 的內容；base 為 assets/terrain/ 的網址 */
    setTerrain(index, base = './assets/terrain/') {
      if (!index?.frame || !index.overview) return;
      terrainIndex = index;
      terrainBase = base.endsWith('/') ? base : base + '/';
      const small = window.matchMedia('(max-width: 900px)').matches && index.mobile;
      const ov = small ? index.mobile : index.overview;
      overviewW = ov.w || 0;
      const f = index.frame;
      overviewImg?.remove();
      overviewImg = svgEl('image', {
        class: 'terrain-overview', x: f.x, y: f.y, width: f.width, height: f.height, preserveAspectRatio: 'none',
      });
      const src = terrainBase + ov.src;
      const pre = new Image();
      pre.decoding = 'async';
      pre.onload = () => {
        overviewImg.setAttribute('href', src);
        L['grp-terrain'].prepend(overviewImg);
        requestAnimationFrame(() => overviewImg.classList.add('is-loaded'));
        svg.classList.add('has-terrain');
        updateTiles();
      };
      pre.onerror = () => console.warn(`[map] 無法載入地形概覽圖 ${src}`);
      pre.src = src;
    },

    /** 圖層開關：terrain、rivers、labels、members */
    setLayer(name, on) {
      if (!(name in layerState)) return;
      layerState[name] = !!on;
      svg.classList.toggle(`no-${name}`, !on);
      if (name === 'members') svg.classList.toggle('show-members', !!on);
      if (name === 'labels' || name === 'rivers' || name === 'members') layout();
      if (name === 'terrain') updateTiles();
    },
    getLayers: () => ({ ...layerState }),

    /**
     * 疆域快照（格式見 docs/snapshot-format.md）；傳 null 清除。
     * ghost = true 時，舊快照中消失或改變的外框 2.8 s 淡出（播放或拖動時請傳 false）。
     */
    async setSnapshot(snap, { ghost = false } = {}) {
      if (!snap && !polities) return;
      await ensurePolities();
      hideTip();
      polities.render(snap, { ghost });
      if (currentYear !== null) polities.applyLifecycle(currentYear);
      polities.updatePatterns(camera.kmPerPx());
      svg.classList.toggle('has-snapshot', !!snap);
      em.emit('snapshot', snap || null);
      layout();
    },
    getSnapshot: () => polities?.get() ?? null,
    /** 目前快照中某政權（含成員）的資訊：{ polity, level, suzerain, parent, group, lifecycle, snapshot } */
    getPolity: (id) => polities?.info(id) ?? null,
    /** 時間軸年份：已滅亡（year > end）的政權畫暗 */
    setYear(year) {
      currentYear = year;
      if (polities?.applyLifecycle(year)) layout();
    },
    /** 低成本模式：紋理改為透明度（給效能不足的裝置） */
    setLitePatterns(on) { svg.classList.toggle('lite-patterns', !!on); },

    /** 註冊額外的標籤來源（例如階段 2 的政權名稱）；fn({k,vb,zl,lang}) → cands */
    addLabelSource(name, fn) { labelSources.set(name, fn); layout(); },
    removeLabelSource(name) { labelSources.delete(name); layout(); },

    /** 語言切換後重新排版標籤與比例尺 */
    refresh() { layout(); updateScale(); },
  };
  return api;
}
