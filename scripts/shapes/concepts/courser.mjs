// The Castellan Courser: the third hover bike (docs/proposals/hover-bikes.md).
//
//   node scripts/shapes/concepts/courser.mjs && npm run vehicles:bake
//
// Writes content/vehicle_models/mesh_courser.json. Edit this file, never the mesh.
//
// A gentleman's express: two deep, flowing wings, front and rear, with a girder fork, a chrome-sided tank and
// a polished V-twin in the open between them. The repulsors are inside the wings, so all that shows of
// them is a teal line under each hem. Drawn from the Brough Superior SS100 (the plated tank and the big lamp),
// the Vincent Black Shadow (the engine as the centrepiece) and the 1940 Indian Chief (the skirted wings).
//
// Everything below is in metres: x fore, g right, y up off the lowest point. M() puts it in the mesh's
// units (2.78 m a unit, f fore, g right, h up, the lowest point on h -0.21), as the other two bikes sit.
import { FINE, COARSE, poly, faceOut, discAt, emblem, tube, R, chamferBox, boxAt, riderArms, finishBike } from './hoverbike-lib.mjs';
import { group } from './hovercar-lib.mjs';

const U = 2.78, H0 = -0.21, LENGTH_M = 2.88, DEG = Math.PI / 180, SIDES = [1, -1];
const M = ([x, g, y]) => [x / U, g / U, y / U + H0];
const lerp = (a, b, t) => a + (b - a) * t;
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const lit = (n) => Math.max(0.24, Math.min(1, 0.58 + 0.34 * n[2] + 0.08 * n[0]));
const sideName = (s) => (s > 0 ? 'right' : 'left');

// ── The shape: change these to change the bike ─────────────────────────────────
// Each profile is [x, value] from nose to tail: the crest, the hem and the half width.
const FRONT = {
  top: [[1.42, 0.335], [1.405, 0.43], [1.36, 0.53], [1.26, 0.62], [1.12, 0.67], [0.97, 0.68], [0.84, 0.655], [0.71, 0.585], [0.58, 0.46], [0.46, 0.31], [0.35, 0.18], [0.25, 0.105]],
  hem: [[1.42, 0.3], [1.405, 0.22], [1.36, 0.145], [1.26, 0.09], [1.12, 0.063], [0.9, 0.06], [0.6, 0.06], [0.4, 0.066], [0.25, 0.085]],
  half: [[1.42, 0.016], [1.405, 0.055], [1.36, 0.095], [1.26, 0.133], [1.12, 0.152], [0.95, 0.158], [0.78, 0.15], [0.6, 0.126], [0.42, 0.084], [0.25, 0.022]],
};
const REAR = {
  top: [[0.0, 0.2], [-0.03, 0.31], [-0.1, 0.45], [-0.2, 0.555], [-0.34, 0.65], [-0.5, 0.71], [-0.66, 0.722], [-0.84, 0.695], [-1.02, 0.615], [-1.18, 0.5], [-1.34, 0.355], [-1.46, 0.245]],
  hem: [[0.0, 0.1], [-0.05, 0.075], [-0.3, 0.06], [-0.8, 0.06], [-1.0, 0.078], [-1.2, 0.122], [-1.36, 0.18], [-1.46, 0.225]],
  half: [[0.0, 0.07], [-0.03, 0.1], [-0.1, 0.132], [-0.25, 0.17], [-0.45, 0.198], [-0.7, 0.205], [-0.9, 0.188], [-1.1, 0.148], [-1.28, 0.092], [-1.4, 0.042], [-1.46, 0.01]],
};
const TANK = {
  top: [[0.585, 0.875], [0.57, 0.92], [0.53, 0.962], [0.46, 0.99], [0.36, 1.0], [0.24, 0.978], [0.12, 0.93], [0.02, 0.868], [-0.05, 0.81], [-0.075, 0.785]],
  hem: [[0.585, 0.85], [0.55, 0.79], [0.46, 0.735], [0.3, 0.708], [0.12, 0.7], [0.0, 0.715], [-0.075, 0.75]],
  half: [[0.585, 0.03], [0.57, 0.066], [0.53, 0.103], [0.46, 0.134], [0.34, 0.15], [0.2, 0.142], [0.06, 0.108], [-0.03, 0.072], [-0.075, 0.045]],
};
const SEAT = {
  top: [[0.0, 0.845], [-0.06, 0.838], [-0.16, 0.822], [-0.28, 0.822], [-0.38, 0.855], [-0.46, 0.89], [-0.505, 0.885]],
  hem: [[0.0, 0.822], [-0.06, 0.8], [-0.16, 0.77], [-0.3, 0.757], [-0.42, 0.772], [-0.505, 0.822]],
  half: [[0.0, 0.026], [-0.06, 0.048], [-0.16, 0.078], [-0.28, 0.128], [-0.38, 0.156], [-0.46, 0.15], [-0.505, 0.11]],
};
const LAMP = { x: 0.9, y: 0.9, r: 0.105 };
const HEAD = { x: 0.61, y: 0.93 };                  // the steering head
const HUB = { x: 0.965, y: 0.36, g: 0.186 };        // where the fork meets the front wing
const GRIP = { in: [0.47, 0.292, 1.085], out: [0.335, 0.34, 1.073] };
const PIPE = { g: 0.236, y: 0.172 };
const PEG = { x: 0.03, g: 0.27, y: 0.36 };

// ── Helpers ───────────────────────────────────────────────────────────────────
// A smooth curve through [x, v] that never overshoots a point (monotone cubic).
function curve(P) {
  const p = P.slice().sort((a, b) => a[0] - b[0]), n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return (x) => {
    if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
// A body off three profiles: its widest line sits `shoulder` of the way down, and the section's exponents
// [across, over the crown, down the side] make it round on top and straight-sided below.
function body(P, { shoulder = 0.45, exp = [0.8, 0.95, 0.5] } = {}) {
  const top = curve(P.top), hem = curve(P.hem), half = curve(P.half);
  const at = (x) => { const t = top(x), b = hem(x), rt = (t - b) * shoulder; return { rg: half(x), cz: t - rt, rvT: rt, rvB: t - rt - b }; };
  // A point on the skin at x and angle a in degrees (0 the right flank, 90 the crown), `o` metres proud.
  const on = (x, a, o = 0) => {
    const s = at(x), c = Math.cos(a * DEG), n = Math.sin(a * DEG), [eg, et, eb] = exp;
    return [x, Math.sign(c) * Math.abs(c) ** eg * (s.rg + o), s.cz + (n >= 0 ? n ** et * (s.rvT + o) : -((-n) ** eb) * (s.rvB + o))];
  };
  return { P, at, on, top, hem, half, exp, x0: P.top[0][0], x1: P.top[P.top.length - 1][0] };
}
// The stations, closer together at both ends, where the curves turn hardest.
const xsOf = (B, n) => Array.from({ length: n + 1 }, (_, i) => lerp(B.x0, B.x1, 0.5 - 0.5 * Math.cos(i / n * Math.PI)));
const skinOf = (name, B, n, sides, extra) => ({
  kind: 'loft', name, sides, section: 'super', role: 'body', exp: B.exp, smooth: 1,
  stations: xsOf(B, n).map((x) => { const s = B.at(x); return { f: R(x / U), rg: R(s.rg / U), rvT: R(s.rvT / U), rvB: R(s.rvB / U), cz: R(s.cz / U + H0) }; }),
  shade: { base: 0.6, amp: 0.38 }, capFore: { kind: 'flat', sh: 0.7 }, capAft: { kind: 'flat', sh: 0.5 }, ...extra,
});
// A band laid a hair proud of a body, between two angles that may change along x, in `rows` strips so a
// wide one follows the curve instead of cutting under it.
function band(B, xs, lo, hi, extra, o = 0.004, rows = 1) {
  const A = (v, x) => (typeof v === 'function' ? v(x) : v), out = [];
  for (let i = 0; i < xs.length - 1; i++) for (let r = 0; r < rows; r++) {
    const a = xs[i], b = xs[i + 1], L = (x, k) => lerp(A(lo, x), A(hi, x), k / rows), q = [B.on(b, L(b, r), o), B.on(a, L(a, r), o), B.on(a, L(a, r + 1), o), B.on(b, L(b, r + 1), o)];
    const c = q.reduce((s, p) => s.map((v, k) => v + p[k] / 4), [0, 0, 0]);
    out.push(faceOut(q.map(M), unit([0.05, c[1], c[2] - B.at(c[0]).cz]), extra));
  }
  return out;
}
const both = (B, xs, lo, hi, extra, o, rows) => { const f = (v) => (typeof v === 'function' ? (x) => 180 - v(x) : 180 - v); return [...band(B, xs, lo, hi, extra, o, rows), ...band(B, xs, f(hi), f(lo), extra, o, rows)]; };
const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
// Every pipe is lit as a round bar (`smooth`), or its chrome mirrors the world a flat strip at a time.
const pipe = (name, pts, r, paint = 'chrome', extra = {}) => tube(name, pts.map(M), r / U, { role: 'nacelle', paint, sh: 0.85, sides: 8, ...((extra.sides ?? 8) >= 5 ? { smooth: 1 } : {}), ...extra });
const fine = (name, pts, r, paint = 'chrome', extra = {}) => pipe(name, pts, r, paint, { sides: 6, ...FINE, ...extra });
// A smooth pipe through a few bends.
function bend(P, n = 5) {
  const g = (i) => P[Math.max(0, Math.min(P.length - 1, i))], out = [];
  for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < n; k++) {
    const t = k / n, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    out.push(b.map((_, j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
  }
  return [...out, P[P.length - 1]];
}
const box = (c, s, bev, extra) => chamferBox(M(c), s.map((v) => v / U), bev / U, extra);
const disc = (c, r, n, k, extra) => discAt(M(c), r / U, n, k, extra);
// A round turned about an axis along x or g: [along, radius] rings.
function turned(name, c, axis, rings, paint, n = 16, extra = {}) {
  const P = (k, [t, r]) => { const a = k / n * Math.PI * 2, u = Math.cos(a) * r, v = Math.sin(a) * r; return M(axis === 'x' ? [c[0] + t, c[1] + u, c[2] + v] : [c[0] + u, c[1] + t, c[2] + v]); };
  const F = [];
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = (k + 0.5) / n * Math.PI * 2, [t0, r0] = rings[i], [t1, r1] = rings[i + 1], slope = (r0 - r1) / ((t1 - t0) || 1e-6), l = Math.hypot(1, slope) || 1;
    const out = axis === 'x' ? [slope / l, Math.cos(a) / l, Math.sin(a) / l] : [Math.cos(a) / l, slope / l, Math.sin(a) / l];
    F.push(faceOut([P(k, rings[i]), P(k + 1, rings[i]), P(k + 1, rings[i + 1]), P(k, rings[i + 1])], out, { paint, sh: lit(out) }));
  }
  return poly(name, F, { smooth: 1, ...extra });
}
// Castellan's shield on the bike's side, the right way round on both.
const sideBadge = ([x, g, y], sz, s) => emblem('castellan', [0, 0, 0], 1, { field: 'badge', mark: 'trim' }).map((fc, i) => faceOut(fc.p.map(([, a, b]) => M([x - s * a * sz, s * (g + i * 0.0004), y + b * sz])), [0, s, 0], { paint: fc.paint, sh: 0.95 }));

// ── The wings ─────────────────────────────────────────────────────────────────
// Widest at the hem, so the sides run straight down to the chrome and all the curve is in the crown.
const WING = { shoulder: 0.97, exp: [0.68, 0.95, 0.5] }, fw = body(FRONT, WING), rw = body(REAR, WING);
const hemLine = (B, xs, s, dy, dg = 0) => xs.map((x) => [x, s * (B.half(x) + dg), B.hem(x) + dy]);
function wing(name, B, n, [xa, xb], glowAt) {
  const xs = xsOf(B, n), hx = span(xa, xb, 10);
  return [
    skinOf(name, B, n, 20, { paint: 'hull' }),
    // The coachline follows the crest down each side; chrome runs along the hem.
    poly(name + ' coachline', both(B, xs.filter((x) => x < B.x0 - 0.02 && x > B.x1 + 0.03), 52, 55, { paint: 'trim', sh: 0.95 }), FINE),
    ...SIDES.map((s) => pipe(name + ' hem', hemLine(B, hx, s, 0.012, 0.002), 0.009, 'chrome', { sides: 5 })),
    // Under it: the dark of the housing, the repulsor, and its light spilling past the hem.
    poly(name + ' lift', [disc([glowAt.x, 0, B.hem(glowAt.x) - 0.004], glowAt.r, [0, 0, -1], 20, { paint: 'dark', sh: 0.3 }), disc([glowAt.x, 0, B.hem(glowAt.x) - 0.007], glowAt.r * 0.86, [0, 0, -1], 20, { paint: 'glow', sh: 1 }), disc([glowAt.x, 0, B.hem(glowAt.x) - 0.009], glowAt.r * 0.34, [0, 0, -1], 12, { paint: 'chrome', sh: 0.6 })]),
    ...SIDES.map((s) => pipe(name + ' glow', hemLine(B, span(glowAt.x + glowAt.w, glowAt.x - glowAt.w, 6), s, -0.002, -0.014), 0.009, 'glow', { sides: 4, sh: 1 })),
  ];
}
const wings = [
  ...wing('front wing', fw, 18, [1.33, 0.32], { x: 0.92, r: 0.14, w: 0.3 }),
  ...wing('rear wing', rw, 19, [-0.05, -1.36], { x: -0.68, r: 0.18, w: 0.36 }),
  // A chrome spine down the front wing's crest.
  poly('front spine', band(fw, span(1.38, 0.62, 14), 86, 94, { paint: 'chrome', sh: 0.95 }, 0.006), FINE),
];

// ── The tank, plated on its sides, and its cap ────────────────────────────────
const tk = body(TANK, { shoulder: 0.5, exp: [0.85, 0.9, 0.8] });
const lens = (x) => { const t = Math.max(0, Math.min(1, (x + 0.01) / 0.5)); return Math.sin(t * Math.PI) ** 0.6; };
const tank = [
  skinOf('tank', tk, 14, 20, { paint: 'hull' }),
  poly('tank plating', both(tk, span(0.49, -0.01, 12), (x) => 2 - 34 * lens(x), (x) => 2 + 26 * lens(x), { paint: 'chrome', sh: 0.92 }, 0.004, 4)),
  poly('tank coachline', both(tk, span(0.5, -0.02, 14), (x) => 3 + 27 * lens(x), (x) => 6 + 29 * lens(x), { paint: 'trim', sh: 0.95 }, 0.005), FINE),
  ...SIDES.map((s) => poly('tank badge (' + sideName(s) + ')', sideBadge([0.29, tk.half(0.29) + 0.009, 0.855], 0.05, s), FINE)),
  poly('filler cap', [disc([0.33, 0, 1.007], 0.042, [0, 0, 1], 16, { paint: 'chrome', sh: 1 }), disc([0.33, 0, 1.0085], 0.02, [0, 0, 1], 12, { paint: 'metal', sh: 0.6 })], FINE),
  fine('filler rim', Array.from({ length: 13 }, (_, k) => [0.33 + Math.cos(k / 6 * Math.PI) * 0.042, Math.sin(k / 6 * Math.PI) * 0.042, 0.999]), 0.009, 'chrome', { sides: 4 }),
];

// ── The saddle, fluted, on two springs ─────────────────────────────────────────
const st = body(SEAT, { shoulder: 0.5, exp: [0.8, 0.7, 0.8] });
const saddle = [
  skinOf('saddle', st, 12, 16, { paint: 'seat', shade: { base: 0.6, amp: 0.34 } }),
  poly('saddle flutes', span(-0.1, -0.44, 9).flatMap((x) => Array.from({ length: 6 }, (_, k) => { const a = 30 + k * 20, b = a + 20, n = (a + b) / 2 * DEG; return faceOut([st.on(x, a, 0.002), st.on(x - 0.006, a, 0.002), st.on(x - 0.006, b, 0.002), st.on(x, b, 0.002)].map(M), [0, Math.cos(n), Math.sin(n)], { paint: 'stitch', sh: 0.6 }); })), FINE),
  ...SIDES.map((s) => fine('saddle spring', Array.from({ length: 25 }, (_, k) => [-0.42 + Math.cos(k / 24 * Math.PI * 8) * 0.026, s * 0.09 + Math.sin(k / 24 * Math.PI * 8) * 0.026, 0.695 + k / 24 * 0.09]), 0.006, 'chrome', { sides: 3 })),
  ...SIDES.map((s) => pipe('saddle rail', [[-0.03, s * 0.045, 0.765], [-0.2, s * 0.075, 0.735], [-0.45, s * 0.09, 0.7]], 0.011, 'dark')),
];

// ── The frame and the engine: a fore-and-aft V-twin in polished cases ───────────
const ENG = { x: 0.13, y: 0.27 };
function cylinder(name, lean) {
  const a = lean * DEG, at = (l, g = 0) => [ENG.x + Math.sin(a) * l, g, ENG.y + Math.cos(a) * l];
  return [
    pipe(name + ' barrel', [at(0.06), at(0.31)], 0.064, 'cast', { sides: 12 }),
    ...Array.from({ length: 7 }, (_, i) => pipe(name + ' fin', [at(0.115 + i * 0.028), at(0.123 + i * 0.028)], 0.092 + i * 0.001, 'alloy', { sides: 14, caps: 1, ...FINE })),
    pipe(name + ' head', [at(0.31), at(0.335)], 0.084, 'chrome', { sides: 14, caps: 1 }),
    pipe(name + ' cover', [at(0.33), at(0.375)], 0.062, 'chrome', { sides: 14, caps: 1 }),
    ...SIDES.map((s) => fine(name + ' pushrod', [at(0.08, s * 0.09), at(0.325, s * 0.07)], 0.009)),
    ...SIDES.map((s) => fine(name + ' bolt', [at(0.372, s * 0.03), at(0.388, s * 0.03)], 0.011, 'metal', { caps: 1 })),
  ];
}
const frame = [
  pipe('downtube', [[0.57, 0, 0.86], [0.42, 0, 0.42], [0.35, 0, 0.17]], 0.024, 'frame'),
  pipe('seat tube', [[-0.06, 0, 0.76], [-0.13, 0, 0.45], [-0.15, 0, 0.15]], 0.022, 'frame'),
  ...SIDES.map((s) => pipe('cradle', [[0.37, s * 0.03, 0.17], [0.3, s * 0.08, 0.105], [-0.14, s * 0.08, 0.105]], 0.018, 'frame')),
  // What it stands on with the lift off: two short polished runners under the cradle.
  ...SIDES.map((s) => pipe('runner', [[0.3, s * 0.085, 0.04], [0.26, s * 0.085, 0.012], [-0.04, s * 0.085, 0.012], [-0.08, s * 0.085, 0.04]], 0.012, 'chrome', { role: 'gear' })),
  ...SIDES.flatMap((s) => [0.22, 0.0].map((x) => fine('runner post', [[x, s * 0.085, 0.012], [x, s * 0.08, 0.1]], 0.009))),
  // The oil tank under the saddle's nose: a drum across the frame, green with chrome ends.
  turned('oil tank', [-0.1, 0, 0.585], 'g', [[-0.1, 0.088], [0.1, 0.088]], 'hull', 18),
  ...SIDES.map((s) => turned('oil tank end (' + sideName(s) + ')', [-0.1, 0, 0.585], 'g', [[s * 0.1, 0.092], [s * 0.112, 0.088], [s * 0.124, 0.05], [s * 0.126, 0.003]], 'chrome', 18)),
];
const engine = [
  poly('crankcase', box([ENG.x - 0.01, 0, ENG.y - 0.01], [0.44, 0.2, 0.22], 0.05, { paint: 'alloy' })),
  ...cylinder('front cylinder', 26), ...cylinder('rear cylinder', -26),
  ...SIDES.flatMap((s) => [
    turned('timing cover (' + sideName(s) + ')', [ENG.x + 0.09, 0, ENG.y - 0.01], 'g', [[s * 0.09, 0.094], [s * 0.122, 0.088], [s * 0.132, 0.074]], 'chrome', 20),
    poly('timing face (' + sideName(s) + ')', [disc([ENG.x + 0.09, s * 0.132, ENG.y - 0.01], 0.074, [0, s, 0], 20, { paint: 'alloy', sh: 0.9 }), disc([ENG.x + 0.09, s * 0.134, ENG.y - 0.01], 0.044, [0, s, 0], 16, { paint: 'chrome', sh: 1 })]),
    turned('gear cover (' + sideName(s) + ')', [ENG.x - 0.13, 0, ENG.y], 'g', [[s * 0.09, 0.068], [s * 0.118, 0.062], [s * 0.126, 0.05]], 'chrome', 18),
    poly('gear face (' + sideName(s) + ')', [disc([ENG.x - 0.13, s * 0.126, ENG.y], 0.05, [0, s, 0], 18, { paint: 'alloy', sh: 0.9 })]),
    poly('case screws (' + sideName(s) + ')', Array.from({ length: 6 }, (_, k) => disc([ENG.x + 0.09 + Math.cos(k * 60 * DEG) * 0.06, s * 0.1345, ENG.y - 0.01 + Math.sin(k * 60 * DEG) * 0.06], 0.006, [0, s, 0], 6, { paint: 'metal', sh: 0.5 })), FINE),
  ]),
  // The carburettor in the V, its trumpet on the right.
  fine('inlet', [[ENG.x, 0, ENG.y + 0.21], [ENG.x, 0.1, ENG.y + 0.23]], 0.026, 'alloy', { sides: 10 }),
  turned('trumpet', [ENG.x, 0, ENG.y + 0.232], 'g', [[0.1, 0.028], [0.125, 0.032], [0.145, 0.044]], 'chrome', 12, FINE),
  poly('trumpet mouth', [disc([ENG.x, 0.144, ENG.y + 0.232], 0.042, [0, 1, 0], 12, { paint: 'dark', sh: 0.2 })], FINE),
];
// A pipe each side, down off the front head and back along the hem to a fishtail.
const pipes = SIDES.flatMap((s) => {
  const { g, y } = PIPE;
  return [
    pipe('exhaust', bend([[0.27, s * 0.06, 0.56], [0.37, s * 0.12, 0.52], [0.4, s * 0.175, 0.38], [0.35, s * 0.21, 0.235], [0.2, s * g, y], [-0.1, s * g, y], [-0.8, s * g, y + 0.004]], 3), 0.026, 'chrome', { sides: 8 }),
    { kind: 'group', name: 'fishtail (' + sideName(s) + ')', xf: { t: [0, R(s * g / U), 0] }, parts: [{ kind: 'loft', name: 'fishtail', smooth: 1, sides: 14, section: 'ellipse', role: 'nacelle', paint: 'chrome',
      stations: [[-0.74, 0.027, 0.027], [-0.8, 0.042, 0.042], [-0.98, 0.043, 0.045], [-1.08, 0.03, 0.05], [-1.24, 0.013, 0.078]].map(([x, rg, rv]) => ({ f: R(x / U), rg: R(rg / U), rv: R(rv / U), rvT: R(rv / U), rvB: R(rv / U), cz: R((y + 0.008) / U + H0) })),
      capFore: { kind: 'flat', sh: 0.6 }, capAft: { kind: 'flat', sh: 0.12, paint: 'dark' } }] },
  ];
});

// ── The girder fork, the lamp, the bars ───────────────────────────────────────
const fork = [
  pipe('steering head', [[HEAD.x - 0.03, 0, 0.99], [HEAD.x + 0.02, 0, 0.8]], 0.032, 'frame', { sides: 10, caps: 1 }),
  ...SIDES.flatMap((s) => [
    pipe('fork blade', [[HEAD.x + 0.03, s * 0.07, 0.95], [HEAD.x + 0.09, s * 0.115, 0.82], [0.79, s * HUB.g, 0.62], [HUB.x, s * HUB.g, HUB.y]], 0.017, 'chrome', { sides: 8 }),
    pipe('fork stay', [[HEAD.x + 0.09, s * 0.07, 0.94], [HEAD.x + 0.145, s * 0.115, 0.8], [0.85, s * HUB.g, 0.6], [HUB.x + 0.012, s * HUB.g, HUB.y + 0.05]], 0.009, 'chrome', { sides: 6, ...FINE }),
    turned('fork hub (' + sideName(s) + ')', [HUB.x, 0, HUB.y], 'g', [[s * 0.15, 0.066], [s * 0.192, 0.064], [s * 0.206, 0.046]], 'chrome', 18),
    poly('fork hub face (' + sideName(s) + ')', [disc([HUB.x, s * 0.206, HUB.y], 0.046, [0, s, 0], 18, { paint: 'chrome', sh: 0.95 }), disc([HUB.x, s * 0.208, HUB.y], 0.022, [0, s, 0], 12, { paint: 'trim', sh: 0.95 })]),
    fine('lamp bracket', [[HEAD.x + 0.07, s * 0.085, 0.87], [LAMP.x - 0.06, s * 0.095, LAMP.y - 0.005]], 0.009),
  ]),
  ...[[0.95, 0.03], [0.82, 0.09]].map(([y, dx]) => pipe('fork link', [[HEAD.x + dx, -0.1, y], [HEAD.x + dx, 0.1, y]], 0.018, 'alloy', { sides: 8, caps: 1 })),
  // The fork spring, between the blades.
  fine('fork spring', Array.from({ length: 43 }, (_, k) => [HEAD.x + 0.07 + k / 42 * 0.075 + Math.cos(k / 42 * Math.PI * 14) * 0.026, Math.sin(k / 42 * Math.PI * 14) * 0.026, 0.91 - k / 42 * 0.18]), 0.007, 'chrome', { sides: 3 }),
];
const lamp = [
  turned('headlamp', [LAMP.x, 0, LAMP.y], 'x', [[0.02, LAMP.r], [-0.03, LAMP.r * 0.985], [-0.1, LAMP.r * 0.85], [-0.17, LAMP.r * 0.56], [-0.22, LAMP.r * 0.24], [-0.235, 0.004]], 'chrome', 20),
  turned('headlamp rim', [LAMP.x, 0, LAMP.y], 'x', [[0.014, LAMP.r + 0.005], [0.03, LAMP.r + 0.004], [0.036, LAMP.r - 0.012]], 'chrome', 20),
  turned('headlamp glass', [LAMP.x, 0, LAMP.y], 'x', [[0.034, LAMP.r - 0.01], [0.044, LAMP.r * 0.6], [0.048, LAMP.r * 0.05]], 'led', 20),
];
const bar = SIDES.flatMap((s) => [
  pipe('handlebar', bend([[HEAD.x - 0.02, 0, 1.02], [HEAD.x - 0.015, s * 0.09, 1.045], [HEAD.x - 0.05, s * 0.2, 1.082], GRIP.in.map((v, i) => (i === 1 ? s * v : v))], 3), 0.0125, 'chrome', { sides: 7 }),
  pipe('grip', [GRIP.in, GRIP.out].map(([x, g, y]) => [x, s * g, y]), 0.0185, 'grip', { sides: 10, caps: 1 }),
  fine('grip end', [[GRIP.out[0] + 0.004, s * (GRIP.out[1] - 0.002), GRIP.out[2]], [GRIP.out[0] - 0.01, s * (GRIP.out[1] + 0.004), GRIP.out[2] - 0.001]], 0.0215, 'chrome', { sides: 10, caps: 1 }),
  fine('lever', bend([[0.5, s * 0.275, 1.092], [0.49, s * 0.315, 1.085], [0.4, s * 0.352, 1.07], [0.345, s * 0.372, 1.066]], 2), 0.0065, 'chrome', { sides: 5 }),
  fine('mirror stalk', [[0.545, s * 0.22, 1.088], [0.56, s * 0.29, 1.16], [0.545, s * 0.325, 1.21]], 0.006),
  turned('mirror (' + sideName(s) + ')', [0.55, s * 0.33, 1.25], 'x', [[-0.012, 0.05], [0.008, 0.049], [0.03, 0.03], [0.036, 0.004]], 'chrome', 16, FINE),
  poly('mirror glass (' + sideName(s) + ')', [disc([0.5375, s * 0.33, 1.25], 0.046, [-1, 0, 0], 16, { paint: 'mirror', sh: 1 })], FINE),
]);
// Two dials on the fork's top link, tipped up at the rider.
const dialN = unit([-0.62, 0, 0.78]);
const dials = SIDES.flatMap((s) => {
  const c = [HEAD.x + 0.045, s * 0.056, 1.03], at = (d) => [c[0] + dialN[0] * d, c[1], c[2] + dialN[2] * d];
  return [fine('dial (' + sideName(s) + ')', [at(-0.045), at(0)], 0.05, 'chrome', { sides: 18, caps: 1 }),
    poly('dial face (' + sideName(s) + ')', [discAt(M(at(0.002)), 0.043 / U, dialN, 18, { paint: 'dialface', sh: 1 })], FINE)];
});
const fittings = [
  // The walnut plate over the bar clamp, in a brass frame: the seat draws the three keys on it (interior-courser.js).
  poly('switch plate', [...box([0.545, 0, 1.017], [0.078, 0.18, 0.014], 0.004, { paint: 'brass' }), ...box([0.545, 0, 1.0185], [0.07, 0.17, 0.013], 0.003, { paint: 'walnut' })], FINE),
  ...SIDES.flatMap((s) => [
    pipe('footpeg', [[PEG.x, s * 0.1, PEG.y - 0.01], [PEG.x, s * (PEG.g + 0.06), PEG.y - 0.01]], 0.013, 'chrome', { sides: 8, caps: 1 }),
    fine('peg rubber', [[PEG.x, s * (PEG.g - 0.055), PEG.y - 0.01], [PEG.x, s * (PEG.g + 0.052), PEG.y - 0.01]], 0.021, 'rubber', { sides: 8, caps: 1 }),
    fine(s > 0 ? 'brake pedal' : 'gear pedal', bend([[PEG.x - 0.02, s * 0.2, PEG.y - 0.05], [PEG.x + 0.1, s * 0.215, PEG.y - 0.07], [PEG.x + 0.19, s * 0.23, PEG.y - 0.03], [PEG.x + 0.2, s * 0.27, PEG.y - 0.025]], 2), 0.008, 'chrome', { sides: 5 }),
  ]),
  // The tail lamp: a chrome bullet on the rear wing, and the plate under it.
  turned('tail lamp', [-1.27, 0, 0.475], 'x', [[0.07, 0.006], [0.04, 0.026], [-0.01, 0.036], [-0.035, 0.034]], 'chrome', 14),
  turned('tail lens', [-1.27, 0, 0.475], 'x', [[-0.034, 0.031], [-0.05, 0.02], [-0.055, 0.003]], 'taillight', 14),
];
const coarse = [
  skinOf('coarse front', fw, 8, 10, { paint: 'hull', ...COARSE }), skinOf('coarse rear', rw, 8, 10, { paint: 'hull', ...COARSE }), skinOf('coarse tank', tk, 5, 8, { paint: 'hull', ...COARSE }),
  poly('coarse middle', [...box([0.13, 0, 0.38], [0.36, 0.18, 0.44], 0.05, { paint: 'alloy' }), ...boxAt(M([-0.25, 0, 0.81]), [0.5 / U, 0.24 / U, 0.08 / U], { paint: 'seat' }), ...box([0.8, 0, 0.9], [0.22, 0.19, 0.19], 0.05, { paint: 'chrome' }),
    disc([0.92, 0, 0.055], 0.14, [0, 0, -1], 10, { paint: 'glow', sh: 1 }), disc([-0.68, 0, 0.055], 0.18, [0, 0, -1], 10, { paint: 'glow', sh: 1 }), disc([0.913, 0, 0.9], 0.09, [1, 0, 0], 10, { paint: 'led', sh: 1 })], COARSE),
];

// The arms' numbers (hoverbike-lib.mjs riderArms) off the grips' middle.
const gm = M(GRIP.in.map((v, i) => (v + GRIP.out[i]) / 2)), BARS = { f: gm[0] + 0.056, back: 0.05, half: gm[1] / 1.06, h: gm[2] - 0.011 - 0.04, rise: 0.04 };
const LACQUER = { mat: 'pearl', tex: 'flake' };
finishBike({
  id: 'courser',
  kind: 'mesh',
  params: {
    name: 'Castellan Courser',
    note: 'CONCEPT, generated by scripts/shapes/concepts/courser.mjs (edit that, not this). A hover bike: two deep flowing wings that hide the repulsors, a girder fork, a chrome-sided tank and a polished V-twin in the open between them. 2.88 m long. docs/proposals/hover-bikes.md.',
    classFacts: { contactSize: 0.12, modelScale: 0.34, metres: 2.8 },
    groundPitch: 0, navLamps: null, rotors: [],
    lamps: [
      { at: M([0.95, 0, 0.9]).map((v) => R(v)), n: [1, 0, 0], rgb: '255,240,214', kind: 'steady' },
      { at: M([-1.325, 0, 0.475]).map((v) => R(v)), n: [-1, 0, 0], rgb: '255,40,40', kind: 'steady' },
      // The repulsors' light along each hem, close enough together to read as one line of light.
      ...[...[1.16, 1.04, 0.92, 0.8, 0.68].map((x) => [fw, x]), ...[-0.38, -0.5, -0.62, -0.74, -0.86, -0.98].map((x) => [rw, x])].flatMap(([B, x]) => SIDES.map((s) => (
        { at: M([x, s * (B.half(x) + 0.004), B.hem(x) - 0.012]).map((v) => R(v)), n: [0, s, 0], rgb: '60,200,184', kind: 'glow' }))),
    ],
    finish: 'satin',
    schemes: {
      racing: {},   // the paints below: green chrome. The other three are lacquer, each with its livery's own coat
      claret: { hull: { rgb: [112, 18, 34], ...LACQUER }, trim: { rgb: [236, 226, 204] }, seat: { rgb: [58, 32, 24] } },
      ivory: { hull: { rgb: [232, 224, 204], ...LACQUER }, trim: { rgb: [22, 62, 44] }, seat: { rgb: [26, 60, 44] } },
      midnight: { hull: { rgb: [18, 26, 58], ...LACQUER }, trim: { rgb: [198, 204, 214] }, seat: { rgb: [150, 116, 78] } },
    },
    paints: {
      hull: { rgb: [22, 62, 44], livery: 'base', mat: 0.5, plated: 1, tex: 'paint' },
      trim: { rgb: [236, 226, 204], livery: 'trim', tex: 'paint' },
      badge: { rgb: [18, 48, 36], livery: 'fixed', mat: 'gloss' },
      chrome: { rgb: [214, 218, 224], livery: 'fixed', mat: 'chrome' },
      alloy: { rgb: [186, 190, 194], livery: 'fixed', mat: 'polished', tex: 'brushed' },
      metal: { rgb: [150, 152, 156], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      cast: { rgb: [70, 74, 76], livery: 'fixed', mat: 'satin', tex: 'cast' },
      frame: { rgb: [22, 24, 25], livery: 'fixed', mat: 'gloss', tex: 'paint' },
      dark: { rgb: [18, 20, 22], livery: 'fixed', mat: 'matte', tex: 'cast' },
      seat: { rgb: [164, 122, 78], livery: 'fixed', mat: 'satin', tex: 'leather' },
      stitch: { rgb: [98, 68, 42], livery: 'fixed', mat: 'satin', tex: 'leather' },
      grip: { rgb: [112, 74, 44], livery: 'fixed', mat: 'satin', tex: 'leather' },
      rubber: { rgb: [24, 24, 26], livery: 'fixed', mat: 'rubber', tex: 'rubber' },
      brass: { rgb: [196, 160, 84], livery: 'fixed', mat: 'polished', tex: 'brushed' },
      walnut: { rgb: [44, 24, 13], livery: 'fixed', mat: 'gloss', tex: 'wood' },
      mirror: { rgb: [170, 186, 200], livery: 'fixed', mat: 'gloss' },
      dialface: { rgb: [236, 228, 206], livery: 'fixed', mat: 'matte' },
      led: { rgb: [255, 240, 214], livery: 'fixed', mat: 'matte' },
      taillight: { rgb: [226, 36, 40], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      glow: { rgb: [84, 226, 208], livery: 'fixed', mat: 'matte' },
      jacket: { rgb: [74, 48, 32], livery: 'fixed', mat: 'satin', tex: 'leather' },
      glove: { rgb: [92, 60, 38], livery: 'fixed', mat: 'satin', tex: 'leather' },
    },
    parts: [group('near', [...wings, ...tank, ...saddle, ...frame, ...engine, ...pipes, ...fork, ...lamp, ...bar, ...dials, ...fittings], FINE), ...coarse,
      riderArms(BARS, { shoulder: [-0.02, 0.075, 0.33] })],
  },
}, { lengthM: LENGTH_M, content: true });
