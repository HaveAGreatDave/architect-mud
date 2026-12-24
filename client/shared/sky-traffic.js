// SKY TRAFFIC: hover cars and hover bikes flying the sky lanes (docs/proposals/ambient-traffic.md).
//
// A car is arithmetic, like a flock in birds.js: where it is, which car it is, its paint and which
// way it's going are a pure function of its lane, its slot and the wall clock. Nothing is stored or
// sent. GLASS, the text game and the server ask the same functions and get the same car.
//
// The clock is Date.now() (with the server's offset on a client), never performance.now(), or a
// reload moves every car. The hour is the game hour, and the caller passes it in.
//
// This file knows nothing about Coldwater: lanes are content (content/sky_lanes/), baked into
// client/shared/sky-lanes.js by scripts/content/bake-sky-lanes.mjs. Pure: no DOM, no server.
//
// Not to be confused with client/shared/traffic.js, which is the street signals' phase.
import { LIVERIES } from './liveries.js';
import { TILE_M, FT_M } from './world-scale.js';
import { isHoverCraft } from './hover-bikes.js';

export const SKY_M_PER_TILE = TILE_M;         // the world's own metres per tile


// Cruise height by band, in feet above the ground. The flight system's bands by name.
export const SKY_BANDS = { low: 300, cruise: 750, high: 2000 };

// Cruise speed by class, m/s. A Hornet is quicker than a Wolverine; a light aircraft cruises fast
// and never lands on a city pad, so lanes only give it to rim-to-rim runs.
export const SKY_SPEED = { merlin: 42, regent: 44, wolverine: 38, hornet: 48, hedgehog: 50, swift: 54, courser: 47 };

// How much of a lane's traffic flies at each game hour, 0..1. Rush hours at 08 and 18, a floor in
// the small hours. One curve for every lane; a lane's own `busy` scales it.
const DENSITY = [0.12, 0.08, 0.06, 0.06, 0.08, 0.18, 0.4, 0.75, 1, 0.8, 0.6, 0.55,
  0.6, 0.55, 0.55, 0.6, 0.75, 0.95, 1, 0.8, 0.6, 0.45, 0.3, 0.2];
export function skyDensity(hour) {
  const h = (((Number.isFinite(hour) ? hour : 12) % 24) + 24) % 24, i = Math.floor(h), f = h - i;
  return DENSITY[i] + (DENSITY[(i + 1) % 24] - DENSITY[i]) * f;
}

// How far a pad end ramps from a standstill to cruise, at most; how hard a car pulls away over it on
// average (a short lane tops out slower instead of launching); how fast it climbs; and how long it
// sits on the pad before it lifts.
const RAMP_M = 420;
const RAMP_ACC = 3;             // m/s²
const CLIMB_FT_S = 26;
const PAD_DWELL_MS = 6000;

// A rim end runs on this many tiles past the lane's last point, climbing, so the car leaves the
// 26-tile window a GLASS view draws (sky-feed.js RANGE) before it stops existing: it goes off into
// the distance instead of vanishing over the last street.
const RIM_RUN_T = 32;
const RIM_CLIMB = 0.6;          // how much higher than the band it is by the end of the run
// How many cars are based at a pad on a pad-to-rim lane; the lane's other slots come in from the rim.
const PAD_BAYS = 2;
// Where a parked car stands round its pad, metres from the lane's end.
const PARK_R0 = 12, PARK_R1 = 40;

// FNV-1a with murmur3's finaliser: plain FNV clusters keys that differ in their last digit.
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const fr = (seed, k) => hash(seed + ':' + k) / 4294967296;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// A lane's geometry, measured once: segment lengths in metres and the running total.
const GEO = new WeakMap();
function geo(lane) {
  let g = GEO.get(lane);
  if (g) return g;
  const ends = lane.ends || ['rim', 'rim'], p = lane.points.slice();
  const runOn = (from, to) => {
    const dx = to[0] - from[0], dy = to[1] - from[1], d = Math.hypot(dx, dy) || 1;
    return [to[0] + (dx / d) * RIM_RUN_T, to[1] + (dy / d) * RIM_RUN_T];
  };
  const rim0 = ends[0] !== 'pad' && p.length > 1, rim1 = ends[1] !== 'pad' && p.length > 1;
  if (rim0) p.unshift(runOn(p[1], p[0]));
  if (rim1) p.push(runOn(p[p.length - 2], p[p.length - 1]));
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * SKY_M_PER_TILE);
  // The box the lane covers, in tiles, so a viewer far from it skips the lane in one test.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const L = cum[cum.length - 1], run = RIM_RUN_T * SKY_M_PER_TILE;
  g = { p, cum, L, box: [x0, y0, x1, y1], run0: rim0 ? run : 0, run1: rim1 ? run : 0 };
  GEO.set(lane, g);
  return g;
}

// Compass heading in degrees (0 north, 90 east) of a segment; y grows south.
const hdgOf = (a, b) => ((Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI) + 360) % 360;
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;

// Where along the lane distance s (metres) puts you: tiles, heading, how hard it's turning there
// (degrees of the corner times a bump over it).
// A corner is a curve from one leg to the next, not a point: the car swings through it and banks in and
// out, and neither its path nor its lean has a step in it.
const CORNER_M = 110;
function along(g, s) {
  const p = g.p, cum = g.cum;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  // The nearest corner, if s is on its curve.
  for (const v of [i - 1, i]) {
    if (v < 1 || v > p.length - 2) continue;
    const C = Math.min(CORNER_M, 0.45 * (cum[v] - cum[v - 1]), 0.45 * (cum[v + 1] - cum[v])), d = s - cum[v];
    if (Math.abs(d) >= C) continue;
    const A = p[v - 1], V = p[v], B = p[v + 1], m = C / SKY_M_PER_TILE;
    const la = Math.hypot(V[0] - A[0], V[1] - A[1]) || 1, lb = Math.hypot(B[0] - V[0], B[1] - V[1]) || 1;
    const ux = (V[0] - A[0]) / la, uy = (V[1] - A[1]) / la, wx = (B[0] - V[0]) / lb, wy = (B[1] - V[1]) / lb;
    // A quintic with three points on each leg, evenly spaced, so it leaves one leg and joins the other with
    // no turn on yet: a plain arc starts turning all at once. b0..b4 are its tangent's weights.
    const t = (d + C) / (2 * C), q = 1 - t, b0 = q ** 4, b1 = 4 * t * q ** 3, b2 = 3 * t * t * q * q, b3 = 4 * t ** 3 * q, b4 = t ** 4;
    const back = m * (q ** 5 + 3 * t * q ** 4 + 2 * t * t * q ** 3), on = m * (2 * t ** 3 * q * q + 3 * t ** 4 * q + t ** 5);
    const tu = b0 + b1 + b2, tw = b2 + b3 + b4, bump = 64 * (t * q) ** 3;
    return { x: V[0] - ux * back + wx * on, y: V[1] - uy * back + wy * on,
      hdg: hdgOf([0, 0], [ux * tu + wx * tw, uy * tu + wy * tw]), turn: angDiff(hdgOf(A, V), hdgOf(V, B)) * bump };
  }
  const a = p[i - 1], b = p[i], seg = cum[i] - cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / seg));
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, hdg: hdgOf(a, b), turn: 0 };
}

// A flight measured once per lane, class and way: how long it speeds up and slows down at a pad end, its
// cruise, its climb and how long it takes. At a rim end it's at cruise already.
function flightOf(g, v, pad0, pad1) {
  const pads = (pad0 ? 1 : 0) + (pad1 ? 1 : 0);
  const ramp = pads ? Math.min(RAMP_M, g.L / pads) : 0;
  const V = pads ? Math.min(v, Math.sqrt(2 * ramp * RAMP_ACC)) : v;
  const Ta = 2 * ramp / V;        // the ramp's speed is V·smooth(t / Ta), which covers V·Ta/2
  const T = pads * Ta + (g.L - pads * ramp) / V;
  return { V, Ta, T, ramp, pad0, pad1 };
}
// Metres along at `t` seconds into the flight, and the speed there.
const ramped = (x) => x * x * x - x * x * x * x / 2;   // the integral of smooth, 0 to x
function flown(g, f, t) {
  if (t <= 0) return { s: 0, v: f.pad0 ? 0 : f.V };
  if (t >= f.T) return { s: g.L, v: f.pad1 ? 0 : f.V };
  if (f.pad0 && t < f.Ta) return { s: f.V * f.Ta * ramped(t / f.Ta), v: f.V * smooth(t / f.Ta) };
  const left = f.T - t;
  if (f.pad1 && left < f.Ta) return { s: g.L - f.V * f.Ta * ramped(left / f.Ta), v: f.V * smooth(left / f.Ta) };
  return { s: (f.pad0 ? f.ramp : 0) + (t - (f.pad0 ? f.Ta : 0)) * f.V, v: f.V };
}

// Which class flies a pass: the lane's weights, drawn from u in 0..1. Only hover cars and hover
// bikes fly the lanes; a class that isn't one (an aircraft) is skipped, so a lane can't put a
// plane over the city.
function pickClass(lane, u) {
  const w = lane.classes || {};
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

// One slot's car at time `now`, or null if it isn't anywhere a view could see. The contact shape
// every GLASS view draws (plugins/flight/state.js airContact): tiles, feet, degrees, m/s.
//
// A two-way lane flies in pairs of periods: out from the car's home end, then back. A car based at a
// pad (every slot of a pad-to-pad lane, half at each end; PAD_BAYS on a pad-to-rim lane) is the same
// car every pair, and stands parked on its pad whenever it isn't flying, so nothing pops off a pad. A
// car homed on a rim is out past the rim run between trips, where no view draws it.
export function skySlot(lane, slot, now, hour) {
  const g = geo(lane);
  if (!(g.L > 0)) return null;
  const ends = lane.ends || ['rim', 'rim'];
  const pads = (ends[0] === 'pad' ? 1 : 0) + (ends[1] === 'pad' ? 1 : 0);
  const period = Math.max((lane.period_s || 300) * 1000, 1);
  const off = (fr(lane.id, 'off') + slot / Math.max(1, lane.slots || 1)) * period;
  const twoWay = lane.both !== false;
  const span = twoWay ? 2 * period : period;
  const n = Math.floor((now - off) / span), u2 = now - off - n * span;
  const leg = twoWay && u2 >= period ? 1 : 0, u = u2 - leg * period;
  // Which end the car lives at.
  let home;
  if (!twoWay) home = 0;
  else if (pads === 2) home = slot % 2;
  else if (pads === 1) {
    const pe = ends[0] === 'pad' ? 0 : 1;
    home = slot < PAD_BAYS ? pe : 1 - pe;
  } else home = fr(lane.id + ':' + slot + ':' + n, 'dir') < 0.5 ? 1 : 0;
  const based = ends[home] === 'pad' && twoWay;
  // A based car is one car; anyone else is a new car each trip.
  const who = based ? lane.id + ':' + slot : lane.id + ':' + slot + ':' + n;
  const seed = lane.id + ':' + slot + ':' + n;
  const cls = pickClass(lane, fr(who, 'cls'));
  const v = SKY_SPEED[cls] || 40;
  const hr = typeof hour === 'function' ? hour(seed) : hour;   // the hour this pair set off at (sky-feed.js), or just the hour
  const flies = fr(seed, 'fly') < skyDensity(hr) * (lane.busy ?? 1);
  // This leg runs from end `from` to end `to`.
  const from = leg === 0 ? home : 1 - home, to = 1 - from;
  const back = from === 1;
  const pad0 = ends[from] === 'pad', pad1 = ends[to] === 'pad';
  const dwell0 = pad0 ? PAD_DWELL_MS : 0;
  const f = flightOf(g, v, pad0, pad1);
  const T = dwell0 + f.T * 1000 + (pad1 ? PAD_DWELL_MS : 0);
  let t;                                          // seconds into the flight
  if (!flies || T > period) {
    // Not flying this pair: a based car stands parked at home (the start of leg 0, the end of leg 1).
    if (!based) return null;
    t = leg === 0 ? 0 : f.T;
  } else {
    t = Math.max(0, Math.min(f.T, (u - dwell0) / 1000));
    // Done: on a pad it stays parked there until the next leg; past a rim run it's gone.
    if (u > T && !pad1) return null;
  }
  const fl = flown(g, f, t), left = f.T - t;
  const s = back ? g.L - fl.s : fl.s;
  const at = along(g, s);
  let hdg = back ? (at.hdg + 180) % 360 : at.hdg;
  // It stands on a pad the way it came in, and swings round to go as it comes up off it.
  if (pad0) hdg = (hdg + 180 * (1 - smooth((t - 0.6) / 3.6))) % 360;
  // Height: up off the pad ahead of the run, the band, and down again behind it, as long as the band
  // takes to climb; a lane too short to reach its band tops out lower. Climbing off along a rim run.
  const band = (SKY_BANDS[lane.band] ?? SKY_BANDS.low) * (0.9 + 0.2 * fr(who, 'alt'));
  const Tc = Math.max(1, Math.min(Math.max(f.Ta, band / CLIMB_FT_S), f.T / Math.max(1, pads)));
  const ku = pad0 ? smooth(t / Tc) : 1, kd = pad1 ? smooth(left / Tc) : 1, k = Math.min(ku, kd);
  const top = pads ? Math.min(band, CLIMB_FT_S * Tc) : band;
  let lift = 1;
  if (g.run0) lift += RIM_CLIMB * smooth(1 - s / g.run0);
  if (g.run1) lift += RIM_CLIMB * smooth(1 - (g.L - s) / g.run1);
  const alt = top * k * lift;
  const onGround = (pad0 && t <= 0) || (pad1 && left <= 0);
  // The nose: down to pull away, and reared back to brake as it comes in over the pad, level to touch.
  const xu = pad0 ? t / f.Ta : 9, xd = pad1 ? left / f.Ta : 9;
  const pitch = onGround ? 0 : 14 * smooth(xd / 0.2) * (1 - smooth((xd - 0.25) / 0.6))
    - 7 * smooth((xu - 0.08) / 0.25) * (1 - smooth((xu - 0.5) / 0.5));
  const bank = onGround ? 0 : 26 * Math.tanh((back ? -at.turn : at.turn) * 0.6 / 26)
    + 1.6 * smooth(alt / 12) * (1 - smooth((alt - 60) / 120)) * Math.sin(now / 600 % (Math.PI * 2) + fr(who, 'ph') * 7);
  // Its fans on the pad, 0..1 (glass/hover-dust.js): spooling before it lifts, dying off after it's down.
  const spool = !flies || T > period ? 0 : pad0 && t === 0 ? smooth((u / 1000 - dwell0 / 1000 + 1.5) / 1.5)
    : pad1 && left === 0 ? 1 - smooth((u / 1000 - dwell0 / 1000 - f.T) / 1.5) : 1;
  const wash = spool * (1 - smooth((alt - 4) / 40));
  // A car near a pad stands off to its own spot round it, so a pad's cars don't stack; the offset
  // shrinks to nothing as it climbs onto the lane.
  // A ridden lane's one bike has the pad to itself and stands on it, where its rider waits.
  let x = at.x, y = at.y;
  if (k < 1 && !lane.rider) {
    const ang = fr(who, 'bay') * Math.PI * 2, r = (PARK_R0 + (PARK_R1 - PARK_R0) * fr(who, 'bayr')) / SKY_M_PER_TILE;
    x += Math.cos(ang) * r * (1 - k); y += Math.sin(ang) * r * (1 - k);
  }
  // Somebody's own bike is one bike, so it keeps the default paint (the first in the list) run after run.
  const livery = liveryFor(cls, lane.rider ? 0 : fr(who, 'paint'));
  // A lane with a named rider (`rider`, baked from the NPC's file) is one person's own bike: flying, it carries
  // them, dressed for the ride, so GLASS seats them on the saddle; parked, it says it's empty, so nobody sits on it.
  const rider = lane.rider ? (onGround ? { empty: 1 } : { rider: lane.rider }) : null;
  return {
    id: 'sky_' + (based ? lane.id + '_' + slot : lane.id + '_' + slot + '_' + n),
    sky: 1,
    x, y, alt, hdg, ias: fl.v, bank, pitch, vs: 0, wash,
    band: onGround ? 'ground' : lane.band, onGround,
    hullPct: 100, cls, reg: 'CW-' + String(hash(who) % 900 + 100),
    ...(livery ? { livery: { base: livery.base, trim: livery.trim, pattern: livery.pattern, finish: livery.finish, variant: livery.variant, ...(livery.parts ? { parts: livery.parts } : {}) } } : {}),
    ...rider,
  };
}

// Is a ridden lane's rider out on the bike at `now`? Its one craft is slot 0, based on the pad at the lane's first
// end: out from the moment it lifts off until it's back down on the pad, away past the rim included. The server
// takes the rider out of the world for exactly that time (plugins/skyriders), so nobody stands beside a bike that
// is flying with them on it.
export function skyRiderOut(lane, now, hour) {
  const c = skySlot(lane, 0, now, hour);
  return !c || !c.onGround;
}

// Every car flying near tile (x, y) within `range` tiles (Chebyshev, as worldContactsNear), at most
// `cap` of them, nearest first. Cars parked on a pad have their own budget, `parkCap`, so a busy
// pad never crowds the flying ones out.
export function skyTrafficNear(lanes, x, y, range, now, hour, cap = 8, parkCap = 8) {
  const out = [], parked = [];
  for (const lane of lanes || []) {
    const b = geo(lane).box;
    if (x < b[0] - range || x > b[2] + range || y < b[1] - range || y > b[3] + range) continue;
    const slots = Math.max(1, lane.slots || 1);
    for (let i = 0; i < slots; i++) {
      const c = skySlot(lane, i, now, hour);
      if (!c) continue;
      const d = Math.max(Math.abs(c.x - x), Math.abs(c.y - y));
      if (d <= range) { c._d = d; (c.onGround ? parked : out).push(c); }
    }
  }
  const near = (a, b) => a._d - b._d;
  out.sort(near); parked.sort(near);
  if (out.length > cap) out.length = cap;
  if (parked.length > parkCap) parked.length = parkCap;
  const all = out.concat(parked);
  for (const c of all) delete c._d;
  return all;
}

// Metres between a point and a car, for collisions (phase 2). `alt` in feet.
export function skyGapM(c, x, y, altFt) {
  const dx = (c.x - x) * SKY_M_PER_TILE, dy = (c.y - y) * SKY_M_PER_TILE, dz = (c.alt - altFt) * FT_M;
  return Math.hypot(dx, dy, dz);
}
