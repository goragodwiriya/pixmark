// Sizes of new designs: the ready-made ones, and from millimetres or pixels
// to the canvas they are drawn on. No page or document needed (tests/).

/** Pixels to the inch of a size given in pixels: what CSS and the PDF use. */
export const SCREEN_DPI = 96;

const MAX_SIDE = 12000;        // px
const MAX_PIXELS = 50_000_000; // about A2 at 300 dpi and a half more
const MIN_SIDE = 16;           // px

/** Ready-made sizes, as they stand: [id, width, height]. */
export const PRESETS = {
  mm: [
    ['namecard', 90, 54], ['a6', 105, 148], ['postcard', 152, 102], ['a5', 148, 210],
    ['a4', 210, 297], ['certificate', 297, 210], ['a3', 297, 420], ['a2', 420, 594],
  ],
  px: [
    ['square', 1080, 1080], ['portrait', 1080, 1350], ['story', 1080, 1920], ['wide', 1920, 1080],
  ],
};

export const mmOf = (px, dpi) => (px / dpi) * 25.4;

/** Dots per inch for a printed size: 300, or less when that is too many pixels. */
export function bestDpi(wmm, hmm) {
  for (const dpi of [300, 200, 150, 100]) if (!sizeError(pixels(wmm, dpi), pixels(hmm, dpi))) return dpi;
  return 72;
}

const pixels = (mm, dpi) => Math.round((mm / 25.4) * dpi);

function sizeError(w, h) {
  if (!(w >= MIN_SIDE && h >= MIN_SIDE)) return 'small';
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) return 'large';
  return '';
}

/** {w, h, unit: 'mm'|'px', dpi} → {width, height, dpi, error: ''|'small'|'large'} */
export function designSize({ w, h, unit, dpi }) {
  const mm = unit === 'mm';
  const d = mm ? dpi : SCREEN_DPI;
  const width = mm ? pixels(w, d) : Math.round(w), height = mm ? pixels(h, d) : Math.round(h);
  return { width, height, dpi: d, error: sizeError(width, height) };
}

/** A PDF page the size of the picture itself (see internal/pdf Sheet). */
export function realSheet(width, height, dpi) {
  const w = mmOf(width, dpi), h = mmOf(height, dpi);
  return { w, h, items: [[0, 0, w, h]], lines: [] };
}
