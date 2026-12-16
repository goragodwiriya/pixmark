// Things the toolbar, the library and the keyboard do to the document.

import { doc, addLayer, setBase, getLayer, commit, patchLayer } from './doc.js';
import { loadImage } from './images.js';
import { view } from './view.js';
import { startEdit } from './text-edit.js';
import { textMetrics } from './geometry.js';
import { t } from '../i18n.js';
import { thaiDate, basename } from '../util.js';

const STYLE_KEY = 'img-editor.text-style';

/** The look of the last text edited, so the next one matches it. */
export function lastTextStyle() {
  const d = { font: 'Sarabun', color: '#1b3a8c', bold: false, italic: false, align: 'left', stroke: 0, strokeColor: '#ffffff', band: false, opacity: 1, sizeRatio: 0.045 };
  try { return { ...d, ...JSON.parse(localStorage.getItem(STYLE_KEY) || '{}') }; } catch { return d; }
}

export function rememberTextStyle(l) {
  if (!l || l.type !== 'text' || !doc.width) return;
  const keep = {
    font: l.font, color: l.color, bold: l.bold, italic: l.italic, align: l.align,
    stroke: l.stroke, strokeColor: l.strokeColor, band: l.band, opacity: l.opacity,
    sizeRatio: l.size / doc.width,
  };
  try { localStorage.setItem(STYLE_KEY, JSON.stringify(keep)); } catch { /* full */ }
}

export function newTextLayer(text, at) {
  const s = lastTextStyle();
  const p = at || view.visibleCentre();
  const size = Math.max(10, Math.round(doc.width * (s.sizeRatio || 0.045)));
  return {
    type: 'text', text, cx: p.x, cy: p.y, rot: 0,
    font: s.font, size, color: s.color, bold: s.bold, italic: s.italic,
    align: s.align, lineHeight: 1.3, stroke: s.stroke, strokeColor: s.strokeColor,
    band: s.band, opacity: s.opacity,
  };
}

/** A new text box at a point (or mid-screen), ready to type into. */
export function addText(at) {
  if (!doc.open) return;
  const l = newTextLayer(t('text.placeholder'), at);
  if (at && l.align !== 'center') {
    // Typing starts where the user clicked: the aligned edge there, not the centre.
    const m = textMetrics(l);
    l.cx = l.align === 'right' ? at.x - m.w / 2 + m.padX : at.x + m.w / 2 - m.padX;
  }
  addLayer(l, { commit: false });
  startEdit(l.id, { isNew: true, selectAll: true });
}

export function addDate() {
  if (!doc.open) return;
  addLayer(newTextLayer(thaiDate('long')), { label: 'add date' });
}

/**
 * Put a picture on top as a layer. src is a file path or a data: URL.
 * JPEG pictures (a signature photographed on white paper, say) start in
 * "multiply" mode, which drops the white paper and keeps the ink.
 */
export async function placeImage(src, { at = null, version = 0, name = '' } = {}) {
  if (!doc.open) return null;
  const img = await loadImage(src, version);
  const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
  const maxW = doc.width * 0.4, maxH = doc.height * 0.4;
  const k = Math.min(1, maxW / nw, maxH / nh);
  const p = at || view.visibleCentre();
  const jpeg = /\.(jpe?g)$/i.test(src) || /^data:image\/jpeg/.test(src);
  return addLayer({
    type: 'image', src, v: version, name: name || (src.startsWith('data:') ? t('layer.pasted') : basename(src)),
    cx: p.x, cy: p.y, w: nw * k, h: nh * k, rot: 0,
    opacity: 1, blend: jpeg ? 'multiply' : 'normal', flipX: false,
    natW: nw, natH: nh,
  }, { label: 'add image' });
}

/** Turn the base picture a quarter turn; dir 1 = clockwise. */
export function rotateBase(dir) {
  if (!doc.open) return;
  const W = doc.width, H = doc.height;
  const c = document.createElement('canvas');
  c.width = H;
  c.height = W;
  const ctx = c.getContext('2d');
  ctx.translate(H / 2, W / 2);
  ctx.rotate((dir * Math.PI) / 2);
  ctx.drawImage(doc.base, -W / 2, -H / 2, W, H);
  setBase(c, H, W, (l) => {
    const { cx, cy } = l;
    if (dir > 0) { l.cx = H - cy; l.cy = cx; } else { l.cx = cy; l.cy = W - cx; }
    l.rot = (((l.rot || 0) + dir * 90 + 540) % 360) - 180;
  }, 'rotate');
}

/** Cut the base picture to the crop frame; layers keep their place on it. */
export function applyCrop() {
  const c = view.crop;
  if (!c) return;
  const x = Math.round(c.x), y = Math.round(c.y);
  const w = Math.max(1, Math.round(c.w)), h = Math.max(1, Math.round(c.h));
  view.cancelCrop();
  if (x === 0 && y === 0 && w === doc.width && h === doc.height) return;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(doc.base, x, y, w, h, 0, 0, w, h);
  setBase(canvas, w, h, (l) => { l.cx -= x; l.cy -= y; }, 'crop');
}

/** Give a picture layer its own proportions back. */
export function resetImageRatio(id) {
  const l = getLayer(id);
  if (!l || l.type !== 'image' || !l.natW) return;
  const area = l.w * l.h;
  const ratio = l.natW / l.natH;
  const h = Math.sqrt(area / ratio);
  patchLayer(id, { w: h * ratio, h });
  commit('ratio');
}
