// The open document: one base picture and the layers on top of it.
//
// Every layer is described by its centre (cx, cy), its rotation (rot, in
// degrees) and, for pictures, its size (w, h) - all in pixels of the base
// picture. Text layers take their size from the text itself (see
// geometry.textMetrics), so resizing text means changing its font size.
//
// Changes are made directly on doc.layers; commit(label) then records a step
// in the undo history. Listeners are told through `events`:
//   open     a new picture was opened (or closed)
//   change   anything visible changed - redraw
//   select   the selected layer changed
//   history  undo/redo/dirty state changed
//   restore  layers were replaced by undo/redo

import { emitter, uid } from '../util.js';

export const events = emitter();

export const doc = {
  open: false,
  path: '',      // the file the base picture came from ('' when pasted)
  name: '',
  mod: 0,
  base: null,    // HTMLImageElement or HTMLCanvasElement
  width: 0,
  height: 0,
  layers: [],
  selectedId: null,
  editingId: null, // the text layer being typed into (drawn by the textarea)
  history: [],
  index: -1,
  savedIndex: -1,
};

const MAX_HISTORY = 150;
const clone = (o) => JSON.parse(JSON.stringify(o));

function snapshot(label) {
  return { label, layers: clone(doc.layers), base: doc.base, width: doc.width, height: doc.height };
}

export function openDoc({ base, width, height, path = '', name = '', mod = 0 }) {
  Object.assign(doc, {
    open: true, base, width, height, path, name, mod,
    layers: [], selectedId: null, editingId: null,
  });
  doc.history = [snapshot('open')];
  doc.index = 0;
  doc.savedIndex = 0;
  events.emit('open');
  events.emit('select');
  events.emit('history');
  events.emit('change');
}

export const getLayer = (id) => doc.layers.find((l) => l.id === id) || null;
export const selected = () => getLayer(doc.selectedId);

export function select(id) {
  if (doc.selectedId === id) return;
  doc.selectedId = id;
  events.emit('select');
  events.emit('change');
}

/** Add a layer and select it. With commit false the caller commits later. */
export function addLayer(layer, { label = 'add', commit: record = true } = {}) {
  layer.id ||= uid();
  doc.layers.push(layer);
  doc.selectedId = layer.id;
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
  if (doc.selectedId === id) doc.selectedId = null;
  if (record) commit('remove');
  events.emit('select');
  events.emit('change');
}

export function duplicateLayer(id) {
  const l = getLayer(id);
  if (!l) return null;
  const copy = { ...clone(l), id: uid(), cx: l.cx + 20, cy: l.cy + 20 };
  return addLayer(copy, { label: 'duplicate' });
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

/** Record the current state as one undo step. */
export function commit(label = 'edit') {
  if (!doc.open) return;
  doc.history = doc.history.slice(0, doc.index + 1);
  doc.history.push(snapshot(label));
  if (doc.history.length > MAX_HISTORY) {
    doc.history.shift();
    doc.savedIndex--;
  }
  doc.index = doc.history.length - 1;
  events.emit('history');
  events.emit('change');
}

function restore(i) {
  const s = doc.history[i];
  doc.layers = clone(s.layers);
  const baseChanged = doc.base !== s.base;
  doc.base = s.base;
  doc.width = s.width;
  doc.height = s.height;
  doc.index = i;
  if (!getLayer(doc.selectedId)) doc.selectedId = null;
  events.emit('restore', { baseChanged });
  events.emit('select');
  events.emit('history');
  events.emit('change');
}

export const canUndo = () => doc.open && doc.index > 0;
export const canRedo = () => doc.open && doc.index < doc.history.length - 1;
export function undo() { if (canUndo()) restore(doc.index - 1); }
export function redo() { if (canRedo()) restore(doc.index + 1); }

export const isDirty = () => doc.open && doc.index !== doc.savedIndex;

export function markSaved() {
  doc.savedIndex = doc.index;
  events.emit('history');
}

/** Replace the base picture (crop, rotate); mapLayer moves each layer along. */
export function setBase(base, width, height, mapLayer, label) {
  doc.base = base;
  doc.width = width;
  doc.height = height;
  doc.layers.forEach(mapLayer);
  commit(label);
  events.emit('restore', { baseChanged: true });
}
