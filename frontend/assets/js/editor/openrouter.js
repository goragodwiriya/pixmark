// OpenRouter tools in the AI panel: cut out the subject, colourise, restore,
// retouch faces, replace the sky, remove an object, edit by instruction,
// make a picture from words, read the text in a picture.
//
// They are plugins of the "openrouter" group. The API key and the requests
// live on the Go side (ai.or.*); this side picks what to send and what to do
// with the answer. Nothing leaves the computer until the user has agreed to it
// in the settings dialog.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { $, icon, modal, toast, promptDialog } from '../ui.js';
import { escapeHtml } from '../util.js';
import { doc, addLayer } from './doc.js';
import { renderPicture } from './preview.js';
import { makeCanvas } from './develop.js';
import { newTextLayer, placeImage } from './actions.js';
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

export const orReady = (s = status) => !!(s && s.hasKey && s.consent);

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
    <label class="row toggle"><input type="checkbox" id="orConsent" ${st.consent ? 'checked' : ''}><span>${escapeHtml(t('ai.or.consent'))}</span></label>`;

  const save = async (root, extra = {}) => {
    const key = $('#orKey', root).value.trim();
    status = await call('ai.or.save', {
      key,
      imageModel: $('#orImage', root).value,
      cutoutModel: $('#orCutout', root).value,
      textModel: $('#orText', root).value,
      consent: $('#orConsent', root).checked,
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
async function ensureReady() {
  const st = await orStatus(true);
  if (orReady(st)) return true;
  toast(t(st.hasKey ? 'ai.or.need_consent' : 'ai.or.need_key'), { ms: 5000 });
  if (!(await openSettings())) return false;
  return orReady(await orStatus(true));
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

/** The picture as it looks (without layers), at most 2048 px on its long side. */
async function pictureData({ minEdge = 256, maxLong = 2048, mime = 'image/jpeg' } = {}) {
  const long = Math.max(doc.width, doc.height), short = Math.min(doc.width, doc.height);
  let scale = Math.min(1, maxLong / long);
  if (short * scale < minEdge) scale = minEdge / short;
  const canvas = await renderPicture({ scale, layers: [], background: mime === 'image/jpeg' ? '#ffffff' : null });
  const url = canvas.toDataURL(mime, 0.92);
  return { image: url.slice(url.indexOf(',') + 1), mime: url.slice(5, url.indexOf(';')) };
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

/** A toast that counts the seconds while a request runs. */
function working(label) {
  const t0 = Date.now();
  const el = toast(`${label}…`, { ms: 0, type: 'busy' });
  const span = el.querySelector('span');
  const timer = setInterval(() => { span.textContent = `${label}… ${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
  return () => { clearInterval(timer); el.remove(); };
}

const costText = (r) => (typeof r?.cost === 'number' ? ` · $${r.cost.toFixed(r.cost < 0.01 ? 4 : 2)}` : '');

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

async function runTask(task) {
  if (!(await ensureReady())) return;
  if (!task.make && !doc.open) { toast(t('props.nothing_open'), { type: 'error' }); return; }
  let what = '';
  if (task.ask) {
    what = await promptDialog(t(task.ask), '', { title: t(`ai.${task.id}`) });
    if (!what) return;
  }
  const st = status;
  const label = t(`ai.${task.id}`);
  const done = working(t('ai.or.working', { task: label }));
  try {
    if (task.text) return await readText(task, st, label, done);
    const modelId = task.cutout ? st.cutoutModel : st.imageModel;
    const model = await imageModel(modelId);
    const req = { model: modelId, prompt: task.prompt(what) };
    if (task.make) {
      const W = doc.open ? doc.width : 1024, H = doc.open ? doc.height : 1024;
      Object.assign(req, { aspect_ratio: nearestAspect(model, W, H) || '' });
      const res = await call('ai.or.image', req);
      done();
      const url = `data:${res.mime};base64,${res.data}`;
      if (doc.open) await placeImage(url, { name: what.slice(0, 40) });
      else {
        const img = await loadImage(url);
        await openCanvas(toPictureSize(img, img.naturalWidth, img.naturalHeight), `${label}.png`);
      }
      toast(t('ai.or.done', { task: label }) + costText(res), { type: 'ok' });
      return;
    }
    const pic = await pictureData({ mime: task.cutout ? 'image/png' : 'image/jpeg' });
    Object.assign(req, pic);
    req.aspect_ratio = nearestAspect(model, doc.width, doc.height);
    req.resolution = pickResolution(model, Math.max(doc.width, doc.height));
    if (task.cutout && model?.transparent) req.background = 'transparent';
    for (const k of Object.keys(req)) if (req[k] === '') delete req[k];
    const W = doc.width, H = doc.height;
    const res = await call('ai.or.image', req);
    done();
    if (doc.width !== W || doc.height !== H) return; // the picture changed meanwhile
    const img = await loadImage(`data:${res.mime};base64,${res.data}`);
    pluginContext().replaceBase(toPictureSize(img, W, H), `ai ${task.id}`, { resetLook: true });
    toast(t('ai.or.done', { task: label }) + costText(res), { type: 'ok' });
  } finally {
    done();
  }
}

async function readText(task, st, label, done) {
  const pic = await pictureData({ maxLong: 2048 });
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

/** Register the tools; call once the language is loaded. */
export function initOpenRouter() {
  for (const task of TASKS) {
    registerPlugin({
      id: task.id,
      group: GROUP,
      icon: task.icon,
      name: t(`ai.${task.id}`),
      description: t(`ai.or.${task.id}_desc`),
      run: () => runTask(task),
    });
  }
  orStatus().then(() => pluginEvents.emit('change')).catch(() => {});
}
