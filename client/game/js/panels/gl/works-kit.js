// THE HAND-BUILT WORKS' OWN KIT: the colours and the small parts gl/room-works.js, gl/room-wireless.js, gl/room-steam.js,
// gl/room-quarters.js and gl/room-wraith.js are all made of. Pure: batches, no GL. `c` is a piece's frame (gl/room-yacht.js
// kitOf): x across its front, y up, z out of its front.
import { MAT } from './ballpark-mesh.js';
import { legendWidth } from '../../../../shared/legend-font.js';

const { METAL, SATIN, MATTE } = MAT, TAU = Math.PI * 2, RAD = Math.PI / 180;
export const IRON = '#3f4043', STEEL = '#8b8f92', BRASS = '#b08d45', COPPER = '#a8623a', CHINA = '#e6ddc8', RUBBER = '#1c1b1c', CANVAS = '#a39a82', SLATE = '#272b2c', CHALK = '#dcdccf', RED = '#9c2a22';
export const BLACK = '#2b2c2f', GREEN = '#3c4f45', OAK = '#7d6143', PINE = '#8f7450', PAPER = '#e2d8bd', INK = '#1d1812', LEAD = '#6d7072';
export const WARM = [1.24, 0.95, 0.62], FLAME = [1.42, 0.74, 0.28];
// how finely a round thing is cut: `c.fine` (1 when it isn't said) on a frame whose pieces are many, or up out of reach
export const cut = (c, n, least = 5) => Math.max(least, Math.round(n * (c.fine || 1)));
export const hash = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
export const wood = (hex = OAK) => ({ t: 'roomWood', c: hex });
export const plateTex = (hex = '#8d9194') => ({ t: 'roomHandPlate', c: hex });

// a pressure dial, looking out of the piece's front: brass ring, cream face, its red band and its needle at `k` (0 to 1)
export function dial(K, R, c, x, y, z, r, k) {
  const { P, N } = c, col = (h, q = 1) => K.C(h, q), ring = (a, b, z0, z1, hex, q, n = cut(c, 20, 8)) => { for (let i = 0; i < n; i++) { const g = i / n * TAU, h = (i + 1) / n * TAU, m = (g + h) / 2; K.quad(K.solid, [P(x + Math.cos(g) * a, y + Math.sin(g) * a, z0), P(x + Math.cos(h) * a, y + Math.sin(h) * a, z0), P(x + Math.cos(h) * b, y + Math.sin(h) * b, z1), P(x + Math.cos(g) * b, y + Math.sin(g) * b, z1)], N(Math.cos(m) * 0.6, Math.sin(m) * 0.6, 0.55), col(hex, q), METAL, null, false, true); } };
  ring(r + 0.012, r + 0.012, z - 0.03, z + 0.02, BRASS, 0.8); ring(r + 0.012, r - 0.004, z + 0.02, z + 0.026, BRASS, 1.25);
  const fan = (a0, a1, r0, r1, dz, hex, q, n) => { for (let i = 0; i < n; i++) { const g = a0 + (a1 - a0) * i / n, h = a0 + (a1 - a0) * (i + 1) / n; K.quad(K.solid, [P(x - Math.cos(g) * r0, y + Math.sin(g) * r0, z + dz), P(x - Math.cos(h) * r0, y + Math.sin(h) * r0, z + dz), P(x - Math.cos(h) * r1, y + Math.sin(h) * r1, z + dz), P(x - Math.cos(g) * r1, y + Math.sin(g) * r1, z + dz)], N(0, 0, 1), col(hex, q), MATTE, null, false, true); } };
  fan(0, TAU, 0, r, 0.014, '#e8dfc6', 1.1, cut(c, 20, 8));
  // (the sweep runs clockwise from lower left to lower right as you look at it)
  const at = (q) => (210 - 240 * q) * Math.PI / 180 , f = (q) => Math.PI - at(q);
  fan(f(0.76), f(1), r * 0.72, r * 0.86, 0.0165, '#b23322', 1.1, 5);
  for (let i = 0; i <= 10; i += (c.fine || 1) < 0.6 ? 5 : 1) { const g = f(i / 10); fan(g - 0.018, g + 0.018, r * (i % 5 ? 0.78 : 0.66), r * 0.88, 0.0172, '#22201c', 1, 1); }
  fan(f(k) - 0.03, f(k) + 0.03, 0, r * 0.74, 0.019, '#1b1a18', 1, 1); fan(0, TAU, 0, r * 0.1, 0.0205, BRASS, 1.1, 8);
}

export function plateOf(k, text, x, y, z, h) {
  const w = legendWidth(String(text).toUpperCase(), h) + h * 1.5; k.pbox(x - w / 2, x + w / 2, y - h * 1.05, y + h * 1.05, z - 0.004, z, BRASS, 0.95, null, METAL);
  k.letters(text, x, y, z + 0.0015, h, '#1d1812', 1); for (const e of [-1, 1]) k.pbox(x + e * (w / 2 - h * 0.35) - 0.004, x + e * (w / 2 - h * 0.35) + 0.004, y - 0.004, y + 0.004, z, z + 0.002, '#4a3c20', 1, null, METAL);
}

// a body of revolution lying along x ('x', centred on [z, y]) or along z ('z', on [x, y]): `prof` is [along, radius]
export function spool(c, axis, off, y, prof, hex, { k = 1, surf = METAL, n: round = 20, g0 = 0, g1 = 360, tex = null } = {}) {
  const n = cut(c, round);
  const at = (s, r, g) => { const a = off + Math.cos(g) * r, b = y + Math.sin(g) * r; return axis === 'z' ? c.P(a, b, s) : c.P(s, b, a); };
  for (let i = 0; i + 1 < prof.length; i++) {
    const [s0, r0] = prof[i], [s1, r1] = prof[i + 1], ds = s1 - s0, dr = r1 - r0, l = Math.hypot(ds, dr); if (l < 1e-6) continue;
    const mid = (prof[0][0] + prof[prof.length - 1][0]) / 2, out = Math.abs(ds) / l, along = ds ? -dr / l * Math.sign(ds) : Math.sign(s0 - mid) || 1;
    for (let j = 0; j < n; j++) {
      const a = (g0 + (g1 - g0) * j / n) * RAD, b = (g0 + (g1 - g0) * (j + 1) / n) * RAD, m = (a + b) / 2, ca = Math.cos(m) * out, sa = Math.sin(m) * out, sh = Array.isArray(hex) ? hex[j % hex.length] : hex;
      const uv = tex ? [[s0, j / n], [s0, (j + 1) / n], [s1, (j + 1) / n], [s1, j / n]] : null;
      c.K.quad(tex ? c.K.TB(typeof tex === 'string' ? tex : tex.t) : c.K.solid, [at(s0, r0, a), at(s0, r0, b), at(s1, r1, b), at(s1, r1, a)], axis === 'z' ? c.N(ca, sa, along) : c.N(along, sa, ca), c.K.C(sh, k), surf, uv, false, true);
    }
  }
}
// a cast handwheel at `p`, its spindle along `axis` ('x', 'y' or 'z')
export function wheel(c, p, axis, r, hex = RED, spokes = 5) {
  const at = (g, q) => { const a = Math.cos(g) * q, b = Math.sin(g) * q; return axis === 'x' ? [p[0], p[1] + b, p[2] + a] : axis === 'y' ? [p[0] + a, p[1], p[2] + b] : [p[0] + a, p[1] + b, p[2]]; }, n = cut(c, 16, 8);
  c.tube(Array.from({ length: n + 1 }, (_, i) => at(i / n * TAU, r)), r * 0.11, hex, 1.1, SATIN, 6);
  for (let i = 0; i < spokes; i++) c.rod(at(0, 0), at(i / spokes * TAU + 0.3, r * 0.97), r * 0.08, hex, 1, SATIN, 5);
  const d = axis === 'x' ? [r * 0.2, 0, 0] : axis === 'y' ? [0, r * 0.2, 0] : [0, 0, r * 0.2]; c.rod(p.map((q, i) => q - d[i]), p.map((q, i) => q + d[i]), r * 0.2, hex, 1.2, SATIN, 8);
}
// a row of bolt heads from a to b, standing out along `d`
export function bolts(c, a, b, n, d, r = 0.012, hex = STEEL) {
  for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0.5, q = a.map((x, k) => x + (b[k] - x) * t); c.rod(q, q.map((x, k) => x + d[k] * r * 0.9), r, hex, 1.15, METAL, 6); const e = q.map((x, k) => x + d[k] * r * 0.9); disc(c, e, d, r, hex, 1.25, 6); }
}
/** A flat disc at `p` looking along `d` (one of the axes). */
export function disc(c, p, d, r, hex, k = 1, n = 12, surf = METAL, raw = false) {
  const ax = Math.abs(d[0]) > 0.5 ? 0 : Math.abs(d[1]) > 0.5 ? 1 : 2, at = (g) => { const a = Math.cos(g) * r, b = Math.sin(g) * r, q = [...p]; q[(ax + 1) % 3] += a; q[(ax + 2) % 3] += b; return c.P(...q); };
  n = 2 * Math.ceil(cut(c, n, 6) / 2);
  for (let i = 0; i < n; i += 2) c.K.quad(c.K.solid, [c.P(...p), at(i / n * TAU), at((i + 1) / n * TAU), at((i + 2) / n * TAU)], c.N(...d), c.K.C(hex, k), surf, null, raw, true);
}
// a triode standing at (x, z) on `y`: its base, its glass, its plate and the glow of its heater
export function valve(c, x, y, z, s = 1, on = true, dead = false) {
  c.lat(x, z, [[0, y], [0.03 * s, y], [0.03 * s, y + 0.035 * s], [0, y + 0.04 * s]], '#2c211a', 1, cut(c, 10), MAT.GLOSS);
  c.glass(x, z, ((c.fine || 1) < 0.6 ? [[0.029, 0.04], [0.033, 0.13], [0.008, 0.18]] : [[0.026, 0.04], [0.033, 0.07], [0.033, 0.13], [0.02, 0.165], [0.006, 0.185]]).map(([r, h]) => [r * s, y + h * s]), cut(c, 9));
  c.pbox(x - 0.012 * s, x + 0.012 * s, y + 0.06 * s, y + 0.14 * s, z - 0.008 * s, z + 0.008 * s, '#4a4c4e', 1, null, METAL);
  if (on && !dead) c.K.lathe(...c.P(x, 0, z).slice(0, 2), [[0.0135 * s, y + 0.062 * s], [0.0135 * s, y + 0.085 * s]], '#ff9a3c', 2.1, 6, 40);
}
// a length of cloth-covered wire that hangs between two points of the piece
export const sag = (c, a, b, drop, r, hex, n = 7) => c.tube(Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - drop * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; }), r, hex, 1, SATIN, 5);
// a mug, a stack of paper, a tin: the small things a bench collects
export function mug(c, x, y, z, hex = '#d8d2c0', full = true) { c.lat(x, z, [[0, y], [0.038, y], [0.041, y + 0.085], [0.037, y + 0.085], [0.034, y + 0.07], [0, y + 0.07]], hex, 1, 14, MAT.GLOSS); if (full) c.lat(x, z, [[0, y + 0.0702], [0.034, y + 0.0702]], '#3a2416', 1, 10, MAT.GLOSS); c.tube([[x + 0.038, y + 0.068, z], [x + 0.064, y + 0.06, z], [x + 0.062, y + 0.03, z], [x + 0.038, y + 0.018, z]], 0.0055, hex, 0.95, MAT.GLOSS, 5); }
export function papers(c, x, y, z, w, d, n = 5, seed = 1) { for (let i = 0; i < n; i++) { const a = 0.14 * (hash(seed, i) - 0.5), ca = Math.cos(a), sa = Math.sin(a), ox = 0.02 * (hash(i, seed) - 0.5), q = (u, v) => [x + ox + u * ca - v * sa, z + u * sa + v * ca]; c.flat([q(-w / 2, -d / 2), q(w / 2, -d / 2), q(w / 2, d / 2), q(-w / 2, d / 2)], y + 0.002 + i * 0.0022, PAPER, 0.9 + 0.1 * hash(i, 4)); } for (let i = 0; i < 5; i++) c.flat([[x - w * 0.38, z - d * 0.34 + i * d * 0.15], [x + w * (0.36 - 0.2 * hash(i, seed)), z - d * 0.34 + i * d * 0.15], [x + w * (0.36 - 0.2 * hash(i, seed)), z - d * 0.34 + i * d * 0.15 + 0.004], [x - w * 0.38, z - d * 0.34 + i * d * 0.15 + 0.004]], y + 0.0035 + n * 0.0022, '#3b3a44', 1); }
export function tin(c, x, y, z, r, h, hex, band = '#d8cfb6') { c.lat(x, z, [[r, y], [r, y + h], [r - 0.004, y + h], [r - 0.006, y + h - 0.02], [0, y + h - 0.02]], hex, 0.95, 14, METAL); if (band) c.lat(x, z, [[r + 0.0008, y + h * 0.3], [r + 0.0008, y + h * 0.72]], band, 0.95, 14, MATTE); }
// a green tin shade on a brass arm, lit: `at` is where its bulb is
export function deskLamp(c, x, y, z, reach = [-0.14, 0.11], h = 0.42) {
  const { lat, tube, on, fit } = c; lat(x, z, [[0, y], [0.075, y], [0.08, y + 0.012], [0.03, y + 0.03], [0, y + 0.03]], '#3a3b3c', 1.1, 14, SATIN);
  const lx = x + reach[0], lz = z + reach[1], ly = y + h; tube([[x, y + 0.02, z], [x, y + h + 0.02, z], [lx + (x - lx) * 0.15, y + h + 0.12, lz + (z - lz) * 0.15]], 0.008, BRASS, 1, METAL, 6);
  lat(lx, lz, [[0.11, ly], [0.1, ly + 0.03], [0.045, ly + 0.1], [0.024, ly + 0.12], [0, ly + 0.12]], '#2f5a48', 1.05, 16, SATIN); lat(lx, lz, [[0.104, ly + 0.002], [0.04, ly + 0.09], [0, ly + 0.095]], '#d8cfae', on ? 1.25 : 0.7, 16, MATTE);
  if (on) { lat(lx, lz, [[0, ly + 0.012], [0.02, ly + 0.03], [0.02, ly + 0.05], [0, ly + 0.07]], '#ffc878', 2.4, 8, 40); fit(lx, ly - 0.03, lz, { k: 0.55, r: 0.6, shape: 'spot', tint: WARM }); }
}
/** A hull from loops of corners, one loop to the next, flat-shaded: armour, a casting, a limb. `loops` is [[[x, y, z], ...], ...], all the same length; `caps` closes the two ends. */
export function loft(c, loops, hex, k = 1, surf = SATIN, caps = true, tone = null) {
  const mid = (l) => l.reduce((a, q) => a.map((x, i) => x + q[i] / l.length), [0, 0, 0]), M = loops.map(mid);
  for (let i = 0; i + 1 < loops.length; i++) {
    const a = loops[i], b = loops[i + 1], n = a.length, o = M[i].map((x, j) => (x + M[i + 1][j]) / 2);
    for (let j = 0; j < n; j++) c.face([a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]], o, hex, k * (tone ? tone(i, j) : 1), surf);
  }
  if (!caps) return;
  for (const [l, from] of [[loops[0], M[1]], [loops[loops.length - 1], M[loops.length - 2]]]) for (let j = 1; j + 1 < l.length; j += 2) c.face([l[0], l[j], l[j + 1], l[Math.min(j + 2, l.length - 1)]], from, hex, k, surf);
}
/** A plain rectangular loop round (x, y, z), `w` wide and `d` deep, for loft. */
export const ring4 = (x, y, z, w, d) => [[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]];
/** Cloth-topped, hand-painted lettering on a card: `text` in ink on paper, standing at z. */
export function card(c, text, x, y, z, h, hex = PAPER, ink = INK) { const w = legendWidth(String(text).toUpperCase(), h) + h * 1.2; c.pbox(x - w / 2, x + w / 2, y - h, y + h, z - 0.002, z, hex, 0.95, null, MATTE); c.letters(text, x, y, z + 0.001, h, ink, 1); }
