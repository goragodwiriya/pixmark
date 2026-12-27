// "New design": a ready-made design to fill in, or an empty page of a chosen
// size - a card, a poster, a picture for social media.

import { t, lang } from '../i18n.js';
import { $, modal, toast, toastError } from '../ui.js';
import { escapeHtml, uid } from '../util.js';
import { openDoc } from '../editor/doc.js';
import { confirmDiscard } from '../editor/open.js';
import { developCanvas, makeCanvas } from '../editor/develop.js';
import { buildDesign } from '../editor/gallery.js';
import { DESIGNS, KINDS, typeOf } from '../editor/gallery-pages.js';
import { textMetrics } from '../editor/geometry.js';
import { drawLayers } from '../editor/render.js';
import { defaultDev } from '../editor/pixels.js';
import { setTool } from '../editor/tools.js';
import { view } from '../editor/view.js';
import { PRESETS, SCREEN_DPI, bestDpi, designSize, mmOf } from '../editor/design.js';
import { formHtml, bindForm } from '../ui/form.js';

const KEY = 'pixmark.design';
const DEFAULTS = { start: 'ready', kind: 'all', design: DESIGNS[0].id, unit: 'mm', w: 148, h: 210, dpi: 0, fill: 'solid', color: '#ffffff' };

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

// ── ready-made designs ─────────────────────────────────────────────────────

const THUMB = 300; // px, the longer side

const fill = (design, width) => buildDesign(design, { width, lang, newId: uid, measure: textMetrics });

function galleryHtml() {
  const card = (d, i, name) => `
    <button type="button" class="preset" data-design="${d.id}" aria-label="${escapeHtml(`${name} ${i + 1}`)}"><span class="thumb"></span>
      <small>${d.w} × ${d.h} ${escapeHtml(d.unit === 'mm' ? t('design.mm') : 'px')}</small></button>`;
  return Object.entries(KINDS).map(([kind, types]) => `<section data-kind-of="${kind}">${types.map((type) => {
    const name = t(`gallery.${type}`);
    return `<h4>${escapeHtml(name)}</h4><div class="gallery">${DESIGNS.filter((d) => typeOf(d) === type).map((d, i) => card(d, i, name)).join('')}</div>`;
  }).join('')}</section>`).join('');
}

async function thumbnail(design) {
  const k = THUMB / Math.max(design.w, design.h);
  const W = Math.round(design.w * k), H = Math.round(design.h * k);
  const { background, layers } = fill(design, W);
  const dev = defaultDev();
  Object.assign(dev.background, background);
  const page = await developCanvas(makeCanvas(W, H), W, H, dev);
  const out = makeCanvas(W, H), ctx = out.getContext('2d');
  ctx.drawImage(page, 0, 0);
  drawLayers(ctx, layers, { W, H, base: page, slots: '' });
  return out;
}

/** A ready-made design as the open document, at the best resolution for its size. */
export function openDesign(id) {
  const design = DESIGNS.find((d) => d.id === id);
  const { width, height, dpi } = designSize({ ...design, dpi: bestDpi(design.w, design.h) });
  createDesign({ width, height, dpi, name: t(`gallery.${typeOf(design)}`), ...fill(design, width) });
}

// ── the page ───────────────────────────────────────────────────────────────

/** A page, empty or with layers, as the open document. The colour is the background setting, so it can be changed later. */
export function createDesign({ width, height, dpi, background = {}, layers = [], name = t('design.untitled') }) {
  if (view.cropping) view.cancelCrop();
  setTool('select');
  const dev = defaultDev();
  Object.assign(dev.background, background);
  openDoc({ base: makeCanvas(width, height), width, height, dpi, dev, layers, name, type: 'pixmark', isProject: true });
}

/** Pick with a click; a double-click or Enter opens the design right away. */
function wireGallery(root, s, close) {
  const cards = [...root.querySelectorAll('[data-design]')];
  const pick = (b) => {
    s.design = b.dataset.design;
    cards.forEach((c) => c.classList.toggle('active', c === b));
  };
  for (const b of cards) {
    b.onclick = () => pick(b);
    b.ondblclick = () => { pick(b); close('ok'); };
    b.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); pick(b); close('ok'); } };
  }
  const active = cards.find((b) => b.dataset.design === s.design);
  pick(active);
  if (s.start !== 'empty') setTimeout(() => active.focus());
  (async () => {
    for (const b of cards) {
      if (!root.isConnected) return;
      b.firstElementChild.append(await thumbnail(DESIGNS.find((d) => d.id === b.dataset.design)));
    }
  })().catch(toastError);
}

export async function newDesign() {
  const s = lastUsed();
  if (!DESIGNS.some((d) => d.id === s.design)) s.design = DESIGNS[0].id;
  if (!KINDS[s.kind]) s.kind = 'all';
  const empty = (g) => g('start') === 'empty';
  const { html, fields } = formHtml([{
    fields: [
      { type: 'seg', key: 'start', wide: true, options: [['ready', 'design.ready'], ['empty', 'design.empty']] },
      { type: 'seg', key: 'kind', wide: true, options: ['all', ...Object.keys(KINDS)].map((k) => [k, `gallery.${k}`]), when: (g) => !empty(g) },
      { type: 'raw', html: `<div data-gallery>${galleryHtml()}</div>`, when: (g) => !empty(g) },
      { type: 'seg', key: 'unit', label: 'design.unit', options: [['mm', 'design.print'], ['px', 'design.screen']], when: empty },
      { type: 'raw', html: '<div class="presets" data-presets></div>', when: empty },
      { type: 'number', key: 'w', label: 'design.width', min: 1, step: 'any', after: '<span class="unit" data-unit></span>', when: empty },
      { type: 'number', key: 'h', label: 'design.height', min: 1, step: 'any', after: '<span class="unit" data-unit></span>', when: empty },
      { type: 'select', key: 'dpi', label: 'design.dpi', options: [[0, 'design.dpi_auto'], [300, '300 dpi'], [200, '200 dpi'], [150, '150 dpi'], [100, '100 dpi']], when: (g) => empty(g) && g('unit') === 'mm' },
      { type: 'seg', key: 'fill', label: 'design.background', options: [['solid', 'design.solid'], ['transparent', 'design.transparent']], when: empty },
      { type: 'color', key: 'color', label: 'props.color', when: (g) => empty(g) && g('fill') === 'solid' },
      { type: 'buttons', items: [{ act: 'swap', text: 'design.swap', icon: 'rotate-right' }], when: empty },
      { type: 'raw', html: '<p class="hint" data-info></p>', when: empty },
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
          const { error } = s.start === 'empty' ? sizeOf(s) : {};
          if (error) toast(t(`design.too_${error}`), { type: 'error' });
          return !error;
        },
      },
    ],
    onOpen: (root, close) => {
      wireGallery(root, s, close);
      const list = $('[data-presets]', root), info = $('[data-info]', root);
      const update = () => {
        root.querySelectorAll('[data-unit]').forEach((el) => { el.textContent = s.unit === 'mm' ? t('design.mm') : 'px'; });
        list.querySelectorAll('.preset').forEach((b) => b.classList.toggle('active', Number(b.dataset.w) === s.w && Number(b.dataset.h) === s.h));
        const d = sizeOf(s);
        info.textContent = d.error ? t(`design.too_${d.error}`)
          : `${d.width} × ${d.height} px${s.unit === 'mm' ? ` · ${d.dpi} dpi` : ''}`;
        info.classList.toggle('warn', !!d.error);
        root.querySelectorAll('[data-kind-of]').forEach((el) => { el.hidden = s.kind !== 'all' && el.dataset.kindOf !== s.kind; });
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
  if (s.start === 'empty') createDesign({ ...sizeOf(s), background: s.fill === 'solid' ? { type: 'solid', color: s.color } : {} });
  else openDesign(s.design);
}
