// THE REELS OF A SLOT MACHINE, SPINNING. What plugins/slots says a machine last landed on (`room.boards`, sent on
// the machine's piece as `board.slot` and as `room_board` on every pull), drawn over the cabinet gl/room-stadium.js
// builds (`slots`): three reels that blur, slow and stop one after another on the server's result, the pay line
// lighting when it paid, and the topper flashing on a jackpot.
//
// ⚠ IT DECIDES NOTHING. The reels were rolled and the credits moved before the board was sent; this only spins to
// them. A room opened long after a pull shows the reels stopped where they landed. Posed every frame into the
// room's props layer beside gl/room-poker.js; nothing here is in the room's own mesh.
//
// The reel window is the cabinet's own (room-stadium.js `slots`): its numbers are repeated here as REEL, so if the
// cabinet's window moves, move these with it.

import { vtx, lin, MAT } from './ballpark-mesh.js';
import { facing } from '../../../../shared/room-layout.js';

const TAU = Math.PI * 2;
// the window: reels from y0 to y1, their faces `z` in from the cabinet's front, `inset` from its sides
const REEL = { y0: 0.98, y1: 1.3, z: 0.093, inset: 0.1, gap: 0.02 };
// when each reel stops after the pull, in seconds, and how many turns it makes before it does
const STOP = [0.9, 1.35, 1.8], LAPS = 3;
// a pull this old when the room first hears of it has already stopped
const FRESH_MS = 2500;
// the strip each reel carries, in order, so a stop lands its symbol on the line with its neighbours above and below
const STRIP = ['7', '♣', '★', '♠', '$', '♦', '♣', '★', '♠', '♦'];

const C = (h) => lin(h);
const FACE = C('#fbf4e4'), FACE_BLUR = C('#e8dcc4');
const INK = { '7': C('#d8202a'), '$': C('#d8a830'), '★': C('#e8b42a'), '♦': C('#2a6ad8'), '♣': C('#1d6a34'), '♠': C('#16161e') };
const LINE = [2.6, 0.3, 0.35], LINE_DIM = C('#7a1a20'), JACK = [2.6, 1.8, 0.5];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function tri(b, a, c, d, n, col, mat) {
  const g = cross(sub(c, a), sub(d, a));
  if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0) [c, d] = [d, c];
  vtx(b, a, n, [0, 0], col, mat); vtx(b, c, n, [1, 0], col, mat); vtx(b, d, n, [1, 1], col, mat);
}
const quad = (b, a, c, d, e, n, col, mat) => { tri(b, a, c, d, n, col, mat); tri(b, a, d, e, n, col, mat); };
// a polygon that every point of can see its middle, as a fan from that middle
const fan = (b, W, cx, cy, z, pts, n, col, mat) => {
  const o = W(cx, cy, z);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    tri(b, o, W(cx + p[0], cy + p[1], z), W(cx + q[0], cy + q[1], z), n, col, mat);
  }
};
const ring = (r, k = 8, a0 = Math.PI / 8) => Array.from({ length: k }, (_, i) => [Math.cos(a0 + i / k * TAU) * r, Math.sin(a0 + i / k * TAU) * r]);

// One symbol, `r` its half-height, at (x, y) on a reel face at depth z. `sq` squashes it as it rolls over the top or
// bottom of the drum, which is what makes a flat strip read as a turning one.
function symbol(b, W, s, x, y, z, r, sq, n) {
  const col = INK[s] || INK['♣'], M = MAT.GLOSS, S = (p) => p.map(([a, c]) => [a * r, c * r * sq]);
  switch (s) {
    case '7': {
      const bar = S([[-0.75, 0.55], [0.75, 0.55], [0.75, 1], [-0.75, 1]]), leg = S([[0.3, 0.55], [0.75, 0.55], [-0.1, -1], [-0.55, -1]]);
      for (const p of [bar, leg]) quad(b, W(x + p[0][0], y + p[0][1], z), W(x + p[1][0], y + p[1][1], z), W(x + p[2][0], y + p[2][1], z), W(x + p[3][0], y + p[3][1], z), n, col, M);
      return;
    }
    case '$': fan(b, W, x, y, z, S(ring(1)), n, col, MAT.METAL); fan(b, W, x, y, z + 0.0008, S(ring(0.62)), n, C('#a87a18'), MAT.METAL); return;
    case '★': fan(b, W, x, y, z, S(Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + i / 10 * TAU, k = i % 2 ? 0.42 : 1; return [Math.cos(a) * k, Math.sin(a) * k]; })), n, col, M); return;
    case '♦': fan(b, W, x, y, z, S([[0, 1], [0.7, 0], [0, -1], [-0.7, 0]]), n, col, M); return;
    case '♣': case '♠': {
      if (s === '♣') for (const [ox, oy] of [[0, 0.45], [-0.45, -0.05], [0.45, -0.05]]) fan(b, W, x + ox * r, y + oy * r * sq, z, S(ring(0.42)), n, col, M);
      else { fan(b, W, x, y + 0.2 * r * sq, z, S([[0, 0.85], [0.75, -0.1], [0, -0.45], [-0.75, -0.1]]), n, col, M); for (const ox of [-0.38, 0.38]) fan(b, W, x + ox * r, y - 0.1 * r * sq, z, S(ring(0.38)), n, col, M); }
      const stem = S([[-0.12, -0.2], [0.12, -0.2], [0.3, -1], [-0.3, -1]]);
      quad(b, W(x + stem[0][0], y + stem[0][1], z), W(x + stem[1][0], y + stem[1][1], z), W(x + stem[2][0], y + stem[2][1], z), W(x + stem[3][0], y + stem[3][1], z), n, col, M);
      return;
    }
  }
}

// A cabinet's frame: x across, y up from its foot, z out of its front, as room-kit.js `frame` lays the cabinet.
function cabinetFrame(L, p) {
  const [fu, fv] = facing(p.turn), su = -fv, sv = fu, y0 = p.y0 || 0;
  const W = (x, y, z) => L.world(p.u + su * x + fu * z, p.v + sv * x + fv * z, y0 + y);
  const o = W(0, 0, 0), f = W(0, 0, 1), d = sub(f, o), k = Math.hypot(...d) || 1;
  return { W, n: d.map((c) => c / k), hw: p.w / 2, hd: p.d / 2 };
}

// per machine: which pull we last saw, and when it started on this clock
const seen = new Map();
const mod = (a, n) => ((a % n) + n) % n;
const easeOut = (x) => 1 - Math.pow(1 - x, 3);

// Into `b`: the reels of every slot machine in the room that has been pulled since the server came up. `t` is the
// frame's clock in seconds.
export function slotProps(b, L, pieces, t) {
  for (const p of L.placed || []) {
    if (p.form !== 'slots') continue;
    const st = pieces.find((q) => q.id === p.id)?.board?.slot;
    if (!st || !Array.isArray(st.reels)) continue;
    let m = seen.get(p.id);
    if (!m || m.spin !== st.spin) {
      // a pull we've only just heard of spins; one from before we came in has already stopped
      const fresh = Number.isFinite(st.at) ? Date.now() - st.at < FRESH_MS : true;
      m = { spin: st.spin, t0: fresh ? t : t - 60 };
      seen.set(p.id, m);
    }
    drawReels(b, L, p, st, t - m.t0);
  }
  return b;
}
// Whether anything's on a reel, so the props layer is posed while it is.
export const slotLive = (pieces) => pieces.some((q) => q.board?.slot);

function drawReels(b, L, p, st, age) {
  const { W, n, hw, hd } = cabinetFrame(L, p);
  const z = hd - REEL.z, rw = (p.w - REEL.inset * 2) / 3, H = REEL.y1 - REEL.y0, yc = (REEL.y0 + REEL.y1) / 2;
  // the pitch between symbols on the strip: one on the line and a sliver of each neighbour showing
  const pitch = H * 0.62, r = Math.min(rw * 0.3, H * 0.2);
  let allStopped = true;
  for (let i = 0; i < 3; i++) {
    const x0 = -hw + REEL.inset + i * rw, x1 = x0 + rw - REEL.gap, xc = (x0 + x1) / 2;
    const stopAt = STOP[i], k = Math.min(1, Math.max(0, age / stopAt)), stopped = k >= 1;
    if (!stopped) allStopped = false;
    // the face, a little paler while it blurs
    quad(b, W(x0, REEL.y0, z), W(x1, REEL.y0, z), W(x1, REEL.y1, z), W(x0, REEL.y1, z), n, stopped ? FACE : FACE_BLUR, MAT.EMISSIVE);
    // where the strip is: the landing symbol's index, plus the turns still to come, eased out to rest
    const land = STRIP.indexOf(st.reels[i]), at = (land < 0 ? 0 : land) + (1 - easeOut(k)) * LAPS * STRIP.length;
    // while it's moving fast the symbols are a smear: only draw them once it's slowing
    if (k > 0.55 || stopped) {
      const base = Math.floor(at);
      for (let j = base - 1; j <= base + 2; j++) {
        const dy = (j - at) * pitch;
        if (Math.abs(dy) > H / 2 - r * 0.3) continue;
        // the drum's curve: squashed toward its top and bottom
        const sq = Math.max(0.25, Math.cos((dy / (H / 2)) * (Math.PI / 2) * 0.9));
        // a symbol landed off the line on its neighbour slot uses the strip's neighbour; the line shows the result
        const s = stopped && j === land ? st.reels[i] : STRIP[mod(j, STRIP.length)];
        symbol(b, W, s, xc, yc - dy, z + 0.002, r, sq, n);
      }
    } else {
      // the blur: soft bands of the strip's colours running down the reel
      for (let j = 0; j < 4; j++) {
        const y = REEL.y0 + mod(age * 7 + j * 0.25, 1) * H;
        const hh = Math.min(0.012, REEL.y1 - y, y - REEL.y0);
        if (hh <= 0.002) continue;
        quad(b, W(x0 + 0.01, y - hh, z + 0.001), W(x1 - 0.01, y - hh, z + 0.001), W(x1 - 0.01, y + hh, z + 0.001), W(x0 + 0.01, y + hh, z + 0.001), n, INK[STRIP[(j * 3) % STRIP.length]], MAT.SATIN);
      }
    }
  }
  // the pay line: lit when the pull paid, the moment the last reel stops
  const won = allStopped && st.mult > 0, pulse = 0.65 + 0.35 * Math.sin(age * 9);
  const lz = z + 0.004, lh = 0.0055;
  quad(b, W(-hw + 0.06, yc - lh, lz), W(hw - 0.06, yc - lh, lz), W(hw - 0.06, yc + lh, lz), W(-hw + 0.06, yc + lh, lz), n, won ? LINE.map((c) => c * pulse) : LINE_DIM, won ? MAT.EMISSIVE : MAT.SATIN);
  // a jackpot lights the topper for a while after (room-stadium.js lays it at h − 0.27 .. h − 0.09)
  if (allStopped && st.jackpot && age < 12) {
    const tz = hd - 0.025, k2 = 0.5 + 0.5 * Math.sin(age * 12);
    quad(b, W(-hw + 0.05, p.h - 0.27, tz), W(hw - 0.05, p.h - 0.27, tz), W(hw - 0.05, p.h - 0.09, tz), W(-hw + 0.05, p.h - 0.09, tz), n, JACK.map((c) => c * (0.6 + 0.6 * k2)), MAT.EMISSIVE);
  }
}
