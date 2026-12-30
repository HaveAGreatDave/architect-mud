// THE DRY GOODS (the Reach): the widest front on Main Street and the only one whose boards are still true
// (docs/proposals/reach-rebuild.md).
//
// Two storeys. A squared false front with the name painted on it in white and a row of lamps bent up to light
// it, over a long porch whose roof is tin at the ends and a balcony in the middle. Two shop windows either
// side of glass doors, SUPPLY in tube in one and OPEN in the other, and as much of the stock out on the boards
// as fits. On the roof, the cage where deliveries come in by air, with the drone in it.
//
// In tile units, never fh and h: the shop floor is fitted to it. +y is Main Street, +x the Dynamo, -x the Assay.
import { FACE_EPS, blinkLight } from '../../windshield.js';
import { drawEntrance } from '../entrance.js';
import { G0, TRIM, reachKit } from './reach-kit.js';

const X0 = -0.42, X1 = 0.42, YB = -0.34, YF = 0.24;                          // the walls
const PORCH = 0.425, F2 = 0.240, EAVE = 0.450, TOP = 0.630;                   // the porch's edge, the upper floor, the roof, the false front
const CYAN = ['rgba(80,232,255,0.95)', 'rgb(70,220,255)'], CREAM = '#f2ead6';

export function mercantileArm(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
  const K = reachKit(ctx, cam, { seed, night, alpha, now, E, F, W3 }), { box, slab, flat, tube, wire, cable, glow, dn } = K;
  const WALL = 'ty_reach_merc', DARK = 'ty_reach_merc_dk', DECK = 'ty_reach_porch', TIN = 'ty_reach_rust', IRON = 'ty_reach_iron', PAD = 'ty_reach_grey_dk';
  const CUT = [96, 74, 48];

  // 1) THE BODY: a plinth, two storeys of board in a dark frame, and a flat tin roof behind the front.
  const B = K.block(X0, X1, YB, YF);
  slab(X0 - 0.012, X1 + 0.012, YB - 0.012, YF, 0, G0, PAD, true, 1);
  slab(X0, X1, YB, YF, G0, EAVE, WALL, false, 2);
  slab(X0, X1, YB, YF, EAVE, EAVE + 0.006, TIN, true, 3);
  B.frame(G0, EAVE, [F2], DARK, 4);
  slab(X0, X0 + 0.014, YB, YF, EAVE, EAVE + 0.045, WALL, true, 10);           // the parapet round the sides and back
  slab(X1 - 0.014, X1, YB, YF, EAVE, EAVE + 0.045, WALL, true, 11);
  slab(X0, X1, YB, YB + 0.014, EAVE, EAVE + 0.045, WALL, true, 12);

  // 2) THE FALSE FRONT, squared off. The name's on a band of dark board let into it, between two rails, under a
  //    cornice on brackets. Seven lamps stand out from the foot of the band on bent arms and light it from below.
  const FY = YF + 0.016, S0 = 0.488, S1 = 0.586;
  slab(X0 - 0.012, X1 + 0.012, YF, FY, EAVE - 0.012, TOP, WALL, true, 20);
  slab(X0 - 0.030, X1 + 0.030, YF - 0.012, FY + 0.026, TOP, TOP + 0.014, DARK, true, 21);
  slab(X0 - 0.020, X1 + 0.020, YF - 0.006, FY + 0.014, TOP - 0.016, TOP, DARK, true, 22);
  for (let k = 0; k < 13; k++) box(X0 + 0.012 + k * (X1 - X0 - 0.024) / 12, FY + 0.010, 0.007, 0.010, TOP - 0.042, TOP - 0.016, DARK, true, 23);
  const FF = K.block(X0, X1, YF, FY);
  FF.pane('f', FF.at('f', 1), X0 + 0.025, X1 - 0.025, S0, S1, [58, 44, 32], null, 1, 1.1, { fam: 'timber' });
  for (const z of [S0 - 0.008, S1]) slab(X0 + 0.018, X1 - 0.018, FY, FY + 0.006, z, z + 0.008, DARK, true, 24);
  if (frontVis) K.sign(String(name || 'THE DRY GOODS').toUpperCase(), CREAM, 'f', FY + 0.008, X0 + 0.045, X1 - 0.045, S0 + 0.008, S1 - 0.006, { font: 'western', solid: true });
  for (let k = 0; k < 7; k++) {
    const x = -0.345 + k * 0.115, z = S0 - 0.012, p = [[0, 0], [0.026, -0.018], [0.052, -0.012], [0.060, 0.004]].map(([d, q]) => [x, FY + d, z + q]);
    for (let i = 1; i < p.length; i++) tube(p[i - 1], p[i], 0.0022, 5, [52, 50, 48]);
    tube([x, FY + 0.0605, z + 0.002], [x, FY + 0.053, z + 0.014], 0.004, 8, [46, 74, 62], 'pump', false, 0.0125);
    flat(Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.2832; return [x + Math.cos(a) * 0.0115, FY + 0.053 - Math.sin(a) * 0.0055, z + 0.014 + Math.sin(a) * 0.0100]; }), [0, -0.5, 0.86], [190, 172, 134], [255, 232, 180], 1, 1.2);
    glow(x, FY + 0.030, z + 0.034, '255,214,150', 6, 0.34);
  }

  // 3) THE PORCH. Boards on the street with two steps, posts with a brace each, tin over the ends and a balcony
  //    over the middle, which is where the door upstairs comes out.
  const PY = PORCH - 0.012, BX = 0.275, PX = [-0.425, -BX, -0.078, 0.078, BX, 0.425];   // (posts clear of the shop windows)
  slab(X0 - 0.02, X1 + 0.02, YF, PORCH, 0, G0, DECK, true, 30);
  slab(-0.085, 0.085, PORCH, PORCH + 0.028, 0, G0 * 0.62, DECK, true, 31);
  for (const [k, x] of PX.entries()) {
    box(x, PY, 0.009, 0.009, G0, F2 - 0.018, DARK, false, 32 + k);
    for (const e of [-1, 1]) if (Math.abs(x + e * 0.03) < 0.44) tube([x, PY, F2 - 0.062], [x + e * 0.034, PY, F2 - 0.022], 0.0042, 4, CUT, 'timber');
  }
  slab(X0 - 0.02, X1 + 0.02, PORCH - 0.016, PORCH - 0.006, F2 - 0.026, F2 - 0.010, DARK, true, 40);        // the beam along the posts
  slab(-BX - 0.012, BX + 0.012, YF, PORCH, F2 - 0.010, F2 + 0.004, DECK, true, 41);                        // the balcony's floor
  for (const s of [-1, 1]) K.lean({ x0: s < 0 ? X0 - 0.024 : BX + 0.014, x1: s < 0 ? -BX - 0.014 : X1 + 0.024, y0: YF, y1: PORCH + 0.012, zHi: F2 + 0.030, zLo: F2 - 0.014, to: 'f', pal: TIN, s: 42 + s, n: 2 });
  K.rail([-BX - 0.006, PORCH - 0.010, 0], [BX + 0.006, PORCH - 0.010, 0], F2 + 0.004, { n: 24, p: DARK, s: 46 });
  for (const s of [-1, 1]) { K.rail([s * (BX + 0.008), YF + 0.004, 0], [s * (BX + 0.008), PORCH - 0.010, 0], F2 + 0.004, { n: 8, p: DARK, s: 48 }); K.post(s * (BX + 0.008), PORCH - 0.010, F2 + 0.004, F2 + 0.098, DARK, 0.007, 50); }
  for (const x of [-0.235, 0, 0.235]) K.lantern(x, (YF + PORCH) / 2, F2 - 0.016);

  // 4) THE SHOPFRONT. Glass doors in the middle, a shop window each side lit with the stock in it, and a narrow
  //    shuttered one past that. SUPPLY hangs in the left in cyan, OPEN in the right in amber.
  drawEntrance(ctx, cam, F, W3, E, seed, night, alpha, {
    x: 0, y: YF, w: 0.052, z0: G0, top: 0.182, leaves: 2, frameW: 0.009, depth: 0.010, frame: [98, 78, 52],
    lobby: { day: [66, 54, 40], night: [255, 208, 140] }, lamp: '255,206,140', mat: true, step: false, frontVis });
  for (const s of [-1, 1]) {
    B.win('f', s * 0.178, G0 + 0.036, 0.186, 0.082, { lit: true, spill: true, glass: 2, cols: 4, rows: 1, wood: DARK, light: [255, 214, 150] });
    B.pane('f', B.at('f', 1), s * 0.178 - 0.086, s * 0.178 + 0.086, G0, G0 + 0.020, [104, 82, 54], null, 1, 1.1, { fam: 'timber' });
    B.win('f', s * 0.345, G0 + 0.056, 0.168, 0.036, { glass: 1, shutters: [62, 96, 92], wood: DARK });
  }
  if (frontVis) {
    K.sign('SUPPLY', '#50e8ff', 'f', YF + 0.014, -0.246, -0.110, 0.134, 0.176, { font: 'tube' });
    K.sign('OPEN', '#ffae3c', 'f', YF + 0.014, 0.142, 0.214, 0.136, 0.172, { font: 'tube' });
  }
  glow(-0.178, YF + 0.04, 0.150, '80,225,255', 7, 0.30); glow(0.178, YF + 0.04, 0.150, '255,176,80', 6, 0.28);
  // upstairs: a pair of glazed doors onto the balcony and a sash either side
  B.win('f', 0, F2 + 0.012, F2 + 0.158, 0.046, { glass: 1, lit: true, spill: true, rows: 3, wood: DARK });
  for (const u of [-0.285, 0.285]) B.win('f', u, F2 + 0.062, F2 + 0.156, 0.042, { glass: 1, shutters: [62, 96, 92], wood: DARK, ac: u > 0 });
  K.crate(-0.128, 0.405, F2 + 0.004, 0.012, 58);                                                         // a crate and a chair's worth of balcony
  for (const x of [-0.120, -0.108]) flat([[x, 0.400, F2 + 0.050], [x + 0.008, 0.404, F2 + 0.056], [x + 0.004, 0.408, F2 + 0.026]], [0, 1, 0], [86, 118, 66], null, 1, 1.2);

  // 5) WHAT'S OUT ON THE BOARDS: sloped bins of seed and bolts, sacks, barrels of handles, pails on the beam,
  //    rope, a chest that hums, and a column that sells water by the cup.
  { const bin = (x, w, cols) => {
      slab(x - w, x + w, YF + 0.012, YF + 0.050, G0, G0 + 0.030, 'ty_reach_board', false, 60);
      const n = cols.length;
      for (let i = 0; i < n; i++) {
        const a = x - w + 2 * w * i / n + 0.002, b = x - w + 2 * w * (i + 1) / n - 0.002;
        flat([[a, YF + 0.012, G0 + 0.050], [b, YF + 0.012, G0 + 0.050], [b, YF + 0.050, G0 + 0.032], [a, YF + 0.050, G0 + 0.032]], [0, 0.45, 0.9], cols[i], null, 1, 1.1, { fam: 'gravel' });
        flat([[a, YF + 0.0505, G0 + 0.034], [b, YF + 0.0505, G0 + 0.034], [b, YF + 0.0505, G0 + 0.020], [a, YF + 0.0505, G0 + 0.020]], [0, 1, 0], [196, 182, 148], null, 1, 1.3);   // the price card
      }
      for (const e of [-1, 1]) flat([[x + e * w, YF + 0.012, G0 + 0.056], [x + e * w, YF + 0.050, G0 + 0.038], [x + e * w, YF + 0.050, G0], [x + e * w, YF + 0.012, G0]], [e, 0, 0], CUT, null, 1, 1.1, { fam: 'timber' });
    };
    bin(-0.178, 0.076, [[176, 142, 84], [120, 74, 46], [92, 104, 70], [150, 150, 152]]); bin(0.178, 0.076, [[164, 60, 44], [196, 168, 72], [96, 98, 104], [70, 96, 120]]);
    const sack = (x, y, z, w, d, hh, c) => { slab(x - w, x + w, y - d, y + d, z, z + hh, 'ty_reach_awning', true, 62); flat([[x - w * 0.6, y + d + FACE_EPS, z + hh * 0.75], [x + w * 0.6, y + d + FACE_EPS, z + hh * 0.75], [x + w * 0.6, y + d + FACE_EPS, z + hh * 0.3], [x - w * 0.6, y + d + FACE_EPS, z + hh * 0.3]], [0, 1, 0], c, null, 1, 1.2); };
    sack(-0.352, 0.292, G0, 0.030, 0.018, 0.018, [140, 60, 44]); sack(-0.350, 0.292, G0 + 0.018, 0.027, 0.017, 0.017, [66, 92, 110]); sack(-0.354, 0.293, G0 + 0.035, 0.028, 0.016, 0.016, [140, 60, 44]);
    K.barrel(-0.292, 0.300, G0); K.barrel(-0.252, 0.390, G0, { r: 0.017 }); K.barrel(0.300, 0.300, G0, { col: [70, 96, 104] });
    for (const [i, [ox, oy, c]] of [[-0.006, 0.002, [150, 120, 78]], [0.004, -0.004, [130, 60, 44]], [0.007, 0.005, [160, 132, 88]], [-0.002, 0.007, [120, 96, 64]]].entries()) {   // rakes and brooms stood in a barrel
      const a = [-0.292 + ox, 0.300 + oy, G0 + 0.03], b = [-0.292 + ox * 3.2, 0.300 + oy * 2.2 - 0.012, G0 + 0.118 + i * 0.008]; tube(a, b, 0.0018, 4, c, 'timber');
      if (i % 2) tube([b[0] - 0.012, b[1], b[2]], [b[0] + 0.012, b[1], b[2]], 0.0022, 4, [96, 96, 98]); else tube([b[0], b[1], b[2] - 0.004], [b[0], b[1], b[2] + 0.016], 0.006, 6, [176, 146, 84], 'bale', true, 0.009);
    }
    for (const [i, x] of [-0.385, -0.352, 0.232, 0.262, 0.370].entries()) {                              // pails and pans on the beam
      const z = F2 - 0.056 - (i % 2) * 0.006; wire([x, PORCH - 0.011, F2 - 0.026], [x, PORCH - 0.011, z + 0.020], 0.9, 'rgba(60,56,52,0.9)');
      K.drum(x, PORCH - 0.011, z, z + 0.018, 0.0075, 0.0105, 9, i % 2 ? [150, 152, 156] : [120, 84, 60], [50, 48, 48]);
    }
    for (const [x, c] of [[-0.420, [168, 140, 92]], [0.420, [70, 96, 70]]]) for (const r of [0.020, 0.014]) {   // a coil of rope, and one of hose, on the end posts
      for (let k = 0; k < 10; k++) { const a = k / 10 * 6.2832, b = (k + 1) / 10 * 6.2832; tube([x, PY + 0.013, 0.126 + Math.sin(a) * r * 1.3 - 0.012].map((v, i) => (i === 0 ? x + Math.cos(a) * r : v)), [x + Math.cos(b) * r, PY + 0.013, 0.126 + Math.sin(b) * r * 1.3 - 0.012], 0.003, 4, c, 'bale'); }
    }
    slab(0.352, 0.412, YF + 0.010, YF + 0.050, G0, G0 + 0.052, 'ty_reach_skin', true, 66);                // the ice chest
    flat([[0.356, YF + 0.0505, G0 + 0.044], [0.408, YF + 0.0505, G0 + 0.044], [0.408, YF + 0.0505, G0 + 0.012], [0.356, YF + 0.0505, G0 + 0.012]], [0, 1, 0], [72, 104, 112], [110, 220, 244], 1, 1.3);
    glow(0.382, YF + 0.075, G0 + 0.03, '100,215,255', 5, 0.3);
    slab(0.338, 0.366, 0.376, 0.402, G0, G0 + 0.100, 'ty_reach_grey', true, 67);                          // the water column
    flat([[0.341, 0.4025, G0 + 0.092], [0.363, 0.4025, G0 + 0.092], [0.363, 0.4025, G0 + 0.050], [0.341, 0.4025, G0 + 0.050]], [0, 1, 0], [38, 84, 98], [96, 226, 255], 1, 1.3);
    flat([[0.345, 0.4030, G0 + 0.042], [0.359, 0.4030, G0 + 0.042], [0.359, 0.4030, G0 + 0.022], [0.345, 0.4030, G0 + 0.022]], [0, 1, 0], [34, 36, 38], null, 1, 1.4);
    glow(0.352, 0.420, G0 + 0.07, '90,224,255', 6, 0.42);
    K.bench(-0.360, 0.385, G0, 0.045, 68);
    B.lamp('f', 0.090, 0.196, '255,206,140', 6, 0.35);
  }
  // the edge of the street: a rail, a trough, a cart half unloaded, and the drift against the west end
  K.hitch(-0.255, 0.470, 0.085, 70);
  slab(-0.330, -0.225, 0.482, 0.498, 0, 0.026, 'ty_reach_water', true, 72);
  { const x = 0.250, y = 0.470; slab(x - 0.052, x + 0.052, y - 0.020, y + 0.020, 0.030, 0.038, 'ty_reach_board', true, 74);
    for (const w of [-1, 1]) K.wheel(x - 0.006, y + w * 0.026, 0.024);
    for (const w of [-1, 1]) tube([x + 0.046, y + w * 0.014, 0], [x + 0.046, y + w * 0.014, 0.032], 0.0026, 4, CUT, 'timber');
    tube([x + 0.052, y, 0.034], [x + 0.100, y, 0.050], 0.0028, 4, CUT, 'timber'); K.crate(x - 0.026, y, 0.038, 0.015, 75); K.crate(x + 0.012, y - 0.002, 0.038, 0.014, 76); K.drum(x + 0.038, y, 0.038, 0.062, 0.010, 0.010, 9, [70, 96, 120]); }
  B.drift('w', YB, YF, 0.040, 7);

  // 6) THE SIDES. On the Dynamo's side what they sell is painted down the boards; on the Assay's, windows and the
  //    meter's pipe. Both have the flat's windows over them.
  B.win('e', 0.150, F2 + 0.062, F2 + 0.156, 0.036, { glass: 1, wood: DARK }); B.win('e', -0.230, F2 + 0.062, F2 + 0.156, 0.036, { glass: 1, wood: DARK, ac: true });
  B.pane('e', B.at('e', 1), -0.300, 0.190, 0.064, 0.206, [120, 54, 40], null, 0.62, 1.05);
  K.sign('FEED SEED', CREAM, 'e', X1 + 0.004, -0.285, 0.175, 0.140, 0.200, { font: 'western', solid: true, a: 0.72 });
  K.sign('ROPE & CARTRIDGES', CREAM, 'e', X1 + 0.004, -0.285, 0.175, 0.074, 0.122, { font: 'condensed', solid: true, a: 0.72 });
  for (const y of [-0.200, 0.030]) B.win('w', y, F2 + 0.062, F2 + 0.156, 0.036, { glass: 1, wood: DARK, shutters: y > 0 ? [62, 96, 92] : null });
  for (const y of [-0.120, 0.110]) B.win('w', y, G0 + 0.070, 0.182, 0.036, { glass: 2, lit: true, wood: DARK });
  tube([X0 - 0.006, -0.290, 0], [X0 - 0.006, -0.290, EAVE + 0.030], 0.0042, 6, [116, 118, 120]); box(X0 - 0.009, -0.290, 0.009, 0.014, 0.080, 0.118, 'ty_reach_grey', true, 78);

  // 7) THE BACK: the loading dock, a tin roof over it, a roller, crates coming in and the empties going out.
  slab(-0.140, 0.140, YB - 0.095, YB, 0, 0.040, DECK, true, 80);
  K.lean({ x0: -0.160, x1: 0.160, y0: YB - 0.110, y1: YB, zHi: 0.226, zLo: 0.196, to: 'b', pal: TIN, s: 82 });
  for (const x of [-0.148, 0.148]) K.post(x, YB - 0.100, 0, 0.194, DARK, 0.007, 86);
  B.pane('b', B.at('b', 1), -0.092, 0.092, 0.040, 0.188, TRIM, null, 1, 1.1);
  B.pane('b', B.at('b', 2), -0.084, 0.084, 0.040, 0.180, [126, 112, 92], null, 1, 1.3);
  for (let k = 1; k < 8; k++) B.pane('b', B.at('b', 3), -0.084, 0.084, 0.040 + k * 0.0175 - 0.0014, 0.040 + k * 0.0175 + 0.0014, [84, 74, 60], null, 1, 1.4);
  glow(0, YB - 0.050, 0.185, '255,206,140', 7, 0.4);
  K.crate(-0.118, YB - 0.030, 0.040, 0.020, 88); K.crate(-0.116, YB - 0.072, 0.040, 0.018, 89); K.crate(-0.118, YB - 0.032, 0.074, 0.015, 90); K.barrel(0.116, YB - 0.030, 0.040); K.barrel(0.118, YB - 0.070, 0.040, { col: [70, 96, 104] });
  B.door('b', 0.250, 0.030, G0, 0.160);
  for (const u of [-0.300, 0.0, 0.300]) B.win('b', u, F2 + 0.062, F2 + 0.152, 0.036, { glass: 1, wood: DARK });
  for (const [k, u] of [0.330, 0.352].entries()) slab(u - 0.008, u + 0.008, YB - 0.050, YB - 0.008, 0, 0.062 - k * 0.012, 'ty_reach_board', true, 91);   // pallets on end

  // 8) THE ROOF. The drone cage, on a deck of its own with the drone parked in it, a landing light at each corner;
  //    the cistern, a condenser, a dish, panels, and two skylights over the stock.
  { const x0 = 0.060, x1 = 0.340, y0 = -0.300, y1 = -0.040, z = EAVE + 0.030, zt = z + 0.110, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    for (const x of [x0 + 0.01, mx, x1 - 0.01]) for (const y of [y0 + 0.01, y1 - 0.01]) box(x, y, 0.005, 0.005, EAVE, z - 0.006, IRON, false, 100);
    slab(x0, x1, y0, y1, z - 0.006, z, 'ty_reach_grey', true, 101);
    flat([[x0 + 0.02, y0 + 0.02, z + 0.0012], [x1 - 0.02, y0 + 0.02, z + 0.0012], [x1 - 0.02, y1 - 0.02, z + 0.0012], [x0 + 0.02, y1 - 0.02, z + 0.0012]], [0, 0, 1], [196, 150, 54], null, 1, 1.1);
    flat([[x0 + 0.027, y0 + 0.027, z + 0.0020], [x1 - 0.027, y0 + 0.027, z + 0.0020], [x1 - 0.027, y1 - 0.027, z + 0.0020], [x0 + 0.027, y1 - 0.027, z + 0.0020]], [0, 0, 1], [70, 70, 70], null, 1, 1.2);
    const posts = [[x0, y0], [mx, y0], [x1, y0], [x1, my], [x1, y1], [x0, y1], [x0, my]];               // open to the front, where it flies in
    for (const [k, [x, y]] of posts.entries()) box(x, y, 0.0035, 0.0035, z, zt, IRON, true, 102 + k);
    for (const zz of [z + 0.055, zt]) for (const [a, b] of [[[x0, y1], [x0, y0]], [[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]]]) wire([...a, zz], [...b, zz], 1.4, K.dim([150, 146, 138]));
    wire([x0, y1, zt], [x1, y1, zt], 1.4, K.dim([150, 146, 138]));
    const mesh = K.dim([132, 130, 124], 0.55);
    for (let k = 1; k < 8; k++) { const x = x0 + (x1 - x0) * k / 8; wire([x, y0, z], [x, y0, zt], 0.7, mesh); wire([x, y0, zt], [x, y1, zt], 0.7, mesh); }
    for (let k = 1; k < 7; k++) { const y = y0 + (y1 - y0) * k / 7; wire([x0, y, z], [x0, y, zt], 0.7, mesh); wire([x1, y, z], [x1, y, zt], 0.7, mesh); wire([x0, y, zt], [x1, y, zt], 0.7, mesh); }
    { const dz = z + 0.030, cx = mx, cy = my;                                                             // the drone: a body, a parcel under it, four arms and their fans
      box(cx, cy, 0.026, 0.017, dz, dz + 0.016, 'ty_reach_skin', true, 110); box(cx, cy, 0.017, 0.013, dz - 0.022, dz, 'ty_reach_board', false, 111);
      flat([[cx - 0.012, cy + 0.0175, dz + 0.012], [cx + 0.012, cy + 0.0175, dz + 0.012], [cx + 0.012, cy + 0.0175, dz + 0.005], [cx - 0.012, cy + 0.0175, dz + 0.005]], [0, 1, 0], [40, 90, 104], [90, 230, 255], 1, 1.4);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const ex = cx + sx * 0.066, ey = cy + sy * 0.048;
        tube([cx + sx * 0.020, cy + sy * 0.012, dz + 0.010], [ex, ey, dz + 0.012], 0.0035, 5, [84, 86, 90], 'pump');
        K.drum(ex, ey, dz + 0.006, dz + 0.018, 0.006, 0.006, 8, [196, 132, 48]);
        tube([ex, ey, dz + 0.014], [ex, ey, dz + 0.020], 0.031, 14, [70, 72, 76], 'pump');
        for (let b = 0; b < 3; b++) { const a = b / 3 * 6.2832 + sx + sy * 0.4, q = (r, t) => [ex + Math.cos(t) * r, ey + Math.sin(t) * r, dz + 0.0195]; flat([q(0.004, a - 0.5), q(0.028, a - 0.12), q(0.028, a + 0.12), q(0.004, a + 0.5)], [0, 0, 1], [150, 152, 156], null, 1, 1.2); }
        tube([cx + sx * 0.022, cy + sy * 0.013, dz], [cx + sx * 0.030, cy + sy * 0.020, z], 0.0022, 4, [84, 86, 90], 'pump');
      }
      glow(cx, cy + 0.026, dz + 0.008, '90,230,255', 4, 0.4); }
    for (const [i, [x, y]] of [[x0 + 0.012, y0 + 0.012], [x1 - 0.012, y0 + 0.012], [x1 - 0.012, y1 - 0.012], [x0 + 0.012, y1 - 0.012]].entries()) { K.drum(x, y, z, z + 0.007, 0.005, 0.004, 6, [70, 200, 110]); glow(x, y, z + 0.010, '80,255,140', 3, 0.7, { air: true }); if (i === 0) blinkLight(ctx, cam, ...F(x1, y1), zt + 0.012, '255,176,60', now, seed + 5, alpha, 1.3); }
  }
  K.waterTank(-0.320, -0.215, EAVE, 0.075, 0.058, 0.100, 116);
  K.condenser(-0.205, -0.270, EAVE, 0.036, 0.028, 0.044, 117);
  K.dish(-0.180, 0.080, EAVE, EAVE + 0.060, 0.038, 2.4, 118);
  for (const x of [-0.110, -0.015]) {                                                                     // skylights
    slab(x - 0.034, x + 0.034, -0.165, -0.060, EAVE, EAVE + 0.018, DARK, false, 119);
    flat([[x - 0.030, -0.161, EAVE + 0.019], [x + 0.030, -0.161, EAVE + 0.019], [x + 0.030, -0.064, EAVE + 0.019], [x - 0.030, -0.064, EAVE + 0.019]], [0, 0, 1], [104, 124, 132], [236, 200, 140], 1, 1.2);
    for (const k of [0.33, 0.66]) flat([[x - 0.030, -0.161 + 0.097 * k - 0.0015, EAVE + 0.020], [x + 0.030, -0.161 + 0.097 * k - 0.0015, EAVE + 0.020], [x + 0.030, -0.161 + 0.097 * k + 0.0015, EAVE + 0.020], [x - 0.030, -0.161 + 0.097 * k + 0.0015, EAVE + 0.020]], [0, 0, 1], [64, 50, 36], null, 1, 1.3);
  }
  for (let k = 0; k < 3; k++) { const x = -0.360 + k * 0.095, a = [0.170, EAVE + 0.012], b = [0.075, EAVE + 0.062]; K.panel(x, 0.086, a[0], b[0], a[1], b[1]); for (const px of [x + 0.012, x + 0.074]) tube([px, b[0], EAVE], [px, b[0], b[1] - 0.002], 0.0024, 4, [110, 112, 116]); }
  K.aerial(0.380, 0.170, EAVE, EAVE + 0.240, { bars: 3, w: 0.034, s: 120, guys: [[0.300, 0.120, EAVE + 0.01], [0.400, 0.040, EAVE + 0.045]] });
  for (const s of [-1, 1]) K.camera(s * 0.405, YF + 0.004, F2 + 0.186, s * 0.3, 0.95);

  // 9) THE LINE from the Dynamo: its pole on the plot's edge, a drop to the shop, and on across to the Assay's.
  { const P = K.pole(0.480, 0.105, 0.582, { along: 'y', arm: 0.034, s: 124 });
    cable(P[0], [X1 - 0.004, 0.060, EAVE + 0.050], 0.012, 4, 1.2); cable([X1 - 0.004, 0.060, EAVE + 0.050], [X1 - 0.004, 0.120, EAVE - 0.02], 0, 1, 1.2);
    K.post(-0.200, -0.020, EAVE, EAVE + 0.180, IRON, 0.004, 126);
    cable(P[1], [-0.200, -0.020, EAVE + 0.176], 0.05, 8); cable([-0.200, -0.020, EAVE + 0.176], [-0.520, 0.100, 0.560], 0.03, 6); }
}
