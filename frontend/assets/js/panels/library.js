// The library: a view onto folders the user linked, plus starred, tagged and
// recently opened files. Nothing is imported or copied - every card is the
// real file, and the Go side tells us when a folder on screen changes.

import { app, call, thumbUrl, onEvent } from '../api.js';
import { t } from '../i18n.js';
import { $, icon, toast, toastError, promptDialog, confirmDialog, modal } from '../ui.js';
import { escapeHtml, basename, dirname, formatBytes, isProjectFile } from '../util.js';
import { doc } from '../editor/doc.js';
import { view } from '../editor/view.js';
import { placeImage } from '../editor/actions.js';

const lib = {
  root: null,
  where: { kind: 'recent' }, // {kind: 'fav'|'recent'}, {kind: 'tag', tag} or {kind: 'root', id, dir}
  entries: [],
  filter: '',
  open: null, // (path, mod) => opens a picture; set by main.js
};

export function initLibrary(root, { open, setMode, placed }) {
  lib.root = root;
  lib.open = open;
  lib.setMode = setMode;
  lib.placed = placed;
  root.innerHTML = `
    <div class="lib-sources" id="libSources"></div>
    <div class="lib-browser">
      <div class="lib-head">
        <button class="icon-btn small" id="libUp" title="${escapeHtml(t('lib.up'))}">${icon('back')}</button>
        <div class="crumbs" id="libCrumbs"></div>
        <button class="icon-btn small" id="libClear" title="${escapeHtml(t('lib.clear_recent'))}" hidden>${icon('trash')}</button>
        <button class="icon-btn small" id="libRefresh" title="${escapeHtml(t('lib.refresh'))}">${icon('refresh')}</button>
      </div>
      <div class="lib-search">${icon('search')}<input type="search" id="libFilter" placeholder="${escapeHtml(t('lib.filter'))}">
        <div class="seg lib-size" id="libSize" title="${escapeHtml(t('lib.thumb_size'))}"><button data-size="S">S</button><button data-size="M">M</button><button data-size="L">L</button></div></div>
      <div class="lib-grid" id="libGrid"></div>
    </div>`;
  $('#libFilter').addEventListener('input', (e) => { lib.filter = e.target.value.trim().toLowerCase(); renderGrid(); });
  $('#libRefresh').onclick = () => load();
  $('#libClear').onclick = clearRecent;
  // Card size as columns: three to see many files, one to tell pictures apart.
  // Full screen fills the width with cards of about this size instead.
  const SIZES = { S: 3, M: 2, L: 1 };
  const MIN = { S: '140px', M: '210px', L: '320px' };
  const setSize = (k) => {
    lib.root.style.setProperty('--lib-cols', SIZES[k] || SIZES.M);
    lib.root.style.setProperty('--lib-min', MIN[k] || MIN.M);
    $('#libSize').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.size === k));
    localStorage.setItem('img-editor.thumb-size', k);
  };
  $('#libSize').addEventListener('click', (e) => { const b = e.target.closest('[data-size]'); if (b) setSize(b.dataset.size); });
  setSize(localStorage.getItem('img-editor.thumb-size') || 'M');
  $('#libUp').onclick = up;
  $('#libSources').addEventListener('click', onSourceClick);
  $('#libCrumbs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dir]');
    if (b) go({ ...lib.where, dir: b.dataset.dir });
  });
  wireGrid($('#libGrid'));

  onEvent('library:changed', (dir) => {
    if (lib.where.kind === 'root' && samePath(dir, lib.where.dir)) load({ quiet: true });
  });
  window.addEventListener('focus', () => { if (app.mode === 'serve') load({ quiet: true }); });

  const roots = app.settings.roots || [];
  if (!(app.settings.recent || []).length && roots.length) lib.where = { kind: 'root', id: roots[0].id, dir: roots[0].path };
  renderSources();
  load();
}

const samePath = (a, b) => (app.os === 'windows' ? String(a).toLowerCase() === String(b).toLowerCase() : a === b);

// ── sources ────────────────────────────────────────────────────────────────

function renderSources() {
  const s = app.settings;
  const w = lib.where;
  const item = (attrs, ic, name, extra = '', active = false) =>
    `<div class="src ${active ? 'active' : ''}" ${attrs}>${ic}<span class="name">${escapeHtml(name)}</span>${extra}</div>`;
  $('#libSources').innerHTML = `
    <div class="lib-title"><span>${escapeHtml(t('lib.title'))}</span><span class="lib-title-btns">
      <button class="icon-btn small" data-cache title="${escapeHtml(t('cache.title'))}" aria-label="${escapeHtml(t('cache.title'))}">${icon('sliders')}</button>
      <button class="icon-btn small" data-mode="full" data-lib-side-only title="${escapeHtml(t('lib.mode_full'))}">${icon('fullscreen')}</button>
      <button class="icon-btn small" data-mode="hidden" data-lib-side-only title="${escapeHtml(t('lib.mode_hidden'))}">${icon('back')}</button>
      <button class="icon-btn small" data-mode="back" data-lib-full-only title="${escapeHtml(t('lib.back_to_picture'))}">${icon('close')}</button></span></div>
    ${item('data-src="fav"', icon('star', 'i-star'), t('lib.favorites'), `<span class="count">${s.favorites.length || ''}</span>`, w.kind === 'fav')}
    ${item('data-src="recent"', icon('clock'), t('lib.recent'), '', w.kind === 'recent')}
    ${s.roots.map((r) => item(`data-src="root" data-id="${r.id}" title="${escapeHtml(r.path)}"`, icon('folder'), r.name,
      `<button class="icon-btn small" data-root-menu="${r.id}" title="${escapeHtml(t('lib.folder_menu'))}">${icon('more')}</button>`,
      w.kind === 'root' && w.id === r.id)).join('')}
    <button class="btn small block lib-link" data-link>${icon('plus')}<span>${escapeHtml(t('lib.link'))}</span></button>
    <div class="lib-title lib-tags-title"><span>${escapeHtml(t('lib.tags'))}</span></div>
    ${allTags().map(({ name, count }) => item(`data-src="tag" data-tag="${escapeHtml(name)}"`, icon('tag'), name,
      `<span class="count">${count}</span><button class="icon-btn small" data-tag-menu="${escapeHtml(name)}" title="${escapeHtml(t('lib.tag_menu'))}">${icon('more')}</button>`,
      w.kind === 'tag' && sameTag(w.tag, name))).join('') || `<p class="hint lib-tags-hint">${escapeHtml(t('lib.no_tags'))}</p>`}`;
}

// ── tags ───────────────────────────────────────────────────────────────────

const sameTag = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** The tags of one file (paths match case-insensitively on Windows). */
function tagsOf(path) {
  const all = app.settings.tags || {};
  if (all[path]) return all[path];
  const key = Object.keys(all).find((p) => samePath(p, path));
  return key ? all[key] : [];
}

/** Every tag in use with how many files carry it, A to Z. */
function allTags() {
  const seen = new Map();
  for (const tags of Object.values(app.settings.tags || {})) {
    for (const name of tags) {
      const k = name.toLowerCase();
      const e = seen.get(k) || { name, count: 0 };
      e.count++;
      seen.set(k, e);
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, app.settings.language || 'th'));
}

const splitTags = (text) => text.split(/[,،、\n]/).map((x) => x.trim()).filter(Boolean);

async function saveTags(path, tags) {
  app.settings.tags = await call('lib.setTags', { path, tags });
  afterTagChange();
}

function afterTagChange() {
  const w = lib.where;
  if (w.kind === 'tag' && !allTags().some((x) => sameTag(x.name, w.tag))) return go({ kind: 'recent' });
  renderSources();
  if (w.kind === 'tag') load({ quiet: true });
  else renderGrid();
}

/** Tag one picture: type tags, or click ones already in use. */
async function editTags(path) {
  const current = tagsOf(path);
  const known = allTags();
  let input;
  const v = await modal({
    title: t('lib.tags_of', { name: basename(path) }),
    body: `<input type="text" id="tagInput" value="${escapeHtml(current.join(', '))}" placeholder="${escapeHtml(t('lib.tags_placeholder'))}">
      <p class="hint">${escapeHtml(t('lib.tags_hint'))}</p>
      ${known.length ? `<div class="tag-picks">${known.map(({ name }) =>
        `<button type="button" class="tag-chip" data-pick="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('')}</div>` : ''}`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('common.save'), value: 'ok', primary: true },
    ],
    onOpen: (root) => {
      input = $('#tagInput', root);
      const mark = () => {
        const now = splitTags(input.value);
        root.querySelectorAll('[data-pick]').forEach((b) => b.classList.toggle('on', now.some((x) => sameTag(x, b.dataset.pick))));
      };
      input.addEventListener('input', mark);
      root.querySelector('.tag-picks')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pick]');
        if (!b) return;
        const now = splitTags(input.value);
        const next = now.some((x) => sameTag(x, b.dataset.pick)) ? now.filter((x) => !sameTag(x, b.dataset.pick)) : [...now, b.dataset.pick];
        input.value = next.join(', ');
        mark();
        input.focus();
      });
      mark();
    },
  });
  if (v !== 'ok') return;
  try { await saveTags(path, splitTags(input.value)); } catch (err) { toastError(err); }
}

async function tagMenu(name) {
  const choice = await modal({
    title: `#${name}`,
    body: `<p class="hint">${escapeHtml(t('lib.tag_menu_hint'))}</p>`,
    buttons: [
      { label: t('lib.tag_delete'), value: 'delete', danger: true },
      { label: t('lib.tag_rename'), value: 'rename', primary: true },
    ],
  });
  try {
    if (choice === 'rename') {
      const to = await promptDialog(t('lib.tag_rename'), name);
      if (!to || to === name) return;
      app.settings.tags = await call('lib.renameTag', { from: name, to });
      if (lib.where.kind === 'tag' && sameTag(lib.where.tag, name)) lib.where = { kind: 'tag', tag: to.trim() };
      afterTagChange();
    } else if (choice === 'delete') {
      const n = allTags().find((x) => sameTag(x.name, name))?.count || 0;
      if (!(await confirmDialog(t('lib.tag_delete_confirm', { name, n }), { ok: t('lib.tag_delete'), danger: true }))) return;
      app.settings.tags = await call('lib.deleteTag', { tag: name });
      afterTagChange();
    }
  } catch (err) { toastError(err); }
}

async function cacheDialog() {
  const stats = await call('lib.cache');
  const size = formatBytes(stats.bytes);
  const choice = await modal({
    title: t('cache.title'),
    body: `<p>${escapeHtml(t('cache.used', { count: stats.count, size }))}</p>
      <label class="row"><span>${escapeHtml(t('cache.limit'))}</span>
        <select class="grow" id="cacheLimit">${[64, 128, 256, 512, 1024].map((mib) =>
          `<option value="${mib}" ${stats.limitMiB === mib ? 'selected' : ''}>${mib} MiB</option>`).join('')}</select></label>
      <p class="hint">${escapeHtml(t('cache.hint'))}</p>`,
    buttons: [
      { label: t('cache.clear'), danger: true, value: 'clear' },
      { label: t('common.cancel'), value: null },
      { label: t('common.save'), primary: true, value: 'save',
        before: async (root) => {
          try {
            const mib = Number($('#cacheLimit', root).value);
            if (mib !== stats.limitMiB) await call('lib.cacheLimit', { mib });
            app.settings.cacheMiB = mib;
          } catch (err) { toastError(err); return false; }
        } },
    ],
  });
  if (choice === 'clear' && await confirmDialog(t('cache.confirm'), { ok: t('cache.clear'), danger: true })) {
    await call('lib.clearCache');
    toast(t('cache.cleared'), { type: 'ok' });
  }
}

async function onSourceClick(e) {
  if (e.target.closest('[data-cache]')) return cacheDialog().catch(toastError);
  const mode = e.target.closest('[data-mode]');
  if (mode) return lib.setMode?.(mode.dataset.mode);
  if (e.target.closest('[data-link]')) return linkFolder();
  const menu = e.target.closest('[data-root-menu]');
  if (menu) return rootMenu(menu.dataset.rootMenu);
  const tagBtn = e.target.closest('[data-tag-menu]');
  if (tagBtn) return tagMenu(tagBtn.dataset.tagMenu);
  const src = e.target.closest('[data-src]');
  if (!src) return;
  if (src.dataset.src === 'root') {
    const r = app.settings.roots.find((x) => x.id === src.dataset.id);
    if (r) go({ kind: 'root', id: r.id, dir: r.path });
  } else {
    go(src.dataset.src === 'tag' ? { kind: 'tag', tag: src.dataset.tag } : { kind: src.dataset.src });
  }
}

export async function linkFolder() {
  try {
    let path = '';
    if (app.mode === 'serve') {
      path = await promptDialog(t('lib.link_path'), app.home, { title: t('lib.link') });
      if (!path) return;
    }
    const res = await call('lib.addRoot', { path });
    if (!res || res.cancelled) return;
    app.settings.roots = res.roots;
    go({ kind: 'root', id: res.root.id, dir: res.root.path });
    toast(t('lib.linked', { name: res.root.name }), { type: 'ok' });
  } catch (err) { toastError(err); }
}

async function rootMenu(id) {
  const r = app.settings.roots.find((x) => x.id === id);
  if (!r) return;
  const { modal } = await import('../ui.js');
  const choice = await modal({
    title: r.name,
    body: `<p class="hint">${escapeHtml(r.path)}</p>`,
    buttons: [
      { label: t('lib.unlink'), value: 'unlink', danger: true },
      { label: t('lib.reveal'), value: 'reveal' },
      { label: t('lib.rename'), value: 'rename', primary: true },
    ],
  });
  try {
    if (choice === 'rename') {
      const name = await promptDialog(t('lib.rename'), r.name);
      if (!name) return;
      app.settings.roots = await call('lib.renameRoot', { id, name });
      renderSources();
      if (lib.where.id === id) renderCrumbs();
    } else if (choice === 'unlink') {
      if (!(await confirmDialog(t('lib.unlink_confirm', { name: r.name }), { ok: t('lib.unlink'), danger: true }))) return;
      app.settings.roots = await call('lib.removeRoot', { id });
      if (lib.where.id === id) go({ kind: 'recent' });
      else renderSources();
    } else if (choice === 'reveal') {
      await call('lib.reveal', { path: r.path });
    }
  } catch (err) { toastError(err); }
}

// ── navigation ─────────────────────────────────────────────────────────────

function go(where) {
  lib.where = where;
  lib.filter = '';
  $('#libFilter').value = '';
  renderSources();
  load();
}

function up() {
  const w = lib.where;
  if (w.kind !== 'root') return;
  const r = app.settings.roots.find((x) => x.id === w.id);
  if (!r || samePath(w.dir, r.path)) return;
  go({ ...w, dir: dirname(w.dir) });
}

async function load({ quiet = false } = {}) {
  if (!lib.root?.isConnected) return; // the page is going away
  const w = lib.where;
  renderCrumbs();
  try {
    if (w.kind === 'root') {
      const res = await call('lib.list', { dir: w.dir });
      lib.entries = res.entries;
      call('lib.watch', { dir: w.dir }).catch(() => {});
    } else {
      const fresh = await call('app.state');
      app.settings = fresh.settings;
      const paths = w.kind === 'fav' ? app.settings.favorites
        : w.kind === 'tag' ? Object.keys(app.settings.tags || {}).filter((p) => tagsOf(p).some((x) => sameTag(x, w.tag)))
          .sort((a, b) => basename(a).localeCompare(basename(b)))
          : app.settings.recent;
      lib.entries = (await call('lib.files', { paths })).map((f) => ({ ...f, dir: false }));
      call('lib.watch', { dir: '' }).catch(() => {});
      renderSources();
    }
  } catch (err) {
    lib.entries = [];
    if (!quiet) toastError(err);
  }
  renderGrid();
}

export const refreshLibrary = () => load({ quiet: true });

/** The full-screen library's "back to the picture" button follows whether a picture is open. */
export const syncLibrary = () => renderSources();

function renderCrumbs() {
  const w = lib.where;
  const box = $('#libCrumbs');
  $('#libUp').disabled = true;
  if (w.kind !== 'root') {
    box.innerHTML = `<button>${escapeHtml(w.kind === 'tag' ? `#${w.tag}` : t(w.kind === 'fav' ? 'lib.favorites' : 'lib.recent'))}</button>`;
    return;
  }
  const r = app.settings.roots.find((x) => x.id === w.id);
  if (!r) { box.innerHTML = ''; return; }
  const rel = w.dir.slice(r.path.length).split(/[\\/]/).filter(Boolean);
  let path = r.path;
  const parts = [`<button data-dir="${escapeHtml(r.path)}">${escapeHtml(r.name)}</button>`];
  for (const name of rel) {
    path = path.replace(/[\\/]+$/, '') + app.sep + name;
    parts.push(`<span class="slash">/</span><button data-dir="${escapeHtml(path)}">${escapeHtml(name)}</button>`);
  }
  box.innerHTML = parts.join('');
  box.scrollLeft = box.scrollWidth;
  $('#libUp').disabled = rel.length === 0;
}

// ── grid ───────────────────────────────────────────────────────────────────

function renderGrid() {
  const grid = $('#libGrid');
  $('#libClear').hidden = lib.where.kind !== 'recent' || !lib.entries.length;
  const favs = new Set(app.settings.favorites || []);
  // The search box finds names and tags ("#card" or just "card").
  const q = lib.filter.replace(/^#/, '');
  const list = lib.entries.filter((e) => !q || e.name.toLowerCase().includes(q)
    || (!e.dir && tagsOf(e.path).some((x) => x.toLowerCase().includes(q))));
  if (!list.length) {
    const msg = lib.filter ? t('lib.no_match')
      : lib.where.kind === 'fav' ? t('lib.no_favorites')
        : lib.where.kind === 'recent' ? t('lib.no_recent')
          : lib.where.kind === 'tag' ? t('lib.no_tagged') : t('lib.no_images');
    grid.innerHTML = `<div class="lib-empty">${escapeHtml(msg)}</div>`;
    return;
  }
  const showFolder = lib.where.kind !== 'root';
  grid.innerHTML = list.map((e) => {
    const name = escapeHtml(e.name);
    const path = escapeHtml(e.path);
    if (e.dir) {
      return `<div class="card folder" data-dir="${path}" title="${name}"><div class="thumb">${icon('folder')}</div><div class="label">${name}</div></div>`;
    }
    if (e.missing) {
      return `<div class="card missing" data-missing="${path}" title="${path}">
        <div class="thumb">${icon('image')}</div><div class="label">${name}</div>
        <div class="actions"><button data-forget title="${escapeHtml(t('lib.forget'))}" class="on">${icon('close', 'icon-sm')}</button></div></div>`;
    }
    const fav = favs.has(e.path);
    const tags = tagsOf(e.path);
    const work = isProjectFile(e.name);
    const title = showFolder ? `${e.name}\n${dirname(e.path)}` : e.name;
    return `<div class="card" data-path="${path}" data-mod="${e.mod || 0}" title="${escapeHtml(title)}">
      <div class="thumb"><img loading="lazy" decoding="async" src="${thumbUrl(e.path, e.mod)}" alt=""></div>
      ${work ? `<span class="badge">${escapeHtml(t('lib.work_file'))}</span>` : ''}
      <div class="label">${name}</div>
      ${tags.length ? `<div class="tags">${tags.map((x) => `<button class="tag-chip" data-tag-chip="${escapeHtml(x)}" title="#${escapeHtml(x)}">${escapeHtml(x)}</button>`).join('')}</div>` : ''}
      ${fav && !showFolder ? `<span class="pin">${icon('star')}</span>` : ''}
      <div class="actions">
        ${lib.where.kind === 'recent' ? `<button data-forget title="${escapeHtml(t('lib.forget_recent'))}">${icon('close', 'icon-sm')}</button>` : ''}
        <button data-tags title="${escapeHtml(t('lib.edit_tags'))}">${icon('tag', 'icon-sm')}</button>
        <button class="star ${fav ? 'on' : ''}" data-star title="${escapeHtml(t(fav ? 'lib.unstar' : 'lib.star'))}">${icon('star', 'icon-sm')}</button>
        ${work ? '' : `<button data-place title="${escapeHtml(t('lib.place'))}">${icon('layers', 'icon-sm')}</button>`}
        <button data-open title="${escapeHtml(t(work ? 'lib.open_work' : 'lib.open'))}">${icon('open', 'icon-sm')}</button>
      </div></div>`;
  }).join('');
}

function wireGrid(grid) {
  grid.addEventListener('click', async (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    if (card.dataset.dir) return go({ ...lib.where, dir: card.dataset.dir });
    if (card.dataset.missing) {
      if (e.target.closest('[data-forget]')) return forget(card.dataset.missing);
      return;
    }
    const path = card.dataset.path, mod = Number(card.dataset.mod);
    const chip = e.target.closest('[data-tag-chip]');
    if (chip) return go({ kind: 'tag', tag: chip.dataset.tagChip });
    if (e.target.closest('[data-tags]')) return editTags(path);
    if (e.target.closest('[data-forget]')) return forget(path);
    if (e.target.closest('[data-star]')) return star(path);
    if (e.target.closest('[data-place]')) return place(path, mod);
    if (e.target.closest('[data-open]')) return lib.open(path, mod);
    // A plain click opens when nothing is open yet; otherwise it waits for a
    // double-click so a stray click never throws work away.
    if (!doc.open) lib.open(path, mod);
  });
  grid.addEventListener('dblclick', (e) => {
    const card = e.target.closest('.card[data-path]');
    if (card && !e.target.closest('.actions, .tags')) lib.open(card.dataset.path, Number(card.dataset.mod));
  });
  grid.addEventListener('pointerdown', startDrag);
}

async function star(path) {
  try {
    const on = !(app.settings.favorites || []).includes(path);
    app.settings.favorites = await call('lib.favorite', { path, on });
    renderSources();
    if (lib.where.kind === 'fav') load({ quiet: true });
    else renderGrid();
  } catch (err) { toastError(err); }
}

async function clearRecent() {
  const n = (app.settings.recent || []).length;
  if (!n || !(await confirmDialog(t('lib.clear_recent_confirm', { n }), { ok: t('lib.clear_recent'), danger: true }))) return;
  try {
    app.settings.recent = await call('lib.clearRecent');
    load({ quiet: true });
    toast(t('lib.recent_cleared'), { type: 'ok' });
  } catch (err) { toastError(err); }
}

async function forget(path) {
  try {
    if (lib.where.kind === 'tag') return await saveTags(path, tagsOf(path).filter((x) => !sameTag(x, lib.where.tag)));
    if (lib.where.kind === 'fav') app.settings.favorites = await call('lib.favorite', { path, on: false });
    else app.settings.recent = await call('lib.forgetRecent', { paths: [path] });
    load({ quiet: true });
  } catch (err) { toastError(err); }
}

async function place(path, mod, at = null) {
  if (!doc.open) return lib.open(path, mod);
  if (isProjectFile(path)) return toast(t('lib.work_not_layer'), { type: 'error' });
  try {
    // From the full-screen library: show the picture first, so the new layer
    // lands in the middle of what is on screen.
    if (lib.root.closest('.lib-full')) {
      lib.placed?.();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    await placeImage(path, { version: mod, at, name: basename(path) });
  } catch (err) { toastError(err); }
}

// Dragging a card onto the picture places it there. Pointer events (not
// HTML drag and drop) so it behaves the same in every webview.
function startDrag(e) {
  const card = e.target.closest('.card[data-path]');
  if (!card || e.button !== 0 || e.target.closest('.actions, .tags')) return;
  const path = card.dataset.path, mod = Number(card.dataset.mod);
  const x0 = e.clientX, y0 = e.clientY;
  const ghost = $('#dragGhost');
  let dragging = false;
  const move = (ev) => {
    if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) {
      dragging = true;
      ghost.style.backgroundImage = `url("${thumbUrl(path, mod)}")`;
      ghost.hidden = false;
      document.body.style.cursor = 'grabbing';
    }
    if (dragging) {
      ghost.style.left = `${ev.clientX}px`;
      ghost.style.top = `${ev.clientY}px`;
    }
  };
  const end = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    ghost.hidden = true;
    document.body.style.cursor = '';
    if (!dragging || ev.type === 'pointercancel') return;
    if (!view.isOverStage(ev.clientX, ev.clientY)) return;
    if (!doc.open) return lib.open(path, mod);
    place(path, mod, view.clientToWorld(ev.clientX, ev.clientY));
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}
