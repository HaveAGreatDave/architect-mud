// The Orlov Continental 2076: writes content/vehicle_models/mesh_truck_continental_2076.json, and names
// it as the 2076 edition in mesh_truck_continental.json's `variants`.
//
//   node scripts/shapes/concepts/continental-2076.mjs
//   then: npm run vehicles:bake
//   see it: the Modelshop subject vehicle:truck/continental~e2076, or any variant with ~e2076 after +t
//
// The Continental fifty years after the chrome one, after the Bulwark HX in the Hover Rig Expo concept
// (docs/proposals/hover-rigs.md): the biggest cab on the road, a gunmetal slab with a bunk room behind
// the seats and a high roof over it. A wall of steel slats in a hazard surround, lamp towers either
// side, a bumper you could moor a boat to, an orange visor with the marker lamps on it, a light bar,
// twin horns and twin stacks, bolted plate on the flanks, and four lift pods a side.
//
// ⚠ THE KINGPIN, THE CAB'S BACK AND THE BOX NOSE ARE THE STOCK CONTINENTAL'S, because every trailer fits
// them; so are the frame's end and the width. The nose is its own, at f 0.53 where the stock truck
// stopped at 0.42. Nothing stands aft of cab0 above the trailer's floor (scripts/shapes/meshes.mjs).
//
// ⚠ THIS OVERWRITES THE JSON. Edit this file, not the mesh in the Modelshop. The shared pieces, and why
// heights here are written 1.6 times over, are in bigrig-lib.mjs.
import * as K from './bigrig-lib.mjs';
const { range, lerp, FINE, FAR, toh, toH } = K;
const { T } = K.stockTruck('continental');
const W = T.w, F0 = T.geom.frame0;

const BODY = { paint: 'body' }, HAZ = { paint: 'hazard', role: 'body' }, CARBON = { paint: 'carbon', role: 'strut' }, STEEL = { paint: 'cast', role: 'strut' };
const LED = [246, 242, 224], AMBER = [240, 156, 48];

// ── The cab ──────────────────────────────────────────────────────────────────
const SILL = 0.120, BELT = 0.322, GLASS0 = 0.340, GLASS1 = 0.456, BACK = 0.060;
//            H      F      bow    W       rF     B      rB
const keys = [[0.110, 0.490, 0.014, 0.1740, 0.020, BACK, 0.012], [0.130, 0.4925, 0.014, 0.1775, 0.022, BACK, 0.012], [BELT, 0.496, 0.014, 0.1775, 0.024, BACK, 0.012],
  [0.340, 0.4925, 0.015, 0.1765, 0.026, BACK, 0.014], [0.456, 0.4710, 0.017, 0.1700, 0.028, BACK, 0.016], [0.476, 0.4650, 0.018, 0.1685, 0.028, BACK, 0.018], [0.552, 0.4000, 0.020, 0.1590, 0.034, BACK, 0.022]];
const KT = K.table(keys), pillar = (H) => { const [F, bow, , rF] = KT(H); return F - bow - rF; };
const rows = [SILL, 0.128, 0.141, 0.175, 0.210, 0.245, 0.280, BELT - 0.010, BELT, 0.331, GLASS0, 0.369, 0.398, 0.427, GLASS1, 0.466, 0.476, 0.502, 0.528, 0.552];
const cab = K.cabShell({ keys, rows, roof: { r: 0.020, crown: 0.006, n: 3 }, nCorner: 4,
  sides: [(H) => pillar(H) - 0.007, () => 0.405, () => 0.352, () => 0.340, () => 0.276, () => 0.206, () => 0.130] });
const G = cab.G, C = cab.col, R = (H) => rows.indexOf(H);
const [rB, r0, r1] = [R(BELT), R(GLASS0), R(GLASS1)];
const s = (i) => C.side + i;   // 0 the pillar's back edge, 1 the door glass's front, 2 the middle, 3 its back, 4 the bunk room's front, 5..6 its slit window, 7 aft
const screen = [r0, r1, 0, C.corner + 3], door = [r0, r1, s(1), s(3)], slit = [r0 + 1, r1 - 1, s(5), s(6)], backGlass = [r0 + 1, r1 - 1, C.back + 1, C.end];
const grille = [1, rB - 1, 0, 6], tower = [2, rB - 2, 7, C.corner + 3];
const holes = [screen, door, slit, backGlass, grille, tower];
const bolts = (r, c0, c1, n) => range(c0, c1, n).map((c) => K.lathe('plate bolt', G.at(r, c, 0.0022), G.n(r, c), [[0, 0.0021], [0.0016, 0.0016]], { sides: 6, role: 'strut', paint: 'steel', ...FINE }));
const cabParts = [
  ...G.around('cab', 0, G.nr - 1, 0, C.end, holes, { ...BODY, ...FINE }),
  G.patch('cab (far)', 0, r0, 0, C.end, { ...BODY, far: 5 })[1], G.patch('cab head (far)', r1, G.nr - 1, 0, C.end, { ...BODY, far: 5 })[1],
  G.patch('cab side (far)', r0, r1, s(3), C.end, { ...BODY, far: 4 })[1],
  ...K.pane(G, 'windscreen', ...screen, { art: 'truckcab', far: 4 }), ...K.pane(G, 'door glass', ...door, { far: 4 }), ...K.pane(G, 'bunk light', ...slit, {}), ...K.pane(G, 'back glass', ...backGlass, {}),
  G.patch('pillar', r0, r1, C.corner + 3, s(1), { ...CARBON, lift: 0.0009, ...FINE }),
  G.patch('b-post', r0, r1, s(3), s(4), { ...CARBON, lift: 0.0009, ...FINE }),
  // the door: its shut line, a big pull handle on a dark plate, and the kick strip along the sill
  G.ribbon('door shut line', [...range(rB + 0.4, 1.1, 6).map((r) => [r, s(1) - 0.7]), ...range(s(1) - 0.7, s(3) + 0.6, 6).map((c) => [1.1, c]), ...range(1.1, rB + 0.4, 6).map((r) => [r, s(3) + 0.6])], 0.0021, 0.0005, { paint: 'dark' }),
  K.rbox('handle plate', [0.3590, 0.3900], [0.1772, 0.1784], [0.2700, 0.2880], 0.0010, { ...CARBON, ...FINE }),
  K.grab('door handle', [[0.3620, 0.1780, 0.2790], [0.3640, 0.1822, 0.2790], [0.3850, 0.1822, 0.2790], [0.3870, 0.1780, 0.2790]], 0.0020),
  G.ribbon('kick strip', range(s(1) - 1, C.rear, 8).map((c) => [0.8, c]), 0.0110, 0.0012, { ...HAZ }),
  G.ribbon('sill light', range(s(1) - 1, C.rear, 8).map((c) => [0.1, c]), 0.0030, 0.0010, { glow: 1, role: 'window' }),
  G.ribbon('waist rail', range(C.corner + 2, C.rear, 10).map((c) => [rB + 0.55, c]), 0.0052, 0.0018, { ...STEEL }),
  // plate bolted over the bunk room's flank, with a louvred vent let into it
  G.patch('armour plate', 3, rB - 1, s(4) + 1, C.rear, { ...BODY, lift: 0.0020, ...FINE }), G.bead('plate edge', G.loop(3, rB - 1, s(4) + 1, C.rear), 0.0012, { paint: 'dark', sides: 4 }),
  ...bolts(3.25, s(4) + 1.15, C.rear - 0.15, 6), ...bolts(rB - 1.2, s(4) + 1.15, C.rear - 0.15, 6),
  ...range(0.176, 0.236, 6).map((H) => K.bar('flank vent', [0.140, 0.196], [0.1788, 0.1812], [H, H + 0.0058], CARBON)),
  // a hatch to the bunk room's locker, low down
  K.rbox('locker hatch', [0.232, 0.324], [0.1768, 0.1790], [0.148, 0.212], 0.0030, { ...BODY, ...FINE }), K.rbox('hatch latch', [0.270, 0.286], [0.1788, 0.1806], [0.200, 0.206], 0.0010, { bright: 1, ...FINE }),
  // the wall of slats: a hollow, the lit strip behind it, seven steel slats and the hazard surround
  ...G.recess('grille', ...grille, 0.016, {}),
  ...range(grille[0] + 0.45, grille[1] - 0.45, 7).map((r) => G.ribbon('grille slat', range(0, grille[3] - 0.15, 6).map((c) => [r, c]), 0.0125, -0.0010, { ...STEEL })),
  ...range(grille[0] + 0.45, grille[1] - 0.45, 7).map((r) => G.bead('slat edge', range(0, grille[3] - 0.15, 6).map((c) => [r + 0.17, c]), 0.0013, { bright: 1, sides: 4, lift: 0.0004 })),
  G.ribbon('grille light', range(0, grille[3] - 0.3, 6).map((c) => [grille[0] + 0.92, c]), 0.0030, -0.0080, { glow: 1, role: 'window' }),
  G.ribbon('grille surround', G.loop(grille[0] - 0.12, grille[1] + 0.12, 0, grille[3] + 0.14).slice(0, -1).filter(([, c]) => c >= 0), 0.0090, 0.0024, { ...HAZ }),
  // the lamp towers: three square units a side in a dark hollow, with a running light down the outside
  ...G.recess('lamp tower', ...tower, 0.012, {}), G.bead('tower bezel', G.loop(...tower), 0.0018, { paint: 'cast', sides: 4 }),
  ...[0.158, 0.194, 0.230].flatMap((H, i) => { const g0 = 0.1335, g1 = 0.1580, f = 0.4700; return [
    K.rbox('lamp unit', [f - 0.004, f + 0.0040], [g0, g1], [H, H + 0.029], 0.0026, { bright: 1, ...FINE }),
    K.rbox('headlamp', [f + 0.0030, f + 0.0056], [g0 + 0.0026, g1 - 0.0026], [H + 0.0028, H + 0.0262], 0.0020, { role: 'window', tint: i ? [250, 246, 226] : [255, 214, 150] }),
    ...[0.33, 0.66].map((t) => K.bar('lamp rib', [f + 0.0052, f + 0.0062], [lerp(g0, g1, t) - 0.0006, lerp(g0, g1, t) + 0.0006], [H + 0.003, H + 0.026], { bright: 1 })),
  ]; }),
  G.ribbon('running light', range(tower[0] + 0.3, tower[1] - 0.3, 5).map((r) => [r, tower[3] - 0.5]), 0.0044, -0.0040, { role: 'window', tint: LED }),
];

// ── The bumper ── One forged beam across the front, its corners swept back, with chevrons laid on its face.
const sweep = (g) => 0.016 * (g / W) ** 2 + (g > 0.142 ? (g - 0.142) * 0.75 : 0);
const prof = [[0.476, 0.038], [0.512, 0.036], [0.5235, 0.044], [0.5265, 0.058], [0.5265, 0.094], [0.5225, 0.108], [0.510, 0.115], [0.476, 0.115]];
const gs = [0, 0.05, 0.10, 0.142, 0.160, 0.172, 0.1800];
const face = new K.Grid([prof[3], prof[4]].map(([f, H]) => gs.map((g) => [f - sweep(g), g, H])), { from: [0.3, 0, 0.076] });
const bumper = [
  K.skin('bumper', gs.map((g) => prof.map(([f, H]) => [f - sweep(g), g, H])), { closed: 1, from: [0.500, 0.08, 0.076], ...STEEL }),
  ...range(0.35, 3.0, 4).map((c) => face.ribbon('chevron', [[0.02, c], [0.98, c + 0.42]], 0.0125, 0.0008, { ...HAZ })),
  // tow eyes, a step tread in the top, fog lamps, and the sensor bar in the middle
  ...[0.064].flatMap((g) => [K.pipe('tow eye', Array.from({ length: 11 }, (_, i) => { const a = i / 10 * 2 * Math.PI; return [0.5260 + 0.0085 * Math.cos(a) + 0.004, g, 0.052 + 0.0105 * Math.sin(a)]; }), 0.0030, { sides: 6, paint: 'hazard', caps: false, ...FINE })]),
  ...range(0.008, 0.120, 9).map((g) => K.bar('bumper tread', [0.486, 0.506], [g, g + 0.004], [0.1146, 0.1166], { paint: 'steel' })),
  K.rbox('fog lamp', [0.5030, 0.5085], [0.1500, 0.1680], [0.0580, 0.0760], 0.0026, { bright: 1, ...FINE }), K.rbox('fog lens', [0.5075, 0.5100], [0.1522, 0.1658], [0.0602, 0.0738], 0.0018, { role: 'window', tint: [255, 222, 150], ...FINE }),
];
const sensor = [
  K.rbox('sensor bar', [0.5225, 0.5290], [-0.030, 0.030], [0.066, 0.086], 0.0030, { ...CARBON, ...FINE }), K.rbox('sensor eye', [0.5280, 0.5296], [-0.022, 0.022], [0.0745, 0.0775], 0.0006, { glow: 1, ...FINE }),
  // the maker's shield in the middle of the slats
  K.plate('shield', [[0.4928, 0.196], [0.5036, 0.200], [0.5036, 0.244], [0.4928, 0.248]], -0.0150, 0.0150, { ...STEEL, ...FINE }),
  K.plate('shield mark', [[0.5026, 0.206], [0.5048, 0.206], [0.5048, 0.238], [0.5026, 0.238]], -0.0085, 0.0085, { ...HAZ, ...FINE }),
];

// ── The roof ── The visor over the screen with its lamps, the light bar on the slope behind it, horns, a fairing either side.
const ROOF = 0.578, VF = (g) => 0.030 * (g / 0.165) ** 2;
const visor = [
  K.skin('sun visor', range(-1, 1, 12).map((t) => { const g = t * 0.1640, d = VF(g) * 0.7; return [[0.4640 - d, g, 0.4840], [0.5160 - d, g, 0.4640], [0.5180 - d, g, 0.4590], [0.5140 - d, g, 0.4575], [0.4660 - d, g, 0.4750]]; }), { closed: 1, from: [0.485, 0, 0.472], ...HAZ }),
  ...range(-2, 2, 4).flatMap((i) => { const g = i * 0.062; return K.marker([0.4965 - VF(g) * 0.7, g, 0.4722], [0.36, 0, 1], 0.0062, AMBER); }),
  K.bar('visor light', [0.5120, 0.5150], [-0.110, 0.110], [0.4562, 0.4580], { glow: 1 }),
];
const barF = 0.432, barH = 0.5480;
const lightBar = [
  K.pipe('light bar rail', K.spline([[barF - 0.030, -0.150, 0.540], [barF, -0.140, barH - 0.004], [barF + 0.004, 0, barH - 0.002], [barF, 0.140, barH - 0.004], [barF - 0.030, 0.150, 0.540]], 3), 0.0036, { sides: 6, bright: 1, ...FINE }),
  ...[-0.112, -0.067, -0.0225, 0.0225, 0.067, 0.112].flatMap((g) => K.roundLamp(barF + 0.012 - g * g * 0.3, g, barH + 0.013, 0.0150, { shell: 'carbon' })),
];
const top = K.mirror('roof kit', [
  ...K.horn(0.252, 0.352, 0.052, ROOF + 0.0130, 0.0115),
  // fairings along the roof's edges, and a rail between them
  K.skin('roof fairing', [[0.330, 0.0, 0.574], [0.270, 0.6, 0.600], [0.180, 1, 0.612], [0.078, 1, 0.612]].map(([f, k, H]) => { const g = 0.139; return [[f, g + 0.0095, 0.566], [f, g + 0.0060 + 0.002 * k, lerp(0.568, H, 0.7)], [f, g + 0.0030, H], [f, g - 0.0030, H], [f, g - 0.0060, 0.566]]; }), { closed: 1, from: [0.200, 0.139, 0.585], ...BODY, ...FINE }),
  K.rbox('fairing lamp', [0.0745, 0.0790], [0.1335, 0.1450], [0.580, 0.606], 0.0014, { role: 'window', tint: [220, 52, 42], ...FINE }),
  // a hatch in the roof and an air conditioner behind it
  K.rbox('roof pack', [0.084, 0.150], [0, 0.070], [ROOF - 0.006, ROOF + 0.018], 0.006, { seg: 2, ...CARBON, ...FINE }),
  ...range(0.094, 0.140, 5).map((f) => K.bar('pack slat', [f, f + 0.004], [0.006, 0.062], [ROOF + 0.0175, ROOF + 0.0195], { paint: 'steel' })),
]);

// ── Below the sill ── Two steering pods under a wing, a tank and a battery box between them and the drive pods.
const PODS = [[0.408, 0.124, 0.045], [0.306, 0.124, 0.045], [-0.030, 0.124, 0.045], [-0.126, 0.124, 0.045]], P0 = toH(0.016), P1 = 0.076;
const front = K.wing('front wing', [[0.4720, 0.060], [0.4680, 0.092], [0.448, 0.1120], [0.408, 0.1180], [0.357, 0.1180], [0.306, 0.1180], [0.268, 0.1110], [0.2500, 0.092], [0.2460, 0.060]], [0.080, 0.1765], { crown: 0.003, skirt: 0.020, n: 3, paint: 'cast', far: 4 });
const rear = K.wing('rear wing', [[0.0330, 0.066], [0.0290, 0.094], [0.010, 0.1080], [-0.030, 0.1130], [-0.078, 0.1130], [-0.126, 0.1130], [-0.156, 0.1060], [-0.1690, 0.092], [-0.1715, 0.066]], [0.082, 0.1765], { crown: 0.004, skirt: 0.022, n: 3, paint: 'cast', far: 4 });
const under = K.mirror('running gear', [
  ...PODS.flatMap(([f, g, r]) => [...K.liftPod(f, g, r, P0, P1, { under: 1, ribs: 14, emit: [255, 190, 120] }), ...K.podArm(f, g, r, P1, W * 0.42, 1)]),
  ...front.parts, ...rear.parts,
  front.G.ribbon('wing stripe', range(4, front.G.nr - 5, 14).map((r) => [r, front.G.nc - 1.6]), 0.0060, 0.0010, { ...HAZ }), rear.G.ribbon('wing stripe', range(4, rear.G.nr - 5, 14).map((r) => [r, rear.G.nc - 1.6]), 0.0060, 0.0010, { ...HAZ }),
  ...K.tank('tank', 0.052, 0.150, 0.132, 0.0740, 0.0400, { paint: 'steel' }),
  K.rbox('battery box', [0.160, 0.234], [0.100, 0.1760], [0.036, 0.112], 0.0045, { hold: 1, ...STEEL, ...FINE }), K.rbox('box lid', [0.163, 0.231], [0.1752, 0.1778], [0.046, 0.102], 0.0030, { ...CARBON, ...FINE }),
  ...[0.176, 0.218].map((f) => K.bar('box clasp', [f - 0.004, f + 0.004], [0.1775, 0.1795], [0.094, 0.106], { bright: 1 })),
  ...K.step('step', 0.3180, 0.3960, 0.150, 0.1835, 0.1205, { ribs: 7 }),
  K.rbox('cab floor pan', [BACK + 0.004, 0.482], [0, 0.166], [0.110, 0.122], 0.003, { role: 'strut', paint: 'frame' }),
]);

// ── Stacks, mirrors, rails, wipers ───────────────────────────────────────────
const STACK = 0.0440, SG = 0.1500, MTOP = 0.652;
const hang = K.mirror('hang-ons', [
  ...K.stack(STACK, SG, 0.118, MTOP, 0.0108, { paint: 'titanium', guard: 'cast', g0: 0.16, g1: 0.62 }),
  ...[0.250, 0.480].map((H) => K.bar('stack bracket', [0.046, 0.064], [SG - 0.010, SG + 0.010], [H, H + 0.006], { paint: 'frame' })),
  ...K.mirrors(0.4560, 0.1735, 0.2110, 0.330, 0.440, { paint: 'carbon', arm: 'steel', w: 0.0180 }),
  K.grab('grab rail', [[0.3455, 0.1770, 0.215], [0.3460, 0.1840, 0.222], [0.3460, 0.1835, 0.400], [0.3462, 0.1755, 0.408]], 0.0026),
  K.grab('front rail', [[0.4600, 0.1740, 0.180], [0.4615, 0.1815, 0.187], [0.4600, 0.1810, 0.300], [0.4580, 0.1755, 0.307]], 0.0024),
  ...K.wiper(G, [r0 + 0.1, 1.2], [r0 + 1.6, 5.6], [[r0 + 0.35, 6.8], [r0 + 2.9, 4.4]]),
]);

// ── Behind the cab ───────────────────────────────────────────────────────────
const chassis = K.chassis(T, { fore: 0.470, deckW: 0.60, lampW: 0.040 });
const pack = [
  ...K.airLines(0.050, 0.124, 0.290, [-0.070, -0.052, 0.062]),
  K.mirror('cab back', [
    K.rbox('air tank', [0.0310, 0.0570], [0.024, 0.118], [0.1160, 0.1420], 0.0128, { seg: 3, paint: 'steel', role: 'strut', ...FINE }),
    K.bar('tail light line', [0.0560, 0.0590], [0.012, 0.140], [0.5300, 0.5350], { role: 'window', tint: [226, 60, 40] }),
    K.rbox('work lamp', [0.0520, 0.0590], [0.094, 0.118], [0.4900, 0.5080], 0.0020, { ...CARBON, ...FINE }), K.bar('work lamp lens', [0.0512, 0.0526], [0.096, 0.116], [0.4920, 0.5060], { role: 'window', tint: LED }),
    // a ladder up to the roof
    K.pipe('ladder rail', [[0.0540, 0.128, 0.160], [0.0500, 0.128, 0.168], [0.0500, 0.128, 0.548], [0.0560, 0.128, 0.560]], 0.0024, { sides: 5, ...STEEL, ...FINE }),
  ]),
  ...range(0.190, 0.530, 9).map((H) => K.bar('ladder rung', [0.0485, 0.0515], [0.094, 0.128], [H - 0.0016, H + 0.0016], { paint: 'cast' })),
  K.pipe('ladder rail', [[0.0540, 0.094, 0.160], [0.0500, 0.094, 0.168], [0.0500, 0.094, 0.548], [0.0560, 0.094, 0.560]], 0.0024, { sides: 5, ...STEEL, ...FINE }),
];

const inside = [
  ...K.cabInside({ back: BACK + 0.004, dash: 0.436, W: 0.166, floor: 0.182, belt: 0.330, roof: 0.545, seatF: 0.338, gSeat: 0.082, wheel: 0.408, bunk: 0.110 }),
  K.mirror('lining', K.lining(cab, rB, cab.roofRow + 3, holes)),
];

K.writeEdition('continental', {
  script: 'continental-2076.mjs', name: 'Orlov Continental 2076',
  note: 'The Continental after the Bulwark HX (docs/proposals/hover-rigs.md): a gunmetal slab with a wall of slats and hazard orange trim.',
  // The cab follows the booth's base colour and flash, hazard its trim colour; the rest are fixed.
  paints: {
    body: { rgb: [74, 79, 87], livery: 'base', tex: 'paint', note: 'the cab: the booth colour (gunmetal at the factory)' },
    hazard: { rgb: [232, 115, 28], livery: 'trim', tex: 'paint', note: 'visor, chevrons, grille surround, kick strip: the booth trim colour (hazard orange at the factory)' },
    carbon: { rgb: [30, 32, 36], livery: 'fixed', mat: 'satin', tex: 'carbon', note: 'pillars, vents, mirror cases, the roof pack' },
    cast: { rgb: [98, 103, 112], livery: 'fixed', mat: 'steel', tex: 'cast', note: 'bumper, slats, wings, the ladder' },
    titanium: { rgb: [166, 170, 178], livery: 'fixed', mat: 'bare', tex: 'brushed', note: 'the stacks' },
    cabseat: { rgb: [58, 60, 66], livery: 'fixed', mat: 'satin', tex: 'leather', note: 'the cab through the glass: black leather' },
    cabtrim: { rgb: [96, 98, 104], livery: 'fixed', mat: 'matte', note: 'the cab through the glass: dash and lining' },
  },
  tractor: [K.mirror('cab', cabParts), K.mirror('bumper', bumper), sensor, visor, lightBar, top, under, hang, chassis, pack, inside],
  truck: { sleeper: T.sleeper, beacon: [0.200, toh(ROOF) + 0.034], door: { f0: 0.236, f1: 0.322, z0: 0.093, z1: 0.133, g: 0.1792 } },
  geom: { nose0: 0.46, nose1: 0.512, lampF: 0.474, lampG: 0.146, lampMidZ: toh(0.209), markF: 0.4965, markZ: toh(0.476) },
  pods: PODS, halo: P1 + 0.001,
  screen: { G, at: screen },
  anchors: {
    barF: 0.5320, nose0: 0.450, mascot: [0.500, toh(0.1165)], roofZ: toh(ROOF), lightBarF: 0.380, beaconF: 0.200, totemF: 0.190, aerialF: 0.170,
    cage: [0.370, 0.166], parapet: [0.370, 0.166], stackF: STACK, stackTop: toh(MTOP), stacks: [-SG, SG],
  },
  trailer: {},
});
