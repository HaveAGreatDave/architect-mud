// CAPTURED GAITS: a walk or a run baked from motion capture as where its feet go (scripts/mocap/gait.mjs), posed here.
//
// The bake keeps no leg angles. A foot on the floor is a foothold (a place, a heading, and how far it's pitched through
// the stance) that goes back under the body at the walk's own speed; a foot in the air is its captured path. The hips
// and everything above them are a few harmonics of the cycle. Each frame the legs are solved from the hips to the
// feet by two-bone IK, the knee turned as the capture's was. So:
//
//   - a planted foot is planted exactly, rolling from heel to ball on the figure's own shoe;
//   - the step can be shorter or longer than the capture's (`sk`), and the feet still land and stay;
//   - the walk can go any way: ahead, back and sideways are each captured, and a way between two is the two mixed as
//     footholds and paths, not as leg angles, so nothing slides in the mix either;
//   - where a leg would be too short for its foot the hips come down, softly, until it isn't.
//
// Pure: a pose is a function of the clip, the phase, the way and the stride. docs/proposals/mocap-clips.md.

import { strideStyle, styleBody } from './actor-gait-style.js';

export const HARM = 10, N_ST = 16, N_SW = 20;      // as scripts/mocap/gait.mjs bakes them
export const N_COEF = 38 * (2 * HARM + 1), N_FOOT = 5 + N_ST + 6 * N_SW;
const Q = 1 / 10000, DEG = Math.PI / 180, TAU = 2 * Math.PI, NC = 2 * HARM + 1;
const smooth = (x) => { const u = x < 0 ? 0 : x > 1 ? 1 : x; return u * u * (3 - 2 * u); };
// How much of a heel-up foot's bend its toes take through a swing: all of it as the foot leaves (they were flat on the
// floor), none in the air, all again as it lands.
export const swingToe = (u) => 1 - smooth(u / 0.35) + smooth((u - 0.85) / 0.15);
// Where the ankle is over its foothold with the foot pitched `e` degrees: { height, how far ahead }, as actor-plant.js
// footPivot gives it, but with the heel up the foot turns about the joint the toes bend at and not the pad under it. The
// toes then lie dead flat and still from the moment the heel leaves until they do, however hard the foot pushes off. (About
// the pad, the joint swings, and a foot pushed off at 60 degrees drew its toes back and put them 9 mm through the floor.)
export function gaitAnkle(ankleAt, ball) {
  const H = ankleAt(0)[0], by = ball[1], bz = ball[2];
  return (e) => {
    if (e <= 0) return ankleAt(e);
    const c = Math.cos(e * DEG), s = Math.sin(e * DEG);
    return [H + by - (c * by - s * bz), bz - (s * by + c * bz)];
  };
}

// One baked clip read out of its int16s: the harmonics, and each foot { at, d, x, z, h, stance, swing }.
export function readGait(c, a) {
  const feet = {};
  let o = N_COEF;
  for (const s of ['L', 'R']) {
    feet[s] = { at: a[o] * Q, d: a[o + 1] * Q, x: a[o + 2] * Q, z: a[o + 3] * Q, h: a[o + 4] * Q, st: o + 5, sw: o + 5 + N_ST };
    o += N_FOOT;
  }
  // the highest the hips get: what a shorter step's lesser drop is taken from
  let top = -Infinity;
  for (let i = 0; i < 48; i++) { let v = a[34 * NC]; for (let n = 1; n <= HARM; n++) v += a[34 * NC + 2 * n - 1] * Math.cos((TAU * n * i) / 48) + a[34 * NC + 2 * n] * Math.sin((TAU * n * i) / 48); if (v > top) top = v; }
  return { a, feet, top: top * Q, stride: c.stride, sx: Math.sin(c.way), sz: Math.cos(c.way), way: c.way };
}

// a value along an evenly spaced row, on a Catmull-Rom curve held at its ends
function along(a, o, n, step, u) {
  const x = Math.max(0, Math.min(1, u)) * (n - 1), i = Math.min(n - 2, Math.floor(x)), t = x - i;
  const b = a[o + i * step], c = a[o + (i + 1) * step], p = i ? a[o + (i - 1) * step] : 2 * b - c, d = i < n - 2 ? a[o + (i + 2) * step] : 2 * c - b;
  return (b + 0.5 * t * (c - p + t * (2 * p - 5 * b + 4 * c - d + t * (3 * (b - c) + d - p)))) * Q;
}

// K = { newPose, setR, zeroR, fk, B, legTo, footTo, ankleAt, LEG, BALL, UPPER } (actor3d.js, actor-plant.js's planter)
export function gaitPoser(K) {
  const { newPose, setR, zeroR, fk, B, legTo, footTo, LEG, UPPER } = K, ankleAt = gaitAnkle(K.ankleAt, K.BALL);
  const cs = new Float64Array(NC), ch = new Float64Array(38);

  // mix: [[gait, weight], …], weights summing to 1. o: { sk (the stride's scale), h (the hips turned this much to walk a
  // diagonal), run (a longer step is mostly longer in the air, as a runner's is: each foot is down for less of it, and
  // its heel comes up higher behind: the performers, in a small room, hardly raised theirs) }
  return function pose(mix, p, o = {}) {
    const sk = o.sk ?? 1, turn = o.h || 0, dk = o.run && sk > 1 ? Math.pow(sk, -0.7) : 1, kick = o.run ? 1.3 + 0.4 * Math.max(0, sk - 1) : 1, P = newPose(), ph = ((p % 1) + 1) % 1;
    // the harmonics
    cs[0] = 1;
    for (let n = 1; n <= HARM; n++) { cs[2 * n - 1] = Math.cos(TAU * n * ph); cs[2 * n] = Math.sin(TAU * n * ph); }
    ch.fill(0);
    for (const [g, w] of mix) for (let j = 0; j < 38; j++) { let v = 0; const at = j * NC; for (let n = 0; n < NC; n++) v += g.a[at + n] * cs[n]; ch[j] += v * Q * w; }
    for (let b = 0; b < UPPER.length; b++) { const i = B[UPPER[b]] * 3; for (let k = 0; k < 3; k++) P.r[i + k] = ch[b * 3 + k]; }
    const ct = Math.cos(turn), st = Math.sin(turn);
    // how this person walks it, and this stride of theirs (actor-gait-style.js): before the feet, so the legs are solved to it.
    // (`at`: the phase uncut, which says which stride this is)
    const own = o.style ? strideStyle(o.at == null ? { ...o.style, loose: 0 } : o.style, o.seed || 0, o.at ?? p) : null, X = [0, 0];
    if (turn) {
      // the hips turned toward the way they go, and the trunk back against them, so the chest stays where they face
      P.r[B.pelvis * 3 + 1] += turn; P.r[B.spine * 3 + 1] -= 0.55 * turn; P.r[B.chest * 3 + 1] -= 0.45 * turn;
    }
    // (a longer step carries the hips further with it, and a shorter one less)
    // (and between steps they drop by the square of it, as anything on two legs does)
    let top = 0;
    if (sk < 1 && !o.run) for (const [g, w] of mix) top += g.top * w;
    P.root[0] = ch[33] * ct + ch[35] * sk * st; P.root[1] = sk < 1 && !o.run ? top - (top - ch[34]) * sk * sk : ch[34]; P.root[2] = -ch[33] * st + ch[35] * sk * ct;

    if (own) styleBody(P, ph, own, (b, k) => B[b] * 3 + k, (b) => { let v = 0; for (const [g, w] of mix) v += g.a[UPPER.indexOf(b) * 3 * NC] * Q * w; return v; });

    // the feet
    const F = {};
    for (const s of ['L', 'R']) {
      let at = 0, d = 0;
      for (const [g, w] of mix) { at += g.feet[s].at * w; d += g.feet[s].d * w * dk; }
      const q = (((ph - at) % 1) + 1) % 1, down = q < d, u = down ? q / d : (q - d) / (1 - d);
      // where they put this foot, a little off the last one: kept while it's down, and changed for the next in the air
      if (own) {
        const n = Math.round((o.at ?? p) - at - q), sg = s === 'L' ? 1 : -1, A = own.foot(s, n), Z = down ? A : own.foot(s, n + 1), w = down ? 0 : smooth(u);
        X[0] = sg * own.width + A[0] + (Z[0] - A[0]) * w; X[1] = sg * own.toe + A[1] + (Z[1] - A[1]) * w;
      }
      // where it stands at the ends of its stance, for the swing to leave and meet
      let e = 0, h = 0, r = 0, x = 0, z = 0, y = 0, e0 = 0, e1 = 0, hs = 0, fx = 0, fz = 0, bx = 0, bz = 0;
      for (const [g, w] of mix) {
        const f = g.feet[s];
        hs += f.h * w; fx += f.x * w; fz += f.z * w; bx += g.stride * d * sk * g.sx * w; bz += g.stride * d * sk * g.sz * w;
        if (down) e += along(g.a, f.st, N_ST, 1, u) * 100 * w;
        else {
          e += along(g.a, f.sw + 3, N_SW, 6, u) * 100 * w; h += along(g.a, f.sw + 4, N_SW, 6, u) * w; r += along(g.a, f.sw + 5, N_SW, 6, u) * 100 * w;
          // the captured path, along the way it goes, scaled as the stance is: how far a foot swings past the hips is how far
          // it's carried back under them. (Scaled with the stride, a run's leg reached half a metre ahead and locked: the
          // extra of a long running step is the body's flight.)
          const sx = along(g.a, f.sw, N_SW, 6, u) - f.x, sz = along(g.a, f.sw + 2, N_SW, 6, u) - f.z, al = sx * g.sx + sz * g.sz, more = al * (d * sk / f.d - 1);
          x += (sx + g.sx * more) * w; z += (sz + g.sz * more) * w; y += along(g.a, f.sw + 1, N_SW, 6, u) * w * kick;
          e0 += (g.a[f.st + N_ST - 1] * Q * 100) * w; e1 += (g.a[f.st] * Q * 100) * w;
        }
      }
      let toe = 0;
      if (down) {
        const [ay, dz] = ankleAt(e);
        fx += X[0]; hs += X[1];
        h = hs; y = ay; x = fx + bx * (0.5 - u) + Math.sin(h) * dz; z = fz + bz * (0.5 - u) + Math.cos(h) * dz;
        toe = e > 0 ? -e : 0;
      } else {
        // (the ends are the mixed stance's own, whatever the mix did to them: eased on, nothing at all for one gait as captured)
        fx += X[0]; hs += X[1]; h += X[1];
        const end = (E, b) => { const [ay, dz] = ankleAt(E); return [bx * b + Math.sin(hs) * dz, ay, bz * b + Math.cos(hs) * dz]; };
        const a0 = end(e0, -0.5), a1 = end(e1, 0.5), w = smooth(u);
        let s0x = 0, s0y = 0, s0z = 0, s1x = 0, s1y = 0, s1z = 0;
        for (const [g, wt] of mix) {
          const f = g.feet[s], A = (i, j) => g.a[f.sw + i * 6 + j] * Q, L = N_SW - 1;
          const run = (i) => { const sx = A(i, 0) - f.x, sz = A(i, 2) - f.z, al = sx * g.sx + sz * g.sz, more = al * (d * sk / f.d - 1); return [sx + g.sx * more, A(i, 1) * kick, sz + g.sz * more]; };
          const n0 = run(0), n1 = run(L);
          s0x += n0[0] * wt; s0y += n0[1] * wt; s0z += n0[2] * wt; s1x += n1[0] * wt; s1y += n1[1] * wt; s1z += n1[2] * wt;
        }
        x += (a0[0] - s0x) * (1 - w) + (a1[0] - s1x) * w; y += (a0[1] - s0y) * (1 - w) + (a1[1] - s1y) * w; z += (a0[2] - s0z) * (1 - w) + (a1[2] - s1z) * w;
        x += fx; z += fz;
        toe = e > 0 ? -e * swingToe(u) : 0;
      }
      F[s] = { x: x * ct + z * st, y, z: -x * st + z * ct, h: h + turn, e, r, toe, down };
    }

    // The hips no higher than both legs reach, soft where the two take turns. Both, all the way round: with the foot in
    // the air let off, a leg locked straight for the last third of its swing and the foot dropped onto the floor at the
    // strike, and the knee let go of straight at three times a person's speed.
    let W = fk(P);
    // (`kk` is how soft. Where both legs just reach, the hips give up kk·ln 3 for nothing: at a centimetre that was ten degrees
    // of knee in every walk, all the way round. A run's knees are bent and turn faster, and keep it.)
    const kk = o.run ? 0.01 : 0.0035, reach = LEG * (o.run ? 0.997 : 0.9985), need = (s) => {
      const f = F[s], T = W[B['thigh' + s]], dx = f.x - T[12], dz = f.z - T[14];
      return f.y + Math.sqrt(Math.max(0.01, reach * reach - dx * dx - dz * dz)) - T[13];
    };
    const a = need('L'), b = need('R'), over = -kk * Math.log(Math.exp(-a / kk) + Math.exp(-b / kk) + 1);
    P.root[1] += over;
    W = fk(P);
    for (const s of ['L', 'R']) {
      const f = F[s];
      for (const n of ['thigh', 'shin', 'foot', 'toe']) zeroR(P, n + s);
      const shin = legTo(P, W[B['thigh' + s]], s, [f.x, f.y, f.z], ch[s === 'L' ? 36 : 37]);
      footTo(P, s, shin, f.h, f.e, f.r);
      if (f.toe) setR(P, 'toe' + s, f.toe * DEG, 0, 0);
    }
    P.feet = { L: F.L.down, R: F.R.down };
    return P;
  };
}
