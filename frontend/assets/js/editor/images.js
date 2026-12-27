// Decoded pictures for image layers, by source. A source is a file path
// (served by the Go side), a data: URL (pasted, or a cleaned signature not
// yet saved) or a blob: URL (out of a work file, see project.js).

import { fileUrl } from '../api.js';
import { emitter } from '../util.js';

export const imageEvents = emitter();
const cache = new Map(); // url → { img, status, promise }
const blobs = new Map(); // blob: URL → Blob
const origins = new WeakMap(); // loaded picture → { src, v }

/** A short URL for picture bytes in memory. */
export function blobSrc(blob) {
  const url = URL.createObjectURL(blob);
  blobs.set(url, blob);
  return url;
}

export const blobSrcs = () => [...blobs.keys()];

/** Let go of pictures from blobSrc that nothing shows any more. */
export function releaseBlobs(urls) {
  for (const url of urls) { URL.revokeObjectURL(url); cache.delete(url); blobs.delete(url); }
}

export const blobOf = (src) => blobs.get(src) || null;

/** Where a loaded picture came from: {src, v}, or undefined for a canvas. */
export const originOf = (img) => origins.get(img);

export function srcUrl(src, version = 0) {
  if (/^(data|blob):/.test(src)) return src;
  return fileUrl(src, version);
}

/** The loaded picture, or null while it loads (a 'loaded' event follows). */
export function imageFor(src, version = 0) {
  const entry = cache.get(srcUrl(src, version));
  if (entry) return entry.status === 'ok' ? entry.img : null;
  loadImage(src, version).catch(() => {});
  return null;
}

export function imageFailed(src, version = 0) {
  return cache.get(srcUrl(src, version))?.status === 'error';
}

export function loadImage(src, version = 0) {
  const url = srcUrl(src, version);
  const hit = cache.get(url);
  if (hit) return hit.promise;
  const img = new Image();
  img.decoding = 'async';
  origins.set(img, { src, v: version });
  const entry = { img, status: 'loading' };
  entry.promise = new Promise((resolve, reject) => {
    img.onload = () => {
      entry.status = 'ok';
      imageEvents.emit('loaded', src);
      resolve(img);
    };
    img.onerror = () => {
      entry.status = 'error';
      imageEvents.emit('loaded', src);
      reject(new Error('image failed: ' + src));
    };
  });
  cache.set(url, entry);
  img.src = url;
  return entry.promise;
}

/** Forget a failed picture so the next draw tries again. */
export function forget(src, version = 0) {
  cache.delete(srcUrl(src, version));
}
