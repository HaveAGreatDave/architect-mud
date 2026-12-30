// MOTION CAPTURE TO CLIPS: BVH files retargeted onto the figure's skeleton (figure.js FIGURE_BONES) and baked into
// client/game/js/panels/mocap-clips.js as compact keyframes, which actor-mocap.js samples by phase.
// docs/proposals/mocap-clips.md has the pipeline and the reasons.
//
//   node scripts/mocap/bake.mjs            # bake every clip in CLIPS from tools/mocap/in/
//   node scripts/mocap/bake.mjs --report   # and print what each clip measured
//   node scripts/mocap/bake.mjs --out f.js # written somewhere else, to look at before it replaces the game's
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
// A walk or a run is gait.mjs: several cycles averaged, the feet kept as footholds and paths. An idle is a long stretch of standing, looped with a crossfade, and only the
// pelvis and the body above it are kept: the legs are planted at runtime (actor-plant.js plant) on footholds measured
// here, with the weight, the sway and the sink read off the hips frame by frame.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBvh, poseBvh, mul3, tr3, app3, ry3, rz3 } from './bvh.mjs';
import { massOf, PUSH } from './balance.mjs';
import { bakeGait, mirrored, evenOut, withArms, UPPER, HARMONICS, N_STANCE, N_SWING } from './gait.mjs';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';
import { footPivot, MID } from '../../client/game/js/panels/actor-plant.js';
import { HARM, N_ST, N_SW, N_COEF, N_FOOT, gaitAnkle, swingToe } from '../../client/game/js/panels/actor-gait-mocap.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IN = path.join(ROOT, 'tools/mocap/in');
const OUT = process.argv.includes('--out') ? path.resolve(process.argv[process.argv.indexOf('--out') + 1]) : path.join(ROOT, 'client/game/js/panels/mocap-clips.js');
const REPORT = process.argv.includes('--report');

const CREDIT = '100STYLE, Ian Mason, CC BY 4.0 (https://www.ianxmason.com/100style/)';
// `file`, `kind` (gait | idle), and for an idle the stretch in seconds it loops, from `at` for `dur`, with a crossfade of
// `fade` seconds into it from the frames just before `at`. An idle is ten seconds because gl/room-people.js gives each
// idle slot ten seconds and plays a clip that long once from its start (a longer one would be played faster to fit).
// `fps` is what an idle is kept at. The file's idle stands still from 7.3 s to 27.2 s, between
// the T-poses that start and end it.
// A gait (gait.mjs): `way` is where it goes off the way it faces (0 ahead, π back, π/2 to their left), `fast` which of the
// file's cycles to take, 0 the slowest to 1 the fastest (0.5, its ordinary pace, when it doesn't say), `keep` how
// many of them are averaged (6). `toes`: walked up on the toes, so a foot that never lies flat isn't a sensor off its zero.
// `even` is how much of the difference between the two sides goes (0.85; a limp keeps its own).
// `lean`, `look` and `tilt`: how far the chest may lean, the head look down and the pelvis tip (gait.mjs posture; 5, 6 and 5
// degrees: people walk within a few degrees of upright, and a runner leans under 10). `arms`: another
// gait's arms on this one's legs, { of, swing, share } (gait.mjs withArms). The Rushed performer throws his arms open and
// shut (their elbows go from 27 to 105 degrees), which is a style and not how people run, so a run has the plain runner's.
const NEUTRAL_WAYS = (name, m) => [
  { name: name + 'Back', file: `Neutral_B${m}.bvh`, way: Math.PI }, { name: name + 'Left', file: `Neutral_S${m}.bvh`, way: Math.PI / 2, pair: name + 'Right' }, { name: name + 'Right', file: `Neutral_S${m}.bvh`, way: -Math.PI / 2, pair: name + 'Left' },
];
// `over` (1) and `late` (1): how much of the way the weight is brought back over the feet, and how much later the heel comes up
// for it (gait.mjs). All the way, a runner's back leg hardly gets behind them; at 0.8 the weight is 3 cm ahead, which is a run.
// `tall`: metres the hips are carried higher. The performers ran in a small room, low, their knees never straighter than 36
// degrees; somebody running down a street pushes off a leg that's nearly straight.
// (somebody low watches the ground, somebody sneaking is bent over, and a drunk can't hold their head up)
const HELD = {
  walkDepressedMocap: { lean: 13, look: 26 }, walkDrunkMocap: { lean: 8, look: 16 }, walkCrouchedMocap: { lean: 34, look: 10, tilt: 16 }, walkRunAngryMocap: { lean: 11, tilt: 8, tall: 0.03 }, walkRunElatedMocap: { lean: 7, tilt: 7, tall: 0.02 },
  walkJogMocap: { lean: 7, tilt: 7, tall: 0.025 }, walkAngryMocap: { lean: 9, look: 10, tilt: 6 }, walkHeavysetMocap: { lean: 6, arms: { of: 'walkMocap', swing: 1.1, share: 0.7 } }, walkLimpMocap: { lean: 7, tilt: 7 },
  walkRushedMocap: { arms: { of: 'walkMocap', swing: 2.6, share: 0.6 } },
  // (and somebody happy swings theirs, but not up to the shoulder)
  walkElatedMocap: { arms: { of: 'walkMocap', swing: 2.4, share: 0.5 } },
};
const CLIPS = [
  { name: 'walkMocap', file: 'Neutral_FW.bvh', kind: 'gait', late: 0.5, src: CREDIT },
  ...NEUTRAL_WAYS('walkMocap', 'W').map((c) => ({ ...c, kind: 'gait', part: true, src: CREDIT })),
  { name: 'walkRunMocap', file: 'Rushed_FR.bvh', kind: 'gait', fast: 0.9, lean: 6, tall: 0.055, over: 0.8, late: 1.2, arms: { of: 'walkJogMocap', swing: 3.6 }, src: CREDIT },
  ...NEUTRAL_WAYS('walkRunMocap', 'R').map((c) => ({ ...c, kind: 'gait', part: true, src: CREDIT })),
  ...[['walkJogMocap', 'Neutral_FR', 0.8], ['walkRunAngryMocap', 'Angry_FR', 0.9], ['walkRunElatedMocap', 'Elated_FR', 0.9],
    ['walkRushedMocap', 'Rushed_FW', 0.6], ['walkAngryMocap', 'Angry_FW'], ['walkElatedMocap', 'Elated_FW', 0.25], ['walkDepressedMocap', 'Depressed_FW'], ['walkDrunkMocap', 'Drunk_FW', 0.5, 0.4],
    ['walkHeavysetMocap', 'Heavyset_FW'], ['walkMarchMocap', 'March_FW'], ['walkProudMocap', 'Proud_FW'], ['walkStruttingMocap', 'Strutting_FW'],
    ['walkLimpMocap', 'LimpRight_FW', 0.5, 0], ['walkCrouchedMocap', 'Crouched_FW']].map(([name, file, fast, even]) => ({ name, even, file: file + '.bvh', kind: 'gait', fast, ...HELD[name], src: CREDIT })),
  { name: 'idleMocap', file: 'Neutral_ID.bvh', kind: 'idle', at: 9.0, dur: 10, fade: 1.5, fps: 15, src: CREDIT },
  { name: 'idleMocapB', file: 'Neutral_ID.bvh', kind: 'idle', at: 17.0, dur: 10, fade: 1.5, fps: 15, src: CREDIT },
];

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
// captured head looks about 20° down, the neck and the chest are pitched forward and the pelvis is tipped about 7° back
// of the figure's own idle, and the walk carries the same. So each is turned about its own x by one fixed angle, measured
// on the neutral idle, that brings its average there to the figure's (TO, degrees down: actor3d.js idle stands with the
// pelvis 1° forward and the head 2° down). The motion on top is kept as captured. (The neck used to take 40% of the
// head's turn, which left it 16° forward of upright in every clip, the chin stuck out ahead of the chest.) Set by
// calibrate() below, before any clip.
const CAL_FROM = { file: 'Neutral_ID.bvh', at: 7.5, to: 27 };
const TO = { pelvis: 1, chest: 1.5, neck: 4, head: 2 };
let CAL = {};
const down = (R) => Math.asin(Math.max(-1, Math.min(1, -R[5])));   // how far a turn's +z points below level (row-major: R[5] is y of z)
function calibrate(bvh) {
  const fps = Math.round(1 / bvh.dt), f0 = Math.round(CAL_FROM.at * fps), f1 = Math.round(CAL_FROM.to * fps), mean = Object.fromEntries(Object.keys(TO).map((b) => [b, 0]));
  for (let f = f0; f < f1; f++) { const S = poseBvh(bvh, f); for (const b of Object.keys(mean)) mean[b] += down(S.R[bvh.byName[MAP[b]]]) / (f1 - f0); }
  const phi = Object.fromEntries(Object.keys(mean).map((b) => [b, (TO[b] * Math.PI) / 180 - mean[b]]));
  CAL = Object.fromEntries(Object.entries(phi).map(([b, a]) => [b, rx3(a)]));
  return Object.fromEntries(Object.entries(mean).map(([b, m]) => [b, { measured: +((m * 180) / Math.PI).toFixed(1), turned: +((phi[b] * 180) / Math.PI).toFixed(1) }]));
}

// local R = Rz(z)·Rx(x)·Ry(y), row-major, read back to [x, y, z] (actor-plant.js `euler`)
const euler = (R) => [Math.asin(Math.max(-1, Math.min(1, R[7]))), Math.atan2(-R[6], R[8]), Math.atan2(-R[1], R[4])];
const rx3 = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };

// the sole's points about the ankle, heel to toe (figure.js figureSole)
const BALL = FIGURE_BONES[B.toeL][2];
const SOLE = figureSole().map(([z, y]) => [0, y - REST[B.footL][1], z]);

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
  const G = Object.fromEntries(Object.keys(MAP).map((b) => [b, W[B[b]]]));
  return { r, G, root: [d[0] * k, d[1] * k - REST[B.pelvis][1], d[2] * k] };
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

// ── A walk or a run: gait.mjs ────────────────────────────────────────────────────────────────────────
// What it needs of the figure: where the ankle is over a foothold (actor-plant.js), and how far under the ankle the
// shoe's lowest point is with the foot pitched `e` and rolled `r` degrees, `u` of the way through a swing
const DEG = Math.PI / 180;
const ankleAt = gaitAnkle(footPivot({ B, BONES: FIGURE_BONES, REST, DEG }), FIGURE_BONES[B.toeL][2]);
function swingLow(e, r, u) {
  const R = mul3(rx3(e * DEG), rz3(r * DEG)), T = rx3(e > 0 ? -e * swingToe(u) * DEG : 0);
  let lo = Infinity;
  for (const [x, y, z] of SOLE) {
    const v = z > BALL[2] ? app3(T, [x - BALL[0], y - BALL[1], z - BALL[2]]).map((q, j) => q + BALL[j]) : [x, y, z];
    lo = Math.min(lo, app3(R, v)[1]);
  }
  return lo;
}
const gaitKit = (bvh) => ({ scale: TGT_LEG / srcLeg(bvh), MAP, ARM_OF, A_ARM, CAL, euler, BONES: FIGURE_BONES, B, REST, ankleAt, soleLow: swingLow });
// the frames a file means (100STYLE's Frame_Cuts.csv): not the T-poses at its ends
const CUTS = fs.existsSync(path.join(IN, 'Frame_Cuts.csv')) ? fs.readFileSync(path.join(IN, 'Frame_Cuts.csv'), 'utf8').trim().split(/\r?\n/).map((l) => l.split(',')) : null;
function cutOf(file, n) {
  const [style, move] = file.replace('.bvh', '').split('_'), row = CUTS?.find((r) => r[0] === style), i = CUTS ? CUTS[0].indexOf(`${move}_START`) : -1;
  if (!row || i < 0) throw new Error(`${file}: no row in Frame_Cuts.csv`);
  return [+row[i], Math.min(n, +row[i + 1])];
}

// ── An idle: standing, looped, with the legs left to plant ───────────────────────────────────────────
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
  // THE WEIGHT OVER THE FEET (balance.mjs): straightened by the calibration, the body stood with its weight on the balls of
  // its feet, so the hips go back until it's where somebody at ease keeps it, a little in front of the shins
  const ahead = loop.reduce((s, q) => s + massOf(q.G, q.root)[2], 0) / L - (feet.L.z + feet.R.z) / 2 - PUSH.stand;
  for (const q of loop) q.root[2] -= ahead;
  // kept at c.fps; the hips' height is a sink under the highest they get, and the weight is where the hips are between
  // the feet (shift 1, the rest as dx/dz)
  const step = fps / c.fps, nOut = Math.round(L / step), top = Math.max(...loop.map((q) => q.root[1]));
  // (from the point on each foot that plant() stands the hips over, MID in front of the ankle)
  const over = (f, sg) => { const h = (sg * f.turn * Math.PI) / 180; return [f.x + Math.sin(h) * MID, f.z + Math.cos(h) * MID]; };
  const mL = over(feet.L, 1), mR = over(feet.R, -1), ax = mL[0] - mR[0], az = mL[1] - mR[1], aa = ax * ax + az * az;
  const out = [];
  for (let i = 0; i < nOut; i++) {
    const x = i * step, i0 = Math.floor(x), u = x - i0, A = loop[i0], Bq = loop[(i0 + 1) % L];
    const r = A.r.map((v0, j) => v0 + (Bq.r[j] - v0) * u), root = A.root.map((v0, j) => v0 + (Bq.root[j] - v0) * u);
    const w = Math.max(0, Math.min(1, ((root[0] - mR[0]) * ax + (root[2] - mR[1]) * az) / aa));
    const px = mR[0] + ax * w, pz = mR[1] + az * w;
    out.push({ r: UPPER.flatMap((b) => [r[B[b] * 3], r[B[b] * 3 + 1], r[B[b] * 3 + 2]]), plant: [w, root[0] - px, root[2] - pz, top - root[1]] });
  }
  const info = { ahead: +ahead.toFixed(3), from: c.at, to: c.at + c.dur, seconds: +(L / fps).toFixed(2), feet, weight: [Math.min(...out.map((q) => q.plant[0])).toFixed(2), Math.max(...out.map((q) => q.plant[0])).toFixed(2)], sinkMm: (Math.max(...out.map((q) => q.plant[3])) * 1000).toFixed(1) };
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
if (HARM !== HARMONICS || N_ST !== N_STANCE || N_SW !== N_SWING) throw new Error('actor-gait-mocap.js reads another shape than gait.mjs bakes');
const failed = [], made = new Map();
for (const c of CLIPS) {
  const file = path.join(IN, c.file);
  if (!fs.existsSync(file)) { console.error(`mocap bake: ${c.file} isn't in tools/mocap/in (see docs/proposals/mocap-clips.md for where it comes from)`); process.exit(1); }
  const bvh = parsed[c.file] ||= readBvh(fs.readFileSync(file, 'utf8'));
  try { made.set(c.name, c.kind === 'gait' ? bakeGait(c, bvh, gaitKit(bvh), cutOf(c.file, bvh.frames.length)) : bakeIdle(c, bvh)); } catch (e) { failed.push(e.message); }
  if (REPORT && made.has(c.name)) console.log(c.name, JSON.stringify(made.get(c.name).info));
}
if (failed.length) { console.error('mocap bake: nothing written\n  ' + failed.join('\n  ')); process.exit(1); }
for (const c of CLIPS) {
  const src = `${c.file}, ${c.src}`, A = c.arms ? withArms(made.get(c.name), made.get(c.arms.of), c.arms.swing, c.arms.share) : made.get(c.name), C = A.kind === 'gait' ? evenOut(A, mirrored(c.pair ? made.get(c.pair) : A), c.even ?? 0.85) : A;
  if (C.kind === 'gait') {
    // the harmonics, then each foot: when it lands, how long it's down, its foothold and heading, its pitch through the
    // stance (hundreds of degrees), and its swing, six numbers a sample
    const vals = [...C.coef, ...['L', 'R'].flatMap((s) => { const f = C.feet[s]; return [f.at, f.d, f.x, f.z, f.h, ...f.stance.map((e) => e / 100), ...f.swing.flatMap((q) => [...q.p, q.e / 100, q.h, q.r / 100])]; })];
    if (vals.length !== N_COEF + 2 * N_FOOT) throw new Error(`${c.name}: ${vals.length} numbers`);
    baked.push({ name: C.name, kind: 'gait', src, ...(c.part ? { part: true } : {}), way: +C.way.toFixed(4), dur: +C.dur.toFixed(4), stride: +C.stride.toFixed(4), data: pack(vals) });
    continue;
  }
  const width = C.bones.length * 3 + 4, vals = C.frames.flatMap((q) => [...q.r, ...q.plant]);
  baked.push({ name: C.name, kind: C.kind, src, dur: +C.dur.toFixed(4), n: C.frames.length, width, bones: C.bones, feet: C.feet, data: pack(vals) });
}

const body = `// GENERATED by scripts/mocap/bake.mjs from motion capture. Don't edit: re-bake.
// docs/proposals/mocap-clips.md. Numbers are int16s (base64, little-endian): angles in 1/10000 rad (a foot's pitch and roll
// in 1/100 degree), lengths in 1/10000 m. An idle is \`n\` frames of \`width\`: the named bones' angles (local Rz·Rx·Ry), then the
// plant: weight on the left foot, dx, dz, sink. A gait is one cycle from the right foot's strike, as harmonics and
// footholds (actor-gait-mocap.js readGait); \`way\` is where it goes off the way it faces, and a \`part\` is only there for others to mix.
//
// Motion data from the 100STYLE dataset by Ian Mason, licensed CC BY 4.0
// (https://www.ianxmason.com/100style/, https://creativecommons.org/licenses/by/4.0/). Retargeted and trimmed.
export const MOCAP_CLIPS = ${JSON.stringify(baked, null, 1)};
`;
fs.writeFileSync(OUT, body);
console.log(`mocap bake: ${baked.length} clip(s), ${(body.length / 1024).toFixed(1)} KB -> ${path.relative(ROOT, OUT)}`);
