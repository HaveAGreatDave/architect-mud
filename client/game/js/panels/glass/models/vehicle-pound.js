// The vehicle pound: a fenced yard round a rotary car park (the Coldwater Basin Impound Lot, on the Gate Road).
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
//
// `vehicle_pound` is a TYPE arm and carries nothing of Coldwater's: any facade with that building_type draws through it,
// with its own name on the gate.
//
// WHAT IT IS: you deal with the hatch by the gate, and behind the gate is the thing that has your car. Sixteen cradles hang
// on a loop of chain that goes up an open steel frame and down a pit in the yard, and somebody's vehicle comes level with the
// ground every minute or so. The lane runs straight from there to the gate, and what won't go on a cradle (trailers, a tractor unit) stands along the fence.
//
// ⚠ THE CAROUSEL IS IN TWO HALVES. This arm draws the frame, the rails and the slab with its opening, which stand still and
//    are mesh. The cradles, the vehicles, the four wheels and the pit are glass/car-carousel.js's, drawn apart from the building. Both take
//    their sizes from client/shared/pound-carousel.js: change the loop there, never here.
// ⚠ IN METRES, NEVER fh AND h, the `car_park` arm's reason: a car is 4.6 m whatever the tile rolled.
// ⚠ FOUR FENCES, NEVER ONE BOX: a box has a lid, and a roofed yard is a warehouse. `ty_bond_fence` is LATTICE_CUT, real
//    holes, so the yard shows through the pales.
import {
  DETAIL_LIFT, FACE_EPS, SHAPE_SINK, SIGN_WORD, TARPS, bakeSignText, blinkLight, clamp, draw3DBoxAt, emitSurfaceTextAt, emitWire,
  faceYaw, flatsDropped, glowPool, markDoorway, massDropped, nearOrMesh, reserveSignBand,
} from '../../windshield.js';
import { CAROUSEL as C, FRAME_TOP, HUB_HIGH } from '../../../../../shared/pound-carousel.js';
import { TILE_M } from '../../../../../shared/world-scale.js';
import { LAMP } from '../car-carousel.js';
import { displayCar } from './dealership.js';
import { flat as flatFace } from './greenside.js';

const K = 1 / TILE_M;
// The plan, metres. The gate is in line with the carousel's left-hand run, where a cradle meets the ground.
const P = {
  GX: -2.2,                                        // the middle of the gate and the lane
  EDGE: 8.35, FENCE: 2.7,                          // the fence line, and its height
  YF: 7.9,                                         // the front line: the fence, the gate and the hatch's wall
  GATE: 2.2, HEAD: 3.7, BEAM: [4.15, 5.35],        // half the gate, the height it's clear to, and the sign beam over it
  HUT: { x0: 0.55, x1: 4.35, y0: 4.7, z: 2.9 },
};
// The lamps on the frame, sodium. ⚠ A paler lamp lights nothing (gl/world.js lightCands' srcGate passes a saturated one only).
const SODIUM = '255,186,96';
const STEEL = 'ty_gantry', BLUE = [58, 92, 132], YELLOW = [206, 160, 38], BLACK = [30, 31, 33], GALV = [142, 148, 152];

export const POUND_ARMS = {
  vehicle_pound(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const dn = night ? clamp(+night, 0, 1) : 0, yaw = faceYaw(E), near = nearOrMesh();
    const W = (x, y, z) => W3(x * K, y * K, z * K);
    const box = (x, y, hx, hy, z0, z1, p, roof = true, s = 0) => {
      if (massDropped()) return;
      const [wx, wy] = F(x * K, y * K);
      draw3DBoxAt(ctx, cam, wx, wy, hx * K, z0 * K, z1 * K, p, seed + s, night, alpha, roof, yaw, hy * K);
    };
    const flat = (pts, out, day, lit) => { if (!SHAPE_SINK && !flatsDropped()) flatFace(ctx, cam, W, pts, out, day, alpha, dn, lit); };
    const up = (x0, x1, y0, y1, z, day, lit) => flat([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], day, lit);
    // a panel on a wall facing the street (`f`), away from it (`b`), or left and right (`w`, `e`)
    const OUTS = { f: [0, 1, 0], b: [0, -1, 0], w: [-1, 0, 0], e: [1, 0, 0] };
    const pane = (side, d, u0, u1, z0, z1, day, lit) => {
      const at = side === 'f' || side === 'b' ? (u, z) => [u, d, z] : (u, z) => [d, u, z];
      flat([at(u0, z0), at(u1, z0), at(u1, z1), at(u0, z1)], OUTS[side], day, lit);
    };
    // A slanting member: the four sides of a bar from `a` to `b`, `w` half its width.
    const strut = (a, b, w, day) => {
      const f = [0, 1, 2].map((k) => b[k] - a[k]), l = Math.hypot(...f) || 1, r0 = Math.abs(f[2] / l) > 0.95 ? [1, 0, 0] : [-f[1], f[0], 0];
      const rl = Math.hypot(...r0) || 1, r = r0.map((v) => v / rl), u = [(r[1] * f[2] - r[2] * f[1]) / l, (r[2] * f[0] - r[0] * f[2]) / l, (r[0] * f[1] - r[1] * f[0]) / l];
      const at = (e, i, j) => [0, 1, 2].map((k) => e[k] + (r[k] * i + u[k] * j) * w);
      for (const [p, q, n] of [[[1, -1], [1, 1], r], [[-1, -1], [-1, 1], r.map((v) => -v)], [[-1, 1], [1, 1], u], [[-1, -1], [1, -1], u.map((v) => -v)]]) flat([at(a, ...p), at(b, ...p), at(b, ...q), at(a, ...q)], n, day);
    };
    const wire = (a, b, w, css, o) => { if (!SHAPE_SINK) emitWire(ctx, cam, W(...a), W(...b), w, css, alpha, { pull: 0.01, ...o }); };
    const glow = (x, y, z, rgb, s, a, o) => { if (night) { const [gx, gy] = F(x * K, y * K); glowPool(ctx, cam, gx, gy, z * K, rgb, s, alpha * a * dn, o); } };
    const word = (y, x0, x1, z0, z1, label, ink, o = {}) => {
      if (SHAPE_SINK || !label || !frontVis) return;
      const tex = bakeSignText(label, ink, o.lit && night ? 1 : 0, false, true, true, { font: o.font || 'condensed', fit: (x1 - x0) / (z1 - z0), sub: false });
      if (tex) emitSurfaceTextAt(ctx, cam, [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(([x, z]) => W(x, y, z)), tex, alpha, DETAIL_LIFT * 2, DETAIL_LIFT * 2.5);
    };
    const EPS = FACE_EPS * TILE_M;

    // 1) THE YARD: a slab of oil-black hardstanding, the lane in from the gate, and a bay marked out down the left.
    // The carousel's pit is left out of it, so it's laid in four pieces round the opening, with a steel kerb on the edge.
    { const G = P.EDGE + 0.15, x0 = C.X - C.PIT[0], x1 = C.X + C.PIT[0], y0 = C.Y - C.PIT[1], y1 = C.Y + C.PIT[1];
      const slab = (a, b, c, d) => box((a + b) / 2, (c + d) / 2, (b - a) / 2, (d - c) / 2, 0, 0.08, 'ty_yard_tarmac', true, 0);
      slab(-G, G, y1, G); slab(-G, G, -G, y0); slab(-G, x0, y0, y1); slab(x1, G, y0, y1);
      const z = 0.09, n = 18, m = 12;   // hazard paint all round it
      for (let i = 0; i < n; i++) { const a = x0 + (x1 - x0) * i / n, b = x0 + (x1 - x0) * (i + 1) / n; for (const [c, d] of [[y1, y1 + 0.24], [y0 - 0.24, y0]]) up(a, b, c, d, z, i % 2 ? BLACK : YELLOW); }
      for (let i = 0; i < m; i++) { const a = y0 + (y1 - y0) * i / m, b = y0 + (y1 - y0) * (i + 1) / m; for (const [c, d] of [[x0 - 0.24, x0], [x1, x1 + 0.24]]) up(c, d, a, b, z, i % 2 ? BLACK : YELLOW); } }
    { const z = 0.09, L = [178, 150, 60];
      for (const s of [-1, 1]) up(P.GX + s * 1.95 - 0.06, P.GX + s * 1.95 + 0.06, 0.2, P.YF - 0.3, z, L);
      for (let i = 0; i < 5; i++) {   // chevrons out along the lane from the opening
        const y = 6.4 - i * 1.15;
        for (const s of [-1, 1]) flat([[P.GX, y + 0.18, z], [P.GX, y - 0.1, z], [P.GX + s * 0.8, y - 0.78, z], [P.GX + s * 0.8, y - 0.5, z]], [0, 0, 1], [150, 150, 142]);
      }
      for (const x of [2.86, 5.34]) up(x - 0.05, x + 0.05, 0.3, 4.6, z, [150, 150, 142]);
      if (near) for (const [x, y, r] of [[-1.2, 3.1, 0.7], [4.6, 3.9, 0.55], [-6.4, 1.6, 0.45], [6.4, 5.6, 0.8]]) flat(Array.from({ length: 8 }, (_, i) => [x + Math.cos(i * 0.785) * r, y + Math.sin(i * 0.785) * r * 0.7, z]), [0, 0, 1], [26, 27, 29]);
    }

    // 2) THE FENCE, four runs of palisade with posts, wire along the top, and a gap in the front for the gate and the hatch.
    { const X = P.EDGE, Z = P.FENCE, T = 0.05, gl = P.GX - P.GATE - 0.45;
      const run = (x0, y0, x1, y1, s) => {
        const ew = y0 === y1, l = ew ? x1 - x0 : y1 - y0;
        box((x0 + x1) / 2, (y0 + y1) / 2, ew ? l / 2 : T, ew ? T : l / 2, 0.08, Z, 'ty_bond_fence', false, s);
        const n = Math.max(1, Math.round(l / 2.8));
        for (let i = 0; i <= n; i++) box(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, 0.07, 0.07, 0.08, Z + 0.12, 'ty_pier_steel', true, s + 1);
        const at = (t, z, o = 0) => [x0 + (x1 - x0) * t + (ew ? 0 : o), y0 + (y1 - y0) * t + (ew ? o : 0), z], css = night ? 'rgba(92,98,104,0.9)' : 'rgba(168,174,178,0.95)';
        wire(at(0, Z + 0.12), at(1, Z + 0.12), 1, css);
        if (near) for (let i = 0, k = Math.round(l / 0.55); i < k; i++) wire(at(i / k, Z + (i % 2 ? 0.34 : 0.10), i % 2 ? 0.1 : -0.1), at((i + 1) / k, Z + (i % 2 ? 0.10 : 0.34), i % 2 ? -0.1 : 0.1), 1, css);
      };
      run(-X, -X, X, -X, 1); run(-X, -X, -X, P.YF, 3); run(X, -X, X, P.YF, 5);
      run(-X, P.YF, gl, P.YF, 7); run(P.HUT.x1, P.YF, X, P.YF, 9);
    }

    // 3) THE GATE, under a beam with the name on it. Its leaf is run back behind the fence on its rail.
    { const x0 = P.GX - P.GATE, x1 = P.GX + P.GATE, y = P.YF, [b0, b1] = P.BEAM, mid = (b0 + b1) / 2;
      for (const x of [x0 - 0.25, x1 + 0.25]) {
        box(x, y, 0.2, 0.2, 0, b1 + 0.12, STEEL, true, 12);
        for (let i = 0; i < 4; i++) pane('f', y + 0.2 + EPS, x - 0.2, x + 0.2, 0.1 + i * 0.32, 0.1 + (i + 1) * 0.32, i % 2 ? BLACK : YELLOW);   // the paint lorries have been at
      }
      box(P.GX, y, P.GATE + 0.05, 0.13, P.HEAD, P.HEAD + 0.22, STEEL, true, 14);
      box(P.GX, y, P.GATE + 0.05, 0.11, b0, b1, 'ty_door', true, 15);
      for (const s of [-1, 1]) strut([P.GX + s * 0.8, y, P.HEAD + 0.2], [P.GX + s * 1.5, y, b0 + 0.04], 0.05, BLUE);
      pane('f', y + 0.11 + EPS, x0 + 0.02, x1 - 0.02, b0 + 0.05, b1 - 0.05, [32, 74, 58], [40, 96, 74]);                       // municipal green
      for (const z of [b0 + 0.09, b1 - 0.12]) pane('f', y + 0.11 + EPS * 2, x0 + 0.06, x1 - 0.06, z, z + 0.03, [206, 208, 198]);
      reserveSignBand(P.GATE * K, mid * K, { floor: b0 * K, wallTop: b1 * K, wall: P.GATE * K });
      // a long name goes on two lines, broken where the two come out nearest the same length
      const W0 = (sign || SIGN_WORD.vehicle_pound || '').split(' '), lines = [W0.join(' ')];
      if (lines[0].length > 14 && W0.length > 1) {
        let at = 1, best = 1e9;
        for (let i = 1; i < W0.length; i++) { const l = Math.max(W0.slice(0, i).join(' ').length, W0.slice(i).join(' ').length); if (l < best) { best = l; at = i; } }
        lines.splice(0, 1, W0.slice(0, at).join(' '), W0.slice(at).join(' '));
      }
      const top = b1 - 0.17, step = (b1 - b0 - 0.34) / lines.length;
      lines.forEach((l, i) => word(y + 0.11 + EPS * 3, x0 + 0.2, x1 - 0.2, top - step * (i + 1) + (lines.length > 1 ? 0.03 : 0), top - step * i, l, '#eef0e6', { lit: true }));
      markDoorway(F, P.GX * K, y * K, P.GATE * K, 0.08 * K, P.HEAD * K, (y + 0.2) * K);
      // two hooded lamps on the beam, down onto the board and the lane
      for (const s of [-1, 1]) {
        const x = P.GX + s * 1.25;
        strut([x, y + 0.1, b1 + 0.04], [x, y + 0.62, b1 + 0.22], 0.03, GALV);
        box(x, y + 0.66, 0.2, 0.1, b1 + 0.1, b1 + 0.22, 'ty_door', true, 16);
        flat([[x - 0.17, y + 0.58, b1 + 0.095], [x + 0.17, y + 0.58, b1 + 0.095], [x + 0.17, y + 0.74, b1 + 0.095], [x - 0.17, y + 0.74, b1 + 0.095]], [0, 0, -1], [214, 208, 184], [255, 240, 206]);
        glow(x, y + 0.66, b1 - 0.1, '255,238,198', 8, 0.5);
      }
      // the leaf: a framed panel of mesh on two wheels
      const a = -8.15, b = x0 - 0.55, yl = y - 0.45;
      box((a + b) / 2, yl, (b - a) / 2, 0.035, 0.35, 2.45, 'ty_bond_fence', false, 18);
      for (const z of [0.3, 2.45]) box((a + b) / 2, yl, (b - a) / 2, 0.06, z, z + 0.1, STEEL, true, 19);
      for (const x of [a, b]) box(x, yl, 0.06, 0.06, 0.3, 2.55, STEEL, true, 20);
      strut([a, yl, 0.4], [b, yl, 2.45], 0.04, BLUE);
      up(a, x1, yl - 0.05, yl + 0.05, 0.095, GALV);
    }

    // 4) THE HATCH, the only part of the place that talks to you: a block hut in the fence line with a lit window onto the
    //    street, a counter, a bell, the fees on a card, and its door on the lane.
    { const H = P.HUT, cx = (H.x0 + H.x1) / 2, y = P.YF, yf = y + EPS, hx = (H.x1 - H.x0) / 2;
      box(cx, (H.y0 + y) / 2, hx, (y - H.y0) / 2, 0.08, H.z, 'ty_guard', false, 30);
      box(cx, (H.y0 + y) / 2 + 0.12, hx + 0.22, (y - H.y0) / 2 + 0.28, H.z, H.z + 0.16, 'ty_door', true, 31);
      const w0 = 1.15, w1 = 3.05, z0 = 1.08, z1 = 2.02;
      pane('f', yf, w0 - 0.09, w1 + 0.09, z0 - 0.08, z1 + 0.09, BLUE);
      pane('f', yf + EPS, w0, w1, z0, z1, [92, 104, 102], [255, 220, 156]);                                  // the hatch, lit
      pane('f', yf + EPS * 2, w0, w1, z1 - 0.26, z1, [126, 130, 130], [138, 126, 104]);                      // its shutter, not all the way up
      if (near) {
        for (let i = 1; i < 3; i++) pane('f', yf + EPS * 3, w0, w1, z1 - 0.09 * i - 0.01, z1 - 0.09 * i, [82, 86, 88]);
        pane('f', yf + EPS * 2, 2.02, 2.42, z0, z0 + 0.42, [44, 48, 52], [62, 54, 46]);                      // whoever's on, sat with their back to it
        pane('f', yf + EPS * 2.5, 2.12, 2.32, z0 + 0.38, z0 + 0.62, [58, 50, 44], [84, 66, 52]);
        for (const x of [1.62, 2.55]) pane('f', yf + EPS * 3, x - 0.015, x + 0.015, z0, z1 - 0.26, [54, 60, 66]);
        pane('f', yf + EPS, 3.36, 3.98, 1.05, 1.92, [214, 212, 198], [206, 196, 168]);                       // the card of fees
        for (let i = 0; i < 6; i++) pane('f', yf + EPS * 2, 3.43, 3.88 - (i * 7 % 3) * 0.09, 1.76 - i * 0.11, 1.80 - i * 0.11, i ? [92, 94, 92] : [150, 44, 38]);
        pane('f', yf + EPS, 0.76, 0.92, 1.22, 1.44, [52, 56, 60]); pane('f', yf + EPS * 2, 0.80, 0.88, 1.28, 1.36, [176, 48, 40], [236, 70, 54]);   // the bell push
      }
      box((w0 + w1) / 2, y + 0.16, (w1 - w0) / 2 + 0.1, 0.17, z0 - 0.09, z0 - 0.02, 'ty_pier_steel', true, 33);                                  // the counter
      for (const x of [w0 + 0.15, w1 - 0.15]) strut([x, y + 0.02, z0 - 0.42], [x, y + 0.28, z0 - 0.09], 0.025, GALV);
      box(cx - 0.35, y + 0.09, 0.98, 0.09, 2.28, 2.66, 'ty_door', true, 34);                                                                     // the lightbox over it
      pane('f', y + 0.18 + EPS, cx - 1.29, cx + 0.59, 2.31, 2.63, [206, 206, 190], [255, 244, 214]);
      word(y + 0.18 + EPS * 2, cx - 1.2, cx + 0.5, 2.34, 2.60, 'RELEASES', '#1d2a26');
      glow(cx - 0.35, y + 0.35, 2.3, '255,226,168', 9, 0.55);
      pane('w', H.x0 - EPS, 5.2, 6.05, 0.1, 2.12, [50, 70, 92]); pane('w', H.x0 - EPS * 2, 5.32, 5.93, 1.3, 1.92, [70, 82, 84], [240, 206, 148]);   // the door, on the lane
      pane('b', H.y0 - EPS, 1.4, 2.6, 1.2, 1.95, [64, 76, 80], [236, 204, 150]);
      box(3.6, 5.3, 0.1, 0.1, H.z + 0.16, H.z + 0.95, 'ty_pier_steel', true, 36); box(3.6, 5.3, 0.17, 0.17, H.z + 0.95, H.z + 1.03, 'ty_door', true, 37);   // the stove
      box(1.4, 5.5, 0.38, 0.28, H.z + 0.16, H.z + 0.6, 'ty_wh_metal', true, 38);
    }

    // 5) THE FRAME the carousel turns in: four posts, beams across both faces at the axles and the top, bracing down the sides.
    { const L = C.X - C.POST, R = C.X + C.POST, Yf = C.Y + C.FRAME, Yb = C.Y - C.FRAME, T = FRAME_TOP, LOW = 2.98, MID = 5.55;
      for (const x of [L, R]) for (const y of [Yf, Yb]) { box(x, y, 0.36, 0.36, 0.08, 0.42, 'ty_yard_hut', true, 40); box(x, y, 0.16, 0.16, 0.42, T, STEEL, false, 41); }
      const levels = [LOW, MID, (MID + HUB_HIGH) / 2, HUB_HIGH, T];
      for (const z of levels) for (const y of [Yf, Yb]) { if (z !== levels[2]) box(C.X, y, C.POST - 0.16, 0.1, z - 0.14, z + 0.14, STEEL, true, 42); }
      for (const z of levels) for (const x of [L, R]) box(x, C.Y, 0.1, C.FRAME - 0.16, z - 0.12, z + 0.12, STEEL, true, 43);
      // the spine up from the pit, front and back, and the bearings the top wheels hang on
      for (const [y, s] of [[Yf, 1], [Yb, -1]]) {
        box(C.X, y, 0.13, 0.09, 0.08, T, STEEL, false, 44);
        for (const z of [HUB_HIGH]) { box(C.X, y + s * 0.02, 0.34, 0.15, z - 0.3, z + 0.3, 'ty_pier_steel', true, 45); pane(s > 0 ? 'f' : 'b', y + s * (0.17 + EPS), C.X - 0.12, C.X + 0.12, z - 0.12, z + 0.12, YELLOW); }
      }
      const zs = [0.5, LOW, MID, levels[2], HUB_HIGH, T];
      for (const x of [L, R]) for (let i = 1; i < zs.length - 1; i++) {
        strut([x, Yf, zs[i]], [x, Yb, zs[i + 1]], 0.055, BLUE); if (near) strut([x, Yb, zs[i]], [x, Yf, zs[i + 1]], 0.055, BLUE);
      }
      for (const s of [-1, 1]) for (const y of [Yf, Yb]) strut([C.X + s * C.POST, y, LOW - 0.95], [C.X + s * (C.POST - 0.95), y, LOW - 0.1], 0.06, BLUE);   // the knees, clear of the way in
      // the rail the chain runs in, up out of the pit and over the top, on both faces. It's inside the cradles' line, on the arms' length
      for (const s of [-1, 1]) {
        const y = C.Y + s * (C.RAIL + 0.09), r = C.R - C.ARM, N = 12, pts = [[r, 0.08, 1, 0]];
        for (let i = 0; i <= N; i++) { const a = Math.PI * i / N; pts.push([Math.cos(a) * r, HUB_HIGH + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
        pts.push([-r, 0.08, -1, 0]);
        const at = (p, o, q = 0) => [C.X + p[0] + p[2] * o, y - s * q, p[1] + p[3] * o];
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1];
          flat([at(a, 0.03), at(b, 0.03), at(b, 0.17), at(a, 0.17)], [0, s, 0], [92, 100, 108]);
          flat([at(a, 0.03), at(b, 0.03), at(b, 0.17), at(a, 0.17)], [0, -s, 0], [70, 76, 84]);
          if (near) flat([at(a, 0.17), at(b, 0.17), at(b, 0.17, 0.14), at(a, 0.17, 0.14)], [a[2] + b[2], 0, a[3] + b[3]], [84, 92, 100]);
        }
      }
      // the machine house on top, with the drive in it, a hoist beam out over the street side and the red lamp aircraft want
      box(C.X, C.Y, 1.7, C.FRAME + 0.1, T + 0.14, T + 0.26, 'ty_pier_steel', true, 46);
      box(C.X, C.Y - 0.6, 1.35, 1.9, T + 0.26, T + 2.0, 'ty_wh_metal', false, 47);
      box(C.X, C.Y - 0.6, 1.5, 2.05, T + 2.0, T + 2.12, 'ty_door', true, 48);
      { const y = C.Y + 1.3 + EPS;
        pane('f', y, C.X - 0.95, C.X - 0.15, T + 0.3, T + 1.8, [52, 72, 94]);
        pane('f', y, C.X + 0.2, C.X + 1.05, T + 0.95, T + 1.65, [46, 52, 58], [250, 214, 146]);
        if (near) for (let i = 0; i < 5; i++) for (const s of ['w', 'e']) pane(s, C.X + (s === 'w' ? -1 : 1) * (1.35 + EPS), C.Y - 1.9, C.Y + 0.4, T + 0.7 + i * 0.2, T + 0.8 + i * 0.2, [58, 62, 66]); }
      for (const [a, b] of [[[-1.65, 1], [1.65, 1]], [[-1.65, -1], [-1.65, 1]], [[1.65, -1], [1.65, 1]]]) for (const z of [0.62, 1.05]) wire([C.X + a[0], C.Y + a[1] * (C.FRAME + 0.05), T + 0.26 + z], [C.X + b[0], C.Y + b[1] * (C.FRAME + 0.05), T + 0.26 + z], 1.4, night ? 'rgb(120,96,40)' : 'rgb(206,160,38)');
      for (const x of [-1.65, 0, 1.65]) wire([C.X + x, C.Y + C.FRAME + 0.05, T + 0.26], [C.X + x, C.Y + C.FRAME + 0.05, T + 1.31], 1.6, night ? 'rgb(120,96,40)' : 'rgb(206,160,38)');
      box(C.X + 1.0, C.Y - 1.6, 0.05, 0.05, T + 2.12, T + 3.1, 'ty_pier_steel', true, 49);
      { const [lx, ly] = F((C.X + 1.0) * K, (C.Y - 1.6) * K); blinkLight(ctx, cam, lx, ly, (T + 3.18) * K, '255,60,46', now, seed, alpha); }
      // the ladder up the back post, inside its hoops
      { const x = R + 0.32, y = Yb + 0.5, css = night ? 'rgb(74,80,86)' : 'rgb(150,156,160)';
        for (const s of [-0.2, 0.2]) wire([x, y + s, 0.1], [x, y + s, T + 1.2], 1.4, css);
        if (near) { for (let z = 0.4; z < T; z += 0.4) wire([x, y - 0.2, z], [x, y + 0.2, z], 1, css);
          for (let z = 4.3; z < T; z += 1.4) { const H = Array.from({ length: 6 }, (_, i) => [x + Math.sin(i / 5 * Math.PI) * 0.62, y - Math.cos(i / 5 * Math.PI) * 0.36, z]); for (let i = 0; i < 5; i++) wire(H[i], H[i + 1], 1, css); } } }
      // work lights: two up each front post turned in on the cradles, so the thing is lit all night, and a lamp over the way in
      for (const s of [-1, 1]) for (const z of [4.3, 8.6, 12.7]) {
        const x = C.X + s * (C.POST - 0.3);
        box(x, Yf + 0.2, 0.17, 0.09, z, z + 0.24, 'ty_door', true, 50);
        pane('b', Yf + 0.11 - EPS, x - 0.14, x + 0.14, z + 0.03, z + 0.21, [212, 206, 188], [255, 214, 140]);
        glow(C.X + s * (C.POST - 0.7), Yf - 0.15, z + 0.1, SODIUM, 9, 0.55);
        if (z !== 8.6) glow(C.X + s * (C.POST - 0.7), Yb + 0.15, z + 0.1, SODIUM, 7, 0.4);
      }
      for (const s of [-1, 1]) { const x = C.X + s * LAMP[0], y = C.Y + LAMP[1]; box(x, y, 0.09, 0.07, LAMP[2] - 0.2, LAMP[2] - 0.1, 'ty_door', true, 51); pane('f', y + 0.08, x - 0.09, x + 0.09, LAMP[2] - 0.1, LAMP[2] + 0.12, [196, 120, 30], [150, 86, 20]); pane('b', y - 0.08, x - 0.09, x + 0.09, LAMP[2] - 0.1, LAMP[2] + 0.12, [196, 120, 30], [150, 86, 20]); }
      // mesh to chest height round the opening, but for the bay a cradle stops in
      for (const s of [-1, 1]) box(C.X + s * (C.POST + 0.02), C.Y, 0.03, C.FRAME - 0.2, 0.3, 1.5, 'ty_bond_fence', false, 52);
      { const g0 = C.X - C.R + 1.75, g1 = R - 0.4;
        box((g0 + g1) / 2, Yf + 0.02, (g1 - g0) / 2, 0.03, 0.3, 1.4, 'ty_bond_fence', false, 54); box((g0 + g1) / 2, Yf + 0.02, (g1 - g0) / 2, 0.05, 1.4, 1.5, 'ty_pier_steel', true, 55);
        box(g0, Yf + 0.02, 0.06, 0.06, 0.08, 1.6, 'ty_pier_steel', true, 56);
        box(C.X, Yb - 0.02, C.POST - 0.4, 0.03, 0.3, 1.5, 'ty_bond_fence', false, 57); }
      // the operator's box on the left-hand post, by the way out, its screen lit
      box(L + 0.1, Yf + 0.38, 0.24, 0.13, 1.0, 1.75, 'ty_wh_metal', true, 53);
      pane('f', Yf + 0.51 + EPS, L - 0.08, L + 0.28, 1.38, 1.66, [40, 74, 70], [90, 226, 190]);
      for (let i = 0; i < 3; i++) pane('f', Yf + 0.51 + EPS, L - 0.07 + i * 0.13, L + 0.01 + i * 0.13, 1.14, 1.22, [[176, 48, 40], [196, 152, 34], [60, 130, 70]][i]);
    }

    // 6) WHAT WON'T GO ON A CRADLE: two box trailers nose to the fence and a tractor unit that came in with one of them.
    { const trailer = (x, y0, y1, z1, p, s) => {
        box(x, (y0 + y1) / 2, 1.24, (y1 - y0) / 2, 1.08, z1, p, true, s);
        box(x, (y0 + y1) / 2, 0.5, (y1 - y0) / 2 - 0.1, 0.86, 1.08, 'ty_door', false, s + 1);
        for (const y of [y0 + 0.75, y0 + 1.85]) for (const k of [-1, 1]) box(x + k * 0.98, y, 0.2, 0.46, 0.08, 1.0, 'ty_door', true, s + 2);
        for (const k of [-1, 1]) box(x + k * 0.7, y1 - 1.5, 0.07, 0.07, 0.08, 0.9, 'ty_pier_steel', false, s + 3);
        pane('f', y1 + EPS, x - 1.18, x + 1.18, 1.14, 1.3, [150, 44, 38]);
        if (near) for (let i = 1; i < 5; i++) pane('f', y1 + EPS, x - 1.24 + i * 0.496 - 0.02, x - 1.24 + i * 0.496 + 0.02, 1.34, z1 - 0.1, [40, 40, 42]);
      };
      trailer(6.95, -7.9, 3.0, 3.95, 'ty_cont_r', 60); trailer(-6.6, -7.86, -1.6, 3.75, 'ty_cont_g', 66);
      displayCar(ctx, cam, W3, { cls: 'truck', livery: { base: '#8a5a2c', trim: '#3a3430' }, metres: 4.6, lamp: 0.35 }, -6.6 * K, 1.0 * K, 0.085 * K, [0, 1], 0, alpha, dn, true, 0, (x) => Math.abs(x / K + 6.6) < 1.36);   // (its mirrors and steps reach 40 cm out, into the frame's post)
    }

    // 7) THE OLDEST STAY, under a tarp in the marked bay with a clamp on it, and the dog's box by the gate.
    { const X = 4.1, Y = 2.45, T = TARPS[0], Q = 0.86, S = [[-2.42, 0.12, 1.06], [-2.3, 0.72, 0.98], [-1.15, 0.92, 0.92], [-0.55, 1.42, 0.74], [0.75, 1.44, 0.74], [1.5, 0.94, 0.9], [2.32, 0.74, 0.96], [2.44, 0.12, 1.04]];
      const p = (i, s, z) => [X + s * Q * (z == null ? S[i][2] : 1.12), Y + S[i][0] * Q, z == null ? S[i][1] : z];
      for (let i = 0; i + 1 < S.length; i++) {
        const dy = S[i + 1][0] - S[i][0], dz = S[i + 1][1] - S[i][1], k = 0.9 + (i % 3) * 0.06;
        flat([p(i, -1), p(i, 1), p(i + 1, 1), p(i + 1, -1)], [0, -dz, dy], T.map((v) => v * k));
        for (const s of [-1, 1]) flat([p(i, s), p(i + 1, s), p(i + 1, s, 0.12), p(i, s, 0.12)], [s, 0, 0.3], T.map((v) => v * (0.86 - (i % 2) * 0.07)));
      }
      box(X - 1.04, Y + 1.3, 0.09, 0.3, 0.1, 0.62, 'ty_kerb', true, 80);
      box(-7.55, 6.55, 0.42, 0.5, 0.08, 0.72, 'ty_junk_shack', false, 81);
      for (const s of [-1, 1]) flat([[-7.55, 5.98, 1.06], [-7.55, 7.12, 1.06], [-7.55 + s * 0.52, 7.12, 0.68], [-7.55 + s * 0.52, 5.98, 0.68]], [s * 0.6, 0, 1], [96, 60, 48]);
      for (const [y, o] of [[6.05, -1], [7.05, 1]]) flat([[-7.97, y, 0.72], [-7.13, y, 0.72], [-7.55, y, 1.03]], [0, o, 0], [104, 84, 62]);
      pane('e', -7.13 + EPS, 6.35, 6.75, 0.1, 0.56, [22, 20, 19]);
      wire([-8.2, 5.7, 1.9], [-4.95, 7.3, 1.9], 1, night ? 'rgba(90,96,100,0.9)' : 'rgba(150,156,160,0.9)');   // its running line
    }

    // 8) THE FLOODS: a mast in each back corner and one at the front on the right.
    for (const [x, y, s] of [[-7.95, -7.95, 1], [7.95, -7.95, -1], [7.95, 5.6, -1]]) {
      box(x, y, 0.08, 0.08, 0.08, 9.0, 'ty_pier_steel', true, 90);
      box(x + s * 0.2, y, 0.3, 0.42, 8.7, 9.0, 'ty_door', true, 91);
      pane(s > 0 ? 'e' : 'w', x + s * (0.5 + EPS), y - 0.38, y + 0.38, 8.73, 8.97, [206, 208, 200], [255, 246, 220]);
      glow(x + s * 0.7, y, 8.8, '255,240,206', 13, 0.5, { air: true });
      glow(x + s * 1.6, y + (y < 0 ? 1.4 : -1), 0.3, '255,232,190', 20, 0.18);
    }
  },
};
