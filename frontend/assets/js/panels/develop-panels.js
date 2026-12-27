// Panels that change the picture itself: crop and turn, adjust, enhance,
// filters, effects and background. Everything but crop/turn/resize is kept
// as settings (doc.dev) and can be changed again or reset at any time.

import { t } from '../i18n.js';
import { icon, toast, toastError } from '../ui.js';
import { escapeHtml, debounce } from '../util.js';
import { doc, events, setDev, commit } from '../editor/doc.js';
import { registerPanel, formPanel, devSource, view, showPanel } from './rail.js';
import { setTool, tool } from '../editor/tools.js';
import { viewEvents } from '../editor/view.js';
import { applyCrop, rotateBase, rotateBy, flip, resizeBase, straighten, smartCopyCanvas } from '../editor/actions.js';
import { autoAdjust, scaled } from '../editor/develop.js';
import {
  FILTERS, DEFAULT_ADJUST, DEFAULT_ENHANCE, DEFAULT_EFFECTS, DEFAULT_TRANSFORM, DEFAULT_BACKGROUND, developImage, defaultDev,
} from '../editor/pixels.js';
import { perspectiveDialog } from '../dialogs/perspective.js';
import { copyCanvas } from '../dialogs/save.js';
import { openSketchDialog } from '../dialogs/sketch.js';

// ── crop and turn ─────────────────────────────────────────────────────

const RATIO_OPTIONS = [
  ['free', 'crop.free'], ['card', 'crop.card'], ['a4', 'A4'], ['1', '1:1'], ['3:4', '3:4'], ['4:3', '4:3'],
  ['16:9', '16:9'], ['9:16', '9:16'], ['2:3', '2:3'], ['3:2', '3:2'],
];

let freeAngle = 0; // the angle typed for "turn by"

const cropSource = {
  get(key) {
    const c = view.crop;
    switch (key) {
      case 'angle': return freeAngle;
      case 'ratio': return c?.name || 'free';
      case 'cw': return c ? Math.round(c.w) : '';
      case 'ch': return c ? Math.round(c.h) : '';
      case 'straighten': return doc.dev.transform.rotate;
      case 'fill': return doc.dev.transform.fill;
    }
    return undefined;
  },
  set(key, value, final) {
    if (!doc.open) return;
    switch (key) {
      case 'ratio': if (!view.crop) view.startCrop(); view.setCropRatio(value); break;
      case 'cw': if (!view.crop) view.startCrop(); view.setCropRect({ w: value }); break;
      case 'ch': if (!view.crop) view.startCrop(); view.setCropRect({ h: value }); break;
      case 'angle': freeAngle = value; break;
      case 'straighten': straighten(value, { final }); break;
      case 'fill': setDev((d) => { d.transform.fill = value; }); commit('straighten'); break;
    }
  },
};

const cropForm = formPanel(() => [
  {
    title: 'panel.crop', icon: 'crop', fields: [
      { type: 'seg', key: 'ratio', options: RATIO_OPTIONS, wide: true },
      { type: 'number', key: 'cw', label: 'crop.size', min: 1, unit: '×', after: '<input class="num" type="number" min="1" data-key="ch">' },
      { type: 'buttons', items: [
        { act: 'apply', text: 'crop.apply', icon: 'check', primary: true },
        { act: 'cancel', text: 'common.cancel' },
        { act: 'copy-sel', icon: 'copy', title: 'crop.copy' },
      ] },
      { type: 'hint', text: 'crop.hint' },
      { type: 'buttons', items: [{ act: 'perspective', text: 'perspective.title', icon: 'perspective', cls: 'block' }] },
    ],
  },
  {
    title: 'crop.turn', icon: 'rotate-right', fields: [
      { type: 'buttons', items: [
        { act: 'rot-left', icon: 'rotate-left', title: 'tool.rotate_left' },
        { act: 'rot-right', icon: 'rotate-right', title: 'tool.rotate_right' },
        { act: 'flip-h', icon: 'flip', title: 'crop.flip_h' },
        { act: 'flip-v', icon: 'flip-v', title: 'crop.flip_v' },
      ] },
      { type: 'number', key: 'angle', label: 'crop.angle', min: -360, max: 360, step: 0.1, unit: '°',
        after: `<button class="btn small" data-act="rot-free">${icon('rotate-right', 'icon-sm')}<span>${escapeHtml(t('crop.rotate_free'))}</span></button>` },
      { type: 'hint', text: 'crop.angle_hint' },
      { type: 'slider', key: 'straighten', label: 'crop.straighten', min: -45, max: 45, step: 0.1, unit: '°', def: 0 },
      { type: 'toggle', key: 'fill', label: 'crop.fill' },
      { type: 'buttons', items: [{ act: 'reset-turn', text: 'crop.reset_turn', icon: 'refresh' }] },
    ],
  },
  {
    fields: [
      { type: 'buttons', items: [{ act: 'go-resize', text: 'crop.go_resize', icon: 'resize' }] },
    ],
  },
], cropSource, async (act, el, arg) => {
  try {
    switch (act) {
      case 'apply': await applyCrop(); setTool('select'); break;
      case 'cancel': view.cancelCrop(); break;
      case 'copy-sel': await copyCanvas(await smartCopyCanvas()); break;
      case 'rot-left': await rotateBase(-1); break;
      case 'rot-right': await rotateBase(1); break;
      case 'rot-free': await rotateBy(freeAngle); break;
      case 'flip-h': flip('h'); break;
      case 'flip-v': flip('v'); break;
      case 'reset-turn': setDev((d) => { d.transform = { ...DEFAULT_TRANSFORM }; }); commit('straighten'); break;
      case 'perspective': await perspectiveDialog(); break;
      case 'go-resize': showPanel('resize', { user: true }); break;
    }
  } catch (err) { toastError(err); }
});

registerPanel({
  id: 'crop', icon: 'crop', title: 'panel.crop', short: 'panel.crop_short', group: 'picture', forTool: ['crop'],
  build: (el) => {
    const sync = cropForm(el);
    // Enter in the angle box turns the picture, like its button.
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.target.dataset.key !== 'angle') return;
      e.preventDefault();
      freeAngle = Number(e.target.value) || 0;
      el.querySelector('[data-act="rot-free"]').click();
    });
    return sync;
  },
  // The rotate buttons of the tool strip show this panel without a crop frame.
  onShow(o = {}) { if (doc.open && !view.crop && o.crop !== false) view.startCrop(); },
  onHide() { if (view.crop) view.cancelCrop(); },
});

viewEvents.on('crop-size', debounce(() => {
  document.querySelectorAll('[data-page="crop"] [data-key="cw"], [data-page="crop"] [data-key="ch"]').forEach((el) => {
    if (el !== document.activeElement) el.value = Math.round(el.dataset.key === 'cw' ? view.crop?.w : view.crop?.h) || '';
  });
}, 30));

// ── resize ─────────────────────────────────────────────────────────────────
// The picture's own size in pixels. Layers grow and shrink with it. (The
// export panel's scale changes only the saved file.)

const MAX_SIDE = 20000;
const MAX_PIXELS = 120e6;
const rs = { w: 0, h: 0, lock: true, baseId: -1 };

function freshResize() {
  if (rs.baseId === doc.baseId && rs.w) return;
  rs.w = doc.width;
  rs.h = doc.height;
  rs.baseId = doc.baseId;
}

const mp = (w, h) => `${(w * h / 1e6).toFixed(w * h >= 1e7 ? 0 : 1)} MP`;

registerPanel({
  id: 'resize', icon: 'resize', title: 'panel.resize', short: 'panel.resize_short', group: 'picture',
  build(el) {
    const e = (k) => escapeHtml(t(k));
    el.innerHTML = `<div class="panel">
      <h3>${icon('resize')}${e('panel.resize')}</h3>
      <div class="estimate"><span>${e('resize.now')}</span><b data-now>—</b></div>
      <div class="row"><label>${e('resize.width')}</label><input class="num grow" type="number" min="1" max="${MAX_SIDE}" data-rw><span class="unit">px</span></div>
      <div class="row"><label>${e('resize.height')}</label><input class="num grow" type="number" min="1" max="${MAX_SIDE}" data-rh><span class="unit">px</span></div>
      <label class="row toggle"><input type="checkbox" data-lock><span>${e('crop.lock')}</span></label>
      <div class="row slider-row"><label>${e('resize.scale')}</label><input class="grow" type="range" min="5" max="400" data-pct><output data-pct-out></output></div>
      <h4>${e('resize.percent')}</h4>
      <div class="btn-row">${[25, 50, 75, 150, 200].map((p) => `<button class="btn small" data-pct-set="${p}">${p}%</button>`).join('')}</div>
      <h4>${e('resize.long')}</h4>
      <div class="btn-row">${[800, 1280, 1920, 2560, 3840].map((n) => `<button class="btn small" data-long="${n}">${n}</button>`).join('')}</div>
      <div class="estimate"><span>${e('resize.result')}</span><b data-result>—</b></div>
      <div class="btn-row">
        <button class="btn primary" data-apply>${icon('check', 'icon-sm')}<span>${e('resize.apply')}</span></button>
        <button class="btn" data-reset>${icon('refresh', 'icon-sm')}<span>${e('common.reset')}</span></button>
      </div>
      <p class="hint">${e('resize.hint')}</p>
    </div>`;
    const $ = (sel) => el.querySelector(sel);
    const show = () => {
      const on = doc.open;
      el.querySelectorAll('input, button').forEach((b) => { b.disabled = !on; });
      if (!on) { $('[data-now]').textContent = '—'; $('[data-result]').textContent = '—'; return; }
      $('[data-now]').textContent = `${doc.width} × ${doc.height} px · ${mp(doc.width, doc.height)}`;
      if ($('[data-rw]') !== document.activeElement) $('[data-rw]').value = rs.w;
      if ($('[data-rh]') !== document.activeElement) $('[data-rh]').value = rs.h;
      $('[data-lock]').checked = rs.lock;
      const px = Math.round(rs.w / doc.width * 100), py = Math.round(rs.h / doc.height * 100);
      if ($('[data-pct]') !== document.activeElement) $('[data-pct]').value = px;
      $('[data-pct-out]').textContent = px === py ? `${px}%` : `${px}×${py}%`;
      const same = rs.w === doc.width && rs.h === doc.height;
      $('[data-result]').textContent = same ? e('resize.same') : `${rs.w} × ${rs.h} px · ${mp(rs.w, rs.h)}`;
      $('[data-apply]').disabled = same;
    };
    const setW = (w) => {
      rs.w = Math.max(1, Math.round(w));
      if (rs.lock) rs.h = Math.max(1, Math.round(rs.w * doc.height / doc.width));
    };
    const setH = (h) => {
      rs.h = Math.max(1, Math.round(h));
      if (rs.lock) rs.w = Math.max(1, Math.round(rs.h * doc.width / doc.height));
    };
    const scaleTo = (pct) => {
      rs.w = Math.max(1, Math.round(doc.width * pct / 100));
      rs.h = Math.max(1, Math.round(doc.height * pct / 100));
    };
    el.addEventListener('input', (ev) => {
      if (!doc.open) return;
      freshResize();
      const n = Number(ev.target.value);
      if (ev.target.matches('[data-rw]') && n > 0) setW(n);
      else if (ev.target.matches('[data-rh]') && n > 0) setH(n);
      else if (ev.target.matches('[data-pct]') && n > 0) scaleTo(n);
      else if (ev.target.matches('[data-lock]')) {
        rs.lock = ev.target.checked;
        if (rs.lock) setW(rs.w);
      }
      show();
    });
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b || !doc.open) return;
      freshResize();
      if (b.dataset.pctSet) scaleTo(Number(b.dataset.pctSet));
      else if (b.dataset.long) {
        const n = Number(b.dataset.long);
        if (doc.width >= doc.height) { rs.w = n; rs.h = Math.max(1, Math.round(n * doc.height / doc.width)); } else { rs.h = n; rs.w = Math.max(1, Math.round(n * doc.width / doc.height)); }
      } else if (b.hasAttribute('data-reset')) { rs.w = doc.width; rs.h = doc.height; }
      else if (b.hasAttribute('data-apply')) {
        if (rs.w > MAX_SIDE || rs.h > MAX_SIDE || rs.w * rs.h > MAX_PIXELS) { toast(t('resize.too_big'), { type: 'error' }); return; }
        resizeBase(rs.w, rs.h);
        rs.baseId = -1;
        freshResize();
        toast(t('resize.done', { size: `${doc.width} × ${doc.height}` }), { type: 'ok' });
      }
      show();
    });
    return () => { if (doc.open) freshResize(); show(); };
  },
});

// ── adjust ─────────────────────────────────────────────────────────────────

const slider = (key, min, max, def, extra = {}) => ({ type: 'slider', key, label: `adj.${key}`, min, max, def, signed: def === 0, ...extra });

registerPanel({
  id: 'adjust', icon: 'sliders', title: 'panel.adjust', short: 'panel.adjust_short', group: 'look',
  build: formPanel([
    {
      title: 'panel.adjust', icon: 'sliders', fields: [
        { type: 'buttons', items: [
          { act: 'auto', text: 'adj.auto', icon: 'sparkle', primary: true },
          { act: 'reset', text: 'common.reset', icon: 'refresh' },
        ] },
        { type: 'head', text: 'adj.light' },
        slider('exposure', -100, 100, 0),
        slider('brightness', 0, 200, 100),
        slider('contrast', 0, 200, 100),
        slider('gamma', 20, 300, 100),
        slider('highlights', -100, 100, 0),
        slider('shadows', -100, 100, 0),
        slider('whites', -100, 100, 0),
        slider('blacks', -100, 100, 0),
        { type: 'head', text: 'adj.colour' },
        slider('saturation', 0, 200, 100),
        slider('vibrance', -100, 100, 0),
        slider('hue', -180, 180, 0, { unit: '°' }),
        slider('temperature', -100, 100, 0),
        slider('tint', -100, 100, 0),
        { type: 'head', text: 'adj.other' },
        slider('opacity', 0, 100, 100, { unit: '%' }),
        slider('blur', 0, 60, 0, { unit: 'px' }),
        { type: 'hint', text: 'adj.hint' },
      ],
    },
  ], devSource('adjust'), (act) => {
    if (!doc.open) return;
    if (act === 'auto') {
      const a = autoAdjust(doc.base);
      setDev((d) => { Object.assign(d.adjust, a); });
      commit('auto adjust');
      toast(t('adj.auto_done'), { type: 'ok' });
    } else if (act === 'reset') {
      setDev((d) => { d.adjust = { ...DEFAULT_ADJUST }; });
      commit('reset adjust');
    }
  }),
});

// ── enhance ────────────────────────────────────────────────────────────────

registerPanel({
  id: 'enhance', icon: 'sparkle', title: 'panel.enhance', short: 'panel.enhance_short', group: 'look',
  build: formPanel([
    {
      title: 'panel.enhance', icon: 'sparkle', fields: [
        { type: 'slider', key: 'sharpen', label: 'enh.sharpen', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'clarity', label: 'enh.clarity', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'texture', label: 'enh.texture', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'noise', label: 'enh.noise', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'smooth', label: 'enh.smooth', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'dehaze', label: 'enh.dehaze', min: 0, max: 100, def: 0 },
        { type: 'buttons', items: [
          { act: 'doc', text: 'enh.preset_doc', icon: 'file' },
          { act: 'reset', text: 'common.reset', icon: 'refresh' },
        ] },
        { type: 'hint', text: 'enh.hint' },
      ],
    },
  ], devSource('enhance'), (act) => {
    if (!doc.open) return;
    if (act === 'reset') setDev((d) => { d.enhance = { ...DEFAULT_ENHANCE }; });
    if (act === 'doc') setDev((d) => { Object.assign(d.enhance, { sharpen: 45, clarity: 30, dehaze: 20 }); });
    commit('enhance');
  }),
});

// ── filters ────────────────────────────────────────────────────────────────

const FILTER_NAMES = Object.keys(FILTERS);
let thumbs = { baseId: -1, urls: {} };

function filterThumbs() {
  if (!doc.open) return {};
  if (thumbs.baseId === doc.baseId) return thumbs.urls;
  const k = Math.min(1, 120 / Math.max(doc.width, doc.height));
  const small = scaled(doc.base, Math.max(1, doc.width * k), Math.max(1, doc.height * k));
  const ctx = small.getContext('2d', { willReadFrequently: true });
  const src = ctx.getImageData(0, 0, small.width, small.height);
  const urls = {};
  const out = document.createElement('canvas');
  out.width = small.width;
  out.height = small.height;
  const octx = out.getContext('2d');
  for (const name of FILTER_NAMES) {
    const img = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
    const dev = defaultDev();
    dev.filter = name;
    developImage(img, dev, k, Math.max(doc.width, doc.height));
    octx.putImageData(img, 0, 0);
    urls[name] = out.toDataURL('image/jpeg', 0.8);
  }
  thumbs = { baseId: doc.baseId, urls };
  return urls;
}

registerPanel({
  id: 'filters', icon: 'filters', title: 'panel.filters', group: 'look',
  build(el) {
    el.innerHTML = `<div class="panel">
      <h3>${icon('filters')}${escapeHtml(t('panel.filters'))}</h3>
      <div class="filter-grid" data-filters></div>
      <div class="row slider-row"><label>${escapeHtml(t('flt.amount'))}</label><input class="grow" type="range" min="0" max="100" data-amount><output data-amount-out></output></div>
      <p class="hint">${escapeHtml(t('flt.hint'))}</p></div>`;
    const grid = el.querySelector('[data-filters]');
    const amount = el.querySelector('[data-amount]');
    const draw = () => {
      const urls = filterThumbs();
      grid.innerHTML = FILTER_NAMES.map((n) => `<button class="filter-card" data-filter="${n}">
        <span class="ph" style="${urls[n] ? `background-image:url(${urls[n]})` : ''}"></span><span>${escapeHtml(t(`flt.${n}`))}</span></button>`).join('');
    };
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b || !doc.open) return;
      setDev((d) => { d.filter = b.dataset.filter; if (!d.filterAmount) d.filterAmount = 100; });
      commit('filter');
    });
    const commitSoon = debounce(() => commit('filter amount'), 400);
    amount.addEventListener('input', () => {
      if (!doc.open) return;
      setDev((d) => { d.filterAmount = Number(amount.value); });
      commitSoon();
    });
    let drawnFor = -2;
    return () => {
      if (drawnFor !== doc.baseId) { drawnFor = doc.baseId; draw(); }
      grid.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b.dataset.filter === (doc.dev.filter || 'original')));
      if (amount !== document.activeElement) amount.value = doc.dev.filterAmount ?? 100;
      el.querySelector('[data-amount-out]').textContent = `${doc.dev.filterAmount ?? 100}%`;
    };
  },
});

// ── effects ────────────────────────────────────────────────────────────────

const fxSource = (() => {
  const dev = devSource('');
  return {
    get: (key) => (key === 'blur' ? doc.dev.adjust.blur : doc.dev.effects[key]),
    set: (key, value, final) => dev.set(key === 'blur' ? 'adjust.blur' : `effects.${key}`, value, final),
  };
})();

registerPanel({
  id: 'effects', icon: 'magic', title: 'panel.effects', group: 'look',
  build: formPanel([
    {
      title: 'panel.effects', icon: 'magic', fields: [
        { type: 'slider', key: 'blur', label: 'fx.gaussian', min: 0, max: 60, def: 0, unit: 'px' },
        { type: 'slider', key: 'motion', label: 'fx.motion', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'pixelate', label: 'fx.pixelate', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'mosaic', label: 'fx.mosaic', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'vignette', label: 'fx.vignette', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'glow', label: 'fx.glow', min: 0, max: 100, def: 0 },
        { type: 'slider', key: 'shadow', label: 'fx.shadow', min: 0, max: 100, def: 0 },
        { type: 'buttons', items: [{ act: 'reset', text: 'common.reset', icon: 'refresh' }] },
        { type: 'hint', text: 'fx.hint' },
      ],
    },
    {
      title: 'sketch.title', icon: 'pen', fields: [
        { type: 'hint', text: 'sketch.hint' },
        { type: 'buttons', items: [{ act: 'sketch', text: 'sketch.open', icon: 'pen' }] },
      ],
    },
  ], fxSource, (act) => {
    if (act === 'sketch') { openSketchDialog().catch(toastError); return; }
    if (act !== 'reset' || !doc.open) return;
    setDev((d) => { d.effects = { ...DEFAULT_EFFECTS }; d.adjust.blur = 0; });
    commit('reset effects');
  }),
});

// ── background ─────────────────────────────────────────────────────────────

const GRADIENTS = [['#ff6b35', '#4ecdc4'], ['#667eea', '#764ba2'], ['#f093fb', '#f5576c'], ['#43e97b', '#38f9d7'], ['#fa709a', '#fee140'], ['#30cfd0', '#330867'], ['#ffffff', '#dfe6ee'], ['#232526', '#414345']];

registerPanel({
  id: 'background', icon: 'fill', title: 'panel.background', group: 'add',
  build: formPanel([
    {
      title: 'panel.background', icon: 'fill', fields: [
        { type: 'seg', key: 'type', wide: true, options: [['transparent', 'bg.none'], ['solid', 'bg.solid'], ['gradient', 'bg.gradient'], ['blur', 'bg.blur']] },
        { type: 'color', key: 'color', label: 'props.color', when: (g) => g('type') === 'solid' },
        { type: 'raw', html: `<div class="grad-presets">${GRADIENTS.map(([a, b]) => `<button class="grad" data-act="grad" data-arg="${a},${b}" style="background:linear-gradient(135deg,${a},${b})"></button>`).join('')}</div>`, when: (g) => g('type') === 'gradient' },
        { type: 'color', key: 'from', label: 'bg.from', swatches: false, when: (g) => g('type') === 'gradient' },
        { type: 'color', key: 'to', label: 'bg.to', swatches: false, when: (g) => g('type') === 'gradient' },
        { type: 'slider', key: 'angle', label: 'bg.angle', min: 0, max: 360, def: 135, unit: '°', when: (g) => g('type') === 'gradient' },
        { type: 'slider', key: 'blur', label: 'bg.blur_amount', min: 4, max: 100, def: 24, when: (g) => g('type') === 'blur' },
        { type: 'slider', key: 'padding', label: 'bg.padding', min: 0, max: 40, def: 0, unit: '%', when: (g) => g('type') !== 'transparent' },
        { type: 'hint', text: 'bg.hint' },
        { type: 'buttons', items: [{ act: 'reset', text: 'common.reset', icon: 'refresh' }] },
      ],
    },
  ], devSource('background'), (act, el, arg) => {
    if (!doc.open) return;
    if (act === 'grad') {
      const [from, to] = arg.split(',');
      setDev((d) => { Object.assign(d.background, { from, to }); });
    }
    if (act === 'reset') setDev((d) => { d.background = { ...DEFAULT_BACKGROUND }; });
    commit('background');
  }),
});

events.on('open', () => { thumbs = { baseId: -1, urls: {} }; });
export const _tool = tool;
