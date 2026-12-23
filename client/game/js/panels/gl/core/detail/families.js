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

// The layers, in the order they sit in the texture arrays.
export const DETAIL_FAMILIES = ['brick', 'stone', 'concrete', 'render', 'metal', 'plate', 'timber', 'tile', 'gravel'];

// How many metres one repeat covers. The shader works in GLASS tiles, so `detailRepeats` turns this into a whole
// number of repeats a tile: the window moves in whole tiles, and a whole number keeps the grain still as it does.
export const DETAIL_METRES = { brick: 1.2, stone: 2.2, concrete: 1.8, render: 1.5, metal: 1.0, plate: 1.5, timber: 1.2, tile: 0.9, gravel: 1.0 };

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
};

// How far every painter's colour and lean are pushed. Judged on foot at 1600 px (2026-11-28): at 1 the grain was
// there only under a 3x crop, at 2 it read as grit and pitting at the size the game draws a wall from the pavement.
const AMP = 1.8;

// One family's layer at N by N. N is a power of two (the mips).
export function paintFamily(name, N = 256) {
  const P = PAINT[name];
  if (!P) throw new Error('detail: no painter for ' + name);
  return paintLayer(P, N, AMP);
}
// A painter's layer, for this set and the cockpit's (cabin-families.js). A painter that returns a `g` of its own puts
// that in the alpha in place of the height: the cockpit's gloss.
export function paintLayer(P, N, AMP) {
  const H = new Float32Array(N * N), C = new Float32Array(N * N), G = new Float32Array(N * N);
  let cs = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, t = P.at((x + 0.5) / N, (y + 0.5) / N, i, N);
    H[i] = t.h; G[i] = t.g == null ? t.h : t.g; C[i] = Math.max(0.05, 1 + (t.c - 1) * AMP); cs += C[i];
  }
  // the multiplier recentred on 1 (the ⚠ above), then stored halved so 0..2 fits a byte
  const k = (N * N) / cs, a = new Uint8Array(N * N * 4);
  const b8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
  // the bump is per texel at 256, so a smaller layer (the gate's) leans as far over the same stretch of wall
  const bump = P.bump * AMP * (N / 256);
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

// Every layer, in DETAIL_FAMILIES order, packed for texImage3D: { a, N, layers }.
export function paintAll(N = 256) {
  const L = DETAIL_FAMILIES.length, a = new Uint8Array(N * N * 4 * L);
  DETAIL_FAMILIES.forEach((f, i) => a.set(paintFamily(f, N).a, i * N * N * 4));
  return { a, N, layers: L };
}
