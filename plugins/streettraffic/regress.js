// streettraffic regression suite: run by tests/regress.js (never in production).
// A walker stood where a street car is going to be gets hit, a walker on the walkway doesn't, and the
// damage grows with the car's speed.
import { STREET_LANES } from '../../client/shared/street-lanes.js';
import { streetSlot, streetHitAt, streetHold, STREET } from '../../client/shared/street-traffic.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { hitPlan } from './plan.js';

export default async function regress({ check }) {
  check('street lanes are baked', STREET_LANES.length > 0, String(STREET_LANES.length));
  // Find a car at the rush.
  const t0 = Date.UTC(2026, 11, 8, 8);
  let car = null, at = 0;
  for (let t = t0; t < t0 + 600e3 && !car; t += 5000) for (const l of STREET_LANES) {
    for (let i = 0; i < l.slots && !car; i++) { const c = streetSlot(l, i, t, 8); if (c && c.onLane) { car = c; at = t; } }
    if (car) break;
  }
  check('a street car drives at the rush', !!car);
  if (!car) return;
  check('the same moment gives the same car', JSON.stringify(car) === JSON.stringify(streetSlot(STREET_LANES.find((l) => car.id.startsWith('st_' + l.id + '_')), +car.id.split('_').slice(-2)[0], at, 8)));
  const hit = streetHitAt(STREET_LANES, car.x, car.y, at - 1000, at, 8);
  check('a walker where the car is gets hit', !!hit);
  // Out on the walkway: 5 m to the car's right.
  const r = car.hdg * Math.PI / 180, off = 5 / TILE_M;
  const miss = streetHitAt(STREET_LANES, car.x + Math.cos(r) * off, car.y + Math.sin(r) * off, at - 1000, at, 8);
  check('a walker on the walkway is missed', !miss || miss.car.id !== car.id);
  // Past a lane's end it's in the air: no hit underneath it.
  let up = null, upAt = 0;
  for (let t = t0; t < t0 + 600e3 && !up; t += 1000) for (const l of STREET_LANES) {
    for (let i = 0; i < l.slots && !up; i++) { const c = streetSlot(l, i, t, 8); if (c && !c.onLane && c.alt > 100) { up = c; upAt = t; } }
    if (up) break;
  }
  check('a car climbs off a lane end', !!up);
  if (up) { const h = streetHitAt(STREET_LANES, up.x, up.y, upAt - 50, upAt, 8); check('a car in the air hits nobody under it', !h || h.car.id !== up.id); }
  // A player's rig parked in the lane ahead of a car: it eases to a stop behind it, honks, hops over.
  {
    const r = car.hdg * Math.PI / 180, ahead = 30 / TILE_M;
    const rig = [{ x: car.x + Math.sin(r) * ahead, y: car.y - Math.cos(r) * ahead }];
    let held = null, hopped = false, honks = new Set(), jump = 0, prev = null, walkerHit = false;
    for (let t = at; t < at + 30e3; t += 100) {
      const l = STREET_LANES.find((ln) => car.id.startsWith('st_' + ln.id + '_'));
      const c = streetHold(streetSlot(l, +car.id.split('_').slice(-2)[0], t, 8), rig);
      if (!c || c.id !== car.id || !c.onLane) break;
      if (c.held) { held ??= c; honks.add(c.honk); }
      if (c.hop) hopped = true;
      if (prev) jump = Math.max(jump, Math.hypot(c.x - prev.x, c.y - prev.y) * TILE_M);
      prev = c;
      // A walker stood just behind the rig (between it and the waiting car) is never hit while it waits.
      if (c.held && streetHitAt(STREET_LANES, rig[0].x - Math.sin(r) * 2 / TILE_M, rig[0].y + Math.cos(r) * 2 / TILE_M, t - 100, t, 8, 0.35, rig)?.car.id === car.id) walkerHit = true;
    }
    check('a car waits behind a player vehicle', !!held);
    if (held) {
      const gap = Math.hypot(held.x - rig[0].x, held.y - rig[0].y) * TILE_M;
      check('it stops short of the vehicle', gap > 6 && gap < 14, gap.toFixed(1) + ' m');
      check('it honks more than once while it waits', honks.size >= 2, String(honks.size));
    }
    check('it hops over in the end', hopped);
    check('it never jumps while held or hopping', jump < 3, jump.toFixed(2) + ' m in 100 ms');
    check('a waiting car hits nobody', !walkerHit);
  }
  const slow = hitPlan(STREET.SLOW), fast = hitPlan(STREET.CRUISE);
  check('a crawl hits once and lightly', slow.hits === 1 && slow.max < fast.max);
  check('cruise hits harder', fast.hits >= 2 && fast.min > slow.min);
}
