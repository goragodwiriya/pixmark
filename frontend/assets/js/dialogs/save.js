// Saving and copying the finished picture. The original is never touched:
// by default the result goes next to it with a suffix ("-signed").
//
// The page makes JPEG and PNG itself; WebP, AVIF and PDF are made by the Go
// side from what the page sends (the window's engine cannot write WebP or
// AVIF).

import { app, call, isDesktop } from '../api.js';
import { t } from '../i18n.js';
import { $, $$, modal, toast, toastError } from '../ui.js';
import { escapeHtml, splitExt, dirname, joinPath, blobToBase64, base64ToBlob, canvasToBlob, basename, download } from '../util.js';
import { emptySlots } from '../editor/slot.js';
import { doc, docFile, markSaved } from '../editor/doc.js';
import { realSheet } from '../editor/design.js';
import { renderPicture } from '../editor/preview.js';
import { isEditing, commitEdit } from '../editor/text-edit.js';
import { refreshLibrary } from '../panels/library.js';

export const FORMATS = ['jpg', 'png', 'webp', 'avif', 'pdf'];
export const EXT = { jpg: '.jpg', png: '.png', webp: '.webp', avif: '.avif', pdf: '.pdf' };
const LOSSY = new Set(['jpg', 'webp', 'avif', 'pdf']);
const OPAQUE = new Set(['jpg', 'pdf']);

const storedPrefs = () => ({
  format: 'jpg', quality: 92, suffix: '-signed', pdfPage: 'a4-card', next: true, scale: 100, background: '#ffffff',
  ...(app.settings.export || {}),
});

/** The last choices. A design is not a signed copy: its own name, and a PDF of its real size. */
export function exportPrefs() {
  return { ...storedPrefs(), ...(doc.dpi ? { suffix: '', pdfPage: 'real' } : {}) };
}

export function rememberPrefs(prefs) {
  const keep = { ...prefs };
  if (doc.dpi) { delete keep.suffix; delete keep.pdfPage; }
  app.settings.export = { ...storedPrefs(), ...keep };
  call('app.exportPrefs', { export: app.settings.export }).catch(() => {});
}

/** What the page hands to Go (or saves itself) for a format. */
export async function encodeCanvas(canvas, format, quality = 92) {
  if (format === 'png' || format === 'webp' || format === 'avif') return canvasToBlob(canvas, 'image/png');
  return canvasToBlob(canvas, 'image/jpeg', Math.min(1, Math.max(0.1, quality / 100)));
}

/** The finished picture for a format and scale (percent). */
export async function finishedCanvas(format, scale = 100, background = '#ffffff') {
  if (isEditing()) commitEdit();
  return renderPicture({ scale: scale / 100, background: OPAQUE.has(format) ? background || '#ffffff' : null });
}

export function suggestedPath(prefs, format, name = doc.name) {
  const [stem] = splitExt(name || 'image');
  const file = prefs.fileName ? `${String(prefs.fileName).replace(/\.(jpe?g|png|webp|avif|pdf)$/i, '')}${EXT[format]}` : `${stem}${prefs.suffix || ''}${EXT[format]}`;
  const dir = prefs.dir || (docFile() ? dirname(docFile()) : app.home);
  return joinPath(dir, file, app.sep);
}

const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', pdf: 'application/pdf' };

/**
 * Write a canvas as a file. opts: {format, quality, pdfPage, sheet (a print
 * layout for PDF), path, dest:
 * 'next'|'choose', quiet}. Returns the saved entry, or null when cancelled.
 */
export async function writeCanvas(canvas, opts) {
  const { format, quality = 92, pdfPage = 'a4-card', sheet, path, dest = 'next' } = opts;
  const blob = await encodeCanvas(canvas, format, quality);
  if (app.mode === 'serve' && dest === 'choose') {
    // The browser has no save dialog of ours: download instead.
    let out = blob;
    if (format !== 'jpg' && format !== 'png') {
      const b64 = await call('file.encode', { data: await blobToBase64(blob), format, quality, pdfPage, sheet });
      out = base64ToBlob(b64, MIME[format]);
    }
    download(out, basename(path));
    return { path: basename(path), downloaded: true };
  }
  const res = await call('file.save', {
    data: await blobToBase64(blob), format, quality, pdfPage, sheet, path, ask: dest === 'choose', unique: dest !== 'choose',
  });
  if (!res || res.cancelled) return null;
  return res;
}

/** Say so when picture slots without a picture were left out. */
export function noteEmptySlots() {
  const n = emptySlots(doc.layers);
  if (n) toast(t('slot.left_out', { n }), { ms: 7000 });
}

/** Export the picture with the given settings (the panel and Ctrl+S). */
export async function exportPicture(opts = {}) {
  if (!doc.open) return null;
  const prefs = { ...exportPrefs(), ...opts };
  if (isEditing()) commitEdit();
  const snapshot = doc.history[doc.index];
  const canvas = await finishedCanvas(prefs.format, prefs.scale, prefs.background);
  if (doc.history[doc.index] !== snapshot) throw new Error(t('err.export_changed'));
  const dest = prefs.dest || (docFile() && prefs.next !== false ? 'next' : 'choose');
  const sheet = prefs.pdfPage === 'real' && doc.dpi ? realSheet(doc.width, doc.height, doc.dpi) : undefined;
  const res = await writeCanvas(canvas, { ...prefs, sheet, dest, path: suggestedPath(prefs, prefs.format) });
  if (!res) return null;
  // A design is saved when its work file is; a JPEG of it cannot be edited again.
  if (!doc.isProject && doc.history[doc.index] === snapshot) markSaved();
  refreshLibrary();
  noteEmptySlots();
  if (res.downloaded) toast(t('save.downloaded', { name: res.path }), { type: 'ok' });
  else {
    toast(t('save.done', { name: basename(res.path) }), {
      type: 'ok', ms: 6000,
      action: { label: t('lib.reveal'), run: () => call('lib.reveal', { path: res.path }).catch(toastError) },
    });
  }
  return res;
}

/** Save as a picture: a short dialog with the choices that matter most (Ctrl+S on a picture). */
export async function saveDialog() {
  if (!doc.open) return;
  const prefs = exportPrefs();
  const canNext = !!docFile();
  let dest = canNext && prefs.next !== false ? 'next' : 'choose';
  let format = prefs.format;

  const body = `
    <div class="row"><span class="lbl">${escapeHtml(t('save.format'))}</span>
      <div class="seg" id="sFormat">${FORMATS.map((f) => `<button data-f="${f}">${f.toUpperCase()}</button>`).join('')}</div></div>
    <div class="row" id="sQualityRow"><span class="lbl">${escapeHtml(t('save.quality'))}</span>
      <input class="grow" type="range" min="10" max="100" id="sQuality" value="${prefs.quality}"><span class="unit" id="sQualityOut">${prefs.quality}</span></div>
    <div class="row" id="sPdfRow"><span class="lbl">${escapeHtml(t('save.page'))}</span>
      <select class="grow" id="sPdf">
        ${doc.dpi ? `<option value="real">${escapeHtml(t('save.page_real'))}</option>` : ''}
        <option value="a4-card">${escapeHtml(t('save.page_card'))}</option>
        <option value="a4">${escapeHtml(t('save.page_a4'))}</option>
        <option value="image">${escapeHtml(t('save.page_image'))}</option>
      </select></div>
    <div class="row"><span class="lbl">${escapeHtml(t('save.suffix'))}</span><input type="text" id="sSuffix" value="${escapeHtml(prefs.suffix || '')}"></div>
    <label class="choice" ${canNext ? '' : 'hidden'}><input type="radio" name="sDest" value="next">
      <span>${escapeHtml(t('save.next'))}<small id="sNextPath"></small></span></label>
    <label class="choice"><input type="radio" name="sDest" value="choose">
      <span>${escapeHtml(t(app.mode === 'serve' ? 'save.download' : 'save.choose'))}<small>${escapeHtml(t(app.mode === 'serve' ? 'save.download_hint' : 'save.choose_hint'))}</small></span></label>
    <p class="hint">${escapeHtml(t('save.more_in_panel'))}</p>`;

  const refresh = (root) => {
    $$('#sFormat button', root).forEach((b) => b.classList.toggle('active', b.dataset.f === format));
    $('#sQualityRow', root).hidden = !LOSSY.has(format);
    $('#sPdfRow', root).hidden = format !== 'pdf';
    prefs.suffix = $('#sSuffix', root).value;
    $('#sNextPath', root).textContent = suggestedPath({ ...prefs, fileName: '' }, format);
    $$('input[name="sDest"]', root).forEach((r) => { r.checked = r.value === dest; });
  };

  await modal({
    title: t('save.title'),
    body,
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: t('save.save'), value: 'saved', primary: true,
        before: async (root) => {
          prefs.format = format;
          prefs.quality = Number($('#sQuality', root).value);
          prefs.pdfPage = $('#sPdf', root).value;
          prefs.suffix = $('#sSuffix', root).value.trim();
          if (canNext) prefs.next = dest === 'next';
          try {
            const res = await exportPicture({ ...prefs, fileName: '', dir: '', dest });
            if (!res) return false;
            rememberPrefs({ format, quality: prefs.quality, pdfPage: prefs.pdfPage, suffix: prefs.suffix, next: prefs.next });
            return true;
          } catch (err) {
            toastError(err);
            return false;
          }
        },
      },
    ],
    onOpen: (root) => {
      $('#sPdf', root).value = prefs.pdfPage;
      $('#sFormat', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-f]');
        if (b) { format = b.dataset.f; refresh(root); }
      });
      $('#sQuality', root).addEventListener('input', (e) => { $('#sQualityOut', root).textContent = e.target.value; });
      $('#sSuffix', root).addEventListener('input', () => refresh(root));
      $$('input[name="sDest"]', root).forEach((r) => r.addEventListener('change', () => { dest = r.value; refresh(root); }));
      refresh(root);
    },
  });
}

/** Put a canvas on the clipboard (PNG), ready to paste in a chat. */
export async function copyCanvas(canvas) {
  try {
    const blob = await canvasToBlob(canvas, 'image/png');
    if (isDesktop()) {
      await call('clip.copy', { data: await blobToBase64(blob) });
    } else {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    }
    toast(t('copy.done'), { type: 'ok' });
  } catch (err) {
    toastError(err);
  }
}

export async function copyPicture() {
  if (!doc.open) return;
  await copyCanvas(await renderPicture());
  noteEmptySlots();
}

/** The size a file would have (bytes), for the export panel. */
export async function estimateSize(format, quality, scale, background) {
  const canvas = await finishedCanvas(format, scale, background);
  const blob = await encodeCanvas(canvas, format, quality);
  if (format === 'jpg' || format === 'png') return blob.size;
  if (format === 'pdf') return blob.size + 1200;
  return call('file.size', { data: await blobToBase64(blob), format, quality });
}

// ── slicing ────────────────────────────────────────────────────────────────

/** cols × rows for a number of tiles; `turn` swaps them. */
export function sliceGrid(count, turn = false, W = doc.width, H = doc.height) {
  const layouts = { 2: [2, 1], 3: [3, 1], 4: [2, 2], 6: [3, 2], 8: [4, 2], 9: [3, 3] };
  let [cols, rows] = layouts[count] || [count, 1];
  if (H > W) [cols, rows] = [rows, cols];
  if (turn) [cols, rows] = [rows, cols];
  return { cols, rows };
}

/**
 * Cut the finished picture into tiles and save them into a new folder next
 * to the original (or a chosen one). Returns the folder.
 */
export async function saveSlices({ cols, rows, format = 'png', quality = 92, scale = 100, background = '#ffffff' }) {
  const canvas = await finishedCanvas(format, scale, background);
  const [stem] = splitExt(doc.name || 'image');
  let dir;
  if (app.mode === 'serve' && !docFile()) throw new Error(t('err.need_path'));
  if (docFile()) {
    dir = (await call('file.mkdir', { path: joinPath(dirname(docFile()), `${stem}-tiles`, app.sep), unique: true })).path;
  } else {
    const picked = await call('dlg.folder', { title: t('slice.choose') });
    if (!picked || picked.cancelled) return null;
    dir = (await call('file.mkdir', { path: joinPath(picked.path, `${stem}-tiles`, app.sep), unique: true })).path;
  }
  const tw = canvas.width / cols, th = canvas.height / rows;
  let n = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = Math.round(c * tw), y0 = Math.round(r * th);
      const x1 = Math.round((c + 1) * tw), y1 = Math.round((r + 1) * th);
      const tile = document.createElement('canvas');
      tile.width = x1 - x0;
      tile.height = y1 - y0;
      tile.getContext('2d').drawImage(canvas, x0, y0, tile.width, tile.height, 0, 0, tile.width, tile.height);
      await writeCanvas(tile, {
        format: format === 'pdf' ? 'jpg' : format, quality, path: joinPath(dir, `${stem}-${String(n).padStart(2, '0')}${EXT[format === 'pdf' ? 'jpg' : format]}`, app.sep), dest: 'next',
      });
      n++;
    }
  }
  refreshLibrary();
  return dir;
}
