// Plugins: small scripts the user puts in <config>/plugins/*.js. Each one
// calls window.Pixmark.plugin.register({...}) and shows up as a card in the
// AI panel. A plugin gets the finished or the base picture as a canvas and
// may give back a new one - so a local AI model, a web service of the
// user's choosing or any other tool can be wired in without changing the app.
//
//   Pixmark.plugin.register({
//     id: 'my-tool', name: 'My tool', description: '...', icon: 'sparkle',
//     async run(ctx) {
//       const canvas = await ctx.picture();      // or ctx.base()
//       ... make `out`, a canvas or an image ...
//       await ctx.replaceBase(out, 'my tool');  // or ctx.addLayer(out)
//     },
//   });

import { app, call } from '../api.js';
import { emitter } from '../util.js';
import { doc, setBase, events } from './doc.js';
import { renderPicture } from './preview.js';
import { placeImage } from './actions.js';
import { defaultDev } from './pixels.js';

export const pluginEvents = emitter();
const plugins = new Map();

/** Add a tool to the AI panel. Built-in groups (openrouter) use it too. */
export function registerPlugin(p) {
  if (!p || !p.id || typeof p.run !== 'function') throw new Error('plugin needs id and run()');
  plugins.set(p.id, { name: p.id, description: '', icon: 'plug', ...p });
  pluginEvents.emit('change');
}

export const listPlugins = () => [...plugins.values()];

/** What a plugin can do with the open picture. */
export function pluginContext() {
  return {
    doc,
    /** The finished picture (develop and layers), full size. */
    picture: () => renderPicture(),
    /** The base picture alone, as a canvas. */
    base: () => {
      const c = document.createElement('canvas');
      c.width = doc.width;
      c.height = doc.height;
      c.getContext('2d').drawImage(doc.base, 0, 0, doc.width, doc.height);
      return c;
    },
    /** Make `canvas` the new base (layers stay; looks are reset if asked). */
    replaceBase: (canvas, label = 'plugin', { resetLook = false } = {}) => {
      const kx = canvas.width / doc.width, ky = canvas.height / doc.height;
      if (resetLook) doc.dev = defaultDev();
      if (doc.dpi) doc.dpi *= kx;
      setBase(canvas, canvas.width, canvas.height, (l) => {
        if (kx === 1 && ky === 1) return;
        if (l.type === 'line') { l.x1 *= kx; l.x2 *= kx; l.y1 *= ky; l.y2 *= ky; } else if (l.type !== 'watermark') {
          l.cx *= kx; l.cy *= ky; if (l.w) { l.w *= kx; l.h *= ky; } if (l.size) l.size *= kx;
        }
      }, label);
    },
    /** Put a canvas or data URL on top as a picture layer. */
    addLayer: (img, name = 'plugin') => placeImage(typeof img === 'string' ? img : img.toDataURL('image/png'), { name }),
    call,
    events,
  };
}

export async function runPlugin(id) {
  const p = plugins.get(id);
  if (!p) throw new Error(`no plugin ${id}`);
  return p.run(pluginContext());
}

/** Load the user's plugins once at start. */
export async function loadPlugins() {
  // Pixmark.plugin.register(...); Editor is the older name, kept for plugins
  // written before the rename.
  window.Pixmark = window.Pixmark || {};
  window.Pixmark.plugin = { register: registerPlugin };
  window.Editor = window.Pixmark;
  let names = [];
  try { names = await call('app.plugins'); } catch { return; }
  for (const name of names) {
    try {
      await import(`/plugins/${encodeURIComponent(name)}?v=${Date.now()}`);
    } catch (err) {
      console.error('plugin', name, err);
      pluginEvents.emit('error', name, err);
    }
  }
  pluginEvents.emit('change');
}

export { app };
