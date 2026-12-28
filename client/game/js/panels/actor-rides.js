// GETTING ON, GETTING OFF, AND FALLING OUT OF THE SKY (docs/proposals/skydiving.md): the clips.
//
// Two families, both posed in a frame of their own rather than on the floor (`hang`: actor3d.js clipAir), because
// neither has its feet where a standing body does:
//
//   bikeOn.<bike>.<L|R>   on to a hover bike from its left or its right. The origin is the ground under the saddle and
//                         +Z is the bike's nose, so the record goes at the bike and the clip does the walking across.
//                         Played backwards it's getting off, which is the same move with the weight going the other way.
//   carIn.<car>.<L|R>     into a hover car by its left or right door: the origin is the ground under the driver's eye.
//   sky*                  the fall and the canopy (panels/skydive-view.js). The origin is the hips' own height, so the
//                         record's z is the diver's middle less SKY_HIP metres.
//
// Hands and feet are solved onto where the bars, the pegs and the toggles are, not set by angle: a leg swung over a
// saddle by angles alone goes through the seat on one bike and a hand over the bars on the next.
import { HOVER_BIKES } from '../../../shared/hover-bikes.js';
import { HOVER_CARS } from '../../../shared/hover-cars.js';

export const SKY_HIP = 0.95;      // the pelvis over the clip's own floor (figure.js FIGURE_BONES)
export const RIDE_SECS = { bikeOn: 1.05, bikeOff: 0.9, carIn: 1.65, carOut: 1.45 };
/** The saddle's top over the ground with the bike down on its feet, metres. */
export const saddleM = (b) => (b.rider.top + b.rider.feet) * b.rider.mPerUnit;
/** Where somebody getting on stands first: metres out to the side of the saddle, and ahead of it. */
export const BIKE_STAND = [0.66, -0.06], CAR_STAND = [0.92, 0.18];

export function rideClips(K) {
  const { newPose, stance, arm, setR, zeroR, fk, B, legTo, footTo, ankleAt, smooth, bump, TAU, DEG } = K;
  const mix = (a, b, k) => a + (b - a) * k;
  const mix3 = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // through a run of [when, point] pairs, eased between each
  const along = (keys, p) => {
    if (p <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (p <= keys[i][0]) return mix3(keys[i - 1][1], keys[i][1], smooth(keys[i - 1][0], keys[i][0], p));
    return keys[keys.length - 1][1];
  };
  // through the same without stopping at each: a foot swung round in one go
  const sweep = (keys, p) => {
    const n = keys.length; let i = 1; while (i < n - 1 && p > keys[i][0]) i++;
    const [t0, a] = keys[i - 1], [t1, b] = keys[i], h = t1 - t0, u = clamp((p - t0) / h, 0, 1), u2 = u * u, u3 = u2 * u;
    const tan = (j, k) => (j <= 0 || j >= n - 1 ? 0 : (keys[j + 1][1][k] - keys[j - 1][1][k]) / (keys[j + 1][0] - keys[j - 1][0]));
    return [0, 1, 2].map((k) => (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * h * tan(i - 1, k) + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * h * tan(i, k));
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // ── A hand to a point, two bones, the elbow out toward `pole`. The mirror of actor-plant.js `leg`. ──
  const UP = 0.29, FORE = 0.25;
  function handTo(P, side, T, pole, wr = 0) {
    for (const b of ['uarm', 'farm', 'hand']) zeroR(P, b + side);
    const F = fk(P)[B['uarm' + side]];
    const inF = (v) => [F[0] * v[0] + F[1] * v[1] + F[2] * v[2], F[4] * v[0] + F[5] * v[1] + F[6] * v[2], F[8] * v[0] + F[9] * v[1] + F[10] * v[2]];
    const to = inF([T[0] - F[12], T[1] - F[13], T[2] - F[14]]), raw = Math.hypot(...to) || 1e-6;
    const d = clamp(raw, 0.12, (UP + FORE) * 0.995), n = unit(to), pl = inF(pole);
    let q = [0, 1, 2].map((i) => pl[i] - n[i] * dot(pl, n)); if (Math.hypot(...q) < 1e-3) q = [n[1], -n[0], 0]; q = unit(q);
    const ca = clamp((UP * UP + d * d - FORE * FORE) / (2 * UP * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const u = [0, 1, 2].map((i) => n[i] * ca + q[i] * sa);                       // shoulder to elbow
    const w = unit([0, 1, 2].map((i) => n[i] * d - u[i] * UP));                  // elbow to wrist
    const bend = Math.acos(clamp(dot(u, w), -1, 1));
    const Y = [-u[0], -u[1], -u[2]], Z = bend > 1e-3 ? unit([0, 1, 2].map((i) => w[i] - u[i] * dot(w, u))) : unit(cross([1, 0, 0], Y)), X = cross(Y, Z);
    setR(P, 'uarm' + side, Math.asin(clamp(Y[2], -1, 1)), Math.atan2(-X[2], Z[2]), Math.atan2(-Y[0], Y[1]));
    setR(P, 'farm' + side, -bend, 0, 0); setR(P, 'hand' + side, wr * DEG, 0, 0);
  }
  // An ankle to a point, the knee turned `tw` out from the hips' front, the foot at a heading and a pitch in the world.
  function footAt(P, side, T, tw, head = 0, pitch = 0) {
    for (const b of ['thigh', 'shin', 'foot', 'toe']) zeroR(P, b + side);
    const S = legTo(P, Float64Array.from(fk(P)[B['thigh' + side]]), side, T, (side === 'L' ? 1 : -1) * tw * DEG);
    footTo(P, side, S, (side === 'L' ? 1 : -1) * head * DEG, pitch, 0);
  }
  // The same pose from the other side.
  function mirrored(P) {
    const Q = newPose();
    for (const b in B) {
      const o = b.endsWith('L') ? b.slice(0, -1) + 'R' : b.endsWith('R') ? b.slice(0, -1) + 'L' : b, i = B[b] * 3, j = B[o] * 3;
      if (B[o] === undefined) continue;
      Q.r[j] = P.r[i]; Q.r[j + 1] = -P.r[i + 1]; Q.r[j + 2] = -P.r[i + 2];
    }
    Q.root = [-P.root[0], P.root[1], P.root[2]];
    return Q;
  }
  const ANKLE = ankleAt(0)[0];      // the ankle over the floor, the foot flat

  // ── On to a bike, from its left ──
  // Both hands to the bars and the weight on to the left foot, then he leans down over the tank as the right leg goes out
  // behind him, long and only a little bent, and round over the tail with the knee about level with his hip: the foot is only as high as the tail makes it. Down into the saddle as the leg comes through, and the left
  // foot up on to its peg last. He's leaning on the bars and
  // hopping by the middle of it, which is what makes it quick.
  function bikePose(b, p) {
    const R = b.rider, m = R.mPerUnit, S = saddleM(b);
    const at = (q) => [Math.abs(q.g) * m, S + (q.h - R.top) * m, (q.f - R.f) * m];
    const gr = at(R.grips), pg = at(R.pegs), tail = S + R.tail * m, P = newPose();
    const reach = clamp((gr[2] - 0.3) / 0.5, 0, 1);                 // how far forward the bars are: how far down he lies to them
    const over = smooth(0.3, 0.74, p), sat = smooth(0.62, 0.92, p), [sx, sz] = BIKE_STAND;
    const dip = bump(p, 0.2, 0.07) * 0.05 + bump(p, 0.86, 0.05) * 0.035;   // the crouch before the hop, and the saddle taking him
    const hips = along([[0, [sx, 0.93, sz]], [0.24, [sx - 0.1, 0.9, sz]], [0.55, [0.2, Math.max(1.04, S + 0.14, tail - 0.03), -0.06]], [0.8, [0.02, S + 0.12, -0.03]], [1, [0, S + 0.11, -0.03]]], p);
    P.root = [hips[0], hips[1] - 0.95 - dip, hips[2]];
    // turned in to the bike as the leg goes round, square to the bars by the time he's down
    const out = smooth(0.26, 0.5, p) * (1 - smooth(0.6, 0.8, p)), lean = 18 * smooth(0, 0.2, p) + 34 * out;
    setR(P, 'pelvis', (mix(lean * 0.62, 10 + 15 * reach, sat)) * DEG, -22 * DEG * out, -20 * DEG * out);
    setR(P, 'spine', mix(lean * 0.24, 10 + 8 * reach, sat) * DEG, 0, 9 * DEG * out);
    setR(P, 'chest', mix(lean * 0.2, 8 + 6 * reach, sat) * DEG, 8 * DEG * out, 7 * DEG * out);
    setR(P, 'neck', mix(-6 * smooth(0, 0.2, p), -12 - 8 * reach, sat) * DEG, 0, 0);
    setR(P, 'head', mix(14 * smooth(0, 0.15, p) * (1 - over), -10 - 6 * reach, sat) * DEG, -14 * DEG * (1 - over), 0);
    // the right leg: off the ground, back, up over the tail, and down to its peg
    const top = tail + 0.16;
    const kick = sweep([[0, [sx - 0.17, ANKLE, sz - 0.06]], [0.2, [sx - 0.14, ANKLE, sz - 0.04]], [0.34, [sx + 0.02, 0.44, -0.6]], [0.46, [0.49, top - 0.05, -0.84]], [0.56, [0.06, top, -0.84]],
      [0.67, [-0.34, top - 0.01, -0.56]], [0.77, [-(pg[0] + 0.09), mix(pg[1], top, 0.6), -0.24]], [0.89, [-(pg[0] + 0.05), pg[1] + 0.17, pg[2] - 0.11]], [1, [-(pg[0] + 0.015), pg[1] + 0.1, pg[2] - 0.1]]], p);
    footAt(P, 'R', kick, mix(4, 24, sat) + 4 * out, mix(4, 12, sat) + 22 * out,   // (a thigh turned out any further carries the knee up over the hip)
       24 * bump(p, 0.3, 0.08) + 10 * out + 8 * sat);
    // the left: planted till he's down, up on its toes as he goes over, then up on to the peg
    const heel = 34 * smooth(0.3, 0.6, p) * (1 - smooth(0.74, 0.9, p)), [ay, dz] = ankleAt(heel);
    const post = along([[0, [sx, ay, sz + dz]], [0.72, [sx - 0.02, ay, sz + dz]], [0.86, [pg[0] + 0.14, pg[1] + 0.1, pg[2] - 0.06]], [1, [pg[0] + 0.015, pg[1] + 0.1, pg[2] - 0.1]]], p);
    footAt(P, 'L', post, mix(6, 24, sat), mix(6, 12, sat), heel + 8 * sat);
    // the hands: to the bars in the first fifth and they stay there
    const k = smooth(0, 0.24, p), hang = (s, w) => [hips[0] + s * 0.24, 0.86, hips[2] + 0.06 * w];
    handTo(P, 'L', mix3(hang(1, 1), [gr[0] - 0.02, gr[1] + 0.02, gr[2] - 0.06], k), [0.8, -0.5, -0.4]);
    handTo(P, 'R', mix3(hang(-1, 2), [-(gr[0] - 0.02), gr[1] + 0.02, gr[2] - 0.06], smooth(0.04, 0.34, p)), [-0.7, 0.1, -0.5]);
    return P;
  }

  // ── Into a car, by its left door ──
  // Stood beside the opening with the weight on the outside foot: the near foot goes up over the sill and into the
  // footwell, a hand takes the front of the doorway, and he lets himself down sideways into the seat. The hips go in
  // first with his head still outside, he ducks under the edge of the roof as the outside foot leaves the ground, and
  // it's drawn up over the sill after him while he lies back and finds the yoke.
  // `C` is the car's own `inside` (hover-cars.js), and the origin is the ground under his eye once he's in.
  const TORSO = 0.72, EYE_UP = 0.125, CROWN_UP = 0.246;   // the hips' joint to the eye, sat up straight; then the eye and the crown over the head's own joint
  // How much more he stoops than the move asks for, over the whole of it: enough at each point to clear the roof, then
  // eased in and out either side. Worked out once a car, since a stoop solved a frame at a time snaps his head down.
  const STOOPS = new Map(), SN = 54;
  function stoopAt(C, p) {
    let T = STOOPS.get(C);
    if (!T) {
      const raw = Array.from({ length: SN + 1 }, (_, i) => carPose(C, i / SN, true));
      const wide = raw.map((_, i) => Math.max(...raw.slice(Math.max(0, i - 4), i + 7)));
      const ease = (a) => a.map((_, i) => { let s = 0, w = 0; for (let j = -4; j <= 4; j++) { const k = Math.exp(-j * j / 6), q = i + j; s += k * (q < 0 ? 0 : a[Math.min(SN, q)]); w += k; } return s / w; });
      STOOPS.set(C, (T = ease(ease(wide))));
    }
    const u = clamp(p, 0, 1) * SN, i = Math.min(SN - 1, Math.floor(u));
    return (T[i] + (T[i + 1] - T[i]) * (u - i)) * 1.06;   // and a little over, for what the easing takes off its top
  }
  function carPose(C, p, solve = false) {
    const P = newPose(), [sx, sz] = CAR_STAND, fl = C.floor, room = C.eye - fl;
    const hipY = fl + 0.2 + 0.5 * Math.max(0, room - 0.735), rec = Math.acos(clamp((C.eye - hipY) / TORSO, 0.6, 1));   // how far back he lies
    const hipZ = Math.sin(rec) * TORSO * 0.86, railX = C.railG - C.g;
    const down = smooth(0.32, 0.68, p), sat = smooth(0.6, 0.9, p), lie = smooth(0.44, 0.76, p), up = bump(p, 0.27, 0.09), low = bump(p, 0.5, 0.1), trail = smooth(0.34, 0.58, p) * (1 - smooth(0.64, 0.92, p));
    // on to the outside foot, up a little as the near leg clears the sill, then in and down as one move at the back of
    // the seat, where the roof is highest, and forward in it as he lies back
    const hips = along([[0, [sx, 0.93, sz]], [0.16, [sx + 0.03, 0.925, sz]], [0.34, [sx - 0.1, 0.94, mix(sz, hipZ, 0.5)]], [0.53, [0.36, mix(0.94, hipY, 0.62), hipZ * 0.7]], [0.7, [0.07, hipY + 0.02, hipZ - 0.27]], [1, [0, hipY, hipZ]]], p);
    P.root = [hips[0], hips[1] - 0.95, hips[2]];
    // `c` more of a stoop (stoopAt): from the hips while he's upright, and only the chin tucked in once he's lying back
    const back = (c) => {
      for (const b of ['pelvis', 'spine', 'chest', 'neck', 'head']) zeroR(P, b);   // setR adds, and this is asked more than once
      const lean = (8 * up + 16 * low) * DEG, out = (7 * up + 27 * trail) * DEG;   // forward, and away from the car: his head comes in last
      setR(P, 'pelvis', lean * 0.4 - rec * 0.62 * lie + c * 0.3 * (1 - lie), (-26 * bump(p, 0.3, 0.12) + 16 * bump(p, 0.58, 0.1)) * DEG, -out * 0.35);
      setR(P, 'spine', lean * 0.35 - rec * 0.24 * lie + c * 0.45 * (1 - 0.9 * lie), 0, -out * 0.4); setR(P, 'chest', lean * 0.25 - rec * 0.14 * lie + c * 0.45 * (1 - 0.8 * lie), -12 * DEG * low, -out * 0.35);
      // he looks where he's putting his foot, then at the edge of the roof, then ahead
      setR(P, 'neck', 9 * DEG * up + rec * 0.45 * lie + c * (0.25 + 0.45 * lie), -10 * DEG * up, out * 0.2);
      setR(P, 'head', 11 * DEG * up + rec * 0.4 * lie + c * (0.15 + 0.5 * lie), (-20 * up - 8 * (1 - down) * smooth(0, 0.12, p)) * DEG, out * 0.35);
      const H = fk(P)[B.head], at = (x, y, z) => [0, 1, 2].map((r) => H[r] * x + H[4 + r] * y + H[8 + r] * z + H[12 + r]);
      return { eye: at(0, EYE_UP, 0.085), top: at(0, CROWN_UP, 0), side: at(-0.075, CROWN_UP - 0.05, 0) };
    };
    // The roof over him: nothing outside the doorway's edge, since what was there has gone up or out with the door,
    // and inside it the lining, from the edge up to the middle of the car, falling away forward to the windscreen.
    const roof = (x, z) => (x > railX + 0.08 ? 9 : C.rail - 0.042 - 0.9 * Math.max(0, z) ** 2 + (C.top - C.rail + 0.03) * (1 - clamp((x + C.g) / C.railG, 0, 1) ** 3));
    // Down into the seat, his eye where the seat's is. It's worked out off the pose before the stoop, or the seat would
    // lift him by as much as he ducked.
    const e0 = back(0).eye, fix = [-e0[0] * sat, (C.eye - e0[1]) * sat, -e0[2] * sat];
    if (solve) {
      // As little as clears it, a centimetre of headlining being worth less than folding up: once he's lying back,
      // bending forward lifts his head.
      const over = (q) => q[1] + fix[1] - roof(q[0] + fix[0], q[2] + fix[2]);
      let best = 0, least = 9;
      for (let c = 0; c < 1.4 - 0.8 * lie; c += 0.03) { const q = back(c), o = Math.max(0, over(q.top), over(q.side)) + 0.05 * c; if (o < least) { least = o; best = c; } }
      return best * (1 - smooth(0.72, 0.84, p));
    }
    back(stoopAt(C, p));
    for (let i = 0; i < 3; i++) P.root[i] += fix[i];
    const far = hipZ + Math.min(0.62, 0.3 + 0.6 * (0.94 - (hipY - fl)));   // short of straight, so his knees stay up
    const inn = along([[0, [sx - 0.18, ANKLE, sz - 0.03]], [0.12, [sx - 0.18, ANKLE, sz - 0.03]], [0.25, [0.6, fl + 0.25, sz + 0.24]], [0.36, [0.24, fl + 0.21, hipZ + 0.32]], [0.48, [-0.04, fl + ANKLE, hipZ + 0.42]], [0.66, [-0.08, fl + ANKLE, hipZ + 0.46]], [1, [-0.13, fl + ANKLE, far]]], p);
    footAt(P, 'R', inn, mix(8, 10, sat), 6, mix(0, -18, sat) + 20 * bump(p, 0.2, 0.05) - 12 * bump(p, 0.4, 0.06));
    const post = along([[0, [sx + 0.05, ANKLE, sz]], [0.42, [sx + 0.05, ANKLE, sz]], [0.53, [sx + 0.02, ANKLE + 0.1, sz + 0.05]], [0.67, [0.66, fl + 0.21, hipZ + 0.24]], [0.78, [0.4, fl + 0.23, hipZ + 0.36]], [0.89, [0.17, fl + 0.15, hipZ + 0.5]], [1, [0.12, fl + ANKLE, far]]], p);
    footAt(P, 'L', post, mix(14, 10, sat), 8, mix(0, -18, sat) + 34 * bump(p, 0.54, 0.08));
    // The outside hand to the front of the doorway, taking some of his weight as he goes down, then in to the yoke; the
    // inside hand straight to the yoke.
    const yk = [0.17, C.eye - 0.33, 0.44], yokeL = yk, yokeR = [-yk[0], yk[1], yk[2]], hold = [C.hold[0] - C.g + 0.02, C.hold[1] + 0.02, C.hold[2]];
    handTo(P, 'L', along([[0, [sx + 0.26, 0.86, sz + 0.05]], [0.12, [sx + 0.26, 0.88, sz + 0.08]], [0.32, hold], [0.62, hold], [0.74, [hold[0] - 0.02, C.eye - 0.16, 0.42]], [0.88, yokeL], [1, yokeL]], p), mix3([0.8, -0.5, -0.4], [0.7, -0.75, -0.1], smooth(0.2, 0.4, p)));
    handTo(P, 'R', along([[0, [sx - 0.25, 0.86, sz + 0.08]], [0.16, [sx - 0.28, 0.92, sz + 0.14]], [0.44, [0.16, C.eye - 0.2, 0.5]], [0.62, yokeR], [1, yokeR]], p), [-0.7, -0.6, -0.2]);
    return P;
  }

  // ── In the air. The body's own turn is in the hips: 0 upright, 90 flat on the front, over that head down. ──
  const legsOut = (P, flex, knee, apart, foot = 26) => {
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1;
      setR(P, 'thigh' + s, flex * DEG, 0, sg * apart * DEG); setR(P, 'shin' + s, knee * DEG, 0, 0); setR(P, 'foot' + s, foot * DEG, 0, 0);
    }
  };
  // A point off the chest, for the hands: [out from the middle, up toward the head, ahead of the breastbone], metres
  const offChest = (P, s, [x, y, z]) => { const M = fk(P)[B.chest], q = [(s === 'L' ? 1 : -1) * x, y, z]; return [0, 1, 2].map((r) => M[r] * q[0] + M[4 + r] * q[1] + M[8 + r] * q[2] + M[12 + r]); };
  const offDir = (P, s, [x, y, z]) => { const M = fk(P)[B.chest], q = [(s === 'L' ? 1 : -1) * x, y, z]; return [0, 1, 2].map((r) => M[r] * q[0] + M[4 + r] * q[1] + M[8 + r] * q[2]); };
  // the wind working on whatever's held out in it
  const flap = (p, a, b, c = 0) => Math.sin(TAU * (a * p + c)) * 0.6 + Math.sin(TAU * (b * p + c * 1.7)) * 0.4;

  // Belly to earth, arched: the hips lowest, the hands level with the head and the shins up in the wind.
  function fallPose(p) {
    const P = newPose(), f = flap(p, 3, 7), g = flap(p, 4, 9, 0.3);
    setR(P, 'pelvis', (80 + 1.2 * f) * DEG, 0, 1.5 * DEG * g);
    legsOut(P, 14, 58, 15);
    setR(P, 'shinL', 5 * DEG * f, 0, 0); setR(P, 'shinR', -4 * DEG * g, 0, 0); setR(P, 'thighL', 3 * DEG * g, 0, 0);
    setR(P, 'spine', -13 * DEG, 0, 0); setR(P, 'chest', (-15 + f) * DEG, 0, 0);
    setR(P, 'neck', -18 * DEG, 0, 0); setR(P, 'head', (-24 + 1.5 * g) * DEG, 4 * DEG * Math.sin(TAU * p), 0);
    handTo(P, 'L', offChest(P, 'L', [0.55, 0.36 + 0.02 * f, 0.02 + 0.025 * g]), offDir(P, 'L', [1, -0.5, -0.25]), -12);
    handTo(P, 'R', offChest(P, 'R', [0.56, 0.33 - 0.02 * g, 0.0 + 0.025 * f]), offDir(P, 'R', [1, -0.5, -0.25]), -14);
    return P;
  }
  // Tracking: the legs straight and the arms swept back, the whole body a wing going somewhere.
  function trackPose(p) {
    const P = newPose(), f = flap(p, 4, 9), g = flap(p, 5, 11, 0.4);
    setR(P, 'pelvis', (98 + f) * DEG, 0, 0);
    legsOut(P, 2, 6, 8, 40); setR(P, 'shinL', 2 * DEG * f, 0, 0); setR(P, 'shinR', 2 * DEG * g, 0, 0);
    setR(P, 'spine', 3 * DEG, 0, 0); setR(P, 'chest', 5 * DEG, 0, 0); setR(P, 'neck', -16 * DEG, 0, 0); setR(P, 'head', -22 * DEG, 0, 0);
    handTo(P, 'L', offChest(P, 'L', [0.42, -0.3, -0.1 + 0.015 * f]), offDir(P, 'L', [1, 0, -0.4]), 4);
    handTo(P, 'R', offChest(P, 'R', [0.42, -0.3, -0.1 + 0.015 * g]), offDir(P, 'R', [1, 0, -0.4]), 4);
    return P;
  }
  // Head down: a dart, the arms along the sides and one knee a little soft.
  function headPose(p) {
    const P = newPose(), f = flap(p, 5, 11), g = flap(p, 4, 13, 0.2);
    setR(P, 'pelvis', (164 + f) * DEG, 0, 0);
    legsOut(P, -3, 9, 7, 42); setR(P, 'shinR', 12 * DEG, 0, 0); setR(P, 'shinL', 2 * DEG * g, 0, 0);
    setR(P, 'spine', 2 * DEG, 0, 0); setR(P, 'neck', -14 * DEG, 0, 0); setR(P, 'head', -26 * DEG, 0, 0);
    handTo(P, 'L', offChest(P, 'L', [0.29, -0.33, 0.02 + 0.012 * f]), offDir(P, 'L', [1, 0, -0.6]), 0);
    handTo(P, 'R', offChest(P, 'R', [0.29, -0.33, 0.02 + 0.012 * g]), offDir(P, 'R', [1, 0, -0.6]), 0);
    return P;
  }
  // The pull, once: the right hand in to the handle on the breast and out with it, the left over the head to balance it.
  function pullPose(p) {
    const P = fallPose(p * 0.4), inn = smooth(0, 0.34, p), out = smooth(0.46, 0.72, p);
    const out0 = [0.56, 0.33, 0], handle = [0.07, 0.03, 0.17], away = [0.5, -0.12, 0.16];
    handTo(P, 'R', offChest(P, 'R', mix3(mix3(out0, handle, inn), away, out)), offDir(P, 'R', [1, -0.6, 0.1]), 10 * inn);
    handTo(P, 'L', offChest(P, 'L', mix3([0.55, 0.36, 0.02], [0.24, 0.62, 0.06], inn)), offDir(P, 'L', [1, 0, -0.2]), -8);
    setR(P, 'head', 26 * DEG * inn * (1 - out), 0, 0);
    return P;
  }
  // Lines tight and the canopy filling: stood up by the shoulders, the legs flung out in front, the hands to the risers.
  function openPose(p) {
    const P = newPose(), f = flap(p, 5, 9), g = flap(p, 4, 7, 0.3);
    setR(P, 'pelvis', (-16 + 5 * f) * DEG, 0, 3 * DEG * g);
    for (const [s, k] of [['L', 1], ['R', -1]]) { setR(P, 'thigh' + s, (-48 - 9 * k + 7 * f * k) * DEG, 0, k * 9 * DEG); setR(P, 'shin' + s, (34 + 10 * k + 6 * g) * DEG, 0, 0); setR(P, 'foot' + s, 20 * DEG, 0, 0); }
    setR(P, 'spine', 8 * DEG, 0, 0); setR(P, 'chest', 5 * DEG, 0, 0); setR(P, 'neck', 14 * DEG, 0, 0); setR(P, 'head', (8 + 5 * f) * DEG, 0, 0);
    handTo(P, 'L', offChest(P, 'L', [0.2, 0.55, 0.04]), offDir(P, 'L', [1, 0.1, 0.1]), 0);
    handTo(P, 'R', offChest(P, 'R', [0.2, 0.55, 0.04]), offDir(P, 'R', [1, 0.1, 0.1]), 0);
    return P;
  }
  // Under the canopy: hung from the shoulders with the hands up at the toggles. The hips are a little behind and the legs
  // a little ahead, one knee softer than the other, and it all swings slowly.
  function hang(p, hand) {
    const P = newPose(), s = Math.sin(TAU * p), c = Math.cos(TAU * p);
    setR(P, 'pelvis', (-3 + 1.5 * s) * DEG, 1.5 * DEG * c, 1.5 * DEG * s);
    setR(P, 'thighL', (-20 - 3 * s) * DEG, 0, 6 * DEG); setR(P, 'shinL', (30 + 3 * c) * DEG, 0, 0); setR(P, 'footL', 16 * DEG, 0, 0);
    setR(P, 'thighR', (-11 + 3 * s) * DEG, 0, -5 * DEG); setR(P, 'shinR', (19 - 3 * c) * DEG, 0, 0); setR(P, 'footR', 20 * DEG, 0, 0);
    setR(P, 'spine', 3 * DEG, 0, -1 * DEG * s); setR(P, 'chest', (2 + s) * DEG, 0, 0);
    setR(P, 'neck', 9 * DEG, 0, 0); setR(P, 'head', (7 + 2 * c) * DEG, 5 * DEG * s, 0);
    for (const d of ['L', 'R']) handTo(P, d, offChest(P, d, hand), offDir(P, d, [1, -0.45, -0.1]), hand[1] > 0 ? 0 : 10);
    return P;
  }
  const canopyPose = (p) => hang(p, [0.27, 0.46, 0.1]);
  const brakePose = (p) => hang(p, [0.31, -0.3, 0.1]);        // a toggle all the way down: laid on one arm for a turn, on both for the flare
  const risersPose = (p) => hang(p, [0.19, 0.34, 0.2]);        // the front risers, pulled to the breast
  // Feet and knees together and a little ahead, for the ground.
  function bracePose(p) {
    const P = hang(p, [0.31, -0.24, 0.12]);
    for (const s of ['L', 'R']) for (const b of ['thigh', 'shin', 'foot']) zeroR(P, b + s);
    legsOut(P, -26, 30, 2, 4); setR(P, 'spine', 5 * DEG, 0, 0); setR(P, 'head', 8 * DEG, 0, 0);
    return P;
  }
  // The roll out of a landing that won't be stood up, once: the knees give, over the right shoulder in a ball, and up on
  // to the feet again with the last of the way on.
  function rollPose(p) {
    const P = newPose(), tuck = smooth(0, 0.2, p) * (1 - smooth(0.74, 0.98, p)), turn = smooth(0.12, 0.72, p);
    // the ball's middle rides about a forearm over the ground, and the hips go round it
    // (the second half counts back up to nought: ended on a whole turn, the blend into standing took him the long way round)
    const a = (turn > 0.5 ? turn - 1 : turn) * 360 * DEG, r = 0.26 * tuck, h = mix(0.93, 0.4, tuck);
    P.root = [0, h - 0.95 + r * (Math.cos(a) - 1) * 0.35, r * Math.sin(a)];
    setR(P, 'pelvis', a + 22 * DEG * bump(p, 0.08, 0.06), 0, -16 * DEG * bump(p, 0.42, 0.14));
    for (const [s, k] of [['L', 1], ['R', -1]]) { setR(P, 'thigh' + s, (-104 - 8 * k) * DEG * tuck, 0, k * 8 * DEG); setR(P, 'shin' + s, (118 + 8 * k) * DEG * tuck, 0, 0); setR(P, 'foot' + s, 18 * DEG * tuck, 0, 0); }
    setR(P, 'spine', 34 * DEG * tuck, 0, 0); setR(P, 'chest', 28 * DEG * tuck, 0, 0); setR(P, 'neck', 26 * DEG * tuck, 0, 0); setR(P, 'head', 24 * DEG * tuck, 0, 0);
    arm(P, 'L', mix(-6, -72, tuck), 0, 0.12, mix(-14, -96, tuck)); arm(P, 'R', mix(-6, -84, tuck), 0, -0.12, mix(-14, -88, tuck));
    // nothing goes through the ground: whatever's lowest, by about how thick it is there, is what he's rolling on
    const W = fk(P); let lo = Infinity;
    for (const [n, r] of [['footL', 0.08], ['footR', 0.08], ['toeL', 0.03], ['toeR', 0.03], ['shinL', 0.06], ['shinR', 0.06], ['handL', 0.05], ['handR', 0.05], ['farmL', 0.05], ['farmR', 0.05], ['head', 0.12], ['chest', 0.13], ['spine', 0.12], ['pelvis', 0.13]]) lo = Math.min(lo, W[B[n]][13] - r);
    if (lo < 0 || turn > 0.05 && turn < 0.95) P.root[1] -= lo;
    return P;
  }
  // The knees taking it and straightening again, once: on the feet throughout, so it's stood on the floor like anybody.
  function landPose(p) {
    const P = stance(0, false), k = smooth(0, 0.16, p) * (1 - smooth(0.4, 0.95, p));
    K.plant(P, { L: { x: 0.13, z: 0.1, turn: 10, heel: 0 }, R: { x: -0.13, z: -0.07, turn: 9, heel: 12 * k } }, { weight: 0.55, sink: 0.3 * k, dz: -0.03 * k });
    setR(P, 'spine', 20 * DEG * k, 0, 0); setR(P, 'chest', 10 * DEG * k, 0, 0); setR(P, 'head', -10 * DEG * k, 0, 0);
    arm(P, 'L', mix(-4, 14, k), 0, 0.12 + 0.34 * k, mix(-14, -40, k)); arm(P, 'R', mix(-4, -26, k), 0, -0.12 - 0.3 * k, mix(-14, -48, k));
    return P;
  }

  const own = { lifts: true, hang: true };   // posed in its own frame, never stood on its lowest sole (actor3d.js clipAir)
  const out = [
    { name: 'skyFall', dur: 2.4, fn: fallPose, ...own }, { name: 'skyTrack', dur: 2.1, fn: trackPose, ...own }, { name: 'skyHead', dur: 1.9, fn: headPose, ...own },
    { name: 'skyPull', dur: 0.7, fn: pullPose, once: true, ...own }, { name: 'skyOpen', dur: 1.7, fn: openPose, ...own },
    { name: 'skyCanopy', dur: 4.6, fn: canopyPose, ...own }, { name: 'skyBrake', dur: 4.6, fn: brakePose, ...own }, { name: 'skyRisers', dur: 4.6, fn: risersPose, ...own },
    { name: 'skyBrace', dur: 4.6, fn: bracePose, ...own }, { name: 'skyRoll', dur: 1.25, fn: rollPose, once: true, ...own }, { name: 'skyLand', dur: 0.95, fn: landPose, once: true },
  ];
  for (const c of Object.values(HOVER_CARS)) {
    out.push({ name: `carIn.${c.id}.L`, dur: RIDE_SECS.carIn, fn: (p) => carPose(c.inside, p), once: true, ...own });
    out.push({ name: `carIn.${c.id}.R`, dur: RIDE_SECS.carIn, fn: (p) => mirrored(carPose(c.inside, p)), once: true, ...own });
  }
  for (const b of Object.values(HOVER_BIKES)) {
    out.push({ name: `bikeOn.${b.id}.L`, dur: RIDE_SECS.bikeOn, fn: (p) => bikePose(b, p), once: true, ...own });
    out.push({ name: `bikeOn.${b.id}.R`, dur: RIDE_SECS.bikeOn, fn: (p) => mirrored(bikePose(b, p)), once: true, ...own });
  }
  return out;
}
