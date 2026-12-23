// The Brakk Hedgehog: a hover bike (docs/proposals/hover-bikes.md).
//
//   node scripts/shapes/concepts/hedgehog.mjs
//   then: npm run vehicles:bake
//
// ⚠ THIS OVERWRITES content/vehicle_models/mesh_hedgehog.json. Edit this file, not the mesh. To trace
// it against its reference, pick the vehicle hedgehog on the Modelshop's Reference page
// (/mesh-ref.html?ref=hedgehog).
//
// A rugged cruiser built the way Brakk builds everything: in armour plate, from freight parts. A
// ploughed fender leans out over the front pod on two thick arms; the hull is a faceted wedge under bolted
// plates, with a slatted intake across its face and a louvred scoop in each cheek, rising to a hump under the
// bars; the engine hangs in a tube frame below it, two finned cylinders and a round case a side, its headers
// swept back into a silencer behind a drilled heat shield; a stepped saddle; and an armoured pannier either
// side of the tail. A repulsor pod hangs at the nose and one at the tail, each on trailing arms with a
// big bolted hub, and it settles on the pods' own steel feet.
//
// The proportions are measured off the reference's side view (tools/mesh-gen/out/hedgehog), placed
// at 1.07 model units long, nose to +f: 3.0 m at the hover cars' scale.
//
// Frame: f fore, g right, h up.
import { FINE, COARSE, poly as polyRaw, faceOut, boxAt, discAt, emblem, tube, chamferBox, cylZ, bars, riderArms, finishBike } from './hoverbike-lib.mjs';
import { pod, group } from './hovercar-lib.mjs';

const LENGTH_M = 3.0;
// The bars: high enough to clear the hull's top, so the rider sees them (and riderArms holds them).
const BARS = { f: 0.12, h: 0.14, rise: 0.13, half: 0.17, back: 0.05 };
const steel = (name, pts, r = 0.006, sides = 6) => tube(name, pts, r, { role: 'nacelle', paint: 'metal', sh: 0.8, sides, ...FINE });
const bead = (name, pts) => tube(name, pts, 0.0032, { role: 'nacelle', paint: 'weld', sh: 0.7, sides: 5, ...FINE });
// ⚠ EVERY FACE SAYS WHICH WAY IS OUT. The renderer turns a face's normal away from its `cen`, and from the model's
// middle when it has none, which is wrong for anything bolted on away from the middle: the back of a pod's front
// wall came out lit as its front. faceOut winds a face outward, so its `cen` is a step behind it.
const seated = (f) => {
  let n = [0, 0, 0]; const c = [0, 0, 0], P = f.p;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    for (let k = 0; k < 3; k++) c[k] += a[k] / P.length;
  }
  const l = Math.hypot(...n) || 1;
  return { ...f, cen: c.map((v, k) => +(v - n[k] / l * 0.02).toFixed(4)) };
};
const poly = (name, faces, extra) => polyRaw(name, faces.map(seated), extra);
const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
  mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit: (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); },
};
const LR = [1, -1];
const flip = (s, p) => [p[0], p[1] * s, p[2]];
// How bright a face is baked, from the way it looks: top lit, a little more toward the nose.
const shOf = (n) => 0.6 + 0.24 * n[2] + 0.06 * n[0];

// AN ARMOUR PLATE bolted over four corners: raised `t`, set in by `gap` so the dark hull shows as the seam round it,
// with a bevel worn back to bare metal along every edge. `out` is roughly which way it faces.
const panel = (name, quad, out, { t = 0.006, gap = 0.004, bev = 0.0045, paint = 'hull', edge = 'worn', bolts = 0, extra } = {}) => {
  const mid = quad.reduce((a, q) => V.add(a, q, 1 / quad.length), [0, 0, 0]);
  let n = V.unit(V.cross(V.sub(quad[2], quad[0]), V.sub(quad[3 % quad.length], quad[1])));
  if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map((v) => -v);
  const inset = (d, up) => quad.map((q) => { const v = V.sub(q, mid), l = Math.hypot(...v) || 1; return V.add(V.add(mid, v, Math.max(0.2, 1 - d * 1.3 / l)), n, up); });
  const lo = inset(gap, -0.002), hi = inset(gap + bev, t), faces = [faceOut(hi, n, { paint, sh: shOf(n) })];
  for (let i = 0; i < quad.length; i++) {
    const j = (i + 1) % quad.length, o = V.unit(V.add(V.sub(V.mix(lo[i], lo[j], 0.5), mid), n, 0.02));
    faces.push(faceOut([lo[i], lo[j], hi[j], hi[i]], o, { paint: edge, sh: shOf(o) + 0.08 }));
  }
  const out2 = [poly(name, faces, extra)];
  if (bolts) out2.push(poly(name + ' bolts', inset(gap + bev + 0.008, t).map((q) => discAt(V.add(q, n, 0.0012), bolts, n, 6, { paint: 'metal', sh: 0.95 })), FINE));
  return out2;
};
// A solid through a run of outlines along the bike, each a list of [f, g, h] with the same count; flat facets, capped.
const facets = (name, rings, { paint = 'plate', extra } = {}) => {
  const mids = rings.map((r) => r.reduce((a, q) => V.add(a, q, 1 / r.length), [0, 0, 0])), faces = [], N = rings[0].length;
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < N; k++) {
    const q = [rings[i][k], rings[i + 1][k], rings[i + 1][(k + 1) % N], rings[i][(k + 1) % N]];
    const c = V.mix(V.mix(q[0], q[1], 0.5), V.mix(q[2], q[3], 0.5), 0.5), o = V.unit(V.sub(c, V.mix(mids[i], mids[i + 1], 0.5)));
    faces.push(faceOut(q, o, { paint, sh: shOf(o) }));
  }
  faces.push(faceOut(rings[0], V.sub(mids[0], mids[1]), { paint, sh: 0.66 }), faceOut(rings[rings.length - 1], V.sub(mids[mids.length - 1], mids[mids.length - 2]), { paint, sh: 0.5 }));
  return poly(name, faces, extra);
};
// A round boss facing out to the side: a chamfered drum with a bolt ring, for a hub, a crankcase cover or a pivot.
const boss = (name, [f, g, h], r, w, s, { paint = 'dark', cap = 'metal', n = 14, bolts = 6 } = {}) => {
  const at = (rr, gg) => Array.from({ length: n }, (_, k) => { const a = k / n * Math.PI * 2; return [f + Math.cos(a) * rr, s * gg, h + Math.sin(a) * rr]; });
  const R0 = at(r, g), R1 = at(r, g + w * 0.7), R2 = at(r * 0.84, g + w), R3 = at(r * 0.5, g + w), R4 = at(r * 0.44, g + w * 1.25), faces = [];
  const band = (A, B, k, extra, tilt) => { const a = (k + 0.5) / n * Math.PI * 2, o = [Math.cos(a), s * tilt, Math.sin(a)]; faces.push(faceOut([A[k], A[(k + 1) % n], B[(k + 1) % n], B[k]], o, { sh: 0.6 + 0.25 * o[2], ...extra })); };
  for (let k = 0; k < n; k++) { band(R0, R1, k, { paint }, 0); band(R1, R2, k, { paint: 'worn' }, 1); band(R2, R3, k, { paint }, 40); band(R3, R4, k, { paint: cap }, 1); }
  faces.push(faceOut(R4, [0, s, 0], { paint: cap, sh: 0.8 }));
  return [poly(name, faces), ...(bolts ? [poly(name + ' bolts', Array.from({ length: bolts }, (_, k) => { const a = (k + 0.5) / bolts * Math.PI * 2; return discAt([f + Math.cos(a) * r * 0.67, s * (g + w + 0.0014), h + Math.sin(a) * r * 0.67], r * 0.085, [0, s, 0], 6, { paint: 'metal', sh: 0.95 }); }), FINE)] : [])];
};
const pipe = (name, pts, r, paint = 'pipe', sides = 8, extra = {}) => tube(name, pts, r, { role: 'nacelle', paint, sh: 0.7, sides, ...extra });

// ── The hull: a faceted wedge from the nose to the saddle, in plates over a dark shell ──────
// Each station is half an outline: the top's edge, the shoulder, the waist and the sill, as [g, h], with `rake` how
// far the top leans back. The shell is what shows in the seams; the plates are bolted on its facets.
const HULL = [
  { f: 0.44, rake: 0.035, p: [[0.05, 0.126], [0.09, 0.108], [0.104, 0.052], [0.078, 0.004]] },
  { f: 0.35, rake: 0.012, p: [[0.06, 0.147], [0.116, 0.12], [0.136, 0.056], [0.1, 0.002]] },
  { f: 0.225, rake: 0, p: [[0.06, 0.166], [0.122, 0.132], [0.148, 0.066], [0.106, 0.008]] },
  { f: 0.115, rake: 0, p: [[0.052, 0.172], [0.106, 0.138], [0.126, 0.08], [0.088, 0.03]] },
  { f: 0.04, rake: 0, p: [[0.036, 0.152], [0.074, 0.132], [0.086, 0.092], [0.058, 0.052]] },
  { f: -0.01, rake: 0, p: [[0.026, 0.124], [0.048, 0.112], [0.054, 0.09], [0.036, 0.066]] },
];
const hTop = HULL.map((q) => q.p[0][1]);
const hp = (i, k, s = 1) => { const q = HULL[i], [g, h] = q.p[k]; return [q.f - q.rake * Math.max(0, h) / 0.126, g * s, h]; };
const ring = (i) => [...[0, 1, 2, 3].map((k) => hp(i, k)), ...[3, 2, 1, 0].map((k) => hp(i, k, -1))];
const hull = [
  facets('hull shell', HULL.map((_, i) => ring(i)), { paint: 'plate' }),
  ...LR.flatMap((s) => [0, 1, 2, 3].flatMap((i) => [
    ...panel('shoulder plate', [hp(i, 0, s), hp(i + 1, 0, s), hp(i + 1, 1, s), hp(i, 1, s)], [0, s, 1.2], { bolts: i < 3 ? 0.0036 : 0 }),
    // The second bay of the cheek is the scoop's.
    ...(i === 1 ? [] : panel('cheek plate', [hp(i, 1, s), hp(i + 1, 1, s), hp(i + 1, 2, s), hp(i, 2, s)], [0, s, 0.3], { t: 0.008, bolts: i < 3 ? 0.0038 : 0 })),
    ...panel('sill plate', [hp(i, 2, s), hp(i + 1, 2, s), hp(i + 1, 3, s), hp(i, 3, s)], [0, s, -0.6], { paint: 'plate' }),
  ])),
  ...[0, 1, 2, 3].flatMap((i) => panel('spine plate', [hp(i, 0), hp(i + 1, 0), hp(i + 1, 0, -1), hp(i, 0, -1)], [0, 0, 1], { t: i === 1 ? 0.011 : 0.006, gap: 0.004 })),
];
// The scoop in each cheek: a dark throat in a heavy frame, with slats raked back across it.
const scoop = LR.flatMap((s) => {
  const q = [hp(1, 1, s), hp(2, 1, s), hp(2, 2, s), hp(1, 2, s)], n = V.unit([0, s, 0.36]);
  const at = (u, v, o) => V.add(V.mix(V.mix(q[0], q[1], u), V.mix(q[3], q[2], u), v), n, o);
  const bar = (name, a, b, r) => pipe(name, [a, b], r, 'worn', 6);
  return [
    poly('scoop throat', [faceOut([at(0.06, 0.08, 0.001), at(0.94, 0.08, 0.001), at(0.94, 0.92, 0.001), at(0.06, 0.92, 0.001)], n, { paint: 'void', sh: 0.2 })]),
    bar('scoop frame', at(0.03, 0.05, 0.006), at(0.97, 0.05, 0.006), 0.007), bar('scoop frame', at(0.03, 0.95, 0.006), at(0.97, 0.95, 0.006), 0.007),
    bar('scoop frame', at(0.03, 0.05, 0.006), at(0.03, 0.95, 0.006), 0.007), bar('scoop frame', at(0.97, 0.05, 0.006), at(0.97, 0.95, 0.006), 0.007),
    ...[0.17, 0.33, 0.49, 0.65, 0.81].map((u) => poly('scoop slat', [
      faceOut([at(u + 0.06, 0.08, 0.002), at(u + 0.06, 0.92, 0.002), at(u - 0.03, 0.92, 0.012), at(u - 0.03, 0.08, 0.012)], V.add(n, [0.5, 0, 0]), { paint: 'plate', sh: 0.72 }),
      faceOut([at(u - 0.03, 0.08, 0.012), at(u - 0.03, 0.92, 0.012), at(u - 0.055, 0.92, 0.009), at(u - 0.055, 0.08, 0.009)], n, { paint: 'worn', sh: 0.8 })])),
  ];
});

// ── The face: the intake across it, a lamp either side and the badge ──────────────
// On the nose's own rake. `fx` is how far forward the face stands at a height.
const fx = (h, o = 0.003) => HULL[0].f - HULL[0].rake * Math.max(0, h) / 0.126 + o;
const NF = V.unit([1, 0, HULL[0].rake / 0.126]);
const onFace = (g, h, o) => [fx(h, o), g, h];
const face = [
  poly('grille', [faceOut([onFace(-0.062, 0.012), onFace(0.062, 0.012), onFace(0.062, 0.088), onFace(-0.062, 0.088)], NF, { paint: 'void', sh: 0.2 })]),
  ...[-0.05, -0.03, -0.01, 0.01, 0.03, 0.05].map((g) => poly('grille bar', [
    ...LR.map((k) => faceOut([onFace(g + k * 0.0055, 0.012, 0.003), onFace(g + k * 0.0055, 0.088, 0.003), onFace(g, 0.088, 0.013), onFace(g, 0.012, 0.013)], [0.5, k, 0], { paint: 'worn', sh: 0.76 }))])),
  pipe('grille frame', [onFace(-0.066, 0.008, 0.005), onFace(0.066, 0.008, 0.005), onFace(0.066, 0.092, 0.005), onFace(-0.066, 0.092, 0.005), onFace(-0.066, 0.008, 0.005)], 0.0065, 'metal', 6),
  ...LR.flatMap((s) => [
    ...boxedLamp([fx(0.07, 0.008), s * 0.084, 0.07]),
  ]),
  poly('badge', [discAt(onFace(0, 0.108, 0.005), 0.018, NF, 8, { paint: 'dark', sh: 0.6 }), ...emblem('brakk', [fx(0.108, 0.008), 0, 0.108], 0.015, { field: 'dark', mark: 'metal' })], FINE),
];
function boxedLamp([f, g, h]) {
  return [
    poly('lamp box', chamferBox([f - 0.01, g, h], [0.026, 0.032, 0.05], 0.006, { paint: 'dark' })),
    poly('headlamp', [faceOut([[f + 0.0035, g - 0.011, h - 0.018], [f + 0.0035, g + 0.011, h - 0.018], [f + 0.0035, g + 0.011, h + 0.018], [f + 0.0035, g - 0.011, h + 0.018]], [1, 0, 0], { paint: 'led', sh: 1 })]),
    ...[-0.007, 0.007].map((d) => pipe('lamp guard', [[f + 0.006, g - 0.014, h + d], [f + 0.006, g + 0.014, h + d]], 0.0022, 'metal', 4, FINE)),
  ];
}
// A low smoked screen ahead of the bars, in a steel hoop: under the rider's line of sight.
const SC = { f0: 0.215, f1: 0.165, h0: 0.176, h1: 0.222 };
const screen = [
  poly('screen', [[-1, -0.35], [-0.35, 0.35], [0.35, 1]].map(([a, b]) => {
    const x = (k) => (Math.abs(k) > 0.9 ? -0.022 : 0);
    return faceOut([[SC.f0 + x(a), a * 0.062, SC.h0 - 0.006], [SC.f0 + x(b), b * 0.062, SC.h0 - 0.006], [SC.f1 + x(b), b * 0.05, SC.h1], [SC.f1 + x(a), a * 0.05, SC.h1]], [1, (a + b) * 0.6, 0.8], { paint: 'visor', sh: 0.8 });
  })),
  steel('screen hoop', [[SC.f0 - 0.022, -0.062, SC.h0 - 0.008], [SC.f1 - 0.022, -0.05, SC.h1], [SC.f1, -0.0175, SC.h1], [SC.f1, 0.0175, SC.h1], [SC.f1 - 0.022, 0.05, SC.h1], [SC.f0 - 0.022, 0.062, SC.h0 - 0.008]], 0.0035),
];

// ── The fender: a plough of three plates leaning back over the front pod, on two thick arms ──
const FD = { g: [0.088, 0.158], h0: -0.172, h1: 0.012, f0: 0.545, lean: 0.075, sweep: 0.05 };
const fp = (g, t, o = 0) => { const a = Math.abs(g), sw = a > FD.g[0] ? FD.sweep * (a - FD.g[0]) / (FD.g[1] - FD.g[0]) : 0; return [FD.f0 - FD.lean * t - sw + o, g, FD.h0 + (FD.h1 - FD.h0) * t - (a > FD.g[0] ? 0.018 * t : 0)]; };
const fender = [
  ...[[-FD.g[1], -FD.g[0]], [-FD.g[0], FD.g[0]], [FD.g[0], FD.g[1]]].flatMap(([a, b]) => [
    poly('fender', [
      faceOut([fp(a, 0), fp(b, 0), fp(b, 1), fp(a, 1)], [1, a + b, 0.3], { paint: 'plate', sh: 0.7 }),
      faceOut([fp(a, 0, -0.014), fp(b, 0, -0.014), fp(b, 1, -0.014), fp(a, 1, -0.014)], [-1, 0, -0.3], { paint: 'dark', sh: 0.4 }),
      faceOut([fp(a, 1), fp(b, 1), fp(b, 1, -0.014), fp(a, 1, -0.014)], [0, 0, 1], { paint: 'worn', sh: 0.9 }),
      faceOut([fp(a, 0), fp(b, 0), fp(b, 0, -0.014), fp(a, 0, -0.014)], [0, 0, -1], { paint: 'worn', sh: 0.4 })]),
    ...panel('fender plate', [fp(a, 0.2), fp(b, 0.2), fp(b, 0.97), fp(a, 0.97)], [1, a + b, 0.3], { t: 0.006, bolts: 0.0042 }),
    // the cutting edge along its foot, bare steel
    ...panel('fender lip', [fp(a, 0.01), fp(b, 0.01), fp(b, 0.17), fp(a, 0.17)], [1, a + b, 0.3], { t: 0.009, gap: 0.001, paint: 'metal', edge: 'metal' }),
  ]),
  ...LR.map((s) => poly('fender end', [faceOut([fp(s * FD.g[1], 0), fp(s * FD.g[1], 1), fp(s * FD.g[1], 1, -0.014), fp(s * FD.g[1], 0, -0.014)], [0, s, 0], { paint: 'worn', sh: 0.7 })])),
  ...LR.flatMap((s) => [
    pipe('fender arm', [[0.34, s * 0.07, -0.02], [0.44, s * 0.075, -0.035], [0.49, s * 0.075, -0.07]], 0.013, 'metal'),
    pipe('fender strut', [[0.41, s * 0.11, -0.15], [0.515, s * 0.1, -0.13]], 0.01, 'pipe'),
  ]),
];

// ── The intake thrusters, one either side low on the nose: banded barrels with the blades showing ──
const IT = { g: 0.142, h: -0.034 };
const circle = (f, g, h, r, n = 12) => Array.from({ length: n + 1 }, (_, k) => { const a = k / n * Math.PI * 2; return [f, g + Math.cos(a) * r, h + Math.sin(a) * r]; });
const intakes = LR.flatMap((s) => [
  pod('intake thruster', s * IT.g, IT.h, [[0.415, 0.041], [0.405, 0.046], [0.33, 0.047], [0.325, 0.042], [0.25, 0.042], [0.215, 0.028]], { sides: 12, paint: 'plate', capFore: { kind: 'flat', sh: 0.12, paint: 'void' }, capAft: { kind: 'flat', sh: 0.4 } }),
  pipe('intake lip', circle(0.417, s * IT.g, IT.h, 0.041), 0.0065, 'metal', 6),
  ...[0.327, 0.25].map((f) => pipe('intake band', circle(f, s * IT.g, IT.h, 0.045), 0.004, 'worn', 5, FINE)),
  poly('intake blades', Array.from({ length: 9 }, (_, k) => {
    const a = k / 9 * Math.PI * 2, b = a + 0.42, q = (r, t, o) => [0.4165 + o, s * IT.g + Math.cos(t) * r, IT.h + Math.sin(t) * r];
    return faceOut([q(0.01, a, 0.002), q(0.035, a, 0.002), q(0.035, b, 0.0005), q(0.01, b, 0.0005)], [1, 0, 0], { paint: 'metal', sh: 0.6 });
  }), FINE),
  poly('intake hub', [discAt([0.42, s * IT.g, IT.h], 0.011, [1, 0, 0], 8, { paint: 'dark', sh: 0.5 })], FINE),
]);

// ── The middle: the frame, the engine in it, and its pipes ─────────────────────────
// Two finned cylinders a side leaning apart, on a case with a round cover; the headers sweep down and back.
const fins = (name, f, s, lean) => {
  const at = (t) => [f + lean * t, s * (0.082 + 0.012 * t), -0.075 + 0.105 * t], out = [];
  out.push(poly(name + ' barrel', chamferBox(at(0.5), [0.05, 0.056, 0.1], 0.008, { paint: 'dark' })));
  for (let k = 0; k < 7; k++) { const c = at(k / 7 + 0.05); out.push(poly(name + ' fin', boxAt(c, [0.078, 0.082, 0.0055], { paint: 'metal' }), k % 2 ? FINE : undefined)); }
  out.push(poly(name + ' head', chamferBox(at(1.02), [0.07, 0.074, 0.018], 0.005, { paint: 'plate' })));
  return out;
};
const middle = [
  poly('crankcase', chamferBox([-0.02, 0, -0.1], [0.3, 0.17, 0.085], 0.024, { paint: 'dark' })),
  poly('engine block', chamferBox([0.0, 0, -0.02], [0.24, 0.1, 0.12], 0.02, { paint: 'dark' })),
  // The block between the nose and the front pod, so the nose doesn't float.
  poly('nose block', chamferBox([0.29, 0, -0.035], [0.22, 0.17, 0.09], 0.02, { paint: 'dark' })),
  ...LR.flatMap((s) => [
    ...fins('front cylinder', 0.062, s, 0.03), ...fins('rear cylinder', -0.052, s, -0.03),
    ...boss('case cover', [0.03, 0.086, -0.108], 0.042, 0.022, s), ...boss('clutch cover', [-0.075, 0.086, -0.1], 0.034, 0.018, s, { bolts: 5 }),
    // The frame: a rail under the hull to the tail, a cradle under the engine, and a brace across them.
    pipe('frame rail', [[0.2, s * 0.108, 0.0], [0.09, s * 0.112, 0.05], [-0.1, s * 0.1, 0.062], [-0.3, s * 0.085, 0.055]], 0.0095, 'dark'),
    pipe('frame cradle', [[0.22, s * 0.09, -0.06], [0.13, s * 0.1, -0.142], [-0.16, s * 0.1, -0.142], [-0.25, s * 0.088, -0.03], [-0.3, s * 0.085, 0.05]], 0.0095, 'dark'),
    pipe('frame brace', [[-0.1, s * 0.1, 0.06], [-0.165, s * 0.1, -0.02], [-0.21, s * 0.092, -0.085]], 0.007, 'dark', 6, FINE),
    // The headers, off the front of each cylinder, crossing down into the silencer.
    pipe('header', [[0.105, s * 0.1, 0.0], [0.142, s * 0.126, -0.018], [0.142, s * 0.146, -0.075], [0.1, s * 0.152, -0.128], [0.02, s * 0.152, -0.142], [-0.06, s * 0.15, -0.142]], 0.0125),
    pipe('header', [[-0.02, s * 0.115, 0.0], [0.004, s * 0.14, -0.02], [0.0, s * 0.154, -0.07], [-0.03, s * 0.156, -0.115], [-0.085, s * 0.152, -0.135]], 0.0115),
    pipe('silencer', [[-0.05, s * 0.15, -0.14], [-0.075, s * 0.15, -0.14]], 0.02, 'pipe', 10),
    pipe('silencer', [[-0.072, s * 0.15, -0.14], [-0.212, s * 0.15, -0.14]], 0.026, 'metal', 10),
    pipe('silencer tip', [[-0.21, s * 0.15, -0.14], [-0.236, s * 0.156, -0.137]], 0.018, 'pipe', 10),
    poly('silencer mouth', [discAt([-0.2368, s * 0.156, -0.137], 0.014, [-1, 0, 0], 10, { paint: 'void', sh: 0.15 })], FINE),
    // The heat shield over it, drilled in two rows.
    ...panel('heat shield', [[-0.075, s * 0.1775, -0.156], [-0.205, s * 0.1775, -0.156], [-0.205, s * 0.1775, -0.12], [-0.075, s * 0.1775, -0.12]], [0, s, 0], { t: 0.004, gap: 0, bev: 0.003, paint: 'metal', edge: 'metal' }),
    poly('shield holes', [0, 1, 2, 3, 4, 5, 6].flatMap((k) => [-0.146, -0.13].map((h, j) => discAt([-0.09 - k * 0.0165 + j * 0.006, s * 0.1823, h], 0.0045, [0, s, 0], 6, { paint: 'void', sh: 0.15 }))), FINE),
    steel('oil line', [[0.03, s * 0.12, -0.075], [0.012, s * 0.134, -0.03], [0.0, s * 0.11, 0.03]], 0.0032, 5),
    steel('oil line', [[0.21, s * 0.1, -0.01], [0.16, s * 0.118, 0.01], [0.1, s * 0.112, 0.036]], 0.004, 5),
  ]),
];

// ── The saddle: on from the hull, dipped, stepping up to a pillion pad ─────────────
const pad = (f, rg, rvT, rvB, cz, boxy) => ({ f, rg, rvT, rvB, cz, boxy });
const saddle = [
  { kind: 'loft', name: 'saddle', sides: 16, section: 'super', role: 'body', paint: 'seat', shade: { base: 0.55, amp: 0.3 },
    stations: [pad(0.0, 0.056, 0.02, 0.022, 0.112, 0.6), pad(-0.05, 0.088, 0.025, 0.03, 0.1, 0.7), pad(-0.14, 0.104, 0.028, 0.03, 0.092, 0.75), pad(-0.205, 0.104, 0.034, 0.03, 0.106, 0.75), pad(-0.232, 0.096, 0.036, 0.03, 0.128, 0.7)],
    capFore: { kind: 'flat', sh: 0.5 }, capAft: { kind: 'flat', sh: 0.4 } },
  { kind: 'loft', name: 'pillion', sides: 16, section: 'super', role: 'body', paint: 'seat', shade: { base: 0.55, amp: 0.3 },
    stations: [pad(-0.236, 0.07, 0.022, 0.02, 0.16, 0.7), pad(-0.26, 0.09, 0.03, 0.024, 0.163, 0.8), pad(-0.37, 0.09, 0.028, 0.024, 0.166, 0.8), pad(-0.4, 0.074, 0.018, 0.02, 0.166, 0.7)],
    capFore: { kind: 'flat', sh: 0.5 }, capAft: { kind: 'flat', sh: 0.4 } },
  // The stitched rolls across both, and the pan they sit on.
  ...[-0.085, -0.12, -0.155].map((f) => tube('saddle seam', [[f, -0.094, 0.112], [f, -0.05, 0.1212], [f, 0.05, 0.1212], [f, 0.094, 0.112]], 0.0022, { role: 'nacelle', paint: 'dark', sh: 0.35, sides: 4, ...FINE })),
  ...[-0.29, -0.32, -0.35].map((f) => tube('pillion seam', [[f, -0.08, 0.184], [f, -0.045, 0.1935], [f, 0.045, 0.1935], [f, 0.08, 0.184]], 0.0022, { role: 'nacelle', paint: 'dark', sh: 0.35, sides: 4, ...FINE })),
  poly('saddle pan', chamferBox([-0.13, 0, 0.068], [0.2, 0.17, 0.02], 0.006, { paint: 'plate' })),
];

// ── The tail: a plated spine under the pillion, a pannier either side, the light and the plate ──
const TB = { f0: -0.525, f1: -0.25 }, PN = { f0: -0.5, f1: -0.265, g0: 0.086, g1: 0.172, h0: -0.03, h1: 0.132 };
const bf = TB.f0;
// A pannier's outline at `f`, `k` how much it's drawn in: a slab with its outer edges cut off, wider at the shoulder.
const pan = (f, s, k = 0) => [[PN.g0, PN.h1 - k], [PN.g1 - 0.03 - k, PN.h1 - k], [PN.g1 - k, PN.h1 - 0.032 - k], [PN.g1 - 0.008 - k, PN.h0 + 0.034 + k], [PN.g1 - 0.034 - k, PN.h0 + k], [PN.g0, PN.h0 + k]].map(([g, h]) => [f, s * g, h]);
const tail = [
  poly('tail spine', chamferBox([(TB.f0 + TB.f1) / 2, 0, 0.066], [TB.f1 - TB.f0, 0.172, 0.16], 0.02, { paint: 'plate' })),
  ...panel('tail deck', [[-0.41, 0.07, 0.146], [-0.518, 0.07, 0.146], [-0.518, -0.07, 0.146], [-0.41, -0.07, 0.146]], [0, 0, 1], { t: 0.01, bolts: 0.0038 }),
  // A grab rail round the back of it.
  steel('grab rail', [[-0.4, 0.078, 0.145], [-0.42, 0.08, 0.176], [-0.51, 0.07, 0.182], [-0.53, 0.05, 0.18], [-0.53, -0.05, 0.18], [-0.51, -0.07, 0.182], [-0.42, -0.08, 0.176], [-0.4, -0.078, 0.145]], 0.0055, 6),
  poly('tail light', [faceOut([[bf - 0.004, -0.07, 0.106], [bf - 0.004, 0.07, 0.106], [bf - 0.004, 0.07, 0.124], [bf - 0.004, -0.07, 0.124]], [-1, 0, 0], { paint: 'taillight', sh: 1 })]),
  pipe('tail light frame', [[bf - 0.003, -0.074, 0.101], [bf - 0.003, 0.074, 0.101], [bf - 0.003, 0.074, 0.129], [bf - 0.003, -0.074, 0.129], [bf - 0.003, -0.074, 0.101]], 0.0038, 'dark', 5, FINE),
  ...LR.flatMap((s) => {
    const o = PN.g1 + 0.001, mid = (PN.f0 + PN.f1) / 2, L = [[PN.f1 - 0.012, mid + 0.004], [mid - 0.004, PN.f0 + 0.012]];
    return [
      facets('pannier', [pan(PN.f1 + 0.0, s, 0.014), pan(PN.f1 - 0.014, s), pan(PN.f0 + 0.014, s), pan(PN.f0, s, 0.014)], { paint: 'plate' }),
      // Two plates on its flank, one on its shoulder, and the lid overhanging both.
      ...L.flatMap(([a, b]) => panel('pannier plate', [[a, s * (o - 0.002), 0.094], [b, s * (o - 0.002), 0.094], [b, s * (o - 0.009), 0.008], [a, s * (o - 0.009), 0.008]], [0, s, 0], { t: 0.009, bev: 0.008, bolts: 0.0036 })),
      ...panel('pannier shoulder', [[PN.f1 - 0.016, s * (PN.g1 - 0.03), PN.h1], [PN.f0 + 0.016, s * (PN.g1 - 0.03), PN.h1], [PN.f0 + 0.016, s * PN.g1, PN.h1 - 0.032], [PN.f1 - 0.016, s * PN.g1, PN.h1 - 0.032]], [0, s, 1], { t: 0.006, gap: 0.002 }),
      ...panel('pannier lid', [[PN.f1 - 0.006, s * PN.g0, PN.h1], [PN.f0 + 0.006, s * PN.g0, PN.h1], [PN.f0 + 0.006, s * (PN.g1 - 0.026), PN.h1], [PN.f1 - 0.006, s * (PN.g1 - 0.026), PN.h1]], [0, 0, 1], { t: 0.01, gap: 0 }),
      // The straps down over the lid, each with its buckle.
      ...[mid + 0.058, mid - 0.058].flatMap((f) => [
        poly('strap', [
          faceOut([[f - 0.007, s * (o + 0.0085), 0.098], [f + 0.007, s * (o + 0.0085), 0.098], [f + 0.007, s * (o + 0.0015), 0.0], [f - 0.007, s * (o + 0.0015), 0.0]], [0, s, 0], { paint: 'seat', sh: 0.6 }),
          faceOut([[f - 0.007, s * (PN.g1 - 0.028), PN.h1 + 0.0125], [f + 0.007, s * (PN.g1 - 0.028), PN.h1 + 0.0125], [f + 0.007, s * (o + 0.0085), 0.098], [f - 0.007, s * (o + 0.0085), 0.098]], [0, s, 1], { paint: 'seat', sh: 0.7 })], FINE),
        poly('buckle', boxAt([f, s * (o + 0.0095), 0.062], [0.02, 0.005, 0.016], { paint: 'metal' }), FINE)]),
    ];
  }),
];

// ── The pods: an armoured repulsor at the nose and one at the tail, on trailing arms ────────
// The outline across a pod, cut off at its shoulders and drawn in at the foot; light spills out of the slot round it.
const across = (f, w, h0, h1, k = 0) => [[w * 0.62 - k, h1 - k], [w - k, h1 - 0.03 - k], [w - k, h0 + 0.026 + k], [w * 0.86 - k, h0 + k]];
const podRing = (f, w, h0, h1, k) => { const q = across(f, w, h0, h1, k); return [...q.map(([g, h]) => [f, g, h]), ...q.slice().reverse().map(([g, h]) => [f, -g, h])]; };
const repulsorPod = (name, f0, f1, w, h0, h1, discs) => [
  facets(name, [podRing(f1, w * 0.84, h0 + 0.012, h1 - 0.014, 0.004), podRing(f1 - 0.028, w, h0, h1, 0), podRing(f0 + 0.028, w, h0, h1, 0), podRing(f0, w * 0.84, h0 + 0.012, h1 - 0.014, 0.004)], { paint: 'dark' }),
  ...LR.flatMap((s) => [
    ...panel(name + ' shoulder', [[f1 - 0.03, s * w * 0.6, h1], [f0 + 0.03, s * w * 0.6, h1], [f0 + 0.03, s * w, h1 - 0.03], [f1 - 0.03, s * w, h1 - 0.03]], [0, s, 1], { t: 0.007, bolts: 0.0036 }),
    // the coil's slot along each flank, lit, behind three guards
    poly(name + ' coil', [faceOut([[f1 - 0.045, s * (w + 0.0012), h0 + 0.027], [f0 + 0.045, s * (w + 0.0012), h0 + 0.027], [f0 + 0.045, s * (w + 0.0012), h0 + 0.037], [f1 - 0.045, s * (w + 0.0012), h0 + 0.037]], [0, s, 0], { paint: 'glow', sh: 1 })]),
    ...[0.25, 0.5, 0.75].map((t) => poly(name + ' guard', boxAt([f1 - 0.045 + (f0 - f1 + 0.09) * t, s * (w + 0.002), h0 + 0.032], [0.012, 0.007, 0.02], { paint: 'worn' }), FINE)),
    // the steel foot it stands on
    poly(name + ' foot', chamferBox([(f0 + f1) / 2, s * w * 0.72, h0 - 0.006], [(f1 - f0) * 0.86, 0.03, 0.014], 0.004, { paint: 'metal' })),
  ]),
  ...discs.flatMap(([f, g, r]) => [
    poly(name + ' rim', cylZ([f, g], r, h0 - 0.007, h0 + 0.004, 16, { paint: 'metal', sh: 0.6 })),
    poly(name + ' disc', [discAt([f, g, h0 - 0.0085], r * 0.84, [0, 0, -1], 16, { paint: 'glow', sh: 1 })]),
    poly(name + ' hub', [discAt([f, g, h0 - 0.0095], r * 0.3, [0, 0, -1], 10, { paint: 'metal', sh: 0.6 })], FINE),
  ]),
];
const FP = { f0: 0.2, f1: 0.44, w: 0.118, h0: -0.192, h1: -0.094 }, RP = { f0: -0.5, f1: -0.25, w: 0.15, h0: -0.192, h1: -0.094 };
const under = [
  ...repulsorPod('front pod', FP.f0, FP.f1, FP.w, FP.h0, FP.h1, [[0.32, 0, 0.082]]),
  ...repulsorPod('rear pod', RP.f0, RP.f1, RP.w, RP.h0, RP.h1, [[-0.375, 0.072, 0.06], [-0.375, -0.072, 0.06]]),
  // The arms that carry them: a heavy link each side with a hub at the pod's end.
  ...LR.flatMap((s) => [
    pipe('front arm', [[0.2, s * 0.09, -0.075], [0.255, s * 0.104, -0.088], [0.3, s * 0.106, -0.086]], 0.016, 'plate'),
    ...boss('front hub', [0.3, 0.1, -0.09], 0.034, 0.026, s, { paint: 'plate' }),
    pipe('rear arm', [[-0.15, s * 0.092, -0.1], [-0.25, s * 0.116, -0.075], [-0.355, s * 0.124, -0.066]], 0.018, 'plate'),
    ...boss('rear hub', [-0.365, 0.108, -0.066], 0.045, 0.034, s, { paint: 'plate', bolts: 8 }),
    // a damper from the frame down to each hub: a steel rod in a coil
    pipe('damper', [[-0.27, s * 0.115, 0.03], [-0.345, s * 0.13, -0.052]], 0.0065, 'metal', 6),
    ...[0.25, 0.4, 0.55, 0.7].map((t) => { const c = V.mix([-0.27, s * 0.115, 0.03], [-0.345, s * 0.13, -0.052], t); return pipe('damper coil', [V.add(c, [0.004, 0, 0.0045]), V.add(c, [-0.004, 0, -0.0045])], 0.0135, 'hazard', 8, FINE); }),
  ]),
];

// ── The close-up wear: the fuel cap, mirrors, a hazard band, the plate, weld beads and chipped paint ──
// All of it is near detail only (the `near` group), so the far bike pays nothing for it.
const bolt = (c, n, r = 0.0042) => discAt([c[0] + n[0] * 0.0012, c[1] + n[1] * 0.0012, c[2] + n[2] * 0.0012], r, n, 6, { paint: 'metal', sh: 0.95 });
// Paint knocked off to bare metal: a ragged patch lying on a plate's face, a hair proud of it. `u`, `v` run along the face.
const chip = (c, n, u, v, r, seed) => faceOut(Array.from({ length: 7 }, (_, k) => {
  const a = k / 7 * Math.PI * 2, w = r * (0.25 + 0.7 * Math.abs(Math.sin(seed * 12.9 + k * 78.2)));
  return V.add(V.add(V.add(c, n, 0.0009), u, Math.cos(a) * w * 1.7), v, Math.sin(a) * w * 0.7);
}), n, { paint: 'chip', sh: 0.85 });
// The footpegs, where the rider's feet go (hover-bikes.js `rider.pegs` is the tread's middle; change both together):
// a hinged steel bar each side off a bracket on the frame, a rubber tread on top.
const PEGS = { f: -0.03, g: 0.175, h: -0.03 };
const pegs = [1, -1].flatMap((s) => [
  steel('peg bracket', [[PEGS.f, s * 0.1, PEGS.h + 0.035], [PEGS.f, s * 0.13, PEGS.h + 0.01], [PEGS.f, s * (PEGS.g - 0.035), PEGS.h - 0.004]], 0.007),
  tube('footpeg', [[PEGS.f, s * (PEGS.g - 0.035), PEGS.h - 0.004], [PEGS.f, s * (PEGS.g + 0.035), PEGS.h - 0.004]], 0.009, { role: 'nacelle', paint: 'metal', sh: 0.8, sides: 8, ...FINE }),
  poly('peg tread', boxAt([PEGS.f, s * PEGS.g, PEGS.h + 0.006], [0.022, 0.066, 0.006], { paint: 'rubber' }), FINE),
]);
const DECK = hTop[2] + 0.0065;   // the top of the spine plate at the filler
const wear = [
  poly('fuel cap', [...cylZ([0.165, 0], 0.021, DECK - 0.004, DECK + 0.007, 12, { paint: 'metal', bottom: false }), discAt([0.165, 0, DECK + 0.0078], 0.0115, [0, 0, 1], 10, { paint: 'dark', sh: 0.5 }),
    ...boxAt([0.165, 0, DECK + 0.0095], [0.004, 0.019, 0.004], { paint: 'metal' })], FINE),
  // The back of the tail: a hazard band in chevrons across its foot, and the plate under the light.
  poly('hazard band', Array.from({ length: 6 }, (_, k) => {
    const g0 = -0.066 + k * 0.022, g1 = g0 + 0.022, x = bf - 0.0025, dg = 0.008;
    return faceOut([[x, g0 - dg / 2, 0.006], [x, g1 - dg / 2, 0.006], [x, g1 + dg / 2, 0.028], [x, g0 + dg / 2, 0.028]], [-1, 0, 0], { paint: k % 2 ? 'dark' : 'hazard', sh: 0.8 });
  }), FINE),
  poly('plate', [faceOut([[bf - 0.0035, -0.048, 0.042], [bf - 0.0035, 0.048, 0.042], [bf - 0.0035, 0.048, 0.086], [bf - 0.0035, -0.048, 0.086]], [-1, 0, 0], { paint: 'plateface', sh: 0.85 }),
    ...[-0.038, 0.038].map((g) => bolt([bf - 0.004, g, 0.079], [-1, 0, 0], 0.003)),
    // The registration as bars of stencil, which reads as lettering at a bike's distance.
    ...[-0.03, -0.018, -0.006, 0.01, 0.022, 0.034].map((g) => faceOut([[bf - 0.0045, g - 0.004, 0.051], [bf - 0.0045, g + 0.004, 0.051], [bf - 0.0045, g + 0.004, 0.07], [bf - 0.0045, g - 0.004, 0.07]], [-1, 0, 0], { paint: 'dark', sh: 0.6 }))], FINE),
  // Mirrors on stalks off the bars, far enough out to clear the rider's hands.
  ...LR.flatMap((s) => [
    steel('mirror stalk', [[BARS.f - 0.02, s * 0.15, BARS.h + BARS.rise + 0.005], [BARS.f - 0.012, s * 0.178, BARS.h + BARS.rise + 0.025], [BARS.f - 0.008, s * 0.186, BARS.h + BARS.rise + 0.038]], 0.003),
    poly('mirror', [...chamferBox([BARS.f - 0.004, s * 0.192, BARS.h + BARS.rise + 0.048], [0.009, 0.034, 0.02], 0.003, { paint: 'dark' }),
      faceOut([[BARS.f - 0.0088, s * 0.177, BARS.h + BARS.rise + 0.04], [BARS.f - 0.0088, s * 0.207, BARS.h + BARS.rise + 0.04], [BARS.f - 0.0088, s * 0.207, BARS.h + BARS.rise + 0.056], [BARS.f - 0.0088, s * 0.177, BARS.h + BARS.rise + 0.056]], [-1, 0, 0], { paint: 'mirror', sh: 1 })], FINE),
  ]),
  // The weld along the hull's chine and round the nose block, the way Brakk leaves it.
  ...LR.flatMap((s) => [bead('chine weld', [0, 1, 2, 3, 4].map((i) => hp(i, 2, s))), bead('nose weld', [[0.4, s * 0.0855, -0.01], [0.18, s * 0.0855, -0.01]])]),
  // Chips where a boot, a kerb and a garage wall have had it: on the fender most, then the panniers.
  poly('chips', [
    ...[[-0.05, 0.42, 0.012], [0.03, 0.3, 0.016], [0.062, 0.7, 0.008], [-0.02, 0.86, 0.009], [-0.07, 0.62, 0.007], [0.045, 0.55, 0.006]].map(([g, t, r], i) => { const n = V.unit([1, 0, FD.lean / (FD.h1 - FD.h0)]); return chip(V.add(fp(g, t), n, 0.006), n, [0, 1, 0], V.unit([-n[2], 0, n[0]]), r, i + 1); }),
    ...LR.flatMap((s) => [[-0.3, 0.03, 0.009], [-0.345, 0.075, 0.006], [-0.47, 0.026, 0.011], [-0.42, 0.08, 0.006]].map(([f, h, r], i) => { const g = PN.g1 - 0.001 + 0.009 - 0.007 * (0.094 - h) / 0.086, n = V.unit([0, s, -0.081]); return chip([f, s * g, h], n, [1, 0, 0], [0, 0, 1], r, i + 9 + s); })),
  ], FINE),
];

// ── Far away: the same masses with none of the detail ─────────────────────────────
const coarse = [
  facets('coarse hull', [0, 2, 3, 5].map((i) => ring(i)), { paint: 'hull', extra: COARSE }),
  poly('coarse', [
    ...chamferBox([-0.0, 0, -0.06], [0.3, 0.19, 0.17], 0.03, { paint: 'dark' }),
    ...chamferBox([-0.385, 0, 0.055], [0.26, 0.34, 0.165], 0.03, { paint: 'hull' }),
    ...chamferBox([0.32, 0, -0.145], [0.24, 0.236, 0.1], 0.025, { paint: 'dark' }), ...chamferBox([-0.375, 0, -0.145], [0.25, 0.3, 0.1], 0.025, { paint: 'dark' }),
    ...boxAt([-0.13, 0, 0.095], [0.24, 0.19, 0.05], { paint: 'seat' }), ...boxAt([-0.32, 0, 0.165], [0.16, 0.17, 0.045], { paint: 'seat' }),
    faceOut([fp(-FD.g[1], 0), fp(FD.g[1], 0), fp(FD.g[1], 1), fp(-FD.g[1], 1)], [1, 0, 0.3], { paint: 'hull', sh: 0.7 }), faceOut([fp(-FD.g[1], 0), fp(FD.g[1], 0), fp(FD.g[1], 1), fp(-FD.g[1], 1)], [-1, 0, -0.3], { paint: 'dark', sh: 0.4 }),
  ], COARSE)];

finishBike({
  id: 'hedgehog',
  kind: 'mesh',
  params: {
    name: 'Brakk Hedgehog',
    note: 'CONCEPT, generated by scripts/shapes/concepts/hedgehog.mjs (edit that, not this). A hover bike: a plated cruiser on an armoured repulsor pod at the nose and one at the tail, with a ploughed fender, intake thrusters, a finned engine in a tube frame, a stepped saddle and two panniers. 3.0 m long. docs/proposals/hover-bikes.md.',
    // The hover cars' scale (metres a unit, the drawn scale), so a bike stands true beside a car.
    classFacts: { contactSize: 0.13, modelScale: 0.34, metres: 2.9 },
    groundPitch: 0,
    navLamps: null,
    // No fans to spin: the discs are drawn lit.
    rotors: [],
    lamps: [
      { at: [0.2875, -0.158, 0.1], n: [0, -1, 0], rgb: '255,55,55', kind: 'steady' },
      { at: [0.2875, 0.158, 0.1], n: [0, 1, 0], rgb: '60,255,95', kind: 'steady' },
      { at: [-0.537, 0, 0.18], n: [-1, 0, 0], rgb: '255,255,255', kind: 'strobe' },
      { at: [0.433, 0.084, 0.07], n: [1, 0, 0], rgb: '236,244,255', kind: 'steady' },
      { at: [0.433, -0.084, 0.07], n: [1, 0, 0], rgb: '236,244,255', kind: 'steady' },
      { at: [-0.531, 0, 0.115], n: [-1, 0, 0], rgb: '255,40,40', kind: 'steady' },
    ],
    finish: 'satin',
    paints: {
      // Olive drab, worn. The plate is the same paint a shade darker, as it came from a different batch.
      hull: { rgb: [104, 102, 62], livery: 'base', mat: 'satin', tex: 'cast' },
      plate: { rgb: [66, 66, 44], livery: 'trim', mat: 'satin', tex: 'cast' },
      // A plate's bevel, rubbed through the paint to the primer and the steel; a dark hole; the smoked screen.
      worn: { rgb: [106, 104, 84], livery: 'fixed', mat: 0.12, tex: 'cast' },
      void: { rgb: [8, 9, 9], livery: 'fixed', mat: 'matte' },
      visor: { rgb: [26, 32, 34], livery: 'fixed', mat: 'gloss' },
      // The close-up wear (above): paint chipped to the steel, the hazard band, the plate and the mirror glass.
      chip: { rgb: [84, 80, 68], livery: 'fixed', mat: 0.2, tex: 'cast' },
      hazard: { rgb: [212, 164, 34], livery: 'fixed', mat: 'satin', tex: 'paint' },
      plateface: { rgb: [214, 210, 192], livery: 'fixed', mat: 'satin', tex: 'paint' },
      mirror: { rgb: [170, 186, 200], livery: 'fixed', mat: 'gloss' },
      dark: { rgb: [30, 32, 30], livery: 'fixed', mat: 'matte', tex: 'cast' },
      metal: { rgb: [150, 152, 150], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      pipe: { rgb: [104, 84, 68], livery: 'fixed', mat: 'exhaust', tex: 'cast' },
      weld: { rgb: [118, 124, 140], livery: 'fixed', mat: 'bare', tex: 'cast' },
      seat: { rgb: [34, 28, 24], livery: 'fixed', mat: 'satin', tex: 'leather' },
      rubber: { rgb: [24, 24, 26], livery: 'fixed', mat: 'rubber', tex: 'rubber' },
      led: { rgb: [236, 244, 255], livery: 'fixed', mat: 'matte' },
      taillight: { rgb: [232, 34, 38], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      glow: { rgb: [150, 215, 255], livery: 'fixed', mat: 'matte' },
      // The rider's, seen only from the seat (riderArms).
      jacket: { rgb: [52, 56, 50], livery: 'fixed', mat: 'matte', tex: 'leather' },
      glove: { rgb: [36, 30, 26], livery: 'fixed', mat: 'satin', tex: 'leather' },
    },
    parts: [group('near', [...hull, ...scoop, ...face, ...screen, ...fender, ...intakes, ...middle, ...saddle, ...tail, ...under, ...wear, ...pegs,
      ...bars(BARS)], FINE), ...coarse, riderArms(BARS)],
  },
}, { lengthM: LENGTH_M, content: true });
