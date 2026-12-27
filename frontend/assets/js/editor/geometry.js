// Shapes of layers: text measuring, rotated boxes, lines, hit testing.

import { fontStack } from '../fonts.js';
import { ART, isArt } from './art.js';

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
  const key = [l.text, l.font, l.size, l.bold, l.italic, l.lineHeight, l.stroke, l.band, l.bg ? l.bgPad : ''].join('|');
  const hit = metricsCache.get(key);
  if (hit) return hit;
  measureCtx.font = fontString(l);
  const lines = String(l.text ?? '').split('\n');
  const lineH = l.size * (l.lineHeight || 1.3);
  const widths = lines.map((s) => measureCtx.measureText(s).width);
  const textW = Math.max(l.size * 0.4, ...widths);
  const textH = lines.length * lineH;
  const stroke = l.stroke > 0 ? l.stroke : 0;
  const extra = l.bg ? l.size * ((l.bgPad ?? 30) / 100) : 0;
  const padX = l.size * 0.12 + stroke + extra;
  const padY = l.size * 0.04 + stroke + extra * 0.6;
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

export function measureText(font, text) {
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

// ── watermarks: placed relative to the picture ─────────────────────────────

/** Where a watermark goes on a W×H picture: {cx, cy, w, h} (tile: the cell). */
export function watermarkBox(l, W, H) {
  const margin = Math.min(W, H) * ((l.margin ?? 3) / 100);
  let w, h;
  if (l.mode === 'image') {
    w = W * 0.25 * ((l.scale ?? 100) / 100);
    h = w * ((l.natH || 1) / (l.natW || 1));
  } else {
    const size = Math.max(6, Math.round(Math.min(W, H) * 0.06 * ((l.scale ?? 100) / 100)));
    w = measureText(`700 ${size}px ${fontStack(l.font || 'Sarabun')}`, l.text || ' ') + size * 0.2;
    h = size * 1.3;
  }
  const pos = l.position || 'br';
  const col = pos[1] === 'l' ? 0 : pos[1] === 'c' ? 1 : 2;
  const row = pos[0] === 't' ? 0 : pos[0] === 'm' ? 1 : 2;
  const cx = col === 0 ? margin + w / 2 : col === 1 ? W / 2 : W - margin - w / 2;
  const cy = row === 0 ? margin + h / 2 : row === 1 ? H / 2 : H - margin - h / 2;
  return pos === 'tile' ? { cx: W / 2, cy: H / 2, w, h } : { cx, cy, w, h };
}

// ── sizes and boxes ────────────────────────────────────────────────────────

export function layerSize(l) {
  if (l.type === 'text') {
    const m = textMetrics(l);
    return { w: m.w, h: m.h };
  }
  return { w: l.w || 1, h: l.h || 1 };
}

export const lineLength = (l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
export const lineAngle = (l) => Math.atan2(l.y2 - l.y1, l.x2 - l.x1) / DEG;

/** A line as a box: centre, length, thickness, angle. */
export function lineBox(l) {
  const pad = Math.max(l.width * 2.2, 8);
  return { cx: (l.x1 + l.x2) / 2, cy: (l.y1 + l.y2) / 2, w: lineLength(l) + pad, h: pad, rot: lineAngle(l) };
}

/** Corner points in picture space: tl, tr, br, bl. */
export function corners(l, W = 0, H = 0) {
  let box;
  if (l.type === 'line') box = lineBox(l);
  else if (l.type === 'watermark') box = { ...watermarkBox(l, W, H), rot: l.position === 'tile' ? 0 : l.rot };
  else box = { ...layerSize(l), cx: l.cx, cy: l.cy, rot: l.rot };
  const { w, h } = box;
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => {
    const p = rotate(x, y, box.rot);
    return { x: box.cx + p.x, y: box.cy + p.y };
  });
}

export function bounds(l, W = 0, H = 0) {
  if (l.type === 'line') {
    const p = l.width / 2;
    return { minX: Math.min(l.x1, l.x2) - p, maxX: Math.max(l.x1, l.x2) + p, minY: Math.min(l.y1, l.y2) - p, maxY: Math.max(l.y1, l.y2) + p };
  }
  const pts = corners(l, W, H);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/** A picture-space point in the layer's own frame (origin at its centre). */
export function toLocal(l, x, y) {
  return rotate(x - l.cx, y - l.cy, -(l.rot || 0));
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const RING_KINDS = new Set(['rect', 'roundrect', 'ellipse']);

export function hitLayer(l, x, y, tolerance = 0) {
  if (l.hidden || l.type === 'watermark') return false;
  if (l.type === 'line') return segDist(x, y, l.x1, l.y1, l.x2, l.y2) <= l.width / 2 + tolerance + 2;
  const { w, h } = layerSize(l);
  const p = toLocal(l, x, y);
  const inBox = Math.abs(p.x) <= w / 2 + tolerance && Math.abs(p.y) <= h / 2 + tolerance;
  if (!inBox) return false;
  if (l.type === 'path') {
    const pts = l.pts;
    const r = (l.size || 4) / 2 + tolerance + 2;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      if (segDist(p.x, p.y, pts[i] * w, pts[i + 1] * h, pts[i + 2] * w, pts[i + 3] * h) <= r) return true;
    }
    return pts.length === 2 && Math.hypot(p.x - pts[0] * w, p.y - pts[1] * h) <= r;
  }
  // What is inside a round ornament can be reached through it.
  if (l.type === 'shape' && isArt(l.kind) && Math.hypot(p.x / (w / 2), p.y / (h / 2)) < (ART[l.kind].hole || 0)) return false;
  const hollow = (l.type === 'shape' && l.fillOn === false && RING_KINDS.has(l.kind))
    || (l.type === 'note' && l.fill === 'none');
  if (hollow) {
    const sw = (l.type === 'note' ? l.width : l.strokeWidth) || 2;
    const t = sw / 2 + tolerance + 3;
    if ((l.kind || l.shape) === 'ellipse') {
      const rx = w / 2, ry = h / 2;
      const d = Math.hypot(p.x / rx, p.y / ry);
      const tn = t / Math.min(rx, ry);
      return Math.abs(d - 1) <= tn;
    }
    return !(Math.abs(p.x) < w / 2 - t && Math.abs(p.y) < h / 2 - t);
  }
  return true;
}

/** The topmost layer under a point. */
export function layerAt(layers, x, y, tolerance = 0) {
  for (let i = layers.length - 1; i >= 0; i--) {
    if (hitLayer(layers[i], x, y, tolerance)) return layers[i];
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

/**
 * Freehand points (picture space) → a path layer's box and normalised points.
 * The box includes the stroke, so the frame sits around the ink.
 */
export function pathFromPoints(points, size) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX + size, h = maxY - minY + size;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const pts = [];
  for (const p of points) pts.push(round4((p.x - cx) / w), round4((p.y - cy) / h));
  return { cx, cy, w, h, rot: 0, pts };
}

const round4 = (v) => Math.round(v * 10000) / 10000;

/** Picture-space points into a path layer's normalised frame. */
export function toPathFrame(l, points) {
  const { w, h } = layerSize(l);
  const out = [];
  for (const p of points) {
    const q = toLocal(l, p.x, p.y);
    out.push(round4(q.x / w), round4(q.y / h));
  }
  return out;
}

/** Simplify a freehand stroke (drops points closer than `min`). */
export function thin(points, min) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1], b = points[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) >= min) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}
