// A SHIP'S MACHINERY (docs/systems-helm.md "The engine room"): what stands in an engine room, and the open well between its
// gallery and its plates. Pure: batches, no GL, on gl/room-kit.js, off each piece's own size.
//
//   turbine     an engine: the gearbox and its shaft end out of the front, the turbine's split casing behind it
//   shaftline   a run of shaft from the engine to the ship's side, in its bearings
//   genset      a small turbine and its alternator on one bed
//   pumpset     two upright pumps on one manifold
//   switchgear  a switchboard against a wall
//
// `look.dress` says which machine a piece belongs to: 'port', 'stbd', 'one', 'two' (client/shared/ship-plant.js). What
// moves or lights by the state of it is `plantBatch`, built off the same numbers (LAMP_AT, SHAFT) and hung on the room as
// `helmExtra`: the lamp on each machine and the bolts and the white stripe going round on a turning shaft. The shaft
// itself is round and looks the same however far it's turned, so it's in the room and never sent again.
//
// ⚠ NOTHING HERE KNOWS WHOSE SHIP IT IS, and a lamp here is a tell-tale: it lights nothing in a baked room, so no K.fit.
import { MAT, createBatch, vtx, lin } from './ballpark-mesh.js';
import { legend } from '../../../../shared/legend-font.js';
import { MACHINES } from '../../../../shared/ship-plant.js';
import { kitOf } from './room-yacht.js';

const { GLOSS, METAL, SATIN, MATTE, EMISSIVE } = MAT, TAU = Math.PI * 2, RAD = Math.PI / 180;
const CASE = '#5f7078', DARK = '#1b1f22', STEEL = '#98a1a8', BRIGHT = '#c4ccd2', FOIL = '#b9c0c4', RAIL = '#c9a227', INK = '#e9eef0', RED = '#9c2a22', BRASS = '#c9a24a', PIPE = { sea: '#3f7f56', fire: '#a8332a', oil: '#a07a3a' };
export const SHAFT = Object.freeze({ r: 0.105, y: 0.46, flange: 0.2, step: 1.2 });   // metres: a shaft's own size, how high it lies, its couplings and how far apart
/** The colour of a machine's lamp, by the state it's in (ship-plant.js plantNow), and null for one that's out. */
export const STATE_HEX = Object.freeze({ cold: null, warming: '#ffb04a', ready: '#7fc8ff', running: '#7ee0a2', tripped: '#ff5a48' });

// ── shapes the kit hasn't got ──
// a body of revolution lying along x or z at [x, y] (or [z, y]): `prof` is [along, radius], from g0 to g1 degrees round from the right
function spool(c, axis, off, y, prof, hex, { k = 1, surf = METAL, n = 22, g0 = 0, g1 = 360, ry = 1 } = {}) {
  const at = (s, r, g) => { const a = off + Math.cos(g) * r, b = y + Math.sin(g) * r * ry; return axis === 'z' ? c.P(a, b, s) : c.P(s, b, a); };
  for (let i = 0; i + 1 < prof.length; i++) {
    const [s0, r0] = prof[i], [s1, r1] = prof[i + 1], ds = s1 - s0, dr = r1 - r0, l = Math.hypot(ds, dr); if (l < 1e-6) continue;
    const out = Math.abs(ds) / l, along = -dr / l * Math.sign(ds || 1) * (ds ? 1 : (s0 >= 0 ? 1 : -1) * Math.sign(dr || 1) * -1);
    for (let j = 0; j < n; j++) {
      const a = (g0 + (g1 - g0) * j / n) * RAD, b = (g0 + (g1 - g0) * (j + 1) / n) * RAD, m = (a + b) / 2, ca = Math.cos(m) * out, sa = Math.sin(m) * out;
      c.K.quad(c.K.solid, [at(s0, r0, a), at(s0, r0, b), at(s1, r1, b), at(s1, r1, a)], axis === 'z' ? c.N(ca, sa, along) : c.N(along, sa, ca), c.K.C(hex, k), surf, null, false, true);
    }
  }
}
const cap = (c, axis, off, y, s, r, hex, way, o) => spool(c, axis, off, y, [[s, 0], [s + way * 1e-4, r]], hex, o);
// words on a piece's side, reading left to right to whoever stands on that side of it (s: 1 its +x side, -1 the other)
const sideWords = (c, text, s, x, y, z, h, hex, k = 1) => legend({ plate: (ps, col) => c.K.quad(c.K.solid, ps.map(([a, b]) => c.P(s * x, b, z + s * a)), c.N(s, 0, 0), col, MATTE, null, true) }, String(text).toUpperCase(), 0, y, h, c.K.C(hex, k), 0, 0);
// a dial: a black ring, a cream face, a red needle
function dial(c, x, y, z, r, at) {
  spool(c, 'z', x, y, [[z, r + 0.008], [z + 0.022, r + 0.008]], DARK, { n: 14, surf: SATIN }); cap(c, 'z', x, y, z + 0.018, r, '#efe9d8', 1, { n: 14, surf: MATTE });
  const g = (-210 + 240 * at) * RAD, a = [-Math.cos(g), -Math.sin(g)];
  c.face([[x - a[1] * 0.004, y + a[0] * 0.004, z + 0.02], [x + a[1] * 0.004, y - a[0] * 0.004, z + 0.02], [x + a[0] * r * 0.8, y + a[1] * r * 0.8, z + 0.02], [x + a[0] * r * 0.8, y + a[1] * r * 0.8, z + 0.02]], [x, y, z - 1], RED, 1, MATTE);
}
const nameOf = (c) => c.p.label || MACHINES[c.p.dress]?.short || '';
// where the lamp on each kind stands, in the piece's own frame off its size
const LAMP_AT = {
  turbine: (p) => [0, p.h - 0.05, p.d / 2 - 0.42],
  genset: (p) => [-p.w / 2 + 0.24, p.h - 0.05, 0.1],
};

// ── an engine ──
function turbine(c) {
  const { pbox, lat, tube, rod, hw, hd, h, p } = c, s = p.dress === 'stbd' ? 1 : -1, y = 0.82, za = hd - 1.05;   // s: its inboard side
  // the bed: two girders on resilient feet, a drip tray between them
  for (const q of [-1, 1]) {
    pbox(q * (hw - 0.2) - 0.08, q * (hw - 0.2) + 0.08, 0.1, 0.36, -hd + 0.06, hd - 0.06, DARK, 1.25, null, SATIN);
    for (let i = 0; i < 4; i++) { const z = -hd + 0.3 + i * (2 * hd - 0.6) / 3; pbox(q * (hw - 0.2) - 0.12, q * (hw - 0.2) + 0.12, 0, 0.1, z - 0.1, z + 0.1, '#0d0f11', 1, null, MATTE); }
  }
  pbox(-hw + 0.3, hw - 0.3, 0.1, 0.13, -hd + 0.1, hd - 0.1, STEEL, 0.8, null, METAL);
  // the gearbox at the shaft end: a cast case with a bolted lid, ribs down its sides and an inspection plate
  const gw = hw - 0.12, top = h - 0.27;
  pbox(-gw, gw, 0.3, 0.8, za, hd - 0.1, CASE, 0.9, null, SATIN); pbox(-gw - 0.03, gw + 0.03, 0.79, 0.85, za - 0.02, hd - 0.08, CASE, 1.05, null, METAL);
  pbox(-gw + 0.05, gw - 0.05, 0.85, top, za + 0.03, hd - 0.14, CASE, 1, null, SATIN);
  for (const q of [-1, 1]) for (let i = 0; i < 5; i++) { const z = za + 0.12 + i * 0.18; pbox(q * gw - 0.02, q * gw + 0.02, 0.34, 0.78, z - 0.015, z + 0.015, CASE, 1.1, null, SATIN); }
  for (let i = 0; i < 6; i++) for (const q of [-1, 1]) lat(q * (gw + 0.005), za + 0.07 + i * 0.16, [[0.018, 0.85], [0.018, 0.875], [0, 0.875]], BRIGHT, 1, 6, METAL);
  pbox(-0.2, 0.2, top, top + 0.02, za + 0.12, za + 0.4, BRIGHT, 1, null, METAL);
  // the shaft out of its front, in a seal
  spool(c, 'z', 0, SHAFT.y, [[hd - 0.12, 0.24], [hd - 0.05, 0.22], [hd - 0.05, SHAFT.r]], STEEL); spool(c, 'z', 0, SHAFT.y, [[hd - 0.08, SHAFT.r], [hd, SHAFT.r]], BRIGHT);
  dial(c, -0.24, 0.99, hd - 0.14, 0.055, 0.6); dial(c, 0.24, 0.99, hd - 0.14, 0.055, 0.45);
  c.letters(nameOf(c), 0, top - 0.12, hd - 0.137, 0.075, INK);
  // the turbine: a split casing, small at the high pressure end by the gearbox and swelling to the exhaust
  const b = -hd + 0.12, prof = [[b, 0.2], [b, 0.44], [b + 0.12, 0.5], [b + 0.72, 0.5], [b + 0.9, 0.42], [b + 1.3, 0.38], [b + 1.42, 0.3], [za + 0.01, 0.3]];
  spool(c, 'z', 0, y, prof, CASE, { surf: SATIN, n: 28 }); cap(c, 'z', 0, y, b, 0.2, DARK, -1);
  // its joint, with a row of bolts down each side, and the foil lagging in hoops over the hot end
  for (const q of [-1, 1]) {
    pbox(q * 0.47 - 0.07, q * 0.47 + 0.07, y - 0.03, y + 0.03, b + 0.1, b + 0.76, CASE, 1.12, null, METAL); pbox(q * 0.39 - 0.06, q * 0.39 + 0.06, y - 0.03, y + 0.03, b + 0.76, b + 1.32, CASE, 1.12, null, METAL);
    for (let i = 0; i < 8; i++) lat(q * (i < 4 ? 0.51 : 0.42), b + 0.16 + i * 0.155, [[0.02, y + 0.03], [0.02, y + 0.06], [0, y + 0.06]], BRIGHT, 1, 6, METAL);
  }
  for (const [z, r] of [[b + 0.2, 0.505], [b + 0.42, 0.505], [b + 0.64, 0.505], [b + 1.0, 0.415], [b + 1.2, 0.395]]) spool(c, 'z', 0, y, [[z - 0.025, r], [z - 0.02, r + 0.012], [z + 0.02, r + 0.012], [z + 0.025, r]], BRASS, { g0: 8, g1: 172, n: 14 });
  spool(c, 'z', 0, y, [[b + 0.78, 0.47], [b + 0.8, 0.475], [b + 0.94, 0.44], [b + 0.96, 0.435]], FOIL, { g0: 5, g1: 175, n: 14 });
  for (const q of [-1, 1]) { pbox(q * 0.34 - 0.1, q * 0.34 + 0.1, 0.34, y - 0.3, b + 0.2, b + 0.36, DARK, 1.2, null, SATIN); pbox(q * 0.3 - 0.08, q * 0.3 + 0.08, 0.34, y - 0.24, b + 1.05, b + 1.2, DARK, 1.2, null, SATIN); }
  // where the feed comes down to it from overhead, with its stop valve
  lat(0, b + 1.12, [[0.19, y + 0.3], [0.19, y + 0.42], [0.13, y + 0.46], [0.13, h - 0.1], [0, h - 0.1]], STEEL, 0.95, 14, METAL);
  tube([[0, h - 0.24, b + 1.12], [s * 0.3, h - 0.24, b + 1.12]], 0.02, BRIGHT); wheel(c, [s * 0.31, h - 0.24, b + 1.12], 'x', 0.1, RED);
  // the oil: a cooler slung on its inboard side and the two pipes to it
  spool(c, 'z', s * (hw - 0.14), 0.52, [[b + 0.1, 0], [b + 0.12, 0.1], [b + 1.0, 0.1], [b + 1.02, 0]], STEEL, { n: 12 });
  for (const z of [b + 0.25, b + 0.85]) tube([[s * (hw - 0.14), 0.6, z], [s * (hw - 0.14), y + 0.12, z], [s * 0.44, y + 0.12, z]], 0.022, PIPE.oil, 1, SATIN);
  for (const q of [-1, 1]) { pbox(q * (gw + 0.032) - 0.003, q * (gw + 0.032) + 0.003, 0.9, 0.98, za + 0.02, za + 0.02, DARK); sideWords(c, nameOf(c), q, gw - 0.043, 1.02, (za + hd) / 2 - 0.05, 0.07, INK); }
  // a rail you can hang on to over the hot end
  for (const q of [-1, 1]) tube([[q * (hw - 0.04), 0.3, -hd + 0.1], [q * (hw - 0.04), 1.0, -hd + 0.1], [q * (hw - 0.04), 1.0, za - 0.1], [q * (hw - 0.04), 0.3, za - 0.1]], 0.016, RAIL, 1, SATIN);
  lampBody(c, LAMP_AT.turbine(p)); rod([0, top, hd - 0.42], [0, h - 0.09, hd - 0.42], 0.018, DARK);
}
function wheel(c, [x, y, z], axis, r, hex) {
  const N = 14, at = (g) => (axis === 'x' ? [x, y + Math.sin(g) * r, z + Math.cos(g) * r] : axis === 'y' ? [x + Math.cos(g) * r, y, z + Math.sin(g) * r] : [x + Math.cos(g) * r, y + Math.sin(g) * r, z]);
  for (let i = 0; i < N; i++) c.rod(at(i / N * TAU), at((i + 1) / N * TAU), 0.011, hex, 1, SATIN, 6);
  for (let i = 0; i < 2; i++) c.rod(at(i / 2 * Math.PI), at(i / 2 * Math.PI + Math.PI), 0.007, hex, 0.9, SATIN, 6);
}
// the lamp's socket; the lens is live
const lampBody = (c, [x, y, z]) => c.lat(x, z, [[0.045, y - 0.055], [0.045, y - 0.04], [0.036, y - 0.035], [0, y - 0.035]], DARK, 1.2, 12, SATIN);

// ── the shaft ──
const flangesOf = (d) => { const n = Math.max(1, Math.round(d / SHAFT.step)), out = []; for (let i = 0; i < n; i++) out.push(-d / 2 + (i + 0.5) * d / n); return out; };
function shaftline(c) {
  const { pbox, hw, hd } = c, y = SHAFT.y;
  spool(c, 'z', 0, y, [[-hd, SHAFT.r], [hd, SHAFT.r]], BRIGHT, { n: 18 });
  for (const z of flangesOf(2 * hd)) spool(c, 'z', 0, y, [[z - 0.05, SHAFT.r], [z - 0.05, SHAFT.flange], [z + 0.05, SHAFT.flange], [z + 0.05, SHAFT.r]], STEEL, { n: 18 });
  // a bearing each side of every coupling: a split block on a plinth, capped in brass, with its oil cup
  const F = flangesOf(2 * hd), at = [-hd + 0.12, ...F.slice(1).map((z, i) => (z + F[i]) / 2), hd - 0.16];
  for (const z of at) {
    pbox(-hw + 0.04, hw - 0.04, 0, 0.09, z - 0.12, z + 0.12, DARK, 1.2, null, SATIN); pbox(-0.14, 0.14, 0.09, y, z - 0.09, z + 0.09, CASE, 1, null, SATIN);
    pbox(-0.2, 0.2, y - 0.025, y + 0.025, z - 0.09, z + 0.09, CASE, 1.12, null, METAL); spool(c, 'z', 0, y, [[z - 0.085, SHAFT.r], [z - 0.085, 0.165], [z + 0.085, 0.165], [z + 0.085, SHAFT.r]], CASE, { surf: SATIN, g0: 0, g1: 180, n: 12 });
    c.lat(0, z, [[0.022, y + 0.16], [0.03, y + 0.2], [0.03, y + 0.24], [0, y + 0.25]], BRASS, 1, 10, METAL);
  }
  // the gland where it goes out through her, at the front end
  spool(c, 'z', 0, y, [[hd - 0.05, 0.16], [hd - 0.05, 0.27], [hd, 0.27]], STEEL, { n: 18 });
  // hoops over the couplings, so nobody steps on one
  for (const z of F) for (const q of [-0.09, 0.09]) c.tube([[-hw + 0.02, 0, z + q], [-hw + 0.02, y + 0.14, z + q], [-0.12, y + 0.26, z + q], [0.12, y + 0.26, z + q], [hw - 0.02, y + 0.14, z + q], [hw - 0.02, 0, z + q]], 0.013, RAIL, 1, SATIN, 6);
}

// ── a generating set ──
function genset(c) {
  const { pbox, lat, tube, hw, hd, h, p, face } = c, y = 0.66;
  for (const q of [-1, 1]) pbox(-hw + 0.04, hw - 0.04, 0.05, 0.24, q * (hd - 0.24) - 0.07, q * (hd - 0.24) + 0.07, DARK, 1.25, null, SATIN);
  for (const x of [-1, 0, 1]) for (const q of [-1, 1]) pbox(x * (hw - 0.2) - 0.09, x * (hw - 0.2) + 0.09, 0, 0.05, q * (hd - 0.24) - 0.09, q * (hd - 0.24) + 0.09, '#0d0f11', 1, null, MATTE);
  // the alternator, square and louvred, at the right as you face it
  pbox(-hw + 0.06, -0.02, 0.24, h - 0.3, -hd + 0.1, hd - 0.12, CASE, 1, null, SATIN); pbox(-hw + 0.03, 0.01, h - 0.3, h - 0.26, -hd + 0.07, hd - 0.09, CASE, 1.12, null, METAL);
  for (let i = 0; i < 6; i++) { const q = 0.32 + i * 0.045; face([[-hw + 0.14, q, hd - 0.118], [-0.1, q, hd - 0.118], [-0.1, q + 0.03, hd - 0.1], [-hw + 0.14, q + 0.03, hd - 0.1]], [0, q, 0], DARK, 1.4, MATTE); }
  // its little panel on top, tilted to you
  const px = -hw + 0.5; pbox(px - 0.28, px + 0.28, h - 0.27, h - 0.1, -0.08, 0.22, DARK, 1.3, null, SATIN);
  dial(c, px - 0.14, h - 0.185, 0.22, 0.05, 0.7); dial(c, px, h - 0.185, 0.22, 0.05, 0.5); dial(c, px + 0.14, h - 0.185, 0.22, 0.05, 0.62);
  c.letters(nameOf(c), (-hw + 0.04) / 2, h - 0.42, hd - 0.117, 0.07, INK);
  // the turbine that turns it
  spool(c, 'x', 0, y, [[-0.03, 0.12], [0.1, 0.12], [0.1, 0.27], [0.18, 0.31], [0.5, 0.31], [0.62, 0.25], [hw - 0.1, 0.25], [hw - 0.1, 0.05]], CASE, { surf: SATIN, n: 24 });
  for (const x of [0.24, 0.42, 0.7]) spool(c, 'x', 0, y, [[x - 0.02, x < 0.6 ? 0.312 : 0.252], [x - 0.018, x < 0.6 ? 0.325 : 0.265], [x + 0.018, x < 0.6 ? 0.325 : 0.265], [x + 0.02, x < 0.6 ? 0.312 : 0.252]], BRASS, { n: 20 });
  for (const q of [-1, 1]) pbox(0.14, hw - 0.16, y - 0.025, y + 0.025, q * 0.31 - 0.05, q * 0.31 + 0.05, CASE, 1.12, null, METAL);
  pbox(0.2, 0.42, 0.24, y - 0.24, -0.16, 0.16, DARK, 1.2, null, SATIN); pbox(hw - 0.3, hw - 0.16, 0.24, y - 0.2, -0.14, 0.14, DARK, 1.2, null, SATIN);
  lat(0.5, 0, [[0.12, y + 0.28], [0.12, y + 0.36], [0.085, y + 0.4], [0.085, h - 0.05], [0, h - 0.05]], STEEL, 0.95, 12, METAL);
  tube([[hw - 0.12, y, 0.2], [hw - 0.12, y, hd - 0.1], [0.12, 0.34, hd - 0.1], [0.12, 0.34, hd - 0.2]], 0.024, PIPE.oil, 1, SATIN);
  lampBody(c, LAMP_AT.genset(p)); c.rod([LAMP_AT.genset(p)[0], h - 0.27, 0.1], [LAMP_AT.genset(p)[0], h - 0.09, 0.1], 0.016, DARK);
}

// ── the pumps ──
function pumpset(c) {
  const { pbox, lat, tube, hw, hd, h, p } = c, paint = PIPE[p.dress] || PIPE.sea, m = hd - 0.22;
  pbox(-hw + 0.03, hw - 0.03, 0, 0.08, -hd + 0.05, hd - 0.05, DARK, 1.2, null, SATIN);
  for (const q of [-1, 1]) {
    const x = q * hw * 0.48;
    lat(x, -0.08, [[0.26, 0.08], [0.26, 0.13], [0.19, 0.16], [0.24, 0.24], [0.24, 0.36], [0.16, 0.44], [0.12, 0.46], [0.12, 0.6], [0.18, 0.62], [0.18, 1.06], [0.13, 1.12], [0.13, 1.18], [0, 1.18]], paint, 1, 20, SATIN);
    for (let i = 0; i < 12; i++) { const g = i / 12 * TAU; pbox(x + Math.cos(g) * 0.185 - 0.008, x + Math.cos(g) * 0.185 + 0.008, 0.66, 1.02, -0.08 + Math.sin(g) * 0.185 - 0.008, -0.08 + Math.sin(g) * 0.185 + 0.008, paint, 0.85, null, SATIN); }
    tube([[x, 0.3, 0.1], [x, 0.3, m], [x, h - 0.4, m]], 0.055, paint, 1, SATIN, 10); wheel(c, [x, h - 0.32, m], 'y', 0.09, RED); c.rod([x, h - 0.4, m], [x, h - 0.31, m], 0.014, BRIGHT);
  }
  tube([[-hw + 0.06, 0.62, m], [hw - 0.06, 0.62, m]], 0.065, paint, 1.05, SATIN, 10);
  for (const q of [-1, 0, 1]) spool(c, 'x', m, 0.62, [[q * (hw - 0.14) - 0.02, 0.066], [q * (hw - 0.14) - 0.02, 0.1], [q * (hw - 0.14) + 0.02, 0.1], [q * (hw - 0.14) + 0.02, 0.066]], STEEL, { n: 12 });
  pbox(-0.17, 0.17, 0.7, 0.98, m - 0.02, m + 0.02, DARK, 1.3, null, SATIN); dial(c, 0, 0.88, m + 0.02, 0.06, 0.55); c.letters(p.label || 'PUMPS', 0, 0.745, m + 0.023, 0.036, INK);
}

// ── the switchboard ──
function switchgear(c) {
  const { pbox, hw, hd, h, p, on } = c, n = Math.max(2, Math.round(2 * hw / 0.5)), w = (2 * hw - 0.06) / n;
  pbox(-hw, hw, 0, 0.1, -hd, hd - 0.05, '#0d0f11', 1, null, MATTE); pbox(-hw, hw, 0.1, h, -hd, hd - 0.04, '#59646b', 1, null, SATIN); pbox(-hw - 0.01, hw + 0.01, h - 0.02, h, -hd, hd - 0.02, DARK, 1.2, null, SATIN);
  c.letters(p.label || 'SWITCHBOARD', 0, h - 0.15, hd - 0.037, 0.075, INK);
  for (let i = 0; i < n; i++) {
    const x = hw - 0.03 - (i + 0.5) * w;
    pbox(x - w / 2 + 0.012, x + w / 2 - 0.012, 0.16, h - 0.24, hd - 0.04, hd - 0.015, '#6d7980', 1, null, SATIN);
    dial(c, x - 0.09, h - 0.42, hd - 0.015, 0.06, 0.35 + 0.13 * i); dial(c, x + 0.09, h - 0.42, hd - 0.015, 0.06, 0.6 - 0.09 * i);
    for (let j = 0; j < 3; j++) { pbox(x - 0.09, x + 0.09, 0.9 + j * 0.2, 1.03 + j * 0.2, hd - 0.015, hd + 0.0, DARK, 1.2, null, SATIN); pbox(x - 0.016, x + 0.016, 0.97 + j * 0.2, 1.02 + j * 0.2, hd - 0.002, hd + 0.028, j === 2 && i === n - 1 ? RED : BRIGHT, 1, null, SATIN); }
    for (let j = 0; j < 3; j++) pbox(x - 0.08 + j * 0.08 - 0.012, x - 0.08 + j * 0.08 + 0.012, h - 0.545, h - 0.525, hd - 0.015, hd - 0.009, on ? ['#7ee0a2', '#7ee0a2', '#ffb04a'][j] : DARK, on ? 1.7 : 1, null, on ? EMISSIVE : SATIN);
    pbox(x + w / 2 - 0.06, x + w / 2 - 0.045, 0.55, 0.78, hd - 0.015, hd + 0.012, BRIGHT, 1, null, METAL);
    for (let j = 0; j < 5; j++) pbox(x - w / 2 + 0.07, x + w / 2 - 0.1, 0.24 + j * 0.05, 0.262 + j * 0.05, hd - 0.0151, hd - 0.013, DARK, 1, null, MATTE);
  }
  c.letters('440 VOLTS', 0, 0.115, hd - 0.036, 0.03, '#f0c23a');
}

const ENGINE_FORMS = Object.freeze({ turbine, shaftline, genset, pumpset, switchgear });
/** Draws a form this file owns, or returns false. */
export function drawEngineForm(K, F, p) { const f = ENGINE_FORMS[p.form]; if (!f) return false; f(kitOf(K, F, p)); return true; }

// ── THE WELL (room-layout.js `well`) ── a kerb and a rail round it on the gallery, a steel edge to it from below
export function drawOpenWell(K, { wall, box: [u0, u1, v0, v1] }, { H }) {
  const B = (a, b, c, d, y0, y1, hex, k = 1, s = METAL) => K.box(a, b, c, d, y0, y1, hex, k, null, s), e = 0.05;
  const round = (o, i, y0, y1, hex, k, s) => { B(u0 - o, u1 + o, v0 - o, v0 - i, y0, y1, hex, k, s); B(u0 - o, u1 + o, v1 + i, v1 + o, y0, y1, hex, k, s); B(u0 - o, u0 - i, v0 - i, v1 + i, y0, y1, hex, k, s); B(u1 + i, u1 + o, v0 - i, v1 + i, y0, y1, hex, k, s); };
  if (wall === 'ceiling') { round(0.1, 0, H - 0.16, H - 0.001, '#4a5257', 1, SATIN); return; }
  round(e, 0, 0, 0.1, RAIL, 0.9, SATIN);
  const post = (u, v) => { K.lathe(u, v, [[0.045, 0.1], [0.045, 0.115], [0.02, 0.12], [0.02, 1.04]], STEEL, 1, 10, METAL); K.lathe(u, v, [[0.03, 0.55], [0.03, 0.6]], STEEL, 1, 10, METAL); }, q = e / 2;
  const side = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 1.35)); for (let i = 0; i < n; i++) post(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n); };
  const C = [[u0 - q, v0 - q], [u1 + q, v0 - q], [u1 + q, v1 + q], [u0 - q, v1 + q]]; C.forEach((a, i) => side(a, C[(i + 1) % 4]));
  for (const [y, r] of [[1.05, 0.024], [0.575, 0.015]]) round(q + r, q - r, y - r, y + r, y > 1 ? RAIL : STEEL, 1, SATIN);
}

// ── what moves and lights ──
// `L` the room's layout, `placed` its pieces, `show` = { port, stbd, one, two: a colour or null, turn: { port, stbd } } with
// the turns in radians. Null when the room has nothing that does.
export const hasMachines = (placed) => (placed || []).some((p) => LAMP_AT[p.form] || p.form === 'shaftline');
export function plantBatch(L, placed, show) {
  const b = createBatch(2048);
  for (const p of placed) {
    const t = (p.turn || 0) * RAD, fu = Math.sin(t), fv = -Math.cos(t), y0 = p.y0 || 0;
    const at = ([x, y, z]) => L.world(p.u - fv * x + fu * z, p.v + fu * x + fv * z, y0 + y), o = L.world(p.u, p.v, y0);
    const nr = (n) => { const q = L.world(p.u - fv * n[0] + fu * n[2], p.v + fu * n[0] + fv * n[2], y0 + n[1]), l = Math.hypot(...n) || 1; return q.map((x, i) => (x - o[i]) / l); };
    const put = (ps, n, hex, k, surf) => { const P = ps.map(at), N = nr(n), c = lin(hex).map((q) => q * k); for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, P[i], N, [0, 0], c, surf); };
    const lamp = LAMP_AT[p.form]?.(p);
    if (lamp) {
      const c = show[p.dress], [x, y, z] = lamp, A = 4, S = 10, at2 = (i, j) => { const h = i / A * Math.PI / 2, g = j / S * TAU; return [x + Math.cos(h) * Math.cos(g) * 0.036, y - 0.035 + Math.sin(h) * 0.055, z + Math.cos(h) * Math.sin(g) * 0.036]; };
      for (let i = 0; i < A; i++) for (let j = 0; j < S; j++) { const m = (j + 0.5) / S * TAU, h = (i + 0.5) / A * Math.PI / 2; put([at2(i, j), at2(i, j + 1), at2(i + 1, j + 1), at2(i + 1, j)], [Math.cos(h) * Math.cos(m), Math.sin(h), Math.cos(h) * Math.sin(m)], c || '#2a2f33', c ? 2.2 : 1, c ? EMISSIVE : GLOSS); }
    }
    if (p.form !== 'shaftline') continue;
    const g0 = show.turn?.[p.dress] || 0, hd = p.d / 2, y = SHAFT.y, on = (g, r, z) => [Math.cos(g) * r, y + Math.sin(g) * r, z];
    // a white stripe down the shaft, so you can see it going round, and the bolts in its couplings
    const F = flangesOf(p.d);
    for (let i = 0; i <= F.length; i++) { const z0 = i ? F[i - 1] + 0.055 : -hd + 0.01, z1 = i < F.length ? F[i] - 0.055 : hd - 0.06, w = 0.16; put([on(g0 - w, SHAFT.r + 0.002, z0), on(g0 + w, SHAFT.r + 0.002, z0), on(g0 + w, SHAFT.r + 0.002, z1), on(g0 - w, SHAFT.r + 0.002, z1)], [Math.cos(g0), Math.sin(g0), 0], '#f2f0e6', 1, MATTE); }
    for (const z of F) for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
      const g = g0 + i / 8 * TAU, [cx, cy] = [Math.cos(g) * 0.158, Math.sin(g) * 0.158], z1 = z + s * 0.05, z2 = z + s * 0.078, k = 0.017, q = (a, r, zz) => [cx + Math.cos(a) * r, y + cy + Math.sin(a) * r, zz];
      for (let j = 0; j < 6; j++) { const a = g + j / 6 * TAU, e = g + (j + 1) / 6 * TAU, m = (a + e) / 2; put([q(a, k, z1), q(e, k, z1), q(e, k, z2), q(a, k, z2)], [Math.cos(m), Math.sin(m), 0], i ? BRIGHT : RAIL, 0.9, METAL); if (j % 2 === 0) put([[cx, y + cy, z2], q(a, k, z2), q(e, k, z2), q(e + TAU / 6, k, z2)], [0, 0, s], i ? BRIGHT : RAIL, 1, METAL); }
    }
  }
  return b;
}
