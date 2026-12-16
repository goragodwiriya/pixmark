// Saving and copying the finished picture. The original is never touched:
// by default the result goes next to it with a suffix ("-signed").

import { app, call, isDesktop } from '../api.js';
import { t } from '../i18n.js';
import { $, $$, modal, toast, toastError } from '../ui.js';
import { escapeHtml, splitExt, dirname, joinPath, blobToBase64, canvasToBlob, basename } from '../util.js';
import { doc, markSaved } from '../editor/doc.js';
import { flatten } from '../editor/render.js';
import { loadImage } from '../editor/images.js';
import { isEditing, commitEdit } from '../editor/text-edit.js';
import { refreshLibrary } from '../panels/library.js';

const EXT = { jpg: '.jpg', png: '.png', pdf: '.pdf' };

/** Wait for every picture layer, so nothing is missing from the result. */
async function ready() {
  if (isEditing()) commitEdit();
  await Promise.allSettled(doc.layers.filter((l) => l.type === 'image').map((l) => loadImage(l.src, l.v)));
  await document.fonts.ready;
}

export async function renderBlob(format, quality = 92) {
  await ready();
  const png = format === 'png';
  const canvas = flatten(doc, { background: png ? null : '#ffffff' });
  return canvasToBlob(canvas, png ? 'image/png' : 'image/jpeg', png ? undefined : quality / 100);
}

function suggestedPath(prefs, format) {
  const [stem] = splitExt(doc.name || 'image');
  const file = `${stem}${prefs.suffix || ''}${EXT[format]}`;
  const dir = doc.path ? dirname(doc.path) : app.home;
  return joinPath(dir, file, app.sep);
}

export async function saveDialog() {
  if (!doc.open) return;
  const prefs = { format: 'jpg', quality: 92, suffix: '-signed', pdfPage: 'a4-card', next: true, ...(app.settings.export || {}) };
  const canNext = !!doc.path;
  let dest = canNext && prefs.next !== false ? 'next' : 'choose';

  const body = `
    <div class="row"><span class="lbl">${escapeHtml(t('save.format'))}</span>
      <div class="seg" id="sFormat">
        <button data-f="jpg">JPG</button><button data-f="png">PNG</button><button data-f="pdf">PDF</button>
      </div></div>
    <div class="row" id="sQualityRow"><span class="lbl">${escapeHtml(t('save.quality'))}</span>
      <input class="grow" type="range" min="50" max="100" id="sQuality" value="${prefs.quality}"><span class="unit" id="sQualityOut">${prefs.quality}</span></div>
    <div class="row" id="sPdfRow"><span class="lbl">${escapeHtml(t('save.page'))}</span>
      <select class="grow" id="sPdf">
        <option value="a4-card">${escapeHtml(t('save.page_card'))}</option>
        <option value="a4">${escapeHtml(t('save.page_a4'))}</option>
        <option value="image">${escapeHtml(t('save.page_image'))}</option>
      </select></div>
    <div class="row"><span class="lbl">${escapeHtml(t('save.suffix'))}</span><input type="text" id="sSuffix" value="${escapeHtml(prefs.suffix || '')}"></div>
    <label class="choice" ${canNext ? '' : 'hidden'}><input type="radio" name="sDest" value="next">
      <span>${escapeHtml(t('save.next'))}<small id="sNextPath"></small></span></label>
    <label class="choice"><input type="radio" name="sDest" value="choose">
      <span>${escapeHtml(t('save.choose'))}<small>${escapeHtml(t('save.choose_hint'))}</small></span></label>`;

  let format = prefs.format;
  const refresh = (root) => {
    $$('#sFormat button', root).forEach((b) => b.classList.toggle('active', b.dataset.f === format));
    $('#sQualityRow', root).hidden = format === 'png';
    $('#sPdfRow', root).hidden = format !== 'pdf';
    prefs.suffix = $('#sSuffix', root).value;
    $('#sNextPath', root).textContent = suggestedPath(prefs, format);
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
          prefs.next = dest === 'next';
          try {
            const blob = await renderBlob(format === 'png' ? 'png' : 'jpg', prefs.quality);
            const res = await call('file.save', {
              data: await blobToBase64(blob),
              format,
              path: suggestedPath(prefs, format),
              ask: dest !== 'next',
              unique: dest === 'next',
              pdfPage: prefs.pdfPage,
            });
            if (!res || res.cancelled) return false;
            markSaved();
            app.settings.export = prefs;
            call('app.exportPrefs', { export: prefs }).catch(() => {});
            refreshLibrary();
            toast(t('save.done', { name: basename(res.path) }), {
              type: 'ok', ms: 6000,
              action: { label: t('lib.reveal'), run: () => call('lib.reveal', { path: res.path }).catch(toastError) },
            });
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

/** Put the finished picture on the clipboard (PNG), ready to paste in a chat. */
export async function copyPicture() {
  if (!doc.open) return;
  try {
    const blob = await renderBlob('png');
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
