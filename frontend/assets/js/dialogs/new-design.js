// "New design": an empty page of a chosen size - a card, a poster, a picture
// for social media - to put text, shapes and pictures on.

import { t } from '../i18n.js';
import { $, modal, toast } from '../ui.js';
import { escapeHtml } from '../util.js';
import { openDoc } from '../editor/doc.js';
import { confirmDiscard } from '../editor/open.js';
import { makeCanvas } from '../editor/develop.js';
import { defaultDev } from '../editor/pixels.js';
import { setTool } from '../editor/tools.js';
import { view } from '../editor/view.js';
import { PRESETS, SCREEN_DPI, bestDpi, designSize, mmOf } from '../editor/design.js';
import { formHtml, bindForm } from '../ui/form.js';

const KEY = 'pixmark.design';
const DEFAULTS = { unit: 'mm', w: 148, h: 210, dpi: 0, fill: 'solid', color: '#ffffff' };

function lastUsed() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}

const round1 = (n) => Math.round(n * 10) / 10;

/** The canvas for the values in the dialog (dpi 0 = the best that fits). */
const sizeOf = (s) => designSize({ ...s, dpi: s.dpi || bestDpi(s.w, s.h) });

function presetsHtml(unit) {
  return PRESETS[unit].map(([id, w, h]) => {
    const k = 38 / Math.max(w, h);
    return `<button type="button" class="preset" data-w="${w}" data-h="${h}">
      <span class="sheet"><i style="width:${Math.round(w * k)}px;height:${Math.round(h * k)}px"></i></span>
      <b>${escapeHtml(t(`design.${id}`))}</b><small>${w} × ${h}</small></button>`;
  }).join('');
}

/** An empty page as the open document. The colour is the background setting, so it can be changed later. */
export function createDesign({ width, height, dpi, fill, color }) {
  if (view.cropping) view.cancelCrop();
  setTool('select');
  const dev = defaultDev();
  if (fill === 'solid') Object.assign(dev.background, { type: 'solid', color });
  openDoc({ base: makeCanvas(width, height), width, height, dpi, dev, name: t('design.untitled'), type: 'pixmark', isProject: true });
}

export async function newDesign() {
  const s = lastUsed();
  const { html, fields } = formHtml([{
    fields: [
      { type: 'seg', key: 'unit', label: 'design.unit', options: [['mm', 'design.print'], ['px', 'design.screen']] },
      { type: 'raw', html: '<div class="presets" data-presets></div>' },
      { type: 'number', key: 'w', label: 'design.width', min: 1, step: 'any', after: '<span class="unit" data-unit></span>' },
      { type: 'number', key: 'h', label: 'design.height', min: 1, step: 'any', after: '<span class="unit" data-unit></span>' },
      { type: 'select', key: 'dpi', label: 'design.dpi', options: [[0, 'design.dpi_auto'], [300, '300 dpi'], [200, '200 dpi'], [150, '150 dpi'], [100, '100 dpi']], when: (g) => g('unit') === 'mm' },
      { type: 'seg', key: 'fill', label: 'design.background', options: [['solid', 'design.solid'], ['transparent', 'design.transparent']] },
      { type: 'color', key: 'color', label: 'props.color', when: (g) => g('fill') === 'solid' },
      { type: 'buttons', items: [{ act: 'swap', text: 'design.swap', icon: 'rotate-right' }] },
      { type: 'raw', html: '<p class="hint" data-info></p>' },
    ],
  }]);
  const v = await modal({
    title: t('design.title'),
    wide: true,
    body: `<div class="design-dlg">${html}</div>`,
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: t('design.create'), value: 'ok', primary: true,
        before: () => {
          const { error } = sizeOf(s);
          if (error) toast(t(`design.too_${error}`), { type: 'error' });
          return !error;
        },
      },
    ],
    onOpen: (root) => {
      const list = $('[data-presets]', root), info = $('[data-info]', root);
      const update = () => {
        root.querySelectorAll('[data-unit]').forEach((el) => { el.textContent = s.unit === 'mm' ? t('design.mm') : 'px'; });
        list.querySelectorAll('.preset').forEach((b) => b.classList.toggle('active', Number(b.dataset.w) === s.w && Number(b.dataset.h) === s.h));
        const d = sizeOf(s);
        info.textContent = d.error ? t(`design.too_${d.error}`)
          : `${d.width} × ${d.height} px${s.unit === 'mm' ? ` · ${d.dpi} dpi` : ''}`;
        info.classList.toggle('warn', !!d.error);
      };
      const sync = bindForm(root, fields, {
        get: (k) => s[k],
        set: (k, value) => {
          if (k === 'unit' && value !== s.unit) {
            // The same size in the other unit.
            const turn = value === 'mm' ? (n) => round1(mmOf(n, SCREEN_DPI)) : (n) => Math.round((n / 25.4) * SCREEN_DPI);
            s.w = turn(s.w);
            s.h = turn(s.h);
          }
          s[k] = k === 'dpi' ? Number(value) : value;
          if (k === 'unit') list.innerHTML = presetsHtml(s.unit);
          update();
        },
      }, (act) => {
        if (act !== 'swap') return;
        [s.w, s.h] = [s.h, s.w];
        sync();
        update();
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('.preset');
        if (!b) return;
        s.w = Number(b.dataset.w);
        s.h = Number(b.dataset.h);
        sync();
        update();
      });
      list.innerHTML = presetsHtml(s.unit);
      sync();
      update();
    },
  });
  if (v !== 'ok' || !(await confirmDiscard())) return;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ }
  createDesign({ ...sizeOf(s), fill: s.fill, color: s.color });
}
