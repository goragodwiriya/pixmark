// The one door to the Go side. In the window every request is
// App.Call(action, payload) through the Wails bridge; in --serve mode the same
// call goes over POST /api/call. Errors come back as ApiError whose message
// is already translated.

import { t } from './i18n.js';

export const app = {
  mode: 'desktop',
  os: 'linux',
  sep: '/',
  home: '',
  version: '',
  settings: {},
  templates: [],
};

export class ApiError extends Error {
  constructor(raw) {
    const text = typeof raw === 'string' ? raw : (raw?.message || String(raw));
    const m = text.match(/^(err\.[a-z_]+)(?::\s*(.*))?$/s);
    const message = m ? t(m[1]) + (m[2] ? ` (${m[2]})` : '') : text;
    super(message);
    this.name = 'ApiError';
    this.key = m ? m[1] : '';
  }
}

const bridge = () => window.go?.main?.App;

export const isDesktop = () => !!bridge();

export async function call(action, payload = {}) {
  const b = bridge();
  if (b) {
    try {
      return await b.Call(action, payload);
    } catch (e) {
      throw new ApiError(e);
    }
  }
  let res;
  try {
    res = await fetch('/api/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload }),
    });
  } catch (e) {
    throw new ApiError(t('err.request_failed'));
  }
  if (!res.ok) throw new ApiError(`${res.status} ${res.statusText}`);
  const json = await res.json();
  if (json.error) throw new ApiError(json.error);
  return json.data;
}

/** The whole image file, versioned by mtime so a changed file is refetched. */
export function fileUrl(path, version = 0) {
  return `/file?${new URLSearchParams({ path, v: String(version || 0) })}`;
}

export function thumbUrl(path, version = 0, size = 256) {
  return `/thumb?${new URLSearchParams({ path, s: String(size), v: String(version || 0) })}`;
}

/** Go-side events (only in the window). */
export function onEvent(name, fn) {
  return window.runtime?.EventsOn?.(name, fn);
}

export async function loadState() {
  const s = await call('app.state');
  Object.assign(app, {
    mode: s.mode, os: s.os, sep: s.sep, home: s.home, version: s.version,
    configDir: s.configDir, cacheDir: s.cacheDir,
    settings: s.settings, templates: s.templates || [],
  });
  return app;
}
