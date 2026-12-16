// Translations: the Go side puts the bundle of the chosen language in
// window.BOOT before any module runs.

const boot = window.BOOT || { lang: 'th', strings: {} };
let strings = boot.strings || {};
export let lang = boot.lang || 'th';

/** t('key', {name: 'x'}) - {name} placeholders are filled from vars. */
export function t(key, vars) {
  let s = strings[key];
  if (s === undefined) return key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
  return s;
}

/** Fill data-i18n, data-i18n-title and data-i18n-placeholder inside root. */
export function translate(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
}
