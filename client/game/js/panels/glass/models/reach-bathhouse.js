// THE LONG SOAK (the Reach): the bathhouse across Main Street from the Dry Goods (docs/proposals/reach-rebuild.md).
//
// A two-storey timber front with its gable to the street and the name climbing it in whatever tube they could
// get, a letter to a colour and the A upside down. Behind it the bath hall, long and low, with a glazed lantern
// down its ridge that's always steamed. The boiler stands out on the west side under a tin roof with its stack;
// on the east a condenser pulls the water out of the air, the towels dry on a line, and the drain has turned
// the ground dark. It's the one building in the Reach that's wet.
//
// In tile units, never fh and h: the soaking room is fitted to it. The door faces north: +y is Main Street, and
// ⚠ +x is WEST, so the wind and the drifts are on the +x side here.
import { blinkLight, bakeSignText, drawSmoke } from '../../windshield.js';
import { drawEntrance } from '../entrance.js';
import { DUST, G0, TRIM, reachKit } from './reach-kit.js';

const X0 = -0.235, X1 = 0.165, Y0 = 0.0, YF = 0.27, F2 = 0.220, EAVE = 0.425, RISE = 0.205;   // the front block
const HX0 = -0.275, HX1 = 0.205, HB = -0.44, HF = 0.0, HE = 0.190, HR = 0.105;                  // the bath hall
const MID = (X0 + X1) / 2, HM = (HX0 + HX1) / 2, PORCH = 0.415;
// The name, a line at a time: [letters, middle, height of a letter, from one letter to the next]. INK is how much
// of a letter's texture the letter is, up and down; the rest is room for its glow.
const LINES = [['THE', 0.556, 0.031, 0.037], ['LONG', 0.500, 0.050, 0.054], ['SOAK', 0.424, 0.068, 0.078]], INK = 0.61;
const TUBES = ['#ff5a4e', '#ffb03a', '#58e8ff', '#ff5fc4', '#7dff9a', '#ffe27a', '#6f9bff', '#ff8a3a', '#58e8ff', '#ff5fc4', '#ffb03a'];

export function bathhouseArm(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
  const K = reachKit(ctx, cam, { seed, night, alpha, now, E, F, W3 }), { box, slab, flat, tube, wire, cable, glow, dn } = K;
  const WALL = 'ty_reach_bath', DARK = 'ty_reach_merc_dk', DECK = 'ty_reach_porch', TIN = 'ty_reach_rust', SHAKE = 'ty_reach_bath_roof', IRON = 'ty_reach_iron', PAD = 'ty_reach_grey_dk';
  const STEAM = [196, 214, 212], TEAL = [54, 104, 104], IRONC = [92, 72, 60];

  // 1) THE FRONT: two storeys of board under a steep roof with its end to the street.
  const B = K.block(X0, X1, Y0, YF);
  slab(X0 - 0.012, X1 + 0.012, Y0, YF + 0.012, 0, G0, PAD, true, 1);
  slab(X0, X1, Y0, YF, G0, EAVE, WALL, false, 2);
  B.frame(G0, EAVE, [F2], DARK, 4);
  K.gable({ x0: X0, x1: X1, y0: Y0, y1: YF, z: EAVE, rise: RISE, axis: 'y', pal: SHAKE, over: 0.030, verge: 0.036, n: 2, end: [104, 92, 76], s: 20 });

  // 2) THE BATH HALL, one storey, the lantern along its ridge glazed both sides, and lit through the steam.
  const H = K.block(HX0, HX1, HB, HF);
  slab(HX0 - 0.012, HX1 + 0.012, HB - 0.012, HF, 0, G0, PAD, true, 30);
  slab(HX0, HX1, HB, HF, G0, HE, WALL, false, 31);
  for (const [k, x] of [HX0, HX1].entries()) box(x, HB, 0.011, 0.011, G0, HE, DARK, false, 32 + k);
  slab(HX0 - 0.006, HX1 + 0.006, HB - 0.006, HF, HE - 0.012, HE - 0.002, DARK, false, 34);
  K.gable({ x0: HX0, x1: HX1, y0: HB, y1: HF, z: HE, rise: HR, axis: 'y', pal: SHAKE, over: 0.024, verge: 0.020, n: 3, end: [104, 92, 76], s: 40, ends: [-1] });
  { const z0 = HE + HR - 0.026, z1 = HE + HR + 0.034, w = 0.052, y0 = HB + 0.040, y1 = HF - 0.040, N = 6, L = K.block(HM - w, HM + w, y0, y1);
    slab(HM - w, HM + w, y0, y1, z0, z1, DARK, false, 50);
    K.gable({ x0: HM - w, x1: HM + w, y0, y1, z: z1, rise: 0.022, axis: 'y', pal: TIN, tin: true, over: 0.012, verge: 0.010, n: 3, end: [92, 78, 62], s: 52 });
    for (const sd of ['w', 'e']) for (let k = 0; k < N; k++) {
      const u = y0 + (k + 0.5) * (y1 - y0) / N, hw = (y1 - y0) / N / 2 - 0.006, v = 0.86 + 0.24 * K.roll(80 + k + (sd === 'w' ? 9 : 0));
      L.pane(sd, L.at(sd, 1), u - hw, u + hw, z0 + 0.026, z1 - 0.004, STEAM.map((c) => c * v * 0.86), [255 * v, 226 * v, 176 * v], 1, 1.2);
      L.pane(sd, L.at(sd, 2), u - 0.0014, u + 0.0014, z0 + 0.026, z1 - 0.004, TRIM, null, 1, 1.3);
      if (k % 2) { const g = L.off(sd, u, 0.03, z1 - 0.012); glow(g[0], g[1], g[2], '255,220,170', 6, 0.26); }
    }
    for (const k of [1, 4]) { const [sx, sy] = F(HM, y0 + (k + 0.5) * (y1 - y0) / N); drawSmoke(ctx, cam, sx, sy, z1 + 0.024, '222,228,228', alpha * 0.34, now, seed + 11 + k); }   // what gets out of the vents
  }
  // high windows down both sides, too steamed to see through, and the pipes that feed the tubs
  for (const sd of ['w', 'e']) for (const u of [-0.365, -0.245, -0.125]) H.win(sd, u, 0.106, 0.158, 0.034, { lit: true, day: STEAM.map((v) => v * 0.80), light: [255, 226, 180], cols: 3, rows: 1, wood: DARK, bare: true });
  for (const z of [0.066, 0.080]) { tube([HX1 + 0.006, HB + 0.02, z], [HX1 + 0.006, HF, z], 0.0045, 6, z > 0.07 ? [150, 92, 58] : [112, 114, 116]); }
  for (const u of [HB + 0.05, HB + 0.18, HB + 0.31]) box(HX1 + 0.006, u, 0.007, 0.003, 0.058, 0.090, IRON, true, 60);

  // 3) THE NAME. Letters off five other signs, each on its own iron strap up the face of the gable.
  { const y = YF + 0.022; let i = 0;
    for (const [word, zc, hh, cw] of LINES) {
      const n = word.length, w = cw * (n - 1) / 2 + hh * 0.42, q = hh / INK;
      slab(MID - w, MID + w, YF + 0.001, YF + 0.010, zc - hh / 2 - 0.005, zc - hh / 2 - 0.001, IRON, true, 64);
      for (let k = 0; k < n; k++, i++) {
        const u = MID + (k - (n - 1) / 2) * cw, up = word[k] === 'A', z = zc + hh * 0.10 * (K.roll(90 + i) - 0.5);
        if (frontVis) {
          const tex = bakeSignText(word[k], TUBES[i], dn ? 1 : 0, false, false, true, { font: i % 3 === 1 ? 'western' : i % 3 === 2 ? 'deco' : 'tube', sub: false });
          B_decal(K, 'f', y + (k % 2) * 0.001, u - q / 2, u + q / 2, z - q * (up ? 0.43 : 0.57), z + q * (up ? 0.57 : 0.43), tex, up);
        }
      }
      glow(MID, y + 0.05, zc, zc < 0.45 ? '255,150,90' : zc < 0.53 ? '90,226,255' : '255,120,110', 8, 0.12);
    } }

  // 4) THE STREET SIDE. A porch with a shake roof, the doors, a frosted window either side with BATHS in it.
  slab(X0 - 0.03, X1 + 0.03, YF, PORCH, 0, G0, DECK, true, 70);
  slab(MID - 0.075, MID + 0.075, PORCH, PORCH + 0.026, 0, G0 * 0.6, DECK, true, 71);
  K.lean({ x0: X0 - 0.040, x1: X1 + 0.040, y0: YF, y1: PORCH + 0.016, zHi: F2 + 0.022, zLo: F2 - 0.034, to: 'f', pal: SHAKE, tin: false, s: 72, n: 2 });
  for (const [k, x] of [X0 - 0.020, MID - 0.068, MID + 0.068, X1 + 0.020].entries()) { K.post(x, PORCH - 0.012, G0, F2 - 0.034, DARK, 0.009, 78 + k); tube([x, PORCH - 0.012, F2 - 0.074], [x + (k < 2 ? 0.032 : -0.032), PORCH - 0.012, F2 - 0.036], 0.0040, 4, [92, 72, 48], 'timber'); }
  for (const x of [MID - 0.13, MID + 0.13]) K.lantern(x, (YF + PORCH) / 2 + 0.01, F2 - 0.020);
  drawEntrance(ctx, cam, F, W3, E, seed, night, alpha, {
    x: MID, y: YF, w: 0.046, z0: G0, top: 0.166, leaves: 2, frameW: 0.009, depth: 0.010, frame: [84, 108, 104],
    lobby: { day: [92, 104, 100], night: [255, 220, 172] }, lamp: '255,214,160', mat: true, step: false, frontVis });
  for (const s of [-1, 1]) {   // frosted to shoulder height, clear over it
    const u = MID + s * 0.128;
    B.win('f', u, G0 + 0.046, 0.164, 0.042, { lit: true, spill: true, glass: 1, wood: DARK, rows: 1, trim: [84, 108, 104] });
    B.pane('f', B.at('f', 4), u - 0.042, u + 0.042, G0 + 0.046, 0.122, STEAM.map((v) => v * 0.78), [236, 214, 176], 1, 1.45);
  }
  if (frontVis) K.sign('BATHS', '#58e8ff', 'f', YF + 0.013, MID + 0.128 - 0.040, MID + 0.128 + 0.040, 0.126, 0.158, { font: 'tube' });
  glow(MID + 0.128, YF + 0.04, 0.14, '88,232,255', 6, 0.3);
  { // the price list, chalked, and pegs of towels along the wall
    slab(MID - 0.192, MID - 0.180, YF, YF + 0.006, G0 + 0.02, 0.150, DARK, true, 84);
    for (const [i, c] of [[214, 206, 190], [178, 74, 62], [214, 206, 190], [78, 132, 140]].entries()) { const x = MID + 0.186 + i * 0.011 - 0.006; flat([[x, YF + 0.010, 0.142], [x + 0.009, YF + 0.010, 0.142], [x + 0.009, YF + 0.012, 0.090 + (i % 2) * 0.008], [x, YF + 0.012, 0.090 + (i % 2) * 0.008]], [0, 1, 0], c, null, 1, 1.3); }
    slab(MID + 0.176, MID + 0.226, YF, YF + 0.010, 0.142, 0.147, DARK, true, 85);
    K.bench(X0 + 0.050, YF + 0.030, G0, 0.042, 86);
    for (const [i, c] of [[214, 206, 190], [196, 188, 170], [178, 74, 62]].entries()) slab(X0 + 0.030, X0 + 0.054, YF + 0.021, YF + 0.039, G0 + 0.030 + i * 0.006, G0 + 0.036 + i * 0.006, i === 2 ? 'ty_reach_rust' : 'ty_reach_awning', true, 88);
    K.barrel(X1 - 0.005, YF + 0.034, G0); }
  { // a tin tub out on the boards, full, to show what's for sale; it steams
    const x = X1 - 0.040, y = PORCH - 0.036; K.drum(x, y, G0, G0 + 0.032, 0.026, 0.032, 14, [146, 150, 154], [92, 128, 130]); K.hoop(x, y, G0 + 0.031, 0.0325, 14, 'rgba(210,214,216,0.8)');
    const [sx, sy] = F(x, y); drawSmoke(ctx, cam, sx, sy, G0 + 0.034, '226,232,232', alpha * 0.30, now, seed + 21);
    tube([x + 0.030, y, 0], [x + 0.030, y, G0 + 0.062], 0.003, 6, [150, 92, 58]); tube([x + 0.030, y, G0 + 0.060], [x + 0.012, y, G0 + 0.056], 0.003, 6, [150, 92, 58]); }
  // the flat upstairs: two sashes under the name, and one round light in the peak's shoulder for the landing
  for (const s of [-1, 1]) B.win('f', MID + s * 0.095, F2 + 0.066, F2 + 0.156, 0.040, { glass: 1, lit: s < 0, spill: s < 0, shutters: TEAL, wood: DARK, ac: s > 0 });
  for (const sd of ['w', 'e']) { B.win(sd, 0.145, F2 + 0.062, F2 + 0.152, 0.036, { glass: 1, wood: DARK, shutters: sd === 'w' ? TEAL : null }); }
  B.win('w', 0.150, G0 + 0.070, 0.160, 0.032, { lit: true, day: STEAM.map((v) => v * 0.8), light: [255, 226, 180], rows: 2, wood: DARK, bare: true });
  for (const u of [MID - 0.1, MID + 0.1]) B.win('b', u, 0.332, 0.402, 0.030, { glass: 1, wood: DARK });

  // 5) THE BOILER, out on the west side: a riveted drum lying on brick, its fire showing at the street end,
  //    gauges, a tin roof on posts, and the stack going up past everything with the steam coming off it.
  { const x = 0.300, y0 = -0.035, y1 = 0.165, z = 0.092, r = 0.052;
    slab(0.222, 0.400, -0.075, 0.225, 0, 0.012, PAD, true, 100);
    for (const y of [0.0, 0.130]) slab(x - 0.050, x + 0.050, y - 0.016, y + 0.016, 0.012, 0.062, 'ty_ggg_brick', true, 101);
    slab(x - 0.034, x + 0.034, y0 + 0.004, y1 - 0.004, z - 0.034, z + 0.034, 'ty_reach_tank', false, 103);          // its mass, inside the drum
    tube([x, y0, z], [x, y1, z], r, 18, IRONC, 'pump', true);
    for (const y of [y0 + 0.012, 0.065, y1 - 0.012]) tube([x, y - 0.003, z], [x, y + 0.003, z], r * 1.045, 18, [70, 54, 46], 'pump', true);
    const N = 14, ring = (rr, d, cz = z) => Array.from({ length: N }, (_, k) => [x + Math.cos(k / N * 6.2832) * rr, y1 + d, cz + Math.sin(k / N * 6.2832) * rr]);
    flat(ring(0.044, 0.0015), [0, 1, 0], [64, 52, 46], null, 1, 1.2);
    slab(x - 0.022, x + 0.022, y1, y1 + 0.010, z - 0.034, z - 0.002, IRON, true, 104);                               // the fire door, and the fire
    flat([[x - 0.017, y1 + 0.0108, z - 0.007], [x + 0.017, y1 + 0.0108, z - 0.007], [x + 0.017, y1 + 0.0108, z - 0.029], [x - 0.017, y1 + 0.0108, z - 0.029]], [0, 1, 0], [214, 96, 30], [255, 150, 56], 1, 1.4);
    for (let k = 0; k < 5; k++) flat([[x - 0.015 + k * 0.007, y1 + 0.0120, z - 0.006], [x - 0.0128 + k * 0.007, y1 + 0.0120, z - 0.006], [x - 0.0128 + k * 0.007, y1 + 0.0120, z - 0.030], [x - 0.015 + k * 0.007, y1 + 0.0120, z - 0.030]], [0, 1, 0], [38, 32, 30], null, 1, 1.5);
    glow(x, y1 + 0.045, z - 0.020, '255,132,46', 10, 0.6);
    for (const [ox, rr] of [[-0.020, 0.0085], [0.004, 0.0085], [0.025, 0.0065]]) { const c = Array.from({ length: 10 }, (_, k) => [x + ox + Math.cos(k / 10 * 6.2832) * rr, y1 + 0.004, z + 0.020 + Math.sin(k / 10 * 6.2832) * rr]); flat(c, [0, 1, 0], [150, 118, 60], null, 1, 1.3); flat(c.map((p) => [x + ox + (p[0] - x - ox) * 0.75, y1 + 0.005, z + 0.020 + (p[2] - z - 0.020) * 0.75]), [0, 1, 0], [208, 206, 196], [226, 206, 160], 1, 1.4); tube([x + ox, y1 + 0.006, z + 0.020], [x + ox + rr * 0.5, y1 + 0.006, z + 0.020 + rr * 0.4], 0.0007, 4, [150, 40, 30]); }
    const sx = x + 0.012, sy = y0 + 0.030, st = 0.800;                                                                // the stack
    K.drum(sx, sy, z + 0.030, st, 0.021, 0.017, 12, [112, 82, 62]); K.drum(sx, sy, st, st + 0.010, 0.024, 0.024, 12, [84, 62, 48], [24, 20, 18]);
    for (const q of [0.34, 0.54, 0.72]) K.hoop(sx, sy, q, 0.0215, 12, 'rgba(48,36,30,0.9)');
    for (const [gx, gy, gz] of [[X1, 0.200, EAVE + 0.030], [HX1, -0.220, HE + 0.030], [0.395, -0.060, 0.170]]) wire([sx, sy, 0.660], [gx, gy, gz], 0.9, 'rgba(80,76,72,0.9)');
    const [wx, wy] = F(sx, sy); drawSmoke(ctx, cam, wx, wy, st + 0.014, '226,230,230', alpha * 0.95, now, seed + 3);
    K.lean({ x0: HX1 - 0.036, x1: 0.412, y0: -0.080, y1: 0.232, zHi: 0.212, zLo: 0.170, to: 'e', pal: TIN, s: 106, n: 2 });
    for (const y of [-0.066, 0.076, 0.218]) K.post(0.396, y, 0.012, 0.166, DARK, 0.007, 112);
    tube([x - 0.030, 0.100, z + 0.042], [x - 0.030, 0.100, 0.156], 0.006, 8, [150, 92, 58]); tube([x - 0.030, 0.100, 0.156], [X1, 0.100, 0.156], 0.006, 8, [150, 92, 58]);   // hot to the front
    tube([x - 0.020, -0.012, z + 0.046], [x - 0.020, -0.012, 0.150], 0.007, 8, [150, 92, 58]); tube([x - 0.020, -0.012, 0.150], [HX1, -0.030, 0.150], 0.007, 8, [150, 92, 58]);   // and to the tubs
    for (let k = 0; k < 9; k++) { const row = k < 5 ? 0 : 1, c = row ? k - 5 : k; tube([0.348 + c * 0.0128 + row * 0.0064, 0.180, 0.020 + row * 0.011], [0.348 + c * 0.0128 + row * 0.0064, 0.222, 0.020 + row * 0.011], 0.0062, 7, [110 - k * 4, 84 - k * 3, 58 - k * 2], 'timber', true); }   // split posts for the fire
    H.drift('e', HB, -0.09, 0.040, 6);
  }

  // 6) THE EAST SIDE. The condenser: two finned coils round a fan with a cold light in it, dripping into a
  //    cistern. The towels on their line. The drain, and the ground it has turned dark.
  { const x = -0.375, y = 0.120;
    slab(x - 0.060, x + 0.060, y - 0.070, y + 0.070, 0, 0.012, PAD, true, 120);
    slab(x - 0.044, x + 0.044, y - 0.052, y + 0.052, 0.040, 0.190, 'ty_reach_skin', true, 121);
    for (const [ex, ey] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(x + ex * 0.040, y + ey * 0.048, 0.004, 0.004, 0.012, 0.040, IRON, false, 122);
    const Q = K.block(x - 0.044, x + 0.044, y - 0.052, y + 0.052);
    for (const sd of ['f', 'b', 'w']) { const w = sd === 'w' ? 0.046 : 0.038, c = sd === 'w' ? y : x; for (let k = 0; k < 9; k++) Q.pane(sd, Q.at(sd, 1), c - w, c + w, 0.054 + k * 0.0145, 0.060 + k * 0.0145, [64, 72, 76], [40, 84, 96], 1, 1.2); }
    K.drum(x, y, 0.190, 0.206, 0.040, 0.040, 16, [120, 126, 130], [30, 34, 36]);
    { const N = 16, ring = (r, z) => Array.from({ length: N }, (_, k) => [x + Math.cos(k / N * 6.2832) * r, y + Math.sin(k / N * 6.2832) * r, z]); flat(ring(0.034, 0.2068), [0, 0, 1], [40, 96, 110], [90, 226, 255], 1, 1.1);
      for (let k = 0; k < 5; k++) { const a = k / 5 * 6.2832, q = (r, t) => [x + Math.cos(t) * r, y + Math.sin(t) * r, 0.2078]; flat([q(0.004, a - 0.6), q(0.032, a - 0.26), q(0.032, a + 0.2), q(0.004, a + 0.6)], [0, 0, 1], [96, 102, 106], null, 1, 1.2); } }
    glow(x, y, 0.224, '90,226,255', 7, 0.42);
    K.drum(x + 0.006, y - 0.118, 0, 0.074, 0.036, 0.036, 14, [96, 118, 122]); K.hoop(x + 0.006, y - 0.118, 0.022, 0.0365, 14, 'rgba(40,46,48,0.8)'); K.hoop(x + 0.006, y - 0.118, 0.056, 0.0365, 14, 'rgba(40,46,48,0.8)');   // the cistern
    tube([x, y - 0.052, 0.050], [x + 0.004, y - 0.100, 0.078], 0.0045, 6, [126, 130, 134]); tube([x + 0.030, y - 0.112, 0.060], [HX0, y - 0.150, 0.060], 0.0045, 6, [126, 130, 134]);
  }
  { // towels: two lines from the hall to a post, pegged out, no two the same length
    const px = -0.440, py = -0.330, tx = HX0; K.post(px, py, 0, 0.150, DARK, 0.006, 126); K.post(px, -0.110, 0, 0.150, DARK, 0.006, 127); box(px, py, 0.004, 0.030, 0.142, 0.148, DARK, true, 128);
    const cols = [[214, 206, 190], [178, 74, 62], [206, 198, 180], [78, 132, 140], [214, 206, 190], [198, 160, 80]];
    for (const [r, x] of [[0, px + 0.002], [1, px + 0.050]].values()) {
      const at = (u) => [x, py + 0.010 + (-0.110 - py - 0.020) * u, 0.144 - Math.sin(u * Math.PI) * 0.010];
      cable(at(0), at(1), 0, 1, 1);
      for (let k = 0; k < 4; k++) { const a = at(0.06 + k * 0.235), b = at(0.06 + k * 0.235 + 0.18), d = 0.052 + 0.022 * K.roll(140 + k + r * 5), c = cols[(k + r * 3) % 6]; for (const e of [-1, 1]) flat([a, b, [b[0] + 0.004, b[1], b[2] - d], [a[0] + 0.002, a[1], a[2] - d]], [e, 0, 0], c.map((v) => v * (e > 0 ? 1 : 0.86)), null, 1, 1.1); }
    }
    K.post(px + 0.050, py, 0, 0.150, DARK, 0.005, 129); K.post(px + 0.050, -0.110, 0, 0.150, DARK, 0.005, 130);
  }
  { // the drain, off the back corner: a pipe, a runnel and a dark patch with weeds in it, the only green in town
    tube([HX0 + 0.004, -0.400, 0.030], [HX0 - 0.022, -0.404, 0.024], 0.008, 8, [96, 92, 88], 'pump', true);
    const pool = [[-0.292, -0.392], [-0.312, -0.372], [-0.352, -0.366], [-0.392, -0.376], [-0.420, -0.398], [-0.424, -0.428], [-0.398, -0.452], [-0.350, -0.462], [-0.308, -0.450], [-0.290, -0.424]];
    flat(pool.map(([x, y]) => [x, y, 0.0022]), [0, 0, 1], [74, 60, 46], null, 0.85, 1); flat(pool.map(([x, y]) => [-0.350 + (x + 0.350) * 0.55, -0.418 + (y + 0.418) * 0.5, 0.0032]), [0, 0, 1], [58, 66, 66], [44, 52, 60], 0.9, 1.1);
    for (let k = 0; k < 9; k++) { const a = k / 9 * 6.2832, x = -0.352 + Math.cos(a) * 0.062, y = -0.416 + Math.sin(a) * 0.040, hh = 0.016 + 0.014 * K.roll(160 + k); for (const o of [-1, 0, 1]) flat([[x + o * 0.004 - 0.0012, y, 0], [x + o * 0.004 + 0.0012, y, 0], [x + o * 0.008, y + 0.002, hh]], [0, 1, 0], [78, 104, 54], null, 1, 1); }
  }

  // 7) THE BACK: a plank door for the stoker, drums of soap, and the lye.
  H.door('b', HM + 0.120, 0.030, G0, 0.150);
  H.win('b', HM - 0.060, 0.106, 0.158, 0.044, { lit: true, day: STEAM.map((v) => v * 0.8), light: [255, 226, 180], cols: 3, rows: 1, wood: DARK, bare: true });
  H.win('b', HM, HE + 0.026, HE + 0.066, 0.026, { lit: true, day: STEAM.map((v) => v * 0.8), light: [255, 226, 180], rows: 1, wood: DARK, bare: true });
  for (const [k, x] of [0.150, 0.192].entries()) K.drum(x, HB - 0.026, 0, 0.056, 0.018, 0.018, 12, k ? [178, 150, 66] : [84, 120, 130]);

  // 8) THE HEADER TANKS on a timber stage over the hall, the hot-water tubes on the slope that gets the sun, and
  //    the same kit everybody has: a dish, an aerial, a camera on the corner.
  { const y = -0.105, z = 0.352;
    for (const ex of [-1, 1]) for (const ey of [-1, 1]) box(HM + ex * 0.112, y + ey * 0.040, 0.006, 0.006, HE + 0.01, z, DARK, false, 134);
    slab(HM - 0.128, HM + 0.128, y - 0.052, y + 0.052, z, z + 0.010, DECK, true, 135);
    for (const [k, ex] of [-1, 1].entries()) { const x = HM + ex * 0.064; K.drum(x, y, z + 0.010, z + 0.092, 0.047, 0.047, 14, [122, 98, 70]); K.drum(x, y, z + 0.092, z + 0.106, 0.050, 0.008, 14, [92, 76, 58]); for (const q of [0.024, 0.052, 0.080]) K.hoop(x, y, z + q, 0.0476, 14, 'rgba(40,34,30,0.85)'); }
    tube([HM, y + 0.048, z + 0.030], [HM, Y0, z + 0.030], 0.005, 6, [150, 92, 58]); }
  { const s0 = HM - 0.225, s1 = HM - 0.075, zAt = (x) => HE + HR * (1 - Math.abs(x - HM) / ((HX1 - HX0) / 2)) + 0.012;       // evacuated tubes, on the east slope
    for (let q = 0; q < 2; q++) { const y0 = -0.410 + q * 0.135; tube([s1, y0 - 0.004, zAt(s1) + 0.004], [s1, y0 + 0.114, zAt(s1) + 0.004], 0.008, 8, [150, 154, 158], 'metal', true); for (let k = 0; k < 9; k++) tube([s0, y0 + 0.003 + k * 0.0132, zAt(s0)], [s1, y0 + 0.003 + k * 0.0132, zAt(s1)], 0.0044, 6, [34, 38, 62], 'tile'); } }
  K.dish(X0 + 0.045, 0.045, EAVE + 0.02, EAVE + 0.135, 0.034, 2.2, 140);
  K.aerial(X1 - 0.050, 0.050, EAVE + 0.02, EAVE + 0.300, { bars: 2, w: 0.030, s: 141 });
  { const [ax, ay] = F(X1 - 0.050, 0.050); blinkLight(ctx, cam, ax, ay, EAVE + 0.306, '255,60,50', now, seed + 6, alpha, 1.1); }
  K.camera(X0 + 0.010, YF + 0.004, F2 + 0.186, -0.3, 0.95);

  // 9) THE STREET'S EDGE: a rail, a bike, a drift where the boards meet the ground, and the pole the line comes in on.
  K.hitch(MID + 0.170, 0.462, 0.060, 146);
  K.bike(MID - 0.150, 0.470, { col: [120, 52, 48], css: '255,110,190', s: 148 });
  K.charger(X0 - 0.055, 0.400, 150);
  { const P = K.pole(-0.455, 0.440, 0.560, { along: 'x', arm: 0.045, s: 152 });
    cable(P[2], [X0 + 0.004, YF - 0.02, EAVE - 0.012], 0.03, 6); cable(P[3], [X0 + 0.004, YF - 0.05, EAVE - 0.012], 0.036, 6); }
  flat([[X1 + 0.030, YF + 0.004, G0], [X1 + 0.030, PORCH - 0.004, G0 * 0.8], [X1 + 0.066, PORCH - 0.016, 0.001], [X1 + 0.072, YF + 0.010, 0.001]], [0.5, 0, 0.86], DUST, null, 1, 1, { fam: 'gravel' });
}

// A letter on the front wall, turned over if it's the one they hung wrong.
function B_decal(K, side, d, u0, u1, z0, z1, tex, over) { if (over) K.decal(side, d, u1, u0, z1, z0, tex); else K.decal(side, d, u0, u1, z0, z1, tex); }
