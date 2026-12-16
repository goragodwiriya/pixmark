// The tool in hand and the settings each tool starts new things with.
//
//   select   pick, move, resize, rotate (the default)
//   text     click to type a new text
//   shape    drag out a shape            (back to select afterwards)
//   line     drag out a line or arrow    (back to select afterwards)
//   note     drag out an annotation      (back to select afterwards)
//   draw     freehand strokes            (stays until changed)
//   erase    rub out freehand strokes    (stays until changed)
//   picker   click to take a colour
//   crop     the crop frame (handled by the view)
//
// Settings are remembered between sessions, so the next arrow looks like the
// last one.

import { emitter } from '../util.js';
import { doc, nextNumber } from './doc.js';

export const toolEvents = emitter(); // tool, settings

const KEY = 'img-editor.tools';

const DEFAULTS = {
  shape: {
    kind: 'rect', fill: '#e53935', fillOn: false, stroke: '#e53935', strokeWidth: 6, dash: 'solid',
    radius: 0, sides: 5, inner: 45, thickness: 14, opacity: 1, numbered: false, numberFont: 'Sarabun', strength: 50,
  },
  line: {
    color: '#e53935', width: 6, dash: 'solid', startCap: 'none', endCap: 'arrow', opacity: 1,
    numbered: false, numberFont: 'Sarabun', showLength: false, unit: 'px', unitScale: 1,
  },
  note: { shape: 'rect', purpose: 'highlight', style: 'solid', fill: 'soft', width: 4, label: '', opacity: 1 },
  draw: { tool: 'brush', color: '#e53935', size: 8, opacity: 1, hardness: 80, eraser: 24 },
  watermark: {
    mode: 'text', text: '© สำเนา', font: 'Sarabun', color: '#ffffff', outline: true, position: 'br',
    scale: 100, opacity: 0.5, rot: 0, margin: 3, gap: 60,
  },
};

const clone = (o) => JSON.parse(JSON.stringify(o));

function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* reset */ }
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = { ...clone(DEFAULTS[k]), ...(saved[k] || {}) };
  return out;
}

export const settings = load();
let current = 'select';

export const tool = () => current;

export function setTool(name) {
  if (name === current) return;
  current = name;
  toolEvents.emit('tool', name);
}

/** Change a tool's settings (and remember them). */
export function setSetting(group, key, value) {
  settings[group][key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* full */ }
  toolEvents.emit('settings', group, key);
}

export function resetSettings(group) {
  settings[group] = clone(DEFAULTS[group]);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* full */ }
  toolEvents.emit('settings', group);
}

/** A stroke width that looks the same on small and big pictures. */
const unit = () => Math.max(1, Math.min(doc.width, doc.height) / 900);

// ── new things ─────────────────────────────────────────────────────────────

export function newShape(box, kind) {
  const s = settings.shape;
  const k = kind || s.kind;
  const l = {
    type: 'shape', kind: k, cx: box.cx, cy: box.cy, w: box.w, h: box.h, rot: 0,
    fill: s.fill, fillOn: s.fillOn, stroke: s.stroke, strokeWidth: Math.round(s.strokeWidth * unit() * 10) / 10,
    dash: s.dash, radius: s.radius, sides: s.sides, inner: s.inner, thickness: s.thickness,
    opacity: s.opacity, strength: s.strength,
  };
  if (k === 'check' || k === 'cross') l.fillOn = true;
  if (k === 'pixelate' || k === 'blur') l.strokeWidth = 0;
  if (s.numbered && !['pixelate', 'blur'].includes(k)) {
    l.number = nextNumber();
    l.numberFont = s.numberFont;
  }
  return l;
}

export function newLine(x1, y1, x2, y2) {
  const s = settings.line;
  const l = {
    type: 'line', x1, y1, x2, y2,
    color: s.color, width: Math.round(s.width * unit() * 10) / 10, dash: s.dash,
    startCap: s.startCap, endCap: s.endCap, opacity: s.opacity,
    showLength: s.showLength, unit: s.unit, unitScale: s.unitScale,
  };
  if (s.numbered) {
    l.number = nextNumber();
    l.numberFont = s.numberFont;
  }
  return l;
}

export function newNote(box) {
  const s = settings.note;
  return {
    type: 'note', shape: s.shape, purpose: s.purpose, style: s.style, fill: s.fill,
    width: Math.round(s.width * unit() * 10) / 10, label: s.label, opacity: s.opacity,
    cx: box.cx, cy: box.cy, w: box.w, h: box.h, rot: 0, connect: null,
  };
}

/** Settings of a freehand stroke, in picture pixels. */
export function strokeSettings() {
  const s = settings.draw;
  const k = unit();
  return {
    tool: s.tool, color: s.color, size: Math.max(1, Math.round(s.size * k * 10) / 10),
    opacity: s.tool === 'highlighter' ? Math.min(s.opacity, 0.45) : s.tool === 'marker' ? Math.min(s.opacity, 0.8) : s.opacity,
    hardness: s.tool === 'pencil' ? 100 : s.hardness,
  };
}

export const eraserSize = () => Math.max(2, settings.draw.eraser * unit());

export function newWatermark() {
  const s = settings.watermark;
  return { type: 'watermark', ...clone(s), name: '' };
}
