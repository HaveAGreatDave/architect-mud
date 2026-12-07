// Bakes the telescope's moon off the main thread (moon-face.js); the 2048 px face with its relief is a few
// hundred milliseconds of work, which would be a visible hitch the moment a telescope opened.
import { bakeMoon } from './moon-face.js';

self.onmessage = (e) => {
  const b = bakeMoon(e.data.N, true);
  self.postMessage(b, [b.rgba.buffer, b.height.buffer]);
};
