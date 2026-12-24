// FEET HELD THROUGH A CHANGE OF CLIP (client/game/js/panels/actor-footlock.js), laid on after the inertializer as
// gl/room-people.js lays it. Somebody walks, breaks into a run, drops back and stops, with the change at eight points of
// the step, at the captured gaits' own speeds. Held to:
//
//   - off is off: FOOT_LOCK.on false gives the pose back to the last bit;
//   - a foot the gait has down stays where it came down: over a change it slides less than SLIDE, and under SHARE of what
//     the change alone slides it (a leg that can't reach any more lets go, and that's what's left);
//   - coming to a stop, one foot or the other is on the floor all the way, and each ends where the idle has it;
//   - no foot goes more than UNDER through the floor;
//   - the hips never jump (JUMP metres a frame over what they'd do without it), and nothing is ever NaN;
//   - SETTLE seconds on, the pose is the clip's own again.
//
//   node scripts/shapes/foot-lock.mjs [--report]
import { actorSkinAt, actorStrideM, actorStrideFor, actorFootLock } from '../../client/game/js/panels/actor3d.js';
import { FOOT_LOCK, lockState } from '../../client/game/js/panels/actor-footlock.js';
import { Inertializer } from '../../client/shared/inertia.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const fail = [], B = {}, REPORT = process.argv.includes('--report');
const REST = {}, SOLE = figureSole(), SIDES = ['L', 'R'];
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const NB = FIGURE_BONES.length * 3, FPS = 60, SLIDE = 0.03, SHARE = 0.15, JUMP = 0.02, UNDER = 0.015, SETTLE = 1.3, HALF = 0.14;

// from `a` to `b` ({ clip, v } metres a second; an idle has none), the change at phase `p0`
function play(a, b, p0, on) {
  FOOT_LOCK.on = on;
  const I = new Inertializer((i) => i < NB), st = lockState(), out = [];
  let ph = p0 - (a.v ? 0.75 : 0), z = 0, was = null;
  for (let f = -45; f < FPS * (SETTLE + 0.3); f++) {
    const c = f < 0 ? a : b, sk = c.v ? actorStrideFor(c.clip, c.v) : 1;
    if (f === -45 && c.v) ph = p0 - (45 / FPS) * c.v / actorStrideM(c.clip, 0, sk);
    if (f === 0 && !a.v) ph = 0.28;
    const phase = c.v ? ph : f / FPS / 10 + 0.5;
    let q = null, own = null;
    const S = actorSkinAt(c.clip, phase, { dir: 0, stride: sk, post: (P) => {
      own = { r: P.r.slice(), root: P.root.slice(), feet: P.feet };
      const x = Float64Array.from([...P.r, ...P.root]), y = I.feed(x, f / FPS, was !== null && was !== c.clip, HALF);
      for (let i = 0; i < NB; i++) P.r[i] = y[i];
      P.root = [y[NB], y[NB + 1], y[NB + 2]];
      const plain = { r: P.r.slice(), root: P.root.slice() };
      actorFootLock(P, own, st, was === null ? 0 : 1 / FPS, !c.v);
      if (!on && P.r.some((v, i) => v !== plain.r[i])) fail.push('off, the pose changed');
      q = { r: P.r.slice(), root: P.root.slice() };
    } });
    if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { fail.push(`${a.clip} to ${b.clip} at ${p0}: a NaN`); return null; }
    const at = (n, b = REST[n]) => { const m = S[B[n]]; return [0, 1, 2].map((r) => m[r] * b[0] + m[4 + r] * b[1] + m[8 + r] * b[2] + m[12 + r] + (r === 2 ? z : 0)); };
    const low = Math.min(...SIDES.flatMap((s) => SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + s, [REST['toe' + s][0], sy, sz])[1])));
    // (the joint at the ball: it stays put from the foot lying flat until the toes leave)
    out.push({ f, L: at('toeL'), R: at('toeR'), low, hip: q.root[1], feet: own.feet, left: Math.max(...q.r.map((v, i) => Math.abs(v - own.r[i]))) });
    was = c.clip;
    if (c.v) { z += c.v / FPS; ph += c.v / FPS / actorStrideM(c.clip, 0, sk); }
  }
  return out;
}
// the furthest a foot slides over one stance after the change, metres (from flat on the floor until it's let go)
function slid(F) {
  let most = 0;
  for (const s of ['L', 'R']) {
    let from = null;
    for (const q of F) {
      if (q.f < 0 || !q.feet || !q.feet[s] || q[s][1] > 0.045) { from = null; continue; }
      from ||= q[s];
      most = Math.max(most, Math.hypot(q[s][0] - from[0], q[s][2] - from[2]));
    }
  }
  return most;
}
const W = { clip: 'walkMocap', v: 1.3 }, R = { clip: 'walkRunMocap', v: 3.4 }, J = { clip: 'walkRushedMocap', v: 1.9 }, I = { clip: 'idleMocap', v: 0 };
for (const [a, b] of [[W, R], [R, W], [W, J], [I, W], [I, R], [W, I], [R, I]]) {
  let worst = 0, bare = 0, jump = 0, left = 0, both = 0, end = 0, under = 0;
  for (let k = 0; k < 8; k++) {
    const F = play(a, b, k / 8, true), G = play(a, b, k / 8, false);
    if (!F || !G) break;
    worst = Math.max(worst, slid(F)); bare = Math.max(bare, slid(G));
    for (let i = 1; i < F.length; i++) jump = Math.max(jump, Math.abs(F[i].hip - F[i - 1].hip) - Math.abs(G[i].hip - G[i - 1].hip));
    left = Math.max(left, F[F.length - 1].left);
    under = Math.max(under, ...F.map((q) => -q.low));
    if (!b.v) {
      let run = 0;
      for (const q of F) { if (q.f > 6 && Math.min(q.L[1], q.R[1]) > 0.05) both = Math.max(both, ++run); else run = 0; }
      for (const s of ['L', 'R']) end = Math.max(end, Math.hypot(F[F.length - 1][s][0] - G[G.length - 1][s][0], F[F.length - 1][s][2] - G[G.length - 1][s][2]));
    }
  }
  const tag = `${a.clip} to ${b.clip}`;
  if (REPORT) console.log(tag.padEnd(36), JSON.stringify({ slidMm: Math.round(worst * 1000), withoutMm: Math.round(bare * 1000), jumpMm: +(jump * 1000).toFixed(1), left: +left.toFixed(4), underMm: Math.round(under * 1000), bothUpFrames: both, endMm: Math.round(end * 1000) }));
  if (worst > SLIDE) fail.push(`${tag}: a planted foot slides ${(worst * 1000).toFixed(0)} mm`);
  if (bare > 0.03 && worst > bare * SHARE) fail.push(`${tag}: a planted foot slides ${(worst * 1000).toFixed(0)} mm, against ${(bare * 1000).toFixed(0)} without the hold`);
  if (jump > JUMP) fail.push(`${tag}: the hips jump ${(jump * 1000).toFixed(0)} mm in a frame`);
  if (under > UNDER) fail.push(`${tag}: a foot goes ${(under * 1000).toFixed(0)} mm through the floor`);
  if (left > 0.02) fail.push(`${tag}: ${SETTLE} s on, the pose is still ${left.toFixed(3)} rad off the clip`);
  if (both > 5) fail.push(`${tag}: coming to a stop, both feet are off the floor for ${both} frames`);
  if (end > 0.01) fail.push(`${tag}: a foot stops ${(end * 1000).toFixed(0)} mm from its place`);
}
FOOT_LOCK.on = true;
if (fail.length) { console.error(`foot-lock: ${fail.length} problem(s)\n  ` + [...new Set(fail)].join('\n  ')); process.exit(1); }
