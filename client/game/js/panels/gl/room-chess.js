// GLASS 2 · A CHESS SET ON A ROOM'S TABLE. The position the server sends on a `games` table's piece
// (`p.board`, plugins/gametable `room.boards`) laid out in Staunton pieces on a walnut and maple
// board. Pure: batches, no GL. It decides nothing; the board string is the game.
//
// The pieces are turned, as real ones are: each is a profile (radius, height) spun on a lathe, in
// units of the square. The proportions are a tournament set's: the king about 1.8 squares tall
// with a base three quarters of a square across, the pawn under half of him. The knight isn't
// turned: its neck and head are rings swept along a spine, on a turned base.
//
// ⚠ A MAN IS READ FROM ABOVE. You play from a chair leaned over the board or from the camera over it, so what tells
// two men apart is the crown, and each has its own: a ball (pawn), a notched ring round a dark well (rook), a
// horse's head (knight), a pointed mitre with a cut in it (bishop), a ring of points round a brass bead (queen), a dome
// under a brass cross (king). And both sides' men are lighter or darker than BOTH colours of square: ebony men on
// ebony squares and boxwood on holly each lost half their set.
//
// The board's frame is the piece's: x across, z out of its front, y up. White sits at the front, so
// rank 1 is nearest +z and the a-file is on White's left, which in this frame is +x. A light square is on each player's right.

import { MAT } from './ballpark-mesh.js';

const { GLOSS, SATIN, METAL } = MAT;
const BOX = '#f1e1ba', EBONY = '#1c1715', BRASS = '#d9ac45';
const MAPLE = '#c39d6b', WALNUT = '#6b4327';

// What a face of a man is made of: [colour, surface]. `part` is chessManFaces' last word: nothing for his own wood,
// 'cut' for a cut or an eye, 'brass' for the king's cross and the queen's bead.
export function manPaint(white, part) {
  if (part === 'brass') return [BRASS, METAL];
  if (part === 'cut') return [white ? '#4a3320' : '#97826a', SATIN];
  return white ? [BOX, SATIN] : [EBONY, GLOSS];
}

// [radius, height] in squares, from the foot up
const BASE = (r) => [[0, 0], [r, 0], [r, 0.05], [r * 0.93, 0.08], [r * 0.95, 0.11], [r * 0.82, 0.15], [r * 0.62, 0.2]];
const arc = (y, r, from, n) => Array.from({ length: n + 1 }, (_, i) => { const a = (from + (90 - from) * i / n) * Math.PI / 180; return [i === n ? 0 : Math.cos(a) * r, y + Math.sin(a) * r]; });
export const PROFILE = {
  p: [...BASE(0.28), [0.14, 0.27], [0.1, 0.38], [0.18, 0.42], [0.18, 0.45], ...arc(0.58, 0.15, -47, 6)],
  r: [...BASE(0.36), [0.27, 0.26], [0.23, 0.34], [0.215, 0.62], [0.25, 0.67], [0.31, 0.71], [0.31, 0.8], [0.2, 0.8], [0.2, 0.75], [0, 0.75]],
  b: [...BASE(0.34), [0.17, 0.3], [0.1, 0.64], [0.21, 0.69], [0.21, 0.73], [0.11, 0.77], [0.15, 0.82], [0.195, 0.91], [0.19, 0.98], [0.14, 1.09], [0.06, 1.17], ...arc(1.215, 0.05, -40, 3)],
  q: [...BASE(0.38), [0.21, 0.3], [0.125, 0.84], [0.23, 0.89], [0.23, 0.93], [0.14, 0.97], [0.17, 1.07], [0.3, 1.25], [0.27, 1.26], [0.12, 1.19], [0, 1.19]],
  k: [...BASE(0.38), [0.21, 0.3], [0.14, 0.92], [0.24, 0.98], [0.24, 1.02], [0.15, 1.06], [0.18, 1.16], [0.265, 1.33], [0.26, 1.37], [0.16, 1.42], [0.05, 1.45], [0, 1.45]],
  n: [...BASE(0.34), [0.26, 0.26], [0, 0.26]],
};
// Where each man's head starts, in squares. Under it he's in its shade, column and base, all but the rim of his foot: from
// over him a boxwood man was one flat disc, his head no lighter than the base behind it.
const HEAD = { p: 0.4, r: 0.66, b: 0.66, q: 0.86, k: 0.94, n: 1 };
const shadeAt = (t, y) => (y < 0.1 ? 0.92 : y < HEAD[t] ? 0.6 + 0.2 * (y - 0.1) / (HEAD[t] - 0.1) : 1);
// how tall each man stands, in squares, whatever is on top of his profile included
export const TALL = { p: 0.73, r: 0.95, n: 1.18, b: 1.27, q: 1.42, k: 1.8 };

// The knight's neck and head, a ring at each station from his chest to his muzzle: how far forward, how high, half his
// width there, half his depth, and the way his spine is going (0 is up, 90 straight ahead).
const NECK = [[-0.03, 0.22, 0.19, 0.24, 0], [-0.07, 0.4, 0.165, 0.225, -4], [-0.09, 0.58, 0.145, 0.2, 6], [-0.06, 0.75, 0.138, 0.18, 24], [0.02, 0.88, 0.14, 0.165, 58],
  [0.12, 0.89, 0.138, 0.15, 104], [0.22, 0.82, 0.115, 0.118, 122], [0.32, 0.755, 0.096, 0.1, 122], [0.39, 0.715, 0.092, 0.092, 118]];

const KNIGHT_TURN = 0.75;   // radians

// ── A MAN AS PLAIN FACES ─────────────────────────────────────────────────────────────────────────────────────────────
// Every man there is comes from here: stood on the board, held in a hand (room-chess-play.js) and lying down.
// `emit(points, normals, shade, part)` gets each face in squares, from the man's own foot: x across, y up, z out of the
// board's front; a normal for each corner, and `part` for manPaint. White's look is toward -z. Which way round a face's
// corners go is the caller's to settle (turnedOut).
export function chessManFaces(t, white, emit, seg = 14) {
  const prof = PROFILE[t];
  if (!prof) return;
  const face = (ps, n, k = 1, part = null) => emit(ps, Array.isArray(n[0]) ? n : [n, n, n, n], k, part);
  const TAU = Math.PI * 2, dir = white ? -1 : 1;
  const spin = (pr, x, z, n, part = null, shade = () => 1) => {
    for (let i = 0; i + 1 < pr.length; i++) {
      const [r0, h0] = pr[i], [r1, h1] = pr[i + 1], l = Math.hypot(h1 - h0, r1 - r0);
      if (l < 1e-5) continue;
      const k = shade((h0 + h1) / 2, h1 < h0 - 1e-6);
      for (let j = 0; j < n; j++) {
        const a0 = j / n * TAU, a1 = (j + 1) / n * TAU;
        const P = (r, h, a) => [x + Math.cos(a) * r, h, z + Math.sin(a) * r], N = (a) => [Math.cos(a) * (h1 - h0) / l, (r0 - r1) / l, Math.sin(a) * (h1 - h0) / l];
        face([P(r0, h0, a0), P(r0, h0, a1), P(r1, h1, a1), P(r1, h1, a0)], [N(a0), N(a1), N(a1), N(a0)], k, part);
      }
    }
  };
  // a flat outline in (x, y), four corners, given thickness either side of z = 0
  const slab = (q, w, part) => {
    for (const s of [-1, 1]) face(q.map(([x, y]) => [x, y, s * w]), [0, 0, s], 1, part);
    const mx = (q[0][0] + q[2][0]) / 2, my = (q[0][1] + q[2][1]) / 2;
    q.forEach(([x0, y0], i) => {
      const [x1, y1] = q[(i + 1) % 4], l = Math.hypot(x1 - x0, y1 - y0) || 1;
      let n = [(y1 - y0) / l, -(x1 - x0) / l];
      if (n[0] * ((x0 + x1) / 2 - mx) + n[1] * ((y0 + y1) / 2 - my) < 0) n = [-n[0], -n[1]];
      face([[x0, y0, -w], [x1, y1, -w], [x1, y1, w], [x0, y0, w]], [n[0], n[1], 0], 1, part);
    });
  };
  // (a profile that turns down again is the inside of a crown, and darker)
  spin(prof, 0, 0, seg, null, (y, inside) => (inside ? 0.62 : shadeAt(t, y)));
  if (t === 'r') {
    // the battlements: six blocks bent round the rim, and the well inside them dark
    spin([[0.2, 0.756], [0, 0.756]], 0, 0, 12, 'cut');
    const R0 = 0.2, R1 = 0.31, y0 = 0.8, y1 = 0.95;
    for (let i = 0; i < 6; i++) {
      const c = i / 6 * TAU, w = TAU / 6 * 0.31, at = (r, a, y) => [Math.cos(a) * r, y, Math.sin(a) * r], out = (a, s) => [Math.cos(a) * s, 0, Math.sin(a) * s];
      for (const [a, b] of [[c - w, c], [c, c + w]]) {
        face([at(R1, a, y0), at(R1, b, y0), at(R1, b, y1), at(R1, a, y1)], [out(a, 1), out(b, 1), out(b, 1), out(a, 1)]);
        face([at(R0, a, y0), at(R0, b, y0), at(R0, b, y1), at(R0, a, y1)], [out(a, -1), out(b, -1), out(b, -1), out(a, -1)], 0.8);
        face([at(R0, a, y1), at(R1, a, y1), at(R1, b, y1), at(R0, b, y1)], [0, 1, 0]);
      }
      for (const [a, s] of [[c - w, 1], [c + w, -1]]) face([at(R0, a, y0), at(R1, a, y0), at(R1, a, y1), at(R0, a, y1)], [Math.sin(a) * s, 0, -Math.cos(a) * s], 0.9);
    }
  } else if (t === 'b') {
    // the cut in the mitre: a dark band slanting down his one side, seen from both chairs and from over him
    const rad = (y) => { for (let i = 0; i + 1 < prof.length; i++) { const [r0, h0] = prof[i], [r1, h1] = prof[i + 1]; if (y >= h0 && y <= h1 && h1 > h0 && h0 > 0.8) return r0 + (r1 - r0) * (y - h0) / (h1 - h0); } return 0.05; };
    const at = (a, up) => { let y = 1; for (let i = 0; i < 12; i++) y = (y + 1.15 - 1.1 * rad(y) * Math.cos(a) + up) / 2; const r = rad(y) + 0.007; return [-dir * Math.cos(a) * r, y, Math.sin(a) * r]; };
    for (let i = 0; i < 8; i++) {
      const a = -1.5 + i / 8 * 3, b = -1.5 + (i + 1) / 8 * 3, n = (x) => [-dir * Math.cos(x) * 0.88, 0.47, Math.sin(x) * 0.88];
      face([at(a, -0.045), at(b, -0.045), at(b, 0.045), at(a, 0.045)], [n(a), n(b), n(b), n(a)], 1, 'cut');
    }
  } else if (t === 'q') {
    // the coronet: eight points leaning out off the rim, and the bead in the middle
    for (let i = 0; i < 8; i++) {
      const c = (i + 0.5) / 8 * TAU, w = TAU / 16 * 0.86, at = (r, a, y) => [Math.cos(a) * r, y, Math.sin(a) * r], n = (a, s, y) => [Math.cos(a) * s, y, Math.sin(a) * s];
      const tip = at(0.35, c, 1.41), o = [at(0.3, c - w, 1.25), at(0.3, c + w, 1.25)], q = [at(0.225, c - w, 1.24), at(0.225, c + w, 1.24)];
      face([o[0], o[1], tip, tip], n(c, 0.94, -0.33));
      face([q[0], q[1], tip, tip], n(c, -0.75, 0.66), 0.86);
      face([o[0], q[0], tip, tip], [Math.sin(c), 0.25, -Math.cos(c)], 0.94);
      face([o[1], q[1], tip, tip], [-Math.sin(c), 0.25, Math.cos(c)], 0.94);
    }
    spin([[0.07, 1.19], [0.05, 1.23], ...arc(1.32, 0.1, -60, 6)], 0, 0, 12, 'brass');
  } else if (t === 'k') {
    // the cross, its four arms wider at their ends, square to the board
    const cy = 1.615, a = 0.04, b = 0.085, out = 0.185;
    for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const Q = (f, s) => [ux * f - uy * s, cy + uy * f + ux * s];
      slab([Q(0, -a), Q(out, -b), Q(out, b), Q(0, a)], 0.065, 'brass');
    }
  } else if (t === 'n') {
    // stood a little across the board, as players stand them: square on, his own side only ever saw the back of his neck
    const ct = Math.cos(KNIGHT_TURN), st = Math.sin(KNIGHT_TURN), yaw = ([x, y, z]) => [x * ct + z * st, y, z * ct - x * st];
    const face = (ps, n, k = 1, part = null) => emit(ps.map(yaw), (Array.isArray(n[0]) ? n : [n, n, n, n]).map(yaw), k, part);
    const M = 10, rings = NECK.map(([s, y, w, d, deg]) => {
      const g = deg * Math.PI / 180, fs = Math.cos(g), fy = -Math.sin(g);   // across his spine, toward his throat
      return Array.from({ length: M }, (_, i) => {
        const a = i / M * TAU, c = Math.cos(a), k = Math.sin(a), sq = 1 / Math.pow(Math.abs(c) ** 2.6 + Math.abs(k) ** 2.6, 1 / 2.6);
        return { p: [c * sq * w, y + k * sq * d * fy, dir * (s + k * sq * d * fs)], n: [c, k * fy, dir * k * fs] };
      });
    });
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < M; j++) {
      const q = [rings[i][j], rings[i][(j + 1) % M], rings[i + 1][(j + 1) % M], rings[i + 1][j]];
      face(q.map((v) => v.p), q.map((v) => v.n), Math.min(1, 0.72 + 0.09 * i));
    }
    // the end of his muzzle
    const end = rings.at(-1), g = NECK.at(-1)[4] * Math.PI / 180, mid = [0, NECK.at(-1)[1], dir * NECK.at(-1)[0]];
    for (let j = 0; j < M; j++) face([mid, end[j].p, end[(j + 1) % M].p, mid], [0, Math.cos(g), dir * Math.sin(g)], 0.9);
    // his mane, in steps down the back of his neck, his ears and his eyes
    const back = NECK.slice(1, 5).map(([s, y, , d, deg]) => { const h = deg * Math.PI / 180; return [s - Math.cos(h) * d, y + Math.sin(h) * d, -Math.cos(h), Math.sin(h)]; });
    for (let i = 0; i + 1 < back.length; i++) for (const [f0, f1] of [[0, 0.5], [0.5, 1]]) {
      const m = (f) => back[i].map((v, j) => v + (back[i + 1][j] - v) * f), [p, q] = [m(f0), m(f1)], w = 0.05;
      const lo = [p[0] - p[2] * 0.03, p[1] - p[3] * 0.03], hi = [q[0] - q[2] * 0.03, q[1] - q[3] * 0.03], top = [q[0] + q[2] * 0.075, q[1] + q[3] * 0.075], foot = [p[0] + p[2] * 0.015, p[1] + p[3] * 0.015];
      const V = ([s, y], x) => [x, y, dir * s];
      for (const x of [-w, w]) face([V(lo, x), V(hi, x), V(top, x), V(foot, x)], [Math.sign(x), 0, 0], 0.5);
      face([V(foot, -w), V(foot, w), V(top, w), V(top, -w)], [0, p[3], dir * p[2]], 0.5);
      face([V(top, -w), V(top, w), V(hi, w), V(hi, -w)], [0, 1, 0], 0.6);
    }
    for (const x of [-1, 1]) {
      const c = [x * 0.085, 0.98, dir * 0.02], tip = [x * 0.115, TALL.n, dir * 0.05], r = 0.058, B = [[r, 0], [0, r], [-r, 0], [0, -r]].map(([a, b]) => [c[0] + a, c[1], c[2] + b]);
      B.forEach((p, i) => { const q = B[(i + 1) % 4]; face([p, q, tip, tip], [(p[0] + q[0]) / 2 - c[0], 0.01, (p[2] + q[2]) / 2 - c[2]].map((v) => v * 28)); });
      const ex = x * 0.141, ey = 0.925, ez = dir * 0.12, e = 0.028;
      face([[ex, ey - e, ez], [ex, ey, ez + e * 1.3], [ex, ey + e, ez], [ex, ey, ez - e * 1.3]], [x, 0, 0], 1, 'cut');
    }
  }
}

// Whether a face's corners, as they come, go round so it's seen from the side its normals point to. By its diagonals,
// so a face two of whose corners meet (a tip, a pole) still answers.
export function turnedOut(q, n) {
  const a = [0, 1, 2].map((i) => q[2][i] - q[0][i]), b = [0, 1, 2].map((i) => q[3][i] - q[1][i]), m = [0, 1, 2].map((i) => n[0][i] + n[1][i] + n[2][i] + n[3][i]);
  return (a[1] * b[2] - a[2] * b[1]) * m[0] + (a[2] * b[0] - a[0] * b[2]) * m[1] + (a[0] * b[1] - a[1] * b[0]) * m[2] >= 0;
}

// Where the i-th man a side has taken stands: beside the board at that player's right hand, in two files of eight from
// their own end. [x, z] in squares from the middle of the board; `c` is who took him.
export function takenSpot(c, i) {
  const s = c === 'w' ? 1 : -1;
  return [-s * (4.75 + 0.78 * Math.floor(i / 8)), s * (3.5 - 0.95 * (i % 8))];
}

// the set as it stands with nobody playing: what a table shows until the server says otherwise
export const SET_OUT = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';

// Draws the set and the board's squares on a table top at height `top`, the board `side` metres across.
// `state.turned`: the set the other way round, White's end at the back of the table.
export function drawChessBoard(K, F0, top, side, state) {
  const F = !state?.turned ? F0 : { ...F0, P: (x, y, z) => F0.P(-x, y, -z), N: (x, y, z) => F0.N(-x, y, -z),
    pbox: (x0, x1, y0, y1, z0, z1, ...rest) => F0.pbox(-x1, -x0, y0, y1, -z1, -z0, ...rest) };
  const { pbox } = F, sq = side / 8, b0 = -side / 2;
  const board = String(state?.board || '');
  pbox(b0 - 0.02, -b0 + 0.02, top, top + 0.003, b0 - 0.02, -b0 + 0.02, '#c9a24a', 1.05, null, METAL);
  for (let f = 0; f < 8; f++) for (let R = 0; R < 8; R++) {
    const x0 = -b0 - (f + 1) * sq, z1 = -b0 - R * sq;
    // a1 (f 0, R 0) is dark
    pbox(x0, x0 + sq, top + 0.003, top + 0.005, z1 - sq, z1, (f + R) % 2 ? MAPLE : WALNUT, 1, null, SATIN);
  }
  if (board.length !== 64) return;
  // the men on it, then the ones taken, stood beside it on the table's top
  const men = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const c = board[r * 8 + f];
    if (c && c !== '.') men.push([c, -b0 - (f + 0.5) * sq, -b0 - (7 - r + 0.5) * sq, top + 0.005]);
  }
  for (const side of ['w', 'b']) [...String(state?.taken?.[side] || '')].forEach((t, i) => {
    const [x, z] = takenSpot(side, i);
    men.push([side === 'w' ? t : t.toUpperCase(), x * sq, z * sq, top]);
  });
  const down = state?.fallen === 'w' ? 'K' : state?.fallen === 'b' ? 'k' : null;
  for (const [c, x, z, y0] of men) layMan(K, F, c, x, z, y0, sq, c === down);
}

// One man into the room's mesh, his foot at (x, z). `down`: the king who's lost, a quarter turn about z, so he's on his
// side across his square with his head to his own right and his height running along x.
function layMan(K, F, c, x, z, y0, sq, down) {
  const white = c === c.toUpperCase(), t = c.toLowerCase(), s = white ? -1 : 1, r = 0.38, { P, N } = F;
  const at = down ? ([a, b, d]) => P(x + s * (b - 0.6) * sq, y0 + (r - s * a) * sq, z + d * sq) : ([a, b, d]) => P(x + a * sq, y0 + b * sq, z + d * sq);
  const lean = down ? (n) => [s * n[1], -s * n[0], n[2]] : (n) => n, o = P(0, 0, 0);
  chessManFaces(t, white, (ps, ns, k, part) => {
    const q = ps.map(at), n = ns.map(lean), [hex, surf] = manPaint(white, part);
    const room = n.map((v) => P(...v).map((w, i) => w - o[i])), out = n.map((v) => N(...v));
    if (!turnedOut(q, room)) { q.reverse(); out.reverse(); }
    K.quad(K.solid, q, out, K.C(hex, k), surf);
  }, t === 'p' ? 12 : 16);
}
