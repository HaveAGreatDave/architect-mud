// GL CORE · THE COCKPIT'S MATERIALS (docs/proposals/cockpit-materials.md): what a cabin's leather, cloth, lining, carpet,
// wood, metal and plastic look like from half a metre, painted by the same painter as the city's detail (families.js).
//
// A set of its own rather than more layers on the city's array: a dashboard is read at about a millimetre a pixel, so
// these are 512 across a hand's width, and the city's 256 across a metre and a half would be a blur here.
//
//   paintCabin(name, N) -> { a: Uint8Array(N*N*4) }
//     r = albedo multiplier / 2, g and b = the tangent-space normal's x and y, as the city's are
//     a = GLOSS, not height: 128 is the material's own roughness, over it smoother, under it rougher
//
// CABIN_MATS says how each material is laid on: which layer, how many metres a repeat covers (along the grain, across
// it), how deep its relief is and how the light treats it. The shader reads that table (gl/solids.js uCMa, uCMb), so a
// number here is the whole of a tuning change.
//
// ⚠ TRUE SIZE. A headliner's knit is a millimetre and a half and a seat's grain is two to three. The cockpit it replaced
// drew both at 5 to 25 mm, which is why a roof read as rubble. A pattern finer than a pixel goes to its own average
// through the mips; what's left at arm's length is the slow variation each layer carries, and the 'wear' layer.
import { hash, vnoise, fbm, worley, sstep, paintLayer } from './families.js';

const TAU = Math.PI * 2, wrap = (i, p) => ((i % p) + p) % p;
// The two nearest of one jittered point a cell: { d1, d2, id }, wrapping. d2 - d1 is 0 on the crease between two cells,
// which is what a hide's grain is.
function cells(u, v, p, s, j = 1) {
  const x = u * p, y = v * p, i = Math.floor(x), k = Math.floor(y);
  let a = 9, b = 9, id = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = wrap(i + di, p), cj = wrap(k + dj, p);
    const d = Math.hypot(i + di + 0.5 + (hash(ci, cj, s) - 0.5) * j - x, k + dj + 0.5 + (hash(ci, cj, s + 7) - 0.5) * j - y);
    if (d < a) { b = a; a = d; id = hash(ci, cj, s + 13); } else if (d < b) b = d;
  }
  return { d1: a, d2: b, id };
}
// A hide's grain: rounded pebbles with a crease round each, `p` of them across the layer, bent by a slow warp so no two
// hand-spans match. 0 in a crease, 1 on a pebble's top.
// ⚠ KEPT BETWEEN LAYERS. The leather, the perforated and the quilted all wear the same hide, and it's most of what each
// costs to paint, so it's worked out once a size. The seams and holes over it are what tell them apart.
let hideN = 0, hideTop = null, hideId = null;
function hide(u, v, i, N) {
  if (hideN !== N) { hideN = N; hideTop = new Float32Array(N * N).fill(-1); hideId = new Float32Array(N * N); }
  if (hideTop[i] < 0) { const g = hideAt(u, v, 84, 201); hideTop[i] = g.top; hideId[i] = g.id; }
  return { top: hideTop[i], id: hideId[i] };
}
function hideAt(u, v, p, s) {
  const wu = u + (fbm(u, v, 5, 2, s + 31) - 0.5) * 0.05, wv = v + (fbm(u, v, 5, 2, s + 37) - 0.5) * 0.05;
  const c = cells(wu, wv, p, s);
  return { top: sstep(0.02, 0.42, c.d2 - c.d1), id: c.id };
}

export const CABIN_PAINT = {
  // full-grain leather: pebbles of 2 to 3 mm, and faint creases (deep ones came out as the same loop every 21 cm)
  leather: { bump: 2.6, at(u, v, i, N) {
    const g = hide(u, v, i, N), slow = fbm(u, v, 3, 3, 203);
    const cr = 1 - sstep(0.0, 0.05, Math.abs(fbm(u, v, 4, 3, 204) - 0.5)), pore = sstep(0.8, 0.95, vnoise(u, v, 170, 170, 205));
    const h = 0.35 + 0.5 * g.top - 0.1 * cr - 0.15 * pore;
    return { h, c: 1 + 0.2 * (g.top - 0.7) + 0.1 * (g.id - 0.5) + 0.22 * (slow - 0.5) - 0.03 * cr, g: 0.5 + 0.3 * (g.top - 0.6) + 0.25 * (slow - 0.5) - 0.05 * cr };
  } },
  // a woven seat cloth: a plain weave of 1.7 mm yarns, each its own shade, with the fibre showing on it
  fabric: { bump: 3.4, at(u, v) {
    const n = 72, x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), fx = x - i - 0.5, fy = y - j - 0.5;
    const over = (i + j) % 2 === 0;                                   // the warp is on top here, else the weft
    const across = over ? fx : fy, along = over ? fy : fx, dome = Math.sqrt(Math.max(0, 1 - 4 * across * across * 0.92));
    const yarn = over ? hash(i, 0, 211) : hash(0, j, 212), fib = vnoise(u, v, 256, 256, 213);
    const h = 0.12 + dome * (0.55 + 0.3 * Math.cos(along * Math.PI)) + 0.12 * (fib - 0.5);
    return { h, c: 1 + 0.34 * (h - 0.6) + 0.12 * (yarn - 0.5) + 0.16 * (fib - 0.5), g: 0.5 + 0.1 * (dome - 0.6) };
  } },
  // the roof lining: a fine warp-knit over foam, ribs of 1.5 mm and a soft nap brushed in slow patches
  headliner: { bump: 0.7, at(u, v) {
    const ribs = 128, x = u * ribs, stitch = v * 160, col = Math.floor(x);
    const rib = 0.5 + 0.5 * Math.cos((x - col - 0.5) * TAU), loop = 0.5 + 0.5 * Math.sin((stitch + (col % 2) * 0.5) * TAU);
    const nap = fbm(u, v, 14, 4, 221), brush = fbm(u, v, 6, 3, 222), fib = vnoise(u, v, 256, 256, 223);
    return { h: 0.35 + 0.3 * rib * (0.6 + 0.4 * loop) + 0.12 * (nap - 0.5), c: 1 + 0.05 * (rib - 0.5) + 0.1 * (nap - 0.5) + 0.05 * (brush - 0.5) + 0.08 * (fib - 0.5), g: 0.5 + 0.2 * (brush - 0.5) };
  } },
  // suede and alcantara: no weave at all, a short nap that lies one way here and another there, so it shades in strokes
  suede: { bump: 1.5, at(u, v) {
    const lie = fbm(u, v, 6, 3, 231), stroke = fbm(u + (lie - 0.5) * 0.12, v, 18, 3, 232, 6), fib = vnoise(u, v, 256, 256, 233), tuft = fbm(u, v, 48, 2, 234);
    return { h: 0.5 + 0.3 * (tuft - 0.5) + 0.3 * (fib - 0.5), c: 1 + 0.34 * (lie - 0.5) + 0.2 * (stroke - 0.5) + 0.16 * (fib - 0.5) + 0.1 * (tuft - 0.5), g: 0.5 };
  } },
  // moulded plastic: the etched grain of a dashboard skin, shallow flats of about 1.5 mm, and a faint flow in the moulding
  plastic: { bump: 1.6, at(u, v) {
    const c = cells(u, v, 96, 241), flat = sstep(0.05, 0.28, c.d2 - c.d1), fine = vnoise(u, v, 256, 256, 242), flow = fbm(u, v, 2, 3, 243);
    return { h: 0.4 + 0.35 * flat + 0.12 * (fine - 0.5), c: 1 + 0.14 * (flat - 0.75) + 0.05 * (c.id - 0.5) + 0.08 * (flow - 0.5), g: 0.5 + 0.22 * (flat - 0.7) + 0.2 * (flow - 0.5) };
  } },
  // rubber: a dead, dusty matt with a fine tooth and the odd scuff
  rubber: { bump: 1.8, at(u, v) {
    const tooth = vnoise(u, v, 200, 200, 251), dust = fbm(u, v, 5, 4, 252), scuff = sstep(0.62, 0.8, fbm(u, v, 3, 3, 253, 40));
    return { h: 0.5 + 0.4 * (tooth - 0.5) - 0.1 * scuff, c: 1 + 0.12 * (tooth - 0.5) + 0.3 * (dust - 0.5) + 0.12 * scuff, g: 0.5 - 0.2 * scuff + 0.2 * (tooth - 0.5) };
  } },
  // brushed metal: hairlines of every length along u, a few deeper than the rest
  brushed: { bump: 5.0, at(u, v) {
    const a = vnoise(u, v, 5, 256, 261), b = vnoise(u, v, 11, 512, 262), c = vnoise(u, v, 3, 90, 263), deep = sstep(0.86, 0.97, vnoise(u, v, 4, 230, 264));
    const h = 0.5 + 0.4 * (a - 0.5) + 0.3 * (b - 0.5) - 0.4 * deep;
    return { h, c: 1 + 0.22 * (a - 0.5) + 0.16 * (b - 0.5) + 0.12 * (c - 0.5) - 0.16 * deep, g: 0.5 + 0.3 * (b - 0.5) - 0.2 * deep };
  } },
  // cast metal: a sand mould's skin, blowholes and a slow oxide bloom
  cast: { bump: 2.6, at(u, v) {
    const sand = fbm(u, v, 56, 3, 271), hole = sstep(0.86, 0.95, vnoise(u, v, 44, 44, 272)), ox = fbm(u, v, 4, 4, 273);
    return { h: 0.55 + 0.55 * (sand - 0.5) - 0.5 * hole, c: 1 + 0.2 * (sand - 0.5) - 0.34 * hole + 0.26 * (ox - 0.5), g: 0.5 + 0.3 * (sand - 0.5) - 0.2 * hole - 0.2 * (ox - 0.5) };
  } },
  // painted metal: the peel of a sprayed coat, hairline scratches, and chips down to the bright metal with a lip round each
  paint: { bump: 1.5, at(u, v) {
    const peel = fbm(u, v, 70, 2, 281), dirt = fbm(u, v, 3, 4, 282);
    const near = sstep(0.6, 0.76, fbm(u, v, 8, 3, 283)), n = fbm(u, v, 48, 3, 284), chip = near * sstep(0.735, 0.765, n), lip = near * sstep(0.70, 0.735, n) - chip;
    const s1 = 1 - sstep(0, 0.05, Math.abs(vnoise(u, v, 3, 34, 285) - 0.5) * (0.4 + 3 * vnoise(u, v, 7, 5, 286))), scratch = s1 * sstep(0.55, 0.75, vnoise(u, v, 5, 9, 287));
    return { h: 0.55 + 0.22 * (peel - 0.5) - 0.4 * chip + 0.12 * lip - 0.1 * scratch, c: 1 + 0.18 * (dirt - 0.5) + 0.42 * chip - 0.18 * lip + 0.16 * scratch, g: 0.5 + 0.12 * (peel - 0.5) - 0.3 * (dirt - 0.5) + 0.3 * chip - 0.2 * scratch };
  } },
  // walnut: the growth rings cut lengthways, so they run as wandering bands and close into a flame here and there, dark
  // vessel lines in them, and pores: short dark dashes along the grain
  wood: { bump: 0.5, at(u, v) {
    const w1 = fbm(u, v, 2, 3, 291) - 0.5, w2 = fbm(u, v, 3, 2, 292, 5) - 0.5, flame = Math.cos(u * TAU) * 0.05 + Math.cos(u * TAU * 2 + 1.7) * 0.03;
    const y = v + w1 * 0.3 + w2 * 0.09 + flame, r = 0.5 + 0.5 * Math.sin(y * TAU * 7), fine = 0.5 + 0.5 * Math.sin((y * 7 + w2 * 1.5) * TAU * 6);
    const line = Math.pow(1 - r, 7), tone = fbm(u, v, 3, 3, 293, 8), pore = sstep(0.76, 0.93, vnoise(u, v + w1 * 0.3, 40, 340, 294)) * (0.35 + 0.65 * (1 - r));
    const silk = vnoise(u, v, 60, 20, 295);
    return { h: 0.5 - 0.5 * pore, c: 1 + 0.4 * (r - 0.5) - 0.4 * line + 0.13 * (fine - 0.5) + 0.36 * (tone - 0.5) - 0.34 * pore + 0.08 * (silk - 0.5), g: 0.5 - 0.3 * pore + 0.1 * (silk - 0.5) };
  } },
  // cut-pile carpet: tufts of about 3 mm, each leaning its own way and its own shade, dark between them
  carpet: { bump: 5.0, at(u, v) {
    const c = cells(u, v, 64, 301), t = 1 - Math.min(1, c.d1 / 0.7), fib = vnoise(u, v, 256, 256, 302), lie = fbm(u, v, 4, 3, 303);
    const h = 0.15 + 0.7 * t + 0.25 * (fib - 0.5) * t;
    return { h, c: 1 + 0.62 * (t - 0.5) + 0.26 * (c.id - 0.5) + 0.3 * (fib - 0.5) + 0.2 * (lie - 0.5), g: 0.5 };
  } },
  // carbon under lacquer: a 2 by 2 twill of 3 mm tows. A tow is bright or dark by which way it runs, never by its height
  carbon: { bump: 1.2, at(u, v) {
    const n = 32, x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), warp = (i + j) % 4 < 2;
    const a = warp ? x - i - 0.5 : y - j - 0.5, dome = 1 - 4 * a * a, th = vnoise(u, v, warp ? 256 : 12, warp ? 12 : 256, 311);
    return { h: 0.4 + 0.3 * dome, c: 1 + (warp ? 0.24 : -0.24) * (0.5 + 0.5 * dome) + 0.28 * (th - 0.5) - 0.22 * (1 - dome), g: 0.62 };
  } },
  // perforated leather: the hide's grain with a staggered grid of 2 mm holes on 9 mm centres punched through it
  perf: { bump: 3.0, at(u, v, q, N) {
    const L = hide(u, v, q, N), n = 24, y = v * n, j = Math.floor(y), x = u * n + (j % 2) * 0.5, i = Math.floor(x);
    const d = Math.hypot(x - i - 0.5, y - j - 0.5), hole = 1 - sstep(0.09, 0.15, d), rim = (1 - sstep(0.15, 0.24, d)) - hole;
    return { h: 0.4 + 0.35 * L.top - 0.7 * hole + 0.1 * rim, c: 1 + 0.16 * (L.top - 0.7) - 0.8 * hole + 0.08 * rim, g: 0.5 + 0.2 * (L.top - 0.6) - 0.4 * hole };
  } },
  // quilted leather: 60 mm diamonds, puffed, with the thread down in the seam between them and the grain over the lot
  quilt: { bump: 7.0, at(u, v, q, N) {
    const n = 4, a = (u + v) * n, b = (u - v) * n, fa = Math.abs(a - Math.floor(a) - 0.5), fb = Math.abs(b - Math.floor(b) - 0.5);   // 0.5 on a seam
    const ea = 0.5 - fa, eb = 0.5 - fb, e = Math.min(ea, eb), puff = Math.sqrt(sstep(0, 0.42, ea) * sstep(0, 0.42, eb));
    const L = hide(u, v, q, N), at1 = ea < eb ? b : a, dash = sstep(0.25, 0.4, Math.abs(((at1 * 9) % 1 + 1) % 1 - 0.5) * 2 > 0.45 ? 1 : 0), thread = (1 - sstep(0.012, 0.024, e)) * dash;
    return { h: 0.1 + 0.8 * puff + 0.06 * L.top + 0.1 * thread, c: 1 + 0.3 * (puff - 0.7) + 0.13 * (L.top - 0.7) + 0.55 * thread - 0.3 * (1 - sstep(0.0, 0.06, e)) * (1 - thread), g: 0.5 + 0.25 * (puff - 0.6) + 0.2 * (L.top - 0.6) - 0.2 * thread };
  } },
  // what use does to all of them, over a metre: the soft swell and slump of a trimmed panel, hand polish, dust and smears
  wear: { bump: 5.0, at(u, v) {
    const swell = fbm(u, v, 3, 3, 341), dust = fbm(u, v, 5, 5, 342), smear = fbm(u, v, 4, 3, 343, 14), pol = fbm(u, v, 4, 4, 344);
    return { h: swell, c: 1 + 0.22 * (dust - 0.5) + 0.07 * (smear - 0.5), g: 0.5 + 0.7 * (pol - 0.5) + 0.25 * (smear - 0.5) };
  } },
};
// The layers, in the order they sit in the array.
export const CABIN_FAMILIES = ['leather', 'fabric', 'headliner', 'suede', 'plastic', 'rubber', 'brushed', 'cast', 'paint', 'wood', 'carpet', 'carbon', 'perf', 'quilt', 'wear'];
export const WEAR_LAYER = CABIN_FAMILIES.indexOf('wear'), WEAR_METRES = 0.9;

// How each material is laid on, by its name in interior-kit.js TEX_KINDS:
//   m      metres a repeat covers, along the grain and across it
//   bump   how deep the relief is lit, 1 as painted
//   wear   how much of the 'wear' layer it takes
//   rough  0 a mirror, 1 dead matt; spec how much it reflects at all
//   fuzz   the soft bloom a pile or a nap shows at a grazing angle
//   seam   1: a trimmed edge, so a box of it gets a stitched seam; edge 1: an edge that wears bright
export const CABIN_MATS = {
  plastic:   { m: [0.16, 0.16], bump: 0.8, wear: 0.5, rough: 0.62, spec: 0.5, fuzz: 0, seam: 0, edge: 0.35 },
  fabric:    { m: [0.12, 0.12], bump: 0.9, wear: 0.7, rough: 0.95, spec: 0.1, fuzz: 0.35, seam: 1, edge: 0 },
  leather:   { m: [0.21, 0.21], bump: 1.0, wear: 0.8, rough: 0.5, spec: 0.75, fuzz: 0, seam: 1, edge: 0.3 },
  rubber:    { m: [0.2, 0.2], bump: 0.8, wear: 0.8, rough: 0.85, spec: 0.3, fuzz: 0, seam: 0, edge: 0.2 },
  brushed:   { m: [0.4, 0.1], bump: 0.7, wear: 0.4, rough: 0.35, spec: 1.0, fuzz: 0, seam: 0, edge: 0.5 },
  cast:      { m: [0.16, 0.16], bump: 1.0, wear: 0.7, rough: 0.55, spec: 0.7, fuzz: 0, seam: 0, edge: 0.6 },
  paint:     { m: [0.55, 0.55], bump: 0.8, wear: 0.6, rough: 0.42, spec: 0.7, fuzz: 0, seam: 0, edge: 0.8 },
  wood:      { m: [0.85, 0.24], bump: 0.5, wear: 0.25, rough: 0.2, spec: 1.0, fuzz: 0, seam: 0, edge: 0.1 },
  carpet:    { m: [0.26, 0.26], bump: 0.9, wear: 0.4, rough: 1.0, spec: 0.0, fuzz: 0.3, seam: 0, edge: 0 },
  tread:     { m: [0.16, 0.16], bump: 1.0, wear: 0.8, rough: 0.55, spec: 0.7, fuzz: 0, seam: 0, edge: 0.6, layer: 'cast' },
  headliner: { m: [0.19, 0.19], bump: 0.8, wear: 0.12, rough: 1.0, spec: 0.04, fuzz: 0.22, seam: 0, edge: 0 },
  suede:     { m: [0.26, 0.26], bump: 0.9, wear: 0.4, rough: 0.98, spec: 0.05, fuzz: 0.5, seam: 1, edge: 0 },
  carbon:    { m: [0.08, 0.08], bump: 0.35, wear: 0.3, rough: 0.14, spec: 1.0, fuzz: 0, seam: 0, edge: 0.15 },
  perf:      { m: [0.21, 0.21], bump: 1.0, wear: 0.6, rough: 0.52, spec: 0.7, fuzz: 0, seam: 1, edge: 0.3 },
  quilt:     { m: [0.24, 0.24], bump: 1.0, wear: 0.4, rough: 0.48, spec: 0.75, fuzz: 0, seam: 1, edge: 0.3 },
};
export const CABIN_KINDS = 21;   // the shader's table is this long: a code over 20 is an exterior skin

export const paintCabin = (name, N = 512) => {
  const P = CABIN_PAINT[name];
  if (!P) throw new Error('cabin detail: no painter for ' + name);
  return paintLayer(P, N, 1);
};
