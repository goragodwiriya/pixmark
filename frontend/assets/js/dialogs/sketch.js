// "Line drawing": the selected picture, or the open one, as ink lines, pencil
// or colour pencil, worked out on this computer (editor/sketch.js). The result
// takes the picture's place as one step that can be undone.

import { t } from '../i18n.js';
import { $, modal, toast, toastError } from '../ui.js';
import { doc } from '../editor/doc.js';
import { makeCanvas, scaled } from '../editor/develop.js';
import { renderPicture } from '../editor/preview.js';
import { blankPage, layerCanvas, pictureLayer, replaceLayerPicture } from '../editor/picture.js';
import { pluginContext, runPlugin } from '../editor/plugins.js';
import { DEFAULT_SKETCH, STYLES, sketch } from '../editor/sketch.js';
import { bindForm, formHtml } from '../ui/form.js';

const MAX_LONG = 3000; // px; larger pictures are drawn at this size and enlarged
const PREVIEW = 1000;

const options = { ...DEFAULT_SKETCH }; // as used last, until the app closes

let worker = null, seq = 0;
const waiting = new Map();

function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL('../editor/sketch-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const job = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.error) job?.reject(new Error(e.data.error));
      else job?.resolve(new Uint8ClampedArray(e.data.buf));
    };
    worker.onerror = () => {
      worker = false;
      for (const job of waiting.values()) job.reject(new Error('worker failed'));
      waiting.clear();
    };
  } catch { worker = false; }
  return worker;
}

/** A canvas as a line drawing, on a new canvas. */
async function draw(canvas, o) {
  const w = canvas.width, h = canvas.height;
  const pixels = () => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let data = null;
  if (getWorker()) {
    try {
      data = await new Promise((resolve, reject) => {
        const id = ++seq, { buffer } = pixels();
        waiting.set(id, { resolve, reject });
        worker.postMessage({ id, buf: buffer, w, h, options: o }, [buffer]);
      });
    } catch (err) { if (worker) throw err; } // no worker here: on the page instead
  }
  data ||= sketch(pixels(), w, h, o);
  const out = makeCanvas(w, h);
  out.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return out;
}

export async function openSketchDialog() {
  if (!doc.open) { toast(t('props.nothing_open'), { type: 'error' }); return; }
  const layer = pictureLayer();
  if (!layer && blankPage()) { toast(t('ai.or.pick_picture'), { type: 'error' }); return; }
  const id = layer?.id, before = layer?.src, baseId = doc.baseId;
  const src = layer ? await layerCanvas(layer, { minEdge: 1, maxLong: MAX_LONG })
    : await renderPicture({ scale: Math.min(1, MAX_LONG / Math.max(doc.width, doc.height)), layers: [] });
  const k = Math.min(1, PREVIEW / Math.max(src.width, src.height));
  const small = k < 1 ? scaled(src, Math.round(src.width * k), Math.round(src.height * k)) : src;

  const { html, fields } = formHtml([{
    fields: [
      { type: 'seg', key: 'style', wide: true, options: STYLES.map((s) => [s, `sketch.${s}`]) },
      { type: 'slider', key: 'line', label: 'sketch.line', min: 0, max: 100, def: DEFAULT_SKETCH.line },
      { type: 'slider', key: 'detail', label: 'sketch.detail', min: 0, max: 100, def: DEFAULT_SKETCH.detail },
      { type: 'color', key: 'color', label: 'sketch.color', when: (g) => g('style') !== 'crayon' },
      { type: 'toggle', key: 'clear', label: 'sketch.clear' },
      { type: 'hint', text: 'sketch.tip' },
    ],
  }]);

  let box = null, busy = false, again = false;
  /** Only the last setting counts: one at a time, and once more when something changed meanwhile. */
  const preview = async () => {
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        const out = await draw(small, { ...options });
        if (box?.isConnected) box.replaceChildren(out);
      } while (again && box?.isConnected);
    } catch (err) { toastError(err); } finally { busy = false; }
  };

  const wait = () => { const p = document.createElement('p'); p.className = 'hint'; p.textContent = t('sketch.working'); box?.replaceChildren(p); };
  const apply = async () => {
    wait(); // a large picture takes some seconds
    try {
      const own = await draw(src, { ...options });
      if (layer) {
        if (await replaceLayerPicture(id, before, own, 'sketch', { cutout: options.clear })) return true;
      } else if (doc.baseId === baseId) {
        const full = own.width === doc.width && own.height === doc.height ? own : scaled(own, doc.width, doc.height);
        pluginContext().replaceBase(full, 'sketch', { resetLook: true });
        return true;
      }
      toast(t('sketch.changed'), { type: 'error' });
      return true;
    } catch (err) {
      toastError(err);
      preview();
      return false;
    }
  };

  const v = await modal({
    title: t('sketch.title'),
    wide: true,
    body: `<div class="sig-grid sketch-dlg"><div class="preview-box" id="sketchPreview"></div><div>${html}</div></div>`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('sketch.with_ai'), value: 'ai' },
      { label: t('sketch.use'), value: 'use', primary: true, before: apply },
    ],
    onOpen: (root) => {
      box = $('#sketchPreview', root);
      bindForm(root, fields, { get: (key) => options[key], set: (key, value) => { options[key] = value; preview(); } }, () => {})();
      wait();
      preview();
    },
  });
  box = null;
  if (v === 'ai') await runPlugin('lineart');
}
