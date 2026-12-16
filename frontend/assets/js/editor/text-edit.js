// Typing straight onto the picture. A textarea is laid exactly over the text
// layer - same font, size, line height and rotation, scaled with the zoom -
// while the canvas leaves that layer out, so what you type sits where the
// text will be drawn.

import { doc, getLayer, commit, removeLayer, events } from './doc.js';
import { textMetrics, setText } from './geometry.js';
import { fontStack } from '../fonts.js';
import { view } from './view.js';

let area = null;
let editing = null; // { id, isNew, before }

export const isEditing = () => !!editing;

export function initTextEditor(textarea) {
  area = textarea;
  area.addEventListener('input', onInput);
  area.addEventListener('blur', () => commitEdit());
  area.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      commitEdit();
      view.render();
    }
  });
  area.addEventListener('pointerdown', (e) => e.stopPropagation());
  events.on('restore', () => { if (editing && !getLayer(editing.id)) cancel(); });
  events.on('open', cancel);
}

/** isNew: the layer was just added and is not in the history yet. */
export function startEdit(id, { isNew = false, selectAll = false } = {}) {
  const l = getLayer(id);
  if (!l || l.type !== 'text') return;
  if (editing) commitEdit();
  editing = { id, isNew, before: l.text };
  doc.editingId = id;
  doc.selectedId = id;
  events.emit('select');
  area.value = l.text;
  area.hidden = false;
  positionEditor();
  view.render();
  requestAnimationFrame(() => {
    area.focus({ preventScroll: true });
    if (selectAll) area.select();
    else area.setSelectionRange(area.value.length, area.value.length);
  });
}

function onInput() {
  const l = editing && getLayer(editing.id);
  if (!l) return;
  setText(l, area.value);
  positionEditor();
  events.emit('change', l);
}

/** Keep the textarea on top of its layer (after zoom, pan, typing, font change). */
export function positionEditor() {
  if (!editing || !area) return;
  const l = getLayer(editing.id);
  if (!l) return;
  const m = textMetrics(l);
  const w = m.textW + m.padX * 2;
  const h = m.textH + m.padY * 2;
  const c = view.toScreen(l.cx, l.cy);
  Object.assign(area.style, {
    width: `${Math.ceil(w) + 2}px`,
    height: `${Math.ceil(h)}px`,
    font: m.font,
    lineHeight: `${m.lineH}px`,
    padding: `${m.padY}px ${m.padX}px`,
    color: l.color || '#000',
    textAlign: l.align || 'left',
    opacity: String(l.opacity ?? 1),
    fontFamily: fontStack(l.font),
    transform: `translate(${c.x}px, ${c.y}px) rotate(${l.rot || 0}deg) scale(${view.zoom}) translate(${-(Math.ceil(w) + 2) / 2}px, ${-h / 2}px)`,
  });
  area.scrollLeft = 0;
  area.scrollTop = 0;
}

export function commitEdit() {
  if (!editing) return;
  const { id, isNew, before } = editing;
  editing = null;
  doc.editingId = null;
  area.hidden = true;
  const l = getLayer(id);
  if (!l) return;
  if (!l.text.trim()) {
    // An empty text box is not worth keeping.
    removeLayer(id, { record: !isNew });
  } else if (isNew) {
    commit('add text');
  } else if (l.text !== before) {
    commit('text');
  } else {
    events.emit('change');
  }
  events.emit('select');
}

function cancel() {
  if (!editing) return;
  editing = null;
  doc.editingId = null;
  if (area) area.hidden = true;
}
