// THE LAYER STACK: client/game/js/panels/actor-layers.js, as gl/room-people.js lays it on a person
// (docs/proposals/animation-blending.md step 2). Held to:
//
//   - off is off: LAYERS.on false, or every weight 0, gives the clip's pose back to the last bit;
//   - the legs are the clip's: no layer touches the pelvis, a leg bone or the root, on any room clip, so a planted foot
//     stays planted (actor-plant.js does that inside the clip);
//   - a run reads: speeding up leans them forward, a stop leans them back, both inside their limits and settled again
//     two seconds on; ten seconds' running leaves them puffing, and thirty seconds' rest takes it away;
//   - the drift is a drift: never more than 0.03 rad on a joint, and no NaN anywhere;
//   - the arms follow through: on a held pose they're the clip's, and when the clip swings an arm the upper arm gets
//     there before the forearm and the forearm before the hand (overlap), the hand swings past and comes back
//     (follow-through), it's all settled in a second, and no joint is ever more than FOLLOW.most off the clip.
//
//   node scripts/shapes/actor-layers.mjs
//
// No DOM, no GL: poses through actorSkinAt's `post` hook, before skinning.
import { actorSkinAt, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { LAYERS, FOLLOW, layerState, stepLayers, applyLayers } from '../../client/game/js/panels/actor-layers.js';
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
  for (const set of [{ on: false }, { on: true, lean: 0, breath: 0, noise: 0, follow: 0 }]) {
    Object.assign(LAYERS, { on: true, lean: 1, breath: 1, noise: 1, follow: 1 }, set);
    const a = raw('idle', 0.3), b = raw('idle', 0.3, (P) => applyLayers(P, st, t, {}));
    if (a.r.some((v, i) => v !== b.r[i])) fail.push(`layers ${JSON.stringify(set)}: the pose changed`);
  }
  Object.assign(LAYERS, { on: true, lean: 1, breath: 1, noise: 1, follow: 1 });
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

// the arms follow through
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

if (fail.length) { console.error(`actor-layers: ${fail.length} failed\n  ` + [...new Set(fail)].slice(0, 30).join('\n  ')); process.exit(1); }
