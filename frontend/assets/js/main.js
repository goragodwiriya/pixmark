// Start-up and wiring: topbar, tool strip, keyboard, dropping and pasting.

import { app, call, loadState, isDesktop, onEvent } from './api.js';
import { t, translate, lang } from './i18n.js';
import { $, $$, toast, toastError, modal } from './ui.js';
import { blobToDataURL, escapeHtml, isProjectFile } from './util.js';
import { loadFonts, loadUsedGoogleFonts, setFontGroupLabels } from './fonts.js';
import {
  doc, events, isDirty, undo, redo, canUndo, canRedo, selected, select, commit,
  closeDoc,
} from './editor/doc.js';
import { view, viewEvents } from './editor/view.js';
import { tool, setTool, toolEvents, settings, setSetting } from './editor/tools.js';
import { initTextEditor, isEditing, commitEdit, startEdit } from './editor/text-edit.js';
import * as picked from './editor/selection.js';
import { addText, addDate, placeImage, rotateBase, applyCrop, smartCopyCanvas } from './editor/actions.js';
import {
  openPath, openBlob, openDialog, pickImages, pickForSlot, openUrl, pastePicture, pasteFromClipboard, confirmDiscard,
} from './editor/open.js';
import { saveProject } from './editor/project.js';
import { previewEvents } from './editor/preview.js';
import { loadPlugins } from './editor/plugins.js';
import { initOpenRouter } from './editor/openrouter.js';
import { initLibrary, linkFolder, refreshLibrary, syncLibrary } from './panels/library.js';
import { initRail, showPanel, currentPanel } from './panels/rail.js';
import './panels/doc-panels.js';
import './panels/develop-panels.js';
import './panels/object-panels.js';
import { saveDialog, copyCanvas } from './dialogs/save.js';
import { openBatch } from './dialogs/batch.js';
import { printDialog, printNow } from './dialogs/print.js';
import { scanDialog } from './dialogs/scan.js';
import { newDesign } from './dialogs/new-design.js';

// The order of the rail: imports above register panels in file order, so
// the rail is sorted here into the order people use them.
const RAIL_ORDER = ['layers', 'crop', 'resize', 'adjust', 'enhance', 'filters', 'effects', 'text', 'image', 'shapes', 'lines', 'annotate', 'draw', 'watermark', 'background', 'stamps', 'export', 'history', 'info', 'ai'];

// ── drop and paste ─────────────────────────────────────────────────────────

/** Files dropped from the file manager: real paths, through Wails. */
function wireFileDrop() {
  window.runtime?.OnFileDrop?.(async (x, y, paths) => {
    $('#dropHint').hidden = true;
    try {
      const files = await call('file.allow', { paths });
      if (!files.length) return toast(t('drop.none'), { type: 'error' });
      const onStage = view.isOverStage(x, y);
      const work = files.find((f) => isProjectFile(f.name));
      if (work) return openPath(work.path);
      if (!doc.open || !onStage) return openPath(files[0].path, files[0].mod);
      const at = view.clientToWorld(x, y);
      // One after the other: the first may fill the empty slot under the pointer.
      for (const [i, f] of files.entries()) await placeImage(f.path, { version: f.mod, at: { x: at.x + i * 24, y: at.y + i * 24 }, name: f.name });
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
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/') || isProjectFile(f.name));
    if (!file) return;
    if (doc.open && !isProjectFile(file.name) && view.isOverStage(e.clientX, e.clientY)) {
      blobToDataURL(file).then((url) => placeImage(url, { at: view.clientToWorld(e.clientX, e.clientY), name: file.name }));
    } else {
      openBlob(file, file.name);
    }
  });
}

let pasteNew = false;

function wirePaste() {
  document.addEventListener('paste', async (e) => {
    if (isDesktop()) return; // Ctrl+V asks Go instead (see wireKeyboard)
    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    if ($('#modalRoot').children.length) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    const blob = item.getAsFile();
    if (!blob) return;
    const forceNew = pasteNew;
    pasteNew = false;
    pastePicture(blob, { forceNew });
  });

  $('#fileInput').addEventListener('change', async (e) => {
    const input = e.target;
    const file = input.files[0];
    const place = input.dataset.place;
    delete input.dataset.place;
    if (place === 'return') return; // pickImages reads it
    const files = [...input.files];
    input.value = '';
    if (!file) return;
    if (place && doc.open) {
      for (const f of files) await placeImage(await blobToDataURL(f), { name: f.name }).catch(toastError);
    } else {
      openBlob(file, file.name);
    }
  });
}

// ── keyboard ───────────────────────────────────────────────────────────────

// The side panel each tool-strip button brings up.
const TOOL_PANELS = {
  select: 'layers', text: 'text', shape: 'shapes', line: 'lines', note: 'annotate', draw: 'draw', erase: 'draw', picker: 'draw',
  image: 'image', date: 'text', crop: 'crop', 'rotate-left': 'crop', 'rotate-right': 'crop',
};

const TOOL_KEYS = { v: 'select', t: 'text', u: 'shape', a: 'line', l: 'line', n: 'note', b: 'draw', e: 'erase', i: 'picker', c: 'crop' };

/** Put the picture away (asking first if it has unsaved changes): back to the start screen. */
async function closePicture() {
  if (!doc.open || !(await confirmDiscard())) return;
  if (view.cropping) view.cancelCrop();
  setTool('select');
  closeDoc();
}

/** Ctrl+S and the Save button: a design or work file is saved as such, a picture as a picture. */
const save = () => (doc.isProject ? saveProject() : saveDialog());

async function smartCopy() {
  if (!doc.open) return;
  try { await copyCanvas(await smartCopyCanvas()); } catch (err) { toastError(err); }
}

function wireKeyboard() {
  document.addEventListener('keydown', (e) => {
    if ($('#modalRoot').children.length) return;
    const tag = e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 's') { e.preventDefault(); return e.shiftKey ? saveProject({ as: true }) : save(); }
    if (mod && key === 'n') { e.preventDefault(); return newDesign(); }
    if (mod && key === 'e') { e.preventDefault(); return showPanel('export', { user: true }); }
    if (mod && key === 'p') { e.preventDefault(); return (e.shiftKey ? printDialog() : printNow()).catch(toastError); }
    if (mod && key === 'o') { e.preventDefault(); return openDialog(); }
    if (mod && key === 'w') { e.preventDefault(); return closePicture(); }
    if (typing) return;
    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); return undo(); }
    if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); return redo(); }
    if (mod && key === 'c') { e.preventDefault(); return smartCopy(); }
    if (mod && key === 'v' && isDesktop()) { e.preventDefault(); return pasteFromClipboard({ forceNew: e.shiftKey }); }
    if (mod && key === 'v' && e.shiftKey) { pasteNew = true; setTimeout(() => { pasteNew = false; }, 800); return; }
    if (!doc.open) return;

    if (view.cropping) {
      if (e.key === 'Enter') { e.preventDefault(); applyCrop().then(() => setTool('select')); return; }
      if (e.key === 'Escape') { e.preventDefault(); view.cancelCrop(); return; }
    }
    const l = selected();
    const any = doc.selectedIds.length > 0;
    if (mod && key === 'd' && any) { e.preventDefault(); picked.duplicate(); return; }
    if (mod && key === 'a') { e.preventDefault(); if (!view.cropping) { setTool('select'); picked.selectAll(); } return; }
    if (mod && key === 'g') { e.preventDefault(); if (e.shiftKey) picked.ungroup(); else picked.group(); return; }
    if (mod && key === '0') { e.preventDefault(); view.fit(); return; }
    if (mod && (key === '=' || key === '+')) { e.preventDefault(); view.zoomBy(1.25); return; }
    if (mod && key === '-') { e.preventDefault(); view.zoomBy(0.8); return; }
    if (mod) return;

    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (any) { e.preventDefault(); picked.remove(); }
        return;
      case 'Escape':
        if (tool() !== 'select') setTool('select');
        else picked.stepOut();
        return;
      case 'Enter':
        if (l && l.type === 'text') { e.preventDefault(); startEdit(l.id); }
        return;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
        if (!any) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        picked.nudge(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
        return;
      }
      case ']': picked.order('up'); return;
      case '[': picked.order('down'); return;
      case '+': case '=': view.zoomBy(1.25); return;
      case '-': view.zoomBy(0.8); return;
      case '0': view.fit(); return;
      case '1': view.zoomTo(1); return;
      case '\\': if (!e.repeat) setCompare(true); return;
    }
    if (TOOL_KEYS[key]) {
      e.preventDefault();
      if (key === 't' && tool() === 'text') return addText();
      setTool(TOOL_KEYS[key]);
      return;
    }
    if (key === 'g') view.toggleAid('grid');
    else if (key === 'r') view.toggleAid('rulers');
    else if (key === 'm') view.toggleAid('nav');
    else if (key === 'd') addDate();
  });
  document.addEventListener('keyup', (e) => { if (e.key === '\\') setCompare(false); });
}

// ── view aids ──────────────────────────────────────────────────────────────

function setCompare(on) {
  view.setCompare(on);
  $('#btnCompare').classList.toggle('active', on);
}

function wireViewAids() {
  const show = (aids) => {
    $('#btnGrid').classList.toggle('active', !!aids.grid);
    $('#btnRulers').classList.toggle('active', !!aids.rulers);
    $('#btnNav').classList.toggle('active', !!aids.nav);
  };
  show(view.aids);
  viewEvents.on('aids', show);
  $('#btnGrid').onclick = () => view.toggleAid('grid');
  $('#btnRulers').onclick = () => view.toggleAid('rulers');
  $('#btnNav').onclick = () => view.toggleAid('nav');
  const cmp = $('#btnCompare');
  cmp.addEventListener('pointerdown', (e) => { cmp.setPointerCapture(e.pointerId); setCompare(true); });
  cmp.addEventListener('pointerup', () => setCompare(false));
  cmp.addEventListener('pointercancel', () => setCompare(false));
  previewEvents.on('busy', (busy) => $('#busy').classList.toggle('on', busy));
}

// ── topbar, tools, status ──────────────────────────────────────────────────

/** A menu under an arrow button; run(name) gets the data-<attr> of the item clicked. */
function wireMenu(button, menu, attr, run) {
  const close = () => { menu.hidden = true; document.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (!menu.contains(e.target) && !button.contains(e.target)) close(); };
  button.onclick = () => {
    menu.hidden = !menu.hidden;
    if (!menu.hidden) document.addEventListener('pointerdown', outside, true);
  };
  menu.addEventListener('click', async (e) => {
    const b = e.target.closest(`[data-${attr}]`);
    if (!b) return;
    close();
    try { await run(b.dataset[attr]); } catch (err) { toastError(err); }
  });
}

function wireOpenMenu() {
  wireMenu($('#btnOpenMore'), $('#openMenu'), 'open', async (name) => {
    switch (name) {
      case 'design': await newDesign(); break;
      case 'file': await openDialog(); break;
      case 'url': await openUrl(); break;
      case 'clipboard': await pasteFromClipboard(); break;
      case 'scan': await scanDialog(); break;
      case 'layer': await pickImages(); break;
      case 'batch': openBatch(); break;
    }
  });
  wireMenu($('#btnSaveMore'), $('#saveMenu'), 'save', async (name) => {
    if (name === 'image') await saveDialog();
    else await saveProject({ as: name === 'project-as' });
  });
}

function wireTopbar() {
  $('#btnOpen').onclick = openDialog;
  $('#emptyOpen').onclick = openDialog;
  $('#emptyLink').onclick = linkFolder;
  $('#emptyUrl').onclick = openUrl;
  $('#emptyScan').onclick = () => scanDialog().catch(toastError);
  $('#emptyPaste').onclick = () => pasteFromClipboard();
  $('#emptyDesign').onclick = () => newDesign();
  $('#btnSave').onclick = save;
  $('#btnClose').onclick = closePicture;
  $('#btnExport').onclick = () => showPanel('export', { user: true });
  $('#btnCopy').onclick = smartCopy;
  $('#btnPrint').onclick = () => printNow().catch(toastError);
  $('#btnPrintSetup').onclick = () => printDialog().catch(toastError);
  $('#btnUndo').onclick = undo;
  $('#btnRedo').onclick = redo;
  $('#btnZoomIn').onclick = () => view.zoomBy(1.25);
  $('#btnZoomOut').onclick = () => view.zoomBy(0.8);
  $('#btnZoomReset').onclick = () => view.zoomTo(1);
  $('#btnFit').onclick = () => view.fit();
  $('#libMode').addEventListener('click', (e) => { const b = e.target.closest('[data-lib-mode]'); if (b && !b.disabled) setLibMode(b.dataset.libMode); });
  wireOpenMenu();

  const themeIcon = () => {
    const dark = document.documentElement.dataset.theme !== 'light';
    $('#btnTheme use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
  };
  themeIcon();
  $('#btnTheme').onclick = () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    themeIcon();
    view.render();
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
    const name = b.dataset.tool;
    const run = {
      image: () => pickImages().catch(toastError),
      date: () => { setTool('select'); addDate(); },
      'rotate-left': () => rotateBase(-1).catch(toastError),
      'rotate-right': () => rotateBase(1).catch(toastError),
      text: () => (tool() === 'text' ? addText() : setTool('text')),
    }[name];
    if (run) run(); else setTool(name);
    // The side follows the button, so its settings and buttons are in sight.
    const panel = TOOL_PANELS[name];
    if (panel && doc.open) showPanel(panel, { user: true, crop: name === 'crop' });
  });
  const showTool = (name) => $$('#toolStrip [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === name));
  toolEvents.on('tool', (name) => { showTool(name); hint(); });
  showTool(tool());

  viewEvents.on('crop', () => hint());
  viewEvents.on('dblclick-empty', (p) => addText(p));
  viewEvents.on('text-at', (p) => addText(p));
  viewEvents.on('dblclick-layer', (l) => {
    if (l.type === 'image') showPanel('image');
  });
  viewEvents.on('fill-slot', (l) => pickForSlot(l.id));
  viewEvents.on('pick', async ({ hex }) => {
    setSetting('draw', 'color', hex);
    const l = selected();
    try { await navigator.clipboard.writeText(hex); } catch { /* fine */ }
    toast(t('pick.done', { hex }), { type: 'ok' });
    setTool(l?.type === 'path' ? 'select' : 'draw');
  });
}

function hint() {
  let key = 'hint.empty';
  if (doc.open) {
    const l = selected();
    const tl = tool();
    if (view.cropping) key = 'hint.crop';
    else if (tl !== 'select') key = `hint.tool_${tl}`;
    else if (doc.selectedIds.length > 1) key = 'hint.many';
    else key = !l ? 'hint.doc' : l.type === 'text' ? 'hint.text' : l.type === 'line' ? 'hint.line' : 'hint.image';
    if (isEditing()) key = 'hint.typing';
  }
  $('#stHint').textContent = t(key);
}

function wireStatus() {
  let lastTitle = '';
  $('#stSize').addEventListener('click', () => { if (doc.open) showPanel('resize', { user: true }); });
  const update = () => {
    const open = doc.open;
    $('#empty').hidden = open;
    $('#toolStrip').hidden = !open;
    $('#viewAids').hidden = !open;
    $('#btnClose').hidden = !open;
    for (const id of ['#btnSave', '#btnSaveMore', '#btnCopy', '#btnExport', '#btnPrint', '#btnPrintSetup']) $(id).disabled = !open;
    $('#btnUndo').disabled = !canUndo();
    $('#btnRedo').disabled = !canRedo();
    $('#stFile').textContent = open ? (doc.project || doc.path || doc.name) + (isDirty() ? ' •' : '') : '';
    $('#stFile').title = doc.project || doc.path || '';
    $('#btnSave').title = t(doc.isProject ? 'top.save_project_hint' : 'top.save_hint');
    $('#stSize').textContent = open ? `${doc.width} × ${doc.height}` : '';
    const title = open ? `${isDirty() ? '• ' : ''}${doc.name} — Pixmark` : 'Pixmark';
    if (title !== lastTitle) {
      document.title = title;
      window.runtime?.WindowSetTitle?.(title);
      lastTitle = title;
    }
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
  setFontGroupLabels({ bundled: t('font.bundled'), system: t('font.system'), google: t('font.google') });
  try {
    await loadState();
  } catch (err) {
    toastError(err);
    return;
  }
  await loadFonts();
  loadUsedGoogleFonts();
  view.init($('#stage'), $('#view'), $('#navigator'));
  initTextEditor($('#textEditor'));
  initLibrary($('#library'), { open: openPath, setMode: setLibMode, placed: () => setLibMode('back') });
  initLibMode();
  initRail($('#rail'), $('#panelHost'), RAIL_ORDER);
  wireTopbar();
  wireViewAids();
  wireStatus();
  wireKeyboard();
  wireFileDrop();
  wirePaste();
  initOpenRouter();
  loadPlugins();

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
window.editor = { doc, view, openPath, placeImage, addText, events, select, setTool, tool, showPanel, currentPanel, settings };
export { escapeHtml, modal };

// ── library modes ──────────────────────────────────────────────────────────
// side (the main view): the library column beside the picture (drag a
// signature onto it) · hidden: the picture gets the room · full: only the
// library, to find and pick a picture. Every mode can be picked at any time,
// with or without a picture. Full screen is a trip: opening or placing a
// picture goes back to side or hidden, whichever was in use.

const LIB_KEY = 'pixmark.library';
let libSide = localStorage.getItem(LIB_KEY) === 'hidden' ? 'hidden' : 'side';

function setLibMode(mode) {
  if (mode === 'back') mode = libSide;
  if (mode !== 'full') { libSide = mode; localStorage.setItem(LIB_KEY, mode); }
  const main = $('.main');
  // Hidden and side give the picture a different width: fit it again. Back
  // from full screen the width is what it was, so the zoom stays.
  const was = main.classList.contains('lib-full') ? 'full' : main.classList.contains('lib-hidden') ? 'hidden' : 'side';
  if (doc.open && was !== 'full' && mode !== 'full' && was !== mode) requestAnimationFrame(() => requestAnimationFrame(() => view.fit())); // after the resize observer
  main.classList.toggle('lib-hidden', mode === 'hidden');
  main.classList.toggle('lib-full', mode === 'full');
  $('#libMode').querySelectorAll('[data-lib-mode]').forEach((b) => b.classList.toggle('active', b.dataset.libMode === mode));
  syncLibrary();
}

function initLibMode() {
  setLibMode(libSide);
  // A picture opened from anywhere (library, Open, paste, URL, drop) shows it.
  events.on('open', () => {
    if (doc.open && $('.main').classList.contains('lib-full')) setLibMode('back');
    else syncLibrary();
  });
}
