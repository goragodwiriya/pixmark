// Start-up and wiring: topbar, tool strip, keyboard, dropping and pasting.

import { app, call, loadState, isDesktop, onEvent } from './api.js';
import { t, translate, lang } from './i18n.js';
import { $, $$, toast, toastError, confirmDialog } from './ui.js';
import { basename, blobToDataURL } from './util.js';
import { loadFonts } from './fonts.js';
import { doc, events, openDoc, isDirty, undo, redo, canUndo, canRedo, selected, removeLayer, duplicateLayer, moveLayer, select, commit } from './editor/doc.js';
import { view, viewEvents } from './editor/view.js';
import { initTextEditor, isEditing, commitEdit, startEdit } from './editor/text-edit.js';
import { addText, addDate, placeImage, rotateBase, applyCrop } from './editor/actions.js';
import { loadImage } from './editor/images.js';
import { initLibrary, linkFolder, refreshLibrary } from './panels/library.js';
import { initProps } from './panels/props.js';
import { initTemplates } from './panels/templates.js';
import { saveDialog, copyPicture } from './dialogs/save.js';

// ── opening ────────────────────────────────────────────────────────────────

async function confirmDiscard() {
  if (isEditing()) commitEdit();
  if (!isDirty()) return true;
  return confirmDialog(t('open.discard'), { ok: t('open.discard_ok'), danger: true });
}

/** Open a file as the base picture. */
export async function openPath(path, version = 0) {
  if (!(await confirmDiscard())) return;
  try {
    const entry = await call('file.opened', { path });
    const img = await loadImage(path, entry.mod || version);
    openDoc({ base: img, width: img.naturalWidth, height: img.naturalHeight, path, name: basename(path), mod: entry.mod });
    refreshLibrary();
  } catch (err) { toastError(err); }
}

/** Open a picture that has no file (pasted, or picked in the browser). */
async function openBlob(blob, name) {
  if (!(await confirmDiscard())) return;
  try {
    const url = await blobToDataURL(blob);
    const img = await loadImage(url);
    openDoc({ base: img, width: img.naturalWidth, height: img.naturalHeight, path: '', name: name || t('open.pasted_name') });
  } catch (err) { toastError(err); }
}

async function openDialog() {
  if (app.mode === 'serve') return $('#fileInput').click();
  try {
    const [path] = await call('file.pick', { title: t('top.open') });
    if (path) openPath(path);
  } catch (err) { toastError(err); }
}

async function pickAndPlace() {
  if (!doc.open) return;
  if (app.mode === 'serve') {
    const input = $('#fileInput');
    input.dataset.place = '1';
    return input.click();
  }
  try {
    const paths = await call('file.pick', { title: t('tool.image'), multiple: true });
    let i = 0;
    for (const path of paths) {
      const c = view.visibleCentre();
      await placeImage(path, { at: { x: c.x + i * 24, y: c.y + i * 24 } });
      i++;
    }
  } catch (err) { toastError(err); }
}

// ── drop and paste ─────────────────────────────────────────────────────────

/** Files dropped from the file manager: real paths, through Wails. */
function wireFileDrop() {
  window.runtime?.OnFileDrop?.(async (x, y, paths) => {
    $('#dropHint').hidden = true;
    try {
      const files = await call('file.allow', { paths });
      if (!files.length) return toast(t('drop.none'), { type: 'error' });
      const onStage = view.isOverStage(x, y);
      if (!doc.open || !onStage) return openPath(files[0].path, files[0].mod);
      const at = view.clientToWorld(x, y);
      files.forEach((f, i) => placeImage(f.path, { version: f.mod, at: { x: at.x + i * 24, y: at.y + i * 24 }, name: f.name }));
    } catch (err) { toastError(err); }
  }, false);

  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('#dropHint').hidden = false; } });
  window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('#dropHint').hidden = true; } });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    depth = 0;
    $('#dropHint').hidden = true;
    if (isDesktop() || !hasFiles(e)) return; // the window gets real paths instead
    e.preventDefault();
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    if (doc.open && view.isOverStage(e.clientX, e.clientY)) {
      blobToDataURL(file).then((url) => placeImage(url, { at: view.clientToWorld(e.clientX, e.clientY), name: file.name }));
    } else {
      openBlob(file, file.name);
    }
  });
}

function wirePaste() {
  document.addEventListener('paste', async (e) => {
    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const blob = item.getAsFile();
    if (!blob) return;
    if (doc.open) {
      const url = await blobToDataURL(blob);
      placeImage(url, { name: t('layer.pasted') }).catch(toastError);
    } else {
      openBlob(blob);
    }
  });

  $('#fileInput').addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files[0];
    const place = input.dataset.place;
    delete input.dataset.place;
    input.value = '';
    if (!file) return;
    if (place && doc.open) placeImage(await blobToDataURL(file), { name: file.name }).catch(toastError);
    else openBlob(file, file.name);
  });
}

// ── keyboard ───────────────────────────────────────────────────────────────

const nudge = (() => {
  let timer = 0;
  return (dx, dy) => {
    const l = selected();
    if (!l || l.locked) return;
    l.cx += dx;
    l.cy += dy;
    events.emit('change', l);
    clearTimeout(timer);
    timer = setTimeout(() => commit('nudge'), 500);
  };
})();

function wireKeyboard() {
  document.addEventListener('keydown', (e) => {
    if ($('#modalRoot').children.length) return;
    const tag = e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 's') { e.preventDefault(); return saveDialog(); }
    if (mod && key === 'o') { e.preventDefault(); return openDialog(); }
    if (typing) return;
    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); return undo(); }
    if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); return redo(); }
    if (mod && e.shiftKey && key === 'c') { e.preventDefault(); return copyPicture(); }
    if (!doc.open) return;

    if (view.cropping) {
      if (e.key === 'Enter') { e.preventDefault(); applyCrop(); }
      if (e.key === 'Escape') { e.preventDefault(); view.cancelCrop(); }
      return;
    }
    const l = selected();
    if (mod && key === 'd' && l) { e.preventDefault(); duplicateLayer(l.id); return; }
    if (mod && (key === '0')) { e.preventDefault(); view.fit(); return; }
    if (mod && (key === '=' || key === '+')) { e.preventDefault(); view.zoomBy(1.25); return; }
    if (mod && key === '-') { e.preventDefault(); view.zoomBy(0.8); return; }
    if (mod) return;

    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (l) { e.preventDefault(); removeLayer(l.id); }
        break;
      case 'Escape':
        if (l) select(null);
        break;
      case 'Enter':
        if (l && l.type === 'text') { e.preventDefault(); startEdit(l.id); }
        break;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
        if (!l) break;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        nudge(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
        break;
      }
      case ']': if (l) moveLayer(l.id, 'up'); break;
      case '[': if (l) moveLayer(l.id, 'down'); break;
      case 't': case 'T': e.preventDefault(); addText(); break;
      case '0': view.fit(); break;
    }
  });
}

// ── topbar, tools, status ──────────────────────────────────────────────────

function wireTopbar() {
  $('#btnOpen').onclick = openDialog;
  $('#emptyOpen').onclick = openDialog;
  $('#emptyLink').onclick = linkFolder;
  $('#btnSave').onclick = saveDialog;
  $('#btnCopy').onclick = copyPicture;
  $('#btnUndo').onclick = undo;
  $('#btnRedo').onclick = redo;
  $('#btnZoomIn').onclick = () => view.zoomBy(1.25);
  $('#btnZoomOut').onclick = () => view.zoomBy(0.8);
  $('#btnZoomReset').onclick = () => view.zoomTo(1);
  $('#btnFit').onclick = () => view.fit();
  $('#btnLibrary').onclick = () => {
    $('.main').classList.toggle('no-library');
    localStorage.setItem('img-editor.library', $('.main').classList.contains('no-library') ? 'hidden' : 'shown');
  };
  if (localStorage.getItem('img-editor.library') === 'hidden') $('.main').classList.add('no-library');

  const themeIcon = () => {
    const dark = document.documentElement.dataset.theme !== 'light';
    $('#btnTheme use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
  };
  themeIcon();
  $('#btnTheme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    themeIcon();
    call('app.theme', { theme: next }).catch(toastError);
  };

  $('#btnLang').textContent = lang === 'th' ? 'EN' : 'TH';
  $('#btnLang').title = t('top.language');
  $('#btnLang').onclick = async () => {
    if (!(await confirmDiscard())) return;
    try {
      await call('app.language', { code: lang === 'th' ? 'en' : 'th' });
      window.onbeforeunload = null;
      location.reload();
    } catch (err) { toastError(err); }
  };

  $('#toolStrip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (!b) return;
    ({
      text: () => addText(),
      date: addDate,
      image: pickAndPlace,
      crop: () => view.startCrop(),
      'rotate-left': () => rotateBase(-1),
      'rotate-right': () => rotateBase(1),
    })[b.dataset.tool]?.();
  });
  $('#cropBar').addEventListener('click', (e) => {
    const r = e.target.closest('[data-ratio]');
    if (r) {
      $$('#cropBar [data-ratio]').forEach((x) => x.classList.toggle('active', x === r));
      return view.setCropRatio(r.dataset.ratio);
    }
    const a = e.target.closest('[data-crop]');
    if (a) a.dataset.crop === 'apply' ? applyCrop() : view.cancelCrop();
  });
  viewEvents.on('crop', (on) => {
    $('#cropBar').hidden = !on;
    $('#toolStrip').hidden = on || !doc.open;
    if (on && !view.crop?.ratio) $$('#cropBar [data-ratio]').forEach((x) => x.classList.toggle('active', x.dataset.ratio === 'free'));
    hint();
  });
  viewEvents.on('dblclick-empty', (p) => addText(p));
}

function hint() {
  let key = 'hint.empty';
  if (doc.open) {
    const l = selected();
    key = view.cropping ? 'hint.crop' : !l ? 'hint.doc' : l.type === 'text' ? 'hint.text' : 'hint.image';
    if (isEditing()) key = 'hint.typing';
  }
  $('#stHint').textContent = t(key);
}

function wireStatus() {
  const update = () => {
    const open = doc.open;
    $('#empty').hidden = open;
    $('#toolStrip').hidden = !open || view.cropping;
    $('#btnSave').disabled = !open;
    $('#btnCopy').disabled = !open;
    $('#btnUndo').disabled = !canUndo();
    $('#btnRedo').disabled = !canRedo();
    $('#stFile').textContent = open ? (doc.path || doc.name) + (isDirty() ? ' •' : '') : '';
    $('#stFile').title = doc.path || '';
    $('#stSize').textContent = open ? `${doc.width} × ${doc.height}` : '';
    document.title = open ? `${isDirty() ? '• ' : ''}${doc.name} — Editor` : 'Editor';
    hint();
  };
  let lastDirty = false;
  events.on('history', () => {
    update();
    const dirty = isDirty();
    if (dirty !== lastDirty) {
      lastDirty = dirty;
      if (isDesktop()) call('app.dirty', { dirty }).catch(() => {});
    }
  });
  events.on('open', update);
  events.on('select', hint);
  events.on('base', update);
  events.on('restore', update);
  viewEvents.on('zoom', (z) => {
    const pct = `${Math.round(z * 100)}%`;
    $('#btnZoomReset').textContent = pct;
    $('#stZoom').textContent = pct;
  });
  window.addEventListener('beforeunload', (e) => {
    if (!isDesktop() && isDirty()) { e.preventDefault(); e.returnValue = ''; }
  });
  update();
}

// ── boot ───────────────────────────────────────────────────────────────────

async function boot() {
  translate();
  try {
    await loadState();
  } catch (err) {
    toastError(err);
    return;
  }
  await loadFonts();
  view.init($('#stage'), $('#view'));
  initTextEditor($('#textEditor'));
  initLibrary($('#library'), { open: openPath });
  initProps($('#props'));
  initTemplates($('#templates'));
  wireTopbar();
  wireStatus();
  wireKeyboard();
  wireFileDrop();
  wirePaste();

  // A file given on the command line, or by a second launch.
  const takeOpen = async () => {
    const path = await call('app.takeOpen').catch(() => '');
    if (path) openPath(path);
  };
  onEvent('open-file', takeOpen);
  takeOpen();
}

boot();

// For checks from the developer console and tests.
window.editor = { doc, view, openPath, placeImage, addText, events, select };
