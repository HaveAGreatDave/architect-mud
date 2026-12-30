// GL CORE · MATERIAL DETAIL: THE FAMILIES AND THEIR PAINTERS (docs/proposals/material-detail.md).
//
// A detail layer is the grain of a material up close: the sand in a brick, the aggregate in concrete, the streaks in
// brushed steel. It never draws layout (no joints, no courses, no planks), because the base it lies over (a facade's
// palette tile, a room's painted material) is stretched to fit each face, and courses of its own would never line up
// with the base's. It's tiled in world metres and faded out with distance.
//
// Each painter is a pure function of its size: typed arrays, no canvas, no DOM, so a worker, the page and the gate
// (scripts/gl/detail-smoke.mjs) all get the same texels. Every pattern wraps, since the layer is sampled with REPEAT.
//
//   paintFamily(name, N)  -> { a: Uint8Array(N*N*4) }
//     r = albedo multiplier / 2 (128 is "no change"), g and b = the tangent-space normal's x and y (128 flat; x along
//     the columns, u, and y along the rows, v), a = height
// ⚠ ONE RGBA LAYER, NOT A COLOUR ONE AND A NORMAL ONE. The facade shader (gl/context.js) is at WebGL2's guaranteed 16
// samplers with this one array; a second didn't link.
//
// ⚠ THE MULTIPLIER IS CENTRED ON 1. It darkens and lightens about the base's own colour and never shifts its mean, or
// every facade in the city changes tone when the setting goes on. paintFamily recentres it after painting, and the
// gate fails a layer whose mean is more than 1% off.

import { GROUND_LAYERS } from '../../../../../../shared/ground-palette.js';

// The layers, in the order they sit in the texture arrays.
export const DETAIL_FAMILIES = ['brick', 'stone', 'concrete', 'render', 'metal', 'plate', 'timber', 'tile', 'gravel', 'asphalt', 'pile', 'weave'];

// How many metres one repeat covers. The shader works in GLASS tiles, so `detailRepeats` turns this into a whole
// number of repeats a tile: the window moves in whole tiles, and a whole number keeps the grain still as it does.
export const DETAIL_METRES = { brick: 1.2, stone: 2.2, concrete: 1.8, render: 1.5, metal: 1.0, plate: 1.5, timber: 1.2, tile: 0.9, gravel: 1.0, asphalt: 1.0, pile: 0.36, weave: 0.16 };

// GLASS's material families (windshield.js MAT_BRDF) to a detail family, or null for none. Every MAT_BRDF row needs an
// entry here, null on purpose where it has none; the gate fails a row that's missing.
//   glass, frost, chrome: a reflection, and grain on it reads as a dirty mirror
//   marble: polished, its veining is its look; lattice: its holes are its look; bale: straw has no hard grain
export const GLASS_DETAIL = {
  'window grid': 'render', plain: 'render', stucco: 'render',
  brick: 'brick', stone: 'stone', deco: 'stone', concrete: 'concrete',
  metal: 'metal', struct: 'metal', pump: 'metal', brass: 'metal', plate: 'plate',
  timber: 'timber', tile: 'tile', gravel: 'gravel',
  glass: null, frost: null, chrome: null, marble: null, lattice: null, bale: null,
};

// Whole repeats a tile for a family, from its metres and the tile's size in metres.
export const detailRepeats = (fam, tileM) => Math.max(1, Math.round(tileM / (DETAIL_METRES[fam] || 1.5)));

// ── NOISE THAT WRAPS ─────────────────────────────────────────────────────────────────────────────
// A 32-bit hash with murmur3's finaliser (an FNV-style mix alone clusters keys that differ in a last digit).
export function hash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const wrap = (i, p) => ((i % p) + p) % p;
const fade = (t) => t * t * (3 - 2 * t);
// Value noise at (u, v) in [0, 1), `px` by `py` cells across the layer, wrapping at its edges. 0..1.
export function vnoise(u, v, px, py, s) {
  const x = u * px, y = v * py, i = Math.floor(x), j = Math.floor(y), fx = fade(x - i), fy = fade(y - j);
  const i0 = wrap(i, px), i1 = wrap(i + 1, px), j0 = wrap(j, py), j1 = wrap(j + 1, py);
  const a = hash(i0, j0, s), b = hash(i1, j0, s), c = hash(i0, j1, s), d = hash(i1, j1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// Octaves of it, each twice the cells of the last, so every one still wraps. 0..1, mean about 0.5.
export function fbm(u, v, p, oct, s, py = p) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) { sum += amp * vnoise(u, v, p << o, py << o, s + o * 101); norm += amp; amp *= 0.5; }
  return sum / norm;
}
// The distance to the nearest of one jittered point a cell, `p` cells a side, wrapping; and that point's own hash.
export function worley(u, v, p, s) {
  const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
  let best = 9, id = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = wrap(i + di, p), cj = wrap(j + dj, p);
    const qx = i + di + hash(ci, cj, s), qy = j + dj + hash(ci, cj, s + 7);
    const d = Math.hypot(qx - x, qy - y);
    if (d < best) { best = d; id = hash(ci, cj, s + 13); }
  }
  return { d: best, id };
}
// The nearest point's offset, its hash and how much nearer it is than the next one (0 on the line between two).
function cells(u, v, p, s) {
  const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
  let best = 9, next = 9, id = 0, dx = 0, dy = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = wrap(i + di, p), cj = wrap(j + dj, p);
    const qx = i + di + 0.1 + 0.8 * hash(ci, cj, s) - x, qy = j + dj + 0.1 + 0.8 * hash(ci, cj, s + 7) - y, d = Math.hypot(qx, qy);
    if (d < best) { next = best; best = d; id = hash(ci, cj, s + 13); dx = -qx; dy = -qy; } else if (d < next) next = d;
  }
  return { d: best, gap: next - best, id, dx, dy };
}
export const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ── THE PAINTERS ─────────────────────────────────────────────────────────────────────────────────
// Each returns { h, c } for a texel at (u, v): its height (0..1, about 0.5) and its albedo multiplier (about 1), and
// carries `bump`, the normal's strength in height per texel across the layer.
const PAINT = {
  // fired clay: sand grit, a soft mottle across a brick's face, and the odd pit
  brick: { bump: 5.0, at(u, v) {
    const mott = fbm(u, v, 6, 3, 11), grit = vnoise(u, v, 96, 96, 12), pit = sstep(0.82, 0.93, vnoise(u, v, 40, 40, 13));
    return { h: 0.5 + 0.25 * (mott - 0.5) + 0.3 * (grit - 0.5) - 0.45 * pit, c: 1 + 0.22 * (mott - 0.5) + 0.12 * (grit - 0.5) - 0.3 * pit };
  } },
  // ashlar limestone: soft weathering, a fine tooling grain, shell pits, and faint streaks run down by the rain
  stone: { bump: 3.5, at(u, v) {
    const soft = fbm(u, v, 4, 4, 21), fine = vnoise(u, v, 128, 128, 22), pit = sstep(0.86, 0.95, vnoise(u, v, 56, 56, 23));
    const streak = fbm(u, v, 24, 2, 24, 2);
    return { h: 0.5 + 0.35 * (soft - 0.5) + 0.15 * (fine - 0.5) - 0.35 * pit, c: 1 + 0.14 * (soft - 0.5) + 0.05 * (fine - 0.5) - 0.18 * pit - 0.1 * (streak - 0.5) };
  } },
  // cast concrete: the aggregate as a speckle, blowholes, and the cement's own mottle
  concrete: { bump: 4.0, at(u, v) {
    const mott = fbm(u, v, 4, 3, 31), agg = vnoise(u, v, 160, 160, 32), hole = sstep(0.88, 0.96, vnoise(u, v, 28, 28, 33));
    const speck = agg > 0.8 ? 0.12 : agg < 0.18 ? -0.1 : 0;
    return { h: 0.5 + 0.2 * (mott - 0.5) + 0.25 * (agg - 0.5) - 0.6 * hole, c: 1 + 0.16 * (mott - 0.5) + speck - 0.35 * hole };
  } },
  // render and paint on block: a sponge-float finish, ridged, and a faint unevenness in the paint
  render: { bump: 3.0, at(u, v) {
    const sponge = 1 - Math.abs(2 * fbm(u, v, 20, 3, 41) - 1), even = fbm(u, v, 3, 3, 42);
    return { h: 0.5 + 0.4 * (sponge - 0.5), c: 1 + 0.08 * (even - 0.5) + 0.05 * (sponge - 0.5) };
  } },
  // painted or brushed steel: fine streaks running up the sheet, and a few soft dents
  metal: { bump: 1.6, at(u, v) {
    const streak = vnoise(u, v, 256, 4, 51), dent = fbm(u, v, 3, 2, 52);
    return { h: 0.5 + 0.18 * (streak - 0.5) + 0.3 * (dent - 0.5), c: 1 + 0.07 * (streak - 0.5) + 0.04 * (dent - 0.5) };
  } },
  // riveted plate: the steel's grain and rust pitting eaten into it
  plate: { bump: 3.2, at(u, v) {
    const streak = vnoise(u, v, 192, 6, 61), rust = fbm(u, v, 10, 3, 62), pit = sstep(0.8, 0.92, vnoise(u, v, 64, 64, 63)) * sstep(0.45, 0.7, rust);
    return { h: 0.5 + 0.12 * (streak - 0.5) + 0.2 * (rust - 0.5) - 0.5 * pit, c: 1 + 0.05 * (streak - 0.5) - 0.16 * (rust - 0.5) - 0.3 * pit };
  } },
  // weathered board: grain running up the board, wavering, with the odd dry crack along it
  timber: { bump: 4.0, at(u, v) {
    const warp = fbm(u, v, 3, 2, 71) - 0.5, g = vnoise(u + warp * 0.08, v, 56, 3, 72), crack = sstep(0.9, 0.97, vnoise(u + warp * 0.08, v, 28, 2, 73));
    return { h: 0.5 + 0.35 * (g - 0.5) - 0.5 * crack, c: 1 + 0.24 * (g - 0.5) - 0.3 * crack };
  } },
  // glazed ceramic: nearly flat, a fine crazing in the glaze and a slight waviness
  tile: { bump: 1.2, at(u, v) {
    const wave = fbm(u, v, 3, 2, 81), craze = 1 - sstep(0.0, 0.035, Math.abs(fbm(u, v, 10, 3, 82) - 0.5));
    return { h: 0.5 + 0.25 * (wave - 0.5) - 0.2 * craze, c: 1 - 0.08 * craze + 0.03 * (wave - 0.5) };
  } },
  // a built-up roof's gravel: round stones packed together, each its own shade
  gravel: { bump: 6.0, at(u, v) {
    const w = worley(u, v, 40, 91), stone = 1 - Math.min(1, w.d / 0.62);
    return { h: 0.2 + 0.7 * stone * stone, c: 1 + 0.3 * (w.id - 0.5) - 0.25 * (1 - stone) };
  } },
  // a road's wearing course: broken stone of two sizes rolled into tar, each its own grey, the tar dark between them.
  // Only the street kit's lane reads it (gl/core/glsl/street.js)
  asphalt: { bump: 2.4, at(u, v) {
    const A = shards(u, v, 46, 191, 0.55, 0.10, 0.36), B = shards(u, v, 82, 192, 0.80, 0.08, 0.32), tar = fbm(u, v, 9, 3, 193) - 0.5;
    const S = A.k > 0 ? A : B, up = S === A ? 0.62 : 0.46;
    return { h: (0.24 + 0.16 * tar) * (1 - S.k) + S.k * (up + 0.26 * S.top), c: (0.70 + 0.30 * tar) * (1 - S.k) + S.k * (0.88 + 0.52 * S.id + 0.16 * (S.top - 0.5)) };
  } },
  // cut pile: tufts of twisted yarn about 8 mm across standing side by side, each domed, dark down between them, and each
  // end burst into fibres. Carpets, rugs and (at a finer scale) velvet; its height is what gl/interiors.js marches into
  pile: { bump: 2.6, at(u, v) {
    const w = cells(u, v, 44, 201), fib = vnoise(u, v, 128, 128, 202) - 0.5, dome = 1 - sstep(0.08, 0.72, w.d), split = sstep(0.0, 0.22, w.gap);
    const h = (0.16 + 0.70 * dome * (0.75 + 0.25 * split)) * (0.80 + 0.32 * w.id) + 0.10 * fib;
    return { h, c: 0.70 + 0.42 * dome + 0.16 * (w.id - 0.5) + 0.14 * fib };
  } },
  // a plain weave: warp over weft over warp, each yarn round, dipping where it goes under, a shade of its own, twisted
  weave: { bump: 2.8, at(u, v) {
    const n = 40, x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, over = (i + j) % 2 === 0;
    const across = Math.sin(Math.PI * (over ? fx : fy)), along = Math.sin(Math.PI * (over ? fy : fx));
    const yarn = hash(over ? i : j, over ? 1 : 2, 211) - 0.5, slub = vnoise(u, v, over ? 40 : 6, over ? 6 : 40, 212) - 0.5, tw = vnoise(u, v, 128, 128, 213) - 0.5;
    return { h: 0.14 + 0.66 * across * (0.55 + 0.45 * along) + 0.10 * slub + 0.06 * tw, c: 0.80 + 0.26 * across * (0.6 + 0.4 * along) + 0.14 * yarn + 0.16 * slub + 0.08 * tw };
  } },
};

// ── THE GROUNDS (gl/floor.js, RENDER_TUNE.glGroundTex) ─────────────────────────────────────────
// An array of their own (groundTextures in detail.js), about 2.8 m to the repeat, in GROUND_LAYERS order. Unlike the
// walls' these do draw layout, since nothing lies under them: a stone here is a stone. Drawn bold, in clear shapes with
// dark gaps, because the game is inked and photo grain would sit under it like dirt on the lens. Their height is
// levelled to a mean of 0.5, since the floor lets it decide who wins a seam.
// ⚠ NOTHING BROADER THAN A BIG STONE. Ash drifts and worn patches painted in here came round every 2.8 m, and from a low
// flight the ground was wallpaper. The floor thins a layer out in patches off the world's own noise instead (groundTap's
// k), and the gate fails a layer whose eighths differ much.
// Angular broken stones, one to a cell of the `p` grid: `keep` of the cells hold one, split off its neighbours along
// straight edges and shrunk by its own amount, its top tilted its own way. { k: how much stone is here, top, id }.
function shards(u, v, p, s, keep, small = 0.06, big = 0.42) {
  const w = cells(u, v, p, s), r1 = hash(Math.floor(w.id * 65536), 1, s), r2 = hash(Math.floor(w.id * 65536), 2, s), a = r2 * 6.2832;
  if (w.id > keep) return { k: 0, top: 0, id: r1 };
  const g = small + (big - small) * r1 * r1;
  return { k: sstep(g, g + 0.10, w.gap), foot: sstep(g - 0.16, g, w.gap), top: 0.5 + 0.5 * (w.dx * Math.cos(a) + w.dy * Math.sin(a)), id: r1 };
}
// Lumps of clinker, at most one to a cell of the `p` grid: a jagged round, domed, `lo` to `hi` of a cell across its radius.
// { k: how much lump is here, top: its dome, foot: the hollow scoured round it, tail: the ash lying in its lee (+u), id }.
function lumps(u, v, p, s, keep, lo, hi) {
  const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
  let q = 9, id = 0, tail = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = wrap(i + di, p), cj = wrap(j + dj, p);
    if (hash(ci, cj, s) > keep) continue;
    const n = hash(ci, cj, s + 1), m = hash(ci, cj, s + 2), r = lo + (hi - lo) * n * n;
    const rx = (x - (i + di + 0.12 + 0.76 * hash(ci, cj, s + 3))) / r, ry = (y - (j + dj + 0.12 + 0.76 * hash(ci, cj, s + 4))) / r, a = Math.atan2(ry, rx) + m * 6.2832;
    const d = Math.hypot(rx, ry * (1 + 0.35 * m)) / (1 + 0.10 * Math.sin(2 * a + n * 31) + 0.08 * Math.sin(3 * a) + 0.05 * Math.sin(7 * a + n * 9) + 0.05 * Math.sin(11 * a + m * 17));
    if (d < q) { q = d; id = m; }
    if (rx > 0.4 && rx < 2.2) tail = Math.max(tail, (1 - (rx - 0.4) / 1.8) * (1 - sstep(0.35, 0.95, Math.abs(ry))));
  }
  const k = 1 - sstep(0.90, 1.0, q);
  return { k, top: Math.max(0, 1 - q * q), foot: (1 - sstep(1.0, 1.42, q)) * (1 - k), tail: tail * (1 - k), id };
}
// Blades of grass, one to a cell, each a tapering stroke that rises to its tip and leans with its neighbours.
// The highest blade over this point: { h, id }.
function blades(u, v, p, s, lean) {
  const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
  let h = 0, id = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = wrap(i + di, p), cj = wrap(j + dj, p), k = hash(ci, cj, s + 3), a = lean + (hash(ci, cj, s + 2) - 0.5) * 2.4;
    const rx = x - (i + di + hash(ci, cj, s)), ry = y - (j + dj + hash(ci, cj, s + 1)), ca = Math.cos(a), sa = Math.sin(a), len = 0.62 + 0.36 * k;
    const t = (rx * ca + ry * sa) / len;
    if (t < 0 || t > 1) continue;
    const off = Math.abs(-rx * sa + ry * ca + 0.10 * (k - 0.5) * t * t * 4), wide = 0.17 * (1 - t * 0.85);
    if (off > wide) continue;
    const b = (0.35 + 0.65 * t) * (0.55 + 0.45 * k) * (1 - 0.45 * (off / wide));
    if (b > h) { h = b; id = k; }
  }
  return { h, id };
}
const GROUND = {
  // blades that lean with their neighbours, three depths of them
  turf: { bump: 1.9, at(u, v) {
    const lean = fbm(u, v, 8, 2, 101) * 12.566;
    const a = blades(u, v, 30, 103, lean), b = blades(u, v, 41, 113, lean + 0.7), c = blades(u, v, 57, 123, lean - 0.6);
    const lo = Math.max(b.h * 0.78, c.h * 0.6), top = a.h > lo, h = top ? a.h : lo, id = top ? a.id : b.id;
    return { h: 0.12 + 0.88 * h, c: 0.66 + 0.74 * h + 0.22 * (id - 0.5) * (h > 0.05 ? 1 : 0) };
  } },
  // packed earth: clods, a fine grit, and broken stones of every size sunk in it, each its own shade with a dark foot
  soil: { bump: 2.6, at(u, v) {
    const wx = (fbm(u, v, 24, 2, 137) - 0.5) * 0.012, clod = fbm(u, v, 9, 4, 131), grit = vnoise(u, v, 150, 150, 132), crumb = sstep(0.52, 0.64, fbm(u, v, 38, 2, 133));
    const A = shards(u + wx, v - wx, 15, 134, 0.16, 0.22, 0.60), B = shards(u + wx, v - wx, 38, 135, 0.30, 0.12, 0.5), S = A.k > 0 || (A.foot || 0) > (B.foot || 0) ? A : B, k = S.k, foot = (S.foot || 0) * (1 - k);
    return { h: (0.36 + 0.36 * (clod - 0.5) + 0.10 * crumb + 0.06 * (grit - 0.5) - 0.07 * foot) * (1 - k) + k * (0.52 + 0.34 * S.top),
      c: (1 + 0.46 * (clod - 0.5) + 0.13 * (crumb - 0.4) + 0.18 * (grit - 0.5) - 0.30 * foot) * (1 - k) + k * (0.80 + 0.46 * S.id + 0.12 * (grit - 0.5)) };
  } },
  // blown sand: ripples with a long back and a short face, wandering and forking
  sand: { bump: 3.4, at(u, v) {
    const warp = fbm(u, v, 4, 3, 141) - 0.5, fine = fbm(u, v, 15, 2, 142) - 0.5, t = v * 22 + warp * 5.5 + fine * 0.9, f = t - Math.floor(t);
    const saw = f < 0.72 ? fade(f / 0.72) : 1 - fade((f - 0.72) / 0.28), k = 0.85;
    const grit = vnoise(u, v, 200, 200, 144);
    return { h: 0.5 + 0.5 * (saw - 0.5) * k + 0.05 * (grit - 0.5), c: 1 + 0.17 * (saw - 0.5) * k + 0.12 * (grit - 0.5) };
  } },
  // dried mud: plates with lifted edges between clean dark cracks, and finer cracks that have only started
  clay: { bump: 2.8, at(u, v) {
    const wx = (fbm(u, v, 14, 2, 151) - 0.5) * 0.035, wy = (fbm(u, v, 14, 2, 152) - 0.5) * 0.035;
    const w = cells(u + wx, v + wy, 9, 153), s = cells(u + wx * 1.5, v + wy * 1.5, 23, 154);
    const crack = 1 - sstep(0.035, 0.085, w.gap), fine = (1 - sstep(0.03, 0.09, s.gap)) * (w.id > 0.45 ? 1 : 0) * 0.55;
    const curl = (1 - sstep(0.08, 0.34, w.gap)) * 0.16, dust = fbm(u, v, 18, 3, 155), cut = Math.max(crack, fine);
    return { h: (0.52 + curl + 0.12 * (w.id - 0.5) + 0.10 * (dust - 0.5)) * (1 - 0.85 * cut), c: (1 + 0.20 * (w.id - 0.5) + curl * 0.5 + 0.20 * (dust - 0.5)) * (1 - 0.58 * cut) };
  } },
  // broken rock: big slabs lying on smaller ones lying on rubble, every top at its own tilt, dark where it's deep
  rock: { bump: 2.0, at(u, v) {
    const wx = (fbm(u, v, 18, 2, 161) - 0.5) * 0.02, x = u + wx, y = v - wx, grain = fbm(u, v, 40, 3, 164) - 0.5;
    const A = shards(x, y, 6, 162, 0.55, 0.05, 0.40), B = shards(x, y, 13, 165, 0.75, 0.05, 0.35), C = shards(x, y, 29, 163, 0.9, 0.05, 0.3);
    let h = 0.08 + 0.10 * (grain + 0.5), c = 0.52;
    for (const [S, lo, hi, own] of [[C, 0.16, 0.24, 0.44], [B, 0.32, 0.34, 0.40], [A, 0.55, 0.40, 0.16]]) {
      const top = lo + hi * S.top; if (S.k <= 0 || top < h) { if (S.foot) c *= 1 - 0.25 * S.foot; continue; }
      h += (top - h) * S.k; c = c * (1 - 0.3 * (S.foot || 0)) * (1 - S.k) + S.k * (0.80 + (S === A ? 0.12 : 0.34 * lo) + own * (S.id - 0.5) + 0.30 * (S.top - 0.5));
    }
    return { h: h + 0.07 * grain, c: c + 0.30 * grain };
  } },
  // cinder: burnt ash the wind has worked. Soft powder in low broken ripples, flecked with char and pale flake, and pitted
  // clinker of three sizes half buried in it, each with a scoured hollow round it and a tail of ash in its lee
  cinder: { bump: 3.0, at(u, v) {
    const wx = (fbm(u, v, 26, 2, 171) - 0.5) * 0.010, x = u + wx, y = v - wx;
    const mott = fbm(u, v, 13, 4, 175) - 0.5, fine = vnoise(u, v, 170, 170, 178) - 0.5;
    const t = v * 31 + (fbm(u, v, 5, 3, 179) - 0.5) * 7 + mott * 1.2, f = t - Math.floor(t), rip = (f < 0.7 ? fade(f / 0.7) : 1 - fade((f - 0.7) / 0.3)) - 0.5;
    const calm = sstep(0.36, 0.60, fbm(u, v, 11, 2, 180));
    let h = 0.42 + 0.17 * rip * calm + 0.16 * mott + 0.05 * fine, c = 1.10 + 0.17 * rip * calm + 0.30 * mott + 0.14 * fine;
    const char = sstep(0.68, 0.76, fbm(u + 0.4 * wx, v, 46, 3, 181)), flake = sstep(0.86, 0.93, vnoise(u, v, 96, 96, 182));
    c += 0.24 * flake - 0.30 * char; h += 0.03 * flake;
    for (const [p, s, keep, lo, hi, up] of [[58, 183, 0.50, 0.16, 0.34, 0.14], [27, 184, 0.42, 0.16, 0.36, 0.24], [12, 185, 0.38, 0.14, 0.30, 0.34]]) {
      const L = lumps(x, y, p, s, keep, lo, hi);
      c += 0.14 * L.tail - 0.20 * L.foot; h += 0.08 * L.tail - 0.05 * L.foot;
      if (L.k <= 0) continue;
      const pit = sstep(0.66, 0.80, vnoise(u, v, 104, 104, 186)) * (p < 50 ? 1 : 0), dust = sstep(0.55, 0.95, L.top) * sstep(0.45, 0.62, vnoise(u, v, 44, 44, 187));
      const lh = 0.46 + up * 1.7 * L.top - 0.08 * pit, lc = 0.80 + 0.26 * L.id + 0.34 * (L.top - 0.5) - 0.22 * pit + 0.20 * dust;
      h += (lh - h) * L.k; c += (lc - c) * L.k;
    }
    return { h, c };
  } },
};
export const GROUND_FAMILIES = GROUND_LAYERS;

// How far every painter's colour and lean are pushed. Judged on foot at 1600 px (2026-11-28): at 1 the grain was
// there only under a 3x crop, at 2 it read as grit and pitting at the size the game draws a wall from the pavement.
const AMP = 1.8;

// One family's layer at N by N. N is a power of two (the mips).
export function paintFamily(name, N = 256) {
  const P = PAINT[name] || GROUND[name], amp = GROUND[name] ? 1 : AMP;
  if (!P) throw new Error('detail: no painter for ' + name);
  return paintLayer(P, N, amp, !!GROUND[name]);
}
// A painter's layer, for this set and the cockpit's (cabin-families.js). A painter that returns a `g` of its own puts
// that in the alpha in place of the height: the cockpit's gloss. `level` moves the heights to a mean of 0.5 (the ground's).
export function paintLayer(P, N, amp, level = false) {
  const H = new Float32Array(N * N), C = new Float32Array(N * N), G = new Float32Array(N * N);
  let cs = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, t = P.at((x + 0.5) / N, (y + 0.5) / N, i, N);
    H[i] = t.h; G[i] = t.g == null ? t.h : t.g; C[i] = Math.max(0.05, 1 + (t.c - 1) * amp); cs += C[i];
  }
  if (level) { let hs = 0; for (const h of H) hs += h; hs = hs / (N * N) - 0.5; for (let i = 0; i < H.length; i++) { H[i] -= hs; G[i] = H[i]; } }
  // the multiplier recentred on 1 (the ⚠ above), then stored halved so 0..2 fits a byte
  const k = (N * N) / cs, a = new Uint8Array(N * N * 4);
  const b8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
  // the bump is per texel at 256, so a smaller layer (the gate's) leans as far over the same stretch of wall
  const bump = P.bump * amp * (N / 256);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    // the normal off the height's slope, wrapping: higher toward +u tilts it toward -u
    const hx = H[y * N + ((x + 1) % N)] - H[y * N + ((x + N - 1) % N)];
    const hy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x];
    const nx = -hx * 0.5 * bump, ny = -hy * 0.5 * bump, l = Math.hypot(nx, ny, 1);
    a[i * 4] = b8(C[i] * k * 128); a[i * 4 + 1] = b8((nx / l) * 127 + 128); a[i * 4 + 2] = b8((ny / l) * 127 + 128); a[i * 4 + 3] = b8(G[i] * 255);
  }
  return { a };
}

// Every layer of a set (DETAIL_FAMILIES, or GROUND_FAMILIES), in its order, packed for texImage3D: { a, N, layers }.
export function paintAll(N = 256, list = DETAIL_FAMILIES, paint = paintFamily) {
  const L = list.length, a = new Uint8Array(N * N * 4 * L);
  list.forEach((f, i) => a.set(paint(f, N).a, i * N * N * 4));
  return { a, N, layers: L };
}
