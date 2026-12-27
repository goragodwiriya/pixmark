// Panels for the things put on the picture: text, pictures and signatures,
// shapes, lines and arrows, annotations, freehand drawing and watermarks.
// With such a layer selected the panel edits it; otherwise it sets up the
// next one.

import { t } from '../i18n.js';
import { app, call } from '../api.js';
import { icon, toast, toastError } from '../ui.js';
import { escapeHtml, thaiDate, debounce } from '../util.js';
import { doc, events, selected, select, commit, addLayer, removeLayer, getLayer } from '../editor/doc.js';
import { setText, normaliseAngle, lineLength } from '../editor/geometry.js';
import * as picked from '../editor/selection.js';
import { ALIGN_BUTTONS } from './arrange-section.js';
import { registerPanel, formPanel, layerSource, numberedMap, showPanel } from './rail.js';
import { settings, setSetting, setTool, tool, newWatermark, resetSettings } from '../editor/tools.js';
import { addText, addDate, addSlot, addArt, rememberTextStyle, resetImageRatio } from '../editor/actions.js';
import { SHAPE_KINDS, MASKS, NOTE_COLORS } from '../editor/render.js';
import { ART_KINDS, artSvg, isArt } from '../editor/art.js';
import { ensureFont, fontOptionsHtml, loadGoogleFont, GOOGLE_FONTS } from '../fonts.js';
import { openSignatureDialog } from '../dialogs/signature.js';
import { openSketchDialog } from '../dialogs/sketch.js';
import { pickImages, pickForSlot } from '../editor/open.js';
import { runPlugin } from '../editor/plugins.js';
import { promptDialog } from '../ui.js';

/** Line styles as pictures: the names are long and wrap in a narrow row. */
const DASH_OPTIONS = [['solid', { icon: 'line-solid' }, 'line.solid'], ['dashed', { icon: 'line-dashed' }, 'line.dashed'], ['dotted', { icon: 'line-dotted' }, 'line.dotted']];

const common = (extra = []) => [
  { type: 'slider', key: 'opacity', label: 'props.opacity', min: 0, max: 100, def: 100, unit: '%', scale: 100 },
  ...extra,
];

const layerActions = {
  type: 'buttons', items: [
    { act: 'up', icon: 'up', title: 'props.up' },
    { act: 'down', icon: 'down', title: 'props.down' },
    { act: 'duplicate', icon: 'duplicate', title: 'props.duplicate' },
    { act: 'lock', icon: 'lock', title: 'layers.lock' },
    { act: 'delete', icon: 'trash', title: 'props.delete', danger: true },
  ],
};

/** The same place on the picture for any layer: its edges and its centre. */
const alignActions = { type: 'buttons', items: ALIGN_BUTTONS.map(([kind, ic]) => ({ act: `align-${kind}`, icon: ic, title: `arrange.page_${kind}` })) };

async function layerAct(act) {
  const l = selected();
  if (!l) return false;
  if (act.startsWith('align-')) { picked.align(act.slice(6), { toPage: true }); return true; }
  switch (act) {
    case 'up': case 'down': picked.order(act); return true;
    case 'duplicate': picked.duplicate(); return true;
    case 'lock': picked.toggleFlag([l], 'locked'); return true;
    case 'delete': picked.remove(); return true;
    case 'rot0': l.rot = 0; commit('rotate'); return true;
    case 'deselect': select(null); return true;
  }
  return false;
}

const whenLayer = (type) => () => selected()?.type === type;

// ── text ───────────────────────────────────────────────────────────────────

const textSource = layerSource('text', null, {
  map: {
    text: { get: (l) => l?.text ?? '', set: (l, v) => { if (l) setText(l, v); }, noSetting: true },
    rot: { get: (l) => l?.rot ?? 0, set: (l, v) => { if (l) l.rot = normaliseAngle(v); }, noSetting: true },
    size: { get: (l) => l?.size ?? '', set: (l, v) => { if (l) l.size = Math.max(4, Math.min(4000, v)); }, noSetting: true },
    font: {
      get: (l) => l?.font ?? 'Sarabun',
      set: (l, v) => { if (l) { l.font = v; ensureFont(v, l.bold); } },
      noSetting: true,
    },
  },
  after: (l) => rememberTextStyle(l),
});
// Text keeps its look in actions.lastTextStyle, not in the tool settings.
const _tset = textSource.set;
textSource.set = (key, value, final) => {
  if (key === 'font' && GOOGLE_FONTS.includes(value)) loadGoogleFont(value).catch(toastError);
  _tset(key, value, final);
};

registerPanel({
  id: 'text', icon: 'text', title: 'panel.text', group: 'add', forLayer: 'text', forTool: ['text'],
  build: formPanel(() => [
    {
      title: 'panel.text', icon: 'text', fields: [
        { type: 'buttons', items: [
          { act: 'add', text: 'text.add', icon: 'plus', primary: true },
          { act: 'date', arg: 'long', icon: 'calendar', text: thaiDate('long') },
          { act: 'date', arg: 'num', text: thaiDate('num') },
        ] },
        { type: 'hint', text: 'text.add_hint', when: () => !whenLayer('text')() },
        { type: 'buttons', items: [{ act: 'write', text: 'ai.or-write', icon: 'sparkle' }] },
        { type: 'text', key: 'text', multiline: true, when: whenLayer('text') },
        { type: 'select', key: 'font', label: 'props.font', options: () => fontOptionsHtml(), when: whenLayer('text') },
        { type: 'number', key: 'size', label: 'props.font_size', min: 4, max: 4000, unit: 'px', when: whenLayer('text') },
        { type: 'toggle', key: 'bold', label: 'props.bold', when: whenLayer('text') },
        { type: 'toggle', key: 'italic', label: 'props.italic', when: whenLayer('text') },
        { type: 'seg', key: 'align', label: 'props.align', options: [['left', { icon: 'align-left' }, 'props.left'], ['center', { icon: 'align-center' }, 'props.center'], ['right', { icon: 'align-right' }, 'props.right']], when: whenLayer('text') },
        { type: 'color', key: 'color', label: 'props.color', when: whenLayer('text') },
        { type: 'slider', key: 'lineHeight', label: 'text.line_height', min: 0.8, max: 3, step: 0.05, def: 1.3, when: whenLayer('text') },
      ],
    },
    {
      title: 'props.decor', fields: [
        { type: 'number', key: 'stroke', label: 'props.outline', min: 0, max: 200, unit: 'px', when: whenLayer('text') },
        { type: 'color', key: 'strokeColor', label: 'text.outline_color', swatches: false, when: (g) => whenLayer('text')() && g('stroke') > 0 },
        { type: 'toggle', key: 'shadow', label: 'text.shadow', when: whenLayer('text') },
        { type: 'color', key: 'shadowColor', label: 'text.shadow_color', swatches: false, when: (g) => whenLayer('text')() && g('shadow') },
        { type: 'number', key: 'shadowBlur', label: 'text.shadow_blur', min: 0, max: 400, unit: 'px', when: (g) => whenLayer('text')() && g('shadow') },
        { type: 'toggle', key: 'bg', label: 'text.bg', when: whenLayer('text') },
        { type: 'color', key: 'bgColor', label: 'text.bg_color', when: (g) => whenLayer('text')() && g('bg') },
        { type: 'slider', key: 'bgOpacity', label: 'text.bg_opacity', min: 0, max: 100, def: 85, unit: '%', when: (g) => whenLayer('text')() && g('bg') },
        { type: 'slider', key: 'bgPad', label: 'text.bg_pad', min: 0, max: 150, def: 30, unit: '%', when: (g) => whenLayer('text')() && g('bg') },
        { type: 'slider', key: 'bgRadius', label: 'text.bg_radius', min: 0, max: 100, def: 20, unit: '%', when: (g) => whenLayer('text')() && g('bg') },
        { type: 'toggle', key: 'band', label: 'props.band', when: whenLayer('text') },
        { type: 'hint', text: 'props.band_hint', when: whenLayer('text') },
      ],
      cls: 'only-layer',
    },
    {
      fields: [
        ...common([{ type: 'number', key: 'rot', label: 'props.rotation', min: -180, max: 180, unit: '°', when: whenLayer('text') }]).map((f) => ({ ...f, when: whenLayer('text') })),
        { ...alignActions, when: whenLayer('text') },
        { ...layerActions, when: whenLayer('text') },
      ],
      cls: 'only-layer',
    },
  ], textSource, async (act, el, arg) => {
    if (act === 'add') return addText();
    if (act === 'write') return runPlugin('or-write').catch(toastError);
    if (act === 'date') {
      const l = selected();
      if (l?.type === 'text') {
        textSource.set('text', `${l.text}${l.text ? ' ' : ''}${thaiDate(arg)}`, true);
        return;
      }
      return addDate(arg);
    }
    await layerAct(act);
  }),
});

// ── pictures and signatures ────────────────────────────────────────────────

const imageSource = layerSource('image', null, {
  map: {
    // A slot has a frame of its own; a plain picture keeps its shape.
    w: { get: (l) => l?.w, set: (l, v) => { if (l) { const r = l.w / l.h; l.w = Math.max(1, v); if (!l.slot) l.h = l.w / r; } }, noSetting: true },
    h: { get: (l) => l?.h, set: (l, v) => { if (l) { const r = l.w / l.h; l.h = Math.max(1, v); if (!l.slot) l.w = l.h * r; } }, noSetting: true },
    mask: { get: (l) => l?.mask || 'rect', set: (l, v) => { if (l) l.mask = v; }, noSetting: true },
    ...Object.fromEntries([['zoom', 100], ['fx', 50], ['fy', 50]].map(([k, def]) => [k, { get: (l) => l?.[k] ?? def, set: (l, v) => { if (l) l[k] = v; }, noSetting: true }])),
    rot: { get: (l) => l?.rot ?? 0, set: (l, v) => { if (l) l.rot = normaliseAngle(v); }, noSetting: true },
  },
});

const isPicture = () => selected()?.type === 'image' && !!selected().src;
const isSlot = () => selected()?.type === 'image' && !!selected().slot;
const isFilled = () => isSlot() && isPicture();

registerPanel({
  id: 'image', icon: 'image', title: 'panel.image', short: 'panel.image_short', group: 'add', forLayer: 'image',
  build: formPanel([
    {
      title: 'panel.image', icon: 'image', fields: [
        { type: 'buttons', items: [{ act: 'fill', text: 'slot.choose', icon: 'image', primary: true }], when: isSlot },
        { type: 'hint', text: 'slot.fill_hint', when: () => isSlot() && !isPicture() },
        { type: 'slider', key: 'zoom', label: 'slot.zoom', min: 100, max: 400, def: 100, unit: '%', when: isFilled },
        { type: 'slider', key: 'fx', label: 'slot.x', min: 0, max: 100, def: 50, unit: '%', when: isFilled },
        { type: 'slider', key: 'fy', label: 'slot.y', min: 0, max: 100, def: 50, unit: '%', when: isFilled },
        { type: 'buttons', items: [{ act: 'pick', text: 'tool.image', icon: 'plus', primary: true }, { act: 'slot', text: 'slot.add', icon: 'plus' }], when: () => !isSlot() },
        { type: 'hint', text: 'image.add_hint', when: () => !isSlot() },
        { type: 'raw', html: '<div class="kv" data-image-info></div>', when: isPicture },
        { type: 'number', key: 'w', label: 'props.width', min: 1, unit: '×', after: '<input class="num" type="number" min="1" data-key="h">', when: whenLayer('image') },
        { type: 'select', key: 'blend', label: 'props.blend', options: [['normal', 'blend.normal'], ['multiply', 'blend.multiply'], ['darken', 'blend.darken'], ['screen', 'blend.screen'], ['overlay', 'blend.overlay'], ['lighten', 'blend.lighten']], when: whenLayer('image') },
        { type: 'hint', text: 'props.blend_hint', when: whenLayer('image') },
        { type: 'select', key: 'mask', label: 'image.mask', options: MASKS.map((k) => [k, `shape.${k}`]), when: whenLayer('image') },
        { type: 'slider', key: 'radius', label: 'image.radius', min: 0, max: 100, def: 0, unit: '%', when: (g) => whenLayer('image')() && g('mask') === 'rect' },
        { type: 'number', key: 'border', label: 'image.border', min: 0, max: 400, unit: 'px', when: whenLayer('image') },
        { type: 'color', key: 'borderColor', label: 'image.border_color', when: (g) => whenLayer('image')() && g('border') > 0 },
        { type: 'buttons', items: [
          { act: 'flip-x', icon: 'flip', text: 'crop.flip_h' },
          { act: 'flip-y', icon: 'flip-v', text: 'crop.flip_v' },
        ], when: isPicture },
        { type: 'buttons', items: [{ act: 'sketch', icon: 'pen', text: 'sketch.open' }], when: isPicture },
        { type: 'buttons', items: [{ act: 'ratio', text: 'props.ratio' }], when: () => isPicture() && !isSlot() },
      ],
    },
    {
      title: 'ai.or.panel', icon: 'sparkle', cls: 'only-layer', fields: [
        { type: 'buttons', items: [{ act: 'ai:remove-bg', text: 'ai.or.cut', icon: 'magic' }, { act: 'ai:or-edit', text: 'ai.or-edit', icon: 'pen' }, { act: 'ai:object', text: 'ai.object', icon: 'eraser' }], when: isPicture },
        { type: 'buttons', items: [{ act: 'ai:or-generate', text: 'ai.or-generate', icon: 'image' }], when: isSlot },
        { type: 'hint', text: 'ai.or.panel_hint', when: () => isPicture() || isSlot() },
      ],
    },
    {
      title: 'sig.title', icon: 'pen', cls: 'only-layer', fields: [
        { type: 'hint', text: 'sig.hint', when: isPicture },
        { type: 'buttons', items: [{ act: 'clean', text: 'sig.open', icon: 'pen' }], when: isPicture },
      ],
    },
    {
      cls: 'only-layer',
      fields: [
        ...common([{ type: 'number', key: 'rot', label: 'props.rotation', min: -180, max: 180, unit: '°' }]).map((f) => ({ ...f, when: whenLayer('image') })),
        { ...alignActions, when: whenLayer('image') },
        { ...layerActions, when: whenLayer('image') },
      ],
    },
  ], imageSource, async (act) => {
    const l = selected();
    try {
      if (act.startsWith('ai:')) { await runPlugin(act.slice(3)); return; }
      switch (act) {
        case 'pick': await pickImages(); return;
        case 'fill': if (l) await pickForSlot(l.id); return;
        case 'slot': addSlot(); return;
        case 'flip-x': if (l) { l.flipX = !l.flipX; commit('flip'); } return;
        case 'flip-y': if (l) { l.flipY = !l.flipY; commit('flip'); } return;
        case 'ratio': if (l) resetImageRatio(l.id); return;
        case 'clean': if (l) openSignatureDialog(l.id); return;
        case 'sketch': await openSketchDialog(); return;
      }
      await layerAct(act);
    } catch (err) { toastError(err); }
  }),
  onShow() { syncImageInfo(this.el); },
});

function syncImageInfo(el) {
  const box = el?.querySelector('[data-image-info]');
  const l = selected();
  if (!box || !l || l.type !== 'image' || !l.src) return;
  const name = /^(data|blob):/.test(l.src) ? escapeHtml(l.name || t('layer.pasted')) : `<span class="path-link" data-reveal="${escapeHtml(l.src)}" title="${escapeHtml(l.src)}">${escapeHtml(l.name)}</span>`;
  box.innerHTML = `<span>${escapeHtml(t('props.file'))}</span><span>${name}</span><span>${escapeHtml(t('info.pixels'))}</span><span>${l.natW || '?'} × ${l.natH || '?'}</span>`;
}
events.on('select', () => syncImageInfo(document.querySelector('[data-page="image"]')));
document.addEventListener('click', (e) => {
  const r = e.target.closest('[data-reveal]');
  if (r) call('lib.reveal', { path: r.dataset.reveal }).catch(toastError);
});

// ── shapes ─────────────────────────────────────────────────────────────────

const shapeSource = layerSource('shape', 'shape', {
  norm: ['strokeWidth'],
  map: { numbered: numberedMap('shape'), rot: { get: (l) => l?.rot ?? 0, set: (l, v) => { if (l) l.rot = normaliseAngle(v); }, noSetting: true } },
});
const shapeKind = () => (selected()?.type === 'shape' ? selected().kind : settings.shape.kind);
const isRegion = () => ['pixelate', 'blur'].includes(shapeKind());
const isOrnament = () => isArt(shapeKind());
const isMark = () => ['check', 'cross'].includes(shapeKind());

const SHAPE_ICONS = {
  rect: '<rect x="4" y="6" width="16" height="12"/>',
  roundrect: '<rect x="4" y="6" width="16" height="12" rx="4"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>',
  triangle: '<path d="M12 5 20 19H4z"/>',
  polygon: '<path d="m12 4 8 6-3 9H7l-3-9z"/>',
  hexagon: '<path d="M4 12 8 5h8l4 7-4 7H8z"/>',
  star: '<path d="m12 4 2.4 5 5.4.7-4 3.7 1 5.4-4.8-2.6-4.8 2.6 1-5.4-4-3.7 5.4-.7z"/>',
  heart: '<path d="M12 19s-7-4.4-7-9.2A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 7 2.2C19 14.6 12 19 12 19z"/>',
  arch: '<path d="M6 20V11a6 6 0 0 1 12 0v9z"/>',
  bubble: '<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
  pin: '<path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  cross: '<path d="M6 6l12 12M18 6 6 18"/>',
  pixelate: '<path d="M4 4h5v5H4zM9 9h5v5H9zM14 4h6v5h-6zM4 14h5v6H4zM14 14h6v6h-6z"/>',
  blur: '<circle cx="12" cy="12" r="7" stroke-dasharray="2 2.5"/><circle cx="12" cy="12" r="3"/>',
};

const kindButtons = () => `<div class="kind-grid">${SHAPE_KINDS.map((k) => `<button class="kind" data-act="kind" data-arg="${k}" data-kind="${k}" title="${escapeHtml(t(`shape.${k}`))}"><svg class="icon" viewBox="0 0 24 24">${SHAPE_ICONS[k]}</svg><span>${escapeHtml(t(`shape.${k}`))}</span></button>`).join('')}</div>`;
const artButtons = () => `<div class="kind-grid art-grid">${ART_KINDS.map((k) => `<button class="kind" data-act="art" data-arg="${k}" title="${escapeHtml(t(`shape.${k}`))}">${artSvg(k)}<span>${escapeHtml(t(`shape.${k}`))}</span></button>`).join('')}</div>`;

registerPanel({
  id: 'shapes', icon: 'shapes', title: 'panel.shapes', group: 'add', forLayer: 'shape', forTool: ['shape'],
  build(el) {
    const sync = formPanel([
      {
        title: 'panel.shapes', icon: 'shapes', fields: [
          { type: 'raw', html: kindButtons() },
          { type: 'hint', text: 'shape.hint' },
          { type: 'toggle', key: 'fillOn', label: 'shape.fill', when: () => !isRegion() && !isMark() && !isOrnament() },
          { type: 'color', key: 'fill', label: 'props.color', when: (g) => !isRegion() && (isMark() || isOrnament() || g('fillOn')) },
          { type: 'color', key: 'stroke', label: 'shape.stroke', when: () => !isOrnament() },
          { type: 'number', key: 'strokeWidth', label: 'shape.stroke_width', min: 0, max: 400, step: 0.5, unit: 'px', when: () => !isOrnament() },
          { type: 'seg', key: 'dash', label: 'line.dash', options: DASH_OPTIONS, when: () => !isMark() && !isOrnament() },
          { type: 'slider', key: 'radius', label: 'shape.radius', min: 0, max: 100, def: 0, unit: '%', when: () => ['rect', 'roundrect', 'pixelate', 'blur'].includes(shapeKind()) },
          { type: 'slider', key: 'sides', label: 'shape.sides', min: 3, max: 12, def: 5, when: () => ['polygon', 'star'].includes(shapeKind()) },
          { type: 'slider', key: 'inner', label: 'shape.inner', min: 15, max: 90, def: 45, unit: '%', when: () => shapeKind() === 'star' },
          { type: 'slider', key: 'thickness', label: 'shape.thickness', min: 4, max: 40, def: 14, unit: '%', when: isMark },
          { type: 'slider', key: 'strength', label: 'shape.strength', min: 5, max: 100, def: 50, when: isRegion },
          { type: 'toggle', key: 'numbered', label: 'shape.numbered', when: () => !isRegion() && !isOrnament() },
          { type: 'number', key: 'number', label: 'shape.number', min: 1, max: 999, when: (g) => !!selected()?.number },
          ...common(),
          { type: 'number', key: 'rot', label: 'props.rotation', min: -180, max: 180, unit: '°', when: whenLayer('shape') },
          { ...alignActions, when: whenLayer('shape') },
          { ...layerActions, when: whenLayer('shape') },
          { type: 'buttons', items: [{ act: 'reset-settings', text: 'common.reset', icon: 'refresh' }], when: () => !whenLayer('shape')() },
        ],
      },
      { title: 'panel.art', icon: 'star', fields: [{ type: 'raw', html: artButtons() }, { type: 'hint', text: 'shape.art_hint' }] },
    ], shapeSource, async (act, b, arg) => {
      if (act === 'art') return addArt(arg);
      if (act === 'kind') {
        const l = selected();
        if (l?.type === 'shape') {
          l.kind = arg;
          if (arg === 'check' || arg === 'cross') l.fillOn = true;
          commit('shape');
          setSetting('shape', 'kind', arg);
        } else {
          setSetting('shape', 'kind', arg);
          setTool('shape');
        }
        return;
      }
      if (act === 'reset-settings') return resetSettings('shape');
      await layerAct(act);
    })(el);
    return () => {
      sync();
      el.querySelectorAll('[data-kind]').forEach((b) => b.classList.toggle('active', b.dataset.kind === shapeKind()));
    };
  },
});

// ── lines and arrows ───────────────────────────────────────────────────────

const lineSource = layerSource('line', 'line', {
  norm: ['width'],
  map: {
    numbered: numberedMap('line'),
    length: {
      get: (l) => (l ? Math.round((lineLength(l) / (l.unitScale || 1)) * 10) / 10 : ''),
      set: (l, v) => { if (l && v > 0) l.unitScale = lineLength(l) / v; },
      noSetting: true,
    },
  },
});

const CAPS = [['none', 'cap.none'], ['arrow', 'cap.arrow'], ['open', 'cap.open'], ['dot', 'cap.dot'], ['round', 'cap.round'], ['square', 'cap.square'], ['bar', 'cap.bar']];
const LINE_PRESETS = [
  ['arrow', '<path d="M4 12h15M14 7l5 5-5 5"/>', { startCap: 'none', endCap: 'arrow', dash: 'solid' }],
  ['line', '<path d="M4 12h16"/>', { startCap: 'none', endCap: 'none', dash: 'solid' }],
  ['double', '<path d="M5 12h14M9 8l-4 4 4 4M15 8l4 4-4 4"/>', { startCap: 'arrow', endCap: 'arrow', dash: 'solid' }],
  ['dashed', '<path d="M4 12h3M10 12h3M16 12h4"/>', { startCap: 'none', endCap: 'arrow', dash: 'dashed' }],
  ['measure', '<path d="M4 8v8M20 8v8M4 12h16"/>', { startCap: 'bar', endCap: 'bar', dash: 'solid', showLength: true }],
  ['pointer', '<circle cx="6" cy="12" r="2.5"/><path d="M8 12h12"/>', { startCap: 'dot', endCap: 'none', dash: 'solid' }],
];

registerPanel({
  id: 'lines', icon: 'arrow', title: 'panel.lines', short: 'panel.lines_short', group: 'add', forLayer: 'line', forTool: ['line'],
  build: formPanel([
    {
      title: 'panel.lines', icon: 'arrow', fields: [
        { type: 'raw', html: `<div class="kind-grid">${LINE_PRESETS.map(([k, svg]) => `<button class="kind" data-act="preset" data-arg="${k}" title="${escapeHtml(t(`line.${k}`))}"><svg class="icon" viewBox="0 0 24 24">${svg}</svg><span>${escapeHtml(t(`line.${k}`))}</span></button>`).join('')}</div>` },
        { type: 'hint', text: 'line.hint' },
        { type: 'color', key: 'color', label: 'props.color' },
        { type: 'number', key: 'width', label: 'line.width', min: 0.5, max: 400, step: 0.5, unit: 'px' },
        { type: 'seg', key: 'dash', label: 'line.dash', options: DASH_OPTIONS },
        { type: 'select', key: 'startCap', label: 'line.start', options: CAPS },
        { type: 'select', key: 'endCap', label: 'line.end', options: CAPS },
        { type: 'toggle', key: 'numbered', label: 'line.numbered' },
        { type: 'number', key: 'number', label: 'shape.number', min: 1, max: 999, when: () => !!selected()?.number },
        { type: 'toggle', key: 'showLength', label: 'line.show_length' },
        { type: 'text', key: 'unit', label: 'line.unit', when: (g) => g('showLength') },
        { type: 'number', key: 'length', label: 'line.length', min: 0, step: 0.1, when: (g) => whenLayer('line')() && g('showLength') },
        { type: 'hint', text: 'line.length_hint', when: (g) => whenLayer('line')() && g('showLength') },
        ...common(),
        { ...alignActions, when: whenLayer('line') },
        { ...layerActions, items: layerActions.items.filter((i) => i.act !== 'rot0'), when: whenLayer('line') },
      ],
    },
  ], lineSource, async (act, b, arg) => {
    if (act === 'preset') {
      const p = LINE_PRESETS.find(([k]) => k === arg)?.[2] || {};
      const l = selected();
      for (const [k, val] of Object.entries(p)) setSetting('line', k, val);
      if (!('showLength' in p)) setSetting('line', 'showLength', false);
      if (l?.type === 'line') {
        Object.assign(l, { showLength: false }, p);
        commit('line');
      } else {
        setTool('line');
      }
      return;
    }
    await layerAct(act);
  }),
});

// ── annotations ────────────────────────────────────────────────────────────

const noteSource = layerSource('note', 'note', {
  norm: ['width'],
  map: {
    connect: {
      get: (l) => l?.connect || '',
      set: (l, v) => { if (l) l.connect = v || null; },
      noSetting: true,
    },
  },
});

function connectOptions() {
  const l = selected();
  const notes = doc.layers.filter((x) => x.type === 'note' && x.id !== l?.id);
  return `<option value="">${escapeHtml(t('note.no_connect'))}</option>${notes.map((n, i) => `<option value="${n.id}">${escapeHtml(n.label || `${t(`note.${n.purpose}`)} ${i + 1}`)}</option>`).join('')}`;
}

registerPanel({
  id: 'annotate', icon: 'note', title: 'panel.annotate', short: 'panel.annotate_short', group: 'add', forLayer: 'note', forTool: ['note'],
  build(el) {
    const sync = formPanel([
      {
        title: 'panel.annotate', icon: 'note', fields: [
          { type: 'buttons', items: [
            { act: 'new', arg: 'rect', icon: 'square', text: 'note.rect', primary: true },
            { act: 'new', arg: 'ellipse', icon: 'circle', text: 'note.ellipse', primary: true },
          ] },
          { type: 'hint', text: 'note.hint' },
          { type: 'seg', key: 'shape', label: 'note.shape', options: [['rect', { icon: 'square' }, 'note.rect'], ['ellipse', { icon: 'circle' }, 'note.ellipse']] },
          { type: 'raw', html: `<div class="purpose-grid">${Object.entries(NOTE_COLORS).map(([k, c]) => `<button class="purpose" data-act="purpose" data-arg="${k}" data-purpose="${k}"><i style="background:${c}"></i>${escapeHtml(t(`note.${k}`))}</button>`).join('')}</div>` },
          { type: 'seg', key: 'style', label: 'note.style', options: DASH_OPTIONS },
          { type: 'seg', key: 'fill', label: 'note.fill', options: [['none', { icon: 'fill-none' }, 'note.fill_none'], ['soft', { icon: 'fill-soft' }, 'note.fill_soft'], ['solid', { icon: 'fill-solid' }, 'note.fill_solid']] },
          { type: 'number', key: 'width', label: 'line.width', min: 0.5, max: 200, step: 0.5, unit: 'px' },
          { type: 'text', key: 'label', label: 'note.label', placeholder: 'note.label_ph' },
          { type: 'raw', html: `<div class="row"><label>${escapeHtml(t('note.connect'))}</label><select class="grow" data-key="connect" data-connect></select></div>`, when: whenLayer('note') },
          ...common(),
          { ...alignActions, when: whenLayer('note') },
          { ...layerActions, when: whenLayer('note') },
        ],
      },
    ], noteSource, async (act, b, arg) => {
      if (act === 'new') {
        setSetting('note', 'shape', arg);
        setTool('note');
        return;
      }
      if (act === 'purpose') {
        setSetting('note', 'purpose', arg);
        const l = selected();
        if (l?.type === 'note') { l.purpose = arg; delete l.color; commit('note'); }
        return;
      }
      await layerAct(act);
    })(el);
    return () => {
      const sel = el.querySelector('[data-connect]');
      if (sel && sel !== document.activeElement) sel.innerHTML = connectOptions();
      sync();
      const purpose = selected()?.type === 'note' ? selected().purpose : settings.note.purpose;
      el.querySelectorAll('[data-purpose]').forEach((b) => b.classList.toggle('active', b.dataset.purpose === purpose));
    };
  },
});

// ── draw ───────────────────────────────────────────────────────────────────

const drawSource = layerSource('path', 'draw', {
  norm: ['size', 'eraser'],
});

registerPanel({
  id: 'draw', icon: 'brush', title: 'panel.draw', group: 'add', forLayer: 'path', forTool: ['draw', 'erase', 'picker'],
  build(el) {
    const sync = formPanel([
      {
        title: 'panel.draw', icon: 'brush', fields: [
          { type: 'raw', html: `<div class="kind-grid tools5">${[
            ['pencil', 'pencil'], ['brush', 'brush'], ['marker', 'marker'], ['highlighter', 'highlighter'], ['erase', 'eraser'], ['picker', 'picker'],
          ].map(([k, ic]) => `<button class="kind" data-act="dtool" data-arg="${k}" data-dtool="${k}"><svg class="icon"><use href="#i-${ic}"/></svg><span>${escapeHtml(t(`draw.${k}`))}</span></button>`).join('')}</div>` },
          { type: 'color', key: 'color', label: 'props.color' },
          { type: 'number', key: 'size', label: 'draw.size', min: 0.5, max: 500, step: 0.5, unit: 'px' },
          { type: 'slider', key: 'hardness', label: 'draw.hardness', min: 0, max: 100, def: 80, unit: '%', when: (g) => (selected()?.type === 'path' ? selected().tool : settings.draw.tool) === 'brush' },
          ...common(),
          { type: 'number', key: 'eraser', label: 'draw.eraser_size', min: 1, max: 1000, unit: 'px', when: () => tool() === 'erase' && !whenLayer('path')() },
          { type: 'hint', text: 'draw.hint' },
          { ...alignActions, when: whenLayer('path') },
          { ...layerActions, when: whenLayer('path') },
          { type: 'buttons', items: [
            { act: 'done', text: 'draw.done', icon: 'check' },
            { act: 'clear', text: 'draw.clear', icon: 'trash', danger: true },
          ] },
        ],
      },
    ], drawSource, async (act, b, arg) => {
      if (act === 'dtool') {
        if (arg === 'erase' || arg === 'picker') { setTool(arg); return; }
        setSetting('draw', 'tool', arg);
        const l = selected();
        if (l?.type === 'path') { l.tool = arg; commit('draw'); }
        else setTool('draw');
        return;
      }
      if (act === 'done') { setTool('select'); select(null); return; }
      if (act === 'clear') {
        const strokes = doc.layers.filter((l) => l.type === 'path');
        if (!strokes.length) return;
        doc.layers = doc.layers.filter((l) => l.type !== 'path');
        if (getLayer(doc.selectedId) === null) doc.selectedId = null;
        commit('clear strokes');
        events.emit('select');
        return;
      }
      await layerAct(act);
    })(el);
    return () => {
      sync();
      const active = tool() === 'erase' || tool() === 'picker' ? tool() : (selected()?.type === 'path' ? selected().tool : settings.draw.tool);
      el.querySelectorAll('[data-dtool]').forEach((b) => b.classList.toggle('active', b.dataset.dtool === active));
    };
  },
  onShow({ user } = {}) { if (user && !['draw', 'erase', 'picker'].includes(tool()) && !selected()) setTool('draw'); },
  onHide() { if (['draw', 'erase', 'picker'].includes(tool())) setTool('select'); },
});

// ── watermark ──────────────────────────────────────────────────────────────

const markLayer = () => doc.layers.find((l) => l.type === 'watermark') || null;

const markCommit = debounce(() => commit('watermark'), 500);

const markSource = {
  get: (key) => {
    const l = markLayer();
    return l ? l[key] : settings.watermark[key];
  },
  set: (key, value, final) => {
    const l = markLayer();
    if (key in settings.watermark) setSetting('watermark', key, value);
    if (!l) return;
    l[key] = value;
    events.emit('change', l);
    if (final) markCommit.flush(); else markCommit();
  },
};

const POSITIONS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

registerPanel({
  id: 'watermark', icon: 'droplet', title: 'panel.watermark', group: 'add', forLayer: 'watermark',
  build(el) {
    const sync = formPanel([
      {
        title: 'panel.watermark', icon: 'droplet', fields: [
          { type: 'seg', key: 'mode', label: 'wm.mode', options: [['text', 'wm.text'], ['image', 'wm.image']] },
          { type: 'text', key: 'text', label: 'wm.text', when: (g) => g('mode') !== 'image' },
          { type: 'select', key: 'font', label: 'props.font', options: () => fontOptionsHtml(), when: (g) => g('mode') !== 'image' },
          { type: 'color', key: 'color', label: 'props.color', when: (g) => g('mode') !== 'image' },
          { type: 'toggle', key: 'outline', label: 'wm.outline', when: (g) => g('mode') !== 'image' },
          { type: 'raw', html: '<div class="kv" data-wm-image></div>', when: (g) => g('mode') === 'image' },
          { type: 'buttons', items: [{ act: 'pick-image', text: 'wm.pick', icon: 'image' }], when: (g) => g('mode') === 'image' },
          { type: 'raw', html: `<div class="row"><label>${escapeHtml(t('wm.position'))}</label><div class="pos-grid">${POSITIONS.map((p) => `<button data-act="pos" data-arg="${p}" data-pos="${p}"><i></i></button>`).join('')}</div>
            <button class="btn small" data-act="pos" data-arg="tile" data-pos="tile">${escapeHtml(t('wm.tile'))}</button></div>` },
          { type: 'slider', key: 'opacity', label: 'props.opacity', min: 0, max: 100, def: 50, unit: '%', scale: 100 },
          { type: 'slider', key: 'scale', label: 'wm.scale', min: 10, max: 400, def: 100, unit: '%' },
          { type: 'slider', key: 'rot', label: 'props.rotation', min: -180, max: 180, def: 0, unit: '°' },
          { type: 'slider', key: 'margin', label: 'wm.margin', min: 0, max: 20, def: 3, step: 0.5, unit: '%', when: (g) => g('position') !== 'tile' },
          { type: 'slider', key: 'gap', label: 'wm.gap', min: 0, max: 300, def: 60, unit: '%', when: (g) => g('position') === 'tile' },
          { type: 'buttons', items: [
            { act: 'add', text: 'wm.add', icon: 'plus', primary: true },
            { act: 'remove', text: 'wm.remove', icon: 'trash', danger: true },
          ] },
          { type: 'hint', text: 'wm.hint' },
        ],
      },
    ], markSource, async (act, b, arg) => {
      try {
        if (act === 'pos') { markSource.set('position', arg, true); return; }
        if (act === 'add') {
          if (!doc.open) return;
          const l = markLayer();
          if (l) { select(l.id); toast(t('wm.exists'), {}); return; }
          if (settings.watermark.mode === 'image' && !settings.watermark.src) { toast(t('wm.need_image'), { type: 'error' }); return; }
          addLayer(newWatermark(), { label: 'watermark' });
          return;
        }
        if (act === 'remove') { const l = markLayer(); if (l) removeLayer(l.id); return; }
        if (act === 'pick-image') {
          const picked = await pickImages({ single: true, returnOnly: true });
          if (!picked) return;
          const { loadImage } = await import('../editor/images.js');
          const img = await loadImage(picked.src, picked.v);
          const patch = { src: picked.src, v: picked.v || 0, natW: img.naturalWidth, natH: img.naturalHeight, name: picked.name || '' };
          for (const [k, v] of Object.entries(patch)) setSetting('watermark', k, v);
          const l = markLayer();
          if (l) { Object.assign(l, patch); commit('watermark'); }
          sync();
        }
      } catch (err) { toastError(err); }
    })(el);
    return () => {
      sync();
      const pos = markSource.get('position');
      el.querySelectorAll('[data-pos]').forEach((b) => b.classList.toggle('active', b.dataset.pos === pos));
      const box = el.querySelector('[data-wm-image]');
      const src = markSource.get('src');
      if (box) box.innerHTML = `<span>${escapeHtml(t('wm.image'))}</span><span>${escapeHtml(src ? (markSource.get('name') || src.split(/[\\/]/).pop()) : t('wm.no_image'))}</span>`;
      el.querySelector('[data-act="add"]').disabled = !doc.open || !!markLayer();
      el.querySelector('[data-act="remove"]').disabled = !markLayer();
    };
  },
});

export { showPanel, app, promptDialog, icon };
