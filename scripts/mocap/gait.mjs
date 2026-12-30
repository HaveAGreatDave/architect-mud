// A CAPTURED GAIT, baked as where the feet go and not as leg angles (docs/proposals/mocap-clips.md, "A gait").
//
// bake.mjs calls bakeGait for each walk and run. The steps:
//
//   1. Contacts. A foot is down while its heel or its ball is near the floor and hardly moving over it.
//   2. Cycles, right strike to right strike, each scored on how straight it goes, how even it is and how near the
//      wanted speed. The best few are kept, not one.
//   3. The capture went round a small floor, so a cycle bends: its heading is unwound evenly from one end to the other.
//      Then the kept cycles go the same way, have their drift taken off, are lined up on their contacts
//      (strike and toe-off of each foot) and averaged, turns as quaternions. One step's accident averages out and
//      what this walk always does stays, the difference between the left side and the right included.
//      (Most of that difference is only the way round the floor they were going, so `evenOut` takes most of it off.)
//   4. The feet. Through a stance a foot is a place on the floor, a heading and how far it's pitched, on the figure's
//      own shoe; through a swing it's the ankle's path and the foot's turn. The legs aren't kept: actor-mocap.js
//      solves them from the feet, so a planted foot is planted whatever the stride, the way or the hips are doing.
//   5. Everything above the legs, the hips' travel and the knees' turn are kept as a few harmonics of the cycle, so
//      the loop closes by itself and the capture's jitter is gone.
import { poseBvh, mul3, tr3, app3, rx3, ry3 } from './bvh.mjs';
import { massOf, PUSH } from './balance.mjs';

export const HARMONICS = 10, N_STANCE = 16, N_SWING = 20;
export const UPPER = ['pelvis', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
const GRID = 120;   // phases the average is worked out at
const DEG = Math.PI / 180;

// ── Quaternions, only here ─────────────────────────────────────────────────────────────────────────
function quat(R) {
  const t = R[0] + R[4] + R[8];
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); return [s / 4, (R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s]; }
  if (R[0] > R[4] && R[0] > R[8]) { const s = 2 * Math.sqrt(1 + R[0] - R[4] - R[8]); return [(R[7] - R[5]) / s, s / 4, (R[1] + R[3]) / s, (R[2] + R[6]) / s]; }
  if (R[4] > R[8]) { const s = 2 * Math.sqrt(1 + R[4] - R[0] - R[8]); return [(R[2] - R[6]) / s, (R[1] + R[3]) / s, s / 4, (R[5] + R[7]) / s]; }
  const s = 2 * Math.sqrt(1 + R[8] - R[0] - R[4]); return [(R[3] - R[1]) / s, (R[2] + R[6]) / s, (R[5] + R[7]) / s, s / 4];
}
const qn = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const nlerp = (a, b, u) => { const s = qdot(a, b) < 0 ? -1 : 1; return qn(a.map((v, i) => v + (s * b[i] - v) * u)); };
const mat = ([w, x, y, z]) => [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
const wrap = (x) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
const smooth = (x) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };

// ── Angles that don't jump ─────────────────────────────────────────────────────────────────────────
// The figure's angles (Rz·Rx·Ry) have a pole where x is a quarter turn, which is a runner's elbow and a raised arm: there
// y and z spin against each other and read straight off the turn they jump. So a bone's angles are followed round the
// cycle instead: each frame's are the ones that make its turn, moved as little as can be from the frame before's (damped
// least squares: LAG says how much of a turn is given up to keep them still, which only near the pole is any). Twice
// round, so the end meets the start.
const LAG = 0.05;
const rot3 = ([x, y, z]) => { const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z); return [cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy, sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy, -cx * sy, sx, cx * cy]; };
function followed(turns, euler) {
  const e0 = euler(turns[0]), alt = [Math.PI - e0[0], e0[1] + Math.PI, e0[2] + Math.PI].map(wrap), size = (e) => Math.abs(e[1]) + Math.abs(e[2]);
  let e = size(alt) < size(e0) ? alt : e0;
  const out = [];
  for (let lap = 0; lap < 3; lap++) for (let g = 0; g < turns.length; g++) {
    const was = e.slice(), T = turns[g];
    for (let it = 0; it < 6; it++) {
      const R = rot3(e), J = [0, 1, 2].map((j) => { const d = e.slice(); d[j] += 1e-5; const Q = rot3(d); return Q.map((v, i) => (v - R[i]) / 1e-5); });
      // (JᵀJ + LAG²) d = Jᵀ(T - R) - LAG²(e - was)
      const A = J.map((a, i) => J.map((b, j) => a.reduce((x, v, q) => x + v * b[q], 0) + (i === j ? LAG * LAG : 0))), b = J.map((a, i) => a.reduce((x, v, q) => x + v * (T[q] - R[q]), 0) - LAG * LAG * (e[i] - was[i]));
      const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]), D = det(A);
      e = e.map((v, j) => v + det(A.map((row, i) => row.map((x, q) => (q === j ? b[i] : x)))) / D);
    }
    if (lap === 2) out.push(e.slice());
  }
  return out;
}

// AN ELBOW IS A HINGE. A bent forearm's angles sit right on that pole, and going round it they wind up a whole turn. So the
// upper arm is turned about its own length until the forearm bends straight ahead of it, and the forearm is then only its
// bend (x) and its twist (y), which has no pole. How far to turn is ill put when the arm's nearly straight, so it's
// averaged over the cycle nearby, by how bent the arm is. Changes each frame's upper arm in `G`; returns the forearm's angles.
const STRAIGHT = 0.2;
function hinged(G, s) {
  const n = G.length, U = 'uarm' + s, F = 'farm' + s, v = G.map((g) => app3(mul3(tr3(g[U]), g[F]), [0, -1, 0]));
  let was = null;
  return G.map((_, g) => {
    let x = 0, z = 0;
    for (let d = -12; d <= 12; d++) { const q = v[(g + d + n) % n], k = Math.exp(-(d * d) / 50); x += q[0] * k; z += q[2] * k; }
    // (12.5 is the weights' sum: an arm bent less than about STRAIGHT is left mostly as it was)
    const t = Math.atan2(x, Math.max(0, z) + 12.5 * STRAIGHT);
    G[g][U] = mul3(G[g][U], ry3(t));
    const L = mul3(tr3(G[g][U]), G[g][F]), d = app3(L, [0, -1, 0]), bend = -Math.atan2(d[2], -d[1]), c = Math.cos(-bend), q = Math.sin(-bend);
    const R = mul3([1, 0, 0, 0, c, -q, 0, q, c], L);
    let y = Math.atan2(R[2], R[8]);
    if (was !== null) y -= 2 * Math.PI * Math.round((y - was) / (2 * Math.PI));
    was = y;
    G[g][F] = mul3(G[g][U], rot3([bend, y, 0]));
    return [bend, y, 0];
  });
}

// HOW THEY HOLD THEMSELVES. The performers watched the floor of a small room, 27 degrees down at a run with the trunk
// bent 22 over the hips and the pelvis tipped 13; people in a street stand up and look where they're going. So on average
// over the cycle the pelvis tips no further ahead than `tilt` degrees, the chest leans no further than `lean` and the head
// looks no further down than `look`, or up than LOOK_UP. Everything on top of the average is kept. Turns the frames of `G`
// (each bone's turn in the world); returns what was taken off.
const LEAN = 0.022, FOLLOW = 0.03, OVERLAP = 0.535;   // metres, metres, and a share of the cycle
const LOOK_UP = -8, pitched = (R) => Math.atan2(R[7], R[4]) / DEG;
function posture(G, lean, look, tilt) {
  const mean = (b) => G.reduce((s, g) => s + pitched(g[b]), 0) / G.length, by = (b, d) => { const R = rx3(d * DEG); for (const g of G) g[b] = mul3(R, g[b]); };
  const dc = Math.min(0, lean - mean('chest')), dp = Math.min(0, tilt - mean('pelvis'));
  // (the small of the back goes half with each, so it's no more bent than it was)
  if (dp) by('pelvis', dp);
  if (dc || dp) by('spine', (dc + dp) / 2);
  if (dc) { for (const b of ['chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR']) by(b, dc); }
  const h = mean('head'), dh = Math.max(LOOK_UP, Math.min(look, h)) - h;
  if (dh) { by('neck', dh / 2); by('head', dh); }
  return { pelvis: Math.round(dp), chest: Math.round(dc), head: Math.round(dh) };
}

// ── Contacts ───────────────────────────────────────────────────────────────────────────────────────
// Whether each foot is down, frame by frame, from its heel and its ball (metres). `V` is the capture's usual speed.
function contacts(P, N, k, fps, V) {
  const out = {};
  for (const s of ['Left', 'Right']) {
    const pts = P.map((q) => {
      const A = q.p[q.J[s + 'Ankle']], R = q.R[q.J[s + 'Ankle']], T = q.p[q.J[s + 'Toe']], h = app3(R, [0, -9.7, -5]);
      return [[A[0] + h[0], A[1] + h[1], A[2] + h[2]], T].map((v) => v.map((x) => x * k));
    });
    // each point's own floor: low in its range, since the capture's floor isn't quite level or quite at zero
    const floor = [0, 1].map((j) => { const y = pts.map((p) => p[j][1]).sort((a, b) => a - b); return y[Math.floor(N * 0.04)]; });
    const lim = Math.max(0.4, 0.3 * V), on = new Uint8Array(N);
    for (let f = 1; f < N - 1; f++) for (let j = 0; j < 2; j++) {
      const a = pts[f - 1][j], b = pts[f + 1][j], sp = (Math.hypot(b[0] - a[0], b[2] - a[2]) * fps) / 2;
      if (sp < lim && pts[f][j][1] < floor[j] + 0.045) on[f] = 1;
    }
    // a flicker of a few frames either way isn't a step
    const fill = (v, most) => { for (let f = 0; f < N;) { let g = f; while (g < N && on[g] === on[f]) g++; if (on[f] === v && g - f <= most && f > 0 && g < N) for (let i = f; i < g; i++) on[i] = 1 - v; f = g; } };
    fill(0, 3); fill(1, 4);
    out[s] = on;
  }
  return out;
}

// ── Cycles ─────────────────────────────────────────────────────────────────────────────────────────
// `way`: the way they go off the way they face, radians, positive to their left (0 ahead, π back, ±π/2 sideways).
function cycles(P, C, N, k, fps, way) {
  const hip = P.map((q) => q.p[q.J.Hips].map((x) => x * k));
  const edge = (on, v) => { const e = []; for (let f = 1; f < N; f++) if (on[f] === v && on[f - 1] !== v) e.push(f); return e; };
  const rs = edge(C.Right, 1), ro = edge(C.Right, 0), ls = edge(C.Left, 1), lo = edge(C.Left, 0);
  const next = (e, f) => e.find((x) => x > f);
  const head = (a, b) => Math.atan2(hip[b][0] - hip[a][0], hip[b][2] - hip[a][2]);
  // which way the body faces, averaged over a stretch: the chest and the pelvis together
  const face = (a, b) => { let x = 0, z = 0; for (let f = a; f <= b; f++) for (const j of ['Hips', 'Chest4']) { const R = P[f].R[P[f].J[j]]; x += R[2]; z += R[8]; } return Math.atan2(x, z); };
  const out = [];
  for (let i = 0; i + 1 < rs.length; i++) {
    const a = rs[i], b = rs[i + 1], L = b - a;
    if (L < 0.4 * fps || L > 2.4 * fps || a < fps / 2 || b + fps / 2 >= N) continue;
    const r1 = next(ro, a), l0 = next(ls, a), l1 = l0 && next(lo, l0);
    if (!(r1 < b && l0 < b && l1 < b + L)) continue;
    if (ls.filter((x) => x > a && x < b).length !== 1) continue;
    const dist = Math.hypot(hip[b][0] - hip[a][0], hip[b][2] - hip[a][2]), speed = (dist * fps) / L, h = head(a, b), m = a + (L >> 1);
    if (speed < 0.2) continue;
    const off = wrap(h - face(a, b) - way), hf = Math.round(fps / 3);
    // how much the way they go turns through the cycle: from the middle of the first half to the middle of the second,
    // twice over, measured over whole steps either side so a hip's sway isn't read as a turn
    const q0 = Math.max(0, a - (L >> 1)), q1 = Math.min(N - 1, b + (L >> 1)), bend = wrap(head(m, q1) - head(q0, m)), turn = Math.abs(bend);
    const v0 = (Math.hypot(hip[a + hf][0] - hip[a - hf][0], hip[a + hf][2] - hip[a - hf][2]) * fps) / (2 * hf), v1 = (Math.hypot(hip[b + hf][0] - hip[b - hf][0], hip[b + hf][2] - hip[b - hf][2]) * fps) / (2 * hf);
    out.push({ a, b, L, T: L / fps, speed, heading: h, bend, turn, even: Math.abs(v1 - v0) / speed, off: Math.abs(off), dR: (r1 - a) / L, sL: (l0 - a) / L, dL: (l1 - l0) / L });
  }
  return out;
}

// ── The bake ───────────────────────────────────────────────────────────────────────────────────────
// c: { name, lean, look and tilt (posture above, degrees), tall (metres the hips ride higher than the performer's), way = 0, fast = 0.5 (the quantile of the straight cycles' speeds to aim for), keep = 6 }.
// K: { scale, MAP, ARM_OF, A_ARM, CAL, euler, BONES, B, ankleAt (actor-plant.js footPivot), soleLow(pitch, roll, u) the shoe's lowest point under the ankle at `u` of a swing }
export function bakeGait(c, bvh, K, [from, to]) {
  const { scale: k, MAP, ARM_OF, A_ARM, CAL, euler, BONES, B, REST } = K;
  const N = to - from, fps = Math.round(1 / bvh.dt), way = c.way || 0, J = bvh.byName;
  const P = Array.from({ length: N }, (_, f) => ({ ...poseBvh(bvh, f + from), J }));
  const sp = []; for (let f = 15; f + 15 < N; f += 10) { const a = P[f - 15].p[J.Hips], b = P[f + 15].p[J.Hips]; sp.push((Math.hypot(b[0] - a[0], b[2] - a[2]) * k * fps) / 30); }
  sp.sort((a, b) => a - b);
  const C = contacts(P, N, k, fps, sp[Math.floor(sp.length * 0.6)]);
  const all = cycles(P, C, N, k, fps, way).filter((q) => q.off < (c.offMost ?? 0.6));
  const straight = all.filter((q) => q.turn < (c.turnMost ?? 0.9) && q.even < 0.35);
  if (straight.length < 3) throw new Error(`${c.name}: only ${straight.length} good cycles of ${all.length}`);
  const speeds = straight.map((q) => q.speed).sort((a, b) => a - b), aim = speeds[Math.floor((speeds.length - 1) * (c.fast ?? 0.5))];
  // near the wanted speed, straight, even, and with contacts like the others' (a stumble isn't the walk)
  const med = (f) => { const v = straight.map(f).sort((a, b) => a - b); return v[v.length >> 1]; };
  const mR = med((q) => q.dR), mS = med((q) => q.sL), mL = med((q) => q.dL);
  for (const q of straight) q.score = q.turn / 0.4 + q.even / 0.2 + (4 * Math.abs(q.speed - aim)) / aim + (Math.abs(q.dR - mR) + Math.abs(q.sL - mS) + Math.abs(q.dL - mL)) / 0.08;
  const kept = straight.sort((x, y) => x.score - y.score).slice(0, c.keep ?? 6), nk = kept.length;
  const mean = (f) => kept.reduce((s, q) => s + f(q), 0) / nk;
  const ev = { dR: mean((q) => q.dR), sL: mean((q) => q.sL), dL: mean((q) => q.dL), T: mean((q) => q.T) };
  const stride = mean((q) => q.speed * q.T);

  // the phases where something lands or leaves, in order, so each cycle's clock can be bent onto the average's
  const marks = (e) => { const m = [[0, 0], [e.dR % 1, 1], [e.sL % 1, 2], [(e.sL + e.dL) % 1, 3]]; return m; };
  const order = marks(ev).slice().sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const lineUp = (q) => {
    const m = marks(q), M = marks(ev), A = [...order.map((i) => M[i][0]), 1], Q = [...order.map((i) => m[i][0]), 1];
    for (let i = 1; i < Q.length; i++) if (!(Q[i] > Q[i - 1])) return (p) => p;   // (in another order: left as it is)
    return (p) => { let i = 0; while (i < A.length - 2 && p > A[i + 1]) i++; return Q[i] + ((Q[i + 1] - Q[i]) * (p - A[i])) / Math.max(1e-6, A[i + 1] - A[i]); };
  };
  // every bone's turn in the world, the hips and both ankles, at each phase of the grid, averaged
  const names = Object.keys(MAP), sumQ = Array.from({ length: GRID }, () => names.map(() => [0, 0, 0, 0])), hipAt = Array.from({ length: GRID }, () => [0, 0, 0]);
  const ankAt = { L: Array.from({ length: GRID }, () => [0, 0, 0]), R: Array.from({ length: GRID }, () => [0, 0, 0]) };
  for (const q of kept) {
    const hip0 = P[q.a].p[J.Hips], bend = lineUp(q);
    // THE BEND UNWOUND: the cycle's path is an arc turning `q.bend`, so each frame is stood in a frame of its own that goes
    // round that arc at an even speed, and its place is measured from there. `D`: how far they went, straight.
    const D = q.speed * q.T, arc = (x) => { const w = q.bend, h0 = q.heading - w / 2; if (Math.abs(w) < 1e-3) return [Math.sin(q.heading) * D * x, Math.cos(q.heading) * D * x]; const rad = D / (2 * Math.sin(w / 2)); return [rad * (Math.cos(h0) - Math.cos(h0 + w * x)), rad * (Math.sin(h0 + w * x) - Math.sin(h0))]; };
    const at = (f) => {
      const S = P[f], x = (f - q.a) / q.L, Y = ry3(-(q.heading + q.bend * (x - 0.5) - way)), O = arc(x);
      return {
        q: names.map((b) => { let G = mul3(Y, S.R[J[MAP[b]]]); if (ARM_OF[b]) G = mul3(G, A_ARM[ARM_OF[b]]); if (CAL[b]) G = mul3(G, CAL[b]); return quat(G); }),
        p: ['Hips', 'LeftAnkle', 'RightAnkle'].map((j) => app3(Y, [(S.p[J[j]][0] - hip0[0]) * k - O[0], S.p[J[j]][1] * k, (S.p[J[j]][2] - hip0[2]) * k - O[1]])),
      };
    };
    const A = at(q.a), Z = at(q.b), gone = [Z.p[0][0] - A.p[0][0], Z.p[0][1] - A.p[0][1], Z.p[0][2] - A.p[0][2]];
    for (let g = 0; g < GRID; g++) {
      const x = bend(g / GRID), f = q.a + x * q.L, f0 = Math.min(q.b - 1, Math.floor(f)), u = f - f0, X = at(f0), W = at(f0 + 1);
      names.forEach((b, i) => {
        let r = nlerp(X.q[i], W.q[i], u);
        // what the end of the cycle misses its start by, taken off a share at a time, half before and half after
        const m = nlerp(A.q[i], Z.q[i], x), s = nlerp(A.q[i], Z.q[i], 0.5);
        r = quat(mul3(mul3(mat(s), tr3(mat(m))), mat(r)));
        const S = sumQ[g][i], sg = qdot(S, r) < 0 ? -1 : 1;
        for (let j = 0; j < 4; j++) S[j] += sg * r[j];
      });
      // (and what the hips miss their start by, the same way)
      const T = [gone[0] * x, gone[1] * x, gone[2] * x];
      // A foot ends the cycle somewhere else in its step than it began by more than the hips do. That's taken up while it's
      // in the air, never while it stands. (Left, a foot jumped up to 11 cm in the middle of its swing, where the cycle joins.)
      const put = (o, i) => {
        let shut = 0;
        if (i) { const d = i === 1 ? ev.dL : ev.dR, off = ((i === 1 ? ev.sL : 0) + d) % 1, p = g / GRID; shut = smooth((((p - off) % 1) + 1) % 1 / (1 - d)) - (p < off ? 1 : 0); }
        for (let j = 0; j < 3; j++) o[g][j] += (X.p[i][j] + (W.p[i][j] - X.p[i][j]) * u - T[j] - (Z.p[i][j] - A.p[i][j] - gone[j]) * shut) / nk;
      };
      put(hipAt, 0); put(ankAt.L, 1); put(ankAt.R, 2);
    }
  }
  const G = sumQ.map((row) => Object.fromEntries(names.map((b, i) => [b, mat(qn(row[i]))])));
  const held = posture(G, c.lean ?? 5, c.look ?? 6, c.tilt ?? 5);
  // the hips' own average place across and along is the middle of the figure (the feet are measured from the same)
  const mid = [0, 1, 2].map((j) => hipAt.reduce((s, h) => s + h[j], 0) / GRID);
  for (const A of [hipAt, ankAt.L, ankAt.R]) for (const v of A) { v[0] -= mid[0]; v[2] -= mid[2]; }
  // the capture's hips are a little wider than the figure's: the feet come in by as much
  const inset = Math.abs(bvh.joints[J.LeftHip].offset[0]) * k - BONES[B.thighL][2][0];

  // ── the feet ──
  const ev2 = { R: { at: 0, d: ev.dR }, L: { at: ev.sL, d: ev.dL } };
  const lerpAt = (A, p) => { const x = (((p % 1) + 1) % 1) * GRID, i = Math.floor(x) % GRID, u = x - Math.floor(x), a = A[i], b = A[(i + 1) % GRID]; return a.map((v, j) => v + (b[j] - v) * u); };
  const footQ = { L: G.map((g) => quat(g.footL)), R: G.map((g) => quat(g.footR)) };
  const turnAt = (s, p) => { const x = (((p % 1) + 1) % 1) * GRID, i = Math.floor(x) % GRID; return mat(nlerp(footQ[s][i], footQ[s][(i + 1) % GRID], x - Math.floor(x))); };
  const headingOf = (R) => Math.atan2(R[2], R[8]), pitchOf = (R) => Math.asin(Math.max(-1, Math.min(1, -R[5]))) / DEG;   // toe down is positive
  const dirX = Math.sin(way), dirZ = Math.cos(way), feet = {}, seen = {};
  let up = 0, upN = 0;
  for (const s of ['L', 'R']) {
    const e = ev2[s], sg = s === 'L' ? 1 : -1, S = [];
    for (let i = 0; i <= 60; i++) { const u = i / 60, p = e.at + u * e.d, R = turnAt(s, p), A = lerpAt(ankAt[s], p); S.push({ u, A: [A[0] - sg * inset, A[1], A[2]], h: headingOf(R), e: pitchOf(R) }); }
    // flat, this foot reads this far off level: the sensor's zero, not the foot (a gait on its toes says so: `toes`)
    const still = S.filter((q) => q.u > 0.3 && q.u < 0.5), zero = c.toes ? 0 : still.reduce((x, q) => x + q.e, 0) / still.length;
    for (const q of S) q.e -= zero;
    const h = still.reduce((x, q) => x + wrap(q.h), 0) / still.length;
    seen[s] = { S, h, zero };
    for (const q of S) if (q.u > 0.15 && q.u < 0.55) { up += q.A[1] - K.ankleAt(q.e)[0]; upN++; }
  }
  // the floor: where the figure's own shoe, pitched as the feet are, puts the ankles while they stand flat (its foot is
  // shorter than the performer's, so with the heel well up its ankle is lower than theirs, and that isn't the floor)
  const lift = up / upN;
  // THE LEGS AS THEY WERE HELD (a walk ahead). Feet alone don't make a walk: the figure's foot is shorter than a performer's
  // and rolls on a stiffer shoe, so its ankles came out 13 to 18 cm from where theirs were as they pushed off, the hips were
  // let down till both legs reached, and everybody walked in a half crouch: 20 to 25 degrees of knee all through the stance,
  // where the capture has 8 to 13 and so does a person (Winter 1991). What you see of a walk is its knees, so:
  //   - the hips ride where the leg that's carrying them has the performer's own bend at the knee (`ride`). They're highest
  //     over a leg that's nearly straight and lowest between steps, which is the rise and fall a walk has;
  //   - a leg in the air swings by the performer's thigh and shin and not by where their ankle was (`legged`).
  const thighAt = (g, s) => app3(G[g].pelvis, BONES[B['thigh' + s]][2]);
  const SHIN = BONES[B.shinL][2], FOOT = BONES[B.footL][2], bendAt = (g, s) => { const a = app3(G[g]['thigh' + s], SHIN), b = app3(G[g]['shin' + s], FOOT); return { reach: Math.hypot(a[0] + b[0], a[1] + b[1], a[2] + b[2]), a, b }; };
  let ride = null;
  const rideOn = (stances) => {
    // (each leg carries from its strike till the other has landed, handing over as the weight does)
    ride = Array.from({ length: GRID }, (_, g) => {
      let y = 0, ws = 0;
      for (const s of ['L', 'R']) {
        const e = ev2[s], o = ev2[s === 'L' ? 'R' : 'L'], q = (((g / GRID - e.at) % 1) + 1) % 1;
        if (q >= e.d) continue;
        const u = q / e.d, both = Math.max(0.02, (((o.at - e.at) % 1) + 1) % 1);
        const w = smooth(q / Math.max(0.06, o.d - (((e.at - o.at) % 1) + 1) % 1)) * (1 - smooth((q - both) / Math.max(0.06, e.d - both)));
        const H = holds[s], pitch = stances[s][Math.min(N_STANCE - 1, Math.round(u * (N_STANCE - 1)))], [ay, dz] = K.ankleAt(pitch), T = thighAt(g, s), back = stride * e.d * (0.5 - u);
        const dx = H.x + Math.sin(H.h) * dz - hipAt[g][0] - T[0], z = H.z + H.go + back + Math.cos(H.h) * dz - hipAt[g][2] - T[2], r = Math.min(LEGS * 0.9985, bendAt(g, s).reach);
        y += (w + 1e-4) * (ay + Math.sqrt(Math.max(0.01, r * r - dx * dx - z * z)) - T[1]); ws += w + 1e-4;
      }
      return y / ws;
    });
  };
  // The back leg's heel comes up as far as its own bend asks for, over the end of the stance: the performer's pitch alone,
  // on a shorter foot, left the leg locked straight as it should have been folding into the push.
  const heelUp = (stance, s, e) => {
    const H = holds[s];
    let was = 0;
    for (let i = 0; i < N_STANCE; i++) {
      const u = i / (N_STANCE - 1), x = (((e.at + u * e.d) % 1) + 1) % 1 * GRID, g = Math.floor(x) % GRID, n = (g + 1) % GRID, w = x - Math.floor(x);
      if (u < 0.6) { was = stance[i]; continue; }
      const mix = (f) => f(g) + (f(n) - f(g)) * w, T = [0, 1, 2].map((j) => mix((q) => thighAt(q, s)[j])), hx = mix((q) => hipAt[q][0]), hy = mix((q) => ride[q]), hz = mix((q) => hipAt[q][2]), r = mix((q) => bendAt(q, s).reach), back = stride * e.d * (0.5 - u);
      let best = stance[i];
      for (let p = stance[i]; p < stance[i] + 22; p += 0.5) {
        const [ay, dz] = K.ankleAt(p);
        best = p;
        if (Math.hypot(H.x + Math.sin(H.h) * dz - hx - T[0], ay - hy - T[1], H.z + H.go + back + Math.cos(H.h) * dz - hz - T[2]) <= r) break;
      }
      was = stance[i] = Math.max(stance[i] + (best - stance[i]) * smooth((u - 0.6) / 0.2), was);
    }
  };
  const LEGS = Math.hypot(...SHIN) + Math.hypot(...FOOT);
  const legged = (raw, s, e, stance, ank) => {
    for (const q of raw) {
      const x = ((((e.at + e.d + q.u * (1 - e.d)) % 1) + 1) % 1) * GRID, i = Math.floor(x) % GRID, w = x - Math.floor(x);
      const at = (g) => { const T = thighAt(g, s), { a, b } = bendAt(g, s); return [hipAt[g][0] + T[0] + a[0] + b[0], ride[g] + T[1] + a[1] + b[1], hipAt[g][2] + T[2] + a[2] + b[2]]; };
      const A = at(i), Z = at((i + 1) % GRID);
      q.p = A.map((v, j) => v + (Z[j] - v) * w);
    }
  };
  const holds = {};
  for (const s of ['L', 'R']) {
    const e = ev2[s], { S, h } = seen[s], travel = stride * e.d;
    // the foothold: where the foot stands flat, half way through its stance, as the best fit to the capture's own
    const flat = S.filter((q) => q.u > 0.1 && q.u < 0.6);
    let x = 0, z = 0;
    for (const q of flat) { const dz = K.ankleAt(q.e)[1], back = travel * (q.u - 0.5); x += (q.A[0] - Math.sin(h) * dz + dirX * back) / flat.length; z += (q.A[2] - Math.cos(h) * dz + dirZ * back) / flat.length; }
    holds[s] = { x, z, h, d: e.d };
  }
  // THE FOOT LEAVES WHEN IT CAN'T FOLLOW ANY MORE. A performer rolls right up over the tips of their toes, the ankle 19 cm off
  // the floor; the figure's shoe turns about its ball and gets to 13. Held down through that last twelfth of the stance it
  // trailed 10 cm behind where their foot was, and it counted as weight that far back (THE WEIGHT, below). So a walk's stance
  // ends where the foothold stops following the capture, and the foot leaves from there. Both feet still have to overlap.
  const legs = !way && ev.dR + ev.dL > 1;
  if (legs) for (const s of ['L', 'R']) {
    const e = ev2[s], H = holds[s], S = seen[s].S, travel = stride * e.d, T = [];
    let end = 1;
    for (const q of S) if (q.u > 0.7) { const [ay, dz] = K.ankleAt(q.e); if (Math.hypot(q.A[1] - lift - ay, q.A[2] - H.z - travel * (0.5 - q.u) - Math.cos(H.h) * dz) < FOLLOW) end = q.u; }
    const d = Math.max(Math.min(e.d, OVERLAP), e.d * end), k = d / e.d;
    for (let i = 0; i <= 60; i++) { const x = i * k, a = Math.min(59, Math.floor(x)); T.push({ u: i / 60, e: S[a].e + (S[a + 1].e - S[a].e) * (x - a) }); }
    H.z += 0.5 * stride * (e.d - d); H.d = e.d = d; seen[s].S = T;
  }
  // THE WEIGHT OVER THE FEET (balance.mjs). The performers were always speeding up or pulling up in a small room, and stood
  // up straight (posture) their hips still ran on ahead of their feet: 14 cm at the rushed walk, a body falling over. A
  // steady walk's weight averages over where the floor pushes, so the feet go ahead until it does.
  const mass = G.reduce((s, g, i) => s + massOf(g, hipAt[i])[2], 0) / GRID;
  const push = ['L', 'R'].reduce((s, f) => s + holds[f].d * (holds[f].z + Math.cos(holds[f].h) * PUSH.step), 0) / (holds.L.d + holds.R.d), off = (mass - push) * (c.over ?? 1);
  // A walk ahead is left up to LEAN of it, which is as much as anybody has: every centimetre the feet go ahead of where the
  // performer had them is one more in front at the strike and one less behind at the push, and that reads as sitting back.
  const ahead = legs ? Math.sign(off) * Math.max(0, Math.abs(off) - LEAN) : off;
  if (legs) {
    for (const s of ['L', 'R']) holds[s].go = ahead;
    rideOn(Object.fromEntries(['L', 'R'].map((s) => [s, Array.from({ length: N_STANCE }, (_, i) => seen[s].S[Math.round((i / (N_STANCE - 1)) * 60)].e)])));
  }
  for (const s of ['L', 'R']) {
    const e = ev2[s], sg = s === 'L' ? 1 : -1, { S, zero } = seen[s], { x, h } = holds[s], z = holds[s].z + ahead, travel = stride * e.d;
    // The heel comes up by how far behind the hips the foot has got, not by the clock: gone ahead, it gets there later, so its
    // pitch is read that much earlier toward the end of the stance (the landing keeps its own time). Left on the clock, the
    // heel was right up with the foot still near under them, and the back leg folded where it should be long.
    const late = way || legs ? 0 : Math.max(0, Math.min(0.3, ((c.late ?? 1) * ahead) / travel));
    const stance = Array.from({ length: N_STANCE }, (_, i) => { const u = i / (N_STANCE - 1); return S[Math.round((u - late * smooth(u / 0.6)) * 60)].e; });
    if (legs) heelUp(stance, s, e);
    // the swing: the ankle's path and the foot's turn, eased at both ends onto the stance it leaves and the one it meets
    const ank = (u) => { const [ay, dz] = K.ankleAt(u ? stance[N_STANCE - 1] : stance[0]), b = travel * (0.5 - u); return [x + dirX * b + Math.sin(h) * dz, ay, z + dirZ * b + Math.cos(h) * dz]; };
    const raw = Array.from({ length: N_SWING }, (_, i) => {
      const u = i / (N_SWING - 1), p = e.at + e.d + u * (1 - e.d), A = lerpAt(ankAt[s], p), R = turnAt(s, p), eu = [pitchOf(R) - zero, wrap(headingOf(R)), Math.atan2(R[3], R[4]) / DEG];
      return { u, p: [A[0] - sg * inset, A[1] - lift, A[2] + ahead], e: eu[0], h: eu[1], r: eu[2] };
    });
    if (legs) legged(raw, s, e, stance, ank);
    const d0 = ank(1).map((v, j) => v - raw[0].p[j]), d1 = ank(0).map((v, j) => v - raw[N_SWING - 1].p[j]);
    const E0 = [stance[N_STANCE - 1] - raw[0].e, h - raw[0].h, -raw[0].r], E1 = [stance[0] - raw[N_SWING - 1].e, h - raw[N_SWING - 1].h, -raw[N_SWING - 1].r];
    const swing = raw.map((q) => {
      const w = smooth(q.u), t = 1 - smooth(q.u / 0.4), v = smooth((q.u - 0.6) / 0.4);
      const o = { p: q.p.map((y, j) => y + d0[j] * (1 - w) + d1[j] * w), e: q.e + E0[0] * t + E1[0] * v, h: q.h + E0[1] * t + E1[1] * v, r: q.r + E0[2] * t + E1[2] * v };
      // (never reaching further ahead than it lands: a foot flung past its own strike pulled the hips down after it)
      if (legs && q.u > 0.5) o.p[2] = Math.min(o.p[2], ank(0)[2] + 0.004);
      return o;
    });
    // never through the floor: the shoe's lowest point at least on it, with a little to spare in the middle
    let raised = 0;
    swing.forEach((q, i) => {
      const u = i / (N_SWING - 1), low = K.soleLow(q.e, q.r, u) + q.p[1], want = 0.012 * Math.sin(Math.PI * u);
      if (i && i < N_SWING - 1 && low < want) { q.p[1] += want - low; raised = Math.max(raised, want - low); }
    });
    feet[s] = { at: e.at, d: e.d, x, z, h, stance, swing, zero, raised, moved: Math.hypot(...d0) };
  }

  // ── the rest: local turns, the hips, and how far each thigh is turned about its own length (where the knee points) ──
  const chan = Array.from({ length: UPPER.length * 3 + 5 }, () => new Float64Array(GRID));
  const elbow = { farmL: hinged(G, 'L'), farmR: hinged(G, 'R') };
  const parts = UPPER.map((b) => { if (elbow[b]) return elbow[b]; const par = BONES[B[b]][1]; return followed(G.map((g) => (par < 0 ? g[b] : mul3(tr3(g[BONES[par][0]]), g[b]))), euler); });
  let was = null;
  for (let g = 0; g < GRID; g++) {
    const row = parts.flatMap((v) => v[g]);
    row.push(hipAt[g][0], (legs ? ride[g] : hipAt[g][1] - lift) - REST[B.pelvis][1] + (c.tall || 0), hipAt[g][2]);
    for (const s of ['L', 'R']) row.push(euler(mul3(tr3(G[g].pelvis), G[g]['thigh' + s]))[1]);
    if (was) for (let j = 0; j < row.length; j++) if (j > 35) row[j] -= 2 * Math.PI * Math.round((row[j] - was[j]) / (2 * Math.PI));
    was = row;
    row.forEach((v, j) => { chan[j][g] = v; });
  }
  // (each angle's average within half a turn of nothing)
  for (let j = 0; j < 38; j++) if (j < 33 || j > 35) { const m = 2 * Math.PI * Math.round(chan[j].reduce((x, v) => x + v, 0) / GRID / (2 * Math.PI)); for (let g = 0; g < GRID; g++) chan[j][g] -= m; }
  // a0, a1, b1, a2, b2 …: the first few harmonics, as least squares gives them on an even grid
  const coef = [];
  let left = 0;
  for (const v of chan) {
    const o = [v.reduce((s, x) => s + x, 0) / GRID];
    for (let n = 1; n <= HARMONICS; n++) { let a = 0, b = 0; for (let g = 0; g < GRID; g++) { const w = (2 * Math.PI * n * g) / GRID; a += (v[g] * Math.cos(w) * 2) / GRID; b += (v[g] * Math.sin(w) * 2) / GRID; } o.push(a, b); }
    for (let g = 0; g < GRID; g++) { let y = o[0]; for (let n = 1; n <= HARMONICS; n++) { const w = (2 * Math.PI * n * g) / GRID; y += o[2 * n - 1] * Math.cos(w) + o[2 * n] * Math.sin(w); } left = Math.max(left, Math.abs(y - v[g])); }
    coef.push(...o);
  }
  const f3 = (x) => +x.toFixed(3);
  const info = {
    held, ahead: f3(ahead),
    cycles: `${nk} of ${straight.length} good, ${all.length} in all`, speed: f3(stride / ev.T), aim: f3(aim), fastest: f3(speeds[speeds.length - 1]), stride: f3(stride), T: f3(ev.T), turnDeg: f3(mean((q) => q.turn) / DEG),
    duty: [f3(ev.dL), f3(ev.dR)], strikeL: f3(ev.sL), air: f3(Math.max(0, 1 - ev.dR - ev.dL)), harmonicsLeft: f3(left), floor: f3(lift),
    feet: Object.fromEntries(['L', 'R'].map((s) => [s, { x: f3(feet[s].x), z: f3(feet[s].z), h: f3(feet[s].h / DEG), zero: f3(feet[s].zero), strike: f3(feet[s].stance[0]), off: f3(feet[s].stance[N_STANCE - 1]), raised: f3(feet[s].raised), moved: f3(feet[s].moved) }])),
  };
  return { name: c.name, kind: 'gait', way, dur: ev.T, stride, coef, feet, info };
}

// A gait's arms swapped for another's (`O`, baked from its own right foot's strike as this is), swung `swing` times as far
// from the shoulder; `share` of them, the rest its own.
export function withArms(C, O, swing = 1, share = 1) {
  const NC = 2 * HARMONICS + 1, coef = C.coef.slice();
  UPPER.forEach((b, i) => {
    if (!/^(uarm|farm|hand)/.test(b)) return;
    for (let j = i * 3; j < i * 3 + 3; j++) for (let n = 0; n < NC; n++) { const v = O.coef[j * NC + n] * (n && j === i * 3 && b.startsWith('uarm') ? swing : 1); coef[j * NC + n] += (v - coef[j * NC + n]) * share; }
  });
  return { ...C, coef };
}

// ── The two sides ──────────────────────────────────────────────────────────────────────────────────
// A baked gait in a mirror: left for right, going the other way if it goes sideways, and started from what is now the
// right foot's strike.
export function mirrored(C) {
  const D = C.feet.L.at, NC = 2 * HARMONICS + 1, coef = new Array(C.coef.length);
  const put = (to, from, sign) => {
    const a = C.coef.slice(from * NC, from * NC + NC);
    coef[to * NC] = sign * a[0];
    for (let n = 1; n <= HARMONICS; n++) { const w = 2 * Math.PI * n * D, c = Math.cos(w), s = Math.sin(w), x = a[2 * n - 1], y = a[2 * n]; coef[to * NC + 2 * n - 1] = sign * (x * c + y * s); coef[to * NC + 2 * n] = sign * (y * c - x * s); }
  };
  const other = (b) => (/[LR]$/.test(b) ? b.slice(0, -1) + (b.endsWith('L') ? 'R' : 'L') : b);
  UPPER.forEach((b, i) => { const j = UPPER.indexOf(other(b)); put(i * 3, j * 3, 1); put(i * 3 + 1, j * 3 + 1, -1); put(i * 3 + 2, j * 3 + 2, -1); });
  put(33, 33, -1); put(34, 34, 1); put(35, 35, 1); put(36, 37, -1); put(37, 36, -1);
  const flip = (f) => ({ ...f, at: (((f.at - D) % 1) + 1) % 1, x: -f.x, h: -f.h, swing: f.swing.map((q) => ({ p: [-q.p[0], q.p[1], q.p[2]], e: q.e, h: -q.h, r: -q.r })) });
  return { ...C, way: Math.abs(Math.sin(C.way)) > 0.5 ? -C.way : C.way, coef, feet: { L: flip(C.feet.R), R: flip(C.feet.L) } };
}
// A gait with `k` of the difference between its sides taken off (1: the same step on each): mixed with its mirror, or for
// one that goes sideways with the mirror of the same gait going the other way (`M`).
export function evenOut(C, M, k) {
  const w = k / 2, mix = (a, b) => a + (b - a) * w, turn = (a, b) => a + wrap(b - a) * w;
  const foot = (a, b) => ({ ...a, at: mix(a.at, b.at), d: mix(a.d, b.d), x: mix(a.x, b.x), z: mix(a.z, b.z), h: turn(a.h, b.h), stance: a.stance.map((v, i) => mix(v, b.stance[i])),
    swing: a.swing.map((q, i) => { const o = b.swing[i]; return { p: q.p.map((v, j) => mix(v, o.p[j])), e: mix(q.e, o.e), h: turn(q.h, o.h), r: mix(q.r, o.r) }; }) });
  return { ...C, dur: mix(C.dur, M.dur), stride: mix(C.stride, M.stride), coef: C.coef.map((v, i) => mix(v, M.coef[i])), feet: { L: foot(C.feet.L, M.feet.L), R: { ...foot(C.feet.R, M.feet.R), at: 0 } } };
}
