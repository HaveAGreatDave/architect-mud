// THE SOLID PIECES A ROADSIDE MARK IS BUILT FROM: the highway's signs (road-signs.js), the inspection
// plaza (weigh-station.js) and the South Gate (south-gate.js).
//
// Pure: no DOM and no renderer imports. A face is `{ p, n, rgb, mat }` in map tiles about its own tile's
// centre, `n` pointing out. `mat` is 'paint', 'metal', 'stone' (weathered) or 'lit' (its own light, never
// shaded). windshield.js markFacesGL turns them into the renderer's records.
//
// ⚠ THE MAP'S Y GROWS SOUTH, so its axes are left-handed. `n` is stated for every face, never worked out
// from the way its corners run.

// How far a picture or a light stands off the face it's on: 2 cm.
export const PROUD = 0.0012;

// A frame on the ground: `u` along U, `v` along V, `z` up. `at` places a point, `dir` turns a direction.
export const frame = (U, V) => ({ U, V, at: (u, v, z) => [U[0] * u + V[0] * v, U[1] * u + V[1] * v, z], dir: (a, b, c) => [U[0] * a + V[0] * b, U[1] * a + V[1] * b, c] });
// The frame of a sign that meets traffic going at `face` degrees: `v` comes out of the front toward the
// traffic, and `u` runs to the right of somebody reading it.
export function frameOf(face) {
  const th = (Number(face) || 0) * Math.PI / 180, V = [-Math.sin(th), Math.cos(th)];
  return frame([V[1], -V[0]], V);
}
// A box in a frame. `skip` leaves out faces nobody can see: any of 'u- u+ v- v+ z- z+'.
export function box(out, F, u0, u1, v0, v1, z0, z1, rgb, mat = 'paint', skip = '') {
  const A = F.at, put = (k, p, n) => { if (!skip.includes(k)) out.push({ p, n, rgb, mat }); };
  put('v+', [A(u0, v1, z1), A(u1, v1, z1), A(u1, v1, z0), A(u0, v1, z0)], F.dir(0, 1, 0));
  put('v-', [A(u1, v0, z1), A(u0, v0, z1), A(u0, v0, z0), A(u1, v0, z0)], F.dir(0, -1, 0));
  put('u+', [A(u1, v1, z1), A(u1, v0, z1), A(u1, v0, z0), A(u1, v1, z0)], F.dir(1, 0, 0));
  put('u-', [A(u0, v0, z1), A(u0, v1, z1), A(u0, v1, z0), A(u0, v0, z0)], F.dir(-1, 0, 0));
  put('z+', [A(u0, v0, z1), A(u1, v0, z1), A(u1, v1, z1), A(u0, v1, z1)], [0, 0, 1]);
  put('z-', [A(u0, v1, z0), A(u1, v1, z0), A(u1, v0, z0), A(u0, v0, z0)], [0, 0, -1]);
}
// An upright drum of `n` flats, `r0` at the foot and `r1` at the top. `ends` closes it: any of 'z- z+'.
export function drum(out, F, u, v, r0, r1, z0, z1, rgb, { n = 8, mat = 'paint', ends = '' } = {}) {
  const P = (t, r, z) => F.at(u + Math.cos(t) * r, v + Math.sin(t) * r, z), step = Math.PI * 2 / n;
  for (let i = 0; i < n; i++) {
    const a = i * step, b = a + step, m = a + step / 2;
    out.push({ p: [P(a, r1, z1), P(b, r1, z1), P(b, r0, z0), P(a, r0, z0)], n: F.dir(Math.cos(m), Math.sin(m), 0), rgb, mat });
  }
  const ring = (r, z) => Array.from({ length: n }, (_, i) => P(i * step, r, z));
  if (ends.includes('z+')) out.push({ p: ring(r1, z1), n: [0, 0, 1], rgb, mat });
  if (ends.includes('z-')) out.push({ p: ring(r0, z0), n: [0, 0, -1], rgb, mat });
}
// Where a picture goes on a side of a board: [TL, TR, BR, BL] as whoever stands on that side reads it.
// `s` 1 is the front and -1 the back, and `u0`, `u1` run left to right from that side.
export const sheet = (F, s, u0, u1, v, z0, z1) => [F.at(u0 * s, v * s, z1), F.at(u1 * s, v * s, z1), F.at(u1 * s, v * s, z0), F.at(u0 * s, v * s, z0)];
// A flat piece of light on an upright face: across u0..u1 at `v`, z0..z1.
export const pane = (F, u0, u1, v, z0, z1) => [F.at(u0, v, z1), F.at(u1, v, z1), F.at(u1, v, z0), F.at(u0, v, z0)];
// ...and on the ground.
export const patch = (F, u0, u1, v0, v1, z) => [F.at(u0, v0, z), F.at(u1, v0, z), F.at(u1, v1, z), F.at(u0, v1, z)];
