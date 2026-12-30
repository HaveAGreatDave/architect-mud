// SITTING DOWN AND STANDING UP. Somebody who sits isn't stood by the chair on one frame and sat in it on the next: they
// step back to it, lean forward over their feet as the hips go back and down, land, and settle; getting up they lean
// first, push off their thighs, rise over their feet and step clear (docs/proposals/animation-blending.md step 7).
//
// It's a move laid on the seated pose, not a clip of its own, so it ends in whatever they're sat as and works on any
// seat. seatMove(P, p, o) takes the seated pose `P` (in the seat's frame: the origin is the seat's spot, +z the way
// the seat faces) and how far through the move they are, `p` from 0 (stood in front of the seat) to 1 (sat: the pose
// comes back exactly as it went in). `o.feet` is where they stand, when the host knows (seatMove.feetOf), and `o.z` how far in
// front of the seat's spot (SEAT.z if it doesn't say: a deep seat's front edge is further out). `o.fwd` is how far a seat's back has brought the frame forward, metres, so that
// stood, they're in the same place whatever it is. `o.up` is getting up, which runs p the same way round: 0 sat, 1 stood.
//
//   - The feet are planted the whole way (actor-plant.js `plant`): stood, on a standing idle's own footholds
//     SEAT.z in front of the seat's spot, and sat, where the seated pose has them. Between the two each foot takes
//     one small step, lifted and put down: back to the seat before they sit, clear of it after they've stood.
//   - The hips go from over the feet to the seat along one path, back first and then down, never further up than the
//     legs reach. Nothing jumps: p is the only thing that moves them.
//   - The trunk leans forward over the feet while the hips are between the two (SEAT.lean at most), from the hips, the
//     small of the back and the chest, with the head kept up; sitting, it rocks back a little as they land.
//   - The arms hang stood, go to the thighs through the middle of it (to push off, getting up), and end where the
//     seated pose has them.
//   - A raised seat (`o.lift`, metres: a bar stool) is climbed onto: the hips go to the seat's height with the feet
//     still on the floor, and the feet come up last as the host raises the frame (seatLift).
//
// gl/room-people.js figurePeople runs it first in a seated body's `post` hook when the body carries `settle`
// ({ p, up }); oneworld-people.js roomBodies makes that from the clock when somebody's posture changes.
// scripts/shapes/actor-seat.mjs is the gate.
const DEG = Math.PI / 180;
export const SEAT = {
  on: true,
  attitudes: true,       // each person's own way of sitting (ATTITUDES, below)
  sit: 2.0,              // seconds to sit down
  rise: 1.9,             // seconds to stand up
  z: 0.36,               // metres in front of the seat's spot that they stand
  lean: 38 * DEG,        // the most the trunk leans over the feet
  back: 5 * DEG,         // the rock back as they land
  blend: 0.86,           // how far sat before the legs go over to the seated pose's own
  lift: 0.028,           // metres a foot comes up on its step
  high: 0.1,             // and how much more for each metre of the step over 10 cm, or a long one skims its toe along the floor
};
if (typeof globalThis !== 'undefined') globalThis.__seat = SEAT;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const smoother = (x) => { const u = clamp(x); return u * u * u * (u * (6 * u - 15) + 10); };
const ARM = ['uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];

// How far sat they are (0 stood, 1 sat), how far the trunk leans, and how far each foot is toward its seated place,
// at `p` of the way through sitting down or (`up`) standing up.
export function seatCurves(p, up = false) {
  p = clamp(p);
  if (!up) {
    // the right foot back to the seat, then the left, the hips starting down as the first one lands
    const lean = SEAT.lean * Math.pow(Math.sin(Math.PI * clamp((p - 0.1) / 0.78)), 1.15) - SEAT.back * Math.exp(-0.5 * ((p - 0.9) / 0.03) ** 2);
    return { e: smoother((p - 0.16) / 0.72), lean, foot: { R: [(p - 0.02) / 0.17, 0], L: [(p - 0.2) / 0.16, 0] } };
  }
  // the lean first, then up over the feet, then a step clear with each
  const lean = SEAT.lean * Math.pow(Math.sin(Math.PI * clamp(p / 0.78)), 1.1);
  return { e: 1 - smoother((p - 0.14) / 0.6), lean, foot: { R: [(p - 0.72) / 0.14, 1], L: [(p - 0.86) / 0.14, 1] } };
}
// How much of a raised seat's height the host's frame has taken at `p` (the feet come up with it, last)
export const seatLift = (p, up = false) => smooth(SEAT.blend, 1, seatCurves(p, up).e);

// A joint's turn mixed as a turn (local R = Rz·Rx·Ry, as actor3d.js fk builds it), not angle by angle: a seated thigh is
// near gimbal lock, where two sets of angles a long way apart are the same turn, and mixed one by one they pass through
// a leg pointing somewhere else entirely.
const rotOf = ([x, y, z]) => {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return [cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy, sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy, -cx * sy, sx, cx * cy];
};
function quatOf(R) {
  const tr = R[0] + R[4] + R[8];
  if (tr > 0) { const s = 2 * Math.sqrt(tr + 1); return [s / 4, (R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s]; }
  if (R[0] > R[4] && R[0] > R[8]) { const s = 2 * Math.sqrt(1 + R[0] - R[4] - R[8]); return [(R[7] - R[5]) / s, s / 4, (R[1] + R[3]) / s, (R[2] + R[6]) / s]; }
  if (R[4] > R[8]) { const s = 2 * Math.sqrt(1 + R[4] - R[0] - R[8]); return [(R[2] - R[6]) / s, (R[1] + R[3]) / s, s / 4, (R[5] + R[7]) / s]; }
  const s = 2 * Math.sqrt(1 + R[8] - R[0] - R[4]); return [(R[3] - R[1]) / s, (R[2] + R[6]) / s, (R[5] + R[7]) / s, s / 4];
}
function turnMix(a, b, k) {
  const qa = quatOf(rotOf(a)), qb = quatOf(rotOf(b));
  let d = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3];
  if (d < 0) { for (let j = 0; j < 4; j++) qb[j] = -qb[j]; d = -d; }
  const th = Math.acos(Math.min(1, d)), sn = Math.sin(th), wa = sn > 1e-6 ? Math.sin((1 - k) * th) / sn : 1 - k, wb = sn > 1e-6 ? Math.sin(k * th) / sn : k;
  const [w, x, y, z] = qa.map((v, j) => v * wa + qb[j] * wb);
  return [Math.asin(clamp(2 * (y * z + x * w), -1, 1)), Math.atan2(-2 * (x * z - y * w), 1 - 2 * (x * x + y * y)), Math.atan2(-2 * (x * y - z * w), 1 - 2 * (x * x + z * z))];
}

// K = { fk, B, plant, replant, newPose, armTo, feet (a standing idle's footholds: { L, R } each { x, z, turn }), sole (figure.js
// figureSole), toe (the toe bone's offset off the ankle), ankle (the ankle's rest height) }: actor3d.js's own rig
export function seater(K) {
  const { fk, B, plant, replant, newPose, armTo } = K;
  const HEEL = [], TOES = [], [, ty, tz] = K.toe, ay = K.ankle;
  for (const [z, y] of K.sole) (z > tz ? TOES : HEEL).push(z > tz ? [y - (ay + ty), z - tz] : [y - ay, z]);
  const lowest = (M, pts) => { let l = Infinity; for (const [y, z] of pts) l = Math.min(l, M[13] + M[5] * y + M[9] * z); return l; };
  const hang = newPose(), thighs = newPose();
  for (const s of ['L', 'R']) { armTo(hang, s, 'hang' + s); armTo(thighs, s, 'lean' + s); }
  const get = (P, b) => [0, 1, 2].map((k) => P.r[B[b] * 3 + k]), set = (P, b, v) => { for (let k = 0; k < 3; k++) P.r[B[b] * 3 + k] = v[k]; };
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

  // Where the move stands them: the root's place stood (x, z in the seat's frame, metres), which is where a standing
  // body's own origin has to be for the two to meet
  const STAND0 = [0, SEAT.z];

  // which bones are each leg's, and a leg part-way between two solutions: the thigh as a turn, the rest by their angles
  const LEGS = { L: ['thighL', 'shinL', 'footL', 'toeL'], R: ['thighR', 'shinR', 'footR', 'toeR'] };
  const legMix = (P, A, Bp, s, k) => { for (const b of LEGS[s]) set(P, b, k <= 0 ? get(A, b) : k >= 1 ? get(Bp, b) : /^thigh/.test(b) ? turnMix(get(A, b), get(Bp, b), k) : mix(get(A, b), get(Bp, b), k)); };

  function seatMove(P, p, o = {}) {
    const up = !!o.up;
    if (!SEAT.on || (up ? !(p > 0) : !(p < 1))) return P;
    const { e, lean, foot } = seatCurves(p, up), lift = +o.lift || 0;
    // (`hook`: the foot a stool's ring has, actor-stool.js. It stays where it stood until they're down on the seat, and only
    // then goes up to the ring; getting up, it comes down first)
    const hook = o.hook || null, hung = hook ? smoother(up ? 1 - p / 0.3 : (p - 0.7) / 0.3) : 1;
    if (e >= 1 && Math.abs(lean) < 1e-6 && hung >= 1) return P;
    const W = fk(P), sat = { r: P.r.slice(), root: P.root.slice() }, STAND = [STAND0[0], (o.z ?? STAND0[1]) - (+o.fwd || 0)];
    // the seated pose's floor, and which feet it has on it (a leg crossed over is in the air: for the move that foot
    // comes down under its knee, and goes up again at the end as the legs become the seated pose's own)
    const low = (s) => Math.min(lowest(W[B['foot' + s]], HEEL), lowest(W[B['toe' + s]], TOES)), y0 = Math.min(low('L'), low('R'));
    const w = smooth(SEAT.blend, 1, e), feet = {}, at = {}, air = {}, down = {}, float = {}, high = lift > 0.12;
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1, st = (o.feet || K.feet)[s], [u0, from] = foot[s], u = clamp(u0);
      // (nor is there a floor to put them on under a raised seat: the feet stay where they stood until they come up)
      down[s] = !high && (s === hook || low(s) - y0 < 0.05); float[s] = low(s) - y0;
      // how far this foot is to its seated place (0 stood, 1 sat): up first, across, then down, so it never moves on the floor
      at[s] = from ? 1 - smoother((u - 0.14) / 0.72) : smoother((u - 0.14) / 0.72);
      const far = Math.hypot(W[B['foot' + s]][12] - st.x - STAND[0], W[B['foot' + s]][14] - st.z - STAND[1]);
      air[s] = u > 0 && u < 1 ? (SEAT.lift + SEAT.high * clamp(far - 0.1, 0, 0.4)) * Math.sin(Math.PI * u) : 0;
      const seat = down[s] || high ? null : { x: sg * 0.1, z: 0.3, turn: 8 }, k = seat ? at[s] : 0;
      if (high) air[s] = 0;
      if (s === hook) { at[s] = hung; air[s] = 0; }
      feet[s] = { x: st.x + STAND[0] + (seat ? (seat.x - st.x - STAND[0]) * k : 0), z: st.z + STAND[1] + (seat ? (seat.z - st.z - STAND[1]) * k : 0), turn: st.turn + (seat ? (seat.turn - st.turn) * k : 0), lift: air[s] };
    }
    // the trunk: the lean from the hips, the small of the back and the chest, the head kept up
    // (sat, the hips are the seat's: they'd swing the legs off the floor, so the back takes their share)
    const add = (b, v) => { P.r[B[b] * 3] += v; }, hips = 0.3 * (1 - w);
    add('pelvis', hips * lean); add('spine', (0.4 + 0.18 * w) * lean); add('chest', (0.3 + 0.12 * w) * lean); add('neck', -0.28 * lean); add('head', -0.22 * lean);
    // the arms: hanging stood, on the thighs through the middle, the seated pose's own sat
    for (const b of ARM) set(P, b, e < 0.5 ? mix(get(hang, b), get(thighs, b), smooth(0.05, 0.5, e)) : mix(get(thighs, b), get(sat, b), smooth(0.6, 1, e)));
    // the hips: over the feet stood, on the seat sat; back first, then down. Heights are off the floor they stand on,
    // which a raised seat's frame leaves below it as it comes up (`floor`, in the pose's own terms).
    const a = smooth(0, 0.9, e), sx = STAND[0] + 0.01, sz = STAND[1] + 0.025;
    const dx = sx + (sat.root[0] - sx) * a, dz = sz + (sat.root[2] - sz) * a, floor = y0 - lift * w;
    // (the weight goes over as each foot comes up: put across all at once, the hips hopped a centimetre in one frame)
    const load = (s) => (high || s === hook ? 0 : smooth(-0.11, 0.25, foot[s][0]) * (1 - smooth(0.75, 1, foot[s][0]))), weight = 0.5 + 0.35 * (load('R') - load('L'));
    plant(P, feet, { weight, shift: 0, dx, dz });
    const top = P.root[1], y = top + (Math.min(top, sat.root[1] - y0 + lift) - top) * Math.pow(e, 1.15);
    // the legs solved twice at those hips: onto the floor where a standing body's feet are, and onto where the seated
    // pose has its feet (they stay exactly there, turned as it turns them, however the hips move over them). A foot on
    // its one step between the two is carried along the line from one place to the other, and takes the seated
    // foot's turn as it leaves the floor: mixed by its joints' angles, a long step swung down through the floor.
    plant(P, feet, { weight, shift: 0, dx, dz, y, heels: true });
    P.root[1] = y + floor;
    const sides = ['L', 'R'].filter((s) => down[s]), Q = { r: P.r.slice(), root: P.root.slice() }, Ws = sides.length ? fk(P) : null;
    // (a foot the seated pose holds a little off the floor is stood on it until they're sat)
    const moves = Object.fromEntries(sides.map((s) => { const a = Ws[B['foot' + s]], b = W[B['foot' + s]], k = 1 - at[s]; if (s === hook) return [s, [(a[12] - b[12]) * k * (2 - k), (a[13] - b[13]) * k * k + 0.03 * Math.sin(Math.PI * k), (a[14] - b[14]) * k * (2 - k)]]; return [s, [(a[12] - b[12]) * k, (a[13] - b[13] + float[s]) * k + air[s] - float[s] * (1 - w), (a[14] - b[14]) * k]]; }));
    if (sides.length) replant(Q, sat, sides, moves);
    // (hips the seated feet can't reach from have come down: the standing feet are solved again under them)
    if (Q.root[1] < P.root[1] - 1e-5) { plant(P, feet, { weight, shift: 0, dx, dz, y: Q.root[1] - floor, heels: true }); P.root[1] = Q.root[1]; }
    // (the two solutions bend the knee different ways, the standing one over its foot and the seated one as the seat has
    // it, so the leg goes from one to the other over the whole of the step)
    for (const s of sides) legMix(P, P, Q, s, s === hook ? smooth(0, 0.35, at[s]) : at[s]);
    // (at a stool each foot goes the whole way on its own line: between two sets of angles it came down still swinging across)
    for (const s of hook ? sides : []) if (at[s] > 0 && at[s] < 1) {
      const T = fk(Q)[B['foot' + s]], to = [T[12], T[13], T[14]], C = fk(P)[B['foot' + s]], was = { r: P.r.slice(), root: P.root.slice() };
      replant(P, was, [s], { [s]: [to[0] - C[12], to[1] - C[13], to[2] - C[14]] });
    }
    // sat, the legs and the root are the seated pose's own to the last bit. A leg solved onto the seated pose's foot is
    // all but there already, and takes the last of it at the very end; one that came down for the move goes back up.
    const last = smooth(0.97, 1, e);
    if (w > 0) {
      const from = { r: P.r.slice() };
      for (const s of ['L', 'R']) legMix(P, from, sat, s, s === hook ? last * smooth(0.97, 1, hung) : down[s] ? last : w);
      P.root = mix(P.root, sat.root, last);
    }
    // heights are off the floor they stand on until the very end, as a standing clip's are, and only then off the seated
    // clip's own (which the host can't tell apart: it stands every body on its lowest sole)
    P.root[1] -= floor * (1 - last);
    P.legs = undefined;
    return P;
  }
  // HITCHING A CHAIR IN UNDER THEM, or pushing it back from the table, sat in it (room-chairs.js `hitch`: two short
  // heaves, `h` = { e, foot: [leading, other], heave }). The host carries the frame `d` metres along with the chair, so here
  // the feet are kept to the floor: each stays where it is while the seat goes over it and takes one small step of its own.
  // The trunk goes with each heave, tipped to the side that has hold of the table (`hand` 'L' or 'R'), and the other hand
  // is down on the thigh.
  seatMove.scoot = (P, h, { d = 0.3, up = false, hand = 'R', hold = 1 } = {}) => {
    // (`far`: further from the table they reach further for its edge)
    const sg = hand === 'L' ? 1 : -1, far = hold * (up ? h.e : 1 - h.e), add = (b, x, y, z) => { const i = B[b] * 3; P.r[i] += x * DEG; P.r[i + 1] += y * DEG; P.r[i + 2] += z * DEG; };
    const k = h.heave, off = hand === 'L' ? 'R' : 'L';
    add('pelvis', 0, sg * 1.5 * k, 0); add('spine', (up ? 3 : 7) * k + 4 * hold + 10 * far, sg * 3 * hold, -sg * 2.5 * k); add('chest', (up ? 2 : 4) * k + 2 * hold + 8 * far, sg * 3 * hold, -sg * 2 * k); add('head', -4 * k - 9 * far, -sg * 3 * hold, sg * 2 * k);
    for (const b of ['uarm' + off, 'farm' + off, 'hand' + off]) set(P, b, mix(get(P, b), get(thighs, b), hold));
    const was = { r: P.r.slice(), root: P.root.slice() }, W = fk(was), low = (s) => Math.min(lowest(W[B['foot' + s]], HEEL), lowest(W[B['toe' + s]], TOES)), l = low('L'), r = low('R'), y0 = Math.min(l, r);
    const down = ['L', 'R'].filter((s) => (s === 'L' ? l : r) - y0 < 0.05), dir = up ? -1 : 1;
    const lead = hand, moves = Object.fromEntries(down.map((s) => { const g = h.foot[s === lead ? 0 : 1]; return [s, [0, SEAT.lift * g.up, dir * d * (g.f - h.e)]]; }));
    if (down.length) replant(P, was, down, moves);
    P.legs = undefined;
    return P;
  };
  seatMove.stand = STAND0;
  // a standing pose's own footholds ({ L, R }, each { x, z, turn }), for `o.feet`: where somebody about to sit has their
  // feet, so the move starts from them and not from a standing idle's in general
  seatMove.feetOf = (P) => { const W = fk(P), of = (s) => { const F = W[B['foot' + s]]; return { x: F[12], z: F[14], turn: ((s === 'L' ? 1 : -1) * Math.atan2(F[8], F[10])) / DEG }; }; return { L: of('L'), R: of('R') }; };
  return seatMove;
}

// ── SITTING ATTITUDES ────────────────────────────────────────────────────────────────────────────────────────────────
// Nobody sits square, and no two people sit alike. An attitude is how somebody's sat: what their legs are doing, how
// the hips are turned and tipped, how far back or forward the trunk is and which way it leans, and for some an arm's
// own place. It's laid on whatever seated clip is playing (the clip keeps its arms and head: a phone, a drink, a yawn),
// so what they're doing changes every few seconds and how they're sat doesn't. Each person has three of them, off their
// id and the kind of seat, sits in one for a few minutes and then shifts to the next (sitAttitude: a function of the id
// and the clock, the same for everybody watching). Each is lopsided on purpose, and each person's is either way round.
//
// `legs` are [the leading leg, the other], as actor3d.js seatLeg takes them, `wide` a man's; a leg with `up` is held in
// the air (crossed over), the rest are stood on the floor under the same hips, so nobody rides up or sinks in the seat as
// they shift. The trunk's turns are degrees [forward, to the leading side, tipped to the leading side], added to the
// clip's own. `root` slides the hips forward in the seat, metres. `arm` is the leading arm's own place
// ([flexion, twist, abduction rad, elbow, wrist, wrist to the side], a right arm's as actor3d.js `arm` takes it), `arms`
// names both from actor3d.js's solved places; either is only laid on a clip that leaves the hands in the lap.
// `table`: both knees stay under a table. `home`: wants a sofa or an armchair under it. `w`: how common, [women, men].
export const ATTITUDES = {
  // sat back a little, one foot out in front and the other drawn back under the seat
  settled: { w: [3, 3], table: true,
    legs: [{ flex: 84, spread: 5, knee: 66, ankle: -8, toe: 6 }, { flex: 90, spread: 3, knee: 100, ankle: 22, toe: 4 }],
    wide: [{ flex: 86, spread: 17, knee: 74, ankle: -4, toe: 6 }, { flex: 90, spread: 15, knee: 94, ankle: 21, toe: 8 }],
    pelvis: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0] },
  // one knee over the other, sat back and tipped a little onto the hip under it
  crossed: { w: [3.2, 0.5],
    legs: [{ flex: 106, spread: -18, roll: 20, knee: 82, ankle: -14, toe: 0, up: true }, { flex: 86, spread: 6, knee: 82, ankle: 0, toe: 6 }],
    pelvis: [-3, 4, 5], spine: [-5, -5, -4], chest: [-2, -3, -3], head: [2, 2, 4] },
  // an ankle up on the other knee, well back, the raised knee out to the side
  four: { w: [0.5, 3],
    legs: [{ flex: 105, spread: 25, roll: 92, knee: 115, ankle: 8, toe: 0, up: true }, { flex: 88, spread: 10, knee: 86, ankle: 0, toe: 10 }],
    pelvis: [-4, 5, 4], spine: [-7, -4, -3], chest: [-3, -4, -2], head: [3, 3, 3] },
  // slid down and slumped onto one side, the legs out long and apart
  slump: { w: [1.2, 1.8], home: true, root: 0.07,
    legs: [{ flex: 70, spread: 16, knee: 38, ankle: -14, toe: 12 }, { flex: 77, spread: 9, knee: 56, ankle: -6, toe: 8 }],
    pelvis: [-9, 3, 6], spine: [-9, -2, 7], chest: [3, -4, 5], neck: [5, 0, -6], head: [4, 4, -4] },
  // forward on the elbows, the feet apart and one of them back
  forward: { w: [1, 1.6], table: true, arms: 'lean',
    legs: [{ flex: 88, spread: 12, knee: 78, ankle: -2, toe: 10 }, { flex: 90, spread: 14, knee: 104, ankle: 24, toe: 8 }],
    pelvis: [6, 2, 0], spine: [20, 3, 2], chest: [8, 2, 1], neck: [-10, 0, 0], head: [-9, 0, 0] },
  // turned along the seat, an arm lying on its back, the near foot drawn in under the knee and the other leg out long
  along: { w: [1.4, 1.4], home: true, arm: [88, 30, -1.15, -62, 4, 14],
    legs: [{ flex: 87, spread: 15, knee: 98, ankle: 12, toe: 12 }, { flex: 75, spread: 7, knee: 42, ankle: -14, toe: 9 }],
    pelvis: [-3, 10, 2], spine: [-7, 6, 3], chest: [-2, 6, 2], neck: [0, -6, 0], head: [2, -8, 2] },
  // upright, the feet drawn back under the seat and crossed at the ankle
  tucked: { w: [1.8, 0.7], table: true,
    legs: [{ flex: 86, spread: 4, roll: 7, knee: 118, ankle: 27, toe: 2 }, { flex: 87, spread: 1, roll: -3, knee: 107, ankle: 20, toe: 3 }],
    wide: [{ flex: 86, spread: 13, roll: 3, knee: 112, ankle: 24, toe: 10 }, { flex: 87, spread: 10, knee: 104, ankle: 19, toe: 9 }],
    pelvis: [2, -2, 1], spine: [3, 2, -2], chest: [1, 1, -1] },
  // back in the seat with the legs out in front, one ankle over the other
  ankles: { w: [1.6, 1.4],
    legs: [{ flex: 77, spread: 5, roll: 20, knee: 42, ankle: -16, toe: 2 }, { flex: 80, spread: 3, roll: 8, knee: 52, ankle: -10, toe: 6 }],
    wide: [{ flex: 78, spread: 9, roll: 6, knee: 46, ankle: -16, toe: 14 }, { flex: 80, spread: 8, roll: 4, knee: 52, ankle: -11, toe: 15 }],
    pelvis: [-5, 2, -2], spine: [-7, -2, 3], chest: [-3, -2, 1], head: [3, 0, 2] },
};
// The clips an attitude isn't laid on: their legs are the point of them (driving, the floor, a bar stool, out cold, a fright)
export const NO_ATTITUDE = /^sit(Drive|Floor|Bar|Doze|Slump|Startle|Panic|Scream|Plead|Shaken|Retch|Sway)/;
// and the clips that leave the hands in the lap, whose arms an attitude may place
const ARMS_FREE = /^sit(Rest|Back|Stare|Tuck|Ankles|Cross|CrossR|Lean)?(Wide)?$/;
export const attitudeArms = (clip) => ARMS_FREE.test(String(clip || ''));

// a number 0 to 1 off a string and a slot (FNV-1a with murmur3's finaliser, so ids that differ in a last digit don't cluster)
export function roll(s, n) {
  let h = 0x811c9dc5 ^ n;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const SHIFT_S = [140, 340];   // how long somebody keeps an attitude, seconds, by their id
// How `id` is sat at `t` (seconds, a clock everybody shares). o: { table (their knees are under one), home (a sofa or an
// armchair), male, bump (their next one instead, or the one after, and past their own three any other the seat allows:
// for a host that won't have two people sat alike) }.
// Returns { name, side ('L' or 'R': which side leads), n (which of their shifts this is) }.
export function sitAttitude(id, t, o = {}) {
  const s = String(id), can = Object.keys(ATTITUDES).filter((k) => { const A = ATTITUDES[k]; return (!o.table || A.table) && (!A.home || o.home); });
  // three of them for this person, by how common each is
  // (drawn on past three, for `bump`: the rest of what the seat allows, in this person's own order)
  const all = [], pool = can.slice();
  for (let j = 0; pool.length; j++) {
    let x = roll(s, 11 + j) * pool.reduce((sum, k) => sum + ATTITUDES[k].w[o.male ? 1 : 0], 0), pick = pool[0];
    for (const k of pool) { x -= ATTITUDES[k].w[o.male ? 1 : 0]; if (x <= 0) { pick = k; break; } }
    all.push(pick); pool.splice(pool.indexOf(pick), 1);
  }
  const mine = all.slice(0, 3);
  // round them in their own order, never the same one twice running
  const period = SHIFT_S[0] + (SHIFT_S[1] - SHIFT_S[0]) * roll(s, 7), n = Math.floor((t + roll(s, 8) * period) / period), step = mine.length > 2 && roll(s, 9) < 0.5 ? 2 : 1;
  const bump = o.bump | 0, i = bump >= mine.length && bump < all.length ? bump : (((n * step + Math.floor(roll(s, 10) * 3) + bump) % mine.length) + mine.length) % mine.length;
  return { name: all[i], side: roll(s, 20 + i) < 0.5 ? 'L' : 'R', n };
}

// K = { fk, B, replant, seatLeg, arm, armTo, rest (a plain seated pose, for the height hips sit at), sole, toe, ankle }
export function attituder(K) {
  const { fk, B, replant, seatLeg, arm, armTo } = K;
  const HEEL = [], TOES = [], [, ty, tz] = K.toe, ay = K.ankle;
  for (const [z, y] of K.sole) (z > tz ? TOES : HEEL).push(z > tz ? [y - (ay + ty), z - tz] : [y - ay, z]);
  const lowest = (M, pts) => { let l = Infinity; for (const [y, z] of pts) l = Math.min(l, M[13] + M[5] * y + M[9] * z); return l; };
  const lowOf = (W, s) => Math.min(lowest(W[B['foot' + s]], HEEL), lowest(W[B['toe' + s]], TOES));
  // how high the hips sit over the floor, off the plain seat: every attitude's feet are stood under hips that high
  const R0 = K.rest(), W0 = fk(R0), HIPS = R0.root[1] - Math.min(lowOf(W0, 'L'), lowOf(W0, 'R'));
  // P: the seated clip's pose. name, side: sitAttitude's. o: { male, arms (the clip leaves the hands free) }
  return function attitude(P, name, side = 'L', o = {}) {
    const A = ATTITUDES[name];
    if (!A) return P;
    const sg = side === 'R' ? -1 : 1, lead = side === 'R' ? 'R' : 'L', other = lead === 'L' ? 'R' : 'L', legs = (o.male && A.wide) || A.legs;
    const add = (b, v) => { if (!v) return; const i = B[b] * 3; P.r[i] += v[0] * DEG; P.r[i + 1] += sg * v[1] * DEG; P.r[i + 2] -= sg * v[2] * DEG; };
    add('pelvis', A.pelvis); add('spine', A.spine); add('chest', A.chest); add('neck', A.neck); add('head', A.head);
    // (a clip that leans them a long way already isn't leant further than a back bends)
    { const i = B.spine * 3; P.r[i] = clamp(P.r[i], -24 * DEG, 30 * DEG); }
    if (A.root) P.root[2] += A.root;
    seatLeg(P, lead, legs[0]); seatLeg(P, other, legs[1]);
    if (o.arms) {
      // (a right arm's numbers; the left's twist, spread and wrist go the other way)
      if (A.arm) { const [f, tw, ab, el, wr, wz] = A.arm, m = lead === 'R' ? 1 : -1; arm(P, lead, f, m * tw, m * ab, el, wr, m * wz); }
      if (A.arms) for (const s of ['L', 'R']) armTo(P, s, A.arms + s);
    }
    // the feet that are down, stood on the floor under hips at the seat's own height
    const W = fk(P), floor = P.root[1] - HIPS, down = [[lead, legs[0]], [other, legs[1]]].filter(([, l]) => !l.up).map(([s]) => s);
    if (down.length) replant(P, { r: P.r.slice(), root: P.root.slice() }, down, Object.fromEntries(down.map((s) => [s, [0, floor - lowOf(W, s), 0]])));
    P.legs = undefined;
    return P;
  };
}
