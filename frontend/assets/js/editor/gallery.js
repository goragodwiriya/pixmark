// Ready-made designs: turning one of gallery-pages.js into the layers of a
// new page. No page or document needed: how wide text is comes in as measure.
//
// A design is drawn in the units of its size (millimetres, or pixels for the
// screen) and grown to the canvas, so one drawing serves every resolution.
// All of it is ordinary layers: nothing here is special once it is open.

import { renew, scaled } from './arrange.js';
import { newSlot } from './slot.js';
import { retone } from './tone.js';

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

const piecesOf = (design, lang, now) => design.draw({ say: (th, en) => (lang === 'th' ? th : en), year: String(cardYear(now, lang)) }).flat();

/** The words on a design, in the order buildDesign takes others for them. */
export const textsOf = (design, lang = 'th', now = new Date()) => piecesOf(design, lang, now).filter((p) => p.type === 'text').map((p) => p.text);

/**
 * One long line that has to fit `most` px: smaller letters, on several lines
 * where that lets them be larger. widthOf(line) is its width at full size.
 * Lines end between words, in Thai too. Returns {text, k}: k times the size.
 */
export function reflow(text, widthOf, most) {
  let best = { text, k: Math.min(1, most / widthOf(text)) };
  if (best.k > 0.7 || text.includes('\n')) return best;
  const words = typeof Intl !== 'undefined' && Intl.Segmenter
    ? [...new Intl.Segmenter('th', { granularity: 'word' }).segment(text)].map((s) => s.segment) : text.split(/(?<= )/);
  for (let n = 2; n <= 4; n++) {
    const lines = [''], each = widthOf(text) / n;
    for (const w of words) {
      const now = lines.at(-1);
      // On to the next line at the nearer side of an even share; "ๆ" and stops stay with their word.
      if (now.trim() && lines.length < n && widthOf(now + w) - each > each - widthOf(now) && !/^[\sๆฯ.,!?)\]]/.test(w)) lines.push(w);
      else lines[lines.length - 1] += w;
    }
    const cut = lines.map((s) => s.trim()).filter(Boolean);
    const k = Math.min(1.2 / cut.length, most / Math.max(...cut.map(widthOf)));
    if (k > best.k) best = { text: cut.join('\n'), k };
  }
  return best;
}

/** Other words in the place of a design's own; '' leaves the piece out. More lines than there were get smaller letters. */
function withTexts(pieces, texts) {
  let i = 0;
  return pieces.flatMap((p) => {
    if (p.type !== 'text') return [p];
    const text = texts[i++];
    if (typeof text !== 'string') return [p];
    if (!text.trim()) return [];
    const lines = (s) => s.split('\n').length;
    return [{ ...p, changed: true, text, size: p.size * Math.min(1, lines(p.text) / lines(text)) }];
  });
}

/**
 * The background and the layers of a design on a canvas `width` px wide.
 * measure(layer) → {w, padX}: the width of a text layer and of its margin.
 * texts: words in place of the design's own, by their number (see textsOf);
 * tone: a colour to turn the design's colours to.
 */
export function buildDesign(design, { width, lang = 'th', now = new Date(), newId, measure, texts = {}, tone = '' }) {
  const k = width / design.w;
  const pieces = withTexts(piecesOf(design, lang, now), texts);
  const layers = pieces.map((piece, i) => {
    const { max, changed, ...l } = { ...piece, ...scaled(piece, k), id: String(i) };
    if (l.type !== 'text') return l;
    let m = measure(l);
    const wide = m.w - m.padX * 2;
    if (max && wide > max * k) {
      const fit = changed ? reflow(l.text, (text) => { const x = measure({ ...l, text }); return x.w - x.padX * 2; }, max * k) : { text: l.text, k: (max * k) / wide };
      l.text = fit.text;
      l.size *= fit.k;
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
  const look = tone ? retone({ background, layers }, tone, { w: width, h: design.h * k }) : { background, layers };
  return { background: look.background, layers: renew(look.layers, newId) };
}
