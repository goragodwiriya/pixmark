import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alignMoves, clickTarget, distributeMoves, gather, inFrame, insideGroup, place, renew, reorder, scaled, settled, tidyGroups, toggled, turned, union, unitsOf, withGroups,
} from '../frontend/assets/js/editor/arrange.js';

const L = (id, group) => ({ id, type: 'shape', ...(group ? { group } : {}) });
const layers = [L('a'), L('b', 'g'), L('c', 'g'), L('d'), L('e', 'h'), L('f', 'h')];
const ids = (list) => list.map((l) => l.id).join('');
const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('a click takes the group; inside a group it takes the layer', () => {
  assert.deepEqual(withGroups(layers, ['c', 'a']), ['a', 'b', 'c']);
  assert.deepEqual(clickTarget(layers, [], layers[1]), ['b', 'c']);
  assert.deepEqual(clickTarget(layers, ['b', 'c'], layers[1]), ['b', 'c']);
  assert.deepEqual(clickTarget(layers, ['b'], layers[2]), ['c']);
  assert.deepEqual(clickTarget(layers, ['b'], layers[4]), ['e', 'f']);
  assert.equal(insideGroup(layers, ['b']), 'g');
  assert.equal(insideGroup(layers, ['b', 'c']), null);
  assert.equal(insideGroup(layers, ['b', 'd']), null);
  assert.equal(insideGroup(layers, []), null);
  assert.deepEqual(settled(layers, ['a', 'b']), ['a', 'b', 'c']);
  assert.deepEqual(settled(layers, ['b']), ['b']);
  assert.deepEqual(unitsOf(layers, ['a', 'b', 'c', 'e']).map(ids), ['a', 'bc', 'e']);
});

test('a frame takes what it touches, not a backdrop, nor locked and hidden layers', () => {
  const boxes = { a: box(0, 0, 100, 100), b: box(10, 10, 20, 20), c: box(38, 38, 60, 60), d: box(80, 80, 90, 90) };
  const list = [L('a'), L('b'), L('c'), L('d'), { ...L('b'), locked: true }, { ...L('b'), hidden: true }];
  assert.deepEqual(inFrame(list, box(5, 5, 40, 40), (l) => boxes[l.id]), ['b', 'c']);
});

test('aligning', () => {
  const boxes = [box(0, 0, 10, 10), box(50, 20, 90, 80)];
  const ref = union(boxes);
  assert.deepEqual(ref, box(0, 0, 90, 80));
  const after = (kind) => alignMoves(boxes, kind, ref).map((m, i) => [boxes[i].minX + m.dx, boxes[i].minY + m.dy]);
  assert.deepEqual(after('left'), [[0, 0], [0, 20]]);
  assert.deepEqual(after('center'), [[40, 0], [25, 20]]);
  assert.deepEqual(after('right'), [[80, 0], [50, 20]]);
  assert.deepEqual(after('top'), [[0, 0], [50, 0]]);
  assert.deepEqual(after('middle'), [[0, 35], [50, 10]]);
  assert.deepEqual(after('bottom'), [[0, 70], [50, 20]]);
});

test('spacing out leaves equal gaps, whatever the order and the sizes', () => {
  const boxes = [box(100, 0, 120, 1), box(0, 0, 10, 1), box(12, 0, 42, 1), box(50, 0, 60, 1)];
  const moved = boxes.map((b, i) => { const { dx, dy } = distributeMoves(boxes, 'x')[i]; assert.equal(dy, 0); return [b.minX + dx, b.maxX + dx]; }).sort((a, b) => a[0] - b[0]);
  assert.deepEqual([moved[0][0], moved.at(-1)[1]], [0, 120]);
  const gaps = moved.slice(1).map((m, i) => m[0] - moved[i][1]);
  gaps.forEach((g) => near(g, gaps[0]));
  assert.deepEqual(distributeMoves(boxes.slice(0, 2), 'x'), [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
});

test('order: a step passes a whole group and never splits one', () => {
  assert.equal(ids(reorder(layers, ['a'], 'up')), 'bcadef');
  assert.equal(ids(reorder(layers, ['d'], 'down')), 'adbcef');
  assert.equal(ids(reorder(layers, ['b', 'c'], 'up')), 'adbcef');
  assert.equal(ids(reorder(layers, ['a', 'd'], 'up')), 'bcaefd');
  assert.equal(ids(reorder(layers, ['e', 'f'], 'up')), 'abcdef');
  assert.equal(ids(reorder(layers, ['b'], 'up')), 'acbdef');
  assert.equal(ids(reorder(layers, ['a', 'e', 'f'], 'top')), 'bcdaef');
  assert.equal(ids(reorder(layers, ['d'], 'bottom')), 'dabcef');
  assert.equal(ids(gather(layers, ['a', 'd'])), 'bcadef');
});

test('order inside a group stays inside it', () => {
  assert.equal(ids(reorder(layers, ['c'], 'up')), 'abcdef');
  assert.equal(ids(reorder(layers, ['b'], 'top')), 'acbdef');
  assert.equal(ids(reorder(layers, ['f'], 'bottom')), 'abcdfe');
});

test('adding to and taking from the selection', () => {
  assert.deepEqual(toggled(layers, ['a'], layers[1]), ['a', 'b', 'c']);
  assert.deepEqual(toggled(layers, ['a', 'b', 'c'], layers[2]), ['a']);
  assert.deepEqual(toggled(layers, ['b'], layers[3]), ['b', 'c', 'd']);
  assert.deepEqual(toggled(layers, ['b'], layers[2]), ['b', 'c']);
  assert.deepEqual(toggled(layers, ['b'], layers[1]), []);
});

test('dragging in the list: into a group, out of it, and a group past a group', () => {
  const drop = (...args) => {
    const list = place(structuredClone(layers), ...args);
    return list.map((l) => l.id + (l.group || '')).join(' ');
  };
  assert.equal(drop(['d'], 'b', 'above'), 'a bg dg cg eh fh');
  assert.equal(drop(['d'], 'c', 'above'), 'a bg cg d eh fh');
  assert.equal(drop(['d'], 'c', 'above', 'g'), 'a bg cg dg eh fh');
  assert.equal(drop(['b'], 'c', 'above', ''), 'a cg b d eh fh');
  assert.equal(drop(['b'], 'd', 'above'), 'a cg d b eh fh');
  assert.equal(drop(['b'], 'c', 'above'), 'a cg bg d eh fh');
  assert.equal(drop(['b'], 'f', 'below'), 'a cg d eh bh fh');
  assert.equal(drop(['b', 'c'], 'e', 'above'), 'a d eh fh bg cg');
  assert.equal(drop(['b', 'c'], 'f', 'below'), 'a d bg cg eh fh');
  assert.equal(drop(['b'], 'b', 'above'), 'a bg cg d eh fh');
});

test('copies get their own groups and connections; half a group is loose', () => {
  let n = 0;
  const all = [{ ...L('x', 'g'), connect: 'y' }, L('y', 'g'), L('z', 'h'), L('w', 'h')];
  const c = renew(structuredClone(all.slice(0, 3)), () => `n${++n}`, all);
  assert.ok(c[0].group && c[0].group === c[1].group && c[0].group !== 'g');
  assert.equal(c[0].connect, c[1].id);
  assert.equal('group' in c[2], false);
  const one = [L('p', 'g'), L('q', 'h'), L('r', 'h')];
  tidyGroups(one);
  assert.deepEqual(one.map((l) => l.group), [undefined, 'h', 'h']);
});

test('growing and turning as one', () => {
  const line = { type: 'line', x1: 10, y1: 10, x2: 20, y2: 10, width: 4 };
  assert.deepEqual(scaled(line, 2, 2, 10, 10), { x1: 10, y1: 10, x2: 30, y2: 10, width: 8 });
  const text = { type: 'text', cx: 5, cy: 5, size: 10, stroke: 1 };
  assert.deepEqual(scaled(text, 3), { cx: 15, cy: 15, size: 30, stroke: 3 });
  const path = { type: 'path', cx: 0, cy: 0, w: 2, h: 2, size: 1, erase: [{ size: 5, pts: [1] }] };
  assert.equal(scaled(path, 2).erase[0].size, 10);
  assert.equal(path.erase[0].size, 5);
  const t = turned({ type: 'shape', cx: 10, cy: 0, rot: 170 }, 90, 0, 0);
  near(t.cx, 0); near(t.cy, 10); assert.equal(t.rot, -100);
  assert.deepEqual(scaled({ type: 'watermark' }, 2), {});
});
