// The ambient sky traffic in a GLASS view's contacts (docs/proposals/ambient-traffic.md).
//
// The cars are worked out here from the lanes and the wall clock (client/shared/sky-traffic.js), so
// nothing about them comes over the wire. This hands them over in the shape a contact track's
// `frame()` gives (world-feed.js): offsets from the view, knots, `altDiff` in feet. They're exact
// every frame, so they need no dead reckoning.
//
// Date.now(), as birds.js: a frame clock would move every car on a reload.
import { SKY_LANES } from '../../../shared/sky-lanes.js';
import { skyTrafficNear } from '../../../shared/sky-traffic.js';
import { STREET_LANES } from '../../../shared/street-lanes.js';
import { streetTrafficNear, streetHold } from '../../../shared/street-traffic.js';
import { KT_MS } from '../../../shared/world-scale.js';

const RANGE = 26;    // tiles, the window freelook's contacts cover
const STREET_RANGE = 12, STREET_CAP = 10;   // the street cars: nearer, and their own budget
let _off = false;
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

// `list` is what the view's contact track gave (or null); returns it with the cars added. `self` says
// the view is a vehicle on the street itself (the truck cab), so the cars wait behind it too.
export function withSkyTraffic(list, ax, ay, hour, cap = 16, self = false) {
  if (_off || !Number.isFinite(ax) || !Number.isFinite(ay)) return list;
  const now = Date.now();
  // The street cars (phase 3) ride the licensed lane a metre up; the server hits a walker in their
  // way off the same function (plugins/streettraffic).
  const cars = skyTrafficNear(SKY_LANES, ax, ay, RANGE, now, hour, cap)
    .concat(streetTrafficNear(STREET_LANES, ax, ay, STREET_RANGE, now, hour, STREET_CAP));
  // A street car stops for a player's vehicle (and honks), never for somebody on foot.
  const veh = vehiclesIn(list, ax, ay, self);
  if (veh.length) for (let i = 0; i < cars.length; i++) if (cars[i].street) cars[i] = streetHold(cars[i], veh);
  if (!cars.length) return list;
  const out = list ? list.slice() : [];
  for (const c of cars) {
    const dx = c.x - ax, dy = c.y - ay;
    out.push({ ...c, dx, dy, rng: Math.hypot(dx, dy), sizeMul: 1, ias: c.ias / KT_MS,
      ...(c.onGround ? { groundZ: 0, altDiff: 0 } : { altDiff: c.alt }) });
  }
  return out;
}
