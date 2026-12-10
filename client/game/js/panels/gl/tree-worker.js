// The park trees grown off the page (docs/proposals/park-trees.md; gl/park-trees.js growAhead). growTree is pure
// arithmetic off a seeded die, and a near tree is 50 to 80 ms of it: grown on the frame, the first park in view
// cost one frame of 118 to 187 ms and three more of 50 to 80. Every variant at both levels, far first, each
// handed back as it's done, the holiday fir and the pond's willow last.
import { growTree, TREE_VARIANTS, WILLOW_VARIANT } from './tree-kit.js';

self.onmessage = () => {
  for (const lod of [1, 0]) for (let v = 0; v <= WILLOW_VARIANT; v++) {
    try {
      const t = growTree(v, lod);
      self.postMessage({ v, lod, t }, [t.data.buffer, t.piv.buffer]);
    } catch (e) { self.postMessage({ v, lod, error: String(e && e.message || e) }); }
  }
};
