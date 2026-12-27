// Work files (.pixmark): the picture or design with its layers, saved to be
// opened and edited again. The file holds every picture it uses, as the
// original bytes where there are any, so it can be moved or sent on its own.

import { app, call, ApiError } from '../api.js';
import { t } from '../i18n.js';
import { toast, toastError } from '../ui.js';
import {
  base64ToBlob, basename, blobToBase64, canvasToBlob, dirname, download, joinPath, splitExt, uid,
} from '../util.js';
import { needFonts } from '../fonts.js';
import { doc, docFile, events, markSaved, openDoc } from './doc.js';
import { blobOf, blobSrc, blobSrcs, loadImage, originOf, releaseBlobs } from './images.js';
import { defaultDev } from './pixels.js';
import { makeCanvas } from './develop.js';
import { renderPicture } from './preview.js';
import { isEditing, commitEdit } from './text-edit.js';
import { FORMAT, VERSION, fontsOf, hasPicture, readDocument } from './project-format.js';
import { refreshLibrary } from '../panels/library.js';

const PREVIEW_LONG = 512;
const EXTENSIONS = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/x-ms-bmp': 'bmp',
};

let opened = 0; // tells whether the same picture is still open after a wait
events.on('open', () => { opened++; });

// ── opening ────────────────────────────────────────────────────────────────

/** Open a work file from its path, or from its bytes (base64). */
export async function loadProject({ path = '', data = '', name = '' }) {
  const res = await call('project.open', path ? { path } : { data });
  const before = blobSrcs();
  const pictures = new Map(res.images.map((img) => [img.name, blobSrc(base64ToBlob(img.data, img.type))]));
  let d, base;
  try {
    d = readDocument(res.document, { defaults: defaultDev(), newId: uid, pictures });
    base = await loadImage(pictures.get(d.base)).catch(() => { throw new Error('err.project'); });
    await Promise.allSettled(d.layers.filter(hasPicture).map((l) => loadImage(l.src)));
  } catch (err) {
    releaseBlobs(pictures.values());
    throw new ApiError(err);
  }
  openDoc({
    base, width: d.width, height: d.height, dpi: d.dpi, dev: d.dev, layers: d.layers,
    name, type: 'pixmark', project: path, isProject: true,
  });
  releaseBlobs(before);
  if (d.dropped) toast(t('project.dropped', { n: d.dropped }), { type: 'error' });
  // Text shows in a stand-in font until its own arrives.
  needFonts(fontsOf(d.layers)).then((missing) => {
    if (missing.length) toast(t('project.fonts', { names: missing.join(', ') }), { type: 'error', ms: 9000 });
  });
}

// ── saving ─────────────────────────────────────────────────────────────────

/** Collects the pictures of a document, each once. */
function packer() {
  const images = [];
  const names = new Map();
  const add = (ext, body) => {
    const name = `images/${images.length}.${ext}`;
    images.push({ name, ...body });
    return name;
  };
  const asPng = async (pic) => {
    const c = pic instanceof HTMLCanvasElement ? pic : makeCanvas(pic.naturalWidth, pic.naturalHeight);
    if (c !== pic) c.getContext('2d').drawImage(pic, 0, 0);
    return add('png', { data: await blobToBase64(await canvasToBlob(c, 'image/png')) });
  };
  const bytes = async (src, v) => {
    const blob = blobOf(src);
    if (blob && EXTENSIONS[blob.type]) return add(EXTENSIONS[blob.type], { data: await blobToBase64(blob) });
    const inline = /^data:([a-z/+.-]+);base64,/i.exec(src);
    if (inline && EXTENSIONS[inline[1]]) return add(EXTENSIONS[inline[1]], { data: src.slice(inline[0].length) });
    if (!/^(data|blob):/.test(src)) {
      // The file as it is - unless it was changed or removed since it was
      // opened: then what is on screen.
      const [file] = await call('lib.files', { paths: [src] });
      if (file && !file.missing && (!v || file.mod === v)) return add(splitExt(basename(src))[1].slice(1).toLowerCase(), { path: src });
    }
    return asPng(await loadImage(src, v));
  };
  return {
    images,
    canvas: asPng,
    async source(src, v = 0) {
      const key = `${v}|${src}`;
      if (!names.has(key)) names.set(key, await bytes(src, v));
      return names.get(key);
    },
  };
}

function suggestedProject() {
  const [stem] = splitExt(doc.name || 'untitled');
  return joinPath(docFile() ? dirname(docFile()) : app.home, `${stem}.pixmark`, app.sep);
}

let saving = false;

/**
 * Save the work file: to where it is, or (the first time, and with `as`) to
 * a place the user picks. Returns true when saved, false when cancelled.
 */
export async function saveProject({ as = false } = {}) {
  if (!doc.open || saving) return false;
  saving = true;
  const busy = setTimeout(() => { document.body.style.cursor = 'progress'; }, 300);
  try {
    if (isEditing()) commitEdit();
    // What is saved is the document as it is now, whatever happens meanwhile.
    const session = opened;
    const state = doc.history[doc.index];
    const base = doc.base;
    const { width, height, dpi } = doc;
    const dev = structuredClone(doc.dev);
    const layers = structuredClone(doc.layers);

    const small = await renderPicture({ scale: Math.min(1, PREVIEW_LONG / Math.max(width, height)), slots: '' });
    const preview = await blobToBase64(await canvasToBlob(small, 'image/png'));
    const pack = packer();
    const from = originOf(base);
    const baseName = from ? await pack.source(from.src, from.v) : await pack.canvas(base);
    for (const l of layers) {
      if (hasPicture(l)) l.src = await pack.source(l.src, l.v);
      delete l.v;
    }
    const ask = as || !doc.project;
    const path = doc.project || suggestedProject();
    const res = await call('project.save', {
      document: { format: FORMAT, version: VERSION, app: app.version, width, height, dpi, dev, base: baseName, layers },
      images: pack.images, preview, path, ask,
    });
    if (!res || res.cancelled) return false;
    if (res.data) download(base64ToBlob(res.data, 'application/x-pixmark'), basename(path));
    if (session === opened) {
      if (!res.data) doc.project = res.path;
      doc.name = basename(res.data ? path : res.path);
      doc.isProject = true;
      if (doc.history[doc.index] === state) markSaved();
      else events.emit('history');
    }
    refreshLibrary();
    toast(t(res.data ? 'save.downloaded' : 'save.done', { name: basename(res.data ? path : res.path) }), { type: 'ok' });
    return true;
  } catch (err) {
    toastError(err);
    return false;
  } finally {
    clearTimeout(busy);
    document.body.style.cursor = '';
    saving = false;
  }
}
