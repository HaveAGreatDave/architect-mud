// Blackdamp: building-model arms for the Null's hideout at the foot of Mount Cinder (docs/proposals/blackdamp.md).
//
// The rules, all of them David's:
//   · Black outside. Low angular shells in matte plate the Null lapped by hand over a timber frame. No windows, no
//     lettering, and nothing on them says who built them.
//   · Close up you can tell it was made by people: the laps don't quite line up, and one corner is always being mended.
//   · Cyan is the cloak's own gear and nothing else's, so there's none on the Lookout. Its one light is an oil lamp on
//     the side away from the trail. The Mast House has seven small ones, one over each cable that goes to a post.
//
// Built with glass/scrap-kit.js in metres from the tile's middle: x along the front, y out of the door, z up. The
// blind side (-y) is the one the trail comes to; the door is round the back.
// ⚠ Nothing here reads `fh` or `h` (see the kit's header).
import { armLivePart, drawPlume, facePt, glowPool, markDoorway } from '../../windshield.js';
import { TILE, scrapKit } from '../scrap-kit.js';

const m = (c, fam = 'plate') => ({ c, fam });
const BLACK = [m([48, 48, 52]), m([41, 41, 45]), m([58, 57, 60]), m([35, 35, 40])];
const EDGE = m([31, 31, 35], 'struct'), LAP = m([20, 20, 23], 'plain'), VOID = m([10, 10, 11], 'plain'), STEEL = m([92, 92, 94], 'metal');
const PRIMER = m([112, 104, 96]), BRASS = m([178, 134, 62], 'metal'), TIMBER = m([126, 96, 64], 'timber'), TIMBER_DK = m([84, 62, 42], 'timber');
const ASH = m([120, 108, 96], 'gravel'), ROPE = m([132, 112, 82], 'bale'), CLOTH = m([88, 84, 74], 'bale'), LENS = m([58, 82, 88], 'tile');
const CYAN = { c: [120, 226, 240], n: [128, 238, 255], glow: 1 }, COPPER = m([172, 104, 62], 'metal'), PORCELAIN = m([196, 192, 182], 'tile');
const ROCK = [m([62, 58, 57], 'stone'), m([50, 47, 47], 'stone'), m([74, 68, 64], 'stone'), m([42, 40, 41], 'stone')], WET = [m([38, 37, 40], 'stone'), m([32, 31, 34], 'stone')], SALT = m([148, 142, 128], 'stone'), DUSTED = [m([98, 91, 85], 'gravel'), m([84, 79, 75], 'stone'), m([110, 101, 92], 'gravel')];
const FLAME = { c: [232, 178, 96], n: [255, 190, 104], glow: 1 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Convex polygon `P` ([u, v] points, anticlockwise) cut by the box a..b, c..d.
function clipBox(P, a, b, c, d) {
  for (const [k, lim, keep] of [[0, a, 1], [0, b, -1], [1, c, 1], [1, d, -1]]) {
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], ip = (p[k] - lim) * keep >= 0, iq = (q[k] - lim) * keep >= 0;
      if (ip) out.push(p);
      if (ip !== iq) { const t = (lim - p[k]) / (q[k] - p[k]); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    P = out;
    if (P.length < 3) return [];
  }
  return P;
}

// One flat facet of a shell, clad in plates lapped like slates: each course overhangs the one under it, so its lower
// edge stands off and shows a dark line. `poly` is a convex run of points in metres and `from` a point inside the
// shell. `s` seeds which plate is which shade. `o.open(p)` leaves out the plate over point p, `o.backing: 0` leaves
// the dark sheet behind them out too, for a corner with its frame showing.
function clad(K, poly, from, s, o = {}) {
  if (!K.mesh) return;
  const R = K.R, c = poly.reduce((a, p) => add(a, p, 1 / poly.length), [0, 0, 0]);
  let n = unit(cross(sub(poly[1], poly[0]), sub(poly[2], poly[0])));
  if (dot(n, sub(c, from)) < 0) n = n.map((v) => -v);
  // u runs level along the facet, v up its slope
  const U = Math.abs(n[2]) > 0.98 ? [1, 0, 0] : unit(cross([0, 0, 1], n)), V = cross(n, U);
  const flat = poly.map((p) => [dot(sub(p, c), U), dot(sub(p, c), V)]);
  const area = flat.reduce((a, p, i) => { const q = flat[(i + 1) % flat.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  if (area < 0) flat.reverse();
  const us = flat.map((p) => p[0]), vs = flat.map((p) => p[1]), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const to = (u, v, lift) => add(add(add(c, U, u), V, v), n, lift);
  if (o.backing !== 0) K.face(flat.map((p) => to(p[0], p[1], 0)), LAP, { n, even: 1 });
  const H = o.course || 0.86, W = o.width || 1.5, rows = Math.max(1, Math.round((v1 - v0) / H)), h = (v1 - v0) / rows;
  for (let j = 0; j < rows; j++) {
    // brick-bonded, each course started its own way in
    const n0 = Math.ceil((u1 - u0) / W) + 1, off = (j % 2 ? 0.5 : 0) + (R(s + j) - 0.5) * 0.22, a0 = v0 + j * h, a1 = a0 + h;
    for (let i = -1; i < n0; i++) {
      const b0 = u0 + (i + off) * W, k = s + 10 + j * 31 + i;
      const P = clipBox(flat, b0 + 0.018, b0 + W - 0.018, a0, a1);
      if (P.length < 3) continue;
      const mid = P.reduce((q, p) => [q[0] + p[0] / P.length, q[1] + p[1] / P.length], [0, 0]);
      if (o.open && o.open(to(mid[0], mid[1], 0))) continue;
      // the foot of a plate stands further off than its head, and no two quite the same
      const foot = 0.06 + R(k) * 0.035, head = 0.012, at = (p) => to(p[0], p[1], foot + (head - foot) * (p[1] - a0) / h);
      const mat = R(k + 7) < 0.035 ? PRIMER : BLACK[Math.floor(R(k + 3) * BLACK.length)];
      K.face(P.map(at), mat, { n, even: 1 });
      // its lower edge
      const low = P.filter((p) => p[1] < a0 + 0.02).sort((p, q) => p[0] - q[0]);
      if (low.length > 1) { const p = low[0], q = low[low.length - 1]; K.face([at(p), at(q), to(q[0], q[1], 0.004), to(p[0], p[1], 0.004)], LAP, { n: V.map((v) => -v), even: 1 }); }
      // two bolts at its foot
      if (o.bolts !== 0) for (const e of [b0 + 0.13, b0 + W - 0.13]) {
        const g = 0.022, y = a0 + 0.12, Q = clipBox(flat, e - g, e + g, y - g, y + g);
        if (Q.length > 3) K.face(Q.map((p) => to(p[0], p[1], foot + 0.012)), STEEL, { n, even: 1, dark: 0.7 });
      }
    }
  }
}
// The angle iron over a crease, so an edge catches the light.
const crease = (K, p, q, r = 0.05) => K.bar(p, q, r, EDGE, 4);

// ── THE LOOKOUT ──────────────────────────────────────────────────────────────────────────────
// A wedge about eleven metres by eight, and no more than four high. Its blind side is a sloped chin with a slot over
// it under a deep brow; the roof climbs from the brow to a ridge that rises toward one end, and falls to an eave over
// the door. The two ends are folded in to a point at mid height, so there's no upright wall on it anywhere.
const PT = {
  P0: [-5.5, -4.7, 0], P1: [4.8, -4.7, 0],                 // the foot of the chin
  Q0: [-4.55, -3.8, 1.12], Q1: [3.95, -3.8, 1.12],         // the slot's sill
  R0: [-4.75, -4.2, 1.7], R1: [4.15, -4.2, 1.7],           // the brow
  S0: [-2.7, 0.7, 2.95], S1: [2.9, 0.7, 3.8],              // the ridge
  T0: [-4.25, 3.32, 2.32], T1: [4.05, 3.40, 2.78],         // the eave over the door
  U0: [-4.75, 2.92, 0], U1: [4.55, 2.92, 0],               // the foot of the door's wall
  V0: [-5.75, 0.1, 1.35], V1: [5.6, -0.1, 1.65],           // the points the ends fold in to
};
const IN = [0, -0.4, 1.2];                                 // inside it, for which way a facet faces
const DOOR = { x: 0.7, w: 0.78, h: 2.05, y: 3.52, lamp: 1, tube: 1 };   // the middle, half its width, its head, the face it slides on
const MEND = -2.45;                                        // the door's wall is stripped to its frame this side of here
const LAMP = [2.22, 3.86, 1.86];

const DARK = 'ty_ot_dark';                                  // the mass's own palette, for its shadow and from far off
function lookout(K) {
  const R = K.R, A = K.at(0, 0), { P0, P1, Q0, Q1, R0, R1, S0, S1, T0, T1, U0, U1, V0, V1 } = PT;

  // 1) THE MASS, in steps kept inside the shell.
  K.solid(A, -4.5, 4.3, -3.7, 2.7, 0, 1.5, EDGE, { skip: 'b', dark: 0.5, pal: DARK });
  K.solid(A, -3.9, 3.7, -2.6, 2.8, 1.5, 2.1, EDGE, { skip: 'b', dark: 0.5, pal: DARK });
  K.solid(A, -1.8, 3.2, -0.9, 2.1, 2.1, 2.7, EDGE, { skip: 'b', dark: 0.5, pal: DARK });
  K.solid(A, 0.7, 2.7, 0.1, 1.2, 2.7, 3.3, EDGE, { skip: 'b', dark: 0.5, pal: DARK });

  // 2) THE SHELL.
  clad(K, [P0, P1, Q1, Q0], IN, 100);                                             // the chin
  clad(K, [R0, R1, S1], IN, 200); clad(K, [R0, S1, S0], IN, 260);                 // the roof up from the brow, creased corner to corner
  clad(K, [T0, T1, S1], IN, 320); clad(K, [T0, S1, S0], IN, 380);                 // and down to the eave
  for (const [P, Q, r, S, T, U, V, s] of [[P0, Q0, R0, S0, T0, U0, V0, 440], [P1, Q1, R1, S1, T1, U1, V1, 520]]) {
    clad(K, [P, U, V], IN, s); clad(K, [U, T, V], IN, s + 14); clad(K, [T, S, V], IN, s + 28); clad(K, [S, r, V], IN, s + 42);
    clad(K, [r, Q, V], IN, s + 56, { bolts: 0 }); clad(K, [Q, P, V], IN, s + 63);
    for (const e of [P, U, T, S, r]) crease(K, e, V);
    crease(K, U, T); crease(K, T, S); crease(K, S, r);
  }
  for (const [p, q, r] of [[R0, R1, 0.085], [S0, S1, 0.07], [T0, T1, 0.06], [Q0, Q1, 0.05], [R0, S1, 0.035], [T0, S1, 0.035]]) crease(K, p, q, r);

  // 3) THE DOOR'S WALL, leaning out under its eave. Everything past MEND has its plates off.
  const cut = (x) => { const f = (x - U0[0]) / (U1[0] - U0[0]), g = (x - T0[0]) / (T1[0] - T0[0]); return [lerp(U0, U1, f), lerp(T0, T1, g)]; };
  const [mb, mt] = cut(MEND);
  clad(K, [mb, U1, T1, mt], IN, 620, { open: (p) => Math.abs(p[0] - DOOR.x) < DOOR.w + 0.1 && p[2] < 1.9 });
  mending(K, mb, mt);

  // 4) THE SLOT: a dark letterbox under the brow, seven plates on a rail to shut it, and what looks out of it.
  if (K.mesh) {
    const y = -3.38, z0 = 1.06, z1 = 1.8;
    K.face([[Q0[0], y, z1], [Q1[0], y, z1], [Q1[0], y, z0], [Q0[0], y, z0]], VOID, { n: [0, -1, 0], even: 1 });
    K.face([Q0, Q1, [Q1[0], y, z0], [Q0[0], y, z0]], EDGE, { n: [0, 0, 1], dark: 0.6 });
    K.face([R0, R1, [R1[0], y, z1], [R0[0], y, z1]], LAP, { n: [0, 0, -1] });
    for (let i = 0; i < 7; i++) {
      const w = 1.18, open = i === 1 || i === 2 || i === 5, x = Q0[0] + 0.12 + i * w, x1 = x + w - 0.05, shift = open ? 0.62 : 0;
      K.box(A, x + shift, x1 + shift, -3.74 + (open ? 0.05 : 0), -3.7 + (open ? 0.05 : 0), 1.1, 1.7, BLACK[(i * 3) % 4]);
      K.box(A, x + shift + 0.5, x + shift + 0.6, -3.79, -3.73, 1.4, 1.47, STEEL);
    }
    K.bar([Q0[0], -3.68, 1.115], [Q1[0], -3.68, 1.115], 0.02, STEEL, 4);
    // a brass glass on a rest in the wide gap
    const e = [-1.86, -3.55, 1.46], to = [-1.94, -4.02, 1.43];
    K.lathe(K.along(e, to), [[0.055, 0], [0.055, 0.2], [0.075, 0.2], [0.075, 0.48]], 10, [BRASS, BRASS, EDGE], { cap: LENS });
  }

  // 5) THE PERISCOPE: a black tube through a brass collar, guyed to the roof, with its glass turned to the trail.
  { const x = 1.7, y = -0.55, z = 3.12, top = 6.5;
    K.solid(K.at(x, y, z, 0.3), -0.09, 0.09, -0.09, 0.09, 0, top - z, EDGE, { pal: DARK });
    K.lathe(K.at(x, y, z - 0.2), [[0.36, 0], [0.32, 0.2], [0.2, 0.3], [0.2, 0.52]], 12, [EDGE, BRASS, BRASS], { cap: EDGE });
    K.lathe(K.at(x, y, z), [[0.115, 0.2], [0.115, 1.7], [0.09, 1.74], [0.09, top - z]], 10, BLACK[1]);
    for (const h of [0.75, 1.68]) K.lathe(K.at(x, y, z + h), [[0.135, 0], [0.135, 0.06]], 10, BRASS, { cap: BRASS });
    // the head: a hood with a raked front, and the prism's face in it
    K.hex(K.at(x, y, top, 0), [[-0.17, -0.2, -0.05], [0.17, -0.2, -0.05], [0.17, 0.18, -0.05], [-0.17, 0.18, -0.05], [-0.17, -0.36, 0.42], [0.17, -0.36, 0.42], [0.17, 0.1, 0.42], [-0.17, 0.1, 0.42]], BLACK[0]);
    if (K.mesh) K.face([[-0.12, -0.352, 0.37], [0.12, -0.352, 0.37], [0.12, -0.222, 0], [-0.12, -0.222, 0]].map((p) => [x + p[0], y + p[1] - 0.012, top + p[2]]), LENS, { n: [0, -1, 0.3], even: 1 });
    for (const [gx, gy, gz] of [[-0.5, -2.6, 2.32], [3.5, -1.7, 2.62], [1.4, 1.9, 3.32]]) K.bar([x, y, z + 1.7], [gx, gy, gz], 0.012, STEEL, 3);
    // the wheel that turns it, brought out on the roof so it can be freed when the ash gets in
    K.lathe(K.along([x + 0.2, y, z + 0.42], [x + 0.52, y, z + 0.42]), [[0.03, 0], [0.03, 0.3], [0.19, 0.3], [0.19, 0.335]], 10, STEEL, { cap: STEEL });
  }
  // 6) THE VENT: a cowl on the low end of the roof, its slats turned down.
  { const V = K.at(-2.1, 1.5, 2.72, -0.12);
    K.box(V, -0.55, 0.55, -0.4, 0.4, -0.2, 0.34, BLACK[1]); K.hex(V, [[-0.66, -0.52, 0.34], [0.66, -0.52, 0.34], [0.66, 0.52, 0.34], [-0.66, 0.52, 0.34], [-0.42, -0.26, 0.56], [0.42, -0.26, 0.56], [0.42, 0.26, 0.56], [-0.42, 0.26, 0.56]], BLACK[2]);
    for (let i = 0; i < 4; i++) K.quad(V, [[-0.48, 0.41, 0.28 - i * 0.12], [0.48, 0.41, 0.28 - i * 0.12], [0.48, 0.49, 0.2 - i * 0.12], [-0.48, 0.49, 0.2 - i * 0.12]], STEEL, { n: [0, 0.7, 0.7], dark: 0.7 });
  }

  doorway(K, DOOR);
  yard(K);
  // the lines that hold it down when the mountain goes off
  for (const [p, q] of [[T0, [-6.4, 5.2, 0]], [T1, [6.1, 5.3, 0]], [R0, [-6.7, -6.4, 0]], [R1, [6.2, -6.3, 0]]]) {
    K.bar(p, add(q, [0, 0, 0.32]), 0.022, STEEL, 4); K.lathe(K.at(q[0], q[1]), [[0.09, 0], [0.05, 0.36]], 6, EDGE, { cap: EDGE });
    const u = lerp(p, add(q, [0, 0, 0.32]), 0.72), v = lerp(p, add(q, [0, 0, 0.32]), 0.84); K.bar(u, v, 0.05, STEEL, 6);   // the turnbuckle
  }
}

// The corner being mended: the frame the plates hang on, in sawn timber, and dark behind it.
function mending(K, mb, mt) {
  if (!K.mesh) return;
  const { U0, T0 } = PT, back = [0, -0.34, 0], in3 = (p) => add(p, back);
  K.face([in3(U0), in3(mb), in3(mt), in3(T0)], VOID, { n: [0, 1, 0], even: 1 });
  K.face([mb, in3(mb), in3(mt), mt], TIMBER_DK, { n: [-1, 0, 0] });
  const on = (f, g, d = -0.05) => add(lerp(lerp(U0, mb, f), lerp(T0, mt, f), g), [0, d, 0]);
  const beam = (a, b, r = 0.06, mat = TIMBER) => K.bar(a, b, r, mat, 4);
  for (const f of [0.04, 0.35, 0.68, 0.97]) beam(on(f, 0), on(f, 1));
  for (const g of [0.03, 0.5, 0.97]) beam(on(0, g, -0.02), on(1, g, -0.02), 0.055);
  beam(on(0.05, 0.04, -0.14), on(0.66, 0.96, -0.14), 0.045, TIMBER_DK);
  // two plates already back on at the foot, bare metal
  for (const [f, s] of [[0.52, 1], [0.03, 2]]) K.face([on(f, 0.3, 0.05), on(f + 0.44, 0.3, 0.05), on(f + 0.44, 0.02, 0.09), on(f, 0.02, 0.09)], s === 1 ? PRIMER : BLACK[0], { n: [0, 1, 0.1] });
}

// The door: a plate box stood in the leaning wall, and a leaf that slides on its face off a rail, with an iron weight
// on a chain to do the lifting. Shut, as it always is.
function doorway(K, D) {
  const { x, w, h, y } = D, A = K.at(x, 0), in0 = y - 0.82;   // `in0`: how far back the box runs into the wall
  K.solid(A, -w - 0.3, -w, in0, y, 0, h + 0.28, EDGE, { skip: 'b', pal: DARK }); K.solid(A, w, w + 0.3, in0, y, 0, h + 0.28, EDGE, { skip: 'b', pal: DARK });
  K.solid(A, -w, w, in0, y, h, h + 0.28, EDGE, { pal: DARK });
  if (!K.mesh) return;
  K.quad(A, [[-w, y - 0.12, h], [w, y - 0.12, h], [w, y - 0.12, 0], [-w, y - 0.12, 0]], VOID, { n: [0, 1, 0] });
  // the leaf, two sheets and the straps across them
  const L = w + 0.12, f = y + 0.03;
  K.box(A, -L, L, f, f + 0.07, 0.04, h + 0.06, BLACK[2]);
  for (const z of [0.3, 1.04, 1.78]) { K.box(A, -L - 0.01, L + 0.01, f + 0.07, f + 0.095, z, z + 0.13, EDGE); for (let i = 0; i < 5; i++) K.quad(A, [[-L + 0.13 + i * 0.385 - 0.025, f + 0.1, z + 0.09], [-L + 0.13 + i * 0.385 + 0.025, f + 0.1, z + 0.09], [-L + 0.13 + i * 0.385 + 0.025, f + 0.1, z + 0.04], [-L + 0.13 + i * 0.385 - 0.025, f + 0.1, z + 0.04]], STEEL, { n: [0, 1, 0] }); }
  K.bar([x + 0.6, f + 0.13, 0.86], [x + 0.6, f + 0.13, 1.4], 0.02, BRASS, 6); for (const z of [0.86, 1.4]) K.bar([x + 0.6, f + 0.07, z], [x + 0.6, f + 0.15, z], 0.02, BRASS, 5);   // the pull, worn bright
  // the rail, its two hangers, and the chain over a wheel to the weight
  const rz = h + 0.2, rx = -w - 2.1;
  K.box(A, rx, w + 0.35, f - 0.01, f + 0.05, rz, rz + 0.1, STEEL); for (const q of [rx + 0.1, -1.6, w + 0.2]) K.box(A, q - 0.05, q + 0.05, y - 0.52, f, rz + 0.02, rz + 0.09, EDGE);
  for (const q of [-0.55, 0.55]) { K.box(A, q - 0.05, q + 0.05, f + 0.05, f + 0.09, h - 0.1, rz + 0.12, EDGE); K.lathe(K.along([x + q, f + 0.02, rz + 0.15], [x + q, f + 0.11, rz + 0.15]), [[0.075, 0], [0.075, 0.09]], 10, STEEL, { cap: BRASS }); }
  const wx = x + rx + 0.12; K.lathe(K.along([wx, f + 0.01, rz + 0.02], [wx, f + 0.12, rz + 0.02]), [[0.13, 0], [0.13, 0.11]], 12, EDGE, { cap: STEEL });
  K.bar([x - L, f + 0.08, rz + 0.02], [wx, f + 0.08, rz + 0.15], 0.014, STEEL, 3); K.bar([wx - 0.12, f + 0.07, rz], [wx - 0.12, f + 0.07, 1.1], 0.014, STEEL, 3);
  K.box(K.at(wx - 0.12, f + 0.07), -0.11, 0.11, -0.07, 0.07, 0.5, 1.1, EDGE); for (const z of [0.68, 0.88]) K.box(K.at(wx - 0.12, f + 0.07), -0.12, 0.12, -0.08, 0.08, z, z + 0.02, STEEL);
  // the step, and boards out over the ash
  K.box(A, -w - 0.2, w + 0.2, y, y + 0.62, 0, 0.1, STEEL, { skip: 'b' });
  for (let i = 0; i < 9; i++) { const v = y + 0.86 + i * 0.36, s = (K.R(700 + i) - 0.5) * 0.12; K.box(K.at(x + s, v, 0, s * 0.5), -0.6, 0.6, -0.14, 0.14, 0.05, 0.1, i % 4 === 1 ? TIMBER_DK : TIMBER, { skip: 'b' }); }
  for (const q of [-0.42, 0.42]) K.bar([x + q, y + 0.7, 0.03], [x + q, y + 4, 0.03], 0.035, TIMBER_DK, 4);
  // the lamp on its arm, hooded from above
  if (D.lamp) {
  K.bar([LAMP[0], 3.1, LAMP[2] + 0.42], [LAMP[0], LAMP[1], LAMP[2] + 0.4], 0.02, EDGE, 4);
  K.bar([LAMP[0], LAMP[1], LAMP[2] + 0.4], [LAMP[0], LAMP[1], LAMP[2] + 0.2], 0.01, STEEL, 3);
  K.lathe(K.at(LAMP[0], LAMP[1], LAMP[2] - 0.17), [[0.09, 0], [0.09, 0.06], [0.05, 0.08]], 10, BRASS, { cap: BRASS });
  K.lathe(K.at(LAMP[0], LAMP[1], LAMP[2] - 0.09), [[0.045, 0], [0.07, 0.08], [0.045, 0.19]], 10, FLAME);
  K.lathe(K.at(LAMP[0], LAMP[1], LAMP[2] + 0.1), [[0.17, 0], [0.05, 0.1], [0.03, 0.13]], 12, EDGE, { cap: BRASS });
  }
  // a speaking tube by the door, with its cap on a chain. There's no bell and no wire
  if (!D.tube) return;
  const T = [x - w - 0.62, 3.26, 1.42];
  K.bar([T[0], 3.0, 0], [T[0], 3.24, 1.36], 0.032, BRASS, 8); K.lathe(K.along(T, add(T, [0, 0.24, 0.1])), [[0.032, 0], [0.04, 0.12], [0.095, 0.24]], 12, BRASS, { cap: VOID });
  K.bar(add(T, [0.03, 0.12, -0.02]), add(T, [0.05, 0.14, -0.3]), 0.006, BRASS, 3); K.lathe(K.at(T[0] + 0.05, T[1] + 0.14, T[2] - 0.36), [[0.06, 0], [0.06, 0.05]], 10, BRASS, { cap: BRASS });
}

// Ash banked on a wall from p to q (its foot, in plan), running `out` metres off it the way `n` points and `h` deep where it
// lies thickest. Lit as the ground is (its faces all say up), so it's a slope of the same ash and not a thing put down on it.
function drift(K, p, q, n, out, h, s) {
  const N = 22, J = 4, R = K.R, L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const at = (i, j) => {
    const t = i / N, k = j / J, e = Math.sin(Math.PI * t) ** 0.55, w = 0.72 + 0.28 * Math.sin(t * 9.1 + s) + 0.18 * (R(s + i) - 0.5);
    const lean = (t - 0.5) * L * 0.34 * k * k;   // it fans a little as it runs out
    const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, g = (k * (1 + 0.25 * e) - 0.12) * out * e * w;
    return [x + n[0] * g + (q[0] - p[0]) / L * lean, y + n[1] * g + (q[1] - p[1]) / L * lean, Math.max(-0.02, h * e * w * (1 - k) ** 1.7 - 0.012)];
  };
  // its own normal at every corner, half way to straight up, so it shades as one slope and still sits in with the ground
  const up = (i, j) => { const a = sub(at(Math.min(N, i + 1), j), at(Math.max(0, i - 1), j)), b = sub(at(i, Math.min(J, j + 1)), at(i, Math.max(0, j - 1))); let c = cross(a, b); if (c[2] < 0) c = c.map((v) => -v); return unit(add([0, 0, 1], unit(c), 0.55)); };
  for (let i = 0; i < N; i++) for (let j = 0; j < J; j++) {
    const Q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    for (const T of [[0, 1, 2], [0, 2, 3]]) K.face(T.map((k) => at(...Q[k])), ASH, { n: [0, 0, 1], vn: T.map((k) => up(...Q[k])), dark: 1.35 });
  }
}

// What's lying about: the mending, and somewhere to sit out of the wind.
function yard(K) {
  if (!K.mesh) return;
  // ash blown up against the blind side and round the ends
  drift(K, [-5.6, -4.7], [4.85, -4.7], [0, -1], 1.15, 0.46, 900); drift(K, [4.8, -4.6], [4.6, 2.7], [1, 0], 0.95, 0.36, 960); drift(K, [-4.8, 2.4], [-5.5, -4.6], [-1, 0], 1.05, 0.5, 990);
  // the plates waiting to go back, flat on two bearers, and one stood against the frame
  const S = K.at(-4.2, 5.3, 0, 0.16);
  for (const v of [-0.3, 0.3]) K.box(S, -0.75, 0.75, v - 0.05, v + 0.05, 0, 0.1, TIMBER_DK, { skip: 'b' });
  for (let i = 0; i < 6; i++) { const j = (K.R(720 + i) - 0.5) * 0.1; K.box(S, -0.6 + j, 0.56 + j, -0.36 - j, 0.34 - j, 0.1 + i * 0.03, 0.125 + i * 0.03, i > 3 ? PRIMER : BLACK[i % 4]); }
  K.face([[-4.4, 3.5, 1.02], [-3.3, 3.5, 1.06], [-3.24, 3.86, 0.02], [-4.36, 3.86, 0.02]], PRIMER, { n: [0, 0.95, 0.3] });
  // soot in a bucket with the brush across it, a trestle, a tool roll laid out in order
  K.lathe(K.at(-5.45, 4.5), [[0.13, 0], [0.17, 0.3]], 12, STEEL, { cap: VOID }); K.bar([-5.66, 4.46, 0.31], [-5.26, 4.56, 0.34], 0.018, TIMBER, 5); K.box(K.at(-5.24, 4.57, 0.3, 0.25), 0, 0.16, -0.04, 0.04, 0, 0.05, VOID);
  const T = K.at(-2.5, 5.0, 0, -0.1);
  K.box(T, -0.62, 0.62, -0.17, 0.17, 0.62, 0.68, TIMBER); for (const a of [-0.5, 0.5]) for (const b of [-1, 1]) K.bar(K.P(T, a, b * 0.24, 0), K.P(T, a, b * 0.05, 0.63), 0.026, TIMBER_DK, 4);
  K.quad(T, [[-0.56, -0.14, 0.685], [0.5, -0.14, 0.685], [0.5, 0.14, 0.685], [-0.56, 0.14, 0.685]], CLOTH, { n: [0, 0, 1] });
  for (let i = 0; i < 7; i++) { const u = -0.46 + i * 0.14, l = 0.08 + (i % 3) * 0.02; K.bar(K.P(T, u, -0.09, 0.7), K.P(T, u, l - 0.02, 0.7), 0.009 + (i % 2) * 0.005, i % 3 ? STEEL : BRASS, 4); }
  // a box to sit on in the lee, the mug on it, and somebody's boots upside down on two pegs
  const C = K.at(3.35, 3.9, 0, -0.18); K.box(C, -0.36, 0.36, -0.2, 0.2, 0, 0.44, TIMBER, { skip: 'b' }); for (const z of [0.1, 0.3]) K.box(C, -0.37, 0.37, -0.21, 0.21, z, z + 0.05, TIMBER_DK);
  K.lathe(K.at(3.5, 3.86, 0.44), [[0.045, 0], [0.045, 0.1]], 10, CLOTH, { cap: VOID });
  for (const k of [0, 1]) { const b = K.at(4.35 + k * 0.24, 3.62 + k * 0.02, 0, 0.1); K.bar(K.P(b, 0, 0, 0), K.P(b, 0, 0.02, 0.62), 0.018, TIMBER_DK, 4); K.lathe(K.by(b, 0, 0.02, 0.3), [[0.075, 0], [0.065, 0.3]], 8, EDGE, { foot: VOID }); K.box(K.by(b, 0, 0.02, 0.58), -0.05, 0.05, -0.08, 0.2, 0, 0.1, EDGE); }
  K.lathe(K.at(3.95, 4.5), [[0.27, 0], [0.29, 0.4], [0.27, 0.8]], 12, BLACK[1], { cap: EDGE }); K.lathe(K.at(3.95, 4.5, 0.8), [[0.05, 0], [0.24, 0.22]], 12, STEEL, { cap: VOID });   // the water drum, and the funnel in it
  for (let i = 0; i < 3; i++) K.lathe(K.at(2.62, 4.35, 0.01 + i * 0.045), [[0.2, 0], [0.24, 0.022], [0.2, 0.045]], 14, ROPE);
}

// The air round the lamp, and a little of it on the ash below, at night.
function lampGlow(ctx, cam, dx, dy, E, night, alpha) {
  if (!night) return;
  const FL = cam.FL || 400, put = (y, z, r, a) => { const [wx, wy] = facePt(dx, dy, LAMP[0] / TILE, y / TILE, E); glowPool(ctx, cam, wx, wy, z / TILE, '255,138,56', r / TILE * FL, alpha * a, { add: true, max: 420, air: true }); };
  for (const [r, a] of [[0.35, 0.2], [0.95, 0.15], [2.1, 0.07]]) put(LAMP[1], LAMP[2], r, a);
  for (const [y, a] of [[4.6, 0.05], [5.5, 0.03]]) put(y, 0.05, 1.5, a);
}

// ── THE MAST HOUSE ───────────────────────────────────────────────────────────────────────────
// A black shed that climbs toward the mast at its east end. What keeps the cloak up is in here, so it's the noisiest thing
// on the surface: two cowls to let the heat out, and a cable for every post coming out of the front of it and going into
// the ground. The mast is steel nobody painted, held up by its stays, and the dish listens a little over the horizon.
const mh = { back: (z) => -3.1 + 0.3 * z, front: (z) => 2.72 - 0.17 * z, west: (z) => -5.6 + 0.42 * z, east: (z) => 3.0 - 0.13 * z };
const mhP = (x, y, z) => [mh[x](z), mh[y](z), z];
const MH = {
  A0: mhP('west', 'back', 0), A1: mhP('east', 'back', 0), A2: mhP('east', 'front', 0), A3: mhP('west', 'front', 0),
  B0: mhP('west', 'back', 1.85), B1: mhP('east', 'back', 2.85), B2: mhP('east', 'front', 2.7), B3: mhP('west', 'front', 1.75),
  C0: [-3.3, -0.5, 2.75], C1: [1.75, -0.35, 4.05],
};
const MH_IN = [-1, -0.2, 1.2], MH_DOOR = { x: -1.55, w: 0.78, h: 2.05, y: 3.14 };
const MAST = { x: 4.75, y: -0.35, top: 16.4, w0: 0.62, w1: 0.3 }, DISH = { z: 15.1, r: 1.65 };
const GLAND = (i) => [0.36 + i * 0.34, 1.62 + (i % 2) * 0.16];   // where cable i leaves the wall: x, z
function mastHouse(K) {
  const A = K.at(0, 0), { A0, A1, A2, A3, B0, B1, B2, B3, C0, C1 } = MH;
  // 1) THE MASS, kept inside the shell.
  K.solid(A, -4.7, 2.6, -2.3, 2.2, 0, 1.7, EDGE, { skip: 'b', dark: 0.5, pal: DARK });
  K.solid(A, -3.2, 2.4, -1.6, 1.5, 1.7, 2.3, EDGE, { skip: 'b', dark: 0.5, pal: DARK });
  K.solid(A, -0.6, 2.2, -1.2, 0.9, 2.3, 3.0, EDGE, { skip: 'b', dark: 0.5, pal: DARK });
  // 2) THE SHELL.
  clad(K, [A0, A1, B1, B0], MH_IN, 1100); clad(K, [A0, B0, B3, A3], MH_IN, 1160); clad(K, [A1, A2, B2, B1], MH_IN, 1200);
  clad(K, [A3, A2, B2, B3], MH_IN, 1240, { open: (p) => Math.abs(p[0] - MH_DOOR.x) < MH_DOOR.w + 0.1 && p[2] < 1.9 });
  clad(K, [B0, B1, C1], MH_IN, 1300); clad(K, [B0, C1, C0], MH_IN, 1360); clad(K, [B3, B2, C1], MH_IN, 1420); clad(K, [B3, C1, C0], MH_IN, 1480);
  clad(K, [B0, C0, B3], MH_IN, 1540); clad(K, [B1, B2, C1], MH_IN, 1580);
  for (const [p, q, r] of [[A0, B0, 0.05], [A1, B1, 0.05], [A2, B2, 0.05], [A3, B3, 0.05], [B0, B1, 0.05], [B1, B2, 0.05], [B2, B3, 0.06], [B3, B0, 0.05], [C0, C1, 0.07], [C0, B0, 0.045], [C0, B3, 0.045], [C1, B1, 0.045], [C1, B2, 0.045], [B0, C1, 0.03], [B3, C1, 0.03]]) crease(K, p, q, r);
  doorway(K, MH_DOOR);
  mast(K);
  if (!K.mesh) return;
  // 3) THE COWLS on the back slope, their mouths turned away from the trail, and soot up the plate behind them.
  for (const [x, y, z, s] of [[-1.35, -1.5, 2.72, 1], [0.75, -1.45, 3.12, 1.15]]) {
    const V = K.at(x, y, z, 0.06);
    K.lathe(V, [[0.3 * s, -0.5], [0.3 * s, 0.35], [0.36 * s, 0.4], [0.36 * s, 0.48]], 12, [BLACK[1], EDGE, EDGE], { cap: VOID });
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; K.bar(K.P(V, Math.cos(a) * 0.3 * s, Math.sin(a) * 0.3 * s, 0.44), K.P(V, Math.cos(a) * 0.42 * s, Math.sin(a) * 0.42 * s, 0.78), 0.018, STEEL, 4); }
    K.lathe(K.by(V, 0, 0, 0.74), [[0.62 * s, 0], [0.12, 0.26]], 12, BLACK[2], { cap: STEEL, foot: LAP });
  }
  // 4) SEVEN CABLES out through brass glands in a slate board, looped down and into the ash, each off toward its own post.
  { const y = (z) => mh.front(z) + 0.09, B = [[0.12, y(2.02), 2.02], [2.62, y(2.02), 2.02], [2.62, y(1.36), 1.36], [0.12, y(1.36), 1.36]];
    K.face(B, m([44, 48, 52], 'stone'), { n: [0, 1, 0.17] }); for (const [p, q] of [[0, 1], [1, 2], [2, 3], [3, 0]]) K.bar(B[p], B[q], 0.028, EDGE, 4);
    for (let i = 0; i < 7; i++) {
      const [x, z] = GLAND(i), o = [x, y(z), z], fan = (i - 3) * 0.42;
      K.lathe(K.along(o, add(o, [0, 0.2, -0.04])), [[0.085, 0], [0.085, 0.04], [0.055, 0.07], [0.055, 0.18]], 10, [BRASS, BRASS, PORCELAIN], { cap: EDGE });
      const run = [add(o, [0, 0.18, -0.03]), [x + fan * 0.12, o[1] + 0.42, z - 0.22], [x + fan * 0.4, o[1] + 0.62, z * 0.42], [x + fan * 0.8, o[1] + 1.0, 0.16], [x + fan * 1.5, o[1] + 1.7, 0.05], [x + fan * 2.5, o[1] + 2.9, -0.03]];
      for (let k = 0; k + 1 < run.length; k++) K.bar(run[k], run[k + 1], 0.038, EDGE, 6);
      // a turn of coloured tape on each, so whoever mends one knows which, and a pilot light over it
      K.lathe(K.along(run[2], run[3]), [[0.045, 0.1], [0.045, 0.2]], 8, [BRASS, COPPER, PRIMER, CLOTH, PORCELAIN, TIMBER, STEEL][i]);
      K.lathe(K.along([x, y(1.93), 1.93], [x, y(1.93) + 0.06, 1.92]), [[0.024, 0], [0.02, 0.05]], 8, CYAN, { cap: CYAN });
    }
    drift(K, [0.3, y(0) + 0.7], [2.5, y(0) + 0.7], [0, 1], 0.9, 0.16, 1700);
  }
  mastYard(K);
}
// The mast: four legs of angle iron going in as they climb, laced, with a ladder up one side, on a pad of its own.
function mast(K) {
  const { x, y, top, w0, w1 } = MAST, w = (z) => w0 + (w1 - w0) * z / top, leg = (i, z) => [x + (i === 0 || i === 3 ? -1 : 1) * w(z), y + (i < 2 ? -1 : 1) * w(z), z];
  K.solid(K.at(x, y), -0.95, 0.95, -0.95, 0.95, 0, 0.3, m([82, 78, 74], 'stone'), { skip: 'b', pal: DARK });
  K.solid(K.at(x, y), -0.34, 0.34, -0.34, 0.34, 0.3, top - 0.34, STEEL, { pal: DARK, skip: 'btxXyY' });   // (its shape only: the lattice is what you see)
  K.solid(K.at(x, y), -0.17, 0.17, -0.17, 0.17, top - 0.34, top, BLACK[2], { pal: DARK });   // the box the two wires come out of
  if (!K.mesh) return;
  const N = 11, zs = Array.from({ length: N + 1 }, (_, i) => 0.3 + (top - 0.3) * i / N);
  for (let i = 0; i < 4; i++) {
    K.bar(leg(i, 0.3), leg(i, top), 0.045, STEEL, 4);
    for (let k = 0; k < N; k++) { const j = (i + 1) % 4; K.bar(leg(i, zs[k + 1]), leg(j, zs[k + 1]), 0.024, STEEL, 4); K.bar(leg(k % 2 ? i : j, zs[k]), leg(k % 2 ? j : i, zs[k + 1]), 0.02, k === 6 && i === 1 ? PRIMER : STEEL, 4); }
  }
  for (const s of [-0.17, 0.17]) K.bar([x - w(0.3) - 0.12, y + s, 0.3], [x - w(DISH.z) - 0.12, y + s, DISH.z - 0.6], 0.016, STEEL, 4);
  for (let z = 0.6; z < DISH.z - 0.7; z += 0.42) K.bar([x - w(z) - 0.12, y - 0.17, z], [x - w(z) - 0.12, y + 0.17, z], 0.012, STEEL, 3);
  // the stays, three of them to stakes and one to the ridge of the shed
  for (const [q, z] of [[[7.6, -6.9, 0.3], 11.6], [[7.9, 6.2, 0.3], 11.6], [[1.2, -8.0, 0.3], 11.6], [MH.C1, 7.2]]) {
    const p = [x, y, z]; K.bar(p, q, 0.014, STEEL, 3); const u = lerp(p, q, 0.93), v = lerp(p, q, 0.965); K.bar(u, v, 0.04, STEEL, 6);
    for (const k of [0.4, 0.62]) K.bar(lerp(p, q, k), lerp(p, q, k + 0.012), 0.045, PORCELAIN, 6);   // broken with an egg of china, so the wire doesn't hum along
    if (q[2] < 1) K.lathe(K.at(q[0], q[1]), [[0.1, 0], [0.05, 0.38]], 6, EDGE, { cap: EDGE });
  }
  // the conduit down the leg and across into the shed
  K.bar([x + 0.2, y + w(12), 13.6], [x + 0.35, y + w0 + 0.05, 2.1], 0.04, EDGE, 6); K.bar([x + 0.35, y + w0 + 0.05, 2.1], [2.5, 0.6, 2.35], 0.04, EDGE, 6);
  // THE DISH, a shade over the horizon to the east: a bowl of black mesh on ribs, and what it all runs into held out in front
  const up = 0.07, ax = unit([1, 0, up]), hub = [x + 0.62, y, DISH.z], D = K.along(hub, add(hub, ax)), r = DISH.r, bowl = (q) => 0.52 * (q / r) * (q / r);
  const prof = [0.16, 0.5, 0.86, 1.2, 1.46, r].map((q) => [q, bowl(q)]);
  K.lathe(D, prof, 18, [BLACK[2], BLACK[0]]); K.lathe(D, prof.map(([q, z]) => [q, z - 0.03]), 18, EDGE); K.lathe(D, [[r, bowl(r) - 0.05], [r + 0.04, bowl(r) - 0.02], [r + 0.02, bowl(r) + 0.03]], 18, STEEL);
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); for (let k = 0; k + 1 < prof.length; k++) K.bar(K.P(D, c * prof[k][0], s * prof[k][0], prof[k][1] - 0.06), K.P(D, c * prof[k + 1][0], s * prof[k + 1][0], prof[k + 1][1] - 0.06), 0.022, STEEL, 4); }
  const feed = K.P(D, 0, 0, 1.42); for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + i / 3 * Math.PI * 2; K.bar(K.P(D, Math.cos(a) * 1.35, Math.sin(a) * 1.35, bowl(1.35)), feed, 0.02, STEEL, 4); }
  K.lathe(K.along(K.P(D, 0, 0, 1.3), K.P(D, 0, 0, 1.66)), [[0.15, 0], [0.1, 0.12], [0.1, 0.3]], 10, [COPPER, BRASS], { cap: BRASS, foot: VOID });
  K.box(K.at(x, y, DISH.z), -0.12, 0.62, -0.14, 0.14, -0.14, 0.14, EDGE); K.lathe(K.at(x, y, DISH.z - 0.5), [[0.42, 0], [0.42, 0.16]], 14, STEEL, { cap: STEEL, foot: EDGE });
  K.bar([x, y, DISH.z], [x - 1.15, y, DISH.z - 0.1], 0.04, STEEL, 4); K.box(K.at(x - 1.15, y, DISH.z - 0.1), -0.24, 0.12, -0.2, 0.2, -0.22, 0.18, BLACK[3]);   // the weight behind it
  // two bare wires up from the top, for the short stuff
  for (const [a, h] of [[-0.18, 2.1], [0.2, 1.5]]) K.bar([x + a, y, top], [x + a, y, top + h], 0.016, STEEL, 4, 0.006);
}
// What's lying about round it: a drum of cable half used, the next length of mast up on blocks, and a tin somebody sits on.
function mastYard(K) {
  drift(K, [-5.5, -3.1], [3.0, -3.1], [0, -1], 1.1, 0.42, 1720); drift(K, [-5.6, 2.6], [-5.6, -3.0], [-1, 0], 1.0, 0.46, 1760);
  const D = K.along([-4.5, 4.75, 0.62], [-4.35, 5.55, 0.62]);
  for (const z of [0, 0.74]) K.lathe(K.by(D, 0, 0, z), [[0.62, 0], [0.62, 0.07]], 16, TIMBER, { cap: TIMBER, foot: TIMBER_DK });
  // (the outer cheek's boards, and the nails round them)
  for (let i = -3; i <= 3; i++) { const u = i * 0.17, l = Math.sqrt(Math.max(0, 0.36 - u * u)); K.quad(K.by(D, 0, 0, 0.812), [[u - 0.007, -l, 0], [u + 0.007, -l, 0], [u + 0.007, l, 0], [u - 0.007, l, 0]], TIMBER_DK, { n: K.along([-4.5, 4.75, 0.62], [-4.35, 5.55, 0.62]).Z, even: 1 }); }
  K.lathe(K.by(D, 0, 0, 0.07), [[0.38, 0], [0.44, 0.2], [0.4, 0.45], [0.36, 0.67]], 14, EDGE); K.lathe(K.by(D, 0, 0, 0.8), [[0.1, 0], [0.1, 0.05]], 8, STEEL, { cap: VOID });
  K.bar([-4.0, 5.2, 0.24], [-3.2, 5.9, 0.03], 0.038, EDGE, 6); K.bar([-3.2, 5.9, 0.03], [-1.9, 5.6, 0.03], 0.038, EDGE, 6);
  // the length of mast
  const S = K.at(5.6, 4.1, 0, 1.32), L = 2.6, q = 0.26; for (const u of [-1.7, 1.7]) K.box(S, u - 0.12, u + 0.12, -0.5, 0.5, 0, 0.16, TIMBER_DK, { skip: 'b' });
  for (const a of [-1, 1]) for (const b of [0, 1]) K.bar(K.P(S, -L, a * q, 0.2 + b * 2 * q), K.P(S, L, a * q, 0.2 + b * 2 * q), 0.04, a > 0 ? STEEL : PRIMER, 4);
  for (let i = 0; i <= 5; i++) { const u = -L + i * 2 * L / 5, z0 = 0.2, z1 = 0.2 + 2 * q, u1 = u + 2 * L / 5; for (const [p, r] of [[[u, -q, z0], [u, q, z0]], [[u, -q, z1], [u, q, z1]], [[u, -q, z0], [u, -q, z1]], [[u, q, z0], [u, q, z1]]]) K.bar(K.P(S, ...p), K.P(S, ...r), 0.02, STEEL, 4); if (i < 5) for (const a of [-1, 1]) K.bar(K.P(S, u, a * q, i % 2 ? z0 : z1), K.P(S, u1, a * q, i % 2 ? z1 : z0), 0.018, STEEL, 4); }
  // oil cans on a board, a china egg or two, and the tin
  const B = K.at(-3.1, 3.55, 0, 0.1); K.box(B, -0.5, 0.5, -0.18, 0.18, 0.04, 0.09, TIMBER);
  for (const [u, r, h, c] of [[-0.32, 0.1, 0.26, BRASS], [-0.06, 0.12, 0.34, STEEL], [0.2, 0.09, 0.2, PRIMER]]) K.lathe(K.by(B, u, 0, 0.09), [[r, 0], [r, h], [0.03, h + 0.07], [0.02, h + 0.16]], 10, c, { cap: VOID });
  for (const u of [0.36, 0.45]) K.lathe(K.by(B, u, 0.06 - (u > 0.4 ? 0.12 : 0), 0.09), [[0.02, 0], [0.045, 0.03], [0.045, 0.07], [0.02, 0.1]], 8, PORCELAIN, { cap: PORCELAIN });
  K.lathe(K.at(0.05, 3.7), [[0.2, 0], [0.2, 0.42]], 12, STEEL, { cap: BLACK[1] });
}
// Seven little lights on a board, at night.
function cableGlow(ctx, cam, dx, dy, E, night, alpha) {
  if (!night) return;
  const FL = cam.FL || 400;
  for (let i = 0; i < 7; i++) { const [wx, wy] = facePt(dx, dy, GLAND(i)[0] / TILE, (mh.front(1.93) + 0.2) / TILE, E); glowPool(ctx, cam, wx, wy, 1.92 / TILE, '96,226,255', 0.09 / TILE * FL, alpha * 0.5, { add: true, max: 60, air: true }); }
  const [wx, wy] = facePt(dx, dy, 1.4 / TILE, (mh.front(1.7) + 0.5) / TILE, E); glowPool(ctx, cam, wx, wy, 1.7 / TILE, '64,190,235', 1.3 / TILE * FL, alpha * 0.06, { add: true, max: 300, air: true });
}

// ── THE VENT ─────────────────────────────────────────────────────────────────────────────────
// Where the steam comes out. From the trail it's a heap of black rock like any other on the mountain. Half of it is: the
// rest is plate beaten to look like it, bolted along the edges, round a throat with a grille in it. It's wet, because
// that's what steam does, and white where it has dried.
const VENT = [0.25, -0.2, 5.15];
// One rock: a block of basalt with its corners knocked off, `n` flat faces round `c`, `r` across and squashed by `k`. Each
// face is a plane cut by all the others, so they come out all sizes, as broken rock does, and never as a ball of triangles.
// What looks up has ash on it. `made` is a plate one: its edges seamed and bolted.
function rock(K, c, r, k, s, mat, { n = 13, made = false } = {}) {
  if (!K.mesh) return;
  const R = K.R, planes = [], turn = R(s) * 6.28, lean = (R(s + 2) - 0.5) * 0.5;
  for (let i = 0; i < n; i++) {   // spread evenly over a ball, each one pushed about
    const z = 1 - 2 * (i + 0.5) / n, a = turn + i * 2.39996 + (R(s + 5 + i) - 0.5) * 1.1, q = Math.sqrt(1 - z * z);
    const N = unit([Math.cos(a) * q + lean * z, Math.sin(a) * q, (z + (R(s + 40 + i) - 0.5) * 0.35) / k]);
    planes.push({ N, d: r * (0.76 + 0.2 * R(s + 70 + i)) * Math.hypot(N[0], N[1], N[2] * k) });
  }
  const seams = new Set();
  planes.forEach(({ N, d }, i) => {
    if (N[2] < -0.55) return;   // it's sat on the ones under it
    const U = Math.abs(N[2]) > 0.98 ? [1, 0, 0] : unit(cross([0, 0, 1], N)), V = cross(N, U), O = add(c, N, d), B = r * 3;
    let P = [[-B, -B], [B, -B], [B, B], [-B, B]].map(([u, v]) => add(add(O, U, u), V, v));
    for (let j = 0; j < n && P.length > 2; j++) {
      if (j === i) continue;
      const Q = planes[j], out = [], h = (p) => dot(sub(p, c), Q.N) - Q.d;
      for (let e = 0; e < P.length; e++) { const p = P[e], q = P[(e + 1) % P.length], hp = h(p), hq = h(q); if (hp <= 0) out.push(p); if ((hp <= 0) !== (hq <= 0)) out.push(lerp(p, q, hp / (hp - hq))); }
      P = out;
    }
    P = P.filter((p, e) => { const q = P[(e + 1) % P.length]; return Math.hypot(...sub(p, q)) > 0.03; });
    if (P.length < 3) return;
    const ash = !made && N[2] > 0.72, pick = ash ? DUSTED[Math.floor(R(s + 90 + i) * DUSTED.length)] : mat[Math.floor(R(s + 90 + i) * mat.length)];
    K.face(P, pick, { n: N });
    if (!made) return;
    P.forEach((p, e) => {
      const q = P[(e + 1) % P.length], mid = lerp(p, q, 0.5), L = Math.hypot(...sub(q, p)), key = mid.map((v) => v.toFixed(2)).join();
      if (L < 0.2) return;
      if (!seams.has(key)) { seams.add(key); K.bar(p, q, 0.022, EDGE, 3); }
      const u = unit(sub(q, p)), f = cross(N, u), w = 0.024;
      for (let t = 0.14; t < L - 0.05; t += 0.34) { const b = add(add(add(p, u, t), f, 0.08), N, 0.012); K.face([add(b, u, w), add(b, f, w), add(b, u, -w), add(b, f, -w)], STEEL, { n: N, even: 1 }); }
    });
  });
}
function ventHeap(K) {
  const A = K.at(0, 0), R = K.R;
  // 1) THE MASS
  for (const [r, z0, z1] of [[4.3, 0, 1.4], [3.3, 1.4, 2.7], [2.2, 2.7, 3.9], [1.2, 3.9, 4.6]]) K.solid(A, -r, r, -r * 0.92, r * 0.92, z0, z1, ROCK[3], { skip: 'b', dark: 0.45, pal: DARK });
  if (!K.mesh) return;
  // 2) THE HEAP, big at the foot and small at the top, big blocks first
  const rows = [[4.95, 0.4, 13, 1.6], [4.05, 1.4, 11, 1.5], [3.05, 2.45, 9, 1.35], [2.05, 3.4, 7, 1.1], [1.35, 4.15, 6, 0.8]];
  let id = 0;
  rows.forEach(([q, z, n, r], j) => { for (let i = 0; i < n; i++, id++) {
    const a = (i + 0.5 * (j % 2) + (R(3000 + id) - 0.5) * 0.4) / n * Math.PI * 2, d = q * (0.9 + 0.2 * R(3100 + id)), size = r * (0.8 + 0.4 * R(3200 + id)), made = j > 0 && (id * 7) % 5 === 1;
    const c = [Math.cos(a) * d, Math.sin(a) * d * 0.95, z + (R(3300 + id) - 0.5) * 0.3];
    rock(K, c, size, 0.72 + 0.28 * R(3400 + id), 3500 + id * 97, made ? [BLACK[0], BLACK[1], BLACK[3]] : j > 2 ? WET : ROCK, { made, n: made ? 11 : 19 + Math.floor(R(3450 + id) * 8) });
  } });
  // lodged between the big ones, all the way up
  for (let i = 0; i < 44; i++) { const a = R(5000 + i) * 6.28, u = R(5050 + i), d = 5.6 - 4.1 * u, r = 0.3 + 0.42 * R(5100 + i); rock(K, [Math.cos(a) * d, Math.sin(a) * d * 0.95, 0.55 + 3.9 * u], r, 0.8, 5200 + i * 41, u > 0.7 ? WET : ROCK, { n: 11 }); }
  // the small stuff that has come down between them, thick at the foot
  for (let i = 0; i < 46; i++) { const a = R(6000 + i) * 6.28, d = 4.9 + 2.0 * R(6060 + i) ** 1.6, r = 0.16 + 0.34 * R(6120 + i); rock(K, [Math.cos(a) * d, Math.sin(a) * d * 0.95, r * 0.2 + Math.max(0, 5.6 - d) * 0.5], r, 0.75, 6200 + i * 53, ROCK, { n: 8 }); }
  for (let i = 0; i < 13; i++) { const a = R(3900 + i) * 6.28, d = 6.0 + 1.9 * R(3920 + i), r = 0.22 + 0.5 * R(3940 + i); rock(K, [Math.cos(a) * d, Math.sin(a) * d, r * 0.25], r, 0.7, 4000 + i * 61, ROCK, { n: 10 }); }
  // white where it runs down and dries
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28 + R(3960 + i), p = (q, z, o) => [VENT[0] + Math.cos(a + o) * q, VENT[1] + Math.sin(a + o) * q, z], w = 0.05 + 0.06 * R(3970 + i), z = 4.5 - 0.5 * R(3980 + i); K.face([p(1.66, z, -w), p(1.66, z, w), p(2.05, z - 1.0, w * 0.5), p(2.05, z - 1.0, -w * 0.5)], SALT, { from: [0, 0, 3] }); }
  // 3) THE THROAT: a ring of plate petals standing up out of the top, black inside, with bars across it
  const V = K.at(VENT[0], VENT[1], 0), n = 9;
  K.lathe(V, [[0.92, 3.6], [0.78, 5.0]], n, BLACK[1]); K.lathe(K.at(VENT[0], VENT[1], 4.72), [[0.8, 0], [0.8, 0.02]], n, VOID, { cap: VOID });
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) / n * Math.PI * 2, h = 0.3 + 0.35 * R(4900 + i), w = 0.29, c = Math.cos(a), s = Math.sin(a), p = (q, t, z) => [VENT[0] + c * q - s * t, VENT[1] + s * q + c * t, z];
    const P0 = [p(0.86, -w, 4.6), p(0.86, w, 4.6), p(0.98 + h * 0.3, w * 0.55, 5.0 + h), p(0.98 + h * 0.3, -w * 0.55, 4.96 + h)];
    K.face(P0, BLACK[i % 4], { from: [VENT[0], VENT[1], 4.8] }); K.face(P0.map((q) => add(q, [-c * 0.05, -s * 0.05, 0])), EDGE, { n: [-c, -s, 0] }); K.bar(P0[3], P0[2], 0.03, EDGE, 4);
    for (const t of [-0.16, 0.16]) K.bar(p(0.9, t, 4.72), p(0.95, t, 4.73), 0.03, STEEL, 5);
  }
  for (let i = 0; i < 5; i++) { const u = -0.6 + i * 0.3, l = Math.sqrt(0.74 - u * u); K.bar([VENT[0] + u, VENT[1] - l, 5.02], [VENT[0] + u, VENT[1] + l, 5.02], 0.028, EDGE, 5); }
  // 4) what gives it away on the side toward the camp: a drain, a wheel to open it with, and boards to stand on
  K.bar([4.3, 3.9, 0.9], [5.0, 5.0, 0.62], 0.07, EDGE, 8); K.lathe(K.along([5.0, 5.0, 0.62], [5.1, 5.16, 0.56]), [[0.1, 0], [0.1, 0.12]], 10, BRASS, { cap: VOID });
  K.lathe(K.at(4.72, 4.56, 0.72), [[0.03, 0], [0.03, 0.42], [0.17, 0.42], [0.17, 0.46]], 10, STEEL, { cap: STEEL }); K.lathe(K.at(5.2, 5.4), [[0.24, 0], [0.3, 0.36]], 12, BLACK[1], { cap: m([58, 66, 68], 'tile') });
  for (let i = 0; i < 4; i++) K.box(K.at(3.9 + i * 0.05, 5.5 + i * 0.32, 0, -0.5 + (R(4950 + i) - 0.5) * 0.12), -0.62, 0.62, -0.13, 0.13, 0.04, 0.09, i === 2 ? TIMBER_DK : TIMBER, { skip: 'b' });
}
// It breathes: a puff a second, and the thin column they make between them.
function breath(ctx, cam, dx, dy, E, night, alpha, now, seed) {
  const [wx, wy] = facePt(dx, dy, VENT[0] / TILE, VENT[1] / TILE, E), z = (VENT[2] + 0.1) / TILE, col = [172, 172, 170], far = [196, 197, 198];
  drawPlume(ctx, cam, wx, wy, z, { col, far, n: 3, life: 3000, rise: 0.34, spread: 0.13, r0: 0.034, a: 0.62, night }, alpha, now, seed);
  drawPlume(ctx, cam, wx, wy, z + 0.12, { col, far, n: 9, life: 9000, rise: 1.0, spread: 0.3, r0: 0.05, a: 0.26, night }, alpha, now, seed + 5);
}

const arm = (fires, door, build, live) => (ctx, cam, dx, dy, fh, h, md, seed, night, alpha, now, E, name, board, pal, sign, F) => {
  const K = scrapKit({ ctx, cam, F, E, seed, night, alpha, now, dx, dy });
  K.fires(fires);
  if (K.drawing) { build(K, md); if (door) markDoorway(F, door.x / TILE, (door.y - 0.12) / TILE, door.w / TILE, 0, door.h / TILE, (door.y + 0.1) / TILE); } else if (live) live(ctx, cam, dx, dy, E, night, alpha, now, seed);
  K.done();
};
const lit = (part) => (ctx, cam, dx, dy, E, night, alpha) => armLivePart(part, 5, [ctx, cam, dx, dy, E, night, alpha]);
const DRAW = {
  bd_lookout: arm([[LAMP[0], LAMP[1], LAMP[2] - 0.05, 0.11, 0, 0]], DOOR, lookout, lit(lampGlow)),
  bd_mast_house: arm([], MH_DOOR, mastHouse, lit(cableGlow)),
  bd_vent: arm([], null, ventHeap, breath),   // (drawPlume keeps its own live part)
};

// (the heads are written out because the arm-table gate reads them from the source)
export const BLACKDAMP_ARMS = {
  bd_lookout(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.bd_lookout(...arguments); },
  bd_mast_house(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.bd_mast_house(...arguments); },
  bd_vent(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) { DRAW.bd_vent(...arguments); },
};
