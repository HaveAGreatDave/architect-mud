// THE CLOSE-UP FIGURE'S HANDS. How a hand is held, as numbers gl/figure-hd.js bends the fingers by (handXf), and
// the same bend in JS, so gl/room-people.js can find where a pinch closes or a fork's tines are and put them on a
// mouth.
//
// A shape is { f: [index, middle, ring, little], th, op, sp }: each finger's curl (0 as figure.js models it, 1 a
// fist, below 0 straightened back), the thumb's curl, how far the thumb is brought across the palm to meet the
// fingers, and how far the fingers fan apart. What the shader takes is a pose, every joint's own angle (handPose:
// three hinges and a swing a finger, three hinges and a swing for the thumb), which a shape is worked out into; a
// shape may give its pose outright (`j`) or its thumb's joints alone (`tj`). A hand is its shape and its forearm's
// turn (`tw`, radians, the palm toward the front positive).

import { fingerTipsOf, fingerJointsOf, thumbJointsOf, SPINDLE } from '../figure.js';

const S = (f, th, op = 0, sp = 0, tj = null) => Object.freeze({ f: Object.freeze(f), th, op, sp, ...(tj ? { tj: Object.freeze(tj) } : {}) });
// a shape given joint by joint (handPose's twenty angles)
const SJ = (j) => Object.freeze({ j: Float32Array.from(j) });
// The thumbs of the fist, the point and the pinch were fitted 2026-11-28 against the bent fingers (thumbOnto onto
// them, kept out of them): the fist's across the outside of the index and middle fingers' middle bones, the point's
// across the middle finger's, the pinch's tip onto the index's.
export const HAND_SHAPES = Object.freeze({
  // hanging loose: the fingers curled a little more from the index to the little finger
  relax: S([0.2, 0.25, 0.3, 0.34], 0.25, 0.1, 0.05),
  // at rest as a hand hangs with nothing to do: the cascade a relaxed hand falls into, each finger curled further
  // than the one before it, a little apart, the thumb by the index's side
  // (0.16 to 0.44 hooked every fingertip in level with the floor, a claw from the front)
  rest: S([0.02, 0.09, 0.17, 0.26], 0.2, 0.22, 0.08),
  // held ready, the fingers half closed and together: anger, cold, nerves
  tense: S([0.5, 0.56, 0.62, 0.68], 0.55, 0.45, 0),
  // fanned wide, every finger back: surprise, a shove, "stop"
  spread: S([-0.4, -0.32, -0.32, -0.4], -0.35, -0.4, 1.1),
  // the fingers' first bones straight and the joints past them hooked: a mutant's grab, a threat
  claw: SJ([-0.15, 1.15, 0.85, 0.06, -0.1, 1.2, 0.9, 0.02, -0.05, 1.2, 0.9, -0.03, 0, 1.15, 0.85, -0.08, 0.1, 0.4, 0.5, 0.7]),
  fist: S([1.05, 1.05, 1.05, 1.05], 0.95, 0.55, 0, [-0.175, 0.445, 0.393, 0.449]),
  // opened out: the fingers back, fanned, the thumb away
  open: S([-0.5, -0.5, -0.5, -0.5], -0.4, -0.25, 0.8),
  // flat under a plate, or the back of the hand up for a line
  flat: S([-0.12, -0.08, -0.04, 0], -0.25, -0.2, 0.25),
  // round a glass, a bottle or a can
  cup: S([0.62, 0.68, 0.74, 0.8], 0.42, 0.75),
  // the index and the thumb closed on something small: a pill, a rolled note, the bridge of a nose
  // (the middle, ring and little fingers fall in a cascade behind the index, clear of the thumb: with them all closed
  // further than the index the middle finger's tip was 7 mm from the thumb's and the index's 22)
  pinch: SJ([0.62, 0.85, 0.4, 0, 0.4, 0.5, 0.35, -0.04, 0.5, 0.6, 0.4, -0.08, 0.62, 0.68, 0.42, -0.12, 0.14, 0.63, 0.05, 0.26]),
  // a cigarette between the index and middle fingers, held straight; the others tucked
  cig: S([0.1, 0.12, 0.78, 0.88], 0.35, 0.55),
  // a fork or a spoon, the handle in the curl and the thumb along it
  tool: S([0.5, 0.72, 0.9, 0.98], 0.5, 0.8),
  // a syringe: the barrel between the fingers and the thumb on the plunger
  syringe: S([0.38, 0.42, 0.88, 0.98], 0.1, 0.35),
  // a glass pipe's stem
  pipe: S([0.55, 0.62, 0.74, 0.82], 0.4, 0.7),
  // a rag or a bag over the mouth: cupped, the fingers together
  rag: S([0.36, 0.38, 0.42, 0.46], 0.22, 0.35),
  point: S([-0.3, 1.05, 1.05, 1.05], 0.8, 0.65, 0, [0.08, 0.665, 0.28, 0.326]),
  // talking with the hands: open and soft, a little apart, never stiff
  loose: S([0.05, 0.1, 0.16, 0.22], 0.1, 0.25, 0.3),
  // closed round another hand or a steering wheel: half a grip, the thumb brought right round
  clasp: S([0.42, 0.48, 0.54, 0.6], 0.3, 0.75, 0),
});
const shapeOf = (s) => (typeof s === 'string' ? HAND_SHAPES[s] || HAND_SHAPES.relax : s || HAND_SHAPES.relax);
// a shape between two, `k` of the way from a to b; a shape with its own joints (`j`, a pose) mixes joint by joint
export function mixShape(a, b, k) {
  const A = shapeOf(a), B = shapeOf(b);
  if (k <= 0) return A;
  if (k >= 1) return B;
  const m = (x, y) => x + (y - x) * k;
  if (A.j || B.j || A.tj || B.tj) { const pa = handPose(A), pb = handPose(B); return { j: pa.map((v, i) => m(v, pb[i])) }; }
  return { f: A.f.map((v, i) => m(v, B.f[i])), th: m(A.th, B.th), op: m(A.op, B.op), sp: m(A.sp, B.sp), gk: m(A.gk || 0, B.gk || 0) };
}
// The old way of saying a grip, [left, right, left index, right index] (one curl a hand, and the index's extra),
// as a shape for each hand. It was that one curl on every finger, the thumb's the same and never brought round,
// which is no hand anybody has: now the curl is the middle of a cascade, the index a little less and the little
// finger more, a little apart while it's open, the thumb curled a shade less than the fingers and brought round
// further the more they close.
export function shapeOfGrip(g, side) {
  const c = g[side > 0 ? 0 : 1] ?? 0.22, ix = g[side > 0 ? 2 : 3] ?? 0, o = Math.max(0, 1 - c);
  return { f: [c - 0.05 + ix, c, c + 0.06, c + 0.12], th: c * 0.9, op: 0.2 + 0.35 * Math.min(1, c), sp: 0.12 * o };
}
// ── A hand with nothing to do ─────────────────────────────────────────────────────────────────────────────────────
// Everybody's free hands were one shape, the same curl on every finger of every person whatever they felt. Now each
// person's resting hand is their own (how far it curls, how far apart the fingers fall, where the thumb lies, a
// little different left and right), it never quite holds still, and the mood moves it: temper and resolve close it,
// fear and puzzling keep the fingers going, ease lets it open, shock throws it wide.
const MOOD_HANDS = {
  angry: { to: 'tense', w: 0.75, fist: 0.35 }, annoyed: { to: 'tense', w: 0.45 }, stern: { to: 'tense', w: 0.4 },
  determined: { to: 'tense', w: 0.55, fist: 0.2 }, grimacing: { to: 'tense', w: 0.6 },
  afraid: { to: 'tense', w: 0.35, fidget: 0.22 }, confused: { fidget: 0.14 }, thinking: { fidget: 0.12 }, bored: { fidget: 0.1, open: 0.1 },
  surprised: { to: 'spread', w: 0.35 }, shocked: { to: 'spread', w: 0.6 },
  happy: { open: 0.12 }, amused: { open: 0.1 }, laughing: { open: 0.18 }, drunk: { open: 0.25 }, tired: { open: 0.2 }, flirty: { open: 0.08 }, smug: { open: 0.06 },
  sad: { curl: 0.12 }, crying: { to: 'tense', w: 0.3, curl: 0.08 },
};
// a number in 0..1 from an id and a salt, the same every frame (FNV-1a with murmur3's finaliser, which keeps ids that
// differ in their last digit apart)
function hash01(id, salt) {
  let h = 2166136261 ^ salt;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// `id`'s free hand on `side` at time t (seconds) in `mood` ({ m, i } as a body carries it, or a mood's name), as a
// shape. Pure: the same id, side, mood and clock give the same hand on every screen.
export function idleHand(id, mood = null, side = 1, t = 0) {
  const s = side > 0 ? 1 : -1, salt = s > 0 ? 0 : 50, r = (n) => hash01(id || 'anon', n + salt) - 0.5, both = (n) => hash01(id || 'anon', n) - 0.5;
  const B = HAND_SHAPES.rest, curl = 0.16 * both(1) + 0.05 * r(2), apart = 0.1 * both(3), thumb = 0.12 * r(4);
  let f = B.f.map((v, i) => v + curl + 0.05 * r(10 + i)), th = B.th + thumb, op = B.op + 0.1 * both(5), sp = Math.max(0, B.sp + apart);
  // breathing: the fingers ease a little open and shut, slowly, out of step with anybody else's
  const br = 0.03 * Math.sin(t * (1.1 + 0.4 * hash01(id || 'anon', 7)) + 6.28 * hash01(id || 'anon', 8 + salt));
  f = f.map((v) => v + br);
  const m = typeof mood === 'string' ? { m: mood, i: 0.8 } : mood, M = m && MOOD_HANDS[m.m], k = M ? Math.max(0, Math.min(1, m.i ?? 0.8)) : 0;
  if (M) {
    if (M.to) {
      const T = HAND_SHAPES[M.to], w = M.w * k;
      f = f.map((v, i) => v + (T.f[i] - v) * w); th += (T.th - th) * w; op += (T.op - op) * w; sp += (T.sp - sp) * w;
    }
    if (M.fist) f = f.map((v) => v + (1.05 - v) * M.fist * k);
    if (M.open) f = f.map((v) => v - M.open * k);
    if (M.curl) f = f.map((v) => v + M.curl * k);
    // the fingers going one after another, index to little, as somebody drums or worries at nothing
    if (M.fidget) {
      const ph = t * (3.2 + 1.5 * hash01(id || 'anon', 9)) + 6.28 * hash01(id || 'anon', 11 + salt);
      f = f.map((v, i) => v + M.fidget * k * Math.max(0, Math.sin(ph - i * 0.9)) ** 2);
      th += 0.5 * M.fidget * k * Math.max(0, Math.sin(ph * 0.5));
    }
  }
  return { f, th, op, sp };
}

// A CLAWED HAND CLOSES LIKE A BEAST'S. A claw rides on its finger's last bone (figure.js clawMesh), so a fist drove
// the four finger claws up to 11 mm into the palm and out of the back of the hand. A clawed hand closes at its
// middle joints instead, the knuckles kept to CLAW_KNUCKLE and the curl they'd have taken given to the joints past
// them, so it hooks rather than balls up and the claws stay out in front of the palm.
export const CLAW_KNUCKLE = 0.3;
export function clawedHand(shape) {
  const P = Float32Array.from(handPose(shape));   // (a copy: a pose is handed back as it is)
  let moved = false;
  for (let fi = 0; fi < 4; fi++) {
    const o = fi * POSE_FINGER, over = P[o] - CLAW_KNUCKLE;
    if (over <= 0) continue;
    P[o] = CLAW_KNUCKLE; P[o + 1] = Math.min(1.35, P[o + 1] + 0.35 * over); P[o + 2] = Math.min(0.95, P[o + 2] + 0.15 * over);
    moved = true;
  }
  return moved ? { j: P } : shape;
}
// What gl/figure-hd.js's uniforms get: each hand's pose (uHandL, uHandR), the forearms' turns (uHandX z, w), and
// what each hand closes round, if anything (uHoldL, uHoldR: a `hold`, below, in the left hand's bind space).
export function handsUniforms(L, R, twL = 0, twR = 0, holdL = null, holdR = null) {
  return { L: handPose(L), R: handPose(R), handX: Float32Array.of(0, 0, twL, twR), holdL: holdUniform(holdL, 1), holdR: holdUniform(holdR, -1) };
}
// A hold is a cylinder a hand's fingers close round, in the left hand's bind space: { at (a point on its axis), dir
// (its axis, a unit), r (its radius) }. Finger and thumb skin bent into it is laid on its surface instead (holdPush),
// as flesh flattens against wood, so a fist closes round a handle as far as a real one does. The right hand's is
// the mirror.
const holdUniform = (h, side) => (h ? Float32Array.of(side * h.at[0], h.at[1], h.at[2], h.r, side * h.dir[0], h.dir[1], h.dir[2], 1) : null);
export function holdPush(p, side, h) {
  if (!h) return p;
  const s = side > 0 ? 1 : -1, at = [s * h.at[0], h.at[1], h.at[2]], dir = [s * h.dir[0], h.dir[1], h.dir[2]];
  const d = [p[0] - at[0], p[1] - at[1], p[2] - at[2]], t = d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2];
  const q = [d[0] - dir[0] * t, d[1] - dir[1] * t, d[2] - dir[2] * t], l = Math.hypot(q[0], q[1], q[2]);
  return l >= h.r || l < 1e-6 ? p : [0, 1, 2].map((i) => at[i] + dir[i] * t + q[i] * (h.r / l));
}
export const handsOfGrip = (g = [0.2, 0.2, 0, 0]) => handsUniforms(shapeOfGrip(g, 1), shapeOfGrip(g, -1));

// ── The joints the shader folds a finger at ─────────────────────────────────────────────────────────────────────
// The left hand's as modelled (scale 1); the right is the mirror. Every hand is built at its own scale about the
// wrist (figure.js handScaleOf, 0.8 to 1.2), and a spidery one with longer bones, so the shader and bendPoint move
// these onto each hand's real joints (jointsAt; uHandK). Baked at one scale they missed every other hand's joints by
// up to 2.5 cm, the last one past the fingertip, and a fist sheared its fingers.
const JOINTS = fingerJointsOf(1), THUMB = thumbJointsOf(1);
// the thumb's first bone's way, root to knuckle, which it rolls about (THUMB_ROLL)
const THUMB_AXIS = (() => { const d = [0, 1, 2].map((i) => THUMB.j[1][i] - THUMB.j[0][i]), l = Math.hypot(...d); return d.map((v) => v / l); })();
export const HAND_WRIST = [0.195, 0.868, -0.004];
// A hand's scale, and how much longer its finger and thumb bones are than modelled (a spidery hand's), as the
// shader's uHandK takes it: [left scale, right scale, finger bones, thumb bones].
export function handKOf(kL, kR = kL, spindly = false) {
  return Float32Array.of(kL, kR, spindly ? SPINDLE.ph : 1, spindly ? SPINDLE.thumb : 1);
}
// The left hand's joints for a hand of scale k (and spidery, if `sp`), in bind space.
const JCACHE = new Map();
export function jointsAt(k = 1, sp = false) {
  const key = Math.round(k * 1000) + (sp ? 's' : '');
  let J = JCACHE.get(key);
  if (J) return J;
  const W = HAND_WRIST, sc = (p) => p.map((v, i) => W[i] + (v - W[i]) * k), fl = sp ? SPINDLE.ph : 1, tl = sp ? SPINDLE.thumb : 1;
  const out = (root, p, l) => root.map((v, i) => v + (p[i] - v) * l);
  J = {
    f: JOINTS.map(({ j }) => ({ K: sc(j[0]), P: sc(out(j[0], j[1], fl)), D: sc(out(j[0], j[2], fl)) })),
    T: [sc(THUMB.j[0]), sc(out(THUMB.j[0], THUMB.j[1], tl)), sc(out(THUMB.j[0], THUMB.j[2], tl))],
    S: sc(THUMB_SWING_AT),
  };
  JCACHE.set(key, J);
  return J;
}
// How each finger was modelled bent at its knuckle and its two joints (figure.js handSculpt's F `bend`), which a
// curl under nothing takes out again, with a little more at the knuckle so an open hand bends back.
const MODELLED = [[0.1, 0.34, 0.26], [0.14, 0.4, 0.3], [0.2, 0.46, 0.32], [0.28, 0.52, 0.34]].map(([a, b, c]) => [a + 0.25, b + 0.05, c]);
// How far each joint folds, past as modelled, for a curl of 1: a closed fist.
export const HAND_FLEX = [1.3, 1.25, 0.8];
// The same for a power grip round a handle (a bat): the knuckle bends less and the two finger joints more, so the
// fingers wrap round what's in the palm instead of their first bones sweeping through it. A shape's `gk` (0 to 1)
// is how far toward this its fingers fold; fitted against a bat's handle (diamond/figure-rig.js HAND_HOLD.bat).
export const GRIP_FLEX = [0.6, 1.7, 1.1];
// ── The hand's joints ─────────────────────────────────────────────────────────────────────────────────────────────
// A pose is twenty angles, radians, each how far a joint is folded past as modelled (under nothing it straightens):
// for the index, middle, ring and little fingers in turn the knuckle, the middle joint, the last joint and how far
// the finger is swung forward of its neighbours at the knuckle (POSE_FINGER of them each); then the thumb's root,
// how far it's swung across the palm there, its knuckle and its last joint. The left hand's, as positive folds it;
// gl/figure-hd.js mirrors them onto the right. Fifteen hinges a hand, which every figure has: ROOM's people as well
// as the ballplayers.
export const POSE_FINGER = 4, POSE_THUMB = 16, POSE_LEN = 20;
// How a shape's thumb curl (`th`) shares out over the thumb's three joints, and its swing (`op`) at the root. As one
// curl it was a bend growing along the whole thumb, 0.61 rad at the tip, which can't wrap a handle or a ball; then
// 0.61 over the three joints, which left a fist's thumb sticking out past the fingers. A real thumb's base joint bends
// about 0.5 rad, its knuckle 0.9 and its last joint 1.3; a curl of 1 is a little short of all of that.
export const THUMB_SPLIT = [0.3, 0.55, 0.62], THUMB_SWING = 0.9;
// As the thumb swings across the palm it turns on its own length too (the base joint is a saddle, so bringing the
// thumb over pronates it), until its pad faces the fingers' pads instead of their sides: radians of turn for each
// radian of swing. Without it a pinch met the index on the thumb's edge.
export const THUMB_ROLL = 0.75;
// A shape as a pose: one with its own joints (`j`) is that, and one in curls is worked out as the shader used to;
// a shape in curls may still set its thumb joint by joint (`tj`: the root, the swing, the knuckle, the last joint).
export function handPose(shape) {
  const H = shapeOf(shape);
  if (H.j) return H.j instanceof Float32Array && H.j.length === POSE_LEN ? H.j : Float32Array.from({ length: POSE_LEN }, (_, i) => +H.j[i] || 0);
  const out = new Float32Array(POSE_LEN), gk = H.gk || 0, sp = H.sp || 0;
  for (let fi = 0; fi < 4; fi++) {
    const g = H.f[fi], o = fi * POSE_FINGER;
    const a = g >= 0 ? HAND_FLEX.map((x, i) => (x + (GRIP_FLEX[i] - x) * gk) * g) : MODELLED[fi].map((x) => x * g);
    out[o] = a[0]; out[o + 1] = a[1]; out[o + 2] = a[2]; out[o + 3] = -sp * (1.5 - fi) * 0.16;
  }
  const c = H.th || 0;
  out[POSE_THUMB] = c * THUMB_SPLIT[0]; out[POSE_THUMB + 1] = (H.op || 0) * THUMB_SWING; out[POSE_THUMB + 2] = c * THUMB_SPLIT[1]; out[POSE_THUMB + 3] = c * THUMB_SPLIT[2];
  if (H.tj) for (let i = 0; i < 4; i++) out[POSE_THUMB + i] = H.tj[i];
  return out;
}
// Several shapes at once, each with its weight ([[shape, w], ...]), as one: a lone shape is itself, more are their
// poses mixed joint by joint.
export function shapeMix(list) {
  if (!list || !list.length) return HAND_SHAPES.relax;
  if (list.length === 1) return list[0][0];
  const out = new Float32Array(POSE_LEN);
  let sum = 0;
  for (const [sh, w] of list) { const P = handPose(sh); for (let i = 0; i < POSE_LEN; i++) out[i] += P[i] * w; sum += w; }
  if (sum > 1e-6) for (let i = 0; i < POSE_LEN; i++) out[i] /= sum;
  return { j: out };
}
// Where the thumb swings across the palm about: an upright line by its root.
export const THUMB_SWING_AT = [0.188, 0, 0.026];

// ⚠ PICKED BY A CHAIN OF SELECTS, NEVER BY INDEXING A CONST ARRAY WITH A VARIABLE. ANGLE's D3D back end turns
// a variable index into a const array into a function per array, and the figure's ~114k-character shader then
// took the driver minutes to compile and failed to link with an empty log, hanging the page meanwhile.
const vec = (p) => `vec${p.length}(${p.map((x) => x.toFixed(5)).join(', ')})`;
const pick = (name, type, vals) => `${type} ${name}(int i) { return i == 0 ? ${vec(vals[0])} : i == 1 ? ${vec(vals[1])} : i == 2 ? ${vec(vals[2])} : ${vec(vals[3])}; }`;
export const FINGER_GLSL = [
  pick('fjK', 'vec3', JOINTS.map((J) => J.j[0])),
  pick('fjP', 'vec3', JOINTS.map((J) => J.j[1])),
  pick('fjD', 'vec3', JOINTS.map((J) => J.j[2])),
  pick('fjT', 'vec2', JOINTS.map((J) => J.t)),
  // the thumb's root, knuckle and last joint, where along it the two fall, and the line it swings across the palm on
  `const vec3 THK = ${vec(THUMB.j[0])}, THM = ${vec(THUMB.j[1])}, THI = ${vec(THUMB.j[2])}, THS = ${vec(THUMB_SWING_AT)};`,
  `const vec2 THT = ${vec(THUMB.t)};`,
  // the thumb's first bone's way, which it rolls about as it swings, and by how much (THUMB_ROLL)
  `const vec3 THA = ${vec(THUMB_AXIS)};`,
  `const float TROLL = ${THUMB_ROLL.toFixed(4)};`,
].join('\n');

// ── The bend in JS, point for point as gl/figure-hd.js handXf does it ──────────────────────────────────────────
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function turnAbout(p, axis, a, c) {
  const co = Math.cos(a), s = Math.sin(a), d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  if (Array.isArray(axis)) {
    // about a unit line through c (Rodrigues), as gl/figure-hd.js turnU
    const [x, y, z] = axis, dt = x * d[0] + y * d[1] + z * d[2], cr = [y * d[2] - z * d[1], z * d[0] - x * d[2], x * d[1] - y * d[0]];
    return [0, 1, 2].map((i) => c[i] + d[i] * co + cr[i] * s + axis[i] * dt * (1 - co));
  }
  if (axis === 'z') return [c[0] + co * d[0] - s * d[1], c[1] + s * d[0] + co * d[1], p[2]];
  if (axis === 'x') return [p[0], c[1] + co * d[1] - s * d[2], c[2] + s * d[1] + co * d[2]];
  return [c[0] + co * d[0] + s * d[2], p[1], c[2] - s * d[0] + co * d[2]];
}
// a point on finger `fi` (0 the index to 3 the little finger, 4 the thumb), `t` of the way along it, bent to `shape`
// (a shape or a pose), on a hand of scale `k` (figure.js handScaleOf), spidery if `sp`
export function bendPoint(p, side, fi, t, shape, k = 1, sp = false) {
  const A = shape instanceof Float32Array ? shape : handPose(shape), s = side > 0 ? 1 : -1, m = (q) => [q[0] * s, q[1], q[2]], JA = jointsAt(k, sp);
  if (fi === 4) {
    const o = POSE_THUMB, [T0, T1, T2] = JA.T.map(m);
    let q = turnAbout(p, 'z', -s * A[o + 3] * sstep(THUMB.t[1] - 0.06, THUMB.t[1] + 0.04, t), T2);
    q = turnAbout(q, 'z', -s * A[o + 2] * sstep(THUMB.t[0] - 0.07, THUMB.t[0] + 0.05, t), T1);
    q = turnAbout(q, 'z', -s * A[o] * sstep(0, 0.12, t), T0);
    if (A[o + 1]) {
      q = turnAbout(q, m(THUMB_AXIS), s * A[o + 1] * THUMB_ROLL * sstep(0, 0.12, t), T0);
      q = turnAbout(q, 'y', -s * A[o + 1], m(JA.S));
    }
    return q;
  }
  const J = JOINTS[fi], { K: K0, P: P0, D: D0 } = JA.f[fi], [K, P, D] = [K0, P0, D0].map(m), o = fi * POSE_FINGER;
  let q = turnAbout(p, 'z', -s * A[o + 2] * sstep(J.t[1] - 0.06, J.t[1] + 0.04, t), D);
  q = turnAbout(q, 'z', -s * A[o + 1] * sstep(J.t[0] - 0.07, J.t[0] + 0.05, t), P);
  q = turnAbout(q, 'z', -s * A[o] * sstep(0, 0.14, t), K);
  if (A[o + 3]) q = turnAbout(q, 'x', A[o + 3], [0, K[1], K[2]]);
  return q;
}
// Where a hand bent to `shape` closes, in bind space: halfway between the tips of the index and the thumb. `k` is the
// hand's scale (figure.js handScaleOf).
export function pinchOf(side, shape, k) {
  const tips = fingerTipsOf(side, k), a = bendPoint(tips[0], side, 0, 1, shape, k), b = bendPoint(tips[4], side, 4, 1, shape, k);
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}
