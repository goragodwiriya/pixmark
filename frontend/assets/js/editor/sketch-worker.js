// Works out a line drawing off the page's thread, so the dialog stays quick.

import { sketch } from './sketch.js';

self.onmessage = (e) => {
  const { id, buf, w, h, options } = e.data;
  try {
    const out = sketch(new Uint8ClampedArray(buf), w, h, options);
    self.postMessage({ id, buf: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
