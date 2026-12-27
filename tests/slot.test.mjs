import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coverRect, emptySlots, newSlot, startView } from '../frontend/assets/js/editor/slot.js';
import { ART, ART_KINDS, isArt } from '../frontend/assets/js/editor/art.js';
import { readDocument } from '../frontend/assets/js/editor/project-format.js';

const near = (a, b) => Object.keys(b).forEach((k) => assert.ok(Math.abs(a[k] - b[k]) < 1e-6, `${k}: ${a[k]} is not ${b[k]}`));

test('a picture fills its slot without being squeezed', () => {
  near(coverRect(400, 200, 100, 100), { sx: 100, sy: 0, sw: 200, sh: 200 });
  near(coverRect(200, 400, 100, 100, { zoom: 100, fx: 50, fy: 0 }), { sx: 0, sy: 0, sw: 200, sh: 200 });
  near(coverRect(400, 200, 100, 100, { zoom: 200, fx: 100, fy: 100 }), { sx: 300, sy: 100, sw: 100, sh: 100 });
  for (const [nw, nh, w, h, zoom] of [[3000, 2000, 50, 90, 130], [7, 900, 300, 20, 400], [640, 480, 640, 480, 100]]) {
    const r = coverRect(nw, nh, w, h, { zoom, fx: 77, fy: 12 });
    assert.ok(Math.abs(r.sw / r.sh - w / h) < 1e-6);
    assert.ok(r.sx >= 0 && r.sy >= 0 && r.sx + r.sw <= nw + 1e-6 && r.sy + r.sh <= nh + 1e-6);
  }
  near(coverRect(400, 200, 100, 100, { zoom: NaN, fx: -9, fy: 900 }), { sx: 0, sy: 0, sw: 200, sh: 200 });
});

test('a tall picture starts a little above its middle', () => {
  assert.equal(startView(300, 900, 100, 100).fy, 30);
  assert.equal(startView(900, 300, 100, 100).fy, 50);
});

test('an empty slot stays in the work file, a picture that is lost does not', () => {
  const layers = [{ ...newSlot(5, 5, 4, 4, { slot: 'person', mask: 'arch' }), id: 'a' }, { ...newSlot(5, 5, 4, 4), id: 'b', src: 'gone' }];
  const { slot, ...plain } = newSlot(5, 5, 4, 4);
  layers.push({ ...plain, id: 'c' });
  const back = readDocument({ format: 'pixmark', version: 1, width: 10, height: 10, base: 'b', layers }, {
    defaults: {}, newId: () => 'x', pictures: new Map([['b', 'b']]),
  });
  assert.equal(back.layers.length, 1);
  assert.equal(back.dropped, 2);
  assert.equal(back.layers[0].slot, 'person');
  assert.equal(back.layers[0].mask, 'arch');
  assert.equal(emptySlots(back.layers), 1);
  assert.equal(emptySlots([{ ...back.layers[0], hidden: true }]), 0);
});

test('ornaments: whole drawings, with a name in both languages', () => {
  const names = ['th', 'en'].map((l) => JSON.parse(readFileSync(new URL(`../frontend/lang/${l}.json`, import.meta.url))));
  for (const kind of ART_KINDS) {
    const { w, h, parts } = ART[kind];
    assert.ok(w > 0 && h > 0 && parts.length, kind);
    for (const [d, width] of parts) assert.ok(/^M/.test(d) && !/NaN|undefined|Infinity/.test(d) && width >= 0, kind);
    for (const n of names) assert.ok(n[`shape.${kind}`], kind);
    assert.ok(isArt(kind));
  }
  assert.ok(!isArt('toString') && !isArt('rect'));
});
