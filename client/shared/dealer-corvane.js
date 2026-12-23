// CORVANE'S DEALERSHIP: its plan, its cars and the fixed pieces of its two halls, for dealer-display.js DEALERSHIPS.
// The building is docs/proposals/corvane-dealership.md; its GLASS arm is
// client/game/js/panels/glass/models/dealership-corvane.js and its rooms are laid out by scripts/content/corvane-dealership.mjs.
//
// THE SHAPE. One black plate lies on the ground at one end and climbs in a straight line, 35 m long, to a point over
// the street corner at the other. A warplane hangs in the low end, nose down, and the cars stand in the high end.
//
// THE FRAME is the arm's: tile units (about 18 m), +y out of the street door, +x along the front toward the point, and
// 0,0 the middle of the FACADE's tile. The building runs onto the tile behind it on the -x side, so x goes down to -1.46.
//
// ⚠ THE DIVE HALL IS DRAWN BY THE ROOM TOO. Standing in a building, GLASS takes that whole storey out of the model
//    (freelook-view.js insideCut), so what you see through the glass wall from the show floor is these pieces, not the
//    arm. They're in the one list with the show floor's for that reason. The hall itself has no room and no way in.

const K = (c, m) => c.map((v) => Math.min(255, Math.round(v * m)));
const VIOLET = [160, 150, 255];
// the same light after dark, stronger in colour: GLASS dims a flat at night unless it's this saturated (gl/context.js litSat)
const LIT_VIOLET = [134, 112, 255];

// ── THE SHELL ───────────────────────────────────────────────────────────────────────────────
// The knife edge along the front, from the toe on the ground to the tip over the corner, and the roof plate behind it:
// two flat facets meeting along the fold from TB to K. `t` is how thick the plate is.
const TOE = [-1.46, 0.40, 0], TIP = [0.485, 0.480, 0.640], TB = [-1.30, -0.425, 0], XK = -0.24;
const edgeAt = (x) => { const k = (x - TOE[0]) / (TIP[0] - TOE[0]); return [x, TOE[1] + (TIP[1] - TOE[1]) * k, TIP[2] * k]; };
const KF = edgeAt(XK), KB = [XK, -0.425, 0.315];
const planeOf = (a, b, c) => {
  const u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => c[i] - a[i]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return (x, y) => a[2] - (n[0] * (x - a[0]) + n[1] * (y - a[1])) / n[2];
};
const roofA = planeOf(TOE, KF, TB), roofB = planeOf(TB, KF, KB);
const roofZ = (x, y) => Math.min(roofA(x, y), roofB(x, y));
// the fold's y at x
const foldY = (x) => TB[1] + (KF[1] - TB[1]) * (x - TB[0]) / (KF[0] - TB[0]);

export const CORVANE_PLAN = {
  tileM: 18,
  x0: -0.22, x1: 0.40,           // the glass wall onto the dive hall, and the inner face of the wall on the side street
  yFront: 0.36, yBack: -0.22,    // the front glass and the back wall's face
  floor: 0.012, ceil: 0.385,
  doorX: 0.305, doorHalf: 0.048,
  liftX: 0.300,                  // the lift's doors in the back wall, straight in from the street door
  sideGlass: 0.150,              // the corner glass on the side street runs from the front back to this y
  tables: {
    a: { at: [-0.062, 0.196], nose: [0.60, 0.80], r: 0.146, h: 0.013 },
    b: { at: [0.135, 0.030], nose: [-0.45, 0.893], r: 0.088, h: 0.013 },
  },
  // The Shrike, held in the dive under the plate. `z` is its lowest point before it's pitched.
  hung: [{ bay: 'hung', at: [-0.622, 0.020], z: 0.082, nose: [-1, 0], pitch: -0.215, roll: -0.12 }],
  desk: [-0.095, -0.128],
  shell: { toe: TOE, tip: TIP, tb: TB, kf: KF, kb: KB, xk: XK, t: 0.022, roof: 0.420, yBackWall: -0.405, frames: [-1.12, -0.90, -0.68, -0.46] },
};
export const corvaneShell = { edgeAt, roofZ, roofA, roofB, foldY };

// The dart every stand is cut to, about its middle, nose first: [fore, right] as shares of the stand's radius.
const DART = [[1.04, 0], [0.30, 0.60], [-0.74, 0.60], [-1.0, 0.32], [-1.0, -0.32], [-0.74, -0.60], [0.30, -0.60]];

function build(B, emblem) {
  const P = CORVANE_PLAN, S = P.shell, { x0, x1, yFront: yF, yBack: yB, floor: z0, ceil: z1 } = P, yW = S.yBackWall, t = S.t;
  const M = {
    skin: { c: [30, 30, 35], lit: [27, 26, 34], m: 'satin' }, black: { c: [17, 17, 20], lit: [15, 15, 19], m: 'gloss' },
    edge: { c: [44, 44, 51], lit: [44, 43, 54], m: 'steel' }, stone: { c: [27, 27, 31], lit: [29, 28, 36], m: 'gloss' },
    dark: { c: [10, 10, 12], lit: [9, 9, 12], m: 'matte' }, mark: { c: [96, 96, 108], lit: [128, 124, 150], m: 'steel' },
    line: { c: K(VIOLET, 0.92), lit: LIT_VIOLET, m: 'glow', glow: true }, lamp: { c: [226, 224, 240], lit: [246, 243, 255], m: 'glow', glow: true },
    // the top of a stand, a sheet of light: a black car on a black floor has no shape without it
    bed: { c: [84, 74, 140], lit: [140, 122, 232], m: 'glow', glow: true },
  };
  // The wash: a wall lit from its foot, in bands from `k` 1 at the floor to 0 where it's gone back to black. It's what a
  // black aeroplane is seen against.
  // ⚠ The night colour stays well over the day one in brightness: that gap is how GLASS knows a flat is lit after dark
  //   (gl/context.js vLitN), and without it the wash is dimmed with the street.
  const wash = (k) => { const n = [146, 126, 255].map((v) => v * (0.14 + 0.86 * k)); return { c: n.map((v) => Math.round(10 + v * 0.52)), lit: n.map(Math.round), m: 'glow', glow: true }; };
  const X = [1, 0, 0], nX = [-1, 0, 0], Y = [0, 1, 0], nY = [0, -1, 0], Z = [0, 0, 1], nZ = [0, 0, -1];
  const under = (x, y) => roofZ(x, y) - t;             // the soffit over the dive hall
  const xLow = (y) => { let a = TB[0] - 0.2, b = XK; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (under(m, y) > z0) b = m; else a = m; } return b; };   // where the soffit meets the floor

  // ── THE DIVE HALL ────────────────────────────────────────────────────────────────────────
  const fLow = xLow(yF), bLow = xLow(yW), e = 0.0008;
  B.poly([[fLow, yF, z0 + e], [bLow, yW, z0 + e], [x0, yW, z0 + e], [x0, yF, z0 + e]], Z, M.stone);
  // its back wall, washed from the floor: each band is a slice of the triangle, so the light climbs with the plate
  { const N = 9, top = under(x0, yW), at = (x) => (x <= bLow ? 0 : (x - bLow) / (x0 - bLow));
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N, k = Math.pow(1 - (i + 0.5) / N, 1.15), zq = (x, t2) => z0 + (top - z0) * at(x) * t2;
      B.poly([[bLow, yW, z0], [x0, yW, zq(x0, a)], [x0, yW, zq(x0, b)]], Y, wash(k));
    }
  }
  // the soffit, a facet either side of the fold, out to the knife edge. It's washed too, brightest where the plate comes
  // out of the ground and black by the time it's over the show floor, so the Shrike is a black shape from any side
  { const xb = TB[0] + (yF - TB[1]) / (KF[1] - TB[1]) * (KF[0] - TB[0]), p = (x, y) => [x, y, under(x, y)];
    // where the fold comes out of the floor
    let lo = TB[0], hi = xb; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (under(m, foldY(m)) > z0) hi = m; else lo = m; }
    const s0 = Math.max(bLow, hi, fLow) + 0.03, N = 7, fy = (x) => Math.max(yW, Math.min(yF, foldY(x))), kOf = (i) => 0.78 * Math.pow(1 - (i + 1) / (N + 1), 1.1);
    B.poly([p(fLow, yF), p(hi, foldY(hi)), p(s0, fy(s0)), p(s0, yF)], nZ, wash(0.78)); B.poly([p(hi, foldY(hi)), p(bLow, yW), p(s0, yW), p(s0, fy(s0))], nZ, wash(0.70));
    for (let i = 0; i < N; i++) {
      const a = s0 + (x0 - s0) * i / N, b = s0 + (x0 - s0) * (i + 1) / N;
      if (yF - fy(a) > 0.002) B.poly([p(a, fy(a)), p(b, fy(b)), ...(yF - fy(b) > 0.002 ? [p(b, yF)] : b > xb ? [p(xb, yF)] : []), p(a, yF)], nZ, wash(kOf(i)));
      B.poly([p(a, yW), p(b, yW), p(b, fy(b)), ...(b > xb && a < xb ? [p(xb, yF)] : []), p(a, fy(a))], nZ, wash(kOf(i) * 0.86));
    }
  }
  // the end wall either side of the pane onto the show floor, and the lid over it
  B.poly([[x0, yW, z0], [x0, yB, z0], [x0, yB, under(x0, yB)], [x0, yW, under(x0, yW)]], nX, M.skin);
  for (const [s, n] of [[-0.0012, nX], [0.0012, X]]) B.poly([[x0 + s, yB, under(x0, yB)], [x0 + s, yF, under(x0, yF)], [x0 + s, yF, Math.max(z1, under(x0, yF))], [x0 + s, yB, z1]], n, M.black);
  // FRAMES OF LIGHT, one after another down the hall, each cut by the plate over it, so the dive has a measure
  const w = 0.0016;
  for (const x of S.frames) {
    const yf = Math.max(yW, Math.min(yF, foldY(x)));
    for (const [a, b] of [[yW, yf], [yf, yF]]) if (b - a > 0.01) B.poly([[x - w, a, under(x - w, a) - e], [x + w, a, under(x + w, a) - e], [x + w, b, under(x + w, b) - e], [x - w, b, under(x - w, b) - e]], nZ, M.line);
    if (under(x, yW) > z0 + 0.01) B.poly([[x - w, yW + e, z0], [x + w, yW + e, z0], [x + w, yW + e, under(x + w, yW)], [x - w, yW + e, under(x - w, yW)]], Y, M.line);
    B.poly([[x - w, yW, z0 + 2 * e], [x + w, yW, z0 + 2 * e], [x + w, yF - 0.01, z0 + 2 * e], [x - w, yF - 0.01, z0 + 2 * e]], Z, M.line);
    // the mullion the frame ends on, a black fin edge-on to the street
    if (under(x, yF) > z0 + 0.03) B.box([x, yF - 0.006, (z0 + under(x, yF)) / 2], [0.0022, 0.008, (under(x, yF) - z0) / 2], M.dark, 'tu');
  }
  // the two hangers off the plate, onto the wing roots
  { const H = P.hung[0]; for (const f of [-0.10, 0.10]) { const x = H.at[0] + f, y = H.at[1], za = H.z + 0.075 + f * 0.18, zb = under(x, y); if (zb > za) B.box([x, y, (za + zb) / 2], [0.0022, 0.0022, (zb - za) / 2], M.edge, 'tu'); } }

  // ── THE SHOW FLOOR ───────────────────────────────────────────────────────────────────────
  // A stand is a dart of black glass the way its car points, its sides cut in under it and lit from beneath, with
  // the same dart in light on the ceiling over it.
  for (const T of Object.values(P.tables)) {
    const [nx, ny] = T.nose, at = ([f, g], k = 1) => [T.at[0] + (nx * f - ny * g) * T.r * k, T.at[1] + (ny * f + nx * g) * T.r * k];
    const top = z0 + T.h, N = DART.length, q = (pt, z) => [pt[0], pt[1], z];
    B.poly(DART.map((d) => q(at(d), top)), Z, M.black); B.poly(DART.map((d) => q(at(d, 0.93), top + e)), Z, M.bed);
    for (let i = 0; i < N; i++) {
      const a = DART[i], b = DART[(i + 1) % N], mx = (at(a)[0] + at(b)[0]) / 2 - T.at[0], my = (at(a)[1] + at(b)[1]) / 2 - T.at[1], n = [mx, my, 0];
      B.poly([q(at(a), top), q(at(b), top), q(at(b, 0.93), z0 + 0.0045), q(at(a, 0.93), z0 + 0.0045)], n, M.edge);
      B.poly([q(at(a, 0.93), z0 + 0.0045), q(at(b, 0.93), z0 + 0.0045), q(at(b, 0.93), z0), q(at(a, 0.93), z0)], n, M.line);
      B.poly([q(at(a, 0.965), top + e), q(at(b, 0.965), top + e), q(at(b, 0.945), top + e), q(at(a, 0.945), top + e)], Z, M.line);
      B.poly([q(at(a, 0.86), z1 - 0.004), q(at(b, 0.86), z1 - 0.004), q(at(b, 0.825), z1 - 0.004), q(at(a, 0.825), z1 - 0.004)], nZ, M.lamp);
    }
  }
  // THE BACK WALL carries the building's own line across it at the building's own slope: over the line a black slab
  // stands proud of the wall, and the light is in the shadow under it.
  { const s = TIP[2] / (TIP[0] - TOE[0]), za = 0.150, zl = (x) => za + (x - x0) * s, d = 0.012, xe = P.liftX - 0.075;
    B.poly([[x0, yB + d, zl(x0)], [xe, yB + d, zl(xe)], [xe, yB + d, z1], [x0, yB + d, z1]], Y, M.black);
    B.poly([[x0, yB, zl(x0)], [xe, yB, zl(xe)], [xe, yB + d, zl(xe)], [x0, yB + d, zl(x0)]], nZ, M.dark);
    B.poly([[xe, yB, zl(xe)], [xe, yB + d, zl(xe)], [xe, yB + d, z1], [xe, yB, z1]], X, M.edge);
    B.poly([[x0, yB + e, zl(x0) - 0.0065], [xe, yB + e, zl(xe) - 0.0065], [xe, yB + e, zl(xe) - 0.0025], [x0, yB + e, zl(x0) - 0.0025]], Y, M.line);
    // and under the line the wall is washed from its foot, as the dive hall's is
    for (let i = 0; i < 6; i++) { const a = i / 6, b = (i + 1) / 6, q = (x, t2) => z0 + (zl(x) - 0.007 - z0) * t2; B.poly([[x0, yB + e * 0.5, q(x0, a)], [xe, yB + e * 0.5, q(xe, a)], [xe, yB + e * 0.5, q(xe, b)], [x0, yB + e * 0.5, q(x0, b)]], Y, wash(0.66 * Math.pow(1 - (i + 0.5) / 6, 1.25))); }
    // the maker's emblem cut in the slab, steel on black
    const k = 0.056, cx = P.desk[0], cz = 0.292;
    emblem.forEach((g, i) => B.poly(g.p.map(([u, v]) => [cx + u * k, yB + d + 0.0006 + 0.0006 * i / emblem.length, cz + v * k]), Y, g.tone === 'field' ? M.black : M.mark));
  }
  // The desk's front: one black plate leaning out over a line of light (the desk behind it is the room's own).
  { const [dx, dy] = P.desk, hx = 0.090, zt = z0 + 0.0600, yb = dy + 0.026, yf = dy + 0.040;
    B.poly([[dx - hx, yb, z0 + 0.003], [dx + hx, yb, z0 + 0.003], [dx + hx, yf, zt], [dx - hx, yf, zt]], Y, M.black);
    for (const [s, n] of [[-1, nX], [1, X]]) B.poly([[dx + s * hx, yb, z0 + 0.003], [dx + s * hx, yf, zt], [dx + s * hx, dy - 0.022, zt], [dx + s * hx, dy - 0.022, z0 + 0.003]], n, M.black);
    B.poly([[dx - hx, yf, zt], [dx + hx, yf, zt], [dx + hx, yf - 0.010, zt + e], [dx - hx, yf - 0.010, zt + e]], Z, M.edge);
    B.poly([[dx - hx, yb + 0.001, z0 + e], [dx + hx, yb + 0.001, z0 + e], [dx + hx, yb + 0.001, z0 + 0.003], [dx - hx, yb + 0.001, z0 + 0.003]], Y, M.line);
  }
  // The lift's opening: a black reveal with one line up the side of it and across the head.
  { const lx = P.liftX, h = 0.068, zt = z0 + 0.150, d = 0.010;
    for (const s of [-1, 1]) B.box([lx + s * (h + 0.004), yB + d / 2, (z0 + zt + 0.008) / 2], [0.004, d / 2, (zt + 0.008 - z0) / 2], M.black, 'bu');
    B.box([lx, yB + d / 2, zt + 0.004], [h, d / 2, 0.004], M.black, 'bew');
    B.poly([[lx - h, yB + d + e, zt + 0.0012], [lx + h, yB + d + e, zt + 0.0012], [lx + h, yB + d + e, zt + 0.0032], [lx - h, yB + d + e, zt + 0.0032]], Y, M.line);
  }
  // One line round the foot of the side wall, and one up the corner where the glass stops.
  B.poly([[x1 - e, yB, z0 + 0.003], [x1 - e, P.sideGlass, z0 + 0.003], [x1 - e, P.sideGlass, z0 + 0.0052], [x1 - e, yB, z0 + 0.0052]], nX, M.line);
  void nY;
  return B.list;
}

export const CORVANE = {
  maker: 'Corvane Aerospace',
  plan: CORVANE_PLAN,
  // one of each on the floor: a Merlin and a Swift. The Shrike isn't stock, it's the display.
  cars: {
    // All three in the house colours, black with a violet line. `parts` repaints a mesh's fixed slots by name, the
    // running lights with it. (The Merlin's is its own factory paint, Nero.)
    merlin: { cls: 'merlin', metres: 4.6, lamp: 1.6, indoor: 4, livery: { base: '#121214', trim: '#a896ff', finish: 'flake', pattern: 'factory', variant: 'nero' } },
    swift: { cls: 'swift', metres: 2.7, lamp: 1.4, indoor: 2.5, livery: { base: '#121214', trim: '#a896ff', finish: 'flake', pattern: 'solid', parts: { white: '#a896ff', led: '#baa8ff', glow: '#baa8ff', jet: '#8a70ff', jetcore: '#cbbcff', coil: '#7a62e8', lcd: '#a896ff', gold: '#4a4a54', stripe: '#a896ff' } } },
    shrike: { cls: 'divebomber', metres: 11, clean: true, indoor: 5, livery: { base: '#1a1a20', trim: '#a896ff', finish: 'satin', pattern: 'solid', variant: '2076', parts: { belly: '#2e2e38', led: '#baa8ff', glow: '#8a70ff', formation: '#a896ff', navR: '#baa8ff', beacon: '#a896ff', hazard: '#a896ff', lensRed: '#a896ff' } } },
  },
  bays: [
    { where: 'a', maker: 'Corvane', car: 'merlin' },
    { where: 'b', maker: 'Corvane', car: 'swift' },
    { where: 'hung', maker: 'Corvane', car: 'shrike' },
  ],
  style: { line: VIOLET, lit: LIT_VIOLET, glow: [186, 176, 255], glowDim: [70, 64, 110] },
  build,
};

// THE ROOF PAD'S OWN PIECES: the two blades round it, for the room up there. Standing on the pad, the storey you're
// on is cut out of the building's model (freelook-view.js insideCut), and the blades went with it. `yFront` and `floor`
// are where scripts/content/corvane-dealership.mjs stands the pad room; the pieces are where the arm draws them.
function buildRoof(B) {
  const zr = CORVANE_PLAN.shell.roof, k = zr / TIP[2], D0 = [TOE[0] + (TIP[0] - TOE[0]) * k, TOE[1] + (TIP[1] - TOE[1]) * k, zr], DC = [0.434, 0.395, zr], S1 = [0.452, -0.425, zr + 0.004], SI = [0.434, -0.425, zr];
  const wall = { c: [25, 25, 29], lit: [24, 23, 31], m: 'matte' }, line = { c: K(VIOLET, 0.92), lit: LIT_VIOLET, m: 'glow', glow: true }, w = 0.0042;
  const low = (p) => [p[0], p[1], p[2] - w];
  B.poly([D0, TIP, DC], [0, -1, 0.3], wall); B.poly([TIP, S1, SI, DC], [-1, 0, 0.3], wall);
  B.poly([D0, TIP, [TIP[0], TIP[1], zr]], [0, 1, 0], wall); B.poly([TIP, S1, [S1[0], S1[1], zr], [TIP[0], TIP[1], zr]], [1, 0, 0], wall);
  for (const [a, b, n, e] of [[D0, TIP, [0, 1, 0], [0, 0.0012]], [TIP, S1, [1, 0, 0], [0.0012, 0]]]) {
    const o = (p, q) => [p[0] + e[0] * q, p[1] + e[1] * q, p[2]];
    B.poly([o(a, 1), o(b, 1), o(low(b), 1), o(low(a), 1)], n, line); B.poly([o(a, -1), o(b, -1), o(low(b), -1), o(low(a), -1)], n.map((v) => -v), line);
  }
  return B.list;
}
export const CORVANE_ROOF = { maker: CORVANE.maker, plan: { tileM: 18, x0: -0.222, x1: 0.398, yFront: 0.3778, floor: 0.42389, tables: {} }, bays: [], cars: {}, style: CORVANE.style, build: buildRoof };
