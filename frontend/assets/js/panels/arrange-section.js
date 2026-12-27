// The "arrange" part of the layers panel: what can be done with the layers
// that are selected. Shown only while something is.

import { t } from '../i18n.js';
import { icon } from '../ui.js';
import { escapeHtml } from '../util.js';
import { doc } from '../editor/doc.js';
import * as picked from '../editor/selection.js';

/** [kind, icon]: in the order of the buttons. */
export const ALIGN_BUTTONS = [
  ['left', 'obj-left'], ['center', 'obj-center'], ['right', 'obj-right'],
  ['top', 'obj-top'], ['middle', 'obj-middle'], ['bottom', 'obj-bottom'],
];

let toPage = false; // several layers: line them up with the page, not each other

const button = (act, arg, ic, title, text = '') => `
  <button class="btn small" data-act="${act}" data-arg="${arg}" title="${escapeHtml(t(title))}">${icon(ic, 'icon-sm')}${text ? `<span>${escapeHtml(t(text))}</span>` : ''}</button>`;

export function arrangeHtml() {
  return `
    <div class="panel" data-arrange hidden>
      <h3>${icon('group')}${escapeHtml(t('arrange.title'))}<span class="spacer"></span><span class="hint" data-picked></span></h3>
      <div class="row" data-to-row><label>${escapeHtml(t('arrange.to'))}</label>
        <div class="seg">${[[false, 'arrange.to_selection'], [true, 'arrange.to_page']].map(([v, s]) => `<button data-act="align-to" data-arg="${v}">${escapeHtml(t(s))}</button>`).join('')}</div></div>
      <div class="icon-row">${ALIGN_BUTTONS.map(([kind, ic]) => button('align', kind, ic, `arrange.${kind}`)).join('')}</div>
      <div class="icon-row">
        ${button('space', 'x', 'space-x', 'arrange.space_x')}${button('space', 'y', 'space-y', 'arrange.space_y')}
        ${button('order', 'top', 'to-top', 'arrange.top_most')}${button('order', 'up', 'up', 'props.up')}
        ${button('order', 'down', 'down', 'props.down')}${button('order', 'bottom', 'to-bottom', 'arrange.bottom_most')}
      </div>
      <div class="btn-row">
        ${button('group', '', 'group', 'keys.group', 'arrange.group')}
        ${button('ungroup', '', 'ungroup', 'arrange.ungroup', 'arrange.ungroup')}
      </div>
      <p class="hint" data-space-hint>${escapeHtml(t('arrange.space_hint'))}</p>
    </div>`;
}

export function arrangeAct(act, arg) {
  switch (act) {
    case 'align-to': toPage = arg === 'true'; syncArrange(document.querySelector('[data-page="layers"]')); break;
    case 'align': picked.align(arg, { toPage }); break;
    case 'space': picked.distribute(arg); break;
    case 'order': picked.order(arg); break;
    case 'group': picked.group(); break;
    case 'ungroup': picked.ungroup(); break;
  }
}

export function syncArrange(el) {
  const box = el.querySelector('[data-arrange]');
  const n = doc.selectedIds.length;
  box.hidden = !n;
  if (!n) return;
  const can = picked.abilities();
  const set = (sel, off) => box.querySelectorAll(sel).forEach((b) => { b.disabled = off; });
  box.querySelector('[data-picked]').textContent = t('arrange.count', { n });
  box.querySelector('[data-to-row]').hidden = can.units < 2;
  box.querySelectorAll('[data-act="align-to"]').forEach((b) => b.classList.toggle('active', (b.dataset.arg === 'true') === toPage));
  box.querySelectorAll('[data-act="align"]').forEach((b) => { b.title = t(`arrange.${toPage || can.units < 2 ? 'page_' : ''}${b.dataset.arg}`); });
  set('[data-act="align"]', !can.align);
  set('[data-act="space"]', !can.distribute);
  set('[data-act="group"]', !can.group);
  set('[data-act="ungroup"]', !can.ungroup);
  box.querySelector('[data-space-hint]').hidden = can.units < 2 || can.distribute;
}
