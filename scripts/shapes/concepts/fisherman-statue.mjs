// The Fisherman of Coldwater, redrawn: a CANDIDATE for the town-square monument.
//
//   node scripts/shapes/concepts/fisherman-statue.mjs
//
// It writes only tools/mesh-gen/out/Gemini_Generated_Image_3quu8e3quu8e3quu/draft.json, beside the
// 3-D reference it was traced from, where the Modelshop's Reference page ghosts it
// (/mesh-ref.html, pick that reference, model "draft"). The statue in the game (drawStatue in
// windshield.js) is untouched until this one is approved.
//
// A bronze fisherman in a long coat, boots and a sou'wester, holding a rod in both hands, a fish hung
// off its line; a stone pedestal on two steps with a plaque; an octagonal basin round it. Every
// height and width is measured off the reference mesh's horizontal slices, in its own units
// (1.99 tall, the basin 1.21 across), so the two overlay at fit.
//
// Frame: f fore (the way he faces), g right, h up. Reference mesh: f = z, g = x, h = y + 0.999.
import { FINE, COARSE, poly, faceOut, boxAt, discAt } from './hoverbike-lib.mjs';
import { group } from './hovercar-lib.mjs';
const { validateMesh, compileMesh } = await import('../../../client/shared/vehicle-mesh.js');
import { writeFileSync, readFileSync } from 'node:fs';

const REF = 'Gemini_Generated_Image_3quu8e3quu8e3quu';
const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

// A stack of elliptical rings up h: [h, cf, cg, rf, rg] each. Sides between rings, caps if asked.
function lathe(rings, n, paint, { top = true, bottom = true } = {}) {
  const P = (r, k) => { const a = k / n * TAU; return [r[1] + Math.cos(a) * r[3], r[2] + Math.sin(a) * r[4], r[0]]; };
  const faces = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
    const a = (k + 0.5) / n * TAU, out = [Math.cos(a), Math.sin(a), (rings[i][3] - rings[i + 1][3]) * 2];
    faces.push(faceOut([P(rings[i], k), P(rings[i], k + 1), P(rings[i + 1], k + 1), P(rings[i + 1], k)], out, { paint, sh: 0.6 + 0.25 * Math.cos(a - 0.7) }));
  }
  const capAt = (r, up) => faceOut(Array.from({ length: n }, (_, k) => P(r, k)), [0, 0, up], { paint, sh: up > 0 ? 0.85 : 0.35 });
  if (top) faces.push(capAt(rings[rings.length - 1], 1));
  if (bottom) faces.push(capAt(rings[0], -1));
  return faces;
}
// A tube through points (an arm, the rod, a seam). `r0` to `r1` linearly, or `r0` an array of one radius
// a point. The cross-section is carried along by parallel transport, so a bend never twists it.
function limb(pts, r0, r1, n, paint) {
  const faces = [], L = pts.length;
  const rad = (i) => (Array.isArray(r0) ? r0[i] : r0 + (r1 - r0) * i / (L - 1));
  const dir = (i) => unit(sub(pts[Math.min(i + 1, L - 1)], pts[Math.max(i - 1, 0)]));
  let d = dir(0), u = unit(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const R = [];
  for (let i = 0; i < L; i++) {
    const di = dir(i);
    // Carry u to the new tangent: drop its component along the tangent and renormalise.
    const k = u[0] * di[0] + u[1] * di[1] + u[2] * di[2];
    u = unit([u[0] - k * di[0], u[1] - k * di[1], u[2] - k * di[2]]); d = di;
    const v = cross(d, u), r = rad(i);
    R.push(Array.from({ length: n }, (_, j) => { const a = j / n * TAU, c = Math.cos(a) * r, s = Math.sin(a) * r; return [pts[i][0] + u[0] * c + v[0] * s, pts[i][1] + u[1] * c + v[1] * s, pts[i][2] + u[2] * c + v[2] * s]; }));
  }
  for (let i = 0; i + 1 < L; i++) for (let j = 0; j < n; j++) {
    const q = [R[i][j], R[i][(j + 1) % n], R[i + 1][(j + 1) % n], R[i + 1][j]];
    const m = q.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4], [0, 0, 0]);
    const c = pts[i].map((v, jj) => (v + pts[i + 1][jj]) / 2);
    const out = unit(sub(m, c));
    faces.push(faceOut(q, out, { paint, sh: 0.62 + 0.25 * out[2] }));
  }
  return faces;
}
// An octagon prism from h0 to h1, `r` to the flats, with an optional hole for a wall.
const oct = (r, h) => Array.from({ length: 8 }, (_, k) => { const a = (k + 0.5) / 8 * TAU; const R = r / Math.cos(Math.PI / 8); return [Math.cos(a) * R, Math.sin(a) * R, h]; });
function octWall(rOut, rIn, h0, h1, paint) {
  const O0 = oct(rOut, h0), O1 = oct(rOut, h1), I0 = oct(rIn, h0), I1 = oct(rIn, h1), faces = [];
  for (let k = 0; k < 8; k++) {
    const j = (k + 1) % 8, a = (k + 1) / 8 * TAU, out = [Math.cos(a), Math.sin(a), 0];
    faces.push(faceOut([O0[k], O0[j], O1[j], O1[k]], out, { paint, sh: 0.6 + 0.2 * out[0] }));
    faces.push(faceOut([I0[k], I0[j], I1[j], I1[k]], out.map((v) => -v), { paint, sh: 0.5 }));
    faces.push(faceOut([O1[k], O1[j], I1[j], I1[k]], [0, 0, 1], { paint, sh: 0.85 }));
  }
  return faces;
}
const slab = (c, s, paint) => boxAt(c, s, { paint });

// ── Measured off the reference (its units, base at 0) ───────────────────────────────
const BASIN = { r: 0.6, rIn: 0.49, top: 0.175, floor: 0.12 };
// A square section stacked up h: [h, half-width] rings, as a 4-sided lathe turned to sit square.
const square = (rings, paint, opts) => lathe(rings.map(([h, w]) => [h, 0, 0, w * Math.SQRT2, w * Math.SQRT2]), 4, paint, opts)
  .map((fc) => ({ ...fc, p: fc.p.map(([x, y, z]) => [(x - y) * Math.SQRT1_2, (x + y) * Math.SQRT1_2, z]) }));

const basin = [
  poly('basin wall', octWall(BASIN.r, BASIN.rIn, 0, BASIN.top - 0.012, 'stone')),
  // The coping: a rounded lip proud of the wall outside and in.
  poly('basin coping', octWall(BASIN.r + 0.01, BASIN.rIn - 0.008, BASIN.top - 0.012, BASIN.top, 'stone')),
  poly('basin plinth', octWall(BASIN.r + 0.012, BASIN.r - 0.02, 0, 0.025, 'stone'), FINE),
  poly('basin floor', [faceOut(oct(BASIN.rIn, BASIN.floor), [0, 0, 1], { paint: 'water', sh: 0.8 })]),
];
// Measured off the reference: a two-step plinth, a shaft narrowing a little, a coved moulding under a
// chamfered cap, then the bronze base he stands on.
const B = 0.69;
// Shaft half-width at height h (it tapers 0.206 to 0.19 between 0.25 and 0.545).
const shaftW = (h) => 0.206 - 0.016 * (h - 0.25) / 0.295;
// A box on one face of the shaft: side 0..3 is +f, +g, -f, -g; u runs across the face, h up, out is
// how far it stands proud; du, dh, dout are its full sizes.
function onFace(side, u, h, out, du, dh, dout, paint, w = shaftW(h)) {
  const n = [[1, 0], [0, 1], [-1, 0], [0, -1]][side], t = [-n[1], n[0]];
  const c = [n[0] * (w + out) + t[0] * u, n[1] * (w + out) + t[1] * u, h];
  const size = [Math.abs(n[0]) * dout + Math.abs(t[0]) * du, Math.abs(n[1]) * dout + Math.abs(t[1]) * du, dh];
  return boxAt(c, size, { paint });
}
function podiumDetail() {
  const parts = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const w = shaftW(0.41) - 0.006;
    parts.push(poly('pilaster', boxAt([sx * w, sy * w, 0.411], [0.03, 0.03, 0.266], { paint: 'stone' }), FINE));
  }
  for (const side of [1, 2, 3]) {
    const f = [];
    f.push(...onFace(side, 0, 0.3, 0.003, 0.25, 0.012, 0.008, 'stone'), ...onFace(side, 0, 0.51, 0.003, 0.25, 0.012, 0.008, 'stone'));
    f.push(...onFace(side, -0.119, 0.405, 0.003, 0.012, 0.198, 0.008, 'stone'), ...onFace(side, 0.119, 0.405, 0.003, 0.012, 0.198, 0.008, 'stone'));
    f.push(...onFace(side, 0, 0.405, -0.001, 0.226, 0.198, 0.004, 'dark stone'));
    parts.push(poly('panel', f, FINE));
  }
  for (let side = 0; side < 4; side++) {
    const f = [];
    for (let i = -5; i <= 5; i++) f.push(...onFace(side, i * 0.034, 0.537, 0.004, 0.014, 0.014, 0.012, 'stone'));
    parts.push(poly('dentils', f, FINE));
    const j = [];
    for (const u of [-0.131, 0, 0.131]) j.push(...onFace(side, u, 0.159, 0, 0.003, 0.074, 0.002, 'dark stone', 0.262));
    for (const u of [-0.116, 0.116]) j.push(...onFace(side, u, 0.224, 0, 0.003, 0.03, 0.002, 'dark stone', 0.232));
    parts.push(poly('step joints', j, FINE));
  }
  return parts;
}
const pedestal = [
  poly('lower step', square([[BASIN.floor, 0.262], [0.198, 0.262], [0.208, 0.25]], 'stone', { bottom: false })),
  poly('upper step', square([[0.208, 0.232], [0.24, 0.232], [0.25, 0.218]], 'stone', { bottom: false })),
  poly('shaft', square([[0.25, 0.206], [0.545, 0.19]], 'stone', { top: false, bottom: false })),
  poly('shaft base band', square([[0.25, 0.212], [0.272, 0.212], [0.278, 0.206]], 'stone', { top: false, bottom: false }), FINE),
  poly('cap moulding', square([[0.545, 0.19], [0.556, 0.198], [0.566, 0.21], [0.578, 0.222]], 'stone', { top: false, bottom: false })),
  poly('cap', square([[0.578, 0.226], [0.632, 0.226], [0.642, 0.214]], 'stone', { bottom: false })),
  // Dressed stone detail: quoined corner pilasters, a moulded panel on each face the plaque isn't on,
  // a row of dentils under the cap, and the joints between the step stones.
  ...podiumDetail(),
  // His bronze base, cast as a rough rock with chamfered edges.
  poly('bronze base', square([[0.642, 0.172], [0.68, 0.176], [B, 0.16]], 'bronze', { bottom: false })),
  // The plaque under his front: a cast brass plate in a raised frame, its lines of lettering in relief.
  poly('plaque frame', boxAt([0.2 - 0.004, 0, 0.38], [0.012, 0.22, 0.115], { paint: 'brass' }), FINE),
  poly('plaque', [faceOut([[0.2035, -0.098, 0.333], [0.2035, 0.098, 0.333], [0.2035, 0.098, 0.427], [0.2035, -0.098, 0.427]], [1, 0, 0], { paint: 'dark brass', sh: 0.8 })], FINE),
  ...[0.405, 0.385, 0.365, 0.348].map((h, i) => poly('plaque line', boxAt([0.2045, 0, h], [0.002, [0.15, 0.17, 0.13, 0.09][i], 0.007], { paint: 'brass' }), FINE)),
];

// ── The fisherman ──────────────────────────────────────────────────────────
// A rounded lump (a hand, an ear, the chin): an ellipsoid of stacked rings.
const blob = ([cf, cg, ch], rf, rg, rh, n = 8, rings = 5, paint = 'bronze') =>
  lathe(Array.from({ length: rings + 1 }, (_, i) => { const t = i / rings, s = Math.max(0.12, Math.sin(t * Math.PI)); return [ch - rh * Math.cos(t * Math.PI), cf, cg, rf * s, rg * s]; }), n, paint);
// A Catmull-Rom curve through the points, `k` steps a span.
const catmull = (P, k) => { const out = [P[0]]; for (let i = 0; i + 1 < P.length; i++) { const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
  for (let j = 1; j <= k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3))); } } return out; };
// A quadratic Bézier sampled into n+1 points.
const bez = (a, c, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1, 2].map((k) => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k]); });

// ── The figure, fitted ring by ring to the reference (fisherman-fit.mjs) ─────────────
// Each ring is a centre and FIT.sectors radii; lofting them gives the coat's flare and folds, the
// arms crossed in front, the fists on the rod, the turned-up collar, the head and the sou'wester
// as the reference has them. The crisp things a loft can't hold are modelled over it below.
const FIT = JSON.parse(readFileSync(new URL('./fisherman-fit.json', import.meta.url), 'utf8'));
const SEC = FIT.sectors;
const ringPt = (r, k) => { const a = (k + 0.5) / SEC * TAU; return [r.cf + Math.cos(a) * r.r[k % SEC], r.cg + Math.sin(a) * r.r[k % SEC], r.h]; };
function fitted(rings, paint, { top = true, bottom = true } = {}) {
  const faces = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < SEC; k++) {
    const a = (k + 1) / SEC * TAU, out = [Math.cos(a), Math.sin(a), (rings[i].r[k] - rings[i + 1].r[k]) * 4];
    faces.push(faceOut([ringPt(rings[i], k), ringPt(rings[i], k + 1), ringPt(rings[i + 1], k + 1), ringPt(rings[i + 1], k)], out, { paint, sh: 0.6 + 0.25 * Math.cos(a - 0.7) }));
  }
  const cap = (r, up) => faceOut(Array.from({ length: SEC }, (_, k) => ringPt(r, k)), [0, 0, up], { paint, sh: up > 0 ? 0.85 : 0.35 });
  if (top) faces.push(cap(rings[rings.length - 1], 1));
  if (bottom) faces.push(cap(rings[0], -1));
  return faces;
}
// The rings from the hem up; the lowest two are the hollow under the coat's skirt.
const BODY0 = FIT.body.filter((r) => r.h >= 0.95);
// Above the fit's last ring the shoulders slope in to the neck (the arms and collar are modelled over them).
const TOPR = BODY0[BODY0.length - 1];
const BODY = [...BODY0, ...[[0.012, 0.1], [0.026, 0.28], [0.04, 0.52], [0.052, 0.75], [0.062, 0.92]].map(([dh, t]) => ({ h: TOPR.h + dh, cf: TOPR.cf * (1 - t) + -0.035 * t, cg: TOPR.cg * (1 - t) + -0.02 * t, r: TOPR.r.map((v) => v * (1 - t) + 0.055 * t) }))];
const LEGS = [FIT.legR, FIT.legL].map((L) => L.filter((r) => r.h >= 0.71 && r.h <= 0.86));
// A point on the coat's surface at height h and angle `ang` (radians from dead ahead toward +g),
// `d` proud of it.
const frontA = (h, ang, d = 0.004) => {
  const i = Math.max(0, Math.min(BODY.length - 2, Math.floor((h - BODY[0].h) / 0.02))), t = Math.max(0, Math.min(1, (h - BODY[i].h) / 0.02));
  const kk = (((ang / TAU) * SEC - 0.5) % SEC + SEC) % SEC, k0 = Math.floor(kk), u = kk - k0;
  const R = (r) => r.r[k0] * (1 - u) + r.r[(k0 + 1) % SEC] * u;
  const cf = BODY[i].cf * (1 - t) + BODY[i + 1].cf * t, cg = BODY[i].cg * (1 - t) + BODY[i + 1].cg * t, r = R(BODY[i]) * (1 - t) + R(BODY[i + 1]) * t + d;
  return [cf + Math.cos(ang) * r, cg + Math.sin(ang) * r, h];
};
const normalA = (h, ang) => unit([Math.cos(ang), Math.sin(ang), 0.1]);
const strip = (name, hs, a0, a1, d, paint) => poly(name, hs.slice(0, -1).map((h, i) => faceOut([frontA(h, a0(h), d), frontA(h, a1(h), d), frontA(hs[i + 1], a1(hs[i + 1]), d), frontA(hs[i + 1], a0(hs[i + 1]), d)], normalA(h, (a0(h) + a1(h)) / 2), { paint, sh: paint === 'dark bronze' ? 0.4 : 0.8 })), FINE);
const legs = LEGS.flatMap((L) => [
  poly('leg', fitted(L, 'bronze', { top: false }), FINE),
  // The boot's turned-over top, and the trousers bloused over it.
  poly('boot top', fitted(L.filter((r) => r.h >= 0.82 && r.h <= 0.85).map((r) => ({ ...r, r: r.r.map((v) => v + 0.008) })), 'bronze'), FINE),
  // Above the boot the fit meets the inside of the coat, so the trousers are the boot's top ring carried
  // up to the hem, bloused out a little over the boot.
  poly('trouser', fitted([0.86, 0.885, 0.91, 0.935, 0.96].map((h, i) => ({ ...L[L.length - 1], h, r: L[L.length - 1].r.map((v) => v + [0.004, 0.014, 0.012, 0.006, 0.004][i]) })), 'bronze', { bottom: false, top: false }), FINE),
  // The sole, a hair proud of the base, under the boot's toe.
  poly('sole', slab([L[0].cf + 0.02, L[0].cg, B + 0.006], [0.19, 0.085, 0.012], 'bronze'), FINE),
]);
const body = [
  poly('figure', fitted(BODY, 'bronze', { bottom: false }), FINE),
  poly('skirt underside', [faceOut(Array.from({ length: SEC }, (_, k) => ringPt(BODY[0], k)), [0, 0, -1], { paint: 'dark bronze', sh: 0.3 })], FINE),
  // The coat hangs open below the fists: trousers in the gap, a thick edge down each front.
  strip('coat opening', [0.955, 1.05, 1.15, 1.25, 1.3], (h) => -0.06 - (h - 0.95) * 0.1, (h) => 0.13 - (h - 0.95) * 0.05, 0.001, 'dark bronze'),
  ...[[-0.07, -0.1], [0.14, 0.11]].map(([lo, hi]) => poly('coat edge', limb([0.955, 1.05, 1.15, 1.25, 1.31].map((h) => frontA(h, lo + (hi - lo) * (h - 0.95) / 0.36, 0.008)), 0.008, 0.008, 6, 'bronze'), FINE)),
  // Horn buttons down the left front, and the pocket flaps at the hips.
  ...[1.27, 1.19, 1.11, 1.03].map((h) => poly('button', [discAt(frontA(h, -0.2, 0.007), 0.01, normalA(h, -0.2), 8, { paint: 'brass', sh: 0.9 })], FINE)),
  ...[[0.55, 0.95], [-0.95, -0.55]].map(([a0, a1]) => strip('pocket flap', [1.03, 1.065], () => a0, () => a1, 0.008, 'bronze')),
  ...[[0.55, 0.95], [-0.95, -0.55]].map(([a0, a1]) => poly('pocket edge', limb([frontA(1.03, a0, 0.01), frontA(1.03, (a0 + a1) / 2, 0.011), frontA(1.03, a1, 0.01)], 0.004, 0.004, 4, 'bronze'), FINE)),
  // A rolled edge round the hem.
  poly('hem', fitted([{ ...BODY[0], h: BODY[0].h - 0.004, r: BODY[0].r.map((v) => v + 0.006) }, { ...BODY[0], h: BODY[0].h + 0.012, r: BODY[0].r.map((v) => v + 0.006) }], 'bronze', { top: false, bottom: false }), FINE),
];
// ── Head and sou'wester, measured: the face under the brim from 1.52 to 1.66, a bucket crown to 1.80 ──
const HD = { f: -0.03, g: -0.02 };
const droop = ([x, y, z]) => {
  // The hat is tipped toward his right (-g) and forward, so the brim hangs over his right eye, as the
  // reference's does; the back still drops a little.
  const rgt = Math.max(0, HD.g - y), fwd = Math.max(0, x - HD.f + 0.02);
  return [x, y, z - (HD.g - y) * 0.16 - Math.max(0, HD.f - 0.03 - x) * 0.12 - 3.2 * rgt * fwd];
};
const hat = (a) => a.map((e) => (e.p ? { ...e, p: e.p.map(droop) } : droop(e)));
const FX = HD.f + 0.07;   // the face's front plane
// The head's surface. Sectors are dense across the face and sparse round the back; rings close
// together through the features. r(h, θ) = the skull's ellipse + the sum of the features' bumps.
function headSurface() {
  const PROF = [[1.498, 0.012, 0.03, 0.034], [1.515, 0.016, 0.045, 0.048], [1.53, 0.018, 0.058, 0.055], [1.56, 0.01, 0.068, 0.064], [1.6, 0.006, 0.074, 0.068], [1.64, 0, 0.075, 0.068], [1.68, -0.005, 0.066, 0.062], [1.695, -0.007, 0.05, 0.047]];
  const prof = (h) => { let i = 0; while (i < PROF.length - 2 && h > PROF[i + 1][0]) i++; const A = PROF[i], Bq = PROF[i + 1], t = Math.min(1, Math.max(0, (h - A[0]) / (Bq[0] - A[0]))), s = t * t * (3 - 2 * t); return [1, 2, 3].map((k) => A[k] + (Bq[k] - A[k]) * s); };
  const g = (x, s) => Math.exp(-(x / s) * (x / s));
  const bump = (h, th, h0, t0, amp, sh, st) => amp * g(h - h0, sh) * g(th - t0, st);
  const D = (h, th) => {
    const a = Math.abs(th);
    let d = 0;
    // The nose: a ridge from the bridge to the tip, broadening as it comes down, then tucked under.
    if (h > 1.566 && h < 1.632) { const t = Math.min(1, Math.max(0, (1.626 - h) / 0.048)); const fall = h < 1.578 ? g(1.578 - h, 0.006) : 1; d += (0.003 + 0.02 * Math.pow(t, 1.4)) * fall * g(th, 0.075 + 0.07 * t); }
    d += bump(h, a, 1.579, 0.2, 0.006, 0.006, 0.075);      // the wings of the nostrils
    d += bump(h, a, 1.628, 0.33, 0.007, 0.007, 0.28);      // the brow ridge
    d += bump(h, th, 1.626, 0, 0.004, 0.006, 0.12);        // the glabella between the brows
    d += bump(h, a, 1.607, 0.36, -0.011, 0.01, 0.16);      // the eye sockets
    d += bump(h, a, 1.607, 0.37, 0.005, 0.0055, 0.085);    // the eyeballs in them
    d += bump(h, a, 1.613, 0.37, 0.002, 0.003, 0.11);      // the upper lids
    d += bump(h, a, 1.586, 0.62, 0.008, 0.014, 0.25);      // the cheekbones
    d += bump(h, a, 1.572, 0.42, -0.004, 0.012, 0.12);     // the hollow under each cheekbone
    d += bump(h, a, 1.566, 0.29, -0.0025, 0.01, 0.045);    // the nasolabial folds
    d += bump(h, th, 1.565, 0, 0.004, 0.005, 0.22);        // the top lip's shelf
    d += bump(h, th, 1.557, 0, 0.003, 0.003, 0.2);         // the upper lip
    d += bump(h, th, 1.552, 0, -0.0045, 0.0022, 0.24);     // the line of the mouth
    d += bump(h, th, 1.546, 0, 0.004, 0.0035, 0.18);       // the lower lip
    d += bump(h, th, 1.539, 0, -0.003, 0.004, 0.2);        // the dip above the chin
    d += bump(h, th, 1.53, 0, 0.011, 0.008, 0.32) * Math.min(1, Math.max(0, (h - 1.507) / 0.012));        // the chin
    d += bump(h, a, 1.536, 0.95, 0.007, 0.013, 0.32);      // the angle of the jaw
    return d;
  };
  const TH = [];
  for (let i = 0; i < 56; i++) TH.push(-1.1 + 2.2 * i / 56);
  for (let i = 0; i < 16; i++) TH.push(1.1 + (TAU - 2.2) * i / 16);
  const HS = [];
  HS.push(1.498, 1.507); for (let h = 1.515; h < 1.651; h += 0.004) HS.push(h);
  HS.push(1.665, 1.68, 1.695);
  const P = (h, th) => { const [cf, rf, rg] = prof(h); const c = Math.cos(th), s = Math.sin(th); const r = rf * rg / Math.hypot(rg * c, rf * s) + D(h, th); return [HD.f + cf + c * r, HD.g + s * r, h]; };
  const G = HS.map((h) => TH.map((th) => P(h, th)));
  const faces = [];
  const L = unit([0.6, 0.35, 0.7]);
  for (let i = 0; i + 1 < HS.length; i++) for (let k = 0; k < TH.length; k++) {
    const j = (k + 1) % TH.length, q = [G[i][k], G[i][j], G[i + 1][j], G[i + 1][k]];
    const n = unit(cross(sub(q[1], q[0]), sub(q[3], q[0])));
    const m = (q[0][0] + q[2][0]) / 2 - HD.f, w = (q[0][1] + q[2][1]) / 2 - HD.g, out = n[0] * m + n[1] * w >= 0 ? n : n.map((v) => -v);
    faces.push(faceOut(q, out, { paint: 'bronze', sh: 0.5 + 0.38 * Math.max(0, out[0] * L[0] + out[1] * L[1] + out[2] * L[2]) }));
  }
  const top = G[G.length - 1];
  faces.push(faceOut(top.slice(), [0, 0, 1], { paint: 'bronze', sh: 0.85 }));
  return faces;
}
const head = [
  poly('neck', lathe([[1.47, HD.f - 0.01, HD.g, 0.052, 0.055], [1.53, HD.f - 0.005, HD.g, 0.048, 0.05], [1.56, HD.f - 0.004, HD.g, 0.046, 0.048]], 12, 'bronze', { bottom: false, top: false }), FINE),
  // Jaw to crown as ONE sculpted surface: a skull profile with the nose, brows, sockets, cheekbones,
  // lips, chin and jaw pushed in and out of it by smooth bumps, so every feature flows into the next
  // the way clay modelled in one piece does, rather than being stuck on as separate lumps.
  poly('head', headSurface(), FINE),
  ...[1, -1].map((k) => poly('ear', blob([HD.f - 0.002, HD.g + k * 0.07, 1.6], 0.018, 0.008, 0.024, 8, 4), FINE)),
  // A sou'wester: a bucket crown with a stitched band, a wide brim rolled at its edge.
  poly('hat crown', hat(lathe([[1.675, HD.f - 0.01, HD.g, 0.09, 0.086], [1.72, HD.f - 0.012, HD.g, 0.082, 0.078], [1.765, HD.f - 0.014, HD.g, 0.07, 0.066], [1.792, HD.f - 0.015, HD.g, 0.06, 0.056], [1.803, HD.f - 0.015, HD.g, 0.04, 0.037]], 24, 'bronze', { bottom: false })), FINE),
  ...[0, 1, 2].map((i) => poly('crown seam', limb(hat([1.69, 1.74, 1.78, 1.798].map((h, j) => { const a = i / 3 * Math.PI, r = [0.082, 0.076, 0.066, 0.048][j] + 0.0015; return [HD.f - 0.012 + Math.cos(a) * r, HD.g + Math.sin(a) * r * 0.95, h]; }).concat([1.798, 1.78, 1.74, 1.69].map((h, j) => { const a = i / 3 * Math.PI + Math.PI, r = [0.048, 0.066, 0.076, 0.082][j] + 0.0015; return [HD.f - 0.012 + Math.cos(a) * r, HD.g + Math.sin(a) * r * 0.95, h]; }))), 0.002, 0.002, 3, 'bronze'), FINE)),
  poly('hat band', hat(lathe([[1.676, HD.f - 0.01, HD.g, 0.093, 0.089], [1.698, HD.f - 0.011, HD.g, 0.088, 0.084]], 24, 'dark bronze', { bottom: false, top: false })), FINE),
  // The brim slopes down and out from the crown, as a bucket hat's does, rolled at its edge.
  poly('hat brim', hat([...lathe([[1.676, HD.f - 0.01, HD.g, 0.091, 0.087], [1.662, HD.f - 0.012, HD.g, 0.125, 0.12], [1.64, HD.f - 0.014, HD.g, 0.158, 0.152]], 28, 'bronze', { top: false, bottom: false }),
    ...lathe([[1.64, HD.f - 0.014, HD.g, 0.158, 0.152], [1.632, HD.f - 0.014, HD.g, 0.155, 0.149], [1.666, HD.f - 0.012, HD.g, 0.085, 0.081]], 28, 'dark bronze', { top: false, bottom: false })]), FINE),
  poly('brim roll', hat(limb(Array.from({ length: 29 }, (_, k) => { const a = k / 28 * TAU; return [HD.f - 0.014 + Math.cos(a) * 0.157, HD.g + Math.sin(a) * 0.151, 1.637]; }), 0.005, 0.005, 5, 'bronze')), FINE),
];
// The head stands clear of the collar, as the reference's does: the whole head and hat ride up by
// HEAD_LIFT over the neck, so the chin sits above the coat rather than in it.
const HEAD_LIFT = 0.03;
for (const pt of head) if (pt.name !== 'neck') pt.faces = pt.faces.map((fc) => ({ ...fc, p: fc.p.map(([x, y, z]) => [x, y, z + HEAD_LIFT]) }));
// ── Arms, measured: his right forearm crosses the front to the lower fist; his left comes down to
// the upper. Sleeves wide at the shoulder, creased at the elbow, rolled into a cuff at the wrist.
const HAND_LO = [0.18, 0.03, 1.35], HAND_HI = [0.18, 0.1, 1.45];
const sleeve = (pts, rs) => { const c = catmull(pts, 4), n = c.length - 1; return limb(c, c.map((_, i) => { const t = i / n * (rs.length - 1), k = Math.min(rs.length - 2, Math.floor(t)); return rs[k] + (rs[k + 1] - rs[k]) * (t - k); }), 0, 14, 'bronze'); };
const RA = [[-0.035, -0.15, 1.485], [-0.03, -0.205, 1.42], [-0.015, -0.225, 1.345], [0.1, -0.13, 1.32], [HAND_LO[0] - 0.045, HAND_LO[1] - 0.02, HAND_LO[2] - 0.005]];
const LA = [[-0.03, 0.1, 1.475], [-0.012, 0.15, 1.42], [0.06, 0.165, 1.375], [0.13, 0.14, 1.415], [HAND_HI[0] - 0.045, HAND_HI[1] + 0.01, HAND_HI[2] - 0.005]];
const fist = (c, toward) => [
  ...blob(c, 0.034, 0.03, 0.04, 10, 5),
  // The thumb over the rod, and the knuckles' ridge.
  ...limb([[c[0] - 0.01, c[1] + toward * 0.02, c[2] + 0.025], [c[0] + 0.02, c[1] + toward * 0.012, c[2] + 0.035]], 0.011, 0.009, 6, 'bronze'),
  ...limb([[c[0] + 0.022, c[1] - 0.03, c[2] - 0.02], [c[0] + 0.026, c[1] - 0.03, c[2] + 0.025]], 0.012, 0.012, 6, 'bronze'),
];
const arms = [
  poly('right sleeve', sleeve(RA, [0.05, 0.05, 0.048, 0.044, 0.04]), FINE),
  poly('left sleeve', sleeve(LA, [0.05, 0.05, 0.048, 0.044, 0.04]), FINE),
  ...[RA, LA].map((A) => poly('cuff', limb([A[A.length - 2].map((v, i) => v + (A[A.length - 1][i] - v) * 0.7), A[A.length - 1]], 0.048, 0.047, 12, 'bronze'), FINE)),
  // The sleeve tops start inside the coat and are rounded off, so no tube end shows at the shoulder.
  ...[RA, LA].map((A) => poly('shoulder', blob(A[0], 0.055, 0.06, 0.045, 14, 6), FINE)),
  poly('fist', fist(HAND_LO, 1), FINE), poly('fist', fist(HAND_HI, -1), FINE),
  // The collar, turned up round his neck and open in a V at the front.
  poly('collar', (() => {
    const R = [[1.49, -0.035, 0.1, 0.125], [1.53, -0.04, 0.09, 0.11], [1.575, -0.048, 0.08, 0.098]], A0 = 0.85, N = 22, out = [];
    const P = ([h, cf, rf, rg], t) => { const a = A0 + (TAU - 2 * A0) * t; return [cf + Math.cos(a) * rf, -0.02 + Math.sin(a) * rg, h]; };
    for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k < N; k++) {
      const a = A0 + (TAU - 2 * A0) * (k + 0.5) / N;
      out.push(faceOut([P(R[i], k / N), P(R[i], (k + 1) / N), P(R[i + 1], (k + 1) / N), P(R[i + 1], k / N)], [Math.cos(a), Math.sin(a), 0.2], { paint: 'bronze', sh: 0.6 + 0.25 * Math.cos(a - 0.7) }));
    }
    return out;
  })(), FINE),
  // The lapels folded back on the chest down to the top button, and the jersey in the V.
  // The lapels: a rolled edge from each side of the collar down to the top button, the jersey in the V.
  ...[1, -1].map((k) => poly('lapel', limb([1.5, 1.46, 1.41, 1.36, 1.31].map((h, i) => frontA(h, k * [0.62, 0.46, 0.32, 0.2, 0.12][i], 0.009)), 0.007, 0.006, 6, 'bronze'), FINE)),
  strip('jersey', [1.31, 1.4, 1.48], (h) => -0.12 - (h - 1.31) * 2.6, (h) => 0.12 + (h - 1.31) * 2.6, 0.002, 'dark bronze'),
];
const TIP = [0.183, 0.434, 1.99];
// The rod, measured: the butt under the crossing forearm, through both fists, rising steeply past his
// shoulder nearly straight to the tip over the catch, with a slight even flex along its length from the
// fish's weight (the chord from the upper fist to the tip, lifted a little in the middle).
const ROD_FLEX = 0.03;
const ROD_KEY = [[0.15, -0.07, 1.22], HAND_LO, HAND_HI,
  ...[0.2, 0.4, 0.6, 0.8].map((t) => {
    const s = Math.sin(Math.PI * t) * ROD_FLEX;
    return [HAND_HI[0] + (TIP[0] - HAND_HI[0]) * t, HAND_HI[1] + (TIP[1] - HAND_HI[1]) * t - s * 0.5, HAND_HI[2] + (TIP[2] - HAND_HI[2]) * t + s];
  }), TIP];
const ROD = catmull(ROD_KEY, 4);
const FISH = { f: 0.196, g: 0.432, top: 1.46, bot: 1.078, yaw: -0.8 };
const rod = [
  poly('rod', limb(ROD, 0.011, 0.0035, 6, 'brass'), FINE),
  poly('grip', limb(catmull(ROD_KEY.slice(0, 3), 4).slice(0, 7), 0.016, 0.015, 8, 'cork'), FINE),
  ...ROD.slice(14).filter((_, i) => i % 4 === 1).map((p) => poly('rod ring', limb([[p[0], p[1], p[2] - 0.004], [p[0] + 0.012, p[1], p[2] - 0.016]], 0.004, 0.004, 4, 'brass'), FINE)),
  // A fixed-spool reel under the rod between the fists, its handle out to the right.
  poly('reel foot', limb([[0.19, 0.065, 1.4], [0.215, 0.07, 1.395]], 0.006, 0.006, 4, 'brass'), FINE),
  poly('reel', limb([[0.22, 0.05, 1.395], [0.235, 0.075, 1.39]], 0.026, 0.026, 14, 'brass'), FINE),
  poly('reel spool', limb([[0.235, 0.075, 1.39], [0.238, 0.09, 1.388]], 0.021, 0.019, 14, 'brass'), FINE),
  poly('reel handle', limb([[0.225, 0.045, 1.395], [0.23, 0.02, 1.4], [0.235, 0.016, 1.37]], 0.0035, 0.0035, 4, 'brass'), FINE),
  poly('reel knob', blob([0.24, 0.016, 1.37], 0.007, 0.007, 0.01, 6, 3, 'brass'), FINE),
  poly('line', limb([TIP, [FISH.f - 0.02, FISH.g - 0.004, FISH.top + 0.01]], 0.0018, 0.0018, 3, 'brass'), FINE),
];
// The catch, hung by the lip, flat across f, fins and a forked tail.
const fishBody = [[FISH.top + 0.01, 0.006, 0.008], [FISH.top - 0.02, 0.016, 0.03], [FISH.top - 0.07, 0.022, 0.052], [FISH.top - 0.15, 0.025, 0.058], [FISH.top - 0.24, 0.02, 0.046], [FISH.bot + 0.07, 0.01, 0.022], [FISH.bot + 0.055, 0.006, 0.012]];
const bend = (h) => -0.035 * Math.pow(Math.max(0, (FISH.top - h) / (FISH.top - FISH.bot)), 2);
const fin = (pts0, name) => { const pts = pts0.map(([a, g, h]) => [a, g + bend(h), h]); return poly(name, [faceOut(pts, [1, 0, 0], { paint: 'brass', sh: 0.7 }), faceOut(pts, [-1, 0, 0], { paint: 'brass', sh: 0.5 })], FINE); };
const fishRaw = [
  // The body bends as a hung fish's does, the tail curling toward him.
  poly('fish', lathe(fishBody.map(([h, rf, rg]) => [h, FISH.f, FISH.g + bend(h), rf, rg]), 14, 'brass'), FINE),
  fin([[FISH.f, FISH.g, FISH.bot + 0.06], [FISH.f, FISH.g - 0.055, FISH.bot - 0.01], [FISH.f, FISH.g, FISH.bot + 0.02], [FISH.f, FISH.g + 0.055, FISH.bot - 0.01]], 'tail'),
  fin([[FISH.f, FISH.g + 0.05, FISH.top - 0.12], [FISH.f, FISH.g + 0.085, FISH.top - 0.2], [FISH.f, FISH.g + 0.045, FISH.top - 0.22]], 'dorsal fin'),
  fin([[FISH.f, FISH.g - 0.045, FISH.top - 0.2], [FISH.f, FISH.g - 0.07, FISH.top - 0.26], [FISH.f, FISH.g - 0.035, FISH.top - 0.26]], 'belly fin'),
  ...[1, -1].map((k) => poly('eye', [discAt([FISH.f + k * 0.017, FISH.g + 0.012, FISH.top - 0.035], 0.006, [k, 0, 0], 6, { paint: 'bronze', sh: 0.3 })], FINE)),
];
// The catch turns on its line: its flat side faces FISH.yaw off dead ahead.
const fish = fishRaw.map((pt) => ({ ...pt, faces: pt.faces.map((fc) => ({ ...fc, p: fc.p.map(([x, y, z]) => { const dx = x - FISH.f, dy = y - FISH.g, c = Math.cos(FISH.yaw), sn = Math.sin(FISH.yaw); return [FISH.f + dx * c - dy * sn, FISH.g + dx * sn + dy * c, z]; }) })) }));

const coarse = [poly('coarse', [
  ...fitted(BODY.filter((_, i) => i % 6 === 0 || i === BODY.length - 1), 'bronze'),
  ...LEGS.flatMap((L) => fitted([L[0], L[L.length - 1]], 'bronze')),
  ...limb([ROD[0], ROD[Math.floor(ROD.length / 2)], TIP], 0.012, 0.012, 3, 'brass'),
  ...lathe([[FISH.top, FISH.f, FISH.g, 0.02, 0.05], [FISH.bot, FISH.f, FISH.g, 0.01, 0.02]], 5, 'brass'),
], COARSE)];

const params = {
  name: 'The Fisherman of Coldwater (candidate)',
  note: 'CONCEPT, generated by scripts/shapes/concepts/fisherman-statue.mjs (edit that, not this). A bronze fisherman with rod and catch on a stone pedestal in an octagonal basin, traced from its 3-D reference. Not in the game yet.',
  finish: 'satin',
  paints: {
    bronze: { rgb: [66, 92, 82], livery: 'fixed', mat: 'satin', tex: 'cast' },
    'dark bronze': { rgb: [40, 56, 50], livery: 'fixed', mat: 'matte', tex: 'cast' },
    cork: { rgb: [92, 72, 50], livery: 'fixed', mat: 'matte', tex: 'cast' },
    'dark brass': { rgb: [70, 58, 36], livery: 'fixed', mat: 'satin', tex: 'cast' },
    brass: { rgb: [128, 106, 64], livery: 'fixed', mat: 'bare', tex: 'cast' },
    stone: { rgb: [150, 150, 144], livery: 'fixed', mat: 'matte', tex: 'cast' },
    'dark stone': { rgb: [104, 104, 100], livery: 'fixed', mat: 'matte', tex: 'cast' },
    water: { rgb: [54, 70, 74], livery: 'fixed', mat: 'gloss' },
  },
  parts: [group('near', [...legs, ...body, ...head, ...arms, ...rod, ...fish], FINE), ...coarse, ...basin, ...pedestal],
};

// The reference mesh stands a quarter turn round from this frame: turn him to it about h.
const turn = (n) => (n.parts ? { ...n, parts: n.parts.map(turn) } : n.faces ? { ...n, faces: n.faces.map((fc) => ({ ...fc, p: fc.p.map(([a, b, c]) => [b, -a, c]) })) } : n);
params.parts = params.parts.map(turn);
const v = validateMesh(params, 'fisherman');
if (v.errors.length) { console.log('ERRORS', v.errors.slice(0, 12)); process.exit(1); }
if (v.warnings?.length) console.log('warnings', v.warnings.slice(0, 8));
const near = compileMesh(params, { detail: 1 }).faces;
const dir = new URL('../../../tools/mesh-gen/out/' + REF + '/', import.meta.url);
writeFileSync(new URL('draft.json', dir), JSON.stringify(params, null, 1) + '\n');
console.log('draft.json:', near.length, 'faces near');

// ── The bake the game draws (drawStatue in windshield.js) ────────────────────────────────────
// Back in the pre-turn frame (f forward, g toward HIS LEFT, h up, model units), packed as Int16 at
// 1/4000 of a unit: per face the paint's index, its vertex count, then the vertices. The basin's
// water is left out: the game draws its own, live. Near is the whole figure; far is the coarse LOD.
{
  const PAINTS = Object.keys(params.paints);
  const pack = (faces) => {
    const out = [];
    for (const fc of faces) {
      const pn = fc.paint && (fc.paint.name || fc.paint), pi = PAINTS.indexOf(pn);
      if (pi < 0 || pn === 'water' || fc.p.length < 3) continue;
      out.push(pi, fc.p.length);
      for (const [x, y, z] of fc.p) out.push(Math.round(-y * 4000), Math.round(x * 4000), Math.round(z * 4000));
    }
    return Buffer.from(new Int16Array(out).buffer).toString('base64');
  };
  const far = compileMesh(params, { detail: 0 }).faces;
  if (!near.every((f) => f.paint)) { console.log('a near face has no paint:', near.find((f) => !f.paint)); process.exit(1); }
  const src = `// The Fisherman of Coldwater, baked by scripts/shapes/concepts/fisherman-statue.mjs (edit that, not this).
// Frame: f forward (he faces +f), g toward his LEFT, h up, in model units (basin corner radius 0.65).
// Int16 at 1/4000 of a unit, base64: per face the paint index, the vertex count, then f,g,h per vertex.
export const FISHERMAN_PAINTS = ${JSON.stringify(PAINTS)};
export const FISHERMAN_BASIN = ${JSON.stringify(BASIN)};
export const FISHERMAN_TOP = ${B};
export const FISHERMAN_NEAR = '${pack(near)}';
export const FISHERMAN_FAR = '${pack(far)}';
`;
  writeFileSync(new URL('../../../client/shared/fisherman-statue.js', import.meta.url), src);
  console.log('client/shared/fisherman-statue.js:', near.length, 'near,', far.length, 'far,', src.length, 'bytes');
}
