// GLASS LITE · OCCLUSION FROM THE NEIGHBOURS (docs/proposals/glass-modern.md item 1).
//
// The per-model bake (gl/world.js bakeFaceAO) samples a vertex's hemisphere against its own building's
// solid, so it finds a recessed door and the inside of a setback, but never the building across an
// alley. The Lite bake has every building in the city at once, so it can: each vertex samples a fixed
// set of directions at three reaches against the solids of the buildings round its tile, and the
// share of samples that land inside one darkens the vertex's existing AO byte. Nothing changes at
// runtime: the shader already multiplies by it (`uBakedAo`).
//
// ⚠ FIXED DIRECTIONS, NEVER RANDOM: lite:bake --check and scripts/lite/smoke.mjs compare bytes.
// ⚠ IT WRITES A COPY OF EACH FACE. captureTileMesh memoises faces per model and parameter set, so two
// tiles of the same building share face objects; writing one's AO into them would give it to both.
// ⚠ ONLY THE BAKE HAS IT. GLASS Full draws the buildings within `liteNear` from their arms, whose faces
// carry the per-model AO alone, so on Full there's a step at that ring. Players are on Lite.

// Upper hemisphere directions in a face's tangent frame (x, y along the face, z out of it): a ring
// near the horizon, one at 45 degrees and the normal. A grazing ray is where an alley's walls are.
const DIRS = (() => {
  const out = [[0, 0, 1]];
  for (const [tilt, n, off] of [[0.5, 6, 0], [0.95, 8, 0.5], [1.35, 8, 0]]) {
    const st = Math.sin(tilt), ct = Math.cos(tilt);
    for (let i = 0; i < n; i++) {
      const a = ((i + off) / n) * Math.PI * 2;
      out.push([Math.cos(a) * st, Math.sin(a) * st, ct]);
    }
  }
  return out;
})();
// In tiles (17.9 m): about 4, 9 and 16 m. A street is about a tile, so the far reach finds the front
// across it and the near one the wall beside you.
const REACH = [0.22, 0.5, 0.9];
// A nearer hit counts for more, so a wall a car's width away darkens more than one across the road.
const WEIGHT = [1, 0.7, 0.45];
// Start off the face, so a wall standing on the boundary of the next tile doesn't hit its own twin.
const BIAS = 0.01;
// How much of the occlusion goes into the byte. 1 is all of it; the runtime's `glBakedAo` then
// scales the whole byte, the model's own term included.
export const NEIGHBOUR_AO = 0.8;
const RING = 2;   // neighbours within this many tiles

// tiles: [{ wx, wy, faces, solid }] where solid is windshield.js modelSolid in the tile's own frame
// (or null). Returns a Map from 'wx,wy' to the faces with the neighbour term multiplied in.
export function neighbourAO(tiles, { strength = NEIGHBOUR_AO } = {}) {
  const at = new Map();
  for (const t of tiles) at.set(t.wx + ',' + t.wy, t);
  const out = new Map();
  for (const t of tiles) {
    const near = [];
    for (let dy = -RING; dy <= RING; dy++) for (let dx = -RING; dx <= RING; dx++) {
      if (!dx && !dy) continue;
      const o = at.get((t.wx + dx) + ',' + (t.wy + dy));
      if (o && o.solid) near.push({ dx, dy, solid: o.solid, bounds: o.solid.bounds || null });
    }
    const faces = t.faces.map((f) => ({ ...f }));
    if (t.faces.avgRgb) faces.avgRgb = t.faces.avgRgb;
    if (t.faces.topZ != null) faces.topZ = t.faces.topZ;
    out.set(t.wx + ',' + t.wy, faces);
    if (!near.length) continue;
    for (const f of faces) {
      if (f.noAO) continue;
      const n = f.n && (f.n[0] || f.n[1] || f.n[2]) ? f.n : [0, 0, 1];
      // A roof looks at the sky; only its grazing rays could find a taller neighbour, and they
      // are what the far reach is for, so it takes the pass like any face.
      const ax = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
      let tx = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]];
      const tl = Math.hypot(tx[0], tx[1], tx[2]) || 1;
      tx = [tx[0] / tl, tx[1] / tl, tx[2] / tl];
      const ty = [n[1] * tx[2] - n[2] * tx[1], n[2] * tx[0] - n[0] * tx[2], n[0] * tx[1] - n[1] * tx[0]];
      // Which neighbours this face can reach at all: its box grown by the far reach.
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const q of f.p) {
        if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
        if (q[2] > z1) z1 = q[2];
      }
      const R = REACH[REACH.length - 1] + BIAS;
      const reach = [];
      for (const nb of near) {
        if (!nb.bounds) { reach.push({ nb, only: null }); continue; }
        const only = [];
        for (let i = 0; i < nb.bounds.length; i++) {
          const b = nb.bounds[i];
          // the neighbour's box in this tile's frame
          if (b.x1 + nb.dx >= x0 - R && b.x0 + nb.dx <= x1 + R && b.y1 + nb.dy >= y0 - R && b.y0 + nb.dy <= y1 + R && b.z1 >= -R && b.z0 <= z1 + R) only.push(i);
        }
        if (only.length) reach.push({ nb, only });
      }
      if (!reach.length) continue;
      const ao = new Float32Array(f.p.length);
      for (let v = 0; v < f.p.length; v++) {
        const q = f.p[v];
        let hit = 0;
        for (const d of DIRS) {
          const wx = tx[0] * d[0] + ty[0] * d[1] + n[0] * d[2];
          const wy = tx[1] * d[0] + ty[1] * d[1] + n[1] * d[2];
          const wz = tx[2] * d[0] + ty[2] * d[1] + n[2] * d[2];
          // The first reach that lands inside a neighbour stops the ray: what's behind it is hidden.
          for (let r = 0; r < REACH.length; r++) {
            const px = q[0] + n[0] * BIAS + wx * REACH[r], py = q[1] + n[1] * BIAS + wy * REACH[r];
            const pz = q[2] + n[2] * BIAS + wz * REACH[r];
            if (pz < 0) break;   // the ground is the street, not a neighbour
            let inside = false;
            for (const { nb, only } of reach) if (nb.solid(px - nb.dx, py - nb.dy, pz, only)) { inside = true; break; }
            if (inside) { hit += WEIGHT[r]; break; }
          }
        }
        const occ = hit / DIRS.length;
        const own = f.ao ? f.ao[v] : 1;
        ao[v] = own * (1 - strength * occ);
      }
      f.ao = ao;
    }
  }
  return out;
}
