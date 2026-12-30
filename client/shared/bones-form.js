// BONES: the skull and the skeleton the Wildblood hang on things, as numbers. No drawing here.
//
// glass/scrap-kit.js builds them on the Thornwarren's buildings and in its cages, and
// scripts/shapes/concepts/wildblood-column.mjs builds the same ones on the convoy, so a skull is one shape wherever
// it hangs. Change it here, then re-bake GLASS Lite and rebuild the convoy's meshes.
//
// A skull is half a face, mirrored: [across, forward, up, how much light gets there], in halves of its width. Both
// forms have the same points by the same names, so one list of faces does for a person and for a dog.

export const SKULL_FORMS = {
  // A person's, with the jaw hanging. `upper` and `lower` are the teeth: [across, forward, length, width], F the fang.
  person: {
    pts: {
      cr: [0, -0.1, 1.62, 1], cs: [0.46, -0.14, 1.5, 1], ct: [0.8, -0.2, 1.1, 0.92],                                   // the dome
      bk: [0, -1, 1.15, 0.9], bs: [0.58, -0.86, 1, 0.9], bl: [0.58, -0.76, 0.36, 0.5], bd: [0, -0.9, 0.32, 0.5],       // the back of it
      fc: [0, 0.62, 1.38, 1], fs: [0.47, 0.5, 1.32, 1],                                                                // the forehead
      bc: [0, 0.88, 0.96, 0.8], bi: [0.1, 1, 0.86, 0.85], bm: [0.46, 1.03, 1.1, 1], bo: [0.8, 0.66, 1.1, 0.9],         // the brow: low in the middle, out over the eyes
      tp: [0.66, 0.2, 0.7, 0.42], so: [0.78, 0.62, 0.72, 0.75], sl: [0.6, 0.84, 0.44, 0.75], si: [0.19, 0.95, 0.5, 0.6], // the temple, and the rest of the socket
      nc: [0, 1.04, 0.72, 0.7], nt: [0.07, 1.02, 0.66, 0.7], no: [0.2, 0.98, 0.22, 0.65], nb: [0, 1.07, 0.18, 0.75],   // round the nose
      zo: [0.95, 0.46, 0.6, 1], zl: [0.87, 0.42, 0.34, 0.6], zi: [0.52, 0.84, 0.12, 0.6],                              // the cheekbone, standing out
      gc: [0, 1.11, -0.02, 0.8], gm: [0.29, 1.04, -0.02, 0.75], gs: [0.48, 0.68, 0, 0.42],                             // the gums
      jh: [0.74, -0.08, 0.34, 0.45], ju: [0.68, 0.32, 0.26, 0.4], ja: [0.64, 0.14, -0.66, 0.7], jt: [0.52, 0.36, -0.52, 0.6], // the jaw, hanging
      jm: [0.4, 0.76, -0.98, 0.8], jn: [0.36, 0.8, -0.7, 0.7], jc: [0, 1.06, -1.08, 0.85], jd: [0, 1.02, -0.72, 0.75],
    },
    upper: [[0.075, 1.09, 0.26, 0.13], [0.21, 1.06, 0.25, 0.12], [0.335, 0.98, 'F', 0.13], [0.43, 0.84, 0.22, 0.11]],
    lower: [[0.07, 1, 0.2, 0.12], [0.2, 0.97, 0.22, 0.11], [0.32, 0.86, 'F', 0.12]],
    gumUp: 0.02, gumLow: -0.7, fang: 0.34, nose: [0, 0.62, 0.46], throat: [0.46, 0.5, 0.1, 0.4, -0.74], pit: 0.5,
  },
  // The biggest dog there ever was: a crest, a long muzzle and the jaw dropped off it.
  dog: {
    pts: {
      cr: [0, -0.1, 1.72, 1], cs: [0.4, -0.12, 1.42, 1], ct: [0.72, -0.15, 1, 0.92],
      bk: [0, -1.2, 1.5, 0.95], bs: [0.5, -0.9, 0.95, 0.9], bl: [0.62, -0.7, 0.35, 0.5], bd: [0, -0.95, 0.3, 0.5],
      fc: [0, 0.58, 1.34, 1], fs: [0.42, 0.48, 1.36, 1],
      bc: [0, 1, 1, 0.8], bi: [0.22, 1.05, 0.94, 0.85], bm: [0.58, 0.88, 1.24, 1], bo: [0.88, 0.5, 1.06, 0.9],
      tp: [0.66, 0.1, 0.64, 0.42], so: [0.88, 0.46, 0.62, 0.75], sl: [0.68, 0.92, 0.46, 0.75], si: [0.32, 1.14, 0.6, 0.6],
      nc: [0, 2.3, 0.74, 0.75], nt: [0.17, 2.34, 0.68, 0.75], no: [0.27, 2.5, 0.36, 0.7], nb: [0, 2.62, 0.3, 0.75],
      zo: [1.1, 0.34, 0.54, 1], zl: [1, 0.28, 0.26, 0.6], zi: [0.58, 1.04, 0.1, 0.6],
      gc: [0, 2.7, 0.04, 0.8], gm: [0.37, 2.46, 0.02, 0.75], gs: [0.6, 0.8, -0.06, 0.42],
      jh: [0.8, -0.24, 0.34, 0.45], ju: [0.74, 0.2, 0.2, 0.4], ja: [0.7, -0.02, -0.72, 0.7], jt: [0.56, 0.34, -0.56, 0.6],
      jm: [0.37, 1.86, -1.24, 0.8], jn: [0.34, 1.86, -1, 0.7], jc: [0, 2.36, -1.3, 0.85], jd: [0, 2.32, -1.04, 0.75],
    },
    upper: [[0.08, 2.66, 0.22, 0.11], [0.2, 2.6, 0.24, 0.11], [0.35, 2.44, 'F', 0.2], [0.42, 2.06, 0.26, 0.14], [0.46, 1.74, 0.32, 0.18], [0.51, 1.4, 0.38, 0.22], [0.56, 1.06, 0.26, 0.18]],
    lower: [[0.08, 2.24, 0.2, 0.1], [0.24, 2.1, 'F', 0.18], [0.37, 1.7, 0.24, 0.14], [0.42, 1.36, 0.28, 0.17], [0.47, 1.02, 0.3, 0.18]],
    gumUp: 0.02, gumLow: -1, lowRise: 0.28, fang: 0.86, nose: [0, 1.9, 0.5], throat: [0.5, 0.7, 0, 0.46, -0.8], pit: 0.42,
    horns: [[0.44, -0.3, 1.2], [1.2, -0.7, 1.3], [1.7, -1.5, 1.9], [1.3, -1.7, 3.1]],
  },
};
// The faces of half a skull by its points' names, and what each is: bone, stain (bone the damp got to), or dark.
export const SKULL_FACES = [
  ['bone', 'cr', 'cs', 'fs', 'fc'], ['bone', 'cs', 'ct', 'bo', 'fs'], ['bone', 'cr', 'bk', 'bs', 'cs'], ['bone', 'cs', 'bs', 'ct'],
  ['stain', 'bs', 'bl', 'tp', 'ct'], ['stain', 'bk', 'bd', 'bl', 'bs'],
  ['bone', 'fc', 'fs', 'bm', 'bi', 'bc'], ['bone', 'fs', 'bo', 'bm'], ['stain', 'ct', 'tp', 'so', 'bo'],
  ['bone', 'bc', 'bi', 'nt', 'nc'], ['stain', 'bi', 'si', 'nt'], ['stain', 'nt', 'si', 'no'], ['bone', 'si', 'sl', 'zi', 'no'],
  ['bone', 'so', 'zo', 'sl'], ['bone', 'zo', 'zl', 'zi', 'sl'], ['stain', 'tp', 'zl', 'zo', 'so'],
  ['bone', 'nb', 'no', 'gm', 'gc'], ['bone', 'no', 'zi', 'gm'], ['stain', 'zi', 'gs', 'gm'], ['dark', 'tp', 'bl', 'gs', 'zl'],
];
// The lower jaw's, for a skull that still has it. `inner` is the floor of it, seen from over the teeth.
export const JAW_FACES = [
  ['stain', 'jh', 'ja', 'jt', 'ju'], ['bone', 'ja', 'jm', 'jn', 'jt'], ['bone', 'jm', 'jc', 'jd', 'jn'], ['stain', 'jm', 'ja', 'jc'], ['dark', 'gs', 'jn', 'jt', 'ju'],
];
export const SOCKET_RIM = ['bi', 'bm', 'bo', 'so', 'sl', 'si'];

// How they stopped. Metres for somebody 1.7 m tall in a cage 1.1 across, facing +y: the hips, the back, the chest, the
// neck, then shoulder, elbow, wrist, knee and ankle a side. `head` is [turned, nodded back, tipped over].
export const POSES = [
  // sat down against the bars with a knee up
  () => ({ pel: [0, -0.28, 0.12], sp: [0, -0.38, 0.32], ch: [0.01, -0.36, 0.52], nk: [0.02, -0.28, 0.66], sk: [0.05, -0.17, 0.64], head: [0.25, -0.85, 0.3],
    shL: [-0.17, -0.33, 0.56], eL: [-0.31, -0.12, 0.36], wL: [-0.18, 0.1, 0.5], shR: [0.18, -0.33, 0.55], eR: [0.33, -0.2, 0.32], wR: [0.33, 0.03, 0.1],
    kL: [-0.15, 0.1, 0.48], aL: [-0.17, 0.3, 0.08], kR: [0.2, 0.12, 0.16], aR: [0.24, 0.42, 0.06] }),
  // hung up by the wrists, and never let down
  ({ top }) => ({ irons: 1, pel: [0, 0, top - 1.16], sp: [0, -0.04, top - 0.92], ch: [0, -0.02, top - 0.72], nk: [0, 0.03, top - 0.57], sk: [0.02, 0.15, top - 0.66], head: [0.2, -1, 0.25],
    shL: [-0.17, 0, top - 0.62], eL: [-0.27, 0.02, top - 0.38], wL: [-0.2, 0, top - 0.16], shR: [0.17, 0, top - 0.6], eR: [0.26, 0.03, top - 0.37], wR: [0.2, 0, top - 0.16],
    kL: [-0.11, 0.2, top - 1.54], aL: [-0.13, 0.02, top - 1.9], kR: [0.1, 0.1, top - 1.6], aR: [0.15, -0.14, top - 1.92], toes: [0, 0.4, -1] }),
  // on their knees with a bar in each hand and their face between them, shouting
  ({ bar, front: f }) => ({ pel: [0, -0.04 + f, 0.42], sp: [0, 0, 0.64].map((v, i) => v + (i === 1 ? f : 0)), ch: [0, 0.1 + f, 0.84], nk: [0, 0.22 + f, 0.98], sk: [0, 0.38 + f, 1], head: [0, 0.22, 0.12],
    shL: [-0.17, 0.13 + f, 0.88], eL: [-0.36, 0.2 + f, 0.68], wL: bar(-1, 0.98), shR: [0.17, 0.13 + f, 0.88], eR: [0.37, 0.18 + f, 0.72], wR: bar(1, 1.12),
    kL: [-0.15, 0.24 + f, 0.08], aL: [-0.17, -0.22 + f, 0.07], kR: [0.16, 0.22 + f, 0.08], aR: [0.18, -0.26 + f, 0.07], toes: [0, -1, 0] }),
  // slid down the bars with one arm as far out as it went
  ({ bar, front: f }) => ({ pel: [-0.1, -0.16 + f, 0.12], sp: [-0.06, 0.02 + f, 0.28], ch: [-0.02, 0.16 + f, 0.44], nk: [0.02, 0.27 + f, 0.56], sk: [0, 0.33 + f, 0.66], head: [-0.4, -0.35, 0.6],
    shL: [-0.18, 0.18 + f, 0.45], eL: [-0.36, 0.26 + f, 0.26], wL: bar(-1, 0.42), shR: [0.15, 0.27 + f, 0.5], eR: [0.15, 0.56 + f, 0.44], wR: [0.08, 0.84 + f, 0.5],
    kL: [-0.4, 0.06 + f, 0.2], aL: [-0.34, -0.34 + f, 0.06], kR: [0.27, -0.12 + f, 0.26], aR: [0.12, -0.46 + f, 0.06] }),
  // curled up on the floor with their arms over their head
  () => ({ pel: [0.24, -0.2, 0.12], sp: [0.06, -0.34, 0.13], ch: [-0.12, -0.32, 0.14], nk: [-0.25, -0.2, 0.15], sk: [-0.27, -0.06, 0.13], head: [0.5, -0.2, 1.35],
    shL: [-0.16, -0.24, 0.27], eL: [-0.12, 0.06, 0.32], wL: [-0.36, 0.04, 0.3], shR: [-0.18, -0.24, 0.06], eR: [-0.04, 0.06, 0.05], wR: [-0.24, 0.2, 0.07],
    kL: [0.06, 0.2, 0.24], aL: [0.36, 0.02, 0.16], kR: [0.1, 0.24, 0.08], aR: [0.42, 0.1, 0.06] }),
  // sat with their legs out through the bars and their head back
  ({ front: f }) => ({ pel: [0, 0.14 + f, 0.12], sp: [0, 0.04 + f, 0.32], ch: [0, -0.08 + f, 0.5], nk: [0, -0.18 + f, 0.62], sk: [0.02, -0.3 + f, 0.68], head: [0.15, 1.05, 0.15],
    shL: [-0.17, -0.1 + f, 0.54], eL: [-0.34, -0.14 + f, 0.3], wL: [-0.4, 0.04 + f, 0.08], shR: [0.17, -0.1 + f, 0.54], eR: [0.36, -0.04 + f, 0.34], wR: [0.3, 0.2 + f, 0.14],
    kL: [-0.12, 0.6 + f, 0.14], aL: [-0.14, 0.62 + f, -0.3], kR: [0.13, 0.58 + f, 0.16], aR: [0.17, 0.66 + f, -0.26], toes: [0, 0.5, -1] }),
  // up on their feet and climbing, with their head thrown back
  ({ bar, front: f }) => ({ pel: [0, 0.08 + f, 0.92], sp: [0, 0.06 + f, 1.12], ch: [0, 0.13 + f, 1.32], nk: [0, 0.2 + f, 1.46], sk: [0.01, 0.2 + f, 1.55], head: [0.1, 0.8, 0.12],
    shL: [-0.17, 0.14 + f, 1.41], eL: [-0.37, 0.18 + f, 1.6], wL: bar(-1, 1.86), shR: [0.17, 0.14 + f, 1.4], eR: [0.36, 0.22 + f, 1.5], wR: bar(1, 1.68),
    kL: [-0.16, 0.26 + f, 0.56], aL: [-0.17, 0.06 + f, 0.18], kR: [0.15, 0.2 + f, 0.5], aR: [0.2, -0.04 + f, 0.08] }),
  // stood where they wedged themselves, head and an arm hanging out between the bars
  ({ bar, front: f }) => ({ pel: [0.06, -0.02 + f, 0.86], sp: [0.03, 0.05 + f, 1.05], ch: [-0.01, 0.17 + f, 1.23], nk: [-0.05, 0.32 + f, 1.32], sk: [-0.07, 0.5 + f, 1.28], head: [-0.15, -0.75, 0.4],
    shL: [-0.2, 0.22 + f, 1.32], eL: [-0.31, 0.54 + f, 1.14], wL: [-0.27, 0.7 + f, 0.88], shR: [0.15, 0.2 + f, 1.31], eR: [0.36, 0.1 + f, 1.1], wR: bar(1, 0.92),
    kL: [-0.09, 0.2 + f, 0.46], aL: [-0.14, -0.05 + f, 0.07], kR: [0.17, 0.2 + f, 0.45], aR: [0.2, -0.02 + f, 0.07] }),
];
