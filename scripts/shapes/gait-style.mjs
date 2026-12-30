// HOW EACH PERSON WALKS (client/game/js/panels/actor-gait-style.js, and the legs the bake gives a walk ahead), held to:
//
//   - A PERSON'S LEGS. Through the middle of its stance a walk's knee is bent 5 to 20 degrees, and in the swing it folds to
//     60 or so (Winter 1991; the 100STYLE captures say the same). Until 2026-12-29 the bake put every foot where the figure's
//     shorter shoe couldn't follow and let the hips down after it, and the whole city walked on knees bent 20 to 25. A walk
//     that's meant to be low (Shuffle, the angry and the drunk) has more, and a limit of its own.
//   - WHATEVER THE STYLE, a foot that's down stays where it was put and on the floor, and the weight's over the feet.
//   - PEOPLE DIFFER, by more than you'd have to measure: over fifty ids the arms, the hips and the feet each have a spread.
//   - NO STEP IS THE LAST ONE, and none is far off it: the ankles' paths two strides apart are never the same, and a stride's length
//     wanders by one to five percent.
//   - The same id at the same distance is the same pose, always.
//
//   node scripts/shapes/gait-style.mjs [--report]
import { actorSkinAt, actorStrideM, actorPoseJoints } from '../../client/game/js/panels/actor3d.js';
import { styleOf, strideWander, PLAIN } from '../../client/game/js/panels/actor-gait-style.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const REPORT = process.argv.includes('--report'), fail = [], B = {}, DEG = Math.PI / 180;
FIGURE_BONES.forEach(([n], i) => { B[n] = i; });
const SOLE = figureSole(), BALL = FIGURE_BONES[B.toeL][2][2];
const at = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const die = (id) => (k) => { let h = Math.imul(id * 7919 + 13, 0x9E3779B1) ^ Math.imul(k, 0x85EBCA6B); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const who = (id) => ({ style: styleOf(die(id), { female: id % 2 === 1, weight: (id * 37 % 100) / 100, age: (id * 53 % 100) / 100 }), seed: id * 1009 });
const look = (clip, ph, style) => { let P = null; const S = actorSkinAt(clip, ph, { style, post: (q) => { P = { r: q.r.slice(), root: q.root.slice(), feet: q.feet }; } }); return { S, P, J: actorPoseJoints(P) }; };
const spread = (v) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };

// ── the legs ──
const KNEE = { walkMocap: [5, 19], walkProudMocap: [5, 22], walkStrollMocap: [5, 19], walkPoiseMocap: [5, 19], walkHeavysetMocap: [5, 22], walkDepressedMocap: [5, 22], walkStruttingMocap: [5, 24], walkRushedMocap: [5, 24], walkAngryMocap: [5, 24], walkElatedMocap: [5, 30] };
for (const [clip, [lo, hi]] of Object.entries(KNEE)) {
  const N = 60, knee = (p) => look(clip, p, null).P.r[B.shinR * 3] / DEG, mid = [], all = [];
  for (let i = 0; i < N; i++) { const p = i / N, k = knee(p); all.push(k); if (p > 0.18 && p < 0.38) mid.push(k); }
  const m = mid.reduce((a, b) => a + b, 0) / mid.length, top = Math.max(...all);
  if (REPORT) console.log(clip.padEnd(22), 'mid-stance knee', m.toFixed(1), ' swing', top.toFixed(0));
  if (!(m > lo && m < hi)) fail.push(`${clip}: the knee's bent ${m.toFixed(0)}° under the body (${lo} to ${hi})`);
  if (!(top > 50 && top < 80)) fail.push(`${clip}: the knee folds to ${top.toFixed(0)}° in the swing (50 to 80)`);
}

// ── planted, whoever it is ──
const stat = { arm: [], list: [], yaw: [], width: [] };
let worst = 0;
for (let id = 0; id < 50; id++) {
  const st = who(id), clip = ['walkMocap', 'walkMocap', 'walkRushedMocap', 'walkPoiseMocap', 'walkShuffleMocap', 'walkHeavysetMocap', 'walkStrollMocap'][id % 7], stride = actorStrideM(clip), M = 40, base = id * 3;
  const arm = [], list = [], yaw = [];
  for (let i = 0; i < M; i++) {
    const p = base + i / M, a = look(clip, p, st), b = look(clip, p + 1e-3, st);
    if (a.S.some((m) => m.some((v) => !Number.isFinite(v)))) { fail.push(`somebody ${id} in ${clip}: a NaN`); break; }
    arm.push(a.P.r[B.uarmL * 3]); list.push(a.P.r[B.pelvis * 3 + 2]); yaw.push(a.P.r[B.pelvis * 3 + 1]);
    for (const [s, x] of [['L', 0.095], ['R', -0.095]]) {
      const pts = (S) => SOLE.map(([z, y]) => at(z > BALL ? S[B['toe' + s]] : S[B['foot' + s]], [x, y, z])), q = pts(a.S), w = pts(b.S), low = Math.min(...q.map((v) => v[1]));
      if (a.P.feet[s] && b.P.feet[s]) {
        if (Math.abs(low) > 0.009) fail.push(`somebody ${id} in ${clip}: a planted foot ${(low * 1000).toFixed(0)} mm off the floor`);
        const slide = Math.min(...q.map((v, j) => (v[1] < low + 0.002 ? Math.hypot(w[j][0] - v[0], w[j][2] - v[2] + stride * 1e-3) / (stride * 1e-3) : 9)));
        worst = Math.max(worst, slide);
        if (slide > 0.2) fail.push(`somebody ${id} in ${clip}: a planted foot slides at ${slide.toFixed(2)} of their speed at ${(p % 1).toFixed(2)}`);
      } else if (low < -0.013) fail.push(`somebody ${id} in ${clip}: a foot in the air ${(low * -1000).toFixed(0)} mm through the floor`);
    }
  }
  const range = (v) => (Math.max(...v) - Math.min(...v)) / DEG;
  if (id % 7 < 2) { stat.arm.push(range(arm)); stat.list.push(range(list)); stat.yaw.push(range(yaw)); const J = look(clip, base + 0.2, st).J; stat.width.push(Math.abs(J[B.footR][0]) * 100); }
}
const S = Object.fromEntries(Object.entries(stat).map(([k, v]) => [k, spread(v)]));
if (REPORT) console.log('spread between people (sd):', Object.entries(stat).map(([k, v]) => `${k} ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} ± ${S[k].toFixed(1)}`).join(', '), '  worst slide', worst.toFixed(3));
for (const [k, least] of [['arm', 5], ['list', 0.9], ['yaw', 1.4], ['width', 0.7]]) if (!(S[k] > least)) fail.push(`people's ${k} hardly differs: a spread of ${S[k].toFixed(2)} (${least} at least)`);

// ── one step and the next ──
{
  const st = who(4), foot = (n) => look('walkMocap', n + 0.2, st).J[B.footR], a = foot(10), arms = [], x = [];
  for (let n = 10; n < 30; n++) { x.push(foot(n)[0]); arms.push(look('walkMocap', n + 0.5, st).P.r[B.uarmR * 3] / DEG); }
  if (!(spread(x) > 0.002 && spread(x) < 0.02)) fail.push(`the same foot lands ${(spread(x) * 1000).toFixed(1)} mm either side from stride to stride (2 to 20)`);
  if (!(spread(arms) > 0.3)) fail.push('the arms swing the same on every stride');
  const again = foot(10); if (a.some((v, i) => v !== again[i])) fail.push('the same stride twice is two poses');
  const len = Array.from({ length: 400 }, (_, i) => strideWander(i * 0.5)), cv = spread(len) * 100;
  if (REPORT) console.log(`feet land ±${(spread(x) * 1000).toFixed(1)} mm, stride length wanders ${cv.toFixed(1)}%`);
  if (!(cv > 0.6 && cv < 5)) fail.push(`the stride's length wanders by ${cv.toFixed(1)}% (a person's is 1 to 5)`);
}
// a plain style is the gait itself
{ const a = look('walkMocap', 0.3, null).P, b = look('walkMocap', 0.3, { style: { ...PLAIN, loose: 0 }, seed: 1 }).P; if (a.r.some((v, i) => Math.abs(v - b.r[i]) > 0.02)) fail.push('a style with nothing in it changes the gait'); }

if (fail.length) { const n = [...new Set(fail)]; console.log(`gait-style: ${n.length} problem(s)`); for (const f of n.slice(0, 30)) console.log('  ' + f); process.exit(1); }
console.log('gait-style: a person\'s legs, fifty walks and no two steps alike');
