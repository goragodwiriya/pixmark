// Panels about the document as a whole: layers and quick actions, stamps,
// export (with slicing and batch), history, file information and the AI /
// plugin tools.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { icon, toast, toastError, promptDialog } from '../ui.js';
import { escapeHtml, formatBytes, debounce, splitExt, basename } from '../util.js';
import {
  doc, select, selectMany, commit, undo, redo, canUndo, canRedo,
  resetAll, jumpTo, clearHistory, getLayer,
} from '../editor/doc.js';
import * as picked from '../editor/selection.js';
import { toggled } from '../editor/arrange.js';
import { arrangeHtml, arrangeAct, syncArrange } from './arrange-section.js';
import { registerPanel, showPanel } from './rail.js';
import { view } from '../editor/view.js';
import { flattenAll, smartCopyCanvas } from '../editor/actions.js';
import { mmOf } from '../editor/design.js';
import { renderPicture } from '../editor/preview.js';
import { openCanvas } from '../editor/open.js';
import { initTemplates } from './templates.js';
import { exportPanel } from './export-panel.js';
import { aiPanel } from './ai-panel.js';
import { copyCanvas } from '../dialogs/save.js';

// ── layers and quick actions ───────────────────────────────────────────────

const TYPE_ICON = { text: 'text', image: 'image', shape: 'shapes', line: 'arrow', note: 'note', path: 'brush', watermark: 'droplet' };

export function layerName(l) {
  if (l.name) return l.name;
  switch (l.type) {
    case 'text': return (l.text || '').split('\n')[0].slice(0, 40) || t('layer.text');
    case 'image': return t(l.slot ? 'layer.slot' : 'layer.image');
    case 'shape': return `${t(`shape.${l.kind}`)}${l.number ? ` ${l.number}` : ''}`;
    case 'line': return `${t(l.endCap === 'arrow' || l.startCap === 'arrow' ? 'line.arrow' : 'line.line')}${l.number ? ` ${l.number}` : ''}`;
    case 'note': return l.label || t(`note.${l.purpose}`);
    case 'path': return t(`draw.${l.tool || 'brush'}`);
    case 'watermark': return `${t('panel.watermark')}${l.mode === 'text' && l.text ? `: ${l.text}` : ''}`;
  }
  return l.type;
}

registerPanel({
  id: 'layers', icon: 'cursor', title: 'panel.layers', short: 'panel.layers_short', group: 'doc',
  build(el) {
    el.innerHTML = `
      ${arrangeHtml()}
      <div class="panel">
        <h3>${icon('cursor')}${escapeHtml(t('panel.quick'))}</h3>
        <div class="btn-row">
          <button class="btn small" data-act="undo" title="${escapeHtml(t('top.undo'))} (Ctrl+Z)">${icon('undo', 'icon-sm')}${escapeHtml(t('top.undo'))}</button>
          <button class="btn small" data-act="redo" title="${escapeHtml(t('top.redo'))} (Ctrl+Y)">${icon('redo', 'icon-sm')}${escapeHtml(t('top.redo'))}</button>
        </div>
        <div class="btn-col">
          <button class="btn small block" data-act="reset">${icon('refresh', 'icon-sm')}${escapeHtml(t('quick.reset'))}</button>
          <button class="btn small block" data-act="dup-image">${icon('duplicate', 'icon-sm')}${escapeHtml(t('quick.duplicate'))}</button>
          <button class="btn small block" data-act="copy">${icon('copy', 'icon-sm')}<span data-copy-label></span></button>
          <button class="btn small block" data-act="flatten">${icon('layers', 'icon-sm')}${escapeHtml(t('quick.flatten'))}</button>
        </div>
      </div>
      <div class="panel">
        <h3>${icon('layers')}${escapeHtml(t('props.layers'))}<span class="spacer"></span><span class="hint" data-count></span></h3>
        <div class="layers" data-list></div>
        <p class="hint">${escapeHtml(t('layers.hint'))}</p>
      </div>
      <div class="panel">
        <h3>${icon('keyboard')}${escapeHtml(t('keys.title'))}</h3>
        <div class="keys">${[
          ['V', 'tool.select'], ['T', 'tool.text'], ['U', 'tool.shape'], ['A', 'tool.line'], ['N', 'tool.note'],
          ['B', 'tool.draw'], ['E', 'tool.erase'], ['I', 'tool.picker'], ['C', 'tool.crop'],
          ['Ctrl+N', 'design.title'], ['Ctrl+Shift+S', 'project.save_as'], ['Ctrl+P', 'keys.print'], ['Ctrl+C', 'keys.copy'], ['Ctrl+V', 'keys.paste'], ['Ctrl+D', 'props.duplicate'], ['Ctrl+A', 'keys.all'], ['Shift', 'keys.many'], ['Ctrl+G', 'keys.group'], ['Del', 'props.delete'],
          ['+ − 0 1', 'keys.zoom'], ['G R M', 'keys.aids'], ['\\', 'keys.compare'],
        ].map(([k, l]) => `<kbd>${escapeHtml(k)}</kbd><span>${escapeHtml(t(l))}</span>`).join('')}</div>
      </div>`;
    const list = el.querySelector('[data-list]');
    let dragIds = null;
    // A row is a layer, or the heading of a group (data-group).
    const rowLayers = (at) => {
      const row = at.closest('.layer-item');
      return doc.layers.filter((l) => (row?.dataset.group ? l.group === row.dataset.group : l.id === row?.dataset.id));
    };

    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (b) {
        try {
          switch (b.dataset.act) {
            case 'undo': undo(); break;
            case 'redo': redo(); break;
            case 'reset': resetAll(); break;
            case 'dup-image': {
              const c = await renderPicture();
              await openCanvas(c, `${splitExt(doc.name || 'image')[0]}-copy.png`);
              break;
            }
            case 'copy': await copyCanvas(await smartCopyCanvas()); break;
            case 'flatten': await flattenAll(); break;
            case 'eye': picked.toggleFlag(rowLayers(b), 'hidden'); break;
            case 'lock': picked.toggleFlag(rowLayers(b), 'locked'); break;
            case 'del': picked.remove(rowLayers(b).map((l) => l.id)); break;
            default: arrangeAct(b.dataset.act, b.dataset.arg);
          }
        } catch (err) { toastError(err); }
        return;
      }
      const item = e.target.closest('.layer-item:not(.base)');
      if (!item) return;
      const ids = rowLayers(item).map((l) => l.id);
      if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return ids.length > 1 ? selectMany(ids) : select(ids[0]);
      const hit = getLayer(ids[0]);
      if (hit) selectMany(toggled(doc.layers, doc.selectedIds, hit), { keepPanel: true });
    });
    list.addEventListener('dblclick', async (e) => {
      const item = e.target.closest('.layer-item');
      const l = item && getLayer(item.dataset.id);
      if (!l || e.target.closest('button')) return;
      const name = await promptDialog(t('layers.rename'), layerName(l));
      if (name === null) return;
      l.name = name;
      commit('rename');
    });
    list.addEventListener('dragstart', (e) => {
      const item = e.target.closest('.layer-item');
      if (!item) return;
      dragIds = rowLayers(item).map((l) => l.id);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragIds.join(' '));
    });
    list.addEventListener('dragover', (e) => {
      if (!dragIds) return;
      e.preventDefault();
      const item = e.target.closest('.layer-item:not(.base)');
      list.querySelectorAll('.drop-above,.drop-below').forEach((x) => x.classList.remove('drop-above', 'drop-below'));
      if (item) {
        const r = item.getBoundingClientRect();
        item.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-above' : 'drop-below');
      }
    });
    list.addEventListener('drop', (e) => {
      if (!dragIds) return;
      e.preventDefault();
      const item = e.target.closest('.layer-item:not(.base)');
      const marker = list.querySelector('.drop-above,.drop-below');
      // The list shows the top layer first; just below a heading is the top of the group.
      const over = item && rowLayers(item).filter((l) => !dragIds.includes(l.id)).at(-1);
      if (over) {
        const above = !!marker?.classList.contains('drop-above');
        const heading = item.dataset.group;
        picked.drop(dragIds, over.id, above || heading ? 'above' : 'below', heading ? (above ? '' : heading) : null);
      }
      dragIds = null;
      list.querySelectorAll('.drop-above,.drop-below').forEach((x) => x.classList.remove('drop-above', 'drop-below'));
    });
    list.addEventListener('dragend', () => { dragIds = null; });

    const row = (attrs, cls, ic, name, layers) => {
      const hidden = layers.every((l) => l.hidden), locked = layers.every((l) => l.locked);
      const active = layers.every((l) => doc.selectedIds.includes(l.id));
      return `
        <div class="layer-item ${cls} ${active ? 'active' : ''} ${hidden ? 'is-hidden' : ''}" ${attrs} draggable="true">
          ${icon(ic, 'icon-sm')}
          <span class="name">${escapeHtml(name)}</span>
          <button class="icon-btn small ${hidden ? 'on' : ''}" data-act="eye" title="${escapeHtml(t('layers.visible'))}">${icon(hidden ? 'eye-off' : 'eye', 'icon-sm')}</button>
          <button class="icon-btn small ${locked ? 'on' : ''}" data-act="lock" title="${escapeHtml(t('layers.lock'))}">${icon(locked ? 'lock' : 'unlock', 'icon-sm')}</button>
          <button class="icon-btn small" data-act="del" title="${escapeHtml(t('props.delete'))}">${icon('trash', 'icon-sm')}</button>
        </div>`;
    };

    return () => {
      syncArrange(el);
      el.querySelector('[data-act="undo"]').disabled = !canUndo();
      el.querySelector('[data-act="redo"]').disabled = !canRedo();
      el.querySelectorAll('[data-act="reset"],[data-act="dup-image"],[data-act="copy"],[data-act="flatten"]').forEach((b) => { b.disabled = !doc.open; });
      el.querySelector('[data-copy-label]').textContent = t(view.cropping ? 'quick.copy_crop' : doc.selectedIds.length ? 'quick.copy_layer' : 'quick.copy_image');
      const layers = [...doc.layers].reverse();
      el.querySelector('[data-count]').textContent = layers.length || '';
      let inGroup = null;
      list.innerHTML = layers.map((l) => {
        const heading = l.group && l.group !== inGroup;
        inGroup = l.group || null;
        const members = heading ? doc.layers.filter((x) => x.group === l.group) : [];
        return (heading ? row(`data-group="${l.group}"`, 'group', 'group', t('layers.group', { n: members.length }), members) : '')
          + row(`data-id="${l.id}"`, l.group ? 'in-group' : '', TYPE_ICON[l.type] || 'layers', layerName(l), [l]);
      }).join('')
        + (doc.open ? `<div class="layer-item base" data-base>${icon('image', 'icon-sm')}<span class="name">${escapeHtml(t('layers.base'))} · ${doc.width} × ${doc.height}</span></div>` : `<p class="hint">${escapeHtml(t('props.nothing_open'))}</p>`);
    };
  },
});

// ── stamps ─────────────────────────────────────────────────────────────────

registerPanel({
  id: 'stamps', icon: 'stamp', title: 'tpl.title', short: 'panel.stamps_short', group: 'add',
  build(el) {
    initTemplates(el);
    return () => {};
  },
});

// ── export ─────────────────────────────────────────────────────────────────

registerPanel({ id: 'export', icon: 'export', title: 'panel.export', group: 'out', build: exportPanel, onHide: () => view.setSlice(null) });

// ── history ────────────────────────────────────────────────────────────────

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

registerPanel({
  id: 'history', icon: 'clock', title: 'panel.history', group: 'out',
  build(el) {
    el.innerHTML = `<div class="panel">
      <h3>${icon('clock')}${escapeHtml(t('panel.history'))}<span class="spacer"></span><span class="hint" data-count></span></h3>
      <div class="btn-row">
        <button class="btn small" data-act="undo">${icon('undo', 'icon-sm')}${escapeHtml(t('top.undo'))}</button>
        <button class="btn small" data-act="redo">${icon('redo', 'icon-sm')}${escapeHtml(t('top.redo'))}</button>
        <button class="btn small danger" data-act="clear">${icon('trash', 'icon-sm')}${escapeHtml(t('hist.clear'))}</button>
      </div>
      <div class="history" data-list></div>
      <p class="hint">${escapeHtml(t('hist.hint'))}</p></div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (b) {
        if (b.dataset.act === 'undo') undo();
        if (b.dataset.act === 'redo') redo();
        if (b.dataset.act === 'clear') clearHistory();
        return;
      }
      const item = e.target.closest('[data-step]');
      if (item) jumpTo(Number(item.dataset.step));
    });
    return () => {
      const list = el.querySelector('[data-list]');
      el.querySelector('[data-count]').textContent = doc.history.length || '';
      el.querySelector('[data-act="undo"]').disabled = !canUndo();
      el.querySelector('[data-act="redo"]').disabled = !canRedo();
      el.querySelector('[data-act="clear"]').disabled = doc.history.length < 2;
      list.innerHTML = doc.history.map((s, i) => {
        const key = `hist.${String(s.label).replace(/\s+/g, '_')}`;
        const ai = /^ai (.+)$/.exec(s.label); // a tool of the AI panel: its own name
        const label = ai ? t(`ai.${ai[1]}`) : t(key) === key ? s.label : t(key);
        return `<div class="hist-item ${i === doc.index ? 'active' : ''} ${i > doc.index ? 'future' : ''}" data-step="${i}">
          <span class="dot"></span><span class="name">${escapeHtml(label)}</span><span class="time">${timeFmt.format(s.time)}</span></div>`;
      }).reverse().join('');
    };
  },
});

// ── information ────────────────────────────────────────────────────────────

const META_FIELDS = [
  ['make', 'info.make'], ['model', 'info.model'], ['lens', 'info.lens'], ['taken', 'info.taken'],
  ['exposure', 'info.exposure'], ['fnumber', 'info.fnumber'], ['iso', 'ISO'], ['focal', 'info.focal'],
  ['flash', 'info.flash'], ['orientation', 'info.orientation'], ['software', 'info.software'],
  ['artist', 'info.artist'], ['copyright', 'info.copyright'], ['colorSpace', 'info.color_space'],
];

registerPanel({
  id: 'info', icon: 'info', title: 'panel.info', short: 'panel.info_short', group: 'out',
  build(el) {
    let shownFor = null;
    const shownKey = () => `${doc.path}|${doc.project}|${doc.baseId}`;
    const render = async () => {
      shownFor = shownKey();
      if (!doc.open) {
        el.innerHTML = `<div class="panel"><h3>${icon('info')}${escapeHtml(t('panel.info'))}</h3><p class="hint">${escapeHtml(t('props.nothing_open'))}</p></div>`;
        return;
      }
      const mp = (doc.width * doc.height) / 1e6;
      const rows = [
        ...(doc.project && !doc.path ? [] : [['props.file', doc.path ? `<span class="path-link" data-reveal="${escapeHtml(doc.path)}" title="${escapeHtml(doc.path)}">${escapeHtml(basename(doc.path))}</span>` : escapeHtml(doc.name || t('props.unsaved'))]]),
        ...(doc.project ? [[doc.path ? 'info.project' : 'props.file', `<span class="path-link" data-reveal="${escapeHtml(doc.project)}" title="${escapeHtml(doc.project)}">${escapeHtml(basename(doc.project))}</span>`]] : []),
        ['info.format', escapeHtml((doc.type || '?').toUpperCase())],
        ['info.pixels', `${doc.width} × ${doc.height}`],
        ...(doc.dpi ? [['info.real_size', `${mmOf(doc.width, doc.dpi).toFixed(1)} × ${mmOf(doc.height, doc.dpi).toFixed(1)} mm · ${Math.round(doc.dpi)} dpi`]] : []),
        ['info.mp', `${mp.toFixed(mp < 10 ? 2 : 1)} MP`],
      ];
      el.innerHTML = `<div class="panel"><h3>${icon('info')}${escapeHtml(t('panel.info'))}</h3>
        <div class="kv" data-kv>${rows.map(([k, v]) => `<span>${escapeHtml(t(k))}</span><span>${v}</span>`).join('')}</div></div>
        <div class="panel"><h3>${icon('camera')}${escapeHtml(t('info.exif'))}</h3><div data-exif><p class="hint">…</p></div></div>
        <div class="panel"><h3>${icon('shield')}${escapeHtml(t('info.privacy'))}</h3>
          <p class="hint">${escapeHtml(t('info.strip_hint'))}</p>
          <button class="btn small block" data-act="strip" ${doc.path ? '' : 'disabled'}>${icon('save', 'icon-sm')}${escapeHtml(t('info.strip'))}</button></div>`;
      if (!doc.path) {
        el.querySelector('[data-exif]').innerHTML = `<p class="hint">${escapeHtml(t('info.no_file'))}</p>`;
        return;
      }
      try {
        const [file] = await call('lib.files', { paths: [doc.path] });
        if (file?.size) {
          el.querySelector('[data-kv]').insertAdjacentHTML('beforeend', `<span>${escapeHtml(t('props.bytes'))}</span><span>${formatBytes(file.size)}</span>
            <span>${escapeHtml(t('info.modified'))}</span><span>${new Date(file.mod * 1000 > 1e12 ? file.mod : file.mod * 1000).toLocaleString()}</span>`);
        }
        const res = await call('lib.exif', { path: doc.path });
        const box = el.querySelector('[data-exif]');
        if (!res.found) { box.innerHTML = `<p class="hint">${escapeHtml(t('info.no_exif'))}</p>`; return; }
        const m = res.meta;
        const items = META_FIELDS.filter(([k]) => m[k] !== undefined && m[k] !== '' && m[k] !== 0)
          .map(([k, label]) => `<span>${escapeHtml(t(label))}</span><span title="${escapeHtml(String(m[k]))}">${escapeHtml(String(m[k]))}</span>`);
        if (m.lat || m.lng) items.push(`<span>${escapeHtml(t('info.gps'))}</span><span class="warn">${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}</span>`);
        box.innerHTML = items.length ? `<div class="kv">${items.join('')}</div>${m.lat || m.lng ? `<p class="hint warn">${escapeHtml(t('info.gps_warn'))}</p>` : ''}` : `<p class="hint">${escapeHtml(t('info.no_exif'))}</p>`;
      } catch (err) {
        el.querySelector('[data-exif]').innerHTML = `<p class="hint">${escapeHtml(err.message)}</p>`;
      }
    };
    el.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-act="strip"]')) return;
      const { exportPicture } = await import('../dialogs/save.js');
      exportPicture({ format: (doc.type === 'png' ? 'png' : 'jpg'), suffix: '-clean', quality: 95, dest: 'next' }).catch(toastError);
    });
    return () => { if (shownFor !== shownKey()) render(); };
  },
});

// ── AI and plugins ─────────────────────────────────────────────────────────

registerPanel({ id: 'ai', icon: 'cpu', title: 'panel.ai', short: 'panel.ai_short', group: 'out', build: aiPanel });

export { showPanel, app, debounce };
