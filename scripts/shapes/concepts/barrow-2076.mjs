// The Krell Barrow 2076: writes content/vehicle_models/mesh_truck_scrapper_2076.json, and names it as
// the 2076 edition in mesh_truck_scrapper.json's `variants`.
//
//   node scripts/shapes/concepts/barrow-2076.mjs
//   then: npm run vehicles:bake
//   see it: the Modelshop subject vehicle:truck/scrapper~e2076, or any variant with ~e2076 after +t
//
// The Barrow fifty years after the cage cab, after the Mule in the Hover Rig Expo concept
// (docs/proposals/hover-rigs.md): a snub cab-over that has had three owners and been hit by all of
// them. The two sides don't match. The left has a pearl door off a Courier, an LED unit where its lamp
// was, a camera, and no front wing, so the pod under it shows; the right has its quarter in primer, an old round
// sealed beam taped into its bezel, a flat mirror and a wing. The screen is taped across a crack, a
// bar is gone from the grille and another is bent, patches are riveted over the rot, a spare pod is
// strapped to the roof and the fleet number 4471 is stencilled on both quarters. A bobtail carries
// odd crates in a stake bed.
//
// ⚠ THE KINGPIN, THE CAB'S BACK AND THE BOX NOSE ARE THE STOCK BARROW'S, because every trailer fits
// them; so are the frame's end and the width. Nothing stands aft of cab0 above the trailer's floor
// while a box is on (scripts/shapes/meshes.mjs): the stake bed goes when one is hitched.
//
// ⚠ THIS OVERWRITES THE JSON. Edit this file, not the mesh in the Modelshop. The shared pieces, and why
// heights here are written 1.6 times over, are in bigrig-lib.mjs.
import * as K from './bigrig-lib.mjs';
const { range, lerp, FINE, toh, toH, port } = K;
const { T } = K.stockTruck('scrapper');
const W = T.w, F0 = T.geom.frame0, CAB0 = T.geom.cab0;

const BODY = { paint: 'body' }, PRIMER = { paint: 'primer', role: 'body' }, RUST = { paint: 'rust', role: 'strut' }, IRON = { paint: 'iron', role: 'strut' }, TAPE = { paint: 'tape', role: 'strut' };
const LED = [242, 240, 226], AMBER = [240, 156, 48];

// ── The cab ── Flat screens, a flat roof and hardly a curve in it.
const SILL = 0.092, BELT = 0.262, GLASS0 = 0.278, GLASS1 = 0.398, BACK = 0.200;
//            H      F       bow    W       rF     B      rB
const keys = [[0.086, 0.4680, 0.006, 0.1370, 0.018, BACK, 0.010], [0.104, 0.4720, 0.006, 0.1400, 0.020, BACK, 0.010], [BELT, 0.4740, 0.006, 0.1400, 0.022, BACK, 0.010],
  [0.278, 0.4690, 0.006, 0.1390, 0.022, BACK, 0.010], [0.398, 0.4430, 0.007, 0.1310, 0.022, BACK, 0.012], [0.414, 0.4390, 0.007, 0.1300, 0.022, BACK, 0.012], [0.440, 0.4260, 0.008, 0.1270, 0.024, BACK, 0.014]];
const KT = K.table(keys), pillar = (H) => { const [F, bow, , rF] = KT(H); return F - bow - rF; };
const rows = [SILL, 0.100, 0.112, 0.140, 0.170, 0.200, 0.230, BELT - 0.008, BELT, 0.270, GLASS0, 0.302, 0.326, 0.350, 0.374, GLASS1, 0.408, 0.418, 0.430, 0.440];
const cab = K.cabShell({ keys, rows, roof: { r: 0.013, crown: 0.003, n: 2 }, nFront: 6, nCorner: 4, nRear: 2,
  sides: [(H) => pillar(H) - 0.007, () => 0.3840, () => 0.3380, () => 0.2920, () => 0.2800, () => 0.2380] });
const G = cab.G, C = cab.col, R = (H) => rows.indexOf(H);
const [rB, r0, r1] = [R(BELT), R(GLASS0), R(GLASS1)];
const s = (i) => C.side + i;   // 0 the pillar's back edge, 1 the door glass's front, 2 the middle, 3 its back, 4..5 the quarter light
const screen = [r0, r1, 0, C.corner + 3], door = [r0, r1, s(1), s(3)], quarter = [r0, r1 - 1, s(4), s(5)], backGlass = [r0 + 1, r1 - 1, C.back + 1, C.end];
const holes = [screen, door, quarter, backGlass];
const cabParts = [
  ...G.around('cab', 0, cab.roofRow, 0, C.end, holes, { ...BODY, ...FINE }), G.patch('cab roof', cab.roofRow, G.nr - 1, 0, C.end, { ...PRIMER, ...FINE }),
  G.patch('cab (far)', 0, r0, 0, C.end, { ...BODY, far: 5 })[1], G.patch('cab head (far)', r1, G.nr - 1, 0, C.end, { ...PRIMER, far: 5 })[1],
  G.patch('cab side (far)', r0, r1, s(3), C.end, { ...BODY, far: 5 })[1],
  ...K.pane(G, 'windscreen', ...screen, { art: 'truckcab', far: 5 }), ...K.pane(G, 'door glass', ...door, { far: 5 }), ...K.pane(G, 'quarter light', ...quarter, {}), ...K.pane(G, 'back glass', ...backGlass, {}),
  G.patch('pillar', r0, r1, C.corner + 3, s(1), { ...IRON, lift: 0.0010, ...FINE }),
  G.patch('b-post', r0, r1, s(3), s(4), { ...IRON, lift: 0.0010, ...FINE }),
  // a drip rail along the roof's edge, a weld seam at the waist, and the sill's angle iron
  G.bead('drip rail', range(0, C.rear, 14).map((c) => [cab.roofRow - 0.3, c]), 0.0022, { ...IRON, sides: 5, lift: 0.0012 }),
  G.ribbon('waist strap', range(C.corner + 2, C.rear, 8).map((c) => [rB + 0.4, c]), 0.0070, 0.0016, { ...IRON }),
  G.ribbon('sill iron', range(C.corner + 1, C.rear, 8).map((c) => [0.55, c]), 0.0110, 0.0016, { ...IRON }),
  ...K.rivets('sill bolt', range(s(1), C.rear - 0.3, 7).map((c) => G.at(0.55, c, 0.0016)), [0, 1, 0], 0.0019, { bright: 1 }),
  // the door's shut line and hinges
  G.ribbon('door shut line', [...range(rB + 0.2, 1.3, 6).map((r) => [r, s(1) - 0.6]), ...range(s(1) - 0.6, s(3) + 0.5, 5).map((c) => [1.3, c]), ...range(1.3, rB + 0.2, 6).map((r) => [r, s(3) + 0.5])], 0.0022, 0.0006, { paint: 'dark' }),
  ...[0.128, 0.226].flatMap((H) => [K.lathe('door hinge', [0.3905, 0.1420, H], [0, 0, 1], [[0, 0.0028], [0.014, 0.0028]], { sides: 7, ...IRON, ...FINE }), K.bar('hinge strap', [0.3650, 0.3900], [0.1402, 0.1420], [H + 0.003, H + 0.011], RUST)]),
  K.grab('door handle', [[0.3000, 0.1400, 0.2360], [0.3015, 0.1442, 0.2360], [0.3225, 0.1442, 0.2360], [0.3240, 0.1400, 0.2360]], 0.0020),
  K.grab('grab rail', [[0.2860, 0.1385, 0.200], [0.2855, 0.1465, 0.207], [0.2855, 0.1440, 0.372], [0.2860, 0.1340, 0.380]], 0.0026, { ...IRON }),
];
// What's different on each side.
const rightSide = [
  G.patch('primer quarter', 2, rB - 1, s(4) - 1, C.rear, { ...PRIMER, lift: 0.0012, ...FINE }),
  G.patch('nose corner patch', 2, 4, C.corner + 1, s(0), { ...RUST, lift: 0.0018, ...FINE }), ...K.rivets('patch rivet', [[2.3, C.corner + 1.3], [2.3, s(0) - 0.3], [3.7, C.corner + 1.3], [3.7, s(0) - 0.3]].map(([r, c]) => G.at(r, c, 0.0018)), [0.5, 1, 0], 0.0017),
  G.ribbon('quarter tape', [[r0 + 0.1, s(4) + 0.05], [r1 - 1.1, s(5) - 0.05]], 0.0060, 0.0018, TAPE), G.ribbon('quarter tape', [[r1 - 1.1, s(4) + 0.05], [r0 + 0.1, s(5) - 0.05]], 0.0060, 0.0024, TAPE),
  // the crack in the screen, and the tape over it
  ...[[[r0 + 0.2, 2.2], [r0 + 1.9, 4.6]], [[r0 + 1.9, 4.6], [r0 + 2.4, 6.9]], [[r0 + 1.9, 4.6], [r1 - 0.4, 5.0]], [[r0 + 1.9, 4.6], [r0 + 3.0, 2.6]]].map((p) => G.ribbon('screen crack', p, 0.0011, 0.0008, { role: 'window', tint: [206, 220, 226] })),
  G.ribbon('screen tape', range(0, 1, 4).map((t) => [r0 + 0.5 + t * 3.0, 3.0 + t * 3.4]), 0.0064, 0.0016, TAPE), G.ribbon('screen tape', range(0, 1, 4).map((t) => [r0 + 3.2 - t * 2.4, 3.6 + t * 2.2]), 0.0064, 0.0022, TAPE),
  ...K.mirrors(0.4250, 0.1380, 0.1660, 0.284, 0.372, { paint: 'rust', arm: 'iron', w: 0.0140 }),
];
const leftSide = port([
  // the Courier's door, in its own pearl, on rivets instead of hinges that fit
  G.patch('donor door', 1, rB - 1, s(1), s(3), { paint: 'donor', role: 'body', lift: 0.0016, ...FINE }), G.patch('donor door head', rB - 1, r0, s(1), s(3), { paint: 'donor', role: 'body', lift: 0.0016, ...FINE }),
  G.ribbon('donor line', [[4.3, s(1)], [4.3, s(3)]], 0.0040, 0.0024, { paint: 'gilt', role: 'body' }),
  ...K.rivets('door rivet', range(1.4, rB - 1.4, 5).flatMap((r) => [[r, s(1) + 0.08], [r, s(3) - 0.08]]).map(([r, c]) => G.at(r, c, 0.0016)), [0, 1, 0], 0.0018, { bright: 1 }),
  G.patch('quarter patch', 2, 4, s(4) + 0, s(5) + 1, { ...RUST, lift: 0.0016, ...FINE }), ...K.rivets('patch rivet', [[2.3, s(4) + 0.2], [2.3, s(5) + 0.6], [3.7, s(4) + 0.2], [3.7, s(5) + 0.6]].map(([r, c]) => G.at(r, c, 0.0016)), [0, 1, 0], 0.0017),
  G.ribbon('door tape', [[r0 + 0.2, s(3) + 0.02], [r1 - 0.3, s(3) + 0.02]], 0.0060, 0.0020, TAPE),
  ...K.camera(0.4180, 0.1340, 0.1620, 0.3300, { cap: 'donor', paint: 'iron' }),
]);

// ── The snout ── A box on the front with the cooler in it: a cage of bars, one gone and one bent.
const SN = 0.5120, gb = range(-0.0560, 0.0560, 8);
const snout = [
  K.rbox('snout', [0.4600, SN], [-0.0800, 0.0800], [0.1040, 0.2420], 0.0150, { seg: 3, hold: 1, ...BODY, ...FINE }), K.rbox('snout (far)', [0.4600, SN], [-0.0800, 0.0800], [0.1040, 0.2420], 0.010, { ...BODY, ...K.FAR }),
  K.rbox('cooler', [SN - 0.004, SN + 0.0012], [-0.0630, 0.0630], [0.1220, 0.2060], 0.0010, { role: 'strut', paint: 'dark', ...FINE }),
  ...range(0.1280, 0.2000, 9).map((H) => K.bar('cooler fin', [SN + 0.0010, SN + 0.0018], [-0.0610, 0.0610], [H - 0.0009, H + 0.0009], { paint: 'steel' })),
  K.pipe('grille frame', [[SN + 0.002, -0.0630, 0.1220], [SN + 0.002, 0.0630, 0.1220], [SN + 0.002, 0.0630, 0.2060], [SN + 0.002, -0.0630, 0.2060], [SN + 0.002, -0.0630, 0.1215]], 0.0032, { sides: 6, ...IRON, ...FINE }),
  // The bars stand clear of the frame and the fins: a bright part never shares a slice of f with the panel behind it.
  ...gb.map((g, i) => i !== 2 && K.pipe('grille bar', i === 6 ? [[SN + 0.0095, g, 0.1220], [SN + 0.0145, g - 0.0060, 0.1580], [SN + 0.0095, g - 0.0010, 0.2060]] : [[SN + 0.0095, g, 0.1220], [SN + 0.0095, g, 0.2060]], 0.0027, { sides: 6, bright: 1, ...FINE })),
  // louvres and two catches in its lid, and a strap that holds it shut
  K.mirror('snout lid', [
    ...range(0.4780, 0.5000, 3).map((f) => K.bar('lid louvre', [f, f + 0.0034], [0.0180, 0.0600], [0.2410, 0.2440], { paint: 'dark' })),
    K.rbox('lid catch', [0.5060, 0.5135], [0.0640, 0.0720], [0.2160, 0.2340], 0.0012, { bright: 1, ...FINE }),
    ...range(0.1160, 0.2300, 4).map((H) => K.lathe('snout rivet', [0.4860, 0.0800, H], [0, 1, 0], [[0, 0.0018], [0.0013, 0.0014], [0.0018, 0.0001]], { sides: 6, paint: 'steel', caps: false, ...FINE })),
  ]),
  K.skin('lid strap', [[0.4680, 0.2480], [0.4900, 0.2440], [0.5060, 0.2425], [SN + 0.0012, 0.2340], [SN + 0.0016, 0.2120]].map(([f, H]) => [[f, -0.0060, H], [f, 0.0060, H]]), { dir: [1, 0, 1], paint: 'strap', role: 'strut', ...FINE }), K.bar('strap buckle', [SN + 0.001, SN + 0.0036], [-0.0080, 0.0080], [0.2200, 0.2300], { bright: 1 }),
];
// The sun-ring badge, screwed over the cooler, in the booth's brightwork.
const bf = SN + 0.0076, bH = 0.1640;
const badge = [
  K.lathe('sun ring', [bf, 0, bH], [1, 0, 0], [[-0.0010, 0.0200], [0.0016, 0.0196], [0.0016, 0.0158], [-0.0010, 0.0154]], { sides: 20, bright: 1, caps: false, ...FINE }),
  K.lathe('sun disc', [bf, 0, bH], [1, 0, 0], [[-0.0004, 0.0100], [0.0020, 0.0088], [0.0034, 0.0044], [0.0036, 0.0001]], { sides: 14, bright: 1, caps: false, ...FINE }),
  ...range(0, 7, 7).map((k) => { const a = k / 8 * 2 * Math.PI + Math.PI / 8, u = [0, Math.cos(a), Math.sin(a)], t = [0, -Math.sin(a), Math.cos(a)], p = (r, w, d) => [bf + d, u[1] * r + t[1] * w, bH + u[2] * r + t[2] * w]; return K.skin('sun ray', [[p(0.0210, -0.0030, 0), p(0.0210, 0, 0.0014), p(0.0210, 0.0030, 0)], [p(0.0300, -0.0002, 0), p(0.0300, 0, 0.0004), p(0.0300, 0.0002, 0)]], { dir: [1, 0, 0], bright: 1, ...FINE }); }),
];

// ── The lamps ── A round sealed beam on the right with tape across it; whatever fitted on the left.
const LG = 0.1080, LH = 0.1520, LF = 0.4900;
const lamps = [
  ...K.roundLamp(LF, LG, LH, 0.0175, { shell: 'iron', tint: [252, 232, 176] }),
  K.skin('lamp tape', range(-1, 1, 4).map((t) => [[LF + 0.0045, LG + t * 0.0200 - 0.0022, LH + t * 0.0150 + 0.0028], [LF + 0.0045, LG + t * 0.0200 + 0.0022, LH + t * 0.0150 - 0.0028]]), { dir: [1, 0, 0], ...TAPE, ...FINE }),
  K.rbox('lamp unit', [LF - 0.0200, LF + 0.0010], [-LG - 0.0220, -LG + 0.0220], [LH - 0.0150, LH + 0.0150], 0.0030, { ...IRON, ...FINE }),
  ...[-1, 0, 1].map((k) => K.rbox('headlamp', [LF - 0.001, LF + 0.0024], [-LG + k * 0.0138 - 0.0058, -LG + k * 0.0138 + 0.0058], [LH - 0.0110, LH + 0.0110], 0.0020, { role: 'window', tint: LED })),
  K.mirror('lamp fittings', [
    K.bar('lamp bracket', [0.4600, LF - 0.012], [LG - 0.0060, LG + 0.0060], [LH - 0.0220, LH - 0.0150], RUST),
    K.rbox('indicator', [0.4680, 0.4745], [LG - 0.0120, LG + 0.0120], [0.1900, 0.2020], 0.0016, { role: 'window', tint: AMBER, ...FINE }),
  ]),
];

// ── The bumper ── A length of channel, bull bars welded to it, a winch between them.
const front = [
  K.beam('bumper', [[0.5060, 0.0440], [0.5290, 0.0440], [0.5310, 0.0470], [0.5310, 0.0850], [0.5290, 0.0880], [0.5060, 0.0880]], [-0.1380, -0.1200, -0.1000, 0, 0.1000, 0.1200, 0.1380], (g) => Math.max(0, Math.abs(g) - 0.1) * 0.55, { ...RUST }),
  K.mirror('bull bar', [
    K.pipe('bull bar', K.spline([[0.5260, 0.0880, 0.0700], [0.5380, 0.0880, 0.1000], [0.5380, 0.0860, 0.1760], [0.5320, 0.0740, 0.2020], [0.5320, 0, 0.2060]], 4), 0.0046, { sides: 7, ...IRON, ...FINE }),
    K.pipe('bull rail', [[0.5380, 0.0880, 0.1260], [0.5380, 0, 0.1260]], 0.0036, { sides: 6, ...IRON, ...FINE }),
    K.pipe('bull stay', [[0.5320, 0.0780, 0.1960], [0.5060, 0.0720, 0.2060]], 0.0032, { sides: 6, ...IRON, ...FINE }),
    K.pipe('tow eye', range(0, 1, 10).map((t) => [0.5350 + 0.0080 * Math.cos(t * 2 * Math.PI), 0.1120, 0.0560 + 0.0100 * Math.sin(t * 2 * Math.PI)]), 0.0030, { sides: 6, paint: 'strap', caps: false, ...FINE }),
    ...[0.0540, 0.0780].map((H) => K.lathe('bumper bolt', [0.5310, 0.0980, H], [1, 0, 0], [[0, 0.0032], [0.0024, 0.0028]], { sides: 6, bright: 1, ...FINE })),
    K.rbox('winch cheek', [0.5260, 0.5440], [0.0340, 0.0400], [0.0880, 0.1120], 0.0016, { ...IRON, ...FINE }),
  ]),
  K.lathe('winch drum', [0.5360, -0.0340, 0.1000], [0, 1, 0], [[0, 0.0092], [0.0060, 0.0092], [0.0062, 0.0074], [0.0618, 0.0074], [0.0620, 0.0092], [0.0680, 0.0092]], { sides: 12, paint: 'steel', ...FINE }),
  ...range(-0.0240, 0.0240, 12).map((g) => K.lathe('winch cable', [0.5360, g - 0.0018, 0.1000], [0, 1, 0], [[0, 0.0076], [0.0018, 0.0088], [0.0036, 0.0076]], { sides: 9, paint: 'dark', caps: false, ...FINE })),
  K.pipe('winch hook', [[0.5450, 0.0120, 0.0960], [0.5450, 0.0120, 0.0720], [0.5430, 0.0100, 0.0640], [0.5410, 0.0060, 0.0600], [0.5410, 0.0020, 0.0640]], [0.0014, 0.0016, 0.0026, 0.0026, 0.0014], { sides: 6, paint: 'strap', ...FINE }),
];

// ── The roof ── Marker lamps with two of the five out, and a spare pod strapped into a cradle.
const ROOF = 0.4560, PF = 0.2700;
const roof = [
  ...[-2, -1, 0, 1, 2].flatMap((i) => K.marker([0.4150 - 0.002 * i * i, i * 0.0470, 0.4490], [0.5, 0, 1], 0.0050, i === -1 || i === 2 ? [62, 48, 38] : AMBER)),
  K.mirror('pod cradle', [
    K.pipe('cradle rail', [[PF - 0.0480, 0.0420, ROOF - 0.002], [PF - 0.0480, 0.0420, ROOF + 0.0090], [PF + 0.0480, 0.0420, ROOF + 0.0090], [PF + 0.0480, 0.0420, ROOF - 0.002]], 0.0028, { sides: 6, ...IRON, ...FINE }),
  ]),
  ...[-0.026, 0.026].map((d) => K.bar('cradle bar', [PF + d - 0.0030, PF + d + 0.0030], [-0.0420, 0.0420], [ROOF + 0.0060, ROOF + 0.0110], IRON)),
  K.lathe('spare pod', [PF, 0, ROOF + 0.0100], [0, 0, 1], [[0, 0.0330], [0.0030, 0.0380], [0.0100, 0.0380], [0.0120, 0.0350], [0.0220, 0.0350], [0.0240, 0.0380], [0.0300, 0.0380], [0.0320, 0.0340], [0.0310, 0.0270], [0.0240, 0.0250], [0.0230, 0.0001]], { sides: 18, paint: 'pod', ...FINE }),
  K.lathe('spare pod hub', [PF, 0, ROOF + 0.0100], [0, 0, 1], [[0.0220, 0.0090], [0.0320, 0.0080], [0.0350, 0.0001]], { sides: 10, ...RUST, caps: false, ...FINE }),
  ...range(0, 7, 7).map((i) => { const a = i / 8 * 2 * Math.PI, u = [Math.cos(a), Math.sin(a)], t = [-u[1], u[0]], p = (r, k, H) => [PF + u[0] * r + t[0] * k, u[1] * r + t[1] * k, ROOF + 0.0100 + H]; return K.skin('spare vane', [[p(0.0080, -0.002, 0.0240), p(0.0080, 0.002, 0.0300)], [p(0.0255, 0, 0.0250), p(0.0255, 0.0090, 0.0300)]], { dir: [0, 0, 1], paint: 'steel', role: 'strut', ...FINE }); }),
  ...[-0.0130, 0.0130].map((d) => K.skin('pod strap', [[-0.0440, 0.0090], [-0.0390, 0.0300], [-0.0340, 0.0440], [0.0340, 0.0440], [0.0390, 0.0300], [0.0440, 0.0090]].map(([g, H]) => [[PF + d - 0.0040, g, ROOF + H], [PF + d + 0.0040, g, ROOF + H]]), { from: [PF + d, 0, ROOF], paint: 'strap', role: 'strut', ...FINE })),
  // a jerry can and a bedroll beside it, roped on
  K.rbox('jerry can', [0.3380, 0.3720], [-0.0980, -0.0620], [ROOF - 0.002, ROOF + 0.0260], 0.0050, { seg: 2, paint: 'ammo', role: 'body', ...FINE }), K.bar('can handle', [0.3460, 0.3640], [-0.0830, -0.0770], [ROOF + 0.0260, ROOF + 0.0310], { paint: 'ammo' }),
  K.lathe('bedroll', [0.2360, 0.0800, ROOF + 0.0110], [1, 0, 0], [[0, 0.0090], [0.0020, 0.0130], [0.0880, 0.0130], [0.0900, 0.0090]], { sides: 12, paint: 'canvas', ...FINE }), ...[0.2540, 0.3080].map((f) => K.lathe('bedroll strap', [f, 0.0800, ROOF + 0.0110], [1, 0, 0], [[-0.0024, 0.0136], [0.0024, 0.0136]], { sides: 12, paint: 'strap', caps: false, ...FINE })),
];

// ── Below the sill ── A tank and a tool box, a wing on one side only at the front, checker plate over the rears.
const PODS = [[0.4020, 0.0980, 0.0400], [0.1290, 0.0980, 0.0380], [0.0470, 0.0980, 0.0380]], P0 = toH(0.016), P1 = 0.072;
const wingAt = (paint) => K.wing('front wing', [[0.4600, 0.0520], [0.4560, 0.0780], [0.4380, 0.0940], [0.4020, 0.0990], [0.3700, 0.0950], [0.3500, 0.0780], [0.3460, 0.0520]], [0.0720, 0.1400], { crown: 0.002, skirt: 0.014, n: 3, paint, far: 4 });
const rear = K.wing('rear wing', [[0.1790, 0.0620], [0.1760, 0.0880], [0.1600, 0.1020], [0.1290, 0.1060], [0.0880, 0.1060], [0.0470, 0.1060], [0.0230, 0.1000], [0.0110, 0.0860], [0.0085, 0.0620]], [0.0740, 0.1400], { crown: 0.001, skirt: 0.012, n: 3, paint: 'rust', far: 4 });
const gear = [
  K.mirror('running gear', [
    ...PODS.flatMap(([f, g, r], i) => [...K.liftPod(f, g, r, P0, P1, { under: i > 0 ? 1 : 0, ribs: 12, emit: [150, 224, 250] }), ...K.podArm(f, g, r, P1, W * 0.42, 1)]),
    ...rear.parts, ...K.rivets('wing bolt', range(3, rear.G.nr - 4, 6).map((r) => rear.G.at(r, rear.G.nc - 2, 0.0004)), [0, 1, 0.3], 0.0020, { bright: 1 }),
    ...K.step('step', 0.2960, 0.3440, 0.1100, 0.1440, 0.0620, { ribs: 5, paint: 'iron' }), ...[0.2990, 0.3410].map((f) => K.bar('step hanger', [f - 0.0020, f + 0.0020], [0.1330, 0.1370], [0.0620, 0.0930], IRON)),
    K.rbox('cab floor pan', [BACK + 0.004, 0.4600], [0, 0.1330], [0.0840, 0.0940], 0.003, { role: 'strut', paint: 'frame' }),
  ]),
  ...wingAt('primer').parts,
  ...K.tank('tank', 0.1980, 0.2860, 0.1040, 0.0640, 0.0300, { paint: 'drum' }),
  // the left has a tool box where the other tank was, with a padlock on it, and a bare stay where the wing bolted
  ...port([
    K.rbox('tool box', [0.2000, 0.2840], [0.0740, 0.1380], [0.0340, 0.0880], 0.0040, { hold: 1, ...IRON, ...FINE }), K.rbox('tool box lid', [0.2020, 0.2820], [0.1370, 0.1396], [0.0400, 0.0820], 0.0020, { ...RUST, ...FINE }),
    K.rbox('padlock', [0.2370, 0.2470], [0.1392, 0.1430], [0.0720, 0.0820], 0.0014, { paint: 'gilt', role: 'body', ...FINE }), K.pipe('padlock shackle', [[0.2385, 0.1410, 0.0815], [0.2390, 0.1410, 0.0870], [0.2450, 0.1410, 0.0870], [0.2455, 0.1410, 0.0815]], 0.0010, { sides: 5, bright: 1, ...FINE }),
    K.pipe('wing stay', [[0.4020, 0.0700, 0.0920], [0.4020, 0.1180, 0.0960], [0.4020, 0.1300, 0.0920]], 0.0026, { sides: 6, ...RUST, ...FINE }), K.pipe('wing stay', [[0.4440, 0.0900, 0.0900], [0.4480, 0.1220, 0.0860]], 0.0026, { sides: 6, ...RUST, ...FINE }),
  ]),
];

// ── Stacks ── Two at the cab's back corners, rusted, their mouths still hot.
const STACK = CAB0 + 0.0030, SG = 0.1200, MTOP = 0.5360;
const stacks = K.mirror('stacks', [
  ...K.stack(STACK, SG, 0.112, MTOP, 0.0098, { paint: 'exhaust', guard: 'rust', g0: 0.22, g1: 0.60 }),
  K.lathe('stack tip', [STACK, SG, MTOP], [0, 0, 1], [[-0.0100, 0.0102], [0.0004, 0.0108]], { sides: 14, glow: 1, caps: false, ...FINE }),
  ...[0.204, 0.394].map((H) => K.bar('stack clamp', [STACK, BACK + 0.004], [SG - 0.0100, SG + 0.0060], [H, H + 0.0070], IRON)),
]);

// ── Behind the cab ── The deck, and a stake bed of odd freight when there's no box on it.
const chassis = K.chassis(T, { fore: 0.450, deckW: 0.60, lampW: 0.028, tread: false });
const B0 = F0 + 0.004, B1 = CAB0 - 0.008, BZ = toH(0.0835), BW = W * 0.86, D = { whenNot: 'trailer' };
const plank = (f0, f1, g0, g1, H0, H1, paint = 'crate') => K.bar('crate', [f0, f1], [g0, g1], [H0, H1], { paint, ...D });
// A slatted crate: boards on the faces, posts at the corners.
const crate = (f0, f1, g0, g1, H0, H1) => [
  K.bar('crate core', [f0 + 0.002, f1 - 0.002], [g0 + 0.002, g1 - 0.002], [H0, H1 - 0.002], { paint: 'dark', ...D }),
  ...range(0, 3, 3).flatMap((i) => { const h = (H1 - H0) / 4, a = H0 + i * h + 0.0008, b = a + h - 0.0018; return [plank(f0, f1, g1 - 0.003, g1, a, b), plank(f0, f1, g0, g0 + 0.003, a, b), plank(f0, f0 + 0.003, g0, g1, a, b), plank(f1 - 0.003, f1, g0, g1, a, b)]; }),
  ...range(0, 3, 3).map((i) => { const w = (g1 - g0) / 4; return plank(f0, f1, g0 + i * w + 0.0006, g0 + (i + 1) * w - 0.0006, H1 - 0.003, H1); }),
  ...[f0, f1].flatMap((f) => [g0, g1].map((g) => plank(f - 0.0026, f + 0.0026, g - 0.0026, g + 0.0026, H0, H1 + 0.001, 'plank'))),
];
const bed = [
  ...range(0, 5, 5).map((i) => { const w = 2 * BW / 6, g = -BW + i * w; return K.bar('bed board', [B0, B1], [g + 0.0008, g + w - 0.0008], [BZ, BZ + 0.005], { paint: 'plank', ...D }); }),
  K.mirror('stakes', [...range(B0 + 0.004, B1 - 0.004, 4).map((f) => K.bar('bed stake', [f - 0.003, f + 0.003], [BW - 0.004, BW + 0.002], [BZ - 0.010, BZ + 0.056], { ...IRON, ...D })), ...[0.026, 0.046].map((d) => K.bar('bed rail', [B0, B1], [BW - 0.001, BW + 0.003], [BZ + d - 0.004, BZ + d + 0.004], { paint: 'plank', ...D }))]),
  ...crate(0.0180, 0.0760, -0.0960, -0.0180, BZ + 0.005, BZ + 0.0720), ...crate(0.1080, 0.1540, -0.0860, -0.0340, BZ + 0.005, BZ + 0.0480),
  K.rbox('ammo box', [0.0960, 0.1600], [-0.0160, 0.0560], [BZ + 0.005, BZ + 0.0480], 0.0030, { paint: 'ammo', role: 'body', ...FINE, ...D }), K.rbox('ammo box lid', [0.0945, 0.1615], [-0.0175, 0.0575], [BZ + 0.0440, BZ + 0.0520], 0.0020, { paint: 'ammo', role: 'body', ...FINE, ...D }),
  ...[0.0, 0.040].map((g) => K.bar('box clasp', [0.0930, 0.0946], [g - 0.003, g + 0.003], [BZ + 0.0380, BZ + 0.0480], { bright: 1, ...D })),
  K.lathe('drum', [0.0440, 0.0560, BZ + 0.005], [0, 0, 1], [[0, 0.0280], [0.0020, 0.0290], [0.0240, 0.0290], [0.0260, 0.0304], [0.0280, 0.0290], [0.0520, 0.0290], [0.0540, 0.0304], [0.0560, 0.0290], [0.0780, 0.0290], [0.0800, 0.0296], [0.0800, 0.0270], [0.0770, 0.0268], [0.0770, 0.0001]], { sides: 16, paint: 'drum', role: 'body', ...FINE, ...D }),
  ...[[0.0470, 0.0790], [0.1300, 0.0560]].map(([f, h]) => K.pipe('chain', [[f, -BW, BZ + 0.046], [f, -0.0940, BZ + h], [f, 0.0560, BZ + h * 0.98 + (f < 0.1 ? 0.012 : -0.001)], [f, BW, BZ + 0.046]], 0.0020, { sides: 4, bright: 1, ...FINE, ...D })),
];
const pack = [
  ...K.airLines(0.176, 0.150, 0.262, [-0.046, -0.030, 0.040]),
  K.mirror('cab back', [K.rbox('work lamp', [0.1890, 0.2000], [0.0700, 0.0900], [0.4080, 0.4240], 0.0020, { ...IRON, ...FINE }), K.bar('work lamp lens', [0.1880, 0.1896], [0.0720, 0.0880], [0.4100, 0.4220], { role: 'window', tint: LED })]),
  // half a light line across the back: the other half is dead
  K.bar('tail light line', [0.1965, 0.1995], [-0.1000, -0.0040], [0.2480, 0.2530], { role: 'window', tint: [226, 60, 40] }), K.bar('dead light line', [0.1965, 0.1995], [0.0040, 0.1000], [0.2480, 0.2530], { paint: 'dark' }),
];
const hang = [
  K.mirror('wipers', K.wiper(G, [r0 + 0.1, 0.9], [r0 + 1.5, 4.2], [[r0 + 0.3, 5.2], [r0 + 2.7, 3.2]])),
  K.bar('screen post', [0.4560, 0.4720], [-0.0040, 0.0040], [0.2760, 0.2800], IRON), G.ribbon('screen post', [[r0, 0], [r1, 0]], 0.0100, 0.0016, { ...IRON }),
  ...K.sideLetters('fleet number', '4471', [0.2480, 0.2060], 0.1418, 0.0185, { paint: 'stencil' }),
];
const inside = [
  ...K.cabInside({ back: BACK + 0.004, dash: 0.424, W: 0.130, floor: 0.108, belt: 0.268, roof: 0.434, seatF: 0.326, gSeat: 0.062, wheel: 0.396, screens: 1, tier: 1 }),
  K.mirror('lining', K.lining(cab, rB, cab.roofRow + 2, holes)),
];

K.writeEdition('scrapper', {
  script: 'barrow-2076.mjs', name: 'Krell Barrow 2076',
  note: 'The Barrow after the Mule (docs/proposals/hover-rigs.md): a snub cab-over with a door off a Courier, a taped lamp and a spare pod on the roof.',
  // The cab follows the booth's base colour and flash, primer its trim colour; the rest are fixed.
  paints: {
    body: { rgb: [138, 74, 42], livery: 'base', tex: 'paint', note: 'the body: the booth colour' },
    primer: { rgb: [143, 142, 134], livery: 'trim', tex: 'paint', note: 'the roof, the right quarter and wing: the booth trim colour (primer at the factory)' },
    donor: { rgb: [226, 220, 206], livery: 'fixed', mat: 'pearl', tex: 'flake', note: 'the left door and camera, off a Courier 2076' },
    gilt: { rgb: [201, 162, 58], livery: 'fixed', mat: 'satin', note: 'the line on that door, and the padlock' },
    iron: { rgb: [62, 60, 58], livery: 'fixed', mat: 'steel', tex: 'cast', note: 'bull bars, straps, brackets, the grab rails' },
    exhaust: { rgb: [104, 84, 68], livery: 'fixed', mat: 'exhaust', tex: 'brushed', note: 'the stacks' },
    rust: { rgb: [112, 64, 40], livery: 'fixed', mat: 'matte', tex: 'cast', note: 'patch plates, bumper, rear wings, the mirror' },
    tape: { rgb: [176, 178, 172], livery: 'fixed', mat: 'satin', tex: 'fabric', note: 'tape' },
    stencil: { rgb: [228, 222, 204], livery: 'fixed', mat: 'matte', tex: 'paint', note: 'the fleet number' },
    strap: { rgb: [206, 122, 40], livery: 'fixed', mat: 'matte', tex: 'fabric', note: 'straps, tow eyes and the winch hook' },
    canvas: { rgb: [116, 112, 84], livery: 'fixed', mat: 'matte', tex: 'fabric', note: 'the bedroll' },
    crate: { rgb: [150, 114, 72], livery: 'fixed', mat: 'matte', tex: 'wood', note: 'crates' },
    plank: { rgb: [112, 88, 62], livery: 'fixed', mat: 'matte', tex: 'wood', note: 'the stake bed' },
    ammo: { rgb: [74, 88, 60], livery: 'fixed', mat: 'satin', tex: 'paint', note: 'the green box and the jerry can' },
    drum: { rgb: [46, 72, 112], livery: 'fixed', mat: 'satin', tex: 'paint', note: 'the drum and the tank off something else' },
    cabseat: { rgb: [112, 78, 52], livery: 'fixed', mat: 'matte', tex: 'fabric', note: 'the cab through the glass: worn cloth' },
  },
  tractor: [K.mirror('cab', cabParts), rightSide, leftSide, snout, badge, lamps, front, roof, gear, stacks, hang, chassis, bed, pack, inside],
  truck: { beacon: [0.3600, toh(ROOF) + 0.034], door: { f0: 0.3020, f1: 0.3740, z0: 0.0790, z1: 0.1420, g: 0.1420 } },
  geom: { nose0: 0.45, nose1: 0.512, lampF: LF, lampG: LG, lampMidZ: toh(LH), markF: 0.4150, markZ: toh(0.4540) },
  pods: PODS, halo: P1 + 0.001,
  screen: { G, at: screen },
  anchors: {
    barF: 0.5400, nose0: 0.440, mascot: [0.4960, toh(0.2450)], roofZ: toh(ROOF), lightBarF: 0.3960, beaconF: 0.3600, totemF: 0.3600, aerialF: 0.3560,
    cage: [0.3560, 0.2160], parapet: [0.3560, 0.2160], stackF: STACK, stackTop: toh(MTOP), stacks: [-SG, SG],
  },
  trailer: {},
});
