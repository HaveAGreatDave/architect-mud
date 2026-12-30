// VALUE NOISE FROM A TEXTURE (glass-modern.md item 11): the floor's `vnoise2` hash, baked once into a 512 by 512
// half-float texture and read with one filtered fetch, so a shader that wants value noise in many places doesn't
// carry the integer hash inlined at every call. D3D inlines every function call, and the floor's 68 calls of the
// hash were two-thirds of its link time (6.8 s against 2.1 s with the texture, 2026-12-06).
//
// Its texels are the hash (`vn2h` below is the GLSL one's integer mix, done in 32 bits with Math.imul), stored as
// halves, and the smoothstep is folded into the coordinate so the GPU's bilinear filter does vnoise2's blend: the
// same curve, to the filter's precision. Past one 512-cell period the pattern repeats instead of carrying on.
// Four texelFetch calls with the blend in the shader linked no faster than the maths it replaced. So it's for grain nothing has to
// agree with: anything the CPU raster also computes (floor.js's relief, the far ground, the coast wobble) stays on
// the maths.
//
// `VNOISE_T_GLSL` defines `vnoiseT(x, y)`. With `#define VNOISE_MATH` before it, `vnoiseT` is `vnoise2` itself,
// which must then be defined first: that's RENDER_TUNE.glNoiseTex 0, the old program exactly.

export const VNOISE_N = 512;
export const VNOISE_UNIT = 14;

function vn2h(a, b) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 0xffff) / 65535;
}

export function valueNoiseData(N = VNOISE_N) {
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) out[y * N + x] = vn2h(x, y);
  return out;
}

// ⚠ A LOSS HAS TO DROP THE TEXTURE WHEN IT HAPPENS. isContextLost() is false again once the context is restored, so a
// cache that only asks that hands back the dead texture for good, and every noise reads 0: ash land went black.
const dropOnLoss = (gl, cache) => gl.canvas?.addEventListener?.('webglcontextlost', () => cache.delete(gl), { once: true });

let DATA = null;
const TEX = new WeakMap();
// One R16F texture per real context (a handed or tracked context is unwrapped, as core/bluenoise.js does), LINEAR and
// REPEAT: R16F is filterable in WebGL2 where R32F isn't.
export function valueNoiseTexture(ctx) {
  const gl = ctx.__raw || ctx;
  let t = TEX.get(gl);
  if (t && !gl.isContextLost()) return t;
  if (typeof gl.createTexture !== 'function') return null; // a gate's fake GL: nothing to sample
  if (!DATA) DATA = valueNoiseData();
  t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, VNOISE_N, VNOISE_N, 0, gl.RED, gl.FLOAT, DATA);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindTexture(gl.TEXTURE_2D, null);
  TEX.set(gl, t); dropOnLoss(gl, TEX);
  return t;
}

// Bind it on VNOISE_UNIT and point the program's sampler at it. `loc` is the program's uVNoise location (null in
// the maths build, which has no sampler: then nothing is bound).
export function bindValueNoise(gl, loc) {
  if (loc == null || typeof (gl.__raw || gl).createTexture !== 'function') return;
  gl.activeTexture(gl.TEXTURE0 + VNOISE_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, valueNoiseTexture(gl));
  gl.uniform1i(loc, VNOISE_UNIT);
  gl.activeTexture(gl.TEXTURE0);
}

export const VNOISE_T_GLSL = `
#ifdef VNOISE_MATH
#define vnoiseT vnoise2
#else
uniform highp sampler2D uVNoise;
float vnoiseT(float x, float y) {
  vec2 q = vec2(x, y), i = floor(q), f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  return texture(uVNoise, (i + f + 0.5) * (1.0 / ${VNOISE_N}.0)).r;
}
#endif
`;

// ── AND IN 3-D, FOR THE CLOSE-UP FIGURE ─────────────────────────────────────────────────────────
// figure-hd.js's `vn3` is eight sine hashes a call, and it's called 59 times: inlined, that was a fifth of the figure's
// link (85 s against 66 s, 2026-12-06). This is the same smooth value noise from a 128-cell cube, one trilinear fetch
// with the smoothstep folded into the coordinate. The sine hash never matched from one GPU to another anyway (it's
// fract of a large float), so this is its own pattern with the same look; it repeats every 128 cells, 6 cm at the
// finest grain the figure asks for (2,200 cells a metre).
export const VNOISE3_N = 128;
export const VNOISE3_UNIT = 10;

function vn3h(a, b, c) {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 0xffff) / 65535;
}

let DATA3 = null;
function planes3(out, from, to) {
  const N = VNOISE3_N;
  for (let z = from; z < to; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) out[(z * N + y) * N + x] = vn3h(x, y, z);
  return out;
}
// The cube worked out a few planes at a time, for a page that knows it will want it (tv-stage.js warmTvPictures): in
// one go it was 0.16 s of the frame a TV's first person was drawn in.
export async function readyValueNoise3(step = 4) {
  if (DATA3) return;
  const N = VNOISE3_N, out = new Float32Array(N * N * N);
  for (let z = 0; z < N && !DATA3; z += step) { planes3(out, z, Math.min(N, z + step)); await new Promise((r) => setTimeout(r, 0)); }
  DATA3 ??= out;
}
const TEX3 = new WeakMap();
export function valueNoise3Texture(ctx) {
  const gl = ctx.__raw || ctx;
  let t = TEX3.get(gl);
  if (t && !gl.isContextLost()) return t;
  if (typeof gl.createTexture !== 'function') return null; // a gate's fake GL: nothing to sample
  if (!DATA3) DATA3 = planes3(new Float32Array(VNOISE3_N ** 3), 0, VNOISE3_N);
  t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, VNOISE3_N, VNOISE3_N, VNOISE3_N, 0, gl.RED, gl.FLOAT, DATA3);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  gl.bindTexture(gl.TEXTURE_3D, null);
  TEX3.set(gl, t); dropOnLoss(gl, TEX3);
  return t;
}
export function bindValueNoise3(gl, loc) {
  if (loc == null || typeof (gl.__raw || gl).createTexture !== 'function') return;
  gl.activeTexture(gl.TEXTURE0 + VNOISE3_UNIT);
  gl.bindTexture(gl.TEXTURE_3D, valueNoise3Texture(gl));
  gl.uniform1i(loc, VNOISE3_UNIT);
  gl.activeTexture(gl.TEXTURE0);
}
