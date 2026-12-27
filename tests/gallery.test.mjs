import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDesign, cardYear, words } from '../frontend/assets/js/editor/gallery.js';
import { DESIGNS, KINDS, typeOf } from '../frontend/assets/js/editor/gallery-pages.js';
import { PRESETS } from '../frontend/assets/js/editor/design.js';
import { readDocument } from '../frontend/assets/js/editor/project-format.js';

const names = Object.fromEntries(['th', 'en'].map((l) => [l, JSON.parse(readFileSync(new URL(`../frontend/lang/${l}.json`, import.meta.url)))]));
// Every letter half as wide as it is high, and a margin of a tenth.
const measure = (l) => ({ w: Math.max(...l.text.split('\n').map((s) => s.length)) * l.size * 0.5 + l.size * 0.2, padX: l.size * 0.1 });
const build = (d, more = {}) => { let n = 0; return buildDesign(d, { width: d.w * 2, measure, newId: () => `n${++n}`, now: new Date(2026, 11, 27), ...more }); };

test('every design: a size that is offered, a name, whole layers that survive a work file', () => {
  assert.equal(new Set(DESIGNS.map((d) => d.id)).size, DESIGNS.length);
  for (const d of DESIGNS) {
    assert.ok(PRESETS[d.unit].some(([, w, h]) => w === d.w && h === d.h), `${d.id}: size`);
    for (const lang of ['th', 'en']) {
      assert.ok(names[lang][`gallery.${typeOf(d)}`], `${d.id}: name in ${lang}`);
      const { background, layers } = build(d, { lang });
      assert.ok(layers.length > 3 && layers.some((l) => l.type === 'text'), d.id);
      const back = readDocument({ format: 'pixmark', version: 1, width: 10, height: 10, base: 'b', dev: { background }, layers: structuredClone(layers) }, {
        defaults: { background: { type: '', color: '', from: '', to: '', angle: 0 } }, newId: () => 'x', pictures: new Map([['b', 'b']]),
      });
      assert.equal(back.dropped, 0, d.id);
      assert.equal(back.dev.background.type, background.type);
      const bare = ({ id, group, ...l }) => l;
      assert.deepEqual(back.layers.map(bare), layers.map(bare), d.id);
    }
  }
});

test('at least three designs of every type, under a named kind', () => {
  const types = Object.values(KINDS).flat();
  assert.deepEqual([...new Set(DESIGNS.map(typeOf))].sort(), [...types].sort());
  for (const type of types) assert.ok(DESIGNS.filter((d) => typeOf(d) === type).length >= 3, type);
  for (const kind of Object.keys(KINDS)) for (const lang of ['th', 'en']) assert.ok(names[lang][`gallery.${kind}`], kind);
});

test('text shrinks to its place and stands on the edge it is aligned to', () => {
  const page = (...pieces) => ({ w: 100, h: 100, page: '#fff', draw: () => pieces });
  const [fits, long, left, right] = build(page(
    words('ab', 50, 10, 10, '#000', { max: 50 }), words('x'.repeat(20), 50, 30, 10, '#000', { max: 50 }),
    words('ab', 10, 50, 10, '#000', { align: 'left' }), words('ab', 90, 70, 10, '#000', { align: 'right' }),
  )).layers;
  assert.equal(fits.size, 20);
  assert.ok(measure(long).w - 2 * measure(long).padX <= 100.001 && long.size > 9);
  assert.equal(left.cx - measure(left).w / 2 + measure(left).padX, 20);
  assert.equal(right.cx + measure(right).w / 2 - measure(right).padX, 180);
  assert.ok(!('max' in fits));
});

test('the year on a new-year card', () => {
  assert.equal(cardYear(new Date(2026, 11, 27), 'th'), 2570);
  assert.equal(cardYear(new Date(2027, 0, 3), 'th'), 2570);
  assert.equal(cardYear(new Date(2026, 11, 27), 'en'), 2027);
});
