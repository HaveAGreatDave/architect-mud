// ROOM's gaits (client/game/js/panels/actor-gait.js): every one poses without a NaN, walks a stride a
// person could, and keeps its planted foot planted. Slip is the lowest sole point's speed along the walk
// against the walk's own speed, as solveRoot pins it; the street's `walk` is about 0.07, and the gate
// fails a gait over 0.25. After changing a gait's numbers, run this.
//
// Each is then walked backwards, sideways both ways and on the diagonals (actor-gait.js gaitDir). There the
// measure is the skid: how far the planted foot travels over the ground in a cycle, along the way they go and
// across it together. A flat foot rocking onto its ball gives one sample a big speed and moves it a millimetre,
// so the peak says little off ahead; the skid is held to half as much again as the gait's own walk ahead (which
// passes above), or a tenth of the stride, whichever is more. (The swagger's own walk ahead skids 15% of its stride.)
// A run (a gait with `fly`) has both feet off the ground between steps, and those moments aren't measured: nothing's
// planted to slide.
import { actorStrideM, actorSkinAt } from '../../client/game/js/panels/actor3d.js';
import { GAIT_NAMES, GAITS } from '../../client/game/js/panels/actor-gait.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const B = {};
FIGURE_BONES.forEach((b, i) => { B[b[0]] = i; });
const SOLE = figureSole(), BALL = FIGURE_BONES[B.toeL][2][2];
const at = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const N = 200, MAX = 0.25, SKID_K = 1.5, SKID_MIN = 0.1, problems = [];
const DIRS = [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, -Math.PI / 2, -Math.PI / 4];

// { stride, slip: the peak along the way, where, skid: metres a cycle }, or null after a NaN
function walk(name, dir, tag) {
  const stride = actorStrideM(name, dir), ca = Math.cos(dir), sa = Math.sin(dir);
  if (!(stride > (dir ? 0.25 : 0.5) && stride < 1.9)) problems.push(`${tag}: a stride of ${stride.toFixed(2)} m`);
  const frames = [];
  for (let i = 0; i <= N; i++) {
    const S = actorSkinAt(name, i / N, dir ? { dir } : null), pts = [];
    if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { problems.push(`${tag}: a NaN at phase ${(i / N).toFixed(2)}`); return null; }
    for (const [f, t, x] of [['footL', 'toeL', 0.095], ['footR', 'toeR', -0.095]]) for (const [z, y] of SOLE) pts.push(at(z > BALL ? S[B[t]] : S[B[f]], [x, y, z]));
    frames.push(pts);
  }
  const fly = !!GAITS[name.slice(4)]?.fly, AIR = 0.012;
  let floor = Infinity;
  if (fly) for (const P of frames) for (const q of P) if (q[1] < floor) floor = q[1];
  let slip = 0, where = 0, skid = 0;
  for (let i = 0; i < N; i++) {
    const a = frames[i], b = frames[i + 1];
    let k = 0;
    for (let j = 1; j < a.length; j++) if (a[j][1] < a[k][1]) k = j;
    if (fly && a[k][1] > floor + AIR) continue;
    const dz = b[k][2] - a[k][2], dx = b[k][0] - a[k][0];
    const al = dz * ca + dx * sa + stride / N, ac = dx * ca - dz * sa;
    skid += Math.hypot(al, ac);
    const v = Math.abs(al) * N / stride;
    if (v > slip) { slip = v; where = i / N; }
  }
  return { stride, slip, where, skid };
}

for (const name of GAIT_NAMES.map((g) => 'walk' + g)) {
  const ahead = walk(name, 0, name);
  if (!ahead) continue;
  if (ahead.slip > MAX) problems.push(`${name}: the planted foot slides at ${ahead.slip.toFixed(2)} of the walk's speed at phase ${ahead.where.toFixed(2)}`);
  for (const dir of DIRS) {
    const tag = `${name} at ${Math.round((dir * 180) / Math.PI)}°`, r = walk(name, dir, tag);
    if (r && r.skid > Math.max(SKID_MIN * r.stride, ahead.skid * SKID_K)) problems.push(`${tag}: the planted foot skids ${(r.skid * 1000).toFixed(0)} mm a cycle, against ${(ahead.skid * 1000).toFixed(0)} mm walking ahead`);
  }
}
if (problems.length) { console.error(`gaits: ${problems.length} problem(s)\n  ` + problems.join('\n  ')); process.exit(1); }
