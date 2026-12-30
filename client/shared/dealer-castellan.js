// CASTELLAN'S DEALERSHIP: its plan, its cars and the fixed pieces of its hall, for dealer-display.js DEALERSHIPS.
// The building is docs/proposals/carriage-house.md; its GLASS arm is
// client/game/js/panels/glass/models/dealership-castellan.js and its rooms are laid out by scripts/content/carriage-house.mjs.
//
// THE SHAPE. A coachbuilder's carriage house in pale stone: deep round-headed arches on two streets with green doors
// and brass in them, and a square stone keep on the corner, which is the tower off the maker's badge.
//
// THE FRAME is the arm's: tile units (about 18 m), +y out of the street door, -x the other street, +x the party wall.
//
// THE CAR IS NAMED ONCE, here (`CAR`), and everything written about it calls it "the coupe".

const CAR = 'regent';
const K = (c, m) => c.map((v) => Math.min(255, Math.round(v * m)));
const GLOW = [255, 214, 148];

// ── THE ARCHES ──────────────────────────────────────────────────────────────────────────────
// `c` the middle along the wall, `h` half its width, `spring` where the curve starts; its crown is spring + h. The two
// big ones on each street are the same arch, and the door's is narrower and springs higher, so every crown is level.
const CROWN = 0.292;
const arch = (c, h, o) => ({ c, h, spring: CROWN - h, crown: CROWN, ...o });
export const CASTELLAN_PLAN = {
  tileM: 18,
  x0: -0.40, x1: 0.40, yFront: 0.36, yBack: -0.20,
  floor: 0.012, ceil: 0.385,
  doorX: 0.320, doorHalf: 0.045, doorTop: 0.146,
  liftX: 0.300,
  arches: { f: [arch(-0.105, 0.096), arch(0.118, 0.096), arch(0.320, 0.058, { door: true })], w: [arch(0.116, 0.096), arch(-0.100, 0.096)] },
  keep: { at: [-0.338, 0.346], r: 0.112 },          // the tower: its middle and half its width
  tables: {
    a: { at: [-0.205, 0.185], nose: [-0.62, 0.785], r: 0.148, h: 0.012 },
    b: { at: [0.078, 0.212], nose: [0.36, 0.933], r: 0.100, h: 0.012 },
  },
  desk: [0.040, -0.128],
  hearth: -0.200,                                   // the chimneypiece's middle on the back wall
};

// What's left of a wall panel round an arch: convex pieces [[u, z], ...] filling u c-w..c+w from the spring up to
// `top`, less the arch's own curve at radius `r`. `n` straight runs to a side.
export function archSpandrel(a, top, w = a.h, r = a.h, n = 7) {
  const out = [];
  const at = (i) => { const t = i / n * Math.PI / 2; return [Math.cos(t) * r, Math.sin(t) * r]; };
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const [x0, z0] = at(i), [x1, z1] = at(i + 1);
    if (!i && w > r) out.push([[a.c + s * r, a.spring], [a.c + s * w, a.spring], [a.c + s * w, top], [a.c + s * r, top]]);
    out.push([[a.c + s * x0, a.spring + z0], [a.c + s * x0, top], [a.c + s * x1, top], [a.c + s * x1, a.spring + z1]]);
  }
  return out;
}
// The band round an arch between two radii: [[u, z] x 4] a stone, `n` of them over the curve.
export function archBand(a, r0, r1, n = 14) {
  return Array.from({ length: n }, (_, i) => {
    const p = (r, k) => { const t = k / n * Math.PI; return [a.c + Math.cos(t) * r, a.spring + Math.sin(t) * r]; };
    return [p(r0, i), p(r1, i), p(r1, i + 1), p(r0, i + 1)];
  });
}

function build(B, emblem) {
  const P = CASTELLAN_PLAN, { x0, x1, yFront: yF, yBack: yB, floor: z0, ceil: z1 } = P, e = 0.0010;
  const X = [1, 0, 0], nX = [-1, 0, 0], Y = [0, 1, 0], nY = [0, -1, 0], Z = [0, 0, 1], nZ = [0, 0, -1];
  const S = {
    green: { c: [26, 66, 47], lit: [38, 88, 62], m: 'satin' }, deep: { c: [18, 47, 34], lit: [27, 64, 46], m: 'satin' },
    oak: { c: [112, 74, 42], lit: [146, 98, 56], m: 'satin' }, oakDk: { c: [78, 50, 29], lit: [102, 66, 38], m: 'satin' },
    brass: { c: [196, 156, 82], lit: [236, 192, 106], m: 'steel' }, stone: { c: [214, 204, 182], lit: [236, 222, 192], m: 'matte' },
    reveal: { c: [164, 156, 140], lit: [92, 86, 76], m: 'matte' },
    dark: { c: [18, 17, 16], lit: [18, 17, 16], m: 'matte' }, cream: { c: [232, 224, 204], lit: [246, 236, 210], m: 'satin' },
    lamp: { c: [255, 236, 196], lit: [255, 238, 200], m: 'glow', glow: true }, line: { c: K(GLOW, 0.9), lit: GLOW, m: 'glow', glow: true },
    ember: { c: [214, 92, 30], lit: [255, 128, 44], m: 'glow', glow: true },
  };
  const paint = (c, m = 'satin') => ({ c, lit: c.map((v) => Math.min(255, Math.round(v * 1.15 + 6))), m });
  // a flat on a wall: 'k' the back wall, 'p' the party wall, 'f' the front from inside, 'w' the side street's from inside
  const WALL = { k: [(u, z, o) => [u, yB + o, z], Y], p: [(u, z, o) => [x1 - o, u, z], nX], f: [(u, z, o) => [u, yF - o, z], nY], w: [(u, z, o) => [x0 + o, u, z], X] };
  const on = (w, pts, o, s) => { const [at, n] = WALL[w]; B.poly(pts.map(([u, z]) => at(u, z, o)), n, s); };
  const pane = (w, u0, u1, za, zb, o, s) => on(w, [[u0, za], [u1, za], [u1, zb], [u0, zb]], o, s);

  // ── THE ARCHES, FROM INSIDE. The room's windows are square-headed holes; these fill the corners, so an arch is an
  // arch from both sides, and hang the green joinery in it.
  for (const w of ['f', 'w']) for (const a of P.arches[w]) {
    // the door's joinery stands 5 cm off the wall, flush with the casing round its leaves
    const o1 = a.door ? 0.0030 : 1.2 * e, o2 = a.door ? 0.0036 : 2 * e;
    for (const q of archSpandrel(a, a.crown + 0.004, a.h + 0.004)) on(w, q, e, S.stone);
    // the same corners from the street: the arch's stone, and not the back of the plaster
    { const [at, n] = WALL[w]; for (const q of archSpandrel(a, a.crown + 0.004, a.h + 0.004, a.h, 4)) B.poly(q.map(([u, z]) => at(u, z, 0.0004)), n.map((v) => -v), S.reveal); }
    for (const q of archBand(a, a.h - 0.0045, a.h + 0.0005)) on(w, q, o2, S.green);
    const bar = (u0, u1, za, zb) => pane(w, u0, u1, za, zb, o2, S.green), zs = a.spring;
    for (const s of [-1, 1]) bar(...(s < 0 ? [a.c - a.h, a.c - a.h + 0.0045] : [a.c + a.h - 0.0045, a.c + a.h]), z0, zs);
    // the door's arch is shut over its head, as it is on the street side (the arm's section 5): a panel up to the spring
    // and frosted glass in the fan, over the clear glass the room has there
    if (a.door) {
      // the panel comes down to the head the room itself puts over a sliding street door (2.29 m, room-mesh.js), and that
      // steel frame is cased in the house green out to the arch, with a brass line on its head
      const M = 1 / P.tileM, hw = 0.81 * M, dh = z0 + 2.05 * M, zh = z0 + 2.29 * M, out = 0.025 * M;
      const zt = zh + 0.006; bar(a.c - a.h, a.c + a.h, zh - 0.0005, zt);
      for (const s of [-1, 1]) B.box([a.c + s * (hw + a.h) / 2, yF - out, (z0 + dh) / 2], [(a.h - hw) / 2, out, (dh - z0) / 2], S.green, 'f');
      B.box([a.c, yF - out, (dh + zh) / 2], [a.h, out, (zh - dh) / 2], S.green, 'f');
      pane(w, a.c - hw, a.c + hw, dh + 0.0058, dh + 0.0070, 2 * out + 0.0010, S.brass);
      pane(w, a.c - a.h, a.c + a.h, zt, zs, o1, S.deep); pane(w, a.c - a.h + 0.009, a.c + a.h - 0.009, zt + 0.007, zs - 0.009, (o1 + o2) / 2, S.green);
      for (const q of archBand(a, 0.0001, a.h, 10)) on(w, q.filter((p, i) => i !== 3), o1, S.cream);
    }
    bar(a.c - a.h, a.c + a.h, zs - 0.0025, zs + 0.0025);                                   // the transom at the spring
    // the fan over it: three bars out of a half round
    const r0 = a.h * 0.30;
    for (const q of archBand(a, r0 - 0.0014, r0 + 0.0014, 8)) on(w, q, o2, S.green);
    for (const k of [0.25, 0.5, 0.75]) { const c = Math.cos(k * Math.PI), s = Math.sin(k * Math.PI), t = 0.0013; on(w, [[a.c + c * r0 - s * t, zs + s * r0 + c * t], [a.c + c * r0 + s * t, zs + s * r0 - c * t], [a.c + c * a.h * 0.98 + s * t, zs + s * a.h * 0.98 - c * t], [a.c + c * a.h * 0.98 - s * t, zs + s * a.h * 0.98 + c * t]], o2, S.green); }
  }

  // ── THE PANELLING: green, 2.5 m high, a raised panel in each bay, a brass bead along the top.
  const zP = z0 + 0.142;
  const panel = (w, u0, u1, za = z0 + 0.016, zb = zP - 0.012) => { pane(w, u0, u1, za, zb, 0.0022, S.deep); pane(w, u0 + 0.0045, u1 - 0.0045, za + 0.0045, zb - 0.0045, 0.0034, S.green); };
  const run = (w, a, b, n) => {
    pane(w, a, b, z0, zP, 0.0012, S.green); pane(w, a, b, zP, zP + 0.0035, 0.0040, S.oak); pane(w, a, b, zP - 0.0035, zP - 0.0018, 0.0030, S.brass);
    const d = (b - a) / n; for (let i = 0; i < n; i++) panel(w, a + i * d + 0.007, a + (i + 1) * d - 0.007);
  };
  run('k', x0, P.hearth - 0.082, 1); run('k', P.hearth + 0.082, P.liftX - 0.080, 4); run('k', P.liftX + 0.080, x1, 1);
  run('p', yB, -0.168, 1); run('p', -0.100, yF, 5);   // the staff door's between them

  // ── THE TURNTABLES: round, end-grain oak with a brass rim let into the stone, and a dark gap the car turns in.
  for (const t of Object.values(P.tables)) {
    const N = 28, p = (r, i, z) => { const a = i / N * Math.PI * 2; return [t.at[0] + Math.cos(a) * r, t.at[1] + Math.sin(a) * r, z]; }, top = z0 + t.h;
    for (let i = 0; i < N; i++) {
      const a = (i + 0.5) / N * Math.PI * 2, n = [Math.cos(a), Math.sin(a), 0], ring = (r0, r1, z, s) => B.poly([p(r0, i, z), p(r1, i, z), p(r1, i + 1, z), p(r0, i + 1, z)], Z, s);
      B.poly([p(t.r, i, z0), p(t.r, i + 1, z0), p(t.r, i + 1, top), p(t.r, i, top)], n, S.oakDk);
      ring(t.r * 0.955, t.r, top, S.brass); ring(t.r * 0.90, t.r * 0.955, top, S.oakDk); ring(t.r * 0.885, t.r * 0.90, top, S.brass);
    }
    // the boards, run across the way the car points
    const R = t.r * 0.885, n = 9, [nx, ny] = t.nose;
    for (let i = 0; i < n; i++) {
      const f0 = -R + 2 * R * i / n, f1 = -R + 2 * R * (i + 1) / n - 0.0009, q = (f, s) => { const g = s * Math.sqrt(Math.max(0, R * R - f * f)); return [t.at[0] + nx * f - ny * g, t.at[1] + ny * f + nx * g, top]; };
      const fm = (f0 + f1) / 2; B.poly([q(f0, -1), q(fm, -1), q(f1, -1), q(f1, 1), q(fm, 1), q(f0, 1)].filter((v, j, l) => { const w = l[(j + l.length - 1) % l.length]; return Math.hypot(v[0] - w[0], v[1] - w[1]) > 1e-5; }), Z, i % 2 ? S.oak : paint([100, 65, 37]));
    }
  }

  // ── THE ROOF: four oak trusses across the hall, each on a pair of braces off the piers, and brass lamps hung off them.
  const TR = [-0.336, -0.214, 0.0075, 0.238], zt = z1 - 0.026;
  for (const x of TR) {
    B.box([x, (yB + yF) / 2, z1 - 0.013], [0.0065, (yF - yB) / 2 - 0.001, 0.0125], S.oak, 'tfb');
    for (const [y, s] of [[yB, 1], [yF, -1]]) {
      if (s > 0 && Math.abs(x - P.hearth) < 0.08) continue;   // this one's back end lies on the chimney breast, clear of the shield
      B.box([x, y + s * 0.007, z1 - 0.075], [0.0055, 0.006, 0.049], S.oak, 't' + (s > 0 ? 'b' : 'f'));
      const pts = Array.from({ length: 6 }, (_, i) => { const a = i / 5 * Math.PI / 2; return [y + s * (0.013 + 0.072 * (1 - Math.cos(a))), zt - 0.090 + 0.090 * Math.sin(a)]; });
      for (let i = 0; i < 5; i++) {
        const [ya, za] = pts[i], [yb, zb] = pts[i + 1], dy = yb - ya, dz = zb - za, l = Math.hypot(dy, dz);
        const A = [ya, za], C = [yb, zb], A2 = [Math.min(Math.max(ya - s * 0.010, yB), yF), Math.min(za + 0.010, zt)], C2 = [yb - s * 0.010, Math.min(zb + 0.010, zt)];
        for (const [q, n] of [[1, X], [-1, nX]]) B.poly([A, C, C2, A2].map(([yy, zz]) => [x + q * 0.0045, yy, zz]), n, S.oak);
        B.poly([[x - 0.0045, ...A], [x + 0.0045, ...A], [x + 0.0045, ...C], [x - 0.0045, ...C]], [0, s * dz / l, -dy / l], S.oakDk);
      }
      B.box([x, y + s * 0.009, z1 - 0.128], [0.0075, 0.008, 0.005], S.stone, s > 0 ? 'b' : 'f');   // the stone it stands on
    }
  }
  const LAMP = [[-0.336, 0.185], [-0.214, 0.075], [-0.214, 0.275], [0.0075, 0.165], [0.238, 0.215], [0.238, 0.02], [0.0075, -0.095], [-0.214, -0.095]];
  for (const [x, y] of LAMP) {
    const zl = z1 - 0.118, N = 8, p = (r, i, z) => { const a = (i + 0.5) / N * Math.PI * 2; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z]; };
    B.box([x, y, (zl + 0.020 + zt) / 2], [0.0008, 0.0008, (zt - zl - 0.020) / 2], S.brass, 'tu');
    for (let i = 0; i < N; i++) { const a = (i + 1) / N * Math.PI * 2, n = [Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0.7]; B.poly([p(0.020, i, zl), p(0.020, i + 1, zl), p(0.005, i + 1, zl + 0.020), p(0.005, i, zl + 0.020)], n, i % 2 ? S.green : S.deep); }
    B.poly(Array.from({ length: N }, (_, i) => p(0.0185, i, zl + 0.0008)), nZ, S.lamp);
  }

  // ── THE CHIMNEYPIECE: stone, the fire laid in it, the maker's shield in brass on the breast over it.
  { const c = P.hearth, d = 0.020, b = (u, z, hu, hz, dd, s, skip = 'b') => B.box([c + u, yB + dd / 2, z], [hu, dd / 2, hz], s, skip);
    b(0, (z0 + 0.080 + z1) / 2, 0.074, (z1 - z0 - 0.080) / 2, d * 0.6, S.stone, 'bt');            // the breast
    for (const s of [-1, 1]) b(s * 0.058, z0 + 0.034, 0.016, 0.034, d, S.stone, 'bu');
    b(0, z0 + 0.073, 0.074, 0.007, d, S.stone); b(0, z0 + 0.083, 0.081, 0.003, d + 0.006, S.oak); b(0, z0 + 0.0015, 0.081, 0.0015, d + 0.020, S.stone, 'bu');
    pane('k', c - 0.042, c + 0.042, z0 + 0.003, z0 + 0.066, 0.004, S.dark);
    b(0, z0 + 0.007, 0.030, 0.0015, d * 0.8, S.dark);
    for (const [u, w, z] of [[-0.017, 0.010, 0.0115], [0.004, 0.011, 0.0120], [0.021, 0.008, 0.0110], [-0.006, 0.009, 0.0180], [0.012, 0.008, 0.0175]]) b(u, z0 + z, w, 0.0032, d * 0.62, u > 0.003 ? S.ember : S.oakDk);
    for (const [u, h] of [[-0.012, 0.022], [0.0, 0.030], [0.011, 0.020]]) on('k', [[c + u - 0.006, z0 + 0.018], [c + u + 0.006, z0 + 0.018], [c + u + 0.002, z0 + 0.018 + h]], 0.0085, S.ember);
    // the letter in its frame on the mantel, signed in blue ink
    b(0.046, z0 + 0.0985, 0.0155, 0.0125, 0.0165, S.oak); pane('k', c + 0.0335, c + 0.0585, z0 + 0.0890, z0 + 0.1080, 0.0173, S.cream);
    for (let i = 0; i < 4; i++) pane('k', c + 0.0365, c + 0.0555 - (i === 3 ? 0.008 : 0), z0 + 0.1042 - i * 0.0030, z0 + 0.1048 - i * 0.0030, 0.0179, S.dark);
    pane('k', c + 0.0450, c + 0.0560, z0 + 0.0912, z0 + 0.0922, 0.0179, paint([40, 62, 150]));
    const k = 0.056, zc = 0.222;
    emblem.forEach((g, i) => on('k', g.p.map(([u, v]) => [c + u * k, zc + v * k]), d * 0.6 + 0.0014 + 0.0014 * i / emblem.length, g.tone === 'field' ? S.deep : S.brass));
  }
  // The sales desk's front: panelled oak with a green hide top's edge and a brass foot rail (the desk is the room's own).
  { const [dx, dy] = P.desk, yf = dy + 0.0335, hx = 0.0885, zt2 = z0 + 0.0595;
    B.box([dx, yf - 0.005, (z0 + zt2) / 2], [hx, 0.0064, (zt2 - z0) / 2], S.oak, 'bu');
    for (const s of [-1, 1]) B.box([dx + s * hx, dy + 0.006, (z0 + zt2) / 2], [0.0014, 0.028, (zt2 - z0) / 2], S.oak, 'u');
    for (let i = 0; i < 4; i++) { const u = dx - hx + 0.006 + i * (2 * hx - 0.006) / 4, w = (2 * hx - 0.006) / 4 - 0.006; B.poly([[u, yf + 0.0022, z0 + 0.012], [u + w, yf + 0.0022, z0 + 0.012], [u + w, yf + 0.0022, zt2 - 0.008], [u, yf + 0.0022, zt2 - 0.008]], Y, S.oakDk); }
    B.box([dx, yf + 0.0008, zt2 - 0.0012], [hx + 0.0024, 0.0024, 0.0020], S.brass, 'b'); B.box([dx, yf + 0.0070, z0 + 0.0080], [hx - 0.004, 0.0010, 0.0010], S.brass);
  }
  // The lift's doorcase: oak posts and a round head in brass, with a warm light let into it.
  { const lx = P.liftX, zt2 = z0 + 0.158;
    for (const s of [-1, 1]) B.box([lx + s * 0.074, yB + 0.005, (z0 + zt2) / 2], [0.006, 0.005, (zt2 - z0) / 2], S.oak, 'bu');
    B.box([lx, yB + 0.006, zt2 + 0.005], [0.084, 0.006, 0.005], S.oak, 'b'); B.box([lx, yB + 0.0055, zt2 - 0.0010], [0.067, 0.003, 0.0010], S.line, 'btew');
    const a = { c: lx, spring: zt2 + 0.010, h: 0.052 };
    for (const q of archBand(a, 0.0001, 0.046, 10)) on('k', q.filter((p, i) => i !== 3), 0.004, S.green);
    for (const q of archBand(a, 0.046, 0.052, 10)) on('k', q, 0.0055, S.brass);
  }
  // The sample boards on the party wall: door skins in the four liveries, the hides and the veneers, framed in oak.
  { const frame = (y, hw, za, zb) => { pane('p', y - hw - 0.004, y + hw + 0.004, za - 0.004, zb + 0.004, 0.0052, S.oak); pane('p', y - hw, y + hw, za, zb, 0.0062, S.cream); };
    const rack = (y, hw, list, m) => { const za = z0 + 0.050, zb = z0 + 0.122, d = 2 * hw / list.length; frame(y, hw, za, zb); list.forEach((c, i) => pane('p', y - hw + i * d + 0.002, y - hw + (i + 1) * d - 0.002, za + 0.003, zb - 0.003, 0.0074, paint(c, m))); };
    rack(0.240, 0.058, [[22, 62, 44], [112, 18, 34], [232, 224, 204], [18, 26, 58]], 'gloss');
    rack(0.102, 0.046, [[176, 124, 74], [138, 84, 46], [86, 50, 32], [214, 190, 150]], 'matte');
    rack(-0.022, 0.046, [[122, 78, 42], [86, 48, 28], [156, 112, 64], [58, 38, 28]], 'satin');
  }
  return B.list;
}

export const CASTELLAN = {
  maker: 'Castellan Coachbuilders',
  plan: CASTELLAN_PLAN,
  cars: {
    coupe: { cls: CAR, metres: 4.9, indoor: 1.5, livery: { base: '#163e2c', trim: '#ece2cc', finish: 'satin', pattern: 'factory', variant: 'racing' } },
    courser: { cls: 'courser', metres: 2.9, indoor: 1.4, livery: { base: '#163e2c', trim: '#ece2cc', finish: 'satin', pattern: 'factory', variant: 'racing' } },
  },
  bays: [{ where: 'a', maker: 'Castellan', car: 'coupe' }, { where: 'b', maker: 'Castellan', car: 'courser' }],
  style: { line: GLOW, lit: GLOW },
  build,
};

// THE ROOF PAD'S OWN PIECE: the keep, for the room up there. Standing on the pad, the storey you're on is cut out of
// the building's model (freelook-view.js insideCut), and the keep went with it. `yFront` and `floor` are where
// scripts/content/carriage-house.mjs stands the pad room; the keep is where the arm draws it.
export const CASTELLAN_ROOF_AT = { roof: 0.415, x0: -0.222, x1: 0.426, yFront: 0.38667, floor: 0.41722, top: 0.715 };
function buildRoof(B) {
  const { at: [kx, ky], r } = CASTELLAN_PLAN.keep, A = CASTELLAN_ROOF_AT, z = A.floor, zt = A.top, g = r + 0.013, mw = 0.0165, n = 5, step = (2 * g - 2 * mw) / (n - 1);
  const stone = { c: [156, 139, 113], lit: [74, 64, 52], m: 'matte' }, trim = { c: [206, 200, 186], lit: [88, 84, 78], m: 'matte' }, joint = { c: [128, 114, 92], lit: [60, 52, 42], m: 'matte' };
  const line = { c: K(GLOW, 0.9), lit: GLOW, m: 'glow', glow: true }, slit = { c: [64, 54, 42], lit: [255, 214, 148], m: 'glow', glow: true };
  B.box([kx, ky, (z + zt) / 2], [r, r, (zt - z) / 2], stone, 'tu');
  B.box([kx, ky, A.roof + 0.034], [r + 0.005, r + 0.005, 0.006], trim, 'u');
  B.box([kx, ky, zt + 0.012], [g, g, 0.012], trim);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!(i && j && i < n - 1 && j < n - 1)) B.box([kx - g + mw + i * step, ky - g + mw + j * step, zt + 0.044], [mw, mw, 0.020], stone, 'u');
  // the two faces toward the pad: the courses, a narrow window, and the light under the band
  const e = 0.0012;
  for (const [f, nrm] of [[(u, zz, o) => [kx + r + o, ky + u, zz], [1, 0, 0]], [(u, zz, o) => [kx + u, ky - r - o, zz], [0, -1, 0]]]) {
    const q = (a, b, za, zb, o, s) => B.poly([f(a, za, o), f(b, za, o), f(b, zb, o), f(a, zb, o)], nrm, s);
    for (let zz = A.roof + 0.070; zz < zt - 0.035; zz += 0.030) q(-r, r, zz - 0.0005, zz + 0.0005, e, joint);
    q(-0.0165, 0.0165, 0.535, 0.625, e * 1.5, trim); q(-0.0110, 0.0110, 0.541, 0.619, e * 2, slit);
    q(-r, r, zt - 0.0230, zt - 0.0195, e, line);
  }
  return B.list;
}
export const CASTELLAN_ROOF = { maker: CASTELLAN.maker, plan: { tileM: 18, x0: CASTELLAN_ROOF_AT.x0, x1: CASTELLAN_ROOF_AT.x1, yFront: CASTELLAN_ROOF_AT.yFront, floor: CASTELLAN_ROOF_AT.floor, tables: {} }, bays: [], cars: {}, style: CASTELLAN.style, build: buildRoof };
