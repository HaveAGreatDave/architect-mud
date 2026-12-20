// THE GRADES OVER THE FINISHED FRAME, DRAWN IN GL (docs/proposals/glass-120.md, phase 5 step 2).
//
// After the world and the clouds, the 2-D frame grades the whole picture: the night lift (a white soft-light
// fill), the region grade and the storm grade (windshield.js gradeOps). Each is a fill in one of the canvas's
// blend modes, a flat colour or a gradient, over a rect. When the frame up to there is still held in the world's
// GL canvas (windshield.js RENDER_TUNE.gradeGL), they're done here instead, on that canvas, before the one paste.
//
// The canvas isn't readable while it's drawn to, so its colour is copied into a texture first, and one
// full-screen pass then runs every fill in order on each pixel, with the compositing spec's formulas (W3C
// Compositing and Blending Level 1) over an opaque backdrop: result = (1 - a) * Cb + a * B(Cb, Cs), and
// 'lighter' adds. Gradients interpolate unpremultiplied, as a canvas gradient does, and each fill's result
// is rounded to eight bits, as the 2-D canvas stores it between fills.
//
// An op: { m: mode, a: globalAlpha, c: [r, g, b] 0-255 (a flat fill) or g: { t: 'r'|'l', p: [...], s: [[t, r, g, b, a], ...] },
// r: [x, y, w, h] }, in the 2-D canvas's device pixels (windshield.js maps them through its transform).
import { layerProgram } from './core/program.js';
import { texture2D } from './core/texture.js';

const MAX = 16;
const MODES = { 'source-over': 0, multiply: 1, 'soft-light': 2, lighten: 3, saturation: 4, lighter: 5 };
export const gradeModeOk = (m) => m in MODES;
export const GRADE_MAX = MAX;

const VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
// uA: mode, alpha, kind (0 flat, 1 radial, 2 linear), stops. uC: flat colour. uG: radial (cx, cy, r0, r1) or linear
// (x0, y0, x1, y1). uR: the rect. uT: the stops' offsets. uS0..2: the stops' colours, unpremultiplied.
const FS = `#version 300 es
precision highp float;
uniform sampler2D uFrame;
uniform vec2 uRes;
uniform vec2 uScale;
uniform int uN;
uniform vec4 uA[${MAX}];
uniform vec4 uC[${MAX}];
uniform vec4 uG[${MAX}];
uniform vec4 uR[${MAX}];
uniform vec4 uT[${MAX}];
uniform vec4 uS0[${MAX}];
uniform vec4 uS1[${MAX}];
uniform vec4 uS2[${MAX}];
out vec4 outColor;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) {
  float l = lum(c), n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-6);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-6);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lum(c))); }
float sat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s) {
  float n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b));
  return x > n ? (c - n) * s / (x - n) : vec3(0.0);
}
vec3 softD(vec3 b) { return mix(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25))); }
vec3 softLight(vec3 b, vec3 s) {
  vec3 lo = b - (1.0 - 2.0 * s) * b * (1.0 - b);
  vec3 hi = b + (2.0 * s - 1.0) * (softD(b) - b);
  return mix(hi, lo, step(s, vec3(0.5)));
}
vec4 stopAt(int i, float t) {
  vec4 T = uT[i]; int n = int(uA[i].w + 0.5);
  if (t <= T.x) return uS0[i];
  if (t <= T.y || n < 3) return t >= T.y ? uS1[i] : mix(uS0[i], uS1[i], (t - T.x) / max(T.y - T.x, 1e-6));
  if (t <= T.z) return mix(uS1[i], uS2[i], (t - T.y) / max(T.z - T.y, 1e-6));
  return uS2[i];
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec3 cb = texelFetch(uFrame, px, 0).rgb;
  // the 2-D canvas's device pixels, from the top left
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale;
  for (int i = 0; i < ${MAX}; i++) {
    if (i >= uN) break;
    vec4 R = uR[i];
    if (p.x < R.x || p.y < R.y || p.x >= R.x + R.z || p.y >= R.y + R.w) continue;
    vec4 A = uA[i];
    vec4 src;
    if (A.z < 0.5) src = vec4(uC[i].rgb, 1.0);
    else {
      vec4 G = uG[i]; float t;
      if (A.z < 1.5) t = (distance(p, G.xy) - G.z) / max(G.w - G.z, 1e-6);
      else { vec2 d = G.zw - G.xy; t = dot(p - G.xy, d) / max(dot(d, d), 1e-6); }
      src = stopAt(i, clamp(t, 0.0, 1.0));
    }
    float a = clamp(A.y * src.a, 0.0, 1.0);
    vec3 cs = src.rgb, r;
    if (A.x > 4.5) r = cb + cs * a;
    else {
      vec3 B = A.x < 0.5 ? cs : A.x < 1.5 ? cb * cs : A.x < 2.5 ? softLight(cb, cs) : A.x < 3.5 ? max(cb, cs)
        : setLum(setSat(cb, sat(cs)), lum(cb));
      r = (1.0 - a) * cb + a * B;
    }
    cb = floor(clamp(r, 0.0, 1.0) * 255.0 + 0.5) / 255.0;
  }
  outColor = vec4(cb, 1.0);
}`;

const layers = new WeakMap();
function layerFor(gl) {
  let L = layers.get(gl);
  if (L) return L;
  const prog = layerProgram(gl, VS, FS, 'grade');
  const loc = {};
  for (const k of ['uFrame', 'uRes', 'uScale', 'uN', 'uA', 'uC', 'uG', 'uR', 'uT', 'uS0', 'uS1', 'uS2']) loc[k] = gl.getUniformLocation(prog, k);
  L = { prog, loc, vao: gl.createVertexArray(), tex: null, w: 0, h: 0,
    A: new Float32Array(MAX * 4), C: new Float32Array(MAX * 4), G: new Float32Array(MAX * 4), R: new Float32Array(MAX * 4),
    T: new Float32Array(MAX * 4), S0: new Float32Array(MAX * 4), S1: new Float32Array(MAX * 4), S2: new Float32Array(MAX * 4) };
  layers.set(gl, L);
  return L;
}

// Grades the canvas in place: `u` is { ops, w, h } (w and h: the 2-D canvas's device size). Returns how many fills ran,
// 0 if there was nothing to do. State goes back as drawUnder leaves it: no blend, the default framebuffer.
export function drawGrade(gl, canvas, u) {
  const ops = u && u.ops;
  if (!ops || !ops.length) return 0;
  // more fills than the pass takes, or a mode it doesn't know: 0, and the canvas paints them
  if (ops.length > MAX || ops.some((o) => !(o.m in MODES) || (o.g && o.g.s.length > 3))) return 0;
  const L = layerFor(gl), W = canvas.width, H = canvas.height;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  gl.colorMask(true, true, true, true);
  gl.activeTexture(gl.TEXTURE0);
  if (L.w !== W || L.h !== H) {
    if (L.tex) gl.deleteTexture(L.tex);
    L.tex = texture2D(gl, { w: W, h: H, filter: gl.NEAREST });
    L.w = W; L.h = H;
  }
  gl.bindTexture(gl.TEXTURE_2D, L.tex);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
  const { A, C, G, R, T, S0, S1, S2 } = L;
  A.fill(0); C.fill(0); G.fill(0); R.fill(0); T.fill(0); S0.fill(0); S1.fill(0); S2.fill(0);
  ops.forEach((o, i) => {
    const k = i * 4, g = o.g;
    A[k] = MODES[o.m]; A[k + 1] = o.a; A[k + 2] = g ? (g.t === 'r' ? 1 : 2) : 0; A[k + 3] = g ? g.s.length : 0;
    R[k] = o.r[0]; R[k + 1] = o.r[1]; R[k + 2] = o.r[2]; R[k + 3] = o.r[3];
    if (!g) { C[k] = o.c[0] / 255; C[k + 1] = o.c[1] / 255; C[k + 2] = o.c[2] / 255; return; }
    // radial: [x0, y0, r0, x1, y1, r1], concentric (gradeOps checks); linear: [x0, y0, x1, y1]
    if (g.t === 'r') { G[k] = g.p[0]; G[k + 1] = g.p[1]; G[k + 2] = g.p[2]; G[k + 3] = g.p[5]; }
    else { G[k] = g.p[0]; G[k + 1] = g.p[1]; G[k + 2] = g.p[2]; G[k + 3] = g.p[3]; }
    const S = [S0, S1, S2];
    g.s.forEach((s, j) => { T[k + j] = s[0]; const D = S[j]; D[k] = s[1] / 255; D[k + 1] = s[2] / 255; D[k + 2] = s[3] / 255; D[k + 3] = s[4]; });
  });
  gl.useProgram(L.prog);
  const lc = L.loc;
  gl.uniform1i(lc.uFrame, 0);
  gl.uniform2f(lc.uRes, W, H);
  gl.uniform2f(lc.uScale, W / u.w, H / u.h);
  gl.uniform1i(lc.uN, ops.length);
  gl.uniform4fv(lc.uA, A); gl.uniform4fv(lc.uC, C); gl.uniform4fv(lc.uG, G); gl.uniform4fv(lc.uR, R);
  gl.uniform4fv(lc.uT, T); gl.uniform4fv(lc.uS0, S0); gl.uniform4fv(lc.uS1, S1); gl.uniform4fv(lc.uS2, S2);
  gl.bindVertexArray(L.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.useProgram(null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return ops.length;
}
