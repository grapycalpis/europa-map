// 「關於」面板內容（延後載入）。全部以 DOM API 建立。

import { t } from '../core/i18n.js';

const SOURCES_URL = 'https://github.com/grapycalpis/europa-map/blob/main/data/SOURCES.md';
const LICENSE_URL = 'https://github.com/grapycalpis/europa-map/blob/main/LICENSE';

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function link(href, text) {
  const a = h('a', 'ext', text);
  a.href = href;
  a.rel = 'noopener';
  a.target = '_blank';
  return a;
}

export function renderAbout(body, cfg) {
  const upstream = cfg?.upstream?.repo || 'https://github.com/DeanChensj/jiangshan-map';
  body.append(h('p', 'about-intro', t('about.intro')));

  const notice = h('p', 'panel-approx', t('attr.approx'));
  body.append(notice);

  const dl = h('dl', 'about-list');
  const row = (term, ...nodes) => {
    dl.append(h('dt', '', term));
    const dd = h('dd');
    dd.append(...nodes);
    dl.append(dd);
  };
  row(t('about.upstreamTerm'), link(upstream, t('about.upstream')), ' ', h('span', 'muted', t('attr.unofficial')));
  row(t('about.sourcesTerm'), link(SOURCES_URL, t('attr.sources')));
  row(t('about.licenseTerm'), link(LICENSE_URL, 'GPL-3.0'));
  body.append(dl);

  body.append(h('h3', 'about-h', t('about.keysTitle')));
  const keys = h('dl', 'about-keys');
  for (const k of ['map', 'zoom', 'timeline', 'jump', 'play', 'close']) {
    keys.append(h('dt', '', t(`about.keys.${k}.k`)), h('dd', '', t(`about.keys.${k}.v`)));
  }
  body.append(keys);
}
