// The Castellan Regent: writes content/vehicle_models/mesh_regent.json.
//
//   node scripts/shapes/concepts/regent.mjs
//   then: npm run vehicles:bake
//
// A two-seat mini VTOL built as a coachbuilt coupe (docs/proposals/hover-cars.md): an oval mouth in a chrome
// ring between two round lamps set in the noses of the wings, a long bonnet with a power bulge, the cab two
// thirds of the way back and a roof that falls in one curve to a small tail. The four fans are inside the
// wings, which the cabin states with the body: all you see of them is the gills on top and the light underneath.
//
// ⚠ THIS OVERWRITES THE JSON. Edit this file, not the mesh in the Modelshop.
//
// Two bodies in one file. Everything fine is `minDetail: 1`; a coarse body with `maxDetail: 0`
// stands in at range. The class's shared machinery (fans, jets, feet, doors) is hovercar-lib.mjs.
//
// Frame: f fore, g right, h up, in the units of client/shared/cabin-regent.js, which states the body,
// the glass, the doors and the ducts once for this file and the cockpit both.
import { hoverCarKit, emblem, FINE, COARSE, poly, range, faceOut, discAt, R, pod, tube, mirror, group, quad, DEG } from './hovercar-lib.mjs';
const { REGENT: C } = await import('../../../client/shared/cabin-regent.js');

// Green-tinted glass, as old coachbuilt cars had.
const GLASS = [16, 26, 22];
const K = hoverCarKit(C, { glassTint: GLASS });
const { at, patch, alongF, roundF, LR } = K;
const ST = C.stations, D = C.ducts, DR = C.door;
const chrome = (name, pts, r = 0.0045) => tube(name, pts, r, { role: 'nacelle', paint: 'chrome', sh: 0.9, sides: 6, ...FINE });

// ── The body ────────────────────────────────────────────────────────────────────
const body = K.body({
  note: 'The shell. The glass is the loft\'s own faces, glazed (cabin-regent.js). Seams, louvres, lamps and chrome are separate parts laid a hair proud of it.',
  low: { f: [-0.82, 0.82], a: [240, 300] },
  // The mouth: the nose's own flat end, dark, inside the chrome ring.
  capFore: { kind: 'flat', sh: 0.2, paint: 'duct' },
  capAft: { kind: 'flat', sh: 0.5, paint: 'hull' },
});

// ── The bonnet: a power bulge down the middle and a row of louvres either side ──
const bonnet = [
  group('power bulge', [pod('power bulge', 0, 0, [[0.74, 0.004], [0.66, 0.02], [0.50, 0.03], [0.30, 0.034], [0.16, 0.03]].map(([f, r]) => [f, r, at(f, 90)[2] - r * 0.35, r * 2.6]), { sides: 10, paint: 'hull', role: 'body', shade: { base: 0.7, amp: 0.3 } })], FINE),
  ...LR((A, side) => [
    poly('bonnet louvres (' + side + ')', range(0.52, 0.24, 9).map((f) => quad(at(f + 0.011, A(52), 0.002), at(f - 0.011, A(52), 0.002), at(f - 0.011, A(66), 0.006), at(f + 0.011, A(66), 0.006), { paint: 'duct', sh: 0.3 })), FINE),
    // The bonnet's shut line: it's one piece from the cowl forward, hinged at the nose.
    tube('bonnet seam (' + side + ')', alongF(range(0.16, 0.80, 10), A(24), 0.003), 0.0024, { role: 'nacelle', paint: 'seam', sh: 0.4, sides: 4, ...FINE }),
  ]),
  tube('cowl seam', roundF(0.165, range(24, 156, 14), 0.003), 0.0024, { role: 'nacelle', paint: 'seam', sh: 0.4, sides: 4, ...FINE }),
];

// ── The wings: one arch of skin over each fan (C.wings) ─────────────────────────
// A smooth curve through the stated stations, so the wing has no corner where a station is.
const curve = (rows, f) => {
  const n = rows.length, down = rows[0][0] > rows[n - 1][0];
  let i = 0; while (i < n - 2 && (down ? f < rows[i + 1][0] : f > rows[i + 1][0])) i++;
  const A = rows[Math.max(0, i - 1)], B = rows[i], E = rows[i + 1], F = rows[Math.min(n - 1, i + 2)], w = E[0] - B[0], t = Math.max(0, Math.min(1, (f - B[0]) / w));
  return B.map((v, k) => {
    if (!k) return f;
    const m0 = A === B ? (E[k] - B[k]) / w : (E[k] - A[k]) / (E[0] - A[0]), m1 = F === E ? (E[k] - B[k]) / w : (F[k] - B[k]) / (F[0] - B[0]);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * w * m0 + (3 * t2 - 2 * t3) * E[k] + (t3 - t2) * w * m1;
  });
};
// A point on a wing: `a` in degrees round its arch, 180 the bonnet, 90 the crown, 0 the widest point, -90 the lower edge tucked in.
const WE = 0.86;
function wingPt(rows, f, a, sg = 1, out = 0) {
  const [, gc, hc, go, hb] = curve(rows, f), mid = hc - (hc - hb) * 0.56, r = a * DEG, cs = Math.cos(r), sn = Math.sin(r);
  const x = Math.sign(cs) * Math.pow(Math.abs(cs), WE), y = Math.pow(Math.abs(sn), WE);
  if (a > 90) {
    // Inboard: from the crown down a shallow channel and up onto the bonnet, ending just under its skin.
    const S = C.section(Math.max(ST[ST.length - 1].f, Math.min(ST[0].f, f))), e = 1 - S.boxy * 0.55, gi = S.rg * 0.62, hi = S.cz + S.rvT * Math.pow(1 - Math.pow(0.62, 2 / e), e / 2) - 0.006;
    const t = (a - 90) / 90, k = t * t * (3 - 2 * t);
    // ⚠ Never under the bonnet's skin till it ends, or the body shows through the channel in strips.
    const g = gc + (gi - gc) * t, over = g < S.rg ? S.cz + S.rvT * Math.pow(1 - Math.pow(g / S.rg, 2 / e), e / 2) + 0.003 * (1 - t) - 0.002 * t : -1;
    return [f, sg * g, Math.max(hc + (hi - hc) * k - 0.010 * Math.sin(Math.PI * t) ** 2, Math.min(over, hc + 0.002))];
  }
  const g = a >= 0 ? gc + x * (go - gc + out) : gc + (go - gc) * (0.90 + 0.10 * cs) + out, h = a >= 0 ? mid + y * (hc - mid + out) : mid - y * (mid - hb);
  return [f, sg * g, h];
}
const WINGS = [['front', C.wings.front], ['rear', C.wings.rear]];
const newell = (p) => { let x = 0, y = 0, z = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); } const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
// The skin. A face wholly inside the body is left out: nobody sees it.
function wingSkin(rows, sg, nF, angs) {
  const f0 = rows[0][0], f1 = rows[rows.length - 1][0], fs = range(f0, f1, nF), faces = [];
  for (let i = 0; i < nF; i++) for (let j = 0; j < angs.length - 1; j++) {
    const p = [wingPt(rows, fs[i], angs[j], sg), wingPt(rows, fs[i + 1], angs[j], sg), wingPt(rows, fs[i + 1], angs[j + 1], sg), wingPt(rows, fs[i], angs[j + 1], sg)];
    if (p.every((q) => C.within(q[0], q[1], q[2] + 0.004))) continue;
    const am = (angs[j] + angs[j + 1]) / 2 * DEG, F = faceOut(p, am > Math.PI / 2 ? [0, 0, 1] : [0, sg * Math.cos(am), Math.sin(am) || 0.01], { role: 'body', paint: 'hull' });
    const n = newell(F.p); F.sh = R(0.72 + 0.24 * n[2], 3);
    // The inboard side slopes toward the car's middle, which the renderer reads as the inside of the skin unless it's told where the wing's own middle is.
    if (am > Math.PI / 2) F.cen = [R((fs[i] + fs[i + 1]) / 2), sg * 0.24, -0.1];
    faces.push(F);
  }
  // The two ends, closed.
  for (const [f, d] of [[f0, Math.sign(f0 - f1)], [f1, Math.sign(f1 - f0)]]) faces.push(faceOut(angs.map((a) => wingPt(rows, f, a, sg)), [d, 0, 0], { role: 'body', paint: 'hull', sh: 0.7 }));
  return faces;
}
// Underneath: a dark tray from the fan's ring out to the wing's edge, so you see no daylight past the fan.
function wingTray(rows, [cf, cg], sg) {
  const lo = Math.min(rows[0][0], rows[rows.length - 1][0]), hi = Math.max(rows[0][0], rows[rows.length - 1][0]);
  const edge = (a) => { let r = D.rOut; for (; r < 0.6; r += 0.004) { const f = cf + Math.cos(a) * r, g = cg + Math.sin(a) * r; if (f < lo || f > hi || g < 0.08 || g > wingPt(rows, f, -90)[1] - 0.004) break; } return r; };
  return range(0, 330, 11).map((d) => {
    const a = d * DEG, b = (d + 30) * DEG, P = (r, q) => { const f = cf + Math.cos(q) * r; return [f, sg * (cg + Math.sin(q) * r), r > D.rOut + 1e-6 ? Math.max(-0.108, wingPt(rows, f, -90)[2] + 0.004) : -0.108]; };
    return faceOut([P(D.rOut, a), P(edge(a), a), P(edge(b), b), P(D.rOut, b)], [0, 0, -1], { paint: 'carbon', sh: 0.3 });
  });
}
const FINE_A = [180, 162, 144, 126, 108, 90, 79, 66, 52, 39, 27, 15, 4, -12, -32, -58, -90], FAR_A = [180, 135, 90, 55, 20, -25, -90];
const wings = LR((A, side, sg) => WINGS.flatMap(([nm, rows], i) => {
  const [cf, cg] = D.at[i], lip = rows.map((r) => r[0]).slice(1, -1);
  return [
    poly(nm + ' wing (' + side + ')', wingSkin(rows, sg, 22, FINE_A), FINE),
    poly(nm + ' wing tray (' + side + ')', wingTray(rows, [cf, cg], sg), FINE),
    // The gills over the fan: the air's way in.
    poly(nm + ' gills (' + side + ')', range(cf + 0.056, cf - 0.056, 7).map((f) => quad(wingPt(rows, f + 0.0045, 76, sg, 0.0024), wingPt(rows, f - 0.0045, 76, sg, 0.0024), wingPt(rows, f - 0.0045, 118, sg, 0.0024), wingPt(rows, f + 0.0045, 118, sg, 0.0024), {})).map((q) => faceOut(q.p, [0, 0, 1], { paint: 'duct', sh: 0.2 })), FINE),
    // The light under the wing's edge, in Castellan's sea-teal.
    tube(nm + ' under light (' + side + ')', range(rows[1][0], rows[rows.length - 2][0], 12).map((f) => { const q = wingPt(rows, f, -90, sg); return [q[0], q[1] - sg * 0.010, q[2] - 0.001]; }), 0.0035, { role: 'nacelle', paint: 'under', sh: 1, sides: 5, ...FINE }),
  ];
}));
const wingSkinAt = (f, side) => { const p = wingPt(f > 0 ? C.wings.front : C.wings.rear, f, 0, side); return p; };
const fans = mirror('fans', D.at.flatMap(([f, g], i) => [
  poly((i ? 'rear' : 'front') + ' duct', K.ductRing(f, g, 24, 'carbon', 'carbon'), FINE),
  { kind: 'drum', name: (i ? 'rear' : 'front') + ' fan motor', f, g, r: 0.028, n: 14, z: [R(D.fanH - 0.03), R(D.fanH - 0.004)], role: 'nacelle', paint: 'metal', sh: { base: 0.6, alt: 0.12 }, bottom: { sh: 0.35 }, ...FINE },
]));

// ── The nose: the mouth's chrome ring and the lamps in the wings ────────────────
const ringAt = (f, g, h, r, n = 20, dir = 1) => Array.from({ length: n + 1 }, (_, k) => { const a = k / n * Math.PI * 2; return [f, g + Math.cos(a) * r * dir, h + Math.sin(a) * r]; });
const M0 = ST[0], noseRing = Array.from({ length: 25 }, (_, k) => { const a = k / 24 * Math.PI * 2; return [M0.f + 0.004, Math.cos(a) * M0.rg * 0.98, M0.cz + Math.sin(a) * (Math.sin(a) > 0 ? M0.rvT : M0.rvB) * 0.98]; });
const LAMP = { f: 0.884, g: 0.206, h: -0.028, r: 0.028 };
const nose = [
  chrome('mouth ring', noseRing, 0.005),
  chrome('mouth bar', [[M0.f + 0.005, -M0.rg * 0.94, M0.cz], [M0.f + 0.005, M0.rg * 0.94, M0.cz]], 0.0032),
  // Castellan's tower on a shield, in the middle of the mouth's bar.
  poly('badge', emblem('castellan', [M0.f + 0.011, 0, M0.cz], 0.018, { field: 'trim', mark: 'hull' }), FINE),
  ...LR((A, side, sg) => [
    // The lamp: a round unit in the wing's nose, in a chrome ring.
    poly('headlamp (' + side + ')', [discAt([LAMP.f + 0.012, sg * LAMP.g, LAMP.h], LAMP.r, [1, 0, 0], 20, { paint: 'led', sh: 1 })], FINE),
    group('headlamp shell (' + side + ')', [pod('headlamp shell', sg * LAMP.g, LAMP.h, [[LAMP.f + 0.011, LAMP.r * 1.02], [LAMP.f - 0.004, LAMP.r * 1.14], [LAMP.f - 0.04, LAMP.r * 1.1]], { sides: 18, paint: 'hull', role: 'body' })], FINE),
    chrome('headlamp ring (' + side + ')', ringAt(LAMP.f + 0.012, sg * LAMP.g, LAMP.h, LAMP.r + 0.002), 0.0042),
    // The quarter bumper: a slim chrome blade under the lamp and round the corner.
    chrome('front bumper (' + side + ')', [[0.892, sg * 0.120, -0.078], [0.896, sg * 0.180, -0.078], ...[0.872, 0.84, 0.80, 0.75].map((f) => { const p = wingPt(C.wings.front, f, -30, sg, 0.006); return [p[0], p[1], -0.078]; })], 0.0062),
  ]),
];

// ── Flanks: the coachline, the sill strip, the gutter ────────────────────────────
// The coachline is the car's one line: over the front wing, down through the door, up over the haunch.
const sillAt = (f, side, sg) => {
  const w = Math.max(0, 1 - ((f + 0.127) / 0.257) ** 2), go = 0.274 - 0.010 * w, sk = at(f, side === 'right' ? -42 : 222, -0.004);
  return [sk, [f, sg * (go - 0.010), -0.098], [f, sg * go, -0.106], [f, sg * (go - 0.014), -0.117], [f, sg * 0.17, -0.120]];
};
const flanks = LR((A, side, sg) => [
  ...[range(0.84, 0.15, 16).map((f) => wingPt(C.wings.front, f, 24, sg, 0.0016)), range(-0.40, -0.83, 12).map((f) => wingPt(C.wings.rear, f, 24, sg, 0.0016))]
    .map((pts) => tube('coachline (' + side + ')', pts, 0.0026, { role: 'nacelle', paint: 'trim', sh: 0.95, sides: 4, ...FINE })),
  ...K.onDoor('coachline', side, range(0.12, -0.37, 10).map((f, i) => [f, 2 - 2 * i / 10]), 0.0026, 'trim', { o: 0.0052, sides: 4, sh: 0.95 }),
  // The quarter window behind the door, which finishes the side glass in a point. It's dark glass laid on the skin
  // and not a hole: what's behind it is the firewall.
  poly('quarter window (' + side + ')', K.patchIn(C.quarter, A, { paint: 'blind', sh: 0.8 }), FINE),
  tube('quarter window frame (' + side + ')', [...C.quarter, C.quarter[0]].map(([f, a]) => at(f, A(a), 0.004)), 0.0055, { role: 'nacelle', paint: 'frame', sh: 0.5, sides: 5, ...FINE }),
  // The sill: it carries the wings' lower edge through under the door, with the chrome strip along its lip.
  poly('sill (' + side + ')', range(0.13, -0.384, 10).slice(0, -1).flatMap((f0, i) => { const f1 = f0 - 0.514 / 10, a = sillAt(f0, side, sg), b = sillAt(f1, side, sg); return a.slice(1).map((q, k) => faceOut([a[k], b[k], b[k + 1], q], k < 2 ? [0, sg, 1] : [0, sg * 0.3, -1], { role: 'body', paint: 'hull', sh: k < 2 ? 0.84 : 0.5 })); }), FINE),
  chrome('sill strip (' + side + ')', range(0.128, -0.38, 12).map((f) => { const q = sillAt(f, side, sg)[2]; return [f, q[1] + sg * 0.002, q[2]]; }), 0.0042),
  ...K.onDoor('gutter', side, range(-0.58, -0.13, 8).map((f) => [f, 57]), 0.0028, 'chrome', { sides: 6, sh: 0.9 }),
]);

// ── The tail: the pusher in the point of it, a round lamp in the end of each haunch ──
const TL = ST[ST.length - 1], TLMP = { f: -0.862, g: 0.196, h: -0.014, r: 0.023 };
const tail = [
  poly('tail panel', [faceOut(range(0, 345, 23).map((a) => { const q = at(TL.f, a, 0); return [q[0] - 0.002, q[1] * 0.97, TL.cz + (q[2] - TL.cz) * 0.97]; }), [-1, 0, 0], { paint: 'carbon', sh: 0.45 })], FINE),
  chrome('tail ring', range(0, 360, 24).map((a) => { const q = at(TL.f, a, 0.001); return [q[0] - 0.002, q[1], q[2]]; }), 0.0036),
  ...LR((A, side, sg) => [
    group('tail lamp (' + side + ')', [pod('tail lamp', sg * TLMP.g, TLMP.h, [[TLMP.f + 0.01, TLMP.r], [TLMP.f - 0.010, TLMP.r], [TLMP.f - 0.018, TLMP.r * 0.6]], { sides: 16, paint: 'taillight', capAft: { kind: 'flat', sh: 1 } })], FINE),
    chrome('tail lamp ring (' + side + ')', ringAt(TLMP.f - 0.008, sg * TLMP.g, TLMP.h, TLMP.r + 0.002, 18), 0.0032),
    chrome('rear bumper (' + side + ')', [[TL.f - 0.014, sg * 0.062, -0.066], [TL.f - 0.018, sg * 0.16, -0.066], ...[-0.848, -0.81, -0.76].map((f) => { const p = wingPt(C.wings.rear, f, -30, sg, 0.006); return [p[0], p[1], -0.066]; })], 0.0058),
  ]),
  tube('boot seam', [...alongF(range(-0.62, -0.80, 5), 128, 0.003), ...alongF(range(-0.80, -0.62, 5), 52, 0.003)], 0.0022, { role: 'nacelle', paint: 'seam', sh: 0.4, sides: 4, ...FINE }),
  K.pusherDuct('chrome'),
];

// ── The coarse body, for range ──────────────────────────────────────────────────
const coarse = K.coarse({ idx: [0, 2, 4, 7, 9, 11, 13, 15, 17], glassAt: [ST[7].f, ST[9].f], capFore: { kind: 'flat' }, farDucts: false });
const farWings = LR((A, side, sg) => WINGS.map(([nm, rows]) => poly(nm + ' wing (far, ' + side + ')', wingSkin(rows, sg, 6, FAR_A), COARSE)));

const doc = {
  id: 'regent',
  kind: 'mesh',
  params: {
    name: 'Castellan Regent',
    note: 'Generated by scripts/shapes/concepts/regent.mjs (edit that, not this). A two-seat mini VTOL built as a coachbuilt coupe: an oval mouth in a chrome ring, a round lamp in the nose of each wing, a long bonnet with a power bulge, the cab two thirds back, a roof falling in one curve to a small tail, and four ducted fans inside the wings, with gills over them and light under them. 4.9 m long. docs/proposals/hover-cars.md.',
    classFacts: { contactSize: 0.13, modelScale: 0.34, metres: 2.9 },
    groundPitch: 0,
    navLamps: null,
    lamps: [
      { at: [0.60, -0.383, -0.03], n: [0, -1, 0], rgb: '255,55,55', kind: 'steady' },
      { at: [0.60, 0.383, -0.03], n: [0, 1, 0], rgb: '60,255,95', kind: 'steady' },
      { at: [-0.66, 0, 0.176], n: [-1, 0, 0], rgb: '255,255,255', kind: 'strobe' },
      ...[1, -1].map((s) => ({ at: [0.888, s * LAMP.g, LAMP.h], n: [1, 0, 0], rgb: '255,240,214', kind: 'steady' })),
      ...[1, -1].map((s) => ({ at: [-0.882, s * TLMP.g, TLMP.h], n: [-1, 0, 0], rgb: '255,40,40', kind: 'steady' })),
    ],
    rotors: K.rotors({ blades: 9, ring: false }),
    finish: 'gloss',
    // The four factory paint jobs, picked by a livery's `variant` (content/liveries/aircraft_regent_*.json).
    // Racing is the paints as written below.
    schemes: {
      racing: {},
      claret: { hull: { rgb: [112, 18, 34] }, trim: { rgb: [236, 226, 204] }, seat: { rgb: [58, 32, 24] } },
      ivory: { hull: { rgb: [232, 224, 204] }, trim: { rgb: [22, 62, 44] }, seat: { rgb: [26, 60, 44] }, interior: { rgb: [60, 46, 34] } },
      midnight: { hull: { rgb: [18, 26, 58] }, trim: { rgb: [198, 204, 214] }, seat: { rgb: [150, 116, 78] }, led: { rgb: [226, 240, 255] } },
    },
    paints: {
      // British racing green, a deep solid colour under a clear coat.
      hull: { rgb: [22, 62, 44], livery: 'base', mat: 'pearl', tex: 'flake' },
      trim: { rgb: [236, 226, 204], livery: 'trim', tex: 'paint' },
      // The brightwork: window frames, bumpers, rings and strips.
      frame: { rgb: [206, 210, 216], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      chrome: { rgb: [214, 218, 224], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      blind: { rgb: [16, 24, 22], livery: 'fixed', mat: 'gloss' },
      carbon: { rgb: [26, 28, 30], livery: 'fixed', mat: 'satin', tex: 'plastic' },
      seam: { rgb: [12, 14, 14], livery: 'fixed', mat: 'matte' },
      duct: { rgb: [18, 20, 22], livery: 'fixed', mat: 'matte', tex: 'cast' },
      metal: { rgb: [170, 174, 180], livery: 'fixed', mat: 'bare', tex: 'brushed' },
      puck: { rgb: [60, 64, 70], livery: 'fixed', mat: 'rubber', tex: 'rubber' },
      led: { rgb: [255, 240, 214], livery: 'fixed', mat: 'matte' },
      under: { rgb: [84, 226, 208], livery: 'fixed', mat: 'matte' },
      taillight: { rgb: [226, 36, 40], livery: 'fixed', mat: 'gloss', tex: 'plastic' },
      jet: { rgb: [196, 220, 255], livery: 'fixed', mat: 'gloss' },
      interior: { rgb: [44, 34, 26], livery: 'fixed', mat: 'matte', tex: 'fabric' },
      seat: { rgb: [164, 122, 78], livery: 'fixed', mat: 'satin', tex: 'leather' },
    },
    parts: [
      body, ...K.glassFrame(), ...K.mirrors(0.10, 14, 'chrome'), ...K.doors(), ...bonnet, ...nose, ...flanks, ...tail,
      ...K.jets(0.79, -0.775, wingSkinAt, 0.009), fans, ...wings, ...K.feet(), ...K.cabinInside({ dashF: 0.02, dashH: 0.085 }),
      ...coarse, ...farWings,
    ],
  },
};
K.finish(doc);
