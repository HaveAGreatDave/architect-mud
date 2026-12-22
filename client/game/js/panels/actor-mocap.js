// Motion-captured clips: keyframes baked from BVH by scripts/mocap/bake.mjs (mocap-clips.js), played as ROOM clips.
//
// A baked clip is sampled by phase, like every other clip, so a pose is still a pure function of the clip, the clock
// and the id (docs/proposals/animation-blending.md). Between keyframes the angles follow a Catmull-Rom curve round
// the loop. Everything laid on a clip afterwards (the inertializer, the layers, the comic timing) takes these the same
// way as a hand-written one. docs/proposals/mocap-clips.md has the pipeline.
//
//   - A walk carries every bone and the root, with the forward travel taken out; actor3d.js solveRoot puts it back
//     as the surge from where the planted foot is, as it does for a gait.
//   - An idle carries the pelvis and the body above it. Its legs are planted (actor-plant.js plant) on the footholds
//     the bake measured, with the weight, the sway and the sink read off the captured hips, frame by frame, so its
//     feet never slide or float whatever the capture's own feet did.
//
// THE SWITCH. The clips are always there by name (walkMocap, idleMocap, idleMocapB: the Figure Lab plays them), but
// people in rooms only get them with MOCAP.on: then anybody whose walk is the ordinary one (actor-gait.js gaitFor's
// walkEasy) walks walkMocap, and every idle list's plain `idle` is the two captured idles in its place. `__mocap(true)`
// in the console flips it. Off by default.

import { MOCAP_CLIPS } from './mocap-clips.js';
import { GAIT_ALIAS } from './actor-gait.js';

export const MOCAP = { on: false };

const Q = 1 / 10000;
function decode(b64) {
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(u8.buffer);
}
// Catmull-Rom through four values, at u between the middle two
const cr = (a, b, c, d, u) => b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));

// K = { newPose, plant, B } from actor3d.js, so this file has no copy of the rig. Returns ROOM clips.
export function mocapClips(K) {
  const { newPose, plant, B } = K;
  return MOCAP_CLIPS.map((c) => {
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
    if (c.kind === 'walk') {
      const nb = c.bones.length;
      return {
        name: c.name, dur: c.dur, walk: true, mocap: true,
        fn: (p) => {
          const at = sampler(p), P = newPose();
          for (let k = 0; k < nb; k++) for (let a = 0; a < 3; a++) P.r[idx[k] + a] = at(k * 3 + a);
          for (let a = 0; a < 3; a++) P.root[a] = at(nb * 3 + a);
          return P;
        },
      };
    }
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
  });
}

// The idle lists' plain `idle` swapped for the captured ones (half its weight each) and the ordinary walk for the
// captured walk, or put back. `idles` is actor3d.js ACTOR_IDLES.
const IDLE_SET = ['idleMocap', 'idleMocapB'];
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
    GAIT_ALIAS.walkEasy = 'walkMocap';
  } else if (!MOCAP.on && saved) {
    for (const [k, list] of Object.entries(saved)) idles[k].splice(0, idles[k].length, ...list);
    saved = null;
    delete GAIT_ALIAS.walkEasy;
  }
  return MOCAP.on;
}
