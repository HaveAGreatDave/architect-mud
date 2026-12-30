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
// The hex tiling (RENDER_TUNE.glDetailHex): 1 on. Off is the one tap below and the old picture.
uniform float uDetHex;
vec2 detHash(vec2 c) {
  vec3 p = fract(vec3(c.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xx + p.yz) * p.zy);
}
// Mikkelsen's stochastic tiling (after Heitz and Neyret): the plane cut into a triangle grid, each corner taking the
// layer at its own random offset, the three blended by the barycentric weights sharpened so the joins stay crisp.
// Offsets only, never rotations, so the normal in g and b stays in the face's frame. Every tap uses the original
// derivatives: the offsets are constant across a triangle, so the mip is the plain repeat's.
vec4 detHexTap(vec2 uv, float layer, vec2 dx, vec2 dy) {
  vec2 s = mat2(1.0, 0.0, -0.57735027, 1.15470054) * (uv * 3.4641016);
  vec2 bi = floor(s);
  vec3 t = vec3(fract(s), 0.0);
  t.z = 1.0 - t.x - t.y;
  vec3 w; vec2 v1, v2, v3;
  if (t.z > 0.0) { w = vec3(t.z, t.y, t.x); v1 = bi; v2 = bi + vec2(0, 1); v3 = bi + vec2(1, 0); }
  else { w = vec3(-t.z, 1.0 - t.y, 1.0 - t.x); v1 = bi + vec2(1, 1); v2 = bi + vec2(1, 0); v3 = bi + vec2(0, 1); }
  w = pow(w, vec3(6.0));
  w /= w.x + w.y + w.z;
  vec4 a = textureGrad(uDet, vec3(uv + detHash(v1), layer), dx, dy);
  vec4 b = textureGrad(uDet, vec3(uv + detHash(v2), layer), dx, dy);
  vec4 c = textureGrad(uDet, vec3(uv + detHash(v3), layer), dx, dy);
  return a * w.x + b * w.y + c * w.z;
}
vec3 detailAt(vec3 p, vec3 T, vec3 B, vec3 gx, vec3 gy, float layer, float rep, float k) {
  if (k <= 0.0) return vec3(1.0, 0.0, 0.0);
  vec3 q = vec3(dot(p, T) * rep, -dot(p, B) * rep, layer);
  vec2 dx = vec2(dot(gx, T), -dot(gx, B)) * rep, dy = vec2(dot(gy, T), -dot(gy, B)) * rep;
  vec4 d = uDetHex > 0.5 ? detHexTap(q.xy, layer, dx, dy) : textureGrad(uDet, q, dx, dy);
  vec2 nxy = d.gb * 2.0 - 1.0;
  // v runs down the layer as it does down the atlas, which is why B is negated above and the normal's y below
  return vec3(mix(1.0, d.r * 2.0, k), nxy.x * k, -nxy.y * k);
}
`;

// The same chunk with the hex tiling cut out: one tap, and uDetHex declared but never read. The rooms walked in GLASS
// (gl/interiors.js) take it, since a room's walls are a few repeats across and its shader is at its size budget. Cut
// from the chunk above so there's one copy of detailAt, with a layer's height to march into added (docs/proposals/soft-materials.md); ⚠ fails loudly if the chunk's order or its tap line changes.
const HEX_TAP = '  vec4 d = uDetHex > 0.5 ? detHexTap(q.xy, layer, dx, dy) : textureGrad(uDet, q, dx, dy);';
export const DETAIL_GLSL_ONE_TAP = (() => {
  const a = DETAIL_GLSL.indexOf('vec2 detHash('), b = DETAIL_GLSL.indexOf('vec3 detailAt(');
  if (a < 0 || b < a || !DETAIL_GLSL.includes(HEX_TAP)) throw new Error('detail.js: the chunk no longer has its hex tiling where it was');
  return (DETAIL_GLSL.slice(0, a) + DETAIL_GLSL.slice(b)).replace(HEX_TAP, '  vec4 d = textureGrad(uDet, q, dx, dy);')
    + 'float detHeight(vec2 uv, float layer, vec2 dx, vec2 dy) { return textureGrad(uDet, vec3(uv, layer), dx, dy).a; }\n';
})();
