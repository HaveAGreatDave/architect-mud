// BUZZARD FIELD (the Reach): the airfield, and the easy way in (docs/proposals/reach-rebuild.md).
//
// A timber-framed hangar in corrugated tin with two big doors on a rail, a two-storey timber lean-to down its
// south side where the crew sleep, and the spotter's tower on stilts out of the lean-to's far end, with glass all
// round and the radio masts on it. The name's in orange over the doors, the approach lights run out from them in
// two rows, the sock hangs dead still, and a buzzard sits on the ridge.
//
// In tile units, never fh and h: the hangar bay is fitted to it. The doors face west: +y is the strip, and
// ⚠ +x is SOUTH, so the lean-to is on the +x side.
import { FACE_EPS, bakeSignText, blinkLight, emitSurfaceTextAt } from '../../windshield.js';
import { drawEntrance } from '../entrance.js';
import { G0, TRIM, reachKit } from './reach-kit.js';

const X0 = -0.455, X1 = 0.205, YB = -0.46, YF = 0.285, EAVE = 0.335, RISE = 0.165, MID = (X0 + X1) / 2;   // the hangar
const LX = 0.425, LB = -0.40, LF = 0.20, F2 = 0.218, LTOP = 0.392;                                         // the lean-to
const TX = 0.318, TY = -0.285, TR = 0.086, T0 = 0.605, T1 = 0.745;                                         // the tower's cabin
const DOOR = 0.215, HEAD = 0.258, SIDE = 0.156;                                                            // the big doors' half width and height, and the one you walk in by
const ORANGE = '#ff8a2e', CREAM = '#efe6d2';

export function buzzardArm(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
  const K = reachKit(ctx, cam, { seed, night, alpha, now, E, F, W3 }), { box, slab, flat, tube, wire, cable, glow, dn } = K;
  const TINW = 'ty_oc_tin', RUST = 'ty_reach_rust', DARK = 'ty_reach_merc_dk', WOOD = 'ty_reach_board', DECK = 'ty_reach_porch', IRON = 'ty_reach_iron', PAD = 'ty_reach_grey_dk';
  const CUT = [96, 74, 48], STEELC = [120, 124, 128];

  // 1) THE HANGAR: tin on a timber frame, the frame on the outside, under a rusted roof with sheets let in for light.
  const B = K.block(X0, X1, YB, YF);
  slab(X0 - 0.010, X1, YB - 0.010, YF + 0.004, 0, G0, PAD, true, 1);
  slab(X0, X1, YB, YF, G0, EAVE, TINW, false, 2);
  B.frame(G0, EAVE, [0.120], DARK, 4);
  slab(X0 - 0.008, X1 + 0.004, YB - 0.008, YF + 0.008, EAVE - 0.014, EAVE - 0.002, DARK, false, 9);
  for (let k = 0; k < 5; k++) {   // the frame's posts down the north wall, each with a raking strut to the ground
    const y = YB + 0.075 + k * 0.150;
    box(X0 - 0.006, y, 0.008, 0.009, G0, EAVE - 0.010, DARK, true, 10 + k);
    tube([X0 - 0.036, y, 0], [X0 - 0.010, y, 0.200], 0.0055, 4, CUT, 'timber');
  }
  const R = K.gable({ x0: X0, x1: X1, y0: YB, y1: YF, z: EAVE, rise: RISE, axis: 'y', pal: RUST, tin: true, over: 0.026, verge: 0.020, n: 5, end: [150, 146, 136], endTin: true, s: 20 });
  const onRoof = (y, x, up = 0.0025) => { const p = R.on(y, x); return [p[0], p[1], p[2] + up]; };
  for (const sd of [-1, 1]) for (const [y, w] of [[-0.330, 0.040], [-0.090, 0.040], [0.150, 0.040]]) {       // the clear sheets
    if (sd > 0 && y > 0.1) continue;
    flat([onRoof(y - w, MID + sd * 0.070), onRoof(y + w, MID + sd * 0.070), onRoof(y + w, MID + sd * 0.215), onRoof(y - w, MID + sd * 0.215)], R.out(sd), [150, 152, 138], [232, 196, 132], 1, 1.2);
    for (const q of [0.12, 0.165]) flat([onRoof(y - w, MID + sd * (q - 0.002), 0.004), onRoof(y + w, MID + sd * (q - 0.002), 0.004), onRoof(y + w, MID + sd * (q + 0.002), 0.004), onRoof(y - w, MID + sd * (q + 0.002), 0.004)], R.out(sd), [92, 74, 58], null, 1, 1.3);
  }
  for (const [y0, y1, a, b, c] of [[-0.440, -0.385, 0.200, 0.330, [92, 104, 112]], [0.215, 0.270, 0.050, 0.180, [140, 132, 118]], [-0.265, -0.205, 0.235, 0.335, [112, 92, 60]]])   // and the patches
    flat([onRoof(y0, MID - a), onRoof(y1, MID - a), onRoof(y1, MID - b), onRoof(y0, MID - b)], R.out(-1), c, null, 1, 1.1, { fam: 'plate' });
  // The place painted across the north slope for whoever's coming in: it's what an airfield roof is for.
  { const tex = bakeSignText('THE REACH', CREAM, 0, false, true, true, { font: 'stencil', sub: false }), up = 0.006; emitSurfaceTextAt(ctx, cam, [onRoof(-0.420, MID - 0.225, up), onRoof(0.245, MID - 0.225, up), onRoof(0.245, MID - 0.345, up), onRoof(-0.420, MID - 0.345, up)].map((p) => W3(...p)), tex, alpha * 0.8); }
  for (const y of [-0.300, 0.020]) { K.drum(MID, y, R.ridge - 0.004, R.ridge + 0.022, 0.013, 0.013, 10, [128, 118, 104]); K.drum(MID, y, R.ridge + 0.022, R.ridge + 0.038, 0.019, 0.008, 10, [104, 82, 64]); }   // two ventilators

  // 2) THE DOORS. Two leaves of tin on a timber frame, hung from a rail that runs past the opening either side,
  //    glazed along the top, with the light of the bay in the crack between them.
  { const y = YF + 0.002, t = 0.010, fy = y + t;
    B.pane('f', B.at('f', 1), MID - DOOR - 0.006, MID + DOOR + 0.006, G0, HEAD + 0.006, [26, 24, 24], [255, 206, 140], 1, 1);
    for (const sd of [-1, 1]) {
      const a = sd < 0 ? MID - DOOR : MID + 0.004, b = sd < 0 ? MID - 0.004 : MID + DOOR, D = K.block(a, b, y, fy), at = (k) => D.at('f', k);
      slab(a, b, y, fy, G0 + 0.004, HEAD, 'ty_cont_y', true, 40 + sd);
      for (const [u0, u1, z0, z1] of [[a, b, G0 + 0.004, G0 + 0.018], [a, b, 0.176, 0.188], [a, b, HEAD - 0.014, HEAD], [a, a + 0.012, G0 + 0.004, HEAD], [b - 0.012, b, G0 + 0.004, HEAD]]) D.pane('f', at(3), u0, u1, z0, z1, CUT, null, 1, 1.2, { fam: 'timber' });
      const p = [[a + 0.012, G0 + 0.018], [b - 0.012, 0.176]], q = sd < 0 ? p : [[b - 0.012, G0 + 0.018], [a + 0.012, 0.176]], w = 0.010;   // the brace across each
      flat([[q[0][0], at(2), q[0][1] + w], [q[1][0], at(2), q[1][1]], [q[1][0], at(2), q[1][1] - w], [q[0][0], at(2), q[0][1]]], [0, 1, 0], CUT, null, 1, 1.15, { fam: 'timber' });
      for (let k = 0; k < 4; k++) { const u = a + 0.016 + k * (b - a - 0.032) / 4, v = u + (b - a - 0.032) / 4 - 0.005; D.pane('f', at(3), u, v, 0.191, HEAD - 0.017, [86, 100, 108], k === 2 && sd > 0 ? [70, 62, 52] : [255, 208, 138], 1, 1.3); }
      if (frontVis) K.sign(sd < 0 ? '1' : '2', CREAM, 'f', fy + 0.003, (a + b) / 2 - 0.040, (a + b) / 2 + 0.040, 0.062, 0.142, { font: 'stencil', solid: true, a: 0.75 });
      for (const u of [a + 0.030, b - 0.030]) { box(u, fy + 0.002, 0.004, 0.003, HEAD, 0.276, IRON, true, 44); tube([u, fy - 0.002, 0.277], [u, fy + 0.006, 0.277], 0.0065, 8, STEELC, 'metal', true); }
    }
    tube([MID - DOOR * 1.48, fy - 0.001, 0.270], [MID + DOOR * 1.48, fy - 0.001, 0.270], 0.0042, 6, [92, 84, 78], 'metal', true);
    slab(MID - DOOR * 1.5, MID + DOOR * 1.5, YF, YF + 0.022, 0.281, 0.285, RUST, true, 46);                                                 // its rain hood
    glow(MID, YF + 0.05, 0.030, '255,206,140', 12, 0.18); }
  // the door people use, beside them
  drawEntrance(ctx, cam, F, W3, E, seed, night, alpha, {
    x: SIDE, y: YF, w: 0.025, z0: G0, top: 0.150, leaves: 1, frameW: 0.008, depth: 0.010, frame: [96, 74, 48],
    lobby: { day: [58, 52, 46], night: [255, 206, 140] }, lamp: '255,206,140', mat: true, step: false, frontVis });

  // 3) THE NAME, on a box over the doors, and what the plate on the gable has said since before the roof was tin.
  { const a = MID - 0.290, b = MID + 0.290, z0 = 0.288, z1 = 0.372, y1 = YF + 0.030;
    slab(a, b, YF, y1, z0, z1, DARK, true, 50);
    const N = K.block(a, b, YF, y1); N.pane('f', N.at('f', 1), a + 0.006, b - 0.006, z0 + 0.006, z1 - 0.006, [38, 30, 26], null, 1, 1.1, { fam: 'timber' });
    if (frontVis) K.sign(String(name || 'BUZZARD FIELD').toUpperCase(), ORANGE, 'f', y1 + 0.004, a + 0.004, b - 0.004, z0 - 0.010, z1 + 0.004, { font: 'condensed' });
    const e = 0.010; K.neon([[a + e, y1 + 0.004, z0 + e], [b - e, y1 + 0.004, z0 + e], [b - e, y1 + 0.004, z1 - e], [a + e, y1 + 0.004, z1 - e], [a + e, y1 + 0.004, z0 + e]], 'rgba(255,146,60,0.95)', 'rgb(255,130,40)', 1.6);
    for (const u of [-0.17, 0, 0.17]) glow(MID + u, y1 + 0.05, z0 - 0.01, '255,140,60', 10, 0.16); }
  { // a buzzard with its wings out, in whitewash, up in the peak
    const y = YF + FACE_EPS * 2, c = [206, 196, 174], z = 0.408, k = 1.35, q = (pts) => { for (const e of [1, -1]) flat(pts.map(([u, v]) => [MID + e * u * k, y, z + v * k]), [0, 1, 0], c, null, 1, 1.2); };
    q([[0, 0.010], [0.034, 0.024], [0.040, 0.008], [0, -0.012]]); q([[0.034, 0.024], [0.074, 0.012], [0.066, 0.004], [0.040, 0.008]]); q([[0.066, 0.006], [0.074, 0.012], [0.086, -0.006], [0.074, -0.002]]);
    q([[0, -0.010], [0.009, -0.004], [0.013, -0.028], [0, -0.024]]); flat([[-0.006, 0.008], [0.006, 0.008], [0.007, 0.022], [-0.004, 0.026]].map(([u, v]) => [MID + u * k, y, z + v * k]), [0, 1, 0], [168, 62, 48], null, 1, 1.3); }

  // 4) THE NORTH WALL AND THE BACK: high windows, sheets that don't match, and a man-door out to the drums.
  for (const u of [YB + 0.150, YB + 0.300, YB + 0.450, YB + 0.600]) B.win('w', u, 0.236, 0.292, 0.042, { lit: true, day: [96, 108, 112], light: [240, 200, 134], cols: 4, rows: 2, wood: DARK, bare: true });
  for (const [u0, u1, z0, z1, c] of [[-0.225, -0.170, 0.126, 0.215, [118, 78, 54]], [0.070, 0.135, 0.024, 0.114, [104, 112, 108]], [-0.380, -0.325, 0.024, 0.114, [96, 92, 90]]]) B.pane('w', B.at('w', 1), u0, u1, z0, z1, c, null, 1, 1.1, { fam: 'plate' });
  B.pane('b', B.at('b', 1), MID + 0.080, MID + 0.190, 0.126, 0.225, [118, 78, 54], null, 1, 1.1, { fam: 'plate' });
  B.pane('b', B.at('b', 1), MID - 0.270, MID - 0.200, G0, 0.114, [104, 112, 108], null, 1, 1.1, { fam: 'plate' });
  B.door('b', MID - 0.090, 0.028, G0, 0.150);
  for (const u of [MID - 0.180, MID + 0.030]) B.win('b', u, 0.236, 0.292, 0.050, { lit: true, day: [96, 108, 112], light: [240, 200, 134], cols: 4, rows: 2, wood: DARK, bare: true });
  B.drift('f', X0 + 0.004, MID - DOOR - 0.012, 0.026, 3); B.drift('w', -0.05, YF, 0.030, 4);

  // 5) THE LEAN-TO, two storeys of board against the south wall: stores below, the crew's loft above, and the
  //    stair up the outside to it. The board by the front says the field's two rules.
  const L = K.block(X1, LX, LB, LF);
  slab(X1, LX + 0.008, LB - 0.008, LF + 0.008, 0, G0, PAD, true, 60);
  slab(X1, LX, LB, LF, G0, LTOP, WOOD, false, 61);
  L.frame(G0, LTOP, [F2], DARK, 62);
  slab(X1, X1 + 0.012, LB, LF, LTOP, 0.436, WOOD, true, 68);
  K.lean({ x0: X1 - 0.010, x1: LX + 0.026, y0: LB - 0.018, y1: LF + 0.020, zHi: 0.446, zLo: LTOP - 0.006, to: 'e', pal: RUST, s: 70, n: 3 });
  for (const [side, d] of [['f', LF], ['b', LB]]) { const o = side === 'f' ? 1 : -1; flat([[X1, d, LTOP - 0.002], [LX, d, LTOP - 0.002], [LX, d, LTOP + 0.001], [X1, d, 0.440]], [0, o, 0], [104, 86, 64], null, 1, 1, { fam: 'timber' }); }
  L.win('f', 0.318, F2 + 0.056, F2 + 0.142, 0.046, { glass: 1, lit: true, spill: true, shutters: [120, 62, 44], wood: DARK });
  for (const [k, u] of [0.085, -0.045].entries()) L.win('e', u, F2 + 0.056, F2 + 0.142, 0.036, { glass: 1, wood: DARK, ac: k === 1 });
  for (const u of [-0.330, -0.235]) L.win('e', u, F2 + 0.056, F2 + 0.142, 0.030, { glass: 1, wood: DARK });
  L.win('b', 0.318, F2 + 0.056, F2 + 0.142, 0.040, { glass: 1, wood: DARK });
  L.win('e', -0.300, G0 + 0.066, 0.158, 0.036, { glass: 5, wood: DARK, lit: false });
  { const z0 = 0.088, z1 = 0.176, a = 0.232, b = 0.404; slab(a, b, LF, LF + 0.008, z0, z1, DECK, true, 74); { const Q = K.block(a, b, LF, LF + 0.008); Q.pane('f', Q.at('f', 1), a + 0.004, b - 0.004, z0 + 0.004, z1 - 0.004, [196, 180, 144], null, 1, 1.1, { fam: 'timber' }); }
    if (frontVis) { K.sign('NO MANIFESTS', '#231d1a', 'f', LF + 0.011, a + 0.006, b - 0.006, 0.132, 0.174, { font: 'condensed', solid: true }); K.sign('NO QUESTIONS', '#7d1f18', 'f', LF + 0.011, a + 0.006, b - 0.006, 0.092, 0.134, { font: 'condensed', solid: true }); }
    for (const u of [0.275, 0.360]) L.goose('f', u, 0.200, 0.034); }
  { const x = LX + 0.028, w = 0.022; K.flight([x, 0.170, 0], [x, -0.105, F2], w, { n: 11, p: DECK, s: 76, rails: [1] });
    slab(LX, x + w, -0.185, -0.105, F2 - 0.010, F2, DECK, true, 88); for (const y of [-0.178, -0.112]) K.post(x + w - 0.006, y, 0, F2 - 0.010, DARK, 0.006, 89);
    K.rail([x + w - 0.003, -0.183, 0], [x + w - 0.003, -0.107, 0], F2, { n: 6, p: DARK, s: 90 }); L.door('e', -0.145, 0.026, F2, F2 + 0.130); }

  // 6) THE SPOTTER'S TOWER. Four timber legs through the loft's roof, braced both ways, a deck with a rail, and a
  //    cabin that's window all the way round with the lamp on. A ladder down to the roof.
  { const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]], r = 0.074;
    for (const [k, [a, b]] of legs.entries()) box(TX + a * r, TY + b * r, 0.009, 0.009, 0.380, T0 - 0.010, DARK, false, 100 + k);
    for (let k = 0; k < 4; k++) { const [a, b] = legs[k], [c, d] = legs[(k + 1) % 4]; for (const [p, q] of [[[a, b], [c, d]], [[c, d], [a, b]]]) tube([TX + p[0] * r, TY + p[1] * r, 0.448], [TX + q[0] * r, TY + q[1] * r, T0 - 0.016], 0.0040, 4, CUT, 'timber'); }
    slab(TX - 0.120, TX + 0.120, TY - 0.120, TY + 0.120, T0 - 0.012, T0, DECK, true, 104);
    for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) K.rail([TX + a[0] * 0.116, TY + a[1] * 0.116, 0], [TX + b[0] * 0.116, TY + b[1] * 0.116, 0], T0, { h: 0.052, n: 9, p: DARK, s: 106 });
    const C = K.block(TX - TR, TX + TR, TY - TR, TY + TR);
    slab(TX - TR, TX + TR, TY - TR, TY + TR, T0, T1, WOOD, false, 110); C.frame(T0, T1, [], DARK, 111);
    for (const sd of ['f', 'b', 'w', 'e']) C.win(sd, sd === 'f' || sd === 'b' ? TX : TY, T0 + 0.060, T1 - 0.018, TR - 0.016, { lit: true, day: [92, 116, 120], light: [255, 214, 150], cols: 3, rows: 1, wood: DARK, bare: true });
    for (const sd of ['f', 'e']) { const g = C.off(sd, sd === 'f' ? TX : TY, 0.03, 0.700); glow(g[0], g[1], g[2], '255,206,140', 8, 0.36); }
    const RT = K.gable({ x0: TX - TR, x1: TX + TR, y0: TY - TR, y1: TY + TR, z: T1, rise: 0.046, axis: 'y', pal: RUST, tin: true, over: 0.026, verge: 0.026, n: 1, end: [104, 86, 64], endTin: false, s: 116 });
    { const lx = TX - 0.128, a = [lx, TY + 0.060, 0.430], b = [lx, TY + 0.060, T0 + 0.040]; for (const o of [-0.012, 0.012]) tube([lx, a[1] + o, a[2]], [lx, a[1] + o, b[2]], 0.0024, 4, STEELC); for (let k = 0; k < 9; k++) tube([lx, a[1] - 0.012, 0.444 + k * 0.021], [lx, a[1] + 0.012, 0.444 + k * 0.021], 0.0016, 4, STEELC); }
    // the masts: a dish, a bar radar on its pedestal, three whips and a yagi, and the red lamp on the tallest
    const top = RT.ridge;
    K.dish(TX - 0.048, TY - 0.045, T1 + 0.018, top + 0.050, 0.036, 2.0, 120);
    K.drum(TX + 0.004, TY + 0.030, top - 0.006, top + 0.034, 0.010, 0.008, 8, [150, 152, 154]);
    { const z = top + 0.044, y = TY + 0.030, n = 6, p = (k, hgt, o) => { const u = -1 + 2 * k / n; return [TX + 0.004 + u * 0.062, y + 0.016 * (1 - u * u) + o, z + hgt]; };
      for (let k = 0; k < n; k++) for (const e of [1, -1]) flat([p(k, 0.014, e * 0.001), p(k + 1, 0.014, e * 0.001), p(k + 1, -0.012, e * 0.001), p(k, -0.012, e * 0.001)], [0, e, 0], e > 0 ? [176, 178, 180] : [206, 120, 52], null, 1, 1, { fam: 'metal' });
      tube([TX + 0.004, y - 0.002, z], [TX + 0.004, y + 0.018, z], 0.0026, 5, STEELC); }
    K.aerial(TX + 0.060, TY - 0.050, T1 + 0.010, 0.985, { bars: 3, w: 0.028, s: 122, guys: [[TX - 0.110, TY + 0.110, T0 + 0.05], [TX + 0.110, TY + 0.110, T0 + 0.05]] });
    for (const [x, y, z] of [[TX - 0.070, TY + 0.070, 0.900], [TX + 0.072, TY + 0.066, 0.930], [TX + 0.030, TY - 0.074, 0.880]]) tube([x, y, T1 - 0.004], [x, y, z], 0.0018, 4, [60, 62, 66]);
    { const [bx, by] = F(TX + 0.060, TY - 0.050); blinkLight(ctx, cam, bx, by, 0.992, '255,60,50', now, seed + 6, alpha, 1.3); }
    tube([TX - 0.050, TY + 0.124, T0 + 0.040], [TX - 0.050, TY + 0.150, T0 + 0.032], 0.009, 8, [60, 62, 64], 'pump', true, 0.014);                       // the floodlight, and the horn that calls them in
    flat(Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.2832; return [TX - 0.050 + Math.cos(a) * 0.012, TY + 0.1510, T0 + 0.032 + Math.sin(a) * 0.012]; }), [0, 1, 0], [214, 210, 190], [255, 244, 214], 1, 1.3); glow(TX - 0.050, TY + 0.180, T0 + 0.026, '255,240,206', 7, 0.5, { air: true });
    tube([TX + 0.060, TY + 0.122, T0 + 0.036], [TX + 0.060, TY + 0.146, T0 + 0.036], 0.004, 8, [150, 152, 148], 'pump', true, 0.015); }

  // 7) THE APRON. Two rows of approach lamps out from the doors, red and amber turn about; a lead-in line worn
  //    nearly off; the sock; the pump and its drums; what came off the last three things that landed.
  for (const x of [X0 + 0.030, 0.215]) for (const [k, y] of [0.325, 0.380, 0.435, 0.488].entries()) {
    const red = k % 2, c = red ? [170, 40, 34] : [196, 128, 40], l = red ? [255, 70, 56] : [255, 184, 70];
    K.drum(x, y, 0, 0.034, 0.005, 0.004, 6, [70, 68, 66]); K.drum(x, y, 0.034, 0.046, 0.0062, 0.0050, 8, c, c);
    flat(Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.2832; return [x + Math.cos(a) * 0.0052, y + Math.sin(a) * 0.0052, 0.0466]; }), [0, 0, 1], c, l, 1, 1.2);
    glow(x, y, 0.050, l.join(','), 5, 0.62, { air: true });
  }
  for (let k = 0; k < 4; k++) flat([[MID - 0.005, 0.318 + k * 0.047, 0.0022], [MID + 0.005, 0.318 + k * 0.047, 0.0022], [MID + 0.005, 0.346 + k * 0.047, 0.0022], [MID - 0.005, 0.346 + k * 0.047, 0.0022]], [0, 0, 1], [190, 158, 78], null, 0.5, 1);
  for (const [x, y, r] of [[MID + 0.055, 0.362, 0.026], [MID - 0.100, 0.415, 0.018], [0.318, 0.330, 0.022]]) flat(Array.from({ length: 9 }, (_, i) => { const a = i / 9 * 6.2832, q = r * (0.75 + 0.4 * K.roll(300 + i + x * 40)); return [x + Math.cos(a) * q, y + Math.sin(a) * q * 0.8, 0.0024]; }), [0, 0, 1], [44, 38, 34], null, 0.6, 1);
  { // the sock: the hoop at the top of its pole, and the cloth straight down from it
    const x = X0 + 0.012, y = 0.462, z = 0.430; box(x, y, 0.0045, 0.0045, 0, z + 0.012, 'ty_reach_grey', true, 130); tube([x, y, z], [x + 0.018, y, z + 0.004], 0.0016, 4, STEELC);
    let p = [x + 0.020, y, z + 0.004], r = 0.0155; const cs = [[214, 96, 40], [222, 214, 196], [208, 92, 40], [214, 206, 188], [196, 86, 38]];
    for (const [k, c] of cs.entries()) { const q = [p[0] + (k ? 0.0012 : 0.004), p[1] + 0.0008 * k, p[2] - 0.026], r1 = r * 0.84; tube(p, q, r, 8, c, 'cloth', false, r1); p = q; r = r1; } }
  { // the pump, its hose, and the drums it's really run off
    const x = 0.262, y = 0.300; slab(x - 0.020, x + 0.020, y - 0.014, y + 0.014, 0, 0.092, 'ty_reach_paint', true, 134); const P = K.block(x - 0.020, x + 0.020, y - 0.014, y + 0.014);
    P.pane('f', P.at('f', 1), x - 0.015, x + 0.015, 0.058, 0.084, [44, 92, 104], [96, 226, 255], 1, 1.3); P.pane('f', P.at('f', 1), x - 0.015, x + 0.015, 0.046, 0.053, [206, 190, 150], null, 1, 1.3); glow(x, y + 0.03, 0.072, '96,226,255', 5, 0.34);
    let a = [x + 0.021, y, 0.066]; for (const b of [[x + 0.034, y + 0.006, 0.040], [x + 0.044, y + 0.012, 0.008], [x + 0.064, y + 0.020, 0.004], [x + 0.060, y + 0.040, 0.004], [x + 0.034, y + 0.044, 0.004]]) { tube(a, b, 0.0026, 5, [34, 32, 32], 'rubber'); a = b; }
    for (const [i, [bx, by]] of [[0.396, 0.262], [0.352, 0.250], [0.400, 0.310]].entries()) { K.drum(bx, by, 0, 0.056, 0.0195, 0.0195, 12, [[150, 62, 42], [64, 92, 108], [168, 132, 58]][i]); for (const q of [0.018, 0.038]) K.hoop(bx, by, q, 0.0200, 12, 'rgba(36,32,30,0.8)'); } }
  { // salvage: a turbine on a dolly, a propeller stood against the wall, crates under a tarp
    const x = 0.345, y = 0.420, z = 0.038; for (const e of [-1, 1]) box(x + e * 0.030, y, 0.005, 0.018, 0.006, z - 0.012, IRON, true, 138); slab(x - 0.046, x + 0.046, y - 0.020, y + 0.020, 0.004, 0.009, IRON, true, 139);
    tube([x - 0.052, y, z], [x - 0.018, y, z], 0.021, 12, [168, 170, 172], 'metal', true, 0.023); tube([x - 0.018, y, z], [x + 0.034, y, z], 0.018, 12, [122, 104, 86], 'metal', false, 0.014); tube([x + 0.034, y, z], [x + 0.056, y, z], 0.013, 12, [84, 66, 56], 'metal', true, 0.009);
    for (let k = 0; k < 9; k++) { const a = k / 9 * 6.2832; flat([[x - 0.0530, y + Math.cos(a) * 0.004, z + Math.sin(a) * 0.004], [x - 0.0530, y + Math.cos(a - 0.22) * 0.019, z + Math.sin(a - 0.22) * 0.019], [x - 0.0530, y + Math.cos(a + 0.12) * 0.019, z + Math.sin(a + 0.12) * 0.019]], [-1, 0, 0], [70, 72, 76], null, 1, 1.3); }
    for (const [sx, sy] of [[-1, 1], [1, -1]]) flat([[0.222 + sx * 0.002, LF + 0.014, 0.060 + sy * 0.004], [0.222 + sx * 0.012, LF + 0.012, 0.060 + sy * 0.030], [0.222 + sx * 0.007, LF + 0.011, 0.060 + sy * 0.056], [0.222 - sx * 0.003, LF + 0.011, 0.060 + sy * 0.050]], [0, 1, 0], [136, 98, 58], null, 1, 1.3, { fam: 'timber' });
    slab(-0.330, -0.262, 0.330, 0.376, 0, 0.040, WOOD, true, 140); slab(-0.334, -0.292, 0.326, 0.380, 0.040, 0.066, 'ty_reach_awning', true, 141); K.crate(-0.274, 0.352, 0.040, 0.013, 142); }
  K.camera(X1 - 0.012, YF + 0.004, 0.240, -0.4, 0.9);
  { // a buzzard on the ridge, watching who lands
    const y = YF - 0.055, z = R.ridge + 0.004, c = [32, 28, 30]; tube([MID, y - 0.006, z + 0.004], [MID, y + 0.006, z + 0.034], 0.007, 8, c, 'cloth', true, 0.0125); tube([MID, y - 0.004, z + 0.012], [MID, y - 0.024, z - 0.002], 0.008, 5, c, 'cloth', true, 0.003);
    tube([MID, y + 0.006, z + 0.033], [MID, y + 0.014, z + 0.037], 0.0070, 6, [70, 58, 54], 'cloth', true, 0.0045); tube([MID, y + 0.013, z + 0.036], [MID, y + 0.021, z + 0.036], 0.0046, 6, [150, 66, 56], 'cloth', true, 0.0036); tube([MID, y + 0.021, z + 0.036], [MID, y + 0.028, z + 0.031], 0.0022, 4, [196, 176, 132], 'metal', true, 0.0006); }
  cable([X1 + 0.006, LF - 0.03, 0.430], [TX - 0.074, TY + 0.074, 0.560], 0.02, 5, 1.1);
}
