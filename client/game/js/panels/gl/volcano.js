// MOUNT CINDER AND ITS RANGE: the mountains' own GL layer.
//
// Two programs, drawn after the ground: the flows have one of their own, and everything else shares the other.
//   - the RANGE: a grid over a 'range' landform (coneAt again), layered rock on the steep faces, scree
//     below them, old snow on the high ground that faces away from the sun;
//   - the CONE: a polar mesh off the shared shape (coneAt in client/shared/wildlands.js), basalt and
//     ash lit by the sun, gullies down the flanks, the rock beside a flow glowing with it;
//   - the LAVA: the crater's lake churning, and the flows (`flows` on the landform), each a strip of
//     mesh of its own (buildFlows): a channel between banks, quick and bright down the middle, crusting
//     over as it slows, piling up at the end into a front that crumbles. Cold ones lie beside them;
//   - the COLUMN: an eruption plume of camera-facing puffs rising from the crater and leaning with
//     the landform's `plume` bearing, orange underneath where the lake lights it, with lightning in it;
//   - the FOUNTAIN: lava thrown up off the lake in bursts, and the glow over it after dark;
//   - the FALLS (`falls` on a flow): the river over a rock step, in strands, with a splash and a pool;
//   - an ERUPTION (client/shared/eruption.js): the fountain several times the height, the column wider
//     and lit further up, and a surge of fresh lava down every flow;
//   - the CAMP (`camp` on the landform): the Null's listening post at the foot, under a cloak. What
//     you see is a shimmer of hex cells, a rim of refracted sky and the emitter pylons' small lights;
//     the cloak drops for a moment every so often, and fails close up, showing the black huts inside.
//
// Render only, like everything in the wildlands: the cone's shape (and so the floor the cockpit
// lands on, and which cells are lava) is coneAt's, which this only draws more finely. The camp is
// scenery; nothing on the server knows it's there.
//
// Coordinates go up in WORLD tiles and are moved into the map window's frame by uWc in the vertex
// shader, so the mesh is built once per landform and never rebuilt as the window recentres.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgramAsync } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { LAKE_SPREAD } from '../../../../shared/lava.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';

const PUFFS = 210, BOMBS = 120, BIG_BOMBS = 640;   // the big ones only fly in an eruption
// The lake in an eruption, risen uErupt.w tiles and easing back to its level over the breach, short of
// the first fall. client/shared/lava.js has the same sums, and they're what kills.
const LAKE_LIFT_GLSL = `float lakeLift(vec2 xy) { return uErupt.w * (1.0 - smoothstep(uCrater, uCrater * ${LAKE_SPREAD.toFixed(2)}, length(xy - uTop.xy))); }
`;
const VERT = `#version 300 es
in vec3 aPos;      // world tiles (x, y) and world z; for a puff, the puff's index and its corner
in vec3 aNormal;
in vec4 aMat;      // x lava (on the range, the height 0..1), y heat (how near a flow), z hollow (-) or ridge (+), w part: -1 ledge, 0 flank, 1 crater, 3 camp hut, 4 pylon, 5 puff, 6 range, 7 bomb, 8 glow, 9 a live flow and 10 a cold one (buildFlows), 11 a block off a front, 12 a splash and 13 the light at the foot of a fall
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec3 uTop;          // the summit: x, y world tiles, z its height
uniform vec4 uPlume;        // the plume's lean (x, y unit), its height, its spread
uniform vec2 uCam;          // the camera's heading (sinh, cosh), for the puffs to face it
uniform float uTime;
uniform float uLake;        // the lava lake's height
uniform vec4 uErupt;        // an eruption: how hard, seconds since the lava came over the lip (-1: it hasn't), its size, how far the lake has risen
uniform float uCrater;
uniform float uGzOn;
uniform vec2 uGzWc;
${GROUND_HEIGHT_GLSL}
out vec3 vW;       // world position (absolute x, y)
out vec3 vN;
out vec4 vMat;
out float vDepth;
out vec2 vUv;
out float vLife;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
${LAKE_LIFT_GLSL}void main() {
  vec3 p = aPos;
  vUv = vec2(0.0); vLife = 0.0;
  vec3 nn = aNormal;
  vec2 right = vec2(uCam.y, uCam.x);
  if (aMat.w > 12.5) {
    // The light off a fall's foot.
    vUv = vec2(aMat.y == 1.0 || aMat.y == 2.0 ? 1.0 : -1.0, aMat.y > 1.5 ? 1.0 : -1.0);
    p = aPos + vec3(right * vUv.x, vUv.y) * aMat.z * (1.0 + 0.4 * uErupt.x);
  } else if (aMat.w > 11.5) {
    // Lava thrown up where a fall lands (buildSplash): aNormal is how far out it goes, and how high.
    float s = aMat.x, T = 0.8 + 0.9 * h1(s), k = uTime / T + h1(s + 9.0), life = fract(k), go = 0.5 + 0.8 * h1(s + floor(k) * 1.7);
    vUv = vec2(aMat.y == 1.0 || aMat.y == 2.0 ? 1.0 : -1.0, aMat.y > 1.5 ? 1.0 : -1.0);
    p = aPos + vec3(aNormal.xy * life * go, aNormal.z * go * (1.0 + 0.8 * uErupt.x) * 4.0 * life * (1.0 - life)) + vec3(right * vUv.x, vUv.y) * aMat.z * (1.0 - 0.5 * life);
    vLife = life * 0.7;
  } else if (aMat.w > 10.99) {
    // A block off a flow's front (buildRocks): it lets go, tumbles down, and lies there going black.
    float s = aMat.x, T = 7.0 + 9.0 * h1(s), k = uTime / T + h1(s + 9.0), life = fract(k), go = min(1.0, life / 0.32); go = go * go * (3.0 - 2.0 * go) * 0.4 + go * go * 0.6;
    float c = aMat.y, a = go * (7.0 + 5.0 * h1(s + 2.0)) + s;
    vUv = vec2(c == 1.0 || c == 2.0 ? 1.0 : -1.0, c > 1.5 ? 1.0 : -1.0);
    vec2 t = vec2(vUv.x * cos(a) - vUv.y * sin(a), vUv.x * sin(a) + vUv.y * cos(a)) * aMat.z;
    p = aPos + aNormal * go + vec3(right * t.x, t.y);
    p.z += abs(sin(go * 9.4)) * (1.0 - go) * 0.22;
    vLife = life;
  } else if (aMat.w > 7.5) {
    // The glow over the crater: one card facing the eye.
    p = vec3(uTop.xy + right * aPos.y * 17.0 * (1.0 + 0.7 * uErupt.x), uLake + 3.0 + aPos.z * 15.0 * (1.0 + 0.9 * uErupt.x));
    vUv = aPos.yz;
  } else if (aMat.w > 6.5) {
    // A bomb off the lake: up and back down on its own clock, thrown higher while a burst is on.
    float i = aPos.x, T = 2.4 + 1.6 * h1(i), k = uTime / T + h1(i + 9.0), n = floor(k), life = fract(k);
    float burst = 0.3 + 0.7 * smoothstep(0.35, 0.8, h1(floor(uTime / 6.0) + 3.0));
    float a = h1(i + n * 1.7) * 6.2832, sp = h1(i + n * 2.3), ap = (1.6 + 4.6 * h1(i + n * 3.1)) * burst;
    float size = (0.07 + 0.15 * h1(i + 5.0)) * (1.0 - 0.5 * life);
    float out_ = sp * 1.5 + life * sp * 3.4 * burst, tall = 1.0, down = 0.0;
    if (i > ${BOMBS}.5 - 1.0) {
      // The rest wait for an eruption: a fountain several times the height, falling on the flanks.
      T = 4.5 + 3.0 * h1(i); k = uTime / T + h1(i + 9.0); n = floor(k); life = fract(k);
      a = h1(i + n * 1.7) * 6.2832; sp = h1(i + n * 2.3);
      float up = h1(i + n * 3.1), on = smoothstep(0.0, 0.25, uErupt.x - 0.24 - 0.45 * h1(i + 4.0));
      // Most go up the middle in a column; one in five is flung wide and comes down on the flank.
      float wide = step(0.8, h1(i + 6.0)), far = life * mix(0.8 + 3.2 * sp * sp, 8.0 + 16.0 * sp, wide) * uErupt.x;
      ap = mix(7.0 + 36.0 * up * (1.0 - 0.6 * sp), 13.0 + 14.0 * up, wide) * uErupt.x; out_ = sp * 2.2 + far;
      down = max(0.0, far - 9.0) * 0.9;
      size = (0.22 + 0.50 * pow(h1(i + 5.0), 3.0) + 0.14 * (1.0 - wide)) * (1.0 - 0.5 * life) * on;
      tall = 1.0 + 0.55 * abs(ap * 4.0 * (1.0 - 2.0 * life) / T);   // drawn out along the way it's going
      size *= inversesqrt(tall) * 1.25;
    }
    p = vec3(uTop.xy + vec2(cos(a), sin(a)) * out_ + right * aPos.y * size,
      uLake + 0.1 - down + ap * 4.0 * life * (1.0 - life) + aPos.z * size * tall);
    vUv = aPos.yz; vLife = life;
  } else if (aMat.w > 5.5) {
    // the range: its own ground
  } else if (aMat.w > 4.5) {
    // A puff: aPos.x its index, aPos.yz its corner (-1..1). It rises from the crater on its own clock
    // and comes round again, widening and leaning downwind as it climbs.
    float i = aPos.x, life = fract(h1(i) + uTime * (0.011 + 0.006 * h1(i + 3.0)));
    float hgt = life * uPlume.z;
    vec2 jit = vec2(h1(i + 1.0) - 0.5, h1(i + 2.0) - 0.5) * (2.2 + life * uPlume.w * 1.6);
    vec2 c = uTop.xy + uPlume.xy * hgt * hgt / max(uPlume.z, 1.0) * 1.1 + jit;
    float size = (2.0 + pow(life, 0.75) * uPlume.w * 1.5) * (1.0 + 0.55 * uErupt.x * (1.0 - 0.6 * life));
    p = vec3(c + right * aPos.y * size, uLake + 0.6 + hgt + aPos.z * size);
    nn = vec3(right * aPos.y, aPos.z);
    vUv = aPos.yz; vLife = life;
  } else if (aMat.w > 2.5 && uGzOn > 0.5) {
    // The camp stands on the ground's height (the mountains are their own ground).
    p.z += groundHeight(p.xy);
  } else if (aMat.w < 2.5) {
    // The cone. The lake climbs its crater's walls: whatever is under the level is brought up to it.
    p.z = max(p.z, min(p.z, uLake) + lakeLift(p.xy));
  }
  vW = p;
  vN = nn;
  vMat = aMat;
  vec4 clip = uViewProj * vec4(p.xy - uWc, p.z, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}`;

const COMMON = `#version 300 es
precision highp float;
in vec3 vW;
in vec3 vN;
in vec4 vMat;
in float vDepth;
in vec2 vUv;
in float vLife;
uniform vec3 uTop;
uniform vec3 uSun;          // toward the sun, unit
uniform vec3 uSunCol;       // its colour: warm when it's low, cold for the moon
uniform float uDay;         // 1 by day, down to about 0.28 at night
uniform float uNight;
uniform float uTime;
uniform vec3 uFogCol;
uniform vec3 uSky;          // the sky at the horizon, for the cloak's rim
uniform vec3 uEye;          // the eye, world (absolute x, y; z)
uniform vec4 uErupt;
uniform vec3 uFog;          // near, far, amount (the camp's)
uniform float uCrater;
uniform float uLake;
uniform float uMurk;        // how fast the weather hides them, per tile
out vec4 outColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
// fbm that drops the octaves a pixel is too big to hold ('fw' is the pixel's size in p), so rock a
// long way off is smooth instead of crawling.
float fbmF(vec2 p, float fw) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6; i++) { float k = 1.0 - smoothstep(0.3, 0.9, fw); s += a * mix(0.5, vnoise(p), k); n += a; p = p * 2.03 + 17.1; fw *= 2.03; a *= 0.55; }
  return s / n;
}
// The same in three dimensions, for the rock's own grain: a flat noise smears down a steep face.
float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0);
  return mix(mix(mix(hash3(i), hash3(i + e.yxx), u.x), mix(hash3(i + e.xyx), hash3(i + e.yyx), u.x), u.y),
    mix(mix(hash3(i + e.xxy), hash3(i + e.yxy), u.x), mix(hash3(i + e.xyy), hash3(i + e.yyy), u.x), u.y), u.z);
}
float rockF(vec3 p, float fw) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 5; i++) {
    float k = 1.0 - smoothstep(0.3, 0.9, fw);
    if (k > 0.0) s += a * mix(0.5, vnoise3(p), k); else s += a * 0.5;
    n += a; p = p.yzx * 2.03 + 17.1; fw *= 2.03; a *= 0.58;
  }
  return s / n;
}
// The normal, roughened by the grain's own slope. ⚠ Worked out from the noise, not from dFdx of it: a
// screen derivative is one value for four pixels, and it drew the rock in blocks. Three coarse octaves
// at three offsets, and skipped where a pixel is too big to show it.
float grain(vec3 p) { return vnoise3(p) * 0.55 + vnoise3(p.yzx * 2.03 + 17.1) * 0.29 + vnoise3(p.zxy * 4.1 + 31.7) * 0.16; }
vec3 bumped(vec3 n, vec3 p, float fw) {
  float k = 1.0 - smoothstep(0.10, 0.40, fw);
  if (k <= 0.0) return n;
  float e = 0.10, h = grain(p);
  vec3 g = vec3(grain(p + vec3(e, 0.0, 0.0)), grain(p + vec3(0.0, e, 0.0)), grain(p + vec3(0.0, 0.0, e))) - h;
  g = g / e * 0.55 * k;
  return normalize(n - (g - n * dot(g, n)));
}
// Sun, sky and a little light back off the ground. 'hol' is how hollow the place is.
vec3 daylight(vec3 n, float hol) {
  float sky = 0.5 + 0.5 * n.z;
  vec3 amb = mix(vec3(0.22, 0.20, 0.18), mix(vec3(0.42), uSky, 0.4), sky) * (1.0 + min(hol, 0.0) * 1.6);
  return (amb + uSunCol * 0.86 * max(0.0, dot(n, uSun)) * (1.0 + min(hol, 0.0) * 0.6)) * uDay;
}
// The air between. ⚠ THE MOUNTAINS DON'T TAKE THE FRAME'S FOG BAND: it's drawn for a street and is full
// by 34 tiles in any weather, and a mountain is what you see past that. They go pale toward the sky over
// their own long distance, thickest at the foot, which stands one ridge clear of the next. 'uMurk' is
// the weather's share of it (volcanoFrame): rain hides them by degrees and fog hides them.
vec3 aired(vec3 c, float k) {
  float d = max(0.0, vDepth - 30.0);
  c = mix(c, uFogCol, 1.0 - exp(-max(0.0, vDepth - 6.0) * uMurk));
  return mix(c, uSky * (0.55 + 0.45 * uDay), (1.0 - exp(-d / 250.0)) * k * mix(1.0, 0.6, clamp(vW.z / 22.0, 0.0, 1.0)));
}
// How hot, to a colour: dull red, orange, yellow, nearly white.
vec3 ember(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c = mix(vec3(0.34, 0.02, 0.005), vec3(1.0, 0.25, 0.03), smoothstep(0.0, 0.42, t));
  c = mix(c, vec3(1.0, 0.62, 0.16), smoothstep(0.42, 0.75, t));
  return mix(c, vec3(1.0, 0.93, 0.70), smoothstep(0.78, 1.0, t)) * (0.55 + (1.0 + 0.8 * uNight) * t);
}
`;

const FRAG = linearOut(COMMON + `${LAKE_LIFT_GLSL}float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// Cells, for the cloak: the distance to the nearest of a jittered grid of points, and to the second.
vec2 cells(vec2 p) {
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = vec2(hash(i + g), hash(i + g + 31.7));
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(d1, d2);
}
vec3 fogged(vec3 c) {
  float k = clamp((vDepth - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
  return mix(c, uFogCol, k * k * uFog.z);
}
void main() {
  float part = vMat.w;
  bool range = part > 5.5 && part < 6.5;
  if (part > 12.5) {
    float g = max(0.0, 1.0 - length(vUv)); g *= g;
    outColor = vec4(vec3(1.0, 0.40, 0.10) * g * (0.10 + 0.55 * uNight) * (0.9 + 0.1 * sin(uTime * 3.1 + vMat.x)) * exp(-vDepth * uMurk), 0.0);
    return;
  }
  if (part > 10.99 && part < 11.5) {
    // A block off the front: a lump with corners, bright where it broke and black by the time it stops.
    float an = atan(vUv.y, vUv.x), s = floor(vMat.x + 0.5) * 7.3, w5 = 6.2832 / (4.0 + floor(3.0 * hash(vec2(s, 2.0)))), edge = 0.62 / max(0.5, cos(mod(an + s, w5) - w5 * 0.5)), r = length(vUv * vec2(1.0, 1.25));
    float a = smoothstep(edge, edge - 0.12, r) * smoothstep(0.0, 0.03, vLife) * (1.0 - smoothstep(0.82, 1.0, vLife));
    float cool = smoothstep(0.05, 0.75, vLife), crack = vnoise(vUv * 3.1 + s);
    float facet = 0.55 + 0.75 * hash(vec2(floor((an + s + r * 0.6) / w5), s));
    vec3 c = vec3(0.075, 0.066, 0.066) * facet * uDay + facet * ember(0.62 - 0.45 * cool) * mix(1.0, smoothstep(0.55, 0.75, crack), smoothstep(0.0, 0.5, cool)) * (1.0 - cool * 0.8);
    outColor = vec4(c * a, a);
    return;
  }
  if (part > 4.5 && !range) {
    if (part > 7.5 && part < 8.5) {
      // The glow over the lake: light only, so it adds.
      float g = max(0.0, 1.0 - length(vUv)); g *= g;
      vec3 c = vec3(1.0, 0.36, 0.09) * g * (0.10 + 0.62 * uNight) * (0.88 + 0.12 * sin(uTime * 2.3)) * (1.0 + 1.5 * uErupt.x);
      outColor = vec4(c * exp(-vDepth * uMurk), 0.0);
      return;
    }
    if (part > 6.5) {
      // A bomb: white hot leaving the lake, red by the time it lands.
      float g = smoothstep(1.0, 0.25, length(vUv));
      vec3 c = mix(vec3(1.0, 0.86, 0.45), vec3(1.0, 0.26, 0.05), smoothstep(0.1, 0.85, vLife)) * (1.2 + 0.7 * uNight);
      outColor = vec4(c * g, g * 0.6);
      return;
    }
    // A puff of the column: billowed ash, its sunward side pale and its underside dark, lit orange
    // from below near the vent, and now and again lit from inside by lightning.
    float r = length(vUv);
    float n = fbm(vUv * 2.1 + vec2(vLife * 7.0, vLife * 3.0) + vMat.x * 13.0);
    float a = smoothstep(1.0, 0.35, r + (n - 0.5) * 0.9);
    a *= smoothstep(0.0, 0.05, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife)) * 0.86;
    vec3 toEye = normalize(vec3(uEye.xy - uTop.xy, 0.0));
    vec3 pn = normalize(vN * (0.8 + 0.7 * n) + toEye * sqrt(max(0.0, 1.0 - r * r)) + vec3(0.0, 0.0, (n - 0.5) * 1.2));
    float lit = 0.42 + 0.58 * smoothstep(-0.5, 0.9, dot(pn, uSun));
    vec3 ash = mix(vec3(0.17, 0.16, 0.165), vec3(0.60, 0.575, 0.55), smoothstep(0.25, 0.75, n) * 0.55 + vLife * 0.45) * mix(vec3(0.75, 0.8, 0.9), uSunCol, lit) * lit * (0.30 + 0.80 * uDay);
    ash *= 1.0 - 0.35 * uErupt.x;
    float under = smoothstep(0.30 + 0.35 * uErupt.x, 0.0, vLife) * (0.45 + 0.55 * smoothstep(0.4, -0.7, pn.z));
    ash += vec3(1.0, 0.34, 0.07) * under * (0.30 + 1.05 * uNight) * (1.0 + 0.9 * uErupt.x);
    // One flash in a few, inside a clump of the puffs at one height, gone in a fifth of a second.
    float tick = floor(uTime * 0.55), on = step(0.66 - 0.45 * uErupt.x, hash(vec2(tick, 4.0))), tf = fract(uTime * 0.55);
    float bolt = on * exp(-tf * 11.0) * (0.6 + 0.4 * sin(uTime * 90.0)) * step(0.62, hash(vec2(tick, floor(vMat.x * 2.7027 + 0.5))))
      * exp(-pow((vLife - 0.10 - 0.4 * hash(vec2(tick, 8.0))) * 13.0, 2.0)) * smoothstep(1.0, 0.1, r);
    ash += vec3(0.62, 0.66, 1.0) * bolt * (0.5 + 1.3 * uNight) * (0.4 + n);
    vec3 c = aired(ash, 0.6);
    outColor = vec4(c * a, a);
    return;
  }
  vec3 n = normalize(vN);
  if (part > 2.5 && !range) {
    // The camp under its cloak. 'cloak' is how hidden it is: nearly whole, dropping for a beat now
    // and again, and failing within a few tiles of the eye.
    float near = length(vW.xy - uEye.xy);
    float blink = smoothstep(0.0, 0.05, abs(fract(uTime * 0.09 + 0.31) - 0.5) - 0.47);   // a 0.6 s drop every ~11 s
    float cloak = clamp(smoothstep(2.0, 6.0, near) * (1.0 - blink * 0.8), 0.0, 1.0);
    vec3 view = normalize(uEye - vW);
    float fres = pow(1.0 - abs(dot(n, view)), 3.0);
    // Hex cells crawling over the shell.
    vec2 q = vW.xy * 3.0 + vec2(vW.z * 2.0, uTime * 0.6);
    vec2 hx = vec2(q.x + q.y * 0.577, q.y * 1.155);
    vec2 cc = cells(hx);
    float hex = 1.0 - smoothstep(0.02, 0.07, cc.y - cc.x);
    float shimmer = hex * (0.5 + 0.5 * sin(uTime * 3.0 + hash(floor(hx)) * 6.28));
    if (part > 3.5) {
      // A pylon: the cloak's emitters. Matte black steel with a cyan light at the top that the cloak
      // can't hide, which is how you find the place.
      float lit = 0.25 + 0.6 * max(0.0, dot(n, uSun));
      vec3 steel = vec3(0.07, 0.08, 0.09) * lit * uDay;
      float lamp = smoothstep(0.82, 0.95, vMat.x) * (0.6 + 0.4 * sin(uTime * 5.0 + vMat.y * 9.0));
      vec3 c = steel + vec3(0.25, 0.95, 1.0) * lamp * 1.6;
      float a = mix(1.0, 0.35, cloak) + lamp;
      c = fogged(c);
      outColor = vec4(c * min(a, 1.0), min(a, 1.0));
      return;
    }
    // A hut: black composite panels, a seam of dim cyan, seen only when the cloak is down.
    float lit = 0.3 + 0.7 * max(0.0, dot(n, uSun));
    vec3 hut = vec3(0.06, 0.065, 0.075) * lit * uDay + vec3(0.1, 0.55, 0.6) * smoothstep(0.96, 1.0, fract(vW.z * 6.0)) * 0.4;
    vec3 rim = uSky * 1.15 + vec3(0.25, 0.6, 0.7) * shimmer * 0.5;
    vec3 c = mix(hut, rim, cloak * 0.85);
    float a = mix(1.0, 0.05 + fres * 0.45 + shimmer * 0.12, cloak);
    c = fogged(c);
    outColor = vec4(c * a, a);
    return;
  }
  // The mountains' rock. Noise is read off the summit, not off the world's origin: a thousand tiles
  // out, a float has no digits left for the grain.
  vec2 w = vW.xy, q = w - uTop.xy;
  float fw = max(length(dFdx(vW)), length(dFdy(vW)));
  float rg = rockF(vec3(q, vW.z) * 1.3 + 200.0, fw * 1.3);
  rg = clamp((rg - 0.5) * 1.5 + 0.5, 0.0, 1.0);
  vec3 bn = bumped(n, vec3(q, vW.z) * 1.3 + 200.0, fw);
  if (range) {
    float up = vMat.x, slope = 1.0 - n.z, big = fbmF(q * 0.16 + 40.0, fw * 0.2);
    // Beds of old lava and tuff, tilted a little, standing out on the faces.
    float bed = vW.z * 1.5 + q.x * 0.035 - q.y * 0.02 + big * 2.4 + rg * 0.5;
    float band = mix(0.5, vnoise(vec2(bed * 1.7, 3.0)), 1.0 - smoothstep(0.15, 0.6, fw * 2.5));
    float streak = fbmF(vec2(dot(q, vec2(0.8, 0.6)) * 2.2, vW.z * 0.35), fw * 2.2);
    vec3 face = mix(vec3(0.155, 0.145, 0.15), vec3(0.345, 0.285, 0.25), smoothstep(0.3, 0.7, band)) * (0.75 + 0.5 * streak);
    vec3 scree = mix(vec3(0.335, 0.305, 0.275), vec3(0.42, 0.385, 0.345), rg);
    vec3 base = mix(scree, face, smoothstep(0.10, 0.30, slope + (rg - 0.5) * 0.22 + vMat.z * 0.25));
    // Old snow, grey with ash: high up, off the steep faces, lower on the side away from the sun (north
    // is -y) and lying in the hollows.
    float line = 0.50 + (big - 0.5) * 0.36 + n.y * 0.22 + vMat.z * 0.35;
    float snow = smoothstep(line, line + 0.10, up) * smoothstep(0.50, 0.68, bn.z + (rg - 0.5) * 0.35);
    base = mix(base, vec3(0.80, 0.82, 0.86) * (0.88 + 0.2 * rg), snow);
    vec3 c = base * daylight(mix(bn, n, snow * 0.5), vMat.z) * (1.0 + max(vMat.z, 0.0) * 0.5);
    outColor = vec4(aired(c, 1.0), 1.0);
    return;
  }
  float up = clamp(vW.z / max(uTop.z, 1e-3), 0.0, 1.0);
  vec3 c;
  float lift = lakeLift(vW.xy);
  if ((vMat.x + (rg - 0.5) * 0.5 > 0.42 && length(q) < uCrater) || (lift > 0.02 && length(q) < uCrater * 1.03 && vW.z < uLake + lift + 0.04)) {
    // Lava is its own light: the haze takes far less of it than of the rock, so it carries at night.
    // From where an aircraft can get to, the lake is a bright line in the breach: it needs no more than this.
    c = aired(ember(0.80 + 0.35 * (fbmF(q * 0.8 + vec2(uTime * 0.12, -uTime * 0.09), fw) - 0.5)), 0.45);
    outColor = vec4(c, 1.0);
    return;
  } else {
    float g = fbmF(q * 0.5 + 9.0, fw * 0.5);
    vec3 basalt = mix(vec3(0.105, 0.10, 0.11), vec3(0.25, 0.225, 0.225), rg) * (0.75 + 0.5 * g);
    vec3 rust = vec3(0.30, 0.17, 0.125) * (0.7 + 0.6 * rg);                         // oxidised cinder, in patches
    vec3 ash = vec3(0.40, 0.37, 0.34) * (0.75 + 0.45 * rg);
    vec3 base = mix(ash, basalt, smoothstep(0.08, 0.42, up + (g - 0.5) * 0.3));
    base = mix(base, rust, smoothstep(0.55, 0.72, g) * smoothstep(0.25, 0.7, up) * 0.75);
    base = mix(base, vec3(0.085, 0.07, 0.068) * (0.7 + 0.6 * rg), smoothstep(0.08, 0.5, vMat.y + (g - 0.5) * 0.25) * 0.85);   // scorched beside a flow
    if (part > 0.5 && part < 1.5) base = mix(vec3(0.15, 0.11, 0.10), vec3(0.42, 0.35, 0.14), smoothstep(0.5, 0.75, fbmF(q * 1.6, fw * 1.6)) * 0.7);   // sulphur in the crater
    if (part < -0.5) base = vec3(0.45, 0.42, 0.38) * (0.85 + 0.25 * rg);   // the ledge: packed ash
    c = base * daylight(part < -0.5 ? n : bn, vMat.z) * (1.0 + max(vMat.z, 0.0) * 0.5);
    // Inside the crater the lake lights the walls.
    if (part > 0.5 && part < 1.5) c += vec3(1.0, 0.30, 0.06) * (0.10 + 0.42 * uNight) * (1.0 - 0.6 * smoothstep(0.6, 1.0, up));
    c = aired(c, 1.0);
    // An eruption lights the mountain from its own summit.
    c += vec3(1.0, 0.34, 0.07) * base * uErupt.x * (0.25 + 1.5 * uNight) * exp(-max(0.0, length(q) - uCrater) / 13.0) * (0.35 + 0.65 * max(0.0, bn.z));
    // The rock beside a flow takes its light, more by night.
    c += vec3(1.0, 0.32, 0.06) * vMat.y * vMat.y * (0.22 + 0.7 * uNight);
  }
  outColor = vec4(c, 1.0);
}`, 'outColor');

// ── THE FLOWS' OWN PROGRAM ──
// Apart from the rock's so neither gets long: a cold compile through Direct3D grows faster than its
// source (gl:shader-size holds both under the limit).
const FLOW_VERT = `#version 300 es
in vec3 aPos;      // world tiles and world z
in vec3 aNormal;
in vec4 aMat;      // buildFlows: x across, y the lava's time down it, z 0 vent to 1 front, w kind and half-width
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform float uTime;
uniform vec4 uErupt;
uniform vec3 uTop;
uniform float uLake;
uniform float uCrater;
out vec3 vW;
out vec3 vN;
out vec4 vMat;
out float vDepth;
out vec2 vUv;
out float vLife;
// A surge: the slow wave always running down a flow and, in an eruption, the head of lava that came
// over the lip. A flow's own clock starts at a multiple of 128 (buildFlows).
float surgeAt(float phi) {
  float s = 0.5 + 0.5 * sin(phi * 0.42 - uTime * 0.42), q = uErupt.y * 1.5 - mod(phi, 128.0);
  return s * s * s + (uErupt.y < 0.0 ? 0.0 : 2.2 * uErupt.z * smoothstep(0.0, 1.6, q) * exp(-max(q, 0.0) / 14.0));
}
${LAKE_LIFT_GLSL}void main() {
  vec3 p = aPos;
  // The head of the river comes up with the lake.
  p.z += lakeLift(p.xy) * (1.0 - smoothstep(uLake + 0.6, uLake + 1.4, p.z));
  // It swells as a surge goes by (the fragment shader brightens the same wave).
  float su = surgeAt(aMat.y), hw = max(0.05, fract(aMat.w) * 8.0);
  if (aMat.w < 9.995) p.z += su * 0.09 * max(0.0, 1.0 - aMat.x * aMat.x / (hw * hw)) * (1.0 - smoothstep(0.8, 1.0, aMat.z));
  vW = p; vN = aNormal; vMat = aMat; vUv = vec2(0.0); vLife = 0.0;
  vec4 clip = uViewProj * vec4(p.xy - uWc, p.z, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}`;
const FLOW_FRAG = linearOut(COMMON + `
// ── LAVA ──
// A crust floating on light. 'a' is how open it is: 1 at the vent, torn skins on a bright river; 0 at
// the front, wide black slabs with thin seams, some of them healed shut. That is what keeps the slabs
// from all being one size.
// A surge: the slow wave always running down a flow and, in an eruption, the head of lava that came
// over the lip. A flow's own clock starts at a multiple of 128 (buildFlows).
float surgeAt(float phi) {
  float s = 0.5 + 0.5 * sin(phi * 0.42 - uTime * 0.42), q = uErupt.y * 1.5 - mod(phi, 128.0);
  return s * s * s + (uErupt.y < 0.0 ? 0.0 : 2.2 * uErupt.z * smoothstep(0.0, 1.6, q) * exp(-max(q, 0.0) / 14.0));
}
// Inside a slab (positive) or in a seam (negative), in pattern units; 'dir' is the way out of the slab.
float slabs(vec2 p, float a, out vec2 dir) {
  vec2 i = floor(p), f = fract(p), v1 = vec2(9.0), v2 = vec2(9.0); float d1 = 9.0, d2 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), v = g + vec2(hash(i + g), hash(i + g + 31.7)) - f;
    float d = length(v);
    if (d < d1) { d2 = d1; v2 = v1; d1 = d; v1 = v; } else if (d < d2) { d2 = d; v2 = v; }
  }
  float seam = vnoise(p * 0.55 + 7.0) * 1.5 - 0.35 + a * 0.5;      // where the seams gape and where they've healed
  dir = normalize(v2 - v1 + 1e-4);
  return d2 - d1 - max(0.0, mix(0.07, 0.42, a) * seam);
}
// Broken blocks in three dimensions, for a front: x how far inside a block, y the block's own number.
vec2 rubble(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)), c = i + g; float h = hash3(c);
    float d = length(g + vec3(h, fract(h * 57.3), fract(h * 113.7)) - f);
    if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
  }
  return vec2(d2 - d1, id);
}
// The surface at a pattern point. 'par' is how far the eye sees sideways into a seam, 'T' and 'B' the
// pattern's two ways in the world, 'heat' 0..1, 'fw' a pixel in pattern units.
vec3 crusted(vec2 p, float a, float heat, vec2 par, vec3 n, vec2 T, vec2 B, float fw) {
  vec2 q = p + (vec2(vnoise(p * 1.3), vnoise(p * 1.3 + 19.0)) - 0.5) * 0.55;
  vec2 d1, d2, d3;
  float big = slabs(q * 0.62, a, d1) / 0.62;
  float small = mix(1.0, slabs(q * 1.7 + 40.0, a * 1.3, d2) / 1.7, smoothstep(0.25, 0.7, a) * (1.0 - smoothstep(0.2, 0.5, fw)));
  float in_ = min(big, small); vec2 dir = big < small ? d1 : d2;
  float aa = max(fw * 0.9, 0.012), top = smoothstep(-aa, aa, in_);
  // Down a seam: the far wall of the slab beyond it, dull red, or the light at the bottom.
  float floor_ = smoothstep(aa, -aa, slabs((q + par) * 0.62, a, d3));
  float roll = fbmF(p * 0.9 + 3.0, fw), hot = heat * (0.72 + 0.5 * roll);
  vec3 deep = mix(ember(hot * 0.38), ember(hot), max(floor_, 1.0 - smoothstep(0.0, 0.25, length(par))));
  // The slab: rope folds across the way it runs, its edge broken down, and near the vent so thin the
  // light comes through it.
  float near = 1.0 - smoothstep(0.08, 0.35, fw), ph = p.x * 6.5 + p.y * p.y * 1.3 + (roll + vnoise(p * 1.7)) * 9.0, rope = near * smoothstep(0.42, 0.68, vnoise(p * 0.7 + 50.0)), fold = sin(ph) * rope;
  float edge = smoothstep(0.22, 0.0, in_);
  vec2 tilt = dir * edge * 0.9 + vec2(cos(ph) * 0.28 * rope, 0.0);
  vec3 sn = normalize(n + vec3(T * tilt.x + B * tilt.y, 0.0));
  vec3 rock = mix(vec3(0.055, 0.050, 0.055), vec3(0.15, 0.135, 0.135), fbmF(p * 2.3 + 11.0, fw * 2.3)) * (0.95 + 0.18 * fold);
  vec3 skin = rock * daylight(sn, 0.0) + ember(heat * 0.55) * (a * a * 0.55 * smoothstep(0.35, 0.8, roll) + edge * edge * 0.30 * (0.3 + a));
  vec3 c = mix(deep, skin, top);
  // Past where a slab is a pixel or two it would glitter, so it goes over to its own average.
  float farK = smoothstep(0.35, 1.1, fw);
  return mix(c, mix(rock * daylight(n, 0.0), ember(hot * 0.95), clamp(0.22 + 0.75 * a + (roll - 0.5) * 0.8, 0.0, 1.0)), farK);
}
void main() {
  float part = vMat.w;
  vec3 n = normalize(vN);
  // A FLOW (buildFlows). vMat: x tiles across from the middle, y the way down it in pattern units (long
  // where it runs fast, bunched where it slows), z 0 at the vent to 1 at the front, w the half-width.
  bool cold = part > 9.995;
  float x = vMat.x, k = clamp(vMat.z, 0.0, 1.0), hw = max(0.05, fract(part) * 8.0), px = max(length(dFdx(vW)), length(dFdy(vW)));
  vec3 q3 = vec3(vW.xy - uTop.xy, vW.z);
  vec2 T = normalize(q3.xy), B = vec2(-T.y, T.x);
  float rough = rockF(q3 * 1.9 + 60.0, px * 1.9);
  vec3 rn = bumped(n, q3 * 1.7 + 200.0, px);
  float toe = smoothstep(0.86, 0.97, k + (rough - 0.5) * 0.06), out_ = abs(x) - hw + (rough - 0.5) * 0.22;
  float bank = max(smoothstep(-max(px, 0.03), max(px, 0.03), out_), toe);
  // The banks and the front: clinker, broken small.
  vec3 clink = mix(vec3(0.05, 0.046, 0.05), vec3(0.19, 0.17, 0.165), smoothstep(0.25, 0.8, rough)) * (0.7 + 0.6 * vnoise3(q3 * 3.7));
  if (cold) {
    // An old flow: the same shapes gone cold, dusted with ash.
    vec2 d0; float in_ = slabs(vec2(vMat.y, x) * 0.62, 0.15, d0);
    float seam = (1.0 - smoothstep(0.0, 0.10 + px, in_)) * (1.0 - bank) * (1.0 - smoothstep(0.3, 1.0, px));
    vec3 c = mix(clink * 1.5, vec3(0.30, 0.28, 0.26) * (0.7 + 0.5 * rough), smoothstep(0.5, 0.85, rn.z * 0.6 + rough * 0.5) * 0.45) * (1.0 - 0.6 * seam);
    outColor = vec4(aired(c * daylight(rn, 0.0), 1.0), 1.0);
    return;
  }
  float surge = surgeAt(vMat.y);
  // buildFlows makes the normal longer where the lava has just come off a fall.
  float fresh = clamp(length(vN) - 1.0, 0.0, 1.0), sheet = smoothstep(0.35, 0.62, 1.0 - n.z) * step(k, 0.8);
  vec3 c = vec3(0.0);
  if (sheet > 0.5) {
    // Over a fall it parts round ribs of rock into strands, thinner the further it drops.
    float rib = vnoise(vec2(x * 1.9 + floor(vMat.y / 128.0) * 7.0 + 0.25 * sin(vW.z * 1.3), k * 40.0)) * 0.75 + 0.25 * vnoise(vec2(x * 6.0, vW.z * 0.9 + uTime * 0.7));
    if (rib > 0.86 - 0.36 * fresh || abs(x) > hw * (1.04 - 0.24 * fresh * vnoise(vec2(vW.z * 0.8 + uTime * 0.9, sign(x) * 4.0)))) discard;
  }
  if (bank < 0.999) {
    // The middle runs as one, the margins hang back, and the shear between them is torn open.
    float line = hw * (0.68 + 0.34 * (vnoise(vec2(vMat.y * 0.45 + sign(x) * 30.0, 3.0)) - 0.5)), m = smoothstep(line - max(0.02, px), line + max(0.02, px), abs(x));
    float rate = mix(0.62, 0.10, step(line, abs(x)));
    vec2 p = vec2(vMat.y - uTime * rate + step(line, abs(x)) * 40.0, x);
    float open_ = clamp(1.08 - k * 1.12 + 0.30 * surge + 0.9 * fresh, 0.0, 1.0) * mix(1.0, 0.55, m);
    float tear = vnoise(vec2(vMat.y * 1.1 - uTime * 0.45, sign(x) * 5.0));
    float shear = smoothstep(0.30 * tear, 0.0, abs(abs(x) - line + (rough - 0.5) * 0.3)) * smoothstep(0.30, 0.62, tear) * (1.0 - 0.8 * k);
    float heat = (1.0 - 0.38 * k * (1.0 - 0.6 * fresh)) * (0.90 + 0.18 * min(surge, 1.4)) * mix(1.0, 0.82, m) * (0.97 + 0.03 * sin(uTime * 2.1 + vMat.y));
    vec3 V = normalize(uEye - vW);
    vec2 par = vec2(dot(V.xy, T), dot(V.xy, B)) / max(0.3, dot(V, n)) * -0.16;
    c = mix(crusted(p, open_, heat, par, n, T, B, px), ember(heat), clamp(shear, 0.0, 1.0) * (1.0 - smoothstep(0.5, 1.5, px) * 0.6));
    c *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, max(0.07, px * 1.5), abs(abs(x) - line))) * (1.0 - clamp(shear + open_ * 1.6, 0.0, 1.0));   // shut, it's a black seam
    // The pool under one is all light, with skins just forming on it.
    c = mix(c, ember(heat * (0.74 + 0.34 * vnoise(p * 1.4))), 0.9 * smoothstep(0.35, 0.85, fresh + (vnoise(p * 0.8 + 7.0) - 0.5) * 0.4));
    if (sheet > 0.0) {
      // Over a fall it's a sheet: ropes of light pulled long, dropping, with torn skins of crust in them.
      float z = vW.z * 1.1 + uTime * 2.4, far = smoothstep(0.08, 0.4, px);
      float st = mix(vnoise(vec2(x * 5.0, z)) * 0.6 + vnoise(vec2(x * 11.0 + 3.0, z * 1.7)) * 0.4, 0.5, far), skin = mix(smoothstep(0.60, 0.74, vnoise(vec2(x * 2.3 + 9.0, z * 0.5))), 0.1, far);
      c = mix(c, mix(ember(heat * (0.42 + 0.72 * st - 0.10 * fresh)), vec3(0.10, 0.035, 0.02) + ember(0.22) * 0.5, skin * 0.75), sheet);
    }
    c = aired(c, 0.45);
  }
  if (bank > 0.001) {
    vec3 b = clink * daylight(rn, 0.0);
    // Light from inside: through the rubble of the front, slipping down its face, and over the lip.
    float steep = smoothstep(0.10, 0.55, 1.0 - n.z), fall_ = uTime * 0.16;
    float fine = 1.0 - smoothstep(0.10, 0.40, px);
    vec2 r1 = vec2(1.0, 0.5), r2 = r1;
    if (toe > 0.01 && fine > 0.0) {
      vec3 jag = q3 + (vec3(rough, vnoise3(q3 * 3.1), vnoise3(q3.zxy * 3.1)) - 0.5) * 0.22;
      r1 = rubble(vec3(jag.xy * 1.9, jag.z * 2.4 + fall_)); r2 = rubble(vec3(jag.xy * 4.6 + 9.0, jag.z * 5.4 + fall_ * 2.0));
      // each block its own tone and its own tilt, dark where it meets the next
      float tone = mix(1.0, (0.55 + 0.9 * r1.y) * (0.7 + 0.6 * r2.y) * (0.35 + 0.65 * smoothstep(0.0, 0.28, r1.x)) * (0.6 + 0.4 * smoothstep(0.0, 0.22, r2.x)), toe * fine);
      rn = normalize(rn + (vec3(r1.y, fract(r1.y * 7.0), fract(r1.y * 31.0)) - 0.5) * 0.9 * toe * fine);
      b = clink * daylight(rn, 0.0) * tone;
    }
    float spot = vnoise3(vec3(q3.xy * 0.9 + 3.0, q3.z * 0.9 + uTime * 0.07));
    // most of the seams have healed: a few gape, in patches, wider low on the face
    float gape = smoothstep(0.36, 0.72, spot + steep * 0.16 + (rough - 0.5) * 0.35), wide = mix(0.02, 0.24, gape * gape) + px;
    float seams = max(smoothstep(wide, wide * 0.15, r1.x), 0.55 * smoothstep(0.10 + px, 0.0, r2.x) * smoothstep(0.5, 0.75, spot)) * smoothstep(0.05, 0.45, gape) * (0.45 + 0.55 * smoothstep(0.35, 0.75, vnoise3(q3 * 1.3 + 20.0)));
    float slough = steep * smoothstep(0.62, 0.80, spot) * step(0.55, r2.y) * smoothstep(0.02, 0.10, r2.x);      // where a piece has just come away
    float face = toe * mix(0.16 + 0.24 * steep, clamp(seams + slough, 0.0, 1.0), fine);
    b = aired(b, 1.0);
    b += ember(0.24 + 0.24 * gape + 0.22 * slough) * face + vec3(1.0, 0.30, 0.05) * exp(-max(0.0, out_) / 0.32) * (1.0 - toe) * (0.20 + 0.45 * uNight) * (1.0 - 0.6 * k) + vec3(1.0, 0.24, 0.035) * toe * (0.03 + 0.16 * uNight) * (0.15 + 0.85 * gape) * (0.4 + 0.9 * rough);
    c = mix(c, b, bank);
  }
  outColor = vec4(c, 1.0);
}`, 'outColor');

// ── THE MESHES ──────────────────────────────────────────────────────────────────────────────────
const STRIDE = 10;   // pos3, normal3, mat4
const NR = 104, NS = 320;
const FAR_STEP = 3;   // a mountain a long way off draws every third row and column

// Normals, hollows and the vertex buffer, for a grid of points. `nb(i, j)` is a vertex's four
// neighbours: [in, out, back, on]. A hollow is a place below its neighbours: negative here, a ridge
// positive, and the shader darkens the one and lifts the other.
function* finish(ni, nj, pos, nb, mat, out) {
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const k = i * nj + j, [a, b, c, d] = nb(i, j);
      const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
      const wx = pos[d * 3] - pos[c * 3], wy = pos[d * 3 + 1] - pos[c * 3 + 1], wz = pos[d * 3 + 2] - pos[c * 3 + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nl = Math.hypot(nx, ny, nz), o = k * STRIDE, span = Math.hypot(ux, uy) + Math.hypot(wx, wy) || 1;
      out[o] = pos[k * 3]; out[o + 1] = pos[k * 3 + 1]; out[o + 2] = pos[k * 3 + 2];
      out[o + 3] = nl ? nx / nl : 0; out[o + 4] = nl ? ny / nl : 0; out[o + 5] = nl ? nz / nl : 1;
      const lap = (4 * pos[k * 3 + 2] - pos[a * 3 + 2] - pos[b * 3 + 2] - pos[c * 3 + 2] - pos[d * 3 + 2]) / span;
      mat(k, o, Math.max(-0.4, Math.min(0.3, lap * 1.6)));
    }
    yield;
  }
}
// A mountain's foot goes a little under the ground instead of lying on it, so the two never fight.
const sunk = (z) => z - 0.14 * (1 - Math.min(1, z / 0.5));

// ⚠ THE MESHES ARE BUILT A FEW ROWS A FRAME (generators, stepped by volcanoFrame in windshield.js). The
// mountains are in range of all of Coldwater, so built whole they'd be a stall on the first frame.
//
// The cone off coneAt, finer than the window's tiles: rings out from the summit, denser near the
// top where the crater's lip is. `tier` is CLIFF_TIER, coneAt's bands into world z.
export function* buildCone(l, coneAt, tier) {
  const SR = l.solidRadius || l.radius, nv = (NR + 1) * NS;
  const pos = new Float32Array(nv * 3), lav = new Float32Array(nv), part = new Float32Array(nv);
  for (let i = 0; i <= NR; i++) {
    const r = SR * Math.pow(i / NR, 0.85);
    for (let j = 0; j < NS; j++) {
      const k = i * NS + j, a = j / NS * Math.PI * 2, x = l.x + Math.cos(a) * r, y = l.y + Math.sin(a) * r;
      const c = coneAt(x, y);
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = sunk((c && c.id === l.id ? c.bands : 0) * tier);
      lav[k] = c && c.part === 'lava' && r < l.crater * 0.75 ? 1 : 0;   // the lake; the flows are strips of their own
      part[k] = c ? (c.part === 'crater' ? 1 : c.part === 'ledge' ? -1 : 0) : 0;   // the ledge is on the other side of 0 from the crater, so no edge blends through it
    }
    yield;
  }
  // The lake's edge, softened a step or two, so the shader's cut through it is a curve and not the
  // grid's own corners.
  let edge = Float32Array.from(lav);
  const blur = (a) => {
    const nx = new Float32Array(nv);
    for (let i = 0; i <= NR; i++) for (let j = 0; j < NS; j++) {
      const k = i * NS + j;
      nx[k] = (a[k] * 2 + a[i > 0 ? k - NS : k] + a[i < NR ? k + NS : k] + a[i * NS + (j + 1) % NS] + a[i * NS + (j + NS - 1) % NS]) / 6;
    }
    return nx;
  };
  edge = blur(edge); yield; edge = blur(edge); yield;
  // Heat: the rock beside a live flow takes its light. Read off the rule, so it fades with the distance.
  const heat = new Float32Array(nv);
  for (let i = 0; i <= NR; i++) {
    for (let j = 0; j < NS; j++) {
      const k = i * NS + j, c = coneAt(pos[k * 3], pos[k * 3 + 1]), g = c && c.flow != null ? c.flow : 99;
      heat[k] = 0.68 * Math.exp(-Math.max(0, g) / 1.6);   // never full: a flow's own edge can stand a little inside its cells
      // the strips lie on the cone (buildFlows), so under one it stands back
      if (c && Math.min(g, c.cold ?? 99) < 0.15) pos[k * 3 + 2] -= 0.35;
    }
    yield;
  }
  const out = new Float32Array(nv * STRIDE);
  yield* finish(NR + 1, NS, pos, (i, j) => [Math.max(0, i - 1) * NS + j, Math.min(NR, i + 1) * NS + j, i * NS + (j + NS - 1) % NS, i * NS + (j + 1) % NS],
    (k, o, hol) => { out[o + 6] = edge[k]; out[o + 7] = heat[k]; out[o + 8] = k < NS * 2 ? 0 : hol; out[o + 9] = part[k]; }, out);
  const quads = (si, sj) => {
    const idx = [];
    for (let i = 0; i < NR; i += si) for (let j = 0; j < NS; j += sj) {
      const i1 = Math.min(NR, i + si), j1 = (j + sj) % NS, a = i * NS + j, b = i * NS + j1, c = i1 * NS + j1, d = i1 * NS + j;
      idx.push(a, d, b, b, d, c);
    }
    return new Uint32Array(idx);
  };
  return { verts: out, idx: quads(1, 1), far: quads(2, 2) };
}

// THE FLOWS: a strip laid down each of `l.runs` (flowAt in client/shared/wildlands.js is its middle and
// width), so the lava has a shape of its own instead of being painted on the cone. Across it: a bank
// either side, broken down on the outside, and the lava between them, low in its channel at the vent
// and brim full by the time it slows. At the end it piles up into a steep front.
// aMat: x tiles across from the middle; y how far down in PATTERN units, which is the time the lava
// takes to get there, so a slab drawn out where it's quick bunches up where it's slow; z 0 at the
// vent to 1 at the front; w 9 (live) or 10 (cold), plus the half-width over 8.
const INNER = [0, 0.3, 0.6, 0.84, 1], OUTER = [[0.16, 0.02], [0.45, 0], [0.85, -0.5], [1.45, -9]];
export function* buildFlows(l, coneAt, tier, flowAt) {
  const verts = [], idx = [], far = [], fronts = [];
  const SR = l.solidRadius || l.radius, span = SR - l.crater, STEP = 0.3;
  const ground = (x, y) => (coneAt(x, y)?.bands || 0) * tier;
  const cols = [];
  for (let i = OUTER.length - 1; i >= 0; i--) cols.push([-1, OUTER[i], 1]);
  for (let i = INNER.length - 1; i > 0; i--) cols.push([-1, null, INNER[i]]);
  for (const q of INNER) cols.push([1, null, q]);
  for (const o of OUTER) cols.push([1, o, 1]);
  // a lip isn't straight: how far each part of it stands out, tiles
  const jut = (o) => 0.42 + 0.30 * Math.sin(o * 1.3) + 0.16 * Math.sin(o * 3.7 + 1);
  const nj = cols.length, mainPhi = new Map(), falls = [];
  let live = 0, still = 0;
  for (const run of l.runs || []) {
    const r0 = l.crater + run.from * span, r1 = l.crater + run.reach * span, n0 = Math.ceil((r1 - r0) / STEP);
    // Rows down it, with more of them over a fall, where the whole drop is in half a tile.
    const rows = [], mid = [];
    for (let i = 0; i <= n0; i++) { const r = r0 + (r1 - r0) * i / n0; if (!(run.falls || []).some((f) => Math.abs(r - f.r) < 0.5)) rows.push(r); }
    for (const f of run.falls || []) for (const d of [-0.5, -0.36, -0.25, -0.17, -0.08, 0, 0.08, 0.17, 0.25, 0.36, 0.5]) rows.push(f.r + d);
    rows.sort((a, b) => a - b);
    const ni = rows.length;
    for (let i = 0; i < ni; i++) {
      const r = Math.min(r1 - 1e-4, Math.max(r0 + 1e-4, rows[i])), f = flowAt(l, run, r);
      let below = 99; for (const q of run.falls || []) if (r - q.r > -0.5 && r - q.r < below) below = r - q.r;
      mid.push({ x: f.x, y: f.y, w: f.w, k: f.k, r, end: r1 - r, start: r - r0, below });
    }
    yield;
    for (const m of mid) m.g = ground(m.x, m.y);
    yield;
    for (let i = 1; i < ni; i++) mid[i].g = Math.min(mid[i].g, mid[i - 1].g);   // it never runs uphill
    const pos = new Float32Array(ni * nj * 3), mat = new Float32Array(ni * nj * 4);
    // A live flow's clock starts at a multiple of 128, and a lobe's where its flow had got to, so a surge
    // reaches it in its turn.
    let phi = run.cold ? 17 * still++ : 128 * live++ + (run.lobe ? (mainPhi.get(run.seed) || []).reduce((b, m) => (m.r <= r0 ? m.phi : b), 0) : 0);
    if (!run.cold && !run.lobe) mainPhi.set(run.seed, []);
    const phi0 = phi;
    for (let i = 0; i < ni; i++) {
      const m = mid[i], a = mid[Math.max(0, i - 1)], b = mid[Math.min(ni - 1, i + 1)], L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const bx = -(b.y - a.y) / L, by = (b.x - a.x) / L;
      if (i) phi += (m.r - mid[i - 1].r) / (0.45 + 1.35 * Math.pow(1 - m.k, 1.4));
      if (!run.cold && !run.lobe) mainPhi.get(run.seed).push({ r: m.r, phi: phi - phi0 });
      // Off a lip the sheet stands clear of the rock, and comes back to it down the pool.
      const near = m.below < 1.6 ? 1 : 0, clear = 0.32 * sst(-0.3, 0.25, m.below) * (1 - sst(0.5, 1.8, m.below)) * (m.below < 2 ? 1 : 0), tx = by, ty = -bx;
      const toe = sst(0.80, 0.97, m.k), n1 = 1 - Math.min(1, m.end / 1.1), nose = Math.sqrt(Math.max(0, 1 - n1 * n1));
      const born = run.open ? sst(0, 7, m.start) : sst(0, 2.2, m.start), W = run.W / 3.4;
      const lip = ((run.cold ? 0.26 : 0.10 + 0.16 * m.k) + toe * (run.lobe ? 0.30 : 0.55) * (0.6 + 0.4 * W)) * born;
      const lake = run.open ? 1 - sst(0, 6, m.start) : 0;
      for (let j = 0; j < nj; j++) {
        const [side, o, q] = cols[j], k = i * nj + j;
        let off = side * (o ? m.w + o[0] * (1 - 0.35 * toe) * nose : m.w * q);
        if (o && toe) off += side * toe * 0.22 * Math.sin(phi * 3.7 + j) * nose;
        const x = m.x + bx * off, y = m.y + by * off, g = ground(x, y), push = near ? clear + jut(off + run.seed) * sst(-0.5, -0.2, m.below) * (1 - sst(0.5, 1.6, m.below)) : 0, rag = Math.sin(phi * 5.1 + j * 2.3 + run.seed) * 0.5 + Math.sin(phi * 11.7 - j * 4.1) * 0.5;
        let z;
        if (o) z = o[1] < -1 ? g - 0.45 : (g * 0.6 + m.g * 0.4) + (lip * (1 + o[1]) + o[0] * 0.03 + rag * (0.045 + 0.11 * toe)) * nose - 0.35 * (1 - nose);
        else z = (near ? m.g : Math.max(m.g, m.g * 0.75 + g * 0.25)) + (lip - 0.07 * (1 - m.k) * (1 - lake) + 0.13 * (1 - q * q)) * nose + (run.lobe ? -0.10 * (1 - born) : 0) - 0.35 * (1 - nose);
        if (i === ni - 1) z = g - 0.45;
        pos[k * 3] = x + tx * push; pos[k * 3 + 1] = y + ty * push; pos[k * 3 + 2] = z;
        mat[k * 4] = off; mat[k * 4 + 1] = phi; mat[k * 4 + 2] = m.k; mat[k * 4 + 3] = (run.cold ? 10 : 9) + Math.min(0.98, m.w / 8);
      }
      if (i % 3 === 2) yield;
    }
    for (const f of run.falls || []) {
      const i = mid.findIndex((m) => m.r >= f.r + 0.45), m = mid[i], b = mid[i + 4], L = Math.hypot(b.x - m.x, b.y - m.y) || 1;
      falls.push({ x: m.x, y: m.y, z: m.g + 0.15, dx: (b.x - m.x) / L, dy: (b.y - m.y) / L, w: m.w, drop: f.drop * tier });
    }
    if (!run.cold) {
      const e = mid[Math.max(0, ni - 5)], b = mid[ni - 1], a = mid[Math.max(0, ni - 12)], L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      fronts.push({ x: e.x, y: e.y, z: e.g + 0.5, dx: (b.x - a.x) / L, dy: (b.y - a.y) / L, w: mid[Math.max(0, ni - 12)].w, size: run.lobe ? 0.7 : 1 });
    }
    const out = new Float32Array(ni * nj * STRIDE);
    yield* finish(ni, nj, pos, (i, j) => [Math.max(0, i - 1) * nj + j, Math.min(ni - 1, i + 1) * nj + j, i * nj + Math.max(0, j - 1), i * nj + Math.min(nj - 1, j + 1)],
      (k, o) => {
        for (let c = 0; c < 4; c++) out[o + 6 + c] = mat[k * 4 + c];
        // the normal's length says how lately it came off a fall (1 is not at all, 2 is the splash)
        const d = mid[(k / nj) | 0].below, fresh = d > 20 ? 0 : d < 0.25 ? Math.max(0, (d + 0.5) / 0.75) : Math.exp(-Math.max(0, d - 1.2) / 3.2);
        for (let c = 3; c < 6; c++) out[o + c] *= 1 + fresh;
      }, out);
    const at = verts.reduce((n, v) => n + v.length / STRIDE, 0);
    verts.push(out);
    const grid = (si, list) => {
      for (let i = 0; i < ni - 1; i += si) for (let j = 0; j < nj - 1; j++) {
        const i1 = Math.min(ni - 1, i + si), a = at + i * nj + j, d = at + i1 * nj + j;
        list.push(a, d, a + 1, a + 1, d, d + 1);
      }
    };
    grid(1, idx); yield; grid(FAR_STEP, far); yield;
  }
  const all = new Float32Array(verts.reduce((n, v) => n + v.length, 0));
  let o = 0; for (const v of verts) { all.set(v, o); o += v.length; }
  yield;
  const rocks = joined(buildRocks(fronts, ground), buildSplash(falls)); yield;
  const near = Uint32Array.from(idx); yield;
  return { verts: all, idx: near, far: Uint32Array.from(far), rocks };
}
const sst = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const joined = (a, b) => { const o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
// Where a fall lands: drops of lava thrown up all along its foot (w 12), and one card of light (w 13).
// aPos where, aNormal how far out and how high, aMat: x its number, y its corner, z its size.
function buildSplash(falls) {
  const out = [], h = (n) => { const v = Math.sin(n * 47.3) * 43758.5453; return v - Math.floor(v); };
  falls.forEach((f, fi) => {
    for (let i = 0; i < 54; i++) {
      const s = fi * 71 + i, off = (h(s) - 0.5) * 1.8 * f.w, a = (h(s + 0.2) - 0.5) * 2.4, go = 0.3 + 1.1 * h(s + 0.5);
      const dx = f.dx * Math.cos(a) - f.dy * Math.sin(a), dy = f.dy * Math.cos(a) + f.dx * Math.sin(a), up = (0.2 + 0.6 * h(s + 0.6) ** 2) * f.drop, size = 0.05 + 0.11 * h(s + 0.8) ** 2;
      for (const c of [0, 1, 2, 0, 2, 3]) out.push(f.x - f.dy * off, f.y + f.dx * off, f.z, dx * go, dy * go, up, s, c, size, 12);
    }
    for (const c of [0, 1, 2, 0, 2, 3]) out.push(f.x + f.dx * 0.5, f.y + f.dy * 0.5, f.z + f.drop * 0.35, 0, 0, 1, fi * 2.1, c, 2.2 * f.w, 13);
  });
  return new Float32Array(out);
}
// The blocks that break off a front and roll. aPos where it lets go, aNormal the way to where it stops,
// aMat: x its number, y its corner, z its size, w 11. The vertex shader moves it.
function buildRocks(fronts, ground) {
  const out = [], N = 16, h = (n) => { const v = Math.sin(n * 91.7) * 43758.5453; return v - Math.floor(v); };
  fronts.forEach((f, fi) => {
    for (let i = 0; i < N; i++) {
      const s = fi * 37 + i, a = (h(s) - 0.5) * 2.2, ca = Math.cos(a), sa = Math.sin(a), dx = f.dx * ca - f.dy * sa, dy = f.dy * ca + f.dx * sa;
      const x = f.x + dx * f.w * 0.75, y = f.y + dy * f.w * 0.75, go = 1.0 + 2.2 * h(s + 0.3), ex = x + dx * go, ey = y + dy * go, size = (0.05 + 0.12 * h(s + 0.7) ** 2) * f.size;
      const z = (f.z + ground(x, y)) * 0.5, fall = ground(ex, ey) + size * 0.6 - z;
      for (const c of [0, 1, 2, 0, 2, 3]) out.push(x, y, z, ex - x, ey - y, fall, s, c, size, 11);
    }
  });
  return new Float32Array(out);
}

// A range off coneAt: a square grid over its box, less the cells that stand on nothing.
export function* buildRange(l, coneAt, tier, step = 0.8) {
  const B = l.box, nx = Math.ceil((B.x1 - B.x0) / step / FAR_STEP) * FAR_STEP + 1, ny = Math.ceil((B.y1 - B.y0) / step / FAR_STEP) * FAR_STEP + 1;
  const pos = new Float32Array(nx * ny * 3), on = new Uint8Array(nx * ny);
  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const k = i * nx + j, x = B.x0 + j * step, y = B.y0 + i * step, c = coneAt(x, y);
      // where the volcano stands higher the range runs on under it, just below its skin
      const z = c ? (c.id === l.id ? c.bands * tier : c.bands * tier * 0.9 - 0.4) : 0;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = sunk(z); on[k] = c ? (c.id === l.id ? 1 : 2) : 0;
    }
    yield;
  }
  const out = new Float32Array(nx * ny * STRIDE);
  yield* finish(ny, nx, pos, (i, j) => [Math.max(0, i - 1) * nx + j, Math.min(ny - 1, i + 1) * nx + j, i * nx + Math.max(0, j - 1), i * nx + Math.min(nx - 1, j + 1)],
    (k, o, hol) => { out[o + 6] = Math.max(0, pos[k * 3 + 2]) / ((l.peakTiers || 1) * tier); out[o + 8] = hol; out[o + 9] = 6; }, out);
  const quads = (s) => {
    const idx = [];
    for (let i = 0; i + s < ny; i += s) for (let j = 0; j + s < nx; j += s) {
      const a = i * nx + j, b = a + s, d = a + s * nx, c = d + s;
      if (on[a] === 1 || on[b] === 1 || on[c] === 1 || on[d] === 1) idx.push(a, d, b, b, d, c);
    }
    return new Uint32Array(idx);
  };
  return { verts: out, idx: quads(1), far: quads(FAR_STEP) };
}

// The camp: three low huts with sloped roofs, a mast with a dish, and a ring of emitter pylons.
// Triangles, flat-shaded. A pylon's aMat.x runs 0 at its foot to 1 at its tip (its lamp).
export function buildCamp(l) {
  const C = l.camp;
  if (!C) return null;
  const b = C.bearing * Math.PI / 180, cx = l.x + Math.cos(b) * C.dist, cy = l.y + Math.sin(b) * C.dist;
  const out = [];
  const tri = (p, q, r, kind, mx = [0, 0, 0]) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], wx = r[0] - p[0], wy = r[1] - p[1], wz = r[2] - p[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    for (let i = 0; i < 3; i++) { const v = [p, q, r][i]; out.push(v[0], v[1], v[2], nx, ny, nz, mx[i], 0, 0, kind); }
  };
  // A prism of `sides` faces round (x, y), from z0 to z1, its top drawn in to `top` of its radius.
  const prism = (x, y, rad, z0, z1, sides, rot, kind, top = 1, lampTip = false) => {
    for (let s = 0; s < sides; s++) {
      const a0 = rot + s / sides * Math.PI * 2, a1 = rot + (s + 1) / sides * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * rad, y + Math.sin(a0) * rad, z0], p1 = [x + Math.cos(a1) * rad, y + Math.sin(a1) * rad, z0];
      const q0 = [x + Math.cos(a0) * rad * top, y + Math.sin(a0) * rad * top, z1], q1 = [x + Math.cos(a1) * rad * top, y + Math.sin(a1) * rad * top, z1];
      const m0 = lampTip ? [0, 0, 1] : [0, 0, 0], m1 = lampTip ? [0, 1, 1] : [0, 0, 0];
      tri(p0, p1, q1, kind, m0); tri(p0, q1, q0, kind, m1);
      tri(q0, q1, [x, y, z1 + (top < 1 ? rad * 0.15 : 0)], kind, lampTip ? [1, 1, 1] : [0, 0, 0]);
    }
  };
  const T = 0.42;   // about a storey, in world z
  const huts = [[0, 0, 1.1, 0.55], [2.2, -1.1, 0.8, 0.42], [-1.6, 1.7, 0.9, 0.48]];
  for (const [dx, dy, rad, h] of huts) {
    const x = cx + dx * Math.cos(b) - dy * Math.sin(b), y = cy + dx * Math.sin(b) + dy * Math.cos(b);
    prism(x, y, rad, -0.05, h * T, 6, b, 3, 0.72);
  }
  // The mast and its dish, aimed at the summit.
  prism(cx - 1.0, cy - 0.4, 0.09, -0.05, 4.2 * T, 5, 0, 3, 0.6);
  const dx = Math.cos(b + Math.PI), dy = Math.sin(b + Math.PI);
  prism(cx - 1.0 + dx * 0.1, cy - 0.4 + dy * 0.1, 0.12, 3.7 * T, 3.7 * T + 0.1, 10, 0, 3, 2.6);
  // The cloak's emitters, round the edge.
  const N = 7;
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2 + 0.3, x = cx + Math.cos(a) * C.r, y = cy + Math.sin(a) * C.r;
    prism(x, y, 0.08, -0.05, 1.6 * T, 4, a, 4, 0.3, true);
  }
  return new Float32Array(out);
}

// Cards that face the eye, four corners each as two triangles: aPos.x is the card's index and the
// vertex shader places it. The glow, then the column, then the fountain, in one buffer.
function buildCards(list) {
  const out = [];
  for (const [part, N] of list) for (let i = 0; i < N; i++) {
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) out.push(i, u, v, 0, 0, 1, i * 0.37, 0, 0, part);
  }
  return new Float32Array(out);
}

const AT = [[0, 'aPos'], [1, 'aNormal'], [2, 'aMat']];

// The layer's two programs, polled and never waited on (core/program.js layerProgramAsync): poll `ready()`, then hand
// this to createVolcanoLayer. About 3.5 s of Direct3D compiling, and the mountains' meshes are built a few ms a frame
// after the street is up (windshield.js hillMesh), so they come in late whatever this does.
export function volcanoPrograms(gl) {
  const rock = layerProgramAsync(gl, VERT, FRAG, 'volcano', AT), flow = layerProgramAsync(gl, FLOW_VERT, FLOW_FRAG, 'lava flows', AT);
  return { ready: () => { const r = rock.ready(), f = flow.ready(); return r && f; }, get rock() { return rock.p; }, get flow() { return flow.p; } };
}

export function createVolcanoLayer(gl, { rock, flow }) {
  const locs = (prog) => { const U = (n) => gl.getUniformLocation(prog, n); return {
    vp: U('uViewProj'), wc: U('uWc'), top: U('uTop'), plume: U('uPlume'), cam: U('uCam'), time: U('uTime'), erupt: U('uErupt'),
    sun: U('uSun'), day: U('uDay'), night: U('uNight'), fogCol: U('uFogCol'), fog: U('uFog'), sky: U('uSky'), eye: U('uEye'),
    crater: U('uCrater'), lake: U('uLake'), murk: U('uMurk'), sunCol: U('uSunCol'),
    gzOn: U('uGzOn'), gzWc: U('uGzWc'), gzTex: U('uGZTex'), gzRect: U('uGZRect'), gzK: U('uGZK'),
  }; };
  const locOf = new Map([[rock, locs(rock)], [flow, locs(flow)]]);
  const elems = (idx) => { const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); return ib; };
  const mkVao = (data) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const F = 4 * STRIDE;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, F, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, F, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F, 24);
    gl.bindVertexArray(null);
    return vao;
  };
  // A mountain's two grids over the one set of vertices, uploaded the first time it's drawn.
  const hills = new Map();
  const hillOf = (m) => {
    let h = hills.get(m);
    if (!h) { const vao = mkVao(m.verts); h = { vao, near: elems(m.idx), n: m.idx.length, far: elems(m.far), nf: m.far.length }; hills.set(m, h); }
    return h;
  };
  let campFor = null, camp = null, rocks = null, cards = null, gzTag = null, gzTex = null;
  // v: { l, hills: [{ mesh: {verts, idx, far}, far: bool }], camp: Float32Array|null, top, lake, sunCol, wcx, wcy, sun: [x,y,z], day, night, sky, eye: [x,y,z], sinh, cosh, now }
  function draw(cam, v, cssH, opts = {}) {
    if (!v || !v.l) return 0;
    if (campFor !== v.l) { campFor = v.l; camp = v.camp ? { vao: mkVao(v.camp), n: v.camp.length / STRIDE } : null; rocks = null; }
    if (!rocks && v.rocks) rocks = { vao: mkVao(v.rocks), n: v.rocks.length / STRIDE };
    if (!cards) { const d = buildCards([[8, 1], [5, PUFFS], [7, BOMBS + BIG_BOMBS]]); cards = { vao: mkVao(d), n: d.length / STRIDE }; }
    const use = (prog) => {
      const loc = locOf.get(prog);
      gl.useProgram(prog); applyLinOut(gl, prog);
      gl.uniformMatrix4fv(loc.vp, false, mat4f(viewProjMatrix(cam, cssH)));
      gl.uniform2f(loc.wc, v.wcx, v.wcy);
      gl.uniform3f(loc.top, v.l.x, v.l.y, v.top);
      const pl = v.l.plume || {};
      gl.uniform4f(loc.plume, v.l.ux || 0, v.l.uy || 0, v.plumeH || 14, Math.min(9, (pl.width || 24) * 0.28));
      gl.uniform1f(loc.murk, v.murk || 0);
      gl.uniform1f(loc.lake, v.lake == null ? v.top : v.lake);
      const sc = v.sunCol || [1, 1, 1];
      gl.uniform3f(loc.sunCol, sc[0], sc[1], sc[2]);
      gl.uniform2f(loc.cam, cam.sinh || 0, cam.cosh || 1);
      gl.uniform1f(loc.time, v.now || 0);
      const e = v.erupt;
      gl.uniform4f(loc.erupt, e ? e.power : 0, e ? e.surge : -1, e ? e.size : 0, e ? e.lake : 0);
      gl.uniform3f(loc.sun, v.sun[0], v.sun[1], v.sun[2]);
      gl.uniform1f(loc.day, v.day); gl.uniform1f(loc.night, v.night);
      const f = opts.fog || {}, fc = f.col || [0.6, 0.62, 0.66];
      gl.uniform3f(loc.fogCol, fc[0], fc[1], fc[2]);
      gl.uniform3f(loc.fog, f.near == null ? 6 : f.near, f.far == null ? 400 : f.far, f.amt == null ? 1 : f.amt);
      const sk = v.sky || fc;
      gl.uniform3f(loc.sky, sk[0], sk[1], sk[2]);
      gl.uniform3f(loc.eye, v.eye[0], v.eye[1], v.eye[2]);
      gl.uniform1f(loc.crater, v.l.crater || 10);
      if (prog !== rock) return;
      const gz = opts.gz, gzT = gz && gz.height;
      gl.uniform1f(loc.gzOn, gzT ? 1 : 0);
      if (gzT && gzT !== gzTag) { gzTag = gzT; gzTex = uploadGroundHeight(gl, gzTex, gzT, 13); }
      bindGroundHeight(gl, loc, 13, gzTex, gzT, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
      gl.uniform2f(loc.gzWc, 0, 0);   // the camp's positions are already world tiles
    };

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND); gl.depthMask(true);
    let tris = 0;
    for (const prog of [flow, rock]) {
      const list = v.hills.filter((q) => !!q.flow === (prog === flow));
      if (!list.length && prog === flow) continue;
      use(prog);   // the rock last: the camp and the cards after it are its program's
      for (const q of list) {
        const h = hillOf(q.mesh), n = q.far ? h.nf : h.n;
        gl.bindVertexArray(h.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.far ? h.far : h.near);
        gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, 0); tris += n / 3;
      }
    }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (camp) { gl.bindVertexArray(camp.vao); gl.drawArrays(gl.TRIANGLES, 0, camp.n); }
    if (rocks) { gl.bindVertexArray(rocks.vao); gl.drawArrays(gl.TRIANGLES, 0, rocks.n); }
    gl.bindVertexArray(cards.vao); gl.drawArrays(gl.TRIANGLES, 0, cards.n);
    gl.depthMask(true);
    gl.bindVertexArray(null);
    return tris + (camp ? camp.n / 3 : 0);
  }
  return { draw };
}
// late: compiled after the street's, and the loading screen never waits for them (volcanoPrograms)
declareProgram(VERT, FRAG, AT, { late: true });
declareProgram(FLOW_VERT, FLOW_FRAG, AT, { late: true });
