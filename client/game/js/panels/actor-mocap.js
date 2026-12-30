// Motion-captured clips: keyframes baked from BVH by scripts/mocap/bake.mjs (mocap-clips.js), played as ROOM clips.
//
// A baked clip is sampled by phase, like every other clip, so a pose is still a pure function of the clip, the clock
// and the id (docs/proposals/animation-blending.md). Between keyframes the angles follow a Catmull-Rom curve round
// the loop. Everything laid on a clip afterwards (the inertializer, the layers, the comic timing) takes these the same
// way as a hand-written one. docs/proposals/mocap-clips.md has the pipeline.
//
//   - A gait (a walk or a run) keeps where its feet go, not its leg angles, and its legs are solved as it's posed
//     (actor-gait-mocap.js), so it goes any way and at any stride with its planted foot planted.
//   - An idle carries the pelvis and the body above it. Its legs are planted (actor-plant.js plant) on the footholds
//     the bake measured, with the weight, the sway and the sink read off the captured hips, frame by frame, so its
//     feet never slide or float whatever the capture's own feet did.
//
// THE SWITCH. The clips are always there by name (the Figure Lab plays them). With MOCAP.on, the default, whoever would
// walk or run a hand-written gait that has a captured one (GAIT_FROM) gets that instead, and every idle list's plain
// `idle` is the two captured idles in its place. `__mocap(false)` in the console puts the hand-written ones back.

import { MOCAP_CLIPS } from './mocap-clips.js';
import { GAIT_ALIAS, gaitDir } from './actor-gait.js';
import { readGait, gaitPoser } from './actor-gait-mocap.js';
import { NAMED, addStyle, shareStyle } from './actor-gait-style.js';

export const MOCAP = { on: false };   // (actor3d.js turns it on once its clips are there)

// Which captured gait is walked for each hand-written one (actor-gait.js GAITS). What isn't here has no capture that's
// it is walked as a style over the nearest one that has (FROM, below; actor-gait-style.js NAMED).
export const GAIT_FROM = {
  walkEasy: 'walkMocap', walkBrisk: 'walkRushedMocap', walkHurry: 'walkRushedMocap', walkStomp: 'walkAngryMocap', walkGlum: 'walkDepressedMocap', walkJaunty: 'walkElatedMocap',
  walkDrunk: 'walkDrunkMocap', walkHeavy: 'walkHeavysetMocap', walkMarch: 'walkMarchMocap', walkProud: 'walkProudMocap', walkSwagger: 'walkStruttingMocap', walkStrut: 'walkStruttingMocap',
  walkLimp: 'walkLimpMocap', walkSneak: 'walkCrouchedMocap', walkRun: 'walkRunMocap', walkChase: 'walkChaseMocap',
  walkStroll: 'walkStrollMocap', walkPoise: 'walkPoiseMocap', walkSashay: 'walkSashayMocap', walkTimid: 'walkTimidMocap', walkShuffle: 'walkShuffleMocap', walkHobble: 'walkHobbleMocap',
  walkWaddle: 'walkWaddleMocap', walkBouncy: 'walkBouncyMocap', walkTipsy: 'walkTipsyMocap',
};
// Played off another's capture, at a stride of its own: an officer after somebody goes at 4.5 m/s, faster than anybody ran
// on the capture's floor, so it's that run with a longer step.
// The rest are the ordinary walks held another way. Hand-written, these walked on knees bent 25 degrees all through the
// step; off a capture they have a person's legs. (100STYLE's Old goes at 0.2 m/s, too slow to cross a room in.)
const FROM = {
  walkChaseMocap: { of: 'walkRunMocap', sk: 1.6, dur: 0.62 },
  walkStrollMocap: { of: 'walkMocap', sk: 0.98, dur: 1.4, style: NAMED.Stroll }, walkPoiseMocap: { of: 'walkMocap', sk: 1, dur: 1.24, style: NAMED.Poise }, walkSashayMocap: { of: 'walkMocap', sk: 1, dur: 1.22, style: NAMED.Sashay },
  walkTimidMocap: { of: 'walkMocap', sk: 0.84, dur: 1.12, style: NAMED.Timid }, walkShuffleMocap: { of: 'walkMocap', sk: 0.68, dur: 1.2, style: NAMED.Shuffle }, walkHobbleMocap: { of: 'walkLimpMocap', sk: 0.95, dur: 1.2, style: NAMED.Hobble },
  walkWaddleMocap: { of: 'walkHeavysetMocap', sk: 0.72, dur: 1.02, style: NAMED.Waddle }, walkBouncyMocap: { of: 'walkElatedMocap', sk: 0.8, dur: 1.02, style: NAMED.Bouncy }, walkTipsyMocap: { of: 'walkDrunkMocap', sk: 0.95, dur: 1.25, style: NAMED.Tipsy },
};
// How much of their own style somebody keeps in a gait that's already a manner of its own (1 where it isn't here)
const KEEP = { walkRunMocap: 0.45, walkJogMocap: 0.6, walkRunAngryMocap: 0.45, walkRunElatedMocap: 0.45, walkCrouchedMocap: 0.3, walkMarchMocap: 0.4, walkLimpMocap: 0.6, walkDrunkMocap: 0.8, walkAngryMocap: 0.8, walkRushedMocap: 0.85, walkHeavysetMocap: 0.8, walkDepressedMocap: 0.7 };
// How far a captured gait's step may be shortened and lengthened for somebody slower or faster than it was walked
// (gl/room-people.js strideOf). Longer, the hips come down as the legs open, so it stops where a person would run.
// The longest stride each captured walk is taken at, metres: past it the hips drop 9 cm or more at every step
// (scripts/shapes/gaits.mjs BOB).
const WALK_MOST = { walkAngryMocap: 1.45, walkElatedMocap: 1.38, walkProudMocap: 1.3, walkCrouchedMocap: 0.88, walkDepressedMocap: 1.15, walkStruttingMocap: 1.1, walkLimpMocap: 0.88 }, WALK_MOST_ANY = 1.25;
// A WALK SPED UP goes over to the capture of somebody walking fast, since a slow walk with its stride stretched keeps its feet
// down too long and bobs twice as deep. `to` is all of it at a stride of `at` metres, which is that capture's own.
const FASTER = { walkMocap: { to: 'walkRushedMocap', at: 1.6 }, walkRushedMocap: { to: null, at: 1.6 } };
const WALK_K = [0.65, 1.4], RUN_K = [0.7, 1.7], isRun = (n) => /^walk(Run|Jog|Chase)/.test(n);

const Q = 1 / 10000;
function decode(b64) {
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(u8.buffer);
}
// Catmull-Rom through four values, at u between the middle two
const cr = (a, b, c, d, u) => b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));

// The bones a baked gait names (scripts/mocap/gait.mjs UPPER)
const UPPER = ['pelvis', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];

// WHICH WAY. A captured gait goes ahead; walking back and to each side are the neutral walk's own (or the run's), and any
// way between two is the two mixed. A diagonal turns the hips part of the way first (actor-gait.js gaitDir), as people
// do, and what's left over is the mix. The shares are the ones whose steps add up to going that way, which with a side step
// half as long as a step ahead isn't the angle's own share. `f` is how much of the step ahead is the faster capture's (FASTER).
function wayMix(gaits, a, f = 0) {
  if (!a && !f) return { mix: [[gaits.ahead, 1]], h: 0, stride: gaits.ahead.stride };
  const T = gaitDir(a), b = Math.atan2(T.sb, T.cb), side = b >= 0 ? gaits.left : gaits.right, x = Math.abs(b), back = x > Math.PI / 2, main = back ? gaits.back : gaits.ahead, fast = !back && f > 1e-3 ? gaits.fast : null, ms = main.stride + (fast ? (fast.stride - main.stride) * f : 0);
  const s = Math.sin(x) / side.stride, m = Math.abs(Math.cos(x)) / ms, w = s / (s + m);
  const ahead = (k) => (fast ? (f > 0.999 ? [[fast, k]] : [[main, k * (1 - f)], [fast, k * f]]) : [[main, k]]);
  const mix = w < 1e-3 ? ahead(1) : w > 0.999 ? [[side, 1]] : [...ahead(1 - w), [side, w]];
  // how far a cycle of it goes: the steps' sum, which lies along the way
  const sx = mix.reduce((v, [g, k]) => v + g.stride * g.sx * k, 0), sz = mix.reduce((v, [g, k]) => v + g.stride * g.sz * k, 0);
  return { mix, h: T.h, stride: Math.hypot(sx, sz) };
}

// K = { newPose, plant, B, setR, zeroR, fk, legTo, footTo, ankleAt, LEG, BALL } from actor3d.js, so this file has no copy of the
// rig. Returns ROOM clips.
export function mocapClips(K) {
  const { newPose, plant, B } = K, poseGait = gaitPoser({ ...K, UPPER }), byName = new Map(MOCAP_CLIPS.map((c) => [c.name, c])), read = new Map();
  const gait = (n) => { let g = read.get(n); if (!g) { const c = byName.get(n); g = readGait(c, decode(c.data)); read.set(n, g); } return g; };
  const gaitClip = (name, of, dur, k = 1, held = null) => {
    let G = null;
    const run = isRun(name), base = run ? 'walkRunMocap' : 'walkMocap', quick = FASTER[of], own = byName.get(of).stride, K0 = (run ? RUN_K : WALK_K).slice();
    const gaits = () => (G ||= { ahead: gait(of), back: gait(base + 'Back'), left: gait(base + 'Left'), right: gait(base + 'Right'), ...(quick?.to ? { fast: gait(quick.to) } : {}) });
    const way = (a) => wayMix(gaits(), a);
    const keep = KEEP[of] ?? 1;
    // `who` ({ style, seed, at }): the person walking it and which stride they're on (actor-gait-style.js)
    const at = (p, a = 0, sk = 1, who = null) => {
      const ahead = a ? Math.max(0.3, Math.cos(a)) : 1, s = held || who ? { style: shareStyle(addStyle(held, who && shareStyle(who.style, keep)), ahead), seed: who?.seed || 0, at: who?.at } : null;
      const f = quick?.to ? Math.max(0, Math.min(1, (own * sk - own) / (quick.at - own))) : 0, w = way(a);
      if (!f) return poseGait(w.mix, p, { h: w.h, sk: sk * k, run, ...s });
      const q = wayMix(gaits(), a, f);
      return poseGait(q.mix, p, { h: q.h, sk: (sk * k * w.stride) / q.stride, run, ...s });
    };
    // where in the cycle each foot comes down, going that way at that stride: the same mix the pose takes (actor3d.js actorStrikes)
    const strikes = (a = 0, sk = 1) => {
      const f = quick?.to ? Math.max(0, Math.min(1, (own * sk - own) / (quick.at - own))) : 0, { mix } = wayMix(gaits(), a, f), o = {};
      for (const s of ['L', 'R']) { let at = 0; for (const [g, w] of mix) at += g.feet[s].at * w; o[s] = at; }
      return o;
    };
    if (!run) K0[1] = Math.min(K0[1], (quick?.at || WALK_MOST[of] || WALK_MOST_ANY) / own);
    if (held) K0[1] = Math.min(K0[1], k * 1.15);   // (somebody shuffling who has to hurry takes more steps, not strides)
    return { name, dur, walk: true, mocap: true, fn: (p) => at(p), dirFn: at, strideAt: (a, sk) => way(a).stride * sk * k, strikes, strideK: [K0[0] / k, K0[1] / k], ...(run ? { fly: true, lifts: true, strideBy: 1 } : {}) };
  };
  return [...MOCAP_CLIPS.filter((c) => c.kind === 'gait' && !c.part).map((c) => gaitClip(c.name, c.name, c.dur)),
    ...Object.entries(FROM).map(([n, f]) => gaitClip(n, f.of, f.dur, f.sk, f.style)),
    ...MOCAP_CLIPS.filter((c) => c.kind === 'idle').map((c) => {
    let data = null;
    const idx = c.bones.map((b) => B[b] * 3), w = c.width;
    // channel j of the clip at phase p (wrapped round the loop)
    const sampler = (p) => {
      data ||= decode(c.data);
      const x = (((p % 1) + 1) % 1) * c.n, i1 = Math.floor(x) % c.n, u = x - Math.floor(x);
      const i0 = (i1 + c.n - 1) % c.n, i2 = (i1 + 1) % c.n, i3 = (i1 + 2) % c.n;
      return (j) => {
        const a = data[i0 * w + j], b = data[i1 * w + j], d0 = data[i2 * w + j], e = data[i3 * w + j];
        return cr(a, b, d0, e, u) * Q;
      };
    };
    const nb = c.bones.length, feet = { L: { ...c.feet.L }, R: { ...c.feet.R } };
    return {
      name: c.name, dur: c.dur, mocap: true,
      fn: (p) => {
        const at = sampler(p), P = newPose();
        for (let k = 0; k < nb; k++) for (let a = 0; a < 3; a++) P.r[idx[k] + a] = at(k * 3 + a);
        const o = nb * 3;
        return plant(P, feet, { weight: at(o), shift: 1, dx: at(o + 1), dz: at(o + 2), sink: Math.max(0, at(o + 3)) });
      },
    };
  })];
}

// The idle lists' plain `idle` swapped for the captured ones (half its weight each) and the hand-written gaits for the
// captured ones, or put back. `idles` is actor3d.js ACTOR_IDLES.
const IDLE_SET = ['idleMocap', 'idleMocapB'];
// The dancers' lists (actor3d.js pole, floorwork and their hot ones): a hand-written move swapped for captured ones, by weight
const DANCE_FROM = {
  floorwork: { dance: [['danceSway', 2], ['danceReach', 2], ['danceSalsa', 1.5]], stepTouch: [['danceBasic', 1.5], ['stepTouch', 1]] },
  floorHot: { dance: [['danceSway', 2], ['danceReach', 2]] },
  pole: { dance: [['poleSway', 2.5]], stepTouch: [['poleGroove', 2.5]] },
  poleHot: { poleHold: [['poleHold', 0.8], ['poleSway', 1.5], ['poleGroove', 1.5]] },
};
let saved = null;
export function setMocap(on, idles) {
  MOCAP.on = !!on;
  if (MOCAP.on && !saved) {
    saved = {};
    for (const [k, list] of Object.entries(idles)) {
      const i = list.findIndex((e) => e[0] === 'idle');
      if (i < 0) continue;
      saved[k] = list.slice();
      const wt = list[i][1];
      list.splice(i, 1, ...IDLE_SET.map((n) => [n, wt / IDLE_SET.length]));
    }
    for (const [k, by] of Object.entries(DANCE_FROM)) {
      saved[k] ||= idles[k].slice();
      idles[k].splice(0, idles[k].length, ...idles[k].flatMap((e) => by[e[0]] || [e]));
    }
    Object.assign(GAIT_ALIAS, GAIT_FROM);
  } else if (!MOCAP.on && saved) {
    for (const [k, list] of Object.entries(saved)) idles[k].splice(0, idles[k].length, ...list);
    saved = null;
    for (const k of Object.keys(GAIT_FROM)) delete GAIT_ALIAS[k];
  }
  return MOCAP.on;
}
