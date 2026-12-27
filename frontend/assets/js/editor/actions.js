// Things the panels, the library and the keyboard do to the document.

import { doc, addLayer, setBase, getLayer, commit, patchLayer, setDev, select, selected, selection, events } from './doc.js';
import { union } from './arrange.js';
import { ART } from './art.js';
import { settings } from './tools.js';
import { isEmptySlot, newSlot, startView } from './slot.js';
import { loadImage } from './images.js';
import { view } from './view.js';
import { startEdit } from './text-edit.js';
import { textMetrics, bounds, hitLayer } from './geometry.js';
import { developCanvas, scaled, makeCanvas } from './develop.js';
import { DEFAULT_TRANSFORM, DEFAULT_BACKGROUND, defaultDev } from './pixels.js';
import { renderPicture } from './preview.js';
import { t } from '../i18n.js';
import { thaiDate, basename } from '../util.js';

const STYLE_KEY = 'img-editor.text-style';

const TEXT_STYLE = {
  font: 'Sarabun', color: '#1b3a8c', bold: false, italic: false, align: 'left', stroke: 0, strokeColor: '#ffffff',
  band: false, opacity: 1, sizeRatio: 0.045, lineHeight: 1.3,
  shadow: false, shadowColor: 'rgba(0,0,0,0.5)', bg: false, bgColor: '#ffffff', bgOpacity: 85, bgPad: 30, bgRadius: 20,
};

/** The look of the last text edited, so the next one matches it. */
export function lastTextStyle() {
  try { return { ...TEXT_STYLE, ...JSON.parse(localStorage.getItem(STYLE_KEY) || '{}') }; } catch { return { ...TEXT_STYLE }; }
}

export function rememberTextStyle(l) {
  if (!l || l.type !== 'text' || !doc.width) return;
  const keep = {};
  for (const k of Object.keys(TEXT_STYLE)) if (k !== 'sizeRatio' && l[k] !== undefined) keep[k] = l[k];
  keep.sizeRatio = l.size / doc.width;
  try { localStorage.setItem(STYLE_KEY, JSON.stringify(keep)); } catch { /* full */ }
}

export function newTextLayer(text, at) {
  const { sizeRatio, ...s } = lastTextStyle();
  const p = at || view.visibleCentre();
  const size = Math.max(10, Math.round(doc.width * (sizeRatio || 0.045)));
  return { type: 'text', text, cx: p.x, cy: p.y, rot: 0, size, ...s };
}

/** A new text box at a point (or mid-screen), ready to type into. */
export function addText(at) {
  if (!doc.open) return;
  const l = newTextLayer(t('text.placeholder'), at);
  if (at && l.align !== 'center') {
    // Typing starts where the user clicked: the aligned edge there, not the centre.
    const m = textMetrics(l);
    l.cx = l.align === 'right' ? at.x - m.w / 2 + m.padX : at.x + m.w / 2 - m.padX;
  }
  addLayer(l, { commit: false });
  startEdit(l.id, { isNew: true, selectAll: true });
}

export function addDate(style = 'long') {
  if (!doc.open) return null;
  return addLayer(newTextLayer(thaiDate(style)), { label: 'add date' });
}

/**
 * Put a picture on top as a layer. src is a file path or a data: URL.
 * JPEG pictures (a signature photographed on white paper, say) start in
 * "multiply" mode, which drops the white paper and keeps the ink.
 * Dropped on an empty picture slot, or with one selected, it goes in there.
 */
export async function placeImage(src, { at = null, version = 0, name = '' } = {}) {
  if (!doc.open) return null;
  const slot = at ? doc.layers.findLast((l) => isEmptySlot(l) && !l.locked && hitLayer(l, at.x, at.y)) : selected();
  if (slot && isEmptySlot(slot)) return fillSlot(slot.id, src, { version, name });
  const img = await loadImage(src, version);
  const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
  const maxW = doc.width * 0.4, maxH = doc.height * 0.4;
  const k = Math.min(1, maxW / nw, maxH / nh);
  const p = at || view.visibleCentre();
  const jpeg = /\.(jpe?g)$/i.test(src) || /^data:image\/jpeg/.test(src);
  return addLayer({
    type: 'image', src, v: version, name: name || (/^(data|blob):/.test(src) ? t('layer.pasted') : basename(src)),
    cx: p.x, cy: p.y, w: nw * k, h: nh * k, rot: 0,
    opacity: 1, blend: jpeg ? 'multiply' : 'normal', flipX: false, flipY: false,
    natW: nw, natH: nh, radius: 0, border: 0, borderColor: '#ffffff',
  }, { label: 'add image' });
}

/** Put a picture in a slot, or another one in its place. */
export async function fillSlot(id, src, { version = 0, name = '' } = {}) {
  const img = await loadImage(src, version);
  const l = getLayer(id);
  if (!l?.slot) return null;
  const natW = img.naturalWidth || img.width, natH = img.naturalHeight || img.height;
  Object.assign(l, {
    src, v: version, name: name || (/^(data|blob):/.test(src) ? t('layer.pasted') : basename(src)), natW, natH, ...startView(natW, natH, l.w, l.h),
  });
  select(id);
  commit('fill slot');
  events.emit('select');
  return l;
}

/** An empty slot in the middle of what is on screen. */
export function addSlot() {
  if (!doc.open) return null;
  const p = view.visibleCentre(), size = Math.min(doc.width, doc.height) * 0.4;
  return addLayer(newSlot(p.x, p.y, size * 1.25, size), { label: 'add slot' });
}

/** An ornament in the colour of the shapes, in the middle of what is on screen. */
export function addArt(kind) {
  if (!doc.open) return null;
  const p = view.visibleCentre(), art = ART[kind];
  const k = (Math.min(doc.width, doc.height) * 0.4) / Math.max(art.w, art.h);
  return addLayer({
    type: 'shape', kind, cx: p.x, cy: p.y, w: art.w * k, h: art.h * k, rot: 0,
    fill: settings.shape.fill, fillOn: true, stroke: settings.shape.stroke, strokeWidth: 0, dash: 'solid', radius: 0, opacity: 1,
  }, { label: 'add ornament' });
}

// ── moving every layer with the picture ────────────────────────────────────

/** Move each layer by a point mapping (and a turn, for box layers). */
function mapLayers(map, turn = 0) {
  return (l) => {
    if (l.type === 'watermark') return;
    if (l.type === 'line') {
      const a = map(l.x1, l.y1), b = map(l.x2, l.y2);
      Object.assign(l, { x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      return;
    }
    const c = map(l.cx, l.cy);
    l.cx = c.x;
    l.cy = c.y;
    if (turn) l.rot = ((((l.rot || 0) + turn) % 360) + 540) % 360 - 180;
  };
}

/** Grow or shrink every layer with the picture. */
function scaleLayers(kx, ky) {
  const k = Math.sqrt(kx * ky);
  return (l) => {
    if (l.type === 'watermark') return;
    if (l.type === 'line') {
      l.x1 *= kx; l.x2 *= kx; l.y1 *= ky; l.y2 *= ky; l.width *= k;
      return;
    }
    l.cx *= kx; l.cy *= ky;
    if (l.type === 'text') { l.size *= k; if (l.stroke) l.stroke *= k; return; }
    l.w *= kx; l.h *= ky;
    if (l.strokeWidth) l.strokeWidth *= k;
    if (l.type === 'note') l.width *= k;
    if (l.type === 'path') {
      l.size *= k;
      for (const e of l.erase || []) e.size *= k;
    }
  };
}

// ── the picture itself ─────────────────────────────────────────────────────

/** Turn the base picture a quarter turn; dir 1 = clockwise. */
export async function rotateBase(dir) {
  return rotateBy(dir * 90);
}

/**
 * Turn the picture by any angle (degrees, clockwise). The canvas grows to
 * hold the whole picture; the corners it gains are left transparent.
 */
export async function rotateBy(deg) {
  deg = ((Number(deg) % 360) + 540) % 360 - 180; // -180..180
  if (!doc.open || !Number.isFinite(deg) || Math.abs(deg) < 0.01) return;
  await bakeGeometryAsync();
  const W = doc.width, H = doc.height;
  const r = (deg * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  const W2 = Math.max(1, Math.round(W * Math.abs(cos) + H * Math.abs(sin)));
  const H2 = Math.max(1, Math.round(W * Math.abs(sin) + H * Math.abs(cos)));
  const c = makeCanvas(W2, H2);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(W2 / 2, H2 / 2);
  ctx.rotate(r);
  ctx.drawImage(doc.base, -W / 2, -H / 2, W, H);
  const map = (x, y) => {
    const dx = x - W / 2, dy = y - H / 2;
    return { x: W2 / 2 + dx * cos - dy * sin, y: H2 / 2 + dx * sin + dy * cos };
  };
  setBase(c, W2, H2, mapLayers(map, deg), 'rotate');
}

/** Mirror the picture (kept as a setting, so it can be undone any time). */
export function flip(axis) {
  if (!doc.open) return;
  setDev((d) => { d.transform[axis === 'v' ? 'flipV' : 'flipH'] = !d.transform[axis === 'v' ? 'flipV' : 'flipH']; });
  commit('flip');
}

/** Change the picture's size in pixels; layers grow and shrink with it. */
export function resizeBase(w, h) {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (!doc.open || (w === doc.width && h === doc.height)) return;
  const kx = w / doc.width, ky = h / doc.height;
  const c = w < doc.width || h < doc.height ? scaled(doc.base, w, h) : (() => {
    const out = makeCanvas(w, h);
    const x = out.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(doc.base, 0, 0, w, h);
    return out;
  })();
  if (doc.dpi) doc.dpi *= kx; // more pixels, the same size on paper
  setBase(c, w, h, scaleLayers(kx, ky), 'resize');
}

const geometryNeutral = (d) => {
  const tr = d.transform || DEFAULT_TRANSFORM;
  return !tr.rotate && !tr.flipH && !tr.flipV && (d.background?.type || 'transparent') === 'transparent';
};

/**
 * Before cutting or turning the picture: make straighten, flip and the
 * background part of the base, so the cut is made where it is seen.
 * Returns true when something was baked (no history step of its own).
 */
function bakeGeometry() {
  if (geometryNeutral(doc.dev)) return false;
  const only = defaultDev();
  only.transform = { ...doc.dev.transform };
  only.background = { ...doc.dev.background };
  // developCanvas finishes synchronously for compose-only work; it still
  // returns a promise, so the compose is repeated here directly.
  const c = composeNow(only);
  doc.base = c;
  doc.dev.transform = { ...DEFAULT_TRANSFORM };
  doc.dev.background = { ...DEFAULT_BACKGROUND };
  return true;
}

function composeNow(dev) {
  const W = doc.width, H = doc.height;
  const out = makeCanvas(W, H);
  const ctx = out.getContext('2d');
  const t0 = dev.transform, bg = dev.background;
  ctx.imageSmoothingQuality = 'high';
  if (bg.type === 'solid') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, W, H); }
  else if (bg.type === 'gradient') {
    const a = ((bg.angle ?? 135) - 90) * Math.PI / 180;
    const len = Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a));
    const g = ctx.createLinearGradient(W / 2 - Math.cos(a) * len / 2, H / 2 - Math.sin(a) * len / 2, W / 2 + Math.cos(a) * len / 2, H / 2 + Math.sin(a) * len / 2);
    g.addColorStop(0, bg.from); g.addColorStop(1, bg.to);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const pad = bg.type === 'transparent' ? 0 : Math.min(40, Math.max(0, bg.padding || 0)) / 100;
  const k = 1 - pad;
  const r = Math.abs((t0.rotate || 0) * Math.PI / 180), cs = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
  const zoom = t0.fill && t0.rotate ? Math.max((W * cs + H * sn) / W, (W * sn + H * cs) / H) : 1;
  ctx.translate(W / 2, H / 2);
  if (t0.rotate) ctx.rotate(t0.rotate * Math.PI / 180);
  ctx.scale((t0.flipH ? -1 : 1) * zoom * k, (t0.flipV ? -1 : 1) * zoom * k);
  ctx.drawImage(doc.base, -W / 2, -H / 2, W, H);
  return out;
}

/** The blurred background needs the pixel work: bake it through develop. */
async function bakeGeometryAsync() {
  if (geometryNeutral(doc.dev)) return;
  if (doc.dev.background?.type === 'blur') {
    const only = defaultDev();
    only.transform = { ...doc.dev.transform };
    only.background = { ...doc.dev.background };
    doc.base = await developCanvas(doc.base, doc.width, doc.height, only, 1);
    doc.dev.transform = { ...DEFAULT_TRANSFORM };
    doc.dev.background = { ...DEFAULT_BACKGROUND };
    return;
  }
  bakeGeometry();
}

/** Cut the base picture to the crop frame; layers keep their place on it. */
export async function applyCrop() {
  const c = view.crop;
  if (!c) return;
  const x = Math.round(c.x), y = Math.round(c.y);
  const w = Math.max(1, Math.round(c.w)), h = Math.max(1, Math.round(c.h));
  view.cancelCrop();
  if (x === 0 && y === 0 && w === doc.width && h === doc.height) return;
  await bakeGeometryAsync();
  const canvas = makeCanvas(w, h);
  canvas.getContext('2d').drawImage(doc.base, x, y, w, h, 0, 0, w, h);
  setBase(canvas, w, h, mapLayers((px, py) => ({ x: px - x, y: py - y })), 'crop');
}

/** Commit the corrected base and move layer anchors in one undo step. */
export function applyPerspective(canvas, map) {
  view.cancelCrop();
  doc.dev.transform = { ...DEFAULT_TRANSFORM };
  doc.dev.background = { ...DEFAULT_BACKGROUND };
  setBase(canvas, canvas.width, canvas.height, mapLayers(map), 'perspective');
}

/** Straighten: a free turn of the picture inside its frame. */
export function straighten(deg, { final = false } = {}) {
  setDev((d) => { d.transform.rotate = deg; });
  if (final) commit('straighten');
}

/** Merge every layer and setting into the picture itself. */
export async function flattenAll() {
  if (!doc.open) return;
  const canvas = await renderPicture();
  doc.dev = defaultDev();
  doc.layers = [];
  doc.selectedId = null;
  setBase(canvas, canvas.width, canvas.height, () => {}, 'flatten');
  events.emit('select');
}

/** Give a picture layer its own proportions back. */
export function resetImageRatio(id) {
  const l = getLayer(id);
  if (!l || l.type !== 'image' || l.slot || !l.natW) return;
  const area = l.w * l.h;
  const ratio = l.natW / l.natH;
  const h = Math.sqrt(area / ratio);
  patchLayer(id, { w: h * ratio, h });
  commit('ratio');
}

/**
 * What "copy" takes: the crop frame while cropping, else the selected layers,
 * else the whole picture.
 */
export async function smartCopyCanvas() {
  if (view.crop) {
    const c = view.crop;
    return renderPicture({ crop: { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h) } });
  }
  const layers = selection().filter((l) => l.type !== 'watermark' && !l.hidden);
  if (layers.length) {
    const b = union(layers.map((l) => bounds(l, doc.width, doc.height)));
    const pad = 2;
    const crop = {
      x: Math.floor(b.minX - pad), y: Math.floor(b.minY - pad),
      w: Math.ceil(b.maxX - b.minX + pad * 2), h: Math.ceil(b.maxY - b.minY + pad * 2),
    };
    return renderLayersOnly(layers, crop);
  }
  return renderPicture();
}

async function renderLayersOnly(layers, crop) {
  const { drawLayers } = await import('./render.js');
  await Promise.all(layers.map(loadImageIfAny));
  const out = makeCanvas(crop.w, crop.h);
  const ctx = out.getContext('2d');
  ctx.translate(-crop.x, -crop.y);
  drawLayers(ctx, layers, { W: doc.width, H: doc.height, base: doc.base });
  return out;
}

async function loadImageIfAny(l) {
  if (l.type === 'image' && l.src) await loadImage(l.src, l.v).catch(() => {});
  await document.fonts.ready;
}
