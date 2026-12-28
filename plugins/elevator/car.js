/**
 * ONE CAR PER SHAFT.
 *
 * The car is a single zone, and this is where it stands: one floor, one pair of doors and one list of stops, the same
 * for everybody. It used to be kept per rider, so two people in one car could be on different floors and somebody
 * walking through its doors was never waited for.
 *
 * State and arithmetic only. Nothing here moves anybody, says anything or sets a timer (index.js does), so
 * plugins/roomstage can ask where a car is without pulling the plugin's registrations into its import graph, and
 * regress can put a car through a queue of stops without waiting for one.
 */
import { getZone, getAllZones } from '../../server/engine/world.js';
import { GROUND_FLOOR, isElevator, floorsOf } from './floors.js';

// ms of real time. One object, so regress can run a ride in a tenth of it.
export const TIMES = {
  dwell: 5000,      // the least the doors stand open for a player who called the car here, or rode it here, and isn't through them yet
  step: 1300,       // after the last person through them
  press: 500,       // after a player picks a floor with nobody else to wait for
  pick: 8000,       // how long a player who has just got in has to pick a floor before somebody else's call takes the car
  hold: 10000,      // the most the doors can be kept from anybody who wants the car elsewhere
  idle: 10000,      // how long they stand open with nobody wanting it
  gap: 700,         // between one person through the doors and the next
  part: 900,        // from the button to the doors opening, with the car already here behind them
  reach: 2200,      // an NPC walking up to the button before it presses it
  ride: 1,          // a ride's own time (travelMs) times this
};
export const CAR_HOLDS = 6;   // NPCs aboard before the next one waits for the car to come back. A player always fits.

// A ride shouldn't be instant, but it also shouldn't feel like a loading screen. Time scales with how far the car
// climbs, clamped so nothing feels broken at either end. With no player aboard it's somebody at a landing who's waiting
// on it, watching the figure over the doors count it in, and that's never less than three seconds.
export function travelMs(fromN, toN, empty = false) {
  return Math.round(TIMES.ride * Math.min(5000, Math.max(empty ? 3000 : 1600, 900 + Math.abs(toN - fromN) * 95)));
}

// carId -> C. A car nobody has asked for has no row: it's wherever `restAt` says, with its doors shut.
//   at, zone     the floor it's at and that floor's zone (while it moves, the one it left)
//   open         whether the doors stand open
//   moving       null, or { from, to, zone, t0, ms }: the ride it's on
//   calls        n -> { t, by: Set(playerId) }: floors somebody is waiting on
//   presses      n -> { t, by: Set(playerId) }: floors somebody aboard wants
//   here         playerIds this stop is for (they called it here, or picked this floor) who aren't through the doors yet
//   picks        playerId -> when they got in, until they pick a floor
//   folk         NPCs this car has hold of, waiting or riding (index.js)
const cars = new Map();

// WHERE A CAR STANDS THAT NOBODY'S WATCHED: upstairs, where the people who live or work there left it, on a floor worked
// out from its id and the clock and changed every ten minutes. It used to wait in the lobby, so coming in off the street
// the doors opened the moment you were at them and there was never anything to wait for.
const REST_MS = 600_000;
export function restAt(id, now = Date.now()) {
  const all = floorsOf(getZone(id)), up = all.filter((f) => f.n !== GROUND_FLOOR && getZone(f.zone));
  if (!up.length) return all.at(-1) || null;
  let h = 2166136261;
  for (const c of id + ':' + Math.floor(now / REST_MS)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return up[(h >>> 0) % up.length];
}

export function carOf(id) {
  let C = cars.get(id);
  if (!C) {
    const rest = restAt(id);
    cars.set(id, C = {
      id, at: rest?.n ?? GROUND_FLOOR, zone: rest?.zone ?? null, open: false, moving: null, dir: 0,
      openedAt: 0, passedAt: 0, pressedAt: 0,
      calls: new Map(), presses: new Map(), here: new Set(), picks: new Map(), folk: new Set(),
    });
  }
  return C;
}
export const carIfAny = (id) => cars.get(id) || null;
export const forgetCar = (id) => cars.delete(id);
export const allCars = () => [...cars.values()];

// The landing a car is standing at, or null between floors. For anything that asks what's through its doors.
export function landingOf(id) {
  const C = cars.get(id);
  if (C) return C.moving ? null : C.zone;
  return restAt(id)?.zone ?? null;
}

// The floors that want the car, other than the one it's at. The floor it has just left can want it again.
export function wanted(C) {
  return [...new Set([...C.presses.keys(), ...C.calls.keys()])].filter((n) => n !== C.at || !!C.moving);
}

const full = (C) => [...C.folk].filter((n) => n._lift?.stage === 'ride').length >= CAR_HOLDS;

// Where it goes next: on the way it was already going while anybody that way wants it, nearest first, then back.
// Standing idle it sets off towards whoever asked first. Full of NPCs it goes by a floor where only more of them are
// waiting, since none of them could get in: a call with nobody in `by` is an NPC's.
export function nextStop(C) {
  let want = wanted(C);
  if (!want.length) return null;
  if (full(C)) { const room = want.filter((n) => C.presses.has(n) || C.calls.get(n)?.by.size); if (room.length) want = room; }
  const since = (n) => Math.min(C.presses.get(n)?.t ?? Infinity, C.calls.get(n)?.t ?? Infinity);
  const dir = C.dir || Math.sign([...want].sort((a, b) => since(a) - since(b))[0] - C.at);
  const ahead = (d) => want.filter((n) => Math.sign(n - C.at) === d).sort((a, b) => Math.abs(a - C.at) - Math.abs(b - C.at))[0];
  return ahead(dir) ?? ahead(-dir) ?? null;
}

// When the doors may shut. `expected`: a player this stop is for (`here`) isn't through them yet. `choosing`: when the
// last player to get in without picking a floor did, or 0.
export function dueAt(C, { expected = false, choosing = 0 } = {}) {
  const last = Math.max(C.openedAt, C.passedAt);
  if (!wanted(C).length) return last + TIMES.idle;
  let t = last + TIMES.step;
  if (expected) t = Math.max(t, C.openedAt + TIMES.dwell);
  else if (C.pressedAt > C.openedAt) t = Math.max(C.pressedAt, C.passedAt) + TIMES.press;
  t = Math.min(t, C.openedAt + TIMES.hold);
  // (nobody aboard wants a floor yet, so what's waiting is a call: the player with the panel in front of them goes first)
  if (choosing && !C.presses.size) t = Math.max(t, choosing + TIMES.pick);
  return t;
}

// What a client draws: where it is, which way it's going, how far through the ride, and the landings whose call button is
// lit (`lit`): pressed, and the doors not open there yet.
export function carState(id, now = Date.now()) {
  const C = cars.get(id);
  if (!C) { const r = restAt(id, now); return { car: id, at: r?.n ?? GROUND_FLOOR, zone: r?.zone ?? null, open: false, lit: [], ts: now }; }
  const m = C.moving, stops = C.calls.size ? floorsOf(getZone(id)) : [];
  return { car: id, at: C.at, zone: C.zone, open: C.open && !m, lit: stops.filter((f) => C.calls.has(f.n)).map((f) => f.zone), ts: now, ...(m ? { to: m.to, toZone: m.zone, ms: m.ms, t: Math.max(0, now - m.t0) } : {}) };
}

// The cars of one building (its interior map). Looked up afresh once a minute, since content can be edited live.
let byMap = null, byMapAt = 0;
export function carsOnMap(mapId, now = Date.now()) {
  if (!mapId) return [];
  if (!byMap || now - byMapAt > 60_000) {
    byMap = new Map(); byMapAt = now;
    for (const z of getAllZones()) if (isElevator(z) && z.map_id) byMap.set(z.map_id, [...(byMap.get(z.map_id) || []), z.id]);
  }
  return byMap.get(mapId) || [];
}
