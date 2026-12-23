// ERUPTIONS: when a volcano goes off, worked out from the wall clock and nothing else.
//
// Like the birds and the sky lanes, an eruption is a pure function of its landform and Date.now(), so
// every player sees the same one at the same moment and the server says nothing. `eruption` on the
// landform (content/map/wildlands.json) is { every, last } in seconds: one eruption in each `every`,
// at a different time in it, `last` seconds long. gl/volcano.js draws it and eruption-sound.js is heard.
//
// The run of one: the mountain shakes for BUILD seconds while the lake climbs, then it bursts, holds
// with a throb in it, and dies away. The lava that comes over the lip runs down the flows as a surge.
export const BUILD = 18;
const LAKE_RISE = 3;      // tiles the lake climbs in the biggest one
const SURGE_LASTS = 95;   // seconds a surge takes to run off the foot of the longest flow
const ss = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const roll = (n, salt) => { let h = Math.imul((n | 0) ^ (salt * 0x9e3779b1), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

// When the eruption of slot `n` starts, ms, and how big it is, 0.65 to 1.
export function eruptionSlot(spec, n) {
  const room = Math.max(0, spec.every - spec.last - SURGE_LASTS);
  return { n, start: (n * spec.every + roll(n, 1) * room) * 1000, size: 0.65 + 0.35 * roll(n, 2) };
}
// `t` seconds into one of `size`: { power 0..1, surge, lake }. surge is the seconds since the lava came
// over the lip, or -1 before it does; lake is how far the lake has risen, in tiles. It's at its highest
// as it bursts, and drops as it pours out.
export function eruptionShape(spec, t, size = 1) {
  if (!(t >= 0) || t > spec.last + SURGE_LASTS) return { t: -1, power: 0, surge: -1, size: 0, lake: 0 };
  const hold = spec.last * 0.55;
  const throb = 0.86 + 0.09 * Math.sin(t * 0.9) + 0.05 * Math.sin(t * 2.3 + 1);
  const p = t < BUILD ? 0.22 * ss(0, BUILD, t) : 0.22 + 0.78 * ss(BUILD, BUILD + 3, t);
  const lake = LAKE_RISE * size * ss(0, BUILD, t) * (1 - 0.45 * ss(BUILD + 1, BUILD + 14, t)) * (1 - ss(hold, spec.last, t));
  return { t, lake, power: size * p * (t < BUILD ? 1 : throb) * (1 - ss(hold, spec.last, t)), surge: t >= BUILD + 1 ? t - BUILD - 1 : -1, size };
}
export function eruptionAt(spec, ms) {
  if (!spec || !(spec.every > 0)) return null;
  const s = eruptionSlot(spec, Math.floor(ms / 1000 / spec.every));
  return { n: s.n, ...eruptionShape(spec, (ms - s.start) / 1000, s.size) };
}
