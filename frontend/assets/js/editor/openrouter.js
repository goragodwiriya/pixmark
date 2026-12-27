// OpenRouter tools in the AI panel: cut out the subject, colourise, restore,
// retouch faces, replace the sky, remove an object, edit by instruction,
// make a picture from words, read the text in a picture. They work on the
// selected picture (one on a card, say), or on the open picture when none is
// selected. Two more work with words: writing a text (dialogs/ai-text.js) and
// filling in a ready-made design (dialogs/new-design.js).
//
// They are plugins of the "openrouter" group. The API key and the requests
// live on the Go side (ai.or.*); this side picks what to send and what to do
// with the answer. Nothing leaves the computer until the user has agreed to it
// in the settings dialog: to pictures and to words, each on its own.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { $, icon, modal, toast, promptDialog } from '../ui.js';
import { base64ToBlob, canvasToBlob, escapeHtml } from '../util.js';
import { doc, addLayer, commit, events, getLayer, selected } from './doc.js';
import { blobSrc, loadImage as loadLayerImage, releaseBlobs } from './images.js';
import { renderPicture } from './preview.js';
import { makeCanvas } from './develop.js';
import { fillSlot, newTextLayer, placeImage } from './actions.js';
import { openCanvas } from './open.js';
import { registerPlugin, pluginContext, pluginEvents } from './plugins.js';

export const GROUP = 'openrouter';
const KEYS_URL = 'https://openrouter.ai/keys';

// ── status and settings ────────────────────────────────────────────────────

let status = null;

export async function orStatus(force = false) {
  if (!status || force) status = await call('ai.or.status');
  return status;
}

/** Set up, and agreed to send this: 'consent' (pictures) or 'consentText' (words). */
export const orReady = (s = status, what = 'consent') => !!(s && s.hasKey && s[what]);

function openLink(url) {
  if (app.mode === 'serve') window.open(url, '_blank', 'noopener');
  else call('app.openLink', { url }).catch(() => {});
}

async function fillModels(select, kind, current, def, keep = () => true) {
  const put = (list) => {
    const ids = new Set(list.map((m) => m.id));
    const extra = [current, def].filter((id, i, a) => id && !ids.has(id) && a.indexOf(id) === i);
    select.innerHTML = [...extra.map((id) => ({ id, name: id })), ...list].map((m) => {
      const label = m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id;
      return `<option value="${escapeHtml(m.id)}">${escapeHtml(label)}${m.price ? ` (${escapeHtml(m.price)})` : ''}${m.id === def ? ` ★` : ''}</option>`;
    }).join('');
    select.value = current || def;
  };
  put([]);
  try {
    put((await call('ai.or.models', { kind })).filter(keep));
  } catch {
    // Offline or OpenRouter unreachable: the saved choice still works.
  }
}

/** The settings dialog. Resolves true when saved. */
export async function openSettings() {
  const st = await orStatus(true);
  const body = `
    <p class="hint">${escapeHtml(t('ai.or.intro'))}</p>
    <div class="row stack"><label for="orKey">API key</label>
      <input type="password" id="orKey" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(st.hasKey ? `${t('ai.or.key_saved')} ${st.keyHint}` : 'sk-or-v1-…')}"></div>
    <div class="btn-row">
      <button class="btn small" data-or="getkey">${icon('link', 'icon-sm')}<span>${escapeHtml(t('ai.or.get_key'))}</span></button>
      <button class="btn small" data-or="check">${icon('check', 'icon-sm')}<span>${escapeHtml(t('ai.or.check'))}</span></button>
      ${st.hasKey ? `<button class="btn small danger" data-or="clear">${icon('trash', 'icon-sm')}<span>${escapeHtml(t('ai.or.clear_key'))}</span></button>` : ''}
    </div>
    <p class="hint or-check" id="orCheck"></p>
    <div class="row stack"><label for="orImage">${escapeHtml(t('ai.or.image_model'))}</label><select id="orImage"></select></div>
    <div class="row stack"><label for="orCutout">${escapeHtml(t('ai.or.cutout_model'))}</label><select id="orCutout"></select></div>
    <div class="row stack"><label for="orText">${escapeHtml(t('ai.or.text_model'))}</label><select id="orText"></select></div>
    <div class="or-privacy">${icon('shield')}<p>${escapeHtml(t('ai.or.privacy'))}</p></div>
    <label class="row toggle"><input type="checkbox" id="orConsent" ${st.consent ? 'checked' : ''}><span>${escapeHtml(t('ai.or.consent'))}</span></label>
    <label class="row toggle"><input type="checkbox" id="orConsentText" ${st.consentText ? 'checked' : ''}><span>${escapeHtml(t('ai.or.consent_text'))}</span></label>`;

  const save = async (root, extra = {}) => {
    const key = $('#orKey', root).value.trim();
    status = await call('ai.or.save', {
      key,
      imageModel: $('#orImage', root).value,
      cutoutModel: $('#orCutout', root).value,
      textModel: $('#orText', root).value,
      consent: $('#orConsent', root).checked,
      consentText: $('#orConsentText', root).checked,
      ...extra,
    });
    const field = $('#orKey', root);
    field.value = '';
    field.placeholder = status.hasKey ? `${t('ai.or.key_saved')} ${status.keyHint}` : 'sk-or-v1-…';
    pluginEvents.emit('change');
  };

  const v = await modal({
    title: t('ai.or.title'),
    wide: true,
    body,
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: t('common.save'), value: 'save', primary: true,
        before: async (root) => {
          try { await save(root); return true; } catch (err) { $('#orCheck', root).textContent = err.message; return false; }
        },
      },
    ],
    onOpen: (root) => {
      // Background-only tools cannot follow an instruction: not for editing.
      fillModels($('#orImage', root), 'image', st.imageModel, st.defaults.imageModel, (m) => !/remove-background/.test(m.id));
      fillModels($('#orCutout', root), 'image', st.cutoutModel, st.defaults.cutoutModel);
      fillModels($('#orText', root), 'text', st.textModel, st.defaults.textModel);
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-or]');
        if (!b) return;
        const out = $('#orCheck', root);
        try {
          if (b.dataset.or === 'getkey') openLink(KEYS_URL);
          else if (b.dataset.or === 'clear') {
            await save(root, { clearKey: true, key: '' });
            b.remove();
            $('#orKey', root).placeholder = 'sk-or-v1-…';
            out.textContent = t('ai.or.key_cleared');
          } else if (b.dataset.or === 'check') {
            out.textContent = t('ai.or.checking');
            if ($('#orKey', root).value.trim()) await save(root);
            const info = await call('ai.or.check');
            const money = (n) => (typeof n === 'number' ? `$${n.toFixed(2)}` : '—');
            out.textContent = t('ai.or.check_ok', {
              label: info.label || '—',
              usage: money(info.usage),
              left: info.limit_remaining == null ? t('ai.or.no_limit') : money(info.limit_remaining),
            });
          }
        } catch (err) {
          out.textContent = err.message;
        }
      });
    },
  });
  return v === 'save';
}

/** Settings first when the key or the consent is missing. */
export async function ensureReady(what = 'consent') {
  const st = await orStatus(true);
  if (orReady(st, what)) return true;
  toast(t(!st.hasKey ? 'ai.or.need_key' : what === 'consent' ? 'ai.or.need_consent' : 'ai.or.need_consent_text'), { ms: 5000 });
  if (!(await openSettings())) return false;
  return orReady(await orStatus(true), what);
}

// ── pictures in and out ────────────────────────────────────────────────────

const ratioOf = (s) => { const [a, b] = String(s).split(':').map(Number); return a > 0 && b > 0 ? a / b : 0; };

/** The model's aspect ratio closest to the picture's, or ''. */
function nearestAspect(model, w, h) {
  const list = (model?.aspects || []).filter((a) => ratioOf(a));
  if (!list.length) return '';
  const r = Math.log(w / h);
  return list.reduce((best, a) => (Math.abs(Math.log(ratioOf(a)) - r) < Math.abs(Math.log(ratioOf(best)) - r) ? a : best));
}

/** "1K", "2K", "512"... → long side in pixels. */
const resPixels = (v) => { const m = String(v).match(/^([\d.]+)\s*(k?)$/i); return m ? Number(m[1]) * (m[2] ? 1024 : 1) : 0; };

/** The smallest resolution that keeps the picture's detail (up to 2K). */
function pickResolution(model, long) {
  const list = (model?.resolutions || []).filter(resPixels).sort((a, b) => resPixels(a) - resPixels(b));
  if (!list.length) return '';
  const want = Math.min(long, 2048);
  return list.find((v) => resPixels(v) >= want) || list[list.length - 1];
}

let modelCache = null;
async function imageModel(id) {
  try {
    modelCache ||= await call('ai.or.models', { kind: 'image' });
    return modelCache.find((m) => m.id === id) || null;
  } catch {
    return null;
  }
}

/** Smaller for sending: at most 2048 px on the long side, at least 256 on the short one. */
function sendScale(w, h, { minEdge = 256, maxLong = 2048 } = {}) {
  const scale = Math.min(1, maxLong / Math.max(w, h));
  return Math.min(w, h) * scale < minEdge ? minEdge / Math.min(w, h) : scale;
}

function encoded(canvas, mime) {
  const url = canvas.toDataURL(mime, 0.92);
  return { image: url.slice(url.indexOf(',') + 1), mime: url.slice(5, url.indexOf(';')) };
}

/** The picture as it looks (without layers). */
async function pictureData(mime = 'image/jpeg') {
  const scale = sendScale(doc.width, doc.height);
  return encoded(await renderPicture({ scale, layers: [], background: mime === 'image/jpeg' ? '#ffffff' : null }), mime);
}

/** Is anything see-through (half) or everything ('all')? '' when it is solid. */
function seeThrough(pic, w, h) {
  const c = makeCanvas(64, 64), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(pic, 0, 0, w, h, 0, 0, 64, 64);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  let clear = 0, some = 0;
  for (let i = 3; i < d.length; i += 4) { if (d[i] < 250) some++; if (!d[i]) clear++; }
  return clear === 64 * 64 ? 'all' : some ? 'half' : '';
}

/** A design's own page is empty: there is no picture in it to work on. */
const blankPage = () => seeThrough(doc.base, doc.width, doc.height) === 'all';

const turned = (canvas, l) => {
  if (!l.flipX && !l.flipY) return canvas;
  const out = makeCanvas(canvas.width, canvas.height), ctx = out.getContext('2d');
  ctx.translate(l.flipX ? out.width : 0, l.flipY ? out.height : 0);
  ctx.scale(l.flipX ? -1 : 1, l.flipY ? -1 : 1);
  ctx.drawImage(canvas, 0, 0);
  return out;
};

/** The whole picture of a layer, the way round it is seen ("the man on the left"). */
async function layerCanvas(l) {
  const img = await loadLayerImage(l.src, l.v);
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = sendScale(w, h);
  const c = makeCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return turned(c, l);
}

function onWhite(canvas) {
  const out = makeCanvas(canvas.width, canvas.height), ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

/** The selected picture layer that has a picture, or null: then the open picture is worked on. */
export function pictureLayer() {
  const l = selected();
  return l?.type === 'image' && l.src ? l : null;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('err.ai_no_image')));
    img.src = src;
  });
}

/** Fit an answer onto the picture's own size (cover, centred). */
function toPictureSize(img, W, H) {
  const out = makeCanvas(W, H);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const w = img.naturalWidth * k, h = img.naturalHeight * k;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
  return out;
}

/** Put a changed picture in the place of a layer's own. False when the layer is gone or has another picture by now. */
async function replaceLayerPicture(id, before, canvas, label, { cutout = false } = {}) {
  const l0 = getLayer(id);
  if (!l0) return false;
  const pic = turned(canvas, l0);
  const png = cutout || !!seeThrough(pic, pic.width, pic.height);
  const src = blobSrc(await canvasToBlob(pic, png ? 'image/png' : 'image/jpeg', 0.95));
  await loadLayerImage(src);
  const l = getLayer(id);
  if (!l || l.src !== before) { releaseBlobs([src]); return false; }
  Object.assign(l, { src, v: 0, natW: pic.width, natH: pic.height });
  // "Multiply" was there to drop white paper; on a cut-out it would only darken.
  if (cutout && l.blend === 'multiply') l.blend = 'normal';
  commit(label);
  events.emit('select');
  return true;
}

/** A toast that counts the seconds while a request runs. */
function working(label) {
  const t0 = Date.now();
  const el = toast(`${label}…`, { ms: 0, type: 'busy' });
  const span = el.querySelector('span');
  const timer = setInterval(() => { span.textContent = `${label}… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
  return () => { clearInterval(timer); el.remove(); };
}

export const costText = (r) => (typeof r?.cost === 'number' ? ` · $${r.cost.toFixed(r.cost < 0.01 ? 4 : 2)}` : '');

// ── the tools ──────────────────────────────────────────────────────────────

const KEEP = 'Keep everything else exactly the same: composition, framing, size, people, text and colours.';

const TASKS = [
  {
    id: 'remove-bg', icon: 'magic', cutout: true,
    prompt: () => 'Remove the background. Keep only the main subject, unchanged, on a transparent background.',
  },
  {
    id: 'colorize', icon: 'droplet',
    prompt: () => `Colorize this black-and-white photo with natural, realistic colours. ${KEEP}`,
  },
  {
    id: 'deblur', icon: 'sparkle',
    prompt: () => `Restore this photo: remove blur, motion blur, noise and compression artefacts and bring back fine detail. Do not add or remove anything. ${KEEP}`,
  },
  {
    id: 'face', icon: 'sparkle',
    prompt: () => `Retouch the faces subtly and naturally: even skin tone, fewer blemishes and less shine. Keep each person's identity, features and expression. ${KEEP}`,
  },
  {
    id: 'sky', icon: 'sun',
    prompt: () => `Replace the sky with a clear, natural blue sky with a few soft clouds, lit to match the scene. Keep everything that is not sky exactly the same.`,
  },
  {
    id: 'object', icon: 'eraser', ask: 'ai.or.ask_object',
    prompt: (what) => `Remove ${what} from the image and fill the area naturally so it looks as if it was never there. ${KEEP}`,
  },
  {
    id: 'or-edit', icon: 'pen', ask: 'ai.or.ask_edit',
    prompt: (what) => `${what}\n\nChange only what is asked. ${KEEP}`,
  },
  {
    id: 'or-generate', icon: 'image', ask: 'ai.or.ask_generate', make: true,
    prompt: (what) => what,
  },
  {
    id: 'or-ocr', icon: 'text', text: true,
    prompt: () => 'Transcribe all text in this image exactly as written, in its original language (Thai or English or both), keeping line breaks. Reply with the text only, no explanations. If there is no text, reply with nothing.',
  },
];

/** Words from the text model: {text, cost}. Shows that it is working; throws when it fails. */
export async function askWords(prompt, label) {
  const done = working(t('ai.or.working', { task: label }));
  try {
    return await call('ai.or.text', { model: status.textModel, prompt });
  } finally {
    done();
  }
}

/** A picture from words: into the selected slot in its shape, else as a layer. */
async function makePicture(what, st, label, done) {
  const model = await imageModel(st.imageModel);
  const l = selected();
  const slot = l?.slot ? { id: l.id, w: l.w, h: l.h } : null;
  const [W, H] = slot ? [slot.w, slot.h] : doc.open ? [doc.width, doc.height] : [1024, 1024];
  const aspect = nearestAspect(model, W, H);
  const res = await call('ai.or.image', { model: st.imageModel, prompt: what, ...(aspect ? { aspect_ratio: aspect } : {}) });
  done();
  const name = what.slice(0, 40);
  if (doc.open) {
    const src = blobSrc(base64ToBlob(res.data, res.mime));
    if (!slot || !(await fillSlot(slot.id, src, { name }))) await placeImage(src, { name });
  } else {
    const img = await loadImage(`data:${res.mime};base64,${res.data}`);
    await openCanvas(toPictureSize(img, img.naturalWidth, img.naturalHeight), `${label}.png`);
  }
  toast(t('ai.or.done', { task: label }) + costText(res), { type: 'ok' });
}

async function runTask(task) {
  if (!task.make && !doc.open) { toast(t('props.nothing_open'), { type: 'error' }); return; }
  const layer = task.make ? null : pictureLayer();
  if (!task.make && !layer && blankPage()) { toast(t('ai.or.pick_picture'), { type: 'error' }); return; }
  if (!(await ensureReady())) return;
  let what = '';
  if (task.ask) {
    what = await promptDialog(t(task.ask), '', { title: t(`ai.${task.id}`) });
    if (!what) return;
  }
  const st = status;
  const label = t(`ai.${task.id}`);
  const done = working(t('ai.or.working', { task: label }));
  try {
    if (task.text) return await readText(task, st, layer, label, done);
    if (task.make) return await makePicture(what, st, label, done);
    const modelId = task.cutout ? st.cutoutModel : st.imageModel;
    const model = await imageModel(modelId);
    const mime = task.cutout ? 'image/png' : 'image/jpeg';
    const before = layer?.src, id = layer?.id, baseId = doc.baseId;
    const own = layer && await layerCanvas(layer);
    const W = own ? own.width : doc.width, H = own ? own.height : doc.height;
    const req = {
      model: modelId, prompt: task.prompt(what), aspect_ratio: nearestAspect(model, W, H), resolution: pickResolution(model, Math.max(W, H)),
      ...(own ? encoded(task.cutout ? own : onWhite(own), mime) : await pictureData(mime)),
    };
    if (task.cutout && model?.transparent) req.background = 'transparent';
    for (const k of Object.keys(req)) if (req[k] === '') delete req[k];
    const res = await call('ai.or.image', req);
    done();
    const out = toPictureSize(await loadImage(`data:${res.mime};base64,${res.data}`), W, H);
    let used = true;
    if (own) {
      if (!task.cutout && seeThrough(own, W, H)) {
        // What was cut out before stays cut out: models give a white background back.
        const ctx = out.getContext('2d');
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(own, 0, 0);
      }
      used = await replaceLayerPicture(id, before, out, `ai ${task.id}`, { cutout: task.cutout });
    } else if (doc.baseId === baseId) pluginContext().replaceBase(out, `ai ${task.id}`, { resetLook: true });
    else used = false;
    if (!used) { toast(t('ai.or.changed') + costText(res), { type: 'error' }); return; }
    toast(t('ai.or.done', { task: label }) + costText(res), { type: 'ok' });
  } finally {
    done();
  }
}

async function readText(task, st, layer, label, done) {
  const pic = layer ? encoded(onWhite(await layerCanvas(layer)), 'image/jpeg') : await pictureData();
  const res = await call('ai.or.text', { model: st.textModel, prompt: task.prompt(), ...pic });
  done();
  const text = res.text || '';
  let area = null;
  const v = await modal({
    title: label,
    wide: true,
    body: `${text ? '' : `<p class="hint">${escapeHtml(t('ai.or.no_text'))}</p>`}
      <textarea class="field" id="orText" rows="10" spellcheck="false">${escapeHtml(text)}</textarea>
      <p class="hint">${escapeHtml(res.model)}${escapeHtml(costText(res))}</p>`,
    buttons: [
      { label: t('common.close'), value: null },
      { label: t('ai.or.copy_text'), value: 'copy' },
      { label: t('ai.or.add_text'), value: 'add', primary: true },
    ],
    onOpen: (root) => { area = $('#orText', root); },
  });
  const final = area ? area.value : text;
  if (v === 'copy') {
    await navigator.clipboard.writeText(final).then(() => toast(t('ai.or.copied'), { type: 'ok' }), () => toast(t('err.clipboard'), { type: 'error' }));
  } else if (v === 'add' && final.trim() && doc.open) {
    addLayer(newTextLayer(final.trim()), { label: 'add' });
  }
}

/** Tools for words. noDoc: works with nothing open. */
const WORD_TOOLS = [
  { id: 'or-design', icon: 'layers', noDoc: true, run: async () => (await import('../dialogs/new-design.js')).newDesign({ start: 'ai' }) },
  { id: 'or-write', icon: 'text', run: async () => (await import('../dialogs/ai-text.js')).writeText() },
];

/** Register the tools; call once the language is loaded. */
export function initOpenRouter() {
  for (const tool of WORD_TOOLS) {
    registerPlugin({ ...tool, group: GROUP, name: t(`ai.${tool.id}`), description: t(`ai.or.${tool.id}_desc`) });
  }
  for (const task of TASKS) {
    registerPlugin({
      id: task.id,
      group: GROUP,
      icon: task.icon,
      noDoc: !!task.make,
      name: t(`ai.${task.id}`),
      description: t(`ai.or.${task.id}_desc`),
      run: () => runTask(task),
    });
  }
  orStatus().then(() => pluginEvents.emit('change')).catch(() => {});
}
