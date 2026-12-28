// GETTING ON AND OFF, SEEN (docs/proposals/skydiving.md): F beside a parked hover bike or car, or stopping and getting off
// one, plays in third person on the street in about a second and a half: a couple of steps to the near side, up and over
// or in at the door, and away. It never waits to be asked twice: a walking key once you're off, or Escape, ends it.
//
// This file is the shot and nothing else: where you are, which clip you're in, how far the door's open and where the
// camera is, from the time since it started. The street view (freelook-view.js rideTick) feeds it to GLASS and sends the
// typed `embark`; the server decides whether you get on.
//
// The clips are laid out at the machine (actor-rides.js): their origin is the ground under the saddle or the seat, with the
// nose ahead, so for most of a shot you're drawn AT the machine and the clip does the walking across.
import { hoverBike, isHoverBike } from '../../../shared/hover-bikes.js';
import { HOVER_CARS } from '../../../shared/hover-cars.js';
import { m2t } from '../../../shared/world-scale.js';
import { RIDE_SECS, BIKE_STAND, CAR_STAND } from './actor-rides.js';

const RUN_MPS = 3.6, RUN_MAX_S = 0.95, OFF_WALK_S = 0.32, CAM_OUT_S = 0.72;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// a point `k` of the way from a to c, bowed toward b
const onWay = (a, b, c, k) => [0, 1].map((i) => a[i] * (1 - k) ** 2 + 2 * b[i] * k * (1 - k) + c[i] * k * k);
/** Start one. `craft`: a parked contact ({ id, cls, x, y, hdg }); `from`: where you're stood, in tiles; `dir`: 'on' or 'off'. */
export function rideShot(craft, from, dir, t0) {
  const h = (craft.hdg || 0) * Math.PI / 180, F = [Math.sin(h), -Math.cos(h)], L = [F[1], -F[0]];   // its nose, and its left
  const bike = isHoverBike(craft.cls), b = bike ? hoverBike(craft.cls) : null, C = bike ? null : (HOVER_CARS[craft.cls] || HOVER_CARS.merlin);
  // the side you're on. Straight ahead or behind, the left, as anybody gets on a bike
  const out = (from[0] - craft.x) * L[0] + (from[1] - craft.y) * L[1], side = out < -m2t(0.15) ? -1 : 1;
  const at = (f, l) => [craft.x + F[0] * m2t(f) + L[0] * m2t(l), craft.y + F[1] * m2t(f) + L[1] * m2t(l)];
  const seat = bike ? [b.rider.f * b.rider.mPerUnit, 0] : [C.inside.f, side * C.inside.g];
  const st = bike ? BIKE_STAND : CAR_STAND, stand = at(seat[0] + st[1], seat[1] + side * st[0]);
  // A door on a post swings out over the ground you'd come across, so you come round the open end of it: from behind a
  // front-hinged one, from ahead of a coach door. Any other machine is walked straight up to.
  const round = bike ? 0 : C.doors === 'front-hinged' ? -1 : C.doors === 'coach' ? 1 : 0;
  const via = round ? at(seat[0] + st[1] + round * 1.1, seat[1] + side * (st[0] + 0.45)) : [(from[0] + stand[0]) / 2, (from[1] + stand[1]) / 2];
  let dist = 0, was = from;
  for (let i = 1; i <= 8; i++) { const q = onWay(from, via, stand, i / 8); dist += Math.hypot(q[0] - was[0], q[1] - was[1]) / m2t(1); was = q; }
  const run = dir === 'on' ? clamp(dist / RUN_MPS, 0.16, RUN_MAX_S) : 0;
  const S = { id: craft.id, cls: craft.cls, bike, ahead: C?.doors === 'coach', dir, side, h, F, L, seat: at(...seat), mid: [craft.x, craft.y], stand, via, from: [...from], dist, run, t0, skip: false,
    clip: (bike ? 'bikeOn.' + craft.cls : 'carIn.' + C.id) + (side > 0 ? '.L' : '.R'),
    dur: RIDE_SECS[bike ? (dir === 'on' ? 'bikeOn' : 'bikeOff') : dir === 'on' ? 'carIn' : 'carOut'] };
  // it's out of the way before he's in the ground it swings over
  S.door = !bike ? (dir === 'on' ? [Math.max(0, run - 0.7), Math.max(0.3, run - 0.2), run + S.dur * 0.86, run + S.dur * 1.1] : [0, 0.28, S.dur + 0.05, S.dur + 0.45]) : null;
  // the car's door comes to once his trailing foot is in, so there's a moment more of it
  S.end = run + S.dur + (dir === 'off' ? OFF_WALK_S : bike ? 0.04 : 0.2);
  S.sendAt = S.end - 0.12;                           // as you settle: the seat opens the moment it's answered, and would cut the move short
  return S;
}
export const rideT = (S, now) => (S.skip ? S.end : (now - S.t0) / 1000);

/** You, `t` seconds in: { x, y (tiles), hd, clip, ph, gd } and the door (0 shut to 1 open). */
export function ridePlace(S, t) {
  const hd = Math.atan2(S.F[1], S.F[0]), door = S.door ? Math.min(smooth(S.door[0], S.door[1], t), 1 - smooth(S.door[2], S.door[3], t)) : 0;
  if (S.dir === 'on') {
    if (t < S.run) {
      const k = t / S.run, e = smooth(0, 1, k), [x, y] = onWay(S.from, S.via, S.stand, e), q = onWay(S.from, S.via, S.stand, Math.min(1, e + 0.03)), r = onWay(S.from, S.via, S.stand, Math.min(0.97, e));
      // along the way you're going, and round to face with it as you arrive
      const go = S.dist > 0.25 ? Math.atan2(q[1] - r[1], q[0] - r[0]) : hd, d = Math.atan2(Math.sin(hd - go), Math.cos(hd - go));
      return { x, y, hd: go + d * smooth(0.5, 1, k), clip: S.dist > 1.1 ? 'run' : 'walk', gd: m2t(S.dist) * e, ph: 0, door };
    }
    return { x: S.seat[0], y: S.seat[1], hd, clip: S.clip, ph: clamp((t - S.run) / S.dur, 0, 0.999), gd: 0, once: 1, door };
  }
  // the same move the other way about, then you straighten up beside it
  if (t < S.dur) return { x: S.seat[0], y: S.seat[1], hd, clip: S.clip, ph: 0.999 - clamp(t / S.dur, 0, 0.999), gd: 0, once: 1, door };
  return { x: S.stand[0], y: S.stand[1], hd, clip: 'idle', ph: 0, gd: 0, door };
}

/** The camera. Getting on, it swings out behind the machine's quarter on your side; getting off, it starts where a seat's
 *  chase camera stood and comes in to your eyes, or to the camera you walk with. `eye`: that one, { x, y, z, yaw, pitch,
 *  fov } with x, y in tiles; `ground`: the street under it. */
export function rideCamera(S, t, eye, ground) {
  const P = ridePlace(S, t);
  // a door hung at its back edge opens across a camera behind it, so there it stands ahead
  const big = S.bike ? 1 : 1.35, back = (S.ahead ? -2.3 : 2.3) * big, wide = 2.05 * big;
  const at = (f, l) => [S.mid[0] + S.F[0] * m2t(f) + S.L[0] * m2t(l), S.mid[1] + S.F[1] * m2t(f) + S.L[1] * m2t(l)];
  const [qx, qy] = at(-back, S.side * wide), want = { x: qx, y: qy, z: ground + m2t(1.5), fov: 1.12 };
  const home = S.dir === 'off' ? smooth(S.dur * 0.62, S.end, t) : 0;
  S.cam0 ??= S.dir === 'on' ? { x: eye.x, y: eye.y, z: eye.z, fov: eye.fov || 1, yaw: eye.yaw || 0, pitch: eye.pitch || 0 } : want;
  const O = S.cam0, C = {}, out = S.dir === 'on' ? smooth(0, CAM_OUT_S, t) : 1;
  for (const n of ['x', 'y', 'z', 'fov']) C[n] = O[n] + (want[n] - O[n]) * out;
  // looking between you and the machine, about waist height
  const ax = (P.x + S.mid[0]) / 2, ay = (P.y + S.mid[1]) / 2, az = ground + m2t(0.85), dx = ax - C.x, dy = ay - C.y;
  let yaw = Math.atan2(dx, -dy) * 180 / Math.PI, pitch = Math.atan2(az - C.z, Math.hypot(dx, dy));
  if (out < 1) { const w = smooth(0, CAM_OUT_S * 0.7, t); yaw = O.yaw + (((yaw - O.yaw) % 360 + 540) % 360 - 180) * w; pitch = O.pitch + (pitch - O.pitch) * w; }
  // your own body isn't drawn till the camera's out of its head, or once it's back in
  S.inHead = Math.hypot(C.x + (eye.x - C.x) * home - P.x, C.y + (eye.y - C.y) * home - P.y) < m2t(1);
  if (!(home > 0)) return { x: C.x, y: C.y, z: C.z, yaw, pitch, roll: 0, fov: C.fov };
  const mix = (a, b) => a + (b - a) * home, turn = (((eye.yaw || 0) - yaw) % 360 + 540) % 360 - 180;
  return { x: mix(C.x, eye.x), y: mix(C.y, eye.y), z: mix(C.z, eye.z), yaw: yaw + turn * home, pitch: mix(pitch, eye.pitch || 0), roll: 0, fov: mix(C.fov, eye.fov || 1) };
}
