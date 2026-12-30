// WALKING UP AND DOWN A FLIGHT (docs/proposals/building-stage.md "Stairs"). A walk's clip knows one floor, so somebody on a
// stair in it would wade through the treads. Here the feet are planned on the flight itself and the legs solved to them:
//
//   the plan   stairPlan(o, up): where each foot comes down, one a tread, with a couple of steps on the floor either end,
//              so the last step of the walk to the stair is the first of the climb. It's in steps: foot k lands at
//              `tau` = k, and the feet take turns. Pure, off the flight's own numbers (client/shared/room-layout.js
//              flightOf), so the page can say where somebody is on a flight without posing them.
//   the pose   climber(K)(P, q): laid on their own gait's pose, whose arms, shoulders and head it keeps, at the phase the
//              same foot lands on. The hips ride a line up the flight, no higher than both legs reach; each planted foot
//              stays where it is on its tread, rolling up on to its ball as the body leaves it; a foot in the air goes up
//              and then over going up, over and then down going down, so it clears both noses on the way.
//
// Going up you land on the flat of the foot and lean into it. Going down you land on the ball, with that leg nearly
// straight and the one behind bending to let you down to it, and you look where you're putting your feet.
//
// A ship's ladder (`o.form`) is climbed facing it both ways, a rung a step, the feet on the balls and a hand on each
// stile (`hands`).
//
// Metres. `s` runs along the flight from its bottom riser and `x` across it, positive to the right of somebody climbing (their own right:
// gl/room-people.js placeOf has a body's left at +x of its frame, and the flight's x runs the other way).
import { flightAt, flightDir, LADDER } from '../../../shared/room-layout.js';
import { gaitAnkle, swingToe } from './actor-gait-mocap.js';

export const STAIRS = { on: true, up: 1.8, down: 2.0, share: { up: 0.2, down: 0.26 }, wide: 0.08, keep: 0.24 };   // steps a second each way; how much of a step both feet are down; half the width of the walk; how far to their own right they keep
if (typeof globalThis !== 'undefined') globalThis.__stairs = STAIRS;

const DEG = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => { const u = x < 0 ? 0 : x > 1 ? 1 : x; return u * u * (3 - 2 * u); };
const mix = (a, b, k) => a + (b - a) * k;
const shareOf = (up) => (up ? STAIRS.share.up : STAIRS.share.down);
const FLOOR_STEP = 0.44;   // the steps on the floor either end, shorter than the walk's own

// ── the plan ──
// Where on its tread an ankle goes: up, the toes short of the next riser and the heel at the nose or a little off it;
// down, the toes at the nose and the heel clear of the riser behind.
const upAt = (g) => g - 0.22, downAt = (g) => Math.min(g - 0.11, 0.16);
// how far ahead of the foot behind the hips are as the next foot lands: half way on a floor, less on a stair
const LEAD = { flat: 0.5, stair: 0.37 };
const plans = new Map();
export function stairPlan(o, up) {
  const y0 = o.y0 || 0, key = [o.n, o.going, o.rise, y0, o.form || '', up ? 1 : 0].join('|');
  let p = plans.get(key);
  if (p) return p;
  const n = o.n, g = o.going, r = o.rise / n, len = o.len ?? (n - 1) * g, F = [], put = (s, y) => F.push({ s, y: y0 + y });
  if (o.form) {
    // on the rungs: the ball of the foot on each, the body out behind them. Off the top, on to the floor above
    const on = (i) => i * g - 0.085;
    put(-0.62, 0); put(-0.3, 0);
    for (let i = 0; i < n - 1; i++) put(on(i), (i + 1) * r);
    put(len + (up ? 0.12 : 0.08), o.rise); put(len + (up ? 0.42 : 0.24), o.rise);
    // (down one is backwards, and the floor either end is walked forwards: the foot that lands as they get to the top is
    // the one out in front, and they back off it on to the rungs; at the bottom the last one down is in front, to walk off
    // on. Laid as a climb's turned round, each planted foot was wanted where the other one was and was drawn across to it.
    // A short last step at the top: from further back the hips are still over the deck as the hands take the rails, too
    // close to them, and an elbow turned inside out)
    if (!up) { F.reverse(); const e = F.length; [F[0], F[1]] = [F[1], F[0]]; [F[e - 2], F[e - 1]] = [F[e - 1], F[e - 2]]; }
  } else if (up) {
    put(-0.28 - FLOOR_STEP, 0); put(-0.28, 0);
    for (let i = 0; i < n - 1; i++) put(i * g + upAt(g), (i + 1) * r);
    put(len + 0.07, o.rise); put(len + 0.07 + FLOOR_STEP, o.rise);
  } else {
    put(len + 0.15 + FLOOR_STEP, o.rise); put(len + 0.15, o.rise);
    for (let i = n - 2; i >= 0; i--) put(i * g + downAt(g), (i + 1) * r);
    put(-0.12, 0); put(-0.12 - FLOOR_STEP, 0);
  }
  const E = F.length - 2, foot = (k) => F[clamp(k + 1, 0, F.length - 1)], rise = (k) => foot(k).y - foot(k - 1).y;
  // the hips as each foot lands, and the height they're measured from: the tread of the leg that's straight
  const S = [], G = [];
  for (let k = 0; k <= E; k++) {
    const a = foot(k - 1), b = foot(k), flat = Math.abs(b.y - a.y) < 1e-6;
    S.push(mix(a.s, b.s, flat ? LEAD.flat : LEAD.stair)); G.push(up ? a.y : b.y);
  }
  if (o.form) for (let k = 0; k <= E; k++) { const on = clamp(Math.min(k, E - k) / 1.5, 0, 1); S[k] -= 0.22 * smooth(on); }
  p = { up, n, r, g, len, E, F, foot, rise, S, G, ladder: !!o.form };
  if (plans.size > 256) plans.clear();
  plans.set(key, p);
  return p;
}
// a line of values a step apart, read on a curve that goes through them without overshooting
function along(V, t) {
  const n = V.length - 1, i = clamp(Math.floor(t), 0, n - 1), u = clamp(t, 0, n) - i, d = (j) => V[j + 1] - V[j];
  const tan = (j) => { if (j <= 0) return d(0); if (j >= n) return d(n - 1); const a = d(j - 1), b = d(j); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  const a = V[i], b = V[i + 1], m0 = tan(i), m1 = tan(i + 1), u2 = u * u, u3 = u2 * u;
  return a * (2 * u3 - 3 * u2 + 1) + m0 * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + m1 * (u3 - u2);
}
// how a step's height is spent over it: up, mostly as the new leg takes the weight and straightens; down, mostly at the
// end, as the leg they're on bends to let them down
// (`a` and `b`: whether the step before and the one after go the same way. The first step off a floor starts from
// nothing and the last on to one comes to it, or the hips stopped dead as they reached the bottom)
const spend = (u, up, a = true, b = true) => {
  const A = up ? 0.3 : 0.45, f = up ? 0.88 : 0.28, w = 2 * Math.PI, v = 1 - A * Math.cos(w * f);
  if (a && b) return u - A / w * (Math.sin(w * (u - f)) + Math.sin(w * f));
  const u2 = u * u, u3 = u2 * u;
  return (a ? v : 0) * (u3 - 2 * u2 + u) + 3 * u2 - 2 * u3 + (b ? v : 0) * (u3 - u2);
};
export const planS = (p, tau) => along(p.S, tau);
export function planG(p, tau) {
  const t = clamp(tau, 0, p.E), i = Math.min(p.E - 1, Math.floor(t));
  const d = (j) => (j < 0 || j >= p.E ? 0 : p.G[j + 1] - p.G[j]);
  return p.G[i] + d(i) * spend(t - i, p.up, Math.abs(d(i - 1)) > 1e-6, Math.abs(d(i + 1)) > 1e-6);
}
// how fast they come on to the flight and go off it, metres a second, at `cad` steps a second
export const planSpeed = (p, cad, end) => Math.abs(end ? p.S[p.E] - p.S[p.E - 1] : p.S[1] - p.S[0]) * cad;
// Which side of the flight they keep to, off its middle: their own right, so two people pass. A narrow one or a spiral
// is walked up the middle.
export const sideOf = (o, up) => (o.form || o.spiral ? 0 : (up ? 1 : -1) * Math.max(0, Math.min(STAIRS.keep, o.w / 2 - 0.32)));
const sideAt = (p, x, tau) => x * smooth(Math.min(tau, p.E - tau) / 2.5);
// The way the walk of a flight ends and starts, [u, v]: where its floor walk goes to and carries on from.
export const planEnd = (o, up, end) => { const p = stairPlan(o, up); return flightAt(o, end ? p.S[p.E] : p.S[0], 0); };
// how long the flight takes, seconds
export const planTime = (p, cad) => p.E / cad;
// Somebody's place on a flight: { at: [u, v], dir: [du, dv], ground, s, tread }, `ground` the height their feet are
// measured from in the room's frame and `tread` the step under them (their shadow's). `c` is { o, up, tau, x }.
export function climbPlace(c) {
  const p = stairPlan(c.o, c.up), s = planS(p, c.tau), d = flightDir(c.o, clamp(s, 0, p.len)), k = c.up || p.ladder ? 1 : -1, y0 = c.o.y0 || 0;
  const tread = s < 0 ? 0 : s >= p.len ? c.o.rise : (Math.floor(s / p.g) + 1) * p.r;
  return { at: flightAt(c.o, s, sideAt(p, c.x || 0, c.tau)), dir: [d[0] * k, d[1] * k], ground: planG(p, c.tau), s, tread: y0 + tread };
}
// A person's own pace on a stair, steps a second: up to a tenth either way by `r` (0 to 1)
export const stairCadence = (o, up, r = 0.5) => (o.form ? LADDER.climb / (o.rise / o.n) * 0.85 : up ? STAIRS.up : STAIRS.down) * (0.9 + 0.2 * r);

// The footholds the pose needs at `tau`, in the room's frame: each foot's last one and, in the air, its next.
// `lead` is the foot that lands at 0. side -> { k, from, to, a (its age in steps), u (through its swing, or null) }
export function climbFeet(c, lead) {
  const p = stairPlan(c.o, c.up), t = clamp(c.tau, 0, p.E), D = shareOf(c.up), out = {}, ahead = c.up || p.ladder ? 1 : -1;
  for (const side of ['L', 'R']) {
    const odd = side === lead ? 0 : 1;
    let k = Math.floor(t); if (((k % 2) + 2) % 2 !== odd) k--;
    const a = t - k, next = k + 2 <= p.E, u = a > 1 + D && next ? (a - 1 - D) / (1 - D) : null, hold = (j) => {
      const f = p.foot(j), x = sideAt(p, c.x || 0, clamp(j, 0, p.E)) + (side === 'L' ? -1 : 1) * ahead * (p.ladder ? 0.11 : STAIRS.wide), d = flightDir(c.o, clamp(f.s, 0, p.len));
      return { at: flightAt(c.o, f.s, x), y: f.y, dir: [d[0] * ahead, d[1] * ahead], came: p.rise(j), goes: j < p.E ? p.rise(j + 1) : 0 };
    };
    out[side] = { k, a, u, from: hold(k), to: u != null ? hold(k + 2) : null };
  }
  return out;
}

// UP A SHIP'S LADDER THE HANDS HOLD ON: the stiles of a `ladder`, the tube rails of a `companion` (gl/room-mesh.js
// drawLadder has both), hand over hand, each moving with the other side's foot. Gives { L, R } each { at: [u, v], y,
// k }, a point in the room's frame and how much the hand's on it, or null for a flight you walk up.
// (`down` is the lower hold coming down: the body sinks away from its hands, and from as high as it holds going up the
// arms were pulled dead straight before each one moved.)
const HOLD = { ladder: { up: 1.35, down: 1.22, x: 0, y: 0, top: 0.95 }, companion: { up: 1.15, down: 1.05, x: 0.06, y: 0.9, top: 0.9 } };
export function climbHands(c, lead) {
  const h = HOLD[c.o.form];
  if (!h) return null;
  const p = stairPlan(c.o, c.up), F = climbFeet(c, lead), y0 = c.o.y0 || 0, on = smooth(Math.min(c.tau, p.E - c.tau) / 1.45), out = {};
  for (const [side, x] of [['L', -1], ['R', 1]]) {
    const f = F[side === 'L' ? 'R' : 'L'], hold = (k) => Math.min(c.o.rise + h.top, Math.max(h.y + 0.1, p.foot(k).y - y0 + (c.up ? h.up : h.down)));
    const w = f.u == null ? 0 : smooth(f.u), y = f.u == null ? hold(f.k) : mix(hold(f.k), hold(f.k + 2), w), off = f.u == null ? 0 : 0.07 * Math.sin(Math.PI * f.u);
    out[side] = { at: flightAt(c.o, (y - h.y) / c.o.rise * p.len - off, x * (c.o.w / 2 + h.x)), y: y0 + y, k: on };
  }
  return out;
}

// ── the pose ──
// How far the heel's up on a planted foot `a` steps after it landed (degrees; below 0 the toes are up): how it lands goes
// by the step it came from, how it leaves by the step the body takes next.
const LAND = { up: [4, 0.14], down: [22, 0.3], flat: [-12, 0.16] }, OFF = { up: [42, 0.66], down: [40, 0.5], flat: [36, 0.68] };
const kindOf = (d) => (d > 1e-3 ? 'up' : d < -1e-3 ? 'down' : 'flat');
const landOf = (f) => LAND[kindOf(f.came)][0];
function pitchDown(f, a, D) {
  const [l, lt] = LAND[kindOf(f.came)], [e, et] = OFF[kindOf(f.goes)];
  return l * (1 - smooth(a / lt)) + e * smooth((a - et) / (1 + D - et));
}
// on a rung: on the ball, up on it as the other leg takes over
const rung = (a, D) => 8 + 26 * smooth((a - 0.6) / (0.4 + D));
// K = { fk, B, setR, zeroR, legTo, footTo, ankleAt, LEG, BALL } (actor3d.js, actor-plant.js's planter)
export function climber(K) {
  const { fk, B, setR, zeroR, legTo, footTo, LEG } = K, ankle = gaitAnkle(K.ankleAt, K.BALL);
  // P: their gait's pose, changed in place. q: { feet: climbFeet's with each hold in the body's own frame ({ x, y, z, h },
  // metres of the figure and radians), tau, E, up, ladder, calm (the arms' own middle, [bone, angles]) }
  return function climb(P, q) {
    const env = smooth(Math.min(q.tau, q.E - q.tau) / 1.2 + 0.15), D = shareOf(q.up), T = {};
    for (const s of ['L', 'R']) {
      const f = q.feet[s], A = f.from;
      if (f.u == null) {
        const e = q.ladder ? rung(f.a, D) * env : pitchDown(A, f.a, D), [ay, dz] = ankle(e);
        T[s] = { x: A.x + Math.sin(A.h) * dz, y: A.y + ay, z: A.z + Math.cos(A.h) * dz, h: A.h, e, toe: e > 0 ? -e : 0, down: true, load: smooth(f.a / D) * (1 - smooth((f.a - 1) / D)) };
        continue;
      }
      const Z = f.to, u = f.u, e0 = q.ladder ? rung(1 + D, D) * env : pitchDown(A, 1 + D, D), e1 = q.ladder ? rung(0, D) * env : landOf(Z), dy = Z.y - A.y, far = Math.hypot(Z.x - A.x, Z.z - A.z);
      // up, the height goes first and the way along after it; down, the other way round. (Of the foot stood flat: how it's
      // pitched moves the ankle about the toes, so a heel coming down in the air doesn't push the toes in the riser)
      // (on to a floor or off one it's one riser and a long way, `one`: up at once, or, stepping off the floor above, not down till it's over the edge)
      const w = smooth(u), up = q.ladder ? 0 : clamp(dy / 0.15, -1, 1), one = (dy < 0 && A.goes < 0 ? 0 : 1) * (1 - clamp((Math.abs(dy) - 0.2) / 0.12, 0, 1)), late = 0.18 + 0.3 * clamp(far - 0.54, 0, 0.3);
      const kz = up > 0 ? mix(w, smooth((u - late) / (0.98 - late)), up) : mix(w, smooth(u / 0.86), -up), ky = up > 0 ? mix(w, smooth(u / (0.66 - 0.24 * one)), up) : mix(w, smooth((u - 0.2 - 0.36 * one) / (0.8 - 0.36 * one)), -up);
      const arc = Math.sin(Math.PI * u), lift = q.ladder ? 0.05 : up > 0 ? mix(0.05, 0.04, up) : 0.04;
      // (toes up as it goes over a nose, going up; hanging a little, going down)
      const mid = q.ladder ? -4 : up > 0 ? mix(4, -6, up) : mix(4, 14, -up), e = u < 0.5 ? mix(e0, mid, smooth(u / 0.5)) : mix(mid, e1, smooth((u - 0.5) / 0.5)), [ay, dz] = ankle(e);
      // (off a rung, a foot comes back off it before it goes up or down past the next)
      const dh = Z.h - A.h, h = A.h + Math.atan2(Math.sin(dh), Math.cos(dh)) * w, back = q.ladder ? 0.09 * arc : 0;
      T[s] = { x: mix(A.x, Z.x, kz) + Math.sin(h) * dz, y: mix(A.y, Z.y, ky) + ay + lift * arc, z: mix(A.z, Z.z, kz) + Math.cos(h) * dz - back, h, e, toe: e > 0 ? -e * swingToe(u) : 0, down: false, load: 0 };
    }
    // the hips: over the foot that has the weight, square to the climb but for some of the gait's own turn, tipped a
    // little into it
    const bal = T.L.load - T.R.load, py = B.pelvis * 3, w = q.ladder ? 1 : 0.55;
    P.r[py] = mix(P.r[py], (q.up ? 5 : -1) * DEG, env * w);
    P.r[py + 1] *= 1 - 0.45 * env; P.r[py + 2] = P.r[py + 2] * (1 - 0.5 * env);
    P.root[0] = mix(P.root[0], 0.02 * bal, env); P.root[2] = mix(P.root[2], q.up ? -0.015 : 0.01, env);
    // (bent a little at the most: `give` keeps the leg they stand on short of straight)
    P.root[1] = q.ladder ? mix(-0.02, -0.07, env) : mix(-0.022, q.up ? -0.03 : -0.01, env);
    if (q.ladder) {
      // up a ladder the trunk is upright, the head on the rungs or, going down, over a shoulder at the next one
      setR(P, 'spine', 3 * DEG * env, 0, 0); setR(P, 'head', (q.up ? -14 : 16) * DEG * env, q.up ? 0 : 18 * DEG * env, 0);
    } else if (q.up) { setR(P, 'spine', 5 * DEG * env, 0, 0); setR(P, 'chest', 4 * DEG * env, 0, 0); setR(P, 'head', 2 * DEG * env, 0, 0); }
    else { setR(P, 'spine', -1 * DEG * env, 0, 0); setR(P, 'chest', 2 * DEG * env, 0, 0); setR(P, 'neck', 7 * DEG * env, 0, 0); setR(P, 'head', 13 * DEG * env, 0, 0); }
    // the arms swing less than on the flat
    if (q.calm) for (const [b, m] of q.calm) for (let k = 0; k < 3; k++) P.r[b * 3 + k] = mix(P.r[b * 3 + k], m[k], 0.4 * env);
    // no higher than both legs reach (actor-gait-mocap.js), soft where the two take turns
    for (const s of ['L', 'R']) for (const b of ['thigh', 'shin', 'foot', 'toe']) zeroR(P, b + s);
    let W = fk(P);
    const reach = LEG * 0.994, need = (s) => { const f = T[s], H = W[B['thigh' + s]], dx = f.x - H[12], dz = f.z - H[14]; return f.y + Math.sqrt(Math.max(0.01, reach * reach - dx * dx - dz * dz)) - H[13]; };
    const kk = 0.009, a = need('L'), b = need('R');
    P.root[1] -= kk * Math.log(Math.exp(-a / kk) + Math.exp(-b / kk) + 1);
    W = fk(P);
    const F = W[B.pelvis], yaw = Math.atan2(F[8], F[10]);
    for (const s of ['L', 'R']) {
      // the knee over the foot, and out a little where it's bent double
      const f = T[s], H = W[B['thigh' + s]], d = f.h - yaw, tw = clamp(Math.atan2(Math.sin(d), Math.cos(d)), -0.6, 0.6);
      const S = legTo(P, H, s, [f.x, f.y, f.z], tw);
      footTo(P, s, S, f.h, f.e, 0);
      if (f.toe) setR(P, 'toe' + s, f.toe * DEG, 0, 0);
    }
    P.feet = { L: T.L.down, R: T.R.down };
    // what each foot carries, for standing the figure on its treads (gl/room-people.js): the height under it and how
    // much of the weight is on it
    const sum = T.L.load + T.R.load || 1;
    P.stood = { L: { y: q.feet.L.from.y, w: T.L.load / sum }, R: { y: q.feet.R.from.y, w: T.R.load / sum } };
    return P;
  };
}
