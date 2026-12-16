// The canvas on screen: zoom and pan, drawing, and direct manipulation.
//
// Everything is handled in one mode - there is no "select tool" to switch
// to before moving something:
//   drag a layer            move it (snaps to the picture's edges and centre
//                           and to other layers; hold Alt to switch off)
//   drag a corner           resize (pictures keep their shape, Shift frees
//                           it; text scales its font)
//   drag a side             stretch a picture
//   drag the round knob     rotate (Shift: 15° steps; sticks at 0/90/180)
//   drag empty space        pan (also Space+drag or the middle button)
//   wheel                   zoom at the pointer
//   double-click text       type into it; double-click empty picture: new text

import { doc, events, select, selected, commit, getLayer } from './doc.js';
import { DEG, rotate, layerSize, layerAt, bounds, corners, normaliseAngle, clearMetrics } from './geometry.js';
import { drawLayers } from './render.js';
import { imageEvents } from './images.js';
import { fontEvents } from '../fonts.js';
import { clamp, emitter } from '../util.js';
import { isEditing, commitEdit, startEdit, positionEditor } from './text-edit.js';

export const viewEvents = emitter(); // zoom, crop, dblclick-empty

const HANDLE_R = 8;       // handle hit radius, screen px
const ROT_GAP = 30;       // rotation knob distance above the frame, screen px
const SNAP_PX = 7;        // snapping distance, screen px
const ACCENT = '#4f8cff';
const GUIDE = '#ff3d8b';

const v = {
  stage: null, canvas: null, ctx: null,
  dpr: 1, w: 0, h: 0,
  zoom: 1, panX: 0, panY: 0,
  hoverId: null,
  drag: null,
  guides: [],
  label: null,
  space: false,
  crop: null,      // {x, y, w, h, ratio}
  queued: false,
  mip: { base: null, levels: {} },
  checker: null,
};

export const view = {
  init,
  render: () => requestRender(),
  fit,
  zoomBy,
  zoomTo,
  get zoom() { return v.zoom; },
  toWorld,
  toScreen,
  visibleCentre,
  clientToWorld,
  isOverStage,
  startCrop,
  cancelCrop,
  setCropRatio,
  get crop() { return v.crop; },
  get cropping() { return !!v.crop; },
};

// ── coordinates ────────────────────────────────────────────────────────────

function toWorld(sx, sy) { return { x: (sx - v.panX) / v.zoom, y: (sy - v.panY) / v.zoom }; }
function toScreen(x, y) { return { x: x * v.zoom + v.panX, y: y * v.zoom + v.panY }; }

function clientToWorld(clientX, clientY) {
  const r = v.canvas.getBoundingClientRect();
  return toWorld(clientX - r.left, clientY - r.top);
}

function isOverStage(clientX, clientY) {
  const r = v.stage.getBoundingClientRect();
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}

function screenPoint(e) {
  const r = v.canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

/** The middle of what is on screen, kept inside the picture. */
function visibleCentre() {
  const c = toWorld(v.w / 2, v.h / 2);
  return { x: clamp(c.x, 0, doc.width), y: clamp(c.y, 0, doc.height) };
}

// ── zoom ───────────────────────────────────────────────────────────────────

function fit() {
  if (!doc.open || !v.w) return;
  const pad = 48;
  const z = Math.min((v.w - pad * 2) / doc.width, (v.h - pad * 2) / doc.height, 4);
  v.zoom = Math.max(0.02, z);
  v.panX = (v.w - doc.width * v.zoom) / 2;
  v.panY = (v.h - doc.height * v.zoom) / 2;
  changedView();
}

function zoomTo(z, anchor = { x: v.w / 2, y: v.h / 2 }) {
  z = clamp(z, 0.02, 16);
  const w = toWorld(anchor.x, anchor.y);
  v.zoom = z;
  v.panX = anchor.x - w.x * z;
  v.panY = anchor.y - w.y * z;
  changedView();
}

function zoomBy(f, anchor) { zoomTo(v.zoom * f, anchor); }

function changedView() {
  viewEvents.emit('zoom', v.zoom);
  positionEditor();
  requestRender();
}

// ── setup ──────────────────────────────────────────────────────────────────

function init(stage, canvas) {
  v.stage = stage;
  v.canvas = canvas;
  v.ctx = canvas.getContext('2d');
  canvas.tabIndex = 0;

  new ResizeObserver(resize).observe(stage);
  resize();

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', () => { if (!v.drag && v.hoverId) { v.hoverId = null; requestRender(); } });
  canvas.addEventListener('dblclick', onDoubleClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !isTyping(e)) {
      if (!v.space) { v.space = true; updateCursor(); }
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') { v.space = false; updateCursor(); } });

  events.on('change', requestRender);
  events.on('open', () => { v.crop = null; viewEvents.emit('crop', false); requestAnimationFrame(fit); });
  events.on('restore', ({ baseChanged } = {}) => { if (baseChanged) fit(); });
  imageEvents.on('loaded', requestRender);
  fontEvents.on('ready', () => { clearMetrics(); requestRender(); positionEditor(); });
}

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

function resize() {
  const r = v.stage.getBoundingClientRect();
  const first = !v.w;
  v.dpr = window.devicePixelRatio || 1;
  v.w = r.width;
  v.h = r.height;
  v.canvas.width = Math.round(r.width * v.dpr);
  v.canvas.height = Math.round(r.height * v.dpr);
  if (first && doc.open) fit();
  positionEditor();
  render();
}

function requestRender() {
  if (v.queued) return;
  v.queued = true;
  requestAnimationFrame(render);
}

// ── drawing ────────────────────────────────────────────────────────────────

/** A smaller copy of a big base picture for low zoom, so panning stays smooth. */
function baseForZoom() {
  const target = v.zoom * v.dpr;
  if (target >= 0.5 || !(doc.base.width > 512)) return doc.base;
  if (v.mip.base !== doc.base) v.mip = { base: doc.base, levels: {} };
  let level = 0.5, source = doc.base;
  for (;;) {
    let c = v.mip.levels[level];
    if (!c) {
      c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(doc.width * level));
      c.height = Math.max(1, Math.round(doc.height * level));
      const cx = c.getContext('2d');
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(source, 0, 0, c.width, c.height);
      v.mip.levels[level] = c;
    }
    if (level / 2 < target || c.width < 256) return c;
    source = c;
    level /= 2;
  }
}

function checker() {
  if (!v.checker) {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 16);
    x.fillStyle = '#d9dce1'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
    v.checker = v.ctx.createPattern(c, 'repeat');
  }
  return v.checker;
}

function render() {
  v.queued = false;
  const { ctx, dpr } = v;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, v.w, v.h);
  if (!doc.open) return;

  // picture
  ctx.save();
  const s0 = toScreen(0, 0);
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = checker();
  ctx.fillRect(s0.x, s0.y, doc.width * v.zoom, doc.height * v.zoom);
  ctx.restore();

  ctx.save();
  ctx.translate(v.panX, v.panY);
  ctx.scale(v.zoom, v.zoom);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(baseForZoom(), 0, 0, doc.width, doc.height);
  ctx.beginPath();
  ctx.rect(0, 0, doc.width, doc.height);
  ctx.clip();
  drawLayers(ctx, doc.layers, { skipId: doc.editingId });
  ctx.restore();

  // overlays, in screen pixels
  if (v.crop) drawCrop();
  else drawSelection();
  drawGuides();
  drawLabel();
}

function polygon(pts) {
  const ctx = v.ctx;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

function drawSelection() {
  const ctx = v.ctx;
  const sel = selected();
  const hover = v.hoverId && v.hoverId !== doc.selectedId ? getLayer(v.hoverId) : null;
  if (hover) {
    polygon(corners(hover).map((p) => toScreen(p.x, p.y)));
    ctx.strokeStyle = 'rgba(79,140,255,.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (!sel) return;
  polygon(corners(sel).map((p) => toScreen(p.x, p.y)));
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (sel.locked || (v.drag && v.drag.type === 'move')) return;
  if (doc.editingId === sel.id) return;
  for (const h of handles(sel)) {
    if (h.kind === 'rotate') {
      ctx.beginPath();
      ctx.moveTo(h.from.x, h.from.y);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(h.x, h.y, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.stroke();
      continue;
    }
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate((sel.rot || 0) * DEG);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    const corner = h.sx && h.sy;
    const w = corner ? 10 : (h.sx ? 6 : 16), hh = corner ? 10 : (h.sx ? 16 : 6);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -hh / 2, w, hh, 3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawGuides() {
  if (!v.guides.length) return;
  const ctx = v.ctx;
  ctx.save();
  ctx.strokeStyle = GUIDE;
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 4]);
  for (const g of v.guides) {
    ctx.beginPath();
    if (g.x !== undefined) {
      const a = toScreen(g.x, Math.min(0, g.from ?? 0)), b = toScreen(g.x, Math.max(doc.height, g.to ?? 0));
      ctx.moveTo(Math.round(a.x) + 0.5, a.y); ctx.lineTo(Math.round(b.x) + 0.5, b.y);
    } else {
      const a = toScreen(Math.min(0, g.from ?? 0), g.y), b = toScreen(Math.max(doc.width, g.to ?? 0), g.y);
      ctx.moveTo(a.x, Math.round(a.y) + 0.5); ctx.lineTo(b.x, Math.round(b.y) + 0.5);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawLabel() {
  if (!v.label) return;
  const ctx = v.ctx;
  ctx.save();
  ctx.font = '600 12px Sarabun, sans-serif';
  const w = ctx.measureText(v.label.text).width + 14;
  const x = v.label.x + 14, y = v.label.y + 18;
  ctx.fillStyle = 'rgba(20,22,28,.88)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, 22, 6);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(v.label.text, x + 7, y + 11);
  ctx.restore();
}

// ── handles ────────────────────────────────────────────────────────────────

function handles(l) {
  const { w, h } = layerSize(l);
  const out = [];
  const defs = l.type === 'text'
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    : [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  // Side handles of a picture that is small on screen only get in the way.
  const sw = w * v.zoom, sh = h * v.zoom;
  for (const [sx, sy] of defs) {
    if ((sx === 0 && sw < 46) || (sy === 0 && sh < 46)) continue;
    const o = rotate((sx * w) / 2, (sy * h) / 2, l.rot);
    const s = toScreen(l.cx + o.x, l.cy + o.y);
    out.push({ kind: 'resize', sx, sy, x: s.x, y: s.y });
  }
  const top = rotate(0, -h / 2, l.rot);
  const from = toScreen(l.cx + top.x, l.cy + top.y);
  const up = rotate(0, -ROT_GAP, l.rot);
  out.push({ kind: 'rotate', x: from.x + up.x, y: from.y + up.y, from });
  return out;
}

function handleAt(l, s) {
  // Rotation knob first: on a small layer it sits close to the corners.
  const list = handles(l).sort((a, b) => (a.kind === 'rotate' ? -1 : b.kind === 'rotate' ? 1 : 0));
  return list.find((h) => Math.hypot(h.x - s.x, h.y - s.y) <= HANDLE_R) || null;
}

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
function cursorFor(h, l) {
  if (h.kind === 'rotate') return 'grab';
  const angle = Math.atan2(h.sy, h.sx) / DEG + (l.rot || 0);
  const i = ((Math.round(angle / 45) % 4) + 4) % 4;
  return RESIZE_CURSORS[i];
}

function setCursor(c) {
  if (v.canvas.style.cursor !== c) v.canvas.style.cursor = c;
}

function updateCursor() {
  if (v.drag) return;
  setCursor(v.space ? 'grab' : 'default');
}

// ── pointer ────────────────────────────────────────────────────────────────

function onDown(e) {
  if (!doc.open) return;
  v.canvas.focus({ preventScroll: true });
  if (isEditing()) commitEdit();
  const s = screenPoint(e);
  const p = toWorld(s.x, s.y);
  if (e.button === 1 || (e.button === 0 && v.space)) return beginPan(e, s);
  if (e.button !== 0) return;
  if (v.crop) return cropDown(e, s, p);

  const sel = selected();
  if (sel && !sel.locked) {
    const h = handleAt(sel, s);
    if (h) return beginHandle(e, sel, h, p);
  }
  const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
  if (hit) {
    select(hit.id);
    if (!hit.locked) beginMove(e, hit, p);
    return;
  }
  select(null);
  beginPan(e, s);
}

function capture(e, drag) {
  v.drag = drag;
  try { v.canvas.setPointerCapture(e.pointerId); } catch (_) { /* gone */ }
}

function beginPan(e, s) {
  capture(e, { type: 'pan', s0: s, pan0: { x: v.panX, y: v.panY } });
  setCursor('grabbing');
}

function beginMove(e, l, p) {
  const b = bounds(l);
  capture(e, {
    type: 'move', id: l.id, p0: p, c0: { x: l.cx, y: l.cy },
    off: { left: b.minX - l.cx, right: b.maxX - l.cx, top: b.minY - l.cy, bottom: b.maxY - l.cy },
    changed: false,
  });
  setCursor('move');
}

function beginHandle(e, l, h, p) {
  if (h.kind === 'rotate') {
    capture(e, { type: 'rotate', id: l.id, a0: Math.atan2(p.y - l.cy, p.x - l.cx), r0: l.rot || 0, changed: false });
    setCursor('grabbing');
    return;
  }
  const { w, h: hh } = layerSize(l);
  const a = rotate((-h.sx * w) / 2, (-h.sy * hh) / 2, l.rot);
  capture(e, {
    type: 'resize', id: l.id, sx: h.sx, sy: h.sy, w0: w, h0: hh,
    anchor: { x: l.cx + a.x, y: l.cy + a.y },
    size0: l.size, iw0: l.w, ih0: l.h,
    changed: false,
  });
  setCursor(cursorFor(h, l));
}

function onMove(e) {
  const s = screenPoint(e);
  const p = toWorld(s.x, s.y);
  const d = v.drag;
  if (!d) return hover(s, p);

  if (d.type === 'pan') {
    v.panX = d.pan0.x + (s.x - d.s0.x);
    v.panY = d.pan0.y + (s.y - d.s0.y);
    changedView();
    return;
  }
  if (d.type.startsWith('crop')) return cropMove(e, d, p);

  const l = getLayer(d.id);
  if (!l) return;
  d.changed = true;
  if (d.type === 'move') moveLayer(e, d, l, p);
  else if (d.type === 'resize') resizeLayer(e, d, l, p, s);
  else if (d.type === 'rotate') rotateLayer(e, d, l, p, s);
  events.emit('change', l);
}

function hover(s, p) {
  if (!doc.open) return;
  if (v.space) return setCursor('grab');
  if (v.crop) {
    const h = cropHandleAt(s);
    setCursor(h ? h.cursor : insideCrop(p) ? 'move' : 'crosshair');
    return;
  }
  const sel = selected();
  if (sel && !sel.locked) {
    const h = handleAt(sel, s);
    if (h) {
      setCursor(cursorFor(h, sel));
      return;
    }
  }
  const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
  setCursor(hit ? (hit.locked ? 'pointer' : 'move') : 'default');
  const id = hit ? hit.id : null;
  if (id !== v.hoverId) {
    v.hoverId = id;
    requestRender();
  }
}

function moveLayer(e, d, l, p) {
  let cx = d.c0.x + (p.x - d.p0.x);
  let cy = d.c0.y + (p.y - d.p0.y);
  v.guides = [];
  if (!e.altKey) {
    const tol = SNAP_PX / v.zoom;
    const xs = [0, doc.width / 2, doc.width];
    const ys = [0, doc.height / 2, doc.height];
    for (const o of doc.layers) {
      if (o.id === l.id || o.hidden) continue;
      const b = bounds(o);
      xs.push(b.minX, (b.minX + b.maxX) / 2, b.maxX);
      ys.push(b.minY, (b.minY + b.maxY) / 2, b.maxY);
    }
    const snap = (pos, offs, targets) => {
      let best = null;
      for (const off of offs) {
        for (const t of targets) {
          const delta = t - (pos + off);
          if (Math.abs(delta) <= tol && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, t };
        }
      }
      return best;
    };
    const bx = snap(cx, [d.off.left, 0, d.off.right], xs);
    const by = snap(cy, [d.off.top, 0, d.off.bottom], ys);
    if (bx) { cx += bx.delta; v.guides.push({ x: bx.t }); }
    if (by) { cy += by.delta; v.guides.push({ y: by.t }); }
  }
  l.cx = cx;
  l.cy = cy;
}

function resizeLayer(e, d, l, p, s) {
  const q = rotate(p.x - d.anchor.x, p.y - d.anchor.y, -(l.rot || 0));
  const corner = d.sx && d.sy;
  let nw, nh;
  if (l.type === 'text' || (corner && !e.shiftKey)) {
    const dx = d.sx * d.w0, dy = d.sy * d.h0;
    let k = corner ? (q.x * dx + q.y * dy) / (dx * dx + dy * dy) : d.sx ? (q.x * d.sx) / d.w0 : (q.y * d.sy) / d.h0;
    const minK = l.type === 'text' ? 4 / d.size0 : 6 / Math.min(d.w0, d.h0);
    k = Math.max(k, minK);
    nw = d.w0 * k;
    nh = d.h0 * k;
    if (l.type === 'text') {
      l.size = Math.round(d.size0 * k * 10) / 10;
    } else {
      l.w = d.iw0 * k;
      l.h = d.ih0 * k;
    }
  } else {
    nw = d.sx ? Math.max(6, q.x * d.sx) : d.w0;
    nh = d.sy ? Math.max(6, q.y * d.sy) : d.h0;
    l.w = nw;
    l.h = nh;
  }
  const c = rotate((d.sx * nw) / 2, (d.sy * nh) / 2, l.rot);
  l.cx = d.anchor.x + c.x;
  l.cy = d.anchor.y + c.y;
  v.label = {
    x: s.x, y: s.y,
    text: l.type === 'text' ? `${Math.round(l.size)} px` : `${Math.round(l.w)} × ${Math.round(l.h)}`,
  };
}

function rotateLayer(e, d, l, p, s) {
  const a = Math.atan2(p.y - l.cy, p.x - l.cx);
  let r = d.r0 + (a - d.a0) / DEG;
  if (e.shiftKey) r = Math.round(r / 15) * 15;
  else {
    const near = Math.round(r / 90) * 90;
    if (Math.abs(r - near) < 3) r = near;
  }
  l.rot = normaliseAngle(r);
  v.label = { x: s.x, y: s.y, text: `${Math.round(l.rot)}°` };
}

function onUp(e) {
  const d = v.drag;
  if (!d) return;
  v.drag = null;
  v.guides = [];
  v.label = null;
  try { v.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* gone */ }
  if (d.changed && ['move', 'resize', 'rotate'].includes(d.type)) commit(d.type);
  if (d.type.startsWith('crop')) viewEvents.emit('crop', true);
  const s = screenPoint(e);
  hover(s, toWorld(s.x, s.y));
  requestRender();
}

function onDoubleClick(e) {
  if (!doc.open || v.crop) return;
  const s = screenPoint(e);
  const p = toWorld(s.x, s.y);
  const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
  if (hit && hit.type === 'text' && !hit.locked) {
    startEdit(hit.id);
    return;
  }
  if (!hit && p.x >= 0 && p.y >= 0 && p.x <= doc.width && p.y <= doc.height) {
    viewEvents.emit('dblclick-empty', p);
  }
}

function onWheel(e) {
  if (!doc.open) return;
  e.preventDefault();
  const s = screenPoint(e);
  // Trackpads send small fractional deltas; a mouse wheel sends ~100 a notch.
  const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
  zoomBy(f, s);
}

// ── crop ───────────────────────────────────────────────────────────────────

function startCrop() {
  if (!doc.open) return;
  if (isEditing()) commitEdit();
  select(null);
  const m = Math.round(Math.min(doc.width, doc.height) * 0.04);
  v.crop = { x: m, y: m, w: doc.width - 2 * m, h: doc.height - 2 * m, ratio: null };
  viewEvents.emit('crop', true);
  requestRender();
}

function cancelCrop() {
  v.crop = null;
  v.drag = null;
  viewEvents.emit('crop', false);
  requestRender();
}

const RATIOS = { card: 85.6 / 54, a4: 297 / 210, 1: 1, '4:3': 4 / 3 };

/** ratio: free | card | a4 | 1 | 4:3 - oriented like the current frame. */
function setCropRatio(name) {
  const c = v.crop;
  if (!c) return;
  const base = RATIOS[name];
  if (!base) {
    c.ratio = null;
  } else {
    const landscape = c.w >= c.h;
    c.ratio = name === '1' ? 1 : landscape ? base : 1 / base;
    // The biggest frame of that shape that fits, around the current centre.
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    let w = doc.width * 0.94, h = w / c.ratio;
    if (h > doc.height * 0.94) { h = doc.height * 0.94; w = h * c.ratio; }
    c.w = w; c.h = h;
    c.x = clamp(cx - w / 2, 0, doc.width - w);
    c.y = clamp(cy - h / 2, 0, doc.height - h);
  }
  viewEvents.emit('crop', true);
  requestRender();
}

function cropHandles() {
  const c = v.crop;
  const defs = c.ratio
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    : [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  return defs.map(([sx, sy]) => {
    const s = toScreen(c.x + ((sx + 1) / 2) * c.w, c.y + ((sy + 1) / 2) * c.h);
    const angle = Math.atan2(sy, sx) / DEG;
    return { sx, sy, x: s.x, y: s.y, cursor: RESIZE_CURSORS[((Math.round(angle / 45) % 4) + 4) % 4] };
  });
}

function cropHandleAt(s) {
  return cropHandles().find((h) => Math.hypot(h.x - s.x, h.y - s.y) <= HANDLE_R + 2) || null;
}

function insideCrop(p) {
  const c = v.crop;
  return p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h;
}

function cropDown(e, s, p) {
  const c = v.crop;
  const h = cropHandleAt(s);
  if (h) {
    capture(e, { type: 'crop-resize', sx: h.sx, sy: h.sy, r0: { ...c } });
    return;
  }
  if (insideCrop(p)) {
    capture(e, { type: 'crop-move', p0: p, r0: { ...c } });
    setCursor('move');
    return;
  }
  // Drag out a new frame.
  const x = clamp(p.x, 0, doc.width), y = clamp(p.y, 0, doc.height);
  Object.assign(c, { x, y, w: 1, h: 1 });
  capture(e, { type: 'crop-resize', sx: 1, sy: 1, r0: { ...c } });
}

function cropMove(e, d, p) {
  const c = v.crop;
  const r = d.r0;
  const W = doc.width, H = doc.height, MIN = 8;
  if (d.type === 'crop-move') {
    c.x = clamp(r.x + p.x - d.p0.x, 0, W - r.w);
    c.y = clamp(r.y + p.y - d.p0.y, 0, H - r.h);
  } else if (c.ratio) {
    // Corner of a fixed-shape frame: the opposite corner stays put.
    const ax = d.sx > 0 ? r.x : r.x + r.w;
    const ay = d.sy > 0 ? r.y : r.y + r.h;
    let w = Math.max(Math.abs(p.x - ax), Math.abs(p.y - ay) * c.ratio, MIN);
    let h = w / c.ratio;
    const maxW = d.sx > 0 ? W - ax : ax, maxH = d.sy > 0 ? H - ay : ay;
    if (w > maxW) { w = maxW; h = w / c.ratio; }
    if (h > maxH) { h = maxH; w = h * c.ratio; }
    c.w = w; c.h = h;
    c.x = d.sx > 0 ? ax : ax - w;
    c.y = d.sy > 0 ? ay : ay - h;
  } else {
    let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h;
    if (d.sx < 0) x1 = clamp(p.x, 0, x2 - MIN);
    if (d.sx > 0) x2 = clamp(p.x, x1 + MIN, W);
    if (d.sy < 0) y1 = clamp(p.y, 0, y2 - MIN);
    if (d.sy > 0) y2 = clamp(p.y, y1 + MIN, H);
    Object.assign(c, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
  }
  v.label = { ...toScreen(c.x + c.w, c.y + c.h), text: `${Math.round(c.w)} × ${Math.round(c.h)}` };
  requestRender();
}

function drawCrop() {
  const ctx = v.ctx, c = v.crop;
  const a = toScreen(c.x, c.y), b = toScreen(c.x + c.w, c.y + c.h);
  const p0 = toScreen(0, 0), p1 = toScreen(doc.width, doc.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
  ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.fill('evenodd');
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.strokeStyle = 'rgba(255,255,255,.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const k of [1 / 3, 2 / 3]) {
    ctx.moveTo(a.x + (b.x - a.x) * k, a.y); ctx.lineTo(a.x + (b.x - a.x) * k, b.y);
    ctx.moveTo(a.x, a.y + (b.y - a.y) * k); ctx.lineTo(b.x, a.y + (b.y - a.y) * k);
  }
  ctx.stroke();
  for (const h of cropHandles()) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(h.x - 5, h.y - 5, 10, 10, 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
