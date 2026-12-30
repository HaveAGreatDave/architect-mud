// THE WILDBLOOD WAR PARTY'S RIGS: how big each one is, and where its fire and smoke come out.
//
// One table with two readers. scripts/shapes/concepts/wildblood-column.mjs builds the meshes round these
// points (a stack ends where `stacks` says, a nozzle stands where a flame starts) and refuses to write a
// mesh whose length has drifted off `len`. client/game/js/panels/glass/column-fx.js puts the smoke, the
// flame, the dust and the swaying pole riders on them. Move a stack here and re-run the generator.
//
// Everything is in METRES in the rig's own frame: f fore, g right, h up, the tyres on h = 0. A rig is
// authored at 7.2 m a mesh unit and drawn at `contactSize` 0.3333 tiles a unit, so 21.6 m is one tile.
//
//   len, wide, tall   the whole rig, spikes included. `len / RIG_M_PER_TILE` is how much road it takes.
//   stacks            where exhaust leaves: smoke always, fire too when `flame` is set and the stack is lit
//   flames            the jets: { at, dir, len, r }, lit while the contact says `flame`
//   hood              where it smokes from when it's hurt
//   dust              [f, half the track]: where the back wheels throw it up
//   fires             where a wreck burns
//   eyes, eyeR        the lamp in each socket of the mask, [f, half the gap, h], and how far it glows; one lamp when the gap is 0
//   poles             the feet of the poles: each carries a rider drawn as a piece of his own (`rider`)
export const RIG_M_PER_UNIT = 7.2;
export const RIG_M_PER_TILE = 21.6;

const up = (at, len, r) => ({ at, dir: [-0.16, 0, 1], len, r });

export const COLUMN_RIGS = {
  howl: {
    len: 22.8, wide: 7.0, tall: 10.4,
    eyes: [8.82, 0.77, 3.61], eyeR: 0.92,
    stacks: [[0.7, -2.15, 8.3], [0.7, 2.15, 8.3], [0.0, -2.25, 7.4], [0.0, 2.25, 7.4]],
    flames: [
      { at: [9.7, 0, 2.05], dir: [1, 0, 0.1], len: 7.5, r: 0.62 },
      up([0.7, -2.15, 8.3], 2.6, 0.34), up([0.7, 2.15, 8.3], 2.6, 0.34),
    ],
    hood: [6.2, 0, 3.6], dust: [-9.2, 1.7], fires: [[5.6, 0.4, 3.2], [-1.6, -0.5, 4.6], [-7.0, 0.4, 3.4]], poles: [],
  },
  cart: {
    len: 13.5, wide: 5.2, tall: 6.4,
    eyes: [5.59, 0.49, 2.11], eyeR: 0.56,
    stacks: [[1.55, 1.25, 6.2], [1.55, -1.25, 6.2]],
    flames: [up([1.55, 1.25, 6.2], 1.3, 0.2), up([1.55, -1.25, 6.2], 1.3, 0.2)],
    hood: [4.6, 0, 2.9], dust: [-4.9, 1.4], fires: [[4.0, 0.2, 2.9], [-1.8, -0.4, 3.3]], poles: [],
  },
  drum: {
    len: 14.2, wide: 5.8, tall: 7.7,
    eyes: [6.29, 0.7, 2.44], eyeR: 0.8,
    stacks: [[1.5, -1.5, 5.6], [1.5, 1.5, 5.6]],
    flames: [
      { at: [7.0, -0.55, 4.55], dir: [1, -0.04, 0.2], len: 6, r: 0.42 },
      { at: [7.0, 0.55, 4.55], dir: [1, 0.04, 0.2], len: 6, r: 0.42 },
      up([0.1, -2.5, 7.3], 1.7, 0.34), up([0.1, 2.5, 7.3], 1.7, 0.34),
    ],
    hood: [4.9, 0, 2.9], dust: [-5.4, 1.4], fires: [[4.4, 0.2, 2.9], [-0.4, 0.8, 4.4], [-4.6, -0.6, 2.4]], poles: [],
  },
  hunter: {
    len: 7.7, wide: 4.9, tall: 3.4,
    eyes: [3.06, 0.35, 1.5], eyeR: 0.4,
    stacks: [[-0.3, -1.75, 1.75], [-0.3, 1.75, 1.75]],
    flames: [{ at: [-0.3, -1.75, 1.75], dir: [-0.8, -0.35, 0.4], len: 1.5, r: 0.2 }, { at: [-0.3, 1.75, 1.75], dir: [-0.8, 0.35, 0.4], len: 1.5, r: 0.2 }],
    hood: [2.0, 0, 2.2], dust: [-2.0, 1.4], fires: [[1.8, 0.1, 2.0], [-1.0, 0, 2.3]], poles: [],
  },
  pole: {
    len: 10.4, wide: 4.8, tall: 5.4,
    eyes: [4.49, 0.41, 2.05], eyeR: 0.48,
    stacks: [[0.95, -1.35, 5.2], [0.95, 1.35, 5.2]],
    flames: [up([0.95, -1.35, 5.2], 1.2, 0.2), up([0.95, 1.35, 5.2], 1.2, 0.2)],
    hood: [3.6, 0, 2.9], dust: [-3.7, 1.35], fires: [[3.2, 0.2, 2.8], [-1.8, 0, 2.2]], poles: [[-0.7, -0.75, 1.75], [-3.3, 0.75, 1.75]],
  },
  runner: {
    len: 5.7, wide: 1.9, tall: 2.1,
    eyes: [1.05, 0, 1.12], eyeR: 0.34,
    stacks: [[-0.6, 0.27, 1.97]],
    flames: [up([-0.6, 0.27, 1.97], 0.7, 0.1)],
    hood: [0.2, 0, 0.9], dust: [-2.6, 0.5], fires: [[0.1, 0, 0.8], [-2.4, 0, 0.8]], poles: [],
  },
  bike: {
    len: 3.6, wide: 1.5, tall: 3.7,
    eyes: [0.88, 0, 0.92], eyeR: 0.3,
    stacks: [[-1.0, 0.24, 1.0]],
    flames: [{ at: [-1.0, 0.24, 1.0], dir: [-1, 0, 0.35], len: 0.7, r: 0.09 }],
    hood: [0.2, 0, 0.8], dust: [-0.8, 0.12], fires: [[0.1, 0, 0.7]], poles: [],
  },
};

// A pole and the rider at the top of it: the piece a pole truck carries, its foot at the origin.
export const POLE_RIDER = { tall: 7.4, sway: 9 };   // metres; degrees either way at speed

// How a wrecked rig lies, in degrees and metres: rolled (either way, by its id), its nose down, skewed across the road, and
// sunk that far, because a rig on its side has crushed the spikes it would otherwise be standing on.
export const WRECK_POSE = {
  howl: { bank: 11, pitch: 0, turn: 13, sink: 1.1 }, cart: { bank: 82, pitch: 0, turn: 24, sink: 0.8 }, drum: { bank: 14, pitch: 3, turn: -20, sink: 0.75 },
  hunter: { bank: 158, pitch: 4, turn: 38, sink: 1.1 }, pole: { bank: 80, pitch: -2, turn: -34, sink: 0.78 },
  runner: { bank: 72, pitch: 0, turn: 40, sink: 0.28 }, bike: { bank: 81, pitch: 0, turn: 70, sink: 0.52 },
};

export const rigOf = (variant) => COLUMN_RIGS[variant] || COLUMN_RIGS.howl;
/** How long a rig is, in tiles of road. */
export const rigTiles = (variant) => rigOf(variant).len / RIG_M_PER_TILE;
