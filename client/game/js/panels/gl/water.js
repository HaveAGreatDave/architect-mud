// THE SEA, AS ACTUAL GEOMETRY.
// Every other water in GLASS is paint on a flat plane: 'floor.js' recovers its world point assuming
// z = 0, so nothing occludes, the horizon is a ruled line and a hull sits on glass.
// ⚠ PARALLAX IN THE FLOOR DIVERGES. The fixed point d <- d0 * (1 - H(A + d*dir) / EH) contracts by
// (d0 / EH) * |grad H|; with 'uEH' 0.12 tiles in a cab and d past 40 that's 20 to 35, so one
// iteration overshoots and two diverge. Mode-7 is all grazing past the near rows. So: vertices.
// ── WHAT IS DISPLACED, AND WHAT IS NOT ────────────────────────────────────────────────────────
// ⚠ THE MESH CARRIES THE ROLL, THE FRAGMENT SHADER THE CHOP. The chop trains (1.09, 1.20, 0.60
// tiles) would need ~13 vertices per tile, 470x470 over a 36-tile window; the 8.6-tile roll needs
// three. Sixty times cheaper, and chop is what a normal map is for.
// ── THE GRID IS STATIC, WHICH IS THE OTHER HALF OF THE COST ───────────────────────────────────
// ⚠ NOTHING IS REBUILT PER FRAME. The buffer is a unit grid in tile offsets from the camera's
// ground point, built once; camera, clock and sea state are uniforms. One draw, zero uploads.
// ⚠ THE GRID FOLLOWS THE CAMERA, SO THE PHASE MUST NOT: sample the wave at each vertex's world
// position, not its index, or the sea travels with you (why the old per-client 'seaScroll' went).
// ── WHY IT IS ITS OWN LAYER AND NOT 'solids.js' ───────────────────────────────────────────────
// solids.js only projects finished flat-shaded polygons; flat-shading the sea would lose the foam,
// glitter, whitecaps, surf band and sheen.
import { viewProjMatrix, mat4f, zRow, NEAR } from './camera.js';
import { SEA_GLSL } from './sea-glsl.js';
import { SHORE_GLSL, SHORE_D0, SHORE_DQ } from './shore-glsl.js';
import { COAST_SEA_GLSL, COAST_FIELD_GLSL, bindCoast } from './coast-glsl.js';
import { SEA_DETAIL_GLSL, SEA_DETAIL_AMT, bindSeaDetail } from './sea-detail.js';
import { seaSlopeVariance, SEA_FOAM_LEAD, SEA_FOAM_RAMP, SEA_FOAM_A, SURF_DEPTH_Q, SEA_K, SEA_TILE_M } from '../../../../shared/sea-swell.js';
import { declareProgram, layerProgram } from './programs.js';
import { createSeaFoam } from './sea-foam.js';
import { createSeaLip } from './sea-lip.js';
import { BREAK_GLSL } from '../../../../shared/sea-breakers.js';
import { linearOut, applyLinOut } from './colour.js';
import { REFL_REPROJ_GLSL, bindReflReproj } from './mirror.js';

// ⚠ THE SAME SIX AS THE SHADER'S OWN 'NEON_MAX', AND THEY HAVE TO AGREE — the GLSL one is inside a
// template literal and cannot read this, which is the arrangement floor.js's MAX_WET already has.
const NEON_MAX = 6;
const NEON_P = new Float32Array(NEON_MAX * 4);
const NEON_C = new Float32Array(NEON_MAX * 3);
const EMPTY_NEON = [];

// How far the displaced patch reaches, in tiles, and how many vertices per tile. 3/tile carries an
// 8.6-tile swell with ~26 vertices across a wavelength, which is smooth; past the rim the flat
// floor takes over and the two are crossfaded so there is no ring.
//
// ⚠ THE RIM FADE IS NOT DECORATION. Displaced sea meeting flat sea at full amplitude is a visible
// circular step the size of the patch, and it MOVES WITH YOU, which is worse than either surface.
// ⚠ THE DENSITY IS SET BY THE SHORTEST TRAIN IN THE MESH, NOT BY THE LONGEST. The 8.6-tile swell
// is smooth at 3 per tile; the 3.2-tile WIND SEA is not — at 3 it gets 9.6 vertices a wavelength
// and reads as faceted, which on a steep wave is the one artefact that looks like broken geometry
// rather than like weather. 5 gives it 16, and the reach comes in to pay for it: a wave you can
// see individually is a near-field thing anyway, and past the rim the flat floor carries the sea.
// ⚠ THE PATCH IS TWICE THE RADIUS AND A THIRD OF THE TRIANGLES, WHICH IS THE WHOLE REASON A BIGGER
// SEA IS AFFORDABLE. A uniform grid at this radius is 504 divisions a side — 254,000 cells, four
// times what 14 tiles cost — and it spends almost all of them where nothing fine is being drawn:
// the chop is only displaced inside 'glSeaChopR' (6 tiles), so past that the shortest thing the
// mesh has to resolve is the wind sea, and a cell a tile and a half across carries that with room.
// Graded, 28 tiles costs 140 divisions a side: 19,600 cells against the 63,504 the 14-tile uniform
// grid was already paying. ⚠ It is the standard answer for ocean rendering and it is here for the
// standard reason — the eye is at the centre, so that is the only place resolution is worth buying.
// ⚠ THE WHOLE PATCH IS SIZED IN THE SEA'S METRES, AND EVERY TILE FIGURE HERE IS THAT DIVIDED BY SEA_K
// (sea-swell.js). The waves are SEA_K shorter in tiles, so the same grid over the same metres carries
// the same samples a wave at the same triangle count.
export const PATCH_R = 28 / SEA_K;
// The radius of the FINE zone. ⚠ IT MUST NOT FALL BELOW 'glSeaChopR', because the chop is the only
// thing in this sea short enough to need nine samples a tile: displaced in a cell it cannot resolve,
// a 0.6-tile wave does not read as rougher water, it reads as torn geometry — and silently, because
// the LIGHTING goes on describing a smooth wave over the top of it. 'gl:sea' asserts the pair.
const PATCH_FINE_R = 6 / SEA_K;
// The coarse zone's target spacing, in tiles. Set against the shortest wave still DISPLACED out
// there — the wind sea — at about five samples across it.
const PATCH_RIM_STEP = 1.4 / SEA_K;
export const PATCH_PER_TILE = 9 * SEA_K;
const RIM_FADE = 5 / SEA_K;      // tiles of crossfade at the outer edge
// ── THE FAR BAND: THE SWELL OUT TO THE HORIZON ────────────────────────────────────────────────
//
// Past PATCH_R the sea was the flat floor: correctly LIT, so a storm swell read as texture, but with
// no height, so nothing stood above the horizon. A third, coarse tier carries the LONG SWELL alone
// out to PATCH_FAR_R, and far crests break the skyline in bad weather.
//
// ⚠ ONLY THE ROLL IS DISPLACED OUT THERE. It is 25.6 tiles, so PATCH_FAR_STEP carries it at over
// six samples a wave; the wind sea (9.9 tiles) would alias into zigzags at that spacing, so it hands
// over to the normal map across the old rim exactly as the chop does at glSeaChopR — lit everywhere,
// geometry only where the grid can carry it.
//
// ⚠ AND IT IS CHEAP BECAUSE THE GRID IS SEPARABLE AND GRADED: the tier adds about 60 divisions a
// side at four tiles each, so the whole mesh goes from ~19k cells to ~35k — a disc three times the
// radius for under twice the cells. glSeaFar 0 folds the fade back to PATCH_R: the far cells are
// still in the buffer but carry alpha 0 and discard, and the picture is the sea as it shipped.
const PATCH_FAR_R = 120 / SEA_K;
export const PATCH_FAR_STEP = 4 / SEA_K;
export const FAR_FADE = 24 / SEA_K;     // tiles of crossfade at the far edge, deep in the haze by then
// ⚠ KEEP IN STEP WITH THE MAX_WAKES IN THE VERTEX SHADER — GLSL cannot read a JS constant, so this
// is the second statement of one number and the array it sizes is silently truncated if it shrinks.
const MAX_WAKES = 6;

// ── ROTOR DOWNWASH ON THE SEA ────────────────────────────────────────────────────────────────
// A VTOL low over water (rotorWashes in windshield.js: the helis, the Drake, the Merlin, yours or
// anyone's) presses a shallow crater under its disc, beats the chop and the wind sea flat there, and
// runs a train of rings outward. One function, read by both shaders: the vertex shader displaces by
// the height, the fragment shader lights by the slope, so the rings the light shows are the rings
// the mesh moved. `fine` adds a short ripple to the slope only, which the mesh is too coarse to carry.
// ⚠ THE RING'S CLOCK IS A FIXED 6.0 rad/s, a multiple of 0.01 like every other time term on this
// sea, or seaClock's wrap puts a seam through it. The rotor's rpm sets how strong the wash is, never
// how fast the rings run.
// uWashP: x, y (the window frame the wakes use), reach in tiles, strength 0..1.
const MAX_WASH = 4;
const WASH_GLSL = `
#define MAX_WASH ${MAX_WASH}
uniform highp int uNWash;
uniform vec4  uWashP[MAX_WASH];
uniform float uWashAmp;   // the rings' height in tiles at full strength
float rotorWash(vec2 p, float t, float fine, out vec2 slope, out float calm, out float froth) {
  float h = 0.0;
  slope = vec2(0.0); calm = 0.0; froth = 0.0;
  for (int i = 0; i < MAX_WASH; i++) {
    if (i >= uNWash) break;
    vec4 s = uWashP[i];
    vec2 d = p - s.xy;
    float r = length(d);
    float q = r / s.z;
    if (q >= 1.0) continue;
    vec2 u = d / max(r, 1e-4);
    float k = s.w;
    // The crater: pressed down under the disc, the water pushed out from the middle.
    float cr = exp(-q * q * 5.0);
    float hh = -0.6 * cr;
    float dr = 6.0 * q * cr / s.z;
    // The rings, about three and a half across the reach, running out and dying as they go.
    float lam = max(0.2, s.z * 0.3);
    float K = 6.2831853 / lam;
    float env = smoothstep(0.1, 0.32, q) * (1.0 - smoothstep(0.55, 1.0, q)) / (1.0 + 2.5 * q);
    float ph = r * K - t * 6.0;
    hh += sin(ph) * env;
    dr += cos(ph) * K * env;
    if (fine > 0.0) {
      float fenv = (1.0 - smoothstep(0.15, 0.7, q)) * fine;
      dr += cos(r * K * 3.3 - t * 9.0 + sin(atan(d.y, d.x) * 7.0) * 1.5) * K * 3.3 * 0.12 * fenv;
    }
    h += hh * k;
    slope += u * dr * k;
    calm = max(calm, k * (1.0 - smoothstep(0.25, 0.85, q)));
    // White water torn up round the crater's lip, where the wash hits the surface and turns out.
    float lip = exp(-(q - 0.3) * (q - 0.3) / 0.012);
    froth = max(froth, k * lip * (0.55 + 0.45 * sin(ph * 0.5 + atan(d.y, d.x) * 5.0)));
  }
  slope *= uWashAmp;
  return h * uWashAmp;
}
`;

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aOff;     // tile offset from the camera's ground point

uniform mat4  uViewProj;
uniform vec2  uA;        // the camera's ground point, in the window frame the floor uses
uniform float uT;
uniform float uRoll;     // the long swell's amplitude, in tiles
uniform float uPatchR;
uniform float uRimFade;
uniform float uFarR;     // the far band's outer radius; 0 = no far band, the sea as it shipped
uniform float uFarFade;
uniform float uWind;     // the wind sea's amplitude, in tiles
uniform float uWakeAmp;  // how tall a boat's own disturbance stands, in tiles
uniform float uShelter;  // 0 = open sea everywhere, 1 = land upwind takes the swell away
uniform float uShoal;    // how far, in tiles, a crest is dragged along the shore as it shallows
uniform float uRefract;  // refraction over the whole shelf (seaRefract); 0 = the one-tile warp alone
uniform vec2  uSeaRot;   // (cos, sin) of the sea's heading: it runs downwind; (1, 0) is as shipped
uniform sampler2D uDepthT; // the seabed depth, metres x 4 in r (client/shared/seabed.js)
uniform float uSurf;     // 0 = waves fade out toward the beach as shipped, 1 = they shoal, lean and break
uniform float uFace;     // the breaker's steep face and hollow (seaSurfFace); 0 is the lean alone, as shipped
uniform float uChopR;    // tiles within which the chop is real geometry rather than a normal
uniform float uAmp;      // the chop's own amplitude, in tiles
uniform float uSpread;   // 0 = the single-train sea that shipped, 1 = the full spectral band
uniform sampler2D uLut0; // rgb = tile colour, a = waterness — the SAME lut the floor reads
uniform sampler2D uLut1; // a = how sheltered this tile is: 0 against a beach, 1 in open water
uniform int   uMh;
uniform float uR;        // the window's half-width in tiles

// Up to MAX_WAKES boats, as the two things a wake needs: where it is and which way it points
// (xy = position, zw = unit heading), and how fast it is going, how wide it is, how tall its wake
// stands and how much bow crest it carries (x, y, z, w).
#define MAX_WAKES 6
uniform int   uNWake;
uniform vec4  uWakeP[MAX_WAKES];
uniform vec4  uWakeS[MAX_WAKES];
// The own hull in the chase view (ownHullWash in windshield.js): position and heading, half sizes and deck.
uniform vec4  uHullP;
uniform vec4  uHullS;

out vec2  vWorld;        // window-frame world position, which is what the floor calls wx/wy
out float vWater;        // waterness at this vertex
out float vRim;          // 1 in the middle of the patch, 0 at its outer edge
out float vH;            // the height this vertex was actually displaced to
out float vWake;         // how much of that height a hull put there, for the foam below
out float vShelter;      // 0 against a beach, 1 in open water — land upwind takes the sea away
out float vDepthM;       // the seabed's depth here, in metres (client/shared/seabed.js)
out vec2  vDrawn;        // where the vertex is DRAWN: a breaker slides ahead of the point it was sampled at
out vec2  vShore;        // tiles out from the waterline, and the kind of shore (gl/shore-glsl.js)
out vec2  vSea;          // the way out to sea, for a wave that runs square to the shore
out float vPave;         // how near paving is: a quay is a wall, so its water is deep to the edge
out vec2  vShoal;        // how far the sampling position was warped, so the fragment agrees
out float vJ;            // the breaker fold's Jacobian: 1 unfolded, near 0 at a breaking lip

${SEA_GLSL}
${WASH_GLSL}
${BREAK_GLSL}
${COAST_SEA_GLSL}

// ⚠ THE SAME CLAMPED texelFetch THE FLOOR USES. A different sampling rule here is a mesh whose
// edge disagrees with the coast the floor is painting, which is a seam along every shoreline.
float waterAt(vec2 p) {
  vec2 f = vec2(uR, uR) + p;
  ivec2 i = ivec2(floor(f));
  vec2 fr = f - floor(f);
  float s00 = texelFetch(uLut0, clamp(i,               ivec2(0), ivec2(uMh - 1)), 0).a;
  float s10 = texelFetch(uLut0, clamp(i + ivec2(1, 0), ivec2(0), ivec2(uMh - 1)), 0).a;
  float s01 = texelFetch(uLut0, clamp(i + ivec2(0, 1), ivec2(0), ivec2(uMh - 1)), 0).a;
  float s11 = texelFetch(uLut0, clamp(i + ivec2(1),    ivec2(0), ivec2(uMh - 1)), 0).a;
  return s00 * (1.0 - fr.x) * (1.0 - fr.y) + s10 * fr.x * (1.0 - fr.y)
       + s01 * (1.0 - fr.x) * fr.y         + s11 * fr.x * fr.y;
}

// ⚠ THE SAME CLAMPED RULE AS waterAt, and for the same reason: a different sampling rule between
// the two planes puts the shelter a texel off the water it belongs to, which is a calm strip
// lying beside a coast rather than along it.
float shelterAt(vec2 pt) {
  vec2 f = vec2(uR, uR) + pt;
  ivec2 i = ivec2(floor(f));
  vec2 fr = f - floor(f);
  float s00 = texelFetch(uLut1, clamp(i,               ivec2(0), ivec2(uMh - 1)), 0).a;
  float s10 = texelFetch(uLut1, clamp(i + ivec2(1, 0), ivec2(0), ivec2(uMh - 1)), 0).a;
  float s01 = texelFetch(uLut1, clamp(i + ivec2(0, 1), ivec2(0), ivec2(uMh - 1)), 0).a;
  float s11 = texelFetch(uLut1, clamp(i + ivec2(1),    ivec2(0), ivec2(uMh - 1)), 0).a;
  return s00 * (1.0 - fr.x) * (1.0 - fr.y) + s10 * fr.x * (1.0 - fr.y)
       + s01 * (1.0 - fr.x) * fr.y         + s11 * fr.x * fr.y;
}

// The seabed's depth in metres, off the plane windshield.js builds from client/shared/seabed.js.
// ⚠ THE SAME CLAMPED BILINEAR RULE AS waterAt, or the surf breaks a texel off the water it is in.
float depthAt(vec2 pt) {
  vec2 f = vec2(uR, uR) + pt;
  ivec2 i = ivec2(floor(f));
  vec2 fr = f - floor(f);
  float s00 = texelFetch(uDepthT, clamp(i,               ivec2(0), ivec2(uMh - 1)), 0).r;
  float s10 = texelFetch(uDepthT, clamp(i + ivec2(1, 0), ivec2(0), ivec2(uMh - 1)), 0).r;
  float s01 = texelFetch(uDepthT, clamp(i + ivec2(0, 1), ivec2(0), ivec2(uMh - 1)), 0).r;
  float s11 = texelFetch(uDepthT, clamp(i + ivec2(1),    ivec2(0), ivec2(uMh - 1)), 0).r;
  float v = s00 * (1.0 - fr.x) * (1.0 - fr.y) + s10 * fr.x * (1.0 - fr.y)
          + s01 * (1.0 - fr.x) * fr.y         + s11 * fr.x * fr.y;
  return v * ${(255 / SURF_DEPTH_Q).toFixed(4)};
}
// How near paving is, off the depth plane's green (windshield.js coastPaveFill).
float coastPaveAt(vec2 pt) {
  vec2 f = vec2(uR, uR) + pt;
  ivec2 i = ivec2(floor(f)), m = ivec2(uMh - 1);
  vec2 fr = f - floor(f);
  float a = texelFetch(uDepthT, clamp(i, ivec2(0), m), 0).g, b = texelFetch(uDepthT, clamp(i + ivec2(1, 0), ivec2(0), m), 0).g;
  float c = texelFetch(uDepthT, clamp(i + ivec2(0, 1), ivec2(0), m), 0).g, d = texelFetch(uDepthT, clamp(i + ivec2(1), ivec2(0), m), 0).g;
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}
// The shore, off its blue and alpha (windshield.js seabedDepthBytes).
vec2 shoreAt(vec2 pt) {
  vec2 f = vec2(uR, uR) + pt;
  ivec2 i = ivec2(floor(f)), m = ivec2(uMh - 1);
  vec2 fr = f - floor(f);
  vec2 a = texelFetch(uDepthT, clamp(i, ivec2(0), m), 0).ba, b = texelFetch(uDepthT, clamp(i + ivec2(1, 0), ivec2(0), m), 0).ba;
  vec2 c = texelFetch(uDepthT, clamp(i + ivec2(0, 1), ivec2(0), m), 0).ba, d = texelFetch(uDepthT, clamp(i + ivec2(1), ivec2(0), m), 0).ba;
  vec2 v = mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
  return vec2(v.x * ${(255 / SHORE_DQ).toFixed(4)} - ${SHORE_D0.toFixed(1)}, v.y);
}
${COAST_FIELD_GLSL}
void main() {
  vec2 w = uA + aOff;
  vWorld = w;
  // ⚠ 'wf' IS WHERE THE TILES ARE READ AND 'w' IS WHERE THE WATER IS. The coast bends the read
  // (gl/coast-glsl.js), so the shelf, the shelter and the surf follow the shore the floor painted.
  mat2 coastJ;
  vec2 wf = coastField(w, coastJ);
  float water = waterAt(wf);
  vWater = water;

  // ⚠ THE GRADIENT IS OFF THE SAME waterAt THE MESH ALREADY SAMPLES, at one tile — a second
  // sampling rule would put the shore normal a texel from the shore it belongs to.
  vec2 gW = vec2(waterAt(wf + vec2(1.0, 0.0)) - waterAt(wf - vec2(1.0, 0.0)),
                 waterAt(wf + vec2(0.0, 1.0)) - waterAt(wf - vec2(0.0, 1.0))) * coastJ;
  // ⚠ THE DEPTH GRADIENT, one tile each way, the same sampling rule as the waterness one above. It
  // points out to sea across the whole shelf, where the waterness gradient is zero a tile out.
  vec2 gH = vec2(depthAt(wf + vec2(1.0, 0.0)) - depthAt(wf - vec2(1.0, 0.0)),
                 depthAt(wf + vec2(0.0, 1.0)) - depthAt(wf - vec2(0.0, 1.0))) * coastJ;
  // The swell's unit wavevector in WORLD axes: the authored one, carried out of the sea's frame.
  vec2 kdir = seaUnturn(vec2(0.8529, 0.5224), uSeaRot);
  float hM = depthAt(wf);
  vec2 sw = seaRefract(seaShoal(w, water, gW, uShoal), hM, gH, kdir, uRefract);
  vShoal = sw - w;

  float r = length(aOff);
  // The near rim still fades the WIND SEA; the far band fades the roll. With no far band the two are
  // one fade and every term reads exactly what it did.
  float rimNear = clamp((uPatchR - r) / max(0.001, uRimFade), 0.0, 1.0);
  float farOn = step(uPatchR + 0.001, uFarR);
  vRim = farOn > 0.5 ? clamp((uFarR - r) / max(0.001, uFarFade), 0.0, 1.0) : rimNear;
  float windK = farOn > 0.5 ? rimNear : 1.0;

  // ⚠ AMPLITUDE TAPERS ON WATERNESS, NOT ON DISTANCE. 'waterW' is simultaneously the shoreline
  // COORDINATE the floor places the surf band, the snow line and the bank lip against — 0.5 is the
  // waterline — so a mesh that stood up at full height right to the beach would disagree with all
  // three about where the water starts, and would push a wall of sea through the sand. Squared, so
  // it is zero at the waterline and full only in genuinely open water. Physically this is right
  // anyway: waves shoal.
  float deep = clamp((water - 0.5) * 2.0, 0.0, 1.0);
  // ⚠ SHELTER MULTIPLIES THE AMPLITUDE AND MUST NOT TOUCH THE CHOP. A harbour is flat in the
  // SWELL, not glass: the short wind waves are generated locally over metres and are there even
  // in a dock, so taking them away too turns every sheltered basin into a mirror.
  float shel = mix(1.0, shelterAt(wf), uShelter);
  vShelter = shel;
  // ⚠ SHELTER COMES FIRST because the surf reads the height of the wave ARRIVING: a harbour's
  // sheltered swell is small, so it shoals further in and breaks at the edge of the quay.
  vDepthM = hM;
  vPave = coastPaveAt(w);
  vShore = shoreAt(wf);
  vSea = gH / max(1e-4, length(gH));
  float H0 = seaH0(uRoll, uWind) * shel;
  float gate = seaShoalGain(deep, hM, H0, uSurf) * vRim;

  // ⚠ INTO THE SEA'S FRAME HERE AND NOWHERE ELSE in this shader: 'w' stays the world point the
  // wakes, the rim and gl_Position read, and only the samples of the sea itself are rotated.
  vec2 sp = seaFrame(w, uSeaRot);
  vec2 swR = seaFrame(sw, uSeaRot);
  float ph = seaPh(sp, uT);
  // The rotor wash, worked out first: it beats the short seas flat under the disc (calm), and its
  // own crater and rings go on top below. The long swell runs under it untouched.
  vec2 rwSlope; float rwCalm, rwFroth;
  float rwH = uNWash > 0 ? rotorWash(w, uT, 0.0, rwSlope, rwCalm, rwFroth) : 0.0;
  if (uNWash == 0) rwCalm = 0.0;
  float h = seaRoll(swR, uT, uRoll * gate * shel, uSpread) + seaWind(swR, uT, ph, uWind * gate * shel * windK, uSpread) * (1.0 - 0.7 * rwCalm);

  // ── AND THE CHOP GETS A SILHOUETTE, NEAR THE EYE ────────────────────────────────────────────
  //
  // The chop has always been a NORMAL and never geometry, which is the honest split at range and
  // the single biggest thing between this sea and a spectral one up close: a normal map lights a
  // surface that is still flat, so a crest a metre from the hull has no edge, occludes nothing and
  // does not break the horizon. Within a few tiles of the eye that is the difference between water
  // and a photograph of water.
  //
  // ⚠ IT IS TAPERED HARD AND THAT IS THE WHOLE COST STORY. Carrying a 0.6-tile wave in a vertex
  // grid needs about eight vertices across it, so displacing chop over the WHOLE patch means a
  // grid sixty times denser than the swell needs — the arithmetic at the top of this file. Near
  // the eye is where silhouette reads at all, so it is displaced over a few tiles and faded out,
  // and past that the normal carries it exactly as it always did.
  //
  // ⚠ AND THE LIGHTING NEEDS NO CHANGE, which is what makes this cheap rather than a second seam:
  // the fragment normal comes from the same height field either way, so it describes the chop
  // whether or not the mesh has also moved to it. Displaced or not, the two agree.
  float chopF = clamp((uChopR - r) / max(0.001, uChopR * 0.4), 0.0, 1.0);
  float hPreChop = h;
  h += seaChop(sp, uT, ph) * uAmp * gate * chopF;
  h = hPreChop + (h - hPreChop) * (1.0 - 0.8 * rwCalm);   // beaten flat under a rotor
  // ⚠ ON 'deep' AND NOT 'gate': the wash is the craft's, not the sea's, so a sheltered harbour gets
  // it at full height, but it still can't push a ring through a beach.
  h += rwH * deep;
  // The breaker's forward pitch, on the swell, in the surf zone only.
  h += seaSurfLean(swR, uT, uRoll * gate * shel) * seaSurfZone(hM, H0) * smoothstep(0.0, 0.5, deep) * uSurf;
  // And the face it stands up into before it goes over.
  if (uFace > 0.0) h += seaSurfFace(swR, uT, uRoll * gate * shel, seaSurfZone(hM, H0) * smoothstep(0.0, 0.5, deep) * uSurf, uFace);

  // ── AND WHAT THE BOATS HAVE DONE TO IT ──────────────────────────────────────────────────────
  //
  // ⚠ SUMMED, NOT MAXED. Two boats crossing leave a chop where their wakes meet, and that
  // interference IS what a busy anchorage looks like; taking the strongest would draw one wake
  // passing cleanly through another, which is the one thing water never does.
  //
  // ⚠ AND GATED ON THE SAME 'deep', so a wake cannot push a trough through a beach.
  float wk = 0.0;
  for (int i = 0; i < MAX_WAKES; i++) {
    if (i >= uNWake) break;
    wk += uWakeS[i].z * seaWake(w, uWakeP[i].xy, uWakeP[i].zw, uWakeS[i].x, uWakeS[i].y, uWakeS[i].w);
  }
  wk *= gate;
  vWake = wk;
  h += wk * uWakeAmp;

  // ── AND THE OPEN SEA'S BREAKERS (client/shared/sea-breakers.js) ──────────────────────────────
  // The crest stands up and runs ahead of itself for the few seconds a breaker lasts. The lift is
  // taken everywhere the mesh reaches; the forward slide only in the fine zone, since the rim's
  // vertices are as far apart as the bump is wide and sliding them would only tear the mesh.
  vec2 bkSlide = vec2(0.0), bkG = vec2(0.0), bkD = vec2(1.0, 0.0); float bkJ = 1.0;
  if (uNBrk > 0) seaBreakers(w, smoothstep(0.0, 0.5, deep) * vRim, h, bkSlide, bkG, bkJ, bkD);
  bkSlide *= 1.0 - smoothstep(${(PATCH_FINE_R * 0.8).toFixed(4)}, ${(PATCH_FINE_R * 1.05).toFixed(4)}, r);

  // ── AND NOT OVER HER DECK ───────────────────────────────────────────────────────────────────
  // A powerboat's chase hull (not the Keel, drawn at true size: TRUE_SIZE_CLS in windshield.js) is
  // a fifth of her true length with about a third of her true freeboard, so her
  // own bow crest and the chop near the eye stood over her deck where the helm, at true size on the
  // same sea, was dry. Round her plan the sea is held under her deck, eased out past her ends and
  // sides, so the chase shows what the helm does.
  if (uHullS.w > 0.0) {
    vec2 hr = w - uHullP.xy;
    float al = abs(dot(hr, uHullP.zw)) / uHullS.x, ac = abs(dot(hr, vec2(-uHullP.w, uHullP.z))) / uHullS.y;
    float lee = (1.0 - smoothstep(1.0, 1.5, al)) * (1.0 - smoothstep(1.0, 2.5, ac));
    float cap = uHullS.z - 0.006;
    if (h > cap) h = mix(h, cap + (h - cap) * 0.15, lee);
  }

  vH = h;
  // ── AND THE BREAKER FOLDS ───────────────────────────────────────────────────────────────────
  // A height field can't stand a face up, so in the surf zone the vertex also slides along the
  // swell (seaBreakFold): water bunches under the crest and the top runs ahead of its base. Only
  // the drawn position moves; vWorld stays the point the sea was sampled at, so the fragment reads
  // the same wave and corrects its slope by the Jacobian.
  float zoneV = seaSurfZone(hM, H0) * smoothstep(0.0, 0.5, deep) * uSurf * vRim;
  vec2 fold = seaBreakFold(swR, uT, zoneV);
  vJ = fold.y;
  vDrawn = w + normalize(kdir) * fold.x + bkSlide;
  gl_Position = uViewProj * vec4(vDrawn, h, 1.0);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec2  vWorld;
in float vWater;
in float vRim;
in float vH;
in float vWake;
in float vShelter;
in vec2  vShoal;
in float vDepthM;
in vec2  vDrawn;
in float vPave;
in vec2  vShore;
in vec2  vSea;
in float vJ;

uniform vec2  uSeaRot;   // the same heading the vertex shader sampled in
uniform float uT;
uniform float uRoll;
uniform float uAmp;       // the chop's amplitude, for the normal
uniform float uWind;      // the wind sea's amplitude
uniform float uState;     // 0 glass, 1 gale — the spindrift rides on this
uniform float uFoam;      // the wv above which water is breaking, solved from Monahan coverage
uniform float uSurf;      // the surf zone, as in the vertex shader
uniform float uFace;      // the breaker's face, as in the vertex shader
uniform float uBore;      // the broken wave's bore of white water; 0 is the thin lip that shipped
uniform float uTear;      // how torn the foam's edge is; 0 is the smooth threshold that shipped
// ⚠ UNITS 3 AND 4. The floor holds 0 and 1 for its two LUTs, this layer holds 2 for the one it
// borrows, and mirror.js already clears a unit before its prepass because ground.js leaves a
// sampler bound — a collision is a failed draw, and a failed draw draws NOTHING and says nothing.
uniform sampler2D uRefl;
uniform sampler2D uSky;
uniform float uReflOn;
uniform float uReflGain;   // 0..32, where 32 is as hard as Fresnel says it should reflect
uniform float uReflBend;   // how far the wave normal drags the lookup, in PIXELS
uniform float uSkyOn;
uniform vec2  uReflVP;
${REFL_REPROJ_GLSL}
uniform vec3  uSkyTop;
uniform vec3  uSkyHor;
uniform vec2  uWindDir;   // where the wind is going, for the spindrift streaks
uniform float uSeaLit;
uniform float uSpread;   // 0 = the single-train sea that shipped, 1 = the full spectral band
uniform float uSss;       // the backlit-crest gain; 0 is the sea exactly as it shipped
// Foam left on the water where a hull has already been. xy = position in the same window frame
// vWorld uses, z = how fresh (1 just laid, 0 dispersed), w = 1 when this point joins the next.
#define FOAM_MAX 32
uniform int   uFoamN;
uniform vec4  uFoamP[FOAM_MAX];
uniform vec4  uFoamBox;   // minx, miny, maxx, maxy — the loop is skipped outside it
uniform float uFoamBeam;  // the widest hull in the buffer, in tiles
uniform float uFoamSpread;
// The foam left on the water (gl/sea-foam.js): r = how much, over a square uFoamFS tiles wide from uFoamFO.
uniform sampler2D uFoamF;
uniform vec2  uFoamFO;
uniform float uFoamFS;
uniform float uFoamMatte;  // 1 lays foam over the water as a matte surface; 0 adds it as light, as shipped
// The city's own lights, for the streak each one lays down the water toward you. xyz = ground
// point and height in the frame vWorld uses, w = reach in tiles.
#define NEON_MAX 6
uniform int   uNeonN;
uniform vec4  uNeonP[NEON_MAX];
uniform vec3  uNeonC[NEON_MAX];
uniform float uNeonGain;  // 0 is the sea exactly as it shipped
// ⚠ Cox & Munk slope variance: x along the wind, y across it. The AXIS is 'uWindDir', which this
// shader already carries for the spindrift — one wind, so the streaks and the glitter cannot be set
// to disagree about which way it is blowing.
uniform vec2  uSig2;
uniform vec3  uSunDir3;   // the sun as a real 3-vector
uniform vec3  uMoonDir3;
uniform float uNight;
uniform float uNm;        // the night dim the floor applies, so the two agree after dark
uniform vec3  uHor;       // horizon colour, what a grazing sea mirrors
uniform vec3  uBody;      // the water's own body colour, from the biome
// ── THE EYE IS UNDER THE SURFACE ──────────────────────────────────────────────────────────────
// 0 while the camera is clear of the water and 1 once it is a band's depth under — see
// 'seaSubmersion' in sea-swell.js for why it is a band rather than a boolean.
uniform float uUnder;
uniform float uUnderD;    // how deep, in tiles, for the extinction
uniform float uUnderExt;  // extinction strength; 0 is water you can see across for ever
uniform vec3  uEye;       // camera position in the same frame, z in tiles
uniform float uRain;      // how hard it's raining here now, 0-1: the drops pocking the surface near the eye
uniform float uHz;
uniform float uHazeMax;
uniform float uFarR;     // the far band, as in the vertex shader
uniform float uPatchR;
uniform float uFarBody;  // how much water colour a far crest keeps against the sky; 0 = hazed to the sky
uniform float uDepth;     // vertical focal length, for the haze ramp
uniform sampler2D uLut0, uLut1;   // the floor's planes again, for the waterline per pixel
uniform highp int uMh;   // ⚠ highp said out loud: a fragment int is mediump, and the vertex shader's isn't
uniform float uR;
uniform float uChopR;      // as in the vertex shader: past here the chop is only light
uniform float uDeepCol;    // colour by depth: sand through the shallows (glSeaDepth); 0 is one blue
uniform float uChopFade;   // the chop's lattice handed to the baked surface with distance (glSeaChopFade)
uniform float uShoreWash, uShoreKinds;   // the shore's own waves and edges (glShoreWash, glShoreKinds)
uniform float uSeaFine, uFoamTex, uCaustic, uClouds;   // glSeaFine, glSeaFoamTex, glSeaCaustic, glSeaClouds
uniform float uRough;      // reflect along the reflected ray, off a rough sea (glSeaRough)

out vec4 fragColor;
// Green water over the deck: her plan (centre, heading), and (half-length, half-beam, deck z, gain).
// uHullS.w 0 switches it off. See ownHullWash in windshield.js.
uniform vec4  uHullP;
uniform vec4  uHullS;

${SEA_GLSL}
${SEA_DETAIL_GLSL}
${WASH_GLSL}
${BREAK_GLSL}
${COAST_SEA_GLSL}
${SHORE_GLSL}
// Waterness at a tile point, the floor's own clamped bilinear read, square at a quay as the floor's is.
float gQuay = 0.0;   // 1 where coverAt found a quay: this bit of the edge is a wall
float coverAt(vec2 p) {
  vec2 f = vec2(uR) + p, fr = f - floor(f);
  ivec2 i = ivec2(floor(f)), m = ivec2(uMh - 1);
  float a = texelFetch(uLut0, clamp(i, ivec2(0), m), 0).a, b = texelFetch(uLut0, clamp(i + ivec2(1, 0), ivec2(0), m), 0).a;
  float c = texelFetch(uLut0, clamp(i + ivec2(0, 1), ivec2(0), m), 0).a, d = texelFetch(uLut0, clamp(i + ivec2(1), ivec2(0), m), 0).a;
  if (uShoreKinds > 0.0 && vPave > 0.01
   && max(max(texelFetch(uLut1, clamp(i, ivec2(0), m), 0).b, texelFetch(uLut1, clamp(i + ivec2(1, 0), ivec2(0), m), 0).b),
          max(texelFetch(uLut1, clamp(i + ivec2(0, 1), ivec2(0), m), 0).b, texelFetch(uLut1, clamp(i + ivec2(1), ivec2(0), m), 0).b)) >= 0.5) {
    fr = smoothstep(vec2(0.47), vec2(0.53), fr);
    gQuay = 1.0;
  }
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}

// ── CAT'S PAWS: GUSTS RUNNING OVER THE WATER ─────────────────────────────────────────────────────
// A gust roughens the water under it within a second, so on a breezy day the sea carries darker,
// rougher patches tens of metres across that run downwind faster than any wave. 0 between gusts,
// 1 under one. Laid out in the wind's frame, longer along it than across, and drifting at about the
// wind's own speed (1.26 rad/s on a 0.9 rad/tile train is ~1.4 tiles/s, ~10 m/s).
// ⚠ EVERY TIME TERM IS A MULTIPLE OF 0.01 rad/s, like the rest of the sea, or 'seaClock' wraps
// with a seam across the patches every ten and a half minutes.
float seaGust(vec2 p, vec2 wd, float t) {
  float a = dot(p, wd), c = dot(p, vec2(-wd.y, wd.x));
  float g1 = sin(a * 0.90 - t * 1.26 + 1.6 * sin(c * 0.41 + t * 0.07));
  float g2 = sin(a * 0.53 + c * 0.37 - t * 0.74 + 1.2 * sin(a * 0.23 - c * 0.61));
  float g = 0.5 + 0.5 * (0.6 * g1 + 0.4 * g2) * (0.7 + 0.3 * sin(c * 0.29 - a * 0.17 - t * 0.24));
  return smoothstep(0.45, 0.8, g);
}

void main() {
  // ⚠ THE WATERLINE IS READ PER PIXEL, WITH THE FLOOR'S OWN RULE (coastPoint), paving and all. The
  // mesh's own waterness is smooth where that rule switches, and is as coarse as its cells far off;
  // this is what makes the sea stop exactly where the floor starts painting land.
  // ⚠ AT THE POINT DRAWN, NOT THE POINT SAMPLED. A breaker folds ahead of itself, so tested at 'vWorld'
  // the surf ran up over the sand in tile-shaped steps whenever a wave came in.
  vec2 gdx = dFdx(vDrawn), gdy = dFdy(vDrawn);   // for the reads made inside a branch
  float cover = uCoast > 0.5 ? coverAt(coastPoint(vDrawn)) : vWater;
  // Against paving the edge is a wall, so it's cut close and drawn over the floor's own soft blend of
  // concrete into sea; a beach keeps the wide fade.
  float wall = uCoast * (uShoreKinds > 0.0 ? gQuay : smoothstep(0.3, 0.8, vPave));
  // Where the wash is drawn the floor has the sheet on the land, so the sea starts at the waterline and
  // clears to the ground over the first few metres of a beach; rock goes down faster.
  float shoreN = 1.0 - smoothstep(0.84, 0.99, vPave), rockS = smoothstep(0.6, 0.9, vShore.y), mudS = 1.0 - smoothstep(0.05, 0.35, vShore.y);
  vec2 edgeW = mix(vec2(0.35, 0.6), mix(vec2(0.47, 0.86), vec2(0.47, 0.66), rockS), uShoreWash * shoreN);
  edgeW = mix(edgeW, vec2(0.17, 0.25), wall);
  if (cover < edgeW.x) discard;   // the alpha below is 0 here
  // ⚠ THE FRAGMENT MUST USE THE WARP THE VERTEX SHADER APPLIED, carried across rather than
  // recomputed: the mesh is displaced at its vertices and shaded per pixel, so two independent
  // reads of the tile grid put the lighting on crests a fraction of a tile from the ones the
  // geometry actually bent.
  vec2 sp = vWorld + vShoal;
  // The sea is sampled in its own frame; foam trails, spindrift and the tear stay in world axes.
  vec2 spR = seaFrame(sp, uSeaRot);
  float ph = seaPh(spR, uT);
  float wv = seaChop(spR, uT, ph);
  // ⚠ A SECOND SAMPLE, FOR THE FOAM ALONE. 'wv' above also drives the surface shading, so shifting
  // it wholesale would slide the lighting off the geometry it is describing.
  // With the foam net it's read where the water is DRAWN: a breaker slides the surface along itself, and
  // foam read where it was sampled came out smeared down the wave in stripes. ⚠ Without the shoal's bend
  // either: that squeezes and stretches the plane to turn a long wave, and a ripple read through it is a
  // fan of stripes off every headland.
  vec2 spD = vDrawn;
  vec2 spF = mix(sp, spD, uFoamTex) - uWindDir * ${SEA_FOAM_LEAD.toFixed(3)};
  float wvF = seaChop(seaFrame(spF, uSeaRot), uT, ph);

  float deep = clamp((vWater - 0.5) * 2.0, 0.0, 1.0);
  float H0 = seaH0(uRoll, uWind) * vShelter;
  float gate = seaShoalGain(deep, vDepthM, H0, uSurf) * vRim;
  float zone = seaSurfZone(vDepthM, H0) * smoothstep(0.0, 0.5, deep) * uSurf;
  // ⚠ ONE SLOPE FOR EVERY TERM. The chop is not in the mesh, so its relief has to arrive as a
  // normal — and the roll and the wind sea ARE in the mesh, so their slopes have to be in the same
  // normal or the lighting and the silhouette disagree about which way a face is pointing.
  // ⚠ THE SAME SHELTER THE VERTEX SHADER DISPLACED BY. Leave it out and the lighting describes a
  // full sea over a harbour the mesh has already flattened — every crest lit that is not there.
  // ⚠ THE SAME WASH THE VERTEX SHADER DISPLACED BY, calm included, or the light describes chop on
  // water the mesh has already beaten flat.
  vec2 rwSlope = vec2(0.0); float rwCalm = 0.0, rwFroth = 0.0;
  if (uNWash > 0) rotorWash(vWorld, uT, 1.0, rwSlope, rwCalm, rwFroth);
  rwSlope *= deep;
  // ── THE CHOP HANDS OVER TO THE BAKED SURFACE WITH DISTANCE ──
  // Three sines are a lattice, and past the few tiles where the mesh carries them they are only
  // light: from the air the whole sea came out as fish scales. So their slope fades there and the
  // baked surface (320 waves, gl/sea-detail.js) takes over, read once more at a size like the chop's.
  // ⚠ THE SLOPE ONLY. The foam goes on testing the full chop, or the whitecaps' share moves.
  float farC = uSeaDetailAmt > 0.0 ? uChopFade * smoothstep(0.3 * uChopR, uChopR, length(uEye - vec3(vWorld, vH))) : 0.0;
  float ampW = uAmp * (1.0 - 0.8 * rwCalm) * (1.0 - 0.9 * farC), windW = uWind * (1.0 - 0.7 * rwCalm);
  vec2 dd = seaSlope(spR, uT, ph, ampW, uRoll * gate * vShelter, windW * gate * vShelter, uSpread);
  // ⚠ THE LEAN IS IN THE SLOPE TOO, or the lighting describes a symmetric wave the mesh is not.
  if (zone > 0.0) dd += seaSurfLeanD(spR, uT, uRoll * gate * vShelter) * zone;
  if (zone > 0.0 && uFace > 0.0) dd += seaSurfFaceD(spR, uT, uRoll * gate * vShelter, zone, uFace);
  // Cat's paws: visible from a light air up to a strong breeze; in a gale the whole sea is rough
  // and a gust has nothing left to change. Sheltered water gets the gust too, which is right: a
  // paw needs no fetch, so it's the one sign of wind on a harbour.
  float pawK = smoothstep(0.02, 0.12, uState) * (1.0 - 0.7 * smoothstep(0.35, 0.8, uState));
  // The lulls between paws are smoother, so the ripples average out to the sea it had before; with
  // pawK 0 the factor is exactly 1.
  float paw = pawK > 0.0 ? seaGust(vWorld, normalize(uWindDir + vec2(1e-5, 0.0)), uT) * pawK : 0.0;
  vec2 spN = uSeaFine > 0.0 || uFoamTex > 0.0 ? seaFrame(spD, uSeaRot) : spR;
  vec2 fine = seaDetail(spN, uT, uAmp);
  // And once more at a fifth of the size, for the ripples between your feet and a few boat lengths off,
  // where the first two reads are waves metres long and the water in front of you is blank.
  if (uSeaFine > 0.0) {
    float nearF = 1.0 - smoothstep(0.35, 1.6, length(uEye - vec3(vDrawn, vH)));
    if (nearF > 0.0) fine += seaDetail(spN * 4.7 + 3.1, uT * 1.7, max(uAmp, 0.0036)) * (0.55 * uSeaFine * nearF * (1.0 - 0.5 * mudS));   // a floor: a flat calm still ripples
  }
  if (farC > 0.001) fine += 0.9 * farC * seaDetail(spN * 0.37 + 11.3, uT * 0.6, uAmp);
  dd += fine * smoothstep(0.0, 0.5, deep) * (1.0 - 0.45 * pawK + 1.6 * paw);   // gl/sea-detail.js: the fine surface
  dd = seaUnframe(dd, uSeaRot);   // the slope back out into world axes, where N is built
  // ── THE WAVES THAT REACH THE SHORE (glShoreWash; gl/shore-glsl.js) ──
  // In the last couple of tiles the waves run by their distance from the waterline, square to it, and
  // each arrives as the wash starts up the sand. Light and foam only: they're a hand to knee high, and
  // the swell under them is still the mesh's. shoreD is tiles out, shoreF their foam.
  float shoreD = mix(cover - 0.5, vShore.x, max(wall, smoothstep(0.3, 0.45, cover - 0.5))), shoreF = 0.0;
  if (uShoreWash > 0.0 && shoreD < 3.0) {
    vec2 aw = vDrawn + uWc;
    float sea = smoothstep(0.0, 0.05, uRoll) * mix(0.35, 1.0, vShelter);
    float reach = mix(0.40, 2.4, sea);
    float phS = shorePhase(aw, uT) + shoreLag(shoreD), u = fract(phS), n = floor(phS);
    float size = shoreSize(n);
    // Not one long line: each comes in in lengths, different every wave.
    float len = smoothstep(-0.55, 0.35, sin(aw.x * 2.3 + 1.8 * sin(aw.y * 1.7 + n * 2.1)) * 0.6 + sin(aw.y * 2.9 - 1.6 * sin(aw.x * 1.3 - n * 1.7)) * 0.6);
    float env = (1.0 - smoothstep(0.45 * reach, reach, shoreD)) * smoothstep(-0.02, 0.03, shoreD) * shoreN * uShoreWash * size;
    float calmM = 1.0 - 0.85 * mudS;
    float ahead = smoothstep(0.86, 1.0, u), front = 1.0 - smoothstep(0.02, 0.13, u);
    float dh = (ahead > 0.0 ? 7.0 : -6.0 * exp(-6.0 * u)) * 0.62 / sqrt(max(shoreD, 0.0) + 0.04);
    dd += vSea * (dh * env * calmM * mix(0.006, 0.020, sea));
    shoreF = env * calmM * len * (front * mix(0.45, 1.0, sea) + exp(-4.0 * u) * mix(0.15, 0.55, sea));
    // Rock keeps the water in front of it churned, and a quay throws a little back.
    shoreF = max(shoreF, rockS * shoreN * (1.0 - smoothstep(0.05, 0.10 + 0.25 * sea, shoreD)) * (0.35 + 0.65 * exp(-3.0 * fract(phS - shoreLag(shoreD)))) * mix(0.4, 1.0, sea));
    shoreF = max(shoreF, wall * (1.0 - smoothstep(0.015, 0.05 + 0.05 * sea, shoreD)) * mix(0.25, 0.7, sea) * uShoreWash);
  }
  dd += rwSlope;                  // already in world axes: the wash is centred on the craft, not the sea
  // The open sea's breakers: the lift's slope, and the face their fold squeezed, steepened by 1/J
  // along the way each is travelling. Worked out per pixel, so a breaker on the coarse rim is lit
  // sharp even where the mesh can only carry its height.
  if (uNBrk > 0) {
    float bH = 0.0, bJ = 1.0; vec2 bS = vec2(0.0), bG = vec2(0.0), bD = vec2(1.0, 0.0);
    seaBreakers(vWorld, smoothstep(0.0, 0.5, deep) * vRim, bH, bS, bG, bJ, bD);
    dd += bG;
    if (bJ < 0.999) dd += bD * dot(dd, bD) * (1.0 / max(bJ, 0.12) - 1.0);
  }
  // The breaker fold squeezed this stretch of surface by vJ along the swell, so its slope that way
  // is steeper by 1/vJ. One Jacobian for the mesh and the light, or the face is lit as a gentle one.
  if (vJ < 0.999) {
    vec2 kd = normalize(seaUnturn(vec2(0.8529, 0.5224), uSeaRot));
    dd += kd * dot(dd, kd) * (1.0 / max(vJ, 0.12) - 1.0);
  }
  // ── THE RAIN LANDING ON IT (uRain, the rain falling now) ──
  // Drops pock the surface: each cell of about 40 cm takes a drop at its own moment and a ring runs out from it, the
  // same rings as in the puddles (gl/ground.js), here as slope, so the reflection, the highlight and the glitter all
  // show them. Near the eye only: a ring under a pixel is noise, and from far off a rained-on sea just looks rougher,
  // which the chop already is.
  if (uRain > 0.001) {
    float near = 1.0 - smoothstep(0.6, 1.6, length(uEye.xy - vWorld));
    if (near > 0.001) {
      vec2 rp = vWorld / 0.0224, rs = vec2(0.0);
      float rate = 0.55 + 1.1 * uRain;
      for (int k = 0; k < 2; k++) {
        vec2 q = rp + float(k) * vec2(0.37, 0.61);
        vec2 cc = floor(q), fq = fract(q) - 0.5;
        float h = fract(sin(dot(cc, vec2(127.1, 311.7)) + float(k) * 17.13) * 43758.5453);
        float age = fract(uT * rate + h);
        vec2 d = fq - (vec2(fract(h * 13.7), fract(h * 71.3)) - 0.5) * 0.5;
        float r = length(d), w = (r - age * 0.45) / 0.05;
        // the slope of a ring is its profile's derivative across it, pointing outward
        rs += (r > 1e-4 ? d / r : vec2(0.0)) * (-2.0 * w * exp(-w * w) * (1.0 - age));
      }
      dd += rs * (0.06 * uRain * near);
    }
  }
  vec3 N = normalize(vec3(-dd.x, -dd.y, 1.0));

  vec3 toEye = uEye - vec3(vWorld, vH);
  float dist = length(toEye);
  vec3 V = toEye / max(0.0001, dist);

  // Schlick. A steep view sees the body colour, a grazing one mirrors the sky.
  float cosI = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - cosI, 5.0);
  // The sine of the angle the reflection looks up at. ⚠ OFF THE REFLECTED RAY: read off the angle of
  // view, a wave tilted by d moved the sky by d, and a mirror moves it by 2d, so waves showed about
  // half the contrast they should.
  float rEl = cosI;
  if (uRough > 0.0) {
    rEl = mix(cosI, abs(reflect(-V, N).z), uRough);
    // And the sea mirrors less at a grazing angle than flat water does, because the waves too small
    // or too far to draw turn facets toward the eye: the mean Fresnel of Bruneton, Neyret &
    // Holzschuch 2010, on the slope variance left undrawn at this distance (Cox & Munk's, uSig2).
    vec2 vh = V.xy / max(1e-4, length(V.xy));
    float al = dot(vh, uWindDir);
    float sg = sqrt(mix(uSig2.y, uSig2.x, al * al) * smoothstep(0.3, 6.0, dist));
    float rough = 0.02 + 0.98 * pow(1.0 - cosI, 5.0 * exp(-2.69 * sg)) / (1.0 + 22.7 * pow(sg, 1.5));
    fres = mix(fres, rough, uRough);
  }

  // ── THE COLOUR OF THE WATER IS ITS DEPTH ──
  // Light goes down to the bed and back, and the water keeps the red first (Beer-Lambert, a channel
  // at a time), so the sand shows through the first metre, then green, then the sea's own blue. The
  // path is the refracted ray's, so a shallow looks deeper from low down. It fades to the plain body
  // colour with depth and by the mesh's rim, so the sea past it is the same blue.
  vec3 deepC = uBody;
  if (uDeepCol > 0.0) {
    // A quay goes straight down: no beach of sand showing against poured concrete.
    float bed = vDepthM + 5.0 * (uShoreKinds > 0.0 ? max(gQuay, smoothstep(0.84, 0.99, vPave)) : smoothstep(0.0, 0.7, vPave));
    float cosT = sqrt(1.0 - (1.0 - cosI * cosI) * 0.5653);
    vec3 thru = exp(-bed * (1.0 + 1.0 / cosT) * vec3(0.80, 0.36, 0.38));
    vec3 shelf = mix(uBody, uBody * vec3(0.68, 1.30, 1.0), exp(-bed * 0.18));
    vec3 bedC = vec3(0.42, 0.33, 0.22);
    if (uShoreKinds > 0.0) {
      // What it's washing over: dark rock, or a marsh's mud, which clouds the water off it too.
      bedC = mix(mix(bedC, vec3(0.17, 0.17, 0.16), rockS), vec3(0.15, 0.125, 0.075), mudS);
      shelf = mix(shelf, vec3(0.105, 0.135, 0.085), mudS * shoreN * exp(-max(vShore.x, 0.0) * 0.55));
    }
    // The waves focus the sun on the bed: sharpest a metre or two down, gone where the bed is, and
    // nothing on a grey day or with the sun low.
    if (uCaustic > 0.0 && bed < 9.0 && uSunDir3.z > 0.05) {
      vec2 off = V.xy / max(0.35, V.z) * -0.6 * bed / ${SEA_TILE_M.toFixed(3)};
      float ca = seaCaustic(vDrawn + uWc + off, uT, gdx, gdy);
      float ck = uCaustic * smoothstep(0.1, 1.2, bed) * exp(-bed * 0.22) * smoothstep(0.05, 0.5, uSunDir3.z) * (1.0 - smoothstep(2.0, 7.0, dist)) * (1.0 - 0.7 * mudS);
      bedC *= 1.0 + ck * clamp(ca - 0.9, -0.35, 1.3);
    }
    deepC = mix(uBody, mix(shelf, bedC, thru), uDeepCol * vRim);
  }
  vec3 base = mix(deepC, uHor, fres * 0.5);
  base *= 1.0 - deep * 0.18;   // shallows near the line stay lighter; open water sits darker

  // The lit surface, on the same terms floor.js uses — the diffuse measured against the FLAT sea
  // so it is zero-mean at every hour, and a lobe as wide as the sea is rough.
  float se = uSunDir3.z, me = uMoonDir3.z;
  float upS = step(0.02, se), upM = step(0.02, me) * clamp(uNight, 0.0, 1.0);
  float mxs = max(0.02, uAmp * 5.9 * (1.0 + 0.8 * paw));   // a paw is rougher, so its highlight spreads and dims
  float shin = clamp(2.0 / (mxs * mxs), 4.0, 400.0);
  float spc = upS * pow(max(0.0, dot(N, normalize(uSunDir3 + V))), shin) * (0.35 + 0.65 * se)
            + upM * pow(max(0.0, dot(N, normalize(uMoonDir3 + V))), shin * 0.5) * 0.45;
  float flatL = upS > 0.5 ? se : me;
  float lam = upS > 0.5 ? dot(N, uSunDir3) : dot(N, uMoonDir3);
  float key = max(upS, upM * 0.6);
  float lit = mix(wv * 0.15 * (1.0 - 0.9 * farC), (lam - flatL) * 0.45, uSeaLit * key);

  vec3 col = base * (1.0 + lit);

  // ── A BACKLIT CREST ─────────────────────────────────────────────────────────────────────────
  //
  // The green glow through the top of a wave with the sun behind it. It is most of what separates
  // water from a shiny surface, and it is the one thing a reflection and a specular lobe between
  // them cannot say: both describe light coming OFF the surface, and this is light that went
  // THROUGH it.
  //
  // ⚠ IT IS NOT REAL SUBSURFACE SCATTERING AND MUST NOT PRETEND TO BE. Real SSS needs a thickness
  // to integrate through, and this sea is an opaque skin over a height field with no volume at all
  // — the same finding 'matFrost' records one surface over, where a grab pass was rejected because
  // there is nothing behind the pane to read. What IS expressible is the three things that decide
  // when a crest lights up, and they are all already in this shader.
  //
  // ⚠ THE SUN MUST BE BEYOND THE WAVE, WHICH IS A SIGN THAT IS EASY TO GET BACKWARDS. 'uSunDir3'
  // points from the surface TO the sun and 'V' from the surface TO the eye, so light travels along
  // -L and leaves toward V; it continues into your eye when those agree, which is dot(V, -L) high
  // — the sun in FRONT of you, past the wave. With the sun over your shoulder dot(V, L) is positive
  // and this term is zero, which is correct and is the half that a 'abs()' would silently destroy.
  float back = max(0.0, -dot(V, uSunDir3));
  // ⚠ AND A LOW SUN TRANSMITS AND A HIGH ONE DOES NOT, because a steep sun goes down INTO the water
  // rather than through the crest toward a near-level eye. 'se' is the elevation sine already
  // solved above, so this costs nothing and it is why the effect belongs to evening.
  float graze = 1.0 - se;
  // ⚠ THE LIFT IS THE MESH'S OWN DISPLACEMENT, NOT THE CHOP. 'vH' is the height this vertex was
  // actually moved to, so it is zero on a glass day BY ARITHMETIC rather than by a guard — there is
  // no crest to light through when nothing is displaced. Normalised by the amplitude that produced
  // it so a gale and a swell both read, rather than only the biggest sea in the game.
  float amp = uRoll * gate + uWind * gate;
  float lift = amp > 1e-5 ? clamp(vH / amp, 0.0, 1.0) : 0.0;
  // ⚠ RED IS ABSORBED FIRST, which is why water that has been travelled through comes back green.
  // Derived off 'uBody' rather than authored, so a biome that changes the water's colour changes
  // what its crests transmit and the two cannot drift apart.
  // ⚠ AND BLUE IS ABSORBED SECOND, WHICH IS THE HALF THE FIRST CUT GOT WRONG. Lifting green and
  // blue together makes CYAN, and cyan on a crest reads as a neon tube laid along it rather than as
  // light coming through water — measured on screen at gain 1.4, where the effect was in exactly
  // the right place and the wrong colour. Water's absorption is least in the green, so a path
  // through it comes back green with the blue down as well as the red, just less far down.
  vec3 scat = uBody * vec3(0.30, 1.50, 0.70);
  col += scat * (uSss * upS * key * lift * graze * pow(back, 3.0) * gate);

  // ── THE CITY, IN THE WATER ──────────────────────────────────────────────────────────────────
  //
  // The same planar reflection the wet road has had since the puddle pass shipped: the mass, the
  // lights and the signage rendered once more through a camera flipped about z = 0, which is the
  // sea's own plane. Nothing is re-uploaded and no second idea of what a building looks like exists
  // — 'gl/mirror.js' was always general, and 'world.js' says in as many words that it kept its
  // uniforms "for the day somebody wants reflections on unpaved ground".
  //
  // ⚠ THE LOOKUP IS A SCREEN POSITION, NOT A RAY. A mirrored camera puts a reflected point on the
  // SAME PIXEL, which is the whole reason a planar reflection is affordable — so the buffer is read
  // at this fragment's own coordinate and the only thing that moves it is the surface being tilted.
  //
  // ⚠ AND THE BEND IS THE WAVE'S OWN NORMAL, IN PIXELS. The road wobbles its lookup with a pair of
  // sines invented for the purpose; here there is a real normal already solved for the lighting, so
  // using anything else would be a second opinion about which way the surface is facing — a
  // reflection that disagreed with its own specular. Divided by the viewport so the amplitude is
  // pixels: a constant in UV is a bend that doubles when somebody halves the resolution dial.
  if (uReflOn > 0.5) {
    vec2 ruv = reflUV(gl_FragCoord.xy / uReflVP) + N.xy * (uReflBend / uReflVP.y);   // a kept mirror read where it was drawn (gl/mirror.js)
    vec4 im = texture(uRefl, ruv);
    // ⚠ AND WHERE THERE IS NO CITY OVERHEAD, THE WATER IS LOOKING AT THE SKY. The buffer holds the
    // city and nothing else and is cleared transparent, so open water would reflect NOTHING and
    // show only the warm smear off the lamps — the "yellow puddles" report, one surface over.
    // The 0.86 is drawSky's own dome mapping, not a taste constant: elevation lands on the screen
    // at horizonY * (1 - sin(el) * 0.86), so the zenith sits 86% along that gradient.
    vec3 sky = mix(uSkyHor, uSkyTop, rEl * 0.86);
    if (uSkyOn > 0.5) {
      // The strip is the sky up each column of the screen. A wave tilted across the view looks at the
      // column beside it, so a cloud breaks up sideways too and isn't a stack of ruled bars.
      float sx = gl_FragCoord.x / max(1.0, uReflVP.x);
      if (uClouds > 0.0) {
        vec2 rd = reflect(-V, N).xy, vd = -V.xy;
        sx += uClouds * clamp((vd.x * rd.y - vd.y * rd.x) / max(0.02, dot(vd, rd) + 0.15 * dot(vd, vd)), -0.35, 0.35) * 0.8;
      }
      sky = texture(uSky, vec2(sx, 1.0 - rEl * 0.86)).rgb;
    }
    vec3 img = im.rgb + sky * (1.0 - im.a);
    // ⚠ WEIGHTED BY FRESNEL AND BY HOW MUCH WATER IS HERE. A steep view sees the body colour and a
    // grazing one mirrors — which on a sea seen from a low seat is nearly everything, so the gain
    // is what keeps it a reflection rather than a chrome sheet.
    float mirK = clamp(fres * gate * uReflGain * (1.0 / 32.0), 0.0, 1.0);
    col = col * (1.0 - mirK) + img * mirK;
  }

  // ── AND THE NEON LIES DOWN THE WATER ────────────────────────────────────────────────────────
  //
  // ⚠ AFTER THE MIRROR AND ADDED, NEVER MIXED. The two are not competing accounts of one thing:
  // the mirror is the city's IMAGE, which on broken water is dim and mostly destroyed, and this is
  // its LIGHT, which survives the roughness by being smeared instead. A harbour at night is almost
  // entirely the second, which is why the water under a full skyline measured black with the mirror
  // working perfectly. Mixed in, a streak would REPLACE the image it is supposed to be lying over.
  if (uNeonGain > 0.001 && uNeonN > 0 && uNight > 0.01) {
    vec3 neon = vec3(0.0);
    for (int i = 0; i < NEON_MAX; i++) {
      if (i >= uNeonN) break;
      vec4 L = uNeonP[i];
      // ⚠ 'vWorld', NEVER 'sp'. 'sp' is the SAMPLING position, dragged sideways by the shoal warp
      // so a crest bends round to face a beach; where this fragment actually IS on the water is
      // 'vWorld'. A reflection is pure geometry — where the eye is, where the light is, where the
      // surface is — so asking it at a warped position slides every streak along the shore.
      // ⚠ AND IT FALLS OFF AS AN INVERSE SQUARE, NOT ON THE WALL WASH'S REACH. That reach is how far
      // a lamp LIGHTS something, and it hard-cuts: the tarmac smear uses it and is right to, because
      // a wet-road streak is short and the cut almost never binds. A glitter streak is the opposite
      // — its whole nature is to run a long way from its source, and a sign on the far quay lays one
      // all the way to your feet. Copied across, the cut zeroed every light more than 2.2 reaches
      // from the water it was lighting, which in a harbour is all of them: measured at 0.000% of the
      // frame moved at every gain, with the glitter term itself computing perfectly.
      //
      // So it is 1/(1 + (d/r)^2) — an inverse square softened at the origin, with the light's own
      // reach as the scale rather than a second authored distance. A distant sign is dimmer and is
      // never absent, which is what a harbour looks like.
      float dl = length(L.xy - vWorld) / max(0.001, L.w);
      // ⚠ AND NO REFLECTION OUTSHINES ITS OWN LAMP. The gain was swept against lights many reaches
      // off the water, where 1/(1+dl^2) is a few per cent; a lamp within its own reach of the water
      // (a fuel float's pumps, a pontoon's pedestals) has that term near 1 and came out a hundred
      // times over, a blown white ellipse on the water a boat lying alongside could not see past.
      // Capped per light at the lamp's own colour, so the far field is exactly as swept.
      // A soft glow on the surface round the light in place of the glitter streak, which stood up
      // the screen as a column under every lamp near the water.
      neon += uNeonC[i] * (0.18 * exp(-dl * dl * 4.0));
    }
    // ⚠ GATED ON THE WATER AND ON THE NIGHT. Signage is drawn by day too, and a pink streak across
    // a bay at noon is not a reflection, it is a decal — the same sentence floor.js writes over the
    // wet road. 'gate' is the waterness-and-rim term every other water add here is weighed by.
    col += neon * (gate * clamp(uNight, 0.0, 1.0));
  }

  // Whitecaps, scattered so they do not land on the swell's own regular spacing.
  //
  // ⚠ THE THRESHOLDS MOVE WITH THE SEA STATE AND THEY HAVE TO. They are tested against 'wv', whose
  // range does not change — so a fixed pair means a glass sea foams exactly as much as a gale does.
  // At uState 0 they sit above the chop's own maximum and NOTHING breaks, which is the whole point
  // of a calm day; at 1 they are low enough that the tops are coming off.
  // ⚠ THE THRESHOLDS ARE CALIBRATED AGAINST MEASURED WHITECAP COVERAGE, NOT CHOSEN BY EYE. Monahan
  // and O'Muircheartaigh (1980) give the fraction of the sea surface covered in breaking foam as
  // W = 3.84e-6 * U^3.41 — about 1% of the surface at Force 5, 10.5% at Force 8, 22.5% at Force 10.
  // 'wv' runs -1.01..1.01 and its distribution is known, so the threshold that produces a given
  // coverage is arithmetic: 0.950 gives 0.5%, 0.824 gives 3%, 0.630 gives 10.5%, 0.378 gives 22.5%.
  // At uState 0 the threshold sits ABOVE the chop own maximum, so nothing breaks at all — which is
  // the entire point of a calm day and is not something a tuned number would reliably give you.
  //
  // ⚠ AND THE CURVE BETWEEN THEM IS A POWER LAW BECAUSE THE PHYSICS IS. Coverage goes as U^3.41,
  // so a linear ramp foams a moderate breeze like a gale; pow(uState, 1.9) tracks Monahan to about
  // a point of coverage across the whole range.
  // ⚠ THE THRESHOLD ARRIVES SOLVED. It is the quantile of the chop own distribution at Monahan's
  // coverage for this wind — inverted in JS once at module load, where the distribution is knowable
  // — so the sea has EXACTLY the observed fraction of breaking water at every wind speed. A curve
  // fitted here to three points would drift the moment the trains changed, and drift silently.
  float thW = uFoam;
  // ⚠ AND THE FOAM GOES ON THE BIG WAVES CRESTS, WHICH IS WHERE IT BREAKS. Scattered uniformly it
  // reads as speckle on a moving surface; concentrated where the WIND SEA is cresting it reads as
  // tops being blown off, and it is the same number of white pixels either way.
  float wcrest = seaWind(spR, uT, ph, 1.0, uSpread);
  // ⚠ AND THE CREST BIAS IS ZERO-MEAN, WHICH IT WAS NOT. Lowering the threshold on the wind sea's
  // crests concentrates foam where water actually breaks — right, and the note beside it claimed it
  // was "the same number of white pixels either way", which is only true if the bias takes foam OFF
  // somewhere as well as putting it ON. It only ever subtracted, so it ADDED coverage on top of the
  // quantile and the sea foamed over more of itself than its wind says. Centred on 0.5 it moves
  // foam onto the crests and off the troughs and leaves the fraction alone.
  //
  // ⚠ AND THIS IS WHAT MAKES A WHITECAP A STREAK RATHER THAN A DISC. The chop is near-isotropic, so
  // thresholding it alone can only ever give round islands however torn their edges are; the wind
  // sea's crests are long lines, so biasing onto them is what elongates foam ALONG the crest — which
  // is what every photograph of a gale shows and what the tear on its own could never produce.
  thW -= uState * 0.52 * (smoothstep(0.15, 0.9, wcrest) - 0.5);
  float thC = thW - 0.22;

  // ── TORN, AND IN TWO STAGES ─────────────────────────────────────────────────────────────────
  //
  // ⚠ THE TEAR PERTURBS THE FIELD AND NOT THE FINISHED MASK, which is what keeps the coverage
  // honest: 'uFoam' is the QUANTILE OF THIS FIELD, inverted in JS against Monahan's observed
  // whitecap fraction, so eroding the mask afterwards would foam over less of the sea than the wind
  // says while every gate stayed green. Perturb the field, quantile THAT, and the fraction is
  // preserved by construction — measured across 10/22/34/45 kt it tracks Monahan to ~1%.
  //
  // ⚠ AND IT FADES WITH DISTANCE, because it is deliberately high-frequency — the finest octave is
  // about 0.4 m — and there is no mip chain on a procedural field, so carried to the horizon it
  // aliases into a crawling shimmer. Past a few tiles a whitecap is a few pixels and has no texture
  // to resolve anyway. A zero-mean perturbation moves the expected coverage only at second order,
  // so the far water keeps the fraction it should have.
  float tearFade = uTear * (1.0 - smoothstep(6.0, 22.0, dist));
  // ⚠ THE FINE TRAINS DECIDE HOW BIG A WHITECAP IS, the tear decides how ragged its edge is, and
  // they are not interchangeable — six times the tear leaves the biggest patches almost untouched.
  // ⚠ AND IT RIDES THE SAME SWITCH rather than taking a uniform of its own: 'step' off uTear, so the
  // flag's 0 is still the sea exactly as it shipped and there is no second thing to remember to
  // wire — the off switch that does not fully switch off cost a round trip here already.
  // seaFoamGroup: whitecaps in groups rather than on the chop's lattice (sea-swell.js).
  float wvT = wvF + seaFoamGroup(seaFrame(spF, uSeaRot), uT) + seaFoamFine(spF, uT) * step(0.0001, uTear)
            + seaFoamTorn(spF, uT, uWindDir, tearFade);

  float cr = 0.0, cap = 0.0;
  if (wvT > thC) cr = (wvT - thC) * 5.0;
  // ⚠ THE RAMP WAS x9 AND THAT IS THE OTHER HALF OF WHY FOAM READ AS BLOBS. It crossed 0 to 1 within
  // about a tenth of the chop's range, so very nearly every foam pixel saturated and a whitecap was
  // a flat white slab with a hard rim — one population and one brightness, which is neither of the
  // two that real foam has.
  if (wvT > thW) cap = (wvT - thW) * (uTear > 0.0 ? ${SEA_FOAM_RAMP.toFixed(2)} : 9.0);

  // ── SPINDRIFT ───────────────────────────────────────────────────────────────────────────────
  //
  // Beaufort 9 is "dense streaks of foam along the direction of the wind" and Force 10 is "the
  // surface takes on a white appearance". The streaks are the single most recognisable thing about
  // a storm sea and the one part of it that is not a wave at all — foam already torn off crests and
  // dragged downwind. Dead below about Force 7, so it costs nothing on any ordinary day.
  //
  // ⚠ ALIGNED WITH THE WIND AND NOT WITH THE WAVE TRAIN. Blown foam runs downwind; a streak that
  // ran with the swell would turn as the swell turned, which is the tell that it is decoration.
  if (uState > 0.55) {
    vec2 wd = normalize(uWindDir + vec2(1e-5, 0.0));
    float along = dot(sp, wd), across = dot(sp, vec2(-wd.y, wd.x));
    // Long and thin: low frequency along the wind, high across it, and wandering on two scales so
    // it is a set of streaks rather than a comb.
    float stk = sin(across * 3.3 + sin(along * 0.34) * 2.4 + sin(along * 0.11) * 3.1) * 0.5 + 0.5;
    stk = pow(stk, 4.0) * smoothstep(0.55, 1.0, uState);
    cap = max(cap, stk * 0.55);
  }

  // ── THE FOAM A HULL LEAVES ──────────────────────────────────────────────────────────────────
  //
  // The geometry already put a trough and two arms in the surface; this is what that disturbed
  // water LOOKS like. ⚠ IT READS THE SAME 'vWake' THE VERTEX SHADER DISPLACED BY, so the white is
  // on the water that actually moved — a wake painted from a second expression would sit beside its
  // own trough, which is the sub-tile slide 'world.js' warns about for the puddle reflections.
  float wfoam = clamp(abs(vWake) * 1.45 - 0.12, 0.0, 1.0);
  cap = max(cap, wfoam * wfoam * 0.85);
  // The rotor wash: its own whitecaps beaten down with the chop, and white water on the crater's lip.
  if (uNWash > 0) {
    cap *= 1.0 - 0.7 * rwCalm;
    float fr = rwFroth * deep * (0.6 + 0.4 * fract(sin(dot(floor(vWorld * 40.0), vec2(12.9898, 78.233))) * 43758.5453));
    cap = max(cap, fr * 0.9);
  }
  col += vec3(cr * 55.0 + spc * 235.0, cr * 70.0 + spc * 230.0, cr * 90.0 + spc * 205.0) / 255.0;
  // ── FOAM WHERE THE HULL HAS ALREADY BEEN ────────────────────────────────────────────────────
  //
  // 'vWake' above is the wake bolted to the boat and swings round with her. This is the trail she
  // left: a polyline of points on the water, each fading on its own clock.
  //
  // ⚠ A WAKE IS ONE BAND, NEVER TWO RAILS. The snow shader measures 'abs(d - half)' because a
  // vehicle has two contact patches with clean snow between them; a hull is one object and churns a
  // single strip. Carrying that form across draws every boat's wake as two parallel lines with
  // untouched water down the middle, which is a catamaran.
  //
  // ⚠ AND IT IS THE PERPENDICULAR TO THE SEGMENT'S OWN LINE, with 't' clamped to the segment and
  // the ends cut square. A capsule distance wraps a half-disc round every joint, and consecutive
  // segments share a vertex — so the disc off the end of one and the disc off the start of the next
  // merge into a blob at every single point in the path. That is the exact defect the snow tracks
  // shipped with, diagnosed on a straight line, and it looks like foam boiling up in circles.
  float foam = 0.0;
  if (uFoamN > 1 && sp.x > uFoamBox.x && sp.x < uFoamBox.z && sp.y > uFoamBox.y && sp.y < uFoamBox.w) {
    for (int i = 0; i < FOAM_MAX - 1; i++) {
      if (i >= uFoamN - 1) break;
      vec4 A = uFoamP[i];
      if (A.w < 0.5) continue;              // this point joins nothing — end of a run
      vec4 B = uFoamP[i + 1];
      vec2 e = B.xy - A.xy;
      float L2 = dot(e, e);
      if (L2 < 1e-9) continue;
      float t = clamp(dot(sp - A.xy, e) / L2, 0.0, 1.0);
      float d = length(sp - (A.xy + e * t));
      // Freshness along the segment, so a trail fades smoothly from its tail rather than in steps.
      float fresh = mix(A.z, B.z, t);
      // ⚠ AND IT WIDENS AS IT AGES, which is most of what makes it read as dispersing rather than
      // as simply dimming. A fresh cut is the hull's own beam; by the end it has spread to several
      // times that and is nearly transparent, which is what foam on water actually does.
      float age = 1.0 - fresh;
      // 'half' is a RESERVED WORD in GLSL ES and this shader would not compile with it — which took
      // the WHOLE GL pass down to the 2-D fallback, silently, with every headless gate green.
      float hw = uFoamBeam * mix(0.5, uFoamSpread, age);
      foam = max(foam, smoothstep(hw, hw * 0.25, d) * fresh * fresh);
    }
  }
  // ⚠ IT JOINS THE WHITECAPS RATHER THAN BEING ADDED OVER THEM, so a trail through a breaking sea
  // does not stack to white on water that was already foaming.
  cap = max(cap, foam * 0.9);

  // ── BREAKERS ────────────────────────────────────────────────────────────────────────────────
  //
  // In the surf zone every swell crest breaks, so the foam comes in LINES, one per wave, riding in
  // on the crest the mesh has just raised and pitched forward. 'vH' over the amplitude is where
  // this point is on its wave, so the white arrives with the crest rather than being a band painted
  // along the coast. Behind it the zone stays laced with spent froth (a breaker's Stage B), broken
  // up by the chop so it is not one flat sheet.
  if (zone > 0.001) {
    float sA = (uRoll + uWind) * gate * vShelter;
    float onCrest = sA > 1e-5 ? smoothstep(0.30, 0.85, vH / sA) : 0.0;
    float froth = clamp(0.5 + 0.8 * wvF, 0.0, 1.0);
    // A glass day has little surf and a gale has a lot of it.
    float seaK = clamp(uState * 1.4 + 0.25, 0.0, 1.0);
    // ⚠ THE FOAM SITS WHERE A BREAKER PUTS IT, NOT SYMMETRIC ON THE CREST. 'fp' is the phase on the
    // swell carrier: 0 the crest, negative the front face. Three pieces, all tied to that phase so
    // they ride in with the wave:
    //  - the LIP: a narrow, bright band just ahead of the crest, where the top is pitching over;
    //  - the WHITEWATER: once the wave has broken (zone near 1), the bore down its front face;
    //  - the TRAIL: spent froth behind the crest, thinning with distance until only lace is left.
    // The froth field breaks every edge up so none of it reads as a painted stripe.
    float fp = seaSurfPhase(spR, uT);
    float lift = sA > 1e-5 ? smoothstep(0.05, 0.45, vH / sA) : 0.0;
    float edge = 0.18 + 0.22 * froth;
    float lip = exp(-pow((fp + 0.22) / edge, 2.0)) * lift;
    float broken = smoothstep(0.75, 1.0, zone);
    float face = smoothstep(-1.5, -0.35, fp) * (1.0 - smoothstep(-0.05, 0.15, fp)) * broken;
    // The bore: once broken, the wave comes in as a wall of churned white water on its front, wider
    // than the lip and torn by the froth, the same shape gl/sea-foam.js lays into the field.
    if (uBore > 0.0) {
      float bore = broken * exp(-pow((fp + 0.6) / 0.55, 2.0));
      face = max(face, uBore * bore * smoothstep(0.1, 0.6, froth + 0.6 * bore));
    }
    float behind = fp > 0.0 ? exp(-fp * 1.1) : 0.0;
    float lace = smoothstep(0.35 + 0.45 * (1.0 - behind), 1.0, froth + 0.35 * behind);
    float surfFoam = max(lip * (0.80 + 0.20 * froth), max(face * (0.55 + 0.45 * froth), lace * 0.70));
    // The old crest band stays under it, so a wave with no clear phase (sidebands, the far rim) still foams.
    surfFoam = max(surfFoam, onCrest * 0.45 + 0.20 * froth * froth);
    // Where the fold has squeezed the surface toward nothing, the lip is going over: solid white,
    // torn at its edge by the froth so it isn't a ruled line.
    surfFoam = max(surfFoam, smoothstep(0.62, 0.22, vJ + 0.12 * (froth - 0.5)));
    // The swell's own breakers belong to the shore they run at. Off the others the long wave is going
    // away, and white water sliding out to sea is what it looked like.
    float toward = mix(1.0, smoothstep(-0.25, 0.35, dot(vSea, seaUnturn(vec2(0.8529, 0.5224), uSeaRot))), uShoreWash);
    cap = max(cap, zone * seaK * surfFoam * toward * (1.0 - 0.7 * mudS * uShoreWash));
  }

  // ── FOAM LEFT BEHIND (gl/sea-foam.js) ─────────────────────────────────────────────────────────
  // What the breakers and whitecaps made in the last few seconds, drifted in and fading. Dense where
  // it is fresh and a torn net where it is thinning: the chop's own froth decides which strands stay.
  {
    vec2 fuv = (vWorld - uFoamFO) / uFoamFS;
    float fin = step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
    float fs = texture(uFoamF, fuv).r * fin;
    if (fs > 0.002) {
      float froth2 = clamp(0.5 + 0.8 * wvF, 0.0, 1.0);
      float net = smoothstep(0.35, 0.75, fs * 0.9 + (froth2 - 0.5) * (1.1 - fs));
      cap = max(cap, net * (0.55 + 0.4 * fs));
    }
  }

  // ── THE OPEN SEA'S BREAKERS, WHITE (client/shared/sea-breakers.js) ─────────────────────────────
  // White water on the face as the lip lands, and the blanket it leaves behind the crest. The foam
  // field above holds what's left once a breaker has moved on.
  if (uNBrk > 0) {
    float frothB = clamp(0.5 + 0.8 * wvF, 0.0, 1.0);
    cap = max(cap, seaBreakerFoam(vWorld, frothB, smoothstep(0.0, 0.5, deep) * vRim));
  }

  // ── STAGE A AND STAGE B (Monahan & Lu 1990) ─────────────────────────────────────────────────
  //
  // There are two populations of foam and the mask had one. STAGE A is the actively breaking crest:
  // about a second of life, dense, bright, lying along the crest. STAGE B is the patch it leaves —
  // five to ten times the lifetime, spreading and dimming, and at any instant covering between 1.5
  // and 40 times the area of the active crests. A single white slab is neither.
  //
  // ⚠ THEY ARE NESTED RATHER THAN SEPARATE, which is what keeps one coverage number meaningful: the
  // active core sits INSIDE the patch it is generating, so the thresholded region is still exactly
  // Monahan's fraction and what changes is how it is shaded across its own depth. Two independent
  // masks would be two coverages, and the physical claim would have nothing left to attach to.
  //
  // ⚠ AND STAGE B IS NOT WHITE. Decaying foam is a thinning raft of bubbles with water showing
  // through it, so it reads as a desaturated blue-grey; painted the same white as the active crest
  // it just makes the slab bigger, which is the defect rather than the fix.
  // ⚠ AND 0 IS THE SEA AS IT SHIPPED, WHICH COST A ROUND TRIP TO GET RIGHT. The ramp and the two
  // stages went in unconditionally at first, so turning the flag off restored the smooth threshold
  // and left the foam dimmer and differently coloured than the renderer it was meant to be
  // reverting to — an off switch that does not switch off is worse than no off switch, because it
  // is the thing every later A/B is measured against.
  cap = max(cap, shoreF);
  float foamA = 0.0;   // how solid the foam is here, for the edge, where the water isn't
  if (uTear > 0.0) {
    float capB = clamp(cap, 0.0, 1.0);
    // Foam thins by opening into holes, not by going see-through (glSeaFoamTex). The net is even, so a
    // patch covers the share of the water it did; past a few tiles its strands are under a pixel.
    if (uFoamTex > 0.0 && capB > 0.003) {
      float nk = uFoamTex * (1.0 - smoothstep(2.5, 8.0, dist));
      if (nk > 0.0) {
        // Thick here and thin there at a few metres across, or the holes are as even as a print.
        vec2 fp = vDrawn + uWc;
        float thick = textureGrad(uSeaDetail, fp * 0.29 + 0.11, gdx * 0.29, gdy * 0.29).b;
        float k = capB * mix(0.62, 1.08, thick), fn = seaFoamNet(fp, uT, gdx, gdy);
        capB = mix(capB, smoothstep(1.0 - k, 1.62 - k, fn) * (0.6 + 0.4 * k), nk);
      }
    }
    foamA = capB;
    float capA = smoothstep(${SEA_FOAM_A.toFixed(2)}, 1.0, capB);
    vec3 foamCol = mix(vec3(150.0, 168.0, 182.0), vec3(240.0, 246.0, 250.0), capA) / 255.0;
    if (uFoamMatte > 0.0) {
      // Foam is a matte white surface lying ON the water, not light added to it. Added, it climbed
      // past 1.0 over a bright sea and the bloom made every patch glow. Laid over the water, it is
      // as bright as the sun and sky light it (half lit from the sky, the rest by the sun's height).
      float lit = (0.62 + 0.38 * clamp(uSunDir3.z * 2.0, 0.0, 1.0)) * (0.45 + 0.55 * uNm);
      col = mix(col, foamCol * lit, clamp(capB * 0.85 + capA * 0.3, 0.0, 0.95));
    } else {
      col += foamCol * (capB * 0.82 + capA * 0.52) * (0.45 + 0.55 * uNm);
    }
  } else {
    col += vec3(cap * 205.0 / 255.0) * (0.45 + 0.55 * uNm);
  }

  col *= uNm;

  // The same distance haze the floor applies, so the patch recedes with the sea beyond it.
  float p = clamp(uDepth / max(0.02, dist), 0.0, 4.0);
  float haze = clamp(1.0 - p * uHz, 0.0, uHazeMax);
  // ⚠ THE FAR BAND KEEPS SOME OF THE WATER'S OWN BODY. Hazed all the way to uHor, a far crest is
  // drawn in exactly the colour of the sky behind it and the silhouette the band exists for is
  // invisible — measured at 0 pixels changed from a boat. A real storm swell on the horizon reads
  // DARKER than the sky, so past the near patch the haze stops short of it, by uFarBody.
  if (uFarR > 0.0) haze = min(haze, 1.0 - uFarBody * smoothstep(uPatchR * 0.7, uPatchR * 1.4, dist));
  col = mix(col, uHor, haze);

  // ── SEEN FROM UNDERNEATH ────────────────────────────────────────────────────────────────────
  //
  // The mesh is drawn two-sided ('disable(CULL_FACE)', so a trough seen from a crest shows the far
  // side of the wave), which means that when the eye goes under a crest the surface overhead is
  // ALREADY being drawn — and it was being drawn with the sky reflection, the sun glitter and the
  // whitecaps it wears when seen from above. That is the whole bug: not a missing effect, a surface
  // confidently shaded for the wrong side.
  //
  // ⚠ 'gl_FrontFacing' IS THE PER-FRAGMENT QUESTION AND 'uUnder' IS THE PER-CAMERA ONE, and they are
  // not the same question. The frame that matters most is the eye AT the waterline with a crest
  // between it and the horizon: part of that surface is over you and part of it is still in front of
  // you, so a single camera-wide switch shades half of it wrong. The camera scalar decides how much
  // water you are looking THROUGH; the facing decides whether THIS piece of surface is a ceiling.
  if (uUnder > 0.001 && !gl_FrontFacing) {
    // ⚠ SNELL'S WINDOW, WHICH IS THE ONE THING THAT SAYS "UNDERWATER" ON ITS OWN. Looking up from
    // inside water, the whole sky above the horizon is refracted into a cone of half-angle 48.6
    // degrees (asin(1/1.33)); OUTSIDE that cone nothing can get in at all, and the surface turns
    // into a mirror by total internal reflection. So there is a bright disc of daylight overhead
    // with a dark mirrored ring around it, and the edge of the disc is sharp.
    //
    // ⚠ cos(48.6) = 0.661, and it is written as the cosine rather than as an angle because the
    // fragment already has the dot product and an acos would buy nothing.
    float up = abs(dot(normalize(vec3(-dd, 1.0)), normalize(toEye)));
    float win = smoothstep(0.615, 0.705, up);       // soft edge: a wave's own slope blurs it anyway
    // Inside the window: the sky, compressed. Outside: the water below, mirrored back down.
    vec3 sky = mix(uHor, uSkyTop, clamp(up, 0.0, 1.0) * 0.86);
    col = mix(uBody * 0.55, sky, win);
    // A rim of brighter light right at the critical angle — the compressed horizon piling up there.
    col += vec3(0.16, 0.20, 0.22) * (1.0 - abs(up - 0.661) / 0.09) * step(abs(up - 0.661), 0.09) * uNm;
    // The caustic net, on the ceiling where it belongs: bright lines where three drifting ripples all
    // cross zero, strongest inside the window where the daylight comes through. It is world-anchored,
    // so it lies ON the moving surface rather than hanging in front of the camera.
    vec2 cq = vWorld * 2.6;
    float cn = abs(sin(cq.x * 1.7 + uT * 0.4) + sin(cq.y * 1.9 - uT * 0.33) + sin((cq.x + cq.y) * 1.3 + uT * 0.22));
    col += vec3(0.30, 0.52, 0.50) * smoothstep(0.42, 0.0, cn) * (0.35 + 0.65 * win);
    col *= uNm;
  }
  // ⚠ AND EXTINCTION IS WAVELENGTH-DEPENDENT, WHICH IS MOST OF THE LOOK AND COSTS ONE exp() A
  // CHANNEL. Water absorbs red first, green next and blue last, so anything more than a metre or two
  // away goes blue-green and then simply goes — real underwater visibility is tens of metres, not
  // the hundreds this renderer draws. Written as a grey fog it reads as smoke; written per channel
  // it reads as water. The coefficients are in the ratio Beer-Lambert gives for clear coastal water.
  if (uUnder > 0.001) {
    float ext = dist + uUnderD * 2.0;               // the slant path, near enough at these depths
    vec3 trans = exp(-ext * vec3(1.05, 0.34, 0.22) * uUnderExt);
    col = mix(col, mix(uBody * 0.6 * uNm, col * trans, trans.g), uUnder);
  }

  // ⚠ THE RIM IS AN ALPHA, NOT A DISCARD. Past the patch the flat floor is still painting the same
  // sea, so the mesh has to hand over gradually — a hard edge is a circle on the water that follows
  // the camera, which is worse than the flat sea it is replacing.
  float a = clamp(vRim, 0.0, 1.0) * smoothstep(edgeW.x, edgeW.y, cover);
  if (uShoreWash > 0.0) a = max(a, clamp(vRim, 0.0, 1.0) * foamA * 0.92 * smoothstep(0.47, 0.50, cover));
  // ── GREEN WATER OVER THE DECK ─────────────────────────────────────────────────────────────────
  // Inside her plan and above her deck, the sheet is THIN water running over a hull: it thins to
  // a translucent green-white, streaked with foam that runs aft, so she shows through it rather
  // than blinking out of existence under an opaque crest.
  if (uHullS.w > 0.0) {
    vec2 hr = vWorld - uHullP.xy;
    float al = dot(hr, uHullP.zw), ac = dot(hr, vec2(-uHullP.w, uHullP.z));
    float inside = (1.0 - smoothstep(0.75, 1.0, abs(al) / uHullS.x)) * (1.0 - smoothstep(0.6, 1.0, abs(ac) / uHullS.y));
    float over = smoothstep(uHullS.z - 0.004, uHullS.z + 0.01, vH);
    // ⚠ THE SEA IS NOT DRAWN INSIDE HER. The mesh runs straight through the hull, and an open boat
    // has no deck over it: her sole sits a hair over the keel, so any swell stood in the well and
    // the skiff looked swamped from the chase while the helm, riding the same sea, was dry. Inside
    // her plan and under her deck, nothing. The cut is drawn in from the plan and narrows to the
    // bow, so it never opens a hole in the sea beside her.
    float alN = al / uHullS.x;
    float cutB = uHullS.y * 0.78 * (alN > 0.0 ? 1.0 - 0.9 * alN * alN : 1.0);
    if (abs(alN) < 0.86 && abs(ac) < cutB && vH < uHullS.z) discard;
    float wash = inside * over * uHullS.w;
    if (wash > 0.001) {
      float thick = clamp((vH - uHullS.z) / 0.05, 0.0, 1.0);
      float streak = sin(ac * 900.0 + sin(al * 140.0 + uT * 3.0) * 2.0) * 0.5 + 0.5;
      float churn = sin(al * 260.0 + uT * 9.0 + ac * 80.0) * sin(ac * 330.0 - uT * 7.0) * 0.5 + 0.5;
      float foamW = clamp(pow(streak, 3.0) * 0.8 + churn * 0.5 * (1.0 - thick), 0.0, 1.0);
      vec3 sheet = mix(vec3(0.38, 0.62, 0.6) * max(uNm, 0.25), vec3(0.9, 0.95, 0.96) * max(uNm, 0.3), foamW);
      col = mix(col, sheet, wash * 0.85);
      a *= mix(1.0, 0.28 + 0.45 * thick + 0.3 * foamW, wash);
    }
  }
  if (a < 0.004) discard;
  fragColor = vec4(col * a, a);
}`, 'fragColor');


export function createWaterLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'water');

  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = {
    viewProj: U('uViewProj'), a: U('uA'), t: U('uT'),
    roll: U('uRoll'), patchR: U('uPatchR'), rimFade: U('uRimFade'), farR: U('uFarR'), farFade: U('uFarFade'), farBody: U('uFarBody'),
    neonN: U('uNeonN'), neonP: U('uNeonP'), neonC: U('uNeonC'), neonGain: U('uNeonGain'), sig2: U('uSig2'),
    under: U('uUnder'), underD: U('uUnderD'), underExt: U('uUnderExt'),
    wind: U('uWind'), state: U('uState'), foam: U('uFoam'), tear: U('uTear'), wakeAmp: U('uWakeAmp'), windDir: U('uWindDir'),
    refl: U('uRefl'), sky: U('uSky'), rain: U('uRain'), reflOn: U('uReflOn'), reflGain: U('uReflGain'),
    reflBend: U('uReflBend'), skyOn: U('uSkyOn'), reflVP: U('uReflVP'), reflH: U('uReflH'), reflRe: U('uReflRe'), skyTop: U('uSkyTop'), skyHor: U('uSkyHor'),
    nWake: U('uNWake'), wakeP: U('uWakeP'), wakeS: U('uWakeS'), hullP: U('uHullP'), hullS: U('uHullS'),
    nWash: U('uNWash'), washP: U('uWashP'), washAmp: U('uWashAmp'),
    lut0: U('uLut0'), mh: U('uMh'), r: U('uR'),
    uCoast: U('uCoast'), uCwarp: U('uCwarp'), uWc: U('uWc'), deepCol: U('uDeepCol'), chopFade: U('uChopFade'), rough: U('uRough'), shoreWash: U('uShoreWash'), shoreKinds: U('uShoreKinds'), seaFine: U('uSeaFine'), foamTex: U('uFoamTex'), caustic: U('uCaustic'), clouds: U('uClouds'),
    seaDetail: U('uSeaDetail'), seaDetailAmt: U('uSeaDetailAmt'),
    amp: U('uAmp'), seaLit: U('uSeaLit'), sss: U('uSss'), spread: U('uSpread'),
    lut1: U('uLut1'), shelter: U('uShelter'), shoal: U('uShoal'), refract: U('uRefract'), seaRot: U('uSeaRot'), surf: U('uSurf'), depthT: U('uDepthT'), chopR: U('uChopR'),
    foamN: U('uFoamN'), foamP: U('uFoamP'), foamBox: U('uFoamBox'),
    foamBeam: U('uFoamBeam'), foamSpread: U('uFoamSpread'),
    bore: U('uBore'), face: U('uFace'), nBrk: U('uNBrk'), brkP: U('uBrkP'), brkS: U('uBrkS'), foamMatte: U('uFoamMatte'), foamF: U('uFoamF'), foamFO: U('uFoamFO'), foamFS: U('uFoamFS'),
    sunDir3: U('uSunDir3'), moonDir3: U('uMoonDir3'), night: U('uNight'), nm: U('uNm'),
    hor: U('uHor'), body: U('uBody'), eye: U('uEye'),
    hz: U('uHz'), hazeMax: U('uHazeMax'), depth: U('uDepth'),
  };

  // ── THE GRID, BUILT ONCE ────────────────────────────────────────────────────────────────────
  //
  // Tile offsets from the camera's ground point, as a triangle list. Built on first draw and never
  // touched again — see the note at the top about why nothing here is per-frame.
  let vao = null, buf = null, count = 0, cells = 0;
  let foamSim = null, lip = null;
  // ⚠ THE GRADING IS SEPARABLE AND THE FINE ZONE IS THEREFORE A SQUARE, which is what makes the
  // knee land on an exact index in both axes and keeps every cell a clean quad. It costs a little
  // waste on the diagonals (the fine square reaches 8.5 tiles at its corners against the 6 it owes)
  // and it buys the one thing a radial grid cannot give without stitching: no T-junctions anywhere.
  //
  // ⚠ AND THE DIVISION COUNTS ARE DERIVED FROM THE CONSTRAINTS RATHER THAN PICKED. The fine zone
  // owes 'PATCH_PER_TILE' samples a tile because of the chop; the rim owes 'PATCH_RIM_STEP' because
  // of the wind sea. A grid sized by hand goes quietly wrong the moment either of those moves.
  function warpAxis(a, u0, u1) {
    const sg = a < 0 ? -1 : 1, t = Math.abs(a);
    if (t <= u0) return sg * (PATCH_FINE_R / u0) * t;
    if (t <= u1) return sg * (PATCH_FINE_R + (PATCH_R - PATCH_FINE_R) * (t - u0) / (u1 - u0));
    return sg * (PATCH_R + (PATCH_FAR_R - PATCH_R) * (t - u1) / (1 - u1));
  }
  function build() {
    const even = (x) => 2 * Math.ceil(x / 2);
    const nFine = even(2 * PATCH_FINE_R * PATCH_PER_TILE);
    const nRim = even(2 * (PATCH_R - PATCH_FINE_R) / PATCH_RIM_STEP);
    const nFar = even(2 * (PATCH_FAR_R - PATCH_R) / PATCH_FAR_STEP);
    const n = Math.max(4, nFine + nRim + nFar);
    const u0 = nFine / n, u1 = (nFine + nRim) / n;
    const X = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) X[i] = warpAxis(-1 + (2 * i) / n, u0, u1);
    // Two triangles per cell, and cells outside the patch circle are skipped entirely — a square
    // grid clipped to a disc is about 21% fewer triangles for exactly the same picture, because
    // the rim fade has already taken the corners to zero.
    const verts = [];
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const x0 = X[ix], y0 = X[iy], x1 = X[ix + 1], y1 = X[iy + 1];
        const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
        // ⚠ The reject margin is this CELL's own size rather than one global step, because the
        // cells are no longer all the same size — a fixed margin either clips the rim short or
        // keeps a ring of coarse cells nobody can see.
        if (Math.hypot(cx, cy) > PATCH_FAR_R + Math.max(x1 - x0, y1 - y0)) continue;
        verts.push(x0, y0, x1, y0, x1, y1, x0, y0, x1, y1, x0, y1);
        cells++;
      }
    }
    const data = new Float32Array(verts);
    count = data.length / 2;
    if (typeof window !== 'undefined') window.__seaPatch = { cells, verts: count, R: PATCH_R, farR: PATCH_FAR_R };
    vao = gl.createVertexArray();
    buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindVertexArray(null);
  }

  // `s` is the floor's own state object, so every term below is the number the floor is using this
  // frame rather than a second opinion about it.
  function draw(cam, s, cssH, lut, refl) {
    if (!s || !lut || !lut.tex) return 0;
    const roll = s.seaRoll || 0;
    if (roll <= 0.0001 || !(s.swell > 0)) return 0;   // no swell, no mesh — the flat floor is the whole sea
    if (!vao) build();
    // The foam field steps first: it draws into its own target, and the water reads the result. Off,
    // it binds a black texel and the sea is as it shipped.
    const fOn = (s.seaFoamSim || 0) > 0;
    if (!foamSim) foamSim = createSeaFoam(gl);
    if (fOn) foamSim.step(s, lut);
    gl.useProgram(prog); applyLinOut(gl, prog);
    foamSim.bind(fOn, loc.foamF, loc.foamFO, loc.foamFS);
    const vpM = mat4f(viewProjMatrix(cam, cssH));
    gl.uniformMatrix4fv(loc.viewProj, false, vpM);
    gl.uniform2f(loc.a, s.ax || 0, s.ay || 0);
    gl.uniform1f(loc.t, s.t || 0);
    gl.uniform1f(loc.roll, roll);
    gl.uniform1f(loc.patchR, PATCH_R);
    gl.uniform1f(loc.rimFade, RIM_FADE);
    gl.uniform1f(loc.farR, s.seaFar > 0 ? PATCH_FAR_R : 0);
    gl.uniform1f(loc.farFade, FAR_FADE);
    gl.uniform1f(loc.farBody, s.seaFarBody == null ? 0.22 : s.seaFarBody);
    gl.uniform1f(loc.wind, s.seaWind || 0);
    gl.uniform1f(loc.state, s.seaState == null ? 0 : s.seaState);
    gl.uniform1f(loc.foam, s.seaFoam == null ? 1.2 : s.seaFoam);
    // ⚠ THE THRESHOLD ABOVE WAS QUANTILED WITH THIS EXACT GAIN. They travel together or the sea
    // foams over the wrong fraction of itself — which is why the tune key reaches the JS inversion
    // as well as the shader, rather than being a shader-side switch.
    gl.uniform1f(loc.tear, s.seaTear == null ? 0 : s.seaTear);
    const wd = s.seaWindDir || [1, 0];
    gl.uniform2f(loc.windDir, wd[0], wd[1]);
    gl.uniform1f(loc.wakeAmp, s.wakeAmp == null ? 0.06 : s.wakeAmp);
    // ⚠ WRITTEN EVERY FRAME, INCLUDING THE FRAMES WITH NO BOATS IN THEM. A uniform holds its last
    // value, so a count left over from a frame that had one leaves a wake standing in open water
    // for the rest of the session, with nothing moving to explain it.
    const wk = s.wakes || [];
    const n = Math.min(wk.length, MAX_WAKES);
    gl.uniform1i(loc.nWake, n);
    if (n > 0) {
      const P = new Float32Array(MAX_WAKES * 4), S = new Float32Array(MAX_WAKES * 4);
      for (let i = 0; i < n; i++) {
        const w = wk[i];
        P[i * 4] = w.x; P[i * 4 + 1] = w.y; P[i * 4 + 2] = w.dx; P[i * 4 + 3] = w.dy;
        S[i * 4] = w.spd; S[i * 4 + 1] = w.beam; S[i * 4 + 2] = w.amp ?? 1; S[i * 4 + 3] = w.bow ?? 1;
      }
      gl.uniform4fv(loc.wakeP, P);
      gl.uniform4fv(loc.wakeS, S);
    }
    // Written every frame, like the wakes, or a boat that left leaves a hole in the sea behind it.
    const hl = s.ownHull;
    gl.uniform4f(loc.hullP, hl ? hl.x : 0, hl ? hl.y : 0, hl ? hl.dx : 1, hl ? hl.dy : 0);
    gl.uniform4f(loc.hullS, hl ? hl.hl : 1, hl ? hl.hb : 1, hl ? hl.z : 0, hl ? hl.k : 0);
    // The rotor wash (rotorWashes in windshield.js). Written every frame for the same reason as the
    // wakes: a count left from the last frame leaves rings standing where a craft has gone.
    const ws = s.washes || [];
    const nw = Math.min(ws.length, MAX_WASH);
    gl.uniform1i(loc.nWash, nw);
    gl.uniform1f(loc.washAmp, s.washAmp == null ? 0.014 : s.washAmp);
    if (nw > 0) {
      const P = new Float32Array(MAX_WASH * 4);
      for (let i = 0; i < nw; i++) { const w = ws[i]; P[i * 4] = w.x; P[i * 4 + 1] = w.y; P[i * 4 + 2] = w.reach; P[i * 4 + 3] = w.k; }
      gl.uniform4fv(loc.washP, P);
    }
    gl.uniform1f(loc.amp, s.seaAmp == null ? 0.02 : s.seaAmp);
    gl.uniform1f(loc.seaLit, s.seaLit == null ? 0 : s.seaLit);
    gl.uniform1f(loc.sss, s.seaSss == null ? 0 : s.seaSss);
    gl.uniform1f(loc.spread, s.seaSpread == null ? 0 : s.seaSpread);
    gl.uniform1f(loc.shelter, s.seaShelter == null ? 0 : s.seaShelter);
    gl.uniform1f(loc.shoal, s.seaShoal == null ? 0 : s.seaShoal);
    gl.uniform1f(loc.refract, s.seaRefract == null ? 0 : s.seaRefract);
    const rot = s.seaRot || [1, 0];
    gl.uniform2f(loc.seaRot, rot[0], rot[1]);
    gl.uniform1f(loc.surf, s.seaSurf == null ? 0 : s.seaSurf);
    gl.uniform1f(loc.bore, s.seaBore || 0);
    gl.uniform1f(loc.face, s.seaFace || 0);
    // Written every frame, like the wakes: a count left from the last frame leaves a breaker
    // standing in the sea after it's gone.
    const bk = s.breakers;
    gl.uniform1i(loc.nBrk, bk ? bk.n : 0);
    if (bk) { gl.uniform4fv(loc.brkP, bk.P); gl.uniform4fv(loc.brkS, bk.S); }
    gl.uniform1f(loc.foamMatte, (s.seaFoamSim || 0) > 0 ? 1 : 0);
    gl.uniform1f(loc.chopR, s.seaChopR == null ? 0 : s.seaChopR);
    // ⚠ A ZERO COUNT IS NOT ENOUGH ON ITS OWN — a uniform holds its last value, so a frame with
    // no trail must still SET the count or the shader goes on walking the buffer it was handed
    // minutes ago, drawing foam that is no longer anywhere near a boat. The array itself can be
    // left stale because the loop is bounded by the count.
    const fm = s.foam;
    gl.uniform1i(loc.foamN, fm ? fm.n : 0);
    if (fm) {
      gl.uniform4fv(loc.foamP, fm.pts);
      gl.uniform4f(loc.foamBox, fm.box[0], fm.box[1], fm.box[2], fm.box[3]);
      gl.uniform1f(loc.foamBeam, fm.beam);
      gl.uniform1f(loc.foamSpread, fm.spread);
    }

    // ⚠ THE SUN ARRIVES AS A BEARING AND AN ELEVATION SINE, so the 3-vector is exact and free —
    // `sun.elev` IS sin(elevation) and `sun.dir` a unit 2-D bearing. A plausible {x,y,z} passed in
    // here instead is the trap `vehicleRenderSmoke` was written for.
    const sd = s.sunDir || [0, 0], se = Math.max(s.sunElev || 0, 0), sc = Math.sqrt(Math.max(0, 1 - se * se));
    const md = s.moonDir || [0, 0], me = Math.max(s.moonElev || 0, 0), mc = Math.sqrt(Math.max(0, 1 - me * me));
    gl.uniform3f(loc.sunDir3, sd[0] * sc, sd[1] * sc, se);
    gl.uniform3f(loc.moonDir3, md[0] * mc, md[1] * mc, me);
    gl.uniform1f(loc.night, s.night || 0);
    gl.uniform1f(loc.nm, s.nm == null ? 1 : s.nm);
    const hor = s.hor || [0.3, 0.4, 0.5];
    gl.uniform3f(loc.hor, hor[0], hor[1], hor[2]);
    const body = s.seaBody || [0.133, 0.243, 0.345];
    gl.uniform3f(loc.body, body[0], body[1], body[2]);
    gl.uniform3f(loc.eye, s.ax || 0, s.ay || 0, s.EH == null ? 0.12 : s.EH);
    gl.uniform1f(loc.hz, s.hz || 0);
    gl.uniform1f(loc.hazeMax, s.hazeMax == null ? 1 : s.hazeMax);
    gl.uniform1f(loc.depth, s.depth || 200);
    gl.uniform1f(loc.r, s.R || 0);
    gl.uniform1i(loc.mh, lut.mh | 0);
    bindCoast(gl, loc, s, lut);
    gl.uniform1f(loc.deepCol, lut.tex2 ? s.seaDepthCol || 0 : 0);
    gl.uniform1f(loc.chopFade, s.seaChopFade || 0);
    gl.uniform1f(loc.rough, s.seaRough || 0);
    // The shore is on the depth plane, so with none built these are off.
    gl.uniform1f(loc.shoreWash, lut.tex2 ? s.shoreWash || 0 : 0);
    gl.uniform1f(loc.shoreKinds, lut.tex2 ? s.shoreKinds || 0 : 0);
    gl.uniform1f(loc.seaFine, s.seaFine || 0);
    gl.uniform1f(loc.foamTex, s.seaFoamTex || 0);
    gl.uniform1f(loc.caustic, lut.tex2 ? s.seaCaustic || 0 : 0);
    gl.uniform1f(loc.clouds, s.seaClouds || 0);

    // ⚠ UNIT 2. The floor holds 0 and 1 for its two LUTs and `mirror.js` already clears 1 before
    // its prepass because ground.js leaves a sampler there — a collision here is a failed draw,
    // and a failed draw draws NOTHING and says nothing.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, lut.tex);
    gl.uniform1i(loc.lut0, 2);
    // ⚠ UNIT 5. 0 and 1 are the floor's own two planes, 2 is the one this layer borrows, 3 and 4 are
    // the reflection and its sky — and an unbound sampler reads WHITE on some drivers, which here is
    // a sea that is open everywhere and a feature that looks switched off.
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, lut.tex1 || lut.tex);
    gl.uniform1i(loc.lut1, 5);
    // ⚠ UNIT 6, the seabed depth. Falls back to the colour plane, whose red is never read as a depth
    // anyone could break in (it only binds when the floor has not built the plane yet).
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, lut.tex2 || lut.tex);
    gl.uniform1i(loc.depthT, 6);

    // ⚠ BIND SOMETHING EVEN WHEN IT IS OFF. An unbound sampler reads white on some drivers, which
    // is a sea reflecting a blank page rather than a sea reflecting nothing — ground.js records the
    // same trap. So the units are always filled and uReflOn is what decides.
    const R = refl || {};
    const on = R.tex && (s.seaRefl || 0) > 0 ? 1 : 0;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, R.tex || lut.tex);
    gl.uniform1i(loc.refl, 3);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, R.sky || lut.tex);
    gl.uniform1i(loc.sky, 4);
    bindSeaDetail(gl, loc.seaDetail, loc.seaDetailAmt, s.seaDetail == null ? SEA_DETAIL_AMT : s.seaDetail);
    gl.uniform1f(loc.reflOn, on);
    gl.uniform1f(loc.rain, Math.min(1, s.rain > 0 ? s.rain : 0));
    gl.uniform1f(loc.skyOn, R.sky ? 1 : 0);
    gl.uniform1f(loc.reflGain, s.seaRefl || 0);
    gl.uniform1f(loc.reflBend, s.seaReflBend == null ? 26 : s.seaReflBend);
    gl.uniform2f(loc.reflVP, R.w || 1, R.h || 1);
    bindReflReproj(gl, loc.reflH, loc.reflRe, on ? R.H || null : null);
    const st = s.skyTop || [0.35, 0.5, 0.7], sh = s.skyHorCol || s.hor || [0.6, 0.7, 0.8];
    gl.uniform3f(loc.skyTop, st[0], st[1], st[2]);
    gl.uniform3f(loc.skyHor, sh[0], sh[1], sh[2]);

    // ── THE LIGHTS THAT LIE ON THE WATER ──────────────────────────────────────────────────────
    //
    // ⚠ THE SAME LIST THE WALL WASH AND THE WET ROAD TAKE, arriving on the floor opts this pass is
    // already handed — nothing is collected for the sea and nothing is authored. world.js nulls
    // 'wetLights' for the floor on purpose (GROUND_FULL repaints over everything that term is
    // gated to), so the sea gets its own field rather than reviving that one.
    const nl = (s.seaNeon > 0 ? s.seaLights : null) || EMPTY_NEON;
    const nn = Math.min(NEON_MAX, nl.length);
    for (let i = 0; i < nn; i++) {
      // The record shape pickLights produces: p = ground point and height, r = reach.
      const L = nl[i];
      NEON_P[i * 4] = L.p[0]; NEON_P[i * 4 + 1] = L.p[1]; NEON_P[i * 4 + 2] = L.p[2]; NEON_P[i * 4 + 3] = L.r;
      // ⚠ 'rgbRaw', NEVER 'rgb' — the third reader to need this sentence, after the wet road and the
      // wet specular. 'rgb' is the colour AS A WALL WASH: scaled by that term's own gain and by the
      // night, so it is zero whenever the wash is off and small whenever it is turned down. A
      // reflection is not a wash and must not inherit its strength. Measured: with 'rgb' the streak
      // moved 0.000% of the frame at every gain, on a scene whose sixteen chosen lights all carried
      // a real 'rgbRaw' and a flat [0,0,0] 'rgb' — which reads exactly like a feature that is not
      // wired up, and is the same shape of failure install.js lists five times over.
      const c = L.rgbRaw || L.rgb;
      NEON_C[i * 3] = c[0]; NEON_C[i * 3 + 1] = c[1]; NEON_C[i * 3 + 2] = c[2];
    }
    gl.uniform1i(loc.neonN, nn);
    if (nn > 0) { gl.uniform4fv(loc.neonP, NEON_P); gl.uniform3fv(loc.neonC, NEON_C); }
    gl.uniform1f(loc.neonGain, nn > 0 ? (s.seaNeon || 0) : 0);
    // ⚠ THE VARIANCE IS DERIVED FROM THE LIVE WIND AND NOT FROM THE SEA STATE SCALAR. 'seaState' is
    // a reservoir with minutes of lag in it, which is right for wave HEIGHT — a sea takes time to
    // get up — and wrong for the slope of the ripples, which answer a gust immediately.
    const sv = seaSlopeVariance(s.seaKt || 0);
    gl.uniform2f(loc.sig2, sv.u, sv.c);
    // ⚠ COMPUTED ONCE PER FRAME IN windshield.js AND HANDED OVER, never re-derived here: the test is
    // 'seaHeight' at the camera against the camera's own z, and a second expression of it would be a
    // boundary that disagrees with the surface it is testing against.
    gl.uniform1f(loc.under, s.seaUnder || 0);
    gl.uniform1f(loc.underD, Math.max(0, s.seaUnderD || 0));
    gl.uniform1f(loc.underExt, s.seaUnderExt == null ? 1 : s.seaUnderExt);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);            // the sea is a solid surface: it hides what is under it
    gl.disable(gl.CULL_FACE);      // a trough seen from a crest shows the far side of the wave
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // premultiplied, for the rim hand-off
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    gl.bindVertexArray(null);
    // The curling lip over the breaking crests (gl/sea-lip.js), on the textures still bound above.
    let lipTris = 0;
    if ((s.seaLip || 0) > 0) lipTris = (lip || (lip = createSeaLip(gl))).draw(vpM, s, lut);
    gl.activeTexture(gl.TEXTURE0);
    return count / 3 + lipTris;
  }

  return { draw, get tris() { return count / 3; } };
}

declareProgram(VERT, FRAG);
