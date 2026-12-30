// THE HOLE A PAD'S LIFT NEEDS (docs/proposals/pad-lifts.md): a round shaft taken out of whatever the pad is painted on
// while its roof is open, so you look down a real shaft and not at a black disc.
//
// It has to go through everything that's drawn there: the building's mass and its baked twin (gl/context.js), the marking
// on its deck (gl/decals.js), and the rooms under it, their ink and their depth (gl/interiors.js, gl/ink.js). All of them
// ask 'inWell' the same question, in the map window's tiles, so there's one hole.
//
// ⚠ SET EVERY FRAME, BY WHOEVER IS ABOUT TO PAINT (windshield.js paintWindshield, off glass/pad-lifts.js). It's this
// thread's own state, like a vessel's cut in gl/solids.js: left on, the next view drawn here would have a hole in a roof.
export const PAD_WELLS = 2;
// uWell: the middle x, y, the radius and the top, in the window's tiles (a radius of 0 is off, and ends the list).
// uWellZ: how far down each one goes. (Said here and not in the shader: its text is compiled, and scripts/gl/shader-size.mjs weighs it.)
export const WELL_GLSL = `
uniform vec4 uWell[2]; uniform vec2 uWellZ;
bool inWell(vec3 w) {
  for (int i = 0; i < 2; i++) {
    vec4 W = uWell[i]; vec2 d = w.xy - W.xy;
    if (W.z <= 0.0) break;
    if (w.z < W.w && w.z > (i == 0 ? uWellZ.x : uWellZ.y) && dot(d, d) < W.z * W.z) return true;
  }
  return false;
}`;

const A = new Float32Array(8), Z = new Float32Array(2), OFF = new Float32Array(8), LA = new Float32Array(8), LZ = new Float32Array(2);
let n = 0;
/** This frame's: [{ x, y, r, z0, z1 }] in the window's tiles, z0 the bottom, nearest first; null or none shuts them. */
export function setPadWells(list) {
  n = Math.min(PAD_WELLS, list ? list.length : 0);
  A.fill(0); Z.fill(0);
  for (let i = 0; i < n; i++) { const w = list[i]; A.set([w.x, w.y, w.r, w.z1], i * 4); Z[i] = w.z0; }
}
export const padWellCount = () => n;
/** Hand them to the program in use. `on` false shuts them for what's drawn next: the lift itself. */
export function wellUniforms(gl, well, wellZ, on = true) {
  if (!well) return;
  gl.uniform4fv(well, on && n ? A : OFF);
  if (on && n) gl.uniform2fv(wellZ, Z);
}
/** The same in a room's own frame (metres, y up), for a shader that only has that: 'inWell(p.xzy)'. `M` as it's drawn. */
export function wellUniformsIn(gl, well, wellZ, M, on = true) {
  if (!well) return;
  if (!on || !n) { gl.uniform4fv(well, OFF); return; }
  const s2 = M[0] * M[0] + M[1] * M[1] + M[2] * M[2] || 1, k = Math.sqrt(s2);
  LA.fill(0);
  for (let i = 0; i < n; i++) {
    const x = A[i * 4] - M[12], y = A[i * 4 + 1] - M[13];
    LA[i * 4] = (M[0] * x + M[1] * y) / s2; LA[i * 4 + 1] = (M[8] * x + M[9] * y) / s2;
    LA[i * 4 + 2] = A[i * 4 + 2] / k; LA[i * 4 + 3] = (A[i * 4 + 3] - M[14]) / k; LZ[i] = (Z[i] - M[14]) / k;
  }
  gl.uniform4fv(well, LA); gl.uniform2fv(wellZ, LZ);
}
