// client/shared/trip-space.js
//
// THE PLACES A DISSOCIATIVE PUTS YOU (docs/proposals/altered-states.md, part B). A dream template can carry a `space`, and
// then the room it makes is a 3-D place only you can see, drawn by client/game/js/panels/trip-space.js over the real
// view while your body lies where it fell. This file is what both ends have to agree on: the kinds there are, how high
// the ground is in each, and how far you walk to leave one.
//
// A `space` is `{ kind, tint?, seed? }`. The kind picks the shape (gl/trip-space-glsl.js has one block of GLSL for each)
// and the row here says how it behaves. Everything is in metres, y is up, and your room, the lit rectangle you've been
// carried away from, starts at -z.
//
//   rest    how far off your room settles once you've gone under
//   hold    how much of a step towards it is taken back: 1 and you never gain on it, above 1 and it draws away
//   turn    how much nearer it comes for each second you have your back to it (metres; it stops at half of `rest`)
//   size    half the height of your room's picture at `rest`, in metres
//   lift    how far its middle hangs above your eye, on top of what the ground climbs between you
//   pace    how fast you walk
//   slide   metres a second you're carried away from it whatever you do
//   gate    how far you go to leave by one of the ways out
//   wall    how far you can get from the middle, where the place has walls (the smallest room)
export const SPACE_KINDS = Object.freeze({
  funnel:   { rest: 34, hold: 1.25, turn: 0.9, size: 2.6, lift: 1.25, pace: 2.0, slide: 0.55, gate: 17 },
  farend:   { rest: 46, hold: 1, turn: 0.5, size: 1.45, lift: -0.15, pace: 2.4, slide: 0, gate: 18 },
  back:     { rest: 19, hold: 1, turn: 0.4, size: 2.7, lift: 1.1, pace: 1.8, slide: 0, gate: 14 },
  continents: { rest: 60, hold: 1.1, turn: 1.2, size: 3.2, lift: 7, pace: 3.0, slide: 0.15, gate: 24 },
  hum:      { rest: 30, hold: 1.05, turn: 0.7, size: 1.7, lift: 1.2, pace: 2.0, slide: 0, gate: 17 },
  inventory: { rest: 40, hold: 1.1, turn: 0.6, size: 1.6, lift: 0.8, pace: 2.0, slide: 0, gate: 17 },
  piles:    { rest: 28, hold: 1.1, turn: 0.6, size: 1.8, lift: 1.4, pace: 1.9, slide: 0, gate: 16 },
  shelf:    { rest: 52, hold: 1.1, turn: 1.0, size: 2.2, lift: 5, pace: 1.6, slide: 0, gate: 10 },
  smallest: { rest: 1.27, hold: 1, turn: 0, size: 0.17, lift: 0.05, pace: 0.7, slide: 0, gate: 1.15, wall: 1.15 },
  low:      { rest: 36, hold: 1.1, turn: 0.7, size: 0.85, lift: -0.2, pace: 1.7, slide: 0, gate: 17 },
});
export const isSpaceKind = (k) => typeof k === 'string' && Object.hasOwn(SPACE_KINDS, k);

/** A template's `space` as it's sent, or null for one with none or one nothing draws: that room stays in words. */
export function spaceOf(raw) {
  const s = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  if (!s || !isSpaceKind(s.kind)) return null;
  const out = { kind: s.kind };
  if (Array.isArray(s.tint) && s.tint.length === 3 && s.tint.every((n) => Number.isFinite(n) && n >= 0 && n <= 2)) out.tint = s.tint;
  if (Number.isFinite(s.seed)) out.seed = s.seed;
  return out;
}

// THE GROUND under a spot, by kind. The shader draws the same surfaces from the same numbers (gl/trip-space-glsl.js), so
// change one and change the other: scripts/shapes/tripspace-smoke.mjs reads both.
export const FUNNEL = Object.freeze({ slope: 0.17, r: 5.2 });
export const HUM_WAVE = Object.freeze({ k: 1.7, w: 1.1, amp: 0.05 });
const GROUND = {
  // the bottom of a pipe running down along +z, so the sides climb as you walk off its middle
  funnel: (x, z) => -FUNNEL.slope * z + FUNNEL.r - Math.sqrt(Math.max(0.3, FUNNEL.r * FUNNEL.r - x * x)),
  hum: (x, z, t) => HUM_WAVE.amp * Math.sin(Math.hypot(x, z) * HUM_WAVE.k - t * HUM_WAVE.w),
};
export const groundAt = (kind, x, z, t = 0) => (GROUND[kind] ? GROUND[kind](x, z, t) : 0);

/** Where you can stand: a spot kept inside what the place has for sides. */
export function keepIn(kind, x, z) {
  if (kind === 'funnel') return [Math.max(-3.6, Math.min(3.6, x)), z];
  if (kind === 'farend') return [Math.max(-1.9, Math.min(1.9, x)), z];
  if (kind === 'shelf') return [Math.max(-9, Math.min(9, x)), Math.max(-1.5, Math.min(8.5, z))];
  // the long tables are solid, one every 8 m, so you're in the aisle you arrived in for good
  if (kind === 'inventory') { const t = Math.round(x / 8) * 8, d = x - t; return [Math.abs(d) < 1.75 ? t + (d < 0 ? -1.75 : 1.75) : x, z]; }
  return [x, z];
}

/** Where you're stood when you arrive. */
export const startAt = (kind) => (kind === 'inventory' ? [2.6, 0] : kind === 'shelf' ? [0, 2] : [0, 0]);

/**
 * The ways out of a place, as bearings: degrees, 0 the way your room is, clockwise. A dream's exits say north and up and
 * mean nothing by it, so they're spread over the ground behind you and never at your room.
 */
const BEARINGS = { funnel: [180, 172, 188], farend: [180, 176, 184], shelf: [90, 270, 60], smallest: [180, 90, 270] };
// where a bearing won't do: all three in the one aisle, clear of each other, and the shelf's third against the wall
const PLACES = { inventory: [[5.6, 17], [2.3, 25], [5.6, -6]], shelf: [null, null, [0, 8.4]] };
export const exitBearing = (kind, i) => (BEARINGS[kind] || [152, 214, 105])[i % 3];

// ── WALKING IN ONE ───────────────────────────────────────────────────────────
// Plain numbers, no page: the panel steps it and draws what it says, and the gate walks it by itself. `yaw` is degrees,
// 0 facing your room, clockwise.
const RAD = Math.PI / 180;
export const EYE = 1.62;
const INTRO_S = 4.6, NEAR_H = 1.5, GATE_NEAR = 2.2, PUSH_S = 1.6;

/** `fill` is how far off the picture is when it fills the view exactly, which is where it starts and where it ends. */
export function createWalk(kind, { exits = 0, fill = 1, calm = false, intro = true } = {}) {
  const K = SPACE_KINDS[kind], [x, z] = startAt(kind);
  return { kind, x, z, yaw: 0, pitch: 0, vx: 0, vz: 0, t: 0, near: fill, far: K.rest, intro: intro && !calm ? 0 : 1, D: intro && !calm ? fill : K.rest, calm, push: 0,
    gates: Array.from({ length: Math.min(3, exits) }, (_, i) => { const b = exitBearing(kind, i), at = PLACES[kind]?.[i]; return at ? { b: Math.atan2(at[0], -at[1]) / RAD, x: at[0], z: at[1] } : { b, x: Math.sin(b * RAD) * K.gate, z: -Math.cos(b * RAD) * K.gate }; }) };
}
const ease = (k) => k * k * (3 - 2 * k);
/**
 * One step. `input` is { fwd, side } from -1 to 1. Returns the index of the way out they've walked into, or -1.
 *
 * YOUR ROOM NEVER GETS CLOSER BECAUSE YOU WENT TO IT. `hold` gives back what a step towards it gained, and more. Turn
 * your back and it comes up behind you; look at it and it settles back to where it was.
 */
export function stepWalk(W, dt, input = {}) {
  const K = SPACE_KINDS[W.kind];
  W.t += dt;
  if (W.intro < 1) {
    W.intro = Math.min(1, W.intro + dt / INTRO_S);
    // slides away the way a thing does at a steady speed: by a share of how far off it already is
    W.D = W.near * Math.pow(W.far / W.near, ease(W.intro));
  }
  const s = Math.sin(W.yaw * RAD), c = Math.cos(W.yaw * RAD), f = input.fwd || 0, a = input.side || 0, n = Math.max(1, Math.hypot(f, a));
  // there's no hurry in your legs, and you go on a little after you've stopped
  const k = 1 - Math.exp(-dt / 0.45), go = K.pace * (f < 0 ? 0.75 : 1) / n;
  W.vx += ((s * f + c * a) * go - W.vx) * k;
  W.vz += ((-c * f + s * a) * go - W.vz) * k;
  const x0 = W.x, z0 = W.z;
  let x = W.x + W.vx * dt, z = W.z + W.vz * dt + (W.calm ? 0 : K.slide * dt);
  if (K.wall) { const r = Math.hypot(x, z); if (r > K.wall) { x *= K.wall / r; z *= K.wall / r; } }
  [W.x, W.z] = keepIn(W.kind, x, z);
  if (W.intro >= 1) {
    const toward = -(W.z - z0);
    W.D += toward > 0 ? toward * (K.hold - 1) : -toward;
    if (c < 0.1) W.D = Math.max(W.far * 0.5, W.D - K.turn * dt);
    else if (W.D < W.far) W.D = Math.min(W.far, W.D + K.turn * 0.6 * dt);
    W.D = Math.min(W.D, W.far * 1.7);
  }
  // a wall gives if you lean on it for long enough
  const near = K.wall ? 0.5 : GATE_NEAR, moving = Math.hypot(W.vx, W.vz) > 0.2;
  let at = -1;
  W.gates.forEach((g, i) => { if (Math.hypot(W.x - g.x, W.z - g.z) < near) at = i; });
  if (K.wall) { W.push = at >= 0 && moving ? W.push + dt : 0; if (W.push < PUSH_S) at = -1; }
  else if (Math.hypot(W.x - x0, W.z - z0) < 1e-6) at = -1;
  return at;
}
// the clock the ground moves on: the one the picture's drawn on, which reduced motion slows, or the walk's own
const clockOf = (W) => W.clock ?? W.t;
export const eyeOf = (W) => groundAt(W.kind, W.x, W.z, clockOf(W)) + (W.kind === 'smallest' ? 1.4 : EYE) + (W.kind === 'continents' && !W.calm ? 0.14 * Math.sin(W.t * 0.4) : 0);
// Up close it's no taller than you are, so its foot is never through the floor on the way out.
const nearH = (kind) => Math.min(NEAR_H, SPACE_KINDS[kind].size);
/** Where your room's picture hangs now: its middle, and half its height. */
export function windowOf(W) {
  const K = SPACE_KINDS[W.kind], k = Math.min(1, Math.max(0, (W.D - W.near) / Math.max(0.01, W.far - W.near))), h0 = nearH(W.kind);
  const climb = groundAt(W.kind, 0, W.z - W.D, clockOf(W)) - groundAt(W.kind, 0, W.z, clockOf(W));
  // straight ahead of your eye until it's got somewhere, then where the place hangs it
  return { x: (1 - k) * W.x, y: eyeOf(W) + K.lift * k + climb * Math.min(1, k * 8), z: K.wall ? Math.max(W.z - W.D, -K.wall - 0.12) : W.z - W.D, h: h0 + (K.size - h0) * k };
}
/** How far off the picture fills a view `tanHalf` (the tangent of half its upright angle). */
export const fillAt = (kind, tanHalf) => nearH(kind) / tanHalf;
/** How far it's gone, 0 filling the view and 1 where it settles, by the share its distance has grown. */
export const goneBy = (W) => Math.min(1, Math.max(0, Math.log(W.D / W.near) / Math.log(W.far / W.near)));
