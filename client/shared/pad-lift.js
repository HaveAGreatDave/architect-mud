// A PAD THAT'S ALSO A LIFT: the one clock and the one shape (docs/proposals/pad-lifts.md).
//
// The deck is two half-moon leaves with a round shaft under them. Put away: guard glass comes up round the pad, the
// leaves draw apart under the aircraft, which the platform is holding up by its posts, the platform takes her down the
// shaft, and the leaves close over her. Brought back is the same thing run backwards, to the frame.
//
// Everybody who draws one reads it from here, so they can't disagree about when the roof is open: the room you stand in
// (panels/room-hoist.js), the street, the roofs and the air (panels/glass/pad-lifts.js), the ride down in the Stacked
// Deck (panels/carousel-ride.js), and the server, which only wants to know how long it takes.
//
// Nothing here touches the DOM or a clock of its own. Metres; x across the seam between the leaves, z along it, y up,
// 0 the deck.

export const PAD_LIFT = {
  MS: 14000,       // start to finish, either way
  R: 3.3,          // the opening's radius where nothing says otherwise
  DEPTH: 5.2,      // how far down the platform goes, at least
  LEAF_T: 0.14,    // how thick a leaf is
  POST: 0.18,      // how far under her feet the platform is: the leaves pass between them
  HOP: 0.02,       // how far the posts hold her clear of the leaves
  GUARD: 1.05,     // how high the guard glass comes up
  GUARD_OUT: 0.3,  // and how far outside the opening it stands
};

// A pad's opening, metres: across the place on its deck for an aircraft (`flags.room.stand`), or across the painted deck of
// one with no room of its own to stand in (the Stacked Deck's, client/shared/building-models.js `liftPad`)
export const padRadius = (stand) => (stand ? Math.max(stand.len || 0, stand.wid || 0) / 2 + 0.2 : 4.3);

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const ease = (u) => { const k = clamp01(u); return k * k * (3 - 2 * k); };

// Where everything is at `t`: 0 she's below with the roof shut over her, 1 she's on the deck with it shut under her.
//   open   how far the leaves have drawn apart          rise   how far up the platform is
//   guard  how far the guard glass is up                posts  how far the posts stand out of the platform
//   hop    metres her feet are clear of the deck        spin   how far the platform is turned, radians
// ⚠ THE LEAVES ONLY MOVE WHILE SHE'S AT ONE END OF THE SHAFT, never as she passes them: `rise` starts after `open` is 1
// and ends before it leaves it. scripts/shapes/pad-lift.mjs holds that.
export function liftPhase(t) {
  const k = clamp01(t);
  const open = Math.min(ease(seg(k, 0.05, 0.17)), 1 - ease(seg(k, 0.86, 0.96)));
  const rise = ease(seg(k, 0.18, 0.84));
  return {
    t: k, open, rise,
    guard: Math.min(ease(seg(k, 0, 0.045)), 1 - ease(seg(k, 0.96, 1))),
    // (the leaves have her weight before they meet, so the posts are gone from the seam by then)
    posts: 1 - ease(seg(k, 0.895, 0.93)),
    hop: PAD_LIFT.HOP * (1 - ease(seg(k, 0.93, 0.97))),
    spin: (1 - rise) * Math.PI * 2.5,
    locked: k >= 0.96, moving: k > 0 && k < 1,
  };
}
// The same, `u` of the way (0 to 1) through a move that's going `dir`, 'up' or 'down'
export const liftAt = (dir, u) => liftPhase(dir === 'up' ? u : 1 - u);

// How deep the shaft is for a craft `tall` metres high: her top has to be well under the leaves before they close
export const shaftFor = (tall = 0) => Math.max(PAD_LIFT.DEPTH, (tall || 0) + 1.2);
// Where her feet are and where the platform is, metres from the deck
export const feetAt = (P, depth) => P.hop - depth * (1 - P.rise);
export const platformAt = (P, depth) => feetAt(P, depth) - PAD_LIFT.POST;

/** What a pad is lettered in, when its room doesn't say (`decor.pad.hex`). */
export const PAD_PAINT = '#e6dccb';
const DECK_R = 3.04;   // the radius of the painted deck on a pad whose opening is less than all of it (the dealers')
const N = 32, TAU = Math.PI * 2;
const STEEL = ['#575c62', '#5e636a'], WALL = ['#2a2e33', '#30353b'], DECK = ['#43484e', '#4a4f55'];
const AMBER = '#e8a818', INK = '#141416', LIP = '#8a9096';

/**
 * The lift as flat faces: `{ p: [[x, y, z]…], n, c, k, m, glow? }`, a colour as '#hex', `k` how lit it is down the shaft,
 * `m` 'plate', 'metal', 'matte' or 'glass', `glow` a face that's its own light.
 *   R      the opening's radius       depth  the shaft's (shaftFor)
 *   paint  the marking on the leaves, '#hex', or null for bare steel      ring  the lamps' colour while it's at rest
 *   guard  whether this one has guard glass      blink  whether the warning lamps are on this instant
 */
export function liftFaces(P, { R = PAD_LIFT.R, depth = PAD_LIFT.DEPTH, paint = null, guard = true, blink = false, rim = true } = {}) {
  const out = [], T = PAD_LIFT.LEAF_T;
  const face = (p, n, c, m = 'plate', k = 1, glow = false) => out.push(glow ? { p, n, c, m, k, glow } : { p, n, c, m, k });
  const UP = [0, 1, 0], M = Math.max(R, DECK_R);
  const at = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
  const annulus = (r0, r1, y, col, m, k = 1, a0 = 0, n = N) => {
    for (let i = 0; i < n; i++) {
      const A = a0 + i / n * TAU, B = a0 + (i + 1) / n * TAU;
      face(r0 > 1e-6 ? [at(A, r0, y), at(A, r1, y), at(B, r1, y), at(B, r0, y)] : [[0, y, 0], at(A, r1, y), at(B, r1, y)], UP, typeof col === 'function' ? col(i) : col, m, k);
    }
  };
  // the light that gets down there, by how far down it is
  const dim = (y) => 1 - 0.62 * clamp01(-y / depth);

  // ── the shaft: from before there's a hole to see it through, so a picture a frame behind never looks into nothing ──
  if (P.moving) {
    const floor = -(depth + PAD_LIFT.POST + 0.25), bands = 6;
    for (let b = 0; b < bands; b++) {
      const y0 = floor * b / bands, y1 = floor * (b + 1) / bands, k = dim((y0 + y1) / 2);
      for (let i = 0; i < N; i++) {
        const A = i / N * TAU, B = (i + 1) / N * TAU, M = (A + B) / 2;
        face([at(A, R, y0), at(B, R, y0), at(B, R, y1), at(A, R, y1)], [-Math.cos(M), 0, -Math.sin(M)], WALL[(i >> 1) % 2], 'plate', k);
      }
      // a ring of light round the shaft at each storey of it, which is what tells you how far down she's gone
      if (b) for (let i = 0; i < N; i++) {
        const A = i / N * TAU, B = (i + 1) / N * TAU, M = (A + B) / 2;
        face([at(A, R - 0.012, y0 + 0.035), at(B, R - 0.012, y0 + 0.035), at(B, R - 0.012, y0 - 0.035), at(A, R - 0.012, y0 - 0.035)], [-Math.cos(M), 0, -Math.sin(M)], '#40ceec', 'matte', 0.55 + 0.45 * k, true);
      }
    }
    // four guide rails the platform runs on
    for (let q = 0; q < 4; q++) {
      const M = Math.PI / 4 + q * Math.PI / 2, w = 0.11 / R, r = R - 0.05;
      for (let b = 0; b < bands; b++) {
        const y0 = floor * b / bands, y1 = floor * (b + 1) / bands;
        face([at(M - w, r, y0), at(M + w, r, y0), at(M + w, r, y1), at(M - w, r, y1)], [-Math.cos(M), 0, -Math.sin(M)], LIP, 'metal', dim((y0 + y1) / 2));
      }
    }
    annulus(0, R, floor, '#08090a', 'matte', 0.5, 0, 16);
    // the platform, turning, with a spoke picked out so you can see it turn
    const y = platformAt(P, depth), k = dim(y), r = R - 0.07;
    annulus(0, r, y, (i) => DECK[i % 2], 'plate', k, -P.spin);
    annulus(r * 0.93, r, y + 0.004, LIP, 'metal', k, -P.spin);
    for (let s = 0; s < 8; s++) {
      const a = -P.spin + s / 8 * TAU, c = Math.cos(a), d = Math.sin(a), w = 0.06, L = r * 0.92;
      face([[-d * w, y + 0.006, c * w], [c * L - d * w, y + 0.006, d * L + c * w], [c * L + d * w, y + 0.006, d * L - c * w], [d * w, y + 0.006, -c * w]], UP, s === 0 ? AMBER : '#7d848b', 'metal', k);
    }
    for (let i = 0; i < N; i++) {
      const A = i / N * TAU, B = (i + 1) / N * TAU, M = (A + B) / 2;
      face([at(A, r, y), at(B, r, y), at(B, r, y - 0.2), at(A, r, y - 0.2)], [Math.cos(M), 0, Math.sin(M)], INK, 'metal', k);
    }
    // the posts that hold her while the leaves pass under her feet: on the seam, so they're the last thing it closes on
    if (P.posts > 0.01) for (const s of [-1, 1]) {
      const h = (PAD_LIFT.POST + 0.3) * P.posts, z = s * R * 0.3, w = 0.09;
      const q = [[-w, z - w], [w, z - w], [w, z + w], [-w, z + w]];
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4], n = [(a[0] + b[0]) / (2 * w), 0, ((a[1] + b[1]) / 2 - z) / w];
        face([[a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]]], n, LIP, 'metal', k);
      }
      face(q.map(([x, zz]) => [x, y + h, zz]), UP, INK, 'matte', k);
    }
  }

  // ── the leaves: each a half of the disc, sliding out under the roof, so what's left of it in the opening is its inner
  // part. What's painted on a leaf goes with it, which is what makes it read as the roof moving and not as a shutter ──
  if (P.open < 0.999) {
    const s = P.open * R, Y = 0.012, hz = (x) => Math.sqrt(Math.max(0, R * R - x * x)), n = 14, th = Math.acos(Math.min(1, s / R));
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const x0 = R * Math.cos(th * (1 - i / n)), x1 = R * Math.cos(th * (1 - (i + 1) / n)), tip = i === n - 1;   // even round the rim
        const q = tip ? [[x0, -hz(x0)], [x1, 0], [x0, hz(x0)]] : [[x0, -hz(x0)], [x1, -hz(x1)], [x1, hz(x1)], [x0, hz(x0)]];
        face(q.map(([x, z]) => [side * x, Y, z]), UP, STEEL[0], 'plate');
      }
      const H = hz(s);
      // its leading edge: hazard paint on top, and its own thickness, which you only see once it has parted
      const m = 14;
      for (let i = 0; i < m; i++) {
        const z0 = -H + 2 * H * i / m, z1 = -H + 2 * H * (i + 1) / m, x1 = (z) => Math.min(s + 0.16, hz(z));
        face([[side * s, Y + 0.004, z0], [side * x1(z0), Y + 0.004, z0], [side * x1(z1), Y + 0.004, z1], [side * s, Y + 0.004, z1]], UP, i % 2 ? INK : AMBER, 'matte');
      }
      if (P.open > 0.001) face([[side * s, Y, -H], [side * s, Y, H], [side * s, Y - T, H], [side * s, Y - T, -H]], [-side, 0, 0], LIP, 'metal', 0.85);
      if (!paint) continue;
      // the touchdown circles and the H, where the deck has them at rest (windshield.js helideckTex). What has slid past
      // the rim is under the roof: a corner past it comes back to the rim, and a piece all the way past isn't drawn
      const mark = (pts, y) => {
        const p = pts.map(([x, z]) => { const X = Math.min(x + s, hz(z)); return [side * X, y, z]; });
        if (pts.some(([x, z]) => x + s < hz(z) - 0.004)) face(p, UP, paint, 'matte');
      };
      for (let i = 0; i < 16; i++) {
        const A = -Math.PI / 2 + i / 16 * Math.PI, B = A + Math.PI / 16;
        for (const [r0, r1] of [[0.798, 0.842], [0.608, 0.632]]) mark([[Math.cos(A) * M * r0, Math.sin(A) * M * r0], [Math.cos(A) * M * r1, Math.sin(A) * M * r1], [Math.cos(B) * M * r1, Math.sin(B) * M * r1], [Math.cos(B) * M * r0, Math.sin(B) * M * r0]], Y + 0.003);
      }
      const hw = M * 0.26, w = M * 0.085, hh = M * 0.4;
      mark([[hw - w, -hh], [hw + w, -hh], [hw + w, hh], [hw - w, hh]], Y + 0.005);
      mark([[0, -w], [hw - w, -w], [hw - w, w], [0, w]], Y + 0.005);
    }
  }

  // ── round it: the hazard ring, the steel lip, the lamps, and the guard glass ──
  if (rim) {
    annulus(R, R + 0.18, 0.011, (i) => (i % 2 ? INK : AMBER), 'matte');
    annulus(R + 0.18, R + 0.24, 0.013, LIP, 'metal');
  }
  if (P.moving) for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * TAU, [x, , z] = at(a, R + 0.21, 0), w = 0.05, on = blink === ((i & 1) === 0);
    const q = [[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]];
    face(q.map(([X, Z]) => [X, 0.1, Z]), UP, on ? '#ffb02e' : '#5a3a10', 'matte', 1, on);
    for (let j = 0; j < 4; j++) { const A = q[j], B = q[(j + 1) % 4]; face([[A[0], 0.01, A[1]], [B[0], 0.01, B[1]], [B[0], 0.1, B[1]], [A[0], 0.1, A[1]]], [((A[0] + B[0]) / 2 - x) / w, 0, ((A[1] + B[1]) / 2 - z) / w], on ? '#ffb02e' : '#5a3a10', 'matte', 1, on); }
  }
  if (guard && P.guard > 0.01) {
    const r = R + PAD_LIFT.GUARD_OUT, h = PAD_LIFT.GUARD * P.guard, n = 16;
    for (let i = 0; i < n; i++) {
      const A = i / n * TAU, B = (i + 1) / n * TAU, M = (A + B) / 2, o = [Math.cos(M), 0, Math.sin(M)];
      face([at(A, r, 0.01), at(B, r, 0.01), at(B, r, h), at(A, r, h)], o, '#bfe4f2', 'glass');
      // the cap rail along the top of each pane, and a post at its corner
      face([at(A, r - 0.025, h), at(A, r + 0.025, h), at(B, r + 0.025, h), at(B, r - 0.025, h)], UP, '#b08d4c', 'metal');
      face([at(A, r + 0.025, h - 0.05), at(B, r + 0.025, h - 0.05), at(B, r + 0.025, h), at(A, r + 0.025, h)], o, '#b08d4c', 'metal');
      face([at(A, r - 0.025, h - 0.05), at(B, r - 0.025, h - 0.05), at(B, r - 0.025, h), at(A, r - 0.025, h)], [-o[0], 0, -o[2]], '#b08d4c', 'metal');
      const w = 0.02 / r;
      face([at(A - w, r + 0.012, 0.01), at(A + w, r + 0.012, 0.01), at(A + w, r + 0.012, h), at(A - w, r + 0.012, h)], [Math.cos(A), 0, Math.sin(A)], '#6d7278', 'metal');
      face([at(A - w, r - 0.012, 0.01), at(A + w, r - 0.012, 0.01), at(A + w, r - 0.012, h), at(A - w, r - 0.012, h)], [-Math.cos(A), 0, -Math.sin(A)], '#6d7278', 'metal');
    }
  }
  return out;
}

// The hole it needs cut in whatever the pad is painted on, metres: its radius and how far down, or null while it's shut
export const liftHole = (P, R, depth) => (P.open > 0.001 ? { r: R, down: depth + PAD_LIFT.POST + 0.3 } : null);
