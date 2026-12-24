// CAPTURED DANCING: the Cherry Pit's dances off motion capture (mocap-dances.js, baked by scripts/mocap/bake-dance.mjs), with
// the feet and the hand on the pole solved as she's posed. docs/proposals/mocap-clips.md, "Dancing".
//
//   - A captured dance keeps the body and where the feet go, not the legs. A planted ball is one point for as long as it's
//     down and plant() (actor-plant.js) solves the legs to it, so the hips go wherever the capture took them over feet
//     that don't slide.
//   - At the pole (poleSway, poleGroove) it's the same body a step back from the pole with the right hand on it: the arm is
//     solved to one point on the pole every frame (reachArm), so the hand stays put while the rest of her dances under it.
//     gl/figure-reach.js polePlan closes the fingers round it.
//   - The hand-written moves take a share of a capture's movement on top of their own (groove): what the pelvis, the spine and
//     the head do either side of their average, on the same beat, with the feet solved back to where the move had them
//     (actor-plant.js replant). A sine wave moves every joint alike; this puts back what a body does between.
//
// Every clip is still a pure function of its phase. Generic: nothing here knows whose club it is.

export const DANCE_BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
// a foot: the ball's place, how far it's off the floor, the heel up (degrees) and the toe out (degrees)
export const FOOT_CH = ['x', 'z', 'lift', 'heel', 'turn'];
export const DANCE_WIDTH = DANCE_BONES.length * 3 + 2 * FOOT_CH.length + 4;

const Q = 1 / 8000, NA = DANCE_BONES.length * 3, NF = FOOT_CH.length;
const wrap01 = (p) => ((p % 1) + 1) % 1;
function decode(b64) {
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(u8.buffer);
}
const cr = (a, b, c, d, u) => b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
// a curve that never goes past the values either side of it (Fritsch and Carlson's tangents): a planted foot's place is the
// same number for frames on end, and a curve that overshot at each end of that would nudge the foot along the floor
const tan = (l, r) => (l * r <= 0 ? 0 : (2 * l * r) / (l + r));
function mono(a, b, c, d, u) {
  const m0 = tan(b - a, c - b), m1 = tan(c - b, d - c), v = u * u, w = v * u;
  return b * (2 * w - 3 * v + 1) + m0 * (w - 2 * v + u) + c * (3 * v - 2 * w) + m1 * (w - v);
}

// a baked dance read at a phase: { r: every bone's angles, L, R: its feet, weight, dx, dz, y (how high her hips are) }
export function danceReader(c) {
  let data = null;
  return (p) => {
    data ||= decode(c.data);
    const w = DANCE_WIDTH, x = wrap01(p) * c.n, i1 = Math.floor(x) % c.n, u = x - Math.floor(x), i0 = (i1 + c.n - 1) % c.n, i2 = (i1 + 1) % c.n, i3 = (i1 + 2) % c.n;
    const at = (j, f) => f(data[i0 * w + j], data[i1 * w + j], data[i2 * w + j], data[i3 * w + j], u) * Q;
    const r = new Float64Array(NA);
    for (let j = 0; j < NA; j++) r[j] = at(j, cr);
    const foot = (o) => ({ ball: true, x: at(o, mono), z: at(o + 1, mono), lift: Math.max(0, at(o + 2, mono)), heel: 100 * at(o + 3, mono), turn: 100 * at(o + 4, mono) });
    const e = NA + 2 * NF;
    return { r, L: foot(NA), R: foot(NA + NF), weight: at(e, cr), dx: at(e + 1, cr), dz: at(e + 2, cr), y: at(e + 3, cr) };
  };
}

// ── The solving. K is actor3d.js's own rig, so this file has no copy of it: { newPose, plant, replant, B, BONES, fk, setR, zeroR }
export function dancer(K) {
  const { newPose, plant, replant, B, BONES, fk, setR, zeroR } = K;
  const len = (b) => Math.hypot(...BONES[B[b]][2]), UP = len('farmL'), FORE = len('handL'), TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k, ease = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  // 3×3s, row-major; a bone's own turn is Rz·Rx·Ry, as fk builds it
  const mul = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
  const tr = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]], rot = (m) => [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const app = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
  const turnOf = (x, y, z) => { const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z); return mul([cz, -sz, 0, sz, cz, 0, 0, 0, 1], mul([1, 0, 0, 0, cx, -sx, 0, sx, cx], [cy, 0, sy, 0, 1, 0, -sy, 0, cy])); };
  // the angles of a turn, whichever of the two ways of saying it is nearer `was`
  function anglesNear(R, was) {
    const e = [Math.asin(clamp(R[7], -1, 1)), Math.atan2(-R[6], R[8]), Math.atan2(-R[1], R[4])], on = (v) => v.map((x, i) => x - TAU * Math.round((x - was[i]) / TAU));
    const a = on(e), b = on([Math.PI - e[0], e[1] + Math.PI, e[2] + Math.PI]), d = (v) => v.reduce((s, x, i) => s + Math.abs(x - was[i]), 0);
    return d(a) <= d(b) ? a : b;
  }
  const put = (P, b, R) => { const i = B[b] * 3, a = anglesNear(R, [P.r[i], P.r[i + 1], P.r[i + 2]]); P.r[i] = a[0]; P.r[i + 1] = a[1]; P.r[i + 2] = a[2]; };

  // AN ARM SOLVED TO A POINT: the wrist put at `T` (metres, her frame), or as near as the arm reaches, by `k` of the way from where it
  // is. The elbow stays on the side it was bent to, so the arm looks as the clip had it. The hand keeps the turn it had in the room.
  function reachArm(P, s, T, k = 1) {
    if (!(k > 0.001)) return P;
    const W = fk(P), at = (b) => { const m = W[B[b + s]]; return [m[12], m[13], m[14]]; }, S = at('uarm'), E = at('farm'), H = at('hand'), Rh = rot(W[B['hand' + s]]);
    const to = [mix(H[0], T[0], k), mix(H[1], T[1], k), mix(H[2], T[2], k)], v = sub(to, S), raw = Math.hypot(...v) || 1e-6, d = clamp(raw, Math.abs(UP - FORE) + 0.02, (UP + FORE) * 0.995), u = v.map((x) => x / raw);
    let e = sub(E, S);
    e = sub(e, u.map((x) => x * dot(e, u)));
    if (Math.hypot(...e) < 0.004) e = [s === 'L' ? 0.8 : -0.8, -0.55, -0.25].map((x, i, a) => x - u[i] * dot(a, u));
    e = unit(e);
    const a = (UP * UP + d * d - FORE * FORE) / (2 * d), h = Math.sqrt(Math.max(0, UP * UP - a * a));
    const El = [0, 1, 2].map((i) => u[i] * a + e[i] * h), Wr = u.map((x) => x * d), d1 = unit(El), d2 = unit(sub(Wr, El));
    // the upper arm along d1 with its front the way the forearm goes, so the elbow's a hinge
    const front = unit(sub(d2, d1.map((x) => x * dot(d1, d2)))), y = d1.map((x) => -x), x = cross(y, front);
    const Ru = [x[0], y[0], front[0], x[1], y[1], front[1], x[2], y[2], front[2]], bend = Math.acos(clamp(dot(d1, d2), -1, 1));
    const Rf = mul(Ru, turnOf(-bend, 0, 0));
    put(P, 'uarm' + s, mul(tr(rot(W[B.chest])), Ru));
    zeroR(P, 'farm' + s); setR(P, 'farm' + s, -bend, 0, 0);
    put(P, 'hand' + s, mul(tr(Rf), Rh));
    return P;
  }

  // ── A captured dance as a clip. o: { near: how much of its steps and travel, z: how far back she stands, head: how much of the
  // neck's and the head's movement (she holds the room's eye), hand: where the right hand is held ([x, y, z], on the pole) }
  function captured(read, o = {}) {
    const { near = 1, z = 0, head = 0.55, hand = null } = o;
    return (p) => {
      const q = read(p), P = newPose();
      DANCE_BONES.forEach((b, j) => { const k = b === 'neck' || b === 'head' ? head : 1; setR(P, b, q.r[j * 3] * k, q.r[j * 3 + 1] * k, q.r[j * 3 + 2] * k); });
      const foot = (f) => ({ ...f, x: f.x * near, z: f.z * near + z });
      plant(P, { L: foot(q.L), R: foot(q.R) }, { weight: q.weight, shift: 0, dx: q.dx * near, dz: q.dz * near + z, y: q.y, heels: true });
      if (hand) { for (const b of ['uarmR', 'farmR', 'handR']) zeroR(P, b); setR(P, 'uarmR', -2.5, 0.14, -0.08); setR(P, 'farmR', -0.4, 0, 0); setR(P, 'handR', -0.17, 0, 0); reachArm(P, 'R', hand); }
      return P;
    };
  }

  // ── A share of a capture's movement on a hand-written move (fn), which lasts `beats`. o: { k: how much, pole: her pole ({ x, z }) when
  // the move is one of the pole's own, hips: false to leave the hips alone (kneeling) }
  const LAID = [['spine', 1], ['chest', 1], ['neck', 0.5], ['head', 0.5]];
  function groove(fn, beats, read, loopBeats, o = {}) {
    const { k = 0.4, pole = null, hips = true } = o, N = 48;
    let mean = null;
    const averages = () => { const m = { r: new Float64Array(15), dx: 0, dz: 0 }; for (let i = 0; i < N; i++) { const q = read(i / N); for (let j = 0; j < 15; j++) m.r[j] += q.r[j] / N; m.dx += q.dx / N; m.dz += q.dz / N; } return m; };
    return (p) => {
      mean ||= averages();
      const P = fn(p), q = read((p * beats) / loopBeats), off = (b) => { const j = DANCE_BONES.indexOf(b) * 3; return [0, 1, 2].map((a) => (q.r[j + a] - mean.r[j + a]) * k); };
      const was = { r: P.r.slice(), root: P.root.slice() }, W0 = pole ? fk(was) : null;
      for (const [b, w] of LAID) { const v = off(b); setR(P, b, v[0] * w, v[1] * w, v[2] * w); }
      if (hips) {
        // the hips turned in their own frame, whichever way she's facing, and moved along it; then the feet back where they were
        const v = off('pelvis'), i = B.pelvis * 3, R = turnOf(P.r[i], P.r[i + 1], P.r[i + 2]), m = app(R, [(q.dx - mean.dx) * k, 0, (q.dz - mean.dz) * k]);
        put(P, 'pelvis', mul(R, turnOf(v[0], v[1], v[2])));
        P.root[0] += m[0]; P.root[2] += m[2];
        replant(P, was, ['L', 'R']);
      }
      // a hand that was at the pole is put back where it was on it
      if (pole) for (const s of ['L', 'R']) { const h = W0[B['hand' + s]], d = Math.hypot(h[12] - pole.x, h[14] - pole.z); reachArm(P, s, [h[12], h[13], h[14]], 1 - ease((d - 0.2) / 0.2)); }
      return P;
    };
  }
  return { reachArm, captured, groove };
}
