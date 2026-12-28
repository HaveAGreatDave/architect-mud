// THE DRESSING KIT: a wall built from panels, for a building modelled in constants.
//
// A mass box puts one texture tile on each side, so a wall a whole tile (17.9 m) long is laid in bricks
// over a metre long, and nothing can be let into it: a window is a sheet stuck on the front. This lays the
// same wall in panels a few brick lengths across, round real openings, with trim that stands proud of it.
//
// Coordinates are the model's own (`F` and `W3`, as every arm gets them). `wall(nx, ny, at)` hands back a
// wall's own frame: `t` runs left to right along it as you stand outside looking at it, `z` is up, `d` is
// how far a thing stands off it (below 0, how far it's let in).
//
// ⚠ IT DRAWS INTO THE MESH AND NOWHERE ELSE. The arm still draws its mass boxes for the shape capture
// (collision, the distance LOD, the occluders), and leaves them out of the mesh where panels stand instead.
// ⚠ A FACE LET INTO THE MASS IS INSIDE THE SOLID the occlusion bake tests against, and would bake black, so
// those are marked `noAO` (gl/world.js bakeFaceAO).
// ⚠ A PANEL CARRIES ITS OWN NORMALS (`vn`), which is what keeps the chamfer off it. The chamfer belongs on a
// building's arrises, and a wall of panels would otherwise wear one round each.

import { FLAT_OFF, MESH_SINK, SHAPE_SINK, materialIdOf, rgb } from '../windshield.js';
import { flatOut } from './models/downtown.js';

// One brick panel, in tiles: 6 stretchers by 16 courses, so about 25 cm by 9 cm a brick.
const PANEL_T = 0.085, PANEL_Z = 0.08;

// `m` is a material: { lit, albedo } a colour lit as that family, { fill } a colour that holds (a lamp), or
// { lit: 'tile', fill } glass that reflects by day and lights by night if its night fill is brighter. ⚠ NOT
// 'glass': that family on a flat face is a tower's curtain wall, an office behind every pane, one in five lit.
export const tone = (m, k) => ({ ...m, albedo: m.albedo.map((c) => Math.min(255, c * k)) });

// `open` leaves every face's occlusion out: for a front the mass overhangs, where the whole of it would bake dark.
export function dressKit(ctx, cam, W3, seed, alpha, open = false) {
  const on = !SHAPE_SINK && (!!MESH_SINK || !FLAT_OFF);
  const O = W3(0, 0, 0);
  const world = (n) => {
    const D = W3(n[0], n[1], n[2]), x = D[0] - O[0], y = D[1] - O[1], z = D[2] - O[2], l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };

  // One flat face facing `out`. `deep` for one let into the mass.
  function put(pts, out, m, deep = false) {
    if (!on) return;
    const at = MESH_SINK ? MESH_SINK.length : 0;
    flatOut(ctx, cam, W3, pts, out, m.fill || rgb(m.albedo), alpha, m);
    if ((deep || open) && MESH_SINK && MESH_SINK.length > at) MESH_SINK[at].noAO = true;
  }
  // One textured face: four corners from the top left as seen from outside, `vn` a normal a corner where it curves.
  function skin(pts, out, pal, vn = null, deep = false) {
    if (!MESH_SINK || SHAPE_SINK) return;
    const n = world(out);
    MESH_SINK.push({ kind: 'wall', pal, seed, p: pts.map((p) => W3(p[0], p[1], p[2])), n, vn: vn ? vn.map(world) : [n, n, n, n], ...(deep || open ? { noAO: true } : {}) });
  }
  // A level textured face looking up: a coping, a plinth, a cap.
  function top(x0, x1, y0, y1, z, pal) {
    if (!MESH_SINK || SHAPE_SINK) return;
    MESH_SINK.push({ kind: 'roof', pal, seed: 0, p: [W3(x0, y0, z), W3(x1, y0, z), W3(x1, y1, z), W3(x0, y1, z)], n: [0, 0, 1], ...(open ? { noAO: true } : {}) });
  }
  // One curved lit face, a normal a corner.
  function bent(pts, out, m, vn) {
    if (!MESH_SINK || SHAPE_SINK) return;
    MESH_SINK.push({ kind: 'flat', seed: 0, flat: 2, matId: materialIdOf(m.lit), rgbOverride: m.albedo, alpha: 1, p: pts.map((p) => W3(p[0], p[1], p[2])), n: world(out), vn: vn.map(world), noAO: true });
  }
  // A box in the model's own axes, the faces named in `sides` out of n s w e t b (+y, -y, +x, -x, up, down).
  function box(x0, x1, y0, y1, z0, z1, m, sides = 'nswet') {
    if (!on) return;
    const f = (c, pts, out) => { if (sides.includes(c)) put(pts, out, m); };
    f('n', [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]);
    f('s', [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], [0, -1, 0]);
    f('w', [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]], [1, 0, 0]);
    f('e', [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]], [-1, 0, 0]);
    f('t', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
    f('b', [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1]);
  }

  // A wall facing (nx, ny), its plane `at` from the model's middle.
  function wall(nx, ny, at) {
    const out = [nx, ny, 0], right = [ny, -nx, 0], left = [-ny, nx, 0];
    const q = (t, z, d = 0) => [nx * (at + d) + ny * t, ny * (at + d) - nx * t, z];
    const rect = (t0, t1, z0, z1, m, d = 0, deep = false) => put([q(t0, z1, d), q(t1, z1, d), q(t1, z0, d), q(t0, z0, d)], out, m, deep);
    const poly = (pts, m, d = 0, deep = false) => put(pts.map(([t, z]) => q(t, z, d)), out, m, deep);
    // Masonry over t0..t1, z0..z1, in panels near a real brick's size; `pt` for a wider slab.
    const lay = (t0, t1, z0, z1, pal, d = 0, pt = PANEL_T) => {
      if (t1 - t0 < 1e-4 || z1 - z0 < 1e-4) return;
      const nt = Math.max(1, Math.round((t1 - t0) / pt)), nz = Math.max(1, Math.round((z1 - z0) / PANEL_Z));
      const st = (t1 - t0) / nt, sz = (z1 - z0) / nz;
      for (let i = 0; i < nt; i++) for (let j = 0; j < nz; j++) {
        const a = t0 + i * st, b = z0 + j * sz;
        skin([q(a, b + sz, d), q(a + st, b + sz, d), q(a + st, b, d), q(a, b, d)], out, pal);
      }
    };
    // The same round openings: [{ t0, t1, z: [[z0, z1], …] }], left to right, each a stack of holes.
    const layRound = (t0, t1, z0, z1, pal, holes, d = 0) => {
      let t = t0;
      for (const h of holes) {
        lay(t, h.t0, z0, z1, pal, d);
        let z = z0;
        for (const [a, b] of h.z) { lay(h.t0, h.t1, z, a, pal, d); z = b; }
        lay(h.t0, h.t1, z, z1, pal, d);
        t = h.t1;
      }
      lay(t, t1, z0, z1, pal, d);
    };
    // A box standing on the wall from d0 out to d1: its front, and whichever of l r t b you name.
    const bar = (t0, t1, z0, z1, d0, d1, m, sides = 'lrtb') => {
      if (!on) return;
      rect(t0, t1, z0, z1, m, d1);
      if (sides.includes('t')) put([q(t0, z1, d0), q(t1, z1, d0), q(t1, z1, d1), q(t0, z1, d1)], [0, 0, 1], m);
      if (sides.includes('b')) put([q(t0, z0, d0), q(t1, z0, d0), q(t1, z0, d1), q(t0, z0, d1)], [0, 0, -1], m);
      if (sides.includes('l')) put([q(t0, z1, d0), q(t0, z1, d1), q(t0, z0, d1), q(t0, z0, d0)], left, m);
      if (sides.includes('r')) put([q(t1, z1, d0), q(t1, z1, d1), q(t1, z0, d1), q(t1, z0, d0)], right, m);
    };
    // The top of a course from d0 out to d1, textured.
    const cap = (t0, t1, z, d0, d1, pal) => { const a = q(t0, z, d0), b = q(t1, z, d1); top(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), z, pal); };
    // The four sides of a hole let `depth` into the wall.
    const reveal = (t0, t1, z0, z1, depth, m, sides = 'lrtb') => {
      if (sides.includes('l')) put([q(t0, z1, -depth), q(t0, z1, 0), q(t0, z0, 0), q(t0, z0, -depth)], right, m, true);
      if (sides.includes('r')) put([q(t1, z1, -depth), q(t1, z1, 0), q(t1, z0, 0), q(t1, z0, -depth)], left, m, true);
      if (sides.includes('t')) put([q(t0, z1, -depth), q(t1, z1, -depth), q(t1, z1, 0), q(t0, z1, 0)], [0, 0, -1], m, true);
      if (sides.includes('b')) put([q(t0, z0, -depth), q(t1, z0, -depth), q(t1, z0, 0), q(t0, z0, 0)], [0, 0, 1], m, true);
    };
    // A window: the reveal, the glass at the back of it, its glazing bars, a surround and a sill. `cols` by
    // `rows` lights; `glass(i, j)` is one light's material, or give one for all of them.
    const glazed = (t0, t1, z0, z1, o) => {
      const { depth = 0.008, glass, cols = 1, rows = 1, bar: bm, stone, w = 0.004, edge = 0.009, sill = true } = o;
      reveal(t0, t1, z0, z1, depth, stone);
      const st = (t1 - t0) / cols, sz = (z1 - z0) / rows;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) rect(t0 + i * st, t0 + (i + 1) * st, z0 + j * sz, z0 + (j + 1) * sz, typeof glass === 'function' ? glass(i, j) : glass, -depth, true);
      const f = -depth + 0.002;
      for (let i = 0; i <= cols; i++) { const c = Math.min(t1 - w / 2, Math.max(t0 + w / 2, t0 + i * st)); rect(c - w / 2, c + w / 2, z0, z1, bm, f, true); }
      for (let j = 0; j <= rows; j++) { const c = Math.min(z1 - w / 2, Math.max(z0 + w / 2, z0 + j * sz)); rect(t0, t1, c - w / 2, c + w / 2, bm, f + 0.0005, true); }
      if (edge) {
        bar(t0 - edge, t0, z0, z1, 0, 0.004, stone, 'l'); bar(t1, t1 + edge, z0, z1, 0, 0.004, stone, 'r');
        bar(t0 - edge, t1 + edge, z1, z1 + edge * 1.4, 0, 0.006, stone);
      }
      if (sill) bar(t0 - edge - 0.004, t1 + edge + 0.004, z0 - 0.007, z0, 0, 0.012, stone);
    };
    // A run of slats leaning out at the foot, over t0..t1.
    const slats = (t0, t1, z0, z1, n, m, d = 0, lean = 0.004, deep = false) => {
      const s = (z1 - z0) / n;
      for (let k = 0; k < n; k++) { const z = z0 + k * s; put([q(t0, z + s * 0.92, d), q(t1, z + s * 0.92, d), q(t1, z, d + lean), q(t0, z, d + lean)], out, m, deep); }
    };
    return { q, out, rect, poly, lay, layRound, bar, cap, reveal, glazed, slats };
  }
  return { on, put, skin, top, bent, box, wall };
}
