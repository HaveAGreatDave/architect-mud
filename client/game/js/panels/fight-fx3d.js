// FIGHT FX IN THE WORLD (docs/proposals/fight-fx-3d.md). What a blow throws into the street when it lands: blood off
// a blade or a bullet, grime and spit off a fist or a club, a gun's muzzle flash, tracer and smoke, ricochet sparks off
// the ground on a miss, a shock ring on a critical, and the dust a body kicks up as it drops. The 2-D overlay
// (fight-fx.js) says the blow in words; this is the matter of it, standing in the scene, hidden by what's in front.
//
// Each effect is a record: { k, t, p, d, g, n, s, seed, to? }. `k` its kind (KINDS), `t` when it began (epoch ms, so the
// street's worker reads it on its own clock), `p` where (absolute tiles x, y and height z), `d` which way it's thrown (a
// unit vector), `g` the ground's height under it (tiles), `n` and `s` how many particles and how big and fast, as
// shares of the kind's, `seed` its roll, `to` a tracer's far end, and `age` (seconds) holds it at one moment, for a still. Nothing is stepped: gl/fight-fx3d.js works out every
// particle from the record and the time, so a frame drawn twice, or late, or on another thread, is the same frame.
//
// This file plans and keeps the records, on the page; it touches no DOM and no GL, so the worker imports KINDS too.
import { m2t } from '../../../shared/world-scale.js';

// Every kind in metres and seconds; the layer turns them into tiles. `add` 1 is light (added, blooms), 0 is matter
// (blended over, darker at night). `mode` 0 a streak from where it was to where it is, 1 a soft blob that grows, 2 a
// ring, 3 a tracer from `p` to `to`. `v` m/s thrown, `drag` 1/s, `g` m/s² down (negative rises), `life` s, `w` its
// width (m), `streak` how far behind the head the tail is (s), `spread` 0 straight along `d` to 1 any way, `grow` how
// many times wider a blob gets by its end, `a` a blob's opacity, `glow` light's brightness, `col` its colour, `hot` the
// colour it starts at.
export const KINDS = {
  blood:  { add: 0, mode: 0, n: 30, v: 3.6, drag: 2.0, g: 9.8, life: 0.8, w: 0.028, streak: 0.03, spread: 0.42, col: [0.34, 0.015, 0.025] },
  mist:   { add: 0, mode: 1, n: 7, v: 1.1, drag: 3.5, g: 0.4, life: 0.5, w: 0.11, grow: 2.6, spread: 0.6, a: 0.5, col: [0.4, 0.03, 0.045] },
  dust:   { add: 0, mode: 1, n: 9, v: 1.3, drag: 4.0, g: -0.35, life: 1.1, w: 0.15, grow: 2.4, spread: 1.0, a: 0.42, col: [0.46, 0.42, 0.37] },
  smoke:  { add: 0, mode: 1, n: 6, v: 0.9, drag: 3.0, g: -0.5, life: 1.4, w: 0.07, grow: 3.8, spread: 0.35, a: 0.32, col: [0.6, 0.6, 0.6] },
  spark:  { add: 1, mode: 0, n: 22, v: 7.0, drag: 3.2, g: 9.8, life: 0.45, w: 0.018, streak: 0.04, spread: 0.6, glow: 3.5, col: [1.0, 0.5, 0.12], hot: [1.0, 0.95, 0.8] },
  // a muzzle flash is tongues of flame thrown out of the barrel and stopped short by the air, round a small hot core
  muzzle: { add: 1, mode: 0, n: 9, v: 7.0, drag: 18, g: 0, life: 0.06, w: 0.03, streak: 0.02, spread: 0.28, glow: 5.0, col: [1.0, 0.55, 0.18], hot: [1.0, 0.95, 0.8] },
  flash:  { add: 1, mode: 1, n: 1, v: 0, drag: 1, g: 0, life: 0.05, w: 0.07, grow: 0.5, spread: 0, glow: 4.0, col: [1.0, 0.7, 0.3], hot: [1.0, 1.0, 0.9] },
  impact: { add: 1, mode: 1, n: 1, v: 0, drag: 1, g: 0, life: 0.09, w: 0.2, grow: 0.8, spread: 0, glow: 2.6, col: [1.0, 0.88, 0.66], hot: [1.0, 1.0, 1.0] },
  ring:   { add: 1, mode: 2, n: 1, v: 0, drag: 1, g: 0, life: 0.22, w: 0.9, grow: 0, spread: 0, glow: 1.6, col: [1.0, 0.82, 0.5], hot: [1.0, 1.0, 1.0] },
  tracer: { add: 1, mode: 3, n: 1, v: 0, drag: 1, g: 0, life: 0.06, w: 0.012, streak: 0.025, spread: 0, glow: 4.0, col: [1.0, 0.82, 0.45], hot: [1.0, 1.0, 0.9] },
};
export const MODES = { streak: 0, blob: 1, ring: 2, tracer: 3 };
// the longest any record lives, ms: a record older than its kind's life is dropped
const lifeMs = (r) => (KINDS[r.k]?.life || 0) * 1000 + 60;

// What a weapon's guard (paper-doll.js weaponGuard, the street's `you` guard) throws. null is bare hands.
export function familyOf(guard) {
  if (!guard) return 'fist';
  if (/Pistol|Rifle/.test(guard)) return 'gun';
  if (/Knife|Sword/.test(guard)) return 'blade';
  return 'blunt';
}

// Where on a body a called part is, in metres up from its feet on a body 1.85 m tall, and across from its middle to
// YOUR right as you face it (its left arm is on your right). The overlay's PART_AT, standing.
const PART_UP = { head: [1.62, 0], torso: [1.28, 0], left_arm: [1.2, 0.24], right_arm: [1.2, -0.24], left_leg: [0.62, 0.11], right_leg: [0.62, -0.11], feet: [0.1, 0] };

// a seeded roll in [0, 1) for part i of seed s (murmur3's finaliser: neighbouring seeds don't cluster)
function roll(s, i) {
  let h = (Math.imul(s | 0, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return h / 4294967296;
}
const norm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

// The effects of one blow of yours. `o`:
//   t        when it lands (epoch ms)
//   foe      [x, y] absolute tiles where the one you hit stands, `top` its height (m), `ground` the ground's height (tiles)
//   eye      your eyes: { x, y, z } absolute tiles, `yaw` degrees (0 north, clockwise)
//   guard    your weapon's guard (familyOf), `part` the part called, or null for centre mass
//   hit, crit, killed, seed, calm (reduced motion: no ring, a dimmer flash)
// Returns the records, in the order they're drawn.
export function planBlow(o) {
  const fam = familyOf(o.guard), s = o.seed | 0, out = [];
  const gz = o.ground ?? 0, k = (o.top || 1.85) / 1.85;
  const yaw = (o.eye.yaw || 0) * Math.PI / 180, fx = Math.sin(yaw), fy = -Math.cos(yaw), rx = -fy, ry = fx;
  // where it lands on the body: the part's height, and across it, square to the line from you
  const P = PART_UP[o.part] || PART_UP.torso;
  const hx = o.foe[0] - o.eye.x, hy = o.foe[1] - o.eye.y, hl = Math.hypot(hx, hy) || 1, ax = hx / hl, ay = hy / hl;
  const ac = m2t(P[1] * k), hit = [o.foe[0] - ay * ac, o.foe[1] + ax * ac, gz + m2t(P[0] * k)];
  // your hand: a little ahead of your eyes, right and down (the muzzle, for a gun)
  const hand = [o.eye.x + fx * m2t(0.7) + rx * m2t(0.2), o.eye.y + fy * m2t(0.7) + ry * m2t(0.2), o.eye.z - m2t(0.32)];
  const along = norm(hit[0] - hand[0], hit[1] - hand[1], hit[2] - hand[2]);
  const big = o.killed ? 2.2 : o.crit ? 1.7 : 1;
  const rec = (k2, p, d, n = 1, sz = 1, dt = 0, extra = null) => out.push({ k: k2, t: o.t + dt, p, d, g: gz, n, s: sz, seed: (s * 31 + out.length) | 0, ...(extra || {}) });

  if (fam === 'gun') {
    rec('flash', hand, along, 1, o.calm ? 0.6 : 1, -10);
    if (!o.calm) rec('muzzle', hand, along, 1, 1, -10);
    rec('smoke', hand, norm(along[0], along[1], along[2] + 0.4), 1, 1, 0);
    // a miss goes past and strikes the ground beyond, a little to one side
    const side = (roll(s, 1) - 0.5) * 2;
    const far = o.hit ? hit : [o.foe[0] + ax * m2t(2.4) + ay * m2t(0.6 * side), o.foe[1] + ay * m2t(2.4) - ax * m2t(0.6 * side), gz + m2t(0.02)];
    rec('tracer', hand, along, 1, 1, -8, { to: far });
    if (!o.hit) {
      rec('spark', far, norm(along[0], along[1], 0.9), 0.7, 1, 0);
      rec('dust', far, [0, 0, 1], 0.6, 0.8, 0);
      return out;
    }
    // through and out the far side, and a little back toward you
    rec('blood', hit, norm(along[0], along[1], along[2] + 0.15), big, 1.1);
    rec('blood', hit, norm(-along[0], -along[1], 0.3), 0.35 * big, 0.6);
    rec('mist', hit, along, big, 1);
  } else if (o.hit) {
    if (fam === 'blade') {
      // a cut sprays across the swing, to the side it was going
      const sw = (s & 1) ? 1 : -1;
      rec('blood', hit, norm(along[0] + ay * sw * 0.9, along[1] - ax * sw * 0.9, 0.35), big, 1);
      rec('mist', hit, along, big, 0.9);
    } else {
      // a fist or a club: a flat smack of light, the grime and sweat knocked off, and blood only when it's hard
      rec('impact', hit, along, 1, fam === 'blunt' ? 1.2 : 0.9);
      rec('dust', hit, norm(along[0], along[1], 0.4), fam === 'blunt' ? 0.8 : 0.5, 0.6);
      if (o.crit || o.killed || fam === 'blunt') rec('blood', hit, norm(along[0], along[1], 0.45), (fam === 'blunt' ? 0.5 : 0.35) * big, 0.8);
    }
  } else return out;
  if ((o.crit || o.killed) && !o.calm) rec('ring', hit, along, 1, o.killed ? 1.3 : 1);
  // a kill: down it goes, and the ground it lands on puffs up
  if (o.killed) rec('dust', [o.foe[0] + ax * m2t(0.6), o.foe[1] + ay * m2t(0.6), gz + m2t(0.05)], [0, 0, 1], 1.4, 1.3, 560);
  return out;
}

// ── THE RECORDS IN FLIGHT ───────────────────────────────────────────────────────────────────────────────────────────
// Kept here, read by the view each frame (freelook-view.js `fightFx`). The list handed out is the same array until
// one is added or dropped, so the worker isn't posted it again (glass/foot-host.js sendView skips a key that's the
// same object as last frame's).
const MAX = 64;
let recs = [], out = null;
export const epochNow = () => (performance.timeOrigin || 0) + performance.now();
export function fx3dPush(list) {
  if (!list || !list.length) return;
  recs.push(...list);
  if (recs.length > MAX) recs.splice(0, recs.length - MAX);
  out = recs.slice();
}
// The records alive now (or that start within the second), or null with none.
export function fx3dFrame(now = epochNow()) {
  const keep = recs.filter((r) => now - r.t < lifeMs(r));
  if (keep.length !== recs.length) { recs = keep; out = recs.length ? recs.slice() : null; }
  return recs.length ? out : null;
}
export function fx3dClear() { recs = []; out = null; }

// The records in the camera's frame, for the world pass (windshield.js glWorldOpts): `p` and `to` with the window's
// centre (acX, acY) taken off, everything else as it was. null with none.
export function fx3dSink(list, acX, acY) {
  if (!list || !list.length) return null;
  return list.map((r) => ({ ...r, p: [r.p[0] - acX, r.p[1] - acY, r.p[2]], to: r.to ? [r.to[0] - acX, r.to[1] - acY, r.to[2]] : null }));
}
