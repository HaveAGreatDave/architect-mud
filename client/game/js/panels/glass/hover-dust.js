// What a hover car's fans throw up off the road: dust rolling out from under it, grit, and the street's
// litter tumbling away and settling (docs/proposals/ambient-traffic.md).
//
// A contact says how hard its fans beat the ground in `wash`, 0..1 (client/shared/street-traffic.js and
// sky-traffic.js: full as one lands or lifts, a trace as it drives). A piece is thrown once, where the
// car was, and stays in the world: the car drives out of its own dust. Each piece is then a function of
// its age, so a dropped frame skips ahead and nothing drifts.
//
// Pure: no canvas and no GL. windshield.js drawHoverDust steps it and puts the pieces in its sinks.
import { TILE_M } from '../../../../shared/world-scale.js';

// Thrown a second at full wash, and the most alive at once.
export const DUST = { puffs: 46, grit: 34, litter: 16, max: 480, reach: 9 };
const M = 1 / TILE_M;
const PUFF = 0, GRIT = 1, LITTER = 2;
// Litter by colour and size, metres: paper, card, a wrapper, a leaf.
const SCRAPS = [[[226, 220, 202], 0.32, 0.23], [[150, 116, 76], 0.3, 0.24], [[186, 58, 44], 0.2, 0.13], [[112, 104, 56], 0.15, 0.1]];

let live = [], last = 0, seed = 1;
const owed = new Map();   // contact id → what each kind has owing, so a low rate still comes out even
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
export function resetDust() { live = []; last = 0; seed = 1; owed.clear(); }
export const dustCount = () => live.length;

function throwOne(kind, x, y, now, wash) {
  const a = rnd() * Math.PI * 2, r = 0.7 + rnd() * 1.1;
  const p = { kind, x: x + Math.cos(a) * r * M, y: y + Math.sin(a) * r * M, ca: Math.cos(a), sa: Math.sin(a), t0: now, k: wash, h: rnd(), h2: rnd() };
  if (kind === PUFF) { p.v = 3.5 + 4 * rnd(); p.drag = 2.1; p.life = 1.3 + 1.3 * rnd(); }
  else if (kind === GRIT) { p.v = 5 + 5 * rnd(); p.drag = 1.8; p.up = 0.8 + 1.8 * rnd(); p.life = 0.5 + 0.4 * rnd(); }
  else { p.v = 3 + 4 * rnd(); p.drag = 1.3; p.up = 1.4 + 2.2 * rnd(); p.life = 3.5 + 2.5 * rnd(); p.scrap = SCRAPS[Math.floor(rnd() * SCRAPS.length)]; }
  live.push(p);
}

// One frame on. `cars`: [{ id, x, y, wash, dry }] in world tiles; `dry` false throws no dust or litter,
// only a little spray.
export function stepDust(cars, now) {
  const dt = last && now > last ? Math.min(0.1, (now - last) / 1000) : 0;
  if (now < last) live = [];
  last = now;
  let n = 0;
  for (const p of live) if (now - p.t0 < p.life * 1000) live[n++] = p;
  live.length = n;
  if (owed.size > 40) owed.clear();
  for (const c of cars) {
    if (!(c.wash > 0.02)) continue;
    let o = owed.get(c.id);
    if (!o) owed.set(c.id, o = [0, 0, 0]);
    o[PUFF] += DUST.puffs * c.wash * dt;
    if (c.dry) { o[GRIT] += DUST.grit * c.wash * c.wash * dt; o[LITTER] += DUST.litter * c.wash * c.wash * dt; }
    for (let k = 0; k < 3; k++) for (; o[k] >= 1; o[k]--) if (live.length < DUST.max) throwOne(k, c.x, c.y, now, c.wash);
  }
}

// Every piece as it is at `now`. `wind`: [x, y] m/s.
//   puff(x, y, z, r, a)                  tiles, its radius in metres, opacity
//   grit(x, y, z, a)
//   scrap(corners, rgb, a)               four [x, y, z] in tiles
export function eachDust(now, wind, { puff, grit, scrap }) {
  for (const p of live) {
    const t = (now - p.t0) / 1000, u = t / p.life;
    if (u < 0 || u >= 1) continue;
    const go = p.v / p.drag * (1 - Math.exp(-p.drag * t));   // metres out
    if (p.kind === PUFF) {
      const w = 0.55 * t * u;
      puff(p.x + (p.ca * go + wind[0] * w) * M, p.y + (p.sa * go + wind[1] * w) * M, (0.15 + (0.35 + 0.75 * p.h) * t) * M,
        0.4 + 1.5 * Math.sqrt(u) * (0.7 + 0.6 * p.h2), Math.min(1, t / 0.12) * (1 - u) ** 1.5 * (0.35 + 0.65 * p.k));
    } else if (p.kind === GRIT) {
      const z = p.up * t - 4.9 * t * t;
      if (z > 0) grit(p.x + p.ca * go * M, p.y + p.sa * go * M, z * M, 1 - u);
    } else {
      // It flutters: the air stops it falling faster than 1.1 m/s. `down` is when it meets the road.
      const fall = 1.1, zAt = (s) => (p.up + fall) / 2.6 * (1 - Math.exp(-2.6 * s)) - fall * s;
      const z = Math.max(0, zAt(t)), air = Math.min(1, z / 0.25);
      const down = ((p.up + fall) / 2.6) / fall, spin = Math.min(t, down + (1 - Math.exp(-3 * Math.max(0, t - down))) / 3);
      const x = p.x + (p.ca * go + wind[0] * 0.3 * spin) * M, y = p.y + (p.sa * go + wind[1] * 0.3 * spin) * M;
      const yaw = p.h * 6.3 + spin * (2 + 5 * p.h2), tilt = air * Math.sin(spin * (6 + 5 * p.h) + p.h2 * 6);
      const [rgb, L, W] = p.scrap, cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt * 1.4), st = Math.sin(tilt * 1.4);
      const at = (l, w) => [x + (cy * l * ct - sy * w) * M, y + (sy * l * ct + cy * w) * M, (0.03 + Math.max(0, z + l * st)) * M];
      scrap([at(-L / 2, -W / 2), at(L / 2, -W / 2), at(L / 2, W / 2), at(-L / 2, W / 2)], rgb, Math.min(1, (1 - u) * 4));
    }
  }
}
