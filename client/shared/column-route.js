// THE COLUMN: the nine vehicles of the Wildblood war party, how they stand on the road, and
// Bracken's hounds in front of them. Pure: no DOM, no server, nothing kept between calls.
//
// Where the column IS lives on the server (plugins/column), because only the server knows this
// week's roads and only the server knows who the column is chasing. What's here is what both sides
// need: the table of vehicles, the arithmetic of a point on a road, and the hounds, which the
// renderer works out for itself from the stretch of road the Howl's contact carries (`way`).
//
// The design is docs/proposals/scarletwastes-rebuild.md.
import { MPH_MS, tileMph } from './world-scale.js';

// The dial speed that crosses one tile a second, the same number the player's own truck uses.
export const TILE_MPH = tileMph('road');
export const mphToTiles = (mph) => mph / TILE_MPH;
export const mphToMs = (mph) => +(mph * MPH_MS).toFixed(1);

// What the column cruises at, and what it does when it has lost the Howl and is running for home.
export const CRUISE_MPH = 60;
export const ROUT_MPH = 76;

// ── THE NINE ──────────────────────────────────────────────────────────────────
//
// `ahead` is tiles along the road in front of the Howl (negative is behind it) and `lane` which of
// the two lines on the right-hand side of the road it holds. `mph` is what it can do in a chase: a
// hunter catches most trucks and doesn't catch the fastest one, which is the race. `role` is what it
// does in a chase:
//
//   ram     runs you down and hits you
//   board   comes alongside once you've stopped, and its riders come through the door
//   lead    the Howl: never leaves the road
//   guard   stays with the Howl
//
// `variant` picks the mesh (content/vehicle_models/mesh_column.json `variants`).
export const VEHICLES = Object.freeze([
  { id: 'column_howl', variant: 'howl', name: 'the Howl', words: ['howl', 'rig', 'war rig'], hp: 900, mph: 60, ahead: 0, lane: 'in', role: 'lead', mass: 3 },
  { id: 'column_bike', variant: 'bike', name: 'the scout bike', words: ['bike', 'scout'], hp: 100, mph: 118, ahead: 4.4, lane: 'out', role: 'ram', mass: 0.3 },
  { id: 'column_hunter_1', variant: 'hunter', name: 'the first hunter', words: ['hunter', 'car', 'first hunter'], hp: 220, mph: 100, ahead: 2.9, lane: 'in', role: 'ram', mass: 0.8 },
  { id: 'column_hunter_2', variant: 'hunter', name: 'the second hunter', words: ['hunter', 'car', 'second hunter'], hp: 220, mph: 100, ahead: 3.1, lane: 'out', role: 'ram', mass: 0.8 },
  { id: 'column_drum', variant: 'drum', name: 'the drum wagon', words: ['drum', 'wagon', 'drums'], hp: 400, mph: 76, ahead: -2, lane: 'in', role: 'guard', mass: 1.8 },
  { id: 'column_cart', variant: 'cart', name: 'the Slake cart', words: ['cart', 'tanker', 'slake'], hp: 500, mph: 76, ahead: -3.7, lane: 'in', role: 'guard', mass: 2 },
  { id: 'column_pole_1', variant: 'pole', name: 'the first pole truck', words: ['pole', 'first pole'], hp: 260, mph: 92, ahead: -5.2, lane: 'in', role: 'board', mass: 1.2 },
  { id: 'column_pole_2', variant: 'pole', name: 'the second pole truck', words: ['pole', 'second pole'], hp: 260, mph: 92, ahead: -5.4, lane: 'out', role: 'board', mass: 1.2 },
  { id: 'column_runner', variant: 'runner', name: 'the hound-runner', words: ['runner', 'hound-runner', 'cage'], hp: 120, mph: 84, ahead: -6.7, lane: 'in', role: 'guard', mass: 0.4 },
]);
export const VEHICLE = Object.freeze(Object.fromEntries(VEHICLES.map((v) => [v.id, v])));

// The two lines, in tiles to the right of the road's middle. The void highway is nearly two tiles
// wide and a region's road is one, so there are two sets.
//
// ⚠ BOTH LINES ARE ON THE RIGHT. The column turns round in the road outside a gate and comes back
// past its own tail, so a vehicle on the left would drive through the Howl.
export const LANES = Object.freeze({
  void: { in: 0.2, out: 0.5 },
  region: { in: 0.16, out: 0.36 },
});

// ── A ROAD AS A LINE OF POINTS ────────────────────────────────────────────────
//
// `makePath` measures a polyline once; `pathPoint` reads a point off it. A closed path wraps, an open
// one stops at its ends.
export function makePath(points, closed = false) {
  const segs = [];
  let at = 0;
  const n = points.length;
  for (let i = 0; i < n - 1 + (closed ? 1 : 0); i++) {
    const a = points[i], b = points[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    segs.push({ x: a[0], y: a[1], ux: dx / len, uy: dy / len, len, at });
    at += len;
  }
  return { segs, L: at, closed };
}
function segIndex(path, s) {
  let lo = 0, hi = path.segs.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (path.segs[m].at <= s) lo = m; else hi = m - 1; }
  return lo;
}

// The lane is eased round each corner. Kept square to its own segment, a lane swings from one side of
// a corner to the other in one step, about a third of a tile where the road doubles back; so over the
// last CORNER tiles into a corner and the first out of it the right-hand vector is blended with the
// next segment's. Unnormalised, so a line cuts inside a bend and swings round the end of a U-turn.
const CORNER = 0.3;
/**
 * The point `s` tiles along, `lane` tiles to the right of travel, with the heading there (degrees, 0
 * north, clockwise). `out` is filled in place, so a caller on a frame allocates nothing.
 */
export function pathPoint(path, s, lane = 0, out = {}) {
  const { segs, L, closed } = path;
  if (!segs.length) { out.x = 0; out.y = 0; out.hdg = 0; return out; }
  s = closed ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
  const k = segIndex(path, s), seg = segs[k], d = Math.min(seg.len, s - seg.at);
  let fx = seg.ux, fy = seg.uy, hdg = Math.atan2(seg.ux, -seg.uy) * 180 / Math.PI;
  const end = Math.min(CORNER, seg.len / 2);
  const back = d < end, fwd = seg.len - d < end;
  const j = back ? k - 1 : fwd ? k + 1 : -1;
  const nb = back || fwd ? (closed ? segs[(j + segs.length) % segs.length] : segs[j]) : null;
  if (nb) {
    const w = 0.5 - 0.5 * Math.min(d, seg.len - d) / end;      // the neighbour's share: a half at the corner
    fx = seg.ux * (1 - w) + nb.ux * w; fy = seg.uy * (1 - w) + nb.uy * w;
    const nh = Math.atan2(nb.ux, -nb.uy) * 180 / Math.PI;
    let turn = back ? hdg - nh : nh - hdg;                     // the corner's own turn, into it
    turn = ((turn % 360) + 540) % 360 - 180;
    if (Math.abs(turn) > 179.5) turn = lane > 0 ? -180 : 180;  // a U-turn from the right-hand lane goes left
    hdg += (back ? -turn : turn) * w;
  }
  out.x = seg.x + seg.ux * d - fy * lane;
  out.y = seg.y + seg.uy * d + fx * lane;
  out.hdg = ((hdg % 360) + 360) % 360;
  return out;
}
// The nearest point on a path to (x, y): `{ s, d }`. Walks every segment, so it's for a sighting or a
// test, never for a frame.
export function nearestOn(path, x, y) {
  let s = 0, d = Infinity;
  for (const q of path.segs) {
    const u = Math.max(0, Math.min(q.len, (x - q.x) * q.ux + (y - q.y) * q.uy));
    const e = Math.hypot(x - (q.x + q.ux * u), y - (q.y + q.uy * u));
    if (e < d) { d = e; s = q.at + u; }
  }
  return { s, d };
}

// ── THE STRETCH OF ROAD A CONTACT CARRIES ─────────────────────────────────────
//
// The Howl's contact has `way`: the road from WAY_BACK tiles behind it to WAY_AHEAD in front, and how
// it's moving along it. That's all the hounds need, so nothing about them is on the wire.
//
//   { at, s, v, lane, stop, since, hold?, pts: [[x, y], …] }
//
//   at      the server instant it was worked out
//   s       where the Howl is along `pts`, in tiles
//   v       its speed, tiles a second
//   lane    the line it's holding, tiles right of the middle
//   stop    whether it's standing
//   since   seconds since it last pulled away
//   hold    where along `pts` it's about to stop, when that's in the stretch
export const WAY_BACK = 2, WAY_AHEAD = 5;
const r3 = (n) => Math.round(n * 1000) / 1000;
export function wayAt(path, s, { at, v, lane, stop, since, holdAt = null }) {
  const pts = [], p = {};
  const push = (d) => { pathPoint(path, d, 0, p); const l = pts[pts.length - 1]; if (!l || Math.hypot(p.x - l[0], p.y - l[1]) > 0.02) pts.push([r3(p.x), r3(p.y)]); };
  const a = s - WAY_BACK, b = s + WAY_AHEAD;
  push(a);
  // Every corner between the two ends, so the short line turns where the road does.
  const { segs, L, closed } = path;
  for (let k = closed ? Math.floor(a / L) : 0; k <= (closed ? Math.floor(b / L) : 0); k++) {
    for (const q of segs) { const c = q.at + (closed ? k * L : 0); if (c > a + 0.02 && c < b - 0.02) push(c); }
  }
  push(b);
  const out = { at, s: WAY_BACK, v: r3(v), lane, stop: !!stop, since: Math.round(since * 10) / 10, pts };
  if (holdAt != null && holdAt - s < WAY_AHEAD) out.hold = r3(WAY_BACK + holdAt - s);
  return out;
}

// ── BRACKEN'S HOUNDS ──────────────────────────────────────────────────────────
//
// A pack that runs out in front of the Howl. Each hound's place is its share of a fixed seed and the
// Howl's own way, so every seat draws the same dogs with nothing on the wire. They aren't vehicle
// contacts, because an animal isn't a vehicle (see the ⚠ in fauna-model-schema.js).
//
// ⚠ THEY RUN AHEAD ALONG THE ROAD, NOT AHEAD IN A STRAIGHT LINE, so a hound turns the corner before
// the rig does, and never cuts across ground the rigs don't drive.
//
// ⚠ AT A STOP THEY COME BACK AND LIE DOWN, AND THE MOVE INTO IT IS CONTINUOUS. A hound's distance
// ahead is held short of the stop the column is coming up to, so the pack gathers there as the Howl
// closes and stands waiting; once it stands, they lie down in front of it. When it pulls away the
// pack runs back out over HOUND_SPREAD_S. The cage on the hound-runner stays empty: the dogs run.
export const HOUND_SEED = 0x6b7a;
export const HOUND_COUNT_MIN = 4, HOUND_COUNT_MAX = 6;
export const HOUND_AHEAD = [1.1, 1.9];     // tiles along the road in front of the Howl, while running
export const HOUND_REST = [0.85, 1.25];    // ...and lying at a stop, clear of the plough
export const HOUND_SIDE = 0.07;            // the widest a hound's own line strays across the lane, tiles
export const HOUND_WEAVE = 0.035;          // how far it weaves about that line as it runs
export const HOUND_SPREAD_S = 9;           // seconds to run back out to the spread after a stop
export const HOUND_STRIDE_HZ = [2.1, 2.7]; // gallop strides a second, per hound
export const HOUND_SURGE = 0.06;           // tiles of surge either way along the road

// A hash of the seed and an index into [0, 1).
function h01(i, k) {
  let x = (HOUND_SEED * 374761393 + i * 668265263 + k * 2147483647) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
const lerp = (r, u) => r[0] + (r[1] - r[0]) * u;

// The pack, fixed by the seed: how many, and each one's spread, line, weave and stride.
export const HOUNDS = (() => {
  const n = HOUND_COUNT_MIN + Math.floor(h01(0, 0) * (HOUND_COUNT_MAX - HOUND_COUNT_MIN + 1));
  const out = [];
  for (let i = 0; i < n; i++) {
    // Stratified rather than free, so no two hounds share a place in the pack.
    out.push({
      id: 'hound_' + i,
      ahead: lerp(HOUND_AHEAD, (i + 0.2 + 0.6 * h01(i, 1)) / n),
      rest: lerp(HOUND_REST, (i + 0.2 + 0.6 * h01(i, 2)) / n),
      side: (h01(i, 3) * 2 - 1) * HOUND_SIDE,
      weaveW: (2 * Math.PI) / (5 + 6 * h01(i, 4)),     // a weave every 5 to 11 seconds
      weaveP: h01(i, 5) * 2 * Math.PI,
      surgeW: (2 * Math.PI) / (7 + 9 * h01(i, 6)),     // and it surges and drops back a little
      surgeP: h01(i, 7) * 2 * Math.PI,
      hz: lerp(HOUND_STRIDE_HZ, h01(i, 8)),
      strideP: h01(i, 9),
      lieTurn: (h01(i, 10) * 2 - 1) * 70,              // degrees off the road it lies facing
    });
  }
  return out;
})();

// The measured line of the way last asked about. A seat asks sixty times a second about one `way`
// object that changes once a second, so one slot is the whole cache.
let _wayOf = null, _wayPath = null;
const pathOf = (way) => { if (_wayOf !== way) { _wayOf = way; _wayPath = makePath(way.pts); } return _wayPath; };
// Where along its way the Howl is at `nowMs`, carried on from when the way was sent. Two seconds at
// most: past that the feed has stopped, and a pack running on into the distance is worse than one
// that has caught up with itself.
const COAST_S = 2;
export function leadOn(way, nowMs) {
  const dt = Math.max(-COAST_S, Math.min(COAST_S, (nowMs - way.at) / 1000));
  if (way.stop) return { s: way.s, since: 0, dt };
  let s = way.s + way.v * dt;
  if (way.hold != null) s = Math.min(s, way.hold);
  return { s, since: Math.max(0, way.since + dt), dt };
}

const _pt = {};
/**
 * Every hound at `nowMs` in front of the Howl whose contact carried `way`: `{ id, x, y, hdg, state,
 * stride, hz }`, with `hdg` in degrees, 0 north and clockwise like the rigs; `state` is 'run' while
 * the column drives, 'walk' (standing) while a hound waits at the stop it has reached and the Howl
 * hasn't, and 'lie' while the column stands; `stride` is the gallop's phase, 0 to 1. With no `way`
 * there are no hounds. `out`, when given, is filled in place and handed back.
 */
export function houndsAt(nowMs = Date.now(), out = [], way = null) {
  if (!way || !way.pts || way.pts.length < 2) { out.length = 0; return out; }
  const path = pathOf(way), LANE = way.lane ?? LANES.void.in;
  const lead = leadOn(way, nowMs), sec = nowMs / 1000;
  out.length = HOUNDS.length;
  for (let i = 0; i < HOUNDS.length; i++) {
    const H = HOUNDS[i];
    const o = out[i] || (out[i] = {});
    o.id = H.id; o.hz = H.hz;
    if (way.stop) {
      // Lying in front of the Howl, which stands at the stop.
      pathPoint(path, lead.s + H.rest, LANE + H.side, _pt);
      o.x = _pt.x; o.y = _pt.y; o.hdg = ((_pt.hdg + H.lieTurn) % 360 + 360) % 360;
      o.state = 'lie'; o.stride = 0;
      continue;
    }
    // Out to the spread, eased from the rest spot over the first seconds after a stop.
    const k = Math.min(1, lead.since / HOUND_SPREAD_S);
    const ease = k * k * (3 - 2 * k);
    const want = H.rest + (H.ahead - H.rest) * ease + HOUND_SURGE * Math.sin(sec * H.surgeW + H.surgeP) * ease;
    let s = lead.s + want;
    // ...and never past where it will lie at the stop coming up.
    const hold = way.hold != null ? way.hold + H.rest : Infinity;
    const waiting = s >= hold;
    if (waiting) s = hold;
    // The weave comes in with the spread and dies away over the last stretch before the hold, so a
    // hound running up to its place at the stop stops on its own line rather than stepping onto it.
    const wf = ease * Math.min(1, (hold - s) / 0.3);
    const lane = LANE + H.side + HOUND_WEAVE * Math.sin(sec * H.weaveW + H.weaveP) * wf;
    pathPoint(path, s, lane, _pt);
    o.x = _pt.x; o.y = _pt.y;
    if (waiting) { o.hdg = _pt.hdg; o.state = 'walk'; o.stride = 0; continue; }
    // The weave turns the dog a little off the road's own heading: its sideways speed over its speed.
    const sideV = HOUND_WEAVE * H.weaveW * Math.cos(sec * H.weaveW + H.weaveP) * wf;
    o.hdg = ((_pt.hdg + Math.atan2(sideV, Math.max(0.1, way.v)) * 180 / Math.PI) % 360 + 360) % 360;
    o.state = 'run';
    o.stride = ((sec * H.hz + H.strideP) % 1 + 1) % 1;
  }
  return out;
}
