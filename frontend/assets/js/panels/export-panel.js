// The export panel: format, size and quality with an estimate of the file
// size, slicing into tiles, and batch work on many files.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { icon, toast, toastError } from '../ui.js';
import { escapeHtml, formatBytes, debounce, splitExt } from '../util.js';
import { doc, docFile, events } from '../editor/doc.js';
import { view } from '../editor/view.js';
import { formHtml, bindForm } from '../ui/form.js';
import {
  FORMATS, exportPrefs, rememberPrefs, exportPicture, estimateSize, sliceGrid, saveSlices, copyCanvas, finishedCanvas, suggestedPath,
} from '../dialogs/save.js';
import { openBatch } from '../dialogs/batch.js';
import { printDialog } from '../dialogs/print.js';

const state = { name: '', dest: 'next', slices: 0, turn: false, preview: true };

function resetName() {
  Object.assign(state, exportPrefs());
  const [stem] = splitExt(doc.name || 'image');
  state.name = `${stem}${state.suffix || ''}`;
  state.dest = docFile() && state.next !== false ? 'next' : 'choose';
}

const lossy = () => ['jpg', 'webp', 'avif', 'pdf'].includes(state.format);

const source = {
  get: (key) => state[key],
  set: (key, value, final) => {
    state[key] = value;
    if (['format', 'quality', 'pdfPage', 'scale', 'background'].includes(key) && final) {
      rememberPrefs({ format: state.format, quality: state.quality, pdfPage: state.pdfPage, scale: state.scale, background: state.background });
    }
    if (['slices', 'turn', 'preview'].includes(key)) showSlices();
    changed();
  },
};

let changed = () => {};

function showSlices() {
  if (!doc.open || !state.slices || !state.preview || !panelVisible()) { view.setSlice(null); return; }
  view.setSlice(sliceGrid(state.slices, state.turn));
}

let panelEl = null;
const panelVisible = () => panelEl && !panelEl.hidden;

export function exportPanel(el) {
  panelEl = el;
  const { html, fields } = formHtml([
    {
      title: 'panel.export', icon: 'export', fields: [
        { type: 'seg', key: 'format', wide: true, options: FORMATS.map((f) => [f, f.toUpperCase()]) },
        { type: 'text', key: 'name', label: 'export.name' },
        { type: 'slider', key: 'scale', label: 'export.scale', min: 10, max: 400, step: 5, def: 100, unit: '%' },
        { type: 'raw', html: '<p class="hint" data-px></p>' },
        { type: 'slider', key: 'quality', label: 'save.quality', min: 10, max: 100, def: 92, when: lossy },
        { type: 'color', key: 'background', label: 'export.background', swatches: false, when: () => state.format === 'jpg' || state.format === 'pdf' },
        { type: 'select', key: 'pdfPage', label: 'save.page', options: [['a4-card', 'save.page_card'], ['a4', 'save.page_a4'], ['image', 'save.page_image']], when: () => state.format === 'pdf' && !doc.dpi },
        { type: 'select', key: 'pdfPage', label: 'save.page', options: [['real', 'save.page_real'], ['a4', 'save.page_a4']], when: () => state.format === 'pdf' && !!doc.dpi },
        { type: 'raw', html: `<div class="estimate"><span>${escapeHtml(t('export.estimate'))}</span><b data-estimate>—</b></div>` },
        { type: 'seg', key: 'dest', wide: true, options: [['next', 'export.next'], ['choose', app.mode === 'serve' ? 'save.download' : 'save.choose']] },
        { type: 'raw', html: '<p class="hint path-hint" data-path></p>' },
        { type: 'buttons', items: [
          { act: 'save', text: 'save.save', icon: 'save', primary: true },
          { act: 'copy', text: 'top.copy', icon: 'copy' },
          { act: 'print', text: 'top.print', icon: 'print' },
        ] },
      ],
    },
    {
      title: 'slice.title', icon: 'grid', fields: [
        { type: 'seg', key: 'slices', wide: true, numeric: true, options: [[0, 'slice.off'], [2, '2'], [4, '4'], [6, '6'], [8, '8'], [9, '9']] },
        { type: 'toggle', key: 'turn', label: 'slice.turn', when: () => state.slices > 0 },
        { type: 'toggle', key: 'preview', label: 'slice.preview', when: () => state.slices > 0 },
        { type: 'buttons', items: [{ act: 'slice', text: 'slice.save', icon: 'grid', primary: true }], when: () => state.slices > 0 },
        { type: 'hint', text: 'slice.hint' },
      ],
    },
    {
      title: 'batch.title', icon: 'layers', fields: [
        { type: 'hint', text: 'batch.hint' },
        { type: 'buttons', items: [{ act: 'batch', text: 'batch.open', icon: 'layers' }] },
      ],
    },
  ]);
  el.innerHTML = html;
  const sync = bindForm(el, fields, source, async (act) => {
    try {
      if (act === 'save') {
        const fileName = `${state.name || 'image'}`;
        await exportPicture({ ...state, fileName, dest: state.dest });
      } else if (act === 'copy') {
        await copyCanvas(await finishedCanvas('png', state.scale));
      } else if (act === 'print') {
        await printDialog();
      } else if (act === 'slice') {
        const dir = await saveSlices({ ...sliceGrid(state.slices, state.turn), format: state.format, quality: state.quality, scale: state.scale, background: state.background });
        if (dir) {
          toast(t('slice.done', { dir }), {
            type: 'ok', ms: 7000,
            action: { label: t('lib.reveal'), run: () => call('lib.reveal', { path: dir }).catch(toastError) },
          });
        }
      } else if (act === 'batch') {
        openBatch();
      }
    } catch (err) { toastError(err); }
  });

  let seq = 0;
  const estimate = debounce(async () => {
    const out = el.querySelector('[data-estimate]');
    if (!doc.open || !panelVisible()) return;
    const my = ++seq;
    out.textContent = '…';
    try {
      const bytes = await estimateSize(state.format, state.quality, state.scale, state.background);
      if (my === seq) out.textContent = formatBytes(bytes);
    } catch {
      if (my === seq) out.textContent = '—';
    }
  }, 700);

  const info = () => {
    const w = Math.round(doc.width * state.scale / 100), h = Math.round(doc.height * state.scale / 100);
    el.querySelector('[data-px]').textContent = doc.open ? `${w} × ${h} px` : '';
    el.querySelector('[data-path]').textContent = doc.open && state.dest === 'next' && docFile()
      ? suggestedPath({ ...state, fileName: state.name }, state.format) : '';
    el.querySelectorAll('[data-act]').forEach((b) => { if (b.dataset.act !== 'batch') b.disabled = !doc.open; });
  };

  changed = () => { sync(); info(); estimate(); };
  events.on('open', () => { resetName(); if (panelVisible()) changed(); });
  events.on('history', () => { if (panelVisible()) estimate(); });
  resetName();
  return () => { sync(); info(); estimate(); showSlices(); };
}

events.on('open', () => view.setSlice(null));
export const _onHide = () => view.setSlice(null);
