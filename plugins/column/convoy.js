// THE CONVOY ITSELF: where the nine vehicles are and what each is doing, in RAM.
//
// The Howl's place is a distance along the tour (tour.js) and everybody else's is a slot measured
// from it, so a column nobody is troubling is one number moving along a line. A vehicle only gets a
// place of its own once it leaves the line: chasing somebody, coming back, or wrecked.
//
// ⚠ TIME IS TAKEN WHEN SOMEBODY ASKS. `advance(now)` carries the state on from the last time anybody
// asked, so a seat polling for contacts and the 1 s tick see one smooth motion and there's no loop
// of its own. After a gap (nobody online) it's carried on in one go, with no chase.
//
// What happens when the column meets a person is meet.js; what happens when it's hit is hurt.js.
// They're told through `on`, which index.js fills in, so this file knows nothing about people but
// where a chased one is.
import { buildTour, nextStop, placeAt, roadAt } from './tour.js';
import { currentWindow } from '../voidwalking/index.js';
import {
  VEHICLES, LANES, CRUISE_MPH, ROUT_MPH, TILE_MPH, mphToTiles, mphToMs, pathPoint, wayAt,
} from '../../client/shared/column-route.js';

const STEP_S = 0.25;           // the size of a step while anything is off the line
const IDLE_S = 6;              // a gap longer than this is caught up in one go
const EASE = 0.1;              // tiles a second, a second: how the line pulls away and pulls up
const ROUND_L = 2.4, ROUND_W = 0.42;   // how far off the line starts to move over, and the gap it leaves
const LANE_EASE = 3;           // tiles over which the line narrows where a road meets a gate
const REBUILD_S = 10 * 60;     // the extra time in the yard a wrecked Howl takes
const LIGHTS_S = 14;           // the jets, as it arrives anywhere and as it leaves
export const FAR_SEE = 70;     // how far off the Howl's smoke shows

export const C = {
  tour: null, s: 0, v: 0, at: 0,
  stop: null, stopLeft: 0,     // the stop it's standing at, and for how much longer
  hold: 0,                     // held on the road until this instant (meet.js)
  departedAt: 0, arrivedAt: 0,
  rout: false,                 // the Howl is gone and the rest are running for home
  vehicles: new Map(),
  round: [],                   // rigs standing in the road, which the line drives round (meet.js)
};
export const on = { home: () => {}, stop: () => {}, depart: () => {}, road: () => {}, back: () => {}, whereIs: () => null };

const fresh = (def) => ({ id: def.id, def, hp: def.hp, mode: 'convoy', x: 0, y: 0, hdg: 0, mph: 0,
  target: null, slot: 0, phase: 'close', phaseAt: 0, hitBy: new Map(), stripped: new Set() });

/** Put the column on its tour: where the clock says it should be, or where `at` says. */
export function place(nowMs = Date.now(), at = null, tour = buildTour()) {
  const p = at || placeAt(tour, nowMs / 1000);
  Object.assign(C, { tour, s: p.s, v: p.stop ? 0 : mphToTiles(CRUISE_MPH), at: nowMs, stop: p.stop || null, stopLeft: p.left || 0,
    hold: 0, departedAt: nowMs - 60_000, arrivedAt: nowMs - 60_000, rout: false });
  C.vehicles = new Map(VEHICLES.map((d) => [d.id, fresh(d)]));
  settle();
  return C;
}
export function ensure(nowMs = Date.now()) { if (!C.tour) place(nowMs); return C; }

export const howl = () => C.vehicles.get('column_howl');
export const alive = (v) => v.mode !== 'wreck';
/** Everybody still on the line, whether it's rolling or standing. */
export const inLine = () => [...C.vehicles.values()].filter((v) => v.mode === 'convoy');
export const chasers = (playerId) => [...C.vehicles.values()].filter((v) => v.mode === 'chase' && (playerId == null || v.target === playerId));

// ── The line ──────────────────────────────────────────────────────────────────
function laneAt(s, line) {
  const r = roadAt(C.tour, s), a = LANES.region[line], b = LANES.void[line];
  if (!r) return a;
  const L = C.tour.path.L, m = ((s % L) + L) % L;
  return a + (b - a) * Math.max(0, Math.min(1, (m - r.s0) / LANE_EASE, (r.s1 - m) / LANE_EASE));
}
const _p = {};
export function slotOf(v, out = _p) {
  const s = C.s + v.def.ahead;
  pathPoint(C.tour.path, s, laneAt(s, v.def.lane), out);
  // Round anything standing in the road, over a couple of tiles each side of it.
  for (const q of C.round) {
    const a = out.hdg * Math.PI / 180, ux = Math.sin(a), uy = -Math.cos(a), dx = q.x - out.x, dy = q.y - out.y;
    const along = Math.abs(dx * ux + dy * uy), side = dy * ux - dx * uy;      // side: + is to the right of it
    if (along > ROUND_L || Math.abs(side) >= ROUND_W) continue;
    const near = Math.min(1, (ROUND_L - along) / (ROUND_L - 0.8)), push = (ROUND_W - Math.abs(side)) * near * near * (3 - 2 * near) * (side < 0 ? 1 : -1);
    out.x -= uy * push; out.y += ux * push;
  }
  return out;
}
function settle() {
  for (const v of C.vehicles.values()) if (v.mode === 'convoy') { slotOf(v); v.x = _p.x; v.y = _p.y; v.hdg = _p.hdg; v.mph = C.v * TILE_MPH; }
}
export const roadNow = () => (C.tour ? roadAt(C.tour, C.s) : null);
export const comingTo = () => (C.tour ? nextStop(C.tour, C.s, C.rout ? (m) => m.kind === 'yard' : null) : null);

// Everything back on its wheels and in its slot. The Howl takes the longest.
function mend() {
  const rebuilt = !alive(howl());
  for (const v of C.vehicles.values()) Object.assign(v, fresh(v.def));
  C.rout = false;
  return rebuilt;
}
function arrive(stop, nowMs, quiet) {
  C.s = stop.s; C.v = 0; C.stop = stop; C.stopLeft = stop.dwell; C.arrivedAt = nowMs;
  if (stop.kind === 'yard') {
    if (mend()) C.stopLeft += REBUILD_S;
    if (C.tour.window !== currentWindow()) {
      // A new week's roads. It takes them from the same yard stop, first or second, on the new tour.
      const nth = C.tour.stops.filter((m) => m.kind === 'yard').indexOf(stop);
      C.tour = buildTour();
      const yards = C.tour.stops.filter((m) => m.kind === 'yard');
      C.stop = yards[Math.min(nth, yards.length - 1)]; C.s = C.stop.s;
    }
    on.home(quiet);
  }
  on.stop(C.stop, quiet);
}
// The line on by `h` seconds.
function roll(h, nowMs, quiet = false) {
  if (C.stop) {
    if (nowMs < C.hold) return;
    C.stopLeft -= h;
    if (C.stopLeft > 0) return;
    const from = C.stop;
    C.stop = null; C.departedAt = nowMs;
    on.depart(from, quiet);
  }
  const was = roadNow();
  const top = nowMs < C.hold ? 0 : mphToTiles(C.rout ? ROUT_MPH : CRUISE_MPH);
  const next = comingTo();
  // Braked for the stop ahead. ⚠ The stop just left is a whole tour away, not at zero.
  const d = next && !(next.d < 1e-6) ? next.d : C.tour.path.L;
  const want = Math.min(top, Math.sqrt(2 * EASE * Math.max(0, d)));
  C.v = C.v < want ? Math.min(want, C.v + EASE * h) : Math.max(want, C.v - EASE * 2.5 * h);
  if (d < 0.03 || C.v * h >= d) { arrive(next.stop, nowMs, quiet); return; }
  C.s = (C.s + C.v * h) % C.tour.path.L;
  const is = roadNow();
  if (is && is !== was) on.road(is, quiet);
}

// ── Off the line ──────────────────────────────────────────────────────────────
//
// A chaser holds a place beside what it's after, then goes in, hits it, drops back and does it again.
// Each has its own side and its own beat, so two of them never go in together.
const RAM_EVERY = 7, RAM_FOR = 2.6, OFF_FOR = 2.2;
const SIDE = [0.5, -0.5, 0, 0.32, -0.32];
function chase(v, h, nowMs) {
  const T = on.whereIs(v.target);
  if (!T) { recall(v); return; }
  const a = T.hdg * Math.PI / 180, ux = Math.sin(a), uy = -Math.cos(a), tv = mphToTiles(T.mph || 0);
  const since = (nowMs - v.phaseAt) / 1000;
  const next = v.phase === 'close' ? RAM_EVERY + v.slot * 1.7 : v.phase === 'ram' ? RAM_FOR : OFF_FOR;
  const by = Math.hypot(T.x - v.x, T.y - v.y);
  if (v.phase === 'close' && v.def.role === 'ram' && T.kind !== 'foot' && by < 2.2 && since > next) { v.phase = 'ram'; v.phaseAt = nowMs; }
  else if (v.phase === 'ram' && since > next) { v.phase = 'off'; v.phaseAt = nowMs; }
  else if (v.phase === 'off' && since > next) { v.phase = 'close'; v.phaseAt = nowMs; }
  let ax, ay;
  if (v.phase === 'ram') { ax = T.x + ux * tv * 0.3; ay = T.y + uy * tv * 0.3; }
  else {
    const stopped = (T.mph || 0) < 4;
    const back = v.def.role === 'board' ? (stopped ? 0.35 : 1.5) : v.phase === 'off' ? 1.7 : stopped ? 0.6 : 0.8;
    const side = SIDE[v.slot % SIDE.length] * (stopped ? 1.2 : 1);
    ax = T.x - ux * back - uy * side; ay = T.y - uy * back + ux * side;
  }
  steer(v, ax, ay, tv, h);
}
function steer(v, ax, ay, floor, h) {
  const dx = ax - v.x, dy = ay - v.y, d = Math.hypot(dx, dy);
  const top = mphToTiles(v.def.mph) * (1 - 0.35 * (1 - Math.max(0, v.hp / v.def.hp)));   // a shot-up car is a slower one
  const want = Math.min(top, floor + d * 0.9);
  const cur = mphToTiles(v.mph);
  const sp = cur < want ? Math.min(want, cur + 0.4 * h) : Math.max(want, cur - 0.9 * h);
  const go = Math.min(d, sp * h);
  if (d > 1e-4) { v.x += dx / d * go; v.y += dy / d * go; }
  if (go > 0.004) {
    const to = Math.atan2(dx, -dy) * 180 / Math.PI;
    const turn = ((to - v.hdg) % 360 + 540) % 360 - 180;
    v.hdg = (v.hdg + Math.max(-200 * h, Math.min(200 * h, turn)) + 360) % 360;
  }
  v.mph = sp * TILE_MPH;
  return d;
}
export function send(v, playerId, slot, nowMs = Date.now()) { v.mode = 'chase'; v.target = playerId; v.slot = slot; v.phase = 'close'; v.phaseAt = nowMs; }
export function recall(v) { if (v.mode === 'chase') { v.mode = 'return'; v.target = null; } }
function comeBack(v, h) {
  slotOf(v);
  const { x, y, hdg } = _p;
  if (steer(v, x, y, C.v, h) < 0.12) { v.mode = 'convoy'; v.x = x; v.y = y; v.hdg = hdg; }
}

export function advance(nowMs = Date.now()) {
  ensure(nowMs);
  let dt = (nowMs - C.at) / 1000;
  if (!(dt > 0)) return C;
  const busy = [...C.vehicles.values()].some((v) => v.mode === 'chase' || v.mode === 'return');
  if (dt > IDLE_S) {
    // Nobody was there to see it. Whoever was out is back in the line, and it drove on.
    for (const v of C.vehicles.values()) if (v.mode === 'chase' || v.mode === 'return') { v.mode = 'convoy'; v.target = null; }
    C.hold = 0;
    let t = C.at;
    dt = Math.min(dt, C.tour.period);
    for (let left = dt; left > 0; left -= 1) { t += Math.min(1, left) * 1000; roll(Math.min(1, left), nowMs - (left - 1) * 1000, true); }
    C.at = nowMs; settle();
    return C;
  }
  let t = C.at;
  const size = busy ? STEP_S : 1;
  while (dt > 1e-6) {
    const h = Math.min(size, dt);
    dt -= h; t += h * 1000;
    roll(h, t);
    if (busy) for (const v of C.vehicles.values()) { if (v.mode === 'chase') chase(v, h, t); else if (v.mode === 'return') comeBack(v, h); }
  }
  C.at = nowMs;
  settle();
  return C;
}

// ── What a seat is told ───────────────────────────────────────────────────────
const lit = (nowMs) => nowMs < C.hold || nowMs - C.arrivedAt < LIGHTS_S * 1000 || nowMs - C.departedAt < LIGHTS_S * 1000
  || chasers().length > 0 || (nowMs / 1000) % 23 < 3;
export function contact(v, nowMs) {
  const moving = v.mode === 'convoy' ? C.v > 0.02 : v.mph > 2 && v.mode !== 'wreck';
  const mode = v.mode === 'convoy' ? (moving ? 'convoy' : 'halt') : v.mode;
  const jets = v.mode === 'chase' || (alive(v) && (v.def.variant === 'howl' || v.def.variant === 'drum') && lit(nowMs));
  const out = {
    id: v.id, cls: 'column', variant: v.def.variant,
    x: +v.x.toFixed(4), y: +v.y.toFixed(4), hdg: +v.hdg.toFixed(1), ias: moving ? mphToMs(v.mph) : 0,
    alt: 0, band: 'ground', onGround: true, groundZ: 0, altDiff: 0, bank: 0, pitch: 0, vs: 0,
    reg: v.def.name, clock: nowMs, mode, hullPct: Math.max(0, Math.round(100 * v.hp / v.def.hp)), flame: jets,
  };
  if (v.id === 'column_howl' && v.mode === 'convoy') {
    const next = comingTo();
    out.way = wayAt(C.tour.path, C.s, { at: nowMs, v: C.v, lane: laneAt(C.s, 'in'), stop: C.v < 0.02, since: (nowMs - C.departedAt) / 1000,
      holdAt: next && next.d > 1e-6 ? C.s + next.d : null });
  }
  return out;
}
/** The contacts within `range` of (x, y), and the Howl alone as smoke and dust from further off. */
export function contactsNear(x, y, range = 26, nowMs = Date.now()) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
  advance(nowMs);
  const out = [];
  for (const v of C.vehicles.values()) {
    const d = Math.hypot(v.x - x, v.y - y);
    if (d <= range) out.push(contact(v, nowMs));
    else if (v.id === 'column_howl' && d <= FAR_SEE && range >= 20) { const c = contact(v, nowMs); delete c.way; out.push({ ...c, far: 1 }); }
  }
  return out;
}
/** How far (x, y) is from the nearest vehicle still running, and which it is. */
export function nearest(x, y, only = alive) {
  let v = null, d = Infinity;
  for (const q of C.vehicles.values()) { if (!only(q)) continue; const e = Math.hypot(q.x - x, q.y - y); if (e < d) { d = e; v = q; } }
  return { v, d };
}
