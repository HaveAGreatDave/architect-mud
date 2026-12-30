// GLASS · DUST ON THE WIND (RENDER_TUNE.dust). What a wind does to bare dry ground, drawn as air and never as a card.
//
// Three things, all in one pass over the frame, each worked out along the pixel's own ray to the first thing it hits:
//   · SAND, hopping a hand's breadth off the ground in long thin streaks that bend, split and die in a few seconds.
//     A streak is about 0.2 m wide and they lie about a metre apart whatever the wind (Baas and Sherman 2005).
//   · VEILS of finer dust lifting off the ground where a gust crosses it, thinning by e every metre or two up.
//   · HAZE, the finest of it, which stays up and thickens with the wind.
// Nothing moves under about 9 kt, and what moves grows with the wind over that (Bagnold 1941; Kok et al. 2012), so a
// calm day draws nothing and the pass doesn't run.
//
// It stops at the frame's depth (hdr.js depthCopy), so a post or a person stands in front of what's behind them and a
// streak runs round their feet. ⚠ NO DEPTH, NO PASS, as gl/fog-vol.js: dust through every wall is worse than none.
//
// ⚠ THE WIND IS THE GAME'S OWN (windshield.js windFromView, the one the flags and windsocks read), and how far it has
// carried the dust is windRun's (client/shared/wind-gust.js), never the clock times the speed.
//
// ⚠ TWO PATTERNS, ONE FADING IN AS THE OTHER FADES OUT (`dustPatterns`). Each keeps one direction for its life. Turned
// with the wind as it veers, a pattern anchored anywhere but under your feet swings past sideways at the far end.
import { declareProgram, layerProgram } from './programs.js';
import { viewProjMatrix, eyePos, mat4f } from './camera.js';
import { invert } from './core/mat4.js';
import { target } from './core/target.js';
import { pictureTexture, texture2D } from './core/texture.js';
import { blueNoiseLocs, applyBlueNoise } from './core/bluenoise.js';
import { BLUE_NOISE_GLSL } from './core/glsl/bluenoise.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { SCREEN_VERT, UPFRAG } from './fog-vol.js';
import { TILE_M, KT_MS } from '../../../../shared/world-scale.js';
import { windRun, windVeer } from '../../../../shared/wind-gust.js';

export const DUST_TUNE = {
  moveKt: 9, fullKt: 32,       // the wind that starts the sand moving, and the one that has all of it up
  life: 9,                     // seconds a pattern lasts, half of it fading in and half out. Divides the day
  sandH: 0.13,                 // metres: the hopping sand thins by e every this far up
  sand: 3.2,                   // how much a metre of a full streak hides
  veil: 0.050, veilH: [0.9, 2.3],   // the same for a veil, and its height in a light wind and a strong one
  haze: 0.0020, hazeH: 14,     // the haze at the ground, a metre, in a full wind
  steps: 6, reach: 210,        // the veils' march and how far it goes, metres
  top: 0.8,                    // the most of the picture dust ever hides
  high: [9, 26],               // tiles up: gone between these
};

// ── THE PATTERNS ────────────────────────────────────────────────────────────────────────────────
// Gradient noise that tiles, `px` by `py` cells across a texture.
function tiling(seed, px, py) {
  const n = px * py, gx = new Float32Array(n), gy = new Float32Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const a = ((t ^ (t >>> 14)) >>> 0) / 4294967296 * Math.PI * 2;
    gx[i] = Math.cos(a); gy[i] = Math.sin(a);
  }
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v) => {   // u, v 0..1 over the texture; about -0.7..0.7
    const x = u * px, y = v * py, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    const i0 = i % px, i1 = (i + 1) % px, j0 = (j % py) * px, j1 = ((j + 1) % py) * px;
    const p = gx[j0 + i0] * a + gy[j0 + i0] * b, q = gx[j0 + i1] * (a - 1) + gy[j0 + i1] * b;
    const r = gx[j1 + i0] * a + gy[j1 + i0] * (b - 1), t = gx[j1 + i1] * (a - 1) + gy[j1 + i1] * (b - 1);
    const fa = f(a), fb = f(b), m = p + (q - p) * fa, o = r + (t - r) * fa;
    return m + (o - m) * fb;
  };
}
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// The four, N by N texels of RGBA: r the sand's streaks (u along the wind), g billows, b slow bends, a the grain in a
// streak. ⚠ EACH IS THE AMOUNT ITSELF, never something a shader shapes after: a mip averages it, so a streak too far
// off to see still adds its share.
export function dustNoise(N = 256) {
  const s0 = tiling(11, 3, 12), s1 = tiling(12, 5, 24), s2 = tiling(13, 9, 47), brk = tiling(14, 4, 5);
  const g0 = tiling(21, 4, 4), g1 = tiling(22, 9, 9), g2 = tiling(23, 19, 19), b0 = tiling(31, 3, 3), b1 = tiling(32, 7, 7), a0 = tiling(41, 23, 96);
  const out = new Uint8Array(N * N * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, o = (y * N + x) * 4;
    // spindles: long, tapered at both ends, with finer ones laid through them, and broken here and there
    const st = ramp(0.02, 0.44, s0(u, v) + 0.42 * s1(u, v)) * (0.62 + 0.9 * Math.max(0, s2(u, v) + 0.25)) + 0.35 * ramp(0.12, 0.5, s1(u, v));
    out[o] = byte(st * (0.45 + 0.75 * ramp(-0.3, 0.3, brk(u, v))));
    out[o + 1] = byte(0.5 + 0.95 * (g0(u, v) + 0.45 * g1(u, v) + 0.22 * g2(u, v)));
    out[o + 2] = byte(0.5 + 0.8 * (b0(u, v) + 0.35 * b1(u, v)));
    out[o + 3] = byte(1.9 * Math.max(0, a0(u, v) + 0.12));
  }
  return out;
}

// The two patterns alive now, each { ax, ay (the world tile it's pinned to), dx, dy (the way it blows), run (metres of
// wind since it began), w (its share, the two always 1), su, sv (where in the texture it reads) }. `kt` and `dir` are the
// wind's means, with no gust in them. ⚠ OFF THE WALL CLOCK, so the page and its worker draw one picture. The pin is a
// lattice 256 tiles wide, kept for the pattern's life (`pins`), so walking over a line of it changes nothing you can see.
const PIN = 256, pins = new Map();
const unit = (n) => { let h = Math.imul(n | 0, 0x27d4eb2d) ^ 0x9e3779b1; h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
export function dustPatterns(nowMs, { kt, dir, storm = 0, x = 0, y = 0 }) {
  const P = DUST_TUNE.life, t = (nowMs / 1000) % 86400, day = nowMs - t * 1000, out = [];
  for (let k = 0; k < 2; k++) {
    const i = Math.floor(t / P + k / 2), t0 = (i - k / 2) * P, id = i * 2 + k, at = day + Math.max(0, t0) * 1000;
    let pin = pins.get(id);
    if (!pin) { if (pins.size > 8) pins.clear(); pins.set(id, (pin = [Math.round(x / PIN) * PIN, Math.round(y / PIN) * PIN])); }
    const a = (dir + windVeer(at + P * 500, storm)) * Math.PI / 180, s = Math.sin(Math.PI * (t - t0) / P);
    out.push({ ax: pin[0], ay: pin[1], dx: Math.sin(a), dy: -Math.cos(a), run: kt * KT_MS * (windRun(nowMs, storm) - windRun(at, storm)), w: s * s, su: unit(id * 2 + 5), sv: unit(id * 2 + 6) });
  }
  return out;
}
// Whether this wind (as it gusts now) moves anything at all: the strongest corner of a gust against the sand's threshold.
export const dustMoves = (kt) => kt * 1.4 > DUST_TUNE.moveKt;
// The haze's thickness a metre at the ground, for a wind.
export const dustHaze = (kt) => DUST_TUNE.haze * ramp(DUST_TUNE.moveKt * 0.8, 40, kt);

// ── THE GROUND IT COMES OFF ──
// `n` by `n` texels, one a tile of the map window: rgb its colour as dust (paler than the ground it came off), and a how
// loose it is, a half and up. Bare dry country gives half of what the windiest does (`drift(x, y)`, 0-1, tiles from the
// window's middle: the halos' `drift`, client/shared/wildlands.js), dirt nearly that, and tarmac out in the country what
// blows over it from beside. ⚠ A BUILDING, WATER, GRASS AND A CITY'S SLABS GIVE NONE, and the shader takes a half as
// none, so the dust has died out by a building's own edge and never blows through a room.
// `LUT` is windshield.js's ground table ([r, g, b, water, grassy, shade, paved]), `map` its cells. Returns { src, most }.
const PALE = [226, 202, 164];
export function dustGround(LUT, map, n, { arid, city, dirt, drift }) {
  const R = (n - 1) / 2, src = new Uint8Array(n * n * 4), hard = [];
  let most = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const e = LUT[y] && LUT[y][x], c = map[y] && map[y][x], i = (y * n + x) * 4;
    if (!e) continue;
    const bi = c && c.biome, soil = !!c && c.ft === 'dust', own = soil ? dirt : e;    // a dirt street's tile is a slab in the table
    const m = Math.max(own[0], own[1], own[2], 1), up = Math.max(1, 200 / m);
    for (let k = 0; k < 3; k++) src[i + k] = Math.min(255, 0.6 * own[k] * up + 0.4 * PALE[k]);
    if ((e[3] || 0) > 0.4 || (c && c.bt)) continue;
    if ((e[6] || 0) >= 0.5 && !soil) { if (!city.has(bi)) hard.push(x, y); continue; }
    const k = !c || c.wv || arid.has(bi) ? 1 : bi === 'dirt' || soil ? 0.85 : 0;
    const a = k * (1 - ramp(0, 14, e[1] - e[0])) * (0.5 + 0.5 * drift(x - R, y - R));   // nothing off green ground
    if (a > 0.02) { src[i + 3] = Math.round(127.5 + 127.5 * a); most = Math.max(most, a); }
  }
  // tarmac out in the country: nine tenths of the loosest ground within two tiles, read before any of it is written
  const over = [];
  for (let q = 0; q < hard.length; q += 2) {
    let a = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const X = hard[q] + dx, Y = hard[q + 1] + dy;
      if (X >= 0 && Y >= 0 && X < n && Y < n) a = Math.max(a, src[(Y * n + X) * 4 + 3] - 128);
    }
    over.push(a);
  }
  over.forEach((a, q) => { if (a > 8) src[(hard[q * 2 + 1] * n + hard[q * 2]) * 4 + 3] = Math.round(128 + a * 0.9); });
  return { src, most };
}

const g1 = (v) => Number(v).toFixed(5);
const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform highp sampler2D uDepth;
uniform sampler2D uSrc;     // a texel a tile: the dust's colour, and how loose the ground is
uniform sampler2D uNoise;   // dustNoise
uniform mat4 uInvVP;
uniform vec3 uEye;          // the map window's tiles
uniform vec2 uWorld;        // the tile the window is centred on
uniform vec4 uPin[2];       // each pattern: the window tile it's pinned to, the way it blows
uniform vec4 uRun[2];       // metres it has come, its share, where in the texture
uniform vec4 uKt;           // the wind now (kt), the least that moves sand, the most, how much loose stuff lies here
uniform vec4 uAmt;          // sand, veil, haze a metre, the veils' height in metres
uniform vec3 uSky;          // the light in the air, and the sun's or the moon's
uniform vec3 uSunC;
uniform vec3 uSun;
uniform float uToon;        // the comic look's share: a streak in two flat tones near the eye
uniform float uLin;         // 1 on the float target, which takes linear light (gl/colour.js)
uniform vec4 uFog;          // the distance haze's near and far (tiles), and how much of it
uniform vec3 uFogCol;
uniform float uGzOn;
${GROUND_HEIGHT_GLSL}
${BLUE_NOISE_GLSL}
const float TM = ${g1(TILE_M)};
// metres along the wind and across it, from a pattern's pin
vec2 onWind(vec2 p, vec4 A) { vec2 q = (p - A.xy) * TM; return vec2(dot(q, A.zw), dot(q, vec2(-A.w, A.z))); }
// How loose the ground is at a place in the window. A building's own tile has none of it anywhere, corners included.
float loose(vec2 p, float n) {
  float a = clamp(textureLod(uSrc, (p + n * 0.5) / n, 0.0).a * 2.0 - 1.0, 0.0, 1.0);
  return a * step(0.02, texelFetch(uSrc, ivec2(clamp(floor(p + n * 0.5), vec2(0.0), vec2(n - 1.0))), 0).a);
}
// How hard this gust blows over a place, 0 to 1 of all the sand it can lift. A gust is a patch of ground some tens of
// metres across that runs downwind, so the sand gets up here and lies down there.
float gust(vec2 q, vec4 R) {
  float g = textureLod(uNoise, vec2((q.x - R.x * 0.8) / 132.0, q.y / 74.0) + R.zw, 0.0).g;
  return smoothstep(uKt.y, uKt.z, uKt.x * (0.5 + g)) * uKt.w;
}
void main() {
  float d = texture(uDepth, vUv - 0.25 / vec2(textureSize(uDepth, 0))).r;   // off the texel corner: fog-vol.js UPFRAG
  bool sky = d >= 0.9999;
  vec4 far = uInvVP * vec4(vUv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
  vec3 ray = (far.xyz / far.w - uEye) * TM;
  float L = length(ray);
  vec3 dir = ray / max(L, 1e-4);
  float n = float(textureSize(uSrc, 0).x), under = 0.0, below = 0.0;
  // the ground under the eye and under what the ray hits, off one call (a function drawn in twice is compiled twice)
  if (uGzOn > 0.5) {
    vec2 at = uEye.xy;
    for (int i = 0; i < 2; i++) { float g = groundHeight(at + uWorld) * TM; if (i == 0) under = g; else below = g; at = uEye.xy + dir.xy * (min(L, 900.0) / TM); }
  }
  float ze = max(0.05, uEye.z * TM - under), zh = sky ? 1e4 : max(0.0, uEye.z * TM + ray.z - below);
  // on a flat plain the far plane is under the ground: the ray stops where it meets it
  if (dir.z < -1e-4) { float G = ze / -dir.z; if (sky || (uGzOn < 0.5 && G < L)) { L = G; zh = 0.0; } }
  else if (sky) L = 4000.0;
  float tau = 0.0, lit = 1.0;

  // the haze, whole: a layer that thins with height, summed along the ray
  float hh = ${g1(DUST_TUNE.hazeH)}, up = abs(dir.z) < 1e-3 ? 1e-3 : abs(dir.z), z1 = dir.z < 0.0 ? zh : ze + min(L, 4000.0) * dir.z;
  tau += uAmt.z * uKt.w * min(min(L, 2500.0) * exp(-min(ze, z1) / hh), hh / up * abs(exp(-ze / hh) - exp(-z1 / hh)));

  // the sand, a layer so thin the ray crosses it at one place: just over the ground it's about to meet
  if (dir.z < -0.002 && uAmt.x > 0.0) {
    float h = ${g1(DUST_TUNE.sandH)}, col = min(h / -dir.z * (exp(-zh / h) - exp(-ze / h)), 14.0);
    // where the ray would meet the layer if nothing stood on the ground: the same function of the pixel across an edge, so
    // the texture's blur doesn't jump at the outline of a post
    vec2 flat_ = dir.xy / -dir.z * (ze - h) / TM, px = dFdx(flat_) * TM, py = dFdy(flat_) * TM;
    vec2 p = uEye.xy + dir.xy * max(0.0, L - max(0.0, h - zh) / -dir.z) / TM;
    float open = loose(p, n);
    if (col > 0.002 && open > 0.0) {
      float got = 0.0, near = 1.0 - smoothstep(14.0, 30.0, L);
      for (int k = 0; k < 2; k++) {
        vec4 A = uPin[k], R = uRun[k];
        vec2 q = onWind(p, A), gx = vec2(dot(px, A.zw), dot(px, vec2(-A.w, A.z))), gy = vec2(dot(py, A.zw), dot(py, vec2(-A.w, A.z)));
        float s = gust(q, R);
        // it snakes: slow bends that travel downwind a little behind the sand
        q.y += (textureLod(uNoise, vec2((q.x - R.x * 0.3) / 61.0, q.y / 47.0) + R.wz, 0.0).b - 0.5) * 7.5;
        vec2 f = 1.0 / vec2(30.0, 10.5), e = 1.0 / vec2(5.2, 4.4), e2 = 1.0 / vec2(1.55, 1.2);
        float m = textureGrad(uNoise, vec2(q.x - R.x * 0.5, q.y) * f + R.zw, gx * f, gy * f).r;
        float g = textureGrad(uNoise, vec2(q.x - R.x * 0.72, q.y) * e + R.wz, gx * e, gy * e).a;
        float g2 = textureGrad(uNoise, vec2(q.x - R.x * 0.9, q.y) * e2 + R.zz, gx * e2, gy * e2).a;   // single grains, close to
        m = min(1.0, m * (1.0 + 0.5 * s) + 0.22 * s * s);                                           // a full gale has it moving everywhere
        m = mix(m, smoothstep(0.24, 0.32, m) * 0.36 + smoothstep(0.55, 0.62, m) * 0.42, uToon * near);
        got += R.y * s * m * mix(1.0, (0.62 + 1.25 * g) * (0.36 + 2.3 * g2), 0.88);
      }
      tau += col * open * got * uAmt.x;
      lit += 0.22 * min(got, 1.0);
    }
  }

  // the veils, marched from the eye to what the ray hits and only through the layer they're in
  float top = uAmt.w * 4.0, t0 = 0.0, t1 = min(L, ${g1(DUST_TUNE.reach)});
  if (ze > top) t0 = dir.z < -1e-4 ? (ze - top) / -dir.z : 1e9; else if (dir.z > 1e-4) t1 = min(t1, (top - ze) / dir.z);
  if (ze > top) t1 = min(L, t0 + ${g1(DUST_TUNE.reach)});
  if (t1 > t0 && uAmt.y > 0.0) {
    float j = uBlueOn > 0.5 ? blueNoise(gl_FragCoord.xy) : fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    j = 0.25 + 0.5 * j;   // half a step of it: a whole one speckled the walls, whose last step is half in the building's own tile
    float len = t1 - t0, bow = smoothstep(20.0, 120.0, len), slope = sky ? 0.0 : (below - under) / max(L, 1.0), v = 0.0;
    for (int i = 0; i < ${DUST_TUNE.steps}; i++) {
      float a = float(i) / ${g1(DUST_TUNE.steps)}, b = float(i + 1) / ${g1(DUST_TUNE.steps)};
      a = a * mix(1.0, a, bow) * len; b = b * mix(1.0, b, bow) * len;   // even steps to a near wall, long ones far off
      float s = t0 + mix(a, b, j), z = ze + (dir.z - slope) * s;
      vec2 p = uEye.xy + dir.xy * s / TM;
      vec4 A = uPin[i & 1], R = uRun[i & 1];
      vec2 q = onWind(p, A);
      q.x -= z * 1.8;                                     // blown over as it rises
      float open = loose(p, n);
      float m = 0.62 * textureLod(uNoise, vec2((q.x - R.x * 0.75) / 58.0, q.y / 27.0 + z * 0.02) + R.wz, 1.0).g
              + 0.38 * textureLod(uNoise, vec2((q.x - R.x * 0.85) / 17.0, q.y / 9.5 + z * 0.09) + R.zw, 2.0).g;
      // none of it within reach of your face
      v += 2.0 * R.y * open * gust(q, R) * smoothstep(0.42, 0.80, m) * exp(-max(z, 0.0) / uAmt.w) * smoothstep(2.5, 13.0, s) * (b - a);
    }
    tau += v * uAmt.y;
  }

  float a = min(1.0 - exp(-tau), ${g1(DUST_TUNE.top)});
  if (a < 0.0015) { o = vec4(0.0); return; }
  vec3 rgb = textureLod(uSrc, (uEye.xy + dir.xy * min(L, 170.0) / TM + n * 0.5) / n, 0.0).rgb;
  // lit by the sky and the sun, and brighter toward the sun: fine dust throws light forward
  float s = max(dot(dir, uSun), 0.0);
  vec3 light = uSky + uSunC * (0.62 + 0.30 * s * s + 0.75 * pow(s, 14.0));
  rgb = mix(rgb, pow(rgb, vec3(2.2)), uLin) * light * lit;
  rgb = mix(rgb, mix(uFogCol, pow(uFogCol, vec3(2.2)), uLin), clamp((min(L, 420.0) / TM - uFog.x) / max(uFog.y - uFog.x, 0.01), 0.0, 1.0) * uFog.z);
  o = vec4(rgb * a, a);
}`;

export function createDustLayer(gl) {
  const prog = layerProgram(gl, SCREEN_VERT, FRAG, 'dust');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { depth: U('uDepth'), src: U('uSrc'), noise: U('uNoise'), inv: U('uInvVP'), eye: U('uEye'), world: U('uWorld'), pin: U('uPin'), run: U('uRun'), kt: U('uKt'), amt: U('uAmt'),
    sky: U('uSky'), sunC: U('uSunC'), sun: U('uSun'), toon: U('uToon'), lin: U('uLin'), fog: U('uFog'), fogCol: U('uFogCol'), gzOn: U('uGzOn'), gzTex: U('uGZTex'), gzRect: U('uGZRect'), gzK: U('uGZK'), blue: blueNoiseLocs(gl, prog) };
  const vao = gl.createVertexArray(), noise = pictureNoise(gl);
  const inv = new Float32Array(16), PIN4 = new Float32Array(8), RUN4 = new Float32Array(8);
  let src = null, srcOf = null, gzTag = null, gzTex = null, half = null, up = null, upLoc = null;
  const bind = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
  // `d` windshield.js dustFrame's; `depth` the frame's ({ tex }); `light` { sky, sun (its colour), dir }; `gz` the ground's
  // height (world.js GZ). Returns 1 when it drew.
  function draw(cam, d, cssH, { depth, light, gz = null, blue = null, halfSize = false, toon = 0, lin = 0, fog = null }) {
    if (!d || !depth || !depth.tex || !invert(mat4f(viewProjMatrix(cam, cssH)), inv)) return 0;
    const fb = halfSize ? gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) : null, vpt = halfSize ? gl.getParameter(gl.VIEWPORT) : null, eye = eyePos(cam);
    if (srcOf !== d.src) {
      if (src) gl.deleteTexture(src);
      gl.activeTexture(gl.TEXTURE0 + 18);
      src = texture2D(gl, { w: d.n, h: d.n, data: d.src }); srcOf = d.src;
    }
    // the patterns as they stand now, not when the page built the frame: a redraw between two builds moves the dust on
    const pats = dustPatterns(Date.now(), { kt: d.kt0, dir: d.dir0, storm: d.storm, x: d.ex, y: d.ey });
    pats.forEach((p, k) => { PIN4.set([p.ax - d.wcx, p.ay - d.wcy, p.dx, p.dy], k * 4); RUN4.set([p.run, p.w, p.su, p.sv], k * 4); });
    gl.useProgram(prog);
    bind(17, depth.tex); gl.uniform1i(loc.depth, 17);
    bind(18, src); gl.uniform1i(loc.src, 18);
    bind(16, noise); gl.uniform1i(loc.noise, 16);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniformMatrix4fv(loc.inv, false, inv);
    gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]); gl.uniform2f(loc.world, d.wcx, d.wcy);
    gl.uniform4fv(loc.pin, PIN4); gl.uniform4fv(loc.run, RUN4);
    gl.uniform4f(loc.kt, d.kt, DUST_TUNE.moveKt, DUST_TUNE.fullKt, d.loose);
    gl.uniform4f(loc.amt, DUST_TUNE.sand * d.k, DUST_TUNE.veil * d.k, d.haze * d.k, d.veilH);
    gl.uniform3fv(loc.sky, light.sky); gl.uniform3fv(loc.sunC, light.sun); gl.uniform3fv(loc.sun, light.dir);
    const F = fog || {}, fc = F.col || [0.6, 0.62, 0.66];
    gl.uniform1f(loc.toon, toon); gl.uniform1f(loc.lin, lin);
    gl.uniform4f(loc.fog, F.near == null ? 6 : F.near, F.far == null ? 400 : F.far, F.amt == null ? 1 : F.amt, 0); gl.uniform3f(loc.fogCol, fc[0], fc[1], fc[2]);
    const T = gz && gz.height ? gz.height : null;
    gl.uniform1f(loc.gzOn, T ? 1 : 0);
    if (T && T !== gzTag) { gzTag = T; gzTex = uploadGroundHeight(gl, gzTex, T, 13); }
    bindGroundHeight(gl, loc, 13, gzTex, T, (gz && gz.gzK) || { gentle: 1, cliff: 1, tier: 0.42 });
    applyBlueNoise(gl, loc.blue, blue);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    let H = null;
    if (halfSize) {   // ⚠ the frame's target was read above: core/target.js leaves none bound when it builds
      const w = Math.max(1, Math.ceil(vpt[2] / 2)), h = Math.max(1, Math.ceil(vpt[3] / 2));
      if (!half) half = target(gl, { w, h, float: 'fallback', filter: gl.NEAREST });
      H = half && half.resize(w, h) !== false ? half : null;
      if (H) { H.bind(); gl.disable(gl.BLEND); } else { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(vpt[0], vpt[1], vpt[2], vpt[3]); }
    }
    if (!H) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (H) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(vpt[0], vpt[1], vpt[2], vpt[3]);
      if (!up) { up = layerProgram(gl, SCREEN_VERT, UPFRAG, 'dust upsample'); const V = (n) => gl.getUniformLocation(up, n); upLoc = { depth: V('uDepth'), fog: V('uFog'), inv: V('uInvVP'), eye: V('uEye'), low: V('uLow') }; }
      gl.useProgram(up);
      bind(18, H.tex); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(upLoc.depth, 17); gl.uniform1i(upLoc.fog, 18);
      gl.uniformMatrix4fv(upLoc.inv, false, inv); gl.uniform3f(upLoc.eye, eye[0], eye[1], eye[2]); gl.uniform2f(upLoc.low, H.w, H.h);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(null);
    for (const u of [16, 17, 18]) bind(u, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    return 1;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteTexture(noise); if (src) gl.deleteTexture(src); if (gzTex) gl.deleteTexture(gzTex); if (half) half.dispose(); }
  return { draw, dispose };
}
// The patterns' texture, tiled and mipped, read at a slant along the ground (so the anisotropic filter matters).
let NOISE = null;
function pictureNoise(gl) {
  const N = 256;
  if (!NOISE) NOISE = new ImageData(new Uint8ClampedArray(dustNoise(N).buffer), N, N);
  return pictureTexture(gl, NOISE, { srgb: false });
}

declareProgram(SCREEN_VERT, FRAG);
