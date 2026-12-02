// GL CORE · MATERIAL DETAIL, AS GLSL (docs/proposals/material-detail.md). The tiling grain gl/core/detail/ paints,
// read in world space off a face's own tangent frame and faded with distance. One call site a program.
//
//   detailAt(p, T, B, gx, gy, layer, rep, k) -> vec3(albedo multiplier, normal along T, normal along B). p is the point
//   in tiles, gx and gy its screen derivatives (taken before any discard), layer 0-based, rep repeats a tile, k the
//   strength already faded (0 takes no tap).
//
// ⚠ ONE SAMPLER: r the multiplier halved, g and b the normal, a the height. The facade shader is at 16 with it.
// ⚠ textureGrad, off derivatives the caller took at the top of main. A plain texture() after a discard or inside a
// branch some of the quad didn't take picks its mip from undefined derivatives.
export const DETAIL_GLSL = `
uniform highp sampler2DArray uDet;
vec3 detailAt(vec3 p, vec3 T, vec3 B, vec3 gx, vec3 gy, float layer, float rep, float k) {
  if (k <= 0.0) return vec3(1.0, 0.0, 0.0);
  vec3 q = vec3(dot(p, T) * rep, -dot(p, B) * rep, layer);
  vec2 dx = vec2(dot(gx, T), -dot(gx, B)) * rep, dy = vec2(dot(gy, T), -dot(gy, B)) * rep;
  vec4 d = textureGrad(uDet, q, dx, dy);
  vec2 nxy = d.gb * 2.0 - 1.0;
  // v runs down the layer as it does down the atlas, which is why B is negated above and the normal's y below
  return vec3(mix(1.0, d.r * 2.0, k), nxy.x * k, -nxy.y * k);
}
`;
