// Picture slots: image layers that keep their own frame. The picture fills
// the frame and what does not fit is left out, so a slot can take any picture
// and be resized without squeezing it. Without a picture (no src) it is a
// place to put one: shown on screen, left out of what is saved.
//
// slot: 'photo' | 'person' (the figure shown while empty)
// zoom: 100 = just fills the frame; fx, fy: which part shows, 0-100 (%)

const within = (v, lo, hi, def) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);

/** An empty slot, by its centre. */
export const newSlot = (cx, cy, w, h, more = {}) => ({
  type: 'image', v: 0, slot: 'photo', mask: 'rect', cx, cy, w, h, rot: 0, opacity: 1, blend: 'normal', flipX: false, flipY: false,
  radius: 0, border: 0, borderColor: '#ffffff', zoom: 100, fx: 50, fy: 50, ...more,
});

/** The part of an nw × nh picture that fills a w × h frame. */
export function coverRect(nw, nh, w, h, { zoom, fx, fy } = {}) {
  const k = Math.max(w / nw, h / nh) * (within(zoom, 100, 1000, 100) / 100);
  const sw = Math.min(nw, w / k), sh = Math.min(nh, h / k);
  return { sx: ((nw - sw) * within(fx, 0, 100, 50)) / 100, sy: ((nh - sh) * within(fy, 0, 100, 50)) / 100, sw, sh };
}

/** A new picture starts whole in width or height; in a tall one the face is usually above the middle. */
export const startView = (nw, nh, w, h) => ({ zoom: 100, fx: 50, fy: nh / nw > (h / w) * 1.05 ? 30 : 50 });

export const isEmptySlot = (l) => l.type === 'image' && !!l.slot && !l.src;
export const emptySlots = (layers) => layers.filter((l) => isEmptySlot(l) && !l.hidden).length;
