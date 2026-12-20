// Is a car's motion smooth? Sampled at 60 frames a second, the change from one frame to the next in how
// fast it's going, climbing, turning, pitching and rolling, and the worst of each. A step in any of them
// is a stutter you can see, even when the car never jumps. Shared by the sky-traffic and street-traffic
// gates; not a gate itself.
import { TILE_M, FT_M } from '../../client/shared/world-scale.js';

export const FRAME_MS = 1000 / 60;
const ang = (a, b) => ((b - a + 540) % 360) - 180;
// The most a frame may change each: m/s over the ground, m/s of climb, and degrees a second.
export const LIMITS = { speed: 0.6, climb: 0.6, hdg: 4, pitch: 5, bank: 5 };

// `at(ms)` gives the car or null. Follows every car from t0 to t1 and returns the worst step of each kind,
// with when it happened and what it was doing.
export function worstSteps(at, t0, t1) {
  const worst = {};
  let a = null, b = null;                      // the two frames before
  for (let t = t0; t < t1; t += FRAME_MS) {
    const c = at(t);
    if (a && b && c && a.id === c.id && b.id === c.id) {
      const k = 1000 / FRAME_MS, m = TILE_M * k;
      const step = {
        speed: Math.hypot((c.x - b.x) - (b.x - a.x), (c.y - b.y) - (b.y - a.y)) * m,
        climb: Math.abs((c.alt - b.alt) - (b.alt - a.alt)) * FT_M * k,
        hdg: Math.abs(ang(b.hdg, c.hdg) - ang(a.hdg, b.hdg)) * k,
        pitch: Math.abs((c.pitch - b.pitch) - (b.pitch - a.pitch)) * k,
        bank: Math.abs((c.bank - b.bank) - (b.bank - a.bank)) * k,
      };
      for (const n in step) if (!(step[n] <= (worst[n]?.v ?? -1))) worst[n] = { v: step[n], t, alt: b.alt };
    }
    a = b; b = c;
  }
  return worst;
}
export function stepFails(worst, limits = LIMITS) {
  return Object.keys(limits).filter((n) => worst[n] && !(worst[n].v <= limits[n]))
    .map((n) => `${n} steps ${worst[n].v.toFixed(2)} in one frame at ${worst[n].alt.toFixed(0)} ft (limit ${limits[n]})`);
}
