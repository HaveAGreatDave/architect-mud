// GLASS · A PARK TREE, GROWN LEAF BY LEAF, AND THE PIVOTS ITS WIND BENDS IT ABOUT.
//
// docs/proposals/park-trees.md is the plan. A park's old tree (windshield.js parkGeom `tree`) is a
// trunk and a handful of lumpy clumps, still. This grows a broadleaf as a real thing: a trunk with a
// root flare, boughs off it, branches off those, twigs off those, and a few thousand leaves on the
// twigs, each a folded blade with a stalk. gl/park-trees.js draws it instanced and bends it in the
// vertex shader from the live wind.
//
//   · THE PIVOTS. Every branch, trunk to twig, is a row in `piv`: where it leaves its parent (its
//     pivot), which way it points, how long it is, its parent, its depth and its own phase. The
//     shader bends a vertex about its own branch's pivot first, then its parent's, out to the trunk,
//     so a twig rides its branch and the branch its bough (the Pivot Painter scheme). A baked
//     animation can only blow one way at one strength; this follows the wind's direction and its
//     gusts as they change.
//   · THE VERTEX. 15 floats: rest position in metres (Y north is -y, as the map is; z up), colour
//     and whether it is leaf (a 1 takes the tree's leaf tint in the shader, a 0 is bark), the leaf's
//     stalk point and its own phase (phase -1 is wood), the leaf's midrib and the branch it hangs on,
//     and which way its ink is pushed (the comic outline, gl/park-trees.js): a leaf away from the middle
//     of its bunch, by how near the bunch's rim it is (0 inside 40% of the way out, so a bunch is outlined and its
//     inside isn't), a piece of wood out along its own radius.
//     ⚠ WOOD HAS NO STALK AND NO MIDRIB, so those six floats carry its bark instead (woodTube): in the stalk's place how far
//     round and up the bark it is, in repeats, and how shaded it stands; in the midrib's the way its branch runs. Its ink
//     vector is its surface's own normal, which is what lets a tube of a few sides be lit as a round one.
//   · TWO LEVELS. `near` is the full tree; `far` drops the twigs and grows a quarter of the leaves
//     at twice the size on the branches, so the crown covers the same sky from further off.
//
// ⚠ PURE: no DOM, no GL, no clock. The same seed grows the same tree on every machine, and the gate
// (scripts/shapes/park-trees.mjs) grows and bends them in Node. `bendPoint` is the vertex shader's
// bend in JS, term for term; change one and change the other, or the gate's numbers stop meaning
// anything about the picture.
//
// ⚠ NO BACKTICKS IN COMMENTS HERE: client:smoke parses this as a module, and park-trees.js holds
// its shader in template literals.

export const TREE_STRIDE = 18;
export const TREE_VARIANTS = 4;
// How deep the branching goes: trunk 0, bough 1, branch 2, twig 3. The shader's loop runs this many.
export const TREE_DEPTH = 4;

const TAU = Math.PI * 2;
const BARK = [86 / 255, 64 / 255, 44 / 255];
const BARK_DK = [62 / 255, 47 / 255, 34 / 255];

// The wind's terms by depth (trunk, bough, branch, twig): the steady push in radians at full
// strength, the swing on top of it, and how fast it swings. The trunk's are a share of the height it
// sways at the top. A twig moves most and fastest, as it does.
export const WIND_LEAN = [0.030, 0.060, 0.11, 0.18];
export const WIND_SWING = [0.016, 0.045, 0.085, 0.15];
export const WIND_FREQ = [0.85, 1.6, 2.9, 4.8];
// A leaf: how far it twists on its stalk and how fast it trembles.
export const LEAF_TWIST = 0.55, LEAF_FREQ = 9;
// A willow's whip hangs like a chain: its root turns by this share of what its tip does, and the swing runs down it this
// many radians late. Its pivot's third row carries how slow it is (flex, a share of WIND_FREQ); 0 is a stiff branch.
// It gives WHIP_GIVE times as much as a twig does, so a gale streams the curtain.
export const WHIP_ROOT = 0.3, WHIP_LAG = 1.6, WHIP_GIVE = 1.8;
// Leaves tremble in a still air too.
export const WIND_FLOOR = 0.08;

// A small seeded die (mulberry32).
export function die(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Two directions square to `d`.
export function frame(d) {
  const ref = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = norm(cross(d, ref));
  return [u, cross(d, u)];
}
// Rotate `v` about the unit axis `k` by `a` (Rodrigues).
export function rotAxis(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

// ── THE WOOD ────────────────────────────────────────────────────────────────────────────────────
// What each tree is covered in (gl/core/detail/bark-families.js), by variant: the layer, how many metres round the trunk
// and up it one repeat covers, the bark's colour, how mossy its foot is, and how much of the sun its leaves let through
// (a needle hardly any). 0 to 3 the broadleaves, then the fir, the
// willow and the conifer. gl/park-trees.js hands each mesh its own.
export const BARK_OF = [
  { layer: 0, across: 0.62, up: 1.00, col: [0.41, 0.335, 0.260], moss: 0.75, glow: 1.00 },   // the oak
  { layer: 0, across: 0.50, up: 0.90, col: [0.42, 0.365, 0.290], moss: 0.55, glow: 1.00 },   // the lime
  { layer: 0, across: 0.74, up: 0.95, col: [0.50, 0.430, 0.315], moss: 0.45, glow: 1.00 },   // the plane
  { layer: 1, across: 0.62, up: 0.80, col: [0.56, 0.535, 0.445], moss: 0.40, glow: 1.00 },   // the poplar
  { layer: 2, across: 0.66, up: 1.15, col: [0.42, 0.305, 0.230], moss: 0.35, glow: 0.45 },   // the holiday fir
  { layer: 3, across: 0.80, up: 1.15, col: [0.45, 0.400, 0.320], moss: 0.80, glow: 0.58 },   // the willow
  { layer: 2, across: 0.54, up: 0.98, col: [0.41, 0.290, 0.220], moss: 0.50, glow: 0.45 },   // the woodland conifer
  { layer: 3, across: 0.46, up: 0.90, col: [0.47, 0.390, 0.320], moss: 0.08, glow: 0.45 },   // the juniper
  { layer: 0, across: 0.22, up: 0.50, col: [0.41, 0.340, 0.260], moss: 0.00, glow: 0.85 },   // the bush
];
// A branch as a tapered tube along the points `pts` with the radii `rad`, `sides` round, written through `vert`.
//   bark   its BARK_OF row          r      the radius its bark is fitted to (the first point's)
//   paint  (k, i) -> the colour the plain look gives that side
//   shape  (angle, i) -> what the radius is times there: roots, burls, a willow's fluting
//   shade  (point, i) -> how much light gets to it, 0 to 1     line  how much of a comic line it takes     tip  close it to a point
// ⚠ A WHOLE NUMBER OF REPEATS GOES ROUND, or the bark is cut down one side. A thin branch has one, drawn small.
// ⚠ EACH RING'S FRAME IS THE LAST ONE'S, turned as little as the branch turns. Made afresh from the direction alone, it
// spun half round where a branch passed a set slope, and the bark was wrung like a cloth there.
function woodTube(vert, pts, rad, sides, bi, o) {
  const K = o.bark, r = o.r || rad[0], turns = Math.max(1, Math.round(TAU * r / K.across));
  const small = Math.min(1.3, Math.max(0.24, TAU * r / turns / K.across)), v0 = (bi * 0.6180340) % 1;
  const P = [], D = [], V = [];
  let u = null, run = 0;
  pts.forEach((c, i) => {
    const d = norm(i + 1 < pts.length ? add(pts[i + 1], c, -1) : add(c, pts[i - 1], -1));
    // (turned with the branch, by the least that brings the last ring's direction onto this one's. Flattened onto the new
    // ring instead, it turned over wherever a willow's bough goes over its top.)
    if (u) { const was = D[i - 1]; u = norm(add(u, add(was, d, 1), -dot(u, d) / Math.max(1e-3, 1 + dot(was, d)))); } else u = frame(d)[0];
    const w = cross(d, u), ring = [];
    if (i) run += Math.hypot(...add(c, pts[i - 1], -1));
    for (let k = 0; k < sides; k++) {
      const a = k / sides * TAU, n = add(add([0, 0, 0], u, Math.cos(a)), w, Math.sin(a));
      ring.push(add(c, n, rad[i] * (o.shape ? o.shape(a, i) : 1)));
    }
    P.push(ring); D.push(d); V.push(run / (K.up * small));
  });
  // the surface's own normal, off the corners either side: a root's flank faces sideways, not out
  const line = o.line == null ? 1 : o.line, wrap = (k) => (k + sides) % sides, last = P.length - 1;
  const N = P.map((ring, i) => ring.map((p, k) => {
    const n = norm(cross(add(ring[wrap(k + 1)], ring[wrap(k - 1)], -1), add(P[Math.min(last, i + 1)][k], P[Math.max(0, i - 1)][k], -1)));
    const out = add(p, pts[i], -1), g = dot(n, out) < 0 ? -line : line;
    return [n[0] * g, n[1] * g, n[2] * g];
  }));
  const put = (i, k, col) => {
    const j = wrap(k), sh = o.shade ? o.shade(P[i][j], i) : 1;
    vert(P[i][j], col, 0, [k / sides * turns + V[i] * 0.06, V[i] + v0, sh], -1, D[i], bi, N[i][j]);
  };
  for (let i = 1; i <= last; i++) for (let k = 0; k < sides; k++) {
    const col = o.paint(k, i);
    put(i - 1, k, col); put(i - 1, k + 1, col); put(i, k + 1, col); put(i - 1, k, col); put(i, k + 1, col); put(i, k, col);
  }
  if (!o.tip) return;
  // closed to a point, so a thin branch doesn't end in an open pipe
  const back = D[last], end = add(pts[last], back, rad[last] * 1.5);
  for (let k = 0; k < sides; k++) {
    put(last, k, o.tip); put(last, k + 1, o.tip);
    vert(end, o.tip, 0, [(k + 0.5) / sides * turns, V[last] + v0 + 0.05, 1], -1, back, bi, back);
  }
}
// THE FOOT OF A TRUNK. `n` roots of a radius `r` trunk, standing out most at the ground and gone a trunk's width up, each
// its own reach, and the trunk above them a little out of round (`burl`) so its outline isn't two straight lines.
// ⚠ IT GOES ON UNDER THE GROUND (TRUNK_SUNK), so a tree on a slope or a kerb's edge has no gap under its low side.
export const TRUNK_SUNK = 0.12;
function trunkShape(zs, r, n, ph, lo, hi, burl) {
  return (a, i) => {
    const z = zs[i], w = Math.exp(-Math.max(0, z) / (0.9 * r)), q = 0.5 + 0.5 * Math.cos(n * a + ph + 0.9 * Math.sin(a + ph * 2.3));
    return (1 + w * (lo + hi * (0.7 + 0.3 * Math.sin(2 * a + ph * 3.1)) * Math.pow(q, 1.5)))
      * (1 + burl * (0.6 * Math.sin(2 * a + z * 1.7 + ph) + 0.4 * Math.sin(3 * a - z * 2.9 + 1.3 * ph)));
  };
}
// The plain look's two browns, facet by facet. A near trunk has twice the sides it had, so it takes them two at a time.
const PLAIN = (lod) => (k) => ((lod ? k : k >> 1) & 1 ? BARK : BARK_DK);
// How much light gets to a trunk at height z: little where it meets the ground, all of it at knee height, less in the crown.
const trunkShade = (fork) => (p) => (0.58 + 0.42 * Math.min(1, Math.max(0, p[2] + 0.02) / 0.42)) * (p[2] > fork ? Math.max(0.72, 1 - (p[2] - fork) * 0.12) : 1);
// Each bunch's ink: out from its middle, as far as the leaf is toward its rim. bunches: a bunch -> the first float of each of
// its leaf vertices.
export function inkBunches(out, bunches) {
  for (const idx of bunches.values()) {
    let cx = 0, cy = 0, cz = 0;
    for (const o of idx) { cx += out[o]; cy += out[o + 1]; cz += out[o + 2]; }
    cx /= idx.length; cy /= idx.length; cz /= idx.length;
    const ds = idx.map((o) => Math.hypot(out[o] - cx, out[o + 1] - cy, out[o + 2] - cz)).sort((a, b) => a - b);
    const rim = Math.max(1e-3, ds[Math.floor(ds.length * 0.9)]);
    for (const o of idx) {
      const dx = out[o] - cx, dy = out[o + 1] - cy, dz = out[o + 2] - cz, d = Math.hypot(dx, dy, dz) || 1;
      const t = Math.min(1, Math.max(0, (d / rim - 0.4) / 0.6)), k = t * t * (3 - 2 * t) / d;
      out[o + 15] = dx * k; out[o + 16] = dy * k; out[o + 17] = dz * k;
    }
  }
}
// The crown as an egg for the shader's light (gl/park-trees.js): how high its middle is, its radius, its half height, and
// how much it narrows toward the top (0 an egg, near 1 a cone). Read off the leaves themselves.
function crownEgg(out, taper = 0) {
  let lo = 1e9, hi = -1e9;
  const rs = [];
  for (let o = 0; o < out.length; o += TREE_STRIDE) if (out[o + 6] > 0.5) { lo = Math.min(lo, out[o + 2]); hi = Math.max(hi, out[o + 2]); rs.push(Math.hypot(out[o], out[o + 1])); }
  if (!rs.length) return [1, 1, 1, taper];
  rs.sort((a, b) => a - b);
  return [(lo + hi) / 2, rs[Math.floor(rs.length * 0.985)], (hi - lo) / 2, taper];
}

// The shape of the crown: an egg standing on the fork, wider below the middle. `envR(p)` is how far
// the envelope is from the crown's centre in the direction of p, so a bough can be grown to touch it.
// Each variant is its own kind of tree, by the shape of its crown: 0 an oak, low-forked and spread
// round; 1 a lime, the egg; 2 a plane, wide and flat-topped on a short trunk; 3 a poplar, tall and
// narrow. [fork, height, radius, centre height share, half-height share]
const SPECIES = [
  [1.6, 5.0, 3.1, 0.46, 0.52],
  [1.9, 5.2, 2.5, 0.48, 0.56],
  [1.5, 4.3, 3.6, 0.52, 0.40],
  [1.4, 7.0, 1.35, 0.50, 0.58],
];
function crownOf(rnd, sc, variant = 1) {
  const sp = SPECIES[variant % SPECIES.length];
  const fork = (sp[0] + rnd() * 0.5) * sc;
  const H = (sp[1] + rnd() * 0.8) * sc;
  const R = (sp[2] + rnd() * 0.4) * sc;
  const c = [0, 0, fork + (H - fork) * sp[3]];
  const hz = (H - fork) * sp[4];
  return { fork, H, R, c, hz, sq: 0.86 + rnd() * 0.22 };
}
function envDist(C, dir) {
  // the ellipsoid's radius along a unit direction from its centre; the lower half a touch fuller
  const rz = dir[2] < 0 ? C.hz * 0.92 : C.hz, rx = C.R, ry = C.R * C.sq;
  return 1 / Math.sqrt((dir[0] / rx) ** 2 + (dir[1] / ry) ** 2 + (dir[2] / rz) ** 2);
}

/**
 * Grow one tree. `variant` picks the seed; `lod` 0 is near, 1 is far.
 * Returns { data: Float32Array, verts, piv: Float32Array (width x 3 texels, RGBA), branches, height,
 * leaves }. Units are metres; the foot of the trunk is the origin.
 */
export function growTree(variant, lod = 0) {
  if (variant === FIR_VARIANT) return growFir(lod);
  if (variant === CONIFER_VARIANT) return growFir(lod, false, CONIFER);
  if (variant === WILLOW_VARIANT) return growWillow(lod);
  if (variant === JUNIPER_VARIANT) return growScrub(lod, JUNIPER);
  if (variant === BUSH_VARIANT) return growScrub(lod, BUSH);
  const rnd = die(0x51ab + variant * 7919);
  const C = crownOf(rnd, 1, variant);
  const out = [];
  const branches = [];   // { p, d, len, parent, level, phase }
  let leaves = 0;

  const vert = (p, col, leaf, stem, phase, rib, b, ink = ZERO) => {
    out.push(p[0], p[1], p[2], col[0], col[1], col[2], leaf, stem[0], stem[1], stem[2], phase, rib[0], rib[1], rib[2], b, ink[0], ink[1], ink[2]);
  };
  const ZERO = [0, 0, 0];
  const bark = BARK_OF[variant % TREE_VARIANTS];
  const tube = (pts, rad, sides, bi, o = {}) => woodTube(vert, pts, rad, sides, bi, { bark, paint: (k) => ((k & 1) ? BARK : BARK_DK), tip: BARK_DK, ...o });

  // A curved run of points from p along d for len, bending toward `pull` (a unit direction) by `k`.
  const path = (p, d, len, segs, pull, k) => {
    const pts = [p];
    let dir = d, at = p;
    for (let i = 0; i < segs; i++) {
      dir = norm(add(dir, pull, k / segs));
      at = add(at, dir, len / segs);
      pts.push(at);
    }
    return pts;
  };
  const along = (pts, t) => {
    const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), r = f - i;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * r, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * r, pts[i][2] + (pts[i + 1][2] - pts[i][2]) * r];
  };
  const branch = (p, d, len, parent, level) => {
    branches.push({ p, d: norm(d), len, parent, level, phase: rnd() });
    return branches.length - 1;
  };

  // ── THE TRUNK: a flare at the foot, a lean of its own, on up past the fork as the leader ──
  const lean = rnd() * TAU, lk = 0.012 + rnd() * 0.03;
  const top = [Math.cos(lean) * lk * C.H, Math.sin(lean) * lk * C.H, C.H * 0.86];
  const tpts = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, bow = Math.sin(t * Math.PI) * 0.12;
    tpts.push([top[0] * t + Math.cos(lean + 1.3) * bow, top[1] * t + Math.sin(lean + 1.3) * bow, top[2] * t]);
  }
  const r0 = 0.18 + rnd() * 0.05;
  // (the boughs are laid along these points, so they stay as they are)
  tpts.splice(1, 0, [top[0] * 0.02, top[1] * 0.02, 0.18]);
  const trunk = branch([0, 0, 0], [0, 0, 1], C.H, -1, 0);
  // the trunk as it's drawn: close rings at the foot, where the roots are, then up
  const zs = lod ? [-TRUNK_SUNK, 0, 0.12, 0.42] : [-TRUNK_SUNK, 0, 0.05, 0.12, 0.22, 0.38, 0.68];
  for (let i = lod ? 2 : 1; i <= 6; i += lod ? 2 : 1) if (i > 1) zs.push(top[2] * i / 6); else zs.push(top[2] * 0.25);
  const line = zs.map((z) => {
    const t = Math.max(0, z / top[2]), bow = Math.sin(t * Math.PI) * 0.12;
    return [top[0] * t + Math.cos(lean + 1.3) * bow, top[1] * t + Math.sin(lean + 1.3) * bow, z];
  });
  tube(line, zs.map((z) => r0 * (1 - Math.max(0, z / top[2]) * 0.78)), lod ? 8 : 16, trunk, {
    r: r0, paint: PLAIN(lod), shape: trunkShape(zs, r0, variant === 3 ? 6 : 5, lean * 2.7 + variant, 0.16, variant === 3 ? 0.7 : 1.15, variant === 3 ? 0.03 : 0.06), shade: trunkShade(C.fork) });

  // ── BOUGHS ──
  const nb = lod ? 6 : 7 + Math.floor(rnd() * 3);
  const gold = 2.39996;
  const a0 = rnd() * TAU;
  const boughs = [];
  for (let i = 0; i < nb; i++) {
    const t = 0.5 + (i / Math.max(1, nb - 1)) * 0.44 + (rnd() - 0.5) * 0.04;
    const base = along(tpts.slice(1), Math.min(0.95, t + 0.02));
    const az = a0 + i * gold + (rnd() - 0.5) * 0.4;
    // radians above the horizontal; the low boughs spread, the high ones climb.
    const el = 0.2 + rnd() * 0.35 + (t - 0.5) * 1.4;
    const d = norm([Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)]);
    // grown until it would reach 85% of the envelope
    let len = 0.6;
    for (; len < C.R * 1.8; len += 0.1) {
      const q = add(base, d, len), rel = add(q, C.c, -1), r = Math.hypot(rel[0], rel[1], rel[2]);
      if (r > envDist(C, norm(rel)) * 0.8) break;
    }
    const pts = path(base, d, len, lod ? 2 : 3, [0, 0, 1], 0.25);
    const bi = branch(base, d, len, trunk, 1);
    const br = r0 * (0.55 - t * 0.2);
    // thicker where it leaves the trunk, and in the trunk's own shade there
    tube(pts, pts.map((_, k) => br * (k ? 1 - k / pts.length * 0.75 : 1.3)), lod ? 4 : 8, bi, { r: br, shade: (_, k) => (k ? 0.94 : 0.62) });
    boughs.push({ pts, bi, len, r: br });
  }

  // ── BRANCHES, AND THE TWIGS ON THEM ──
  const leafSites = [];   // { pts, bi, n }: where leaves go
  const LEAVES = lod ? 1500 : 6400;
  for (const B of boughs) {
    const n = 4 + Math.floor(rnd() * 3);
    for (let j = 0; j < n; j++) {
      const t = 0.22 + (j + rnd() * 0.6) / n * 0.76;
      const base = along(B.pts, Math.min(0.97, t));
      const pd = norm(add(along(B.pts, Math.min(1, t + 0.05)), along(B.pts, Math.max(0, t - 0.05)), -1));
      const [u, w] = frame(pd);
      const spin = rnd() * TAU, off = 0.6 + rnd() * 0.45;
      const d = norm(add(add(pd, u, Math.cos(spin) * off), w, Math.sin(spin) * off));
      const rel = add(base, C.c, -1), room = Math.max(0.3, envDist(C, norm(add(rel, d, 0.5))) - Math.hypot(rel[0], rel[1], rel[2]));
      const len = Math.max(0.35, Math.min(B.len * 0.7, room * (0.75 + rnd() * 0.35)));
      // branches droop a little at their tips under their own leaves
      const pts = path(base, d, len, 2, [0, 0, -1], 0.18);
      const bi = branch(base, d, len, B.bi, 2);
      const br = B.r * 0.42;
      tube(pts, [br, br * 0.7, br * 0.35], lod ? 3 : 5, bi, { shade: (_, k) => (k ? 0.95 : 0.7) });
      if (lod) { leafSites.push({ pts, bi, w: len, bunch: bi }); continue; }
      const nt = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < nt; k++) {
        const tt = 0.35 + (k + rnd() * 0.7) / nt * 0.62;
        const tb = along(pts, Math.min(1, tt));
        const td0 = norm(add(along(pts, Math.min(1, tt + 0.08)), along(pts, Math.max(0, tt - 0.08)), -1));
        const [tu, tw] = frame(td0);
        const sp = rnd() * TAU;
        const td = norm(add(add(td0, tu, Math.cos(sp) * 0.9), tw, Math.sin(sp) * 0.9 + 0.2));
        const tl = 0.35 + rnd() * 0.45;
        const tp = path(tb, td, tl, 1, [0, 0, 1], 0.2);
        const ti = branch(tb, td, tl, bi, 3);
        tube(tp, [br * 0.4, br * 0.15], 3, ti);
        leafSites.push({ pts: tp, bi: ti, w: tl, bunch: bi });
      }
      // and the branch's own tip carries leaves too
      leafSites.push({ pts: [along(pts, 0.6), pts[pts.length - 1]], bi, w: len * 0.4, bunch: bi });
    }
  }

  // ── LEAVES ──
  // Shared out over the sites by length, strung along the outer part of each and bunched at its
  // end. A leaf's blade faces up and out from the crown's middle, as leaves turn to the light.
  let wsum = 0;
  for (const s of leafSites) wsum += s.w;
  const size = lod ? 0.56 : 0.3;
  const bunches = new Map();   // bunch -> the first float of each of its leaf vertices
  for (const s of leafSites) {
    let mine = bunches.get(s.bunch);
    if (!mine) bunches.set(s.bunch, mine = []);
    const n = Math.max(2, Math.round(LEAVES * s.w / wsum));
    for (let i = 0; i < n; i++) {
      const t = 0.1 + 0.9 * Math.sqrt(rnd());
      const at = along(s.pts, t);
      // a stalk out from the twig in a random direction, then the blade
      const out0 = norm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.35]);
      const stem = add(at, out0, 0.03 + rnd() * 0.05);
      const rel = add(stem, C.c, -1);
      const outward = norm([rel[0], rel[1], rel[2] * 0.6 + 0.6 * C.hz]);
      // the midrib: out and down a little, scattered
      const rib = norm(add(add(out0, outward, 0.6), [rnd() - 0.5, rnd() - 0.5, -0.3 - rnd() * 0.3], 0.7));
      // the blade's face: toward the outside and the sky, square to the rib
      let nrm = norm(add(outward, [0, 0, 1], 0.8));
      nrm = norm(add(nrm, rib, -dot(nrm, rib)));
      const side = cross(rib, nrm);
      const L = size * (0.8 + rnd() * 0.45), W = L * (0.42 + rnd() * 0.14), fold = W * 0.28;
      const tip = add(stem, rib, L);
      const mid = add(stem, rib, L * 0.42);
      const pl = add(add(mid, side, W * 0.5), nrm, fold), pr = add(add(mid, side, -W * 0.5), nrm, fold);
      // interior leaves are in their own shade; the outer shell is lit
      const rr = Math.hypot(rel[0], rel[1], rel[2]) / envDist(C, norm(rel));
      const ao = 0.5 + 0.5 * Math.min(1, Math.max(0, (rr - 0.25) / 0.75)) + (rel[2] > 0 ? 0.08 : -0.06);
      const tone = (0.84 + rnd() * 0.3) * ao;
      // a leaf in sixteen turns copper or yellow before the rest
      const turn = rnd() < 0.06 ? [1.18, 0.9, 0.62] : [1, 1, 1];
      const col = [tone * turn[0], tone * turn[1], tone * turn[2]];
      const ph = rnd();
      for (const p of [stem, pl, tip, stem, tip, pr]) { mine.push(out.length); vert(p, col, 1, stem, ph, rib, s.bi); }
      leaves++;
    }
  }

  // ── EACH BUNCH'S INK: out from its middle, as far as the leaf is toward its rim ──
  // The rim is the 90th percentile of how far its leaves are from its middle, so one stray leaf
  // doesn't make the whole bunch read as inside.
  inkBunches(out, bunches);

  // ── THE PIVOT TEXTURE: three rows of RGBA, a column a branch ──
  const W = branches.length;
  const piv = new Float32Array(W * 3 * 4);
  branches.forEach((b, i) => {
    piv.set([b.p[0], b.p[1], b.p[2], b.parent], i * 4);
    piv.set([b.d[0], b.d[1], b.d[2], b.len], (W + i) * 4);
    piv.set([b.level, b.phase, 0, 0], (2 * W + i) * 4);
  });
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv, branches: W, height: C.H, leaves, crown: C.R, egg: crownEgg(out), bunches: bunches.size };
}

// The tree's wind, from the world's: `dx, dy` the way it blows (unit, map frame), `s` its strength
// 0..1, `t` seconds. `heading` is the tree's own turn, so the wind is taken into the tree's frame.
// The shader's VERT does exactly this.
export function treeGust(t, along) {
  return 1 + 0.32 * Math.sin(t * 0.71 - along * 1.9) + 0.16 * Math.sin(t * 1.93 - along * 4.3 + 1.7);
}
export function bendPoint(tree, vi, wind, heading = 0, phase = 0, along = 0) {
  const D = tree.data, o = vi * TREE_STRIDE, W = tree.branches, P = tree.piv;
  let p = [D[o], D[o + 1], D[o + 2]];
  const s = Math.max(WIND_FLOOR, Math.min(1, wind.s || 0)), T = (wind.t || 0) + phase * 17;
  const ch = Math.cos(-heading), sh = Math.sin(-heading);
  const wl = [wind.dx * ch - wind.dy * sh, wind.dx * sh + wind.dy * ch, 0];
  const g = treeGust(wind.t || 0, along);
  // the leaf trembles on its stalk
  if (D[o + 10] >= 0) {
    const stem = [D[o + 7], D[o + 8], D[o + 9]], rib = [D[o + 11], D[o + 12], D[o + 13]], ph = D[o + 10];
    const a = LEAF_TWIST * (0.25 + 0.75 * s) * g * Math.sin(T * LEAF_FREQ * (0.8 + 0.5 * ph) + ph * 31);
    p = add(rotAxis(add(p, stem, -1), rib, a), stem);
  }
  return bendAt(tree, p, D[o + 14] | 0, wind, heading, phase, along);
}
// A point riding branch b (its rest position in the tree's metres), bent as the shader bends that branch's
// wood and its parents': the holiday fir's bulbs hang off its boughs by this (windshield.js parkTreeBulbs).
export function bendAt(tree, p, b, wind, heading = 0, phase = 0, along = 0) {
  const W = tree.branches, P = tree.piv;
  const s = Math.max(WIND_FLOOR, Math.min(1, wind.s || 0)), T = (wind.t || 0) + phase * 17;
  const ch = Math.cos(-heading), sh = Math.sin(-heading);
  const wl = [wind.dx * ch - wind.dy * sh, wind.dx * sh + wind.dy * ch, 0];
  const g = treeGust(wind.t || 0, along);
  for (let i = 0; i < TREE_DEPTH && b >= 0; i++) {
    const pv = [P[b * 4], P[b * 4 + 1], P[b * 4 + 2]], parent = P[b * 4 + 3];
    const d = [P[(W + b) * 4], P[(W + b) * 4 + 1], P[(W + b) * 4 + 2]], len = P[(W + b) * 4 + 3];
    const lv = P[(2 * W + b) * 4] | 0, ph = P[(2 * W + b) * 4 + 1];
    const flex = P[(2 * W + b) * 4 + 2], q = add(p, pv, -1), u = flex > 0 ? Math.min(1, Math.hypot(q[0], q[1], q[2]) / len) : 0;
    const amt = (WIND_LEAN[lv] * s * s + WIND_SWING[lv] * s * Math.sin(T * WIND_FREQ[lv] * (flex > 0 ? flex : 1) * (0.85 + 0.3 * ph) + ph * TAU - WHIP_LAG * u)) * g * (flex > 0 ? WHIP_GIVE * (WHIP_ROOT + (1 - WHIP_ROOT) * u) : 1);
    if (lv === 0) {
      // the trunk bends as a cane does: nothing at the foot, the most at the top
      const h = Math.max(0, p[2]) / len;
      p = [p[0] + wl[0] * amt * len * h * h, p[1] + wl[1] * amt * len * h * h, p[2]];
    } else {
      let k = cross(d, wl);
      if (Math.hypot(k[0], k[1], k[2]) < 0.15) k = cross([0, 0, 1], wl);
      k = norm(k);
      p = add(rotAxis(add(p, pv, -1), k, amt), pv);
    }
    b = parent | 0;
  }
  return p;
}

// ── THE WEEPING WILLOW (the pond's, windshield.js parkGeom case 1, and the wild ones) ───────────
// Its own recipe, after Salix babylonica and the golden willow: a short stout trunk with furrowed grey bark that
// forks low, a few heavy limbs that climb and spread, branches that arch over the top of a broad dome, and
// whips metres long that fall straight from those in separate tresses, most of them to about knee height. The leaves are
// lances strung down the whole of a whip, pale under, yellower at the growing end.
//
//   · THE BRANCHES ARE GROWN FROM THEIR ENDS. Their ends are laid evenly over the dome (a sunflower's spacing) and
//     each runs back to the limb nearest it, so the crown closes over with no bare spokes, whatever the die says.
//   · A TRESS IS A BRANCH'S WHIPS, and it's the bunch the comic line goes round. Its ink is pushed sideways from the
//     tress's own middle at that height, not from one point, so the line runs down the edges of the tress.
//   · A WHIP IS A RIBBON THAT TAKES THE LEAF'S TINT (leaf 1, phase -1: tinted, never twisted), as a willow's
//     shoots are yellow-green, not bark. Its flex (the pivot texture's third row, z) makes it hang like a chain: the wind
//     bends it more toward the tip and the swing runs down it (bendAt).
//   · BOTH LEVELS GROW THE SAME BRANCHES AND WHIPS off the same die, so a tree doesn't change shape as you near it.
export const WILLOW_VARIANT = TREE_VARIANTS + 1;
const WILLOW = { seed: 0x5a11c, H: 8.1, R: 4.5, fork: 1.55, trunk: 0.34, limbs: 5, ends: 42, whips: 12,
  leaves: [22000, 6600], len: [0.31, 0.6], wide: [0.16, 0.13], fill: [1900, 420] };
const W_BARK = [112 / 255, 100 / 255, 82 / 255], W_FURROW = [62 / 255, 54 / 255, 44 / 255];
function growWillow(lod = 0, K = WILLOW) {
  const rnd = die(K.seed), out = [], branches = [];
  const H = K.H, ZERO = [0, 0, 0];
  let leaves = 0;
  const vert = (p, col, leaf, stem, phase, rib, b, ink = ZERO) => {
    out.push(p[0], p[1], p[2], col[0], col[1], col[2], leaf, stem[0], stem[1], stem[2], phase, rib[0], rib[1], rib[2], b, ink[0], ink[1], ink[2]);
  };
  const branch = (p, d, len, parent, level, flex = 0, phase = rnd()) => { branches.push({ p, d: norm(d), len, parent, level, phase, flex }); return branches.length - 1; };
  const along = (pts, t) => {
    const f = Math.max(0, Math.min(1, t)) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f));
    return add(pts[i], add(pts[i + 1], pts[i], -1), f - i);
  };
  const lengthOf = (pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(...add(pts[i], pts[i - 1], -1)); return l; };
  // Wood: a tube whose sides are ridge and furrow by turns in the plain look, the ridges wandering as they climb.
  const tube = (pts, rad, sides, bi, o = {}) => woodTube(vert, pts, rad, sides, bi, { bark: BARK_OF[WILLOW_VARIANT], ...o,
    paint: (k, i) => { const c = (k & 1) ? W_FURROW : W_BARK, t = 0.9 + ((k * 7 + i * 3) % 5) * 0.05; return [c[0] * t, c[1] * t, c[2] * t]; } });
  // The dome: how far out it reaches toward `az`, lobed, and how high it stands at a share u of that.
  const l1 = rnd() * TAU, l2 = rnd() * TAU;
  const reach = (az) => K.R * (0.93 + 0.08 * Math.sin(2 * az + l1) + 0.06 * Math.sin(3 * az + l2));
  const dome = (u) => H * (0.5 + 0.47 * Math.sqrt(Math.max(0, 1 - u * u)));

  // ── THE TRUNK: stout, leaning, its roots spreading at the foot ──
  const la = rnd() * TAU, fork = [Math.cos(la) * 0.22, Math.sin(la) * 0.22, K.fork];
  const tz = lod ? [-TRUNK_SUNK, 0, 0.2, 0.6, K.fork, K.fork + 0.35] : [-TRUNK_SUNK, 0, 0.07, 0.17, 0.32, 0.56, 0.95, K.fork, K.fork + 0.35];
  const at = (z) => { const t = Math.max(0, z / K.fork); return [fork[0] * t * Math.sqrt(Math.min(1.2, t + 0.1)), fork[1] * t * Math.sqrt(Math.min(1.2, t + 0.1)), z]; };
  // waisted at about a metre and thick again where the limbs part
  const girth = (z) => K.trunk * (z > K.fork ? 0.72 : 1.1 - 0.14 * Math.sin(Math.max(0, z) / K.fork * Math.PI));
  const trunk = branch([0, 0, 0], [0, 0, 1], H, -1, 0);
  const foot = trunkShape(tz, K.trunk, 7, la * 1.9, 0.18, 0.95, 0.05), flute = (a, i) => foot(a, i) * (1 - 0.05 * (0.5 + 0.5 * Math.cos(9 * a + Math.sin(tz[i] * 2.1) * 1.4)));
  tube(tz.map(at), tz.map(girth), lod ? 10 : 20, trunk, { r: K.trunk, shape: flute, shade: trunkShade(K.fork) });

  // ── THE LIMBS: out of the fork, climbing and spreading, never straight; the last is the leader ──
  const limbs = [], a0 = rnd() * TAU;
  for (let i = 0; i < K.limbs; i++) {
    const lead = i === K.limbs - 1, az = a0 + i / (K.limbs - 1) * TAU + (rnd() - 0.5) * 0.5;
    const u = lead ? 0.1 : 0.4 + rnd() * 0.12, r = reach(az) * u, z = dome(u) * (lead ? 0.93 : 0.86 + rnd() * 0.05);
    const base = add(fork, [Math.cos(az) * 0.1, Math.sin(az) * 0.1, -0.12 + rnd() * 0.2]), end = [Math.cos(az) * r, Math.sin(az) * r, z];
    const kink = (rnd() - 0.5) * 0.5, sx = -Math.sin(az), sy = Math.cos(az), pts = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, o = Math.pow(t, 0.8), w = Math.sin(t * Math.PI * 1.6) * kink;   // out first, then up
      pts.push([base[0] + (end[0] - base[0]) * o + sx * w, base[1] + (end[1] - base[1]) * o + sy * w, base[2] + (end[2] - base[2]) * Math.pow(t, 1.06)]);
    }
    const len = lengthOf(pts), bi = branch(base, add(end, base, -1), len, trunk, 1), r0 = K.trunk * (lead ? 0.5 : 0.58);
    tube(pts, pts.map((_, k) => r0 * (1 - k / 6 * 0.78)), lod ? 5 : 10, bi, { r: r0, shade: (_, k) => [0.66, 0.86, 0.92, 0.9, 0.86, 0.8, 0.76][k] });
    limbs.push({ pts, bi, az, lead, r0 });
  }

  // ── THE BRANCHES, from their ends on the dome back to a limb, and the whips off each ──
  const whips = [], tresses = [];
  for (let i = 0; i < K.ends; i++) {
    const u = Math.min(0.97, Math.sqrt((i + 0.55) / K.ends)), az = i * 2.39996 + (rnd() - 0.5) * 0.35, R = reach(az) * u;
    const end = [Math.cos(az) * R, Math.sin(az) * R, dome(u) - 0.35 - rnd() * 0.6];
    let L = limbs[K.limbs - 1], best = 9;
    if (u > 0.3) for (const q of limbs) { if (q.lead) continue; const d = Math.abs(Math.atan2(Math.sin(q.az - az), Math.cos(q.az - az))); if (d < best) { best = d; L = q; } }
    const t0 = L.lead ? 0.6 + rnd() * 0.35 : 0.98 - Math.max(0, u - 0.35) * 0.75 - rnd() * 0.12;
    const base = along(L.pts, t0), h = [end[0] - base[0], end[1] - base[1]], hl = Math.hypot(h[0], h[1]);
    // it climbs above both its ends and turns over: the arch of the crown
    const top = [base[0] + h[0] * 0.55, base[1] + h[1] * 0.55, Math.max(base[2], end[2] + 0.5) + 0.3 + hl * 0.24], pts = [];
    for (let k = 0; k <= 5; k++) { const t = k / 5, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; pts.push([0, 1, 2].map((n) => base[n] * a + top[n] * b + end[n] * c)); }
    const len = lengthOf(pts), bi = branch(base, add(end, base, -1), len, L.bi, 2), r0 = L.r0 * 0.24;
    tube(lod ? [pts[0], pts[2], pts[5]] : pts, (lod ? [0, 2, 5] : [0, 1, 2, 3, 4, 5]).map((k) => r0 * (1 - k / 5 * 0.8)), lod ? 3 : 4, bi, { line: 0.4, shade: () => 0.8 });   // a thin line, or they'd show through the leaves as black bars
    const T = { bi, u, az, pts, len, tone: 0.84 + rnd() * 0.28, idx: [], phase: rnd() };
    tresses.push(T);
    // where this tress ends: the outer ones near the ground, a few of them caught up short
    const hem = u > 0.55 ? (rnd() < 0.18 ? 1.8 + rnd() * 0.8 : 0.55 + rnd() * 0.6) : 0;
    const n = K.whips + Math.floor(rnd() * 4) - 1, cap = 4, haz = hl > 0.3 ? Math.atan2(h[1], h[0]) : az;
    for (let j = 0; j < n + cap; j++) {
      // the last few are short ones off the top of the branch, which cover its back
      const short = j >= n, t = short ? 0.12 + (j - n + rnd()) / cap * 0.8 : 0.22 + 0.78 * Math.pow((j + rnd() * 0.8) / n, 0.8), b = along(pts, t);
      const wa = haz + (j & 1 ? 1 : -1) * (short ? 0.5 + rnd() * 1.4 : 0.15 + rnd() * 1.35), go = 0.18 + rnd() * 0.5, rise = short ? 0.28 + rnd() * 0.22 : 0.1 + rnd() * 0.2;
      const full = hem ? Math.max(1, b[2] - hem - rnd() * 0.45) : 2 + rnd() * 2.4;
      const drop = Math.min(b[2] - 0.5, short ? 0.9 + rnd() * 1.1 : rnd() < 0.25 ? full * (0.45 + rnd() * 0.35) : full);
      const wob = (rnd() - 0.5) * 0.16, ca = Math.cos(wa), sa = Math.sin(wa), wp = [];
      for (const s of [0, 0.05, 0.13, 0.28, 0.5, 0.75, 1]) {
        const o = go * (1 - Math.exp(-7 * s)), w = Math.sin(s * 5) * wob;
        wp.push([b[0] + ca * o - sa * w, b[1] + sa * o + ca * w, b[2] + rise * Math.sin(Math.min(1, s / 0.13) * Math.PI) - drop * Math.pow(s, 1.12)]);
      }
      const wl = lengthOf(wp);
      // a chain that long swings at about the root of g over its length; the whips of a tress go nearly together
      const wi = branch(b, [0, 0, -1], wl, bi, 3, 0.52 * Math.sqrt(2.4 / Math.max(1, wl)), (T.phase + rnd() * 0.14) % 1);
      whips.push({ pts: wp, bi: wi, w: wl, thick: short ? 1.7 : 1, T, tone: 0.84 + rnd() * 0.32, side: [-sa, ca, 0], spin: rnd() * TAU });
    }
  }

  // ── THE LEAVES ──
  // How lit a point of the crown is: its shell and its top in the light, its inside in its own shade.
  const shade = (p) => {
    const r = Math.hypot(p[0], p[1]), R = reach(Math.atan2(p[1], p[0])), o = Math.min(1, r / R), v = Math.min(1, p[2] / dome(Math.min(0.95, o)));
    const shell = Math.min(1, Math.max(0, (Math.max(o, v * v) - 0.45) / 0.45));
    return 0.5 + 0.72 * shell * shell * (3 - 2 * shell) + 0.3 * (p[2] / H - 0.4);
  };
  // and how far out a point stands from the middle of its own tress: its face in the light, its back and core not
  const lock = (p, T) => { const m = T.pts[4], c = Math.cos(T.az), s = Math.sin(T.az); return 0.74 + 0.36 * Math.min(1, Math.max(0, 0.45 + ((p[0] - m[0]) * c + (p[1] - m[1]) * s) / 0.9)); };
  // A leaf is the folded lance, or (flat) one triangle bowed to one side, pointed at both ends: the same area for half the vertices.
  const leaf = (at, rib, face, L, W, col, bi, T, ph, flat = false) => {
    const nrm = norm(add(face, rib, -dot(face, rib))), side = cross(rib, nrm);
    leaves++;
    if (flat) {
      for (const p of [at, add(add(at, rib, L * 0.38), side, W * (ph < 0.5 ? 1 : -1)), add(at, rib, L)]) { T.idx.push(out.length); vert(p, col, 1, at, ph, rib, bi); }
      return;
    }
    const mid = add(at, rib, L * 0.4), fold = W * 0.22;
    const tip = add(at, rib, L), pl = add(add(mid, side, W * 0.5), nrm, fold), pr = add(add(mid, side, -W * 0.5), nrm, fold);
    for (const p of [at, pl, tip, at, tip, pr]) { T.idx.push(out.length); vert(p, col, 1, at, ph, rib, bi); }
  };
  let wsum = 0; for (const w of whips) wsum += w.w * w.thick;
  const Ln = K.len[lod], Wd = K.wide[lod];
  for (const w of whips) {
    const T = w.T;
    // the whip itself, a ribbon across the way it hangs, tinted with the leaves and yellower
    if (!lod) for (let i = 0; i + 1 < w.pts.length; i++) {
      const a = w.pts[i], b = w.pts[i + 1], hw = 0.011 * (1 - i / 8), k = shade(a) * lock(a, w.T) * w.tone, col = [k * 1.2, k * 1.0, k * 0.72];
      const q = [add(a, w.side, hw), add(a, w.side, -hw), add(b, w.side, -hw * 0.85), add(b, w.side, hw * 0.85)];
      for (const m of [0, 1, 2, 0, 2, 3]) { T.idx.push(out.length); vert(q[m], col, 1, ZERO, -1, ZERO, w.bi); }
    }
    const n = Math.max(2, Math.round(K.leaves[lod] * w.w * w.thick / wsum));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.2 + rnd() * 0.6) / n, at = along(w.pts, t), tan = norm(add(along(w.pts, t + 0.04), along(w.pts, t - 0.04), -1));
      // round the whip in turn, each at a narrow angle off it and falling
      const L = Ln * (0.72 + rnd() * 0.5) * (t > 0.9 ? 0.75 : t < 0.12 ? 0.62 : 1), fall = norm(add(along(w.pts, t + L / w.w), at, t > 0.94 ? 0 : -1));   // where the whip is a leaf's length on
      const [fu, fw] = frame(tan), a = w.spin + i * 2.39996, rad = add(add([0, 0, 0], fu, Math.cos(a)), fw, Math.sin(a));
      const rib = norm(add(add(add(t > 0.94 ? tan : fall, rad, 0.26 + rnd() * 0.22), [0, 0, -1], t < 0.12 ? 0.8 : 0.35), [rnd() - 0.5, rnd() - 0.5, 0], 0.12));   // (short and falling at its root, or a branch's end is a tuft)
      const face = add(add(norm([at[0], at[1], 0.25 + Math.max(0, tan[2] + 0.6)]), rad, 0.55), [0, 0, 1], t < 0.14 ? 0.8 : 0.1);
      const k = shade(at) * lock(at, T) * w.tone * T.tone * (0.9 + rnd() * 0.2);
      // the growing end is yellower, one in six shows its pale underside, one in forty has turned
      const y = t * t * 0.8, f = rnd(), c = f < 0.16 ? [1.12, 1.12, 1.5] : f < 0.185 ? [1.45, 1.05, 0.55] : [1 + 0.2 * y, 1 + 0.07 * y, 1 - 0.2 * y];
      leaf(at, rib, face, L, L * Wd, [k * c[0], k * c[1], k * c[2]], w.bi, T, rnd(), lod > 0 || (i & 1) === 1);
    }
  }
  // and the shade behind the curtain: broad dark leaves under the arch of each branch, so the crown has a middle
  for (let i = 0; i < K.fill[lod]; i++) {
    const T = tresses[i % tresses.length], at = add(along(T.pts, 0.1 + rnd() * 0.85), [(rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7, -0.1 - rnd() * 0.9]), k = 0.42 + rnd() * 0.12;
    const L = Ln * (lod ? 1.5 + rnd() * 0.6 : 1.2 + rnd() * 0.5);
    leaf(at, norm([rnd() - 0.5, rnd() - 0.5, -1.3]), [at[0] + 0.01, at[1], 0.6], L, L * (lod ? 0.24 : 0.15), [k, k, k], T.bi, T, rnd(), true);
  }

  // ── EACH TRESS'S INK: sideways from its middle at that height, and down at its hem ──
  for (const T of tresses) {
    const zs = T.idx.map((o) => out[o + 2]), z0 = Math.min(...zs), z1 = Math.max(...zs), N = 6, mid = Array.from({ length: N }, () => [0, 0, 0]), slot = (z) => Math.min(N - 1, Math.floor((z - z0) / (z1 - z0 + 1e-6) * N));
    for (const o of T.idx) { const m = mid[slot(out[o + 2])]; m[0] += out[o]; m[1] += out[o + 1]; m[2]++; }
    for (const m of mid) if (m[2]) { m[0] /= m[2]; m[1] /= m[2]; }
    const away = T.idx.map((o) => { const m = mid[slot(out[o + 2])]; return Math.hypot(out[o] - m[0], out[o + 1] - m[1]); });
    const rim = Math.max(1e-3, away.slice().sort((a, b) => a - b)[Math.floor(away.length * 0.9)]);
    T.idx.forEach((o, i) => {
      const m = mid[slot(out[o + 2])], v = [(out[o] - m[0]) / rim, (out[o + 1] - m[1]) / rim, Math.max(0, (out[o + 2] - z1) / 0.5 + 1) * 0.9 - Math.max(0, (z0 - out[o + 2]) / 0.4 + 1) * 0.9];
      const d = Math.hypot(v[0], v[1], v[2]) || 1, t = Math.min(1, Math.max(0, (d - 0.4) / 0.6)), k = t * t * (3 - 2 * t) / d;
      out[o + 15] = v[0] * k; out[o + 16] = v[1] * k; out[o + 17] = v[2] * k;
    });
  }
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv: pivots(branches), branches: branches.length, height: H, leaves, crown: K.R, egg: crownEgg(out), bunches: tresses.length };
}
// The pivot texture: three rows of RGBA, a column a branch.
export function pivots(branches) {
  const W = branches.length, piv = new Float32Array(W * 3 * 4);
  branches.forEach((b, i) => {
    piv.set([b.p[0], b.p[1], b.p[2], b.parent], i * 4);
    piv.set([b.d[0], b.d[1], b.d[2], b.len], (W + i) * 4);
    piv.set([b.level, b.phase, b.flex || 0, 0], (2 * W + i) * 4);
  });
  return piv;
}

// ── THE DRY COUNTRY'S JUNIPER AND BUSH (windshield.js grownFloraGL) ─────────────────────────────
// One recipe for a plant whose stems part at the ground. A stump, stems that leave it in every direction, a branch from
// the nearest stem to each tuft, and the tufts laid over the whole of a lobed dome, so the leaf starts at about knee height on
// a juniper and at the ground on a bush, with sky showing between the tufts. The bush stands for every shrub the ecology
// has (creosote, sagebrush, saltbush, tamarisk): the plant's own colour and size do the rest.
//   · A TUFT IS A BUNCH, so the comic line goes round each. Its twigs are wood on the near level only; both levels
//     grow the same twigs off the same die, and the leaves come last, so a plant keeps its shape as you near it.
//   · H and R are its height and how far it reaches, lo the lowest leaf's height, all in metres. dead is how many bare limbs stand
//     out of the crown, which an old juniper always has.
export const JUNIPER_VARIANT = TREE_VARIANTS + 3, BUSH_VARIANT = TREE_VARIANTS + 4;
const JUNIPER = { seed: 0x7a91, H: 4.6, R: 1.85, lo: 0.45, butt: 0.19, buttH: 0.55, stems: 6, stem: 0.085, tufts: 30, tuft: 0.62, twigs: 6, lean: 0.13, dead: 2,
  leaves: [5000, 1250], size: [0.25, 0.5], wide: 0.42 };
const BUSH = { seed: 0x3d17, H: 1.3, R: 0.95, lo: 0.10, butt: 0.05, buttH: 0.09, stems: 10, stem: 0.016, tufts: 22, tuft: 0.34, twigs: 4, lean: 0.05, dead: 0,
  leaves: [1500, 400], size: [0.105, 0.18], wide: 0.5 };
function growScrub(lod, K) {
  const rnd = die(K.seed), out = [], branches = [], bunches = new Map(), H = K.H, ZERO = [0, 0, 0];
  let leaves = 0;
  const vert = (p, col, leaf, stem, phase, rib, b, ink = ZERO) => {
    out.push(p[0], p[1], p[2], col[0], col[1], col[2], leaf, stem[0], stem[1], stem[2], phase, rib[0], rib[1], rib[2], b, ink[0], ink[1], ink[2]);
  };
  const tube = (pts, rad, sides, bi, o = {}) => woodTube(vert, pts, rad, sides, bi, { bark: BARK_OF[K === JUNIPER ? JUNIPER_VARIANT : BUSH_VARIANT], paint: (k) => ((k & 1) ? BARK : BARK_DK), ...o });
  const branch = (p, d, len, parent, level) => { branches.push({ p, d: norm(d), len, parent, level, phase: rnd() }); return branches.length - 1; };
  const along = (pts, t) => {
    const f = Math.max(0, Math.min(1, t)) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f));
    return add(pts[i], add(pts[i + 1], pts[i], -1), f - i);
  };
  const lean = rnd() * TAU, off = (z) => [Math.cos(lean) * K.lean * z, Math.sin(lean) * K.lean * z];   // how far over the crown stands at a height
  const l1 = rnd() * TAU, l2 = rnd() * TAU;
  // how far the crown reaches toward az at a share f of the way from its lowest leaf to its top
  const reach = (az, f) => K.R * (0.9 + 0.13 * Math.sin(2 * az + l1 + f * 2.2) + 0.09 * Math.sin(3 * az + l2)) * Math.sqrt(Math.max(0, 1 - ((f - 0.36) / (f > 0.36 ? 0.66 : 0.52)) ** 2));

  // ── THE STUMP ──
  const zs = lod ? [-TRUNK_SUNK, 0, K.buttH * 0.4, K.buttH] : [-TRUNK_SUNK, 0, K.buttH * 0.12, K.buttH * 0.35, K.buttH * 0.7, K.buttH];
  const trunk = branch([0, 0, 0], [0, 0, 1], H, -1, 0);
  tube(zs.map((z) => [off(Math.max(0, z))[0], off(Math.max(0, z))[1], z]), zs.map((z) => K.butt * (1.05 - 0.3 * Math.max(0, z / K.buttH))), lod ? 6 : 12, trunk,
    { r: K.butt, paint: PLAIN(lod), tip: BARK_DK, shape: trunkShape(zs, K.butt, 4, lean * 2.1, 0.2, 0.9, 0.09), shade: (p) => 0.6 + 0.3 * Math.min(1, Math.max(0, p[2] / K.buttH)) });

  // ── THE STEMS: out of it every way, crooked, climbing ──
  const stems = [], a0 = rnd() * TAU;
  const stem = (az, f, far, r) => {
    const at = K.lo + (H - K.lo) * f, o = off(at), R = reach(az, f) * far, z0 = K.buttH * (0.35 + rnd() * 0.5);
    const base = [off(z0)[0] + Math.cos(az) * K.butt * 0.4, off(z0)[1] + Math.sin(az) * K.butt * 0.4, z0], end = [o[0] + Math.cos(az) * R, o[1] + Math.sin(az) * R, at];
    const kink = (rnd() - 0.5) * K.R * 0.35, pts = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, w = Math.sin(t * Math.PI * 1.5) * kink, u = Math.pow(t, 0.85);
      pts.push([base[0] + (end[0] - base[0]) * u - Math.sin(az) * w, base[1] + (end[1] - base[1]) * u + Math.cos(az) * w, base[2] + (end[2] - base[2]) * Math.pow(t, 1.1)]);
    }
    const len = Math.hypot(...add(end, base, -1)), bi = branch(base, add(end, base, -1), len, trunk, 1);
    tube(lod ? [pts[0], pts[2], pts[4]] : pts, (lod ? [0, 2, 4] : [0, 1, 2, 3, 4]).map((k) => r * (1.15 - k / 4 * 0.85)), lod ? 3 : 6, bi, { r, tip: BARK_DK, shade: (p) => 0.62 + 0.3 * Math.min(1, p[2] / H) });
    return { pts, bi, len, r };
  };
  for (let i = 0; i < K.stems; i++) {
    const f = i === K.stems - 1 ? 0.8 : 0.42 + rnd() * 0.32;
    stems.push(stem(a0 + i * 2.39996 + (rnd() - 0.5) * 0.4, f, i === K.stems - 1 ? 0.1 : 0.45 + rnd() * 0.25, K.stem * (0.8 + rnd() * 0.4)));
  }
  // the dead limbs: out through the crown's side, bare, with a prong or two
  for (let i = 0; i < K.dead; i++) {
    const s = stem(a0 + 1.2 + i * 2.6, 0.66 + rnd() * 0.2, 1.25, K.stem * 0.6), n = 2 + Math.floor(rnd() * 2);
    for (let j = 0; j < n; j++) {
      const p = along(s.pts, 0.68 + j * 0.13), d = norm([rnd() - 0.5, rnd() - 0.5, 0.3 + rnd() * 0.5]), l = 0.3 + rnd() * 0.35, b = branch(p, d, l, s.bi, 2);
      tube([p, add(p, d, l)], [s.r * 0.35, s.r * 0.12], 3, b);
    }
  }

  // ── THE TUFTS, over the whole dome, each on a branch from the stem nearest it ──
  const sites = [];
  for (let i = 0; i < K.tufts; i++) {
    const f = Math.min(1, Math.max(0, (i + 0.5) / K.tufts + (rnd() - 0.5) * 0.06)), az = i * 2.39996 + rnd() * 0.5, ball = K.tuft * (0.8 + rnd() * 0.4);
    const z = K.lo + ball * 0.55 + (H - K.lo - ball * 1.35) * f, o = off(z), R = Math.max(0, reach(az, f) - ball * 0.7) * (i % 5 === 4 ? 0.35 : 0.86 + rnd() * 0.14);
    const end = [o[0] + Math.cos(az) * R, o[1] + Math.sin(az) * R, z];
    let S = stems[0], at = 0.6, best = 1e9;
    for (const s of stems.slice(0, K.stems)) for (const t of [0.3, 0.5, 0.7, 0.9]) { const q = along(s.pts, t), d = Math.hypot(...add(end, q, -1)) + (q[2] > end[2] ? 0.3 * K.R : 0); if (d < best) { best = d; S = s; at = t; } }
    const base = along(S.pts, at), run = add(end, base, -1), len = Math.max(0.05, Math.hypot(...run)), bi = branch(base, run, len, S.bi, 2);
    const mid = add(add(base, run, 0.5), [0, 0, 1], len * 0.12);
    tube(lod ? [base, end] : [base, mid, end], lod ? [S.r * 0.4, S.r * 0.16] : [S.r * 0.45, S.r * 0.32, S.r * 0.16], 3, bi, { shade: () => 0.74 });
    const up = norm([end[0] - o[0], end[1] - o[1], ball * 1.1]), tone = 0.88 + rnd() * 0.24;
    for (let k = 0; k < K.twigs; k++) {
      const s = k * 2.39996 + rnd(), [u, w] = frame(up), sp = 0.35 + 1.15 * (k + 0.5) / K.twigs, d = norm(add(add(add([0, 0, 0], up, Math.cos(sp)), u, Math.sin(sp) * Math.cos(s)), w, Math.sin(sp) * Math.sin(s)));
      const p = add(end, up, -ball * 0.35), tl = ball * (0.95 + rnd() * 0.4), tip = add(p, d, tl), ti = branch(p, d, tl, bi, 3);
      if (!lod) tube([p, tip], [S.r * 0.15, S.r * 0.06], 3, ti, { shade: () => 0.85 });
      sites.push({ p, d, tl, ti, ball, tone, bunch: bi });
    }
  }

  // ── THE LEAVES: blades along each twig, standing off it, facing out and up ──
  const n = Math.max(2, Math.round(K.leaves[lod] / sites.length)), size = K.size[lod], mid = K.lo + (H - K.lo) * 0.4;
  for (const s of sites) {
    let mine = bunches.get(s.bunch);
    if (!mine) bunches.set(s.bunch, mine = []);
    const [fu, fw] = frame(s.d);
    for (let i = 0; i < n; i++) {
      const t = 0.12 + 0.88 * Math.sqrt(rnd()), a = rnd() * TAU, rad = add(add([0, 0, 0], fu, Math.cos(a)), fw, Math.sin(a));
      const at = add(add(s.p, s.d, s.tl * t), rad, s.ball * 0.24 * rnd()), o = off(at[2]);
      if (at[2] < K.lo * 0.5) at[2] = K.lo * 0.5 + rnd() * 0.04;
      const rel = [at[0] - o[0], at[1] - o[1], at[2] - mid], R = K.R, away = norm([rel[0], rel[1], rel[2] * 0.7 + R * 0.35]);
      const rib = norm(add(add(s.d, rad, 0.75), [0, 0, 1], 0.35 * rnd()));
      if (at[2] + rib[2] * size * 1.3 < 0.02) rib[2] = Math.abs(rib[2]);   // none into the ground
      let nrm = norm(add(away, [0, 0, 1], 0.7));
      nrm = norm(add(nrm, rib, -dot(nrm, rib)));
      const sd = cross(rib, nrm), L = size * (0.72 + rnd() * 0.56), W = L * K.wide, tipP = add(at, rib, L), m = add(at, rib, L * 0.45);
      const pl = add(add(m, sd, W * 0.5), nrm, W * 0.22), pr = add(add(m, sd, -W * 0.5), nrm, W * 0.22);
      const shell = Math.min(1, Math.hypot(rel[0] / R, rel[1] / R, rel[2] / (H * 0.52)));
      const tone = s.tone * (0.84 + rnd() * 0.3) * (0.48 + 0.52 * shell) * (0.9 + 0.2 * at[2] / H), ph = rnd(), old = rnd() < 0.05 ? [1.25, 0.98, 0.7] : [1, 1, 1];
      for (const p of [at, pl, tipP, at, tipP, pr]) { mine.push(out.length); vert(p, [tone * old[0], tone * old[1], tone * old[2]], 1, at, ph, rib, s.ti); }
      leaves++;
    }
  }
  inkBunches(out, bunches);
  const egg = crownEgg(out);
  // A BUSH IN FLOWER (a face's third material, gl/cactus-kit.js MAT.petal): small round flowers held clear of the leaves, in the
  // species' second colour. park-trees.js draws none on a bush whose species has none, so the sagebrush keeps its look.
  if (K === BUSH) for (let i = 0; i < (lod ? 21 : 54); i++) {
    const s = sites[Math.floor((i + 0.5) / (lod ? 21 : 54) * sites.length)], d = norm(add(add(s.d, [0, 0, 1], 0.7), [rnd() - 0.5, rnd() - 0.5, 0], 0.9)), c = add(s.p, d, s.tl * 1.12 + rnd() * 0.07), [u, w] = frame(d), r = lod ? 0.074 : 0.044, m = lod ? 3 : 5;
    for (let j = 0; j < m; j++) {
      const a = j / m * TAU, e = norm(add(add(add([0, 0, 0], u, Math.cos(a)), w, Math.sin(a)), d, 0.35)), sd = cross(d, e), h = r * 0.55, k = 0.9 + (j & 1) * 0.14;
      for (const p of [c, add(add(c, e, r * 0.6), sd, h), add(c, e, r), c, add(c, e, r), add(add(c, e, r * 0.6), sd, -h)]) vert(p, [k, k, k], 3, c, -1, [0, 0, 0], s.ti);
    }
  }
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv: pivots(branches), branches: branches.length, height: H, leaves, crown: K.R, egg, bunches: bunches.size };
}

// ── THE CITY'S FIR (the holiday tree, windshield.js parkGeom fx 2) ──────────────────────────────
// A conifer on the same vertex and the same pivots as the broadleaf, so the one shader bends it and
// inks it: a tapering trunk, whorls of boughs that droop and turn up at the tip, flat sprays of
// branchlets either side of each bough, and needles on those. Each bough is a bunch, so the comic line
// outlines a tier at a time. Both levels grow the SAME branches (the far one only has fewer, bigger
// needles and thinner wood), so `bulbs` (where the lights hang, and the bough each hangs on) bend the
// same at either level. A bulb hangs clear of the needles by FIR_BULB_CLEAR, or the sprite's soft band
// (gl/sprites.js) fades it out against them.
export const FIR_VARIANT = TREE_VARIANTS;
export const FIR_H = 15;
const FIR_BULB_CLEAR = 0.55;
// What a conifer is, in numbers: its die, height, the trunk's radius at the foot, how many whorls and the height of the
// lowest, how far the top one is under the tip, the cone's radius at height fraction u, needles near and far and their
// length, and whether the far one keeps its branchlets' wood (the city's fir does, for its bulbs).
const CITY_FIR = { seed: 0xf1e5, H: FIR_H, trunk: 0.42, WH: 13, z0: 1.5, top: 0.9, coneR: (u) => 4.4 * Math.pow(1 - u, 0.92) + 0.2,
  needles: [13000, 3600], size: [0.48, 0.85], farTwigs: true, bough: 1 };
// THE WOODLAND CONIFER (windshield.js grownTreesGL): the fir at a forest tree's size and a third of its needles, its lowest
// whorl over head height so a walker sees between the trunks.
export const CONIFER_VARIANT = TREE_VARIANTS + 2;
const CONIFER = { seed: 0x3c0f, H: 8.2, trunk: 0.2, WH: 10, z0: 1.7, top: 0.6, coneR: (u) => 2.5 * Math.pow(1 - u, 0.9) + 0.12,
  needles: [6000, 1350], size: [0.44, 0.9], farTwigs: false, bough: 0.6 };
// How many meshes there are at each level: the broadleaves, then the holiday fir, the pond's willow, the conifer, the
// juniper and the bush.
export const TREE_MESHES = TREE_VARIANTS + 5;
// `bare` grows the branches and the bulbs and no needles (the same die, as needles come last): windshield.js
// keeps that to bend the bulbs on the CPU.
export function growFir(lod = 0, bare = false, K = CITY_FIR) {
  const rnd = die(K.seed);
  const H = K.H, out = [], branches = [];
  let leaves = 0;
  const ZERO = [0, 0, 0];
  const vert = (p, col, leaf, stem, phase, rib, b, ink = ZERO) => {
    out.push(p[0], p[1], p[2], col[0], col[1], col[2], leaf, stem[0], stem[1], stem[2], phase, rib[0], rib[1], rib[2], b, ink[0], ink[1], ink[2]);
  };
  const tube = (pts, rad, sides, bi, o = {}) => woodTube(vert, pts, rad, sides, bi, { bark: BARK_OF[K === CONIFER ? CONIFER_VARIANT : FIR_VARIANT], paint: (k) => ((k & 1) ? BARK : BARK_DK), ...o });
  const branch = (p, d, len, parent, level) => { branches.push({ p, d: norm(d), len, parent, level, phase: rnd() }); return branches.length - 1; };
  const along = (pts, t) => {
    const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), r = f - i;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * r, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * r, pts[i][2] + (pts[i + 1][2] - pts[i][2]) * r];
  };

  // ── THE TRUNK: straight, to the top, where the star goes ──
  const g = K.trunk / 0.2, zs = (lod ? [-TRUNK_SUNK, 0, 0.14 * g, 0.5 * g] : [-TRUNK_SUNK, 0, 0.05 * g, 0.12 * g, 0.24 * g, 0.5 * g]);
  for (let i = 1; i <= 8; i += lod ? 2 : 1) if (H * i / 8 > zs[zs.length - 1] + 0.15) zs.push(H * i / 8);
  if (zs[zs.length - 1] < H) zs.push(H);
  const trunk = branch([0, 0, 0], [0, 0, 1], H, -1, 0);
  tube(zs.map((z) => [0, 0, z]), zs.map((z) => K.trunk * (1 - Math.max(0, z / H) * 0.9)), lod ? 8 : 14, trunk, { r: K.trunk, paint: PLAIN(lod), shape: trunkShape(zs, K.trunk, 5, 1.7 + H, 0.12, 0.62, 0.025), shade: trunkShade(K.z0) });

  // ── THE WHORLS ──
  // The cone's radius at height fraction u; the lowest whorl a little above the fence's top.
  const coneR = K.coneR;
  const WH = K.WH, z0 = K.z0, z1 = H - K.top;
  const sprays = [];   // { pts, bi, w, bunch, out }
  const bulbs = [];    // { p, b, ux, uy }
  let az0 = rnd() * TAU;
  for (let i = 0; i < WH; i++) {
    const u0 = i / (WH - 1), z = z0 + (z1 - z0) * Math.pow(u0, 0.95), u = z / H;
    const n = Math.max(4, Math.round(8 - u * 4.5));
    az0 += 0.5 + rnd() * 0.4;
    for (let j = 0; j < n; j++) {
      const az = az0 + j / n * TAU + (rnd() - 0.5) * 0.35;
      const h = [Math.cos(az), Math.sin(az), 0];
      const len = coneR(u) * (0.92 + rnd() * 0.14);
      // a low bough leaves the trunk level and droops, a high one climbs; every tip turns up
      const el = -0.12 + u * 0.55 + (rnd() - 0.5) * 0.08;
      const d = norm([h[0] * Math.cos(el), h[1] * Math.cos(el), Math.sin(el)]);
      const segs = lod ? 3 : 4, pts = [[0, 0, z]];
      let dir = d, at = pts[0];
      for (let s = 0; s < segs; s++) {
        const t = (s + 1) / segs;
        dir = norm(add(dir, [0, 0, t < 0.6 ? -0.16 * (1 - u) : 0.22], 1 / segs * 2));
        at = add(at, dir, len / segs); pts.push(at);
      }
      const bi = branch(pts[0], d, len, trunk, 1);
      const br = (0.07 + 0.05 * (1 - u)) * K.bough;
      tube(pts, pts.map((_, k) => br * (1 - k / pts.length * 0.8)), lod ? 3 : 5, bi, { shade: (_, k) => 0.62 + 0.3 * k / segs });
      // the needles along the bough's own outer part
      sprays.push({ pts: [along(pts, 0.3), pts[pts.length - 1]], bi, w: len * 0.7, bunch: bi, out: h });
      // branchlets in pairs either side, flat, sweeping forward; shorter toward the tip
      const side = [-h[1], h[0], 0];
      const np = Math.max(2, Math.round(len / 0.55));
      for (let k = 0; k < np; k++) {
        const t = 0.18 + (k + 0.5) / np * 0.78;
        const base = along(pts, t);
        for (const sg of [-1, 1]) {
          const bl = (0.25 + 0.55 * (1 - t)) * Math.min(1.6, 0.5 + len * 0.28) * (0.85 + rnd() * 0.3);
          const dd = norm(add(add(h, side, sg * (1.1 + rnd() * 0.3)), [0, 0, -0.12 + rnd() * 0.14]));
          const tip = add(add(base, dd, bl), [0, 0, -0.05 * bl]);
          const ci = branch(base, dd, bl, bi, 2);
          if (!lod || K.farTwigs) tube([base, tip], [br * 0.35, br * 0.12], 3, ci, { shade: () => 0.85 });
          sprays.push({ pts: [base, tip], bi: ci, w: bl, bunch: bi, out: h });
        }
      }
      // the lights: one off the tip of every bough, and one half way along the longer ones
      const tip = pts[pts.length - 1];
      const hang = (p) => add(add(p, h, FIR_BULB_CLEAR * 0.7), [0, 0, -FIR_BULB_CLEAR * 0.7]);
      bulbs.push({ p: hang(tip), b: bi, ux: side[0], uy: side[1] });
      if (len > 2.2) {
        const m = along(pts, 0.55);
        bulbs.push({ p: add(add(m, h, 0.1), [0, 0, -FIR_BULB_CLEAR - 0.05]), b: bi, ux: side[0], uy: side[1] });
      }
    }
  }

  // ── NEEDLES ──
  // Slim blades in a flattened bottle-brush round each spray, pointing forward along it and a little
  // up, darker toward the trunk. The far level grows a quarter as many at twice the length.
  const NEEDLES = bare ? 0 : K.needles[lod ? 1 : 0];
  let wsum = 0;
  for (const s of sprays) wsum += s.w;
  const size = K.size[lod ? 1 : 0];
  const bunches = new Map();
  for (const s of sprays) {
    let mine = bunches.get(s.bunch);
    if (!mine) bunches.set(s.bunch, mine = []);
    const n = bare ? 0 : Math.max(2, Math.round(NEEDLES * s.w / wsum));
    const fwd = norm(add(s.pts[1], s.pts[0], -1));
    const [fu, fw] = frame(fwd);
    for (let i = 0; i < n; i++) {
      const t = 0.05 + 0.95 * rnd();
      const at = along(s.pts, t);
      const a = rnd() * TAU, flat = 0.45;
      const radial = norm(add(add([0, 0, 0], fu, Math.cos(a)), fw, Math.sin(a) * flat));
      const stem = add(at, radial, 0.02);
      const rib = norm(add(add(fwd, radial, 0.9), [0, 0, 0.25 + rnd() * 0.2]));
      let nrm = norm(add([0, 0, 1], s.out, 0.6));
      nrm = norm(add(nrm, rib, -dot(nrm, rib)));
      const sd = cross(rib, nrm);
      const L = size * (0.75 + rnd() * 0.5), W = L * 0.34;
      const tipP = add(stem, rib, L), mid = add(stem, rib, L * 0.45);
      const pl = add(add(mid, sd, W * 0.5), nrm, W * 0.2), pr = add(add(mid, sd, -W * 0.5), nrm, W * 0.2);
      const rr = Math.min(1, Math.hypot(at[0], at[1]) / (coneR(at[2] / H) + 0.01));
      const tone = (0.8 + rnd() * 0.32) * (0.5 + 0.5 * rr) * (0.92 + 0.12 * (at[2] / H));
      const ph = rnd();
      for (const p of [stem, pl, tipP, stem, tipP, pr]) { mine.push(out.length); vert(p, [tone, tone, tone], 1, stem, ph, rib, s.bi); }
      leaves++;
    }
  }
  inkBunches(out, bunches);
  const W = branches.length, piv = new Float32Array(W * 3 * 4);
  branches.forEach((b, i) => {
    piv.set([b.p[0], b.p[1], b.p[2], b.parent], i * 4);
    piv.set([b.d[0], b.d[1], b.d[2], b.len], (W + i) * 4);
    piv.set([b.level, b.phase, 0, 0], (2 * W + i) * 4);
  });
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv, branches: W, height: H, leaves, crown: coneR(0), egg: crownEgg(out, 0.86), bunches: bunches.size, bulbs };
}
