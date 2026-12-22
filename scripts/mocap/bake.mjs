// MOTION CAPTURE TO CLIPS: BVH files retargeted onto the figure's skeleton (figure.js FIGURE_BONES) and baked into
// client/game/js/panels/mocap-clips.js as compact keyframes, which actor-mocap.js samples by phase.
// docs/proposals/mocap-clips.md has the pipeline and the reasons.
//
//   node scripts/mocap/bake.mjs            # bake every clip in CLIPS from tools/mocap/in/
//   node scripts/mocap/bake.mjs --report   # and print what each clip measured
//
// The source files are never committed (tools/mocap/in/ is git-ignored); the bake is. Each clip below names its file,
// its source and its licence, and the baked file carries the credit.
//
// Retargeting. A source joint's world rotation becomes the target bone's world rotation, with one fixed correction for
// the arms: 100STYLE's rest pose is a T-pose and the figure's is arms down, so an upper arm, a forearm and a hand
// take the source's turn times a quarter turn about z (A_ARM). Every other bone has the same rest direction in both
// skeletons, so it takes the source's turn as it is. A local turn is the parent's world turn undone, read back as the
// figure's Euler angles (local R = Rz·Rx·Ry, as actor3d.js fk builds it). Joints the figure doesn't have (Chest,
// Chest3, the collars) fold into the ones it does, because only world turns are copied. Lengths are scaled by the
// hip-to-ankle chain: 0.87 m on the figure, 86.8 cm in 100STYLE.
//
// A walk is one cycle, two steps, picked where the walker goes straightest, turned so they go along +z, the forward
// travel taken out (actor3d.js solveRoot puts it back as the surge, so the planted foot stays planted) and the last
// frame bent onto the first so it loops. An idle is a long stretch of standing, looped with a crossfade, and only the
// pelvis and the body above it are kept: the legs are planted at runtime (actor-plant.js plant) on footholds measured
// here, with the weight, the sway and the sink read off the hips frame by frame.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBvh, poseBvh, mul3, tr3, app3, ry3, rz3 } from './bvh.mjs';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IN = path.join(ROOT, 'tools/mocap/in');
const OUT = path.join(ROOT, 'client/game/js/panels/mocap-clips.js');
const REPORT = process.argv.includes('--report');

const CREDIT = '100STYLE, Ian Mason, CC BY 4.0 (https://www.ianxmason.com/100style/)';
// `file`, `kind` (walk | idle), and for an idle the stretch in seconds it loops, from `at` for `dur`, with a crossfade of
// `fade` seconds into it from the frames just before `at`. An idle is ten seconds because gl/room-people.js gives each
// idle slot ten seconds and plays a clip that long once from its start (a longer one would be played faster to fit).
// `fps` is what an idle is kept at; a walk keeps N_WALK frames. The file's idle stands still from 7.3 s to 27.2 s, between
// the T-poses that start and end it.
const CLIPS = [
  { name: 'walkMocap', file: 'Neutral_FW.bvh', kind: 'walk', src: CREDIT },
  { name: 'idleMocap', file: 'Neutral_ID.bvh', kind: 'idle', at: 9.0, dur: 10, fade: 1.5, fps: 15, src: CREDIT },
  { name: 'idleMocapB', file: 'Neutral_ID.bvh', kind: 'idle', at: 17.0, dur: 10, fade: 1.5, fps: 15, src: CREDIT },
];
const N_WALK = 64;

// ── The figure's skeleton ──────────────────────────────────────────────────────────────────────────
const B = {};
FIGURE_BONES.forEach((b, i) => { B[b[0]] = i; });
const NB = FIGURE_BONES.length;
const REST = [];
FIGURE_BONES.forEach(([, p, o], i) => { REST[i] = p < 0 ? o.slice() : [REST[p][0] + o[0], REST[p][1] + o[1], REST[p][2] + o[2]]; });
const len = (b) => Math.hypot(...FIGURE_BONES[B[b]][2]);
const TGT_LEG = -FIGURE_BONES[B.thighL][2][1] + len('shinL') + len('footL');   // pelvis to ankle, straight down

// Which source joint each figure bone takes its world turn from (100STYLE's Xsens skeleton)
const MAP = {
  pelvis: 'Hips', spine: 'Chest2', chest: 'Chest4', neck: 'Neck', head: 'Head',
  uarmL: 'LeftShoulder', farmL: 'LeftElbow', handL: 'LeftWrist', uarmR: 'RightShoulder', farmR: 'RightElbow', handR: 'RightWrist',
  thighL: 'LeftHip', shinL: 'LeftKnee', footL: 'LeftAnkle', toeL: 'LeftToe',
  thighR: 'RightHip', shinR: 'RightKnee', footR: 'RightAnkle', toeR: 'RightToe',
};
// T-pose to arms down: the left arm's rest points along +x in the source and -y on the figure, Rz(+90°) takes one to
// the other; the right is the mirror
const A_ARM = { L: rz3(Math.PI / 2), R: rz3(-Math.PI / 2) };
const ARM_OF = { uarmL: 'L', farmL: 'L', handL: 'L', uarmR: 'R', farmR: 'R', handR: 'R' };
// CALIBRATION. The capture's zero for the pelvis and the head isn't the figure's: standing at ease in Neutral_ID the
// captured head looks about 20° down and the pelvis is tipped about 7° back of the figure's own idle, and the walk
// carries the same. So each is turned about its own x by one fixed angle, measured on the neutral idle, that brings
// its average there to the figure's (TO, degrees down: actor3d.js idle stands with the pelvis 1° forward and the head
// 2° down). The motion on top is kept as captured. The neck takes NECK_SHARE of the head's, so a level head doesn't
// sit on a neck bent forward. Set by calibrate() below, before any clip.
const CAL_FROM = { file: 'Neutral_ID.bvh', at: 7.5, to: 27 };
const TO = { pelvis: 1, head: 2 }, NECK_SHARE = 0.4;
let CAL = {};
const down = (R) => Math.asin(Math.max(-1, Math.min(1, -R[5])));   // how far a turn's +z points below level (row-major: R[5] is y of z)
function calibrate(bvh) {
  const fps = Math.round(1 / bvh.dt), f0 = Math.round(CAL_FROM.at * fps), f1 = Math.round(CAL_FROM.to * fps), mean = { pelvis: 0, head: 0 };
  for (let f = f0; f < f1; f++) { const S = poseBvh(bvh, f); for (const b of Object.keys(mean)) mean[b] += down(S.R[bvh.byName[MAP[b]]]) / (f1 - f0); }
  const phi = Object.fromEntries(Object.keys(mean).map((b) => [b, (TO[b] * Math.PI) / 180 - mean[b]]));
  CAL = { pelvis: rx3(phi.pelvis), head: rx3(phi.head), neck: rx3(NECK_SHARE * phi.head) };
  return Object.fromEntries(Object.entries(mean).map(([b, m]) => [b, { measured: +((m * 180) / Math.PI).toFixed(1), turned: +((phi[b] * 180) / Math.PI).toFixed(1) }]));
}

// local R = Rz(z)·Rx(x)·Ry(y), row-major, read back to [x, y, z] (actor-plant.js `euler`)
const euler = (R) => [Math.asin(Math.max(-1, Math.min(1, R[7]))), Math.atan2(-R[6], R[8]), Math.atan2(-R[1], R[4])];
const rx3 = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const local = (x, y, z) => mul3(rz3(z), mul3(rx3(x), ry3(y)));

// The figure posed (r: 3 angles a bone, root: 3), as actor3d.js fk: world turns and joint positions
function fkT(r, root) {
  const R = [], p = [];
  for (let i = 0; i < NB; i++) {
    const [, par, o] = FIGURE_BONES[i], L = local(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]);
    if (par < 0) { R[i] = L; p[i] = [o[0] + root[0], o[1] + root[1], o[2] + root[2]]; }
    else { const q = app3(R[par], o); R[i] = mul3(R[par], L); p[i] = [p[par][0] + q[0], p[par][1] + q[1], p[par][2] + q[2]]; }
  }
  return { R, p };
}
// the sole's points in bind space, each on its foot or toe bone (as actor3d.js rootOf has them)
const BALL = FIGURE_BONES[B.toeL][2];
const SOLE = figureSole().map(([z, y]) => [0, y - REST[B.footL][1], z]);
function soleLow(F) {
  let lo = Infinity;
  for (const s of ['L', 'R']) for (const [x, y, z] of SOLE) {
    const toe = z > BALL[2], b = B[(toe ? 'toe' : 'foot') + s], q = toe ? [x - BALL[0], y - BALL[1], z - BALL[2]] : [x, y, z];
    const v = app3(F.R[b], q);
    lo = Math.min(lo, v[1] + F.p[b][1]);
  }
  return lo;
}

// ── Retargeting ────────────────────────────────────────────────────────────────────────────────────
// Frame f of `bvh`, the world turned by `yaw` about y and moved by `-at` (the source's own units): the figure's
// angles and root, metres
function retarget(bvh, f, yaw, at, k) {
  const S = poseBvh(bvh, f), Y = ry3(-yaw), W = [];
  for (const [bone, src] of Object.entries(MAP)) {
    let G = mul3(Y, S.R[bvh.byName[src]]);
    if (ARM_OF[bone]) G = mul3(G, A_ARM[ARM_OF[bone]]);
    if (CAL[bone]) G = mul3(G, CAL[bone]);
    W[B[bone]] = G;
  }
  const r = new Float64Array(NB * 3);
  for (let i = 0; i < NB; i++) {
    const par = FIGURE_BONES[i][1], L = par < 0 ? W[i] : mul3(tr3(W[par]), W[i]);
    const e = euler(L);
    r[i * 3] = e[0]; r[i * 3 + 1] = e[1]; r[i * 3 + 2] = e[2];
  }
  const h = S.p[bvh.byName.Hips], d = app3(Y, [h[0] - at[0], h[1] - at[1], h[2] - at[2]]);
  return { r, root: [d[0] * k, d[1] * k - REST[B.pelvis][1], d[2] * k] };
}
// keep each angle within half a turn of the frame before, so frames mix and interpolate the short way
function unwrap(frames) {
  for (let f = 1; f < frames.length; f++) {
    const a = frames[f - 1].r, b = frames[f].r;
    for (let j = 0; j < b.length; j++) b[j] -= 2 * Math.PI * Math.round((b[j] - a[j]) / (2 * Math.PI));
  }
}
function srcLeg(bvh) {
  const j = bvh.joints, n = bvh.byName;
  return -j[n.LeftHip].offset[1] - j[n.LeftKnee].offset[1] - j[n.LeftAnkle].offset[1];
}

// ── A walk: one cycle where the walker goes straightest ──────────────────────────────────────────────
function bakeWalk(c, bvh) {
  const k = TGT_LEG / srcLeg(bvh), n = bvh.frames.length, fps = Math.round(1 / bvh.dt);
  const P = Array.from({ length: n }, (_, f) => poseBvh(bvh, f));
  const hip = P.map((q) => q.p[bvh.byName.Hips]), ankR = P.map((q) => q.p[bvh.byName.RightAnkle]);
  // the right heel strikes: the ankle's speed over the floor dropping under a third of a metre a second, low down
  const sp = (f) => (f > 0 ? Math.hypot(ankR[f][0] - ankR[f - 1][0], ankR[f][2] - ankR[f - 1][2]) * k * fps : 1);
  const strikes = [];
  for (let f = 2; f < n; f++) if (sp(f) < 0.3 && sp(f - 1) >= 0.3 && sp(f - 2) >= 0.3) strikes.push(f);
  // heading of travel through a window of frames
  const head = (a, b) => Math.atan2(hip[b][0] - hip[a][0], hip[b][2] - hip[a][2]);
  const wrap = (x) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
  let best = null;
  const cands = [];
  for (let i = 0; i + 1 < strikes.length; i++) {
    const a = strikes[i], b = strikes[i + 1], L = b - a;
    if (L < 0.8 * fps || L > 1.6 * fps || a < fps || b + fps >= n) continue;
    const speed = Math.hypot(hip[b][0] - hip[a][0], hip[b][2] - hip[a][2]) * k / (L / fps);
    if (speed < 0.6) continue;
    // how much the heading turns through the cycle and the second either side of it, and how unevenly it goes
    const turn = Math.abs(wrap(head(a, a + (L >> 1)) - head(a + (L >> 1), b))) + Math.abs(wrap(head(a - fps, a) - head(b, b + fps)));
    const before = Math.hypot(hip[a][0] - hip[a - fps][0], hip[a][2] - hip[a - fps][2]) * k, after = Math.hypot(hip[b + fps][0] - hip[b][0], hip[b + fps][2] - hip[b][2]) * k;
    const even = Math.abs(before - after) + Math.abs(before - speed) + Math.abs(after - speed);
    const score = turn + even;
    cands.push({ t: +(a / fps).toFixed(2), s: +(L / fps).toFixed(2), speed: +speed.toFixed(2), turn: +((turn * 180) / Math.PI).toFixed(1), score: +score.toFixed(3) });
    if (!best || score < best.score) best = { a, b, L, score, speed, turn };
  }
  if (REPORT) console.log(`${c.name}: ${cands.length} cycles; the straightest:`, cands.sort((x, y) => x.score - y.score).slice(0, 6));
  if (!best) throw new Error(`${c.name}: no straight cycle found`);
  const { a, b, L } = best, yaw = head(a, b);
  // the cycle, frame a to frame b inclusive, retargeted and unwrapped; then the travel taken out
  const raw = [];
  for (let f = a; f <= b; f++) raw.push(retarget(bvh, f, yaw, hip[a], k));
  unwrap(raw);
  const end = raw[L].root, v = [end[0] / L, 0, end[2] / L];
  raw.forEach((q, i) => { q.root[0] -= v[0] * i; q.root[2] -= v[2] * i; });
  // bent to loop: what the last frame misses the first by, taken off a share at a time
  const miss = { r: raw[L].r.map((x, j) => x - raw[0].r[j]), root: raw[L].root.map((x, j) => x - raw[0].root[j]) };
  raw.forEach((q, i) => { const u = i / L; for (let j = 0; j < q.r.length; j++) q.r[j] -= miss.r[j] * u; for (let j = 0; j < 3; j++) q.root[j] -= miss.root[j] * u; });
  // N_WALK frames round the cycle, linearly between the source's
  const out = [];
  for (let i = 0; i < N_WALK; i++) {
    const x = (i / N_WALK) * L, i0 = Math.floor(x), u = x - i0, A = raw[i0], Bq = raw[Math.min(L, i0 + 1)];
    out.push({ r: A.r.map((v0, j) => v0 + (Bq.r[j] - v0) * u), root: A.root.map((v0, j) => v0 + (Bq.root[j] - v0) * u) });
  }
  // stood on the floor: the lowest sole point through the cycle at y 0; then each foot held on its line while it's down,
  // and stood again (the legs moved)
  const floor = () => { const lo = Math.min(...out.map((q) => soleLow(fkT(q.r, q.root)))); out.forEach((q) => { q.root[1] -= lo; }); };
  floor();
  const locked = lockFeet(out);
  floor();
  const info = { locked, from: (a / fps).toFixed(2), to: (b / fps).toFixed(2), speed: +best.speed.toFixed(3), turnDeg: +((best.turn * 180) / Math.PI).toFixed(1), loopMissDeg: +((Math.max(...miss.r.map(Math.abs)) * 180) / Math.PI).toFixed(1), seconds: +(L / fps).toFixed(3) };
  return { name: c.name, kind: 'walk', dur: L / fps, bones: FIGURE_BONES.map((x) => x[0]), frames: out, info };
}

// ── Feet held on their lines ─────────────────────────────────────────────────────────────────────────
// Closing the loop bends a little of every joint over the cycle, and a captured foot is never perfectly still, so a
// planted foot crept sideways (68 mm a cycle on walkMocap). Along the walk solveRoot's surge pins it whatever it does,
// so only sideways matters. While a foot is down (its lowest sole point within LOCK_UP of the lowest it gets), the point
// that was lowest a frame before is kept where it was across the walk, heel, then ball, then toe; through the swing the
// foot is eased back onto its own path by the next landing. The foot is moved by solving the leg to its ankle, moved
// across, by two-bone IK that keeps the knee's own plane, and keeps its captured turn in the world, so the roll from
// heel to toe stays.
const LOCK_UP = 0.012;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// the least turn taking direction u onto v (Rodrigues), row-major
function turnOnto(u, v) {
  u = nrm(u); v = nrm(v);
  const ax = crs(u, v), s = Math.hypot(...ax), c = dot(u, v);
  if (s < 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = ax.map((q) => q / s), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}
function footLow(F, s) {
  let lo = Infinity;
  for (const [x, y, z] of SOLE) {
    const toe = z > BALL[2], b = B[(toe ? 'toe' : 'foot') + s], q = toe ? [x - BALL[0], y - BALL[1], z - BALL[2]] : [x, y, z];
    lo = Math.min(lo, app3(F.R[b], q)[1] + F.p[b][1]);
  }
  return lo;
}
function setLocal(q, bone, L) {
  const i = B[bone] * 3, e = euler(L);
  for (let a = 0; a < 3; a++) q.r[i + a] = e[a] - 2 * Math.PI * Math.round((e[a] - q.r[i + a]) / (2 * Math.PI));
}
function legTo(q, F, s, T) {
  const th = B['thigh' + s], sh = B['shin' + s], ft = B['foot' + s];
  const H = F.p[th], K = F.p[sh], A = F.p[ft], a = Math.hypot(...sub(K, H)), b = Math.hypot(...sub(A, K));
  let d = Math.hypot(...sub(T, H));
  d = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, d));
  const e = nrm(sub(T, H)), pole0 = sub(K, H), pole = nrm(sub(pole0, e.map((v) => v * dot(e, pole0))));
  const ca = (a * a + d * d - b * b) / (2 * a * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const K2 = [0, 1, 2].map((j) => H[j] + e[j] * a * ca + pole[j] * a * sa);
  const R1 = turnOnto(sub(K, H), sub(K2, H)), Gth = mul3(R1, F.R[th]), Gsh0 = mul3(R1, F.R[sh]);
  const Gsh = mul3(turnOnto(app3(R1, sub(A, K)), sub(T, K2)), Gsh0);
  setLocal(q, 'thigh' + s, mul3(tr3(F.R[FIGURE_BONES[th][1]]), Gth));
  setLocal(q, 'shin' + s, mul3(tr3(Gth), Gsh));
  setLocal(q, 'foot' + s, mul3(tr3(Gsh), F.R[ft]));
}
function lockFeet(frames) {
  const n = frames.length, F = frames.map((q) => fkT(q.r, q.root)), report = {};
  // the sole points of foot s in frame i, world x and y, and which is lowest
  const soleXY = (f, s) => SOLE.map(([x, y, z]) => {
    const toe = z > BALL[2], b = B[(toe ? 'toe' : 'foot') + s], q = toe ? [x - BALL[0], y - BALL[1], z - BALL[2]] : [x, y, z], v = app3(f.R[b], q);
    return [v[0] + f.p[b][0], v[1] + f.p[b][1]];
  });
  for (const s of ['L', 'R']) {
    const P = F.map((f) => soleXY(f, s)), lowK = P.map((pts) => pts.reduce((k, p, j) => (p[1] < pts[k][1] ? j : k), 0));
    const low = P.map((pts, i) => pts[lowK[i]][1]), floorS = Math.min(...low), on = low.map((y) => y < floorS + LOCK_UP);
    const start = on.findIndex((v, i) => v && !on[(i + n - 1) % n]);
    if (start < 0) continue;
    // each run of frames down, round the loop from the first that starts one
    const runs = [];
    for (let k = 0, run = null; k < n; k++) {
      const i = (start + k) % n;
      if (on[i]) (run ||= (runs.push([]), runs[runs.length - 1])).push(i);
      else run = null;
    }
    report[s] = runs.map((r) => r.length);
    // down, the point that was lowest a frame ago stays where it was: the foot moved across by what it would have moved
    const shift = new Float64Array(n);
    for (const run of runs) for (let j = 1; j < run.length; j++) {
      const i = run[j], h = run[j - 1], k = lowK[h];
      shift[i] = shift[h] + P[h][k][0] - P[i][k][0];
    }
    // in the air, what's built up goes back to nothing by the next landing
    runs.forEach((run, r) => {
      const e = run[run.length - 1], next = runs[(r + 1) % runs.length][0], gap = (next - e + n) % n;
      for (let g = 1; g < gap; g++) { const u = g / gap, w = 1 - u * u * (3 - 2 * u); shift[(e + g) % n] = shift[e] * w; }
    });
    for (let i = 0; i < n; i++) if (Math.abs(shift[i]) > 1e-6) { const A = F[i].p[B['foot' + s]]; legTo(frames[i], F[i], s, [A[0] + shift[i], A[1], A[2]]); }
    report[s + 'mm'] = +(Math.max(...shift.map(Math.abs)) * 1000).toFixed(1);
  }
  return report;
}

// ── An idle: standing, looped, with the legs left to plant ───────────────────────────────────────────
const UPPER = ['pelvis', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
function bakeIdle(c, bvh) {
  const k = TGT_LEG / srcLeg(bvh), fps = Math.round(1 / bvh.dt), n = bvh.frames.length;
  const M = Math.round(c.fade * fps), f0 = Math.round(c.at * fps) - M, f1 = Math.min(n - 1, Math.round((c.at + c.dur) * fps) - 1);
  // which way they face: the pelvis's forward, averaged over the stretch
  let fx = 0, fz = 0;
  for (let f = f0; f <= f1; f++) { const R = poseBvh(bvh, f).R[bvh.byName.Hips]; fx += R[2]; fz += R[8]; }
  const yaw = Math.atan2(fx, fz);
  // the origin: between the ankles, averaged
  let o = [0, 0, 0];
  for (let f = f0; f <= f1; f++) { const S = poseBvh(bvh, f), l = S.p[bvh.byName.LeftAnkle], r = S.p[bvh.byName.RightAnkle]; for (let j = 0; j < 3; j++) o[j] += (l[j] + r[j]) / 2; }
  o = o.map((x) => x / (f1 - f0 + 1));
  o[1] = 0;
  const raw = [];
  for (let f = f0; f <= f1; f++) raw.push(retarget(bvh, f, yaw, o, k));
  unwrap(raw);
  // the feet: each ankle where it stands on average, and which way it points, in the figure's frame
  const Y = ry3(-yaw), feet = {};
  for (const [s, ank] of [['L', 'LeftAnkle'], ['R', 'RightAnkle']]) {
    let x = 0, z = 0, hx = 0, hz = 0, spread = 0;
    const pts = [];
    for (let f = f0; f <= f1; f++) {
      const S = poseBvh(bvh, f), p = app3(Y, S.p[bvh.byName[ank]].map((v, j) => v - o[j])), fw = app3(Y, app3(S.R[bvh.byName[ank]], [0, 0, 1]));
      pts.push(p); x += p[0]; z += p[2]; hx += fw[0]; hz += fw[2];
    }
    x /= pts.length; z /= pts.length;
    for (const p of pts) spread = Math.max(spread, Math.hypot(p[0] - x, p[2] - z));
    const h = Math.atan2(hx, hz), sg = s === 'L' ? 1 : -1;
    feet[s] = { x: +(x * k).toFixed(4), z: +(z * k).toFixed(4), turn: +((sg * h * 180) / Math.PI).toFixed(1), spread: spread * k };
  }
  // looped: the last M frames eased onto the M before the loop's start, which then begins M frames in
  const loop = raw.slice(M), L = loop.length;
  for (let i = 0; i < M; i++) {
    const w = (i + 1) / (M + 1), sm = w * w * (3 - 2 * w), q = loop[L - M + i], t = raw[i];
    for (let j = 0; j < q.r.length; j++) q.r[j] += (t.r[j] - q.r[j]) * sm;
    for (let j = 0; j < 3; j++) q.root[j] += (t.root[j] - q.root[j]) * sm;
  }
  // kept at c.fps; the hips' height is a sink under the highest they get, and the weight is where the hips are between
  // the feet (shift 1, the rest as dx/dz)
  const step = fps / c.fps, nOut = Math.round(L / step), top = Math.max(...loop.map((q) => q.root[1]));
  const mL = [feet.L.x, feet.L.z], mR = [feet.R.x, feet.R.z], ax = mL[0] - mR[0], az = mL[1] - mR[1], aa = ax * ax + az * az;
  const out = [];
  for (let i = 0; i < nOut; i++) {
    const x = i * step, i0 = Math.floor(x), u = x - i0, A = loop[i0], Bq = loop[(i0 + 1) % L];
    const r = A.r.map((v0, j) => v0 + (Bq.r[j] - v0) * u), root = A.root.map((v0, j) => v0 + (Bq.root[j] - v0) * u);
    const w = Math.max(0, Math.min(1, ((root[0] - mR[0]) * ax + (root[2] - mR[1]) * az) / aa));
    const px = mR[0] + ax * w, pz = mR[1] + az * w;
    out.push({ r: UPPER.flatMap((b) => [r[B[b] * 3], r[B[b] * 3 + 1], r[B[b] * 3 + 2]]), plant: [w, root[0] - px, root[2] - pz, top - root[1]] });
  }
  const info = { from: c.at, to: c.at + c.dur, seconds: +(L / fps).toFixed(2), feet, weight: [Math.min(...out.map((q) => q.plant[0])).toFixed(2), Math.max(...out.map((q) => q.plant[0])).toFixed(2)], sinkMm: (Math.max(...out.map((q) => q.plant[3])) * 1000).toFixed(1) };
  return { name: c.name, kind: 'idle', dur: L / fps, bones: UPPER, feet: { L: { x: feet.L.x, z: feet.L.z, turn: feet.L.turn }, R: { x: feet.R.x, z: feet.R.z, turn: feet.R.turn } }, frames: out, info };
}

// ── Written as int16s in base64: angles in 1/10000 rad, lengths in 1/10000 m ─────────────────────────
const Q = 10000;
function pack(values) {
  const a = new Int16Array(values.length);
  values.forEach((v, i) => {
    const q = Math.round(v * Q);
    if (q > 32767 || q < -32768) throw new Error(`value ${v} out of range`);
    a[i] = q;
  });
  return Buffer.from(a.buffer).toString('base64');
}

const baked = [], parsed = {};
{
  const file = path.join(IN, CAL_FROM.file);
  if (!fs.existsSync(file)) { console.error(`mocap bake: ${CAL_FROM.file} (the calibration) isn't in tools/mocap/in`); process.exit(1); }
  const cal = calibrate(parsed[CAL_FROM.file] = readBvh(fs.readFileSync(file, 'utf8')));
  if (REPORT) console.log('calibration (degrees down):', JSON.stringify(cal));
}
for (const c of CLIPS) {
  const file = path.join(IN, c.file);
  if (!fs.existsSync(file)) { console.error(`mocap bake: ${c.file} isn't in tools/mocap/in (see docs/proposals/mocap-clips.md for where it comes from)`); process.exit(1); }
  const bvh = parsed[c.file] ||= readBvh(fs.readFileSync(file, 'utf8'));
  const C = c.kind === 'walk' ? bakeWalk(c, bvh) : bakeIdle(c, bvh);
  if (REPORT) console.log(C.name, JSON.stringify(C.info));
  const width = C.kind === 'walk' ? NB * 3 + 3 : C.bones.length * 3 + 4;
  const vals = C.frames.flatMap((q) => (C.kind === 'walk' ? [...q.r, ...q.root] : [...q.r, ...q.plant]));
  baked.push({ name: C.name, kind: C.kind, src: `${c.file}, ${c.src}`, dur: +C.dur.toFixed(4), n: C.frames.length, width, bones: C.bones, ...(C.feet ? { feet: C.feet } : {}), data: pack(vals) });
}

const body = `// GENERATED by scripts/mocap/bake.mjs from motion capture. Don't edit: re-bake.
// docs/proposals/mocap-clips.md. Each clip: \`n\` frames of \`width\` int16s (base64, little-endian), angles in 1/10000 rad
// and lengths in 1/10000 m. A walk's frame is every bone's three angles (local Rz·Rx·Ry, FIGURE_BONES order) then the
// root; an idle's is the named bones' angles then the plant: weight on the left foot, dx, dz, sink.
//
// Motion data from the 100STYLE dataset by Ian Mason, licensed CC BY 4.0
// (https://www.ianxmason.com/100style/, https://creativecommons.org/licenses/by/4.0/). Retargeted and trimmed.
export const MOCAP_CLIPS = ${JSON.stringify(baked, null, 1)};
`;
fs.writeFileSync(OUT, body);
console.log(`mocap bake: ${baked.length} clip(s), ${(body.length / 1024).toFixed(1)} KB -> ${path.relative(ROOT, OUT)}`);
