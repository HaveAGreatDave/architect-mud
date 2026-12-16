// A baked figure standing in a building's model: a statue too curved for boxes and drums. The bake
// (client/shared/hephaestus-statue.js, written by tools/mesh-gen/statues/) holds its corners, the
// full sculpture's normals and how much open sky each corner has; this lays it down through
// glass/block-kit.js in the block's own coordinates.
//
// ⚠ IT'S MASS, SO IT HAS A SHAPE. `gl:mesh` holds every solid face inside the captured shape, and the
// shape is also the far view, the shadow and what a pilot hits, so `hull` is a few boxes that hold
// the whole figure. A face outside them fails the gate.
// ⚠ ITS NORMALS AND OCCLUSION ARE ITS OWN (`vn`, `ownAO`), so gl/context.js lights it smooth and
// gl/world.js doesn't work its shade out from the hull it stands inside.
import { MESH_SINK, SHAPE_SINK, faceYaw, materialIdOf } from '../windshield.js';

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const decoded = new Map();

// { POS, NORMAL, SKY, FACE, PAINTS } of a bake → its faces: { paint, v: [[f, g, h, nf, ng, nh, sky]] }
export function sculptureFaces(bake) {
  let faces = decoded.get(bake.POS);
  if (faces) return faces;
  const p = new Int16Array(bytes(bake.POS).buffer), n = new Int8Array(bytes(bake.NORMAL).buffer), s = bytes(bake.SKY), f = new Uint16Array(bytes(bake.FACE).buffer);
  faces = [];
  for (let i = 0; i < f.length; i += 5) {
    const v = [];
    for (let k = 1; k < 5; k++) {
      const q = f[i + k];
      if (q === 65535) continue;
      v.push([p[q * 3] / 8000, p[q * 3 + 1] / 8000, p[q * 3 + 2] / 8000, n[q * 3] / 127, n[q * 3 + 1] / 127, n[q * 3 + 2] / 127, s[q] / 255]);
    }
    faces.push({ paint: bake.PAINTS[f[i]], v });
  }
  decoded.set(bake.POS, faces);
  return faces;
}

// `at` is { u, v, z, k }: where its foot stands in block coordinates and its scale, facing north.
// `paints[name]` is { c: [r, g, b], fam }. One colour a paint: a face carries a single colour, so anything
// that varied over the figure would draw its triangles.
// `hull` is boxes [f0, f1, g0, g1, h0, h1] in the bake's own frame.
export function sculpture(K, bake, at, paints, hull, E) {
  const F = (f, g) => K.P(at.u - g * at.k, at.v - f * at.k);   // forward is north, his left is west
  if (SHAPE_SINK) {
    for (const [f0, f1, g0, g1, h0, h1] of hull) {
      const [x, y] = F((f0 + f1) / 2, (g0 + g1) / 2), [hx, hy] = K.Lr((g1 - g0) / 2 * at.k, (f1 - f0) / 2 * at.k).map(Math.abs);
      SHAPE_SINK.push({ kind: 'box', dx: x, dy: y, hwRaw: hx, fdRaw: hy, wz0: at.z + h0 * at.k, wz1: at.z + h1 * at.k, pal: 'ty_hf_bronze', roof: true, yaw: faceYaw(E) });
    }
    return;
  }
  if (!MESH_SINK) return;
  const O = F(0, 0), A = F(1, 0), B = F(0, 1), kk = at.k;
  const fx = (A[0] - O[0]) / kk, fy = (A[1] - O[1]) / kk, gx = (B[0] - O[0]) / kk, gy = (B[1] - O[1]) / kk;
  const flip = fx * gy - fy * gx < 0;   // whether world x, y turn the other way from the bake's f, g
  const dusk = Math.max(0, Math.min(1, +K.night || 0));
  for (const face of sculptureFaces(bake)) {
    const t = paints[face.paint], vs = flip ? face.v.slice().reverse() : face.v;
    // a pale face keeps its colour too brightly after dark, so it comes down with the light (coliseum.js `asMass`)
    const lum = (0.299 * t.c[0] + 0.587 * t.c[1] + 0.114 * t.c[2]) / 255, dim = lum > 0.42 ? 1 - 0.55 * dusk : 1;
    const c = t.c.map((x) => Math.round(x * dim));
    const p = vs.map(([f, g, h]) => [O[0] + (f * fx + g * gx) * kk, O[1] + (f * fy + g * gy) * kk, at.z + h * kk]);
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    MESH_SINK.push({
      kind: 'roof', seed: 0, rgbOverride: c, alpha: 1, flat: 2, matId: materialIdOf(t.fam), p, n: [nx / l, ny / l, nz / l],
      vn: vs.map(([, , , nf, ng, nh]) => [nf * fx + ng * gx, nf * fy + ng * gy, nh]), ownAO: vs.map((q) => 0.3 + 0.7 * q[6]),
    });
  }
}
