// JUMPING ON FOOT (freelook-view.js, Space): the rise and the fall, with nothing of the picture in it.
//
// Everything here is in metres and seconds, with heights measured off the street. The view turns its tiles into these
// and back, says how high the floor under you is and what's over your head, and does the walking: this decides how high
// your feet are.
//
// ⚠ THE KEY IS ANSWERED AT ONCE. A real jump is wound up for a third of a second before the feet leave the ground, and
// played that way the key feels broken. The push is in the body's clip (actor-jump.js), which starts with the feet
// already leaving, and the bend of the knees is put at the landing, where nobody's waiting for anything.

export const JUMP = {
  // A little over real gravity: at 9.8 a jump this high hangs for 0.7 s, which reads as the moon at an eye's height.
  g: 12.5,
  // How high the feet go. A good standing jump is about half a metre; a run turns into a little more. Indoors it's a
  // hop, so an eye at 1.6 m stays under the lintel of a 2.1 m doorway it's carried through.
  stand: 0.52, run: 0.62, room: 0.4,
  // The run's last step: how much faster you leave the ground than you came to it, and the most that ever adds up to
  // over a run (a string of jumps isn't a way to go faster and faster).
  boost: 1.14,
  // What the keys can still do in the air, metres a second each second, up to your own pace and never past it.
  steer: 5,
  // The knees come up under you, so you clear things a bit higher than your feet's own height would.
  tuck: 0.35,
  // The highest thing you can be stood on by jumping. A car's bonnet and a planter, not a roof.
  perch: 1.35,
  // Space pressed this long before you land still counts, so a second jump doesn't need the frame you touch down on.
  early: 0.14,
  // How long the knees take to straighten after a landing, and the most the eye dips in it (metres).
  land: 0.3, dip: 0.13,
};

export const jumpSpeed = (rise) => Math.sqrt(2 * JUMP.g * Math.max(0, rise));

// Leaving the ground at height `z`, `at` seconds. `run`: off a run, which leads with a leg (`lead`, 'L' or 'R').
export function jumpOff(z, at, { run = false, room = false, lead = 'L' } = {}) {
  const v = jumpSpeed(room ? JUMP.room : run ? JUMP.run : JUMP.stand);
  return { z, v, v0: v, t: at, t0: at, run: !!run, lead, fall: false, floor: z };
}
// Off an edge with nothing underfoot: the same thing with no push.
export function jumpFall(z, at) {
  return { z, v: 0, v0: 0, t: at, t0: at, run: false, lead: 'L', fall: true, floor: z };
}

// One frame. `floor` is the height of what's under you, `room(z)` whether there's room for your head with your feet at z
// (it's asked only on the way up). Returns null while you're in the air, or the landing: { hard } 0 to 1, how hard,
// and `up`, true when the floor came up to meet your feet (you're to be lifted onto it, not dropped).
export function jumpStep(J, at, floor, room = null) {
  const dt = Math.min(0.1, Math.max(0, at - J.t));
  J.t = at;
  J.floor = floor;
  const was = J.z;
  let z = J.z + J.v * dt - 0.5 * JUMP.g * dt * dt;
  const v = J.v - JUMP.g * dt;
  // a head against something stops the rise there and then, and the fall starts from where you are
  if (z > J.z && room && !room(z)) { J.v = Math.min(0, v); z = J.z; } else J.v = v;
  J.z = z;
  // rising past something no higher than the knees come up is clearing it; anything higher is what you've landed on
  if (J.v > 0) { if (floor <= J.z + JUMP.tuck) return null; } else if (floor < J.z) return null;
  // (a frame ends past the ground, not on it: only a floor higher than your feet were when it began has come up to you)
  const up = floor > was + 0.03, hard = Math.max(0, Math.min(1, (-J.v - 1.2) / 5));
  J.z = up ? Math.max(was, J.z) : floor;
  return { hard, up };
}

// How far through it the body is, 0 to 1: a half for the way up and a half for the way down, the second half off how far
// there still is to fall, so the legs are always reaching for the ground as it arrives, off a kerb or off a wall.
export function jumpPart(J) {
  if (J.v > 0 && J.v0 > 0) return Math.max(0, 0.5 * (1 - J.v / J.v0));
  const down = -Math.min(0, J.v), hit = Math.sqrt(down * down + 2 * JUMP.g * Math.max(0, J.z - J.floor));
  return hit > 1e-6 ? Math.min(1, 0.5 + 0.5 * down / hit) : 1;
}

// A JUMP SOMEBODY ELSE MADE, whole (jump-seen.js): `H` { run, room, fall, z0, z1 } with the heights in metres, `s` seconds
// into it. { z, part, down }: how high their feet are, how far through the air they are, and seconds since they landed
// (null in the air). What they landed on can be higher than the arc went, since the knees come up (JUMP.tuck): they
// come down at the top of the arc and are lifted the rest.
const LIFT_S = 0.12;
export function hopAt(H, s) {
  const z0 = H.z0 || 0, z1 = H.z1 || 0, v = H.fall ? 0 : jumpSpeed(H.room ? JUMP.room : H.run ? JUMP.run : JUMP.stand);
  const end = Math.min(z1, z0 + 0.96 * v * v / (2 * JUMP.g)), T = (v + Math.sqrt(Math.max(0, v * v - 2 * JUMP.g * (end - z0)))) / JUMP.g;
  if (s >= T) return { z: end + (z1 - end) * Math.min(1, (s - T) / LIFT_S), part: 1, down: s - T };
  const t = Math.max(0, s), z = z0 + v * t - 0.5 * JUMP.g * t * t;
  return { z, part: jumpPart({ v: v - JUMP.g * t, v0: v, z, floor: end }), down: null };
}

// The eye's dip on a landing, metres, `s` seconds after one that hard: down quickly and back up slower.
export function landDip(hard, s) {
  if (!(s >= 0) || s >= JUMP.land) return 0;
  const k = s / JUMP.land, down = 0.28;
  const e = k < down ? Math.sin((k / down) * Math.PI / 2) : 0.5 + 0.5 * Math.cos(((k - down) / (1 - down)) * Math.PI);
  return JUMP.dip * (0.3 + 0.7 * hard) * e;
}
