// THE FAR CLOUD BANK (RENDER_TUNE.cloudBank): cumulus at true size, a base at 1.1 km and tops from 2 to
// 5 km (a thunderhead to 9), standing 5 to 75 km off all the way round the horizon.
//
// The near deck (gl/cloudvol.js) is about 100 m deep and ends 1.4 km away, so it can't hold a cloud
// this size. This one is marched into a PANORAMA a slice a frame and gl/sky.js reads it back per pixel.
// The two never touch: the deck is what you fly through and what rains, the bank is what's behind it.
//
// Three panoramas. A is on its way out, B on its way in, and C is being drawn; when C is done and the
// fade from A to B is over they move round one, so nothing ever pops. Each keeps where the eye and the
// wind were when it was drawn and how far off its cloud is, and the reader shifts the lookup by how far
// they've gone since. That's what lets a picture two seconds old stand still in a fast aircraft.
//
//   colour   RGBA8   premultiplied DISPLAY values (the sky's own range), already toned; alpha after haze
//   meta     RG8     nearest distance over the cloud's distance, times its opacity before haze, and that opacity
//   rays     R8      how much of the arc from here to the sun is open: the shafts between the clouds
//
// ⚠ HAZE IS ALPHA. Distance takes a cloud's opacity off instead of mixing it with a sky colour, so what
// it fades into is the sky really behind it, at any hour and over a lit city.
// ⚠ NOTHING HERE WAITS ON THE GPU. The programs are polled, and the one number that comes back (is the
// sun behind a cloud?) is read off a fence, a second late at worst.
//
// Sources (docs/reference/bibliography.md, Clouds): Schneider and Vos 2015 and Schneider 2017 (a profile
// times coverage, eroded by Worley noise), Hogfeldt 2016 (the four-channel noise, the curved shells),
// Wrenninge 2013 (scattering as octaves), Jendersie and d'Eon 2023 (the HG and Draine phase), Harris and
// Lastra 2001 (reuse a far picture until the eye has moved). Written from the papers.
import { declareProgram, layerProgramAsync } from './programs.js';
import { texture2D, filterBound } from './core/texture.js';
import { ACES_GLSL, OETF_GLSL } from './core/glsl/tone.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { cloudSkyLight } from './night-sky.js';

export const KM_PER_TILE = TILE_M / 1000;
const ELEV = 0.75;                  // radians of sky the panorama covers, from the horizon: 43 degrees
const EL0 = 0.002;                  // its first row
const NEAR_KM = 5;                  // no bank cloud is nearer than this, so 1/dist is 0..1 over it
const SPAN_KM = 160;                // the coverage map's side, the eye in the middle
const COV_N = 512, NOISE_N = 64, RAY_W = 512, RAY_H = 128, ICE_N = 2048, EYE_W = 96, EYE_H = 24;
// ⚠ EVERY NOISE FREQUENCY TIMES WRAP_KM IS A WHOLE NUMBER, so the place can wrap without a seam.
const WRAP_KM = 9216, CELL_KM = 9;
// The wind the bank rides, km a second (x east, y south): 16 m/s toward the east north east. One
// constant wind off the wall clock, so every player's sky is the same and a change in the ground wind
// can't throw the clouds across it.
const DRIFT = [0.0150, -0.0055];
// What the eye settles, live in the console as __bankTune: the light's strength, the sky's, how solid a cloud
// is (per km), how wide the glow round the sun, and a march step as an angle. `soft` is how gently the cloud
// comes up at its edge to the eye, then to the light, how many mips blurrier the cloud the light sees is, and
// how much of the cauliflower's bite it feels. [0.11, 0.11, 0.5, 1] is the harder cloud of before 2026-12-23.
export const BANK_TUNE = { light: 0.66, amb: 0.68, ext: 15, gp: 0.86, steps: 0.0065, rays: 1, cut: [1.9, 1.02, 0.55, 0.30], soft: [0.26, 0.5, 1.6, 0.45],
  snap: 0 };   // 1 takes a change of weather at once, for a bench
if (typeof globalThis !== 'undefined') globalThis.__bankTune = BANK_TUNE;
const JUMP_KM = 0.25;                // an eye that goes this far between two frames has been put somewhere else
const BOIL = 0.00045;               // how fast the lumps turn over, noise lengths a second

const VERT = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// ── THE NOISE, one layer of a 64 cube at a time: R Perlin-Worley, G B A Worley at 4, 8 and 16 cells ──
const NOISE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform float uZ;
out vec4 outColor;
vec3 h3(ivec3 c, int n) {
  uvec3 v = uvec3((c % n + n) % n);
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v & 0xffffu) / 65535.0;
}
float worley(vec3 p, int n) {
  p *= float(n);
  ivec3 c = ivec3(floor(p));
  vec3 f = fract(p);
  float d = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec3 g = ivec3(x, y, z);
    vec3 r = vec3(g) + h3(c + g, n) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - min(1.0, sqrt(d));
}
float perlin(vec3 p, int n) {
  p *= float(n);
  ivec3 c = ivec3(floor(p));
  vec3 f = fract(p), w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float s = 0.0;
  for (int z = 0; z < 2; z++) for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    ivec3 g = ivec3(x, y, z);
    vec3 q = vec3(g), k = mix(1.0 - w, w, q);
    s += k.x * k.y * k.z * dot(h3(c + g, n) * 2.0 - 1.0, f - q);
  }
  return s;
}
void main() {
  vec3 p = vec3(gl_FragCoord.xy / ${NOISE_N}.0, uZ);
  float pf = 0.0, a = 0.5;
  int n = 4;
  for (int i = 0; i < 3; i++) { pf += a * perlin(p, n); a *= 0.5; n *= 2; }
  pf = clamp(pf * 0.9 + 0.5, 0.0, 1.0);
  float w1 = worley(p, 4), w2 = worley(p, 8), w3 = worley(p, 16);
  float wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
  outColor = vec4(clamp((pf - (wf - 1.0)) / (2.0 - wf), 0.0, 1.0), w1, w2, w3);
}`;

// ── THE CIRRUS, one tiling map ${WRAP_KM / 50} km a side: fibres combed along the high wind, in patches ──
// Baked once, since nothing in it moves but the wind that carries it: one read a pixel in place of five of the cube.
// ⚠ AND THE COMB IS BENT BY KILOMETRES. Straight fibres all run to one point on the horizon, and overhead
// that's a burst of rays and not cloud.
const ICE_FS = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D uN;
out vec4 outColor;
void main() {
  vec2 q = gl_FragCoord.xy / ${ICE_N}.0;                  // every multiple below is whole, so it tiles
  q += (vec2(textureLod(uN, vec3(q * 2.0, 0.63), 0.5).r, textureLod(uN, vec3(q * 2.0 + 0.4, 0.13), 0.5).r) - 0.5) * vec2(0.098, 0.163);
  float patchy = textureLod(uN, vec3(q, 0.21), 0.0).r;
  float bend = textureLod(uN, vec3(q * 2.0, 0.83), 0.0).g;
  float fib = textureLod(uN, vec3(q.x * 4.0 + bend * 0.12, q.y * 13.0 + bend * 0.25, 0.5), 0.0).r;
  float fine = textureLod(uN, vec3(q.x * 14.0 + bend * 0.3, q.y * 48.0 + bend * 0.6, 0.1), 0.0).r;
  outColor = vec4(smoothstep(0.50, 0.86, patchy) * smoothstep(0.38, 1.0, fib * 0.70 + fine * 0.36), 0.0, 0.0, 1.0);
}`;

// ── WHERE THE CLOUDS STAND, a map round the eye: R cover, G the top's height over 12 km, B the anvil,
// A how far into its near edge it is ──
// One heap of cloud per kept cell of a jittered grid, each its own size and height, so between them is
// open sky. A cell under uStorm is a thunderhead: wide, 9 km tall, with an anvil drawn out downwind.
const COVER_FS = `#version 300 es
precision highp float;
uniform vec2 uOff;       // the eye over the drifting clouds, km, wrapped
uniform float uCover;
uniform float uTall;
uniform float uStorm;
out vec4 outColor;
vec3 r3(vec2 c) {
  c = mod(c, ${(WRAP_KM / CELL_KM).toFixed(1)});
  vec3 q = fract(vec3(c.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}
void main() {
  vec2 rel = (gl_FragCoord.xy / ${COV_N}.0 - 0.5) * ${SPAN_KM}.0;
  float dist = length(rel);
  vec2 q = (rel + uOff) / ${CELL_KM}.0, c = floor(q);
  float cov = 0.0, top = 0.0, anvil = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = c + vec2(float(x), float(y));
    vec3 r = r3(g);
    // whole neighbourhoods fill or clear together, so the sky has banks and gaps and not a grid of clouds
    float hood = r3(floor(g / 3.0) + 71.0).x;
    float want = clamp(uCover * mix(0.55, 1.5, hood), 0.0, 1.0);
    float in1 = smoothstep(0.0, 0.12, want - r.z);
    if (in1 <= 0.0) continue;
    vec3 k = r3(g + 311.0);
    vec2 d = g + 0.2 + 0.6 * r.xy - q;
    float storm = smoothstep(0.0, 0.05, uStorm - k.z);
    float rad = mix(0.34 + 0.66 * k.x, 1.05, storm);
    float m = (1.0 - smoothstep(0.0, rad, length(d * vec2(0.86, 1.0)))) * mix(0.55 + 0.6 * k.y, 1.3, storm) * in1;
    m = min(m, 1.0);
    // a small cloud is a low one: the top is a dome over the heap
    float tall = mix((1.5 + 2.9 * k.y) * uTall, 8.0, storm * smoothstep(9.0, 16.0, dist));
    float t = 1.1 + tall * mix(0.16, 1.0, smoothstep(0.0, 0.9, m));
    top = max(top, t * step(0.004, m));
    cov = max(cov, m);
    vec2 a = d - vec2(0.45, -0.17);
    anvil = max(anvil, (1.0 - smoothstep(0.35, 1.45, length(a * vec2(0.72, 1.15)))) * storm * in1 * smoothstep(14.0, 22.0, dist));
  }
  float near = smoothstep(${NEAR_KM}.0, 6.6, dist);   // a heap you come up on burns off at its edges first
  outColor = vec4(cov * mix(0.25, 1.0, near), top / 12.0, anvil * near, near);
}`;

// The panorama's direction for a texel, and the texel for a direction. The rows crowd the horizon.
const MAP_GLSL = `
vec3 bkDir(vec2 uv) {
  float az = (uv.x - 0.5) * 6.2831853, el = uv.y * uv.y * ${ELEV} + ${EL0};
  return vec3(cos(az) * cos(el), sin(az) * cos(el), sin(el));
}
vec2 bkUV(vec3 d) {
  float el = asin(clamp(d.z, -1.0, 1.0));
  return vec2(atan(d.y, d.x) / 6.2831853 + 0.5, sqrt(max(el - ${EL0}, 0.0) / ${ELEV}));
}`;

const MARCH_FS = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D uN;
uniform sampler2D uCov;
uniform vec2 uRes;
uniform vec3 uOff;         // xy the eye over the drifting clouds, km, wrapped; z the eye's height
uniform vec2 uBoil;
uniform vec3 uSun;         // unit vector to the light, sun or moon
uniform vec3 uSunCol;
uniform vec3 uAmbTop;
uniform vec3 uAmbLow;
uniform vec3 uFill;         // the night sky's light on every side of a cloud, so its shade is never black
uniform vec3 uCityCol;     // the lit city's light on the undersides
uniform vec3 uCity;        // where it is from the eye, km, and how fast it dies
uniform float uExt;
uniform float uGp;
uniform float uSteps;
uniform float uHaze;       // km for the air to take a cloud to 1/e
uniform float uTop;        // the tallest top this sky has, km
uniform float uRain;       // rain hanging under the thunderheads
uniform float uJit;
uniform vec4 uSoft;        // BANK_TUNE.soft
uniform vec4 uCut;         // how full the outline is, and what the heaps, the cauliflower and the curd cut out of it
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outMeta;
${MAP_GLSL}
const float BASE = 1.1, R = 6371.0, FAR = 75.0;
vec4 coverAt(vec2 p) { return texture(uCov, p / ${SPAN_KM}.0 + 0.5); }
// x density 0..1, y how deep inside the cloud's own outline it is.
vec2 dens(vec3 p, vec4 c, float lod, float edge, float bite) {
  float top = c.g * 12.0, h = (p.z - BASE) / max(top - BASE, 0.2);
  if (h < 0.0) {
    // rain under a thunderhead: long streaks leaning back from the wind, thin enough to see through
    if (uRain <= 0.0 || c.b < 0.05) return vec2(0.0);
    float s = textureLod(uN, vec3((p.xy + uOff.xy + vec2(0.35, -0.12) * p.z) * 0.375, 0.37), 1.0).g;
    return vec2(uRain * c.b * smoothstep(0.35, 0.75, c.r) * smoothstep(0.42, 0.85, s) * 0.05, 0.3);
  }
  float prof = h < 1.15 ? min(1.0, c.r * uCut.x) * smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.22, 1.1, h)) : 0.0;
  float an = c.b > 0.01 ? c.b * smoothstep(6.6, 7.7, p.z) * (1.0 - smoothstep(8.3, 9.1, p.z)) : 0.0;
  float ice = an > prof ? 1.0 : 0.0;
  prof = max(prof, an);
  if (prof < 0.01) return vec2(0.0);
  vec3 w = vec3(p.xy + uOff.xy, p.z);
  vec4 n = textureLod(uN, w * vec3(0.125, 0.125, 0.14) + vec3(0.37, 0.37, 0.37 + uBoil.x), lod);
  // heaps: Worley the right way up, so they billow outward
  float big = clamp((n.g * 0.58 + n.b * 0.28 + n.a * 0.14 - 0.30) / 0.45, 0.0, 1.0);
  // (the thin upper part pays a little more, or single lumps are left hanging over the heap like balloons)
  float d = prof - 0.22 * (1.0 - smoothstep(0.0, 0.55, prof)) * (1.0 - ice) - (1.0 - big) * mix(uCut.y, 0.45, ice);
  if (d <= 0.0) return vec2(0.0);
  // the cauliflower on them, bent a little by the heaps
  vec4 f = textureLod(uN, w * vec3(0.625, 0.625, 0.61) + n.r * 0.10 + vec3(0.0, 0.0, uBoil.y), lod);
  float fine = f.g * 0.5 + f.b * 0.32 + f.a * 0.18;
  d -= (1.0 - fine) * mix(uCut.z, 0.16, ice) * bite * (1.0 - smoothstep(0.0, 0.7, d));
  // and the curd on that, 25 to 100 m across, for the nearest heaps: only at the edge, where it can be seen
  if (lod < 0.4 && d > 0.0 && d < 0.4) {
    vec4 g = textureLod(uN, w * 2.5 + f.r * 0.15, 0.0);
    d -= (1.0 - (g.g * 0.6 + g.b * 0.4)) * uCut.w * (1.0 - smoothstep(0.0, 0.4, d)) * (1.0 - lod * 2.5);
  }
  return vec2(smoothstep(0.0, mix(edge, 0.5, ice), d) * mix(0.55, 1.0, min(h, 1.0)) * mix(1.0, 0.35, ice) * smoothstep(0.0, 0.35, c.a), prof);
}
float hg(float m, float g) { float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * m, 1e-4), 1.5); }
float draine(float m, float g, float a) { float g2 = g * g; return hg(m, g) * (1.0 + a * m * m) / (1.0 + a * (1.0 + 2.0 * g2) / 3.0); }
// Droplets of 12 um through the published fit, the peak widened by uGp so the light round the sun is a
// glow in the cloud's edge and not a point.
float mie(float m, float k) { return mix(hg(m, uGp * k), draine(m, 0.56 * k, 21.0), 0.49); }
${ACES_GLSL}${OETF_GLSL}vec3 tone(vec3 c) { return oetf(aces(c * 0.72)); }
void main() {
  vec3 rd = bkDir(gl_FragCoord.xy / uRes);
  outColor = vec4(0.0);
  // The base and the top are shells round a curved earth, so the far bank goes down behind the horizon.
  float zb = (uRain > 0.0 ? 0.15 : BASE) - uOff.z, b = rd.z * R;
  float t0 = zb > 0.0 ? -b + sqrt(b * b + 2.0 * R * zb) : 0.0;
  float t1 = min(-b + sqrt(b * b + 2.0 * R * max(uTop - uOff.z, 0.1)), FAR);
  t0 = max(t0 * 0.98, ${NEAR_KM}.0);
  outMeta = vec4(0.0, 0.0, 0.0, 1.0);
  if (t1 <= t0) return;
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uJit);
  float mu = dot(rd, uSun), k = 1.0;
  float ph[4];
  for (int i = 0; i < 4; i++) { ph[i] = mie(mu, k); k *= 0.55; }
  float t = t0 + clamp(t0 * uSteps, 0.05, 0.32) * ign, T = 1.0, dw = 0.0, ww = 0.0;
  vec3 acc = vec3(0.0);
  int fine = -1;       // short steps left, or -1 before the ray has met a cloud
  for (int i = 0; i < 230; i++) {
    if (t > t1 || T < 0.015) break;
    float st = clamp(t * uSteps, 0.05, 0.32);            // a step is an angle, so far cloud is no coarser on screen
    if (fine > 0) { st *= 0.3; fine--; }
    vec3 p = rd * t;
    p.z += uOff.z + t * t * (1.0 - rd.z * rd.z) / (2.0 * R);
    vec4 c = coverAt(p.xy);
    if (c.r + c.b < 0.01 || c.a < 0.01) { t += st * 3.0; continue; }   // open air: stride
    float lod = clamp(log2(t / 22.0), 0.0, 3.0);
    vec2 d = dens(p, c, lod, uSoft.x, 1.0);
    if (d.x <= 0.0005) { t += st * 1.4; continue; }
    // ⚠ THE FIRST HIT IS LOOKED FOR AGAIN IN SHORT STEPS. The start is jittered by a whole step, 50 to 300 m, so
    // neighbouring rays met a cloud's face at as many depths and its shaded side came out as a mesh of dots.
    if (fine < 0) { fine = 6; t = max(t - st * 1.3, t0); continue; }
    // Six looks toward the light and two straight up, one loop so the density is compiled once here.
    // ⚠ THEY LOOK AT A SOFTER CLOUD THAN THE EYE DOES. Two looks at a cloud that's all or nothing give three
    // greys, and the shaded side came out in flat patches with hard edges.
    float od = 0.0, up = 0.0, s = 0.07, lt = 0.0;
    for (int q = 0; q < 8; q++) {
      bool sky = q > 5;
      vec3 lp = sky ? p + (q == 6 ? vec3(-rd.xy * 0.22, 0.30) : vec3(-rd.xy * 0.5, 0.75)) : p + uSun * (lt + s * 0.5);
      float v = dens(lp, coverAt(lp.xy), lod + uSoft.z, uSoft.y, uSoft.w).x;
      if (sky) up += v; else { od += v * s; lt += s; s *= 1.9; }
    }
    od *= uExt;
    float sun = 0.0, a = 1.0, e = 1.0;
    for (int q = 0; q < 4; q++) { sun += a * ph[q] * exp(-od * e); a *= 0.55; e *= 0.36; }
    float h = clamp((p.z - BASE) / 3.8, 0.0, 1.0);
    // How much cloud is between this lobe and the sky: what models the shaded side, where the sun says nothing.
    vec3 amb = mix(uAmbLow, uAmbTop, smoothstep(0.0, 0.7, h)) * mix(0.30, 1.0, exp(-up * 1.5)) + uFill;
    vec2 cd = p.xy - uCity.xy;
    amb += uCityCol * exp(-h * 3.0) / (1.0 + dot(cd, cd) * uCity.z);
    float al = 1.0 - exp(-d.x * uExt * st);
    acc += T * al * (uSunCol * sun + amb);
    dw += T * al * t; ww += T * al;
    T *= 1.0 - al;
    t += st;
  }
  float A = 1.0 - T;
  if (A < 0.002) return;
  float far = dw / ww, clear = exp(-far / uHaze);
  float n = fract(ign * 7.13 + 0.31) - 0.5;              // half a level of noise: a long soft gradient bands at 8 bits
  float al = clamp(A * clear + n / 255.0, 0.0, 1.0);
  outColor = vec4(clamp(tone(acc / A) * al + n / 255.0, 0.0, 1.0), al);
  outMeta = vec4(A * ${NEAR_KM}.0 / clamp(far, ${NEAR_KM}.0, FAR), A, 0.0, 1.0);
}`;

// How open the arc from each direction to the sun is. The air this side of the bank glows where the sun
// gets through and not where a cloud stands in the way, which is what a shaft is.
const RAYS_FS = `#version 300 es
precision highp float;
uniform sampler2D uMeta;
uniform vec3 uSun;
out vec4 outColor;
${MAP_GLSL}
void main() {
  vec3 d = bkDir(gl_FragCoord.xy / vec2(${RAY_W}.0, ${RAY_H}.0));
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float s = 0.0, w = 0.0;
  for (int i = 0; i < 28; i++) {
    float u = (float(i) + ign) / 28.0, k = 0.35 + u;     // the end near the sun counts for more
    s += k * (1.0 - textureLod(uMeta, bkUV(normalize(mix(d, uSun, u))), 0.0).g);
    w += k;
  }
  outColor = vec4(s / w, 0.0, 0.0, 1.0);
}`;

// What the CPU reads back: G how much of the sky's far side each part of the panorama hides, for the things
// still painted in 2-D (a satellite, a meteor), and R how much of the sun shows, over a degree round it.
const EYE_FS = `#version 300 es
precision highp float;
uniform sampler2D uMeta;
uniform vec3 uSun;
out vec4 outColor;
${MAP_GLSL}
void main() {
  float s = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996, r = 0.009 * sqrt((float(i) + 0.5) / 16.0);
    s += textureLod(uMeta, bkUV(normalize(uSun + vec3(-uSun.y * cos(a), uSun.x * cos(a), sin(a)) * r)), 0.0).g;
  }
  vec2 c = gl_FragCoord.xy / vec2(${EYE_W}.0, ${EYE_H}.0), q = 0.25 / vec2(${EYE_W}.0, ${EYE_H}.0);
  float o = 0.0;
  for (int i = 0; i < 4; i++) o += textureLod(uMeta, c + q * vec2(i % 2 == 0 ? 1.0 : -1.0, i < 2 ? 1.0 : -1.0), 0.0).g;
  outColor = vec4(1.0 - s / 16.0, o * 0.25, 0.0, 1.0);
}`;

// ── WHAT THE SKY READS (gl/sky.js) ───────────────────────────────────────────────────────────────
// 'bkRead' is the bank along a direction: premultiplied colour, alpha after haze, and 'op' how much of
// the sun or a star it hides. 'bkRays' is the shafts. 'bkCirrus' is the ice cloud over everything.
export const BANK_GLSL = `
uniform sampler2D uBkA;
uniform sampler2D uBkB;
uniform sampler2D uBmA;
uniform sampler2D uBmB;
uniform sampler2D uBrB;
uniform sampler2D uBkI;     // the cirrus
uniform vec4 uBk;          // how far A has gone over to B, how much bank, how much shaft, how much cirrus
uniform vec3 uBsA;         // how far the eye has gone past the clouds since each was drawn, km
uniform vec3 uBsB;
uniform vec2 uBkOff;       // the cirrus's place, km
uniform vec3 uBkIce;       // its colour away from the light
uniform vec3 uBkLight;     // the light's colour, sun or moon
uniform vec3 uBkDir;       // and direction
${MAP_GLSL}
// ⚠ HOW FAR TO SHIFT IS READ OFF THE MIPS, never off the texel (2026-12-25). A cloud's distance stops dead at its
// outline, so a shift by the texel's own jumped there, and a few hundred metres of flying tore every edge into
// scraps. Distance times opacity over opacity, blurred, is the cloud's own distance carried out past its edge.
float bkInv(sampler2D meta, vec2 uv) {
  vec2 m = textureLod(meta, uv, 3.0).rg + textureLod(meta, uv, 5.5).rg * 0.06;
  return m.x / max(m.y, 1e-4) / ${NEAR_KM}.0;
}
vec4 bkOne(sampler2D col, sampler2D meta, vec3 d, vec3 shift, out float op) {
  // (twice: once from here, and once from where that lands, which settles it at a cloud's edge)
  vec2 uv = bkUV(normalize(d + shift * bkInv(meta, bkUV(d))));
  uv = bkUV(normalize(d + shift * bkInv(meta, uv)));
  op = textureLod(meta, uv, 0.0).g;
  return texture(col, uv);
}
vec4 bkRead(vec3 d, out float op) {
  op = 0.0;
  float el = asin(clamp(d.z, -1.0, 1.0));
  if (el < -0.004 || el > ${ELEV}) return vec4(0.0);
  vec4 c = bkOne(uBkB, uBmB, d, uBsB, op);
  if (uBk.x < 1.0) { float o2; vec4 a = bkOne(uBkA, uBmA, d, uBsA, o2); c = mix(a, c, uBk.x); op = mix(o2, op, uBk.x); }
  float e = (1.0 - smoothstep(${(ELEV * 0.84).toFixed(3)}, ${ELEV}, el)) * smoothstep(-0.004, 0.004, el) * uBk.y;
  op *= e;
  return c * e;
}
float bkRays(vec3 d) { return texture(uBrB, bkUV(d)).r; }
// Ice at 9 km, off its own map (ICE_FS). Alpha in w.
vec4 bkCirrus(vec3 d) {
  if (uBk.w <= 0.0 || d.z < 0.015) return vec4(0.0);
  float b = d.z * 6371.0, t = -b + sqrt(b * b + 2.0 * 6371.0 * 9.0);
  vec2 p = d.xy * t + uBkOff;
  // turned by 47/50 and 17/50, so a whole number of maps is still whole over the wrap
  p = vec2(p.x * 0.94 - p.y * 0.34, p.x * 0.34 + p.y * 0.94);
  // (the mip by hand: this is inside a branch, where a plain texture() has no derivatives)
  float a = textureLod(uBkI, p * (50.0 / ${WRAP_KM}.0), clamp(log2(t * t / 900.0), 0.0, 6.0)).r;
  a *= uBk.w * exp(-t / 130.0) * 0.62;
  float m = max(dot(d, uBkDir), 0.0), m6 = m * m * m; m6 *= m6;
  return vec4(uBkIce + uBkLight * (0.30 + 0.55 * m6 + 0.8 * pow(m6, 10.0)), a);
}`;

declareProgram(VERT, NOISE_FS, null, { late: true });
declareProgram(VERT, ICE_FS, null, { late: true });
declareProgram(VERT, COVER_FS, null, { late: true });
declareProgram(VERT, MARCH_FS, null, { late: true });
declareProgram(VERT, RAYS_FS, null, { late: true });
declareProgram(VERT, EYE_FS, null, { late: true });

// ── THE SKY'S WEATHER AND HOUR, AS THE BANK'S NUMBERS ────────────────────────────────────────────
// cover  how much of the ground has cloud over it   amount  how much of the bank shows at all
// tall   how high ordinary cloud builds             storm   the share that are thunderheads
// haze   km the air lets you see it through         cirrus  the ice over it
// Under a solid deck the bank is what fills the gap below it at the horizon, so it stays, dull and dim.
export const BANK_WX = Object.freeze({
  clear:     { cover: 0.42, amount: 1.00, tall: 1.00, storm: 0.05, haze: 88, cirrus: 0.75, dull: 0.00 },
  cloudy:    { cover: 0.62, amount: 1.00, tall: 1.15, storm: 0.10, haze: 72, cirrus: 0.45, dull: 0.25 },
  overcast:  { cover: 0.85, amount: 0.80, tall: 0.80, storm: 0.04, haze: 46, cirrus: 0.00, dull: 0.80 },
  rain:      { cover: 0.85, amount: 0.65, tall: 0.90, storm: 0.16, haze: 26, cirrus: 0.00, dull: 0.85 },
  storm:     { cover: 0.88, amount: 0.95, tall: 1.20, storm: 0.45, haze: 40, cirrus: 0.00, dull: 0.80 },
  acid_rain: { cover: 0.85, amount: 0.65, tall: 0.90, storm: 0.20, haze: 26, cirrus: 0.00, dull: 0.85 },
  ion_storm: { cover: 0.85, amount: 0.80, tall: 1.20, storm: 0.50, haze: 40, cirrus: 0.00, dull: 0.85 },
  snow:      { cover: 0.80, amount: 0.45, tall: 0.70, storm: 0.00, haze: 18, cirrus: 0.00, dull: 0.80 },
  dust:      { cover: 0.35, amount: 0.45, tall: 0.90, storm: 0.00, haze: 16, cirrus: 0.10, dull: 0.40 },
  ash:       { cover: 0.40, amount: 0.40, tall: 0.80, storm: 0.00, haze: 14, cirrus: 0.00, dull: 0.60 },
  fog:       { cover: 0.50, amount: 0.00, tall: 0.70, storm: 0.00, haze: 8,  cirrus: 0.00, dull: 0.80 },
});
const lin1 = (c) => { c = Math.max(0, c) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lin = (c) => [lin1(c[0]), lin1(c[1]), lin1(c[2])];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const grey = (c, t) => { const l = lum(c); return mix3(c, [l, l, l], t); };
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const sat = (x) => Math.max(0, Math.min(1, x));
// The light that comes out of the march's own tone curve (tone(): aces(c * 0.72)) as `l`, display linear.
const untone = (l) => { const a = 2.51 - 2.43 * l, b = 0.03 - 0.59 * l; return (-b + Math.sqrt(b * b + 0.56 * l * a)) / (2 * a) / 0.72; };
const ss = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// `s`: { wx, top, hor (0-255), sunCol (0-255) | null, sunEl (deg, below the horizon too), sunDir (unit),
//        moonDir | null, moonLit 0..1, night 0..1, city 0..1, aurora 0..1 }. Pure, so scripts/gl/cloud-bank-smoke.mjs
// can ask it about any hour and weather. Everything it returns is a number or a list of them, so the
// caller can ease one look into the next.
export function bankLook(s) {
  const W = BANK_WX[s.wx] || BANK_WX.clear, night = sat(s.night || 0);
  const top = lin(s.top), hor = lin(s.hor), dull = W.dull;
  // The clouds keep the sun after the street loses it, and from under the horizon it lights them from below:
  // the bases go pink and then red while the tops are already blue.
  const day = s.sunEl == null ? 0 : ss(-11, 2, s.sunEl);
  const low = 1 - ss(4, 26, s.sunEl ?? 0);
  // Less air between them and it, so a little whiter than the light on the ground.
  let sun = mul(mix3(lin(s.sunCol || [255, 132, 72]), [1, 0.9, 0.76], 0.03 + 0.50 * (1 - low)), 2.6 + 0.25 * low);
  sun = mul(sun, day * (1 - 0.86 * dull));
  const moonK = (s.moonDir ? sat(s.moonLit || 0) : 0) * ss(0.55, 0.95, night) * (1 - 0.9 * dull);
  const moon = mul([0.62, 0.74, 1.0], 0.060 * moonK);
  // ⚠ EACH TAKES ITS LIGHT OFF THE OTHER, so at dawn the red of one goes out before the blue of the other
  // comes up. Whichever is brighter winning flipped the clouds' colour and their direction in one frame.
  const ls = lum(sun), lm = lum(moon), useMoon = ls < lm, k = 1 - Math.min(ls, lm) / Math.max(ls, lm, 1e-6);
  // The sky's light: the dome over it, greyed by all the scattering it has been through.
  const dome = grey(mix3(hor, top, 0.5), 0.45 + 0.4 * dull);
  const lift = 1.25 * (1 - 0.35 * dull);
  const auro = (s.aurora || 0) * night * (1 - dull);           // the curtains over them, on their tops
  const ambTop = mul(dome, lift).map((v, i) => v + [0.003, 0.012, 0.007][i] * auro), ambLow = mul(grey(mix3(hor, top, 0.25), 0.4 + 0.5 * dull), 0.52 * lift);
  // Under all of it, what a night cloud always gets (gl/night-sky.js cloudSkyLight). ⚠ GIVEN AS THE COLOUR IT SHOULD
  // SHOW: the tone curve takes a third of anything this dark, which is what made the shaded sides black at dusk. The moon's
  // share is small because it lights the bank itself, above, and a full one here took the shape out of the lobes.
  const fill = cloudSkyLight({ top: s.top, hor: s.hor, night, moon: moonK * 0.3, aurora: (s.aurora || 0) * 0.7 }).map((v) => untone(v * (1 - 0.85 * dull)));
  const cityK = sat(s.city || 0) * ss(0.4, 0.95, night);
  return { cover: W.cover, amount: W.amount, tall: W.tall, storm: W.storm, haze: W.haze,
    cirrus: W.cirrus * (1 - 0.45 * night), rain: W.storm >= 0.15 ? 1 : 0,
    light: mul(useMoon ? moon : sun, k), dir: useMoon ? s.moonDir : s.sunDir, ambTop, ambLow, fill,
    city: mul([1.0, 0.56, 0.27], 0.075 * cityK), ice: mul(ambTop, 0.55).map((v, i) => v + 0.7 * fill[i]), rays: day * ss(-3, 2, s.sunEl ?? -9) * (0.25 + 0.75 * low) * (1 - dull) };
}
const EASE = ['cover', 'amount', 'tall', 'storm', 'haze', 'cirrus', 'rain', 'rays'], EASE3 = ['light', 'ambTop', 'ambLow', 'fill', 'city', 'ice'];
export function easeLook(a, b, k) {
  const o = { dir: b.dir };
  for (const n of EASE) o[n] = a[n] + (b[n] - a[n]) * k;
  for (const n of EASE3) o[n] = mix3(a[n], b[n], k);
  return o;
}
// The largest change between two looks, as a share of what each is worth on screen.
export function lookGap(a, b) {
  let g = 0;
  for (const n of ['cover', 'amount', 'tall', 'storm']) g = Math.max(g, Math.abs(a[n] - b[n]));
  g = Math.max(g, Math.abs(a.haze - b.haze) / 80);
  for (const n of ['light', 'ambTop', 'ambLow', 'fill', 'city']) {
    const s = Math.max(0.004, lum(a[n]), lum(b[n]));
    for (let c = 0; c < 3; c++) g = Math.max(g, Math.abs(a[n][c] - b[n][c]) / s * 0.5);
  }
  const d = a.dir && b.dir ? a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] + a.dir[2] * b.dir[2] : 1;
  return Math.max(g, Math.acos(Math.max(-1, Math.min(1, d))) * 3);
}

const wrap = (v) => ((v % WRAP_KM) + WRAP_KM) % WRAP_KM;
const near = (d) => d - WRAP_KM * Math.round(d / WRAP_KM);      // the short way round the wrap
// Where the eye is over the clouds: its own place less how far they've drifted. `sec` is the wall clock.
// Whether an eye at `was` that's at `at` `sec` seconds on was put there rather than went. The wind's share is taken
// off first: a tab hidden for a minute comes back a kilometre downwind, and that's a shift like any other.
export function bankJumped(was, at, sec) {
  return Math.hypot(near(at[0] - was[0] + DRIFT[0] * sec), near(at[1] - was[1] + DRIFT[1] * sec)) > JUMP_KM;
}
export function bankPlace(xTiles, yTiles, zTiles, sec) {
  return [wrap(xTiles * KM_PER_TILE - DRIFT[0] * (sec % 1e7)), wrap(yTiles * KM_PER_TILE - DRIFT[1] * (sec % 1e7)),
    Math.max(0, Math.min(1.0, zTiles * KM_PER_TILE))];
}

const BANKS = new WeakMap();
// For the console: every live bank's state, `__cloudBank()`.
const LIVE = new Set();
if (typeof globalThis !== 'undefined') globalThis.__cloudBank = () => [...LIVE].map((b) => b.stats());

function createBank(gl, W, H) {
  const P = {};
  const src = { noise: NOISE_FS, ice: ICE_FS, cover: COVER_FS, march: MARCH_FS, rays: RAYS_FS, eye: EYE_FS };
  for (const n in src) P[n] = { a: layerProgramAsync(gl, VERT, src[n], 'cloud bank ' + n), u: null };
  const vao = gl.createVertexArray(), fbo = gl.createFramebuffer(), fboP = gl.createFramebuffer();
  let ready = false, noise = null, noiseZ = 0, cov = null, iceTex = null, eyeTex = null, ring = null, dead = false;
  let work = null, slice = 0, fadeAt = 0, fadeMs = 1, look = null, lastMs = 0, runs = 0, burst = true, sunVis = 1, sunWant = 1;
  let pbo = null, fence = null, fenceAt = 0, wasAt = null, wasSec = 0;
  const px = new Uint8Array(EYE_W * EYE_H * 4);

  const use = (n) => {
    const p = P[n];
    if (!p.u) {
      p.u = {};
      for (let i = 0, c = gl.getProgramParameter(p.a.p, gl.ACTIVE_UNIFORMS); i < c; i++) { const a = gl.getActiveUniform(p.a.p, i).name; p.u[a] = gl.getUniformLocation(p.a.p, a); }
    }
    gl.useProgram(p.a.p);
    return p.u;
  };
  const target = (tex, w, h) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
  };
  const bind = (unit, kind, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind, tex); };
  const round = () => gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);   // the texture just made: it goes all the way round

  function setup() {
    noise = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, noise);
    gl.texStorage3D(gl.TEXTURE_3D, 7, gl.RGBA8, NOISE_N, NOISE_N, NOISE_N);
    filterBound(gl, { mip: true, kind: gl.TEXTURE_3D });
    gl.bindTexture(gl.TEXTURE_3D, null);
    cov = texture2D(gl, { w: COV_N, h: COV_N });
    eyeTex = texture2D(gl, { w: EYE_W, h: EYE_H, filter: gl.NEAREST });
    pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, px.length, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    ring = [0, 1, 2].map(() => {
      const col = texture2D(gl, { w: W, h: H }); round();
      const meta = texture2D(gl, { w: W, h: H, format: gl.RG8, base: gl.RG }); round(); filterBound(gl, { mip: true }); gl.generateMipmap(gl.TEXTURE_2D);
      const rays = texture2D(gl, { w: RAY_W, h: RAY_H, format: gl.R8, base: gl.RED }); round();
      return { col, meta, rays, at: [0, 0, 0], look: null };
    });
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.clearColor(0, 0, 0, 0);
    for (const r of ring) { attach(r); gl.clear(gl.COLOR_BUFFER_BIT); }
    // ⚠ TWO TARGETS OF DIFFERENT KINDS. If a driver won't have it the bank is off, and the sky is as it was.
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) dead = true;
  }
  function attach(r) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboP);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, r.col, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, r.meta, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, W, H);
  }
  function bakeNoise(n) {
    const u = use('noise');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, NOISE_N, NOISE_N);
    for (let i = 0; i < n && noiseZ < NOISE_N; i++, noiseZ++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, noise, 0, noiseZ);
      gl.uniform1f(u.uZ, (noiseZ + 0.5) / NOISE_N);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (noiseZ >= NOISE_N) { bind(0, gl.TEXTURE_3D, noise); gl.generateMipmap(gl.TEXTURE_3D); bakeIce(); gl.bindTexture(gl.TEXTURE_3D, null); }
  }
  function bakeIce() {
    iceTex = texture2D(gl, { w: ICE_N, h: ICE_N, format: gl.R8, base: gl.RED });
    const u = use('ice');
    target(iceTex, ICE_N, ICE_N); gl.uniform1i(u.uN, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind(1, gl.TEXTURE_2D, iceTex); gl.generateMipmap(gl.TEXTURE_2D); filterBound(gl, { mip: true, wrap: gl.REPEAT });
    bind(1, gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
  }
  function begin(s) {
    work = ring[2]; slice = 0;
    work.at = s.at.slice(); work.look = look; work.boil = s.sec * BOIL; work.cityAt = s.cityAt || [0, 0];
    const u = use('cover');
    target(cov, COV_N, COV_N);
    gl.uniform2f(u.uOff, work.at[0], work.at[1]);
    gl.uniform1f(u.uCover, look.cover); gl.uniform1f(u.uTall, look.tall); gl.uniform1f(u.uStorm, look.storm);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function march(n, slices) {
    const L = work.look, u = use('march');
    attach(work);
    bind(1, gl.TEXTURE_2D, cov); bind(0, gl.TEXTURE_3D, noise);
    gl.uniform1i(u.uN, 0); gl.uniform1i(u.uCov, 1);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform3f(u.uOff, work.at[0], work.at[1], work.at[2]);
    gl.uniform2f(u.uBoil, work.boil % 1, (work.boil * 3) % 1);
    gl.uniform3fv(u.uSun, L.dir); gl.uniform3fv(u.uSunCol, mul(L.light, BANK_TUNE.light));
    gl.uniform3fv(u.uAmbTop, mul(L.ambTop, BANK_TUNE.amb)); gl.uniform3fv(u.uAmbLow, mul(L.ambLow, BANK_TUNE.amb)); gl.uniform3fv(u.uFill, L.fill);
    gl.uniform3fv(u.uCityCol, L.city); gl.uniform3f(u.uCity, work.cityAt[0], work.cityAt[1], 1 / 90);
    gl.uniform4fv(u.uCut, BANK_TUNE.cut); gl.uniform4fv(u.uSoft, BANK_TUNE.soft); gl.uniform1f(u.uExt, BANK_TUNE.ext); gl.uniform1f(u.uGp, BANK_TUNE.gp); gl.uniform1f(u.uSteps, BANK_TUNE.steps);
    gl.uniform1f(u.uHaze, L.haze); gl.uniform1f(u.uTop, L.storm > 0.001 ? 9.2 : 1.1 + 4.4 * Math.max(1, L.tall)); gl.uniform1f(u.uRain, L.rain);
    gl.uniform1f(u.uJit, (runs * 0.61803) % 1);
    gl.enable(gl.SCISSOR_TEST);
    for (let i = 0; i < n && slice < slices; i++, slice++) {
      const x0 = Math.floor(slice * W / slices), x1 = Math.floor((slice + 1) * W / slices);
      gl.scissor(x0, 0, x1 - x0, H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    bind(0, gl.TEXTURE_3D, null);
  }
  function finish(now) {
    const d = work.look.dir;
    let u = use('rays');
    target(work.rays, RAY_W, RAY_H); bind(0, gl.TEXTURE_2D, work.meta); gl.generateMipmap(gl.TEXTURE_2D);   // for bkInv
    gl.uniform1i(u.uMeta, 0); gl.uniform3fv(u.uSun, d);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!fence) {
      u = use('eye');
      target(eyeTex, EYE_W, EYE_H); gl.uniform1i(u.uMeta, 0); gl.uniform3fv(u.uSun, d);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.readPixels(0, 0, EYE_W, EYE_H, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); fenceAt = now;
    }
    ring = [ring[1], work, ring[0]];
    work = null; runs++; fadeAt = now; fadeMs = burst ? 450 : 1100; burst = false;
  }
  // ⚠ READ ONLY ONCE IT'S LONG DONE. getBufferSubData blocks on everything queued before it (gl/occ-readback.js),
  // so the answer is left a tenth of a second before anybody asks.
  function poll(now) {
    if (!fence || now - fenceAt < 120) return;
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED) return;
    gl.deleteSync(fence); fence = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    sunWant = px[0] / 255;
  }

  // One frame's share. `s`: { look (bankLook), at (bankPlace), sec, now (ms), cityAt [km], slices, rate }.
  // Returns true once there's a bank to read.
  function step(s) {
    if (dead) return false;
    if (!ready) {
      let all = true;
      for (const n in P) all = P[n].a.ready() && all;
      if (!all) return false;
      ready = true;
    }
    gl.bindVertexArray(vao);
    if (!noise) { setup(); if (dead) return false; }
    if (noiseZ < NOISE_N) { bakeNoise(s.rate > 4 ? NOISE_N : 6); return false; }
    const dt = Math.min(0.25, Math.max(0, (s.now - lastMs) / 1000)); lastMs = s.now;
    // ⚠ SOMEWHERE ELSE IN ONE STEP (a respawn, a lift, a seat a district away) and the pictures here are of other
    // clouds. Under 4 km they used to be shifted across, and hung over the player smeared for two seconds. They're
    // put down instead, and the new one fades in as the first ever does. No aircraft does 250 m a frame.
    if (wasAt && bankJumped(wasAt, s.at, s.sec - wasSec)) { for (const r of ring) r.look = null; work = null; burst = true; }
    wasAt = s.at; wasSec = s.sec;
    // A jump (a new day set, a flight somewhere else) is taken at once; weather comes over in half a minute.
    const B = ring[1], far = B.look ? Math.hypot(near(s.at[0] - B.at[0]), near(s.at[1] - B.at[1])) : 0;
    const turn = look ? Math.acos(Math.max(-1, Math.min(1, look.dir[0] * s.look.dir[0] + look.dir[1] * s.look.dir[1] + look.dir[2] * s.look.dir[2]))) : 9;
    if (!look || far > 4 || turn > 0.12 || (BANK_TUNE.snap && lookGap(look, s.look) > 0.02)) { look = s.look; if (!burst) { burst = true; work = null; } }
    else look = easeLook(look, s.look, 1 - Math.exp(-dt / 10));
    const fade = Math.min(1, (s.now - fadeAt) / fadeMs);
    if (!work && fade >= 1 || !B.look && !work) {
      // Another only when the last is out of date: the eye or the wind has gone 60 m, or the light has turned.
      if (!B.look || burst || far > 0.06 || Math.abs(s.at[2] - B.at[2]) > 0.02 || lookGap(look, B.look) > 0.012) begin(s);
    }
    if (work && slice < s.slices) march(burst ? Math.max(s.rate, Math.ceil(s.slices / 10)) : s.rate, s.slices);
    if (work && slice >= s.slices && fade >= 1) finish(s.now);
    poll(s.now);
    sunVis += (sunWant - sunVis) * (1 - Math.exp(-dt / 0.6));
    return !!ring[1].look;
  }
  // Hand the pair to a program that includes BANK_GLSL, on units `unit` to `unit + 5`.
  function read(u, unit, s) {
    const [A, B] = ring, f = sat((s.now - fadeAt) / fadeMs), k = f * f * (3 - 2 * f);
    bind(unit, gl.TEXTURE_2D, A.col); bind(unit + 1, gl.TEXTURE_2D, B.col); bind(unit + 2, gl.TEXTURE_2D, A.meta);
    bind(unit + 3, gl.TEXTURE_2D, B.meta); bind(unit + 4, gl.TEXTURE_2D, B.rays); bind(unit + 5, gl.TEXTURE_2D, iceTex);
    gl.uniform1i(u.uBkA, unit); gl.uniform1i(u.uBkB, unit + 1); gl.uniform1i(u.uBmA, unit + 2); gl.uniform1i(u.uBmB, unit + 3);
    gl.uniform1i(u.uBrB, unit + 4); gl.uniform1i(u.uBkI, unit + 5);
    const sh = (r) => [near(s.at[0] - r.at[0]), near(s.at[1] - r.at[1]), s.at[2] - r.at[2]];
    gl.uniform4f(u.uBk, A.look || k >= 1 ? k : 1, look.amount * (A.look ? 1 : k), look.rays * BANK_TUNE.rays * (A.look ? 1 : k), look.cirrus * (A.look ? 1 : k));
    gl.uniform3fv(u.uBsA, sh(A)); gl.uniform3fv(u.uBsB, sh(B));
    gl.uniform2f(u.uBkOff, s.at[0], s.at[1]);
    gl.uniform3fv(u.uBkIce, look.ice); gl.uniform3fv(u.uBkLight, look.light); gl.uniform3fv(u.uBkDir, look.dir);
  }
  // How much of a thing in this direction (x east, y south, z up, unit) the bank hides, 0 to 1, off the last read.
  function hidden(d) {
    const el = Math.asin(Math.max(-1, Math.min(1, d[2]))) - EL0;
    if (!look || el < 0 || el > ELEV) return 0;
    const i = Math.floor((Math.atan2(d[1], d[0]) / (2 * Math.PI) + 0.5) * EYE_W) % EYE_W, j = Math.min(EYE_H - 1, Math.floor(Math.sqrt(el / ELEV) * EYE_H));
    return px[(j * EYE_W + i) * 4 + 1] / 255 * look.amount * (1 - ss(ELEV * 0.84, ELEV, el));
  }
  function unread(unit) { for (let i = 0; i < 6; i++) bind(unit + i, gl.TEXTURE_2D, null); }
  return { step, read, unread, hidden, get sunVis() { return sunVis; }, get look() { return look; }, get runs() { return runs; },
    stats: () => ({ ready, dead, noiseZ, slice, runs, burst, working: !!work, sunVis: +sunVis.toFixed(3), look, at: ring && ring[1].at }) };
}

// The frame's step (gl/world.js glSkyPass). Null until there's a bank to read, or on a failure, which
// turns it off for this context and leaves the sky as it was.
export function stepCloudBank(gl, s) {
  let b = BANKS.get(gl);
  if (b === 0) return null;
  try {
    if (!b) { BANKS.set(gl, b = createBank(gl, s.w || 4096, s.h || 512)); LIVE.add(b); }
    for (const c of [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    return b.step(s) ? b : null;
  } catch (e) {
    BANKS.set(gl, 0);
    console.warn('[cloud bank] off:', e?.message || e);
    return null;
  } finally {
    gl.bindVertexArray(null); gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindTexture(gl.TEXTURE_3D, null);
  }
}
