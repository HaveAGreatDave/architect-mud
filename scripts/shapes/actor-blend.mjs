// CHANGES OF CLIP: client/shared/inertia.js, as gl/room-people.js lays it on a person (docs/proposals/animation-blending.md
// step 1). Pairs of standing clips played at 60 fps, one for a while and then the other, through the inertializer:
//
//   - no pop: no joint moves further in one frame through the change than POP times what the old crossfade would
//     have (the most either clip moves it in a frame on its own, plus the gap at the change crossed by a smoothstep
//     over CLIP_FADE, whose fastest is 1.5 times the gap over the fade);
//   - it settles: 0.9 s after the change the pose is the new clip's to within SETTLE radians and metres;
//   - nothing goes NaN, and a cat's frame (a nested structure) survives flatNums / unflatNums unchanged.
//
//   node scripts/shapes/actor-blend.mjs            # gate
//   node scripts/shapes/actor-blend.mjs --report   # every pair's numbers
//
// No DOM, no GL: the clips are posed with actorSkinAt and read through its `post` hook, before skinning.
import { actorSkinAt, ACTOR_ROOM_CLIPS, ACTOR_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { Inertializer, flatNums, unflatNums, INERTIA } from '../../client/shared/inertia.js';

const REPORT = process.argv.includes('--report');
const FPS = 60, DT = 1 / FPS, FADE = 0.4, HALF = 0.35 * FADE;   // room-people.js CLIP_FADE and its half-life
const POP = 1.3, SETTLE = 0.03;

const fail = [];
const poseOf = (name, ph) => {
  let x = null;
  actorSkinAt(name, ph, { post: (P) => { x = new Float64Array(P.r.length + 3); x.set(P.r); x.set(P.root, P.r.length); } });
  return x;
};
const short = (d) => d - 2 * Math.PI * Math.round(d / (2 * Math.PI));

// a spread of clips: every looping room clip, a few apart (pairs of all ~100 cost more than they tell)
const clips = ACTOR_ROOM_CLIPS.filter((c) => !c.once && c.dur > 0);
const pick = clips.filter((_, i) => i % Math.max(1, Math.floor(clips.length / 14)) === 0).slice(0, 14);
INERTIA.on = true;
let pairs = 0;
// and into and out of the run, which an officer sent to a crime breaks into from a walk and stops from to stand
// (glass/street-gait.js, actor-gait.js RUN_GAIT): walking, running, standing, squared up, and back
const named = (n) => clips.find((c) => c.name === n) || ACTOR_CLIPS.find((c) => c.name === n);
const RUN_PAIRS = [['walkEasy', 'walkChase'], ['walkChase', 'walkEasy'], ['walkChase', 'idle'], ['idle', 'walkChase'], ['walkBrisk', 'walkChase'], ['walkChase', 'talkPlanted']]
  .map(([a, b]) => [named(a), named(b)]).filter(([a, b]) => a && b);
if (RUN_PAIRS.length < 6) fail.push('the run pairs name a clip that isn\'t there');
// and the motion-captured clips (actor-mocap.js) with the authored ones they stand in for, and with each other
const MOCAP_PAIRS = [['idle', 'idleMocap'], ['idleMocap', 'idleMocapB'], ['idleMocapB', 'idleShift'], ['walkEasy', 'walkMocap'], ['walkMocap', 'idleMocap'], ['idleMocapB', 'walkMocap'], ['walkMocap', 'walkChase']]
  .map(([a, b]) => [named(a), named(b)]).filter(([a, b]) => a && b);
if (MOCAP_PAIRS.length < 7) fail.push('the mocap pairs name a clip that isn\'t there');
for (const [a, b] of [...pick.flatMap((a) => pick.map((b) => [a, b])), ...RUN_PAIRS]) {
  if (a === b) continue;
  pairs++;
  const I = new Inertializer((i) => i < nr);
  const n = poseOf(a.name, 0).length, nr = n - 3;
  const phase = (c, s) => s / c.dur;
  // the most a clip moves any entry in a frame on its own, over a second around where it's played
  const own = (c, s0) => { let m = 0, p = poseOf(c.name, phase(c, s0)); for (let k = 1; k <= FPS; k++) { const q = poseOf(c.name, phase(c, s0 + k * DT)); for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(i < nr ? short(q[i] - p[i]) : q[i] - p[i])); p = q; } return m; };
  const xa = poseOf(a.name, phase(a, 1)), xb = poseOf(b.name, 0);
  let gap = 0; for (let i = 0; i < n; i++) gap = Math.max(gap, Math.abs(i < nr ? short(xa[i] - xb[i]) : xa[i] - xb[i]));
  const lim = POP * (Math.max(own(a, 0), own(b, 0)) + (1.5 * gap) / FADE / FPS);
  let prev = null, worst = 0, t = 0, sw = 0, settle = 0, bad = false;
  for (let k = 0; k < 2 * FPS; k++, t += DT) {
    const onB = k >= FPS, c = onB ? b : a, s = onB ? t - 1 : t;
    const x = poseOf(c.name, phase(c, s));
    const y = I.feed(x, t, k === FPS, HALF);
    if (y.some((v) => !Number.isFinite(v))) { bad = true; break; }
    if (prev && k >= FPS && k < FPS + 20) for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(i < nr ? short(y[i] - prev[i]) : y[i] - prev[i]));
    if (k === FPS + 54) for (let i = 0; i < n; i++) settle = Math.max(settle, Math.abs(i < nr ? short(y[i] - x[i]) : y[i] - x[i]));
    prev = y; sw = k;
  }
  if (REPORT) console.log(`${a.name} > ${b.name}: worst ${worst.toFixed(3)} (limit ${lim.toFixed(3)}), left after 0.9 s ${settle.toFixed(4)}`);
  if (bad) fail.push(`${a.name} > ${b.name}: NaN in the pose`);
  else if (worst > lim) fail.push(`${a.name} > ${b.name}: pops ${worst.toFixed(3)} in a frame through the change (limit ${lim.toFixed(3)})`);
  else if (settle > SETTLE) fail.push(`${a.name} > ${b.name}: still ${settle.toFixed(3)} off the new clip 0.9 s on`);
}

// a cat's frame, round the flattener
{
  const fr = { pose: { root: { at: [0, 0.2, 0], tilt: 0.1 }, legs: { LF: [0.1, 0.2], RH: new Float32Array([0.3, 0.4]) }, tail: [[0, 1], [1, 2]], on: true }, mo: { ears: [[0, 0, 0], [1, 1, 1]], _t: 9 } };
  const x = flatNums(fr), back = unflatNums(fr, x);
  if (JSON.stringify({ ...back, pose: { ...back.pose, legs: { LF: back.pose.legs.LF, RH: [...back.pose.legs.RH] } } }) !== JSON.stringify({ ...fr, pose: { ...fr.pose, legs: { LF: fr.pose.legs.LF, RH: [...fr.pose.legs.RH] } } })) fail.push('flatNums / unflatNums: a cat frame came back changed');
  if (flatNums({ a: 1, b: 2 }).sig === flatNums({ b: 1, a: 2 }).sig) fail.push('flatNums: two shapes share a signature');
}

if (fail.length) { console.error(`actor-blend: ${fail.length} failed of ${pairs} changes\n  ` + fail.join('\n  ')); process.exit(1); }
if (REPORT) console.log(`actor-blend: ${pairs} changes clean`);
