// HOW ONE PERSON WALKS A WALK, and how one step of theirs differs from the next.
//
// A captured gait (actor-gait-mocap.js) is several cycles averaged and its two sides evened, so what's left is the walk
// and nobody in particular walking it: everybody in the ordinary walk swung their arms the same 18 degrees, and each of
// them took one step for ever. What people know each other by at a distance is exactly what the averaging took off (Cutting
// and Kozlowski 1977; Troje 2002): how far the hips drop and turn, how the shoulders go against them, how far each arm
// swings, how wide and how turned out the feet are.
//
// So a person has a style: a few numbers off their id, laid on the gait BEFORE its legs are solved, so whatever it does
// to the hips and the footholds a planted foot is still planted. Nobody's is drawn from thin air: the ranges are what
// people measure (docs/reference/bibliography.md, "Hands and bodies"). A named gait with no capture of its own (Stroll,
// Poise, Timid …, actor-mocap.js FROM) is a style too, laid under the person's own.
//
// And no step is the last one again. The time and length of healthy strides wander by 2 to 4 percent, and the wandering is
// slow, a long step being followed by long ones (Hausdorff 1995), so it's a sum of a quick noise and two slower ones over
// the count of strides. A foothold's own share is fixed as the foot lands and taken up while it's next in the air.
//
// Pure: a style is a function of the id and the body, and a stride's of its number. docs/proposals/animation-blending.md, step 10.
const TAU = 2 * Math.PI, DEG = Math.PI / 180;

export const GAIT_STYLE = { on: true };
if (typeof globalThis !== 'undefined') globalThis.__gaitStyle = GAIT_STYLE;   // the console: __gaitStyle.on = false

// What each number is, and nothing done to the gait. Angles in degrees, lengths in metres.
export const PLAIN = {
  list: 0,       // the hips drop on the side of the leg in the air, each way
  yaw: 0,        // the hips turn with the leg going forward, each way
  counter: 0,    // the chest turns against them, each way, over and above undoing their turn
  sway: 0,       // the hips go over the leg that's carrying them, each way
  armL: 1, armR: 1,   // how far each arm swings, times the gait's own
  bend: 0,       // the elbows bent this much more
  out: 0,        // the arms held off the body (or in, under 0)
  lean: 0,       // the trunk forward
  head: 0,       // the head down
  width: 0,      // each foot out from the middle
  toe: 0,        // each foot turned out
  crouch: 0,     // the hips lower
  loose: 1,      // how much one stride differs from the next
};
const KEYS = Object.keys(PLAIN), TIMES = new Set(['armL', 'armR', 'loose']);
export function addStyle(a, b) {
  if (!a) return b; if (!b) return a;
  const o = {};
  for (const k of KEYS) o[k] = TIMES.has(k) ? (a[k] ?? 1) * (b[k] ?? 1) : (a[k] ?? 0) + (b[k] ?? 0);
  return o;
}

// The gaits that are a style over a captured one (actor-mocap.js FROM).
export const NAMED = {
  // nowhere to be: slow, upright, the arms hanging
  Stroll: { ...PLAIN, list: 0.6, sway: 0.004, armL: 0.8, armR: 0.8, lean: -1.2, head: -1, loose: 1.4 },
  // one foot nearly in front of the other, the back straight, the shoulders quiet
  Poise: { ...PLAIN, list: 1.5, yaw: 2.2, width: -0.026, armL: 0.75, armR: 0.75, out: -1, lean: -1.6, head: -3, toe: -2, loose: 0.7 },
  // the same with more in it: the arms swung and the hips turning after the step
  Sashay: { ...PLAIN, list: 2.2, yaw: 3.6, counter: 1.5, sway: 0.006, width: -0.03, armL: 1.25, armR: 1.25, out: 3, lean: -2, head: -3 },
  // would rather not be seen: the elbows in, the shoulders round, the eyes down
  Timid: { ...PLAIN, list: -0.6, yaw: -1.2, width: -0.008, armL: 0.35, armR: 0.35, bend: 26, out: -3, lean: 3, head: 9, toe: -3, loose: 0.8 },
  // tired or old: stooped, soft at the knee, hardly any arms
  Shuffle: { ...PLAIN, list: -0.8, yaw: -1.5, sway: 0.006, armL: 0.45, armR: 0.45, bend: 16, out: 2, lean: 7, head: 5, width: 0.014, toe: 5, crouch: 0.012, loose: 1.6 },
  Hobble: { ...PLAIN, sway: 0.006, armL: 0.6, armR: 0.8, bend: 14, out: 3, lean: 6, head: 5, width: 0.012, toe: 4, loose: 1.6 },
  // a lot of body on short legs: the whole of them goes over each foot
  Waddle: { ...PLAIN, list: -1, sway: 0.026, counter: 1, armL: 0.8, armR: 0.8, out: 7, lean: -0.5, width: 0.024, toe: 9 },
  Bouncy: { ...PLAIN, armL: 1.25, armR: 1.25, counter: 2, head: -3, loose: 1.5 },
  Tipsy: { ...PLAIN, width: 0.01, sway: 0.004, out: 3, loose: 2.4 },
};

// Somebody's own. `R(k)`: their id's k-th number, 0 to 1. `female`, `weight` (0 to 1), `age` (0 to 1).
//
// The hips drop 9.4 degrees side to side in women and 7.4 in men at an easy pace (Smith, Lelas and Kerrigan 2002), and women turn the
// hips and the trunk more and swing their arms further (Bruening 2015); either spread is wider than the gap between them,
// so this moves the middle of the range and leaves most of the difference to the person. The left arm swings further than the
// right on average, whichever hand they write with (Kuhtz-Buschbeck 2008).
export function styleOf(R, { female = false, weight = 0.4, age = 0.3 } = {}) {
  const mid = (k, a, b) => a + (b - a) * (R(k) + R(k + 1)) / 2;   // (two dice: most people are ordinary)
  const f = female ? 1 : 0, w = Math.max(0, Math.min(1, weight)), old = Math.max(0, age - 0.5) * 2;
  const swing = Math.exp(mid(301, -0.75, 0.55)) * (1 + 0.1 * f) * (1 - 0.4 * old), side = Math.exp(mid(303, -0.12, 0.42) / 2);
  return {
    list: mid(305, 1.2, 4) + f, yaw: mid(307, -1, 3.6) + 0.8 * f - old, counter: mid(309, -0.5, 4.5), sway: mid(311, -0.002, 0.012) + 0.012 * w * w,
    armL: swing * side, armR: swing / side, bend: mid(313, -4, 16), out: mid(315, -1.5, 5) + 7 * w * w,
    lean: mid(317, -2.4, 3.4) + 3 * old, head: mid(319, -4, 6), width: mid(321, -0.018, 0.02) + 0.02 * w * w, toe: mid(323, -5, 11), crouch: 0.006 * old, loose: mid(325, 0.6, 1.5),
  };
}

// ── One stride and the next ────────────────────────────────────────────────────────────────────────
function hash(n, k) { let h = Math.imul(n | 0, 0x9E3779B1) ^ Math.imul(k | 0, 0x85EBCA6B); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); h ^= h >>> 15; return (h >>> 0) / 2147483648 - 1; }
const at1 = (x, k) => { const i = Math.floor(x), u = x - i, s = u * u * (3 - 2 * u); return hash(i, k) * (1 - s) + hash(i + 1, k) * s; };
// -1 to 1 or so over `x` strides: half of it stride by stride, the rest over four of them and over thirteen
export const wander = (x, k) => 0.5 * at1(x, k) + 0.35 * at1(x / 3.7 + 11.3, k + 1) + 0.35 * at1(x / 13.1 + 5.9, k + 2);
// How much longer than usual this step is: no id, since your footsteps are worked out from the same distance under
// another one (foot-gait.js) and have to land with the drawn foot.
export const strideWander = (ph) => (GAIT_STYLE.on ? 1 + 0.028 * wander(ph, 71) : 1);

// The style as the gait takes it at `ph` (strides, uncut): what `seed` (a whole number of the person's) makes of this stride.
export function strideStyle(S, seed, ph) {
  const l = S.loose ?? 1, n = (k) => wander(ph, seed + k) * l;
  return {
    list: S.list * (1 + 0.14 * n(0)) * DEG, yaw: S.yaw * (1 + 0.14 * n(4)) * DEG, counter: S.counter * (1 + 0.2 * n(8)) * DEG, sway: S.sway + 0.003 * n(12),
    armL: S.armL * (1 + 0.28 * n(16)), armR: S.armR * (1 + 0.28 * n(20)), bend: (S.bend + 3 * n(24)) * DEG, out: (S.out + 0.8 * n(28)) * DEG,
    lean: (S.lean + 0.7 * n(32)) * DEG, head: (S.head + 1.4 * n(36)) * DEG, width: S.width, toe: S.toe * DEG, crouch: S.crouch,
    base: Math.floor(ph), foot: (side, i) => { const k = seed + (side === 'L' ? 401 : 402); return [0.011 * l * hash(i, k), 2.6 * DEG * l * hash(i, k + 7)]; },
  };
}

// The hips and the body above them, before the legs are solved. `at(b, k)`: where in r a bone's angle is. `mean(j)`: a
// channel's average round the cycle. The right foot lands at 0 and the left about half way round.
export function styleBody(P, ph, S, at, mean) {
  const r = P.r, a = TAU * ph, turn = Math.cos(a), carry = Math.cos(a - TAU * 0.3), drop = Math.cos(a - TAU * 0.17), late = Math.cos(a - TAU * 0.04);
  // on the right leg the left hip hangs, and the back bends the other way so the shoulders don't go with it
  r[at('pelvis', 2)] -= S.list * drop; r[at('spine', 2)] += 0.72 * S.list * drop; r[at('chest', 2)] += 0.42 * S.list * drop; r[at('neck', 2)] -= 0.14 * S.list * drop;
  // the hip goes forward with its leg; the chest gives it back, and more, a little after
  r[at('pelvis', 1)] += S.yaw * turn; r[at('spine', 1)] -= 0.5 * S.yaw * turn + 0.4 * S.counter * late; r[at('chest', 1)] -= 0.5 * S.yaw * turn + 0.6 * S.counter * late;
  r[at('neck', 1)] += 0.5 * S.counter * late; r[at('head', 1)] += 0.5 * S.counter * late;
  // (somebody bent forward puts their hips back, or they'd be falling: scripts/shapes/balance.mjs)
  P.root[0] -= S.sway * carry; P.root[1] -= S.crouch; P.root[2] -= 0.24 * S.lean;
  // the trunk's lean is from the small of the back up, and the eyes stay level
  r[at('spine', 0)] += 0.5 * S.lean; r[at('chest', 0)] += 0.5 * S.lean; r[at('neck', 0)] += 0.3 * S.head - 0.4 * S.lean; r[at('head', 0)] += 0.7 * S.head - 0.6 * S.lean;
  for (const [s, k, sg] of [['L', S.armL, 1], ['R', S.armR, -1]]) {
    const u = at('uarm' + s, 0), m = mean('uarm' + s), f = at('farm' + s, 0), swing = r[u] - m;
    r[u] = m + swing * k - 0.35 * S.lean;
    r[at('uarm' + s, 2)] += sg * S.out;
    // an elbow bends to swing further, and never the wrong way
    r[f] = Math.min(-0.02, r[f] - S.bend + Math.min(0, swing * (k - 1)) * 0.3);
  }
}

// `k` of a style: a run, a creep or a march has less room for it, and a step to the side less still
export function shareStyle(S, k) {
  if (!S || k >= 0.999) return S;
  const o = {};
  for (const n of KEYS) o[n] = PLAIN[n] + ((S[n] ?? PLAIN[n]) - PLAIN[n]) * (n === 'loose' ? 1 : k);
  return o;
}
