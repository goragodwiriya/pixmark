// Pixel arithmetic for the "develop" settings: tone and colour, filters,
// detail (sharpen, clarity, smoothing) and effects. Pure functions on RGBA
// arrays, with no DOM, so the same code runs in the page and in the worker.
//
// WebKitGTK - the window's browser engine - ignores canvas `filter`, so every
// look is computed here rather than with CSS filter strings.

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ── neutral values ─────────────────────────────────────────────────────────

export const DEFAULT_ADJUST = {
  brightness: 100, contrast: 100, exposure: 0, gamma: 100,
  shadows: 0, highlights: 0, whites: 0, blacks: 0,
  saturation: 100, vibrance: 0, hue: 0, temperature: 0, tint: 0,
  opacity: 100, blur: 0,
};
export const DEFAULT_ENHANCE = { sharpen: 0, clarity: 0, texture: 0, noise: 0, smooth: 0, dehaze: 0 };
export const DEFAULT_EFFECTS = { motion: 0, pixelate: 0, mosaic: 0, vignette: 0, glow: 0, shadow: 0 };
export const DEFAULT_TRANSFORM = { rotate: 0, flipH: false, flipV: false, fill: false };
export const DEFAULT_BACKGROUND = { type: 'transparent', color: '#ffffff', from: '#ff6b35', to: '#4ecdc4', angle: 135, blur: 24, padding: 0 };

export function defaultDev() {
  return {
    adjust: { ...DEFAULT_ADJUST },
    enhance: { ...DEFAULT_ENHANCE },
    effects: { ...DEFAULT_EFFECTS },
    filter: 'original',
    filterAmount: 100,
    transform: { ...DEFAULT_TRANSFORM },
    background: { ...DEFAULT_BACKGROUND },
  };
}

const same = (a, b) => Object.keys(b).every((k) => a?.[k] === b[k]);

export const isNeutralAdjust = (a) => same(a, DEFAULT_ADJUST);
export const isNeutralEnhance = (e) => same(e, DEFAULT_ENHANCE);
export const isNeutralEffects = (e) => same(e, DEFAULT_EFFECTS);

/** True when the develop settings leave the picture exactly as it is. */
export function isNeutralDev(dev) {
  if (!dev) return true;
  return isNeutralAdjust(dev.adjust) && isNeutralEnhance(dev.enhance) && isNeutralEffects(dev.effects)
    && (dev.filter === 'original' || !dev.filter || !dev.filterAmount)
    && same(dev.transform, DEFAULT_TRANSFORM)
    && (dev.background?.type || 'transparent') === 'transparent';
}

// ── filters (the CSS filter functions, as colour matrices) ─────────────────

// Each preset is a list of [function, amount] applied in order, then mixed
// with the unfiltered picture by "filter amount".
export const FILTERS = {
  original: [],
  vintage: [['sepia', 0.5], ['contrast', 1.1], ['brightness', 0.95], ['saturate', 1.3]],
  warm: [['saturate', 1.2], ['hue', -10], ['brightness', 1.05]],
  cool: [['saturate', 1.1], ['hue', 15], ['brightness', 0.98]],
  bw: [['grayscale', 1], ['contrast', 1.15]],
  sepia: [['sepia', 0.85], ['contrast', 1.05], ['brightness', 1.05]],
  hdr: [['contrast', 1.3], ['saturate', 1.4], ['brightness', 1.05]],
  film: [['sepia', 0.25], ['contrast', 1.15], ['saturate', 1.2], ['brightness', 0.95]],
  matte: [['contrast', 0.9], ['brightness', 1.05], ['saturate', 0.9]],
  soft: [['brightness', 1.05], ['saturate', 0.95], ['contrast', 0.95], ['soften', 0.35]],
  dramatic: [['contrast', 1.4], ['saturate', 1.3], ['brightness', 0.9]],
  mono: [['grayscale', 1], ['contrast', 1.3], ['brightness', 0.95]],
  cyberpunk: [['saturate', 1.5], ['hue', -20], ['contrast', 1.2]],
  sunset: [['sepia', 0.3], ['saturate', 1.4], ['hue', -15], ['brightness', 1.05]],
  document: [['saturate', 0.35], ['contrast', 1.45], ['brightness', 1.12]],
  photocopy: [['grayscale', 1], ['contrast', 1.7], ['brightness', 1.18]],
};

// A 3×4 affine colour transform [r0 r1 r2 r3, g.., b..]: out = M·[r g b 1],
// colours in 0..1.
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function mul(a, b) { // a after b
  const o = new Array(12);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      let v = c === 3 ? a[r * 4 + 3] : 0;
      for (let k = 0; k < 3; k++) v += a[r * 4 + k] * b[k * 4 + c];
      o[r * 4 + c] = v;
    }
  }
  return o;
}

const lin = (m) => [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0];

function opMatrix(fn, v) {
  switch (fn) {
    case 'brightness': return [v, 0, 0, 0, 0, v, 0, 0, 0, 0, v, 0];
    case 'contrast': { const o = 0.5 - 0.5 * v; return [v, 0, 0, o, 0, v, 0, o, 0, 0, v, o]; }
    case 'saturate': return lin([
      0.213 + 0.787 * v, 0.715 - 0.715 * v, 0.072 - 0.072 * v,
      0.213 - 0.213 * v, 0.715 + 0.285 * v, 0.072 - 0.072 * v,
      0.213 - 0.213 * v, 0.715 - 0.715 * v, 0.072 + 0.928 * v]);
    case 'hue': {
      const a = (v * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      return lin([
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]);
    }
    case 'sepia': { const k = 1 - v; return lin([
      0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k,
      0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k,
      0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k]); }
    case 'grayscale': { const k = 1 - v; return lin([
      0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k,
      0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k,
      0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k]); }
    case 'invert': return [1 - 2 * v, 0, 0, v, 0, 1 - 2 * v, 0, v, 0, 0, 1 - 2 * v, v];
    default: return IDENTITY;
  }
}

/** The colour matrix of a list of filter functions, mixed in by amount (0..1). */
export function filterMatrix(ops, amount = 1) {
  let m = IDENTITY;
  for (const [fn, v] of ops) m = mul(opMatrix(fn, v), m);
  if (amount >= 1) return m;
  return m.map((x, i) => IDENTITY[i] + (x - IDENTITY[i]) * amount);
}

// ── tone and colour ────────────────────────────────────────────────────────

/** 256-entry tone curve from exposure, brightness, levels, shadows/highlights, contrast, gamma. */
export function toneLUT(a) {
  const lut = new Float32Array(256);
  const ev = Math.pow(2, (a.exposure || 0) / 50);
  const br = (a.brightness ?? 100) / 100;
  const bp = a.blacks < 0 ? (-a.blacks / 100) * 0.15 : 0;
  const lift = a.blacks > 0 ? (a.blacks / 100) * 0.12 : 0;
  const wp = a.whites > 0 ? 1 - (a.whites / 100) * 0.2 : 1;
  const cap = a.whites < 0 ? 1 + (a.whites / 100) * 0.15 : 1;
  const sh = (a.shadows || 0) / 100, hl = (a.highlights || 0) / 100;
  const ct = (a.contrast ?? 100) / 100;
  const g = 100 / (a.gamma || 100);
  for (let i = 0; i < 256; i++) {
    let x = (i / 255) * ev * br;
    x = (x - bp) / (wp - bp);
    x = lift + clamp01(x) * (cap - lift);
    x += sh * 1.2 * x * (1 - x) * (1 - x);
    x += hl * 1.2 * x * x * (1 - x);
    x = (clamp01(x) - 0.5) * ct + 0.5;
    x = Math.pow(clamp01(x), g);
    lut[i] = x;
  }
  return lut;
}

/** Saturation, hue, white balance and dehaze as one colour matrix. */
export function adjustMatrix(a, dehaze = 0) {
  let m = IDENTITY;
  const t = (a.temperature || 0) / 100, ti = (a.tint || 0) / 100;
  if (t || ti) {
    const r = 1 + 0.18 * t + 0.05 * ti, gg = 1 + 0.03 * t - 0.15 * ti, b = 1 - 0.18 * t + 0.05 * ti;
    m = mul([r, 0, 0, 0, 0, gg, 0, 0, 0, 0, b, 0], m);
  }
  if ((a.saturation ?? 100) !== 100) m = mul(opMatrix('saturate', a.saturation / 100), m);
  if (a.hue) m = mul(opMatrix('hue', a.hue), m);
  if (dehaze > 0) {
    const d = dehaze / 100;
    m = mul(opMatrix('contrast', 1 + d * 0.25), m);
    m = mul(opMatrix('saturate', 1 + d * 0.2), m);
    m = mul(opMatrix('brightness', 1 - d * 0.06), m);
  }
  return m;
}

const isIdentity = (m) => m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-6);

/**
 * One pass over the pixels: tone curve per channel, vibrance, colour matrix,
 * then the alpha multiplier.
 */
export function toneAndColour(data, lut, matrix, vibrance = 0, alpha = 1) {
  const useLut = lut && !lut.every((v, i) => Math.abs(v - i / 255) < 1e-4);
  const useM = matrix && !isIdentity(matrix);
  const vib = vibrance / 100;
  if (!useLut && !useM && !vib && alpha === 1) return;
  const m = matrix || IDENTITY;
  for (let i = 0; i < data.length; i += 4) {
    let r, g, b;
    if (useLut) { r = lut[data[i]]; g = lut[data[i + 1]]; b = lut[data[i + 2]]; }
    else { r = data[i] / 255; g = data[i + 1] / 255; b = data[i + 2] / 255; }
    if (vib) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx - mn;
      const k = vib * (1 - sat) * (vib > 0 ? 1 : 0.8);
      const avg = (r + g + b) / 3;
      r += (r - avg) * k; g += (g - avg) * k; b += (b - avg) * k;
    }
    if (useM) {
      const nr = m[0] * r + m[1] * g + m[2] * b + m[3];
      const ng = m[4] * r + m[5] * g + m[6] * b + m[7];
      const nb = m[8] * r + m[9] * g + m[10] * b + m[11];
      r = nr; g = ng; b = nb;
    }
    data[i] = r * 255 + 0.5;
    data[i + 1] = g * 255 + 0.5;
    data[i + 2] = b * 255 + 0.5;
    if (alpha !== 1) data[i + 3] = data[i + 3] * alpha;
  }
}

// ── blur family ────────────────────────────────────────────────────────────

/** Separable box blur of radius r (RGBA). Returns a new array. */
export function boxBlur(src, w, h, r) {
  r = Math.round(r);
  if (r < 1) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Uint8ClampedArray(src.length);
  const size = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let x = -r; x <= r; x++) {
      const i = row + Math.min(w - 1, Math.max(0, x)) * 4;
      s0 += src[i]; s1 += src[i + 1]; s2 += src[i + 2]; s3 += src[i + 3];
    }
    for (let x = 0; x < w; x++) {
      const i = row + x * 4;
      tmp[i] = s0 / size; tmp[i + 1] = s1 / size; tmp[i + 2] = s2 / size; tmp[i + 3] = s3 / size;
      const a = row + Math.min(w - 1, x + r + 1) * 4, d = row + Math.max(0, x - r) * 4;
      s0 += src[a] - src[d]; s1 += src[a + 1] - src[d + 1]; s2 += src[a + 2] - src[d + 2]; s3 += src[a + 3] - src[d + 3];
    }
  }
  const stride = w * 4;
  for (let x = 0; x < w; x++) {
    const col = x * 4;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let y = -r; y <= r; y++) {
      const i = Math.min(h - 1, Math.max(0, y)) * stride + col;
      s0 += tmp[i]; s1 += tmp[i + 1]; s2 += tmp[i + 2]; s3 += tmp[i + 3];
    }
    for (let y = 0; y < h; y++) {
      const i = y * stride + col;
      out[i] = s0 / size; out[i + 1] = s1 / size; out[i + 2] = s2 / size; out[i + 3] = s3 / size;
      const a = Math.min(h - 1, y + r + 1) * stride + col, d = Math.max(0, y - r) * stride + col;
      s0 += tmp[a] - tmp[d]; s1 += tmp[a + 1] - tmp[d + 1]; s2 += tmp[a + 2] - tmp[d + 2]; s3 += tmp[a + 3] - tmp[d + 3];
    }
  }
  return out;
}

/** Close to a Gaussian blur with standard deviation sigma: three box passes. */
export function gaussian(src, w, h, sigma) {
  if (sigma < 0.5) return src.slice();
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  const r = Math.max(1, Math.round((ideal - 1) / 2));
  return boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r);
}

/** Sharpen by adding back (original − blurred) × amount. */
export function unsharp(data, w, h, radius, amount) {
  if (amount <= 0) return;
  if (radius < 1) { amount *= radius; radius = 1; }
  const b = boxBlur(data, w, h, radius);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i] + (data[i] - b[i]) * amount;
    data[i + 1] = data[i + 1] + (data[i + 1] - b[i + 1]) * amount;
    data[i + 2] = data[i + 2] + (data[i + 2] - b[i + 2]) * amount;
  }
}

/** Blend a blurred copy over the picture (noise reduction, smoothing). */
export function soften(data, w, h, radius, mix) {
  if (mix <= 0) return;
  const b = boxBlur(data, w, h, Math.max(1, radius));
  for (let i = 0; i < data.length; i += 4) {
    data[i] += (b[i] - data[i]) * mix;
    data[i + 1] += (b[i + 1] - data[i + 1]) * mix;
    data[i + 2] += (b[i + 2] - data[i + 2]) * mix;
  }
}

/**
 * Smoothing that keeps edges: pixels are only pulled toward the blur where
 * they are close to it (skin, flat paper), not across outlines.
 */
export function smoothSkin(data, w, h, radius, mix) {
  if (mix <= 0) return;
  const b = boxBlur(data, w, h, Math.max(1, radius));
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.abs(data[i] - b[i]) + Math.abs(data[i + 1] - b[i + 1]) + Math.abs(data[i + 2] - b[i + 2]);
    const k = mix * Math.max(0, 1 - d / 90);
    data[i] += (b[i] - data[i]) * k;
    data[i + 1] += (b[i + 1] - data[i + 1]) * k;
    data[i + 2] += (b[i + 2] - data[i + 2]) * k;
  }
}

/** Horizontal motion blur over `len` pixels. */
export function motion(data, w, h, len, mix = 1) {
  const r = Math.round(len / 2);
  if (r < 1) return;
  const size = r * 2 + 1;
  const row = new Float32Array(w * 4);
  for (let y = 0; y < h; y++) {
    const base = y * w * 4;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let x = -r; x <= r; x++) {
      const i = base + Math.min(w - 1, Math.max(0, x)) * 4;
      s0 += data[i]; s1 += data[i + 1]; s2 += data[i + 2]; s3 += data[i + 3];
    }
    for (let x = 0; x < w; x++) {
      const o = x * 4;
      row[o] = s0 / size; row[o + 1] = s1 / size; row[o + 2] = s2 / size; row[o + 3] = s3 / size;
      const a = base + Math.min(w - 1, x + r + 1) * 4, d = base + Math.max(0, x - r) * 4;
      s0 += data[a] - data[d]; s1 += data[a + 1] - data[d + 1]; s2 += data[a + 2] - data[d + 2]; s3 += data[a + 3] - data[d + 3];
    }
    for (let x = 0; x < w * 4; x++) data[base + x] += (row[x] - data[base + x]) * mix;
  }
}

/** Blocks of one colour; with grid, a faint line around each tile (mosaic). */
export function pixelate(data, w, h, block, grid = false) {
  block = Math.max(2, Math.round(block));
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const ex = Math.min(w, bx + block), ey = Math.min(h, by + block);
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = by; y < ey; y++) {
        for (let x = bx, i = (y * w + bx) * 4; x < ex; x++, i += 4) {
          r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3]; n++;
        }
      }
      r /= n; g /= n; b /= n; a /= n;
      for (let y = by; y < ey; y++) {
        for (let x = bx, i = (y * w + bx) * 4; x < ex; x++, i += 4) {
          const edge = grid && (x === bx || y === by);
          const k = edge ? 0.85 : 1;
          data[i] = r * k; data[i + 1] = g * k; data[i + 2] = b * k; data[i + 3] = a;
        }
      }
    }
  }
}

/** Bloom: a blurred, brighter copy added on top. */
export function glow(data, w, h, sigma, amount) {
  if (amount <= 0) return;
  const b = gaussian(data, w, h, sigma);
  const k = amount * 0.55;
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const avg = (b[i] + b[i + 1] + b[i + 2]) / 3;
      const v = (avg + (b[i + c] - avg) * 1.2) * 1.5;
      data[i + c] = data[i + c] + v * k;
    }
  }
}

/** Darker toward the corners. */
export function vignette(data, w, h, amount) {
  if (amount <= 0) return;
  const cx = w / 2, cy = h / 2, outer = Math.hypot(cx, cy), inner = outer * 0.4;
  const strength = amount * 0.85;
  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, dy);
      if (d <= inner) continue;
      const t = Math.min(1, (d - inner) / (outer - inner));
      const k = 1 - strength * t;
      const i = (y * w + x) * 4;
      data[i] *= k; data[i + 1] *= k; data[i + 2] *= k;
    }
  }
}

/** A dark fall-off along the four edges, like a frame. */
export function edgeShadow(data, w, h, amount) {
  if (amount <= 0) return;
  const depth = Math.max(w, h) * 0.15 * amount;
  const alpha = 0.6 * amount;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, 1 - Math.min(y, h - 1 - y) / depth);
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, 1 - Math.min(x, w - 1 - x) / depth);
      const f = 1 - (1 - fx * alpha) * (1 - fy * alpha);
      if (f <= 0) continue;
      const i = (y * w + x) * 4;
      const k = 1 - f;
      data[i] *= k; data[i + 1] *= k; data[i + 2] *= k;
      data[i + 3] = Math.max(data[i + 3], 255 * f);
    }
  }
}

// ── the two stages ─────────────────────────────────────────────────────────

/**
 * Stage one, on the picture alone: tone, colour, filter, detail, blur and
 * opacity. `scale` is the size of this copy against the full picture, so
 * radii look the same at every zoom; `long` is the full picture's long side.
 */
export function developImage(img, dev, scale, long) {
  const { data, width: w, height: h } = img;
  const a = dev.adjust, e = dev.enhance;
  const ops = FILTERS[dev.filter] || [];
  const amount = (dev.filterAmount ?? 100) / 100;
  const colourOps = ops.filter(([fn]) => fn !== 'soften');
  const lut = toneLUT(a);
  let m = adjustMatrix(a, e.dehaze || 0);
  if (colourOps.length && amount > 0) m = mul(filterMatrix(colourOps, amount), m);
  toneAndColour(data, lut, m, a.vibrance || 0, 1);

  const px = (full) => full * scale; // a full-size distance at this copy's size
  const soft = ops.find(([fn]) => fn === 'soften');
  if (soft && amount > 0) soften(data, w, h, Math.max(1, px(long * 0.0015)), soft[1] * amount);
  if (e.texture > 0) unsharp(data, w, h, px(Math.max(1, long * 0.0006)), (e.texture / 100) * 0.6);
  if (e.clarity > 0) unsharp(data, w, h, px(Math.max(3, long * 0.004)), (e.clarity / 100) * 0.5);
  if (e.sharpen > 0) unsharp(data, w, h, px(Math.max(1.4, long * 0.0008)), (e.sharpen / 100) * 1.1);
  if (e.noise > 0) soften(data, w, h, px(Math.max(1.5, long * 0.0008)), (e.noise / 100) * 0.5);
  if (e.smooth > 0) smoothSkin(data, w, h, px(Math.max(5, long * 0.003)), (e.smooth / 100) * 0.8);
  if (a.blur > 0) {
    const out = gaussian(data, w, h, px(a.blur));
    data.set(out);
  }
  const alpha = (a.opacity ?? 100) / 100;
  if (alpha < 1) for (let i = 3; i < data.length; i += 4) data[i] *= alpha;
}

/** Stage two, on the whole composed picture: the effects. */
export function developEffects(img, fx, scale, long) {
  const { data, width: w, height: h } = img;
  const px = (full) => full * scale;
  if (fx.pixelate > 0) pixelate(data, w, h, px(2 + (fx.pixelate / 100) * long * 0.03));
  if (fx.mosaic > 0) pixelate(data, w, h, px(3 + (fx.mosaic / 100) * long * 0.045), true);
  if (fx.motion > 0) motion(data, w, h, (fx.motion / 100) * w * 0.04);
  if (fx.glow > 0) glow(data, w, h, px(2 + (fx.glow / 100) * long * 0.01), fx.glow / 100);
  if (fx.vignette > 0) vignette(data, w, h, fx.vignette / 100);
  if (fx.shadow > 0) edgeShadow(data, w, h, fx.shadow / 100);
}

/** Luminance histogram percentiles and mean, for "auto". */
export function analyse(data) {
  const hist = new Uint32Array(256);
  let n = 0, sum = 0;
  const step = Math.max(4, Math.floor(data.length / 4 / 200000) * 4);
  for (let i = 0; i < data.length; i += step) {
    if (data[i + 3] < 8) continue;
    const L = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) | 0;
    hist[L]++; n++; sum += L;
  }
  const pct = (p) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * p) return i / 255; }
    return 1;
  };
  return { lo: pct(0.005), hi: pct(0.995), mean: n ? sum / n / 255 : 0.5, hist };
}
