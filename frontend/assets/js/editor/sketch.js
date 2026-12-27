// A picture as a line drawing, worked out on this computer:
//   ink      clean lines where light meets dark, nothing else
//   pencil   grey strokes and a little shade
//   crayon   the same strokes over soft colours of the picture
//
// Only arrays in and out, no page needed: it runs in a worker
// (sketch-worker.js) and in tests. Sizes follow the picture's long side, so a
// small preview shows what the full picture will look like.

export const STYLES = ['ink', 'pencil', 'crayon'];
export const DEFAULT_SKETCH = { style: 'ink', line: 40, detail: 50, color: '#1c1c1c', clear: false };

/** Blur of one channel. Exact for thin lines, three box passes for wide ones. */
export function blur1(src, w, h, sigma) {
  if (sigma < 0.3) return src.slice();
  if (sigma < 3) {
    const r = Math.ceil(sigma * 2.6), k = new Float32Array(r + 1);
    let sum = 0;
    for (let i = 0; i <= r; i++) { k[i] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += i ? 2 * k[i] : k[i]; }
    for (let i = 0; i <= r; i++) k[i] /= sum;
    const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let v = src[row + x] * k[0];
        for (let i = 1; i <= r; i++) v += (src[row + (x < i ? 0 : x - i)] + src[row + (x + i < w ? x + i : w - 1)]) * k[i];
        tmp[row + x] = v;
      }
    }
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) out[row + x] = tmp[row + x] * k[0];
      for (let i = 1; i <= r; i++) {
        const up = (y < i ? 0 : y - i) * w, down = (y + i < h ? y + i : h - 1) * w;
        for (let x = 0; x < w; x++) out[row + x] += (tmp[up + x] + tmp[down + x]) * k[i];
      }
    }
    return out;
  }
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  let a = src.slice(), b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    boxRows(a, b, w, h, r);
    boxColumns(b, a, w, h, r);
  }
  return a;
}

function boxRows(src, out, w, h, r) {
  const n = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w, end = row + w - 1;
    let s = src[row] * (r + 1);
    for (let x = 0; x < r; x++) s += src[Math.min(row + x, end)];
    for (let x = 0; x < w; x++) {
      s += src[Math.min(row + x + r, end)] - src[x > r ? row + x - r - 1 : row];
      out[row + x] = s * n;
    }
  }
}

function boxColumns(src, out, w, h, r) {
  const n = 1 / (2 * r + 1), s = new Float64Array(w), end = (h - 1) * w;
  for (let x = 0; x < w; x++) s[x] = src[x] * (r + 1);
  for (let y = 0; y < r; y++) { const row = Math.min(y, h - 1) * w; for (let x = 0; x < w; x++) s[x] += src[row + x]; }
  for (let y = 0; y < h; y++) {
    const add = y + r < h ? (y + r) * w : end, drop = y > r ? (y - r - 1) * w : 0, row = y * w;
    for (let x = 0; x < w; x++) { s[x] += src[add + x] - src[drop + x]; out[row + x] = s[x] * n; }
  }
}

const step = (lo, hi, v) => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/** Lightness 0-1 seen through a colour, on white paper so that a cut-out keeps an outline. */
function lightness(data, n, [r, g, b] = [0.299, 0.587, 0.114]) {
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = data[p + 3] / 255;
    L[i] = ((r * data[p] + g * data[p + 1] + b * data[p + 2]) * a + 255 * (1 - a)) / 255;
  }
  return L;
}

/** Takes out marks smaller than `least` pixels, or faint all over: grain and texture, not lines. */
export function dropSpecks(ink, w, h, least, strong = 0) {
  const seen = new Uint8Array(ink.length), stack = new Int32Array(ink.length);
  for (let start = 0; start < ink.length; start++) {
    if (seen[start] || ink[start] < 0.12) continue;
    let top = 0, size = 0, peak = 0;
    seen[start] = 1;
    stack[top++] = start;
    // The stack is read as a queue, so what was visited stays in it.
    while (size < top) {
      const i = stack[size++], x = i % w, y = (i - x) / w;
      if (ink[i] > peak) peak = ink[i];
      for (let yy = y ? y - 1 : 0; yy <= y + 1 && yy < h; yy++) {
        for (let xx = x ? x - 1 : 0; xx <= x + 1 && xx < w; xx++) {
          const j = yy * w + xx;
          if (!seen[j] && ink[j] >= 0.12) { seen[j] = 1; stack[top++] = j; }
        }
      }
    }
    if (size < least || peak < strong) for (let i = 0; i < size; i++) ink[stack[i]] = 0;
  }
}

/** The same paper grain every time, 0-1. */
const grain = (x, y) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };

/** Slanted strokes of a pencil `size` pixels wide laid side by side, 0-1. */
function hatch(x, y, size) {
  const across = (x * 0.8 + y * 0.6) / size, along = (y * 0.8 - x * 0.6) / (size * 14);
  const c = Math.floor(across), f = across - c, at = Math.floor(along + grain(c, 7)), next = Math.floor(along + grain(c + 1, 7));
  return grain(c, at) * (1 - f) + grain(c + 1, next) * f;
}

/** Lines where one side is darker, in lightness or in a colour, 0-1. */
function inkLines(data, w, h, long, line, k) {
  const ink = new Float32Array(w * h), sigma = Math.max(0.55, long * (0.00035 + (line / 100) * 0.0022));
  // How dark the darker side has to be; a line goes on where it gets fainter.
  const from = 0.004 + 0.042 * (1 - k) ** 1.6, to = from * 1.7 + 0.008;
  // Red and blue too: orange fur on green grass is as light as the grass.
  for (const through of [undefined, [1, 0, 0], [0, 0, 1]]) {
    // Fine texture (hair, grass) goes first, the more the less detail is wanted.
    const base = blur1(lightness(data, w * h, through), w, h, long * 0.0016 * (1 - k));
    const near = blur1(base, w, h, sigma), far = blur1(base, w, h, sigma * 1.8);
    const less = through ? 0.75 : 1;
    for (let i = 0; i < ink.length; i++) {
      // Against the light around it, so that shadows get lines too.
      const d = (less * (far[i] - near[i])) / (0.25 + 0.75 * far[i]);
      if (d > ink[i]) ink[i] = d;
    }
  }
  for (let i = 0; i < ink.length; i++) ink[i] = step(from, to, ink[i]);
  dropSpecks(ink, w, h, (long * 0.006 * (1.5 - k)) ** 2 * 0.6, 0.75);
  return ink;
}

/** Strokes of a soft pencil: dark against the light around, and shade in the dark parts, 0-1. */
function pencilStrokes(L, w, h, long, line, k, shading) {
  const ink = new Float32Array(L.length), size = Math.max(1.2, long * 0.0022);
  const soft = blur1(L, w, h, Math.max(0.8, long * (0.0012 + (line / 100) * 0.009)));
  const calm = blur1(L, w, h, long * 0.0009 * (1 - k)), strength = 1.1 + 2.4 * k;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const edge = (1 - Math.min(1, (calm[i] + 0.02) / (soft[i] + 0.02))) * strength;
      const shade = shading * (1 - soft[i]) ** 1.4 * (0.35 + 1.3 * hatch(x, y, size));
      const v = Math.min(1, edge + shade);
      ink[i] = v * (1 - 0.3 * grain(x, y) * (1 - v));
    }
  }
  return ink;
}

/**
 * RGBA in, RGBA out. style: see STYLES; line: how thick, detail: how much is
 * drawn (0-100); color: of the ink (not for crayon); clear: only the strokes,
 * on nothing, instead of on white paper.
 */
export function sketch(data, w, h, options = {}) {
  const o = { ...DEFAULT_SKETCH, ...options }, n = w * h;
  const long = Math.max(w, h), k = o.detail / 100, crayon = o.style === 'crayon', size = Math.max(1.2, long * 0.0026);
  const ink = o.style === 'ink' ? inkLines(data, w, h, long, o.line, k)
    : pencilStrokes(lightness(data, n), w, h, long, o.line, k, crayon ? 0.12 : 0.42);
  const out = new Uint8ClampedArray(n * 4);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(o.color.slice(i, i + 2), 16));
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const v = ink[i], had = data[p + 3];
    let R = r, G = g, B = b, a = v;
    if (crayon) {
      // The picture's colour, paler; the strokes darken it.
      const x = i % w, y = (i / w) | 0;
      const keep = 0.34 + 0.42 * hatch(x, y, size) - 0.12 * grain(x, y), dark = 1 - 0.8 * v;
      R = (255 - (255 - data[p]) * keep) * dark;
      G = (255 - (255 - data[p + 1]) * keep) * dark;
      B = (255 - (255 - data[p + 2]) * keep) * dark;
      a = 1 - Math.min(R, G, B) / 255;
      if (a > 0) { R = 255 - (255 - R) / a; G = 255 - (255 - G) / a; B = 255 - (255 - B) / a; }
    }
    if (o.clear) {
      out[p] = R; out[p + 1] = G; out[p + 2] = B;
      out[p + 3] = a * had;
    } else {
      out[p] = 255 - (255 - R) * a; out[p + 1] = 255 - (255 - G) * a; out[p + 2] = 255 - (255 - B) * a;
      out[p + 3] = had;
    }
  }
  return out;
}
