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
function die(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Two directions square to `d`.
function frame(d) {
  const ref = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = norm(cross(d, ref));
  return [u, cross(d, u)];
}
// Rotate `v` about the unit axis `k` by `a` (Rodrigues).
export function rotAxis(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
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
  const rnd = die(0x51ab + variant * 7919);
  const C = crownOf(rnd, 1, variant);
  const out = [];
  const branches = [];   // { p, d, len, parent, level, phase }
  let leaves = 0;

  const vert = (p, col, leaf, stem, phase, rib, b, ink = ZERO) => {
    out.push(p[0], p[1], p[2], col[0], col[1], col[2], leaf, stem[0], stem[1], stem[2], phase, rib[0], rib[1], rib[2], b, ink[0], ink[1], ink[2]);
  };
  const ZERO = [0, 0, 0];
  // a corner of wood is { p, n }: where it is and its radius out from the branch
  const tri = (a, b, c, col, bi) => { for (const q of [a, b, c]) vert(q.p, col, 0, ZERO, -1, ZERO, bi, q.n); };

  // A branch as a tapered tube along a polyline of points with radii. Flat-shaded in the shader, so
  // each quad is two triangles of its own.
  const tube = (pts, rad, sides, bi, colA = BARK, colB = BARK_DK) => {
    let prevRing = null;
    for (let i = 0; i < pts.length; i++) {
      const d = norm(i + 1 < pts.length ? add(pts[i + 1], pts[i], -1) : add(pts[i], pts[i - 1], -1));
      const [u, w] = frame(d);
      const ring = [];
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU;
        const n = add(add([0, 0, 0], u, Math.cos(a)), w, Math.sin(a));
        ring.push({ p: add(pts[i], n, rad[i]), n });
      }
      if (prevRing) for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides, col = (k & 1) ? colA : colB;
        tri(prevRing[k], prevRing[k1], ring[k1], col, bi);
        tri(prevRing[k], ring[k1], ring[k], col, bi);
      }
      prevRing = ring;
    }
    // close the tip to a point so a thin branch doesn't end in an open pipe
    const tip = pts[pts.length - 1], back = norm(add(tip, pts[pts.length - 2], -1));
    const end = add(tip, back, rad[rad.length - 1] * 1.5);
    const E = { p: end, n: back };
    for (let k = 0; k < sides; k++) tri(prevRing[k], prevRing[(k + 1) % sides], E, BARK_DK, bi);
  };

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
  const trad = tpts.map((_, i) => { const t = i / 6; return i === 0 ? r0 * 1.55 : r0 * (1 - t * 0.78); });
  // the flare: a ring a hand above the ground pulled in from the foot's
  tpts.splice(1, 0, [top[0] * 0.02, top[1] * 0.02, 0.18]); trad.splice(1, 0, r0 * 1.12);
  const trunk = branch([0, 0, 0], [0, 0, 1], C.H, -1, 0);
  tube(tpts, trad, lod ? 6 : 8, trunk);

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
    tube(pts, pts.map((_, k) => br * (1 - k / pts.length * 0.75)), lod ? 4 : 6, bi);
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
      tube(pts, [br, br * 0.7, br * 0.35], lod ? 3 : 4, bi);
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

  // ── THE PIVOT TEXTURE: three rows of RGBA, a column a branch ──
  const W = branches.length;
  const piv = new Float32Array(W * 3 * 4);
  branches.forEach((b, i) => {
    piv.set([b.p[0], b.p[1], b.p[2], b.parent], i * 4);
    piv.set([b.d[0], b.d[1], b.d[2], b.len], (W + i) * 4);
    piv.set([b.level, b.phase, 0, 0], (2 * W + i) * 4);
  });
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv, branches: W, height: C.H, leaves, crown: C.R, bunches: bunches.size };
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
  // Wood: a tube whose sides are ridge and furrow by turns, `deep` the furrow's depth as a share of the radius.
  const tube = (pts, rad, sides, bi, deep = 0, line = 1) => {
    let prev = null;
    pts.forEach((c, i) => {
      const d = norm(i + 1 < pts.length ? add(pts[i + 1], c, -1) : add(c, pts[i - 1], -1));
      const [u, w] = frame(d), ring = [];
      for (let k = 0; k < sides; k++) {
        // the ridges wander round the trunk as they climb
        const a = (k + (deep ? Math.sin(i * 1.7 + k) * 0.18 : 0)) / sides * TAU, n = add(add([0, 0, 0], u, Math.cos(a)), w, Math.sin(a));
        const r = rad[i] * (1 - ((k & 1) ? deep : 0));
        ring.push({ p: add(c, n, r), n: [n[0] * line, n[1] * line, n[2] * line] });
      }
      if (prev) for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides, col = (k & 1) ? W_FURROW : W_BARK, t = 0.9 + ((k * 7 + i * 3) % 5) * 0.05, cc = [col[0] * t, col[1] * t, col[2] * t];
        for (const q of [prev[k], prev[k1], ring[k1], prev[k], ring[k1], ring[k]]) vert(q.p, cc, 0, ZERO, -1, ZERO, bi, q.n);
      }
      prev = ring;
    });
  };
  // The dome: how far out it reaches toward `az`, lobed, and how high it stands at a share u of that.
  const l1 = rnd() * TAU, l2 = rnd() * TAU;
  const reach = (az) => K.R * (0.93 + 0.08 * Math.sin(2 * az + l1) + 0.06 * Math.sin(3 * az + l2));
  const dome = (u) => H * (0.5 + 0.47 * Math.sqrt(Math.max(0, 1 - u * u)));

  // ── THE TRUNK: stout, leaning, its roots spreading at the foot ──
  const la = rnd() * TAU, fork = [Math.cos(la) * 0.22, Math.sin(la) * 0.22, K.fork];
  const tp = [[0, 0, 0], [0.01, 0, 0.14], [fork[0] * 0.2, fork[1] * 0.2, 0.42], [fork[0] * 0.55, fork[1] * 0.55, 0.95], fork, [fork[0] * 1.15, fork[1] * 1.15, K.fork + 0.35]];
  const trunk = branch([0, 0, 0], [0, 0, 1], H, -1, 0);
  tube(tp, [1.75, 1.3, 1.06, 0.98, 1.06, 0.7].map((k) => k * K.trunk), lod ? 8 : 18, trunk, lod ? 0.1 : 0.13);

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
    tube(pts, pts.map((_, k) => r0 * (1 - k / 6 * 0.78)), lod ? 5 : 8, bi, 0.1);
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
    tube(lod ? [pts[0], pts[2], pts[5]] : pts, (lod ? [0, 2, 5] : [0, 1, 2, 3, 4, 5]).map((k) => r0 * (1 - k / 5 * 0.8)), lod ? 3 : 4, bi, 0, 0.4);   // a thin line, or they'd show through the leaves as black bars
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
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv: pivots(branches), branches: branches.length, height: H, leaves, crown: K.R, bunches: tresses.length };
}
// The pivot texture: three rows of RGBA, a column a branch.
function pivots(branches) {
  const W = branches.length, piv = new Float32Array(W * 3 * 4);
  branches.forEach((b, i) => {
    piv.set([b.p[0], b.p[1], b.p[2], b.parent], i * 4);
    piv.set([b.d[0], b.d[1], b.d[2], b.len], (W + i) * 4);
    piv.set([b.level, b.phase, b.flex || 0, 0], (2 * W + i) * 4);
  });
  return piv;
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
// How many meshes there are at each level: the broadleaves, then the holiday fir, the pond's willow and the conifer.
export const TREE_MESHES = TREE_VARIANTS + 3;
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
  const tri = (a, b, c, col, bi) => { for (const q of [a, b, c]) vert(q.p, col, 0, ZERO, -1, ZERO, bi, q.n); };
  const tube = (pts, rad, sides, bi) => {
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const d = norm(i + 1 < pts.length ? add(pts[i + 1], pts[i], -1) : add(pts[i], pts[i - 1], -1));
      const [u, w] = frame(d), ring = [];
      for (let k = 0; k < sides; k++) { const a = k / sides * TAU, n = add(add([0, 0, 0], u, Math.cos(a)), w, Math.sin(a)); ring.push({ p: add(pts[i], n, rad[i]), n }); }
      if (prev) for (let k = 0; k < sides; k++) {
        const k1 = (k + 1) % sides, col = (k & 1) ? BARK : BARK_DK;
        tri(prev[k], prev[k1], ring[k1], col, bi); tri(prev[k], ring[k1], ring[k], col, bi);
      }
      prev = ring;
    }
  };
  const branch = (p, d, len, parent, level) => { branches.push({ p, d: norm(d), len, parent, level, phase: rnd() }); return branches.length - 1; };
  const along = (pts, t) => {
    const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), r = f - i;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * r, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * r, pts[i][2] + (pts[i + 1][2] - pts[i][2]) * r];
  };

  // ── THE TRUNK: straight, to the top, where the star goes ──
  const tpts = [], trad = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; tpts.push([0, 0, H * t]); trad.push(K.trunk * (1 - t * 0.9) + (i === 0 ? K.trunk * 2 / 7 : 0)); }
  const trunk = branch([0, 0, 0], [0, 0, 1], H, -1, 0);
  tube(tpts, trad, lod ? 6 : 9, trunk);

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
      tube(pts, pts.map((_, k) => br * (1 - k / pts.length * 0.8)), lod ? 3 : 5, bi);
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
          if (!lod || K.farTwigs) tube([base, tip], [br * 0.35, br * 0.12], 3, ci);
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
  const W = branches.length, piv = new Float32Array(W * 3 * 4);
  branches.forEach((b, i) => {
    piv.set([b.p[0], b.p[1], b.p[2], b.parent], i * 4);
    piv.set([b.d[0], b.d[1], b.d[2], b.len], (W + i) * 4);
    piv.set([b.level, b.phase, 0, 0], (2 * W + i) * 4);
  });
  return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv, branches: W, height: H, leaves, crown: coneR(0), bunches: bunches.size, bulbs };
}
