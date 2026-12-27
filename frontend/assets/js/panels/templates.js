// Stamps (templates): the layers of one picture saved by name, to be put on
// the next picture in one click - "สำเนาถูกต้อง", the signature, the date.
//
// Positions and sizes are stored relative to the picture's width and height
// so a stamp fits pictures of any resolution. Picture layers keep only the
// path of their file; text may hold {date} tokens filled in when applied.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { icon, toast, toastError, promptDialog, confirmDialog } from '../ui.js';
import { escapeHtml, fillTokens, uid } from '../util.js';
import { doc, events, addLayer, commit, select } from '../editor/doc.js';
import { renew } from '../editor/arrange.js';
import { loadImage } from '../editor/images.js';

let root = null;

export function initTemplates(el) {
  root = el;
  root.addEventListener('click', onClick);
  events.on('open', render);
  events.on('history', render);
  render();
}

function render() {
  const list = app.templates || [];
  const canSave = doc.open && doc.layers.length > 0;
  root.innerHTML = `
  <div class="panel">
    <h3>${icon('stamp')}${escapeHtml(t('tpl.title'))}</h3>
    ${list.length ? `<div class="tpl-list">${list.map((tp) => `
      <div class="tpl" title="${escapeHtml(tp.name)}">
        <div class="grow"><div class="name">${escapeHtml(tp.name)}</div>
          <div class="meta">${escapeHtml(t('tpl.layers', { n: countLayers(tp) }))}</div></div>
        <button class="btn small primary" data-apply="${tp.id}" ${doc.open ? '' : 'disabled'}>${escapeHtml(t('tpl.apply'))}</button>
        <button class="icon-btn small" data-menu="${tp.id}" title="${escapeHtml(t('tpl.menu'))}">${icon('more', 'icon-sm')}</button>
      </div>`).join('')}</div>` : `<p class="hint">${escapeHtml(t('tpl.empty'))}</p>`}
    <button class="btn small block" data-save ${canSave ? '' : 'disabled'}>${icon('plus', 'icon-sm')}${escapeHtml(t('tpl.save'))}</button>
    <p class="hint">${escapeHtml(t('tpl.tokens'))}</p>
  </div>`;
}

function countLayers(tp) {
  return Array.isArray(tp.layers) ? tp.layers.length : 0;
}

/**
 * The current layers, with the picture size they were made on (W, H), so
 * they can be fitted to a picture of any size. Pictures in memory (pasted,
 * not saved) cannot be kept.
 */
function serialise() {
  const out = [];
  for (const l of doc.layers) {
    if ((l.type === 'image' || l.type === 'watermark') && l.src && /^(data|blob):/.test(l.src)) {
      return { error: t('tpl.unsaved_image', { name: l.name || '' }) };
    }
    // The id is only kept to tie arrows of notes to each other.
    const { v, ...rest } = l;
    out.push({ ...rest, W: doc.width, H: doc.height });
  }
  return { layers: out };
}

const SIZE_KEYS = ['w', 'h', 'size', 'stroke', 'strokeWidth', 'width', 'shadowBlur', 'shadowX', 'shadowY', 'border', 'labelSize'];

/** One stored layer fitted to a W×H picture (old and new stamp formats). */
function fitLayer(item, W, H) {
  if (item.nx !== undefined) {
    // Stamps saved by the first version: relative numbers.
    const { nx, ny, nw, nh, nsize, ...rest } = item;
    const l = { ...rest, cx: nx * W, cy: ny * H };
    if (nw !== undefined) { l.w = nw * W; l.h = nh * W; }
    if (nsize !== undefined) l.size = Math.max(4, Math.round(nsize * W * 10) / 10);
    return l;
  }
  const { W: W0 = W, H: H0 = H, ...l } = item;
  const kx = W / W0, ky = H / H0, k = kx;
  if (l.type === 'line') {
    l.x1 *= kx; l.x2 *= kx; l.y1 *= ky; l.y2 *= ky;
  } else if (l.type !== 'watermark') {
    l.cx *= kx; l.cy *= ky;
  }
  if (l.type !== 'watermark') for (const key of SIZE_KEYS) if (typeof l[key] === 'number') l[key] *= k;
  if (l.erase) l.erase = l.erase.map((e) => ({ ...e, size: e.size * k }));
  return l;
}

/**
 * The layers of a stamp for a W×H picture, pictures loaded. missing lists
 * pictures whose files are gone.
 */
export async function templateLayers(tp, W, H) {
  const layers = [];
  const missing = [];
  for (const item of tp.layers || []) {
    const l = fitLayer(structuredClone(item), W, H);
    l.id ||= uid();
    if (l.type === 'text') l.text = fillTokens(l.text);
    if ((l.type === 'image' || (l.type === 'watermark' && l.mode === 'image')) && l.src) {
      try {
        const info = await call('lib.files', { paths: [l.src] });
        if (info[0]?.missing) { missing.push(l.name || l.src); continue; }
        l.v = info[0].mod;
        await loadImage(l.src, l.v);
      } catch {
        missing.push(l.name || l.src);
        continue;
      }
    }
    layers.push(l);
  }
  for (const l of layers) if (l.connect && !layers.some((x) => x.id === l.connect)) l.connect = null;
  return { layers: renew(layers, uid), missing };
}

async function saveTemplate(existing = null) {
  const { layers, error } = serialise();
  if (error) return toast(error, { type: 'error' });
  const name = existing ? existing.name : await promptDialog(t('tpl.name_prompt'), t('tpl.default_name'), { title: t('tpl.save') });
  if (!name) return;
  try {
    const saved = await call('tpl.save', { template: { id: existing?.id || '', name, layers } });
    app.templates = await call('tpl.list');
    render();
    toast(t(existing ? 'tpl.updated' : 'tpl.saved', { name: saved.name }), { type: 'ok' });
  } catch (err) { toastError(err); }
}

export async function applyTemplate(id) {
  const tp = (app.templates || []).find((x) => x.id === id);
  if (!tp || !doc.open) return;
  const { layers, missing } = await templateLayers(tp, doc.width, doc.height);
  for (const l of layers) {
    if (l.type === 'watermark') doc.layers = doc.layers.filter((x) => x.type !== 'watermark');
    addLayer(l, { commit: false, select: false });
  }
  if (layers.length) {
    commit('stamp');
    select(null);
  }
  if (missing.length) toast(t('tpl.missing', { names: missing.join(', ') }), { type: 'error' });
  else if (layers.length) toast(t('tpl.applied', { name: tp.name }), { type: 'ok' });
}

async function menu(id) {
  const tp = (app.templates || []).find((x) => x.id === id);
  if (!tp) return;
  const { modal } = await import('../ui.js');
  const choice = await modal({
    title: tp.name,
    body: `<p class="hint">${escapeHtml(t('tpl.menu_hint'))}</p>`,
    buttons: [
      { label: t('tpl.delete'), value: 'delete', danger: true },
      { label: t('tpl.rename'), value: 'rename' },
      { label: t('tpl.update'), value: 'update', primary: doc.open && doc.layers.length > 0 },
    ],
  });
  try {
    if (choice === 'delete') {
      if (!(await confirmDialog(t('tpl.delete_confirm', { name: tp.name }), { ok: t('tpl.delete'), danger: true }))) return;
      await call('tpl.delete', { id });
    } else if (choice === 'rename') {
      const name = await promptDialog(t('tpl.rename'), tp.name);
      if (!name) return;
      await call('tpl.save', { template: { ...tp, name } });
    } else if (choice === 'update') {
      if (!doc.open || !doc.layers.length) return toast(t('tpl.nothing'), { type: 'error' });
      if (!(await confirmDialog(t('tpl.update_confirm', { name: tp.name })))) return;
      return saveTemplate(tp);
    } else {
      return;
    }
    app.templates = await call('tpl.list');
    render();
  } catch (err) { toastError(err); }
}

function onClick(e) {
  const a = e.target.closest('[data-apply]');
  if (a) return applyTemplate(a.dataset.apply);
  const m = e.target.closest('[data-menu]');
  if (m) return menu(m.dataset.menu);
  if (e.target.closest('[data-save]')) return saveTemplate();
}

export const renderTemplates = () => render();
