// CAPTURED DANCING TO CLIPS: BVH takes of people dancing, retargeted onto the figure's skeleton, cut to loops on the club's
// beat and baked into client/game/js/panels/mocap-dances.js, which actor-dance.js plays. docs/proposals/mocap-clips.md,
// "Dancing", has the reasons.
//
//   node scripts/mocap/bake-dance.mjs            # bake every clip in DANCES from tools/mocap/in/cmu/
//   node scripts/mocap/bake-dance.mjs --report   # and print what each one measured
//
// The source is the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), in Bruce Hahne's BVH conversion. The files
// are never committed (tools/mocap/in/ is git-ignored); the bake is.
//
// 1. RETARGET. Every file's first frame is a T-pose, so a joint's turn since then is what the figure's bone turns by. The
//    arms are set from where the elbow and the wrist really were: the upper arm along its own line with its front turned
//    the way the elbow bends, so the figure's elbow is a hinge, as an elbow is.
// 2. ON THE SPOT. A dancer turns and travels a little. That's taken off slowly (WANDER seconds), so she stays where the room
//    puts her and faces it.
// 3. A LOOP. The start and end in the window that match best, and what's left between them spread over the whole loop.
// 4. FEET. For each foot, when its ball is on the floor. A planted ball is one point for as long as it's down; between two,
//    the captured path, moved to start and end on them. The legs aren't kept: they're solved at runtime (actor-plant.js).
// 5. ON THE BEAT. The loop lasts a whole number of the club's beats, turned so its footfalls land on them, and eased the
//    last of the way (BEAT_PULL).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBvh, poseBvh, mul3, tr3, app3, rx3, ry3, rz3 } from './bvh.mjs';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';
import { planter } from '../../client/game/js/panels/actor-plant.js';
import { DANCE_BONES, DANCE_WIDTH, FOOT_CH } from '../../client/game/js/panels/actor-dance.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IN = path.join(ROOT, 'tools/mocap/in/cmu'), OUT = path.join(ROOT, 'client/game/js/panels/mocap-dances.js');
const REPORT = process.argv.includes('--report');
const DEG = Math.PI / 180, TAU = Math.PI * 2, BEAT = 60 / 124, FPS = 20;
const WANDER = 0.9, BEAT_PULL = 0.7;

// `at`: the window searched for a loop, seconds; `len`: how long the loop may be, seconds; `beats`: what it's stretched to
// (every one is slower than it was danced: the room's dancers move slowly). `arms`: another take's arms in place of its
// own, a stretch of it played there and back over the loop (the lambada's and the salsa's were round a partner). `near`:
// how much of her travel is kept, the feet's and the hips' alike (a salsa goes back and forth over a metre and a half of floor).
// `trunk`: how much of the trunk's own movement is kept either side of its average, for steps cut down that far (a body still
// throwing itself about over small steps looks as if it's falling).
// `then`: a second loop of the same step, lined up on the count and danced after the first, so the clip isn't one basic over
// and over.
const DANCES = [
  { name: 'danceSalsa', file: '60_15', at: [9.3, 15.3], len: [2.7, 3.05], beats: 16, near: 0.42, trunk: 0.55, arms: { file: '49_16', from: 1.2, to: 3.6 }, then: { file: '60_02', at: [8.4, 14.0], len: [2.6, 3.0] } },
  { name: 'danceBasic', file: '60_01', at: [3.7, 9.4], len: [2.75, 3.1], beats: 16, near: 0.42, trunk: 0.55, arms: { file: '49_11', from: 1.2, to: 3.6 }, then: { file: '60_15', at: [9.3, 15.3], len: [2.7, 3.05] } },
  { name: 'danceSway', file: '55_02', at: [10.8, 17.6], len: [4.4, 6.6], beats: 16, arms: { file: '49_22', from: 1.6, to: 4.4 } },
  { name: 'danceReach', file: '55_02', at: [0.6, 11.5], len: [4.4, 6.6], beats: 16, arms: { file: '49_12', from: 2.2, to: 4.6 } },
];

// ── The figure's skeleton ─────────────────────────────────────────────────────────────────────────
const B = {}, REST = [];
FIGURE_BONES.forEach((b, i) => { B[b[0]] = i; });
FIGURE_BONES.forEach(([, p, o], i) => { REST[i] = p < 0 ? o.slice() : o.map((v, j) => REST[p][j] + v); });
const len = (b) => Math.hypot(...FIGURE_BONES[B[b]][2]), NB = FIGURE_BONES.length;
const LEG = len('shinL') + len('footL');
const newPose = () => ({ r: new Float64Array(NB * 3), root: [0, 0, 0] });
const setR = (P, b, x, y, z) => { const i = B[b] * 3; P.r[i] += x; P.r[i + 1] += y; P.r[i + 2] += z; };
const zeroR = (P, b) => { const i = B[b] * 3; P.r[i] = P.r[i + 1] = P.r[i + 2] = 0; };
const localR = (r, i) => mul3(rz3(r[i * 3 + 2]), mul3(rx3(r[i * 3]), ry3(r[i * 3 + 1])));
// (column-major 4×4s, as actor3d.js fk gives them)
function fk(P) {
  const W = [];
  FIGURE_BONES.forEach(([, p, o], i) => {
    const L = localR(P.r, i), pr = p < 0 ? null : W[p];
    const R = pr ? mul3([pr[0], pr[4], pr[8], pr[1], pr[5], pr[9], pr[2], pr[6], pr[10]], L) : L;
    const t = pr ? [0, 1, 2].map((r) => pr[r] * o[0] + pr[4 + r] * o[1] + pr[8 + r] * o[2] + pr[12 + r]) : o.map((v, j) => v + P.root[j]);
    W[i] = [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, t[0], t[1], t[2], 1];
  });
  return W;
}
const { plant } = planter({ fk, B, BONES: FIGURE_BONES, REST, setR, zeroR, DEG });

// ── Vectors ───────────────────────────────────────────────────────────────────────────────────────
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len3 = (a) => Math.hypot(...a);
const unit = (a) => { const l = len3(a) || 1; return a.map((v) => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, b, k) => a + (b - a) * k, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), smooth = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
const euler = (R) => [Math.asin(clamp(R[7], -1, 1)), Math.atan2(-R[6], R[8]), Math.atan2(-R[1], R[4])];
const near = (a, b) => a - TAU * Math.round((a - b) / TAU);
// the nearer to `was` of the two sets of angles that are the same turn, so an arm going up past level carries on
function eulerNear(R, was) {
  const e = euler(R), f = [Math.PI - e[0], e[1] + Math.PI, e[2] + Math.PI], on = (v) => v.map((x, i) => near(x, was[i]));
  const a = on(e), b = on(f), d = (v) => v.reduce((s, x, i) => s + Math.abs(x - was[i]), 0);
  return d(a) <= d(b) ? a : b;
}
// a turn as a quaternion [w, x, y, z], on the same side as `was`, and back. Every turn is one from here to the last step, so
// tracks can be mixed and smoothed number by number: an arm's angles jump from one way of saying a turn to another
function quat(R, was) {
  const tr = R[0] + R[4] + R[8];
  let q;
  if (tr > 0) { const k = 2 * Math.sqrt(tr + 1); q = [k / 4, (R[7] - R[5]) / k, (R[2] - R[6]) / k, (R[3] - R[1]) / k]; }
  else if (R[0] > R[4] && R[0] > R[8]) { const k = 2 * Math.sqrt(1 + R[0] - R[4] - R[8]); q = [(R[7] - R[5]) / k, k / 4, (R[1] + R[3]) / k, (R[2] + R[6]) / k]; }
  else if (R[4] > R[8]) { const k = 2 * Math.sqrt(1 + R[4] - R[0] - R[8]); q = [(R[2] - R[6]) / k, (R[1] + R[3]) / k, k / 4, (R[5] + R[7]) / k]; }
  else { const k = 2 * Math.sqrt(1 + R[8] - R[0] - R[4]); q = [(R[3] - R[1]) / k, (R[2] + R[6]) / k, (R[5] + R[7]) / k, k / 4]; }
  return was && q.reduce((v, x, i) => v + x * was[i], 0) < 0 ? q.map((x) => -x) : q;
}
function unquat(q) {
  const l = Math.hypot(...q) || 1, [w, x, y, z] = q.map((v) => v / l);
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
// a track smoothed by a Gaussian of `s` seconds, its ends held
function gauss(xs, s, fps) {
  const sg = s * fps, rad = Math.ceil(sg * 3), n = xs.length, w = [];
  for (let d = -rad; d <= rad; d++) w.push(Math.exp(-(d * d) / (2 * sg * sg)));
  const ws = w.reduce((a, b) => a + b, 0);
  // (reflected about each end's own value, so a steady drift goes on past it)
  const at = (i) => (i < 0 ? 2 * xs[0] - xs[Math.min(n - 1, -i)] : i >= n ? 2 * xs[n - 1] - xs[Math.max(0, 2 * (n - 1) - i)] : xs[i]);
  return xs.map((_, i) => { let v = 0; for (let d = -rad; d <= rad; d++) v += at(i + d) * w[d + rad]; return v / ws; });
}
// the same round a loop
function gaussLoop(xs, sg) {
  const n = xs.length, rad = Math.ceil(sg * 3);
  return xs.map((_, i) => { let v = 0, ws = 0; for (let d = -rad; d <= rad; d++) { const w = Math.exp(-(d * d) / (2 * sg * sg)); v += xs[(((i + d) % n) + n) % n] * w; ws += w; } return v / ws; });
}

// ── A take read: every frame's body in metres, in a frame that goes with her ─────────────────────────
const files = new Map();
function take(name) {
  if (files.has(name)) return files.get(name);
  const f = path.join(IN, name + '.bvh');
  if (!fs.existsSync(f)) { console.error(`dance bake: ${name}.bvh isn't in tools/mocap/in/cmu (docs/proposals/mocap-clips.md says where it comes from)`); process.exit(1); }
  const bvh = readBvh(fs.readFileSync(f, 'utf8')), n = bvh.byName, T0 = poseBvh(bvh, 0), fps = Math.round(1 / bvh.dt), S = [];
  const srcLeg = (len3(bvh.joints[n.LeftLeg].offset) + len3(bvh.joints[n.LeftFoot].offset) + len3(bvh.joints[n.RightLeg].offset) + len3(bvh.joints[n.RightFoot].offset)) / 2;
  const k = LEG / srcLeg, R0 = T0.R.map(tr3);
  for (let i = 1; i < bvh.frames.length; i++) { const q = poseBvh(bvh, i); S.push({ D: (j) => mul3(q.R[n[j]], R0[n[j]]), p: (j) => q.p[n[j]].map((v) => v * k) }); }
  const out = { fps, S, T0p: (j) => T0.p[n[j]].map((v) => v * k) };
  files.set(name, out);
  return out;
}

// the upper arm, the forearm and the hand as world turns of the figure's bones, from where the joints were
function armsOf(T, i0, i1, Y) {
  const out = [], was = { L: null, R: null };
  for (let i = i0; i < i1; i++) {
    const q = T.S[i], G = {};
    for (const [s, side] of [['L', 'Left'], ['R', 'Right']]) {
      const sh = q.p(side + 'Arm'), el = q.p(side + 'ForeArm'), wr = q.p(side + 'Hand'), Yi = Y ? Y[i - i0] : [1, 0, 0, 0, 1, 0, 0, 0, 1];
      const d1 = app3(Yi, unit(sub(el, sh))), d2 = app3(Yi, unit(sub(wr, el))), side1 = sub(d2, d1.map((v) => v * dot(d1, d2))), bend = len3(side1);
      // the front of the upper arm: the way the forearm goes off it; an arm nearly straight keeps the way it had
      const w = smooth((bend - 0.12) / 0.3), old = was[s] || [0, 0, 1], keep = sub(old, d1.map((v) => v * dot(old, d1)));
      let z = bend > 1e-4 ? unit(side1).map((v, j) => v * w + unit(keep)[j] * (1 - w)) : keep;
      z = unit(sub(z, d1.map((v) => v * dot(z, d1)))); was[s] = z;
      const frame = (d, x) => { const y = d.map((v) => -v), zz = cross(x, y); return [x[0], y[0], zz[0], x[1], y[1], zz[1], x[2], y[2], zz[2]]; };
      const x = unit(cross(d1.map((v) => -v), z));
      const x2 = unit(sub(x, d2.map((v) => v * dot(x, d2))));
      G['uarm' + s] = frame(d1, x); G['farm' + s] = frame(d2, x2);
      // the hand's own bend at the wrist, less than it was: the capture's wrists are two markers and jitter
      const A = rz3(s === 'L' ? Math.PI / 2 : -Math.PI / 2), H = mul3(tr3(A), mul3(mul3(tr3(q.D(side + 'ForeArm')), q.D(side + 'Hand')), A)), e = euler(H);
      G['hand' + s] = mul3(G['farm' + s], mul3(rz3(clamp(e[2] * 0.6, -0.5, 0.5)), rx3(clamp(e[0] * 0.6 - 0.08, -0.6, 0.6))));
    }
    out.push(G);
  }
  return out;
}

const ARM = ['uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
const TRUNK = { pelvis: 'Hips', spine: 'Spine', chest: 'Spine1', neck: 'Neck1', head: 'Head' };
// where each part of the trunk is held on average, degrees: [forward, tipped to a side]. What's left on top is the dance.
const HOLD = { pelvis: [3, 0], spine: [0, 0], chest: [-2, 0], neck: [1, 0], head: [0, 0] };

// One loop out of a take: { L, fps, ch (each bone's angles), root, F: { L, R } (each foot's tracks), info }
function loopOf(c) {
  const T = take(c.file), fps = T.fps, i0 = Math.round(c.at[0] * fps), i1 = Math.min(T.S.length, Math.round(c.at[1] * fps)), n = i1 - i0;
  // 2. on the spot
  const yaw = [];
  for (let i = i0; i < i1; i++) { const R = T.S[i].D('Hips'), a = Math.atan2(R[2], R[8]); yaw.push(yaw.length ? near(a, yaw[yaw.length - 1]) : a); }
  const yawS = gauss(yaw, WANDER, fps), Y = yawS.map((a) => ry3(-a));
  const hip = Array.from({ length: n }, (_, i) => T.S[i0 + i].p('Hips')), hx = gauss(hip.map((p) => p[0]), WANDER, fps), hz = gauss(hip.map((p) => p[2]), WANDER, fps);
  const near0 = c.near ?? 1, floorOf = (j) => { const v = []; for (let i = i0; i < i1; i++) v.push(T.S[i].p(j)[1]); return v.sort((a, b) => a - b)[Math.floor(n * 0.1)]; };
  const at = (i, j) => { const p = T.S[i0 + i].p(j); const q = app3(Y[i], [p[0] - hx[i], p[1], p[2] - hz[i]]); return [q[0] * near0, q[1], q[2] * near0]; };

  // 1. the trunk, held to HOLD, and the arms
  const G = Array.from({ length: n }, (_, i) => Object.fromEntries(Object.entries(TRUNK).map(([b, j]) => [b, mul3(Y[i], T.S[i0 + i].D(j))])));
  for (const b of Object.keys(TRUNK)) {
    let dn = 0, rl = 0;
    for (const g of G) { dn += Math.asin(clamp(-g[b][5], -1, 1)) / n; rl += Math.asin(clamp(g[b][3], -1, 1)) / n; }
    const C = mul3(rx3(HOLD[b][0] * DEG - dn), rz3(HOLD[b][1] * DEG - rl));
    for (const g of G) g[b] = mul3(g[b], C);
  }
  const own = armsOf(T, i0, i1, Y);
  G.forEach((g, i) => Object.assign(g, own[i]));

  // 4a. each foot: the ball's place, the heel, the heading, and whether it's down
  const feet = {};
  for (const [s, side] of [['L', 'Left'], ['R', 'Right']]) {
    const low = floorOf(side + 'ToeBase'), t = { x: [], z: [], lift: [], heel: [], turn: [], down: [] }, sg = s === 'L' ? 1 : -1;
    const rise = [];
    for (let i = 0; i < n; i++) {
      const b = at(i, side + 'ToeBase'), d = app3(Y[i], sub(T.S[i0 + i].p(side + 'ToeBase'), T.S[i0 + i].p(side + 'Foot')));
      t.x.push(b[0]); t.z.push(b[2]); t.lift.push(Math.max(0, b[1] - low)); t.turn.push(sg * Math.atan2(d[0], d[2]) / DEG); rise.push(Math.asin(clamp(-d[1] / len3(d), -1, 1)) / DEG);
    }
    // flat is how the foot lies when its heel is lowest
    const flat = rise.slice().sort((a, b) => a - b)[Math.floor(n * 0.12)];
    t.heel = rise.map((v) => clamp(v - flat, 0, 48));
    // (still in the room it was danced in: in the frame that goes with her a planted foot moves)
    const ball = Array.from({ length: n }, (_, i) => T.S[i0 + i].p(side + 'ToeBase'));
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3), v = (Math.hypot(ball[b][0] - ball[a][0], ball[b][2] - ball[a][2]) / (b - a)) * fps; t.down.push(t.lift[i] < 0.035 && v < 0.4 ? 1 : 0); }
    feet[s] = t;
  }

  // 3. the loop: the two moments nearest alike, bodies, feet and which of them are down
  const angs = [], wasE = Object.fromEntries(DANCE_BONES.map((b) => [b, [1, 0, 0, 0]]));
  const localOf = (g) => { const o = []; for (const b of DANCE_BONES) { const p = FIGURE_BONES[B[b]][1], L = p < 0 ? g[b] : mul3(tr3(g[FIGURE_BONES[p][0]]), g[b]); wasE[b] = quat(L, wasE[b]); o.push(...wasE[b]); } return o; };
  for (const g of G) angs.push(localOf(g));
  const nTrunk = 5 * 4, sig = (i) => [...angs[i].slice(0, c.arms ? nTrunk : undefined), ...['L', 'R'].flatMap((s) => [feet[s].x[i] * 5, feet[s].z[i] * 5, feet[s].lift[i] * 6])];
  const V = 6, sigs = Array.from({ length: n }, (_, i) => sig(i));
  let best = null;
  for (let a = V; a < n - V; a += 2) for (let b = a + Math.round(c.len[0] * fps); b < Math.min(n - V, a + Math.round(c.len[1] * fps)); b += 2) {
    let d = 0;
    for (let j = 0; j < sigs[a].length; j++) { d += (sigs[a][j] - sigs[b][j]) ** 2; const va = sigs[a + V][j] - sigs[a - V][j], vb = sigs[b + V][j] - sigs[b - V][j]; d += 1.5 * (va - vb) ** 2; }
    for (const s of ['L', 'R']) if (feet[s].down[a] !== feet[s].down[b]) d += 0.4;
    if (!best || d < best.d) best = { d, a, b };
  }
  if (!best) throw new Error(`${c.name}: no loop of ${c.len.join(' to ')} s in its window`);
  const { a, b } = best, L = b - a;
  // what's left between them spread over the loop
  const closed = (xs) => { const e = xs[b] - xs[a]; return Array.from({ length: L }, (_, i) => xs[a + i] - e * (i / L - 0.5)); };
  // (each turn's end on the same side as its start)
  const ch = angs[0].map((_, j) => { const o = j - (j % 4), flip = [0, 1, 2, 3].reduce((v, q) => v + angs[a][o + q] * angs[b][o + q], 0) < 0; if (flip) throw new Error(`${c.name}: a bone turns right round in its loop`); return closed(angs.map((v) => v[j])); });
  const root = [0, 1, 2].map((j) => closed(Array.from({ length: n }, (_, i) => at(i, 'Hips')[j])));
  const F = {};
  for (const s of ['L', 'R']) { const t = feet[s]; F[s] = Object.fromEntries(FOOT_CH.map((k) => [k, closed(t[k])])); F[s].down = t.down.slice(a, b); }
  return { L, fps, ch, root, F, info: { loop: [((i0 + a) / fps).toFixed(2), ((i0 + b) / fps).toFixed(2)], match: +best.d.toFixed(3) } };
}
// Two loops of the same step as one: the second at the first's length, turned to where it's nearest the same count, and the
// one eased into the other and back over a third of each
function joined(A, C) {
  const TR = [...FOOT_CH, 'down'], L = A.L, tracks = (S) => [...S.ch, ...S.root, ...['L', 'R'].flatMap((s) => TR.map((k) => S.F[s][k]))], a = tracks(A);
  const c = tracks(C).map((xs) => Array.from({ length: L }, (_, i) => { const x = (i * C.L) / L, k = Math.floor(x); return mix(xs[k % C.L], xs[(k + 1) % C.L], x - k); }));
  for (let o = 0; o < A.ch.length; o += 4) if ([0, 1, 2, 3].reduce((v, q) => v + a[o + q].reduce((x, y) => x + y, 0) * c[o + q].reduce((x, y) => x + y, 0), 0) < 0) for (let q = 0; q < 4; q++) c[o + q] = c[o + q].map((v) => -v);
  const wt = a.map((_, j) => { const f = j - A.ch.length - 3; return f < 0 ? (j < 20 ? 2 : 0.6) : [5, 5, 8, 0.01, 0.01, 0.6][f % 6]; });
  let best = [Infinity, 0];
  for (let o = 0; o < L; o += 2) { let d = 0; for (let j = 0; j < a.length; j++) for (let i = 0; i < L; i += 6) d += (wt[j] * (a[j][i] - c[j][(i + o) % L])) ** 2; if (d < best[0]) best = [d, o]; }
  const m = (i) => { const u = (i / L) % 2, k = (x) => smooth((x + 1 / 6) * 3); return u < 0.5 ? 1 - k(u) : u < 1.5 ? k(u - 1) : 1 - k(u - 2); };
  const out = a.map((xs, j) => Array.from({ length: 2 * L }, (_, i) => mix(xs[i % L], c[j][(i + best[1]) % L], m(i)))), nc = A.ch.length;
  return { L: 2 * L, fps: A.fps, ch: out.slice(0, nc), root: out.slice(nc, nc + 3), F: Object.fromEntries(['L', 'R'].map((s, q) => [s, Object.fromEntries(TR.map((k, j) => [k, out[nc + 3 + q * TR.length + j]]))])), info: { ...A.info, then: C.info } };
}

function bakeDance(c) {
  const S = c.then ? joined(loopOf(c), loopOf({ ...c, ...c.then })) : loopOf(c), { L, fps, ch, root, F } = S, armSrc = c.arms ? take(c.arms.file) : null, nTrunk = 5 * 4;
  for (const s of ['L', 'R']) F[s].down = F[s].down.map((v) => v > 0.5);

  // the arms of another take, there and back over the loop, on this one's chest
  if (armSrc) {
    const f = armSrc.fps, j0 = Math.round(c.arms.from * f), j1 = Math.round(c.arms.to * f), A = armsOf(armSrc, j0, j1, null), was = Object.fromEntries(ARM.map((x) => [x, [1, 0, 0, 0]]));
    const loc = A.map((g, i) => {
      const C = armSrc.S[j0 + i].D('Spine1'), o = {};
      for (const x of ARM) { const p = FIGURE_BONES[B[x]][0].startsWith('uarm') ? C : g[FIGURE_BONES[FIGURE_BONES[B[x]][1]][0]]; o[x] = was[x] = quat(mul3(tr3(p), g[x]), was[x]); }
      return o;
    });
    for (const x of ARM) for (let q = 0; q < 4; q++) {
      const at0 = DANCE_BONES.indexOf(x) * 4 + q;
      for (let i = 0; i < L; i++) {
        // (the left a little ahead of the right, and the forearm and the hand a little behind the upper arm, or both would turn at once)
        const lag = (x.endsWith('R') ? 0.06 : 0) + (x.startsWith('farm') ? 0.02 : x.startsWith('hand') ? 0.045 : 0), u = (0.5 - 0.5 * Math.cos(TAU * (i / L - lag))) * (loc.length - 1), k = Math.min(loc.length - 2, Math.floor(u));
        ch[at0][i] = mix(loc[k][x][q], loc[k + 1][x][q], u - k);
      }
    }
  }
  if (c.trunk != null) for (let o = 0; o < nTrunk; o += 4) {
    const m = [0, 1, 2, 3].map((q) => ch[o + q].reduce((v, x) => v + x, 0) / L), l = Math.hypot(...m) || 1;
    for (let q = 0; q < 4; q++) ch[o + q] = ch[o + q].map((v) => mix(m[q] / l, v, c.trunk));
  }
  // the capture's shake taken out (its markers', not hers)
  for (let j = 0; j < ch.length; j++) ch[j] = gaussLoop(ch[j], (j < nTrunk ? 0.03 : 0.045) * fps);
  for (let j = 0; j < 3; j++) root[j] = gaussLoop(root[j], 0.03 * fps);

  // 4b. planted: a gap shorter than a tenth of a second isn't a step, and nor is a touch shorter than that
  const info = { ...S.info }, strikes = [], least = Math.round(0.1 * fps);
  const runsOf = (t, want) => { const o = []; const st = t.down.findIndex((v, i) => v !== t.down[(i + L - 1) % L]); if (st < 0) return t.down[0] === want ? [[0, L]] : []; for (let i = 0; i < L;) { const k = (st + i) % L, v = t.down[k]; let m = 0; while (m < L - i && t.down[(k + m) % L] === v) m++; if (v === want) o.push([k, m]); i += m; } return o; };
  const tidy = () => { for (const s of ['L', 'R']) for (const want of [false, true]) for (const [k, m] of runsOf(F[s], want)) if (m < least) for (let i = 0; i < m; i++) F[s].down[(k + i) % L] = !want; };
  tidy();
  // Somebody dancing always has a foot on the floor. Where the capture's two are both on the move, whichever has just been down
  // stays down till the middle, and whichever's about to be comes down there
  for (let i0 = 0; i0 < L; i0++) {
    const up = (i) => !F.L.down[i % L] && !F.R.down[i % L];
    if (!up(i0) || up(i0 + L - 1)) continue;
    let m = 0;
    while (up(i0 + m)) m++;
    const last = F.L.down[(i0 + L - 1) % L] ? F.L : F.R, next = F.L.down[(i0 + m) % L] ? F.L : F.R;
    for (let i = 0; i < m; i++) (last === next || i < Math.ceil(m / 2) ? last : next).down[(i0 + i) % L] = true;
  }
  // (and the two overlap: the weight is passed from one to the other, never thrown)
  for (const [s, o] of [['L', 'R'], ['R', 'L']]) for (const [k, m] of runsOf(F[s], true)) if (m < L && !F[o].down[(k + m) % L]) throw new Error(`${c.name}: a gap between her feet`); else if (m < L && !F[o].down[(k + m - 1) % L]) for (let i = 0; i < 4; i++) F[s].down[(k + m + i) % L] = true;
  for (const s of ['L', 'R']) {
    const t = F[s];
    const downs = runsOf(t, true);
    if (!downs.length) throw new Error(`${c.name}: the ${s} foot is never down`);
    const heelS = gaussLoop(t.heel, 0.04 * fps), turnS = gaussLoop(t.turn, 0.08 * fps), raw = { x: t.x.slice(), z: t.z.slice(), lift: t.lift.slice() };
    const hold = downs.map(([k, m]) => { let x = 0, z = 0, w = 0; for (let i = 0; i < m; i++) { x += raw.x[(k + i) % L]; z += raw.z[(k + i) % L]; w += turnS[(k + i) % L]; } return { k, m, x: x / m, z: z / m, turn: w / m }; });
    hold.forEach((h, q) => {
      for (let i = 0; i < h.m; i++) { const f = (h.k + i) % L; t.x[f] = h.x; t.z[f] = h.z; t.lift[f] = 0; t.turn[f] = h.turn; }
      if (h.m >= L) return;
      strikes.push(h.k / L);
      // the swing after it, from this foothold to the next
      const g = hold[(q + 1) % hold.length], s0 = h.k + h.m, m = ((g.k - s0) % L + L) % L, e0 = s0 % L, e1 = (g.k + L - 1) % L;
      for (let i = 0; i < m; i++) {
        const f = (s0 + i) % L, u = smooth((i + 1) / (m + 1)), v = (i + 1) / (m + 1);
        // (it goes along the floor only while it's well off it: up first, then over, then down)
        const g1 = clamp((v - 0.14) / 0.72, 0, 1), u1 = smooth(g1), fx = clamp(g1 * (m + 1) - 1, 0, m - 1), f0 = Math.floor(fx), rawAt = (xs) => mix(xs[(s0 + f0) % L], xs[(s0 + Math.min(m - 1, f0 + 1)) % L], fx - f0);
        t.x[f] = rawAt(raw.x) + mix(h.x - raw.x[e0], g.x - raw.x[e1], u1); t.z[f] = rawAt(raw.z) + mix(h.z - raw.z[e0], g.z - raw.z[e1], u1);
        t.lift[f] = Math.max(0, raw.lift[f] - mix(raw.lift[e0], raw.lift[e1], v)) + 0.02 * Math.sin(Math.PI * v) ** 0.6; t.turn[f] = mix(h.turn, g.turn, u) + (turnS[f] - mix(turnS[e0], turnS[e1], v)) * Math.sin(Math.PI * v);
      }
    });
    t.heel = heelS;
    info[s] = { steps: downs.length, downShare: +(t.down.filter(Boolean).length / L).toFixed(2) };
  }

  // her spot is between her feet's middles, and the hips a little behind the ball of the foot
  const mid = ['x', 'z'].map((k) => (F.L[k].reduce((p, v) => p + v, 0) + F.R[k].reduce((p, v) => p + v, 0)) / (2 * L)), BALL_Z = 0.11;
  for (const s of ['L', 'R']) { F[s].x = F[s].x.map((v) => v - mid[0]); F[s].z = F[s].z.map((v) => v - mid[1] + BALL_Z); }
  const rx = root[0].map((v) => v - mid[0]), rz = root[2].map((v) => v - mid[1] + BALL_Z);
  // (the capture's hips joint is where the thighs hang from; the figure's pelvis is a little behind and over it)
  const hz0 = rz.reduce((p, v) => p + v, 0) / L, zc = rz.map((v) => v - hz0 + 0.0);

  // the weight: over whichever foot is down, and between the two when both are
  const weight = gaussLoop(Array.from({ length: L }, (_, i) => { const l = F.L.down[i], r = F.R.down[i]; if (l !== r) return l ? 0.96 : 0.04; const d = F.L.x[i] - F.R.x[i]; return Math.abs(d) < 0.05 ? 0.5 : clamp((rx[i] - F.R.x[i]) / d, 0.05, 0.95); }), 0.06 * fps);

  // 5. on the beat: turned so the footfalls land on it, then each eased onto it
  const off = (t0) => strikes.reduce((s, p) => { const x = (((p + t0) % 1) + 1) % 1 * c.beats; return s + (x - Math.round(x)) ** 2; }, 0);
  let turn = 0;
  for (let q = 0; q < 400; q++) if (off(q / 400 / c.beats * 1) < off(turn)) turn = q / 400 / c.beats;
  const KN = 256, pull = Array.from({ length: KN }, (_, q) => {
    const p = q / KN; let v = 0, w = 0;
    for (const s of strikes) { const x = (((s + turn) % 1) + 1) % 1, e = (Math.round(x * c.beats) - x * c.beats) / c.beats; let d = Math.abs(p - x); d = Math.min(d, 1 - d); const g = Math.exp(-((d * c.beats) ** 2) / 0.6); v += e * g; w += g; }
    return (BEAT_PULL * v) / (w + 0.15);
  });
  const pullS = gaussLoop(pull, KN / c.beats * 0.35);
  // clip phase → the capture's: undone by a few steps of going back
  const from = (p) => { let x = p; for (let i = 0; i < 8; i++) { const u = (((x % 1) + 1) % 1) * KN, k = Math.floor(u); x = p - mix(pullS[k % KN], pullS[(k + 1) % KN], u - k); } return (((x - turn) % 1) + 1) % 1; };
  const dur = c.beats * BEAT, N = Math.round(dur * FPS);
  const lerpAt = (xs, x) => { const k = Math.floor(x) % L, u = x - Math.floor(x); return mix(xs[k], xs[(k + 1) % L], u); };
  const frames = [], wasA = DANCE_BONES.map(() => [0, 0, 0]);
  // the angles, read off the turns at last, each the way of saying it nearest the frame before (twice round, so the loop's
  // start is the way its end is)
  const angles = (x) => DANCE_BONES.flatMap((_, j) => (wasA[j] = eulerNear(unquat([0, 1, 2, 3].map((q) => lerpAt(ch[j * 4 + q], x))), wasA[j])));
  for (let q = 0; q < N; q++) angles(from(q / N) * L);
  for (const w of wasA) for (let q = 0; q < 3; q++) if (Math.abs(w[q]) > Math.PI) w[q] = near(w[q], 0);
  for (let q = 0; q < N; q++) {
    const x = from(q / N) * L, foot = (s) => FOOT_CH.map((k) => lerpAt(F[s][k], x));
    frames.push({ r: angles(x), foot: { L: foot('L'), R: foot('R') }, w: lerpAt(weight, x), dx: lerpAt(rx, x), dz: lerpAt(zc, x), h: lerpAt(root[1], x) });
  }
  // how high her hips are: as high as captured, and always under what the legs under them reach. The height is baked and not left
  // to the solver, which reads it off whichever leg is loaded: that kinked at every change of weight (4 g, the salsa's).
  const pose = (q) => {
    const P = newPose();
    DANCE_BONES.forEach((bn, j) => setR(P, bn, q.r[j * 3], q.r[j * 3 + 1], q.r[j * 3 + 2]));
    const f = (v) => ({ ball: true, ...Object.fromEntries(FOOT_CH.map((k, j) => [k, v[j]])) });
    return plant(P, { L: f(q.foot.L), R: f(q.foot.R) }, { weight: q.w, shift: 0, dx: q.dx, dz: q.dz });
  };
  const top = frames.map((q) => pose(q).root[1]), gap = frames.map((q, i) => top[i] - q.h), base = gap.slice().sort((p, v) => p - v)[Math.floor(N * 0.1)];
  const under = frames.map((q, i) => Math.min(top[i] - 0.008, Math.max(q.h + base, top[i] - 0.12)));
  // (the lowest it is for RISE frames either side, then smoothed by less than that, so the curve never comes back up over the reach)
  const RISE = 3, hipY = gaussLoop(under.map((_, i) => { let v = 9; for (let k = -RISE; k <= RISE; k++) v = Math.min(v, under[(i + k + N) % N]); return v; }), RISE * 0.6);
  const strikeAt = strikes.map((s) => { let bestP = 0, bd = 9; for (let q = 0; q < 2000; q++) { let d = Math.abs(from(q / 2000) - s); d = Math.min(d, 1 - d); if (d < bd) { bd = d; bestP = q / 2000; } } return bestP * c.beats; }).sort((p, v) => p - v);
  const data = frames.flatMap((q, i) => [...q.r, ...q.foot.L.map((v, j) => (FOOT_CH[j] === 'turn' || FOOT_CH[j] === 'heel' ? v / 100 : v)), ...q.foot.R.map((v, j) => (FOOT_CH[j] === 'turn' || FOOT_CH[j] === 'heel' ? v / 100 : v)), q.w, q.dx, q.dz, hipY[i]]);
  if (data.length !== N * DANCE_WIDTH) throw new Error(`${c.name}: ${data.length / N} numbers a frame, not ${DANCE_WIDTH}`);
  const range = (xs) => +(Math.max(...xs) - Math.min(...xs)).toFixed(3);
  Object.assign(info, {
    slower: +(dur / (L / fps)).toFixed(2), feetOff: +Math.max(...['L', 'R'].flatMap((s) => F[s].x.map((v, i) => Math.hypot(v, F[s].z[i] - BALL_Z)))).toFixed(2),
    hipsX: range(frames.map((q) => q.dx)), hipsZ: range(frames.map((q) => q.dz)), hipsY: range(hipY), roll: +(range(frames.map((q) => q.r[2])) / DEG).toFixed(0), yaw: +(range(frames.map((q) => q.r[1])) / DEG).toFixed(0),
    beats: strikeAt.map((v) => +v.toFixed(2)).join(' '), step: +(Math.max(...frames.map((q, i) => Math.max(...q.r.map((v, j) => Math.abs(v - frames[(i + 1) % N].r[j]))))) / DEG).toFixed(1),
  });
  return { name: c.name, src: `${c.file}.bvh${c.then ? ` and ${c.then.file}.bvh` : ''}${c.arms ? ` with the arms of ${c.arms.file}.bvh` : ''}`, beats: c.beats, n: N, data, info };
}

// int16s in base64: angles in 1/8000 rad (an arm overhead is past 180 degrees), lengths in 1/8000 m
const Q = 8000;
const pack = (xs) => { const o = new Int16Array(xs.length); xs.forEach((v, i) => { const q = Math.round(v * Q); if (Math.abs(q) > 32767) throw new Error(`value ${v} out of range`); o[i] = q; }); return Buffer.from(o.buffer).toString('base64'); };
const baked = DANCES.map((c) => { const r = bakeDance(c); if (REPORT) console.log(r.name, JSON.stringify(r.info)); return { name: r.name, src: r.src, beats: r.beats, n: r.n, data: pack(r.data) }; });
const body = `// GENERATED by scripts/mocap/bake-dance.mjs from motion capture. Don't edit: re-bake.
// docs/proposals/mocap-clips.md, "Dancing". Each clip is \`n\` frames round a loop of \`beats\` beats, as int16s (base64,
// little-endian) in 1/${Q} of a radian or a metre: actor-dance.js DANCE_BONES' angles, each foot (FOOT_CH, its degrees in
// hundreds), then the weight on the left, the hips' place (x, z) and their height.
//
// The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF
// EIA-0196217. BVH conversion by Bruce Hahne (cgspeed.com). Retargeted, looped and slowed.
export const MOCAP_DANCES = ${JSON.stringify(baked, null, 1)};
`;
fs.writeFileSync(OUT, body);
console.log(`dance bake: ${baked.length} clip(s), ${(body.length / 1024).toFixed(1)} KB -> ${path.relative(ROOT, OUT)}`);
