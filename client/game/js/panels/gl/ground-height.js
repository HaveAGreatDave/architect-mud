import { texture2D } from './core/texture.js';
// THE GROUND'S HEIGHT, AS THE EYE SEES IT (RENDER_TUNE.groundZ, wildlands-relief.md phase 5).
//
// One rule, written twice: GROUND_HEIGHT_GLSL for the floor's march (gl/floor.js) and the ground
// layer's vertices (gl/ground.js), and groundHeightAt for the seat's eye (windshield.js groundLift).
// Change one, change the other.
//
// The planes are windshield.js groundHeightTex: r is the tier's rise (tier × CLIFF_TIER), g the
// gentle part (the relief's height less that). The cliffs ARE the floor now: the tier plane, read
// bilinear, is a ramp two tiles wide, and `cliffStep` squeezes each band's ramp into a cliff: a
// concave talus, a wall, a bench partway up it and a second wall to the rim. The line it stands on is
// pushed in and out by `gzFlute`, buttresses with pinched gullies between. The read position is
// warped first, so a cliff line wanders off the 2-tile grid instead of running in stairs.
//
//   H = cliffStep(r(p'), p') · cliffScale + g(p') · gentleScale,   p' = p + warp(p)
//
// The third channel is how far a point is from the nearest cliff, in tiles and never too far
// (cliffDistance), so the floor's march strides over open country and slows down for a rim.
//
// T.shape (RENDER_TUNE.cliffShape) 0 is the plain smooth step, as first shipped.
//
// The rock on a face (its bands, its shading) is the floor's: anything steep enough is cliff.

export const GROUND_HEIGHT_GLSL = `
uniform sampler2D uGZTex;   // r = the tier's rise, g = the gentle part (windshield.js groundHeightTex), b = tiles to the nearest cliff
uniform vec4  uGZRect;      // x0, y0 in world tiles, then the planes' size in world tiles
uniform vec4  uGZK;         // gentle scale, cliff scale, CLIFF_TIER, the carved shape (1) or the plain step (0)
vec2 gzWarp(vec2 p) {
  return vec2(sin(p.y * 0.37 + sin(p.x * 0.23) * 1.7) + 0.5 * sin(p.y * 1.13 + p.x * 0.41),
              sin(p.x * 0.31 + sin(p.y * 0.19) * 1.9) + 0.5 * sin(p.x * 1.07 - p.y * 0.47)) * 0.85;
}
// Buttresses about one a tile with pinched gullies between them, as a push on the ramp: - is a gully.
float gzFlute(vec2 p) {
  vec2 a = abs(sin(p * 2.7 + 1.9 * sin(p.yx * 0.9 + vec2(0.7, 2.1))));
  vec2 b = sin(p * 7.3 + 1.3 * sin(p.yx * 3.1));
  return (0.5 * (a.x + a.y) - 0.636) * 0.20 + (b.x + b.y) * 0.010;
}
float gzCliffStep(float r, vec2 p) {
  float t = r / uGZK.z, i = floor(t), f = t - i;
  if (uGZK.w < 0.5) return (i + smoothstep(0.44, 0.56, f)) * uGZK.z;
  if (f < 0.02 || f > 0.98) return (i + step(0.5, f)) * uGZK.z;
  f += gzFlute(p) * smoothstep(0.02, 0.2, f) * (1.0 - smoothstep(0.8, 0.98, f));
  float s = clamp((f - 0.24) / 0.21, 0.0, 1.0);
  return (i + 0.20 * s * s + 0.44 * smoothstep(0.44, 0.485, f) + 0.36 * smoothstep(0.52, 0.565, f)) * uGZK.z;
}
// (height, tiles to the nearest cliff at the least)
vec2 groundHD(vec2 aw) {
  vec2 p = aw + gzWarp(aw);
  vec2 q = (p - uGZRect.xy) / uGZRect.zw;
  vec2 e = min(q, 1.0 - q) * uGZRect.zw;
  float fade = clamp(min(e.x, e.y) / 4.0, 0.0, 1.0);
  if (fade <= 0.0) return vec2(0.0, max(0.0, -min(e.x, e.y)));
  vec2 n = vec2(textureSize(uGZTex, 0));
  vec3 rg = textureLod(uGZTex, (clamp(q, 0.0, 1.0) * (n - 1.0) + 0.5) / n, 0.0).rgb;
  return vec2((gzCliffStep(rg.r, p) * uGZK.y + rg.g * uGZK.x) * fade, rg.b);
}
float groundHeight(vec2 aw) { return groundHD(aw).x; }
`;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function flute(x, y) {
  const ax = Math.abs(Math.sin(x * 2.7 + 1.9 * Math.sin(y * 0.9 + 0.7))), ay = Math.abs(Math.sin(y * 2.7 + 1.9 * Math.sin(x * 0.9 + 2.1)));
  const b = Math.sin(x * 7.3 + 1.3 * Math.sin(y * 3.1)) + Math.sin(y * 7.3 + 1.3 * Math.sin(x * 3.1));
  return (0.5 * (ax + ay) - 0.636) * 0.20 + b * 0.010;
}
// The share of a tier's rise at `f` of the way along its ramp, at the warped point (x, y).
export function cliffShare(f, x, y, shape) {
  if (!shape) return smooth(0.44, 0.56, f);
  if (f < 0.02 || f > 0.98) return f >= 0.5 ? 1 : 0;
  f += flute(x, y) * smooth(0.02, 0.2, f) * (1 - smooth(0.8, 0.98, f));
  const s = Math.min(1, Math.max(0, (f - 0.24) / 0.21));
  return 0.20 * s * s + 0.44 * smooth(0.44, 0.485, f) + 0.36 * smooth(0.52, 0.565, f);
}

// Tiles from each cell of the planes to the nearest cliff, never more than the truth where the march
// reads it: a chamfer distance over the cells whose neighbour is on another tier, less what a
// bilinear read of it can be over by, over how much the warp can stretch a step.
const DIST_SLACK = 0.5, WARP_STRETCH = 1.6;
export function cliffDistance(T) {
  if (T.dist) return T.dist;
  const { w, h, data, step } = T, d = new Float32Array(w * h).fill(1e6), at = (i, j) => data[(j * w + i) * 2];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = at(i, j);
    // The height fades to 0 over the rect's last four tiles, so high ground there is a slope as well.
    if (v > 1e-3 && Math.min(i, j, w - 1 - i, h - 1 - j) * step <= 4 + step) d[j * w + i] = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const x = i + a, y = j + b;
      if (x >= 0 && y >= 0 && x < w && y < h && Math.abs(at(x, y) - v) > 1e-3) d[j * w + i] = 0;
    }
  }
  // The chamfer weights are the lower ones (1, 1.36), so the sum never passes the straight line.
  const S = step * 0.96, D = step * 1.36, go = (k, x, y, c) => { if (x >= 0 && y >= 0 && x < w && y < h) { const v = d[y * w + x] + c; if (v < d[k]) d[k] = v; } };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; go(k, i - 1, j, S); go(k, i, j - 1, S); go(k, i - 1, j - 1, D); go(k, i + 1, j - 1, D); }
  for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) { const k = j * w + i; go(k, i + 1, j, S); go(k, i, j + 1, S); go(k, i + 1, j + 1, D); go(k, i - 1, j + 1, D); }
  for (let k = 0; k < d.length; k++) d[k] = Math.min(200, Math.max(0, d[k] - DIST_SLACK) / WARP_STRETCH);
  return (T.dist = d);
}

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
  return ((i + cliffShare(t - i, px, py, T.shape !== 0)) * tier * cliff + T.gAt(px, py) * gentle) * fade;
}

// Binds the planes on `unit` and sets the three uniforms. `loc` holds gzTex, gzRect, gzK.
export function bindGroundHeight(gl, loc, unit, tex, T, k) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(loc.gzTex, unit);
  if (T) {
    gl.uniform4f(loc.gzRect, T.x0, T.y0, (T.w - 1) * T.step, (T.h - 1) * T.step);
    gl.uniform4f(loc.gzK, k.gentle, k.cliff, k.tier, T.shape === 0 ? 0 : 1);
  }
  gl.activeTexture(gl.TEXTURE0);
}
// Uploads the planes into `tex` (made if null); returns it.
export function uploadGroundHeight(gl, tex, T, unit) {
  const dist = cliffDistance(T), n = T.w * T.h, px = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { px[i * 4] = T.data[i * 2]; px[i * 4 + 1] = T.data[i * 2 + 1]; px[i * 4 + 2] = dist[i]; px[i * 4 + 3] = 1; }
  gl.activeTexture(gl.TEXTURE0 + unit);
  if (!tex) tex = texture2D(gl, { w: T.w, h: T.h, format: gl.RGBA16F, base: gl.RGBA, type: gl.FLOAT, data: px });
  else { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, T.w, T.h, 0, gl.RGBA, gl.FLOAT, px); }
  gl.activeTexture(gl.TEXTURE0);
  return tex;
}
