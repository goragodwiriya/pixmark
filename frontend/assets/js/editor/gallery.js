// Ready-made designs: turning one of gallery-pages.js into the layers of a
// new page. No page or document needed: how wide text is comes in as measure.
//
// A design is drawn in the units of its size (millimetres, or pixels for the
// screen) and grown to the canvas, so one drawing serves every resolution.
// All of it is ordinary layers: nothing here is special once it is open.

import { renew, scaled } from './arrange.js';
import { newSlot } from './slot.js';

const TEXT = {
  type: 'text', rot: 0, font: 'Sarabun', bold: false, italic: false, align: 'center', stroke: 0, strokeColor: '#ffffff',
  band: false, opacity: 1, lineHeight: 1.35, shadow: false, shadowColor: 'rgba(0,0,0,0.5)',
  bg: false, bgColor: '#ffffff', bgOpacity: 85, bgPad: 30, bgRadius: 20,
};
const SHAPE = {
  type: 'shape', kind: 'rect', rot: 0, fill: '#000000', fillOn: true, stroke: '#000000', strokeWidth: 0, dash: 'solid',
  radius: 0, sides: 5, inner: 45, thickness: 14, opacity: 1, strength: 50,
};
const LINE = {
  type: 'line', dash: 'solid', startCap: 'none', endCap: 'none', opacity: 1, showLength: false, unit: 'px', unitScale: 1,
};

// ── the pieces a design is made of ─────────────────────────────────────────

/** Any shape, by its centre. */
export const shape = (kind, cx, cy, w, h, fill, more = {}) => ({ ...SHAPE, kind, cx, cy, w, h, fill, ...more });
export const circle = (cx, cy, d, fill, more) => shape('ellipse', cx, cy, d, d, fill, more);
/** A filled box, by its top left corner. */
export const box = (x, y, w, h, fill, more) => shape('rect', x + w / 2, y + h / 2, w, h, fill, more);
/** An outline, by its top left corner. */
export const frame = (x, y, w, h, stroke, strokeWidth, more = {}) => box(x, y, w, h, '#ffffff', { fillOn: false, stroke, strokeWidth, ...more });
export const rule = (x1, y1, x2, y2, color, width, more = {}) => ({ ...LINE, x1, y1, x2, y2, color, width, ...more });

/** A place for a picture, by its centre. */
export const slot = newSlot;

/**
 * Text around y. x is its middle, or the edge it is aligned to; max: the
 * widest it may be (it is made smaller to fit).
 */
export const words = (text, x, y, size, color, more = {}) => ({ ...TEXT, text, cx: x, cy: y, size, color, ...more });

let groups = 0;
/** Pieces that belong together: a group. */
export function together(...pieces) {
  const group = `g${++groups}`;
  return pieces.flat().map((l) => ({ ...l, group }));
}

// ── building ───────────────────────────────────────────────────────────────

/** The year on a new-year card: next year's from July on. */
export const cardYear = (now, lang) => now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0) + (lang === 'th' ? 543 : 0);

/**
 * The background and the layers of a design on a canvas `width` px wide.
 * measure(layer) → {w, padX}: the width of a text layer and of its margin.
 */
export function buildDesign(design, { width, lang = 'th', now = new Date(), newId, measure }) {
  const k = width / design.w;
  const pieces = design.draw({ say: (th, en) => (lang === 'th' ? th : en), year: String(cardYear(now, lang)) }).flat();
  const layers = pieces.map((piece, i) => {
    const { max, ...l } = { ...piece, ...scaled(piece, k), id: String(i) };
    if (l.type !== 'text') return l;
    let m = measure(l);
    const wide = m.w - m.padX * 2;
    if (max && wide > max * k) {
      l.size *= (max * k) / wide;
      m = measure(l);
    }
    l.size = Math.floor(l.size * 10) / 10;
    if (l.align === 'left') l.cx += m.w / 2 - m.padX;
    if (l.align === 'right') l.cx -= m.w / 2 - m.padX;
    return l;
  });
  const background = typeof design.page === 'string'
    ? { type: 'solid', color: design.page }
    : { type: 'gradient', from: design.page[0], to: design.page[1], angle: design.page[2] };
  return { background, layers: renew(layers, newId) };
}
