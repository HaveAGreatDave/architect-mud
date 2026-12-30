// FEET HELD THROUGH A CHANGE. A clip plants its own feet, but a change of clip is the new clip with the gap from the old
// one laid on it and sprung away (client/shared/inertia.js), and while that gap closes a planted foot slides by as much
// as is left of it. So the feet are solved once more after the change, on the pose as it's about to be drawn:
//
//   - in a captured gait, which says which feet are down (actor-gait-mocap.js `feet`), a foot that comes down stays on the
//     spot it came down on until the gait picks it up, whatever the change is still doing to the legs above it. In the
//     air what's left goes away fast, where nobody can see it as a slide;
//   - coming to a stop, the feet are brought in one after the other: the one that was in the air first, then the one
//     that was carrying them, each picked up and put down, as anybody stops. (A runner can stop with both in the air: the
//     one that waits its turn comes down first, over `land` seconds, and waits on the floor.)
//
// The body gives a little: the hips come down for a leg that can't reach, but by no more than `drop` and no faster than
// `sink` metres a second. Past that the foot is picked up early, up to `clear`, so it leaves the floor and isn't dragged
// along it (`peel`, metres a second, at the most when it's all they're stood on). Two-bone IK, by actor-plant.js replant. docs/proposals/mocap-clips.md.

export const FOOT_LOCK = { on: true, drop: 0.06, sink: 0.6, half: 0.05, land: 0.12, step: 0.3, after: 0.22, lift: 0.055, clear: 0.06, peel: 0.5, most: 0.45 };
if (typeof globalThis !== 'undefined') globalThis.__footLock = FOOT_LOCK;

const SIDES = ['L', 'R'], smooth = (x) => { const u = x < 0 ? 0 : x > 1 ? 1 : x; return u * u * (3 - 2 * u); };

export const lockState = () => ({ L: { down: false, up: 0, o: [0, 0], e: [0, 0, 0] }, R: { down: false, up: 0, o: [0, 0], e: [0, 0, 0] }, mode: null, seq: null, drop: 0 });
const quiet = (st) => st.drop < 1e-3 && SIDES.every((s) => Math.hypot(...st[s].e) < 1e-3);

// K = { fk, B, replant, LEG, sole } (actor3d.js; `sole` is figure.js figureSole's points)
export function footLock(K) {
  const { fk, B, replant, LEG } = K;
  // the sole's points off the ankle (the back of the shoe) and off the ball (the front of it), [y, z]
  const HEEL = [], TOES = [], [, ty, tz] = K.toe, ay = K.ankle;
  for (const [z, y] of K.sole) (z > tz ? TOES : HEEL).push(z > tz ? [y - (ay + ty), z - tz] : [y - ay, z]);
  const lowest = (M, pts) => { let l = Infinity; for (const [y, z] of pts) l = Math.min(l, M[13] + M[5] * y + M[9] * z); return l; };
  const ankles = (P) => { const W = fk(P), at = (b) => [W[b][12], W[b][13], W[b][14]]; return { L: at(B.footL), R: at(B.footR), hL: at(B.thighL), hR: at(B.thighR), bL: at(B.toeL), bR: at(B.toeR),
    lL: Math.min(lowest(W[B.footL], HEEL), lowest(W[B.toeL], TOES)), lR: Math.min(lowest(W[B.footR], HEEL), lowest(W[B.toeR], TOES)) }; };
  // how far the hips would have to come down for foot `s` to be at T
  const short = (A, s, T) => { const h = A['h' + s], d = LEG * LEG * 0.998 - (T[0] - h[0]) ** 2 - (T[2] - h[2]) ** 2; return Math.max(0, h[1] - T[1] - Math.sqrt(Math.max(0, d))); };

  // P: the pose about to be drawn (changed in place). was: the clip's own, before the change was laid on it.
  // st: this person's lockState. stand: it's a standing clip, whose feet stay where they are.
  return function hold(P, was, st, dt, stand = false) {
    if (!FOOT_LOCK.on || !(dt >= 0) || dt > 0.25) { Object.assign(st, lockState()); return P; }
    const gait = !!was.feet, came = st.mode, near = () => { let d = 0; for (const b of ['pelvis', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(P.r[B[b] * 3 + k] - was.r[B[b] * 3 + k])); return d; };
    st.mode = gait ? 'gait' : stand ? 'stand' : null;
    if (!st.mode) { Object.assign(st, lockState()); return P; }
    if (stand && !gait && came !== 'gait' && !st.seq) { if (quiet(st)) return P; }
    // (nothing left of a change and nothing held: the clip's own feet are right)
    if (gait && came === 'gait' && quiet(st) && near() < 0.004) { for (const s of SIDES) { st[s].down = was.feet[s]; st[s].o[0] = st[s].o[1] = 0; } return P; }

    const A0 = ankles(was), A1 = ankles(P), fade = Math.pow(0.5, dt / FOOT_LOCK.half);
    if (gait) {
      st.seq = null;
      for (const s of SIDES) {
        // (by the ball of the foot: that's what a planted foot turns about as its heel comes up)
        const f = st[s], a0 = A0['b' + s], a1 = A1['b' + s];
        if (was.feet[s]) {
          if (!f.down) { f.o = [a1[0] + f.e[0] - a0[0], a1[2] + f.e[2] - a0[2]]; const d = Math.hypot(...f.o); if (d > FOOT_LOCK.most) f.o = f.o.map((x) => (x * FOOT_LOCK.most) / d); }
          f.e = [a0[0] + f.o[0] - a1[0], f.e[1] + (A0['l' + s] - A1['l' + s] - f.e[1]) * (1 - fade), a0[2] + f.o[1] - a1[2]];
        } else for (let k = 0; k < 3; k++) f.e[k] *= fade;
        f.down = was.feet[s];
      }
    } else {
      if (came === 'gait') {
        // stopping: the foot in the air comes in first; both down, the one further from its place
        const o = {}; for (const s of SIDES) o[s] = [0, 1, 2].map((k) => A1[s][k] + st[s].e[k] - A0[s][k]);
        const far = (s) => Math.hypot(o[s][0], o[s][2]), first = st.L.down !== st.R.down ? (st.L.down ? 'R' : 'L') : far('L') > far('R') ? 'L' : 'R';
        st.seq = { t: 0, first, o };
      }
      if (st.seq) {
        const q = st.seq;
        q.t += dt;
        for (const s of SIDES) {
          const o = q.o[s], u = (q.t - (s === q.first ? 0 : FOOT_LOCK.after)) / FOOT_LOCK.step, w = 1 - smooth(u), wy = s === q.first ? w : Math.min(w, 1 - smooth(q.t / FOOT_LOCK.land)), d = Math.hypot(o[0], o[2]);
          const up = u > 0 && u < 1 ? Math.min(FOOT_LOCK.lift, d * 0.3) * Math.sin(Math.PI * u) : 0;
          for (let k = 0; k < 3; k++) st[s].e[k] = A0[s][k] + o[k] * (k === 1 ? wy : w) + (k === 1 ? up : 0) - A1[s][k];
          st[s].down = false;
        }
        if (q.t > FOOT_LOCK.after + FOOT_LOCK.step) st.seq = null;
      } else for (const s of SIDES) for (let k = 0; k < 3; k++) st[s].e[k] *= fade;
    }

    // no part of a shoe through the floor, however the change has it turned
    for (const s of SIDES) st[s].e[1] = Math.max(st[s].e[1], Math.min(0, A0['l' + s]) - A1['l' + s]);

    // no further than the legs go with the hips let down a little
    const move = {};
    for (const s of SIDES) {
      const e = st[s].e, T = (k) => [A1[s][0] + e[0] * k, A1[s][1] + e[1], A1[s][2] + e[2] * k], most = Math.max(Math.min(FOOT_LOCK.drop, st.drop + FOOT_LOCK.sink * dt), short(A1, s, A1[s]));
      if (short(A1, s, T(1)) > most) {
        let a = 0, b = 1;
        for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (short(A1, s, T(m)) > most) b = m; else a = m; }
        // (what it's let go by it's picked up for, a little, so it's a foot leaving early and not one dragged)
        const go = Math.hypot(e[0], e[2]) * (1 - a);
        // (the only one on the floor goes up no faster than `peel`: the body's stood on its lowest sole, so picked up all at
        // once it dropped the whole body 17 mm in a frame and put it back in the next, setting off round a sharp corner)
        if (st[s].down) e[1] = Math.max(e[1], Math.min(FOOT_LOCK.clear, st[s].up += st[s === 'L' ? 'R' : 'L'].down ? go * 1.5 : Math.min(go * 1.5, FOOT_LOCK.peel * dt)));
        st[s].o[0] += e[0] * (a - 1); st[s].o[1] += e[2] * (a - 1); e[0] *= a; e[2] *= a;
      } else if (!st[s].down) st[s].up = 0;
      move[s] = e;
    }
    // the hips come down as a leg needs, and back up over a few frames however suddenly it stops needing it
    const need = Math.max(...SIDES.map((s) => short(A1, s, [0, 1, 2].map((k) => A1[s][k] + move[s][k]))));
    st.drop = Math.max(need, st.drop * fade);
    if (quiet(st)) return P;
    const from = { r: P.r.slice(), root: P.root.slice() };
    P.root[1] -= st.drop;
    return replant(P, from, SIDES, move);
  };
}
