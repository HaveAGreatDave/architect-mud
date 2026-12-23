// STARLINGS TAKING FRIGHT: a flock that's down, on grass or on a wire, going up and coming back.
//
// A scare is a place, a moment and a few numbers. Every bird works out its own part from those: heads go up at
// once, the nearest birds leave first and the rest follow as the fright reaches them, the flock wheels round, and
// then they drop back in one at a time. In the air they're the real flock (gl/murmur-gpu.js), not a drawn path.
//
//   falseAlarm   the ones nothing caused. Off the flock's own clock, so everybody watching sees the same one
//   flushRange   how near a thing gets before they go
//   scareTurn    when one bird goes, when it starts back and when it lands
//   SCARE_GLSL   the same sums in the shader. ⚠ CHANGE ONE, CHANGE THE OTHER (scripts/shapes/starlingfeed.mjs)
//
// ⚠ A SCARE SOMEBODY CAUSED IS THAT PERSON'S OWN PICTURE, as a goose minding whoever walks up to it is. The shared
// flock is down for exactly as long as it was, and the room text never hears of it.
import { BIRD_M_PER_TILE } from '../../../shared/birds.js';

const M = 1 / BIRD_M_PER_TILE;
const frac = (x) => x - Math.floor(x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (a, k) => Math.abs(frac(Math.sin(a * 27.1 + (k - Math.floor(k / 64) * 64) * 3.117) * 97.585) * 2 - 1);

/** Metres and seconds. */
export const SCARE = {
  ripple: 11,                 // how fast the fright crosses the flock, m/s
  latest: 2.6,                // ...and the longest it takes to reach anybody
  jitter: 0.3,                // no two birds go on the same instant
  air: [5.5, 8.5],            // before the first of them starts back
  hold: 0.5,                  // a bird that left later comes back later, by this share of it
  minAir: 1.6,                // nobody is up for less
  settle: 2.6,                // from starting back to landing
  after: 3.5,                 // heads up this long once down
  wheel: 11,                  // how wide the flock wheels, metres from the middle, and a little more for a big one
  still: 3, walk: 1.7, far: 9,   // flushRange: somebody standing still, more for each m/s they're moving, and the most
  wire: 0.6,                  // ...and how much of that somebody on the ground gets from a flock up on a wire
  car: 12, plane: 24,
  slot: 38, first: 14, odds: 0.45,   // a false alarm: one chance in each slot after they've settled in
};
export const NO_REACH = 1e4, NO_RETURN = 1e6;

/** How near, in metres, somebody on foot at `speed` m/s gets before this flock goes. `nerve` is 0..1, the flock's own. */
export const flushRange = (speed, nerve) => Math.min(SCARE.far, SCARE.still + SCARE.walk * Math.max(0, speed)) * (0.8 + 0.4 * nerve);

/** When the last of `S`'s birds is down again and has stopped looking about, in seconds after it began. */
export const scareEnd = (S) => S.back + (SCARE.latest + SCARE.jitter) * SCARE.hold + S.spread + S.settle + SCARE.after;

/**
 * The fright nobody caused: { since, reach, back, dir } or null. `t` is seconds since touchdown and `secs` how long
 * the flock is down for. Half are small, a corner of the flock up and straight back. `dir` is where it starts,
 * as an angle off the middle of the flock; `size` is how far the flock reaches, in tiles.
 */
export function falseAlarm(seed, t, secs, size, spread) {
  const k = Math.floor((t - SCARE.first) / SCARE.slot);
  // the one before may still be running
  for (let j = k; j >= Math.max(0, k - 1); j--) {
    if (hash(seed, j) > SCARE.odds) continue;
    const at = SCARE.first + SCARE.slot * j + hash(seed + 0.31, j) * 18, since = t - at;
    if (since < 0) continue;
    const small = hash(seed + 0.57, j) < 0.5;
    const S = { since, reach: small ? size * 0.9 : NO_REACH, back: small ? SCARE.minAir : SCARE.air[0] + (SCARE.air[1] - SCARE.air[0]) * hash(seed + 0.83, j),
      spread: small ? 0.8 : spread, settle: SCARE.settle, dir: hash(seed + 0.13, j) * Math.PI * 2, wheel: hash(seed + 0.71, j) < 0.5 ? -1 : 1, small };
    if (at + scareEnd(S) > secs || since > scareEnd(S)) continue;
    return S;
  }
  return null;
}

/**
 * One bird's part in it: `go` and `home`, seconds after it began, and what it's doing now. `d` is how far it was from
 * the place it started, in tiles, and `rank` its place in the flock's order (rankOf in murmur.js).
 */
export function scareTurn(S, d, rank) {
  const go = Math.min(SCARE.latest, d / (SCARE.ripple * M)) + SCARE.jitter * frac(rank * 7.13);
  const goes = d <= S.reach, home = Math.max(go + SCARE.minAir, S.back + go * SCARE.hold + Math.pow(rank, 1.6) * S.spread);
  const up = goes && S.since > go && S.since < home;
  return { go, home, goes, up, landing: goes && S.since >= home ? Math.max(0, home + S.settle - S.since) : 0, heads: scareHeads(S, d, go, home, goes) };
}
function scareHeads(S, d, go, home, goes) {
  const seen = sstep(0.05, 0.25, S.since - Math.min(SCARE.latest, d / (SCARE.ripple * M)) * 0.3);
  const over = goes ? home + S.settle : 2.2;
  return seen * (1 - sstep(over + SCARE.after * 0.4, over + SCARE.after, S.since));
}
/** How uneasy a bird is about somebody `d` tiles off when they'd put the flock up at `range` tiles. */
export const waryOf = (d, range) => 1 - sstep(range * 1.1, range * 2.1, d);

const f = (x) => { const s = String(+x.toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };
/**
 * The shader's copy. uScareA: where it started, seconds since (under 0 for none), reach. uScareB: back, landing spread,
 * settle, which way the flock wheels and how wide (signed, tiles). uScareC: somebody near, x, y and the range they'd put it up at.
 */
export const SCARE_GLSL = `
uniform vec4 uScareA;
uniform vec4 uScareB;
uniform vec4 uScareC;
struct Fright { float go; float home; bool up; float heads; };
Fright scareTurn(vec2 at, float rank) {
  Fright S; S.go = 0.0; S.home = 0.0; S.up = false; S.heads = 0.0;
  if (uScareC.z > 0.0) S.heads = 1.0 - smoothstep(uScareC.z * 1.1, uScareC.z * 2.1, distance(at, uScareC.xy));
  float since = uScareA.z;
  if (since < 0.0) return S;
  float d = distance(at, uScareA.xy), lag = min(${f(SCARE.latest)}, d / ${f(SCARE.ripple * M)});
  S.go = lag + ${f(SCARE.jitter)} * fract(rank * 7.13);
  S.home = max(S.go + ${f(SCARE.minAir)}, uScareB.x + S.go * ${f(SCARE.hold)} + pow(rank, 1.6) * uScareB.y);
  bool goes = d <= uScareA.w;
  S.up = goes && since > S.go && since < S.home;
  float over = goes ? S.home + uScareB.z : 2.2;
  S.heads = max(S.heads, smoothstep(0.05, 0.25, since - lag * 0.3) * (1.0 - smoothstep(over + ${f(SCARE.after * 0.4)}, over + ${f(SCARE.after)}, since)));
  if (!goes) S.home = 0.0;
  return S;
}`;
export const SCARE_UNIFORMS = ['uScareA', 'uScareB', 'uScareC'];
export function setScare(u4f, u, S) {
  if (S && S.since != null) {
    u4f(u.uScareA, S.x, S.y, S.since, S.reach);
    u4f(u.uScareB, S.back, S.spread, S.settle, S.wheel);
  } else { u4f(u.uScareA, 0, 0, -1, 0); u4f(u.uScareB, 0, 0, 1, 1); }
  u4f(u.uScareC, S && S.near ? S.near[0] : 0, S && S.near ? S.near[1] : 0, S && S.near ? S.near[2] : 0, 0);
}
