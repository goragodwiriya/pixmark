// Four-corner document correction. Work on a reduced preview while dragging;
// only apply to the real picture after confirmation.
import { t } from '../i18n.js';
import { $, $$, modal, toastError } from '../ui.js';
import { clamp, escapeHtml } from '../util.js';
import { doc } from '../editor/doc.js';
import { view } from '../editor/view.js';
import { developCanvas, makeCanvas } from '../editor/develop.js';
import { defaultDev } from '../editor/pixels.js';
import { projection, warpBand } from '../editor/perspective.js';
import { applyPerspective } from '../editor/actions.js';

const formats = [
  ['auto', 0], ['card', 85.6 / 54], ['card_v', 54 / 85.6],
  ['a4', 210 / 297], ['a4_h', 297 / 210], ['square', 1],
];
const corners = ['tl', 'tr', 'br', 'bl'];
const label = (key) => escapeHtml(t('perspective.' + key));
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height);
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function correct(root, plan, snapshot) {
  const { width, height, matrix } = plan;
  const { width: W, height: H } = doc;
  const geometry = defaultDev();
  geometry.transform = { ...doc.dev.transform };
  geometry.background = { ...doc.dev.background };
  const source = await developCanvas(doc.base, W, H, geometry, 1);
  const input = pixels(source);
  const output = makeCanvas(width, height);
  const ctx = output.getContext('2d');
  const progress = $('.persp-progress', root);
  const rows = Math.max(1, Math.floor(320000 / width));
  for (let y = 0; y < height; y += rows) {
    if (!root.isConnected) return;
    const band = ctx.createImageData(width, Math.min(rows, height - y));
    warpBand(input, band, y, height, matrix);
    ctx.putImageData(band, 0, y);
    progress.value = (y + band.height) / height;
    if (y + band.height < height) await frame();
  }
  if (doc.history[doc.index] !== snapshot) throw new Error(t('perspective.changed'));
  applyPerspective(output, plan.destination);
}

export async function perspectiveDialog() {
  if (!doc.open) return;
  const { width: W, height: H } = doc;
  if (W > 20000 || H > 20000 || W * H > 120e6) throw new Error(t('resize.too_big'));
  const snapshot = doc.history[doc.index];
  const preview = await developCanvas(doc.base, W, H, structuredClone(doc.dev), Math.min(1, 1400 / Math.max(W, H)));
  if (doc.history[doc.index] !== snapshot) return;
  const input = pixels(preview);
  const crop = view.crop || { x: 0, y: 0, w: W, h: H };
  const initial = () => [
    { x: crop.x, y: crop.y }, { x: crop.x + crop.w, y: crop.y },
    { x: crop.x + crop.w, y: crop.y + crop.h }, { x: crop.x, y: crop.y + crop.h },
  ];
  let points = initial(), plan, busy = false;
  const body = `<p>${label('hint')}</p>
    <div class="persp-grid">
      <div class="persp-stage">
        <canvas class="persp-loupe" width="220" height="220" aria-hidden="true" hidden></canvas>
        <div class="persp-frame" style="--ratio:${W / H}">
          <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
            <path class="persp-mask" fill-rule="evenodd"/><path class="persp-guides" vector-effect="non-scaling-stroke"/>
            <polygon vector-effect="non-scaling-stroke"/>
          </svg>
          ${corners.map((name) => `<button type="button" class="persp-point" aria-label="${label(name)}" title="${label(name)}"></button>`).join('')}
        </div>
      </div>
      <div class="persp-controls">
        <label for="perspRatio">${escapeHtml(t('crop.ratio'))}</label>
        <select id="perspRatio">${formats.map(([key, value]) => `<option value="${value}">${label(key)}</option>`).join('')}</select>
        <strong>${label('preview')}</strong>
        <div class="persp-result"><canvas></canvas></div>
        <output aria-live="polite"></output>
        <button type="button" class="btn small" data-reset>${escapeHtml(t('common.reset'))}</button>
        ${doc.layers.length ? `<span class="hint">${label('layers')}</span>` : ''}
        <progress class="persp-progress" max="1" value="0" hidden></progress>
      </div>
    </div>`;

  await modal({
    title: t('perspective.title'), wide: true, body,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('perspective.apply'), value: true, primary: true, before: async (root) => {
        if (!plan || busy) return false;
        if (snapshot !== doc.history[doc.index]) { toastError(new Error(t('perspective.changed'))); return false; }
        busy = true;
        const progress = $('.persp-progress', root);
        const controls = $$('.persp-grid button, select, footer .primary', root);
        controls.forEach((b) => { b.disabled = true; });
        progress.hidden = false;
        try {
          await frame();
          if (root.isConnected) await correct(root, plan, snapshot);
        } catch (err) {
          toastError(err);
          return false;
        } finally {
          progress.hidden = true;
          controls.forEach((b) => { b.disabled = false; });
          busy = false;
        }
      } },
    ],
    onOpen(root) {
      $('.modal', root).classList.add('perspective-modal');
      const box = $('.persp-frame', root), result = $('.persp-result canvas', root);
      const ratio = $('#perspRatio', root), size = $('output', root);
      const buttons = $$('.persp-point', root);
      const guides = $('.persp-guides', root);
      const initialRatio = crop.name === 'card' || crop.name === 'a4' ? crop.ratio : 0;
      ratio.value = String(initialRatio || 0);
      box.prepend(preview);
      const xy = (p) => `${p.x},${p.y}`;
      function update() {
        const path = points.map(xy).join(' ');
        buttons.forEach((b, i) => {
          b.style.left = points[i].x / W * 100 + '%';
          b.style.top = points[i].y / H * 100 + '%';
        });
        $('.persp-mask', root).setAttribute('d', `M0,0H${W}V${H}H0Z M${path}Z`);
        $('polygon', box).setAttribute('points', path);
        plan = projection(points, Number(ratio.value));
        const tooBig = plan && (plan.width > 20000 || plan.height > 20000 || plan.width * plan.height > 120e6);
        if (tooBig) plan = null;
        $('footer .primary', root).disabled = !plan;
        result.hidden = !plan;
        box.classList.toggle('invalid', !plan);
        if (!plan) {
          guides.setAttribute('d', '');
          size.textContent = t(tooBig ? 'resize.too_big' : 'perspective.invalid');
          return;
        }
        const { width, height, source, matrix } = plan;
        guides.setAttribute('d', [1 / 3, 2 / 3].map((k) =>
          `M${xy(source(k, 0))}L${xy(source(k, 1))}M${xy(source(0, k))}L${xy(source(1, k))}`).join(' '));
        size.textContent = `${width} × ${height} px`;
        const scale = Math.min(460 / width, 360 / height);
        result.width = Math.max(1, Math.round(width * scale));
        result.height = Math.max(1, Math.round(height * scale));
        const ctx = result.getContext('2d'), out = ctx.createImageData(result.width, result.height);
        warpBand(input, out, 0, result.height, matrix, input.width / W, input.height / H);
        ctx.putImageData(out, 0, 0);
      }
      const loupe = $('.persp-loupe', root);
      function magnify({ x, y }) {
        loupe.hidden = false;
        loupe.style.left = x > W / 2 ? '10px' : 'auto';
        loupe.style.right = x > W / 2 ? 'auto' : '10px';
        const ctx = loupe.getContext('2d');
        const side = 110 * preview.width / box.getBoundingClientRect().width / 3;
        ctx.clearRect(0, 0, 220, 220);
        ctx.drawImage(preview, x * preview.width / W - side / 2, y * preview.height / H - side / 2, side, side, 0, 0, 220, 220);
        ctx.beginPath();
        ctx.moveTo(75, 110); ctx.lineTo(145, 110);
        ctx.moveTo(110, 75); ctx.lineTo(110, 145);
        ctx.strokeStyle = '#142137'; ctx.lineWidth = 5; ctx.stroke();
        ctx.strokeStyle = '#56c8ff'; ctx.lineWidth = 2; ctx.stroke();
      }
      function move(i, x, y) {
        if (busy) return;
        points[i] = { x: clamp(x, 0, W), y: clamp(y, 0, H) };
        update();
      }
      buttons.forEach((b, i) => {
        let drag;
        b.onpointerdown = (e) => {
          if (busy || !e.isPrimary || e.button !== 0) return;
          b.setPointerCapture(e.pointerId);
          magnify(points[i]);
          drag = { x: e.clientX, y: e.clientY, start: points[i] };
        };
        b.onpointermove = (e) => {
          if (!drag || !b.hasPointerCapture(e.pointerId)) return;
          const rect = box.getBoundingClientRect();
          move(i, drag.start.x + (e.clientX - drag.x) * W / rect.width, drag.start.y + (e.clientY - drag.y) * H / rect.height);
          magnify(points[i]);
        };
        b.onlostpointercapture = () => { drag = null; loupe.hidden = true; };
        b.onkeydown = (e) => {
          const delta = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
          if (!delta) return;
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          move(i, points[i].x + delta[0] * step, points[i].y + delta[1] * step);
        };
      });
      ratio.onchange = update;
      $('[data-reset]', root).onclick = () => { points = initial(); ratio.value = String(initialRatio || 0); update(); };
      update();
    },
  });
}
