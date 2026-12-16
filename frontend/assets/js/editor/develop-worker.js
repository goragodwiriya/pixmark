// Runs the heavy pixel work of develop.js off the page's thread, so sliders
// and panning stay smooth on big photos.

import { developImage, developEffects } from './pixels.js';

self.onmessage = (e) => {
  const { id, stage, buf, w, h, dev, scale, long } = e.data;
  const img = { data: new Uint8ClampedArray(buf), width: w, height: h };
  try {
    if (stage === 'image') developImage(img, dev, scale, long);
    else developEffects(img, dev.effects, scale, long);
    self.postMessage({ id, buf: img.data.buffer }, [img.data.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
