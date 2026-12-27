// Batch: the same work on many files at once - the current look (adjust,
// filter, effects...), the watermark, a stamp, a new size and format. The
// originals are never changed; results go next to them or into a folder.

import { app, call } from '../api.js';
import { t } from '../i18n.js';
import { $, $$, modal, toast, toastError } from '../ui.js';
import { escapeHtml, splitExt, dirname, joinPath, basename, blobToDataURL } from '../util.js';
import { doc } from '../editor/doc.js';
import { loadImage } from '../editor/images.js';
import { developCanvas, isNeutralDev, scaled, makeCanvas } from '../editor/develop.js';
import { drawLayers } from '../editor/render.js';
import { templateLayers } from '../panels/templates.js';
import { ready } from '../editor/preview.js';
import { writeCanvas, FORMATS, EXT } from './save.js';
import { refreshLibrary } from '../panels/library.js';

const KEY = 'img-editor.batch';

function prefs() {
  const d = { useDev: true, useMark: true, stamp: '', resize: 'none', long: 2000, pct: 50, format: 'keep', quality: 90, suffix: '-edit', dest: 'next', dir: '' };
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return d; }
}

/** The finished picture for one file. */
async function processOne(src, version, name, o) {
  const img = await loadImage(src, version);
  let W = img.naturalWidth, H = img.naturalHeight;
  let base = img;
  if (o.useDev && doc.open && !isNeutralDev(doc.dev)) base = await developCanvas(img, W, H, structuredClone(doc.dev), 1);
  const layers = [];
  if (o.useMark && doc.open) {
    const mark = doc.layers.find((l) => l.type === 'watermark');
    if (mark) layers.push(structuredClone(mark));
  }
  if (o.stamp) {
    const tp = (app.templates || []).find((x) => x.id === o.stamp);
    if (!tp) throw new Error(t('err.missing'));
    const stamp = await templateLayers(tp, W, H);
    if (stamp.missing.length) throw new Error(t('tpl.missing', { names: stamp.missing.join(', ') }));
    layers.push(...stamp.layers);
  }
  await ready(layers);
  let out = makeCanvas(W, H);
  const ctx = out.getContext('2d');
  const fmt = o.format === 'keep' ? keepFormat(name) : o.format;
  if (fmt === 'jpg' || fmt === 'pdf') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); }
  ctx.drawImage(base, 0, 0, W, H);
  drawLayers(ctx, layers, { W, H, base });
  let k = 1;
  if (o.resize === 'long') k = Math.min(1, o.long / Math.max(W, H));
  if (o.resize === 'pct') k = o.pct / 100;
  if (k !== 1) {
    out = k < 1 ? scaled(out, W * k, H * k) : (() => {
      const c = makeCanvas(W * k, H * k);
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(out, 0, 0, c.width, c.height);
      return c;
    })();
  }
  return { canvas: out, format: fmt };
}

function keepFormat(src) {
  const ext = (String(src).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase().replace('jpeg', 'jpg');
  return FORMATS.includes(ext) && ext !== 'pdf' ? ext : 'png';
}

export async function openBatch() {
  const o = prefs();
  let files = []; // {src, v, name, path}
  const serve = app.mode === 'serve';
  const stamps = app.templates || [];
  const hasMark = doc.open && doc.layers.some((l) => l.type === 'watermark');

  const body = `
    <div class="batch">
      <div class="batch-files">
        <div class="btn-row"><button class="btn small" id="bAdd">${escapeHtml(t('batch.add'))}</button>
          <button class="btn small" id="bClear">${escapeHtml(t('batch.clear'))}</button><span class="spacer"></span><span class="hint" id="bCount"></span></div>
        <div class="batch-list" id="bList"></div>
      </div>
      <div class="batch-opts">
        <label class="row toggle"><input type="checkbox" id="bDev" ${o.useDev ? 'checked' : ''} ${doc.open ? '' : 'disabled'}><span>${escapeHtml(t('batch.use_dev'))}</span></label>
        <label class="row toggle"><input type="checkbox" id="bMark" ${o.useMark && hasMark ? 'checked' : ''} ${hasMark ? '' : 'disabled'}><span>${escapeHtml(t('batch.use_mark'))}</span></label>
        <div class="row"><span class="lbl">${escapeHtml(t('batch.stamp'))}</span><select class="grow" id="bStamp"><option value="">—</option>${stamps.map((s) => `<option value="${s.id}" ${s.id === o.stamp ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}</select></div>
        <div class="row"><span class="lbl">${escapeHtml(t('batch.resize'))}</span><select class="grow" id="bResize">
          <option value="none">${escapeHtml(t('batch.resize_none'))}</option><option value="long">${escapeHtml(t('batch.resize_long'))}</option><option value="pct">${escapeHtml(t('batch.resize_pct'))}</option></select>
          <input class="num" type="number" id="bResizeVal" min="1"></div>
        <div class="row"><span class="lbl">${escapeHtml(t('save.format'))}</span><select class="grow" id="bFormat">
          <option value="keep">${escapeHtml(t('batch.keep'))}</option>${FORMATS.filter((f) => f !== 'pdf').map((f) => `<option value="${f}">${f.toUpperCase()}</option>`).join('')}</select></div>
        <div class="row"><span class="lbl">${escapeHtml(t('save.quality'))}</span><input class="grow" type="range" min="10" max="100" id="bQuality" value="${o.quality}"><span class="unit" id="bQualityOut">${o.quality}</span></div>
        <div class="row"><span class="lbl">${escapeHtml(t('save.suffix'))}</span><input type="text" id="bSuffix" value="${escapeHtml(o.suffix)}"></div>
        <label class="choice"><input type="radio" name="bDest" value="next"><span>${escapeHtml(t('batch.next'))}</span></label>
        <label class="choice" ${serve ? 'hidden' : ''}><input type="radio" name="bDest" value="folder"><span>${escapeHtml(t('batch.folder'))}<small id="bDir">${escapeHtml(o.dir || '')}</small></span></label>
        <div class="progress" id="bProgress" hidden><div></div></div>
        <p class="hint" id="bStatus"></p>
      </div>
    </div>`;

  let running = false;
  await modal({
    title: t('batch.title'),
    wide: true,
    body,
    buttons: [
      { label: t('common.close'), value: null },
      {
        label: t('batch.run'), value: 'done', primary: true,
        before: async (root) => {
          if (running) return false;
          read(root);
          if (!files.length) { toast(t('batch.no_files'), { type: 'error' }); return false; }
          if (o.dest === 'folder' && !o.dir) {
            const picked = await call('dlg.folder', { title: t('batch.folder') }).catch(toastError);
            if (!picked || picked.cancelled) return false;
            o.dir = picked.path;
            $('#bDir', root).textContent = o.dir;
          }
          localStorage.setItem(KEY, JSON.stringify(o));
          running = true;
          const bar = $('#bProgress', root);
          bar.hidden = false;
          let ok = 0, failed = 0;
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const row = $(`[data-file="${i}"]`, root);
            if (row) {
              row.classList.remove('done', 'failed');
              row.textContent = f.name;
              row.removeAttribute('title');
            }
            $('#bStatus', root).textContent = t('batch.working', { n: i + 1, total: files.length, name: f.name });
            bar.firstElementChild.style.width = `${(i / files.length) * 100}%`;
            try {
              const { canvas, format } = await processOne(f.src, f.v, f.name, o);
              const [stem] = splitExt(f.name);
              const dir = o.dest === 'folder' ? o.dir : (f.path ? dirname(f.path) : '');
              if (!dir && !serve) throw new Error(t('err.need_path'));
              const path = joinPath(dir || '', `${stem}${o.suffix}${EXT[format]}`, app.sep);
              await writeCanvas(canvas, { format, quality: o.quality, path, dest: serve && !f.path ? 'choose' : 'next' });
              ok++;
              row?.classList.add('done');
            } catch (err) {
              failed++;
              if (row) {
                row.classList.add('failed');
                row.textContent = f.name + ' — ' + err.message;
                row.title = err.message;
              }
            }
          }
          bar.firstElementChild.style.width = '100%';
          running = false;
          refreshLibrary();
          $('#bStatus', root).textContent = t('batch.done', { ok, failed });
          toast(t('batch.done', { ok, failed }), { type: failed ? 'error' : 'ok' });
          return false;
        },
      },
    ],
    onOpen: (root) => {
      $('#bResize', root).value = o.resize;
      $('#bFormat', root).value = o.format;
      $$('input[name="bDest"]', root).forEach((r) => { r.checked = r.value === (serve ? 'next' : o.dest); });
      const showResize = () => {
        const mode = $('#bResize', root).value;
        const input = $('#bResizeVal', root);
        input.hidden = mode === 'none';
        input.value = mode === 'long' ? o.long : o.pct;
      };
      $('#bResize', root).addEventListener('change', showResize);
      showResize();
      $('#bQuality', root).addEventListener('input', (e) => { $('#bQualityOut', root).textContent = e.target.value; });
      const list = () => {
        $('#bList', root).innerHTML = files.map((f, i) => `<div class="batch-item" data-file="${i}">${escapeHtml(f.name)}</div>`).join('')
          || `<p class="hint">${escapeHtml(t('batch.empty'))}</p>`;
        $('#bCount', root).textContent = files.length ? t('batch.count', { n: files.length }) : '';
      };
      list();
      $('#bClear', root).onclick = () => { files = []; list(); };
      $('#bAdd', root).onclick = async () => {
        try {
          if (serve) {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.multiple = true;
            input.onchange = async () => {
              for (const file of input.files) files.push({ src: await blobToDataURL(file), v: 0, name: file.name, path: '' });
              list();
            };
            input.click();
            return;
          }
          const paths = await call('file.pick', { title: t('batch.add'), multiple: true });
          const infos = paths?.length ? await call('lib.files', { paths }) : [];
          for (const info of infos) {
            if (!info.missing && !files.some((f) => f.path === info.path)) files.push({ src: info.path, v: info.mod, name: basename(info.path), path: info.path });
          }
          list();
        } catch (err) { toastError(err); }
      };
    },
  });

  function read(root) {
    o.useDev = $('#bDev', root).checked;
    o.useMark = $('#bMark', root).checked;
    o.stamp = $('#bStamp', root).value;
    o.resize = $('#bResize', root).value;
    const val = Number($('#bResizeVal', root).value);
    if (o.resize === 'long' && val > 0) o.long = val;
    if (o.resize === 'pct' && val > 0) o.pct = val;
    o.format = $('#bFormat', root).value;
    o.quality = Number($('#bQuality', root).value);
    o.suffix = $('#bSuffix', root).value;
    o.dest = $$('input[name="bDest"]', root).find((r) => r.checked)?.value || 'next';
  }
}
