// Pieces the ready-made designs share. See gallery.js for the basic ones.

import { circle, rule, shape, together, words } from './gallery.js';
import { ART } from './art.js';

/** An ornament of art.js, w wide, in its own proportions. */
export const art = (kind, cx, cy, w, fill, more = {}) => shape(kind, cx, cy, w, (w * ART[kind].h) / ART[kind].w, fill, more);

/** A corner ornament in the four corners of a W × H page, `inset` from its edges. */
export const corners = (kind, W, H, inset, size, color) => {
  const a = inset + size / 2;
  return together([[a, a, 0], [W - a, a, 90], [W - a, H - a, 180], [a, H - a, 270]].map(([x, y, rot]) => art(kind, x, y, size, color, { rot })));
};

/** One day of a programme: the day, and what happens below it. */
export const day = (x, y, k, title, lines, color, soft) => together(
  words(title, x, y, 38 * k, color, { bold: true, max: 860 * k }),
  words(lines.join('\n'), x, y + (26 + 25 * lines.length) * k, 36 * k, soft, { max: 860 * k }),
);

/** A stem with leaves, from x, y, `len` long towards `deg` (0 = right). */
export function sprig(x, y, len, deg, color, pairs = 5) {
  const a = (deg * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
  const out = [rule(x, y, x + ux * len, y + uy * len, color, len * 0.012)];
  for (let i = 1; i <= pairs; i++) {
    const d = (len * i) / (pairs + 0.4), size = len * 0.2 * (1 - (i - 1) / (pairs * 1.6));
    for (const side of [-1, 1]) {
      const b = a + side * 0.75;
      out.push(shape('ellipse', x + ux * d + Math.cos(b) * size * 0.5, y + uy * d + Math.sin(b) * size * 0.5, size, size * 0.38, color, { rot: deg + side * 43 }));
    }
  }
  return together(out);
}

/** A firework: rays around a point. */
export function burst(cx, cy, r, color, rays = 12) {
  const out = [];
  for (let i = 0; i < rays; i++) {
    const a = (i * 2 * Math.PI) / rays, long = i % 2 ? 0.72 : 1;
    out.push(rule(cx + Math.cos(a) * r * 0.32, cy + Math.sin(a) * r * 0.32, cx + Math.cos(a) * r * long, cy + Math.sin(a) * r * long, color, r * 0.045, { endCap: 'dot' }));
  }
  return together(out);
}

export function balloon(cx, cy, w, color, string) {
  const h = w * 1.2;
  return together(
    rule(cx, cy + h / 2 + w * 0.08, cx, cy + h / 2 + string, '#9b8f7a', w * 0.025),
    shape('triangle', cx, cy + h / 2 + w * 0.05, w * 0.16, w * 0.14, color),
    shape('ellipse', cx, cy, w, h, color),
    shape('ellipse', cx - w * 0.2, cy - h * 0.22, w * 0.16, h * 0.24, '#ffffff', { opacity: 0.45, rot: 25 }),
  );
}

/** Small dots here and there: [x, y, size, colour number]. */
export const confetti = (spots, colors) => together(spots.map(([x, y, d, c]) => circle(x, y, d, colors[c % colors.length])));

/** A label with a coloured box around it. */
export const button = (text, cx, cy, w, h, size, fill, color, more = {}) => together(
  shape('roundrect', cx, cy, w, h, fill, { radius: 100 }),
  words(text, cx, cy + size * 0.05, size, color, { font: 'Kanit', bold: true, max: w - h * 0.8, ...more }),
);
