// What document.json in a work file (.pixmark) looks like, and checking one
// that comes from outside. No page or document needed (tests/).
//
// {format, version, width, height, dpi, dev, base, layers}: pictures are
// named by their entry in the file ("images/0.png"), never by a path.

import { tidyGroups } from './arrange.js';

export const FORMAT = 'pixmark';
export const VERSION = 1;

const TYPES = new Set(['text', 'image', 'shape', 'note', 'path', 'line', 'watermark']);
const FREE_TEXT = new Set(['text', 'name', 'label']); // always escaped where shown
const MAX_PIXELS = 120_000_000;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A copy with only plain data. A work file may come from anyone, and values
 * such as colours end up in the page's HTML: quotes, brackets and the like
 * have no business in them.
 */
function plain(value, key = '', depth = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean' || value === null) return value;
  if (typeof value === 'string') {
    if (FREE_TEXT.has(key)) return value;
    return /^[\p{L}\p{M}\p{N} #.,()%_+/°²-]*$/u.test(value) ? value : undefined;
  }
  if (depth > 6) return undefined;
  if (Array.isArray(value)) return value.map((v) => plain(v, '', depth + 1)).filter((v) => v !== undefined);
  if (!isObject(value)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(k) || k === 'constructor') continue;
    const clean = plain(v, k, depth + 1);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

const finite = (l, keys) => keys.every((k) => Number.isFinite(l[k]));

function complete(l) {
  if (l.type === 'watermark') return true;
  if (l.type === 'line') return finite(l, ['x1', 'y1', 'x2', 'y2', 'width']);
  if (l.type === 'text') return finite(l, ['cx', 'cy', 'size']) && typeof l.text === 'string';
  if (l.type === 'path' && !(Array.isArray(l.pts) && l.pts.every(Number.isFinite))) return false;
  return finite(l, ['cx', 'cy', 'w', 'h']);
}

/** Layers that carry a picture. */
export const hasPicture = (l) => (l.type === 'image' || l.type === 'watermark') && !!l.src;

/**
 * Check document.json. defaults: the develop settings to start from; newId:
 * makes layer ids; pictures: name → what to use as the layer's src.
 * Returns {width, height, dpi, dev, base, layers, dropped}, or throws an
 * Error whose message is a translation key.
 */
export function readDocument(raw, { defaults, newId, pictures }) {
  if (!isObject(raw) || raw.format !== FORMAT || !Array.isArray(raw.layers)) throw new Error('err.project');
  if (!(raw.version <= VERSION)) throw new Error('err.project_newer');
  const { width, height } = raw;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_PIXELS) throw new Error('err.project');
  if (!pictures.has(raw.base)) throw new Error('err.project');

  const dev = {};
  const given = plain(raw.dev) || {};
  for (const [k, v] of Object.entries(defaults)) {
    if (!isObject(v)) { dev[k] = typeof given[k] === typeof v ? given[k] : v; continue; }
    dev[k] = { ...v };
    for (const kk of Object.keys(v)) if (typeof given[k]?.[kk] === typeof v[kk]) dev[k][kk] = given[k][kk];
  }

  const ids = new Map();
  const layers = [];
  let dropped = 0;
  for (const item of raw.layers) {
    const l = isObject(item) && TYPES.has(item.type) ? plain(item) : null;
    if (!l || !complete(l)) { dropped++; continue; }
    if (l.type === 'image' || l.type === 'watermark') {
      delete l.src;
      l.v = 0;
      const src = pictures.get(item.src);
      if (src) l.src = src;
      else if (l.type === 'image' && l.slot && !item.src) { /* an empty slot */ }
      else if (l.type === 'image' || l.mode === 'image') { dropped++; continue; }
    }
    l.id = newId();
    if (typeof item.id === 'string') ids.set(item.id, l.id);
    layers.push(l);
  }
  const groups = new Map();
  for (const l of layers) {
    if (!('group' in l)) continue;
    if (typeof l.group !== 'string' || !l.group) { delete l.group; continue; }
    if (!groups.has(l.group)) groups.set(l.group, newId());
    l.group = groups.get(l.group);
  }
  tidyGroups(layers);
  for (const l of layers) if ('connect' in l) l.connect = ids.get(l.connect) || null;

  const dpi = raw.dpi > 0 && raw.dpi <= 2400 ? raw.dpi : 0;
  return { width, height, dpi, dev, base: raw.base, layers, dropped };
}

/** The fonts the layers ask for. */
export function fontsOf(layers) {
  const out = new Set();
  for (const l of layers) for (const f of [l.font, l.numberFont]) if (f) out.add(f);
  return [...out];
}
