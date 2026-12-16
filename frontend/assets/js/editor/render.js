// Drawing the picture: used by the on-screen view and by export alike, so
// what is saved is exactly what was seen.

import { DEG, textMetrics } from './geometry.js';
import { imageFor, imageFailed } from './images.js';

const BLEND = { normal: 'source-over', multiply: 'multiply', darken: 'darken' };

/** Draw every layer. ctx must already be in picture coordinates. */
export function drawLayers(ctx, layers, { skipId = null } = {}) {
  for (const l of layers) {
    if (l.hidden || l.id === skipId) continue;
    drawLayer(ctx, l);
  }
}

export function drawLayer(ctx, l) {
  ctx.save();
  ctx.translate(l.cx, l.cy);
  if (l.rot) ctx.rotate(l.rot * DEG);
  ctx.globalAlpha = l.opacity ?? 1;
  if (l.type === 'image') drawImageLayer(ctx, l);
  else if (l.type === 'text') drawTextLayer(ctx, l);
  ctx.restore();
}

function drawImageLayer(ctx, l) {
  const img = imageFor(l.src, l.v);
  if (!img) {
    if (imageFailed(l.src, l.v)) {
      // A missing file: a red cross where it was, never a silent gap.
      ctx.strokeStyle = '#e53935';
      ctx.lineWidth = Math.max(2, l.w / 60);
      ctx.strokeRect(-l.w / 2, -l.h / 2, l.w, l.h);
      ctx.beginPath();
      ctx.moveTo(-l.w / 2, -l.h / 2); ctx.lineTo(l.w / 2, l.h / 2);
      ctx.moveTo(l.w / 2, -l.h / 2); ctx.lineTo(-l.w / 2, l.h / 2);
      ctx.stroke();
    }
    return;
  }
  ctx.globalCompositeOperation = BLEND[l.blend] || 'source-over';
  if (l.flipX) ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
}

function drawTextLayer(ctx, l) {
  const m = textMetrics(l);
  ctx.font = m.font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = l.color || '#000';
  const align = l.align || 'left';
  ctx.textAlign = align;
  const x = align === 'left' ? -m.textW / 2 : align === 'right' ? m.textW / 2 : 0;
  const top = -m.textH / 2 + m.lineH / 2;
  if (l.stroke > 0) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = l.stroke * 2;
    ctx.strokeStyle = l.strokeColor || '#fff';
    m.lines.forEach((line, i) => ctx.strokeText(line, x, top + i * m.lineH));
  }
  m.lines.forEach((line, i) => ctx.fillText(line, x, top + i * m.lineH));
  if (m.band) {
    const half = m.w / 2;
    ctx.strokeStyle = l.color || '#000';
    ctx.lineWidth = m.band.width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-half + m.band.width, -m.band.y); ctx.lineTo(half - m.band.width, -m.band.y);
    ctx.moveTo(-half + m.band.width, m.band.y); ctx.lineTo(half - m.band.width, m.band.y);
    ctx.stroke();
  }
}

/** The whole picture at full size, for saving and copying. */
export function flatten(d, { background = null } = {}) {
  const c = document.createElement('canvas');
  c.width = d.width;
  c.height = d.height;
  const ctx = c.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(d.base, 0, 0, d.width, d.height);
  drawLayers(ctx, d.layers);
  return c;
}
