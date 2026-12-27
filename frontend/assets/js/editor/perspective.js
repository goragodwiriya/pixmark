// The corners are image edges in clockwise order, starting at top left.
// Map the unit square to the quadrilateral so every output pixel can
// sample the source directly, with no holes along diagonal edges.
export function projection(points, ratio = 0) {
  const [p, q, r, s] = points;
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    const dx = b.x - a.x, dy = b.y - a.y;
    // Reject crossed, concave and nearly collinear corners.
    const cross = dx * (c.y - a.y) - dy * (c.x - a.x);
    if (!(cross >= Math.max(4, Math.hypot(dx, dy) * 2))) return null;
  }

  const dx = p.x - q.x + r.x - s.x, dy = p.y - q.y + r.y - s.y;
  const det = (q.x - r.x) * (s.y - r.y) - (s.x - r.x) * (q.y - r.y);
  const g = (dx * (s.y - r.y) - dy * (s.x - r.x)) / det;
  const h = (dy * (q.x - r.x) - dx * (q.y - r.y)) / det;
  const a = q.x * (1 + g) - p.x, b = s.x * (1 + h) - p.x;
  const d = q.y * (1 + g) - p.y, e = s.y * (1 + h) - p.y;

  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  let w = Math.max(distance(p, q), distance(r, s));
  let height = Math.max(distance(q, r), distance(s, p));
  if (ratio > 0) {
    // Keep the long edge when fitting a known document shape.
    const long = Math.max(w, height);
    w = long * Math.min(1, ratio);
    height = long * Math.min(1, 1 / ratio);
  }
  const width = Math.max(1, Math.round(w));
  height = Math.max(1, Math.round(height));

  function source(u, v) {
    const z = 1 + g * u + h * v;
    return { x: (a * u + b * v + p.x) / z, y: (d * u + e * v + p.y) / z };
  }
  // Inverse transform for editable layer anchors and line endpoints.
  function destination(x, y) {
    const A = a - x * g, B = b - x * h, D = d - y * g, E = e - y * h;
    const z = A * E - B * D;
    if (Math.abs(z) < 1e-8) return { x, y };
    return {
      x: width * ((x - p.x) * E - (y - p.y) * B) / z,
      y: height * ((y - p.y) * A - (x - p.x) * D) / z,
    };
  }
  return { width, height, source, destination, matrix: [a, b, p.x, d, e, p.y, g, h] };
}

// Bilinear sampling in premultiplied alpha. The input may be a smaller
// preview of the same image. A band can be drawn without a full-size buffer.
export function warpBand(input, band, start, height, matrix, scaleX = 1, scaleY = 1) {
  const { width: w, height: h, data: src } = input;
  const { width, data: dst } = band;
  const [a, b, c, d, e, f, g, k] = matrix;
  let out = 0;
  for (let row = start; row < start + band.height; row++) {
    const v = (row + 0.5) / height;
    for (let col = 0; col < width; col++, out += 4) {
      const u = (col + 0.5) / width;
      const z = 1 / (1 + g * u + k * v);
      const x = Math.max(0, Math.min(w - 1, (a * u + b * v + c) * z * scaleX - 0.5));
      const y = Math.max(0, Math.min(h - 1, (d * u + e * v + f) * z * scaleY - 0.5));
      const ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy;
      const tl = (iy * w + ix) * 4, tr = ix + 1 < w ? tl + 4 : tl;
      const step = iy + 1 < h ? w * 4 : 0;
      const bl = tl + step, br = tr + step;
      const l0 = (1 - tx) * (1 - ty) * src[tl + 3], r0 = tx * (1 - ty) * src[tr + 3];
      const l1 = (1 - tx) * ty * src[bl + 3], r1 = tx * ty * src[br + 3];
      const alpha = l0 + r0 + l1 + r1;
      dst[out + 3] = alpha;
      if (alpha) {
        for (let i = 0; i < 3; i++) {
          dst[out + i] = (l0 * src[tl + i] + r0 * src[tr + i] + l1 * src[bl + i] + r1 * src[br + i]) / alpha;
        }
      }
    }
  }
}
