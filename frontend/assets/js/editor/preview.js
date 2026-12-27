// The developed picture for the screen, and the finished picture for saving.
//
// While a slider moves, the view shows a small developed copy (long side
// about 1400 px) that is quick to make; once things are still, a copy as
// sharp as the zoom needs replaces it. The last good copy stays on screen
// while the next one is made, so nothing flickers.

import { doc, events } from './doc.js';
import { developCanvas, isNeutralDev, scaled, makeCanvas } from './develop.js';
import { drawLayers } from './render.js';
import { loadImage } from './images.js';
import { t } from '../i18n.js';
import { emitter } from '../util.js';

export const previewEvents = emitter(); // ready, busy

const PROXY_LONG = 1400;
const IDLE_MS = 260;

let shown = null;        // { key, baseId, canvas, scale }
let running = null;      // { key, scale }
let queued = null;       // { key, scale } to run after the current job
let proxySource = { baseId: -1, canvas: null };
let idle = 0;
let wantFine = 0;

const devKey = () => `${doc.baseId}|${JSON.stringify(doc.dev)}`;

function proxyScale() {
  return Math.min(1, PROXY_LONG / Math.max(doc.width, doc.height));
}

function sourceFor(scale) {
  if (scale > proxyScale() * 1.01) return doc.base;
  if (proxySource.baseId !== doc.baseId) {
    const k = proxyScale();
    proxySource = {
      baseId: doc.baseId,
      canvas: k < 1 ? scaled(doc.base, doc.width * k, doc.height * k) : doc.base,
    };
  }
  return proxySource.canvas;
}

function start(job) {
  if (running) { queued = job; return; }
  running = job;
  previewEvents.emit('busy', true);
  const { key, scale } = job;
  const baseId = doc.baseId;
  developCanvas(sourceFor(scale), doc.width, doc.height, structuredClone(doc.dev), scale)
    .then((canvas) => {
      if (baseId === doc.baseId && (!shown || shown.key !== key || shown.scale <= scale || job.force)) {
        shown = { key, baseId, canvas, scale };
        previewEvents.emit('ready');
      }
    })
    .catch((err) => console.error(err))
    .finally(() => {
      running = null;
      const next = queued;
      queued = null;
      if (next && next.key === devKey()) start(next);
      else if (!next) previewEvents.emit('busy', false);
      else previewEvents.emit('busy', false);
      plan();
    });
}

/** Decide what to make next for the current settings and zoom. */
function plan() {
  if (!doc.open || isNeutralDev(doc.dev)) return;
  const key = devKey();
  const proxy = proxyScale();
  if (!shown || shown.key !== key) {
    if (!(running && running.key === key)) start({ key, scale: proxy });
    return;
  }
  const fine = Math.min(1, Math.max(proxy, wantFine));
  if (fine > shown.scale * 1.15 && !(running && running.key === key && running.scale >= fine)) {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (devKey() === key && (!shown || shown.scale < fine)) start({ key, scale: fine });
    }, IDLE_MS);
  }
}

/**
 * What the view draws under the layers. zoomPx: device pixels per picture
 * pixel. Returns { canvas, scale } (canvas covers the whole picture), or the
 * base itself when nothing is developed.
 */
export function previewFor(zoomPx) {
  if (!doc.open) return null;
  if (isNeutralDev(doc.dev)) return { canvas: doc.base, scale: 1, neutral: true };
  wantFine = zoomPx;
  plan();
  if (shown && shown.baseId === doc.baseId) return shown;
  return { canvas: doc.base, scale: 1, neutral: true, pending: true };
}

export const previewBusy = () => !!running;

events.on('open', () => { shown = null; queued = null; clearTimeout(idle); });
events.on('dev', () => { if (doc.open) plan(); });

// ── the finished picture ───────────────────────────────────────────────────

/** Wait for pictures and fonts so nothing is missing from the result. */
export async function ready(layers = doc.layers) {
  const srcs = [];
  for (const l of layers) {
    if (l.hidden) continue;
    if ((l.type === 'image' || (l.type === 'watermark' && l.mode === 'image')) && l.src) srcs.push(loadImage(l.src, l.v));
  }
  try {
    await Promise.all(srcs);
  } catch {
    throw new Error(t('err.export_layer'));
  }
  await document.fonts.ready;
}

/** The developed picture at full size (or `scale` of it), without layers. */
export async function developed(scale = 1) {
  if (isNeutralDev(doc.dev) && scale === 1) return doc.base;
  if (isNeutralDev(doc.dev)) return scaled(doc.base, doc.width * scale, doc.height * scale);
  return developCanvas(doc.base, doc.width, doc.height, structuredClone(doc.dev), scale);
}

/**
 * The finished picture: developed, with every layer on it.
 * opts: { scale (1 = full size), background (CSS colour for formats without
 * transparency), crop {x, y, w, h} (picture pixels), layers (default
 * doc.layers), slots (see drawLayers) }
 */
export async function renderPicture({ scale = 1, background = null, crop = null, layers = doc.layers, slots } = {}) {
  await ready(layers);
  const W = doc.width, H = doc.height;
  const base = await developed(scale > 1 ? 1 : scale);
  const area = crop || { x: 0, y: 0, w: W, h: H };
  const out = makeCanvas(area.w * scale, area.h * scale);
  const ctx = out.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(out.width / area.w, out.height / area.h);
  ctx.translate(-area.x, -area.y);
  ctx.drawImage(base, 0, 0, W, H);
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  drawLayers(ctx, layers, { W, H, base, slots });
  return out;
}
