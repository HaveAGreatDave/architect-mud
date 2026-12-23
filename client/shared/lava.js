// Where lava is, for anything that can touch it. Touching it kills whoever does and destroys what
// they're in: the cockpit asks this each frame, the server when somebody lands or bails out.
//
// It's the lava you see: the flows and the lake (coneAt's `lava`), the lake risen in an eruption, and
// the fountain standing on it. A flow that's gone cold is rock. gl/volcano.js floods the crater by the
// same sums (`lakeLift`), so a change here is a change there.
import { coneAt, landforms, BAND_Z } from './wildlands.js';
import { eruptionAt } from './eruption.js';

export const LAKE_SPREAD = 1.45;   // the rise fades from the crater's edge out to this many crater radii, just short of the first fall
const FOUNTAIN_R = 2.6;            // tiles: the fountain's column, where there's more lava than air
const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// The height of the top of the lava at (x, y), in tiles over the plain, or null where there's none.
// `ms` is the clock; the server and the client pass Date.now() and see the same eruption.
export function lavaTopZ(x, y, ms) {
  const c = coneAt(x, y);
  if (!c) return null;
  const ground = c.bands * BAND_Z;
  let z = c.part === 'lava' ? ground : null;
  const l = landforms().find((q) => q.id === c.id), e = l?.eruption && eruptionAt(l.eruption, ms);
  if (e && e.power > 0) {
    const r = Math.hypot(x - l.x, y - l.y), lake = (l.craterFloor ?? 0.7) * l.peakTiers * BAND_Z;
    const level = Math.min(ground, lake) + e.lake * (1 - ss(l.crater, l.crater * LAKE_SPREAD, r));
    if (level > ground + 0.02 && (z != null || r < l.crater)) z = level;   // past the crater only the river carries it
    if (e.power > 0.3 && r < FOUNTAIN_R) z = lake + (6 + 24 * (1 - r / FOUNTAIN_R)) * e.power;
  }
  return z;
}
