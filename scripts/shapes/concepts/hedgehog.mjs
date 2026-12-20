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
// hinged fender leans out over the front disc; the hull rises from a flat face with a grille, two lamps and
// the badge to a hump under the bars, an intake thruster either side below it; the engine sits low with the
// exhausts run back along it; a dipped saddle; and at the tail an armoured box, which is the luggage.
// One repulsor disc at the nose and a pair at the tail lift it, and it settles on skids. The weld beads show, as on the Wolverine.
//
// The proportions are measured off the reference's side view (tools/mesh-gen/out/hedgehog), placed
// at 1.07 model units long, nose to +f: 3.0 m at the hover cars' scale.
//
// Frame: f fore, g right, h up.
import { FINE, COARSE, poly, faceOut, boxAt, discAt, emblem, tube, chamferBox, tiltedBox, repulsor, skids, bars, riderArms, finishBike } from './hoverbike-lib.mjs';
import { pod, group } from './hovercar-lib.mjs';

const LENGTH_M = 3.0;
// The bars: high enough to clear the hull's top, so the rider sees them (and riderArms holds them).
const BARS = { f: 0.12, h: 0.14, rise: 0.13, half: 0.17, back: 0.05 };
const steel = (name, pts, r = 0.006, sides = 6) => tube(name, pts, r, { role: 'nacelle', paint: 'metal', sh: 0.8, sides, ...FINE });
const bead = (name, pts) => tube(name, pts, 0.0032, { role: 'nacelle', paint: 'weld', sh: 0.7, sides: 5, ...FINE });
// A plate with its top long edges beaded, the way Brakk leaves its welds.
const plated = (name, c, s, { paint = 'hull', bev = 0.018 } = {}) => {
  const [cf, cg, ch] = c, [sf, sg, sh] = s, f0 = cf - sf / 2, f1 = cf + sf / 2;
  const g = sg / 2 - Math.min(bev, sg * 0.45) * 0.5, h = ch + sh / 2 - Math.min(bev, sh * 0.45) * 0.5;
  return [poly(name, chamferBox(c, s, bev, { paint })),
    ...[1, -1].map((k) => bead(name + ' bead', [[f0, cg + k * (g + 0.002), h + 0.002], [f1, cg + k * (g + 0.002), h + 0.002]]))];
};

// ── The hull: one plated body from the nose to the saddle ──────────────────────────
// Boxy sections, so it reads as plate rather than a fairing. The top rises from the nose to a hump
// under the bars and falls away into the saddle; it narrows from the cheeks to the rider's knees.
const HULL = [
  { f: 0.425, rg: 0.105, cz: 0.07, rvT: 0.062, rvB: 0.058, boxy: 0.85 },
  { f: 0.405, rg: 0.128, cz: 0.074, rvT: 0.07, rvB: 0.066, boxy: 0.85 },
  { f: 0.3, rg: 0.142, cz: 0.08, rvT: 0.076, rvB: 0.072, boxy: 0.8 },
  { f: 0.2, rg: 0.136, cz: 0.09, rvT: 0.08, rvB: 0.075, boxy: 0.75 },
  { f: 0.12, rg: 0.12, cz: 0.098, rvT: 0.078, rvB: 0.068, boxy: 0.7 },
  { f: 0.05, rg: 0.092, cz: 0.096, rvT: 0.056, rvB: 0.05, boxy: 0.65 },
  { f: -0.005, rg: 0.062, cz: 0.092, rvT: 0.032, rvB: 0.034, boxy: 0.6 },
];
const N0 = HULL[0], nf = N0.f + 0.002;
const hull = [
  { kind: 'loft', name: 'hull', sides: 24, section: 'super', role: 'body', paint: 'hull', shade: { base: 0.58, amp: 0.38 }, stations: HULL,
    capFore: { kind: 'flat', sh: 0.66 }, capAft: { kind: 'flat', sh: 0.4 } },
  // An armour plate stood proud on each cheek, and a spine plate down the top to the hump.
  ...[1, -1].flatMap((s) => plated('cheek plate', [0.27, s * 0.146, 0.074], [0.22, 0.012, 0.09], { paint: 'plate', bev: 0.004 })),
  poly('spine plate', chamferBox([0.25, 0, 0.154], [0.3, 0.09, 0.012], 0.004, { paint: 'plate' }), FINE),
];

// ── The face: the grille, two lamps and the badge on the hull's flat front ──────────
const face = [
  poly('grille', [faceOut([[nf, -0.08, 0.03], [nf, 0.08, 0.03], [nf, 0.08, 0.085], [nf, -0.08, 0.085]], [1, 0, 0], { paint: 'dark', sh: 0.45 })]),
  ...[0.04, 0.0525, 0.065, 0.0775].map((h) => steel('louvre', [[nf + 0.003, -0.076, h], [nf + 0.003, 0.076, h]], 0.0035, 4)),
  ...[0.072, -0.072].flatMap((g) => [
    poly('headlamp', [discAt([nf + 0.002, g, 0.112], 0.021, [1, 0, 0], 14, { paint: 'led', sh: 1 })], FINE),
    steel('headlamp rim', Array.from({ length: 15 }, (_, k) => { const a = k / 14 * Math.PI * 2; return [nf + 0.002, g + Math.cos(a) * 0.023, 0.112 + Math.sin(a) * 0.023]; }), 0.004),
  ]),
  poly('badge', [faceOut([[nf + 0.001, -0.026, 0.094], [nf + 0.001, 0.026, 0.094], [nf + 0.001, 0.026, 0.13], [nf + 0.001, -0.026, 0.13]], [1, 0, 0], { paint: 'dark', sh: 0.6 }),
    ...emblem('brakk', [nf + 0.002, 0, 0.112], 0.017, { field: 'dark', mark: 'metal' })], FINE),
];

// ── The fender: one plate leaning back over the front disc, on two steel arms ───────
const fender = [
  poly('fender', tiltedBox([0.5, 0, -0.06], [0.02, 0.3, 0.17], 0.4, { paint: 'plate' })),
  ...[1, -1].map((s) => steel('fender arm', [[0.43, s * 0.13, -0.11], [0.51, s * 0.13, -0.09]], 0.008)),
  ...[1, -1].map((s) => bead('fender bead', [[0.53, s * 0.152, -0.14], [0.47, s * 0.152, 0.01]])),
];

// ── The intake thrusters, one either side under the nose ──────────────────────────
const intakes = [1, -1].flatMap((s) => [
  pod('intake thruster', s * 0.15, -0.035, [[0.43, 0.036], [0.42, 0.05], [0.3, 0.053], [0.2, 0.046], [0.16, 0.026]], { sides: 12, paint: 'hull', capFore: { kind: 'flat', sh: 0.2, paint: 'dark' }, capAft: { kind: 'flat', sh: 0.4 } }),
  poly('intake mouth', [discAt([0.432, s * 0.15, -0.035], 0.03, [1, 0, 0], 12, { paint: 'dark', sh: 0.15 })], FINE),
  steel('intake ring', Array.from({ length: 13 }, (_, k) => { const a = k / 12 * Math.PI * 2; return [0.433, s * 0.15 + Math.cos(a) * 0.036, -0.035 + Math.sin(a) * 0.036]; }), 0.0045),
]);

// ── The middle: the engine low down, its cylinder banks and fins, the exhausts ─────
const ENGINE = { c: [-0.01, 0, -0.05], s: [0.42, 0.18, 0.16] };
const middle = [
  poly('engine', chamferBox(ENGINE.c, ENGINE.s, 0.03, { paint: 'dark' })),
  // The block between the nose and the front housing, so the nose doesn't float.
  poly('nose block', chamferBox([0.31, 0, -0.035], [0.22, 0.16, 0.09], 0.02, { paint: 'dark' })),
  ...[1, -1].map((s) => pod('cylinder bank', s * 0.105, -0.05, [[0.1, 0.028], [0.08, 0.052], [-0.12, 0.052], [-0.14, 0.028]], { sides: 12, paint: 'metal', capFore: { kind: 'flat', sh: 0.6 }, capAft: { kind: 'flat', sh: 0.4 } })),
  ...[1, -1].flatMap((s) => [0.05, 0, -0.05, -0.1].map((f) => steel('cooling fin', [[f, s * 0.158, -0.095], [f, s * 0.158, -0.005]], 0.003, 4))),
  // The exhausts: two pipes a side, out of the bank and back under the saddle to the tail.
  ...[1, -1].flatMap((s) => [
    tube('exhaust', [[0.06, s * 0.13, -0.09], [0.0, s * 0.14, -0.125], [-0.28, s * 0.14, -0.125], [-0.33, s * 0.135, -0.11]], 0.015, { role: 'nacelle', paint: 'pipe', sh: 0.7, sides: 8 }),
    tube('exhaust', [[0.0, s * 0.125, -0.08], [-0.05, s * 0.16, -0.1], [-0.26, s * 0.16, -0.1]], 0.012, { role: 'nacelle', paint: 'pipe', sh: 0.7, sides: 8, ...FINE }),
  ]),
];

// ── The saddle: on from the hull, dipped, rising to the box behind ─────────────────
const saddle = [
  { kind: 'loft', name: 'saddle', sides: 16, section: 'super', role: 'body', paint: 'seat', shade: { base: 0.55, amp: 0.3 },
    stations: [
      { f: 0.0, rg: 0.064, rvT: 0.02, rvB: 0.022, cz: 0.112, boxy: 0.6 },
      { f: -0.05, rg: 0.098, rvT: 0.025, rvB: 0.03, cz: 0.1, boxy: 0.7 },
      { f: -0.14, rg: 0.115, rvT: 0.028, rvB: 0.03, cz: 0.092, boxy: 0.75 },
      { f: -0.22, rg: 0.115, rvT: 0.03, rvB: 0.03, cz: 0.115, boxy: 0.75 },
      { f: -0.265, rg: 0.105, rvT: 0.03, rvB: 0.03, cz: 0.14, boxy: 0.7 },
    ],
    capFore: { kind: 'flat', sh: 0.5 }, capAft: { kind: 'flat', sh: 0.4 } },
  // The frame under it, from the hull back to the box.
  ...[1, -1].map((s) => steel('frame rail', [[0.02, s * 0.075, 0.06], [-0.14, s * 0.095, 0.055], [-0.27, s * 0.095, 0.06]], 0.008)),
  ...[1, -1].map((s) => steel('frame drop', [[-0.14, s * 0.095, 0.055], [-0.16, s * 0.09, 0.03]], 0.007)),
];

// ── The tail: the armoured box, its lid, straps and light, with a pod either side ───
const BOX = { c: [-0.4, 0, 0.068], s: [0.26, 0.26, 0.19] };
const bf = BOX.c[0] - BOX.s[0] / 2;
const tail = [
  ...plated('luggage box', BOX.c, BOX.s, { bev: 0.025 }),
  poly('box lid', chamferBox([-0.4, 0, 0.169], [0.272, 0.272, 0.018], 0.006, { paint: 'plate' })),
  ...[-0.35, -0.45].map((f) => steel('strap', [[f, -0.132, 0.0], [f, -0.137, 0.179], [f, 0.137, 0.179], [f, 0.132, 0.0]], 0.005, 4)),
  poly('tail light', [faceOut([[bf - 0.003, -0.09, 0.1], [bf - 0.003, 0.09, 0.1], [bf - 0.003, 0.09, 0.122], [bf - 0.003, -0.09, 0.122]], [-1, 0, 0], { paint: 'taillight', sh: 1 })]),
  ...[1, -1].map((s) => poly('box handle', boxAt([-0.4, s * 0.134, 0.06], [0.08, 0.012, 0.02], { paint: 'metal' }), FINE)),
  // The round pods low on each side of the tail, which carry the rear discs' coils.
  ...[1, -1].map((s) => pod('coil pod', s * 0.15, -0.06, [[-0.3, 0.025], [-0.32, 0.046], [-0.46, 0.046], [-0.48, 0.025]], { sides: 12, paint: 'hull', capFore: { kind: 'flat', sh: 0.6 }, capAft: { kind: 'flat', sh: 0.4 } })),
];

// ── Under it: the housings and their discs, one at the nose and a pair at the tail, and the skids ──
const under = [
  ...plated('front housing', [0.32, 0, -0.12], [0.24, 0.26, 0.08], { bev: 0.02 }),
  ...repulsor('front repulsor', [0.32, -0.16], 0.1),
  ...plated('rear housing', [-0.38, 0, -0.125], [0.27, 0.3, 0.09], { bev: 0.02 }),
  ...[1, -1].flatMap((s) => repulsor('rear repulsor', [-0.38, -0.17], 0.068, { g: s * 0.075, n: 14 })),
  ...skids(0.4, -0.5, 0.12, -0.205, { posts: [[0.24, -0.16], [-0.27, -0.17]] }),
];

// ── The close-up wear: bolts, vents, the fuel cap, mirrors, a hazard band, the plate, chipped edges ──
// Brakk bolts its plate on rather than hiding the fixings, and an owned bike gets knocked about. All of it
// is near detail only (the `near` group), so the far bike pays nothing for it.
const bolt = (c, n, r = 0.0042) => discAt([c[0] + n[0] * 0.0012, c[1] + n[1] * 0.0012, c[2] + n[2] * 0.0012], r, n, 6, { paint: 'metal', sh: 0.95 });
const chip = (c, n, w, h) => {   // a scuff to bare metal, a hair proud of the face it's on
  const [nf, ng, nh] = n, o = 0.0009, p = [c[0] + nf * o, c[1] + ng * o, c[2] + nh * o];
  const u = Math.abs(nh) > 0.5 ? [1, 0, 0] : [0, 0, 1], v = Math.abs(nh) > 0.5 ? [0, 1, 0] : (Math.abs(ng) > 0.5 ? [1, 0, 0] : [0, 1, 0]);
  const at = (a, b) => [p[0] + u[0] * a + v[0] * b, p[1] + u[1] * a + v[1] * b, p[2] + u[2] * a + v[2] * b];
  return faceOut([at(-h / 2, -w / 2), at(-h / 2, w / 2), at(h / 2, w / 2 * 0.7), at(h / 2, -w / 2 * 0.8)], n, { paint: 'chip', sh: 0.9 });
};
// The footpegs, where the rider's feet go (hover-bikes.js `rider.pegs` is the tread's middle; change both together):
// a hinged steel bar each side off a bracket on the frame, a rubber tread on top.
const PEGS = { f: -0.03, g: 0.175, h: -0.03 };
const pegs = [1, -1].flatMap((s) => [
  steel('peg bracket', [[PEGS.f, s * 0.1, PEGS.h + 0.035], [PEGS.f, s * 0.13, PEGS.h + 0.01], [PEGS.f, s * (PEGS.g - 0.035), PEGS.h - 0.004]], 0.007),
  tube('footpeg', [[PEGS.f, s * (PEGS.g - 0.035), PEGS.h - 0.004], [PEGS.f, s * (PEGS.g + 0.035), PEGS.h - 0.004]], 0.009, { role: 'nacelle', paint: 'metal', sh: 0.8, sides: 8, ...FINE }),
  poly('peg tread', boxAt([PEGS.f, s * PEGS.g, PEGS.h + 0.006], [0.022, 0.066, 0.006], { paint: 'rubber' }), FINE),
]);
const wear = [
  // Bolts round each cheek plate, and down both edges of the spine plate.
  poly('cheek bolts', [1, -1].flatMap((s) => [0.17, 0.22, 0.27, 0.32, 0.37].flatMap((f) => [0.036, 0.112].map((h) => bolt([f, s * 0.1521, h], [0, s, 0])))), FINE),
  poly('spine bolts', [1, -1].flatMap((s) => [0.115, 0.18, 0.245, 0.31, 0.375].map((f) => bolt([f, s * 0.037, 0.1601], [0, 0, 1], 0.0036))), FINE),
  // Three intake slots let into the spine ahead of the hump, and the fuel cap behind them.
  poly('spine vents', [0.3, 0.325, 0.35].flatMap((f) => boxAt([f, 0, 0.1606], [0.009, 0.05, 0.0018], { paint: 'dark', sh: 0.3 })), FINE),
  poly('fuel cap', [discAt([0.19, 0, 0.1612], 0.019, [0, 0, 1], 12, { paint: 'metal', sh: 0.9 }), discAt([0.19, 0, 0.1622], 0.011, [0, 0, 1], 10, { paint: 'dark', sh: 0.5 }),
    ...boxAt([0.19, 0, 0.1632], [0.004, 0.018, 0.0024], { paint: 'metal' })], FINE),
  // Bolts along the luggage box's sides and the housings' flanks.
  poly('box bolts', [1, -1].flatMap((s) => [-0.5, -0.45, -0.4, -0.35, -0.3].flatMap((f) => [-0.012, 0.15].map((h) => bolt([f, s * 0.1301, h], [0, s, 0])))), FINE),
  poly('housing bolts', [1, -1].flatMap((s) => [
    ...[0.23, 0.29, 0.35, 0.41].map((f) => bolt([f, s * 0.1301, -0.12], [0, s, 0], 0.0036)),
    ...[-0.48, -0.42, -0.36, -0.3].map((f) => bolt([f, s * 0.1501, -0.125], [0, s, 0], 0.0036)),
  ]), FINE),
  // The back of the box: a hazard band in chevrons across its foot, and the plate under the tail light.
  poly('hazard band', Array.from({ length: 10 }, (_, k) => {
    const g0 = -0.11 + k * 0.022, g1 = g0 + 0.022, x = bf - 0.0035, dg = 0.008;
    return faceOut([[x, g0, 0.012], [x, g1, 0.012], [x, g1 + dg, 0.036], [x, g0 + dg, 0.036]], [-1, 0, 0], { paint: k % 2 ? 'dark' : 'hazard', sh: 0.8 });
  }), FINE),
  poly('plate', [faceOut([[bf - 0.0035, -0.048, 0.046], [bf - 0.0035, 0.048, 0.046], [bf - 0.0035, 0.048, 0.088], [bf - 0.0035, -0.048, 0.088]], [-1, 0, 0], { paint: 'plateface', sh: 0.85 }),
    ...[-0.038, 0.038].map((g) => bolt([bf - 0.004, g, 0.081], [-1, 0, 0], 0.003)),
    // The registration as bars of stencil, which reads as lettering at a bike's distance.
    ...[-0.03, -0.018, -0.006, 0.01, 0.022, 0.034].map((g) => faceOut([[bf - 0.0045, g - 0.004, 0.054], [bf - 0.0045, g + 0.004, 0.054], [bf - 0.0045, g + 0.004, 0.072], [bf - 0.0045, g - 0.004, 0.072]], [-1, 0, 0], { paint: 'dark', sh: 0.6 }))], FINE),
  // Mirrors on stalks off the bars, far enough out to clear the rider's hands.
  ...[1, -1].flatMap((s) => [
    steel('mirror stalk', [[BARS.f - 0.02, s * 0.15, BARS.h + BARS.rise + 0.005], [BARS.f - 0.012, s * 0.178, BARS.h + BARS.rise + 0.025], [BARS.f - 0.008, s * 0.186, BARS.h + BARS.rise + 0.038]], 0.003),
    poly('mirror', [...chamferBox([BARS.f - 0.004, s * 0.192, BARS.h + BARS.rise + 0.048], [0.009, 0.034, 0.02], 0.003, { paint: 'dark' }),
      faceOut([[BARS.f - 0.0088, s * 0.177, BARS.h + BARS.rise + 0.04], [BARS.f - 0.0088, s * 0.207, BARS.h + BARS.rise + 0.04], [BARS.f - 0.0088, s * 0.207, BARS.h + BARS.rise + 0.056], [BARS.f - 0.0088, s * 0.177, BARS.h + BARS.rise + 0.056]], [-1, 0, 0], { paint: 'mirror', sh: 1 })], FINE),
  ]),
  // Paint knocked off where a boot, a kerb and a garage wall have had it.
  poly('chips', [
    ...[1, -1].flatMap((s) => [chip([0.372, s * 0.1525, 0.03], [0, s, 0], 0.016, 0.01), chip([0.19, s * 0.1525, 0.108], [0, s, 0], 0.022, 0.007)]),
    chip([-0.29, 0.1305, 0.15], [0, 1, 0], 0.018, 0.009), chip([-0.47, -0.1305, -0.005], [0, -1, 0], 0.024, 0.008),
    chip([0.4, 0.03, 0.1606], [0, 0, 1], 0.012, 0.018), chip([-0.36, -0.06, 0.1785], [0, 0, 1], 0.02, 0.01),
  ], FINE),
];

// ── Far away: the same masses with none of the detail ─────────────────────────────
const coarse = [poly('coarse', [
  ...chamferBox([0.22, 0, 0.09], [0.42, 0.26, 0.15], 0.03, { paint: 'hull' }), ...chamferBox(ENGINE.c, ENGINE.s, 0.03, { paint: 'dark' }),
  ...chamferBox(BOX.c, BOX.s, 0.025, { paint: 'hull' }),
  ...chamferBox([0.32, 0, -0.12], [0.24, 0.26, 0.08], 0.02, { paint: 'hull' }), ...chamferBox([-0.38, 0, -0.125], [0.27, 0.3, 0.09], 0.02, { paint: 'hull' }),
  ...boxAt([-0.13, 0, 0.1], [0.27, 0.2, 0.05], { paint: 'seat' }),
], COARSE)];

finishBike({
  id: 'hedgehog',
  kind: 'mesh',
  params: {
    name: 'Brakk Hedgehog',
    note: 'CONCEPT, generated by scripts/shapes/concepts/hedgehog.mjs (edit that, not this). A hover bike: a plated cruiser on a repulsor disc at the nose and a pair at the tail, with a leaning fender, intake thrusters, a low engine, a dipped saddle and an armoured luggage box. 3.0 m long. docs/proposals/hover-bikes.md.',
    // The hover cars' scale (metres a unit, the drawn scale), so a bike stands true beside a car.
    classFacts: { contactSize: 0.13, modelScale: 0.34, metres: 2.9 },
    groundPitch: 0,
    navLamps: null,
    // No fans to spin: the discs are drawn lit.
    rotors: [],
    lamps: [
      { at: [0.3, -0.153, 0.074], n: [0, -1, 0], rgb: '255,55,55', kind: 'steady' },
      { at: [0.3, 0.153, 0.074], n: [0, 1, 0], rgb: '60,255,95', kind: 'steady' },
      { at: [-0.531, 0, 0.16], n: [-1, 0, 0], rgb: '255,255,255', kind: 'strobe' },
      { at: [0.428, 0.072, 0.112], n: [1, 0, 0], rgb: '236,244,255', kind: 'steady' },
      { at: [0.428, -0.072, 0.112], n: [1, 0, 0], rgb: '236,244,255', kind: 'steady' },
      { at: [-0.532, 0, 0.111], n: [-1, 0, 0], rgb: '255,40,40', kind: 'steady' },
    ],
    finish: 'satin',
    paints: {
      // Olive drab, worn. The plate is the same paint a shade darker, as it came from a different batch.
      hull: { rgb: [92, 98, 62], livery: 'base', mat: 'satin', tex: 'paint' },
      plate: { rgb: [74, 80, 52], livery: 'trim', mat: 'satin', tex: 'cast' },
      // The close-up wear (above): paint chipped to the steel, the hazard band, the plate and the mirror glass.
      chip: { rgb: [128, 126, 118], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      hazard: { rgb: [212, 164, 34], livery: 'fixed', mat: 'satin', tex: 'paint' },
      plateface: { rgb: [214, 210, 192], livery: 'fixed', mat: 'satin', tex: 'paint' },
      mirror: { rgb: [170, 186, 200], livery: 'fixed', mat: 'gloss' },
      dark: { rgb: [30, 32, 30], livery: 'fixed', mat: 'matte', tex: 'cast' },
      metal: { rgb: [150, 152, 150], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      pipe: { rgb: [96, 86, 78], livery: 'fixed', mat: 'bare', tex: 'cast' },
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
    parts: [group('near', [...hull, ...face, ...fender, ...intakes, ...middle, ...saddle, ...tail, ...under, ...wear, ...pegs,
      ...bars(BARS)], FINE), ...coarse, riderArms(BARS)],
  },
}, { lengthM: LENGTH_M, content: true });
