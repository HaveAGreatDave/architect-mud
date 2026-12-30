// MOMENTS (docs/proposals/npc-moments.md): the small things somebody does now and then through the day: a yawn, a
// look at the watch, a hand round the back of the neck, a stretch. gl/room-people.js plays one in place of an idle
// slot, as often as their day says (client/shared/npc-day.js).
//
// A moment is made of parts, not keyed one at a time. Each one here is a single move of one arm, both, or the head,
// laid over a resting stance, and every one comes in two sides (which hand) and three sizes, so thirty moves give
// a hundred and eighty standing clips and nearly as many seated. The size is how big the body goes with it (the lean, the head, how
// long it's held); a hand that goes to a mark (the mouth, the back of the neck) still gets there at every size.
//
// Clip names are 'mo.<move>.<side><size>', seated ones 'sitMo.<move>.<side><size>' (sitOf's, so they get a
// 'Wide' twin like every seated clip). actor3d.js hands in its helpers, as for actor-moods.js.
//
// The moves in MOMENT_STEPS use the legs too: a step out and back, up on the toes, down to a shoe. What the feet do is
// kept apart from the pose, as what each does from wherever it's stood, so somebody over on one hip steps out of that and
// goes back to it (actor-stand.js stands the body in its own stance and adds these; the clip on its own adds them to
// the plain one).
//
// The arm angles are the right arm's [flexion deg, twist deg, abduction rad, elbow deg]; the left arm is the same
// with the twist and the abduction negated (the convention actor-moods.js's pairs follow).

const A = {
  downR: [-2, 0, -0.07, -12],
  mouthR: [-66, 58, 0.26, -128], // the back of the hand at the mouth (a yawn, a cough)
  neckR: [-128, 70, 0.32, -138], // the palm round the back of the neck
  eyesR: [-90, 22, -0.18, -132], // the knuckles at the eye
  headR: [-150, 64, 0.28, -86], // the fingers in the hair at the side
  watchR: [-30, 62, 0.1, -98], // the wrist up in front of the chest to read the watch on it
  hipR: [-4, 20, -0.32, -95], // the hand at the hip pocket
  chestR: [-17.7, 51.3, -0.187, -133.8], // the hand flat on the chest
  phoneR: [-16.3, 28.0, 0.047, -76.0], // a phone held low in front
  upR: [-165, 0, 0.25, -14], // the arm up over the head, the hands apart
  outR: [-40, 0, -0.5, -30], // the arm out and down, loose
  noseR: [-78, 50, 0.2, -132], // a knuckle under the nose
  earR: [-104.2, 37.3, 0.239, -132.7], // the fingers at the ear lobe (actor-moods.js's)
  cuffR: [-34, 58, 0.2, -104], // the hand across at the other wrist's cuff
  backR: [32, 70, 0.12, -92], // the hand on the small of the back
  chinR: [-62.5, 62.5, 0.275, -126.6], // the fingers on the chin (actor-moods.js's)
  frontR: [-14, 48, -0.12, -96], // the palm flat on the shirt front, low
  shoulderR: [-43, 88, 0.58, -105], // the hand on top of the other shoulder
  thighR: [-14, -12, 0.16, -24], // brushing the front of the thigh, bent over it
  shoeR: [-55, 15, 0.34, -6], // at the laces, crouched down to them
  swingR: [-14, 40, -0.42, -92], // the elbow out and bent, the fist in front of the ribs
};
const mirror = (a) => [a[0], -a[1], -a[2], a[3]];
const SIZES = [0.55, 0.8, 1];
/** A moment's hold, [start, end] of its phase, by size 1..3: a small one is over sooner, a big one holds. */
export const momentWin = (size) => [0.12, 0.12 + 0.34 + 0.3 * SIZES[size - 1]];

const ease = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const hill = (a, b, x) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)) ** 2);
const hold = (p, a, b, up = 0.1, down = up) => ease(a, a + up, p) * (1 - ease(b, b + down, p));
// a foot picked up, put down `far` of the way out, and brought back: how far out it is and how high
// (up before it goes anywhere and still coming down once it's there, or the sole scuffs along the floor)
const arch = (a, b, x) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)) ** 1.3);
const outBack = (p, [a, b], [c, d], h) => ({ k: ease(a + 0.18 * (b - a), b - 0.14 * (b - a), p) * (1 - ease(c + 0.18 * (d - c), d - 0.14 * (d - c), p)), lift: h * (arch(a, b, p) + arch(c, d, p)) });
/**
 * What the legs do in a move, by phase: `on` how much of the weight goes to the foot on the moving hand's side (0..1) and
 * `k` how far that overrides the stance's own, `sink` and `dz` for the hips, and for each foot (`near` the moving hand's,
 * `far` the other) what it adds to where it's stood: `out` and `z` metres, `turn` degrees, `swivel` degrees turned on the
 * ball, `lift` metres, `heel` degrees up. A foot that travels is off the floor for it.
 */
export const MOMENT_STEPS = {
  // a step out, stood there a bit, and the step taken back
  pace(p, a) {
    const f = outBack(p, [0.1, 0.24], [0.66, 0.8], 0.035), over = hold(p, 0.24, 0.53, 0.13, 0.12);
    return { on: 0.06 + 0.76 * over, k: hold(p, 0, 0.8, 0.09, 0.14), near: { out: (0.05 + 0.03 * a) * f.k, z: (0.1 + 0.1 * a) * f.k, turn: 5 * f.k, lift: f.lift, heel: 160 * f.lift }, far: { heel: 14 * a * over } };
  },
  // up on the toes and down, two or three times
  toes(p, a) {
    const up = hold(p, 0.12, 0.25, 0.09) + hold(p, 0.42, 0.55, 0.09) + (a > 0.9 ? hold(p, 0.72, 0.79, 0.08) : 0);
    return { on: 0.5, k: hold(p, 0, 0.88, 0.1), dz: 0.028 * up, near: { heel: (12 + 20 * a) * up }, far: { heel: (12 + 20 * a) * up } };
  },
  // a leg gone stiff, picked up and shaken out
  leg(p, a) {
    const k = hold(p, 0.12, 0.56, 0.1, 0.12), sh = Math.sin(TAU2 * 9 * p) * k;
    return { on: 0.04, k: hold(p, 0, 0.72, 0.1, 0.16), near: { out: 0.035 * k, z: (0.05 + 0.03 * a * sh) * k, lift: (0.045 + 0.02 * a) * k, heel: (16 + 14 * a * sh) * k, turn: 4 * k } };
  },
  // up on the ball of one foot, the ankle worked round
  ankle(p, a) {
    const k = hold(p, 0.1, 0.62, 0.12);
    return { on: 0.12, k: hold(p, 0, 0.76, 0.12), near: { heel: 40 * k, swivel: (8 + 6 * a) * Math.sin(TAU2 * 3.5 * p) * k } };
  },
  // something brushed off the thigh, that leg a bit forward
  dust(p, a) {
    const f = outBack(p, [0.05, 0.16], [0.7, 0.82], 0.025);
    return { on: 0.22, k: hold(p, 0, 0.82, 0.08, 0.14), sink: 0.03 * a * hold(p, 0.14, 0.58, 0.12), dz: -0.03 * f.k, near: { z: 0.09 * f.k, lift: f.lift, heel: 100 * f.lift } };
  },
  // down to a shoe: a foot put forward, the other up on its ball, and the knees all the way bent
  lace(p) {
    const f = outBack(p, [0.03, 0.14], [0.84, 0.95], 0.03), k = hold(p, 0.12, 0.6, 0.22, 0.24);
    return { on: 0.42 - 0.3 * (1 - k), k: hold(p, 0, 0.92, 0.07, 0.08), sink: 0.5 * k, dz: -0.05 * k, near: { z: 0.17 * f.k, lift: f.lift, heel: 100 * f.lift }, far: { heel: 46 * k } };
  },
  // round to see what's behind them: the far heel comes up and that foot goes round on its ball with the hips
  behind(p, a) {
    const k = hold(p, 0.12, 0.6, 0.13, 0.14);
    return { on: 0.5 + 0.32 * k, k: hold(p, 0, 0.74, 0.12, 0.14), far: { heel: (16 + 16 * a) * k, swivel: -(14 + 18 * a) * k } };
  },
  // the trunk swung one way and the other, a heel coming round with each
  twist(p, a) {
    const s = Math.sin(TAU2 * 2.5 * (p - 0.12)) * hold(p, 0.12, 0.74, 0.1, 0.12), n = Math.max(0, -s), f = Math.max(0, s);
    return { on: 0.5 + 0.2 * s, k: hold(p, 0, 0.84, 0.1), near: { heel: 16 * a * n, swivel: -12 * a * n }, far: { heel: 16 * a * f, swivel: -12 * a * f } };
  },
  // a laugh: rocked back on the heels a little, and forward over it
  laugh(p, a) {
    const k = hold(p, 0.1, 0.62, 0.1, 0.16), rock = Math.sin(TAU2 * 1.5 * p) * k;
    return { on: 0.5 + 0.22 * a * rock, k, sink: 0.018 * a * k, dz: 0.014 * a * rock };
  },
};
const TAU2 = 2 * Math.PI;
/** MOMENT_STEPS for a side: { w, k (the left foot's share, and how far it goes over the stance's), sink, dz, L, R }. */
export function momentSteps(move, side, amp, p) {
  const s = MOMENT_STEPS[move]?.(p, amp);
  return s ? { w: side === 'L' ? s.on : 1 - s.on, k: s.k, sink: s.sink || 0, dz: s.dz || 0, [side]: s.near || {}, [side === 'L' ? 'R' : 'L']: s.far || {} } : null;
}
const FOOT = ['out', 'z', 'turn', 'swivel', 'lift', 'heel'];
/** Two of those `k` of the way from one to the other, either of them null for a clip that has none. */
export function mixSteps(a, b, k) {
  if (!a && !b) return undefined;
  const m = (x, y) => (x || 0) * (1 - k) + (y || 0) * k, foot = (s) => Object.fromEntries(FOOT.map((f) => [f, m(a?.[s]?.[f], b?.[s]?.[f])]));
  const kk = m(a?.k, b?.k);
  return { w: kk > 1e-6 ? m((a?.k || 0) * (a?.w || 0), (b?.k || 0) * (b?.w || 0)) / kk : 0.5, k: kk, sink: m(a?.sink, b?.sink), dz: m(a?.dz, b?.dz), L: foot('L'), R: foot('R') };
}
/** Footholds (plant's) with a move's steps added. `pad`: plant.pad, what a foot swivels on. */
export function stepFeet(feet, st, pad) {
  const one = (s) => {
    const f = feet[s], d = st[s], sg = s === 'L' ? 1 : -1, turn = (f.turn ?? 6) + (d.turn || 0), h0 = sg * turn * (Math.PI / 180), h1 = sg * (turn + (d.swivel || 0)) * (Math.PI / 180);
    return { ...f, x: f.x + sg * (d.out || 0) + pad * (Math.sin(h0) - Math.sin(h1)), z: f.z + (d.z || 0) + pad * (Math.cos(h0) - Math.cos(h1)), turn: turn + (d.swivel || 0), lift: (f.lift || 0) + (d.lift || 0), heel: (f.heel || 0) + (d.heel || 0), keep: st.k || 0 };
  };
  return { L: one('L'), R: one('R') };
}

export function momentClips(h) {
  const { stance, arm, setR, held, bump, smooth, TAU, DEG, sitOf, plant, feet } = h;
  const lerp = (a, b, k) => a + (b - a) * k;
  const of = (key, side) => (side === 'R' ? A[key] : mirror(A[key]));
  const armK = (P, side, from, to, k, wr = -8, wz = 0) => {
    const a = of(from, side), b = of(to, side);
    arm(P, side, lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k), wr, wz);
  };
  const rest = (P, side) => armK(P, side, 'downR', 'downR', 0);
  const other = (s) => (s === 'R' ? 'L' : 'R');
  // +1 toward the moving hand's side: the head turns and leans that way with it
  const sg = (s) => (s === 'R' ? -1 : 1);

  // each move: (P, p, side, amp, win) where win = [start, end] of the hold, shorter for a small one
  const MOVES = {
    // both arms up and back, the chest out, a lean to one side, and down again
    stretch(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), lean = sg(s) * 7 * DEG * a * k;
      armK(P, s, 'downR', 'upR', k, 20 * k); armK(P, other(s), 'downR', 'upR', k * (0.85 + 0.15 * a), 20 * k);
      setR(P, 'spine', -6 * DEG * a * k, 0, lean); setR(P, 'chest', -7 * DEG * a * k, 0, lean * 0.6);
      setR(P, 'head', -10 * DEG * a * k, 0, 0);
      P.root[1] += 0.012 * a * k;
    },
    // a hand up to a yawn, the head back with it
    yawn(P, p, s, a, [w0, w1]) {
      const k = held(p, w0 + 0.05, w1 - 0.05), mouth = held(p, w0, w1);
      armK(P, s, 'downR', 'mouthR', k, -14); rest(P, other(s));
      setR(P, 'chest', -4 * DEG * a * mouth, 0, 0); setR(P, 'neck', -6 * DEG * a * mouth, 0, 0); setR(P, 'head', -12 * DEG * a * mouth, 0, 0);
    },
    // the wrist up to read the watch, the head down to it, a second look, and down
    watch(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), again = bump(p, (w0 + w1) / 2 + 0.1, 0.06);
      armK(P, s, 'downR', 'watchR', k, 18); rest(P, other(s));
      setR(P, 'neck', 12 * DEG * k, sg(s) * 10 * DEG * k, 0); setR(P, 'head', (14 + 4 * again) * DEG * k * (0.7 + 0.3 * a), sg(s) * 12 * DEG * k, 0);
    },
    // a hand round the back of the neck, rubbing it, the head down and rolling
    neck(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), rub = Math.sin(6 * TAU * p) * k;
      armK(P, s, 'downR', 'neckR', k, 6, 8 * rub); rest(P, other(s));
      setR(P, 'neck', 10 * DEG * a * k, 0, sg(s) * 6 * DEG * a * k); setR(P, 'head', 8 * DEG * a * k, sg(s) * 6 * DEG * rub * a, 0);
    },
    // the knuckles at an eye, rubbing, the eyes shut
    eyes(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), rub = Math.sin(7 * TAU * p) * k;
      armK(P, s, 'downR', 'eyesR', k, 10 + 6 * rub, 6 * rub); rest(P, other(s));
      setR(P, 'head', 8 * DEG * a * k, sg(s) * 4 * DEG * k, -sg(s) * 4 * DEG * a * k);
    },
    // fingers in the hair at the side of the head, scratching
    scratch(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), sc = Math.sin(9 * TAU * p) * k;
      armK(P, s, 'downR', 'headR', k, -10 + 10 * sc); rest(P, other(s));
      setR(P, 'head', 4 * DEG * k, 0, -sg(s) * 8 * DEG * a * k);
    },
    // patting the pockets for something: hip, chest, hip, and a look down
    pat(P, p, s, a) {
      const hip1 = held(p, 0.1, 0.25), chest = held(p, 0.38, 0.52), hip2 = held(p, 0.62, 0.76);
      const pat = 0.6 * (bump(p, 0.17, 0.03) + bump(p, 0.45, 0.03) + bump(p, 0.69, 0.03));
      armK(P, s, 'downR', 'hipR', Math.max(hip1, hip2), -10 + 20 * pat); armK(P, other(s), 'downR', chest ? 'chestR' : 'hipR', Math.max(chest, 0.6 * hip2), -10 + 20 * pat);
      setR(P, 'neck', 10 * DEG * a * (hip1 + hip2), 0, 0); setR(P, 'head', 12 * DEG * a * Math.max(hip1, hip2, chest), sg(s) * 8 * DEG * hip1, 0);
    },
    // a phone out for a glance, the thumb going, and away (gl/figure-reach.js takes it out of the pocket and back)
    phone(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), flick = Math.max(0, Math.sin(5 * TAU * p)) * k;
      armK(P, s, 'downR', 'phoneR', k, -18 + 6 * flick); rest(P, other(s));
      setR(P, 'neck', 14 * DEG * k, 0, 0); setR(P, 'head', (16 + 4 * a) * DEG * k, 0, 0);
    },
    // a cough into the fist, two or three, the chest going with each
    cough(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), c = bump(p, w0 + 0.12, 0.04) + bump(p, w0 + 0.24, 0.04) + (a > 0.9 ? bump(p, w0 + 0.36, 0.04) : 0);
      armK(P, s, 'downR', 'mouthR', k, 0); rest(P, other(s));
      setR(P, 'spine', 6 * DEG * a * c, 0, 0); setR(P, 'chest', 5 * DEG * a * c, 0, 0); setR(P, 'head', (6 + 8 * c) * DEG * a * k, 0, 0);
    },
    // something over there: a look round to one side, held, and back
    look(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), turn = sg(s) * a * k;
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'chest', 0, 10 * DEG * turn, 0); setR(P, 'neck', 0, 22 * DEG * turn, 0); setR(P, 'head', -3 * DEG * k, 20 * DEG * turn, 0);
      plant(P, feet, { weight: 0.5 + 0.12 * turn });
    },
    // the neck rolled round, one way, to ease it
    roll(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), ph = sg(s) * TAU * smooth(w0, w1 + 0.1, p);
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'neck', 12 * DEG * a * k * Math.cos(ph), 0, 14 * DEG * a * k * Math.sin(ph));
      setR(P, 'head', 8 * DEG * a * k * Math.cos(ph), 0, 10 * DEG * a * k * Math.sin(ph));
    },
    // the arms out and the hands shaken loose
    shake(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), sh = Math.sin(22 * TAU * p) * k, su = Math.sin(19 * TAU * p + 1) * k;
      armK(P, s, 'downR', 'outR', 0.6 * k, 0, 0); armK(P, other(s), 'downR', 'outR', 0.45 * k, 0, 0);
      setR(P, 'farmR', 8 * DEG * a * sh, 0, 0); setR(P, 'farmL', 8 * DEG * a * su, 0, 0);
      setR(P, 'handR', 22 * DEG * a * sh, 0, 0); setR(P, 'handL', 22 * DEG * a * su, 0, 0);
      setR(P, 'chest', 0, 3 * DEG * sh, 0);
    },
    // a sniff and a knuckle under the nose
    nose(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, Math.min(w1, w0 + 0.35)), wipe = Math.sin(4 * TAU * p) * k;
      armK(P, s, 'downR', 'noseR', k, -4, 10 * wipe); rest(P, other(s));
      setR(P, 'head', (-4 * a + 3 * bump(p, w0 + 0.05, 0.03)) * DEG * k, -sg(s) * 6 * DEG * wipe, 0);
    },
    // a tug at the ear lobe, the head tipped to it
    ear(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), tug = bump(p, (w0 + w1) / 2, 0.05) + bump(p, (w0 + w1) / 2 + 0.12, 0.05);
      armK(P, s, 'downR', 'earR', k, 6 - 10 * tug); rest(P, other(s));
      setR(P, 'head', 2 * DEG * k, 0, sg(s) * 6 * DEG * a * k);
    },
    // a cuff straightened: one hand across to the other wrist, which comes up to meet it
    cuff(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), pull = Math.sin(3 * TAU * p) * k;
      armK(P, s, 'downR', 'cuffR', k, -6 + 8 * pull); armK(P, other(s), 'downR', 'watchR', 0.75 * k, 10);
      setR(P, 'neck', 10 * DEG * k, 0, 0); setR(P, 'head', 10 * DEG * a * k, -sg(s) * 6 * DEG * k, 0);
    },
    // both hands on the small of the back, leaning back into them
    back(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1);
      armK(P, s, 'downR', 'backR', k, 10); armK(P, other(s), 'downR', 'backR', k, 10);
      setR(P, 'spine', -9 * DEG * a * k, 0, 0); setR(P, 'chest', -5 * DEG * a * k, 0, 0); setR(P, 'head', -10 * DEG * a * k, 0, 0);
    },
    // a big breath in, the shoulders up, and out, the shoulders and the head dropping
    sigh(P, p, s, a, [w0, w1]) {
      const m = (w0 + w1) / 2, inn = held(p, w0, m - 0.1), out = held(p, m, w1);
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'uarmR', 0, 0, 0.06 * a * inn); setR(P, 'uarmL', 0, 0, -0.06 * a * inn);
      setR(P, 'chest', (-5 * inn + 4 * out) * DEG * a, 0, 0); setR(P, 'neck', 6 * DEG * a * out, 0, 0); setR(P, 'head', (-6 * inn + 10 * out) * DEG * a, 0, 0);
      P.root[1] += 0.008 * a * inn;
    },
    // nodding along to something in their head, a hand tapping the leg
    nod(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), b = Math.max(0, Math.sin(8 * TAU * p)) * k;
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'head', 7 * DEG * a * b, 0, sg(s) * 3 * DEG * k); setR(P, 'neck', 3 * DEG * a * b, 0, 0);
      setR(P, 'hand' + s, 18 * DEG * b, 0, 0);
    },
    // fingers on the chin, thinking about it, a stroke down
    chin(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), st = Math.sin(2 * TAU * p) * k;
      armK(P, s, 'downR', 'chinR', k, -12 + 8 * st); rest(P, other(s));
      setR(P, 'head', (4 + 3 * st) * DEG * k, sg(s) * 10 * DEG * a * k, 3 * DEG * k);
    },
    // the shirt front smoothed down with both hands
    smooth(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), sw = Math.sin(3 * TAU * p) * k;
      armK(P, s, 'downR', 'frontR', k, -6, 0); armK(P, other(s), 'downR', 'frontR', k * 0.9, -6, 0);
      setR(P, 'uarm' + s, -6 * DEG * sw, 0, 0); setR(P, 'uarm' + other(s), 6 * DEG * sw, 0, 0);
      setR(P, 'neck', 12 * DEG * a * k, 0, 0); setR(P, 'head', 10 * DEG * a * k, 0, 0);
    },
    // ── the ones the legs are in (MOMENT_STEPS) ──
    // a step out, a look about from there, and back
    pace(P, p, s, a) {
      const f = hold(p, 0.12, 0.66, 0.14), sw = hill(0.08, 0.3, p) - hill(0.64, 0.86, p), look = sg(s) * hold(p, 0.28, 0.54, 0.1);
      armK(P, s, 'downR', 'downR', 0); armK(P, other(s), 'downR', 'downR', 0);
      setR(P, 'uarm' + other(s), -9 * DEG * sw, 0, 0); setR(P, 'uarm' + s, 7 * DEG * sw, 0, 0);
      setR(P, 'pelvis', 0, sg(s) * 5 * DEG * f, 0); setR(P, 'chest', 2 * DEG * sw, 7 * DEG * a * look, 0);
      setR(P, 'neck', 0, 12 * DEG * a * look, 0); setR(P, 'head', 0, 14 * DEG * a * look, 0);
    },
    // the arms go back a little and the chest up as the heels come off
    toes(P, p, s, a) {
      const up = Math.min(1, MOMENT_STEPS.toes(p, a).near.heel / (12 + 20 * a));
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'uarmR', 9 * DEG * a * up, 0, -0.05 * up); setR(P, 'uarmL', 9 * DEG * a * up, 0, 0.05 * up);
      setR(P, 'spine', -3 * DEG * up, 0, 0); setR(P, 'chest', -4 * DEG * a * up, 0, 0); setR(P, 'head', 4 * DEG * up, 0, 0);
    },
    // the arms out a bit for balance, the eyes down at it
    leg(P, p, s, a) {
      const k = hold(p, 0.12, 0.56, 0.1, 0.12), sh = Math.sin(9 * TAU * p) * k;
      armK(P, other(s), 'downR', 'outR', 0.5 * k); armK(P, s, 'downR', 'outR', 0.28 * k);
      setR(P, 'spine', 4 * DEG * k, 0, sg(s) * -5 * DEG * k); setR(P, 'chest', 1.5 * DEG * sh, 0, sg(s) * -3 * DEG * k);
      setR(P, 'neck', 10 * DEG * k, sg(s) * 6 * DEG * k, 0); setR(P, 'head', 12 * DEG * k, sg(s) * 6 * DEG * k, sg(s) * 4 * DEG * k);
    },
    ankle(P, p, s, a) {
      const k = hold(p, 0.1, 0.62, 0.12), r = Math.sin(3.5 * TAU * p) * k;
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'pelvis', 0, sg(s) * 2.5 * DEG * r, 0); setR(P, 'chest', 0, sg(s) * -2.5 * DEG * r, 0);
      setR(P, 'neck', 9 * DEG * a * k, sg(s) * 6 * DEG * k, 0); setR(P, 'head', 11 * DEG * a * k, sg(s) * 7 * DEG * k, 0);
    },
    // bent over the thigh, two or three brushes down it
    dust(P, p, s, a) {
      const k = hold(p, 0.14, 0.6, 0.12), st = Math.sin(5 * TAU * p) * hold(p, 0.24, 0.56, 0.06);
      armK(P, s, 'downR', 'thighR', k, -6 - 14 * st); armK(P, other(s), 'downR', 'outR', 0.25 * k);
      setR(P, 'uarm' + s, 7 * DEG * st, 0, 0);
      setR(P, 'spine', 17 * DEG * k, 0, sg(s) * 3 * DEG * k); setR(P, 'chest', 12 * DEG * k, sg(s) * -4 * DEG * k, 0);
      setR(P, 'neck', 6 * DEG * k, 0, 0); setR(P, 'head', 8 * DEG * k, sg(s) * 5 * DEG * k, 0);
    },
    // both hands at the laces, pulling them tight
    lace(P, p, s) {
      const k = hold(p, 0.12, 0.6, 0.22, 0.24), tug = Math.sin(7 * TAU * p) * hold(p, 0.34, 0.57, 0.05);
      armK(P, s, 'downR', 'shoeR', k, -10, 6 * tug); armK(P, other(s), 'downR', 'shoeR', k, -10, 6 * tug);
      setR(P, 'uarm' + other(s), 0, sg(s) * 14 * DEG * k, sg(s) * 0.2 * k);
      setR(P, 'farm' + s, -7 * DEG * tug, 0, 0); setR(P, 'farm' + other(s), 7 * DEG * tug, 0, 0);
      setR(P, 'pelvis', 12 * DEG * k, 0, 0); setR(P, 'spine', 34 * DEG * k, sg(s) * 4 * DEG * k, 0); setR(P, 'chest', 24 * DEG * k, sg(s) * 4 * DEG * k, 0);
      setR(P, 'neck', 2 * DEG * k, 0, 0); setR(P, 'head', 4 * DEG * k, sg(s) * 3 * DEG * k, 0);
    },
    // the eyes and the head first, then the shoulders and the hips after them, and back the same way
    behind(P, p, s, a) {
      const at = (d) => sg(s) * (0.45 + 0.55 * a) * hold(p, 0.08 + d, 0.6 + d, 0.13), hd = at(0), ch = at(0.03), hp = at(0.05);
      rest(P, 'R'); rest(P, 'L');
      setR(P, 'uarm' + s, 8 * DEG * Math.abs(ch), 0, 0); setR(P, 'uarm' + other(s), -8 * DEG * Math.abs(ch), 0, 0);
      setR(P, 'pelvis', 0, 46 * DEG * hp, 0); setR(P, 'spine', 0, 17 * DEG * ch, 0); setR(P, 'chest', 0, 18 * DEG * ch, 0);
      setR(P, 'neck', 0, 28 * DEG * hd, 0); setR(P, 'head', -2 * DEG * Math.abs(hd), 28 * DEG * hd, 0);
    },
    // the elbows out, swung round from the waist one way and the other to loosen the back
    twist(P, p, s, a) {
      const k = hold(p, 0.08, 0.76, 0.1), w = (d) => sg(s) * Math.sin(2.5 * TAU * (p - 0.12 - d)) * hold(p, 0.12, 0.74, 0.1, 0.12);
      armK(P, 'R', 'downR', 'swingR', k); armK(P, 'L', 'downR', 'swingR', k);
      setR(P, 'pelvis', 0, 11 * DEG * a * w(0), 0); setR(P, 'spine', 0, 13 * DEG * a * w(0.01), 0); setR(P, 'chest', 0, 16 * DEG * a * w(0.02), 0);
      setR(P, 'uarmR', 0, 10 * DEG * w(0.04), 0); setR(P, 'uarmL', 0, 10 * DEG * w(0.04), 0);
      setR(P, 'neck', 0, -8 * DEG * a * w(0.02), 0); setR(P, 'head', 0, -8 * DEG * a * w(0.02), 0);
    },
    // a laugh got out of them: the head back, then down with the shoulders going, a hand to the chest in a big one
    laugh(P, p, s, a) {
      const k = hold(p, 0.1, 0.62, 0.1, 0.16), back = hill(0.08, 0.34, p), down = hold(p, 0.28, 0.6, 0.1, 0.16), sh = Math.sin(24 * TAU * p) * k;
      armK(P, s, 'downR', 'chestR', a > 0.9 ? hold(p, 0.24, 0.56, 0.13, 0.16) : 0, 0); rest(P, other(s));
      setR(P, 'uarmR', 0, 0, 0.035 * a * (k + sh)); setR(P, 'uarmL', 0, 0, -0.035 * a * (k + sh));
      setR(P, 'spine', (-4 * back + 9 * down) * DEG * a, 0, sg(s) * 3 * DEG * k); setR(P, 'chest', (-6 * back + 8 * down + 1.6 * sh) * DEG * a, sg(s) * 5 * DEG * down, 0);
      setR(P, 'neck', (-6 * back + 5 * down) * DEG * a, 0, 0); setR(P, 'head', (-11 * back + 8 * down + 1.2 * sh) * DEG * a, sg(s) * 7 * DEG * down, sg(s) * 4 * DEG * k);
    },
    // a hand across to the other shoulder, digging into it, and that shoulder rolled round under it
    shoulder(P, p, s, a, [w0, w1]) {
      const k = held(p, w0, w1), dig = Math.sin(5 * TAU * p) * k, ph = 2 * TAU * p, o = other(s);
      armK(P, s, 'downR', 'shoulderR', k, -20 + 10 * dig); rest(P, o);
      setR(P, 'uarm' + o, 9 * DEG * a * k * Math.cos(ph), 0, -sg(s) * 0.09 * a * k * (1 + Math.sin(ph)));
      setR(P, 'chest', 0, sg(s) * -4 * DEG * k, sg(s) * 2 * DEG * k); setR(P, 'neck', 3 * DEG * k, 0, sg(s) * 9 * DEG * a * k); setR(P, 'head', 3 * DEG * k, sg(s) * -6 * DEG * k, sg(s) * 6 * DEG * a * k);
    },
  };
  // the mouth for the moves that use it
  const FACE = {
    yawn: (p, w) => ({ open: 0.75 * held(p, w[0] + 0.04, w[1] - 0.08), round: 0.5, shut: 0.7 * held(p, w[0] + 0.08, w[1] - 0.1) }),
    cough: (p, w) => ({ open: 0.3 * (bump(p, w[0] + 0.12, 0.04) + bump(p, w[0] + 0.24, 0.04)), round: 0.6 }),
    eyes: (p, w) => ({ shut: 0.9 * held(p, w[0], w[1]) }),
    sigh: (p, w) => ({ open: 0.2 * held(p, (w[0] + w[1]) / 2, w[1]), round: 0.5, shut: 0.35 * held(p, (w[0] + w[1]) / 2, w[1]) }),
    nod: (p, w) => ({ round: 0.6 * held(p, w[0], w[1]), open: 0.05 }),
    nose: (p, w) => ({ shut: 0.3 * held(p, w[0], w[0] + 0.3) }),
    laugh: (p) => ({ open: hold(p, 0.12, 0.58, 0.08, 0.16) * (0.36 + 0.12 * Math.sin(24 * TAU * p)), shut: 0.55 * hold(p, 0.16, 0.56, 0.08) }),
    stretch: (p, w) => ({ open: 0.25 * held(p, w[0] + 0.1, w[1] - 0.1), shut: 0.5 * held(p, w[0] + 0.1, w[1] - 0.1) }),
  };
  const out = [];
  for (const [move, fn] of Object.entries(MOVES)) {
    for (const side of ['R', 'L']) {
      SIZES.forEach((amp, i) => {
        const win = momentWin(i + 1);
        // (`steps` goes with the pose for actor-stand.js, whose stance has the feet somewhere else)
        const pose = (p) => { const P = stance(p); fn(P, p, side, amp, win); const st = momentSteps(move, side, amp, p); if (st) { P.steps = st; plant(P, stepFeet(feet, st, plant.pad), { weight: 0.27 + (st.w - 0.27) * st.k, dz: -0.02 + st.dz, sink: st.sink, give: 0.9988, soft: 0.003 }); } return P; };
        const face = FACE[move] ? (p) => FACE[move](p, win) : undefined;
        const name = `${move}.${side}${i + 1}`;
        out.push({ name: 'mo.' + name, dur: 6, fn: pose, face });
        if (!(MOMENT_STEPS[move] && MOMENT_STAND_ONLY.has(move))) out.push({ name: 'sitMo.' + name, dur: 6, fn: sitOf(pose, 8), face });
      });
    }
  }
  return out;
}

export const MOMENT_MOVES = ['stretch', 'yawn', 'watch', 'neck', 'eyes', 'scratch', 'pat', 'phone', 'cough', 'look', 'roll', 'shake', 'nose', 'ear', 'cuff', 'back', 'sigh', 'nod', 'chin', 'smooth',
  'pace', 'toes', 'leg', 'ankle', 'dust', 'lace', 'behind', 'twist', 'laugh', 'shoulder'];
// moves that make no sense in a chair (a stretch with the arms up works; looking round works; patting the hips doesn't)
export const MOMENT_STAND_ONLY = new Set(['pat', 'back', 'pace', 'toes', 'leg', 'ankle', 'dust', 'lace', 'behind', 'twist']);
// and the ones that are the head's alone, all anybody takes at a chessboard: the rest put a hand or an elbow over the men
export const MOMENT_HEAD = new Set(['look', 'roll', 'nod', 'sigh']), MOMENT_HANDS = MOMENT_MOVES.filter((m) => !MOMENT_HEAD.has(m));
// where the eyes go during a move, as gl/room-people.js's gaze [x, y]: x toward the moving hand's side (flipped for
// the left), y up. null leaves the eyes to wander as they do.
export const MOMENT_GAZE = { look: [0.45, 0.02], watch: [0.12, -0.2], phone: [0, -0.22], pat: [0, -0.18], cuff: [-0.1, -0.18], smooth: [0, -0.2], chin: [0.25, 0.08], stretch: [0, 0.15], sigh: [0, -0.1],
  pace: [0.3, 0], leg: [0.05, -0.24], ankle: [0.05, -0.22], dust: [0.05, -0.2], lace: [0, -0.2], behind: [0.5, 0], shoulder: [-0.15, -0.05] };
/** A moment's clip name: `move`, `side` 'R'/'L', `size` 1..3, seated or not. */
export const momentClip = (move, side, size, sit) => (sit ? 'sitMo.' : 'mo.') + move + '.' + side + size;
