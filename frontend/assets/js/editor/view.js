// The canvas on screen: zoom and pan, drawing, and direct manipulation.
//
// With the select tool (the default):
//   drag a layer            move it (snaps to the picture's edges and centre
//                           and to other layers; hold Alt to switch off)
//   drag a corner           resize (pictures keep their shape, Shift frees
//                           it; shapes are free, Shift keeps the shape;
//                           text scales its font)
//   drag a side             stretch
//   drag the round knob     rotate (Shift: 15° steps; sticks at 0/90/180)
//   drag a line's end       move that end (Shift: 15° steps)
//   Shift+click             add to the selection or take out of it
//   Shift+drag              a frame that selects what it touches
//   drag empty space        pan (also Space+drag, Ctrl+drag, middle button)
//   wheel / pinch           zoom at the pointer
//   double-click text       type into it; double-click empty picture: new text
//   double-click a group    pick the layer inside it
// Several layers (or a group) move, resize and rotate as one.
// Other tools (tools.js) draw new shapes, lines, notes and strokes.

import { doc, events, select, selected, selection, selectMany, commit, getLayer, addLayer, removeLayer, translateLayer } from './doc.js';
import {
  DEG, rotate, layerSize, layerAt, bounds, corners, normaliseAngle, clearMetrics,
  pathFromPoints, toPathFrame, thin, lineLength,
} from './geometry.js';
import { clickTarget, inFrame, insideGroup, scaled, toggled, turned, union, withGroups } from './arrange.js';
import { boxOf, movable, movableBox } from './selection.js';
import { drawLayers, drawLayer } from './render.js';
import { imageEvents } from './images.js';
import { previewFor, previewEvents } from './preview.js';
import { tool, setTool, toolEvents, settings, newShape, newLine, newNote, strokeSettings, eraserSize } from './tools.js';
import { fontEvents } from '../fonts.js';
import { clamp, emitter } from '../util.js';
import { t } from '../i18n.js';
import { isEmptySlot } from './slot.js';
import { isEditing, commitEdit, startEdit, positionEditor } from './text-edit.js';

export const viewEvents = emitter(); // zoom, crop, dblclick-empty, text-at, pick, aids

const HANDLE_R = 8;       // handle hit radius, screen px
const ROT_GAP = 30;       // rotation knob distance above the frame, screen px
const SNAP_PX = 7;        // snapping distance, screen px
const RULER = 20;         // ruler width, screen px
const ACCENT = '#4f8cff';
const GUIDE = '#ff3d8b';
const AIDS_KEY = 'img-editor.view-aids';

const v = {
  stage: null, canvas: null, ctx: null,
  dpr: 1, w: 0, h: 0,
  zoom: 1, panX: 0, panY: 0,
  hoverId: null,
  hoverPoint: null,
  drag: null,
  guides: [],
  label: null,
  space: false,
  crop: null,      // {x, y, w, h, ratio}
  queued: false,
  mip: { base: null, levels: {} },
  checker: null,
  pointers: new Map(),
  pinch: null,
  compare: false,
  slice: null,     // {cols, rows} cut lines to show
  aids: { grid: false, rulers: false, nav: false, ...readAids() },
  nav: null,       // {el, canvas, thumb, thumbKey}
};

function readAids() {
  try { return JSON.parse(localStorage.getItem(AIDS_KEY) || '{}'); } catch { return {}; }
}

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
  setCropRect,
  get crop() { return v.crop; },
  get cropping() { return !!v.crop; },
  setCompare(on) { v.compare = !!on; requestRender(); },
  get compare() { return v.compare; },
  setSlice(s) { v.slice = s; requestRender(); },
  get aids() { return { ...v.aids }; },
  toggleAid,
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

const inPicture = (p) => p.x >= 0 && p.y >= 0 && p.x <= doc.width && p.y <= doc.height;

// ── zoom ───────────────────────────────────────────────────────────────────

function fit() {
  if (!doc.open || !v.w) return;
  const pad = 48 + (v.aids.rulers ? RULER : 0);
  const z = Math.min((v.w - pad * 2) / doc.width, (v.h - pad * 2) / doc.height, 4);
  v.zoom = Math.max(0.02, z);
  v.panX = (v.w - doc.width * v.zoom) / 2;
  v.panY = (v.h - doc.height * v.zoom) / 2;
  changedView();
}

function zoomTo(z, anchor = { x: v.w / 2, y: v.h / 2 }) {
  z = clamp(z, 0.02, 32);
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

function toggleAid(name, on) {
  v.aids[name] = on === undefined ? !v.aids[name] : !!on;
  try { localStorage.setItem(AIDS_KEY, JSON.stringify(v.aids)); } catch { /* full */ }
  if (v.nav) v.nav.el.hidden = !v.aids.nav || !doc.open;
  viewEvents.emit('aids', { ...v.aids });
  requestRender();
}

// ── setup ──────────────────────────────────────────────────────────────────

function init(stage, canvas, navEl) {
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
  canvas.addEventListener('pointerleave', () => {
    v.hoverPoint = null;
    if (!v.drag && v.hoverId) v.hoverId = null;
    requestRender();
  });
  canvas.addEventListener('dblclick', onDoubleClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // WebKit's own pinch gestures (trackpads).
  let g0 = 1;
  canvas.addEventListener('gesturestart', (e) => { e.preventDefault(); g0 = v.zoom; });
  canvas.addEventListener('gesturechange', (e) => { e.preventDefault(); zoomTo(g0 * e.scale, screenPoint(e)); });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !isTyping(e)) {
      if (!v.space) { v.space = true; updateCursor(); }
      e.preventDefault();
    }
    if (e.key === 'Escape' && v.drag?.created) cancelCreate();
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') { v.space = false; updateCursor(); } });

  if (navEl) initNavigator(navEl);

  events.on('change', requestRender);
  events.on('open', () => {
    v.crop = null;
    v.slice = null;
    viewEvents.emit('crop', false);
    if (v.nav) { v.nav.el.hidden = !v.aids.nav || !doc.open; v.nav.thumbKey = ''; }
    requestAnimationFrame(fit);
  });
  events.on('restore', ({ baseChanged } = {}) => {
    if (!baseChanged) return;
    const cropping = !!v.crop;
    v.crop = null;
    fit();
    if (cropping) startCrop(); // a new frame on the turned picture, so the crop mode goes on
  });
  imageEvents.on('loaded', requestRender);
  previewEvents.on('ready', requestRender);
  fontEvents.on('ready', () => { clearMetrics(); requestRender(); positionEditor(); });
  toolEvents.on('tool', (name) => {
    if (name !== 'crop' && v.crop) cancelCrop();
    if (name === 'crop' && !v.crop) startCrop();
    updateCursor();
    requestRender();
  });
  toolEvents.on('settings', requestRender);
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

/** A smaller copy of a big picture for low zoom, so panning stays smooth. */
function forZoom(src) {
  const target = v.zoom * v.dpr;
  const sw = src.naturalWidth || src.width;
  if (target >= 0.5 || !(sw > 512)) return src;
  if (v.mip.base !== src) v.mip = { base: src, levels: {} };
  let level = 0.5, source = src;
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
  const W = doc.width, H = doc.height;

  // picture
  ctx.save();
  const s0 = toScreen(0, 0);
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 22;
  ctx.fillStyle = checker();
  ctx.fillRect(s0.x, s0.y, W * v.zoom, H * v.zoom);
  ctx.restore();

  ctx.save();
  ctx.translate(v.panX, v.panY);
  ctx.scale(v.zoom, v.zoom);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  let pv = null;
  if (v.compare) {
    ctx.drawImage(forZoom(doc.base), 0, 0, W, H);
  } else {
    pv = previewFor(v.zoom * v.dpr);
    ctx.drawImage(pv.neutral ? forZoom(doc.base) : pv.canvas, 0, 0, W, H);
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    drawLayers(ctx, doc.layers, { skipId: doc.editingId, W, H, base: pv.canvas, slots: t('slot.hint') });
    drawLiveStroke(ctx);
  }
  ctx.restore();

  // overlays, in screen pixels
  if (v.aids.grid) drawGrid();
  if (v.slice) drawSlice();
  if (v.compare) drawBadge();
  else if (v.crop) drawCrop();
  else drawSelection();
  drawFrame();
  drawGuides();
  drawBrushCursor();
  drawLabel();
  if (v.aids.rulers) drawRulers();
  if (v.aids.nav) drawNavigator(pv);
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
  const W = doc.width, H = doc.height;
  const outline = (l) => {
    if (l.hidden) return;
    polygon(corners(l, W, H).map((p) => toScreen(p.x, p.y)));
    ctx.strokeStyle = 'rgba(79,140,255,.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  const hover = tool() === 'select' && v.hoverId ? getLayer(v.hoverId) : null;
  const near = v.drag?.type === 'frame' ? v.drag.ids : hover ? clickTarget(doc.layers, doc.selectedIds, hover) : [];
  for (const l of doc.layers) if (near.includes(l.id) && !doc.selectedIds.includes(l.id)) outline(l);
  if (doc.selectedIds.length > 1) {
    selection().forEach(outline);
    const box = groupBox();
    if (!box) return;
    polygon(corners(box).map((p) => toScreen(p.x, p.y)));
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (v.drag?.type !== 'move') drawHandles(box);
    return;
  }
  if (!sel || sel.hidden) return;
  if (sel.type === 'line') {
    const a = toScreen(sel.x1, sel.y1), b = toScreen(sel.x2, sel.y2);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.restore();
  } else {
    polygon(corners(sel, W, H).map((p) => toScreen(p.x, p.y)));
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.5;
    if (sel.type === 'watermark') ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (sel.locked || (v.drag && v.drag.type === 'move')) return;
  if (doc.editingId === sel.id) return;
  drawHandles(sel);
}

function drawHandles(sel) {
  const ctx = v.ctx;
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
    if (h.kind === 'end') {
      ctx.beginPath();
      ctx.arc(h.x, h.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 2;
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

/** The frame being dragged to select what it touches. */
function drawFrame() {
  const d = v.drag;
  if (d?.type !== 'frame' || !d.box) return;
  const ctx = v.ctx;
  const a = toScreen(d.box.minX, d.box.minY), b = toScreen(d.box.maxX, d.box.maxY);
  ctx.fillStyle = 'rgba(79,140,255,.12)';
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1;
  ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x - a.x), Math.round(b.y - a.y));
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
      const a = toScreen(g.x, 0), b = toScreen(g.x, doc.height);
      ctx.moveTo(Math.round(a.x) + 0.5, a.y); ctx.lineTo(Math.round(b.x) + 0.5, b.y);
    } else {
      const a = toScreen(0, g.y), b = toScreen(doc.width, g.y);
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

function drawBadge() {
  const ctx = v.ctx;
  const text = v.compareLabel || 'Original';
  ctx.save();
  ctx.font = '700 12px Sarabun, sans-serif';
  const w = ctx.measureText(text).width + 18;
  const s = toScreen(0, 0);
  const x = Math.max(8, s.x + 8), y = Math.max(8, s.y + 8);
  ctx.fillStyle = 'rgba(20,22,28,.82)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, 24, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 9, y + 12.5);
  ctx.restore();
}

/** A grid step in picture pixels that is 24 px or more apart on screen. */
function niceStep(minScreen) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
  return steps.find((s) => s * v.zoom >= minScreen) || 20000;
}

function drawGrid() {
  const ctx = v.ctx;
  const step = niceStep(24);
  const a = toScreen(0, 0), b = toScreen(doc.width, doc.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.clip();
  ctx.lineWidth = 1;
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    ctx.strokeStyle = pass ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.25)';
    for (let x = step; x < doc.width; x += step) {
      const sx = Math.round(toScreen(x, 0).x) + 0.5 + pass;
      ctx.moveTo(sx, a.y); ctx.lineTo(sx, b.y);
    }
    for (let y = step; y < doc.height; y += step) {
      const sy = Math.round(toScreen(0, y).y) + 0.5 + pass;
      ctx.moveTo(a.x, sy); ctx.lineTo(b.x, sy);
    }
    ctx.stroke();
  }
  // Thirds, a little stronger.
  ctx.strokeStyle = 'rgba(79,140,255,.55)';
  ctx.beginPath();
  for (const k of [1 / 3, 2 / 3]) {
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
    ctx.moveTo(x, a.y); ctx.lineTo(x, b.y);
    ctx.moveTo(a.x, y); ctx.lineTo(b.x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawSlice() {
  const { cols = 1, rows = 1 } = v.slice;
  const ctx = v.ctx;
  const a = toScreen(0, 0), b = toScreen(doc.width, doc.height);
  ctx.save();
  ctx.setLineDash([8, 5]);
  ctx.lineWidth = 2;
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass ? '#ff3d8b' : 'rgba(255,255,255,.9)';
    ctx.lineDashOffset = pass ? 0 : 6;
    ctx.beginPath();
    for (let i = 1; i < cols; i++) {
      const x = a.x + ((b.x - a.x) * i) / cols;
      ctx.moveTo(x, a.y); ctx.lineTo(x, b.y);
    }
    for (let i = 1; i < rows; i++) {
      const y = a.y + ((b.y - a.y) * i) / rows;
      ctx.moveTo(a.x, y); ctx.lineTo(b.x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = '700 13px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let n = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = a.x + ((b.x - a.x) * (c + 0.5)) / cols, y = a.y + ((b.y - a.y) * (r + 0.5)) / rows;
      ctx.fillStyle = 'rgba(20,22,28,.7)';
      ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(String(n++), x, y + 1);
    }
  }
  ctx.restore();
}

function drawRulers() {
  const ctx = v.ctx;
  const dark = document.documentElement.dataset.theme !== 'light';
  ctx.save();
  ctx.fillStyle = dark ? 'rgba(28,31,37,.94)' : 'rgba(255,255,255,.94)';
  ctx.fillRect(0, 0, v.w, RULER);
  ctx.fillRect(0, 0, RULER, v.h);
  ctx.strokeStyle = dark ? '#5b6270' : '#a9b0bc';
  ctx.fillStyle = dark ? '#98a0ae' : '#5f6878';
  ctx.font = '10px Sarabun, sans-serif';
  ctx.lineWidth = 1;
  const step = niceStep(60);
  const minor = step / 5;
  const top = toWorld(RULER, RULER), bottom = toWorld(v.w, v.h);
  ctx.beginPath();
  for (let x = Math.floor(top.x / minor) * minor; x <= bottom.x; x += minor) {
    const sx = Math.round(toScreen(x, 0).x) + 0.5;
    if (sx < RULER) continue;
    const major = Math.abs(x / step - Math.round(x / step)) < 1e-6;
    ctx.moveTo(sx, RULER); ctx.lineTo(sx, major ? 4 : RULER - 5);
    if (major) ctx.fillText(String(Math.round(x)), sx + 3, 11);
  }
  for (let y = Math.floor(top.y / minor) * minor; y <= bottom.y; y += minor) {
    const sy = Math.round(toScreen(0, y).y) + 0.5;
    if (sy < RULER) continue;
    const major = Math.abs(y / step - Math.round(y / step)) < 1e-6;
    ctx.moveTo(RULER, sy); ctx.lineTo(major ? 4 : RULER - 5, sy);
    if (major) {
      ctx.save();
      ctx.translate(11, sy - 3);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(String(Math.round(y)), 0, 0);
      ctx.restore();
    }
  }
  ctx.stroke();
  // The pointer's place on both rulers.
  if (v.hoverPoint) {
    const s = toScreen(v.hoverPoint.x, v.hoverPoint.y);
    ctx.strokeStyle = ACCENT;
    ctx.beginPath();
    ctx.moveTo(s.x, 0); ctx.lineTo(s.x, RULER);
    ctx.moveTo(0, s.y); ctx.lineTo(RULER, s.y);
    ctx.stroke();
  }
  ctx.fillStyle = dark ? '#1c1f25' : '#fff';
  ctx.fillRect(0, 0, RULER, RULER);
  ctx.restore();
}

function drawBrushCursor() {
  const t = tool();
  if (!v.hoverPoint || (t !== 'draw' && t !== 'erase') || v.space) return;
  const size = t === 'draw' ? strokeSettings().size : eraserSize();
  const s = toScreen(v.hoverPoint.x, v.hoverPoint.y);
  const r = Math.max(2, (size / 2) * v.zoom);
  const ctx = v.ctx;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,.7)';
  ctx.beginPath(); ctx.arc(s.x, s.y, r + 0.5, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.beginPath(); ctx.arc(s.x, s.y, r - 0.5, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function drawLiveStroke(ctx) {
  const d = v.drag;
  if (!d || d.type !== 'draw' || d.points.length < 1) return;
  const st = d.settings;
  const geo = pathFromPoints(d.points, st.size);
  drawLayer(ctx, { type: 'path', ...st, ...geo });
}

// ── navigator ──────────────────────────────────────────────────────────────

function initNavigator(el) {
  const canvas = el.querySelector('canvas');
  v.nav = { el, canvas, thumb: null, thumbKey: '' };
  el.hidden = !v.aids.nav;
  const go = (e) => {
    const r = canvas.getBoundingClientRect();
    const k = doc.width / r.width;
    const x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * (doc.height / r.height);
    v.panX = v.w / 2 - x * v.zoom;
    v.panY = v.h / 2 - y * v.zoom;
    changedView();
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    go(e);
    const move = (ev) => go(ev);
    const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
  });
}

function drawNavigator(pv) {
  const n = v.nav;
  if (!n || n.el.hidden) return;
  const maxW = 180, maxH = 130;
  const k = Math.min(maxW / doc.width, maxH / doc.height);
  const w = Math.max(1, Math.round(doc.width * k)), h = Math.max(1, Math.round(doc.height * k));
  const dpr = v.dpr;
  if (n.canvas.width !== w * dpr || n.canvas.height !== h * dpr) {
    n.canvas.width = w * dpr;
    n.canvas.height = h * dpr;
    n.canvas.style.width = `${w}px`;
    n.canvas.style.height = `${h}px`;
  }
  const ctx = n.canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const src = pv && !pv.neutral ? pv.canvas : forZoom(doc.base);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  ctx.save();
  ctx.scale(k, k);
  drawLayers(ctx, doc.layers, { W: doc.width, H: doc.height, base: pv?.canvas || doc.base, slots: '' });
  ctx.restore();
  const a = toWorld(0, 0), b = toWorld(v.w, v.h);
  const x = clamp(a.x * k, 0, w), y = clamp(a.y * k, 0, h);
  const x2 = clamp(b.x * k, 0, w), y2 = clamp(b.y * k, 0, h);
  if (x2 - x < w - 1 || y2 - y < h - 1) {
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(x, y, x2 - x, y2 - y);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#ff3d8b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.75, y + 0.75, Math.max(0, x2 - x - 1.5), Math.max(0, y2 - y - 1.5));
  }
}

// ── handles ────────────────────────────────────────────────────────────────

/** Several selected layers as one box layer of type 'frame'; it turns with them while they are turned. */
function groupBox() {
  if (v.drag?.type === 'rotate-all') return v.drag.box;
  const b = doc.selectedIds.length > 1 ? movableBox() : null;
  return b && { type: 'frame', cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, w: b.maxX - b.minX, h: b.maxY - b.minY, rot: 0 };
}

/** What has handles on it now: the one selected layer, or the box around several. */
function handled() {
  const sel = selected();
  if (sel) return sel.locked || sel.hidden ? null : sel;
  return groupBox();
}

function handles(l) {
  if (l.type === 'watermark') return [];
  if (l.type === 'line') {
    const a = toScreen(l.x1, l.y1), b = toScreen(l.x2, l.y2);
    return [{ kind: 'end', end: 1, x: a.x, y: a.y }, { kind: 'end', end: 2, x: b.x, y: b.y }];
  }
  const { w, h } = layerSize(l);
  const out = [];
  const defs = l.type === 'text' || l.type === 'frame'
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    : [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
  // Side handles of something small on screen only get in the way.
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
  if (h.kind === 'end') return 'crosshair';
  const angle = Math.atan2(h.sy, h.sx) / DEG + (l.rot || 0);
  const i = ((Math.round(angle / 45) % 4) + 4) % 4;
  return RESIZE_CURSORS[i];
}

function setCursor(c) {
  if (v.canvas.style.cursor !== c) v.canvas.style.cursor = c;
}

const TOOL_CURSORS = { text: 'text', shape: 'crosshair', line: 'crosshair', note: 'crosshair', draw: 'none', erase: 'none', picker: 'crosshair' };

function updateCursor() {
  if (v.drag) return;
  setCursor(v.space ? 'grab' : TOOL_CURSORS[tool()] || 'default');
}

// ── pointer ────────────────────────────────────────────────────────────────

function onDown(e) {
  if (!doc.open) return;
  v.canvas.focus({ preventScroll: true });
  const s = screenPoint(e);
  if (e.pointerType === 'touch') {
    v.pointers.set(e.pointerId, s);
    if (v.pointers.size === 2) return beginPinch();
    if (v.pointers.size > 2) return;
  }
  if (isEditing()) commitEdit();
  const p = toWorld(s.x, s.y);
  if (e.button === 1 || (e.button === 0 && (v.space || (e.ctrlKey && tool() === 'select' && !v.crop)))) return beginPan(e, s);
  if (e.button !== 0) return;
  if (v.compare) return;
  if (v.crop) return cropDown(e, s, p);

  switch (tool()) {
    case 'text': {
      const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
      if (hit && hit.type === 'text' && !hit.locked) { select(hit.id); startEdit(hit.id); setTool('select'); return; }
      if (inPicture(p)) { viewEvents.emit('text-at', p); setTool('select'); }
      return;
    }
    case 'shape': case 'note': case 'line':
      if (inPicture(p)) return beginCreate(e, p, tool());
      return beginPan(e, s);
    case 'draw':
      return beginDraw(e, p);
    case 'erase':
      return beginErase(e, p);
    case 'picker':
      viewEvents.emit('pick', sampleColour(p));
      return;
  }

  const sel = handled();
  if (sel) {
    const h = handleAt(sel, s);
    if (h) return beginHandle(e, sel, h, p);
    if (sel.type === 'watermark' && !e.shiftKey && hitWatermark(sel, p)) return;
  }
  const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
  if (e.shiftKey) {
    capture(e, { type: 'frame', p0: p, hit, ids: [], box: null });
    return;
  }
  if (hit) {
    // One of several: they move together; a click without moving picks it (onUp).
    if (!doc.selectedIds.includes(hit.id)) selectMany(clickTarget(doc.layers, doc.selectedIds, hit));
    beginMove(e, hit, p);
    return;
  }
  select(null);
  beginPan(e, s);
}

function hitWatermark(l, p) {
  const b = bounds(l, doc.width, doc.height);
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

function capture(e, drag) {
  v.drag = drag;
  try { v.canvas.setPointerCapture(e.pointerId); } catch (_) { /* gone */ }
}

function beginPan(e, s) {
  capture(e, { type: 'pan', s0: s, pan0: { x: v.panX, y: v.panY } });
  setCursor('grabbing');
}

function beginPinch() {
  const [a, b] = [...v.pointers.values()];
  if (v.drag?.created) cancelCreate();
  if (v.drag?.type === 'draw') v.drag = null;
  v.drag = null;
  v.pinch = {
    d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    zoom0: v.zoom, pan0: { x: v.panX, y: v.panY },
  };
}

function pinchMove() {
  const [a, b] = [...v.pointers.values()];
  const pz = v.pinch;
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const z = clamp(pz.zoom0 * (d / pz.d0), 0.02, 32);
  const w = { x: (pz.mid0.x - pz.pan0.x) / pz.zoom0, y: (pz.mid0.y - pz.pan0.y) / pz.zoom0 };
  v.zoom = z;
  v.panX = mid.x - w.x * z;
  v.panY = mid.y - w.y * z;
  changedView();
}

/** Drag the selected layers; hit is the one under the pointer. */
function beginMove(e, hit, p) {
  const items = movable();
  const held = items.includes(hit);
  capture(e, { type: 'move', hit, p0: p, start: held ? starts(items) : [], b0: union(items.map(boxOf)), changed: false });
  if (held) setCursor('move');
}

/** Layers and what they were when the drag began. */
const starts = (layers) => layers.map((l) => ({ l, was: structuredClone(l) }));

function beginHandle(e, l, h, p) {
  if (l.type === 'frame') {
    const drag = { start: starts(movable()), changed: false };
    if (h.kind === 'rotate') {
      capture(e, { ...drag, type: 'rotate-all', box: l, a0: Math.atan2(p.y - l.cy, p.x - l.cx) });
      setCursor('grabbing');
    } else {
      capture(e, { ...drag, type: 'resize-all', w0: l.w, h0: l.h, sx: h.sx, sy: h.sy, anchor: { x: l.cx - (h.sx * l.w) / 2, y: l.cy - (h.sy * l.h) / 2 } });
      setCursor(cursorFor(h, l));
    }
    return;
  }
  if (h.kind === 'end') {
    capture(e, { type: 'end', id: l.id, end: h.end, changed: false });
    setCursor('crosshair');
    return;
  }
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

// ── creating ───────────────────────────────────────────────────────────────

function beginCreate(e, p, kind) {
  let l;
  if (kind === 'line') l = newLine(p.x, p.y, p.x, p.y);
  else if (kind === 'note') l = newNote({ cx: p.x, cy: p.y, w: 1, h: 1 });
  else l = newShape({ cx: p.x, cy: p.y, w: 1, h: 1 });
  addLayer(l, { commit: false });
  capture(e, { type: 'create', kind, id: l.id, p0: p, created: true, moved: false });
}

function createMove(e, d, l, p, s) {
  const p0 = d.p0;
  if (Math.hypot(p.x - p0.x, p.y - p0.y) * v.zoom > 3) d.moved = true;
  if (d.kind === 'line') {
    let { x, y } = p;
    if (e.shiftKey) ({ x, y } = snapAngle(p0, p));
    l.x2 = x; l.y2 = y;
    v.label = { x: s.x, y: s.y, text: `${Math.round(lineLength(l))} px · ${Math.round(Math.atan2(l.y1 - l.y2, l.x2 - l.x1) / DEG)}°` };
    return;
  }
  let w = Math.abs(p.x - p0.x), h = Math.abs(p.y - p0.y);
  if (e.shiftKey) w = h = Math.max(w, h);
  const x = p.x < p0.x ? p0.x - w : p0.x, y = p.y < p0.y ? p0.y - h : p0.y;
  if (e.altKey) {
    // From the centre outwards.
    l.cx = p0.x; l.cy = p0.y; l.w = Math.max(1, w * 2); l.h = Math.max(1, h * 2);
  } else {
    l.cx = x + w / 2; l.cy = y + h / 2; l.w = Math.max(1, w); l.h = Math.max(1, h);
  }
  v.label = { x: s.x, y: s.y, text: `${Math.round(l.w)} × ${Math.round(l.h)}` };
}

function finishCreate(d) {
  const l = getLayer(d.id);
  if (!l) return;
  if (!d.moved) {
    // A click: a sensible size where it was clicked.
    const m = Math.min(doc.width, doc.height);
    if (d.kind === 'line') {
      l.x1 = d.p0.x - m * 0.12; l.x2 = d.p0.x + m * 0.12;
    } else {
      const size = ['check', 'cross', 'pin'].includes(l.kind) ? m * 0.1 : m * 0.22;
      l.w = d.kind === 'note' ? size * 1.4 : size;
      l.h = size;
      l.cx = d.p0.x; l.cy = d.p0.y;
    }
  }
  commit(`add ${d.kind}`);
  setTool('select');
}

function cancelCreate() {
  const d = v.drag;
  if (!d?.created) return;
  v.drag = null;
  v.label = null;
  removeLayer(d.id, { record: false });
  requestRender();
}

function snapAngle(a, p) {
  const len = Math.hypot(p.x - a.x, p.y - a.y);
  const ang = Math.round(Math.atan2(p.y - a.y, p.x - a.x) / (15 * DEG)) * 15 * DEG;
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}

// ── freehand ───────────────────────────────────────────────────────────────

function beginDraw(e, p) {
  capture(e, { type: 'draw', points: [p], settings: strokeSettings() });
}

function finishDraw(d) {
  const st = d.settings;
  const pts = thin(d.points, Math.max(0.6, 1.2 / v.zoom));
  const geo = pathFromPoints(pts, st.size);
  addLayer({ type: 'path', name: '', ...st, ...geo }, { label: 'draw', select: false });
}

function beginErase(e, p) {
  const d = { type: 'erase', last: p, size: eraserSize(), entries: new Map(), changed: false };
  capture(e, d);
  eraseAt(d, p);
}

function eraseAt(d, p) {
  const r = d.size / 2;
  const from = d.last;
  for (const l of doc.layers) {
    if (l.type !== 'path' || l.hidden || l.locked) continue;
    const b = bounds(l);
    const minX = Math.min(from.x, p.x) - r, maxX = Math.max(from.x, p.x) + r;
    const minY = Math.min(from.y, p.y) - r, maxY = Math.max(from.y, p.y) + r;
    if (maxX < b.minX || minX > b.maxX || maxY < b.minY || minY > b.maxY) continue;
    let entry = d.entries.get(l.id);
    if (!entry) {
      entry = { size: d.size, pts: toPathFrame(l, [from]) };
      (l.erase ||= []).push(entry);
      d.entries.set(l.id, entry);
    }
    entry.pts.push(...toPathFrame(l, [p]));
    d.changed = true;
  }
  d.last = p;
}

// ── colour picker ──────────────────────────────────────────────────────────

function sampleColour(p) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const pv = previewFor(v.zoom * v.dpr);
  ctx.translate(-Math.floor(p.x), -Math.floor(p.y));
  ctx.drawImage(pv.canvas, 0, 0, doc.width, doc.height);
  drawLayers(ctx, doc.layers, { W: doc.width, H: doc.height, base: pv.canvas });
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  return { hex, r, g, b, a };
}

// ── moving ─────────────────────────────────────────────────────────────────

function onMove(e) {
  const s = screenPoint(e);
  if (e.pointerType === 'touch' && v.pointers.has(e.pointerId)) {
    v.pointers.set(e.pointerId, s);
    if (v.pinch && v.pointers.size >= 2) return pinchMove();
  }
  const p = toWorld(s.x, s.y);
  const d = v.drag;
  const t = tool();
  if (t === 'draw' || t === 'erase' || v.aids.rulers) {
    v.hoverPoint = p;
    if (!d) requestRender();
  }
  if (!d) return hover(s, p);

  if (d.type === 'pan') {
    v.panX = d.pan0.x + (s.x - d.s0.x);
    v.panY = d.pan0.y + (s.y - d.s0.y);
    changedView();
    return;
  }
  if (d.type.startsWith('crop')) return cropMove(e, d, p);
  if (d.type === 'draw') {
    const coalesced = e.getCoalescedEvents?.() || [];
    if (coalesced.length > 1) for (const ce of coalesced) { const cs = screenPoint(ce); d.points.push(toWorld(cs.x, cs.y)); }
    else d.points.push(p);
    requestRender();
    return;
  }
  if (d.type === 'erase') {
    eraseAt(d, p);
    events.emit('change');
    return;
  }

  if (d.type === 'frame') return frameMove(d, p);
  if (d.start) {
    // A click that trembles is not a move.
    if (!d.changed && d.type === 'move' && Math.hypot(p.x - d.p0.x, p.y - d.p0.y) * v.zoom < 3) return;
    if (!d.start.length) return;
    d.changed = true;
    if (d.type === 'move') moveLayers(e, d, p);
    else if (d.type === 'resize-all') resizeAll(d, p, s);
    else rotateAll(e, d, p, s);
    events.emit('change');
    return;
  }

  const l = getLayer(d.id);
  if (!l) return;
  d.changed = true;
  if (d.type === 'create') createMove(e, d, l, p, s);
  else if (d.type === 'resize') resizeLayer(e, d, l, p, s);
  else if (d.type === 'rotate') rotateLayer(e, d, l, p, s);
  else if (d.type === 'end') moveEnd(e, d, l, p, s);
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
  const t = tool();
  if (t !== 'select') {
    setCursor(TOOL_CURSORS[t] || 'default');
    if (t === 'text') {
      const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
      setCursor(hit && hit.type === 'text' ? 'text' : inPicture(p) ? 'text' : 'default');
    }
    return;
  }
  const sel = handled();
  if (sel) {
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

function frameMove(d, p) {
  if (!d.box && Math.hypot(p.x - d.p0.x, p.y - d.p0.y) * v.zoom < 3) return;
  d.box = { minX: Math.min(p.x, d.p0.x), minY: Math.min(p.y, d.p0.y), maxX: Math.max(p.x, d.p0.x), maxY: Math.max(p.y, d.p0.y) };
  d.ids = withGroups(doc.layers, inFrame(doc.layers, d.box, boxOf));
  requestRender();
}

/** A click with Shift adds or takes out the layer; a frame adds what it touched. */
function finishFrame(d) {
  if (d.box) selectMany(d.ids.length ? withGroups(doc.layers, [...doc.selectedIds, ...d.ids]) : doc.selectedIds);
  else if (d.hit) selectMany(toggled(doc.layers, doc.selectedIds, d.hit));
}

/** Grow or shrink the selected layers together, keeping their shape. */
function resizeAll(d, p, s) {
  const dx = d.sx * d.w0, dy = d.sy * d.h0;
  let k = ((p.x - d.anchor.x) * dx + (p.y - d.anchor.y) * dy) / (dx * dx + dy * dy);
  k = Math.max(k, 6 / Math.max(d.w0, d.h0), ...d.start.map(({ was }) => (was.type === 'text' ? Math.min(1, 4 / was.size) : 0)));
  for (const { l, was } of d.start) Object.assign(l, scaled(was, k, k, d.anchor.x, d.anchor.y));
  v.label = { x: s.x, y: s.y, text: `${Math.round(d.w0 * k)} × ${Math.round(d.h0 * k)}` };
}

function rotateAll(e, d, p, s) {
  const { cx, cy } = d.box;
  const r = steadyAngle((Math.atan2(p.y - cy, p.x - cx) - d.a0) / DEG, e.shiftKey);
  for (const { l, was } of d.start) Object.assign(l, turned(was, r, cx, cy));
  d.box = { ...d.box, rot: r };
  v.label = { x: s.x, y: s.y, text: `${Math.round(normaliseAngle(r))}°` };
}

/** An angle in 15° steps, or else stuck to the quarter turns when close. */
function steadyAngle(r, steps) {
  if (steps) return Math.round(r / 15) * 15;
  const near = Math.round(r / 90) * 90;
  return Math.abs(r - near) < 3 ? near : r;
}

function moveLayers(e, d, p) {
  let dx = p.x - d.p0.x;
  let dy = p.y - d.p0.y;
  v.guides = [];
  if (!e.altKey) {
    const moving = new Set(d.start.map(({ l }) => l));
    const tol = SNAP_PX / v.zoom;
    const xs = [0, doc.width / 2, doc.width];
    const ys = [0, doc.height / 2, doc.height];
    for (const o of doc.layers) {
      if (moving.has(o) || o.hidden || o.type === 'watermark') continue;
      const b = bounds(o);
      xs.push(b.minX, (b.minX + b.maxX) / 2, b.maxX);
      ys.push(b.minY, (b.minY + b.maxY) / 2, b.maxY);
    }
    const b0 = d.b0;
    const snap = (edges, targets) => {
      let best = null;
      for (const pos of edges) {
        for (const t of targets) {
          const delta = t - pos;
          if (Math.abs(delta) <= tol && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, t };
        }
      }
      return best;
    };
    const bx = snap([b0.minX + dx, (b0.minX + b0.maxX) / 2 + dx, b0.maxX + dx], xs);
    const by = snap([b0.minY + dy, (b0.minY + b0.maxY) / 2 + dy, b0.maxY + dy], ys);
    if (bx) { dx += bx.delta; v.guides.push({ x: bx.t }); }
    if (by) { dy += by.delta; v.guides.push({ y: by.t }); }
  }
  for (const { l, was } of d.start) {
    if (l.type === 'line') Object.assign(l, { x1: was.x1, y1: was.y1, x2: was.x2, y2: was.y2 });
    else Object.assign(l, { cx: was.cx, cy: was.cy });
    translateLayer(l, dx, dy);
  }
}

/** Corners keep the shape for pictures and strokes (Shift frees it); shapes the other way round. */
function keepsRatio(l, e) {
  if ((l.type === 'image' && !l.slot) || l.type === 'path') return !e.shiftKey;
  return e.shiftKey;
}

function resizeLayer(e, d, l, p, s) {
  const q = rotate(p.x - d.anchor.x, p.y - d.anchor.y, -(l.rot || 0));
  const corner = d.sx && d.sy;
  let nw, nh;
  if (l.type === 'text' || (corner && keepsRatio(l, e))) {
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
  l.rot = normaliseAngle(steadyAngle(d.r0 + (a - d.a0) / DEG, e.shiftKey));
  v.label = { x: s.x, y: s.y, text: `${Math.round(l.rot)}°` };
}

function moveEnd(e, d, l, p, s) {
  const other = d.end === 1 ? { x: l.x2, y: l.y2 } : { x: l.x1, y: l.y1 };
  const q = e.shiftKey ? snapAngle(other, p) : p;
  if (d.end === 1) { l.x1 = q.x; l.y1 = q.y; } else { l.x2 = q.x; l.y2 = q.y; }
  v.label = { x: s.x, y: s.y, text: `${Math.round(lineLength(l))} px` };
}

function onUp(e) {
  if (e.pointerType === 'touch') {
    v.pointers.delete(e.pointerId);
    if (v.pinch) {
      if (v.pointers.size < 2) v.pinch = null;
      return;
    }
  }
  const d = v.drag;
  if (!d) return;
  v.drag = null;
  v.guides = [];
  v.label = null;
  try { v.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* gone */ }
  if (d.type === 'create') finishCreate(d);
  else if (d.type === 'draw') finishDraw(d);
  else if (d.type === 'erase') { if (d.changed) commit('erase'); }
  else if (d.type === 'frame') finishFrame(d);
  else if (d.type === 'move' && !d.changed) selectMany(clickTarget(doc.layers, doc.selectedIds, d.hit));
  else if (d.changed && ['move', 'resize', 'rotate', 'end', 'resize-all', 'rotate-all'].includes(d.type)) commit(d.type.replace('-all', ''));
  if (d.type.startsWith('crop')) viewEvents.emit('crop', true);
  const s = screenPoint(e);
  hover(s, toWorld(s.x, s.y));
  requestRender();
}

function onDoubleClick(e) {
  if (!doc.open || v.crop || tool() !== 'select') return;
  const s = screenPoint(e);
  const p = toWorld(s.x, s.y);
  const hit = layerAt(doc.layers, p.x, p.y, 3 / v.zoom);
  if (hit && hit.type === 'text' && !hit.locked) {
    startEdit(hit.id);
    return;
  }
  if (hit && isEmptySlot(hit) && !hit.locked) {
    select(hit.id);
    viewEvents.emit('fill-slot', hit);
    return;
  }
  if (hit) {
    // The first double-click on a group goes into it.
    if (hit.group && insideGroup(doc.layers, doc.selectedIds) !== hit.group) { select(hit.id); return; }
    viewEvents.emit('dblclick-layer', hit);
    return;
  }
  if (inPicture(p)) viewEvents.emit('dblclick-empty', p);
}

function onWheel(e) {
  if (!doc.open) return;
  e.preventDefault();
  const s = screenPoint(e);
  if (e.shiftKey && !e.ctrlKey) {
    v.panX -= e.deltaY || e.deltaX;
    changedView();
    return;
  }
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
  v.crop = { x: m, y: m, w: doc.width - 2 * m, h: doc.height - 2 * m, ratio: null, name: 'free' };
  if (tool() !== 'crop') setTool('crop');
  viewEvents.emit('crop', true);
  requestRender();
}

function cancelCrop() {
  if (!v.crop) return;
  v.crop = null;
  if (v.drag?.type?.startsWith('crop')) v.drag = null;
  if (tool() === 'crop') setTool('select');
  viewEvents.emit('crop', false);
  requestRender();
}

// Fixed shapes; "card" and "a4" turn with the frame.
const RATIOS = { 1: 1, '3:4': 3 / 4, '4:3': 4 / 3, '16:9': 16 / 9, '9:16': 9 / 16, '2:3': 2 / 3, '3:2': 3 / 2 };
const TURNING = { card: 85.6 / 54, a4: 297 / 210 };

function setCropRatio(name) {
  const c = v.crop;
  if (!c) return;
  c.name = name;
  let ratio = RATIOS[name];
  if (!ratio && TURNING[name]) ratio = c.w >= c.h ? TURNING[name] : 1 / TURNING[name];
  if (!ratio) {
    c.ratio = null;
  } else {
    c.ratio = ratio;
    // The biggest frame of that shape that fits, around the current centre.
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
    let w = doc.width, h = w / ratio;
    if (h > doc.height) { h = doc.height; w = h * ratio; }
    c.w = w; c.h = h;
    c.x = clamp(cx - w / 2, 0, doc.width - w);
    c.y = clamp(cy - h / 2, 0, doc.height - h);
  }
  viewEvents.emit('crop', true);
  requestRender();
}

/** Set the frame from numbers (the crop panel). */
function setCropRect(r) {
  const c = v.crop;
  if (!c) return;
  const w = clamp(Math.round(r.w ?? c.w), 1, doc.width), h = clamp(Math.round(r.h ?? c.h), 1, doc.height);
  c.w = w; c.h = h;
  c.x = clamp(r.x ?? c.x, 0, doc.width - w);
  c.y = clamp(r.y ?? c.y, 0, doc.height - h);
  if (r.w !== undefined || r.h !== undefined) { c.ratio = null; c.name = 'free'; }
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
  viewEvents.emit('crop-size', c);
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

export { settings as toolSettings };
