// The Vachon Drayman 2076: writes content/vehicle_models/mesh_truck_drayman_2076.json, and names it
// as the 2076 edition in mesh_truck_drayman.json's `variants`.
//
//   node scripts/shapes/concepts/drayman-2076.mjs
//   then: npm run vehicles:bake
//   see it: the Modelshop subject vehicle:truck/drayman~e2076, or any variant with ~e2076 after +t
//
// The Drayman fifty years on, after the Strand in the Hover Rig Expo concept (docs/proposals/
// hover-rigs.md): a dark, smooth cab-over that looks as if it drives itself. The face is one curve of
// glass and black gloss with a lit visor round it, the lift pods are shut away behind full skirts with
// a flush round cover over each, a line of light runs the length of it, sensor domes stand on the
// roof, and two masts with lit tips stand at the cab's back corners. UNIT 12 is on both flanks.
//
// ⚠ THE KINGPIN, THE CAB'S BACK AND THE BOX NOSE ARE THE STOCK DRAYMAN'S, because every trailer fits
// them; so are the frame's end and the width. The nose is its own, at f 0.51 where the stock truck
// stopped at 0.42. Nothing stands aft of cab0 above the trailer's floor (scripts/shapes/meshes.mjs).
//
// ⚠ THIS OVERWRITES THE JSON. Edit this file, not the mesh in the Modelshop. The shared pieces, and why
// heights here are written 1.6 times over, are in bigrig-lib.mjs.
import * as K from './bigrig-lib.mjs';
const { range, lerp, FINE, toh, toH } = K;
const { T } = K.stockTruck('drayman');
const W = T.w;

const NAVY = { paint: 'navy' }, CARBON = { paint: 'carbon', role: 'strut' }, GLOSS = { paint: 'gloss', role: 'body' }, LIT = { glow: 1, role: 'window' };
const LED = [240, 246, 250];

// ── The cab ── One shell from the skirt to the crown, so the face runs down past the screen to the splitter.
const SILL = 0.036, BELT = 0.288, GLASS0 = 0.304, GLASS1 = 0.452, BACK = 0.118;
//            H      F      bow    W       rF     B      rB
const keys = [[0.030, 0.478, 0.034, 0.1500, 0.044, BACK, 0.014], [0.050, 0.496, 0.034, 0.1605, 0.048, BACK, 0.014], [0.085, 0.506, 0.035, 0.1640, 0.052, BACK, 0.014], [0.190, 0.512, 0.036, 0.1645, 0.056, BACK, 0.016],
  [BELT, 0.507, 0.037, 0.1635, 0.058, BACK, 0.018], [0.360, 0.492, 0.038, 0.1580, 0.060, BACK, 0.022], [GLASS1, 0.455, 0.039, 0.1480, 0.060, BACK, 0.028], [0.476, 0.441, 0.039, 0.1450, 0.060, BACK, 0.030], [0.526, 0.398, 0.038, 0.1370, 0.058, BACK, 0.034]];
const KT = K.table(keys), pillar = (H) => { const [F, bow, , rF] = KT(H); return F - bow - rF; };
const rows = [SILL, 0.044, 0.056, 0.078, 0.104, 0.124, 0.134, 0.165, 0.200, 0.235, 0.268, BELT, 0.296, GLASS0, 0.334, 0.364, 0.394, 0.424, GLASS1, 0.462, 0.474, 0.500, 0.526];
const cab = K.cabShell({ keys, rows, roof: { r: 0.026, crown: 0.008, n: 4 }, nFront: 8, nCorner: 6,
  sides: [(H) => pillar(H) - 0.006, () => 0.352, () => 0.292, () => 0.280, () => 0.230, () => 0.180] });
const G = cab.G, C = cab.col, R = (H) => rows.indexOf(H);
const [rB, r0, r1] = [R(BELT), R(GLASS0), R(GLASS1)];
const s = (i) => C.side + i;   // 0 the pillar's back edge, 1 the door glass's front, 2 the middle, 3 its back, 4 the bunk panel's front, 5..6 aft
const screen = [r0, r1, 0, C.corner + 5], door = [r0, r1, s(1), s(3)], backGlass = [r0 + 1, r1 - 1, C.back + 1, C.end];
const lamp = [7, 9, 4, C.corner + 3], intake = [3, 5, 0, 7], stepBay = [2, 5, s(1), s(2) + 1];
const holes = [screen, door, backGlass, lamp, intake, stepBay];
const cabParts = [
  ...G.around('cab', 0, G.nr - 1, 0, C.end, holes, { ...NAVY, ...FINE }),
  G.patch('cab (far)', 0, r0, 0, C.end, { ...NAVY, far: 5 })[1], G.patch('cab head (far)', r1, G.nr - 1, 0, C.end, { ...NAVY, far: 5 })[1],
  G.patch('cab side (far)', r0, r1, s(3), C.end, { ...NAVY, far: 4 })[1],
  ...K.pane(G, 'windscreen', ...screen, { art: 'truckcab', far: 4 }), ...K.pane(G, 'door glass', ...door, { far: 4 }), ...K.pane(G, 'back glass', ...backGlass, {}),
  // the mask: black gloss from the screen down to the lamps and round the pillars, one shape with the glass
  G.patch('mask', 9, r0, 0, C.corner + 5, { ...GLOSS, lift: 0.0009, ...FINE }), G.patch('mask pillar', r0, r1, C.corner + 5, s(1), { ...GLOSS, lift: 0.0009, ...FINE }),
  G.patch('mask b-post', r0, r1, s(3), s(5), { ...GLOSS, lift: 0.0009, ...FINE }),
  // the lit visor over the screen, on round the pillars to the door's back
  G.patch('visor', r1, r1 + 2, 0, s(3), { ...GLOSS, lift: 0.0016, ...FINE }),
  G.ribbon('visor light', range(0, s(4), s(4)).map((c) => [r1 + 0.95, c]), 0.0072, 0.0026, { ...LIT }),
  // the line of light along the flank, which the skirts behind carry on
  G.ribbon('flank light', range(C.corner + 5, C.rear, 8).map((c) => [5.5, c]), 0.0034, 0.0012, { ...LIT }),
  G.patch('rocker', 0, 1, 0, C.end, { ...CARBON, lift: 0.0010, ...FINE }),
  // the lamp: a slot of light round the corner with four cells behind it
  ...G.recess('lamp slot', ...lamp, 0.0090, {}), G.bead('lamp trim', G.loop(...lamp), 0.0013, { bright: 1, sides: 4 }),
  G.ribbon('headlamp', range(lamp[2] + 0.3, lamp[3] - 0.2, 9).map((c) => [lamp[1] - 0.42, c]), 0.0060, -0.0030, { role: 'window', tint: LED, minDetail: undefined }),
  ...[0.16, 0.38, 0.60, 0.80].flatMap((t) => { const c = lerp(lamp[2], lamp[3], t), p = G.at(lamp[0] + 0.72, c, -0.0060), n = G.n(lamp[0] + 0.72, c); return [K.lathe('lamp cell ring', p, n, [[0, 0.0088], [0.0050, 0.0088], [0.0056, 0.0080], [0.0030, 0.0070]], { sides: 12, bright: 1, caps: false, ...FINE }), K.lathe('lamp cell', p, n, [[0.0030, 0.0070], [0.0052, 0.0046], [0.0060, 0.0001]], { sides: 12, role: 'window', tint: [196, 222, 250], caps: false, ...FINE })]; }),
  // the intake under it, in fine blades
  ...G.recess('intake', ...intake, 0.0110, {}), G.bead('intake trim', G.loop(...intake), 0.0014, { ...GLOSS, sides: 4 }),
  ...range(intake[0] + 0.35, intake[1] - 0.3, 3).map((r) => G.ribbon('intake blade', range(0, intake[3] - 0.15, 7).map((c) => [r, c]), 0.0060, -0.0024, { ...CARBON })),
  G.ribbon('intake light', range(0, intake[3] - 0.4, 7).map((c) => [intake[1] - 0.14, c]), 0.0016, -0.0015, { ...LIT }),
  // the door, a flush handle with a light behind it, and the steps in a lit bay
  G.ribbon('door shut line', [...range(rB, 5.6, 8).map((r) => [r, s(1) - 0.45]), ...range(s(1) - 0.45, s(3) + 0.5, 6).map((c) => [5.6, c]), ...range(5.6, rB, 8).map((r) => [r, s(3) + 0.5])], 0.0018, 0.0005, { paint: 'dark' }),
  K.rbox('door handle', [0.300, 0.332], [0.1636, 0.1656], [0.2460, 0.2510], 0.0010, { ...GLOSS, ...FINE }), K.bar('handle light', [0.302, 0.330], [0.1636, 0.1650], [0.2440, 0.2456], { glow: 1 }),
  ...G.recess('step bay', ...stepBay, 0.0240, {}), G.bead('bay trim', G.loop(...stepBay), 0.0013, { bright: 1, sides: 4 }),
  ...[0.060, 0.092].flatMap((H) => [K.rbox('step', [0.298, 0.384], [0.1400, 0.1636], [H, H + 0.005], 0.0014, { role: 'strut', paint: 'steel', ...FINE }), K.bar('step light', [0.302, 0.380], [0.1628, 0.1640], [H + 0.0012, H + 0.0030], { glow: 1 })]),
  // a flush cover over the front pod, with a light round its lower half
  G.bead('pod cover line', Array.from({ length: 21 }, (_, i) => i / 20 * 2 * Math.PI).map((a) => [4.05 + 2.9 * Math.sin(a) * (Math.sin(a) > 0 ? 1 : 1.12), C.corner + 4.9 + Math.cos(a) * 1.35]), 0.0010, { paint: 'dark', sides: 4 }),
  // the bunk room's vents, and a gill of light by the number
  ...range(0.146, 0.176, 4).map((H) => K.bar('flank vent', [0.140, 0.186], [0.1642, 0.1660], [H, H + 0.0044], CARBON)),
];

// ── The nose furniture ── The badge, a sensor eye under it, and a splitter.
const nf = (g, H) => { const [F, bow, w] = KT(H); return F - bow * (g / w) ** 2 + 0.0016; };
const nose = [
  K.lathe('sensor eye', [nf(0, 0.250) - 0.001, 0, 0.250], [1, 0, 0.06], [[0, 0.0128], [0.0024, 0.0128], [0.0034, 0.0108]], { sides: 18, ...CARBON, caps: false, ...FINE }),
  K.lathe('sensor ring', [nf(0, 0.250), 0, 0.250], [1, 0, 0.06], [[0.0016, 0.0106], [0.0028, 0.0098], [0.0022, 0.0076]], { sides: 18, ...LIT, caps: false, ...FINE }),
  K.lathe('sensor lens', [nf(0, 0.250), 0, 0.250], [1, 0, 0.06], [[0.0012, 0.0076], [0.0040, 0.0044], [0.0048, 0.0001]], { sides: 14, role: 'window', tint: [24, 36, 58], caps: false, ...FINE }),
  K.mirror('sensor wings', [K.pipe('nose blade', range(0.018, 0.094, 5).map((g) => [nf(g, 0.250 + g * 0.05), g, 0.250 + g * 0.05]), [0.0016, 0.0015, 0.0013, 0.0011, 0.0009, 0.0006], { sides: 4, ...LIT, ...FINE })]),
  K.faceLetters('nose badge', 'VACHON', (g, H) => nf(g, H) + 0.0004, [0, 0.2020], 0.0120, 1, { paint: 'silver' }),
  K.mirror('splitter', [K.slab('splitter', [[0.512, 0], [0.505, 0.060], [0.489, 0.108], [0.462, 0.146], [0.420, 0.158], [0.420, 0]], 0.0290, 0.0335, { ...CARBON, ...FINE })]),
];

// ── The roof ── A crown pod with a sensor dome either side, and a fairing that climbs to the box.
const ROOF = 0.560;
const roof = [
  K.skin('roof fairing', [[0.352, 0.02, 0.548], [0.320, 0.55, 0.570], [0.262, 0.86, 0.592], [0.190, 1, 0.604], [0.124, 1, 0.606]].map(([f, k, H]) => { const w = 0.112 * (0.62 + 0.38 * k); return range(-1, 1, 10).map((t) => [f - 0.012 * t * t, t * w, lerp(0.546, H, (1 - Math.abs(t) ** 3.2) ** 0.55)]); }), { dir: [0, 0, 1], ...NAVY }),
  K.skin('fairing back', [range(-1, 1, 10).map((t) => [0.124 - 0.012 * t * t, t * 0.112, lerp(0.546, 0.606, (1 - Math.abs(t) ** 3.2) ** 0.55)]), range(-1, 1, 10).map((t) => [0.124 - 0.012 * t * t, t * 0.112, 0.546])], { dir: [-1, 0, 0], ...CARBON, ...FINE }),
  K.pipe('fairing light', range(-0.9, 0.9, 10).map((t) => [0.1225 - 0.012 * t * t, t * 0.112, lerp(0.546, 0.606, (1 - Math.abs(t) ** 3.2) ** 0.55) - 0.007]), 0.0018, { sides: 4, role: 'window', tint: [226, 56, 48], ...FINE }),
  K.mirror('domes', [
    K.lathe('sensor dome', [0.374, 0.084, 0.546], [0.1, 0, 1], [[0, 0.0200], [0.010, 0.0200], [0.0115, 0.0180]], { sides: 16, ...CARBON, caps: false, ...FINE }),
    K.lathe('dome lens', [0.374, 0.084, 0.546], [0.1, 0, 1], [[0.0100, 0.0178], [0.0190, 0.0152], [0.0250, 0.0096], [0.0272, 0.0001]], { sides: 16, ...GLOSS, caps: false, ...FINE }),
    K.lathe('dome ring', [0.374, 0.084, 0.546], [0.1, 0, 1], [[0.0108, 0.0186], [0.0126, 0.0184], [0.0126, 0.0172]], { sides: 16, ...LIT, caps: false, ...FINE }),
    ...[0.028, 0.056].flatMap((g) => K.marker([0.3985 - g * g * 2.4, g, 0.5400], [0.5, 0, 1], 0.0046)),
  ]),
  ...K.marker([0.3985, 0, 0.5400], [0.5, 0, 1], 0.0046),
];
// The masts, which the stack fittings wrap: a tapered post with a lit tip.
const MAST = 0.1070, MG = 0.1420, MTOP = 0.630;
const masts = K.mirror('masts', [
  K.lathe('mast', [MAST, MG, 0.112], [0, 0, 1], [[0, 0.0098], [0.030, 0.0098], [0.036, 0.0078], [MTOP - 0.160, 0.0062], [MTOP - 0.154, 0.0072], [MTOP - 0.146, 0.0072]], { sides: 12, paint: 'titanium', ...FINE }),
  K.lathe('mast (far)', [MAST, MG, 0.112], [0, 0, 1], [[0, 0.0090], [MTOP - 0.112, 0.0060]], { sides: 5, paint: 'titanium', maxDetail: 0 }),
  K.lathe('mast tip', [MAST, MG, 0.112], [0, 0, 1], [[MTOP - 0.146, 0.0060], [MTOP - 0.116, 0.0050], [MTOP - 0.112, 0.0001]], { sides: 10, ...LIT, caps: false, ...FINE }),
  ...range(0.180, 0.460, 4).map((H) => K.lathe('mast ring', [MAST, MG, H], [0, 0, 1], [[-0.0020, 0.0094], [0.0020, 0.0094]], { sides: 12, ...GLOSS, ...FINE })),
  ...[0.230, 0.470].map((H) => K.bar('mast bracket', [0.108, 0.122], [MG - 0.006, MG + 0.006], [H, H + 0.005], { paint: 'frame' })),
]);

// ── The skirts ── The flank carried on past the cab over both drive pods, under the trailer's floor.
const PODS = [[0.392, 0.112, 0.042], [0.030, 0.112, 0.042], [-0.052, 0.112, 0.042]], P0 = toH(0.016), P1 = 0.070;
const SK = [[0.1165, 1], [0.090, 1], [0.030, 1], [-0.012, 1], [-0.052, 1], [-0.078, 0.985], [-0.0935, 0.94], [-0.1000, 0.86]];
const skirt = K.net(SK.map(([f, k]) => [[f, 0.062, 0.1130], [f, 0.120 * k, 0.1140], [f, 0.1500 * k, 0.1100], [f, 0.1630 * k, 0.0960], [f, 0.1645 * k, 0.0700], [f, 0.1615 * k, 0.0480], [f, 0.1540 * k, SILL]]), 2, 2, { from: [0.02, 0.10, 0.06] });
const kn = skirt.nr - 1, kc = skirt.nc - 1;
const under = K.mirror('running gear', [
  ...skirt.patch('rear skirt', 0, kn, 0, kc, { ...NAVY, far: 4 }),
  skirt.ribbon('skirt light', range(0, kn - 1, 12).map((r) => [r, 6.25]), 0.0034, 0.0012, { ...LIT }),
  skirt.patch('skirt rocker', 0, kn, kc - 2, kc, { ...CARBON, lift: 0.0010, ...FINE }),
  ...[3.95, 7.9].map((r) => skirt.bead('pod cover line', Array.from({ length: 17 }, (_, i) => i / 16 * 2 * Math.PI).map((a) => [r + Math.cos(a) * 1.75, 8.6 + Math.sin(a) * 1.9]), 0.0010, { paint: 'dark', sides: 4 })),
  K.skin('skirt end', [[[-0.1000, 0.062, 0.1130], [-0.1000, 0.1032, 0.1140], [-0.1000, 0.1290, 0.1100], [-0.1000, 0.1402, 0.0960], [-0.1000, 0.1415, 0.0700], [-0.1000, 0.1389, 0.0480], [-0.1000, 0.1324, SILL]], [[-0.1000, 0.062, 0.1130], [-0.1000, 0.070, 0.1000], [-0.1000, 0.070, 0.0900], [-0.1000, 0.070, 0.0800], [-0.1000, 0.070, 0.0700], [-0.1000, 0.070, 0.0500], [-0.1000, 0.070, SILL]]], { dir: [-1, 0, 0], ...CARBON, ...FINE }),
  ...PODS.flatMap(([f, g, r]) => K.liftPod(f, g, r, P0, P1, { under: 1, ribs: 0, sides: 14, emit: [120, 240, 232] })),
  K.rbox('cab floor pan', [BACK + 0.006, 0.470], [0, 0.150], [0.034, 0.042], 0.003, { role: 'strut', paint: 'frame' }),
]);

// ── Camera arms and wipers ───────────────────────────────────────────────────
const hang = K.mirror('hang-ons', [
  ...K.camera(0.3980, 0.1580, 0.1920, 0.3300, { cap: 'gloss', paint: 'gloss' }),
  G.ribbon('camera light', [[r0 + 0.8, s(0) - 0.2], [r0 + 0.8, s(0) + 0.2]], 0.0020, 0.0016, { ...LIT }),
  ...K.wiper(G, [r0 + 0.1, 0.8], [r0 + 1.7, 5.2], [[r0 + 0.3, 6.6], [r0 + 3.1, 4.2]]),
]);
const unit = [...K.sideLetters('unit number', 'UNIT 12', [0.2060, 0.2360], 0.1652, 0.0205, { paint: 'silver' }), K.mirror('unit rule', [K.bar('unit rule', [0.143, 0.269], [0.1642, 0.1656], [0.2130, 0.2152], { glow: 1 })])];

// ── Behind the cab ───────────────────────────────────────────────────────────
const chassis = K.chassis(T, { fore: 0.460, deckW: 0.42, lampW: 0.030 });
const pack = [
  ...K.airLines(0.108, 0.124, 0.270, [-0.060, -0.044, 0.052]),
  K.mirror('cab back', [
    K.rbox('air tank', [0.0900, 0.1150], [0.022, 0.104], [0.1160, 0.1410], 0.0122, { seg: 3, paint: 'steel', role: 'strut', ...FINE }),
    K.bar('tail light line', [0.1145, 0.1170], [0.008, 0.096], [0.4960, 0.5005], { role: 'window', tint: [226, 56, 48] }),
    K.rbox('work lamp', [0.1100, 0.1170], [0.078, 0.100], [0.4700, 0.4840], 0.0018, { ...CARBON, ...FINE }), K.bar('work lamp lens', [0.1090, 0.1106], [0.080, 0.098], [0.4720, 0.4820], { role: 'window', tint: LED }),
  ]),
];
const inside = [
  ...K.cabInside({ back: BACK + 0.004, dash: 0.436, W: 0.150, floor: 0.130, belt: 0.296, roof: 0.520, seatF: 0.322, gSeat: 0.072, wheel: 0.406, bunk: 0.086 }),
  K.mirror('lining', K.lining(cab, rB, cab.roofRow + 3, holes)),
];

K.writeEdition('drayman', {
  script: 'drayman-2076.mjs', name: 'Vachon Drayman 2076',
  note: 'The Drayman after the Strand (docs/proposals/hover-rigs.md): a dark, smooth cab-over with a lit visor and its pods behind skirts.',
  // Navy follows the booth's base colour and flash; the rest are fixed.
  paints: {
    navy: { rgb: [27, 42, 68], livery: 'base', tex: 'paint', note: 'the body: the booth colour, smooth' },
    gloss: { rgb: [12, 15, 21], livery: 'fixed', mat: 'gloss', note: 'the mask round the glass, sensor housings, mirror arms' },
    silver: { rgb: [204, 214, 224], livery: 'fixed', mat: 'satin', note: 'the badge and the unit number' },
    carbon: { rgb: [24, 27, 32], livery: 'fixed', mat: 'satin', tex: 'carbon', note: 'rocker, intake, splitter' },
    titanium: { rgb: [150, 156, 166], livery: 'fixed', mat: 'bare', tex: 'brushed', note: 'the masts' },
    cabseat: { rgb: [70, 86, 104], livery: 'fixed', mat: 'satin', tex: 'fabric', note: 'the cab through the glass: grey-blue cloth' },
    cabtrim: { rgb: [66, 74, 86], livery: 'fixed', mat: 'matte', note: 'the cab through the glass: dash and lining' },
  },
  tractor: [K.mirror('cab', cabParts), nose, roof, masts, under, hang, unit, chassis, pack, inside],
  truck: { sleeper: T.sleeper, beacon: [0.200, toh(0.604) + 0.034], door: { f0: 0.292, f1: 0.352, z0: 0.090, z1: 0.140, g: 0.1652 } },
  geom: { nose0: 0.45, nose1: 0.495, lampF: 0.490, lampG: 0.118, lampMidZ: toh(0.186), markF: 0.3985, markZ: toh(0.545) },
  pods: PODS, halo: P1 + 0.001,
  screen: { G, at: screen },
  anchors: {
    barF: 0.5160, nose0: 0.420, mascot: [0.4960, toh(0.0350)], roofZ: toh(0.604), lightBarF: 0.300, beaconF: 0.200, totemF: 0.190, aerialF: 0.176,
    cage: [0.262, 0.132], parapet: [0.262, 0.132], stackF: MAST, stackTop: toh(MTOP), stacks: [-MG, MG],
  },
  trailer: {},
});
