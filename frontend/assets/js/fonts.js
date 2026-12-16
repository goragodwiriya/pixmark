// Fonts for text layers. The bundled ones (assets/fonts, declared in app.css)
// work the same on every computer; system fonts are offered only when they
// are actually installed.

import { emitter } from './util.js';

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
