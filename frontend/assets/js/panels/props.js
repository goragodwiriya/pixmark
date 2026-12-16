// The right-hand panel: properties of the selected layer, or - with nothing
// selected - the picture and its list of layers.

import { call } from '../api.js';
import { t } from '../i18n.js';
import { $, icon, toastError } from '../ui.js';
import { escapeHtml, formatBytes, thaiDate, debounce, clamp } from '../util.js';
import { BUNDLED, systemFonts, ensureFont, fontEvents } from '../fonts.js';
import { doc, events, selected, select, patchLayer, commit, removeLayer, duplicateLayer, moveLayer } from '../editor/doc.js';
import { setText, normaliseAngle } from '../editor/geometry.js';
import { rememberTextStyle, resetImageRatio } from '../editor/actions.js';
import { positionEditor, isEditing } from '../editor/text-edit.js';
import { openSignatureDialog } from '../dialogs/signature.js';

let root = null;
let shownId = undefined; // the layer whose controls are on screen
let fileInfo = null;

const COLORS = ['#000000', '#1b3a8c', '#0b5fff', '#c62828', '#2e7d32', '#ffffff'];

export function initProps(el) {
  root = el;
  events.on('select', () => render());
  events.on('open', () => { fileInfo = null; render(true); loadFileInfo(); });
  events.on('history', () => sync());
  events.on('change', () => sync());
  events.on('restore', () => render(true));
  fontEvents.on('ready', () => { if (selected()?.type === 'text') render(true); });
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('click', onClick);
  render(true);
}

async function loadFileInfo() {
  if (!doc.path) return;
  try {
    const [info] = await call('lib.files', { paths: [doc.path] });
    fileInfo = info;
    if (!selected()) render(true);
  } catch { /* shown without size */ }
}

function render(force = false) {
  const l = selected();
  const id = l ? l.id : null;
  if (!force && id === shownId) return sync();
  shownId = id;
  if (!doc.open) {
    root.innerHTML = `<div class="panel"><h3>${icon('image')}${escapeHtml(t('props.picture'))}</h3><p class="hint">${escapeHtml(t('props.nothing_open'))}</p></div>`;
    return;
  }
  root.innerHTML = !l ? docPanel() : l.type === 'text' ? textPanel(l) : imagePanel(l);
  sync();
}

// ── panels ─────────────────────────────────────────────────────────────────

function docPanel() {
  const layers = [...doc.layers].reverse();
  return `
  <div class="panel">
    <h3>${icon('image')}${escapeHtml(t('props.picture'))}</h3>
    <div class="kv">
      <span>${escapeHtml(t('props.file'))}</span>
      <span>${doc.path ? `<span class="path-link" data-act="reveal-doc" title="${escapeHtml(doc.path)}">${escapeHtml(doc.name)}</span>` : escapeHtml(doc.name || t('props.unsaved'))}</span>
      <span>${escapeHtml(t('props.size'))}</span><span>${doc.width} × ${doc.height} px</span>
      ${fileInfo?.size ? `<span>${escapeHtml(t('props.bytes'))}</span><span>${formatBytes(fileInfo.size)}</span>` : ''}
    </div>
    <p class="hint">${escapeHtml(t('props.doc_hint'))}</p>
  </div>
  <div class="panel">
    <h3>${icon('layers')}${escapeHtml(t('props.layers'))} <span class="spacer"></span><span class="hint">${layers.length || ''}</span></h3>
    ${layers.length ? `<div class="layers">${layers.map((l) => `
      <div class="layer-item" data-select="${l.id}">
        ${icon(l.type === 'text' ? 'text' : 'image', 'icon-sm')}
        <span class="name">${escapeHtml(layerName(l))}</span>
        <button class="icon-btn small" data-act="delete" data-id="${l.id}" title="${escapeHtml(t('props.delete'))}">${icon('trash', 'icon-sm')}</button>
      </div>`).join('')}</div>` : `<p class="hint">${escapeHtml(t('props.no_layers'))}</p>`}
  </div>`;
}

export function layerName(l) {
  if (l.type === 'text') return (l.text || '').split('\n')[0].slice(0, 40) || t('layer.text');
  return l.name || t('layer.image');
}

function fontOptions(current) {
  const opt = (f, label) => `<option value="${escapeHtml(f)}" ${f === current ? 'selected' : ''} style="font-family:'${escapeHtml(f)}'">${escapeHtml(label)}</option>`;
  const sys = systemFonts.filter((f) => !BUNDLED.some((b) => b.family === f));
  const known = BUNDLED.some((b) => b.family === current) || sys.includes(current);
  return `<optgroup label="${escapeHtml(t('font.bundled'))}">${BUNDLED.map((f) => opt(f.family, f.label)).join('')}</optgroup>
    ${sys.length ? `<optgroup label="${escapeHtml(t('font.system'))}">${sys.map((f) => opt(f, f)).join('')}</optgroup>` : ''}
    ${known ? '' : opt(current, current)}`;
}

function swatches(prop) {
  return `<div class="swatches">${COLORS.map((c) => `<button class="swatch" data-swatch="${prop}" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div>`;
}

function commonFooter(l) {
  return `
  <div class="panel">
    <div class="row"><label>${escapeHtml(t('props.opacity'))}</label><input class="grow" type="range" min="0" max="100" data-prop="opacity" data-scale="100"><span class="unit" data-out="opacity"></span></div>
    <div class="row"><label>${escapeHtml(t('props.rotation'))}</label><input class="num" type="number" step="1" data-prop="rot"><span class="unit">°</span>
      <button class="icon-btn small" data-act="rot0" title="${escapeHtml(t('props.straighten'))}">${icon('refresh', 'icon-sm')}</button></div>
    <div class="btn-row">
      <button class="btn small" data-act="up" title="${escapeHtml(t('props.up'))}">${icon('up', 'icon-sm')}</button>
      <button class="btn small" data-act="down" title="${escapeHtml(t('props.down'))}">${icon('down', 'icon-sm')}</button>
      <button class="btn small" data-act="duplicate" title="${escapeHtml(t('props.duplicate'))} (Ctrl+D)">${icon('duplicate', 'icon-sm')}</button>
      <button class="btn small danger" data-act="delete" data-id="${l.id}" title="${escapeHtml(t('props.delete'))} (Del)">${icon('trash', 'icon-sm')}</button>
    </div>
  </div>
  <div class="panel"><button class="btn small block" data-act="deselect">${escapeHtml(t('props.done'))}</button></div>`;
}

function textPanel(l) {
  return `
  <div class="panel">
    <h3>${icon('text')}${escapeHtml(t('props.text'))}</h3>
    <div class="row stack">
      <textarea class="field" rows="3" data-prop="text" spellcheck="false"></textarea>
      <div class="btn-row">
        <button class="btn small" data-insert="long">${icon('calendar', 'icon-sm')}${escapeHtml(thaiDate('long'))}</button>
        <button class="btn small" data-insert="num">${escapeHtml(thaiDate('num'))}</button>
      </div>
    </div>
    <div class="row"><label>${escapeHtml(t('props.font'))}</label><select class="grow" data-prop="font">${fontOptions(l.font)}</select></div>
    <div class="row"><label>${escapeHtml(t('props.font_size'))}</label><input class="num" type="number" min="4" max="2000" step="1" data-prop="size"><span class="unit">px</span>
      <div class="seg">
        <button data-toggle="bold" title="${escapeHtml(t('props.bold'))}"><b>B</b></button>
        <button data-toggle="italic" title="${escapeHtml(t('props.italic'))}"><i>I</i></button>
      </div></div>
    <div class="row"><label>${escapeHtml(t('props.align'))}</label>
      <div class="seg">
        <button data-align="left">${escapeHtml(t('props.left'))}</button>
        <button data-align="center">${escapeHtml(t('props.center'))}</button>
        <button data-align="right">${escapeHtml(t('props.right'))}</button>
      </div></div>
    <div class="row"><label>${escapeHtml(t('props.color'))}</label><input type="color" data-prop="color">${swatches('color')}</div>
  </div>
  <div class="panel">
    <h3>${escapeHtml(t('props.decor'))}</h3>
    <div class="row"><label>${escapeHtml(t('props.outline'))}</label><input class="num" type="number" min="0" max="200" step="1" data-prop="stroke"><span class="unit">px</span><input type="color" data-prop="strokeColor"></div>
    <label class="row"><input type="checkbox" data-prop="band"><span>${escapeHtml(t('props.band'))}</span></label>
    <p class="hint">${escapeHtml(t('props.band_hint'))}</p>
  </div>
  ${commonFooter(l)}`;
}

function imagePanel(l) {
  return `
  <div class="panel">
    <h3>${icon('image')}${escapeHtml(t('props.image'))}</h3>
    <div class="kv">
      <span>${escapeHtml(t('props.file'))}</span>
      <span>${l.src.startsWith('data:') ? escapeHtml(l.name || t('layer.pasted')) : `<span class="path-link" data-act="reveal" title="${escapeHtml(l.src)}">${escapeHtml(l.name)}</span>`}</span>
    </div>
    <div class="row"><label>${escapeHtml(t('props.width'))}</label><input class="num" type="number" min="1" step="1" data-prop="w"><span class="unit">×</span><input class="num" type="number" min="1" step="1" data-prop="h"></div>
    <div class="row"><label>${escapeHtml(t('props.blend'))}</label>
      <select class="grow" data-prop="blend">
        <option value="normal">${escapeHtml(t('blend.normal'))}</option>
        <option value="multiply">${escapeHtml(t('blend.multiply'))}</option>
        <option value="darken">${escapeHtml(t('blend.darken'))}</option>
      </select></div>
    <p class="hint">${escapeHtml(t('props.blend_hint'))}</p>
    <div class="btn-row">
      <button class="btn small" data-act="flip">${icon('flip', 'icon-sm')}${escapeHtml(t('props.flip'))}</button>
      <button class="btn small" data-act="ratio">${escapeHtml(t('props.ratio'))}</button>
    </div>
  </div>
  <div class="panel">
    <h3>${icon('pen')}${escapeHtml(t('sig.title'))}</h3>
    <p class="hint">${escapeHtml(t('sig.hint'))}</p>
    <button class="btn small block" data-act="clean">${icon('pen', 'icon-sm')}${escapeHtml(t('sig.open'))}</button>
  </div>
  ${commonFooter(l)}`;
}

// ── values ─────────────────────────────────────────────────────────────────

/** Copy the layer's values into the controls, except the one being typed in. */
function sync() {
  const l = selected();
  if (!l || !root) {
    if (!l && shownId) render();
    return;
  }
  if (l.id !== shownId) return render();
  root.querySelectorAll('[data-prop]').forEach((el) => {
    if (el === document.activeElement && el.type !== 'range') return;
    const prop = el.dataset.prop;
    let value = l[prop];
    if (el.dataset.scale) value = Math.round((value ?? 1) * Number(el.dataset.scale));
    else if (prop === 'w' || prop === 'h' || prop === 'size' || prop === 'rot' || prop === 'stroke') value = Math.round(value || 0);
    if (el.type === 'checkbox') el.checked = !!value;
    else el.value = value ?? '';
  });
  const op = root.querySelector('[data-out="opacity"]');
  if (op) op.textContent = `${Math.round((l.opacity ?? 1) * 100)}%`;
  root.querySelectorAll('[data-toggle]').forEach((b) => b.classList.toggle('active', !!l[b.dataset.toggle]));
  root.querySelectorAll('[data-align]').forEach((b) => b.classList.toggle('active', (l.align || 'left') === b.dataset.align));
  root.querySelectorAll('[data-swatch]').forEach((b) => b.classList.toggle('active', (l[b.dataset.swatch] || '').toLowerCase() === b.dataset.color));
}

const commitSoon = debounce((label) => commit(label), 600);

function readValue(el) {
  if (el.type === 'checkbox') return el.checked;
  if (el.type === 'number' || el.type === 'range') {
    let n = Number(el.value);
    if (!Number.isFinite(n)) return null;
    if (el.dataset.scale) n /= Number(el.dataset.scale);
    return n;
  }
  return el.value;
}

/** Apply one property, keeping text anchored and pictures in proportion. */
function apply(l, prop, value) {
  if (value === null) return;
  if (prop === 'text') {
    setText(l, value);
  } else if (prop === 'size') {
    l.size = clamp(value, 4, 2000);
  } else if (prop === 'rot') {
    l.rot = normaliseAngle(value);
  } else if (prop === 'w' || prop === 'h') {
    const v = Math.max(1, value);
    const ratio = l.w / l.h;
    if (prop === 'w') { l.w = v; l.h = v / ratio; } else { l.h = v; l.w = v * ratio; }
  } else if (prop === 'stroke') {
    l.stroke = clamp(value, 0, 200);
  } else {
    l[prop] = value;
  }
  if (l.type === 'text' && prop === 'font') ensureFont(value, l.bold);
  if (l.type === 'text') rememberTextStyle(l);
  events.emit('change', l);
  if (isEditing()) positionEditor();
}

function onInput(e) {
  const el = e.target.closest('[data-prop]');
  const l = selected();
  if (!el || !l) return;
  apply(l, el.dataset.prop, readValue(el));
  commitSoon(el.dataset.prop);
  const op = root.querySelector('[data-out="opacity"]');
  if (op) op.textContent = `${Math.round((l.opacity ?? 1) * 100)}%`;
}

function onChange(e) {
  const el = e.target.closest('[data-prop]');
  if (!el || !selected()) return;
  if (el.type !== 'text' && el.tagName !== 'TEXTAREA') {
    apply(selected(), el.dataset.prop, readValue(el));
  }
  commitSoon.flush(el.dataset.prop);
}

async function onClick(e) {
  const pick = e.target.closest('[data-select]');
  if (pick && !e.target.closest('[data-act]')) return select(pick.dataset.select);
  const l = selected();

  const sw = e.target.closest('[data-swatch]');
  if (sw && l) { apply(l, sw.dataset.swatch, sw.dataset.color); commit('color'); return sync(); }
  const tg = e.target.closest('[data-toggle]');
  if (tg && l) { apply(l, tg.dataset.toggle, !l[tg.dataset.toggle]); commit(tg.dataset.toggle); return sync(); }
  const al = e.target.closest('[data-align]');
  if (al && l) { apply(l, 'align', al.dataset.align); commit('align'); return sync(); }
  const ins = e.target.closest('[data-insert]');
  if (ins && l) {
    const ta = root.querySelector('textarea[data-prop="text"]');
    const date = thaiDate(ins.dataset.insert);
    const start = ta.selectionStart ?? ta.value.length, end = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + date + ta.value.slice(end);
    apply(l, 'text', ta.value);
    commit('text');
    return;
  }

  const act = e.target.closest('[data-act]');
  if (!act) return;
  try {
    switch (act.dataset.act) {
      case 'delete': removeLayer(act.dataset.id || l?.id); break;
      case 'duplicate': if (l) duplicateLayer(l.id); break;
      case 'up': if (l) moveLayer(l.id, 'up'); break;
      case 'down': if (l) moveLayer(l.id, 'down'); break;
      case 'deselect': select(null); break;
      case 'rot0': if (l) { l.rot = 0; commit('rotate'); } break;
      case 'flip': if (l) { patchLayer(l.id, { flipX: !l.flipX }); commit('flip'); } break;
      case 'ratio': if (l) resetImageRatio(l.id); break;
      case 'clean': if (l) openSignatureDialog(l.id); break;
      case 'reveal': if (l && !l.src.startsWith('data:')) await call('lib.reveal', { path: l.src }); break;
      case 'reveal-doc': if (doc.path) await call('lib.reveal', { path: doc.path }); break;
    }
  } catch (err) { toastError(err); }
}

