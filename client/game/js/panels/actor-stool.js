// SAT ON A BAR STOOL. A round stool is higher than a chair, and somebody on one has somewhere else to put their feet: one
// flat on the floor beside it, and the other heel hooked on the ring with its knee out to the side. Until 2026-12-29 they
// were sat in a chair's pose raised 30 cm, both feet in the air and both knees through the front of the bar.
//
// stoolPose lays those legs on whatever seated clip is playing, with the hips up at the seat's height and the floor where
// the floor is: the body isn't raised by its host any more, since a foot's on the ground. That also makes getting on one
// the ordinary sit-down (actor-seat.js seatMove), only further up, with one foot that hardly leaves the floor.
//
// stoolSpin is the turn on it: getting on, they sit with their back to it from beside it (room-stools.js says where) and
// swivel round to the bar with a hand on its edge; getting off, they swivel out first. The frame turns with the seat, so
// here the foot on the floor is held to it and takes a step or two of its own, and the head and chest go first.
//
// gl/room-people.js figurePeople runs both; scripts/shapes/room-stools.mjs is the gate.
import { SHIFT_S, roll } from './actor-seat.js';
const DEG = Math.PI / 180;
// `z`: how far off the middle of the seat they stand to get on, closer than to a chair (SEAT.z), or the first foot down off
// the ring reached so far ahead it pulled the hips down into the seat; `step`: how high a foot's lifted on its step round
export const STOOL = { on: true, z: 0.3, step: 0.035 };
if (typeof globalThis !== 'undefined') globalThis.__stool = STOOL;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const mix = (a, b, k) => a + (b - a) * k;

// Ways of sitting on one, each [with room for their knees, up against a bar]. `ring` is the hooked foot: how far round
// the ring from straight ahead (`at`), how far out the knee goes (`out`), how far the toes hang (`toe`), degrees. `floor`
// is the other: where its ankle stands off the middle of the seat (`x` out to its side, `z` ahead, metres), the way it
// points (`turn`) and its knee (`out`). The trunk's turns are degrees [forward, to the hooked side, tipped to it].
export const STOOL_SITS = {
  // square to it, near enough, the weight a little over the foot on the floor
  hooked: { w: 3, ring: { at: [16, 50], out: [22, 76], toe: 14 }, floor: { x: [0.15, 0.2], z: [0.17, 0.03], turn: [10, 30], out: [8, 30] },
    pelvis: [0, 3, -3], spine: [3, -2, 3], chest: [1, -2, 1], head: [0, 0, 1] },
  // turned across it toward the hooked side, the shoulders back round to the bar
  turned: { w: 2, ring: { at: [34, 56], out: [30, 74], toe: 10 }, floor: { x: [0.1, 0.2], z: [0.21, 0.03], turn: [0, 26], out: [-2, 34] },
    pelvis: [0, 16, -2], spine: [2, -7, 2], chest: [1, -8, 1], head: [0, -2, 2] },
  // sat well back, the foot on the floor a long way out in front (never at a bar: there's no room for it)
  long: { w: 1.6, open: true, ring: { at: [10, 10], out: [16, 16], toe: 18 }, floor: { x: [0.14, 0.14], z: [0.4, 0.4], turn: [12, 12], out: [6, 6] },
    pelvis: [-3, -3, 3], spine: [-5, 2, -3], chest: [-2, 3, -1], head: [3, -1, 0] },
};
// How close `near` metres to a bar is: 0 room to spare, 1 up against it
// (and over 1 for long legs with hardly any)
const tightOf = (near, size = 1) => { const room = near - 0.6 * (size - 1); return 1 - smooth(0.4, 0.62, room) + 0.4 * clamp((0.36 - room) / 0.14); };
// How `id` is sat on a stool at `t` (seconds, a clock everybody shares), with `near` metres to whatever's ahead: two ways
// of their own, one for a few minutes and then the other. { name, side ('L' or 'R', the hooked foot), n }. In a `row` of them
// set close, everybody hooks the same foot, or two neighbours' knees are out into each other
export function stoolSit(id, t, near = 1, row = false) {
  const s = String(id), can = Object.keys(STOOL_SITS).filter((k) => !STOOL_SITS[k].open || near > 0.8), mine = [], pool = can.slice();
  for (let j = 0; j < 2 && pool.length; j++) {
    let x = roll(s, 61 + j) * pool.reduce((n, k) => n + STOOL_SITS[k].w, 0), pick = pool[0];
    for (const k of pool) { x -= STOOL_SITS[k].w; if (x <= 0) { pick = k; break; } }
    mine.push(pick); pool.splice(pool.indexOf(pick), 1);
  }
  const period = SHIFT_S[0] + (SHIFT_S[1] - SHIFT_S[0]) * roll(s, 63), n = Math.floor((t + roll(s, 64) * period) / period), i = ((n % mine.length) + mine.length) % mine.length;
  return { name: mine[i], side: row || roll(s, 66 + i) < 0.5 ? 'L' : 'R', n };
}

// How long a turn of `d` radians on the seat takes, seconds, and where it is at `p` of the way through: `e` how far the
// seat's come, `g` how far the foot on the floor has been stepped round after it, `up` how far that foot's lifted
export const spinTime = (d) => (Math.abs(d) < 0.02 ? 0 : 0.6 + Math.abs(d) / (105 * DEG));
export function spinAt(p, d) {
  const n = Math.max(1, Math.round(Math.abs(d) / (48 * DEG)));
  let g = 0, up = 0;
  for (let i = 0; i < n; i++) { const u = clamp((p * n - i - 0.28) / 0.6), v = clamp((u - 0.12) / 0.76); g += v * v * (3 - 2 * v) / n; up = Math.max(up, Math.sin(Math.PI * u)); }
  return { e: smooth(0.03, 0.97, p), g, up };
}

// K: actor3d.js's own rig, as actor-seat.js attituder has it, with actor-plant.js's legTo, footTo and ankleAt
export function stooler(K) {
  const { fk, B, replant, legTo, footTo, ankleAt, zeroR } = K, [, ty, tz] = K.toe, ay = K.ankle;
  const lowest = (W) => { let l = Infinity; for (const s of ['L', 'R']) for (const [z, y] of K.sole) { const M = W[B[(z > tz ? 'toe' : 'foot') + s]], yy = z > tz ? y - (ay + ty) : y - ay, zz = z > tz ? z - tz : z; l = Math.min(l, M[13] + M[5] * yy + M[9] * zz); } return l; };
  // the hips over the floor, sat on a plain chair: a stool's are higher by its lift
  const R0 = K.rest(), HIPS = R0.root[1] - lowest(fk(R0));
  const turnTo = (h, e) => { const c = Math.cos(h), s = Math.sin(h), ce = Math.cos(e), se = Math.sin(e); return (y, z) => { const yy = ce * y - se * z, zz = se * y + ce * z; return [s * zz, yy, c * zz]; }; };
  // P: a seated clip's pose. st: { lift (metres over a chair's seat), ring: { y, r } (its top and its radius) or null, near };
  // `size`: how long their legs are, 1 the rig's own
  function stoolPose(P, st, name, side = 'L', size = 1) {
    const A = STOOL_SITS[name];
    if (!A) return P;
    const sg = side === 'R' ? -1 : 1, other = side === 'L' ? 'R' : 'L', k = tightOf(st.near ?? 1, size), at = (v) => mix(v[0], v[1], k);
    const add = (b, v) => { if (!v) return; const i = B[b] * 3; P.r[i] += v[0] * DEG; P.r[i + 1] += sg * v[1] * DEG; P.r[i + 2] -= sg * v[2] * DEG; };
    add('pelvis', A.pelvis); add('spine', A.spine); add('chest', A.chest); add('head', A.head);
    const floor = P.root[1] - HIPS;
    P.root[1] += st.lift; P.root[2] -= 0.04 * Math.min(1, k) + 0.12 * Math.max(0, k - 1);
    for (const s of ['L', 'R']) for (const b of ['thigh', 'shin', 'foot', 'toe']) zeroR(P, b + s);
    const W = fk(P), F = (s) => Float64Array.from(W[B['thigh' + s]]);
    // the foot on the floor, flat, the knee out over it
    { const q = A.floor, h = -sg * at(q.turn) * DEG, S = legTo(P, F(other), other, [-sg * at(q.x), floor + ankleAt(0)[0], at(q.z)], -sg * (at(q.out) + 24 * Math.max(0, k - 1)) * DEG); footTo(P, other, S, h, 0, 0); }
    // the other's arch over the ring, the heel behind it (or, with no ring, up on its toes under the seat)
    const q = A.ring, a = at(q.at) * DEG, ring = st.ring || { y: 0.02, r: 0.12 }, e = (st.ring ? q.toe : 38) * DEG, h = sg * (a + 0.12), v = turnTo(h, e)(ay, -0.015);
    const S = legTo(P, F(side), side, [sg * Math.sin(a) * ring.r + v[0], floor + ring.y + v[1], Math.cos(a) * ring.r + v[2]], sg * at(q.out) * DEG);
    footTo(P, side, S, h, e / DEG, 0);
    P.legs = undefined;
    return P;
  }
  // Turning on it: `d` the whole turn (radians, positive to their left), `p` how far through it they are, `side` the hooked foot
  stoolPose.spin = (P, p, d, side = 'L') => {
    const { e, g, up } = spinAt(p, d), other = side === 'L' ? 'R' : 'L', was = { r: P.r.slice(), root: P.root.slice() }, sn = Math.sign(d);
    // the head first and the chest after it, pulling the hips round
    const lead = Math.sin(Math.PI * smooth(0, 0.92, p)), look = Math.sin(Math.PI * smooth(0, 0.8, p)), y = (b, v) => { P.r[B[b] * 3 + 1] += sn * v * DEG; };
    y('spine', 5 * lead); y('chest', 8 * lead); y('neck', 7 * look); y('head', 13 * look);
    P.r[B.spine * 3] += 5 * lead * DEG;
    replant(P, was, [other], { [other]: [0, STOOL.step * up, 0] }, { [other]: d * (g - e) });
    P.legs = undefined;
    return P;
  };
  stoolPose.hips = HIPS;
  return stoolPose;
}
