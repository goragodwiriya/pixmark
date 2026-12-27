// Getting pictures in: files, the web, the clipboard. The base
// picture is never copied anywhere - a file is shown from where it is; a
// pasted or downloaded picture stays in memory until it is saved.

import { app, call, isDesktop } from '../api.js';
import { t } from '../i18n.js';
import { $, modal, toast, toastError, confirmDialog } from '../ui.js';
import { basename, base64ToBlob, blobToBase64, blobToDataURL, escapeHtml, isProjectFile } from '../util.js';
import { doc, openDoc, isDirty } from './doc.js';
import { loadImage } from './images.js';
import { placeImage, fillSlot } from './actions.js';
import { view } from './view.js';
import { isEditing, commitEdit } from './text-edit.js';
import { loadProject } from './project.js';
import { refreshLibrary } from '../panels/library.js';

export async function confirmDiscard() {
  if (isEditing()) commitEdit();
  if (!isDirty()) return true;
  return confirmDialog(t('open.discard'), { ok: t('open.discard_ok'), danger: true });
}

const typeOf = (name) => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase().replace('jpeg', 'jpg');

/** Open a file as the base picture, or a work file. */
export async function openPath(path, version = 0, { force = false } = {}) {
  if (!force && !(await confirmDiscard())) return;
  try {
    if (isProjectFile(path)) {
      await loadProject({ path, name: basename(path) });
      refreshLibrary();
      return;
    }
    const entry = await call('file.opened', { path });
    const img = await loadImage(path, entry.mod || version);
    openDoc({ base: img, width: img.naturalWidth, height: img.naturalHeight, path, name: basename(path), mod: entry.mod, type: typeOf(path) });
    refreshLibrary();
  } catch (err) { toastError(err); }
}

/** Open a picture (or work file) that has no path: pasted, downloaded, picked in the browser. */
export async function openBlob(blob, name, { force = false } = {}) {
  if (!force && !(await confirmDiscard())) return;
  try {
    if (isProjectFile(name)) return await loadProject({ data: await blobToBase64(blob), name });
    const url = await blobToDataURL(blob);
    const img = await loadImage(url);
    const type = (blob.type || '').split('/')[1]?.replace('jpeg', 'jpg') || typeOf(name || '');
    openDoc({ base: img, width: img.naturalWidth, height: img.naturalHeight, path: '', name: name || t('open.pasted_name'), type });
  } catch (err) { toastError(err); }
}

/** A canvas as a new unsaved picture ("duplicate", slices). */
export async function openCanvas(canvas, name, { force = false } = {}) {
  if (!force && !(await confirmDiscard())) return;
  openDoc({ base: canvas, width: canvas.width, height: canvas.height, path: '', name, type: 'png' });
}

export async function openDialog() {
  if (app.mode === 'serve') {
    const input = $('#fileInput');
    delete input.dataset.place;
    input.accept = 'image/*,.pixmark';
    return input.click();
  }
  try {
    const [path] = await call('file.pick', { title: t('top.open'), projects: true });
    if (path) openPath(path);
  } catch (err) { toastError(err); }
}

/**
 * Pick pictures to put on top. With returnOnly the first one is returned as
 * {src, v, name} instead (the watermark panel).
 */
/** Choose the picture of a slot. */
export async function pickForSlot(id) {
  try {
    const p = await pickImages({ single: true, returnOnly: true });
    if (p) await fillSlot(id, p.src, { version: p.v, name: p.name });
  } catch (err) { toastError(err); }
}

export async function pickImages({ single = false, returnOnly = false } = {}) {
  if (!doc.open && !returnOnly) return null;
  if (app.mode === 'serve') {
    const input = $('#fileInput');
    return new Promise((resolve) => {
      input.dataset.place = returnOnly ? 'return' : '1';
      input.multiple = !single;
      input.accept = 'image/*';
      const done = async () => {
        input.removeEventListener('change', done, true);
        const files = [...input.files];
        input.multiple = false;
        if (!files.length) return resolve(null);
        if (returnOnly) {
          const src = await blobToDataURL(files[0]);
          input.value = '';
          return resolve({ src, v: 0, name: files[0].name });
        }
        resolve(true);
      };
      input.addEventListener('change', done, true);
      input.click();
    });
  }
  const paths = await call('file.pick', { title: t('tool.image'), multiple: !single });
  if (!paths?.length) return null;
  if (returnOnly) {
    const [info] = await call('lib.files', { paths: [paths[0]] });
    return { src: paths[0], v: info?.mod || 0, name: basename(paths[0]) };
  }
  let i = 0;
  for (const path of paths) {
    const c = view.visibleCentre();
    await placeImage(path, { at: i ? { x: c.x + i * 24, y: c.y + i * 24 } : null });
    i++;
  }
  return true;
}

// ── from the web ───────────────────────────────────────────────────────────

export async function openUrl() {
  let input;
  let asLayer = false;
  const v = await modal({
    title: t('open.url'),
    body: `<p class="hint">${escapeHtml(t('open.url_hint'))}</p>
      <input type="text" id="urlValue" placeholder="https://…">
      ${doc.open ? `<label class="row toggle" style="margin-top:10px"><input type="checkbox" id="urlLayer"><span>${escapeHtml(t('open.as_layer'))}</span></label>` : ''}`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('open.fetch'), value: 'ok', primary: true },
    ],
    onOpen: (root) => {
      input = $('#urlValue', root);
      $('#urlLayer', root)?.addEventListener('change', (e) => { asLayer = e.target.checked; });
    },
  });
  if (v !== 'ok') return;
  const url = input.value.trim();
  if (!url) return;
  try {
    toast(t('open.fetching'));
    const res = await call('net.fetch', { url });
    const blob = base64ToBlob(res.data, res.type);
    if (asLayer && doc.open) {
      await placeImage(await blobToDataURL(blob), { name: res.name });
    } else {
      await openBlob(blob, res.name);
    }
  } catch (err) { toastError(err); }
}

// ── clipboard ──────────────────────────────────────────────────────────────

/** On an open picture, ask whether the pasted one goes on top or opens on its own. */
async function pasteChoice(forceNew) {
  if (!doc.open || forceNew) return 'new';
  return modal({
    title: t('paste.title'),
    body: `<p>${escapeHtml(t('paste.body'))}</p>`,
    buttons: [
      { label: t('paste.new'), value: 'new' },
      { label: t('paste.layer'), value: 'layer', primary: true },
    ],
  });
}

/** A pasted picture (the bytes). */
export async function pastePicture(blob, { forceNew = false } = {}) {
  const choice = await pasteChoice(forceNew);
  if (choice === 'layer') return placeImage(await blobToDataURL(blob), { name: t('layer.pasted') }).catch(toastError);
  if (choice === 'new') return openBlob(blob, t('open.pasted_name'));
}

/** A picture file copied in a file manager: it keeps its path. */
async function pasteFile(path, { forceNew = false } = {}) {
  const choice = await pasteChoice(forceNew);
  if (choice === 'layer') return placeImage(path).catch(toastError);
  if (choice === 'new') return openPath(path);
}

/**
 * The "paste" button and, in the window, Ctrl+V. The window's webview does
 * not hand pictures to the page, so there Go reads the clipboard.
 */
export async function pasteFromClipboard(opts = {}) {
  if (isDesktop()) {
    try {
      const res = await call('clip.read');
      if (res?.png) return pastePicture(base64ToBlob(res.png, 'image/png'), opts);
      if (res?.paths?.length) return pasteFile(res.paths[0], opts);
      toast(t('paste.none'), { type: 'error' });
    } catch (err) { toastError(err); }
    return;
  }
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((x) => x.startsWith('image/'));
        if (type) return pastePicture(await item.getType(type), opts);
      }
    }
    toast(t('paste.none'), { type: 'error' });
  } catch {
    toast(t('paste.use_keys'), {});
  }
}
