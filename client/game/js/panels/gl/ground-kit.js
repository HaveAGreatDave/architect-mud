// WHAT GROWS AND LIES ON OPEN GROUND (RENDER_TUNE.glGroundKit; docs/reference/glass-notes.md "Grass and
// pebbles, and the shadows on them").
//
// The floor paints turf, soil and broken rock on a flat sheet, so from 1.8 m up nothing stood off it. This puts blades of
// grass and stones on it near the eye: short on a mown park, long in a marsh, dry wisps and pebbles out on the scrub.
//
// THE GPU PLACES ALL OF IT. A patch is PATCH of a tile square and cut into cells, a tuft or a stone to a cell, and the one
// mesh holds a whole patch's worth. The CPU sends only which patches are in view (groundKitPatches). The vertex shader
// hashes the cell's own place in the world for where its tuft stands, which way it leans and how tall it is, and reads the
// floor's own tables for whether anything grows there, so a new map, a recentre or a new season costs nothing here and
// every client sees the same blade in the same spot.
//
// ⚠ GRASS STOPS EXACTLY WHERE THE FLOOR STOPS PAINTING TURF. It asks the floor's question in the floor's words: the same
// bend (landPoint), the same four taps, the same groundShares. A copy that drifted from it would grow grass on bare soil
// along every seam. The one thing left out is how high each ground's own texture stands, which moves a seam by a few cm.
//
// ⚠ THINNED BY RANK, NEVER SWITCHED. A blade has a rank, the mesh is in rank order, and a patch further off draws only the
// front of it. The shader shrinks each blade away as its own rank comes up, a little before the mesh stops drawing it, so
// walking about never makes one appear. By the blade and not the tuft, or a lawn goes to clumps with bare gaps between.
//
// ⚠ BENT BY WHO WALKS, AND THAT IS ALL THE CPU KNOWS OF A BLADE. groundKitFeet hands over where up to FEET people stand and
// the end of a short trail behind each. The shader lays the blades along that line over, away from it, and the trail's end
// catching up is what stands them up again, so nothing is kept a blade.
//
// ⚠ THE COMIC LINE GOES ON A FEW TUFTS, NEVER ON EVERY BLADE. A line round each of 20,000 blades is a black lawn. So near the
// eye it goes on one tuft in a dozen or so, in drifts, on the wisps that stand by themselves, along the edge of a walk or a
// road, and round the stones. An inked tuft is drawn as one, a fan of broad blades out of one root: at a blade's own width
// the two lines meet and it's a black scratch.
//
// ⚠ DRAWN AFTER THE GROUND LAYER, which lays shadow and paint on the floor without writing depth. So a blade works out its
// own shade, once, at its root, from the same three sun maps the ground and the walls read.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { VNOISE_T_GLSL, bindValueNoise } from './core/valuenoise.js';
import { COAST_GLSL, COAST_LAND_GLSL } from './coast-glsl.js';
import { HEIGHT_FOG_GLSL } from './fog.js';
import { GROUND_SHARES_GLSL } from './floor.js';
import { texture2D } from './core/texture.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { FIG_SHADOW_GLSL, FIG_SHADOW_UNIFORMS, bindFigShadow } from './figshadow.js';
import { cityInkCol } from './house-style.js';
import { lampGlsl, LAMP_GROUND_UNIFORMS, bindLampGround } from './lamp-ground.js';
import { GROUND_BLEND, groundBlendRow } from '../../../../shared/ground-palette.js';
import { TILE_M } from '../../../../shared/world-scale.js';

export const PATCH = 0.25;                // of a tile: 4.5 m. ⚠ Divides a tile, so a patch lies in one tile and one only.
export const TUFTS = 32, STONES = 12;     // cells across a patch: a tuft every 14 cm, a stone to every 37
const BLADES = 7, SIDES = 6;              // ⚠ 32 × 32 × 7 blades of 5 corners is 35,840; the indices are 16-bit
// `full` is how far out, in tiles, everything grows; past it they thin with the square of the distance, to none at `far`.
export const REACH = { tufts: { full: 0.34, far: 1.9 }, stones: { full: 0.40, far: 1.0 } };
export const EYE_MAX = 1.5;               // an eye higher than this over the ground, in tiles, sees none of it
export const FEET = 8;                    // people whose feet bend it: you, and the nearest of the others
export const INK_PX = 1.3;                // the comic look's line on it, px of a 900-wide picture: thin, since a tuft is all edge
const INK = [0.05, 0.045, 0.055];         // ...and its colour under the plain cel look (house-style.js has the comic one)

// What each ground grows, by GROUND_BLEND's names: [blade height in metres, how thick it grows 0-1, stones 0-1, how dry 0-1].
export const GROUND_GROWS = {
  wild: [0.12, 0.07, 0.30, 0.85],
  park: [0.075, 1, 0, 0.04], parkland: [0.16, 0.96, 0.02, 0.12], forest: [0.15, 0.62, 0.06, 0.15], marsh: [0.32, 0.88, 0, 0.30], prairie: [0.28, 0.88, 0.05, 0.75],
  scrub: [0.16, 0.17, 0.30, 0.80], badlands: [0.10, 0.05, 0.40, 0.90], redrock: [0.09, 0.03, 0.45, 0.95], scarlet: [0.09, 0.03, 0.40, 0.95],
  hardpan: [0, 0, 0.10, 1], alkali: [0, 0, 0.04, 1], wash: [0.10, 0.02, 0.35, 0.90], dirt: [0.08, 0.09, 0.30, 0.60],
  ash: [0, 0, 0.25, 1], sinter: [0, 0, 0.15, 1], deadwood: [0.10, 0.10, 0.20, 0.90],
  basalt: [0, 0, 0.60, 1], lava: [0, 0, 0.30, 1], cliff: [0.05, 0.02, 0.50, 0.90], plateau: [0.08, 0.04, 0.40, 0.90],
};
const ROWS = Object.keys(GROUND_BLEND).length;
const KINDS = (() => {
  const a = new Float32Array(ROWS * 4);
  for (const k of Object.keys(GROUND_BLEND)) a.set(GROUND_GROWS[k] || GROUND_GROWS.wild, groundBlendRow(k) * 4);
  return a;
})();

// ── WHERE NOTHING GROWS ───────────────────────────────────────────────────────
// A texel a tile: r is KEEP's answer, g the way a park tile is mown (0 not, 1 its stripes run north, 2 east: windshield.js
// mownBlocks), or 3 for a road, whose edge the comic line follows. Everything here is what lies ON the ground and the floor's tables don't know: a building, a road, a park's
// paving. 1-100 keeps clear a circle that many two-hundredths of a tile, about the middle.
export const KEEP = { none: 0, walkNorth: 151, walkEast: 152, all: 255 };
// A park tile's dressing (windshield.js drawParkTile's cases): the grove's mulch, the pond's flags, the rest spot's paving, the
// flower bed's gravel, and the walk with its tree pit, whose way the seed picks. The formal ones lay out their own ground.
const PARK_KEEP = [84, 88, 68, 80];
// `raised` is whether the floor carries the cliffs (RENDER_TUNE.groundZ); where it doesn't, they're models, and bare.
// `earth`, if it's given, says which roads were never paved: the slum's dirt streets, which carry what the ground beside them does.
export function groundKitMask(map, n, wcx, wcy, parkVariant, tileSeed, raised, earth = null) {
  const out = new Uint8Array(n * n * 2), R = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const c = map[y] && map[y][x], o = (y * n + x) * 2, paved = !!(c && c.road && !(earth && earth(c)));
    if (paved && !c.bt) out[o + 1] = 3;
    if (!c || c.bt || c.cv || paved || c.mark || c.aa || c.cur || c.wv || c.kind === 'air' || (!raised && (c.cf || c.hi))) continue;
    out[o] = KEEP.all;
    if (c.biome !== 'park') continue;
    const seed = tileSeed(wcx + x - R, wcy + y - R), v = parkVariant(seed, c.pf);
    out[o] = v >= 5 ? KEEP.none : v === 4 ? ((seed & 2) === 2 ? KEEP.walkEast : KEEP.walkNorth) : PARK_KEEP[v];
    out[o + 1] = (seed & 1) === 1 ? 1 : 2;
  }
  return out;
}

const T = (metres) => (metres / TILE_M).toFixed(6);
const VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 aV;     // the cell across and down its patch, which blade or which side of a stone, which corner
layout(location = 1) in vec2 aR;     // its rank, 0 the last to go, and how far up the blade
layout(location = 2) in vec4 iP;     // the patch's place in the world in patches, and its corner in window tiles
uniform mat4 uViewProj;
uniform sampler2D uLut0, uLut1, uLut3, uLut4, uMask, uShoreT;
uniform int uMh;
uniform float uR, uCwarp;
uniform vec2 uWc;
uniform vec4 uKind[${ROWS}];
uniform vec4 uSet;       // cells across a patch, full, far, 1 for the stones
uniform vec3 uEyeP;
uniform float uUnder;    // the ground's height under the eye, so a hill doesn't read as distance
uniform vec2 uFwd;       // the way the eye looks along the ground
uniform float uPx;       // half a pixel per tile of depth
uniform vec4 uWind;      // the way it blows, how hard, seconds
uniform vec4 uAir;       // haze, its cap, the night's dim, the snow lying
uniform vec3 uHor;
uniform vec3 uFogCol;
uniform vec3 uFog;       // near, far, how much
uniform vec2 uFogH;
uniform vec3 uSunV;      // the way to the sun, and none of it at night
uniform float uGZOn;
uniform highp sampler2D uPropMap; uniform mat4 uPropVP; uniform float uPropOn; uniform float uPropTexel; uniform float uPropBias;
uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn; uniform float uFigTexel; uniform float uFigBias;
uniform highp sampler2D uSunT; uniform mat4 uSunVP; uniform vec3 uSunK;      // the city's sun map: on, texel, bias
uniform highp sampler2D uSunNT; uniform mat4 uSunNVP; uniform vec3 uSunNK;   // and its near cascade
uniform vec3 uShade;     // how dark each lies on the ground: the street furniture's, the people's, the buildings'
uniform vec4 uFeet[${FEET}];  // where somebody stands, and the end of the trail behind them
uniform int uFeetN;
uniform float uLine;     // the comic line, in pixels, and 0 for none
uniform sampler2D uLampG; uniform vec4 uLampK; uniform vec4 uLampD;   // the night on the ground and the street lamps in it (gl/lamp-ground.js)
out float vNight;        // the share of its day colour it keeps: the floor's own, at its root
out vec3 vLow;
out vec3 vTip;
out vec3 vP;
out vec4 vK;             // up the blade, the haze, the fog, the light left by the shade
out vec4 vE;             // its line: a blade's across and half its width, in pixels; or how a stone faces the eye and its height; then the line's own width, and 1 for a stone
${VNOISE_T_GLSL}
float pavedAt(float fx, float fy) { return texelFetch(uLut1, clamp(ivec2(floor(vec2(fx, fy))), ivec2(0), ivec2(uMh - 1)), 0).b; }
${COAST_GLSL}
float coastPaveAt(vec2 p) {
  p += uR; vec2 f = fract(p); ivec2 i = ivec2(floor(p)), m = ivec2(uMh - 1);
  return mix(mix(texelFetch(uShoreT, clamp(i, ivec2(0), m), 0).g, texelFetch(uShoreT, clamp(i + ivec2(1, 0), ivec2(0), m), 0).g, f.x),
             mix(texelFetch(uShoreT, clamp(i + ivec2(0, 1), ivec2(0), m), 0).g, texelFetch(uShoreT, clamp(i + ivec2(1), ivec2(0), m), 0).g, f.x), f.y);
}
${COAST_LAND_GLSL}
${GROUND_SHARES_GLSL}
${GROUND_HEIGHT_GLSL}
${HEIGHT_FOG_GLSL}
${PROP_SHADOW_GLSL}
${FIG_SHADOW_GLSL}
${lampGlsl('ground', 'moon')}
vec3 roll(ivec2 c, uint k) {
  uvec3 v = uvec3(uint(c.x), uint(c.y), k) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777216.0;
}
float sunMap(highp sampler2D m, mat4 vp, vec3 k, vec3 wp, out float cover) {
  vec3 p = (vp * vec4(wp, 1.0)).xyz * 0.5 + 0.5;
  vec2 e = min(p.xy, 1.0 - p.xy);
  cover = p.z > 1.0 ? 0.0 : clamp(min(e.x, e.y) * 10.0, 0.0, 1.0);
  if (cover <= 0.0) return 1.0;
  float r = p.z - k.z * 2.0, s = 0.0;
  for (int i = 0; i < 4; i++) s += step(r, textureLod(m, p.xy + (vec2(i & 1, i >> 1) - 0.5) * 1.5 * k.y, 0.0).r);
  return s * 0.25;
}
void main() {
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);   // nowhere, until it has earned a place
  vLow = vTip = vP = vec3(0.0); vK = vE = vec4(0.0); vNight = uAir.z;
  int N = int(uSet.x);
  bool stone = uSet.w > 0.5;
  ivec2 cell = ivec2(iP.xy) * N + ivec2(aV.xy);
  vec3 r = roll(cell, stone ? 11u : 3u), q = roll(cell, stone ? 29u : 17u);
  vec2 w = iP.zw + (aV.xy + 0.08 + 0.84 * r.xy) * (${PATCH} / uSet.x);
  float d = length(vec3(w, uUnder) - uEyeP);
  float keep = min(1.0, uSet.y * uSet.y / (d * d)) * (1.0 - smoothstep(uSet.z * 0.7, uSet.z, d));
  float grow = 1.0 - smoothstep(keep * 0.7, keep, aR.x);
  if (grow <= 0.0) return;
  // The tile it stands on, and what lies on that.
  vec2 tp = w + uR + 0.5, at = fract(tp) - 0.5;
  vec2 mk = floor(texelFetch(uMask, clamp(ivec2(floor(tp)), ivec2(0), ivec2(uMh - 1)), 0).rg * 255.0 + 0.5);
  float edge = mk.x < 101.0 ? length(at) - mk.x * 0.005 : mk.x == 151.0 ? min(abs(at.x) - 0.175, length(at - vec2(-0.30, 0.28)) - 0.074) : mk.x == 152.0 ? min(abs(at.y) - 0.175, length(at - vec2(0.28, -0.30)) - 0.074) : 1.0;
  if (mk.x < 0.5 || edge < 0.0) return;
  // The floor's own taps (gl/floor.js main).
  vec2 f = uR + landPoint(w), fr = fract(f);
  ivec2 hi = ivec2(uMh - 1), a = clamp(ivec2(floor(f)), ivec2(0), hi), b = min(a + 1, hi);
  vec4 s00 = texelFetch(uLut0, a, 0), s10 = texelFetch(uLut0, ivec2(b.x, a.y), 0), s01 = texelFetch(uLut0, ivec2(a.x, b.y), 0), s11 = texelFetch(uLut0, b, 0);
  vec4 m00 = texelFetch(uLut1, a, 0), m10 = texelFetch(uLut1, ivec2(b.x, a.y), 0), m01 = texelFetch(uLut1, ivec2(a.x, b.y), 0), m11 = texelFetch(uLut1, b, 0);
  vec4 g00 = texelFetch(uLut4, a, 0), g10 = texelFetch(uLut4, ivec2(b.x, a.y), 0), g01 = texelFetch(uLut4, ivec2(a.x, b.y), 0), g11 = texelFetch(uLut4, b, 0);
  vec4 qw = vec4((1.0 - fr.x) * (1.0 - fr.y), fr.x * (1.0 - fr.y), (1.0 - fr.x) * fr.y, fr.x * fr.y);
  if (max(max(m00.b, m10.b), max(m01.b, m11.b)) >= 0.5) { vec2 h = step(0.5, fr); qw = vec4((1.0 - h.x) * (1.0 - h.y), h.x * (1.0 - h.y), (1.0 - h.x) * h.y, h.x * h.y); }
  vec4 nat = step(0.5, vec4(g00.a, g10.a, g01.a, g11.a)), wn = qw * nat;
  float natK = dot(wn, vec4(1.0)), wet = dot(qw, vec4(s00.a, s10.a, s01.a, s11.a));
  // Short of the water: the shore's own strip of shingle or mud lies there.
  grow *= 1.0 - smoothstep(0.10, 0.26, wet);
  if (natK < 0.5 || grow <= 0.0) return;
  wn /= natK;
  vec2 aw = w + uWc;
  vec4 id = floor(vec4(g00.r, g10.r, g01.r, g11.r) * 255.0 + 0.5);
  vec4 sh = groundShares(wn, id, vec4(g00.g, g10.g, g01.g, g11.g), vec4(g00.b, g10.b, g01.b, g11.b), vec4(0.0), aw, 0.0004);
  float top = max(max(sh.x, sh.y), max(sh.z, sh.w));
  vec4 K = uKind[int(sh.x == top ? id.x : sh.y == top ? id.y : sh.z == top ? id.z : id.w)];
  // How thick it grows here: a lawn is even, dry growth gathers in patches with bare ground between, and feet wear it away.
  float patchy = vnoiseT(aw.x * 2.3 - 9.0, aw.y * 2.3 + 1.5), fine = vnoiseT(aw.x * 7.1 + 5.0, aw.y * 7.1 - 3.0);
  vec4 u = vec4(texelFetch(uLut3, a, 0).r, texelFetch(uLut3, ivec2(b.x, a.y), 0).r, texelFetch(uLut3, ivec2(a.x, b.y), 0).r, texelFetch(uLut3, b, 0).r);
  float worn = dot(u, qw), some = stone ? K.z * (0.4 + 1.2 * patchy) : K.y * mix(1.0, 0.10 + 3.4 * smoothstep(0.48, 0.80, patchy) * (0.25 + 1.3 * fine), 1.0 - K.y);
  if (!stone) some *= 1.0 - smoothstep(0.12, 0.5, worn + (fine - 0.5) * 0.3);
  // Snow buries most of it and lies on the rest.
  float snow = uAir.w;
  if (r.z >= some * (1.0 - 0.8 * smoothstep(0.15, 0.7, snow))) return;
  float hz = uGZOn > 0.5 ? groundHeight(aw) : 0.0;
  if (uGZOn > 0.5) { vec2 gr = vec2(groundHeight(aw + vec2(0.05, 0.0)), groundHeight(aw + vec2(0.0, 0.05))) - hz; grow *= 1.0 - smoothstep(0.018, 0.03, length(gr)); if (grow <= 0.0) return; }

  float lw = uLine * (1.0 - smoothstep(0.16, 0.42, d));
  if (lw > 0.0 && !stone) {
    vec2 side = abs(at.x) > abs(at.y) ? vec2(sign(at.x), 0.0) : vec2(0.0, sign(at.y));
    if (texelFetch(uMask, clamp(ivec2(floor(tp + side)), ivec2(0), ivec2(uMh - 1)), 0).g * 255.0 > 2.5) edge = min(edge, 0.5 - max(abs(at.x), abs(at.y)));
    float few = mix(1.0, 0.03 + 0.08 * smoothstep(0.50, 0.72, fine), smoothstep(0.2, 0.6, K.y));
    if (roll(cell, 71u).x > max(few, 1.0 - smoothstep(0.004, 0.017, edge))) lw = 0.0;
  }

  // ── its colour is the ground's, so it belongs to it ──
  vec3 base = s00.rgb * sh.x + s10.rgb * sh.y + s01.rgb * sh.z + s11.rgb * sh.w;
  float shade = dot(vec4(m00.g, m10.g, m01.g, m11.g), qw) * 2.0, turf = dot(vec4(m00.r, m10.r, m01.r, m11.r), sh);
  if (mk.y > 0.5 && fract(((mk.y < 1.5 ? at.x : at.y) + 0.5) * 2.0) < 0.5) base = mix(base, vec3(0.063, 0.118, 0.059), 0.5);
  base = mix(base, base * vec3(1.36, 1.14, 0.66), smoothstep(0.42, 0.72, vnoiseT(aw.x * 0.37 + 1.1, aw.y * 0.37 + 8.3)) * 0.70 * turf);
  base = mix(base, base * vec3(0.70, 0.86, 0.80), smoothstep(0.45, 0.75, vnoiseT(aw.x * 0.83 - 3.7, aw.y * 0.83 + 2.1)) * 0.60 * turf);
  base *= shade * (0.86 + 0.28 * q.z);
  vec3 p;
  if (stone) {
    float big = q.x * q.x * q.x, rad = mix(${T(0.012)}, ${T(0.055)}, big) * (0.8 + K.z) * grow;
    if (snow > 0.35 && big < snow) return;
    float ang = (aV.z + 0.35 * roll(cell, 40u + uint(aV.z)).x) * ${(Math.PI * 2 / SIDES).toFixed(6)} + q.y * 6.2832;
    vec2 e = vec2(cos(ang), sin(ang) * (0.62 + 0.38 * r.x));
    float c = cos(q.y * 17.0), s = sin(q.y * 17.0);
    p = vec3(mat2(c, s, -s, c) * e, 0.0) * rad * (aV.w < 0.5 ? 1.0 : aV.w < 1.5 ? 0.74 : 0.12);
    p.z = rad * (aV.w < 0.5 ? -0.25 : aV.w < 1.5 ? 0.42 + 0.16 * q.z : 0.62 + 0.2 * r.y);
    p += vec3(w, hz);
    float grey = dot(base, vec3(0.333));
    vLow = vTip = mix(base, vec3(grey), 0.35) * (0.80 + 0.55 * r.x);
    vLow = vTip = mix(vTip, vec3(0.86, 0.89, 0.94), smoothstep(0.1, 0.6, snow) * step(1.5, aV.w));
    // its line runs where it turns away from the eye and where it meets the ground
    float pxs = 2.0 * uPx * max(0.02, dot(p.xy - uEyeP.xy, uFwd));
    vec3 nr = normalize(vec3(mat2(c, s, -s, c) * vec2(cos(ang), sin(ang)), aV.w < 0.5 ? 0.1 : aV.w < 1.5 ? 0.9 : 6.0));
    vE = vec4(dot(nr, normalize(uEyeP - p)), (p.z - hz) / pxs, min(lw, rad / pxs * 0.22), 1.0);
  } else {
    float H = K.x * ${T(1)} * mix(0.55 + 0.75 * q.x, 0.30 + 1.30 * q.x * q.x, 1.0 - K.y) * (0.70 + 0.6 * patchy) * grow - snow * ${T(0.16)};
    if (H <= ${T(0.012)}) return;
    float ang = q.y * 6.2832 + aV.z * 2.39996, fb = fract(aV.z * 0.618 + q.z), t = aR.y;
    float h = H * (1.0 - 0.55 * fb), lean = 0.18 + 0.62 * fract(fb * 7.3 + r.x), drawn = lw / max(uLine, 1e-3), thick = smoothstep(0.35, 0.8, K.y);
    vec2 way = vec2(cos(ang), sin(ang));
    // Turf covers its cell; a wisp on bare ground is one clump, out of one root, and so is a tuft with the comic line on it.
    h *= 1.0 + 0.45 * drawn * thick; lean += 0.22 * drawn * thick;
    vec3 z = roll(cell, 50u + uint(aV.z));
    p = vec3(w + mix(way * ${T(0.018)} * fb, (z.xy - 0.5) * (${PATCH} / uSet.x) * 1.2, thick * (1.0 - drawn)), hz);
    vec2 foot = p.xy;
    p.xy += way * (h * lean * t * t);
    p.z += h * t * (1.0 - 0.28 * lean * t) - ${T(0.006)};
    // The trees' gust (gl/tree-kit.js treeGust), running over the ground the way it runs through them, and a shiver.
    float along = dot(aw, uWind.xy), gust = 1.0 + 0.32 * sin(uWind.w * 0.71 - along * 1.9) + 0.16 * sin(uWind.w * 1.93 - along * 4.3 + 1.7);
    float push = (0.10 + 0.75 * uWind.z) * uWind.z * gust + (0.025 + 0.13 * uWind.z) * sin(uWind.w * (2.2 + 1.2 * q.z) + q.y * 6.28 - along * 9.0);
    p.xy += uWind.xy * (h * push * t * t);
    p.z -= h * min(0.5, push * push * 0.45) * t * t;
    // Somebody's feet: over and away from the line they walk, flat under them and standing again by the end of their trail.
    float press = 0.0, rad = ${T(0.27)} + H * 0.75; vec2 aside = way;
    for (int i = 0; i < ${FEET}; i++) {
      if (i >= uFeetN) break;
      vec2 o = w - uFeet[i].xy, tr = uFeet[i].zw - uFeet[i].xy;
      float s = clamp(dot(o, tr) / max(dot(tr, tr), 1e-9), 0.0, 1.0);
      o -= tr * s;
      float k = (1.0 - smoothstep(rad * 0.5, rad, length(o))) * (1.0 - s * s * min(1.0, length(tr) / rad));
      if (k > press) { press = k; aside = o; }
    }
    if (press > 0.0) {
      press *= 1.0 - 0.22 * fb;
      vec2 to = normalize(aside + way * (rad * 0.3) + vec2(1e-6));
      p.xy = mix(p.xy, foot + to * (h * 1.25 * t), press);   // the whole blade shows, where a standing one is seen end on
      p.z = mix(p.z, hz + ${T(0.004)} + h * 0.12 * t, press);
    }
    // Never thinner than a pixel, or a lawn is a crawl of dots; and flat to the eye, so none is ever seen edge on.
    vec2 e = normalize(w - uEyeP.xy + vec2(1e-5));
    float depth = max(0.02, dot(w - uEyeP.xy, uFwd)), hw = max(${T(0.0046)} * (1.0 + K.x * 1.6) * min(2.2, inversesqrt(keep)), uPx * depth * 0.62) * (1.0 - 0.55 * t * t);
    float px = 2.0 * uPx * depth;   // a pixel here, in tiles
    hw *= 1.0 + 1.8 * drawn;
    lw = min(lw, hw / px * 0.55);   // the blade always wins: as it shrinks, so does its line
    hw += lw * px;
    if (aR.y > 0.99) hw = 0.0;
    float across = (aV.w - 0.5) * 2.0;
    p.xy += vec2(-e.y, e.x) * (across * hw);
    // heavier on the side away from the sun, which 'across' is turned to say
    vE = vec4(across * (dot(vec2(-e.y, e.x), uSunV.xy) > 0.0 ? -1.0 : 1.0), 1.0, 0.0, 0.0) * hw / px; vE.z = lw;
    vec3 straw = vec3(0.80, 0.70, 0.42) * (0.55 + 0.75 * dot(base, vec3(0.333)) * 2.0);
    float dry = clamp(K.w + (fine - 0.55) * 0.5 + (fb > 0.82 ? 0.25 : 0.0), 0.0, 1.0) * (1.0 - 0.45 * turf);
    // One side of a blade has the sun, and a blade between the eye and the sun is lit through.
    float sunny = 1.0 + (0.22 * dot(vec2(-way.y, way.x), uSunV.xy) + 0.22 * max(0.0, dot(e, uSunV.xy))) * step(0.02, uSunV.z);
    vLow = mix(base * vec3(0.55, 0.60, 0.54), straw * 0.52, dry * (1.0 - turf * 0.6));
    vTip = mix(base * (vec3(1.34, 1.34, 1.05) + (z.z - 0.5) * vec3(0.85, 0.70, 0.35)) + vec3(0.012, 0.024, 0.0), straw, dry * 0.75) * sunny;
    // Lying over, it shows its paler back from root to tip, which is what a track across a lawn is made of.
    vTip *= 1.0 + 0.30 * press; vLow = mix(vLow, vTip, 0.65 * press);
    vTip *= 1.0 + 0.16 * drawn; vLow *= 1.0 + 0.45 * drawn;   // a drawn blade is one clear shape, not dark at the foot
    // Far off a blade is a pixel, and has to be the ground's own colour or a lawn is a field of sparks.
    float off = smoothstep(0.45, 1.5, d) * 0.75;
    vTip = mix(vTip, base * 1.12, off); vLow = mix(vLow, base * 0.95, off);
    vec3 frost = vec3(0.86, 0.89, 0.94);
    vTip = mix(vTip, frost, clamp(snow * 1.4, 0.0, 0.85)); vLow = mix(vLow, frost, clamp(snow * 1.1, 0.0, 0.6)); base = mix(base, frost, clamp(snow * 1.4, 0.0, 0.85));
  }
  vP = p;
  gl_Position = uViewProj * vec4(p, 1.0);
  // ── the light and the air, as the floor has them ──
  vec3 root = vec3(w, hz);
  float dark = 0.0, cf = 0.0, cn = 0.0;
  if (uLampK.w > 0.5) vNight = lampGround(w, 0.0, 1.0);
  if (uPropOn > 0.0) dark = propShadow(root) * uShade.x;
  if (uFigOn > 0.0) dark = max(dark, figShadow(root) * uShade.y);
  if (uSunK.x > 0.5) {
    float lit = sunMap(uSunT, uSunVP, uSunK, root, cf);
    if (uSunNK.x > 0.5) { float near = sunMap(uSunNT, uSunNVP, uSunNK, root, cn); lit = mix(lit, near, cn); }
    dark = max(dark, (1.0 - lit) * uShade.z * (uLampK.w > 0.5 ? lampMoon(w, vNight) : 1.0));
  }
  // What makes a tip bright is the sun on it. In the shade it falls to the ground's own colour and never under it. With
  // glGroundSun off the ground's building shadows are hulls with a longest reach (windshield.js drawBuildingShadow), so past
  // that a blade is in the shade where the ground isn't, and a darker one was a black speck on a sunny lawn.
  if (!stone) { vTip = mix(vTip, base * 1.05, clamp(dark * 2.4, 0.0, 0.85)); vLow = mix(vLow, base * 0.85, clamp(dark * 1.5, 0.0, 0.5)); }
  float zd = max(gl_Position.w, 0.001), haze = uAir.y * (1.0 - smoothstep(0.0, (2.0 - uAir.y) / max(uAir.x, 0.05), uEyeP.z / zd));
  float ff = clamp((zd - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
  vK = vec4(stone ? 1.0 : aR.y, haze, 1.0 - (1.0 - ff * ff * uFog.z) * (1.0 - heightFog(uEyeP.z, p.z, zd, uFogH.x, uFogH.y)), 1.0 - dark);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in float vNight;
in vec3 vLow;
in vec3 vTip;
in vec3 vP;
in vec4 vK;
in vec4 vE;
uniform vec4 uInkF;      // the comic line's colour, and how strong
uniform vec4 uAirF;      // the night's dim, the cel look, 1 for the stones, how much the sun lights them
uniform vec3 uHorF;
uniform vec3 uFogColF;
uniform vec3 uSunV;
out vec4 outColor;
void main() {
  // Darker at the root, where a blade stands among the others; in the cel look, two flat tones.
  vec3 c = mix(vLow, vTip, uAirF.y > 0.0 ? step(0.38, vK.x) : sqrt(vK.x));
  if (uAirF.z > 0.5) {
    vec3 N = normalize(cross(dFdx(vP), dFdy(vP)));
    if (N.z < 0.0) N = -N;
    float l = max(0.0, dot(N, normalize(uSunV + vec3(0.0, 0.0, 1e-4))));
    if (uAirF.y > 0.0) l = l > 0.55 ? 0.85 : 0.35;
    c *= mix(0.80 + 0.25 * N.z, 0.55 + 0.75 * l, uAirF.w);
  }
  if (vE.z > 0.05) {
    float at = vE.w > 0.5 ? min(vE.x / max(fwidth(vE.x), 1e-4), vE.y) : (vE.y - abs(vE.x)) * (vE.x > 0.0 ? 0.75 : 1.3);
    c = mix(c, uInkF.rgb, (1.0 - smoothstep(vE.z - 0.5, vE.z + 0.5, at)) * min(1.0, vE.z) * uInkF.w);
  }
  c = c * (1.0 - vK.y) * vNight + uHorF * vK.y * uAirF.x;
  c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), clamp((1.0 - vNight) * 1.1, 0.0, 0.85));
  outColor = vec4(clamp(mix(c * vK.w, uFogColF, vK.z), 0.0, 1.0), 1.0);
}`, 'outColor');

// ── THE MESH ──────────────────────────────────────────────────────────────────
// A patch's blades (or stones) in a fixed shuffled order, each with its rank (0 the last to go), so the front of the mesh is
// an even scatter of the patch at any length: [cell x, cell y, which].
function meshOrder(n, each) {
  let s = 0x2545F491;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const a = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let k = 0; k < each; k++) a.push([x, y, k]);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** { v, i, per, parts, far }: six bytes a corner (cell x, y, piece, corner, rank, height), the indices, how many a blade or a
 * stone, and for grass the same blades at one triangle each, for the patches further off. */
export function groundKitMesh(stones) {
  const n = stones ? STONES : TUFTS, order = meshOrder(n, stones ? 1 : BLADES), v = [], idx = [], far = [];
  let k = 0;
  order.forEach(([x, y, b], c) => {
    const rank = Math.floor(c / order.length * 256);
    if (stones) {
      for (let ring = 0; ring < 3; ring++) for (let s = 0; s < SIDES; s++) v.push(x, y, s, ring, rank, 0);
      for (let ring = 0; ring < 2; ring++) for (let s = 0; s < SIDES; s++) {
        const a = k + ring * SIDES + s, b = k + ring * SIDES + (s + 1) % SIDES;
        idx.push(a, b, b + SIDES, a, b + SIDES, a + SIDES);
      }
      for (let s = 1; s + 1 < SIDES; s++) idx.push(k + SIDES * 2, k + SIDES * 2 + s, k + SIDES * 2 + s + 1);
      k += SIDES * 3;
    } else {
      for (const [side, h] of [[0, 0], [1, 0], [0, 140], [1, 140], [0, 255]]) v.push(x, y, b, side, rank, h);
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
      far.push(k, k + 1, k + 4);
      k += 5;
    }
  });
  return { v: new Uint8Array(v), i: new Uint16Array(idx), per: idx.length / order.length, parts: order.length, far: far.length ? new Uint16Array(far) : null };
}
// How much of the mesh a patch `d` tiles off draws: the shader's `keep`, at the patch's nearest point.
export const keepAt = (d, R) => { const e = Math.min(1, Math.max(0, (d / R.far - 0.7) / 0.3)); return Math.min(1, R.full * R.full / Math.max(1e-6, d * d)) * (1 - e * e * (3 - 2 * e)); };

// ── THE PATCHES IN VIEW ───────────────────────────────────────────────────────
// Nearest first, so the ones in front hide the ones behind before they're shaded. Four floats a patch (iP), and how much
// of the mesh each draws in twelfths. `vp` is the frame's matrix; a patch goes if its ball is wholly outside it.
export const LEVELS = 12, FAR_LEVEL = 5;   // at this level and under (9 m off), a blade is one triangle
export function groundKitPatches(d, eye, vp, R, out = { data: new Float32Array(1024), runs: [], n: 0 }) {
  out.runs.length = 0; out.n = 0;
  // `under` is the ground's height below the eye. On a slope the ground round it is higher or lower, so more of it is kept.
  const under = d.under || 0, n = d.n, half = (n - 1) / 2, rad = PATCH * 0.7072 + 0.02 + (d.slopes ? 0.4 : 0), list = [];
  const pl = [];
  for (let i = 0; i < 4; i++) {   // left, right, bottom, top of the frame
    const s = i & 1 ? -1 : 1, r = i >> 1, p = [0, 1, 2, 3].map((c) => vp[c * 4 + 3] + s * vp[c * 4 + r]);
    const l = Math.hypot(p[0], p[1], p[2]) || 1; pl.push(p.map((x) => x / l));
  }
  const wl = Math.hypot(vp[3], vp[7], vp[11]) || 1;
  const x0 = Math.floor((eye[0] + d.wcx - R.far) / PATCH), x1 = Math.floor((eye[0] + d.wcx + R.far) / PATCH);
  const y0 = Math.floor((eye[1] + d.wcy - R.far) / PATCH), y1 = Math.floor((eye[1] + d.wcy + R.far) / PATCH);
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const x = i * PATCH - d.wcx, y = j * PATCH - d.wcy, cx = x + PATCH / 2, cy = y + PATCH / 2;
    const tx = Math.floor(cx + half + 0.5), ty = Math.floor(cy + half + 0.5);
    if (tx < 1 || ty < 1 || tx > n - 2 || ty > n - 2 || !d.mask[(ty * n + tx) * 2]) continue;
    const flat = Math.hypot(Math.max(0, Math.abs(cx - eye[0]) - PATCH / 2), Math.max(0, Math.abs(cy - eye[1]) - PATCH / 2));
    const near = Math.hypot(flat, eye[2] - under), keep = keepAt(near, R);
    if (near >= R.far || keep <= 0) continue;
    if (vp[3] * cx + vp[7] * cy + vp[11] * under + vp[15] < -rad * wl) continue;
    if (pl.some((p) => p[0] * cx + p[1] * cy + p[2] * under + p[3] < -rad)) continue;
    list.push([Math.max(1, Math.ceil(keep * LEVELS)), near, i, j, x, y]);
  }
  list.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  if (out.data.length < list.length * 4) out.data = new Float32Array(list.length * 8);
  for (const [lv, , i, j, x, y] of list) {
    const o = out.n * 4;
    out.data[o] = i; out.data[o + 1] = j; out.data[o + 2] = x; out.data[o + 3] = y;
    const last = out.runs[out.runs.length - 1];
    if (last && last.lv === lv) last.n++; else out.runs.push({ lv, at: out.n, n: 1 });
    out.n++;
  }
  return out;
}

// ── WHOSE FEET ────────────────────────────────────────────────────────────────
// `folk` is [{ t, x, y }] in the world's tiles, you first. Hands back { at, n }: four floats each in the window's tiles, where
// they stand and the end of the trail behind them. The end goes after them at its own pace (TRAIL), so it's a line while
// they walk and nothing once they've stood a moment. `trails` is the caller's Map, one entry a person.
const TRAIL = { ms: 1500, long: 0.11, jump: 0.3, forget: 1500 };
export function groundKitFeet(trails, folk, now, wcx, wcy, out = { at: new Float32Array(FEET * 4), n: 0 }) {
  out.n = 0;
  for (const f of folk) {
    if (out.n >= FEET) break;
    let q = trails.get(f.t);
    if (!q || Math.hypot(f.x - q.hx, f.y - q.hy) > TRAIL.jump || now - q.at > TRAIL.forget) trails.set(f.t, q = { x: f.x, y: f.y });
    else {
      const k = 1 - Math.exp(-Math.max(0, now - q.at) / TRAIL.ms);
      q.x += (f.x - q.x) * k; q.y += (f.y - q.y) * k;
      const d = Math.hypot(q.x - f.x, q.y - f.y);
      if (d > TRAIL.long) { q.x = f.x + (q.x - f.x) * TRAIL.long / d; q.y = f.y + (q.y - f.y) * TRAIL.long / d; }
    }
    q.hx = f.x; q.hy = f.y; q.at = now;
    out.at.set([f.x - wcx, f.y - wcy, q.x - wcx, q.y - wcy], out.n++ * 4);
  }
  if (trails.size > FEET * 4) for (const [t, q] of trails) if (now - q.at > TRAIL.forget) trails.delete(t);
  return out;
}

// ── THE LAYER ─────────────────────────────────────────────────────────────────
const UNITS = { uLut0: 0, uLut1: 1, uLut3: 2, uLut4: 3, uMask: 4, prop: 5, fig: 6, uSunT: 7, uSunNT: 8, uShoreT: 9, lamp: 10, gz: 13 };   // valuenoise.js has 14
export function createGroundKitLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'groundkit');
  const loc = {};
  for (const k of ['uViewProj', 'uLut0', 'uLut1', 'uLut3', 'uLut4', 'uMask', 'uShoreT', 'uLandEase', 'uMh', 'uR', 'uCwarp', 'uWc', 'uKind', 'uSet', 'uEyeP', 'uUnder', 'uFwd', 'uPx', 'uWind', 'uAir', 'uHor', 'uFogCol', 'uFog', 'uFogH', 'uSunV',
    'uFeet', 'uFeetN', 'uLine', 'uInkF', 'uGZOn', 'uSunT', 'uSunVP', 'uSunK', 'uSunNT', 'uSunNVP', 'uSunNK', 'uShade', 'uVNoise', 'uAirF', 'uHorF', 'uFogColF', ...LAMP_GROUND_UNIFORMS, ...PROP_SHADOW_UNIFORMS, ...FIG_SHADOW_UNIFORMS]) loc[k] = gl.getUniformLocation(prog, k);
  loc.gzTex = gl.getUniformLocation(prog, 'uGZTex'); loc.gzRect = gl.getUniformLocation(prog, 'uGZRect'); loc.gzK = gl.getUniformLocation(prog, 'uGZK');
  const parts = [false, true].map((stones) => {
    const m = groundKitMesh(stones), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.UNSIGNED_BYTE, false, 6, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, true, 6, 4);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.i, gl.STATIC_DRAW);
    let farIx = 0;
    if (m.far) {   // after the others in the one buffer
      const all = new Uint16Array(m.i.length + m.far.length);
      all.set(m.i); all.set(m.far, farIx = m.i.length);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
    }
    const ib = gl.createBuffer(); gl.enableVertexAttribArray(2); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
    return { vao, ib, farIx, per: m.per, count: m.parts, stones, R: stones ? REACH.stones : REACH.tufts, across: stones ? STONES : TUFTS, list: undefined };
  });
  let mask = null, maskTag = null, gzTex = null, gzTag = null;

  // d: FLOOR_STATE.groundKit (windshield.js groundKitFrame). s: the floor's state, whose tables `opts.lut` holds.
  function draw(cam, d, s, cssH, opts = {}) {
    const lut = opts.lut, eye = opts.eye;
    if (!d || !s || !lut || !lut.tex4 || lut.mh !== d.n || !eye || eye[2] - d.under > EYE_MAX) return 0;
    const vp = mat4f(viewProjMatrix(cam, cssH));
    for (const p of parts) p.list = groundKitPatches(d, eye, vp, p.R, p.list);
    if (!parts[0].list.n && !parts[1].list.n) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    const tex = (name, t, ty = gl.TEXTURE_2D) => { gl.activeTexture(gl.TEXTURE0 + UNITS[name]); gl.bindTexture(ty, t); gl.uniform1i(loc[name], UNITS[name]); };
    tex('uLut0', lut.tex); tex('uLut1', lut.tex1); tex('uLut3', lut.tex3); tex('uLut4', lut.tex4); tex('uShoreT', lut.tex2);
    gl.uniform1f(loc.uLandEase, s.lut2 && lut.tex2 ? 1 : 0);
    if (!mask) { gl.activeTexture(gl.TEXTURE0 + UNITS.uMask); mask = texture2D(gl, { w: d.n, h: d.n, format: gl.RG8, base: gl.RG, filter: gl.NEAREST }); }
    tex('uMask', mask);
    if (maskTag !== d.mask) { maskTag = d.mask; gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, d.n, d.n, 0, gl.RG, gl.UNSIGNED_BYTE, d.mask); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); }
    bindValueNoise(gl, loc.uVNoise);
    bindPropShadow(gl, loc, UNITS.prop, opts.prop || null);
    bindFigShadow(gl, loc, UNITS.fig, opts.fig || null);
    bindLampGround(gl, loc, UNITS.lamp, s.lampGround);
    // The city's sun maps (context.js worldSun and nearFrame). Bound every draw, on or off.
    const S = opts.sun && opts.sun.tex ? opts.sun : null, SN = S && opts.sunN && opts.sunN.tex ? opts.sunN : null;
    tex('uSunT', S ? S.tex : null); tex('uSunNT', SN ? SN.tex : null);
    if (S) gl.uniformMatrix4fv(loc.uSunVP, false, S.vp);
    if (SN) gl.uniformMatrix4fv(loc.uSunNVP, false, SN.vp);
    gl.uniform3f(loc.uSunK, S ? 1 : 0, S ? S.texel || 0 : 0, S ? S.bias || 0 : 0);
    gl.uniform3f(loc.uSunNK, SN ? 1 : 0, SN ? SN.texel || 0 : 0, SN ? SN.bias || 0 : 0);
    gl.uniform3f(loc.uShade, opts.prop ? opts.prop.ground : 0, opts.fig ? opts.fig.ground : 0, s.sunGround > 0 ? Math.min(s.sunGround, 0.95) : d.shade * 0.55);
    // The ground's height, only where it isn't 0 as far as this reaches (windshield.js groundFlatRadius).
    const gz = opts.gz, gzT = gz && gz.height && !(gz.gzFlat > REACH.tufts.far + 0.5) ? gz.height : null;
    gl.uniform1f(loc.uGZOn, gzT ? 1 : 0);
    if (gzT && gzT !== gzTag) { gzTag = gzT; gzTex = uploadGroundHeight(gl, gzTex, gzT, UNITS.gz); }
    bindGroundHeight(gl, loc, UNITS.gz, gzTex, gzT, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniformMatrix4fv(loc.uViewProj, false, vp);
    gl.uniform1i(loc.uMh, d.n); gl.uniform1f(loc.uR, (d.n - 1) / 2); gl.uniform1f(loc.uCwarp, s.cwarp || 0); gl.uniform2f(loc.uWc, d.wcx, d.wcy);
    gl.uniform4fv(loc.uKind, KINDS);
    gl.uniform3f(loc.uEyeP, eye[0], eye[1], eye[2]); gl.uniform1f(loc.uUnder, d.under);
    const fl = Math.hypot(s.sinh || 0, s.cosh || 0) || 1;
    gl.uniform2f(loc.uFwd, (s.sinh || 0) / fl, -(s.cosh || 0) / fl);
    gl.uniform1f(loc.uPx, 0.5 / Math.max(1, s.depth || 400));
    gl.uniform4f(loc.uWind, d.wind[0], d.wind[1], d.wind[2], d.wind[3]);
    gl.uniform4f(loc.uAir, s.hz, s.hazeMax, s.nm, s.snow || 0);
    gl.uniform3f(loc.uHor, s.hor[0], s.hor[1], s.hor[2]); gl.uniform3f(loc.uHorF, s.hor[0], s.hor[1], s.hor[2]);
    const fc = s.fogCol || [0, 0, 0];
    gl.uniform3f(loc.uFogCol, fc[0], fc[1], fc[2]); gl.uniform3f(loc.uFogColF, fc[0], fc[1], fc[2]);
    gl.uniform3f(loc.uFog, s.fogNear == null ? 6 : s.fogNear, s.fogFar == null ? 34 : s.fogFar, s.fogAmt || 0);
    gl.uniform2f(loc.uFogH, s.fogH || 0, opts.fogHScale > 0 ? opts.fogHScale : 0.5);
    gl.uniform3f(loc.uSunV, d.sun[0], d.sun[1], d.sun[2]);
    const feet = d.feet;
    gl.uniform1i(loc.uFeetN, feet ? feet.n : 0);
    if (feet && feet.n) gl.uniform4fv(loc.uFeet, feet.at);
    const ic = cityInkCol(INK);
    gl.uniform1f(loc.uLine, opts.ink > 0 ? INK_PX * Math.max(1, (cam.W || 900) / 900) : 0);
    gl.uniform4f(loc.uInkF, ic[0], ic[1], ic[2], 0.85 * Math.min(1, opts.ink || 0));
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let tris = 0;
    for (const p of parts) {
      if (!p.list.n) continue;
      gl.uniform4f(loc.uSet, p.across, p.R.full, p.R.far, p.stones ? 1 : 0);
      gl.uniform4f(loc.uAirF, s.nm, s.toon > 0 ? 1 : 0, p.stones ? 1 : 0, d.day);
      gl.bindVertexArray(p.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.ib); gl.bufferData(gl.ARRAY_BUFFER, p.list.data.subarray(0, p.list.n * 4), gl.STREAM_DRAW);
      for (const r of p.list.runs) {
        const thin = p.farIx && r.lv <= FAR_LEVEL, count = Math.min(p.count, Math.ceil(p.count * r.lv / LEVELS)) * (thin ? 3 : p.per);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, r.at * 16);
        gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, thin ? p.farIx * 2 : 0, r.n);
        tris += count / 3 * r.n;
      }
    }
    gl.bindVertexArray(null);
    // A depth map left on a unit another pass draws into is a feedback loop.
    for (const k of ['prop', 'fig', 'uSunT', 'uSunNT']) { gl.activeTexture(gl.TEXTURE0 + UNITS[k]); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.BLEND);
    return tris;
  }
  return { draw };
}
declareProgram(VERT, FRAG);
