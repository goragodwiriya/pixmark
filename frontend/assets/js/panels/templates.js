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

/** The current layers in picture-relative units. */
function serialise() {
  const W = doc.width, H = doc.height;
  const out = [];
  for (const l of doc.layers) {
    if (l.type === 'image' && /^(data|blob):/.test(l.src)) return { error: t('tpl.unsaved_image', { name: l.name || '' }) };
    const { id, cx, cy, w, h, size, v, ...rest } = l;
    const item = { ...rest, nx: cx / W, ny: cy / H };
    if (l.type === 'image') { item.nw = w / W; item.nh = h / W; }
    if (l.type === 'text') item.nsize = size / W;
    out.push(item);
  }
  return { layers: out };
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
  const W = doc.width, H = doc.height;
  const missing = [];
  let added = 0;
  for (const item of tp.layers || []) {
    const { nx, ny, nw, nh, nsize, ...rest } = item;
    const l = { ...rest, id: uid(), cx: nx * W, cy: ny * H };
    if (l.type === 'image') {
      try {
        const info = await call('lib.files', { paths: [l.src] });
        if (info[0]?.missing) { missing.push(l.name || l.src); continue; }
        l.v = info[0].mod;
        await loadImage(l.src, l.v);
      } catch {
        missing.push(l.name || l.src);
        continue;
      }
      l.w = nw * W;
      l.h = nh * W;
    } else if (l.type === 'text') {
      l.size = Math.max(4, Math.round(nsize * W * 10) / 10);
      l.text = fillTokens(l.text);
    } else {
      continue;
    }
    addLayer(l, { commit: false });
    added++;
  }
  if (added) {
    commit('stamp');
    select(null);
  }
  if (missing.length) toast(t('tpl.missing', { names: missing.join(', ') }), { type: 'error' });
  else if (added) toast(t('tpl.applied', { name: tp.name }), { type: 'ok' });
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
