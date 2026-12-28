// A VEHICLE WITH NOBODY AT THE WHEEL (docs/proposals/skydiving.md, "Out of a moving one").
//
// Somebody jumps out of a moving truck, racer, boat or hover craft and it goes on without them: straight on the way it
// was pointed, slowing, until it stops or runs into something. Where that is can be worked out the moment they jump, so
// the plan is made once and the vehicle's plugin writes the resting place to its row at once: a restart halfway through
// leaves it where it was going to end up. The run itself is only for the eye, a contact other views draw
// (`vehicle.contacts`), and it's a pure function of the clock.
//
// RAM only. No query, no tick: one timer a vehicle, for the end of the run.
import { m2t } from '../../client/shared/world-scale.js';
import { zoneAtTile, propsOf } from './world.js';

const RAD = Math.PI / 180, STEP = 0.08, FAR = 40;   // tiles
const runs = new Map();   // 'kind:id' -> { plan, seen, t0, timer }

const tileAt = (x, y) => zoneAtTile('map_world', Math.round(x), Math.round(y), 0);
const isWater = (z) => !!propsOf(z.id)?.swimmable || z.flags?.terrain === 'water';
/** What stops something on wheels at a spot: 'wall', 'water', 'edge' (off the map), or null for open ground. */
export function landStops(x, y) {
  const z = tileAt(x, y);
  if (!z) return 'edge';
  if (isWater(z)) return 'water';
  return z.flags?.is_building || z.flags?.building_type || z.flags?.terrain === 'cliff' || z.flags?.terrain === 'plateau' ? 'wall' : null;
}
/** And a hull: anything that isn't water. */
export function waterStops(x, y) {
  const z = tileAt(x, y);
  return !z ? 'edge' : isWater(z) ? null : 'wall';
}

/**
 * Where it ends up. From (x, y) on `hdg` degrees at `v` m/s on its own dial, slowing at `decel` m/s^2, `pace` the world
 * metres it covers for each of the dial's (world-scale.js PACE), `blocked(x, y)` what's in the way there. The tile it
 * starts on never blocks it. { x, y, hdg, secs, hit, hitV }: `hit` is what it ran into and `hitV` how fast, on the dial.
 */
export function planRunOn({ x, y, hdg = 0, v = 0, decel = 3, pace = 1, blocked = landStops }) {
  const h = hdg * RAD, dx = Math.sin(h), dy = -Math.cos(h), k = m2t(1) * pace;
  const v0 = Math.max(0, v), far = Math.min(FAR, v0 * v0 / (2 * decel) * k), home = Math.round(x) + ',' + Math.round(y);
  let d = 0, hit = null;
  while (d < far) {
    const n = Math.min(far, d + STEP), nx = x + dx * n, ny = y + dy * n;
    const why = Math.round(nx) + ',' + Math.round(ny) === home ? null : blocked(nx, ny);
    if (why) { hit = why; break; }
    d = n;
  }
  const hitV = hit ? Math.sqrt(Math.max(0, v0 * v0 - 2 * decel * (d / k))) : 0;
  return { x0: x, y0: y, dx, dy, k, v: v0, decel, hdg, x: x + dx * d, y: y + dy * d, secs: (v0 - hitV) / decel, hit, hitV };
}
/** Where it is `t` seconds in: { x, y, v (m/s on the dial), rate }. `rate` is for a view to carry it on between pushes
 *  (world-feed.js makeContactTrack): [tiles/s east, south, how many seconds till that speed would be gone, how many till it
 *  stops], the last two the same unless it hits something first. Pure. */
export function runOnAt(p, t) {
  const q = Math.max(0, Math.min(p.secs, t)), m = (p.v * q - p.decel * q * q / 2) * p.k, v = q >= p.secs ? 0 : p.v - p.decel * q;
  return { x: p.x0 + p.dx * m, y: p.y0 + p.dy * m, v, rate: v > 0 ? [p.dx * v * p.k, p.dy * v * p.k, v / p.decel, p.secs - q].map((n) => +n.toFixed(4)) : undefined };
}
/** The share of a vehicle's condition a hit at `v` m/s costs it. It never takes the last of it: it's a bad day, not a wreck. */
export const runOnLoss = (v) => Math.min(0.7, (Math.max(0, v) / 40) ** 2);

/** Set it going. `seen` is how it looked as they left it (its plugin's own contact record), `done` is called when it stops
 *  and may be async. `t0` is when it was left, for one set going twice (an aircraft, filed away in between). */
export function runOn(kind, id, { plan, seen = null, done = null, t0 = Date.now() }) {
  stopRunOn(kind, id);
  const key = kind + ':' + id, r = { kind, id, plan, seen, t0 };
  runs.set(key, r);
  r.timer = setTimeout(() => {
    if (runs.get(key) !== r) return;
    runs.delete(key);
    (async () => done?.())().catch((e) => console.error('[runon] ' + key + ':', e.message));
  }, Math.max(0, plan.secs * 1000 - (Date.now() - t0)));
  r.timer.unref?.();
}
/** Somebody has it again, or it's gone: the run is over and `done` isn't called. */
export function stopRunOn(kind, id) {
  const key = kind + ':' + id, r = runs.get(key);
  if (!r) return;
  clearTimeout(r.timer);
  runs.delete(key);
}
/** The ones moving near a tile, as contacts (`vehicle.contacts`). Sync, RAM. */
export function runOnsNear(x, y, range) {
  const out = [], now = Date.now();
  for (const r of runs.values()) {
    if (!r.seen) continue;
    const at = runOnAt(r.plan, (now - r.t0) / 1000);
    if (Math.max(Math.abs(at.x - x), Math.abs(at.y - y)) > range) continue;
    out.push({ ...r.seen, id: r.kind === 'aircraft' ? r.id : r.kind + '_' + r.id, x: at.x, y: at.y, hdg: r.plan.hdg, ias: +at.v.toFixed(1), rate: at.rate,
      alt: 0, vs: 0, bank: 0, pitch: 0, band: 'ground', onGround: true, rider: undefined, empty: true, power: 0, rich: 0, bang: 0, nitroOn: false, braking: false });
  }
  return out;
}
export const _runs = runs;
