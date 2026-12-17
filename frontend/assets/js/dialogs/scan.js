// Scan from a document scanner: network scanners (eSCL/AirScan), SANE on
// Linux and WIA on Windows, all found by the Go side (internal/scan). The
// scan opens as a new unsaved picture, like a pasted one.

import { call } from '../api.js';
import { t } from '../i18n.js';
import { $, icon, modal } from '../ui.js';
import { escapeHtml } from '../util.js';
import { formHtml, bindForm } from '../ui/form.js';
import { openBlob, confirmDiscard } from '../editor/open.js';

const KEY = 'pixmark.scan';
const DEFAULTS = { id: '', dpi: 300, gray: false, card: false, manual: [] };

function loadPrefs() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
const savePrefs = (p) => localStorage.setItem(KEY, JSON.stringify(p));

function b64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// What a kind of device is called in the list.
const KIND = { escl: 'scan.kind_net', sane: 'SANE', wia: 'WIA' };

/** The scan dialog (Open menu › Scan, and the empty page). */
export async function scanDialog() {
  if (!(await confirmDiscard())) return;
  const prefs = loadPrefs();
  let found = [];
  let busy = false;
  let result = null;

  const { html, fields } = formHtml([{
    fields: [
      { type: 'seg', key: 'dpi', label: 'scan.dpi', numeric: true, options: [[150, '150 dpi'], [300, '300 dpi'], [600, '600 dpi']] },
      { type: 'seg', key: 'gray', label: 'scan.mode', options: [[false, 'scan.color'], [true, 'scan.gray']] },
      { type: 'seg', key: 'card', label: 'scan.area', options: [[false, 'scan.area_full'], [true, 'scan.area_card']] },
      { type: 'hint', text: 'scan.area_hint', when: (get) => get('card') },
    ],
  }]);

  const v = await modal({
    title: t('scan.title'),
    body: `<div class="scan-dlg">
      <div class="row"><label>${escapeHtml(t('scan.device'))}</label><select class="grow" data-dev></select>
        <button class="icon-btn" data-refresh title="${escapeHtml(t('scan.refresh'))}">${icon('refresh')}</button></div>
      <p class="hint" data-status></p>
      <div class="row"><label>${escapeHtml(t('scan.address'))}</label><input class="grow" type="text" data-addr placeholder="192.168.1.50" spellcheck="false">
        <button class="btn small" data-add>${icon('plus', 'icon-sm')}<span>${escapeHtml(t('scan.add'))}</span></button></div>
      <div class="scan-form">${html}</div>
    </div>`,
    buttons: [
      { label: t('common.cancel'), value: null },
      {
        label: t('scan.scan'), value: 'scan', primary: true,
        // Scan with the dialog open: it shows the progress, and an error
        // leaves it open to try again.
        before: async (root) => {
          if (busy) return false;
          // Enter in the address box adds the scanner, it does not scan.
          if (document.activeElement === $('[data-addr]', root)) { $('[data-add]', root).click(); return false; }
          const id = $('[data-dev]', root).value;
          const status = $('[data-status]', root);
          if (!id) { status.textContent = t('scan.pick'); return false; }
          prefs.id = id;
          savePrefs(prefs);
          busy = true;
          root.classList.add('working');
          status.textContent = t('scan.scanning');
          try {
            result = await call('scan.run', { id, dpi: prefs.dpi, gray: prefs.gray, card: prefs.card });
            return true;
          } catch (err) {
            status.textContent = err.message;
            return false;
          } finally {
            busy = false;
            root.classList.remove('working');
          }
        },
      },
    ],
    onOpen: (root) => {
      const sel = $('[data-dev]', root);
      const status = $('[data-status]', root);
      const fill = () => {
        const all = [...found];
        for (const m of prefs.manual) if (!all.some((d) => d.id === m.id)) all.push(m);
        sel.innerHTML = all.length
          ? all.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)} · ${escapeHtml(t(KIND[d.kind] || d.kind))}</option>`).join('')
          : `<option value="">${escapeHtml(t('scan.none'))}</option>`;
        if (all.some((d) => d.id === prefs.id)) sel.value = prefs.id;
      };
      const search = async () => {
        status.textContent = t('scan.searching');
        fill();
        try {
          const res = await call('scan.list');
          found = res.devices || [];
          fill();
          const notes = (res.notes || []).map((n) => t(`scan.note_${n}`));
          status.textContent = found.length || prefs.manual.length ? notes.join(' ') : [t('scan.not_found'), ...notes].join(' ');
        } catch (err) { status.textContent = err.message; }
      };
      $('[data-refresh]', root).onclick = search;
      const addr = $('[data-addr]', root);
      const add = async () => {
        const a = addr.value.trim();
        if (!a) return;
        status.textContent = t('scan.probing');
        try {
          const d = await call('scan.probe', { addr: a });
          prefs.manual = [...prefs.manual.filter((m) => m.id !== d.id), d];
          prefs.id = d.id;
          savePrefs(prefs);
          addr.value = '';
          fill();
          status.textContent = t('scan.added', { name: d.name });
        } catch (err) { status.textContent = err.message; }
      };
      $('[data-add]', root).onclick = add;
      sel.onchange = () => { prefs.id = sel.value; savePrefs(prefs); };

      const form = $('.scan-form', root);
      const sync = bindForm(form, fields, {
        get: (k) => prefs[k],
        set: (k, value) => { prefs[k] = value; savePrefs(prefs); },
      });
      sync();
      search();
    },
  });
  if (v !== 'scan' || !result) return;
  await openBlob(b64ToBlob(result.data, result.type), result.name, { force: true });
}
