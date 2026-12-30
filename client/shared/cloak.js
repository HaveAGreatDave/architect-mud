// A CLOAK OVER A CAMP (docs/proposals/blackdamp.md): a ring of posts that hides what's inside it from anybody outside.
//
// One set of sums for the server and the page. The server asks `cloakHides` before it sends a building, a parked craft or a
// person (plugins/cloak through server/engine/veil.js), and the page asks `tearAt` for the shell it draws and what shows
// through it (glass/cloak.js). An eruption shakes it down, and that's the mountain's own clock (eruption.js), so nobody has
// to be told: everybody works out the same eight seconds.
//
// It can also be SWITCHED OFF, when whatever runs it stops (`setDown`). That's the server's to say, so it's the one thing here
// that comes in a message: plugins/cloak says so to every page, and the page hands it on with its settings (RENDER_TUNE.cloakDown).
//
// The table is `landforms[].camp` in content/map/wildlands.json, baked with the field: the middle, the radius, the posts,
// and the buildings that stand in it (`tiles`, from the content), for the page to show in a tear.
import { landforms } from './wildlands.js';
import { BUILD, eruptionSlot } from './eruption.js';

export const TEAR = 8.5;          // seconds from the burst till it has closed again
export const CLOAK_TOP = 2.7;     // how high the shell stands over the middle, in tiles
const FLUTTER = 7;                // and it shivers this long before the burst, while the ground builds
const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export const CLOAKS = landforms().filter((l) => l.camp?.r).map((l) => {
  const c = l.camp, n = c.pylons || 0, t0 = (c.turn || 0) * Math.PI / 180;
  return { id: c.id, region: c.region, x: c.x, y: c.y, r: c.r, eruption: l.eruption || null, tiles: c.tiles || [],
    pylons: Array.from({ length: n }, (_, i) => [c.x + Math.cos(t0 + i / n * Math.PI * 2) * c.r, c.y + Math.sin(t0 + i / n * Math.PI * 2) * c.r]) };
});

/** How far a cloak is torn, `t` seconds after the burst: 0 whole, 1 gone. It shivers a little beforehand. */
export function tearShape(t) {
  if (!(t > -FLUTTER) || t > TEAR) return 0;
  if (t < 0) return 0.1 * ss(-FLUTTER, 0, t) * Math.max(0, Math.sin(t * 5.3) * Math.sin(t * 2.1));
  return ss(0, 0.45, t) * (1 - ss(TEAR - 2.4, TEAR, t));
}
const DOWN = new Map();   // cloak id -> { at, back }: when it was switched off, and on again (ms), or null while it's still off
/** Switch one off at `at`, or say when it came back. With no `at` it was never off. */
export function setDown(id, at = null, back = null) { if (at == null) DOWN.delete(id); else DOWN.set(id, { at, back }); }
export const isDown = (id) => { const d = DOWN.get(id); return !!d && d.back == null; };
// It slides off in a second or so and takes three to close up again
function offAt(c, ms) {
  const d = DOWN.get(c.id); if (!d || ms < d.at) return null;
  const s = d.back == null ? null : (ms - d.back) / 1000, t = (ms - d.at) / 1000;
  if (s != null && s > 3) return null;
  return s != null && s > 0 ? { k: 1 - ss(0, 3, s), t: TEAR - 2.4 + 0.8 * s } : { k: ss(0, 1.2, t), t: Math.min(t, TEAR - 2.5) };
}
/** ...and at a moment: { k, t }, `t` the seconds since the burst (negative before it, null when there isn't one near). */
export function tearAt(c, ms) {
  const off = DOWN.size ? offAt(c, ms) : null, own = burstAt(c, ms);
  return off && off.k >= own.k ? off : own;
}
function burstAt(c, ms) {
  if (!c.eruption) return { k: 0, t: null };
  const s = eruptionSlot(c.eruption, Math.floor(ms / 1000 / c.eruption.every)), t = (ms - s.start) / 1000 - BUILD;
  return t > -FLUTTER && t <= TEAR ? { k: tearShape(t), t } : { k: 0, t: null };
}
/** Torn far enough that you can see what it hides. */
export const isOpen = (k) => k > 0.2;
export const cloakOpen = (c, ms) => isOpen(tearAt(c, ms).k);

export const inRing = (c, x, y) => (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) <= c.r * c.r + 0.02;
/** Is what stands at (x, y) hidden from an eye at (vx, vy)? */
export function cloakHides(c, x, y, vx, vy, ms) {
  return inRing(c, x, y) && !(vx != null && inRing(c, vx, vy)) && !cloakOpen(c, ms);
}
/** A building under it, as the map cell the server would have sent (plugins/flight/state.js deriveSurfaceCell). */
export const campCell = ([, , bt, bn, ent, flr]) => ({ kind: 'land', biome: 'ash', road: 0, danger: 'safe', bt, bn, ent, flr, pw: 0, og: 1 });
