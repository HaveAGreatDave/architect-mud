// THE CLOSE-UP FIGURE'S HANDS (client/game/js/panels/figure.js handSculpt, gl/figure-hands.js, gl/figure-grips.js):
// every named hand shape, a spread of people's resting hands and every grip, bent as the shader bends them.
//
//   node scripts/shapes/hands.mjs            # gate
//   node scripts/shapes/hands.mjs --report   # the numbers behind it
//
// What it holds, at three hand scales (handScaleOf runs about 0.85 to 1.1):
// - the joints the fingers fold at are the mesh's own joints. They were baked at one scale and missed every other
//   hand's by up to 2.5 cm, and nothing caught it, because the grips' JS bend made the same mistake as the shader;
// - no shape tears the skin: no edge of a finger stretched past STRETCH_MAX or crushed under SQUASH_MIN;
// - a pinch closes the index on the thumb, with the middle finger kept clear;
// - no grip puts a finger, the thumb or the palm more than INSIDE_MAX into what it holds;
// - an average hand is between LENGTH cm long, wrist to the middle fingertip, straightened;
// - a wrist bent past what a wrist can do (gl/figure-reach.js WRIST: folded back on the forearm, thrown sideways) is
//   brought back to the edge of its reach, about the wrist, which stays where it was;
// - every shape a clip asks for (gl/figure-reach.js CLIP_HANDS, GESTURE_HANDS) exists, and every resting hand is finite;
// - a clawed hand hooks at its middle joints instead of driving its claws into its own palm (clawedHand).
import { sculptedHand, fingerJointsOf, fingerTipsOf, handScaleOf, thumbJointsOf, HAND_PALM, FIGURE_BONE } from '../../client/game/js/panels/figure.js';
import { HAND_SHAPES, bendPoint, handPose, idleHand, jointsAt, POSE_LEN, clawedHand, CLAW_KNUCKLE } from '../../client/game/js/panels/gl/figure-hands.js';
import { GRIPS, gripReport } from '../../client/game/js/panels/gl/figure-grips.js';
import { CLIP_HANDS, GESTURE_HANDS, gestureHand, limitWrist, WRIST } from '../../client/game/js/panels/gl/figure-reach.js';
import { ACTOR_CLIPS, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';

const REPORT = process.argv.includes('--report');
const say = (...a) => { if (REPORT) console.log(...a); };
const fails = [];
const fail = (m) => { if (fails.length < 60) fails.push(m); };

const SCALES = [0.85, 1.0, 1.1];
const JOINT_MAX = 0.002, STRETCH_MAX = 1.5, SQUASH_MIN = 0.5, PINCH_MAX = 0.016, PINCH_CLEAR = 0.02, INSIDE_MAX = 0.002, LENGTH = [18.5, 20.5];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// the joints: where the bend pivots is where the mesh has them, at every scale
for (const k of SCALES) {
  const J = jointsAt(k), mesh = fingerJointsOf(k), th = thumbJointsOf(k);
  J.f.forEach((f, fi) => [f.K, f.P, f.D].forEach((p, n) => { const d = dist(p, mesh[fi].j[n]); if (d > JOINT_MAX) fail(`joints: finger ${fi} joint ${n} at scale ${k} pivots ${(d * 1000).toFixed(1)} mm off the mesh's`); }));
  J.T.forEach((p, n) => { const d = dist(p, th.j[n]); if (d > JOINT_MAX) fail(`joints: thumb joint ${n} at scale ${k} pivots ${(d * 1000).toFixed(1)} mm off the mesh's`); });
}

// the skin: each shape bent over the hand's own mesh, edge by edge
const shapes = { ...HAND_SHAPES };
// a clawed hand's fist and grab (clawedHand), which must hook at the knuckles and leave the shape it came from alone
for (const name of ['fist', 'claw', 'point', 'tense']) {
  const was = Array.from(handPose(HAND_SHAPES[name])), c = handPose(clawedHand(HAND_SHAPES[name]));
  if (Array.from(handPose(HAND_SHAPES[name])).some((v, i) => v !== was[i])) fail(`claws: clawedHand changed the ${name} shape itself`);
  for (let fi = 0; fi < 4; fi++) if (c[fi * 4] > CLAW_KNUCKLE + 1e-6) fail(`claws: a clawed ${name} closes finger ${fi}'s knuckle to ${c[fi * 4].toFixed(2)}, into the palm`);
  shapes[`clawed ${name}`] = { j: c };
}
for (const id of ['lab-0-0', 'npc_a', 'npc_b', 'npc_c']) for (const mood of [null, { m: 'angry', i: 1 }, { m: 'afraid', i: 1 }, { m: 'shocked', i: 1 }, { m: 'drunk', i: 1 }]) for (const t of [0, 1.3]) {
  const h = idleHand(id, mood, 1, t);
  if (![...h.f, h.th, h.op, h.sp].every(Number.isFinite)) fail(`idle: ${id} ${mood?.m || 'calm'} isn't finite`);
  shapes[`idle ${id} ${mood?.m || 'calm'} ${t}`] = h;
}
// (the far level's hand too, at the middle scale: it bends about the same joints with fewer rings)
// (and a Wildblood's spidery hand, SPINDLE's long fingers, which fold about joints of their own)
for (const [k, level, sp] of [...SCALES.map((k) => [k, 'hd', false]), [1, 'lite', false], [1, 'hd', true]]) {
  const lv = (level === 'hd' ? '' : ' (' + level + ')') + (sp ? ' (spindly)' : ''), M = sculptedHand(1, level, k, sp), nv = M.P.length / 3, P = (v) => [M.P[v * 3], M.P[v * 3 + 1], M.P[v * 3 + 2]];
  const tag = (v) => { const a = M.A[v]; if (a > -0.5) return null; const q = -a - 1, f = Math.floor(q + 1e-4); return [Math.min(4, f), Math.min(1, Math.max(0, (q - f) / 0.9))]; };
  const edges = new Set();
  for (let i = 0; i < M.I.length; i += 3) for (let j = 0; j < 3; j++) { const a = M.I[i + j], b = M.I[i + ((j + 1) % 3)]; if (tag(a) || tag(b)) edges.add(a < b ? a * 1e6 + b : b * 1e6 + a); }
  for (const [name, sh] of Object.entries(shapes)) {
    const pose = handPose(sh), B = new Array(nv);
    for (let v = 0; v < nv; v++) { const g = tag(v); B[v] = g ? bendPoint(P(v), 1, g[0], g[1], pose, k, sp) : P(v); }
    let hi = 1, lo = 1;
    for (const e of edges) {
      const a = Math.floor(e / 1e6), b = e % 1e6, l0 = dist(P(a), P(b));
      if (l0 < 1e-5) continue;
      const r = dist(B[a], B[b]) / l0;
      hi = Math.max(hi, r); lo = Math.min(lo, r);
    }
    if (!Number.isFinite(hi) || hi > STRETCH_MAX) fail(`skin: ${name}${lv} at scale ${k} stretches an edge x${hi.toFixed(2)}`);
    if (!Number.isFinite(lo) || lo < SQUASH_MIN) fail(`skin: ${name}${lv} at scale ${k} crushes an edge to x${lo.toFixed(2)}`);
    if (k === 1 && !name.startsWith('idle')) say(`${(name + lv).padEnd(8)} edges x${lo.toFixed(2)} to x${hi.toFixed(2)}`);
  }
  if (sp) {
    const J = jointsAt(k, true);
    M.joints.forEach(({ j }, fi) => j.forEach((p, n) => { const d = dist(p, [J.f[fi].K, J.f[fi].P, J.f[fi].D][n]); if (d > JOINT_MAX) fail(`joints: spindly finger ${fi} joint ${n} pivots ${(d * 1000).toFixed(1)} mm off the mesh's`); }));
    M.thumb.j.forEach((p, n) => { const d = dist(p, J.T[n]); if (d > JOINT_MAX) fail(`joints: spindly thumb joint ${n} pivots ${(d * 1000).toFixed(1)} mm off the mesh's`); });
  }
  if (lv) continue;
  // the pinch: the index's tip on the thumb's, the middle's well back
  const tips = fingerTipsOf(1, k), bent = tips.map((p, fi) => bendPoint(p, 1, fi, 0.999, 'pinch', k));
  const it = dist(bent[0], bent[4]) / k, mt = dist(bent[1], bent[4]) / k;
  if (it > PINCH_MAX) fail(`pinch: at scale ${k} the index's tip is ${(it * 1000).toFixed(1)} mm from the thumb's`);
  if (mt < PINCH_CLEAR) fail(`pinch: at scale ${k} the middle finger's tip is ${(mt * 1000).toFixed(1)} mm from the thumb's, in the way`);
  say(`scale ${k}: pinch index-thumb ${(it * 1000).toFixed(1)} mm, middle-thumb ${(mt * 1000).toFixed(1)} mm`);
}

// the length: wrist to the middle fingertip as the bones run, straightened, at an average build
{
  const k = handScaleOf({ build: 'average', weight: 0.5 }, 1), J = fingerJointsOf(k)[1], tip = fingerTipsOf(1, k)[1];
  const cm = (k * HAND_PALM + dist(J.j[0], J.j[1]) + dist(J.j[1], J.j[2]) + dist(J.j[2], tip)) * 100;
  if (cm < LENGTH[0] || cm > LENGTH[1]) fail(`length: an average hand is ${cm.toFixed(1)} cm, not ${LENGTH[0]} to ${LENGTH[1]}`);
  say(`an average hand (scale ${k.toFixed(3)}): ${cm.toFixed(1)} cm`);
}

// the grips: nothing into what's held
for (const k of SCALES) for (const kind of Object.keys(GRIPS)) {
  const r = gripReport(kind, 1, k);
  if (!r) continue;
  const names = ['index', 'middle', 'ring', 'little', 'thumb'];
  r.fingers.forEach((bones, fi) => { const m = Math.min(...bones); if (m < -INSIDE_MAX) fail(`grip: ${kind} at scale ${k}: the ${names[fi]} ${(-m * 1000).toFixed(1)} mm into it`); });
  if (r.palm < -INSIDE_MAX) fail(`grip: ${kind} at scale ${k}: the palm ${(-r.palm * 1000).toFixed(1)} mm into it`);
  if (k === 1) say(`grip ${kind.padEnd(10)} ${r.fingers.map((b) => (Math.min(...b) * 1000).toFixed(1)).join(' ')} palm ${(r.palm * 1000).toFixed(1)}`);
}

// the clips: every shape they name is one there is
for (const [clip, spec] of Object.entries(CLIP_HANDS)) for (const L of ['L', 'R']) {
  const g = spec?.[L]?.grip;
  if (typeof g === 'string' && !HAND_SHAPES[g]) fail(`clips: ${clip}'s ${L} hand asks for '${g}', which isn't a shape`);
  if (g && typeof g === 'object' && handPose(g).length !== POSE_LEN) fail(`clips: ${clip}'s ${L} hand isn't a pose`);
}

// the gestures: each names a clip there is and a shape there is, and gives a hand that's a hand
{
  const clips = new Set([...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].map((c) => c.name));
  for (const [clip, g] of Object.entries(GESTURE_HANDS)) {
    if (!clips.has(clip)) fail(`gestures: '${clip}' isn't a clip`);
    if (CLIP_HANDS[clip]) fail(`gestures: '${clip}' has its hands in CLIP_HANDS too, which wins`);
    for (const L of ['L', 'R']) if (g[L]) {
      if (!HAND_SHAPES[g[L][0]]) fail(`gestures: ${clip}'s ${L} hand asks for '${g[L][0]}', which isn't a shape`);
      if (!handPose(gestureHand(clip, L, 'npc_a', null, L === 'L' ? 1 : -1, 0.5)).every(Number.isFinite)) fail(`gestures: ${clip}'s ${L} hand isn't finite`);
    }
  }
}

// the wrist: a hand bent past its reach in every way comes back inside it, turned about the wrist
{
  const I = () => Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  const turnAt = (axis, a, p) => { const c = Math.cos(a), sn = Math.sin(a), m = I(); const [i, j] = axis === 'z' ? [0, 1] : [1, 2]; m[i * 4 + i] = c; m[i * 4 + j] = sn; m[j * 4 + i] = -sn; m[j * 4 + j] = c; const rp = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2]); m[12] = p[0] - rp[0]; m[13] = p[1] - rp[1]; m[14] = p[2] - rp[2]; return m; };
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) for (const [axis, a] of [['z', 2.6], ['z', -2.6], ['x', 1.2], ['x', -1.2], ['z', 1.0]]) {
    const W = [s * 0.195, 0.85, -0.01], M = Array.from({ length: 64 }, I);
    M[FIGURE_BONE['hand' + L]] = turnAt(axis, a, W);
    limitWrist(M, s, L);
    const h = M[FIGURE_BONE['hand' + L]], d = [-h[4], -h[5], -h[6]], fl = Math.atan2(-s * d[0], -d[1]), dv = Math.atan2(d[2], Math.hypot(d[0], d[1]));
    const e = Math.hypot(fl / (fl >= 0 ? WRIST.flex : WRIST.ext), dv / (dv >= 0 ? WRIST.radial : WRIST.ulnar));
    const w = [0, 1, 2].map((r) => h[r] * W[0] + h[4 + r] * W[1] + h[8 + r] * W[2] + h[12 + r]);
    if (e > 1.001) fail(`wrist: the ${L} hand turned ${a} about ${axis} is still past its reach (x${e.toFixed(2)})`);
    if (dist(w, W) > 1e-5) fail(`wrist: limiting the ${L} hand moved its wrist ${(dist(w, W) * 1000).toFixed(2)} mm`);
  }
}

if (fails.length) { console.error(`hands: ${fails.length} problem(s)\n  ` + fails.join('\n  ')); process.exit(1); }
say('hands: ok');
