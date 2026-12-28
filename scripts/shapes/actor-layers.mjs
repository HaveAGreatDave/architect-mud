// THE LAYER STACK: client/game/js/panels/actor-layers.js, as gl/room-people.js lays it on a person
// (docs/proposals/animation-blending.md step 2). Held to:
//
//   - off is off: LAYERS.on false, or every weight 0, gives the clip's pose back to the last bit;
//   - the legs are the clip's: no layer touches the pelvis, a leg bone or the root, on any room clip, so a planted foot
//     stays planted (actor-plant.js does that inside the clip);
//   - a run reads: speeding up leans them forward, a stop leans them back, both inside their limits and settled again
//     two seconds on; ten seconds' running leaves them puffing, and thirty seconds' rest takes it away;
//   - the drift is a drift: never more than 0.03 rad on a joint, and no NaN anywhere;
//   - an arm with nothing to do hangs: the elbows of a standing person are bent, one more than the other, and move by
//     a degree or so over a minute, no two people's alike; an arm the clip has bent is the clip's, and so is a walker's;
//   - the arms follow through: on a held pose they're the clip's, and when the clip swings an arm the upper arm gets
//     there before the forearm and the forearm before the hand (overlap), the hand swings past and comes back
//     (follow-through), it's all settled in a second, and no joint is ever more than FOLLOW.most off the clip;
//   - a blow taken reads (reactAt): the face snaps back, the gut folds, the head goes the blow's way, an arm turns the
//     shoulders, the arms swing on, it's gone by REACT.s without a pop, and the legs and root are never touched.
//
//   node scripts/shapes/actor-layers.mjs
//
// No DOM, no GL: poses through actorSkinAt's `post` hook, before skinning.
import { actorSkinAt, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { LAYERS, FOLLOW, HANG, REACT, layerState, stepLayers, applyLayers } from '../../client/game/js/panels/actor-layers.js';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';

const fail = [];
const BI = {}; FIGURE_BONES.forEach((b, i) => { BI[b[0]] = i * 3; });
const LEGS = ['pelvis', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'toeL', 'toeR'];
const UP = ['spine', 'chest', 'neck', 'head'];
const raw = (name, ph, post) => { let x = null; actorSkinAt(name, ph, { post: (P) => { post?.(P); x = { r: Float64Array.from(P.r), root: P.root.slice() }; } }); return x; };

// a state wound up so every layer has something to say: mid-stop, puffing
const busy = () => {
  const st = layerState(0.37);
  let t = 0;
  for (; t < 12; t += 1 / 60) stepLayers(st, t, 3, 0.8);
  for (let k = 0; k < 12; k++, t += 1 / 60) stepLayers(st, t, 0, 0.8);
  return { st, t };
};

// off is off
{
  const { st, t } = busy();
  for (const set of [{ on: false }, { on: true, lean: 0, breath: 0, noise: 0, follow: 0, hang: 0 }]) {
    Object.assign(LAYERS, { on: true, lean: 1, breath: 1, noise: 1, follow: 1, hang: 1 }, set);
    const a = raw('idle', 0.3), b = raw('idle', 0.3, (P) => applyLayers(P, st, t, {}));
    if (a.r.some((v, i) => v !== b.r[i])) fail.push(`layers ${JSON.stringify(set)}: the pose changed`);
  }
  Object.assign(LAYERS, { on: true, lean: 1, breath: 1, noise: 1, follow: 1, hang: 1 });
}

// the legs are the clip's, and the drift is small
{
  const { st, t } = busy();
  for (const c of ACTOR_ROOM_CLIPS) for (const ph of [0, 0.37, 0.71]) {
    const a = raw(c.name, ph), b = raw(c.name, ph, (P) => applyLayers(P, st, t, { seated: c.name.startsWith('sit') }));
    if (b.r.some((v) => !Number.isFinite(v))) { fail.push(`${c.name}: NaN in the pose`); continue; }
    for (const L of LEGS) for (let k = 0; k < 3; k++) if (a.r[BI[L] + k] !== b.r[BI[L] + k]) fail.push(`${c.name} @${ph}: ${L} moved`);
    if (a.root.some((v, i) => v !== b.root[i])) fail.push(`${c.name} @${ph}: the root moved`);
    let most = 0; for (const U of UP) for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(b.r[BI[U] + k] - a.r[BI[U] + k]));
    if (most > 0.2) fail.push(`${c.name} @${ph}: a layer moved a joint ${most.toFixed(3)} rad`);
  }
}

// a run reads
{
  const st = layerState(0.5);
  let t = 0, fwd = 0, back = 0, maxPuff = 0;
  for (let k = 0; k < 60; k++, t += 1 / 60) stepLayers(st, t, 0, 0);
  for (let k = 0; k < 600; k++, t += 1 / 60) { stepLayers(st, t, Math.min(3.2, k / 30), 0); fwd = Math.max(fwd, st.lean.y[0]); maxPuff = Math.max(maxPuff, st.puff); }
  for (let k = 0; k < 120; k++, t += 1 / 60) { stepLayers(st, t, 0, 0); back = Math.min(back, st.lean.y[0]); }
  const settled = Math.abs(st.lean.y[0]);
  if (!(fwd > 0.02)) fail.push(`speeding up leans forward only ${fwd.toFixed(3)} rad`);
  if (!(back < -0.02)) fail.push(`stopping leans back only ${back.toFixed(3)} rad`);
  if (fwd > 0.16 || back < -0.18) fail.push(`the lean runs past its limit (${fwd.toFixed(3)}, ${back.toFixed(3)})`);
  if (settled > 0.01) fail.push(`still leaning ${settled.toFixed(3)} rad two seconds after stopping`);
  if (!(maxPuff > 0.6)) fail.push(`ten seconds' running leaves them only ${maxPuff.toFixed(2)} out of breath`);
  for (let k = 0; k < 1800; k++, t += 1 / 60) stepLayers(st, t, 0, 0);
  if (st.puff > 0.05) fail.push(`still ${st.puff.toFixed(2)} out of breath after thirty seconds' rest`);
  // a turn at speed banks them into it (positive turn is to their left, so the roll goes negative)
  const s2 = layerState(0.5); let t2 = 0;
  for (let k = 0; k < 120; k++, t2 += 1 / 60) stepLayers(s2, t2, 2, 1.5);
  if (!(s2.lean.y[1] < -0.05)) fail.push(`a run round a turn banks only ${s2.lean.y[1].toFixed(3)} rad`);
}

// the drift: standing still a minute, nothing more than 0.03 rad off the clip
{
  const st = layerState(0.81);
  let most = 0;
  for (let t = 0; t < 60; t += 0.1) {
    stepLayers(st, t, 0, 0);
    const a = raw('idle', 0.2), b = raw('idle', 0.2, (P) => applyLayers(P, st, t, {}));
    for (const U of UP) for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(b.r[BI[U] + k] - a.r[BI[U] + k]));
  }
  if (most > 0.03) fail.push(`standing still, the drift reaches ${most.toFixed(3)} rad`);
}

// a hanging arm
{
  const D = 180 / Math.PI, run = (seed, clip, speed, post = null) => {
    const st = layerState(seed), out = { L: [9, -9], R: [9, -9], turn: 9, inn: 9, off: 0 };
    for (let t = 0; t < 60; t += 0.1) {
      stepLayers(st, t, speed, 0);
      const a = raw(clip, 0.2, post), b = raw(clip, 0.2, (P) => { post?.(P); applyLayers(P, st, t, {}); });
      if (t < 2) continue;   // (past the speed's own spring)
      for (const [L, s] of [['L', 1], ['R', -1]]) {
        const e = b.r[BI['farm' + L]]; out[L] = [Math.min(out[L][0], e), Math.max(out[L][1], e)];
        out.turn = Math.min(out.turn, -s * b.r[BI['farm' + L] + 1]); out.inn = Math.min(out.inn, -s * b.r[BI['uarm' + L] + 1]);
        for (const J of ['uarm' + L, 'farm' + L]) for (let k = 0; k < 3; k++) out.off = Math.max(out.off, Math.abs(b.r[BI[J] + k] - a.r[BI[J] + k]));
      }
    }
    return out;
  };
  const seen = [];
  for (const seed of [0.07, 0.21, 0.5, 0.81, 0.96]) {
    const q = run(seed, 'idle', 0), mid = (x) => -(x[0] + x[1]) / 2 * D, mL = mid(q.L), mR = mid(q.R);
    seen.push(mL);
    for (const [L, m] of [['L', mL], ['R', mR]]) {
      if (m < 10 || m > 26) fail.push(`hang ${seed}: the ${L} elbow hangs at ${m.toFixed(1)}°, not a loose 10 to 26`);
      const move = (q[L][1] - q[L][0]) * D;
      if (move < 0.8 || move > 5) fail.push(`hang ${seed}: the ${L} elbow moves ${move.toFixed(1)}° in a minute, not 0.8 to 5`);
    }
    if (Math.abs(mL - mR) < 0.7) fail.push(`hang ${seed}: both elbows hang alike (${mL.toFixed(1)}° and ${mR.toFixed(1)}°)`);
    if (q.inn < 0.2) fail.push(`hang ${seed}: an upper arm turned in only ${(q.inn * D).toFixed(1)}°, so the elbow bends out sideways`);
    if (q.turn < 0.05) fail.push(`hang ${seed}: a palm lies flat to the thigh (turned in ${(q.turn * D).toFixed(1)}°)`);
    // walking, the arms are the clip's
    if (run(seed, 'idle', 1.3).off > 1e-6) fail.push(`hang ${seed}: still laid on a walker's arms`);
  }
  if (Math.max(...seen) - Math.min(...seen) < 1.5) fail.push('hang: everybody carries the same elbow');
  // a hand on a hip, or anything else with the elbow bent, is the clip's
  const bent = run(0.5, 'idle', 0, (P) => { for (const L of ['L', 'R']) P.r[BI['farm' + L]] = -1.4; });
  if (bent.off > 1e-6) fail.push(`hang: it moved a bent arm by ${bent.off.toFixed(3)}`);
  if (!(HANG.ease > 0.2)) fail.push('hang: let go of in a frame');
}

// the arms follow through (the hang layer off: the pose here is all zeros, which is a hanging arm)
LAYERS.hang = 0;
{
  const st = layerState(0.5), n = FIGURE_BONES.length * 3, J = ['uarmR', 'farmR', 'handR'];
  const pose = (k) => { const r = new Float64Array(n); for (const b of J) r[BI[b]] = 0.3 * k; return { r, root: [0, 0, 0] }; };
  const arrive = {}, over = {};
  let most = 0, t = 0, held = 0;
  for (let f = 0; f < 60; f++, t += 1 / 60) { const P = pose(0); applyLayers(P, st, t, { still: true }); held = Math.max(held, ...J.map((b) => Math.abs(P.r[BI[b]]))); }
  for (let f = 0; f < 120; f++, t += 1 / 60) {
    const P = pose(1), x = pose(1).r; applyLayers(P, st, t, { still: true });
    for (const b of J) {
      const e = P.r[BI[b]] - x[BI[b]];
      most = Math.max(most, Math.abs(e));
      if (arrive[b] == null && Math.abs(e) < 0.03) arrive[b] = f;
      if (e > 1e-3) over[b] = Math.max(over[b] || 0, e);
    }
    if (f === 119) for (const b of J) if (Math.abs(P.r[BI[b]] - x[BI[b]]) > 0.005) fail.push(`follow: ${b} still ${(P.r[BI[b]] - x[BI[b]]).toFixed(3)} off a second on`);
  }
  if (held > 1e-9) fail.push(`follow: a held pose isn't the clip's (${held})`);
  if (!(arrive.uarmR < arrive.farmR && arrive.farmR < arrive.handR)) fail.push(`follow: no overlap (arrived at frames uarm ${arrive.uarmR}, farm ${arrive.farmR}, hand ${arrive.handR})`);
  if (!(over.handR > 0.01)) fail.push(`follow: the hand doesn't swing past (${(over.handR || 0).toFixed(3)})`);
  if (most > FOLLOW.most + 1e-9) fail.push(`follow: ${most.toFixed(3)} off the clip, over ${FOLLOW.most}`);
}

LAYERS.hang = 1;

// a blow taken (reactAt): the legs and the root are the clip's, it's the same for the same blow and time, a blow to the
// face from in front snaps the head back, one to the gut folds the chest forward over the middle pushed back, one from
// their right tips them to their left, the arms swing on past the chest, one to the left arm turns the left shoulder
// back, nothing goes past REACT.most or NaN, react 0 is off, and REACT.s on it's gone
{
  const st = layerState(0.5), t = 3;
  const hitOn = (part, dir, tau, k = 1) => raw('idle', 0.3, (P) => applyLayers(P, st, t, { still: true, follow: false, hit: { part, dir, tau, k } }));
  const base = raw('idle', 0.3, (P) => applyLayers(P, st, t, { still: true, follow: false }));
  const d = (x, b, ax) => x.r[BI[b] + ax] - base.r[BI[b] + ax];
  const back = [0, 0, -1];
  for (const part of ['head', 'torso', 'left_arm', 'right_arm', 'left_leg', 'feet', 'tail']) for (let tau = 0; tau < REACT.s; tau += 0.05) {
    const x = hitOn(part, [0.6, 0, -0.8], tau, 1.8);
    if (x.r.some((v) => !Number.isFinite(v))) { fail.push(`react ${part} @${tau.toFixed(2)}: NaN`); continue; }
    for (const L of LEGS) for (let k = 0; k < 3; k++) if (x.r[BI[L] + k] !== base.r[BI[L] + k]) fail.push(`react ${part}: ${L} moved`);
    if (x.root.some((v, i) => v !== base.root[i])) fail.push(`react ${part}: the root moved`);
    for (let i = 0; i < x.r.length; i++) if (Math.abs(x.r[i] - base.r[i]) > REACT.most * 2 + 1e-9) fail.push(`react ${part}: a joint ${Math.abs(x.r[i] - base.r[i]).toFixed(3)} off`);
  }
  const a = hitOn('head', back, 0.08), b = hitOn('head', back, 0.08);
  if (a.r.some((v, i) => v !== b.r[i])) fail.push('react: the same blow at the same time posed two ways');
  if (!(d(a, 'neck', 0) + d(a, 'head', 0) < -0.25)) fail.push(`react: a blow to the face tips the head back only ${(d(a, 'neck', 0) + d(a, 'head', 0)).toFixed(3)}`);
  const g = hitOn('torso', back, 0.1);
  if (!(d(g, 'spine', 0) < -0.08 && d(g, 'chest', 0) > 0.15)) fail.push(`react: a gut punch doesn't fold them (spine ${d(g, 'spine', 0).toFixed(3)}, chest ${d(g, 'chest', 0).toFixed(3)})`);
  let swing = 0;
  for (let tau = 0; tau < 0.8; tau += 0.02) swing = Math.max(swing, Math.abs(d(hitOn('torso', back, tau), 'uarmL', 0)));
  if (!(swing > 0.1)) fail.push(`react: the arms don't follow through (${swing.toFixed(3)})`);
  const s = hitOn('head', [1, 0, 0], 0.08);
  if (!(d(s, 'neck', 2) + d(s, 'head', 2) < -0.2)) fail.push(`react: a blow toward their left doesn't tip the head that way (${(d(s, 'neck', 2) + d(s, 'head', 2)).toFixed(3)})`);
  const arm = hitOn('left_arm', back, 0.1);
  if (!(d(arm, 'chest', 1) > 0.05)) fail.push(`react: a blow on the left arm doesn't turn the left shoulder back (${d(arm, 'chest', 1).toFixed(3)})`);
  const done = hitOn('torso', back, REACT.s);
  if (done.r.some((v, i) => v !== base.r[i])) fail.push('react: still moving at REACT.s');
  let late = 0;
  for (const U of UP) for (let k = 0; k < 3; k++) late = Math.max(late, Math.abs(d(hitOn('torso', back, REACT.s - 0.02, 1.8), U, k)));
  if (late > 0.01) fail.push(`react: ${late.toFixed(3)} rad left a moment before it ends (a pop)`);
  LAYERS.react = 0;
  const off = hitOn('head', back, 0.08);
  if (off.r.some((v, i) => v !== base.r[i])) fail.push('react 0: the pose changed');
  LAYERS.react = 1;
}

if (fail.length) { console.error(`actor-layers: ${fail.length} failed\n  ` + [...new Set(fail)].slice(0, 30).join('\n  ')); process.exit(1); }
