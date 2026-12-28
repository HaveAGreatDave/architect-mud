// client/game/js/panels/gl/trip-space-glsl.js
//
// THE SHADERS FOR THE PLACES A DISSOCIATIVE PUTS YOU (panels/trip-space.js, client/shared/trip-space.js). One program a
// kind, compiled when that place is about to be drawn and not before: a full-screen triangle that marches a small
// distance field. Nothing here touches GLASS, and nobody who hasn't taken one ever compiles any of it.
//
// Each kind is one block of GLSL with the same three functions, and `HEAD` and `TAIL` are the rest:
//
//   vec2 space(vec3 p)                       how far off the nearest surface is, and which one it is
//   vec3 skin(vec3 p, vec3 n, float m, out float wet)   that surface's colour, and how much it mirrors your room
//   vec3 air(vec3 rd)                        what's past everything
//   #define FOG, FAR, SOFT, AMB              how fast the air takes over, how far to march, how careful to be, how light
//                                            it is by itself. `INK 0.0` for one whose distances jump about: no line round it
//
// ⚠ `shape()` IS CALLED FROM THREE PLACES AND NO MORE: the march, the shadow and one loop that finds the normal and the
// crease together. D3D pastes a function in at every call, and a big one called five times took the GPU process down
// (memory: reference_d3d_shader_inline_crash). `ZERO` keeps it from unrolling that loop into five more.
// ⚠ NO FLICKER. Everything that changes with `uT` is a slow slide or a breath under half a hertz, and with motion turned
// down the page runs `uT` at a seventh of its speed.
import { FUNNEL, HUM_WAVE } from '../../../../shared/trip-space.js';

const f = (n) => (Number.isInteger(n) ? n + '.0' : String(n));

export const TRIP_VS = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); gl_Position = vec4(p, 0.0, 1.0); }`;

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uEye;
uniform mat3 uCam;       // right, up, forward
uniform float uFov;      // tan of half the upright field of view
uniform float uT, uVeil, uSeed, uLit, uInk, uOver;   // uLit: how much of the place there is yet; uOver: the picture in front of all of it
uniform vec3 uVeilCol;
uniform vec4 uWin;       // your room's picture: its middle, and half its height
uniform float uEdge;     // how soft its edge is, as a share of its half height: nothing at all while it fills the view
uniform vec3 uWinA;      // its shape (width over height), how bright, how much there is of it
uniform sampler2D uPic;
uniform vec3 uTint;
uniform vec4 uGate[3];   // the ways out: x, z, how much of it shows, a seed
uniform vec4 uFig;       // the one that's there with you: where, and whether
out vec4 outC;
#define ZERO min(int(uT), 0)
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), g = fract(p); g = g * g * (3.0 - 2.0 * g);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), g.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), g.x), g.y);
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.03 + 7.1) * 0.3 + noise(p * 4.1 + 3.7) * 0.15; }
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float rod(vec3 p, vec3 a, vec3 b, float r) { vec3 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r; }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
vec2 near(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
`;

const TAIL = `
// somebody the size of a person, with no front to them
float still(vec3 p) {
  p -= uFig.xyz;
  float off = length(p - vec3(0.0, 0.9, 0.0)) - 1.15;
  if (off > 0.6) return off;
  // stood square on to wherever you are, arms down, weight on one leg
  vec2 to = normalize(uEye.xz - uFig.xz + 1e-4); vec3 q = vec3(dot(p.xz, vec2(to.y, -to.x)), p.y, dot(p.xz, to));
  float d = length((q - vec3(0.0, 1.2, 0.0)) / vec3(0.2, 0.33, 0.125)) - 1.0; d *= 0.12;
  d = smin(d, rod(q, vec3(-0.17, 1.42, 0.0), vec3(0.17, 1.4, 0.0), 0.065), 0.1);
  d = smin(d, length((q - vec3(0.01, 0.95, 0.0)) / vec3(0.17, 0.15, 0.12)) * 0.12 - 0.12, 0.1);
  d = smin(d, min(rod(q, vec3(-0.09, 0.9, 0.0), vec3(-0.12, 0.05, 0.02), 0.072 + 0.03 * q.y), rod(q, vec3(0.09, 0.9, 0.0), vec3(0.13, 0.05, 0.06), 0.07 + 0.03 * q.y)), 0.06);
  d = smin(d, min(rod(q, vec3(-0.22, 1.38, 0.0), vec3(-0.27, 0.78, 0.04), 0.047), rod(q, vec3(0.22, 1.36, 0.0), vec3(0.26, 0.77, 0.05), 0.047)), 0.05);
  d = smin(d, rod(q, vec3(0.0, 1.42, 0.0), vec3(0.0, 1.55, 0.01), 0.052), 0.06);
  return smin(d, (length((q - vec3(0.012, 1.67, 0.015)) / vec3(0.085, 0.118, 0.1)) - 1.0) * 0.085, 0.04) * 0.85;
}
vec2 shape(vec3 p) {
  vec2 h = space(p);
  if (uFig.w > 0.0) h = near(h, vec2(still(p), 9.0));
  return h;
}
vec3 pic(vec2 uv, float lod) { return textureLod(uPic, clamp(uv, 0.004, 0.996), lod).rgb; }
// your room, along a ray: how far off, and where on the picture
bool window(vec3 ro, vec3 rd, out float t, out vec2 uv) {
  t = 1e6; uv = vec2(0.0);
  if (uWinA.z <= 0.0 || abs(rd.z) < 1e-4) return false;
  float k = (uWin.z - ro.z) / rd.z;
  if (k < 0.0) return false;
  vec2 q = ((ro + rd * k).xy - uWin.xy) / vec2(uWin.w * uWinA.x, uWin.w);
  if (max(abs(q.x), abs(q.y)) > 1.0) return false;
  t = k; uv = q * 0.5 + 0.5;
  return true;
}
void main() {
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  vec3 rd = normalize(uCam * vec3(uv * uFov, 1.0)), ro = uEye;
  float px = uFov * 2.0 / uRes.y;
  float t = 0.03, was = 1e3, wasM = 0.0, m = -1.0, ink = 0.0;
  for (int i = ZERO; i < STEPS; i++) {
    vec2 h = shape(ro + rd * t);
    if (h.x < 0.0012 * t + 0.0006) { m = h.y; break; }
    // THE LINE ROUND A THING: the ray came within a line's width of it and is on its way past
    // (7 is a cell's edge, how far it is to the next lot of things, and there's nothing there to draw round)
    if (INK * uInk > 0.0 && h.x > was && wasM < 6.5 && was < px * uInk * t && t < FAR * 0.35) { ink = 1.0; m = 8.0; break; }
    was = h.x; wasM = h.y;
    t += h.x * SOFT;
    if (t > FAR) break;
  }
  float tw; vec2 wuv;
  bool seen = window(ro, rd, tw, wuv);
  vec3 lamp = pic(vec2(0.5, 0.5), 7.0) * uWinA.y;
  vec3 far = air(rd), col = far;
  float ends = t;
  if (m >= 0.0 && !(seen && tw < t)) {
    vec3 p = ro + rd * t, n = vec3(0.0), nn = vec3(0.0, 1.0, 0.0);
    float crease = 1.0;
    for (int i = ZERO; i < 5; i++) {
      if (i == 4) nn = normalize(n);
      vec3 k = i < 4 ? 0.57735 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0) : nn;
      float e = i < 4 ? 0.0015 + 0.0009 * t : 0.32, d = shape(p + k * e).x;
      if (i < 4) n += k * d; else crease = clamp(d / e, 0.0, 1.0);
    }
    float wet = 0.0;
    vec3 base = m > 8.5 ? vec3(0.035, 0.035, 0.045) : skin(p, nn, m, wet);
    // what light there is comes from your room, so it's warm and it's a long way off
    vec3 L = uWin.xyz + vec3(0.0, 0.0, 0.25) - p;
    float ld = length(L); L /= ld;
    float lit = max(dot(nn, L), 0.0), sh = 1.0;
    if (lit > 0.01) {
      // each pixel starts at its own distance, always the same one: all starting level, the steps showed as rings
      float g = hash(gl_FragCoord.yx + 3.0), s = 0.06 + 0.12 * g;
      for (int i = ZERO; i < SHADE; i++) {
        float d = shape(p + nn * 0.02 + L * s).x;
        sh = min(sh, 9.0 * d / s);
        s += clamp(d * (0.55 + 0.35 * g), 0.07, 1.6);
        if (sh < 0.02 || s > min(ld, 22.0)) break;
      }
      sh = smoothstep(0.0, 1.0, sh);
    }
    float fall = uWinA.z / (1.0 + ld * ld * 0.0035);
    float key = lit, top = 0.5 + 0.5 * nn.y;
    // in the comic look the light comes in flat steps, as it does in the street
    if (uInk > 0.0) { key = mix(key, floor(key * 4.0 + 0.5) / 4.0, 0.75); top = mix(top, floor(top * 3.0 + 0.5) / 3.0, 0.6); }
    key *= sh * fall;   // (after the steps: stepped, the shadow's soft edge came out as wood grain and the light's as rings)
    col = base * (uTint * AMB * mix(0.35, 1.0, top) * mix(0.35, 1.0, crease) + lamp * key * 2.6 + vec3(1.0, 0.93, 0.84) * key * 0.5);
    // and lies along the floor toward you
    if (wet > 0.0) {
      vec3 r = reflect(rd, nn); float rt; vec2 ruv;
      if (window(p, r, rt, ruv)) col += pic(ruv, clamp(1.0 + rt * 0.22, 1.0, 6.5)) * wet * uWinA.y * uWinA.z * (0.35 + 0.65 * pow(1.0 - max(dot(-rd, nn), 0.0), 3.0)) * sh;
    }
    if (ink > 0.0) col *= 0.12;
    // your own edge of it: the rim's own light keeps a dark thing off a dark sky
    col += uTint * 0.05 * pow(1.0 - max(dot(-rd, nn), 0.0), 3.0) * crease;
    if (m > 8.5) col += uTint * 0.05 * pow(1.0 - max(dot(-rd, nn), 0.0), 2.0);
    float fog = 1.0 - exp(-pow(t * FOG, 1.35));
    col = mix(col, far, fog);
  } else ends = FAR;
  col *= uLit;
  if (seen && (uOver > 0.0 || tw < (m >= 0.0 ? t : 1e6))) {
    vec2 q = abs(wuv * 2.0 - 1.0);
    float k = smoothstep(0.0, uEdge, 1.0 - q.x) * smoothstep(0.0, uEdge, 1.0 - q.y);
    // undone here, what the last lines do to everything: filling the view, it's the frame you were just looking at
    vec3 w = pic(wuv, 0.0); w /= max(1.0 - 0.28 * max(max(w.r, w.g), w.b), 0.3);
    k *= tw < (m >= 0.0 ? t : 1e6) ? 1.0 : uOver;
    col = mix(col, w * uWinA.y, k * uWinA.z);
    ends = min(ends, tw);
  }
  // the glow round it, and the seams that are the ways out
  if (uWinA.z > 0.0) {
    vec3 d = uWin.xyz - ro; float k = max(dot(d, rd), 0.0);
    float off = length(d - rd * min(k, ends)) / (uWin.w * 2.2 + 0.03 * k);
    col += lamp * uLit * uWinA.z * 0.16 * exp(-off * 1.6) * step(0.001, k) * smoothstep(1.0, 5.0, length(d));
  }
  for (int i = ZERO; i < 3; i++) {
    if (uGate[i].z <= 0.0) continue;
    vec2 g = uGate[i].xy - ro.xz, dir = normalize(rd.xz + 1e-5);
    float along = dot(g, dir), side = abs(g.x * dir.y - g.y * dir.x), dist = along / max(length(rd.xz), 0.05);
    if (along < 0.0 || dist > ends + 1.5) continue;
    float y = ro.y + rd.y * dist, thin = 0.10 + 0.05 * sin(y * 1.3 + uT * 0.35 + uGate[i].w * 6.0);
    float seam = exp(-pow(side / thin, 2.0) * 0.5) + 0.22 * exp(-side * 1.9);
    col += (uTint * 0.6 + 0.4) * seam * uGate[i].z * 0.5 * exp(-abs(y - 1.5 - ro.y + 1.6) * 0.42);
  }
  col = col / (1.0 + max(max(col.r, col.g), col.b) * 0.28);
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  col = mix(col, uVeilCol, uVeil);
  // a dark this smooth bands on an 8-bit screen without a little grain. It doesn't move
  col += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
  outC = vec4(col, 1.0);
}`;

// Every colour below is light, not paint: `skin` is linear, and small.
const KINDS = {
  // THE GREY FUNNEL: the inside of a pipe with no end to it, going past you while you stay where you are
  funnel: `
#define FOG 0.021
#define FAR 95.0
#define SOFT 0.85
#define AMB 0.32
vec2 space(vec3 p) {
  float y = p.y + ${f(FUNNEL.slope)} * p.z - ${f(FUNNEL.r)};
  float a = atan(p.x, -y), r = length(vec2(p.x, y)), side = smoothstep(0.7, 2.0, abs(a));
  float swallow = 0.32 * side * sin(p.z * 0.31 - uT * 0.42 + uSeed) + 0.5 * side * smoothstep(0.0, 40.0, p.z);
  float rib = 0.045 * smoothstep(0.72, 1.0, sin(p.z * 1.45 - uT * 1.5));
  return vec2(${f(FUNNEL.r)} + swallow + rib - r, 0.0);
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  float y = p.y + ${f(FUNNEL.slope)} * p.z - ${f(FUNNEL.r)}, a = atan(p.x, -y);
  float run = noise(vec2(a * 9.0, p.z * 0.22 - uT * 1.4)), fine = noise(vec2(a * 34.0, p.z * 0.5 - uT * 2.6));
  wet = 0.35;
  return vec3(0.34, 0.35, 0.37) * (0.62 + 0.45 * run + 0.16 * fine);
}
vec3 air(vec3 rd) { return uTint * mix(0.012, 0.11, smoothstep(0.35, -0.75, rd.z)); }`,

  // THE FAR END: an ordinary corridor, and your room is all of the far end of it
  farend: `
#define FOG 0.014
#define FAR 110.0
#define SOFT 0.95
#define AMB 0.34
vec2 space(vec3 p) {
  float z = mod(p.z, 5.0) - 2.5, id = floor(p.z / 5.0);
  float side = 2.15 - abs(p.x), d = min(side, min(p.y, 2.9 - p.y));
  // a frame round the way through, and a shut door in the wall between each pair
  float frame = max(abs(z) - 0.07, min(2.02 - abs(p.x), 2.78 - p.y));
  vec3 q = vec3(abs(p.x) - 2.15, p.y - 1.05, abs(z) - 2.5);
  float leaf = box(q, vec3(0.05, 1.05, 0.46), 0.01);
  float knob = length(q - vec3(-0.09, 0.0, -0.36)) - 0.035;
  vec2 h = vec2(d, p.y < 0.012 ? 0.0 : 1.0);
  h = near(h, vec2(frame, 2.0));
  h = near(h, vec2(leaf, 3.0));
  return near(h, vec2(knob, 4.0));
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.0;
  if (m < 0.5) { wet = 0.55; vec2 c = step(0.5, fract(p.xz * 0.5)); return mix(vec3(0.10, 0.11, 0.09), vec3(0.19, 0.20, 0.16), abs(c.x - c.y)) * (0.8 + 0.3 * noise(p.xz * 6.0)); }
  if (m < 1.5) { float dado = step(p.y, 1.05); return mix(vec3(0.44, 0.42, 0.33), vec3(0.17, 0.22, 0.19), dado) * (0.8 + 0.28 * fbm(p.yz * 1.7)); }
  if (m < 2.5) return vec3(0.13, 0.12, 0.10);
  if (m < 3.5) return vec3(0.21, 0.13, 0.09) * (0.75 + 0.4 * noise(vec2(p.z * 22.0, p.y * 1.4)));
  wet = 0.4;
  return vec3(0.4, 0.33, 0.18);
}
vec3 air(vec3 rd) { return uTint * 0.008; }`,

  // THE BACK OF THE ROOM: rows of empty seats between you and yourself, getting on with it at the front
  back: `
#define FOG 0.022
#define FAR 70.0
#define SOFT 0.9
#define AMB 0.42
vec2 space(vec3 p) {
  vec2 h = vec2(p.y, 0.0);
  float drape = 9.0 - abs(p.x) - 0.16 * sin(p.z * 5.2) - 0.03 * sin(p.z * 13.0 + 1.0);
  h = near(h, vec2(drape * 0.6, 1.0));
  h = near(h, vec2(6.2 - p.y + 0.35 * abs(sin(p.z * 0.42)), 2.0));
  float aisle = 1.05 - abs(p.x);
  float rows = max(p.z + 1.4, aisle);
  if (rows < 0.9) {
    float row = floor(p.z / 1.2);
    vec3 q = p; q.z = mod(p.z, 1.2) - 0.6; q.x = mod(p.x + 0.31 * mod(row, 2.0), 0.66) - 0.33;
    float back = box(q - vec3(0.0, 0.72, 0.16 + 0.10 * (q.y - 0.4)), vec3(0.27, 0.36, 0.055), 0.05);
    float pan = box(q - vec3(0.0, 0.43, -0.03), vec3(0.26, 0.06, 0.2), 0.05);
    float arm = box(vec3(abs(q.x) - 0.33, q.y - 0.32, q.z), vec3(0.022, 0.32, 0.2), 0.02);
    float s = min(min(back, pan), arm);
    h = near(h, vec2(max(s, rows), s == arm ? 4.0 : 3.0));
  } else h = near(h, vec2(rows - 0.5, 3.0));
  return h;
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.0;
  if (m < 0.5) { wet = 0.12; return vec3(0.17, 0.05, 0.05) * (0.7 + 0.5 * fbm(p.xz * 3.0)); }
  if (m < 1.5) return vec3(0.30, 0.04, 0.05) * (0.6 + 0.6 * smoothstep(-1.0, 1.0, sin(p.z * 5.2)));
  if (m < 2.5) return vec3(0.09, 0.07, 0.07);
  if (m < 3.5) return vec3(0.40, 0.07, 0.07) * (0.75 + 0.35 * noise(p.xy * 18.0));
  return vec3(0.09, 0.06, 0.05);
}
vec3 air(vec3 rd) { return uTint * 0.01; }`,

  // THE SLOW CONTINENTS: no floor, and masses the size of countries going past each other
  continents: `
#define FOG 0.0052
#define FAR 340.0
#define SOFT 0.75
#define AMB 0.8
vec2 space(vec3 p) {
  vec2 id = floor((p.xz + 48.0) / 96.0), q = mod(p.xz + 48.0, 96.0) - 48.0;
  float edge = 48.0 - max(abs(q.x), abs(q.y)) + 1.2;
  if (dot(id, id) < 0.5) return vec2(edge, 0.0);
  float a = hash(id + uSeed), b = hash(id + 17.3), c = hash(id + 41.9);
  // neighbours go opposite ways, and it takes a minute to see that they have
  vec3 at = vec3(9.0 * sin(uT * 0.05 + a * 6.3) * (mod(id.y, 2.0) < 0.5 ? 1.0 : -1.0), (b - 0.55) * 74.0 + 2.0 * sin(uT * 0.06 + b * 9.0), 7.0 * sin(uT * 0.035 + c * 6.3));
  vec3 r = vec3(q.x, p.y, q.y) - at;
  if (r.y > 14.0) return vec2(min(r.y - 9.0, edge), 0.0);
  float wide = 23.0 + 9.0 * a, deep = 13.0 + 13.0 * c, ang = atan(r.z, r.x);
  // the coast goes in and out, and what's under it hangs down in roots, each to its own length
  float coast = 5.5 * (noise(r.xz * 0.07 + id * 9.0) - 0.4) + 2.2 * noise(r.xz * 0.24 + id * 3.0) + 0.8 * noise(r.xz * 0.8);
  float root = 5.0 * noise(r.xz * 0.17 + id * 5.0) + 2.6 * noise(r.xz * 0.5 + 4.0);
  float flat1 = length(r.xz) - wide + coast, down = clamp(-r.y / deep, 0.0, 1.0);
  float side = flat1 + wide * 0.86 * pow(down, 1.5) + root * down;
  float hills = 1.6 * noise(r.xz * 0.13 + id) + 0.5 * noise(r.xz * 0.6);
  float d = max(side * 0.62, max(r.y - hills, -r.y - deep) * 0.8);
  d = max(d, 9.0 - length(p - uEye));
  return vec2(min(d, edge), 0.0);
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.0;
  float up = smoothstep(0.45, 0.85, n.y), strata = noise(vec2(p.y * 0.9 + 1.4 * noise(p.xz * 0.06), 0.5));
  vec3 rock = mix(vec3(0.13, 0.17, 0.27), vec3(0.36, 0.33, 0.42), strata), top = mix(vec3(0.17, 0.25, 0.24), vec3(0.44, 0.45, 0.38), fbm(p.xz * 0.11));
  // somebody lives on them. It's how you can tell the size
  vec2 c = floor(p.xz * 0.62), f = fract(p.xz * 0.62) - 0.5; float town = smoothstep(0.55, 0.75, noise(p.xz * 0.06 + 3.0));
  float lamp = smoothstep(0.17, 0.05, length(f + (vec2(hash(c), hash(c + 9.0)) - 0.5) * 0.6)) * step(0.62, hash(c + 21.0)) * town;
  return mix(rock, top, up) + vec3(9.0, 5.6, 2.6) * lamp * up;
}
vec3 air(vec3 rd) { float k = rd.y * 0.5 + 0.5; vec3 c = mix(vec3(0.010, 0.022, 0.040), vec3(0.075, 0.115, 0.15), smoothstep(0.25, 0.75, k)); return mix(c, vec3(0.10, 0.08, 0.13), smoothstep(0.7, 1.0, k)) * uTint; }`,

  // THE HUM: one note with everything else stood round it in rings, smaller than it is
  hum: `
#define FOG 0.019
#define FAR 80.0
#define SOFT 0.8
#define AMB 0.45
vec2 space(vec3 p) {
  float r = length(p.xz), wave = ${f(HUM_WAVE.amp)} * sin(r * ${f(HUM_WAVE.k)} - uT * ${f(HUM_WAVE.w)});
  vec2 h = vec2((p.y - wave) * 0.85, 0.0);
  float ring = floor(r / 3.4), rr = r - (ring + 0.5) * 3.4;
  h = near(h, vec2(length(vec2(rr, p.y - wave)) - 0.045, 1.0));
  if (ring > 0.5) {
    // what's stood on them: houses and blocks and masts, ankle high near you and no taller than you far off
    float n = 5.0 + ring * 5.0, step1 = 6.28318 / n, a = atan(p.z, p.x) + ring * 1.7, id = floor(a / step1), g = (a - (id + 0.5) * step1) * r;
    vec2 k = vec2(id, ring) + uSeed; float s = hash(k), w = hash(k + 5.1), tall = (0.16 + 0.75 * s * s) * (0.5 + 0.16 * ring);
    vec3 q = vec3(rr, p.y - wave, g); q.xz *= turn(w * 0.9 - 0.45);
    float room = min(0.5 * step1 * r - abs(g), 1.7 - abs(rr)) + 0.25, d;
    if (w < 0.55) { float roof = q.y - tall * 0.8 + abs(q.x) * 0.75; d = max(box(q - vec3(0.0, tall * 0.5, 0.0), vec3(0.17 + 0.1 * w, tall * 0.5, 0.22), 0.01), roof * 0.8); }
    else if (w < 0.85) d = box(q - vec3(0.0, tall * 0.6, 0.0), vec3(0.13, tall * 0.6, 0.13), 0.01);
    else d = rod(q, vec3(0.0), vec3(0.0, tall * 1.9, 0.0), 0.02);
    h = near(h, vec2(min(d, room), d < room ? 2.0 : 7.0));
  }
  return h;
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.0;
  float r = length(p.xz), band = 0.5 + 0.5 * sin(r * ${f(HUM_WAVE.k)} - uT * ${f(HUM_WAVE.w)});
  if (m < 0.5) { wet = 0.5; return vec3(0.12, 0.11, 0.17) * (0.55 + 0.75 * smoothstep(0.35, 0.95, band)); }
  if (m < 1.5) return vec3(1.5, 1.35, 1.9);
  return mix(vec3(0.42, 0.40, 0.50), vec3(0.62, 0.55, 0.50), hash(floor(p.xz * 0.7)));
}
vec3 air(vec3 rd) { float a = 0.5 + 0.5 * sin(rd.y * 46.0 - uT * ${f(HUM_WAVE.w)}); return uTint * (0.02 + 0.05 * exp(-abs(rd.y) * 5.0) * a); }`,

  // THE INVENTORY: what you're made of, laid out on a long clean table and counted
  inventory: `
#define FOG 0.018
#define FAR 90.0
#define SOFT 0.85
#define AMB 0.62
float part(vec3 q, float w, float s) {
  if (w < 0.17) return length(q - vec3(0.0, 0.11, 0.0)) - 0.11;
  if (w < 0.34) return rod(q, vec3(-0.2, 0.05, 0.02), vec3(0.2, 0.05, -0.02), 0.045 + 0.02 * s);
  if (w < 0.5) return length(vec2(length(q.xz) - 0.13, q.y - 0.045)) - 0.045;
  if (w < 0.66) { vec3 k = q - vec3(0.0, 0.05, 0.0); return smin(length(k - vec3(0.09, 0.0, 0.0)) - 0.075, length(k + vec3(0.09, 0.0, 0.0)) - 0.075, 0.1); }
  if (w < 0.82) {   // a hand, palm up
    float d = box(q - vec3(0.0, 0.035, 0.06), vec3(0.075, 0.03, 0.085), 0.03);
    vec3 k = q; k.x = abs(mod(q.x + 0.02, 0.04) - 0.02); float fing = max(rod(vec3(k.x, q.y, q.z), vec3(0.0, 0.045, -0.02), vec3(0.0, 0.07, -0.15 + 1.6 * q.x * q.x), 0.014), abs(q.x) - 0.075);
    return smin(min(d, rod(q, vec3(0.07, 0.04, 0.07), vec3(0.14, 0.06, 0.0), 0.017)), fing, 0.02);
  }
  return rod(q, vec3(0.0, 0.0, 0.0), vec3(0.02, 0.24, 0.0), 0.05 - 0.09 * q.y);
}
vec2 space(vec3 p) {
  vec2 h = vec2(p.y, 0.0);
  float id = floor((p.x + 4.0) / 8.0), x = mod(p.x + 4.0, 8.0) - 4.0;
  h = near(h, vec2(box(vec3(x, p.y - 0.9, 0.0), vec3(1.35, 0.045, 4.0), 0.02), 1.0));
  float z = mod(p.z, 4.0) - 2.0;
  h = near(h, vec2(box(vec3(abs(x) - 1.1, p.y - 0.43, z), vec3(0.035, 0.43, 0.035), 0.01), 2.0));
  h = near(h, vec2(box(vec3(x, p.y - 3.3, 0.0), vec3(0.16, 0.03, 4.0), 0.02), 3.0));
  if (p.y > 0.7 && p.y < 1.5 && abs(x) < 1.7) {
    vec2 g = floor(vec2(x / 0.62, p.z / 0.7)); vec3 q = vec3(x - (g.x + 0.5) * 0.62, p.y - 0.945, p.z - (g.y + 0.5) * 0.7);
    float cell = min(0.31 - abs(q.x), 0.35 - abs(q.z)) + 0.05;
    if (abs(g.x + 0.5) < 2.0) {
      // the same order on every table: whose they are is the only difference
      float w = hash(g), s = hash(g + 11.0);
      q.xz *= turn((s - 0.5) * 0.5);
      float d = part(q, w, s);
      h = near(h, vec2(min(d * 0.85, cell), d * 0.85 < cell ? 4.0 : 7.0));
    }
  } else if (p.y > 1.5) h.x = min(h.x, max(p.y - 1.42, 0.05));
  return h;
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.0;
  float x = mod(p.x + 4.0, 8.0) - 4.0, pool = exp(-x * x * 0.32);
  if (m < 0.5) { wet = 0.3; return vec3(0.16, 0.18, 0.19) * (0.25 + 1.2 * pool); }
  if (m < 1.5) { wet = 0.35; vec2 g = abs(fract(vec2(x / 0.62, p.z / 0.7)) - 0.5); return vec3(0.95, 1.0, 1.0) * (n.y > 0.5 ? 1.35 - 0.5 * smoothstep(0.488, 0.496, max(g.x, g.y)) : 0.3); }
  if (m < 2.5) return vec3(0.3, 0.32, 0.33);
  if (m < 3.5) return vec3(4.2, 4.6, 4.6);
  float k = hash(floor(vec2(x / 0.62, p.z / 0.7)) + 3.0);
  return mix(mix(vec3(0.95, 0.62, 0.50), vec3(0.80, 0.34, 0.30), smoothstep(0.35, 0.75, k)), vec3(1.05, 0.95, 0.78), step(0.75, k)) * (0.45 + 0.9 * max(n.y, 0.0));
}
vec3 air(vec3 rd) { return uTint * 0.012; }`,

  // THE CAREFUL DISMANTLING: heaps, each of one sort of thing, and something setting more down
  piles: `
#define FOG 0.02
#define FAR 80.0
#define SOFT 0.8
#define AMB 0.55
#define INK 0.0
float heap(vec3 q, vec2 id) {
  float s = hash(id + uSeed), tall = 0.9 + 1.3 * hash(id + 2.7), wide = 1.4 + 1.2 * s;
  if (length(q.xz) > wide) return max(max(length(q.xz) - wide, q.y - tall), 0.1);   // (nothing's set down that far out)
  float cone = (q.y - tall * (1.0 - smoothstep(0.0, 1.0, length(q.xz) / wide))) * 0.62;
  if (cone > 0.5) return cone - 0.2;
  float g = 0.24 + 0.12 * hash(id + 9.0); vec3 c = floor(q / g), k = q - (c + 0.5) * g, mid = (c + 0.5) * g;
  float in1 = mid.y - tall * (1.0 - smoothstep(0.0, 1.0, length(mid.xz) / wide));
  float cell = 0.5 * g - max(abs(k.x), max(abs(k.y), abs(k.z))) + 0.03;
  if (in1 > 0.0 || mid.y < 0.0) return max(min(cell, 0.5), cone * 0.5);
  float a = hash(c.xz + c.y * 7.0 + id), w = hash(id + 31.0);
  k.xz *= turn(a * 6.3); k.xy *= turn((a - 0.5) * 0.9);
  float d = w < 0.34 ? length(k) - g * 0.44 : w < 0.67 ? box(k, vec3(g * 0.36), 0.015) : rod(k, vec3(-g * 0.42, 0.0, 0.0), vec3(g * 0.42, 0.0, 0.0), g * 0.17);
  return min(d, cell);
}
vec2 space(vec3 p) {
  vec2 h = vec2(p.y + 0.03 * noise(p.xz * 1.7), 0.0);
  vec2 id = floor((p.xz + 4.0) / 8.0), q = mod(p.xz + 4.0, 8.0) - 4.0;
  float edge = 4.0 - max(abs(q.x), abs(q.y)) + 0.3;
  if (dot(id, id) > 0.5) { vec2 o = vec2(hash(id) - 0.5, hash(id + 5.0) - 0.5) * 2.2; float d = heap(vec3(q.x - o.x, p.y, q.y - o.y), id); h = near(h, vec2(min(d, edge), d < edge ? 1.0 : 7.0)); }
  else h.x = min(h.x, max(edge, 0.3));
  // the thing doing it. It isn't hurrying
  float s = uT * 0.21; vec3 root = vec3(-7.0, 0.0, -10.0), elbow = root + vec3(1.6 + 0.8 * sin(s), 5.4, 0.6), wrist = root + vec3(4.4 + 2.0 * sin(s), 2.9 + 1.2 * cos(s * 2.0), 2.4 + 1.4 * cos(s));
  if (length(p - (root + vec3(2.0, 3.0, 1.0))) < 8.0) {
    float d = min(rod(p, root, elbow, 0.16), rod(p, elbow, wrist, 0.1));
    d = min(d, rod(p, wrist, wrist - vec3(0.12, 0.62, 0.0), 0.035)); d = min(d, rod(p, wrist, wrist - vec3(-0.12, 0.62, 0.05), 0.035));
    d = min(d, box(p - wrist + vec3(0.0, 0.74, 0.0), vec3(0.15), 0.02));
    h = near(h, vec2(d, 2.0));
  }
  return h;
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.0;
  if (m < 0.5) { wet = 0.1; return vec3(0.35, 0.29, 0.21) * (0.6 + 0.6 * fbm(p.xz * 1.4)); }
  if (m < 1.5) {
    vec2 id = floor((p.xz + 4.0) / 8.0); float k = hash(id + 13.0);
    vec3 c = k < 0.25 ? vec3(0.66, 0.30, 0.20) : k < 0.5 ? vec3(0.25, 0.42, 0.44) : k < 0.75 ? vec3(0.72, 0.60, 0.34) : vec3(0.52, 0.50, 0.48);
    return c * (0.7 + 0.5 * hash(floor(p.xz * 4.0) + floor(p.y * 4.0)));
  }
  return vec3(0.12, 0.12, 0.13);
}
vec3 air(vec3 rd) { return uTint * mix(vec3(0.12, 0.09, 0.06), vec3(0.02, 0.016, 0.015), smoothstep(-0.05, 0.45, rd.y)); }`,

  // THE SHELF: somewhere flat you've been put down, with a very great deal of room over it
  shelf: `
#define FOG 0.006
#define FAR 160.0
#define SOFT 0.85
#define AMB 0.7
vec2 space(vec3 p) {
  float lip = -2.4 - 0.5 * noise(vec2(p.x * 0.6, 2.0)) - 0.12 * noise(vec2(p.x * 2.6, 7.0));
  float ledge = max(p.y, lip - p.z);
  // your own shape, worn into it from before
  vec3 q = p - vec3(-1.7, 0.02, 3.1); q.xz *= turn(0.35);
  float worn = smin(smin(rod(q, vec3(0.0, 0.0, -0.22), vec3(0.0, 0.0, 0.3), 0.23), length(q - vec3(0.0, 0.02, 0.69)) - 0.15, 0.2), min(rod(q, vec3(-0.1, 0.0, -0.3), vec3(-0.16, 0.0, -1.1), 0.12), rod(q, vec3(0.1, 0.0, -0.3), vec3(0.22, 0.0, -1.05), 0.12)), 0.1);
  worn = smin(worn, min(rod(q, vec3(-0.2, 0.0, 0.42), vec3(-0.46, 0.0, -0.1), 0.07), rod(q, vec3(0.2, 0.0, 0.42), vec3(0.5, 0.0, 0.1), 0.07)), 0.08);
  float h1 = max(worn, -0.16 - p.y);
  ledge = max(ledge, -h1);
  // the face it's cut out of, up as far as there is
  float face = 9.6 - p.z - 1.3 * fbm(p.xy * 0.33) - 0.25 * noise(p.xy * 1.6);
  return near(vec2(ledge * 0.9, 0.0), vec2(face * 0.7, 1.0));
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = m < 0.5 && n.y > 0.7 ? 0.16 : 0.0;
  float g = fbm(m < 0.5 ? p.xz * 1.5 : p.xy * 0.8);
  if (m < 0.5) return mix(vec3(0.34, 0.33, 0.44), vec3(0.62, 0.58, 0.62), smoothstep(0.3, 0.75, g)) * (p.y < -0.03 && p.z > -2.0 ? 0.6 : 1.0);
  return mix(vec3(0.09, 0.09, 0.17), vec3(0.22, 0.20, 0.31), g);
}
vec3 air(vec3 rd) {
  // all of it exactly as far away as the rest of it
  vec3 d = rd; vec2 u = vec2(atan(d.x, -d.z) * 9.0, asin(clamp(d.y, -1.0, 1.0)) * 14.0); float row = floor(u.y);
  float c = max(cos(asin(clamp((row + 0.5) / 14.0, -1.0, 1.0))), 0.15), n = max(floor(56.0 * c), 6.0); vec2 k = vec2((atan(d.x, -d.z) / 6.28318 + 0.5) * n, u.y);
  vec2 g = vec2((fract(k.x) - 0.5) * 6.28318 * c / n * 14.0, fract(k.y) - 0.5);
  float dot1 = smoothstep(0.085, 0.045, length(g)) * smoothstep(-0.25, 0.25, d.y);
  return uTint * (mix(vec3(0.006, 0.006, 0.014), vec3(0.035, 0.03, 0.075), smoothstep(-0.6, 0.6, d.y)) + dot1 * 0.13);
}`,

  // THE SMALLEST ROOM: exactly the size of what's left
  smallest: `
#define FOG 0.02
#define FAR 9.0
#define SOFT 0.9
#define AMB 0.75
vec2 space(vec3 p) {
  float breath = 0.02 * sin(uT * 0.55);
  vec3 q = p - vec3(0.0, 1.32, 0.0);
  float d = -box(q, vec3(1.42, 1.32, 1.42) + breath, 0.55);
  // quilted, and buttoned down
  vec3 w = abs(q) / vec3(1.42, 1.32, 1.42); vec2 u = w.z > max(w.x, w.y) ? q.xy : w.x > w.y ? q.zy : q.xz;
  vec2 g = vec2(u.x + u.y, u.x - u.y) * 1.65; vec2 s = abs(fract(g) - 0.5);
  float pad = pow(4.0 * (0.5 - s.x) * (0.5 - s.y), 0.55);
  return vec2((d - 0.085 * (pad - 0.4)) * 0.8, pad < 0.16 ? 1.0 : 0.0);
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = 0.05;
  return (m > 0.5 ? vec3(0.34, 0.12, 0.11) : vec3(0.68, 0.36, 0.30)) * (0.85 + 0.25 * fbm(p.xy * 2.0 + p.z));
}
vec3 air(vec3 rd) { return vec3(0.05, 0.02, 0.02); }`,

  // TURNED DOWN: the shapes of things under a sheet, a ceiling you could touch, and the level going down a step
  low: `
#define FOG 0.03
#define FAR 60.0
#define SOFT 0.8
#define AMB 0.5
vec2 space(vec3 p) {
  float roof = 2.3 + 0.10 * sin(p.x * 0.35 + 0.7) * sin(p.z * 0.28) - p.y;
  vec2 id = floor((p.xz + 1.9) / 3.8), q = mod(p.xz + 1.9, 3.8) - 1.9;
  float d = p.y;
  if (dot(id, id) > 0.5) {
    float s = hash(id + uSeed), w = hash(id + 6.0); q *= turn(floor(w * 4.0) * 0.785); q += (vec2(s, w) - 0.5) * 0.7;
    float lvl = 0.55 + 0.45 * w, t;
    // a table, a bed, a chair, a wardrobe laid down: what they'd be with the edges taken off
    if (s < 0.3) t = box(vec3(q.x, p.y - 0.36 * lvl, q.y), vec3(0.75, 0.36 * lvl, 0.5), 0.14);
    else if (s < 0.55) t = min(box(vec3(q.x, p.y - 0.18 * lvl, q.y), vec3(0.62, 0.2 * lvl, 1.0), 0.12), box(vec3(q.x, p.y - 0.3 * lvl, q.y - 0.85), vec3(0.62, 0.32 * lvl, 0.12), 0.1));
    else if (s < 0.8) t = min(box(vec3(q.x, p.y - 0.2 * lvl, q.y), vec3(0.32, 0.22 * lvl, 0.32), 0.1), box(vec3(q.x, p.y - 0.42 * lvl, q.y + 0.27), vec3(0.32, 0.44 * lvl, 0.09), 0.08));
    else t = length((vec3(q.x, p.y, q.y)) / vec3(0.9, 0.42 * lvl, 0.7)) * 0.42 - 0.42;
    d = smin(d, t, 0.42);
  }
  return near(vec2(d * 0.8, 0.0), vec2(roof, 1.0));
}
vec3 skin(vec3 p, vec3 n, float m, out float wet) {
  wet = m < 0.5 ? 0.1 : 0.0;
  // folds in it, where it comes down off something
  float fold = noise(p.xz * 5.0 + p.y * 3.0) * (1.0 - n.y);
  return m < 0.5 ? vec3(0.36, 0.40, 0.37) * (0.85 + 0.2 * noise(p.xz * 1.1) - 0.5 * fold) : vec3(0.15, 0.17, 0.16) * (0.8 + 0.3 * fbm(p.xz * 0.6));
}
vec3 air(vec3 rd) { return uTint * vec3(0.055, 0.065, 0.06); }`,
};

/** One kind's fragment shader. `lite` marches less, for a phone. */
export const tripSpaceFS = (kind, lite = false) => (KINDS[kind]
  ? HEAD + `#define STEPS ${lite ? 64 : 104}\n#define SHADE ${lite ? 12 : 30}\n` + KINDS[kind] + '\n#ifndef INK\n#define INK 1.0\n#endif' + TAIL : null);
export const TRIP_KINDS = Object.keys(KINDS);
/** What tints the whole of a place, unless its row says. */
export const TRIP_TINT = {
  funnel: [0.78, 0.86, 1.0], farend: [1.0, 0.98, 0.84], back: [1.0, 0.82, 0.78], continents: [0.86, 0.97, 1.05], hum: [0.95, 0.86, 1.15],
  inventory: [0.88, 1.0, 1.02], piles: [1.05, 0.95, 0.8], shelf: [0.88, 0.86, 1.1], smallest: [1.1, 0.88, 0.82], low: [0.9, 1.0, 0.94],
};
