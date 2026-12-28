// ROOM · THE EMPTY RINK, OR PARK, PAST A ROOM'S OPENING WHILE THE REAL ONE LOADS (panels/room-rink.js).
//
// ⚠ AN OPENING IS NEVER BLACK. The arena is drawn once its programs have compiled (gl/arena.js warmArena), tens of
// seconds on a cold shader cache, and until then the Stands looked out on a blank canvas (2026-12-27). This paints the
// building with nobody in it from the same eye: the sheet and its lines, the boards, the glass, the nets and the rows
// of seats, as flat faces on a 2-D canvas, a few hundred a picture. It needs nothing loaded and nothing compiled. The
// real one replaces it on the first frame it can draw.
//
// Points are in the frame a room is placed in (room-rink-place.js): feet, z up; a rink's x along the sheet and y across
// it, a park's x toward first and y toward centre. No game is on it, so it says nothing about one.
import { RL, RW, RC, BOARD_H, GLASS_H, GOAL_X, BLUE_X, NET_HALF, NET_DEPTH, NET_H, MID_Y, DOT_FT } from './geo.js';

const NEAR = 0.6, TAU = Math.PI * 2;
export const STANDIN_W = 960;
const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });

// The sheet's outline 'd' feet out from the boards, as points with the way out at each, the long sides cut every 12 ft
// so each piece sorts by its own distance.
function outline(d) {
  const out = [], run = (x0, y0, x1, y1, nx, ny) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12); for (let i = 0; i < n; i++) out.push([x0 + (x1 - x0) * i / n + nx * d, y0 + (y1 - y0) * i / n + ny * d, nx, ny]); };
  const turn = (cx, cy, a0) => { for (let i = 0; i < 6; i++) { const a = a0 + (Math.PI / 2) * i / 6, c = Math.cos(a), s = Math.sin(a); out.push([cx + c * (RC + d), cy + s * (RC + d), c, s]); } };
  run(RC, 0, RL - RC, 0, 0, -1); turn(RL - RC, RC, -Math.PI / 2);
  run(RL, RC, RL, RW - RC, 1, 0); turn(RL - RC, RW - RC, 0);
  run(RL - RC, RW, RC, RW, 0, 1); turn(RC, RW - RC, Math.PI / 2);
  run(0, RW - RC, 0, RC, -1, 0); turn(RC, RC, Math.PI);
  return out;
}
// a wall or a bank of seats round the sheet: from 'd0' out and 'z0' up to 'd1' and 'z1'
function band(d0, z0, d1, z1, fill) {
  const a = outline(d0), b = outline(d1), out = [];
  for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; out.push({ p: [[a[i][0], a[i][1], z0], [a[j][0], a[j][1], z0], [b[j][0], b[j][1], z1], [b[i][0], b[i][1], z1]], fill: typeof fill === 'function' ? fill(i) : fill }); }
  return out;
}
const flat = (pts, z, fill) => ({ p: pts.map(([x, y]) => [x, y, z]), fill });
const strip = (x, w, fill) => { const e = Math.abs(x - RL / 2) > RL / 2 - RC ? RC - Math.sqrt(Math.max(0, RC * RC - (RC - Math.min(x, RL - x)) ** 2)) : 0; return flat([[x - w, e], [x + w, e], [x + w, RW - e], [x - w, RW - e]], 0, fill); };
const line = (pts, z, col, w) => ({ p: pts.map(([x, y]) => [x, y, z]), line: col, w });
const post = (x, y, z0, z1, col, w) => ({ p: [[x, y, z0], [x, y, z1]], line: col, w, open: true });

// 'floor' is painted in the order it's written; 'stand' farthest first, over it
let RINK = null, PARK = null;
function rink() {
  if (RINK) return RINK;
  const red = '#b9343c', blue = '#2f57b3', floor = [flat(outline(0), 0, '#d9e2e8')], stand = [];
  for (const x of BLUE_X) floor.push(strip(x, 0.5, blue));
  floor.push(strip(RL / 2, 0.5, red));
  for (const x of GOAL_X) floor.push(strip(x, 0.12, red));
  floor.push(line(arc(RL / 2, MID_Y, 15, 0, TAU, 28), 0, blue, 0.2));
  for (const [k, [x, y]] of Object.entries(DOT_FT)) {
    floor.push(flat(arc(x, y, 1, 0, TAU, 10), 0, k === 'C' ? blue : red));
    if (k.includes('Z')) floor.push(line(arc(x, y, 15, 0, TAU, 28), 0, red, 0.2));
  }
  for (const [x, s] of [[GOAL_X[0], 1], [GOAL_X[1], -1]]) {
    floor.push(flat(arc(x, MID_Y, 6, -Math.PI / 2 * s, Math.PI / 2 * s, 10), 0, '#9cc3dd'));
    const back = x - s * NET_DEPTH, L = MID_Y - NET_HALF, R = MID_Y + NET_HALF;
    stand.push({ p: [[back, L, 0], [back, R, 0], [x, R, NET_H], [x, L, NET_H]], fill: 'rgba(235,240,244,0.35)' });
    stand.push({ p: [[x, L, 0], [x, L, NET_H], [x, R, NET_H], [x, R, 0]], line: '#c4222b', w: 0.35, open: true });
  }
  for (let r = 0; r < 2; r++) {
    // the lower bowl and the upper: eight steps of seats each, their fronts darker, as the arena's rows lie (gl/arena-crowd.js)
    const d0 = r ? 58 : 4, z0 = r ? 47 : 4.2, n = r ? 7 : 8;
    for (let i = 0; i < n; i++) {
      const d = d0 + i * 6, z = z0 + i * 4.4;
      stand.push(...band(d, z - 4.4, d, z, r ? '#141a22' : '#161d26'), ...band(d, z, d + 6, z, (k) => (k % 4 === 0 ? '#2c3744' : r ? '#2a3a4c' : '#34475f')));
    }
  }
  stand.push(...band(100, 73, 100, 96, '#10151c'));
  stand.push(...band(0, 0, 0, 0.55, '#d9b032'), ...band(0, 0.55, 0, BOARD_H - 0.25, '#e6eaed'), ...band(0, BOARD_H - 0.25, 0, BOARD_H, '#9fa8b0'), ...band(0, BOARD_H, 0, GLASS_H, 'rgba(190,215,230,0.07)'));
  outline(0).forEach(([x, y], i) => { if (i % 2 === 0) stand.push(post(x, y, BOARD_H, GLASS_H, 'rgba(200,214,224,0.45)', 0.12)); });
  return (RINK = { floor, stand, sky: ['#0a0d12', '#121820'] });
}
function park() {
  if (PARK) return PARK;
  const dir = (a) => [Math.sin(a), Math.cos(a)], F = Math.PI / 4, N = 20, floor = [], stand = [];
  const fence = (d) => Array.from({ length: N + 1 }, (_, i) => { const a = -F + 2 * F * i / N, r = 328 + 72 * Math.cos(2 * a) + d, q = dir(a); return [q[0] * r, q[1] * r]; });
  // the way round the field, foul ground and all, 'd' feet past the wall: the fence, then down first, round the plate and up third
  const round = (d) => { const s = 46 + d, k = Math.SQRT1_2, far = 328; const f = fence(d), R = [far * k + s * k, far * k - s * k], L = [-R[0], R[1]]; return [...f, R, ...arc(0, 0, s, -F, -Math.PI + F, 8), L]; };
  floor.push(flat(round(0), 0, '#8a5b3c'), flat(round(-12), 0, '#3f7040'));
  floor.push(flat([...arc(0, 60.5, 95, 0.02, Math.PI - 0.02, 20), [0, -14]], 0, '#8a5b3c'));
  floor.push(flat([[0, 12], [55, 63.6], [0, 116], [-55, 63.6]], 0, '#467a46'), flat(arc(0, 0, 13, 0, TAU, 16), 0, '#8a5b3c'), flat(arc(0, 59.5, 9, 0, TAU, 14), 0, '#96684a'));
  for (const s of [1, -1]) { const e = 328 * Math.SQRT1_2; floor.push(flat([[0, 0], [s * e, e], [s * (e + 0.6), e - 0.6]], 0, '#e9ecea')); }
  for (const [x, y] of [[63.6, 63.6], [0, 127.3], [-63.6, 63.6], [0, 0]]) floor.push(flat([[x - 1, y], [x, y - 1], [x + 1, y], [x, y + 1]], 0.2, '#f4f5f2'));
  const ring = (d0, z0, d1, z1, fill) => { const a = round(d0), b = round(d1); for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; stand.push({ p: [[...a[i], z0], [...a[j], z0], [...b[j], z1], [...b[i], z1]], fill }); } };
  ring(0, 0, 0, 9, '#1f4a3a');
  for (let i = 0; i < 9; i++) { const d = i * 11 + (i > 4 ? 16 : 0), z = 9 + i * 7 + (i > 4 ? 14 : 0); ring(d, z - 7, d, z, '#1b232d'); ring(d, z, d + 11, z, i % 2 ? '#2a3a4c' : '#304257'); }
  return (PARK = { floor, stand, sky: ['#0d131b', '#26313d'] });
}

// what of a face (or an open line) is ahead of the eye, in the eye's axes: x right, y up, z ahead
function ahead(P, open) {
  const out = [], n = P.length;
  for (let i = 0; i < (open ? n - 1 : n); i++) {
    const a = P[i], b = P[(i + 1) % n], ia = a[2] > NEAR, ib = b[2] > NEAR;
    if (ia) out.push(a);
    if (ia !== ib) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]); }
  }
  if (open && n && P[n - 1][2] > NEAR) out.push(P[n - 1]);
  return out;
}

/** The empty building on a canvas of its own. `draw(sport, eye, f, tw, th)` paints it from `eye` looking along `f` (unit),
 *  level, with the lens's half width and height as tangents; true when the picture changed. */
export function createStandin(doc = globalThis.document) {
  const canvas = doc.createElement('canvas');
  canvas.width = STANDIN_W; canvas.height = STANDIN_W >> 1;
  const c = canvas.getContext('2d');
  let was = '';
  function draw(sport, eye, f, tw, th) {
    const H = Math.max(2, Math.min(STANDIN_W * 2, Math.round(STANDIN_W * th / tw)));
    const sig = [sport, H, ...eye.map((x) => x.toFixed(2)), ...f.map((x) => x.toFixed(4)), tw.toFixed(3)].join();
    if (!c || sig === was) return false;
    was = sig;
    if (canvas.height !== H) canvas.height = H;
    const W = canvas.width, S = sport === 'baseball' ? park() : rink(), l = Math.hypot(f[0], f[1]) || 1;
    const r = [f[1] / l, -f[0] / l, 0], u = [r[1] * f[2], -r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const see = (p) => { const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]; return [d[0] * r[0] + d[1] * r[1], d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * f[0] + d[1] * f[1] + d[2] * f[2]]; };
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, S.sky[0]); g.addColorStop(1, S.sky[1]);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.lineJoin = 'round';
    const paint = (q) => {
      const v = q.v || q.p.map(see), P = ahead(v, q.open);
      if (P.length < 2 || (!q.line && P.length < 3)) return;
      c.beginPath();
      for (let i = 0; i < P.length; i++) { const z = P[i][2], x = W / 2 * (1 + P[i][0] / z / tw), y = H / 2 * (1 - P[i][1] / z / th); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      if (!q.open) c.closePath();
      if (q.line) { let z = 0; for (const p of P) z += p[2]; c.strokeStyle = q.line; c.lineWidth = Math.max(0.6, q.w * W / 2 / tw / (z / P.length)); c.stroke(); return; }
      c.fillStyle = q.fill; c.fill();
      // (the hair between two faces that share an edge)
      if (q.fill[0] === '#') { c.strokeStyle = q.fill; c.lineWidth = 0.8; c.stroke(); }
    };
    for (const q of S.floor) paint(q);
    // ⚠ the stands you're standing in aren't drawn: a face behind the eye's own place, or within a few feet of it
    const list = [];
    for (const q of S.stand) {
      const v = q.p.map(see), m = [0, 1, 2].map((k) => v.reduce((s, p) => s + p[k], 0) / v.length), d = Math.hypot(...m);
      if (m[2] < -20 || d < 26 && q.p[0][2] !== 0 && !q.line) continue;
      list.push({ ...q, v, d });
    }
    list.sort((a, b) => b.d - a.d);
    for (const q of list) paint(q);
    return true;
  }
  return { canvas, draw };
}
