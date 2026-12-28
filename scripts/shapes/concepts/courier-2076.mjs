// The Ostrek Courier 2076: writes content/vehicle_models/mesh_truck_hauler_2076.json, and names it as
// the 2076 edition in mesh_truck_hauler.json's `variants`.
//
//   node scripts/shapes/concepts/courier-2076.mjs
//   then: npm run vehicles:bake
//   see it: the Modelshop subject vehicle:truck/hauler~e2076, or any variant with ~e2076 after +t
//
// The Courier fifty years after the chrome one, after the Aria GT in the Hover Rig Expo concept
// (docs/proposals/hover-rigs.md): a pearl streamliner. A long bonnet between two wings, a screen that
// wraps to the pillars, a roof that runs back into tail fins, gold where a 1957 truck had chrome, one
// blade of light across the nose, and the lift pods under full spats.
//
// ⚠ THE KINGPIN, THE CAB'S BACK AND THE BOX NOSE ARE THE STOCK COURIER'S, because every trailer fits
// them; so are the frame's end and the width. The nose is its own: it reaches f 0.615 where the stock
// truck stops at 0.42. Nothing stands aft of cab0 above the trailer's floor (scripts/shapes/meshes.mjs).
//
// ⚠ THIS OVERWRITES THE JSON. Edit this file, not the mesh in the Modelshop. The shared pieces, and why
// heights here are written 1.6 times over, are in bigrig-lib.mjs.
import * as K from './bigrig-lib.mjs';
const { range, lerp, FINE, FAR, CABIN, toh, toH } = K;
const { T } = K.stockTruck('hauler');
const W = T.w, CAB0 = T.geom.cab0, F0 = T.geom.frame0, PIN = (T.pin[0] + T.pin[1]) / 2;

const PEARL = { paint: 'pearl' }, GILT = { paint: 'gilt', role: 'body' }, CARBON = { paint: 'carbon', role: 'strut' };
const LED = [246, 242, 224];

// ── The cab ──────────────────────────────────────────────────────────────────
// It stands higher than the stock cab did, on tanks and steps you can see, with its roof at H 0.47 against a
// trailer's 0.58: a truck, where the stock height drew a pickup.
const SILL = 0.082, BELT = 0.262, GLASS0 = 0.277, GLASS1 = 0.432, BACK = 0.136;
//            H      F      bow    W       rF     B      rB
const keys = [[0.074, 0.408, 0.004, 0.144, 0.010, BACK, 0.014], [0.094, 0.409, 0.004, 0.1495, 0.010, BACK, 0.014], [0.205, 0.410, 0.005, 0.1495, 0.012, BACK, 0.014],
  [BELT, 0.414, 0.026, 0.1486, 0.036, BACK, 0.016], [0.290, 0.398, 0.030, 0.1455, 0.040, BACK, 0.018], [0.360, 0.348, 0.034, 0.1345, 0.044, BACK, 0.022], [0.446, 0.287, 0.036, 0.1195, 0.046, BACK, 0.026]];
const KT = K.table(keys), pillar = (H) => { const [F, bow, , rF] = KT(H); return F - bow - rF; };
const rows = [SILL, 0.090, 0.103, 0.135, 0.170, 0.205, 0.236, BELT, 0.269, GLASS0, 0.306, 0.336, 0.368, 0.401, GLASS1, 0.439, 0.446];
const cab = K.cabShell({ keys, rows, roof: { r: 0.020, crown: 0.004, n: 3 },
  sides: [(H) => Math.min(pillar(H) - 0.006, 0.376), () => 0.304, () => 0.232, () => 0.220, () => 0.172] });
const G = cab.G, C = cab.col, R = (H) => rows.indexOf(H);
const [rB, r0, r1] = [R(BELT), R(GLASS0), R(GLASS1)];
// columns down the side: the pillar's back edge, the door glass's front, the middle, its back, the quarter light
const sP = C.side, sA = sP + 1, sM = sP + 2, sD = sP + 3, sQ = sP + 4, sE = sP + 5;
const screen = [r0, r1, 0, C.corner + 4], door = [r0, r1, sA, sD], quarter = [r0, r1 - 1, sQ, sE];
const backGlass = [r0 + 1, r1 - 2, C.back + 1, C.end];
const holes = [screen, door, quarter, backGlass];
const cabParts = [
  // the skin, less the glass and the front the bonnet covers; coarse again for the far mesh
  ...G.around('cab', 0, G.nr - 1, 0, C.end, [...holes, [0, 4, 0, C.corner]], { ...PEARL, ...FINE }),
  G.patch('cab (far)', rB, cab.roofRow + 3, 0, C.end, { ...PEARL, far: 3 })[1],
  G.patch('flank (far)', 0, rB, C.corner, C.end, { ...PEARL, far: 4 })[1],
  G.patch('roof (far)', cab.roofRow + 3, G.nr - 1, 0, C.end, { ...PEARL, far: 3 })[1],
  ...K.pane(G, 'windscreen', ...screen, { art: 'truckcab', bright: 0, far: 3 }),
  ...K.pane(G, 'door glass', ...door, { far: 5 }), ...K.pane(G, 'quarter light', ...quarter, {}), ...K.pane(G, 'back glass', ...backGlass, {}),
  // black pillars between the panes, so the glass reads as one band
  ...[[r0, r1, C.corner + 4, sA], [r0, r1, sD, sQ]].map((q) => G.patch('pillar', ...q, { ...CARBON, lift: 0.0009, ...FINE })),
  // gold: the waistline from the cowl to the back, and a drip rail over the glass that runs on to the fin
  G.ribbon('waist line', range(C.corner + 1, C.back, C.back - C.corner - 1).map((c) => [rB + 0.4, c]), 0.0062, 0.0016, { ...GILT }),
  G.bead('drip rail', range(C.corner, C.rear, C.rear - C.corner).map((c) => [r1 + 0.7, c]), 0.0021, { ...GILT }),
  // the door: its shut line, a flush handle in a scoop, a hinge pair
  G.ribbon('door shut line', [...range(rB - 0.1, 1.2, 8).map((r) => [r, sA - 0.4]), ...range(sA - 0.4, sD + 0.55, 6).map((c) => [1.2, c]), ...range(1.2, rB - 0.1, 8).map((r) => [r, sD + 0.55])], 0.0019, 0.0005, { paint: 'dark' }),
  K.rbox('door handle', [0.244, 0.272], [0.1490, 0.1516], [0.2315, 0.2372], 0.0012, { bright: 1, ...FINE }),
  G.ribbon('handle light', [[5.7, sD - 0.62], [5.7, sD - 0.2]], 0.0016, 0.0006, { role: 'window', tint: [150, 226, 240] }),
  // the light line along the rocker, and the carbon under it
  G.ribbon('rocker light', range(C.corner + 2, C.rear, C.rear - C.corner - 2).map((c) => [1.6, c]), 0.0026, 0.0009, { glow: 1, role: 'window' }),
  G.patch('rocker', 0, 1, C.corner + 1, C.end, { ...CARBON, lift: 0.0008, ...FINE }),
  // louvres behind the door, let into the flank
  ...range(0.120, 0.204, 7).map((H, i) => K.bar('flank louvre', [0.152 + i * 0.0015, 0.206 - i * 0.0015], [0.1488, 0.1508], [H, H + 0.0056], CARBON)),
  K.bar('louvre trim', [0.150, 0.210], [0.1488, 0.1504], [0.2165, 0.2190], GILT),
];

// ── The bonnet, the wings and the nose ───────────────────────────────────────
// One net from the cowl over the nose to the chin. Columns: the centre, the bonnet's edge, the valley, the wing's
// crown and shoulder, down its side to the sill. The sill row lifts over the pod for the wheel arch.
const POD_F = 0.500, AR = 0.060, arch = (f) => { const d = Math.abs(f - POD_F); return d < AR ? 0.072 + Math.sqrt(1 - (d / AR) ** 2) * 0.056 : 0.072; };
const sec = (f, Hc, Hv, Hw, w = 0.1495) => { const b = arch(f); return [[f, 0, Hc], [f, 0.040, Hc - 0.003], [f, 0.074, Hc - 0.014], [f, 0.092, Hv], [f, 0.119, Hw], [f, 0.140, Hw - 0.015], [f, w, lerp(Hw, b, 0.38)], [f, w + 0.0006, lerp(Hw, b, 0.72)], [f, w, b]]; };
const F1 = POD_F + AR + 0.0015, CHIN = 0.052;
const nose = [
  sec(0.4005, 0.2660, 0.216, 0.215), sec(0.420, 0.2645, 0.211, 0.213), sec(POD_F - AR - 0.0015, 0.262, 0.204, 0.210), sec(POD_F - AR + 0.002, 0.2615, 0.203, 0.2095), sec(POD_F - 0.044, 0.2595, 0.199, 0.208), sec(POD_F - 0.022, 0.2555, 0.193, 0.205),
  sec(POD_F, 0.2505, 0.186, 0.201), sec(POD_F + 0.022, 0.244, 0.178, 0.1955), sec(POD_F + 0.043, 0.2355, 0.169, 0.188), sec(POD_F + AR - 0.002, 0.227, 0.161, 0.181), sec(F1, 0.2255, 0.1595, 0.1795),
  [[0.588, 0, 0.2085], [0.587, 0.040, 0.2045], [0.584, 0.072, 0.193], [0.579, 0.092, 0.150], [0.578, 0.117, 0.166], [0.575, 0.1365, 0.153], [0.571, 0.1475, 0.122], [0.570, 0.149, 0.090], [0.569, 0.1485, 0.070]],
  [[0.6055, 0, 0.190], [0.604, 0.040, 0.186], [0.599, 0.070, 0.175], [0.591, 0.092, 0.139], [0.590, 0.115, 0.146], [0.584, 0.133, 0.135], [0.576, 0.146, 0.111], [0.573, 0.1482, 0.084], [0.571, 0.148, 0.066]],
  [[0.6145, 0, 0.166], [0.613, 0.040, 0.163], [0.607, 0.069, 0.155], [0.597, 0.091, 0.127], [0.5965, 0.113, 0.123], [0.589, 0.131, 0.114], [0.5795, 0.1445, 0.097], [0.575, 0.1475, 0.077], [0.572, 0.1475, 0.062]],
  [[0.6175, 0, 0.128], [0.616, 0.040, 0.126], [0.610, 0.069, 0.121], [0.600, 0.091, 0.108], [0.598, 0.112, 0.100], [0.590, 0.130, 0.092], [0.580, 0.144, 0.080], [0.5755, 0.147, 0.068], [0.5725, 0.147, 0.058]],
  [[0.6165, 0, 0.084], [0.615, 0.040, 0.0835], [0.609, 0.069, 0.082], [0.600, 0.091, 0.079], [0.5965, 0.111, 0.075], [0.5885, 0.129, 0.070], [0.5795, 0.143, 0.064], [0.575, 0.1465, 0.058], [0.5725, 0.1468, 0.053]],
  [[0.606, 0, CHIN], [0.6045, 0.040, CHIN], [0.599, 0.069, CHIN], [0.592, 0.091, CHIN], [0.588, 0.110, CHIN], [0.581, 0.127, CHIN], [0.576, 0.140, CHIN], [0.573, 0.1455, CHIN], [0.572, 0.146, CHIN]],
];
const U = 3, V = 2, N = K.net(nose, U, V, { from: [0.50, 0, 0.11] });
const nr = N.nr - 1, nc = N.nc - 1, q = (i) => i * U, k = (i) => i * V;
const mouth = [q(12) + 1, q(15) - 1, 0, k(2) + 1], low = [q(14) + 1, q(15), k(3), k(5)], eye = [q(12) - 1, q(13) + 1, k(4) - 1, k(5) + 1];
const bonnet = [
  ...N.around('bonnet', 0, nr, 0, nc, [mouth, eye, low], { ...PEARL, ...FINE }),
  N.patch('bonnet (far)', 0, nr, 0, nc, { ...PEARL, far: 5 })[1],
  // the bonnet's shut line down the valley and across ahead of the badge
  N.ribbon('bonnet shut line', [...range(1, q(11) + 1, 22).map((r) => [r, k(3) - 0.2]), ...range(k(3) - 0.2, 0, 8).map((c) => [q(11) + 1, c])], 0.0018, 0.0005, { paint: 'dark' }),
  // gold down the spine and along each wing's crown, running into the waistline
  N.ribbon('spine', range(0.5, q(11), 20).map((r) => [r, 0.0]), 0.0040, 0.0016, { ...GILT }),
  N.ribbon('wing line', range(0, q(12) - 1, 24).map((r) => [r, k(5)]), 0.0046, 0.0013, { ...GILT }),
  // the blade of light across the nose, and the lamps let into each wing under it
  N.ribbon('light blade', range(0, k(3) - 0.4, 12).map((c) => [q(11) + 1.9, c]), 0.0040, 0.0022, { role: 'window', tint: LED }),
  N.bead('blade trim', range(0, k(3) - 0.4, 12).map((c) => [q(11) + 2.5, c]), 0.0013, { bright: 1, sides: 4 }),
  ...N.recess('brake duct', ...low, 0.008, {}), N.bead('duct trim', N.loop(...low), 0.0013, { bright: 1, sides: 4 }),
  ...N.recess('lamp bay', ...eye, 0.0075, {}),
  N.bead('lamp bezel', N.loop(...eye), 0.0016, { bright: 1 }),
  ...[0.24, 0.72].flatMap((t) => { const c = lerp(eye[2], eye[3], t), p = N.at((eye[0] + eye[1]) / 2, c, -0.0050), r = 0.0082 - t * 0.0012; return [
    K.lathe('projector', p, [1, 0.25, 0], [[-0.002, r], [0.003, r], [0.0036, r * 0.86], [0.0012, r * 0.80]], { sides: 14, bright: 1, caps: false, ...FINE }),
    K.lathe('headlamp', p, [1, 0.25, 0], [[0.0012, r * 0.80], [0.0042, r * 0.56], [0.0052, r * 0.24], [0.0054, 0.0001]], { sides: 14, role: 'window', tint: [250, 246, 226], caps: false }),
  ]; }),
  N.ribbon('lamp brow', range(eye[2] + 0.2, eye[3] - 0.2, 8).map((c) => [eye[0] + 0.45, c]), 0.0024, -0.001, { role: 'window', tint: LED }),
  // the mouth: a dark hollow behind upright bright bars, in a carbon lip
  ...N.recess('mouth', ...mouth, 0.010, {}),
  N.bead('mouth surround', N.loop(...mouth), 0.0030, { bright: 1, sides: 5 }),
  ...range(0.28, mouth[3] - 0.45, 6).map((c) => K.pipe('mouth bar', range(mouth[0] + 0.05, mouth[1] - 0.05, 5).map((r) => N.at(r, c, -0.0008)), 0.0024, { sides: 5, bright: 1, ...FINE })),
  // the running light behind the bars
  N.ribbon('mouth light', range(0, mouth[3] - 0.3, 8).map((c) => [mouth[1] - 0.8, c]), 0.0026, -0.0070, { glow: 1, role: 'window' }),
  K.slab('splitter', [[0.6165, 0], [0.615, 0.040], [0.609, 0.069], [0.5965, 0.111], [0.582, 0.134], [0.560, 0.140], [0.560, 0]], 0.0455, 0.0505, { ...CARBON, ...FINE }),
  // the arch: a lip round it, a dark well behind, and the side repeater
  N.bead('arch lip', range(q(2), q(10), q(10) - q(2)).map((r) => [r, nc]), 0.0020, { ...CARBON }),
  K.skin('pod well', range(0, 180, 10).map((d) => { const a = d * Math.PI / 180, f = POD_F + Math.cos(a) * (AR + 0.002), H = 0.070 + Math.sin(a) * 0.060; return [[f, 0.060, H], [f, 0.147, H]]; }), { dir: [0, 0, -1], role: 'strut', paint: 'dark', ...FINE }),
  K.skin('pod well back', [range(0, 180, 10).map((d) => { const a = d * Math.PI / 180; return [POD_F + Math.cos(a) * (AR + 0.002), 0.060, 0.070 + Math.sin(a) * 0.060]; }), range(0, 180, 10).map((d) => [POD_F + Math.cos(d * Math.PI / 180) * (AR + 0.002), 0.060, 0.060])], { dir: [0, 1, 0], role: 'strut', paint: 'dark', ...FINE }),
  N.ribbon('side repeater', [[q(1) - 1, k(7) - 1.2], [q(1) + 1.4, k(7) - 1.2]], 0.0044, 0.0012, { role: 'window', tint: [240, 156, 48] }),
  // vents in the bonnet's flank, over the wing
  ...range(0, 5, 5).map((i) => N.ribbon('bonnet vent', [[1.4 + i * 1.7, k(2) + 1.25], [2.4 + i * 1.7, k(2) + 0.35]], 0.0042, 0.0007, { paint: 'dark' })),
  N.ribbon('bonnet vent trim', range(1.0, 11.2, 8).map((r) => [r, k(2) + 0.15]), 0.0018, 0.0009, { ...GILT }),
];
// The winged badge on the nose tip.
const bp = N.at(q(11) + 0.4, 0, 0);
const badge = [
  K.lathe('badge', bp, [0.62, 0, 0.78], [[0, 0.0088], [0.0022, 0.0088], [0.0034, 0.0072], [0.0040, 0.0001]], { sides: 18, ...GILT, caps: false, ...FINE }),
  K.lathe('badge eye', bp, [0.62, 0, 0.78], [[0.0036, 0.0044], [0.0050, 0.0036], [0.0054, 0.0001]], { sides: 14, glow: 1, caps: false, ...FINE }),
  K.mirror('badge wings', [0, 1, 2].map((i) => N.ribbon('badge wing', range(0.5, 5.2 - i * 0.9, 6).map((c) => [q(11) + 0.4 - 0.10 * c - i * 0.5, c]), 0.0030 - i * 0.0004, 0.0022, { ...GILT }))),
];

// ── The roof, the fins and the mast ──────────────────────────────────────────
const ROOF = 0.470, FIN_TOP = 0.562, FIN_G = 0.106, FR = 0.442;
const finRow = (t) => { // chord by chord from the root to the tip
  const H = lerp(FR, FIN_TOP, t), le = lerp(0.318, 0.176, t ** 0.8), te = 0.1375, th = lerp(0.0062, 0.0016, t), g = FIN_G + 0.012 * t;
  return range(0, 1, 6).flatMap((u) => [[lerp(le, te, u), g + th * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.06)) ** 0.7, H]]).concat(range(1, 0, 6).slice(1, -1).map((u) => [lerp(le, te, u), g - th * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.06)) ** 0.7, H]));
};
const roof = [
  K.mirror('fins', [
    K.skin('tail fin', range(0, 1, 6).map(finRow), { closed: 1, from: [0.18, FIN_G + 0.004, 0.49], ...PEARL }),
    K.pipe('fin edge', range(0, 1, 9).map((t) => [lerp(0.318, 0.176, t ** 0.8) + 0.0004, FIN_G + 0.012 * t, lerp(FR, FIN_TOP, t)]), 0.0024, { sides: 6, ...GILT, ...FINE }),
    K.rbox('fin lens', [0.1345, 0.1385], [FIN_G + 0.0045, FIN_G + 0.0125], [0.480, 0.552], 0.0014, { role: 'window', tint: [220, 52, 42], ...FINE }),
    K.rbox('fin lens (far)', [0.1345, 0.1385], [FIN_G + 0.004, FIN_G + 0.013], [0.480, 0.552], 0.0014, { role: 'window', tint: [220, 52, 42], ...FAR }),
    // marker lamps along the head of the screen
    ...[0.030, 0.062].flatMap((g) => K.marker([0.2835 - g * g * 1.6, g, ROOF - 0.0045], [0.35, 0, 1])),
  ]),
  ...K.marker([0.2845, 0, ROOF - 0.0045], [0.35, 0, 1]),
  // a wing between the fins, over the back edge
  K.skin('roof wing', range(-1, 1, 12).map((t) => { const g = t * (FIN_G + 0.007), H = 0.532 - 0.006 * (1 - t * t); return [[0.139, g, H], [0.150, g, H + 0.0035], [0.168, g, H + 0.0042], [0.182, g, H + 0.0012], [0.168, g, H - 0.0012], [0.150, g, H - 0.0004]]; }), { closed: 1, from: [0.16, 0, 0.529], ...CARBON, ...FINE }),
  K.rbox('roof wing light', [0.1372, 0.1396], [-0.078, 0.078], [0.5245, 0.5285], 0.0008, { role: 'window', tint: [226, 60, 48], ...FINE }),
  // the solar roof: blue-black cells in a gold frame, let into the crown
  ...[-1, 0, 1].flatMap((i) => range(0.192, 0.252, 3).map((f, j) => (j === 3 ? null : K.bar('solar cell', [f + 0.0012, f + 0.0188], [i * 0.046 - 0.0218, i * 0.046 + 0.0218], [ROOF - 0.0035, ROOF + 0.0012], { role: 'window', tint: [20, 34, 78] })))),
];
// The heat mast at the back of the cab, where the stack fittings go.
const MAST = 0.1215, MTOP = 0.552;
const mast = [
  ...K.stack(MAST, 0, 0.115, MTOP, 0.0082, { paint: 'titanium', guard: 'carbon', g0: 0.30, g1: 0.74 }),
  K.lathe('mast collar', [MAST, 0, 0.112], [0, 0, 1], [[0, 0.013], [0.010, 0.013], [0.014, 0.010]], { sides: 14, bright: 1, ...FINE }),
];

// ── Under the skirts ─────────────────────────────────────────────────────────
const PODS = [[POD_F, 0.106, 0.040], [0.070, 0.106, 0.040], [-0.018, 0.106, 0.040]], P0 = toH(0.016), P1 = 0.070;
const spat = K.wing('rear spat', [[0.1290, 0.072], [0.1270, 0.096], [0.114, 0.1110], [0.075, 0.1155], [0.020, 0.1155], [-0.036, 0.1120], [-0.0565, 0.100], [-0.0610, 0.072]], [0.070, 0.1485], { crown: 0.008, skirt: (t) => 0.018 + 0.004 * Math.sin(t * Math.PI), paint: 'pearl' });
const under = K.mirror('running gear', [
  ...PODS.flatMap(([f, g, r], i) => [...K.liftPod(f, g, r, P0, P1, { under: i > 0 }), ...K.podArm(f, g, r, P1, W * 0.42, i > 0)]),
  ...spat.parts,
  spat.G.ribbon('spat line', range(5, spat.G.nr - 6, 20).map((r) => [r, spat.G.nc - 3.4]), 0.0036, 0.0014, { ...GILT }),
  // the tank and the steps behind a carbon skirt under the door
  ...K.tank('tank', 0.150, 0.288, 0.112, 0.0520, 0.0290, { bright: 1 }),
  ...K.step('step', 0.306, 0.384, 0.112, 0.1500, 0.0360), ...K.step('step', 0.306, 0.384, 0.118, 0.1500, 0.0660),
  K.plate('step side', [[0.304, 0.030], [0.386, 0.030], [0.390, 0.082], [0.300, 0.082]], 0.108, 0.112, { paint: 'frame', ...FINE }),
  K.bar('step light', [0.320, 0.370], [0.1100, 0.1130], [0.0520, 0.0540], { glow: 1 }),
  K.rbox('cab floor pan', [BACK + 0.004, 0.405], [0, 0.140], [0.074, 0.084], 0.003, { role: 'strut', paint: 'frame' }),
  // twin thrusters at the back of the frame
  K.lathe('thruster', [F0 - 0.012, 0.038, toH(0.047)], [1, 0, 0], [[0.003, 0.0100], [0, 0.0128], [0.003, 0.0148], [0.026, 0.0148], [0.034, 0.0116], [0.050, 0.0116]], { sides: 18, paint: 'titanium', ...FINE }),
  K.lathe('thruster core', [F0 - 0.010, 0.038, toH(0.047)], [-1, 0, 0], [[0, 0.0100], [-0.004, 0.0078], [-0.0044, 0.0001]], { sides: 16, role: 'window', tint: [140, 200, 255], caps: false, ...FINE }),
]);

// ── Camera arms, grab rails, wipers, horns ───────────────────────────────────
const fit = K.mirror('hang-ons', [
  ...K.mirrors(0.352, 0.1405, 0.1760, 0.272, 0.352, { paint: 'pearl', arm: 'gilt', w: 0.0145 }),
  K.grab('grab rail', [[0.2235, 0.1495, 0.150], [0.2240, 0.1555, 0.156], [0.2250, 0.1545, 0.265], [0.2260, 0.1455, 0.326], [0.2262, 0.1385, 0.330]], 0.0019, { ...GILT }),
  ...K.wiper(G, [r0 + 0.15, 1.6], [r0 + 1.9, 5.8], [[r0 + 0.5, 6.6], [r0 + 3.3, 4.6]]),
  ...K.horn(0.186, 0.262, 0.074, ROOF + 0.0100, 0.0090),
]);

// ── The chassis ── Bare behind the cab, so the fifth wheel shows; the air lines hang there when nothing's hitched.
const chassis = K.chassis(T, { fore: 0.560, deckW: 0.60, lampW: 0.034 });
const pack = [
  ...K.airLines(0.128, 0.124, 0.250, [-0.058, -0.044, 0.050]),
  K.mirror('cab back', [
    K.rbox('air tank', [0.1100, 0.1340], [0.020, 0.096], [0.1160, 0.1400], 0.0118, { seg: 3, bright: 1, ...FINE }),
    K.bar('tail light line', [0.1330, 0.1352], [0.010, 0.112], [0.4180, 0.4225], { role: 'window', tint: [220, 56, 44] }),
    K.rbox('work lamp', [0.1290, 0.1350], [0.086, 0.106], [0.3880, 0.4020], 0.0018, { bright: 1, ...FINE }), K.bar('work lamp lens', [0.1282, 0.1296], [0.088, 0.104], [0.3900, 0.4000], { role: 'window', tint: LED }),
  ]),
];

const inside = [
  ...K.cabInside({ back: BACK + 0.004, dash: 0.350, W: 0.138, floor: 0.140, belt: 0.268, roof: 0.456, seatF: 0.236, gSeat: 0.064, wheel: 0.320 }),
  K.mirror('lining', K.lining(cab, rB, cab.roofRow + 3, holes)),
];

K.writeEdition('hauler', {
  script: 'courier-2076.mjs', name: 'Ostrek Courier 2076',
  note: 'The Courier after the Aria GT (docs/proposals/hover-rigs.md): a pearl streamliner with gold trim.',
  // Pearl follows the booth's base colour and flash, gilt its trim colour; the rest are fixed.
  paints: {
    pearl: { rgb: [236, 230, 218], livery: 'base', tex: 'flake', note: 'the body: the booth colour over a metal flake' },
    gilt: { rgb: [201, 162, 58], livery: 'trim', tex: 'paint', note: 'pinstripes, fin edges, waist line, badge: the booth trim colour (gold at the factory)' },
    carbon: { rgb: [30, 32, 36], livery: 'fixed', mat: 'satin', tex: 'carbon', note: 'pillars, rocker, chin, louvres' },
    titanium: { rgb: [166, 170, 178], livery: 'fixed', mat: 'bare', tex: 'brushed', note: 'the heat mast and thrusters' },
    cabseat: { rgb: [206, 188, 160], livery: 'fixed', mat: 'satin', tex: 'leather', note: 'the cab through the glass: cream leather' },
    cabtrim: { rgb: [150, 132, 110], livery: 'fixed', mat: 'matte', note: 'the cab through the glass: dash and lining' },
  },
  tractor: [K.mirror('cab', cabParts), K.mirror('bonnet', bonnet), badge, roof, mast, under, fit, chassis, pack, inside],
  truck: { beacon: [0.176, toh(ROOF) + 0.034], door: { f0: 0.246, f1: 0.352, z0: 0.062, z1: 0.140, g: 0.1502 } },
  geom: { nose0: 0.40, nose1: 0.600, lampF: 0.590, lampG: 0.120, lampMidZ: toh(0.136), markF: 0.284, markZ: toh(ROOF) },
  pods: PODS, halo: P1 + 0.001,
  screen: { G, at: screen },
  anchors: {
    barF: 0.624, nose0: 0.560, mascot: [0.560, toh(0.2290)], roofZ: toh(ROOF), lightBarF: 0.266, beaconF: 0.176, totemF: 0.196, aerialF: 0.186,
    cage: [0.268, 0.180], parapet: [0.268, 0.180], stackF: MAST, stackTop: toh(MTOP), stacks: [0],
  },
  trailer: {},
});
