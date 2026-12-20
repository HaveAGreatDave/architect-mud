// The ambient sky traffic in a GLASS view's contacts (docs/proposals/ambient-traffic.md).
//
// The cars are worked out here from the lanes and the wall clock (client/shared/sky-traffic.js), so
// nothing about them comes over the wire. This hands them over in the shape a contact track's
// `frame()` gives (world-feed.js): offsets from the view, knots, `altDiff` in feet. They're exact
// every frame, so they need no dead reckoning.
//
// Wall time, as birds.js: a frame clock alone would move every car on a reload. But it's wall time at
// the frame's own moment (frameNow), not whenever in the frame this happened to run.
import { SKY_LANES } from '../../../shared/sky-lanes.js';
import { skyTrafficNear } from '../../../shared/sky-traffic.js';
import { STREET_LANES } from '../../../shared/street-lanes.js';
import { streetTrafficNear, streetHold } from '../../../shared/street-traffic.js';
import { KT_MS } from '../../../shared/world-scale.js';

const RANGE = 26;    // tiles, the window freelook's contacts cover
const STREET_RANGE = 12, STREET_CAP = 10;   // the street cars: nearer, and their own budget
let _off = false;

// The wall clock at this frame. Date.now() is whole milliseconds, read wherever the frame's work has got
// to, so it runs a few ms early or late against the screen: at 44 m/s that shakes a car by a hand's
// width every frame. The frame's timestamp is even, so it carries the time and the wall clock only
// steers it, slowly, or at once after a jump.
let _skew = null;
export function frameNow() {
  const wall = Date.now(), tl = typeof document !== 'undefined' ? document.timeline?.currentTime : null;
  if (!Number.isFinite(tl)) return wall;
  const skew = wall - tl;
  _skew = _skew == null || Math.abs(skew - _skew) > 250 ? skew : _skew + (skew - _skew) * 0.01;
  return tl + _skew;
}

// The hour each pass set off at. Whether a car flies is drawn against the hour, so asking with the live
// hour made cars vanish, or appear, in the middle of a street as the clock moved on. Held from the first
// time the pass is asked about until it's long over.
const _hours = new Map();
function hourOf(now, hour) {
  if (_hours.size > 600) for (const [k, e] of _hours) if (now - e.at > 60e3) _hours.delete(k);
  return (key) => {
    let e = _hours.get(key);
    if (!e || now - e.at > 60e3 || now < e.at - 1000) _hours.set(key, e = { hour, at: now });
    e.at = now;
    return e.hour;
  };
}
// Settings or a gate can switch them off.
export function setSkyTraffic(on) { _off = !on; }

// A player's vehicle a street car has to wait behind: on the ground or near it, and not ambient.
const GROUND_FT = 30;
function vehiclesIn(list, ax, ay, self) {
  const out = self ? [{ x: ax, y: ay }] : [];
  for (const c of list || []) {
    if (!c || c.sky || c.street || !Number.isFinite(c.dx)) continue;
    if (c.groundZ != null || c.onGround || Math.abs(c.altDiff || 0) < GROUND_FT) out.push({ x: ax + c.dx, y: ay + c.dy });
  }
  return out;
}

// The people in a street car's way that only the street knows: pedestrians on the zebra, from the last
// frame drawn (windshield.js streetLanePeople, posted back by the foot worker when it paints). [{ x, y }]
// in world tiles; stale after a second.
let _lane = null, _laneAt = 0;
export function setLanePeople(list) { _lane = Array.isArray(list) && list.length ? list : null; _laneAt = Date.now(); }
// Each street car's follower (street-traffic.js streetHold): how hard it's braking, so it can only stop as
// fast as a car can. Kept while it's near, dropped a few seconds after.
const _follow = new Map();
let _followSweep = 0;

// `list` is what the view's contact track gave (or null); returns it with the cars added. `self` says
// the view is a vehicle on the street itself (the truck cab), so the cars wait behind it too. `walkers`
// is the people on foot the view knows of: yourself on foot, the other players near ([{ x, y }] tiles).
export function withSkyTraffic(list, ax, ay, hour, cap = 16, self = false, walkers = null) {
  if (_off || !Number.isFinite(ax) || !Number.isFinite(ay)) return list;
  const now = frameNow(), hourAt = hourOf(now, hour);
  // The street cars (phase 3) ride the licensed lane a metre up; the server hits a walker in their
  // way off the same function (plugins/streettraffic).
  const cars = skyTrafficNear(SKY_LANES, ax, ay, RANGE, now, hourAt, cap)
    .concat(streetTrafficNear(STREET_LANES, ax, ay, STREET_RANGE, now, hourAt, STREET_CAP));
  // A street car stops for a player's vehicle, or somebody on foot in its lane, and honks; or brakes
  // as hard as it can, if they stepped out too close to stop.
  const obs = vehiclesIn(list, ax, ay, self);
  if (walkers) for (const w of walkers) if (w && Number.isFinite(w.x) && Number.isFinite(w.y)) obs.push({ x: w.x, y: w.y, walker: 1, id: w.id });
  if (_lane && Date.now() - _laneAt < 1000) for (const w of _lane) obs.push({ x: w.x, y: w.y, walker: 1, npc: 1 });
  for (let i = 0; i < cars.length; i++) if (cars[i].street) cars[i] = streetHold(cars[i], obs, _follow, now);
  if (now - _followSweep > 2000) { _followSweep = now; for (const [id, f] of _follow) if (now - f.t > 4000 || f.t > now + 1000) _follow.delete(id); }
  if (!cars.length) return list;
  const out = list ? list.slice() : [];
  for (const c of cars) {
    const dx = c.x - ax, dy = c.y - ay;
    out.push({ ...c, dx, dy, rng: Math.hypot(dx, dy), sizeMul: 1, ias: c.ias / KT_MS,
      // A street car's alt is feet above the road, not the eye: pin it to the ground (groundZ 0) or
      // it rides at the viewer's eye height and goes through the bridges.
      ...(c.onGround ? { groundZ: 0, altDiff: 0 } : c.street ? { groundZ: 0, altDiff: c.alt } : { altDiff: c.alt }) });
  }
  return out;
}
