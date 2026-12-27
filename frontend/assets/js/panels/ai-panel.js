// "AI" tools. The ones built in work on this computer with no model and no
// network: automatic enhance, 2× upscale, removing a white background, a
// scanned-document look, a line drawing. Heavier tools (cutting out a person, colourising,
// face retouch...) go through OpenRouter (editor/openrouter.js) with the
// user's own key, or come as plugins the user adds (editor/plugins.js).

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { icon, toast, toastError } from '../ui.js';
import { escapeHtml } from '../util.js';
import { doc, setDev, commit, selected, setBase } from '../editor/doc.js';
import { autoAdjust, makeCanvas } from '../editor/develop.js';
import { resizeBase } from '../editor/actions.js';
import { listPlugins, runPlugin, pluginEvents } from '../editor/plugins.js';
import { GROUP as OR_GROUP, orStatus, orReady, openSettings } from '../editor/openrouter.js';
import { pictureLayer } from '../editor/picture.js';
import { openSignatureDialog } from '../dialogs/signature.js';
import { openSketchDialog } from '../dialogs/sketch.js';

const BUILT_IN = [
  { id: 'enhance', icon: 'sparkle', run: autoEnhance },
  { id: 'upscale', icon: 'fit', run: upscale },
  { id: 'white', icon: 'droplet', run: removeWhite },
  { id: 'scan', icon: 'file', run: scanLook },
  { id: 'sketch', icon: 'pen', run: openSketchDialog },
  { id: 'signature', icon: 'pen', run: cleanSignature },
];

// Tools that need a model: shown so it is clear where they would go.
const NEEDS_PLUGIN = ['remove-bg', 'face', 'colorize', 'deblur', 'sky', 'object'];

function autoEnhance() {
  const a = autoAdjust(doc.base);
  setDev((d) => {
    Object.assign(d.adjust, a);
    d.enhance.sharpen = Math.max(d.enhance.sharpen, 25);
    d.enhance.clarity = Math.max(d.enhance.clarity, 15);
  });
  commit('auto enhance');
}

function upscale() {
  const long = Math.max(doc.width, doc.height);
  if (long * 2 > 12000) { toast(t('ai.too_big'), { type: 'error' }); return; }
  resizeBase(doc.width * 2, doc.height * 2);
  setDev((d) => { d.enhance.sharpen = Math.max(d.enhance.sharpen, 30); });
  commit('upscale');
}

/** White (paper) becomes transparent; ink keeps its colour. */
function removeWhite() {
  const c = makeCanvas(doc.width, doc.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(doc.base, 0, 0, doc.width, doc.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const lo = 170, hi = 238;
  for (let i = 0; i < d.length; i += 4) {
    const w = Math.min(d[i], d[i + 1], d[i + 2]);
    if (w >= hi) { d[i + 3] = 0; continue; }
    if (w <= lo) continue;
    const a = (hi - w) / (hi - lo);
    // Take the white out of the colour so edges do not keep a halo.
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, (d[i + k] - 255 * (1 - a)) / a));
    d[i + 3] = Math.round(d[i + 3] * a);
  }
  ctx.putImageData(img, 0, 0);
  setBase(c, c.width, c.height, () => {}, 'remove white');
}

function scanLook() {
  setDev((d) => {
    d.filter = 'document';
    d.filterAmount = 100;
    d.enhance.sharpen = Math.max(d.enhance.sharpen, 40);
    d.enhance.dehaze = Math.max(d.enhance.dehaze, 20);
  });
  commit('scan look');
}

function cleanSignature() {
  const l = selected();
  if (!l || l.type !== 'image' || !l.src) { toast(t('ai.select_image'), { type: 'error' }); return; }
  openSignatureDialog(l.id);
}

export function aiPanel(el) {
  const card = (id, ic, title, desc, extra = '') => `
    <button class="ai-card" data-ai="${id}" ${extra}>
      ${icon(ic)}<span><b>${escapeHtml(title)}</b><small>${escapeHtml(desc)}</small></span></button>`;

  const orLine = () => {
    const box = el.querySelector('[data-or-status]');
    if (!box) return;
    orStatus().then((st) => {
      box.className = `or-status ${orReady(st) ? 'ok' : ''}`;
      box.textContent = orReady(st) ? t('ai.or.ready', { key: st.keyHint, model: st.imageModel })
        : t(st.hasKey ? 'ai.or.need_consent' : 'ai.or.not_set');
    }).catch(() => { box.textContent = ''; });
  };

  const render = () => {
    const all = listPlugins();
    const online = all.filter((p) => p.group === OR_GROUP);
    const plugins = all.filter((p) => p.group !== OR_GROUP);
    const missing = NEEDS_PLUGIN.filter((id) => !all.some((p) => p.id === id));
    el.innerHTML = `
      <div class="panel"><h3>${icon('cpu')}${escapeHtml(t('ai.local'))}</h3>
        <div class="ai-cards">${BUILT_IN.map((b) => card(b.id, b.icon, t(`ai.${b.id}`), t(`ai.${b.id}_desc`))).join('')}</div>
        <p class="hint">${escapeHtml(t('ai.local_hint'))}</p></div>
      ${online.length ? `<div class="panel"><h3>${icon('cloud')}OpenRouter</h3>
        <div class="or-head"><span class="or-status" data-or-status></span>
          <button class="btn small" data-act="or-settings">${icon('sliders', 'icon-sm')}<span>${escapeHtml(t('ai.or.settings'))}</span></button></div>
        <p class="hint" data-or-target></p>
        <div class="ai-cards">${online.map((p) => card(`plugin:${p.id}`, p.icon || 'cloud', p.name, p.description || '')).join('')}</div>
        <p class="hint">${escapeHtml(t('ai.or.hint'))}</p></div>` : ''}
      <div class="panel"><h3>${icon('plug')}${escapeHtml(t('ai.plugins'))}</h3>
        ${plugins.length ? `<div class="ai-cards">${plugins.map((p) => card(`plugin:${p.id}`, p.icon || 'plug', p.name, p.description || '')).join('')}</div>` : `<p class="hint">${escapeHtml(t('ai.no_plugins'))}</p>`}
        ${missing.length ? `<div class="ai-cards muted">${missing.map((id) => card(`need:${id}`, 'plug', t(`ai.${id}`), t('ai.needs_plugin'))).join('')}</div>` : ''}
        <div class="btn-row"><button class="btn small" data-act="folder">${icon('folder', 'icon-sm')}${escapeHtml(t('ai.open_folder'))}</button></div>
        <p class="hint">${escapeHtml(t('ai.plugin_hint'))}</p></div>`;
  };
  // Which picture the tools would work on.
  const target = () => {
    const box = el.querySelector('[data-or-target]'), l = pictureLayer();
    if (box) box.textContent = l ? t('ai.or.on_layer', { name: l.name || t('layer.pasted') }) : t('ai.or.on_picture');
  };
  render();
  orLine();
  target();
  pluginEvents.on('change', () => { render(); orLine(); target(); });

  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act="or-settings"]')) { openSettings().catch(toastError); return; }
    if (e.target.closest('[data-act="folder"]')) {
      if (app.mode === 'serve') return toast(t('ai.folder_serve', { dir: `${app.configDir}/plugins` }), { ms: 8000 });
      return call('app.openPlugins').catch(toastError);
    }
    const b = e.target.closest('[data-ai]');
    if (!b) return;
    const id = b.dataset.ai;
    if (id.startsWith('need:')) { toast(t('ai.needs_plugin_long'), { ms: 7000 }); return; }
    if (!doc.open && !listPlugins().some((p) => id === `plugin:${p.id}` && p.noDoc)) { toast(t('props.nothing_open'), { type: 'error' }); return; }
    b.classList.add('busy');
    try {
      if (id.startsWith('plugin:')) await runPlugin(id.slice(7));
      else await BUILT_IN.find((x) => x.id === id)?.run();
    } catch (err) {
      toastError(err);
    } finally {
      b.classList.remove('busy');
    }
  });
  return target;
}
