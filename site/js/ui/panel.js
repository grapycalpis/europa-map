// 通用側邊面板骨架：標題、內容、關閉按鈕。桌機放右側；寬度 ≤ 900 px 時以 CSS 變成底部抽屜。
// 內容一律以 DOM API 建立（呼叫端傳入節點或填充函式），不使用 innerHTML。
//
// 事件：close { reason: 'button' | 'escape' | 'api' }

import { createEmitter } from '../core/emitter.js';
import { t } from '../core/i18n.js';

function h(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.append(e);
  return e;
}

/** @param {HTMLElement} root 預先放在 index.html 的 <aside id="panel"> */
export function createPanel(root) {
  const em = createEmitter();
  root.replaceChildren();
  root.classList.add('panel');
  root.hidden = true;
  root.setAttribute('aria-labelledby', 'panel-title');
  root.tabIndex = -1;

  const grip = h('div', 'panel-grip', root);
  grip.setAttribute('aria-hidden', 'true');
  const head = h('header', 'panel-head', root);
  const titles = h('div', 'panel-titles', head);
  const kicker = h('p', 'panel-kicker', titles);
  const title = h('h2', 'panel-title', titles);
  title.id = 'panel-title';
  title.tabIndex = -1;
  const sub = h('p', 'panel-sub', titles);
  const closeBtn = h('button', 'panel-close icon-btn', head);
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  const body = h('div', 'panel-body', root);

  let isOpen = false;
  let current = null;
  let returnFocus = null;

  function refreshText() {
    closeBtn.setAttribute('aria-label', t('panel.closeAria'));
    closeBtn.title = t('panel.closeAria');
  }

  /**
   * @param {{key?:string, title:string, kicker?:string, subtitle?:string, lang?:string,
   *          content?: Node | ((body:HTMLElement)=>void)}} spec
   */
  function open(spec) {
    if (!isOpen) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    current = spec.key ?? null;
    kicker.textContent = spec.kicker || '';
    kicker.hidden = !spec.kicker;
    title.textContent = spec.title || '';
    if (spec.lang) title.lang = spec.lang; else title.removeAttribute('lang');
    sub.textContent = spec.subtitle || '';
    sub.hidden = !spec.subtitle;
    body.replaceChildren();
    if (typeof spec.content === 'function') spec.content(body);
    else if (spec.content instanceof Node) body.append(spec.content);
    body.scrollTop = 0;
    root.hidden = false;
    isOpen = true;
    document.documentElement.classList.add('panel-open');
    requestAnimationFrame(() => {
      root.classList.add('is-open');
      title.focus({ preventScroll: true });
    });
  }

  function close(reason = 'api') {
    if (!isOpen) return;
    isOpen = false;
    current = null;
    root.classList.remove('is-open');
    document.documentElement.classList.remove('panel-open');
    root.hidden = true;
    if (reason !== 'api' && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    em.emit('close', { reason });
  }

  closeBtn.addEventListener('click', () => close('button'));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen || e.defaultPrevented) return;
    e.preventDefault();
    close('escape');
  });

  refreshText();
  return {
    on: em.on,
    open,
    close,
    isOpen: () => isOpen,
    currentKey: () => current,
    refreshText,
    element: root,
  };
}
