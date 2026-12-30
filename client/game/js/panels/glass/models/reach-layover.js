// THE LAYOVER (the Reach): the motel at the east end of Main Street, and the last lit window before the range.
//
// A three-storey office tower on the street in sun-bleached turquoise board, with MOTEL in box letters on its
// roof and VACANCY under that with the C dead; behind it a two-storey row of cabins in bare grey board under a
// rust-tin roof, every door on an outside walk, the upper walk reached by a timber stair up the front of it.
// The angle between them is the court: a stock tank for a pool, loungers, a gate, bulbs strung overhead, and the
// roadside pylon at the corner with the name on it and an arrow over the top. Rebuilt 2026-12-29 (David's note
// 117); it was a flat canopy on piers until then.
//
// In tile units, never fh and h: the lobby, Amos's Room, the court, the gallery and the five cabins are fitted
// to it (scripts/content/layover-rooms.mjs reads LAYOVER). +y is Main Street, -x the Coyote's Rest, +x the range.
// Built from the Reach's kit (reach-kit.js); no face exists by night only.
import '../reach-layover-neon.js';   // registers the motel's signs with the neon kit
import {
  DETAIL_LIFT, FACE_EPS, SHAPE_SINK, bakeNeonArt, blinkLight, draw3DBoxAt, emitSurfaceTextAt, faceAway, massDropped,
} from '../../windshield.js';
import { drawEntrance } from '../entrance.js';
import { G0, TINC, TRIM, reachKit } from './reach-kit.js';
import { LAYOVER } from '../../../../../shared/layover-plan.js';

// The plan is client/shared/layover-plan.js, which the rooms are fitted to as well.
const { T, W, F2, F3, EAVE, WALK, DOOR, SIDE, BAY, CABIN, STAIR } = LAYOVER;
const TM = (T.x0 + T.x1) / 2, PORCH = 0.405;
const TEAL = 'ty_reach_turq', WALL = 'ty_reach_motel', DARK = 'ty_reach_saloon_dk', DECK = 'ty_reach_porch', RUST = 'ty_reach_rust', PAD = 'ty_reach_grey_dk', IRON = 'ty_reach_iron';
const BULB = [206, 194, 160], BULB_ON = [255, 232, 176], AMBER = '255,176,72', CYAN = '70,220,255', MAGENTA = '255,80,190';
// The pylon's own frame: where it stands, the way its board faces (`N`, west and a little toward the street, so
// it's read by anybody coming along Main Street from either end), and along the board toward the street (`A`).
const PY = { x: 0.418, y: 0.352, N: [-0.866, 0.5], A: [0.5, 0.866] };

export function layoverArm(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
  const K = reachKit(ctx, cam, { seed, night, alpha, now, E, F, W3 }), { box, slab, flat, tube, wire, cable, glow, drum, dn } = K;
  // A neon picture on a wall of the building (`side` f b w e), `asp` its quad's width over its height.
  const art = (id, side, d, u0, u1, z0, z1, dead = '') => { if (!SHAPE_SINK && K.sees(side, d)) K.decal(side, d, u0, u1, z0, z1, bakeNeonArt(id, dn ? 1 : 0, dead, (u1 - u0) / (z1 - z0))); };
  const bulb = (x, y, z, r = 0.0042) => tube([x, y, z - r], [x, y, z + r], r, 4, dn ? [255, 232, 176] : BULB, 'pump');
  // A string of bulbs hung between two points, its lights pooled into a few glows.
  const festoon = (a, b, sag, n) => {
    cable(a, b, sag, 7, 1.1);
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n, p = [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * u); p[2] -= Math.sin(u * Math.PI) * sag + 0.008;
      const e = 0.0026, q = (s, t) => [p[0] + s * e, p[1] + t * e];
      for (const [c, d, out] of [[[-1, 1], [1, 1], [0, 1, 0]], [[1, -1], [-1, -1], [0, -1, 0]], [[-1, -1], [-1, 1], [-1, 0, 0]], [[1, 1], [1, -1], [1, 0, 0]]]) {
        const [c0, c1] = [q(...c), q(...d)]; flat([[...c0, p[2] + 0.004], [...c1, p[2] + 0.004], [...c1, p[2] - 0.004], [...c0, p[2] - 0.004]], out, BULB, BULB_ON);
      }
      if (k % 2 === 0) glow(p[0], p[1], p[2], '255,206,130', 4, 0.42);
    }
  };

  // ── 1) THE CABIN WING: two storeys of bare board on a stone footing, under a pitched rust-tin roof ──
  const C = K.block(W.x0, W.x1, W.y0, W.y1), WE = F3;
  slab(W.x0 - 0.01, W.x1 + 0.01, W.y0 - 0.01, W.y1, 0, G0, PAD, true, 1);
  slab(W.x0, W.x1, W.y0, W.y1, G0, WE, WALL, false, 2);
  C.frame(G0, WE, [F2], DARK, 3);
  for (const [k, x] of [T.x1 + 0.19, T.x1 + 0.38].entries()) box(x, W.y1 + 0.004, 0.006, 0.006, G0, WE - 0.01, DARK, false, 9 + k);   // the post between two cabins
  const roof = K.gable({ x0: W.x0, x1: W.x1, y0: W.y0, y1: W.y1, z: WE, rise: 0.115, axis: 'x', pal: RUST, tin: true, over: 0.02, verge: 0.02, n: 5, end: TINC, s: 12 });
  { // four panels down the street slope at the range end, and a stovepipe
    const lo = roof.on(0, W.y1 - 0.004), hi = roof.on(0, (W.y0 + W.y1) / 2 + 0.018);
    for (let i = 0; i < 4; i++) K.panel(0.085 + i * 0.082, 0.076, lo[1], hi[1], lo[2] + 0.010, hi[2] + 0.010);
    box(-0.02, -0.335, 0.009, 0.009, WE + 0.05, WE + 0.17, IRON, true, 20); drum(-0.02, -0.335, WE + 0.17, WE + 0.186, 0.016, 0.004, 8, [70, 66, 62]);
  }

  // ── 2) THE WALK AND THE GALLERY: a deck past every door on both floors, posts, a rail and a tin lean-to over it ──
  // The stair climbs inside the front edge, up through a well in the gallery's deck, so it's in plain view from the street.
  const FY = WALK - 0.002, SY = STAIR.y - STAIR.w - 0.004;   // the rail's line, and the well's inner edge
  slab(T.x1, W.x1 + 0.01, W.y1, WALK, 0, G0, DECK, true, 21);
  slab(T.x1, W.x1, W.y1, SY, F2 - 0.012, F2, DECK, true, 22);
  slab(T.x1, STAIR.well, SY, WALK, F2 - 0.012, F2, DECK, true, 23); slab(STAIR.x1, W.x1, SY, WALK, F2 - 0.012, F2, DECK, true, 24);
  slab(T.x1, W.x1, FY - 0.003, FY + 0.003, F2 - 0.026, F2 + 0.001, DARK, true, 25);      // the fascia, carried across the well as a beam
  for (const [k, x] of [T.x1 + 0.012, 0.06, 0.25, W.x1 - 0.006].entries()) K.post(x, FY, 0, 0.366, DARK, 0.0085, 26 + k);
  K.lean({ x0: T.x1, x1: W.x1 + 0.02, y0: W.y1, y1: WALK + 0.026, zHi: 0.399, zLo: 0.364, to: 'f', pal: RUST, n: 4, s: 34 });
  K.rail([T.x1 + 0.012, FY], [W.x1 - 0.004, FY], F2, { n: 34, s: 41 });
  K.rail([W.x1 - 0.004, W.y1 + 0.004], [W.x1 - 0.004, FY], F2, { n: 12, s: 45 });
  K.rail([STAIR.well, SY - 0.003], [STAIR.x1 - 0.012, SY - 0.003], F2, { n: 10, s: 43 }); K.rail([STAIR.well - 0.002, SY], [STAIR.well - 0.002, FY], F2, { n: 3, s: 44 });
  K.flight([STAIR.x0, STAIR.y, G0], [STAIR.x1, STAIR.y, F2], STAIR.w, { n: 17, rails: [1, -1], s: 47 });
  // Downstairs there's a low rail between the posts, and a chain across the way out to the pool.
  K.rail([0.06, FY], [W.x1 - 0.006, FY], G0, { h: 0.046, n: 22, s: 65 });
  cable([T.x1 + 0.020, FY, G0 + 0.046], [0.052, FY, G0 + 0.046], 0.012, 6, 1.6, 'rgba(120,118,112,0.95)');
  slab(-0.066, -0.006, FY - 0.0015, FY + 0.0015, G0 + 0.008, G0 + 0.032, 'ty_reach_board', true, 67);
  K.sign('POOL SHUT', 'rgb(222,206,172)', 'f', FY + 0.0022, -0.063, -0.009, G0 + 0.012, G0 + 0.029, { solid: true });
  slab(-0.105, 0.035, WALK, WALK + 0.022, 0, G0 * 0.5, DECK, true, 62);

  // ── 3) THE CABINS: a painted door, a window in magenta tube, a number that's only lit if somebody has the room ──
  const cabin = (n, bay, z, col, taken, ac) => {
    const d = bay + CABIN.door, w = bay + CABIN.win;
    C.door('f', d, 0.023, z, z + 0.124, { col, lamp: false });
    C.win('f', w, z + 0.052, z + 0.128, CABIN.winHalf, { lit: taken, neon: true, ac, glass: 1, rows: 2, spill: true });
    K.sign(String(n), '#38e4ff', 'f', C.at('f', 4), d - 0.013, d + 0.013, z + 0.134, z + 0.164, { font: 'condensed', solid: !taken });
    if (taken) glow(d, W.y1 + 0.03, z + 0.15, CYAN, 4, 0.34);
    slab(d - 0.024, d + 0.024, W.y1 + 0.006, W.y1 + 0.032, z, z + 0.0022, 'ty_reach_grey_dk', true, 64 + n);   // the mat
    C.lamp('f', bay - 0.005, z + 0.150, '255,200,130', 6, 0.42);
  };
  cabin(1, BAY[0], G0, [150, 54, 44], true, false);
  cabin(2, BAY[1], G0, [58, 116, 112], false, true);
  cabin(3, BAY[0], F2, [196, 148, 58], true, true);
  cabin(4, BAY[1], F2, [150, 54, 44], false, false);
  cabin(5, BAY[2], F2, [58, 116, 112], false, true);
  const chair = (x, y, z, col) => {   // a pressed-tin motel chair, facing the court
    box(x, y, 0.012, 0.011, z + 0.022, z + 0.026, 'ty_reach_grey', true, 72);
    for (const e of [1, -1]) flat([[x - 0.013, y - 0.013 - e * 0.0006, z + 0.056], [x + 0.013, y - 0.013 - e * 0.0006, z + 0.056], [x + 0.012, y - 0.010, z + 0.026], [x - 0.012, y - 0.010, z + 0.026]], [0, e, 0.2 * e], col, null);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) tube([x + a * 0.010, y + b * 0.009, z], [x + a * 0.010, y + b * 0.009, z + 0.022], 0.0014, 4, [160, 160, 158]);
  };
  chair(-0.005, W.y1 + 0.052, G0, [176, 66, 74]); chair(0.185, W.y1 + 0.052, G0, [92, 146, 140]); chair(0.0, W.y1 + 0.052, F2, [206, 162, 74]); chair(0.375, W.y1 + 0.052, F2, [92, 146, 140]);
  for (const [x, c] of [[0.215, [214, 206, 188]], [0.128, [198, 92, 120]]]) for (const e of [1, -1]) flat([[x - 0.016, FY + e * 0.0062, F2 + 0.088], [x + 0.016, FY + e * 0.0062, F2 + 0.088], [x + 0.016, FY + e * 0.0062, F2 + 0.034], [x - 0.016, FY + e * 0.0062, F2 + 0.034]], [0, e, 0], c, null);   // towels on the rail

  // The bay under the stair head: ice, a drinks machine, and the linen door.
  { const y = W.y1, x = BAY[2];
    C.pane('f', C.at('f', 1), x - 0.085, x + 0.085, G0, 0.186, [52, 46, 42], [66, 58, 50], 1, 1.1);
    box(x - 0.048, y + 0.019, 0.027, 0.018, G0, G0 + 0.082, 'ty_reach_skin', true, 73);
    C.pane('f', y + 0.0372, x - 0.069, x - 0.027, G0 + 0.046, G0 + 0.074, [120, 132, 138], [150, 226, 246], 1, 1.4);
    // flat to the wall: from the walk's own room the wall stands in front of it, and the room hangs its own sign
    box(x - 0.048, y + 0.003, 0.034, 0.0025, 0.128, 0.168, IRON, true, 74);
    art('reach.layover.ice', 'f', y + 0.0060, x - 0.080, x - 0.016, 0.130, 0.166);
    glow(x - 0.048, y + 0.05, 0.13, CYAN, 9, 0.5);
    box(x + 0.012, y + 0.017, 0.022, 0.016, G0, G0 + 0.108, 'ty_reach_iron', true, 75);
    C.pane('f', y + 0.0336, x - 0.006, x + 0.020, G0 + 0.028, G0 + 0.100, [92, 60, 84], [236, 96, 176], 1, 1.4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) C.pane('f', y + 0.0342, x - 0.004 + c * 0.0082, x + 0.0005 + c * 0.0082, G0 + 0.034 + r * 0.016, G0 + 0.045 + r * 0.016, [[176, 66, 60], [206, 162, 74], [92, 146, 170]][(r + c) % 3], [[255, 130, 110], [255, 214, 130], [140, 220, 255]][(r + c) % 3], 1, 1.6);
    glow(x + 0.012, y + 0.05, 0.08, MAGENTA, 6, 0.4);
    C.door('f', x + 0.062, 0.018, G0, G0 + 0.120, { col: [92, 76, 58], lamp: false });
  }

  // ── 4) THE OFFICE TOWER: three storeys in turquoise board gone chalky, dark timber frame, a stepped false front ──
  const O = K.block(T.x0, T.x1, T.y0, T.y1);
  slab(T.x0 - 0.01, T.x1 + 0.01, T.y0, T.y1 + 0.01, 0, G0, PAD, true, 80);
  slab(T.x0, T.x1, T.y0, T.y1, G0, EAVE, TEAL, false, 81);
  slab(T.x0, T.x1, T.y0, T.y1, EAVE, EAVE + 0.006, 'ty_reach_hangar', true, 82);
  O.frame(G0, EAVE, [F2, F3], DARK, 83);
  for (const [k, [x0, x1, y0, y1]] of [[T.x0, T.x0 + 0.014, T.y0, T.y1], [T.x1 - 0.014, T.x1, T.y0, T.y1], [T.x0, T.x1, T.y0, T.y0 + 0.014]].entries()) slab(x0, x1, y0, y1, EAVE, EAVE + 0.036, TEAL, true, 92 + k);   // the parapet
  for (const [k, [hx, top]] of [[0.155, EAVE + 0.050], [0.085, EAVE + 0.082]].entries()) {   // the false front, one step
    box(TM, T.y1 + 0.006, hx, 0.008, EAVE - 0.01, top, TEAL, true, 96 + k); box(TM, T.y1 + 0.010, hx + 0.010, 0.014, top, top + 0.012, DARK, true, 98 + k);
  }
  box(TM, T.y1 + 0.016, 0.158, 0.012, EAVE + 0.004, EAVE + 0.013, DARK, true, 100);
  for (let k = 0; k < 7; k++) box(TM - 0.135 + k * 0.045, T.y1 + 0.020, 0.006, 0.008, EAVE - 0.022, EAVE + 0.004, DARK, true, 101 + k);

  // The street door in the middle, a big window either side: a key turning on a holo screen in one of them.
  drawEntrance(ctx, cam, F, W3, E, seed, night, alpha, {
    x: DOOR, y: T.y1, w: 0.034, z0: G0, top: 0.162, leaves: 1, frameW: 0.008, depth: 0.010, frame: TRIM,
    lobby: { day: [70, 56, 42], night: [255, 200, 126] }, lamp: '255,200,130', step: false, frontVis });
  for (const s of [-1, 1]) O.win('f', DOOR + s * 0.093, G0 + 0.040, 0.162, 0.036, { lit: true, spill: true, glass: 2, cols: 2, rows: 1 });
  art('reach.layover.key', 'f', T.y1 + 0.012, DOOR + 0.070, DOOR + 0.116, 0.070, 0.156);
  // The porch: a deck and two steps, four posts, the gallery over it with OFFICE bolted to its rail.
  slab(T.x0 - 0.014, T.x1 + 0.014, T.y1, PORCH, 0, G0, DECK, true, 110);
  box(DOOR, PORCH + 0.014, 0.060, 0.014, 0, G0 * 0.66, DECK, true, 111); box(DOOR, PORCH + 0.040, 0.060, 0.012, 0, G0 * 0.33, DECK, true, 112);
  slab(T.x0 - 0.014, T.x1 + 0.014, T.y1, PORCH, F2 - 0.012, F2, DECK, true, 113);
  slab(T.x0 - 0.014, T.x1 + 0.014, PORCH - 0.004, PORCH + 0.002, F2 - 0.036, F2, DARK, true, 114);
  for (const [k, x] of [T.x0 - 0.004, DOOR - 0.058, DOOR + 0.058, T.x1 + 0.004].entries()) K.post(x, PORCH - 0.012, G0, F3 - 0.036, DARK, 0.0085, 115 + k);
  K.rail([T.x0 - 0.004, PORCH - 0.012], [T.x1 + 0.004, PORCH - 0.012], F2, { n: 18, s: 119 });
  for (const x of [T.x0 - 0.010, T.x1 + 0.010]) K.rail([x, T.y1 + 0.004], [x, PORCH - 0.014], F2, { n: 6, s: 121 });
  K.lean({ x0: T.x0 - 0.024, x1: T.x1 + 0.024, y0: T.y1, y1: PORCH + 0.016, zHi: F3 - 0.008, zLo: F3 - 0.034, to: 'f', pal: RUST, n: 2, s: 123 });
  for (let k = 0; k < 11; k++) {   // bulbs along the fascia, a marquee's worth, and a couple that have gone
    const x = T.x0 + 0.002 + k * (T.x1 - T.x0 - 0.004) / 10, out = k === 3 || k === 8;
    flat([[x - 0.004, PORCH + 0.003, F2 - 0.012], [x + 0.004, PORCH + 0.003, F2 - 0.012], [x + 0.004, PORCH + 0.003, F2 - 0.024], [x - 0.004, PORCH + 0.003, F2 - 0.024]], [0, 1, 0], BULB, out ? [70, 62, 50] : BULB_ON, 1, 1.3);
    if (!out && k % 2 === 0) glow(x, PORCH + 0.012, F2 - 0.018, '255,200,120', 5, 0.4);
  }
  box(DOOR, PORCH + 0.004, 0.066, 0.006, F2 + 0.018, F2 + 0.080, IRON, true, 126);
  art('reach.layover.office', 'f', PORCH + 0.0105, DOOR - 0.064, DOOR + 0.064, F2 + 0.020, F2 + 0.078);
  glow(DOOR, PORCH + 0.04, F2 + 0.05, '255,180,80', 10, 0.42);
  K.lantern(DOOR, (T.y1 + PORCH) / 2, F2 - 0.012);
  K.bench(T.x0 + 0.052, T.y1 + 0.026, G0, 0.034, 127); K.barrel(T.x1 - 0.022, T.y1 + 0.036, G0);
  // Upstairs on the street, and the sides.
  for (const s of [-1, 1]) O.win('f', TM + s * 0.075, F2 + 0.012, F2 + 0.150, 0.036, { spill: true, glass: 1, rows: 3 });
  for (const [k, u] of [TM - 0.094, TM, TM + 0.094].entries()) O.win('f', u, F3 + 0.052, F3 + 0.140, 0.027, { shutters: k !== 1 ? [170, 92, 66] : false, neon: k === 1, lit: k === 1 ? true : undefined, glass: 1 });
  O.door('e', SIDE, 0.026, G0, 0.158, { col: [78, 92, 90] });                  // out of the office onto the walk
  O.door('e', SIDE, 0.023, F2, F2 + 0.128, { col: [96, 74, 52], lamp: false });   // the linen store, off the gallery
  K.sign('POOL', 'rgb(226,214,186)', 'e', O.at('e', 1), 0.105, 0.250, 0.092, 0.150, { solid: true, a: 0.75 }); K.sign('GUESTS', 'rgb(226,214,186)', 'e', O.at('e', 1), 0.118, 0.236, 0.056, 0.082, { solid: true, a: 0.7 });   // painted on the court side. No window: the court's out of the picture from the office (freelook-view.js insideCut)
  O.win('e', 0.150, F2 + 0.050, F2 + 0.142, 0.032, { ac: true, glass: 1 });
  for (const y of [-0.035, 0.165]) O.win('e', y, F3 + 0.052, F3 + 0.140, 0.030, { shutters: [170, 92, 66], glass: 1 });
  O.win('w', 0.100, G0 + 0.050, 0.160, 0.034, { glass: 2 });
  for (const z of [F2, F3]) for (const y of [-0.020, 0.165]) O.win('w', y, z + 0.052, z + 0.140, 0.030, { ac: z === F2 && y > 0, shutters: z === F3 ? [170, 92, 66] : false, glass: 1 });
  O.drift('w', T.y0, T.y1, 0.03, 5);
  tube([T.x1 + 0.007, T.y1 - 0.012, G0], [T.x1 + 0.007, T.y1 - 0.012, EAVE], 0.004, 6, [126, 120, 110]);

  // ── 5) ITS ROOF: the sign on its scaffold, the water tank, the dish, the aerial, the condenser ──
  { const y = 0.240, z0 = 0.768, z1 = 0.908, v0 = 0.708, v1 = 0.752, vy = T.y1 + 0.010, HW = 0.150;   // VACANCY stands on the false front's cap, or the front hides it from the street
    for (const s of [-1, 1]) for (const [k, d] of [0, -0.050].entries()) box(TM + s * 0.105, y + d, 0.005, 0.005, EAVE, k ? v0 + 0.020 : z0, IRON, true, 130 + k);
    for (const s of [-1, 1]) { tube([TM + s * 0.105, y - 0.050, v0 + 0.018], [TM + s * 0.105, y - 0.012, z0 + 0.05], 0.0032, 5, [66, 62, 58]); tube([TM + s * 0.105, y, EAVE + 0.02], [TM - s * 0.105, y, v0 - 0.01], 0.0026, 4, [66, 62, 58]); }
    box(TM, y, HW, 0.020, z0, z1, IRON, true, 134);                                        // the box
    box(TM, y, HW + 0.006, 0.024, z1, z1 + 0.007, RUST, true, 135); box(TM, y, HW + 0.006, 0.024, z0 - 0.007, z0, RUST, true, 136);
    box(TM, vy, 0.096, 0.010, v0 - 0.004, v1, IRON, true, 137);                              // VACANCY's, under it
    const t = (now || 0) / 1000, buzz = dn && t % 11 < 0.6 && Math.floor(t * 13) % 2 === 0;
    art('reach.layover.motel', 'f', y + 0.0206, TM - HW + 0.003, TM + HW - 0.003, z0 + 0.003, z1 - 0.003, buzz ? 'm3:0' : '');
    art('reach.layover.motel', 'b', y - 0.0206, TM - HW + 0.003, TM + HW - 0.003, z0 + 0.003, z1 - 0.003);
    art('reach.layover.vacancy', 'f', vy + 0.0106, TM - 0.093, TM + 0.093, v0 + 0.002, v1 - 0.002, 'v:2');
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) {   // a column of bulbs up each end of the box, so it shows end on
      const x = TM + s * (HW + 0.0006), z = z0 + 0.016 + k * 0.027;
      flat([[x, y - 0.006, z + 0.008], [x, y + 0.006, z + 0.008], [x, y + 0.006, z - 0.008], [x, y - 0.006, z - 0.008]], [s, 0, 0], BULB, BULB_ON, 1, 1.3);
    }
    for (const s of [-1, 1]) glow(TM + s * (HW + 0.02), y, (z0 + z1) / 2, '255,190,100', 7, 0.35);
    glow(TM, y + 0.06, (z0 + z1) / 2, '255,150,50', 17, 0.40); glow(TM, y - 0.06, (z0 + z1) / 2, '255,150,50', 12, 0.26); glow(TM, vy + 0.04, (v0 + v1) / 2, '255,90,130', 8, 0.32);
  }
  K.waterTank(T.x0 + 0.072, T.y0 + 0.072, EAVE + 0.004, 0.066, 0.052, 0.092, 140, [128, 98, 66]);
  K.dish(T.x1 - 0.040, T.y0 + 0.048, EAVE + 0.004, EAVE + 0.062, 0.036, Math.PI * 0.72, 144);
  K.aerial(T.x1 - 0.026, 0.06, EAVE + 0.004, EAVE + 0.235, { bars: 3, w: 0.026, s: 145, guys: [[T.x1 - 0.012, T.y0 + 0.01, EAVE + 0.036], [TM, 0.10, EAVE + 0.006]] });
  { const [ax, ay] = F(T.x1 - 0.026, 0.06); blinkLight(ctx, cam, ax, ay, EAVE + 0.240, '255,60,50', now, seed + 7, alpha, 1.2); }
  K.condenser(TM + 0.012, 0.045, EAVE + 0.005, 0.030, 0.026, 0.040, 146);
  K.camera(T.x0 + 0.012, T.y1 + 0.024, F3 - 0.020 + 0.170, -0.5, 0.86); K.camera(T.x1 - 0.010, T.y1 + 0.024, F3 - 0.020 + 0.170, 0.5, 0.86);

  // ── 6) THE ENDS AND THE BACK ──
  C.win('e', -0.215, G0 + 0.056, 0.156, 0.034, { ac: true, glass: 5 });
  for (const [k, text] of ['HOT WATER', 'MOST DAYS'].entries()) K.sign(text, 'rgb(214,198,164)', 'e', C.at('e', 1), W.y0 + 0.022, W.y1 - 0.022, 0.318 - k * 0.062, 0.374 - k * 0.062, { solid: true, a: 0.72 });   // painted on the range end, for whoever's coming in
  C.goose('e', -0.340, 0.392); C.goose('e', -0.210, 0.392);
  C.win('w', -0.275, G0 + 0.056, 0.156, 0.032, { lit: true, glass: 1 }); C.win('w', -0.275, F2 + 0.052, F2 + 0.140, 0.032, { glass: 1 });
  C.drift('w', W.y0, W.y1, 0.03, 4);
  for (const [i, u] of [TM, BAY[0], BAY[1], BAY[2]].entries()) {
    C.win('b', u + CABIN.back, F2 + 0.056, F2 + 0.136, 0.030, { ac: i % 2 === 1, glass: 1 });
    if (i < 3) C.win('b', u + CABIN.back, G0 + 0.060, 0.156, 0.030, { ac: i === 2, glass: 1 });
    tube([u - 0.045, W.y0 - 0.006, 0.004], [u - 0.045, W.y0 - 0.006, WE - 0.012], 0.0035, 6, [122, 116, 106]);
  }
  C.door('b', BAY[2] + 0.03, 0.026, G0, G0 + 0.128, { col: [84, 66, 48] });
  for (const [k, x] of [0.245, 0.285].entries()) { drum(x, W.y0 - 0.026, 0, 0.074, 0.015, 0.015, 12, [196, 192, 182]); drum(x, W.y0 - 0.026, 0.074, 0.086, 0.015, 0.006, 12, [176, 172, 162]); if (k) tube([x - 0.04, W.y0 - 0.026, 0.090], [x, W.y0 - 0.026, 0.090], 0.0018, 4, [150, 110, 70]); }   // the gas
  K.crate(0.425, W.y0 - 0.030, 0, 0.022, 150);
  { // the washing: the motel's sheets, on a line across the yard
    const y = -0.474, z = 0.118;
    for (const [k, x] of [-0.36, -0.08, 0.20].entries()) K.post(x, y, 0, z + 0.010, DARK, 0.005, 152 + k);
    for (const [a, b] of [[-0.36, -0.08], [-0.08, 0.20]]) cable([a, y, z], [b, y, z], 0.006, 4, 1, 'rgba(180,176,166,0.9)');
    for (const [x, w, c] of [[-0.31, 0.034, [222, 218, 206]], [-0.225, 0.034, [206, 214, 214]], [-0.135, 0.026, [206, 128, 146]], [-0.02, 0.034, [222, 218, 206]], [0.065, 0.034, [222, 212, 190]], [0.145, 0.020, [120, 170, 164]]])
      for (const e of [1, -1]) flat([[x - w, y + e * 0.0012, z - 0.004], [x + w, y + e * 0.0012, z - 0.004], [x + w * 0.96, y + e * 0.0012 + 0.006, z - 0.082], [x - w * 0.98, y + e * 0.0012 + 0.004, z - 0.084]], [0, e, 0], c, null);
  }

  // ── 7) THE COURT: a stock tank for a pool, lit from under, loungers, a parasol, bulbs overhead ──
  { const px = 0.120, py = 0.262, r = 0.084, top = 0.046;
    slab(0.012, 0.318, 0.150, 0.392, 0, 0.012, DECK, true, 160);
    drum(px, py, 0.012, top, r, r, 18, [168, 170, 168], [168, 170, 168]);
    for (const z of [0.022, 0.036]) K.hoop(px, py, z, r * 1.006, 18, 'rgba(96,98,98,0.9)');
    const at = (rr, z, n = 18) => Array.from({ length: n }, (_, i) => [px + Math.cos(i / n * 6.2832) * rr, py + Math.sin(i / n * 6.2832) * rr, z]);
    flat(at(r * 0.93, top + 0.0008), [0, 0, 1], [64, 150, 158], [104, 236, 250], 1, 1.2);
    flat(at(r * 0.55, top + 0.0012), [0, 0, 1], [84, 176, 182], [172, 250, 255], 0.55, 1.3);
    glow(px, py, top + 0.02, CYAN, 22, 0.55); glow(px, py - 0.10, 0.03, CYAN, 12, 0.24); glow(px, py + 0.12, 0.03, CYAN, 12, 0.24);
    { const fx = px + 0.030, fy = py - 0.018, R = 0.020, n = 10;   // the ring somebody left in it
      for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; tube([fx + Math.cos(a) * R, fy + Math.sin(a) * R, top + 0.004], [fx + Math.cos(b) * R, fy + Math.sin(b) * R, top + 0.004], 0.006, 5, i % 5 < 2 ? [232, 226, 214] : [226, 96, 140], 'pump'); } }
    for (const s of [-1, 1]) tube([px - r * 0.98, py + s * 0.016, 0.012], [px - r * 0.98, py + s * 0.016, top + 0.026], 0.002, 5, [190, 194, 196]);   // the ladder's rails
    for (const [k, y] of [0.200, 0.262].entries()) {   // two loungers, backs to the range
      box(0.262, y, 0.034, 0.014, 0.026, 0.030, 'ty_reach_skin', true, 162 + k);
      for (const e of [1, -1]) flat([[0.296, y - 0.014, 0.030], [0.296, y + 0.014, 0.030], [0.314, y + 0.014, 0.060], [0.314, y - 0.014, 0.060]], [-e, 0, 0.6 * e], k ? [198, 92, 120] : [92, 146, 140], null);
      for (const x of [0.234, 0.290]) for (const s of [-1, 1]) tube([x, y + s * 0.012, 0.012], [x, y + s * 0.012, 0.026], 0.0016, 4, [170, 172, 172]);
    }
    tube([0.286, 0.340, 0.012], [0.286, 0.340, 0.122], 0.0028, 6, [150, 130, 100], 'timber');   // the parasol, its panels turn about
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832, b = (i + 1) / 8 * 6.2832, R = 0.052, c = i % 2 ? [214, 202, 176] : [184, 78, 66]; const q = [[0.286, 0.340, 0.130], [0.286 + Math.cos(a) * R, 0.340 + Math.sin(a) * R, 0.100], [0.286 + Math.cos(b) * R, 0.340 + Math.sin(b) * R, 0.100]]; flat(q, [Math.cos((a + b) / 2) * 0.4, Math.sin((a + b) / 2) * 0.4, 1], c, null); flat(q, [0, 0, -1], c.map((v) => v * 0.6), null); }
    drum(0.286, 0.340, 0.012, 0.020, 0.018, 0.018, 10, [120, 116, 108]);
  }
  festoon([T.x1 + 0.004, T.y1 - 0.006, F3 - 0.030], [PY.x - 0.030, PY.y - 0.020, 0.345], 0.060, 13);
  festoon([T.x1 + 0.004, 0.120, F3 - 0.030], [PY.x - 0.030, PY.y - 0.030, 0.330], 0.055, 13);
  festoon([T.x1 + 0.016, 0.108, 0.354], [0.155, 0.108, 0.354], 0.012, 7); festoon([0.155, 0.108, 0.354], [W.x1 + 0.008, 0.108, 0.354], 0.012, 7);

  // The front of it: a timber fence, and a ranch gate with a plank on chains.
  { const y = 0.452;
    for (const [k, x] of [0.052, 0.140, 0.228, 0.316].entries()) K.post(x, y, 0, 0.066, DARK, 0.0065, 170 + k);
    for (const [k, z] of [0.022, 0.046].entries()) slab(0.050, 0.318, y - 0.003, y + 0.003, z, z + 0.008, 'ty_reach_board', true, 175 + k);
    for (const [k, x] of [-0.088, 0.034].entries()) K.post(x, y, 0, 0.212, DARK, 0.0085, 178 + k);
    slab(-0.112, 0.058, y - 0.006, y + 0.006, 0.196, 0.210, DARK, true, 180);
    for (const [a, b] of [[-0.088, -0.066], [0.034, 0.012]]) tube([a, y, 0.170], [b, y, 0.197], 0.0035, 5, [70, 54, 38], 'timber');
    slab(-0.074, 0.020, y - 0.003, y + 0.003, 0.150, 0.182, 'ty_reach_board', true, 181);
    for (const x of [-0.064, 0.010]) wire([x, y, 0.182], [x, y, 0.197], 1.2, K.dim([90, 86, 80]));
    K.sign('GUESTS ONLY', 'rgb(222,206,172)', 'f', y + 0.0038, -0.070, 0.016, 0.155, 0.177, { solid: true });
    K.lantern(-0.027, y - 0.03, 0.150);
    slab(-0.085, 0.030, y - 0.050, y + 0.030, 0, 0.004, 'ty_reach_porch', true, 182);
  }
  K.bike(0.150, 0.478, { col: [150, 52, 60], css: '255,90,170', s: 184 }); K.charger(0.236, 0.476, 187);
  // Saguaros and a barrel cactus: round trunks in green, with their arms.
  const saguaro = (x, y, h2, arms) => {
    const g = [74, 100, 62], r = 0.0115; tube([x, y, 0], [x, y, h2], r, 8, g, 'timber'); tube([x, y, h2], [x, y, h2 + 0.010], r, 8, g, 'timber', true, 0.005);
    for (const [a, z, up] of arms) { const e = [x + Math.cos(a) * 0.030, y + Math.sin(a) * 0.030]; tube([x, y, z], [e[0], e[1], z + 0.006], r * 0.7, 6, g, 'timber'); tube([e[0], e[1], z], [e[0], e[1], z + up], r * 0.7, 7, g, 'timber', true); }
  };
  saguaro(0.345, 0.442, 0.150, [[Math.PI * 1.05, 0.070, 0.055], [0.1, 0.086, 0.040]]); saguaro(0.470, 0.190, 0.105, [[Math.PI * 0.5, 0.050, 0.034]]);
  drum(0.372, 0.468, 0, 0.024, 0.014, 0.010, 9, [82, 104, 60]);

  // ── 8) THE PYLON: two steel legs at the corner, three cabinets up them, and an arrow over the top into the court ──
  { const P = (s, n, z) => [PY.x + PY.A[0] * s + PY.N[0] * n, PY.y + PY.A[1] * s + PY.N[1] * n, z];
    const turn = K.yaw + Math.atan2(PY.A[1], PY.A[0]);
    const cab = (s, hs, hn, z0, z1, p, i) => { if (massDropped()) return; const [x, y] = F(...P(s, 0, 0).slice(0, 2)); draw3DBoxAt(ctx, cam, x, y, hs, z0, z1, p, seed + 200 + i, night, alpha, true, turn, hn); };
    const face = (id, hs, hn, z0, z1, dead = '') => {
      if (SHAPE_SINK) return;
      for (const e of [1, -1]) {
        const [ax, ay] = F(...P(0, e * hn, 0).slice(0, 2)), [bx, by] = F(...P(0, e * (hn + 1), 0).slice(0, 2));
        if (faceAway(cam, ax, ay, bx - ax, by - ay)) continue;
        const tex = bakeNeonArt(id, dn ? 1 : 0, dead, 2 * hs / (z1 - z0)); if (!tex) continue;
        const L = -hs * e, R = hs * e, q = [[L, z1], [R, z1], [R, z0], [L, z0]].map(([s, z]) => W3(...P(s, e * (hn + FACE_EPS), z)));
        emitSurfaceTextAt(ctx, cam, q, tex, alpha, DETAIL_LIFT * 2, DETAIL_LIFT * 3);
      }
    };
    cab(0, 0.074, 0.030, 0, 0.018, PAD, 0);
    for (const s of [-1, 1]) cab(s * 0.050, 0.0065, 0.0065, 0.018, 0.560, IRON, 1);
    cab(0, 0.090, 0.012, 0.372, 0.414, IRON, 3); cab(0, 0.122, 0.018, 0.424, 0.548, IRON, 4); cab(0, 0.064, 0.013, 0.558, 0.662, IRON, 5);
    cab(0, 0.126, 0.021, 0.548, 0.556, RUST, 6); cab(0, 0.068, 0.016, 0.662, 0.669, RUST, 7);
    const t = (now || 0) / 1000, buzz = dn && t % 13 < 0.5 && Math.floor(t * 15) % 2 === 0;
    face('reach.layover.sleep', 0.088, 0.012, 0.374, 0.412); face('reach.layover', 0.120, 0.018, 0.426, 0.546, buzz ? 'name:4' : ''); face('reach.layover.moon', 0.062, 0.013, 0.560, 0.660);
    // The arrow: a band of red enamel up the street side, over the top and down at the court, with bulbs along it.
    const path = [[0.138, 0.300], [0.150, 0.400], [0.152, 0.520], [0.138, 0.620], [0.098, 0.694], [0.040, 0.728], [-0.026, 0.728], [-0.084, 0.694], [-0.126, 0.626], [-0.144, 0.540], [-0.148, 0.452]];
    const HB = 0.0115, HN = 0.007, RED = [176, 52, 44], nrm = path.map((p, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], d = [b[0] - a[0], (b[1] - a[1]) / 1.45], l = Math.hypot(...d) || 1; return [-d[1] / l, d[0] / l * 1.45]; });
    const side = (i, k, n) => P(path[i][0] + nrm[i][0] * HB * k, n, path[i][1] + nrm[i][1] * HB * k);
    for (let i = 0; i + 1 < path.length; i++) {
      for (const e of [1, -1]) flat([side(i, -1, e * HN), side(i + 1, -1, e * HN), side(i + 1, 1, e * HN), side(i, 1, e * HN)], [PY.N[0] * e, PY.N[1] * e, 0], RED, null);
      for (const k of [1, -1]) { const o = [PY.A[0] * nrm[i][0] * k, PY.A[1] * nrm[i][0] * k, nrm[i][1] * k]; flat([side(i, k, -HN), side(i + 1, k, -HN), side(i + 1, k, HN), side(i, k, HN)], o, RED.map((v) => v * 0.62), null); }
    }
    { const z = 0.452, s = -0.148, H = [[s - 0.036, z], [s + 0.036, z], [s, z - 0.082]];
      for (const e of [1, -1]) flat(H.map(([a, b]) => P(a, e * HN, b)), [PY.N[0] * e, PY.N[1] * e, 0], RED, null);
      for (const [a, b, o] of [[0, 1, [0, 0, 1]], [1, 2, [PY.A[0], PY.A[1], -0.4]], [2, 0, [-PY.A[0], -PY.A[1], -0.4]]]) flat([P(H[a][0], -HN, H[a][1]), P(H[b][0], -HN, H[b][1]), P(H[b][0], HN, H[b][1]), P(H[a][0], HN, H[a][1])], o, RED.map((v) => v * 0.62), null); }
    for (const e of [1, -1]) for (const k of [-0.86, 0.86]) K.neon(path.map((p, i) => side(i, k, e * (HN + 0.0022))), 'rgba(255,92,64,0.95)', 'rgb(255,84,56)', 1.8);   // a red tube down both edges of it
    const spot = (s, z, i) => {
      const out = i % 9 === 5, r = 0.0045;
      for (const e of [1, -1]) flat([P(s - r, e * (HN + 0.0008), z + r * 1.45), P(s + r, e * (HN + 0.0008), z + r * 1.45), P(s + r, e * (HN + 0.0008), z - r * 1.45), P(s - r, e * (HN + 0.0008), z - r * 1.45)], [PY.N[0] * e, PY.N[1] * e, 0], BULB, out ? [90, 66, 50] : BULB_ON, 1, 1.4);
      if (!out && i % 2 === 0) { const g = P(s, 0.012, z); glow(g[0], g[1], z, '255,196,110', 4, 0.4); }
    };
    let n = 0;
    for (let i = 0; i + 1 < path.length; i++) for (const k of [0.1, 0.6]) spot(path[i][0] + (path[i + 1][0] - path[i][0]) * k, path[i][1] + (path[i + 1][1] - path[i][1]) * k, n++);
    spot(-0.148, 0.436, n++); spot(-0.164, 0.440, n++); spot(-0.132, 0.440, n++); spot(-0.148, 0.402, n++);
    for (const s of [-1, 1]) cab(s * 0.100, 0.052, 0.004, 0.600, 0.612, IRON, 8 + s);   // the arms the arrow's bolted to
    for (const e of [1, -1]) { const g = P(0, e * 0.06, 0); glow(g[0], g[1], 0.486, '255,150,50', 13, 0.36); glow(g[0], g[1], 0.61, '255,190,90', 9, 0.24); glow(g[0], g[1], 0.393, '255,80,190', 8, 0.28); }
  }
  // The power, off the Dynamo's line by way of the saloon's roof, and a meter where it comes in.
  cable([-0.5, 0.080, 0.660], [T.x0 + 0.006, 0.080, EAVE + 0.036], 0.020, 4);
  O.wallBox('w', -0.085, 0.007, 0.012, 0.007, 0.100, 0.136, IRON, 230);
}
