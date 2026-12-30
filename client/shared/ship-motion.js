// HOW A 55 M SHIP MOVES (docs/proposals/echelon-superyacht.md): one set of sums, in metres, kilograms and seconds.
//
// The server runs her and sends her state (a KNOT) when an order changes and every few seconds after that. Every page
// runs the same steps from the last knot, so the hull, her rooms, the pad and the wake are all in one place with
// nothing sent in between. A helm sends ORDERS and never a position. Pure: no DOM, no clock, no randomness.
//
// THE SHIP. Fitted to the Amels 180, the nearest real yacht to her: 55 m (49.85 on the waterline), 740 tonnes loaded,
// 3.38 m draught, two 1,050 kW engines, 13 knots cruising and 15.5 flat out. scripts/shapes/ship-motion.mjs runs her
// trials and holds them to IMO MSC.137(76). Change a number here and run it.
//
//   SURGE   two shafts, each the square of its speed less what her own way takes off it, against a drag that climbs
//           faster than the square near hull speed.
//   YAW     the rudders in the water going past them (her way and the screws' wash, so they bite from a standstill),
//           the two shafts against each other, and the bow thruster, which stops working as she gathers way.
//   SWAY    she doesn't go where she points. In a turn she slides outwards, turning about a point well forward, and
//           that slide is what takes the speed off her. Wind pushes her sideways, most when she's stopped.
//
// Positions are world tiles (x east, y south), of her hull table's origin (yacht-hull.js), which is 5.4 m aft of the
// middle of her. Headings are compass degrees, 0 north. `v` is to starboard and `r` clockwise.
import { TILE_M, KT_MS } from './world-scale.js';
import { M_OX, M_OY, YACHT_BOW, YACHT_LEN, yachtHullAt } from './yacht-hull.js';

const RAD = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const toward = (x, to, by) => (x < to ? Math.min(to, x + by) : Math.max(to, x - by));
// the shortest way round from one bearing to another, -180..180
export const turnTo = (from, to) => ((to - from) % 360 + 540) % 360 - 180;
export const bearingOf = (dx, dy) => (Math.atan2(dx, -dy) / RAD + 360) % 360;

export const SHIP = Object.freeze({
  L: 49.85, loa: YACHT_LEN * M_OY, mass: 740e3, draught: 3.38,
  max: 15.5 * KT_MS, cruise: 13 * KT_MS,
  mid: -(YACHT_BOW + YACHT_LEN / 2) * M_OY,   // the middle of her, metres forward of the origin
  // surge: both shafts' pull with her held still (N: momentum theory on two 1.9 m screws at 1 MW each, at 60%), how
  // much of it her own way takes off, and how weak astern is. The drag at 15.5 knots is what 2.1 MW pushes at 55%
  bollard: 220e3, advance: 0.341, astern: 0.55,
  drag: 1427, hump: 0.6, dragAstern: 2,       // N per (m/s)^2, the extra near hull speed, and going transom first
  rudderDrag: 2600,                           // N per (m/s)^2 with the rudders square on: 4 m^2 of them
  addU: 1.05, addV: 1.9, izz: 2.0e8,          // the water she carries along with her; yaw inertia, kg m^2
  shaftRate: 0.06, rudderRate: 3.5,          // the diesels take about 17 s to come up to full load
  rudderMax: 35,
  shaftArm: 2.2,                              // each shaft off the centreline
  // yaw: the rudders' turn, and the hull's hold on it (linear in her way, then the square of the swing)
  yawK: 1.95, yawT: 0.75, yawSq: 1.7, wash: 5e-5,
  pivot: 0.35, slip: 0.04, crossflow: 0.061,  // how far forward she turns about (of L), and what stops her sliding
  thrust: 22e3, thrustArm: 20, thrustFades: 4 * KT_MS,
  windSide: 270, windEnd: 36, windArm: 2.0,   // drag areas (m^2) and how far forward the wind takes hold
  // coming to rest exactly on a spot, on thrusters and shafts together, as a yacht with a joystick does
  hold: { surge: 1.3, sway: 0.45, swing: 1.6, gain: 0.09, accel: 0.07, swingAccel: 0.35 },
});

export const STEP_MS = 100, STEP_S = STEP_MS / 1000;

export const newShip = ({ x = 0, y = 0, hdg = 0 } = {}) => ({ x, y, hdg, u: 0, v: 0, r: 0, port: 0, stbd: 0, rud: 0, leg: 1, spin: 0, held: 0 });
// Orders: `port` and `stbd` are the telegraphs (-1..1), `rud` the wheel in degrees, `thr` the thruster (-1..1).
// With `hdg` she comes round to it and holds it at `kn` knots.
// With `course` ([[x, y], ...], where she started first) she steers herself along it at `kn` knots and comes to rest on
// `end` ({ x, y, hdg }). With only `end` she shuffles on to it.
// `out` is what she has to do without (client/shared/ship-plant.js): { port: 1 } an engine that won't turn whatever its
// lever says, `thr` how much of the bow thruster is left. It's in her orders so that every page knows it as the server does.
export const newOrders = () => ({ port: 0, stbd: 0, rud: 0, thr: 0 });

const shaftPull = (n, u) => {
  const S = SHIP, f = n * Math.abs(n) - S.advance * Math.abs(n) * (u / S.max);
  return (S.bollard / 2) * (n >= 0 ? Math.max(f, -0.25) : f * S.astern);
};
const hullDrag = (u) => { const q = u / SHIP.max; return SHIP.drag * u * Math.abs(u) * (1 + SHIP.hump * q * q * q * q) * (u < 0 ? SHIP.dragAstern : 1); };
// the lever that holds a speed: shaftPull and hullDrag solved for n
export function leverFor(ms) {
  const S = SHIP, u = clamp(ms, 0, S.max), k = S.advance * u / S.max;
  return clamp((k + Math.sqrt(k * k + 4 * hullDrag(u) / S.bollard)) / 2, 0, 1);
}

// ── the autopilot: which way and how fast, from where she is ──
// She steers at a point on her course a little ahead of her, and eases off for a bend and for the end.
const AHEAD_L = 0.75, AHEAD_S = 9, BEND_L = 3, WHEEL_L = 1.35, BITE_L = 0.35;   // lengths, plus the seconds she covers at the speed she is doing
// Or she's told a heading, and holds it. ⚠ BY THE COMPASS, NOT DOWN A LINE: she slides a hundred metres to the side in coming
// round, and steering for a line drawn from where the wheel went over took her well past the heading to get back onto it.
// Slow, the bow thruster does what the rudders can't yet.
function holdHeading(s, o) {
  const err = turnTo(s.hdg, o.hdg), rate = s.r / RAD, ms = (Math.abs(err) > 40 ? Math.min(o.kn || 10, 6) : o.kn || 10) * KT_MS;
  if (Math.abs(err) > (s.spin ? 12 : 35) && s.u < 2.2) return pivot(s, err, Infinity);
  s.spin = 0;
  const n = clamp(leverFor(ms) + (ms - s.u) * 0.55, -0.7, 1), slow = clamp(1 - s.u / 3.5, 0, 1);
  return { port: n, stbd: n, rud: clamp(err * 1.8 - rate * 16, -SHIP.rudderMax, SHIP.rudderMax), thr: slow * clamp((err - rate * 9) / 20, -1, 1), togo: Infinity };
}
// Pointed well off it and slow: turn her where she is, on the screws and the thruster, and only then go
function pivot(s, err, togo) {
  s.spin = 1;
  const w = clamp((err - s.r / RAD * 9) / 25, -1, 1), back = clamp(s.u * 0.35, -0.3, 0.3);
  return { port: 0.5 * w - back, stbd: -0.62 * w - back, rud: 0, thr: w, togo };
}
function autopilot(s, o) {
  if (o.hdg != null) return holdHeading(s, o);
  const P = o.course, at = (i) => P[Math.min(i, P.length - 1)];
  let i = clamp(s.leg, 1, P.length - 1);
  const mx = s.x + Math.sin(s.hdg * RAD) * SHIP.mid / TILE_M, my = s.y - Math.cos(s.hdg * RAD) * SHIP.mid / TILE_M;
  const along = (k) => { const a = at(k - 1), b = at(k), dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy || 1e-9; return [((mx - a[0]) * dx + (my - a[1]) * dy) / q, Math.sqrt(q), a, dx, dy]; };
  let [f, len, a, dx, dy] = along(i);
  while (i < P.length - 1 && f >= 1) { i++; [f, len, a, dx, dy] = along(i); }
  s.leg = i;
  // the point ahead of her, carried on round the bends
  let left = (AHEAD_L * SHIP.loa + AHEAD_S * Math.max(0, s.u)) / TILE_M + clamp(f, 0, 1) * len, k = i;
  // Wheel over: a bend takes her own radius times the tangent of half of it, and the length she runs on before she bites
  if (i < P.length - 1) {
    const q = along(i + 1), half = Math.min(100, Math.abs(turnTo(bearingOf(dx, dy), bearingOf(q[3], q[4])))) / 2 * RAD;
    const over = (WHEEL_L * Math.tan(half) + BITE_L * Math.min(1, half * 2)) * SHIP.L / TILE_M;
    if ((1 - f) * len < over) left = Math.max(left, len + over * 0.9);
  }
  let [, l2, a2, dx2, dy2] = [f, len, a, dx, dy];
  while (left > l2 && k < P.length - 1) { left -= l2; k++; [, l2, a2, dx2, dy2] = along(k); }
  const g = left / l2;                         // past the last point it runs on in line
  const want = bearingOf(a2[0] + dx2 * g - mx, a2[1] + dy2 * g - my), err = turnTo(s.hdg, want);
  // how far to the end, and to the next bend worth slowing for
  let togo = Math.max(0, 1 - f) * len, kn = o.kn || 10;
  const brg = bearingOf(dx, dy);
  for (let j = i + 1, d = togo; j < P.length; j++) {
    const q = along(j), bend = Math.abs(turnTo(brg, bearingOf(q[3], q[4])));
    if (bend > 25 && d * TILE_M < BEND_L * SHIP.loa) kn = Math.min(kn, bend > 70 ? 6 : 8.5);
    togo += q[1]; d += q[1];
  }
  if (Math.abs(err) > 40) kn = Math.min(kn, 6);
  const m = Math.max(0, togo * TILE_M - 0.7 * SHIP.loa);
  const ms = Math.min(kn * KT_MS, 1.2 + Math.sqrt(2 * 0.05 * m));
  if (Math.abs(err) > (s.spin ? 12 : 35) && s.u < 2.2) return pivot(s, err, togo * TILE_M);
  s.spin = 0;
  const n = clamp(leverFor(ms) + (ms - s.u) * 0.55, -0.7, 1);
  return { port: n, stbd: n, rud: clamp(err * 1.1 - s.r / RAD * 9, -SHIP.rudderMax, SHIP.rudderMax), thr: 0, togo: togo * TILE_M };
}

// ── on to a spot and still ──
// How fast to close a gap: in proportion to it a long way off, and near the end at a creeping pace with the brakes on in
// time. (In proportion all the way, the last metre took her half a minute, and her ladder waits for it.)
const closing = (e, gain, cap, creep, brake) => Math.sign(e) * Math.min(cap, Math.max(Math.abs(e) * gain, Math.min(creep, Math.sqrt(2 * brake * Math.abs(e)))));
const COAST = 4;                             // an engine that's cut out runs down this much quicker than one that's rung down
function holdStep(s, end, dt, out) {
  const H = SHIP.hold, c = Math.cos(s.hdg * RAD), k = Math.sin(s.hdg * RAD);
  // measured at the middle of her, so she turns on the spot about that and not about her origin, which is well aft
  const eh = turnTo(s.hdg, end.hdg), a = end.hdg * RAD;
  const ex = (end.x - s.x) * TILE_M + SHIP.mid * (Math.sin(a) - k), ey = (end.y - s.y) * TILE_M - SHIP.mid * (Math.cos(a) - c);
  // A long swing first, then the last of the distance, so she never crabs in with her stern at the quay
  const ease = clamp(1.2 - Math.abs(eh) / 40, 0.12, 1);
  const wantU = closing(ex * k - ey * c, H.gain, H.surge, 0.2, 0.025) * ease, wantV = closing(ex * c + ey * k, H.gain, H.sway, 0.2, 0.025) * ease;
  const wantR = closing(eh, H.gain, H.swing, 0.4, 0.1) * RAD;
  s.r = toward(s.r, wantR, H.swingAccel * RAD * dt);
  s.u = toward(s.u, wantU, H.accel * (Math.abs(s.u) > 1.5 ? 2.5 : 1) * dt);
  s.v = toward(s.v, wantV, H.accel * dt);
  const busy = clamp((wantU - s.u) * 0.6 + wantU * 0.25, -0.4, 0.4), tw = clamp(wantR / RAD * 0.15, -0.25, 0.25);
  s.port = toward(s.port, out?.port ? 0 : busy + tw, SHIP.shaftRate * (out?.port ? COAST : 1) * dt); s.stbd = toward(s.stbd, out?.stbd ? 0 : busy - tw, SHIP.shaftRate * (out?.stbd ? COAST : 1) * dt);
  s.rud = toward(s.rud, 0, SHIP.rudderRate * dt);
  if (Math.hypot(ex, ey) < 0.06 && Math.abs(eh) < 0.08 && Math.abs(s.u) < 0.02 && Math.abs(s.r) < 0.002) {
    s.x = end.x; s.y = end.y; s.hdg = (end.hdg % 360 + 360) % 360;
    s.u = s.v = s.r = s.port = s.stbd = s.rud = 0; s.held = 2;
  }
}

// Where her origin is with her middle at (mx, my) on a heading, all in tiles: for turning her on the spot
export const poseAbout = (mx, my, hdg) => ({ x: mx - Math.sin(hdg * RAD) * SHIP.mid / TILE_M, y: my + Math.cos(hdg * RAD) * SHIP.mid / TILE_M, hdg: (hdg % 360 + 360) % 360 });
export const middleOf = (s) => [s.x + Math.sin(s.hdg * RAD) * SHIP.mid / TILE_M, s.y - Math.cos(s.hdg * RAD) * SHIP.mid / TILE_M];

// One step of STEP_S. `wind` is { ms, from } in metres a second and degrees, or null for none.
export function stepShip(s, o, wind = null, dt = STEP_S) {
  const S = SHIP, X = o.out;
  if (s.held === 2) return s;
  let q = o;
  if ((o.hdg != null || (o.course && o.course.length > 1)) && !s.held) {
    q = autopilot(s, o);
    if (o.end && q.togo < 1.1 * S.loa && s.u < 2.2) s.held = 1;
  }
  if (o.end && (s.held === 1 || !(o.course && o.course.length > 1))) { s.held = 1; holdStep(s, o.end, dt, X); if (s.held === 2) return s; } else {
    s.port = toward(s.port, X?.port ? 0 : clamp(q.port || 0, -1, 1), S.shaftRate * (X?.port ? COAST : 1) * dt);
    s.stbd = toward(s.stbd, X?.stbd ? 0 : clamp(q.stbd || 0, -1, 1), S.shaftRate * (X?.stbd ? COAST : 1) * dt);
    s.rud = toward(s.rud, clamp(q.rud || 0, -S.rudderMax, S.rudderMax), S.rudderRate * dt);
    const pp = shaftPull(s.port, s.u), ps = shaftPull(s.stbd, s.u), h = s.hdg * RAD;
    let fx = pp + ps - hullDrag(s.u) - S.rudderDrag * Math.sin(s.rud * RAD) ** 2 * s.u * Math.abs(s.u), fy = 0, n = (pp - ps) * S.shaftArm;
    const th = clamp(q.thr || 0, -1, 1) * (X?.thr ?? 1) * S.thrust / (1 + (s.u / S.thrustFades) ** 4);
    fy += th; n += th * S.thrustArm;
    if (wind && wind.ms > 0) {
      const wx = -Math.sin(wind.from * RAD) * wind.ms, wy = Math.cos(wind.from * RAD) * wind.ms;     // blowing toward, tiles' axes
      const au = wx * Math.sin(h) - wy * Math.cos(h) - s.u, av = wx * Math.cos(h) + wy * Math.sin(h) - s.v, a = 0.6125 * Math.hypot(au, av);
      fx += a * au * S.windEnd; fy += a * av * S.windSide; n += a * av * S.windSide * S.windArm;
    }
    // the rudders: the water she moves through and what the screws throw at them, which only counts going ahead
    const flow = s.u * Math.abs(s.u) + S.wash * (Math.max(0, pp) + Math.max(0, ps));
    const turn = S.yawK / (S.yawT * S.L * S.L) * s.rud * RAD * flow;
    const slideTo = -S.pivot * S.L * s.r * (s.u / (Math.abs(s.u) + 0.5));
    const du = fx / (S.mass * S.addU) + s.v * s.r;
    const dv = -S.slip * Math.abs(s.u) * (s.v - slideTo) - S.crossflow * s.v * Math.abs(s.v) + fy / (S.mass * S.addV);
    const dr = turn - Math.abs(s.u) / (S.yawT * S.L) * s.r - S.yawSq * s.r * Math.abs(s.r) + n / S.izz;
    s.u += du * dt; s.v += dv * dt; s.r += dr * dt;
  }
  const h = (s.hdg + s.r / RAD * dt / 2) * RAD, vo = s.v - s.r * S.mid;    // the origin's own sway
  s.x += (s.u * Math.sin(h) + vo * Math.cos(h)) * dt / TILE_M;
  s.y += (-s.u * Math.cos(h) + vo * Math.sin(h)) * dt / TILE_M;
  s.hdg = ((s.hdg + s.r / RAD * dt) % 360 + 360) % 360;
  return s;
}

// ── knots: what goes over the wire ──
// { t, s, o, w }: her state at server time `t` (ms), her orders and the wind. The numbers are rounded HERE, and the
// server goes on from the rounded ones, so every page starts from exactly what the server did.
const DIGITS = { x: 5, y: 5, hdg: 3, u: 4, v: 4, r: 6, port: 3, stbd: 3, rud: 2 };
export function knotOf(t, s, o, wind = null) {
  for (const [k, d] of Object.entries(DIGITS)) s[k] = Math.round(s[k] * 10 ** d) / 10 ** d;
  return { t, s: { ...s }, o: { ...o }, w: wind ? { ms: Math.round(wind.ms * 10) / 10, from: Math.round(wind.from) } : null };
}
// ⚠ TWO ORDERS CAN CARRY THE SAME TIME. She's stepped a few times a second and hands on her levers are quicker than that, so
// the second of a pair is told apart by its number (`n`, ship.js send). By time alone a page kept the first.
export const knotAfter = (a, b) => a.t > b.t || (a.t === b.t && (a.n || 0) > (b.n || 0));
const LONGEST_MS = 120000;   // a page that has heard nothing for two minutes stops guessing
// Follow a knot: `poseAt(now)` is where she is then, between two steps. It keeps its place, so a frame costs a step or two.
export function followKnot(knot) {
  if (knot.still) { const at = { ...knot.s }; return { knot, poseAt: () => at }; }
  let a = { ...knot.s }, b = stepShip({ ...knot.s }, knot.o, knot.w), n = 0;
  return {
    knot,
    poseAt(now) {
      const f = clamp((now - knot.t) / STEP_MS, 0, LONGEST_MS / STEP_MS), want = Math.floor(f);
      if (want < n) { a = { ...knot.s }; b = stepShip({ ...knot.s }, knot.o, knot.w); n = 0; }
      while (n < want) { Object.assign(a, b); stepShip(b, knot.o, knot.w); n++; }
      const g = f - want;
      return { x: a.x + (b.x - a.x) * g, y: a.y + (b.y - a.y) * g, hdg: (a.hdg + turnTo(a.hdg, b.hdg) * g + 360) % 360,
        u: a.u + (b.u - a.u) * g, v: a.v, r: a.r, port: a.port, stbd: a.stbd, rud: a.rud, held: a.held };
    },
  };
}
// How much of a wake she makes, 0..1: nothing below a walking pace, all of it flat out
export const knotSpeed = (p) => { const k = (Math.abs(p.u) - 0.3) / (SHIP.max - 0.3); return k > 0 ? Math.min(1, k) : 0; };
export const isStill = (s) => Math.abs(s.u) < 0.03 && Math.abs(s.v) < 0.03 && Math.abs(s.r) < 0.0006 && !s.port && !s.stbd;

// ── her outline on the water, for the shore ──
// Points round her side, in metres [starboard, forward] of the origin, off the same table the hull is drawn from.
export const OUTLINE = Object.freeze((() => {
  const out = [];
  for (let i = 0; i <= 8; i++) {
    const oy = YACHT_BOW + YACHT_LEN * i / 8, hb = yachtHullAt(oy)[0] * M_OX;
    out.push([hb, -oy * M_OY]); if (hb > 0) out.push([-hb, -oy * M_OY]);
  }
  return out;
})());
// The first point of her that's off the water, as the tile it's on, or null. `isWater(x, y)` is asked by whole tile.
export function groundedAt({ x, y, hdg }, isWater) {
  const k = Math.sin(hdg * RAD) / TILE_M, c = Math.cos(hdg * RAD) / TILE_M;
  for (const [sx, fz] of OUTLINE) {
    const tx = Math.round(x + fz * k + sx * c), ty = Math.round(y - fz * c + sx * k);
    if (!isWater(tx, ty)) return [tx, ty];
  }
  return null;
}
