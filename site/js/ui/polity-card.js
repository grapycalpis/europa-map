// 政權卡片（延後載入）：階段 2 的通用版本，只用快照內的資料。階段 3 會換成完整的實體面板。
// 全部以 DOM API 建立；站內連結一律寫成相對於 BASE 的 ./?entity=<id>，由 router 攔截。

import { t, getLang } from '../core/i18n.js';
import { formatYear } from '../core/years.js';

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

const nameOf = (p, en) => (en ? p.en || p.zh : p.zh || p.en) || p.id;

function entityLink(p, en) {
  // culture: 不是實體，不加連結
  if (!p?.id || p.id.startsWith('culture:')) return h('span', '', nameOf(p, en));
  const a = h('a', 'entity-link', nameOf(p, en));
  a.href = `./?entity=${encodeURIComponent(p.id)}`;
  return a;
}

/** 卡片標題資訊：{ title, subtitle, kicker, lang } */
export function polityHeading(info) {
  const en = getLang() === 'en';
  const p = info.polity;
  return {
    title: nameOf(p, en),
    subtitle: en ? (p.zh && p.zh !== p.en ? p.zh : '') : (p.en && p.en !== p.zh ? p.en : ''),
    kicker: t(p.kind === 'culture' ? 'polity.kind.culture' : info.level === 1 ? 'polity.kind.member' : 'polity.kind.state'),
  };
}

/** 填入卡片內容 */
export function renderPolityCard(body, info) {
  const lang = getLang();
  const en = lang === 'en';
  const p = info.polity;

  if (info.lifecycle?.ended) {
    body.append(h('p', 'polity-ended', t('polity.ended', { year: formatYear(info.lifecycle.endYear, lang) })));
  }

  const dl = h('dl', 'facts');
  const row = (term, ...nodes) => {
    if (!nodes.length || nodes.every((n) => n === null || n === '')) return;
    dl.append(h('dt', '', term));
    const dd = h('dd');
    dd.append(...nodes.filter((n) => n !== null && n !== ''));
    dl.append(dd);
  };
  if (p.kind !== 'culture' && (Number.isFinite(p.start) || Number.isFinite(p.end))) {
    row(t('polity.years'), t('polity.span', {
      start: Number.isFinite(p.start) ? formatYear(p.start, lang) : '?',
      end: Number.isFinite(p.end) ? formatYear(p.end, lang) : '',
    }));
  }
  if (p.rel && p.kind !== 'culture') row(t('polity.relation'), t(`rel.${p.rel}`));
  if (info.suzerain) row(t('polity.suzerain'), entityLink(info.suzerain, en));
  if (info.parent) row(t('polity.parent'), entityLink(info.parent, en));
  if (info.group) row(t('polity.group'), nameOf(info.group, en));
  if (info.snapshot) row(t('polity.snapshot'), t('polity.snapshotYear', { year: formatYear(info.snapshot.year, lang) }));
  if (dl.childNodes.length) body.append(dl);

  if (p.kind === 'culture') body.append(h('p', 'panel-note', t('polity.cultureNote')));
  body.append(h('p', 'panel-note muted', t('polity.pending')));
  body.append(h('p', 'panel-approx', t('attr.approx')));
}
