// THE SKY AS A CUBE, FOR REFLECTIONS (RENDER_TUNE.glEnvCube).
//
// A building's reflection was a two-colour gradient off the reflected ray: the dimmed horizon colour
// above, the shadow colour below, and the skyline strip mixed over it. Glass reflected the weather's
// average and nothing of the sky itself. This renders the sky the GPU sky pass draws (SKY_DIR_GLSL in
// gl/sky.js: the hour's gradient, the sun's glow, the airglow and the galaxy band) into a small cube,
// with the overcast ceiling over it and the ground colour below the horizon, and a chain of blurred
// levels under it. The city's shader samples it along the reflected ray at a level picked by the
// surface's roughness: chrome and curtain glass read the sharp top level, brick a soft one.
//
// ⚠ IT IS REBUILT WHEN THE SKY CHANGES, NOT EVERY FRAME. The key below is the inputs rounded to what
// can be seen, so a frame where the hour has not moved costs one string compare.
// ⚠ EIGHT BITS, ON PURPOSE. The sky is display values in 0..1, RGBA8 is renderable and filterable on
// every WebGL2 device, and generateMipmap needs both. A float cube would need EXT_color_buffer_float
// for nothing.
// ⚠ AT glEnvPrefilter 0 THE MIPS ARE A BOX FILTER. generateMipmap averages 2x2 texels, so a level
// is a blur of the right width but the wrong shape: no long GGX tail, and the sun's glow smears into
// a square. At 1 a second cube is made from the first by GGX importance sampling, one pass per level
// and face (prefilter below), and that's the one the city reads. Only on a rebuild, never per frame.
import { SKY_DIR_GLSL } from './sky.js';
import { nightLocs, setNightUniforms } from './night-sky.js';
import { compileShader } from './programs.js';

const SIZE = 32;
// The coarsest level the shader may ask for: 32, 16, 8, 4, 2, 1 is six levels, 0 to 5.
export const ENV_MAX_LOD = Math.log2(SIZE);

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

// The face directions are the GLES 3.0 cube-map table read backwards (the major axis and the s/t
// signs per face), so a texel written here is the texel a lookup along the same world direction
// reads. World axes as everywhere in GLASS: z up.
const FRAG = `#version 300 es
precision highp float;
uniform int uFace;
uniform float uSize;
uniform float uOvercast;
uniform vec3 uCeil;
uniform vec3 uGround;
out vec4 outColor;
${SKY_DIR_GLSL}
vec3 faceDir(int f, vec2 st) {
  vec2 c = st * 2.0 - 1.0;
  if (f == 0) return vec3(1.0, -c.y, -c.x);
  if (f == 1) return vec3(-1.0, -c.y, c.x);
  if (f == 2) return vec3(c.x, 1.0, c.y);
  if (f == 3) return vec3(c.x, -1.0, -c.y);
  if (f == 4) return vec3(c.x, -c.y, 1.0);
  return vec3(-c.x, -c.y, -1.0);
}
void main() {
  vec3 dir = normalize(faceDir(uFace, gl_FragCoord.xy / uSize));
  float band;
  vec3 col = skyDirColor(dir, SUN_LOBE_CUBE, band);
  float e = dir.z;
  // The overcast: the 2-D sky's ceiling colour over the dome, thicker toward the horizon as the
  // wash and the deck are. The sun's glow was already scaled down by the caller.
  // After dark the night model (gl/night-sky.js) already holds the deck, lit by the city under it.
  col = mix(col, uCeil, clamp(uOvercast, 0.0, 1.0) * mix(0.85, 0.6, clamp(e, 0.0, 1.0)) * (1.0 - uNightK));
  // Below the horizon a reflection sees the street, not more sky: the ground colour the old
  // gradient reflection used, eased in over a few degrees so the blurred levels carry the seam.
  col = mix(col, uGround, smoothstep(0.0, -0.08, e));
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;


// ── THE GGX PREFILTER (RENDER_TUNE.glEnvPrefilter; docs/proposals/glass-modern.md item 4) ─────────
//
// Karis (2013), "Real shading in Unreal Engine 4": with N = V = R, a level's texel is the sky
// averaged under a GGX lobe round its own direction, weighted by N.L. The shader picks the level as
// alpha times ENV_MAX_LOD, so level L here is filtered at GGX alpha L / ENV_MAX_LOD and the two
// agree without the shader changing its lookup. Level 0 is alpha 0: a copy of the source.
// ⚠ EACH SAMPLE READS THE SOURCE AT A LEVEL FROM ITS PDF (filtered importance sampling, Colbert &
// Krivanek 2007): a sample standing for a wide solid angle reads a blurred level, so 48 samples on a
// sky with the sun in it give a smooth lobe and not a scatter of bright dots.
const PRE_SAMPLES = 48;
const PRE_FRAG = `#version 300 es
precision highp float;
uniform samplerCube uSrc;
uniform int uFace;
uniform float uSize;
uniform float uAlpha;
uniform float uSrcSize;
out vec4 outColor;
vec3 faceDir(int f, vec2 st) {
  vec2 c = st * 2.0 - 1.0;
  if (f == 0) return vec3(1.0, -c.y, -c.x);
  if (f == 1) return vec3(-1.0, -c.y, c.x);
  if (f == 2) return vec3(c.x, 1.0, c.y);
  if (f == 3) return vec3(c.x, -1.0, -c.y);
  if (f == 4) return vec3(c.x, -c.y, 1.0);
  return vec3(-c.x, -c.y, -1.0);
}
float vdc(uint b) {
  b = (b << 16u) | (b >> 16u);
  b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u);
  b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u);
  return float(b) * 2.3283064365386963e-10;
}
void main() {
  vec3 N = normalize(faceDir(uFace, gl_FragCoord.xy / uSize));
  if (uAlpha <= 0.0) { outColor = vec4(textureLod(uSrc, N, 0.0).rgb, 1.0); return; }
  vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(up, N)), B = cross(N, T);
  float a2 = uAlpha * uAlpha;
  // A source texel's solid angle at level 0, for the pdf's level.
  float texSA = 4.0 * 3.14159265 / (6.0 * uSrcSize * uSrcSize);
  float maxLod = log2(uSrcSize);
  vec3 sum = vec3(0.0);
  float wSum = 0.0;
  for (int i = 0; i < ${PRE_SAMPLES}; i++) {
    float u = float(i) / ${PRE_SAMPLES}.0, v = vdc(uint(i));
    float phi = 6.28318531 * u;
    float ct = sqrt((1.0 - v) / (1.0 + (a2 - 1.0) * v)), st = sqrt(1.0 - ct * ct);
    vec3 H = T * (st * cos(phi)) + B * (st * sin(phi)) + N * ct;
    vec3 L = 2.0 * dot(N, H) * H - N;
    float nl = dot(N, L);
    if (nl > 0.0) {
      // GGX D, and the pdf with N = V: D * NoH / (4 VoH) is D / 4.
      float dd = ct * ct * (a2 - 1.0) + 1.0;
      float D = a2 / (3.14159265 * dd * dd);
      float sampSA = 1.0 / (float(${PRE_SAMPLES}) * D * 0.25 + 1e-4);
      float lod = clamp(0.5 * log2(sampSA / texSA) + 1.0, 0.0, maxLod);
      sum += textureLod(uSrc, L, lod).rgb * nl;
      wSum += nl;
    }
  }
  outColor = vec4(sum / max(wSum, 1e-4), 1.0);
}`;

const r = (v, q) => Math.round(v / q);
// ⚠ THE COLOURS ARE ROUNDED TO WHOLE 8-BIT STEPS, as `ceil` always was: `skyAt(hour)` interpolates
// them, so raw they changed with every hour the server sent and each change re-drew six faces and the
// mips, for a difference no channel can show.
const keyOf = (s, ground) => [
  ...[...(s.top || []), ...(s.hor || []), ...(s.sunCol || []), ...(s.ceil || [])].map((v) => Math.round(v)),
  ...(s.sunDir ? s.sunDir.map((v) => r(v, 0.01)) : ['-']), r(s.nightA || 0, 0.02), r(s.airglow || 0, 0.02),
  r(s.overcast || 0, 0.02), ...(ground || [0, 0, 0]).map((v) => r(v, 0.004)), s.nightK > 0 && s.night ? s.night.sig : '-',
].join(',');

// One per GL context. update() returns the cube texture, or null if it could not be built, which the
// caller reads as "use the gradient".
export function createEnvCube(gl) {
  let prog = null, loc = null, tex = null, fbo = null, vao = null, key = '', broken = false;
  // The prefiltered cube and its program, made the first time glEnvPrefilter asks.
  let preProg = null, preLoc = null, pre = null;
  function build() {
    prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, VERT, 'envcube vertex'));
    gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, FRAG, 'envcube fragment'));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('envcube link: ' + gl.getProgramInfoLog(prog));
    const u = (n) => gl.getUniformLocation(prog, n);
    loc = { face: u('uFace'), size: u('uSize'), overcast: u('uOvercast'), ceil: u('uCeil'), ground: u('uGround'),
      top: u('uTop'), hor: u('uHor'), sunDir: u('uSunDir'), sunCol: u('uSunCol'), sunOn: u('uSunOn'), nightA: u('uNightA'), airglow: u('uAirglow'), night: nightLocs(gl, prog) };
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, ENV_MAX_LOD + 1, gl.RGBA8, SIZE, SIZE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    fbo = gl.createFramebuffer();
    vao = gl.createVertexArray();
  }
  function buildPre() {
    preProg = gl.createProgram();
    gl.attachShader(preProg, compileShader(gl, gl.VERTEX_SHADER, VERT, 'envcube prefilter vertex'));
    gl.attachShader(preProg, compileShader(gl, gl.FRAGMENT_SHADER, PRE_FRAG, 'envcube prefilter fragment'));
    gl.linkProgram(preProg);
    if (!gl.getProgramParameter(preProg, gl.LINK_STATUS)) throw new Error('envcube prefilter link: ' + gl.getProgramInfoLog(preProg));
    const u = (n) => gl.getUniformLocation(preProg, n);
    preLoc = { src: u('uSrc'), face: u('uFace'), size: u('uSize'), alpha: u('uAlpha'), srcSize: u('uSrcSize') };
    pre = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, pre);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, ENV_MAX_LOD + 1, gl.RGBA8, SIZE, SIZE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
  }
  // Every level and face of 'pre' from 'tex', which already has its box mips for the pdf's levels.
  // The caller has unit 0, the framebuffer, viewport and caps in hand and puts them back.
  function prefilter() {
    if (!preProg) buildPre();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.useProgram(preProg);
    gl.bindVertexArray(vao);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.uniform1i(preLoc.src, 0);
    gl.uniform1f(preLoc.srcSize, SIZE);
    for (let l = 0; l <= ENV_MAX_LOD; l++) {
      const s = SIZE >> l;
      gl.viewport(0, 0, s, s);
      gl.uniform1f(preLoc.size, s);
      gl.uniform1f(preLoc.alpha, l / ENV_MAX_LOD);
      for (let f = 0; f < 6; f++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, pre, l);
        gl.uniform1i(preLoc.face, f);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
    gl.bindVertexArray(null);
  }
  // 'prefiltered' is RENDER_TUNE.glEnvPrefilter. At 0 this is the cube exactly as it was.
  function update(sky, ground, prefiltered) {
    if (broken || !sky) return null;
    const pf = prefiltered > 0;
    const k = keyOf(sky, ground) + (pf ? ',pf' : '');
    if (k === key && tex) return pf ? pre : tex;
    const t0 = performance.now();
    try {
      if (!prog) build();
      // Saved and handed back, because this runs in the middle of a frame whose other passes don't
      // expect it. Only on a rebuild, so the queries cost nothing on a steady frame.
      const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = gl.getParameter(gl.VIEWPORT);
      const caps = [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST].map((c) => [c, gl.isEnabled(c)]);
      for (const [c] of caps) gl.disable(c);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, SIZE, SIZE);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      const u = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
      const oc = Math.max(0, Math.min(1, sky.overcast || 0));
      gl.uniform1f(loc.size, SIZE);
      gl.uniform1f(loc.overcast, oc);
      gl.uniform3fv(loc.ceil, u(sky.ceil || [128, 132, 140]));
      gl.uniform3fv(loc.ground, ground || [0.13, 0.16, 0.21]);
      gl.uniform3fv(loc.top, u(sky.top)); gl.uniform3fv(loc.hor, u(sky.hor));
      gl.uniform3fv(loc.sunDir, sky.sunDir || [0, 0, 1]);
      gl.uniform3fv(loc.sunCol, u(sky.sunCol || [0, 0, 0]));
      // Cloud hides the sun's glow along with the sky behind it.
      gl.uniform1f(loc.sunOn, sky.sunDir ? 1 - oc : 0);
      gl.uniform1f(loc.nightA, sky.nightA || 0); gl.uniform1f(loc.airglow, sky.airglow || 0);
      setNightUniforms(gl, loc.night, sky.night, sky.nightK || 0);
      for (let f = 0; f < 6; f++) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, tex, 0);
        gl.uniform1i(loc.face, f);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
      gl.viewport(vp[0], vp[1], vp[2], vp[3]);
      for (const [c, on] of caps) if (on) gl.enable(c);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
      if (pf) {
        // ⚠ UNIT 0 AND ITS CUBE ARE PUT BACK: this runs mid-frame, and the source is bound there.
        const prevUnit = gl.getParameter(gl.ACTIVE_TEXTURE);
        gl.activeTexture(gl.TEXTURE0);
        const prevCube = gl.getParameter(gl.TEXTURE_BINDING_CUBE_MAP);
        for (const [c] of caps) gl.disable(c);
        prefilter();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, prevCube);
        gl.activeTexture(prevUnit);
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
        gl.viewport(vp[0], vp[1], vp[2], vp[3]);
        for (const [c, on] of caps) if (on) gl.enable(c);
      }
      key = k;
      // ⚠ THE SH READS THE SOURCE CUBE, prefiltered or not: its 4x4 level is the box-filtered sky, the
      // numbers item 2 was tuned on. The prefiltered 4x4 level is GGX alpha 0.6, a blur already.
      api.sh = projectSH(gl, fbo, tex, prevFb);
      // The whole rebuild, readPixels included (which waits for the GPU), so it's the real cost.
      api.ms = performance.now() - t0;
      return pf ? pre : tex;
    } catch (e) {
      broken = true;
      console.warn('[glass2] the reflection cube could not be built; reflections use the gradient', e);
      return null;
    }
  }
  const api = { update, sh: null, ms: 0 };
  return api;
}

// ── THE SKY'S LIGHT ON A SURFACE, AS NINE SPHERICAL HARMONICS (RENDER_TUNE.glSkySH) ──────────────
//
// Ramamoorthi & Hanrahan (2001): the light a diffuse surface gets from the whole sky is smooth enough
// that nine coefficients per channel hold it to a few percent. They're projected here from the cube's
// 4×4 level (96 texels), once per rebuild, so the one readPixels stall comes only when the sky changes.
// The coefficients come back already convolved with the cosine lobe and divided by π, so the shader's
// sum is the mean radiance a face pointing along n sees: a colour in the sky's own range, linear.
// ⚠ The cube holds display values; each texel is decoded with a 2.2 power before it's summed.
const SH_LEVEL = 3;                      // 32 >> 3 = 4 texels a side
const A = [1, 2 / 3, 1 / 4];             // the cosine lobe's band weights, over π
function faceDirJS(f, s, t) {            // faceDir above, in JS
  const x = s * 2 - 1, y = t * 2 - 1;
  return f === 0 ? [1, -y, -x] : f === 1 ? [-1, -y, x] : f === 2 ? [x, 1, y]
    : f === 3 ? [x, -1, -y] : f === 4 ? [x, -y, 1] : [-x, -y, -1];
}
export function shBasis(x, y, z) {
  return [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z,
    0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
}
function projectSH(gl, fbo, tex, prevFb) {
  try {
    const n = 32 >> SH_LEVEL, px = new Uint8Array(n * n * 4), sh = new Float32Array(27);
    let wSum = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    for (let f = 0; f < 6; f++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, tex, SH_LEVEL);
      gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const d = faceDirJS(f, (i + 0.5) / n, (j + 0.5) / n);
        const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], len = Math.sqrt(len2);
        const w = 1 / (len2 * len);        // a texel's solid angle, up to a constant
        const Y = shBasis(d[0] / len, d[1] / len, d[2] / len), o = (j * n + i) * 4;
        const c = [(px[o] / 255) ** 2.2, (px[o + 1] / 255) ** 2.2, (px[o + 2] / 255) ** 2.2];
        for (let k = 0; k < 9; k++) for (let ch = 0; ch < 3; ch++) sh[k * 3 + ch] += c[ch] * Y[k] * w;
        wSum += w;
      }
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
    const norm = (4 * Math.PI) / wSum;
    for (let k = 0; k < 9; k++) {
      const band = k === 0 ? 0 : k < 4 ? 1 : 2;
      for (let ch = 0; ch < 3; ch++) sh[k * 3 + ch] *= norm * A[band];
    }
    return sh;
  } catch (e) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
    return null;
  }
}
