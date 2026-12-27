// Drawing the layers: used by the on-screen view and by saving alike, so what
// is saved is exactly what was seen.

import { DEG, textMetrics, layerSize, watermarkBox, lineLength, lineAngle, rotate } from './geometry.js';
import { imageFor, imageFailed } from './images.js';
import { fontStack } from '../fonts.js';
import { drawArt, isArt } from './art.js';
import { coverRect } from './slot.js';

const BLEND = {
  normal: 'source-over', multiply: 'multiply', darken: 'darken', screen: 'screen',
  overlay: 'overlay', lighten: 'lighten', 'color-burn': 'color-burn', difference: 'difference',
};

export const NOTE_COLORS = {
  highlight: '#f5c400', important: '#e53935', note: '#1e88e5', question: '#8e24aa', correction: '#fb8c00',
};

/** The scale from picture pixels to device pixels of ctx (for blurs and shadows). */
function deviceScale(ctx) {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b) || 1;
}

function dashFor(style, width) {
  if (style === 'dashed') return [width * 3, width * 2];
  if (style === 'dotted') return [0.01, width * 2];
  return [];
}

/** Black or white, whichever reads better on `hex`. */
export function contrastOn(hex) {
  const n = parseInt(String(hex || '#000').replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#ffffff';
}

/**
 * Draw every layer. ctx must already be in picture coordinates.
 * opts: {W, H, base (developed picture, for blur/pixelate areas), skipId,
 * slots: show empty picture slots, with this text in them ('' for none)}
 */
export function drawLayers(ctx, layers, opts = {}) {
  const byId = new Map(layers.map((l) => [l.id, l]));
  for (const l of layers) {
    if (l.type === 'note' && l.connect && !l.hidden && byId.get(l.connect) && !byId.get(l.connect).hidden) {
      drawConnector(ctx, l, byId.get(l.connect));
    }
  }
  for (const l of layers) {
    if (l.hidden || l.id === opts.skipId) continue;
    drawLayer(ctx, l, opts);
  }
}

export function drawLayer(ctx, l, opts = {}) {
  if (l.type === 'line') return drawLine(ctx, l);
  if (l.type === 'watermark') return drawWatermark(ctx, l, opts);
  ctx.save();
  ctx.translate(l.cx, l.cy);
  if (l.rot) ctx.rotate(l.rot * DEG);
  ctx.globalAlpha = l.opacity ?? 1;
  if (l.type === 'image') drawImageLayer(ctx, l, opts);
  else if (l.type === 'text') drawTextLayer(ctx, l);
  else if (l.type === 'shape') drawShape(ctx, l, opts);
  else if (l.type === 'path') drawPath(ctx, l);
  else if (l.type === 'note') drawNote(ctx, l, opts);
  ctx.restore();
}

// ── pictures ───────────────────────────────────────────────────────────────

function missing(ctx, w, h) {
  ctx.strokeStyle = '#e53935';
  ctx.lineWidth = Math.max(2, w / 60);
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, h / 2);
  ctx.moveTo(w / 2, -h / 2); ctx.lineTo(-w / 2, h / 2);
  ctx.stroke();
}

/** The outline of a picture that is not a plain rectangle. */
const masked = (l) => !!l.mask && l.mask !== 'rect';

/** An empty picture slot: a figure where the picture will be. */
function drawSlot(ctx, l, text) {
  const { w, h } = l, s = Math.min(w, h);
  ctx.save();
  shapePath(ctx, l.mask || 'rect', w, h, l);
  ctx.clip();
  const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, '#e6eaf0');
  g.addColorStop(1, '#c5ccd8');
  ctx.fillStyle = g;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = '#a3adbd';
  ctx.beginPath();
  if (l.slot === 'person') {
    ctx.ellipse(0, -h * 0.1, s * 0.17, s * 0.21, 0, 0, Math.PI * 2);
    ctx.ellipse(0, h / 2 + s * 0.04, s * 0.38, h * 0.4 - s * 0.1, 0, 0, Math.PI * 2);
  } else {
    const u = s * 0.3;
    ctx.moveTo(-u, u * 0.62);
    ctx.lineTo(-u * 0.3, -u * 0.3); ctx.lineTo(u * 0.12, u * 0.24); ctx.lineTo(u * 0.4, -u * 0.06); ctx.lineTo(u, u * 0.62);
    ctx.closePath();
    ctx.moveTo(u * 0.72, -u * 0.5);
    ctx.arc(u * 0.52, -u * 0.5, u * 0.2, 0, Math.PI * 2);
  }
  ctx.fill();
  if (text) {
    ctx.font = `600 ${Math.min(w * 0.085, h * 0.1)}px ${fontStack('Sarabun')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3d4656';
    ctx.fillText(text, 0, h * 0.3, w * 0.86);
  }
  ctx.restore();
}

function drawBorder(ctx, l) {
  if (!(l.border > 0)) return;
  ctx.lineWidth = l.border;
  ctx.strokeStyle = l.borderColor || '#ffffff';
  ctx.lineJoin = 'round';
  shapePath(ctx, l.mask || 'rect', l.w, l.h, l);
  ctx.stroke();
}

function drawImageLayer(ctx, l, opts) {
  if (!l.src) {
    if (!l.slot || opts.slots === undefined) return;
    drawSlot(ctx, l, opts.slots);
    drawBorder(ctx, l);
    return;
  }
  const img = imageFor(l.src, l.v);
  if (!img) {
    // A missing file: a red cross where it was, never a silent gap.
    if (imageFailed(l.src, l.v)) missing(ctx, l.w, l.h);
    return;
  }
  ctx.globalCompositeOperation = BLEND[l.blend] || 'source-over';
  if (l.flipX || l.flipY) ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (l.slot || masked(l)) {
    ctx.save();
    shapePath(ctx, l.mask || 'rect', l.w, l.h, l);
    ctx.clip();
    if (l.slot) {
      const r = coverRect(img.naturalWidth || img.width, img.naturalHeight || img.height, l.w, l.h, l);
      ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, -l.w / 2, -l.h / 2, l.w, l.h);
    } else ctx.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    drawBorder(ctx, l);
    return;
  }
  if (l.radius > 0) {
    ctx.beginPath();
    ctx.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, Math.min(l.w, l.h) * (l.radius / 200));
    ctx.clip();
  }
  ctx.drawImage(img, -l.w / 2, -l.h / 2, l.w, l.h);
  if (l.border > 0) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = l.border;
    ctx.strokeStyle = l.borderColor || '#ffffff';
    if (l.radius > 0) ctx.stroke(); else ctx.strokeRect(-l.w / 2, -l.h / 2, l.w, l.h);
  }
}

// ── text ───────────────────────────────────────────────────────────────────

function drawTextLayer(ctx, l) {
  const m = textMetrics(l);
  const k = deviceScale(ctx);
  if (l.bg) {
    const bw = m.textW + m.padX * 2, bh = m.textH + m.padY * 2;
    ctx.save();
    ctx.globalAlpha *= (l.bgOpacity ?? 100) / 100;
    ctx.fillStyle = l.bgColor || '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-bw / 2, -bh / 2, bw, bh, l.size * ((l.bgRadius ?? 20) / 100));
    ctx.fill();
    ctx.restore();
  }
  ctx.font = m.font;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = l.color || '#000';
  const align = l.align || 'left';
  ctx.textAlign = align;
  const x = align === 'left' ? -m.textW / 2 : align === 'right' ? m.textW / 2 : 0;
  const top = -m.textH / 2 + m.lineH / 2;
  if (l.shadow) {
    ctx.shadowColor = l.shadowColor || 'rgba(0,0,0,.5)';
    ctx.shadowBlur = (l.shadowBlur ?? l.size * 0.12) * k;
    const off = rotate(l.shadowX ?? l.size * 0.04, l.shadowY ?? l.size * 0.04, l.rot || 0);
    ctx.shadowOffsetX = off.x * k;
    ctx.shadowOffsetY = off.y * k;
  }
  if (l.stroke > 0) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = l.stroke * 2;
    ctx.strokeStyle = l.strokeColor || '#fff';
    m.lines.forEach((line, i) => ctx.strokeText(line, x, top + i * m.lineH));
    ctx.shadowColor = 'transparent';
  }
  m.lines.forEach((line, i) => ctx.fillText(line, x, top + i * m.lineH));
  ctx.shadowColor = 'transparent';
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

// ── shapes ─────────────────────────────────────────────────────────────────

export const SHAPE_KINDS = ['rect', 'roundrect', 'ellipse', 'triangle', 'polygon', 'hexagon', 'star', 'heart', 'arch', 'bubble', 'pin', 'check', 'cross', 'pixelate', 'blur'];
/** Outlines a picture can be cut to. */
export const MASKS = ['rect', 'ellipse', 'arch', 'hexagon', 'heart', 'star'];
const STROKED_KINDS = new Set(['check', 'cross']);
export const REGION_KINDS = new Set(['pixelate', 'blur']);

function regular(ctx, n, w, h, start = -Math.PI / 2) {
  for (let i = 0; i < n; i++) {
    const a = start + (i * 2 * Math.PI) / n;
    const x = (w / 2) * Math.cos(a), y = (h / 2) * Math.sin(a);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}

/** The outline of a shape kind, centred on 0,0. */
export function shapePath(ctx, kind, w, h, l = {}) {
  ctx.beginPath();
  switch (kind) {
    case 'rect': case 'pixelate': case 'blur':
      if (l.radius > 0) ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * (l.radius / 200));
      else ctx.rect(-w / 2, -h / 2, w, h);
      break;
    case 'roundrect': ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * ((l.radius ?? 36) / 200)); break;
    case 'ellipse': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'triangle': ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); break;
    case 'polygon': regular(ctx, Math.max(3, l.sides || 5), w, h); break;
    case 'hexagon': regular(ctx, 6, w, h, 0); break;
    case 'star': {
      const n = Math.max(3, l.sides || 5), inner = (l.inner ?? 45) / 100;
      for (let i = 0; i < n * 2; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? inner : 1;
        const x = (w / 2) * r * Math.cos(a), y = (h / 2) * r * Math.sin(a);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'heart': {
      const top = -h / 2 + h * 0.28;
      ctx.moveTo(0, h / 2);
      ctx.bezierCurveTo(-w * 0.12, h * 0.32, -w / 2, h * 0.12, -w / 2, top);
      ctx.bezierCurveTo(-w / 2, -h / 2 - h * 0.02, -w * 0.06, -h / 2, 0, top - h * 0.02);
      ctx.bezierCurveTo(w * 0.06, -h / 2, w / 2, -h / 2 - h * 0.02, w / 2, top);
      ctx.bezierCurveTo(w / 2, h * 0.12, w * 0.12, h * 0.32, 0, h / 2);
      ctx.closePath();
      break;
    }
    case 'arch': {
      // A doorway: round on top, as tall a half circle as fits.
      const r = Math.min(w / 2, h);
      ctx.moveTo(-w / 2, h / 2);
      ctx.lineTo(-w / 2, -h / 2 + r);
      ctx.ellipse(0, -h / 2 + r, w / 2, r, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.closePath();
      break;
    }
    case 'bubble': {
      const bh = h * 0.78, r = Math.min(w, bh) * 0.18;
      const y0 = -h / 2, y1 = y0 + bh;
      ctx.moveTo(-w / 2 + r, y0);
      ctx.arcTo(w / 2, y0, w / 2, y1, r);
      ctx.arcTo(w / 2, y1, -w / 2, y1, r);
      ctx.lineTo(-w * 0.05, y1);
      ctx.lineTo(-w * 0.22, h / 2);
      ctx.lineTo(-w * 0.25, y1);
      ctx.arcTo(-w / 2, y1, -w / 2, y0, r);
      ctx.arcTo(-w / 2, y0, w / 2, y0, r);
      ctx.closePath();
      break;
    }
    case 'pin': {
      const r = Math.min(w / 2, h * 0.36);
      const cy = -h / 2 + r;
      const a = Math.asin(Math.min(1, r / Math.max(r, h / 2 - cy + h / 2 - r) || 0.9));
      ctx.moveTo(0, h / 2);
      ctx.arc(0, cy, r, Math.PI / 2 + a + 0.35, Math.PI / 2 - a - 0.35 + Math.PI * 2, false);
      ctx.closePath();
      ctx.moveTo(r * 0.42, cy);
      ctx.arc(0, cy, r * 0.42, 0, Math.PI * 2, true);
      break;
    }
    case 'check':
      ctx.moveTo(-w * 0.42, h * 0.02);
      ctx.lineTo(-w * 0.12, h * 0.34);
      ctx.lineTo(w * 0.42, -h * 0.34);
      break;
    case 'cross':
      ctx.moveTo(-w * 0.38, -h * 0.38); ctx.lineTo(w * 0.38, h * 0.38);
      ctx.moveTo(w * 0.38, -h * 0.38); ctx.lineTo(-w * 0.38, h * 0.38);
      break;
    default: ctx.rect(-w / 2, -h / 2, w, h);
  }
}

function drawRegion(ctx, l, opts) {
  const base = opts.base;
  if (!base || !opts.W) return;
  const { w, h } = layerSize(l);
  const k = base.width / opts.W; // base pixels per picture pixel
  const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => rotate(x, y, l.rot || 0));
  const xs = pts.map((p) => p.x + l.cx), ys = pts.map((p) => p.y + l.cy);
  const bx = Math.max(0, Math.floor(Math.min(...xs))), by = Math.max(0, Math.floor(Math.min(...ys)));
  const bw = Math.min(opts.W, Math.ceil(Math.max(...xs))) - bx, bh = Math.min(opts.H, Math.ceil(Math.max(...ys))) - by;
  if (bw <= 0 || bh <= 0) return;
  const strength = (l.strength ?? 50) / 100;
  ctx.save();
  shapePath(ctx, l.kind, w, h, l);
  ctx.clip();
  ctx.rotate(-(l.rot || 0) * DEG);
  ctx.translate(-l.cx, -l.cy);
  ctx.globalAlpha = 1;
  if (l.kind === 'pixelate') {
    const block = Math.max(3, Math.min(opts.W, opts.H) * (0.008 + strength * 0.05));
    const sw = Math.max(1, Math.ceil(bw / block)), sh = Math.max(1, Math.ceil(bh / block));
    const tmp = document.createElement('canvas');
    tmp.width = sw; tmp.height = sh;
    const tx = tmp.getContext('2d');
    tx.imageSmoothingQuality = 'medium';
    tx.drawImage(base, bx * k, by * k, bw * k, bh * k, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, sw, sh, bx, by, sw * block, sh * block);
  } else {
    // Blur by shrinking and growing again, twice: no canvas filter needed.
    const f = 1 / (2 + strength * 30);
    const pad = Math.ceil(1 / f) * 2;
    const x0 = Math.max(0, bx - pad), y0 = Math.max(0, by - pad);
    const x1 = Math.min(opts.W, bx + bw + pad), y1 = Math.min(opts.H, by + bh + pad);
    const sw = Math.max(1, Math.round((x1 - x0) * f)), sh = Math.max(1, Math.round((y1 - y0) * f));
    const a = document.createElement('canvas');
    a.width = Math.max(1, sw * 2); a.height = Math.max(1, sh * 2);
    const ax = a.getContext('2d');
    ax.imageSmoothingQuality = 'high';
    ax.drawImage(base, x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k, 0, 0, a.width, a.height);
    const b = document.createElement('canvas');
    b.width = sw; b.height = sh;
    const bxc = b.getContext('2d');
    bxc.imageSmoothingQuality = 'high';
    bxc.drawImage(a, 0, 0, sw, sh);
    ax.clearRect(0, 0, a.width, a.height);
    ax.drawImage(b, 0, 0, a.width, a.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(a, x0, y0, x1 - x0, y1 - y0);
  }
  ctx.restore();
}

function drawShape(ctx, l, opts) {
  const { w, h } = layerSize(l);
  if (isArt(l.kind)) return drawArt(ctx, l.kind, w, h, l.fill || '#e53935');
  if (REGION_KINDS.has(l.kind)) {
    drawRegion(ctx, l, opts);
    if (l.strokeWidth > 0) {
      shapePath(ctx, l.kind, w, h, l);
      ctx.setLineDash(dashFor(l.dash, l.strokeWidth));
      ctx.lineWidth = l.strokeWidth;
      ctx.strokeStyle = l.stroke || '#000';
      ctx.stroke();
    }
    return;
  }
  const sw = l.strokeWidth || 0;
  if (STROKED_KINDS.has(l.kind)) {
    const thick = Math.max(2, Math.min(w, h) * ((l.thickness ?? 14) / 100));
    shapePath(ctx, l.kind, w, h, l);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (sw > 0) {
      ctx.lineWidth = thick + sw * 2;
      ctx.strokeStyle = l.stroke || '#000';
      ctx.stroke();
    }
    ctx.lineWidth = thick;
    ctx.strokeStyle = l.fill || '#e53935';
    ctx.stroke();
  } else {
    shapePath(ctx, l.kind, w, h, l);
    if (l.fillOn !== false) {
      ctx.fillStyle = l.fill || '#e53935';
      ctx.fill(l.kind === 'pin' ? 'evenodd' : 'nonzero');
    }
    if (sw > 0) {
      ctx.setLineDash(dashFor(l.dash, sw));
      ctx.lineCap = l.dash === 'dotted' ? 'round' : 'butt';
      ctx.lineJoin = 'round';
      ctx.lineWidth = sw;
      ctx.strokeStyle = l.stroke || '#000';
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  if (l.number) {
    const size = Math.max(8, Math.min(w, h) * 0.5);
    ctx.font = `700 ${size}px ${fontStack(l.numberFont || 'Sarabun')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bg = l.fillOn !== false && !STROKED_KINDS.has(l.kind) ? l.fill : null;
    ctx.fillStyle = bg ? contrastOn(bg) : (l.stroke || '#000');
    ctx.fillText(String(l.number), 0, l.kind === 'pin' ? -h / 2 + Math.min(w / 2, h * 0.36) : l.kind === 'triangle' ? h * 0.12 : 0);
  }
}

// ── lines and arrows ───────────────────────────────────────────────────────

const HEAD = 3.2; // arrow head length in line widths

function endDecor(ctx, kind, x, y, ang, w, color) {
  if (!kind || kind === 'none') return 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.setLineDash([]);
  let inset = 0;
  const L = Math.max(w * HEAD, 8);
  if (kind === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-L, -L * 0.5);
    ctx.lineTo(-L * 0.82, 0);
    ctx.lineTo(-L, L * 0.5);
    ctx.closePath();
    ctx.fill();
    inset = L * 0.8;
  } else if (kind === 'open') {
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-L, -L * 0.55);
    ctx.lineTo(0, 0);
    ctx.lineTo(-L, L * 0.55);
    ctx.stroke();
  } else if (kind === 'round') {
    ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'square') {
    ctx.fillRect(-w / 2, -w / 2, w, w);
  } else if (kind === 'dot') {
    const r = Math.max(w * 1.6, 3);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    inset = r * 0.5;
  } else if (kind === 'bar') {
    const r = Math.max(w * 2.2, 5);
    ctx.fillRect(-w / 2, -r, w, r * 2);
  }
  ctx.restore();
  return inset;
}

function drawLine(ctx, l) {
  const len = lineLength(l);
  if (len < 0.5) return;
  const ang = Math.atan2(l.y2 - l.y1, l.x2 - l.x1);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const color = l.color || '#e53935';
  const w = l.width || 4;
  ctx.save();
  ctx.globalAlpha = l.opacity ?? 1;
  // End decorations first tell how far the shaft must stop short.
  const startIn = endDecor(ctx, l.startCap, l.x1, l.y1, ang + Math.PI, w, color);
  const endIn = endDecor(ctx, l.endCap, l.x2, l.y2, ang, w, color);
  ctx.beginPath();
  ctx.moveTo(l.x1 + ux * startIn, l.y1 + uy * startIn);
  ctx.lineTo(l.x2 - ux * endIn, l.y2 - uy * endIn);
  ctx.setLineDash(dashFor(l.dash, w));
  ctx.lineCap = l.dash === 'dotted' ? 'round' : 'butt';
  ctx.lineWidth = w;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.setLineDash([]);

  if (l.number) {
    const r = Math.max(w * 2.6, 11);
    ctx.beginPath();
    ctx.arc(l.x1, l.y1, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.font = `700 ${r * 1.15}px ${fontStack(l.numberFont || 'Sarabun')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = contrastOn(color);
    ctx.fillText(String(l.number), l.x1, l.y1 + r * 0.04);
  }
  if (l.showLength) {
    const value = len / (l.unitScale > 0 ? l.unitScale : 1);
    const text = `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10} ${l.unit || 'px'}`;
    const size = Math.max(10, w * 3.2);
    let a = ang;
    if (a > Math.PI / 2 || a < -Math.PI / 2) a += Math.PI;
    ctx.translate((l.x1 + l.x2) / 2, (l.y1 + l.y2) / 2);
    ctx.rotate(a);
    ctx.font = `700 ${size}px ${fontStack('Sarabun')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.22;
    ctx.strokeStyle = contrastOn(color) === '#111111' ? '#111111' : '#ffffff';
    ctx.strokeText(text, 0, -w);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, -w);
  }
  ctx.restore();
}

// ── freehand ───────────────────────────────────────────────────────────────

function strokePoints(ctx, pts, w, h) {
  ctx.beginPath();
  if (pts.length === 2) {
    ctx.moveTo(pts[0] * w, pts[1] * h);
    ctx.lineTo(pts[0] * w + 0.01, pts[1] * h);
    return;
  }
  ctx.moveTo(pts[0] * w, pts[1] * h);
  for (let i = 2; i + 1 < pts.length; i += 2) {
    const px = pts[i - 2] * w, py = pts[i - 1] * h;
    const x = pts[i] * w, y = pts[i + 1] * h;
    ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
  }
  ctx.lineTo(pts[pts.length - 2] * w, pts[pts.length - 1] * h);
}

function strokeStyle(ctx, l, k) {
  const tool = l.tool || 'brush';
  ctx.lineCap = tool === 'highlighter' ? 'square' : 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = l.color || '#e53935';
  const hard = tool === 'brush' ? (l.hardness ?? 80) / 100 : 1;
  ctx.lineWidth = l.size * (hard < 1 ? 0.55 + 0.45 * hard : 1);
  if (hard < 1) {
    // A soft edge: the stroke's own shadow, blurred, drawn in its place.
    ctx.shadowColor = l.color || '#e53935';
    ctx.shadowBlur = l.size * (1 - hard) * 0.6 * k;
  }
}

function drawPath(ctx, l) {
  const { w, h } = layerSize(l);
  const tool = l.tool || 'brush';
  if (tool === 'marker' || tool === 'highlighter') ctx.globalCompositeOperation = 'multiply';
  const k = deviceScale(ctx);
  if (!l.erase?.length) {
    strokeStyle(ctx, l, k);
    strokePoints(ctx, l.pts, w, h);
    ctx.stroke();
    return;
  }
  // Erased parts: draw the stroke on its own canvas, cut the eraser out of it.
  const pad = l.size;
  const cw = Math.min(8192, Math.ceil((w + pad * 2) * k)), ch = Math.min(8192, Math.ceil((h + pad * 2) * k));
  const s = Math.min(cw / (w + pad * 2), ch / (h + pad * 2));
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(1, cw); tmp.height = Math.max(1, ch);
  const t = tmp.getContext('2d');
  t.setTransform(s, 0, 0, s, tmp.width / 2, tmp.height / 2);
  strokeStyle(t, l, s);
  strokePoints(t, l.pts, w, h);
  t.stroke();
  t.shadowColor = 'transparent';
  t.globalCompositeOperation = 'destination-out';
  t.lineCap = 'round';
  t.lineJoin = 'round';
  t.strokeStyle = '#000';
  for (const e of l.erase) {
    t.lineWidth = e.size;
    strokePoints(t, e.pts, w, h);
    t.stroke();
  }
  ctx.drawImage(tmp, -tmp.width / s / 2, -tmp.height / s / 2, tmp.width / s, tmp.height / s);
}

// ── notes (annotations) ────────────────────────────────────────────────────

export const noteColor = (l) => l.color || NOTE_COLORS[l.purpose] || NOTE_COLORS.highlight;

function drawNote(ctx, l, opts) {
  const { w, h } = layerSize(l);
  const color = noteColor(l);
  const lw = l.width || 3;
  shapePath(ctx, l.shape === 'ellipse' ? 'ellipse' : 'rect', w, h, { radius: l.shape === 'rect' ? 6 : 0 });
  if (l.fill !== 'none') {
    ctx.save();
    ctx.globalAlpha *= l.fill === 'solid' ? 0.45 : 0.18;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
  ctx.setLineDash(dashFor(l.style, lw));
  ctx.lineCap = l.style === 'dotted' ? 'round' : 'butt';
  ctx.lineWidth = lw;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.setLineDash([]);
  const label = String(l.label || '').trim();
  if (label) {
    const size = l.labelSize || Math.max(12, Math.min(opts.W || 1000, opts.H || 1000) * 0.022);
    ctx.font = `700 ${size}px ${fontStack('Sarabun')}`;
    const tw = ctx.measureText(label).width;
    const px = size * 0.45, bh = size * 1.45;
    const x = -w / 2 - lw / 2, y = -h / 2 - lw / 2 - bh;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, tw + px * 2, bh, [size * 0.3, size * 0.3, 0, 0]);
    ctx.fill();
    ctx.fillStyle = contrastOn(color);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + px, y + bh / 2 + size * 0.04);
  }
}

/** Where the line from a box's centre toward (tx, ty) leaves the box. */
function edgePoint(l, tx, ty) {
  const { w, h } = layerSize(l);
  const p = rotate(tx - l.cx, ty - l.cy, -(l.rot || 0));
  const len = Math.hypot(p.x, p.y) || 1;
  const ux = p.x / len, uy = p.y / len;
  let t;
  if (l.shape === 'ellipse') t = 1 / Math.sqrt((ux * ux) / ((w / 2) ** 2) + (uy * uy) / ((h / 2) ** 2));
  else t = Math.min(Math.abs(ux) > 1e-9 ? w / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-9 ? h / 2 / Math.abs(uy) : Infinity);
  const q = rotate(ux * t, uy * t, l.rot || 0);
  return { x: l.cx + q.x, y: l.cy + q.y };
}

function drawConnector(ctx, a, b) {
  const p = edgePoint(a, b.cx, b.cy), q = edgePoint(b, a.cx, a.cy);
  const color = noteColor(a);
  const lw = Math.max(1.5, (a.width || 3) * 0.8);
  ctx.save();
  ctx.globalAlpha = a.opacity ?? 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.setLineDash([lw * 3, lw * 2]);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(q.x, q.y);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const e of [p, q]) {
    ctx.beginPath();
    ctx.arc(e.x, e.y, lw * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ── watermarks ─────────────────────────────────────────────────────────────

function drawMark(ctx, l, w, h) {
  if (l.mode === 'image') {
    const img = l.src ? imageFor(l.src, l.v) : null;
    if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h);
    else if (l.src && imageFailed(l.src, l.v)) missing(ctx, w, h);
    return;
  }
  const size = h / 1.3;
  ctx.font = `700 ${size}px ${fontStack(l.font || 'Sarabun')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (l.outline !== false) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, size * 0.08);
    ctx.strokeStyle = contrastOn(l.color || '#ffffff') === '#111111' ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.55)';
    ctx.strokeText(l.text || '', 0, 0);
  }
  ctx.fillStyle = l.color || '#ffffff';
  ctx.fillText(l.text || '', 0, 0);
}

function drawWatermark(ctx, l, opts) {
  const W = opts.W, H = opts.H;
  if (!W || !H) return;
  const box = watermarkBox(l, W, H);
  ctx.save();
  ctx.globalAlpha = l.opacity ?? 0.5;
  if (l.position === 'tile') {
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    ctx.translate(W / 2, H / 2);
    ctx.rotate((l.rot ?? -30) * DEG);
    const gx = box.w * (1 + (l.gap ?? 60) / 100), gy = box.h * (2 + (l.gap ?? 60) / 50);
    const reach = Math.hypot(W, H) / 2 + Math.max(gx, gy);
    let row = 0;
    for (let y = -reach; y <= reach; y += gy, row++) {
      for (let x = -reach + (row % 2 ? gx / 2 : 0); x <= reach; x += gx) {
        ctx.save();
        ctx.translate(x, y);
        drawMark(ctx, l, box.w, box.h);
        ctx.restore();
      }
    }
  } else {
    ctx.translate(box.cx, box.cy);
    if (l.rot) ctx.rotate(l.rot * DEG);
    drawMark(ctx, l, box.w, box.h);
  }
  ctx.restore();
}

export { lineAngle };
