// ROOM · WHAT AN ACTION SCENE PUTS IN A HAND that nothing else in the game holds: a police radio, a torch and its beam, a
// detonator, a briefcase, a reporter's microphone and a rocket launcher (client/shared/stage-action.js HELD). The hand
// is already closed on it: `GRIP_OF` names the grip in gl/figure-grips.js whose shape it's held by, and gl/room-held.js
// heldProps calls `gadget` with that grip's frame in the room (F: o its middle, X along it, Y off the palm, Z across).
import { ellipsoid, lin, vtx, MAT } from './ballpark-mesh.js';

const UNLIT = 40, C = (h) => lin(h);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const GRIP_OF = Object.freeze({ radio: 'can', torch: 'w_club', detonator: 'w_club', case: 'w_club', mic: 'w_club', shoe: 'w_club', phone: 'phone', launcher: 'w_rifle' });

const at = (F, x, y, z) => [0, 1, 2].map((i) => F.o[i] + F.X[i] * x + F.Y[i] * y + F.Z[i] * z);
// a box in a frame, from its corner to its corner
export function box(b, F, x0, x1, y0, y1, z0, z1, col, mat) {
  const P = (x, y, z) => at(F, x, y, z);
  const face = (ps, n) => { for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, ps[i], n, [0, 0], col, mat); };
  const m = (v) => mul(v, -1);
  face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], F.Z); face([P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)], m(F.Z));
  face([P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], F.X); face([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], m(F.X));
  face([P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], F.Y); face([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], m(F.Y));
}
// a run of rings along the frame's x: [[x, r], ...]
export function turned(b, F, prof, col, mat, n = 12) {
  for (let i = 0; i + 1 < prof.length; i++) for (let j = 0; j < n; j++) {
    const [x0, r0] = prof[i], [x1, r1] = prof[i + 1], a0 = (j / n) * Math.PI * 2, a1 = ((j + 1) / n) * Math.PI * 2, am = (a0 + a1) / 2;
    const q = [at(F, x0, Math.cos(a0) * r0, Math.sin(a0) * r0), at(F, x1, Math.cos(a0) * r1, Math.sin(a0) * r1), at(F, x1, Math.cos(a1) * r1, Math.sin(a1) * r1), at(F, x0, Math.cos(a1) * r0, Math.sin(a1) * r0)];
    const dx = x1 - x0, dr = r1 - r0, l = Math.hypot(dx, dr) || 1, nx = -dr / l, nr = dx / l, nn = [0, 1, 2].map((k) => F.X[k] * nx + (F.Y[k] * Math.cos(am) + F.Z[k] * Math.sin(am)) * nr);
    for (const k of [0, 1, 2, 0, 2, 3]) vtx(b, q[k], nn, [0, 0], col, mat);
  }
}
const BLACK = C('#16171b'), GREY = C('#3a3d44'), STEEL = C('#aeb4bb'), PURPLE = C('#4b2a72'), RED = C('#c8202a'), LEATHER = C('#4a2c1c'), BRASS = C('#c89a3a'), GREEN = C('#4c5a3a'), FOAM = C('#23252b');

// a court shoe with a high heel, its toe down +x and its heel at the back, `s` its length in metres
export function courtShoe(b, F, s, col, sole = C('#1a1416')) {
  const n = 12, L = [], R = [], T = [], top = (k) => 0.028 + 0.052 * Math.pow(1 - k, 1.6), lift = (k) => 0.004 + 0.072 * Math.pow(1 - k, 2.1);
  for (let i = 0; i <= n; i++) { const k = i / n, x = (k - 0.5) * s, w = 0.03 + 0.012 * Math.sin(Math.PI * Math.min(1, k * 1.15)) - (k > 0.82 ? (k - 0.82) * 0.17 : 0); L.push(at(F, x, lift(k), w)); R.push(at(F, x, lift(k), -w)); T.push([at(F, x, lift(k) + top(k), w * 0.86), at(F, x, lift(k) + top(k), -w * 0.86)]); }
  const quad = (ps, c, m) => { const e = sub(ps[1], ps[0]), f = sub(ps[3], ps[0]), nn = unit(cross(e, f)); for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, ps[i], nn, [0, 0], c, m); for (const i of [0, 2, 1, 0, 3, 2]) vtx(b, ps[i], mul(nn, -1), [0, 0], c, m); };
  for (let i = 0; i < n; i++) {
    quad([L[i], L[i + 1], T[i + 1][0], T[i][0]], col, MAT.GLOSS); quad([R[i], R[i + 1], T[i + 1][1], T[i][1]], col, MAT.GLOSS);
    quad([L[i], L[i + 1], R[i + 1], R[i]], sole, MAT.LEATHER);
    if (i >= n * 0.62) quad([T[i][0], T[i + 1][0], T[i + 1][1], T[i][1]], col, MAT.GLOSS);
  }
  quad([L[0], T[0][0], T[0][1], R[0]], col, MAT.GLOSS); quad([L[n], T[n][0], T[n][1], R[n]], col, MAT.GLOSS);
  const H = { o: at(F, -0.46 * s, 0.078, 0), X: mul(F.Y, -1), Y: F.X, Z: F.Z };
  turned(b, H, [[-0.006, 0.02], [0.012, 0.014], [0.05, 0.0065], [0.079, 0.0055], [0.08, 0.0004]], col, MAT.GLOSS, 8);
}

// `fwd` the way the hand points, `up` true while it's raised to a mouth. `halos` takes a torch's beam (added light).
export function gadget(b, kind, F, fwd, { on = true, lamp = null } = {}) {
  if (kind === 'radio') {
    // a brick of a handset: the body, a speaker grille, a stub aerial, a lit dial and the precinct's purple band
    box(b, F, -0.095, 0.085, -0.02, 0.022, -0.031, 0.031, BLACK, MAT.SATIN);
    box(b, F, -0.06, -0.045, -0.0215, 0.0235, -0.0325, 0.0325, PURPLE, MAT.SATIN);
    for (let i = 0; i < 4; i++) box(b, F, -0.03 + i * 0.016, -0.022 + i * 0.016, 0.0222, 0.0242, -0.02, 0.02, GREY, MAT.MATTE);
    box(b, F, 0.05, 0.066, 0.0222, 0.0246, -0.018, 0.006, on ? [0.5, 2.6, 0.9] : GREY, on ? UNLIT : MAT.GLOSS);
    turned(b, { ...F, o: at(F, 0.085, 0, 0.018) }, [[0, 0.0095], [0.03, 0.0095], [0.034, 0.006], [0.17, 0.0045], [0.172, 0.0005]], BLACK, MAT.SATIN, 8);
    turned(b, { ...F, o: at(F, 0.085, 0, -0.014) }, [[0, 0.009], [0.014, 0.009], [0.015, 0.0005]], GREY, MAT.METAL, 8);
  } else if (kind === 'torch') {
    // held to point along the hand, so its own axis is the hand's, not the grip's
    const X = unit(fwd || F.X), Y = unit(cross(Math.abs(X[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], X)), T = { o: F.o, X, Y, Z: cross(X, Y) };
    turned(b, T, [[-0.09, 0.0005], [-0.09, 0.015], [0.07, 0.015], [0.095, 0.024], [0.125, 0.025]], BLACK, MAT.METAL, 14);
    turned(b, T, [[0.1246, 0.0235], [0.125, 0.0005]], on ? [5, 4.8, 4.2] : GREY, on ? UNLIT : MAT.GLOSS, 14);
    if (on && lamp) lamp(at(T, 0.13, 0, 0), X);
  } else if (kind === 'detonator') {
    box(b, F, -0.075, 0.06, -0.016, 0.016, -0.019, 0.019, C('#d8a020'), MAT.SATIN);
    box(b, F, 0.06, 0.066, -0.018, 0.018, -0.021, 0.021, BLACK, MAT.SATIN);
    turned(b, { ...F, o: at(F, 0.066, 0, 0) }, [[0, 0.009], [0.012, 0.009], [0.014, 0.0005]], on ? [4, 0.25, 0.2] : RED, on ? UNLIT : MAT.GLOSS, 12);
    turned(b, { ...F, o: at(F, 0.06, -0.012, 0.014) }, [[0, 0.003], [0.11, 0.0022], [0.111, 0.0003]], STEEL, MAT.METAL, 6);
  } else if (kind === 'case') {
    // it hangs under the hand whatever the arm's doing
    const X = unit([F.X[0], 0, F.X[2]]), Y = [0, 1, 0], K = { o: F.o, X: Math.hypot(F.X[0], F.X[2]) > 0.2 ? X : [1, 0, 0], Y, Z: null }; K.Z = cross(K.X, Y);
    box(b, K, -0.06, 0.06, -0.012, 0.01, -0.011, 0.011, LEATHER, MAT.LEATHER);
    for (const s of [-1, 1]) box(b, K, s * 0.06 - 0.006, s * 0.06 + 0.006, -0.05, 0.006, -0.008, 0.008, BRASS, MAT.METAL);
    box(b, K, -0.22, 0.22, -0.37, -0.05, -0.05, 0.05, LEATHER, MAT.LEATHER);
    box(b, K, -0.222, 0.222, -0.2, -0.193, -0.052, 0.052, C('#2c1a10'), MAT.LEATHER);
    for (const s of [-1, 1]) { box(b, K, s * 0.14 - 0.018, s * 0.14 + 0.018, -0.1, -0.06, -0.054, 0.054, BRASS, MAT.METAL); for (const y of [-0.37, -0.075]) box(b, K, s * 0.2 - 0.024, s * 0.2 + 0.024, y, y + 0.03, -0.053, 0.053, BRASS, MAT.METAL); }
  } else if (kind === 'shoe') {
    // held by the toe, the heel out past the fist like a hammer's head
    courtShoe(b, { o: at(F, 0.075, -0.02, 0), X: mul(F.X, -1), Y: mul(F.Y, 1), Z: mul(F.Z, -1) }, 0.24, C('#a01830'));
  } else if (kind === 'mic') {
    turned(b, F, [[-0.09, 0.0005], [-0.09, 0.012], [0.05, 0.0145], [0.09, 0.0165]], BLACK, MAT.SATIN, 12);
    ellipsoid(b, at(F, 0.115, 0, 0), [F.X, F.Y, F.Z], [0.034, 0.03, 0.03], 8, 12, FOAM, MAT.CLOTH);
    // the station's flag on it
    box(b, F, 0.035, 0.08, -0.027, 0.027, -0.027, 0.027, C('#d23b2f'), MAT.SATIN);
    box(b, F, 0.045, 0.07, -0.0275, 0.0275, -0.018, 0.018, C('#f4f0e6'), MAT.SATIN);
  } else if (kind === 'launcher') {
    // on the shoulder: a tube a metre long over the fist, a sight, a grip ahead and the rocket's nose out of the end
    const d = fwd ? sub(fwd, mul(F.X, fwd[0] * F.X[0] + fwd[1] * F.X[1] + fwd[2] * F.X[2])) : F.Z, X = unit(d), T = { o: add(at(F, 0.09, 0, 0), mul(X, 0)), X, Y: F.X, Z: unit(cross(X, F.X)) };
    box(b, F, -0.055, 0.055, -0.012, 0.012, -0.016, 0.016, BLACK, MAT.SATIN);
    turned(b, T, [[-0.62, 0.062], [-0.6, 0.048], [-0.42, 0.042], [0.46, 0.042], [0.48, 0.05], [0.5, 0.05]], GREEN, MAT.SATIN, 16);
    turned(b, T, [[-0.2, 0.0445], [-0.16, 0.0445]], C('#d8b020'), MAT.SATIN, 16);
    turned(b, T, [[0.5, 0.034], [0.6, 0.046], [0.66, 0.046], [0.8, 0.004]], C('#7a2a22'), MAT.SATIN, 14);
    box(b, { ...T, o: at(T, 0.12, 0.05, 0.03) }, -0.05, 0.05, -0.005, 0.045, -0.016, 0.016, BLACK, MAT.SATIN);
    box(b, { ...T, o: at(T, 0.26, -0.09, 0) }, -0.016, 0.016, -0.05, 0.05, -0.014, 0.014, BLACK, MAT.SATIN);
  }
}
