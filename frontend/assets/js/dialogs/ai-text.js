// "Write with AI": words for the selected text, or for a new one. What to do
// is asked first, then three versions come back to pick from. Only the text
// itself and what the user typed are sent - nothing else on the page.

import { t, lang } from '../i18n.js';
import { modal, toast, toastError } from '../ui.js';
import { escapeHtml } from '../util.js';
import { addLayer, commit, doc, events, getLayer, selected } from '../editor/doc.js';
import { newTextLayer } from '../editor/actions.js';
import { rotate, textMetrics } from '../editor/geometry.js';
import { commitEdit, isEditing } from '../editor/text-edit.js';
import { reflow } from '../editor/gallery.js';
import { WRITE_MODES, versionsOf, writePrompt } from '../editor/ai-words.js';
import { askWords, costText, ensureReady } from '../editor/openrouter.js';
import { bindForm, formHtml } from '../ui/form.js';

/** How wide the text may be to stay on the page, from the edge it is aligned to. */
function room(l) {
  const margin = Math.min(doc.width, doc.height) * 0.03, half = textMetrics(l).w / 2;
  if (l.align === 'left') return doc.width - margin - (l.cx - half);
  if (l.align === 'right') return l.cx + half - margin;
  return 2 * Math.min(l.cx, doc.width - l.cx) - margin * 2;
}

/** Smaller letters, or more lines, when the words would be wider than `most`. */
function fitWords(l, most) {
  if (textMetrics(l).w <= most) return;
  const fit = reflow(l.text, (text) => textMetrics({ ...l, text }).w, most);
  l.text = fit.text;
  l.size = Math.max(4, Math.floor(l.size * fit.k * 10) / 10);
}

/** Other words in a text layer, from the same edge and the same top. */
function replaceText(l, text) {
  const before = textMetrics(l), most = Math.max(room(l), before.w);
  l.text = text;
  if (!l.rot) fitWords(l, most);
  const after = textMetrics(l), dx = (after.w - before.w) / 2;
  const off = rotate(l.align === 'left' ? dx : l.align === 'right' ? -dx : 0, (after.h - before.h) / 2, l.rot);
  l.cx += off.x;
  l.cy += off.y;
}

/** What to do: {mode, ask}, or null. */
async function askWhat(text, s) {
  const { html, fields } = formHtml([{
    fields: [
      { type: 'seg', key: 'mode', wide: true, options: WRITE_MODES.map((m) => [m, `write.${m}`]), when: () => !!text },
      { type: 'text', key: 'ask', label: 'write.ask', multiline: true, rows: 3, placeholder: 'write.example' },
      { type: 'hint', text: text ? 'write.hint' : 'write.hint_new' },
    ],
  }]);
  const v = await modal({
    title: t('ai.or-write'),
    wide: true,
    body: `<div class="design-dlg">${text ? `<blockquote class="ai-now">${escapeHtml(text)}</blockquote>` : ''}${html}</div>`,
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: t('write.go'), value: 'ok', primary: true,
        before: () => {
          if (text || s.ask.trim()) return true;
          toast(t('write.need_ask'), { type: 'error' });
          return false;
        },
      },
    ],
    onOpen: (root) => {
      bindForm(root, fields, { get: (k) => s[k], set: (k, value) => { s[k] = value; } }, () => {})();
      setTimeout(() => root.querySelector('[data-key="ask"]').focus());
    },
  });
  return v === 'ok';
}

/** The version picked, 'again', or null. */
async function pickVersion(versions, res) {
  let picked = 0;
  const v = await modal({
    title: t('write.pick'),
    wide: true,
    body: `<div class="ai-versions" role="radiogroup">${versions.map((s, i) => `<button type="button" class="ai-version" role="radio" data-i="${i}">${escapeHtml(s)}</button>`).join('')}</div>
      <p class="hint">${escapeHtml(t('write.check'))}${escapeHtml(costText(res))}</p>`,
    buttons: [
      { label: t('common.cancel'), value: null },
      { label: t('write.again'), value: 'again' },
      { label: t('write.use'), value: 'use', primary: true },
    ],
    onOpen: (root, close) => {
      const cards = [...root.querySelectorAll('.ai-version')];
      const pick = (i) => {
        picked = i;
        cards.forEach((c, n) => { c.classList.toggle('active', n === i); c.setAttribute('aria-checked', String(n === i)); });
      };
      cards.forEach((c, i) => {
        c.onclick = () => pick(i);
        c.ondblclick = () => { pick(i); close('use'); };
        c.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); pick(i); close('use'); } };
      });
      pick(0);
      setTimeout(() => cards[0].focus());
    },
  });
  return v === 'use' ? versions[picked] : v;
}

export async function writeText() {
  if (!doc.open) { toast(t('props.nothing_open'), { type: 'error' }); return; }
  if (isEditing()) commitEdit();
  const l = selected()?.type === 'text' ? selected() : null;
  const id = l?.id, text = l?.text.trim() || '';
  const s = { mode: 'write', ask: '' };
  for (;;) {
    if (!(await askWhat(text, s)) || !(await ensureReady('consentText'))) return;
    let picked = 'again';
    while (picked === 'again') {
      let res;
      try {
        res = await askWords(writePrompt({ mode: s.mode, text, ask: s.ask.trim(), lang }), t('ai.or-write'));
      } catch (err) { toastError(err); break; }
      const versions = versionsOf(res.text);
      if (!versions.length) { toast(t('write.none') + costText(res), { type: 'error' }); break; }
      picked = await pickVersion(versions, res);
    }
    if (picked === 'again') continue; // no answer to use: back to the question
    if (!picked || !doc.open) return;
    const now = id && getLayer(id);
    if (now) {
      replaceText(now, picked);
      commit('text');
      events.emit('select');
    } else {
      const made = newTextLayer(picked);
      fitWords(made, doc.width * 0.92);
      addLayer(made, { label: 'add text' });
    }
    return;
  }
}
