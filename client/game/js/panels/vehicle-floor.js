// A VEHICLE STOOD IN A ROOM: the faces of one, painted, laid into a room's batch. The depot's stand (room-hoist.js) and a
// showroom's floor (room-display.js) both use it, so a vehicle looks the same on either.
//
// A smooth part (`vn`, client/shared/vehicle-mesh.js smoothFaces) goes in with its own normal and paint at each corner, so
// the room's lamps run along it with no facets. Everything else is a flat face with one normal and one colour.
import { faceBaseRgb } from './aircraft3d-lazy.js';
import { vtx, lin, MAT } from './gl/ballpark-mesh.js';
import { metalKOf } from '../../../shared/vehicle-materials.js';

const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
const PANE = new Set(['glass', 'window', 'canopy']);
// The room's metals (gl/interiors.js), for a face the mesh says is one (vehicle-materials.js), smooth or flat. Brightwork
// takes the polish a trophy has, 49: a sharp mirror of the room. Duller metal, and metal under a colour, takes its chrome,
// 45, which blurs the room and shows it through the colour. That darkens it, so the colour goes in brighter than the
// paint: at 1 racing green came out near black.
// ⚠ POLISH GOES IN DARKER, and without the room's `lamp`. What makes chrome read is the dark in it, and at its own near
// white, in a pale hall in the sun, all of it was over white and it looked like enamel.
const POLISH = 49, POLISH_K = 0.42, CHROME = 45, CHROME_K = 2, BRIGHT = 0.7;

/** `faces` in their paint, for layVehicle. `lamp` is what the room adds to a colour, if anything. */
export function floorFaces(faces, pal, lamp = null) {
  return faces.map((fc) => {
    const mk = metalKOf(fc, pal), mat = mk >= BRIGHT ? POLISH : mk > 0 ? CHROME : PANE.has(fc.role) ? MAT.GLOSS : MAT.SATIN;
    const k = mat === POLISH ? POLISH_K : mat === CHROME ? CHROME_K : 1;
    const at = (i) => { const c = lin(hex(faceBaseRgb(fc, pal, i) || [120, 120, 120])); return lamp && mat !== POLISH ? lamp(c) : c; };
    const col = (i) => at(i).map((v) => Math.min(1, v * k));
    const o = { p: fc.p, col: col(-1), mat };
    return fc.vn && fc.vn.length === fc.p.length ? { ...o, vn: fc.vn, cols: fc.p.map((_, i) => col(i)) } : o;
  });
}

/** Lay `m` ({ faces, c }) into batch `b`. `place` takes a point of the model into the room: turned, moved and scaled. */
export function layVehicle(b, m, place) {
  const uv = [0, 0], C = place(m.c), O = place([0, 0, 0]);
  for (const fc of m.faces) {
    const q = fc.p.map(place);
    if (q.length < 3) continue;
    let n = null, N = null;
    if (fc.vn) N = fc.vn.map((v) => unit(sub(place(v), O)));
    else {
      const a = sub(q[1], q[0]), e = sub(q[2], q[0]);
      n = unit([a[1] * e[2] - a[2] * e[1], a[2] * e[0] - a[0] * e[2], a[0] * e[1] - a[1] * e[0]]);
      const mid = q.reduce((acc, p) => [acc[0] + p[0] / q.length, acc[1] + p[1] / q.length, acc[2] + p[2] / q.length], [0, 0, 0]);
      if ((mid[0] - C[0]) * n[0] + (mid[1] - C[1]) * n[1] + (mid[2] - C[2]) * n[2] < 0) n = [-n[0], -n[1], -n[2]];
    }
    for (let j = 1; j + 1 < q.length; j++) for (const i of [0, j, j + 1]) vtx(b, q[i], N ? N[i] : n, uv, N ? fc.cols[i] : fc.col, fc.mat);
  }
}
