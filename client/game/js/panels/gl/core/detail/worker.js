// GL CORE · MATERIAL DETAIL, PAINTED OFF THE PAGE (docs/proposals/material-detail.md). Every family's layer is about
// 20 to 100 ms of arithmetic, about 0.4 s for the set, so it's painted here and handed back as one buffer.
import { paintAll, DETAIL_FAMILIES, GROUND_FAMILIES } from './families.js';
import { paintCabin } from './cabin-families.js';
import { paintBark, BARK_FAMILIES } from './bark-families.js';

self.onmessage = ({ data: { N, set, cabin } }) => {
  try {
    // the cockpit's layers, the ones asked for, a message each (cabin-textures.js)
    if (cabin) {
      for (const name of cabin) { const { a } = paintCabin(name, N); self.postMessage({ name, a }, [a.buffer]); }
      return;
    }
    const p = set === 'bark' ? paintAll(N, BARK_FAMILIES, paintBark) : paintAll(N, set === 'ground' ? GROUND_FAMILIES : DETAIL_FAMILIES);
    self.postMessage(p, [p.a.buffer]);
  } catch (e) { self.postMessage({ error: String(e && e.message || e) }); }
};
