// WAYS OF STANDING: how somebody's stood, under whatever standing clip is playing (docs/proposals/animation-blending.md "Ways of standing").
//
// Every standing clip was drawn on one stance: the same two footholds, the hips dropped the same 3.5 degrees, the weight
// on the right leg. A clip moved the arms and the head and the body under them never changed, so a room of people stood
// like one person copied. This is the standing half of what actor-seat.js ATTITUDES does for a chair.
//
// What it's held to was measured on people:
//   - they stand one of two ways, about even or right over on one leg, 87% of the weight on it, and nothing much in
//     between; women spend 37% of the time on one leg and men 14% (Prado-Rico & Duarte 2019, as Leeuwis et al. 2026
//     quote it);
//   - left to choose, the heels are 17 cm apart and the feet 14 degrees open, and people vary a lot (McIlroy & Maki 1997);
//   - they go over onto the other side every 199 s, give or take 148, and fidget, over and back, about every 49
//     (Duarte & Zatsiorsky 1999).
//
// Over on one leg, the hip that's holding them up rides high and sticks out, the other drops and its knee goes soft, and
// the shoulders tip the other way to keep the head over the foot: the sculptors' contrapposto.
//
// Each person has three stances off their id, stands in one for a few minutes and shuffles into the next, a foot at a
// time with the weight on the other. All of it is a function of the id and the clock everybody shares, so two people
// watching see the same. The clip keeps its arms and its head. scripts/shapes/actor-stand.mjs is the gate.
import { hangOf } from './actor-layers.js';
import { stepFeet } from './actor-moments.js';

const DEG = Math.PI / 180, TAU = Math.PI * 2;
export const STAND = {
  on: true,
  shift: [90, 310],      // seconds in a stance, by their id
  step: 3.2,             // seconds to shuffle into the next
  lift: 0.028,           // metres a foot comes up on the way
  fidget: [33, 65],      // seconds between fidgets, by their id
  fidgetS: 2.8,          // how long one takes
  give: 0.9996,          // how straight the standing leg is: locked knees are 1 (idle's 0.997 is a 9 degree bend)
  soft: 0.0015,          // and how little two legs sharing the weight let the hips down (actor-plant.js)
};
if (typeof globalThis !== 'undefined') globalThis.__stand = STAND;

// A stance. `lead` is the leg with the weight on it, `free` the other: metres out from the middle and ahead, degrees the
// toes point out. `weight` is the lead leg's share. The trunk's turns are degrees [forward, to the lead side, tipped to the
// lead side], as ATTITUDES has them: a pelvis tipped away from the lead side is a hip that's dropped. `out` pushes the
// hips over the lead leg, metres. `w`: how common, [women, men].
export const STANCES = {
  // about even, one foot a little ahead
  easy: { w: [2.2, 3], weight: 0.56, lead: { x: 0.085, z: -0.012, turn: 4 }, free: { x: 0.088, z: 0.035, turn: 7 },
    pelvis: [0, -2, -1.1], spine: [0, 1, 1.4], chest: [0, 1, 1.3], head: [0, 0, -0.8] },
  // the feet planted wide
  wide: { w: [0.5, 2.4], weight: 0.53, lead: { x: 0.14, z: 0, turn: 8 }, free: { x: 0.145, z: 0.02, turn: 10 },
    pelvis: [0, 0, -0.8], spine: [-1, 1, 0.8], chest: [0, -1, 0.8], head: [0, 0, -0.5] },
  // a foot half a step ahead, the weight back
  ahead: { w: [1.6, 2.2], weight: 0.64, lead: { x: 0.08, z: -0.07, turn: 12 }, free: { x: 0.085, z: 0.11, turn: 2 },
    pelvis: [0, 6, -2.5], spine: [-1, -3, 2.4], chest: [0, -3, 1.8], head: [0, 0, -1.2] },
  // over on one hip, the other leg out in front with its knee soft
  hip: { w: [1.7, 0.85], one: true, weight: 0.87, out: 0.022, lead: { x: 0.055, z: -0.02, turn: 5 }, free: { x: 0.14, z: 0.085, turn: 17 },
    pelvis: [0, -5, -6], spine: [0, 2, 5], chest: [0, 3, 4.6], neck: [0, 0, -2], head: [0, 0, -2.6] },
  // over on one leg with the feet close, the other knee turned in across it
  knee: { w: [0.95, 0.05], one: true, weight: 0.86, out: 0.018, lead: { x: 0.04, z: -0.025, turn: 7 }, free: { x: 0.075, z: 0.06, turn: 1 },
    pelvis: [0, 3, -6.5], spine: [0, -1, 5.4], chest: [0, -2, 4.4], neck: [0, 0, -1.5], head: [0, 0, -2.4] },
};
// The line from the side, on every stance, times how much of a sloucher they are: the hips a little ahead of the ankles,
// the upper back round behind them, the head carried forward and level. `back` is off the middle of the soles, where
// plant has them, to about 5 cm ahead of the ankles.
const LINE = { back: 0.03, dz: 0.014, pelvis: -1.6, spine: -2.6, chest: 4.4, neck: 3.4, head: -3 };

// The standing clips one goes under. Not a job, a dance, a gait or a blow: their legs are the point of them.
export const STAND_CLIPS = /^(idle(?!Shift|Sway|Rock|Tap)|mo\.|wait$|listen$|talk$|phone$|phoneScroll$|smoke$|cough$|shiver$|cold(Rub|Blow)$|hot(Fan|Tug|Brow|Sag)$)/;
// a clip that only moved the weight about, which a stance does itself now, and the quiet one played for it
export const STEADY = { idleShift: 'idleLook', idleSway: 'idleSigh', idleRock: 'idleRoll', idleTap: 'idleLook' };
// what somebody's `kind` may be (gl/room-people.js idlePlan) for it: about in a room, not at a job
export const STAND_KINDS = new Set(['stand', 'cool', 'cold', 'warm', 'hot']);
// the clips whose hands are on the hips, in the pockets or behind the back: they stay there when the hips move
const ON_HIPS = /^idle(Hip|HipR|Hips|Pockets|Behind)$/;

// metres above the hips' joint: a hand below the first goes with the hips, above the second with the spine
const WAIST = [-0.08, 0.04];

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
// a number 0 to 1 off a string and a slot (FNV-1a with murmur3's finaliser, so ids that differ in a last digit don't cluster)
function roll(s, n) {
  let h = 0x811c9dc5 ^ n;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// How `id` is stood at `t` (seconds, a clock everybody shares). Returns { name, side ('L' or 'R', the leg with the
// weight), was (the stance they're coming from, while they are), u (how far into the shuffle, 1 once done), fidget
// (-1 to 1), and what's theirs in every stance: width, turn, slack, ph }.
export function standAttitude(id, t, o = {}) {
  const s = String(id), k = o.male ? 1 : 0, pool = Object.keys(STANCES), mine = [];
  while (mine.length < 3) {
    let x = roll(s, 41 + mine.length) * pool.reduce((sum, n) => sum + STANCES[n].w[k], 0), pick = pool[0];
    for (const n of pool) { x -= STANCES[n].w[k]; if (x <= 0) { pick = n; break; } }
    mine.push(pick); pool.splice(pool.indexOf(pick), 1);
  }
  const period = mix(STAND.shift[0], STAND.shift[1], roll(s, 37)), at = t / period + roll(s, 38), n = Math.floor(at), since = (at - n) * period;
  // the first they drew is the one they go back to: it, another, it, the third; and from one leg to the other each time
  const of = (m) => { const q = ((m % 4) + 4) % 4; return { name: mine[q === 1 ? 1 : q === 3 ? 2 : 0], side: ((m & 1) === 1) !== (roll(s, 40) < 0.5) ? 'L' : 'R' }; };
  const u = clamp(since / STAND.step), fp = mix(STAND.fidget[0], STAND.fidget[1], roll(s, 44)), fa = t / fp + roll(s, 45), fn = Math.floor(fa), fs = (fa - fn) * fp;
  const fid = since > STAND.step + 1 && period - since > STAND.fidgetS && fs < STAND.fidgetS ? Math.sin(Math.PI * fs / STAND.fidgetS) ** 2 * (roll(s, 1000 + (fn % 997)) < 0.7 ? -1 : 1) : 0;
  return { ...of(n), was: u < 1 ? of(n - 1) : null, u, fidget: fid, t, width: mix(0.82, 1.2, roll(s, 46)), turn: mix(-4, 4.5, roll(s, 47)), slack: mix(0.35, 1.25, roll(s, 48)), ph: roll(s, 49) * TAU };
}

// K = { fk, fkLegs, B, plant, clipPose (a clip's own pose by name and phase, nothing laid on it, and whether it's captured) }
export function stander(K) {
  const { fk, B, plant } = K, TRUNK = ['pelvis', 'spine', 'chest', 'neck', 'head'], at = (b) => B[b] * 3;
  // A clip's own stance, taken off before this one goes on: the turns and tips it starts from, or a captured one's
  // average (its lean forward and back is the person's, and stays).
  const bases = new Map();
  function baseOf(clip) {
    let b = bases.get(clip);
    if (b) return b;
    const c = K.clipPose(clip, 0), N = c?.mocap ? 12 : 1;
    b = Object.fromEntries(TRUNK.map((n) => [n, [0, 0]]));
    for (let i = 0; i < N; i++) { const P = K.clipPose(clip, i / N)?.P; if (P) for (const n of TRUNK) { b[n][0] += P.r[at(n) + 1] / N; b[n][1] += P.r[at(n) + 2] / N; } }
    bases.set(clip, b);
    return b;
  }
  // A stance as plain numbers, in the figure's own frame: each foot, the left leg's share, the trunk's turns
  function setOf({ name, side }, A) {
    const S = STANCES[name] || STANCES.easy, sg = side === 'R' ? -1 : 1, foot = (f, s) => ({ x: s * f.x * A.width, z: f.z, turn: f.turn + A.turn }), lead = foot(S.lead, sg), free = foot(S.free, -sg);
    const v = (b) => { const a = S[b] || [0, 0, 0]; return [(a[0] + (LINE[b] || 0) * A.slack) * DEG, sg * a[1] * DEG, -sg * a[2] * DEG]; };
    return { bend: S.one ? 0.36 : 1, L: sg > 0 ? lead : free, R: sg > 0 ? free : lead, w: sg > 0 ? S.weight : 1 - S.weight, dx: sg * (S.out || 0), t: TRUNK.map(v) };
  }
  const three = (a, b, k) => a.map((x, i) => mix(x, b[i], k));
  // the wrist of side `s` kept where it was on the body, which has moved under the shoulders: the elbow opened or shut to
  // reach it and the whole arm swung onto it. A hand on the waist goes with the spine as much as the hips, as the cloth
  // under it does: carried by the hips alone it hung in the air beside a waist that had bent away from it.
  function keep(P, s, W0) {
    const T0 = W0[B['hand' + s]], own = (b) => { const m = W0[B[b]], d = [T0[12] - m[12], T0[13] - m[13], T0[14] - m[14]]; return [0, 1, 2].map((c) => d[0] * m[c * 4] + d[1] * m[c * 4 + 1] + d[2] * m[c * 4 + 2]); };
    const qp = own('pelvis'), qs = own('spine'), up = smooth(WAIST[0], WAIST[1], qp[1]);
    const pos = (m) => [m[12], m[13], m[14]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = (a) => Math.hypot(...a);
    let W = fk(P);
    const on = (b, q) => { const m = W[B[b]]; return [0, 1, 2].map((r) => m[12 + r] + m[r] * q[0] + m[4 + r] * q[1] + m[8 + r] * q[2]); }, Tp = on('pelvis', qp), Ts = on('spine', qs), T = Tp.map((x, i) => mix(x, Ts[i], up));
    for (let i = 0; i < 3; i++) {
      const S = pos(W[B['uarm' + s]]), E = pos(W[B['farm' + s]]), H = pos(W[B['hand' + s]]), a = len(sub(E, S)), b = len(sub(H, E)), want = clamp(len(sub(T, S)), Math.abs(a - b) + 0.01, a + b - 0.002);
      const bend = (r) => Math.PI - Math.acos(clamp((a * a + b * b - r * r) / (2 * a * b), -1, 1));
      P.r[at('farm' + s)] -= bend(want) - bend(len(sub(H, S)));
      W = fk(P);
      // the least turn that brings the wrist's way round to the target's, in the chest's frame, ahead of the arm's own
      const C = W[B.chest], loc = (v) => { const l = len(v) || 1; return [0, 1, 2].map((c) => (v[0] * C[c * 4] + v[1] * C[c * 4 + 1] + v[2] * C[c * 4 + 2]) / l); };
      const u = loc(sub(pos(W[B['hand' + s]]), S)), v = loc(sub(T, S)), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], c = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], g = 1 / (1 + Math.max(-0.99, c));
      const Q = [c + g * x[0] * x[0], g * x[0] * x[1] - x[2], g * x[0] * x[2] + x[1], g * x[0] * x[1] + x[2], c + g * x[1] * x[1], g * x[1] * x[2] - x[0], g * x[0] * x[2] - x[1], g * x[1] * x[2] + x[0], c + g * x[2] * x[2]];
      const U = W[B['uarm' + s]], R = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) R.push(C[r * 4] * U[k * 4] + C[r * 4 + 1] * U[k * 4 + 1] + C[r * 4 + 2] * U[k * 4 + 2]);
      const M = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) M.push(Q[r * 3] * R[k] + Q[r * 3 + 1] * R[3 + k] + Q[r * 3 + 2] * R[6 + k]);
      // (fk's order, Rz·Rx·Ry)
      P.r[at('uarm' + s)] = Math.asin(clamp(M[7], -1, 1)); P.r[at('uarm' + s) + 1] = Math.atan2(-M[6], M[8]); P.r[at('uarm' + s) + 2] = Math.atan2(-M[1], M[4]);
      W = fk(P);
    }
  }
  // P: a standing clip's pose, changed in place. A: standAttitude's. clip: the clip it is.
  return function stand(P, A, clip) {
    const to = setOf(A, A), from = A.was ? setOf(A.was, A) : to, u = A.u, k = A.was ? smooth(0.1, 0.92, u) : 1, base = baseOf(clip), r = P.r;
    const W0 = ON_HIPS.test(clip) ? fk(P) : null, hang = ['L', 'R'].map((s) => hangOf(r, s)), tip = () => [0, 2].map((a) => r[at('pelvis') + a] + r[at('spine') + a] + r[at('chest') + a]), t0 = tip();
    // the sway of somebody stood still, and a fidget: over a little and back
    const n1 = Math.sin(TAU * 0.11 * A.t + A.ph), n2 = Math.sin(TAU * 0.043 * A.t + 2.1 * A.ph), sway = 0.6 * n1 + 0.4 * n2;
    let w = mix(from.w, to.w, k) + 0.012 * sway + 0.13 * A.fidget * (to.w > 0.5 ? 1 : -1);
    // the shuffle: over onto the foot that's staying, the other moved; over onto that, and the first moved
    const feet = { L: { ...to.L }, R: { ...to.R } };
    if (A.was) {
      const first = from.w > 0.5 ? 'R' : 'L', second = first === 'L' ? 'R' : 'L', on = (s) => (s === 'L' ? 0.86 : 0.14);
      for (const [s, a, b] of [[first, 0.2, 0.4], [second, 0.62, 0.82]]) {
        const f = from[s], g = to[s], far = Math.hypot(g.x - f.x, g.z - f.z) + Math.abs(g.turn - f.turn) * 0.002, x = smooth(a, b, u), up = Math.sin(Math.PI * clamp((u - a) / (b - a)));
        feet[s] = { x: mix(f.x, g.x, x), z: mix(f.z, g.z, x), turn: mix(f.turn, g.turn, x), lift: STAND.lift * up * clamp(far / 0.05), heel: 9 * up * clamp(far / 0.05) };
      }
      w = u < 0.31 ? mix(from.w, on(second), smooth(0, 0.26, u)) : u < 0.72 ? mix(on(second), on(first), smooth(0.33, 0.68, u)) : mix(on(first), to.w, smooth(0.74, 1, u));
    }
    // a moment that uses the legs (actor-moments.js MOMENT_STEPS): out of this stance and back to it
    const st = P.steps, on = st ? stepFeet(feet, st, plant.pad) : feet;
    if (st) w = mix(w, st.w, st.k);
    TRUNK.forEach((b, j) => {
      const i = at(b), v = three(from.t[j], to.t[j], k), keepOwn = b === 'pelvis' ? 0.5 : 1;
      r[i] += v[0];
      r[i + 1] = v[1] + keepOwn * (r[i + 1] - (b === 'pelvis' || b === 'spine' || b === 'chest' ? base[b][0] : 0));
      // (somebody already over on one leg can't bend so far to the side as well, or their head's out past their feet)
      r[i + 2] = v[2] + keepOwn * mix(from.bend, to.bend, k) * (r[i + 2] - base[b][1]);
    });
    r[at('pelvis') + 2] += 0.5 * DEG * sway; r[at('spine') + 1] += 1.6 * DEG * A.fidget;
    // an arm that's hanging hangs from the shoulder, straight down, whatever the back's doing
    const t1 = tip();
    ['L', 'R'].forEach((s, j) => { r[at('uarm' + s)] -= hang[j] * (t1[0] - t0[0]); r[at('uarm' + s) + 2] -= hang[j] * (t1[1] - t0[1]); });
    plant(P, on, { weight: clamp(w, 0.03, 0.97), give: STAND.give, soft: STAND.soft, sink: st?.sink || 0, dx: mix(from.dx, to.dx, k) * (1 - (st?.k || 0)) + 0.003 * n1, dz: (st?.dz || 0) + LINE.dz * A.slack - LINE.back + 0.003 * n2 });
    if (W0) ['L', 'R'].forEach((s, j) => { if (hang[j] < 0.5) keep(P, s, W0); });
    P.legs = undefined;
    return P;
  };
}
