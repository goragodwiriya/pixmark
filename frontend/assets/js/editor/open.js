// Getting pictures in: files, the web, the camera, the clipboard. The base
// picture is never copied anywhere - a file is shown from where it is; a
// pasted or downloaded picture stays in memory until it is saved.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { $, modal, toast, toastError, confirmDialog } from '../ui.js';
import { basename, blobToDataURL, escapeHtml } from '../util.js';
import { doc, openDoc, isDirty } from './doc.js';
import { loadImage } from './images.js';
import { placeImage } from './actions.js';
import { view } from './view.js';
import { isEditing, commitEdit } from './text-edit.js';
import { refreshLibrary } from '../panels/library.js';

export async function confirmDiscard() {
  if (isEditing()) commitEdit();
  if (!isDirty()) return true;
  return confirmDialog(t('open.discard'), { ok: t('open.discard_ok'), danger: true });
}

const typeOf = (name) => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase().replace('jpeg', 'jpg');

/** Open a file as the base picture. */
export async function openPath(path, version = 0, { force = false } = {}) {
  if (!force && !(await confirmDiscard())) return;
  try {
    const entry = await call('file.opened', { path });
    const img = await loadImage(path, entry.mod || version);
    openDoc({ base: img, width: img.naturalWidth, height: img.naturalHeight, path, name: basename(path), mod: entry.mod, type: typeOf(path) });
    refreshLibrary();
  } catch (err) { toastError(err); }
}

/** Open a picture that has no file (pasted, downloaded, picked in the browser). */
export async function openBlob(blob, name, { force = false } = {}) {
  if (!force && !(await confirmDiscard())) return;
  try {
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
    return input.click();
  }
  try {
    const [path] = await call('file.pick', { title: t('top.open') });
    if (path) openPath(path);
  } catch (err) { toastError(err); }
}

/**
 * Pick pictures to put on top. With returnOnly the first one is returned as
 * {src, v, name} instead (the watermark panel).
 */
export async function pickImages({ single = false, returnOnly = false } = {}) {
  if (!doc.open && !returnOnly) return null;
  if (app.mode === 'serve') {
    const input = $('#fileInput');
    return new Promise((resolve) => {
      input.dataset.place = returnOnly ? 'return' : '1';
      input.multiple = !single;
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
    await placeImage(path, { at: { x: c.x + i * 24, y: c.y + i * 24 } });
    i++;
  }
  return true;
}

// ── from the web ───────────────────────────────────────────────────────────

function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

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

// ── camera ─────────────────────────────────────────────────────────────────

export async function openCamera() {
  let stream = null;
  let video;
  const stop = () => stream?.getTracks().forEach((tr) => tr.stop());
  const v = await modal({
    title: t('open.camera'),
    wide: true,
    body: `<div class="camera-box"><video id="camVideo" autoplay playsinline muted></video><p class="hint" id="camMsg"></p></div>
      ${doc.open ? `<label class="row toggle"><input type="checkbox" id="camLayer"><span>${escapeHtml(t('open.as_layer'))}</span></label>` : ''}`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('open.snap'), value: 'snap', primary: true },
    ],
    onOpen: async (root) => {
      video = $('#camVideo', root);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        video.srcObject = stream;
      } catch (err) {
        $('#camMsg', root).textContent = `${t('open.camera_error')} (${err.message || err})`;
      }
      root._asLayer = () => $('#camLayer', root)?.checked;
    },
  });
  try {
    if (v !== 'snap' || !video?.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    const asLayer = document.querySelector('#camLayer')?.checked;
    const name = `camera-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    if (asLayer && doc.open) await placeImage(c.toDataURL('image/png'), { name });
    else await openCanvas(c, name);
  } finally {
    stop();
  }
}

// ── clipboard ──────────────────────────────────────────────────────────────

/** A pasted picture: on an open picture, ask whether it goes on top or opens on its own. */
export async function pastePicture(blob, { forceNew = false } = {}) {
  if (!doc.open || forceNew) return openBlob(blob, t('open.pasted_name'));
  const choice = await modal({
    title: t('paste.title'),
    body: `<p>${escapeHtml(t('paste.body'))}</p>`,
    buttons: [
      { label: t('paste.new'), value: 'new' },
      { label: t('paste.layer'), value: 'layer', primary: true },
    ],
  });
  if (choice === 'layer') return placeImage(await blobToDataURL(blob), { name: t('layer.pasted') }).catch(toastError);
  if (choice === 'new') return openBlob(blob, t('open.pasted_name'));
}

/** The "paste" button: read the clipboard (desktop: through Go). */
export async function pasteFromClipboard(opts = {}) {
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
