import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, blur1, dropSpecks, sketch } from '../frontend/assets/js/editor/sketch.js';

const W = 240, H = 160;
/** A picture from colour(x, y) → [r, g, b, a?]. */
const picture = (colour, w = W, h = H) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a = 255] = colour(x, y); d.set([r, g, b, a], (y * w + x) * 4); }
  return d;
};
const at = (d, x, y, w = W) => [...d.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
const darkest = (d, x0, x1, y) => { let v = 255; for (let x = x0; x < x1; x++) v = Math.min(v, at(d, x, y)[0]); return v; };

test('blur keeps the sum and a flat area, whichever way it is worked out', () => {
  for (const sigma of [0.2, 0.8, 2.5, 3, 9]) {
    const flat = blur1(new Float32Array(W * H).fill(0.4), W, H, sigma);
    assert.ok(flat.every((v) => Math.abs(v - 0.4) < 1e-4), `flat ${sigma}`);
    const dot = new Float32Array(W * H);
    dot[80 * W + 120] = 1;
    const out = blur1(dot, W, H, sigma);
    assert.ok(Math.abs(out.reduce((s, v) => s + v, 0) - 1) < 1e-3, `sum ${sigma}`);
    assert.ok(Math.abs(out[80 * W + 118] - out[80 * W + 122]) < 1e-5 && Math.abs(out[78 * W + 120] - out[82 * W + 120]) < 1e-5, `even ${sigma}`);
  }
  assert.equal(blur1(new Float32Array(6).fill(1), 3, 2, 8).length, 6);
});

test('ink: a line at an edge, paper elsewhere', () => {
  const out = sketch(picture((x) => (x < 120 ? [40, 40, 40] : [220, 220, 220])), W, H);
  assert.ok(darkest(out, 110, 130, 80) < 90, 'line');
  assert.deepEqual([at(out, 20, 80), at(out, 220, 80)], [[255, 255, 255, 255], [255, 255, 255, 255]]);
  const flat = sketch(picture(() => [90, 140, 60]), W, H);
  assert.ok(flat.every((v) => v === 255));
});

test('ink: colours that are equally light still get a line', () => {
  const grey = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
  const [a, b] = [[200, 90, 60], [80, 151, 60]];
  assert.ok(Math.abs(grey(a) - grey(b)) < 2);
  assert.ok(darkest(sketch(picture((x) => (x < 120 ? a : b)), W, H), 108, 132, 80) < 120);
});

test('thicker lines have more ink, and so has more detail', () => {
  const p = picture((x, y) => { const v = 130 + 60 * Math.sin(x / 9) + 14 * Math.sin(y / 2); return [v, v, v]; });
  const ink = (o) => { const d = sketch(p, W, H, o); let s = 0; for (let i = 0; i < d.length; i += 4) s += 255 - d[i]; return s; };
  assert.ok(ink({ detail: 90 }) > ink({ detail: 10 }));
  const edge = picture((x) => (x < 600 ? [40, 40, 40] : [220, 220, 220]), 1200, 40);
  const wide = (line) => { const d = sketch(edge, 1200, 40, { line }); let n = 0; for (let x = 0; x < 1200; x++) if (at(d, x, 20, 1200)[0] < 128) n++; return n; };
  assert.ok(wide(100) > wide(40) && wide(40) > wide(0));
});

test('specks go, lines stay, faint marks go', () => {
  const ink = new Float32Array(W * H);
  ink[500] = 1;
  for (let x = 20; x < 60; x++) { ink[40 * W + x] = 1; ink[90 * W + x] = 0.4; }
  dropSpecks(ink, W, H, 10, 0.75);
  assert.deepEqual([ink[500], ink[40 * W + 30], ink[90 * W + 30]], [0, 1, 0]);
});

test('every style: lines only on nothing, in the colour asked for; a cut-out stays cut out', () => {
  const p = picture((x, y) => (Math.hypot(x - 120, y - 80) < 50 ? [180, 80, 40] : [0, 0, 0, 0]));
  for (const style of STYLES) {
    const clear = sketch(p, W, H, { style, clear: true, color: '#1d4ed8' });
    const white = sketch(p, W, H, { style, color: '#1d4ed8' });
    assert.equal(at(clear, 5, 5)[3], 0, style);
    assert.equal(at(white, 5, 5)[3], 0, style);
    assert.equal(at(white, 120, 80)[3], 255, style);
    let n = 0;
    for (let i = 0; i < clear.length; i += 4) {
      if (clear[i + 3] < 40) continue;
      n++;
      if (style !== 'crayon') assert.deepEqual([...clear.subarray(i, i + 3)], [0x1d, 0x4e, 0xd8]);
    }
    assert.ok(n > 100, `${style} ${n}`);
  }
  const strong = at(sketch(p, W, H, { style: 'crayon' }), 120, 80);
  assert.ok(strong[0] > strong[2], 'crayon keeps the hue');
});
