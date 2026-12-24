// TEMPORAL ANTI-ALIASING (RENDER_TUNE.glTaa). See docs/proposals/glass-lights-and-taa.md, stage B.
//
// MSAA covers geometry edges. What it can't touch is aliasing inside a surface: thin mullions,
// distant window grids, a highlight a pixel wide, all of which shimmer as the camera crawls. This
// spreads the samples over time instead: each frame is drawn a sub-pixel off (JITTER in camera.js,
// eight Halton(2,3) offsets), and a resolve blends it into a history that is reprojected to where
// each pixel was last frame.
//
// ⚠ SIGNS NEVER GO THROUGH IT. FXAA is off because it smeared the lettering on "CASH & CARRION",
// and a temporal blend smears worse and lags a flicker. So world.js splits the pass: the city, the
// ground, the water and the people go through, and then the sprites, the Curtain, the decals and
// lettering, the strokes, the billboards and the cabin are drawn unjittered over the result, never
// entering the history (the split is `split` in hdr.js).
//
// ⚠ ONE MATRIX DOES THE REPROJECTION. A fragment's NDC and depth are this frame's; the matrix takes
// them, unjittered, back through this frame's inverse view-projection into the window frame, shifts
// by how far the map window recentred (the window frame jumps a tile when it does), and on through
// last frame's view-projection. So the shader knows nothing about frames, and the CPU half is pure
// arithmetic the gate (scripts/shapes/gltaa.mjs) checks against projecting the point directly.
//
// ⚠ NO MOTION VECTORS, BUT FOR THE CARS. A thing moving on its own (a person, your own vehicle) reprojects as if
// it were part of the city, and the neighbourhood clamp is what keeps it from trailing: last frame's
// colour is held inside the range this frame's 3x3 neighbourhood spans. Motion also raises the blend
// weight, so a fast pan leans on the current frame. A vehicle is rigid and we know its pose in both
// frames, so its pixels are taken back with it (carMotion, RENDER_TUNE.glTaaCars).
import { takeWarm, compileShader, declareProgram } from './programs.js';
import { multiply } from './camera.js';
import { invert as invert4 } from './core/mat4.js';

export const TAA_TUNE = {
  alpha: 0.1,         // the current frame's share when still
  motionAlpha: 0.4,   // ...and when a pixel has moved `motionPx` or more
  motionPx: 8,
  clip: 1.0,          // neighbourhood range in standard deviations
  clipBoost: 0.5,     // current frame's share per spread the history had to be clamped (ghost trails)
  samples: 8,         // Halton sequence length
  // Upscaling (RENDER_TUNE.glTaau): more phases, so every output pixel is landed on by an input sample often enough
  // (about 8 times the output's pixels per input pixel), and the reconstruction's width in input pixels.
  upSamples: 16,
  upSigma: 0.47,
  // A gap longer than this (a backgrounded tab, a seat change) throws the history away.
  maxGapMs: 250,
  // ...and so does the map window recentring further than this, in tiles: that's a teleport.
  maxShift: 3,
  // 1 paints which path each pixel took instead of the picture: red reset, magenta behind the
  // camera, blue reprojected off screen, green history used (with red rising by motion, 4 px full).
  // 2 paints the depth the resolve reads, as z^64 (near is black, the far plane white); 3 writes
  // (motion px / 16, depth, vertical motion + 0.5) for a bench to read off the GL canvas.
  debug: 0,
};

export function halton(i, b) {
  let f = 1, r = 0;
  for (let n = i; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); }
  return r;
}

// This frame's jitter, in NDC, for a drawing buffer w x h device pixels.
export function jitterFor(frame, w, h, n = TAA_TUNE.samples) {
  const k = (frame % n) + 1;
  return { x: (2 * (halton(k, 2) - 0.5)) / Math.max(1, w), y: (2 * (halton(k, 3) - 0.5)) / Math.max(1, h) };
}

// The inverse of a column-major 4x4, or null if it has none (gl/core/mat4.js).
export { invert4 };

// This frame's NDC (unjittered) to last frame's clip: prevVP · T(shift) · inverse(curVP). `shift` is
// how far the map window's centre moved since last frame, this minus last, in tiles: a point at
// window position p this frame was at p + shift in last frame's window.
export function reprojMatrix(prevVP, curVP, shift = [0, 0]) {
  const inv = invert4(curVP);
  if (!inv) return null;
  const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, shift[0], shift[1], 0, 1];
  return multiply(prevVP, multiply(T, inv));
}

// ── THE CARS' OWN MOTION (RENDER_TUNE.glTaaCars) ──
// A flying car crosses several pixels a frame and the city's matrix takes its pixels to where the sky was, so none of
// its history was ever used: at two-thirds scale it was one jittered low-res frame, and its edges crawled. A car is
// rigid, so its pose this frame and last (`cars`, `prev`: { id, A: model axes into the window, 9 by column; p: where it
// stands; box: its model's own bounds }) say where each point on it was. The shader finds a pixel's car by its depth:
// the point it lies at, in each car's own frame, against that car's box. A car standing still is left out, so it and
// everything round it resolve as they always did.
export const CARS_MAX = 8;
const inv3 = ([a, b, c, d, e, f, g, h, i]) => {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (!det) return null;
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
};
const affine = (M, x, y, z) => [M[0], M[1], M[2], 0, M[3], M[4], M[5], 0, M[6], M[7], M[8], 0, x, y, z, 1];
const CAR_PAD = 3;   // px round a car's box on screen, for the edge pixels that take its motion from a neighbour

// The cars to give the resolve, biggest on screen first, or null. Each is { rect: x0, y0, x1, y1 in uv; to: this frame's
// NDC into its model's frame; prev: this frame's NDC to where that point of it was in last frame's clip; lo, hi }.
// `prev` is a Map of id to { A, p } in last frame's window, `w` x `h` the output's size, `shift` how far the window
// recentred since (reprojMatrix's), which only says whether a car stood still.
export function carMotion(cars, prev, prevVP, curVP, w, h, shift = [0, 0]) {
  const inv = cars && cars.length && prev && prev.size ? invert4(curVP) : null;
  if (!inv) return null;
  const out = [], seen = new Set();
  for (const c of cars) {
    const q = c.box && !seen.has(c.id) ? prev.get(c.id) : null;
    seen.add(c.id);
    if (!q) continue;
    const I = inv3(c.A);
    if (!I) continue;
    const back = multiply(affine(I, 0, 0, 0), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -c.p[0], -c.p[1], -c.p[2], 1]);
    const was = affine(q.A, q.p[0], q.p[1], q.p[2]), is = affine(c.A, c.p[0], c.p[1], c.p[2]);
    const [x0, y0, z0, x1, y1, z1] = c.box, now = multiply(curVP, is);
    let u0 = 1e9, v0 = 1e9, u1 = -1e9, v1 = -1e9, near = false, moved = 0;
    for (let k = 0; k < 8; k++) {
      const p = [k & 1 ? x1 : x0, k & 2 ? y1 : y0, k & 4 ? z1 : z0], cw = now[3] * p[0] + now[7] * p[1] + now[11] * p[2] + now[15];
      moved = Math.max(moved, ...[0, 1, 2].map((r) => Math.abs((is[r] - was[r]) * p[0] + (is[4 + r] - was[4 + r]) * p[1] + (is[8 + r] - was[8 + r]) * p[2] + is[12 + r] - was[12 + r] + (shift[r] || 0))));
      if (cw < 1e-3) { near = true; continue; }
      const u = 0.5 + 0.5 * (now[0] * p[0] + now[4] * p[1] + now[8] * p[2] + now[12]) / cw, v = 0.5 + 0.5 * (now[1] * p[0] + now[5] * p[1] + now[9] * p[2] + now[13]) / cw;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    if (moved < 1e-6) continue;
    if (near) { if (u1 < 0) continue; u0 = v0 = 0; u1 = v1 = 1; }   // half of it behind the eye: the whole screen
    if (u1 < 0 || v1 < 0 || u0 > 1 || v0 > 1) continue;
    const to = multiply(back, inv);
    out.push({ id: c.id, area: (u1 - u0) * (v1 - v0), rect: [u0 - CAR_PAD / w, v0 - CAR_PAD / h, u1 + CAR_PAD / w, v1 + CAR_PAD / h], to, prev: multiply(prevVP, multiply(was, to)), lo: [x0, y0, z0], hi: [x1, y1, z1] });
  }
  if (!out.length) return null;
  return out.sort((a, b) => b.area - a.area).slice(0, CARS_MAX);
}

// Both resolves': a pixel's motion with the car it's on, as uv to add to its own. The nearest of the 5x5 depths round it
// says which car, so a car's edge pixels, half of them sky by their own depth, go with it whole. ⚠ `at` is the texel the
// colour's own 3x3 is about, and the depths go one further, because MSAA lays a car's colour on a texel whose depth is
// still the sky's. A pixel whose neighbourhood holds the car and whose motion didn't kept last frame's car in the sky
// behind it, since the clamp let it through: dark specks along the outline (2026-12-23).
const CAR_GLSL = `uniform int   uCarN;
uniform vec4  uCarRect[${CARS_MAX}];
uniform mat4  uCarTo[${CARS_MAX}];
uniform mat4  uCarPrev[${CARS_MAX}];
uniform vec3  uCarLo[${CARS_MAX}];
uniform vec3  uCarHi[${CARS_MAX}];
bool carBack(vec2 uv, ivec2 at, ivec2 size, out vec2 d) {
  d = vec2(0.0);
  bool near = false;
  for (int i = 0; i < uCarN; i++) near = near || (uv.x > uCarRect[i].x && uv.y > uCarRect[i].y && uv.x < uCarRect[i].z && uv.y < uCarRect[i].w);
  if (!near) return false;
  ivec2 best = at;
  float z = 2.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 t = clamp(at + ivec2(x, y), ivec2(0), size - 1);
    float s = texelFetch(uDepth, t, 0).r;
    if (s < z) { z = s; best = t; }
  }
  // a sample's centre saw the scene at its centre less the jitter
  vec2 n = (vec2(best) + 0.5) / vec2(size) * 2.0 - 1.0 - uJit;
  vec4 p = vec4(n, z * 2.0 - 1.0, 1.0);
  for (int i = 0; i < uCarN; i++) {
    vec4 q = uCarTo[i] * p;
    q.xyz /= q.w;
    if (any(lessThan(q.xyz, uCarLo[i])) || any(greaterThan(q.xyz, uCarHi[i]))) continue;
    vec4 c = uCarPrev[i] * p;
    if (c.w <= 0.0) return false;
    d = (c.xy / c.w - n) * 0.5;
    return true;
  }
  return false;
}`;

const FULL_VERT = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUV = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const TAA_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uCur;          // this frame, resolved, jittered, premultiplied
uniform sampler2D uHist;         // last frame's output
uniform highp sampler2D uDepth;  // this frame's depth, resolved
uniform mat4  uReproj;           // this frame's NDC (unjittered) to last frame's clip
uniform vec2  uJit;              // this frame's jitter, NDC
uniform vec2  uTexel;
uniform float uAlpha;
uniform float uMotionAlpha;
uniform float uMotionPx;
uniform float uClip;
uniform float uClipBoost;
uniform float uReset;
uniform float uDebug;
${CAR_GLSL}
out vec4 outColor;
vec3 toYCoCg(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
// ⚠ RESOLVED IN A COMPRESSED SPACE, NOT IN RAW HDR. A lit window is several times brighter than
// white in the float target, and blended and clamped as it is one bright sample owns the result, so
// the window grids went on flickering under TAA (most of the shimmer left in a crawl, 2026-10-18).
// c / (1 + max(c)) going in and its inverse coming out keeps every sample's vote about the same size.
vec4 tmIn(vec4 c) { return vec4(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a); }
vec4 tmOut(vec4 c) { return vec4(c.rgb / max(1e-4, 1.0 - max(c.r, max(c.g, c.b))), c.a); }
// Catmull-Rom in five bilinear taps (Jimenez): the history is resampled at a fraction of a pixel
// every frame, and plain bilinear would blur it a little more each time.
vec4 history(vec2 uv) {
  vec2 res = 1.0 / uTexel;
  vec2 pos = uv * res;
  vec2 c = floor(pos - 0.5) + 0.5;
  vec2 f = pos - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (c - 1.0) * uTexel, t3 = (c + 2.0) * uTexel, t12 = (c + w2 / w12) * uTexel;
  float a = w12.x * w0.y, b = w0.x * w12.y, m = w12.x * w12.y, d = w3.x * w12.y, e = w12.x * w3.y;
  vec4 s = texture(uHist, vec2(t12.x, t0.y)) * a + texture(uHist, vec2(t0.x, t12.y)) * b
         + texture(uHist, t12) * m + texture(uHist, vec2(t3.x, t12.y)) * d + texture(uHist, vec2(t12.x, t3.y)) * e;
  return max(s / (a + b + m + d + e), vec4(0.0));
}
void main() {
  vec4 curRaw = texture(uCur, vUV);
  vec4 cur = tmIn(curRaw);
  if (uReset > 0.5) { outColor = uDebug > 0.5 ? vec4(1.0, 0.0, 0.0, 1.0) : curRaw; return; }
  // The 3x3 neighbourhood's mean and spread, in YCoCg with alpha as a fourth axis (the sky is
  // transparent, so an edge against it is an alpha edge too).
  vec4 m1 = vec4(0.0), m2 = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec4 s = tmIn(texture(uCur, vUV + vec2(float(x), float(y)) * uTexel));
    vec4 q = vec4(toYCoCg(s.rgb), s.a);
    m1 += q; m2 += q * q;
  }
  m1 /= 9.0; m2 /= 9.0;
  vec4 sig = sqrt(max(vec4(0.0), m2 - m1 * m1)) * uClip;
  float z = texture(uDepth, vUV).r;
  if (uDebug > 1.5 && uDebug < 2.5) { outColor = vec4(vec3(pow(z, 64.0)), 1.0); return; }
  // ⚠ THE PIXEL'S OWN POSITION, NOT ITS JITTERED ONE. The history stands for the unjittered picture
  // and only the current sample carries the jitter, which is the point of it. Subtracting the jitter
  // here sampled the history half a pixel off in a different direction every frame, so a still
  // camera's picture wandered with the Halton sequence: 9.4% of a still frame changed each frame
  // with the history at 98% (2026-10-18). Only the cars' motion reads uJit here (carBack).
  vec4 pc = uReproj * vec4(vUV * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  if (pc.w <= 0.0) { outColor = uDebug > 0.5 ? vec4(1.0, 0.0, 1.0, 1.0) : curRaw; return; }
  vec2 puv = (pc.xy / pc.w) * 0.5 + 0.5, carD;
  if (carBack(vUV, ivec2(gl_FragCoord.xy), textureSize(uDepth, 0), carD)) puv = vUV + carD;
  if (puv.x < 0.0 || puv.y < 0.0 || puv.x > 1.0 || puv.y > 1.0) { outColor = uDebug > 0.5 ? vec4(0.0, 0.0, 1.0, 1.0) : curRaw; return; }
  vec4 h = tmIn(history(puv));
  vec4 hy = vec4(toYCoCg(h.rgb), h.a);
  vec4 hq = clamp(hy, m1 - sig, m1 + sig);
  h = vec4(fromYCoCg(hq.xyz), clamp(hq.w, 0.0, 1.0));
  float moved = length((puv - vUV) / uTexel);
  float k = mix(uAlpha, uMotionAlpha, clamp(moved / max(0.001, uMotionPx), 0.0, 1.0));
  // ⚠ A CLAMPED HISTORY IS A STALE ONE. A thin ink line a figure walked off is far outside the floor's
  // range, and the clamp only pulls it to the edge of the floor's grain, where at 10% a frame it
  // lingered as a faint trail of outlines behind anyone moving (2026-12-09). How far the clamp had to
  // pull it, against the neighbourhood's own spread, says how much to trust the current frame instead.
  float pulled = length((hy - hq).xw) / max(0.02, sig.x + sig.w);
  k = max(k, clamp(pulled * uClipBoost, 0.0, 1.0));
  outColor = tmOut(mix(h, cur, k));
  if (uDebug > 0.5) outColor = vec4(clamp(moved / 4.0, 0.0, 1.0), 1.0, 0.0, 1.0);
  if (uDebug > 2.5) outColor = vec4(clamp(moved / 16.0, 0.0, 1.0), clamp(z, 0.0, 1.0), puv.y - vUV.y + 0.5, 1.0);
}`;

// ── THE UPSCALING RESOLVE (RENDER_TUNE.glTaau) ──
// The same resolve with the current frame smaller than the history. Each output pixel gathers the 3x3 input samples
// round where it falls in the input, each weighted by a Gaussian of its distance from the output pixel's centre,
// measured where the jitter put that sample this frame (an input pixel's centre saw the scene at its centre minus the
// jitter). The nearest sample's weight is also how much this frame can say about this pixel, so the blend toward the
// current frame scales with it: a pixel no sample landed near this frame keeps its history, and the next phases fill
// it. The neighbourhood clamp is over the same 3x3, in the same compressed YCoCg as the resolve above.
const TAAU_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uCur;          // this frame, at the input size, jittered, premultiplied
uniform sampler2D uHist;         // last frame's output, at the output size
uniform highp sampler2D uDepth;  // this frame's depth, at the input size
uniform mat4  uReproj;
uniform vec2  uJit;              // this frame's jitter, NDC
uniform vec2  uTexel;            // one output pixel
uniform vec2  uIn;               // the input size, px
uniform float uAlpha;
uniform float uMotionAlpha;
uniform float uMotionPx;
uniform float uClip;
uniform float uClipBoost;
uniform float uSigma;
uniform float uReset;
${CAR_GLSL}
out vec4 outColor;
vec3 toYCoCg(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
vec4 tmIn(vec4 c) { return vec4(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a); }
vec4 tmOut(vec4 c) { return vec4(c.rgb / max(1e-4, 1.0 - max(c.r, max(c.g, c.b))), c.a); }
vec4 history(vec2 uv) {
  vec2 res = 1.0 / uTexel;
  vec2 pos = uv * res;
  vec2 c = floor(pos - 0.5) + 0.5;
  vec2 f = pos - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 t0 = (c - 1.0) * uTexel, t3 = (c + 2.0) * uTexel, t12 = (c + w2 / w12) * uTexel;
  float a = w12.x * w0.y, b = w0.x * w12.y, m = w12.x * w12.y, d = w3.x * w12.y, e = w12.x * w3.y;
  vec4 s = texture(uHist, vec2(t12.x, t0.y)) * a + texture(uHist, vec2(t0.x, t12.y)) * b
         + texture(uHist, t12) * m + texture(uHist, vec2(t3.x, t12.y)) * d + texture(uHist, vec2(t12.x, t3.y)) * e;
  return max(s / (a + b + m + d + e), vec4(0.0));
}
void main() {
  // where this output pixel's centre falls among the input's samples, in input pixels; the samples moved by the jitter
  vec2 jitPx = uJit * 0.5 * uIn;
  vec2 q = vUV * uIn - 0.5 + jitPx;
  ivec2 base = ivec2(floor(q + 0.5));
  ivec2 hi = ivec2(uIn) - 1;
  vec4 acc = vec4(0.0), m1 = vec4(0.0), m2 = vec4(0.0);
  float ws = 0.0, near = 0.0, s2 = 2.0 * uSigma * uSigma;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 t = clamp(base + ivec2(x, y), ivec2(0), hi);
    vec4 sRaw = texelFetch(uCur, t, 0);
    vec2 d = vec2(t) - q;
    float w = exp(-dot(d, d) / s2);
    vec4 s = tmIn(sRaw);
    acc += s * w; ws += w; near = max(near, w);
    vec4 qy = vec4(toYCoCg(s.rgb), s.a);
    m1 += qy; m2 += qy * qy;
  }
  vec4 cur = acc / max(ws, 1e-5);
  if (uReset > 0.5) { outColor = tmOut(cur); return; }
  m1 /= 9.0; m2 /= 9.0;
  vec4 sig = sqrt(max(vec4(0.0), m2 - m1 * m1)) * uClip;
  // the depth under this output pixel: the input sample it falls in (NEAREST)
  float z = texelFetch(uDepth, clamp(ivec2(vUV * uIn), ivec2(0), hi), 0).r;
  vec4 pc = uReproj * vec4(vUV * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  if (pc.w <= 0.0) { outColor = tmOut(cur); return; }
  vec2 puv = (pc.xy / pc.w) * 0.5 + 0.5, carD;
  if (carBack(vUV, base, ivec2(uIn), carD)) puv = vUV + carD;
  if (puv.x < 0.0 || puv.y < 0.0 || puv.x > 1.0 || puv.y > 1.0) { outColor = tmOut(cur); return; }
  vec4 h = tmIn(history(puv));
  vec4 hy = vec4(toYCoCg(h.rgb), h.a);
  vec4 hq = clamp(hy, m1 - sig, m1 + sig);
  h = vec4(fromYCoCg(hq.xyz), clamp(hq.w, 0.0, 1.0));
  float moved = length((puv - vUV) / uTexel);
  float k = mix(uAlpha, uMotionAlpha, clamp(moved / max(0.001, uMotionPx), 0.0, 1.0));
  float pulled = length((hy - hq).xw) / max(0.02, sig.x + sig.w);
  k = max(k, clamp(pulled * uClipBoost, 0.0, 1.0));
  // how near a sample landed this frame: none near, and the history carries this pixel
  k *= near;
  outColor = tmOut(mix(h, cur, k));
}`;

// ── THE SHARPEN AFTER THE RESOLVE (RENDER_TUNE.glTaaSharpen) ──
// AMD's robust contrast-adaptive sharpening (FSR 1 RCAS), in the resolve's compressed space so a lit window doesn't
// own it: the cross of four neighbours is subtracted from the centre, by as much as the neighbourhood allows without
// going outside its own range, so an edge gets crisper and never rings.
const RCAS_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uSrc;
uniform float uSharp;            // 0 none, 1 the most RCAS allows
out vec4 outColor;
vec4 tmIn(vec4 c) { return vec4(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a); }
vec4 tmOut(vec4 c) { return vec4(c.rgb / max(1e-4, 1.0 - max(c.r, max(c.g, c.b))), c.a); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hi = textureSize(uSrc, 0) - 1;
  vec4 e = tmIn(texelFetch(uSrc, p, 0));
  vec3 b = tmIn(texelFetch(uSrc, clamp(p + ivec2(0, -1), ivec2(0), hi), 0)).rgb;
  vec3 d = tmIn(texelFetch(uSrc, clamp(p + ivec2(-1, 0), ivec2(0), hi), 0)).rgb;
  vec3 f = tmIn(texelFetch(uSrc, clamp(p + ivec2(1, 0), ivec2(0), hi), 0)).rgb;
  vec3 h = tmIn(texelFetch(uSrc, clamp(p + ivec2(0, 1), ivec2(0), hi), 0)).rgb;
  vec3 mn = min(min(b, d), min(f, h)), mx = max(max(b, d), max(f, h));
  vec3 hitMin = mn / max(4.0 * mx, 1e-4);
  vec3 hitMax = (1.0 - mx) / min(4.0 * mn - 4.0, -1e-4);
  vec3 lobeC = max(-hitMin, hitMax);
  float lobe = max(-0.1875, min(max(lobeC.r, max(lobeC.g, lobeC.b)), 0.0)) * uSharp;
  vec3 c = (lobe * (b + d + f + h) + e.rgb) / (4.0 * lobe + 1.0);
  outColor = tmOut(vec4(clamp(c, 0.0, 0.999), e.a));
}`;

function linkPair(gl, frag, name) {
  const warm = takeWarm(gl, FULL_VERT, frag);
  if (warm) return gl.getProgramParameter(warm, gl.LINK_STATUS) ? warm : null;
  try {
    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, FULL_VERT, name + ' vertex'));
    gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, frag, name + ' fragment'));
    gl.linkProgram(prog);
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
  } catch { return null; }
}

function link(gl) {
  const warm = takeWarm(gl, FULL_VERT, TAA_FRAG);
  if (warm) return gl.getProgramParameter(warm, gl.LINK_STATUS) ? warm : null;
  try {
    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, FULL_VERT, 'taa vertex'));
    gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, TAA_FRAG, 'taa fragment'));
    gl.linkProgram(prog);
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
  } catch { return null; }
}

// The cars' uniforms, for either resolve: where they are, and this frame's in them.
const carUniforms = (gl, prog) => { const U = (n) => gl.getUniformLocation(prog, n); return { n: U('uCarN'), rect: U('uCarRect'), to: U('uCarTo'), prev: U('uCarPrev'), lo: U('uCarLo'), hi: U('uCarHi') }; };
const CB = { rect: new Float32Array(4 * CARS_MAX), to: new Float32Array(16 * CARS_MAX), prev: new Float32Array(16 * CARS_MAX), lo: new Float32Array(3 * CARS_MAX), hi: new Float32Array(3 * CARS_MAX) };
function setCars(gl, L, cars) {
  const n = cars ? Math.min(cars.length, CARS_MAX) : 0;
  gl.uniform1i(L.n, n);
  if (!n) return;
  for (let i = 0; i < n; i++) { const c = cars[i]; CB.rect.set(c.rect, i * 4); CB.to.set(c.to, i * 16); CB.prev.set(c.prev, i * 16); CB.lo.set(c.lo, i * 3); CB.hi.set(c.hi, i * 3); }
  gl.uniform4fv(L.rect, CB.rect); gl.uniformMatrix4fv(L.to, false, CB.to); gl.uniformMatrix4fv(L.prev, false, CB.prev); gl.uniform3fv(L.lo, CB.lo); gl.uniform3fv(L.hi, CB.hi);
}

// The resolve and its two history buffers, for one context. `makeTarget(w, h)` is hdr.js's own
// RGBA16F target maker, so the history is the same format as the scene. null if it won't link.
export function createTAA(gl, makeTarget) {
  const prog = link(gl);
  if (!prog) return null;
  const U = (n) => gl.getUniformLocation(prog, n);
  const u = {
    cur: U('uCur'), hist: U('uHist'), depth: U('uDepth'), reproj: U('uReproj'), jit: U('uJit'), texel: U('uTexel'),
    alpha: U('uAlpha'), motionAlpha: U('uMotionAlpha'), motionPx: U('uMotionPx'), clip: U('uClip'), clipBoost: U('uClipBoost'), reset: U('uReset'), debug: U('uDebug'),
    cars: carUniforms(gl, prog),
  };
  const vao = gl.createVertexArray();
  // the upscaling resolve and the sharpen, linked the first time a frame asks for them
  let up = null, upU = null, upTried = false, sh = null, shU = null, shTried = false;
  function upProg() {
    if (!up && !upTried) {
      upTried = true; up = linkPair(gl, TAAU_FRAG, 'taa upscale');
      if (up) { const V = (n) => gl.getUniformLocation(up, n); upU = { cur: V('uCur'), hist: V('uHist'), depth: V('uDepth'), reproj: V('uReproj'), jit: V('uJit'), texel: V('uTexel'), inSize: V('uIn'), alpha: V('uAlpha'), motionAlpha: V('uMotionAlpha'), motionPx: V('uMotionPx'), clip: V('uClip'), clipBoost: V('uClipBoost'), sigma: V('uSigma'), reset: V('uReset'), cars: carUniforms(gl, up) }; }
    }
    return up;
  }
  let hist = [null, null], W = 0, H = 0, i = 0, primed = false;
  const M = new Float32Array(16);
  function free() {
    for (const t of hist) if (t) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }
    hist = [null, null]; W = H = 0; primed = false;
  }
  // Resolves `curTex` against the history into the other history buffer and returns it.
  // `o` is { reproj (16 numbers, or null), jit: { x, y }, reset, cars (carMotion's, or null) }.
  function run(curTex, depthTex, w, h, o) {
    if (w !== W || h !== H || !hist[0]) {
      free();
      hist = [makeTarget(w, h), makeTarget(w, h)];
      if (!hist[0] || !hist[1]) { free(); return null; }
      W = w; H = h;
    }
    const prev = hist[i], next = hist[1 - i];
    i = 1 - i;
    const reset = !primed || !!o.reset || !o.reproj;
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
    gl.viewport(0, 0, w, h);
    if (o.inW && (o.inW !== w || o.inH !== h)) {
      // the upscaling resolve: the current frame and its depth at o.inW x o.inH
      if (!upProg()) { i = 1 - i; return null; }
      gl.useProgram(up);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, curTex); gl.uniform1i(upU.cur, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, prev.tex); gl.uniform1i(upU.hist, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, depthTex); gl.uniform1i(upU.depth, 2);
      if (o.reproj) { M.set(o.reproj); gl.uniformMatrix4fv(upU.reproj, false, M); }
      gl.uniform2f(upU.jit, o.jit ? o.jit.x : 0, o.jit ? o.jit.y : 0);
      gl.uniform2f(upU.texel, 1 / w, 1 / h);
      gl.uniform2f(upU.inSize, o.inW, o.inH);
      gl.uniform1f(upU.alpha, TAA_TUNE.alpha);
      gl.uniform1f(upU.motionAlpha, TAA_TUNE.motionAlpha);
      gl.uniform1f(upU.motionPx, TAA_TUNE.motionPx);
      gl.uniform1f(upU.clip, TAA_TUNE.clip);
      gl.uniform1f(upU.clipBoost, TAA_TUNE.clipBoost);
      gl.uniform1f(upU.sigma, TAA_TUNE.upSigma);
      gl.uniform1f(upU.reset, reset ? 1 : 0);
      setCars(gl, upU.cars, reset ? null : o.cars);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (const k of [2, 1, 0]) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); }
      gl.bindVertexArray(null);
      primed = true;
      return next;
    }
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, curTex); gl.uniform1i(u.cur, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, prev.tex); gl.uniform1i(u.hist, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, depthTex); gl.uniform1i(u.depth, 2);
    if (o.reproj) { M.set(o.reproj); gl.uniformMatrix4fv(u.reproj, false, M); }
    gl.uniform2f(u.jit, o.jit ? o.jit.x : 0, o.jit ? o.jit.y : 0);
    gl.uniform2f(u.texel, 1 / w, 1 / h);
    gl.uniform1f(u.alpha, TAA_TUNE.alpha);
    gl.uniform1f(u.motionAlpha, TAA_TUNE.motionAlpha);
    gl.uniform1f(u.motionPx, TAA_TUNE.motionPx);
    gl.uniform1f(u.clip, TAA_TUNE.clip);
    gl.uniform1f(u.clipBoost, TAA_TUNE.clipBoost);
    gl.uniform1f(u.reset, reset ? 1 : 0);
    setCars(gl, u.cars, reset ? null : o.cars);
    gl.uniform1f(u.debug, TAA_TUNE.debug > 0 ? TAA_TUNE.debug : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Debug 3: read the probe points (TAA_TUNE.probe, device px from the bottom left) back as floats.
    if (TAA_TUNE.debug === 3 && TAA_TUNE.probe) {
      const f = new Float32Array(4);
      TAA_TUNE.probed = TAA_TUNE.probe.map(([x, y]) => { gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, f); return Array.from(f); });
    }
    for (const k of [2, 1, 0]) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null);
    primed = true;
    return next;
  }
  // The resolve's output (`srcTex`, w x h) sharpened into `fbo` (RCAS_FRAG). False when it won't link, and the caller
  // copies instead.
  function sharpen(srcTex, fbo, w, h, amount) {
    if (!sh && !shTried) { shTried = true; sh = linkPair(gl, RCAS_FRAG, 'taa sharpen'); if (sh) shU = { src: gl.getUniformLocation(sh, 'uSrc'), sharp: gl.getUniformLocation(sh, 'uSharp') }; }
    if (!sh) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(sh);
    gl.bindVertexArray(vao);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex); gl.uniform1i(shU.src, 0);
    gl.uniform1f(shU.sharp, Math.min(1, amount));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    return true;
  }
  return { run, free, sharpen, get primed() { return primed; } };
}

declareProgram(FULL_VERT, TAA_FRAG);
declareProgram(FULL_VERT, TAAU_FRAG);
declareProgram(FULL_VERT, RCAS_FRAG);
