// A PIECE OF THE ROOM MOVED ALONG THE FLOOR: a chair drawn out from a table and in again (panels/room-chairs.js says
// which, how far and when). The room's mesh is never built again for it. Every vertex of a room carries its piece's number
// (gl/room-chunk.js pieceNo), so a row says whose vertices to move, how far, and how far round about where.
//
// It's in the rooms' own programs and not one of its own, as the furniture that changes is (gl/warp-glsl.js): it's a few
// lines of vertex shader, nothing at all with no rows, and a chair has to be able to move the moment somebody reaches it.
// ⚠ EVERY PASS THAT DRAWS THE ROOM MOVES IT THE SAME (gl/interiors.js: the room, its ink, its mirror and its depth), or
// the chair's old outline stays standing where it was.
export const SLIDE_MAX = 6;
// `SLIDE_IN` declares the vertex's own number, for a program that doesn't have it from WARP_VS
export const SLIDE_IN = 'layout(location = 5) in float aOwn;   // whose this vertex is (gl/room-chunk.js pieceNo), 0 for the room itself\n';
// A row: A the piece's number, how far it's moved across the room (x, z, metres in the room's frame) and how far it's
// turned (radians about up); B the point on the floor it turns about, where it stands when it's in its place
export const SLIDE_VS = `
uniform int uSlideN;
uniform vec4 uSlideA[${SLIDE_MAX}]; uniform vec2 uSlideB[${SLIDE_MAX}];
void slideVertex(inout vec3 P, inout vec3 N) {
  for (int i = 0; i < ${SLIDE_MAX}; i++) {
    if (i >= uSlideN) break;
    if (int(uSlideA[i].x + 0.5) != int(aOwn + 0.5)) continue;
    float c = cos(uSlideA[i].w), s = sin(uSlideA[i].w);
    vec2 d = P.xz - uSlideB[i];
    P.xz = uSlideB[i] + vec2(d.x * c + d.y * s, d.y * c - d.x * s) + uSlideA[i].yz;
    N.xz = vec2(N.x * c + N.z * s, N.z * c - N.x * s);
    break;
  }
}
`;
// `live`: { n, A (Float32Array, 4 a row), B (2 a row) } or null. `loc` is the program's own uniform lookup.
const HOLD = { A: new Float32Array(SLIDE_MAX * 4), B: new Float32Array(SLIDE_MAX * 2) };
export function setSlide(gl, loc, live) {
  const n = live ? Math.min(SLIDE_MAX, live.n | 0) : 0;
  gl.uniform1i(loc('uSlideN'), n);
  if (!n) return 0;
  HOLD.A.set(live.A.subarray(0, HOLD.A.length)); HOLD.B.set(live.B.subarray(0, HOLD.B.length));
  gl.uniform4fv(loc('uSlideA'), HOLD.A); gl.uniform2fv(loc('uSlideB'), HOLD.B);
  return n;
}
// The rows for [{ no, dx, dz, turn, x, z }], or null for none
export function slideRows(list) {
  if (!list?.length) return null;
  const n = Math.min(SLIDE_MAX, list.length), out = { n, A: new Float32Array(SLIDE_MAX * 4), B: new Float32Array(SLIDE_MAX * 2) };
  for (let i = 0; i < n; i++) { const q = list[i]; out.A.set([q.no, q.dx, q.dz, q.turn || 0], i * 4); out.B.set([q.x, q.z], i * 2); }
  return out;
}
