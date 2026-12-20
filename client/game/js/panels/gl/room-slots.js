// A SLOT MACHINE, WORKING. What plugins/slots says a machine last landed on (`room.boards`, sent on the machine's piece
// as `board.slot` and as `room_board` on every pull), played out on the cabinet gl/room-casino.js builds: the lever
// pulled down and let go, three reels that blur, slow and stop one after another on the server's result, the pay line
// lighting when it paid, the meter showing the bet and the win, coins dropping into the tray, and the bulbs round the
// glass chasing, faster and all together on a win. With nobody playing, the bulbs chase slowly to draw you over.
//
// ⚠ IT DECIDES NOTHING. The reels were rolled and the credits moved before the board was sent; this only spins to
// them. A room opened long after a pull shows the reels stopped where they landed. Posed every frame into the
// room's props layer beside gl/room-poker.js; nothing here is in the room's own mesh.
//
// The cabinet's numbers are room-casino.js's SLOT, so the window, the meter, the tray and the lever's boss line up.

import { vtx, lin, MAT } from './ballpark-mesh.js';
import { facing } from '../../../../shared/room-layout.js';
import { legend, legendWidth } from '../../../../shared/legend-font.js';
import { SLOT } from './room-casino.js';

const TAU = Math.PI * 2;
const REEL = SLOT.reel;
// when each reel stops after the pull, in seconds, and how many turns it makes before it does
export const STOP = [0.9, 1.35, 1.8];
const LAPS = 3;
// a pull this old when the room first hears of it has already stopped
const FRESH_MS = 2500;
// the lever: how long it takes to go down, how long it's held, how long it takes to come back up (s), and how far it
// swings toward you (radians from upright)
const LEVER = { down: 0.22, hold: 0.08, up: 0.5, swing: 1.75, len: 0.5 };
// the strip each reel carries, in order, so a stop lands its symbol on the line with its neighbours above and below
const STRIP = ['7', '♣', '★', '♠', '$', '♦', '♣', '★', '♠', '♦'];

const C = (h) => lin(h);
const FACE = C('#fbf4e4'), FACE_BLUR = C('#e8dcc4');
const INK = { '7': C('#d8202a'), '$': C('#d8a830'), '★': C('#e8b42a'), '♦': C('#2a6ad8'), '♣': C('#1d6a34'), '♠': C('#16161e') };
const LINE = [2.6, 0.3, 0.35], LINE_DIM = C('#7a1a20');
const BULB_ON = [2.4, 2.0, 1.3], BULB_OFF = C('#4a3a24'), GOLD = C('#c9a14a'), CHROME = C('#d8dde2'), BALL = C('#b0101c');
const LED = [2.4, 1.2, 0.25], LED_WIN = [0.6, 2.4, 0.9];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((c) => c / l); };
function tri(b, a, c, d, n, col, mat) {
  const g = cross(sub(c, a), sub(d, a));
  if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0) [c, d] = [d, c];
  vtx(b, a, n, [0, 0], col, mat); vtx(b, c, n, [1, 0], col, mat); vtx(b, d, n, [1, 1], col, mat);
}
const quad = (b, a, c, d, e, n, col, mat) => { tri(b, a, c, d, n, col, mat); tri(b, a, d, e, n, col, mat); };
// a quad whose normal is worked out from its corners and turned away from `o`, for a part that isn't on the front
function quadOut(b, a, c, d, e, o, col, mat) {
  let n = norm(cross(sub(c, a), sub(e, a)));
  const m = [(a[0] + d[0]) / 2 - o[0], (a[1] + d[1]) / 2 - o[1], (a[2] + d[2]) / 2 - o[2]];
  if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) n = n.map((x) => -x);
  quad(b, a, c, d, e, n, col, mat);
}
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
// Lettering on the cabinet's front at depth z, centred at x as seen from in front, `h` tall
function letters(b, W, n, text, x, y, z, h, col) {
  legend({ plate: (ps) => { const q = ps.map(([a, c]) => W(x - a, c, z)); for (let i = 1; i + 1 < q.length; i++) tri(b, q[0], q[i], q[i + 1], n, col, MAT.EMISSIVE); } }, String(text).toUpperCase(), 0, y, h, col, 1);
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
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

// What happened on this frame worth a sound: { pull, stop: [reel index], win: mult, jackpot } per machine id, for the
// caller to play. Reset on every slotProps.
export const slotBeats = [];

// Into `b`: every slot machine in the room, working. `t` is the frame's clock in seconds.
export function slotProps(b, L, pieces, t) {
  slotBeats.length = 0;
  for (const p of L.placed || []) {
    if (p.form !== 'slots') continue;
    const st = pieces.find((q) => q.id === p.id)?.board?.slot || null;
    let m = seen.get(p.id), age = Infinity;
    if (st && Array.isArray(st.reels)) {
      if (!m || m.spin !== st.spin) {
        // a pull we've only just heard of plays out; one from before we came in has already happened
        const fresh = Number.isFinite(st.at) ? Date.now() - st.at < FRESH_MS : true;
        m = { spin: st.spin, t0: fresh ? t : t - 60, last: -1 };
        seen.set(p.id, m);
      }
      age = t - m.t0;
      // the beats crossed since the last frame
      const was = m.last, beats = {};
      if (was < 0 && age < 0.5) beats.pull = true;
      STOP.forEach((s, i) => { if (was < s && age >= s && age < s + 0.5) (beats.stop ||= []).push(i); });
      const end = STOP[2] + 0.1;
      if (was < end && age >= end && age < end + 0.5 && st.mult > 0) { beats.win = st.mult; beats.jackpot = !!st.jackpot; }
      if (Object.keys(beats).length) slotBeats.push({ id: p.id, ...beats });
      m.last = age;
    }
    drawMachine(b, L, p, st, age, t);
  }
  return b;
}
// Whether the room has a slot machine, so the props layer is posed while it does: the bulbs chase whether or not
// anybody's playing.
export const slotLive = (L) => (L?.placed || []).some((p) => p.form === 'slots');

function drawMachine(b, L, p, st, age, t) {
  const F = cabinetFrame(L, p);
  const done = st && age >= STOP[2], won = !!(done && st.mult > 0), jack = !!(done && st.jackpot && age < 14);
  lever(b, F, p, age);
  bulbs(b, F, p, t, won && age < 8 ? (jack ? 2 : 1) : 0, hash(p.id));
  if (st && Array.isArray(st.reels)) {
    reels(b, F, p, st, age);
    meter(b, F, p, st, age, done);
    if (won) coins(b, F, p, st, age - STOP[2]);
  }
}

// THE LEVER: a chrome arm off the boss on the right (-x in the piece's frame), a red ball on its end, swung down toward you on a pull and let back
function lever(b, F, p, age) {
  const { W, hw, hd } = F, Lv = SLOT.lever;
  let k = 0;
  if (age < LEVER.down) k = easeOut(age / LEVER.down);
  else if (age < LEVER.down + LEVER.hold) k = 1;
  else if (age < LEVER.down + LEVER.hold + LEVER.up) { const u = (age - LEVER.down - LEVER.hold) / LEVER.up; k = 1 - u * u * (3 - 2 * u); }
  const a = k * LEVER.swing, x = -(hw + Lv.x + 0.035), y0 = Lv.y, z0 = hd - Lv.z;
  const tip = [y0 + Math.cos(a) * LEVER.len, z0 + Math.sin(a) * LEVER.len];
  // the arm, a square rod from the boss to the ball
  const r = 0.012, dy = tip[0] - y0, dz = tip[1] - z0, l = Math.hypot(dy, dz) || 1, py = -dz / l * r, pz = dy / l * r;
  const P = (s, e, ox, oy, oz) => W(x + ox, (s ? tip[0] : y0) + oy, (s ? tip[1] : z0) + oz);
  const o = W(x, (y0 + tip[0]) / 2, (z0 + tip[1]) / 2);
  for (const [o1, o2] of [[[r, py, pz], [-r, py, pz]], [[-r, py, pz], [-r, -py, -pz]], [[-r, -py, -pz], [r, -py, -pz]], [[r, -py, -pz], [r, py, pz]]]) {
    quadOut(b, P(0, 0, ...o1), P(0, 0, ...o2), P(1, 0, ...o2), P(1, 0, ...o1), o, CHROME, MAT.METAL);
  }
  // the ball: rings of a low sphere
  const c = W(x, tip[0] + Math.cos(a) * 0.04, tip[1] + Math.sin(a) * 0.04), R = 0.045, nLat = 5, nLon = 8;
  const pt = (i, j) => { const th = Math.PI * i / nLat - Math.PI / 2, ph = TAU * j / nLon; const lc = W(x + Math.cos(th) * Math.cos(ph) * R, tip[0] + Math.cos(a) * 0.04 + Math.sin(th) * R, tip[1] + Math.sin(a) * 0.04 + Math.cos(th) * Math.sin(ph) * R); return lc; };
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) quadOut(b, pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j), c, BALL, MAT.GLOSS);
}

// THE BULBS: a row along the brass band over the glass and down both sides of it. Idle they chase slowly, one in three
// dark; on a win they chase fast; on a jackpot they all flash together.
function bulbs(b, F, p, t, mode, seed) {
  const { W, n, hw, hd } = F, top = SLOT.topper, g0 = REEL.y1 + 0.08, z = hd - 0.012, s = 0.012;
  const spots = [];
  const across = 9;
  for (let i = 0; i < across; i++) spots.push([-hw + 0.06 + i * (2 * hw - 0.12) / (across - 1), top - 0.03]);
  for (const sd of [1, -1]) for (let i = 0; i < 5; i++) spots.push([sd * (hw - 0.034), top - 0.1 - i * (top - 0.1 - g0) / 4.5]);
  const speed = mode ? 14 : 3, phase = Math.floor(t * speed + (seed % 97) / 10);
  spots.forEach(([x, y], i) => {
    const on = mode === 2 ? Math.floor(t * 6) % 2 === 0 : (i + phase) % 3 !== 0;
    quad(b, W(x - s, y - s, z), W(x + s, y - s, z), W(x + s, y + s, z), W(x - s, y + s, z), n, on ? BULB_ON : BULB_OFF, on ? MAT.EMISSIVE : MAT.GLOSS);
  });
}

function reels(b, F, p, st, age) {
  const { W, n, hw, hd } = F;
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
}

// THE METER: the bet while the reels turn, then what it paid, in amber (green for a win)
function meter(b, F, p, st, age, done) {
  const { W, n, hw, hd } = F, M = SLOT.meter, z = hd - 0.018, y = (M.y0 + M.y1) / 2, h = (M.y1 - M.y0) * 0.55;
  const bet = Number(st.bet) || 0, win = Number(st.win) || 0;
  const text = !done ? (bet ? `Bet ${bet}` : 'Good luck') : win ? `Win ${win}` : bet ? `Bet ${bet}` : 'Play again';
  const flash = done && win && Math.floor(age * 4) % 2 === 0;
  const col = done && win ? LED_WIN.map((c) => c * (flash ? 1 : 0.7)) : LED;
  const w = 2 * hw - 0.16, hh = Math.min(h, w * h / Math.max(1e-3, legendWidth(text.toUpperCase(), h)));
  letters(b, W, n, text, 0, y, z, hh, col);
}

// THE COINS: on a win they drop out of the chute one after another and lie in the tray till the next pull
function coins(b, F, p, st, since) {
  if (since < 0.1) return;
  const { W, hw, hd } = F, T = SLOT.tray, N = Math.min(36, 4 + Math.round(Math.sqrt(st.mult) * 4));
  const up = W(0, 1, 0), o = W(0, 0, 0), nUp = norm(sub(up, o));
  const seed = hash(`${p.id}:${st.spin}`);
  for (let i = 0; i < N; i++) {
    const t0 = 0.1 + i * 0.07, k = (since - t0) / 0.28;
    if (k < 0) break;
    const r1 = ((seed >>> (i % 24)) & 255) / 255, r2 = (hash(`${seed}:${i}`) & 1023) / 1023;
    const rx = (r1 - 0.5) * 2 * (T.hw - 0.03), rz = hd + T.z0 + 0.02 + r2 * (T.z1 - T.z0 - 0.04), ry = T.y + 0.004 + Math.min(4, Math.floor(i / 9)) * 0.004;
    let x = rx, y = ry, z = rz;
    if (k < 1) {
      // out of the chute and down into the tray
      const sx = (r1 - 0.5) * 0.12, sy = T.chute, sz = hd + 0.005;
      x = sx + (rx - sx) * k; z = sz + (rz - sz) * k; y = sy + (ry - sy) * k - Math.sin(k * Math.PI) * -0.03;
    }
    const pts = ring(0.016, 8, r1 * TAU);
    const c = W(x, y, z);
    for (let j = 0; j < pts.length; j++) {
      const a = pts[j], q = pts[(j + 1) % pts.length];
      tri(b, c, W(x + a[0], y, z + a[1]), W(x + q[0], y, z + q[1]), nUp, GOLD.map((v) => v * 1.25), MAT.METAL);
    }
  }
}
