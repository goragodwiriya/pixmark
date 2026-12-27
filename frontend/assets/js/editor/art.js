// Ornaments: drawings in one colour, used like any other shape (kind
// 'art-...'). Each is a list of parts in its own w × h box around 0,0: SVG
// path data, filled, or drawn with a line of the given width.
//
// All of them are made here from curves - nothing is taken from elsewhere.

const D = Math.PI / 180;
const n = (v) => Math.round(v * 100) / 100;
const at = (r, deg, x = 0, y = 0) => [x + r * Math.cos(deg * D), y + r * Math.sin(deg * D)];

/** A leaf or petal from x, y, pointing towards deg. */
function leaf(x, y, len, width, deg) {
  const [tx, ty] = at(len, deg, x, y), [mx, my] = at(len * 0.45, deg, x, y);
  const [ax, ay] = at(width, deg + 90, mx, my), [bx, by] = at(width, deg - 90, mx, my);
  return `M${n(x)} ${n(y)}Q${n(ax)} ${n(ay)} ${n(tx)} ${n(ty)}Q${n(bx)} ${n(by)} ${n(x)} ${n(y)}Z`;
}

const dot = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
const line = (points) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}`;
const times = (count, make) => Array.from({ length: count }, (_, i) => make(i, (i * 360) / count)).flat().join('');

/** A closed curve whose distance from the middle is radius(degrees). */
function around(radius, step = 2) {
  const out = [];
  for (let a = 0; a < 360; a += step) out.push(at(radius(a), a));
  return `${line(out)}Z`;
}

/** A scroll winding into cx, cy: from r at `from` degrees, `turns` round. */
function scroll(cx, cy, r, from, turns) {
  const out = [], steps = Math.ceil(Math.abs(turns) * 28);
  for (let i = 0; i <= steps; i++) out.push(at(r * (1 - (0.82 * i) / steps), from + (turns * 360 * i) / steps, cx, cy));
  return line(out);
}

/** Path data mirrored over the diagonal, or over the upright through the middle. */
const flip = (d, how) => d.replace(/([MLQC])([^MLQCaZ]*)/g, (_, c, nums) => {
  const v = nums.trim().split(/[ ,]+/).map(Number), out = [];
  for (let i = 0; i < v.length; i += 2) out.push(...(how === 'diagonal' ? [v[i + 1], v[i]] : [-v[i], v[i + 1]]));
  return c + out.join(' ');
});
const both = (d, how) => d + flip(d, how);

/** Leaves on both sides of a cubic curve p0..p3. */
function alongCurve(p, count, len, width, { spread = 42, from = 0.08, to = 0.96, taper = 0.45 } = {}) {
  const pos = (t, k) => (1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k];
  let d = '';
  for (let i = 0; i < count; i++) {
    const t = from + ((to - from) * i) / (count - 1), e = 0.01;
    const x = pos(t, 0), y = pos(t, 1), dir = Math.atan2(pos(t + e, 1) - y, pos(t + e, 0) - x) / D;
    const k = 1 - taper * (i / (count - 1));
    d += leaf(x, y, len * k, width * k, dir + (i % 2 ? spread : -spread));
  }
  return d + leaf(p[3][0], p[3][1], len * 0.6, width * 0.6, Math.atan2(p[3][1] - p[2][1], p[3][0] - p[2][0]) / D);
}
const curve = (p) => `M${p[0].join(' ')}C${p.slice(1).flat().join(' ')}`;

const STEM = [[0, 48], [-7, 20], [7, -8], [0, -36]];
const CORNER = [[-35, 38], [-38, -18], [-18, -38], [38, -35]];
const LAUREL = [[-4, 44], [-44, 40], [-50, -8], [-26, -40]];

export const ART = {
  // corners: drawn for the top left; turn them for the others
  'art-corner': { w: 100, h: 100, parts: [
    [both('M-46 -46C-30 -48 -8 -46 6 -36C14 -30 22 -30 28 -34', 'diagonal') + both(scroll(28, -41, 7.5, 90, -1.35), 'diagonal') + both(scroll(-8, -24, 9.5, -70, 1.4), 'diagonal') + both('M34 -44C40 -48 45 -48 49 -46', 'diagonal'), 2],
    [leaf(-46, -46, 40, 9, 45) + both(leaf(-40, -44, 27, 7, 14), 'diagonal') + both(leaf(-8, -40, 19, 5, -22), 'diagonal') + both(leaf(8, -35, 17, 5, 48), 'diagonal') + leaf(-10, -10, 15, 4.5, 45), 0],
    [dot(-14, -14, 2.4), 0],
  ] },
  'art-corner-leaf': { w: 100, h: 100, parts: [
    [curve(CORNER), 1.1], [alongCurve(CORNER, 17, 17, 5.4, { taper: 0, from: 0.03, to: 0.95 }) + leaf(-35, 38, 11, 3.4, 88), 0],
  ] },
  'art-corner-line': { w: 100, h: 100, parts: [
    ['M-48 48V-48H48M-41 34V-41H34M-41 -27H-27V-41M-34 20V-20H-20V-34H20', 1.3], ['M-34 -39L-29 -34L-34 -29L-39 -34Z', 0],
  ] },
  // round frames, for a picture in the middle
  'art-ring': { w: 100, h: 100, hole: 0.62, parts: [
    [dot(0, 0, 33) + dot(0, 0, 36), 0.8],
    [times(16, (i, a) => leaf(...at(37.5, a), i % 2 ? 8 : 12, i % 2 ? 2.6 : 4, a)), 0],
    [times(32, (i, a) => dot(...at(34.5, a + 5.6), 0.55)) + times(16, (i, a) => dot(...at(43.5, a + 11.25), 0.9)), 0],
    [times(16, (i, a) => scroll(...at(40.5, a + 11.25 - 4), 2.6, a + 180, 0.9) + scroll(...at(40.5, a + 11.25 + 4), 2.6, a + 180, -0.9)), 0.7],
  ] },
  'art-ring-lace': { w: 100, h: 100, hole: 0.72, parts: [
    [around((a) => 42 + 5 * Math.cos(a * 12 * D)) + around((a) => 42 - 5 * Math.cos(a * 12 * D)), 0.9], [dot(0, 0, 36.5), 0.7],
    [times(12, (i, a) => dot(...at(48.4, a), 1.1)), 0],
  ] },
  'art-wreath': { w: 100, h: 100, hole: 0.66, parts: [
    [dot(0, 0, 39.5), 0.7],
    [times(36, (i, a) => leaf(...at(39.5, a), 10.5, 3.4, a + 90 + (i % 2 ? -34 : 34))), 0],
  ] },
  'art-ring-thin': { w: 100, h: 100, hole: 0.8, parts: [
    [dot(0, 0, 46), 1.2], [dot(0, 0, 42.8), 0.4],
    [times(4, (i, a) => { const [x, y] = at(46, a); return `M${n(x - 3)} ${n(y)}L${n(x)} ${n(y - 3)}L${n(x + 3)} ${n(y)}L${n(x)} ${n(y + 3)}Z`; }), 0],
  ] },
  // plants
  'art-branch': { w: 44, h: 100, parts: [[curve(STEM), 1.1], [alongCurve(STEM, 13, 21, 6.4), 0]] },
  'art-laurel': { w: 100, h: 100, parts: [
    [both(curve(LAUREL), 'upright'), 1], [both(alongCurve(LAUREL, 17, 17, 5.4, { spread: 36, taper: 0.35 }), 'upright'), 0],
  ] },
  'art-flower': { w: 100, h: 100, parts: [
    [times(6, (i, a) => leaf(...at(9.5, a - 90), 40, 25, a - 90)), 0], [dot(0, 0, 7.5), 0],
  ] },
  'art-bloom': { w: 100, h: 100, parts: [
    [times(22, (i, a) => leaf(...at(31, a), 19, 5.6, a)) + times(16, (i, a) => leaf(...at(16.5, a + 8), 13.5, 4.4, a + 8)) + times(9, (i, a) => leaf(...at(6, a), 9.5, 3.6, a)) + dot(0, 0, 3.4), 0],
  ] },
  'art-lotus': { w: 100, h: 64, parts: [
    [[-78, -52, -26, 0, 26, 52, 78].map((a, i) => leaf(0, 23, [41, 47, 51, 53, 51, 47, 41][i], [11, 11.5, 12, 12.5, 12, 11.5, 11][i], a - 90)).join(''), 0],
    [both('M-6 27C-18 26 -32 27 -46 23', 'upright') + 'M-14 30.6C-6 32 6 32 14 30.6', 1.2],
  ] },
  // small things
  'art-divider': { w: 100, h: 16, parts: [
    [both('M-9 0C-18 -5 -24 -5 -30 0C-36 5 -42 2 -49 0', 'upright') + both(scroll(-12.6, 1.8, 3.8, -60, 1), 'upright'), 0.8],
    [`M0 -6L4.6 0L0 6L-4.6 0Z${both(leaf(-24, -4, 9, 2.6, 200), 'upright')}`, 0],
  ] },
  'art-swash': { w: 100, h: 12, parts: [['M-49 3C-20 -5 18 -6 49 -2C20 -3 -16 0 -34 4C-10 1 14 0 33 2C8 2 -14 4 -28 5.6C-34 6 -42 4 -49 3Z', 0]] },
  'art-wave': { w: 100, h: 14, parts: [[line(Array.from({ length: 101 }, (_, i) => [i - 50 + 0.0, 5 * Math.sin(i * 0.3142 * 2)]).map(([x, y]) => [x * 0.97, y])), 2.2]] },
  'art-rays': { w: 100, h: 100, parts: [[times(18, (i, a) => `M0 0L${at(50, a - 5).map(n).join(' ')}L${at(50, a + 5).map(n).join(' ')}Z`), 0]] },
  'art-burst': { w: 100, h: 100, parts: [
    [times(20, (i, a) => line([at(i % 2 ? 20 : 14, a), at(i % 2 ? 33 : 45, a)])), 1.5], [times(20, (i, a) => dot(...at(i % 2 ? 35 : 47, a), i % 2 ? 1.8 : 2.6)), 0],
  ] },
  'art-dots': { w: 100, h: 100, parts: [[Array.from({ length: 36 }, (_, i) => dot(-45 + (i % 6) * 18, -45 + Math.floor(i / 6) * 18, 3)).join(''), 0]] },
  'art-blob': { w: 100, h: 100, parts: [[around((a) => 40 + 6 * Math.sin(a * 2 * D + 0.6) + 3.6 * Math.sin(a * 3 * D + 2)), 0]] },
  'art-ribbon': { w: 56, h: 100, parts: [['M-19 43L10 -14C20 -36 12 -43 0 -43C-12 -43 -20 -36 -10 -14L19 43', 10]] },
  'art-candle': { w: 30, h: 100, parts: [['M-8 -10C-8 -14 8 -14 8 -10V46H-8Z', 0], ['M0 -12V-20', 1.4], ['M0 -48C10 -34 8 -20 0 -20C-8 -20 -10 -34 0 -48Z', 0]] },
};

export const ART_KINDS = Object.keys(ART);
export const isArt = (kind) => Object.hasOwn(ART, kind);

let paths = null;
/** Draw an ornament in the box w × h around 0,0. */
export function drawArt(ctx, kind, w, h, color) {
  const art = ART[kind];
  paths ||= new Map();
  if (!paths.has(kind)) paths.set(kind, art.parts.map(([d, width]) => [new Path2D(d), width]));
  ctx.save();
  ctx.scale(w / art.w, h / art.h);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [path, width] of paths.get(kind)) {
    if (width) { ctx.lineWidth = width; ctx.stroke(path); } else ctx.fill(path);
  }
  ctx.restore();
}

/** The same as an <svg>, for buttons. */
export function artSvg(kind) {
  const { w, h, parts } = ART[kind], s = Math.max(w, h);
  return `<svg class="art" viewBox="${-s / 2} ${-s / 2} ${s} ${s}">${parts.map(([d, width]) => `<path d="${d}" ${width ? `fill="none" stroke="currentColor" stroke-width="${width * 1.5}" stroke-linecap="round"` : 'fill="currentColor" stroke="none"'}/>`).join('')}</svg>`;
}
