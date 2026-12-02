// GL CORE · MATERIAL DETAIL, PAINTED OFF THE PAGE (docs/proposals/material-detail.md). Every family's layer is about
// 20 to 100 ms of arithmetic, about 0.4 s for the set, so it's painted here and handed back as one buffer.
import { paintAll } from './families.js';

self.onmessage = ({ data: { N } }) => {
  try {
    const p = paintAll(N);
    self.postMessage(p, [p.a.buffer]);
  } catch (e) { self.postMessage({ error: String(e && e.message || e) }); }
};
