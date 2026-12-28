// THE BODY IN A JUMP (docs/reference/glass-notes.md "Jumping"): `leap`, up off both feet and down onto them, and
// `leapRun`, a stride taken through the air with the left leg leading (`leapRunR` is its mirror).
//
// Nothing plays these at their own speed. foot-jump.js says how far through the jump you are and the view turns that into
// the phase: 0 to LEAP_LAND is the air, whatever height it's from, and the rest is the knees taking the landing.
//
// ⚠ THE LEGS COME UP UNDER THE HIPS, THE HIPS DON'T GO DOWN TO THE FEET. Everybody else is stood on their lowest sole, so
// bending the knees lowers the hips. In the air it's the hips that follow the arc, so the clip's face says `hang`: 1 in
// the air, 0 with a foot on the ground (gl/room-people.js, where the figure is stood on its floor).

import { JUMP } from './foot-jump.js';

export const LEAP_LAND = 0.8;
// How long the body takes to stand up out of a landing, seconds: longer than the eye's dip, which is over first.
const LEAP_DOWN_S = JUMP.land * 1.4;
// The clip's phase, `part` (0 to 1) through the air or `down` seconds after landing; null once they're stood up.
export const leapPhase = (part, down = null) => (down == null ? Math.min(0.999, part * LEAP_LAND)
  : down < LEAP_DOWN_S ? Math.min(0.999, LEAP_LAND + (1 - LEAP_LAND) * Math.max(0, down) / LEAP_DOWN_S) : null);
// The crowd's body plays its poses out of a bake (actor3d.js CLIPS), so the smaller people in the street have a `hop` and
// a `hopRun` made of these (nobody that small shows which leg led). A baked clip runs from its last frame round to its
// first, so a jump is over by HOP_END of one and holds there.
export const HOP_END = 7 / 8, CROWD_LEAP = { leap: 'hop', leapRun: 'hopRun', leapRunR: 'hopRun' };
// Which of them, by the leg that leads: 'L', 'R', or neither for a jump off both feet.
export const leapClipOf = (lead) => (lead === 'L' ? 'leapRun' : lead === 'R' ? 'leapRunR' : 'leap');

// Each key is where it falls in the clip and the pose there, in degrees: [thigh, shin, foot] a leg (a thigh forward is
// negative, a knee bent positive, toes down positive), [lift, twist, out, elbow] an arm (`out` in radians, as arm() has
// it), and the back and the head. No two limbs match: nobody jumps like a paper doll.
const UP = [
  // leaving: both legs straight and the toes last, the arms already thrown up in front
  { at: 0, L: [4, 6, 34], R: [9, 7, 40], aL: [-70, -24, 0.32, -62], aR: [-58, 28, -0.36, -70], back: [3, -3], head: -6 },
  { at: 0.2, L: [-26, 42, 24], R: [-10, 32, 30], aL: [-84, -26, 0.42, -56], aR: [-72, 30, -0.48, -62], back: [7, -5], head: -4 },
  { at: 0.4, L: [-50, 74, 16], R: [-31, 64, 22], aL: [-52, -30, 0.72, -46], aR: [-44, 32, -0.8, -52], back: [12, -5], head: 2 },
  { at: 0.62, L: [-36, 44, 6], R: [-20, 38, 12], aL: [-26, -30, 0.86, -40], aR: [-20, 32, -0.94, -44], back: [9, -3], head: 9 },
  { at: LEAP_LAND, L: [-20, 25, -4], R: [-12, 22, -8], aL: [-20, -30, 0.66, -44], aR: [-14, 32, -0.72, -48], back: [10, -2], head: 6 },
];
const STRIDE = [
  // leaving off the right foot, which is the last thing on the ground, the left knee driven up
  { at: 0, L: [-58, 80, 12], R: [27, 9, 44], aL: [34, -14, 0.22, -58], aR: [-58, 26, -0.18, -84], back: [9, 7], head: -5 },
  { at: 0.2, L: [-72, 62, 10], R: [33, 26, 42], aL: [40, -18, 0.44, -46], aR: [-66, 28, -0.34, -72], back: [7, 9], head: -5 },
  { at: 0.4, L: [-67, 40, 4], R: [31, 50, 36], aL: [28, -24, 0.74, -40], aR: [-54, 30, -0.62, -56], back: [8, 6], head: 0 },
  { at: 0.62, L: [-53, 22, -8], R: [17, 68, 28], aL: [4, -26, 0.7, -48], aR: [-30, 30, -0.7, -52], back: [12, 1], head: 6 },
  { at: LEAP_LAND, L: [-33, 17, -4], R: [-2, 70, 18], aL: [-22, -26, 0.5, -60], aR: [-4, 28, -0.52, -58], back: [14, -4], head: 4 },
];

export function leapClips({ newPose, setR, arm, plant, mirrored, B, DEG }) {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, k) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k);
  // Through the keys on a curve with no corners at them (Catmull-Rom over uneven gaps), so a limb never stops at one.
  const at = (K, name, p) => {
    let i = 0;
    while (i < K.length - 2 && p >= K[i + 1].at) i++;
    const a = K[Math.max(0, i - 1)], b = K[i], c = K[i + 1], d = K[Math.min(K.length - 1, i + 2)];
    const h = c.at - b.at, t = clamp((p - b.at) / h, 0, 1), t2 = t * t, t3 = t2 * t;
    const one = (va, vb, vc, vd) => {
      const mb = a === b ? (vc - vb) / h : (vc - va) / (c.at - a.at), mc = d === c ? (vc - vb) / h : (vd - vb) / (d.at - b.at);
      return (2 * t3 - 3 * t2 + 1) * vb + (t3 - 2 * t2 + t) * h * mb + (-2 * t3 + 3 * t2) * vc + (t3 - t2) * h * mc;
    };
    const [va, vb, vc, vd] = [a[name], b[name], c[name], d[name]];
    return Array.isArray(vb) ? vb.map((v, j) => one(va[j], v, vc[j], vd[j])) : one(va, vb, vc, vd);
  };
  const LEGS = ['thigh', 'shin', 'foot', 'toe'];
  // The knees taking it: down fast, up slower, with the weight a little more on the leading foot.
  const FEET = { up: { L: { x: 0.115, z: 0.05, turn: 9 }, R: { x: -0.12, z: -0.05, turn: 13 } }, stride: { L: { x: 0.1, z: 0.17, turn: 5 }, R: { x: -0.115, z: -0.12, turn: 15 } } };
  const landed = (feet, q) => {
    const P = newPose(), k = q < 0.34 ? Math.sin((q / 0.34) * Math.PI / 2) : 1 - ease(0.34, 1, q);
    setR(P, 'pelvis', (4 + 8 * k) * DEG, 0, 0);
    plant(P, feet, { weight: 0.56, sink: 0.03 + 0.1 * k, dz: -0.03 * k });
    return { P, k };
  };
  const pose = (K, feet) => (p) => {
    const air = Math.min(p, LEAP_LAND), q = clamp((p - LEAP_LAND) / (1 - LEAP_LAND), 0, 1);
    const { P, k } = landed(feet, q), down = ease(0.6, LEAP_LAND, p);
    // the legs: the keys' in the air, handed to the planted ones as they reach the ground
    for (const s of ['L', 'R']) {
      const leg = [...at(K, s, air), 0];
      LEGS.forEach((b, j) => { const i = B[b + s] * 3; P.r[i] = mix(leg[j] * DEG, P.r[i], down); P.r[i + 1] *= down; P.r[i + 2] *= down; });
    }
    for (let j = 0; j < 3; j++) P.root[j] *= down;
    const pel = B.pelvis * 3;
    P.r[pel] *= down;
    const [lean, yaw] = at(K, 'back', air), head = at(K, 'head', air), up = ease(0, 1, q), sit = 7 * k;
    setR(P, 'spine', (mix(lean, 3, up) * 0.6 + sit) * DEG, mix(yaw, 0, up) * 0.4 * DEG, 0);
    setR(P, 'chest', (mix(lean, 3, up) * 0.4 + sit * 0.5) * DEG, mix(yaw, 0, up) * 0.6 * DEG, 0);
    // (the eyes stay on where they're going while the back bends under them)
    setR(P, 'neck', (mix(head, 0, up) * 0.5 - sit * 0.6) * DEG, 0, 0);
    setR(P, 'head', (mix(head, 0, up) * 0.5 - sit * 0.6) * DEG, 0, 0);
    // the arms swing through and down with the landing, and end at the sides
    const rest = { L: [-6, -34, 0.17, -20], R: [-3, 36, -0.19, -24] };
    for (const s of ['L', 'R']) {
      const a = mix(at(K, 'a' + s, air), rest[s], ease(0.1, 1, q));
      arm(P, s, a[0] - 10 * k, a[1], a[2], a[3]);
    }
    return P;
  };
  const face = (p) => ({ hang: ease(0, 0.1, p) * (1 - ease(LEAP_LAND - 0.1, LEAP_LAND, p)), open: 0.1 * ease(0, 0.1, p) * (1 - ease(0.5, 0.8, p)) });
  const up = pose(UP, FEET.up), stride = pose(STRIDE, FEET.stride);
  return [
    { name: 'leap', dur: 0.85, fn: up, once: true, face },
    { name: 'leapRun', dur: 0.95, fn: stride, once: true, face },
    { name: 'leapRunR', dur: 0.95, fn: (p) => mirrored(stride(p)), once: true, face },
  ];
}
