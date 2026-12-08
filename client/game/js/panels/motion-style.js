// THOMAS · COMIC TIMING. Three things done to the close-up figure's motion after its clip has posed it, so a person
// moves like a drawn one and not like motion capture. All three are on with the house style (Settings → Cel Shading →
// Comic, gl/house-style.js comicOn) and off without it; `MOTION_STYLE.on` forces them either way from the console.
//
// - toon: the cartoon animation filter (Wang, DeCarlo, Agrawala & Cohen, 2006). Each upper-body joint's curve has its
//   own Gaussian-smoothed curve taken off it and the difference added back (`toon` times), which is subtracting the
//   curve's Laplacian of Gaussian: a move winds up the other way before it goes and swings past where it stops. The
//   legs and hips are left alone, or a planted foot would slide (actor-plant.js). actor3d.js toonTable does the sums,
//   once a clip.
// - step: the pose held and updated `step` times a second ("on twos" at 12), as cel animation is drawn. Each person
//   steps on their own beat, never the whole room at once, and a walk isn't stepped, or the feet slide along the floor
//   between drawings. The world, the camera and where they stand still move every frame.
// - dead: dead blending (Holden, 2023) in place of a plain crossfade between two clips. The clip being left keeps going
//   at the speed it was going, that speed dying away over `deadDecay` seconds, while the new one takes over in
//   `deadShare` of the old fade's time: the body carries its momentum into the change instead of freezing and
//   melting into the next pose.
//
// Only the CPU-posed figure (gl/room-people.js) takes them. The gates pose clips with actorSkinAt and no `toon`, so
// they measure the clips as authored.
import { comicOn } from './gl/house-style.js';

export const MOTION_STYLE = {
  on: null,        // null: follow Comic; true or false: force
  toon: 0.55,      // how much of the filter's difference is added back (0 none)
  toonSigma: 0.09, // seconds: the width of the smoothing, so how long the wind-up and the overshoot last
  step: 12,        // pose updates a second (0: every frame)
  dead: true,
  deadDecay: 0.18, // seconds for the old clip's speed to die away
  deadShare: 0.75, // the new fade's length as a share of the old crossfade's
};
if (typeof globalThis !== 'undefined') globalThis.__motionStyle = MOTION_STYLE;

export const motionOn = () => (MOTION_STYLE.on == null ? comicOn() : !!MOTION_STYLE.on);

// The step a person is on at time `t` (seconds), offset by their own `seed` (0..1) so a room doesn't tick together.
export const stepOf = (t, seed) => Math.floor(t * MOTION_STYLE.step + seed);

// Where the clip being left has got to `dt` seconds after the change, going at `v` phase a second when it was left
// and slowing at the rate `deadDecay` sets: p0 + v·τ·(1 − e^(−dt/τ)).
export function deadPhase(p0, v, dt) {
  const tau = Math.max(1e-3, MOTION_STYLE.deadDecay);
  return p0 + (Number.isFinite(v) ? v : 0) * tau * (1 - Math.exp(-Math.max(0, dt) / tau));
}
