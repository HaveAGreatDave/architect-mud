// AT THE POLE: a dancer's body kept out of her pole, and pressed against it where she means it to be.
//
// A dancer stands a quarter of a metre behind her pole (plugins/roomstage polePostsOf), a chrome rod 24 mm round
// (gl/room-fittings.js stage, runway), and her clips (actor3d.js poleHold…) are joint angles. Joint angles know nothing
// of the pole, so before this the hips rolled through it, the head went through it in a body roll and a free hand
// swept through it in a dance. A check of the close-up figure through every clip she dances there found the pole's
// axis inside the body in all of them.
//
// So the pose is solved against the pole after the clip has set it, on the clip's own bones:
//
//   - The body is the figure's own surface: a cloud of its points with their normals (cloudOf, off the figure she's
//     drawn with), skinned on the pose. For each part of her (the hips, the waist, the chest, the head, each arm, each
//     leg) and each hand's breadth of height, the point nearest the pole's axis says how far the axis is from her
//     surface, and on which side of it: in front of a point whose normal faces it, it's outside her; behind it, it's
//     inside. That's a signed distance, which a nearest-vertex test alone can't give: the pole can be inside her waist
//     with no vertex near it.
//   - Too close, the part is moved away along that point's normal by what it's short. The chest and the head bend
//     away about the spine's joints; the hips move as a whole and the legs on the floor are solved back to where their
//     ankles were, so no foot slides; a free arm turns at the shoulder and a free leg at the hip.
//   - A clip says which of her it means to have on the pole (`touch`, actor3d.js POLE_TOUCH): those parts are brought
//     in until they press it, by PRESS. The rest are only kept off it.
//   - What's left inside by up to PRESS is the flesh giving: gl/figure-hd.js flattens any vertex inside the pole onto
//     its surface (uPole), so where she presses it the pole doesn't go into her and she doesn't hover off it.
//
// Her hands on the pole aren't this file's: gl/figure-reach.js polePlan closes them round it with GRIPS.pole. Only a
// hand that isn't holding is kept off it here.
//
// Every length is metres in her own frame (+x her left, +y up, +z ahead), the frame her clips are in.

import { FIGURE_BONES, FIGURE_XBONES, FIG_SLOT } from './figure.js';

// The pole where she dances at it: on her midline, POLE.z ahead of her, POLE.r round, from the floor to POLE.top.
export const POLE = Object.freeze({ x: 0, z: 0.25, r: 0.024, top: 3.1 });
// How far into the pole a part pressing it goes: the flesh giving, which the shader shows as flattening.
export const PRESS = 0.006;

const NB = FIGURE_BONES.length;
const BONE_NAMES = [...FIGURE_BONES.map((b) => b[0]), ...FIGURE_XBONES.map((x) => x.name)];
// a grown bone (a collarbone, a held prop's) is its nearest clip bone here: the clip's bones are all the pose has
const MAIN = BONE_NAMES.map((_, i) => { let j = i; while (j >= NB) j = BONE_NAMES.indexOf(FIGURE_XBONES[j - NB].parent); return j; });
// what she's made of, by the clip bone that carries most of each point
export const POLE_PARTS = ['hips', 'waist', 'chest', 'head', 'armL', 'armR', 'legL', 'legR'];
const PART_OF = {
  pelvis: 'hips', spine: 'waist', chest: 'chest', neck: 'chest', head: 'head',
  uarmL: 'armL', farmL: 'armL', handL: 'armL', uarmR: 'armR', farmR: 'armR', handR: 'armR',
  thighL: 'legL', shinL: 'legL', footL: 'legL', toeL: 'legL', thighR: 'legR', shinR: 'legR', footR: 'legR', toeR: 'legR',
};
// the upper arms, and the shoulder joint in the bind pose with how far round it the deltoid's round reaches
const UARM = [BONE_NAMES.indexOf('uarmL'), BONE_NAMES.indexOf('uarmR')], SHOULDER = { x: 0.195, y: 1.39, r: 0.06 };
// hair cards swing in the shader, an eye and a lid are inside the head, a card is a badge: none is her surface
const SKIP_SLOTS = new Set([FIG_SLOT.hair, FIG_SLOT.card, FIG_SLOT.eye, FIG_SLOT.lid]);
// how far out from its bones each part reaches (its half-width, the widest way): a bone further from the pole than
// this, and the reach a touch is drawn from, has none of her near it (the cull in measure)
const THICK = { hips: 0.17, waist: 0.15, chest: 0.16, head: 0.11, armL: 0.06, armR: 0.06, legL: 0.09, legR: 0.09 };
// and how deep inside each part the pole can be, the distance from its middle to its nearest surface (its half-depth,
// the narrow way; a full bust or seat is in it): a nearest point further off than this that seems to have the axis
// behind it is a fold or an edge turned away (the top of a thigh, a finger), not the pole inside her
const DEEP = { hips: 0.12, waist: 0.11, chest: 0.13, head: 0.1, armL: 0.05, armR: 0.05, legL: 0.075, legR: 0.075 };
const GRID = 0.03;
const TURN_MAX = 0.35;
const BEND_ONLY = 0.03;  // metres a trunk can be bent off the pole; past it, the hips move it off too   // radians a joint turns in one pass of the fit   // the cloud's spacing: about a point every two centimetres of her
const BAND = 0.05;    // the heights a part is measured over, separately
// how far off the pole a part the clip means to have on it is drawn in from (more of her reaches it: 2026-12-06)
const TOUCH_REACH = 0.18;

// ── The cloud: her surface as points, from a built figure (figure.js buildFigure), kept per figure ──────────────
const _clouds = new WeakMap();
export function cloudOf(F) {
  if (!F || !F.P) return null;
  if (_clouds.has(F)) return _clouds.get(F);
  const seen = new Set(), keep = [];
  for (let v = 0; v < F.nv; v++) {
    if (SKIP_SLOTS.has(F.S[v])) continue;
    const x = F.P[v * 3], y = F.P[v * 3 + 1], z = F.P[v * 3 + 2];
    const key = `${Math.round(x / GRID)},${Math.round(y / GRID)},${Math.round(z / GRID)}`;
    if (seen.has(key)) continue;
    seen.add(key); keep.push(v);
  }
  const n = keep.length, C = { n, v: Int32Array.from(keep), p: new Float32Array(n * 3), q: new Float32Array(n * 3), b: new Uint8Array(n * 4), w: new Float32Array(n * 4), part: new Uint8Array(n), dom: new Uint8Array(n) };
  keep.forEach((v, i) => {
    for (let k = 0; k < 3; k++) { C.p[i * 3 + k] = F.P[v * 3 + k]; C.q[i * 3 + k] = F.N[v * 3 + k]; }
    let best = -1, bw = -1;
    for (let k = 0; k < 4; k++) {
      const b = MAIN[F.B[v * 4 + k]], w = F.W[v * 4 + k];
      C.b[i * 4 + k] = b; C.w[i * 4 + k] = w;
      if (w > bw) { bw = w; best = b; }
    }
    // the shoulder's round is the chest's to move: turning the arm about the joint under it doesn't take it anywhere
    const round = (best === UARM[0] || best === UARM[1]) && Math.hypot(Math.abs(C.p[i * 3]) - SHOULDER.x, C.p[i * 3 + 1] - SHOULDER.y) < SHOULDER.r;
    C.part[i] = POLE_PARTS.indexOf(round ? 'chest' : PART_OF[BONE_NAMES[best]] || 'chest');
    C.dom[i] = best;
  });
  _clouds.set(F, C);
  return C;
}

// K = actor3d.js's skeleton: { fk, B, BONES, REST, skin } (skin: world matrices → bind-to-pose matrices).
export function poleSolver(K) {
  const { fk, B, BONES, skin } = K;
  const len = (b) => Math.hypot(...BONES[B[b]][2]);
  const THIGH = len('shinL'), SHIN = len('footL');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // 3×3 rows from a column-major 4×4's rotation, and back
  const rot = (m) => [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const mul = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
  const tr = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
  const apply = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
  // a bone's local rotation as fk builds it, Rz·Rx·Ry, and the angles of one (the inverse, as actor-plant.js euler)
  const local = (P, i) => {
    const [x, y, z] = [P.r[i * 3], P.r[i * 3 + 1], P.r[i * 3 + 2]], cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
    const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx], Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy], Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
    return mul(Rz, mul(Rx, Ry));
  };
  const euler = (R) => [Math.asin(clamp(R[7], -1, 1)), Math.atan2(-R[6], R[8]), Math.atan2(-R[1], R[4])];
  const setLocal = (P, i, R) => { const e = euler(R); P.r[i * 3] = e[0]; P.r[i * 3 + 1] = e[1]; P.r[i * 3 + 2] = e[2]; };
  const parentRot = (W, i) => { const p = BONES[i][1]; return p < 0 ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : rot(W[p]); };
  const axisAngle = (a, t) => {
    const c = Math.cos(t), s = Math.sin(t), C = 1 - c, [x, y, z] = a;
    return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
  };
  const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const posOf = (m) => [m[12], m[13], m[14]];

  // A bone turned by `t` radians about a way in her frame, at its own joint: its world turn taken back into its local
  // angles, so the bones under it go with it.
  function turnBone(P, W, bone, axis, t) {
    const i = B[bone], Rp = parentRot(W, i), la = apply(tr(Rp), axis);
    setLocal(P, i, mul(axisAngle(unit(la), t), local(P, i)));
  }

  // The legs on the floor held where they were (W0: the pose's bones before the hips moved): each solved back to its
  // ankle, its knee kept in the plane it bent in, and its foot set back to how it lay. A leg in the air goes with the hips.
  function holdLegs(P, W0) {
    for (const sd of ['L', 'R']) {
      const A0 = posOf(W0[B['foot' + sd]]);
      if (A0[1] > 0.14) continue;
      const W = fk(P), H = posOf(W[B['thigh' + sd]]), K0 = posOf(W0[B['shin' + sd]]), H0 = posOf(W0[B['thigh' + sd]]);
      const toA = sub(A0, H), d = clamp(Math.hypot(...toA), Math.abs(THIGH - SHIN) + 1e-3, (THIGH + SHIN) * 0.9995), u = unit(toA);
      // the knee's side: where it was off the hip-to-ankle line
      let bend = sub(sub(K0, H0), [0, 0, 0]);
      bend = sub(bend, u.map((x) => x * dot(bend, u)));
      if (Math.hypot(...bend) < 1e-4) bend = [0, 0, 1];
      bend = unit(bend);
      const a = (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * d), h = Math.sqrt(Math.max(0, THIGH * THIGH - a * a));
      const Kn = [H[0] + u[0] * a + bend[0] * h, H[1] + u[1] * a + bend[1] * h, H[2] + u[2] * a + bend[2] * h];
      // each bone's world turn: its length along local -y, its front (local +z) as near as it can be to what it was
      const frame = (from, to, was) => {
        const y = unit(sub(from, to)), zw = [was[8], was[9], was[10]], z = unit(sub(zw, y.map((v) => v * dot(zw, y)))), x = cross(y, z);
        return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
      };
      const it = B['thigh' + sd], is = B['shin' + sd], ifo = B['foot' + sd];
      const Rt = frame(H, Kn, W0[it]), Rs = frame(Kn, A0, W0[is]);
      setLocal(P, it, mul(tr(parentRot(W, it)), Rt));
      setLocal(P, is, mul(tr(Rt), Rs));
      setLocal(P, ifo, mul(tr(Rs), rot(W0[ifo])));
    }
  }

  // For each part, at its worst height: how far the pole's axis is from her surface along the nearest point's normal
  // (`sd`, positive outside her), which way that part has to go to get off it (`dir`, horizontal), the point, and how
  // high. Parts the pole isn't near are left out.
  const S_PTS = new Float32Array(4096 * 3), S_NRM = new Float32Array(4096 * 3);
  // (a bone whose line is further from the pole's axis than its flesh is thick, and the reach a touch is drawn in
  // from, can't have any of her near it: its points aren't skinned that pass. Most of her, most of the time.)
  const REACH = BONES.map(([n]) => (THICK[PART_OF[n]] || 0.16) + 0.05), REACH_TOUCH = 0.2, far = new Uint8Array(BONES.length), childOf = BONES.map((_, i) => BONES.findIndex((b) => b[1] === i));
  function measure(P, C, pole, touch = null) {
    const W = fk(P), S = skin(W), n = Math.min(C.n, 4096);
    for (let b = 0; b < BONES.length; b++) {
      const a = W[b], c = childOf[b] >= 0 ? W[childOf[b]] : a;
      // the nearest the bone's line comes to the axis, across the floor
      const ax = a[12] - pole.x, az = a[14] - pole.z, dx = c[12] - a[12], dz = c[14] - a[14], L = dx * dx + dz * dz;
      const t = L > 1e-8 ? clamp(-(ax * dx + az * dz) / L, 0, 1) : 0;
      far[b] = Math.hypot(ax + dx * t, az + dz * t) > REACH[b] + (touch && touch[PART_OF[BONES[b][0]]] > 0 ? REACH_TOUCH : 0) ? 1 : 0;
    }
    for (let i = 0; i < n; i++) {
      if (far[C.dom[i]]) { S_PTS[i * 3 + 1] = -1; continue; }
      let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
      const px = C.p[i * 3], py = C.p[i * 3 + 1], pz = C.p[i * 3 + 2], qx = C.q[i * 3], qy = C.q[i * 3 + 1], qz = C.q[i * 3 + 2];
      for (let k = 0; k < 4; k++) {
        const w = C.w[i * 4 + k];
        if (!w) continue;
        const m = S[C.b[i * 4 + k]];
        x += w * (m[0] * px + m[4] * py + m[8] * pz + m[12]); y += w * (m[1] * px + m[5] * py + m[9] * pz + m[13]); z += w * (m[2] * px + m[6] * py + m[10] * pz + m[14]);
        a += w * (m[0] * qx + m[4] * qy + m[8] * qz); b += w * (m[1] * qx + m[5] * qy + m[9] * qz); c += w * (m[2] * qx + m[6] * qy + m[10] * qz);
      }
      S_PTS[i * 3] = x; S_PTS[i * 3 + 1] = y; S_PTS[i * 3 + 2] = z; S_NRM[i * 3] = a; S_NRM[i * 3 + 1] = b; S_NRM[i * 3 + 2] = c;
    }
    // the nearest point to the axis in each part and band
    const near = new Map();
    for (let i = 0; i < n; i++) {
      const y = S_PTS[i * 3 + 1];
      if (y < 0 || y > pole.top) continue;
      const qx = pole.x - S_PTS[i * 3], qz = pole.z - S_PTS[i * 3 + 2], d = Math.hypot(qx, qz);
      if (d > 0.3) continue;
      const key = C.part[i] * 128 + Math.floor(y / BAND), was = near.get(key);
      if (!was || d < was.d) near.set(key, { i, d, qx, qz });
    }
    // each nearest point's normal smoothed over its neighbours within NEAR_N, so one odd vertex doesn't decide the side
    const NEAR_N = 0.03, avg = new Map();
    for (let i = 0; i < n; i++) {
      const y = S_PTS[i * 3 + 1];
      if (y < 0 || y > pole.top) continue;
      const key = C.part[i] * 128 + Math.floor(y / BAND), h = near.get(key);
      if (!h) continue;
      const j = h.i;
      if (Math.hypot(S_PTS[i * 3] - S_PTS[j * 3], y - S_PTS[j * 3 + 1], S_PTS[i * 3 + 2] - S_PTS[j * 3 + 2]) > NEAR_N) continue;
      const a = avg.get(key) || [0, 0, 0];
      const nl = Math.hypot(S_NRM[i * 3], S_NRM[i * 3 + 1], S_NRM[i * 3 + 2]) || 1;
      a[0] += S_NRM[i * 3] / nl; a[1] += S_NRM[i * 3 + 1] / nl; a[2] += S_NRM[i * 3 + 2] / nl;
      avg.set(key, a);
    }
    const out = new Map();
    for (const [key, h] of near) {
      const part = POLE_PARTS[(key / 128) | 0], i = h.i, A = avg.get(key) || [S_NRM[i * 3], S_NRM[i * 3 + 1], S_NRM[i * 3 + 2]];
      let nx = A[0], nz = A[2];
      const nl = Math.hypot(nx, nz), nn = Math.hypot(nx, A[1], nz) || 1;
      // a point facing up or down says little about which side of it the axis is: take the way to the axis instead
      if (nl / nn < 0.3) { nx = h.qx / (h.d || 1); nz = h.qz / (h.d || 1); } else { nx /= nl; nz /= nl; }
      let sd = h.qx * nx + h.qz * nz;
      // behind a point further off than the part is thick, the axis is outside her after all
      // and a point facing more down or up than across (the crotch, with a leg round the pole in front of it) can't say
      // the pole's inside her either
      // (nor is it at her skin when it's off to the side of a point that far away: the round of a shoulder 27 cm from
      // the pole read as 4 mm off it, by the plane it lies in)
      if ((sd < pole.r && h.d > DEEP[part] + pole.r) || (sd < 0 && (h.d > DEEP[part] || nl / nn < 0.55))) { sd = h.d; nx = h.qx / h.d; nz = h.qz / h.d; }
      // Inside her, the nearest way out can be through the far side: with the pole deep in her ribs that's her back, and
      // pushed that way she went on through it and ended with the pole behind her. So inside, the way out is away from
      // the bone that carries the point, on the bone's own side of the pole: she backs off it the way she came on.
      else if (sd < 0) {
        const b = C.dom[i], a = W[b], c = childOf[b] >= 0 ? W[childOf[b]] : a;
        const ax = a[12] - pole.x, az = a[14] - pole.z, dx = c[12] - a[12], dz = c[14] - a[14], L = dx * dx + dz * dz;
        const t = L > 1e-8 ? clamp(-(ax * dx + az * dz) / L, 0, 1) : 0, bx = ax + dx * t, bz = az + dz * t, bl = Math.hypot(bx, bz);
        // (n here is the way the part goes: dir is -n below)
        if (bl > 1e-4) { nx = -bx / bl; nz = -bz / bl; }
      }
      const was = out.get(part);
      if (!was || sd < was.sd) out.set(part, { sd, i, dir: [-nx, 0, -nz], at: [S_PTS[i * 3], S_PTS[i * 3 + 1], S_PTS[i * 3 + 2]] });
    }
    return out;
  }

  // Move `part` by `v` metres along `dir` (negative is toward the pole), the way that part is moved.
  function move(P, part, v, dir, at) {
    const W0 = fk(P);
    if (part === 'hips') {
      P.root[0] += dir[0] * v; P.root[2] += dir[2] * v;
      holdLegs(P, W0);
      return;
    }
    // Turned at a joint by what moves the point `v` along `dir`: about the way across from the joint to the point and
    // `dir`, by `v` over how far the point is off the joint at right angles to that way. Whatever way the body is
    // bent (folded forward over the pole, a body roll), that's the turn that moves the point where it has to go.
    // (A turn is held to TURN_MAX a pass: a deep one is gone through over a few, rather than overshot.)
    const turnFor = (bone, k) => {
      const W = fk(P), J = posOf(W[B[bone]]), o = sub(at, J), a = cross(o, dir), al = Math.hypot(...a);
      if (al < 1e-5) return;
      const lever = Math.max(0.08, al);   // |o × dir| is |o| sin θ: the arm the push acts on
      turnBone(P, W, bone, a.map((x) => x / al), clamp((k * v) / lever, -TURN_MAX, TURN_MAX));
    };
    if (part === 'waist' || part === 'chest' || part === 'head') {
      // a trunk the pole is well into comes off it as a whole: the hips go back by most of what's past BEND_ONLY (the
      // feet held), and the spine bends for the rest. A bend alone can't get a pole out from the middle of her ribs.
      if (part !== 'head' && v > BEND_ONLY) {
        const k = (v - BEND_ONLY) * 0.75;
        P.root[0] += dir[0] * k; P.root[2] += dir[2] * k;
        holdLegs(P, W0);
        v -= k;
      }
      // bent away about the spine's joints, each taking a share
      const share = part === 'waist' ? [['spine', 1]] : part === 'chest' ? [['spine', 0.45], ['chest', 0.55]] : [['spine', 0.25], ['chest', 0.4], ['neck', 0.35]];
      for (const [b, k] of share) turnFor(b, k);
      return;
    }
    // a limb at its root: the shoulder or the hip
    turnFor(part === 'armL' ? 'uarmL' : part === 'armR' ? 'uarmR' : part === 'legL' ? 'thighL' : 'thighR', 1);
  }

  // The pose kept out of the pole and the parts in `touch` ({ part: 0..1 }) brought onto it. A hand within HOLD of the
  // pole is holding it (gl/figure-reach.js polePlan closes it round it), and its arm is let be. Changes P; returns
  // what it measured last, for the checks.
  const HOLD = 0.16;
  function holding(P, pole) {
    const W = fk(P), at = (s) => { const h = posOf(W[B['hand' + s]]); return Math.hypot(h[0] - pole.x, h[2] - pole.z) < HOLD && h[1] > 0.3; };
    return { L: at('L'), R: at('R') };
  }
  // `check`: measure once more when it's done, and give that back (the checks do; the game doesn't need it)
  function fit(P, C, pole = POLE, touch = null, check = false) {
    if (!C) return null;
    const limit = pole.r - PRESS;
    let hold = holding(P, pole);
    let M = null;
    // First the parts she means to have on it are drawn in, most of the way and no further than pressing it; then
    // everything's cleared, those parts included, to no deeper than PRESS. Done in one go, a part drawn in dragged its
    // neighbours in after it and the passes fought each other: she ended deeper in than she started.
    if (touch) for (let pass = 0; pass < 4; pass++) {
      M = measure(P, C, pole, touch);
      let moved = false;
      for (const part of POLE_PARTS) {
        const want = touch[part] || 0, m = M.get(part);
        if (!(want > 0) || !m) continue;
        if ((part === 'armL' && hold.L) || (part === 'armR' && hold.R)) continue;
        const gap = m.sd - limit;
        if (gap < 0.003 || gap > TOUCH_REACH) continue;
        move(P, part, -gap * Math.min(1, want) * 0.9, m.dir, m.at);
        moved = true;
        if (part === 'hips') break;
      }
      if (!moved) break;
    }
    // The passes can trade one part's depth for another's (bending the waist off takes the chest in, and a hand
    // coming off the pole lets its arm in), so the pose kept is the best one any pass measured, not the last one.
    let best = Infinity, bestR = null, bestRoot = null;
    for (let pass = 0; pass <= 16; pass++) {
      // again each pass: moving the hips can take a hand off the pole, and an arm let be as holding
      // it then stays wherever it was, inside
      hold = holding(P, pole);
      M = measure(P, C, pole, touch);
      let worst = 0;
      for (const [part, m] of M) if (!((part === 'armL' && hold.L) || (part === 'armR' && hold.R))) worst = Math.max(worst, limit - m.sd);
      if (worst < best - 1e-4) { best = worst; bestR = Float64Array.from(P.r); bestRoot = P.root.slice(); }
      if (pass === 16) break;
      let moved = false;
      // the hips first, since the rest rides on them, then the trunk up, then the limbs
      for (const part of POLE_PARTS) {
        const m = M.get(part);
        if (!m) continue;
        if ((part === 'armL' && hold.L) || (part === 'armR' && hold.R)) continue;
        const v = limit - m.sd;
        if (v <= 0.001) continue;
        move(P, part, v, m.dir, m.at);
        moved = true;
        // after the hips have moved everything has: measure again
        if (part === 'hips') break;
      }
      if (!moved) return check ? M : null;
    }
    if (bestR) { P.r.set(bestR); P.root[0] = bestRoot[0]; P.root[1] = bestRoot[1]; P.root[2] = bestRoot[2]; }
    return check ? measure(P, C, pole, touch) : null;
  }

  return { fit, measure, holdLegs, holding };
}
