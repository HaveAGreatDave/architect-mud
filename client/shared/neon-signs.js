// Hand-bent neon signs for GLASS, merged into NEON_ART (windshield.js) beside the traced Jolene's.
//
// Same run format as NEON_ART: a box `w` by `h` in the artwork's own units, baked `bake` pixels
// across, and a list of runs, each one colour of glass. Added here:
//
//   · `grp` on a run names the circuit it is on. A run with no `grp` is always lit at night.
//   · `seq` on the artwork is the flasher: a list of `{ on: [...grp], ms }` frames played in a loop.
//     A run whose circuit is off in the current frame is drawn as unlit glass, not left out, because
//     a dark tube is still a tube you can see from across the street.
//   · `ghost: true` is a run drawn only while it's lit: a flasher's other position, which as unlit
//     glass beside the lit one would read as clutter (Screw It's turning slot).
//   · `dead: true` is a run that never lights: broken glass, or a transformer that went years ago.
//   · `glass` on the artwork (0..1) draws unlit tubes by day as pale glass, that far toward grey,
//     instead of as a dark line. Without it red neon on a red wall disappears at noon.
//
// Every frame is baked once and kept, so a sign costs its frame count in textures and nothing per
// frame after that. Keep `seq` short: five or six distinct frames is plenty.

// ── TUBE CAPITALS ──────────────────────────────────────────────────────────────────────────────
// Neon lettering is bent from one tube along the centreline of each stroke, so a letter is a path,
// not a glyph outline. A font's outline stroked would be a hollow double line. Each glyph is drawn
// in a box `s` tall and `GLYPH_W[ch] * s` wide, from its top-left corner, y down.
const GLYPH_W = { A: 0.62, K: 0.54, L: 0.52, I: 0.08, V: 0.62, E: 0.52, G: 0.62, R: 0.56, S: 0.56, X: 0.62, C: 0.54, W: 0.8, T: 0.56, O: 0.6, P: 0.5, N: 0.56, ' ': 0.34 };
const GLYPH = {
  A: (g, s) => { g.moveTo(0, s); g.lineTo(0.31 * s, 0); g.lineTo(0.62 * s, s); g.moveTo(0.12 * s, 0.64 * s); g.lineTo(0.5 * s, 0.64 * s); },
  K: (g, s) => { g.moveTo(0, 0); g.lineTo(0, s); g.moveTo(0.52 * s, 0); g.lineTo(0, 0.58 * s); g.moveTo(0.16 * s, 0.44 * s); g.lineTo(0.54 * s, s); },
  C: (g, s) => {
    g.moveTo(0.54 * s, 0.16 * s);
    g.bezierCurveTo(0.44 * s, -0.04 * s, 0.02 * s, -0.05 * s, 0, 0.5 * s);
    g.bezierCurveTo(0.02 * s, 1.05 * s, 0.44 * s, 1.04 * s, 0.54 * s, 0.84 * s);
  },
  W: (g, s) => { g.moveTo(0, 0); g.lineTo(0.2 * s, s); g.lineTo(0.4 * s, 0.32 * s); g.lineTo(0.6 * s, s); g.lineTo(0.8 * s, 0); },
  T: (g, s) => { g.moveTo(0, 0); g.lineTo(0.56 * s, 0); g.moveTo(0.28 * s, 0); g.lineTo(0.28 * s, s); },
  O: (g, s) => { g.moveTo(0.6 * s, 0.5 * s); g.ellipse(0.3 * s, 0.5 * s, 0.3 * s, 0.5 * s, 0, 0, Math.PI * 2); },
  P: (g, s) => {
    g.moveTo(0, s); g.lineTo(0, 0); g.lineTo(0.26 * s, 0);
    g.bezierCurveTo(0.56 * s, 0, 0.56 * s, 0.52 * s, 0.26 * s, 0.52 * s);
    g.lineTo(0, 0.52 * s);
  },
  N: (g, s) => { g.moveTo(0, s); g.lineTo(0, 0); g.lineTo(0.56 * s, s); g.lineTo(0.56 * s, 0); },
  L: (g, s) => { g.moveTo(0, 0); g.lineTo(0, s); g.lineTo(0.52 * s, s); },
  I: (g, s) => { g.moveTo(0.04 * s, 0); g.lineTo(0.04 * s, s); },
  V: (g, s) => { g.moveTo(0, 0); g.lineTo(0.31 * s, s); g.lineTo(0.62 * s, 0); },
  E: (g, s) => {
    g.moveTo(0.52 * s, 0); g.lineTo(0, 0); g.lineTo(0, s); g.lineTo(0.52 * s, s);
    g.moveTo(0, 0.5 * s); g.lineTo(0.4 * s, 0.5 * s);
  },
  G: (g, s) => {
    // Round the bowl anticlockwise from the top right, then in along the bar.
    g.moveTo(0.6 * s, 0.2 * s);
    g.bezierCurveTo(0.5 * s, -0.04 * s, 0.02 * s, -0.06 * s, 0, 0.5 * s);
    g.bezierCurveTo(0.02 * s, 1.06 * s, 0.6 * s, 1.06 * s, 0.62 * s, 0.56 * s);
    g.lineTo(0.34 * s, 0.56 * s);
  },
  R: (g, s) => {
    g.moveTo(0, s); g.lineTo(0, 0); g.lineTo(0.3 * s, 0);
    g.bezierCurveTo(0.6 * s, 0, 0.6 * s, 0.5 * s, 0.3 * s, 0.5 * s);
    g.lineTo(0, 0.5 * s);
    g.moveTo(0.28 * s, 0.5 * s); g.lineTo(0.56 * s, s);
  },
  S: (g, s) => {
    g.moveTo(0.54 * s, 0.14 * s);
    g.bezierCurveTo(0.42 * s, -0.04 * s, 0.02 * s, -0.04 * s, 0.03 * s, 0.25 * s);
    g.bezierCurveTo(0.04 * s, 0.5 * s, 0.56 * s, 0.44 * s, 0.56 * s, 0.74 * s);
    g.bezierCurveTo(0.56 * s, 1.04 * s, 0.1 * s, 1.04 * s, 0, 0.84 * s);
  },
  X: (g, s) => { g.moveTo(0, 0); g.lineTo(0.62 * s, s); g.moveTo(0.62 * s, 0); g.lineTo(0, s); },
};
const TRACK = 0.2;   // the gap between letters, as a fraction of the cap height
const tubeWidth = (word, s) => [...word].reduce((a, ch) => a + (GLYPH_W[ch] ?? 0.5) * s, 0) + (word.length - 1) * TRACK * s;
// A word in tube capitals, centred on `cx` with its cap line at `top`.
const tubeWord = (word, cx, top, s) => (g) => {
  let x = cx - tubeWidth(word, s) / 2;
  for (const ch of word) {
    const f = GLYPH[ch];
    if (f) { g.save(); g.translate(x, top); f(g, s); g.restore(); }
    x += ((GLYPH_W[ch] ?? 0.5) + TRACK) * s;
  }
};
// ⚠ `save`/`translate` INSIDE ONE PATH. The transform applies to the points as they are added, so
// the letters land where they should and the whole word still strokes as one path.
// The same, set from its left edge at `x0`, for a word laid out beside another one.
const tubeLeft = (word, x0, top, s) => tubeWord(word, x0 + tubeWidth(word, s) / 2, top, s);

// A rounded frame cut into `n` dashes, every other one on circuit `a` and the rest on `b`: the
// two-circuit chaser every strip-club frame has, which reads as light running round the border.
function chaserFrame(x0, y0, x1, y1, r, n, c, glow, core, lw, a, b) {
  const pts = [];
  const W = x1 - x0, H = y1 - y0, per = 2 * (W + H - 4 * r) + 2 * Math.PI * r;
  const at = (t) => {   // a point at arc length t round the frame, clockwise from the top-left straight
    let d = ((t % per) + per) % per;
    const legs = [
      [W - 2 * r, (u) => [x0 + r + u, y0]],
      [Math.PI * r / 2, (u) => { const q = -Math.PI / 2 + u / r; return [x1 - r + r * Math.cos(q), y0 + r + r * Math.sin(q)]; }],
      [H - 2 * r, (u) => [x1, y0 + r + u]],
      [Math.PI * r / 2, (u) => { const q = u / r; return [x1 - r + r * Math.cos(q), y1 - r + r * Math.sin(q)]; }],
      [W - 2 * r, (u) => [x1 - r - u, y1]],
      [Math.PI * r / 2, (u) => { const q = Math.PI / 2 + u / r; return [x0 + r + r * Math.cos(q), y1 - r + r * Math.sin(q)]; }],
      [H - 2 * r, (u) => [x0, y1 - r - u]],
      [Math.PI * r / 2, (u) => { const q = Math.PI + u / r; return [x0 + r + r * Math.cos(q), y0 + r + r * Math.sin(q)]; }],
    ];
    for (const [len, f] of legs) { if (d <= len) return f(d); d -= len; }
    return [x0 + r, y0];
  };
  const seg = per / n;
  for (let i = 0; i < n; i++) pts.push({ t0: i * seg + seg * 0.18, t1: (i + 1) * seg - seg * 0.18, grp: i % 2 ? b : a });
  const dashes = (grp) => (g) => {
    for (const p of pts) {
      if (p.grp !== grp) continue;
      const [sx, sy] = at(p.t0); g.moveTo(sx, sy);
      for (let k = 1; k <= 6; k++) { const [qx, qy] = at(p.t0 + (p.t1 - p.t0) * k / 6); g.lineTo(qx, qy); }
    }
  };
  return [
    { c, glow, core, lw, grp: a, path: dashes(a) },
    { c, glow, core, lw, grp: b, path: dashes(b) },
  ];
}

const RED = { c: '#ff2a3c', glow: '#ff1030', core: '#ffe0e4' };
const PINK = { c: '#ff4fa8', glow: '#ff1e88', core: '#ffe4f2' };
const AMBER = { c: '#ffb43a', glow: '#ff8a10', core: '#fff0c8' };
const LEAF = { c: '#5ce07a', glow: '#22b84a', core: '#e2ffe8' };
const ACID = { c: '#7dff6a', glow: '#32d42a', core: '#eaffe2' };
const HAZARD = { c: '#ffd21e', glow: '#ffa800', core: '#fff6c8' };

export const NEON_SIGNS = {
  // ── THE CHERRY PIT ───────────────────────────────────────────────────────────────────────────
  // Two cherries on a forked stem, after the room description: the stems and the leaf are dark
  // glass, and the back cherry has lost the bottom-right of its curve, so it buzzes as a lopsided
  // circle. Each cherry is its own circuit: the front one holds, the back one drops out on its own,
  // the shines wink, and once a cycle the dead stems catch for a blink, which is the tube trying.
  // The name beside them is the one circuit in the place that has never failed.
  cherrypit: (() => {
    const P = Math.PI, R = 40;
    // One cherry: a circle from `a0` round to `a1` with the dimple at the top where its stem goes in.
    const fruit = (cx, cy, a0, a1) => (g) => {
      g.moveTo(cx + R * Math.cos(a0), cy + R * Math.sin(a0));
      g.arc(cx, cy, R, a0, 1.44 * P);
      g.quadraticCurveTo(cx - 3, cy - R + 2, cx + 1, cy - R + 8);
      g.quadraticCurveTo(cx + 6, cy - R + 2, cx + R * Math.cos(1.56 * P), cy + R * Math.sin(1.56 * P));
      g.arc(cx, cy, R, 1.56 * P, a1);
    };
    const arc = (cx, cy, r, a0, a1) => (g) => { g.moveTo(cx + r * Math.cos(a0), cy + r * Math.sin(a0)); g.arc(cx, cy, r, a0, a1); };
    const BX = 64, BY = 140, FX = 140, FY = 150, KX = 122, KY = 20;   // back cherry, front cherry, the fork
    return {
      w: 440, h: 200, bake: 560, glass: 0.55,
      runs: [
        // Dead glass first, so the lit tubes' halo lands on top of it.
        { ...RED, lw: 7, dead: true, path: arc(BX, BY, R, 0.12 * P, 0.62 * P) },   // the back cherry's lower curve, gone
        { ...LEAF, lw: 6, dead: true, path: (g) => {                                // the leaf, gone
          g.moveTo(KX, KY + 2); g.quadraticCurveTo(156, -2, 180, 20); g.quadraticCurveTo(146, 40, KX, KY + 2);
        } },
        // The forked stem: dead, except when it isn't.
        { ...LEAF, lw: 6, grp: 'stem', path: (g) => {
          g.moveTo(BX + 1, BY - R + 4); g.quadraticCurveTo(BX + 14, 50, KX, KY);
          g.moveTo(FX + 1, FY - R + 4); g.quadraticCurveTo(FX - 4, 60, KX, KY);
        } },
        // The back cherry, missing its bottom-right, and the front one whole, over it.
        { ...RED, lw: 7, grp: 'back', path: fruit(BX, BY, 0.62 * P, 2.12 * P) },
        { ...RED, lw: 7, grp: 'front', path: fruit(FX, FY, 0.5 * P, 2.5 * P) },
        { c: '#ffd0e4', glow: '#ff6aa8', core: '#ffffff', lw: 4.5, grp: 'shine', path: arc(FX, FY, 24, 1.06 * P, 1.34 * P) },
        { c: '#ffd0e4', glow: '#ff6aa8', core: '#ffffff', lw: 4.5, grp: 'shine2', path: arc(BX, BY, 24, 1.06 * P, 1.34 * P) },
        // The name: a small "the" and the rest in script. Sacramento is a monoline script, so its
        // stroke is close enough to the centreline of a bent tube.
        { ...PINK, lw: 2.2, word: 'the', x: 246, y: 80, size: 40 },
        { ...PINK, lw: 2.6, word: 'Cherry Pit', x: 300, y: 146, size: 70 },
      ],
      // The two cherries are on separate circuits: the back one is the bad one and drops out on its own.
      seq: [
        { on: ['front', 'back', 'shine', 'shine2'], ms: 2200 },
        { on: ['front', 'shine'], ms: 70 },
        { on: ['front', 'back', 'shine', 'shine2'], ms: 120 },
        { on: ['front', 'shine'], ms: 60 },
        { on: ['front', 'back'], ms: 900 },
        { on: [], ms: 70 },
        { on: ['front', 'back', 'shine', 'shine2'], ms: 1500 },
        { on: ['front', 'back', 'shine', 'shine2', 'stem'], ms: 90 },
        { on: ['front', 'shine'], ms: 400 },
        { on: ['front', 'back', 'shine', 'shine2'], ms: 1300 },
      ],
    };
  })(),

  // ── LIVE GIRLS ───────────────────────────────────────────────────────────────────────────────
  // Two words on two circuits inside a two-circuit chaser. LIVE comes on, then GIRLS, the frame runs
  // the whole time, and every so often the lot flashes twice and holds.
  livegirls: (() => {
    const s1 = 54, s2 = 54;
    return {
      w: 300, h: 190, bake: 420, glass: 0.55,
      runs: [
        ...chaserFrame(10, 10, 290, 180, 22, 22, AMBER.c, AMBER.glow, AMBER.core, 5, 'a', 'b'),
        { ...RED, lw: 7, grp: 'live', path: tubeWord('LIVE', 150, 30, s1) },
        { ...PINK, lw: 7, grp: 'girls', path: tubeWord('GIRLS', 150, 30 + s1 + 22, s2) },
      ],
      seq: [
        { on: ['a', 'live'], ms: 450 },
        { on: ['b', 'live', 'girls'], ms: 450 },
        { on: ['a', 'live', 'girls'], ms: 450 },
        { on: ['b', 'live', 'girls'], ms: 450 },
        { on: ['a'], ms: 160 },
        { on: ['b', 'live', 'girls'], ms: 160 },
        { on: ['a'], ms: 160 },
        { on: ['b', 'live', 'girls'], ms: 450 },
        { on: ['a', 'live', 'girls'], ms: 450 },
        { on: ['b'], ms: 450 },
      ],
    };
  })(),

  // ── XXX ──────────────────────────────────────────────────────────────────────────────────────
  // One letter at a time, all three, gone, back. Each X is its own circuit.
  xxx: (() => {
    const s = 70, top = 16;
    const x = (i) => (g) => { g.save(); g.translate(32 + i * 86, top); GLYPH.X(g, s); g.restore(); };
    return {
      w: 280, h: 102, bake: 360, glass: 0.55,
      runs: [
        { ...RED, lw: 8, grp: 'x1', path: x(0) },
        { ...RED, lw: 8, grp: 'x2', path: x(1) },
        { ...RED, lw: 8, grp: 'x3', path: x(2) },
      ],
      seq: [
        { on: ['x1'], ms: 380 },
        { on: ['x1', 'x2'], ms: 380 },
        { on: ['x1', 'x2', 'x3'], ms: 1000 },
        { on: [], ms: 180 },
        { on: ['x1', 'x2', 'x3'], ms: 180 },
        { on: [], ms: 180 },
        { on: ['x1', 'x2', 'x3'], ms: 1600 },
        { on: [], ms: 500 },
      ],
    };
  })(),

  // ── SCREW IT ─────────────────────────────────────────────────────────────────────────────────
  // The chem supply on Ironside Street. A slotted screw head in hazard yellow, the name in acid
  // green, and a run of thread under the name. The slot is on three circuits set 60 degrees apart,
  // so stepping through them turns the screw a third of a turn at a time; a slot has half-turn
  // symmetry, so three frames look like a full turn. The IT is on its own bad circuit and now and
  // then drops out, which leaves the sign saying SCREW.
  screwit: (() => {
    const HX = 104, HY = 104, R = 76, s = 74, top = 46, x0 = 222;
    const slot = (a) => (g) => {
      const c = Math.cos(a) * R * 0.66, n = Math.sin(a) * R * 0.66;
      g.moveTo(HX - c, HY - n); g.lineTo(HX + c, HY + n);
    };
    const itX = x0 + tubeWidth('SCREW', s) + (TRACK * 2 + GLYPH_W[' ']) * s;
    const end = itX + tubeWidth('IT', s);
    const thread = (g) => {
      const y = top + s + 30, k = 26;
      g.moveTo(x0, y);
      for (let x = x0, i = 0; x < end; x += k / 2, i++) g.lineTo(Math.min(end, x + k / 2), y + (i % 2 ? -9 : 9));
    };
    return {
      w: end + 22, h: 208, bake: 720, glass: 0.5,
      runs: [
        { ...HAZARD, lw: 8, path: (g) => { g.moveTo(HX + R, HY); g.arc(HX, HY, R, 0, Math.PI * 2); } },
        { ...HAZARD, lw: 3.5, path: (g) => { g.moveTo(HX + R * 0.82, HY); g.arc(HX, HY, R * 0.82, 0, Math.PI * 2); } },
        { ...HAZARD, lw: 9, grp: 's0', path: slot(-0.6) },
        { ...HAZARD, lw: 9, grp: 's1', ghost: true, path: slot(-0.6 + Math.PI / 3) },
        { ...HAZARD, lw: 9, grp: 's2', ghost: true, path: slot(-0.6 + Math.PI * 2 / 3) },
        { ...ACID, lw: 7, path: tubeLeft('SCREW', x0, top, s) },
        { ...ACID, lw: 7, grp: 'it', path: tubeLeft('IT', itX, top, s) },
        { ...HAZARD, lw: 4.5, path: thread },
      ],
      seq: [
        { on: ['s0', 'it'], ms: 2600 },
        { on: ['s1', 'it'], ms: 150 },
        { on: ['s2', 'it'], ms: 150 },
        { on: ['s0', 'it'], ms: 150 },
        { on: ['s1', 'it'], ms: 150 },
        { on: ['s2', 'it'], ms: 150 },
        { on: ['s0', 'it'], ms: 3200 },
        { on: ['s0'], ms: 90 },
        { on: ['s0', 'it'], ms: 70 },
        { on: ['s0'], ms: 1400 },
        { on: ['s0', 'it'], ms: 1800 },
      ],
    };
  })(),

  // ── NO REGERTS: TATTOO ───────────────────────────────────────────────────────────────────────
  // The parlour window's sign, upstairs over Cinder Lane: a heart run through with a dagger, the
  // way every flash sheet has one, and TATTOO under it. The heart beats (two quick, one long
  // gap), the blood off the point drips on its own circuit, and the second O is on a transformer
  // that's going, so now and then the sign says TATTO.
  tattoo: (() => {
    const s = 62, top = 186, HX = 180, HY = 96, R = 52;
    const heart = (g) => {
      g.moveTo(HX, HY + R * 0.95);
      g.bezierCurveTo(HX - R * 1.5, HY - R * 0.1, HX - R * 0.7, HY - R * 1.15, HX, HY - R * 0.45);
      g.bezierCurveTo(HX + R * 0.7, HY - R * 1.15, HX + R * 1.5, HY - R * 0.1, HX, HY + R * 0.95);
    };
    // The dagger lies corner to corner behind the heart: hilt top-left, point bottom-right.
    const ax = 92, ay = 22, bx = 262, by = 160, nx = (by - ay), ny = -(bx - ax), nl = Math.hypot(nx, ny);
    const ux = nx / nl, uy = ny / nl, L = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
    const blade = (g) => {
      const [g0x, g0y] = L(0.22), [px, py] = L(1);
      g.moveTo(g0x + ux * 7, g0y + uy * 7); g.lineTo(px, py); g.lineTo(g0x - ux * 7, g0y - uy * 7);
    };
    const guard = (g) => { const [gx, gy] = L(0.22); g.moveTo(gx + ux * 22, gy + uy * 22); g.lineTo(gx - ux * 22, gy - uy * 22); };
    const grip = (g) => { const [h0x, h0y] = L(0.02), [h1x, h1y] = L(0.2); g.moveTo(h0x, h0y); g.lineTo(h1x, h1y); g.moveTo(h0x + 7, h0y); g.arc(h0x, h0y, 7, 0, Math.PI * 2); };
    const drip = (k) => (g) => { const [px, py] = L(1); const y = py + 10 + k * 16; g.moveTo(px, y); g.lineTo(px, y + 8); };
    const W = Math.max(360, tubeWidth('TATTOO', s) + 40);
    const x0 = W / 2 - tubeWidth('TATTOO', s) / 2;
    const o2x = x0 + tubeWidth('TATTO', s) + TRACK * s;
    return {
      w: W, h: 262, bake: 560, glass: 0.55,
      runs: [
        { c: '#cfe6ff', glow: '#5aa8ff', core: '#ffffff', lw: 5, path: blade },
        { ...HAZARD, lw: 6, path: guard },
        { ...HAZARD, lw: 5, path: grip },
        { ...RED, lw: 8, grp: 'heart', path: heart },
        { ...RED, lw: 5, grp: 'd1', ghost: true, path: drip(0) },
        { ...RED, lw: 5, grp: 'd2', ghost: true, path: drip(1) },
        { ...PINK, lw: 7, path: tubeLeft('TATTO', x0, top, s) },
        { ...PINK, lw: 7, grp: 'o2', path: tubeLeft('O', o2x, top, s) },
      ],
      seq: [
        { on: ['heart', 'o2'], ms: 160 },
        { on: ['o2'], ms: 120 },
        { on: ['heart', 'o2', 'd1'], ms: 160 },
        { on: ['o2', 'd2'], ms: 760 },
        { on: ['heart', 'o2'], ms: 160 },
        { on: ['o2'], ms: 120 },
        { on: ['heart', 'd1'], ms: 160 },
        { on: ['heart'], ms: 90 },
        { on: ['d2'], ms: 760 },
      ],
    };
  })(),

  // ── NO REGERTS: THE MACHINE ──────────────────────────────────────────────────────────────────
  // A coil tattoo machine in side view, blue glass, hung in the stair door's fanlight. The needle
  // bar is on two circuits a few millimetres apart and they swap fast, which from the pavement is
  // a machine buzzing; then it stops, the way a machine does between lines.
  tattoogun: (() => {
    const frame = (g) => {
      g.moveTo(40, 52); g.lineTo(196, 52); g.lineTo(196, 86);               // the frame and its spring deck
      g.moveTo(40, 52); g.lineTo(40, 120); g.lineTo(96, 120);               // the back of the frame
    };
    const coils = (g) => {
      for (const x of [104, 146]) { g.moveTo(x, 58); g.lineTo(x, 112); g.lineTo(x + 30, 112); g.lineTo(x + 30, 58); g.closePath(); }
    };
    const tube = (g) => { g.moveTo(196, 86); g.lineTo(204, 96); g.lineTo(254, 168); g.moveTo(186, 96); g.lineTo(240, 172); };
    const needle = (d) => (g) => { g.moveTo(180, 64 + d); g.lineTo(262, 182 + d); };
    const spark = (g) => { for (const [dx, dy] of [[-10, 0], [10, 0], [0, -10], [0, 10]]) { g.moveTo(264, 186); g.lineTo(264 + dx, 186 + dy); } };
    return {
      w: 300, h: 210, bake: 420, glass: 0.5,
      runs: [
        { c: '#5aa8ff', glow: '#1a6cff', core: '#e4f0ff', lw: 6, path: frame },
        { ...AMBER, lw: 5, path: coils },
        { c: '#5aa8ff', glow: '#1a6cff', core: '#e4f0ff', lw: 5, path: tube },
        { ...PINK, lw: 4, grp: 'n0', path: needle(0) },
        { ...PINK, lw: 4, grp: 'n1', ghost: true, path: needle(-7) },
        { ...HAZARD, lw: 3.5, grp: 'spark', ghost: true, path: spark },
      ],
      seq: [
        { on: ['n0'], ms: 1500 },
        { on: ['n1', 'spark'], ms: 45 },
        { on: ['n0'], ms: 45 },
        { on: ['n1', 'spark'], ms: 45 },
        { on: ['n0'], ms: 45 },
        { on: ['n1'], ms: 45 },
        { on: ['n0', 'spark'], ms: 45 },
        { on: ['n1'], ms: 45 },
      ],
    };
  })(),

  // ── NO REGERTS: WALK INS ─────────────────────────────────────────────────────────────────────
  // In the shuttered unit's one unshuttered pane, at eye height for somebody coming out of the
  // club next door. An arrow points at the stair door. INS is on its own circuit and has gone
  // intermittent, so for a few seconds a minute the window just says WALK.
  walkins: (() => {
    const s = 44, x0 = 20;
    const insX = x0 + tubeWidth('WALK', s) + (TRACK * 2 + GLYPH_W[' ']) * s;
    const end = insX + tubeWidth('INS', s);
    const arrow = (g) => { const y = 92, ax = x0 + 4, bx = end - 6; g.moveTo(ax, y); g.lineTo(bx, y); g.moveTo(bx - 14, y - 10); g.lineTo(bx, y); g.lineTo(bx - 14, y + 10); };
    return {
      w: end + 24, h: 112, bake: 360, glass: 0.5,
      runs: [
        { ...RED, lw: 6, path: tubeLeft('WALK', x0, 18, s) },
        { ...RED, lw: 6, grp: 'ins', path: tubeLeft('INS', insX, 18, s) },
        { ...AMBER, lw: 4.5, grp: 'arrow', path: arrow },
      ],
      seq: [
        { on: ['ins', 'arrow'], ms: 900 },
        { on: ['ins'], ms: 400 },
        { on: ['ins', 'arrow'], ms: 900 },
        { on: ['ins'], ms: 400 },
        { on: ['ins', 'arrow'], ms: 5200 },
        { on: ['arrow'], ms: 80 },
        { on: ['ins', 'arrow'], ms: 60 },
        { on: ['arrow'], ms: 3000 },
      ],
    };
  })(),

  // ── OPEN ─────────────────────────────────────────────────────────────────────────────────────
  // No Regerts' rose: a full bloom in red tube, a green stem with two leaves and a thorn, over a banner scroll. The
  // petals are on two circuits and the outer one breathes, the way a tired transformer does.
  rose: (() => {
    const GREEN = { c: '#3aff7a', glow: '#10c850', core: '#e0ffe8' }, CX = 150, CY = 104;
    const inner = (g) => {
      // the bud: a spiral wound three times, tight in the middle
      for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI * 5, r = 6 + i * 0.55; const x = CX + r * Math.cos(a), y = CY - 4 + r * Math.sin(a) * 0.8; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    };
    const outer = (g) => {
      // five scalloped petals round the bud, each the outward half of a circle
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + i * 2 * Math.PI / 5, px = CX + 40 * Math.cos(a), py = CY + 36 * Math.sin(a);
        g.moveTo(px + 24 * Math.cos(a - 1.9), py + 24 * Math.sin(a - 1.9)); g.arc(px, py, 24, a - 1.9, a + 1.9);
      }
    };
    const stem = (g) => { g.moveTo(CX, CY + 58); g.bezierCurveTo(CX - 10, CY + 100, CX + 14, CY + 130, CX + 4, CY + 170); };
    const leaves = (g) => {
      g.moveTo(CX - 2, CY + 96); g.quadraticCurveTo(CX - 52, CY + 70, CX - 64, CY + 104); g.quadraticCurveTo(CX - 30, CY + 112, CX - 2, CY + 96);
      g.moveTo(CX + 6, CY + 128); g.quadraticCurveTo(CX + 56, CY + 104, CX + 66, CY + 138); g.quadraticCurveTo(CX + 30, CY + 146, CX + 6, CY + 128);
      g.moveTo(CX - 5, CY + 116); g.lineTo(CX - 16, CY + 110);
    };
    const banner = (g) => {
      g.moveTo(28, 236); g.lineTo(52, 220); g.lineTo(248, 220); g.lineTo(272, 236); g.lineTo(248, 252); g.lineTo(52, 252); g.lineTo(28, 236);
      g.moveTo(52, 220); g.lineTo(36, 206); g.moveTo(248, 220); g.lineTo(264, 206);
    };
    return {
      w: 300, h: 266, bake: 520, glass: 0.55,
      runs: [
        { ...GREEN, lw: 6, path: stem },
        { ...GREEN, lw: 5, path: leaves },
        { ...RED, lw: 6, path: inner },
        { ...RED, lw: 7, grp: 'bloom', path: outer },
        { ...AMBER, lw: 5, path: banner },
      ],
      seq: [{ on: ['bloom'], ms: 6200 }, { on: [], ms: 90 }, { on: ['bloom'], ms: 70 }, { on: [], ms: 140 }, { on: ['bloom'], ms: 3800 }],
    };
  })(),
  // A shop's OPEN sign, for the window or the pier beside the door: red capitals in an amber
  // frame. Any shop can carry it; it has no flasher.
  open: (() => {
    const s = 48, w = tubeWidth('OPEN', s) + 60;
    return {
      w, h: 100, bake: 260, glass: 0.5,
      runs: [
        { ...AMBER, lw: 4, path: (g) => {
          const x0 = 8, y0 = 8, x1 = w - 8, y1 = 92, r = 16;
          g.moveTo(x0 + r, y0); g.lineTo(x1 - r, y0); g.arcTo(x1, y0, x1, y0 + r, r);
          g.lineTo(x1, y1 - r); g.arcTo(x1, y1, x1 - r, y1, r);
          g.lineTo(x0 + r, y1); g.arcTo(x0, y1, x0, y1 - r, r);
          g.lineTo(x0, y0 + r); g.arcTo(x0, y0, x0 + r, y0, r);
        } },
        { ...RED, lw: 6, path: tubeWord('OPEN', w / 2, 26, s) },
      ],
    };
  })(),
};
