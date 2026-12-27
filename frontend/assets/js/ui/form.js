// Panels described as data. A form is a list of fields; each field names a
// key, and a "source" reads and writes the values behind the keys - the
// selected layer, a tool's settings, or the develop settings.
//
//   slider  {key, label, min, max, step, unit, def, scale}
//   number  {key, label, min, max, step, unit}
//   color   {key, label, swatches}
//   seg     {key, label, options: [[value, text | {icon}, title]]}
//   select  {key, label, options: [[value, text]] | () => html}
//   toggle  {key, label}
//   text    {key, label, multiline, placeholder}
//   buttons {items: [{act, text, icon, primary, danger, title, arg}]}
//   hint    {text}
//   head    {text, icon}
//   raw     {html}
// Any field may carry `when: (get) => bool` to show it only sometimes.

import { t } from '../i18n.js';
import { icon } from '../ui.js';
import { escapeHtml } from '../util.js';

export const COLORS = ['#000000', '#ffffff', '#1b3a8c', '#0b5fff', '#e53935', '#fb8c00', '#f5c400', '#2e7d32', '#8e24aa'];

const tx = (s) => escapeHtml(s && /^[a-z_]+\.[a-z0-9_.-]+$/i.test(s) ? t(s) : s ?? '');

function label(f) {
  return f.label ? `<label title="${tx(f.title || '')}">${tx(f.label)}</label>` : '';
}

function fieldHtml(f, i) {
  const row = (inner, cls = '') => `<div class="row ${cls}" data-row="${i}">${inner}</div>`;
  const key = escapeHtml(f.key || '');
  switch (f.type) {
    case 'slider':
      return row(`${label(f)}<input class="grow" type="range" min="${f.min}" max="${f.max}" step="${f.step ?? 1}" data-key="${key}" data-def="${f.def ?? ''}" ${f.scale ? `data-scale="${f.scale}"` : ''}>
        <output data-out="${key}"></output>`, 'slider-row');
    case 'number':
      return row(`${label(f)}<input class="num" type="number" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} step="${f.step ?? 1}" data-key="${key}" ${f.scale ? `data-scale="${f.scale}"` : ''}>${f.unit ? `<span class="unit">${tx(f.unit)}</span>` : ''}${f.after || ''}`);
    case 'color':
      return row(`${label(f)}<input type="color" data-key="${key}">${f.swatches === false ? '' : `<div class="swatches">${COLORS.map((c) => `<button class="swatch" data-swatch="${key}" data-color="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div>`}`);
    case 'seg':
      return row(`${label(f)}<div class="seg ${f.wide ? 'wide' : ''}" data-seg="${key}">${f.options.map(([value, text, title]) => {
        // An option shown as a picture: [value, {icon}, title]; the title is its name.
        const inner = text && typeof text === 'object' ? icon(text.icon) : text && text.startsWith('<') ? text : tx(text);
        const name = title ? tx(title) : '';
        return `<button data-value="${escapeHtml(String(value))}" title="${name}" ${typeof text === 'object' && name ? `aria-label="${name}" class="glyph"` : ''}>${inner}</button>`;
      }).join('')}</div>`, f.label ? '' : 'seg-row');
    case 'select': {
      const opts = typeof f.options === 'function' ? f.options() : f.options.map(([value, text]) => `<option value="${escapeHtml(String(value))}">${tx(text)}</option>`).join('');
      return row(`${label(f)}<select class="grow" data-key="${key}">${opts}</select>`);
    }
    case 'toggle':
      return `<label class="row toggle" data-row="${i}"><input type="checkbox" data-key="${key}"><span>${tx(f.label)}</span></label>`;
    case 'text':
      return f.multiline
        ? `<div class="row stack" data-row="${i}">${label(f)}<textarea class="field" rows="${f.rows || 3}" data-key="${key}" spellcheck="false" placeholder="${tx(f.placeholder || '')}"></textarea></div>`
        : row(`${label(f)}<input class="grow" type="text" data-key="${key}" placeholder="${tx(f.placeholder || '')}">`);
    case 'buttons':
      return `<div class="btn-row" data-row="${i}">${f.items.map((b) => `<button class="btn small ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''} ${b.cls || ''}" data-act="${b.act}" ${b.arg !== undefined ? `data-arg="${escapeHtml(String(b.arg))}"` : ''} title="${tx(b.title || '')}">${b.icon ? icon(b.icon, 'icon-sm') : ''}${b.text ? `<span>${tx(b.text)}</span>` : ''}</button>`).join('')}</div>`;
    case 'hint':
      return `<p class="hint" data-row="${i}">${tx(f.text)}</p>`;
    case 'head':
      return `<h4 data-row="${i}">${f.icon ? icon(f.icon, 'icon-sm') : ''}${tx(f.text)}</h4>`;
    case 'raw':
      return `<div data-row="${i}">${f.html}</div>`;
    default:
      return '';
  }
}

/** sections: [{title, icon, fields: [...], cls}] → html */
export function formHtml(sections) {
  let i = 0;
  const all = [];
  const html = sections.filter(Boolean).map((s) => {
    const rows = (s.fields || []).filter(Boolean).map((f) => { all.push(f); return fieldHtml(f, i++); }).join('');
    return `<div class="panel ${s.cls || ''}">${s.title ? `<h3>${s.icon ? icon(s.icon) : ''}${tx(s.title)}${s.extra || ''}</h3>` : ''}${rows}</div>`;
  }).join('');
  return { html, fields: all };
}

function fmt(f, value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  const shown = Number.isInteger(f.step ?? 1) ? Math.round(n) : Math.round(n * 100) / 100;
  return `${f.signed && n > 0 ? '+' : ''}${shown}${f.unit ? tx(f.unit) : ''}`;
}

/**
 * Wire a form inside root. source: {get(key), set(key, value, final)}.
 * act(name, el, arg) handles buttons. Returns sync(), to copy values in.
 */
export function bindForm(root, fields, source, act) {
  const byKey = new Map();
  for (const f of fields) if (f.key) byKey.set(f.key, f);

  const read = (el) => {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number' || el.type === 'range') {
      let n = Number(el.value);
      if (!Number.isFinite(n)) return null;
      if (el.dataset.scale) n /= Number(el.dataset.scale);
      return n;
    }
    return el.value;
  };

  const sync = () => {
    root.querySelectorAll('[data-key]').forEach((el) => {
      const key = el.dataset.key;
      let value = source.get(key);
      if (el.dataset.scale && value !== undefined && value !== null) value = Number(value) * Number(el.dataset.scale);
      if (el === document.activeElement && el.type !== 'range' && el.type !== 'checkbox') return;
      if (el.type === 'checkbox') el.checked = !!value;
      else if (el.type === 'color') el.value = /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#000000';
      else if (el.type === 'number') el.value = value === undefined || value === null ? '' : Math.round(Number(value) * 100) / 100;
      else el.value = value ?? '';
      const out = root.querySelector(`[data-out="${CSS.escape(key)}"]`);
      if (out) out.textContent = fmt(byKey.get(key) || {}, value);
    });
    root.querySelectorAll('[data-seg]').forEach((seg) => {
      const value = String(source.get(seg.dataset.seg) ?? '');
      seg.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.value === value));
    });
    root.querySelectorAll('[data-swatch]').forEach((b) => {
      b.classList.toggle('active', String(source.get(b.dataset.swatch) || '').toLowerCase() === b.dataset.color);
    });
    fields.forEach((f, i) => {
      if (!f.when) return;
      const el = root.querySelector(`[data-row="${i}"]`);
      if (el) el.hidden = !f.when(source.get);
    });
    // No heading over nothing.
    root.querySelectorAll('.panel').forEach((p) => {
      const rows = [...p.children].filter((c) => c.tagName !== 'H3');
      if (rows.length) p.hidden = rows.every((c) => c.hidden);
    });
  };

  root.addEventListener('input', (e) => {
    const el = e.target.closest('[data-key]');
    if (!el || !root.contains(el)) return;
    if (el.type === 'text' || el.tagName === 'TEXTAREA') {
      source.set(el.dataset.key, el.value, false);
      return;
    }
    const value = read(el);
    if (value === null) return;
    source.set(el.dataset.key, value, false);
    const out = root.querySelector(`[data-out="${CSS.escape(el.dataset.key)}"]`);
    if (out) out.textContent = fmt(byKey.get(el.dataset.key) || {}, value);
  });
  root.addEventListener('change', (e) => {
    const el = e.target.closest('[data-key]');
    if (!el || !root.contains(el)) return;
    const value = read(el);
    if (value === null) return;
    source.set(el.dataset.key, value, true);
    sync();
  });
  root.addEventListener('dblclick', (e) => {
    // Double-click a slider's label (or the slider) to put it back.
    const row = e.target.closest('.slider-row');
    if (!row) return;
    const el = row.querySelector('[data-key]');
    if (!el || el.dataset.def === '') return;
    let def = Number(el.dataset.def);
    if (el.dataset.scale) def /= Number(el.dataset.scale);
    source.set(el.dataset.key, def, true);
    sync();
  });
  root.addEventListener('click', (e) => {
    const sw = e.target.closest('[data-swatch]');
    if (sw && root.contains(sw)) {
      source.set(sw.dataset.swatch, sw.dataset.color, true);
      sync();
      return;
    }
    const sb = e.target.closest('[data-seg] button');
    if (sb && root.contains(sb)) {
      const seg = sb.closest('[data-seg]');
      const f = byKey.get(seg.dataset.seg);
      let value = sb.dataset.value;
      if (f?.numeric) value = Number(value);
      if (value === 'true' || value === 'false') value = value === 'true';
      source.set(seg.dataset.seg, value, true);
      sync();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (b && root.contains(b) && act) act(b.dataset.act, b, b.dataset.arg);
  });
  return sync;
}

/** Read and write a dotted path ("adjust.brightness") in an object. */
export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((o, k) => (o[k] ??= {}), obj);
  target[last] = value;
}
