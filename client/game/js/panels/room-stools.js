// GETTING ON AND OFF A STOOL (docs/proposals/animation-blending.md step 7). A stool at a bar has the bar where a chair's
// sitter would stand, so nobody gets on it from in front: they stand beside it or behind it with their back to it, sit up
// onto it, and swivel round to the bar with a hand on its edge. Getting off is the same backwards.
//
// This says what a seat's stool is like (its ring, how far off the bar is) and where they stand; the pose and the turn are
// actor-stool.js's, and oneworld-people.js settleOf plays it off the clock. A stool turns under whoever's on it and is
// round, so nothing of the room's moves, and the server knows nothing about it.
import { facing, roomYaw } from '../../../shared/room-layout.js';
import { FT_M } from '../../../shared/world-scale.js';
import { RAIL_STOOL } from '../../../shared/club-stage.js';
import { SEAT } from './actor-seat.js';
import { STOOL } from './actor-stool.js';

// the stools there are, by the form of the piece the seat's on, and the ring each is drawn with (gl/room-mesh.js 'stool',
// gl/room-saloon.js stools, gl/room-club.js railStool, gl/room-tattoo.js artiststool): its top and its radius, metres
const RINGS = { stool: { y: 0.295, r: 0.14 }, stools: { y: 0.328, r: 0.17 }, roundstage: { y: 0.328, r: 0.16 }, artiststool: { y: 0.268, r: 0.17 } };
const SEAT_R = 0.21;                   // how big round one is
const BODY = 0.13, TOES = 0.3;         // how much room somebody stood by it takes past where they're stood, at their sides and ahead
const HAND_TOP = [0.8, 1.3];           // what a hand goes on: a top between these heights
const perMetre = (L) => (L.spec?.unit === 'ft' ? 1 / FT_M : 1);
const short = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// how far (u, v) is outside a piece, layout units (negative inside)
function offPiece(pc, u, v) {
  const [fu, fv] = facing(pc.turn || 0), du = u - pc.u, dv = v - pc.v;
  if (pc.form === 'roundstage') return Math.hypot(du, dv) - pc.w / 2;
  const x = Math.abs(-fv * du + fu * dv) - pc.w / 2, z = Math.abs(fu * du + fv * dv) - pc.d / 2;
  return x > 0 || z > 0 ? Math.hypot(Math.max(0, x), Math.max(0, z)) : Math.max(x, z);
}
const STOOLS = new WeakMap();   // seat -> what stoolOf works out, which only the room's furniture changes
// The stool seat `s` is on: { k, own, lift, ring, near, top, row }, or null when it isn't one. `near` is how far ahead of the
// middle of the seat the first thing is that knees would go into (2 at most), and `top` its height, when a hand goes on it;
// `row` is another one within arm's length of it
export function stoolOf(L, s) {
  if (!STOOL.on || !s?.dir || s.lie || !(s.lift > 0.1) || !L?.placed) return null;
  if (STOOLS.has(s)) return STOOLS.get(s);
  const own = L.placed.find((pc) => String(pc.id) === String(s.piece)), k = perMetre(L);
  let out = null;
  if (own && RINGS[own.form]) {
    let near = 2, top = null;
    for (const pc of L.placed) {
      if ((pc === own && own.form !== 'roundstage') || pc.arche === 'rug' || pc.arche === 'seat') continue;
      const y0 = (pc.y0 || 0) / k, y1 = y0 + pc.h / k;
      if (y0 > 0.8 || y1 < 0.45) continue;
      for (const x of [-0.18, 0, 0.18]) for (let z = 0.1; z < near; z += 0.01) if (offPiece(pc, s.u + (s.dir[0] * z - s.dir[1] * x) * k, s.v + (s.dir[1] * z + s.dir[0] * x) * k) <= 0) { near = z; top = y1 >= HAND_TOP[0] && y1 <= HAND_TOP[1] ? y1 : null; break; }
    }
    out = { k, own, lift: s.lift, ring: RINGS[own.form], near, top, row: L.seats.some((q) => q !== s && q.lift > 0.1 && Math.hypot(q.u - s.u, q.v - s.v) < 0.95 * k) };
  }
  STOOLS.set(s, out);
  return out;
}

// Where to get on and off seat `s` for somebody coming from `from` ([u, v]) or leaving for there, or null: it isn't a
// stool, or there's nowhere to stand. `people`: where everybody else is. { S, by: [u, v], yaw: the way they face stood
// there, their back to it, d: the turn from that to the way the seat faces (radians, positive to their left), hand, at }
export function stoolPlan(L, s, from = null, people = []) {
  const S = SEAT.on ? stoolOf(L, s) : null;
  if (!S) return null;
  const { k } = S, n = [-s.dir[1], s.dir[0]], B = L.bounds, seatYaw = roomYaw(L, s.dir[0], s.dir[1]);
  let best = null, score = Infinity;
  for (const deg of [0, 70, 90, 110, 130, 150, 180]) for (const sg of deg % 180 ? [1, -1] : [1]) {
    const a = deg * Math.PI / 180, c = Math.cos(a), t = Math.sin(a) * sg, dir = [s.dir[0] * c + n[0] * t, s.dir[1] * c + n[1] * t], at = (z) => [s.u + dir[0] * z * k, s.v + dir[1] * z * k], by = at(STOOL.z), toe = at(STOOL.z + TOES);
    // (its bounds are a walker's, which stands further off a wall than somebody getting off a stool)
    if (B && (by[0] < B[0] - 0.05 * k || by[0] > B[1] + 0.05 * k || by[1] < B[2] - 0.05 * k || by[1] > B[3] + 0.05 * k)) continue;
    if (L.placed.some((pc) => (pc !== S.own || pc.form === 'roundstage') && pc.arche !== 'rug' && (pc.y0 || 0) < 1.2 * k && pc.h > 0.3 * k && (offPiece(pc, ...by) < BODY * k || (pc.h > 0.5 * k && offPiece(pc, ...toe) < 0)))) continue;
    // (the next stool along the same piece)
    if (L.seats.some((q) => q !== s && q.piece === s.piece && Math.hypot(q.u - by[0], q.v - by[1]) < (SEAT_R + BODY) * k)) continue;
    let cost = 0.35 * a + (from ? Math.hypot(by[0] - from[0], by[1] - from[1]) / k : 0);
    for (const p of people) if (Math.hypot(p[0] - by[0], p[1] - by[1]) < 0.5 * k) cost += 3;
    if (cost < score) { score = cost; best = { by, dir, x: t }; }
  }
  if (!best) return null;
  const yaw = roomYaw(L, best.dir[0], best.dir[1]);
  let d = short(seatYaw - yaw);
  if (Math.abs(d) < 0.02) d = 0;
  // the hand nearer the bar goes on its edge, a little to the side they get on from
  const x = 0.14 * best.x * k, z = (S.near + 0.04) * k, u = s.u + s.dir[0] * z + n[0] * x, v = s.v + s.dir[1] * z + n[1] * x;
  return { s, S, by: best.by, yaw, seatYaw, d, hand: d > 0 ? 'L' : 'R', hold: d && S.top && S.near < 0.7 ? L.world(u, v, S.top * k + (L.baseAt?.(u, v) || 0)) : null };
}
