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
export const SKY_SPEED = { merlin: 42, wraith: 44, wolverine: 38, hornet: 48, hedgehog: 50 };

// How much of a lane's traffic flies at each game hour, 0..1. Rush hours at 08 and 18, a floor in
// the small hours. One curve for every lane; a lane's own `busy` scales it.
const DENSITY = [0.12, 0.08, 0.06, 0.06, 0.08, 0.18, 0.4, 0.75, 1, 0.8, 0.6, 0.55,
  0.6, 0.55, 0.55, 0.6, 0.75, 0.95, 1, 0.8, 0.6, 0.45, 0.3, 0.2];
export function skyDensity(hour) {
  const h = (((Number.isFinite(hour) ? hour : 12) % 24) + 24) % 24, i = Math.floor(h), f = h - i;
  return DENSITY[i] + (DENSITY[(i + 1) % 24] - DENSITY[i]) * f;
}

// How far a pad end ramps from the ground to the band, and how long a car sits on the pad.
const RAMP_M = 420;
const PAD_DWELL_MS = 6000;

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
  const p = lane.points, cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) * SKY_M_PER_TILE);
  // The box the lane covers, in tiles, so a viewer far from it skips the lane in one test.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  g = { cum, L: cum[cum.length - 1], box: [x0, y0, x1, y1] };
  GEO.set(lane, g);
  return g;
}

// Compass heading in degrees (0 north, 90 east) of a segment; y grows south.
const hdgOf = (a, b) => ((Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI) + 360) % 360;
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;

// Where along the lane distance s (metres) puts you: tiles, heading, and the turn rate there.
function along(lane, g, s) {
  const p = lane.points, cum = g.cum;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const a = p[i - 1], b = p[i], seg = cum[i] - cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - cum[i - 1]) / seg));
  let hdg = hdgOf(a, b), turn = 0;
  // Round the corners: within CORNER_M of a vertex the heading eases from one leg to the next, and
  // the car banks into it.
  const CORNER_M = 60;
  if (i < p.length - 1 && cum[i] - s < CORNER_M) {
    const d = angDiff(hdg, hdgOf(b, p[i + 1])), k = 1 - (cum[i] - s) / CORNER_M;
    hdg += d * 0.5 * smooth(k); turn = d;
  } else if (i > 1 && s - cum[i - 1] < CORNER_M) {
    const d = angDiff(hdgOf(p[i - 2], a), hdg), k = 1 - (s - cum[i - 1]) / CORNER_M;
    hdg -= d * 0.5 * smooth(k); turn = d;
  }
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, hdg: (hdg + 360) % 360, turn };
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

// One slot's pass at time `now`, or null if the slot isn't flying. The contact shape every GLASS view
// draws (plugins/flight/state.js airContact): tiles, feet, degrees, m/s.
export function skySlot(lane, slot, now, hour) {
  const g = geo(lane);
  if (!(g.L > 0)) return null;
  const ends = lane.ends || ['rim', 'rim'];
  const pads = (ends[0] === 'pad' ? 1 : 0) + (ends[1] === 'pad' ? 1 : 0);
  const period = Math.max((lane.period_s || 300) * 1000, 1);
  const off = (fr(lane.id, 'off') + slot / Math.max(1, lane.slots || 1)) * period;
  const n = Math.floor((now - off) / period), u = now - off - n * period;
  const seed = lane.id + ':' + slot + ':' + n;
  if (fr(seed, 'fly') >= skyDensity(hour) * (lane.busy ?? 1)) return null;
  const cls = pickClass(lane, fr(seed, 'cls'));
  const v = SKY_SPEED[cls] || 40;
  // A pass: sit on the first pad, fly the lane, sit on the last. Past that the slot is empty until
  // its next pass.
  const dwell0 = ends[0] === 'pad' ? PAD_DWELL_MS : 0;
  const T = dwell0 + (g.L / v) * 1000 + (ends[1] === 'pad' ? PAD_DWELL_MS : 0);
  if (u > T || T > period) return null;
  const back = lane.both !== false && fr(seed, 'dir') < 0.5;
  const s0 = Math.max(0, Math.min(g.L, ((u - dwell0) / 1000) * v));
  const s = back ? g.L - s0 : s0;
  const at = along(lane, g, s);
  const hdg = back ? (at.hdg + 180) % 360 : at.hdg;
  // Height: the band, eased down to the ground over RAMP_M at a pad end.
  const band = SKY_BANDS[lane.band] ?? SKY_BANDS.low;
  let k = 1;
  if (ends[0] === 'pad') k = Math.min(k, smooth(s / RAMP_M));
  if (ends[1] === 'pad') k = Math.min(k, smooth((g.L - s) / RAMP_M));
  const alt = Math.round(band * k * (0.9 + 0.2 * fr(seed, 'alt')));
  const climbing = k < 1 && k > 0;
  const onGround = alt < 3;
  const ias = onGround ? 0 : Math.round(v * (pads ? 0.35 + 0.65 * k : 1));
  const bank = onGround ? 0 : Math.max(-28, Math.min(28, (back ? -at.turn : at.turn) * 0.4));
  const livery = liveryFor(cls, fr(seed, 'paint'));
  return {
    id: 'sky_' + lane.id + '_' + slot + '_' + n,
    sky: 1,
    x: at.x, y: at.y, alt, hdg: Math.round(hdg), ias, bank: Math.round(bank),
    pitch: climbing ? (((s < g.L / 2) !== back) ? 6 : -4) : 0, vs: 0,
    band: onGround ? 'ground' : lane.band, onGround,
    hullPct: 100, cls, reg: 'CW-' + String(hash(seed) % 900 + 100),
    ...(livery ? { livery: { base: livery.base, trim: livery.trim, pattern: livery.pattern, finish: livery.finish, variant: livery.variant } } : {}),
  };
}

// Every car flying near tile (x, y) within `range` tiles (Chebyshev, as worldContactsNear), at most
// `cap` of them, nearest first.
export function skyTrafficNear(lanes, x, y, range, now, hour, cap = 8) {
  const out = [];
  for (const lane of lanes || []) {
    const b = geo(lane).box;
    if (x < b[0] - range || x > b[2] + range || y < b[1] - range || y > b[3] + range) continue;
    const slots = Math.max(1, lane.slots || 1);
    for (let i = 0; i < slots; i++) {
      const c = skySlot(lane, i, now, hour);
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

// Metres between a point and a car, for collisions (phase 2). `alt` in feet.
export function skyGapM(c, x, y, altFt) {
  const dx = (c.x - x) * SKY_M_PER_TILE, dy = (c.y - y) * SKY_M_PER_TILE, dz = (c.alt - altFt) * FT_M;
  return Math.hypot(dx, dy, dz);
}
