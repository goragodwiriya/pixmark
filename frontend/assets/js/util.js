// Small helpers shared by every module.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function debounce(fn, ms) {
  let t = 0;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => { clearTimeout(t); fn(...args); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Last part of a path, for either separator. */
export function basename(path) {
  return String(path || '').split(/[\\/]/).filter(Boolean).pop() || '';
}

/** Folder of a path, keeping the separator it uses. */
export function dirname(path) {
  const p = String(path || '');
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (i < 0) return '';
  if (i === 0) return p[0];
  if (/^[A-Za-z]:$/.test(p.slice(0, i))) return p.slice(0, i + 1);
  return p.slice(0, i);
}

export function joinPath(dir, name, sep = '/') {
  if (!dir) return name;
  return /[\\/]$/.test(dir) ? dir + name : dir + sep + name;
}

/** "photo.final.jpg" → ["photo.final", ".jpg"] */
export function splitExt(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? [name.slice(0, i), name.slice(i)] : [name, ''];
}

export function formatBytes(n) {
  if (!n && n !== 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${i === 0 ? n : n.toFixed(1)} ${units[i]}`;
}

const thMonths = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const thShort = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** Thai dates in the Buddhist era, the way documents are dated. */
export function thaiDate(style = 'long', d = new Date()) {
  const day = d.getDate(), m = d.getMonth(), y = d.getFullYear() + 543;
  if (style === 'short') return `${day} ${thShort[m]} ${String(y).slice(-2)}`;
  if (style === 'num') return `${String(day).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`;
  return `${day} ${thMonths[m]} ${y}`;
}

/** Replace the date tokens a stamp may carry. */
export function fillTokens(text) {
  return String(text)
    .replace(/\{(date|วันที่)\}/g, () => thaiDate('long'))
    .replace(/\{(date_short|วันที่ย่อ)\}/g, () => thaiDate('short'))
    .replace(/\{(date_num|วันที่เลข)\}/g, () => thaiDate('num'));
}

/** Whether a file name is a work file's (.pixmark). */
export const isProjectFile = (name) => /\.pixmark$/i.test(String(name || ''));

export function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Hand a file to the browser's downloads (--serve mode). */
export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Blob → base64 without the data: prefix. */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality);
  });
}

/** A tiny event emitter. */
export function emitter() {
  const map = new Map();
  return {
    on(name, fn) {
      if (!map.has(name)) map.set(name, new Set());
      map.get(name).add(fn);
      return () => map.get(name)?.delete(fn);
    },
    emit(name, ...args) {
      for (const fn of map.get(name) || []) {
        try { fn(...args); } catch (e) { console.error(e); }
      }
    },
  };
}
