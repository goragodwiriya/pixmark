// Make a signature (or a stamp) transparent: the paper goes, the ink stays.
// The result can replace the layer straight away, or be saved as a PNG next
// to the original so it is ready for every next document and for stamps.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { $, $$, modal, toast, toastError } from '../ui.js';
import { clamp, splitExt, dirname, joinPath, basename, canvasToBlob, blobToBase64, escapeHtml } from '../util.js';
import { getLayer, commit, events } from '../editor/doc.js';
import { loadImage } from '../editor/images.js';
import { rotate } from '../editor/geometry.js';
import { refreshLibrary } from '../panels/library.js';

const MAX_SIDE = 2400;
const INKS = [
  { id: 'keep', color: null },
  { id: 'blue', color: '#1b3a8c' },
  { id: 'black', color: '#111111' },
  { id: 'red', color: '#b71c1c' },
];

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Pixels lighter than `threshold` fade out, darker ones stay; the 70 levels
 * below it are a soft edge so strokes keep smooth outlines.
 */
export function cleanSignature(src, { threshold = 190, ink = null, trim = true } = {}) {
  const w = src.width, h = src.height;
  const input = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const out = new ImageData(w, h);
  const o = out.data;
  const hi = threshold, lo = Math.max(0, threshold - 70);
  const rgb = ink ? hexToRgb(ink) : null;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const L = 0.299 * input[i] + 0.587 * input[i + 1] + 0.114 * input[i + 2];
      const a = input[i + 3] * clamp((hi - L) / (hi - lo), 0, 1);
      if (a < 6) continue;
      if (rgb) { o[i] = rgb[0]; o[i + 1] = rgb[1]; o[i + 2] = rgb[2]; } else { o[i] = input[i]; o[i + 1] = input[i + 1]; o[i + 2] = input[i + 2]; }
      o[i + 3] = a;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  let box = { x: 0, y: 0, w, h };
  if (trim && maxX >= 0) {
    const pad = Math.round(Math.max(w, h) * 0.01) + 2;
    const x0 = Math.max(0, minX - pad), y0 = Math.max(0, minY - pad);
    box = { x: x0, y: y0, w: Math.min(w, maxX + pad + 1) - x0, h: Math.min(h, maxY + pad + 1) - y0 };
  }
  const c = document.createElement('canvas');
  c.width = box.w;
  c.height = box.h;
  c.getContext('2d').putImageData(out, -box.x, -box.y);
  return { canvas: c, box, empty: maxX < 0 };
}

export async function openSignatureDialog(layerId) {
  const l = getLayer(layerId);
  if (!l || l.type !== 'image' || !l.src) return;
  let img;
  try { img = await loadImage(l.src, l.v); } catch (err) { return toastError(err); }

  // Work on a copy no bigger than MAX_SIDE so the preview stays quick.
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const k = Math.min(1, MAX_SIDE / Math.max(nw, nh));
  const src = document.createElement('canvas');
  src.width = Math.round(nw * k);
  src.height = Math.round(nh * k);
  src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);

  const opts = { threshold: 190, ink: null, trim: true };
  let result = null;

  const body = `
    <div class="sig-grid">
      <div class="preview-box" id="sigPreview"></div>
      <div>
        <div class="row stack"><label>${escapeHtml(t('sig.threshold'))}</label>
          <input type="range" min="90" max="250" value="${opts.threshold}" id="sigThreshold">
          <p class="hint">${escapeHtml(t('sig.threshold_hint'))}</p></div>
        <div class="row stack"><label>${escapeHtml(t('sig.ink'))}</label>
          <div class="seg" id="sigInk">${INKS.map((i) => `<button data-ink="${i.id}">${escapeHtml(t('sig.ink_' + i.id))}</button>`).join('')}</div></div>
        <label class="row"><input type="checkbox" id="sigTrim" checked><span>${escapeHtml(t('sig.trim'))}</span></label>
        <p class="hint">${escapeHtml(t('sig.save_hint'))}</p>
      </div>
    </div>`;

  const update = (root) => {
    result = cleanSignature(src, opts);
    const box = $('#sigPreview', root);
    box.innerHTML = '';
    box.appendChild(result.canvas);
    $$('#sigInk button', root).forEach((b) => {
      const ink = INKS.find((i) => i.id === b.dataset.ink);
      b.classList.toggle('active', (ink.color || null) === opts.ink);
    });
  };

  /** Swap the layer's picture for the cleaned one, keeping the ink where it was. */
  const replace = (newSrc, version, name) => {
    const target = getLayer(layerId);
    if (!target || !result) return;
    if (target.slot) {
      Object.assign(target, { src: newSrc, v: version, name, natW: result.box.w, natH: result.box.h });
      commit('clean signature');
      events.emit('select');
      return;
    }
    const s = target.w / src.width; // layer px per working px
    const bx = result.box;
    let dx = (bx.x + bx.w / 2 - src.width / 2) * s;
    const dy = (bx.y + bx.h / 2 - src.height / 2) * (target.h / src.height);
    if (target.flipX) dx = -dx;
    const off = rotate(dx, dy, target.rot);
    Object.assign(target, {
      src: newSrc, v: version, name,
      cx: target.cx + off.x, cy: target.cy + off.y,
      w: bx.w * s, h: bx.h * (target.h / src.height),
      natW: bx.w, natH: bx.h,
      blend: 'normal',
    });
    commit('clean signature');
    events.emit('select');
  };

  await modal({
    title: t('sig.title'),
    wide: true,
    body,
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: t('sig.use'), value: 'use',
        before: () => {
          if (result.empty) { toast(t('sig.empty'), { type: 'error' }); return false; }
          replace(result.canvas.toDataURL('image/png'), 0, `${splitExt(l.name || 'signature')[0]} (${t('sig.clean_suffix')})`);
          return true;
        },
      },
      {
        label: t('sig.save'), value: 'save', primary: true,
        before: async () => {
          if (result.empty) { toast(t('sig.empty'), { type: 'error' }); return false; }
          try {
            const [stem] = splitExt(l.name || 'signature');
            const dir = /^(data|blob):/.test(l.src) ? app.home : dirname(l.src);
            const blob = await canvasToBlob(result.canvas, 'image/png');
            const res = await call('file.save', {
              data: await blobToBase64(blob), format: 'png',
              path: joinPath(dir, `${stem}-clean.png`, app.sep), ask: true,
            });
            if (!res || res.cancelled) return false;
            replace(res.path, res.mod, basename(res.path));
            refreshLibrary();
            toast(t('sig.saved', { name: basename(res.path) }), { type: 'ok' });
            return true;
          } catch (err) {
            toastError(err);
            return false;
          }
        },
      },
    ],
    onOpen: (root) => {
      $('#sigThreshold', root).addEventListener('input', (e) => { opts.threshold = Number(e.target.value); update(root); });
      $('#sigInk', root).addEventListener('click', (e) => {
        const b = e.target.closest('[data-ink]');
        if (!b) return;
        opts.ink = INKS.find((i) => i.id === b.dataset.ink).color;
        update(root);
      });
      $('#sigTrim', root).addEventListener('change', (e) => { opts.trim = e.target.checked; update(root); });
      update(root);
    },
  });
}
