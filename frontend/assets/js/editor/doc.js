// The open document: one base picture, its develop settings (doc.dev, see
// develop.js) and the layers on top of it.
//
// Box layers (text, image, shape, note, path) are described by their centre
// (cx, cy), rotation (rot, degrees) and size (w, h) in pixels of the base
// picture; text takes its size from the text itself. Lines have two end
// points (x1, y1, x2, y2). Watermarks are placed relative to the picture.
//
// Changes are made directly on doc; commit(label) then records an undo step.
// Listeners are told through `events`:
//   open     a new picture was opened (or closed)
//   change   anything visible changed - redraw
//   dev      the develop settings changed
//   select   the selected layer changed
//   history  undo/redo/dirty state changed
//   restore  the state was replaced by undo/redo/history

import { emitter, uid } from '../util.js';
import { defaultDev } from './pixels.js';

export const events = emitter();

export const doc = {
  open: false,
  path: '',      // the file the base picture came from ('' when pasted)
  name: '',
  mod: 0,
  type: '',      // file type of the original (jpg, png...)
  project: '',   // the work file (.pixmark) this is saved in
  isProject: false, // a design or work file: saving means the work file
  dpi: 0,        // pixels to the inch when it has a real size, else 0
  base: null,    // HTMLImageElement or HTMLCanvasElement
  baseId: 0,     // changes whenever base does (cache key)
  width: 0,
  height: 0,
  dev: defaultDev(),
  layers: [],
  selectedId: null,
  editingId: null, // the text layer being typed into (drawn by the textarea)
  history: [],
  index: -1,
  savedIndex: -1,
};

const MAX_HISTORY = 150;
const clone = (o) => JSON.parse(JSON.stringify(o));
let baseSeq = 0;

function snapshot(label) {
  return {
    label, time: Date.now(),
    layers: clone(doc.layers), dev: clone(doc.dev),
    base: doc.base, baseId: doc.baseId, width: doc.width, height: doc.height, dpi: doc.dpi,
  };
}

export function openDoc({
  base, width, height, path = '', name = '', mod = 0, type = '',
  project = '', isProject = false, dpi = 0, dev = defaultDev(), layers = [],
}) {
  Object.assign(doc, {
    open: true, base, baseId: ++baseSeq, width, height, path, name, mod, type,
    project, isProject, dpi, dev, layers, selectedId: null, editingId: null,
  });
  doc.history = [snapshot('open')];
  doc.index = 0;
  doc.savedIndex = 0;
  events.emit('open');
  events.emit('dev');
  events.emit('select');
  events.emit('history');
  events.emit('change');
}

/** Forget the picture (after "close"). */
export function closeDoc() {
  Object.assign(doc, {
    open: false, path: '', name: '', project: '', isProject: false, dpi: 0, base: null, width: 0, height: 0,
    dev: defaultDev(), layers: [], selectedId: null, editingId: null, history: [], index: -1, savedIndex: -1,
  });
  events.emit('open');
  events.emit('select');
  events.emit('history');
  events.emit('change');
}

/** The file on disk the open picture belongs to: exports go beside it. */
export const docFile = () => doc.path || doc.project;

export const getLayer = (id) => doc.layers.find((l) => l.id === id) || null;
export const selected = () => getLayer(doc.selectedId);

export function select(id) {
  if (doc.selectedId === id) return;
  doc.selectedId = id;
  events.emit('select');
  events.emit('change');
}

/** Add a layer and select it. With commit false the caller commits later. */
export function addLayer(layer, { label = 'add', commit: record = true, select: pick = true } = {}) {
  layer.id ||= uid();
  doc.layers.push(layer);
  if (pick) doc.selectedId = layer.id;
  if (record) commit(label);
  events.emit('select');
  events.emit('change');
  return layer;
}

/** Change a layer without recording history (live editing); commit afterwards. */
export function patchLayer(id, patch) {
  const l = getLayer(id);
  if (!l) return null;
  Object.assign(l, patch);
  events.emit('change', l);
  return l;
}

export function removeLayer(id, { record = true } = {}) {
  const before = doc.layers.length;
  doc.layers = doc.layers.filter((l) => l.id !== id);
  if (doc.layers.length === before) return;
  for (const l of doc.layers) if (l.connect === id) l.connect = null;
  if (doc.selectedId === id) doc.selectedId = null;
  if (record) commit('remove');
  events.emit('select');
  events.emit('change');
}

/** Move a layer by dx, dy, whatever its shape. */
export function translateLayer(l, dx, dy) {
  if (l.type === 'line') { l.x1 += dx; l.y1 += dy; l.x2 += dx; l.y2 += dy; } else { l.cx += dx; l.cy += dy; }
}

export function duplicateLayer(id) {
  const l = getLayer(id);
  if (!l) return null;
  const copy = { ...clone(l), id: uid() };
  if (copy.number) copy.number = nextNumber();
  translateLayer(copy, 20, 20);
  return addLayer(copy, { label: 'duplicate' });
}

/** The next number for numbered shapes and arrows. */
export function nextNumber() {
  return doc.layers.reduce((n, l) => Math.max(n, l.number || 0), 0) + 1;
}

/** where: up | down | top | bottom */
export function moveLayer(id, where) {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) return;
  const [l] = doc.layers.splice(i, 1);
  const j = { up: Math.min(doc.layers.length, i + 1), down: Math.max(0, i - 1), top: doc.layers.length, bottom: 0 }[where];
  doc.layers.splice(j, 0, l);
  if (j !== i) commit('order');
  events.emit('change');
}

/** Put a layer at position `to` of the list (0 = bottom). */
export function reorderLayer(id, to) {
  const i = doc.layers.findIndex((l) => l.id === id);
  if (i < 0) return;
  const [l] = doc.layers.splice(i, 1);
  doc.layers.splice(Math.max(0, Math.min(doc.layers.length, to)), 0, l);
  if (to !== i) commit('order');
  events.emit('change');
}

// ── develop settings ───────────────────────────────────────────────────────

/** Change the develop settings live; commit when the gesture ends. */
export function setDev(change) {
  change(doc.dev);
  events.emit('dev');
  events.emit('change');
}

// ── history ────────────────────────────────────────────────────────────────

/** Record the current state as one undo step. */
export function commit(label = 'edit') {
  if (!doc.open) return;
  // Editing after Undo discards the redo branch, including any save on it.
  if (doc.savedIndex > doc.index) doc.savedIndex = -1;
  doc.history = doc.history.slice(0, doc.index + 1);
  doc.history.push(snapshot(label));
  if (doc.history.length > MAX_HISTORY) {
    doc.history.shift();
    if (doc.savedIndex >= 0) doc.savedIndex--;
  }
  doc.index = doc.history.length - 1;
  events.emit('history');
  events.emit('change');
}

function restore(i) {
  const s = doc.history[i];
  if (!s) return;
  const baseChanged = doc.base !== s.base;
  doc.layers = clone(s.layers);
  doc.dev = clone(s.dev);
  doc.base = s.base;
  doc.baseId = s.baseId;
  doc.width = s.width;
  doc.height = s.height;
  doc.dpi = s.dpi;
  doc.index = i;
  if (!getLayer(doc.selectedId)) doc.selectedId = null;
  events.emit('restore', { baseChanged });
  events.emit('dev');
  events.emit('select');
  events.emit('history');
  events.emit('change');
}

export const canUndo = () => doc.open && doc.index > 0;
export const canRedo = () => doc.open && doc.index < doc.history.length - 1;
export function undo() { if (canUndo()) restore(doc.index - 1); }
export function redo() { if (canRedo()) restore(doc.index + 1); }
export function jumpTo(i) { if (doc.open && i >= 0 && i < doc.history.length && i !== doc.index) restore(i); }

/** Back to the picture as it was opened (undoable). */
export function resetAll() {
  if (!doc.open || doc.index === 0) return;
  const first = doc.history[0];
  doc.layers = clone(first.layers);
  doc.dev = clone(first.dev);
  const baseChanged = doc.base !== first.base;
  doc.base = first.base;
  doc.baseId = first.baseId;
  doc.width = first.width;
  doc.height = first.height;
  doc.dpi = first.dpi;
  doc.selectedId = null;
  commit('reset');
  events.emit('restore', { baseChanged });
  events.emit('dev');
  events.emit('select');
}

/** Keep only the current state in the history. */
export function clearHistory() {
  if (!doc.open) return;
  const dirty = isDirty();
  doc.history = [snapshot(doc.history[doc.index]?.label || 'open')];
  doc.index = 0;
  doc.savedIndex = dirty ? -1 : 0;
  events.emit('history');
}

export const isDirty = () => doc.open && doc.index !== doc.savedIndex;

export function markSaved() {
  doc.savedIndex = doc.index;
  events.emit('history');
}

/** Replace the base picture (crop, rotate, resize); mapLayer moves each layer along. */
export function setBase(base, width, height, mapLayer, label) {
  doc.base = base;
  doc.baseId = ++baseSeq;
  doc.width = width;
  doc.height = height;
  doc.layers.forEach(mapLayer);
  commit(label);
  events.emit('restore', { baseChanged: true });
  events.emit('dev');
}
