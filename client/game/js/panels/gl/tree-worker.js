// The park trees grown off the page (docs/proposals/park-trees.md; gl/park-trees.js growAhead). growTree is pure
// arithmetic off a seeded die, and a near tree is 50 to 80 ms of it: grown on the frame, the first park in view
// cost one frame of 118 to 187 ms and three more of 50 to 80. Every variant at both levels, far first, each
// handed back as it's done, the holiday fir, the willow, the woodland conifer, the juniper and the bush last.
// Asked for the desert ({ desert: 1 }) it grows the full cacti and the rest instead (gl/cactus-kit.js), nearest use first; the
// coarse ones are a few milliseconds each and the layer grows those itself.
import { growTree, TREE_MESHES } from './tree-kit.js';
import { growDesert, DESERT_BASE, ALL_MESHES } from './cactus-kit.js';

self.onmessage = ({ data }) => {
  if (data && data.desert) {
    for (let v = DESERT_BASE; v < ALL_MESHES; v++) {
      try { const t = growDesert(v, 0); self.postMessage({ v, lod: 0, t }, [t.data.buffer, t.piv.buffer]); } catch (e) { self.postMessage({ v, lod: 0, error: String(e && e.message || e) }); }
    }
    return;
  }
  for (const lod of [1, 0]) for (let v = 0; v < TREE_MESHES; v++) {
    try {
      const t = growTree(v, lod);
      self.postMessage({ v, lod, t }, [t.data.buffer, t.piv.buffer]);
    } catch (e) { self.postMessage({ v, lod, error: String(e && e.message || e) }); }
  }
};
