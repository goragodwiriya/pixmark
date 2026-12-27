// Turning a whole design to another colour. Every colour keeps how light it
// is (OKLab), so words stay as readable on their background as they were.
// The main colour gets the hue asked for and the others come close to it,
// each on its own side, so the whole is one tone. White, black and greys stay.

const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** '#rrggbb' → {L, C, h}: lightness 0-1, colourfulness, hue in degrees. */
export function toLch(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const q = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(a, q), h: ((Math.atan2(q, a) * 180) / Math.PI + 360) % 360 };
}

function rgbOf({ L, C, h }) {
  const a = C * Math.cos((h * Math.PI) / 180), q = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * q) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * q) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * q) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Back to '#rrggbb'; a colour a screen cannot show gets paler, not lighter or darker. */
export function toHex(lch) {
  const fits = (C) => rgbOf({ ...lch, C }).every((v) => v > -0.0005 && v < 1.0005);
  let C = lch.C;
  if (!fits(C)) {
    let lo = 0;
    for (let i = 0; i < 16; i++) { const mid = (lo + C) / 2; if (fits(mid)) lo = mid; else C = mid; }
    C = lo;
  }
  return `#${rgbOf({ ...lch, C }).map((v) => Math.round(gam(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')}`;
}

const HEX = /^#[0-9a-f]{6}$/i;
const GREY = 0.03; // less colourful than this has no hue to speak of
const SHOWN = { fill: (l) => l.fillOn !== false, stroke: (l) => l.strokeWidth > 0, strokeColor: (l) => l.stroke > 0, borderColor: (l) => l.border > 0, bgColor: (l) => l.bg };

/** How much of the page a layer takes, roughly. */
function share(l, page) {
  const area = l.type === 'text' ? l.size * l.size * 0.5 * l.text.length
    : l.type === 'line' ? Math.hypot(l.x2 - l.x1, l.y2 - l.y1) * l.width : l.w * l.h;
  return Math.min(1, area / (page.w * page.h));
}

/** The colour seen most, {C, h}: that of a coloured page, else colourful and large counts for more. null when all is grey. */
function mainColour(background, layers, page) {
  const paper = ['color', 'from'].map((key) => background[key]).find((v) => HEX.test(v || ''));
  if (paper && toLch(paper).C >= 0.05) return toLch(paper);
  const bins = new Array(36).fill(0), sum = new Array(36).fill(0);
  const add = (hex, weight) => {
    const { C, h } = toLch(hex);
    if (C < GREY) return;
    const i = Math.floor(h / 10) % 36;
    bins[i] += C * weight;
    sum[i] += weight;
  };
  for (const key of ['color', 'from', 'to']) if (HEX.test(background[key] || '')) add(background[key], key === 'color' ? 1 : 0.5);
  for (const l of layers) {
    for (const [key, v] of Object.entries(l)) {
      if (key !== 'text' && typeof v === 'string' && HEX.test(v) && (SHOWN[key]?.(l) ?? true)) add(v, Math.sqrt(share(l, page)) * (l.opacity ?? 1));
    }
  }
  const near = bins.map((v, i) => v + 0.7 * (bins[(i + 1) % 36] + bins[(i + 35) % 36]));
  const best = near.indexOf(Math.max(...near));
  if (!(near[best] > 0)) return null;
  return { h: best * 10 + 5, C: sum[best] ? bins[best] / sum[best] : 0.1 };
}

/** {background, layers} in the tone of `hex`; a grey one takes the colour out. */
export function retone({ background, layers }, hex, page) {
  if (!HEX.test(hex)) return { background, layers };
  const want = toLch(hex), from = mainColour(background, layers, page);
  if (from === null) return { background, layers };
  // A soft tone (brown, sage) makes the colours softer, a strong one never stronger.
  const soft = Math.min(1, Math.max(0.5, want.C / from.C));
  const turned = (h) => (want.h + 35 * Math.tanh((((h - from.h + 540) % 360) - 180) / 70) + 360) % 360;
  const change = (c) => {
    const lch = toLch(c);
    if (want.C < GREY) return toHex({ ...lch, C: lch.C * 0.08 });
    return lch.C < 0.004 ? c : toHex({ ...lch, C: lch.C * soft, h: turned(lch.h) });
  };
  const all = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k !== 'text' && typeof v === 'string' && HEX.test(v) ? change(v) : v]));
  return { background: all(background), layers: layers.map(all) };
}
