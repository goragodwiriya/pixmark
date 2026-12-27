// Printing: the finished picture laid out on paper, at a real size (a Thai ID
// card is 85.6 mm long) or fitted to the page, once or as many times as fit,
// with cut marks. The same layout is printed through the system dialog or
// saved as a PDF to print elsewhere.
//
// All sizes are in millimetres, the origin at the top left of the paper.

import { t } from '../i18n.js';
import { $, modal, toast, toastError } from '../ui.js';
import { splitExt, canvasToBlob, basename } from '../util.js';
import { doc } from '../editor/doc.js';
import { mmOf } from '../editor/design.js';
import { finishedCanvas, writeCanvas, suggestedPath, noteEmptySlots } from './save.js';
import { formHtml, bindForm } from '../ui/form.js';

export const PAPERS = {
  a4: [210, 297],
  a3: [297, 420],
  a5: [148, 210],
  letter: [215.9, 279.4],
  photo4x6: [101.6, 152.4],
};
const CARD_LONG = 85.6; // ISO/IEC 7810 ID-1: 85.60 × 53.98 mm
const GAP = 4; // between copies
const KEY = 'pixmark.print';

const DEFAULTS = { paper: 'a4', orient: 'portrait', size: 'card', width: 85.6, copies: 1, place: 'top', margin: 10, marks: true, turn: false };

const prefsKey = () => (doc.dpi ? `${KEY}.design` : KEY);

function loadPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(prefsKey()) || '{}'); } catch { /* start over */ }
  if (!doc.dpi) return { ...DEFAULTS, ...saved };
  // A design has a real size: print it at that, on paper that holds it.
  // Whole pixels make 104.99 mm of 105: a tenth is as fine as it matters.
  const [w, h] = [doc.width, doc.height].map((px) => Math.round(mmOf(px, doc.dpi) * 10) / 10);
  return { ...DEFAULTS, size: 'real', place: 'center', ...saved, ...(saved.turn ? paperFor(h, w) : paperFor(w, h)), real: w };
}

/** The paper and its direction for a w×h mm picture: A4 when it fits, else A3. */
export function paperFor(w, h) {
  for (const paper of ['a4', 'a3']) {
    const [pw, ph] = PAPERS[paper];
    if (w <= pw + 0.5 && h <= ph + 0.5) return { paper, orient: 'portrait' };
    if (w <= ph + 0.5 && h <= pw + 0.5) return { paper, orient: 'landscape' };
  }
  return { paper: 'a4', orient: w > h ? 'landscape' : 'portrait' };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
const r2 = (n) => Math.round(n * 100) / 100;

/**
 * Where the picture goes. o: the print settings; iw×ih: the picture in
 * pixels (only its shape counts). Returns {pw, ph, w, h, items, lines, max,
 * n, shrunk}:
 * items [x, y, w, h] and cut marks [x1, y1, x2, y2], in millimetres.
 */
export function layout(o, iw, ih) {
  let [pw, ph] = PAPERS[o.paper] || PAPERS.a4;
  if (o.orient === 'landscape') [pw, ph] = [ph, pw];
  let m = clamp(o.margin, 0, Math.min(pw, ph) / 2 - 5);
  const ratio = iw / ih;

  let w, h;
  if (o.size === 'real') {
    // o.real is the design's width; of a turned one that is the height.
    w = o.turn ? o.real * ratio : o.real;
    h = w / ratio;
    // A page-sized design goes right to the edges.
    if (w <= pw + 0.5 && h <= ph + 0.5) m = Math.max(0, Math.min(m, (pw - w) / 2, (ph - h) / 2));
  }
  const aw = pw - 2 * m, ah = ph - 2 * m;
  if (o.size === 'card') {
    if (iw >= ih) { w = CARD_LONG; h = w / ratio; } else { h = CARD_LONG; w = h * ratio; }
  } else if (o.size === 'custom') {
    w = clamp(o.width, 5, 2000);
    h = w / ratio;
  }
  // Too big for the paper (or "fit"): as big as the room inside the margins.
  const shrunk = o.size !== 'fit' && (w > aw + 0.51 || h > ah + 0.51);
  if (o.size === 'fit' || shrunk) {
    const s = Math.min(aw / iw, ah / ih);
    w = iw * s;
    h = ih * s;
  }

  const cols = Math.max(1, Math.floor((aw + GAP + 0.01) / (w + GAP)));
  const rows = Math.max(1, Math.floor((ah + GAP + 0.01) / (h + GAP)));
  const max = cols * rows;
  const n = o.copies === 'max' ? max : clamp(Math.round(o.copies), 1, max);
  const useCols = Math.min(cols, n);
  const useRows = Math.ceil(n / useCols);
  const gridW = useCols * w + (useCols - 1) * GAP;
  const gridH = useRows * h + (useRows - 1) * GAP;
  const x0 = (pw - gridW) / 2;
  const y0 = o.place === 'center' ? (ph - gridH) / 2 : m;

  const items = [];
  for (let i = 0; i < n; i++) {
    const c = i % useCols, r = Math.floor(i / useCols);
    items.push([r2(x0 + c * (w + GAP)), r2(y0 + r * (h + GAP)), r2(w), r2(h)]);
  }

  // Cut marks: short lines in the margin around the copies, on every edge.
  const lines = [];
  if (o.marks) {
    const xs = new Set(), ys = new Set();
    for (const [x, y, iw2, ih2] of items) { xs.add(x); xs.add(r2(x + iw2)); ys.add(y); ys.add(r2(y + ih2)); }
    const off = 1.5;
    const top = y0, bottom = y0 + gridH, left = x0, right = x0 + gridW;
    const lenV = Math.min(6, top - off - 1, ph - bottom - off - 1);
    const lenH = Math.min(6, left - off - 1, pw - right - off - 1);
    if (lenV >= 2) {
      for (const x of xs) {
        lines.push([x, r2(top - off - lenV), x, r2(top - off)]);
        lines.push([x, r2(bottom + off), x, r2(bottom + off + lenV)]);
      }
    }
    if (lenH >= 2) {
      for (const y of ys) {
        lines.push([r2(left - off - lenH), y, r2(left - off), y]);
        lines.push([r2(right + off), y, r2(right + off + lenH), y]);
      }
    }
  }
  return { pw, ph, w: r2(w), h: r2(h), items, lines, max, n, shrunk };
}

function turned(canvas) {
  const c = document.createElement('canvas');
  c.width = canvas.height;
  c.height = canvas.width;
  const g = c.getContext('2d');
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(canvas, 0, 0);
  return c;
}

function drawPreview(cv, L, pic) {
  const box = 300;
  const s = Math.min(box / L.pw, box / L.ph);
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(L.pw * s * dpr);
  cv.height = Math.round(L.ph * s * dpr);
  cv.style.width = `${Math.round(L.pw * s)}px`;
  cv.style.height = `${Math.round(L.ph * s)}px`;
  const g = cv.getContext('2d');
  g.setTransform(s * dpr, 0, 0, s * dpr, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, L.pw, L.ph);
  g.imageSmoothingQuality = 'high';
  for (const [x, y, w, h] of L.items) g.drawImage(pic, x, y, w, h);
  g.strokeStyle = '#555';
  g.lineWidth = 0.3;
  g.beginPath();
  for (const [x1, y1, x2, y2] of L.lines) { g.moveTo(x1, y1); g.lineTo(x2, y2); }
  g.stroke();
}

/** Lay the sheet out in the page and open the system print dialog. */
async function printSheet(L, url) {
  let root = $('#printRoot');
  if (!root) {
    root = document.createElement('div');
    root.id = 'printRoot';
    document.body.appendChild(root);
  }
  const imgs = L.items.map(([x, y, w, h]) => `<image href="${url}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>`).join('');
  const marks = L.lines.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`).join('');
  root.innerHTML = `<svg class="print-page" xmlns="http://www.w3.org/2000/svg" width="${L.pw}mm" height="${L.ph}mm" viewBox="0 0 ${L.pw} ${L.ph}">${imgs}<g stroke="#555" stroke-width="0.25">${marks}</g></svg>`;
  let style = $('#printPageStyle');
  if (!style) {
    style = document.createElement('style');
    style.id = 'printPageStyle';
    document.head.appendChild(style);
  }
  style.textContent = `@page { size: ${L.pw}mm ${L.ph}mm; margin: 0; }`;
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => {});
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.print();
}

/**
 * The Print button and Ctrl+P: straight to the system print dialog with the
 * settings used last (the first time: a card at real size on top of A4).
 */
export async function printNow() {
  if (!doc.open) return;
  const prefs = loadPrefs();
  noteEmptySlots();
  const base = await finishedCanvas('jpg', 100, '#ffffff');
  const pic = prefs.turn ? turned(base) : base;
  const blob = await canvasToBlob(pic, 'image/jpeg', 0.95);
  await printSheet(layout(prefs, pic.width, pic.height), URL.createObjectURL(blob));
}

/** The print settings with a page preview (the arrow beside Print, Ctrl+Shift+P). */
export async function printDialog() {
  if (!doc.open) return;
  const prefs = loadPrefs();
  noteEmptySlots();
  const base = await finishedCanvas('jpg', 100, '#ffffff');
  let pic = prefs.turn ? turned(base) : base;
  let L;

  const { html, fields } = formHtml([{
    fields: [
      { type: 'select', key: 'paper', label: 'print.paper', options: [['a4', 'A4 (210 × 297 mm)'], ['a3', 'A3 (297 × 420 mm)'], ['a5', 'A5 (148 × 210 mm)'], ['letter', 'Letter (8.5 × 11 in)'], ['photo4x6', 'print.photo4x6']] },
      { type: 'seg', key: 'orient', label: 'print.orient', options: [['portrait', 'print.portrait'], ['landscape', 'print.landscape']] },
      { type: 'seg', key: 'size', label: 'print.size', options: [doc.dpi ? ['real', 'print.size_real'] : ['card', 'print.size_card'], ['fit', 'print.size_fit'], ['custom', 'print.size_custom']] },
      { type: 'number', key: 'width', label: 'print.width', min: 5, max: 2000, step: 0.1, unit: 'mm', when: (get) => get('size') === 'custom' },
      { type: 'seg', key: 'copies', label: 'print.copies', options: [[1, '1'], [2, '2'], [4, '4'], [6, '6'], [8, '8'], ['max', 'print.copies_max']] },
      { type: 'seg', key: 'place', label: 'print.place', options: [['top', 'print.place_top'], ['center', 'print.place_center']] },
      { type: 'number', key: 'margin', label: 'print.margin', min: 0, max: 50, step: 1, unit: 'mm' },
      { type: 'toggle', key: 'turn', label: 'print.turn' },
      { type: 'toggle', key: 'marks', label: 'print.marks' },
    ],
  }]);

  const v = await modal({
    title: t('print.title'),
    wide: true,
    body: `<div class="print-dlg"><div class="print-form">${html}</div>
      <div class="print-preview"><canvas data-preview></canvas><p class="hint" data-info></p></div></div>`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('print.pdf'), value: 'pdf' },
      { label: t('print.print'), value: 'print', primary: true },
    ],
    onOpen: (root) => {
      const form = $('.print-form', root);
      const cv = $('[data-preview]', root);
      const info = $('[data-info]', root);
      const update = () => {
        L = layout(prefs, pic.width, pic.height);
        drawPreview(cv, L, pic);
        info.textContent = t('print.info', { w: L.w, h: L.h, n: L.n, max: L.max })
          + (L.shrunk ? ` · ${t('print.shrunk')}` : '');
      };
      const sync = bindForm(form, fields, {
        get: (k) => prefs[k],
        set: (k, value, final) => {
          prefs[k] = value;
          if (k === 'turn') pic = value ? turned(base) : base;
          if (final) localStorage.setItem(prefsKey(), JSON.stringify(prefs));
          update();
        },
      });
      sync();
      update();
    },
  });
  if (!v) return;
  localStorage.setItem(prefsKey(), JSON.stringify(prefs));
  try {
    const blob = await canvasToBlob(pic, 'image/jpeg', 0.95);
    if (v === 'print') {
      await printSheet(L, URL.createObjectURL(blob));
      return;
    }
    const [stem] = splitExt(doc.name || 'image');
    const path = suggestedPath({ fileName: `${stem}-print` }, 'pdf');
    const res = await writeCanvas(pic, { format: 'pdf', quality: 95, path, dest: 'choose', sheet: { w: L.pw, h: L.ph, items: L.items, lines: L.lines } });
    if (!res) return;
    toast(t(res.downloaded ? 'save.downloaded' : 'save.done', { name: basename(res.path) }), { type: 'ok' });
  } catch (err) { toastError(err); }
}
