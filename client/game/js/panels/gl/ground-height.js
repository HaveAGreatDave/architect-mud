import { texture2D } from './core/texture.js';
// THE GROUND'S HEIGHT, AS THE EYE SEES IT (RENDER_TUNE.groundZ, wildlands-relief.md phase 5).
//
// One rule, written twice: GROUND_HEIGHT_GLSL for the floor's march (gl/floor.js) and the ground
// layer's vertices (gl/ground.js), and groundHeightAt for the seat's eye (windshield.js groundLift).
// Change one, change the other.
//
// The planes are windshield.js groundHeightTex: r is the tier's rise (tier × CLIFF_TIER), g the
// gentle part (the relief's height less that). The cliffs ARE the floor now: the tier plane, read
// bilinear, is a ramp two tiles wide, and `cliffStep` squeezes each band's ramp into a wall about a
// third of a tile wide, so a step from one tier to the next stands up as a face. The read position
// is warped first, so a cliff line wanders off the 2-tile grid instead of running in stairs.
//
//   H = cliffStep(r(p')) · cliffScale + g(p') · gentleScale,   p' = p + warp(p)
//
// The rock on a face (its bands, its shading) is the floor's: anything steep enough is cliff.

export const GROUND_HEIGHT_GLSL = `
uniform sampler2D uGZTex;   // r = the tier's rise, g = the gentle part (windshield.js groundHeightTex)
uniform vec4  uGZRect;      // x0, y0 in world tiles, then the planes' size in world tiles
uniform vec3  uGZK;         // gentle scale, cliff scale, CLIFF_TIER
vec2 gzWarp(vec2 p) {
  return vec2(sin(p.y * 0.37 + sin(p.x * 0.23) * 1.7) + 0.5 * sin(p.y * 1.13 + p.x * 0.41),
              sin(p.x * 0.31 + sin(p.y * 0.19) * 1.9) + 0.5 * sin(p.x * 1.07 - p.y * 0.47)) * 0.85;
}
float gzCliffStep(float r) {
  float t = r / uGZK.z, i = floor(t), f = t - i;
  return (i + smoothstep(0.44, 0.56, f)) * uGZK.z;
}
float groundHeight(vec2 aw) {
  vec2 p = aw + gzWarp(aw);
  vec2 q = (p - uGZRect.xy) / uGZRect.zw;
  vec2 e = min(q, 1.0 - q) * uGZRect.zw;
  float fade = clamp(min(e.x, e.y) / 4.0, 0.0, 1.0);
  if (fade <= 0.0) return 0.0;
  vec2 n = vec2(textureSize(uGZTex, 0));
  vec2 rg = textureLod(uGZTex, (clamp(q, 0.0, 1.0) * (n - 1.0) + 0.5) / n, 0.0).rg;
  return (gzCliffStep(rg.r) * uGZK.y + rg.g * uGZK.x) * fade;
}
`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The JS twin, for one point a frame. `T` is groundHeightTex() (rAt/gAt are its bilinear reads).
export function groundHeightAt(T, x, y, gentle, cliff, tier) {
  const wx = (Math.sin(y * 0.37 + Math.sin(x * 0.23) * 1.7) + 0.5 * Math.sin(y * 1.13 + x * 0.41)) * 0.85;
  const wy = (Math.sin(x * 0.31 + Math.sin(y * 0.19) * 1.9) + 0.5 * Math.sin(x * 1.07 - y * 0.47)) * 0.85;
  const px = x + wx, py = y + wy;
  const W = (T.w - 1) * T.step, H = (T.h - 1) * T.step;
  const qx = (px - T.x0) / W, qy = (py - T.y0) / H;
  const fade = Math.min(1, Math.max(0, Math.min(qx * W, (1 - qx) * W, qy * H, (1 - qy) * H) / 4));
  if (fade <= 0) return 0;
  const t = T.rAt(px, py) / tier, i = Math.floor(t);
  return ((i + smooth(0.44, 0.56, t - i)) * tier * cliff + T.gAt(px, py) * gentle) * fade;
}

// Binds the planes on `unit` and sets the three uniforms. `loc` holds gzTex, gzRect, gzK.
export function bindGroundHeight(gl, loc, unit, tex, T, k) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(loc.gzTex, unit);
  if (T) {
    gl.uniform4f(loc.gzRect, T.x0, T.y0, (T.w - 1) * T.step, (T.h - 1) * T.step);
    gl.uniform3f(loc.gzK, k.gentle, k.cliff, k.tier);
  }
  gl.activeTexture(gl.TEXTURE0);
}
// Uploads the planes into `tex` (made if null); returns it.
export function uploadGroundHeight(gl, tex, T, unit) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  if (!tex) tex = texture2D(gl, { w: T.w, h: T.h, format: gl.RG16F, base: gl.RG, type: gl.FLOAT, data: T.data });
  else { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, T.w, T.h, 0, gl.RG, gl.FLOAT, T.data); }
  gl.activeTexture(gl.TEXTURE0);
  return tex;
}
