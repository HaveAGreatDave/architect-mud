// CLUB DANCING: steps, arms and a body on the beat, put together differently by everybody who dances.
//
// The Cherry Pit's floor had two kinds of dance. The captured ones (actor-dance.js) are good and there are four of them. The
// hand-written ones moved the arms: half of the floor's list never lifted a foot and carried the hips 3 to 10 cm a second,
// where somebody dancing covers 25, and each was played over four times running, the same each time.
//
// This is dancing taken apart the way people do it, and put back together per dancer:
//   - STEPS. Where each foot lands and when, on the club's beat, and which foot has the weight. The legs are solved to that
//     (actor-plant.js), so a planted foot is one point on the floor for as long as it's down.
//   - THE BODY AT ITS OWN SPEEDS. Asked to move to music people bounce at the knee once a beat, swing the arms over two and
//     sway the whole body over four (Toiviainen, Luck and Thompson 2010). The bounce goes down on the beat. The hips go
//     over the foot that's holding them a little ahead of the step, the chest gets there after the hips and the head after that.
//   - ARMS, each eight beats of them out of a dancer's own few, never the same size left and right.
//   - PHRASES. Dance music comes in eights. The arms change on one, some eights end in a hit, some are danced smaller.
//   - A DANCER. Which side they lead with, how deep, how big, how loose, how much is in the back and how much in the hips: a few
//     numbers off their id. What watchers call good dancing is mostly the size and variety of the trunk's and the neck's movement,
//     and legs and arms that aren't mirror images (Neave 2011, McCarty 2017), so nobody's are.
//
// Every clip is a function of its phase, and with a dancer told (`who`: { style, seed, at }, `at` the phase uncut) of theirs. Generic:
// nothing here knows whose club it is. scripts/shapes/club-dance.mjs is the gate; docs/proposals/animation-blending.md, step 11.
import { wander } from './actor-gait-style.js';

const TAU = 2 * Math.PI, DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
function hash(n, k) { let h = Math.imul(n | 0, 0x9E3779B1) ^ Math.imul(k | 0, 0x85EBCA6B); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); h ^= h >>> 15; return (h >>> 0) / 4294967296; }

// ── STEPS ─────────────────────────────────────────────────────────────────────────────────────────
// `per` beats of footfalls, danced round and round: [beat, foot, x (out to their left), z (ahead), what]. Metres. `what`:
//   w    the share of the weight it takes (1 a step, 0 a touch with the ball of the foot; between, a foot shared)
//   heel how it rests, degrees up on the ball (a touch rests at 16), or toe up on the heel under 0
//   up   how high it comes on the way; y how high it's held at the end of it, for a kick
//   arc  how far it swings round ahead of the straight line there (behind, under 0), to go past the other foot
//   at   'stay': the foot doesn't move, only the weight
const T = { w: 0 }, step = (b, s, x, z, o = {}) => ({ b, s, x, z, w: 1, ...o }), touch = (b, s, x, z, o = {}) => ({ b, s, x, z, heel: 16, ...T, ...o }), lean = (b, s, w = 0.92) => ({ b, s, stay: true, w });
export const STEPS = {
  // side, together, side, together: what most of any dance floor is doing
  sideTouch: { per: 4, falls: [step(0, 'L', 0.235, 0), touch(1, 'R', 0.05, 0.03), step(2, 'R', -0.235, 0), touch(3, 'L', -0.05, 0.03)] },
  // back on one foot, forward onto the other, together; then the other side
  rockBack: { per: 8, falls: [step(0, 'L', 0.13, -0.19, { heel: 10 }), step(1, 'R', -0.09, 0.03, { up: 0.03 }), step(2, 'L', 0.11, 0.02), lean(3, 'R', 0.6), step(4, 'R', -0.13, -0.19, { heel: 10 }), step(5, 'L', 0.09, 0.03, { up: 0.03 }), step(6, 'R', -0.11, 0.02), lean(7, 'L', 0.6)] },
  // a grapevine: side, behind, side, touch, and back
  vine: { per: 8, falls: [step(0, 'L', 0.06, 0), step(1, 'R', 0.13, -0.15, { arc: -0.1, heel: 8 }), step(2, 'L', 0.32, 0.01), touch(3, 'R', 0.14, 0.03, { arc: -0.03 }),
    step(4, 'R', -0.06, 0), step(5, 'L', -0.13, -0.15, { arc: -0.1, heel: 8 }), step(6, 'R', -0.32, 0.01), touch(7, 'L', -0.14, 0.03, { arc: -0.03 })] },
  // stood wide, over onto one leg and the other, the loose heel up
  groove: { per: 4, falls: [lean(0, 'L'), lean(2, 'R')], stand: { L: [0.17, 0], R: [-0.17, 0.02] } },
  // the same with twice the time in it
  sway: { per: 8, falls: [lean(0, 'L'), lean(4, 'R')], stand: { L: [0.16, 0.03], R: [-0.16, -0.01] } },
  // on the spot, a foot a beat
  march: { per: 2, falls: [step(0, 'L', 0.1, 0, { up: 0.13 }), step(1, 'R', -0.1, 0, { up: 0.13 })] },
  // a heel put out in front, and back under them
  heels: { per: 4, falls: [touch(0, 'L', 0.12, 0.24, { heel: -20 }), step(1, 'L', 0.1, 0), touch(2, 'R', -0.12, 0.24, { heel: -20 }), step(3, 'R', -0.1, 0)] },
  // a jazz square: across, back, side, together
  square: { per: 4, falls: [step(0, 'L', -0.07, 0.17, { arc: 0.05 }), step(1, 'R', -0.16, -0.1, { heel: 6 }), step(2, 'L', 0.17, -0.07), step(3, 'R', -0.1, 0.05)] },
  // forward, kick, back, reach behind
  charleston: { per: 4, falls: [step(0, 'L', 0.08, 0.12), touch(1, 'R', -0.09, 0.36, { y: 0.16, up: 0.07, heel: 0 }), step(2, 'R', -0.09, -0.13), touch(3, 'L', 0.1, -0.33, { heel: 26 })] },
  // quick quick slow: three steps in two beats
  shuffle: { per: 4, falls: [step(0, 'L', 0.18, 0, { up: 0.03 }), step(0.5, 'R', 0.01, 0, { up: 0.03 }), step(1, 'L', 0.23, 0, { up: 0.03 }), step(2, 'R', -0.18, 0, { up: 0.03 }), step(2.5, 'L', -0.01, 0, { up: 0.03 }), step(3, 'R', -0.23, 0, { up: 0.03 })] },
  // four of side and touch, then right round on four steps and settle (`spin`: the beats the turn takes)
  turn: { per: 16, spin: [7.6, 13], falls: [step(0, 'L', 0.24, 0), touch(1, 'R', 0.05, 0.03), step(2, 'R', -0.24, 0), touch(3, 'L', -0.05, 0.03), step(4, 'L', 0.24, 0), touch(5, 'R', 0.05, 0.03), step(6, 'R', -0.2, 0), touch(7, 'L', 0.02, 0.05),
    step(8, 'L', 0.09, 0.03), step(9, 'R', -0.09, 0.03), step(10, 'L', 0.09, 0.03), step(11, 'R', -0.09, 0.02), step(12, 'L', 0.1, 0.02), step(13, 'R', -0.14, 0.02), lean(14.5, 'L')] },
};
// the clips, and what each is like: how big the body's part of it is, and how deep the bounce
export const CLUB = [
  { name: 'clubSide', step: 'sideTouch' }, { name: 'clubRock', step: 'rockBack' }, { name: 'clubVine', step: 'vine' }, { name: 'clubGroove', step: 'groove', body: 1.35, dip: 1.3 }, { name: 'clubSway', step: 'sway', body: 1.2, dip: 0.7, slow: true },
  { name: 'clubMarch', step: 'march', dip: 0.7 }, { name: 'clubHeels', step: 'heels' }, { name: 'clubSquare', step: 'square' }, { name: 'clubCharleston', step: 'charleston', dip: 0.8 }, { name: 'clubShuffle', step: 'shuffle', dip: 0.6 }, { name: 'clubTurn', step: 'turn' },
  // somebody in the crowd with a drink's worth of rhythm in them: small, the hands low
  { name: 'clubPunter', step: 'groove', size: 0.55, body: 0.6, dip: 0.6, arms: ['loose', 'low', 'snap'] }, { name: 'clubPunterSide', step: 'sideTouch', size: 0.62, body: 0.65, dip: 0.6, arms: ['loose', 'low', 'snap', 'clap'] },
];
export const CLUB_BEATS = 16;

// a step's falls in order, each with when the one before it was, and who stood where at the start
const plans = new Map();
function planOf(name) {
  let p = plans.get(name);
  if (p) return p;
  const S = STEPS[name], F = S.falls.map((f, i) => ({ ...f, i })), n = F.length;
  F.forEach((f, i) => { const a = F[(i + n - 1) % n], b = F[(i + 1) % n]; f.before = ((f.b - a.b + S.per) % S.per) || S.per; f.after = ((b.b - f.b + S.per) % S.per) || S.per; });
  const by = { L: F.filter((f) => f.s === 'L' && !f.stay), R: F.filter((f) => f.s === 'R' && !f.stay) };
  plans.set(name, p = { ...S, F, by });
  return p;
}
// of `list` (one time round, `per` beats): the last at or before `b` and the next after it, each with the beat it's on
function around(list, per, b) {
  const n = Math.floor(b / per), x = b - n * per;
  let i = list.length - 1;
  while (i >= 0 && list[i].b > x + 1e-9) i--;
  const was = i >= 0 ? [list[i], n * per + list[i].b] : [list[list.length - 1], (n - 1) * per + list[list.length - 1].b];
  const next = i + 1 < list.length ? [list[i + 1], n * per + list[i + 1].b] : [list[0], (n + 1) * per + list[0].b];
  return [was, next];
}
const EVEN = [0.06, 0.12, 0.2, 0.24, 0.2, 0.12, 0.06];
const AIR = 0.46;   // of the time to the next fall: the weight's across, and the other foot may go

// ── ARMS ─────────────────────────────────────────────────────────────────────────────────────────
// Each a function of the beat and `q`, which arm it is (1 the one they lead with, -1 the other): [raise (under 0 is forward and
// up), turn in (over 0 brings the hand across them), out from the body, bend at the elbow, the wrist]. Radians. `h` is which
// foot has them (-1 to 1) and `v` a number of the phrase's own.
const s2 = (b) => Math.sin(Math.PI * b), hit = (b, on) => { const d = Math.abs((((b - on) % 2) + 3) % 2 - 1); return Math.exp(-((1 - d) ** 2) / 0.05); };
const loose = (b, q, h, v) => [-0.42 + 0.36 * q * s2(b), 0.25 + 0.12 * s2(b), 0.24 + 0.1 * h * q, 1.3 + 0.3 * v + 0.28 * q * s2(b + 0.15), 0.16 * q * s2(b + 0.4)];
export const ARMS = {
  loose,
  // hanging and let swing with the hips
  low: (b, q, h, v) => [-0.12 + 0.3 * q * s2(b), 0.1, 0.17 + 0.13 * h * q, 0.6 + 0.25 * v + 0.2 * q * s2(b), 0.12 * s2(b + 0.4)],
  // fists at the ribs, one then the other
  pump: (b, q) => [-0.62 - 0.3 * q * s2(b + 0.1), 0.3, 0.3, 1.95 - 0.38 * q * s2(b + 0.1), 0],
  // both over the head and going over with the weight
  up: (b, q, h, v) => [-2.62 + 0.12 * s2(b), 0.1, 0.12 + 0.24 * h * q, 0.62 + 0.3 * v + 0.2 * q * s2(b), 0.25 * h],
  // one up and beating time, the other loose
  oneUp: (b, q, h, v) => (q > 0 ? [-2.5 + 0.16 * Math.cos(TAU * b), 0.05, 0.16, 0.85 + 0.3 * Math.cos(TAU * b), 0.2 * Math.cos(TAU * b)] : loose(b, q, h, v * 0.4)),
  // out to the sides and in again over four
  open: (b, q, h, v) => { const o = 0.5 - 0.5 * Math.cos(Math.PI * b / 2 - 0.3); return [-0.62 + 0.18 * o, 0.42 * (1 - o), 0.2 + (0.72 + 0.25 * v) * o, 1.62 - 0.95 * o, 0.3 - 0.5 * o]; },
  // elbows in, the fingers snapped on two and four
  snap: (b, q) => { const k = hit(b, 1); return [-0.5 - 0.16 * k, -0.25, 0.36 + 0.08 * k, 1.72 - 0.42 * k, 0.45 * k]; },
  // one arm drawn slowly across in front and up, the other following it low
  sweep: (b, q, h, v) => { const u = 0.5 - 0.5 * Math.cos(Math.PI * b / 4); return q > 0 ? [-0.75 - 1.55 * u, 0.5 - 0.75 * u, 0.12 + 0.42 * u, 1.35 - 0.7 * u, 0.3 - 0.45 * u] : loose(b, q, h, 0.5 * v); },
  // a hand on the hip and the other let go
  hip: (b, q, h, v) => (q < 0 ? [0.32, -0.75, 0.62, 1.62, 0.2] : loose(b, q, h, v)),
  // clapping on two and four (the hands are brought together by `clap`, below)
  clap: (b, q) => { const k = hit(b, 1); return [-0.8 - 0.06 * k, 0.5 + 0.2 * k, 0.2 - 0.05 * k, 1.42 + 0.12 * k, 0]; },
};
const KINDS = Object.keys(ARMS);

// ── A DANCER ───────────────────────────────────────────────────────────────────────────────────────
export const PLAIN_DANCER = { lead: 1, size: 1, dip: 1, up: 0, twist: 1, pulse: 1, tip: 1, nod: 1, lag: 0.1, arms: 1, even: 1, wide: 0, hunch: 0, own: ['loose', 'pump', 'open'] };
export function dancerOf(R) {
  const r = (k, a, b) => a + (b - a) * R(k), own = [], left = KINDS.slice();
  while (own.length < 4) own.push(left.splice(Math.floor(R(420 + own.length) * left.length), 1)[0]);
  return {
    lead: R(401) < 0.5 ? 1 : -1, size: r(402, 0.72, 1.04), dip: r(403, 0.65, 1.45), up: R(404) < 0.16 ? 1 : 0,
    // (somebody who dances from the hips has less going on in the chest, and the other way about)
    twist: r(405, 0.45, 1.6), pulse: r(406, 0.3, 1.7), tip: r(407, 0.55, 1.6), nod: r(408, 0.35, 1.6),
    lag: r(409, 0.05, 0.2), arms: r(410, 0.7, 1.18), even: r(411, 0.72, 1), wide: r(412, -0.02, 0.035), hunch: r(413, -4, 6), own,
  };
}

// ── The clips. K is actor3d.js's rig: { newPose, plant, setR, fk, reachArm } ─────────────────────────────────
export function clubClips(K, beat) {
  const { newPose, plant, setR, reachArm, LEG, HIP } = K;
  const pose = (c) => (ph, who = null) => {
    const P = newPose(), Pn = planOf(c.step), D = who?.style || PLAIN_DANCER, seed = who?.seed || 0, own = !!who, m = D.lead, b = (who?.at ?? ph) * CLUB_BEATS;
    // the eight they're in, and how big it's danced: smaller for one in four, and never twice alike
    const n8 = (n) => (own ? n : ((n % 2) + 2) % 2), n = Math.floor(b / 8), roll = (i, k) => hash(n8(i), seed + k), bigOf = (i) => (roll(i, 11) < 0.25 && own ? 0.72 : 0.92 + 0.2 * roll(i, 12));
    const big = mix(bigOf(n - 1), bigOf(n), smooth((b - n * 8) / 1.5)), live = own ? 1 + 0.12 * wander(b / 4, seed + 30) : 1, body = (c.body ?? 1) * big * live, size = (c.size ?? 1) * D.size * mix(0.9, 1, big);
    // which way they've turned to dance: each foot lands to it and the hips go round after
    const facing = (x) => { let a = own ? 0.34 * wander(x / 11, seed + 50) : 0; if (Pn.spin) { const k = Math.floor(x / Pn.per), u = (x - k * Pn.per - Pn.spin[0] + 0.6) / (Pn.spin[1] - Pn.spin[0]); a += TAU * (k + smooth(u)) * m; } return a; };

    // a foot at beat `x`, in the frame they started in: { x, z, lift, heel, yaw }
    const rest = (f, at, s) => {
      const sg = s === 'L' ? 1 : -1, j = own ? hash(Math.round(at * 2), seed + (sg > 0 ? 61 : 62)) - 0.5 : 0, a = facing(at), X = (f.x * size + sg * D.wide) + 0.03 * j, Z = f.z * size + 0.02 * (own ? hash(Math.round(at * 2), seed + 63) - 0.5 : 0);
      return { x: X * Math.cos(a) + Z * Math.sin(a), z: Z * Math.cos(a) - X * Math.sin(a), a, lift: f.y || 0, heel: f.heel ?? 0 };
    };
    const off = (h) => (h < 0 ? h : Math.max(h, 13));   // (how a foot's held as it goes: the heel up, or as it was if it was on its heel)
    const footAt = (s, x) => {
      const L = Pn.by[s];
      if (!L.length) { const st = Pn.stand[s], r = rest({ x: st[0], z: st[1] }, 0, s); return { ...r, down: true }; }
      const [[f0, b0], [f1, b1]] = around(L, Pn.per, x), A = rest(f0, b0, s), from = Math.max(b0 + 0.02, b1 - (1 - AIR) * f1.before);
      if (x <= from) return { ...A, down: !(A.lift > 0.02), heel: mix(A.heel, off(A.heel), smooth((x - from + 0.28) / 0.28)) };
      const Z = rest(f1, b1, s), u = (x - from) / (b1 - from), k = smooth((u - 0.06) / 0.9), sw = Math.sin(Math.PI * k), arc = (f1.arc || 0) * size, far = Math.hypot(Z.x - A.x, Z.z - A.z);
      return { x: mix(A.x, Z.x, k) + arc * sw * Math.sin(Z.a), z: mix(A.z, Z.z, k) + arc * sw * Math.cos(Z.a), a: mix(A.a, Z.a, k), lift: mix(A.lift, Z.lift, k) + (f1.up ?? 0.022 + 0.09 * far) * Math.sin(Math.PI * Math.pow(u, 0.8)), heel: mix(off(A.heel), Z.heel, smooth(u * 1.05)) + 9 * Math.sin(Math.PI * u) * (f1.y ? 0 : 1), down: false };
    };
    // the left foot's share of the weight
    const share = (x) => {
      const [[f0, b0]] = around(Pn.F, Pn.per, x), of = (i) => { let j = i; for (let q = 0; q < Pn.F.length; q++) { const f = Pn.F[((j % Pn.F.length) + Pn.F.length) % Pn.F.length]; if (f.w) return f.s === 'L' ? f.w : 1 - f.w; j--; } return 0.5; };
      return mix(of(f0.i - 1), of(f0.i), smooth((x - b0) / Math.max(0.4, AIR * f0.after)));
    };

    // where the hips are: over what's holding them, seen a little ahead so they've set off before the foot has. How high: as high
    // as the leg under them reaches, handed from one to the other as the weight is. Both evened over about a beat, or the body
    // would jump up out of every step (plant's own height has a corner in it half way through a change of weight).
    const S = [];
    for (let i = 0; i < 11; i++) { const x = b + 0.15 + (i - 5) * 0.25, w1 = share(x), l = footAt('L', x), r = footAt('R', x); S.push({ w: w1, L: l, R: r, x: mix(r.x, l.x, w1), z: mix(r.z, l.z, w1) }); }
    const over = (i) => { let x = 0, z = 0, q = 0; for (let o = -3; o <= 3; o++) { const c = S[i + o]; x += EVEN[o + 3] * c.x; z += EVEN[o + 3] * c.z; q += EVEN[o + 3] * (2 * c.w - 1); } return [x * 0.94, z - 0.045, q]; };
    let hx = 0, hz = 0, h = 0, high = 0;
    for (const [i, k] of [[3, 0.12], [4, 0.24], [5, 0.28], [6, 0.24], [7, 0.12]]) {
      const [X, Z, q] = over(i), c = S[i], a0 = facing(b + 0.15 + (i - 5) * 0.25), cf = Math.cos(a0), sf = Math.sin(a0);
      if (i === 5) { hx = X; hz = Z; h = q; }
      const top = (f, sg, w1) => { const dx = f.x - 0.06 * sf - (X + sg * HIP * cf), dz = f.z - 0.06 * cf - (Z - sg * HIP * sf); return Math.sqrt(Math.max(0.09, LEG * LEG - dx * dx - dz * dz)) - LEG + 0.13 * (1 - w1) ** 3; };
      high -= k * 0.02 * Math.log(Math.exp(-top(c.L, 1, c.w) / 0.02) + Math.exp(-top(c.R, -1, 1 - c.w) / 0.02));
    }
    const hLate = (o) => { let v = 0; for (const [q, w] of [[-0.4, 0.25], [0, 0.5], [0.4, 0.25]]) v += w * (2 * share(b - o + q) - 1); return v; }, lag = D.lag * 2;
    const h1 = hLate(lag * 0.7), h2 = hLate(lag * 1.3 + 0.05);
    // the bounce: down on the beat and slower up (or up on it, for the few who do)
    const bn = b - 0.05 + 0.5 * D.up, fall = 0.5 + 0.5 * Math.cos(TAU * bn + 0.45 * Math.sin(TAU * bn)), last = hit4(b, roll(n, 13));
    const dip = (0.012 + 0.034 * D.dip * (c.dip ?? 1) * (0.7 + 0.3 * big) * fall + 0.03 * last);
    const face = facing(b), t2 = Math.sin(Math.PI * (b - lag)), t2late = Math.sin(Math.PI * (b - lag * 2 - 0.12)), beatLate = Math.cos(TAU * (b - 0.08 - lag * 0.6)), t4 = Math.sin(TAU * (b - lag) / 8);

    // THE TRUNK. Degrees. The loaded hip up and out, the chest coming back over it, twisting against the hips; a give in the chest on the beat
    const list = 5.2 * D.tip * body, tw = (c.slow ? 0.5 : 1) * D.twist * body, pu = D.pulse * body;
    setR(P, 'pelvis', (5 + 1.4 * fall + 2.2 * D.up) * DEG, face + (4.5 * tw * t2 * m) * DEG, list * h * DEG);
    setR(P, 'spine', (D.hunch * 0.5 + 2.2 * pu * beatLate - 1.5) * DEG, (-3.5 * tw * t2 * m + 3 * D.twist * t4) * DEG, -(0.95 * list * h1 + 1.5 * D.tip * t4) * DEG);
    setR(P, 'chest', (D.hunch * 0.7 - 2 + 3 * pu * Math.cos(TAU * (b - 0.2 - lag * 0.6)) + 6 * last) * DEG, (-7.5 * tw * t2late * m + 3 * D.twist * t4) * DEG, -(0.75 * list * h2 - 2.2 * D.tip * body * t2late * m) * DEG);
    const lookY = own ? 15 * wander(b / 6.5, seed + 70) : 0, lookX = own ? 7 * wander(b / 9, seed + 74) : 0;
    setR(P, 'neck', (1.5 + 2.4 * D.nod * big * Math.cos(TAU * (b - 0.16 - lag)) + 0.4 * lookX) * DEG, (4.5 * tw * t2late * m + 0.4 * lookY) * DEG, 0.45 * list * h2 * DEG);
    setR(P, 'head', (-D.hunch * 0.6 + 4 * D.nod * big * Math.cos(TAU * (b - 0.22 - lag)) + 0.6 * lookX + 3 * last) * DEG, (3.5 * tw * t2late * m + 0.6 * lookY) * DEG, (0.3 * list * h2 - 2 * D.tip * t4) * DEG);

    // THE ARMS: this eight's, coming in over the first beat of it
    const pick = (i) => { const L = c.arms || D.own; let k = Math.floor(roll(i, 21) * L.length); if (own && L.length > 1 && k === Math.floor(roll(i - 1, 21) * L.length)) k = (k + 1) % L.length; return L[k]; };
    const kin = smooth((b - n * 8) / 2), A0 = pick(n - 1), A1 = pick(n), ba = b - 0.06 - lag, clapK = (A1 === 'clap' ? kin : 0) + (A0 === 'clap' ? 1 - kin : 0);
    for (const [s, sg] of [['L', 1], ['R', -1]]) {
      const q = sg * m, k = D.arms * (q > 0 ? 1 : D.even) * mix(0.85, 1.05, big), late = q > 0 ? 0 : 0.05, v = (i) => (own ? 2 * roll(i, 22) - 1 : 0), hh = h2 * m;
      const a = ARMS[A0](ba - late, q, hh, v(n - 1)), z = ARMS[A1](ba - late, q, hh, v(n)), o = a.map((x, i) => mix(x, z[i], kin)), R0 = [-0.35, 0.2, 0.24, 1.15, 0];
      const e = o.map((x, i) => (i === 3 ? Math.max(0.12, mix(R0[i], x, mix(1, k, 0.7))) : mix(R0[i], x, k)));
      setR(P, 'uarm' + s, e[0], -sg * e[1], sg * (e[2] + 0.03)); setR(P, 'farm' + s, -e[3], 0, 0); setR(P, 'hand' + s, -0.1 - e[4], 0, sg * 0.08);
    }

    // THE FEET, and the hips over them
    const feet = {};
    for (const s of ['L', 'R']) {
      const f = footAt(s, b), sg = s === 'L' ? 1 : -1, off = face - f.a, far = Math.abs(off) - 0.42;
      // (a body turning further than the hip lets it takes the foot round with it, on the ball)
      if (far > 0) { f.a += Math.sign(off) * far; if (f.down) f.heel = Math.max(f.heel, 12 * smooth(far * 3)); }
      feet[s] = { ball: true, x: f.x, z: f.z, lift: Math.max(0, f.lift), heel: f.heel, turn: (sg * f.a) / DEG + 9 + 90 * D.wide };
    }
    plant(P, feet, { weight: share(b), shift: 0, dx: hx, dz: hz, y: high - 0.008 - dip * (c.size ? 0.8 : 1), heels: true });
    if (clapK > 0.02) {
      // the palms together in front of the chest, on two and on four
      const W = K.fk(P)[K.B.chest], y = mix(0.02, 0.1, hash(seed, 25)), apart = 0.055 + 0.17 * (1 - hit(b, 1)), on = (q) => [0, 1, 2].map((r) => W[12 + r] + W[r] * q[0] + W[4 + r] * q[1] + W[8 + r] * q[2]);
      for (const [s, sg] of [['L', 1], ['R', -1]]) reachArm(P, s, on([sg * apart, y, 0.36]), clapK * 0.96);
    }
    return P;
  };
  // some eights end in a hit: the knees and the chest together on the last beat
  function hit4(b, r) { if (r > 0.55) return 0; const x = ((b % 8) + 8) % 8; return Math.exp(-((x - 7.05) ** 2) / 0.045); }
  return CLUB.map((c) => ({ name: c.name, dur: CLUB_BEATS * beat, club: true, fn: pose(c) }));
}
