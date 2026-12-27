// The picture a tool works on: the selected picture layer (one on a card,
// say), or the open picture when none is selected. Taking it out as a canvas
// and putting a changed one back in its place.

import { canvasToBlob } from '../util.js';
import { commit, doc, events, getLayer, selected } from './doc.js';
import { blobSrc, loadImage as loadLayerImage, releaseBlobs } from './images.js';
import { makeCanvas } from './develop.js';

/** Smaller for sending: at most 2048 px on the long side, at least 256 on the short one. */
export function sendScale(w, h, { minEdge = 256, maxLong = 2048 } = {}) {
  const scale = Math.min(1, maxLong / Math.max(w, h));
  return Math.min(w, h) * scale < minEdge ? minEdge / Math.min(w, h) : scale;
}

/** Is anything see-through (half) or everything ('all')? '' when it is solid. */
export function seeThrough(pic, w, h) {
  const c = makeCanvas(64, 64), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(pic, 0, 0, w, h, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  let clear = 0, some = 0;
  for (let i = 3; i < d.length; i += 4) { if (d[i] < 250) some++; if (!d[i]) clear++; }
  return clear === 64 * 64 ? 'all' : some ? 'half' : '';
}

/** A design's own page is empty: there is no picture in it to work on. */
export const blankPage = () => seeThrough(doc.base, doc.width, doc.height) === 'all';

const turned = (canvas, l) => {
  if (!l.flipX && !l.flipY) return canvas;
  const out = makeCanvas(canvas.width, canvas.height), ctx = out.getContext('2d');
  ctx.translate(l.flipX ? out.width : 0, l.flipY ? out.height : 0);
  ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  ctx.drawImage(canvas, 0, 0);
  return out;
};

/** The whole picture of a layer, the way round it is seen ("the man on the left"). limits: see sendScale. */
export async function layerCanvas(l, limits) {
  const img = await loadLayerImage(l.src, l.v);
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = sendScale(w, h, limits);
  const c = makeCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return turned(c, l);
}

export function onWhite(canvas) {
  const out = makeCanvas(canvas.width, canvas.height), ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

/** The selected picture layer that has a picture, or null: then the open picture is worked on. */
export function pictureLayer() {
  const l = selected();
  return l?.type === 'image' && l.src ? l : null;
}

/** Put a changed picture in the place of a layer's own. False when the layer is gone or has another picture by now. */
export async function replaceLayerPicture(id, before, canvas, label, { cutout = false } = {}) {
  const l0 = getLayer(id);
  if (!l0) return false;
  const pic = turned(canvas, l0);
  const png = cutout || !!seeThrough(pic, pic.width, pic.height);
  const src = blobSrc(await canvasToBlob(pic, png ? 'image/png' : 'image/jpeg', 0.95));
  await loadLayerImage(src);
  const l = getLayer(id);
  if (!l || l.src !== before) { releaseBlobs([src]); return false; }
  Object.assign(l, { src, v: 0, natW: pic.width, natH: pic.height });
  // "Multiply" was there to drop white paper; on a cut-out it would only darken.
  if (cutout && l.blend === 'multiply') l.blend = 'normal';
  commit(label);
  events.emit('select');
  return true;
}
