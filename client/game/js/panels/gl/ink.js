// GLASS 2 · THE INK: a thick dark outline round a body, as a cel-shaded game draws it.
//
// The rink (arena.js) and the kitchen (kitchen.js) draw their bodies twice: first in the ink
// colour, then lit. The ink pass pushes every vertex out along its normal by the width of the line
// on the screen (a world width, `uInk.x`, held between `uInk.y` and `uInk.z` pixels so a far body
// keeps a line and a near one doesn't get a slab) and sets it a little behind itself (`uInk.w`), so
// the body covers the inside and the line shows round its edge, and round anything held in front of
// it. An unlit vertex (a zero normal) gets none: it stays on the body, unpushed. Nor does one
// marked with arena-mesh.js noInk: a stick is thinner than the line, which would swallow it.
//
// ⚠ HOW FAR BEHIND IS A DISTANCE, NOT A DEPTH. `uInk.w` is in depth-buffer units, and a depth
// buffer's unit grows with the square of the range: the rink's 0.0006 was five feet at the far
// boards. An arm's line then sat behind the chest the arm was in front of, so the line stopped at
// the edge of the body, and a line that stops at an edge says the thing went behind it. `uBack` is
// [-P[14], feet]: set, the line sits that many feet behind at any range, whatever is there to see
// it against. A view that never sets it keeps `uInk.w`.
//
// The comic look's weighted line (gl/house-style.js HOUSE.weigh, as the park's SKIN_INK_VS): on
// the side away from `uKey`, the way to the key light, the line is up to `uWeigh` times as wide.
// A view that never sets uWeigh leaves it 0, which reads as 1: the line it always had.
//
// Vertex layout: arena-mesh.js's, position at location 0 and normal at 1.
import { WARP_VS } from './warp-glsl.js';
import { SLIDE_IN, SLIDE_VS } from './slide-glsl.js';
import { WELL_GLSL } from './pad-well.js';
export const INK_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 4) in float aTex;
uniform mat4 uVP;
uniform vec2 uShake;
uniform vec2 uRes;
uniform vec4 uInk;
uniform vec3 uKey; uniform float uWeigh;
uniform vec2 uBack;
// A view with big flat faces sets uInkEye.w: a face turned to the eye (the eye is uInkEye.xyz) stays on
// its body, and only the faces turned away make the line. Pushed sideways, a face seen at a slant
// lands nearer the eye than itself and paints over the thing it should outline.
// At 2 a line also takes the depth of where it lands (gl/interiors.js, a room's boards and wall sections). Things laid
// side by side share a face, and each one's far side is hidden by the next: moved along the row and left at its own
// depth, its line stood in front of the next one, so a wall in two sections had a dashed line down it and a bar's
// boarded front, seen at a slant, was one flat sheet of ink (2026-12-30).
uniform vec4 uInkEye;
// ndc z is A + B / depth, so a clip z at depth w put ft further off moves by -B ft / (w + ft)
float backOf(float w) { return uBack.y > 0.0 ? uBack.x * uBack.y / (w + uBack.y) : uInk.w * w; }
// ⚠ NEVER PUSHED ACROSS THE NEAR PLANE. A point in front of it (z < -w) stays there. In a mirror's pass
// (gl/room-renderer.js mirrorMatrices) the near plane is the glass itself, set at a slant, and the push brought
// what's just behind the glass into the reflection: the mirror's own line, with a corner behind the
// reflected eye, came out as a black wedge across most of the glass.
float pushed(vec4 c, float w) { return c.z + c.w < 0.0 ? c.z : c.z + backOf(w); }
// How far behind, ndc, for a point moved px pixels along dir: the depth its own normal reaches there. e is the clip step
// of uInk.x along the normal, and LAND the most steps it takes (half a metre at a room's 15 mm), or the line of a thing
// almost dead ahead would go behind the wall it stands near. Never less than the line's usual back.
const float LAND = 33.0;
float landed(vec4 c, vec4 e, vec2 dir, float px) {
  float back = backOf(c.w) / c.w, g = dot(dir, (e.xy * c.w - c.xy * e.w) * uRes * 0.5) / c.w - px * e.w;
  vec4 at = c + e * (g > 1e-6 ? min(px * c.w / g, LAND) : LAND);
  return at.w <= 0.0 ? back : max((at.z / at.w - c.z / c.w) * 1.05 + back * 0.2, back);
}
void main() {
  // a layer of an animal's fur (gl/beast-kit.js furShells, material 50..65) gets no line, nor even an unpushed copy:
  // it's mostly holes, and the copy would show black through them
  if (aTex > 49.5 && aTex < 65.5) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  float nl = dot(aNor, aNor);
  vec4 c = uVP * vec4(aPos, 1.0);
  // a vertex with no normal, or behind the eye, stays where it is unpushed: thrown off screen
  // alone, it dragged its triangle across the picture with it
  bool facing = uInkEye.w > 0.5 && dot(aNor, uInkEye.xyz - aPos) > 0.0;
  if (nl < 0.01 || c.w <= 0.0 || aTex < -0.5 || facing) { c.z = pushed(c, max(c.w, 0.0)); gl_Position = c; return; }
  vec3 n = aNor * inversesqrt(nl);
  vec4 cn = uVP * vec4(aPos + n * uInk.x, 1.0);
  vec2 d = (cn.xy / max(cn.w, 1e-3) - c.xy / c.w) * uRes * 0.5;
  float L = length(d);
  vec2 dir = L > 1e-4 ? d / L : vec2(0.0);
  // a normal shorter than 1 asks for a finer line, in proportion (gl/beast-kit.js furCoat's spikes); every mesh
  // with unit normals keeps the line it had
  float wk = mix(max(uWeigh, 1.0), 1.0, smoothstep(-0.5, 0.7, dot(n, uKey))) * min(1.0, sqrt(nl));
  float px = clamp(L, uInk.y, uInk.z) * wk, deep = uInkEye.w > 1.5 && L > 1e-4 && c.z + c.w > 0.0 ? landed(c, cn - c, dir, px) : -1.0;
  c.xy += dir * px / (uRes * 0.5) * c.w;
  c.z = deep > 0.0 ? c.z + deep * c.w : pushed(c, c.w);
  c.xy += uShake * c.w;
  gl_Position = c;
}`;
export const INK_FS = `#version 300 es
precision highp float;
uniform vec3 uCol;
out vec4 outColor;
void main() { outColor = vec4(uCol, 1.0); }`;
// The same line, cut off over a height in the mesh's own frame (`uCut`: the height, and 1 to cut), for a view that cuts
// its bodies there: gl/interiors.js draws a room under your feet without its ceiling (uTop), and its ceiling's ink stayed.
// (and round a shaft that's open in its floor, gl/pad-well.js: the floor's ink is a sheet under it, and stood across the hole)
// (and a chair drawn out from its table takes its line with it, gl/slide-glsl.js)
export const INK_CUT_VS = (() => {
  const [head, body] = INK_VS.split('void main() {');
  return head + 'out vec3 vInkP;\n' + SLIDE_IN + SLIDE_VS + 'void main() {\n  vInkP = aPos;\n  vec3 wP = aPos, wN = aNor;\n  if (uSlideN > 0) slideVertex(wP, wN);\n'
    + body.replace(/\baPos\b/g, 'wP').replace(/\baNor\b/g, 'wN');
})();
// And the one a room is inked with while its furniture's changing (gl/warp-glsl.js), or a piece's old outline would stand
// where it was. Its own program, made only when it's wanted (gl/interiors.js takeVariant).
export const INK_WARP_VS = (() => {
  const [head, body] = INK_VS.split('void main() {');
  return head + 'out vec3 vInkP;\n' + WARP_VS + SLIDE_VS + 'void main() {\n  vInkP = aPos;\n  vec3 wP = aPos, wN = aNor;\n  if (uSlideN > 0) slideVertex(wP, wN);\n  if (uWarpN > 0) warpVertex(wP, wN);\n'
    + body.replace(/\baPos\b/g, 'wP').replace(/\baNor\b/g, 'wN');
})();
export const INK_CUT_FS = INK_FS.replace('void main() {', 'in vec3 vInkP; uniform vec2 uCut;' + WELL_GLSL + '\nvoid main() {\n  if (uCut.y > 0.5 && vInkP.y > uCut.x) discard;\n  if (uWell[0].z > 0.0 && inWell(vInkP.xzy)) discard;\n ');
