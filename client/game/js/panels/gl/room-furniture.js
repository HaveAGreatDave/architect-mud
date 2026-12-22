// ROOM · A PIECE MODELLED IN BLENDER (docs/proposals/blender-furniture.md). A furniture row with `flags.look.model`
// is drawn from its baked mesh (client/shared/furniture-meshes.js) in place of its form, through the room kit like
// everything else in the room: lit by bake per corner, inked, outlined by the prompt, built in the room worker.
//
// ⚠ THE LOOK STILL COMES FROM DATA (gl/room-mesh.js rule). A slot material takes the piece's own colours, picked off
// its seed by drawPiece (fab, wood, enamel, plastic, steel) or here (leather), and its wear tires them, so one model
// comes in every colour. A fixed material keeps the colour it was modelled in.
// ⚠ IT'S SCALED TO THE PIECE, NOT THE OTHER WAY ROUND. The layout gives the piece the model's own size (room-layout.js
// dimsOf), in the room's units; `look.dims` stretches it. Normals go through the inverse of that stretch.
// Pure: batches through the kit, no GL.

import { MAT } from './ballpark-mesh.js';
import { FURNITURE_MESHES } from '../../../../shared/furniture-meshes.js';
import { decodeFurniture } from '../../../../shared/furniture-model.js';

const { CLOTH, LEATHER, GLOSS, SATIN, METAL, MATTE } = MAT;
const SURF = { matte: MATTE, satin: SATIN, gloss: GLOSS, metal: METAL };
const LEATHERS = ['#7a2a24', '#2a2a2e', '#5a3a2a', '#3a2a20'];

export const furnitureMesh = (id) => (typeof id === 'string' && Object.hasOwn(FURNITURE_MESHES, id) ? FURNITURE_MESHES[id] : null);

// Draws piece `p` from its model into kit K in the piece's frame F (room-kit.js frame). `c` is what drawPiece picked
// for it: { fab, wood, enamel, plastic, steel, tired, pick, T (ROOM_TEXTURES), LAMP }. False if it has no model.
export function drawModelPiece(K, F, p, c) {
  const m = furnitureMesh(p.model);
  if (!m) return false;
  const g = decodeFurniture(m), { P, N } = F;
  const sx = p.w / m.dims[0], sy = p.h / m.dims[2], sz = p.d / m.dims[1];
  // each slot as a batch, a colour, a surface and the metres one repeat of its texture covers (none: solid)
  const tex = (o, k, surf) => (o && typeof o === 'object' && c.T[o.t] ? { b: K.TB(o.t), col: K.C(o.c || '#ffffff', k), surf, t: c.T[o.t] } : { b: K.solid, col: K.C(typeof o === 'string' ? o : o?.c || '#888888', k), surf, t: 0 });
  const looks = m.slots.map((s) => {
    if (s.lamp) { const k = K.lampOn ? 2.2 : 0.6; return { b: K.solid, col: K.C(s.lamp, k), surf: c.LAMP, t: 0, raw: k >= 1.25 }; }
    if (s.rgb) return tex(s.rgb, c.tired(1), SURF[s.surf] ?? MATTE);
    switch (s.slot) {
      case 'fabric': return tex(c.fab, c.tired(1), CLOTH);
      case 'wood': return tex(c.wood, c.tired(0.95), SATIN);
      case 'leather': return tex(c.pick(LEATHERS), c.tired(0.95), LEATHER);
      case 'enamel': return tex(c.enamel, c.tired(1), GLOSS);
      case 'plastic': return tex(c.plastic, c.tired(1), SATIN);
      case 'steel': return tex(c.steel, c.tired(0.95), METAL);
      default: return tex('#888888', 1, MATTE);
    }
  });
  // the kit's winding is cross(b - a, c - a) along the face's outward normal in the room's (u, v, y); the model's is the
  // same in its own frame, and the frame is one turn and a mirror for every triangle, so whether it turns over is asked once
  const o = P(0, 0, 0), ex = P(1, 0, 0), ey = P(0, 1, 0), ez = P(0, 0, 1);
  const d1 = [ex[0] - o[0], ex[1] - o[1], ex[2] - o[2]], d2 = [ey[0] - o[0], ey[1] - o[1], ey[2] - o[2]], dn = [ez[0] - o[0], ez[1] - o[1], ez[2] - o[2]];
  const swap = (d1[1] * d2[2] - d1[2] * d2[1]) * dn[0] + (d1[2] * d2[0] - d1[0] * d2[2]) * dn[1] + (d1[0] * d2[1] - d1[1] * d2[0]) * dn[2] < 0;
  const pos = g.pos, nor = g.nor, T = g.tri, M = g.mat;
  const pt = (i) => [pos[i * 3] * sx, pos[i * 3 + 1] * sy, pos[i * 3 + 2] * sz];
  const nm = (i) => { const x = nor[i * 3] / sx, y = nor[i * 3 + 1] / sy, z = nor[i * 3 + 2] / sz, l = Math.hypot(x, y, z) || 1; return N(x / l, y / l, z / l); };
  for (let f = 0; f < T.length; f += 3) {
    const L = looks[M[f / 3]], ids = swap ? [T[f], T[f + 2], T[f + 1]] : [T[f], T[f + 1], T[f + 2]];
    const q = ids.map(pt);
    let uvs = null;
    if (L.t) {
      // the texture laid on along the face's main axis, in the piece's own metres
      const a = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], b = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      const n = [Math.abs(a[1] * b[2] - a[2] * b[1]), Math.abs(a[2] * b[0] - a[0] * b[2]), Math.abs(a[0] * b[1] - a[1] * b[0])];
      const ax = n[0] > n[1] ? (n[0] > n[2] ? 0 : 2) : n[1] > n[2] ? 1 : 2;
      uvs = q.map((v) => (ax === 0 ? [v[2] / L.t, v[1] / L.t] : ax === 1 ? [v[0] / L.t, v[2] / L.t] : [v[0] / L.t, v[1] / L.t]));
    }
    K.tri(L.b, q.map((v) => P(v[0], v[1], v[2])), ids.map(nm), L.col, L.surf, uvs, !!L.raw);
  }
  return true;
}
