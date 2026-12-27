import test from 'node:test';
import assert from 'node:assert/strict';

import { fontsOf, readDocument } from '../frontend/assets/js/editor/project-format.js';
import { PRESETS, bestDpi, designSize, mmOf, realSheet } from '../frontend/assets/js/editor/design.js';
import { defaultDev } from '../frontend/assets/js/editor/pixels.js';

let n = 0;
const read = (doc, names = ['images/0.png', 'images/1.jpg']) => readDocument(
  { format: 'pixmark', version: 1, width: 100, height: 50, dpi: 300, dev: defaultDev(), base: 'images/0.png', layers: [], ...doc },
  { defaults: defaultDev(), newId: () => `new${++n}`, pictures: new Map(names.map((x) => [x, `blob:${x}`])) },
);
const text = (extra) => ({ id: 'a', type: 'text', text: 'สวัสดี', cx: 1, cy: 2, size: 12, ...extra });

test('a document comes back as it was saved', () => {
  const dev = defaultDev();
  Object.assign(dev.background, { type: 'solid', color: '#ffeedd' });
  dev.adjust.contrast = 120;
  const path = { id: 'p', type: 'path', cx: 1, cy: 1, w: 9, h: 9, rot: 0, pts: [0.1, -0.2, 0.3, 0.4], erase: [{ size: 4, pts: [0, 0] }] };
  const d = read({ dev, layers: [text({ shadowColor: 'rgba(0,0,0,0.5)', font: 'Noto Sans Thai' }), path] });
  assert.deepEqual(d.dev, dev);
  assert.equal(d.dpi, 300);
  assert.equal(d.dropped, 0);
  assert.equal(d.layers[0].text, 'สวัสดี');
  assert.equal(d.layers[0].shadowColor, 'rgba(0,0,0,0.5)');
  assert.deepEqual({ ...d.layers[1], id: 'p' }, path);
  assert.deepEqual(fontsOf(d.layers), ['Noto Sans Thai']);
});

test('pictures come only from inside the file', () => {
  const image = (src) => ({ id: 'i', type: 'image', src, v: 5, cx: 1, cy: 1, w: 2, h: 2 });
  const d = read({ layers: [image('images/1.jpg'), image('/etc/passwd'), image('https://example.com/x.png'), { type: 'watermark', mode: 'text', text: 'x', src: '/a.png' }] });
  assert.equal(d.layers.length, 2);
  assert.equal(d.layers[0].src, 'blob:images/1.jpg');
  assert.equal(d.layers[0].v, 0);
  assert.equal(d.layers[1].src, undefined);
  assert.equal(d.dropped, 2);
});

test('markup cannot travel in ids, colours or keys', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const d = read({ layers: [text({ id: evil, color: evil, font: evil, [evil]: 1, nested: { color: evil } })], dev: { filter: evil, background: { type: 'solid', color: evil } } });
  const { text: _, ...rest } = d.layers[0];
  assert.ok(!JSON.stringify([rest, d.dev]).includes('<'));
  assert.equal(d.dev.background.type, 'solid');
  assert.equal(d.dev.background.color, '#ffffff');
});

test('notes stay connected under their new ids', () => {
  const note = (id, connect) => ({ id, type: 'note', cx: 1, cy: 1, w: 2, h: 2, connect });
  const d = read({ layers: [note('one', 'two'), note('two', 'gone')] });
  assert.equal(d.layers[0].connect, d.layers[1].id);
  assert.equal(d.layers[1].connect, null);
});

test('groups come back under new marks; anything else is no group', () => {
  const shape = (id, group) => ({ id, type: 'shape', cx: 1, cy: 1, w: 2, h: 2, ...(group === undefined ? {} : { group }) });
  const d = read({ layers: [shape('a', 'g'), shape('b', 'g'), shape('c', 'alone'), shape('d', 7), shape('e', '"><img>'), shape('f')] });
  const marks = d.layers.map((l) => l.group);
  assert.ok(marks[0] && marks[0] === marks[1] && marks[0] !== 'g');
  assert.deepEqual(marks.slice(2), [undefined, undefined, undefined, undefined]);
});

test('damaged and newer files are refused', () => {
  for (const bad of [{ format: 'x' }, { layers: {} }, { width: 0 }, { width: 1.5 }, { width: 1e6, height: 1e6 }, { base: 'images/9.png' }]) {
    assert.throws(() => read(bad), { message: 'err.project' });
  }
  assert.throws(() => read({ version: 2 }), { message: 'err.project_newer' });
  assert.equal(read({ layers: [null, 5, { type: 'script' }, text({ cx: 'x' }), { type: 'line', x1: 0 }] }).dropped, 5);
});

test('design sizes', () => {
  assert.deepEqual(designSize({ w: 210, h: 297, unit: 'mm', dpi: 300 }), { width: 2480, height: 3508, dpi: 300, error: '' });
  assert.deepEqual(designSize({ w: 1080, h: 1920, unit: 'px', dpi: 300 }), { width: 1080, height: 1920, dpi: 96, error: '' });
  assert.equal(designSize({ w: 0, h: 10, unit: 'px' }).error, 'small');
  assert.equal(designSize({ w: NaN, h: 10, unit: 'mm', dpi: 300 }).error, 'small');
  assert.equal(designSize({ w: 2000, h: 3000, unit: 'mm', dpi: 300 }).error, 'large');
  assert.equal(bestDpi(210, 297), 300);
  assert.ok(bestDpi(841, 1189) < 300);
  for (const [unit, list] of Object.entries(PRESETS)) {
    for (const [id, w, h] of list) assert.equal(designSize({ w, h, unit, dpi: bestDpi(w, h) }).error, '', id);
  }
  const s = realSheet(2480, 3508, 300);
  assert.ok(Math.abs(s.w - 210) < 0.1 && Math.abs(s.h - 297) < 0.1);
  assert.ok(Math.abs(mmOf(96, 96) - 25.4) < 1e-9);
});
