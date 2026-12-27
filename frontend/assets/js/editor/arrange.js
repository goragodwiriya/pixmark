// Several layers at once: which ones go together, lining them up, spacing
// them out, their order, and growing or turning them as one. Works on plain
// layers and boxes, without the page or the document (tests/).
//
// A group is a mark on its layers (layer.group, the same id on each); groups
// do not nest. A "unit" is what moves as one: a whole group, or a layer.
// Boxes are {minX, minY, maxX, maxY}.

const DEG = Math.PI / 180;

// ── picking ────────────────────────────────────────────────────────────────

/** ids with the rest of their groups, in the order of the layers. */
export function withGroups(layers, ids) {
  const want = new Set(ids);
  const groups = new Set(layers.filter((l) => l.group && want.has(l.id)).map((l) => l.group));
  return layers.filter((l) => want.has(l.id) || (l.group && groups.has(l.group))).map((l) => l.id);
}

/** Whether the selection is part of one group, not all of it: the user went inside it. */
export function insideGroup(layers, ids) {
  const picked = layers.filter((l) => ids.includes(l.id));
  const group = picked[0]?.group;
  if (!group || !picked.every((l) => l.group === group)) return null;
  return picked.length < layers.filter((l) => l.group === group).length ? group : null;
}

/** A selection with no half groups in it, unless it is inside one. */
export const settled = (layers, ids) => (insideGroup(layers, ids) ? ids : withGroups(layers, ids));

/** What a click on a layer selects: its whole group, or just it inside a group already gone into. */
export function clickTarget(layers, ids, hit) {
  if (hit.group && insideGroup(layers, ids) === hit.group) return [hit.id];
  return withGroups(layers, [hit.id]);
}

/** The selected layers as units, in the order of the layers. */
export function unitsOf(layers, ids) {
  const picked = layers.filter((l) => ids.includes(l.id));
  const inside = insideGroup(layers, ids);
  const units = new Map();
  for (const l of picked) {
    const key = l.group && !inside ? `g${l.group}` : `l${l.id}`;
    if (!units.has(key)) units.set(key, []);
    units.get(key).push(l);
  }
  return [...units.values()];
}

/** The layers a frame dragged over the picture takes: those it touches, but not a backdrop it is drawn on. */
export function inFrame(layers, frame, boxOf) {
  const ids = [];
  for (const l of layers) {
    if (l.hidden || l.locked || l.type === 'watermark') continue;
    const b = boxOf(l);
    const touches = b.minX <= frame.maxX && b.maxX >= frame.minX && b.minY <= frame.maxY && b.maxY >= frame.minY;
    const holds = b.minX < frame.minX && b.maxX > frame.maxX && b.minY < frame.minY && b.maxY > frame.maxY;
    if (touches && !holds) ids.push(l.id);
  }
  return ids;
}

export function union(boxes) {
  if (!boxes.length) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.minX)), minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)), maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/**
 * The selection after adding or taking out the layer clicked: whole groups,
 * or single layers of the group the user has gone into.
 */
export function toggled(layers, ids, hit) {
  if (hit.group && insideGroup(layers, ids) === hit.group) {
    return ids.includes(hit.id) ? ids.filter((id) => id !== hit.id) : [...ids, hit.id];
  }
  const unit = withGroups(layers, [hit.id]);
  if (unit.every((id) => ids.includes(id))) return ids.filter((id) => !unit.includes(id));
  return withGroups(layers, [...ids, hit.id]);
}

// ── lining up ──────────────────────────────────────────────────────────────

/** How far each box moves to line up with ref. kind: left | center | right | top | middle | bottom */
export function alignMoves(boxes, kind, ref) {
  return boxes.map((b) => {
    switch (kind) {
      case 'left': return { dx: ref.minX - b.minX, dy: 0 };
      case 'center': return { dx: (ref.minX + ref.maxX - b.minX - b.maxX) / 2, dy: 0 };
      case 'right': return { dx: ref.maxX - b.maxX, dy: 0 };
      case 'top': return { dx: 0, dy: ref.minY - b.minY };
      case 'middle': return { dx: 0, dy: (ref.minY + ref.maxY - b.minY - b.maxY) / 2 };
      default: return { dx: 0, dy: ref.maxY - b.maxY };
    }
  });
}

/** Equal gaps between boxes along 'x' or 'y'; the first and the last stay where they are. */
export function distributeMoves(boxes, axis) {
  const [lo, hi, d] = axis === 'x' ? ['minX', 'maxX', 'dx'] : ['minY', 'maxY', 'dy'];
  const moves = boxes.map(() => ({ dx: 0, dy: 0 }));
  if (boxes.length < 3) return moves;
  const order = boxes.map((b, i) => i).sort((a, b) => boxes[a][lo] + boxes[a][hi] - boxes[b][lo] - boxes[b][hi]);
  const first = boxes[order[0]], last = boxes[order.at(-1)];
  const between = order.slice(1, -1);
  const sizes = between.reduce((n, i) => n + boxes[i][hi] - boxes[i][lo], 0);
  const gap = (last[lo] - first[hi] - sizes) / (order.length - 1);
  let at = first[hi] + gap;
  for (const i of between) {
    moves[i][d] = at - boxes[i][lo];
    at += boxes[i][hi] - boxes[i][lo] + gap;
  }
  return moves;
}

// ── order ──────────────────────────────────────────────────────────────────

/**
 * The layers with the selected ones moved up | down | top | bottom. A step
 * passes a whole group; a layer picked inside a group moves within it.
 */
export function reorder(layers, ids, where) {
  const inside = insideGroup(layers, ids);
  if (inside) {
    const members = shift(layers.filter((l) => l.group === inside).map((l) => [l]), ids, where);
    let i = 0;
    return layers.map((l) => (l.group === inside ? members[i++] : l));
  }
  const blocks = [];
  for (const l of layers) {
    const last = blocks.at(-1);
    if (last && l.group && last[0].group === l.group) last.push(l);
    else blocks.push([l]);
  }
  return shift(blocks, ids, where);
}

function shift(blocks, ids, where) {
  const on = (b) => ids.includes(b[0].id);
  const swap = (i, j) => { [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; };
  if (where === 'top') return [...blocks.filter((b) => !on(b)), ...blocks.filter(on)].flat();
  if (where === 'bottom') return [...blocks.filter(on), ...blocks.filter((b) => !on(b))].flat();
  if (where === 'up') {
    for (let i = blocks.length - 2; i >= 0; i--) if (on(blocks[i]) && !on(blocks[i + 1])) swap(i, i + 1);
  } else {
    for (let i = 1; i < blocks.length; i++) if (on(blocks[i]) && !on(blocks[i - 1])) swap(i, i - 1);
  }
  return blocks.flat();
}

/**
 * Layers dragged in the list, put right above or below another one. A layer
 * dropped among a group becomes part of it; one dropped away from its group
 * leaves it. join says so where the place does not: a group id, or '' for none. A group dropped on another stays outside.
 */
export function place(layers, ids, targetId, side, join = null) {
  const moving = layers.filter((l) => ids.includes(l.id));
  const rest = layers.filter((l) => !ids.includes(l.id));
  const target = rest.findIndex((l) => l.id === targetId);
  if (target < 0 || !moving.length) return layers;
  let at = side === 'above' ? target + 1 : target;
  if (moving.length > 1) {
    const g = rest[target].group;
    if (g) while (at > 0 && at < rest.length && rest[at - 1].group === g && rest[at].group === g) at += side === 'above' ? 1 : -1;
  } else {
    const [l] = moving;
    const below = rest[at - 1]?.group, above = rest[at]?.group;
    if (join) l.group = join;
    else if (join === '') delete l.group;
    else if (below && below === above) l.group = below;
    else if (l.group && l.group !== below && l.group !== above) delete l.group;
  }
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** The selected layers brought together, right below the topmost of them. */
export function gather(layers, ids) {
  const picked = new Set(ids);
  const top = layers.findLastIndex((l) => picked.has(l.id));
  return [
    ...layers.slice(0, top + 1).filter((l) => !picked.has(l.id)),
    ...layers.filter((l) => picked.has(l.id)),
    ...layers.slice(top + 1),
  ];
}

/** A group of one is no group: take the mark off (after deleting or regrouping). */
export function tidyGroups(layers) {
  const n = new Map();
  for (const l of layers) if (l.group) n.set(l.group, (n.get(l.group) || 0) + 1);
  for (const l of layers) if (l.group && n.get(l.group) < 2) delete l.group;
}

/**
 * Give copies of layers their own ids, groups and connections. A copy of
 * only part of a group stands on its own.
 */
export function renew(copies, newId, all = copies) {
  const ids = new Map(), groups = new Map();
  const count = (list, g) => list.filter((l) => l.group === g).length;
  const whole = new Map();
  for (const l of copies) if (l.group && !whole.has(l.group)) whole.set(l.group, count(copies, l.group) === count(all, l.group));
  for (const l of copies) {
    const id = newId();
    ids.set(l.id, id);
    l.id = id;
    if (!l.group) continue;
    if (!whole.get(l.group)) { delete l.group; continue; }
    if (!groups.has(l.group)) groups.set(l.group, newId());
    l.group = groups.get(l.group);
  }
  for (const l of copies) if (l.connect && ids.has(l.connect)) l.connect = ids.get(l.connect);
  return copies;
}

// ── as one ─────────────────────────────────────────────────────────────────

// Sizes in picture pixels that follow the size of the layer.
const SIZES = {
  line: ['width'],
  text: ['size', 'stroke', 'shadowBlur', 'shadowX', 'shadowY'],
  image: ['border'],
  shape: ['strokeWidth'],
  note: ['width', 'labelSize'],
  path: ['size'],
};

/** What changes on a layer when everything grows by kx, ky about the point ax, ay. */
export function scaled(l, kx, ky = kx, ax = 0, ay = 0) {
  if (l.type === 'watermark') return {};
  const k = Math.sqrt(kx * ky);
  const x = (v) => ax + (v - ax) * kx, y = (v) => ay + (v - ay) * ky;
  const out = l.type === 'line'
    ? { x1: x(l.x1), y1: y(l.y1), x2: x(l.x2), y2: y(l.y2) }
    : { cx: x(l.cx), cy: y(l.cy) };
  if (l.type !== 'line' && l.type !== 'text') { out.w = l.w * kx; out.h = l.h * ky; }
  for (const key of SIZES[l.type] || []) if (typeof l[key] === 'number') out[key] = l[key] * k;
  if (l.erase) out.erase = l.erase.map((e) => ({ ...e, size: e.size * k }));
  return out;
}

/** What changes on a layer when everything turns by deg about the point ax, ay. */
export function turned(l, deg, ax, ay) {
  if (l.type === 'watermark') return {};
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
  const at = (x, y) => ({ x: ax + (x - ax) * c - (y - ay) * s, y: ay + (x - ax) * s + (y - ay) * c });
  if (l.type === 'line') {
    const a = at(l.x1, l.y1), b = at(l.x2, l.y2);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }
  const p = at(l.cx, l.cy);
  let rot = (((l.rot || 0) + deg) % 360 + 360) % 360;
  if (rot > 180) rot -= 360;
  return { cx: p.x, cy: p.y, rot: Math.round(rot * 10) / 10 };
}
