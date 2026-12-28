// WHERE A FALL IS IN THE WORLD: metres of real sky (skydive.js) on to the map GLASS draws.
//
// The world isn't drawn to scale above the rooftops. An aircraft's eye climbs as the square root of its altitude
// (world-scale.js heightToZ) and it crosses the map many times slower than its airspeed, so a flight across Coldwater
// takes minutes and still shows a map. A street, and anybody on it, is drawn at true size.
//
// A parachutist goes from one to the other, so both are written here once:
//
//   skyZ(m)      the height GLASS draws somebody `m` metres up. The aircraft's curve up high, so you leave a bike from
//                exactly where the bike is, and true size for the last 17 m, where the flare is timed by eye. The two
//                cross at 17 m; a soft minimum takes the corner off.
//   skyPace(m)   how many tiles a metre of travel crosses. ⚠ THE SAME SQUEEZE AS THE HEIGHT, on purpose: the map up
//                there is short in height by some factor, so it has to be short along the ground by the same one, or a
//                canopy that glides three metres for every one it drops would look as if it hardly sank at all. This
//                keeps the angle you see the angle you fly.
//
// Pure: no DOM, no state. The view, the server and scripts/flight/skydive-smoke.mjs all read it.
import { heightToZ, m2t, t2m } from './world-scale.js';

const SOFT = 6;
const softMin = (a, b) => (a <= 0 || b <= 0 ? Math.min(a, b) : (a ** -SOFT + b ** -SOFT) ** (-1 / SOFT));

/** World z, in tiles, of somebody `m` metres over the street. Under it (a cutting, the sea) is true size. */
export const skyZ = (m) => (m <= 0 ? m2t(m) : softMin(m2t(m), heightToZ(m, 0)));

/** Tiles crossed for each metre travelled at that height: 0.056 on the street, a ninth of it at 300 m. */
export function skyPace(m) {
  const h = Math.max(0.5, m * 0.01), a = Math.max(0, m - h);
  return Math.min(m2t(1), (skyZ(m + h) - skyZ(a)) / (m + h - a));
}

// The strongest wind anybody's asked to land in, m/s at ten metres: past this a canopy goes backwards over the ground.
const WIND_CAP = 6;
/** The wind as the sums want it, [east, south] m/s, from the sky's own kph and the bearing it blows toward. */
export function windVec(kph, dir) {
  const v = Math.min(WIND_CAP, Math.max(0, kph || 0) / 3.6), a = (dir ?? 220) * Math.PI / 180;
  return [Math.sin(a) * v, -Math.cos(a) * v];
}

/** How high in metres you are when you're drawn at `z`: what a rooftop at that height is to somebody falling past it. */
export function skyM(z) {
  if (z <= 0) return t2m(z);
  let lo = 0, hi = 30000;
  for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (skyZ(m) < z) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
