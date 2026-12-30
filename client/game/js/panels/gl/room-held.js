// GLASS 2 · WHAT'S IN A HAND. Somebody in a room doing something with their hands that brought nothing of its own
// to draw: a player eating or dosing (plugins/roomstage sends their `act`), a resident's habit taken standing
// (plugins/npc-drugs), somebody on their phone, at a meal, writing, counting money, dealing. gl/figure-reach.js says
// what's held in each hand, and gl/figure-grips.js where it sits in the hand (its frame: x along it, y its face, z
// across), with the fingers already closed on it; this draws it there off the hand's bone of the figure
// gl/room-people.js posed. A meal's plate and pans (gl/room-meals.js) and a session at the table (gl/room-stash.js)
// draw their own.
//
// Posed every frame into the room's props layer after the meals and the stash, into the same batch.

import { grid, ellipsoid, lin, vtx, MAT } from './ballpark-mesh.js';
import { FIGURE_BONE } from '../figure.js';
import { heldFrame, handPoint, CRATE } from './figure-reach.js';
import { handScaleOf } from '../figure.js';
import { PHONE_SIZE } from './figure-grips.js';
import { noteSheet, noteOf, NOTE_HL, NOTE_HW } from './banknote.js';
import { BILLS } from '../../../../shared/tip-bills.js';
import { gadget, GRIP_OF } from './stage-held.js';
import { setVoidWarp, setVoidDome } from './room-void.js';   // the X-90's strikes bend the void's wireframe

const UNLIT = 40;
const C = (h) => lin(h);
// a cigarette's filter is the city's cyan for most people (gl/actor-smoke.js FILTERS, on the street), cork for the rest
const GLASS_G = C('#2f5a2a'), GLASS_B = C('#6a3a14'), PAPER = C('#ecebe4'), FILTER = C('#15c4d0'), CORK = C('#c8884a'), EMBER = [1.6, 0.5, 0.12];
// a cigar's leaf, its band and its ash; a cigarillo's (and a blunt's) wrap and a cigarillo's plastic tip
const LEAF = C('#6a4426'), BAND_GOLD = C('#d8a838'), BAND_RED = C('#a82a24'), ASH = C('#a8a49c');
const WRAP = C('#5a3a22'), WRAP_DARK = C('#3e2616'), TIP_WHITE = C('#e8e4da'), TIP_AMBER = C('#c08a3a');
const PILL = C('#eceef4'), BARREL = C('#dfe8ee'), PLUNGER = C('#2a2c30'), STEEL = C('#c4c8cc'), PIPE = C('#d8eaf0'), RAG = C('#b8a888');
const CAN = C('#b8342a'), CAN_TOP = C('#c8ccd0'), BREAD = C('#c89a5a'), FILL = C('#7a9a3a'), LIGHTER = C('#d84a2a');
const BUN = C('#d9a05c'), BUN_TOP = C('#b8743a'), FRANK = C('#9a3c1c'), MUSTARD = C('#e8c020'), PATTY = C('#4a2a18'), CHEESE = C('#f0b830'), LETTUCE = C('#6aa83a');
const CUTLERY = C('#b8bcc0'), KNIFE_H = C('#2a2420'), CARD_BACK = C('#a0282a'), CARD_FACE = C('#f2f0ea');
// a paperback, a TV remote and a game controller (the home acts, actor3d.js sitBookPose and the rest)
const BOOK_COVER = C('#7a2e2a'), BOOK_PAGES = C('#e8dfc4'), REMOTE = C('#1c1c20'), REMOTE_KEY = C('#8a8f98'), PAD_RED = C('#c0302a'), CONTROLLER = C('#2a2c33');
const PRINT = C('#6a6c72'), KIT = C('#ff8f2e'), KIT_FOLD = C('#e87317');
const PAD_PAPER = C('#efe9c8'), PAD_BACK = C('#6a5a44'), PEN = C('#20304a'), PEN_TIP = C('#d8d8d8');
const MUGS = ['#e8e2d6', '#2a4a6a', '#a83a2a', '#3a3a3a', '#d8b040'].map(C);
const SPRAY_COLS = ['#d8ff3a', '#ff3a8a', '#2a9aff', '#ff7a1a', '#1a1a20', '#f2f2ee'].map(C);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
// a bind-space point carried into the room by a hand's bone (the record's 3×4 rows)
function onBone(rec, bone, p) {
  const m = rec.rows, o = bone * 12;
  return [0, 1, 2].map((r) => m[o + r * 4] * p[0] + m[o + r * 4 + 1] * p[1] + m[o + r * 4 + 2] * p[2] + m[o + r * 4 + 3]);
}
// A turned shape from A toward B: `prof` [[t, r]], t from 0 at A to 1 at B, r in metres.
function lathe(b, A, B, prof, col, mat, segs = 12) {
  const d = sub(B, A), ax = unit(d), U = unit(cross(ax, Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), V = cross(ax, U);
  const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
  grid(b, prof.length, segs, (i, j) => {
    const [t, r] = prof[i], a = (j / segs) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
    return [A[0] + d[0] * t + U[0] * c + V[0] * s, A[1] + d[1] * t + U[1] * c + V[1] * s, A[2] + d[2] * t + U[2] * c + V[2] * s];
  }, { col, mat, centre: mid });
}
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
// a point given in a frame's own terms (x along, y its face, z across)
const P = (F, x, y, z) => [F.o[0] + F.X[0] * x + F.Y[0] * y + F.Z[0] * z, F.o[1] + F.X[1] * x + F.Y[1] * y + F.Z[1] * z, F.o[2] + F.X[2] * x + F.Y[2] * y + F.Z[2] * z];
// One face, four corners in order round it, facing n.
function face(b, a, bb, c, d, n, col, mat) {
  for (const v of [a, bb, c, a, c, d]) vtx(b, v, n, [0, 0], col, mat);
}
// A box in a frame: its middle (x, y, z in the frame) and half sizes. `cols` colours its six faces, +x -x +y -y +z -z.
function obox(b, F, [x, y, z], [hx, hy, hz], cols, mat) {
  const c = (i) => (Array.isArray(cols[0]) ? cols[i] : cols);
  const q = (sx, sy, sz) => P(F, x + sx * hx, y + sy * hy, z + sz * hz);
  const nx = F.X, ny = F.Y, nz = F.Z, neg = (v) => mul(v, -1);
  face(b, q(1, -1, -1), q(1, 1, -1), q(1, 1, 1), q(1, -1, 1), nx, c(0), mat);
  face(b, q(-1, -1, 1), q(-1, 1, 1), q(-1, 1, -1), q(-1, -1, -1), neg(nx), c(1), mat);
  face(b, q(-1, 1, -1), q(-1, 1, 1), q(1, 1, 1), q(1, 1, -1), ny, c(2), mat);
  face(b, q(-1, -1, 1), q(-1, -1, -1), q(1, -1, -1), q(1, -1, 1), neg(ny), c(3), mat);
  face(b, q(-1, -1, 1), q(1, -1, 1), q(1, 1, 1), q(-1, 1, 1), nz, c(4), mat);
  face(b, q(1, -1, -1), q(-1, -1, -1), q(-1, 1, -1), q(1, 1, -1), neg(nz), c(5), mat);
}

// ── A phone ──────────────────────────────────────────────────────────────────────────────────────────────────────
// A phone in its case, the screen on its face (the grip's y), its top along x: a rounded body with a lip round the
// glass, buttons, a charging slot, and its cameras on the back in one of three makes. What's on it is picked per person and
// moves on every few seconds, so a room of people on their phones isn't one screen copied: a feed scrolling, a chat,
// a video, a map, a game, a call, a page of text, or the lock screen.
const CASES = ['#1c1d22', '#2a3550', '#6a2a2a', '#d8d4cc', '#3a5a3a', '#c86a9a'].map(C);
const SCREENS = [
  { bg: [0.9, 0.92, 0.95], rows: [[0.35, 0.55, 0.95], [0.75, 0.75, 0.78]], kind: 'feed' },
  { bg: [0.08, 0.1, 0.12], rows: [[0.2, 0.75, 0.4], [0.5, 0.52, 0.56]], kind: 'chat' },
  { bg: [0.05, 0.05, 0.06], rows: [[1.3, 0.6, 0.25], [0.3, 0.55, 1.2]], kind: 'video' },
  { bg: [0.75, 0.82, 0.68], rows: [[0.95, 0.85, 0.55], [0.45, 0.6, 0.85]], kind: 'map' },
  { bg: [0.25, 0.08, 0.35], rows: [[1.4, 0.3, 0.8], [0.4, 1.3, 0.5]], kind: 'game' },
  { bg: [0.1, 0.35, 0.2], rows: [[0.9, 0.95, 0.9], [1.3, 0.3, 0.25]], kind: 'call' },
  { bg: [0.95, 0.93, 0.88], rows: [[0.25, 0.25, 0.28], [0.45, 0.45, 0.48]], kind: 'text' },
  { bg: [0.12, 0.16, 0.3], rows: [[0.9, 0.92, 1.0], [0.5, 0.55, 0.7]], kind: 'lock' },
];
const SCREEN_MS = 4200;
const hash = (n) => { let h = n * 2654435761 >>> 0; h ^= h >>> 13; h = Math.imul(h, 1274126177) >>> 0; return (h ^ (h >>> 16)) >>> 0; };
// a flat rectangle in the frame's x-z plane at height y, `w` across and `h` along, facing +y
function plate(b, F, x, y, z, h, w, col, mat) {
  face(b, P(F, x - h / 2, y, z - w / 2), P(F, x - h / 2, y, z + w / 2), P(F, x + h / 2, y, z + w / 2), P(F, x + h / 2, y, z - w / 2), F.Y, col, mat);
}
// The outline of a rounded slab, `h` along and `w` across (halves) with corners of radius r, as [x, z, nx, nz] round it.
const CORNER = 4;
const outline = (h, w, r) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sz], q) => Array.from({ length: CORNER + 1 }, (_, i) => {
  const a = (q + i / CORNER) * Math.PI / 2, nx = Math.cos(a), nz = Math.sin(a);
  return [sx * (h - r) + nx * r, sz * (w - r) + nz * r, nx, nz];
}));
// one of those filled in at height y, facing up (`up` 1) or down (-1), its middle at (x, z)
function slab(b, F, ring, x, y, z, up, col, mat) {
  const n = mul(F.Y, up), m = P(F, x, y, z), at = (q) => P(F, x + q[0], y, z + q[1]);
  for (let i = 0; i < ring.length; i++) {
    const p = at(ring[i]), q = at(ring[(i + 1) % ring.length]);
    vtx(b, m, n, [0, 0], col, mat); vtx(b, up > 0 ? q : p, n, [0, 0], col, mat); vtx(b, up > 0 ? p : q, n, [0, 0], col, mat);
  }
}
// the side between two of them, `lo` at y0 and `hi` at y1; `lean` tips its shading up (1) or down (-1) on a bevel
function band(b, F, lo, y0, hi, y1, lean, col, mat, x = 0, z = 0) {
  const at = (q, y) => P(F, x + q[0], y, z + q[1]), nor = (q) => unit(add(add(mul(F.X, q[2]), mul(F.Z, q[3])), mul(F.Y, lean)));
  for (let i = 0; i < lo.length; i++) {
    const k = (i + 1) % lo.length, A = at(lo[i], y0), B = at(lo[k], y0), D = at(hi[i], y1), E = at(hi[k], y1), na = nor(lo[i]), nb = nor(lo[k]);
    vtx(b, A, na, [0, 0], col, mat); vtx(b, D, na, [0, 0], col, mat); vtx(b, E, nb, [0, 0], col, mat);
    vtx(b, A, na, [0, 0], col, mat); vtx(b, E, nb, [0, 0], col, mat); vtx(b, B, nb, [0, 0], col, mat);
  }
}
const PH = (() => {
  const { H, W } = PHONE_SIZE, h = H / 2, w = W / 2, r = 0.0105;
  return {
    edge: outline(h, w, r), back: outline(h - 0.0022, w - 0.0022, r - 0.0018), lip: outline(h - 0.0009, w - 0.0009, r - 0.0007),
    glass: outline(h - 0.0022, w - 0.0022, r - 0.0018), screen: outline(h - 0.0048, w - 0.0042, r - 0.004),
    island: outline(0.0155, 0.0155, 0.0055), bar: outline(0.0085, w - 0.007, 0.0055), pill: outline(0.02, 0.0085, 0.0084), hole: outline(0.0018, 0.0018, 0.0017),
  };
})();
const BLACK = C('#0b0c0f'), LENS = C('#14202e'), RING = C('#8d929a'), FLASH = C('#f4ead0'), BEZEL = C('#050506'), CRACK = [0.8, 0.85, 0.9];
const STICKERS = ['#e8c020', '#d8385a', '#3ac0a8', '#f0f0ea'].map(C);
// a lens on the back: a steel ring stood off it and dark glass in the middle
function lens(b, F, x, y, z, r) {
  lathe(b, P(F, x, y, z), P(F, x, y - 0.0011, z), [[0, r], [1, r], [1, r * 0.74]], RING, MAT.METAL, 10);
  lathe(b, P(F, x, y - 0.0007, z), P(F, x, y - 0.0009, z), [[0, r * 0.76], [1, 0.0001]], LENS, MAT.GLOSS, 10);
}
// `wake` (0..1) is how lit the screen is: dark out of the pocket, and on by the time it's up (gl/figure-reach.js phoneDraw)
export function drawPhone(b, F, seed, wake = 1) {
  const { H, W, T } = PHONE_SIZE, t = T / 2, own = hash(seed * 17 + 3), col = CASES[seed % CASES.length];
  // the case: its back, a bevel, the side and the lip that stands round the glass
  slab(b, F, PH.back, 0, -t, 0, -1, col, MAT.SATIN);
  band(b, F, PH.back, -t, PH.edge, -t + 0.002, -0.9, col, MAT.SATIN);
  band(b, F, PH.edge, -t + 0.002, PH.edge, t - 0.0012, 0, col, MAT.SATIN);
  band(b, F, PH.edge, t - 0.0012, PH.lip, t, 0.9, col, MAT.SATIN);
  band(b, F, PH.lip, t, PH.glass, t - 0.0002, 1, col, MAT.SATIN);
  // the buttons down one side, the charging slot and the speaker holes in the foot
  for (const [x, l] of [[0.026, 0.0055], [0.008, 0.0045], [-0.004, 0.0045]]) obox(b, F, [x, 0, -W / 2 - 0.0003], [l, 0.0012, 0.0007], RING, MAT.METAL);
  obox(b, F, [-H / 2 - 0.0001, 0, 0], [0.0003, 0.0011, 0.0042], BLACK, MAT.GLOSS);
  for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) obox(b, F, [-H / 2 - 0.0001, 0, sd * (0.0095 + i * 0.0026)], [0.0003, 0.0007, 0.0007], BLACK, MAT.GLOSS);
  // the cameras, one of three makes: a square island in the corner, a bar right across, or a pill down one side
  const make = own % 3, up = 0.0014, yb = -t - up;
  const [ring, cx, cz, eyes] = make === 0 ? [PH.island, H / 2 - 0.0215, W / 2 - 0.0215, [[0.0065, 0.0065, 0.0052], [-0.0065, 0.0065, 0.0052], [0, -0.0075, 0.0052]]]
    : make === 1 ? [PH.bar, H / 2 - 0.024, 0, [[0, 0.013, 0.0058], [0, -0.001, 0.0058]]]
      : [PH.pill, H / 2 - 0.028, W / 2 - 0.0155, [[0.0105, 0, 0.006], [-0.0055, 0, 0.006]]];
  const isl = make === 1 ? BLACK : mul(col, 0.72);
  band(b, F, ring, yb, ring, -t, 0, isl, MAT.SATIN, cx, cz); slab(b, F, ring, cx, yb, cz, -1, isl, make === 1 ? MAT.GLOSS : MAT.SATIN);
  for (const [x, z, r] of eyes) lens(b, F, cx + x, yb, cz + z, r);
  const [fx, fz] = make === 0 ? [-0.0105, -0.0105] : make === 1 ? [0, -0.015] : [-0.0155, 0];
  lathe(b, P(F, cx + fx, yb, cz + fz), P(F, cx + fx, yb - 0.0003, cz + fz), [[0, 0.0019], [1, 0.0019], [1, 0.0001]], FLASH, MAT.SATIN, 8);
  // a sticker on the back of one in three
  if (own % 9 < 3) slab(b, F, PH.island, -0.03, -t - 0.0002, own % 2 ? 0.006 : -0.005, -1, STICKERS[(own >>> 4) % STICKERS.length], MAT.SATIN);
  // the glass to its edges, and the picture under it
  slab(b, F, PH.glass, 0, t - 0.0002, 0, 1, BEZEL, MAT.GLOSS);
  const tick = Math.floor(performance.now() / SCREEN_MS), h = hash(seed * 31 + tick), sc = SCREENS[(hash(seed) + (h % 5 === 0 ? tick : 0)) % SCREENS.length];
  const y0 = t + 0.0002, lit = (c) => mul(c, wake);
  if (wake > 0.02) {
    slab(b, F, PH.screen, 0, y0, 0, 1, lit(sc.bg), UNLIT);
    const rows = sc.kind === 'lock' || sc.kind === 'call' ? 2 : sc.kind === 'video' || sc.kind === 'game' ? 3 : 6;
    const scroll = sc.kind === 'feed' || sc.kind === 'text' ? ((performance.now() / 1000) * 0.4 + (seed % 7)) % 1 : 0;
    for (let r = 0; r < rows; r++) {
      const g = hash(h + r * 7), x = 0.38 - ((r + 0.5 + scroll) % rows) * (0.76 / rows), wide = 0.35 + (g % 50) / 100;
      const z = sc.kind === 'chat' ? (g % 2 ? -0.18 : 0.18) : sc.kind === 'lock' ? 0 : -0.4 + wide / 2;
      const tall = sc.kind === 'video' || sc.kind === 'game' ? 0.18 : sc.kind === 'lock' && !r ? 0.12 : 0.05;
      // (kept on the glass, whatever its width)
      const across = W * 0.88 * (sc.kind === 'video' ? 0.9 : wide), room = W / 2 - 0.0055 - across / 2;
      plate(b, F, x * H, y0 + 0.0002 * (1 + (r % 2)), Math.max(-room, Math.min(room, z * W)), H * tall, across, lit(sc.rows[r % 2]), UNLIT);
    }
    // the clock and the battery along the top
    for (const [z, w] of [[-0.3, 0.14], [0.32, 0.1]]) plate(b, F, H * 0.445, y0 + 0.0004, z * W, 0.0022, W * w, lit(sc.rows[1]), UNLIT);
  }
  // the front camera in its hole, and on one in six the glass is cracked from a corner
  slab(b, F, PH.hole, H * 0.445, y0 + 0.0006, 0, 1, BLACK, MAT.GLOSS);
  if (own % 6 === 0) for (let i = 0; i < 4; i++) {
    const a = Math.PI + 0.25 + i * 0.36, l = 0.018 + ((own >>> i) % 5) * 0.006, o = [H / 2 - 0.008, W / 2 - 0.007], d = [Math.cos(a), -Math.abs(Math.sin(a))];
    const q = (k, sd) => P(F, o[0] + d[0] * l * k - d[1] * sd, y0 + 0.0007, o[1] + d[1] * l * k + d[0] * sd);
    face(b, q(0, 0.0003), q(1, 0.0001), q(1, -0.0001), q(0, -0.0003), F.Y, mul(CRACK, 0.35 + 0.4 * wake), UNLIT);
  }
}

// ── Knives and forks ──────────────────────────────────────────────────────────────────────────────────────────────
// From where the index presses (0) back to the handle's end (x < 0) and out to the business end (x > 0), the handle's
// top up (y). A fork's head bends a little toward its hollow: up for a fork eaten with (forkUp), down for one held
// tines down to pin (forkDown).
function drawCutlery(b, F, kind) {
  if (kind === 'knife') {
    obox(b, F, [-0.068, 0, 0], [0.0525, 0.0045, 0.0085], KNIFE_H, MAT.SATIN);
    obox(b, F, [-0.012, 0, 0], [0.004, 0.003, 0.005], STEEL, MAT.METAL);
    // the blade, its edge down, narrowing to the point
    for (let i = 0; i < 5; i++) {
      const x0 = -0.008 + i * 0.02, w = 0.0095 - i * 0.0013;
      obox(b, F, [x0 + 0.01, -0.0035 + (0.0095 - w) * 0.5, 0], [0.01, w, 0.0009], STEEL, MAT.METAL);
    }
    return;
  }
  const bend = kind === 'forkDown' ? -1 : 1;
  // the handle, wider toward its end, and the neck
  for (let i = 0; i < 4; i++) obox(b, F, [-0.11 + i * 0.026, 0, 0], [0.013, 0.0016, 0.0058 - i * 0.0008], CUTLERY, MAT.METAL);
  obox(b, F, [0.003, 0, 0], [0.012, 0.0014, 0.0026], CUTLERY, MAT.METAL);
  if (kind === 'spoon') {
    const c = P(F, 0.046, 0.003 * bend, 0);
    ellipsoid(b, c, [F.X, F.Y, F.Z], [0.024, 0.006, 0.017], 4, 10, CUTLERY, MAT.METAL);
    return;
  }
  // the fork's head, then its four tines out from it, rising toward the hollow
  obox(b, F, [0.026, 0.001 * bend, 0], [0.01, 0.0015, 0.011], CUTLERY, MAT.METAL);
  for (let t = 0; t < 4; t++) {
    const z = (t - 1.5) * 0.0062;
    obox(b, F, [0.052, 0.003 * bend, z], [0.017, 0.0012, 0.0013], CUTLERY, MAT.METAL);
  }
}

// One thing in one hand. `end` and `tip` are its two ends in the room, `c` where it's held, `F` its whole frame.
function draw(b, kind, { c, tip, end, F }, seed, wake = 1) {
  if (kind === 'bottle') {
    const brown = seed % 2 ? GLASS_B : GLASS_G;
    // the body from the base, the shoulder, the neck to the lip, and the cap's rim
    lathe(b, end, tip, [[0, 0.001], [0.004, 0.029], [0.02, 0.031], [0.6, 0.031], [0.7, 0.022], [0.78, 0.013], [0.97, 0.0115], [1, 0.0125]], brown, MAT.GLOSS, 14);
    lathe(b, lerp3(end, tip, 0.14), lerp3(end, tip, 0.42), [[0, 0.0318], [1, 0.0318]], C('#e8dcc0'), MAT.SATIN, 14);
  } else if (kind === 'liquor') {
    // a spirit bottle: the body, square-shouldered, a label round it, a long neck and a steel pour spout
    lathe(b, end, tip, [[0, 0.001], [0.004, 0.034], [0.58, 0.035], [0.66, 0.03], [0.72, 0.014], [0.86, 0.012], [0.87, 0.009], [1, 0.003]], seed % 2 ? GLASS_B : C('#c8d0cc'), MAT.GLOSS, 12);
    lathe(b, lerp3(end, tip, 0.12), lerp3(end, tip, 0.4), [[0, 0.0352], [1, 0.0352]], seed % 3 ? C('#efe6d2') : C('#1a1a1a'), MAT.SATIN, 12);
    lathe(b, lerp3(end, tip, 0.86), tip, [[0, 0.006], [0.3, 0.004], [1, 0.0025]], STEEL, MAT.METAL, 6);
  } else if (kind === 'glass') {
    // a rocks glass with a short pour in it
    lathe(b, end, tip, [[0, 0.001], [0.02, 0.037], [1, 0.039]], C('#d8e4e6'), MAT.GLOSS, 12);
    lathe(b, lerp3(end, tip, 0.22), lerp3(end, tip, 0.55), [[0, 0.0395], [1, 0.0395]], C('#b0601a'), MAT.GLOSS, 12);
  } else if (kind === 'pint') {
    lathe(b, end, tip, [[0, 0.001], [0.02, 0.031], [1, 0.039]], C('#d8e4e6'), MAT.GLOSS, 12);
    lathe(b, lerp3(end, tip, 0.05), lerp3(end, tip, 0.82), [[0, 0.033], [1, 0.0392]], C('#c8801a'), MAT.GLOSS, 12);
    lathe(b, lerp3(end, tip, 0.82), tip, [[0, 0.0393], [1, 0.0395]], C('#f2ead6'), MAT.SATIN, 12);
  } else if (kind === 'shaker') {
    // a Boston shaker: the big tin in the hand and the small one jammed into its mouth, upside down
    lathe(b, end, lerp3(end, tip, 0.62), [[0, 0.001], [0.03, 0.034], [1, 0.045]], STEEL, MAT.METAL, 14);
    lathe(b, lerp3(end, tip, 0.56), tip, [[0, 0.04], [0.9, 0.034], [1, 0.001]], STEEL, MAT.METAL, 14);
  } else if (kind === 'spraycan') {
    // an aerosol: the body in a colour off the holder, a white collar, the shoulder, the cap and the nozzle
    const col = SPRAY_COLS[seed % SPRAY_COLS.length];
    lathe(b, end, lerp3(end, tip, 0.78), [[0, 0.028], [0.03, 0.033], [1, 0.033]], col, MAT.GLOSS, 14);
    lathe(b, lerp3(end, tip, 0.6), lerp3(end, tip, 0.7), [[0, 0.0335], [1, 0.0335]], CAN_TOP, MAT.SATIN, 14);
    lathe(b, lerp3(end, tip, 0.78), lerp3(end, tip, 0.88), [[0, 0.033], [1, 0.016]], CAN_TOP, MAT.METAL, 14);
    lathe(b, lerp3(end, tip, 0.88), tip, [[0, 0.011], [0.6, 0.011], [1, 0.006]], C('#e8e8e4'), MAT.SATIN, 10);
  } else if (kind === 'can') {
    lathe(b, end, tip, [[0, 0.026], [0.04, 0.033], [0.92, 0.033], [1, 0.028]], CAN, MAT.METAL, 14);
    lathe(b, lerp3(end, tip, 0.985), tip, [[0, 0.028], [1, 0.0005]], CAN_TOP, MAT.METAL, 14);
  } else if (kind === 'mug' && F) {
    // the body up its x, a ring of coffee at the top, and the handle out along y
    const col = MUGS[seed % MUGS.length], lo = P(F, -0.048, 0, 0), hi = P(F, 0.048, 0, 0);
    lathe(b, lo, hi, [[0, 0.001], [0.01, 0.039], [0.08, 0.041], [1, 0.042]], col, MAT.GLOSS, 16);
    lathe(b, P(F, 0.036, 0, 0), P(F, 0.038, 0, 0), [[0, 0.038], [1, 0.0005]], C('#2a1608'), MAT.GLOSS, 14);
    // the handle: the arc of a ring round (0, 0.058) in the x-y plane that's outside the body, joined to it at both ends
    const ring = (a) => P(F, Math.sin(a) * 0.026, 0.058 + Math.cos(a) * 0.026, 0), n = 10, a0 = -2.0, a1 = 2.0;
    for (let i = 0; i < n; i++) lathe(b, ring(a0 + ((a1 - a0) * i) / n), ring(a0 + ((a1 - a0) * (i + 1)) / n), [[0, 0.0055], [1, 0.0055]], col, MAT.GLOSS, 6);
  } else if (kind === 'cigarette' || kind === 'joint') {
    // the filter (a joint's roach is paper) at the mouth's end, the paper, and the ember out past the back of the hand
    const r = kind === 'joint' ? 0.0058 : 0.0045, filt = kind === 'joint' ? PAPER : seed % 6 === 5 ? CORK : FILTER;
    lathe(b, tip, lerp3(tip, end, 0.27), [[0, r], [1, r]], filt, MAT.MATTE, 8);
    lathe(b, lerp3(tip, end, 0.27), lerp3(tip, end, 0.95), [[0, r], [1, kind === 'joint' ? r * 1.25 : r]], PAPER, MAT.MATTE, 8);
    lathe(b, lerp3(tip, end, 0.95), end, [[0, kind === 'joint' ? r * 1.25 : r], [1, r * 0.6]], EMBER, UNLIT, 8);
  } else if (kind === 'cigar') {
    // a rounded cap at the mouth, the leaf with its paper band near the head, a grey ash and the ember under it
    const r = 0.0095;
    lathe(b, tip, lerp3(tip, end, 0.06), [[0, r * 0.55], [0.6, r * 0.95], [1, r]], LEAF, MAT.SATIN, 12);
    lathe(b, lerp3(tip, end, 0.06), lerp3(tip, end, 0.14), [[0, r], [1, r]], LEAF, MAT.SATIN, 12);
    lathe(b, lerp3(tip, end, 0.14), lerp3(tip, end, 0.22), [[0, r * 1.04], [1, r * 1.04]], seed % 3 ? BAND_GOLD : BAND_RED, MAT.GLOSS, 12);
    lathe(b, lerp3(tip, end, 0.22), lerp3(tip, end, 0.86), [[0, r], [1, r * 0.97]], LEAF, MAT.SATIN, 12);
    lathe(b, lerp3(tip, end, 0.86), lerp3(tip, end, 0.89), [[0, r * 0.97], [1, r * 0.95]], EMBER, UNLIT, 12);
    lathe(b, lerp3(tip, end, 0.89), end, [[0, r * 0.95], [0.8, r * 0.9], [1, r * 0.5]], ASH, MAT.MATTE, 12);
  } else if (kind === 'cigarillo') {
    // a plastic tip at the mouth, a thin brown body and the lit end
    const r = 0.005;
    lathe(b, tip, lerp3(tip, end, 0.16), [[0, r * 0.7], [1, r * 0.95]], seed % 2 ? TIP_WHITE : TIP_AMBER, MAT.GLOSS, 8);
    lathe(b, lerp3(tip, end, 0.16), lerp3(tip, end, 0.95), [[0, r], [1, r]], WRAP, MAT.SATIN, 8);
    lathe(b, lerp3(tip, end, 0.95), end, [[0, r], [1, r * 0.6]], EMBER, UNLIT, 8);
  } else if (kind === 'blunt') {
    // the cigarillo's brown wrap, fat and slightly uneven, its seam a darker line, the mouth end pinched, the lit end wider
    const r = 0.0075;
    lathe(b, tip, lerp3(tip, end, 0.08), [[0, r * 0.7], [1, r * 0.92]], WRAP_DARK, MAT.SATIN, 10);
    lathe(b, lerp3(tip, end, 0.08), lerp3(tip, end, 0.95), [[0, r * 0.92], [0.35, r * 1.02], [0.7, r * 0.97], [1, r * 1.1]], WRAP, MAT.SATIN, 10);
    lathe(b, lerp3(tip, end, 0.95), end, [[0, r * 1.1], [1, r * 0.7]], EMBER, UNLIT, 10);
  } else if (kind === 'pill') {
    ellipsoid(b, c, F ? [F.X, F.Y, F.Z] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.0055, 0.0034, 0.0042], 5, 8, PILL, MAT.GLOSS);
  } else if (kind === 'syringe') {
    // the plunger's thumb rest at the end, the barrel, and the needle out to the tip
    lathe(b, end, lerp3(end, tip, 0.06), [[0, 0.0001], [0.1, 0.009], [1, 0.009]], PLUNGER, MAT.SATIN, 10);
    lathe(b, lerp3(end, tip, 0.06), lerp3(end, tip, 0.2), [[0, 0.0025], [1, 0.0025]], PLUNGER, MAT.SATIN, 6);
    lathe(b, lerp3(end, tip, 0.2), lerp3(end, tip, 0.72), [[0, 0.0062], [1, 0.0062]], BARREL, MAT.GLOSS, 10);
    lathe(b, lerp3(end, tip, 0.72), lerp3(end, tip, 0.76), [[0, 0.0062], [1, 0.0016]], BARREL, MAT.GLOSS, 10);
    lathe(b, lerp3(end, tip, 0.76), tip, [[0, 0.0007], [1, 0.0003]], STEEL, MAT.METAL, 5);
  } else if (kind === 'pipe') {
    // a glass stem to the mouth, the bulb at the far end
    lathe(b, lerp3(end, tip, 0.12), tip, [[0, 0.0048], [1, 0.0042]], PIPE, MAT.GLOSS, 8);
    const d = unit(sub(tip, end)), U = unit(cross(d, [0, 1, 0]));
    ellipsoid(b, end, [U, cross(d, U), d], [0.013, 0.013, 0.015], 6, 10, PIPE, MAT.GLOSS);
  } else if (kind === 'food') {
    // something eaten from the hand: a roll with its filling showing at the bitten end
    const d = unit(sub(tip, end)), U = unit(cross(d, [0, 1, 0])), V = cross(d, U), m = lerp3(end, tip, 0.5);
    ellipsoid(b, m, [U, V, d], [0.028, 0.024, 0.05], 7, 12, BREAD, MAT.SATIN);
    ellipsoid(b, lerp3(m, tip, 0.15), [U, V, d], [0.03, 0.008, 0.045], 4, 10, FILL, MAT.SATIN);
  } else if (kind === 'hotdog') {
    // a frank in a split bun, the frank out past both ends and a line of mustard along it, both halves of the bun
    // either side of it so it shows from any side
    const d = unit(sub(tip, end)), U = unit(cross(d, [0, 1, 0])), V = cross(d, U), m = lerp3(end, tip, 0.5);
    for (const s of [-1, 1]) ellipsoid(b, add(m, mul(U, s * 0.014)), [U, V, d], [0.014, 0.02, 0.072], 6, 14, BUN, MAT.SATIN);
    ellipsoid(b, m, [U, V, d], [0.012, 0.012, 0.094], 6, 14, FRANK, MAT.GLOSS);
    for (const s of [-1, 1]) ellipsoid(b, add(m, mul(V, s * 0.011)), [U, V, d], [0.004, 0.003, 0.072], 4, 10, MUSTARD, MAT.SATIN);
  } else if (kind === 'burger') {
    // a burger stacked up the hand's face: the heel, the patty, cheese over its edge, lettuce, and the domed crown
    const d = unit(sub(tip, end)), U = unit(cross(d, [0, 1, 0])), V = cross(d, U), m = lerp3(end, tip, 0.5), ax = [U, V, d];
    const at = (y) => add(m, mul(V, y));
    ellipsoid(b, at(-0.022), ax, [0.048, 0.012, 0.048], 5, 14, BUN, MAT.SATIN);
    ellipsoid(b, at(-0.006), ax, [0.05, 0.011, 0.05], 5, 14, PATTY, MAT.SATIN);
    ellipsoid(b, at(0.004), ax, [0.052, 0.003, 0.052], 3, 12, CHEESE, MAT.SATIN);
    ellipsoid(b, at(0.008), ax, [0.054, 0.004, 0.054], 3, 12, LETTUCE, MAT.SATIN);
    ellipsoid(b, at(0.016), ax, [0.049, 0.024, 0.049], 6, 14, BUN_TOP, MAT.SATIN);
  } else if (kind === 'rag') {
    const d = unit(sub(tip, end)), U = unit(cross(d, [0, 1, 0]));
    ellipsoid(b, c, [U, cross(d, U), d], [0.045, 0.04, 0.014], 5, 9, RAG, MAT.CLOTH);
  } else if (kind === 'phone' && F) {
    drawPhone(b, F, seed, wake);
  } else if (kind === 'lighter' && F) {
    obox(b, F, [0, 0, 0], [0.03, 0.006, 0.011], LIGHTER, MAT.GLOSS);
    obox(b, F, [0.033, 0, 0], [0.004, 0.005, 0.008], STEEL, MAT.METAL);
  } else if ((kind === 'forkUp' || kind === 'forkDown' || kind === 'spoon' || kind === 'knife') && F) {
    drawCutlery(b, F, kind);
  } else if (kind === 'pen' && F) {
    lathe(b, P(F, -0.115, 0, 0), P(F, 0.012, 0, 0), [[0, 0.003], [0.04, 0.0046], [1, 0.0046]], PEN, MAT.GLOSS, 8);
    lathe(b, P(F, 0.012, 0, 0), P(F, 0.026, 0, 0), [[0, 0.0046], [0.7, 0.0018], [1, 0.0006]], PEN_TIP, MAT.METAL, 8);
  } else if ((kind === 'note' || kind === 'wad') && F) {
    // a note folded in four, a corner of its print showing (gl/banknote.js); a wad is a few, fanned, big ones outside
    const n = kind === 'wad' ? 5 : 1;
    for (let i = 0; i < n; i++) {
      const y = (i - (n - 1) / 2) * 0.0013, z = (i - (n - 1) / 2) * 0.0025, bill = BILLS[n > 1 ? [1, 2, 3, 2, 0][i] : 2];
      // the quarter from the middle out to a corner: its own middle is half way out along the note and across it
      const O = P(F, 0.02 + i * 0.002 - NOTE_HL / 2, y, z + NOTE_HW / 2);
      noteSheet(b, O, F.X, F.Y, (s, r) => 0.0012 * Math.sin(3 * s + i) * (r + 1), noteOf(bill, seed + i), [0, 1, 0, 1]);
    }
  } else if (kind === 'card' && F) {
    obox(b, F, [0.03, 0, 0], [0.044, 0.0003, 0.032], [CARD_FACE, CARD_FACE, CARD_BACK, CARD_FACE, CARD_FACE, CARD_FACE], MAT.SATIN);
  } else if (kind === 'deck' && F) {
    obox(b, F, [0, 0, 0], [0.044, 0.0075, 0.032], [CARD_FACE, CARD_FACE, CARD_BACK, CARD_FACE, CARD_FACE, CARD_FACE], MAT.SATIN);
  } else if (kind === 'sheet' && F) {
    // a page held out by its near edge: printed lines on both sides, a black bar across the top and a red stamp
    obox(b, F, [0.12, 0, 0], [0.135, 0.0006, 0.1], PAPER, MAT.MATTE);
    for (const y of [-0.0008, 0.0008]) {
      obox(b, F, [0.232, y, 0], [0.01, 0.0002, 0.085], BLACK, MAT.MATTE);
      for (let i = 0; i < 7; i++) obox(b, F, [0.2 - i * 0.022, y, -0.012 - 0.01 * ((i * 5 + seed) % 3)], [0.003, 0.0002, 0.07 - 0.01 * ((i * 5 + seed) % 3)], PRINT, MAT.MATTE);
      obox(b, F, [0.055, y * 1.3, 0.045], [0.018, 0.0002, 0.03], PAD_RED, MAT.MATTE);
    }
  } else if (kind === 'pad' && F) {
    obox(b, F, [0, -0.0015, 0], [0.075, 0.0025, 0.052], PAD_BACK, MAT.MATTE);
    obox(b, F, [0, 0.0025, 0], [0.074, 0.0015, 0.051], PAD_PAPER, MAT.MATTE);
  } else if (kind === 'book' && F) {
    // a paperback open on the palm: two covers either side of the spine, the pages on top
    for (const z of [-1, 1]) obox(b, F, [0, -0.003, z * 0.054], [0.09, 0.0015, 0.053], BOOK_COVER, MAT.SATIN);
    for (const z of [-1, 1]) obox(b, F, [0, 0.004, z * 0.052], [0.087, 0.006, 0.05], BOOK_PAGES, MAT.MATTE);
  } else if (kind === 'remote' && F) {
    obox(b, F, [0.02, 0, 0], [0.085, 0.009, 0.022], REMOTE, MAT.SATIN);
    obox(b, F, [0.07, 0.009, 0], [0.006, 0.002, 0.008], PAD_RED, MAT.GLOSS);
    for (let i = 0; i < 4; i++) obox(b, F, [0.03 - i * 0.018, 0.009, 0], [0.005, 0.0015, 0.012], REMOTE_KEY, MAT.SATIN);
  } else if (kind === 'controller' && F) {
    // a pad held in both hands: the body across the palm and the grips down either side
    obox(b, F, [0, 0, 0], [0.06, 0.014, 0.035], CONTROLLER, MAT.SATIN);
    for (const z of [-1, 1]) obox(b, F, [-0.025, -0.006, z * 0.045], [0.03, 0.016, 0.018], CONTROLLER, MAT.SATIN);
    obox(b, F, [0.01, 0.015, 0.02], [0.008, 0.003, 0.008], REMOTE_KEY, MAT.GLOSS);
    obox(b, F, [0.01, 0.015, -0.02], [0.008, 0.003, 0.008], PAD_RED, MAT.GLOSS);
  }
}

// a frame in bind space on a bone, carried into the room
// where somebody's palm is and the way their fingers run, in the room, off their posed hand bone (the X-90 rides it)
export function palmOf(rec, side = 'R') {
  if (!rec?.rows || !rec.key) return null;
  const s = side === 'L' ? 1 : -1, k = handScaleOf(rec.key, s), bone = FIGURE_BONE['hand' + side];
  const o = onBone(rec, bone, handPoint(s, [0.03, 0.065, 0], k)), tip = onBone(rec, bone, handPoint(s, [0.03, 0.11, 0], k));
  return { o, fwd: unit(sub(tip, o)) };
}
// Where the barrel of the gun in the posed right hand ends, in the room, and the way it points. Null with no gun in it.
export function muzzleOf(rec) {
  const kind = rec?.hold?.R;
  if (!rec?.rows || !rec.key || (kind !== 'w_pistol' && kind !== 'w_rifle')) return null;
  const fr = heldFrame(kind, -1, handScaleOf(rec.key, -1));
  if (!fr?.F) return null;
  const F = frameOnBone(rec, FIGURE_BONE.handR, fr.F), fwd = palmOf(rec, 'R').fwd, u = unit(sub(fwd, mul(F.X, fwd[0] * F.X[0] + fwd[1] * F.X[1] + fwd[2] * F.X[2])));
  return { o: add(P(F, 0.065, 0, 0), mul(u, kind === 'w_pistol' ? 0.19 : 0.66)), fwd: u };
}
// The X-90's frame in the room as the posed right hand holds it (figure-grips.js x90): o its middle, X back toward the
// wrist (its nose, -x, out past the fingertips), Y its top off the palm. Null without a posed hand.
export function x90Grip(rec, kind = 'x90') {
  if (!rec?.rows || !rec.key) return null;
  const fr = heldFrame(kind, -1, handScaleOf(rec.key, -1));
  return fr?.F ? frameOnBone(rec, FIGURE_BONE.handR, fr.F) : null;
}
function frameOnBone(rec, bone, F) {
  const o = onBone(rec, bone, F.o), way = (v) => unit(sub(onBone(rec, bone, add(F.o, v)), o));
  return { o, X: way(F.X), Y: way(F.Y), Z: way(F.Z) };
}
const seedOf = (body) => [...String(body?.id || body?.name || '')].reduce((n, ch) => n * 31 + ch.charCodeAt(0) >>> 0, 7);

// A loaded barbell through both palms: the shaft, knurled where the hands are, the sleeves, two plates a side and the
// collars, the same bar gl/room-decor.js racks on a press bench. `body.bar` 'concrete' loads the precinct's poured plates.
const BAR_HALF = 0.85;
function barbell(b, rec, body) {
  const palm = (L, s) => onBone(rec, FIGURE_BONE['hand' + L], handPoint(s, [0.035, 0.07, 0], handScaleOf(rec.key, s)));
  const pl = palm('L', 1), pr = palm('R', -1), mid = lerp3(pl, pr, 0.5), ax = unit(sub(pl, pr));
  const at = (x) => [mid[0] + ax[0] * x, mid[1] + ax[1] * x, mid[2] + ax[2] * x];
  const CH = C('#d6dade'), concrete = body?.bar === 'concrete', PL = C(concrete ? '#8a8578' : '#1a1b1d');
  lathe(b, at(-0.56), at(0.56), [[0, 0.014], [1, 0.014]], CH, MAT.METAL, 12);
  for (const s of [-1, 1]) {
    const x = (t) => at(s * t);
    lathe(b, x(0.56), x(0.585), [[0, 0.03], [1, 0.03]], CH, MAT.METAL, 14);
    lathe(b, x(0.585), x(BAR_HALF), [[0, 0.025], [1, 0.025]], C('#c4c8cc'), MAT.METAL, 14);
    lathe(b, x(0.6), x(0.66), [[0, 0.04], [0.02, 0.225], [0.98, 0.225], [1, 0.04]], PL, concrete ? MAT.MATTE : MAT.SATIN, 20);
    lathe(b, x(0.665), x(0.71), [[0, 0.04], [0.02, 0.17], [0.98, 0.17], [1, 0.04]], PL, concrete ? MAT.MATTE : MAT.SATIN, 20);
    lathe(b, x(0.715), x(0.74), [[0, 0.034], [1, 0.034]], C('#9aa0a6'), MAT.METAL, 10);
  }
}
// An acoustic guitar (figure-reach.js guitar): the neck from the left fist down to a body held against the right
// of the belly, a round-shouldered dreadnought with a dark sound hole, a bridge and a headstock past the fist.
function guitar(b, rec) {
  const fret = onBone(rec, FIGURE_BONE.handL, handPoint(1, [0.035, 0.07, 0], handScaleOf(rec.key, 1)));
  const mid = onBone(rec, FIGURE_BONE.spine, [-0.05, 1.06, 0.2]), back = onBone(rec, FIGURE_BONE.spine, [-0.05, 1.06, 0.06]);
  const X = unit(sub(fret, mid)), Zr = unit(sub(mid, back)), Y = unit(cross(Zr, X)), Z = cross(X, Y);
  const F = { o: mid, X, Y, Z }, WOOD = C('#a85a24'), RIM = C('#5a3214'), NECK = C('#3a2414'), HOLE = C('#140c06');
  // the two bouts, the lower one bigger, flat across the player's front (z) and seen from the room
  ellipsoid(b, P(F, -0.06, 0, 0), [X, Y, Z], [0.2, 0.2, 0.05], 10, 18, WOOD, MAT.GLOSS);
  ellipsoid(b, P(F, 0.13, 0, 0), [X, Y, Z], [0.13, 0.15, 0.048], 8, 16, WOOD, MAT.GLOSS);
  ellipsoid(b, P(F, 0.04, 0, 0.044), [X, Y, Z], [0.045, 0.045, 0.008], 5, 12, HOLE, MAT.MATTE);
  obox(b, F, [-0.15, 0, 0.05], [0.015, 0.06, 0.006], RIM, MAT.SATIN);
  const nk = P(F, 0.25, 0, 0.03), end = add(fret, mul(X, 0.04));
  lathe(b, nk, end, [[0, 0.026], [1, 0.021]], NECK, MAT.SATIN, 8);
  obox(b, { o: end, X, Y, Z }, [0.09, 0, 0], [0.09, 0.035, 0.012], NECK, MAT.SATIN);
}
// A long-handled shovel (figure-reach.js dig): the shaft from a D-grip just past the left fist down through the right
// fist and on to a pointed steel blade, about 1.3 m in all, whichever way the hands have it.
const SHAFT = C('#8a6038'), BLADE = C('#5a5e62'), BLADE_EDGE = C('#a8aca8');
function shovel(b, rec) {
  const L = onBone(rec, FIGURE_BONE.handL, handPoint(1, [0.035, 0.07, 0], handScaleOf(rec.key, 1)));
  const R = onBone(rec, FIGURE_BONE.handR, handPoint(-1, [0.035, 0.07, 0], handScaleOf(rec.key, -1)));
  const X = unit(sub(R, L)), top = add(L, mul(X, -0.06)), neck = add(L, mul(X, 1.02)), tip = add(L, mul(X, 1.32));
  lathe(b, top, neck, [[0, 0.016], [1, 0.016]], SHAFT, MAT.SATIN, 6);
  // the D-grip across the top, and the blade flat across the body (its face toward where the body faces)
  const Zb = unit(cross(X, Math.abs(X[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0])), Y = cross(Zb, X);
  obox(b, { o: add(top, mul(X, -0.02)), X, Y, Z: Zb }, [0, 0, 0], [0.012, 0.012, 0.06], SHAFT, MAT.SATIN);
  const F = { o: neck, X, Y, Z: Zb };
  obox(b, F, [0.03, 0, 0], [0.04, 0.02, 0.022], BLADE, MAT.METAL);
  obox(b, F, [0.17, 0, 0], [0.11, 0.004, 0.11], BLADE, MAT.METAL);
  obox(b, F, [0.29, 0, 0], [0.012, 0.0045, 0.07], BLADE_EDGE, MAT.METAL);
}
// An army crate (gl/figure-reach.js CRATE, carried by gl/room-people.js crateInRoom): olive boards, darker battens round
// its ends, a rope handle each side where the hands go, and a stencilled band on the front. `cr` is its middle and ways.
const CRATE_OD = C('#4c5630'), CRATE_EDGE = C('#363d22'), ROPE = C('#a89870'), STENCIL = C('#d8d2b8');
function armyCrate(b, cr) {
  const F = { o: cr.c, X: cr.X, Y: cr.Y, Z: cr.Z }, w = CRATE.w / 2, h = CRATE.h / 2, d = CRATE.d / 2;
  obox(b, F, [0, 0, 0], [w - 0.012, h - 0.012, d - 0.012], CRATE_OD, MAT.MATTE);
  // the battens round each end, and the lid's rim
  for (const sx of [-1, 1]) {
    obox(b, F, [sx * (w - 0.02), 0, 0], [0.02, h, d], CRATE_EDGE, MAT.SATIN);
    obox(b, F, [sx * (w - 0.002), 0.02, 0], [0.012, 0.025, 0.07], ROPE, MAT.MATTE);
  }
  obox(b, F, [0, h - 0.008, 0], [w, 0.012, d], CRATE_EDGE, MAT.SATIN);
  obox(b, F, [0, 0, d - 0.004], [w * 0.55, 0.035, 0.006], STENCIL, MAT.MATTE);
}

// ── A fighter's weapon (fight-strike.js WEAPONS, gl/figure-grips.js w_*) ─────────────────────────────────────────────
// `F` the grip's frame in the room: x along the handle out past the thumb, y off the palm, z across. `fwd` the way the
// hand runs from the wrist to the knuckles, which a gun's barrel follows. Sized to fight-strike.js's lengths, so the
// head drawn is the head that lands.
const W_STEEL = C('#c8ccd2'), W_EDGE = C('#eef0f2'), W_HANDLE = C('#1e1a18'), W_WRAP = C('#3a2a1e'), W_BRASS = C('#a8843a');
const W_CLUB = C('#2a2522'), W_TAPE = C('#141414'), W_GUN = C('#1b1c1f'), W_GUN_HI = C('#3a3d42'), W_STOCK = C('#4a3424');
export function weaponProp(b, kind, F, fwd, flash = 0) {
  if (kind === 'w_knife') {
    lathe(b, P(F, -0.07, 0, 0), P(F, 0.045, 0, 0), [[0, 0.011], [0.15, 0.014], [0.85, 0.014], [1, 0.013]], W_HANDLE, MAT.SATIN, 8);
    obox(b, F, [0.05, 0, 0], [0.006, 0.008, 0.02], W_STEEL, MAT.METAL);
    obox(b, F, [0.115, 0, 0.002], [0.06, 0.0016, 0.012], W_STEEL, MAT.METAL);
    obox(b, F, [0.185, 0, -0.002], [0.017, 0.0014, 0.007], W_EDGE, MAT.METAL);
  } else if (kind === 'w_sword') {
    lathe(b, P(F, -0.12, 0, 0), P(F, 0.05, 0, 0), [[0, 0.012], [0.1, 0.015], [0.9, 0.015], [1, 0.013]], W_WRAP, MAT.MATTE, 8);
    ellipsoid(b, P(F, -0.13, 0, 0), [F.X, F.Y, F.Z], [0.018, 0.018, 0.018], 6, 8, W_BRASS, MAT.METAL);
    obox(b, F, [0.06, 0, 0], [0.01, 0.012, 0.09], W_BRASS, MAT.METAL);
    obox(b, F, [0.42, 0, 0], [0.35, 0.0022, 0.019], W_STEEL, MAT.METAL);
    obox(b, F, [0.81, 0, 0], [0.04, 0.002, 0.011], W_EDGE, MAT.METAL);
  } else if (kind === 'w_club') {
    lathe(b, P(F, -0.2, 0, 0), P(F, 0.6, 0, 0), [[0, 0.02], [0.02, 0.016], [0.35, 0.017], [0.75, 0.028], [0.97, 0.031], [1, 0.02]], W_CLUB, MAT.SATIN, 10);
    lathe(b, P(F, -0.17, 0, 0), P(F, 0.06, 0, 0), [[0, 0.0185], [1, 0.0185]], W_TAPE, MAT.MATTE, 10);
  } else if (kind === 'w_pistol' || kind === 'w_rifle') {
    // the barrel's way: along the hand, square to the grip
    const d = fwd ? sub(fwd, mul(F.X, fwd[0] * F.X[0] + fwd[1] * F.X[1] + fwd[2] * F.X[2])) : F.Z, u = unit(d);
    const G = (x) => ({ o: add(P(F, 0.065, 0, 0), mul(u, x)), X: u, Y: F.X, Z: unit(cross(u, F.X)) });
    obox(b, F, [0, 0, 0], [0.055, 0.012, 0.016], W_GUN, MAT.SATIN);
    const muzzle = kind === 'w_pistol' ? G(0.17) : G(0.63);
    if (kind === 'w_pistol') {
      obox(b, G(0.055), [0, 0, 0], [0.105, 0.016, 0.012], W_GUN_HI, MAT.METAL);
      lathe(b, P(G(0.16), 0, 0, 0), P(G(0.17), 0, 0, 0), [[0, 0.006], [1, 0.006]], W_GUN, MAT.METAL, 8);
    } else {
      obox(b, G(0.06), [0, 0.005, 0], [0.19, 0.032, 0.021], W_GUN, MAT.SATIN);
      obox(b, G(0.1), [0, -0.06, 0], [0.022, 0.045, 0.012], W_GUN_HI, MAT.METAL);
      lathe(b, P(G(0.25), 0, 0.01, 0), P(G(0.62), 0, 0.01, 0), [[0, 0.011], [0.9, 0.009], [1, 0.012]], W_GUN_HI, MAT.METAL, 8);
      obox(b, G(-0.27), [0, -0.02, 0], [0.15, 0.038, 0.018], W_STOCK, MAT.SATIN);
    }
    // the shot: a flash off the muzzle, a hot core out along the barrel and four petals round it, unlit
    if (flash > 0) {
      const f = flash, Mz = { ...muzzle, o: P(muzzle, kind === 'w_pistol' ? 0 : 0, kind === 'w_pistol' ? 0 : 0.01, 0) };
      const CORE = [4.2 * f, 3.4 * f, 1.6 * f], PETAL = [3.2 * f, 1.6 * f, 0.4 * f];
      ellipsoid(b, P(Mz, 0.06 * f, 0, 0), [Mz.X, Mz.Y, Mz.Z], [0.07 * f, 0.022 * f, 0.022 * f], 5, 8, CORE, UNLIT);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + 0.4, y = Math.cos(a), z = Math.sin(a);
        ellipsoid(b, P(Mz, 0.025, 0.035 * y * f, 0.035 * z * f), [Mz.X, Mz.Y, Mz.Z], [0.015 * f, 0.03 * f * Math.abs(y) + 0.006, 0.03 * f * Math.abs(z) + 0.006], 3, 6, PETAL, UNLIT);
      }
    }
  }
}

// a phone's frame turned in the hand about its own face (gl/figure-reach.js phonePlan: along the fingers in the pocket)
const turned = (F, a) => { if (!a) return F; const c = Math.cos(a), s = Math.sin(a); return { o: F.o, X: add(mul(F.X, c), mul(F.Z, s)), Y: F.Y, Z: add(mul(F.Z, c), mul(F.X, -s)) }; };
// Into `b`: the phones in `recs`' hands, `bodies` one for one with them, for the street, which draws no other held thing
// but a weapon. Gives how many there were.
export function phoneProps(b, bodies, recs) {
  let n = 0;
  recs.forEach((rec, i) => {
    if (!rec?.hold || !rec.rows || !rec.key?.sculpt) return;
    for (const [L, s] of [['L', 1], ['R', -1]]) {
      if (rec.hold[L] !== 'phone') continue;
      drawPhone(b, turned(frameOnBone(rec, FIGURE_BONE['hand' + L], heldFrame('phone', s, handScaleOf(rec.key, s)).F), rec.hold.turn), seedOf(bodies[i]), rec.hold.wake ?? 1);
      n++;
    }
  });
  return n;
}
// Into `b`: only the weapons in `recs`' hands (gl/street-hd.js: the street draws nothing else anybody holds). Gives
// how many hands had one.
export function weaponProps(b, recs) {
  let n = 0;
  for (const rec of recs) {
    if (!rec?.hold || !rec.rows || !rec.key) continue;
    for (const [L, s] of [['L', 1], ['R', -1]]) {
      const kind = rec.hold[L];
      if (!kind || !kind.startsWith('w_')) continue;
      const wf = heldFrame(kind, s, handScaleOf(rec.key, s));
      if (wf?.F) { weaponProp(b, kind, frameOnBone(rec, FIGURE_BONE['hand' + L], wf.F), palmOf(rec, L)?.fwd, L === 'R' ? rec.hold.flash || 0 : 0); n++; }
    }
  }
  return n;
}

// A folded jumpsuit thrown to somebody (the clip 'tossKit', plugins/jail/arrival.js): in the fist till the throw lets go
// of it, then over to `body.toss` (a point in the room) in an arc, turning and coming unfolded, and gone once it's caught.
// The shares are of the clip: it leaves the hand at the fling's middle (actor3d.js tossFling), 1.15 s in.
const KIT_THROW = [0.479, 0.708];
function thrownKit(b, { c, tip, end }, body) {
  const p = body?.phase ?? 0, u = (p - KIT_THROW[0]) / (KIT_THROW[1] - KIT_THROW[0]);
  if (u >= 1 || (u > 0 && !body.toss)) return;
  const X0 = unit(sub(tip, end)), Y0 = unit(cross(X0, [0, 1, 0])), Z0 = cross(X0, Y0), f = Math.max(0, u);
  const o = f > 0 ? add(lerp3(c, body.toss, f), [0, 0.28 * Math.sin(Math.PI * f), 0]) : c;
  const a = 5.2 * f, cs = Math.cos(a), sn = Math.sin(a), F = { o, X: add(mul(X0, cs), mul(Z0, sn)), Y: Y0, Z: add(mul(Z0, cs), mul(X0, -sn)) };
  const w = 0.135 + 0.03 * f, d = 0.09 + 0.05 * f;
  // three folds, none of them square on the one under it
  pad(b, F, [0, 0.03, 0.004], [w, 0.019, d], KIT);
  pad(b, F, [-0.012, 0, -0.008], [w * 0.97, 0.02, d * 1.04], KIT_FOLD);
  pad(b, F, [0.01, -0.03, 0.006], [w * 1.02, 0.018, d * 0.96], KIT);
  // DETAINEE across the fold that's up, eight letters too small to read
  for (let i = 0; i < 8; i++) obox(b, F, [(i - 3.5) * 0.021, 0.0495, 0.012], [0.0066, 0.0006, 0.0125], BLACK, MAT.CLOTH);
  // and its legs and a sleeve coming loose behind it, each a run of soft lengths that bends as it goes
  if (f > 0.04) for (const [z, long, ph] of [[-0.045, 1, 0], [0.05, 0.86, 1.3], [0.01, 0.55, 2.4]]) {
    const L = 0.1 * long * Math.min(1, f * 1.7);
    for (let i = 0, x = -w * 0.8, y = 0.006 - 0.012 * ph; i < 4; i++) {
      const bend = 0.55 * Math.sin(ph + i * 1.1 + f * 6), hx = L * 0.62;
      pad(b, F, [x - hx * 0.6, y, z * (1 + 0.16 * i)], [hx, 0.013, 0.042 - 0.004 * i], i % 2 ? KIT_FOLD : KIT);
      x -= L; y += L * bend;
    }
  }
}
// A soft pad: a box with its edges rounded off and its faces a little full, for folded cloth.
function pad(b, F, [x, y, z], [hx, hy, hz], col) {
  const pw = (v, e) => Math.sign(v) * Math.abs(v) ** e;
  grid(b, 7, 14, (i, j) => {
    const th = i / 6 * Math.PI, ph = j / 14 * Math.PI * 2, r = Math.sin(th) ** 0.45;
    return P(F, x + r * pw(Math.sin(ph), 0.4) * hx, y + pw(Math.cos(th), 0.8) * hy, z + r * pw(Math.cos(ph), 0.4) * hz);
  }, { col, mat: MAT.CLOTH, centre: P(F, x, y, z) });
}
// Into `b`: what each body holds that nothing else draws. `bodies` as room-stage.js hands figurePeople and `recs`
// what that gave back, one for one; each record's `hold` (gl/figure-reach.js finishArms) names what's in each hand.
export function heldProps(b, bodies, recs) {
  recs.forEach((rec, i) => {
    const body = bodies[i];
    if (rec?.crates) for (const cr of rec.crates) armyCrate(b, cr);
    if (!rec?.hold || !rec.key?.sculpt || body?.stash) return;
    // a barbell in both fists (figure-reach.js liePress): one bar through both palms, as long as a bar is, loaded
    if (rec.hold.L === 'bar' && rec.hold.R === 'bar') { barbell(b, rec, body); return; }
    if (rec.hold.L === 'guitar') { guitar(b, rec); return; }
    if (rec.hold.L === 'shovel') { shovel(b, rec); return; }
    for (const [L, s] of [['L', 1], ['R', -1]]) {
      const kind = rec.hold[L];
      if (!kind) continue;
      // something an action scene gave them (gl/stage-held.js), held by the grip of the thing nearest its shape
      const as = body?.gadget?.[L];
      if (as && GRIP_OF[as] === kind && as !== 'phone') { const gf = heldFrame(kind, s, handScaleOf(rec.key, s)); if (gf?.F) gadget(b, as, frameOnBone(rec, FIGURE_BONE['hand' + L], gf.F), palmOf(rec, L)?.fwd, { lamp: body.onLamp }); continue; }
      if (kind.startsWith('w_')) {
        const wf = heldFrame(kind, s, handScaleOf(rec.key, s));
        if (wf?.F) weaponProp(b, kind, frameOnBone(rec, FIGURE_BONE['hand' + L], wf.F), palmOf(rec, L)?.fwd, L === 'R' ? rec.hold.flash || 0 : 0);
        continue;
      }
      const fr = heldFrame(kind, s, handScaleOf(rec.key, s), kind === 'pill' ? 'pinch' : 'cup');
      if (!fr) continue;
      const bone = FIGURE_BONE['hand' + L], Q = (p) => onBone(rec, bone, p);
      if (kind === 'kit') { thrownKit(b, { c: Q(fr.c), tip: Q(fr.tip), end: Q(fr.end) }, body); continue; }
      draw(b, kind, { c: Q(fr.c), tip: Q(fr.tip), end: Q(fr.end), F: fr.F ? turned(frameOnBone(rec, bone, fr.F), kind === 'phone' ? rec.hold.turn : 0) : null }, seedOf(body), rec.hold.wake ?? 1);
    }
  });
  return b;
}

// ── Something put in your hands, looked at (freelook-view.js freelookHeldLook) ─────────────────────────────────────────
// Into `b`: the In Between's X-90 holocaster in the frame `F` (its middle at F.o, X the way you're looking, Y up). A
// palm-sized wedge of ceramic, thick at the heel under your thumb and thinning to a rounded nose, made as two shells
// with one seam between them all the way round, the light inside showing through it (that seam is where it splits
// when it's used). One stud sits sunk in a dimple at the heel with a lit ring round it, and two hairline grooves run
// from it toward the nose. `col` is its body, `glow` its light. The body's tint drifts a little toward the glow and
// back ("isn't quite any colour"), and the light breathes, both off the clock.
const X90 = Object.freeze({ len: 0.19, w: 0.027, top: 0.011, bot: 0.0085, gap: 0.0013, n: 4.2, stud: 0.2 });
// at t (0 the heel, 1 the nose): half width, top height, bottom depth; the ends rounded off so it closes
function x90At(t) {
  const u = 2 * t - 1, cap = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 6)), 0.5);
  return [X90.w * (1 - 0.12 * t) * cap, X90.top * (1 - 0.25 * t) * cap, X90.bot * (1 - 0.2 * t) * cap];
}
const x90X = (t) => X90.len * (0.5 - t);   // (the heel toward you, the nose away)
// a point on a half shell: s 0..1 round the section edge to edge, up 1 for the top, -1 for the bottom
function x90Shell(F, t, s, up) {
  const [w, h, d] = x90At(t), a = s * Math.PI, c = Math.cos(a), sn = Math.sin(a), e = 2 / X90.n;
  const z = Math.sign(c) * Math.pow(Math.abs(c), e) * w, y = Math.pow(sn, e) * (up > 0 ? h : d);
  return P(F, x90X(t), up * (X90.gap / 2 + y), z);
}
// the top surface's height over (t, z), for things laid on it
function x90Top(t, z) {
  const [w, h] = x90At(t), q = Math.min(1, Math.abs(z) / (w || 1));
  return X90.gap / 2 + h * Math.pow(Math.max(0, 1 - Math.pow(q, X90.n)), 1 / X90.n);
}
// THE PLINTH IT'S OFFERED ON (the holosign's handoff, freelook-view.js owHeldDraw): into `b`, a waist-high stem that grows
// out of the floor in frame `F` (F.o on the floor, Y up). Nothing about it is built the way a person would build it: a
// dark, oily stem of swollen beads stacked off-centre in a slow spiral, each joint ringed in light, three thin tines
// curling up off its top into a cradle that holds nothing, and a beam of light out of the cradle with a ring of loose
// motes turning round it. `rise` 0..1 brings it up out of the floor (below the floor, the floor hides it). Returns the
// height over F.o where the offered thing floats.
export const PLINTH_H = 0.92;
export function heldPlinth(b, F, rise, { glow = '#7fd8ff' } = {}) {
  const now = performance.now() / 1000, lit = C(glow), g = lit.map((x) => x * 2.1), dim = lit.map((x) => x * 0.8);
  const body = [0.035, 0.03, 0.05], sheen = [0.09, 0.07, 0.13], ax = [F.X, F.Y, F.Z], dy = -(1 - rise) * (PLINTH_H + 0.1);
  const Q = (x, y, z) => P(F, x, y + dy, z);
  // a low splayed foot, then the beads, each a little narrower and twisted round from the last
  ellipsoid(b, Q(0, 0.015, 0), ax, [0.2, 0.03, 0.2], 4, 20, body, MAT.GLOSS);
  ellipsoid(b, Q(0, 0.035, 0), ax, [0.15, 0.006, 0.15], 2, 20, dim, MAT.EMISSIVE);
  const N = 7;
  let y = 0.05;
  for (let i = 0; i < N; i++) {
    const k = i / (N - 1), r = 0.085 - 0.04 * k + 0.012 * Math.sin(i * 2.1), h = 0.105 - 0.02 * k;
    const a = i * 0.95 + now * 0.15, off = 0.018 * Math.sin(i * 1.3);
    const cx = Math.cos(a) * off, cz = Math.sin(a) * off;
    ellipsoid(b, Q(cx, y + h / 2, cz), ax, [r, h / 2 + 0.008, r * 0.86], 5, 16, i % 2 ? body : sheen, MAT.GLOSS);
    // the joint's ring, its light running up the stem
    const pulse = 0.55 + 0.45 * Math.sin(now * 3 - i * 0.9) ** 2;
    ellipsoid(b, Q(cx, y + h, cz), ax, [r * 0.72, 0.004, r * 0.72], 2, 16, g.map((x) => x * pulse), MAT.EMISSIVE);
    y += h;
  }
  // three tines off the top, curling out and back in over the cradle
  const top = y;
  for (let t = 0; t < 3; t++) {
    const a0 = t * (2 * Math.PI / 3) + now * 0.2;
    for (let j = 0; j < 9; j++) {
      const u = j / 8, rad = 0.03 + 0.07 * Math.sin(u * Math.PI * 0.85), a = a0 + u * 0.7, th = 0.009 * (1 - 0.6 * u);
      ellipsoid(b, Q(Math.cos(a) * rad, top + u * 0.13, Math.sin(a) * rad), ax, [th, 0.012, th], 3, 8, j === 8 ? g : sheen, j === 8 ? MAT.EMISSIVE : MAT.GLOSS);
    }
  }
  // the beam up out of the cradle, and the motes turning round where the thing floats
  const beam = 0.6 + 0.4 * Math.sin(now * 4) ** 2;
  ellipsoid(b, Q(0, top + 0.12, 0), ax, [0.006, 0.12, 0.006], 3, 10, g.map((x) => x * beam), MAT.EMISSIVE);
  for (let m = 0; m < 14; m++) {
    const a = m * (2 * Math.PI / 14) - now * 1.1, rr = 0.085 + 0.01 * Math.sin(now * 2 + m);
    ellipsoid(b, Q(Math.cos(a) * rr, top + 0.17 + 0.015 * Math.sin(now * 1.7 + m * 0.8), Math.sin(a) * rr), ax, [0.0035, 0.0035, 0.0035], 2, 6, g, MAT.EMISSIVE);
  }
  return top + 0.17 + dy;
}

// THE X-90 ITSELF (owHeldDraw, the holosign's handoff): the wedge above, and on it what says nobody here made it. Veins
// of light run down both flanks with a pulse travelling heel to nose, its colour sliding through the glow, violet and
// teal; ribs under its belly; a sheen sweeping along its back like a light passing over it that isn't in the room; three
// motes circling it; and at the nose the emitter, a dark collar round a lens behind three petals that open when it's
// about to be used. `open` 0..1 opens the petals, `charge` 0..1 brightens it all and draws light in to the lens, `fade`
// 0..1 takes it apart into dust (spent). Where the beam leaves it is x90Nose.
const sm01 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const VIOLET = [0.62, 0.3, 1.35], TEAL = [0.25, 1.3, 0.95], AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
function irid(lit, ph) {
  const a = 0.5 + 0.5 * Math.sin(ph), q = 0.5 + 0.5 * Math.sin(ph * 1.7 + 2.1);
  return lit.map((v, i) => v * (1 - 0.55 * a) + VIOLET[i] * 0.55 * a * (1 - q * 0.5) + TEAL[i] * 0.35 * q);
}
const ball = (b, c, r, col) => ellipsoid(b, c, AXES, [r, r, r], 2, 5, col, MAT.EMISSIVE);
export function x90Nose(F, ext = 0) { return P(F, x90X(1) - 0.007 - ext, 0, 0); }
export function heldGadget(b, F, { col = '#2e2b3c', glow = '#7fd8ff', open = 0, charge = 0, fade = 0 } = {}) {
  if (fade >= 1) return b;
  const now = performance.now() / 1000, base = C(col), lit = C(glow), ax = [F.X, F.Y, F.Z];
  // (a pearl's shift: the body leans toward the glow, then violet, then teal, slowly, never settling)
  const drift = 0.16 + 0.08 * Math.sin(now * 0.7), pearl = irid(lit, now * 0.45), c = base.map((v, i) => v * (1 - drift) + pearl[i] * 0.6 * drift);
  const breath = 0.8 + 0.35 * Math.sin(now * 2.2) ** 2, g = lit.map((x) => x * 1.9 * breath * (1 + charge * 1.6));
  const sunk = c.map((v) => v * 0.55), R = 10, S = 22;
  // spent, it shrinks into its own seam as it goes to dust
  const k = 1 - sm01(fade * 1.8), Pk = (x, y, z) => P(F, x * k, y * k, z * k);
  if (k > 0.02) {
    const shell = (t, s, up) => { const q = x90Shell(F, t, s, up); return [F.o[0] + (q[0] - F.o[0]) * k, F.o[1] + (q[1] - F.o[1]) * k, F.o[2] + (q[2] - F.o[2]) * k]; };
    // the two shells, each closed across the seam by its own flat back; written again into `b.ink` when the caller
    // gave one, the comic outline's batch (gl/interiors.js drawExtra), so the line goes round the body, not its motes
    for (const into of b.ink ? [b, b.ink] : [b]) for (const up of [1, -1]) {
      grid(into, R + 1, S + 6, (i, j) => {
        const t = i / R;
        if (j <= S) return shell(t, j / S, up);
        const kk = (j - S) / 6, [w] = x90At(t);
        return Pk(x90X(t), up * X90.gap / 2, w * (-1 + 2 * kk) * 0.98);
      }, { col: c, mat: MAT.GLOSS, centre: F.o });
    }
    // the light in the seam, all the way round
    ellipsoid(b, Pk(x90X(0.47), 0, 0), ax, [X90.len * 0.47 * k, X90.gap * 0.6 * k, X90.w * 0.76 * k], 3, 28, g, MAT.EMISSIVE);
    // the stud at the heel: a dimple, a lit ring, the button standing proud in it
    const ts = X90.stud, xs = x90X(ts), ys = x90Top(ts, 0);
    ellipsoid(b, Pk(xs, ys - 0.0006, 0), ax, [0.0105 * k, 0.0016 * k, 0.0105 * k], 4, 16, sunk, MAT.MATTE);
    ellipsoid(b, Pk(xs, ys + 0.0002, 0), ax, [0.0082 * k, 0.0008 * k, 0.0082 * k], 3, 16, g, MAT.EMISSIVE);
    ellipsoid(b, Pk(xs, ys + 0.0012, 0), ax, [0.0062 * k, 0.0026 * k, 0.0062 * k], 6, 14, c.map((v) => v * 1.05), MAT.GLOSS);
    // a remote's face: three rows of small keys up from the stud, each rimmed from inside, blinking out of step
    const faint = g.map((x) => x * 0.45), key = c.map((v) => v * 0.8);
    for (let row = 0; row < 3; row++) for (const z of [-0.011, 0, 0.011]) {
      const t = ts + 0.17 + row * 0.11, y = x90Top(t, z), on = 0.5 + 0.5 * Math.sin(now * 3 - row * 1.4 + z * 300);
      ellipsoid(b, Pk(x90X(t), y - 0.0002, z), ax, [0.0048 * k, 0.0005 * k, 0.0042 * k], 3, 10, irid(faint, now + row + z * 90).map((x) => x * (0.6 + 0.6 * on)), MAT.EMISSIVE);
      ellipsoid(b, Pk(x90X(t), y + 0.0008, z), ax, [0.0042 * k, 0.0016 * k, 0.0036 * k], 4, 10, key, MAT.GLOSS);
    }
    // the status strip across the nose, a tick running along it
    const tn = 0.86, run = (now * 1.5) % 1;
    ellipsoid(b, Pk(x90X(tn), x90Top(tn, 0) + 0.0002, 0), ax, [0.006 * k, 0.0005 * k, X90.w * 0.62 * k], 3, 12, g.map((x) => x * 0.6), MAT.EMISSIVE);
    ellipsoid(b, Pk(x90X(tn), x90Top(tn, 0) + 0.0006, X90.w * 0.55 * (2 * run - 1)), ax, [0.0035 * k, 0.0006 * k, 0.0028 * k], 3, 8, g, MAT.EMISSIVE);
    // the veins down each flank, under the top's edge, a pulse running heel to nose in a colour that won't settle
    const pulse = (now * 0.55) % 1.35 - 0.1;
    for (const side of [-1, 1]) for (let i = 0; i < 20; i++) {
      const t = 0.05 + i * 0.047, [w, h] = x90At(t), wave = Math.sin(t * 19 + side * 1.3 + now * 0.8);
      const hot = 0.3 + 1.6 * Math.exp(-((t - pulse) ** 2) / 0.006) + charge;
      const vc = irid(lit, now * 0.9 + t * 4 + side).map((x) => x * hot);
      ellipsoid(b, Pk(x90X(t), X90.gap / 2 + h * (0.3 + 0.12 * wave), side * w * 0.9), ax, [0.0046 * k, 0.0014 * k, 0.0019 * k], 3, 6, vc.map((x) => x * 1.5), MAT.EMISSIVE);
      if (i % 4 === 2) ellipsoid(b, Pk(x90X(t), X90.gap / 2 + h * 0.55, side * w * 0.72), ax, [0.0019 * k, 0.0014 * k, 0.0019 * k], 3, 6, vc.map((x) => x * 2), MAT.EMISSIVE);
    }
    // the ribs under its belly, lit faintly between
    for (let i = 0; i < 7; i++) {
      const t = 0.14 + i * 0.11, [w, , d] = x90At(t);
      ellipsoid(b, Pk(x90X(t), -(X90.gap / 2 + d * 0.9), 0), ax, [0.0017 * k, 0.0013 * k, w * 0.82 * k], 3, 12, sunk, MAT.GLOSS);
      ellipsoid(b, Pk(x90X(t + 0.055), -(X90.gap / 2 + d * 0.86), 0), ax, [0.0012 * k, 0.0004 * k, w * 0.6 * k], 2, 10, irid(g, now + i).map((x) => x * 0.5), MAT.EMISSIVE);
    }
    // the sheen: a band of light passing down its back, from nothing in the room
    const sw = (now * 0.32) % 1.6;
    if (sw < 1) { const [w] = x90At(sw); ellipsoid(b, Pk(x90X(sw), x90Top(sw, 0) + 0.0004, 0), ax, [0.0035 * k, 0.0003 * k, w * 0.88 * k], 2, 12, [0.9, 0.95, 1.1].map((x) => x * Math.sin(sw * Math.PI)), MAT.EMISSIVE); }
    // the emitter at the nose: a dark collar studded with lights, a lit ring, the lens, and three petals over it that open
    const nx = x90X(0.955), lens = x90X(1) - 0.004;
    ellipsoid(b, Pk(nx, 0, 0), ax, [0.0075 * k, 0.0088 * k, 0.0122 * k], 5, 16, [0.05, 0.055, 0.075], MAT.METAL);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + now * 0.4; ellipsoid(b, Pk(nx - 0.002, Math.sin(a) * 0.0088, Math.cos(a) * 0.0122), ax, [0.0014 * k, 0.0014 * k, 0.0014 * k], 2, 5, irid(g, now * 2 + i), MAT.EMISSIVE); }
    ellipsoid(b, Pk(x90X(0.99), 0, 0), ax, [0.0016 * k, 0.0074 * k, 0.0074 * k], 3, 16, irid(g, now * 1.3), MAT.EMISSIVE);
    const lensHot = g.map((x, i) => x * (0.7 + open * 0.8) + charge * 3.2 * [1, 0.95, 1.05][i]);
    ellipsoid(b, Pk(lens, 0, 0), ax, [0.0036 * k, 0.0048 * k, 0.0048 * k], 5, 12, lensHot, MAT.EMISSIVE);
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + Math.PI / 6, ca = Math.cos(a), sa = Math.sin(a), r = 0.0024 + open * 0.0068;
      const rad = [F.Y[0] * sa + F.Z[0] * ca, F.Y[1] * sa + F.Z[1] * ca, F.Y[2] * sa + F.Z[2] * ca], tan = cross(F.X, rad);
      ellipsoid(b, Pk(lens - 0.0028 + open * 0.002, sa * r, ca * r), [F.X, rad, tan], [0.0028 * k, 0.0012 * k, 0.0044 * k], 3, 8, c.map((v) => v * 0.75), MAT.GLOSS);
    }
    // charging: light drawn in to the lens from all round it
    if (charge > 0.02) for (let i = 0; i < 10; i++) {
      const ph = (now * 2.4 + i / 10) % 1, a = i * 2.39 + now, rr = 0.05 * (1 - ph);
      ball(b, P(F, lens - 0.03 * (1 - ph), Math.sin(a) * rr, Math.cos(a) * rr), 0.0016, irid(g, i + now).map((x) => x * charge * 1.5));
    }
  }
  // three motes circling it on the long axis, a short tail behind each
  for (let m = 0; m < 3; m++) for (let tl = 0; tl < 4; tl++) {
    const a = now * (1.6 + m * 0.35) + m * 2.1 - tl * 0.12, x = x90X(0.5 + 0.42 * Math.sin(now * 0.5 + m * 2));
    const rr = 0.034 + 0.006 * Math.sin(now + m), sz = 0.0026 * (1 - tl * 0.22) * (1 - fade);
    ball(b, P(F, x, Math.sin(a) * rr, Math.cos(a) * rr), sz, irid(lit, now + m * 2).map((v) => v * 2 * (1 - tl * 0.2)));
  }
  // spent: dust off the shell, drifting up and out and going dark
  if (fade > 0) for (let i = 0; i < 46; i++) {
    const h1 = hash(i * 7 + 3), r1 = (h1 % 1000) / 1000, r2 = ((h1 >>> 10) % 1000) / 1000, r3 = ((h1 >>> 20) % 1000) / 1000;
    const st = fade * (0.6 + r2 * 0.8), [w] = x90At(r1), z = (r3 * 2 - 1) * w;
    ball(b, P(F, x90X(r1) + (r2 - 0.5) * 0.05 * st, 0.004 + st * (0.06 + r3 * 0.12), z + (r3 - 0.5) * 0.12 * st), 0.0018 * (1 - fade) + 0.0004, irid(lit, i + now * 3).map((v) => v * 2.2 * (1 - fade)));
  }
  return b;
}

// THE ARM THAT BRINGS IT OUT OF THE HOLOSIGN'S PODIUM (owHeldDraw, the handoff): `Fr` on the floor at the podium's
// front face, X out of the face toward you, Y up. A hatch low on the face drops open on its hinge, a two-limbed arm
// swings up out of it and straightens, a mast telescopes up off its elbow, and a cradle of three claws opens at its top,
// light rising out of it. `T` seconds into the unfolding (run it backwards to fold it away). Returns where the X-90
// floats, how far the claws are open, and where its light is.
export const ARM_UNFOLD = 2.4;
const ARM_DARK = [0.045, 0.05, 0.065], ARM_PLATE = [0.11, 0.12, 0.15];
function bar(b, A, B, half, Z, col, mat) {
  const X = unit(sub(B, A)), Y = unit(cross(Z, X)), Zz = cross(X, Y), l = Math.hypot(...sub(B, A));
  obox(b, { o: lerp3(A, B, 0.5), X, Y, Z: Zz }, [0, 0, 0], [l / 2, half[0], half[1]], col, mat);
}
export function heldPodiumArm(b, Fr, T, { glow = '#7fd8ff' } = {}) {
  const now = performance.now() / 1000, lit = C(glow), g = lit.map((x) => x * 1.8);
  const W = (x, y, z = 0) => P(Fr, x, y, z), ax = [Fr.X, Fr.Y, Fr.Z];
  const hatch = sm01(T / 0.5), armA = sm01((T - 0.35) / 1.0), armB = sm01((T - 0.9) / 0.8), tele = sm01((T - 1.4) / 0.6), claw = sm01((T - 1.8) / 0.5);
  if (hatch <= 0) return null;
  // the opening: black, a lit frame round it
  obox(b, Fr, [0.003, 0.33, 0], [0.002, 0.17 * hatch, 0.135], [0.005, 0.006, 0.01], MAT.MATTE);
  for (const y of [0.33 + 0.172 * hatch, 0.158]) obox(b, Fr, [0.005, y, 0], [0.002, 0.004, 0.14], g.map((x) => x * hatch), MAT.EMISSIVE);
  for (const z of [-0.138, 0.138]) obox(b, Fr, [0.005, 0.33, z], [0.002, 0.17 * hatch, 0.003], g.map((x) => x * hatch), MAT.EMISSIVE);
  // the hatch's door, down on its hinge at the bottom of the opening, its inside lit with a grid of points
  const hp = (90 - 95 * hatch) * Math.PI / 180, hd = [Math.cos(hp), Math.sin(hp)], H0 = [0.006, 0.16], O = W(0, 0);
  const door = { o: W(H0[0] + hd[0] * 0.17, H0[1] + hd[1] * 0.17), X: unit(sub(W(hd[0], hd[1]), O)), Y: unit(sub(W(-hd[1], hd[0]), O)), Z: Fr.Z };
  obox(b, door, [0, -0.008, 0], [0.17, 0.008, 0.13], ARM_PLATE, MAT.METAL);
  for (let i = 0; i < 4; i++) for (const z of [-0.07, 0, 0.07]) obox(b, door, [-0.11 + i * 0.075, 0.001, z], [0.006, 0.001, 0.006], g.map((x) => x * (0.4 + 0.6 * Math.sin(now * 4 + i + z * 20) ** 2) * hatch), MAT.EMISSIVE);
  // limb A off a pivot in the opening, swinging out from upright; limb B folded back along it, straightening up
  const piv = [-0.05, 0.3], pA = (90 - 62 * armA) * Math.PI / 180, LA = 0.52;
  const E1 = [piv[0] + Math.cos(pA) * LA, piv[1] + Math.sin(pA) * LA];
  const pB = (-90 + 166 * armB) * Math.PI / 180, LB = 0.42, E2 = [E1[0] + Math.cos(pB) * LB, E1[1] + Math.sin(pB) * LB];
  const E3 = [E2[0], E2[1] + 0.03 + 0.24 * tele];
  for (const z of [-0.05, 0.05]) bar(b, W(piv[0], piv[1], z), W(E1[0], E1[1], z), [0.026, 0.013], Fr.Z, ARM_PLATE, MAT.METAL);
  bar(b, W(piv[0], piv[1], 0), W(E1[0], E1[1], 0), [0.006, 0.036], Fr.Z, g, MAT.EMISSIVE);
  bar(b, W(E1[0], E1[1]), W(E2[0], E2[1]), [0.03, 0.03], Fr.Z, ARM_DARK, MAT.METAL);
  bar(b, W(E1[0], E1[1], 0.031), W(E2[0], E2[1], 0.031), [0.008, 0.002], Fr.Z, g, MAT.EMISSIVE);
  bar(b, W(E1[0], E1[1], -0.031), W(E2[0], E2[1], -0.031), [0.008, 0.002], Fr.Z, g, MAT.EMISSIVE);
  // its piston, from limb A's middle to limb B's
  const mA = [piv[0] + (E1[0] - piv[0]) * 0.45, piv[1] + (E1[1] - piv[1]) * 0.45], mB = [E1[0] + (E2[0] - E1[0]) * 0.55, E1[1] + (E2[1] - E1[1]) * 0.55];
  lathe(b, W(mA[0], mA[1], 0.06), W(mB[0], mB[1], 0.06), [[0, 0.013], [0.55, 0.013], [0.56, 0.007], [1, 0.007]], [0.6, 0.62, 0.66], MAT.METAL, 8);
  // lights running up limb B
  for (let i = 0; i < 5; i++) { const u = 0.15 + i * 0.17; ellipsoid(b, W(E1[0] + (E2[0] - E1[0]) * u, E1[1] + (E2[1] - E1[1]) * u, 0.023), ax, [0.006, 0.006, 0.002], 2, 6, g.map((x) => x * (0.3 + 0.9 * Math.sin(now * 6 - i) ** 2)), MAT.EMISSIVE); }
  // the joints: hubs across the arm, each with a lit ring either side
  for (const [x, y] of [piv, E1, E2]) {
    ellipsoid(b, W(x, y), ax, [0.042, 0.042, 0.07], 5, 14, ARM_DARK, MAT.METAL);
    for (const z of [-0.071, 0.071]) ellipsoid(b, W(x, y, z), ax, [0.028, 0.028, 0.003], 2, 14, g, MAT.EMISSIVE);
  }
  // the mast up off the elbow, in three sleeves
  for (let s = 0; s < 3; s++) {
    const y0 = E2[1] + s * (E3[1] - E2[1]) / 3, y1 = E2[1] + (s + 1) * (E3[1] - E2[1]) / 3 + 0.02;
    lathe(b, W(E2[0], y0), W(E2[0], y1), [[0, 0.026 - s * 0.005], [1, 0.026 - s * 0.005]], s % 2 ? ARM_PLATE : ARM_DARK, MAT.METAL, 10);
    lathe(b, W(E2[0], y1 - 0.004), W(E2[0], y1), [[0, 0.028 - s * 0.005], [1, 0.028 - s * 0.005]], g, MAT.EMISSIVE, 10);
  }
  // the cradle: a hub, three claws curling up and out, light rising off it
  ellipsoid(b, W(E3[0], E3[1] + 0.02), ax, [0.045, 0.02, 0.045], 4, 16, ARM_DARK, MAT.METAL);
  ellipsoid(b, W(E3[0], E3[1] + 0.04), ax, [0.034, 0.003, 0.034], 2, 16, g, MAT.EMISSIVE);
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * Math.PI * 2 + 0.5;
    for (let j = 0; j < 6; j++) {
      const u = j / 5, rad = 0.035 + (0.015 + 0.06 * claw) * Math.sin(u * 1.6), y = E3[1] + 0.035 + u * (0.05 + 0.06 * claw);
      ellipsoid(b, W(E3[0] + Math.cos(a) * rad, y, Math.sin(a) * rad), ax, [0.009, 0.014, 0.009], 3, 6, j === 5 ? g : ARM_PLATE, j === 5 ? MAT.EMISSIVE : MAT.METAL);
    }
  }
  if (claw > 0) {
    const beam = claw * (0.6 + 0.4 * Math.sin(now * 5) ** 2);
    lathe(b, W(E3[0], E3[1] + 0.04), W(E3[0], E3[1] + 0.16), [[0, 0.016], [0.6, 0.008], [1, 0.0005]], g.map((x) => x * 0.7 * beam), MAT.EMISSIVE, 10);
    for (let m = 0; m < 10; m++) { const a = m * 0.628 - now * 1.4; ball(b, W(E3[0] + Math.cos(a) * 0.06, E3[1] + 0.13 + 0.01 * Math.sin(now * 2 + m), Math.sin(a) * 0.06), 0.003, g.map((x) => x * claw)); }
  }
  return { float: W(E3[0], E3[1] + 0.17), claw, light: W(E3[0], E3[1] + 0.12) };
}

// THE CARVE (owHeldDraw, using the X-90 on the holosign): `S` { nose, globe, R, wall, side, up, n, glow }: where the beam
// leaves the X-90, the globe's middle and radius, the foot of the doorway on the wall behind the sign, the wall's
// across and up, and its normal into the room. At `T` seconds: the lens charges, a needle of light goes into the globe,
// the globe swells into a lens and a fat beam comes out of its back, and it cuts a doorway's outline into the wall, white
// hot and cooling, sparks falling off where it cuts; then the outline fills with light and lets go for the real doorway
// (the server's `lattice_onward`). Returns the room's glows for the frame.
export const CARVE = Object.freeze({ fire: 1.0, cut: [1.5, 3.6], fill: [3.6, 4.5], off: 3.9, gone: 6.2, door: { hw: 1.0, h: 2.32 } });   // the real doorway's frame (gl/room-void.js DOOR_HW 0.84, DOOR_H less 0.08)
// round the doorway's outline: up the left jamb, across the lintel, down the right, back along the floor (a rectangle,
// the doorway gl/room-void.js opens)
function doorPath(s) {
  const { hw, h } = CARVE.door, L = 2 * h + 4 * hw;
  let d = Math.max(0, Math.min(1, s)) * L;
  if (d < h) return [-hw, d];
  d -= h;
  if (d < 2 * hw) return [-hw + d, h];
  d -= 2 * hw;
  if (d < h) return [hw, h - d];
  d -= h;
  return [hw - d, 0];
}
export function heldCarve(b, S, T) {
  const now = performance.now() / 1000, lit = C(S.glow || '#7fd8ff'), glows = [];
  const at = (x, y, out = 0.012) => [0, 1, 2].map((k) => S.wall[k] + S.side[k] * x + S.up[k] * y + S.n[k] * out);
  const WHITE = [4, 3.9, 3.7], fl = 0.85 + 0.15 * Math.sin(now * 61) * Math.sin(now * 23);
  // (S.beamOff: you've let go, so only the outline's left, glitching by S.glitch 0..1; S.from: the beam was thrown off
  // somewhere else, the attendant's shield, and goes from there to the wall without the globe)
  const on = S.beamOff ? 0 : sm01((T - CARVE.fire) / 0.12) * (1 - sm01((T - CARVE.off) / 0.3));
  const mag = S.from || S.beamOff ? 0 : sm01((T - CARVE.fire) / 0.5) * (1 - sm01((T - 4.0) / 0.7));
  const src = S.from || S.globe, gl = S.glitch || 0;
  const cutS = Math.max(0, Math.min(1, (T - CARVE.cut[0]) / (CARVE.cut[1] - CARVE.cut[0])));
  const tip = at(...doorPath(cutS), 0.02);
  const beam = (A, B, r, hue) => {
    lathe(b, A, B, [[0, r * 0.35], [1, r * 0.35]], WHITE.map((x) => x * fl), MAT.EMISSIVE, 8);
    lathe(b, A, B, [[0, r], [1, r * 1.1]], hue.map((x) => x * 1.4 * fl), MAT.EMISSIVE, 10);
    // pulses running down it
    for (let i = 0; i < 6; i++) ball(b, lerp3(A, B, (now * 2.6 + i / 6) % 1), r * 2.2, irid(lit, now * 3 + i).map((x) => x * 2.4));
  };
  if (on > 0.01) {
    // the needle into the globe, and a flare where it leaves the nose
    beam(S.nose, src, 0.0045 * on, lit);
    ball(b, S.nose, 0.012 * on * fl, WHITE);
    glows.push({ p: S.nose, c: lit.map((x) => x * 2.2 * on), r: 1.1 });
  }
  // the hit: a shell of light thrown off the globe as the needle lands
  const e = (T - CARVE.fire) / 0.7;
  if (e > 0 && e < 1 && !S.from && !S.beamOff) for (let i = 0; i < 60; i++) {
    const h1 = hash(i * 17 + 9), th = ((h1 % 1000) / 1000) * Math.PI * 2, z = (((h1 >>> 10) % 1000) / 1000) * 2 - 1, rr = S.R * (1 + 2.6 * e), q = Math.sqrt(1 - z * z);
    ball(b, [S.globe[0] + Math.cos(th) * q * rr, S.globe[1] + z * rr, S.globe[2] + Math.sin(th) * q * rr], 0.012 * (1 - e) + 0.003, irid(lit, i).map((x) => x * 2.5 * (1 - e)));
  }
  if (mag > 0.01) {
    // the globe magnifies: a lens of light across it, facing the way the beam goes, rings of beads turning round its rim
    const d = unit(sub(at(0, 1.1), S.globe)), u = unit(cross(d, [0, 1, 0])), v = cross(u, d), RR = S.R * (1 + 0.45 * mag);
    // (rings, not a disc: you, the globe and the doorway stand in one line, so the cut is seen through the globe)
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 40; i++) {
      const a = i / 40 * Math.PI * 2, rr = RR * (0.55 + ring * 0.2), q = [0, 1, 2].map((k) => S.globe[k] + d[k] * 0.02 * (ring - 1) + (u[k] * Math.cos(a) + v[k] * Math.sin(a)) * rr);
      if ((i + ring) % 2) ball(b, q, 0.0035, irid(lit, now * 2 + ring).map((x) => x * 1.4 * mag));
    }
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 28; i++) {
      const a = i / 28 * Math.PI * 2 + now * (ring ? -1.6 : 2.2), rr = RR * (1.08 + ring * 0.16);
      ball(b, [0, 1, 2].map((k) => S.globe[k] + (u[k] * Math.cos(a) + v[k] * Math.sin(a)) * rr), 0.008, irid(lit, a * 2 + ring).map((x) => x * 2 * mag));
    }
    ball(b, S.globe, S.R * 0.16 * mag * fl, WHITE.map((x) => x * mag));
    glows.push({ p: S.globe, c: irid(lit, now).map((x) => x * 3 * mag), r: 3.2 });
  }
  // the fat beam out of the globe's back to the cut
  if (on > 0.01 && T > CARVE.cut[0] - 0.1) {
    beam(src, tip, 0.026 * on, irid(lit, now * 0.7));
    // the cut: white hot, a disc of glare on the wall, and sparks off it falling
    ellipsoid(b, tip, [S.side, S.n, S.up], [0.09 * fl, 0.02, 0.09 * fl], 4, 12, WHITE, MAT.EMISSIVE);
    wallRipple(b, tip, S.n, lit, on * 0.8);
    for (let i = 0; i < 22; i++) {
      const h1 = hash(i * 13 + 5), r1 = (h1 % 1000) / 1000, r2 = ((h1 >>> 10) % 1000) / 1000, r3 = ((h1 >>> 20) % 1000) / 1000;
      const ph = (now * (1.6 + r3) + r1) % 1, vx = (r2 - 0.5) * 1.4, vn = 0.4 + r1 * 0.8, vy = 0.2 + r3 * 0.9, t = ph * 0.7, hot = 1 - ph;
      const q = [0, 1, 2].map((k) => tip[k] + S.side[k] * vx * t + S.n[k] * vn * t + S.up[k] * (vy * t - 4.9 * t * t));
      ball(b, q, 0.012 * hot + 0.004, [3.4 * hot + lit[0] * ph, 2.4 * hot + lit[1] * ph, 1.2 * hot + lit[2] * ph * 2]);
    }
    glows.push({ p: at(...doorPath(cutS), 0.35), c: [3.2, 2.8, 2.4].map((x) => x * on), r: 2.4 });
  }
  // the outline so far, white hot where it's just been cut, cooling behind to colours that won't settle
  const fill = sm01((T - CARVE.fill[0]) / (CARVE.fill[1] - CARVE.fill[0])), gone = 1 - sm01((T - 4.6) / (CARVE.gone - 4.6));
  if (cutS > 0 && gone > 0) {
    const N = 64, upto = Math.ceil(cutS * N);
    for (let i = 0; i < upto; i++) {
      const s0 = i / N, s1 = Math.min(cutS, (i + 1) / N), age = (cutS - s1) * (CARVE.cut[1] - CARVE.cut[0]) + Math.max(0, T - CARVE.cut[1]);
      const hot = Math.exp(-age * 2.2), cool = irid(lit, now * 1.5 + i * 0.15), cc = [0, 1, 2].map((k) => (WHITE[k] * hot + cool[k] * 3.2 * (1 - hot) * (0.8 + 0.2 * Math.sin(now * 5 + i))) * gone);
      // glitching: segments drop out and jump off the wall in flickers, more of them the longer you've let go
      if (gl > 0) {
        const fk = hash(i * 31 + Math.floor(now * 24) * 7) % 1000 / 1000;
        if (fk < gl * 0.85) continue;
        const j = (hash(i * 7 + Math.floor(now * 30)) % 1000 / 1000 - 0.5) * 0.12 * gl, tint = fk < gl ? [3.5, 0.4, 1.2] : null;
        lathe(b, at(...doorPath(s0), 0.012 + j), at(...doorPath(s1), 0.012 - j), [[0, 0.028], [1, 0.028]], tint || cc.map((x) => x * (1 - 0.5 * gl)), MAT.EMISSIVE, 6);
        continue;
      }
      lathe(b, at(...doorPath(s0)), at(...doorPath(s1)), [[0, 0.028], [1, 0.028]], cc, MAT.EMISSIVE, 6);
    }
  }
  if (fill > 0 && gone > 0) {
    // the doorway fills with light, scanlines running up it, then lets go for the real doorway behind it
    const { hw, h } = CARVE.door, k = fill * gone, fc = irid(lit, now).map((x) => x * 1.1 * k);
    obox(b, { o: at(0, h / 2, 0.008), X: S.side, Y: S.n, Z: S.up }, [0, 0, 0], [hw, 0.002, h / 2], fc, MAT.EMISSIVE);
    for (let i = 0; i < 5; i++) {
      const y = ((now * 0.8 + i / 5) % 1) * h, xw = hw;
      obox(b, { o: at(0, y, 0.014), X: S.side, Y: S.n, Z: S.up }, [0, 0, 0], [xw, 0.002, 0.012], WHITE.map((x) => x * 0.6 * k), MAT.EMISSIVE);
    }
    glows.push({ p: at(0, 1.2, 0.6), c: lit.map((x) => x * 2.6 * k), r: 3.5 });
  }
  return glows;
}
// THE AIM (the kept X-90, owHeldPodium): a faint guide line from its nose to where you're looking and a ring on what it
// lands on, so you can see what you'd hit; firing (`fire` 0..1), a real beam that cuts and throws sparks off whatever
// it hits. `n` the surface's normal there (or null on a body or the globe). Returns glows.
export function heldAim(b, nose, hit, n, { glow = '#7fd8ff', fire = 0, good = false } = {}) {
  const now = performance.now() / 1000, lit = C(glow), glows = [], WHITE = [4, 3.9, 3.7], fl = 0.85 + 0.15 * Math.sin(now * 61) * Math.sin(now * 23);
  const tint = good ? lit : [lit[0] * 1.6 + 0.3, lit[1] * 0.7, lit[2] * 0.6];
  if (fire < 0.05) {
    // dotted guide, drifting toward the target
    const N = 26;
    for (let i = 0; i < N; i++) { const t = ((i + now * 3) % N) / N; ball(b, lerp3(nose, hit, t), 0.0022 + 0.002 * t, tint.map((x) => x * 0.9)); }
    const u = n ? unit(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])) : null, v = n ? cross(n, u) : null, rr = 0.05 + 0.01 * Math.sin(now * 6);
    if (u) for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2 + now; ball(b, [0, 1, 2].map((k) => hit[k] + n[k] * 0.01 + (u[k] * Math.cos(a) + v[k] * Math.sin(a)) * rr), 0.006, tint.map((x) => x * 1.6)); }
    else ball(b, hit, 0.02, tint.map((x) => x * 1.4));
    return glows;
  }
  const r = 0.006 * fire;
  lathe(b, nose, hit, [[0, r * 0.4], [1, r * 0.4]], WHITE.map((x) => x * fl), MAT.EMISSIVE, 8);
  lathe(b, nose, hit, [[0, r], [1, r * 1.4]], tint.map((x) => x * 1.6 * fl), MAT.EMISSIVE, 10);
  for (let i = 0; i < 6; i++) ball(b, lerp3(nose, hit, (now * 3 + i / 6) % 1), r * 2.2, irid(lit, now * 3 + i).map((x) => x * 2.4));
  ball(b, nose, 0.011 * fire * fl, WHITE);
  ball(b, hit, 0.05 * fire * fl, WHITE);
  wallRipple(b, hit, n, tint, fire);
  if (n) for (let i = 0; i < 16; i++) {
    const h1 = hash(i * 13 + 5), r1 = (h1 % 1000) / 1000, r2 = ((h1 >>> 10) % 1000) / 1000, r3 = ((h1 >>> 20) % 1000) / 1000;
    const ph = (now * (1.6 + r3) + r1) % 1, t = ph * 0.6, hot = 1 - ph;
    const q = [0, 1, 2].map((k) => hit[k] + n[k] * (0.3 + r1) * t + (k === 1 ? (0.3 + r3) * t - 4.9 * t * t : (r2 - 0.5) * 1.2 * t));
    ball(b, q, 0.01 * hot + 0.003, [3.4 * hot + tint[0] * ph, 2.4 * hot + tint[1] * ph, 1.2 * hot + tint[2] * ph * 2]);
  }
  glows.push({ p: nose, c: lit.map((x) => x * 2 * fire), r: 1 }, { p: hit, c: tint.map((x) => x * 2.6 * fire), r: 2 });
  return glows;
}
// ripples on a wall where a beam lands: rings of light running out from `p` across the plane of normal `n`, wobbling
// as they go and fading with distance, a new one every 0.3 s while the beam is on (k 0..1)
export function wallRipple(b, p, n, tint, k) {
  if (!n || k <= 0.01) return;
  if (!wallRipple.told) { wallRipple.told = true; console.debug('[x90] wall ripple'); }
  setVoidWarp(p, Math.min(1, k * 1.2));
  const now = performance.now() / 1000, u = unit(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(n, u);
  const WAVES = 4, MAXR = 1.3;
  for (let w = 0; w < WAVES; w++) {
    const ph = (now / 1.2 + w / WAVES) % 1, rr = 0.06 + ph * MAXR, fade = (1 - ph) ** 1.5 * k, M = Math.round(24 + 56 * ph);
    for (let i = 0; i < M; i++) {
      const a = i / M * Math.PI * 2, wob = 1 + 0.06 * Math.sin(a * 5 + now * 7 + w);
      const q = [0, 1, 2].map((j) => p[j] + n[j] * (0.012 + 0.03 * fade) + (u[j] * Math.cos(a) + v[j] * Math.sin(a)) * rr * wob);
      ball(b, q, 0.014 + 0.022 * fade, irid(tint, a + now * 2 + w).map((x) => x * 5 * fade));
    }
  }
}
// the attendant's forcefield: a sphere round `c` radius R (a little taller than wide), drawn as rings about the axis
// through where the beam strikes `hit`. Ripples run out from the strike over the sphere and meet on the far side,
// bulging the shell as they pass; the strike itself a white-hot flare with sparks thrown back off it. k 0..1
export function heldShield(b, c, R, hit, k, glow = '#7fd8ff', SY = 1.35) {
  if (k <= 0.01) return [];
  if (!heldShield.told) { heldShield.told = true; console.debug('[x90] shield dome'); }
  const now = performance.now() / 1000, lit = C(glow), WHITE = [4, 3.9, 3.7];
  // the strike moved out onto the dome's surface (the shell itself, translucent and rippling, is gl/room-void.js's)
  const d0 = hit ? [hit[0] - c[0], (hit[1] - c[1]) / SY, hit[2] - c[2]] : [1, 0, 0], l0 = Math.hypot(...d0) || 1;
  const ax = d0.map((x) => x / l0), h = [c[0] + ax[0] * R, c[1] + ax[1] * R * SY, c[2] + ax[2] * R];
  setVoidDome(c, R, h, SY);
  setVoidWarp(h, k * 0.6);
  const u = unit(cross(ax, Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(ax, u);
  // the strike: a flare, and sparks thrown back off the shell
  const fl = 0.85 + 0.15 * Math.sin(now * 61) * Math.sin(now * 23);
  ball(b, h, 0.06 * k * fl, WHITE);
  ball(b, h, 0.12 * k * fl, [0.6, 1.6, 3.2].map((x) => x * k));
  const out = unit([ax[0], ax[1] * SY, ax[2]]);
  for (let i = 0; i < 18; i++) {
    const h1 = hash(i * 29 + 3), r1 = (h1 % 1000) / 1000, r2 = ((h1 >>> 10) % 1000) / 1000, r3 = ((h1 >>> 20) % 1000) / 1000;
    const ph = (now * (1.8 + r3) + r1) % 1, t = ph * 0.5, hot = 1 - ph, sa = (r2 - 0.5) * 2, sb = (r3 - 0.5) * 2;
    const q = [0, 1, 2].map((j) => h[j] + (out[j] * (0.6 + r1) + u[j] * sa + v[j] * sb) * t + (j === 1 ? -4.9 * t * t : 0));
    ball(b, q, 0.009 * hot + 0.003, [3.4 * hot + lit[0] * ph, 2.6 * hot + lit[1] * ph, 1.6 * hot + lit[2] * ph * 2].map((x) => x * k));
  }
  return [{ p: h, c: [0.5, 1.4, 3.2].map((x) => x * k), r: 2.6 }, { p: c, c: [0.3, 0.8, 2].map((x) => x * k), r: 2.2 }];
}
// a holosign's panel folding away into its globe (the carve's first beat): `q` its four corners, shrinking and drawn
// in toward `to` by `k` 0..1, drawn as a lit frame with a cross of light through it
export function heldPanelGhost(b, q, to, k, glow = '#7fd8ff') {
  if (k >= 1) return;
  const lit = C(glow), m = [0, 1, 2].map((i) => (q[0][i] + q[1][i] + q[2][i] + q[3][i]) / 4), s = 1 - 0.92 * k;
  const c = lerp3(m, to, k * k), pt = (p) => [0, 1, 2].map((i) => c[i] + (p[i] - m[i]) * s);
  const col = lit.map((x) => x * (1.6 + 2 * k) * (1 - k * 0.6)), r = 0.006 * (1 - k * 0.5);
  for (let i = 0; i < 4; i++) lathe(b, pt(q[i]), pt(q[(i + 1) % 4]), [[0, r], [1, r]], col, MAT.EMISSIVE, 5);
  lathe(b, pt(q[0]), pt(q[2]), [[0, r * 0.5], [1, r * 0.5]], col.map((x) => x * 0.6), MAT.EMISSIVE, 4);
  lathe(b, pt(q[1]), pt(q[3]), [[0, r * 0.5], [1, r * 0.5]], col.map((x) => x * 0.6), MAT.EMISSIVE, 4);
}
