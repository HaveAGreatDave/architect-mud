// THE STREET HEAD'S SCULPTS, AS MORPHS OF ONE MESH.
//
// The crowd draws every head at a level from one mesh (actor-head.js headMesh(lv), the plain `real`
// style), instanced. The close-up figure draws a person's own sculpted head (SCULPT_HEADS at their
// body's weight, weightedFace), so the jaw, chin and nose changed shape as somebody walked up. Every
// sculpt has the plain head's vertices and triangles at each level, so the crowd can wear the
// person's head with no triangles added: this table holds how far each vertex moves, and its normal,
// for each head at three weights, and gl/actors.js's head shader adds them by gl_VertexID.
//
// Rows, each one texel a vertex (RGBA, xyz used): row ((head * 4 + a) * 2) is the position's offset
// and the next row the normal's, with `a` 0 for no weight and 1, 2, 3 for weights 0, 0.5 and 1. A
// weight between two of those is the straight blend of the pair, as weightedFace blends its numbers.
// The neck keeps the plain head's (the sculpted neck is thicker, and the crowd's collars are cut for
// the plain one), and so does the crown, which no sculpt moves, so the hair shells still fit.
// A MORPHEX face tune isn't carried.

import { headMesh, weightedFace, SCULPT_HEADS, HEAD_FEAT } from './actor-head.js';
import { faceLeaned } from './form-normals.js';

export const MORPH_WEIGHTS = [null, 0, 0.5, 1];
const _tables = new Map();

// { data, w, rows } for a level: a Float32Array of w * rows RGBA texels. Built whole on the spot; the
// game builds it a head at a time instead (headMorphBuilder), since the finest level is about 250 ms.
export function headMorphTable(lv) {
  const B = headMorphBuilder(lv);
  while (!B.step());
  return B.table;
}
// A builder that adds one head a step(); step() is true once the table is whole (and then `table` is set).
export function headMorphBuilder(lv) {
  const done = _tables.get(lv);
  if (done) return { step: () => true, table: done };
  const base = headMesh(lv), bN = faceLeaned(base), nv = base.P.length / 3;
  const rows = SCULPT_HEADS.length * MORPH_WEIGHTS.length * 2, data = new Float32Array(nv * rows * 4);
  let h = 0;
  const B = { table: null, step() {
    if (B.table) return true;
    const style = SCULPT_HEADS[h];
    MORPH_WEIGHTS.forEach((wt, a) => {
      const m = headMesh(lv, weightedFace(style, wt)), mN = faceLeaned(m);
      if (m.P.length !== base.P.length) throw new Error(`head-morph: ${style} at level ${lv} has ${m.P.length / 3} vertices, not ${nv}`);
      const rp = ((h * MORPH_WEIGHTS.length + a) * 2) * nv * 4, rn = rp + nv * 4;
      for (let v = 0; v < nv; v++) {
        if (base.F[v] === HEAD_FEAT.neck) continue;
        for (let k = 0; k < 3; k++) {
          data[rp + v * 4 + k] = m.P[v * 3 + k] - base.P[v * 3 + k];
          data[rn + v * 4 + k] = mN[v * 3 + k] - bN[v * 3 + k];
        }
      }
    });
    if (++h < SCULPT_HEADS.length) return false;
    B.table = { data, w: nv, rows };
    _tables.set(lv, B.table);
    return true;
  } };
  return B;
}

// The same sum the shader does, for the gate: the crowd head's vertex v for a head and weight.
export function morphedPoint(lv, head, weight, v) {
  const base = headMesh(lv), T = headMorphTable(lv), P = [base.P[v * 3], base.P[v * 3 + 1], base.P[v * 3 + 2]];
  if (!(head >= 0)) return P;
  let a0 = 0, a1 = 0, t = 0;
  if (weight !== null && weight !== undefined && weight >= 0) { if (weight < 0.5) { a0 = 1; a1 = 2; t = weight * 2; } else { a0 = 2; a1 = 3; t = (weight - 0.5) * 2; } }
  const at = (a) => ((head * MORPH_WEIGHTS.length + a) * 2) * T.w * 4 + v * 4;
  for (let k = 0; k < 3; k++) P[k] += T.data[at(a0) + k] * (1 - t) + T.data[at(a1) + k] * t;
  return P;
}
