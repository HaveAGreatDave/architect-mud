// GL CORE · BARK (docs/proposals/park-trees.md "Bark and leaves up close"): what a grown tree's trunk and boughs are
// covered in, painted by the same painter as the walls' detail (families.js) and held in an array of its own
// (barkTextures in detail.js).
//
//   paintBark(name, N) -> { a: Uint8Array(N*N*4) }
//     r = albedo multiplier / 2, g and b = the tangent-space normal's x and y, a = height
//     u runs round the trunk, v up it, so a ridge runs along v
//
// ⚠ THESE DRAW LAYOUT, as the grounds do and the walls' layers don't: a plate here is a plate. gl/tree-kit.js lays a
// whole number of repeats round each branch, so nothing is cut at the seam.
// ⚠ BOLD SHAPES, FLAT TOPS, DARK GAPS. The game is inked and painted: a furrow is a clear dark line and a plate is one
// tone, so it still reads at ten metres and under the comic lines. Fine photo grain just greyed the trunk.
import { hash, vnoise, fbm, sstep, paintLayer } from './families.js';

// The layers, in the order they sit in the array. The layer number is what a tree's mesh asks for (tree-kit.js BARK_OF).
export const BARK_FAMILIES = ['ridged', 'smooth', 'scaly', 'woven'];

const TAU = Math.PI * 2, wrap = (i, p) => ((i % p) + p) % p;
// The nearest of one jittered point a cell on a `px` by `py` grid, and how much nearer it is than the next: 0 on the
// line between two. The grid's own cells are the shape of the plates: 7 round by 3 up is a plate over twice as tall as wide.
function plates(u, v, px, py, s, j = 0.8) {
  const x = u * px, y = v * py, i = Math.floor(x), k = Math.floor(y);
  let a = 9, b = 9, id = 0, dx = 0, dy = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = wrap(i + di, px), cj = wrap(k + dj, py);
    const qx = i + di + 0.5 + (hash(ci, cj, s) - 0.5) * j - x, qy = k + dj + 0.5 + (hash(ci, cj, s + 7) - 0.5) * j - y, d = Math.hypot(qx, qy);
    if (d < a) { b = a; a = d; id = hash(ci, cj, s + 13); dx = -qx; dy = -qy; } else if (d < b) b = d;
  }
  return { d: a, gap: b - a, id, dx, dy };
}

// Furrows running up the trunk, `n` to a repeat, each wandering by itself: `swing(k)` gives furrow k's [how far it swings in
// ridge widths, how many times in a repeat, where it starts]. Hands back how far the nearest is, in ridge widths, which
// ridge this is and how far across it.
function furrows(x, v, n, swing) {
  let left = -9, right = 9, id = 0;
  for (let i = -2; i <= n + 1; i++) {
    const [a, f, p] = swing(wrap(i, n)), at = i + 0.5 + a * Math.sin((v * f + p) * TAU);
    if (at <= x) { if (at > left) { left = at; id = wrap(i, n); } } else if (at < right) right = at;
  }
  return { gap: Math.min(x - left, right - x), id, across: (x - left) / Math.max(1e-3, right - left), wide: right - left };
}

const PAINT = {
  // OAK, LIME, PLANE: long ridges between deep furrows that wander, part and meet, each ridge broken across at its own heights
  ridged: { bump: 3.0, at(u, v) {
    const n = 8, x = u * n + (fbm(u, v, 5, 3, 301) - 0.5) * 0.60 + (vnoise(u, v, 34, 20, 302) - 0.5) * 0.20;
    const F = furrows(x, v, n, (k) => [0.10 + 0.24 * hash(k, 1, 303), 1 + Math.floor(hash(k, 2, 303) * 2), hash(k, 3, 303)]);
    // a furrow opens and closes as it climbs, so a ridge here is joined to its neighbour there
    const open = 0.25 + 1.25 * sstep(0.22, 0.72, vnoise(u, v, 8, 5, 309));
    // the breaks across a ridge: three to a repeat, slanting, at heights of its own
    const t = v * 3 + hash(F.id, 4, 303) + (F.across - 0.5) * (hash(F.id, 5, 303) - 0.5) * 0.6 + (fbm(u, v, 11, 2, 304) - 0.5) * 0.35;
    // (one tone a ridge: a tone of its own above each break showed as a ruled line wherever the break was too faint to cover it)
    const e = Math.abs(t - Math.round(t)), id = hash(F.id, 1, 305), deep = hash(wrap(Math.round(t), 3), F.id, 306);
    const furrow = 1 - sstep(0.07 * open, 0.22 * open, F.gap), split = (1 - sstep(0.014, 0.070, e)) * sstep(0.25, 0.75, deep) * (1 - furrow);
    const grain = vnoise(x / n, v, 64, 8, 307) - 0.5, worn = fbm(u, v, 9, 3, 308) - 0.5, crown = Math.min(1, F.gap / 0.42);
    return { h: (0.44 + 0.24 * crown + 0.14 * (id - 0.5) + 0.10 * grain) * (1 - furrow) + 0.05 * furrow - 0.26 * split,
      c: (1.14 + 0.30 * (id - 0.5) + 0.26 * worn + 0.22 * grain) * (1 - furrow) + 0.34 * furrow - 0.62 * split };
  } },
  // POPLAR: smooth pale skin with rows of dark diamonds, and a few long cracks where the trunk has outgrown it
  smooth: { bump: 2.4, at(u, v) {
    const skin = fbm(u, v, 5, 3, 311) - 0.5, band = vnoise(u, v, 3, 22, 312) - 0.5;
    let dia = 0;
    for (const [px, py, s, keep] of [[5, 7, 313, 0.34], [10, 13, 314, 0.17]]) {
      const x = u * px, y = v * py, i = Math.floor(x), k = Math.floor(y);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ci = wrap(i + di, px), cj = wrap(k + dj, py);
        if (hash(ci, cj, s) > keep) continue;
        const r = 0.12 + 0.24 * hash(ci, cj, s + 1) ** 1.5, qx = Math.abs(x - (i + di + 0.25 + 0.5 * hash(ci, cj, s + 2))), qy = Math.abs(y - (k + dj + 0.25 + 0.5 * hash(ci, cj, s + 3)));
        dia = Math.max(dia, 1 - sstep(r * 0.68, r, qx * 0.8 + qy + (vnoise(u, v, 40, 40, 317) - 0.5) * 0.10));
      }
    }
    const w = u + (fbm(u, v, 4, 3, 315) - 0.5) * 0.16, f = Math.abs(w * 4 - Math.round(w * 4)) * 2, on = sstep(0.42, 0.60, vnoise(u, v, 4, 5, 316));
    const crack = (1 - sstep(0.05, 0.20, f)) * on;
    const dark = Math.max(dia, crack);
    return { h: 0.60 + 0.12 * skin + 0.05 * band - 0.42 * dark, c: 1.08 + 0.26 * skin + 0.12 * band - 0.62 * dark };
  } },
  // FIR, PINE: scales lapping one over the next, each lifting at its lower edge, dark lines between them
  scaly: { bump: 2.8, at(u, v) {
    const wx = (fbm(u, v, 8, 3, 321) - 0.5) * 0.10 + (vnoise(u, v, 30, 24, 326) - 0.5) * 0.022, wy = (fbm(u, v, 8, 3, 322) - 0.5) * 0.10 + (vnoise(u, v, 24, 30, 327) - 0.5) * 0.022;
    const P = plates(u + wx + 0.4 / 8, v + wy, 8, 5, 323, 0.9), wide = 0.06 + 0.20 * vnoise(u, v, 7, 7, 325), gap = 1 - sstep(wide * 0.35, wide, P.gap), flake = vnoise(u + wx, v + wy, 34, 20, 324) - 0.5;
    // (v runs up the trunk, so the lower half of a scale is the side that lifts)
    const lift = Math.max(-0.5, Math.min(0.5, -P.dy * 0.9));
    return { h: (0.54 + 0.34 * lift + 0.16 * (P.id - 0.5) + 0.12 * flake) * (1 - gap) + 0.05 * gap,
      c: (1.12 + 0.50 * (P.id - 0.5) + 0.34 * lift + 0.20 * flake) * (1 - gap) + 0.36 * gap };
  } },
  // WILLOW: thick rounded ridges whose furrows swing against their neighbours, so they meet and part in a loose net
  woven: { bump: 3.2, at(u, v) {
    const n = 8, y = v + (fbm(u, v, 3, 3, 331) - 0.5) * 0.34, x = u * n + (fbm(u, v, 7, 3, 332) - 0.5) * 0.70 + (vnoise(u, v, 34, 20, 338) - 0.5) * 0.16;
    const open = 0.35 + 1.0 * sstep(0.20, 0.70, vnoise(u, v, 8, 6, 339));
    const F = furrows(x, y, n, (k) => [(k & 1 ? 1 : -1) * (0.22 + 0.24 * hash(k, 1, 333)), 2, 0.22 * hash(k, 2, 333)]);
    const furrow = 1 - sstep(0.07 * open, 0.24 * open, F.gap), top = Math.min(1, F.gap / 0.55), grain = vnoise(x / n, v, 52, 7, 334) - 0.5, worn = fbm(u, v, 8, 3, 335) - 0.5;
    const t = v * 4 + hash(F.id, 3, 333) + (fbm(u, v, 10, 2, 336) - 0.5) * 0.5, e = Math.abs(t - Math.round(t)), split = (1 - sstep(0.02, 0.07, e)) * (hash(wrap(Math.round(t), 4), F.id, 337) > 0.45 ? 0.8 : 0) * (1 - furrow);
    return { h: (0.34 + 0.44 * top + 0.12 * grain) * (1 - furrow) + 0.05 * furrow - 0.20 * split,
      c: (1.10 + 0.20 * (top - 0.5) + 0.26 * grain + 0.30 * worn + 0.16 * (hash(F.id, 5, 333) - 0.5)) * (1 - furrow) + 0.34 * furrow - 0.40 * split };
  } },
};

/** One bark's layer at N by N; N is a power of two (the mips). */
export function paintBark(name, N = 256) {
  if (!PAINT[name]) throw new Error('bark: no painter for ' + name);
  return paintLayer(PAINT[name], N, 1);
}
