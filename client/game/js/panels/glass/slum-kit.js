// THE SLUM'S CLUTTER: crates, drums, tyres, bedding and scrap, as solids.
//
// Old Coldwater's dirt streets (glass/street-kit.js) and its camps (drawTentCamp in windshield.js) both stand these about.
// They used to be plain boxes and cones, each drawn its own way. Everything here is built at its real size in metres out
// of a few primitives, handed face by face to the caller, who puts it where it goes and keeps it on the GPU.
//
//   const S = slumStuff(put);          put(pts, rgb, mat, lp): a face in metres, 'paint' or 'metal'
//   S.crate(x, y, rot, seed);          stand one at (x, y), turned by `rot`
//   S.junk(x, y, rot, seed);           a heap picked by the seed, for a street
//
// ⚠ NO RENDERER IMPORTS, NO CLOCK AND NO Math.random. What a seed builds it always builds, or a camp changes as you
// walk past it. Nothing here carries words or a light: Old Coldwater has none of its own.
//
// `lp` is a face's local point a corner (STUFF): which material it is, and where the corner is on its own piece in
// metres, so the solids shader (gl/core/glsl/stuff.js) can lay grain along a board and rust on a drum. The grain runs
// along y.

export const STUFF = Object.freeze({ BASE: 4000, KIND: 100, IDS: 64, WOOD: 0, RUST: 1, PAINTED: 2, CLOTH: 3, RUBBER: 4, CARD: 5, STONE: 6, PLASTIC: 7, PLANT: 8, TREAD: 9 });
const TAU = Math.PI * 2;
const mix32 = (h) => { h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); return (h ^ (h >>> 16)) >>> 0; };
/** A repeatable 0..1 off a seed and a key. */
export const stuffRand = (seed) => { const s = mix32(Math.round((seed || 0) * 1000) | 0); return (k) => mix32(s + Math.imul(Math.round(k * 16) + 1, 0x9e3779b1)) / 4294967296; };

const shade = (c, k) => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
const WOODS = [[128, 100, 68], [112, 92, 70], [142, 112, 74], [100, 86, 72]];
const DRUMS = [[62, 88, 116], [66, 96, 62], [158, 124, 46], [128, 48, 38], [84, 84, 88], [150, 146, 132]];
const RUSTY = [104, 66, 42];
const CLOTHS = [[104, 92, 70], [76, 84, 92], [116, 74, 58], [84, 92, 68], [126, 114, 92], [70, 62, 72], [58, 78, 96]];
const TICKING = [[158, 150, 128], [140, 134, 120], [128, 124, 132], [150, 132, 108]];
const PLASTICS = [[52, 92, 140], [168, 60, 44], [196, 190, 172], [58, 104, 74], [190, 140, 40]];
const CARDS = [[150, 122, 84], [136, 108, 74]];

// `lite` is the same pieces for further off: each one's outline in a few faces. The street kit asks for it past 6 tiles
// (107 m), where a crate is five pixels wide and its slats are under one.
export function slumStuff(put, { lite = false } = {}) {
  // ── WHERE A PIECE STANDS ──
  // A frame is an origin and three unit axes, so a drum on its side or a sheet leant on a crate is the same builder with
  // another frame. `turn` is one on the ground; `lean` tips a frame about its own x axis, `roll` about its y.
  const turn = (x, y, rot, z = 0) => { const c = Math.cos(rot), s = Math.sin(rot); return { o: [x, y, z], X: [c, s, 0], Y: [-s, c, 0], Z: [0, 0, 1] }; };
  const spin = (F, A, B, a) => { const c = Math.cos(a), s = Math.sin(a), P = F[A], Q = F[B]; return { ...F, [A]: P.map((v, i) => v * c + Q[i] * s), [B]: Q.map((v, i) => v * c - P[i] * s) }; };
  const lean = (F, a) => spin(F, 'Y', 'Z', a), roll = (F, a) => spin(F, 'X', 'Z', a);
  const at = (F, u, v, w) => [F.o[0] + F.X[0] * u + F.Y[0] * v + F.Z[0] * w, F.o[1] + F.X[1] * u + F.Y[1] * v + F.Z[1] * w, F.o[2] + F.X[2] * u + F.Y[2] * v + F.Z[2] * w];
  const by = (F, u, v, w, rot = 0) => { const G = { ...F, o: at(F, u, v, w) }; return rot ? spin(G, 'X', 'Y', rot) : G; };
  const code = (kind, id) => STUFF.BASE + kind * STUFF.KIND + (Math.abs(Math.round(id)) % STUFF.IDS);
  const matOf = (kind) => (kind === STUFF.RUST || kind === STUFF.PAINTED ? 'metal' : 'paint');
  // A face from corners in the frame, `uv` where each is on its piece in metres.
  // What's sunk in the mud stops at its surface: a piece may dip under, but nothing is handed over below the ground.
  const face = (F, pts, rgb, kind, id, uv) => {
    const P = pts.map((p) => at(F, p[0], p[1], p[2])), z = code(kind, id);
    let up = 0;
    for (const p of P) { if (p[2] > up) up = p[2]; else if (p[2] < 0) p[2] = 0; }
    if (up > 0) put(P, rgb, matOf(kind), uv.map((q) => [q[0], q[1], z]));
  };
  // A box, its grain along the longest side. `skip` leaves out faces nobody sees, by letter: b its underside (the
  // default), t top, x X, y Y for the ends at the low and high side.
  const box = (F, u0, u1, v0, v1, w0, w1, rgb, kind, id = 0, skip = 'b') => {
    const D = [u1 - u0, v1 - v0, w1 - w0], long = D[0] >= D[1] && D[0] >= D[2] ? 0 : D[1] >= D[2] ? 1 : 2;
    const quad = (key, P, a, b) => {
      if (skip.includes(key) || (lite && Math.min(D[a], D[b]) < 0.025)) return;   // the edge of a board is under a pixel from there
      const [across, along] = a === long ? [b, a] : [a, b];
      face(F, P, rgb, kind, id, P.map((p) => [p[across], p[along]]));
    };
    quad('t', [[u0, v0, w1], [u1, v0, w1], [u1, v1, w1], [u0, v1, w1]], 0, 1);
    quad('b', [[u0, v1, w0], [u1, v1, w0], [u1, v0, w0], [u0, v0, w0]], 0, 1);
    quad('y', [[u0, v0, w0], [u1, v0, w0], [u1, v0, w1], [u0, v0, w1]], 0, 2);
    quad('Y', [[u1, v1, w0], [u0, v1, w0], [u0, v1, w1], [u1, v1, w1]], 0, 2);
    quad('x', [[u0, v1, w0], [u0, v0, w0], [u0, v0, w1], [u0, v1, w1]], 1, 2);
    quad('X', [[u1, v0, w0], [u1, v1, w0], [u1, v1, w1], [u1, v0, w1]], 1, 2);
  };
  // A turned solid up the frame's z: a profile of [r, z] rings, `n` sides. `cols` is a colour a band, `dent(j, i)` a factor
  // on one ring's radius at one side, `cap` the lid's colour, false for none.
  const lathe = (F, prof, n0, rgb, kind, id = 0, o = {}) => {
    const n = lite ? Math.max(5, Math.round(n0 * 0.6)) : n0;
    const sq = o.sq || 1, ph = o.ph || 0;
    const ring = prof.map(([r, z], j) => Array.from({ length: n }, (_, i) => { const a = (i + 0.5) / n * TAU + ph, q = r * (o.dent ? o.dent(j, i) : 1); return [Math.cos(a) * q, Math.sin(a) * q * sq, z]; }));
    let run = 0;
    for (let j = 0; j + 1 < prof.length; j++) {
      const len = Math.hypot(prof[j + 1][0] - prof[j][0], prof[j + 1][1] - prof[j][1]), r = Math.max(prof[j][0], prof[j + 1][0]), w = r * TAU / n;
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        const col = (o.cols && o.cols[j]) || rgb, kd = o.kinds && o.kinds[j] != null ? o.kinds[j] : kind;
        face(F, [ring[j][i], ring[j][k], ring[j + 1][k], ring[j + 1][i]], col, kd, id, [[i * w, run], [(i + 1) * w, run], [(i + 1) * w, run + len], [i * w, run + len]]);
      }
      run += len;
    }
    const last = ring[ring.length - 1];
    if (o.cap !== false && prof[prof.length - 1][0] > 1e-4) face(F, last, o.cap || rgb, o.capKind ?? kind, id + 1, last.map((p) => [p[0], p[1]]));
  };
  // A bar between two points of a frame, square, `r` half its thickness.
  const bar = (F, a, b, r, rgb, kind, id = 0) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
    if (!(L > 1e-5) || (lite && r < 0.0085)) return;
    const u = d.map((v) => v / L), h = Math.hypot(u[0], u[1]), s = h > 1e-4 ? [-u[1] / h * r, u[0] / h * r, 0] : [r, 0, 0];
    const t = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]];
    const Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]], P = (p, q) => [p[0] + s[0] * q[0] + t[0] * q[1], p[1] + s[1] * q[0] + t[1] * q[1], p[2] + s[2] * q[0] + t[2] * q[1]];
    for (let k = 0; k < 4; k++) { const q = Q[k], w = Q[(k + 1) % 4]; face(F, [P(a, q), P(a, w), P(b, w), P(b, q)], rgb, kind, id, [[0, 0], [2 * r, 0], [2 * r, L], [0, L]]); }
  };
  // A sheet of something soft: heights on a grid, `h(a, b)` with a and b 0..1, over `lu` by `lv` metres.
  const sheet = (F, u0, lu, v0, lv, nu, nv, h, rgb, kind, id = 0, two = null) => {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const P = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => { const s = a / nu, t = b / nv, q = h(s, t); return Array.isArray(q) ? q : [u0 + s * lu, v0 + t * lv, q]; });
      face(F, P, two && (i + j) % 2 ? two : rgb, kind, id, [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => [a / nu * lu, b / nv * lv]));
    }
  };

  // ── WOOD ──
  // A slatted crate: boards on four posts with the dark showing between them, a board or two gone, sometimes with a
  // cloth or some cans in it. `s` its width.
  const crate = (x, y, rot, seed, o = {}) => {
    const r = stuffRand(seed), F = o.F || turn(x, y, rot, o.z || 0), hw = (o.s || 0.5 + r(1) * 0.26) / 2, hd = hw * (0.75 + r(2) * 0.4), h = hw * (1.05 + r(3) * 0.7);
    const wood = shade(WOODS[Math.floor(r(4) * WOODS.length)], 0.88 + r(5) * 0.24), th = 0.018, open = r(6) < 0.5, rows = 3 + (h > 0.42 ? 1 : 0);
    if (lite) { box(F, -hw - th, hw + th, -hd - th, hd + th, 0, h, shade(wood, 0.86), STUFF.WOOD, 7); return h; }
    box(F, -hw + 0.03, hw - 0.03, -hd + 0.03, hd - 0.03, 0.01, h * (open ? 0.55 : 0.96), [34, 28, 24], STUFF.WOOD, 1);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(F, a * (hw - 0.03) - 0.018, a * (hw - 0.03) + 0.018, b * (hd - 0.03) - 0.018, b * (hd - 0.03) + 0.018, 0, h, shade(wood, 0.8), STUFF.WOOD, 7);
    const gap = 0.022, bh = (h - gap * (rows - 1)) / rows;
    for (let j = 0; j < rows; j++) {
      const w0 = j * (bh + gap), w1 = w0 + bh, id = j * 5 + Math.floor(r(7) * 20);
      const lost = (k) => j > 0 && r(10 + j * 5 + k) < 0.10, tone = (k) => shade(wood, 0.86 + r(40 + j * 5 + k) * 0.28);
      if (!lost(0)) box(F, -hw, hw, -hd - th, -hd, w0, w1, tone(0), STUFF.WOOD, id, 'Y');
      if (!lost(1)) box(F, -hw, hw, hd, hd + th, w0, w1, tone(1), STUFF.WOOD, id + 1, 'y');
      if (!lost(2)) box(F, -hw - th, -hw, -hd - th, hd + th, w0, w1, tone(2), STUFF.WOOD, id + 2, 'X');
      if (!lost(3)) box(F, hw, hw + th, -hd - th, hd + th, w0, w1, tone(3), STUFF.WOOD, id + 3, 'x');
    }
    if (!open) {
      const n = 4, bw = (2 * hd + 2 * th) / n;
      for (let i = 0; i < n; i++) if (r(60 + i) > 0.12) { const skew = r(65 + i) < 0.2 ? (r(70 + i) - 0.5) * 0.3 : 0; box(by(F, 0, -hd - th + bw * (i + 0.5), 0, skew), -hw - th, hw + th, -bw / 2 + 0.008, bw / 2 - 0.008, h, h + th, shade(wood, 0.92 + r(75 + i) * 0.22), STUFF.WOOD, 30 + i); }
    } else if (r(8) < 0.55) heap(F, 0, 0, h * 0.5, hw * 0.8, hd * 0.8, h * 0.62, CLOTHS[Math.floor(r(9) * CLOTHS.length)], seed + 3);
    else for (let i = 0; i < 4; i++) lathe(by(F, (r(80 + i) - 0.5) * hw, (r(85 + i) - 0.5) * hd, h * 0.55, i), [[0.05, 0], [0.05, h * 0.42 + r(90 + i) * 0.08], [0.045, h * 0.43 + r(90 + i) * 0.08]], 7, PLASTICS[Math.floor(r(95 + i) * PLASTICS.length)], STUFF.PAINTED, i);
    return h;
  };
  // A pallet: bottom boards, blocks, top boards with a gap between them, one or two broken short.
  const pallet = (x, y, rot, seed, o = {}) => {
    const r = stuffRand(seed), F = o.F || turn(x, y, rot, o.z || 0), hu = o.hu || 0.6, hv = o.hv || 0.4, h = 0.13, wood = shade(WOODS[Math.floor(r(1) * WOODS.length)], 0.9);
    if (lite) { box(F, -hu, hu, -hv, hv, 0, h, shade(wood, 0.9), STUFF.WOOD, 12); return h; }
    for (const v of [-1, 0, 1]) {
      box(F, -hu, hu, v * (hv - 0.05) - 0.05, v * (hv - 0.05) + 0.05, 0, 0.018, shade(wood, 0.72), STUFF.WOOD, 2 + v);
      for (const u of [-1, 0, 1]) box(F, u * (hu - 0.06) - 0.06, u * (hu - 0.06) + 0.06, v * (hv - 0.05) - 0.045, v * (hv - 0.05) + 0.045, 0.018, h - 0.02, shade(wood, 0.66), STUFF.WOOD, 9 + u, 'bt');
    }
    const n = Math.max(4, Math.round(hu / 0.09)), bw = 2 * hu / n;
    for (let i = 0; i < n; i++) {
      if (r(10 + i) < (o.whole ? 0 : 0.09)) continue;
      const short = !o.whole && r(20 + i) < 0.12 ? 0.35 + r(30 + i) * 0.4 : 1, u = -hu + bw * (i + 0.5);
      box(F, u - bw * 0.40, u + bw * 0.40, -hv, -hv + 2 * hv * short, h - 0.02, h, shade(wood, 0.88 + r(40 + i) * 0.3), STUFF.WOOD, 12 + i);
    }
    return h;
  };
  // Boards tipped in a pile, each its own length and lie.
  const planks = (x, y, rot, seed, n = 6) => {
    const r = stuffRand(seed), F = turn(x, y, rot);
    for (let i = 0; i < n; i++) {
      const L = 0.5 + r(i) * 0.75, w = 0.045 + r(10 + i) * 0.04, z = 0.024 * Math.floor(i / 2.2), G = roll(by(F, (r(20 + i) - 0.5) * 0.4, (r(30 + i) - 0.5) * 0.36, z + L * 0.02, Math.PI * 0.5 * (r(50 + i) < 0.25 ? 1 : 0) + (r(40 + i) - 0.5) * 0.7), (r(60 + i) - 0.5) * 0.10);
      box(G, -L / 2, L / 2, -w, w, 0, 0.024, shade(WOODS[Math.floor(r(70 + i) * WOODS.length)], 0.8 + r(80 + i) * 0.3), STUFF.WOOD, i * 3, '');
    }
  };
  // Split wood for a fire, leant together.
  const firewood = (x, y, seed) => {
    const r = stuffRand(seed);
    for (let i = 0; i < 7; i++) { const F = lean(turn(x + (r(i) - 0.5) * 0.35, y + (r(10 + i) - 0.5) * 0.25, r(20 + i) * TAU, 0.02 + 0.05 * (i % 3)), (r(30 + i) - 0.5) * 0.3); box(F, -0.035, 0.035, -0.2 - r(40 + i) * 0.1, 0.2, 0, 0.05, shade(WOODS[i % 4], 0.6 + r(50 + i) * 0.5), STUFF.WOOD, i * 7, ''); }
  };

  // ── DRUMS AND CANS ──
  // A 205-litre drum: rolled rims, two hoops, a dent, whatever paint is left, and a lid set down inside the rim with its
  // two bungs. `open` cuts the lid off: water in it, or a hearth with holes knocked round the foot.
  const drum = (x, y, rot, seed, o = {}) => {
    const r = stuffRand(seed), F = o.F || turn(x, y, rot, o.z || 0), R = 0.29, H = 0.88, n = 12;
    const paint = o.rusty || r(1) < 0.3 ? null : DRUMS[Math.floor(r(2) * DRUMS.length)], col = paint || shade(RUSTY, 0.85 + r(3) * 0.35), kind = paint ? STUFF.PAINTED : STUFF.RUST;
    if (lite) { lathe(F, [[R, 0], [R, H]], 10, col, kind, Math.floor(r(10) * 60), { cap: o.open ? [34, 32, 30] : shade(col, 0.88) }); return H; }
    const di = Math.floor(r(4) * n), dj = 3 + Math.floor(r(5) * 3), deep = r(6) < 0.6 ? 0.06 + r(7) * 0.08 : 0;
    const dent = (j, i) => (Math.abs(j - dj) <= 1 && (i === di || i === (di + 1) % n) ? 1 - deep * (j === dj ? 1 : 0.5) : 1);
    const band = r(8) < 0.4 && paint ? DRUMS[Math.floor(r(9) * DRUMS.length)] : null, hoop = shade(col, 0.82);
    lathe(F, [[R + 0.012, 0], [R + 0.012, 0.022], [R, 0.026], [R, H * 0.32], [R + 0.016, H * 0.345], [R, H * 0.37], [R, H * 0.63], [R + 0.016, H * 0.655], [R, H * 0.68], [R, H - 0.026], [R + 0.012, H - 0.022], [R + 0.012, H], [R - 0.012, H], [R - 0.012, o.open ? H * 0.42 : H - 0.03]], n, col, kind, Math.floor(r(10) * 60),
      { dent, cap: o.open ? (o.hearth ? [38, 30, 27] : [30, 40, 44]) : shade(col, 0.88), capKind: o.open ? (o.hearth ? STUFF.STONE : STUFF.PAINTED) : kind, cols: [hoop, hoop, null, hoop, hoop, null, hoop, hoop, null, hoop, hoop, hoop, o.open ? [44, 34, 28] : hoop].map((c, j) => c || (band && j === 5 ? band : null)), kinds: o.open ? { 12: STUFF.RUST } : null });
    if (!o.open) for (const [u, q] of [[0.17, 0.034], [-0.17, 0.02]]) lathe(by(F, u, 0, H - 0.03), [[q, 0], [q, 0.018]], 7, [58, 56, 52], STUFF.RUST, 2);
    if (o.hearth) {
      for (let i = 0; i < 5; i++) { const a = (i + 0.3) / 5 * TAU, G = by(F, Math.cos(a) * (R + 0.003), Math.sin(a) * (R + 0.003), 0.14 + (i % 2) * 0.06, a); face(G, [[0, -0.032, -0.03], [0, 0.032, -0.03], [0, 0.026, 0.034], [0, -0.026, 0.034]], [18, 14, 12], STUFF.STONE, 0, [[0, 0], [0.06, 0], [0.06, 0.06], [0, 0.06]]); }
      if (r(11) < 0.65) {   // the grate, and what's on it
        for (let i = -3; i <= 3; i++) { const w = Math.sqrt(Math.max(0, R * R - (i * 0.08) ** 2)); bar(F, [i * 0.08, -w, H + 0.006], [i * 0.08, w, H + 0.006], 0.006, [48, 44, 42], STUFF.RUST, i + 3); }
        if (r(12) < 0.6) pot(0, 0, 0, seed + 5, { F: by(F, 0.02, -0.03, H + 0.012) });
      }
    }
    return H;
  };
  // A drum on its side, half in the mud.
  const drumDown = (x, y, rot, seed) => { const F = turn(x, y, rot, 0.27), G = { o: at(F, 0, -0.44, 0), X: F.X, Y: [0, 0, 1], Z: F.Y }; drum(0, 0, 0, seed, { F: G }); };
  const pot = (x, y, rot, seed, o = {}) => {
    const r = stuffRand(seed), F = o.F || turn(x, y, rot), R = 0.10 + r(1) * 0.04, H = R * 1.2, col = r(2) < 0.5 ? [92, 92, 94] : [60, 56, 54];
    lathe(F, [[R * 0.9, 0], [R, 0.02], [R, H], [R + 0.008, H + 0.004], [R - 0.008, H + 0.004], [R - 0.008, H * 0.7]], 9, col, STUFF.RUST, 3, { cap: [70, 50, 34], capKind: STUFF.STONE });
    for (const s of [-1, 1]) bar(F, [s * R, -0.03, H * 0.8], [s * (R + 0.03), 0.03, H * 0.8], 0.006, [40, 38, 36], STUFF.RUST);
  };
  // A jerrycan: pressed sides, three bars to carry it by, the spout at one corner.
  const jerrycan = (x, y, rot, seed) => {
    const r = stuffRand(seed), F = r(3) < 0.2 ? lean(turn(x, y, rot, 0.08), Math.PI / 2) : turn(x, y, rot), col = r(1) < 0.55 ? [78, 86, 62] : PLASTICS[Math.floor(r(2) * PLASTICS.length)], k = r(1) < 0.55 ? STUFF.PAINTED : STUFF.PLASTIC, u = 0.17, v = 0.075, h = 0.42;
    if (lite) { box(F, -u, u, -v, v, 0, h, col, k, 4); return; }
    box(F, -u, u, -v, v, 0, h * 0.88, col, k, 4, 'bt');
    face(F, [[-u, -v, h * 0.88], [u, -v, h * 0.88], [u * 0.8, -v * 0.7, h], [-u * 0.86, -v * 0.7, h]], col, k, 4, [[0, 0], [0.3, 0], [0.3, 0.05], [0, 0.05]]);
    face(F, [[u, v, h * 0.88], [-u, v, h * 0.88], [-u * 0.86, v * 0.7, h], [u * 0.8, v * 0.7, h]], col, k, 4, [[0, 0], [0.3, 0], [0.3, 0.05], [0, 0.05]]);
    face(F, [[u, -v, h * 0.88], [u, v, h * 0.88], [u * 0.8, v * 0.7, h], [u * 0.8, -v * 0.7, h]], col, k, 4, [[0, 0], [0.15, 0], [0.15, 0.05], [0, 0.05]]);
    face(F, [[-u, v, h * 0.88], [-u, -v, h * 0.88], [-u * 0.86, -v * 0.7, h], [-u * 0.86, v * 0.7, h]], col, k, 4, [[0, 0], [0.15, 0], [0.15, 0.05], [0, 0.05]]);
    face(F, [[-u * 0.86, -v * 0.7, h], [u * 0.8, -v * 0.7, h], [u * 0.8, v * 0.7, h], [-u * 0.86, v * 0.7, h]], shade(col, 1.06), k, 4, [[0, 0], [0.3, 0], [0.3, 0.1], [0, 0.1]]);
    for (const s of [-1, 1]) { bar(F, [-u * 0.62, s * (v + 0.004), h * 0.18], [u * 0.62, s * (v + 0.004), h * 0.72], 0.009, shade(col, 0.8), k); bar(F, [-u * 0.62, s * (v + 0.004), h * 0.72], [u * 0.62, s * (v + 0.004), h * 0.18], 0.009, shade(col, 0.8), k); }
    for (const s of [-1, 0, 1]) bar(F, [-u * 0.45, s * v * 0.5, h + 0.04], [u * 0.35, s * v * 0.5, h + 0.04], 0.009, shade(col, 0.86), k);
    for (const e of [-0.45, 0.35]) bar(F, [u * e, 0, h], [u * e, 0, h + 0.04], 0.012, shade(col, 0.8), k);
    lathe(by(F, u * 0.62, 0, h - 0.01), [[0.026, 0], [0.026, 0.045], [0.03, 0.045], [0.03, 0.062]], 7, [52, 48, 44], STUFF.RUST, 1);
  };
  const bucket = (x, y, rot, seed, o = {}) => {
    const r = stuffRand(seed), F = turn(x, y, rot), col = r(1) < 0.4 ? [140, 142, 144] : PLASTICS[Math.floor(r(2) * PLASTICS.length)], k = r(1) < 0.4 ? STUFF.RUST : STUFF.PLASTIC;
    if (lite) { lathe(F, [[0.11, 0], [0.15, 0.29]], 8, col, k, 2, { cap: [44, 52, 52] }); return; }
    if (o.up || r(3) < 0.3) { lathe(F, [[0.15, 0], [0.15, 0.016], [0.142, 0.02], [0.105, 0.29]], 10, col, k, 2); return; }   // upside down, for a seat
    lathe(F, [[0.105, 0], [0.142, 0.27], [0.15, 0.274], [0.15, 0.29], [0.138, 0.29], [0.125, 0.18]], 10, col, k, 2, { cap: [44, 52, 52], capKind: STUFF.PAINTED });
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI, b = (i + 1) / 5 * Math.PI; bar(F, [Math.cos(a) * 0.148, -0.09 * Math.sin(a), 0.28 - 0.05 * Math.sin(a)], [Math.cos(b) * 0.148, -0.09 * Math.sin(b), 0.28 - 0.05 * Math.sin(b)], 0.004, [70, 68, 66], STUFF.RUST); }
  };
  const gasBottle = (x, y, rot, seed) => {
    const r = stuffRand(seed), col = [[176, 60, 40], [60, 88, 134], [150, 150, 140], [196, 128, 44]][Math.floor(r(1) * 4)], F = turn(x, y, rot);
    if (lite) { lathe(F, [[0.15, 0], [0.15, 0.4], [0.07, 0.55]], 8, col, STUFF.PAINTED, 5); return; }
    lathe(F, [[0.12, 0], [0.15, 0.04], [0.155, 0.34], [0.12, 0.44], [0.05, 0.47], [0.03, 0.47], [0.03, 0.53]], 10, col, STUFF.PAINTED, 5, { cap: [120, 104, 60] });
    lathe(by(F, 0, 0, 0.46), [[0.085, 0], [0.09, 0.11], [0.082, 0.11], [0.078, 0]], 8, shade(col, 0.85), STUFF.PAINTED, 6, { cap: false });
  };

  // ── RUBBER ──
  // A car tyre with its walls, bead and tread, lying flat, or on edge when the frame says so.
  const tyre = (x, y, rot, seed, o = {}) => {
    const r = stuffRand(seed), F = o.F || turn(x, y, rot, o.z || 0), R = 0.31 + r(1) * 0.03, w = 0.19, b = 0.19, c = 32 + r(2) * 14, col = [c, c, c + 2];
    if (lite) { lathe(F, [[R, 0], [R, w]], 10, col, STUFF.RUBBER, 0, { cap: [20, 20, 21] }); return w; }
    lathe(F, [[R - 0.05, 0], [R - 0.008, 0.024], [R, 0.05], [R, w - 0.05], [R - 0.008, w - 0.024], [R - 0.05, w], [b + 0.015, w - 0.008], [b, w - 0.035], [b + 0.02, 0.03]], 14, col, STUFF.RUBBER, 0,
      { cap: false, cols: [null, null, null, null, null, null, shade(col, 0.7), [15, 15, 16]], kinds: { 2: STUFF.TREAD } });
    if (o.F) lathe(F, [[b, 0.035], [b + 0.015, 0.008], [R - 0.05, 0]], 14, col, STUFF.RUBBER, 0, { cap: false });   // stood up, its other wall shows
    return w;
  };
  const tyres = (x, y, rot, seed, n = 3) => {
    const r = stuffRand(seed); let z = 0;
    for (let i = 0; i < n; i++) z += tyre(x + (r(i) - 0.5) * 0.10, y + (r(9 + i) - 0.5) * 0.10, rot + i, seed + i * 3, { z });
    if (r(20) < 0.6) { const F = lean(turn(x + Math.cos(rot) * 0.52, y + Math.sin(rot) * 0.52, rot + Math.PI / 2, 0.31), -Math.PI / 2 + 0.28); tyre(0, 0, 0, seed + 77, { F: { ...F, o: [F.o[0], F.o[1], 0.30] } }); }
  };

  // ── SOFT THINGS ──
  // A heap of cloth in a frame: a low lumpy dome, creased.
  function heap(F, u, v, z, ru, rv, h, col, seed) {
    const r = stuffRand(seed), G = by(F, u, v, z), n = 9, lump = Array.from({ length: 40 }, (_, i) => 0.78 + 0.44 * r(i));
    lathe({ ...G, Y: G.Y.map((c) => c * (rv / ru)) }, [[ru, 0], [ru * 0.98, h * 0.35], [ru * 0.74, h * 0.72], [ru * 0.34, h]], n, col, STUFF.CLOTH, Math.floor(r(50) * 60),
      { dent: (j, i) => lump[(j * n + i) % 40], cols: [shade(col, 0.82), null, shade(col, 1.08)] });
  }
  // A sack or a bundle tied at the neck; `rolled` a bedroll with two straps.
  const bundle = (x, y, rot, seed) => {
    const r = stuffRand(seed), col = shade(CLOTHS[Math.floor(r(1) * CLOTHS.length)], 0.85 + r(2) * 0.3);
    if (lite) { const R = 0.2 + r(4) * 0.06; lathe(turn(x, y, rot), [[R, 0], [R, R * 0.8], [R * 0.3, R * 1.5]], 8, col, STUFF.CLOTH, 9); return; }
    if (r(3) < 0.45) {
      const R = 0.12 + r(4) * 0.05, L = 0.55 + r(5) * 0.2, F = turn(x, y, rot, R * 0.94), G = { o: at(F, 0, -L / 2, 0), X: F.X, Y: [0, 0, 1], Z: F.Y };
      lathe(G, [[R * 0.4, 0], [R * 0.95, 0.012], [R, L * 0.25], [R * 0.94, L * 0.3], [R, L * 0.36], [R, L * 0.64], [R * 0.94, L * 0.7], [R, L * 0.75], [R * 0.95, L - 0.012], [R * 0.4, L]], 10, col, STUFF.CLOTH, 5, { dent: (j, i) => 0.95 + 0.1 * r(20 + j * 11 + i), cols: [shade(col, 0.7), null, [58, 46, 34], [58, 46, 34], null, [58, 46, 34], [58, 46, 34], null, shade(col, 0.7)] });
      return;
    }
    const R = 0.20 + r(4) * 0.08, H = R * (1.5 + r(5) * 0.5), F = turn(x, y, rot), G = { ...F, Y: F.Y.map((c) => c * (0.72 + r(6) * 0.2)) };
    lathe(G, [[R * 0.8, 0], [R * 1.06, H * 0.18], [R, H * 0.45], [R * 0.72, H * 0.72], [R * 0.2, H * 0.88], [R * 0.17, H * 0.92], [R * 0.34, H * 1.04], [R * 0.12, H * 1.02]], 9, col, STUFF.CLOTH, 9, { dent: (j, i) => 0.84 + 0.32 * r(20 + j * 11 + i), cols: [shade(col, 0.72), null, null, null, [66, 54, 40]] });
  };
  // Somebody's bed: a sagging mattress on the mud or a pallet, or flattened boxes, with a blanket pulled half off it and a
  // coat rolled up at the head.
  const bed = (x, y, rot, seed) => {
    const r = stuffRand(seed), F = turn(x, y, rot), kind = Math.floor(r(1) * 3), hu = 0.40, hv = 0.94;
    let z = 0;
    if (kind === 1) { for (const e of [-1, 1]) pallet(0, 0, 0, seed + 3 + e, { F: by(F, 0, e * hv * 0.5, 0), hu: 0.45, hv: hv * 0.5 - 0.01, whole: 1 }); z = 0.13; }
    if (kind === 2) {
      for (let i = 0; i < 3; i++) { const c = CARDS[i % 2], a = (r(10 + i) - 0.5) * 0.22, G = by(F, (r(13 + i) - 0.5) * 0.12, (i - 1) * 0.55, 0.004 + i * 0.006, a), lift = 0.02 + r(16 + i) * 0.05; sheet(G, -0.46, 0.92, -0.42, 0.84, 3, 2, (s, t) => 0.004 + (s > 0.9 && t > 0.9 ? lift : 0) + (s > 0.9 ? lift * 0.3 : 0), shade(c, 0.9 + r(19 + i) * 0.2), STUFF.CARD, i * 9); }
      z = 0.02;
    } else {
      const col = TICKING[Math.floor(r(2) * TICKING.length)], h = 0.15, m = 0.03, sag = (t) => z + h - 0.03 * Math.sin(Math.PI * t), nv = 6;
      for (let j = 0; j < nv; j++) {   // striped ticking, quilted across
        const a = j / nv, b = (j + 1) / nv, va = -hv + 2 * hv * a, vb = -hv + 2 * hv * b, za = sag(a), zb = sag(b), mid = (va + vb) / 2, zm = (za + zb) / 2 + 0.014;
        for (const [u0, u1, k] of [[-hu + m, -hu * 0.35, 1], [-hu * 0.35, hu * 0.35, 0.93], [hu * 0.35, hu - m, 1]]) { face(F, [[u0, va, za], [u1, va, za], [u1, mid, zm], [u0, mid, zm]], shade(col, k), STUFF.CLOTH, j, [[u0, va], [u1, va], [u1, mid], [u0, mid]]); face(F, [[u0, mid, zm], [u1, mid, zm], [u1, vb, zb], [u0, vb, zb]], shade(col, k * 0.94), STUFF.CLOTH, j, [[u0, mid], [u1, mid], [u1, vb], [u0, vb]]); }
        for (const s of [-1, 1]) { face(F, [[s * hu, va, z], [s * hu, vb, z], [s * hu, vb, zb - m], [s * hu, va, za - m]], shade(col, 0.80), STUFF.CLOTH, 20, [[va, 0], [vb, 0], [vb, h], [va, h]]); face(F, [[s * hu, va, za - m], [s * hu, vb, zb - m], [s * (hu - m), vb, zb], [s * (hu - m), va, za]], shade(col, 0.90), STUFF.CLOTH, 20, [[va, 0], [vb, 0], [vb, m], [va, m]]); }
      }
      for (const s of [-1, 1]) face(F, [[-hu, s * hv, z], [hu, s * hv, z], [hu, s * hv, z + h - m], [hu - m, s * hv, z + h], [m - hu, s * hv, z + h], [-hu, s * hv, z + h - m]], shade(col, 0.78), STUFF.CLOTH, 21, [[0, 0], [0.8, 0], [0.8, h], [0.78, h], [0, h], [0, h]]);
      z += h;
    }
    const bl = CLOTHS[Math.floor(r(3) * CLOTHS.length)], side = r(4) < 0.5 ? -1 : 1, top = z + 0.022, n1 = 8, n2 = 7;
    const ruck = Array.from({ length: (n1 + 1) * (n2 + 1) }, (_, i) => (r(200 + i) - 0.35) * 0.045);
    sheet(F, 0, 1.2, 0, 1.25, n1, n2, (s, t) => {   // from one edge to the ground on the other
      const u = -hu * 0.95 + s * (2 * hu + 0.34), over = Math.max(0, u - hu), v = -hv * 0.05 - 0.12 * Math.sin(s * 5 + r(5) * 6) + t * (hv * 1.08 + 0.10 * s), i = Math.round(s * n1) * (n2 + 1) + Math.round(t * n2);
      return [side * (over > 0 ? hu + 0.03 + over * 0.32 : u), v, Math.max(0.012, over > 0 ? top + 0.01 - over * 1.6 : top + ruck[i] - (v > hv ? (v - hv) * 1.4 : 0))];
    }, shade(bl, 1.0), STUFF.CLOTH, Math.floor(r(6) * 60), shade(bl, 0.9));
    heap(F, (r(7) - 0.5) * 0.1, -hv * 0.78, z - 0.01, 0.24, 0.13, 0.13, shade(CLOTHS[Math.floor(r(8) * CLOTHS.length)], 0.9), seed + 9);
  };

  // A sheet strung out from `A` and `B` on a shelter to two poles under `C` and `D` (C beside B), in metres: it sags
  // between them, its hem hangs, and a line runs from each pole to a peg.
  const awning = (A, B, C, D, col, seed) => {
    const r = stuffRand(seed), nu = lite ? 4 : 8, nv = lite ? 3 : 5, F = turn(0, 0, 0), w = Math.hypot(B[0] - A[0], B[1] - A[1]), l = Math.hypot(D[0] - A[0], D[1] - A[1]);
    const P = (s, t) => { const q = [0, 1, 2].map((i) => (A[i] * (1 - s) + B[i] * s) * (1 - t) + (D[i] * (1 - s) + C[i] * s) * t); q[2] -= 0.13 * Math.sin(Math.PI * s) * (0.35 + 0.65 * t) + 0.10 * Math.sin(Math.PI * t) + 0.022 * Math.sin(s * 19 + r(1) * 6) * t; return q; };
    sheet(F, 0, w, 0, l, nu, nv, P, col, STUFF.CLOTH, 12, shade(col, 0.93));
    for (let i = 0; i < nu; i++) { const a = P(i / nu, 1), b = P((i + 1) / nu, 1), da = 0.10 + 0.05 * r(20 + i), db = 0.10 + 0.05 * r(21 + i); face(F, [a, b, [b[0], b[1], b[2] - db], [a[0], a[1], a[2] - da]], shade(col, 0.84), STUFF.CLOTH, 13, [[i / nu * w, 0], [(i + 1) / nu * w, 0], [(i + 1) / nu * w, db], [i / nu * w, da]]); }
    for (const [q, s] of [[C, B], [D, A]]) {
      bar(F, [q[0], q[1], 0], [q[0], q[1], q[2] + 0.07], 0.018, [92, 76, 56], STUFF.WOOD, 4);
      const L = Math.hypot(q[0] - s[0], q[1] - s[1]) || 1, e = [q[0] + (q[0] - s[0]) / L * 0.45, q[1] + (q[1] - s[1]) / L * 0.45, 0.03];
      bar(F, [q[0], q[1], q[2] + 0.02], e, 0.005, [150, 138, 112], STUFF.CLOTH); bar(F, [e[0], e[1], 0], [e[0], e[1], 0.09], 0.012, [74, 62, 48], STUFF.WOOD, 6);
    }
  };

  // ── SCRAP ──
  // A sheet of corrugated iron, on the ground or leant at "up" radians against what's behind it.
  const corrugated = (x, y, rot, seed, up = 0.04) => {
    const r = stuffRand(seed), F = lean(turn(x, y, rot, 0.012), up), W = 0.7 + r(1) * 0.3, L = 1.1 + r(2) * 0.8, n = 18, col = r(3) < 0.5 ? [132, 132, 130] : [116, 82, 60], k = r(3) < 0.5 ? STUFF.PAINTED : STUFF.RUST, bend = (r(4) - 0.5) * 0.16;
    if (lite) { face(F, [[-W / 2, 0, 0.01], [W / 2, 0, 0.01], [W / 2, L, bend / 2], [-W / 2, L, bend / 2]], shade(col, 0.94), k, 8, [[-W / 2, 0], [W / 2, 0], [W / 2, L], [-W / 2, L]]); return; }
    const z = (i, t) => (i % 2 ? 0.022 : 0) + bend * t * t * (i / n);
    for (let i = 0; i < n; i++) { const u0 = -W / 2 + W * i / n, u1 = u0 + W / n, c = shade(col, i % 2 ? 0.82 : 1.06); for (let j = 0; j < 2; j++) { const a = j / 2, b = (j + 1) / 2; face(F, [[u0, a * L, z(i, a)], [u1, a * L, z(i + 1, a)], [u1, b * L, z(i + 1, b)], [u0, b * L, z(i, b)]], c, k, 8, [[u0, a * L], [u1, a * L], [u1, b * L], [u0, b * L]]); } }
  };
  const blocks = (x, y, rot, seed, n = 5) => {   // cinder blocks, two holes in each
    const r = stuffRand(seed), F = turn(x, y, rot);
    for (let i = 0; i < n; i++) {
      const top = i >= 3, G = by(F, top ? (i - 3.5) * 0.44 + (r(i) - 0.5) * 0.1 : (i - 1) * 0.43 + (r(i) - 0.5) * 0.06, (r(9 + i) - 0.5) * 0.10, top ? 0.2 : 0, (r(18 + i) - 0.5) * (top ? 0.5 : 0.24)), c = 118 + r(27 + i) * 26, col = [c, c * 0.98, c * 0.94];
      box(G, -0.2, 0.2, -0.1, 0.1, 0, 0.2, col, STUFF.STONE, i * 5);
      if (!lite) for (const s of [-1, 1]) face(G, [[s * 0.095 - 0.062, -0.062, 0.2015], [s * 0.095 + 0.062, -0.062, 0.2015], [s * 0.095 + 0.062, 0.062, 0.2015], [s * 0.095 - 0.062, 0.062, 0.2015]], [30, 28, 27], STUFF.STONE, 1, [[0, 0], [0.12, 0], [0.12, 0.12], [0, 0.12]]);
    }
  };
  const rubble = (x, y, seed, n = 9, spread = 0.6) => {
    const r = stuffRand(seed);
    for (let i = 0; i < (lite ? Math.ceil(n / 2) : n); i++) {
      const a = r(i) * TAU, q = spread * Math.sqrt(r(20 + i)), R = 0.05 + 0.13 * r(40 + i) ** 2, c = r(60 + i) < 0.35 ? [128, 76, 58] : shade([122, 120, 114], 0.75 + r(80 + i) * 0.4);
      lathe(turn(x + Math.cos(a) * q, y + Math.sin(a) * q, r(100 + i) * TAU), lite ? [[R, 0], [R * 0.7, R * 0.8]] : [[R, 0], [R * 1.02, R * 0.4], [R * 0.6, R * 0.9]], 5, c, STUFF.STONE, i, { sq: 0.65 + 0.3 * r(120 + i), dent: lite ? null : (j, k) => 0.75 + 0.5 * r(140 + i * 17 + j * 5 + k) });
    }
  };
  const pipes = (x, y, rot, seed) => {
    const r = stuffRand(seed);
    for (let i = 0; i < 3; i++) { const R = 0.04 + r(i) * 0.05, L = 1 + r(5 + i), F = turn(x, y, rot + (r(10 + i) - 0.5) * 0.3, R), G = { o: at(F, (i - 1) * 0.2, -L / 2, 0), X: F.X, Y: [0, 0, 1], Z: F.Y }; if (lite) { lathe(G, [[R, 0], [R, L]], 8, [118, 84, 62], STUFF.RUST, i * 4); continue; } lathe(G, [[R, 0], [R, L], [R * 0.78, L], [R * 0.78, L - 0.06]], 8, [118, 84, 62], STUFF.RUST, i * 4, { cap: [16, 13, 12], capKind: STUFF.STONE }); lathe({ ...G, Z: G.Z.map((c) => -c) }, [[R, 0], [R * 0.78, 0], [R * 0.78, -0.06]], 8, [118, 84, 62], STUFF.RUST, i * 4, { cap: [16, 13, 12], capKind: STUFF.STONE }); }
  };
  // A shopping trolley, on its wheels or over on its side.
  const trolley = (x, y, rot, seed) => {
    const r = stuffRand(seed), down = r(1) < 0.4, F = down ? roll({ ...turn(x, y, rot), o: [x, y, 0.27] }, Math.PI / 2 - 0.06) : turn(x, y, rot), col = [148, 150, 152], k = STUFF.RUST, t = 0.007;
    const base = down ? -0.55 : 0, P = (u, v, w) => [u, v, w + base];
    const lo = [[-0.16, -0.30, 0.46], [0.16, -0.30, 0.46], [0.22, 0.40, 0.42], [-0.22, 0.40, 0.42]], hi = [[-0.20, -0.42, 0.88], [0.20, -0.42, 0.88], [0.28, 0.46, 0.98], [-0.28, 0.46, 0.98]];
    // (its wires are a tenth of a pixel from there, so they're a darker panel a side)
    if (lite) { for (let s = 0; s < 4; s++) face(F, [P(...lo[s]), P(...lo[(s + 1) % 4]), P(...hi[(s + 1) % 4]), P(...hi[s])], [96, 98, 100], k, s, [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]]); return; }
    const lerp = (a, b, q) => a.map((v, i) => v + (b[i] - v) * q);
    for (let s = 0; s < 4; s++) {
      const a = lo[s], b = lo[(s + 1) % 4], c = hi[(s + 1) % 4], d = hi[s], n = s % 2 ? 8 : 5;
      bar(F, P(...d), P(...c), 0.012, col, k); bar(F, P(...a), P(...b), 0.010, col, k);
      for (const q of [0.35, 0.68]) bar(F, P(...lerp(a, d, q)), P(...lerp(b, c, q)), t, col, k);
      for (let i = 0; i <= n; i++) bar(F, P(...lerp(a, b, i / n)), P(...lerp(d, c, i / n)), i === 0 ? 0.011 : t * 0.8, col, k);
    }
    for (let i = 1; i < 6; i++) bar(F, P(...lerp(lo[0], lo[3], i / 6)), P(...lerp(lo[1], lo[2], i / 6)), t, col, k);
    bar(F, P(-0.29, 0.56, 1.02), P(0.29, 0.56, 1.02), 0.018, [150, 46, 38], STUFF.PLASTIC);
    for (const s of [-1, 1]) {
      bar(F, P(s * 0.28, 0.46, 0.98), P(s * 0.28, 0.56, 1.02), 0.012, col, k);
      bar(F, P(s * 0.22, 0.40, 0.42), P(s * 0.24, 0.38, 0.12), 0.012, col, k); bar(F, P(s * 0.24, 0.38, 0.14), P(s * 0.17, -0.42, 0.14), 0.012, col, k);
      bar(F, P(s * 0.17, -0.40, 0.14), P(s * 0.16, -0.28, 0.46), 0.010, col, k);
      for (const v of [0.38, -0.40]) box(by(F, s * (v > 0 ? 0.24 : 0.17), v, base), -0.014, 0.014, -0.055, 0.055, 0.005, 0.115, [34, 34, 36], STUFF.RUBBER, 0, '');
    }
    if (!down && r(2) < 0.7) heap(F, 0, 0.05, 0.47, 0.19, 0.32, 0.42, CLOTHS[Math.floor(r(3) * CLOTHS.length)], seed + 4);
  };
  // A burnt-out hover car: the body as a loft of eleven stations, its glass gone, the roof on six pillars, bonnet up,
  // and the springs of a seat inside. Nose down on one side, as it was left.
  const wreck = (x, y, rot, seed) => {
    const r = stuffRand(seed), F = roll(lean(turn(x, y, rot, 0.05), (r(1) - 0.5) * 0.10), (r(2) - 0.5) * 0.12), soot = [54, 47, 44], burnt = [112, 70, 48], pale = [96, 88, 82];
    // stations: along, half width, sill height, waist height
    const S = [[-2.05, 0.60, 0.34, 0.52], [-1.85, 0.82, 0.24, 0.66], [-1.3, 0.90, 0.18, 0.76], [-0.75, 0.92, 0.16, 0.82], [0.0, 0.93, 0.16, 0.84], [0.75, 0.92, 0.16, 0.86], [1.25, 0.90, 0.18, 0.86], [1.75, 0.86, 0.26, 0.80], [2.0, 0.70, 0.36, 0.70]];
    const tone = (i, k) => shade([soot, burnt, pale][Math.floor(r(20 + i * 3 + k) * 3)], 0.85 + r(50 + i + k * 9) * 0.3);
    for (let i = 0; i + 1 < S.length; i++) {
      const [a, wa, la, ha] = S[i], [b, wb, lb, hb] = S[i + 1];
      const arch = i === 1 || i === 6 ? 0.20 : 0;   // a lift fan's bay, stripped out
      for (const s of [-1, 1]) {
        const ma = la + (ha - la) * 0.55, mb = lb + (hb - lb) * 0.55;
        face(F, [[s * wa * 0.93, a, la + arch], [s * wb * 0.93, b, lb + arch], [s * wb, b, mb], [s * wa, a, ma]], tone(i, 0), STUFF.RUST, i * 3, [[a, 0], [b, 0], [b, 0.4], [a, 0.4]]);
        face(F, [[s * wa, a, ma], [s * wb, b, mb], [s * wb * 0.93, b, hb], [s * wa * 0.93, a, ha]], tone(i, 1), STUFF.RUST, i * 3 + 1, [[a, 0.4], [b, 0.4], [b, 0.7], [a, 0.7]]);
        if (arch) face(F, [[s * wa * 0.90, a, 0.02], [s * wb * 0.90, b, 0.02], [s * wb * 0.90, b, lb + arch], [s * wa * 0.90, a, la + arch]], [18, 16, 15], STUFF.STONE, 0, [[0, 0], [0.5, 0], [0.5, 0.3], [0, 0.3]]);
      }
      const deck = i < 2 || i > 6;   // the bonnet and the boot; between them it's open to the floor
      if (deck) face(F, [[-wa * 0.93, a, ha], [wa * 0.93, a, ha], [wb * 0.93, b, hb], [-wb * 0.93, b, hb]], tone(i, 2), STUFF.RUST, i * 3 + 2, [[-wa, a], [wa, a], [wb, b], [-wb, b]]);
      else face(F, [[-wa * 0.86, a, la + 0.06], [wa * 0.86, a, la + 0.06], [wb * 0.86, b, lb + 0.06], [-wb * 0.86, b, lb + 0.06]], [30, 26, 25], STUFF.STONE, i, [[-wa, a], [wa, a], [wb, b], [-wb, b]]);
      if (!deck) for (const s of [-1, 1]) face(F, [[s * wa * 0.86, a, la + 0.06], [s * wb * 0.86, b, lb + 0.06], [s * wb * 0.86, b, hb], [s * wa * 0.86, a, ha]], [34, 29, 27], STUFF.RUST, i, [[a, 0], [b, 0], [b, 0.6], [a, 0.6]]);
    }
    for (const e of [0, S.length - 1]) { const [a, w, l, h] = S[e]; face(F, [[-w * 0.93, a, l], [w * 0.93, a, l], [w, a, (l + h) / 2], [w * 0.93, a, h], [-w * 0.93, a, h], [-w, a, (l + h) / 2]], tone(e, 3), STUFF.RUST, e, [[-w, 0], [w, 0], [w, 0.2], [w, 0.3], [-w, 0.3], [-w, 0.2]]); for (const s of [-1, 1]) lathe({ o: at(F, s * w * 0.66, a + (e ? 0.004 : -0.004), (l + h) / 2 + 0.02), X: F.X, Y: F.Z, Z: e ? F.Y : F.Y.map((c) => -c) }, [[0.10, 0], [0.10, 0.02], [0.08, 0.02], [0.08, -0.02]], 8, shade(soot, 1.3), STUFF.RUST, 2, { cap: [14, 13, 12], capKind: STUFF.STONE }); }
    // the bonnet, thrown up and back; the engine bay under it is dark
    const B = lean({ ...F, o: at(F, 0, -0.80, 0.80) }, -(0.3 + r(3) * 0.35) + Math.PI);
    box(B, -0.80, 0.80, 0, 0.95, 0, 0.02, tone(9, 0), STUFF.RUST, 11, '');
    face(F, [[-0.72, -1.78, 0.735], [0.72, -1.78, 0.735], [0.76, -0.86, 0.835], [-0.76, -0.86, 0.835]], [20, 18, 17], STUFF.STONE, 2, [[0, 0], [1.4, 0], [1.4, 0.9], [0, 0.9]]);
    // the roof and what holds it up
    const T = [[-0.62, -0.28, 1.33], [0.62, -0.28, 1.33], [0.64, 0.62, 1.36], [0.60, 1.12, 1.28], [-0.60, 1.12, 1.28], [-0.64, 0.62, 1.36]], sagged = 0.02 + r(4) * 0.12;
    face(F, [T[0], T[1], T[2], T[5]].map(([u, v, w], i) => [u, v, w - (i === 1 ? sagged : 0)]), tone(10, 0), STUFF.RUST, 12, [[-0.6, -0.3], [0.6, -0.3], [0.6, 0.6], [-0.6, 0.6]]);
    face(F, [T[5], T[2], T[3], T[4]], tone(10, 1), STUFF.RUST, 13, [[-0.6, 0.6], [0.6, 0.6], [0.6, 1.1], [-0.6, 1.1]]);
    for (const s of [-1, 1]) {
      const c = shade(soot, 1.15);
      bar(F, [s * 0.84, -0.78, 0.83], [s * 0.62, -0.28, 1.33 - (s > 0 ? sagged : 0)], 0.035, c, STUFF.RUST, 1);
      bar(F, [s * 0.86, 0.34, 0.85], [s * 0.64, 0.42, 1.35], 0.032, c, STUFF.RUST, 2);
      bar(F, [s * 0.82, 1.42, 0.84], [s * 0.60, 1.12, 1.28], 0.045, c, STUFF.RUST, 3);
      box(by(F, s * 0.38, 0.32, 0.22), -0.24, 0.24, -0.02, 0.05, 0, 0.72, [44, 38, 36], STUFF.RUST, 4);   // a seat back, down to its frame
      box(by(F, s * 0.38, 0.05, 0.22), -0.24, 0.24, -0.24, 0.24, 0, 0.14, [40, 35, 33], STUFF.RUST, 5);
    }
    for (let i = 0; i < 3; i++) { const a = r(70 + i) * TAU; box(turn(x + Math.cos(a) * (1.35 + r(73 + i) * 0.5), y + Math.sin(a) * (1.9 + r(76 + i) * 0.6), r(79 + i) * TAU), -0.2, 0.2, -0.13, 0.13, 0, 0.018, tone(11, i), STUFF.RUST, i * 6); }
    rubble(x, y + 0.2, seed + 6, 7, 2.2);
  };

  // ── WEEDS ──
  // A tuft, for a street that has hundreds: `n` fans of four broad blades off one root, each fan a single face whose edge
  // runs up to a tip and back down to the next blade.
  // ⚠ ITS CORNERS GO ROUND FROM THE ROOT: the solids layer cuts a face into triangles from its first corner, so every
  // other corner has to be in plain sight of that one.
  const tuft = (x, y, seed, h = 0.4, z = 0, n = 3) => {
    const r = stuffRand(seed), a0 = r(1) * TAU, dry = r(2) < 0.35;
    for (let i = 0; i < n; i++) {
      const F = turn(x, y, a0 + (i + 0.3 * r(3 + i)) / n * Math.PI, z), out = (i % 2 ? -1 : 1) * h, P = [[0, 0, 0]], uv = [[0, 0]];
      const add = (u, v, w) => { P.push([u, v, w]); uv.push([u, w]); };
      for (let j = 0; j < 4; j++) {
        const s = (j - 1.5 + 0.5 * (r(10 + i * 9 + j) - 0.5)) * 0.42, H = h * (0.62 + 0.38 * r(40 + i * 9 + j));
        if (j) add(h * 0.42 * Math.sin((j - 2) * 0.42), out * 0.05, h * 0.30);
        add(H * Math.sin(s), out * (0.12 + 0.30 * r(70 + i * 9 + j)), H * Math.cos(s));
      }
      face(F, P, dry || r(100 + i) < 0.22 ? shade([140, 124, 76], 0.78 + r(110 + i) * 0.3) : shade([84, 104, 52], 0.65 + r(110 + i) * 0.5), STUFF.PLANT, i, uv);
    }
  };
  // A clump of rank grass and dock: bent blades off one root, some dry, a seed head or two.
  const weeds = (x, y, seed, h = 0.4, z = 0) => {
    if (lite) { tuft(x, y, seed, h, z, 2); return; }
    const r = stuffRand(seed), n = 15 + Math.floor(r(1) * 9), dry = r(2) < 0.35;
    for (let i = 0; i < n; i++) {
      const a = r(10 + i) * TAU, F = turn(x + Math.cos(a) * 0.09 * r(30 + i), y + Math.sin(a) * 0.09 * r(30 + i), a + (r(170 + i) - 0.5), z), H = h * (0.55 + 0.6 * r(50 + i)), out = H * (0.18 + 0.55 * r(70 + i)), w = 0.0055 + 0.007 * r(90 + i);
      const col = dry || r(110 + i) < 0.22 ? shade([140, 124, 76], 0.75 + r(130 + i) * 0.35) : shade([84, 104, 52], 0.65 + r(130 + i) * 0.55), k = STUFF.PLANT, m = [out * 0.35, H * 0.62], t = [out, H * (0.94 - 0.3 * r(150 + i) * out / H)];
      face(F, [[0, -w, 0], [0, w, 0], [m[0], w * 0.85, m[1]], [m[0], -w * 0.85, m[1]]], shade(col, 0.78), k, i, [[-w, 0], [w, 0], [w, 0.6], [-w, 0.6]]);
      face(F, [[m[0], -w * 0.85, m[1]], [m[0], w * 0.85, m[1]], [t[0], 0, t[1]]], col, k, i, [[-w, 0.6], [w, 0.6], [0, 1]]);
      if (i < 2 && h > 0.3) lathe(by(F, t[0] * 0.98, 0, t[1] - 0.02), [[0.004, 0], [0.012, 0.03], [0.003, 0.09]], 5, [122, 98, 62], k, 9, { cap: false });
    }
  };

  // ── HEAPS, FOR A STREET NOBODY CLEARS ──
  // What ends up together: a few pieces round one spot, about a metre and a half across.
  const junk = (x, y, rot, seed) => {
    const r = stuffRand(seed), p = r(1), c = Math.cos(rot), s = Math.sin(rot), L = (u, v) => [x + u * c - v * s, y + u * s + v * c];
    if (p < 0.20) {
      const h = crate(x, y, rot, seed + 1);
      if (r(2) < 0.45) crate(...L(0.03, 0.02), rot + (r(3) - 0.5) * 0.7, seed + 2, { z: h + 0.02, s: 0.42 });
      if (r(4) < 0.7) crate(...L(0.72, 0.1), rot + r(5), seed + 3);
      planks(...L(-0.5, -0.75), rot + 0.4, seed + 4, 4);
    } else if (p < 0.40) {
      drum(x, y, rot, seed + 1);
      if (r(2) < 0.65) drum(...L(0.62, 0.12), rot + 1, seed + 2, { open: r(3) < 0.5 });
      if (r(4) < 0.6) drumDown(...L(-0.25, -0.8), rot + 0.5 + r(5), seed + 3); else jerrycan(...L(-0.42, -0.32), rot + r(5) * 3, seed + 3);
    } else if (p < 0.54) {
      tyres(x, y, rot, seed + 1, 2 + Math.floor(r(2) * 3));
      if (r(3) < 0.5) tyre(...L(-0.55, 0.45), 0, seed + 5);
    } else if (p < 0.68) {
      corrugated(x, y, rot, seed + 1); if (r(2) < 0.7) corrugated(...L(0.2, 0.15), rot + 0.5 + r(3) * 0.5, seed + 2, 0.09);
      rubble(...L(-0.3, 0.2), seed + 3, 6, 0.8);
    } else if (p < 0.80) {
      blocks(x, y, rot, seed + 1, 3 + Math.floor(r(2) * 3)); rubble(...L(0, -0.45), seed + 3, 8, 0.7); if (r(3) < 0.5) pipes(...L(0.2, 0.7), rot + 1.3, seed + 4);
    } else if (p < 0.90) {
      const h = pallet(x, y, rot, seed + 1); if (r(2) < 0.6) pallet(x, y, rot + (r(3) - 0.5) * 0.4, seed + 2, { z: h });
      if (r(4) < 0.6) bundle(...L(0.85, 0.2), rot + 1, seed + 5); planks(...L(0.1, -0.8), rot, seed + 6, 5);
    } else { trolley(x, y, rot, seed + 1); bundle(...L(0.7, -0.3), rot, seed + 2); }
    if (r(20) < 0.6) weeds(...L(0.5, 0.55), seed + 8, 0.35);
    if (r(21) < 0.4) weeds(...L(-0.6, 0.3), seed + 9, 0.28);
  };

  return { crate, pallet, planks, firewood, drum, drumDown, pot, jerrycan, bucket, gasBottle, tyre, tyres, bundle, bed, awning, corrugated, blocks, rubble, pipes, trolley, wreck, weeds, tuft, junk };
}
