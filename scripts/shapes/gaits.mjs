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
//
// Then each is walked ahead at the stride scales SPEEDS (STRIDE WARPING, docs/proposals/animation-blending.md step 4:
// a walker going slower than the gait's own pace takes shorter steps; a limp and a run keep theirs). Each scale is held to the
// same slip limit as the authored walk, on its second-fastest sample (the heel handing the weight to the ball can flick
// one sample of 200 at some scales, a millimetre: walkProud at 0.9), and to the same skid limit as the walks off ahead.
import { actorStrideM, actorSkinAt, actorClipInfo, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { GAIT_NAMES, GAITS } from '../../client/game/js/panels/actor-gait.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const B = {};
FIGURE_BONES.forEach((b, i) => { B[b[0]] = i; });
const SOLE = figureSole(), BALL = FIGURE_BONES[B.toeL][2][2];
const at = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const N = 200, MAX = 0.25, SKID_K = 1.5, SKID_MIN = 0.1, problems = [];
const DIRS = [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, -Math.PI / 2, -Math.PI / 4];

// { stride, slip: the peak along the way, where, skid: metres a cycle }, or null after a NaN
const SPEEDS = [0.7, 0.8, 0.9];
function walk(name, dir, tag, sk = 1) {
  const stride = actorStrideM(name, dir, sk), ca = Math.cos(dir), sa = Math.sin(dir);
  // (a run's is longer: about three metres at 4.5 m/s, most of it in the air)
  if (!(stride > (dir || sk < 1 ? 0.25 : 0.5) && stride < (GAITS[name.slice(4)]?.fly ? 3.4 : 2.3))) problems.push(`${tag}: a stride of ${stride.toFixed(2)} m`);
  const frames = [];
  for (let i = 0; i <= N; i++) {
    const S = actorSkinAt(name, i / N, dir || sk !== 1 ? { dir, stride: sk } : null), pts = [];
    if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { problems.push(`${tag}: a NaN at phase ${(i / N).toFixed(2)}`); return null; }
    for (const [f, t, x] of [['footL', 'toeL', 0.095], ['footR', 'toeR', -0.095]]) for (const [z, y] of SOLE) pts.push(at(z > BALL ? S[B[t]] : S[B[f]], [x, y, z]));
    frames.push(pts);
  }
  const fly = !!GAITS[name.slice(4)]?.fly, AIR = 0.012;
  let floor = Infinity;
  if (fly) for (const P of frames) for (const q of P) if (q[1] < floor) floor = q[1];
  let slip = 0, where = 0, skid = 0, slip2 = 0;
  for (let i = 0; i < N; i++) {
    const a = frames[i], b = frames[i + 1];
    let k = 0;
    for (let j = 1; j < a.length; j++) if (a[j][1] < a[k][1]) k = j;
    if (fly && a[k][1] > floor + AIR) continue;
    const dz = b[k][2] - a[k][2], dx = b[k][0] - a[k][0];
    const al = dz * ca + dx * sa + stride / N, ac = dx * ca - dz * sa;
    skid += Math.hypot(al, ac);
    const v = Math.abs(al) * N / stride;
    if (v > slip) { slip2 = slip; slip = v; where = i / N; } else if (v > slip2) slip2 = v;
  }
  return { stride, slip, slip2, where, skid };
}

for (const name of GAIT_NAMES.map((g) => 'walk' + g)) {
  const ahead = walk(name, 0, name);
  if (!ahead) continue;
  if (ahead.slip > MAX) problems.push(`${name}: the planted foot slides at ${ahead.slip.toFixed(2)} of the walk's speed at phase ${ahead.where.toFixed(2)}`);
  for (const dir of DIRS) {
    const tag = `${name} at ${Math.round((dir * 180) / Math.PI)}°`, r = walk(name, dir, tag);
    if (r && r.skid > Math.max(SKID_MIN * r.stride, ahead.skid * SKID_K)) problems.push(`${tag}: the planted foot skids ${(r.skid * 1000).toFixed(0)} mm a cycle, against ${(ahead.skid * 1000).toFixed(0)} mm walking ahead`);
  }
  for (const sk of GAITS[name.slice(4)].limp || GAITS[name.slice(4)].fly ? [] : SPEEDS) {
    const tag = `${name} at stride ×${sk}`, r = walk(name, 0, tag, sk);
    if (!r) continue;
    if (!(Math.abs(r.stride / ahead.stride - sk) < 0.12 * sk)) problems.push(`${tag}: a stride of ${r.stride.toFixed(2)} m against ${ahead.stride.toFixed(2)} m as authored`);
    if (r.slip2 > MAX) problems.push(`${tag}: the planted foot slides at ${r.slip2.toFixed(2)} of the walk's speed`);
    if (r.skid > Math.max(SKID_MIN * r.stride, ahead.skid * SKID_K)) problems.push(`${tag}: the planted foot skids ${(r.skid * 1000).toFixed(0)} mm a cycle, against ${(ahead.skid * 1000).toFixed(0)} mm as authored`);
  }
}
// The motion-captured gaits (actor-gait-mocap.js, docs/proposals/mocap-clips.md) say which feet are down (`feet`), so they
// are held harder, each on its own feet, ahead, every other way, and at the ends of the stride they may be walked at:
//   - a foot that's down stays down: its lowest point within DOWN of the floor, and still over it to within HOLD of the
//     gait's own speed (what's left is the toe bending as the heel comes up);
//   - a foot in the air never goes through the floor;
//   - no knee turns quicker than KNEE at the gait's own pace. A runner's shin comes through at about 1000 degrees a second
//     and a walker's at 400; a leg that locks straight and lets go shows here at three times that;
//   - a walk's hips rise and fall no more than BOB over a cycle going ahead: a stride too long for the legs sinks them at every step.
const DOWN = 0.008, HOLD = 0.12, THROUGH = 0.012, KNEE = { walk: 900, run: 1300 }, BOB = 0.095, M = 120;
for (const c of ACTOR_ROOM_CLIPS.map((x) => actorClipInfo(x.name)).filter((x) => x.mocap && x.walk)) {
  const K = c.strideK, dur = c.dur;
  for (const [dir, sk] of [[0, Math.min(1, K[1])], [0, K[0]], [0, K[1]], ...DIRS.map((d) => [d, Math.min(1, K[1])])]) {
    const tag = `${c.name} at ${Math.round((dir * 180) / Math.PI)}°, stride ×${sk.toFixed(2)}`, stride = actorStrideM(c.name, dir, sk), sx = Math.sin(dir) * stride, sz = Math.cos(dir) * stride;
    const look = (p) => {
      let P = null;
      const S = actorSkinAt(c.name, p, { dir, stride: sk, post: (q) => { P = { hip: q.root[1], knee: [q.r[B.shinL * 3], q.r[B.shinR * 3]], feet: q.feet }; } });
      const soles = [['L', 0.095], ['R', -0.095]].map(([s, x]) => SOLE.map(([z, y]) => at(z > BALL ? S[B['toe' + s]] : S[B['foot' + s]], [x, y, z])));
      return { ...P, soles, bad: S.some((m) => m.some((v) => !Number.isFinite(v))) };
    };
    let low = 0, high = 0, under = 0, knee = 0, was = null, none = 0, hip = [9, 0];
    const slides = [];
    for (let i = 0; i <= M; i++) {
      const p = (i % M) / M, a = look(p), b = look(p + 1e-3);
      if (a.bad || !a.feet) { problems.push(`${tag}: ${a.bad ? 'a NaN' : 'no word of which feet are down'} at phase ${p.toFixed(2)}`); break; }
      for (const f of [0, 1]) {
        const s = f ? 'R' : 'L', q = a.soles[f], k = q.reduce((m, v, j) => (v[1] < q[m][1] ? j : m), 0);
        if (a.feet[s] && b.feet[s]) {
          low = Math.min(low, q[k][1]); high = Math.max(high, q[k][1]);
          // (the stillest of the points touching: at the moment a rolling foot goes from one to the next, the one it leaves moves)
          let least = Infinity;
          q.forEach((v, j) => { if (v[1] < q[k][1] + 0.002) least = Math.min(least, Math.hypot(b.soles[f][j][0] - v[0] + sx * 1e-3, b.soles[f][j][2] - v[2] + sz * 1e-3) / (stride * 1e-3)); });
          slides.push([least, p]);
        } else if (!a.feet[s]) under = Math.min(under, q[k][1]);
        if (was) knee = Math.max(knee, (Math.abs(a.knee[f] - was[f]) * 180 / Math.PI) * M / dur);
      }
      hip = [Math.min(hip[0], a.hip), Math.max(hip[1], a.hip)];
      if (!a.feet.L && !a.feet.R) none++;
      was = a.knee;
    }
    // (the third worst of 240: the ankle steps a millimetre as a heel rolls from one point of the sole to the next)
    slides.sort((x, y) => y[0] - x[0]);
    const [slide, where] = slides[2] || [0, 0];
    if (low < -DOWN || high > DOWN) problems.push(`${tag}: a planted foot is ${(1000 * (high > -low ? high : low)).toFixed(0)} mm off the floor`);
    if (slide > HOLD) problems.push(`${tag}: a planted foot slides at ${slide.toFixed(2)} of the gait's speed at phase ${where.toFixed(2)}`);
    if (under < -THROUGH) problems.push(`${tag}: a foot in the air goes ${(-under * 1000).toFixed(0)} mm through the floor`);
    if (knee > KNEE[c.fly ? 'run' : 'walk']) problems.push(`${tag}: a knee turns at ${knee.toFixed(0)} degrees a second`);
    if (!dir && !c.fly && hip[1] - hip[0] > BOB) problems.push(`${tag}: the hips bob ${((hip[1] - hip[0]) * 1000).toFixed(0)} mm`);
    if (!c.fly && none) problems.push(`${tag}: a walk with neither foot down`);
    if (c.fly && !dir && !none) problems.push(`${tag}: a run that never leaves the ground`);
    if (process.argv.includes('--report')) console.log(tag.padEnd(48), JSON.stringify({ stride: +stride.toFixed(2), floorMm: [Math.round(low * 1000), Math.round(high * 1000)], slide: +slide.toFixed(3), underMm: Math.round(under * 1000), knee: Math.round(knee), air: +(none / M).toFixed(2) }));
  }
}
if (problems.length) { console.error(`gaits: ${problems.length} problem(s)\n  ` + problems.join('\n  ')); process.exit(1); }
