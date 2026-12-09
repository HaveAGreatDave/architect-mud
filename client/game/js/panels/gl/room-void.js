// A room with no shell (`flags.room.void`, docs/proposals/the-inbetween.md, phase 1). room-mesh.js builds no walls, floor
// or ceiling for it and records `voidRoom` on the mesh: the floor's height, the room's middle, which way is north and
// each piece's spot and reach. This layer draws what's there instead:
//
//   the field   every pixel the room leaves empty, drawn first and writing no depth. 'white' is white on white with
//               no edge: a slow drift of warm and cool whites round the view, a little brighter at eye height, so
//               the eye always has something to rest on and never finds where it ends. North, the white thins to a
//               pale blue with a faint grid through it, like lines through paper (the Lattice is that way).
//               'black' is the same with the light taken out, for the Broadcast.
//   the floor   only where something stands. A disc of faintly ruled surface under you that forms as you step and
//               fades about a metre behind you, each step leaving a disc that goes in a second and a half. Each
//               piece has a disc of its own that stays. A soft shadow at the middle of each, and on a footfall one
//               thin ring that runs out like a drop on still water (not on a phone).
//
// It decides nothing and reads nothing off the server: where you are is the camera.

import { layerProgram } from './programs.js';
import { invert, multiply } from './core/mat4.js';
import { ARRIVAL_PACE, ARRIVAL_WHITE_S } from '../cine-cam.js';
import { sparkPass, sparkSplash, sparkShimmer, earOf, toneNote } from '../../../../shared/spark-sfx.js';

const DISCS = 24, RINGS = 8, TRAIL = 14;
const STEP = 0.7;            // metres walked between footfalls
const TRAIL_S = 1.5;         // how long a footfall's disc takes to go
const RING_S = 1.3, RING_V = 1.1;
// THE LIGHT IN THE AIR (GLASS's lit fog, gl/fog-vol.js, cut down for a place with nothing in it): up to LIGHTS points of
// light, each glowing in a thin, even haze. With no walls to stop a ray, the haze one light scatters toward you along a
// ray has a closed form, so there's nothing to march: for a light h metres off the ray and s0 along it, the integral
// of 1/r² from the eye to tMax is (atan((tMax - s0) / h) + atan(s0 / h)) / h. The field adds it behind everything; the
// air pass (`air`) adds a little of it again over the frame, so a glow hangs in front of what stands by it. The colour
// goes past 1, so in GLASS's float frame it blooms.
const LIGHTS = 6;
const SEA_DEPTH = 220;   // metres under the floor to the arrival's sea of cloud
const AIR_GLSL = `
vec3 airLight(vec3 eye, vec3 d, float tMax) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < ${LIGHTS}; i++) {
    if (i >= uLightN) break;
    vec3 L = uLight[i].xyz - eye;
    float s0 = dot(L, d), h = max(0.08, length(L - d * s0));
    acc += uLightC[i] * uLight[i].w * (atan((tMax - s0) / h) + atan(s0 / h)) / h;
  }
  return acc * 0.06;
}`;
const AIR_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 o;
uniform mat4 uInvVP;
uniform vec3 uEye;
uniform float uAir;
uniform vec4 uLight[${LIGHTS}];
uniform vec3 uLightC[${LIGHTS}];
uniform int uLightN;
${AIR_GLSL}
void main() {
  vec4 a = uInvVP * vec4(vNdc, -1.0, 1.0), b = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  vec3 c = airLight(uEye, d, 1e4) * uAir;
  float m = max(c.r, max(c.g, c.b));
  if (m < 0.004) discard;
  o = vec4(c, 1.0);
}`;
// THE PRINTS' SPARKS (GLASS's spectacle, gl/spectacle.js, in this place's terms): somebody printed into being (the
// attendant as you arrive, you at the podium) gets a column of sparks for the length of it. Stateless as the
// spectacle's are: one template of PRINT_N particles goes up once, each with four randoms, and the vertex shader works
// out where each is at the print's age, so any frame at any time is the same frame. Four kinds share the template:
//   0  sparks circling the body at the height being printed, the scan's own glitter
//   1  a ring of light at that height, the print's edge
//   2  sparks thrown off the ring, falling away
//   3  once it's done, motes drifting up off the figure and going out
const PRINT_N = 720;
const PRINT_VS = `#version 300 es
in vec4 aR;
in float aK;
uniform mat4 uVP;
uniform vec3 uC;
uniform float uH, uE, uD, uPx, uR;
out float vA;
out float vK;
const float TAU = 6.2831853;
void main() {
  float k = (uE / uD);
  float prog = clamp(k, 0.0, 1.0), scan = uH * prog;
  vec3 p; float a = 0.0, sz = 1.0;
  vK = aK;
  if (aK < 0.5) {
    float ang = aR.x * TAU + uE * (2.2 + aR.y * 2.5) * (aR.w > 0.5 ? 1.0 : -1.0);
    float r = uR * (0.75 + 0.45 * aR.z);
    p = uC + vec3(cos(ang) * r, scan + (aR.y - 0.5) * 0.22, sin(ang) * r);
    a = (k < 1.0 ? 1.0 : 0.0) * smoothstep(0.0, 0.04, k) * (0.5 + 0.5 * sin(uE * 23.0 + aR.w * 80.0));
  } else if (aK < 1.5) {
    float ang = aR.x * TAU + uE * 0.6;
    // once the print's done the ring fizzles over FIZ seconds: each point goes out at its own moment (aR.y),
    // crackling as it goes and drifting a little up and out, so the ring breaks up rather than vanishing in a frame
    const float FIZ = 0.7;
    float post = max(0.0, uE - uD), die = FIZ * (0.25 + 0.75 * aR.y);
    float live = 1.0 - smoothstep(die * 0.6, die, post);
    float crackle = post > 0.0 ? step(0.35, fract(sin(floor(uE * 30.0) + aR.w * 91.0) * 43758.5)) : 1.0;
    float rr = uR * (1.1 + post * (0.25 + 0.3 * aR.z));
    p = uC + vec3(cos(ang) * rr, scan + post * (0.15 + 0.35 * aR.w), sin(ang) * rr);
    a = 0.85 * live * crackle * smoothstep(0.0, 0.04, k); sz = 0.7 * (1.0 - 0.5 * post / FIZ);
  } else if (aK < 2.5) {
    float born = aR.x * uD, age = uE - born;
    if (age < 0.0 || age > 0.9 || born > uD) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
    float ang = aR.y * TAU, sp = 0.6 + aR.z * 1.4;
    vec3 v = vec3(cos(ang) * sp, 0.4 + aR.w * 0.9, sin(ang) * sp);
    p = uC + vec3(cos(ang) * uR * 1.1, uH * aR.x, sin(ang) * uR * 1.1) + v * age + vec3(0.0, -2.4, 0.0) * age * age;
    a = 1.0 - age / 0.9; sz = 0.6;
  } else {
    float age = uE - uD - aR.x * 0.8;
    if (age < 0.0 || age > 2.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
    float ang = aR.y * TAU + age * 0.7;
    p = uC + vec3(cos(ang) * uR * aR.z, uH * aR.w * 0.95 + age * (0.25 + 0.35 * aR.z), sin(ang) * uR * aR.z);
    a = (1.0 - age / 2.4) * smoothstep(0.0, 0.2, age) * 0.7; sz = 0.55;
  }
  vA = a;
  gl_Position = uVP * vec4(p, 1.0);
  gl_PointSize = clamp(uPx * 0.055 * sz / max(gl_Position.w, 0.1), 3.0, 26.0);
}`;
const PRINT_FS = `#version 300 es
precision highp float;
in float vA;
in float vK;
out vec4 o;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0, a = (1.0 - smoothstep(0.3, 1.0, d)) * vA;
  if (a < 0.01) discard;
  // cyan round a white-hot core, the core past 1 so it blooms in a float frame
  // (a white void swallows white: the core is small and the rest a strong cyan, so a spark reads against it)
  vec3 c = mix(vec3(1.5, 1.8, 1.9), vec3(0.0, 0.55, 1.0) * 1.15, smoothstep(0.0, 0.28, d));
  o = vec4(c, a);
}`;

const FIELD_VS = `#version 300 es
out vec2 vNdc;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0; vNdc = p; gl_Position = vec4(p, 0.9999, 1.0); }`;

const FIELD_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 o;
uniform mat4 uInvVP;
uniform vec3 uEye;
uniform vec2 uNorth;
uniform float uAbyss;
uniform float uT, uDark, uBlue, uRush, uFlash, uSea, uFloorY, uAir, uWire, uLaser, uFogK, uSpark;
uniform int uBeamN;
uniform vec3 uAcc;
uniform vec4 uLight[${LIGHTS}];
uniform vec3 uLightC[${LIGHTS}];
uniform int uLightN;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
${AIR_GLSL}
void main() {
  vec4 a = uInvVP * vec4(vNdc, -1.0, 1.0), b = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(b.xyz / b.w - a.xyz / a.w);
  // the drift: two slow layers of noise on the direction, warm one way and cool the other
  float t = uT * 0.02;
  float n = noise(d * 2.2 + vec3(t, -t * 0.7, t * 0.4)) * 0.65 + noise(d * 5.0 - vec3(t * 1.3, t, 0.0)) * 0.35;
  vec3 warm = vec3(1.0, 0.985, 0.955), cool = vec3(0.94, 0.965, 1.0);
  vec3 c = mix(cool, warm, smoothstep(0.25, 0.75, n));
  // a soft band of extra light at eye height, and the white a touch greyer straight up and straight down
  c *= 0.93 + 0.07 * exp(-d.y * d.y * 9.0);
  // north: the white thins to blue, and the Lattice's grid shows through it, finer the further you look
  float nk = smoothstep(0.35, 0.95, dot(normalize(vec2(d.x, d.z)), uNorth)) * (1.0 - abs(d.y));
  vec2 g = vec2(atan(d.x, d.z) * 9.0, d.y * 18.0);
  vec2 gf = abs(fract(g) - 0.5);
  float grid = smoothstep(0.47, 0.5, max(gf.x, gf.y));
  // 'lattice' (uBlue): the blue all round and the grid in every direction, brighter
  float bk = max(nk, uBlue);
  c = mix(c, vec3(0.80, 0.88, 1.0), bk * (0.45 + 0.25 * uBlue));
  c = mix(c, vec3(0.55, 0.72, 1.0), bk * grid * (0.35 + 0.4 * uBlue));
  // 'black': the same drift and grid with the light taken out
  c = mix(c, c * 0.025, uDark);
  // 'wire' (uWire, the Broadcast): near black, the grid drawn in every direction as lines of light on it
  c = mix(c, vec3(0.0), uWire);
  c += vec3(0.16, 0.42, 0.85) * grid * uWire * (1.0 - uLaser) * (0.55 + 0.45 * (1.0 - abs(d.y)));   // (the beams replace it)
  // 'collapse' (uRush): everything drawn toward one point north, streaking in toward it
  float ahead = max(0.0, dot(normalize(vec2(d.x, d.z)), uNorth)) * (1.0 - abs(d.y));
  float streak = noise(vec3(atan(d.x, d.z) * 40.0, d.y * 40.0, uT * 3.0 - ahead * 6.0));
  c = mix(c, vec3(1.0), uRush * pow(ahead, 6.0));
  c += uRush * smoothstep(0.7, 1.0, streak) * ahead * 0.5;
  // 'collapse' (uAbyss): the Broadcast's dark, but it falls away under you. A deep green glow far below, where the pipe
  // goes; specks of the vat's light drifting down past you into it; and slow veils of green in the dark overhead
  if (uAbyss > 0.0) {
    float down = max(0.0, -d.y);
    c += vec3(0.04, 0.32, 0.15) * pow(down, 3.0) * 0.4 * uAbyss * (0.75 + 0.25 * noise(vec3(d.xz * 3.0, uT * 0.1)));
    vec2 sp = vec2(atan(d.x, d.z) * 26.0, asin(clamp(d.y, -1.0, 1.0)) * 26.0 + uT * 0.7);
    vec2 ci = floor(sp), cf = fract(sp) - 0.5;
    vec2 jit = vec2(hash(vec3(ci, 3.0)), hash(vec3(ci, 5.0))) - 0.5;
    float mote = step(0.94, hash(vec3(ci, 11.0))) * smoothstep(0.09, 0.0, length(vec2((cf.x - jit.x * 0.6), (cf.y - jit.y * 0.6) * 0.3)));
    c += vec3(0.25, 0.95, 0.5) * mote * 0.45 * uAbyss * (0.6 + 0.4 * sin(uT * 1.5 + hash(vec3(ci, 9.0)) * 30.0));
    float veil = noise(vec3(atan(d.x, d.z) * 2.0, d.y * 3.0 - uT * 0.05, uT * 0.02));
    c += vec3(0.015, 0.1, 0.07) * smoothstep(0.55, 0.9, veil) * smoothstep(-0.1, 0.6, d.y) * uAbyss;
  }
  // the sea of cloud far under you (uSea, the arrival's first seconds): a plane of slow cumulus SEA_DEPTH below the
  // floor, lit from above with blue in its valleys, and in the deepest valleys a few warm lights, a city a long way down.
  // It goes to the white with distance, so it has no edge.
  if (uSea > 0.001 && d.y < -0.01) {
    float dist = (uEye.y - (uFloorY - ${SEA_DEPTH.toFixed(1)})) / -d.y;
    vec3 p = uEye + d * dist;
    vec2 q = p.xz * 0.012 + vec2(uT * 0.004, uT * 0.0025);
    float f = noise(vec3(q, 0.0)) * 0.5 + noise(vec3(q * 2.1, 1.7)) * 0.27 + noise(vec3(q * 4.3, 3.1)) * 0.15 + noise(vec3(q * 9.0, 5.3)) * 0.08;
    float top = smoothstep(0.38, 0.72, f);
    vec3 sea = mix(vec3(0.66, 0.74, 0.86), vec3(1.04, 1.02, 0.99), top);
    // the city in the gaps: points of sodium light, only where the cloud is thinnest
    vec2 cell = floor(p.xz * 0.35);
    float lit = step(0.965, hash(vec3(cell, 7.0))) * (1.0 - smoothstep(0.2, 0.36, f));
    vec2 fc = fract(p.xz * 0.35) - 0.5;
    sea += vec3(1.6, 0.9, 0.45) * lit * (1.0 - smoothstep(0.0, 0.3, length(fc))) * (0.6 + 0.4 * sin(uT * 2.0 + hash(vec3(cell, 3.0)) * 40.0));
    float far = exp(-dist / 900.0) * smoothstep(-0.01, -0.12, d.y);
    c = mix(c, sea, uSea * far);
  }
  // shafts of light from overhead: soft bands that turn slowly round you, the white between them a little shaded, so
  // the air has a grain of direction to it
  float sh = noise(vec3(atan(d.x, d.z) * 5.0, d.y * 0.6 + uT * 0.015, uT * 0.03));
  c *= 1.0 - uAir * 0.07 * (1.0 - smoothstep(0.35, 0.7, sh)) * smoothstep(-0.3, 0.5, d.y);
  // the light in the air: each light's glow along this ray (the in-scatter of a point in thin, even haze, in closed form)
  c += airLight(uEye, d, 1e4) * uAir;
  // LASER LATTICE IN FOG (uLaser, the dark kinds): beams every BEAM metres on all three axes, floor aligned, out in
  // the dark past the rooms. Every beam lies in a lattice plane, so the ray is walked plane crossing by plane crossing
  // (the first uBeamN of each of the three families): where it crosses, the distance in that plane to the nearest beam
  // of each of the two families in it is the glow, no sampling, so a beam never sparkles. Each is dimmed by the fog in
  // front of it and the haze round it swells with slow noise, so near beams are sharp and far ones a tint in the air.
  // It's behind everything (the field draws only empty pixels), so it never covers the room's own lines.
  if (uLaser > 0.0 && uBeamN > 0) {
    const float BEAM = 7.0;
    // (offset half a cell in x and z, so no upright beam runs down the middle of a room centred on the origin)
    vec3 o3 = (uEye - vec3(BEAM * 0.5, uFloorY, BEAM * 0.5)) / BEAM;
    float glow = 0.0;
    for (int ax = 0; ax < 3; ax++) {
      float dv = ax == 0 ? d.x : ax == 1 ? d.y : d.z, ov = ax == 0 ? o3.x : ax == 1 ? o3.y : o3.z;
      if (abs(dv) < 1e-4) continue;
      float st = sign(dv), k0 = st > 0.0 ? floor(ov) + 1.0 : ceil(ov) - 1.0;
      for (int i = 0; i < 24; i++) {
        if (i >= uBeamN) break;
        float t = (k0 + st * float(i) - ov) / dv * BEAM;          // metres along the ray to this plane
        vec3 q = (o3 * BEAM + d * t) / BEAM;
        vec2 uv = ax == 0 ? q.yz : ax == 1 ? q.xz : q.xy;
        vec2 m = abs(fract(uv + 0.5) - 0.5) * BEAM;                // metres to the nearest beam of each family in the plane
        float r = min(m.x, m.y);
        float w = 0.012 + t * 0.0008;                              // wider far off, so a far beam stays a pixel or two
        float fog = exp(-t * uFogK);
        if (fog < 0.01) break;
        vec3 p = uEye + d * t;
        float dens = 0.35 + 1.3 * noise(p * 0.18 + vec3(uT * 0.09, uT * 0.03, -uT * 0.07));
        // (a grazing crossing smears the beam along the plane; the slant keeps that from flaring)
        float slant = abs(dv);
        // the shimmer, as on the room's lines: dust sparkling along the beam, and each beam's own flutter (keyed on
        // which beam it is, so neighbours don't pulse together)
        vec2 bid = floor(uv + 0.5);
        float flut = 0.9 + 0.1 * sin(uT * 15.0 + hash(vec3(bid, float(ax) + k0 + st * float(i))) * 60.0);
        float spark = smoothstep(0.6, 0.95, noise(p * 3.0 + vec3(uT * 4.7, -uT * 3.9, uT * 4.3))) * 0.6 * uSpark;
        glow += (exp(-r * r / (w * w)) * 1.4 * fog * (flut + spark) + exp(-r * r * 2.5) * 0.07 * (1.0 - 0.85 * max(uWire, uDark * 0.85)) * dens) * fog * slant;   // (the core fogs twice: far beams go to haze)
      }
    }
    vec3 haze = uAcc * 0.035 * (1.0 - 0.85 * max(uWire, uDark * 0.85)) * (0.5 + 0.5 * noise(d * 3.0 + uT * 0.05));
    c += uLaser * (uAcc * glow + haze);
  }
  // the arrival's flash (uFlash 1 to 0): the cold open's white, overexposed, settling into the room's own
  c = mix(c, vec3(1.0), uFlash);
  o = vec4(c, 1.0);
}`;

const FLOOR_VS = `#version 300 es
in vec2 aP;
uniform mat4 uVP;
uniform vec3 uC;
uniform float uY, uR;
out vec2 vW;
void main() { vW = uC.xz + aP * uR; gl_Position = uVP * vec4(vW.x, uY, vW.y, 1.0); }`;

const FLOOR_FS = `#version 300 es
precision highp float;
in vec2 vW;
out vec4 o;
uniform vec4 uDisc[${DISCS}];
uniform int uDiscN;
uniform vec4 uRing[${RINGS}];
uniform int uRingN;
uniform float uDark, uFade, uGlow, uWire;
void main() {
  float a = 0.0, sh = 0.0;
  for (int i = 0; i < ${DISCS}; i++) {
    if (i >= uDiscN) break;
    vec4 D = uDisc[i];
    float r = length(vW - D.xy);
    a = max(a, D.w * (1.0 - smoothstep(D.z * 0.55, D.z, r)));
    sh = max(sh, D.w * (1.0 - smoothstep(0.0, D.z * 0.42, r)));
  }
  float ring = 0.0;
  for (int i = 0; i < ${RINGS}; i++) {
    if (i >= uRingN) break;
    vec4 R = uRing[i];
    ring = max(ring, R.w * (1.0 - smoothstep(0.0, 0.018, abs(length(vW - R.xy) - R.z))));
  }
  if (a < 0.004 && ring < 0.004) discard;
  // the print's scan slice (uGlow): each piece's disc as a plane of light at the height being printed
  if (uGlow > 0.0) { o = vec4(vec3(0.72, 0.94, 1.0) * 1.4, uGlow * min(1.0, a * 0.35 + sh * 0.25)); return; }
  // the surface: a pale grey, ruled faintly every half metre, the rules finer than a hair at the edge of the disc
  vec2 f = abs(fract(vW * 2.0) - 0.5);
  float rule = 1.0 - smoothstep(0.0, 0.025, min(f.x, f.y));
  vec3 c = vec3(0.86, 0.875, 0.89) - rule * 0.05 - sh * 0.24;
  vec3 rc = vec3(0.70, 0.74, 0.80);
  float alpha = max(a * 0.85, ring * 0.7);
  c = mix(c, rc, ring / max(alpha, 0.001) * 0.7);
  c = mix(c, c * 0.06, uDark);
  // 'wire': the floor's rules lit on the black, as the field's grid is
  c = mix(c, c * 0.35, uWire) + vec3(0.16, 0.42, 0.85) * rule * uWire * 0.9;
  o = vec4(c, alpha * uFade);
}`;

// THE ROOM'S WIREFRAME: what the arrival builds, and what stays once it's over. Each room's floor grid, its edges, its
// walls and a grid on its ceiling (wireLines), each line drawn as a ribbon a few pixels wide that faces the camera (a
// GL line is one pixel, too thin to read): both ends are projected, and the ribbon is pushed out either side across
// the line on the screen, so it holds its width at any distance. A line is there only where the arrival's strikes have
// reached it (uHit: where each landed and when): each strike's reach grows out from where it hit, the lines it reaches
// splash white-hot cyan and settle to a vivid cyan. Past the strikes, uAll brings in the rest (the other rooms of the place).
const HITS = 150;
// the X-90's strikes bending the wireframe (WIRE_VS warpOf): fed by setVoidWarp from the view, which knows where the
// beam lands; each strike lives WARP_S after its last feed
const WARPS = 4, WARP_S = 2.2;
const warps = [];
export function setVoidWarp(p, k = 1) {
  if (!p) return;
  const now = performance.now() / 1000;
  // (one strike per spot: a beam held on a wall refreshes its strength, and a new ring starts every 0.6 s)
  const w = warps.find((x) => Math.hypot(x.p[0] - p[0], x.p[1] - p[1], x.p[2] - p[2]) < 0.35 && now - x.t0 < 0.6);
  if (w) { w.k = Math.max(w.k, k); w.seen = now; w.p = p.slice(); return; }
  warps.push({ p: p.slice(), t0: now, seen: now, k });
  if (warps.length > WARPS) warps.shift();
}
const warpU = new Float32Array(WARPS * 4), warpK = new Float32Array(WARPS);
function warpUniforms() {
  const now = performance.now() / 1000;
  for (let i = warps.length - 1; i >= 0; i--) if (now - warps[i].seen > WARP_S) warps.splice(i, 1);
  warps.forEach((w, i) => { warpU.set([w.p[0], w.p[1], w.p[2], now - w.t0], i * 4); warpK[i] = w.k * (1 - Math.max(0, Math.min(1, (now - w.seen - 0.4) / (WARP_S - 0.4)))); });
  return { n: warps.length, t: now };
}
const WIRE_VS = `#version 300 es
in vec3 aA;
in vec3 aB;
in vec2 aS;   // x: which side of the line, -1 or 1; y: which end, 0 or 1
uniform mat4 uVP;
uniform vec2 uRes;
uniform float uW, uWm, uHalo;
// THE X-90'S RIPPLE (setVoidWarp): up to WARPS strikes, xyz where it landed, w seconds since; uWarpK each one's strength.
// Rings run out from the strike through the lines, pushing them off the wall and sideways as they pass, and the lines
// near it judder, so the room bends and shifts like a struck sheet and settles
uniform vec4 uWarp[${WARPS}];
uniform float uWarpK[${WARPS}];
uniform int uWarpN;
uniform float uWarpT;
out vec3 vW;
out float vSide;
out float vWarp;
vec3 warpOf(vec3 p, out float glow) {
  vec3 off = vec3(0.0); glow = 0.0;
  for (int i = 0; i < ${WARPS}; i++) {
    if (i >= uWarpN) break;
    vec3 c = uWarp[i].xyz; float age = uWarp[i].w, k = uWarpK[i];
    vec3 r = p - c; float d = length(r);
    vec3 dir = d > 1e-4 ? r / d : vec3(0.0, 1.0, 0.0);
    float env = k * exp(-d * 0.35);
    // the travelling rings, 2.6 m a second, and a standing wobble round the strike
    float front = age * 2.6;
    float ring = exp(-pow((d - front) / 0.55, 2.0)) * exp(-age * 0.8) + 0.6 * exp(-pow((d - front * 0.6) / 0.4, 2.0)) * exp(-age * 1.1);
    float wob = sin(d * 5.0 - uWarpT * 11.0) * exp(-d * 0.9);
    float a = env * (0.32 * ring + 0.1 * wob);
    off += dir * a + vec3(0.0, 1.0, 0.0) * env * 0.12 * ring * sin(d * 3.0 - uWarpT * 7.0);
    // the shift: a sideways judder in steps, the picture slipping
    float st = floor(uWarpT * 18.0 + float(i) * 3.0);
    off += vec3(fract(sin(st * 12.9898) * 43758.55) - 0.5, 0.0, fract(sin(st * 78.233) * 43758.55) - 0.5) * env * 0.09 * exp(-d * 0.5);
    glow = max(glow, min(1.0, env * (ring * 1.4 + 0.25)));
  }
  return off;
}
void main() {
  float ga, gb;
  vec3 A = aA + warpOf(aA, ga), B = aB + warpOf(aB, gb);
  vWarp = aS.y > 0.5 ? gb : ga;
  vec4 pa = uVP * vec4(A, 1.0), pb = uVP * vec4(B, 1.0);
  const float NW = 0.02;
  if (pa.w < NW && pb.w < NW) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vW = aA; vSide = 0.0; vWarp = 0.0; return; }
  // an end behind the eye brought forward along the line to just in front of it
  if (pa.w < NW) pa = mix(pa, pb, (NW - pa.w) / (pb.w - pa.w));
  if (pb.w < NW) pb = mix(pb, pa, (NW - pb.w) / (pa.w - pb.w));
  vec2 d = (pb.xy / pb.w - pa.xy / pa.w) * uRes;
  float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  vec4 p = aS.y > 0.5 ? pb : pa;
  // its width: uWm metres where that's wider than uW pixels (pixels a metre here, off the line's own length on screen)
  float pxm = l / max(length(B - A), 1e-4), wpx = clamp(uWm * pxm, uW, uW * 2.0) * uHalo;   // (no fatter than twice that up close; uHalo widens it for the laser's glow)
  p.xy += vec2(-d.y, d.x) * aS.x * (wpx / uRes) * p.w;
  vW = mix(aA, aB, aS.y); vSide = aS.x;
  gl_Position = p;
}`;
const WIRE_FS = `#version 300 es
precision highp float;
in vec3 vW;
in float vSide;
in float vWarp;
out vec4 o;
uniform vec4 uHit[${HITS}];
uniform int uHitN;
uniform float uT, uAll, uA, uDark, uMir, uFloorY, uHalo, uLaser, uFogK, uSpark, uDim;
uniform vec3 uAcc, uEye;
float lhash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float lnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lhash(i), lhash(i + vec3(1, 0, 0)), f.x), mix(lhash(i + vec3(0, 1, 0)), lhash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(lhash(i + vec3(0, 0, 1)), lhash(i + vec3(1, 0, 1)), f.x), mix(lhash(i + vec3(0, 1, 1)), lhash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  float rev = uAll, cy = 0.0, rip = 0.0, ripH = 0.0;
  for (int i = 0; i < ${HITS}; i++) {
    if (i >= uHitN) break;
    vec4 h = uHit[i];
    float age = uT - h.w;
    if (age < 0.0) continue;
    float d = length(vW - h.xyz), R = min(2.9, 0.22 + age * 2.4);
    float inR = 1.0 - smoothstep(R - 0.3, R, d);
    rev = max(rev, inR);
    // the splash: bright at the strike and along the front of its reach, fading as it goes
    cy = max(cy, inR * exp(-age * 0.9) * (0.4 + 0.6 * exp(-pow((R - d) / 0.45, 2.0))));
    // the ripple: a thin band of shifting colour out in front of the reach, the thing that turns the lines blue as
    // it passes, with a fainter echo behind it, both fading as the strike ages
    float rf = exp(-pow((d - R) / 0.12, 2.0)) + 0.45 * exp(-pow((d - R + 0.38) / 0.1, 2.0));
    float rk = rf * exp(-age * 0.7);
    if (rk > rip) { rip = rk; ripH = d * 1.7 - age * 1.3 + h.x * 0.37; }
  }
  rev = max(rev, min(1.0, rip));
  rev = max(rev, vWarp);
  if (rev < 0.01) discard;
  // (for now the lines take the player's theme accent, --accent: uAcc)
  vec3 rest = mix(uAcc * 0.9, mix(uAcc, vec3(1.0), 0.2), uDark);
  // (the splash is the accent at full strength, a hot white edge on its front, settling to the lines' rest)
  vec3 c = mix(rest, min(uAcc * 1.25, vec3(1.0)), min(1.0, cy * 1.8));
  // (the ripple's colour: a pearly run from violet through teal round the accent, so it reads as a shimmer, not a rainbow)
  vec3 iri = 0.5 + 0.5 * cos(6.2832 * (ripH + vec3(0.0, 0.33, 0.67)));
  c = mix(c, mix(uAcc, iri, 0.65) * 1.25, min(1.0, rip) * 0.85);
  cy = max(cy, rip * 0.6);
  // the X-90's ripple running through: the same pearly shimmer, brighter
  if (vWarp > 0.01) { vec3 wi = 0.5 + 0.5 * cos(6.2832 * (length(vW) * 0.9 - uT * 1.7 + vec3(0.0, 0.33, 0.67))); c = mix(c, mix(uAcc, wi, 0.6) * 1.6, min(1.0, vWarp)); cy = max(cy, vWarp * 0.8); }
  float edge = 1.0 - smoothstep(0.5, 1.0, abs(vSide));
  // LASER IN FOG (uLaser, the dark kinds): the ribbon is uHalo times wider; a thin core past white for the bloom to
  // catch, and a faint Gaussian skirt round it for the haze it lights. Far lines sink into the fog, and slow noise in
  // world space thickens and thins the haze along them, as fog rolls through a beam.
  if (uLaser > 0.0) {
    float x = abs(vSide) * uHalo;                     // in the old ribbon's half-widths
    float core = 1.0 - smoothstep(0.35, 0.8, x);
    float halo = exp(-x * x * 0.55) * 0.32;
    // the Lattice ('dim' on its kind): its lines' haze summed into a grey wash over the whole room; most of it goes
    // and the lines dim, so the room reads dark and the sign's light carries (David 2026-12-03: "noticeably darker")
    halo *= 1.0 - 0.88 * uDim;
    float dist = length(vW - uEye);
    float fog = exp(-dist * uFogK);
    float roll = lnoise(vW * 0.35 + vec3(uT * 0.11, uT * 0.04, -uT * 0.08)) * 0.65
               + lnoise(vW * 0.9 - vec3(uT * 0.07, 0.0, uT * 0.13)) * 0.35;
    float dens = 0.45 + 1.1 * roll;
    // the shimmer: fine fast noise along the line (dust crossing the beam) and a slow few-Hz flutter that differs
    // from place to place, so no two beams pulse together. uSpark is 0 on a phone
    float spark = smoothstep(0.62, 0.95, lnoise(vW * 7.0 + vec3(uT * 5.3, -uT * 4.1, uT * 3.7))) * 0.45 * uSpark;
    float flut = 0.92 + 0.08 * sin(uT * 17.0 + lnoise(vW * 0.4) * 40.0);
    core *= flut + spark;
    vec3 lc = c * mix(1.0, 3.2 * (0.55 + 0.45 * fog), uLaser);
    c = mix(c, lc * core + c * halo * dens * 1.6, uLaser);
    edge = mix(edge, core * (0.35 + 0.65 * fog) + halo * dens * (0.25 + 0.75 * fog), uLaser);
  }
  // drawn again upside down under the floor (uMir, the reflection), fading the higher the line stands over it
  float mir = uMir > 0.0 ? uMir * exp(-max(0.0, vW.y - uFloorY) * 0.55) : 1.0;
  o = vec4(c * (1.0 - 0.5 * uDim), rev * edge * min(1.0, uA + cy * 1.2) * mir);
}`;
// THE STRIKES' PARTICLES: each strike is a spark streaming in from far off in the white with a short trail behind it,
// twinkling, and on landing a burst of sparks thrown off the surface it hit. One vertex each: where it starts (aP0; a
// burst spark's velocity), where it lands (aP1), and aT: when it lands, how long it flies, how far behind the head of
// its trail it is, and a random; aK is which (0 the stream, 1 the burst).
const SPARK_VS = `#version 300 es
in vec3 aP0;
in vec3 aP1;
in vec4 aT;
in float aK;
uniform mat4 uVP;
uniform float uT, uPx;
out float vA;
out float vC;
void main() {
  float th = aT.x, fl = aT.y, lag = aT.z, rnd = aT.w;
  vec3 p; float a, sz;
  vC = aK;
  if (aK < 0.5) {
    float s = (uT - lag - (th - fl)) / fl;
    if (s < 0.0 || s > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; gl_PointSize = 0.0; return; }
    float e = s * s * 0.45 + s * 0.55;   // quickening as it comes in
    p = mix(aP0, aP1, e) + sin(vec3(rnd * 40.0, rnd * 17.0, rnd * 29.0) + uT * 6.0) * 0.05 * (1.0 - s);
    a = (1.0 - lag * 8.0) * smoothstep(0.0, 0.12, s); sz = 1.0 - lag * 6.0;
  } else {
    float age = uT - th;
    // the splash: thrown wide in the accent, big at the strike and shrinking as it falls away
    if (age < 0.0 || age > 1.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; gl_PointSize = 0.0; return; }
    p = aP1 + aP0 * (1.0 - exp(-age * 3.0)) / 3.0 + vec3(0.0, -0.5, 0.0) * age * age;
    a = 1.0 - age / 1.3; sz = 1.3 - age * 0.7; vC = 1.0 + age / 1.3;
  }
  vA = a * (0.55 + 0.45 * sin(uT * 31.0 + rnd * 91.0));
  gl_Position = uVP * vec4(p, 1.0);
  gl_PointSize = clamp(uPx * 0.032 * sz / max(gl_Position.w, 0.1), 1.5, 20.0);
}`;
const SPARK_FS = `#version 300 es
precision highp float;
in float vA;
in float vC;
out vec4 o;
uniform vec3 uAcc;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0, a = (1.0 - smoothstep(0.35, 1.0, d)) * vA;
  if (a < 0.01) discard;
  // a stream spark: cyan with a white-hot core. A burst spark (vC 1 to 2 over its life) starts a deep blue, so it
  // reads on the white void, and fades into the white as it goes
  vec3 c = vC < 0.5 ? mix(vec3(0.95, 1.0, 1.0), uAcc, smoothstep(0.0, 0.45, d))
                    : mix(mix(uAcc * 1.2, vec3(1.0), 0.35 * (1.0 - smoothstep(0.0, 0.4, d))), uAcc, smoothstep(0.0, 0.5, vC - 1.0));
  o = vec4(c, a);
}`;
// THE THEME'S ACCENT (--accent on the page), read at most once a second, as 0..1 RGB; cyan where there's no page
const VOID_CYAN = [0.1, 0.72, 1.0];
let accAt = -1e9, accV = VOID_CYAN.slice();
// (pinned to the void's own cyan on 2026-11-30: David wants the build in its original colour, not the theme's. Delete
// the return to follow --accent again)
function accentRgb() {
  return VOID_CYAN;
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - accAt < 1000 || typeof document === 'undefined' || typeof getComputedStyle !== 'function') return accV;
  accAt = now;
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (m) { let h = m[1]; if (h.length === 3) h = h.replace(/./g, '$&$&'); accV = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255); }
  else if ((m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(raw))) accV = [m[1], m[2], m[3]].map(v => +v / 255);
  return accV;
}
const WIRE_STEP = 1.0, WIRE_POST = 2.0, WIRE_STRUT = 1.5;
// a way through: its half-width and height (metres); a gap's fourth number, 0 to 1, is how far open it is (a shut door
// opening, room-interiors.js doorOpen), and the hole and its frame grow with it
const DOOR_HW = 1.2, DOOR_H = 2.4;
// the opening as drawn: out to the frame's outer jamb and up to its outer lintel (the frame below is 0.84 of DOOR_HW, doubled 6 cm out)
const CUT_HW = DOOR_HW * 0.84 + 0.06, CUT_H = DOOR_H - 0.02;
// the lines of every room ({ corners: four [x, z] round its floor, floor, height }), less the walls' lines across a way
// through (within 1.2 m of an opening and below 2.4 m), so the way north stays open, and less the walls' lines where a
// piece stands (within its reach), so no post or rail runs through the gear
function wireLines(rooms, gaps, pieces = []) {
  const out = [];
  const seg = (a, b, wall) => {
    if (wall) {
      const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
      for (const [px, pz, pr] of pieces) if (Math.hypot(mx - px, mz - pz) < pr + 0.25) return;
      // cut exactly at the door's frame (doorCut), so no wall line pokes past a jamb or under the lintel
      let runs = [[a, b]];
      for (const g of gaps) {
        const k = g[3] ?? 1; if (k <= 0) continue;
        const hw = CUT_HW * k, top = g[1] + CUT_H * k, next = [];
        for (const [p, q] of runs) {
          if (Math.abs(p[1] - q[1]) > 1e-6) {
            // a post: what of it is beside the opening and below the lintel goes
            if (Math.hypot(p[0] - g[0], p[2] - g[2]) >= hw || Math.min(p[1], q[1]) >= top) { next.push([p, q]); continue; }
            const lo = p[1] < q[1] ? p : q, hi = lo === p ? q : p;
            if (hi[1] > top) next.push([[lo[0], top, lo[2]], hi]);
            continue;
          }
          if (p[1] >= top || p[1] < g[1] - 0.01) { next.push([p, q]); continue; }
          // a rail: the part of it within hw of the opening goes
          const dx = q[0] - p[0], dz = q[2] - p[2], fx = p[0] - g[0], fz = p[2] - g[2];
          const A = dx * dx + dz * dz, B = 2 * (fx * dx + fz * dz), C = fx * fx + fz * fz - hw * hw, disc = B * B - 4 * A * C;
          if (A < 1e-9 || disc <= 0) { next.push([p, q]); continue; }
          const t0 = (-B - Math.sqrt(disc)) / (2 * A), t1 = (-B + Math.sqrt(disc)) / (2 * A), L = (t) => [p[0] + dx * t, p[1], p[2] + dz * t];
          if (t0 > 0) next.push([p, L(Math.min(1, t0))]);
          if (t1 < 1) next.push([L(Math.max(0, t1)), q]);
        }
        runs = next;
      }
      for (const [p, q] of runs) out.push(p[0], p[1], p[2], q[0], q[1], q[2]);
      return;
    }
    out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  };
  // each opening's frame is drawn once, though it's on two rooms' walls
  const framed = new Set();
  for (const R of rooms) {
    const [c0, c1, c2, c3] = R.corners, y0 = R.floor || 0, H = R.height || 3;
    const at = (u, v, y) => { const x = (c0[0] * (1 - u) + c1[0] * u) * (1 - v) + (c3[0] * (1 - u) + c2[0] * u) * v, z = (c0[1] * (1 - u) + c1[1] * u) * (1 - v) + (c3[1] * (1 - u) + c2[1] * u) * v; return [x, y, z]; };
    const W = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), D = Math.hypot(c3[0] - c0[0], c3[1] - c0[1]);
    const nu = Math.max(1, Math.round(W / WIRE_STEP)), nv = Math.max(1, Math.round(D / WIRE_STEP));
    // the floor's grid
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nv; j++) seg(at(i / nu, j / nv, y0), at(i / nu, (j + 1) / nv, y0));
    for (let j = 0; j <= nv; j++) for (let i = 0; i < nu; i++) seg(at(i / nu, j / nv, y0), at((i + 1) / nu, j / nv, y0));
    // the walls: a line a metre up each, posts every two metres, and the top edge; split in short runs so a gap can cut them
    const walls = [[[0, 0], [1, 0], W], [[1, 0], [1, 1], D], [[1, 1], [0, 1], W], [[0, 1], [0, 0], D]];
    for (const [[ua, va], [ub, vb], len] of walls) {
      const n = Math.max(1, Math.round(len / 0.5)), posts = Math.max(1, Math.round(len / WIRE_POST));
      for (let y = 1; y <= Math.floor(H); y++) {
        const yy = Math.min(H, y);
        for (let k = 0; k < n; k++) seg(at(ua + (ub - ua) * k / n, va + (vb - va) * k / n, y0 + yy), at(ua + (ub - ua) * (k + 1) / n, va + (vb - va) * (k + 1) / n, y0 + yy), true);
      }
      if (H % 1) for (let k = 0; k < n; k++) seg(at(ua + (ub - ua) * k / n, va + (vb - va) * k / n, y0 + H), at(ua + (ub - ua) * (k + 1) / n, va + (vb - va) * (k + 1) / n, y0 + H), true);
      for (let k = 0; k <= posts; k++) {
        const u = ua + (ub - ua) * k / posts, v = va + (vb - va) * k / posts;
        for (let y = 0; y < H; y += 0.5) seg(at(u, v, y0 + y), at(u, v, y0 + Math.min(H, y + 0.5)), true);
      }
    }
    // a frame of light round each way through on this room's walls, opening out with it: jambs and a lintel, doubled
    for (const [[ua, va], [ub, vb], len] of walls) {
      const p = at(ua, va, y0), q = at(ub, vb, y0), d = [(q[0] - p[0]) / len, (q[2] - p[2]) / len];
      for (const g of gaps) {
        const k = g[3] ?? 1, gx = g[0] - p[0], gz = g[2] - p[2], s = gx * d[0] + gz * d[1], off = Math.abs(gx * d[1] - gz * d[0]);
        if (off > 0.35 || s < 0 || s > len || framed.has(g)) continue;
        framed.add(g);
        const w = DOOR_HW * 0.84 * k, top = y0 + Math.min(H - 0.05, (DOOR_H - 0.08) * k), pt = (ss, y) => [p[0] + d[0] * ss, y, p[2] + d[1] * ss];
        for (const e of [0, 0.06]) {
          out.push(...pt(s - w - e, y0), ...pt(s - w - e, top + e), ...pt(s + w + e, y0), ...pt(s + w + e, top + e), ...pt(s - w - e, top + e), ...pt(s + w + e, top + e));
        }
      }
    }
    // a grid across the ceiling
    const su = Math.max(1, Math.round(W / WIRE_STRUT)), sv = Math.max(1, Math.round(D / WIRE_STRUT));
    for (let i = 0; i <= su; i++) seg(at(i / su, 0, y0 + H), at(i / su, 1, y0 + H));
    for (let j = 0; j <= sv; j++) seg(at(0, j / sv, y0 + H), at(1, j / sv, y0 + H));
  }
  return new Float32Array(out);
}

// THE WALLS THAT HIDE: each room's four walls as solid as a wall, writing depth and no colour, so you can't see
// through them to the next room, or its lines, pieces or people, only through its doorways (a hole is cut in a wall
// where a way through is, as wireLines leaves its lines out: within 1.2 m of it and below 2.4 m). The white behind
// them is the field, drawn first. Drawn pushed back a hair (polygon offset), so a wall's own lines still show on it.
const OCC_VS = `#version 300 es
in vec3 aP;
uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(aP, 1.0); }`;
const OCC_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0); }`;
// THE DOORWAY'S DARK GETTING OUT (veil, fog): the dark of the room past a way through fills the opening and doesn't
// stop at its frame. Its edge breaks up into fingers that reach out past the jambs and the lintel and pull back; it
// pools on the white floor in front, creeping out and drawing in again; and wisps of it come out of the opening and
// curl off into the white room, the low ones settling along the floor, the high ones rising, thinning as they go.
// All of it is worked out from the clock in the shaders, so nothing's kept a frame. (David, 2026-12-05: "a creeping
// black fog with wisps", in place of the hard black edge.)
const FOG_NOISE = `
float fh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh(i), fh(i + vec2(1.0, 0.0)), f.x), mix(fh(i + vec2(0.0, 1.0)), fh(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * fn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s / 0.9375; }`;
// a sheet with its own frame on it: aL is across (metres from the middle) and up or out (metres)
const FOG_VS = `#version 300 es
in vec3 aP;
in vec2 aL;
uniform mat4 uVP;
out vec2 vL;
void main() { vL = aL; gl_Position = uVP * vec4(aP, 1.0); }`;
// the opening: black inside; out of its edge, thin tendrils that curl up and out past the frame and pull back. A
// tendril is a ridge of noise, stretched upward and warped by a slower noise so it bends (pow sharpens it to a line)
const VEIL_FS = `#version 300 es
precision highp float;
in vec2 vL;
uniform vec4 uC;
uniform float uHW, uHT, uT;
out vec4 o;
${FOG_NOISE}
void main() {
  vec2 q = vec2(abs(vL.x) - uHW, vL.y - uHT);
  float d = max(q.x, q.y);   // how far outside the opening, from the floor up (negative inside)
  float n = fbm(vec2(vL.x * 1.5, vL.y * 1.5 - uT * 0.3));
  float body = 1.0 - smoothstep(-0.08, 0.1, d - (n - 0.45) * 0.3);
  vec2 w = vec2(fbm(vL * 0.8 + vec2(0.0, -uT * 0.12)), fbm(vL * 0.8 + vec2(5.3, 2.1 - uT * 0.1))) - 0.5;
  vec2 p = vL + w * 1.6;
  float r1 = pow(1.0 - abs(2.0 * fn(vec2(p.x * 3.2, p.y * 0.7 - uT * 0.32)) - 1.0), 14.0);
  float r2 = pow(1.0 - abs(2.0 * fn(vec2(p.x * 5.1 + 3.7, p.y * 1.1 - uT * 0.5)) - 1.0), 18.0);
  float tend = max(r1, r2 * 0.7) * (1.0 - smoothstep(0.0, 1.0, d)) * smoothstep(-0.2, 0.05, d);
  o = vec4(uC.rgb, uC.a * clamp(max(body, tend * 0.9), 0.0, 1.0));
}`;
// on the floor in front of it: a thin skin of dark at the threshold, and streaks of it creeping out over the white,
// each bending as it goes. vL is across and out from the wall
const POOL_FS = `#version 300 es
precision highp float;
in vec2 vL;
uniform vec4 uC;
uniform float uHW, uT;
out vec4 o;
${FOG_NOISE}
void main() {
  float x = abs(vL.x), r = vL.y;
  float n = fbm(vec2(vL.x * 1.2, r * 1.2 - uT * 0.2));
  float skin = (1.0 - smoothstep(0.0, 0.25 + 0.5 * n, r)) * (1.0 - smoothstep(uHW - 0.2, uHW + 0.5, x));
  vec2 w = vec2(fbm(vL * 0.7 + vec2(1.3, -uT * 0.1)), fbm(vL * 0.7 + vec2(7.1, 3.3 - uT * 0.08))) - 0.5;
  vec2 p = vL + w * 1.8;
  float s1 = pow(1.0 - abs(2.0 * fn(vec2(p.x * 3.0, p.y * 0.6 - uT * 0.3)) - 1.0), 12.0);
  float s2 = pow(1.0 - abs(2.0 * fn(vec2(p.x * 5.5 + 2.2, p.y * 1.0 - uT * 0.45)) - 1.0), 16.0);
  float reach = 1.0 - smoothstep(0.2, 2.6 + 1.2 * n, r);
  float spread = 1.0 - smoothstep(uHW * 0.6 + r * 0.5, uHW + 0.6 + r * 0.6, x);
  float a = max(skin * 0.85, max(s1, s2 * 0.7) * reach * spread * 0.8);
  o = vec4(uC.rgb, uC.a * clamp(a, 0.0, 1.0));
}`;
// THE TENDRILS: each a thin ribbon along the path one curl of smoke takes out of the opening, its head WISP_TRAIL of
// its life ahead of its tail, so the trail is the curve and the head runs along it. The curl grows with its age, so
// a strand leaves the doorway nearly straight and winds as it goes; the low ones creep along the floor, the high ones
// rise. aR is four randoms a strand; aJ is how far down it (0 the head, 1 the tail) and which side of the ribbon.
const WISP_VS = `#version 300 es
in vec4 aR;
in vec2 aJ;
uniform mat4 uVP;
uniform vec3 uC;
uniform vec2 uN;
uniform vec2 uRes;
uniform float uHW, uHT, uT, uPx, uA;
out float vA;
out float vX;
out float vL;
vec3 at(float age) {
  vec3 side = vec3(-uN.y, 0.0, uN.x), fwd = vec3(-uN.x, 0.0, -uN.y);
  float h0 = uHT * pow(aR.w, 1.5), high = step(0.55, aR.w), ph = aR.y * 6.283;
  float across = (aR.z * 2.0 - 1.0) * uHW * 0.95;
  float reach = (0.6 + 2.6 * fract(aR.x * 7.31 + aR.w * 3.17)) * age - 0.15;
  float k = 0.15 + 0.55 * age;   // how wide it curls, growing as it goes
  float sx = (aR.z * 2.0 - 1.0) * 0.8 * age + sin(age * (7.0 + 5.0 * aR.x) + ph + uT * 0.35) * k;
  float sy = sin(age * (5.0 + 4.0 * aR.w) + ph * 1.7 + uT * 0.27) * k * 0.45;
  float sf = cos(age * (6.0 + 3.0 * aR.z) + ph * 0.6 + uT * 0.3) * k * 0.4;
  float y = max(0.03, h0 * (1.0 - 0.6 * age * (1.0 - high)) + high * 1.1 * age * age + sy * (0.3 + 0.7 * high));
  return uC + side * (across + sx) + fwd * (reach + sf) + vec3(0.0, y, 0.0);
}
void main() {
  float life = 5.0 + 4.0 * aR.x, head = fract(uT / life + aR.y), len = 0.42;
  float age = head - aJ.x * len, age2 = age + 0.01;
  float live = step(0.0, age);
  age = max(age, 0.0);
  vec4 c0 = uVP * vec4(at(age), 1.0), c1 = uVP * vec4(at(min(age2, 1.0)), 1.0);
  vec2 s0 = c0.xy / max(c0.w, 0.05) * uRes, s1 = c1.xy / max(c1.w, 0.05) * uRes;
  vec2 t = s1 - s0; t = length(t) > 1e-4 ? normalize(t) : vec2(1.0, 0.0);
  float wpx = max(1.5, uPx * 0.75 * (0.012 + 0.08 * age) / max(c0.w, 0.1));
  vec2 off = vec2(-t.y, t.x) * wpx * aJ.y / uRes;
  gl_Position = vec4(c0.xy + off * c0.w, c0.z, c0.w);
  float fade = smoothstep(0.0, 0.12, head) * (1.0 - smoothstep(0.55, 1.0, head));
  vA = uA * live * fade * smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.6, 1.0, age)) * (1.0 - aJ.x * 0.6) * smoothstep(0.3, 1.0, c0.w) * (0.5 - 0.3 * age);
  vX = aJ.y;
  vL = aJ.x * 9.0 + aR.y * 31.0;
}`;
const WISP_FS = `#version 300 es
precision highp float;
in float vA;
in float vX;
in float vL;
uniform vec4 uK;
uniform float uT;
out vec4 o;
${FOG_NOISE}
void main() {
  // soft across the strand, and thicker and thinner along it
  float e = 1.0 - vX * vX, a = e * e * (0.4 + 0.8 * fn(vec2(vL * 2.0 - uT * 1.3, vL * 0.3))) * vA;
  if (a < 0.004) discard;
  o = vec4(uK.rgb, a);
}`;
const WISP_N = 110, WISP_SEG = 28;
function wallQuads(rooms, gaps, ceil = true) {
  const out = [], quad = (a, b, y0, y1) => out.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
  for (const R of rooms) {
    const [c0, c1, c2, c3] = R.corners, y0 = R.floor || 0, H = R.height || 3;
    for (const [p, q] of [[c0, c1], [c1, c2], [c2, c3], [c3, c0]]) {
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, d = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], pt = (s) => [p[0] + d[0] * s, p[1] + d[1] * s];
      // the ways through on this wall, as runs along it
      const holes = [];
      for (const g of gaps) { const k = g[3] ?? 1, hw = CUT_HW * k, gx = g[0] - p[0], gz = g[2] - p[1], s = gx * d[0] + gz * d[1], off = Math.abs(gx * d[1] - gz * d[0]); if (k > 0 && off < 0.35 && s > -hw && s < L + hw) holes.push([Math.max(0, s - hw), Math.min(L, s + hw), CUT_H * k]); }
      holes.sort((a, b) => a[0] - b[0]);
      let at = 0;
      for (const [h0, h1, hh] of holes) { if (h0 > at) quad(pt(at), pt(h0), y0, y0 + H); if (H > hh) quad(pt(h0), pt(h1), y0 + hh, y0 + H); at = Math.max(at, h1); }
      if (at < L) quad(pt(at), pt(L), y0, y0 + H);
    }
    // the ceiling, solid too: without it the city's clouds, drawn after the rooms, showed through the room's top
    // while the Architect's head hangs over the room (architect-head.js) the lid goes up 40 m, the walls with it, so the
    // head is seen through the grid and the sky still isn't
    let yc = y0 + H;
    if (!ceil) {
      yc += 40;
      for (const [p, q] of [[c0, c1], [c1, c2], [c2, c3], [c3, c0]]) quad(p, q, y0 + H, yc);
    }
    out.push(c0[0], yc, c0[1], c1[0], yc, c1[1], c2[0], yc, c2[1], c0[0], yc, c0[1], c2[0], yc, c2[1], c3[0], yc, c3[1]);
  }
  return new Float32Array(out);
}

// THE ARRIVAL'S CLOCK, in seconds from the first frame the place is drawn (docs/proposals/the-inbetween.md, the new
// arrival). It comes out of the cold open's white flash:
//   0-1.2   the white, overexposed, settles
//   0.5-9   sparks stream in from out in the white and strike the room's floor, walls and ceiling, more and more of
//           them; each strike's lines splash white-hot cyan and settle to a vivid cyan, until the wireframe is whole (uAll, 9.5 on)
//   3.5-6.5 what's in the room prints in, floor up
//   3-13    (cine-cam.js) the shot looks down at your hands and body as you're built
//   12      the people are drawn (the attendant prints himself in after, gl/room-people.js stalkBones)
// (those are the build's own seconds: the arrival runs them ARRIVAL_PACE times slower, cine-cam.js, all but the white)
export const ARRIVAL_S = 14;
const PRINT_H = 3.2;   // metres the print sweeps up through


// how each kind of void looks: the In Between's white, the Lattice's blue, the Broadcast's black, the Collapse's black falling away
export const KIND_LOOK = Object.freeze({
  // the Lattice a near-black grey (0.99, darker again later on 2026-12-01), not pure black, so the signs' lasers read on it and the Broadcast's black shows
  // through its cut door; the Broadcast pure black with the blue grid lit on it ('wire')
  white: { dark: 0, blue: 0, rush: 0 }, lattice: { dark: 0.99, blue: 0, rush: 0, dim: 1 },
  black: { dark: 1, blue: 0, rush: 0, wire: 1 }, collapse: { dark: 1, blue: 0, rush: 0, wire: 1, abyss: 1, noLight: 1 },
});
export const VOID_KINDS = Object.freeze(Object.keys(KIND_LOOK));

// THE ATTENDANT'S DOME (setVoidDome): invisible till the X-90 strikes it. Then the whole shell shows faintly blue and
// semi-clear, a flare where the beam hit, and DOME_WAVES rings of strong blue run from the strike over the dome to the
// far side, one after another, before it fades away again. It's what throws the beam off onto the wall (freelook-view.js
// owX90Keep). Drawn additive, no depth written, so the attendant shows through it.
// The shell isn't there all at once: only what the first ring has crossed shows, so the strike's ripple draws the
// sphere's form as it cascades over it. DOME_V is the rings' speed in radians of arc a second.
const DOME_WAVES = 4, DOME_S = 3.6, DOME_V = 1.8;
let dome = null;
export function setVoidDome(c, R, hit, SY = 1.25) {
  if (!c || !hit) return;
  const now = performance.now() / 1000;
  if (!dome || now - dome.seen > 0.6) dome = { t0: now };
  Object.assign(dome, { c: c.slice(), R, SY, hit: hit.slice(), seen: now });
}
const DOME_VS = `#version 300 es
in vec3 aP;
uniform mat4 uVP;
uniform vec3 uC, uAx;
uniform float uR, uSY, uAge;
out vec3 vN;
out vec3 vW;
out float vAng;
void main() {
  vAng = acos(clamp(dot(aP, uAx), -1.0, 1.0));
  // the shell swells a little as each ring passes
  float bulge = 0.0;
  for (int i = 0; i < ${DOME_WAVES}; i++) { float f = (uAge - float(i) * 0.5) * ${DOME_V.toFixed(2)}; if (f > 0.0 && f < 3.3) bulge += exp(-pow((vAng - f) / 0.22, 2.0)) * (1.0 - float(i) * 0.2); }
  vec3 p = aP * uR * (1.0 + 0.05 * bulge);
  vW = uC + vec3(p.x, p.y * uSY, p.z);
  vN = normalize(vec3(aP.x, aP.y / uSY, aP.z));
  gl_Position = uVP * vec4(vW, 1.0);
}`;
const DOME_FS = `#version 300 es
precision highp float;
in vec3 vN;
in vec3 vW;
in float vAng;
uniform vec3 uEye;
uniform float uAge, uLife;
out vec4 o;
void main() {
  vec3 v = normalize(uEye - vW);
  float rim = pow(1.0 - abs(dot(normalize(vN), v)), 2.5);
  // the rings out from the strike, each weaker than the last, the leading edge hot
  float band = 0.0;
  for (int i = 0; i < ${DOME_WAVES}; i++) {
    float f = (uAge - float(i) * 0.5) * ${DOME_V.toFixed(2)};
    if (f < 0.0 || f > 3.4) continue;
    float a = (1.0 - float(i) * 0.2) * (1.0 - smoothstep(2.6, 3.4, f));
    band += a * (exp(-pow((vAng - f) / 0.16, 2.0)) + 0.4 * exp(-pow((vAng - f + 0.3) / 0.12, 2.0)));
  }
  // a fine hex-ish lattice on the shell, lit up where a ring is
  vec3 q = vN * 14.0;
  float cell = abs(sin(q.x) * sin(q.y) * sin(q.z));
  float net = smoothstep(0.75, 0.95, 1.0 - cell);
  float flare = exp(-vAng * 5.0) * exp(-uAge * 1.6);
  // revealed: behind the first ring's front, with a soft lit edge where it's arriving
  float front = uAge * ${DOME_V.toFixed(2)};
  float shown = 1.0 - smoothstep(front - 0.35, front + 0.05, vAng);
  float a = uLife * (shown * (0.07 + 0.35 * rim + band * (0.55 + 0.6 * net)) + 1.4 * flare);
  vec3 col = mix(vec3(0.15, 0.55, 1.6), vec3(1.4, 2.2, 2.6), clamp(band * 0.6 + flare, 0.0, 1.0));
  o = vec4(col * a, 1.0);
}`;
function domeMesh() {
  const out = [], LA = 28, LO = 44;
  const pt = (i, j) => { const th = i / LA * Math.PI, ph = j / LO * Math.PI * 2; return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; };
  for (let i = 0; i < LA; i++) for (let j = 0; j < LO; j++) out.push(...pt(i, j), ...pt(i + 1, j), ...pt(i + 1, j + 1), ...pt(i, j), ...pt(i + 1, j + 1), ...pt(i, j + 1));
  return new Float32Array(out);
}

export function createVoidLayer(gl, { phone = false } = {}) {
  const P = (vs, fs, label) => { const p = layerProgram(gl, vs, fs, label), u = {}; return { p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) }; };
  const FIELD = P(FIELD_VS, FIELD_FS, 'void field'), FLOOR = P(FLOOR_VS, FLOOR_FS, 'void floor'), WIRE = P(WIRE_VS, WIRE_FS, 'void wire'), SPARK = P(SPARK_VS, SPARK_FS, 'void sparks'), OCC = P(OCC_VS, OCC_FS, 'void walls'), VEIL = P(FOG_VS, VEIL_FS, 'void veil');
  const POOL = P(FOG_VS, POOL_FS, 'void fog pool'), WISP = P(WISP_VS, WISP_FS, 'void wisps');
  // the wireframe's ribbons (made again when the rooms they're made from change) and the strikes' particles (made when
  // an arrival starts)
  const attribs = (prog, list, stride) => { let off = 0; for (const [name, n] of list) { const l = gl.getAttribLocation(prog, name); if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride, off); } off += n * 4; } };
  const wvao = gl.createVertexArray(), wbuf = gl.createBuffer(), svao = gl.createVertexArray(), sbuf = gl.createBuffer();
  let wireKey = '', wireN = 0;
  gl.bindVertexArray(wvao); gl.bindBuffer(gl.ARRAY_BUFFER, wbuf); attribs(WIRE.p, [['aA', 3], ['aB', 3], ['aS', 2]], 32);
  gl.bindVertexArray(svao); gl.bindBuffer(gl.ARRAY_BUFFER, sbuf); attribs(SPARK.p, [['aP0', 3], ['aP1', 3], ['aT', 4], ['aK', 1]], 44);
  // the prints' one template: four randoms and a kind a particle (PRINT_VS), seeded so every print is the same print
  const AIR = P(FIELD_VS, AIR_FS, 'void air'), PRINT = P(PRINT_VS, PRINT_FS, 'void prints');
  const pvao = gl.createVertexArray(), pbuf = gl.createBuffer();
  let printN = 0;
  {
    let s = 0x9a1e7;
    const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const n = phone ? PRINT_N / 2 : PRINT_N, data = new Float32Array(n * 5);
    // (the share of each kind: circling sparks, the ring, the thrown sparks, the motes)
    for (let i = 0; i < n; i++) { const f = i / n, k = f < 0.38 ? 0 : f < 0.55 ? 1 : f < 0.8 ? 2 : 3; data.set([rnd(), rnd(), rnd(), rnd(), k], i * 5); }
    gl.bindVertexArray(pvao); gl.bindBuffer(gl.ARRAY_BUFFER, pbuf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    attribs(PRINT.p, [['aR', 4], ['aK', 1]], 20);
    printN = n;
  }
  const ovao = gl.createVertexArray(), obuf = gl.createBuffer();
  let occKey = '', occN = 0;
  const vvao = gl.createVertexArray(), vbuf = gl.createBuffer();
  gl.bindVertexArray(vvao); gl.bindBuffer(gl.ARRAY_BUFFER, vbuf); attribs(VEIL.p, [['aP', 3], ['aL', 2]], 20);
  // the fog's pool and tendrils (fog): the pool a sheet like the veil, each tendril a ribbon of WISP_SEG pieces, every
  // corner of it carrying its strand's four randoms, how far down the strand it is and which side
  const fvao = gl.createVertexArray(), fbuf = gl.createBuffer(), xvao = gl.createVertexArray(), xbuf = gl.createBuffer();
  gl.bindVertexArray(fvao); gl.bindBuffer(gl.ARRAY_BUFFER, fbuf); attribs(POOL.p, [['aP', 3], ['aL', 2]], 20);
  const wispN = (phone ? WISP_N >> 1 : WISP_N) * WISP_SEG * 6;
  {
    let s = 0x5eed1;
    const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const n = phone ? WISP_N >> 1 : WISP_N, data = new Float32Array(wispN * 6), C = [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]];
    let at = 0;
    for (let i = 0; i < n; i++) {
      const r = [rnd(), rnd(), rnd(), rnd()];
      for (let j = 0; j < WISP_SEG; j++) for (const [e, side] of C) { data.set([...r, (j + e) / WISP_SEG, side], at); at += 6; }
    }
    gl.bindVertexArray(xvao); gl.bindBuffer(gl.ARRAY_BUFFER, xbuf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    attribs(WISP.p, [['aR', 4], ['aJ', 2]], 24);
  }
  gl.bindVertexArray(ovao); gl.bindBuffer(gl.ARRAY_BUFFER, obuf); attribs(OCC.p, [['aP', 3]], 12);
  const DOME = P(DOME_VS, DOME_FS, 'void dome'), dvao = gl.createVertexArray(), dbuf = gl.createBuffer(), domeData = domeMesh();
  gl.bindVertexArray(dvao); gl.bindBuffer(gl.ARRAY_BUFFER, dbuf); gl.bufferData(gl.ARRAY_BUFFER, domeData, gl.STATIC_DRAW); attribs(DOME.p, [['aP', 3]], 12);
  gl.bindVertexArray(null);
  const empty = gl.createVertexArray();
  function drawDome(vp, eye) {
    if (!dome) return;
    const now = performance.now() / 1000, age = now - dome.t0;
    if (age > DOME_S) { if (now - dome.seen > 0.6) dome = null; return; }
    const life = Math.min(1, age / 0.06) * (1 - Math.max(0, Math.min(1, (age - (DOME_S - 0.9)) / 0.9)));
    const { c, R, SY, hit } = dome;
    let ax = [hit[0] - c[0], (hit[1] - c[1]) / SY, hit[2] - c[2]]; const l = Math.hypot(...ax) || 1; ax = ax.map((x) => x / l);
    gl.useProgram(DOME.p);
    gl.uniformMatrix4fv(DOME.u('uVP'), false, vp);
    gl.uniform3fv(DOME.u('uC'), c); gl.uniform3fv(DOME.u('uAx'), ax); gl.uniform3fv(DOME.u('uEye'), eye);
    gl.uniform1f(DOME.u('uR'), R); gl.uniform1f(DOME.u('uSY'), SY); gl.uniform1f(DOME.u('uAge'), age); gl.uniform1f(DOME.u('uLife'), life);
    const cull = gl.isEnabled(gl.CULL_FACE);
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.depthMask(false); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(dvao); gl.drawArrays(gl.TRIANGLES, 0, domeData.length / 3);
    if (cull) gl.enable(gl.CULL_FACE);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  }
  // the floor: a fan of a disc 40 m across round the room's middle, which the discs cut down to what's there
  const fan = [], N = 48;
  for (let i = 0; i < N; i++) { const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2; fan.push(0, 0, Math.cos(a0), Math.sin(a0), Math.cos(a1), Math.sin(a1)); }
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(fan), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(FLOOR.p, 'aP');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  let room = null, last = null, walked = 0;
  const trail = [], rings = [];
  const inv = new Float32Array(16), disc = new Float32Array(DISCS * 4), ring = new Float32Array(RINGS * 4);
  const north = [0, 1];

  function setRoom(v) {
    room = v || null; last = null; walked = 0; trail.length = 0; rings.length = 0;
    if (room) { const l = Math.hypot(room.north[0], room.north[1]) || 1; north[0] = room.north[0] / l; north[1] = room.north[1] / l; }
  }
  // once a frame: footfalls from how far the camera has walked
  function step(now, eye) {
    const s = now / 1000;
    if (last) {
      const dx = eye[0] - last[0], dz = eye[2] - last[2], d = Math.hypot(dx, dz);
      // a jump (a teleport, the room set) isn't a walk
      if (d < 1.5) walked += d;
      if (walked >= STEP) {
        walked = 0;
        trail.push([eye[0], eye[2], s]); if (trail.length > TRAIL) trail.shift();
        if (!phone) { rings.push([eye[0], eye[2], s]); if (rings.length > RINGS) rings.shift(); }
      }
    }
    last = [eye[0], eye[2]];
    while (trail.length && s - trail[0][2] > TRAIL_S) trail.shift();
    while (rings.length && s - rings[0][2] > RING_S) rings.shift();
  }
  // THE LIGHTS IN THE AIR, once a frame (from `field`): somebody being printed (o.prints, each { c: [x, y, z] on the
  // floor, h, t0 ms, dur s }) is the brightest, then the pieces nearest you, each a soft cool glow at waist height.
  // airK rises with the floor at the arrival, so the haze doesn't come before the place does.
  const lightU = new Float32Array(LIGHTS * 4), lightC = new Float32Array(LIGHTS * 3);
  let lightN = 0, airK = 1;
  function lightsFor(R, eye, now, A) {
    lightN = 0;
    const put = (x, y, z, w, r, g, b) => { if (lightN >= LIGHTS) return; lightU.set([x, y, z, w], lightN * 4); lightC.set([r, g, b], lightN * 3); lightN++; };
    for (const p of R.prints || []) {
      const e = (now - p.t0) / 1000;
      if (e < 0 || e > p.dur + 2.5) continue;
      const k = e < p.dur ? Math.min(1, e / 0.4) : 1 - (e - p.dur) / 2.5, y = p.c[1] + p.h * Math.min(1, e / p.dur);
      put(p.c[0], y, p.c[2], 2.2 * k, 0.55, 1.0, 1.15);
    }
    const ps = (R.pieces || []).map(([x, z, r]) => [x, z, r, Math.hypot(x - eye[0], z - eye[2])]).sort((a, b) => a[3] - b[3]);
    // (none for the piece you're at: a chair you sit in put its glow on your eye and washed the whole view out)
    for (const [x, z, r, d] of ps) if (d > 1.4 + r) put(x, (R.floor || 0) + 1.1, z, 0.35 + Math.min(0.4, r * 0.25), 0.7, 0.9, 1.05);
    airK = A ? A.disc : 1;
  }
  // the field, first of all, behind everything and writing no depth. `o` overrides the room's own: its `north` and its
  // `look` ({ dark, blue, rush }, each 0 to 1), which a place blends between its rooms as you walk (gl/interiors.js)
  function field(vp, eye, now, o = null) {
    if (!room && !o) return;
    const R = o || room, look = R.look || KIND_LOOK[R.kind] || KIND_LOOK.white;
    if (o?.north) { const l = Math.hypot(o.north[0], o.north[1]) || 1; north[0] = o.north[0] / l; north[1] = o.north[1] / l; }
    invert(vp, inv);
    // (depth-tested at the far plane, so it fills only what nothing has drawn: people drawn earlier in the frame, by the
    // street's pass, are you and your body, and a field drawn over everything wiped them and left their depth)
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.BLEND);
    gl.useProgram(FIELD.p);
    gl.uniformMatrix4fv(FIELD.u('uInvVP'), false, inv);
    gl.uniform3fv(FIELD.u('uEye'), eye);
    gl.uniform2f(FIELD.u('uNorth'), north[0], north[1]);
    gl.uniform1f(FIELD.u('uT'), now / 1000);
    gl.uniform1f(FIELD.u('uDark'), look.dark || 0);
    gl.uniform1f(FIELD.u('uBlue'), look.blue || 0);
    gl.uniform1f(FIELD.u('uRush'), look.rush || 0);
    gl.uniform1f(FIELD.u('uWire'), look.wire || 0);
    gl.uniform1f(FIELD.u('uAbyss'), look.abyss || 0);
    const laserF = (look.dark || 0) > 0.5 ? 1 : 0;
    gl.uniform1f(FIELD.u('uLaser'), laserF);
    gl.uniform1i(FIELD.u('uBeamN'), laserF ? (phone ? 4 : 8) : 0);
    gl.uniform1f(FIELD.u('uFogK'), 0.075);
    gl.uniform1f(FIELD.u('uSpark'), phone ? 0 : 1);
    gl.uniform3fv(FIELD.u('uAcc'), accentRgb());
    const A = arrival(now);
    gl.uniform1f(FIELD.u('uFlash'), A ? A.flash : 0);
    // the sea of cloud while the arrival's first seconds run, gone as the room is built round you
    const sm = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
    gl.uniform1f(FIELD.u('uSea'), A ? 1 - sm((A.t - 2.5) / 4) : 0);
    gl.uniform1f(FIELD.u('uFloorY'), R.floor || 0);
    lightsFor(R, eye, now, A);
    // the Broadcast stays black: the gear pod, the TV and the chairs glow on their own surfaces but cast no light into
    // the air, and nor does the attendant's print
    if (look.wire || look.noLight) lightN = 0;
    gl.uniform1f(FIELD.u('uAir'), airK * (1 - (look.dark || 0) * 0.5));
    gl.uniform4fv(FIELD.u('uLight'), lightU); gl.uniform3fv(FIELD.u('uLightC'), lightC); gl.uniform1i(FIELD.u('uLightN'), lightN);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  }
  // the floor where something stands, after the opaque room, blended and writing no depth. `o` overrides the room's own
  // floor height, middle and pieces ({ floor, centre, pieces, look })
  function floor(vp, eye, now, o = null) {
    if (!room && !o) return;
    const R = o || room, look = R.look || KIND_LOOK[R.kind] || KIND_LOOK.white;
    const s = now / 1000;
    let n = 0;
    const put = (x, z, r, a) => { if (n >= DISCS || a <= 0.004) return; disc.set([x, z, r, a], n * 4); n++; };
    put(eye[0], eye[2], 1.15, 1);
    for (const [x, z, r] of R.pieces || []) put(x, z, r, 1);
    for (const [x, z, t] of trail) put(x, z, 0.85, 1 - (s - t) / TRAIL_S);
    let m = 0;
    for (const [x, z, t] of rings) { const k = (s - t) / RING_S; ring.set([x, z, 0.25 + (s - t) * RING_V, (1 - k) * (1 - k)], m * 4); m++; }
    gl.useProgram(FLOOR.p);
    gl.uniformMatrix4fv(FLOOR.u('uVP'), false, vp);
    gl.uniform3f(FLOOR.u('uC'), eye[0], 0, eye[2]);
    gl.uniform1f(FLOOR.u('uY'), (R.floor || 0) + 0.001);
    gl.uniform1f(FLOOR.u('uR'), 20);
    gl.uniform4fv(FLOOR.u('uDisc'), disc); gl.uniform1i(FLOOR.u('uDiscN'), n);
    gl.uniform4fv(FLOOR.u('uRing'), ring); gl.uniform1i(FLOOR.u('uRingN'), m);
    gl.uniform1f(FLOOR.u('uDark'), look.dark || 0);
    gl.uniform1f(FLOOR.u('uWire'), look.wire || 0);
    const A = arrival(now);
    gl.uniform1f(FLOOR.u('uFade'), A ? A.disc : 1);
    gl.uniform1f(FLOOR.u('uGlow'), 0);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, N * 3);
    // the print's scan slice, through the pieces at the height being printed
    if (A && A.print > 0 && A.print < 1 && R.pieces?.length) {
      let k = 0;
      for (const [x, z, r] of R.pieces) { if (k >= DISCS) break; disc.set([x, z, r * 0.75, 1], k * 4); k++; }
      gl.uniform4fv(FLOOR.u('uDisc'), disc); gl.uniform1i(FLOOR.u('uDiscN'), k); gl.uniform1i(FLOOR.u('uRingN'), 0);
      gl.uniform1f(FLOOR.u('uY'), (R.floor || 0) + A.print * PRINT_H);
      gl.uniform1f(FLOOR.u('uGlow'), Math.sin(Math.PI * A.print) * 0.8 + 0.2);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.drawArrays(gl.TRIANGLES, 0, N * 3);
    }
    gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LESS);
    gl.bindVertexArray(null);
  }
  // ── THE ARRIVAL ──
  // `arrive(now, eye)` starts it. Escape skips it. Its first frame tells the
  // page ('void:arrive'), so the cold open's white can lift over a place that's already the same white.
  let arr = null;
  // (not while it's waiting behind the cold open: that Escape skips the intro, and the build and its glints still play)
  const onKey = (e) => { if (arr && !arr.waiting && !introPlaying() && e.key === 'Escape') { arr.t0 = performance.now() - (ARRIVAL_S * ARRIVAL_PACE + ARRIVAL_WHITE_S) * 1000 - 1; arr.hush = true; } };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);
  // While the cold open is still playing over it (#intro-cinematic, not yet .held: its own white comes up after the flash, before it hands over), the arrival waits at its
  // start: its strikes and their glints are the room being built, so they begin when the player can see it.
  // It also waits through the logon before it (#auth-screen up, or the terminal's sequence still on it), and for a
  // moment after the logon goes, since the room can reach the page before the server's intro_cinematic does.
  const INTRO_GRACE_MS = 3000;
  let loginGoneAt = 0;
  const loginUp = () => {
    const a = document.getElementById('auth-screen');
    // (shown is what counts: a sign-in that skips the terminal's own finish, Google's, leaves `lt-on` on a hidden screen)
    return !!a && getComputedStyle(a).display !== 'none';
  };
  const introPlaying = () => {
    if (typeof document === 'undefined') return false;
    if (document.querySelector('#intro-cinematic:not(.held)')) return true;
    if (document.querySelector('#intro-cinematic.held')) return false;
    if (loginUp()) { loginGoneAt = 0; return true; }
    if (!loginGoneAt) loginGoneAt = performance.now();
    return performance.now() - loginGoneAt < INTRO_GRACE_MS;
  };
  // your own body isn't ready to draw yet (freelook-view.js sets it while the modules that dress you are loading)
  const SELF_WAIT_MS = 6000;
  const STALL_MS = 120, FRAME_MS = 33;
  const selfPending = () => { try { return typeof window !== 'undefined' && typeof window.__selfBodyPending === 'function' && !!window.__selfBodyPending(); } catch { return false; } };
  const told = () => { if (typeof window !== 'undefined') { try { window.dispatchEvent(new CustomEvent('void:arrive')); } catch { /* no events here */ } } };
  // ALT-TAB NEVER RESETS IT (David, 2026-11-30): an arrival under way is kept if it's asked to start again (a
  // refocus re-runs the room's setup), and its clock stands still while the page is hidden, so it carries on from
  // where it was, not from the start and not jumped ahead
  let hiddenAt = 0;
  const onVis = () => {
    if (!arr) return;
    if (document.hidden) hiddenAt = performance.now();
    else if (hiddenAt) { arr.t0 += performance.now() - hiddenAt; hiddenAt = 0; arr.lastNow = 0; }
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  let arrived = false;
  function arrive(now, eye, vp, floorY = 0) {
    if (arr) return;
    arrived = true;
    arr = { t0: now, waiting: introPlaying() || selfPending() };
    if (!arr.waiting) told();
  }
  // where the arrival is now, or null once it's over: `t` its seconds, `flash` how much of the cold open's white is left,
  // `disc` the floor and `print` the print's sweep (each 0 to 1), and `people`
  // whether the room's people are shown yet
  function arrival(now) {
    // (and one that already ran out before the cold open came up, as a restart mid-intro can do when the server's
    // intro_cinematic is slow, is started again behind it: otherwise you come out of the white into a finished room,
    // the attendant stood there with no build and no glints)
    if (!arr && arrived && typeof document !== 'undefined' && document.querySelector('#intro-cinematic:not(.held)')) {
      arr = { t0: now, waiting: true };
    }
    if (!arr) return null;
    // (a cold open that comes up after the arrival started, as it does when a reload resumes the intro and the server's
    // intro_cinematic lands after the logon's grace, sends the arrival back to its start to wait behind it: otherwise
    // the strikes, the glints and the attendant all play out unseen under the cold open)
    if (!arr.waiting && typeof document !== 'undefined' && document.querySelector('#intro-cinematic:not(.held)')) {
      arr.waiting = true; arr.hitsFor = null; arr.ear = null; arr.hush = false;
    }
    // (and behind your own body: the white holds until the figure of light you look down at can be drawn, since the
    // modules that dress it load on demand and on a slow fetch the build ran with no body under you; SELF_WAIT_MS caps it)
    if (arr.waiting) {
      if (introPlaying()) { arr.t0 = now; arr.selfAt = 0; }
      else if (selfPending() && now - (arr.selfAt ||= now) < SELF_WAIT_MS) arr.t0 = now;
      else { arr.waiting = false; arr.t0 = now; told(); }
    }
    // A STALL DOESN'T RUN THE BUILD: a frame that took longer than STALL_MS (a shader compiling, the people's bake, a
    // module arriving) moves the clock on by one ordinary frame, not by the gap. On wall time a slow first few seconds
    // ran the scan and the print out unseen, and the room and everything in it popped in at once.
    if (arr.lastNow && now - arr.lastNow > STALL_MS) arr.t0 += now - arr.lastNow - FRAME_MS;
    arr.lastNow = now;
    // `t` is the build's clock (ARRIVAL_PACE slower than the wall's); the white the cold open hands over lifts on the wall's
    // (the white is held ARRIVAL_WHITE_S first, wall seconds, so the screen's whole before anything strikes into it)
    const real = Math.max(0, (now - arr.t0) / 1000 - ARRIVAL_WHITE_S), t = real / ARRIVAL_PACE;
    // the build's start, for the arrival's shot (freelook-view.js owCineTick), which runs on this clock and not its own:
    // this one stands still while the page is hidden and starts again behind a late cold open, and with its own clock
    // the shot ran on, so he was printed and greeted you into a room still being built
    if (typeof window !== 'undefined') window.__voidArrival = { t0: arr.t0, at: now };
    if (t >= ARRIVAL_S + 0.5) { arr = null; return null; }
    const c = (x) => Math.max(0, Math.min(1, x)), sm = (x) => { const k = c(x); return k * k * (3 - 2 * k); };
    return { t, real, flash: 1 - sm(real / 1.2), disc: c((t - 0.6) / 1), print: c((t - 3.5) / 3), people: t >= 12 };
  }
  // the walls, as depth: after the field and before anything of the rooms (gl/interiors.js), from the same rooms and ways
  // through as the wireframe
  function occlude(vp, o = null, noCeil = false) {
    const R = o || room;
    if (!R) return;
    const boxes = R.boxes || (R.corners ? [R] : null);
    if (!boxes || !boxes.length) return;
    const key = JSON.stringify([boxes.map((b) => [b.corners, b.floor, b.height]), R.gaps || null, R.pieces || null, noCeil]);
    if (key !== occKey) {
      const gaps = R.gaps || (R.corners && R.north ? [[R.centre[0] + R.north[0], R.floor || 0, R.centre[2] + R.north[1]]] : []);
      const q = wallQuads(boxes, gaps, !noCeil);
      gl.bindBuffer(gl.ARRAY_BUFFER, obuf); gl.bufferData(gl.ARRAY_BUFFER, q, gl.STATIC_DRAW);
      occKey = key; occN = q.length / 3;
    }
    if (!occN) return;
    gl.useProgram(OCC.p);
    gl.uniformMatrix4fv(OCC.u('uVP'), false, vp);
    gl.colorMask(false, false, false, false);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 8);
    gl.bindVertexArray(ovao);
    gl.drawArrays(gl.TRIANGLES, 0, occN);
    gl.bindVertexArray(null);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, 0);
    gl.colorMask(true, true, true, true);
  }
  // THE VEIL: a way through into a darker room shows that room's dark from the moment it opens (the In Between's carved
  // doorway onto the black past it), not the white field this room shares with it until you've walked through. After the
  // field, writing no depth, so the next room's walls, lines and pieces still draw over it. A gap's [4] is how dark the
  // room past it is (-1 not known: no veil) and [5], [6] the way through, along the floor (gl/interiors.js voidPrep).
  // the ways through onto a darker room, each { c: its foot, n: into the room past it, hw, h, a: how dark }
  function darkDoors(R) {
    if (!R?.gaps?.length) return [];
    const look = R.look || KIND_LOOK[R.kind] || KIND_LOOK.white, out = [];
    for (const g of R.gaps) {
      const k = g[3] ?? 1, past = g[4] ?? -1, d = past - (look.dark || 0);
      if (k <= 0 || past < 0 || d < 0.05) continue;
      const l = Math.hypot(g[5], g[6]) || 1;
      out.push({ c: [g[0], g[1], g[2]], n: [g[5] / l, g[6] / l], hw: CUT_HW * k, h: CUT_H * k, a: Math.min(1, d / 0.8) * Math.min(1, k * 1.5) });
    }
    return out;
  }
  // a sheet: its four corners from `at(s, t)`, s across from -s0 to s1, t from t0 to t1, each with [s, t] on it
  const sheet = (q, at, s0, s1, t0, t1) => {
    const v = (s, t) => [...at(s, t), s, t];
    const A = v(s0, t0), B = v(s1, t0), C = v(s1, t1), D = v(s0, t1);
    q.push(...A, ...B, ...C, ...A, ...C, ...D);
  };
  const fogT = () => (performance.now() / 1000) % 1000;
  function veil(vp, o = null) {
    const doors = darkDoors(o || room);
    if (!doors.length) return;
    gl.useProgram(VEIL.p);
    gl.uniformMatrix4fv(VEIL.u('uVP'), false, vp);
    gl.uniform1f(VEIL.u('uT'), fogT());
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(vvao); gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    // (one door at a time: each has its own size and dark. The sheet runs out past the frame for the fingers, and is
    // drawn before the walls that hide, so they don't cut it at the jambs)
    for (const D of doors) {
      const [nx, nz] = D.n, sx = -nz, sz = nx, x = D.c[0] + nx * 0.03, z = D.c[2] + nz * 0.03, q = [];
      sheet(q, (s, t) => [x + sx * s, D.c[1] + t, z + sz * s], -D.hw - 0.9, D.hw + 0.9, 0, D.h + 1.0);
      gl.uniform4f(VEIL.u('uC'), 0, 0, 0, D.a);
      gl.uniform1f(VEIL.u('uHW'), D.hw); gl.uniform1f(VEIL.u('uHT'), D.h);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(q), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LESS);
  }
  // the pool on the floor and the wisps, over the room (from points, with its blend and depth already set)
  function fog(vp, R) {
    const doors = darkDoors(R);
    if (!doors.length) return;
    const t = fogT(), cull = gl.isEnabled(gl.CULL_FACE);
    gl.disable(gl.CULL_FACE);   // (a ribbon's winding flips as it turns)
    for (const D of doors) {
      const [nx, nz] = D.n, sx = -nz, sz = nx, q = [];
      sheet(q, (s, r) => [D.c[0] + sx * s - nx * r, D.c[1] + 0.006, D.c[2] + sz * s - nz * r], -D.hw - 1.9, D.hw + 1.9, 0, 3.8);
      gl.useProgram(POOL.p);
      gl.uniformMatrix4fv(POOL.u('uVP'), false, vp);
      gl.uniform4f(POOL.u('uC'), 0, 0, 0, D.a); gl.uniform1f(POOL.u('uHW'), D.hw); gl.uniform1f(POOL.u('uT'), t);
      gl.bindVertexArray(fvao); gl.bindBuffer(gl.ARRAY_BUFFER, fbuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(q), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.useProgram(WISP.p);
      gl.uniformMatrix4fv(WISP.u('uVP'), false, vp);
      gl.uniform3f(WISP.u('uC'), D.c[0], D.c[1], D.c[2]); gl.uniform2f(WISP.u('uN'), nx, nz);
      gl.uniform1f(WISP.u('uHW'), D.hw); gl.uniform1f(WISP.u('uHT'), D.h); gl.uniform1f(WISP.u('uT'), t);
      gl.uniform1f(WISP.u('uPx'), gl.drawingBufferHeight || 900); gl.uniform1f(WISP.u('uA'), D.a);
      gl.uniform2f(WISP.u('uRes'), (gl.drawingBufferWidth || 1600) / 2, (gl.drawingBufferHeight || 900) / 2);
      gl.uniform4f(WISP.u('uK'), 0, 0, 0, 1);
      gl.bindVertexArray(xvao);
      gl.drawArrays(gl.TRIANGLES, 0, wispN);
    }
    if (cull) gl.enable(gl.CULL_FACE);
  }
  // THE WIREFRAME, over everything drawn so far: the rooms' lines (`o.boxes`, or the room's own), struck into being
  // while the arrival runs and there after it. `o.gaps` are the ways through ([x, y, z]), which the walls' lines leave open.
  function points(vp, eye, now, o = null) {
    const R = o || room;
    if (!R) return;
    const boxes = R.boxes || (R.corners ? [R] : null);
    if (!boxes || !boxes.length) return;
    const key = JSON.stringify([boxes.map((b) => [b.corners, b.floor, b.height]), R.gaps || null, R.pieces || null]);
    if (key !== wireKey) {
      const gaps = R.gaps || (R.corners && R.north ? [[R.centre[0] + R.north[0], R.floor || 0, R.centre[2] + R.north[1]]] : []);
      const seg = wireLines(boxes, gaps, R.pieces || []), n = seg.length / 6, rib = new Float32Array(n * 6 * 8);
      // six corners a line (two triangles), each [a, b, side, end]
      const C = [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]];
      for (let i = 0; i < n; i++) for (let k = 0; k < 6; k++) rib.set([seg[i * 6], seg[i * 6 + 1], seg[i * 6 + 2], seg[i * 6 + 3], seg[i * 6 + 4], seg[i * 6 + 5], C[k][0], C[k][1]], (i * 6 + k) * 8);
      gl.bindBuffer(gl.ARRAY_BUFFER, wbuf);
      gl.bufferData(gl.ARRAY_BUFFER, rib, gl.STATIC_DRAW);
      wireKey = key; wireN = n * 6;
    }
    if (!wireN) return;
    const A = arrival(now), look = R.look || KIND_LOOK[R.kind] || KIND_LOOK.white;
    // (the strikes go on the box the eye stands in, so until the first lands they're placed again if the eye moves to
    // another: the first frame's eye can be the camera before it's put in the room, and strikes on a box you're not in
    // leave yours blank until the wireframe comes up whole)
    if (A && (arr.hitsFor !== key || (A.t < 0.5 && arr.hitBox !== boxes.indexOf(hitBoxOf(boxes, eye))))) makeHits(boxes, eye, key);
    const t = A ? A.t : 1e3;
    gl.useProgram(WIRE.p);
    gl.uniformMatrix4fv(WIRE.u('uVP'), false, vp);
    gl.uniform2f(WIRE.u('uRes'), gl.drawingBufferWidth || 1600, gl.drawingBufferHeight || 900);
    gl.uniform1f(WIRE.u('uW'), (phone ? 3.4 : 4.6) * Math.max(1, (gl.drawingBufferHeight || 900) / 900));
    gl.uniform1f(WIRE.u('uWm'), 0.03);
    gl.uniform4fv(WIRE.u('uHit'), hitU); gl.uniform1i(WIRE.u('uHitN'), A ? hitN : 0);
    gl.uniform1f(WIRE.u('uT'), t);
    { const W = warpUniforms(); gl.uniform1i(WIRE.u('uWarpN'), W.n); if (W.n) { gl.uniform4fv(WIRE.u('uWarp'), warpU); gl.uniform1fv(WIRE.u('uWarpK'), warpK); gl.uniform1f(WIRE.u('uWarpT'), W.t % 1000); } }
    gl.uniform1f(WIRE.u('uAll'), A ? Math.max(0, Math.min(1, (t - 9.5) / 1.6)) : 1);
    gl.uniform1f(WIRE.u('uA'), A ? 0.85 - 0.15 * Math.max(0, Math.min(1, (t - 9) / 4)) : 0.7);
    gl.uniform1f(WIRE.u('uDark'), look.dark || 0);
    gl.uniform1f(WIRE.u('uDim'), look.dim || 0);
    gl.uniform3fv(WIRE.u('uAcc'), accentRgb());
    // the laser look on the dark kinds only; the white Inbetween keeps its plain ribbons
    const laser = (look.dark || 0) > 0.5 ? 1 : 0;
    gl.uniform1f(WIRE.u('uLaser'), laser);
    gl.uniform1f(WIRE.u('uHalo'), laser ? 3.0 : 1.0);
    gl.uniform1f(WIRE.u('uFogK'), 0.06);
    gl.uniform1f(WIRE.u('uSpark'), phone ? 0 : 1);
    gl.uniform3fv(WIRE.u('uEye'), eye);
    const fy = boxes[0].floor || 0;
    gl.uniform1f(WIRE.u('uFloorY'), fy);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.bindVertexArray(wvao);
    // the reflection first: the same lines through the floor as through still water, faint and fading with height
    // (nothing's under the floor to hide them, so it reads as a polished floor that goes on for ever)
    const cull = gl.isEnabled(gl.CULL_FACE);
    gl.disable(gl.CULL_FACE);
    if (!phone) {
      mirrorOf(fy); multiply(vp, mirM, mirVP);
      gl.uniformMatrix4fv(WIRE.u('uVP'), false, mirVP);
      gl.uniform1f(WIRE.u('uMir'), 0.22);
      gl.drawArrays(gl.TRIANGLES, 0, wireN);
      gl.uniformMatrix4fv(WIRE.u('uVP'), false, vp);
    }
    gl.uniform1f(WIRE.u('uMir'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, wireN);
    if (cull) gl.enable(gl.CULL_FACE);
    // the strikes' particles, while there are any
    if (A && sparkN && t < 11) {
      gl.useProgram(SPARK.p);
      gl.uniformMatrix4fv(SPARK.u('uVP'), false, vp);
      gl.uniform1f(SPARK.u('uT'), t);
      gl.uniform1f(SPARK.u('uPx'), gl.drawingBufferHeight || 900);
      gl.uniform3fv(SPARK.u('uAcc'), accentRgb());
      gl.bindVertexArray(svao);
      gl.drawArrays(gl.POINTS, 0, sparkN);
    }
    if (A) heard(t, vp, eye);
    drawDome(vp, eye);
    prints(vp, now, R);
    fog(vp, R);
    air(vp, eye);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LESS);
  }
  // the floor's mirror: y reflected about the floor's height
  const mirM = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), mirVP = new Float32Array(16);
  const mirrorOf = (fy) => { mirM[13] = 2 * fy; };
  // THE PRINTS' SPARKS (PRINT_VS), one draw a print while it runs and for its motes after
  function prints(vp, now, R) {
    if (!printN || !R.prints?.length) return;
    gl.useProgram(PRINT.p);
    gl.uniformMatrix4fv(PRINT.u('uVP'), false, vp);
    gl.uniform1f(PRINT.u('uPx'), gl.drawingBufferHeight || 900);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(pvao);
    for (const p of R.prints) {
      const e = (now - p.t0) / 1000;
      if (e < 0 || e > p.dur + 3.3) continue;
      gl.uniform3f(PRINT.u('uC'), p.c[0], p.c[1], p.c[2]);
      gl.uniform1f(PRINT.u('uH'), p.h || 1.8); gl.uniform1f(PRINT.u('uD'), p.dur || 2); gl.uniform1f(PRINT.u('uE'), e); gl.uniform1f(PRINT.u('uR'), p.r || 0.55);
      gl.drawArrays(gl.POINTS, 0, printN);
    }
  }
  // the light in the air again, over the frame and a little of it, so a glow stands in front of what's by it
  function air(vp, eye) {
    if (!lightN || phone) return;
    invert(vp, inv);
    gl.useProgram(AIR.p);
    gl.uniformMatrix4fv(AIR.u('uInvVP'), false, inv);
    gl.uniform3fv(AIR.u('uEye'), eye);
    gl.uniform1f(AIR.u('uAir'), airK * 0.3);
    gl.uniform4fv(AIR.u('uLight'), lightU); gl.uniform3fv(AIR.u('uLightC'), lightC); gl.uniform1i(AIR.u('uLightN'), lightN);
    gl.disable(gl.DEPTH_TEST); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }
  // THE STRIKES: HITS of them on the room you're standing in (the box round your eye, or the nearest), on its floor,
  // walls and ceiling by their area, landing from half a second in and more and more often, the last by about nine.
  // Each streams in from somewhere out in the white round the room. Seeded, so an arrival plays the same each time.
  const hitU = new Float32Array(HITS * 4);
  let hitN = 0, sparkN = 0;
  // THE STRIKES HEARD (client/shared/spark-sfx.js): each strike's flight as makeHits laid it ({ th, fl, from, p, seed }),
  // and, played off the build's clock as it passes, a whoosh for a spark that comes near you (its pitch dropping as it
  // goes by), a splash where one lands, and the fizz of the whole room being built under them. A hundred and fifty
  // strikes would steal every voice SIREN has, so the passes go to the nearest few a second and a splash that lands
  // hard on another's heels is folded into the next, which is bigger for it.
  const flights = [];
  // (a splash is a note of the strikes' tune, spark-sfx.js TONE_TUNE: SPLASH_GAP wall seconds apart at the least, so the
  // melody plays out at a walking pace; a strike landing sooner is folded into the next note, which is bigger for it)
  const PASS_NEAR = 3.2, PASS_GAP = 0.16, SPLASH_GAP = 0.24, LEAD = 0.32;
  // (where a spark's head is at `s` of its flight: as the spark shader eases it, quickening as it comes in)
  const flightAt = (F, s) => { const e = s * s * 0.45 + s * 0.55; return [0, 1, 2].map((j) => F.from[j] + (F.p[j] - F.from[j]) * e); };
  function heard(t, vp, eye) {
    const E = globalThis.AudioEngine;
    if (!E?.playSfx || !flights.length || arr.hush || arr.waiting) return;
    if (!arr.ear) {
      // each flight's nearest to where you stand, worked out once: when (build seconds), how near, and how fast it's
      // going there (for the Doppler)
      for (const F of flights) {
        let best = Infinity, bs = 0;
        for (let k = 0; k <= 40; k++) { const q = flightAt(F, k / 40), d = Math.hypot(q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]); if (d < best) { best = d; bs = k / 40; } }
        const a = flightAt(F, Math.max(0, bs - 0.03)), b = flightAt(F, Math.min(1, bs + 0.03));
        F.near = best; F.tNear = F.th - F.fl + bs * F.fl; F.speed = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (Math.min(1, bs + 0.03) - Math.max(0, bs - 0.03) || 1) / F.fl;
        F.passed = F.landed = false;
      }
      arr.ear = { last: t, pass: -9, splash: -9, owed: 0, bed: false, note: 0 };
    }
    const S = arr.ear, t0 = S.last;
    S.last = t;
    if (t < t0) return;
    // the room's fizz, once, under the strikes as they come thick and fast
    if (!S.bed && t > 0.4) { S.bed = true; E.playSfx(sparkShimmer({ dur: 8.6 * ARRIVAL_PACE, rise: 1, gain: 0.7, seed: 77 }), 0.8); }
    // (the lead is in wall seconds, so the whoosh's peak lands on the spark's nearest at any pace)
    const leadB = LEAD / ARRIVAL_PACE;
    for (const F of flights) {
      if (!F.passed && F.near < PASS_NEAR && F.tNear - leadB <= t) {
        F.passed = true;
        if (F.tNear - leadB < t0 - 0.25 || t - S.pass < PASS_GAP) continue;
        S.pass = t;
        const close = 1 - F.near / PASS_NEAR, c = flightAt(F, Math.max(0, (F.tNear - F.th + F.fl) / F.fl - 0.12)), d = F.p;
        const e0 = earOf(vp, eye, c), e1 = earOf(vp, eye, d);
        E.playSfx(sparkPass({ lead: LEAD, close, doppler: Math.min(0.32, 0.06 + F.speed / 70), pan0: e0.pan, pan1: e1.pan, seed: F.seed }), 0.45 + 0.55 * close);
      }
      if (!F.landed && F.th <= t) {
        F.landed = true;
        if (F.th < t0 - 0.25) continue;
        // the last strike to land closes the tune on A, however many notes were folded on the way
        if (!S.closed && flights.every((G) => G.landed)) {
          S.closed = true;
          const e = earOf(vp, eye, F.p);
          E.playSfx(sparkSplash({ pan: e.pan, seed: F.seed, final: true }), 1);
          continue;
        }
        if (t - S.splash < SPLASH_GAP / ARRIVAL_PACE) { S.owed++; continue; }
        S.splash = t;
        const e = earOf(vp, eye, F.p), size = Math.min(1, 0.25 + 0.2 * S.owed);
        S.owed = 0;
        E.playSfx(sparkSplash({ size, pan: e.pan, seed: F.seed, note: toneNote(S.note++) }), Math.min(1, 1.6 / (1 + e.dist * 0.35)) * (e.behind ? 0.7 : 1));
      }
    }
  }
  const boxMid = (b) => [(b.corners[0][0] + b.corners[2][0]) / 2, (b.corners[0][1] + b.corners[2][1]) / 2];
  // the box the eye stands in, or the nearest
  function hitBoxOf(boxes, eye) {
    const inside = (b) => { const [c0, c1, c2, c3] = b.corners; let w = 0; for (const [p, q] of [[c0, c1], [c1, c2], [c2, c3], [c3, c0]]) w += Math.sign((q[0] - p[0]) * (eye[2] - p[1]) - (q[1] - p[1]) * (eye[0] - p[0])); return Math.abs(w) === 4; };
    const dist = (b) => { const m = boxMid(b); return Math.hypot(m[0] - eye[0], m[1] - eye[2]); };
    return boxes.find(inside) || boxes.slice().sort((a, b) => dist(a) - dist(b))[0];
  }
  function makeHits(boxes, eye, key) {
    arr.hitsFor = key;
    flights.length = 0; arr.ear = null;
    let s = 0x5eed1;
    const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const mid = boxMid;
    const B = hitBoxOf(boxes, eye); arr.hitBox = boxes.indexOf(B);
    const [c0, c1, c2, c3] = B.corners, y0 = B.floor || 0, H = B.height || 3;
    const at = (u, v, y) => [(c0[0] * (1 - u) + c1[0] * u) * (1 - v) + (c3[0] * (1 - u) + c2[0] * u) * v, y, (c0[1] * (1 - u) + c1[1] * u) * (1 - v) + (c3[1] * (1 - u) + c2[1] * u) * v];
    const W = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), D = Math.hypot(c3[0] - c0[0], c3[1] - c0[1]), m = mid(B), ctr = [m[0], y0 + H / 2, m[1]];
    const faces = [[W * D, 'floor'], [W * D, 'ceil'], [W * H, 0], [D * H, 1], [W * H, 2], [D * H, 3]], tot = faces.reduce((a, f) => a + f[0], 0);
    const TRAIL = 6, BURST = 16, data = new Float32Array(HITS * (TRAIL + BURST) * 11);
    let q = 0;
    for (let i = 0; i < HITS; i++) {
      let pick = rnd() * tot, f = 0;
      while (f < faces.length - 1 && pick > faces[f][0]) pick -= faces[f++][0];
      const u = rnd(), v = rnd(), side = faces[f][1];
      let p, nIn;
      if (side === 'floor') { p = at(u, v, y0); nIn = [0, 1, 0]; }
      else if (side === 'ceil') { p = at(u, v, y0 + H); nIn = [0, -1, 0]; }
      else {
        const E = [[[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 1], [0, 1]], [[0, 1], [0, 0]]][side], uu = E[0][0] + (E[1][0] - E[0][0]) * u, vv = E[0][1] + (E[1][1] - E[0][1]) * u;
        p = at(uu, vv, y0 + v * H);
        const l = Math.hypot(ctr[0] - p[0], ctr[2] - p[2]) || 1; nIn = [(ctr[0] - p[0]) / l, 0, (ctr[2] - p[2]) / l];
      }
      const th = 0.5 + 8.5 * Math.pow((i + rnd() * 0.8) / HITS, 0.62), fl = 0.7 + 0.6 * rnd(), rr = rnd();
      hitU.set([p[0], p[1], p[2], th], i * 4);
      // from far off in the white round the room
      const az = rnd() * Math.PI * 2, el = (rnd() - 0.3) * 1.2, dist = 8 + 7 * rnd();
      const from = [ctr[0] + Math.cos(az) * Math.cos(el) * dist, ctr[1] + Math.sin(el) * dist, ctr[2] + Math.sin(az) * Math.cos(el) * dist];
      for (let k = 0; k < TRAIL; k++) { data.set([...from, ...p, th, fl, k * 0.022, rr, 0], q * 11); q++; }
      flights.push({ th, fl, from, p, seed: (i * 2654435761) >>> 0 });
      for (let k = 0; k < BURST; k++) {
        const r = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], vel = [0, 1, 2].map((j) => (nIn[j] * 1.1 + r[j] * 2.2) * (0.9 + 1.1 * rnd()));
        data.set([...vel, ...p, th, 0, 0, rnd(), 1], q * 11); q++;
      }
    }
    hitN = HITS; sparkN = q;
    gl.bindBuffer(gl.ARRAY_BUFFER, sbuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }
  function dispose() {
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey);
    gl.deleteBuffer(buf); gl.deleteVertexArray(vao); gl.deleteVertexArray(empty); gl.deleteBuffer(wbuf); gl.deleteVertexArray(wvao); gl.deleteBuffer(sbuf); gl.deleteVertexArray(svao); gl.deleteBuffer(obuf); gl.deleteVertexArray(ovao); gl.deleteBuffer(vbuf); gl.deleteVertexArray(vvao);
    gl.deleteProgram(FIELD.p); gl.deleteProgram(AIR.p); gl.deleteProgram(PRINT.p); gl.deleteBuffer(pbuf); gl.deleteVertexArray(pvao); gl.deleteProgram(FLOOR.p); gl.deleteProgram(WIRE.p); gl.deleteProgram(SPARK.p); gl.deleteProgram(OCC.p);
  }
  return { setRoom, step, field, veil, occlude, floor, arrive, arrival, points, dispose, get arriving() { return !!arr; }, PRINT_H };
}
