// The right-hand side: a rail of panel buttons and the panel shown beside it.
// Selecting a layer brings up the panel for its kind, selecting several the
// layers panel (where they are arranged); picking a drawing tool
// brings up that tool's panel.

import { t } from '../i18n.js';
import { $, icon } from '../ui.js';
import { escapeHtml, debounce } from '../util.js';
import { doc, events, selected, patchLayer, commit, nextNumber } from '../editor/doc.js';
import { setDev } from '../editor/doc.js';
import { tool, setTool, toolEvents, settings, setSetting } from '../editor/tools.js';
import { getPath, setPath, formHtml, bindForm } from '../ui/form.js';
import { view, viewEvents } from '../editor/view.js';
import { positionEditor, isEditing } from '../editor/text-edit.js';

const panels = [];
let host = null, rail = null;
let current = null;
const KEY = 'img-editor.panel';

/**
 * p: { id, icon, title, group, build(el) → sync fn, onShow(), onHide(),
 *      forLayer: 'text' | ..., forTool: [...] }
 */
export function registerPanel(p) {
  panels.push(p);
}

export function initRail(railEl, hostEl, order = []) {
  rail = railEl;
  host = hostEl;
  const rank = (p) => { const i = order.indexOf(p.id); return i < 0 ? 999 : i; };
  panels.sort((a, b) => rank(a) - rank(b));
  let lastGroup = null;
  rail.innerHTML = panels.map((p) => {
    const sep = lastGroup !== null && p.group !== lastGroup ? '<span class="rail-sep"></span>' : '';
    lastGroup = p.group;
    return `${sep}<button class="rail-btn" data-panel="${p.id}" title="${escapeHtml(t(p.title))}">${icon(p.icon)}<span>${escapeHtml(t(p.short || p.title))}</span></button>`;
  }).join('');
  for (const p of panels) {
    p.el = document.createElement('div');
    p.el.className = 'panel-page';
    p.el.dataset.page = p.id;
    p.el.hidden = true;
    host.appendChild(p.el);
  }
  rail.addEventListener('click', (e) => {
    const b = e.target.closest('[data-panel]');
    if (b) showPanel(b.dataset.panel, { user: true });
  });

  events.on('select', ({ keepPanel } = {}) => {
    if (keepPanel) return;
    if (doc.selectedIds.length > 1) { showPanel('layers'); return; }
    const l = selected();
    if (!l) return;
    const p = panels.find((x) => x.forLayer === l.type);
    if (p && current?.id !== p.id) showPanel(p.id);
  });
  toolEvents.on('tool', (name) => {
    const p = panels.find((x) => x.forTool?.includes(name));
    if (p && current?.id !== p.id) showPanel(p.id);
  });
  const sync = debounce(() => current?.sync?.(), 30);
  events.on('change', sync);
  events.on('history', sync);
  events.on('dev', sync);
  events.on('select', () => current?.sync?.());
  events.on('open', () => { for (const p of panels) p.onOpen?.(); current?.sync?.(); });
  toolEvents.on('settings', sync);
  viewEvents.on('crop', sync);

  showPanel(localStorage.getItem(KEY) || 'layers');
}

/** opts: { user } (asked for, so remembered) and anything for the panel's onShow. */
export function showPanel(id, opts = {}) {
  const { user = false } = opts;
  const p = panels.find((x) => x.id === id) || panels[0];
  if (current === p) {
    if (user) p.onShow?.({ ...opts, again: true });
    return;
  }
  const prev = current;
  if (prev) {
    prev.el.hidden = true;
    prev.onHide?.(p);
  }
  current = p;
  if (!p.built) {
    p.sync = p.build(p.el) || (() => {});
    p.built = true;
  }
  p.el.hidden = false;
  rail.querySelectorAll('[data-panel]').forEach((b) => b.classList.toggle('active', b.dataset.panel === p.id));
  if (user) localStorage.setItem(KEY, p.id);
  p.onShow?.({ ...opts, user, from: prev });
  p.sync();
  host.scrollTop = 0;
}

export const currentPanel = () => current?.id;

/** Build a panel from form sections. */
export function formPanel(sections, source, act) {
  return (el) => {
    const { html, fields } = formHtml(typeof sections === 'function' ? sections() : sections);
    el.innerHTML = html;
    return bindForm(el, fields, source, act);
  };
}

// ── sources ────────────────────────────────────────────────────────────────

const commitSoon = debounce((label) => commit(label), 500);

/** The develop settings (doc.dev); path prefix like "adjust". */
export function devSource(prefix = '') {
  const full = (key) => (prefix ? `${prefix}.${key}` : key);
  return {
    get: (key) => getPath(doc.dev, full(key)),
    set: (key, value, final) => {
      if (!doc.open) return;
      setDev((d) => setPath(d, full(key), value));
      const label = (prefix || key).split('.')[0];
      if (final) commitSoon.flush(label);
      else commitSoon(label);
    },
  };
}

/**
 * The selected layer when it is of `type`, else the tool's settings for the
 * next one. Changing a value changes both, so the next one matches.
 * keys: { norm: [...] } lists sizes kept relative to the picture in settings.
 */
export function layerSource(type, group, { norm = [], map = {}, after } = {}) {
  const unit = () => Math.max(1, Math.min(doc.width || 900, doc.height || 900) / 900);
  const target = () => {
    const l = selected();
    return l && (Array.isArray(type) ? type.includes(l.type) : l.type === type) ? l : null;
  };
  return {
    target,
    get: (key) => {
      const l = target();
      if (map[key]?.get) return map[key].get(l, settings[group]);
      if (l) return l[key];
      const v = settings[group]?.[key];
      return norm.includes(key) && doc.open ? Math.round(v * unit() * 10) / 10 : v;
    },
    set: (key, value, final) => {
      const l = target();
      if (map[key]?.set) map[key].set(l, value, settings[group]);
      else if (l) l[key] = value;
      if (group && !(map[key] && map[key].noSetting)) {
        const stored = norm.includes(key) && doc.open ? value / unit() : value;
        if (map[key]?.setting) map[key].setting(value);
        else if (key in settings[group]) setSetting(group, key, stored);
      }
      if (l) {
        after?.(l, key, value);
        events.emit('change', l);
        if (isEditing()) positionEditor();
        if (final) commitSoon.flush(l.type);
        else commitSoon(l.type);
      }
    },
  };
}

/** "numbered" on a layer is its number; in the settings it is a flag. */
export const numberedMap = (group) => ({
  get: (l, s) => (l ? !!l.number : s.numbered),
  set: (l, value) => {
    if (!l) return;
    if (value && !l.number) { l.number = nextNumber(); l.numberFont ||= 'Sarabun'; } else if (!value) delete l.number;
  },
  setting: (value) => setSetting(group, 'numbered', value),
});

export { view, tool, setTool, settings, setSetting, patchLayer, commit, $ };
