// WHAT A GROWN TREE CASTS (docs/reference/glass-notes.md "Grass and pebbles, and the shadows on them").
//
// A tree in gl/park-trees.js is a mesh the shadow map can't borrow: it's bent in its own vertex shader and it is 11,000
// to 137,000 corners. So until 2026-12-25 a tree cast the one face its record carries, a flat disc at the crown: a plain
// oval lying on the grass, joined to nothing. This is a stand-in made for casting: a trunk that meets the ground, a few
// boughs, and the crown as bunches of leaf with the sky showing between them, so the shade is dappled and its edge is
// lumpy. It's in the tree's own frame, metres, z up, as gl/tree-kit.js grows one, and gl/propshadow.js places it with
// the record's turn and size.
//
// ⚠ PURE: no DOM, no GL, no clock, and seeded, so it's the same on every machine. Its sizes are the grown trees' own
// (scripts/shapes/groundkit.mjs grows each and holds this to it), and nothing is grown to make it: a far tree is 25 to
// 80 ms, and the thread that builds the shadow map may not hold the meshes.
import { DESERT_BASE, desertShade } from './cactus-kit.js';
import { TREE_VARIANTS, FIR_VARIANT, WILLOW_VARIANT, CONIFER_VARIANT, JUNIPER_VARIANT, BUSH_VARIANT } from './tree-kit.js';

// Per variant: how high it stands and how far its crown reaches (metres), where the crown starts, and its form:
// 'round' a broadleaf, 'spire' the poplar, 'cone' a conifer, 'weep' the willow, whose curtain hangs nearly to the ground.
export const TREE_SHADE = {
  0: { top: 5.9, r: 3.4, base: 1.7, form: 'round' },
  1: { top: 6.6, r: 3.1, base: 1.9, form: 'round' },
  2: { top: 5.2, r: 3.3, base: 1.5, form: 'round' },
  3: { top: 7.8, r: 2.0, base: 1.5, form: 'spire' },
  [FIR_VARIANT]: { top: 15.0, r: 4.8, base: 0.9, form: 'cone' },
  [WILLOW_VARIANT]: { top: 8.0, r: 4.7, base: 0.9, form: 'weep' },
  [CONIFER_VARIANT]: { top: 8.4, r: 3.0, base: 0.9, form: 'cone' },
  [JUNIPER_VARIANT]: { top: 4.9, r: 2.5, base: 0.3, form: 'round' },
  [BUSH_VARIANT]: { top: 1.35, r: 1.0, base: 0.06, form: 'round', n: 7 },   // (few bunches: there are far more of them)
};
/** Which of them a tree record is (windshield.js woodRec, heroTreeRec, grownFloraGL), as park-trees.js picks its mesh. */
export const shadeVariant = (r) => r.mesh ? r.mesh : r.fir ? FIR_VARIANT : r.wil ? WILLOW_VARIANT : r.con ? CONIFER_VARIANT : r.jun ? JUNIPER_VARIANT : r.bush ? BUSH_VARIANT
  : ((r.v | 0) % TREE_VARIANTS + TREE_VARIANTS) % TREE_VARIANTS;

const TAU = Math.PI * 2;
function die(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build(v, lod) {
  const S = TREE_SHADE[v], rnd = die(0x7a31 + v * 977), out = [];
  const tri = (a, b, c) => { out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  // a limb: two slabs crossed on its line, `w0` wide at a and `w1` at b, so it casts from any side
  const limb = (a, b, w0, w1) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
    let u = Math.hypot(d[0], d[1]) < 1e-6 * l ? [1, 0, 0] : [-d[1], d[0], 0];
    const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const k = [(d[1] * u[2] - d[2] * u[1]) / l, (d[2] * u[0] - d[0] * u[2]) / l, (d[0] * u[1] - d[1] * u[0]) / l];
    for (const s of [u, k]) {
      const at = (p, w) => [p[0] + s[0] * w / 2, p[1] + s[1] * w / 2, p[2] + s[2] * w / 2];
      quad(at(a, -w0), at(a, w0), at(b, w1), at(b, -w1));
    }
  };
  // a bunch of leaf: a ragged four-cornered card about `c`, `h` from its middle to a corner, tilted any way
  const card = (c, h) => {
    const z = rnd() * 2 - 1, t = rnd() * TAU, q = Math.sqrt(1 - z * z), n = [q * Math.cos(t), q * Math.sin(t), z];
    let u = Math.abs(n[2]) < 0.9 ? [-n[1], n[0], 0] : [0, -n[2], n[1]];
    const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], P = [];
    for (let i = 0; i < 4; i++) {
      const a = (i + (rnd() - 0.5) * 0.5) / 4 * TAU, r = h * (0.72 + rnd() * 0.5), ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      P.push([0, 1, 2].map((k) => c[k] + u[k] * ca + w[k] * sa));
    }
    quad(P[0], P[1], P[2], P[3]);
  };
  const H = S.top - S.base, mid = S.base + H * 0.5;
  // how far the crown reaches at a height, 0 at its foot and 1 at its top
  const reach = (f) => S.r * (S.form === 'cone' ? 0.94 * (1 - f) + 0.06
    : S.form === 'spire' ? Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2)) ** 0.7
      : S.form === 'weep' ? (f > 0.55 ? Math.sqrt(Math.max(0, 1 - ((f - 0.55) / 0.45) ** 2)) : 1 - (0.55 - f) * 0.35)
        : Math.sqrt(Math.max(0, 1 - ((f - 0.42) / 0.58) ** 2)));
  const girth = S.top * 0.05;
  limb([0, 0, 0], [0, 0, S.form === 'cone' ? S.top * 0.96 : mid], girth, girth * (S.form === 'cone' ? 0.15 : 0.6));
  // THE BUNCHES, spread round the crown on the golden angle, most of them out near its skin.
  const N = S.n ? S.n : S.form === 'cone' ? 26 : S.form === 'spire' ? 14 : 17, bunches = [];
  for (let i = 0; i < N; i++) {
    const f = S.form === 'cone' ? 1 - Math.sqrt(1 - (i + 0.5) / N * 0.985) : (i + 0.5) / N, a = i * 2.39996 + rnd() * 0.5;
    const rr = reach(f), hb = S.form === 'cone' ? rr * 0.46 + 0.2 : S.form === 'spire' ? S.r * 0.52 : S.r * 0.34;
    const rad = Math.max(0, rr - hb) * (i % 4 === 3 ? 0.35 : 0.8 + rnd() * 0.2);
    bunches.push({ c: [Math.cos(a) * rad, Math.sin(a) * rad, S.base + f * H], h: hb });
  }
  if (!lod && S.form !== 'cone') for (let i = 0; i < N; i += 3) {
    const b = bunches[i].c, z = Math.min(b[2] - 0.3, mid) * 0.72;
    if (z > 0.5) limb([0, 0, z], b, girth * 0.5, girth * 0.16);
  }
  for (const b of bunches) {
    if (lod) { card(b.c, b.h * (S.form === 'cone' ? 1.25 : 1.1)); continue; }
    // the bunch up close: small cards through a ball its size, which is what lets the light through between them
    const n = S.form === 'cone' ? 12 : 13;
    for (let k = 0; k < n; k++) {
      const z = rnd() * 2 - 1, t = rnd() * TAU, q = Math.sqrt(1 - z * z), d = b.h * Math.cbrt(rnd());
      card([b.c[0] + q * Math.cos(t) * d, b.c[1] + q * Math.sin(t) * d,
        Math.min(S.top, b.c[2] + z * d * (S.form === 'weep' ? 1.5 : 0.8))], b.h * (S.form === 'cone' ? 0.4 : 0.36) + 0.04);
    }
  }
  const lo = 0.05;   // nothing hangs through the ground
  for (let i = 38; i < out.length; i += 3) out[i] = Math.min(S.top, Math.max(lo, out[i]));   // (past the trunk's four triangles)
  return new Float32Array(out);
}

const KEPT = new Map();
/** The triangles variant `v` casts, x y z in metres about its own foot: `lod` 0 close by, 1 further off. Made once.
 *  A desert plant casts its own coarse mesh, the same at any distance (gl/cactus-kit.js desertShade). */
export function treeShade(v, lod = 0) {
  if (v >= DESERT_BASE) return desertShade(v);
  const k = v * 2 + (lod ? 1 : 0);
  let t = KEPT.get(k);
  if (!t) KEPT.set(k, t = build(v, lod));
  return t;
}
