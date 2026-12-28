// ROOM's gaits: walks solved from where the feet go, not from joint curves.
//
// actor3d.js's `walk` is a set of hand-tuned joint curves after clinical gait data. It's good, but it's
// one walk, and its comments say what happens when you change it: shorten the stride and the trailing
// toe and the leading heel swap as the lowest point and the foot skates. So the gaits here start from
// the other end. Each one says where each foot is through the cycle (stride, stance share, step width,
// how high it clears, how the heel strikes and the toe pushes off), and a two-bone IK puts the thigh
// and the shin there. The hip height comes out of the legs: the pelvis rides as high as the loaded leg
// can reach, so the body vaults over a nearly straight stance leg and sinks into double support, which
// is where the bob in a real walk comes from. The weight goes over the loaded foot because the root
// moves sideways over it while the feet stay where they were put.
//
// On top of the legs each gait sets the pelvis (tilt, turn, drop on the swing side), the trunk (lean,
// counter-turn, bend over the stance leg), the head (held level against all of it) and the arms (how far
// they swing, how bent, how wide). A limp or a stagger warps the clock, so one leg's stance is short.
//
// They're ROOM clips: actorSkinAt poses them on the CPU, and solveRoot gives each its own stride and
// surge, so a planted foot stays planted. The street's baked `walk` doesn't change.
//
// Every number is a gait's; nothing here knows a person. gl/room-people.js picks the gait (gaitFor).

import { figureSole } from './figure.js';

// Defaults are an ordinary walk. Lengths in metres, angles in degrees.
const BASE = {
  step: 0.62,      // one step; a stride (a whole cycle) is two
  duty: 0.6,       // share of the cycle a foot is down
  ahead: 0.44,     // how much of the stance travel is in front of the hip at heel strike
  lift: 0.05,      // how high the swing foot clears
  width: 0.065,    // ankle out from the midline
  give: 0.975,     // the stance leg's reach as a share of its length: under 1 keeps a soft knee
  crouch: 0,       // the hips held this much lower
  split: 0,        // the right foot this far ahead and the left as far back (a still stance's stagger)
  fore: 0,         // both feet this far ahead of the hips: somebody bent well over sits back to balance it (scripts/shapes/balance.mjs)
  bounce: 0,       // an extra lift of the hips at mid-stance
  strike: 9,       // toe up at heel strike
  push: 20,        // toe down at toe-off
  toeOut: 6,
  tilt: 3,         // pelvis forward
  yaw: 4.5,        // pelvis turn toward the swing leg
  list: 2.2,       // pelvis drop on the swing side after each strike
  sway: 0.022,     // the hips over the stance foot
  lean: 2.5,       // trunk forward (negative is back)
  roll: 4.5,       // shoulders against the hips
  bend: 1.5,       // trunk over the stance leg
  head: -2,        // head pitch: positive looks down
  arm: 14,         // arm swing, each way: the arms hang at the sides and swing from the shoulder
  elbow: 7,        // elbow bend: nearly straight, a relaxed hang
  elbowSwing: 9,   // a little more bend going forward, never the forearm held out in front
  abduct: 0.1,     // arms off the body (radians)
  across: 4,       // forward, an arm swings in across the body
  limp: 0,         // 0..1: the right leg hurts
  stagger: 0,      // 0..1: drunk
  phase: 0,        // the arms' lag behind the legs, as a share of the cycle
  // What a walk has besides its steps. Without these every part moved on the one sine, in step: a metronome.
  settle: 1.1,     // the trunk nods forward as each foot takes the weight, and comes back
  tiltSwing: 0.9,  // the pelvis tips forward and back twice a stride, with the legs' reach
  lag: 0.035,      // the chest turns after the hips, the head after the chest (a share of the cycle each)
  whip: 0.14,      // the arm comes forward quicker than it goes back
  wrist: 1,        // how loose the hands are: they trail the forearm's swing
  fly: 0,          // a run's rise off the ground while both feet are up (metres); 0 for anything that walks
  kick: 0.8,       // how early in the swing the foot is highest (the swing's time to this power): lower, the heel comes up sooner
  cycle: 0,        // seconds a stride as authored, where the step's length doesn't say (a run); 0 works it out from the step
  spring: 0,       // 1: the hips don't vault over the stance leg; they ride level through it, as low as its ends allow (a run)
};

// Each gait is the base with a few numbers changed. The names are the clips' ('walk' + the key).
export const GAITS = {
  // an ordinary walk, the base as it stands: what anybody close up walks with when nothing says otherwise. The
  // street's `walk` (actor3d.js walkPose) is joint curves, and its trailing toes slide sideways about 4 cm through
  // every push-off, which a close-up shows; it stays for the baked far crowd, where nobody can see a toe
  Easy: {},
  // long, quick steps, leaning in, elbows bent, arms driving
  Brisk: { step: 0.69, duty: 0.58, lift: 0.06, strike: 12, push: 24, tilt: 4, yaw: 6, roll: 6, lean: 5.5, arm: 26, elbow: 48, elbowSwing: 24, abduct: 0.12, head: -1 },
  // wide, slow and rolling: the shoulders roll, the arms held off the lats, the chin up
  Swagger: { step: 0.62, width: 0.105, yaw: 9, list: 3, sway: 0.036, roll: 10, lean: -2.5, bend: 3, arm: 21, elbow: 14, elbowSwing: 10, abduct: 0.2, across: 8, head: -5, toeOut: 13, bounce: 0.006, phase: 0.03 },
  // one foot in front of the other: the hips swing, the shoulders stay quiet
  Poise: { step: 0.57, width: 0.012, list: 4.6, yaw: 7.5, sway: 0.034, roll: 2.5, lean: -1.2, bend: 0.6, arm: 12, elbow: 16, elbowSwing: 10, abduct: 0.07, across: 2, toeOut: 4, strike: 6, head: -3 },
  // light and springy, up on the toes, arms loose
  Jaunty: { step: 0.64, duty: 0.57, lift: 0.07, bounce: 0.016, push: 28, strike: 7, arm: 23, elbow: 20, elbowSwing: 26, head: -3.5, roll: 5, phase: 0.04 },
  // short, low and flat-footed: tired or old, stooped, looking at the floor
  Shuffle: { step: 0.33, duty: 0.67, lift: 0.016, give: 0.965, crouch: 0.035, strike: 3, push: 7, tilt: 6, yaw: 2.5, list: 1.2, sway: 0.03, lean: 10, roll: 2, bend: 2.5, head: 9, arm: 6, elbow: 24, elbowSwing: 8, abduct: 0.08, toeOut: 9 },
  // a normal walk with nothing behind it: head down, shoulders forward, arms barely swinging
  Glum: { step: 0.51, duty: 0.62, lift: 0.035, strike: 6, push: 14, lean: 6, roll: 2.5, head: 14, arm: 7, elbow: 10, elbowSwing: 6, abduct: 0.06, across: 1 },
  // wide and rocking side to side, arms off the body, toes out
  Heavy: { step: 0.51, duty: 0.61, width: 0.1, lift: 0.04, give: 0.975, sway: 0.058, list: 1.4, bend: 5.5, yaw: 3, roll: 3, lean: 1, arm: 11, elbow: 18, abduct: 0.22, across: 0, toeOut: 7, strike: 7, push: 14 },
  // crouched and slow, high soft steps landing on the ball, hands up in front
  Sneak: { step: 0.39, duty: 0.7, width: 0.1, lift: 0.085, crouch: 0.16, fore: 0.06, give: 0.96, strike: -6, push: 10, tilt: 10, yaw: 3, list: 1, sway: 0.03, lean: 17, roll: 3, bend: 1, head: -14, arm: 4, elbow: 70, elbowSwing: 6, abduct: 0.16, across: 10, toeOut: 3 },
  // the right leg hurts: a short quick stance on it, the trunk lurched over it, the hip hitched to swing it
  Limp: { step: 0.49, duty: 0.62, limp: 1, list: 1.5, arm: 12, elbow: 20, lean: 3, strike: 6, push: 11 },
  // drunk: wide, uneven, swaying off line, arms out for balance, the head heavy
  Drunk: { step: 0.49, duty: 0.63, width: 0.11, stagger: 1, sway: 0.05, list: 3, bend: 4, give: 0.975, crouch: 0.02, lean: 4, roll: 6, head: 6, arm: 14, elbow: 26, abduct: 0.26, across: 0, toeOut: 10, strike: 5, push: 12 },
  // nowhere to be: slow, long on each foot, the arms hanging and barely swinging, looking about
  Stroll: { step: 0.54, duty: 0.62, lift: 0.04, strike: 6, push: 14, yaw: 5, sway: 0.028, lean: -0.5, roll: 3.5, arm: 11, elbow: 10, elbowSwing: 9, head: -3, settle: 1.4, wrist: 1.6, lag: 0.05 },
  // drilled: upright, the knees up, the arms straight and swung high, nothing loose in it
  March: { step: 0.66, duty: 0.58, lift: 0.1, strike: 14, push: 22, tilt: 1, yaw: 2.5, list: 1.2, sway: 0.014, lean: 0, roll: 2, bend: 0.5, head: -4, arm: 34, elbow: 4, elbowSwing: 3, abduct: 0.08, across: 0, toeOut: 3, settle: 0.4, tiltSwing: 0.3, lag: 0.01, whip: 0, wrist: 0.2 },
  // chest out and pleased with it: long steps, the shoulders back, the arms swung wide, a spring in it
  Strut: { step: 0.67, duty: 0.59, lift: 0.06, strike: 11, push: 25, yaw: 7, list: 2.6, lean: -4.5, roll: 7, bend: 2, head: -7, arm: 25, elbow: 12, elbowSwing: 14, abduct: 0.16, across: 6, toeOut: 10, bounce: 0.01, phase: 0.02 },
  // late: short quick steps, leaning into it, the elbows bent and tucked, the head forward
  Hurry: { step: 0.55, duty: 0.56, lift: 0.045, strike: 8, push: 22, tilt: 5, yaw: 4, lean: 8, roll: 5, head: 3, arm: 20, elbow: 62, elbowSwing: 14, abduct: 0.07, across: 6, settle: 0.6, wrist: 0.4 },
  // the hips lead and swing, one foot placed in front of the other, the arms out a little from them
  Sashay: { step: 0.56, duty: 0.61, width: 0.004, list: 6.2, yaw: 9.5, sway: 0.044, roll: 3.5, lean: -2, bend: 1.2, head: -4, arm: 15, elbow: 18, elbowSwing: 12, abduct: 0.13, across: 5, toeOut: 3, strike: 5, push: 22, wrist: 1.8, lag: 0.05 },
  // angry: every foot put down hard, the trunk driving over it, fists low, the head down
  Stomp: { step: 0.58, duty: 0.6, lift: 0.075, strike: 2, push: 16, give: 0.965, crouch: 0.012, tilt: 5, yaw: 5, list: 3, lean: 7, roll: 6, bend: 2.5, head: 7, arm: 22, elbow: 34, elbowSwing: 8, abduct: 0.15, across: 2, toeOut: 9, settle: 3, wrist: 0.2, whip: 0.05 },
  // would rather not be seen: small steps, the arms held in, the shoulders round, the eyes on the floor
  Timid: { step: 0.43, duty: 0.63, width: 0.035, lift: 0.03, strike: 5, push: 11, yaw: 2.5, list: 1.4, sway: 0.018, lean: 5, roll: 1.5, bend: 0.8, head: 11, arm: 5, elbow: 38, elbowSwing: 5, abduct: 0.03, across: 9, toeOut: 2, settle: 0.7, wrist: 0.5 },
  // somebody who is looked at and knows it: slow and level, the back straight, the chin up, the hands quiet
  Proud: { step: 0.6, duty: 0.61, lift: 0.045, strike: 8, push: 18, yaw: 3.5, list: 1.6, sway: 0.018, lean: -3, roll: 2, bend: 0.6, head: -7, arm: 9, elbow: 12, elbowSwing: 6, abduct: 0.09, across: 1, toeOut: 8, settle: 0.5, tiltSwing: 0.4, wrist: 0.5 },
  // a run, as Shift has you: each foot down little more than a third of the stride, so both are off the ground between
  // steps; the hips sink into each landing (bounce, negative) and lift in the air, the knee stays bent, the heel kicks up
  // behind, the body leans into it and the arms drive from bent elbows. Its step is longer than any walk's.
  Run: { step: 0.9, duty: 0.38, ahead: 0.38, lift: 0.17, give: 0.95, crouch: 0.03, bounce: -0.035, fly: 0.045, strike: 4, push: 30, tilt: 9, yaw: 7, list: 2.4, sway: 0.012, lean: 8, roll: 8, bend: 1, head: 2, arm: 36, elbow: 86, elbowSwing: 16, abduct: 0.12, across: 12, settle: 2, tiltSwing: 0.6, lag: 0.025, whip: 0.08, wrist: 0.4, phase: 0.02 },
  // somebody running after somebody, at about 4.5 m/s (SPECTER-PD sent to a crime, plugins/streetfoes respondStep): a
  // stride near three metres at about 180 steps a minute, a short contact and a long flight. A walk's hips vault over
  // the stance leg, which on steps this long bobs them up and down like a giant's stroll, so these ride level and low
  // through the stance (`spring`), the knee giving under them, and rise in the air. Leaning in, the elbows bent and
  // driving, the heel kicked up behind, the left arm swinging a little shorter than the right.
  Chase: { step: 1.4, duty: 0.29, cycle: 0.62, ahead: 0.36, lift: 0.42, kick: 0.55, give: 0.97, bounce: -0.025, fly: 0.015, spring: 1, strike: 3, push: 50, tilt: 8, yaw: 8, list: 2.6, sway: 0.014, lean: 7, roll: 9, bend: 1.4, head: 1, arm: 38, elbow: 84, elbowSwing: 20, abduct: 0.13, across: 13, settle: 2.2, tiltSwing: 0.7, lag: 0.03, whip: 0.1, wrist: 0.5, phase: 0.025 },
  // too much energy for a walk: up off every step, the arms swinging to the chest
  Bouncy: { step: 0.63, duty: 0.55, lift: 0.085, bounce: 0.03, strike: 5, push: 32, yaw: 5.5, roll: 6, lean: 1.5, head: -4, arm: 29, elbow: 30, elbowSwing: 30, abduct: 0.12, across: 6, phase: 0.05, settle: 1.8, wrist: 1.8, whip: 0.2 },
  // a few drinks in: the line wanders and the steps come a little uneven, but they're still walking
  Tipsy: { step: 0.5, duty: 0.63, width: 0.085, stagger: 0.45, sway: 0.034, list: 2.6, bend: 2.5, lean: 2, roll: 5, head: 2, arm: 16, elbow: 20, abduct: 0.16, across: 1, toeOut: 9, strike: 7, push: 15, wrist: 1.8 },
  // old and careful of one side: short flat steps, stooped, favouring the right leg a little
  Hobble: { step: 0.36, duty: 0.66, lift: 0.02, limp: 0.4, give: 0.968, crouch: 0.03, strike: 4, push: 8, tilt: 6, yaw: 2.5, list: 1.3, sway: 0.03, lean: 9, roll: 2, bend: 2, head: 8, arm: 7, elbow: 26, elbowSwing: 8, abduct: 0.08, toeOut: 10, settle: 1.6 },
  // short legs under a lot of body: quick little steps, toes well out, the whole trunk tipping side to side
  Waddle: { step: 0.4, duty: 0.6, width: 0.11, lift: 0.035, sway: 0.06, list: 0.8, bend: 7, yaw: 5, roll: 2, lean: 0, head: -1, arm: 9, elbow: 24, elbowSwing: 6, abduct: 0.26, across: 0, toeOut: 17, strike: 4, push: 12, settle: 1.4 },
};
export const GAIT_NAMES = Object.keys(GAITS);
// The run a crowd runs (actor3d.js bakes it as `run`, and the close-up figure plays this for a `run`): somebody sent
// after somebody, SPECTER-PD on a call (glass/street-gait.js)
export const RUN_GAIT = 'walkChase';

// WHICH WAY THE WALK GOES. `a` is the way they're going against the way they face, radians, positive toward the
// figure's left: 0 ahead, π backwards, ±π/2 sideways. The hips take the whole of a shallow diagonal, up to
// GAIT_HIP_TURN either side of ahead or of straight back, and hand it back to the legs from there to straight
// sideways, where they don't turn at all (so the turn never jumps as the way goes round); the shoulders turn back
// against them, so the chest stays square to where they face while the legs go where they're going. What's left
// over is walked in the hips' frame: backwards the steps are shorter, sideways shorter still and wider, the feet a
// little apart fore and aft and the swinging one carried round in front, so a side-step doesn't kick through the
// foot that's down. The arms swing less the further off ahead it is.
// { h: the hips' turn, cb, sb: the rest of the way in the hips' frame, k: the step's share, side: how sideways it is,
//   split (metres),
//   cross: the swing carried in front (metres), arm: the arms' share }
export const GAIT_HIP_TURN = 0.7;
const SIDE_WIDTH = 0.165;
export function gaitDir(a = 0) {
  const w = Math.atan2(Math.sin(a), Math.cos(a)), back = Math.abs(w) > Math.PI / 2, x = back ? Math.PI - Math.abs(w) : Math.abs(w);
  const C = GAIT_HIP_TURN, turn = x <= C ? x : (C * (Math.PI / 2 - x)) / (Math.PI / 2 - C);
  const h = Math.sign(w) * (back ? -turn : turn), b = a - h, cb = Math.cos(b), sb = Math.sin(b), side = sb * sb;
  return { h, cb, sb, k: 1 - 0.58 * side - 0.14 * Math.max(0, -cb), side, split: 0.06 * sb, cross: 0.05 * side, arm: 0.5 + 0.5 * Math.abs(cb) };
}

// The clips, built with actor3d.js's own skeleton helpers so this file has no copy of the rig.
// K = { newPose, setR, fk, B, REST, BONES, bump, smooth, TAU, DEG }.
export function gaitClips(K) {
  const { newPose, setR, zeroR, fk, B, BONES, REST, bump, smooth, TAU, DEG, aimFoot } = K;
  const len = (b) => Math.hypot(...BONES[B[b]][2]);
  const A = len('shinL'), Bn = len('footL');              // thigh and shin: each bone's offset is its child's
  const BALL = BONES[B.toeL][2];                            // ankle to the ball of the foot, [0, -y, z]
  // the shoe's sole line (figure.js figureSole) about the ankle, heel to toe, as [z, y]: what the foot
  // rolls on. Heel up, the toes stay flat on the ground, so only the sole up to the ball can pivot.
  const SOLE = figureSole().map(([z, y]) => [z, y - REST[B.footL][1]]);
  // heel up, the toes lie flat and still, so the foot hinges on the ball joint, this high off the floor
  const BALL_UP = -Math.min(...SOLE.filter(([z]) => z > BALL[2]).map(([, y]) => y - BALL[1]));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // a cycle's clock bent so the right stance is quicker (k > 0), without changing where it starts
  const warp = (p, k) => p + (k * Math.sin(TAU * p)) / TAU;

  // Where one ankle is, in the ground frame (+x the figure's left, +y up, +z ahead), and the foot's pitch
  // (positive toe down), for leg phase q (0 at heel strike). `w` is how loaded the leg is. `T` is the way the walk
  // goes (gaitDir): the path is laid along it in the hips' frame and turned with the hips into the ground's.
  function foot(G, q, side, hurt, T) {
    const D = hurt ? G.duty - 0.1 * G.limp : G.duty;
    const travel = 2 * G.step * T.k * D, zf = travel * G.ahead, zb = travel - zf;
    let z, lift = 0, S, Pu, w, circ = 0;
    if (q < D) {
      const u = q / D;
      z = zf - travel * u;
      S = G.strike * (1 - smooth(0, 0.2, u)); Pu = G.push * Math.pow(smooth(0.5, 1, u), 1.4);
      // (a run's foot carries the body until it leaves: there's no other foot down to take it)
      w = 1 - smooth(0.82, 1, u) * (G.fly ? 0 : 0.7);
    } else {
      // Hermite from toe-off to strike, leaving and landing at the stance's own speed backwards: the foot
      // swings past where it lands and draws back onto it (terminal swing), so it meets the ground still
      // and doesn't skid in
      const s = (q - D) / (1 - D), m = -travel * (1 - D) / D, s2 = s * s, s3 = s2 * s;
      z = (2 * s3 - 3 * s2 + 1) * -zb + (s3 - 2 * s2 + s) * m + (-2 * s3 + 3 * s2) * zf + (s3 - s2) * m;
      // the knee leads: the foot comes up fast behind and lowers slowly in front
      const clear = hurt ? G.lift * 0.7 : G.lift;
      lift = clear * Math.pow(Math.sin(Math.PI * Math.pow(s, G.kick)), 1.3);
      Pu = G.push * (1 - smooth(0, 0.3, s)); S = G.strike * smooth(0.55, 1, s);
      w = smooth(0.7, 1, s);   // loaded by the time it lands, so the hips don't drop a step at the strike
      // a run's leaves the body gradually as it comes up, so the hips rise off it into the air rather than jumping
      if (G.fly) w = Math.max(w, 1 - smooth(0, 0.25, s));
      // a stiff leg swings round the side instead of bending
      if (hurt) circ = 0.07 * G.limp * Math.sin(Math.PI * s);
    }
    // the heel strikes and the toe pushes off going ahead (S, Pu: how far each tips the foot). Going backwards it's toe,
    // heel, heel off, toe off: the foot lands on its ball behind and leaves heel first in front, which is what gives the
    // front leg its reach as the body moves away from it. Going sideways it lands flat and the heel still comes up as it
    // leaves, or the trailing leg runs out of reach and drags its foot.
    const fw = Math.max(0, T.cb), bk = Math.max(0, -T.cb), sw = 1 - Math.abs(T.cb);
    const e = fw * (Pu - S) + bk * (0.9 * S + 0.7 * Pu) + sw * 0.8 * Pu;
    // the pivot. Toe up, whichever point of the sole is lowest at this pitch sits on the ground where it
    // would be with the foot flat at z, so the heel rolls rather than slides; heel up, the foot hinges on
    // the ball joint over its flat toes
    const r = e * DEG, c = Math.cos(r), sn = Math.sin(r);
    let ay = -Infinity, az = z;
    if (e > 0) { ay = BALL_UP - BALL[1] * c + BALL[2] * sn; az = z + BALL[2] - BALL[1] * sn - BALL[2] * c; }
    else for (const [pz, py] of SOLE) {
      const yy = py * c - pz * sn, zz = py * sn + pz * c;
      if (-yy > ay) { ay = -yy; az = z + pz - zz; }
    }
    // a drunk's feet land where they land, each a little in or out of line, and stay there while they're down; the
    // swing wanders on its way between (it used to wander through the stance too, sliding the planted foot sideways)
    const wob = G.stagger * (0.03 * Math.sin(side * 1.7 + 0.4) + (q < D ? 0 : 0.035 * Math.sin(Math.PI * (q - D) / (1 - D)) * Math.sin(side * 2.3 + 1.1)));
    // the roll goes along the foot, which is toed out: straight ahead, a toed-out foot's pad slid sideways as the
    // heel came up (4 cm a step for the swagger)
    const h = side * G.toeOut * DEG, roll = az - z;
    // Going another way than ahead, the path runs along it (sb, cb) in the hips' frame and the width stays across the
    // body. Sideways the feet are set wider and a little apart fore and aft, and the swinging one is carried round in
    // front, so it doesn't go through the one that's down.
    const swing = q < D ? 0 : Math.sin(Math.PI * (q - D) / (1 - D));
    // (sideways the ankles go out to SIDE_WIDTH, no further: a gait already that wide keeps its own)
    const lx = side * (G.width + T.side * Math.max(0, SIDE_WIDTH - G.width) + circ + wob) + z * T.sb + Math.sin(h) * roll;
    const lz = G.fore + z * T.cb + side * (T.split + G.split) + T.cross * swing + Math.cos(h) * roll;
    const ch = Math.cos(T.h), sh = Math.sin(T.h);
    return { x: lx * ch + lz * sh, y: ay + lift, z: -lx * sh + lz * ch, e, w, lift };
  }

  // Two-bone IK in the hip's own frame (F, column-major, the thigh's joint before its rotation).
  // Rotations are Rz·Rx·Ry: abduct about Z rolls the leg's plane, flexion about X swings it, positive back.
  function leg(P, F, s, T, toeOut) {
    const dx = T[0] - F[12], dy = T[1] - F[13], dz = T[2] - F[14];
    const lx = F[0] * dx + F[1] * dy + F[2] * dz, ly = F[4] * dx + F[5] * dy + F[6] * dz, lz = F[8] * dx + F[9] * dy + F[10] * dz;
    const g = Math.atan2(lx, -ly), r = Math.hypot(lx, ly);
    const d = clamp(Math.hypot(r, lz), Math.abs(A - Bn) + 1e-3, (A + Bn) * 0.9995);
    const phi = Math.atan2(-lz, r);
    const knee = Math.PI - Math.acos(clamp((A * A + Bn * Bn - d * d) / (2 * A * Bn), -1, 1));
    const hip = phi - Math.acos(clamp((A * A + d * d - Bn * Bn) / (2 * A * d), -1, 1));
    setR(P, 'thigh' + s, hip, (s === 'L' ? -1 : 1) * -toeOut * DEG, g);
    setR(P, 'shin' + s, knee, 0, 0);
    return hip + knee;
  }

  // the lowest point of a foot's sole on the floor's y, posed: the same points solveRoot pins
  const SOLE3 = figureSole().map(([z, y]) => [y - REST[B.footL][1], z]);
  function soleLow(W, sd) {
    const m = W[B['foot' + sd]], t = W[B['toe' + sd]];
    let lo = Infinity;
    for (const [y, z] of SOLE3) {
      const [M, py, pz] = z > BALL[2] ? [t, y - BALL[1], z - BALL[2]] : [m, y, z];
      const h = M[5] * py + M[9] * pz + M[13];
      if (h < lo) lo = h;
    }
    return lo;
  }

  // where through a stance a spring gait's hips are held under the leg's reach
  const SPRING_U = [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.97];
  // the hips' wave for a spring gait at the right foot's phase `pr`: 0 at mid-stance, (1 - cos) / 2 up to 1 in the middle
  // of the flight, twice a cycle; the sink below where the stance ends and the rise above it
  const springWave = (G, pr) => { const v = (1 - Math.cos(2 * TAU * (pr - G.duty / 2))) / 2, sink = -G.bounce; return -sink + (sink + G.fly) * v; };

  // `sk` is STRIDE WARPING (docs/proposals/animation-blending.md step 4): the step shortened for somebody going slower
  // than the gait's own pace, with the swing foot lifted a little less. Never lengthened: past the authored step most
  // gaits' legs run out of reach and the planted foot slides (scripts/shapes/gaits.mjs). A limp's warped clock and a
  // run's flight don't take it either (`fixedStride`). The cadence is the rest: the phase follows the
  // distance walked, so a shorter step comes quicker.
  function pose(G0, p, dir = 0, sk = 1) {
    const G = sk === 1 ? G0 : { ...G0, lift: G0.lift * (0.5 + 0.5 * sk) };
    const P = newPose(), T0 = gaitDir(dir), T = sk === 1 ? T0 : { ...T0, k: T0.k * sk };
    // the clock: a limp hurries the right stance, a drunk's steps come unevenly
    const k = 0.18 * G.limp + 0.05 * G.stagger;
    const pr = warp(p, k), pl = (warp(p, k) + 0.5) % 1;
    const c = Math.cos(TAU * p), s = Math.sin(TAU * p);
    // the pelvis: dips on the swing side just after each strike, turns toward the swinging leg; a limp
    // hitches the right hip up to swing it clear
    let list = -G.list * (bump(pr, 0.11, 0.075) - bump(pl, 0.11, 0.075)) - 0.45 * G.list * s;
    list += G.limp * 5 * bump(pr, 0.8, 0.12);
    list += G.stagger * 3 * Math.sin(TAU * p + 0.9);
    setR(P, 'pelvis', (G.tilt + G.tiltSwing * Math.cos(2 * TAU * (p - 0.02))) * DEG, G.yaw * DEG * c + T.h, list * DEG);
    // the weight over the stance foot, late because the body lands before it moves across
    const swayX = -G.sway * Math.sin(TAU * (p - 0.04)) + G.stagger * 0.035 * Math.sin(TAU * p * 1 + 2.1);
    P.root[0] = swayX * Math.cos(T.h); P.root[2] = -swayX * Math.sin(T.h);
    // the feet
    const fR = foot(G, pr, -1, G.limp > 0, T), fL = foot(G, pl, 1, false, T);
    // the hips as high as the loaded legs reach (each one's reach given by `give`), soft-minned so double
    // support sinks without a kink, plus any spring a gait puts in
    const W0 = fk(P), reach = (A + Bn) * G.give;
    const need = (f, b) => {
      const H = W0[B['thigh' + b]], dx = f.x - H[12], dz = f.z - H[14];
      const up = f.y + Math.sqrt(Math.max(0.05, reach * reach - dx * dx - dz * dz)) - H[13];
      return up + (1 - f.w) * 0.25;
    };
    const a = need(fR, 'R'), b = need(fL, 'L'), kk = 0.012;
    const lo = -kk * Math.log(Math.exp(-a / kk) + Math.exp(-b / kk));
    // (the bounce is at mid-stance, half the foot's time down: 0.3 of the cycle for a walk)
    const mid = G.bounce * (bump(pr, 0.5 * G.duty, 0.15 * G.duty) + bump(pl, 0.5 * G.duty, 0.15 * G.duty));
    // A run is off the ground between steps: with neither foot down the hips rise, most in the middle of the flight.
    // (`down` is 1 while a foot's on the floor, eased off just after it leaves and on again just before it lands.)
    let air = 0;
    if (G.fly) {
      const down = (q) => 1 - smooth(G.duty, G.duty + 0.03, q) * (1 - smooth(0.97, 1, q));
      air = G.fly * (1 - down(pr)) * (1 - down(pl)) * Math.max(0, Math.cos(2 * TAU * (pr - (G.duty + 0.5) / 2)));
    }
    // A spring gait's hips (a run's) don't vault over the stance leg. They're held no higher than it reaches at the ends of
    // its stance, the far ends of the step (each foot's reach sampled through its stance where this pose's hips are),
    // and go up and down on one smooth wave a step: lowest in the middle of the stance, the knee giving under the
    // landing (`bounce`, negative), and highest in the middle of the flight, `fly` over where they left the ground.
    // Measured runners rise only a centimetre or two in the air and sink five or so on the leg; the wave is that, and at
    // the ends of the stance it's under the reach as long as fly is under about three fifths of the sink (`springWave`).
    let base = Math.min(0.02, lo), wave = mid + air;
    if (G.spring) {
      for (const [sd, b] of [[-1, 'R'], [1, 'L']]) for (const u of SPRING_U) base = Math.min(base, need({ ...foot(G, u * G.duty, sd, false, T), w: 1 }, b));
      wave = springWave(G, pr);
    }
    P.root[1] = base - G.crouch + wave;
    // the trunk: leans in, the shoulders turn against the hips, bends back over the stance leg against the
    // pelvis's drop; a limp lurches it over the hurt leg while it's loaded
    const lurch = G.limp * 7 * bump(pr, 0.28, 0.14);
    // (the trunk gives a little as each foot takes the weight, and each part above the hips turns a moment after
    // the one under it: the chest after the hips, the head after the chest)
    const give = G.settle * (bump(pr, 0.075, 0.05) + bump(pl, 0.075, 0.05)), cT = Math.cos(TAU * (p - G.lag)), cH = Math.cos(TAU * (p - 2 * G.lag));
    setR(P, 'spine', (G.lean * 0.6 + 0.6 * give) * DEG, -G.roll * 0.45 * DEG * cT - 0.55 * T.h, (-0.6 * list + G.bend * s - lurch) * DEG);
    setR(P, 'chest', (G.lean * 0.4 + 0.4 * give) * DEG, -G.roll * 0.55 * DEG * cT - 0.45 * T.h, (-0.3 * list + G.bend * 0.4 * s - lurch * 0.4) * DEG);
    // the head holds level against the lean and the roll, and pitches where the gait looks
    const nod = 1.4 * Math.cos(2 * TAU * p) + G.stagger * 4 * Math.sin(TAU * p + 0.4);
    setR(P, 'neck', (-G.lean * 0.5 + G.head * 0.4 - 0.5 * give) * DEG, 0.35 * G.roll * DEG * cH, 0.4 * list * DEG);
    setR(P, 'head', (-G.tilt * 0.5 - G.lean * 0.3 + G.head * 0.6 + nod - 0.5 * give) * DEG, 0.3 * G.roll * DEG * cH - 1 * DEG, (-1 + 0.5 * list + lurch * 0.6 + G.stagger * 5 * Math.sin(TAU * p + 1.3)) * DEG);
    // the legs, from where the feet are (the hip joints now that the pelvis and the root are set)
    const W = fk(P);
    // Solved twice: the first pass's feet are measured where they really landed (the pelvis's turn and drop
    // and the leg's roll tip the ankle, and a degree there is millimetres at the toe), and the second aims
    // each ankle by what its sole missed by, so two feet down together are both on the floor.
    const fix = { R: 0, L: 0 };
    for (let pass = 0; pass < 2; pass++) {
      for (const sd of ['R', 'L']) for (const b of ['thigh', 'shin', 'foot', 'toe']) zeroR(P, b + sd);
      for (const [f, sd] of [[fR, 'R'], [fL, 'L']]) leg(P, W[B['thigh' + sd]], sd, [f.x, f.y - fix[sd], f.z], G.toeOut);
      // the feet pitched to what the ground wants of them, measured off the leg as solved
      const WL = fk(P);
      for (const [f, sd] of [[fR, 'R'], [fL, 'L']]) {
        // flat across (a wide step's abduction and the pelvis's drop would stand it on an edge) and pointing where
        // the walk goes, toed out: the hips turn with every step and a foot that turned with them would scrub
        // round on the floor (actor-plant.js aimFoot)
        aimFoot(P, WL[B['shin' + sd]], sd, (sd === 'L' ? 1 : -1) * G.toeOut * DEG + T.h, f.e);
        // the toes lie flat on the ground while the heel is up, and let go after toe-off
        setR(P, 'toe' + sd, f.e > 0 && f.w > 0.25 ? -f.e * DEG : 0, 0, 0);
      }
      if (pass) break;
      const WF = fk(P);
      for (const [f, sd] of [[fR, 'R'], [fL, 'L']]) fix[sd] += soleLow(WF, sd) - f.lift;
    }
    // the arms swing against the legs, the right forward with the left leg, lagging a little; forward they
    // come in across the body and bend at the elbow, back they hang straight. Drunk they go out for balance.
    // (each arm's swing has a second, faster part in it, so it comes forward quicker than it goes back, and the
    // hand trails the forearm by how loose the wrist is)
    const q = p - 0.05 - G.phase, ce = Math.cos(TAU * (q - 0.07)), sh = G.wrist * Math.sin(TAU * (q - 0.05));
    const ca = Math.cos(TAU * q) + G.whip * Math.sin(2 * TAU * q);
    const fwdR = Math.max(0, -ca), fwdL = Math.max(0, ca), out = G.stagger * 0.12 * (1 + Math.sin(TAU * p + 0.3));
    // the arms hang close at the sides: each gait's abduct and across are kept for their character but halved
    // here, so even a wide walk's hands pass the thighs rather than swinging out from the body
    const sR = (G.limp ? 0.6 : 1) * T.arm, ab = G.abduct * 0.5, acr = G.across * 0.5;
    setR(P, 'uarmR', -(3 - G.arm * 1.1 * sR * ca) * DEG, (3 + acr * fwdR) * DEG, -(ab + out) + 0.02 * fwdR);
    setR(P, 'uarmL', -(4 + G.arm * 0.9 * T.arm * ca) * DEG, (-3 - acr * fwdL) * DEG, ab + out - 0.02 * fwdL);
    setR(P, 'farmR', -(G.elbow + G.elbowSwing * (0.5 - 0.5 * ce)) * DEG, 0, 0);
    setR(P, 'farmL', -(G.elbow + 4 + G.elbowSwing * (0.5 + 0.5 * ce)) * DEG, 0, 0);
    setR(P, 'handR', (-8 - 8 * sh) * DEG, 0, 0);
    setR(P, 'handL', (-9 + 6 * sh) * DEG, 0, 0);
    return P;
  }

  // Crouched and stood still (C on foot, with nobody walking): the sneak's build and carriage held still, nothing swinging,
  // the feet set wide and one ahead of the other, as somebody squatting keeps their balance.
  // A pose of the gait's own, so the crouch and the creep are one height and one stance.
  const CROUCH = { ...BASE, ...GAITS.Sneak, step: 0.0005, lift: 0, strike: 0, push: 0, yaw: 0, list: 0, sway: 0.004, roll: 0, bend: 0, arm: 0, elbowSwing: 0, settle: 0, tiltSwing: 0, bounce: 0, wrist: 0, whip: 0, width: 0.15, split: 0.11, toeOut: 14 };
  const crouch = { name: 'crouch', dur: 4, fn: (p) => pose(CROUCH, p) };
  return [crouch, ...GAIT_NAMES.map((n) => {
    const G = { ...BASE, ...GAITS[n] };
    // a slower gait's nominal cycle is longer; in the game the phase follows the distance walked
    return { name: 'walk' + n, dur: G.cycle || 1.1 * (G.step / BASE.step) * (G.duty / BASE.duty), fn: (p) => pose(G, p), dirFn: (p, a, sk = 1) => pose(G, p, a, sk), walk: true, ...(G.limp || G.fly ? { fixedStride: true } : {}), ...(G.fly ? { fly: true } : {}), ...(G.spring ? { lifts: true } : {}) };
  })];
}

// The gait a body walks with when nobody's said. `gait` (the server's, or flags.figure.gait) wins; then
// how they are (drunk, tired, sad, angry, afraid, happy), their age and weight; then a habit off their id.
// Returns a clip name.
// (a habit is drawn from the list for their sex where one's known, so the walks in a street differ; the three
// at the front of each are the ordinary ones, and they're still most of anybody's street)
const HABITS = ['Easy', 'Easy', 'Easy', 'Brisk', 'Brisk', 'Stroll', 'Stroll', 'Jaunty', 'Glum', 'Proud', 'Hurry', 'Timid'];
const HABITS_M = [...HABITS, 'Swagger', 'Swagger', 'Strut', 'March'], HABITS_F = [...HABITS, 'Poise', 'Poise', 'Sashay', 'Strut'];
const MOOD_GAIT = { drunk: 'Drunk', tired: 'Shuffle', sad: 'Glum', crying: 'Glum', angry: 'Stomp', annoyed: 'Brisk', determined: 'Brisk', afraid: 'Hurry', happy: 'Jaunty', amused: 'Jaunty', laughing: 'Bouncy', bored: 'Stroll', thinking: 'Stroll', smug: 'Strut', flirty: 'Sashay', stern: 'March' };
// A clip played in a gait's place, by name: actor-mocap.js setMocap puts the captured walk in for walkEasy. Empty unless
// that switch is on.
export const GAIT_ALIAS = {};
export function gaitFor(body, rnd) {
  const n = gaitOwn(body, rnd);
  return GAIT_ALIAS[n] || n;
}
function gaitOwn(body, rnd) {
  const g = body.gait || body.figure?.gait;
  if (g) { const k = g[0].toUpperCase() + g.slice(1); return GAITS[k] ? 'walk' + k : 'walkEasy'; }
  const m = body.mood, sex = body.sex || body.figure?.sex;
  if (MOOD_GAIT[m]) return 'walk' + MOOD_GAIT[m];
  if ((body.age ?? 0) > 0.75) return rnd < 0.5 ? 'walkShuffle' : 'walkHobble';
  if ((body.feel ?? 0) < 0) return 'walkBrisk';
  if ((body.weight ?? 0) >= 0.85) return rnd < 0.5 ? 'walkHeavy' : 'walkWaddle';
  const H = sex === 'female' ? HABITS_F : sex === 'male' ? HABITS_M : HABITS;
  return 'walk' + H[Math.floor(rnd * H.length) % H.length];
}
