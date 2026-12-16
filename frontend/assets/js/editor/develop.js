// "Develop": turning the base picture into what is seen, from the settings
// in doc.dev - tone and colour, filter, detail, straighten/flip, background
// and effects. The base picture itself is never changed by these; they can
// be adjusted or reset at any time.
//
// The view asks for a developed copy at the size it needs (small while
// zoomed out); saving asks for the full size. Results are cached by their
// settings, and big copies are computed in a worker.

import {
  developImage, developEffects, isNeutralAdjust, isNeutralEnhance, isNeutralEffects,
  isNeutralDev, FILTERS, boxBlur, analyse, DEFAULT_TRANSFORM,
} from './pixels.js';

const SYNC_LIMIT = 350_000; // pixels: below this, work in the page directly

// ── worker ─────────────────────────────────────────────────────────────────

let worker = null;
let seq = 0;
const waiting = new Map();

function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL('./develop-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const job = waiting.get(e.data.id);
      if (!job) return;
      waiting.delete(e.data.id);
      if (e.data.error) job.reject(new Error(e.data.error));
      else job.resolve(new Uint8ClampedArray(e.data.buf));
    };
    worker.onerror = () => {
      for (const job of waiting.values()) job.reject(new Error('worker failed'));
      waiting.clear();
      worker = false;
    };
  } catch {
    worker = false;
  }
  return worker;
}

function runPixels(stage, img, dev, scale, long) {
  const w = getWorker();
  if (!w || img.width * img.height < SYNC_LIMIT) {
    if (stage === 'image') developImage(img, dev, scale, long);
    else developEffects(img, dev.effects, scale, long);
    return Promise.resolve(img);
  }
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, {
      resolve: (data) => resolve(new ImageData(data, img.width, img.height)),
      reject,
    });
    const buf = img.data.buffer;
    w.postMessage({ id, stage, buf, w: img.width, h: img.height, dev, scale, long }, [buf]);
  });
}

// ── helpers ────────────────────────────────────────────────────────────────

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });

/** Draw src into a new canvas of w×h, halving step by step for quality. */
export function scaled(src, w, h) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  let cur = src, cw = src.width, ch = src.height;
  while (cw / 2 >= w * 1.05 && ch / 2 >= h * 1.05) {
    const half = makeCanvas(cw / 2, ch / 2);
    const x = half.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, half.width, half.height);
    cur = half; cw = half.width; ch = half.height;
  }
  const out = makeCanvas(w, h);
  const x = out.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(cur, 0, 0, w, h);
  return out;
}

/** A soft, heavily blurred copy of img covering w×h (background "blur"). */
function blurredCover(img, w, h, radius) {
  const long = 220;
  const k = long / Math.max(w, h);
  const sw = Math.max(2, Math.round(w * k)), sh = Math.max(2, Math.round(h * k));
  const small = makeCanvas(sw, sh);
  const sx = ctx2d(small);
  const cover = Math.max(sw / img.width, sh / img.height) * 1.15;
  const iw = img.width * cover, ih = img.height * cover;
  sx.drawImage(img, (sw - iw) / 2, (sh - ih) / 2, iw, ih);
  const id = sx.getImageData(0, 0, sw, sh);
  const r = Math.max(1, radius * k);
  let d = id.data;
  for (let i = 0; i < 3; i++) d = boxBlur(d, sw, sh, r);
  id.data.set(d);
  sx.putImageData(id, 0, 0);
  return small;
}

function drawBackground(ctx, bg, img, w, h, scale) {
  if (bg.type === 'solid') {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, w, h);
  } else if (bg.type === 'gradient') {
    const a = ((bg.angle ?? 135) - 90) * Math.PI / 180;
    const len = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
    const cx = w / 2, cy = h / 2, dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    g.addColorStop(0, bg.from);
    g.addColorStop(1, bg.to);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  } else if (bg.type === 'blur') {
    const small = blurredCover(img, w, h, Math.max(4, bg.blur) * scale);
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, w, h);
    ctx.restore();
  }
}

/** How much a rotated picture must grow to cover its frame. */
function fillZoom(w, h, deg) {
  const a = Math.abs(deg * Math.PI / 180), c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
}

const needsImageStage = (dev) => !isNeutralAdjust(dev.adjust) || !isNeutralEnhance(dev.enhance)
  || (dev.filter && dev.filter !== 'original' && (FILTERS[dev.filter] || []).length && dev.filterAmount > 0);

const needsCompose = (dev) => {
  const t = dev.transform || DEFAULT_TRANSFORM, bg = dev.background || {};
  return !!(t.rotate || t.flipH || t.flipV || (bg.type && bg.type !== 'transparent'));
};

// ── developing ─────────────────────────────────────────────────────────────

/**
 * The developed picture at `scale` of its full size W×H. `source` is the base
 * picture or a smaller copy of it (any size; it is scaled to fit).
 */
export async function developCanvas(source, W, H, dev, scale = 1) {
  const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
  const long = Math.max(W, H);
  let img = source.width === w && source.height === h && source instanceof HTMLCanvasElement && !needsImageStage(dev)
    ? source
    : scaled(source, w, h);

  if (needsImageStage(dev)) {
    if (img === source) img = scaled(source, w, h);
    const x = ctx2d(img);
    const data = x.getImageData(0, 0, w, h);
    const done = await runPixels('image', data, dev, scale, long);
    x.putImageData(done, 0, 0);
  }

  let out = img;
  if (needsCompose(dev)) {
    const t = dev.transform || DEFAULT_TRANSFORM, bg = dev.background;
    out = makeCanvas(w, h);
    const ctx = ctx2d(out);
    ctx.imageSmoothingQuality = 'high';
    drawBackground(ctx, bg, img, w, h, scale);
    const pad = bg.type === 'transparent' ? 0 : Math.min(40, Math.max(0, bg.padding || 0)) / 100;
    const k = 1 - pad;
    const zoom = t.fill && t.rotate ? fillZoom(w, h, t.rotate) : 1;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    if (t.rotate) ctx.rotate(t.rotate * Math.PI / 180);
    ctx.scale((t.flipH ? -1 : 1) * zoom * k, (t.flipV ? -1 : 1) * zoom * k);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  if (!isNeutralEffects(dev.effects)) {
    if (out === source) out = scaled(source, w, h);
    const x = ctx2d(out);
    const data = x.getImageData(0, 0, w, h);
    const done = await runPixels('effects', data, dev, scale, long);
    x.putImageData(done, 0, 0);
  }
  return out;
}

export { isNeutralDev };

/** Settings for "auto": exposure, contrast and a little colour, from the histogram. */
export function autoAdjust(source) {
  const c = scaled(source, Math.min(400, source.width), Math.min(400, source.width) * (source.height / source.width));
  const id = ctx2d(c).getImageData(0, 0, c.width, c.height);
  const { lo, hi, mean } = analyse(id.data);
  const spread = Math.max(0.2, hi - lo);
  const contrast = Math.round(Math.min(150, Math.max(100, 100 * 0.92 / spread)));
  const exposure = Math.round(Math.max(-60, Math.min(60, Math.log2(0.48 / Math.max(0.05, mean)) * 50)));
  return {
    exposure, contrast,
    shadows: mean < 0.4 ? 20 : 10,
    highlights: hi > 0.97 ? -20 : -8,
    blacks: lo > 0.08 ? -Math.round(Math.min(40, lo * 300)) : 0,
    whites: hi < 0.9 ? Math.round(Math.min(40, (0.95 - hi) * 300)) : 0,
    vibrance: 15,
  };
}
