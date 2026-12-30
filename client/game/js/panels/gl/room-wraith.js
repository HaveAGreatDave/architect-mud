// THE WRAITH in its gantry (docs/proposals/blackdamp.md, off docs/reference/concept-art/faction-mechs.webp): the Null's own
// machine, six metres of black plate over a thin frame, hung up by the shoulders with one leg off and its back open. Two
// furniture forms, `wraith` and `wraithleg`, drawn by room-works.js drawWorksForm. Pure: batches, no GL.
//
// Scenery. Nobody drives it and nothing here says when anybody will.
//
// The leg is stated once (`leg`) in the machine's own standing frame, and the one on the cloth is the same leg laid down.
import { MAT } from './ballpark-mesh.js';
import { STEEL, BRASS, COPPER, RUBBER, IRON, WARM, hash, plateTex, spool, wheel, bolts, disc, sag, loft, card } from './works-kit.js';
import { kitOf } from './room-yacht.js';

const { METAL, SATIN, MATTE, GLOSS, CLOTH } = MAT, W0 = '#ffffff';
const SKIN = '#15171b', EDGE = '#26292f', JOINT = '#54585e', EYE = '#ff2410';
// a plate's outline at one height: a ridge down the front, wide at the sides, flat behind
const shard = (x, y, z, w, d, ridge = 1) => [[x, y, z + d * 0.5 * ridge + d * 0.12], [x + w / 2, y, z + d * 0.1], [x + w * 0.4, y, z - d / 2], [x - w * 0.4, y, z - d / 2], [x - w / 2, y, z + d * 0.1]];
const tone = (i, j) => [1.12, 0.84, 0.66, 0.84, 1.12][j % 5] * (i % 2 ? 1 : 1.05);
const plate = (c, L, k = 1, hex = SKIN) => loft(c, L, hex, k, SATIN, true, tone);
const joint = (c, a, b, r, hex = JOINT) => { c.rod(a, b, r, hex, 0.9, METAL, 14); const d = b.map((q, i) => q - a[i]), l = Math.hypot(...d) || 1; for (const [q, s] of [[a, -1], [b, 1]]) { const e = q.map((x, i) => x + s * d[i] / l * 0.03); c.rod(q, e, r * 0.62, hex, 1.25, METAL, 12); } };
const ram = (c, a, b, r = 0.05) => { const m = a.map((q, i) => q + (b[i] - q) * 0.58); c.rod(a, m, r, JOINT, 0.85, METAL, 9); c.rod(m, b, r * 0.55, '#c3c8cc', 1.15, METAL, 8); };

function leg(c, x = 0) {
  // foot: a wedge with a split toe and a heel spur
  for (const e of [-1, 1]) loft(c, [[[x + e * 0.03, 0, 0.78], [x + e * 0.27, 0, 0.62], [x + e * 0.3, 0, -0.1], [x + e * 0.03, 0, -0.1]], [[x + e * 0.03, 0.09, 0.8], [x + e * 0.26, 0.09, 0.64], [x + e * 0.3, 0.2, -0.1], [x + e * 0.03, 0.2, -0.1]], [[x + e * 0.03, 0.2, 0.36], [x + e * 0.19, 0.2, 0.3], [x + e * 0.23, 0.4, -0.1], [x + e * 0.03, 0.42, -0.1]]], SKIN, 1.05, SATIN, true, (i, j) => [1.1, 0.8, 0.6, 0.9][j]);
  loft(c, [[[x - 0.2, 0, -0.1], [x + 0.2, 0, -0.1], [x + 0.1, 0, -0.5], [x - 0.1, 0, -0.5]], [[x - 0.2, 0.36, -0.1], [x + 0.2, 0.36, -0.1], [x + 0.08, 0.16, -0.52], [x - 0.08, 0.16, -0.52]]], SKIN, 0.8);
  joint(c, [x - 0.2, 0.47, -0.02], [x + 0.2, 0.47, -0.02], 0.13); c.rod([x, 0.4, -0.02], [x, 2.0, -0.06], 0.075, JOINT, 0.8, METAL, 10);
  // the greave: out from the ankle, up to a point past the knee, with a second plate behind the calf
  plate(c, [shard(x, 0.5, 0.04, 0.32, 0.36), shard(x, 0.72, 0.06, 0.46, 0.5), shard(x, 1.5, 0.08, 0.6, 0.62), shard(x, 1.86, 0.12, 0.46, 0.5), shard(x, 2.42, 0.36, 0.05, 0.08)], 1.05);
  loft(c, [[[x - 0.2, 0.75, -0.24], [x + 0.2, 0.75, -0.24], [x + 0.12, 0.75, -0.36], [x - 0.12, 0.75, -0.36]], [[x - 0.27, 1.5, -0.26], [x + 0.27, 1.5, -0.26], [x + 0.16, 1.5, -0.5], [x - 0.16, 1.5, -0.5]], [[x - 0.12, 1.98, -0.3], [x + 0.12, 1.98, -0.3], [x + 0.06, 1.98, -0.42], [x - 0.06, 1.98, -0.42]]], SKIN, 0.8);
  for (const e of [-1, 1]) { ram(c, [x + e * 0.17, 0.62, -0.18], [x + e * 0.2, 1.9, -0.2], 0.034); c.tube([[x + e * 0.31, 0.8, 0.12], [x + e * 0.33, 1.45, 0.14]], 0.008, EDGE, 1.7, METAL, 5); }
  joint(c, [x - 0.26, 2.1, -0.04], [x + 0.26, 2.1, -0.04], 0.17);
  // the thigh: a slimmer blade in front, the frame and its two rams showing at the back
  c.rod([x, 2.1, -0.04], [x, 3.36, -0.02], 0.09, JOINT, 0.8, METAL, 10); plate(c, [shard(x, 2.28, 0.03, 0.34, 0.3), shard(x, 2.6, 0.07, 0.52, 0.46), shard(x, 3.1, 0.07, 0.56, 0.5), shard(x, 3.36, 0.06, 0.4, 0.4)], 1.0);
  for (const e of [-1, 1]) ram(c, [x + e * 0.13, 2.2, -0.2], [x + e * 0.15, 3.3, -0.22], 0.045); sag(c, [x + 0.05, 2.0, -0.24], [x + 0.08, 3.2, -0.26], -0.05, 0.02, RUBBER, 6);
}
function arm(c, s) {
  const x = s * 1.28;
  // a pauldron like a roof slate, three of them, one under another
  for (let i = 0; i < 3; i++) { const o = i * 0.16, y = 5.52 - i * 0.24; loft(c, [[[s * 0.86, y + 0.16, 0.42 - o * 0.4], [s * 0.86, y + 0.2, -0.42 + o * 0.3], [s * (1.72 + o * 0.5), y - 0.26, -0.3 + o * 0.3], [s * (1.86 + o * 0.5), y - 0.4, 0.02], [s * (1.66 + o * 0.5), y - 0.24, 0.36 - o * 0.4]], [[s * 0.86, y + 0.08, 0.4 - o * 0.4], [s * 0.86, y + 0.12, -0.4 + o * 0.3], [s * (1.7 + o * 0.5), y - 0.32, -0.28 + o * 0.3], [s * (1.83 + o * 0.5), y - 0.46, 0.02], [s * (1.64 + o * 0.5), y - 0.3, 0.34 - o * 0.4]]], SKIN, 1.18 - i * 0.16, SATIN, true); }
  joint(c, [s * 1.0, 5.06, -0.04], [s * 1.42, 5.06, -0.04], 0.17); c.rod([x, 5.0, -0.04], [x + s * 0.06, 3.86, -0.02], 0.075, JOINT, 0.8, METAL, 9);
  plate(c, [shard(x, 4.8, 0.02, 0.28, 0.3), shard(x + s * 0.02, 4.45, 0.03, 0.36, 0.36), shard(x + s * 0.05, 4.02, 0.02, 0.24, 0.26)], 0.95); joint(c, [x - 0.17 + s * 0.06, 3.82, -0.02], [x + 0.17 + s * 0.06, 3.82, -0.02], 0.12);
  // the forearm comes forward a little, and its plate runs on past the elbow in a point
  const f = (t) => [x + s * (0.06 + 0.05 * t), 3.82 - 1.3 * t, -0.02 + 0.34 * t]; c.rod(f(0), f(1), 0.07, JOINT, 0.8, METAL, 9);
  plate(c, [shard(f(0)[0], 4.2, -0.34, 0.04, 0.05), ...[[0.12, 0.3, 0.34], [0.45, 0.46, 0.46], [0.8, 0.36, 0.36], [0.95, 0.24, 0.26]].map(([t, w, d]) => shard(f(t)[0], f(t)[1], f(t)[2], w, d))], 1.05); c.tube([[f(0.2)[0] + s * 0.22, f(0.2)[1], f(0.2)[2] + 0.05], [f(0.85)[0] + s * 0.19, f(0.85)[1], f(0.85)[2] + 0.04]], 0.008, EDGE, 1.7, METAL, 5);
  // a hand with five fingers on it, hanging half shut
  const h = f(1.06); loft(c, [[[h[0] - 0.13, h[1], h[2] - 0.07], [h[0] + 0.13, h[1], h[2] - 0.07], [h[0] + 0.12, h[1], h[2] + 0.08], [h[0] - 0.12, h[1], h[2] + 0.08]], [[h[0] - 0.15, h[1] - 0.26, h[2] - 0.05], [h[0] + 0.15, h[1] - 0.26, h[2] - 0.05], [h[0] + 0.14, h[1] - 0.26, h[2] + 0.08], [h[0] - 0.14, h[1] - 0.26, h[2] + 0.08]]], SKIN, 0.95);
  for (let i = 0; i < 4; i++) { const u = h[0] - 0.11 + i * 0.074, l = [0.2, 0.24, 0.23, 0.18][i]; c.tube([[u, h[1] - 0.26, h[2]], [u, h[1] - 0.26 - l * 0.5, h[2] + 0.05], [u, h[1] - 0.26 - l * 0.95, h[2] + 0.01 - 0.01 * i], [u, h[1] - 0.26 - l * 1.3, h[2] - 0.07]], 0.028, JOINT, 0.8, SATIN, 7); } c.tube([[h[0] - s * 0.14, h[1] - 0.1, h[2] + 0.04], [h[0] - s * 0.2, h[1] - 0.24, h[2] + 0.13], [h[0] - s * 0.15, h[1] - 0.38, h[2] + 0.17]], 0.03, JOINT, 0.8, SATIN, 7);
}
function machine(c) {
  const { on, K } = c;
  leg(c, 0.46);
  // the hip it hasn't got a leg on: the bare ball, a bag on the end of the cables, and the bolts in a tin somewhere
  joint(c, [-0.72, 3.42, -0.02], [-0.3, 3.42, -0.02], 0.17); for (let i = 0; i < 6; i++) sag(c, [-0.46 + 0.05 * (i - 3), 3.32, 0.08 - i * 0.04], [-0.5 + 0.09 * (i - 3), 2.5 - 0.2 * hash(i, 1), 0.16 - i * 0.05], 0.0, 0.017, [RUBBER, '#8e2b22', RUBBER, '#c9a13a', '#4a3a30', RUBBER][i], 5);
  joint(c, [0.3, 3.42, -0.02], [0.72, 3.42, -0.02], 0.18);
  // pelvis, a waist you could get your arms round, and a chest like the front of a ship
  plate(c, [shard(0, 3.16, 0.04, 0.24, 0.3), shard(0, 3.42, 0.04, 0.62, 0.5), shard(0, 3.72, 0.02, 0.72, 0.52)], 1.0); for (const e of [-1, 1]) loft(c, [[[e * 0.3, 3.78, 0.3], [e * 0.62, 3.76, 0.1], [e * 0.6, 3.76, -0.2], [e * 0.3, 3.78, -0.1]], [[e * 0.38, 3.1, 0.36], [e * 0.74, 3.16, 0.12], [e * 0.72, 3.16, -0.2], [e * 0.42, 3.1, -0.1]], [[e * 0.52, 2.86, 0.3], [e * 0.66, 2.88, 0.14], [e * 0.64, 2.88, 0.0], [e * 0.52, 2.86, 0.02]]], SKIN, 1.05, SATIN, true, (i, j) => [1.1, 0.9, 0.65, 0.7][j]);
  for (const y of [3.82, 3.93, 4.04, 4.15]) c.rod([-0.2, y, -0.02], [0.2, y, -0.02], 0.055, JOINT, 0.9, METAL, 10); c.rod([0, 3.7, -0.04], [0, 4.4, -0.04], 0.13, JOINT, 0.7, METAL, 12); for (const e of [-1, 1]) ram(c, [e * 0.24, 3.74, 0.08], [e * 0.34, 4.36, 0.12], 0.04);
  plate(c, [shard(0, 4.18, 0.06, 0.46, 0.44), shard(0, 4.52, 0.12, 0.94, 0.68, 1.2), shard(0, 5.02, 0.1, 1.42, 0.8, 1.25), shard(0, 5.34, 0.0, 1.36, 0.7), shard(0, 5.5, -0.06, 0.7, 0.5)], 1.05);
  for (const e of [-1, 1]) { loft(c, [[[e * 0.06, 5.3, 0.52], [e * 0.58, 5.24, 0.26], [e * 0.6, 4.86, 0.36], [e * 0.08, 4.5, 0.66]], [[e * 0.07, 5.27, 0.6], [e * 0.56, 5.2, 0.33], [e * 0.57, 4.9, 0.43], [e * 0.09, 4.58, 0.74]]], SKIN, 1.35, SATIN, true); c.tube([[e * 0.16, 4.72, 0.72], [e * 0.52, 4.98, 0.5]], 0.01, EYE, 0.55, SATIN, 5); }
  arm(c, 1); arm(c, -1);
  // the head, down between the shoulders: a helmet that comes to a point and one red V across it
  c.rod([0, 5.44, -0.02], [0, 5.62, 0.02], 0.12, JOINT, 0.8, METAL, 12);
  plate(c, [shard(0, 5.54, 0.12, 0.2, 0.24, 1.1), shard(0, 5.7, 0.1, 0.4, 0.44, 1.25), shard(0, 5.9, 0.06, 0.46, 0.5, 1.1), shard(0, 6.14, -0.04, 0.32, 0.42), shard(0, 6.24, -0.14, 0.1, 0.2)], 1.15);
  for (const e of [-1, 1]) K.quad(K.solid, [[0, 5.76, 0.46], [e * 0.2, 5.9, 0.2], [e * 0.2, 5.855, 0.21], [0, 5.7, 0.462]].map((q) => c.P(q[0], q[1], q[2] + 0.018)), c.N(e * 0.6, 0, 0.8), K.C(EYE, on ? 2.1 : 0.4), on ? 40 : GLOSS, null, on, true);
  for (const e of [-1, 1]) loft(c, [[[e * 0.22, 5.98, 0.0], [e * 0.26, 5.98, -0.02], [e * 0.24, 5.8, -0.1], [e * 0.21, 5.8, -0.08]], [[e * 0.3, 6.5, -0.32], [e * 0.31, 6.5, -0.33], [e * 0.31, 6.42, -0.36], [e * 0.3, 6.42, -0.35]]], SKIN, 1.2);
  // the spikes off the back of the shoulders, which are its ears
  for (const [x, l, a] of [[-0.62, 1.7, -0.16], [-0.4, 1.35, -0.06], [0.44, 1.5, 0.08], [0.66, 1.9, 0.2]]) { c.rod([x, 5.2, -0.4], [x, 5.5, -0.44], 0.05, JOINT, 0.9, METAL, 8); c.rod([x, 5.5, -0.44], [x + a * l * 0.5, 5.5 + l * 0.6, -0.6], 0.022, EDGE, 1.1, METAL, 6); c.rod([x + a * l * 0.5, 5.5 + l * 0.6, -0.6], [x + a * l * 0.8, 5.5 + l, -0.72], 0.01, EDGE, 1.4, METAL, 5); }
  // its back is open: the hood up, the seat you'd lie in, and everything that makes the rest of it go
  { const z = -0.42; loft(c, [[[-0.42, 4.5, z], [0.42, 4.5, z], [0.5, 5.3, z + 0.02], [-0.5, 5.3, z + 0.02]], [[-0.4, 4.52, z - 0.05], [0.4, 4.52, z - 0.05], [0.48, 5.28, z - 0.04], [-0.48, 5.28, z - 0.04]]], '#141518', 1, MATTE, true); loft(c, [[[-0.5, 5.4, z], [0.5, 5.4, z], [0.42, 5.46, z - 0.06], [-0.42, 5.46, z - 0.06]], [[-0.4, 6.1, z - 0.62], [0.4, 6.1, z - 0.62], [0.36, 6.18, z - 0.58], [-0.36, 6.18, z - 0.58]]], SKIN, 1.1); for (const e of [-1, 1]) { ram(c, [e * 0.46, 5.2, z - 0.05], [e * 0.4, 5.86, z - 0.42], 0.022); c.R(...c.alongX(), e * 0.2 - 0.16, e * 0.2 + 0.16, z - 0.13, z - 0.05, 4.56, 5.2, 0.04, '#5a2a24', 1, CLOTH); }
    for (let i = 0; i < 9; i++) sag(c, [-0.44 + i * 0.11, 4.48, z - 0.02], [-0.3 + 0.6 * hash(i, 2), 3.8 + 0.2 * hash(i, 3), z + 0.18], -0.06, 0.014 + 0.008 * hash(i, 4), [RUBBER, '#8e2b22', COPPER, '#c9a13a', RUBBER][i % 5], 6); }
}
function wraith(c) {
  const { p, pbox, rod, tube, hw, hd, h, on, fit, lat, K } = c, Y = '#8a7436', top = Math.min(h - 0.1, 6.9), G = '#5b6063';
  machine(c);
  // the gantry: four posts, a runway over, two chain blocks on it, and a walk at the height of the chest
  for (const x of [-1, 1]) for (const z of [-1, 1]) { const X = x * (hw - 0.12), Z = z * (hd - 0.12); for (const e of [-0.075, 0.063]) pbox(X - 0.09, X + 0.09, 0, top, Z + e, Z + e + 0.012, G, 1.05, null, METAL); pbox(X - 0.006, X + 0.006, 0, top, Z - 0.063, Z + 0.063, G, 0.8, null, METAL); pbox(X - 0.17, X + 0.17, 0, 0.03, Z - 0.17, Z + 0.17, G, 1.1, null, METAL); for (let i = 0; i < 5; i++) pbox(X - 0.092, X + 0.092, 0.1 + i * 0.24, 0.22 + i * 0.24, Z - 0.077, Z + 0.077, i % 2 ? '#1c1c1c' : Y, 1, null, SATIN); }
  for (const z of [-hd + 0.12, hd - 0.12]) pbox(-hw + 0.03, hw - 0.03, top - 0.22, top, z - 0.08, z + 0.08, Y, 0.95, null, SATIN); for (const x of [-0.78, 0.78]) { pbox(x - 0.09, x + 0.09, top, top + 0.2, -hd, hd, Y, 1.05, null, SATIN); pbox(x - 0.14, x + 0.14, top - 0.12, top + 0.02, -0.2, 0.16, IRON, 1.1, null, SATIN); wheel(c, [x + 0.16, top - 0.05, -0.02], 'x', 0.13, STEEL, 4);
    const y0 = 5.62; for (let i = 0; i < Math.floor((top - 0.12 - y0) / 0.055); i++) { const y = y0 + i * 0.055, e = i % 2; pbox(x - (e ? 0.006 : 0.02), x + (e ? 0.006 : 0.02), y, y + 0.05, -0.04 - (e ? 0.02 : 0.006), -0.04 + (e ? 0.02 : 0.006), STEEL, 1.05, null, METAL); } tube([[x, y0, -0.04], [x + 0.05, y0 - 0.07, -0.04], [x, y0 - 0.13, -0.04], [x - 0.05, y0 - 0.08, -0.04]], 0.018, STEEL, 1.1, METAL, 7); for (let i = 0; i < 26; i++) pbox(x + 0.2 + (i % 2 ? 0.004 : 0.012) * -1, x + 0.2 + (i % 2 ? 0.004 : 0.012), 1.2 + i * 0.2, 1.36 + i * 0.2, -0.03, -0.01, STEEL, 0.9, null, METAL); }
  const wy = 3.05, wx0 = -hw + 0.03, wx1 = -hw + 0.86; pbox(wx0, wx1, wy - 0.05, wy, -hd + 0.03, hd - 0.03, W0, 1, { t: 'roomChequer', c: '#9a9da0' }, METAL); pbox(wx0, hw - 0.03, wy - 0.05, wy, -hd + 0.03, -hd + 0.72, W0, 1, { t: 'roomChequer', c: '#9a9da0' }, METAL);
  for (const [a, b] of [[[wx1, -hd + 0.72], [wx1, hd - 0.03]], [[wx1, -hd + 0.72], [hw - 0.03, -hd + 0.72]]]) { for (const y of [0.5, 1.0]) rod([a[0], wy + y, a[1]], [b[0], wy + y, b[1]], 0.018, y > 0.6 ? Y : G, 1.05); const n = 4; for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, z = a[1] + (b[1] - a[1]) * i / n; rod([x, wy, z], [x, wy + 1, z], 0.018, G); } pbox(Math.min(a[0], b[0]), Math.max(a[0], b[0]) + 0.012, wy, wy + 0.1, Math.min(a[1], b[1]), Math.max(a[1], b[1]) + 0.012, Y, 0.95, null, SATIN); }
  for (const e of [-0.2, 0.2]) rod([wx0 + 0.42 + e, 0, hd + 0.42], [wx0 + 0.42 + e, wy + 0.95, hd - 0.08], 0.021, G); for (let y = 0.3; y < wy; y += 0.29) rod([wx0 + 0.22, y, hd + 0.42 - 0.5 * y / (wy + 0.95)], [wx0 + 0.62, y, hd + 0.42 - 0.5 * y / (wy + 0.95)], 0.013, STEEL, 1.1);
  // work lamps clamped to the posts, pointed at whatever's being done
  for (const [x, y, z, dx, dz] of [[-hw + 0.2, 4.9, hd - 0.12, 0.5, -0.4], [hw - 0.2, 4.6, hd - 0.12, -0.5, -0.4], [hw - 0.2, 2.2, hd - 0.12, -0.5, -0.3], [0.2, wy + 1.02, -hd + 0.68, 0, 0.5]]) { rod([x, y, z], [x + dx * 0.3, y + 0.1, z + dz * 0.3], 0.014, G); lat(x + dx * 0.36, z + dz * 0.36, [[0.13, y - 0.05], [0.12, y], [0.05, y + 0.1], [0, y + 0.13]], '#c9a13a', 1, 14, SATIN); if (on) { lat(x + dx * 0.36, z + dz * 0.36, [[0, y - 0.045], [0.1, y - 0.04]], '#ffe2b0', 2.6, 14, 40); fit(x + dx * 0.7, y - 0.1, z + dz * 0.7, { k: 1.6, r: 1.3, shape: 'globe', tint: WARM }); } }
  // the drip tray, a stool, and the panel off its back leaning on a post
  pbox(-0.6, 0.4, 0.004, 0.04, -0.7, 0.4, STEEL, 0.6, null, METAL); loft(c, [[[hw - 0.5, 0, -0.5], [hw - 0.5, 0, 0.5], [hw - 0.22, 1.15, 0.56], [hw - 0.22, 1.15, -0.56]], [[hw - 0.45, 0, -0.5], [hw - 0.45, 0, 0.5], [hw - 0.17, 1.15, 0.56], [hw - 0.17, 1.15, -0.56]]], SKIN, 1.2); card(c, 'not the left one', -hw + 0.12, 1.5, hd - 0.036, 0.022); void bolts; void disc; void spool; void plateTex; void BRASS; void MATTE; void K;
}
function wraithleg(c) {
  const { p, K, F, flat, hw, hd } = c;
  // a dust sheet, its corners weighted, and the leg on it laid out the way a watchmaker would
  const n = 8; for (let i = 0; i < n; i++) flat([[-hw + i * p.w / n, -hd], [-hw + (i + 1) * p.w / n, -hd], [-hw + (i + 1) * p.w / n, hd], [-hw + i * p.w / n, hd]], 0.008 + 0.003 * hash(i, 2), '#a39a82', 0.92 + 0.14 * hash(i, 6), CLOTH);
  for (const x of [-hw + 0.08, hw - 0.08]) for (const z of [-hd + 0.08, hd - 0.08]) c.lat(x, z, [[0, 0.01], [0.05, 0.01], [0.05, 0.07], [0, 0.07]], IRON, 1, 12, METAL);
  // (standing y runs along x, and the leg's front looks up)
  const lay = { ...F, P: (x, y, z) => F.P(y - 1.72, 0.42 + z * 0.8, -x), N: (x, y, z) => F.N(y, z, -x) }; leg(kitOf(K, lay, p), 0);
  for (const x of [-1.05, -0.1, 0.85]) c.pbox(x - 0.07, x + 0.07, 0.01, 0.2, -0.3, 0.3, W0, 0.9, { t: 'roomWood', c: '#7d6143' }, MATTE);
  for (let i = 0; i < 16; i++) { const x = -hw + 0.25 + i * (p.w - 0.5) / 15; c.rod([x, 0.014, hd - 0.16], [x, 0.014 + 0.03 + 0.05 * hash(i, 1), hd - 0.16], 0.016, i % 4 ? STEEL : BRASS, 1.1, METAL, 6); } c.rod([-0.8, 0.03, -hd + 0.2], [-0.2, 0.03, -hd + 0.14], 0.02, STEEL, 1.1); c.rod([0.2, 0.03, -hd + 0.16], [0.66, 0.03, -hd + 0.2], 0.014, '#8e2b22');
}
export const WRAITH_FORMS = Object.freeze({ wraith, wraithleg });
