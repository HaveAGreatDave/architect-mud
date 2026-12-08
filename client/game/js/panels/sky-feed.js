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
import { KT_MS } from '../../../shared/world-scale.js';

const RANGE = 26;    // tiles, the window freelook's contacts cover
let _off = false;
// Settings or a gate can switch them off.
export function setSkyTraffic(on) { _off = !on; }

// `list` is what the view's contact track gave (or null); returns it with the cars added.
export function withSkyTraffic(list, ax, ay, hour, cap = 8) {
  if (_off || !Number.isFinite(ax) || !Number.isFinite(ay)) return list;
  const cars = skyTrafficNear(SKY_LANES, ax, ay, RANGE, Date.now(), hour, cap);
  if (!cars.length) return list;
  const out = list ? list.slice() : [];
  for (const c of cars) {
    const dx = c.x - ax, dy = c.y - ay;
    out.push({ ...c, dx, dy, rng: Math.hypot(dx, dy), sizeMul: 1, ias: c.ias / KT_MS,
      ...(c.onGround ? { groundZ: 0, altDiff: 0 } : { altDiff: c.alt }) });
  }
  return out;
}
