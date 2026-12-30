// GLASS · THE DESERT'S PLANTS, GROWN: cacti rib by rib and spine by spine, agave, yucca, Joshua trees, ocotillo.
//
// docs/proposals/desert-plants.md is the plan. gl/park-trees.js draws these on the same layer as the trees (the same
// vertex, the same pivots, the same ink and snow), and windshield.js grownFloraGL sends a record for each one near the eye
// (r.mesh, a DESERT_BASE + kind). What a plant is comes from content/map/flora.json; this file knows only growth forms.
//
//   · THE VERTEX is tree-kit.js's 18 floats. What a face is made of is its seventh, MAT below: a tree has only wood (0) and
//     leaf (1). A SKIN vertex carries its pattern where wood carries its bark: in the stalk's place how many ribs round and
//     how many spine cushions up it is, and how much light gets to it; in the midrib's how deep its grooves read, how big
//     its cushions are and how far their spines reach, in ribs. Its ink vector is its surface's normal, as wood's is.
//   · A SPINE is one thin triangle. In the stalk's place it carries its own root, and in the midrib's how far off it is gone,
//     metres: the shader draws it in to its root with distance, or a thousand needles a tenth of a pixel wide would sparkle.
//   · THREE LEVELS. 0 is the full plant and 1 the coarse one, as a tree has. 2 is a few hundred triangles, and it's what the
//     far card is painted from (paintDesert) and what the plant casts (desertShade), so all three are the same plant.
//     ⚠ SO THE SHAPE'S DIE AND THE DETAIL'S ARE APART. rnd draws the plant's build and is drawn from alike at every level; fine
//     draws needles and blades. A rnd() inside an if (lod) would change the plant as you walk up to it.
//   · SIZES are metres at a species' scale 1 (glass/flora-draw.js FLORA_FORM_H).
//
// ⚠ PURE: no DOM, no GL, no clock, seeded. The gate (scripts/shapes/desert-plants.mjs) grows them all in Node.
// ⚠ NO BACKTICKS IN COMMENTS HERE: client:smoke parses this as a module.
import { TREE_STRIDE, TREE_MESHES, die, norm, cross, add, dot, frame, inkBunches, pivots } from './tree-kit.js';

const TAU = Math.PI * 2, GOLD = 2.39996, ZERO = [0, 0, 0], UP = [0, 0, 1];
// What a face is made of. L: takes the plant's colour. A: takes its accent (flowers, fruit, a Joshua tree's bark).
export const MAT = { wood: 0, leaf: 1, skin: 2, petal: 3, spine: 4, skinA: 5, spineL: 6 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const len3 = (v) => Math.hypot(v[0], v[1], v[2]);
const lerp3 = mix3;
// The plant's green pulled toward another colour: what to multiply its own by. Written against a mid cactus green.
const CORK = [1.62, 1.02, 1.22], STRAW = [0.80, 0.70, 0.48], WHITE = [1, 1, 1];

// ── THE BENCH every plant is made on ────────────────────────────────────────────────────────────
function bench(seed, lod) {
  const rnd = die(seed), fine = die((seed ^ 0x9e3779b9) >>> 0), out = [], branches = [], bunches = new Map();
  let leaves = 0;
  const vert = (p, col, mat, stem, phase, rib, b, ink = ZERO) => {
    out.push(p[0], p[1], p[2], col[0], col[1], col[2], mat, stem[0], stem[1], stem[2], phase, rib[0], rib[1], rib[2], b, ink[0], ink[1], ink[2]);
  };
  // ⚠ A CACTUS DOESN'T SWAY. Branch 0 is the trunk, whose bend goes with the square of the height over its length, so a long
  // one stands still. What moves in the wind (a cane, a flower stalk, a tuft) gets a branch of its own.
  const branch = (p, d, len, parent = 0, level = 1, flex = 0) => { branches.push({ p, d: norm(d), len, parent, level, phase: rnd(), flex }); return branches.length - 1; };
  branch(ZERO, UP, 90, -1, 0);

  // A skin along the points pts with the radii rad. o: ribs, per (corners a rib, so 4 is crest, flank, valley, flank) or
  // sides, depth (how far in a valley is, a share of the radius), space (metres from one cushion to the next), groove, dot,
  // star, mat, bi, col(p, i, k), ao(p, i), line. Returns what bristle needs to stand needles on it.
  function skin(pts, rad, o) {
    const sides = o.sides || Math.max(3, Math.round(o.ribs * o.per)), n = pts.length, last = n - 1, bi = o.bi || 0;
    const mat = o.mat == null ? MAT.skin : o.mat, pat = [o.groove || 0, o.dot || 0, o.star || 0], line = o.line == null ? 1 : o.line;
    const geo = !o.sides && o.depth > 0, dip = (k) => (geo ? 0.5 - 0.5 * Math.cos(TAU * k / o.per) : 0);
    const P = [], D = [], V = [];
    let u = null, run = 0;
    for (let i = 0; i < n; i++) {
      const d = norm(i < last ? (i ? add(pts[i + 1], pts[i - 1], -1) : add(pts[1], pts[0], -1)) : add(pts[i], pts[i - 1], -1));
      if (u) { const was = D[i - 1]; u = norm(add(u, add(was, d, 1), -dot(u, d) / Math.max(1e-3, 1 + dot(was, d)))); } else u = frame(d)[0];
      const w = cross(d, u), ring = [];
      if (i) run += len3(add(pts[i], pts[i - 1], -1));
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU, r = rad[i] * (1 - (o.depth || 0) * dip(k));
        ring.push(add(add(pts[i], u, Math.cos(a) * r), w, Math.sin(a) * r));
      }
      P.push(ring); D.push(d); V.push(run / (o.space || 0.08));
    }
    const N = P.map((ring, i) => ring.map((p, k) => {
      const v = cross(add(ring[(k + 1) % sides], ring[(k + sides - 1) % sides], -1), add(P[Math.min(last, i + 1)][k], P[Math.max(0, i - 1)][k], -1));
      if (len3(v) < 1e-9) return i > last / 2 ? D[i] : [-D[i][0], -D[i][1], -D[i][2]];
      const m = norm(v);
      return dot(m, add(p, pts[i], -1)) < 0 && dot(m, D[i]) < 0.5 ? [-m[0], -m[1], -m[2]] : m;
    }));
    const put = (i, k) => {
      const j = k % sides, p = P[i][j];
      vert(p, o.col ? o.col(p, i, geo ? dip(j) : 0) : WHITE, mat, [k / sides * (o.ribs || sides), V[i], o.ao ? o.ao(p, i) : 1], -1, pat, bi, [N[i][j][0] * line, N[i][j][1] * line, N[i][j][2] * line]);
    };
    for (let i = 1; i < n; i++) for (let k = 0; k < sides; k++) {
      put(i - 1, k); put(i - 1, k + 1); put(i, k + 1);
      if (rad[i] > 1e-4) { put(i - 1, k); put(i, k + 1); put(i, k); }
    }
    return { P, N, D, V, sides, per: geo ? o.per : sides / (o.ribs || sides), ribs: o.ribs || sides, bi };
  }
  // The points and radii of a column closed over with a dome.
  const domed = (pts, rad, steps = 3) => {
    const p = pts.slice(), r = rad.slice(), end = pts[pts.length - 1], R = rad[rad.length - 1], d = norm(add(end, pts[pts.length - 2], -1));
    for (let i = 1; i <= steps; i++) { const a = i / steps * Math.PI / 2; p.push(add(end, d, Math.sin(a) * R * 0.92)); r.push(i === steps ? 0 : Math.cos(a) * R); }
    return [p, r];
  };
  // A needle: one thin triangle from p along d, gone gone metres off (0 for never).
  const needle = (p, d, l, w, col, bi = 0, gone = 14, mat = MAT.spine) => {
    const s = norm(cross(d, Math.abs(d[2]) < 0.8 ? UP : [1, 0, 0])), tip = add(p, d, l), rib = [gone, 0, 0];
    vert(add(p, s, -w / 2), col, mat, p, -1, rib, bi); vert(add(p, s, w / 2), col, mat, p, -1, rib, bi); vert(tip, col, mat, p, -1, rib, bi);
  };
  // Needles on every cushion of a skin: n of them each, len long, spread how far off the surface's normal they lean. first
  // stands one straight out, longer. from and to are heights: a needle over your head is never seen.
  function bristle(T, o) {
    const { P, N, V, D } = T, step = o.every || 1;
    for (let r = 0; r < T.ribs; r += o.rib || 1) {
      const k = Math.round(r * T.per) % T.sides;
      for (let i = 0; i + 1 < P.length; i++) {
        if (V[i + 1] - V[i] < 1e-6) continue;
        for (let a = Math.ceil(V[i] / step) * step; a < V[i + 1]; a += step) {
          const t = (a - V[i]) / (V[i + 1] - V[i]), p = lerp3(P[i][k], P[i + 1][k], t);
          if ((o.to != null && p[2] > o.to) || (o.from != null && p[2] < o.from)) continue;
          const m = norm(lerp3(N[i][k], N[i + 1][k], t)), s = cross(D[i], m), a0 = fine() * TAU;
          for (let j = 0; j < o.n; j++) {
            const one = o.first && j === 0, sp = one ? 0.12 : o.spread * (0.7 + fine() * 0.5), an = a0 + j / o.n * TAU;
            const d = norm(add(add(m, s, Math.cos(an) * sp), D[i], Math.sin(an) * sp + (one ? o.hang || 0 : 0)));
            needle(p, d, o.len * (one ? o.first : 0.7 + fine() * 0.5), o.w * (one ? 1.5 : 1), one && o.col1 ? o.col1 : o.col, T.bi, o.gone, o.mat);
          }
        }
      }
    }
  }
  // A stiff blade: a lance folded along its midrib, as a tree's leaf is (two triangles), which never twists on a stalk.
  const blade = (at, rib, face, L, W, col, bi, bunch, o = {}) => {
    let nr = add(face, rib, -dot(face, rib));
    nr = len3(nr) < 1e-4 ? frame(rib)[0] : norm(nr);
    const s = cross(rib, nr), m = add(at, rib, L * (o.wide || 0.35)), f = W * (o.fold == null ? 0.22 : o.fold), tip = add(add(at, rib, L), UP, -(o.droop || 0) * L);
    const pl = add(add(m, s, W * 0.5), nr, f), pr = add(add(m, s, -W * 0.5), nr, f);
    let mine = null;
    if (bunch != null) { mine = bunches.get(bunch); if (!mine) bunches.set(bunch, mine = []); }
    for (const p of [at, pl, tip, at, tip, pr]) { if (mine) mine.push(out.length); vert(p, col, o.mat || MAT.leaf, at, o.phase == null ? -1 : o.phase, rib, bi); }
    leaves++;
  };
  // A flower: n petals cupped round the way it faces, r across the half.
  const flower = (c, d, r, n, bi, col = WHITE, cup = 0.55, mat = MAT.petal) => {
    const [u, w] = frame(d), a0 = fine() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * TAU, e = norm(add(add(add(ZERO, u, Math.cos(a)), w, Math.sin(a)), d, cup)), s = norm(cross(d, e)), h = r * 1.9 / n + r * 0.1;
      const tip = add(c, e, r), l = add(add(c, e, r * 0.62), s, h), q = add(add(c, e, r * 0.62), s, -h), k = 0.88 + (i & 1) * 0.16, kc = [col[0] * k, col[1] * k, col[2] * k];
      for (const p of [c, l, tip, c, tip, q]) vert(p, kc, mat, c, -1, ZERO, bi);
    }
  };
  // A small round thing: a bud, a fruit, a joint lying on the ground.
  const bud = (c, d, l, r, o = {}) => skin([add(c, d, -l * 0.5), add(c, d, -l * 0.28), add(c, d, l * 0.2), add(c, d, l * 0.5)], [r * 0.25, r * 0.85, r, 0], { sides: lod ? 4 : 6, ribs: 3, mat: MAT.skinA, ...o });

  // The leaves as an egg for the shader's light, off the leaf faces alone (tree-kit.js crownEgg takes everything over 0).
  const egg = () => {
    let lo = 1e9, hi = -1e9; const rs = [];
    for (let o = 0; o < out.length; o += TREE_STRIDE) if (out[o + 6] === MAT.leaf) { lo = Math.min(lo, out[o + 2]); hi = Math.max(hi, out[o + 2]); rs.push(Math.hypot(out[o], out[o + 1])); }
    if (!rs.length) return [1, 1, 1, 0];
    rs.sort((a, b) => a - b);
    return [(lo + hi) / 2, Math.max(0.05, rs[Math.floor(rs.length * 0.985)]), Math.max(0.05, (hi - lo) / 2), 0];
  };
  // k: how much bigger than it was drawn. Points and roots move; a skin's pattern, a blade's way and an ink vector don't.
  const done = (k = 1) => {
    if (k !== 1) {
      for (let o = 0; o < out.length; o += TREE_STRIDE) {
        for (let i = 0; i < 3; i++) out[o + i] *= k;
        if (out[o + 6] !== MAT.skin && out[o + 6] !== MAT.skinA) for (let i = 7; i < 10; i++) out[o + i] *= k;
      }
      for (const b of branches) { b.p = [b.p[0] * k, b.p[1] * k, b.p[2] * k]; b.len *= k; }
    }
    inkBunches(out, bunches);
    let height = 0, crown = 0;
    for (let o = 0; o < out.length; o += TREE_STRIDE) { height = Math.max(height, out[o + 2]); crown = Math.max(crown, Math.hypot(out[o], out[o + 1])); }
    return { data: new Float32Array(out), verts: out.length / TREE_STRIDE, piv: pivots(branches), branches: branches.length, height, leaves, crown, egg: egg(), bunches: bunches.size };
  };
  return { rnd, fine, vert, branch, skin, domed, needle, bristle, blade, flower, bud, done, out, bunches };
}
const pick = (lod, near, far, low) => (lod === 0 ? near : lod === 1 ? far : low);

// ── THE SAGUARO ─────────────────────────────────────────────────────────────────────────────────
// A pleated trunk a little fatter at the middle, corky and brown at the foot, and arms that leave it level, dip, turn up at
// an elbow and climb. arms: [height, way round, how far out, how far up, radius, how far it wanders]. A frost once bent one
// of the old one's arms down. holes: [height, way round], where a woodpecker has been.
const SAGUARO = {
  young: { seed: 0x5a61, H: 7.3, R: 0.27, ribs: 13, armRibs: 9, cork: 0.5, arms: [[3.5, 0.6, 0.62, 0.95, 0.17, 0.05], [4.1, 3.5, 0.50, 0.42, 0.15, 0.03]], holes: [] },
  prime: { seed: 0x5a62, H: 7.5, R: 0.27, ribs: 16, armRibs: 11, cork: 1, arms: [[2.6, 0.3, 0.85, 2.7, 0.19, 0.10], [3.2, 3.3, 0.78, 2.2, 0.19, -0.08], [4.1, 1.9, 0.62, 1.5, 0.165, 0.05]], holes: [[5.3, 5.0]] },
  old: { seed: 0x5a63, H: 7.6, R: 0.28, ribs: 18, armRibs: 11, cork: 1.7,
    arms: [[2.2, 0.2, 0.95, 3.2, 0.19, 0.12], [2.7, 2.6, 0.82, 2.6, 0.185, -0.1], [3.1, 4.4, 0.90, 2.9, 0.19, 0.08], [3.9, 1.4, 0.66, 1.7, 0.16, 0.05], [4.4, 3.5, 0.60, 1.5, 0.155, -0.05], [2.9, 5.5, 0.85, -0.9, 0.15, 0.3]], holes: [[4.9, 0.9], [5.7, 3.9], [3.5, 5.3]] },
};
function saguaro(K, lod) {
  const B = bench(K.seed, lod), { rnd, fine } = B, H = K.H, R = K.R;
  const la = rnd() * TAU, lean = 0.10 + rnd() * 0.12, at = (z) => [Math.cos(la) * lean * (z / H) ** 2, Math.sin(la) * lean * (z / H) ** 2, z];
  // the trunk's girth: narrow at the ground, widest past the middle, in again under the crown, with a year or two of drought in it
  const w1 = rnd() * TAU, girth = (z) => R * (0.80 + 0.22 * Math.sin(clamp(z / H, 0, 1) * 2.5) + 0.03 * Math.sin(z * 2.6 + w1) - 0.10 * smooth(0.82, 1, z / H));
  const cork = (p, i, d) => {
    const c = smooth(K.cork * 1.25, 0.05, p[2]) * 0.9, g = 1 + 0.10 * smooth(0.4, 1, p[2] / H) - d * 0.10;
    const m = mix3([g, g, g], CORK, c);
    return m;
  };
  const ao = (p) => 0.66 + 0.34 * smooth(-0.05, 0.5, p[2]);
  const nz = pick(lod, 17, 8, 4), zs = [-0.12];
  for (let i = 0; i <= nz; i++) zs.push((H - R * 0.8) * Math.pow(i / nz, 0.94));
  const per = pick(lod, 4, 1, 1), look = { groove: 1, dot: 0.12, star: 0.44, depth: 0.17 };
  const [tp, tr] = B.domed(zs.map(at), zs.map(girth), pick(lod, 4, 2, 1));
  const T = B.skin(tp, tr, { ribs: K.ribs, per, space: TAU * R / K.ribs, col: cork, ao, ...look, ...(lod === 2 ? { sides: 12 } : {}) });
  // spines where a walker's eye is, and none overhead
  if (lod === 0) B.bristle(T, { n: 5, first: 1.7, len: 0.034, spread: 1.25, w: 0.0052, col: STRAW, col1: [0.62, 0.54, 0.42], to: 3.0, every: 1, gone: 13, hang: -0.5 });
  const tips = [[tp[tp.length - 1], norm(add(tp[tp.length - 1], tp[tp.length - 3], -1)), R * 0.8]];
  for (const [z, az, go, up, r, wander] of K.arms) {
    const h = [Math.cos(az), Math.sin(az), 0], s = [-h[1], h[0], 0], b = add(at(z), h, girth(z) * 0.55), pts = [], rad = [], down = up < 0;
    const N = pick(lod, 6, 4, 2), M = pick(lod, 7, 3, 2);
    // out level with a dip in it, round the elbow, then up; the frosted one goes over and hangs, turning up at its end
    for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI / 2, e = go * 0.62;
      pts.push(add(add(b, h, go * 0.38 * Math.min(1, i / N * 2.2) + Math.sin(a) * e), UP, (down ? -1 : 1) * (1 - Math.cos(a)) * e * (down ? 0.5 : 0.92) - (down ? 0 : 0.07 * Math.sin(i / N * Math.PI))));
      rad.push(r * mix(0.70, 1, smooth(0, 0.8, i / N)));
    }
    const top = pts[N];
    for (let i = 1; i <= M; i++) {
      const t = i / M;
      if (down) pts.push(add(add(add(top, UP, up * Math.sin(t * 2.2)), h, 0.42 * t), s, wander * Math.sin(t * 2.4)));
      else pts.push(add(add(add(top, UP, up * t), h, 0.07 * Math.sin(t * 2.2)), s, wander * Math.sin(t * 2.6)));
      rad.push(r * (1 + 0.06 * Math.sin(t * 3)) * (t > 0.8 ? 0.95 : 1));
    }
    const [ap, ar] = B.domed(pts, rad, pick(lod, 4, 2, 1));
    const A = B.skin(ap, ar, { ribs: K.armRibs, per, space: TAU * r / K.armRibs, col: (p, i, d) => { const g = (1.02 - d * 0.1) * (i < 2 ? 0.9 : 1); return [g, g, g]; }, ao: (p, i) => (i < 2 ? 0.72 : 0.95), ...look, ...(lod === 2 ? { sides: 8 } : {}) });
    if (lod === 0) B.bristle(A, { n: 4, first: 1.6, len: 0.032, spread: 1.25, w: 0.0052, col: STRAW, to: 3.0, every: 1, gone: 13 });
    tips.push([ap[ap.length - 1], norm(add(ap[ap.length - 1], ap[ap.length - 3], -1)), r * 0.85]);
  }
  // the crown of white flowers, on the shoulder of each tip that has any, and the buds between them
  tips.forEach(([p, d, r], i) => {
    if (rnd() < 0.25 && i) return;
    const n = 6 + Math.floor(rnd() * 5), [u, w] = frame(d);
    for (let k = 0; k < n; k++) {
      const a = k / n * TAU + fine() * 0.5, e = add(add(ZERO, u, Math.cos(a)), w, Math.sin(a)), c = add(add(p, d, -r * 0.30), e, r * 0.74), f = norm(add(d, e, 0.8));
      if (lod === 2) { if (k % 2 === 0) B.flower(add(c, f, 0.05), f, 0.10, 3, 0); continue; }
      if (k % 3 === 2) B.bud(add(c, f, 0.03), f, 0.09, 0.022, { mat: MAT.skin, col: () => [1.1, 1.12, 0.95] });
      else { if (lod === 0) B.bud(add(c, f, 0.02), f, 0.07, 0.018, { mat: MAT.skin }); B.flower(add(c, f, 0.05), f, 0.062, lod ? 4 : 8, 0); }
    }
  });
  // the woodpecker's holes: a dark mouth with a lip of cork round it
  if (lod < 2) for (const [z, a] of K.holes) {
    const c0 = at(z), e = [Math.cos(a), Math.sin(a), 0], s = [-e[1], e[0], 0], r = girth(z), n = lod ? 7 : 12, ring = (q, o) => Array.from({ length: n }, (_, i) => { const t = i / n * TAU; return add(add(add(c0, e, r * o), s, Math.cos(t) * q), UP, Math.sin(t) * q * 1.25); });
    const lip = ring(0.082, 0.90), mouth = ring(0.052, 1.02), deep = add(c0, e, r * 1.015);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, nr = (q) => norm(add(e, add(q, add(c0, e, r), -1), 5));
      for (const q of [lip[i], lip[j], mouth[j], lip[i], mouth[j], mouth[i]]) B.vert(q, CORK, MAT.skin, [0, 0, 0.9], -1, ZERO, 0, nr(q));
      for (const q of [mouth[i], mouth[j], deep]) B.vert(q, [0.10, 0.07, 0.10], MAT.skin, [0, 0, 0.35], -1, ZERO, 0, e);
    }
  }
  return B.done();
}

// ── WHAT'S LEFT OF ONE: the ribs still standing, with the flesh gone ────────────────────────────
function ribs(lod) {
  const B = bench(0x5a70, lod), { rnd, fine } = B, n = 14, H = 4.4;
  const grain = { sides: pick(lod, 5, 3, 3), ribs: 3, groove: 0.8, space: 0.3, line: 0.45 };
  const rod = (pts, r, o = {}) => B.skin(pts, pts.map((_, i) => r * (i === pts.length - 1 ? 0.45 : 1 - 0.3 * i / pts.length)), { ...grain, ...o });
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + (rnd() - 0.5) * 0.15, e = [Math.cos(a), Math.sin(a), 0], s = [-e[1], e[0], 0], h = H * (i % 5 === 2 ? 0.35 + rnd() * 0.2 : 0.72 + rnd() * 0.28), splay = 0.05 + rnd() * rnd() * 0.75, tw = (rnd() - 0.5) * 0.35, k = 0.86 + rnd() * 0.3;
    const pts = [], m = pick(lod, 7, 4, 2);
    for (let j = 0; j <= m; j++) { const t = j / m, z = h * t; pts.push(add(add([0, 0, z - (j ? 0 : 0.1)], e, 0.17 + 0.03 * Math.sin(t * 3) + splay * t * t * t), s, tw * t * t)); }
    rod(pts, 0.028, { col: () => [k, k, k], ao: (p) => 0.7 + 0.3 * smooth(0, 0.6, p[2]) });
  }
  // the boot the foot is still in, torn round its top edge
  const bs = pick(lod, 20, 10, 8), z1 = Array.from({ length: bs }, () => 0.45 + fine() * 0.75), R = 0.235;
  const wall = (k, z, r) => { const a = k / bs * TAU; return [Math.cos(a) * r, Math.sin(a) * r, z]; };
  for (let k = 0; k < bs; k++) {
    const j = (k + 1) % bs;
    if (k % 7 === 3) continue;   // split down one side
    const q = [wall(k, -0.1, R), wall(j, -0.1, R), wall(j, z1[j], R * 0.93), wall(k, z1[k], R * 0.93)];
    for (const i of [0, 1, 2, 0, 2, 3]) B.vert(q[i], [0.66, 0.60, 0.55], MAT.skin, [k + (i === 1 || i === 2 ? 1 : 0), q[i][2] * 9, 0.85], -1, [0.6, 0, 0], 0, norm([q[i][0], q[i][1], 0]));
  }
  // an arm's ribs, still hanging off it, and two that have come down
  const d0 = [Math.cos(1.1), Math.sin(1.1), 0];
  for (let i = 0; i < 4; i++) { const o = (i - 1.5) * 0.05, l = 0.7 + rnd() * 0.5; rod([[o, -o, 2.2], add([o, -o, 2.15], d0, 0.5), add([o * 2, -o, 2.35 + l * 0.5], d0, 0.85), add([o * 3, -o, 2.4 + l], d0, 0.95 + o)], 0.02); }
  for (let i = 0; i < 3; i++) { const a = 2.6 + i * 1.7, c = [Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0.02], dd = norm([Math.cos(a + 1.2 + rnd()), Math.sin(a + 1.2), 0.02]); rod([add(c, dd, -0.8), add(c, dd, 0.1), add(c, dd, 0.9 + rnd() * 0.4)], 0.024); }
  return B.done();
}

// ── THE ORGAN PIPE ── a score of thinner columns out of one root, the outer ones leaning away and turning up ──
function organpipe(lod) {
  const B = bench(0x0a9e, lod), { rnd, fine } = B, n = 19;
  for (let i = 0; i < n; i++) {
    const f = Math.sqrt((i + 0.4) / n), a = i * GOLD + rnd() * 0.4, e = [Math.cos(a), Math.sin(a), 0], h = 4.2 * (1 - 0.52 * f * f) * (0.82 + rnd() * 0.18), go = 0.12 + f * 0.95, r = 0.072 + rnd() * 0.016;
    const pts = [], m = pick(lod, 8, 5, 3);
    for (let j = 0; j <= m; j++) { const t = j / m, z = h * t; pts.push(add([0, 0, z - (j ? 0 : 0.08)], e, 0.05 + f * 0.14 + (go - f * 0.14) * (1 - Math.exp(-3.4 * t)) + Math.sin(t * 5 + i) * 0.02)); }
    const [p, rr] = B.domed(pts, pts.map((_, j) => r * (j ? 1 : 0.7)), pick(lod, 3, 2, 1));
    const T = B.skin(p, rr, { ribs: 10, per: 2, ...(lod ? { sides: pick(lod, 0, 8, 5) } : {}), depth: 0.16, space: TAU * r / 10, groove: 1, dot: 0.15, star: 0.48, line: 0.6, col: (q, k, d) => { const c = smooth(0.5, 0, q[2]) * 0.6, g = 1.02 - d * 0.1; return mix3([g, g, g], CORK, c); }, ao: (q) => 0.5 + 0.5 * smooth(0, 1.1, q[2]) * (0.75 + 0.25 * f) });
    if (lod === 0 && f > 0.45) B.bristle(T, { n: 3, len: 0.026, spread: 1.2, w: 0.005, col: [0.5, 0.43, 0.36], to: 2.2, every: 2, gone: 9 });
    if (rnd() < 0.4) { const t = p[p.length - 1], w = add(pts[m], e, r * 0.8); if (lod < 2) for (let k = 0; k < 2; k++) B.flower(add(w, UP, -0.12 * k), norm(add(e, UP, 0.5)), 0.05, lod ? 4 : 7, 0); else B.flower(t, UP, 0.07, 3, 0); }
  }
  return B.done();
}

// ── THE BARREL ── squat, deeply pleated, leaning (its record turns it to the south), hooked red spines, a ring of flowers ──
function barrel(lod) {
  const B = bench(0xba44, lod), { rnd, fine } = B, H = 1.1, R = 0.37, tilt = 0.17, m = pick(lod, 12, 6, 4), pts = [], rad = [];
  for (let i = 0; i <= m; i++) {
    const t = i / m, z = -0.06 + (H + 0.02) * (1 - (1 - t) ** 1.12);
    pts.push([0, Math.max(0, z) * tilt, z]);
    rad.push(R * Math.pow(Math.max(0, 1 - Math.abs((t - 0.46) / 0.585) ** 2.7), 0.40) * (t === 1 ? 0.86 : 1));
  }
  // over the shoulder and down into the woolly dip at the top
  pts.push([0, H * tilt, H + 0.005], [0, H * tilt, H - 0.03]); rad.push(R * 0.24, 0);
  const nR = 21, T = B.skin(pts, rad, { ribs: nR, per: pick(lod, 4, 2, 1), ...(lod === 2 ? { sides: 11 } : {}), depth: 0.19, space: 0.088, groove: 1, dot: 0.17, star: 0.2,
    col: (p, i, d) => (i >= m + 1 ? [1.9, 1.35, 1.6] : mix3([1.04 - d * 0.14, 1.04 - d * 0.14, 1.04 - d * 0.14], CORK, smooth(0.22, 0, p[2]) * 0.7)), ao: (p) => 0.55 + 0.45 * smooth(-0.02, 0.35, p[2]) });
  if (lod < 2) B.bristle(T, { n: lod ? 2 : 7, first: 1.45, len: 0.062, spread: 1.15, w: lod ? 0.013 : 0.0062, col: [0.80, 0.62, 0.46], col1: [0.66, 0.26, 0.20], every: lod ? 2 : 1, gone: lod ? 0 : 20, hang: -0.35 });
  const c = [0, H * tilt, H], n = lod === 2 ? 6 : 11;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, e = [Math.cos(a), Math.sin(a), 0], p = add(add(c, e, R * 0.42), UP, -0.005);
    if (lod < 2 && i % 3 === 2) { B.bud(add(p, UP, 0.03), UP, 0.085, 0.026, { mat: MAT.skin, col: () => [2.1, 1.35, 0.7] }); continue; }
    B.flower(add(p, UP, 0.03), norm(add(UP, e, 0.55)), 0.062, lod === 0 ? 9 : 4, 0);
    if (lod === 0) B.flower(add(p, UP, 0.034), norm(add(UP, e, 0.55)), 0.026, 5, 0, [1.05, 0.72, 0.45], 1.2);
  }
  return B.done();
}

// ── THE HEDGEHOG ── a clump of short fat stems, half of them in flower ──
function hedgehog(lod) {
  const B = bench(0x4ed6, lod), { rnd, fine } = B, n = 19;
  for (let i = 0; i < n; i++) {
    const f = Math.sqrt((i + 0.3) / n), a = i * GOLD + rnd() * 0.5, e = [Math.cos(a), Math.sin(a), 0], h = (0.40 - 0.16 * f) * (0.8 + rnd() * 0.35), r = 0.042 + rnd() * 0.012, b = [e[0] * f * 0.30, e[1] * f * 0.30, -0.03];
    const d = norm(add(UP, e, f * 0.55)), m = pick(lod, 4, 2, 1), pts = Array.from({ length: m + 1 }, (_, j) => add(b, d, (h + 0.03) * j / m)), [p, rr] = B.domed(pts, pts.map((_, j) => r * (j ? 1 : 0.8)), pick(lod, 3, 2, 1)), k = 0.9 + rnd() * 0.2;
    const T = B.skin(p, rr, { ribs: 10, per: 2, ...(lod ? { sides: pick(lod, 0, 7, 5) } : {}), depth: 0.16, space: 0.028, groove: 1, dot: 0.16, star: 0.5, col: (q, j, dd) => { const g = k * (1.03 - dd * 0.12); return mix3([g, g, g], CORK, smooth(0.08, 0, q[2]) * 0.6); }, ao: (q) => 0.5 + 0.5 * smooth(-0.02, 0.2, q[2]) });
    if (lod < 2) B.bristle(T, { n: lod ? 1 : 3, len: 0.030, spread: 1.0, w: lod ? 0.008 : 0.0036, col: STRAW, every: lod ? 4 : 2, rib: lod ? 2 : 1, gone: lod ? 0 : 9 });
    if (rnd() < 0.62) { const t = p[p.length - 1], q = add(t, d, -0.01); B.flower(q, d, 0.058, lod === 0 ? 11 : 5, 0, WHITE, 0.8); if (lod === 0) B.flower(add(q, d, 0.008), d, 0.022, 6, 0, [1.05, 1.6, 0.5], 1.6); }
  }
  return B.done();
}

// ── THE PRICKLY PEAR ── flat pads edge on edge, up to four high, spine cushions all over them, fruit and flowers on the rims ──
function paddle(seed, lod, spread) {
  const B = bench(seed, lod), { rnd, fine } = B, pads = [], CELL = 0.062;
  const pad = (p, d, f, w, h, tier) => { const n = norm(add(f, d, -dot(f, d))), s = cross(d, n); pads.push({ p, d, n, s, w, h, tier, tone: 0.92 + rnd() * 0.2 - (tier ? 0 : 0.08) }); };
  const edge = (q, a) => { const z = 0.5 - 0.5 * Math.cos(a), x = Math.sin(a) * (0.80 + 0.26 * z); return add(add(q.p, q.d, z * q.h), q.s, x * q.w); };   // from the joint, round
  const base = 4;
  for (let i = 0; i < base; i++) {
    const a = i / base * TAU + rnd() * 0.7, e = [Math.cos(a), Math.sin(a), 0], g = 0.1 + rnd() * 0.16;
    pad([e[0] * g, e[1] * g, -0.04], norm(add(UP, e, spread * (0.5 + rnd() * 0.5))), [Math.cos(a + 1.2 + rnd()), Math.sin(a + 1.2 + rnd()), 0.1], 0.135 + rnd() * 0.02, 0.36 + rnd() * 0.05, 0);
  }
  for (let i = 0; i < pads.length && pads.length < 23; i++) {
    const q = pads[i]; if (q.tier > 3) continue;
    const n = q.tier === 0 ? 2 + (rnd() < 0.6 ? 1 : 0) : 1 + (rnd() < 0.55 ? 1 : 0);
    for (let j = 0; j < n; j++) {
      const a = Math.PI + (j - (n - 1) / 2) * 1.05 + (rnd() - 0.5) * 0.4, p = edge(q, a), away = norm(add(p, add(q.p, q.d, q.h * 0.5), -1)), tw = (rnd() - 0.5) * 1.5;
      const d = norm(add(add(away, UP, 0.42), q.n, (rnd() - 0.5) * 0.7)), k = 0.86 + rnd() * 0.12;
      pad(add(p, d, -0.018), d, add(add(ZERO, q.n, Math.cos(tw)), q.s, Math.sin(tw)), q.w * k, q.h * k, q.tier + 1);
    }
  }
  const M = pick(lod, 16, 10, 7);
  for (const q of pads) {
    const c = add(q.p, q.d, q.h * 0.54), th = 0.019 + (q.tier ? 0 : 0.006), out = Array.from({ length: M }, (_, k) => edge(q, k / M * TAU));
    const rings = pick(lod, [[0.42, 0.96], [0.80, 0.70], [1, 0]], [[1, 0]], [[1, 0]]);
    const col = (z) => { const t = q.tone * (1 + 0.10 * z); return q.tier ? [t, t, t] : mix3([t, t, t], CORK, 0.55 * (1 - z)); };
    for (const sd of [1, -1]) {
      const at = (r, y, k) => add(add(c, add(out[k % M], c, -1), r), q.n, sd * y * th), nr = (r, y, k) => norm(add([q.n[0] * sd, q.n[1] * sd, q.n[2] * sd], norm(add(out[k % M], c, -1)), y === 0 ? 1.1 : r * r * 0.5));
      const put = (p, n) => { const x = dot(add(p, c, -1), q.s), z = dot(add(p, c, -1), q.d); B.vert(p, col(clamp(z / q.h + 0.5, 0, 1)), MAT.skin, [(x + z) / CELL, (x - z) / CELL, 0.70 + 0.30 * smooth(0, 0.4, p[2])], -1, [0, 0.13, 0.36], 0, n); };
      const mid = add(c, q.n, sd * th), mn = [q.n[0] * sd, q.n[1] * sd, q.n[2] * sd];
      for (let k = 0; k < M; k++) {
        let [r0, y0] = rings[0];
        put(mid, mn); put(at(r0, y0, k), nr(r0, y0, k)); put(at(r0, y0, k + 1), nr(r0, y0, k + 1));
        for (let i = 1; i < rings.length; i++) {
          const [r1, y1] = rings[i], a = [at(r0, y0, k), nr(r0, y0, k)], b = [at(r1, y1, k), nr(r1, y1, k)], e = [at(r1, y1, k + 1), nr(r1, y1, k + 1)], g = [at(r0, y0, k + 1), nr(r0, y0, k + 1)];
          for (const [p, n] of [a, b, e, a, e, g]) put(p, n);
          r0 = r1; y0 = y1;
        }
      }
      // the spines on the cushions, which stand at the shader's own lattice (whole numbers of u and v)
      if (lod === 0) for (let u = -5; u <= 5; u++) for (let v = -5; v <= 5; v++) {
        const x = (u + v) / 2 * CELL, z = (u - v) / 2 * CELL, zz = z / q.h + 0.54, lim = zz > 0.04 && zz < 0.97 ? Math.sqrt(Math.max(0, 1 - (2 * zz - 1) ** 2)) * (0.80 + 0.26 * zz) * q.w : 0;
        if (lim <= 0 || Math.abs(x) > lim * 0.94) continue;
        const p = add(add(add(c, q.s, x), q.d, z), q.n, sd * th * 0.9 * Math.sqrt(Math.max(0, 1 - (x / (lim + 1e-6)) ** 2)));
        for (let j = 0; j < 2; j++) B.needle(p, norm(add(add([q.n[0] * sd, q.n[1] * sd, q.n[2] * sd], q.s, (fine() - 0.5) * 1.6), q.d, (fine() - 0.5) * 1.6 - 0.3)), 0.028 + fine() * 0.026, 0.0042, [0.90, 0.84, 0.70], 0, 11);
      }
    }
    // fruit along the top rim of the pads that carry nothing else, and a flower on some of them
    if (pads.some((o) => o !== q && len3(add(o.p, c, -1)) < q.h * 0.62 && o.tier === q.tier + 1) || rnd() < 0.12) continue;
    const n = 3 + Math.floor(rnd() * 4);
    for (let j = 0; j < n; j++) {
      const a = Math.PI + (j - (n - 1) / 2) * 0.40, p = edge(q, a), d = norm(add(norm(add(p, c, -1)), UP, 0.25)), bloom = rnd() < 0.34;
      if (lod === 2) { B.flower(p, d, 0.05, 3, 0, bloom ? WHITE : [0.8, 0.8, 0.8], 1.2); continue; }
      B.bud(add(p, d, 0.028), d, 0.068, 0.0205, { col: () => (bloom ? [0.62, 0.95, 0.5] : [1, 1, 1]) });
      if (bloom) B.flower(add(p, d, 0.055), d, 0.052, lod ? 5 : 9, 0, [1.1, 1.05, 1], 0.9);
    }
  }
  return B.done(1.35);
}

// ── THE CHOLLA ── a dark woody trunk under a head of jointed arms so thick with spines that it glows with the sun behind it ──
function cholla(seed, lod) {
  const B = bench(seed, lod), { rnd, fine } = B, H = 1.7;
  const dark = [0.52, 0.43, 0.42], lean = rnd() * TAU, top = [Math.cos(lean) * 0.12, Math.sin(lean) * 0.12, H * 0.52], trunk = [0, 0.3, 0.62, 1].map((t) => [top[0] * t * t, top[1] * t * t, mix(-0.08, top[2], t)]);
  B.skin(trunk, [0.062, 0.052, 0.046, 0.036], { ribs: 7, sides: pick(lod, 9, 6, 4), groove: 0.9, space: 0.05, col: () => dark, ao: (p) => 0.7 + 0.3 * smooth(0, 0.5, p[2]) });
  const joint = (p, d, l, r, old) => {
    const m = pick(lod, 3, 1, 1), pts = Array.from({ length: m + 1 }, (_, i) => add(p, d, l * (0.04 + 0.86 * i / m))), rad = pts.map((_, i) => r * (i === 0 ? 0.62 : 1)), [q, rr] = B.domed(pts, rad, 1), k = (old ? 0.52 : 0.70) + rnd() * 0.12;
    const T = B.skin(q, rr, { ribs: 6, sides: pick(lod, 8, 5, 3), groove: 0.3, space: 0.022, dot: 0.2, star: 0.5, line: 0.45, col: () => (old ? [k * 0.95, k * 0.86, k * 0.80] : [k * 0.92, k, k * 0.82]), ao: (v) => 0.62 + 0.38 * smooth(0.2, 1.0, v[2] / H) });
    // the spines: all round the joint, as long as it is thick and more, paler than anything else out here
    const n = pick(lod, 64, 12, 0);
    for (let i = 0; i < n; i++) {
      const a = i * GOLD, t = (i + 0.5) / n, [u, w] = frame(d), e = add(add(ZERO, u, Math.cos(a)), w, Math.sin(a)), c = add(add(p, d, l * (0.06 + 0.92 * t)), e, r * 0.85), s = 1.05 + fine() * 0.28;
      B.needle(c, norm(add(add(e, d, 0.25 + (fine() - 0.3) * 0.9 + (t > 0.85 ? 1.2 : 0)), T.D[0], 0)), (lod ? 0.052 : 0.036) * (0.75 + fine() * 0.5), lod ? 0.014 : 0.0046, old ? [s * 0.86, s * 0.78, s * 0.7] : [s * 1.18, s * 1.14, s * 1.0], 0, lod ? 0 : 26, MAT.spineL);
    }
    return add(p, d, l * 0.97);
  };
  let count = 0;
  const grow = (p, d, depth, l) => {
    if (count++ > 78) return;
    const end = joint(p, d, l, 0.026 + depth * 0.005, depth > 2);
    if (depth <= 0) { if (rnd() < 0.42) { if (lod === 2) return; rnd() < 0.5 ? B.bud(add(end, d, 0.02), d, 0.06, 0.02, { col: () => [0.92, 0.95, 0.7] }) : B.flower(add(end, d, 0.01), d, 0.034, lod ? 4 : 8, 0); } return; }
    const n = 2 + (rnd() < 0.42 ? 1 : 0), [u, w] = frame(d), a0 = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * TAU, sp = 0.62 + rnd() * 0.45;
      grow(add(end, d, -0.01), norm(add(add(add(d, u, Math.cos(a) * sp), w, Math.sin(a) * sp), UP, 0.30)), depth - 1, l * (0.82 + rnd() * 0.16));
    }
  };
  for (let i = 0; i < 6; i++) {
    const t = 0.52 + 0.48 * i / 5, a = i * GOLD + rnd() * 0.5, up = i === 5 ? 2.2 : 0.35 + rnd() * 0.45, p = [top[0] * t * t, top[1] * t * t, mix(-0.08, top[2], t)];
    grow(p, norm([Math.cos(a), Math.sin(a), up]), i === 5 ? 3 : 2, 0.20 - i * 0.004);
  }
  // the joints it has dropped, lying where they fell, which is how it spreads
  for (let i = 0; i < 6; i++) { const a = i * GOLD + rnd(), r = 0.40 + rnd() * 0.75, g = rnd() * TAU; if (lod < 2) joint([Math.cos(a) * r, Math.sin(a) * r, 0.03], norm([Math.cos(g), Math.sin(g), 0.05]), 0.10 + rnd() * 0.05, 0.026, rnd() < 0.5); else { rnd(); rnd(); rnd(); } }
  return B.done(1.15);
}

// ── THE AGAVE ── thick channelled leaves in a spiral, toothed down both edges, each ending in a spike; and the one stalk ──
function agave(lod, bloom) {
  const B = bench(bloom ? 0xa6b1 : 0xa6a0, lod), { rnd, fine } = B, n = 38, L0 = 1.02;
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n, a = i * GOLD + (rnd() - 0.5) * 0.12, dead = i < 4, el = dead ? -0.02 + rnd() * 0.1 : 0.12 + 1.36 * Math.pow(f, 1.25), L = L0 * (dead ? 0.72 : f < 0.75 ? 0.86 + rnd() * 0.18 : 0.78 - (f - 0.75) * 0.9), W = 0.088 * (0.9 + rnd() * 0.2) * (f > 0.85 ? 0.75 : 1);
    const h = [Math.cos(a), Math.sin(a), 0], s = [-h[1], h[0], 0], m = pick(lod, 7, 3, 1), tone = 0.86 + rnd() * 0.24, curl = dead ? -0.2 : 0.30 * (1 - f) + 0.05, L2 = [];
    for (let j = 0; j <= m; j++) {
      const t = j / m, e = el + curl * t * (dead ? 1 : 0.8), r = 0.05 + (1 - f) * 0.05, c = [h[0] * (r + Math.cos((el + e) / 2) * L * t), h[1] * (r + Math.cos((el + e) / 2) * L * t), Math.max(0.015, 0.02 + f * 0.10 + Math.sin((el + e) / 2) * L * t)];
      const w = W * (t < 0.42 ? mix(0.72, 1, smooth(0, 0.42, t)) : Math.pow(Math.max(0, 1 - ((t - 0.42) / 0.58) ** 1.7), 0.8)), up = norm([-h[0] * Math.sin(e), -h[1] * Math.sin(e), Math.cos(e)]);
      const th = 0.030 * (1 - t * 0.8);
      L2.push({ l: add(add(c, s, w), up, w * 0.32), r: add(add(c, s, -w), up, w * 0.32), t: c, b: add(c, up, -th), up, w, tv: t });
    }
    // four strips: the channel's two sides, then the back's two. Each has its own normals, so the edge stays an edge.
    const strip = (P, Q, up, flip) => {
      for (let j = 0; j < m; j++) {
        const A = L2[j], C = L2[j + 1], q = [A[P], A[Q], C[Q], C[P]], uv = [[P, A], [Q, A], [Q, C], [P, C]], nn = [A, A, C, C].map((o, k) => { const e = norm(add(o[P], o[Q], -1)), x = norm(cross(norm(add(C.t, A.t, -1)), e)); const v = dot(x, o.up) * (up ? 1 : -1) < 0 ? [-x[0], -x[1], -x[2]] : x; return v; });
        for (const k of [0, 1, 2, 0, 2, 3]) {
          const [w, o] = uv[k], g = tone * (up ? 1.03 : 0.92), c = dead ? [g * 1.30, g * 0.84, g * 0.66] : mix3(mix3([g * 1.25, g * 1.2, g * 0.95], [g, g, g], smooth(0, 0.35, o.tv)), [g * 1.15, g * 0.95, g * 0.72], smooth(0.88, 1, o.tv) * 0.8);
          B.vert(q[k], c, MAT.skin, [w === 'l' || w === 'r' ? 0.5 : 0, o.tv * 6, (0.46 + 0.54 * smooth(0.04, 0.55, o.tv)) * (up ? 1 : 0.86)], -1, [0.75, 0, 0], 0, nn[k]);
        }
      }
    };
    strip('l', 't', true); strip('t', 'r', true);
    if (lod < 2) { strip('l', 'b', false); strip('b', 'r', false); }
    if (lod < 2 && !dead) {
      const e = L2[m], d = norm(add(e.t, L2[m - 1].t, -1));
      B.needle(add(e.t, d, -0.01), d, 0.055, 0.013, [0.22, 0.13, 0.10], 0, lod ? 0 : 30);
      if (lod === 0) for (let k = 1; k < 12; k++) for (const sd of ['l', 'r']) {
        const t = k / 12 * m, j = Math.min(m - 1, Math.floor(t)), p = lerp3(L2[j][sd], L2[j + 1][sd], t - j);
        B.needle(p, norm(add(add([sd === 'l' ? s[0] : -s[0], sd === 'l' ? s[1] : -s[1], 0], L2[j].up, 0.25), d, k & 1 ? -0.4 : 0.1)), 0.017, 0.009, [0.34, 0.19, 0.12], 0, 12);
      }
    }
  }
  if (bloom) {
    const H = 4.6, bi = B.branch([0, 0, 0.2], UP, H, 0, 1), m = pick(lod, 8, 4, 2), pts = Array.from({ length: m + 1 }, (_, i) => [0.05 * Math.sin(i / m * 3), 0.04 * Math.sin(i / m * 2), 0.1 + (H - 0.1) * i / m]);
    B.skin(pts, pts.map((_, i) => 0.052 * (1 - 0.72 * i / m)), { sides: pick(lod, 8, 5, 3), ribs: 4, groove: 0.2, space: 0.2, bi, col: () => [1.30, 1.02, 0.72] });
    // short arms toward the top, level then turned up, each holding a plate of yellow flowers
    for (let i = 0; i < 15; i++) {
      const t = 0.56 + 0.43 * i / 14, a = i * GOLD, l = 0.52 * (1 - 0.72 * (i / 14)) + 0.05, h = [Math.cos(a), Math.sin(a), 0], b = [0, 0, H * t], e = add(add(b, h, l), UP, l * 0.34);
      B.skin([b, add(add(b, h, l * 0.55), UP, l * 0.06), e], [0.014, 0.012, 0.010], { sides: 3, ribs: 3, bi, col: () => [1.25, 1.0, 0.7] });
      const k = pick(lod, 26, 8, 3), r = 0.10 + l * 0.20;
      for (let j = 0; j < k; j++) { const q = Math.sqrt((j + 0.5) / k) * r, g = j * GOLD, c = add(e, [Math.cos(g) * q, Math.sin(g) * q, 0.01 + (r - q) * 0.62 + fine() * 0.05]); B.flower(c, norm([Math.cos(g) * q * 6, Math.sin(g) * q * 6, 1]), pick(lod, 0.052, 0.09, 0.15), lod === 0 ? 5 : 3, bi, WHITE, 1.5); }
    }
  }
  return B.done();
}

// ── SPIKY HEADS: the yucca, the sotol and the Joshua tree are all a ball of stiff blades on something ──
// n blades round the way d, out to polar angle most (radians) off it; the lowest are the dead ones when there are any.
function head(B, lod, c, d, L, W, n, most, o = {}) {
  const N = Math.max(6, Math.round(n * pick(lod, 1, 0.36, 0.16))), wide = W * pick(lod, 1, 1.9, 3.4), [u, w] = frame(d), id = B.bunches.size + 1;
  for (let i = 0; i < N; i++) {
    const f = (i + 0.5) / N, th = Math.acos(1 - f * (1 - Math.cos(most))), a = i * GOLD, e = add(add(ZERO, u, Math.cos(a)), w, Math.sin(a)), r = norm(add(add(ZERO, d, Math.cos(th)), e, Math.sin(th)));
    const k = (o.tone || 1) * (0.78 + B.fine() * 0.34) * (f > 0.8 ? 0.82 : 1), dry = o.dead && f > 1 - o.dead, l = L * (0.82 + B.fine() * 0.3) * (th < 0.3 ? 0.85 : 1);
    B.blade(add(c, r, (o.core || 0.05)), r, add(add(d, e, -0.4), UP, 0.3), l, wide, dry ? [k * 1.45, k * 0.98, k * 0.88] : [k, k, k], o.bi || 0, 'h' + id, { wide: 0.2, fold: 0.3, droop: dry ? 0.25 : (o.droop || 0) * Math.sin(th) });
  }
}
function yucca(lod) {
  const B = bench(0x90cc, lod), { rnd, fine } = B;
  const heads = [[[0, 0, 0.95], [0.05, 0, 1], 1], [[0.42, 0.14, 0.42], [0.5, 0.12, 1], 0.82], [[-0.34, 0.30, 0.16], [-0.35, 0.3, 1], 0.7]];
  for (const [c, dir, k] of heads) {
    const d = norm(dir), foot = [c[0] * 0.35, c[1] * 0.35, -0.08], pts = [foot, lerp3(foot, c, 0.5), c];
    B.skin(pts, [0.10 * k, 0.085 * k, 0.075 * k], { sides: pick(lod, 9, 5, 4), ribs: 9, groove: 0.8, space: 0.06, col: () => [1.10, 0.74, 0.80], ao: (p) => 0.7 + 0.2 * p[2] });
    // last years' leaves, hanging down the trunk
    const l = c[2], n = Math.round(pick(lod, 110, 34, 12) * l);
    for (let i = 0; i < n; i++) { const t = 0.12 + 0.86 * (i + 0.5) / n, a = i * GOLD, e = [Math.cos(a), Math.sin(a), 0], g = 0.8 + fine() * 0.35, p = add(lerp3(foot, c, t), e, 0.075 * k); B.blade(p, norm(add(add(UP, UP, -2.05), e, 0.30 + fine() * 0.25)), add(e, UP, 0.2), Math.min(0.34, p[2] + 0.06), pick(lod, 0.022, 0.05, 0.09), [1.42 * g, 0.98 * g, 1.0 * g], 0, 'skirt', { wide: 0.3 }); }
    head(B, lod, c, d, 0.60 * k, 0.026, 130 * k, 2.0, { dead: 0.14 });
  }
  // the flower stalk: white bells hanging off short stems, thickest half way up
  const H = 2.55, c = heads[0][0], bi = B.branch(c, [0.04, 0, 1], H, 0, 1), m = pick(lod, 6, 3, 1), at = (t) => [c[0] + 0.10 * t * t, 0, c[2] + H * t];
  B.skin(Array.from({ length: m + 1 }, (_, i) => at(i / m)), Array.from({ length: m + 1 }, (_, i) => 0.022 * (1 - 0.7 * i / m)), { sides: pick(lod, 6, 4, 3), ribs: 3, space: 0.2, bi, col: () => [1.3, 1.12, 0.9] });
  const n = pick(lod, 120, 44, 18);
  for (let i = 0; i < n; i++) {
    const t = 0.42 + 0.56 * (i + 0.5) / n, a = i * GOLD, r = 0.17 * Math.sin(Math.min(1, (1 - t) / 0.42 + 0.12) * Math.PI * 0.62), e = [Math.cos(a), Math.sin(a), 0], p = add(add(at(t), e, r), UP, 0.02);
    B.flower(add(p, UP, 0.015), norm([e[0] * 0.35, e[1] * 0.35, -1]), pick(lod, 0.070, 0.11, 0.16), lod === 0 ? 5 : 3, bi, [1, 1, 0.97], 1.3);
  }
  return B.done();
}
function sotol(lod) {
  const B = bench(0x5070, lod), { fine } = B, c = [0, 0, 0.30];
  B.skin([[0, 0, -0.08], [0, 0, 0.12], [0, 0, 0.32]], [0.15, 0.14, 0.09], { sides: pick(lod, 9, 5, 4), ribs: 9, groove: 0.8, space: 0.06, col: () => [0.95, 0.66, 0.62] });
  head(B, lod, c, UP, 0.92, 0.020, 250, 1.95, { core: 0.08, droop: 0.12, dead: 0.10 });
  // a pole twice a man's height, the top half of it a plume the colour of straw
  const H = 3.7, bi = B.branch(c, UP, H, 0, 1), m = pick(lod, 7, 4, 2), at = (t) => [0.07 * Math.sin(t * 2.2), 0.05 * t * t, 0.3 + H * t];
  B.skin(Array.from({ length: m + 1 }, (_, i) => at(i / m)), Array.from({ length: m + 1 }, (_, i) => 0.026 * (1 - 0.6 * i / m)), { sides: pick(lod, 6, 4, 3), ribs: 3, space: 0.2, bi, col: () => [1.45, 1.12, 0.86] });
  const n = pick(lod, 320, 90, 26);
  for (let i = 0; i < n; i++) {
    const t = 0.46 + 0.55 * (i + 0.5) / n, a = i * GOLD, e = [Math.cos(a), Math.sin(a), 0], k = 0.82 + fine() * 0.36, fat = Math.sin(clamp((t - 0.44) / 0.57, 0, 1) * Math.PI * 0.86 + 0.25);
    B.blade(at(Math.min(1, t)), norm(add(e, UP, 1.0 + fine())), e, pick(lod, 0.21, 0.26, 0.34) * (0.5 + fat * 0.6), pick(lod, 0.026, 0.05, 0.10), [k, k, k], bi, 'plume', { mat: MAT.petal, wide: 0.5 });
  }
  return B.done();
}
// THE JOSHUA TREE. Its bark is its accent. It forks where it flowered, so no two branches go the same way.
function joshua(seed, lod) {
  const B = bench(seed, lod), { rnd, fine } = B, H = 8.6, ends = [];
  const limb = (p, d, l, r, depth, r1) => {
    const [u, w] = frame(d), b = (rnd() - 0.5) * 0.35, b2 = (rnd() - 0.5) * 0.35, m = pick(lod, 5, 3, 1), pts = Array.from({ length: m + 1 }, (_, i) => { const t = i / m, s = Math.sin(t * Math.PI) * 0.5 * l; return add(add(add(p, d, l * t), u, b * s), w, b2 * s); });
    B.skin(pts, pts.map((_, i) => mix(r, r1, i / m) * (depth === 3 && i === 0 ? 1.35 : 1)), { sides: pick(lod, 11, 7, 5), ribs: 9, groove: 0.95, space: 0.10, mat: MAT.skinA, col: (q) => { const k = 0.92 + 0.12 * Math.sin(q[2] * 7 + q[0] * 9); return [k, k, k]; }, ao: (q) => 0.72 + 0.28 * smooth(0, 0.8, q[2]) });
    // the dead leaves it never drops, laid back down the branch like thatch
    const n = Math.round(pick(lod, 46, 13, 0) * l * (r / 0.12 + 0.6));
    for (let i = 0; i < n; i++) {
      const t = (i + fine()) / n, a = i * GOLD, e = add(add(ZERO, u, Math.cos(a)), w, Math.sin(a)), k = 0.78 + fine() * 0.5, j = Math.min(m - 1, Math.floor(t * m)), c = lerp3(pts[j], pts[j + 1], t * m - j);
      if (depth === 3 && c[2] < 0.7) continue;   // worn off at the foot
      B.blade(add(c, e, mix(r, r1, t) * 0.92), norm(add(add(e, d, -1.35), UP, -0.35)), e, 0.20 + fine() * 0.08, pick(lod, 0.026, 0.055, 0), [k * 1.15, k * 1.1, k], 0, null, { mat: MAT.petal, wide: 0.25 });
    }
    return pts[m];
  };
  const grow = (p, d, l, r, depth) => {
    const e = limb(p, d, l, r, depth, r * 0.72);
    if (depth <= 0) { ends.push([e, d]); return; }
    const n = depth === 3 ? 3 : 2 + (rnd() < 0.36 ? 1 : 0), [u, w] = frame(d), a0 = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * TAU + (rnd() - 0.5) * 0.5, sp = 0.52 + rnd() * 0.55, short = rnd() < 0.24;
      grow(e, norm(add(add(add(d, u, Math.cos(a) * sp), w, Math.sin(a) * sp), UP, 0.22)), l * (0.52 + rnd() * 0.22), r * 0.72, depth - 1 - (short ? 1 : 0));
    }
  };
  const la = rnd() * TAU;
  grow([0, 0, -0.1], norm([Math.cos(la) * 0.08, Math.sin(la) * 0.08, 1]), H * 0.34, 0.25, 3);
  ends.forEach(([p, d]) => head(B, lod, p, norm(add(d, UP, 0.25)), 0.44, 0.034, 84, 2.15, { core: 0.04, dead: 0.10, tone: 0.95 + rnd() * 0.15 }));
  return B.done();
}

// ── THE OCOTILLO ── a fan of thorny canes from one root, leafed close down their length after rain, red at the tips ──
function ocotillo(lod) {
  const B = bench(0x0c07, lod), { rnd, fine } = B, n = 19, H = 4.6;
  for (let i = 0; i < n; i++) {
    const f = Math.sqrt((i + 0.3) / n), a = i * GOLD + rnd() * 0.3, h = [Math.cos(a), Math.sin(a), 0], l = H * (0.72 + rnd() * 0.30), out = 0.12 + f * 0.62, k1 = (rnd() - 0.5) * 0.62, s = [-h[1], h[0], 0], leafy = rnd() < 0.8, bloom = rnd() < 0.72;
    const at = (t) => add(add([0, 0, l * (t - 0.06 * out * t * t) - 0.05], h, 0.05 + f * 0.10 + l * out * (0.86 * t - 0.36 * t * t)), s, k1 * Math.sin(t * 4.2 + i) * t), m = pick(lod, 9, 5, 2), pts = Array.from({ length: m + 1 }, (_, j) => at(j / m));
    const bi = B.branch(pts[0], add(pts[m], pts[0], -1), l, 0, 1), g = 0.9 + rnd() * 0.25;
    const T = B.skin(pts, pts.map((_, j) => 0.024 * (1 - 0.62 * j / m) * (j ? 1 : 1.5)), { sides: pick(lod, 6, 3, 3), ribs: 5, groove: 0.5, space: 0.05, bi, line: 0.35, col: () => [g * 1.25, g * 1.25, g * 1.2] });
    const L = leafy ? pick(lod, 118, 34, 0) : 0;
    for (let j = 0; j < L; j++) { const t = 0.10 + 0.84 * (j + fine()) / L, a2 = j * GOLD, e = [Math.cos(a2), Math.sin(a2), 0.25], k = 0.85 + fine() * 0.4; B.blade(add(at(t), e, 0.018), norm(add(e, UP, 0.55)), UP, pick(lod, 0.066, 0.13, 0), pick(lod, 0.034, 0.07, 0), [0.98 * k, 1.62 * k, 0.80 * k], bi, 'c' + i, { wide: 0.5, phase: fine() }); }
    if (lod === 0) B.bristle(T, { n: 1, len: 0.026, spread: 0.5, w: 0.0045, col: [0.55, 0.50, 0.42], every: 2, gone: 9, to: 2.6 });
    if (bloom) {
      const e = pts[m], d = norm(add(pts[m], pts[m - 1], -1)), c = pick(lod, 22, 7, 3);
      for (let j = 0; j < c; j++) { const t = (j + 0.5) / c, a2 = j * GOLD, q = [Math.cos(a2), Math.sin(a2), 0]; B.blade(add(e, d, 0.26 * t - 0.03), norm(add(add(q, d, 0.9), UP, 0.2)), q, pick(lod, 0.066, 0.10, 0.15) * (1.15 - t * 0.6), pick(lod, 0.024, 0.045, 0.08), [1, 1, 1], bi, null, { mat: MAT.petal, wide: 0.6 }); }
    }
  }
  return B.done();
}

// ── THE PALO VERDE ── a tree that's green all the way down to the ground, with hardly a leaf on it and more flowers than leaves ──
function paloverde(lod) {
  const B = bench(0x9a10, lod), { rnd, fine } = B, H = 5.4, ends = [];
  const limb = (p, d, l, r, depth, parent, stemId) => {
    const [u, w] = frame(d), b = (rnd() - 0.5) * 0.5, b2 = (rnd() - 0.5) * 0.4, m = pick(lod, depth > 1 ? 5 : 3, depth > 1 ? 3 : 2, 1), r1 = r * 0.6, g = 0.92 + rnd() * 0.16;
    const pts = Array.from({ length: m + 1 }, (_, i) => { const t = i / m, s = Math.sin(t * Math.PI) * 0.4 * l; return add(add(add(p, d, l * t), u, b * s), w, b2 * s); });
    const bi = depth ? B.branch(p, d, l, parent, 4 - depth) : parent, sides = pick(lod, [3, 4, 6, 9][depth], [0, 3, 4, 6][depth], [0, 0, 3, 4][depth]);
    if (sides) B.skin(pts, pts.map((_, i) => mix(r, r1, i / m) * (depth === 3 && i === 0 ? 1.4 : 1)), { sides, ribs: 7, groove: 0.25, space: 0.3, bi, line: depth > 1 ? 0.8 : 0.4,
      col: (q) => mix3([1.02 * g, 1.10 * g, 0.86 * g], [0.86, 0.72, 0.80], smooth(0.5, 0, q[2]) * 0.7), ao: (q) => 0.62 + 0.38 * smooth(0, H * 0.7, q[2]) });
    if (depth === 0) { ends.push([pts[m], d, bi, stemId]); return; }
    const n = 2 + (rnd() < 0.55 ? 1 : 0), a0 = rnd() * TAU, [u2, w2] = frame(d);
    for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU + (rnd() - 0.5) * 0.6, sp = 0.40 + rnd() * 0.36; limb(pts[m], norm(add(add(add(d, u2, Math.cos(a) * sp), w2, Math.sin(a) * sp), UP, 0.20)), l * (0.66 + rnd() * 0.18), r1 * 0.86, depth - 1, bi, stemId * 3 + i); }
  };
  for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + rnd() * 0.7, sp = 0.20 + rnd() * 0.26; limb([Math.cos(a) * 0.10, Math.sin(a) * 0.10, -0.1], norm([Math.cos(a) * sp, Math.sin(a) * sp, 1]), H * (0.25 + rnd() * 0.06), 0.105, 3, 0, i + 1); }
  // a haze of small leaves and flowers round the end of every twig
  const n = pick(lod, 36, 9, 2), f = pick(lod, 11, 3, 1), L = pick(lod, 0.13, 0.28, 0.66);
  for (const [e, d, bi, id] of ends) {
    const out = norm([e[0], e[1], 0.8]);
    for (let i = 0; i < n + f; i++) {
      const a = fine() * TAU, z = fine() * 2 - 1, q = Math.cbrt(fine()) * 0.56, s = Math.sqrt(1 - z * z), o = [Math.cos(a) * s, Math.sin(a) * s, z * 0.7], c = add(add(e, d, 0.18), o, q), k = (0.74 + fine() * 0.4) * (0.72 + 0.34 * smooth(-0.5, 0.6, z));
      if (i < n) B.blade(c, norm(add(add(o, d, 0.6), UP, 0.1)), norm(add(out, o, 0.6)), L * (0.7 + fine() * 0.6), L * 0.42, [k, k, k * 0.94], bi, 'p' + id % 9, { wide: 0.5, phase: fine() });
      else B.flower(add(c, o, 0.05), norm(add(add(o, out, 0.5), UP, 0.6)), pick(lod, 0.050, 0.10, 0.22), lod ? 3 : 4, bi, [0.9 + k * 0.12, 0.9 + k * 0.12, 1], 0.5);
    }
  }
  return B.done();
}

// ── WHAT GROWS BETWEEN THEM ── a patch of flowers on thin stems, and tufts of bunchgrass bowed by their own seed ──
function flowers(lod) {
  const B = bench(0xf10e, lod), { rnd, fine } = B, n = pick(lod, 74, 34, 0), R = 1.35;
  const clumps = Array.from({ length: 9 }, (_, i) => { const a = i * GOLD, r = R * Math.sqrt((i + 0.4) / 9) * 0.86; return { x: Math.cos(a) * r, y: Math.sin(a) * r, two: rnd() < 0.3, h: 0.34 + rnd() * 0.22, bi: B.branch([Math.cos(a) * r, Math.sin(a) * r, 0], UP, 0.6, 0, 1) }; });
  for (let i = 0; i < n; i++) {
    const c = clumps[i % 9], a = fine() * TAU, r = 0.30 * Math.sqrt(fine()), h = c.h * (0.65 + fine() * 0.5), f = [c.x + Math.cos(a) * r * 0.45, c.y + Math.sin(a) * r * 0.45, -0.01], t = [c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, h], d = norm(add(t, f, -1));
    B.blade(f, d, [Math.cos(a), Math.sin(a), 0], len3(add(t, f, -1)), lod ? 0.016 : 0.008, [0.9, 0.95, 0.8], c.bi, null, { wide: 0.5, fold: 0 });
    B.flower(t, norm(add(UP, [Math.cos(a), Math.sin(a), 0], 0.45)), lod ? 0.055 : 0.040, lod ? 4 : 7, c.bi, c.two ? [0.62, 0.72, 2.6] : WHITE, 0.45);
    if (lod === 0) B.flower(add(t, UP, 0.004), UP, 0.012, 4, c.bi, c.two ? [1.0, 1.4, 0.8] : [0.55, 0.42, 0.5], 1.3);
  }
  const m = pick(lod, 420, 140, 0);
  for (let i = 0; i < m; i++) { const c = clumps[i % 9], a = i * GOLD, r = 0.21 * Math.sqrt(fine()), e = [Math.cos(a), Math.sin(a), 0], k = 1.0 + fine() * 0.5; B.blade([c.x + e[0] * r, c.y + e[1] * r, fine() * 0.16 * (1 - r * 3)], norm(add(e, UP, 0.45 + fine())), UP, pick(lod, 0.10, 0.17, 0), pick(lod, 0.038, 0.07, 0), [k, k, k], c.bi, 'f' + (i % 9), { wide: 0.5, phase: fine() }); }
  return B.done(0.8);   // (to the half metre its card is)
}
function grass(lod) {
  const B = bench(0x64a5, lod), { rnd, fine } = B, H = 0.8, tufts = 5;
  for (let t = 0; t < tufts; t++) {
    const a0 = t * GOLD, r0 = t ? 0.22 + rnd() * 0.34 : 0, cx = Math.cos(a0) * r0, cy = Math.sin(a0) * r0, h = H * (0.74 + rnd() * 0.34), n = pick(lod, 58, 20, 0);
    const bis = Array.from({ length: 5 }, () => B.branch([cx, cy, 0], UP, h, 0, 2));
    for (let i = 0; i < n; i++) {
      const f = Math.sqrt((i + 0.5) / n), a = i * GOLD, e = [Math.cos(a), Math.sin(a), 0], l = h * (0.66 + fine() * 0.42), lean = 0.10 + f * 0.62, k = 0.78 + fine() * 0.44, w = pick(lod, 0.014, 0.030, 0), bi = bis[i % 5], p0 = [cx + e[0] * f * 0.05, cy + e[1] * f * 0.05, -0.01];
      // two lengths, the second bowed over: the blade's root is dark and its tip bleached
      const p1 = add(add(p0, e, l * lean * 0.42), UP, l * 0.62), p2 = add(add(p0, e, l * lean * 0.92), UP, l * (1 - lean * 0.26)), s = [-e[1], e[0], 0], g = (q) => { const v = clamp(q[2] / h, 0, 1), c = k * (0.55 + 0.62 * v); return [c * 1.02, c, c * (0.95 - 0.1 * v)]; };
      for (const p of [add(p0, s, w / 2), add(p0, s, -w / 2), p1, add(p1, s, w / 2), add(p1, s, -w / 2), p2]) B.vert(p, g(p), MAT.leaf, p0, -1, UP, bi, ZERO);
      if (i % 4 === 0) B.blade(lerp3(p2, p1, 0.32), norm(add(p2, p1, -1)), UP, 0.13, lod ? 0.036 : 0.022, [1.2 * k, 1.12 * k, 0.95 * k], bi, null, { wide: 0.5 });   // its seed head
    }
  }
  return B.done();
}

// ── THE TABLE ───────────────────────────────────────────────────────────────────────────────────
// Every mesh this kit grows, in the order the layer keeps them. form: the growth form it's one of. near and far: how close
// (tiles) it's drawn in full and how far the coarse one goes before the card has it. rc, zc: the disc its record carries.
// glow: how much light its thin parts let through. soft: it has no low level (its card is flora-draw.js's own).
const KINDS = [
  { id: 'saguaro_young', form: 'columnar', near: 2, far: 10, rc: 0.6, zc: 4, glow: 0.7, grow: (l) => saguaro(SAGUARO.young, l) },
  { id: 'saguaro', form: 'columnar', near: 2, far: 10, rc: 0.9, zc: 4, glow: 0.7, grow: (l) => saguaro(SAGUARO.prime, l) },
  { id: 'saguaro_old', form: 'columnar', near: 2, far: 10, rc: 1, zc: 4, glow: 0.7, grow: (l) => saguaro(SAGUARO.old, l) },
  { id: 'prickly_pear_a', form: 'paddle', near: 1.3, far: 6, rc: 0.6, zc: 0.6, glow: 0.7, grow: (l) => paddle(0x9ead, l, 0.55) },
  { id: 'prickly_pear_b', form: 'paddle', near: 1.3, far: 6, rc: 0.6, zc: 0.6, glow: 0.7, grow: (l) => paddle(0x9ec7, l, 1.05) },
  { id: 'cholla_a', form: 'cholla', near: 1.4, far: 6, rc: 0.6, zc: 1.1, glow: 1, grow: (l) => cholla(0xc401, l) },
  { id: 'cholla_b', form: 'cholla', near: 1.4, far: 6, rc: 0.6, zc: 1.1, glow: 1, grow: (l) => cholla(0xc417, l) },
  { id: 'barrel', form: 'barrel', near: 1.3, far: 6, rc: 0.4, zc: 0.6, glow: 0.9, grow: barrel },
  { id: 'agave', form: 'rosette', near: 1.3, far: 6, rc: 0.8, zc: 0.4, glow: 0.7, grow: (l) => agave(l, false) },
  { id: 'agave_bloom', form: 'rosette', near: 1.3, far: 8, rc: 0.8, zc: 0.4, glow: 0.7, grow: (l) => agave(l, true) },
  { id: 'yucca', form: 'yucca', near: 1.4, far: 7, rc: 0.6, zc: 1, glow: 0.7, grow: yucca },
  { id: 'joshua_a', form: 'joshua', near: 2, far: 11, rc: 1.4, zc: 4, glow: 0.7, grow: (l) => joshua(0x7051, l) },
  { id: 'joshua_b', form: 'joshua', near: 2, far: 11, rc: 1.4, zc: 4, glow: 0.7, grow: (l) => joshua(0x7058, l) },
  { id: 'ocotillo', form: 'ocotillo', near: 1.6, far: 8, rc: 1.2, zc: 2.4, glow: 0.9, grow: ocotillo },
  { id: 'organpipe', form: 'organpipe', near: 1.6, far: 8, rc: 1, zc: 2, glow: 0.7, grow: organpipe },
  { id: 'hedgehog', form: 'hedgehog', near: 1, far: 5, rc: 0.3, zc: 0.2, glow: 0.9, grow: hedgehog },
  { id: 'sotol', form: 'sotol', near: 1.4, far: 7, rc: 0.9, zc: 0.7, glow: 0.8, grow: sotol },
  { id: 'ribs', form: 'ribs', near: 1.6, far: 7, rc: 0.5, zc: 2, glow: 0.3, grow: ribs },
  { id: 'paloverde', form: 'paloverde', near: 2.6, far: 12, rc: 1.9, zc: 3.4, glow: 1, grow: paloverde },
  { id: 'flowers', form: 'flowers', near: 1.1, far: 4, rc: 1.2, zc: 0.3, glow: 1, soft: 1, grow: flowers },
  { id: 'grass', form: 'grass', near: 1.1, far: 4, rc: 0.6, zc: 0.4, glow: 1, soft: 1, grow: grass },
];
/** The layer's meshes go on past the trees: the first of these is DESERT_BASE. */
export const DESERT_BASE = TREE_MESHES, DESERT_KINDS = KINDS, ALL_MESHES = TREE_MESHES + KINDS.length;
/** What the layer needs to light one: no bark, and how much light its petals, spines and blades let through. */
export const desertBark = (v) => ({ layer: -1, across: 1, up: 1, col: [0.5, 0.45, 0.4], moss: 0, glow: KINDS[v - DESERT_BASE].glow });

// Which of a form's meshes a species' variant is: a plant's three cards are three sizes, smallest first (windshield.js
// floraCard), so a saguaro's are a young one, one in its prime and an old one, and the biggest agave is the one in flower.
const PICK = { columnar: [0, 1, 2], paddle: [3, 4, 3], cholla: [5, 6, 5], rosette: [8, 8, 9], joshua: [11, 12, 11] };
KINDS.forEach((k, i) => { if (!PICK[k.form]) PICK[k.form] = [i, i, i]; });
/** The growth forms whose far card is painted off their own plant (glass/flora-draw.js). */
export const DESERT_FORMS = [...new Set(KINDS.filter((k) => !k.soft).map((k) => k.form))];
/** The kind (an index into DESERT_KINDS) a form's variant v is grown as, or -1 for a form this kit doesn't grow. */
export const desertKind = (form, v = 0) => (PICK[form] ? PICK[form][((v | 0) % 3 + 3) % 3] : -1);

/** Grow one: v is a mesh (DESERT_BASE and up), lod 0 near, 1 far, 2 the card's and the shadow's. As growTree returns. */
export const growDesert = (v, lod = 0) => KINDS[v - DESERT_BASE].grow(lod);

const LOW = new Map();
const lowOf = (v) => { let t = LOW.get(v); if (!t) LOW.set(v, t = growDesert(v, KINDS[v - DESERT_BASE].soft ? 1 : 2)); return t; };
const SHADE = new Map();
/** What one casts: the low level's triangles, x y z in metres about its foot, made once (gl/tree-shade.js treeShade). */
export function desertShade(v) {
  let s = SHADE.get(v);
  if (!s) {
    const { data, verts } = lowOf(v);
    s = new Float32Array(verts * 3);
    for (let i = 0; i < verts; i++) { s[i * 3] = data[i * TREE_STRIDE]; s[i * 3 + 1] = data[i * TREE_STRIDE + 1]; s[i * 3 + 2] = Math.max(0, data[i * TREE_STRIDE + 2]); }
    SHADE.set(v, s);
  }
  return s;
}
// The far card: the low level seen from the side, furthest face first, each face one flat tone, lit from the upper left as the
// rest of the scatter is. col(rgb, k) is the caller's colour, night and fog already in it. False for a form it has none of.
const CARDS = new Map();
export function paintDesert(g, x, by, S, p, col) {
  const i = desertKind(p.form, p.v);
  if (i < 0 || KINDS[i].soft) return false;
  let F = CARDS.get(i);
  if (!F) {
    const { data: D, verts } = lowOf(DESERT_BASE + i);
    F = [];
    const LX = -0.55, LY = -0.62, LZ = 0.56;   // toward the light: left, toward the eye, up
    for (let k = 0; k < verts; k += 3) {
      const a = k * TREE_STRIDE, b = a + TREE_STRIDE, c = b + TREE_STRIDE, mat = D[a + 6];
      let n = cross([D[b] - D[a], D[b + 1] - D[a + 1], D[b + 2] - D[a + 2]], [D[c] - D[a], D[c + 1] - D[a + 1], D[c + 2] - D[a + 2]]);
      if (len3(n) < 1e-9) continue;
      n = norm(n);
      if (n[1] > 0) { if (mat === MAT.skin || mat === MAT.skinA) { const o = [D[a + 15], D[a + 16], D[a + 17]]; if (o[1] > 0.25) continue; } n = [-n[0], -n[1], -n[2]]; }   // the eye is at -y: a skin's far side is never seen
      const l = n[0] * LX + n[1] * LY + n[2] * LZ, tone = l > 0.62 ? 1.16 : l > 0.30 ? 0.98 : l > 0 ? 0.78 : 0.60;
      F.push({ y: D[a + 1] + D[b + 1] + D[c + 1], q: [D[a], D[a + 2], D[b], D[b + 2], D[c], D[c + 2]], m: [D[a + 3], D[a + 4], D[a + 5]], k: tone * (0.6 + 0.4 * (mat === MAT.skin || mat === MAT.skinA ? D[a + 9] : 1)), acc: mat === MAT.petal || mat === MAT.skinA, petal: mat === MAT.petal,
        r: Math.max(Math.hypot(D[a] - D[b], D[a + 2] - D[b + 2]), Math.hypot(D[b] - D[c], D[b + 2] - D[c + 2]), Math.hypot(D[c] - D[a], D[c + 2] - D[a + 2])) / 2 });
    }
    F.sort((a, b) => b.y - a.y);
    CARDS.set(i, F);
  }
  const s = S * p.scale, A = p.accent || p.rgb;
  for (const f of F) {
    if (f.petal && !p.accent) continue;   // a plant with no second colour has no flowers
    const c = f.acc ? A : p.rgb, css = col([Math.min(255, c[0] * f.m[0]), Math.min(255, c[1] * f.m[1]), Math.min(255, c[2] * f.m[2])], f.k), q = f.q;
    // let out half a pixel from its middle, so no seam shows between one face and the next
    const mx = (q[0] + q[2] + q[4]) / 3, my = (q[1] + q[3] + q[5]) / 3, e = s + 0.5 / Math.max(0.02, f.r);
    g.fillStyle = css; g.beginPath(); g.moveTo(x + mx * s + (q[0] - mx) * e, by - my * s - (q[1] - my) * e); g.lineTo(x + mx * s + (q[2] - mx) * e, by - my * s - (q[3] - my) * e); g.lineTo(x + mx * s + (q[4] - mx) * e, by - my * s - (q[5] - my) * e); g.closePath(); g.fill();
  }
  return true;
}
