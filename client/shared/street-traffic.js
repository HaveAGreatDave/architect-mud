// STREET TRAFFIC: hover cars driving the street kit's licensed lane (docs/proposals/ambient-traffic.md,
// phase 3).
//
// The sky lanes' rule on the ground: a car is a pure function of its lane, its slot and the wall clock.
// Nothing is stored or sent. GLASS draws the cars from this file, and the server (plugins/streettraffic)
// asks the same functions where a car was over the last second to decide whether it hit a walker.
//
// It slows at the block's zebra on a timetable, and that keeps every client and the server agreeing on
// where every car is without a message. Somebody in its lane holds it up (streetHold): it brakes, stops
// short and honks if it can, and runs them down if they stepped out too close to stop.
//
// Lanes are content (content/street_lanes/), baked into client/shared/street-lanes.js by
// scripts/content/bake-street-lanes.mjs. Points are tile centres (integers) along one street; a
// lane runs both ways, each way on its own half of the 4 m lane. Pure: no DOM, no server.
import { LIVERIES } from './liveries.js';
import { TILE_M, FT_M } from './world-scale.js';
import { isHoverCraft } from './hover-bikes.js';
import { skyDensity } from './sky-traffic.js';

export const STREET = Object.freeze({
  CRUISE: 13,        // m/s down the open lane, about 30 mph
  SLOW: 4,           // m/s across a zebra
  SLOW_M: 22,        // how far before a zebra a car is down to SLOW
  SIDE_M: 1.0,       // out from the centreline to the car's centre, to its own right
  RIDE_FT: 3,        // the car's hover height, about a metre
  HALF_W_M: 1.0,     // half a car's width
  HALF_L_M: 2.3,     // half a car's length
  // A lane's end is where its street turns off the kit. A car doesn't appear there: it comes down onto
  // the lane out of the sky along the street's line, and lifts off it the same way at the far end.
  AIR_M: 150,        // how far out past the end the climb runs, metres
  AIR_FT: 350,       // about how high it is at the far end of the climb, over the roofs
  AIR_V: 22,         // m/s out there, before it brakes for the street
  // It touches down this far inside the lane's end and lifts off as far short of the other one. Small,
  // because a footbridge can stand on a lane's last tile and the car goes under it.
  TOUCH_M: 6,
  TOUCH_V: 6,        // m/s as it touches
  LIFT_V: 8,         // m/s as it lifts
});

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const fr = (seed, k) => hash(seed + ':' + k) / 4294967296;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// A lane measured once: the running length, the box, and for each direction a table of time against
// distance, so a car that slows at a zebra is still a function of the clock. Distance here is `p`, along
// the whole pass: AIR_M of descent, the lane, AIR_M of climb. One table for all of it, so the speed has
// no step where the sky meets the street.
const GEO = new WeakMap();
const STEP_M = 0.5;
function geo(lane) {
  let g = GEO.get(lane);
  if (g) return g;
  const p = lane.points, cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * TILE_M);
  const L = cum[cum.length - 1];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cross = (lane.crossings || []).map(([cx, cy]) => sAt(p, cum, cx, cy)).filter((s) => s != null);
  const pad = STREET.AIR_M / TILE_M;   // the climbs reach past the ends
  g = { cum, L, box: [x0 - pad, y0 - pad, x1 + pad, y1 + pad],
    fwd: pass(L, cross), back: pass(L, cross.map((c) => L - c)) };
  GEO.set(lane, g);
  return g;
}
// One direction's pass over a lane of length L with zebras at `cross` (metres from where it comes in).
function pass(L, cross) {
  const touch = Math.min(STREET.TOUCH_M, L / 4);
  const down = STREET.AIR_M + touch, up = STREET.AIR_M + L - touch, P = L + 2 * STREET.AIR_M;
  const C = STREET.CRUISE, c4 = C ** -4;
  // Speed at p. Each thing that slows the car gives a limit, and the limits go together as a smooth
  // minimum: a hard one puts a corner in the speed, and the nose jerks there.
  const vAt = (p) => {
    let k = c4;
    const limit = (v) => { k += v ** -4 - c4; };
    for (const c of cross) {
      const d = Math.abs(p - STREET.AIR_M - c);
      if (d < STREET.SLOW_M) limit(STREET.SLOW + (C - STREET.SLOW) * smooth(d / STREET.SLOW_M));
    }
    limit(STREET.TOUCH_V + (C - STREET.TOUCH_V) * (p < down ? smooth((down - p - 8) / 50) : smooth((p - down - 4) / 22)));
    limit(STREET.LIFT_V + (C - STREET.LIFT_V) * (p < up ? smooth((up - p) / 20) : smooth((p - up) / 40)));
    const air = Math.max(down - p, p - up);
    return k ** -0.25 + (STREET.AIR_V - C) * smooth((air - 50) / 60);
  };
  // t[i] = seconds to reach i * h.
  const n = Math.max(1, Math.ceil(P / STEP_M)), h = P / n, t = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) t[i] = t[i - 1] + h / vAt((i - 0.5) * h);
  const g = { P, down, up, n, h, t, T: t[n], vAt, tDown: 0 };
  let i = 0;
  while (i < n && (i + 1) * h <= down) i++;
  g.tDown = t[i] + (t[i + 1] - t[i]) * (down / h - i);
  return g;
}
// Distance along the polyline to the point (x, y) if it lies on it, else null.
function sAt(p, cum, x, y) {
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    if (!l2) continue;
    const t = ((x - a[0]) * dx + (y - a[1]) * dy) / l2;
    if (t < -1e-6 || t > 1 + 1e-6) continue;
    if (Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) > 0.01) continue;
    return cum[i - 1] + (cum[i] - cum[i - 1]) * t;
  }
  return null;
}
// Distance travelled after `sec` seconds, off a pass's time table.
function distOf(g, sec) {
  const tt = g.t;
  if (sec <= 0) return 0;
  if (sec >= g.T) return g.P;
  let lo = 0, hi = g.n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tt[m] <= sec) lo = m; else hi = m; }
  return (lo + (sec - tt[lo]) / ((tt[hi] - tt[lo]) || 1)) * g.h;
}
const hdgOf = (a, b) => ((Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI) + 360) % 360;
function along(lane, g, s) {
  const p = lane.points, cum = g.cum;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const a = p[i - 1], b = p[i], seg = cum[i] - cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / seg));
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, hdg: hdgOf(a, b) };
}

function pickClass(lane, u) {
  const w = lane.classes || { merlin: 1, wraith: 1, wolverine: 1, hornet: 1 };
  const ks = Object.keys(w).filter((k) => isHoverCraft(k) && w[k] > 0);
  if (!ks.length) return 'merlin';
  let sum = 0;
  for (const k of ks) sum += w[k];
  let acc = 0;
  for (const k of ks) { acc += w[k] / sum; if (u < acc) return k; }
  return ks[ks.length - 1];
}
const LIVERY_BY_MODEL = new Map();
function liveryFor(cls, u) {
  let set = LIVERY_BY_MODEL.get(cls);
  if (!set) { set = LIVERIES.filter((l) => l.model === cls && !l.unlock).map((l) => l.exterior); LIVERY_BY_MODEL.set(cls, set); }
  return set.length ? set[Math.floor(u * set.length) % set.length] : null;
}

// Feet above its ride height, `w` metres from where its fans take its weight. A soft toe for the flare,
// then a steep straight that clears the buildings round a junction, then levelling off up there. The
// slope is continuous all the way and nothing at the road: coming down, it's the fall that stops first.
const TOE_M = 15, SLOPE_FT = 4.6;   // feet up per metre along
function riseFt(w) {
  if (w <= 0) return 0;
  if (w < TOE_M) return SLOPE_FT * w * w / (2 * TOE_M);
  const Y = STREET.AIR_M + STREET.TOUCH_M - TOE_M, y = Math.min(Y, w - TOE_M);
  return SLOPE_FT * (TOE_M / 2 + y - y * y / (2 * Y));
}
// The nose, degrees up. Coming in it's a little down, then it rears back to brake, and it's still
// FLARE_END up as it touches. Going off, it lifts first and follows.
const FLARE = 15, FLARE_END = 5;
const downPitch = (w) => (w < 13 ? FLARE_END + (FLARE - FLARE_END) * smooth(w / 13)
  : FLARE * (1 - smooth((w - 13) / 45)) - 5 * smooth((w - 50) / 45) * (1 - smooth((w - 110) / 46)));
const upPitch = (w) => 10 * smooth(w / 14) * (1 - smooth((w - 45) / 80));
// How hard its fans beat the road, 0..1, from its height and what it's doing (glass/hover-dust.js).
const DRIVE_WASH = 0.1;
const washOf = (ft, work) => (1 - smooth((ft - 4) / 40)) * work;

// Where one slot's car is at `now`, in tiles, with its speed in m/s and its heading, or null when the
// slot is empty. The contact shape GLASS draws, as skySlot's. `hour` is the game hour, or a function
// from a pass's key to the hour it set off at (sky-feed.js), so a pass isn't called off half way.
export function streetSlot(lane, slot, now, hour) {
  const G = geo(lane);
  if (!(G.L > 0)) return null;
  const period = Math.max((lane.period_s || 120) * 1000, 1);
  const off = (fr(lane.id, 'off') + slot / Math.max(1, lane.slots || 1)) * period;
  const n = Math.floor((now - off) / period), u = (now - off - n * period) / 1000;
  const seed = lane.id + ':' + slot + ':' + n;
  const hr = typeof hour === 'function' ? hour(seed) : hour;
  // The whole game hour, floored: the server's hour is whole and a client's may not be, and both must
  // agree on whether a car is there to hit you.
  if (fr(seed, 'drive') >= skyDensity(Math.floor(Number.isFinite(hr) ? hr : 12)) * (lane.busy ?? 1)) return null;
  const back = fr(seed, 'dir') < 0.5, g = back ? G.back : G.fwd;
  // A pass: the descent onto the lane, the lane, the climb off it.
  if (u > g.T || g.T * 1000 > period) return null;
  const p = distOf(g, u), v = g.vAt(p);
  const d = Math.max(0, Math.min(G.L, p - STREET.AIR_M)), past = p - STREET.AIR_M - d;   // past: metres out beyond an end, signed along the heading
  const at = along(lane, G, back ? G.L - d : d);
  const hdg = back ? (at.hdg + 180) % 360 : at.hdg;
  // To its own right of the centreline: heading h's right is (cos h, sin h) in x east, y south.
  const r = hdg * Math.PI / 180, side = STREET.SIDE_M / TILE_M, k = past / TILE_M;
  const x = at.x + Math.cos(r) * side + Math.sin(r) * k, y = at.y + Math.sin(r) * side - Math.cos(r) * k;
  // `air`: metres from the touch or the lift, 0 while it's down.
  const arriving = p < g.down, air = Math.max(0, g.down - p, p - g.up), rise = riseFt(air);
  let pitch, bank = 0, dip = 0, work;
  if (arriving) { pitch = downPitch(air); work = 1; }
  else {
    // Down: it sinks on its fans, comes up past its ride height and settles, and the nose rocks level.
    const td = u - g.tDown, e = Math.exp(-2.2 * td);
    dip = -1.1 * e * Math.sin(5.5 * td) * smooth(td / 0.35);
    pitch = FLARE_END * e * (Math.cos(5 * td) + 0.44 * Math.sin(5 * td));
    // Driving, it dives under braking and squats as it pulls away.
    const a = v * (g.vAt(Math.min(g.P, p + 0.5)) - g.vAt(p - 0.5));
    pitch += Math.max(-4, Math.min(4, a * 0.7)) * (1 - smooth(air / 10)) * smooth(td / 1.2);
    pitch += upPitch(air);
    work = Math.max(DRIVE_WASH, Math.exp(-1.6 * td), smooth((p - g.up + 10) / 12));
  }
  // Off the road it's hanging on its fans, and never quite still.
  const ph = fr(seed, 'ph') * 7;
  if (rise > 0) bank = 2.4 * smooth(rise / 12) * Math.sin(u * 1.7 + ph);
  dip += 0.08 * Math.sin(u * 2.6 + ph);
  const alt = STREET.RIDE_FT + rise + dip;
  const onLane = rise < 2;                 // low enough to hit somebody
  const cls = pickClass(lane, fr(seed, 'cls'));
  const livery = liveryFor(cls, fr(seed, 'paint'));
  return {
    id: 'st_' + lane.id + '_' + slot + '_' + n,
    // run: metres along the whole pass, which only ever grows; a held car's follower measures its clock by it
    street: 1, x, y, alt, hdg, ias: v, run: p, bank, pitch, vs: 0, wash: washOf(rise, work),
    band: onLane ? 'street' : 'low', onGround: false, onLane, air, arriving, hullPct: 100, cls, reg: 'CW-' + String(hash(seed) % 900 + 100),
    ...(livery ? { livery: { base: livery.base, trim: livery.trim, pattern: livery.pattern, finish: livery.finish, variant: livery.variant, ...(livery.parts ? { parts: livery.parts } : {}) } } : {}),
  };
}

// Every car near tile (x, y) within `range` tiles (Chebyshev), nearest first, at most `cap`.
export function streetTrafficNear(lanes, x, y, range, now, hour, cap = 12) {
  const out = [];
  for (const lane of lanes || []) {
    const b = geo(lane).box;
    if (x < b[0] - range || x > b[2] + range || y < b[1] - range || y > b[3] + range) continue;
    for (let i = 0; i < Math.max(1, lane.slots || 1); i++) {
      const c = streetSlot(lane, i, now, hour);
      if (!c) continue;
      const d = Math.max(Math.abs(c.x - x), Math.abs(c.y - y));
      if (d <= range) { c._d = d; out.push(c); }
    }
  }
  out.sort((a, b) => a._d - b._d);
  if (out.length > cap) out.length = cap;
  for (const c of out) delete c._d;
  return out;
}

// ── HELD UP BY SOMEBODY IN THE LANE ──
// A street car stops for what's in its lane: a player's car or rig, a player on foot, or a pedestrian on
// the zebra. It eases to a stop behind them, honks, waits, then hops over and catches up with where its
// clock says it should be.
//
// Where it would stop is worked out from where its clock has it and where the obstacle is, with no
// memory (the target). Whether it CAN stop there is the follower's (`follow`): a car that's seen
// somebody in good time brakes onto the target exactly, at about two thirds of a g; one that has
// somebody step out in front of it brakes as hard as it can (BRAKE.HARD) and may still reach them, and
// then it hits them, slower. Without a follower the car is the target, which is what the gates measure.
//
// x is how far the car's clock has carried it past the point where it should have stopped. The target is
// `lag` metres back along its lane from its clock position:
//   x < -EASE      not reached it yet: lag 0
//   -EASE..0       easing to a stop: lag = (x + EASE)^2 / (2 EASE), its speed falling to 0
//   0..WAIT·v      stopped, honking: lag = x + EASE/2
//   past that      over the top, pulling away to CATCH times its speed, until it eases back onto its clock
// WAIT·v is at the lane's cruise speed, not the car's speed now: its clock slows at a zebra and a wait
// measured by that jumped about. EASE is 26 m, so a car at cruise brakes at v²/EASE, 6.5 m/s².
//
// STOP_M is how far behind a vehicle it stops; WALK_STOP_M behind somebody on foot, a couple of metres
// off its bumper. A vehicle holds a car anywhere across the lane (LANE_HALF_M from the centreline), a
// walker only in the car's own path (WALK_HALF_M either side of it). The first honk comes HONK_AFTER_S
// after it's stopped, then one every HONK_S.
export const HOLD = Object.freeze({ STOP_M: 8, WALK_STOP_M: 5, PULL_M: 26, MERGE_M: 24, CATCH: 1.5, RISE_M: 12, EASE_M: 26, WAIT_S: 5,
  HOP_FT: 14, LANE_HALF_M: 2.6, WALK_HALF_M: 1.6, SEE_M: 40, HONK_S: 2.5, HONK_AFTER_S: 0.8 });
// The follower's limits, m/s². HARD is the most it can brake; GO how hard it pulls away to its target once
// that's ahead of it (somebody got out of the way); FOLLOW is the most the target itself asks for, which
// it always gets. UP_FT how fast its hop height may change, feet a second. A gap longer than RESET_S
// (a hidden tab, a car first seen) puts it on its target.
export const BRAKE = Object.freeze({ HARD: 8, GO: 3.5, FOLLOW: 12, UP_FT: 16, RESET_S: 0.5 });

// `obstacles`: [{ x, y, walker?, pid? }] in tiles: the player vehicles, and with `walker` the people on
// foot. `follow`: a Map the caller keeps (car id -> its follower), with `now` in ms; leave it out for the
// target alone. Returns the car moved back (a copy), or the car itself when nothing holds it.
//   held   it's stopped, waiting
//   honk   a key that changes once per honk while it is
//   hop    it's up and going over
//   brake  it's braking as hard as it can and won't stop where it wanted to (a key, once per pass)
//   by     the obstacle it's held for
export function streetHold(c, obstacles, follow = null, now = 0) {
  // On the lane, or climbing off its far end (its clock runs on while it waits, and a short lane can
  // carry it past the end); never on the way in.
  if (!c) return c;
  const st = follow ? follow.get(c.id) : null;
  if (c.arriving) {
    if (follow) follow.set(c.id, { L: 0, v: c.ias, T: 0, run: c.run, t: now, up: 0, brake: false, bn: 0 });
    return c;
  }
  // Free and nothing in its way: on its clock. A follower is kept even then, so one that comes on
  // somebody knows it was doing its clock's speed, not that it's only now been seen.
  if ((!obstacles || !obstacles.length) && !(st && (st.L > 0.01 || st.up > 0.01))) {
    if (follow) follow.set(c.id, { L: 0, v: c.ias, T: 0, run: c.run, t: now, up: 0, brake: false, bn: st?.bn || 0 });
    return c;
  }
  const r = c.hdg * Math.PI / 180, sn = Math.sin(r), cs = Math.cos(r), v = c.ias;
  const E = HOLD.EASE_M, W = HOLD.WAIT_S * STREET.CRUISE, U = HOLD.PULL_M, M = HOLD.MERGE_M, K = HOLD.CATCH, L0 = W + E / 2;
  // after the wait, clock metres until it's caught up: the pull-away, the catching up, the merge
  const PAY = U + (L0 + U * (1 - K / 2) - (K - 1) * M / 2) / (K - 1) + M;
  let best = null;
  for (const o of obstacles || []) {
    const dx = (o.x - c.x) * TILE_M, dy = (o.y - c.y) * TILE_M;
    const f = dx * sn - dy * cs, lat = dx * cs + dy * sn;   // lat from the car's own line
    if (o.walker ? Math.abs(lat) > HOLD.WALK_HALF_M : Math.abs(lat + STREET.SIDE_M) > HOLD.LANE_HALF_M) continue;
    const x = (o.walker ? HOLD.WALK_STOP_M : HOLD.STOP_M) - E / 2 - f;   // so a stopped car is STOP_M behind it
    // Ahead of it and within sight, or behind it but still inside this hold's span.
    if (x < -HOLD.SEE_M || x > W + PAY) continue;
    if (!best || x > best.x) best = { x, f, o };
  }
  const x = best ? best.x : -Infinity;
  // The target. `go` is its drawn speed as a multiple of its clock's: 1 free, 0 stopped, CATCH catching up.
  let lag = 0, go = 1, held = false, hop = false;
  if (x <= -E) lag = 0;
  else if (x < 0) { lag = (x + E) * (x + E) / (2 * E); go = -x / E; }
  else if (x < W) { lag = x + E / 2; go = 0; held = true; }
  else {
    const y = x - W, left = PAY - y;   // left: clock metres until it's caught up
    if (y < U) { lag = L0 + y - K * y * y / (2 * U); go = K * y / U; }
    else if (left > M) { lag = (K - 1) * (left - M / 2); go = K; }
    else { lag = (K - 1) * Math.max(0, left) ** 2 / (2 * M); go = 1 + (K - 1) * Math.max(0, left) / M; }
    hop = lag > 0;
  }
  // How high it's going over: straight up off the road as its wait runs out (RISE_M of clock before and
  // after), forward over it, and down once it's well past. fv is how far the obstacle is ahead of the
  // drawn car.
  const hopAt = (L) => {
    if (!best) return { up: 0, k: 0 };
    const fv = best.f + L, rise = smooth((x - W + HOLD.RISE_M) / (2 * HOLD.RISE_M)), fall = smooth((-4 - fv) / 24);
    return { up: HOLD.HOP_FT * rise * (1 - fall), k: Math.max(rise * (1 - rise), fall * (1 - fall)), pitch: 20 * rise * (1 - rise) + 16 * fall * (1 - fall) };
  };
  // The follower: where it's really drawn, `L` metres back, at `vd` m/s.
  let L = lag, vd = v * go, braking = false, bn = 0, hp = hopAt(lag), up = hp.up;
  if (follow) {
    const dt = st ? (now - st.t) / 1000 : 0;
    if (st && dt > 0 && dt <= BRAKE.RESET_S && Number.isFinite(c.run) && Number.isFinite(st.run)) {
      const clock = Math.max(0, c.run - st.run);   // metres its clock went
      const lo = Math.max(0, st.v - BRAKE.HARD * dt);
      if (st.L > lag + 0.05) {
        // Behind its target (whoever held it got out of the way): pull away to it and ease onto it.
        const vt = (clock - (lag - st.T)) / dt, want = Math.max(0, vt) + Math.sqrt(2 * BRAKE.GO * (st.L - lag));
        vd = Math.max(lo, Math.min(want, st.v + BRAKE.GO * dt));
        L = st.L + clock - vd * dt;
        if (L < lag) { L = lag; vd = Math.max(0, (clock - (lag - st.L)) / dt); }
      } else {
        // On it or ahead of it: exactly onto it if that's a stop it can make, else as hard as it can.
        const want = (clock - (lag - st.L)) / dt;
        vd = Math.max(lo, Math.min(want, st.v + BRAKE.FOLLOW * dt));
        braking = want < lo - 0.5 && vd > 2;
        L = st.L + clock - vd * dt;
      }
      // Its hop height moves no faster than its fans can lift it or let it down.
      const was = st.up || 0, step = BRAKE.UP_FT * dt;
      hp = hopAt(L);
      up = Math.max(was - step, Math.min(was + step, hp.up));
    } else hp = hopAt(L);
    // once it's started it's braking till it stops; `bn` counts the stops it's had to make that way
    if (st?.brake && vd > 0.5) braking = true;
    bn = (st?.bn || 0) + (braking && !st?.brake ? 1 : 0);
    follow.set(c.id, { L, v: vd, T: lag, run: c.run, t: now, up, brake: braking, bn });
  }
  if (!(L > 0) && !(up > 0)) return c;
  const k = L / TILE_M, free = 1 - smooth(L / (E / 2));
  // Its nose and its lean are its own, not the ones its clock has further up the street. Hard on the
  // brakes it dives.
  const out = { ...c, x: c.x - sn * k, y: c.y + cs * k, ias: vd, pitch: c.pitch * free - (braking ? 5 : 0), bank: c.bank * free };
  // Drawn back toward the lane: its height is where it's drawn, not where its clock is.
  if (c.air > 0) {
    out.air = Math.max(0, c.air - L);
    const was = riseFt(c.air), rise = riseFt(out.air);
    out.alt = c.alt - was + rise; out.pitch = upPitch(out.air);
    out.onLane = rise < 2; out.band = out.onLane ? 'street' : 'low'; out.wash = washOf(rise, out.air > 0 ? 1 : DRIVE_WASH);
  }
  // Stopped, where it meant to or past it: waiting, and honking once it's sat there a moment.
  if (held && vd < 0.3) {
    out.held = true;
    const n = Math.floor((x - HOLD.HONK_AFTER_S * STREET.CRUISE) / (HOLD.HONK_S * STREET.CRUISE));
    if (n >= 0) out.honk = c.id + ':' + n;
  }
  if (best) out.by = best.o;
  if (braking) out.brake = c.id + ':b' + bn;
  if (up > 0) {
    out.alt += up; out.pitch += hp.pitch || 0;
    out.wash = Math.max(out.wash, washOf(up, 4 * (hp.k || 0)));
  }
  if (hop || up > 1) out.hop = true;
  return out;
}

// Did a car run over the point (x, y) in tiles between `t0` and `t1` (ms)? The car is a box
// HALF_L_M by HALF_W_M swept along its lane; `bodyM` is the walker's own radius. Returns the car and
// its speed at the moment it reached them, or null. Sampled every 50 ms, which at cruise is 0.65 m,
// under the box's length, so nothing slips between samples.
export function streetHitAt(lanes, x, y, t0, t1, hour, bodyM = 0.35, obstacles = null) {
  let best = null;
  for (const lane of lanes || []) {
    const b = geo(lane).box;
    if (x < b[0] - 1 || x > b[2] + 1 || y < b[1] - 1 || y > b[3] + 1) continue;
    for (let i = 0; i < Math.max(1, lane.slots || 1); i++) {
      for (let t = t0; t <= t1; t += 50) {
        const c = streetHold(streetSlot(lane, i, t, hour), obstacles);
        if (!c || !c.onLane || c.hop || c.held) continue;   // in the air over your head, or stopped
        if (overlaps(c, x, y, bodyM)) {
          if (!best || t < best.t) best = { car: c, t, v: c.ias };
          break;
        }
      }
    }
  }
  return best;
}
function overlaps(c, x, y, bodyM) {
  const r = c.hdg * Math.PI / 180;
  const dx = (x - c.x) * TILE_M, dy = (y - c.y) * TILE_M;
  const fwd = dx * Math.sin(r) - dy * Math.cos(r), lat = dx * Math.cos(r) + dy * Math.sin(r);
  return Math.abs(fwd) <= STREET.HALF_L_M + bodyM && Math.abs(lat) <= STREET.HALF_W_M + bodyM;
}

// The server's sweep (plugins/streettraffic): every car near any of `walkers` ([{ x, y, id }] in tiles)
// from t0 to t1 ms, with the walkers and `vehicles` as what holds them up, and each car's follower stepped
// once through it. `follow` is the caller's Map, kept from one sweep to the next, so a car carries its
// braking over. A car hits only while it's still moving (over 1 m/s): one that stopped short, or is
// waiting, doesn't. Returns { hits: [{ walker, car, t, v }], held: [{ walker, car }] }, the first car to
// reach each walker and the cars stopped for one.
export function streetSweep(lanes, walkers, t0, t1, hour, vehicles = [], follow = new Map(), bodyM = 0.35) {
  const hits = new Map(), held = new Map();
  if (!walkers || !walkers.length) return { hits: [], held: [] };
  const obs = [...(vehicles || []), ...walkers.map((w) => ({ x: w.x, y: w.y, walker: 1, id: w.id }))];
  const R = (HOLD.SEE_M + 30) / TILE_M;
  const near = (c) => walkers.some((w) => Math.abs(w.x - c.x) < R && Math.abs(w.y - c.y) < R);
  for (const lane of lanes || []) {
    const b = geo(lane).box;
    if (!walkers.some((w) => w.x > b[0] - R && w.x < b[2] + R && w.y > b[1] - R && w.y < b[3] + R)) continue;
    for (let i = 0; i < Math.max(1, lane.slots || 1); i++) {
      for (let t = t0; t <= t1; t += 50) {
        let c = streetSlot(lane, i, t, hour);
        if (!c || !near(c)) continue;
        const st = follow.get(c.id);
        if (st && t <= st.t) continue;   // the last sweep already took it this far
        c = streetHold(c, obs, follow, t);
        if (!c.onLane || c.hop) continue;
        if (c.held && c.by && c.by.walker) held.set(c.id + '|' + c.by.id, { walker: walkers.find((w) => w.id === c.by.id), car: c });
        if (!(c.ias > 1)) continue;
        for (const w of walkers) if (!hits.has(w.id) && overlaps(c, w.x, w.y, bodyM)) hits.set(w.id, { walker: w, car: c, t, v: c.ias });
      }
    }
  }
  for (const [id, s] of follow) if (s.t < t1 - 5000) follow.delete(id);
  return { hits: [...hits.values()], held: [...held.values()] };
}

// The car's height above the ground in metres, for a caller that wants it.
export const streetRideM = () => STREET.RIDE_FT * FT_M;
