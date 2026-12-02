// ITEM MODELS: a small library of plain carried things, drawn into a ballpark-mesh batch so the Archideck studio
// (card-photo.js archiShoot, `subject.kind: 'item'`) can photograph them: the starter gear bag's reveal
// (panels/gearbag.js) shows each piece this way. A model is a generic shape (a bat, a helmet, a can), never a
// particular item: the server names the shape for an item, and an unknown shape falls back to a plain box.
//
// Metres, standing on the floor at the origin, front toward +z. Each builder returns the size the studio frames by:
// [half width, height, half depth, base].

import { grid, ellipsoid, cylinder, box, lin, MAT } from './ballpark-mesh.js';

const C = (h) => lin(h);
const TAU = Math.PI * 2;

// a turned shape up the y axis: `prof` [[y, r]] from the bottom
function turned(b, prof, col, mat, at = [0, 0, 0], segs = 18) {
  grid(b, prof.length, segs, (i, j) => {
    const [y, r] = prof[i], a = (j / segs) * TAU;
    return [at[0] + Math.sin(a) * r, at[1] + y, at[2] + Math.cos(a) * r];
  }, { col, mat, centre: [at[0], at[1] + prof[prof.length >> 1][0], at[2]] });
}

const MODELS = {
  // an aluminium bat stood on its knob, the barrel up
  bat(b) {
    turned(b, [[0, 0.001], [0.004, 0.026], [0.014, 0.026], [0.02, 0.014], [0.28, 0.0135]], C('#1c1c20'), MAT.MATTE);
    turned(b, [[0.28, 0.0135], [0.42, 0.016], [0.58, 0.03], [0.62, 0.0335], [0.82, 0.0335], [0.835, 0.03], [0.84, 0.001]], C('#c8ccd2'), MAT.METAL);
    // a band of paint round the barrel
    turned(b, [[0.66, 0.0338], [0.7, 0.0338]], C('#b8342a'), MAT.MATTE);
    return [0.04, 0.84, 0.04, 0];
  },
  // a football helmet: a dome, a face mask of three bars and its two side posts
  helmet(b) {
    const rows = 12, segs = 22;
    grid(b, rows, segs, (i, j) => {
      const th = (i / (rows - 1)) * Math.PI * 0.56, ph = (j / segs) * TAU;
      return [Math.sin(th) * Math.sin(ph) * 0.13, 0.04 + Math.cos(th) * 0.17, Math.sin(th) * Math.cos(ph) * 0.15];
    }, { col: C('#b8302a'), mat: MAT.MATTE, centre: [0, 0.08, 0] });
    turned(b, [[0.0, 0.13], [0.04, 0.132]], C('#24242a'), MAT.MATTE);
    for (const [y, z] of [[0.03, 0.17], [0.07, 0.175], [0.11, 0.17]]) box(b, [0, y, z], [0.11, 0.006, 0.006], 0, C('#e8e8ea'), MAT.METAL);
    for (const s of [-1, 1]) box(b, [s * 0.11, 0.07, 0.15], [0.006, 0.05, 0.02], 0, C('#e8e8ea'), MAT.METAL);
    box(b, [0, 0.07, 0.175], [0.006, 0.045, 0.006], 0, C('#e8e8ea'), MAT.METAL);
    return [0.14, 0.24, 0.18, 0];
  },
  // a credit chip, a card stood on its long edge and leant back
  chip(b) {
    box(b, [0, 0.03, 0], [0.043, 0.027, 0.0016], 0, C('#2a3a5a'), MAT.MATTE);
    box(b, [-0.02, 0.034, 0.0018], [0.007, 0.006, 0.0004], 0, C('#d8b040'), MAT.METAL);
    box(b, [0.008, 0.016, 0.0018], [0.028, 0.002, 0.0004], 0, C('#9ab0d0'), MAT.MATTE);
    return [0.045, 0.058, 0.01, 0];
  },
  // vacuum rations, foil bricks in a stack
  ration(b) {
    for (let i = 0; i < 3; i++) box(b, [0.006 * (i % 2 ? 1 : -1), 0.021 + i * 0.042, 0], [0.07, 0.02, 0.045], i * 9 - 9, C(i % 2 ? '#a8acb0' : '#b8bcc0'), MAT.METAL);
    return [0.08, 0.126, 0.06, 0];
  },
  // a canteen: a flat round bottle, its cap and a strap ring
  canteen(b) {
    ellipsoid(b, [0, 0.11, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.1, 0.11, 0.045], 12, 20, C('#4a5a3a'), MAT.MATTE);
    cylinder(b, [0, 0.21, 0], 0.03, 0.018, C('#2a2a2c'), MAT.MATTE);
    turned(b, [[0.24, 0.02], [0.245, 0.001]], C('#2a2a2c'), MAT.MATTE);
    return [0.1, 0.245, 0.05, 0];
  },
  // a soft pouch with a spout
  pouch(b) {
    ellipsoid(b, [0, 0.08, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.065, 0.08, 0.022], 10, 18, C('#e8e2d0'), MAT.MATTE);
    box(b, [0, 0.08, 0.021], [0.04, 0.03, 0.002], 0, C('#3a8a5a'), MAT.MATTE);
    cylinder(b, [0, 0.155, 0], 0.025, 0.011, C('#d84a2a'), MAT.MATTE);
    return [0.07, 0.18, 0.03, 0];
  },
  // a drinks can
  can(b) {
    turned(b, [[0, 0.028], [0.008, 0.033], [0.11, 0.033], [0.12, 0.027], [0.121, 0.001]], C('#3ac83a'), MAT.MATTE);
    turned(b, [[0.112, 0.0315], [0.118, 0.028]], C('#c8ccd0'), MAT.METAL);
    turned(b, [[0.04, 0.0333], [0.07, 0.0333]], C('#1a1a20'), MAT.MATTE);
    return [0.034, 0.121, 0.034, 0];
  },
  box(b) {
    box(b, [0, 0.06, 0], [0.08, 0.06, 0.06], 0, C('#8a7a5a'), MAT.MATTE);
    return [0.08, 0.12, 0.06, 0];
  },
};

export const ITEM_MODELS = Object.keys(MODELS);

/** Draw the model named `name` into batch `b`; returns [half width, height, half depth, base]. */
export function buildItemModel(b, name) {
  return (MODELS[name] || MODELS.box)(b);
}
