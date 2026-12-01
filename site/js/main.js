// 歐陸時序 · 入口
// 依序：設定 → i18n 字典 → 建立地圖／時間軸／router → 套用初始 URL 狀態 → 底圖 → 地形。
// 資料檔不存在時優雅降級（只畫海洋底色、經緯網與畫框），不報錯。

import { FRAME, project, unproject } from './core/projection.js';
import { setDictionary, t, getLang, normalizeLang, htmlLang, DEFAULT_LANG } from './core/i18n.js';
import { panelOf, KNOWN_LAYERS } from './core/url.js';
import { createMap } from './ui/map.js';
import { createTimeline } from './ui/timeline.js';
import { createRouter } from './ui/router.js';
import { formatYear } from './core/years.js';

const DEFAULTS = {
  siteName: { zh: '歐陸時序', en: 'Chronicles of Europa' },
  defaultLang: DEFAULT_LANG,
  timeline: { start: -509, end: 2026 },
  upstream: { name: '江山時序 Jiangshan Atlas', repo: 'https://github.com/DeanChensj/jiangshan-map' },
};
const DEFAULT_YEAR = 1815;
const HOME_LONLAT = [12, 48];

// ── 建置資訊：importmap.mjs 會注入 #build-info，列出存在的資料檔與雜湊 ──
const buildInfo = (() => {
  const el = document.getElementById('build-info');
  if (!el) return null;
  try { return JSON.parse(el.textContent); } catch { return null; }
})();

/** 資料檔網址；建置版只回傳確實存在的檔案（避免 404 噪音），開發模式直接嘗試 */
function dataUrl(path) {
  if (!buildInfo) return `./${path}`;
  const v = buildInfo.files?.[path];
  return v ? `./${path}?v=${v}` : null;
}

async function getJSON(path) {
  const url = dataUrl(path);
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── i18n ──
const dictCache = new Map();
async function loadDict(lang) {
  if (!dictCache.has(lang)) dictCache.set(lang, getJSON(`i18n/${lang}.json`));
  return (await dictCache.get(lang)) || {};
}

function applyStaticText(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr.split(',')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }
  }
}

// ── 應用程式狀態 ──
const app = {
  cfg: DEFAULTS,
  lang: DEFAULT_LANG,
  layers: new Set(),          // members、terrain-off、rivers-off、labels-off
  panel: null,                // { kind, id } 或 null（URL 追蹤的面板）
  stop: null,
  cameraTouched: false,       // 鏡頭被使用者或 URL 指定過，才把 center/zoom 寫進網址
  applying: false,            // 套用 URL 狀態中：不觸發寫回
  oneShot: { q: null, quiz: null },
};
let map, timeline, router, panel = null, panelLoading = null, snapCtl = null;

function getState() {
  const cam = map.camera.get();
  const center = app.cameraTouched ? unproject(cam.cx, cam.cy) : null;
  return {
    year: timeline.getYear(),
    event: app.panel?.kind === 'event' ? app.panel.id : null,
    person: app.panel?.kind === 'person' ? app.panel.id : null,
    place: app.panel?.kind === 'place' ? app.panel.id : null,
    entity: app.panel?.kind === 'entity' ? app.panel.id : null,
    stop: app.panel?.kind === 'person' ? app.stop : null,
    lang: app.lang,
    layers: [...app.layers],
    center,
    zoom: app.cameraTouched ? cam.zoom : null,
    quiz: null, // 一次性參數：使用者一動就從網址移除
    q: null,
  };
}

async function setLang(lang) {
  const l = normalizeLang(lang) ?? DEFAULT_LANG;
  const dict = await loadDict(l);
  const fb = l === DEFAULT_LANG ? {} : await loadDict(DEFAULT_LANG);
  setDictionary(l, dict, fb);
  app.lang = l;
  document.documentElement.lang = htmlLang(l);
  document.title = `${t('site.title')} · ${t('site.subtitle')}`;
  applyStaticText();
  // 標示「另一種語言」的元素（英文副標、語言切換鈕）
  for (const el of document.querySelectorAll('[data-lang-other]')) el.lang = l === 'en' ? 'zh-Hant-TW' : 'en';
  timeline?.refreshText();
  showSnapshotInfo();
  map?.refresh();
  if (panel) { panel.refreshText(); rerenderPanel?.(); }
}

// ── 圖層 ──
function setLayers(tokens) {
  app.layers = new Set((tokens || []).filter((x) => KNOWN_LAYERS.includes(x)));
  map.setLayer('terrain', !app.layers.has('terrain-off'));
  map.setLayer('rivers', !app.layers.has('rivers-off'));
  map.setLayer('labels', !app.layers.has('labels-off'));
  map.setLayer('members', app.layers.has('members'));
  for (const box of document.querySelectorAll('#layers-pop input[data-layer]')) {
    const name = box.dataset.layer;
    box.checked = name === 'members' ? app.layers.has('members') : !app.layers.has(`${name}-off`);
  }
}

function toggleLayer(name, on) {
  if (name === 'members') { if (on) app.layers.add('members'); else app.layers.delete('members'); }
  else if (on) app.layers.delete(`${name}-off`);
  else app.layers.add(`${name}-off`);
  map.setLayer(name, on);
  router.scheduleReplace();
}

// ── 面板（延後載入） ──
let rerenderPanel = null;
async function ensurePanel() {
  if (panel) return panel;
  panelLoading ??= import('./ui/panel.js').then(({ createPanel }) => {
    panel = createPanel(document.getElementById('panel'));
    panel.on('close', ({ reason }) => {
      rerenderPanel = null;
      if (reason !== 'api' && app.panel) {
        app.panel = null;
        app.stop = null;
        router.push();
      }
    });
    return panel;
  });
  return panelLoading;
}

/**
 * 開啟實體面板。階段 3 會依實體類型填入內容；目前為通用骨架。
 * 政權（?entity=<polity-id>）若在目前快照中，先顯示快照裡的資料（polity-card.js）。
 */
async function openEntity(p, { stop = null, push = false } = {}) {
  const pn = await ensurePanel();
  app.panel = { kind: p.kind, id: p.id };
  app.stop = p.kind === 'person' && Number.isInteger(stop) ? stop : null;
  // 政權卡片模組先載好：快照可能晚於面板到齊，到齊時 rerenderPanel 會換成政權卡片
  const card = p.kind === 'entity' ? await import('./ui/polity-card.js') : null;
  const render = () => {
    const info = p.kind === 'entity' ? map.getPolity(p.id) : null;
    if (info && card) return openPolityPanel(pn, card, info, `${p.kind}:${p.id}`);
    return renderPlaceholder();
  };
  const renderPlaceholder = () => pn.open({
    key: `${p.kind}:${p.id}`,
    kicker: t(`panel.kind.${p.kind}`),
    title: p.id,
    content: (body) => {
      const note = document.createElement('p');
      note.className = 'panel-note';
      note.textContent = t('panel.pending');
      const approx = document.createElement('p');
      approx.className = 'panel-approx';
      approx.textContent = t('attr.approx');
      body.append(note, approx);
    },
  });
  rerenderPanel = render;
  render();
  if (push) router.push();
}

function openPolityPanel(pn, card, info, key) {
  const head = card.polityHeading(info);
  pn.open({ key, kicker: head.kicker, title: head.title, subtitle: head.subtitle, content: (body) => card.renderPolityCard(body, info) });
}

/** 點地圖上的政權：政權開 ?entity=<id>（pushState）；文化區不是實體，只開卡片、不改網址 */
async function onPolityClick({ id, info }) {
  if (!info) return;
  if (info.polity.kind === 'culture') {
    const [pn, card] = await Promise.all([ensurePanel(), import('./ui/polity-card.js')]);
    if (app.panel) { app.panel = null; app.stop = null; router.push(); }
    const render = () => { const i = map.getPolity(id); if (i) openPolityPanel(pn, card, i, `culture:${id}`); else pn.close('api'); };
    rerenderPanel = render;
    render();
    return;
  }
  if (app.panel?.kind === 'entity' && app.panel.id === id && panel?.isOpen()) return;
  await openEntity({ kind: 'entity', id }, { push: true });
}

// ── 疆域快照 ──
let snapSel = null;
function showSnapshotInfo() {
  if (!timeline) return;
  if (!snapSel) { timeline.setSnapshotInfo(null); return; }
  const year = formatYear(snapSel.snapshot.year, app.lang);
  timeline.setSnapshotInfo(t(snapSel.exact ? 'timeline.snapshot' : 'timeline.snapshotNearest', { year }), { nearest: !snapSel.exact });
}

async function initSnapshots(indexP) {
  // 快照控制器延後載入（不計入首屏同步 JS）；與 index.json 平行下載
  const [index, { createSnapshotController }] = await Promise.all([indexP, import('./ui/snapshots.js')]);
  if (!index?.snapshots?.length) return;
  snapCtl = createSnapshotController({
    index,
    fetchJSON: getJSON,
    onSelect: (sel) => { snapSel = sel; showSnapshotInfo(); },
    onLoad: async (data) => {
      // 播放或拖動時不做 ghost diff
      await map.setSnapshot(data, { ghost: !timeline.isBusy() });
      if (panel?.isOpen()) rerenderPanel?.();
    },
  });
  snapCtl.update(timeline.getYear());
}

async function openAbout() {
  const [pn, { renderAbout }] = await Promise.all([ensurePanel(), import('./ui/about.js')]);
  if (app.panel) { app.panel = null; app.stop = null; router.push(); }
  const render = () => pn.open({ key: 'about', kicker: t('site.subtitle'), title: t('about.title'), content: (body) => renderAbout(body, app.cfg) });
  rerenderPanel = render;
  render();
}

// ── 套用 URL 狀態 ──
async function applyState(state, { source }) {
  app.applying = true;
  try {
    const link = source === 'link';
    const wantLang = state.lang ?? (link ? app.lang : app.cfg.defaultLang);
    if (wantLang !== app.lang) await setLang(wantLang);
    if (state.layers || !link) setLayers(state.layers ?? []);

    if (Number.isInteger(state.year)) timeline.setYear(state.year, { source: 'url' });
    else if (source === 'initial') timeline.setYear(DEFAULT_YEAR, { source: 'url' });

    const cam = map.camera;
    if (state.center || state.zoom) {
      const [cx, cy] = state.center ? project(state.center[0], state.center[1]) : [cam.get().cx, cam.get().cy];
      app.cameraTouched = true;
      cam.flyTo({ cx, cy, zoom: state.zoom ?? cam.get().zoom }, { instant: source === 'initial' });
    } else if (source === 'initial') {
      cam.set(cam.home());
    }

    const p = panelOf(state);
    if (p) await openEntity(p, { stop: state.stop });
    else if (!link && (app.panel || panel?.isOpen())) {
      app.panel = null;
      app.stop = null;
      panel?.close('api');
    }

    if (source === 'initial') app.oneShot = { q: state.q, quiz: state.quiz };
  } finally {
    app.applying = false;
  }
  if (source === 'link') router.scheduleReplace();
}

// ── 標題列：語言、圖層選單、關於 ──
function wireHeader() {
  document.getElementById('btn-lang')?.addEventListener('click', async () => {
    await setLang(app.lang === 'en' ? 'zh-TW' : 'en');
    router.scheduleReplace();
  });

  const btn = document.getElementById('btn-layers');
  const pop = document.getElementById('layers-pop');
  if (btn && pop) {
    const setOpen = (open, focusBack = false) => {
      pop.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) pop.querySelector('input')?.focus();
      else if (focusBack) btn.focus();
    };
    btn.addEventListener('click', () => setOpen(pop.hidden));
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false, true); }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false);
    });
    pop.addEventListener('change', (e) => {
      const box = e.target;
      if (box instanceof HTMLInputElement && box.dataset.layer) toggleLayer(box.dataset.layer, box.checked);
    });
  }

  document.getElementById('btn-about')?.addEventListener('click', () => openAbout());
}

function wireMapControls() {
  const cam = map.camera;
  document.getElementById('btn-zoom-in')?.addEventListener('click', () => cam.zoomBy(1.6));
  document.getElementById('btn-zoom-out')?.addEventListener('click', () => cam.zoomBy(1 / 1.6));
  document.getElementById('btn-home')?.addEventListener('click', () => cam.goHome({ user: true }));
}

function showStatus(key) {
  const el = document.getElementById('map-status');
  if (!el) return;
  el.dataset.i18n = key;
  el.textContent = t(key);
  el.hidden = false;
}

// ── 啟動 ──
async function boot() {
  const cfgP = getJSON('data/config.json');
  const basemapP = getJSON('data/basemap.json'); // 與設定、字典平行下載
  const cfg = await cfgP;
  app.cfg = { ...DEFAULTS, ...(cfg || {}), timeline: { ...DEFAULTS.timeline, ...(cfg?.timeline || {}) } };
  const { start, end } = app.cfg.timeline;

  router = createRouter({
    start, end, getState,
    applyState: (s, ctx) => { applyState(s, ctx); },
    isBusy: () => timeline.isBusy() || map.camera.isMoving(),
  });
  const init = router.initial();
  await setLang(init.lang ?? app.cfg.defaultLang);

  const stage = document.getElementById('map');
  const [hx, hy] = project(...HOME_LONLAT);
  const snapIndexP = getJSON('data/snapshots/index.json');
  map = createMap(stage, {
    frame: FRAME, home: { cx: hx, cy: hy }, t,
    scaleEl: stage.querySelector('.map-scale'), tipEl: document.getElementById('map-tip'),
  });
  map.svg.setAttribute('data-i18n-attr', 'aria-label:map.aria');
  map.svg.setAttribute('aria-label', t('map.aria'));

  timeline = createTimeline(document.getElementById('timeline'), { start, end, year: init.year ?? DEFAULT_YEAR });
  timeline.on('input', ({ year }) => {
    map.setYear(year);
    snapCtl?.update(year);
    if (!app.applying) router.scheduleReplace();
  });
  timeline.on('change', () => { if (!app.applying) router.scheduleReplace(); });
  map.camera.on('settle', ({ user }) => {
    if (!user) return;
    app.cameraTouched = true;
    router.scheduleReplace();
  });
  map.on('polityclick', onPolityClick);

  wireHeader();
  wireMapControls();
  await applyState(init, { source: 'initial' });
  document.documentElement.classList.add('is-ready');

  map.setYear(timeline.getYear());
  const snapsReady = initSnapshots(snapIndexP);

  const bm = await basemapP;
  if (bm) map.setBasemap(bm);
  else showStatus('map.noData');

  const terrain = await getJSON('assets/terrain/index.json');
  if (terrain) map.setTerrain(terrain, './assets/terrain/');
  await snapsReady;

  // 給除錯與 e2e 測試用的唯讀掛勾
  window.europa = Object.freeze({ map, timeline, router, getState, lang: getLang });
}

boot().catch((err) => {
  console.error('[europa] 啟動失敗', err);
});
