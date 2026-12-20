// A sport's kit for the close-up figure (figure.js `kit`): the protective gear worn under the uniform, and the hard
// gear worn over it, as data. figure.js builds any kit from these tables and knows no sport; a new sport adds a row.
//
// All heights are metres in the figure's bind pose (Y up, facing +Z, the left hand on +X; the knee at 0.49, the
// elbow at 1.10, the shoulder at 1.39, the wrist at 0.85, the ankle at 0.08). A table is [[y, metres], ...] read
// straight between its rows and held flat past its ends.
//
// `pads`: rigid padding under the cloth, each a layer the cloth over it hulls (figure.js kitPad). `on` is the body
//   part ('leg', 'arm' or 'torso'; a leg or arm pad is built on both sides), `y0` to `y1` its extent, `base` how far it
//   stands off whatever is under it all round, and `front`, `back`, `out` and `inn` how much further it stands off
//   that way (`out` is away from the body's middle). `show` draws it; a pad under cloth is only a shape to hull.
// `sock`: a sock from `top` to `foot`, taut over what's under it. Its paint is the kit's sock cell.
// `cut`: the FIGURE_CUTS entry worn over the pads (the jersey, and the pants as its `legs`).
// `skate`: a skate in place of the shoes, rigid on the foot: the boot from the sole to `collar`, the holder under it
//   and the steel at `ice` (the height of the ice under his foot in the bind pose).
// `glove`: the hands `k` times their size, a gauntlet `cuff` up the forearm and a padded `back` over the hand.
// `hat`: the FIGURE_HATS entry he wears.
//
// The sizes are today's pro gear (docs/proposals/cluster-puck-players-v2.md, section 2).

export const FIGURE_KITS = Object.freeze({
  // Cluster Puck: shin guards and knee caps under the socks, the pants' thigh and hip plates under their shell,
  // shoulder pads with caps and elbow pads under the sweater; skates, gloves and the helmet over it all.
  rink: {
    cut: 'padded',
    pads: [
      // the shin guard: a shell down the front of the shin, the knee cup over the kneecap, a wing round each side and
      // the calf open behind; up over the knee onto the thigh
      { name: 'shin', on: 'leg', y0: 0.62, y1: 0.17,
        base: [[0.17, 0.004], [0.6, 0.004]],
        front: [[0.17, 0.01], [0.24, 0.018], [0.42, 0.02], [0.46, 0.036], [0.5, 0.046], [0.54, 0.038], [0.58, 0.018], [0.62, 0.006]],
        out: [[0.17, 0.006], [0.44, 0.01], [0.5, 0.02], [0.56, 0.012], [0.62, 0.004]],
        inn: [[0.17, 0.004], [0.44, 0.008], [0.5, 0.014], [0.56, 0.008], [0.62, 0.002]] },
      // the pants' thigh guard, front and outside, and its hip plate
      { name: 'thigh', on: 'leg', y0: 0.92, y1: 0.6,
        base: [[0.6, 0.006], [0.92, 0.008]],
        front: [[0.6, 0.012], [0.66, 0.026], [0.82, 0.03], [0.9, 0.018]],
        out: [[0.6, 0.012], [0.7, 0.026], [0.84, 0.036], [0.92, 0.03]],
        back: [[0.6, 0.004], [0.8, 0.008], [0.92, 0.012]] },
      // the hip and kidney plates and the tailbone guard, round the waist under the pants' shell
      { name: 'hip', on: 'torso', y0: 1.09, y1: 0.88,
        base: [[0.88, 0.008], [1.09, 0.008]],
        out: [[0.88, 0.03], [0.96, 0.036], [1.06, 0.022], [1.09, 0.01]],
        back: [[0.88, 0.024], [0.96, 0.03], [1.04, 0.03], [1.09, 0.016]],
        front: [[0.88, 0.006], [1.09, 0.008]] },
      // the shoulder pads' chest and back plates, the sternum guard, and the shoulders squared off on top
      { name: 'chest', on: 'torso', y0: 1.45, y1: 1.12,
        base: [[1.12, 0.004], [1.2, 0.01], [1.45, 0.012]],
        front: [[1.12, 0.0], [1.18, 0.016], [1.36, 0.02], [1.45, 0.008]],
        back: [[1.12, 0.0], [1.18, 0.018], [1.36, 0.028], [1.45, 0.012]],
        out: [[1.12, 0.0], [1.22, 0.01], [1.32, 0.014], [1.38, 0.028], [1.45, 0.032]] },
      // the shoulder caps over the deltoids, and the bicep guard under them
      { name: 'cap', on: 'arm', y0: 1.44, y1: 1.2,
        base: [[1.2, 0.006], [1.27, 0.02], [1.33, 0.032], [1.44, 0.03]],
        out: [[1.2, 0.0], [1.3, 0.008], [1.44, 0.01]] },
      // the elbow pad: its cup behind the point of the elbow, the forearm guard below it
      { name: 'elbow', on: 'arm', y0: 1.2, y1: 0.95,
        base: [[0.95, 0.006], [1.02, 0.01], [1.2, 0.008]],
        back: [[0.95, 0.0], [1.04, 0.016], [1.09, 0.034], [1.13, 0.032], [1.18, 0.012], [1.2, 0.004]],
        out: [[0.95, 0.002], [1.06, 0.008], [1.12, 0.012], [1.2, 0.004]] },
    ],
    sock: { top: 0.68, foot: 0.17, ease: 0.0025, hug: 0.85 },
    skate: { collar: 0.215, ice: -0.074 },
    glove: { k: 1.24, cuff: [0.83, 0.985], back: true },
    hat: 'shell',
  },
});
export const FIGURE_KIT_NAMES = Object.freeze(Object.keys(FIGURE_KITS));

// A table's value at `y`: straight between its rows, held past its ends. A missing table is 0.
export function kitTab(T, y) {
  if (!T || !T.length) return 0;
  if (y <= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) if (y <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i]; return va + ((vb - va) * (y - a)) / (b - a); }
  return T[T.length - 1][1];
}
