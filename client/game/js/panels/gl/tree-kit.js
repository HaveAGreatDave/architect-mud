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
function crownOf(rnd, sc) {
  const fork = (1.9 + rnd() * 0.5) * sc;
  const H = (5.0 + rnd() * 0.8) * sc;
  const R = (2.5 + rnd() * 0.5) * sc;
  const c = [0, 0, fork + (H - fork) * 0.48];
  const hz = (H - fork) * 0.56;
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
  const rnd = die(0x51ab + variant * 7919);
  const C = crownOf(rnd, 1);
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
    const el = 0.2 + rnd() * 0.35 + (t - 0.5) * 1.4;   // radians above the horizontal; the low boughs spread, the high ones climb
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
  let b = D[o + 14] | 0;
  for (let i = 0; i < TREE_DEPTH && b >= 0; i++) {
    const pv = [P[b * 4], P[b * 4 + 1], P[b * 4 + 2]], parent = P[b * 4 + 3];
    const d = [P[(W + b) * 4], P[(W + b) * 4 + 1], P[(W + b) * 4 + 2]], len = P[(W + b) * 4 + 3];
    const lv = P[(2 * W + b) * 4] | 0, ph = P[(2 * W + b) * 4 + 1];
    const amt = (WIND_LEAN[lv] * s * s + WIND_SWING[lv] * s * Math.sin(T * WIND_FREQ[lv] * (0.85 + 0.3 * ph) + ph * TAU)) * g;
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
