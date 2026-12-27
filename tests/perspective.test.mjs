import test from 'node:test';
import assert from 'node:assert/strict';
import { projection, warpBand } from '../frontend/assets/js/editor/perspective.js';

const quad = [{ x: 20, y: 12 }, { x: 170, y: 5 }, { x: 200, y: 180 }, { x: 0, y: 165 }];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

test('corners, interior and editable layers use the same projective transform', () => {
  const p = projection(quad, 85.6 / 54);
  assert.ok(Math.abs(p.width / p.height - 85.6 / 54) < 0.01);
  [[0, 0], [1, 0], [1, 1], [0, 1], [0.27, 0.43]].forEach(([u, v], i) => {
    const point = p.source(u, v);
    if (i < 4) {
      near(point.x, quad[i].x);
      near(point.y, quad[i].y);
    }
    const back = p.destination(point.x, point.y);
    near(back.x, u * p.width);
    near(back.y, v * p.height);
  });
});

test('reject crossed, collapsed and concave frames', () => {
  const [a, b, c, d] = quad;
  for (const points of [[a, c, b, d], [a, a, b, c], [a, b, { x: 60, y: 50 }, d]]) {
    assert.equal(projection(points), null);
  }
});

test('identity warp preserves pixels at the edges and across band boundaries', () => {
  const p = projection([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }]);
  const input = { width: 5, height: 4, data: Uint8ClampedArray.from({ length: 80 }, (_, i) => i * 3) };
  const pixels = [];
  for (let y = 0; y < 4; y += 2) {
    const band = { width: 5, height: 2, data: new Uint8ClampedArray(40) };
    warpBand(input, band, y, 4, p.matrix);
    pixels.push(...band.data);
  }
  assert.deepEqual(pixels, [...input.data]);
});

test('transparent neighbours do not tint the resampled pixel', () => {
  const input = { width: 2, height: 1, data: [255, 0, 0, 0, 0, 255, 0, 255] };
  const band = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
  warpBand(input, band, 0, 1, [2, 0, 0, 0, 1, 0, 0, 0]);
  assert.deepEqual([...band.data], [0, 255, 0, 128]);
});
