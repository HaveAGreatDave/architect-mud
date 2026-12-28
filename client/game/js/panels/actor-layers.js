// THE LAYER STACK: what a person's body does on top of whatever clip is playing, worked out from how they're moving
// and who they are, so every clip gets it without being animated for it (docs/proposals/animation-blending.md step 2).
//
//   lean    the chest and spine pitch forward as they speed up and back as they stop, and bank into a turn the
//           faster they're going, on a spring (second-order.js), so the body lags the legs and settles
//   breath  after a run they puff: the chest rises and falls faster and deeper, and it eases off over half a minute
//   follow  follow-through and overlap down each arm (Lasseter, 1987): the upper arm follows the clip on a quick
//           spring, the forearm on a slower one and the hand slowest, all a little under-damped, so a gesture leads
//           from the shoulder, the hand trails it and swings past where it stops before settling
//   hang    an arm with nothing to do hangs as this person's does: each elbow a little bent, one more than the other, the
//           forearm turned in so the back of the hand half faces ahead, and both of them never quite still
//   noise   a slow, small drift of the neck and head, seeded from their id, so nobody stands as still as a statue
//           and no two people drift alike
//   react   a blow taken (`o.hit`, fight-strike.js's impact in their own frame): the spine, neck and head give along
//           its line and come back on springs, the arms swing after the chest (step 5, "A blow taken")
//   `o.lean` (not a layer of its own): leant onto what their hands rest on, a table or a bar (gl/room-touch.js)
//
// Upper body only (spine, chest, neck, head, and the arms for `follow`): the legs and hips are the clip's, planted by actor-plant.js inside the
// clip, so nothing here can lift or slide a foot. Works on the pose (angles), before it's skinned: the `post` hook
// actorSkinAt, actorSkinMix and actorSkinBlend call. Pure: the clock, the id and the movement already made, nothing
// decided. Each layer's weight at 0 gives the pose back untouched; LAYERS.on false turns them all off
// (`__actorLayers` in the console).
import { SecondOrder } from '../../../shared/second-order.js';
import { FIGURE_BONES } from './figure.js';

export const LAYERS = { on: true, lean: 1, breath: 1, noise: 1, follow: 1, react: 1, hang: 1 };
// each arm joint's spring: frequency Hz and damping ratio. Faster toward the shoulder, so the hand is last.
export const FOLLOW = { uarm: [5, 0.7], farm: [3.4, 0.6], hand: [2.4, 0.55], most: 0.35 };
// a hanging arm, in radians: the elbow's extra bend (from, and how much more by who they are), the least the upper arm is
// turned in at the shoulder, so the bent elbow brings the hand ahead of the thigh and not out past the hip, the least the
// forearm's turned in on top of it, the drift of the shoulder, the elbow and the forearm, and how fast they're walking when the clip's own
// swing has the arm instead (m/s)
export const HANG = { back: 0.075, backMore: 0.06, bend: 0.05, more: 0.13, in: 0.24, inMore: 0.18, turn: 0.1, turnMore: 0.22, sway: 0.02, elbow: 0.032, roll: 0.035, v0: 0.15, v1: 0.6, ease: 0.5 };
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
    ht: null, hk: 0,        // the hang layer's clock, and how much of it's on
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
  // leaning onto what the hands rest on (`o.lean`, radians: gl/room-touch.js, a table or a bar), from the small of the back
  // and the chest, the head brought back up to look over it
  if (o.lean > 0) { add('spine', PITCH, 0.6 * o.lean); add('chest', PITCH, 0.4 * o.lean); add('neck', PITCH, -0.35 * o.lean); add('head', PITCH, -0.3 * o.lean); }
  if (LAYERS.breath && st.puff > 0.01) {
    // 0.3 breaths a second resting (the clip's own) up to about 0.9 winded; this is the extra on top
    const k = LAYERS.breath * st.puff, hz = 0.35 + 0.55 * st.puff, b = Math.sin(TAU * hz * t + st.ph[0]);
    add('chest', PITCH, -0.035 * k * b); add('spine', PITCH, 0.012 * k * (1 + b));
    add('neck', PITCH, 0.02 * k * b);
  }
  // (hands held somewhere, a pole or a reach, aren't hanging; nor is a sitter's arm)
  if (LAYERS.hang) hangArms(r, st, t, LAYERS.hang, !o.seated && o.follow !== false, o.still ? 0 : 1);
  // a blow taken (`o.hit`, reactAt): before the arms' follow-through, so the arms' own springs lag the knock too
  if (LAYERS.react && o.hit) reactAt(r, o.hit, LAYERS.react * (o.seated ? 0.55 : 1));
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

// How much an arm in pose angles `r` is just hanging, 0 to 1: the upper arm near straight down and the elbow near straight.
// A hand in a pocket, on a hip or at a mouth is a bent elbow, so it's left alone.
const fall = (a, b, x) => { const u = clamp((b - x) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
export const hangOf = (r, L) => fall(0.22, 0.5, Math.abs(r[BI['uarm' + L]])) * fall(0.25, 0.55, Math.abs(r[BI['uarm' + L] + ROLL])) * fall(0.36, 0.75, Math.abs(r[BI['farm' + L]])) * fall(0.4, 0.9, Math.abs(r[BI['uarm' + L] + YAW]));
// The standing clips drew both arms alike, straight down with the palms flat to the thighs, and held them there: a quarter
// of all the clips never moved an elbow at all.
function hangArms(r, st, t, k, free, live) {
  // (let go of and taken up again over HANG.ease seconds, so a hand starting to reach doesn't drop the other arm's bend)
  const H = HANG, dt = st.ht == null ? NaN : t - st.ht, want01 = free ? 1 : 0;
  if (dt !== 0) { st.ht = t; st.hk = dt > 0 && dt < 0.5 ? clamp(want01, st.hk - dt / H.ease, st.hk + dt / H.ease) : want01; }
  const go = st.hk * (1 - clamp((st.v - H.v0) / (H.v1 - H.v0), 0, 1)), s = st.seed;
  if (go <= 0) return;
  for (const [L, sd, q] of [['L', 1, 0], ['R', -1, 1]]) {
    const u = BI['uarm' + L], f = BI['farm' + L], w = k * go * hangOf(r, L);
    if (w <= 0) continue;
    // this person's own, each side its own: one arm carried a little more bent than the other
    const a = (s * 7.31 + q * 0.618) % 1, b = (s * 13.7 + q * 0.381) % 1, p = st.ph[q] + q * 2.3;
    const n = (f1, f2, e) => 0.65 * Math.sin(TAU * f1 * t + p + e) + 0.35 * Math.sin(TAU * f2 * t + 1.7 * p + e);
    // the elbow a little behind the shoulder, which is what puts the hand beside the thigh and not in front of it
    r[u] += w * (H.back + H.backMore * b);
    r[u] += w * live * H.sway * n(0.09 + 0.03 * a, 0.21 + 0.05 * b, 0);
    r[u + ROLL] += w * live * sd * 0.4 * H.sway * (1 + n(0.07 + 0.03 * b, 0.17, 2));
    // the elbow trails the shoulder, as the lower half of a pendulum does
    r[f] -= w * (H.bend + H.more * a + live * H.elbow * (0.5 + 0.5 * n(0.09 + 0.03 * a, 0.21 + 0.05 * b, -0.9)));
    const wantU = -(H.in + H.inMore * a), haveU = sd * r[u + YAW];
    if (haveU > wantU) r[u + YAW] += w * sd * (wantU - haveU);
    // turned in to at least their own amount: a captured arm that's further round already keeps its own
    const want = -(H.turn + H.turnMore * b) + live * H.roll * n(0.06 + 0.02 * b, 0.14 + 0.04 * a, 1);
    const have = sd * r[f + YAW];
    if (have > want) r[f + YAW] += w * sd * (want - have);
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

// ── A blow taken: the spine, neck and head give and come back ────────────────────────────────────────────────────
// animation-blending.md "Hit reactions". A blow is a push: a kick to the rate of a chain of springs (second-order.js),
// each following the one below it, as a body is a stack of masses each hung off the one under it:
//
//   trunk   the spine off the hips, slowest, the body's own weight coming back upright
//   chest   follows the trunk, a little quicker
//   head    follows the chest, quickest and least damped: it lags the chest, then snaps after it and past (whiplash)
//   arms    follow the chest loosely: knocked back, the arms swing on forward and come back (follow-through)
//   twist   the shoulders turned, for a blow that lands off the middle (an arm)
//   arm     the arm hit, knocked along the blow at the shoulder
//
// Each part hit kicks the chain its own way (KICK). Worked out once, for a blow of 1 straight on, as a table of each
// joint's bend against the time since (REACT_HZ a second); a real blow is the table read at its `tau`, scaled by its
// `k` and turned onto its direction. So it's a pure function of the blow and the clock: the same on every screen, two
// people hit alike react alike, and nothing here says when or how hard. The legs and the root are never touched: a blow
// heavy enough to take a step is a clip of its own (actor3d.js hitStep), chosen by whoever draws the fight.
export const REACT = { s: 1.6, most: 0.8 };
export const REACT_HZ = 120;
// each link's spring: [Hz, ζ]. The head is the fastest and least damped, the trunk the slowest.
const CHAIN = { trunk: [1.1, 0.5], chest: [1.7, 0.42], head: [2.6, 0.3], arms: [1.3, 0.25], twist: [1.6, 0.4], arm: [2, 0.32] };
// what each part hit kicks, radians a second at k 1, along the blow (positive tips that link the way the blow goes).
// A blow to the gut pushes the middle back and folds the chest forward over it; one to the head snaps the head back and
// the chest goes a little after it; one to an arm turns the shoulders and throws the arm back; one to a leg takes the leg
// from under them, so the upper body pitches the other way over it.
const KICK = {
  head: { trunk: 0.5, chest: 1.4, head: 10.5 },
  torso: { trunk: 2, chest: -3.9, head: 0.45 },
  arm: { trunk: 0.3, chest: 0.8, twist: 3.4, arm: 7.5 },
  leg: { trunk: -1.8, chest: -0.6, head: 0.4 },
};
const partKind = (p) => (p === 'head' ? 'head' : p === 'left_arm' || p === 'right_arm' ? 'arm' : p === 'left_leg' || p === 'right_leg' || p === 'feet' ? 'leg' : 'torso');
const TABLES = {};
// The chain from one blow of 1, stepped at four times the table's rate. Columns: spine, chest, neck, head (each its
// bend off the one under it), arms (their lag off the chest), twist and the arm hit.
function reactTable(kind) {
  if (TABLES[kind]) return TABLES[kind];
  const K = KICK[kind], n = Math.ceil(REACT.s * REACT_HZ) + 2, out = new Float32Array(n * 7), sub = 4, dt = 1 / (REACT_HZ * sub);
  const S = Object.fromEntries(Object.entries(CHAIN).map(([k, [f, z]]) => [k, new SecondOrder(f, z, 0, 0)]));
  for (const k of Object.keys(K)) S[k].kick(K[k]);
  for (let i = 0; i < n; i++) {
    const w0 = S.trunk.y, w1 = S.chest.y, w2 = S.head.y, row = i * 7;
    out[row] = w0; out[row + 1] = w1 - w0; out[row + 2] = 0.45 * (w2 - w1); out[row + 3] = 0.55 * (w2 - w1);
    out[row + 4] = S.arms.y - w1; out[row + 5] = S.twist.y; out[row + 6] = S.arm.y;
    for (let j = 0; j < sub; j++) {
      // (each link chases the one under it as it was this step: the chest the trunk, the head and arms the chest)
      const a = S.trunk.y, b = S.chest.y;
      S.trunk.update(dt, 0, 0); S.chest.update(dt, a, 0); S.head.update(dt, b, 0); S.arms.update(dt, b, 0);
      S.twist.update(dt, 0, 0); S.arm.update(dt, 0, 0);
    }
  }
  return (TABLES[kind] = out);
}
// The bends for a blow `tau` seconds old, of 1 straight on: [spine, chest, neck, head, arms, twist, arm], 0 before it
// and after REACT.s (eased out over its last 0.35 s, by when it's all but still anyway).
export function reactBends(part, tau) {
  if (!(tau >= 0) || tau >= REACT.s) return null;
  const T = reactTable(partKind(part)), x = tau * REACT_HZ, i = Math.floor(x), f = x - i, out = new Array(7);
  const u = Math.max(0, Math.min(1, (tau - (REACT.s - 0.35)) / 0.35)), fade = 1 - u * u * (3 - 2 * u);
  for (let c = 0; c < 7; c++) out[c] = (T[i * 7 + c] + (T[(i + 1) * 7 + c] - T[i * 7 + c]) * f) * fade;
  return out;
}
// Lay a blow on pose angles `r`. `hit`: { dir (the way the blow goes, the body's own frame: x their left, z ahead),
// part, k (1 a plain blow, more for a heavy or a critical), tau (seconds since it landed) }.
export function reactAt(r, hit, w = 1) {
  const B = reactBends(hit.part, hit.tau);
  if (!B) return;
  const dl = Math.hypot(hit.dir[0], hit.dir[2]);
  if (!(dl > 1e-4)) return;
  const dx = hit.dir[0] / dl, dz = hit.dir[2] / dl, k = (hit.k ?? 1) * w, m = REACT.most;
  const add = (b, ax, v) => { r[BI[b] + ax] += clamp(v, -m, m); };
  // a bend along the blow: forward is +pitch, toward their left (+x) is -roll
  const bend = (b, v) => { add(b, PITCH, v * dz); add(b, ROLL, -v * dx); };
  const [sp, ch, nk, hd, ar, tw, ah] = B.map((v) => v * k);
  bend('spine', sp); bend('chest', ch); bend('neck', nk); bend('head', hd);
  // a blow across the face turns it away with it (+yaw turns them to their left, +x)
  if (partKind(hit.part) === 'head') { add('neck', YAW, 0.5 * nk * dx); add('head', YAW, 0.8 * hd * dx); }
  // the arms lag the chest: an arm swung ahead (+z) is -pitch at the shoulder, out to their left (+x) +roll, either arm
  for (const s of ['L', 'R']) {
    add('uarm' + s, PITCH, -0.6 * ar * dz); add('uarm' + s, ROLL, 0.6 * ar * dx);
    add('farm' + s, PITCH, -0.35 * ar * dz);
  }
  if (partKind(hit.part) === 'arm') {
    // the shoulder hit goes the blow's way: the left knocked back (-z) is +yaw, the right -yaw
    const side = hit.part === 'left_arm' ? 'L' : 'R', sg = side === 'L' ? -dz : dz;
    add('spine', YAW, 0.4 * tw * sg); add('chest', YAW, 0.6 * tw * sg);
    add('uarm' + side, PITCH, -ah * dz); add('uarm' + side, ROLL, ah * dx); add('farm' + side, PITCH, -0.4 * ah * dz);
  }
}
