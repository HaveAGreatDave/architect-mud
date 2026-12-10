// THE LAYER STACK: what a person's body does on top of whatever clip is playing, worked out from how they're moving
// and who they are, so every clip gets it without being animated for it (docs/proposals/animation-blending.md step 2).
//
//   lean    the chest and spine pitch forward as they speed up and back as they stop, and bank into a turn the
//           faster they're going, on a spring (second-order.js), so the body lags the legs and settles
//   breath  after a run they puff: the chest rises and falls faster and deeper, and it eases off over half a minute
//   follow  follow-through and overlap down each arm (Lasseter, 1987): the upper arm follows the clip on a quick
//           spring, the forearm on a slower one and the hand slowest, all a little under-damped, so a gesture leads
//           from the shoulder, the hand trails it and swings past where it stops before settling
//   noise   a slow, small drift of the neck and head, seeded from their id, so nobody stands as still as a statue
//           and no two people drift alike
//
// Upper body only (spine, chest, neck, head, and the arms for `follow`): the legs and hips are the clip's, planted by actor-plant.js inside the
// clip, so nothing here can lift or slide a foot. Works on the pose (angles), before it's skinned: the `post` hook
// actorSkinAt, actorSkinMix and actorSkinBlend call. Pure: the clock, the id and the movement already made, nothing
// decided. Each layer's weight at 0 gives the pose back untouched; LAYERS.on false turns them all off
// (`__actorLayers` in the console).
import { SecondOrder } from '../../../shared/second-order.js';
import { FIGURE_BONES } from './figure.js';

export const LAYERS = { on: true, lean: 1, breath: 1, noise: 1, follow: 1 };
// each arm joint's spring: frequency Hz and damping ratio. Faster toward the shoulder, so the hand is last.
export const FOLLOW = { uarm: [5, 0.7], farm: [3.4, 0.6], hand: [2.4, 0.55], most: 0.35 };
if (typeof globalThis !== 'undefined') globalThis.__actorLayers = LAYERS;

const BI = {};
FIGURE_BONES.forEach((b, i) => { BI[b[0]] = i * 3; });
const PITCH = 0, YAW = 1, ROLL = 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const TAU = Math.PI * 2;

// Each person's state: their speed and its spring, the lean's spring, how out of breath they are, and their seeds.
export function layerState(seed = 0.5) {
  return {
    speed: new SecondOrder(2.5, 1, 0, 0),   // their speed, smoothed, so a step's jitter isn't read as a lurch
    lean: new SecondOrder(1.6, 0.5, 0, [0, 0]),
    v: 0, a: 0, puff: 0, t: null, seed,
    ph: [seed * 7.1, seed * 3.3 + 1, seed * 5.9 + 2, seed * 2.7 + 3],
    arms: null, ft: null,   // the follow layer's springs, made on first use, and its clock
  };
}

// Advance a person's state to time `t`: `speed` metres a second along the ground (0 standing), `yawRate` radians a
// second of turn (positive to their left). Call once a frame, before applyLayers.
export function stepLayers(st, t, speed, yawRate) {
  const dt = st.t == null ? NaN : t - st.t;
  if (dt === 0) return;   // (drawn twice in a frame: a reflection, a shadow)
  st.t = t;
  if (!(dt > 0) || dt > 0.5) { st.speed.reset(speed); st.lean.reset([0, 0]); st.v = speed; st.a = 0; return; }
  const v = st.speed.update(dt, speed);
  st.a = (v - st.v) / dt; st.v = v;
  // forward on speeding up, back on stopping (a stop reads harder than a start); banked into a turn by speed × turn
  const pitch = clamp(st.a * (st.a > 0 ? 0.035 : 0.05), -0.12, 0.1), roll = clamp(-yawRate * v * 0.07, -0.12, 0.12);
  st.lean.update(dt, [pitch, roll]);
  // out of breath: builds over about 10 s of running (over 2.2 m/s), goes over about 30 s of anything less
  st.puff = clamp(st.puff + dt * (v > 2.2 ? 0.1 : -0.035), 0, 1);
}

// Lay the layers on pose `P` ({ r, root }: actor3d.js's) at time `t`. `o.seated`: the lean is mostly the chair's;
// `o.still`: no drift (on air, asleep).
export function applyLayers(P, st, t, o = {}) {
  if (!LAYERS.on) return;
  const r = P.r, add = (b, ax, v) => { r[BI[b] + ax] += v; };
  if (LAYERS.lean) {
    const [lp, lr] = st.lean.y || [0, 0], k = LAYERS.lean * (o.seated ? 0.2 : 1);
    add('spine', PITCH, lp * 0.45 * k); add('chest', PITCH, lp * 0.55 * k);
    add('spine', ROLL, lr * 0.5 * k); add('chest', ROLL, lr * 0.5 * k);
    // the head keeps level: a little of the lean taken back at the neck, as a person keeps their eyes on the way
    add('neck', PITCH, -lp * 0.5 * k); add('neck', ROLL, -lr * 0.4 * k);
  }
  if (LAYERS.breath && st.puff > 0.01) {
    // 0.3 breaths a second resting (the clip's own) up to about 0.9 winded; this is the extra on top
    const k = LAYERS.breath * st.puff, hz = 0.35 + 0.55 * st.puff, b = Math.sin(TAU * hz * t + st.ph[0]);
    add('chest', PITCH, -0.035 * k * b); add('spine', PITCH, 0.012 * k * (1 + b));
    add('neck', PITCH, 0.02 * k * b);
  }
  // `o.follow` false: the hands are holding something where they are (a pole, a reach, an arm of its own) and mustn't lag
  if (LAYERS.follow && o.follow !== false) followArms(r, st, t, LAYERS.follow);
  else st.ft = null;
  if (LAYERS.noise && !o.still) {
    // two slow sines each, at rates no two people share: a drift of about a degree, never a twitch
    const k = LAYERS.noise, s = st.seed, p = st.ph;
    const n = (f1, f2, q) => 0.6 * Math.sin(TAU * f1 * t + q) + 0.4 * Math.sin(TAU * f2 * t + q * 1.7);
    add('neck', YAW, 0.012 * k * n(0.07 + 0.03 * s, 0.19 + 0.05 * s, p[1]));
    add('head', PITCH, 0.01 * k * n(0.09 + 0.02 * s, 0.23 + 0.04 * s, p[2]));
    add('head', ROLL, 0.008 * k * n(0.05 + 0.03 * s, 0.17 + 0.03 * s, p[3]));
  }
}

const ARM = ['uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
function followArms(r, st, t, k) {
  const dt = st.ft == null ? NaN : t - st.ft;
  if (dt === 0) { if (st.armOut) for (let j = 0; j < ARM.length; j++) for (let a = 0; a < 3; a++) r[BI[ARM[j]] + a] = st.armOut[j * 3 + a]; return; }
  st.ft = t;
  const fresh = !st.arms || !(dt > 0) || dt > 0.5;
  if (fresh) st.arms = ARM.map((b) => { const [f, z] = FOLLOW[b.slice(0, -1)]; return new SecondOrder(f, z, 0, [r[BI[b]], r[BI[b] + 1], r[BI[b] + 2]]); });
  st.armOut ||= new Float64Array(ARM.length * 3);
  for (let j = 0; j < ARM.length; j++) {
    const i = BI[ARM[j]], x = [r[i], r[i + 1], r[i + 2]];
    const y = fresh ? x : st.arms[j].update(dt, x);
    for (let a = 0; a < 3; a++) {
      // never more than `most` off the clip: a big change of pose is the inertializer's, not a limp arm's
      const d = Math.max(-FOLLOW.most, Math.min(FOLLOW.most, y[a] - x[a]));
      r[i + a] = x[a] + d * k;
      st.armOut[j * 3 + a] = r[i + a];
    }
  }
}
