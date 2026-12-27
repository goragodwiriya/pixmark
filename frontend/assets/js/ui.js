// Toasts and modal dialogs.

import { t, translate } from './i18n.js';
import { escapeHtml } from './util.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function icon(name, cls = '') {
  return `<svg class="icon ${cls}"><use href="#i-${name}"/></svg>`;
}

/**
 * toast(message, {type: 'ok'|'error'|'busy', action: {label, run}, ms}) → element
 */
export function toast(message, opts = {}) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${opts.type || ''}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  if (opts.action) {
    const b = document.createElement('button');
    b.textContent = opts.action.label;
    b.onclick = () => { opts.action.run(); el.remove(); };
    el.appendChild(b);
  }
  box.appendChild(el);
  // ms: 0 keeps it until the caller removes it (returned element).
  if (opts.ms !== 0) setTimeout(() => el.remove(), opts.ms || (opts.type === 'error' ? 6000 : 3500));
  return el;
}

export function toastError(err) {
  console.error(err);
  toast(err?.message || String(err), { type: 'error' });
}

/**
 * modal({title, body (html), wide, buttons: [{label, value, primary, danger}], onOpen(root, close)})
 * resolves with the value of the button pressed, or null when dismissed.
 */
export function modal({ title, body = '', wide = false, buttons = [], onOpen }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `
      <div class="modal ${wide ? 'wide' : ''}" role="dialog">
        <header><span>${escapeHtml(title)}</span><span class="spacer"></span>
          <button class="icon-btn small" data-close>${icon('close')}</button></header>
        <div class="body">${body}</div>
        <footer></footer>
      </div>`;
    const footer = $('footer', back);
    let done = false;
    const close = (value) => {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKey, true);
      back.remove();
      resolve(value);
    };
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = `btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''}`;
      el.textContent = b.label;
      el.onclick = async () => {
        if (b.before) {
          const ok = await b.before(back);
          if (ok === false) return;
        }
        close(b.value);
      };
      footer.appendChild(el);
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && !e.shiftKey && !['TEXTAREA', 'SELECT', 'BUTTON'].includes(e.target.tagName)) {
        const primary = buttons.find((b) => b.primary);
        if (primary) {
          e.preventDefault();
          e.stopPropagation();
          footer.children[buttons.indexOf(primary)].click();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    $('[data-close]', back).onclick = () => close(null);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    $('#modalRoot').appendChild(back);
    translate(back);
    onOpen?.(back, close);
    const first = $('input, select, textarea', back);
    (first || footer.lastElementChild)?.focus();
  });
}

export async function confirmDialog(message, { title = t('common.confirm'), ok = t('common.ok'), danger = false } = {}) {
  const v = await modal({
    title,
    body: `<p>${escapeHtml(message)}</p>`,
    buttons: [
      { label: t('common.cancel'), value: false },
      { label: ok, value: true, primary: !danger, danger },
    ],
  });
  return v === true;
}

export async function promptDialog(message, value = '', { title = '', placeholder = '' } = {}) {
  let input;
  const v = await modal({
    title: title || message,
    body: `${title ? `<p>${escapeHtml(message)}</p>` : ''}
      <input type="text" id="promptValue" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('common.ok'), value: 'ok', primary: true },
    ],
    onOpen: (root) => { input = $('#promptValue', root); input.select(); },
  });
  return v === 'ok' ? input.value.trim() : null;
}
