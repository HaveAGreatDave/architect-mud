// THE DYNAMO (the Reach): the town's power, and where every cable in it starts (docs/proposals/reach-rebuild.md).
//
// A two-storey timber house on the street with the switch room downstairs, scorched up its west wall where
// the storms come to earth, and a roof that's all solar panel. Behind it a tin battery shed; to the east the
// old diesel genset under a lean-to; to the west the transformer; a wind wheel on a lattice mast at the back.
// It carries no name. What it shows the street is three lamps over the door, one for each state of the supply,
// and the town's meters on its front wall, one to a business.
//
// In tile units, never fh and h: the Switch Room and the battery hall are fitted to it. +y is Main Street,
// +x the Coyote's Rest, -x the Dry Goods.
import { FACE_EPS, blinkLight, drawSmoke } from '../../windshield.js';
import { drawEntrance } from '../entrance.js';
import { G0, STEEL, TINC, TRIM, reachKit } from './reach-kit.js';

const HX0 = -0.28, HX1 = 0.16, HY0 = 0.0, HY1 = 0.27, F2 = 0.22, EAVE = 0.425, RISE = 0.135;   // the house
const SX0 = -0.35, SX1 = 0.37, SY0 = -0.38, SY1 = 0.0, SEAVE = 0.235, SRISE = 0.075;            // the battery shed
const DOOR = -0.06;
const GREEN = '60,240,120', AMBER = '255,176,60', RED = '255,70,54', CYAN = '80,225,255';

export function dynamoArm(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
  const K = reachKit(ctx, cam, { seed, night, alpha, now, E, F, W3 }), { box, slab, flat, tube, wire, cable, glow, dn } = K;
  const DARK = 'ty_reach_saloon_dk', TIN = 'ty_reach_hangar', RUSTY = 'ty_reach_rust', PAD = 'ty_reach_grey_dk';

  // 1) THE HOUSE. A stone plinth, two storeys of board in a dark frame, a pitched roof whose street side is panels.
  const H = K.block(HX0, HX1, HY0, HY1);
  slab(HX0 - 0.012, HX1 + 0.012, HY0, HY1 + 0.012, 0, G0, PAD, true, 1);
  slab(HX0, HX1, HY0, HY1, G0, EAVE, 'ty_reach_shack', false, 2);
  H.frame(G0, EAVE, [F2], DARK, 4);
  const roof = K.gable({ x0: HX0, x1: HX1, y0: HY0, y1: HY1, z: EAVE, rise: RISE, axis: 'x', pal: 'ty_reach_shake', over: 0.03, verge: 0.022, n: 3, end: [96, 80, 60], s: 20 });
  { // ten panels down the slope to the street, on rails, and four on the back of it
    const up = 0.010, lo = roof.on(0, HY1 + 0.012), hi = roof.on(0, HY0 + (HY1 - HY0) / 2 + 0.014), W = (HX1 - HX0 + 0.02) / 5;
    const mid = (a, b, k) => [0, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
      const a = mid(lo, hi, j / 2 + 0.02), b = mid(lo, hi, (j + 1) / 2 - 0.02);
      K.panel(HX0 - 0.01 + i * W + 0.004, W - 0.008, a[1], b[1], a[2] + up, b[2] + up);
    }
    const bl = roof.on(0, HY0 - 0.006), bh = roof.on(0, HY0 + (HY1 - HY0) / 2 - 0.03);
    for (let i = 0; i < 4; i++) K.panel(HX0 + 0.02 + i * 0.105, 0.095, bl[1], bh[1], bl[2] + up, bh[2] + up);
  }

  // 2) THE BATTERY SHED, across the back: ribbed tin under a low pitched roof, louvres, two turning vents
  //    drawn still, slots of glass with the racks' status lights behind them.
  const S = K.block(SX0, SX1, SY0, SY1);
  slab(SX0 - 0.01, SX1 + 0.01, SY0 - 0.01, SY1, 0, G0 * 0.7, PAD, true, 30);
  slab(SX0, SX1, SY0, SY1, G0 * 0.7, SEAVE, TIN, false, 31);
  for (const [k, [x, y]] of [[SX0, SY0], [SX1, SY0], [SX0, SY1], [SX1, SY1]].entries()) box(x, y, 0.009, 0.009, 0, SEAVE, DARK, false, 32 + k);
  K.gable({ x0: SX0, x1: SX1, y0: SY0, y1: SY1, z: SEAVE, rise: SRISE, axis: 'x', pal: RUSTY, tin: true, over: 0.02, verge: 0.02, n: 4, end: TINC, s: 40 });
  for (const [k, x] of [-0.22, 0.0, 0.22].entries()) {   // ridge vents
    const z = SEAVE + SRISE;
    K.drum(x, (SY0 + SY1) / 2, z - 0.006, z + 0.022, 0.016, 0.016, 10, STEEL); K.drum(x, (SY0 + SY1) / 2, z + 0.022, z + 0.036, 0.024, 0.006, 10, [138, 134, 126]);
    if (k === 1) glow(x, (SY0 + SY1) / 2, z + 0.05, CYAN, 5, 0.16);
  }
  // the panels on the shed's roof either side of the house, so from the air the whole place is glass
  for (const [x, w] of [[0.18, 0.09], [0.275, 0.09]]) { const y1 = -0.005, y0 = (SY0 + SY1) / 2 + 0.03, z = (y) => SEAVE + SRISE * (1 - Math.abs(y - (SY0 + SY1) / 2) / ((SY1 - SY0) / 2)) + 0.010; K.panel(x, w, y1, y0, z(y1), z(y0)); }
  const slots = (side, us) => {
    for (const [i, u] of us.entries()) {
      S.pane(side, S.at(side, 1), u - 0.052, u + 0.052, 0.128, 0.182, TRIM, null, 1, 1.1);
      S.pane(side, S.at(side, 2), u - 0.046, u + 0.046, 0.134, 0.176, [30, 38, 44], [22, 46, 54], 1, 1.3);
      for (let r = 0; r < 2; r++) for (let c = 0; c < 7; c++) {   // the racks' lights, most of them green
        const k = K.roll(60 + i * 20 + r * 7 + c), col = k < 0.72 ? [70, 240, 130] : k < 0.9 ? [90, 225, 255] : [255, 180, 70];
        S.pane(side, S.at(side, 3), u - 0.040 + c * 0.0125, u - 0.040 + c * 0.0125 + 0.005, 0.145 + r * 0.016, 0.151 + r * 0.016, col.map((v) => v * 0.55), col, 1, 1.5);
      }
      const p = S.off(side, u, 0.03, 0.155); glow(p[0], p[1], p[2], '90,240,190', 5, 0.3);
    }
  };
  slots('w', [-0.27, -0.12]); slots('e', [-0.27, -0.12]); slots('b', [-0.24]);
  { // the back: a tin roller big enough for a battery cabinet, a lamp, and a conduit off to the poles
    S.pane('b', S.at('b', 1), 0.02, 0.20, 0, 0.178, TRIM, null, 1, 1.1);
    S.pane('b', S.at('b', 2), 0.03, 0.19, 0, 0.168, [128, 124, 116], null, 1, 1.3);
    for (let k = 1; k < 9; k++) S.pane('b', S.at('b', 3), 0.03, 0.19, k * 0.0187 - 0.0015, k * 0.0187 + 0.0015, [86, 82, 76], null, 1, 1.4);
    S.lamp('b', 0.11, 0.196);
    for (const x of [-0.10, -0.075]) tube([x, SY0 - 0.006, 0.01], [x, SY0 - 0.006, SEAVE - 0.01], 0.004, 6, [120, 122, 124]);
  }
  S.drift('w', SY0, SY1, 0.035, 6);

  // 3) THE STREET FRONT. A steel door on a board stoop. Over it the three lamps, big enough to read from the
  //    far end of town: green for up, amber for short, red for the storm. Green burns while there's a supply.
  slab(DOOR - 0.085, DOOR + 0.085, HY1, HY1 + 0.075, 0, G0, 'ty_reach_porch', true, 60);
  box(DOOR, HY1 + 0.088, 0.055, 0.013, 0, G0 * 0.5, 'ty_reach_porch', true, 61);
  drawEntrance(ctx, cam, F, W3, E, seed, night, alpha, {
    x: DOOR, y: HY1, w: 0.036, z0: G0, top: 0.158, leaves: 2, frameW: 0.008, depth: 0.010, frame: [82, 80, 76],
    solid: { fill: [96, 100, 98], planks: 6, handle: [190, 160, 60], crack: '255,206,130' }, mat: false, step: false, frontVis });
  { // the lamp board
    const z = 0.262, y = HY1 + 0.012, R = 0.0265;
    slab(DOOR - 0.112, DOOR + 0.112, HY1, y, z - 0.038, z + 0.038, 'ty_reach_iron', true, 62);
    for (const [i, [css, on]] of [[GREEN, 1], [AMBER, 0], [RED, 0]].entries()) {
      const x = DOOR + (i - 1) * 0.070, c = css.split(',').map(Number), N = 14;
      const ring = (r, d) => Array.from({ length: N }, (_, k) => [x + Math.cos(k / N * 6.2832) * r, y + d, z + Math.sin(k / N * 6.2832) * r]);
      tube([x, y, z], [x, y + 0.016, z], R * 1.16, 14, [70, 70, 68], 'pump');                    // the bezel
      const off = c.map((v) => 26 + v * 0.30), lit = on ? c.map((v) => v * 0.45 + 140) : c.map((v) => 14 + v * 0.16);
      flat(ring(R, 0.0165), [0, 1, 0], on ? c.map((v) => 40 + v * 0.62) : off, lit, 1, 1.5);
      flat(ring(R * 0.55, 0.0172), [0, 1, 0], on ? c.map((v) => 90 + v * 0.62) : off.map((v) => v * 1.25), on ? [236, 255, 240] : lit.map((v) => v * 1.4), 1, 1.6);
      for (const e of [-0.5, 0.5]) wire([x + e * R, y + 0.020, z - R], [x + e * R, y + 0.020, z + R], 1.2, 'rgba(34,34,34,0.95)');   // its cage
      wire([x - R, y + 0.020, z], [x + R, y + 0.020, z], 1.2, 'rgba(34,34,34,0.95)');
      // a half hood over each, so the sun doesn't answer for them
      for (let k = 0; k < 6; k++) { const a0 = k / 6 * Math.PI, a1 = (k + 1) / 6 * Math.PI, r = R * 1.18, q = (a, d) => [x + Math.cos(a) * r, y + d, z + Math.sin(a) * r]; flat([q(a0, 0.014), q(a1, 0.014), q(a1, 0.036), q(a0, 0.036)], [Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)], [58, 56, 54], null, 1, 1, { fam: 'pump' }); }
      if (on) { glow(x, y + 0.045, z, css, 13, 0.62); glow(DOOR, HY1 + 0.12, 0.05, css, 12, 0.18); }
    }
  }
  // The meters: eight on a board, one to a business, their pipes gathering into a trunk that runs up to the roof.
  { const y = HY1 + 0.006, x0 = 0.022, x1 = 0.138;
    slab(x0, x1, HY1, y, 0.062, 0.172, 'ty_reach_iron', true, 64);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      const x = x0 + 0.0165 + c * 0.0277, z = 0.092 + r * 0.050, N = 10;
      slab(x - 0.0095, x + 0.0095, y, y + 0.008, z - 0.014, z + 0.014, 'ty_reach_grey', true, 65);
      flat(Array.from({ length: N }, (_, k) => [x + Math.cos(k / N * 6.2832) * 0.0074, y + 0.0086, z + 0.003 + Math.sin(k / N * 6.2832) * 0.0074]), [0, 1, 0], [134, 142, 136], [120, 186, 166], 1, 1.4);
      tube([x, y + 0.003, z + 0.014], [x, y + 0.003, r ? 0.180 : z + 0.022], 0.0026, 5, [120, 122, 124]);
    }
    slab(x0, x1, HY1, y + 0.004, 0.178, 0.192, 'ty_reach_grey', true, 66);                       // the trunk
    for (const x of [0.112, 0.124, 0.136]) { tube([x, y + 0.004, 0.190], [x, y + 0.004, EAVE - 0.012], 0.0042, 6, [116, 118, 120]); for (const z of [0.27, 0.35]) box(x, y + 0.004, 0.006, 0.003, z, z + 0.004, 'ty_reach_iron', true, 67); }
    glow(0.08, HY1 + 0.03, 0.13, '150,240,210', 5, 0.22); }
  // The windows: the switch room's, and the flat over it.
  H.win('f', -0.205, G0 + 0.052, 0.160, 0.042, { lit: true, spill: true, glass: 5, light: [190, 236, 220], cols: 3 });
  for (const [i, u] of [-0.205, 0.075].entries()) H.win('f', u, F2 + 0.068, F2 + 0.158, 0.036, { glass: 1, lit: i === 0, spill: i === 0, ac: i === 1, shutters: [84, 92, 96] });
  H.win('f', DOOR, F2 + 0.088, F2 + 0.158, 0.026, { glass: 1, lit: true });
  // the plate by the door: the only words on the building
  if (frontVis) {
    H.pane('f', HY1 + 0.004, -0.150, -0.108, 0.100, 0.140, [206, 170, 46], null, 1, 1.4);
    K.sign('DANGER', '#1c1814', 'f', HY1 + 0.0052, -0.148, -0.110, 0.120, 0.139, { font: 'condensed', solid: true });
    K.sign('11 000 VOLTS', '#1c1814', 'f', HY1 + 0.0052, -0.147, -0.111, 0.103, 0.118, { font: 'condensed', solid: true });
  }

  // 4) THE WEST WALL, WHERE IT COMES TO EARTH. Black tongues of burnt board from the foot to the eave, the new
  //    pale boards they've had to put in, and the copper strap off the rod at the ridge that's meant to stop it.
  { const y0 = 0.045, tongues = [[0.030, 0.40, 0.020], [0.062, 0.62, 0.026], [0.104, 0.94, 0.034], [0.140, 0.72, 0.028], [0.172, 0.46, 0.022]];
    for (const [i, [c, t, w]] of tongues.entries()) {
      const z = G0 + (EAVE - G0) * t, y = y0 + c, at = (k, zz) => H.off('w', y + k, FACE_EPS * (1 + i * 0.2), zz);
      flat([at(-w, G0), at(w, G0), at(w * 0.8, G0 + (z - G0) * 0.45), at(w * 0.15, z), at(-w * 0.35, G0 + (z - G0) * 0.8), at(-w * 0.95, G0 + (z - G0) * 0.4)], [-1, 0, 0], [34 + i * 2, 29, 26], null, 0.86, 1.1);
    }
    for (const [y, z0, z1] of [[0.215, 0.10, 0.17], [0.075, 0.27, 0.36], [0.225, 0.30, 0.40]]) for (let k = 0; k < 2; k++) H.pane('w', H.at('w', 2), y + k * 0.017, y + k * 0.017 + 0.015, z0, z1 - k * 0.012, [168, 140, 98], null, 1, 1.2);
    const rx = HX0 + 0.012, ry = (HY0 + HY1) / 2, rz = EAVE + RISE;
    tube([rx, ry, rz], [rx, ry, rz + 0.13], 0.0028, 5, [176, 112, 66]); K.drum(rx, ry, rz + 0.13, rz + 0.142, 0.006, 0.001, 8, [190, 120, 70]);
    H.pane('w', H.at('w', 3), ry - 0.004, ry + 0.004, 0, rz - 0.012, [150, 96, 58], null, 1, 1.3);   // the strap
    H.drift('w', HY0, HY1, 0.030, 4);
  }

  // 5) THE TRANSFORMER, on a pad against that wall behind a wire fence: finned sides, three stacks of insulator,
  //    and the blue spit off one of them.
  { const x = -0.385, y = 0.150, z0 = 0.012, z1 = 0.120;
    slab(x - 0.062, x + 0.062, y - 0.095, y + 0.095, 0, z0, PAD, true, 70);
    box(x, y, 0.030, 0.048, z0, z1, 'ty_reach_assay', true, 71);
    for (const e of [-1, 1]) for (let k = 0; k < 5; k++) slab(x - 0.028 + k * 0.0125, x - 0.028 + k * 0.0125 + 0.006, e > 0 ? y + 0.048 : y - 0.062, e > 0 ? y + 0.062 : y - 0.048, z0 + 0.012, z1 - 0.014, 'ty_reach_grey', true, 72);
    for (const k of [-1, 0, 1]) {
      const by = y + k * 0.030;
      for (let j = 0; j < 4; j++) K.drum(x, by, z1 + j * 0.011, z1 + j * 0.011 + 0.007, 0.0085 - j * 0.0008, 0.006, 8, [150, 90, 58]);
      tube([x, by, z1], [x, by, z1 + 0.054], 0.0022, 5, [176, 150, 90]);
      cable([x, by, z1 + 0.054], [HX0 - 0.01, 0.115 + k * 0.012, EAVE - 0.05], 0.02, 5, 1.2);
    }
    blinkLight(ctx, cam, ...F(x, y + 0.030), z1 + 0.058, '150,220,255', now, seed + 2, alpha, 1.5);
    glow(x, y + 0.030, z1 + 0.062, '120,200,255', 6, 0.35);
    const fx = [x - 0.058, x + 0.058], fy = [y - 0.092, y + 0.092], fz = 0.088;                     // the fence
    for (const px of fx) for (const py of [fy[0], y, fy[1]]) box(px, py, 0.0035, 0.0035, 0, fz, 'ty_reach_iron', true, 74);
    for (const z of [0.03, 0.058, fz]) { for (const px of fx) wire([px, fy[0], z], [px, fy[1], z], 1, K.dim([120, 116, 108])); for (const py of fy) wire([fx[0], py, z], [fx[1], py, z], 1, K.dim([120, 116, 108])); }
    for (let k = 0; k < 8; k++) { const a = fx[0] + (fx[1] - fx[0]) * k / 8, b = fx[0] + (fx[1] - fx[0]) * (k + 1) / 8; wire([a, fy[1], 0.012], [b, fy[1], fz], 0.7, K.dim([110, 106, 100], 0.7)); wire([b, fy[1], 0.012], [a, fy[1], fz], 0.7, K.dim([110, 106, 100], 0.7)); }
    flat([[x - 0.020, fy[1] + 0.003, 0.072], [x + 0.020, fy[1] + 0.003, 0.072], [x + 0.020, fy[1] + 0.003, 0.044], [x - 0.020, fy[1] + 0.003, 0.044]], [0, 1, 0], [206, 170, 46], null, 1, 1.3);
    flat([[x + 0.003, fy[1] + 0.0045, 0.070], [x - 0.007, fy[1] + 0.0045, 0.057], [x + 0.001, fy[1] + 0.0045, 0.057], [x - 0.004, fy[1] + 0.0045, 0.046], [x + 0.008, fy[1] + 0.0045, 0.060], [x, fy[1] + 0.0045, 0.060]], [0, 1, 0], [28, 24, 20], null, 1, 1.5);   // the bolt
  }

  // 6) THE GENSET, down the east side under a tin lean-to: a long green engine on skids, its radiator to the
  //    street behind a guard, the fuel drum up on a cradle, and the stack that comes up through the roof.
  { const x = 0.285, y = 0.125, z0 = 0.016;
    slab(0.185, 0.395, 0.010, 0.250, 0, z0, PAD, true, 80);
    for (const px of [0.390]) for (const py of [0.020, 0.130, 0.240]) K.post(px, py, z0, 0.196, DARK, 0.007, 81);
    K.lean({ x0: HX1, x1: 0.410, y0: 0.0, y1: 0.262, zHi: 0.262, zLo: 0.196, to: 'e', pal: RUSTY, s: 82, n: 2 });
    slab(x - 0.040, x + 0.040, y - 0.090, y + 0.085, z0, z0 + 0.012, 'ty_reach_iron', true, 86);         // the skid
    slab(x - 0.030, x + 0.030, y - 0.080, y + 0.050, z0 + 0.012, z0 + 0.066, 'ty_reach_dynamo', true, 87); // the block
    slab(x - 0.018, x + 0.018, y - 0.070, y + 0.036, z0 + 0.066, z0 + 0.082, 'ty_reach_rust', true, 88);  // its rocker cover
    slab(x - 0.036, x + 0.036, y + 0.052, y + 0.070, z0 + 0.012, z0 + 0.092, 'ty_reach_grey', true, 89);  // the radiator
    { const N = 14, yy = y + 0.070 + FACE_EPS, zc = z0 + 0.052, ring = (r) => Array.from({ length: N }, (_, k) => [x + Math.cos(k / N * 6.2832) * r, yy, zc + Math.sin(k / N * 6.2832) * r]);
      flat(ring(0.031), [0, 1, 0], [34, 34, 34], null, 1, 1.2);
      for (let k = 0; k < 6; k++) { const a = k / 6 * 6.2832 + 0.3, q = (r, t) => [x + Math.cos(t) * r, yy + 0.0012, zc + Math.sin(t) * r]; flat([q(0.004, a - 0.6), q(0.028, a - 0.24), q(0.028, a + 0.16), q(0.004, a + 0.6)], [0, 1, 0], [112, 108, 100], null, 1, 1.3); }
      for (const r of [0.012, 0.021, 0.031]) for (let k = 0; k < N; k++) { const a = k / N * 6.2832, b = (k + 1) / N * 6.2832; wire([x + Math.cos(a) * r, yy + 0.008, zc + Math.sin(a) * r], [x + Math.cos(b) * r, yy + 0.008, zc + Math.sin(b) * r], 0.8, K.dim([112, 108, 100])); } }
    for (let k = 0; k < 4; k++) tube([x + 0.030, y - 0.066 + k * 0.030, z0 + 0.054], [x + 0.044, y - 0.066 + k * 0.030, z0 + 0.066], 0.004, 6, [128, 84, 56]);
    tube([x + 0.044, y - 0.074, z0 + 0.068], [x + 0.044, y + 0.034, z0 + 0.068], 0.006, 8, [120, 78, 52], 'metal', true);
    tube([x + 0.044, y - 0.060, z0 + 0.068], [x + 0.044, y - 0.060, 0.205], 0.0075, 8, [112, 74, 50]);
    box(x + 0.044, y - 0.060, 0.0085, 0.0085, 0.205, 0.475, 'ty_reach_tank', true, 90);                    // the stack
    tube([x + 0.044, y - 0.060, 0.30], [x + 0.044, y - 0.060, 0.38], 0.015, 10, [124, 84, 58], 'metal', true);
    flat([[x + 0.030, y - 0.060, 0.488], [x + 0.044, y - 0.074, 0.480], [x + 0.060, y - 0.060, 0.500], [x + 0.044, y - 0.046, 0.480]], [0, 0, 1], [70, 58, 50], null, 1, 1);   // the flap on it
    drawSmoke(ctx, cam, ...F(x + 0.044, y - 0.060), 0.485, '64,58,52', alpha * 0.8, now, seed + 4);
    glow(x, y + 0.02, 0.17, '255,190,110', 7, 0.35);
    for (const e of [0.030, 0.090]) for (const w of [-0.020, 0.020]) tube([0.205 + w * 0.6, e, z0], [0.205 + w * 0.3, e, 0.094], 0.003, 5, [70, 66, 62]);   // the fuel drum on its cradle
    tube([0.205, 0.012, 0.110], [0.205, 0.108, 0.110], 0.021, 12, [150, 62, 44], 'pump', true);
    for (const yy of [0.036, 0.084]) tube([0.205, yy - 0.002, 0.110], [0.205, yy + 0.002, 0.110], 0.0222, 12, [92, 40, 32], 'pump');
  }

  // 7) THE GANTRY AND THE LINES. An iron frame on the back of the house carries them up over the roof, and they
  //    go out from it to every side: the saloon's pole, the Dry Goods', and the ones across the street.
  { const gx = [-0.215, 0.095], gy = -0.018, zt = 0.700;
    for (const x of gx) { box(x, gy, 0.006, 0.006, SEAVE, zt, 'ty_reach_iron', true, 100); tube([x, gy - 0.075, SEAVE + 0.045], [x, gy, zt - 0.14], 0.0035, 5, [74, 70, 66]); }
    for (const z of [zt - 0.012, zt - 0.075]) box((gx[0] + gx[1]) / 2, gy, 0.180, 0.004, z, z + 0.009, 'ty_reach_iron', true, 101);
    wire([gx[0], gy, zt - 0.07], [gx[1], gy, EAVE + RISE], 1.1, K.dim([86, 82, 78])); wire([gx[1], gy, zt - 0.07], [gx[0], gy, EAVE + RISE], 1.1, K.dim([86, 82, 78]));
    const ties = [];
    for (let k = 0; k < 6; k++) { const x = gx[0] - 0.02 + k * 0.070; for (const z of [zt - 0.075]) { tube([x, gy, z], [x, gy, z - 0.022], 0.0042, 6, [150, 176, 166], 'tile', true); ties.push([x, gy, z - 0.022]); } }
    cable(ties[5], [0.480, 0.105, 0.735], 0.05, 8); cable(ties[4], [0.480, 0.095, 0.735], 0.055, 8);      // to the saloon's own pole
    cable(ties[0], [-0.520, 0.100, 0.560], 0.045, 8); cable(ties[1], [-0.520, 0.110, 0.560], 0.05, 8);     // to the Dry Goods'
    const P = K.pole(-0.455, 0.440, 0.560, { along: 'x', arm: 0.045, s: 104 });                            // to its own, and over the street
    cable(ties[2], P[1], 0.05, 8); cable(ties[3], P[2], 0.055, 8);
    for (const x of [0.112, 0.124, 0.136]) cable([x, HY1 + 0.010, EAVE - 0.012], [x - 0.016, gy, zt - 0.10], -0.03, 6, 1.2);   // the trunk, up over the eave
    tube([P[1][0], 0.440, 0.500], [P[1][0], 0.462, 0.490], 0.005, 6, [90, 92, 94]);                        // a street lamp on that pole
    tube([-0.455, 0.440, 0.470], [-0.455, 0.485, 0.480], 0.0032, 5, [90, 92, 94]); tube([-0.455, 0.480, 0.484], [-0.455, 0.500, 0.476], 0.008, 8, [120, 122, 120], 'pump', true);
    glow(-0.455, 0.490, 0.468, '255,214,150', 9, 0.5);
  }

  // 8) THE WIND WHEEL, on a lattice mast behind the shed's west end.
  { const x = -0.425, y = -0.300, top = 0.930, r0 = 0.045, r1 = 0.010, B = 6;
    const leg = (i, t) => { const r = r0 + (r1 - r0) * t, sx = i === 0 || i === 3 ? -1 : 1, sy = i < 2 ? -1 : 1; return [x + sx * r, y + sy * r, top * t]; };
    for (let b = 0; b < B; b++) box(x, y, r0 + (r1 - r0) * (b + 1) / B, r0 + (r1 - r0) * (b + 1) / B, top * (b + 1) / B - 0.005, top * (b + 1) / B, 'ty_reach_iron', true, 110);
    for (let i = 0; i < 4; i++) {
      tube(leg(i, 0), leg(i, 1), 0.0042, 5, [104, 98, 92], 'struct');
      for (let b = 0; b < B; b++) { wire(leg(i, b / B), leg((i + 1) % 4, (b + 1) / B), 1, K.dim([112, 106, 98])); wire(leg((i + 1) % 4, b / B), leg(i, (b + 1) / B), 1, K.dim([112, 106, 98])); }
    }
    tube([x, y - 0.030, top + 0.010], [x, y + 0.016, top + 0.010], 0.009, 8, [128, 122, 112], 'metal', true);         // the head, and its tail
    flat([[x, y - 0.028, top + 0.014], [x, y - 0.070, top + 0.032], [x, y - 0.078, top + 0.002], [x, y - 0.066, top - 0.008]], [1, 0, 0], [150, 72, 48], null, 1, 1);
    flat([[x, y - 0.028, top + 0.014], [x, y - 0.070, top + 0.032], [x, y - 0.078, top + 0.002], [x, y - 0.066, top - 0.008]], [-1, 0, 0], [150, 72, 48], null, 1, 1);
    // The wheel is geometry, not the shared `windWheel`: that one is a drawn sprite with no recipe for GLASS Lite,
    // so on most screens the mast stood there with nothing on it. It's drawn parked, feathered out of the wind.
    { const c = [x, y + 0.022, top + 0.010], R = 0.098, N = 14, q = (t, r, d) => [c[0] + Math.cos(t) * r, c[1] + d, c[2] + Math.sin(t) * r];
      for (let k = 0; k < N; k++) {
        const t = k / N * 6.2832 + 0.2, a = 0.085, b = 0.155, v = k % 5 === 3 ? [150, 78, 52] : k % 2 ? [150, 150, 148] : [128, 130, 132];
        const pts = [q(t - a, R * 0.34, -0.003), q(t + a, R * 0.34, 0.003), q(t + b, R, 0.007), q(t - b, R, -0.007)];
        for (const e of [-1, 1]) flat(pts, [0, e, 0], v.map((w) => w * (e > 0 ? 1 : 0.8)), null, 1, 1, { fam: 'metal' });
      }
      for (const r of [0.36, 0.80]) for (let k = 0; k < N; k++) tube(q(k / N * 6.2832, R * r, 0), q((k + 1) / N * 6.2832, R * r, 0), 0.0014, 4, [96, 92, 88]);
      for (let k = 0; k < 7; k++) tube(q(k / 7 * 6.2832, 0.006, 0), q(k / 7 * 6.2832, R * 0.36, 0), 0.0016, 4, [96, 92, 88]);
      tube([c[0], c[1] - 0.010, c[2]], [c[0], c[1] + 0.012, c[2]], 0.010, 8, [92, 88, 84], 'metal', true); }
    blinkLight(ctx, cam, ...F(x, y), top + 0.045, '255,60,50', now, seed + 7, alpha, 1.2);
  }

  // 9) THE YARD: a reel of cable as tall as your chest, one lying down, crates, a barrel, a bench by the door
  //    and the hover bike of whoever's on shift.
  { const reel = (x, y, r, w) => { for (const e of [-1, 1]) { tube([x + e * w, y, r], [x + e * (w + 0.005), y, r], r, 14, [136, 108, 72], 'timber', true); tube([x + e * (w + 0.005), y, r], [x + e * (w + 0.006), y, r], r * 0.24, 10, [58, 50, 42], 'timber', true); } tube([x - w, y, r], [x + w, y, r], r * 0.74, 14, [38, 36, 38], 'plain'); };
    box(0.215, 0.345, 0.020, 0.030, 0, 0.055, 'ty_reach_iron', false, 120); reel(0.215, 0.345, 0.034, 0.021);
    K.drum(0.290, 0.360, 0, 0.005, 0.030, 0.030, 14, [136, 108, 72]); K.drum(0.290, 0.360, 0.005, 0.030, 0.021, 0.021, 12, [40, 38, 40]); K.drum(0.290, 0.360, 0.030, 0.035, 0.030, 0.030, 14, [136, 108, 72]);
    K.crate(-0.235, 0.318, 0, 0.022, 122); K.crate(-0.187, 0.314, 0, 0.018, 123); K.crate(-0.230, 0.315, 0.0375, 0.016, 124);
    K.barrel(0.118, 0.312); K.barrel(0.155, 0.324, 0, { col: [62, 86, 96] });
    K.bike(0.045, 0.405, { col: [150, 116, 48], css: '255,196,90', s: 126 });
    K.charger(0.110, 0.420, 128);
    K.camera(HX1 - 0.02, HY1 + 0.008, EAVE - 0.030, 0.4, 0.9); }
}
