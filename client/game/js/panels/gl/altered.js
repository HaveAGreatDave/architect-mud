// THE VIEW THROUGH A HEAD FULL OF SOMETHING (docs/proposals/altered-states.md, part A).
//
// One full-screen pass over the finished frame that draws every effect the drug system can name (client/shared/
// drug-fx.js), several at once, from the channel list in altered-state.js. windshield.js calls it after the world, the
// rooms and the cabin and before the HUD, so instruments' lettering and warnings stay readable.
//
// It replaces a CSS transform and filter on the canvas, which could only bend the whole picture like a sheet. This has
// the scene's depth, so it knows where every pixel is in the world: a swelling wall swells in patches that stay on that
// wall as you turn and walk, geometry is drawn on the surfaces, spiders run along the skirting, and far things can go
// further away while your hand stays where it is.
//
// The passes, in the order the shader runs them:
//   head       roll, slide and zoom of the whole picture (headOf in altered-state.js)
//   far        distance stretching: far things shrink away, near ones don't
//   world      surfaces swelling, heaving, running and wavering, by their place in the world
//   eye        focus that swims by depth, double vision, colour fringes, over-sharpness
//   light      bloom, streaks
//   colour     drain, scream, warmth, hue drifting through places
//   geometry   a honeycomb on the surfaces; the form constants (Klüver's lattices and tunnels, as Bressloff and Cowan
//              derive them: plane waves on the visual cortex, seen through the eye's log-polar map)
//   not there  spiders, veins, glitter, embers, grain
//   dark       murk by distance, a dark patch that moves, tunnel vision, eyelids
//   trails     the last frames, on the retina: over the picture and not over the world
//
// ⚠ A SEAT HAS NO USABLE DEPTH: its cabin is drawn over the world's and banks the picture. There, and with no float
// path, everything runs on a flat sheet 8 m off, which is what a window full of world looks like anyway.
// ⚠ NOTHING HERE MAY FAIL THE FRAME. No WebGL2, or the program still compiling: it returns 0 and the CSS in
// flight-drugfx.js goes on doing what it did. The program is compiled in the background for the same reason.
import { layerProgramAsync } from './core/program.js';
import { texture2D, filterBound } from './core/texture.js';
import { VNOISE_T_GLSL, bindValueNoise } from './core/valuenoise.js';
import { zRow } from './camera.js';
import { CHANNELS } from '../altered-state.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const VECS = Math.ceil(CHANNELS.length / 4);

export const ALTERED_FS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uFrame;    // the finished picture, with mips
uniform highp sampler2D uDepth;
uniform highp sampler2D uHist;     // this pass's last picture
uniform vec4 uK[${VECS}];
uniform vec2 uRes;
uniform vec4 uRay;     // a pixel's direction: right = x * .x + .y, up = y * .z + .w
uniform vec3 uEye;     // metres, in the world
uniform vec3 uR;
uniform vec3 uU;
uniform vec3 uF;
uniform vec4 uZ;       // the projection's two depth terms, metres a tile, 1 with a depth to read
uniform vec4 uT;       // seconds, hue in turns, the beat, how far the lids are down
uniform vec4 uS;       // roll, slide x, slide y, zoom
uniform vec3 uH;       // how long light trails last, how much of the last frame stays, how far off you're focused (m)
out vec4 outColor;
// where each channel sits in uK: altered-state.js CHANNELS, in its order (scripts/shapes/altered-smoke.mjs holds them together)
#define K_SWAY uK[0].x
#define K_DRIFT uK[0].y
#define K_JITTER uK[0].z
#define K_BREATHE uK[0].w
#define K_SWIM uK[1].x
#define K_MELT uK[1].y
#define K_HAZE uK[1].z
#define K_FAR uK[1].w
#define K_FOCUS uK[2].x
#define K_DOUBLE uK[2].y
#define K_CHROMA uK[2].z
#define K_SHARP uK[2].w
#define K_TRAILS uK[3].x
#define K_SMEAR uK[3].y
#define K_BLOOM uK[3].z
#define K_PULSE uK[3].w
#define K_DESAT uK[4].x
#define K_OVERSAT uK[4].y
#define K_CONTRAST uK[4].z
#define K_DIM uK[4].w
#define K_WARM uK[5].x
#define K_COLD uK[5].y
#define K_HUE uK[5].z
#define K_LATTICE uK[5].w
#define K_FRACTAL uK[6].x
#define K_TUNNEL uK[6].y
#define K_LIDS uK[6].z
#define K_MURK uK[6].w
#define K_CORNER uK[7].x
#define K_SPIDERS uK[7].y
#define K_VEINS uK[7].z
#define K_GRAIN uK[7].w
#define K_GLITTER uK[8].x
#define K_EMBERS uK[8].y
${VNOISE_T_GLSL}
const float SKY = 380.0;

float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + 65536) * uvec2(1597334673U, 3812015801U);
  uint n = (q.x ^ q.y) * 1597334673U;
  n ^= n >> 15; n *= 2246822519U; n ^= n >> 13;
  return float(n >> 8) * (1.0 / 16777216.0);
}
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 pal(float x) { return 0.5 + 0.5 * cos(6.28318 * (x + uT.y - vec3(0.0, 0.33333, 0.66667))); }
vec2 fold(vec2 q) { return 1.0 - abs(1.0 - abs(q)); }

// how far off the picture is at q, in metres along the view; the sky comes back past SKY tiles
float distAt(vec2 q) {
  if (uZ.w < 0.5) return 8.0;
  float z = textureLod(uDepth, fold(q), 0.0).r * 2.0 - 1.0;
  return clamp(uZ.y / (z - uZ.x), 0.0, 400.0) * uZ.z;
}
vec3 rayAt(vec2 q) { return uF + uR * (q.x * uRay.x + uRay.y) + uU * (q.y * uRay.z + uRay.w); }

// one octave of the world moving, patches about s metres across, as a slide right and up
vec2 swell(vec3 w, float s, float T) {
  vec3 a = w * (2.6 / s);
  a += sin(a.yzx * 0.61 + vec3(0.0, 1.7, 3.1) + T * 0.11) * 0.9;
  vec3 S = sin(a), C = cos(a);
  // breathing: a patch swells and sinks in its own time, so its edges stay put and its middle comes at you
  vec3 m = C * (S.yzx + S.zxy) * sin(T * 0.9 + S.x * 1.3 + S.y * 0.9) * K_BREATHE * 0.8;
  // swimming: the whole patch slides
  m += sin(a.zxy * 0.7 + vec3(T * 0.5, T * 0.43 + 1.0, T * 0.37 + 2.0)) * K_SWIM * 0.9;
  vec2 o = vec2(dot(m, uR), dot(m, uU));
  // melting: runs of their own widths, let down and drawn up again
  float run = 0.5 + 0.5 * sin(dot(a.xy, vec2(1.9, 1.3)) + sin(a.z * 0.6) * 0.8);
  o.y += K_MELT * run * run * (1.5 + 0.9 * sin(T * 0.35 + a.x + a.y));
  return o;
}

// the picture at q through an eye soft by rad pixels, its colours apart by ca
vec3 look(vec2 q, float rad, vec2 ca) {
  if (rad < 0.6) return vec3(textureLod(uFrame, fold(q - ca), 0.0).r, textureLod(uFrame, fold(q), 0.0).g, textureLod(uFrame, fold(q + ca), 0.0).b);
  float lod = log2(max(rad * 0.55, 1.0));
  vec3 s = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.39996;
    vec2 o = q + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 8.0) * rad / uRes;
    s += vec3(textureLod(uFrame, fold(o - ca), lod).r, textureLod(uFrame, fold(o), lod).g, textureLod(uFrame, fold(o + ca), lod).b);
  }
  return s / 8.0;
}

// the lines of a honeycomb with cells a unit across
float comb(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec2 a = mod(p, s) - s * 0.5, b = mod(p - s * 0.5, s) - s * 0.5;
  vec2 g = abs(dot(a, a) < dot(b, b) ? a : b);
  return smoothstep(0.38, 0.49, max(dot(g, s * 0.5), g.x));
}

// something with eight legs in cell p: it runs, stops, and runs again. How dark it makes this pixel.
float crawler(vec2 p, float T) {
  vec2 id = floor(p), f = p - id;
  float h = hash(id), h2 = hash(id + 71.0);
  // in crowds, with bare floor between: one a square all over read as a wallpaper
  float crowd = hash(floor((p + 3.0 * sin(p.yx * 0.21)) / 4.0) + 9.0);
  if (h2 > 0.09 + 0.72 * crowd * crowd) return 0.0;
  h2 = fract(h2 * 7.3);
  float tt = T * (0.35 + 0.5 * h) + h * 19.0, go = smoothstep(0.0, 0.3, fract(tt)) , ph = h * 40.0 + (floor(tt) + go) * 1.7;
  vec2 at = 0.5 + 0.27 * vec2(cos(ph), sin(ph * 1.31)), dir = vec2(-sin(ph), 1.31 * cos(ph * 1.31));
  dir /= max(length(dir), 1e-3);
  vec2 e = f - at; e = vec2(dot(e, dir), dot(e, vec2(-dir.y, dir.x))) / (0.020 + 0.036 * h2 * h2);
  float r = length(e), body = 1.0 - smoothstep(0.75, 1.05, length(e * vec2(0.72, 1.0)));
  float legs = smoothstep(0.80, 0.97, abs(cos(atan(e.y, e.x) * 4.0 + 0.5 * sin(T * 11.0 + h * 9.0) * step(0.02, go) * step(go, 0.98) + r * 0.22)));
  return max(body, legs * smoothstep(3.4, 2.6, r) * step(0.8, r) * 0.85);
}

void main() {
  float T = uT.x, asp = uRes.x / uRes.y;
  vec2 A = vec2(asp, 1.0), p = gl_FragCoord.xy / uRes, c = (p - 0.5) * A;
  float r = length(c), px = uRes.y / 1080.0;

  // ── your head ──
  float cs = cos(uS.x), sn = sin(uS.x);
  vec2 h = mat2(cs, sn, -sn, cs) * c * uS.w + uS.yz;

  // ── distance going wrong: twice round, taking the smaller, so a near edge isn't seen again in the far part ──
  if (K_FAR > 0.0) {
    float g = K_FAR * (0.85 + 0.15 * sin(T * 0.13));
    // (over a room's length: set for a street's, a wall six metres off hardly moved)
    float s0 = smoothstep(0.8, 13.0, distAt(h / A + 0.5));
    float s1 = smoothstep(0.8, 13.0, distAt(h * (1.0 + 0.60 * g * s0) / A + 0.5));
    h *= 1.0 + g * (0.60 * min(s0, s1) - 0.08);
  }
  vec2 q = h / A + 0.5;

  // ── the world moving ──
  float d = distAt(q);
  bool sky = d > SKY * uZ.z && uZ.w > 0.5;
  float dw = sky ? 60.0 : d;
  vec3 w = uEye * (sky ? 0.0 : 1.0) + rayAt(q) * dw;
  float ld = log2(max(dw, 0.6)), fr = smoothstep(0.15, 0.85, fract(ld)), s0 = exp2(floor(ld)) * 0.55;
  if (K_BREATHE + K_SWIM + K_MELT + K_HAZE > 0.0) {
    vec2 o = vec2(0.0);
    for (int i = 0; i < 2; i++) o += swell(w, i == 0 ? s0 : s0 * 2.0, T) * (i == 0 ? 1.0 - fr : fr);
    o *= 0.017;
    // hot air: fine, quick and mostly sideways, more of it further off
    o += vec2(sin(q.y * 85.0 + T * 3.1 + sin(q.x * 9.0 + T) * 2.0), 0.35 * sin(q.y * 53.0 - T * 2.3)) * 0.0030 * K_HAZE * (0.4 + 0.6 * smoothstep(1.0, 12.0, dw));
    // your own hands hardly move, and a far thing never drags a near one's edge across itself
    o *= smoothstep(0.25, 1.1, dw);
    o *= mix(0.2, 1.0, smoothstep(0.45, 0.8, distAt(q + o / A) / max(d, 0.01)));
    q += o / A;
    d = distAt(q); sky = d > SKY * uZ.z && uZ.w > 0.5; dw = sky ? 60.0 : d;
    w = uEye * (sky ? 0.0 : 1.0) + rayAt(q) * dw;
  }

  // ── the eye ──
  float tun = K_TUNNEL, edge = length(c * vec2(0.8, 1.0));
  float inner = mix(0.95, 0.20, tun) + 0.025 * sin(T * 0.8) * tun;
  float shut = smoothstep(inner, inner + 0.58, edge) * min(1.0, tun * 1.6);
  float rad = K_FOCUS * (2.2 + 3.4 * abs(log2(max(dw, 0.3) / uH.z))) + shut * 9.0 + K_LIDS * (1.0 + 9.0 * uT.w * uT.w);
  rad = min(rad, 16.0) * px;
  vec2 ca = c / A * (0.0022 + 0.010 * r) * K_CHROMA;
  vec3 col = vec3(0.0);
  // two eyes that won't meet: the far one slides off sideways, less for what you're looking at
  float apart = K_DOUBLE * (0.013 + 0.008 * sin(T * 0.53)) * (0.5 + 0.5 * smoothstep(0.0, 2.5, abs(log2(max(dw, 0.3) / uH.z)))), other = 0.42 * smoothstep(0.0, 0.35, K_DOUBLE);
  for (int e = 0; e < 2; e++) {
    if (e == 1 && other <= 0.0) break;
    float si = e == 0 ? -0.35 : 1.0;
    col += look(q + si * apart * vec2(1.0, 0.22 * sin(T * 0.31)) / A, rad, ca) * (e == 0 ? 1.0 - other : other);
  }
  if (K_SHARP > 0.0) col += (col - textureLod(uFrame, fold(q), 2.2).rgb) * 0.65 * K_SHARP;

  // ── light ──
  if (K_BLOOM > 0.0) {
    vec3 g = textureLod(uFrame, fold(q), 3.6).rgb * 0.55 + textureLod(uFrame, fold(q), 5.3).rgb * 0.6;
    // (screened, not added: added, a white wall burned out and took the room's corners with it)
    col = 1.0 - (1.0 - min(col, 1.0)) * exp(-max(g - 0.34, 0.0) * K_BLOOM * (0.95 + 0.4 * sin(T * 0.62)) * 1.1);
  }
  if (K_SMEAR > 0.0) {
    vec3 g = vec3(0.0);
    for (int i = 1; i <= 7; i++) {
      float x = float(i * i) * 0.0065, k = exp(-float(i) * 0.33);
      g += k * (max(textureLod(uFrame, fold(q + vec2(x, 0.0)), 2.6).rgb - 0.42, 0.0) + max(textureLod(uFrame, fold(q - vec2(x, 0.0)), 2.6).rgb - 0.42, 0.0));
    }
    col += g * 0.6 * K_SMEAR;
  }

  // ── colour ──
  float l = lum(col);
  if (K_HUE > 0.0) {
    // the colours drift by place, so a street turns through them from one end to the other
    float an = K_HUE * (0.55 * sin(T * 0.17) + 1.05 * sin(dot(w, vec3(0.11, 0.17, 0.23)) / max(1.0, s0 * 0.35) + T * 0.23 + l * 1.5));
    float ca2 = cos(an), sa = sin(an);
    vec3 ax = vec3(0.57735);
    col = max(col * ca2 + cross(ax, col) * sa + ax * dot(ax, col) * (1.0 - ca2), 0.0);
  }
  float satur = (1.0 - 0.85 * K_DESAT) * (1.0 + 0.8 * K_OVERSAT);
  l = lum(col);
  col = max(l + (col - l) * satur, 0.0);
  // brought back inside white along its own colour, then an S-curve, which leaves black and white where they were
  { float hi = max(col.r, max(col.g, col.b)); if (hi > 1.0) col = l < 1.0 ? l + (col - l) * (1.0 - l) / (hi - l) : vec3(1.0); }
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.62 * K_CONTRAST + 0.25 * K_OVERSAT);
  col *= mix(vec3(1.0), vec3(1.12, 0.96, 0.74), K_WARM) * mix(vec3(1.0), vec3(0.88, 0.98, 1.16), K_COLD);
  col *= (1.0 - 0.38 * K_DIM) * (1.0 + 0.06 * K_PULSE * uT.z);

  // ── geometry, on the surfaces ──
  // which way a surface faces, off how its place changes across the screen (asked for outside any branch, as it must be)
  vec3 n = abs(cross(dFdx(w), dFdy(w)));
  vec2 sc = sky || uZ.w < 0.5 ? c * 26.0 : (n.z > n.x && n.z > n.y ? w.xy : (n.x > n.y ? w.yz : w.xz));
  if (sky || uZ.w < 0.5) { s0 = 8.0; fr = 0.0; }
  if (K_LATTICE + K_SPIDERS + K_GLITTER > 0.0) {
    float line = 0.0, dark = 0.0, glint = 0.0;
    for (int i = 0; i < 2; i++) {
      float s = i == 0 ? s0 : s0 * 2.0, k = i == 0 ? 1.0 - fr : fr;
      if (k <= 0.0) continue;
      vec2 g = sc / s;
      if (K_LATTICE > 0.0) line += k * comb(g * 3.4 + 0.16 * sin(g.yx * 3.1 + vec2(T * 0.4, T * 0.33)) + 0.35 * sin(T * 0.09));
      if (K_SPIDERS > 0.0) dark += k * crawler(g * 1.5, T);
      if (K_GLITTER > 0.0) {
        vec2 gg = g * 11.0, id = floor(gg), f = gg - id - 0.5;
        float a = hash(id), b = hash(id + 37.0);
        f -= 0.6 * (vec2(b, hash(id + 91.0)) - 0.5);
        // each one comes up and goes over a second or so, on its own clock
        glint += k * step(0.55, a) * pow(max(0.0, sin(T * (0.7 + b) + a * 40.0)), 18.0) * exp(-dot(f, f) * 90.0);
      }
    }
    col = mix(col, col * 0.45 + pal(0.12 * sin(dot(sc / s0, vec2(0.5, 0.37)) + T * 0.2)) * (0.12 + 0.38 * lum(col)), line * K_LATTICE * 0.75);
    // the edge of your sight only: look at one and there's nothing there
    col *= 1.0 - 0.92 * min(dark, 1.0) * K_SPIDERS * smoothstep(0.16, 0.42, r);
    col += vec3(1.0, 0.95, 0.82) * glint * K_GLITTER * 1.3;
  }

  // ── geometry, behind the eye: the form constants ──
  if (K_FRACTAL > 0.0) {
    vec2 e = c - 0.05 * vec2(sin(T * 0.19), cos(T * 0.15));
    float er = length(e), th = atan(e.y, e.x), u = log(er + 0.015) * 3.0 - T * 0.22;
    // three plane waves on the cortex make its honeycomb, which the eye sees as a funnel of cells
    float N = 12.0, tw = 0.8 * sin(T * 0.07);
    float v = cos(N * u * 0.5 + tw * 3.0) + cos(N * 0.5 * th + N * 0.433 * u) + cos(N * 0.5 * th - N * 0.433 * u);
    // the cells as leaded glass: a thin bright line round each and a faint fill
    float lead = 1.0 - smoothstep(0.05, 0.30, abs(v - 0.35)), fill = smoothstep(0.35, 2.4, v);
    // and a kaleidoscope folds in and out of itself across the lot: its creases, finer each time round
    vec2 z = e * (2.3 + 0.5 * sin(T * 0.11));
    float crease = 0.0, shade = 0.0, wide = 2.3;
    for (int i = 0; i < 6; i++) {
      z = abs(z) * 1.55 - vec2(0.62 + 0.10 * sin(T * 0.13), 0.41 + 0.08 * cos(T * 0.17));
      wide *= 1.55;
      float a = 0.55 + 0.16 * sin(T * 0.05 + float(i) * 0.7);
      z = vec2(z.x * cos(a) - z.y * sin(a), z.x * sin(a) + z.y * cos(a));
      // a line of the same width on the screen at every depth of the fold, curled a little so none runs straight
      float at = abs(z.y + 0.18 * sin(z.x * 2.6 + T * 0.3)) / wide, k = 1.0 - smoothstep(0.0012, 0.0052, at);
      crease = max(crease, k * (1.0 - 0.10 * float(i)));
      shade += 0.16 * sin(z.x * 1.7);
    }
    vec3 g = pal(0.11 * v + 0.06 * T + 0.25 * er) * (lead * 0.85 + fill * 0.35) + pal(0.45 + shade + 0.05 * T + 0.4 * er) * crease * 0.9;
    // in the picture and not over it: it thins out in the dark and where you're looking
    float into = K_FRACTAL * (0.22 + 0.62 * smoothstep(0.02, 0.55, er)) * (0.35 + 0.65 * smoothstep(0.02, 0.35, lum(col)));
    col = mix(col, col * (0.62 + 0.75 * g) + g * 0.30, into);
  }

  // ── what isn't there ──
  if (K_VEINS > 0.0) {
    vec2 vp = c * 4.2;
    vp += 0.55 * vec2(vnoiseT(vp.x * 1.3 + 40.0, vp.y * 1.3 + 40.0), vnoiseT(vp.x * 1.3 + 90.0, vp.y * 1.3 + 12.0));
    float a = 1.0 - abs(2.0 * vnoiseT(vp.x + 60.0, vp.y + 60.0) - 1.0), b = 1.0 - abs(2.0 * vnoiseT(vp.x * 2.3 + 20.0, vp.y * 2.3 + 75.0) - 1.0);
    // they creep in from the corners and draw back a little with each breath
    float reach = smoothstep(0.92 - 0.55 * K_VEINS - 0.03 * sin(T * 0.7), 1.05, length(c / vec2(0.5 * asp, 0.5)) * 0.78);
    float vv = max(smoothstep(0.90, 0.985, a), 0.7 * smoothstep(0.92, 0.99, b)) * reach;
    col = mix(col, vec3(0.13, 0.015, 0.03), vv * 0.85 * min(1.0, K_VEINS * 1.5));
  }
  if (K_EMBERS > 0.0) {
    vec3 ry = rayAt(p); float flat0 = max(length(ry.xy), 0.05), az = atan(ry.x, ry.y), el = ry.z / flat0;
    for (int i = 0; i < 3; i++) {
      float D = i == 0 ? 1.5 : (i == 1 ? 3.0 : 6.0);
      vec2 g = vec2(az * D, el * D - T * (0.10 + 0.05 * float(i))) / 0.42, id = floor(g), f = g - id - 0.5;
      float a = hash(id + float(i) * 13.0), b = hash(id + 57.0);
      f -= 0.55 * vec2(a - 0.5 + 0.25 * sin(T * 0.6 + b * 6.3), b - 0.5);
      col += vec3(1.0, 0.52, 0.18) * step(0.5, a) * exp(-dot(f, f) * (520.0 / D)) * step(D, dw) * K_EMBERS * (0.55 + 0.35 * sin(T * (0.8 + b) + a * 20.0));
    }
  }

  // ── dark ──
  if (K_MURK > 0.0) col = mix(col, vec3(0.030, 0.042, 0.028) + col * vec3(0.10, 0.13, 0.09), K_MURK * 0.92 * (1.0 - exp(-dw * 0.085)));
  if (K_CORNER > 0.0) {
    vec2 at = vec2(0.36 * asp * sin(T * 0.33), 0.33 * sin(T * 0.27 + 2.0));
    col *= 1.0 - 0.72 * K_CORNER * exp(-dot(c - at, c - at) * 14.0);
  }
  col *= 1.0 - 0.90 * shut;
  if (K_LIDS > 0.0) {
    float up = 0.60 - 0.72 * uT.w - 0.22 * c.x * c.x, lo = -0.60 + 0.38 * uT.w + 0.16 * c.x * c.x;
    col *= 1.0 - 0.97 * max(smoothstep(up - 0.16, up + 0.04, c.y), smoothstep(lo + 0.14, lo - 0.05, c.y));
  }

  // ── trails: what you just saw, still on the eye. ⚠ NOT FED TO ITSELF AS A SUM: the brighter of the two, fading, so it
  // can never build up. ──
  if (K_TRAILS > 0.0) {
    vec3 was = textureLod(uHist, p, 0.0).rgb;
    col = max(mix(col, was, uH.y), was * uH.x * smoothstep(0.10, 0.5, lum(was)));
  }
  if (K_GRAIN > 0.0) col += (hash(floor(gl_FragCoord.xy / max(1.0, floor(1.6 * px))) + floor(T * 12.0) * 17.0) - 0.5) * 0.13 * K_GRAIN;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const UNIFORMS = ['uFrame', 'uDepth', 'uHist', 'uK', 'uRes', 'uRay', 'uEye', 'uR', 'uU', 'uF', 'uZ', 'uT', 'uS', 'uH', 'uVNoise'];
const IDLE_MS = 20000;   // sober this long, and the textures go back

const layers = new WeakMap();
function layerFor(gl) {
  let L = layers.get(gl);
  if (!L) layers.set(gl, L = { prog: layerProgramAsync(gl, VS, ALTERED_FS, 'altered'), loc: null, vao: null, frame: null, hist: null, w: 0, h: 0, fw: 0, fh: 0, id: null, at: 0, timer: 0 });
  if (!L.prog.ready()) return null;
  if (!L.loc) {
    L.loc = {};
    for (const k of UNIFORMS) L.loc[k] = gl.getUniformLocation(L.prog.p, k);
    L.vao = gl.createVertexArray();
  }
  return L;
}
function letGo(gl, L) {
  L.timer = 0;
  const idle = performance.now() - L.at;
  if (idle < IDLE_MS) { L.timer = setTimeout(() => letGo(gl, L), IDLE_MS - idle + 50); return; }
  if (!gl.isContextLost()) { gl.deleteTexture(L.frame); gl.deleteTexture(L.hist); }
  L.frame = L.hist = null; L.w = L.fw = 0;
}

const K = new Float32Array(VECS * 4);

// Where a pixel looks and what its depth says, off the camera the world was drawn with (gl/camera.js's own sums, with
// the picture's y up from the bottom). Exported for the gate, which holds it to viewProjMatrix.
export function alteredRays(cam, cssH, wc) {
  const { sinh, cosh, back = 0, fx = 0, fy = 0, EH, pitch = 0 } = cam, cp = Math.cos(pitch), sp = Math.sin(pitch), M = TILE_M;
  const R = [cosh, sinh, 0], F0 = [sinh, -cosh, 0];
  // the window's origin, so a wall keeps its swell when the map recentres; wrapped, so a float still has millimetres
  const ox = (wc && wc.x || 0) % 512, oy = (wc && wc.y || 0) % 512;
  return {
    R, U: [F0[0] * sp, F0[1] * sp, cp], F: [F0[0] * cp, F0[1] * cp, -sp],
    eye: [(fx - back * sinh + ox) * M, (fy + back * cosh + oy) * M, EH * M],
    ray: [cam.W / cam.FL, -0.5 * cam.W / cam.FL, cssH / cam.depth, (cam.horizonY - cssH) / cam.depth],
  };
}

// Draw the frame in `src` (the view's 2-D canvas) through state `a` (altered-state.js alteredNow) onto `canvas`, the GL
// scene's own. `at` is the camera the world was drawn with and its depth, or null for the flat sheet:
// { cam, cssH, wc, depth }. Returns 1 when it drew, 0 when the program isn't ready.
export function drawAltered(gl, canvas, src, a, at, id = '') {
  const L = layerFor(gl);
  if (!L || !src || !src.width) return 0;
  const W = canvas.width, H = canvas.height, now = performance.now(), trails = a.k[CHANNELS.indexOf('trails')];
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  gl.colorMask(true, true, true, true);

  gl.activeTexture(gl.TEXTURE0);
  if (!L.frame || L.fw !== src.width || L.fh !== src.height) {
    if (L.frame) gl.deleteTexture(L.frame);
    L.fw = src.width; L.fh = src.height;
    L.frame = texture2D(gl, { w: L.fw, h: L.fh });
    filterBound(gl, { mip: true, wrap: gl.CLAMP_TO_EDGE });
  }
  gl.bindTexture(gl.TEXTURE_2D, L.frame);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);

  // the last picture, this view's, not from before a gap or a new size
  const dt = Math.min(0.1, Math.max(0.001, (now - L.at) / 1000));
  const fresh = L.hist && L.w === W && L.h === H && L.id === id && now - L.at < 400;
  if (trails > 0 && (!L.hist || L.w !== W || L.h !== H)) {
    if (L.hist) gl.deleteTexture(L.hist);
    gl.activeTexture(gl.TEXTURE2);
    L.hist = texture2D(gl, { w: W, h: H });
    L.w = W; L.h = H;
  }
  const lasts = fresh && trails > 0 ? trails : 0;
  const s = at && at.depth && !at.cam.fixedVP ? alteredRays(at.cam, at.cssH, at.wc) : null;
  gl.useProgram(L.prog.p);
  const lc = L.loc;
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, s ? at.depth : null);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, L.hist);
  bindValueNoise(gl, lc.uVNoise);
  gl.uniform1i(lc.uFrame, 0); gl.uniform1i(lc.uDepth, 1); gl.uniform1i(lc.uHist, 2);
  K.set(a.k);
  if (!lasts) K[CHANNELS.indexOf('trails')] = 0;
  gl.uniform4fv(lc.uK, K);
  gl.uniform2f(lc.uRes, W, H);
  if (s) {
    const [zA, zB] = zRow(at.cam.near);
    gl.uniform4f(lc.uRay, s.ray[0], s.ray[1], s.ray[2], s.ray[3]);
    gl.uniform3f(lc.uEye, s.eye[0], s.eye[1], s.eye[2]);
    gl.uniform3f(lc.uR, s.R[0], s.R[1], s.R[2]); gl.uniform3f(lc.uU, s.U[0], s.U[1], s.U[2]); gl.uniform3f(lc.uF, s.F[0], s.F[1], s.F[2]);
    gl.uniform4f(lc.uZ, zA, zB, TILE_M, 1);
  } else {
    // a sheet straight ahead, a little under a radian tall
    const as = W / H;
    gl.uniform4f(lc.uRay, as * 0.9, -as * 0.45, 0.9, -0.45);
    gl.uniform3f(lc.uEye, 0, 0, 0); gl.uniform3f(lc.uR, 1, 0, 0); gl.uniform3f(lc.uU, 0, 0, 1); gl.uniform3f(lc.uF, 0, 1, 0);
    gl.uniform4f(lc.uZ, 0, 0, 1, 0);
  }
  gl.uniform4f(lc.uT, a.t, a.hue, a.beat, a.lid);
  gl.uniform4f(lc.uS, a.s[0], a.s[1], a.s[2], a.s[3]);
  gl.uniform3f(lc.uH, Math.exp(-dt / (0.12 + 0.42 * lasts)), lasts * Math.exp(-dt / (0.03 + 0.09 * lasts)), a.focus);
  gl.bindVertexArray(L.vao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.useProgram(null);
  // kept for the next frame's trails, off the canvas it was just drawn on
  if (trails > 0) { gl.activeTexture(gl.TEXTURE2); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H); }
  for (const u of [gl.TEXTURE2, gl.TEXTURE1, gl.TEXTURE0]) { gl.activeTexture(u); gl.bindTexture(gl.TEXTURE_2D, null); }
  L.at = now; L.id = id;
  if (!L.timer) L.timer = setTimeout(() => letGo(gl, L), IDLE_MS);
  return 1;
}
