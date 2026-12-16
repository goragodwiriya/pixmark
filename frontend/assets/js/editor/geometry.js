// Shapes of layers: text measuring, rotated boxes, hit testing.

import { fontStack } from '../fonts.js';

export const DEG = Math.PI / 180;

/** Rotate a vector by deg degrees. */
export function rotate(x, y, deg) {
  if (!deg) return { x, y };
  const r = deg * DEG, c = Math.cos(r), s = Math.sin(r);
  return { x: x * c - y * s, y: x * s + y * c };
}

const measureCtx = document.createElement('canvas').getContext('2d');
const metricsCache = new Map();

export function fontString(l) {
  return `${l.italic ? 'italic ' : ''}${l.bold ? 700 : 400} ${l.size}px ${fontStack(l.font)}`;
}

/**
 * The box of a text layer. The text block is padded a little so the frame
 * does not sit on the glyphs; a stroke and the "band" (two lines above and
 * below, as written across a copied ID card) widen it further.
 */
export function textMetrics(l) {
  const key = [l.text, l.font, l.size, l.bold, l.italic, l.lineHeight, l.stroke, l.band].join('|');
  const hit = metricsCache.get(key);
  if (hit) return hit;
  measureCtx.font = fontString(l);
  const lines = String(l.text ?? '').split('\n');
  const lineH = l.size * (l.lineHeight || 1.3);
  const widths = lines.map((s) => measureCtx.measureText(s).width);
  const textW = Math.max(l.size * 0.4, ...widths);
  const textH = lines.length * lineH;
  const stroke = l.stroke > 0 ? l.stroke : 0;
  const padX = l.size * 0.12 + stroke;
  const padY = l.size * 0.04 + stroke;
  let w = textW + padX * 2;
  let h = textH + padY * 2;
  let band = null;
  if (l.band) {
    const gap = l.size * 0.16;
    const width = Math.max(1, l.size * 0.06);
    const over = l.size * 0.35;
    band = { gap, width, over, y: textH / 2 + padY + gap + width / 2 };
    w += over * 2;
    h += (gap + width) * 2;
  }
  const m = { font: measureCtx.font, lines, widths, lineH, textW, textH, padX, padY, w, h, band };
  if (metricsCache.size > 800) metricsCache.clear();
  metricsCache.set(key, m);
  return m;
}

export function clearMetrics() { metricsCache.clear(); }

export function layerSize(l) {
  if (l.type === 'text') {
    const m = textMetrics(l);
    return { w: m.w, h: m.h };
  }
  return { w: l.w, h: l.h };
}

/** Corner points in picture space: tl, tr, br, bl. */
export function corners(l) {
  const { w, h } = layerSize(l);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => {
    const p = rotate(x, y, l.rot);
    return { x: l.cx + p.x, y: l.cy + p.y };
  });
}

export function bounds(l) {
  const pts = corners(l);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** A picture-space point in the layer's own frame (origin at its centre). */
export function toLocal(l, x, y) {
  return rotate(x - l.cx, y - l.cy, -l.rot);
}

export function hitLayer(l, x, y, tolerance = 0) {
  const { w, h } = layerSize(l);
  const p = toLocal(l, x, y);
  return Math.abs(p.x) <= w / 2 + tolerance && Math.abs(p.y) <= h / 2 + tolerance;
}

/** The topmost layer under a point. */
export function layerAt(layers, x, y, tolerance = 0) {
  for (let i = layers.length - 1; i >= 0; i--) {
    if (!layers[i].hidden && hitLayer(layers[i], x, y, tolerance)) return layers[i];
  }
  return null;
}

/**
 * Change a text layer's text keeping the edge it is aligned to in place:
 * left-aligned text grows to the right, right-aligned to the left, centred
 * text both ways; new lines grow downwards.
 */
export function setText(l, text) {
  const before = textMetrics(l);
  l.text = text;
  const after = textMetrics(l);
  let dx = 0;
  if (l.align === 'left') dx = (after.w - before.w) / 2;
  else if (l.align === 'right') dx = -(after.w - before.w) / 2;
  const dy = (after.h - before.h) / 2;
  const off = rotate(dx, dy, l.rot);
  l.cx += off.x;
  l.cy += off.y;
}

export function normaliseAngle(deg) {
  let d = ((deg % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return Math.round(d * 10) / 10;
}
