// What the panels, the keyboard and the canvas do to the selected layers,
// one or many. Each is one undo step. The arithmetic is in arrange.js.
//
// A unit (a layer, or a group) with a locked layer in it stays where it is,
// but others can still be lined up with it. Watermarks have no place of
// their own on the picture, so they are never moved or grouped.

import { doc, events, selection, selectMany, commit, translateLayer, nextNumber } from './doc.js';
import { bounds } from './geometry.js';
import { alignMoves, distributeMoves, gather, insideGroup, place, renew, reorder, settled, unitsOf, union, withGroups } from './arrange.js';
import { uid } from '../util.js';

export const boxOf = (l) => bounds(l, doc.width, doc.height);
const page = () => ({ minX: 0, minY: 0, maxX: doc.width, maxY: doc.height });

const units = () => unitsOf(doc.layers.filter((l) => l.type !== 'watermark'), doc.selectedIds);
const isFree = (unit) => !unit.some((l) => l.locked);
const unitBox = (unit) => {
  const seen = unit.filter((l) => !l.hidden);
  return union((seen.length ? seen : unit).map(boxOf));
};

/** The selected layers that can be moved. */
export const movable = () => units().filter(isFree).flat();

/** The box around them; null when nothing of them shows. */
export const movableBox = () => union(movable().filter((l) => !l.hidden).map(boxOf));

/** What the selection allows, for buttons. */
export function abilities() {
  const all = units();
  const free = all.filter(isFree).length;
  return {
    units: all.length,
    align: free > 0,
    distribute: free > 2,
    group: all.length > 1 && !insideGroup(doc.layers, doc.selectedIds),
    ungroup: selection().some((l) => l.group),
  };
}

function changed(label) {
  commit(label);
  doc.selectedIds = settled(doc.layers, doc.selectedIds);
  events.emit('select', { keepPanel: true });
}

function moveUnits(list, moves, label) {
  let any = false;
  list.forEach((unit, i) => {
    const { dx, dy } = moves[i];
    if (!isFree(unit) || Math.hypot(dx, dy) < 0.01) return;
    any = true;
    for (const l of unit) translateLayer(l, dx, dy);
  });
  if (any) changed(label);
}

/** Line up with each other, or with the picture (toPage, or when there is only one). */
export function align(kind, { toPage = false } = {}) {
  const list = units();
  if (!list.length) return;
  const boxes = list.map(unitBox);
  moveUnits(list, alignMoves(boxes, kind, toPage || list.length < 2 ? page() : union(boxes)), 'align');
}

/** Equal gaps along 'x' or 'y'. */
export function distribute(axis) {
  const list = units().filter(isFree);
  moveUnits(list, distributeMoves(list.map(unitBox), axis), 'distribute');
}

export function group() {
  if (!abilities().group) return;
  const ids = units().flat().map((l) => l.id);
  const id = uid();
  doc.layers = gather(doc.layers, ids);
  for (const l of doc.layers) if (ids.includes(l.id)) l.group = id;
  doc.selectedIds = ids;
  changed('group');
}

export function ungroup() {
  const groups = new Set(selection().map((l) => l.group).filter(Boolean));
  if (!groups.size) return;
  for (const l of doc.layers) if (groups.has(l.group)) delete l.group;
  changed('ungroup');
}

export function remove(ids = doc.selectedIds) {
  if (!ids.length) return;
  doc.layers = doc.layers.filter((l) => !ids.includes(l.id));
  for (const l of doc.layers) if (ids.includes(l.connect)) l.connect = null;
  doc.selectedIds = doc.selectedIds.filter((id) => !ids.includes(id));
  changed('remove');
}

export function duplicate() {
  const copies = renew(structuredClone(selection()), uid, doc.layers);
  if (!copies.length) return;
  for (const l of copies) {
    if (l.number) l.number = nextNumber();
    if (l.type !== 'watermark') translateLayer(l, 20, 20);
    doc.layers.push(l);
  }
  doc.selectedIds = copies.map((l) => l.id);
  changed('duplicate');
}

function setOrder(arrange) {
  const groups = doc.layers.map((l) => l.group);
  const layers = arrange();
  if (layers.every((l, i) => l === doc.layers[i] && l.group === groups[i])) return;
  doc.layers = layers;
  changed('order');
}

/** where: up | down | top | bottom */
export function order(where) {
  if (doc.selectedIds.length) setOrder(() => reorder(doc.layers, doc.selectedIds, where));
}

/** Layers dragged in the list: see place() in arrange.js. */
export function drop(ids, targetId, side, join) { setOrder(() => place(doc.layers, ids, targetId, side, join)); }

/** Set locked or hidden on layers: on, unless all of them have it. */
export function toggleFlag(layers, flag) {
  if (!layers.length) return;
  const on = !layers.every((l) => l[flag]);
  for (const l of layers) l[flag] = on;
  if (flag === 'hidden' && on && selection().every((l) => l.hidden)) doc.selectedIds = [];
  changed(flag === 'locked' ? 'lock' : on ? 'hide' : 'show');
}

export function selectAll() {
  selectMany(withGroups(doc.layers, doc.layers.filter((l) => !l.hidden && !l.locked && l.type !== 'watermark').map((l) => l.id)));
}

/** Esc: from a layer inside a group to the group, then to nothing. */
export function stepOut() {
  selectMany(insideGroup(doc.layers, doc.selectedIds) ? withGroups(doc.layers, doc.selectedIds) : []);
}

let nudgeTimer = 0;
/** Arrow keys: a run of them is one undo step. */
export function nudge(dx, dy) {
  const list = movable();
  if (!list.length) return;
  for (const l of list) translateLayer(l, dx, dy);
  events.emit('change');
  clearTimeout(nudgeTimer);
  nudgeTimer = setTimeout(() => commit('nudge'), 500);
}
