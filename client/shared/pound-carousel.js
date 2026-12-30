// THE POUND'S CAROUSEL: a rotary car park, sixteen cradles hung on a loop of chain that goes up an open steel frame and
// down a pit under the yard. Vehicles come and go at ground level, on the loop's left-hand run, which is in line with the gate.
//
// The frame stands still and is the building's (client/game/js/panels/glass/models/vehicle-pound.js, the `vehicle_pound`
// arm); the cradles, the vehicles in them and the four wheels go round and are drawn apart from it, once a paint, in
// every seat (client/game/js/panels/glass/car-carousel.js). Both read the numbers here, so a cradle can't leave its rail.
//
// Metres, in the arm's own frame: x to the right as you face the gate, y out toward the street, z up. The loop stands in
// the x-z plane, so a vehicle drives straight in through the gate and hangs nose to the street all the way round.
//
// Where the loop has got to is a function of the wall clock and the tile, like a flock of birds: nobody sends it, and two
// people outside see the same car come down. The one thing sent is A RUN: somebody has paid, and the loop goes and gets
// theirs from the bottom of the pit (plugins/towing tells everybody when). Pure: no DOM, no clock of its own, no imports.

export const CAROUSEL = {
  X: 0.35, Y: -3.7,     // the middle of the loop on the tile. Its left-hand run (X - R) is where a cradle meets the ground
  N: 16,                // cradles
  R: 3.0,               // from an axle to the pins the cradles hang from
  ARM: 1.85,            // the chain runs this far inside the pins, on arms. ⚠ So the way out of a cradle is clear of it
  PITCH: 3.55,          // cradle to cradle along the loop. ⚠ R and PITCH are solved together: two vehicles passing over
                        // the top clear each other by a few centimetres (scripts/shapes/pound-carousel.mjs)
  TOP: 13.87,           // the upper axles
  DOCK: 0.10,           // a cradle's floor when it's stopped at the yard
  HANG: 2.25,           // from a cradle's floor up to the pin it hangs from
  DEEP: 2.72,           // the cradle's hangers, before and behind its middle
  RAIL: 3.02,           // the chain and its wheels, before and behind the middle
  FRAME: 3.36,          // the frame's two faces
  POST: 4.98,           // its corner posts, either side of the middle
  DECK: [1.30, 2.62],   // half a cradle's floor, across and along
  PIT: [4.6, 3.2],      // half the opening in the yard, across and along
};
const C = CAROUSEL;
export const LOOP_M = C.N * C.PITCH;
export const STRAIGHT_M = (LOOP_M - 2 * Math.PI * C.R) / 2;
export const HUB_HIGH = C.TOP;
export const HUB_LOW = HUB_HIGH - STRAIGHT_M;           // about 5 m under the yard
export const FRAME_TOP = HUB_HIGH + C.R + 0.55;
export const PIT_FLOOR = HUB_LOW - C.R - C.HANG - 0.45;

const mod = (a, n) => ((a % n) + n) % n;

// A pin `s` metres round the loop from the bottom: [x from the middle, z]. Up the right-hand side first.
export function pinAt(s) {
  s = mod(s, LOOP_M);
  const q = Math.PI * C.R / 2;
  if (s < q) { const a = s / C.R; return [C.R * Math.sin(a), HUB_LOW - C.R * Math.cos(a)]; }
  s -= q;
  if (s < STRAIGHT_M) return [C.R, HUB_LOW + s];
  s -= STRAIGHT_M;
  if (s < 2 * q) { const a = s / C.R; return [C.R * Math.cos(a), HUB_HIGH + C.R * Math.sin(a)]; }
  s -= 2 * q;
  if (s < STRAIGHT_M) return [-C.R, HUB_HIGH - s];
  s -= STRAIGHT_M;
  const a = s / C.R;
  return [-C.R * Math.cos(a), HUB_LOW - C.R * Math.sin(a)];
}
// Which way is out from the loop at a pin: [x, z]
export function outAt([x, z]) {
  const hz = Math.max(HUB_LOW, Math.min(HUB_HIGH, z)), l = Math.hypot(x, z - hz) || 1;
  return [x / l, (z - hz) / l];
}

// ── THE CLOCK ──
// It stands still most of the time: every REST_MS it moves a few cradles one way or the other, then waits, always with one
// of them level with the yard.
const REST_MS = 48000;
const STEP_MS = 7000;                    // a cradle's worth of travel
const RUNS = [2, -1, 3, 1, -2, 4];       // the turns in order, over and over; they come to 7, so every cradle gets its stop
const NET = RUNS.reduce((a, b) => a + b, 0);
const ease = (u) => u * u * (3 - 2 * u);
/** From the bottom of the loop up its left-hand side to a cradle stopped at the yard, metres. */
export const TO_DOCK = Math.PI * C.R / 2 + C.DOCK + C.HANG - HUB_LOW;
function clockAt(ms, seed) {
  const t = ms + mod(seed, 1) * REST_MS, k = Math.floor(t / REST_MS), i = mod(k, RUNS.length);
  let at = mod(Math.floor(k / RUNS.length) * NET, C.N);
  for (let j = 0; j < i; j++) at += RUNS[j];
  const n = RUNS[i], u = (t - k * REST_MS) / (Math.abs(n) * STEP_MS), moving = u < 1;
  return { s: mod((at + n * (moving ? ease(u) : 1)) * C.PITCH - TO_DOCK, LOOP_M), moving };
}

// ── A RUN ── `t0` when it starts, by the same clock. The empty cradle that's deepest in the pit has the vehicle on it: up it
// comes on the left-hand run, it stops level, the vehicle drives out of the gate, and the loop goes back to its own business.
// ⚠ THE TIMES ARE THE SAME WHATEVER THE DISTANCE, so the server knows when the vehicle is in the street without knowing where
//    anybody's loop has got to.
export const RUN = { RISE: 16000, WAIT: 1400, OUT: 7000, BACK: 14000 };
export const RUN_OUT_MS = RUN.RISE + RUN.WAIT + RUN.OUT;      // from the start till it's stood in the street
export const RUN_MS = RUN_OUT_MS + RUN.BACK;
/** Where a vehicle driving out has got to, `u` 0 to 1: [across, along] in metres from its cradle's middle. It ends in the middle of the street tile. */
export function outPath(u, tile) {
  const k = ease(u);   // straight till its tail is out of the gate
  return [ease(Math.max(0, (k - 0.66) / 0.34)) * (C.R - C.X), k * (tile - C.Y)];
}
const signed = (s) => mod(s + LOOP_M / 2, LOOP_M) - LOOP_M / 2;
// from a to b in `ms`, leaving at speed va and arriving at vb (metres a ms)
function glide(a, b, va, vb, ms, u) {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * va * ms + (3 * u2 - 2 * u3) * b + (u3 - u2) * vb * ms;
}
const speedAt = (ms, seed) => signed(clockAt(ms + 25, seed).s - clockAt(ms - 25, seed).s) / 50;

/** { s: how far round the loop cradle 1 is, moving, run: null or { k, out } }: `k` the cradle it's in, `out` 0 still on it to 1 gone. */
export function carouselAt(ms, seed = 0, run = null) {
  const e = run ? ms - run.t0 : -1;
  if (!(e >= 0 && e < RUN_MS)) return { ...clockAt(ms, seed), run: null };
  const a = clockAt(run.t0, seed).s;
  // the empty cradle nearest the bottom, by how far it has to come. All of them in reach are well under the yard
  let k = 0, r = 1e9;
  for (let i = 0; i < C.N; i++) if (!STORED[i]) { const x = signed(a + i * C.PITCH); if (Math.abs(x - C.PITCH / 2) < Math.abs(r - C.PITCH / 2)) { r = x; k = i; } }
  const dock = a - r - TO_DOCK;
  if (e < RUN.RISE) return { s: mod(glide(a, dock, speedAt(run.t0, seed), 0, RUN.RISE, e / RUN.RISE), LOOP_M), moving: true, run: { k, out: 0 } };
  if (e < RUN_OUT_MS) return { s: mod(dock, LOOP_M), moving: false, run: { k, out: Math.max(0, (e - RUN.RISE - RUN.WAIT) / RUN.OUT) } };
  const end = run.t0 + RUN_MS, b = dock + signed(clockAt(end, seed).s - dock), u = (e - RUN_OUT_MS) / RUN.BACK;
  return { s: mod(glide(dock, b, 0, speedAt(end, seed), RUN.BACK, u), LOOP_M), moving: true, run: { k, out: 1 } };
}

// ── WHAT'S IN IT ──
// One vehicle a cradle, null an empty one. The paint is what it was; `dust` is how long it has been here, 0 to 1.
// ⚠ EVERY FOURTH IS EMPTY, so there's always one down the pit for a run to put somebody's on. A hornet
// is too tall to go next to one: the widest car there is might be put there (scripts/shapes/pound-carousel.mjs).
export const STORED = [
  { cls: 'regent', base: '#5a2230', trim: '#c8b890', dust: 0.35 },
  { cls: 'merlin', base: '#c9a227', trim: '#20242a', dust: 0.15 },
  null,
  { cls: 'regent', base: '#d8d4c6', trim: '#4a4e52', dust: 0.7 },
  { cls: 'hornet', base: '#a8447e', trim: '#e8e0e8', dust: 0.5 },
  { cls: 'regent', base: '#2f6a58', trim: '#d0d4c8', dust: 0.45 },
  null,
  { cls: 'merlin', base: '#7a8086', trim: '#30343a', dust: 0.9 },
  { cls: 'wolverine', base: '#3c5a86', trim: '#c8d0d8', dust: 0.25 },
  { cls: 'merlin', base: '#b8432e', trim: '#ece6da', dust: 0.6 },
  null,
  { cls: 'regent', base: '#6a5a3a', trim: '#d8d0bc', dust: 0.8 },
  { cls: 'hornet', base: '#2c3440', trim: '#c86a2a', dust: 0.3 },
  { cls: 'regent', base: '#8a4a24', trim: '#e0d2b4', dust: 0.55 },
  null,
  { cls: 'merlin', base: '#4a5a34', trim: '#d8d8c8', dust: 0.4 },
];
