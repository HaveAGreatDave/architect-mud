// MOMENTS (docs/proposals/npc-moments.md): the small things somebody does now and then through the day: a yawn, a
// look at the watch, a hand round the back of the neck, a stretch. gl/room-people.js plays one in place of an idle
// slot, as often as their day says (client/shared/npc-day.js).
//
// A moment is made of parts, not keyed one at a time. Each one here is a single move of one arm, both, or the head,
// laid over a resting stance, and every one comes in two sides (which hand) and three sizes, so twelve moves give
// seventy-two standing clips and as many seated. The size is how big the body goes with it (the lean, the head, how
// long it's held); a hand that goes to a mark (the mouth, the back of the neck) still gets there at every size.
//
// Clip names are 'mo.<move>.<side><size>', seated ones 'sitMo.<move>.<side><size>' (sitOf's, so they get a
// 'Wide' twin like every seated clip). actor3d.js hands in its helpers, as for actor-moods.js.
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
};
const mirror = (a) => [a[0], -a[1], -a[2], a[3]];
const SIZES = [0.55, 0.8, 1];
/** A moment's hold, [start, end] of its phase, by size 1..3: a small one is over sooner, a big one holds. */
export const momentWin = (size) => [0.12, 0.12 + 0.34 + 0.3 * SIZES[size - 1]];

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
  };
  // the mouth for the moves that use it
  const FACE = {
    yawn: (p, w) => ({ open: 0.75 * held(p, w[0] + 0.04, w[1] - 0.08), round: 0.5, shut: 0.7 * held(p, w[0] + 0.08, w[1] - 0.1) }),
    cough: (p, w) => ({ open: 0.3 * (bump(p, w[0] + 0.12, 0.04) + bump(p, w[0] + 0.24, 0.04)), round: 0.6 }),
    eyes: (p, w) => ({ shut: 0.9 * held(p, w[0], w[1]) }),
    sigh: (p, w) => ({ open: 0.2 * held(p, (w[0] + w[1]) / 2, w[1]), round: 0.5, shut: 0.35 * held(p, (w[0] + w[1]) / 2, w[1]) }),
    nod: (p, w) => ({ round: 0.6 * held(p, w[0], w[1]), open: 0.05 }),
    nose: (p, w) => ({ shut: 0.3 * held(p, w[0], w[0] + 0.3) }),
    stretch: (p, w) => ({ open: 0.25 * held(p, w[0] + 0.1, w[1] - 0.1), shut: 0.5 * held(p, w[0] + 0.1, w[1] - 0.1) }),
  };
  const out = [];
  for (const [move, fn] of Object.entries(MOVES)) {
    for (const side of ['R', 'L']) {
      SIZES.forEach((amp, i) => {
        const win = momentWin(i + 1);
        const pose = (p) => { const P = stance(p); fn(P, p, side, amp, win); return P; };
        const face = FACE[move] ? (p) => FACE[move](p, win) : undefined;
        const name = `${move}.${side}${i + 1}`;
        out.push({ name: 'mo.' + name, dur: 6, fn: pose, face });
        out.push({ name: 'sitMo.' + name, dur: 6, fn: sitOf(pose, 8), face });
      });
    }
  }
  return out;
}

export const MOMENT_MOVES = ['stretch', 'yawn', 'watch', 'neck', 'eyes', 'scratch', 'pat', 'phone', 'cough', 'look', 'roll', 'shake', 'nose', 'ear', 'cuff', 'back', 'sigh', 'nod', 'chin', 'smooth'];
// moves that make no sense in a chair (a stretch with the arms up works; looking round works; patting the hips doesn't)
export const MOMENT_STAND_ONLY = new Set(['pat', 'back']);
// where the eyes go during a move, as gl/room-people.js's gaze [x, y]: x toward the moving hand's side (flipped for
// the left), y up. null leaves the eyes to wander as they do.
export const MOMENT_GAZE = { look: [0.45, 0.02], watch: [0.12, -0.2], phone: [0, -0.22], pat: [0, -0.18], cuff: [-0.1, -0.18], smooth: [0, -0.2], chin: [0.25, 0.08], stretch: [0, 0.15], sigh: [0, -0.1] };
/** A moment's clip name: `move`, `side` 'R'/'L', `size` 1..3, seated or not. */
export const momentClip = (move, side, size, sit) => (sit ? 'sitMo.' : 'mo.') + move + '.' + side + size;
