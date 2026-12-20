// The Corvane Swift: the second hover bike (docs/proposals/hover-bikes.md).
//
//   node scripts/shapes/concepts/swift.mjs
//   then: npm run vehicles:bake
//
// ⚠ THIS OVERWRITES content/vehicle_models/mesh_swift.json. Edit this file, not the mesh. To trace it against
// its reference, pick the reference on the Modelshop's Reference page and the vehicle swift. Its seat and
// rider are client/shared/hover-bikes.js and interior-swift.js: change BARS, PEGS or the saddle here,
// change them there.
//
// A sport bike from the firm that makes the Merlin: a full fairing and a smoked screen, a tank, a
// stepped seat and a tail cowl kicked up to a point, all in race red with a white and blue slash. In
// place of the front wheel the fork drops into the hub of one repulsor ring, with a swept fin either
// side; in place of the back wheel a thruster pack on the swingarm, a pod each side with two nozzles
// stacked, blue coil bands and an X of four fins. A lift pad under the belly takes the middle. The can
// is slash-cut, on the left.
//
// Traced off the reference's side, top and front views (tools/mesh-gen/out/<REF>), placed at 0.97
// model units nose to tail with its lowest point on h -0.21: 2.7 m at the hover cars' scale (2.78 m a
// unit). Hunyuan read the front as two rings either side of the fork; the picture is one ring with
// the fork in its hub, and this follows the picture (one ring, chosen 2026-12-12). So the ghost on
// the Reference page won't match at the front, and that's not a fault to fix.
//
// Frame: f fore, g right, h up.
import { FINE, COARSE, poly, faceOut, boxAt, discAt, emblem, tube, R, cylZ, chamferBox, riderArms, finishBike } from './hoverbike-lib.mjs';
import { group, SMOKED } from './hovercar-lib.mjs';
import { loft, skin, stationAt, secPt } from '../fw-meshes/lib.mjs';

const REF = 'Gemini_Generated_Image_may321may321may3';
const LENGTH_M = 2.7;
const DEG = Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// A face's shade from its outward normal: lit from above and a little ahead.
const lit = (n) => Math.max(0.22, Math.min(1, 0.56 + 0.34 * n[2] + 0.1 * n[0]));
const SIDES = [1, -1];
const sideName = (s) => (s > 0 ? 'right' : 'left');

// ── Shape helpers this bike needs beyond the lib ──────────────────────────────────
// A cylinder lying along f at (g, h), from f0 to f1, optionally capped.
function cylF([g, h], r, f0, f1, n = 12, { fore = false, aft = false, ...extra } = {}) {
  const P = (k, f) => { const a = k / n * Math.PI * 2; return [f, g + Math.cos(a) * r, h + Math.sin(a) * r]; };
  const faces = [];
  for (let k = 0; k < n; k++) {
    const a = (k + 0.5) / n * Math.PI * 2, out = [0, Math.cos(a), Math.sin(a)];
    faces.push(faceOut([P(k, f0), P(k + 1, f0), P(k + 1, f1), P(k, f1)], out, { sh: lit(out), ...extra }));
  }
  if (fore) faces.push(discAt([Math.max(f0, f1), g, h], r, [1, 0, 0], n, { sh: 0.7, ...extra }));
  if (aft) faces.push(discAt([Math.min(f0, f1), g, h], r, [-1, 0, 0], n, { sh: 0.45, ...extra }));
  return faces;
}
// A flat ring across f (a nozzle's lip), facing `dir` (+1 fore, -1 aft).
function annulusF(f, [g, h], r0, r1, dir, n = 12, extra = {}) {
  const P = (k, r) => { const a = k / n * Math.PI * 2; return [f, g + Math.cos(a) * r, h + Math.sin(a) * r]; };
  return Array.from({ length: n }, (_, k) => faceOut([P(k, r0), P(k + 1, r0), P(k + 1, r1), P(k, r1)], [dir, 0, 0], { sh: dir > 0 ? 0.7 : 0.5, ...extra }));
}
// A hoop round f at (g, h): a rib, a coil band.
const hoopF = (name, f, [g, h], r, tr, paint, n = 14) =>
  tube(name, Array.from({ length: n + 1 }, (_, k) => { const a = k / n * Math.PI * 2; return [f, g + Math.cos(a) * r, h + Math.sin(a) * r]; }), tr, { role: 'nacelle', paint, sh: 0.75, sides: 5, ...FINE });
// A thin slab through four coplanar corners (a fin, a hanger plate): both skins and its four edges.
function slab(pts, th, extra = {}) {
  let n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; n = add(n, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]); }
  n = unit(n);
  const up = pts.map((p) => add(p, mul(n, th / 2))), dn = pts.map((p) => add(p, mul(n, -th / 2)));
  const mid = mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);
  const faces = [faceOut(up, n, { sh: lit(n), ...extra }), faceOut(dn, mul(n, -1), { sh: lit(mul(n, -1)), ...extra })];
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length, e = unit(sub(mul(add(pts[i], pts[j]), 0.5), mid));
    faces.push(faceOut([up[i], up[j], dn[j], dn[i]], e, { sh: lit(e) * 0.9, ...extra }));
  }
  return { faces, n, up };
}
// A straight can from a to b, n-sided, its end at b cut on a slant (`slant` along the axis per unit
// of the ring's upward reach), the last `tip` of it a different paint, capped both ends.
function slashCan(a, b, r, { n = 8, slant = 0.9, tip = 0.22, body = 'can', end = 'cantip' } = {}) {
  const d = unit(sub(b, a)), u = unit(cross(d, [0, 1, 0])), v = cross(d, u);
  const upU = Math.sign(u[2]) || 1;   // u points up or down; the slant follows whichever is up
  const ring = (c, cut) => Array.from({ length: n }, (_, k) => {
    const t = (k + 0.5) / n * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
    return add(add(c, add(mul(u, cs * r), mul(v, sn * r))), mul(d, cut ? -slant * r * cs * upU : 0));
  });
  const A = ring(a, false), M = ring(add(a, mul(sub(b, a), 1 - tip)), false), B = ring(b, true);
  const faces = [];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n, t = (k + 1) / n * Math.PI * 2, o = unit(add(mul(u, Math.cos(t)), mul(v, Math.sin(t))));
    faces.push(faceOut([A[k], A[j], M[j], M[k]], o, { paint: body, sh: lit(o) }));
    faces.push(faceOut([M[k], M[j], B[j], B[k]], o, { paint: end, sh: lit(o) * 0.9 }));
  }
  faces.push(faceOut(A.slice(), mul(d, -1), { paint: end, sh: 0.5 }));
  // The slanted end and the outlet in it, a hair proud.
  const endN = unit(add(d, mul(u, slant * upU * 0.9)));
  faces.push(faceOut(B.slice(), endN, { paint: end, sh: 0.55 }));
  const cB = mul(B.reduce(add, [0, 0, 0]), 1 / n);
  faces.push(faceOut(B.map((p) => add(add(cB, mul(sub(p, cB), 0.55)), mul(endN, 0.0012))), endN, { paint: 'dark', sh: 0.15 }));
  return faces;
}
// A maker's emblem laid on a side of the bike, facing +g (s = 1) or -g, read the right way round.
const sideEmblem = (maker, [f, g, h], sz, s, paints) => emblem(maker, [0, 0, 0], 1, paints).map((fc) => ({
  ...fc, p: fc.p.map(([, x, y]) => [f - s * x * sz, g + s * (fc.paint === paints.mark ? 0.0008 : 0), h + y * sz]),
})).map((fc) => faceOut(fc.p, [0, s, 0], { paint: fc.paint, sh: 0.95 }));

// ── The bars (the rider's arms are built off these; riderArms' fist lands at f 0.176, g 0.12, h 0.179) ──
// For hover-bikes.js when it's registered: grips { f: 0.176, g: 0.12, h: 0.179 }.
const BARS = { f: 0.2096, h: 0.13, rise: 0.038, half: 0.1132, back: 0.03 };
// The rearsets, where the rider's feet go; hover-bikes.js `pegs` when registered.
const PEGS = { f: -0.13, g: 0.125, h: -0.035 };
// The saddle: hover-bikes.js `rider` { f: -0.12, top: 0.126 }.

const metal = (name, pts, r = 0.006, paint = 'metal', sides = 6) => tube(name, pts, r, { role: 'nacelle', paint, sh: 0.8, sides, ...FINE });

// ── The fairing: a narrow nose that carries the lamps and the screen, and the side panels ──
// Two pieces, as a sport fairing is: the upper (the nose) ends ahead of the triple clamp, so the
// clamp and the bars are in the open behind it; the side panels start behind the fork, so the fork
// shows between them on its way down to the ring. Their open fronts are the radiator.
const st = (f, top, bot, rg, boxy) => ({ f, rg, cz: (top + bot) / 2, rvT: (top - bot) / 2, rvB: (top - bot) / 2, boxy });
const FAIR = [
  st(0.397, 0.094, 0.07, 0.01, 0.2),
  st(0.382, 0.118, 0.054, 0.028, 0.25),
  st(0.362, 0.143, 0.036, 0.046, 0.3),
  st(0.332, 0.164, 0.016, 0.06, 0.45),
  st(0.292, 0.177, -0.004, 0.072, 0.6),
  st(0.245, 0.182, -0.02, 0.08, 0.65),
];
// The side panels: flat flanks, a crown that tapers in under the tank, the belly squared off. Their
// leading edge rakes down and back from under the nose, so the sections grow downward station by station.
const SIDE_EXP = [0.5, 1.3, 0.7];
const SIDEP = { exp: SIDE_EXP, sts: [
  st(0.285, 0.105, 0.03, 0.05, 0),
  st(0.262, 0.14, -0.05, 0.08, 0),
  st(0.235, 0.158, -0.11, 0.094, 0),
  st(0.195, 0.162, -0.14, 0.098, 0),
  st(0.14, 0.158, -0.148, 0.098, 0),
  st(0.09, 0.14, -0.15, 0.094, 0),
  st(0.055, 0.112, -0.142, 0.086, 0),
] };
const fairing = [
  loft('upper fairing', 24, FAIR, { paint: 'hull', shade: { base: 0.56, amp: 0.4 }, capFore: { kind: 'flat', sh: 0.8 }, capAft: { kind: 'flat', sh: 0.35, paint: 'dark' } }),
  { ...loft('side fairing', 24, SIDEP.sts, { paint: 'hull', shade: { base: 0.56, amp: 0.4 }, capFore: { kind: 'flat', sh: 0.25, paint: 'duct' }, capAft: { kind: 'flat', sh: 0.4 } }),
    stations: SIDEP.sts.map(({ boxy, ...s }) => ({ f: R(s.f), rg: R(s.rg), rvT: R(s.rvT), rvB: R(s.rvB), cz: R(s.cz) })), exp: SIDE_EXP },
];
// A point on a loft's skin at f and angle a (0 = right flank, 90 = crown), `o` proud of it. A station
// list uses the boxy super-ellipse (fw-meshes skin); { exp, sts } uses the loft's own exponents, the
// same sums as emitLoft's, so what's laid on it sits on it.
function onSkin(L, f, a, o = 0) {
  if (Array.isArray(L)) return skin(L, f, a, o);
  const s = stationAt(L.sts, f), [eg, et, eb] = L.exp, cs = Math.cos(a), sn = Math.sin(a);
  return [f, Math.sign(cs) * Math.pow(Math.abs(cs), eg) * (s.rg + o), s.cz + (sn >= 0 ? Math.pow(sn, et) * (s.rvT + o) : -Math.pow(-sn, eb) * (s.rvB + o))];
}
const centreOf = (L, f) => stationAt(Array.isArray(L) ? L : L.sts, f).cz;
// A band of skin a hair proud of a loft, between angles that can change along f: a stripe, a lamp.
function skinStrip(L, fs, aLo, aHi, extra, o = 0.0016) {
  const A = (fn, f) => (typeof fn === 'function' ? fn(f) : fn) * DEG;
  const out = [];
  for (let i = 0; i < fs.length - 1; i++) {
    const f0 = fs[i], f1 = fs[i + 1];
    out.push({ p: [onSkin(L, f1, A(aLo, f1), o), onSkin(L, f0, A(aLo, f0), o), onSkin(L, f0, A(aHi, f0), o), onSkin(L, f1, A(aHi, f1), o)], ...extra });
  }
  // Wind each piece outward: its middle's direction off the section centre.
  return out.map((q) => {
    const c = mul(q.p.reduce(add, [0, 0, 0]), 0.25);
    return faceOut(q.p, unit([0.15, c[1], c[2] - centreOf(L, c[0])]), { ...q, sh: q.sh ?? 0.9 });
  });
}
const fsOf = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
// Both sides of a strip given by its right-hand angles (the left mirrors them).
const both = (ST, fs, lo, hi, extra) => [
  ...skinStrip(ST, fs, lo, hi, extra),
  ...skinStrip(ST, fs, typeof hi === 'function' ? (f) => 180 - hi(f) : 180 - hi, typeof lo === 'function' ? (f) => 180 - lo(f) : 180 - lo, extra),
];

// The face: twin slit lamps either side of a dark ram-air mouth, the badge over it.
const face = [
  poly('headlamps', both(FAIR, [0.386, 0.372, 0.356, 0.34], (f) => 2 + (0.386 - f) * 120, (f) => 14 + (0.386 - f) * 260, { paint: 'led', sh: 1 }), FINE),
  poly('headlamp surrounds', both(FAIR, [0.388, 0.372, 0.356, 0.338], (f) => -2 + (0.388 - f) * 120, (f) => 2 + (0.388 - f) * 120, { paint: 'dark', sh: 0.4 }), FINE),
  poly('ram-air mouth', skinStrip(FAIR, [0.391, 0.378, 0.364], -125, -55, { paint: 'dark', sh: 0.15 }), FINE),
  poly('nose badge', emblem('corvane', [0.3935, 0, 0.088], 0.011, { field: 'dark', mark: 'trim' }), FINE),
];
// The livery: a blue slash with a white edge rising along each side of the fairing toward the tank,
// and a white wedge low on the side panel.
const slashA = (f) => lerp(18, 44, (0.25 - f) / 0.17);
const livery = [
  poly('nose slash (blue)', both(FAIR, fsOf(0.35, 0.245, 3), 22, 36, { paint: 'stripe', sh: 0.85 }), FINE),
  poly('nose slash (white)', both(FAIR, fsOf(0.35, 0.245, 3), 15, 22, { paint: 'white', sh: 0.95 }), FINE),
  poly('fairing slash (blue)', both(SIDEP, fsOf(0.25, 0.08, 5), slashA, (f) => slashA(f) + 14, { paint: 'stripe', sh: 0.85 }), FINE),
  poly('fairing slash (white)', both(SIDEP, fsOf(0.25, 0.08, 5), (f) => slashA(f) - 7, slashA, { paint: 'white', sh: 0.95 }), FINE),
  poly('side wedge (white)', both(SIDEP, fsOf(0.24, 0.15, 3), (f) => -26 + (0.24 - f) * 50, (f) => -20 + (0.24 - f) * 110, { paint: 'white', sh: 0.9 }), FINE),
  ...SIDES.map((s) => poly('fairing badge (' + sideName(s) + ')', sideEmblem('corvane', [0.17, s * (onSkin(SIDEP, 0.17, 0)[1] + 0.0018), 0.006], 0.02, s, { field: 'white', mark: 'stripe' }), FINE)),
];

// ── The screen: smoked, wrapped round the nose, raked back toward the bars ───────────
// Its foot is on the fairing's own skin, so the corners sit down on it; its head bows forward.
const SCR = { fFoot: 0.348, top: [0.285, 0.242], halfTop: 0.048, aFoot: 58 };
const scrFoot = (u) => skin(FAIR, SCR.fFoot, (90 - u * SCR.aFoot) * DEG, 0.002);
const scrTop = (u) => [SCR.top[0] + 0.006 * (1 - u * u), u * SCR.halfTop, SCR.top[1] + 0.008 * (1 - u * u)];
const scrAt = (u, v) => { const a = scrFoot(u), b = scrTop(u), bow = 0.01 * Math.sin(v * Math.PI) * (1 - 0.6 * u * u); return [lerp(a[0], b[0], v) + bow, lerp(a[1], b[1], v), lerp(a[2], b[2], v) + bow * 0.5]; };
const SU = [-1, -0.5, 0, 0.5, 1], SV = [0, 0.35, 0.7, 1];
const screenFaces = [];
for (let i = 0; i < SU.length - 1; i++) for (let j = 0; j < SV.length - 1; j++) {
  const q = [scrAt(SU[i], SV[j]), scrAt(SU[i + 1], SV[j]), scrAt(SU[i + 1], SV[j + 1]), scrAt(SU[i], SV[j + 1])];
  const um = (SU[i] + SU[i + 1]) / 2, out = unit([0.75, um * 0.5, 0.6]);
  screenFaces.push(faceOut(q, out, { role: 'glass', tint: SMOKED, sh: 0.9 }));
  // The inside, for the rider looking out through it.
  screenFaces.push(faceOut(q.map((p) => add(p, [-0.0015, 0, -0.001])), mul(out, -1), { role: 'glass', tint: SMOKED, sh: 0.6 }));
}
const screen = [
  poly('screen', screenFaces),
  metal('screen edge', SU.map((u) => scrAt(u, 1)).map((p) => add(p, [0.001, 0, 0.002])), 0.0028, 'dark', 4),
  // The instrument pod under it, and its display facing the rider: tall enough for its readings to read from
  // the seat (interior-swift.js draws them on this face; cockpit-lettering.md rule 4).
  poly('dash pod', [...chamferBox([0.252, 0, 0.195], [0.04, 0.085, 0.05], 0.008, { paint: 'dark' }),
    faceOut([[0.2305, -0.034, 0.175], [0.2305, 0.034, 0.175], [0.2395, 0.034, 0.215], [0.2395, -0.034, 0.215]], [-0.9, 0, 0.4], { paint: 'lcd', sh: 1 })], FINE),
];

// ── The tank: proud of the fairing, its knee cut-outs narrowing toward the seat ──────
const TANK = [
  st(0.18, 0.182, 0.08, 0.056, 0.5),
  st(0.15, 0.198, 0.066, 0.078, 0.55),
  st(0.08, 0.207, 0.058, 0.088, 0.6),
  st(0.02, 0.2, 0.058, 0.084, 0.6),
  st(-0.02, 0.178, 0.062, 0.072, 0.6),
  st(-0.048, 0.148, 0.066, 0.06, 0.55),
];
const tank = [
  loft('tank', 24, TANK, { paint: 'hull', shade: { base: 0.6, amp: 0.4 }, capFore: { kind: 'flat', sh: 0.6 }, capAft: { kind: 'flat', sh: 0.4 } }),
  poly('tank cap', [discAt([0.13, 0, 0.2025], 0.022, [0.25, 0, 1], 12, { paint: 'metal', sh: 0.9 }), discAt([0.1305, 0, 0.2042], 0.012, [0.25, 0, 1], 10, { paint: 'dark', sh: 0.45 })], FINE),
  poly('tank slash (blue)', both(TANK, fsOf(0.1, -0.03, 4), (f) => lerp(-8, 4, (0.1 - f) / 0.13), (f) => lerp(6, 14, (0.1 - f) / 0.13), { paint: 'stripe', sh: 0.85 }), FINE),
  ...SIDES.map((s) => poly('tank badge (' + sideName(s) + ')', sideEmblem('corvane', [0.09, s * (secPt(stationAt(TANK, 0.09), 22 * DEG)[1] + 0.0016), 0.165], 0.016, s, { field: 'hull', mark: 'white' }), FINE)),
];

// ── The seat, the step to the pillion pad, the tail cowl kicked up to a point ────────
const SEAT = [
  st(0.0, 0.15, 0.07, 0.052, 0.6),
  st(-0.05, 0.136, 0.07, 0.062, 0.65),
  st(-0.1, 0.126, 0.07, 0.066, 0.7),
  st(-0.16, 0.127, 0.072, 0.064, 0.7),
  st(-0.212, 0.134, 0.08, 0.058, 0.7),
];
const PILLION = [
  st(-0.214, 0.166, 0.128, 0.048, 0.65),
  st(-0.25, 0.173, 0.134, 0.052, 0.7),
  st(-0.31, 0.179, 0.148, 0.046, 0.7),
  st(-0.336, 0.179, 0.158, 0.034, 0.6),
];
const TAIL = [
  st(-0.12, 0.08, 0.03, 0.07, 0.5),
  st(-0.2, 0.136, 0.044, 0.073, 0.55),
  st(-0.245, 0.156, 0.058, 0.068, 0.55),
  st(-0.3, 0.166, 0.084, 0.06, 0.55),
  st(-0.36, 0.18, 0.114, 0.05, 0.5),
  st(-0.41, 0.187, 0.148, 0.032, 0.45),
];
const tailSlashA = (f) => lerp(-28, 6, (-0.2 - f) / 0.2);
const rear = [
  loft('seat', 20, SEAT, { paint: 'seat', shade: { base: 0.5, amp: 0.34 }, capFore: { kind: 'flat', sh: 0.4 }, capAft: { kind: 'flat', sh: 0.45 } }),
  loft('pillion pad', 16, PILLION, { paint: 'seat', shade: { base: 0.5, amp: 0.34 }, capFore: { kind: 'flat', sh: 0.55 }, capAft: { kind: 'flat', sh: 0.4 } }),
  loft('tail cowl', 20, TAIL, { paint: 'hull', shade: { base: 0.56, amp: 0.4 }, capFore: { kind: 'flat', sh: 0.4 }, capAft: { kind: 'apex', at: [-0.455, 0, 0.181], sh: 0.6 } }),
  poly('tail slash (blue)', both(TAIL, fsOf(-0.2, -0.4, 5), tailSlashA, (f) => tailSlashA(f) + 16, { paint: 'stripe', sh: 0.85 }), FINE),
  poly('tail slash (white)', both(TAIL, fsOf(-0.2, -0.4, 5), (f) => tailSlashA(f) - 8, tailSlashA, { paint: 'white', sh: 0.95 }), FINE),
  // The tail light: a thin red bar under the kicked-up tip, facing aft.
  poly('tail light', [faceOut([[-0.416, -0.026, 0.146], [-0.416, 0.026, 0.146], [-0.424, 0.02, 0.158], [-0.424, -0.02, 0.158]], [-0.8, 0, -0.6], { paint: 'taillight', sh: 1 })]),
  // The tail tidy: a dark blade down from under the cowl, the plate on its back.
  poly('tail tidy', slab([[-0.27, 0, 0.07], [-0.33, 0, 0.098], [-0.36, 0, 0.04], [-0.31, 0, 0.03]].map(([f, , h]) => [f, 0, h]), 0.05, { paint: 'frame' }).faces),
  poly('plate', [faceOut([[-0.357, -0.03, 0.04], [-0.357, 0.03, 0.04], [-0.343, 0.03, 0.072], [-0.343, -0.03, 0.072]], [-0.9, 0, -0.4], { paint: 'plateface', sh: 0.85 })], FINE),
  // The black side panel under the seat front, between the tank and the swingarm.
  poly('side panel', chamferBox([-0.08, 0, 0.035], [0.15, 0.12, 0.07], 0.015, { paint: 'frame' })),
];

// ── The middle: the engine, the frame spars, the belly pan and the lift pad under it ──
const BELLY = [
  st(0.175, -0.085, -0.148, 0.05, 0.5),
  st(0.12, -0.07, -0.166, 0.074, 0.55),
  st(0.04, -0.07, -0.174, 0.08, 0.55),
  st(-0.05, -0.08, -0.174, 0.075, 0.55),
  st(-0.11, -0.1, -0.16, 0.052, 0.5),
];
const middle = [
  poly('engine', chamferBox([0.02, 0, -0.04], [0.2, 0.14, 0.18], 0.025, { paint: 'engine' })),
  poly('cylinder head', chamferBox([0.1, 0, 0.035], [0.1, 0.12, 0.07], 0.018, { paint: 'engine' })),
  // The round covers on each side of the crankcase: the alternator on the left, the clutch on the right.
  ...SIDES.map((s) => poly('crankcase cover (' + sideName(s) + ')', (() => {
    const c = [0.0, s * 0.071, -0.045], r = s < 0 ? 0.05 : 0.042, n = 16, faces = [];
    const P = (k, rr, gg) => { const a = k / n * Math.PI * 2; return [c[0] + Math.cos(a) * rr, gg, c[2] + Math.sin(a) * rr]; };
    for (let k = 0; k < n; k++) faces.push(faceOut([P(k, r, c[1]), P(k + 1, r, c[1]), P(k + 1, r * 0.92, c[1] + s * 0.012), P(k, r * 0.92, c[1] + s * 0.012)], unit([Math.cos((k + 0.5) / n * Math.PI * 2), s * 0.6, Math.sin((k + 0.5) / n * Math.PI * 2)]), { paint: 'engine', sh: 0.6 }));
    faces.push(discAt([c[0], c[1] + s * 0.012, c[2]], r * 0.92, [0, s, 0], n, { paint: 'engine', sh: 0.72 }));
    faces.push(discAt([c[0], c[1] + s * 0.0128, c[2]], r * 0.5, [0, s, 0], n, { paint: 'metal', sh: 0.85 }));
    return faces;
  })(), FINE)),
  // The twin spars from the steering head back and down to the swingarm pivot.
  ...SIDES.map((s) => tube('frame spar', [[0.2, s * 0.05, 0.15], [0.12, s * 0.074, 0.1], [0.02, s * 0.078, 0.045], [-0.06, s * 0.076, -0.02]], 0.011, { role: 'nacelle', paint: 'frame', sh: 0.6, sides: 6 })),
  ...SIDES.map((s) => tube('subframe', [[-0.03, s * 0.06, 0.06], [-0.2, s * 0.05, 0.08], [-0.32, s * 0.04, 0.11]], 0.007, { role: 'nacelle', paint: 'frame', sh: 0.6, sides: 5, ...FINE })),
  loft('belly pan', 20, BELLY, { paint: 'hull', shade: { base: 0.5, amp: 0.36 }, capFore: { kind: 'flat', sh: 0.6 }, capAft: { kind: 'flat', sh: 0.35 } }),
  poly('belly vents', SIDES.flatMap((s) => [0.09, 0.065, 0.04].map((f) => faceOut([[f, s * 0.0815, -0.105], [f - 0.016, s * 0.0815, -0.105], [f - 0.02, s * 0.0805, -0.125], [f - 0.004, s * 0.0805, -0.125]], [0, s, 0], { paint: 'dark', sh: 0.2 }))), FINE),
  // The lift pad: an angular red pod under the belly with two discs lit blue under it.
  poly('lift pad', chamferBox([0.0, 0, -0.184], [0.22, 0.11, 0.028], 0.01, { paint: 'hull' })),
  poly('lift pad plate', [faceOut([[0.1, -0.048, -0.1985], [0.1, 0.048, -0.1985], [-0.1, 0.048, -0.1985], [-0.1, -0.048, -0.1985]], [0, 0, -1], { paint: 'dark', sh: 0.2 })]),
  poly('lift discs', [0.05, -0.05].flatMap((f) => [discAt([f, 0, -0.1995], 0.036, [0, 0, -1], 14, { paint: 'glow', sh: 1 }), discAt([f, 0, -0.2], 0.012, [0, 0, -1], 10, { paint: 'dark', sh: 0.4 })])),
  poly('lift pad lights', SIDES.map((s) => faceOut([[0.09, s * 0.0555, -0.178], [-0.09, s * 0.0555, -0.178], [-0.09, s * 0.0555, -0.188], [0.09, s * 0.0555, -0.188]], [0, s, 0], { paint: 'redlight', sh: 1 })), FINE),
];

// ── The exhaust: a header under the belly to a slash-cut can high on the left ─────────
const CAN = { a: [-0.15, -0.17, -0.11], b: [-0.355, -0.17, -0.024], r: 0.026 };
const exhaust = [
  // Inside the belly pan from the head to the pan's tail, then out to the can.
  tube('header', [[0.11, -0.03, -0.1], [0.08, -0.045, -0.14], [-0.07, -0.05, -0.14], [-0.12, -0.11, -0.124], [-0.158, -0.165, -0.108]], 0.012, { role: 'nacelle', paint: 'pipe', sh: 0.6, sides: 8 }),
  poly('can', slashCan(CAN.a, CAN.b, CAN.r, { n: 10, slant: 0.9, tip: 0.2 })),
  // The hanger up to the subframe, and its clamp round the can.
  metal('can hanger', [[-0.285, -0.152, -0.046], [-0.29, -0.11, 0.02], [-0.3, -0.05, 0.1]], 0.005, 'alloy'),
  metal('can clamp', (() => {
    const d = unit(sub(CAN.b, CAN.a)), u = unit(cross(d, [0, 1, 0])), v = cross(d, u), c = add(CAN.a, mul(sub(CAN.b, CAN.a), 0.62)), r = CAN.r + 0.003;
    return Array.from({ length: 11 }, (_, k) => { const t = k / 10 * Math.PI * 2; return add(c, add(mul(u, Math.cos(t) * r), mul(v, Math.sin(t) * r))); });
  })(), 0.0035, 'alloy', 5),
];

// ── The front: the fork, its clamps, the clip-ons, and the repulsor ring it drops into ──
const RING = { f: 0.335, rIn: 0.098, rOut: 0.142, hB: -0.195, hT: -0.13, bev: 0.012, n: 24 };
const forkTop = (s) => [0.21, s * 0.042, 0.165], forkFoot = (s) => [0.325, s * 0.04, -0.1];
const forkAt = (s, t) => add(forkTop(s), mul(sub(forkFoot(s), forkTop(s)), t));
const fork = [
  ...SIDES.flatMap((s) => [
    tube('fork tube', [forkAt(s, -0.03), forkAt(s, 0.58)], 0.016, { role: 'nacelle', paint: 'gold', sh: 0.8, sides: 10 }),
    tube('fork slider', [forkAt(s, 0.58), forkAt(s, 0.94)], 0.012, { role: 'nacelle', paint: 'chrome', sh: 0.9, sides: 10 }),
    tube('fork seal', [forkAt(s, 0.56), forkAt(s, 0.6)], 0.018, { role: 'nacelle', paint: 'dark', sh: 0.4, sides: 10, ...FINE }),
    poly('fork foot', chamferBox(forkAt(s, 0.97), [0.04, 0.03, 0.035], 0.008, { paint: 'dark' })),
  ]),
  poly('top clamp', chamferBox(add(forkAt(1, 0), [0, -0.042, 0.004]), [0.05, 0.12, 0.014], 0.005, { paint: 'alloy' })),
  poly('bottom clamp', chamferBox(add(forkAt(1, 0.2), [0, -0.042, 0]), [0.045, 0.115, 0.016], 0.005, { paint: 'alloy' })),
  // The clip-ons: a short bar off each fork leg under the top clamp, out and down to the grip.
  ...SIDES.flatMap((s) => [
    metal('clip-on', [add(forkAt(s, 0.05), [0, s * 0.014, 0]), [0.188, s * 0.094, 0.175]], 0.0075, 'dark'),
    tube('grip', [[0.188, s * 0.094, 0.175], [0.166, s * 0.146, 0.181]], 0.011, { role: 'nacelle', paint: 'rubber', sh: 0.5, sides: 8 }),
    poly('bar end', [discAt([0.165, s * 0.149, 0.181], 0.012, unit([-0.4, s, 0.1]), 10, { paint: 'alloy', sh: 0.9 })], FINE),
    metal('lever', [[0.192, s * 0.1, 0.18], [0.2, s * 0.13, 0.182], [0.186, s * 0.155, 0.184]], 0.004, 'alloy', 5),
    poly('switch block', chamferBox([0.188, s * 0.09, 0.181], [0.022, 0.016, 0.02], 0.004, { paint: 'dark' }), FINE),
  ]),
  // The blue lift cables from each fork leg into the hub.
  ...SIDES.flatMap((s) => [0, 1].map((i) => tube('lift cable', [add(forkAt(s, 0.62), [0.01, s * (0.008 + i * 0.008), -0.01 * i]), add(forkAt(s, 0.8), [0.03, s * (0.02 + i * 0.012), 0]), [RING.f + 0.01 * i, s * (0.024 + i * 0.008), -0.112]], 0.0048, { role: 'nacelle', paint: 'coil', sh: 0.85, sides: 6, ...FINE }))),
];
// The ring: an armoured band with chamfered edges, dark inside, a blue-lit annulus underneath.
function ringBand() {
  const { f: cf, rIn, rOut, hB, hT, bev, n } = RING, faces = [];
  const P = (r, a, h) => [cf + Math.cos(a) * r, Math.sin(a) * r, h];
  for (let i = 0; i < n; i++) {
    const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, am = (a0 + a1) / 2, c = Math.cos(am), s = Math.sin(am);
    const alt = i % 2 ? 0.94 : 1;   // the panels alternate a shade, which reads as plate joints
    faces.push(faceOut([P(rOut, a0, hB + bev), P(rOut, a1, hB + bev), P(rOut, a1, hT - bev), P(rOut, a0, hT - bev)], [c, s, 0], { paint: 'hull', sh: (0.6 + 0.3 * Math.max(0, c * 0.5 + s * 0.3)) * alt }));
    faces.push(faceOut([P(rOut, a0, hT - bev), P(rOut, a1, hT - bev), P(rOut - bev, a1, hT), P(rOut - bev, a0, hT)], [c * 0.7, s * 0.7, 0.7], { paint: 'hull', sh: 0.88 * alt }));
    faces.push(faceOut([P(rOut, a0, hB + bev), P(rOut, a1, hB + bev), P(rOut - bev, a1, hB), P(rOut - bev, a0, hB)], [c * 0.7, s * 0.7, -0.7], { paint: 'dark', sh: 0.3 }));
    faces.push(faceOut([P(rOut - bev, a0, hT), P(rOut - bev, a1, hT), P(rIn, a1, hT), P(rIn, a0, hT)], [0, 0, 1], { paint: 'hull', sh: 0.95 * alt }));
    faces.push(faceOut([P(rOut - bev, a0, hB), P(rOut - bev, a1, hB), P(rIn, a1, hB), P(rIn, a0, hB)], [0, 0, -1], { paint: 'dark', sh: 0.25 }));
    faces.push(faceOut([P(rIn, a0, hB), P(rIn, a1, hB), P(rIn, a1, hT), P(rIn, a0, hT)], [-c, -s, 0], { paint: 'duct', sh: 0.32 }));
    // The lift annulus, lit from inside, a hair below the underside.
    faces.push(faceOut([P(rOut - bev - 0.006, a0, hB - 0.0015), P(rOut - bev - 0.006, a1, hB - 0.0015), P(rIn + 0.006, a1, hB - 0.0015), P(rIn + 0.006, a0, hB - 0.0015)], [0, 0, -1], { paint: 'glow', sh: 1 }));
  }
  return faces;
}
// Something on the ring's outer wall between two angles (degrees from +f toward +g) and heights.
function onWall(a0, a1, h0, h1, extra, o = 0.0015) {
  const r = RING.rOut + o, P = (a, h) => [RING.f + Math.cos(a * DEG) * r, Math.sin(a * DEG) * r, h], am = (a0 + a1) / 2 * DEG;
  return faceOut([P(a0, h0), P(a1, h0), P(a1, h1), P(a0, h1)], [Math.cos(am), Math.sin(am), 0], extra);
}
const hubH = [-0.19, -0.112];
const ring = [
  poly('front ring', ringBand()),
  // The hub the fork drops into, its top lit red, and the spokes out to the ring.
  poly('ring hub', cylZ([RING.f, 0], 0.046, hubH[0], hubH[1], 16, { paint: 'hull', bottom: false })),
  poly('hub cap', [discAt([RING.f, 0, hubH[1] + 0.0012], 0.034, [0, 0, 1], 16, { paint: 'redlight', sh: 1 }), discAt([RING.f, 0, hubH[1] + 0.0022], 0.014, [0, 0, 1], 12, { paint: 'dark', sh: 0.5 })]),
  poly('hub glow', [discAt([RING.f, 0, hubH[0] - 0.0012], 0.04, [0, 0, -1], 16, { paint: 'glow', sh: 1 })]),
  ...[30, 90, 150, 210, 270, 330].map((a) => tube('ring spoke', [[RING.f + Math.cos(a * DEG) * 0.044, Math.sin(a * DEG) * 0.044, -0.152], [RING.f + Math.cos(a * DEG) * (RING.rIn + 0.004), Math.sin(a * DEG) * (RING.rIn + 0.004), -0.158]], 0.007, { role: 'nacelle', paint: 'dark', sh: 0.45, sides: 6 })),
  // Blue vent grilles on the outer wall at the rear quarters, slats across them, red lamps ahead of them.
  poly('ring vents', [1, -1].flatMap((s) => [
    onWall(s * 118, s * 152, -0.182, -0.146, { paint: 'coil', sh: 0.9 }),
    ...[-0.176, -0.168, -0.16, -0.152].map((h) => onWall(s * 116, s * 154, h, h + 0.0035, { paint: 'dark', sh: 0.3 }, 0.003)),
  ]), FINE),
  poly('ring lamps', [1, -1].flatMap((s) => [onWall(s * 70, s * 100, -0.17, -0.158, { paint: 'redlight', sh: 1 }), onWall(s * 160, s * 200 - (s > 0 ? 0 : 0), -0.17, -0.162, { paint: 'redlight', sh: 1 })]), FINE),
  poly('ring seams', Array.from({ length: 8 }, (_, k) => {
    const a = (k * 45 + 7.5) * DEG, P = (r) => [RING.f + Math.cos(a) * r, Math.sin(a) * r, RING.hT + 0.0012], t = [-Math.sin(a) * 0.002, Math.cos(a) * 0.002, 0];
    return faceOut([add(P(RING.rIn + 0.004), t), add(P(RING.rOut - 0.014), t), sub(P(RING.rOut - 0.014), t), sub(P(RING.rIn + 0.004), t)], [0, 0, 1], { paint: 'dark', sh: 0.3 });
  }), FINE),
];
// The fins off the ring: swept out and forward, a white and blue chevron on top.
const finPt = (a, r, h) => [RING.f + Math.cos(a * DEG) * r, Math.sin(a * DEG) * r, h];
const ringFins = SIDES.flatMap((s) => {
  const h = -0.162, F = [finPt(s * 32, 0.134, h), finPt(s * 54, 0.238, h - 0.006), finPt(s * 64, 0.226, h - 0.006), finPt(s * 86, 0.134, h)];
  const { faces } = slab(F, 0.012, { paint: 'hull' });
  const top = (a, r, dh = 0) => finPt(s * a, r, h + 0.0062 - 0.006 * (r - 0.134) / 0.1 + dh);
  return [
    poly('ring fin (' + sideName(s) + ')', faces),
    poly('ring fin chevron (' + sideName(s) + ')', [
      faceOut([top(44, 0.16), top(54, 0.205), top(60, 0.2), top(54, 0.16)], [0, 0, 1], { paint: 'white', sh: 1 }),
      faceOut([top(54, 0.16), top(60, 0.2), top(66, 0.196), top(66, 0.16)], [0, 0, 1], { paint: 'stripe', sh: 0.9 }),
    ], FINE),
  ];
});

// ── The tail pack: on the swingarm, a pod each side with two nozzles stacked, four fins ──
// Each barrel is a pod along f; its nozzle a ribbed dark collar with the throat lit red-hot.
const BARRELS = [
  { name: 'upper', g: 0.1, h: -0.035, r: 0.044, f: [-0.2, -0.24, -0.38, -0.4] },
  { name: 'lower', g: 0.098, h: -0.125, r: 0.037, f: [-0.22, -0.26, -0.385, -0.405] },
];
const NOZ = { f0: -0.398, f1: -0.458, throat: -0.432 };
function nozzle(name, g, h, r) {
  const rc = r + 0.004, ri = r - 0.008;
  return [
    poly(name + ' collar', [...cylF([g, h], rc, NOZ.f0, NOZ.f1, 16, { paint: 'nozzle' }), ...annulusF(NOZ.f1, [g, h], ri, rc, -1, 16, { paint: 'nozzle' }), ...annulusF(NOZ.f0, [g, h], r * 0.7, rc, 1, 16, { paint: 'nozzle' })]),
    ...[-0.408, -0.424, -0.44].map((f) => hoopF(name + ' rib', f, [g, h], rc + 0.002, 0.0038, 'nozzle', 16)),
    // The throat: the inside of the collar, lit, and the hot face at its back.
    poly(name + ' throat', [...cylF([g, h], ri, NOZ.f1, NOZ.throat, 16, { paint: 'jet' }).map((fc) => faceOut(fc.p, [0, -(fc.p[0][1] - g), -(fc.p[0][2] - h)], { paint: 'jet', sh: 0.8 })),
      discAt([NOZ.throat, g, h], ri, [-1, 0, 0], 16, { paint: 'jet', sh: 1 }),
      discAt([NOZ.throat - 0.002, g, h], ri * 0.4, [-1, 0, 0], 12, { paint: 'jetcore', sh: 1 })]),
    poly(name + ' glow ring', annulusF(NOZ.f1 - 0.0008, [g, h], ri, ri + 0.004, -1, 16, { paint: 'jetcore', sh: 1 }), FINE),
  ];
}
const pack = [
  // The housing between the pods, under the tail, and the swingarm carrying it.
  poly('pack housing', chamferBox([-0.3, 0, -0.08], [0.2, 0.13, 0.12], 0.02, { paint: 'hull' })),
  poly('pack spine', chamferBox([-0.31, 0, -0.012], [0.14, 0.06, 0.03], 0.01, { paint: 'frame' })),
  ...SIDES.map((s) => tube('swingarm', [[-0.06, s * 0.072, -0.03], [-0.16, s * 0.07, -0.05], [-0.23, s * 0.064, -0.07]], 0.015, { role: 'nacelle', paint: 'frame', sh: 0.6, sides: 6 })),
  tube('swingarm pivot', [[-0.06, -0.094, -0.03], [-0.06, 0.094, -0.03]], 0.013, { role: 'nacelle', paint: 'alloy', sh: 0.8, sides: 10, caps: 1, ...FINE }),
  ...SIDES.flatMap((s) => BARRELS.flatMap((B) => {
    const g = s * B.g, [f0, f1, f2, f3] = B.f, r = B.r;
    return [
      { kind: 'loft', name: B.name + ' barrel (' + sideName(s) + ')', sides: 14, section: 'ellipse', role: 'nacelle', paint: 'hull',
        stations: [{ f: f0, rg: R(r * 0.62), rv: R(r * 0.62), cz: B.h }, { f: f1, rg: r, rv: r, cz: B.h }, { f: f2, rg: r, rv: r, cz: B.h }, { f: f3, rg: R(r * 0.92), rv: R(r * 0.92), cz: B.h }]
          .map((q) => ({ ...q, rvT: q.rv, rvB: q.rv })),
        capFore: { kind: 'flat', sh: 0.55 }, capAft: { kind: 'flat', sh: 0.4 } },
      ...nozzle(B.name + ' nozzle (' + sideName(s) + ')', g, B.h, r),
      ...[-0.27, -0.285, -0.3, -0.315].map((f) => hoopF('coil band', f, [g, B.h], r + 0.002, 0.004, 'coil', 14)),
      poly('barrel lamp', [faceOut([[-0.33, g + s * (r + 0.0015) * 0.7, B.h + r * 0.7], [-0.37, g + s * (r + 0.0015) * 0.7, B.h + r * 0.7], [-0.37, g + s * (r + 0.0015) * 0.92, B.h + r * 0.35], [-0.33, g + s * (r + 0.0015) * 0.92, B.h + r * 0.35]], [0, s * 0.8, 0.6], { paint: 'redlight', sh: 1 })], FINE),
    ];
  })),
  // The web joining each side's two barrels.
  ...SIDES.map((s) => poly('barrel web', chamferBox([-0.31, s * 0.1, -0.08], [0.14, 0.03, 0.06], 0.008, { paint: 'hull' }))),
];
// The fins: up and out off each upper barrel, down and out off each lower one, a chevron on each.
const packFins = SIDES.flatMap((s) => {
  const fin = (name, root, dir, span, LE, TE, tipLE, tipTE) => {
    const d = unit(dir), P = (f, k) => [f, root[1] + d[1] * span * k, root[2] + d[2] * span * k];
    const F = [P(LE, 0), P(tipLE, 1), P(tipTE, 1), P(TE, 0)];
    const { faces, n } = slab(F, 0.01, { paint: 'hull' });
    // The chevron goes on the fin's outer face: the upper side of an upper fin, the under side of a lower one.
    const out = mul(n, Math.sign(n[2] * d[2]) || 1);
    const on = (f, k) => add(P(f, k), mul(out, 0.0058));
    const at = (k, back) => on(lerp(LE, tipLE, k) - back, k);
    return [poly(name + ' (' + sideName(s) + ')', faces), poly(name + ' chevron (' + sideName(s) + ')', [
      faceOut([at(0.35, 0), at(0.7, 0), at(0.7, 0.012), at(0.35, 0.012)], out, { paint: 'white', sh: 1 }),
      faceOut([at(0.35, 0.012), at(0.7, 0.012), at(0.7, 0.024), at(0.35, 0.024)], out, { paint: 'stripe', sh: 0.9 }),
    ], FINE)];
  };
  return [
    ...fin('upper fin', [0, s * 0.1, 0.0], [0, s * 0.066, 0.07], 0.1, -0.32, -0.41, -0.44, -0.485),
    ...fin('lower fin', [0, s * 0.098, -0.155], [0, s * 0.055, -0.05], 0.075, -0.33, -0.405, -0.44, -0.47),
  ];
});

// ── The rider's bits: rearsets, the pillion's pegs, mirrors on the fairing ─────────────
const fittings = [
  ...SIDES.flatMap((s) => [
    poly('rearset hanger', slab([[-0.06, s * 0.09, 0.0], [-0.1, s * 0.094, 0.012], [-0.145, s * 0.1, -0.04], [-0.115, s * 0.096, -0.05]], 0.006, { paint: 'alloy' }).faces),
    tube('footpeg', [[PEGS.f, s * (PEGS.g - 0.03), PEGS.h], [PEGS.f, s * (PEGS.g + 0.025), PEGS.h]], 0.0085, { role: 'nacelle', paint: 'alloy', sh: 0.85, sides: 8 }),
    poly('peg tread', boxAt([PEGS.f, s * PEGS.g, PEGS.h + 0.007], [0.02, 0.05, 0.005], { paint: 'rubber' }), FINE),
    metal(s > 0 ? 'brake lever' : 'gear lever', [[PEGS.f + 0.01, s * 0.1, PEGS.h + 0.004], [PEGS.f + 0.07, s * 0.104, PEGS.h + 0.002], [PEGS.f + 0.082, s * 0.112, PEGS.h + 0.012]], 0.0035, 'alloy', 5),
    poly('pillion hanger', slab([[-0.17, s * 0.075, 0.045], [-0.2, s * 0.079, 0.05], [-0.225, s * 0.085, 0.0], [-0.2, s * 0.082, -0.005]], 0.006, { paint: 'alloy' }).faces, FINE),
    metal('pillion peg', [[-0.215, s * 0.085, 0.0], [-0.215, s * 0.125, 0.0]], 0.007, 'alloy'),
    // The mirrors: a stalk off the fairing's shoulder, a red housing, the glass facing aft.
    metal('mirror stalk', [[0.275, s * 0.066, 0.168], [0.268, s * 0.12, 0.205], [0.262, s * 0.14, 0.218]], 0.0035, 'dark', 5),
    poly('mirror', [...chamferBox([0.258, s * 0.152, 0.228], [0.016, 0.052, 0.03], 0.006, { paint: 'hull' }),
      faceOut([[0.2495, s * 0.13, 0.216], [0.2495, s * 0.174, 0.216], [0.2495, s * 0.174, 0.24], [0.2495, s * 0.13, 0.24]], [-1, 0, 0], { paint: 'mirror', sh: 1 })], FINE),
    poly('indicator', [...chamferBox([0.256, s * 0.181, 0.226], [0.014, 0.012, 0.008], 0.002, { paint: 'amber' })], FINE),
  ]),
];

// ── Far away: the same masses with none of the detail ────────────────────────────
const coarse = [
  loft('coarse body', 10, [FAIR[1], FAIR[3], st(0.2, 0.19, -0.135, 0.1, 0.7), st(0.09, 0.205, -0.15, 0.096, 0.7), st(0.0, 0.18, -0.17, 0.08, 0.6), st(-0.12, 0.13, -0.1, 0.07, 0.5), st(-0.4, 0.187, 0.1, 0.04, 0.4)],
    { paint: 'hull', ...COARSE, capFore: { kind: 'flat', sh: 0.7 }, capAft: { kind: 'flat', sh: 0.4 } }),
  poly('coarse ring', [...cylZ([RING.f, 0], RING.rOut, RING.hB, RING.hT, 10, { paint: 'hull' }).slice(0, 11), discAt([RING.f, 0, RING.hB - 0.001], RING.rOut * 0.9, [0, 0, -1], 10, { paint: 'glow', sh: 1 })], COARSE),
  poly('coarse pack', [...chamferBox([-0.32, 0, -0.08], [0.22, 0.25, 0.17], 0.03, { paint: 'hull' }), ...SIDES.flatMap((s) => [discAt([-0.43, s * 0.1, -0.035], 0.036, [-1, 0, 0], 8, { paint: 'jet', sh: 1 }), discAt([-0.43, s * 0.098, -0.125], 0.03, [-1, 0, 0], 8, { paint: 'jet', sh: 1 })])], COARSE),
  poly('coarse seat', boxAt([-0.13, 0, 0.11], [0.2, 0.13, 0.04], { paint: 'seat' }), COARSE),
  poly('coarse screen', [faceOut([scrFoot(-1), scrFoot(1), scrTop(1), scrTop(-1)], [0.8, 0, 0.6], { role: 'glass', tint: SMOKED, sh: 0.9 })], COARSE),
];

finishBike({
  id: 'swift',
  kind: 'mesh',
  params: {
    name: 'Corvane Swift',
    note: 'CONCEPT, generated by scripts/shapes/concepts/swift.mjs (edit that, not this). A hover sport bike: a full fairing, tank and stepped seat in race red, the fork dropping into one repulsor ring with a swept fin either side, a lift pad under the belly, and a tail pack of four stacked nozzles with an X of fins. 2.7 m long. docs/proposals/hover-bikes.md.',
    // The hover cars' scale, as the Hedgehog's.
    classFacts: { contactSize: 0.12, modelScale: 0.34, metres: 2.6 },
    groundPitch: 0,
    navLamps: null,
    rotors: [],
    lamps: [
      { at: [0.388, 0.024, 0.09], n: [1, 0, 0], rgb: '236,244,255', kind: 'steady' },
      { at: [0.388, -0.024, 0.09], n: [1, 0, 0], rgb: '236,244,255', kind: 'steady' },
      { at: [-0.42, 0, 0.152], n: [-1, 0, 0], rgb: '255,40,40', kind: 'steady' },
      { at: [RING.f + Math.cos(59 * DEG) * 0.232, -Math.sin(59 * DEG) * 0.232, -0.168], n: [0, -1, 0], rgb: '255,55,55', kind: 'steady' },
      { at: [RING.f + Math.cos(59 * DEG) * 0.232, Math.sin(59 * DEG) * 0.232, -0.168], n: [0, 1, 0], rgb: '60,255,95', kind: 'steady' },
      { at: [-0.456, 0, 0.186], n: [-1, 0, 0], rgb: '255,255,255', kind: 'strobe' },
    ],
    finish: 'gloss',
    paints: {
      // Race red, with a blue slash edged in white.
      hull: { rgb: [196, 22, 30], livery: 'base', mat: 'gloss', tex: 'paint' },
      stripe: { rgb: [28, 50, 150], livery: 'trim', mat: 'gloss', tex: 'paint' },
      white: { rgb: [238, 238, 234], livery: 'fixed', mat: 'gloss', tex: 'paint' },
      trim: { rgb: [168, 150, 255], livery: 'fixed', mat: 'satin' },
      frame: { rgb: [22, 22, 24], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      engine: { rgb: [38, 38, 40], livery: 'fixed', mat: 'satin', tex: 'cast' },
      dark: { rgb: [26, 26, 28], livery: 'fixed', mat: 'matte', tex: 'cast' },
      duct: { rgb: [20, 22, 26], livery: 'fixed', mat: 'matte', tex: 'cast' },
      metal: { rgb: [150, 152, 156], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      alloy: { rgb: [182, 184, 188], livery: 'fixed', mat: 'polished', tex: 'brushed' },
      chrome: { rgb: [204, 208, 214], livery: 'fixed', mat: 'chrome' },
      gold: { rgb: [204, 150, 58], livery: 'fixed', mat: 'polished', tex: 'brushed' },
      pipe: { rgb: [120, 104, 92], livery: 'fixed', mat: 'exhaust', tex: 'cast' },
      can: { rgb: [168, 160, 146], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      cantip: { rgb: [30, 30, 32], livery: 'fixed', mat: 'satin', tex: 'carbon' },
      nozzle: { rgb: [34, 34, 38], livery: 'fixed', mat: 'satin', tex: 'cast' },
      seat: { rgb: [28, 28, 30], livery: 'fixed', mat: 'satin', tex: 'leather' },
      rubber: { rgb: [24, 24, 26], livery: 'fixed', mat: 'rubber', tex: 'rubber' },
      plateface: { rgb: [214, 210, 192], livery: 'fixed', mat: 'satin', tex: 'paint' },
      mirror: { rgb: [170, 186, 200], livery: 'fixed', mat: 'gloss' },
      lcd: { rgb: [120, 190, 255], livery: 'fixed', mat: 'matte' },
      led: { rgb: [236, 244, 255], livery: 'fixed', mat: 'matte' },
      amber: { rgb: [255, 160, 40], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      taillight: { rgb: [232, 34, 38], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      redlight: { rgb: [255, 60, 56], livery: 'fixed', mat: 'matte' },
      // The lift: blue under the ring and the pad, and the coils that feed it.
      glow: { rgb: [110, 196, 255], livery: 'fixed', mat: 'matte' },
      coil: { rgb: [44, 120, 236], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      // The nozzles, red-hot inside.
      jet: { rgb: [255, 76, 60], livery: 'fixed', mat: 'matte' },
      jetcore: { rgb: [255, 190, 170], livery: 'fixed', mat: 'matte' },
      // The rider's, seen only from the seat (riderArms).
      jacket: { rgb: [30, 30, 36], livery: 'fixed', mat: 'satin', tex: 'leather' },
      glove: { rgb: [26, 24, 24], livery: 'fixed', mat: 'satin', tex: 'leather' },
    },
    parts: [group('near', [...fairing, ...face, ...livery, ...screen, ...tank, ...rear, ...middle, ...exhaust, ...fork, ...ring, ...ringFins,
      ...pack, ...packFins, ...fittings], FINE), ...coarse,
    // A sport crouch: the shoulders forward over the tank, the elbows tucked.
    riderArms(BARS, { shoulder: [0.01, 0.075, 0.29] })],
  },
}, { lengthM: LENGTH_M, ref: REF, content: true });
