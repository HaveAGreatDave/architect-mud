// STARLINGS FEEDING ON THE GROUND: where the flock can work, how it moves over the grass, and what each bird
// is doing. Pure arithmetic off the clock; nothing here is stored or sent.
//
// A feeding flock rolls. Every bird walks slowly the way the flock is going, and the flock goes faster than
// they walk, so each one slips toward the back until it flies low over the others to the front. That's a
// conveyor: a bird's place along the flock is a phase that runs down from 1 (the front) to 0 (the back), and
// the last sliver of it is the hop. No bird looks at another, so ten thousand cost what ten do.
//
//   findRun    the strip of clear grass a flock works along, off a grid of what's in the way
//   feedParts  the fixed numbers of one bird, baked into two textures once a landing (gl/murmur-gpu.js)
//   feedSpot   where that bird is and what it's doing, t seconds after touchdown
//   FEED_GLSL  the same sums in the shader. ⚠ CHANGE ONE, CHANGE THE OTHER: scripts/shapes/starlingfeed.mjs
//              reads the constants, and only __glStarlingFeed on a real GPU compares the answers.
import { BIRD_M_PER_TILE } from '../../../shared/birds.js';

const M = 1 / BIRD_M_PER_TILE, TAU = Math.PI * 2;
const frac = (x) => x - Math.floor(x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Metres and seconds. */
export const FEED = {
  pitch: [0.9, 0.7, 0.54, 0.43],   // how much room a bird has each way, tried in turn until the flock fits
  front: 1.3,                     // the flock is this much wider than it is deep
  roll: 0.15,                     // how fast the flock moves over the grass, m/s, where it has the room
  walkShare: 0.35,                // how much of that the birds walk; the rest is what they slip back
  minRun: 4,                      // a run shorter than this isn't worth having at a wider spacing
  hopSpeed: 5, hopUp: 0.6,        // the low flight to the front: m/s, and the seconds it takes to get up and down
  bout: 4.2, boutVary: 1.6,       // one walk and one stop, seconds
  walk: 0.42,                     // the share of a bout spent walking
  along: 0.1, across: 0.2,        // how far a bout wanders off the straight, metres
  still: 0.24,                    // ...and along it when the flock has nowhere to go
  stride: 0.15,                   // metres a stride (two steps)
  vigil: 0.8,                     // a bout whose roll is over this is spent looking about, not probing
  margin: 0.6,                    // metres kept clear past the outside birds
  // a squabble: two neighbours run at each other, leap up face to face, and one is seen off
  spat: 24, spatOdds: 0.55, spatS: 3,   // a pair's chance in each `spat` seconds, and how long one lasts
  spatNear: 1.2, spatBill: 0.12,        // no further apart than this to start; how short of the middle each one stops
  spatUp: 0.3, spatOff: 0.4,            // how high they leap, and how far past its own place the loser is chased
};

// ── where ─────────────────────────────────────────────────────────────────────

/**
 * How far every cell of a grid is from the nearest blocked one (or the grid's edge), in cells: the usual
 * two-pass chamfer. `blk` is 1 where a bird can't stand.
 */
export function clearance(blk, W, H) {
  const d = new Float32Array(W * H), D = Math.SQRT2;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    if (blk[k]) { d[k] = 0; continue; }
    let v = Math.min(i, j, W - 1 - i, H - 1 - j) + 0.5;
    if (i) v = Math.min(v, d[k - 1] + 1);
    if (j) { v = Math.min(v, d[k - W] + 1); if (i) v = Math.min(v, d[k - W - 1] + D); if (i < W - 1) v = Math.min(v, d[k - W + 1] + D); }
    d[k] = v;
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i;
    let v = d[k];
    if (i < W - 1) v = Math.min(v, d[k + 1] + 1);
    if (j < H - 1) { v = Math.min(v, d[k + W] + 1); if (i) v = Math.min(v, d[k + W - 1] + D); if (i < W - 1) v = Math.min(v, d[k + W + 1] + D); }
    d[k] = v;
  }
  return d;
}

/** The size of a flock of n on the ground at `pitch` metres a bird: its depth and half its front, in tiles. */
export function flockBox(n, pitch) {
  const area = Math.max(6, n * pitch * pitch);
  const L = Math.sqrt(area / FEED.front);
  return { L: L * M, W: L * FEED.front / 2 * M };
}

/** What a run needs to be drawn: how fast the flock rolls, how fast a bird slips back, and its hop. */
function runOf(x, y, dx, dy, box, pitch, D, secs, z = 0) {
  const V = D > 0 ? Math.min(FEED.roll * M, D / Math.max(1, secs)) : 0;
  const w = V * FEED.walkShare, slip = V - w;
  const hopS = box.L / M / FEED.hopSpeed + FEED.hopUp;
  return { x, y, dx, dy, L: box.L, W: box.W, pitch, D: V * secs, V, w, slip,
    hop: slip > 0 ? Math.min(0.2, slip * hopS / box.L) : 0,          // the share of the phase spent in the air
    hopZ: clamp(0.55 + 0.08 * box.L / M, 0.6, 1.6) * M, z, secs };
}

/** A flock with nowhere to roll: it feeds where it stands. */
export function stillRun(x, y, n, turn, pitch = FEED.pitch[2], z = 0) {
  const a = turn * TAU;
  return runOf(x, y, Math.cos(a), Math.sin(a), flockBox(n, pitch), pitch, 0, 1, z);
}

/**
 * The strip of clear ground a flock of `n` works along for `secs`, or null when none will hold it.
 * `g` is { d (clearance), W, H, per (cells a tile), x0, y0 (the world place of cell 0,0's corner), w (how good each cell is, 0..1) }.
 * `roll(k)` is a hash in 0..1 for this landing, so one flock doesn't always pick the same strip.
 */
export function findRun(g, n, secs, ax, ay, roll) {
  const per = g.per, STEP = 4, DIRS = 16;
  const want = FEED.roll * M * secs;
  let spare = null;
  for (const pitch of FEED.pitch) {
    const box = flockBox(n, pitch), need = (box.W + FEED.margin * M) * per;
    let best = null, top = 0;
    for (let j = STEP >> 1; j < g.H; j += STEP) for (let i = STEP >> 1; i < g.W; i += STEP) {
      const k = j * g.W + i;
      if (g.d[k] < need || !(g.w[k] > 0)) continue;
      const x = g.x0 + (i + 0.5) / per, y = g.y0 + (j + 0.5) / per;
      const near = g.w[k] / (1 + 0.6 * Math.hypot(x - ax, y - ay));
      const a0 = roll(i * 0.37 + j * 0.71) * TAU;
      for (let q = 0; q < DIRS; q++) {
        const a = a0 + q / DIRS * TAU, ux = Math.cos(a), uy = Math.sin(a);
        const open = (s) => {
          const ci = Math.floor((x + ux * s - g.x0) * per), cj = Math.floor((y + uy * s - g.y0) * per);
          return ci >= 0 && cj >= 0 && ci < g.W && cj < g.H && g.d[cj * g.W + ci] >= need;
        };
        // the flock is L deep about the spot it lands on, so the strip has to be clear half that far behind it
        if (!open(-box.L / 2) || !open(box.L / 2)) continue;
        let D = 0;
        const ds = 1.5 / per;
        while (D < want && open(D + ds + box.L / 2)) D += ds;
        const s = near * (0.25 + Math.min(1, D / want)) * (0.6 + 0.4 * roll(i * 1.13 + j * 2.71 + q * 0.39));
        if (s > top) { top = s; best = { x, y, ux, uy, D: Math.min(D, want) }; }
      }
    }
    if (!best) continue;
    const r = runOf(best.x, best.y, best.ux, best.uy, box, pitch, best.D, secs);
    if (best.D >= FEED.minRun * M) return r;
    if (!spare) spare = r;
  }
  return spare;
}

/** The same run for a flock that has grown or shrunk since it was found. */
export const runFor = (run, n) => ({ ...runOf(run.x, run.y, run.dx, run.dy, flockBox(n, run.pitch), run.pitch, run.D, run.secs, run.z), still: run.still });

/** Where the middle of the flock is, t seconds after touchdown. */
export const runAt = (run, t) => [run.x + run.dx * run.V * t, run.y + run.dy * run.V * t];

// ── who ───────────────────────────────────────────────────────────────────────

/**
 * Bird i of n, seven numbers: its place along the flock (0..1) and across it (-1..1), its bout's phase and
 * length, how far its part of the front runs ahead (a slow wave, so neighbours keep their spacing), how high it hops, and its own roll.
 * A lattice (golden ratio along, evenly across), which never puts two birds on one spot and still fits itself
 * when the phase wraps; then squeezed by two slow waves, so the flock stands in clumps with gaps between.
 */
export function feedParts(n, seed) {
  const clumps = Math.max(1, Math.round(Math.sqrt(n) / 7));
  const p1 = frac(seed * 3.17) * TAU, p2 = frac(seed * 7.91) * TAU;
  return (i) => {
    const u = frac(i * 0.6180339887498949 + seed), v = (i + 0.5) / Math.max(1, n);
    const r = frac(i * 0.7548776662466927 + seed * 1.7), r2 = frac(i * 0.5698402909980532 + seed * 2.3), r3 = frac(i * 0.8191725133961645 + seed * 5.1);
    const cu = u + 0.5 / (TAU * clumps) * Math.sin(TAU * clumps * u + p1 + v * 5);
    const cv = v + 0.42 / (TAU * clumps) * Math.sin(TAU * clumps * v + p2 + TAU * u) * Math.min(1, 6 * v * (1 - v) + 0.2);
    // a few hang back off the side of the flock
    const stray = r3 > 0.93 ? 1.25 : 1;
    return [frac(cu), clamp((cv * 2 - 1) * stray, -1.2, 1.2), r, FEED.bout + FEED.boutVary * r2, 0.32 * Math.sin(TAU * 1.7 * v + p2) + 0.18 * Math.sin(TAU * 4.3 * v + p1), 0.7 + 0.6 * r, r2];
  };
}

/**
 * Who squabbles with whom: one number a bird, 0 for nobody, the same pair clock and opposite bearings in the two of them.
 * Packed into the last free number of a bird's two textures, 24 bits and a sign (all a float holds exactly): the
 * bearing in 128ths, half the distance in 2 cm steps, how far on in the conveyor the other one is, the pair's clock,
 * and below 0 for the one that loses. Neighbours keep their places in the conveyor, so it holds all landing.
 * `A` is feedParts for the whole flock, seven numbers a bird.
 */
export function feedPairs(A, n, run) {
  const out = new Float32Array(n), at = (i) => [(A[i * 7] - 0.5) * run.L + A[i * 7 + 4] * 0.2 * run.L, A[i * 7 + 1] * run.W * 0.93];
  const cell = FEED.spatNear * M, box = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell), all = [];
  for (let i = 0; i < n; i++) { const p = at(i), k = key(p[0], p[1]); (box.get(k) || box.set(k, []).get(k)).push(i); }
  for (let i = 0; i < n; i++) {
    const p = at(i);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of box.get(key(p[0] + dx * cell, p[1] + dy * cell)) || []) {
      if (j <= i) continue;
      const q = at(j), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < cell && d > 0.3 * M && Math.abs(A[j * 7] - A[i * 7]) < 0.3) all.push([d, i, j, Math.atan2(q[1] - p[1], q[0] - p[0])]);
    }
  }
  all.sort((a, b) => a[0] - b[0]);
  for (const [d, i, j, a] of all) {
    if (out[i] || out[j]) continue;
    const half = Math.min(31, Math.round(d / 2 / M * 50)), clock = (i * 7 + j * 13) % 64, b = Math.round(frac(a / TAU) * 128) % 128, du = Math.round((A[j * 7] - A[i * 7]) * 100);
    const pack = (bearing, on, loses) => (bearing + 128 * half + 4096 * (on + 32) + 262144 * clock) * (loses ? -1 : 1);
    out[i] = pack(b, du, i & 1); out[j] = pack((b + 64) % 128, -du, !(i & 1));
  }
  return out;
}

// ⚠ FOLDED, NOT CUT: a plain fract() jumps from 1 to 0, and a 32-bit float lands on the other side of that jump often
// enough to put a bird half a metre from where this says it is. Folded it's as even and has no jump to be wrong about.
const hash = (a, k) => Math.abs(frac(Math.sin(a * 27.1 + (k - Math.floor(k / 64) * 64) * 3.117) * 97.585) * 2 - 1);

/**
 * What a bird is doing at t, in the flock's own frame (x along the way it's going, y across): its step off its
 * place, the way it faces, how much it's walking, how far into its strides it is, and how deep it's probing.
 */
export function feedGait(P, run, t, alarm = 0, pair = 0) {
  const T = P[3], c = t / T + P[2], k = Math.floor(c), x = c - k, F = FEED;
  const al = (run.V > 0 ? F.along : F.still) * M, ac = F.across * M;
  const o = (q) => [(hash(P[6], q) * 2 - 1) * al, (hash(P[6] + 0.37, q) * 2 - 1) * ac];
  const e = sstep(0, 1, clamp(x / F.walk, 0, 1)), adv = run.w * T;
  const o0 = o(k - 1), o1 = o(k), o2 = o(k + 1);
  const was = [adv + o1[0] - o0[0], o1[1] - o0[1]], now = [adv + o2[0] - o1[0], o2[1] - o1[1]];
  const lw = Math.hypot(...was) || 1e-6, ln = Math.hypot(...now) || 1e-6, tn = sstep(0, 0.12, x);
  let fx = was[0] / lw * (1 - tn) + now[0] / ln * tn, fy = was[1] / lw * (1 - tn) + now[1] / ln * tn;
  const lf = Math.hypot(fx, fy) || 1e-6;
  const mv = sstep(0, 0.05, x) * (1 - sstep(F.walk - 0.07, F.walk, x));
  const s = clamp((x - F.walk) / (1 - F.walk), 0, 1), look = hash(P[6] + 0.71, k) > F.vigil ? 1 : 0;
  const N = 2 + Math.floor(hash(P[6] + 0.13, k) * 2), b = Math.sin(Math.PI * N * s);
  const pk = (1 - look) * (1 - alarm) * sstep(0.2, 0.7, b * b) * (s > 0 && s < 1 ? 1 : 0);
  const G = { x: adv * (e - x) + o1[0] + (o2[0] - o1[0]) * e, y: o1[1] + (o2[1] - o1[1]) * e,
    fx: fx / lf, fy: fy / lf, mv, stride: ln * e / (F.stride * M), probe: pk, look: Math.max(look * sstep(0, 0.15, s) * (1 - sstep(0.9, 1, s)), alarm * (1 - mv)), up: 0, spat: 0 };
  return pair !== 0 ? feedSpat(G, P, run, t, alarm, pair) : G;
}
// ...and when it's having a go at its neighbour, that instead.
function feedSpat(G, P, run, t, alarm, pair) {
  const F = FEED, v = Math.abs(pair), clock = Math.floor(v / 262144), q = t / F.spat + clock * 0.61803, k = Math.floor(q), s = (q - k) * F.spat;
  // ⚠ WHOLE NUMBERS, NOT hash(): a roll through sin() can fall either side of the odds on a GPU, and one bird fought nobody
  if (s >= F.spatS || (clock * 73 + (k % 64) * 151) % 256 >= F.spatOdds * 256) return G;
  const u = frac(P[0] - (run.L > 0 ? run.slip * (t - s) / run.L : 0));
  const w = u + (Math.floor(v / 4096) % 64 - 32) * 0.01, lo = Math.max(0.12, run.hop + 0.05);
  if (Math.min(u, w) < lo || Math.max(u, w) > 0.94) return G;        // not while either of them is off to the front
  const a0 = (v % 128) / 128 * TAU, h0 = (Math.floor(v / 128) % 32) * 0.04 * M, loses = pair < 0 ? 1 : 0;
  // ⚠ THE FLOCK'S FRONT WIDENS AND NARROWS ALONG IT, SO THEY AREN'T AS FAR APART AS WHEN THEY WERE PAIRED: where the other
  // one is now, from this one's own numbers. Without it two in a wide flock ran through each other.
  const n0 = frac(P[0] - (run.L > 0 ? run.slip * t / run.L : 0)), n1 = n0 + w - u, wide = (p) => 0.72 + 0.28 * Math.sin(Math.PI * p);
  const vx = h0 * Math.cos(a0), vy = (P[1] * run.W + h0 * Math.sin(a0) / 0.93) * wide(n1) - P[1] * run.W * wide(n0);
  const apart = Math.max(1e-6, Math.hypot(vx, vy)), half = apart / 2 / M;
  const env = sstep(0, 0.2, s) * (1 - sstep(F.spatS - 0.4, F.spatS, s)) * (1 - alarm), run1 = Math.max(0, half - F.spatBill);
  // in, up twice, then the loser is seen off and both go back to feeding
  const inn = sstep(0, 0.45, s), off = sstep(1.25, 1.75, s), home = sstep(2, F.spatS, s);
  const d = loses ? run1 * inn * (1 - off) - F.spatOff * off * (1 - home) : run1 * inn * (1 - home);
  const leap = s > 0.4 && s < 1.3 ? Math.abs(Math.sin(Math.PI * (s - 0.4) / 0.45)) : 0, flit = loses && s > 1.25 && s < 1.75 ? Math.sin(Math.PI * (s - 1.25) / 0.5) * 0.7 : 0;
  const turn = loses ? sstep(1.2, 1.35, s) * (1 - sstep(1.8, 2, s)) : sstep(1.8, 2, s), sg = turn > 0.5 ? -1 : 1;
  const mv = Math.max(sstep(0, 0.1, s) * (1 - sstep(0.35, 0.45, s)), sstep(2, 2.1, s) * (1 - sstep(F.spatS - 0.15, F.spatS, s)));
  const c = vx / apart, sn = vy / apart, mix = (x, y) => x + (y - x) * env;
  const fx = mix(G.fx, c * sg), fy = mix(G.fy, sn * sg), lf = Math.hypot(fx, fy) || 1e-6;
  return { x: mix(G.x, 0) + c * d * M * (1 - alarm), y: mix(G.y, 0) + sn * d * M * (1 - alarm), fx: fx / lf, fy: fy / lf, mv: mix(G.mv, mv), stride: G.stride * (1 - env) + env * Math.abs(d) / F.stride,
    probe: G.probe * (1 - env), look: G.look * (1 - env), up: Math.max(leap, flit) * F.spatUp * M * env, spat: env };
}

/** Where bird P is, t seconds after touchdown: world tiles, its height off the ground, its heading, and its gait. */
export function feedSpot(P, run, t, alarm = 0, pair = 0) {
  const G = feedGait(P, run, t, alarm, pair);
  const u = frac(P[0] - (run.L > 0 ? run.slip * t / run.L : 0));
  let p = u, q = -1;
  if (u < run.hop) { q = 1 - u / run.hop; p = run.hop + (1 - run.hop) * q * q * (3 - 2 * q); }
  const a = run.V * t + (p - 0.5) * run.L + P[4] * 0.2 * run.L + G.x;
  const b = P[1] * run.W * (0.72 + 0.28 * Math.sin(Math.PI * p)) + G.y;
  return { x: run.x + run.dx * a - run.dy * b, y: run.y + run.dy * a + run.dx * b,
    z: run.z + (q >= 0 ? Math.sin(Math.PI * q) * run.hopZ * P[5] : 0) + G.up,
    heading: Math.atan2(run.dy * G.fx + run.dx * G.fy, run.dx * G.fx - run.dy * G.fy), hopping: q >= 0, gait: G };
}

/** Bird i's place to within a step or two, [x, y] in world tiles: enough to say who's near. `A` is feedParts for the whole flock, seven numbers a bird. */
export function feedRough(A, i, run, t) {
  const p = frac(A[i * 7] - (run.L > 0 ? run.slip * t / run.L : 0));
  const a = run.V * t + (p - 0.5) * run.L + A[i * 7 + 4] * 0.2 * run.L, b = A[i * 7 + 1] * run.W * (0.72 + 0.28 * Math.sin(Math.PI * p));
  return [run.x + run.dx * a - run.dy * b, run.y + run.dy * a + run.dx * b];
}

/** How far the outermost bird can be from the middle of the flock, in tiles. */
export const feedReach = (run) => Math.hypot(run.L * 0.6, run.W * 1.2) + 0.5 * M;

const f = (x) => { const s = String(+x.toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };
/**
 * The shader's copy. The uniforms: uFeedA start x, y and the way it goes; uFeedB depth, half front, roll speed,
 * walk speed; uFeedC slip speed, hop share, hop height, height of the ground; uFeedT seconds since touchdown,
 * alarm, 1 when a flock is feeding. F0 and F1 are the bird's seven numbers off the two
 * textures, and who it squabbles with (feedPairs).
 */
export const FEED_GLSL = `
uniform vec4 uFeedA;
uniform vec4 uFeedB;
uniform vec4 uFeedC;
uniform vec3 uFeedT;
float feedHash(float a, float k) { return abs(fract(sin(a * 27.1 + mod(k, 64.0) * 3.117) * 97.585) * 2.0 - 1.0); }
struct Feed { vec2 at; vec2 face; float mv; float stride; float probe; float look; float up; float spat; };
void feedSpat(inout Feed G, vec4 F0, float pair, float al) {
  float t = uFeedT.x, v = abs(pair), clock = floor(v / 262144.0), q = t / ${f(FEED.spat)} + clock * 0.61803, k = floor(q), s = (q - k) * ${f(FEED.spat)};
  if (s >= ${f(FEED.spatS)} || mod(clock * 73.0 + mod(k, 64.0) * 151.0, 256.0) >= ${f(FEED.spatOdds * 256)}) return;
  float u = fract(F0.x - uFeedC.x * (t - s) / max(uFeedB.x, 1e-6));
  float w = u + (mod(floor(v / 4096.0), 64.0) - 32.0) * 0.01;
  if (min(u, w) < max(0.12, uFeedC.y + 0.05) || max(u, w) > 0.94) return;
  float a = mod(v, 128.0) / 128.0 * 6.283185307, h0 = mod(floor(v / 128.0), 32.0) * ${f(0.04 * M)};
  float n0 = fract(F0.x - uFeedC.x * t / max(uFeedB.x, 1e-6)), n1 = n0 + w - u, own = F0.y * uFeedB.y;
  vec2 dir = vec2(h0 * cos(a), (own + h0 * sin(a) / 0.93) * (0.72 + 0.28 * sin(3.14159265 * n1)) - own * (0.72 + 0.28 * sin(3.14159265 * n0)));
  float apart = max(length(dir), 1e-6), run1 = max(0.0, apart / 2.0 / ${f(M)} - ${f(FEED.spatBill)});
  dir /= apart;
  bool loses = pair < 0.0;
  float env = smoothstep(0.0, 0.2, s) * (1.0 - smoothstep(${f(FEED.spatS - 0.4)}, ${f(FEED.spatS)}, s)) * (1.0 - al);
  float inn = smoothstep(0.0, 0.45, s), off = smoothstep(1.25, 1.75, s), home = smoothstep(2.0, ${f(FEED.spatS)}, s);
  float d = loses ? run1 * inn * (1.0 - off) - ${f(FEED.spatOff)} * off * (1.0 - home) : run1 * inn * (1.0 - home);
  float leap = s > 0.4 && s < 1.3 ? abs(sin(3.14159265 * (s - 0.4) / 0.45)) : 0.0, flit = loses && s > 1.25 && s < 1.75 ? sin(3.14159265 * (s - 1.25) / 0.5) * 0.7 : 0.0;
  float turn = loses ? smoothstep(1.2, 1.35, s) * (1.0 - smoothstep(1.8, 2.0, s)) : smoothstep(1.8, 2.0, s);
  vec2 fc = mix(G.face, dir * (turn > 0.5 ? -1.0 : 1.0), env);
  G.at = mix(G.at, vec2(0.0), env) + dir * d * ${f(M)} * (1.0 - al);
  G.face = fc / max(length(fc), 1e-6);
  G.mv = mix(G.mv, max(smoothstep(0.0, 0.1, s) * (1.0 - smoothstep(0.35, 0.45, s)), smoothstep(2.0, 2.1, s) * (1.0 - smoothstep(${f(FEED.spatS - 0.15)}, ${f(FEED.spatS)}, s))), env);
  G.stride = mix(G.stride, abs(d) / ${f(FEED.stride)}, env);
  G.probe *= 1.0 - env; G.look *= 1.0 - env; G.up = max(leap, flit) * ${f(FEED.spatUp * M)} * env; G.spat = env;
}
Feed feedGait(vec4 F0, vec4 F1, float alarm) {
  float al = max(uFeedT.y, alarm);
  float T = F0.w, c = uFeedT.x / T + F0.z, k = floor(c), x = c - k, r = F1.z;
  vec2 amp = vec2(uFeedB.z > 0.0 ? ${f(FEED.along * M)} : ${f(FEED.still * M)}, ${f(FEED.across * M)});
  vec2 o0 = (vec2(feedHash(r, k - 1.0), feedHash(r + 0.37, k - 1.0)) * 2.0 - 1.0) * amp;
  vec2 o1 = (vec2(feedHash(r, k), feedHash(r + 0.37, k)) * 2.0 - 1.0) * amp;
  vec2 o2 = (vec2(feedHash(r, k + 1.0), feedHash(r + 0.37, k + 1.0)) * 2.0 - 1.0) * amp;
  float e = smoothstep(0.0, 1.0, clamp(x / ${f(FEED.walk)}, 0.0, 1.0)), adv = uFeedB.w * T;
  vec2 was = vec2(adv, 0.0) + o1 - o0, now = vec2(adv, 0.0) + o2 - o1;
  float ln = max(length(now), 1e-6);
  vec2 fc = mix(was / max(length(was), 1e-6), now / ln, smoothstep(0.0, 0.12, x));
  Feed G;
  G.at = vec2(adv * (e - x), 0.0) + mix(o1, o2, e);
  G.face = fc / max(length(fc), 1e-6);
  G.mv = smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(${f(FEED.walk - 0.07)}, ${f(FEED.walk)}, x));
  G.stride = ln * e / ${f(FEED.stride * M)};
  float s = clamp((x - ${f(FEED.walk)}) / ${f(1 - FEED.walk)}, 0.0, 1.0), look = feedHash(r + 0.71, k) > ${f(FEED.vigil)} ? 1.0 : 0.0;
  float b = sin(3.14159265 * (2.0 + floor(feedHash(r + 0.13, k) * 2.0)) * s);
  G.probe = (1.0 - look) * (1.0 - al) * smoothstep(0.2, 0.7, b * b) * (s > 0.0 && s < 1.0 ? 1.0 : 0.0);
  G.look = max(look * smoothstep(0.0, 0.15, s) * (1.0 - smoothstep(0.9, 1.0, s)), al * (1.0 - G.mv));
  G.up = 0.0; G.spat = 0.0;
  if (F1.w != 0.0) feedSpat(G, F0, F1.w, al);
  return G;
}
vec2 feedTurn(vec2 v) { return vec2(uFeedA.z * v.x - uFeedA.w * v.y, uFeedA.w * v.x + uFeedA.z * v.y); }
// a bird's place to within a step or two at any time (feedRough)
vec2 feedPlace(vec4 F0, vec4 F1, float t) {
  float p = fract(F0.x - uFeedC.x * t / max(uFeedB.x, 1e-6));
  return uFeedA.xy + feedTurn(vec2(uFeedB.z * t + (p - 0.5) * uFeedB.x + F1.x * 0.2 * uFeedB.x, F0.y * uFeedB.y * (0.72 + 0.28 * sin(3.14159265 * p))));
}
vec3 feedSpot(vec4 F0, vec4 F1, float alarm) {
  Feed G = feedGait(F0, F1, alarm);
  float t = uFeedT.x, hop = uFeedC.y, u = fract(F0.x - uFeedC.x * t / max(uFeedB.x, 1e-6)), p = u, z = uFeedC.w + G.up;
  if (u < hop) { float q = 1.0 - u / hop; p = mix(hop, 1.0, q * q * (3.0 - 2.0 * q)); z += sin(3.14159265 * q) * uFeedC.z * F1.y; }
  float a = uFeedB.z * t + (p - 0.5) * uFeedB.x + F1.x * 0.2 * uFeedB.x + G.at.x;
  float b = F0.y * uFeedB.y * (0.72 + 0.28 * sin(3.14159265 * p)) + G.at.y;
  return vec3(uFeedA.xy + feedTurn(vec2(a, b)), z);
}`;
/** The uniforms FEED_GLSL reads, for the two programs that carry it. */
export const FEED_UNIFORMS = ['uFeedA', 'uFeedB', 'uFeedC', 'uFeedT'];
export function setFeed(u4f, u3f, u, F) {
  if (!F) { u3f(u.uFeedT, 0, 0, 0); return; }
  const R = F.run;
  u4f(u.uFeedA, R.x, R.y, R.dx, R.dy);
  u4f(u.uFeedB, R.L, R.W, R.V, R.w);
  u4f(u.uFeedC, R.slip, R.hop, R.hopZ, R.z);
  u3f(u.uFeedT, F.t, F.alarm, 1);
}
