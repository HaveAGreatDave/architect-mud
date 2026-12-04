// LOCKED CINEMATIC SHOTS on foot in GLASS (freelook-view.js owCineTick): now and then the camera is taken off you for a
// few seconds and set where a shot wants it, in first person (your own eyes, aimed) or third (stood back from you and
// looking at you), and handed back where you were looking when it's over. Walking and looking are held while it runs;
// Escape ends it. This file is pure: a list of keys in, a pose for a time out. It draws nothing and knows no place.
//
// A sequence is keys in time order, each { t, ...fields }, eased between with smoothstep:
//   t        seconds from the start
//   pitch    degrees, up positive (the free camera takes radians: owCineTick converts); null is where you were looking when it started
//   yaw      degrees added to where you were facing when it started
//   back     metres the camera stands behind you (0 is your eyes: first person)
//   up       metres it stands above your eyes
//   form     0 to 1, anything a shot wants faded in (the In Between's outline forming); held, not eased, past the last key
//   aim      0 to 1, how far the camera is turned from the shot's own yaw and pitch to the room's close-up figure
//            (the In Between's attendant): owCineTick works out where that is
//   fingers  0 to 1, how much your fingers flex open and closed (gl/room-people.js flexGrip)
//   lens     the lens's focal length as a multiple of the camera's own (1 as it is, 1.75 drawn in close)
//   clip     the clip your body plays from this key on (not eased; its phase runs from the key's own t)
//   cut      true: jump to this key, no easing from the one before
// The last key's t is the end. A key leaving a field out keeps the one before's.
const FIELDS = ['pitch', 'yaw', 'back', 'up', 'form', 'aim', 'fingers', 'lens'];
const smooth = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };

export function cinePose(keys, t, from = { pitch: 0 }) {
  if (!keys?.length) return null;
  const end = keys[keys.length - 1].t;
  if (t >= end) return null;
  // every key filled in from those before it, so easing never reads a hole
  const full = [];
  let prev = { pitch: null, yaw: 0, back: 0, up: 0, form: 1, aim: 0, fingers: 0, lens: 1, clip: null, clipT: 0 };
  for (const k of keys) {
    const f = { ...prev, t: k.t, cut: !!k.cut };
    for (const n of FIELDS) if (k[n] !== undefined) f[n] = k[n];
    if (k.clip !== undefined) { f.clip = k.clip; f.clipT = k.t; }
    full.push(f); prev = f;
  }
  let i = 0;
  while (i < full.length - 1 && full[i + 1].t <= t) i++;
  const a = full[i], b = full[i + 1] || a;
  const e = b === a || b.cut ? 0 : smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
  const P = (k) => (k.pitch == null ? from.pitch || 0 : k.pitch);
  const mix = (x, y) => x + (y - x) * e;
  return { pitch: mix(P(a), P(b)), yaw: mix(a.yaw, b.yaw), back: mix(a.back, b.back), up: mix(a.up, b.up), form: mix(a.form, b.form), aim: mix(a.aim, b.aim), fingers: mix(a.fingers, b.fingers), lens: mix(a.lens, b.lens),
    clip: a.clip, clipAt: t - a.clipT, t, end };
}

// A VOID ROOM'S ARRIVAL (the In Between's, `flags.room.cine: 'arrival'`; docs/proposals/the-inbetween.md, the new
// arrival). First person the whole way: never stood back, never lowered, never zoomed (a shot that dropped the eye put
// the camera inside your own neck). Level out of the cold open's white while the sparks strike the room into being,
// and you're a wireframe from the first frame. The yaw is from the way the attendant stands (owCineTick faces the shot
// at him), so he's straight ahead when you look up. You look down far enough to see the whole of you to your feet,
// then bring your hands up and look them over, fingers flexing. Then you look up and he comes into being in front of
// you, from his toes to his head, his eyes telescoping out until they're almost in your face, and he leans back to talk
// (gl/room-people.js stalkBones and freelook-view.js arrivalLean, on ARRIVAL_WAKE's clock). He speaks at ARRIVAL_GREET
// (freelook-view.js asks the server, plugins/prologue attendantGreet), and the shot holds on him, locked, until he's
// done (the server's `inbetween_greeted`), or till its last key if that never comes.
// HOW SLOW THE ARRIVAL IS BUILT: every time in it (these shots, the attendant's wake and greeting, gl/room-void.js's
// strikes and print, the server's hold, plugins/prologue ARRIVAL_HOLD_MS) is its own number times this. 1 is the pace it
// was first cut at; 1.5 from 2026-11-28 so the sparks could be watched, 1.15 since 2026-12-03 (David: you and the attendant took too long).
export const ARRIVAL_PACE = 1.15;
const paced = (keys) => keys.map((k) => ({ ...k, t: k.t * ARRIVAL_PACE }));
// THE WHITE HELD (wall seconds): the cold open's white is whole on screen this long before the first spark strikes
// (gl/room-void.js arrival), so the room never starts building under a screen that's still going white
export const ARRIVAL_WHITE_S = 2;
// the build's end on this clock: the white, then the wireframe whole (gl/room-void.js uAll, 11.1 of its seconds)
const BUILT = ARRIVAL_WHITE_S / ARRIVAL_PACE + 11.1;
// the hands and the attendant, after the room's whole: their keys as first cut, moved to start once it's built
const AFTER = BUILT + 0.4 - 4.0;
export const ARRIVAL_SHOTS = Object.freeze(paced([
  { t: 0, pitch: 0, form: 1 },
  { t: ARRIVAL_WHITE_S / ARRIVAL_PACE, pitch: 0 },
  // the room strikes into being round you, and you look round at it: left along the walls and up, then right
  { t: 3.6, pitch: 9, yaw: -48 },
  { t: 5.0, pitch: 16, yaw: -55 },
  { t: 7.8, pitch: 6, yaw: 50 },
  { t: 9.0, pitch: 14, yaw: 56 },
  { t: 11.2, pitch: 4, yaw: -18 },
  { t: BUILT, pitch: 0, yaw: 0 },
  // built: a glance down, and your hands come up into it (actor3d.js handsWonder: its phases are these keys, 4.0 to 14.0 as first cut)
  { t: AFTER + 4.0, pitch: -42, yaw: 0, clip: 'handsWonder' },
  { t: AFTER + 5.2, pitch: -26, fingers: 0.4 },
  // the flinch: what they're made of. The head goes back a touch
  { t: AFTER + 5.55, pitch: -19 },
  { t: AFTER + 6.0, pitch: -24, fingers: 1 },
  // the left, in close and turned over
  { t: AFTER + 6.8, pitch: -20, yaw: -17 },
  { t: AFTER + 8.2, pitch: -23, yaw: -20 },
  // then the right
  { t: AFTER + 9.2, pitch: -20, yaw: 16 },
  { t: AFTER + 10.7, pitch: -23, yaw: 19 },
  // the arms go down, and a quick look at the rest of you, to your feet
  { t: AFTER + 11.6, pitch: -62, yaw: 3, fingers: 0 },
  { t: AFTER + 12.5, pitch: -80, yaw: -4 },
  // and up: only now does he come into being in front of you, and the camera's his till he's said his piece
  { t: AFTER + 14.0, pitch: 0, yaw: 0, aim: 1, clip: null },
  { t: AFTER + 90.0, aim: 1 },
  { t: AFTER + 90.1 },
]));
// THE PRINT (wall seconds): how long the scan takes to build him from his toes to his head, the first 0.15 of his wake
// (gl/figure-hd.js uWake, freelook-view.js cineWakeOf). Slow on purpose: it's the show.
export const ARRIVAL_PRINT_S = 6;
// when the arrival's attendant starts to come into being (seconds from the shot's start), how long his eyes and
// examination take after the print (over), and the print itself
export const ARRIVAL_WAKE = Object.freeze({ at: (AFTER + 13.0) * ARRIVAL_PACE, print: ARRIVAL_PRINT_S, over: 14.0 * ARRIVAL_PACE * 0.85 });
// when he speaks (seconds from the shot's start): as soon as he's taken form, the print done, his eyes coming on as he talks
export const ARRIVAL_GREET = ARRIVAL_WAKE.at + ARRIVAL_PRINT_S + 0.4;

// AFTER THE PODIUM (freelook-view.js owPodiumStart's done): you've chosen your body and the wireframe's filled in,
// so you look at your hands again, palms up, and then back up the way you were facing.
export const PRINTED_SHOTS = Object.freeze([
  { t: 0, pitch: 0 },
  { t: 0.2, clip: 'handsOut' },
  { t: 1.2, pitch: -30, yaw: 0, fingers: 1 },
  { t: 2.8, pitch: -36, yaw: -12 },
  { t: 4.4, pitch: -28, yaw: 10 },
  { t: 5.6, pitch: -30, yaw: 0 },
  { t: 6.8, pitch: 0, yaw: 0, clip: null, fingers: 0 },
  { t: 6.9 },
]);

// SOMETHING PUT IN YOUR HANDS (freelook-view.js freelookHeldLook, the server's `held_look`): your hands come up, palms
// up, with it on them, and you turn it over with your eyes before looking up again. The prop is drawn till HELD_UNTIL.
export const HELD_SHOTS = Object.freeze([
  { t: 0, pitch: 0 },
  { t: 0.2, clip: 'handsOut' },
  { t: 1.1, pitch: -34, yaw: 0, fingers: 1 },
  { t: 2.6, pitch: -40, yaw: -9 },
  { t: 4.0, pitch: -31, yaw: 8 },
  { t: 5.0, pitch: -35, yaw: 0 },
  { t: 6.0, pitch: 0, yaw: 0, clip: null, fingers: 0 },
  { t: 6.1 },
]);
export const HELD_UNTIL = 5.7;
// TAKEN OFF THE PODIUM'S CRADLE (freelook-view.js owHeldPodium 'take'): your eyes stay up on it as your arm goes out
// and closes on it (actor3d reachTakePose), then follow it in and look it over as HELD_SHOTS does
export const TAKE_SHOTS = Object.freeze([
  { t: 0, pitch: 0 },
  { t: 0.1, clip: 'reachTake', fingers: 1 },
  { t: 0.9, pitch: -6, yaw: 4 },
  { t: 2.0, pitch: -28, yaw: 0 },
  { t: 3.2, pitch: -34, yaw: -9 },
  { t: 4.4, pitch: -27, yaw: 8 },
  { t: 5.3, pitch: -32, yaw: 0 },
  { t: 6.0, pitch: 0, yaw: 0, clip: null, fingers: 0 },
  { t: 6.1 },
]);
// OFFERED, THEN TAKEN (the holosign's X-90 on its plinth, freelook-view.js owHeldDraw): you look down as the plinth grows
// out of the floor in front of you, watch the thing turning over it, reach out, and it comes into your hands; then you
// look it over as HELD_SHOTS does while the plinth sinks away. Keyed to PLINTH_UP/TAKE/DOWN in freelook-view.js.
export const OFFER_SHOTS = Object.freeze([
  { t: 0, pitch: 0 },
  { t: 1.3, pitch: -24, yaw: 0 },
  { t: 2.3, pitch: -27, yaw: 0 },
  { t: 2.5, clip: 'handsOut' },
  { t: 3.7, pitch: -36, yaw: 0, fingers: 1 },
  { t: 5.1, pitch: -40, yaw: -9 },
  { t: 6.4, pitch: -31, yaw: 8 },
  { t: 7.4, pitch: -35, yaw: 0 },
  { t: 8.4, pitch: 0, yaw: 0, clip: null, fingers: 0 },
  { t: 8.5 },
]);
export const OFFER_UNTIL = 8.1;

// the sequences a room can name (`flags.room.cine`)
export const CINE_SHOTS = Object.freeze({ arrival: ARRIVAL_SHOTS });
