// STREET TRAFFIC: hover cars driving the street kit's licensed lane (docs/proposals/ambient-traffic.md,
// phase 3).
//
// The sky lanes' rule on the ground: a car is a pure function of its lane, its slot and the wall clock.
// Nothing is stored or sent. GLASS draws the cars from this file, and the server (plugins/streettraffic)
// asks the same functions where a car was over the last second to decide whether it hit a walker.
//
// A car never stops for anybody. It slows at the block's zebra on a timetable, and that's all; the lane
// is licensed, and somebody standing in it gets hit. That keeps every client and the server agreeing
// on where every car is without a message.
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
  AIR_FT: 350,       // how high it is at the far end of the climb, over the roofs
});

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const fr = (seed, k) => hash(seed + ':' + k) / 4294967296;

// A lane measured once: the running length, the box, the crossings as distances along it, and a table
// of time against distance so a car that slows at a zebra is still a function of the clock.
const GEO = new WeakMap();
const STEP_M = 1;
function geo(lane) {
  let g = GEO.get(lane);
  if (g) return g;
  const p = lane.points, cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * TILE_M);
  const L = cum[cum.length - 1];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cross = (lane.crossings || []).map(([cx, cy]) => sAt(p, cum, cx, cy)).filter((s) => s != null);
  // Speed at distance s: cruise, down to SLOW over SLOW_M either side of a zebra.
  const vAt = (s) => {
    let v = STREET.CRUISE;
    for (const c of cross) {
      const d = Math.abs(s - c);
      if (d < STREET.SLOW_M) v = Math.min(v, STREET.SLOW + (STREET.CRUISE - STREET.SLOW) * (d / STREET.SLOW_M));
    }
    return v;
  };
  // t[i] = seconds to reach i * STEP_M. Symmetric about each zebra, so it serves both directions:
  // a car going back reads the same table from the far end.
  const n = Math.max(1, Math.ceil(L / STEP_M)), t = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) t[i] = t[i - 1] + STEP_M / vAt((i - 0.5) * STEP_M);
  const pad = STREET.AIR_M / TILE_M;   // the climbs reach past the ends
  g = { cum, L, box: [x0 - pad, y0 - pad, x1 + pad, y1 + pad], cross, t, T: t[n], n, vAt, back: null };
  // The return direction needs the table from the other end; build it the same way.
  const tb = new Float64Array(n + 1);
  for (let i = 1; i <= n; i++) tb[i] = tb[i - 1] + STEP_M / vAt(L - (i - 0.5) * STEP_M);
  g.back = tb;
  GEO.set(lane, g);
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
// Distance travelled after `sec` seconds, off a time table.
function distOf(tt, n, sec) {
  if (sec <= 0) return 0;
  if (sec >= tt[n]) return n * STEP_M;
  let lo = 0, hi = n;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tt[m] <= sec) lo = m; else hi = m; }
  return (lo + (sec - tt[lo]) / ((tt[hi] - tt[lo]) || 1)) * STEP_M;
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

// Height in feet at `air` metres out past a lane's end: up fast near the end so it clears the
// buildings round a junction, then on up (1 - (1 - q)^2).
function liftFt(air) {
  const q = Math.max(0, Math.min(1, air / STREET.AIR_M));
  return Math.round(STREET.RIDE_FT + (STREET.AIR_FT - STREET.RIDE_FT) * (1 - (1 - q) * (1 - q)));
}

// Where one slot's car is at `now`, in tiles, with its speed in m/s and its heading, or null when the
// slot is empty. The contact shape GLASS draws, as skySlot's.
export function streetSlot(lane, slot, now, hour) {
  const g = geo(lane);
  if (!(g.L > 0)) return null;
  const period = Math.max((lane.period_s || 120) * 1000, 1);
  const off = (fr(lane.id, 'off') + slot / Math.max(1, lane.slots || 1)) * period;
  const n = Math.floor((now - off) / period), u = (now - off - n * period) / 1000;
  const seed = lane.id + ':' + slot + ':' + n;
  // The whole game hour, floored: the server's hour is whole and a client's may not be, and both must
  // agree on whether a car is there to hit you.
  if (fr(seed, 'drive') >= skyDensity(Math.floor(Number.isFinite(hour) ? hour : 12)) * (lane.busy ?? 1)) return null;
  const back = fr(seed, 'dir') < 0.5;
  const tt = back ? g.back : g.t;
  // A pass: the descent onto the lane, the lane, the climb off it.
  const tAir = STREET.AIR_M / STREET.CRUISE;
  if (u > tt[g.n] + 2 * tAir || (tt[g.n] + 2 * tAir) * 1000 > period) return null;
  let d, air = 0;                          // air: metres out past the end, 0 on the lane
  if (u < tAir) { air = STREET.AIR_M - u * STREET.CRUISE; d = 0; }
  else if (u > tAir + tt[g.n]) { d = g.L; air = (u - tAir - tt[g.n]) * STREET.CRUISE; }
  else d = distOf(tt, g.n, u - tAir);
  const s = back ? g.L - d : d;
  const at = along(lane, g, s);
  const hdg = back ? (at.hdg + 180) % 360 : at.hdg;
  // To its own right of the centreline: heading h's right is (cos h, sin h) in x east, y south.
  const r = hdg * Math.PI / 180, side = STREET.SIDE_M / TILE_M;
  let x = at.x + Math.cos(r) * side, y = at.y + Math.sin(r) * side;
  // Out past an end, straight along the heading: behind the car on the way in, ahead on the way out.
  const arriving = u < tAir;
  if (air > 0) { const k = (arriving ? -air : air) / TILE_M; x += Math.sin(r) * k; y -= Math.cos(r) * k; }
  // Up fast near the end so it clears the buildings round a junction, then on up: 1-(1-k)^2.
  const alt = liftFt(air);
  const v = air > 0 ? STREET.CRUISE : g.vAt(s);
  const cls = pickClass(lane, fr(seed, 'cls'));
  const livery = liveryFor(cls, fr(seed, 'paint'));
  return {
    id: 'st_' + lane.id + '_' + slot + '_' + n,
    street: 1, x, y, alt, hdg: Math.round(hdg), ias: Math.round(v * 10) / 10, bank: 0,
    pitch: air > 0 ? (arriving ? -8 : 10) * (1 - air / STREET.AIR_M * 0.5) : 0, vs: 0,
    band: air > 0 ? 'low' : 'street', onGround: false, onLane: air === 0, air, arriving, hullPct: 100, cls, reg: 'CW-' + String(hash(seed) % 900 + 100),
    ...(livery ? { livery: { base: livery.base, trim: livery.trim, pattern: livery.pattern, finish: livery.finish, variant: livery.variant } } : {}),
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

// ── HELD UP BY A PLAYER'S VEHICLE ──
// A street car runs pedestrians down but not another vehicle. One that comes up on a player's car or
// rig in its lane eases to a stop behind it, honks, waits, then hops over it and catches up with
// where its clock says it should be. Worked out from where it would be and where the vehicle is, no
// memory, so the server gets the same answer and won't hit a walker with a car that's waiting.
//
// x is how far the car's clock has carried it past the point where it should have stopped. The car is
// drawn `lag` metres back along its lane from its clock position:
//   x < -EASE      not reached it yet: lag 0
//   -EASE..0       easing to a stop: lag = (x + EASE)^2 / (2 EASE), its speed falling to 0
//   0..WAIT·v      stopped, honking: lag = x + EASE/2
//   past that      over the top at twice its speed until lag is 0 again
export const HOLD = Object.freeze({ STOP_M: 8, EASE_M: 12, WAIT_S: 5, HOP_FT: 14, LANE_HALF_M: 2.6, SEE_M: 40, HONK_S: 2.5 });

// `obstacles`: [{ x, y }] in tiles, the player vehicles near. Returns the car moved back (a copy), or
// the car itself when nothing holds it. `held` is set while it's stopped, `honk` is a key that changes
// once per honk while it is, and `hop` while it's going over.
export function streetHold(c, obstacles) {
  // On the lane, or climbing off its far end (its clock runs on while it waits, and a short lane can
  // carry it past the end); never on the way in.
  if (!c || c.arriving || !obstacles || !obstacles.length) return c;
  const r = c.hdg * Math.PI / 180, sn = Math.sin(r), cs = Math.cos(r), v = Math.max(1, c.ias);
  let best = null;
  for (const o of obstacles) {
    const dx = (o.x - c.x) * TILE_M, dy = (o.y - c.y) * TILE_M;
    const f = dx * sn - dy * cs, lat = dx * cs + dy * sn + STREET.SIDE_M;   // lat from the centreline
    if (Math.abs(lat) > HOLD.LANE_HALF_M) continue;
    const x = HOLD.STOP_M - HOLD.EASE_M / 2 - f;   // so a stopped car is STOP_M behind it
    // Ahead of it and within sight, or behind it but still inside this hold's span.
    if (x < -HOLD.SEE_M || x > 2 * HOLD.WAIT_S * v + HOLD.EASE_M) continue;
    if (!best || x > best.x) best = { x, f };
  }
  if (!best) return c;
  const E = HOLD.EASE_M, W = HOLD.WAIT_S * v, x = best.x;
  let lag = 0, held = false, hop = false;
  if (x <= -E) lag = 0;
  else if (x < 0) lag = (x + E) * (x + E) / (2 * E);
  else if (x < W) { lag = x + E / 2; held = true; }
  else { lag = Math.max(0, W + E / 2 - (x - W)); hop = lag > 0; }
  if (!(lag > 0)) return c;
  const k = lag / TILE_M;
  const out = { ...c, x: c.x - sn * k, y: c.y + cs * k };
  // Drawn back toward the lane: its height is where it's drawn, not where its clock is.
  if (c.air > 0) { out.air = Math.max(0, c.air - lag); out.alt = liftFt(out.air); out.onLane = out.air === 0; out.band = out.onLane ? 'street' : 'low'; out.pitch = out.onLane ? 0 : c.pitch; }
  if (held) { out.held = true; out.honk = c.id + ':' + Math.floor(x / (HOLD.HONK_S * v)); out.ias = 0; }
  if (hop) {
    // Over the vehicle: up as it closes on it, down once past. fv is the vehicle ahead of the drawn car.
    const fv = best.f + lag, b = Math.max(0, 1 - Math.abs(fv) / 10);
    out.alt = Math.round(out.alt + HOLD.HOP_FT * Math.sin(b * Math.PI / 2));
    out.hop = true; out.ias = Math.round(v * 2 * 10) / 10;
  }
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
        const r = c.hdg * Math.PI / 180;
        const dx = (x - c.x) * TILE_M, dy = (y - c.y) * TILE_M;
        const fwd = dx * Math.sin(r) - dy * Math.cos(r), lat = dx * Math.cos(r) + dy * Math.sin(r);
        if (Math.abs(fwd) <= STREET.HALF_L_M + bodyM && Math.abs(lat) <= STREET.HALF_W_M + bodyM) {
          if (!best || t < best.t) best = { car: c, t, v: c.ias };
          break;
        }
      }
    }
  }
  return best;
}

// The car's height above the ground in metres, for a caller that wants it.
export const streetRideM = () => STREET.RIDE_FT * FT_M;
