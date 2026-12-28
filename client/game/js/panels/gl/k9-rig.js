// THE SPECTER-PD K9 (content/enemies/enemy_wanted_patrol_drone): a robot dog the size of a big shepherd, built as
// rigid parts on bones and posed every frame, so it moves like a machine built to frighten people.
//
// It's a robot, so nothing on it bends: every piece rides one bone, and a pose is one 4×4 per bone (bind space to
// posed, model metres, +Z ahead, +X its left, Y up). The street draws it in one call with the bones as a uniform array
// (gl/street-beasts.js `rig`); the bestiary page and the cards pose it on the CPU (buildK9).
//
// A pose is a set of numbers (`params`): where the body is and how it's turned, the spine's flex, the neck, head and
// jaw, the hackle plates, the lance, the lights, and where each paw is on the ground. Clips are functions from a phase
// to those numbers, two poses mix by lerping them (`mix`), and `solve` turns them into bones, the legs by a two-bone
// solve from the shoulder or hip down to where the paw is put. So a planted paw stays planted however the body moves.
//
// Clips (the street picks one from what the enemy's doing: windshield.js rigPose):
//   idle    on patrol, stood: tall, the head scanning in quick servo turns and holds, a dip to sniff, a tilt
//   menace  it's seen you: low at the front, head down and level, hackle plates up over red vents, the jaw buzzing
//           and snapping, the lance out and arcing, a forepaw scraping the ground
//   walk    a stalking walk, head low and steady, shoulders rolling; phase is strides covered
//   run     a rotary gallop with the spine gathering and extending; phase is strides covered
//   attack  coil, spring, jaw wide and lance out in the air, land on you biting, shake, back off (once, `dur`)
//   die     a spasm, the front legs go, then the back, the head down, the eye out (once, holds at the end)
import { tube, blob, spike, glow, MAT, GLOW, C, add, sub, mul, norm, cross, lerp3, vlen } from './beast-kit.js';
import { multiply } from './core/mat4.js';
import { PD } from '../../../../shared/pd-colours.js';

// ── a little matrix maths (column-major 4×4, as GL takes it) ───────────────────────────────────────────────────────
const I4 = () => { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
const mul4 = (a, b) => multiply(a, b, new Float32Array(16));
const T4 = (v) => { const m = I4(); m[12] = v[0]; m[13] = v[1]; m[14] = v[2]; return m; };
// pitch > 0 takes the nose (+Z) down; yaw > 0 turns it to its left (+X); roll > 0 leans its top to its right (−X)
const RX = (a) => { const c = Math.cos(a), s = Math.sin(a), m = I4(); m[5] = c; m[6] = s; m[9] = -s; m[10] = c; return m; };
const RY = (a) => { const c = Math.cos(a), s = Math.sin(a), m = I4(); m[0] = c; m[2] = -s; m[8] = s; m[10] = c; return m; };
const RZ = (a) => { const c = Math.cos(a), s = Math.sin(a), m = I4(); m[0] = c; m[1] = s; m[4] = -s; m[5] = c; return m; };
const S4 = (k) => { const m = I4(); m[0] = m[5] = m[10] = k; return m; };
const about = (p, R) => mul4(T4(p), mul4(R, T4([-p[0], -p[1], -p[2]])));
const ap = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const apN = (m, n) => [m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]];
const frame4 = (o, X, Y, Z) => { const m = I4(); m.set(X, 0); m.set(Y, 4); m.set(Z, 8); m[12] = o[0]; m[13] = o[1]; m[14] = o[2]; return m; };
function invRigid(F) {
  const X = [F[0], F[1], F[2]], Y = [F[4], F[5], F[6]], Z = [F[8], F[9], F[10]], o = [F[12], F[13], F[14]];
  const m = I4();
  m[0] = X[0]; m[4] = X[1]; m[8] = X[2];
  m[1] = Y[0]; m[5] = Y[1]; m[9] = Y[2];
  m[2] = Z[0]; m[6] = Z[1]; m[10] = Z[2];
  m[12] = -(X[0] * o[0] + X[1] * o[1] + X[2] * o[2]);
  m[13] = -(Y[0] * o[0] + Y[1] * o[1] + Y[2] * o[2]);
  m[14] = -(Z[0] * o[0] + Z[1] * o[1] + Z[2] * o[2]);
  return m;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bump = (a, b, x) => Math.sin(Math.PI * clamp((x - a) / (b - a), 0, 1));
const frac = (v) => ((v % 1) + 1) % 1;
// a servo's move: quick, a hair past, settled
const servo = (u) => { const c1 = 1.4, c3 = c1 + 1, v = clamp(u, 0, 1) - 1; return 1 + c3 * v * v * v + c1 * v * v; };

// ── the bones ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const K9_BONES = ['hips', 'chest', 'neck', 'head', 'jaw', 'lance', 'lanceExt', 'lanceArc', 'hackleL', 'hackleR',
  'eyeB', 'eyeR', 'barR', 'barB', 'arcJaw',
  'LF1', 'LF2', 'LF3', 'RF1', 'RF2', 'RF3', 'LH1', 'LH2', 'LH3', 'RH1', 'RH2', 'RH3'];
const BI = Object.fromEntries(K9_BONES.map((n, i) => [n, i]));
const LEGS = ['LF', 'RF', 'LH', 'RH'];

// ── where things are, standing (metres) ────────────────────────────────────────────────────────────────────────────
// 0.62 m to the top of the shoulder plates and about 1.05 m to the ear tips: a big shepherd's size.
const BC = [0, 0.6, -0.03];        // the body's middle: the root turns about it
const SP = [0, 0.63, -0.05];       // the spine's joint between the hips and the chest
const NB = [0, 0.7, 0.4];          // the neck's root
const NECK_DIR = [0, Math.sin(50 * Math.PI / 180), Math.cos(50 * Math.PI / 180)];
const SK = add(NB, mul(NECK_DIR, 0.22));   // the skull's joint
// the head is drawn at HEAD_K its modelled size about the skull's joint (a big head on a dog is the threat in it), so
// everything on it is placed through hk
const HEAD_K = 1.22, hk = (p) => add(SK, mul(sub(p, SK), HEAD_K));
const JP = hk(add(SK, [0, -0.045, 0.02]));   // the jaw's hinge
const LM = [-0.17, 0.79, 0.24];              // the lance's mount, on its right shoulder, outside the hackle plate
const LANCE_RUN = 0.18;                    // how far the rod runs out
const HACK = (sd) => [sd * 0.035, 0.782, 0.17];
const BAR = (sd) => [sd * 0.04, 0.746, -0.28];
const EYE_AT = [0, 0.892, 0.69], EYE = hk(EYE_AT);
const ARCJ = hk([0, 0.83, 0.8]);
// the legs: the joint each hangs from, the bone lengths, the paw's place stood, and its pastern's lean (radians off
// upright, the wrist or hock behind the paw)
const LEG = {
  LF: { sd: 1, front: true, A: [0.14, 0.585, 0.3], a: 0.25, b: 0.27, c: 0.09, F: [0.15, 0, 0.32], lean: 0.35 },
  RF: { sd: -1, front: true, A: [-0.14, 0.585, 0.3], a: 0.25, b: 0.27, c: 0.09, F: [-0.15, 0, 0.32], lean: 0.35 },
  LH: { sd: 1, front: false, A: [0.125, 0.585, -0.36], a: 0.26, b: 0.29, c: 0.17, F: [0.135, 0, -0.4], lean: 0.21 },
  RH: { sd: -1, front: false, A: [-0.125, 0.585, -0.36], a: 0.26, b: 0.29, c: 0.17, F: [-0.135, 0, -0.4], lean: 0.21 },
};

// ── a pose's numbers ───────────────────────────────────────────────────────────────────────────────────────────────
const foot = () => ({ dx: 0, dz: 0, y: 0, th: 0 });
export function restParams() {
  return {
    root: { x: 0, y: 0, z: 0, pitch: 0, roll: 0, yaw: 0 }, spine: { pitch: 0, yaw: 0 },
    neck: { pitch: 0, yaw: 0 }, head: { pitch: 0, yaw: 0, roll: 0 }, jaw: 0, hackle: 0,
    lance: { raise: 0, ext: 0, aim: 0 }, arcJaw: 0, arcLance: 0, eyeB: 1, eyeR: 0, barR: 0, barB: 0,
    feet: { LF: foot(), RF: foot(), LH: foot(), RH: foot() },
  };
}
// a lerp of two poses, every number in them
export function mixParams(A, B, k) {
  if (typeof A === 'number') return A + (B - A) * k;
  const o = {};
  for (const key of Object.keys(B)) o[key] = A && A[key] != null ? mixParams(A[key], B[key], k) : B[key];
  return o;
}
// a pose's numbers laid over another's: `over` may set only some
function lay(P, over) {
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object') lay(P[k], v); else P[k] = v;
  }
  return P;
}
const pose = (over) => lay(restParams(), over);

// ── the solve ──────────────────────────────────────────────────────────────────────────────────────────────────────
// A segment's frame: at A, Y back up the segment from B, X the body's side as near as it can be across it.
function segFrame(A, B, lat) {
  const Y = norm(sub(A, B)), X = norm(sub(lat, mul(Y, dot(lat, Y)))), Z = cross(X, Y);
  return frame4(A, X, Y, Z);
}
// Two bones from A to reach W, lengths a and b, bending toward `hint`: the knee, and the end it actually reaches.
function twoBone(A, W, a, b, hint) {
  const d = sub(W, A), L = vlen(d) || 1e-6, u = mul(d, 1 / L), Lc = clamp(L, Math.abs(a - b) + 1e-3, a + b - 1e-4);
  let v = sub(hint, mul(u, dot(hint, u)));
  v = vlen(v) < 1e-6 ? [0, 0, 1] : norm(v);
  const ca = clamp((a * a + Lc * Lc - b * b) / (2 * a * Lc), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const K = add(A, add(mul(u, a * ca), mul(v, a * sa)));
  return { K, W: add(K, mul(norm(sub(W, K)), b)) };
}
// Each leg's joints for a body: the paw where the pose puts it, the wrist or hock above it by the pastern's lean
// (folded by `th`), solved up from there.
function legJoints(key, mats, f) {
  const L = LEG[key], body = L.front ? mats[BI.chest] : mats[BI.hips];
  const A = ap(body, L.A), lat = norm(apN(body, [1, 0, 0])), back = apN(body, [0, 0, L.front ? -1 : 1]);
  const F = [L.F[0] + L.sd * f.dx, f.y, L.F[2] + f.dz];
  const phi = L.lean - f.th, dir = [0, Math.cos(phi), -Math.sin(phi)];
  const W0 = add(F, mul(dir, L.c));
  const { K, W } = twoBone(A, W0, L.a, L.b, back);
  // out of reach, the paw comes with the wrist
  const Fr = add(W, mul(dir, -L.c));
  return { A, K, W, F: Fr, lat };
}
// the bind pose's leg frames, inverted, once
let BIND = null;
function bind() {
  if (BIND) return BIND;
  const mats = K9_BONES.map(() => I4());
  BIND = {};
  for (const key of LEGS) {
    const j = legJoints(key, mats, foot());
    BIND[key] = { j, inv: [invRigid(segFrame(j.A, j.K, j.lat)), invRigid(segFrame(j.K, j.W, j.lat)), invRigid(segFrame(j.W, j.F, j.lat))] };
  }
  return BIND;
}
/** A pose's bones: Float32Array(K9_BONES.length × 16), each bind space to posed, column-major. */
export function solveK9(P) {
  const B = bind(), r = P.root, m = new Array(K9_BONES.length);
  m[BI.hips] = mul4(T4([r.x, r.y, r.z]), about(BC, mul4(RY(r.yaw), mul4(RX(r.pitch), RZ(r.roll)))));
  m[BI.chest] = mul4(m[BI.hips], about(SP, mul4(RY(P.spine.yaw), RX(P.spine.pitch))));
  m[BI.neck] = mul4(m[BI.chest], about(NB, mul4(RY(P.neck.yaw), RX(P.neck.pitch))));
  m[BI.head] = mul4(m[BI.neck], about(SK, mul4(RY(P.head.yaw), mul4(RX(P.head.pitch), RZ(P.head.roll)))));
  m[BI.jaw] = mul4(m[BI.head], about(JP, RX(P.jaw)));
  m[BI.arcJaw] = mul4(m[BI.jaw], about(ARCJ, S4(P.arcJaw)));
  m[BI.eyeB] = mul4(m[BI.head], about(EYE, S4(P.eyeB)));
  m[BI.eyeR] = mul4(m[BI.head], about(EYE, S4(P.eyeR)));
  m[BI.hackleL] = mul4(m[BI.chest], about(HACK(1), RZ(P.hackle * 0.95)));
  m[BI.hackleR] = mul4(m[BI.chest], about(HACK(-1), RZ(-P.hackle * 0.95)));
  m[BI.barR] = mul4(m[BI.hips], about(BAR(1), S4(P.barR)));
  m[BI.barB] = mul4(m[BI.hips], about(BAR(-1), S4(P.barB)));
  // folded, the lance lies back along its spine; raised, it points ahead, `aim` tipping it down
  m[BI.lance] = mul4(m[BI.chest], about(LM, RX(-(1 - P.lance.raise) * 3.02 + P.lance.aim)));
  m[BI.lanceExt] = mul4(m[BI.lance], T4([0, 0, P.lance.ext * LANCE_RUN]));
  m[BI.lanceArc] = mul4(m[BI.lanceExt], about(add(LM, [0, 0, 0.41]), S4(P.arcLance)));
  for (const key of LEGS) {
    const j = legJoints(key, m, P.feet[key]), i = BI[key + '1'], inv = B[key].inv;
    m[i] = mul4(segFrame(j.A, j.K, j.lat), inv[0]);
    m[i + 1] = mul4(segFrame(j.K, j.W, j.lat), inv[1]);
    m[i + 2] = mul4(segFrame(j.W, j.F, j.lat), inv[2]);
  }
  const out = new Float32Array(K9_BONES.length * 16);
  m.forEach((x, i) => out.set(x, i * 16));
  return out;
}

// ── the clips ──────────────────────────────────────────────────────────────────────────────────────────────────────
// the light bar: a slow sweep on patrol, a hard strobe once it's after you
function lights(P, t, alert) {
  if (alert) { const k = Math.floor(t * 11) % 6; P.barR = k === 0 || k === 2 ? 1 : 0; P.barB = k === 3 || k === 5 ? 1 : 0; }
  else { const k = Math.floor(t * 2.2) % 2; P.barR = k ? 1 : 0; P.barB = k ? 0 : 1; }
  P.eyeB = alert ? 0 : 1; P.eyeR = alert ? 1 : 0;
  return P;
}
// keyframes [time, value] round a loop of `len`, each move a servo's: quick, a touch past, then held
function track(keys, x, len) {
  const u = frac(x / len) * len;
  let i = keys.length - 1;
  while (i > 0 && keys[i][0] > u) i--;
  const [t0, v0] = keys[i], [t1, v1] = i + 1 < keys.length ? keys[i + 1] : [len + keys[0][0], keys[0][1]];
  return v0 + (v1 - v0) * servo((u - t0) / Math.max(1e-3, t1 - t0));
}
// a scan: hold, snap, hold (seconds into a 9 s loop): the neck's turn, its pitch, the head's pitch and tilt
const SCAN = {
  yaw: [[0, 0], [0.3, 0], [0.55, 0.62], [2.3, 0.62], [2.55, -0.58], [4.3, -0.58], [4.55, 0], [7.1, 0], [7.35, 0.12], [8.7, 0.12]],
  pitch: [[0, 0], [4.9, 0], [5.3, 0.85], [6.7, 0.85], [7.05, 0], [8.7, 0]],
  head: [[0, 0], [4.9, 0], [5.3, 0.4], [6.7, 0.4], [7.05, -0.08], [8.7, -0.08]],
  tilt: [[0, 0], [7.1, 0], [7.35, 0.32], [8.4, 0.32], [8.7, 0]],
};
function idle(t, o) {
  const x = t + o.seed * 9, P = restParams();
  P.neck.yaw = track(SCAN.yaw, x, 9); P.neck.pitch = track(SCAN.pitch, x, 9);
  P.head.pitch = track(SCAN.head, x, 9); P.head.roll = track(SCAN.tilt, x, 9);
  // sniffing: the nose working at the ground
  const sniff = sm(5.3, 5.5, frac(x / 9) * 9) * (1 - sm(6.5, 6.7, frac(x / 9) * 9));
  P.head.pitch += sniff * 0.05 * Math.sin(t * 38); P.jaw = sniff * 0.04 * (1 + Math.sin(t * 19));
  // the servos holding it up: a slow settle, and a weight shift onto a new paw now and then
  P.root.y = -0.004 + 0.003 * Math.sin(t * 1.1);
  const s = frac((x + 3) / 9) * 9, lift = bump(0, 0.5, s);
  P.feet.RF.y = 0.06 * lift; P.feet.RF.dz = 0.04 * Math.sin(Math.PI * clamp(s / 0.5, 0, 1)); P.feet.RF.th = 0.7 * lift;
  P.root.roll = -0.02 * lift;
  return lights(P, t, false);
}
// stood its ground at you: about 3.2 s round, looping
function menace(t, o) {
  const len = 3.2, x = t + o.seed * len, u = frac(x / len), P = restParams();
  P.root.y = -0.075; P.root.pitch = 0.1; P.spine.pitch = 0.05;
  P.root.z = 0.025 * Math.sin(2 * Math.PI * u);
  // a machine's tremor, holding itself back
  P.root.x = 0.004 * Math.sin(t * 53); P.root.roll = 0.012 * Math.sin(t * 37);
  P.neck.pitch = 0.62 + 0.03 * Math.sin(t * 2.1); P.neck.yaw = 0.04 * Math.sin(t * 1.3);
  P.head.pitch = -0.42;
  // the growl: the jaw working against its servo, and once round, wide and slammed shut with a jerk of the head
  const growl = 0.13 + 0.07 * Math.max(0, Math.sin(2 * Math.PI * u * 2)) + 0.025 * Math.sin(t * 61);
  const open = sm(0.68, 0.77, u), shut = sm(0.785, 0.805, u), quiet = sm(0.79, 0.81, u) * (1 - sm(0.88, 0.97, u));
  P.jaw = Math.max(growl * (1 - quiet) * (1 - open * (1 - shut)), 0.62 * open * (1 - shut));
  const jerk = bump(0.785, 0.86, u);
  P.root.z += 0.05 * jerk; P.head.pitch += 0.12 * jerk; P.neck.pitch -= 0.08 * open * (1 - shut);
  P.arcJaw = P.jaw > 0.12 && Math.sin(t * 90) > -0.4 ? 1 : 0;
  P.hackle = 1 + 0.05 * Math.sin(t * 40);
  P.lance = { raise: 1, aim: -0.12 + 0.03 * Math.sin(t * 3), ext: 0.65 + 0.35 * bump(0.42, 0.56, u) };
  P.arcLance = Math.sin(t * 73) > -0.6 ? 1 : 0;
  // a wide, coiled stance, and a forepaw scraping the ground
  for (const k of ['LF', 'RF']) P.feet[k].dx = 0.035;
  for (const k of ['LH', 'RH']) { P.feet[k].dz = -0.05; P.feet[k].dx = 0.02; }
  const s = clamp((u - 0.12) / 0.34, 0, 1), F = P.feet.RF;
  if (s > 0 && s < 1) {
    if (s < 0.4) { const q = s / 0.4; F.dz = 0.09 * sm(0, 1, q); F.y = 0.07 * Math.sin(Math.PI * q); F.th = 0.9 * Math.sin(Math.PI * q); }
    else if (s < 0.5) F.dz = 0.09;
    else { F.dz = 0.09 * (1 - sm(0.5, 1, s)); F.th = 0.25 * bump(0.5, 1, s); }
  }
  return lights(P, t, true);
}
// a gait: each paw's place `cyc` strides in. Down for `duty` of it, sliding back the length it's down for; up, folded
// and swung forward, reaching `reach` past where it lands.
function gaitFoot(cyc, ph, duty, S, lift, fold, reach = 0) {
  const phi = frac(cyc + ph), half = S * duty / 2;
  if (phi < duty) { const k = phi / duty; return { dx: 0, dz: half * (1 - 2 * k), y: 0, th: 0.32 * sm(0.7, 1, k) }; }
  const q = (phi - duty) / (1 - duty), e = q * q * (3 - 2 * q);
  return { dx: 0, dz: -half + 2 * half * e + reach * Math.sin(Math.PI * q) * sm(0.3, 0.8, q), y: lift * Math.sin(Math.PI * q), th: fold * Math.sin(Math.PI * Math.min(1, q * 1.25)) - 0.2 * bump(0.6, 1, q) };
}
function walk(cyc, o) {
  const t = o.t, a = o.alert ? 1 : 0, P = restParams(), S = K9_CLIPS.walk.stride, c = 2 * Math.PI * cyc;
  const ph = { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 };
  for (const k of LEGS) P.feet[k] = gaitFoot(cyc, ph[k], 0.66, S, k[1] === 'F' ? 0.1 : 0.085, k[1] === 'F' ? 1.3 : 0.7);
  // low and prowling, the shoulders rolling over each step, the spine swinging
  P.root.y = -0.035 - 0.02 * a - 0.012 * (0.5 + 0.5 * Math.cos(2 * c));
  P.root.roll = 0.035 * Math.sin(c); P.root.yaw = -0.03 * Math.sin(c);
  P.spine.yaw = 0.06 * Math.sin(c + Math.PI / 2); P.root.pitch = 0.03 + 0.03 * a;
  // the head held still while the body moves under it, low, on whatever it's looking at
  P.neck.pitch = 0.42 + 0.16 * a; P.head.pitch = -0.25 - 0.15 * a - P.root.pitch + 0.01 * Math.cos(2 * c);
  P.neck.yaw = a ? -P.spine.yaw : 0.28 * Math.sin(t * 0.7 + o.seed * 6) - P.spine.yaw;
  P.hackle = 0.75 * a; P.jaw = a * (0.07 + 0.02 * Math.sin(t * 61));
  P.lance = a ? { raise: 1, aim: -0.05, ext: 0.3 } : { raise: 0, aim: 0, ext: 0 };
  P.arcLance = a && Math.sin(t * 70) > 0.2 ? 1 : 0;
  return lights(P, t, !!a);
}
function run(cyc, o) {
  const t = o.t, P = restParams(), S = K9_CLIPS.run.stride, c = 2 * Math.PI * cyc;
  // a rotary gallop: the back pair a beat apart, the front pair a beat apart, half a stride on
  const ph = { LH: 0, RH: 0.1, RF: 0.42, LF: 0.52 };
  for (const k of LEGS) {
    const fr = k[1] === 'F', f = gaitFoot(cyc, ph[k], 0.3, S, fr ? 0.2 : 0.16, fr ? 1.6 : 1.0, fr ? 0.16 : 0.1);
    f.dx = fr ? 0 : -0.02; P.feet[k] = f;
  }
  // gathered and stretched: the back rounding with the hinds under it, then flat out
  const flex = Math.cos(2 * Math.PI * (cyc - 0.36));
  P.spine.pitch = -0.2 * flex;
  P.root.pitch = 0.07 + 0.1 * Math.sin(2 * Math.PI * (cyc - 0.2));
  P.root.y = -0.06 + 0.06 * (0.5 + 0.5 * Math.cos(4 * Math.PI * (cyc - 0.36)));
  P.root.roll = 0.02 * Math.sin(c);
  P.neck.pitch = 0.6; P.head.pitch = -0.32 - 0.8 * (P.root.pitch + P.spine.pitch);
  P.jaw = 0.14 + 0.03 * Math.sin(t * 61);
  P.lance = { raise: 0, aim: 0.1, ext: 0 };
  P.hackle = 0.2;
  return lights(P, t, true);
}
// the pounce, x from 0 to 1 over K9_CLIPS.attack.dur, coiled by `load`
const ATTACK = [
  [0, pose({ root: { y: -0.075, pitch: 0.1 }, spine: { pitch: 0.05 }, neck: { pitch: 0.62 }, head: { pitch: -0.42 }, jaw: 0.15, hackle: 1, lance: { raise: 1, aim: -0.12, ext: 0.6 } })],
  [0.3, pose({ root: { y: -0.15, z: -0.12, pitch: 0.22 }, spine: { pitch: 0.16 }, neck: { pitch: 0.72 }, head: { pitch: -0.52 }, jaw: 0.38, hackle: 1.1, lance: { raise: 1, aim: 0, ext: 0.2 },
    feet: { LH: { dz: 0.12 }, RH: { dz: 0.12 }, LF: { dz: -0.02 }, RF: { dz: -0.02 } } })],
  [0.47, pose({ root: { y: 0.26, z: 0.62, pitch: -0.38 }, spine: { pitch: -0.22 }, neck: { pitch: 0.28 }, head: { pitch: -0.12 }, jaw: 0.85, hackle: 1, lance: { raise: 1, aim: 0.18, ext: 1 },
    feet: { LF: { dz: 0.95, y: 0.34, th: -0.2 }, RF: { dz: 0.9, y: 0.3, th: -0.2 }, LH: { dz: -0.12, y: 0.02, th: 0.55 }, RH: { dz: -0.1, y: 0.03, th: 0.55 } } })],
  [0.57, pose({ root: { y: 0.0, z: 0.68, pitch: 0.24 }, spine: { pitch: 0.1 }, neck: { pitch: 0.66 }, head: { pitch: -0.28 }, jaw: 0, hackle: 1, lance: { raise: 1, aim: 0.05, ext: 1 },
    feet: { LF: { dz: 0.8 }, RF: { dz: 0.76 }, LH: { dz: 0.42, y: 0.08, th: 0.6 }, RH: { dz: 0.46, y: 0.06, th: 0.6 } } })],
  [0.72, pose({ root: { y: -0.04, z: 0.64, pitch: 0.18 }, spine: { pitch: 0.08 }, neck: { pitch: 0.66 }, head: { pitch: -0.3 }, jaw: 0.05, hackle: 1, lance: { raise: 1, aim: 0, ext: 0.7 },
    feet: { LF: { dz: 0.78 }, RF: { dz: 0.74 }, LH: { dz: 0.62 }, RH: { dz: 0.64 } } })],
  [1, pose({ root: { y: -0.075, pitch: 0.1 }, spine: { pitch: 0.05 }, neck: { pitch: 0.62 }, head: { pitch: -0.42 }, jaw: 0.15, hackle: 1, lance: { raise: 1, aim: -0.12, ext: 0.6 } })],
];
function keyed(keys, x) {
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1][0] <= x) i++;
  const [x0, A] = keys[i], [x1, B] = keys[i + 1];
  return mixParams(A, B, sm(0, 1, (x - x0) / (x1 - x0)));
}
function attack(x, o) {
  const t = o.t, P = keyed(ATTACK, clamp(x, 0, 1));
  // the shake once its jaw is in you, and the paws stepping back as it backs off
  const shake = bump(0.57, 0.74, x);
  P.head.roll = 0.35 * shake * Math.sin(x * 140); P.neck.yaw = 0.18 * shake * Math.sin(x * 140 + 1);
  if (x > 0.72) for (const [k, d] of [['LF', 0], ['RF', 0.08], ['LH', 0.04], ['RH', 0.12]]) P.feet[k].y = 0.07 * bump(0.72 + d, 0.9 + d, x);
  P.arcJaw = x > 0.28 && x < 0.58 && Math.sin(t * 90) > -0.5 ? 1 : 0;
  P.arcLance = x > 0.25 && x < 0.8 ? 1 : 0;
  return lights(P, t, true);
}
// the death, x from 0 to 1 over K9_CLIPS.die.dur, held at 1
const DIE = [
  [0, pose({ root: { y: -0.05, pitch: 0.06 }, neck: { pitch: 0.5 }, head: { pitch: -0.35 }, jaw: 0.1, hackle: 0.8, lance: { raise: 1, ext: 0.5 } })],
  [0.12, pose({ root: { y: 0.03, pitch: -0.1, roll: 0.1 }, neck: { pitch: -0.25 }, head: { pitch: -0.3, roll: 0.3 }, jaw: 0.75, hackle: 1.15, lance: { raise: 1, aim: -0.4, ext: 1 } })],
  [0.5, pose({ root: { y: -0.3, pitch: 0.38, roll: 0.22 }, spine: { pitch: 0.1 }, neck: { pitch: 0.55 }, head: { pitch: -0.1, roll: 0.2 }, jaw: 0.4, hackle: 0.6, lance: { raise: 0.6, aim: 0.3, ext: 0.3 },
    feet: { LF: { dx: 0.08, dz: 0.16 }, RF: { dx: 0.1, dz: 0.12 } } })],
  [0.82, pose({ root: { y: -0.43, pitch: 0.04, roll: 0.42 }, spine: { pitch: 0.05, yaw: 0.12 }, neck: { pitch: 0.95, yaw: -0.2 }, head: { pitch: 0.25, roll: 0.5 }, jaw: 0.3, lance: { raise: 0.35, aim: 0.5 },
    feet: { LF: { dx: 0.12, dz: 0.2 }, RF: { dx: 0.14, dz: 0.18 }, LH: { dx: 0.12, dz: -0.15 }, RH: { dx: 0.16, dz: -0.12 } } })],
  [1, pose({ root: { y: -0.44, pitch: 0.04, roll: 0.45 }, spine: { pitch: 0.05, yaw: 0.12 }, neck: { pitch: 1.0, yaw: -0.22 }, head: { pitch: 0.28, roll: 0.52 }, jaw: 0.32, lance: { raise: 0.3, aim: 0.55 },
    feet: { LF: { dx: 0.12, dz: 0.2 }, RF: { dx: 0.14, dz: 0.18 }, LH: { dx: 0.12, dz: -0.15 }, RH: { dx: 0.16, dz: -0.12 } } })],
];
function die(x, o) {
  const P = keyed(DIE, clamp(x, 0, 1));
  // the eye stutters and goes out; the arcs spit as it goes
  const live = x < 0.62 ? (Math.sin(x * 97) > -0.2 ? 1 : 0) : 0;
  P.eyeB = 0; P.eyeR = live; P.barR = 0; P.barB = 0;
  P.arcJaw = x < 0.45 && Math.sin(x * 211) > 0.3 ? 1 : 0;
  P.arcLance = x < 0.35 && Math.sin(x * 157) > 0 ? 1 : 0;
  P.root.x = 0.01 * Math.sin(x * 120) * (1 - sm(0.1, 0.5, x));
  void o;
  return P;
}

// What each clip is. `loop` clips take seconds; gait clips take strides (distance over `stride` metres); once clips
// take 0 to 1 over `dur` seconds. `blend` is how long a change into it eases (seconds).
export const K9_CLIPS = {
  idle: { loop: true, blend: 0.35 },
  menace: { loop: true, blend: 0.3 },
  walk: { stride: 1.1, blend: 0.3 },
  // a gallop's stride lengthens with speed past `strideAt` m/s, to `strideMax` times, rather than the legs blurring
  run: { stride: 2.4, strideAt: 5.5, strideMax: 1.4, blend: 0.25 },
  attack: { dur: 0.95, load: 0.3, blend: 0.12 },
  die: { dur: 1.3, blend: 0.1 },
};
const CLIP_FN = { idle, menace, walk, run, attack, die };
/** A clip's pose: x is its phase as K9_CLIPS says; o = { t (seconds), alert, seed (0..1) }. */
export function k9Params(clip, x, o = {}) {
  const fn = CLIP_FN[clip] || menace;
  return fn(x, { t: o.t ?? x, alert: !!o.alert, seed: o.seed || 0 });
}

// The rig as gl/street-beasts.js and windshield.js take it (any recipe's `rig` has this shape).
export const K9_RIG = {
  n: K9_BONES.length, clips: K9_CLIPS,
  // run from this fast (m/s) and walk again under the second
  runOn: 2.9, runOff: 2.3,
  params: k9Params, mix: mixParams, solve: solveK9,
};

// ── the model ──────────────────────────────────────────────────────────────────────────────────────────────────────
// SPECTER-PD's black and purple: black plate, purple where a shepherd's coat is marked (shoulders, brow, hackles)
const PLATE = PD.plate, MARK = PD.purple, TRIM = PD.trim, GUN = PD.frame, DARK = '#0c0b10', STEEL = '#8a8698';
const SATIN = MAT.SATIN, METAL = MAT.METAL, GLOSS = MAT.GLOSS;
const on = (M, name) => { M.bone = BI[name]; return M; };
// a blob laid along a segment's frame (X across, Y up it, Z ahead of it)
function along(M, A, B, lat, k, r, o) {
  const F = segFrame(A, B, lat), c = lerp3(A, B, k);
  blob(M, add(c, mul([F[8], F[9], F[10]], o.fwd || 0)), r, { ...o, axes: [[F[0], F[1], F[2]], [F[4], F[5], F[6]], [F[8], F[9], F[10]]] });
}
// everything added since (v, h, l) grown by k about c
function grow(M, v, h, l, c, k) {
  for (let i = v * 3; i < M.P.length; i += 3) for (let j = 0; j < 3; j++) M.P[i + j] = c[j] + (M.P[i + j] - c[j]) * k;
  for (let i = h; i < M.halos.length; i++) { const x = M.halos[i]; M.halos[i] = { ...x, p: add(c, mul(sub(x.p, c), k)), r: Array.isArray(x.r) ? x.r.map((r) => r * k) : x.r * k }; }
  for (let i = l; i < M.lights.length; i++) { const x = M.lights[i]; M.lights[i] = { ...x, p: add(c, mul(sub(x.p, c), k)) }; }
}
function zigzag(M, a, b, seed, col) {
  const pts = [a];
  for (let i = 1; i < 4; i++) { const k = i / 4, j = Math.sin(seed * 13.7 + i * 7.3) * 0.012; pts.push(add(lerp3(a, b, k), [j, 0, Math.cos(seed * 5.1 + i * 3.9) * 0.01])); }
  pts.push(b);
  tube(M, pts, Array(pts.length).fill(0.0028), { ring: 4, seg: 1, col, mat: GLOW });
}

function bindModel(M) {
  const B = bind();
  // the hips: the pelvis, the hip drives, the spine's back half, the tail stub and the light bar
  on(M, 'hips');
  blob(M, [0, 0.625, -0.31], [0.135, 0.105, 0.19], { e1: 0.45, e2: 0.5, col: (d) => C(d[1] < -0.25 ? GUN : PLATE), mat: SATIN, nu: 18, nv: 10 });
  blob(M, [0, 0.53, -0.2], [0.08, 0.04, 0.12], { e1: 0.4, e2: 0.5, col: GUN, mat: SATIN, nu: 12, nv: 6 });
  for (const sd of [1, -1]) {
    tube(M, [[sd * 0.09, 0.585, -0.36], [sd * 0.17, 0.585, -0.36]], [0.055, 0.055], { ring: 12, seg: 1, col: GUN, mat: METAL });
    blob(M, [sd * 0.172, 0.585, -0.36], [0.012, 0.046, 0.046], { col: MARK, mat: SATIN, nu: 12, nv: 6 });
  }
  tube(M, [[0, 0.64, -0.2], [0, 0.64, -0.05]], [0.06, 0.06], { ring: 10, seg: 1, col: GUN, mat: METAL });
  blob(M, [0, 0.64, -0.13], [0.07, 0.07, 0.016], { col: PLATE, mat: SATIN, nu: 12, nv: 4 });
  tube(M, [[0, 0.66, -0.48], [0, 0.7, -0.55], [0, 0.745, -0.6]], [0.03, 0.022, 0.015], { ring: 8, col: GUN, mat: METAL });
  glow(M, [0, 0.75, -0.605], 0.013, '#ff2e3a', { halo: 0.3, light: 0 });
  spike(M, [0.05, 0.72, -0.42], [0.075, 1.0, -0.54], 0.005, { col: STEEL, mat: METAL, ring: 4 });
  blob(M, [0, 0.735, -0.28], [0.08, 0.02, 0.1], { e1: 0.3, e2: 0.3, col: DARK, mat: SATIN, nu: 12, nv: 6 });
  blob(M, BAR(1), [0.026, 0.011, 0.075], { col: '#5a0a10', mat: SATIN, nu: 10, nv: 5 });
  blob(M, BAR(-1), [0.026, 0.011, 0.075], { col: '#0a1a5a', mat: SATIN, nu: 10, nv: 5 });
  on(M, 'barR'); glow(M, BAR(1), [0.03, 0.014, 0.08], '#ff2e3a', { halo: 0.7, light: 0.8 });
  on(M, 'barB'); glow(M, BAR(-1), [0.03, 0.014, 0.08], '#2e7bff', { halo: 0.7, light: 0.8 });
  // the chest: deep, armoured, a ram plate on its front, plates over the shoulders, the vents the hackles cover
  on(M, 'chest');
  blob(M, [0, 0.61, 0.16], [0.165, 0.165, 0.25], { e1: 0.42, e2: 0.5, col: (d) => C(d[1] < -0.3 ? GUN : Math.abs(d[2] + 0.62) < 0.1 ? TRIM : PLATE), mat: SATIN, nu: 20, nv: 12 });
  blob(M, [0, 0.47, 0.24], [0.1, 0.07, 0.15], { e1: 0.45, e2: 0.5, col: GUN, mat: SATIN, nu: 14, nv: 8 });
  blob(M, [0, 0.56, 0.405], [0.12, 0.1, 0.03], { e1: 0.3, e2: 0.3, col: DARK, mat: SATIN, nu: 14, nv: 6 });
  for (let i = 0; i < 3; i++) blob(M, [0, 0.525 + i * 0.035, 0.432], [0.08, 0.007, 0.008], { col: TRIM, mat: GLOSS, nu: 8, nv: 4 });
  tube(M, [[0, 0.64, -0.08], [0, 0.64, 0.05]], [0.06, 0.06], { ring: 10, seg: 1, col: GUN, mat: METAL });
  for (const sd of [1, -1]) {
    tube(M, [[sd * 0.1, 0.585, 0.3], [sd * 0.185, 0.585, 0.3]], [0.058, 0.058], { ring: 12, seg: 1, col: GUN, mat: METAL });
    blob(M, [sd * 0.155, 0.7, 0.3], [0.07, 0.06, 0.12], { e1: 0.4, e2: 0.45, col: MARK, mat: SATIN, nu: 14, nv: 8 });
    glow(M, [sd * 0.075, 0.776, 0.17], [0.032, 0.006, 0.1], '#ff3020', { halo: 0.15, light: 0 });
  }
  blob(M, LM, [0.035, 0.03, 0.04], { col: GUN, mat: METAL, nu: 10, nv: 6 });
  // the hackle plates, hinged along its spine
  for (const sd of [1, -1]) {
    on(M, sd > 0 ? 'hackleL' : 'hackleR');
    const h = HACK(sd);
    blob(M, [h[0] + sd * 0.06, h[1] + 0.008, h[2]], [0.065, 0.011, 0.135], { e1: 0.3, e2: 0.4, col: MARK, mat: SATIN, nu: 14, nv: 6 });
    blob(M, [h[0] + sd * 0.118, h[1] + 0.006, h[2]], [0.01, 0.012, 0.13], { e1: 0.4, e2: 0.4, col: TRIM, mat: SATIN, nu: 8, nv: 4 });
    for (let i = 0; i < 3; i++) { const z = h[2] - 0.08 + i * 0.07; spike(M, [h[0] + sd * 0.12, h[1] + 0.008, z], [h[0] + sd * 0.155, h[1] + 0.012, z - 0.04], 0.008, { col: GUN, mat: METAL, ring: 4 }); }
  }
  // the neck: a ram of rings, pistons either side
  on(M, 'neck');
  tube(M, [NB, add(NB, mul(NECK_DIR, 0.11)), SK], [0.055, 0.05, 0.048], { ring: 10, col: GUN, mat: METAL });
  for (const k of [0.25, 0.6]) blob(M, add(NB, mul(NECK_DIR, 0.22 * k)), [0.062, 0.03, 0.062], { axes: [[1, 0, 0], NECK_DIR, cross([1, 0, 0], NECK_DIR)], col: PLATE, mat: SATIN, nu: 12, nv: 4 });
  for (const sd of [1, -1]) tube(M, [add(NB, [sd * 0.065, -0.03, -0.03]), add(SK, [sd * 0.055, -0.035, -0.04])], [0.012, 0.01], { ring: 6, seg: 1, col: STEEL, mat: METAL });
  // the head: a wedge with a heavy brow, a visor across it, swept-back ears and steel teeth, all grown by HEAD_K
  const hv = M.P.length / 3, hh = M.halos.length, hl = M.lights.length;
  on(M, 'head');
  blob(M, [0, 0.885, 0.58], [0.08, 0.07, 0.1], { e1: 0.35, e2: 0.45, col: PLATE, mat: SATIN, nu: 16, nv: 10 });
  blob(M, [0, 0.925, 0.635], [0.088, 0.024, 0.075], { e1: 0.3, e2: 0.4, col: MARK, mat: SATIN, nu: 14, nv: 6 });
  blob(M, [0, 0.855, 0.74], [0.052, 0.04, 0.125], { e1: 0.35, e2: 0.5, col: (d) => C(d[1] > 0.15 ? PLATE : GUN), mat: SATIN, nu: 14, nv: 8 });
  blob(M, [0, 0.866, 0.862], [0.026, 0.02, 0.016], { col: DARK, mat: GLOSS, nu: 10, nv: 6 });
  blob(M, [0, 0.89, 0.66], [0.084, 0.022, 0.04], { e1: 0.4, e2: 0.4, col: DARK, mat: GLOSS, nu: 14, nv: 6 });
  for (const sd of [1, -1]) {
    spike(M, [sd * 0.05, 0.93, 0.56], [sd * 0.085, 1.05, 0.48], 0.03, { col: PLATE, mat: SATIN, mid: 0.7, ring: 6 });
    spike(M, [sd * 0.05, 0.935, 0.565], [sd * 0.08, 1.02, 0.5], 0.016, { col: TRIM, mat: SATIN, ring: 5 });
    for (let i = 0; i < 5; i++) { const z = 0.67 + i * 0.037, l = i === 4 ? 0.042 : 0.024; spike(M, [sd * 0.038, 0.83, z], [sd * 0.036, 0.83 - l, z + 0.004], i === 4 ? 0.008 : 0.005, { col: STEEL, mat: METAL, ring: 4 }); }
  }
  on(M, 'eyeB'); glow(M, EYE_AT, [0.072, 0.012, 0.012], PD.glow, { halo: 0.6, haloR: 1.8, light: 0.6 });
  on(M, 'eyeR'); glow(M, EYE_AT, [0.072, 0.012, 0.012], '#ff2e3a', { halo: 0.6, haloR: 1.8, light: 0.6 });
  // the jaw, its teeth, and the arcs between them when it opens
  on(M, 'jaw');
  blob(M, [0, 0.815, 0.715], [0.046, 0.02, 0.115], { e1: 0.4, e2: 0.5, col: GUN, mat: SATIN, nu: 12, nv: 6 });
  for (const sd of [1, -1]) for (let i = 0; i < 4; i++) { const z = 0.69 + i * 0.04; spike(M, [sd * 0.033, 0.83, z], [sd * 0.031, 0.852, z + 0.004], 0.005, { col: STEEL, mat: METAL, ring: 4 }); }
  on(M, 'arcJaw');
  for (let i = 0; i < 3; i++) zigzag(M, [(i - 1) * 0.022, 0.832, 0.79 + i * 0.012], [(i - 1) * 0.018, 0.9, 0.8 + i * 0.01], i + 1, C('#bfeaff'));
  grow(M, hv, hh, hl, SK, HEAD_K);
  // the stun lance: a housing, the rod that runs out of it, its prongs and the arc across them
  on(M, 'lance');
  tube(M, [LM, add(LM, [0, 0, 0.3])], [0.028, 0.024], { ring: 10, seg: 1, col: GUN, mat: METAL });
  blob(M, add(LM, [0, 0, 0.16]), [0.034, 0.034, 0.09], { e1: 0.6, e2: 1, col: PLATE, mat: SATIN, nu: 12, nv: 6 });
  on(M, 'lanceExt');
  tube(M, [add(LM, [0, 0, 0.12]), add(LM, [0, 0, 0.36])], [0.013, 0.013], { ring: 8, seg: 1, col: STEEL, mat: METAL });
  for (const sd of [1, -1]) spike(M, add(LM, [sd * 0.012, 0, 0.35]), add(LM, [sd * 0.02, 0, 0.405]), 0.006, { col: STEEL, mat: METAL, ring: 4 });
  glow(M, add(LM, [0, 0, 0.362]), 0.009, '#e8fbff', { halo: 0.6, light: 0.3 });
  on(M, 'lanceArc');
  for (let i = 0; i < 3; i++) zigzag(M, add(LM, [0.02, 0, 0.405]), add(LM, [-0.02, (i - 1) * 0.012, 0.41]), i + 4, C('#6fd8ff'));
  // the legs, each segment on its own bone, along the bind pose's solve
  for (const key of LEGS) {
    const L = LEG[key], j = B[key].j, sd = L.sd, n = BI[key + '1'];
    M.bone = n;
    tube(M, [j.A, j.K], [0.05, 0.04], { ring: 10, seg: 1, col: GUN, mat: METAL });
    if (L.front) along(M, j.A, j.K, j.lat, 0.4, [0.05, 0.11, 0.055], { e1: 0.45, e2: 0.5, col: PLATE, mat: SATIN, nu: 12, nv: 8 });
    else along(M, j.A, j.K, j.lat, 0.42, [0.068, 0.15, 0.085], { e1: 0.5, e2: 0.55, col: PLATE, mat: SATIN, nu: 14, nv: 8, fwd: 0.01 });
    blob(M, j.K, [0.036, 0.036, 0.036], { col: GUN, mat: METAL, nu: 10, nv: 6 });
    M.bone = n + 1;
    tube(M, [j.K, j.W], [0.037, 0.03], { ring: 9, seg: 1, col: GUN, mat: METAL });
    along(M, j.K, j.W, j.lat, 0.45, [0.03, 0.1, 0.022], { e1: 0.4, e2: 0.5, col: PLATE, mat: SATIN, nu: 10, nv: 6, fwd: L.front ? 0.018 : -0.018 });
    if (!L.front) tube(M, [add(j.K, [sd * 0.02, 0, -0.03]), add(j.W, [sd * 0.02, 0.03, -0.025])], [0.009, 0.008], { ring: 5, seg: 1, col: STEEL, mat: METAL });
    M.bone = n + 2;
    blob(M, j.W, [0.031, 0.031, 0.031], { col: L.front ? PLATE : GUN, mat: SATIN, nu: 10, nv: 6 });
    tube(M, [j.W, add(j.F, [0, 0.028, 0])], [0.029, 0.025], { ring: 8, seg: 1, col: GUN, mat: METAL });
    blob(M, add(j.F, [0, 0.026, 0.022]), [0.043, 0.027, 0.056], { e1: 0.5, e2: 0.6, col: DARK, mat: SATIN, nu: 12, nv: 6 });
    for (let i = -1; i <= 1; i++) spike(M, add(j.F, [i * 0.022, 0.03, 0.06]), add(j.F, [i * 0.026, 0.004, 0.102]), 0.007, { col: STEEL, mat: METAL, ring: 4 });
  }
  M.bone = -1;
  return M;
}

/**
 * The K9 into M. o.bind: the standing model with each piece tagged by its bone (M.B), for the street to pose on the
 * GPU. Otherwise posed here: o.params, or o.clip at o.x (its phase, as K9_CLIPS says; seconds by default) with o.alert.
 * With no o at all it stands menacing, t seconds in (a card, the bestiary's still).
 */
export function buildK9(M, t = 0, o = {}) {
  const v0 = M.P.length / 3, h0 = M.halos.length, l0 = M.lights.length;
  bindModel(M);
  if (o.bind) return M;
  const clip = o.clip || 'menace';
  const P = o.params || k9Params(clip, o.x ?? t, { t, alert: o.alert ?? clip !== 'idle', seed: 0 });
  const mats = solveK9(P), mat = (b) => mats.subarray(b * 16, b * 16 + 16);
  const S = (m) => Math.hypot(m[0], m[1], m[2]);
  for (let i = v0; i < M.P.length / 3; i++) {
    const b = M.B[i];
    if (b < 0) continue;
    const m = mat(b), k = i * 3;
    const p = ap(m, [M.P[k], M.P[k + 1], M.P[k + 2]]), nn = apN(m, [M.N[k], M.N[k + 1], M.N[k + 2]]);
    const s = S(m), nl = Math.hypot(M.N[k], M.N[k + 1], M.N[k + 2]);
    M.P[k] = p[0]; M.P[k + 1] = p[1]; M.P[k + 2] = p[2];
    // a hidden piece (a light that's off, an arc that isn't) shrinks to its centre; its normal keeps its length
    const nk = s > 1e-6 ? nl / (vlen(nn) || 1) : 1;
    M.N[k] = s > 1e-6 ? nn[0] * nk : M.N[k]; M.N[k + 1] = s > 1e-6 ? nn[1] * nk : M.N[k + 1]; M.N[k + 2] = s > 1e-6 ? nn[2] * nk : M.N[k + 2];
    M.B[i] = -1;
  }
  for (let i = h0; i < M.halos.length; i++) {
    const h = M.halos[i];
    if (h.bone < 0) continue;
    const m = mat(h.bone), s = S(m);
    M.halos[i] = { ...h, p: ap(m, h.p), r: Array.isArray(h.r) ? h.r.map((v) => v * s) : h.r * s, k: s > 1e-6 ? h.k : 0, axes: h.axes ? h.axes.map((a) => norm(apN(m, a))) : null, bone: -1 };
  }
  for (let i = l0; i < M.lights.length; i++) {
    const l = M.lights[i];
    if (l.bone < 0) continue;
    const m = mat(l.bone), s = S(m);
    M.lights[i] = { ...l, p: ap(m, l.p), c: mul(l.c, s), bone: -1 };
  }
  // what came out with no light in it leaves none behind
  M.halos = M.halos.filter((h, i) => i < h0 || h.k > 0);
  return M;
}
