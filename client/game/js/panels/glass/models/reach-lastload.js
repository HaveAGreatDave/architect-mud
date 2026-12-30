// THE LAST LOAD (the Reach): the rig depot at the head of the Scarletwastes Road (docs/proposals/reach-rebuild.md).
//
// ⚠ THIS ISN'T AN ARM. A depot's tile is a `bay` mark: drawVehicleBay (windshield.js) draws the shed, because a rig
// drives into it, and its size, door, lift and cutaway are the same at every depot. What a depot looks like from the
// road is its own, and that's a DRESS: `glass/bay-dress.js` names one per building, the shed asks for it by the
// building's name, and this builds onto the outside of the shed with the Reach's kit (`host` in reach-kit.js).
//
// Boards over the shed under a rusted roof, a roller at each end, and a two-storey office on the south side of the
// front with the flat over it. The name's painted across the lintel. By the road a pole carries the trade word in
// amber, for whoever's coming down from the town, and a cyan arrow into the yard.
//
// In the shed's own frame, in tiles: +y is out through the door, +x is right as you face it, which is south here.
import { blinkLight } from '../../windshield.js';
import { TRIM, reachKit } from './reach-kit.js';

const PALS = {
  ty_reach_saloon: [112, 92, 70], ty_reach_saloon_dk: [72, 56, 42], ty_reach_board: [124, 104, 78], ty_reach_porch: [122, 101, 74],
  ty_reach_merc_dk: [74, 58, 42], ty_reach_iron: [62, 58, 54], ty_reach_rust: [134, 80, 52], ty_reach_skin: [150, 146, 136],
  ty_reach_grey: [106, 104, 98], ty_reach_grey_dk: [66, 63, 60], ty_reach_awning: [136, 118, 82], ty_reach_paint: [160, 120, 56],
};
const BOARDED = new Set(['ty_reach_saloon', 'ty_reach_board']), RIBBED = new Set(['ty_reach_rust']);
const CREAM = '#f0e6cf', CYAN = ['rgba(80,232,255,0.95)', 'rgb(70,220,255)'];
const OX = 0.250, OY = 0.020, OUT = 0.018, F2 = 0.205, OTOP = 0.468;     // the office: where it starts across and back, how far it stands off the shed, its floor and its eaves

export const LASTLOAD_DRESS = {
  steel: [112, 92, 70], roof: [128, 78, 52], fascia: [84, 66, 44], out: OUT,
  build(o) {
    const { mass, ctx, cam, F, E, night, alpha, now, D, face, word, name } = o, { HW, HL, WALL, RIDGE, DOOR_W, DOOR_H } = D;
    const W3 = (lx, ly, z) => { const [x, y] = F(lx, ly); return [x, y, z]; };
    // How each way a face can point is lit: the sun's on the south and the top.
    const shade = (n) => 0.86 + 0.10 * n[1] + 0.14 * n[0] + 0.20 * n[2];
    const noise = (i) => { const s = Math.sin(i * 78.233 + 4.7) * 43758.5453; return s - Math.floor(s); };
    let bi = 0;
    const put = (pts, col, light, n, a = 1) => face(pts, light ? col : col.map((v) => v * shade(n)), light, a);
    // A run of boards (or ribs of tin) between two uprights, each its own shade, so a wall isn't one flat colour.
    const strips = (P, len, col, n, tin) => {
      const N = Math.max(1, Math.round(len / (tin ? 0.018 : 0.026)));
      for (let i = 0; i < N; i++) {
        const r = noise(++bi), v = tin ? (i % 2 ? 1.08 : 0.88) + 0.05 * r : 0.84 + 0.26 * r, a = i / N, b = (i + 1) / N, c = col.map((q) => q * v);
        if (tin) { put(P(a, b), c, false, n); continue; }
        const g = 0.055 / N, [A, B, C, D2] = P(a, b - g), at = (u, k) => { const lo = A.map((q, j) => q + (B[j] - q) * u), hi = D2.map((q, j) => q + (C[j] - q) * u); return lo.map((q, j) => q + (hi[j] - q) * k); };
        const run = (k0, k1, m, u0 = 0, u1 = 1) => put([at(u0, k0), at(u1, k0), at(u1, k1), at(u0, k1)], c.map((q) => q * m), false, n);
        const k1 = 0.10 + 0.14 * noise(bi + 0.3), k2 = 0.45 + 0.4 * noise(bi + 0.6);   // stained at the foot, and bleached down from the top by the sun
        run(0, k1, 0.78); run(k1, k2, 0.96); run(k2, 1, 1.05);
        put(P(b - g, b), col.map((q) => q * 0.42), false, n);
        if (r > 0.62) { const u = 0.3 + 0.4 * noise(bi + 0.9), h = 0.3 + 0.4 * noise(bi + 0.2), p = [at(u - 0.05, h), at(u + 0.05, h), at(u + 0.03, h + 0.22), at(u - 0.02, h + 0.22)]; put(p.map((q) => q.map((w, j) => w + n[j] * 0.0004)), col.map((q) => q * 0.5), false, n); }
      }
    };
    const host = {
      mass, face: put,
      box: (x, y, hx, hy, z0, z1, p, roof) => {
        const c = PALS[p] || PALS.ty_reach_grey, big = (h) => (BOARDED.has(p) || RIBBED.has(p)) && z1 - z0 > 0.06 && h > 0.04, tin = RIBBED.has(p);
        for (const [n, h] of [[[0, 1, 0], hx], [[0, -1, 0], hx], [[1, 0, 0], hy], [[-1, 0, 0], hy]]) {
          const q = (u, v) => { const at = (k, z) => (n[1] ? [x - hx + 2 * hx * k, y + n[1] * hy, z] : [x + n[0] * hx, y - hy + 2 * hy * k, z]); return [at(u, z0), at(v, z0), at(v, z1), at(u, z1)]; };
          if (big(h)) strips(q, h * 2, c, n, tin); else put(q(0, 1), c, false, n);
        }
        if (roof) put([[x - hx, y - hy, z1], [x + hx, y - hy, z1], [x + hx, y + hy, z1], [x - hx, y + hy, z1]], c, false, [0, 0, 1]);
      },
      clad: (p, n, pal, kind) => {
        const c = PALS[pal] || PALS.ty_reach_rust, l = Math.hypot(...n), at = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), len = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]);
        strips((u, v) => [at(p[0], p[1], u), at(p[0], p[1], v), at(p[3], p[2], v), at(p[3], p[2], u)], len, c, n.map((v) => v / l), kind === 'wall');
      },
    };
    const K = reachKit(ctx, cam, { seed: 7, night: night ? 1 : 0, alpha, now, E, F, W3, host }), { slab, flat, tube, wire, glow, dn } = K;
    const WALLP = 'ty_reach_saloon', DARK = 'ty_reach_merc_dk', OFF = 'ty_reach_board', IRON = 'ty_reach_iron';
    const S = K.block(-HW, HW, -HL, HL);

    // 1) THE SHED IN BOARDS, a skirt of old tin round the foot of it, and the frame's posts outside.
    if (mass) {
      const e = 0.0022;
      for (const sx of [-1, 1]) strips((u, v) => { const a = -HL + 2 * HL * u, b = -HL + 2 * HL * v, x = sx * (HW + e); return [[x, a, 0.05], [x, b, 0.05], [x, b, WALL], [x, a, WALL]]; }, 2 * HL, PALS[WALLP], [sx, 0, 0]);
      strips((u, v) => { const a = -HW + 2 * HW * u, b = -HW + 2 * HW * v, y = -HL - e; return [[a, y, 0.05], [b, y, 0.05], [b, y, WALL], [a, y, WALL]]; }, 2 * HW, PALS[WALLP], [0, -1, 0]);
      for (const [a, b, z] of [[-HW, -DOOR_W, 0], [DOOR_W, HW, 0], [-DOOR_W, DOOR_W, DOOR_H]]) strips((u, v) => { const p = a + (b - a) * u, q = a + (b - a) * v, y = HL + e; return [[p, y, z], [q, y, z], [q, y, WALL], [p, y, WALL]]; }, b - a, PALS[WALLP], [0, 1, 0]);
      for (const sy of [-1, 1]) {   // the gables, boarded across
        const N = 5; for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N, y = sy * (HL + e), z = (t) => WALL + (RIDGE - WALL) * t, c = PALS[WALLP].map((v) => v * (0.86 + 0.22 * noise(300 + i))); put([[-HW * (1 - a), y, z(a)], [HW * (1 - a), y, z(a)], [HW * (1 - b), y, z(b)], [-HW * (1 - b), y, z(b)]], c, false, [0, sy, 0]); }
        for (const sx of [-1, 1]) flat([[0, sy * (HL + 0.026), RIDGE + 0.004], [sx * (HW + 0.026), sy * (HL + 0.026), WALL - 0.002], [sx * (HW + 0.026), sy * (HL + 0.026), WALL - 0.020], [0, sy * (HL + 0.026), RIDGE - 0.016]], [0, sy, 0], TRIM, null, 1, 0.2);   // barge boards
      }
      for (const sx of [-1, 1]) strips((u, v) => { const a = -HL + 2 * HL * u, b = -HL + 2 * HL * v, x = sx * (HW + 0.005); return [[x, a, 0], [x, b, 0], [x, b, 0.052], [x, a, 0.052]]; }, 2 * HL, PALS.ty_reach_rust, [sx, 0, 0], true);
      strips((u, v) => { const a = -HW + (HW - DOOR_W - 0.012) * u, b = -HW + (HW - DOOR_W - 0.012) * v, y = HL + 0.005; return [[a, y, 0], [b, y, 0], [b, y, 0.052], [a, y, 0.052]]; }, HW - DOOR_W, PALS.ty_reach_rust, [0, 1, 0], true);
    }
    for (const sx of [-1, 1]) for (const y of [-0.455, -0.235, -0.010]) slab(sx > 0 ? HW : -HW - 0.014, sx > 0 ? HW + 0.014 : -HW, y - 0.009, y + 0.009, 0, WALL - 0.004, DARK, true);
    for (const y of [0.215, 0.450]) slab(-HW - 0.014, -HW, y - 0.009, y + 0.009, 0, WALL - 0.004, DARK, true);
    for (const x of [-0.455, -DOOR_W - 0.024, DOOR_W + 0.016]) slab(x - 0.009, x + 0.009, HL, HL + 0.012, 0, x < -0.4 ? WALL : DOOR_H + 0.004, DARK, true);
    slab(-HW, HW, HL, HL + 0.013, WALL - 0.012, WALL + 0.002, DARK, true); slab(-HW, HW, -HL - 0.013, -HL, WALL - 0.012, WALL + 0.002, DARK, true);
    // tin: the ribs of the roof, the sheets let in for light, and three that came off something else
    { const on = (x, up = 0.003) => WALL + (RIDGE - WALL) * (1 - Math.abs(x) / HW) + up, q = (sx, x0, x1, y0, y1, c, l, up = 0.004) => flat([[sx * x0, y0, on(x0, up)], [sx * x1, y0, on(x1, up)], [sx * x1, y1, on(x1, up)], [sx * x0, y1, on(x0, up)]], [sx * (RIDGE - WALL), 0, HW], c, l, 1, 0.2);
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 26; k++) { const y = -HL - 0.02 + k * 0.0378; q(sx, 0.004, HW + 0.024, y, y + 0.016, k % 5 === 2 ? [112, 66, 44] : [146, 90, 60], null, 0.002); }
        for (const y of [-0.300, -0.060, 0.170]) if (sx < 0 || y < 0) q(sx, 0.110, 0.330, y, y + 0.070, [150, 152, 138], [226, 188, 124]);
      }
      q(-1, 0.300, 0.440, -0.160, -0.100, [98, 108, 114], null); q(-1, 0.050, 0.180, 0.330, 0.400, [140, 132, 118], null); q(1, 0.260, 0.400, -0.420, -0.350, [92, 104, 88], null); }

    // 2) THE NORTH WALL AND THE BACK, where the other roller is: a rig comes in this side and goes out that one.
    for (const u of [-0.345, -0.122, 0.102, 0.332]) S.win('w', u, 0.178, 0.236, 0.050, { lit: true, day: [92, 104, 108], light: [250, 208, 142], cols: 4, rows: 2, wood: DARK, bare: true });
    for (const u of [-0.345, -0.122]) S.win('e', u, 0.178, 0.236, 0.050, { lit: true, day: [104, 116, 118], light: [250, 208, 142], cols: 4, rows: 2, wood: DARK, bare: true });
    { slab(-DOOR_W - 0.016, DOOR_W + 0.016, -HL - 0.010, -HL, 0, DOOR_H + 0.014, DARK, true); const R = K.block(-DOOR_W, DOOR_W, -HL - 0.012, HL);
      for (let k = 0; k < 11; k++) R.pane('b', -HL - 0.0125, -DOOR_W, DOOR_W, k * DOOR_H / 11 + 0.001, (k + 1) * DOOR_H / 11 - 0.002, k % 2 ? [150, 142, 126] : [138, 130, 116], null, 1, 1);
      K.lean({ x0: -DOOR_W - 0.03, x1: DOOR_W + 0.03, y0: -0.496, y1: -HL, zHi: DOOR_H + 0.036, zLo: DOOR_H + 0.018, to: 'b', pal: 'ty_reach_rust' });
      S.door('b', 0.300, 0.030, 0.002, 0.150); S.lamp('b', -0.270, 0.190); S.win('b', -0.350, 0.100, 0.170, 0.045, { lit: true, wood: DARK }); }

    // 3) THE OFFICE: board, two storeys, its own squared front standing over the shed's roof. The way in is the
    //    staff door the shed draws; beside it the office window, with whoever's on nights behind the blind.
    const X1 = HW + OUT, Y1 = HL + OUT, O = K.block(OX, X1, OY, Y1);
    slab(OX, X1, OY, Y1, 0, OTOP, OFF, false);
    for (const [x, y] of [[OX, Y1], [X1, Y1], [X1, OY], [OX, OY]]) slab(x - 0.009, x + 0.009, y - 0.009, y + 0.006, 0, OTOP, DARK, true);
    for (const z of [F2, OTOP - 0.012]) slab(OX - 0.005, X1 + 0.005, OY - 0.005, Y1 + 0.005, z - 0.006, z + 0.006, DARK, false);
    slab(OX - 0.014, X1 + 0.010, Y1 - 0.016, Y1 + 0.004, OTOP - 0.004, 0.560, OFF, true);
    slab(OX - 0.022, X1 + 0.012, Y1 - 0.024, Y1 + 0.010, 0.560, 0.572, DARK, true);
    K.lean({ x0: OX - 0.012, x1: X1 + 0.010, y0: OY - 0.014, y1: Y1 - 0.016, zHi: OTOP + 0.046, zLo: OTOP + 0.004, to: 'b', pal: 'ty_reach_rust', n: 1 });
    O.win('f', 0.405, 0.062, 0.140, 0.052, { lit: true, spill: true, cols: 3, wood: DARK });
    for (const u of [0.305, 0.425]) O.win('f', u, F2 + 0.072, F2 + 0.166, 0.034, { lit: u < 0.4, spill: u < 0.4, shutters: [128, 58, 42], wood: DARK, ac: u > 0.4 });
    for (const [k, u] of [0.110, 0.255, 0.400].entries()) O.win('e', u, F2 + 0.072, F2 + 0.166, 0.036, { lit: k !== 1, wood: DARK });
    for (const u of [0.150, 0.345]) O.win('e', u, 0.070, 0.150, 0.046, { lit: true, cols: 3, wood: DARK });
    for (const u of [0.130, 0.330]) O.win('w', u, 0.366, 0.424, 0.030, { lit: true, wood: DARK });
    O.pane('f', O.at('f', 1), 0.334, 0.349, 0.066, 0.140, [206, 192, 156], null, 1, 1.2);                                                              // the rates, chalked, rubbed out, chalked
    for (let k = 0; k < 5; k++) O.pane('f', O.at('f', 2), 0.336, 0.347, 0.072 + k * 0.013, 0.076 + k * 0.013, [64, 58, 52], null, 1, 1.4);
    K.sign('OFFICE', CREAM, 'f', Y1 + 0.008, OX + 0.018, X1 - 0.022, OTOP + 0.012, 0.546, { font: 'western', solid: true, a: 0.85 });
    for (const u of [0.310, 0.430]) O.goose('f', u, 0.552, 0.032);

    // 4) THE NAME, painted on a board across the lintel, with lamps over it that mostly work.
    { const a = -0.345, b = 0.232, z0 = 0.256, z1 = 0.338, y = HL + 0.030; slab(a, b, HL, y, z0, z1, DARK, true); const N = K.block(a, b, HL, y);
      N.pane('f', N.at('f', 1), a + 0.006, b - 0.006, z0 + 0.006, z1 - 0.006, [66, 48, 36], null, 1, 1);
      K.sign(name, CREAM, 'f', y + 0.004, a + 0.014, b - 0.014, z0 - 0.004, z1 + 0.002, { font: 'western', solid: true });
      for (const u of [-0.270, -0.130, 0.010, 0.150]) N.goose('f', u, z1 + 0.004, 0.030, u > 0 && u < 0.1 ? '255,150,60' : '255,206,140'); }

    // 5) THE POLE by the road: the trade word both ways up and down it, and the arrow into the yard.
    { const x = -0.484, y0 = 0.262, y1 = 0.474, z0 = 0.700, z1 = 0.850;
      slab(x - 0.008, x + 0.008, 0.476, 0.492, 0, 0.930, IRON, true); for (const z of [z0 + 0.012, z1 - 0.018]) tube([x, 0.480, z], [x, y1 - 0.004, z], 0.004, 5, [70, 68, 66]);
      slab(x - 0.012, x + 0.012, y0, y1, z0, z1, DARK, true); wire([x, 0.484, 0.925], [x, y0 + 0.02, z1], 1, 'rgba(70,66,62,0.9)');
      const C = K.block(x - 0.012, x + 0.012, y0, y1);
      for (const sd of ['w', 'e']) {
        const d = sd === 'w' ? x - 0.012 : x + 0.012, e = sd === 'w' ? -1 : 1; C.pane(sd, C.at(sd, 1), y0 + 0.005, y1 - 0.005, z0 + 0.005, z1 - 0.005, [34, 28, 26], null, 1, 1);
        K.sign(word, '#ffb03a', sd, d + e * 0.004, y0 - 0.004, y1 + 0.004, z0 + 0.052, z1 - 0.004, { font: 'condensed' });
        K.sign('ALL NIGHT', CREAM, sd, d + e * 0.004, y0 + 0.030, y1 - 0.030, z0 + 0.006, z0 + 0.054, { font: 'condensed', solid: true });
        const q = 0.009; K.neon([[d + e * 0.005, y0 + q, z0 + q], [d + e * 0.005, y1 - q, z0 + q], [d + e * 0.005, y1 - q, z1 - q], [d + e * 0.005, y0 + q, z1 - q], [d + e * 0.005, y0 + q, z0 + q]], 'rgba(255,184,70,0.95)', 'rgb(255,170,50)', 1.6);
        glow(d + e * 0.05, (y0 + y1) / 2, (z0 + z1) / 2, '255,176,60', 12, 0.30, { air: true });
      }
      const y = 0.488, A = [[x + 0.008, 0.640], [-0.395, 0.640], [-0.352, 0.632], [-0.322, 0.606], [-0.312, 0.565], [-0.312, 0.500]];
      for (let i = 1; i < A.length; i++) tube([A[i - 1][0], y - 0.004, A[i - 1][1]], [A[i][0], y - 0.004, A[i][1]], 0.0035, 5, [64, 62, 60]);
      for (const o of [-0.009, 0.009]) K.neon(A.map(([u, v], i) => [u + (i > 3 ? o : 0), y + 0.002, v + (i > 3 ? 0 : o)]), ...CYAN, 2);
      K.neon([[-0.345, y + 0.002, 0.520], [-0.312, y + 0.002, 0.478], [-0.279, y + 0.002, 0.520]], ...CYAN, 2.4); glow(-0.312, y + 0.03, 0.520, '80,232,255', 9, 0.34, { air: true });
      if (!mass) blinkLight(ctx, cam, ...F(x, 0.484), 0.938, '255,60,50', now, 11, alpha, 1.2); }

    // 6) WHAT'S ABOUT: a charging post each side of the door, tyres and drums on the north side, and the roof's own clutter.
    for (const x of [-DOOR_W - 0.075, DOOR_W + 0.036]) K.charger(x, 0.487);
    for (let k = 0; k < 4; k++) tube([-0.400, 0.486, 0.004 + k * 0.012], [-0.400, 0.486, 0.014 + k * 0.012], 0.021, 12, [40, 38, 38], 'rubber', true);
    K.barrel(-0.350, 0.487, 0, { r: 0.012, h: 0.044, col: [150, 62, 42] });
    K.dish(OX + 0.045, OY + 0.070, OTOP + 0.010, 0.560, 0.034, 2.4); K.condenser(OX + 0.150, OY + 0.120, OTOP + 0.018, 0.034, 0.028, 0.044);
    K.aerial(X1 - 0.030, OY + 0.050, OTOP + 0.010, 0.770, { bars: 3, w: 0.030, guys: [[OX + 0.02, Y1 - 0.03, 0.565]] });
    for (const x of [OX - 0.010, X1 - 0.006]) K.camera(x, Y1 + 0.004, 0.196, x < 0.3 ? -0.5 : 0.3, 0.86);
    S.drift('w', -0.10, 0.44, 0.028, 5);
    if (dn && !mass) glow(0, HL + 0.05, 0.03, '255,214,160', 16, 0.22);
  },
};
