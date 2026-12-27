// Fonts for text layers. The bundled ones (assets/fonts, declared in app.css)
// work the same on every computer; system fonts are offered only when they
// are actually installed.

import { emitter, escapeHtml } from './util.js';
import { call } from './api.js';

export const BUNDLED = [
  { family: 'Sarabun', label: 'Sarabun (สารบรรณ)', bold: true },
  { family: 'Kanit', label: 'Kanit', bold: true },
  { family: 'Charm', label: 'Charm (ลายมือ)', bold: true },
  { family: 'Mali', label: 'Mali (ลายมือ)', bold: true },
  { family: 'Sriracha', label: 'Sriracha (ลายมือ)', bold: false },
];

const SYSTEM_CANDIDATES = [
  'TH Sarabun New', 'TH SarabunPSK', 'TH Niramit AS', 'Angsana New', 'Cordia New', 'Browallia New',
  'Leelawadee UI', 'Tahoma', 'Laksaman', 'Garuda', 'Loma', 'Norasi', 'Kinnari', 'Waree', 'Purisa',
  'Noto Sans Thai', 'Noto Serif Thai', 'Arial', 'Times New Roman',
];

export const fontEvents = emitter();
export let systemFonts = [];
let ready = false;

/** Whether a font is installed: Thai text in it measures differently from the fallback. */
function installed(family) {
  const c = document.createElement('canvas').getContext('2d');
  const sample = 'กขคงจฉ สำเนาถูกต้อง Aa1';
  return ['monospace', 'serif'].some((fallback) => {
    c.font = `40px ${fallback}`;
    const base = c.measureText(sample).width;
    c.font = `40px "${family}", ${fallback}`;
    return Math.abs(c.measureText(sample).width - base) > 0.5;
  });
}

/** Load the bundled fonts before the first text is drawn. */
export async function loadFonts() {
  const jobs = [];
  for (const f of BUNDLED) {
    jobs.push(document.fonts.load(`400 40px "${f.family}"`, 'ก'));
    if (f.bold) jobs.push(document.fonts.load(`700 40px "${f.family}"`, 'ก'));
  }
  await Promise.allSettled(jobs);
  systemFonts = SYSTEM_CANDIDATES.filter(installed);
  ready = true;
  fontEvents.emit('ready');
}

export const fontsReady = () => ready;

export function fontStack(family) {
  return `"${family}", "Sarabun", sans-serif`;
}

/** Make sure a (possibly system) font is usable, then tell the view. */
export function ensureFont(family, bold) {
  const spec = `${bold ? 700 : 400} 40px ${fontStack(family)}`;
  if (document.fonts.check(spec, 'ก')) return;
  document.fonts.load(spec, 'ก').then(() => fontEvents.emit('ready'));
}

// ── Google Fonts, fetched once by the Go side and kept offline ─────────────

export const GOOGLE_FONTS = [
  'Prompt', 'Noto Sans Thai', 'Noto Serif Thai', 'IBM Plex Sans Thai', 'Anuphan', 'Bai Jamjuree', 'Chakra Petch',
  'Mitr', 'Pridi', 'Taviraj', 'Trirong', 'Athiti', 'Chonburi', 'Itim', 'Pattaya', 'K2D', 'Krub', 'KoHo',
  'Kodchasan', 'Niramit', 'Fahkwang', 'Thasadith', 'Srisakdi', 'Charmonman', 'Noto Sans Thai Looped',
  'Roboto', 'Open Sans', 'Inter', 'Montserrat', 'Lato', 'Poppins', 'Nunito', 'Raleway', 'Oswald',
  'Bebas Neue', 'Playfair Display', 'Merriweather', 'Lobster', 'Pacifico', 'Dancing Script', 'Great Vibes',
  'Satisfy', 'Caveat', 'Permanent Marker', 'Shadows Into Light', 'Roboto Mono',
];

const loaded = new Map(); // family → promise

/** Fetch (first time) and register a Google font; resolves when usable. */
export function loadGoogleFont(family) {
  if (loaded.has(family)) return loaded.get(family);
  const job = (async () => {
    const faces = await call('font.google', { family });
    await Promise.all(faces.map(async (f) => {
      const desc = { weight: f.weight || '400', style: f.style || 'normal' };
      if (f.range) desc.unicodeRange = f.range;
      const face = new FontFace(family, `url(${f.url})`, desc);
      document.fonts.add(face);
      await face.load().catch(() => {});
    }));
    remember(family);
    fontEvents.emit('ready');
  })();
  job.catch(() => loaded.delete(family));
  loaded.set(family, job);
  return job;
}

/** Make the fonts of an opened work file usable; resolves with those that are not to be had. */
export async function needFonts(families) {
  const missing = [];
  await Promise.all(families.map(async (f) => {
    if (BUNDLED.some((b) => b.family === f) || installed(f)) return;
    if (GOOGLE_FONTS.includes(f)) {
      try { await loadGoogleFont(f); return; } catch { /* offline */ }
    }
    missing.push(f);
  }));
  return missing;
}

const USED_KEY = 'img-editor.google-fonts';

function remember(family) {
  try {
    const list = JSON.parse(localStorage.getItem(USED_KEY) || '[]').filter((f) => f !== family);
    list.unshift(family);
    localStorage.setItem(USED_KEY, JSON.stringify(list.slice(0, 30)));
  } catch { /* full */ }
}

/** Google fonts used before are loaded at start, so saved work looks right. */
export function loadUsedGoogleFonts() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(USED_KEY) || '[]'); } catch { /* none */ }
  return Promise.allSettled(list.map((f) => loadGoogleFont(f)));
}

/** <option>s for a font picker: bundled, system, Google. */
export function fontOptionsHtml() {
  const opt = (f, label) => `<option value="${escapeHtml(f)}" style="font-family:'${escapeHtml(f)}'">${escapeHtml(label)}</option>`;
  const sys = systemFonts.filter((f) => !BUNDLED.some((b) => b.family === f));
  const google = GOOGLE_FONTS.filter((f) => !BUNDLED.some((b) => b.family === f) && !sys.includes(f));
  return `<optgroup label="${escapeHtml(groupLabel('bundled'))}">${BUNDLED.map((f) => opt(f.family, f.label)).join('')}</optgroup>
    ${sys.length ? `<optgroup label="${escapeHtml(groupLabel('system'))}">${sys.map((f) => opt(f, f)).join('')}</optgroup>` : ''}
    <optgroup label="${escapeHtml(groupLabel('google'))}">${google.map((f) => opt(f, f)).join('')}</optgroup>`;
}

let labels = { bundled: 'Bundled', system: 'System', google: 'Google Fonts' };
export function setFontGroupLabels(l) { labels = { ...labels, ...l }; }
const groupLabel = (k) => labels[k];
