// THE GROUND ITSELF, ON THE GPU: 'drawMode7Floor', the per-pixel software raster that was GLASS 1's
// biggest fixed cost (why 'PERF_DS' exists), moved to a fragment shader as the same function.
// ⚠ THE TERM ORDER IS THE RASTER'S: material multiplies into one 'tex' scalar in a fixed sequence
// (concrete, grass, hillshade, arid, water, shoreline, near field, downwash), with specular adds
// outside it. Later steps read earlier ones (hillshade is gated on waterness; the shoreline emboss
// reads the surf band's waterW), so reordering changes the picture.
// ⚠ ONLY THE NOISE DIFFERS: 'vnoise2''s 'fract(sin(n * 12.9898) * 43758.5453)' needs 64 bits and
// quantises at highp, so an integer hash with the same statistics is used. Clay cracks and wind
// lanes fall in different places; nothing stands on that grain or reads it.
// ⚠ IT'S COMPLETE AND THE DEFAULT; 'RENDER_TUNE.glFloor = 0' restores the raster. '__glFloor()' over
// twenty scenes: worst 2.30% of pixels differ, mean colour 0.10 to 0.72%; 32.9 ms to 1.3 on a city
// cab frame, 65.4 to 0.6 over open sea.
// ⚠ THE FAIL-SAFE IS IN windshield.js: every failure ends at 'RENDER_TUNE.gl = 0', and
// 'drawMode7Floor' tests that as well as 'glFloor', or a machine with no WebGL2 has no ground.

// ⚠ THE CLIP RANGE IS IMPORTED, AND IT USED TO BE A LITERAL COPY. The z uniforms below read
// `const near = 0.06, far = 400.0` until the plane became something the frame fits to its camera
// — the exact second copy the ⚠ on NEAR/FAR in camera.js warns about, and the exact thing that
// goes wrong quietly once the number moves: the mass clips at the frame's own plane while the
// floor writes depth for one nothing else uses, so the ground sits a hair off every building
// standing on it and nothing in the picture says why.
import { NEAR, zRow, JITTER } from './camera.js';
import { HEIGHT_FOG_GLSL } from './fog.js';
import { declareProgram, layerProgram } from './programs.js';
import { VNOISE_T_GLSL, bindValueNoise } from './core/valuenoise.js';
import { groundTextures } from './core/detail/detail.js';
import { SEA_GLSL } from './sea-glsl.js';
import { COAST_GLSL, COAST_LAND_GLSL } from './coast-glsl.js';
import { SHORE_GLSL, SHORE_WASH_GLSL } from './shore-glsl.js';
import { SEA_DETAIL_GLSL, SEA_DETAIL_AMT, bindSeaDetail } from './sea-detail.js';   // the ONE GLSL copy of the swell — water.js includes the same string, and client/shared/sea-swell.js is the JS original
import { linearOut, applyLinOut, LIN, linRgb, LIN_IN_GLSL } from './colour.js';
import { TOON_GLSL } from './toon.js';
import { PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { lampGlsl, LAMP_GROUND_UNIFORMS, bindLampGround } from './lamp-ground.js';
import { FIG_SHADOW_GLSL, FIG_SHADOW_UNIFORMS, bindFigShadow } from './figshadow.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { CLIFF_ROCK_GLSL } from './cliff-rock.js';
import { ASH_COVER_GLSL } from './ash-cover.js';
import { MOUNTAIN_LIGHT_GLSL, MOUNTAIN_LIGHT_UNIFORMS, bindMountainLight } from './mountain-light.js';
import { BIOME_GROUND, GROUND_BLEND_BYTES, groundBlendRow } from '../../../../shared/ground-palette.js';

// Which of two natural grounds shows at a point; the notes are where the floor uses it. The grass and stones that stand
// on the ground ask it too (gl/ground-kit.js), so both stop at one line. ⚠ It stays in this file: scripts/shapes/groundblend.mjs reads it here.
// Two noise fields, and each ground breaks up along its own direction through the pair: one field between them would
// cancel wherever two grounds rose together. An octave goes when its wavelength nears the pixel.
export const GROUND_SHARES_GLSL = `vec4 groundShares(vec4 w, vec4 id, vec4 rise, vec4 soft, vec4 th, vec2 p, float fp) {
  vec4 W = vec4(dot(w, vec4(equal(id, id.xxxx))), dot(w, vec4(equal(id, id.yyyy))),
                dot(w, vec4(equal(id, id.zzzz))), dot(w, vec4(equal(id, id.wwww))));
  if (max(max(W.x, W.y), max(W.z, W.w)) > 0.999) return w;   // one ground: its own tiles blend smoothly, and no noise is read
  vec2 n = vec2(0.0);
  float f = 1.3, a = 1.0;
  for (int i = 0; i < 5; i++) {
    float k = a * clamp((0.25 - fp * f) / 0.15, 0.0, 1.0);
    if (k <= 0.0) break;
    n += k * (vec2(vnoiseT(p.x * f + 3.1, p.y * f - 7.9), vnoiseT(p.x * f - 41.7, p.y * f + 19.3)) - 0.5);
    f *= 3.1; a *= 0.62;
  }
  vec4 an = id * 2.39996;
  vec4 h = (rise * 255.0 - 128.0) / 127.0 + 1.05 * (n.x * cos(an) + n.y * sin(an)) + th;
  vec4 s = W + clamp(h, -0.42, 0.42) * min(W * 3.0, 1.0);
  float give = 0.012 + dot(w, soft) * 0.55 + fp * 3.0;
  vec4 b = max(s - (max(max(s.x, s.y), max(s.z, s.w)) - give), 0.0) * w / max(W, vec4(1e-4));
  return b / max(dot(b, vec4(1.0)), 1e-5);
}`;

// A screen-filling triangle rather than a quad: no diagonal seam, one fewer vertex, and the
// interpolators do not care. The vertex shader synthesises it from gl_VertexID, so there is no
// buffer to bind at all.
const VERT = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
precision highp int;

// The camera, as drawMode7Floor's own terms. Every one of these is lifted from that function
// rather than re-derived, because a floor drawn from a slightly different camera is a floor the
// buildings do not stand on.
uniform float uEH;         // eye height, after the chase lift and the floor
uniform float uHorizonY;   // in CSS pixels, and it can sit off the canvas in a steep chase
uniform float uDepth;      // the vertical focal length
uniform float uPitch;      // camera pitch, radians, + tips down; 0 is the level Mode-7 camera exactly
uniform float uCx;         // principal point across
uniform float uHalfW;
uniform float uLAT;        // halfW / the camera's lateral focal length — see viewLatFocal
uniform float uSinh;
uniform float uCosh;
uniform vec2  uA;          // the craft's ground point, chase offset already folded in
// What stands in the street casts on the tarmac this pass paints (gl/propshadow.js). wx, wy are in
// the map window's frame, the one the prop map is fitted in. uPropOn 0 skips it.
uniform highp sampler2D uPropMap;
uniform mat4 uPropVP;
uniform float uPropOn;
uniform float uPropTexel;
uniform float uPropBias;
uniform float uPropGround;
${PROP_SHADOW_GLSL}
// the people near you on their own fine map (gl/figshadow.js); uFigGround is as dark as uPropGround
uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn; uniform float uFigTexel; uniform float uFigBias;
uniform float uFigGround;
${FIG_SHADOW_GLSL}
uniform sampler2D uLampG; uniform vec4 uLampK; uniform vec4 uLampD;   // the night on the ground and the street lamps in it (gl/lamp-ground.js)
${lampGlsl('ground', 'grey')}
uniform float uDpr;        // gl_FragCoord is in device pixels; everything above is in CSS
uniform float uViewH;
// The TAA jitter (camera.js JITTER) in device pixels, 0 when it's off. See the ⚠ at the top of main.
uniform vec2 uJitPx;

uniform sampler2D uLut0;   // rgb = tile colour, a = waterness
uniform sampler2D uLut1;   // r = grassness, g = hillshade/2, b = paved
// Footfall, from footfallFill in windshield.js: r = wear, g = path bits x 16 (N 1, E 2, S 4, W 8),
// b = litter, a = how green the open country round the tile is.
uniform sampler2D uLut3;
// How each tile's ground meets the next (GROUND_BLEND in client/shared/ground-palette.js): r = its row, g = its rise,
// b = its softness, a = 1 on natural ground, 0 on water and paving.
uniform sampler2D uLut4;
uniform float uBlend;      // RENDER_TUNE.glGroundBlend; 0 is the seams as they were
uniform highp sampler2DArray uGTex;   // the six grounds up close (gl/core/detail/families.js GROUND)
uniform float uGTexK;      // RENDER_TUNE.glGroundTex; 0 is the ground as it was, and nothing is read
uniform float uStand;      // blades stand here (gl/ground-kit.js)
uniform float uWear;       // RENDER_TUNE.glWear; 0 is the ground as it was
uniform float uGrain;      // RENDER_TUNE.glGrain; 0 is the material as it was
uniform float uMud;        // the ground's pond level, 0-1: puddles in the mud grow with it
uniform int   uMh;         // the LUT is uMh x uMh
uniform float uR;          // the window's half-width in tiles

uniform vec3  uHor;        // horizon colour the haze mixes toward, 0-1
uniform float uSheenK;     // how much of Fresnel the sea's sky sheen takes past half: the night's share (gl/night-sky.js)
uniform float uHz;         // the haze slider
uniform float uHazeMax;
uniform float uNm;         // night dim, 1 - night * 0.42
uniform float uFreq;       // RENDER_TUNE.tile
uniform float uCwarp;      // coast warp amplitude, in tiles
uniform float uShoreWash;  // the wash up the shore (glShoreWash); 0 is the band at the waterline
uniform float uShoreKinds; // the edge by what it's made of (glShoreKinds)
uniform sampler2D uShoreT; // the depth plane: g near paving, a the kind of shore (windshield.js seabedDepthBytes)
uniform float uShoreWet;   // wet ground at the waterline (RENDER_TUNE.glShoreWet); 0 is the faint band that shipped
uniform vec2  uWc;         // the window centre in WORLD tiles — the warp phase is absolute
uniform float uSeamEB;
// Holes in the ground: a truck shed's lift well while its platform is down (windshield.js BAY_LIFT), so the
// basement under the shed shows through it. x0, y0, x1, y1 in world tiles; nothing is drawn inside one, and
// it writes no depth, so whatever stands below the ground there is seen. uHoleT turns the world to the holes' own
// axes: a ship's hold lies the way she's heading, and is the only hole there is while you're aboard.
#define MAX_HOLE 6
uniform mat2  uHoleT;
uniform vec4  uHole[MAX_HOLE];
uniform int   uHoleN;

// The wildlands palette, for the ground past the window. Uniforms rather than literals because
// these two are BIOME_GROUND.badlands and .redrock, which the LUT paints the near half of the same
// desert with: a second copy here would be a copy that could be retuned on one side only, and the
// symptom would be a colour step at the window edge that looks like the blend being wrong.
uniform vec3 uFarDirt;
uniform vec3 uFarRock;
uniform sampler2D uWild;   // the wildlands: rgb ground colour, a = sea (client/shared/wildlands.js)
uniform vec4  uWildRect;  // x0, y0 in world tiles, then the texture's size in world tiles
uniform float uWildOn;
uniform sampler2D uRelief;  // the carved relief: r = ground height (world z), g = how far into the wildlands (wildlands.js reliefShadePlanes), b = how much ash lies on a cliff there
uniform vec4  uReliefRect;  // x0, y0 in world tiles, then the texture's size in world tiles
uniform float uReliefOn;
${MOUNTAIN_LIGHT_GLSL}
uniform float uGZOn;        // RENDER_TUNE.groundZ: march the ray through the relief's height
uniform float uGZMax;       // the relief's highest point, world z: no ray above it can hit
uniform float uGZFar;
uniform float uGZFlat;      // the ground is 0 this far round the eye (windshield.js groundFlatRadius): the march starts there
// how far the march looks, in forward tiles (uGZFar); the height itself is gl/ground-height.js
${GROUND_HEIGHT_GLSL}
${CLIFF_ROCK_GLSL}
${ASH_COVER_GLSL}
uniform vec2 uCliffK;       // the rock's own detail (RENDER_TUNE.cliffRock), a cliff's shadow (cliffShadow)
const int GZ_STEPS = 96;
uniform int uGZN;           // the steps actually taken (RENDER_TUNE.groundZSteps), at most GZ_STEPS
uniform float uFarOn;     // RENDER_TUNE.farTerrain; 0 puts the clamp back

// THE VOID HIGHWAY, PAST THE WINDOW. Segment endpoints in window-relative tiles (the frame wx/wy
// are already in), a half-width, and the packed-dirt colour the near road paints with. See farRoad.
// ⚠ AN ARRAY THIS LONG IS A UNIFORM BUDGET QUESTION, AND THE ANSWER WAS MEASURED RATHER THAN
// ASSUMED. A vec4[48] is 48 of the fragment shader’s uniform vectors; WebGL2 only GUARANTEES 224,
// and a floor that will not link does not degrade — it throws, which hands the whole city back to
// the 2-D renderer. Linked and counted: 114 of 224, so there is room for this and for the twelve
// the wet-road reflection already takes. Raise it and re-count.
const int MAX_ROAD = 48;
uniform int   uNRoad;
uniform vec4  uRoadSeg[MAX_ROAD];   // xy = one end, zw = the other
uniform float uRoadW;
uniform float uRoadNear;   // tiles ahead of the eye where the ground pass's own road has faded out (windshield.js groundReach)
uniform vec3  uRoadCol;

// The N64 fog band, which is a SECOND distance term and not the haze above it: the haze is a
// per-row wash toward the horizon, and this is a squared ramp between two world distances that the
// BUILDING pass shares. Leaving it out made the far ground and the far towers dissolve at
// different rates, which reads as a skyline floating over the plain.
uniform float uFogAmt;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogCol;
// The air at street level — see gl/fog.js. The terrain is at z = 0 like the streets are, so this
// is the same degenerate case the ground pass takes, and it must be the same arithmetic: the road
// is drawn over this floor and a seam between the two would be a line of haze along every kerb.
uniform float uFogH;
uniform float uFogHScale;     // the horizon colour times the night dim, already resolved

// Water, and the weather over it.
uniform float uT;          // seconds
// ── THE LIT SEA ───────────────────────────────────────────────────────────────────────────────
// uSeaLit is RENDER_TUNE.glSeaLit: how much of the water's shading comes from a real surface
// normal rather than from the shipped brightness tint. 0 is bit-identical to the sea that shipped,
// which is the whole reason the two models are mixed rather than added.
// uSeaRoll is the long swell's amplitude in TILES — the 8.6-tile train that carries the rolling
// read and that a hull rides. It is the term Phase 5 drives off the sea state; at 0 there is no
// roll at all and only the 1-tile chop remains.
// uSeaAmp is the chop's own physical amplitude, also in tiles.
uniform float uSeaLit;
uniform float uSeaRoll;
uniform float uSeaWind;   // the wind sea amplitude — the steep 3.2-tile train
uniform float uShoal;    // how far, in tiles, a crest is dragged along the shore as it shallows
uniform vec2  uSeaRot;   // (cos, sin) of the sea's heading: it runs downwind; (1, 0) is as shipped
uniform float uSurf;     // 0 = the surf band pulses on its own clock as shipped, 1 = it runs up and back with the swell
uniform float uBore;   // the broken wave's bore runs further up the sand and leaves a foam line; 0 is as shipped
uniform float uSpread;   // 0 = the single-train sea that shipped, 1 = the full spectral band
uniform float uSeaAmp;
uniform float uFoamFar;   // Monahan whitecap threshold for the smooth chop; negative = the fixed 0.90
uniform vec2  uSunDir;
uniform float uSunElev;
uniform vec2  uMoonDir;
uniform float uMoonElev;
uniform float uNight;
// ── THE CITY'S LIGHT LYING ON THE WATER ────────────────────────────────────────────────────────
// The same six the mesh takes, and the same Cox & Munk glitter — see 'seaGlitter' in sea-glsl.js.
// ⚠ THE FLOOR NEEDS IT AS WELL AS THE MESH, AND NOT ONLY FOR THE FAR FIELD. water.js returns
// without drawing at all when the swell is zero ("no swell, no mesh — the flat floor is the whole
// sea"), so a GLASSY sea has no mesh anywhere — and a glassy sea is the single case where a
// reflection matters most. Measured before this was here: 3.91% of a night frame at sea state 0.55
// and 0.00% at state 0, which reads as a reflection that switches itself off on flat water.
#define NEON_MAX 6
uniform int   uNeonN;
uniform vec4  uNeonP[NEON_MAX];   // xyz = ground point and height, w = reach in tiles
uniform vec3  uNeonC[NEON_MAX];
uniform float uNeonGain;
uniform float uHeliDown;   // downwash strength; 0 for anything that is not a heli in ground effect
uniform float uRotor;
uniform vec2  uDC;         // the craft's ground point, for the downwash disc

// The z mapping projMatrix uses, so the floor lands in the SAME depth buffer the mass does.
uniform float uZA;
uniform float uZB;

// ── WET TARMAC: THE CITY'S OWN LIGHTS, REFLECTED ───────────────────────────────────────────────
//
// Every one of the reference boards this was built from has neon lying on wet asphalt, and this
// shader already holds all three things that needs: the world point under the pixel, how far away
// it is, and — in uLut1.b — whether it is PAVED. The lights are the same list the mass shader takes
// for its wall wash, so nothing new is collected and nothing new is authored.
//
// ⚠ SIX, NOT TWELVE. The brightest few are the whole effect, and this is per-pixel over the entire
// lower half of the frame rather than over the walls.
//
// ⚠ AND IT IS SWITCHED OFF, BECAUSE THIS SHADER CANNOT SEE MOST OF THE ROAD. Measured: on bare
// ground the floor is 55.6% of the frame, and on a paved street it is 17.9% — GROUND_FULL draws
// every road and pavement tile as an opaque quad at SURF_EPS, ON TOP of the floor, so the surface
// this term is gated to (pavedW) is precisely the surface the ground pass then covers. The term is
// correct and invisible. Finishing it means putting the same reflection in gl/ground.js's shader,
// or stopping the tile fill from being opaque over the floor — a design decision, not a tune.
const int MAX_WET = 6;
uniform int   uNWet;
uniform vec3  uWetP[MAX_WET];   // ground point x,y in THIS shader's frame + the light's height
uniform vec3  uWetC[MAX_WET];   // colour, 0-1
uniform float uWetR[MAX_WET];   // reach in tiles, the same figure pickLights gives the wall wash
uniform float uWet;             // how wet the ground is, 0-1

// ── SNOW LYING ON THE GROUND ───────────────────────────────────────────────────────────────────
//
// How deep it lies, 0-1, integrated from the weather in windshield.js — see 'SNOW_NOW'. Snow is an
// accumulation rather than a film, which is why it is not another reading of 'uWet'.
//
// ⚠ THE FLOOR IS THE TERRAIN AND NOT THE STREETS. 'GROUND_FULL' paints every road and pavement tile
// as an opaque quad on top of this shader, so what is covered here is the open ground — the grass,
// the desert, the verges, the parks and everything outside the city — and the city's own snow is in
// gl/ground.js. That is the same split the wet reflections were forced into, in the same words, and
// the note on 'uWet' above is the record of finding it out the expensive way. This one was built
// with it already known.
uniform float uSnow;

// ── WHEEL TRACKS CUT INTO IT ───────────────────────────────────────────────────────────────────
//
// Points of a path in the same window-relative tiles this shader already works in, collected on
// the CPU from the own ship and from every CONTACT with its wheels down — see the store in
// windshield.js. xy is the point, z is how far from buried it is (1 fresh, 0 gone), and w is 1
// when it joins the NEXT point and 0 when it is the last of a run.
//
// ⚠ ONE ARRAY, POINTS RATHER THAN SEGMENTS, AND THAT IS WHAT PAYS FOR THE FADE. A segment list
// would be a vec4 of two endpoints with nowhere left to put the burial, so the fade would need a
// second array and twice the uniform vectors. A polyline carries n-1 segments in n vec4s AND has
// a spare component per point, which the run-break flag then rides for nothing.
const int MAX_TRACK = 40;
uniform int   uNTrack;
uniform vec4  uTrack[MAX_TRACK];
uniform float uTrackHalf;   // half the wheel track: the two marks sit this far either side
uniform float uTrackW;      // half-width of ONE wheel mark
uniform vec4  uTrackBox;    // the whole path bounded, padded — see the reject below

// How much of the cover this fragment has had cut out of it, 0-1.
//
// ⚠ ONE DISTANCE, TWO WHEELS. The perpendicular distance to the centreline is all that is needed:
// a pair of marks either side of it is abs(d - half) tested against the width, so nothing has to
// store, upload or walk a second polyline. ⚠ It is the perpendicular to the segment's own LINE and
// not the distance to the segment — see the trap inside.
//
// ⚠ AND IT CONSERVES INK AT RANGE, the rule gl/strokes.js states for a sub-pixel wire and
// roadCoverage repeats for a distant road: a mark thinner than the pixel it lands in is drawn
// faint rather than by a coin toss, or a track a long way off is a crawling dotted line.
// A footprint (w 2..3, its heading the fraction of a turn past 2; z its fade, negative for the
// left foot). ⚠ IT PRESSES THE SNOW, IT DOES NOT CUT IT. trackCut skips prints: a boot packs the
// cover down rather than taking it off, so the print stays snow, a shade darker, and its relief is
// shaded off the slope of a height field: a sole of two smooth-unioned ellipses (ball and heel,
// with the arch pinched on the inside), lugs across the tread near the eye, and a lip of snow
// pushed up round the rim. Units below are W, the half-width of the sole, in tiles.
const float PR_W = 0.0036;
float printSdf(vec2 q, float side) {
  vec2 c1 = vec2(0.85, -0.14 * side), r1 = vec2(1.85, 1.0);
  vec2 c2 = vec2(-1.75, 0.06 * side), r2 = vec2(0.92, 0.78);
  float a = (length((q - c1) / r1) - 1.0) * 1.0;
  float b = (length((q - c2) / r2) - 1.0) * 0.8;
  float k = 0.35, h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float printH(vec2 q, float side, float tread) {
  float s = printSdf(q, side);
  float inside = 1.0 - smoothstep(-0.35, 0.12, s);
  float lug = tread * 0.22 * smoothstep(0.2, 0.7, sin(q.x * 6.5)) * (1.0 - smoothstep(-0.45, -0.15, s));
  return -inside + lug + 0.28 * exp(-((s - 0.32) * (s - 0.32)) / 0.07);
}
// x: how packed the snow is here (0-1), y: the relief's light, signed.
// lit: xy toward the light (the sun, the moon at night), z how hard its low angle rakes the relief.
vec2 printMark(vec2 gp, float fp, vec3 lit) {
  if (uNTrack < 1) return vec2(0.0);
  if (gp.x < uTrackBox.x || gp.y < uTrackBox.y || gp.x > uTrackBox.z || gp.y > uTrackBox.w) return vec2(0.0);
  float ink = min(1.0, PR_W / max(fp, 1e-5));
  float tread = 1.0 - smoothstep(0.12, 0.4, fp / PR_W);
  float relief = 1.0 - smoothstep(0.35, 1.2, fp / PR_W);
  float e = max(fp / PR_W, 0.1);
  vec2 Lw = normalize(lit.xy + vec2(1e-5, 0.0));
  vec2 m = vec2(0.0);
  for (int i = 0; i < MAX_TRACK; i++) {
    if (i >= uNTrack) break;
    vec4 A = uTrack[i];
    if (A.w < 1.5) continue;
    vec2 d = gp - A.xy;
    if (dot(d, d) > 16.0 * PR_W * PR_W) continue;
    float a = (A.w - 2.0) * 6.2831853;
    vec2 f = vec2(sin(a), cos(a)), rt = vec2(f.y, -f.x);
    vec2 q = vec2(dot(d, f), dot(d, rt)) / PR_W;
    float side = A.z < 0.0 ? -1.0 : 1.0, fade = abs(A.z);
    float s = printSdf(q, side);
    float press = (1.0 - smoothstep(-0.15, 0.15, s)) * fade * ink;
    vec2 L = vec2(dot(Lw, f), dot(Lw, rt)) * e;
    float sl = (printH(q + L, side, tread) - printH(q - L, side, tread)) / (2.0 * e);
    m.x = max(m.x, press);
    m.y += sl * 0.55 * lit.z * fade * ink * relief;
  }
  return vec2(clamp(m.x, 0.0, 1.0), clamp(m.y, -0.7, 0.7));
}
float trackCut(vec2 gp, float fp) {
  if (uNTrack < 1) return 0.0;
  // The rectangle reject. Thirty-nine segments a fragment is far more than the six the wet
  // reflections run, and almost none of the frame is near a track.
  if (gp.x < uTrackBox.x || gp.y < uTrackBox.y || gp.x > uTrackBox.z || gp.y > uTrackBox.w) return 0.0;
  float hw  = max(uTrackW, fp);
  float ink = min(1.0, uTrackW / max(fp, 1e-5));
  float best = 0.0;
  for (int i = 0; i < MAX_TRACK; i++) {
    if (i >= uNTrack) break;
    vec4 A = uTrack[i];
    if (A.w > 1.5) continue;              // a footprint: printMark presses it, nothing is cut
    if (A.w < 0.5 || i + 1 >= uNTrack) continue;              // last point of a run: it joins nothing
    vec4 B = uTrack[i + 1];
    vec2 ab = B.xy - A.xy;
    float l2 = dot(ab, ab);
    if (l2 < 1e-9) continue;              // the live head on the frame it is born
    float len = sqrt(l2);
    vec2 dir = ab / len;
    vec2 pa  = gp - A.xy;
    // ⚠ THE PERPENDICULAR TO THE INFINITE LINE, WITH 't' UNCLAMPED — WHICH IS THE WHOLE FIX.
    // This used to be the distance to the SEGMENT, clamped, and 'abs(d - uTrackHalf)' over that is
    // an ANNULUS around a capsule: two parallel rails, and a semicircular arc of radius uTrackHalf
    // wrapped round each end. Consecutive segments share a vertex, so the arc off the end of one
    // and the arc off the start of the next close into a full CIRCLE at every point in the path —
    // and on a dead straight drive those are a string of beads down the middle of the track,
    // tangent to both rails, 0.32 tiles across and one every TRACK_STEP for ever. Measuring the
    // perpendicular to the LINE and cutting the segment off square at its own ends draws the rails
    // and nothing else.
    float t = dot(pa, dir) / len;
    float s = abs(pa.x * dir.y - pa.y * dir.x);
    float cov = (1.0 - smoothstep(hw - fp, hw + fp, abs(s - uTrackHalf))) * ink;
    // ⚠ AND THE SQUARE END IS MITRED ONLY WHERE THE RUN CARRIES ON. A butt cap on every segment
    // leaves a wedge on the OUTSIDE of every bend, because the rail is offset uTrackHalf from a
    // centreline that just changed direction; the gap is uTrackHalf * tan(half the turn), so half
    // the wheel track covers a 53° kink and a rig takes a junction in about 25° a point. At a true
    // run end — the head under the wheels, the tail falling out of the buffer, either side of a
    // relay gap — there is nothing to mitre INTO, and the end stays square.
    float mit = min(uTrackHalf * 0.5, len * 0.5) / len;
    float pw  = i > 0 ? uTrack[max(i - 1, 0)].w : 0.0;
    float m0  = pw  > 0.5 && pw < 1.5 ? mit : 0.0;
    float m1  = B.w > 0.5 ? mit : 0.0;
    // ⚠ THE LONGITUDINAL FEATHER IS FOR A RUN END AND NOWHERE ELSE. A joint is already covered
    // twice over by the mitre, so a screen-width ramp there only dims the seam — and 'fp' is most
    // of a segment long at the far end of a street, which would put a grey dot at every point in
    // the path rather than at none.
    float aa  = min(0.40, max(fp, 1e-5) / len);
    float e0  = m0 > 0.0 ? 1e-4 : aa;
    float e1  = m1 > 0.0 ? 1e-4 : aa;
    float ends = smoothstep(-m0 - e0, -m0 + e0, t) * smoothstep(-m1 - e1, -m1 + e1, 1.0 - t);
    best = max(best, cov * ends * mix(A.z, B.z, clamp(t, 0.0, 1.0)));
  }
  return clamp(best, 0.0, 1.0);
}

// A term-by-term readout, because a floor that is 25% dark says nothing about WHICH factor did it.
// 0 = the picture; 1 = the raw LUT colour; 2 = tex as grey; 3 = the haze weight; 4 = shade as grey;
// 5 = a marker at each light's ground point, which is how the FRAME was settled — see the ⚠ in
// world.js. Reading the conversion off the code gets you a sub-tile error that looks like art.
uniform int uDebug;

// The cel look (RENDER_TUNE.glToon): the hillshade in flat steps, the walls' key's (gl/toon.js).
uniform float uToon;
uniform float uToonBands;
${TOON_GLSL}
// ── LINEAR LIGHT (RENDER_TUNE.glLinear 2, glass-materials.md stage 2 step 3) ─────────────────────
//
// uLinIn and lf (gl/colour.js). At level 2 this layer's output is already linear and glassOut leaves
// it alone. Everything from the LUT to the aerial wash is a chain of mixes toward a colour (the
// grass, mud, litter, snow and sheen tints, the haze, the grey after dark, the wash) and of factors
// on those mixes. A mix has no linear twin, so that chain runs on display values exactly as it does
// at level 1 and is decoded once where it ends. Decoding the LUT first would only put an encode in
// front of every mix: the same picture for more pow() calls.
// ⚠ THE SPECULAR ADDS STAY IN THE CHAIN. Foam, crests, glitter, the lit sea's lobe, the moon path and
// the whitecaps were tuned as display values added to a display sea. Added as linear light the
// same numbers come out darker over a dark sea (a 0.6 foam on a 0.2 sea is 0.62 against 0.80), which
// is a new look, so here they're paint and not light.
// What runs linear is light added to light: the city's lamps on wet tarmac and its neon on the
// water (uWetC and uNeonC, decoded before upload). After that the prop shadow goes through lf and
// the fog encodes, mixes and decodes. uHor, uFogCol, uRoadCol, uFarDirt and uFarRock only ever
// enter a mix, so they stay display values at every level.
${LIN_IN_GLSL}
out vec4 outColor;

// The LUT is read by TEXEL, never sampled: the bilinear this floor does is not the hardware's.
// Colour is blended through a SHARPENED fraction so a patch of terrain reads as a tile with a
// crisp edge, while water, grass, shade and paved blend smoothly so the shoreline and the
// materials feather across the same seam. Two different blends of the same four taps.
vec4 lut0At(int x, int y) {
  return texelFetch(uLut0, ivec2(clamp(x, 0, uMh - 1), clamp(y, 0, uMh - 1)), 0);
}
vec4 lut1At(int x, int y) {
  return texelFetch(uLut1, ivec2(clamp(x, 0, uMh - 1), clamp(y, 0, uMh - 1)), 0);
}
float pavedAt(float fx, float fy) {
  return lut1At(int(floor(fx)), int(floor(fy))).b;
}
${COAST_GLSL}vec4 lut3At(int x, int y) {
  return texelFetch(uLut3, ivec2(clamp(x, 0, uMh - 1), clamp(y, 0, uMh - 1)), 0);
}
// The yard weight in a footfall texel: g's low three bits, in sevenths.
float yardOf(vec4 u) {
  return mod(floor(u.g * 255.0 + 0.5), 16.0) / 7.0;
}
// A lattice cell that stays put when the window recentres: the tile part comes from the window
// centre (a whole tile) and only the fraction from wx, wy, so a fine hashed pattern doesn't jump.
// 'n' is cells a tile.
ivec2 worldCell(vec2 w, float n) {
  vec2 t = floor(w);
  return (ivec2(t) + ivec2(floor(uWc + 0.5))) * int(n) + ivec2(floor((w - t) * n));
}
// How much of a land texture term of frequency f (cycles per tile) this pixel can hold. The raster
// faded every term together on one distance ramp ('detail'), because its chunky texels aliased
// early; on the GPU a term only has to go once its own wavelength nears the pixel, so the fine
// grain goes first and the broad patches carry on to the horizon. glGrain blends from the old ramp
// to this one, so 0 is the floor as it was.
// 1 while a term's wavelength is well over a pixel, 0 once it nears one; q is the pixel times the frequency.
float bandK(float q) { return clamp((0.25 - q) / 0.15, 0.0, 1.0); }
float ldet(float f, float fp, float det) {
  return mix(det, bandK(fp * f), uGrain);
}
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a, pa = p - a;
  float t = clamp(dot(pa, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(pa - ab * t);
}
// A footpath from the tile's hub out through one edge. The last stretch meets the edge square and
// runs on a little past it, so the neighbour's half lines up and nothing is capped at the seam.
float pathArm(vec2 p, vec2 hub, vec2 e, vec2 nrm) {
  vec2 a = e - nrm * 0.14;
  return min(segDist(p, hub, a), segDist(p, a, e + nrm * 0.12));
}
float seamF(float u) {
  float t = clamp((u - 0.5 + uSeamEB) / (2.0 * uSeamEB), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

vec4 lut4At(int x, int y) {
  return texelFetch(uLut4, ivec2(clamp(x, 0, uMh - 1), clamp(y, 0, uMh - 1)), 0);
}

// The same smooth value noise the raster runs, on a hash a 32-bit float can hold — see the note at
// the top of this file for why it is not the raster's own hash.
float vn2h(int a, int b) {
  uint h = uint(a) * 374761393u + uint(b) * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h & 0xffffu) / 65535.0;
}
float vnoise2(float x, float y) {
  float xi = floor(x), yi = floor(y);
  float xf = x - xi, yf = y - yi;
  int ix = int(xi), iy = int(yi);
  float u = xf * xf * (3.0 - 2.0 * xf), v = yf * yf * (3.0 - 2.0 * yf);
  float a = vn2h(ix, iy), b = vn2h(ix + 1, iy), c = vn2h(ix, iy + 1), e = vn2h(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
}
// The surface grain below reads value noise from a texture (core/valuenoise.js, RENDER_TUNE.glNoiseTex); the relief,
// the far ground and the coast wobble above keep vnoise2, since the CPU raster has to agree with them.
${VNOISE_T_GLSL}

// ── WHERE TWO GROUNDS MEET ───────────────────────────────────────────────────────────────────
//
// How much of each of the four taps shows here, 00 10 01 11. 'w' is the bilinear weight of each, over the natural
// ones only. A ground's share of the corner (W) races its height, and the highest wins with a little give, so an
// edge breaks into clumps and leaves islands instead of running as a smooth curve.
// ⚠ W IS SUMMED OVER A GROUND'S OWN TILES. Raced one by one, three tiles of redrock lose the corner to a single
// tile of turf that no one of them outweighs, and every patch is a square again.
// ⚠ A TAP WITH NO WEIGHT MUST GET NO SHARE, whatever its height, or the ground jumps where the four taps change: the
// height is taken off as W goes to 0, and it never passes 0.42, so a tile always owns its own middle.
// 'th' is how high each tap's own texture stands here, about 0, so turf closes over the hollows between real stones.
${GROUND_SHARES_GLSL}

// ── A GROUND'S OWN TEXTURE ───────────────────────────────────────────────────────────────────
//
// One layer at two sizes, 2.8 m and 8 m to the repeat, turned against each other so neither one's repeat lines up.
// Gives (albedo multiplier - 1, the lean of the surface along world x and y, height about 0).
// ⚠ BOTH TURNS ARE WHOLE NUMBERS A TILE. The window recentres a tile at a time, so a whole number of repeats is what
// keeps the ground still under it; the lean is turned back by the same matrix, or the light comes off a stone's wrong side.
// ⚠ textureGrad, off derivatives main took at its top level: this is called inside branches.
// 'k' is how much of each size: the big one is a ghost of the small one up close, so it only comes in as that blurs out.
// ⚠ Keep it to two reads and no loop. A version that slid the layer about in patches, over all four taps, unrolled to
// twenty, and a cold compile of the floor through Direct3D went from 16 s to 23.
vec4 groundTap(float layer, vec2 p, vec2 dx, vec2 dy, vec2 k) {
  const mat2 A = mat2(6.0, -2.0, 2.0, 6.0), B = mat2(1.0, 2.0, -2.0, 1.0);
  vec4 a = textureGrad(uGTex, vec3(A * p, layer), A * dx, A * dy) * 2.0 - 1.0;
  vec4 b = (textureGrad(uGTex, vec3(B * p, layer), B * dx, B * dy) * 2.0 - 1.0);
  vec2 la = vec2(6.0 * a.g - 2.0 * a.b, 2.0 * a.g + 6.0 * a.b) / 6.3246, lb = vec2(b.g + 2.0 * b.b, b.b - 2.0 * b.g) / 2.2361;
  return vec4(a.r * k.x + b.r * k.y, la * k.x + lb * k.y, (a.a * k.x + b.a * k.y) * 0.5);
}
// What the high places of each ground do to its colour, by GROUND_LAYERS: grass tips yellower, stone tops paler.
const vec3 GTINT[6] = vec3[6](vec3(0.55, 0.30, -0.10), vec3(0.16, 0.14, 0.12), vec3(0.08, 0.05, 0.0), vec3(0.10, 0.12, 0.16), vec3(0.10, 0.08, 0.05), vec3(0.46, 0.41, 0.36));

// Bare earth, for where a slab has gone: the 'dirt' ground's own colour, and its texture as a natural tap's alpha says it.
const vec3 SOIL = vec3(${BIOME_GROUND.dirt.map((c) => (c / 255).toFixed(4)).join(', ')});
const float SOIL_A = ${((GROUND_BLEND_BYTES[groundBlendRow('dirt')][3] + 0.01) / 255).toFixed(5)};

// How the wind has left the ash (GROUND_LAYERS 5): under 0.5 it's scoured down to char and clinker, over it pale powder has
// drifted. Long the way the wind runs, off the world's own noise, so it never comes round as something in the layer would.
// Each size goes as its wavelength nears the pixel. 'fp' is this pixel's ground footprint.
float ashDrift(vec2 p, float fp) {
  vec2 q = vec2(p.x * 0.52 + p.y * 0.30, p.y * 1.56 - p.x * 0.90);
  float w = vnoiseT(q.x * 0.9 + 3.1, q.y * 0.45 - 7.7) - 0.5;
  q.y += w * 1.4;
  float a = vnoiseT(q.x, q.y) - 0.5, b = vnoiseT(q.x * 1.9 + 9.2, q.y * 3.1 - 1.6) - 0.5, c = vnoiseT(q.x * 3.7 - 5.0, q.y * 9.7 + 4.4) - 0.5, e = vnoiseT(q.x * 11.0 + 2.0, q.y * 27.0 - 3.3) - 0.5;
  return 0.5 + a * 0.55 + b * 0.50 * bandK(fp * 5.5) + c * 0.38 * bandK(fp * 17.0) + e * 0.20 * bandK(fp * 48.0);
}

// ── THE GROUND PAST THE MAP WINDOW ───────────────────────────────────────
//
// The long note lives in windshield.js beside 'farGround'. The short of it: 'lut0At' CLAMPS, and a
// clamp radiating outward is one ring of tiles smeared to infinity — the long converging streaks
// that run to the horizon over open country and never change however far you fly. Past the window
// the ground is synthesised from the absolute world coordinate instead.
//
// ⚠ AND THIS IS THE ONE PLACE THE SHADER DOES NOT GET ITS OWN GRAIN. The note at the top of this
// file says the raster's 'frac' hash cannot survive highp and that running a different one here is
// harmless — true of the cracked clay, and false of this. It is the same ground the CPU raster
// paints when glFloor is 0, and it is the same ground the LUT itself carries on the near side of
// the boundary: a relief that disagreed would hang a ring of mismatched hillshade round the
// aircraft at exactly the window edge. So the terrain hashes through THIS hash on both sides —
// windshield.js runs the identical integer mix, because 'Math.imul' is a 32-bit multiply and
// '>>> 0' is the unsigned read.

const float GE_WARP = 80.0, GE_WARP_F = 0.0055;
// fBm, mirroring windshield.js character for character — see the long note there. A relief the two
// floors disagree about draws a ring of mismatched hillshade at the map-window edge, so the octave
// count, the frequencies, the offsets and the gain are all copied rather than re-derived.
float fbm2(float x, float y, int oct, float pers) {
  float amp = 0.5, f = 1.0, sum = 0.0, norm = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    sum += (vnoise2(x * f, y * f) - 0.5) * amp;
    norm += amp; f *= 2.0; amp *= pers;
  }
  return sum / (norm * 2.0);
}
const float GE_F = 0.026, GE_PERS = 0.58, GE_GAIN = 7.55;
const int GE_OCT = 4;
float groundElev(float gx0, float gy0) {
  float wx = gx0 + (vnoise2(gx0 * GE_WARP_F - 3.1, gy0 * GE_WARP_F + 7.7) - 0.5) * GE_WARP;
  float wy = gy0 + (vnoise2(gx0 * GE_WARP_F + 17.3, gy0 * GE_WARP_F - 11.9) - 0.5) * GE_WARP;
  return fbm2(wx * GE_F + 11.3, wy * GE_F - 4.9, GE_OCT, GE_PERS) * GE_GAIN;
}
const float WILD_WARP = 42.0, WILD_PROV_F = 0.0065;
float wildsRelief(float x, float y) {
  float wx = x + (vnoise2(x * 0.021 + 13.7, y * 0.021 - 5.3) - 0.5) * WILD_WARP;
  float wy = y + (vnoise2(x * 0.021 - 8.1, y * 0.021 + 21.9) - 0.5) * WILD_WARP;
  float prov = vnoise2(x * WILD_PROV_F + 4.5, y * WILD_PROV_F + 9.25);
  float ridgeAmp = 0.35 + prov * 1.45;
  float terrAmp = 0.45 + (1.0 - prov) * 1.25;
  float ridge = 1.0 - abs(fbm2(wx * 0.026 + 5.7, wy * 0.026 - 2.4, 3, 0.55) * 2.0);
  // ⚠ floor(v + 0.5), NEVER round(v). JavaScript's Math.round breaks a .5 tie upward and GLSL's
  // round() is implementation-defined there (most drivers round half to even). A terrace is a
  // quantiser, so the tie lands on every escarpment edge in the field — precisely the lines the eye
  // is drawn to — and the two renderers would disagree by a whole step along all of them.
  float terrace = floor(fbm2(wx * 0.017 - 1.9, wy * 0.017 + 6.1, 3, 0.55) * 4.0 * 1.5 + 0.5) / 1.5;
  return terrace * 1.3 * terrAmp + ridge * ridge * 1.1 * ridgeAmp;
}
// The relief at a world point: (height in world z, wildness). Past the rect it clamps, as the JS
// planes do. RELIEF_SHADE is windshield.js's number and has to stay it (see reliefShade there).
const float RELIEF_SHADE = 4.0;
vec2 reliefAt(float awx, float awy) {
  if (uReliefOn < 0.5) return vec2(0.0);
  vec2 q = clamp((vec2(awx, awy) - uReliefRect.xy) / uReliefRect.zw, 0.0, 1.0);
  vec2 n = vec2(textureSize(uRelief, 0));
  return texture(uRelief, (q * (n - 1.0) + 0.5) / n).rg;
}
// The old badland terraces fade out across a region's rim band and the carved relief fades in, as
// 'reliefShade' does on the JS side; with no relief bound this is the old elevation exactly.
float aridElev(float x, float y) { vec2 r = reliefAt(x, y); return groundElev(x, y) + wildsRelief(x, y) * (1.0 - r.y) + r.x * RELIEF_SHADE; }
// The finite-difference hillshade 'reliefShade' runs, at arid = 1: the far field is dry land by
// construction, and whether it is SEA out there is the boundary tile’s answer rather than this
// function’s. See the windshield note on why that one bit stays with the clamp.
// ⚠ ONE CALL SITE, IN A LOOP THE COMPILER CAN'T UNROLL (its bound reads uLoopZero, a uniform never set, so 0).
// aridElev carries about fifteen inlined noise calls, and three call sites were a second of the floor's link on
// D3D (glass-modern.md item 11). The sums are the same, in the same order.
uniform int uLoopZero;
float farShade(float awx, float awy, vec2 lit) {
  float e0 = 0.0, ex = 0.0, ey = 0.0;
  for (int i = 0; i < 3 + uLoopZero; i++) {
    float h = aridElev(awx + (i == 1 ? 0.5 : 0.0), awy + (i == 2 ? 0.5 : 0.0));
    if (i == 0) e0 = h; else if (i == 1) ex = h; else ey = h;
  }
  float gx = ex - e0, gy = ey - e0;
  return clamp(1.0 + (-gx * lit.x - gy * lit.y) * 3.0, 0.66, 1.34);
}
// rgb + hillshade for one far tile.
// COAST_WOBBLE is windshield.js's own constant, and it has to be the same number: it is what
// 'fillOffMap' ragged-izes the off-map coast INSIDE the window with, and this file ragged-izes the
// continuation of that same coast outside it.
const float FAR_FADE = 26.0, DEEP_INTO = 0.786, COAST_WOBBLE = 6.0;
// How much sea the wildlands put at this world point, or -1 where they have no answer (not loaded,
// or off the baked rect). uWildRect spans first to last sample, so the uv is inset half a texel.
vec4 farWildAt(vec2 aw) {
  if (uWildOn < 0.5) return vec4(-1.0);
  vec2 q = (aw - uWildRect.xy) / uWildRect.zw;
  if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec4(-1.0);
  vec2 n = vec2(textureSize(uWild, 0));
  return texture(uWild, (q * (n - 1.0) + 0.5) / n);
}
// How much ash lies on the country here, for its cliffs and the far ground they stand on.
float ashLand(vec2 aw) {
  vec2 q = clamp((aw - uReliefRect.xy) / uReliefRect.zw, 0.0, 1.0), n = vec2(textureSize(uRelief, 0));
  return uReliefOn * smoothstep(0.12, 0.62, texture(uRelief, (q * (n - 1.0) + 0.5) / n).b);
}
vec4 farGround(float awx, float awy, vec2 lit) {
  float rr = clamp(DEEP_INTO * 0.7 + vnoise2(awx * 0.06, awy * 0.06) * 0.6 - 0.15, 0.0, 1.0);
  return vec4(mix(uFarDirt, uFarRock, rr), farShade(awx, awy, lit));
}
// How far outside the LUT a sampling position sits, in tiles; 0 anywhere inside it. Chebyshev, to
// match the clamp's own per-axis shape — the band then runs parallel to the window edge instead of
// bulging at the corners.
float outsideBy(float fx, float fy) {
  float m = float(uMh - 1);
  return max(max(-fx, fx - m), max(-fy, fy - m));
}

// ── THE HIGHWAY AT A RANGE THE MAP WINDOW CANNOT REACH ────────────────────────────────────────
//
// The corridor is real ground: a truck drives it, a walker stands on it, and it carries boards
// counting down the miles. Inside the window it arrives as ordinary cells and is drawn as tarmac
// with lane markings on it. Past the window it used to stop dead in mid-desert, because the window
// is where cells stop. The server sends the geometry instead (see registerFarRoads), and this is
// the rasteriser: distance from the ground point to the nearest segment, against a half-width.
//
// ⚠ IT TAKES OVER WHERE THE NEAR ROAD STOPS, AND THAT IS TWO PLACES. Near you the ground pass lays the
// road over this floor with its paint and its wear, but only inside the window and only as far ahead as
// that pass draws (uRoadNear). So the band is whole from the window's edge, and inside it from six
// tiles before the near road starts to fade, where it's still hidden under it. It used to come in with
// the far terrain, over the 26 tiles past the window, and nothing drew the road in between: from a
// high seat the highway faded out ahead of you and was gone underneath.
//
// ⚠ AND THE BAND IS WIDENED TO A PIXEL WITH THE SHORTFALL CARRIED IN THE BLEND. At 200 tiles a
// 4.3-tile road is a fraction of one pixel across, and a hard in/out test on a sub-pixel line does
// not draw a thin road — it draws a dotted one that crawls as you fly. Same rule gl/strokes.js
// states for a sub-pixel wire, and for the same reason: ink is conserved, so a road half a pixel
// wide is one pixel at half strength rather than a coin toss per pixel.
float roadCoverage(vec2 gp, float fp) {
  if (uNRoad <= 0 || uRoadW <= 0.0) return 0.0;
  float best = 1e9;
  for (int i = 0; i < MAX_ROAD; i++) {
    if (i >= uNRoad) break;
    vec4 sg = uRoadSeg[i];
    vec2 ab = sg.zw - sg.xy;
    float l2 = dot(ab, ab);
    float t = l2 < 1e-9 ? 0.0 : clamp(dot(gp - sg.xy, ab) / l2, 0.0, 1.0);
    best = min(best, length(gp - (sg.xy + t * ab)));
  }
  float hw = max(uRoadW, fp);
  return (1.0 - smoothstep(hw - fp, hw + fp, best)) * min(1.0, uRoadW / max(fp, 1e-5));
}

${HEIGHT_FOG_GLSL}
${SEA_GLSL}
${SEA_DETAIL_GLSL}
${SHORE_GLSL}
${SHORE_WASH_GLSL}
// The depth plane at a LUT point, the floor's own clamped bilinear read.
vec4 shoreAt(vec2 f) {
  vec2 fr = f - floor(f);
  ivec2 i = ivec2(floor(f)), m = ivec2(uMh - 1);
  return mix(mix(texelFetch(uShoreT, clamp(i, ivec2(0), m), 0), texelFetch(uShoreT, clamp(i + ivec2(1, 0), ivec2(0), m), 0), fr.x),
             mix(texelFetch(uShoreT, clamp(i + ivec2(0, 1), ivec2(0), m), 0), texelFetch(uShoreT, clamp(i + ivec2(1), ivec2(0), m), 0), fr.x), fr.y);
}
float coastPaveAt(vec2 p) { return shoreAt(p + uR).g; }
${COAST_LAND_GLSL}
void main() {
  // CSS pixel coordinates, which is the frame drawMode7Floor works in.
  // ⚠ LESS THE TAA JITTER, OR THE ROAD FLICKERS. The floor casts its own ray from the pixel and writes
  // its own depth; every other layer is jittered through projMatrix. Unjittered, the floor's depth
  // and the road quads' disagreed by half a pixel of depth slope, which at a low angle is more than
  // the ground pass's polygon offset, so the road lost the depth test on some frames and not others.
  vec2 fc = gl_FragCoord.xy - uJitPx;
  float sx = fc.x / uDpr;
  float sy = (uViewH - fc.y) / uDpr;

  // The inverse of the projection, exactly as the raster walks it: a screen row is a depth.
  float p = max(0.004, (sy - uHorizonY) / uDepth);
  float d = uEH / p;
  float l = ((sx - uCx) / uHalfW) * d * uLAT;
  // Under pitch a row is no longer a depth: cast the ray, undo the rotation, meet the ground.
  // uHorizonY is then the PRINCIPAL point. 'fz' is the rotated depth the projection divides by.
  float fz = d; bool skyRay = false;
  if (uPitch != 0.0) {
    float cp = cos(uPitch), sp = sin(uPitch);
    float ys = -(sy - uHorizonY) / uDepth;          // u'/f'
    float u = ys * cp - sp;                          // height per unit f'
    if (u >= -1e-4 && uGZOn < 0.5) discard;          // the ray never reaches the ground: sky (the march may still meet a hill)
    if (u >= -1e-4) { u = -1e-4; skyRay = true; }
    fz = uEH / -u;
    d = (cp + ys * sp) * fz;
    l = ((sx - uCx) / uHalfW) * fz * uLAT;
    p = max(0.004, uEH / max(d, 1e-4));             // the haze reads the LEVEL row this ground sits on
  }
  float wx = uA.x + d * uSinh + l * uCosh;
  float wy = uA.y - d * uCosh + l * uSinh;
  // ── THE GROUND HAS HEIGHT (RENDER_TUNE.groundZ, wildlands-relief.md phase 5) ─────────────────
  // The ray marches through the relief instead of meeting z = 0. Everything after keys on the hit
  // (wx, wy, d, l), so every material term is unchanged; 'hz' is the hit's height for the fog. A ray
  // that leaves the plane's answer alone (no hill in its way) keeps it exactly, and so does a ray
  // over a region, where the relief is 0. A ray above the horizon can still meet a hill, so the
  // sky discards below wait for the march's answer ('gzHit').
  float hz = 0.0;
  bool gzHit = false;
  if (uGZOn > 0.5 && uReliefOn > 0.5) {
    float cp = 1.0, sp = 0.0;
    if (uPitch != 0.0) { cp = cos(uPitch); sp = sin(uPitch); }
    float ys = -(sy - uHorizonY) / uDepth;
    float u = ys * cp - sp;                        // ray height per unit forward depth
    float dPer = cp + ys * sp;
    float lPer = ((sx - uCx) / uHalfW) * uLAT;
    vec2 stepW = vec2(dPer * uSinh + lPer * uCosh, -dPer * uCosh + lPer * uSinh);
    float fPlane = u < -1e-5 ? uEH / -u : 1e9;
    float f0 = max(0.03, uGZFlat / max(length(stepW), 1e-5)), f1 = min(fPlane, uGZFar);
    if (uEH > uGZMax) {
      if (u < -1e-5) f0 = max(f0, (uEH - uGZMax) / -u); else f1 = -1.0;
    } else if (u > 1e-5) f1 = min(f1, (uGZMax - uEH) / u);
    if (f1 > f0) {
      int nSteps = clamp(uGZN, 4, GZ_STEPS);
      // ⚠ A STRIDE AS LONG AS THE NEAREST CLIFF IS FAR, NEVER A FIXED RATIO. Forty strides a quarter
      // longer each time were 0.75 of a tile three tiles out, so a ray that only clipped a rim
      // stepped over it and drew the sky behind: a ribbon of rock hung in the air above the wall.
      // Beside a cliff the stride is a small share of the distance, and that share grows as the
      // steps are used up, so a ray along a rim still gets to the end of its range.
      // ⚠ AND A RIM CAN STAND BETWEEN TWO STRIDES THAT BOTH CLEARED IT. If the ray was under the higher
      // end's ground at the lower of its own two heights it may have clipped the edge, so the edge is
      // found by halving (mode 1). Without it a cliff's skyline was cut in stairs.
      // ⚠ ONE LOOP AND ONE READ OF THE HEIGHT, with a mode, not a halving loop inside the march: nested,
      // the D3D compiler unrolled the pair and never came back. 0 strides, 1 looks for an edge, 2 closes
      // in on the hit.
      float slen = max(length(stepW), 1e-5), gd = 0.0, ha = 0.0;
      float fa = f0, fb = f0, ea = f0, eb = f0, mid = 0.0;
      vec2 hn = vec2(0.0);
      int mode = 0, k = 0, n = 0;
      bool hit = false, rising = false;
      for (int i = 0; i < GZ_STEPS + 24; i++) {
        float fm = 0.5 * (ea + eb);
        if (mode == 0) {
          float dt = fa * slen;
          float fine = max(0.15, dt * mix(0.012, 10.0 / float(nSteps), float(n) / float(nSteps)));
          fm = min(fa + min(max(gd, fine), 0.3 + dt * 0.25) / slen, f1);
        }
        vec2 hd = groundHD(uA + stepW * fm + uWc);
        // Ground at 0 is the plane's own answer, which is already right.
        bool under = hd.x > 1e-4 && uEH + u * fm <= hd.x;
        bool on = false;
        if (mode == 0) {
          fb = fm; hn = hd; k = 0;
          if (under) { hit = true; mode = 2; ea = fa; eb = fm; }
          else if (abs(hd.x - ha) > 0.02 && max(ha, hd.x) - min(uEH + u * fa, uEH + u * fm) > 1e-3) {
            mode = 1; ea = fa; eb = fm; rising = hd.x > ha; mid = mix(min(ha, hd.x), max(ha, hd.x), 0.94);
          } else on = true;
        } else if (mode == 1) {
          if (under) { hit = true; mode = 2; eb = fm; k = 0; }
          else {
            if ((hd.x > mid) == rising) eb = fm; else ea = fm;
            k++;
            if (k >= 7) { mode = 0; on = true; }
          }
        } else {
          if (under) eb = fm; else ea = fm;
          k++;
          if (k >= 7) break;
        }
        if (on) {
          n++;
          if (fb >= f1 || n >= nSteps) break;
          fa = fb; ha = hn.x; gd = hn.y;
        }
      }
      if (hit) {
        fb = eb;
        // Only when the hill stands in front of the plane's own hit: a plane hit nearer than any
        // ground is the plane (ground at 0 there), and the march found it as the same point.
        fz = fb;
        d = dPer * fb;
        l = lPer * fb;
        wx = uA.x + d * uSinh + l * uCosh;
        wy = uA.y - d * uCosh + l * uSinh;
        hz = uEH + u * fb;
        p = max(0.004, uEH / max(d, 1e-4));
        gzHit = true;
      }
    }
  }
  vec2 aw = uHoleT * (vec2(wx, wy) + uWc);
  for (int i = 0; i < MAX_HOLE; i++) {
    if (i >= uHoleN) break;
    if (aw == clamp(aw, uHole[i].xy, uHole[i].zw)) discard;
  }

  // Everything above the horizon belongs to the sky pass; leave it alone rather than painting over
  // it, because this buffer is composited onto a frame that already has a sky in it.
  if (!gzHit && uPitch == 0.0 && sy <= uHorizonY) discard; if (skyRay && !gzHit) discard;

  // High-frequency detail aliases into a checkerboard once one pixel spans several world units.
  // Fading the AMPLITUDE with distance is the cheap mip-map the 2-D pass uses, and dropping it
  // would put the shimmer back.
  float detail = clamp(1.15 - d * 0.7, 0.15, 1.0);
  // Half this pixel's ground footprint, in tiles: a screen row is a depth, so the vertical span is
  // d*d / (EH * depth) and the lateral one is the ray spread. The paths, the litter and ldet read it.
  float fpx = 0.5 * max(d * d / max(uEH * uDepth, 1e-4), d * uLAT / max(uHalfW, 1.0));
  // Schlick, for the water: a steep view sees the body colour, a grazing one mirrors the sky.
  // ⚠ 'd' IS THE FORWARD DISTANCE AND NOT THE GROUND RANGE, which is a real error this term has
  // always carried: the range to the point is sqrt(d² + l²), and dropping 'l' overstates cosI at
  // the frame edges. It is invisible in a Schlick wash — the sheen is simply a touch weaker out at
  // the corners — and it is NOT invisible under a specular lobe, where it walks the highlight
  // toward the horizon as you look sideways. Fixed with the lit sea so the shipped picture is
  // bit-identical at uSeaLit 0, since 'fres' has exactly one consumer and it is the water.
  vec2 gdx = dFdx(vec2(wx, wy)), gdy = dFdy(vec2(wx, wy));   // for groundTap, taken here where every pixel still runs
  float gr2 = d * d + (uSeaLit > 0.001 ? l * l : 0.0);
  float cosI = uEH / sqrt(gr2 + uEH * uEH);
  float fres = 0.02 + 0.98 * pow(1.0 - cosI, 5.0);

  // Domain-warp the sampling position so a coast meanders off the tile grid — but never near
  // anything man-made, or a kerb wobbles. The phase reads ABSOLUTE world coords so the wave is
  // pinned to the world and does not snap a whole tile when the window recentres.
  //
  // ⚠ TWO OCTAVES, BECAUSE ONE OF THEM FOLDED THE DOMAIN. This was a single sine at amplitude
  // 0.9 tiles and frequency 1.9 rad/tile, and a domain warp stops being injective once
  // amplitude × frequency passes 1: the Jacobian determinant of that pair bottoms out at
  // -2.13, so the map turns the plane inside out over a lens at every antinode. What that
  // draws is not a meander — it is a row of CUSPS at the sine's own 3.3-tile period, which is
  // why every shoreline in the game was a sawtooth and why the river south of Coldwater came
  // out as a zigzag with the pond on the end of it rendered as a starburst. The warp was doing
  // the opposite of its job: it exists to take the 90° corners off a tile-quantised coast, and
  // it was replacing them with sharper ones at a higher frequency.
  //
  // The amplitude is what a coast wants and the FREQUENCY was what could not be paid for, so
  // the displacement is split: a slow octave carries most of it (0.55 rad/tile, an 11-tile
  // wavelength — a bay-sized meander) and a fast one keeps the fine raggedness at the original
  // frequency with a fifth of the throw. Min determinant 0.383, so it never folds at any
  // phase; rms displacement 0.73 tiles against 0.90, so the coast moves about as far as it did.
  //
  // ⚠ THE BEND IS STATED ONCE, in gl/coast-glsl.js, which the sea mesh, its foam and its curling lip
  // include too, so the land and the water have one coast. scripts/shapes/coastwarp.mjs checks it.
  // Dry land beside paving eases out of it instead (landPoint).
  vec2 wp = landPoint(vec2(wx, wy));
  float wpx = wp.x, wpy = wp.y;

  float fx = uR + wpx, fy = uR + wpy;
  // How far outside the window this sampling position sits — needed HERE, before the taps, because
  // the wobble below has to move the taps themselves.
  float fOut = uFarOn > 0.5 ? outsideBy(fx, fy) : 0.0;
  // ── THE COAST OUT THERE IS RAGGED, NOT RULED ────────────────────────────────────────────────
  //
  // Past the window every tap collapses onto the boundary tile the ray happens to leave through,
  // so the land/sea answer is a ring of 288 whole-tile decisions smeared radially — and where that
  // ring changes its mind, the coastline is a dead-straight ray out of the camera with one
  // triangular tooth per boundary tile along it. Softening the blend only blurs the teeth; the
  // ruled line survives it, because a ruled line is what a radial smear of a quantised ring IS.
  //
  // So wobble the SAMPLING POSITION rather than the result. It is the same two-octave noise, at the
  // same frequencies and the same COAST_WOBBLE amplitude, that 'fillOffMap' already uses to stop
  // its own off-map coast being a clean offset of the built one — so the coast past the window
  // meanders in exactly the way the coast inside it does, and for the same reason.
  //
  // ⚠ IT MOVES BOTH THE COLOUR AND THE WATERNESS, WHICH IS THE WHOLE POINT. A noise laid on waterW
  // alone ragged-izes where the far GROUND is suppressed while the sea/desert colour step stays
  // ruled underneath it, which looks like a wobbly mask over a straight edge — worse than either.
  // ⚠ AND THE AMPLITUDE RAMPS FROM ZERO AT THE WINDOW EDGE, so the near/far handoff is still
  // continuous by construction: at the edge this displaces nothing at all.
  if (fOut > 0.0) {
    float awx0 = wpx + uWc.x, awy0 = wpy + uWc.y;
    float amp = COAST_WOBBLE * clamp(fOut / FAR_FADE, 0.0, 1.0);
    fx += ((vnoise2(awx0 * 0.09, awy0 * 0.09) - 0.5)
         + (vnoise2(awx0 * 0.23, awy0 * 0.23) - 0.5) * 0.45) * amp;
    fy += ((vnoise2(awx0 * 0.09 + 31.7, awy0 * 0.09 - 12.3) - 0.5)
         + (vnoise2(awx0 * 0.23 - 7.1, awy0 * 0.23 + 19.4) - 0.5) * 0.45) * amp;
  }
  int ix = int(floor(fx)), iy = int(floor(fy));
  float fxr = fx - floor(fx), fyr = fy - floor(fy);

  vec4 s00 = lut0At(ix, iy),         s10 = lut0At(ix + 1, iy);
  vec4 s01 = lut0At(ix, iy + 1),     s11 = lut0At(ix + 1, iy + 1);
  vec4 m00 = lut1At(ix, iy),         m10 = lut1At(ix + 1, iy);
  vec4 m01 = lut1At(ix, iy + 1),     m11 = lut1At(ix + 1, iy + 1);

  float w00 = (1.0 - fxr) * (1.0 - fyr), w10 = fxr * (1.0 - fyr);
  float w01 = (1.0 - fxr) * fyr,         w11 = fxr * fyr;
  float cxr = seamF(fxr), cyr = seamF(fyr);
  float c00 = (1.0 - cxr) * (1.0 - cyr), c10 = cxr * (1.0 - cyr);
  float c01 = (1.0 - cxr) * cyr,         c11 = cxr * cyr;

  vec3 base = s00.rgb * c00 + s10.rgb * c10 + s01.rgb * c01 + s11.rgb * c11;
  float waterW = s00.a * w00 + s10.a * w10 + s01.a * w01 + s11.a * w11;
  float grassW = m00.r * w00 + m10.r * w10 + m01.r * w01 + m11.r * w11;
  float shadeW = (m00.g * w00 + m10.g * w10 + m01.g * w01 + m11.g * w11) * 2.0;
  float pavedW = m00.b * w00 + m10.b * w10 + m01.b * w01 + m11.b * w11;
  // ⚠ A SLAB HAS A HARD EDGE. A building's yard and the alley beside it are poured concrete, so where
  // any of the four taps is paved the colour, grass and paving switch at the tile seam over a few
  // percent of a tile instead of feathering across it; turf next to turf still blends. Past the
  // window edge the far fade below puts the smooth weights back.
  vec4 qc = vec4(c00, c10, c01, c11), qg = vec4(w00, w10, w01, w11);   // the shares colour and turf were laid with
  float slabK = step(0.5, max(max(m00.b, m10.b), max(m01.b, m11.b))) * (1.0 - (1.0 - uShoreKinds) * step(0.5, max(max(s00.a, s10.a), max(s01.a, s11.a))));
  vec4 g00 = vec4(0.0), g10 = vec4(0.0), g01 = vec4(0.0), g11 = vec4(0.0);
  if (uBlend > 0.5 || uGTexK > 0.001 || slabK > 0.0) { g00 = lut4At(ix, iy); g10 = lut4At(ix + 1, iy); g01 = lut4At(ix, iy + 1); g11 = lut4At(ix + 1, iy + 1); }
  float plateK = 0.0, plateD = 0.0; vec3 plateC = vec3(0.0);   // THE SLABS GIVE OUT, below: how much of one is here, the shadow at its foot, its colour
  if (slabK > 0.0) {
    float hx = smoothstep(0.47, 0.53, fxr), hy = smoothstep(0.47, 0.53, fyr);
    float h00 = (1.0 - hx) * (1.0 - hy), h10 = hx * (1.0 - hy), h01 = (1.0 - hx) * hy, h11 = hx * hy;
    base = s00.rgb * h00 + s10.rgb * h10 + s01.rgb * h01 + s11.rgb * h11;
    grassW = m00.r * h00 + m10.r * h10 + m01.r * h01 + m11.r * h11;
    pavedW = m00.b * h00 + m10.b * h10 + m01.b * h01 + m11.b * h11;
    shadeW = (m00.g * h00 + m10.g * h10 + m01.g * h01 + m11.g * h11) * 2.0;
    qc = qg = vec4(h00, h10, h01, h11);
    // And a quay is a slab with the sea against it: square, where a beach is a curve (glShoreKinds;
    // gl/water.js coverAt has the same rule). Its rim is wet.
    waterW = dot(qc, vec4(s00.a, s10.a, s01.a, s11.a));
    // ── THE SLABS GIVE OUT (RENDER_TUNE.slumGround) ──
    // Where Old Coldwater's mud comes up to the paving the slab has cracked into plates, and the nearer the mud the fewer
    // are left. A paved tap with 1 to 127 in its blend texel is broken that much (floorLutBytes). Each plate is kept or
    // gone as a whole, by its own middle, so an edge steps round slabs; the joints open and the corners crumble as they
    // thin out. Where one has gone the ground is earth and is blended as earth below, by turning its tap into one.
    vec4 pv = step(0.5, vec4(m00.b, m10.b, m01.b, m11.b)), al = vec4(g00.a, g10.a, g01.a, g11.a);
    vec4 brk = pv * (1.0 - step(0.5, al)) * min(al * 2.008, 1.0);
    if (max(max(brk.x, brk.y), max(brk.z, brk.w)) > 0.0 && fOut <= 0.0 && max(max(s00.a, s10.a), max(s01.a, s11.a)) < 0.5) {
      const float PN = 12.0;   // plates a tile, about 1.5 m each
      vec2 pw = vec2(wx, wy) + uWc, fr = vec2(fxr, fyr);
      vec2 sp = fr * PN + (vec2(vnoiseT(pw.x * 4.3 + 2.0, pw.y * 4.3), vnoiseT(pw.x * 4.3 - 6.0, pw.y * 4.3 + 7.0)) - 0.5) * 1.5;
      sp.x += 0.5 * mod(floor(sp.y), 2.0);
      vec2 pc = floor(sp), pf = sp - pc;
      ivec2 pid = (ivec2(ix, iy) + ivec2(floor(uWc - uR + 0.5))) * int(PN) + ivec2(pc);
      float ph = vn2h(pid.x * 3 + 5, pid.y * 7 - 3), ph2 = vn2h(pid.x - 41, pid.y + 97);
      vec2 mid = clamp((pc + 0.5) / PN, 0.0, 1.0);
      vec4 hold = pv * (1.0 - 0.26 * brk);
      float left = mix(mix(hold.x, hold.y, mid.x), mix(hold.z, hold.w, mid.x), mid.y);
      float rough = vnoiseT(pw.x * 19.0, pw.y * 19.0) - 0.5;
      float stay = left + (ph - 0.5) * 0.62 + (vnoiseT(pw.x * 1.1 + 3.0, pw.y * 1.1 - 8.0) - 0.5) * 0.30;
      vec2 pe = min(pf, 1.0 - pf);
      float px = fpx * PN, open = 0.035 + 0.17 * smoothstep(0.95, 0.52, stay), rim = min(pe.x, pe.y) + rough * 0.16 - max(0.0, 0.16 - pe.x - pe.y) * step(0.45, ph2);
      float here = smoothstep(0.50 - 0.02, 0.50 + 0.02, stay), solid = smoothstep(open - px * 0.7, open + max(0.02, px * 0.7), rim) * here;
      // From the air a plate is under a pixel, and the ground takes the share of it that's left.
      float avg = smoothstep(0.30, 0.86, mix(mix(hold.x, hold.y, fr.x), mix(hold.z, hold.w, fr.x), fr.y));
      plateK = mix(solid, avg * 0.8, clamp(px * 1.6 - 0.55, 0.0, 1.0));
      plateD = here * (1.0 - solid) * exp(-max(0.0, open - rim) * 26.0) * (1.0 - clamp(px * 1.6, 0.0, 1.0));
      vec4 pq = vec4(w00, w10, w01, w11) * pv + 1e-4 * pv;
      plateC = (s00.rgb * pq.x + s10.rgb * pq.y + s01.rgb * pq.z + s11.rgb * pq.w) / dot(pq, vec4(1.0));
      // Its own shade of grey, cracked across once or twice, and mud trodden over it, more on the ones nearest the edge.
      float hair = abs(vnoiseT(pw.x * 6.7 + ph * 9.0, pw.y * 6.7 - ph2 * 9.0) - 0.5);
      plateC *= (0.60 + 0.20 * ph2) * (1.0 - 0.40 * (1.0 - smoothstep(0.008, 0.02 + px * 0.1, hair)) * clamp(1.0 - px * 3.0, 0.0, 1.0));
      plateC *= 1.0 + rough * 0.22 * clamp(1.0 - fpx * 40.0, 0.0, 1.0) + 0.16 * smoothstep(open + 0.09, open + 0.02, rim) * here;
      float film = smoothstep(0.30, 0.72, vnoiseT(pw.x * 2.6 - 5.0, pw.y * 2.6 + 9.0) + 0.30 * (1.0 - stay) + rough * 0.25);
      plateC = mix(plateC, SOIL * (0.92 + 0.3 * ph), film * 0.62);
      // The rest is earth: broken taps become it, whole paving gives its share up, and the shares go smooth again.
      vec4 bt = step(0.001, brk);
      s00.rgb = mix(s00.rgb, SOIL, bt.x); s10.rgb = mix(s10.rgb, SOIL, bt.y); s01.rgb = mix(s01.rgb, SOIL, bt.z); s11.rgb = mix(s11.rgb, SOIL, bt.w);
      g00.a = mix(g00.a, SOIL_A, bt.x); g10.a = mix(g10.a, SOIL_A, bt.y); g01.a = mix(g01.a, SOIL_A, bt.z); g11.a = mix(g11.a, SOIL_A, bt.w);
      vec4 ew = vec4(w00, w10, w01, w11) * (1.0 - pv * (1.0 - bt)) + 1e-4 * bt;
      ew /= dot(ew, vec4(1.0));
      qc = qg = ew;
      base = s00.rgb * ew.x + s10.rgb * ew.y + s01.rgb * ew.z + s11.rgb * ew.w;
      grassW = m00.r * ew.x + m10.r * ew.y + m01.r * ew.z + m11.r * ew.w;
      shadeW = (m00.g * w00 + m10.g * w10 + m01.g * w01 + m11.g * w11) * 2.0;
      pavedW = 0.0;
    }
  }
  // The first water is so thin you see the ground through it, so the strip under the sea mesh's faded
  // edge is this shore's own ground, not the open sea's blue: sand off a beach, mud off a marsh. A quay
  // drops straight in, so paving keeps the blue.
  if (uShoreWet > 0.0 && waterW > 0.2 && waterW < 0.85) {
    vec4 dry = qc * (1.0 - vec4(s00.a, s10.a, s01.a, s11.a)) + 0.02 * (1.0 - step(0.5, vec4(s00.a, s10.a, s01.a, s11.a)));
    float dk = dot(dry, vec4(1.0));
    if (dk > 0.001) base = mix(base, (s00.rgb * dry.x + s10.rgb * dry.y + s01.rgb * dry.z + s11.rgb * dry.w) / dk * 0.72,
                               uShoreWet * smoothstep(0.35, 0.5, waterW) * (1.0 - smoothstep(0.6, 0.85, waterW)) * clamp(1.0 - 3.0 * pavedW, 0.0, 1.0));
  }
  // ── WHAT THE SHORE IS MADE OF (glShoreKinds; gl/shore-glsl.js) ──
  // Turf and soil don't run to the water's edge: the sea takes them back to a strip of sand and shingle
  // on earth, or black mud on a marsh, and leaves rock dark and weedy as high as it wets it.
  // shoreN is 1 on a natural shore and 0 by a quay; shoreX is the tiles up from the waterline.
  float shoreN = 0.0, shoreK = 0.45, shoreX = 0.5 - waterW;
  if ((uShoreKinds > 0.0 || uShoreWash > 0.0) && waterW > 0.002 && waterW < 0.9 && fOut <= 0.0) {
    vec4 q = shoreAt(vec2(fx, fy));
    shoreK = q.a; shoreN = 1.0 - smoothstep(0.84, 0.99, q.g);
    if (uShoreKinds > 0.0 && shoreN > 0.0) {
      vec2 aw = vec2(wx, wy) + uWc;
      float n1 = vnoiseT(aw.x * 2.1 + 4.0, aw.y * 2.1) - 0.5, n2 = vnoiseT(aw.x * 11.0, aw.y * 11.0 + 3.0) - 0.5;
      float rock = smoothstep(0.6, 0.9, shoreK), mud = 1.0 - smoothstep(0.08, 0.35, shoreK);
      float wide = 0.23 + 0.26 * n1 + 0.10 * n2;
      float st = shoreN * uShoreKinds * (1.0 - smoothstep(wide - 0.05, wide + 0.02, shoreX)) * (1.0 - smoothstep(0.2, 0.38, -shoreX));
      // Stones a fist across and coarser cobbles, near enough to see them; a flat tone past that.
      float peb = (vnoiseT(aw.x * 62.0, aw.y * 62.0) - 0.5) * clamp(1.0 - fpx * 62.0, 0.0, 1.0) + (vnoiseT(aw.x * 27.0 + 9.0, aw.y * 27.0) - 0.5) * clamp(1.0 - fpx * 27.0, 0.0, 1.0);
      float shingle = smoothstep(0.42, 0.62, vnoiseT(aw.x * 1.3 + 9.0, aw.y * 1.3) + 0.5 * n2);
      vec3 bank = mix(vec3(0.52, 0.44, 0.31), vec3(0.42, 0.39, 0.35), shingle) * (1.0 + peb * mix(0.18, 0.75, shingle));
      bank = mix(bank, vec3(0.20, 0.165, 0.105) * (1.0 + 0.5 * n2 + 0.2 * peb), mud);
      // A beach is already sand and keeps its own colour; it only takes the stones.
      float cover = (1.0 - rock) * mix(0.30 + 0.35 * shingle, 1.0, max(mud, clamp(grassW * 2.0, 0.0, 1.0)));
      base = mix(base, bank * (shoreX < 0.0 ? 0.72 : 1.0), st * cover);
      grassW *= 1.0 - st * cover;
      float wetRock = rock * shoreN * uShoreKinds * (1.0 - smoothstep(0.10, 0.22 + 0.12 * n1, shoreX));
      base *= 1.0 - wetRock * vec3(0.52, 0.40, 0.50);
    }
  } else if (uShoreKinds > 0.0 && slabK > 0.0 && waterW > 0.0) base *= 1.0 - 0.45 * smoothstep(0.0, 0.5, waterW);

  // Natural ground against natural ground (groundShares). Only the share the natural taps already hold is
  // dealt again among them, so the waterline and a slab's edge stay exactly where they were.
  // gt is the ground's own texture here (groundTap), gtc what it does to the colour, and gtK how much of the fine noise
  // further down it stands in for. fpx fades it out from the air, and the noise comes back (all but the hair cracks, gtC).
  vec4 gt = vec4(0.0); vec3 gtc = vec3(0.0); float gtK = 0.0, gtC = 0.0;
  if (uBlend > 0.5 || uGTexK > 0.001) {
    vec4 nat = step(0.5, vec4(g00.a, g10.a, g01.a, g11.a));
    vec4 wn = vec4(w00, w10, w01, w11) * nat;
    float wN = dot(wn, vec4(1.0));
    if (wN > 1e-4) {
      wn /= wN;
      float natK = dot(qc, nat), gfade = uGTexK > 0.001 ? clamp((0.013 - fpx) / 0.009, 0.0, 1.0) : 0.0;
      vec4 lay = floor(vec4(g00.a, g10.a, g01.a, g11.a) * 255.0 + 0.5) - 128.0, th = vec4(0.0);
      // The two textures that matter here: the heaviest tap's, and the heaviest of whatever isn't that. Three meet only at
      // a corner, where the lightest borrows the second's. m1 is which taps wear the first.
      vec4 t1 = vec4(0.0), t2 = vec4(0.0), m1 = vec4(1.0);
      vec4 isAsh = vec4(equal(lay, vec4(5.0)));
      float drift = uGTexK > 0.001 && dot(wn, isAsh) > 0.0 ? ashDrift(vec2(wx + uWc.x, wy + uWc.y), fpx) : 0.5;
      float l1 = 0.0, l2 = 0.0;
      if (gfade > 0.0) {
        float top = max(max(wn.x, wn.y), max(wn.z, wn.w));
        l1 = wn.x == top ? lay.x : wn.y == top ? lay.y : wn.z == top ? lay.z : lay.w;
        m1 = vec4(equal(lay, vec4(l1)));
        vec4 w2 = wn * (1.0 - m1);
        float top2 = max(max(w2.x, w2.y), max(w2.z, w2.w));
        // Stronger here and fainter there, and each size gone before its own repeat is small enough to read as a weave.
        // The patches are a layer's own ash drifts and worn places, which it can't carry itself (families.js GROUND).
        float vary = smoothstep(0.30, 0.66, vnoiseT((wx + uWc.x) * 2.9 + 2.7, (wy + uWc.y) * 2.9 - 8.1) * 0.65 + vnoiseT((wx + uWc.x) * 9.1 - 4.4, (wy + uWc.y) * 9.1 + 1.2) * 0.35);
        float far = smoothstep(0.0010, 0.0036, fpx);
        vec2 near = vec2(mix(0.42, 1.12, vary) * (1.0 - far), mix(0.12, 0.30 + 0.45 * vary, far));
        // Ash wears its clinker where it's scoured, and lies nearly smooth where it has drifted.
        vec2 ashNear = near * mix(1.25, 0.45, smoothstep(0.42, 0.62, drift));
        t1 = groundTap(l1, vec2(wx, wy), gdx, gdy, l1 == 5.0 ? ashNear : near);
        if (top2 > 1e-4) {
          l2 = w2.x == top2 ? lay.x : w2.y == top2 ? lay.y : w2.z == top2 ? lay.z : lay.w;
          t2 = groundTap(l2, vec2(wx, wy), gdx, gdy, l2 == 5.0 ? ashNear : near);
          th = m1 * t1.w + (1.0 - m1) * t2.w;
        }
      }
      vec4 sh = wn;
      if (uBlend > 0.5) {
        sh = groundShares(wn, vec4(g00.r, g10.r, g01.r, g11.r) * 255.0, vec4(g00.g, g10.g, g01.g, g11.g),
                          vec4(g00.b, g10.b, g01.b, g11.b), th * 0.8, vec2(wx + uWc.x, wy + uWc.y), fpx);
        vec4 dc = sh * natK - qc * nat, dg = sh * dot(qg, nat) - qg * nat;
        base += s00.rgb * dc.x + s10.rgb * dc.y + s01.rgb * dc.z + s11.rgb * dc.w;
        grassW = clamp(grassW + dot(vec4(m00.r, m10.r, m01.r, m11.r), dg), 0.0, 1.0);
      }
      gtC = natK * min(uGTexK, 1.0);
      if (gfade > 0.0) {
        gtK = gtC * gfade * (1.0 - clamp(waterW * 4.0, 0.0, 1.0));
        float k1 = dot(sh, m1), k2 = 1.0 - k1;
        gt = t1 * k1 + t2 * k2;
        gtc = GTINT[int(clamp(l1, 0.0, 5.0))] * (t1.w * k1) + GTINT[int(clamp(l2, 0.0, 5.0))] * (t2.w * k2);
        float stand = uStand * grassW * (1.0 - smoothstep(0.35, 1.1, d)), tk = natK * gfade * uGTexK * (1.0 - 0.7 * stand);
        gt *= tk; gtc *= tk; base *= 1.0 - 0.10 * stand;
      }
      // Its drifts and its char, near and far. The clinker's own height frays the powder's edge, which has a lit lip and a
      // dark foot, so a drift lies on the ground instead of being painted on it; the scorched ground between runs brown.
      float ashK = dot(sh, isAsh) * natK * min(uGTexK, 1.0);
      if (ashK > 0.002) {
        float e = drift - gt.w * 0.22, soft = 0.09 + clamp(fpx * 3.0, 0.0, 0.12);
        float pale = smoothstep(0.52 - soft, 0.52 + soft, e), burnt = 1.0 - smoothstep(0.20, 0.46, e);
        vec3 ash = mix(vec3(0.92, 0.88, 0.85), vec3(1.20, 1.19, 1.17), pale);
        ash = mix(ash, vec3(0.62, 0.58, 0.57), burnt);
        ash = mix(ash, vec3(1.00, 0.84, 0.73), 0.45 * smoothstep(0.26, 0.38, e) * (1.0 - smoothstep(0.40, 0.52, e)));
        ash *= 1.0 + gfade * (0.07 * smoothstep(0.52, 0.57, e) * (1.0 - smoothstep(0.58, 0.68, e)) - 0.10 * smoothstep(0.41, 0.48, e) * (1.0 - smoothstep(0.48, 0.54, e)));
        base *= mix(vec3(1.0), ash, ashK);
      }
    }
  }
  // The plates that are left (THE SLABS GIVE OUT, above) lie over whatever the earth came to. Their mud is laid on further
  // down, thinner than it lies between them (mudW).
  if (plateK > 0.0 || plateD > 0.0) {
    base = mix(base, plateC, plateK) * (1.0 - 0.45 * plateD);
    gt *= 1.0 - plateK; gtc *= 1.0 - plateK; gtK *= 1.0 - plateK;
    grassW *= 1.0 - plateK; pavedW = plateK;
  }
  // Footfall takes the smooth blend, like the materials: wear, litter and the green vote.
  // yardW is worked dirt (a works yard), packed in g's low three bits under the path bits; see
  // floorLutBytes in windshield.js. It feeds only the uGrain terms, so 0 there skips the reads.
  float wearW = 0.0, litW = 0.0, greenW = 0.5, yardW = 0.0;
  if (uWear > 0.001 || uGrain > 0.001) {
    vec4 u00 = lut3At(ix, iy),     u10 = lut3At(ix + 1, iy);
    vec4 u01 = lut3At(ix, iy + 1), u11 = lut3At(ix + 1, iy + 1);
    if (uWear > 0.001) {
      wearW = (u00.r * w00 + u10.r * w10 + u01.r * w01 + u11.r * w11) * uWear;
      litW = (u00.b * w00 + u10.b * w10 + u01.b * w01 + u11.b * w11) * uWear;
      greenW = u00.a * w00 + u10.a * w10 + u01.a * w01 + u11.a * w11;
    }
    yardW = (yardOf(u00) * w00 + yardOf(u10) * w10 + yardOf(u01) * w01 + yardOf(u11) * w11) * step(0.001, uGrain);
  }

  // Past the window edge all four taps above are the same clamped boundary tile. Replace what the
  // ground LOOKS like with the synthesis, keeping the waterness the clamp gave us — see farGround.
  // Grass and tarmac fade out with it: a park or an apron at the window edge used to smear its own
  // colour to the horizon, and out here the ground is wildlands. (The one man-made thing that does
  // run on is the highway, and it is put back below.)
  //
  // 'lit' is the raster's own litX/litY, spelled out rather than sent: a fixed north-west key after
  // dark, the sun by day.
  vec2 lit = uSunElev > 0.05 ? uSunDir : vec2(-0.62, -0.62);
  float dbgRoad = 0.0;
  // How much of this texel is far SEA — hoisted because the aerial perspective at the bottom of the
  // shader needs it. See the note there.
  float farSea = 0.0;
  if (fOut > 0.0) {
    float k = clamp(fOut / FAR_FADE, 0.0, 1.0);
    // ⚠ THE SYNTHESIS IS DRY LAND, SO IT MAY ONLY REPLACE DRY LAND. 'farGround' is dirt-to-rust
    // wildlands with a carved hillshade on it, and it was being laid over EVERY far texel — the
    // waterness the clamp hands out was kept, so the sea's waves, glint, foam and moon path all
    // still ran, on top of a base colour that was now desert. The bay therefore turned to rust
    // about 26 tiles past the window and stayed rust to the horizon: from over the water, open
    // sea that becomes open desert while you are flying across it.
    //
    // 'farShade' already says in its own comment that "whether it is SEA out there is the boundary
    // tile's answer rather than this function's" — this is that sentence applied to the two terms
    // that were not honouring it.
    //
    // ⚠ AND THE COAST IT UNCOVERS HAS TO BE SOFTENED TO ONE BOUNDARY TILE, OR IT IS A SAWTOOTH.
    // Out here the land/sea answer is only known PER BOUNDARY TILE and is then smeared radially, so
    // its angular resolution is frozen at one tile seen from 36 out while a far pixel's keeps
    // shrinking: the edge between them ends up arbitrarily sharp relative to everything around it,
    // and it draws as a ruled line with a regular row of triangular teeth running to the horizon —
    // one tooth per boundary tile. Both terms below are that softening, and the widest honest one
    // is exactly one tile, which is all the classification actually resolves:
    //
    //   · 'seamF' sharpens the colour blend to a narrow band at the tile seam, which is right
    //     inside the window (a tile of terrain should read as a crisp tile) and is what makes the
    //     teeth hard out here. Past the edge the plain bilinear weights are faded back in, so the
    //     colour ramps across the whole tile instead of snapping inside it.
    //   · 'wet' ramps over the FULL 0..1 of waterness for the same reason. Matching 'dryW' below
    //     (which saturates at 0.25) would be four times sharper than the data underneath it.
    //
    // The coastline is still the window edge's answer extended radially — that is what the note
    // above 'farGround' means by the land/sea decision being the window's — but it now meanders,
    // because the wobble 'fillOffMap' ragged-izes its own coast with is carried along with it.
    //
    // ⚠ THE RASTER SPELLS THAT WOBBLE 'hnoise2' AND NOT 'vnoise2', WHICH IS NOT A TYPO AT EITHER
    // END. This shader's 'vnoise2' hashes through 'vn2h', the integer mix; windshield.js has TWO
    // lattice noises and its 'vnoise2' is the SINE one, so the matching name is the wrong function
    // and 'hnoise2' is the right one. Write it the obvious way and the two floors draw two
    // different coastlines — the one thing they may not do — while the raster also pays four
    // 'Math.sin' per call for it.
    vec3 baseSmooth = s00.rgb * w00 + s10.rgb * w10 + s01.rgb * w01 + s11.rgb * w11;
    base = mix(base, baseSmooth, k);
    vec4 fw = farWildAt(vec2(wpx, wpy) + uWc);
    if (fw.a >= 0.0) waterW = mix(waterW, fw.a, k);   // the wildlands know where the coast is; the clamp only guessed
    float wet = smoothstep(0.0, 1.0, waterW);
    float kl = k * (1.0 - wet);
    farSea = k * wet;
    vec4 far = farGround(wpx + uWc.x, wpy + uWc.y, lit);
    // Ash country is grey as far as you can see it, not the far field's dirt and red rock.
    if (fw.a >= 0.0) far.rgb = mix(far.rgb, fw.rgb, ashLand(vec2(wpx, wpy) + uWc));
    base = mix(base, far.rgb, kl);
    shadeW = mix(shadeW, far.a, kl);
    grassW *= 1.0 - k;
    pavedW *= 1.0 - k;
    wearW *= 1.0 - k;
    litW *= 1.0 - k;
    yardW *= 1.0 - k;
  }
  float roadK = uNRoad > 0 ? max(clamp(fOut, 0.0, 1.0), uRoadNear > 0.0 ? clamp((d - uRoadNear + 12.0) / 6.0, 0.0, 1.0) : 0.0) : 0.0;
  if (roadK > 0.0) {
    // Half the ground footprint of this pixel, in tiles. A screen row IS a depth here, so the
    // vertical span is d*d / (EH * depth) and the lateral one is the ray spread; the road takes
    // whichever is coarser, because that is the axis it can dissolve along.
    float fp = 0.5 * max(d * d / max(uEH * uDepth, 1e-4), d * uLAT / max(uHalfW, 1.0));
    float rc = roadCoverage(vec2(wx, wy), fp) * roadK;
    dbgRoad = rc;
    if (rc > 0.001) {
      base = mix(base, uRoadCol, rc);
      // A graded road is cut flat through whatever it crosses, so it does not take the hillside
      // shading of the ground either side of it.
      shadeW = mix(shadeW, 1.0, rc);
      // ⚠ AND IT IS PAVED, WHICH IS THE ONLY THING THAT STOPS THE DESERT EATING IT AGAIN. Every
      // arid term below reads dryW, and dryW is 1 wherever there is no water, no grass and no
      // tarmac — so without this the far road gets wind-blown sand laid across it AND the
      // aerial-perspective wash that fades an open plain into the horizon, both of which pull it
      // straight back to the colour of the ground it is meant to stand out from. Measured, that
      // was the difference between a road you can see and a 6/255 tint you cannot: it is the same
      // mistake, in the same term, that the long note in windshield.js records the near road
      // having shipped with for months.
      pavedW = mix(pavedW, 1.0, rc);
    }
  }
  // Bare dry land: 1 over open desert, 0 over water, turf or tarmac. Asphalt has no water and no
  // grass, so without the paved term every road in the game reads as the driest ground there is
  // and gets sand blown across it — the long note on this is in windshield.js.
  float dryW = clamp(1.0 - waterW * 4.0, 0.0, 1.0) * (1.0 - grassW) * (1.0 - pavedW);

  // Base material: a whisper of concrete variation plus a within-tile diagonal gradient. Kept low
  // on purpose — stronger and flat asphalt pulses like a chessboard as you fly over it.
  float wxf = wx * uFreq, wyf = wy * uFreq;
  // ⚠ INTEGER XOR, NOT A FLOAT APPROXIMATION OF IT. The raster hashes these with (a ^ b) & 3
  // on 32-bit ints; mod() and abs() do not reproduce that for negative coordinates, and half the
  // world has negative coordinates. GLSL ES 3.00 has the same operators on the same width, so the
  // shader can run the identical expression rather than something that looks similar.
  // ⚠ NEVER A CHECKERBOARD. This was a (tx + ty) & 1 chessboard plus hashed square cells, and
  // low over bare ground every cell was a screen-sized square. Smooth value noise only: broad
  // patches, a mid mottle and a fine grit, none of them on the tile grid.
  float bP = vnoiseT(wxf * 1.3 + 11.0, wyf * 1.3 - 7.0) - 0.5;
  float bM = vnoiseT(wxf * 4.1 - 2.0, wyf * 4.1 + 9.0) - 0.5;
  float bG = vnoiseT(wx * 9.7 + 3.0, wy * 9.7 - 5.0) - 0.5;
  float tex = 1.0 + bP * 0.09 * ldet(1.3 * uFreq, fpx, detail) + bM * 0.05 * ldet(4.1 * uFreq, fpx, detail)
                  + bG * 0.035 * ldet(9.7, fpx, detail);

  // The world position for every term below that is newer than the raster. wx/wy are relative to
  // the window, which recentres a whole tile at a time, and a pattern hashed off them jumps with it.
  float gwx = wx + uWc.x, gwy = wy + uWc.y;
  float landK = 1.0 - clamp(waterW * 4.0, 0.0, 1.0);
  // Field-sized drift in light and dark, so a district of one biome isn't one flat plate from the
  // air. Low frequency, so it needs no distance fade.
  float macro = 1.0;
  if (uGrain > 0.001) {
    float mA = vnoiseT(gwx * 0.071 + 3.3, gwy * 0.071 - 1.9) - 0.5;
    float mB = vnoiseT(gwx * 0.23 - 7.0, gwy * 0.23 + 4.4) - 0.5;
    macro = 1.0 + (mA * 0.30 + mB * 0.15) * uGrain * landK * (1.0 - pavedW);
    tex *= macro;
  }

  if (grassW > 0.002) {
    // Clumps at two scales: turf patches a couple of tiles across, tufts inside them.
    float gC = vnoiseT(wx * 1.7 + 3.0, wy * 1.7 + 1.0) - 0.5;
    float gT = vnoiseT(wx * 5.3, wy * 5.3) - 0.5;
    float g = gC * (0.16 + 0.08 * uGrain) * ldet(1.7, fpx, detail) + gT * (0.12 + 0.05 * uGrain) * ldet(5.3, fpx, detail) * (1.0 - 0.6 * gtK);
    tex = tex * (1.0 - grassW) + (1.0 + g) * grassW;
    if (uGrain > 0.001) {
      // Colour as well as light: straw where it has dried out, a darker blue-green where it grows
      // thick, a mottle between the two, and a fine warm/cool speckle through the tufts.
      float dryP = smoothstep(0.42, 0.72, vnoiseT(gwx * 0.37 + 1.1, gwy * 0.37 + 8.3));
      float lushP = smoothstep(0.45, 0.75, vnoiseT(gwx * 0.83 - 3.7, gwy * 0.83 + 2.1));
      float gk = grassW * uGrain;
      vec3 g0 = base;
      base = mix(base, g0 * vec3(1.36, 1.14, 0.66), dryP * 0.70 * gk);
      base = mix(base, g0 * vec3(0.70, 0.86, 0.80), lushP * 0.60 * gk);
      float mo = vnoiseT(gwx * 2.3 - 9.0, gwy * 2.3 + 1.5) - 0.5;
      float tf = vnoiseT(gwx * 6.1 + 2.0, gwy * 6.1 - 6.0) - 0.5;
      base *= 1.0 + vec3(0.16, 0.06, -0.08) * (mo * ldet(2.3, fpx, 1.0) + tf * ldet(6.1, fpx, 1.0)) * gk;
    }
  }

  // The cel look: the hillshade in flat steps either side of level ground, which is the middle of its
  // step, so a flat plain never sits on an edge. Three bands are lit, level and shaded slopes.
  // ⚠ Behind the uniform branch, for toonBands' derivative (toon.js).
  if (uToon > 0.0) {
    float k = max(1.0, floor(uToonBands * 0.5));
    shadeW = mix(shadeW, 1.0 + 0.34 * toonBands(clamp((shadeW - 1.0) / 0.34, -1.0, 1.0), k), uToon);
  }
  // Relief hillshade on land only — water is flat and carries its own wave shading below.
  tex *= shadeW * (1.0 - waterW) + waterW;

  // Arid ground: wind-blown sand ripple over broad cracked-clay patches, so the dry wildlands read
  // as textured desert rather than a flat tinted plate. Near and mid field only, like the water
  // mottle, so the far plain stays flat instead of aliasing into a checker.
  if (dryW > 0.02 && (detail > 0.3 || uGrain > 0.001)) {
    float rip = sin(wx * 2.4 + wy * 0.8) + 0.6 * sin(wx * 0.9 - wy * 1.7);
    float clay = vnoiseT(wx * 0.85 + 5.0, wy * 0.85 - 3.0) - 0.5;
    float crust = vnoiseT(wx * 3.3 - 8.0, wy * 3.3 + 2.0) - 0.5;
    tex *= 1.0 + (rip * 0.025 * ldet(0.45, fpx, detail) + clay * 0.11 * ldet(0.85, fpx, detail)
                + crust * 0.07 * ldet(3.3, fpx, detail)) * dryW;
  }
  if (dryW > 0.02 && uGrain > 0.001) {
    // Dry ground varies in colour too: darker damp earth and wind-bleached dust, in patches.
    float dk = smoothstep(0.42, 0.75, vnoiseT(gwx * 0.55 + 4.0, gwy * 0.55 - 9.0));
    float pale = smoothstep(0.48, 0.80, vnoiseT(gwx * 0.31 - 2.5, gwy * 0.31 + 6.5));
    float ak = dryW * uGrain;
    base = mix(base, base * vec3(0.78, 0.74, 0.71), dk * 0.60 * ak);
    base = mix(base, min(base * 1.14 + 0.03, vec3(1.0)), pale * 0.45 * ak);
  }

  // ── BARE EARTH, UP CLOSE ─────────────────────────────────────────────────────────────────────
  //
  // The two blocks above hold from the air and go flat on foot: their finest term is three to a
  // tile, a stride or two across. This adds tone at a few tiles, a stride and a hand, and the hair
  // cracks of ground that has dried hard, each fading at its own wavelength (ldet), so the desert
  // and a works yard alike have something to look at underfoot. Then worked dirt (yardW) gets what
  // a works does to it: soot, rust bloom, ash, oil, clinker and truck tracks. glGrain only.
  if (dryW > 0.02 && uGrain > 0.001) {
    float ak = dryW * uGrain;
    float t1 = vnoiseT(gwx * 0.13 + 7.7, gwy * 0.13 - 3.1) - 0.5;   // a few tiles: warmer and greyer ground
    float t2 = vnoiseT(gwx * 1.9 - 4.4, gwy * 1.9 + 6.6) - 0.5;     // a stride across
    float t3 = vnoiseT(wx * 7.3 + 2.2, wy * 7.3 - 9.1) - 0.5;       // a hand across
    base *= 1.0 + vec3(0.10, 0.04, -0.03) * t1 * ak;
    float t4 = vnoiseT(wx * 23.0 - 5.5, wy * 23.0 + 1.3) - 0.5;      // a palm across: the grain itself
    tex *= 1.0 + (t2 * 0.16 * ldet(1.9, fpx, detail) + (t3 * 0.12 * ldet(7.3, fpx, detail) + t4 * 0.09 * ldet(23.0, fpx, 0.0)) * (1.0 - gtK)) * ak;
    // Hair cracks: the 0.5 contour of a warped noise, which closes into cells the way drying ground
    // splits. Only on hard patches, never through mud (the trodden block below paints over them).
    // The line is held to its own width and faded as the pixel outgrows it, not widened.
    vec2 cq = vec2(gwx, gwy) * 2.6 + (vec2(vnoiseT(gwx * 0.9 + 3.0, gwy * 0.9 - 1.0), vnoiseT(gwx * 0.9 - 5.0, gwy * 0.9 + 4.0)) - 0.5) * 0.9;
    float hard = smoothstep(0.42, 0.68, vnoiseT(gwx * 0.37 - 6.0, gwy * 0.37 + 9.0)) * (1.0 - 0.6 * yardW) * (1.0 - gtC);
    if (hard > 0.01) {
      float cw0 = 0.016, cwE = max(cw0, fpx * 2.6 * 1.4);
      float crack = (1.0 - smoothstep(cwE * 0.4, cwE, abs(vnoiseT(cq.x, cq.y) - 0.5))) * min(1.0, cw0 / cwE) * hard;
      tex *= 1.0 - crack * 0.38 * ak;
    }

    float yk = yardW * ak;
    if (yk > 0.01) {
      // Soot over everything, rust where scrap has lain, grey ash where something was burnt off.
      base = mix(base, base * vec3(0.66, 0.64, 0.64), yk * 0.55);
      float rustP = smoothstep(0.58, 0.84, vnoiseT(gwx * 0.85 + 12.0, gwy * 0.85 - 6.0));
      base = mix(base, base * vec3(1.22, 0.90, 0.74), rustP * 0.35 * yk);
      float ashP = smoothstep(0.60, 0.86, vnoiseT(gwx * 0.47 - 8.0, gwy * 0.47 + 2.0));
      base = mix(base, vec3(0.38, 0.37, 0.36), ashP * 0.35 * yk);
      // Truck tracks: pairs of ruts about a lorry's track apart, running one way over a few tiles and
      // the other way elsewhere, wandering a little and fading in and out along their length.
      float ax = vnoiseT(gwx * 0.21 + 40.0, gwy * 0.21 - 17.0);
      float ew = step(0.5, ax), axK = smoothstep(0.0, 0.12, abs(ax - 0.5));
      float acr = mix(gwx, gwy, ew), alg = mix(gwy, gwx, ew);
      float tq = acr * 1.7 + (vnoiseT(alg * 0.8 + 3.0, acr * 0.3) - 0.5) * 0.35;
      float tc = floor(tq), tf = tq - tc;
      float lane = step(vn2h(int(tc) * 7 + 3, int(floor(alg * 0.25)) * 3 + int(ew) * 11), 0.45)
                 * smoothstep(0.35, 0.6, vnoiseT(alg * 0.35 + tc * 1.3, tc * 0.7)) * axK;
      if (lane > 0.01) {
        float rw = 0.022, rwE = max(rw, fpx * 1.7 * 1.2);
        float rd = min(abs(tf - 0.38), abs(tf - 0.62));
        float rut = exp(-(rd / rwE) * (rd / rwE) * 1.8) * min(1.0, rw / rwE) * lane;
        float berm = exp(-((rd - rwE * 1.7) / rwE) * ((rd - rwE * 1.7) / rwE) * 2.5) * min(1.0, rw / rwE) * lane;
        tex *= 1.0 - rut * 0.30 * yk + berm * 0.07 * yk;
        base = mix(base, base * vec3(0.80, 0.78, 0.78), rut * 0.5 * yk);
      }
      // Oil: black pools where machines stood, a dark soaked halo round each, and a thin-film sheen
      // that only shows at a grazing look. Smooth, so it takes the grain out of the ground under it.
      // Two noises multiplied, so a pool needs both high: small, scattered stains, not a lake.
      float on = vnoiseT(gwx * 2.3 + 21.0, gwy * 2.3 - 13.0) * (0.55 + 0.45 * vnoiseT(gwx * 6.1 - 2.0, gwy * 6.1 + 8.0))
               * smoothstep(0.35, 0.65, vnoiseT(gwx * 0.5 + 5.0, gwy * 0.5 - 2.0));
      float ob = max(0.012, fpx * 2.3 * 1.5);
      float oil = smoothstep(0.56 - ob, 0.56 + ob, on) * yk;
      float soak = smoothstep(0.46, 0.56, on) * yk;
      base = mix(base, base * 0.62, soak * 0.55);
      if (oil > 0.001) {
        float film = vnoiseT(wx * 9.0 + 1.0, wy * 9.0 - 4.0);
        vec3 irid = 0.5 + 0.5 * cos(6.2832 * (film * 1.6 + vec3(0.0, 0.33, 0.67)));
        vec3 oc = mix(vec3(0.045, 0.042, 0.040), uHor * 0.55, 0.08 + 0.45 * fres) + irid * 0.06 * fres;
        base = mix(base, oc, oil * 0.9);
        tex = mix(tex, shadeW, oil * 0.75);
      }
      // Clinker and cinders: specks a few centimetres across, mostly black, some rust, a few pale.
      // Near to only; past a few metres they are under a pixel.
      if (fpx < 0.008) {
        vec2 kc = vec2(wx, wy) * 48.0;
        ivec2 ki = worldCell(vec2(wx, wy), 48.0);
        float kh = vn2h(ki.x * 3 + 17, ki.y * 7 - 5);
        if (kh < 0.14 * yk) {
          vec2 kf = fract(kc) - 0.5 - (vec2(vn2h(ki.x + 5, ki.y - 9), vn2h(ki.x - 3, ki.y + 11)) - 0.5) * 0.5;
          float kr = 0.08 + 0.14 * vn2h(ki.x + 31, ki.y + 7), kp = fpx * 48.0;
          // Lumpy, not round: the radius wobbles with the angle and the speck is squashed along a turn.
          float ka = vn2h(ki.x - 17, ki.y + 29) * 6.2832;
          kf = vec2(kf.x * cos(ka) + kf.y * sin(ka), (-kf.x * sin(ka) + kf.y * cos(ka)) * 1.6);
          kr *= 1.0 + 0.3 * sin(atan(kf.y, kf.x) * 3.0 + ka);
          float kin = (1.0 - smoothstep(kr - kp, kr + kp, length(kf))) * clamp((0.008 - fpx) / 0.004, 0.0, 1.0);
          vec3 kcol = kh < 0.03 * yk ? vec3(0.40, 0.19, 0.10) : kh < 0.05 * yk ? vec3(0.56, 0.55, 0.52) : vec3(0.07, 0.065, 0.06);
          base = mix(base, kcol, kin * 0.6);
        }
      }
    }
  }

  // ── TRODDEN GROUND ───────────────────────────────────────────────────────────────────────────
  //
  // Wear, path bits and litter come per tile from footfallFill in windshield.js. The turf gives
  // way in patches as the wear rises (a level against a field, the shape the snow cover takes).
  // Paths run from a hub near the tile's middle out through the edges the bits name, with two
  // wheel ruts on a lane worn enough to carry carts. Puddles stand in the low middle of a track,
  // and old fire pits mark the camp ground.
  //
  // ⚠ Widths are set against this pixel's ground footprint, never fwidth: these branches aren't
  // uniform, and a derivative taken inside one is undefined along its edge.
  // The ground's own texture over all of that: its tone, its tint and the light across its bumps. The light is the
  // sun's, raking harder the lower it is, the moon's at night and a faint fixed key under neither (as plit has it), and
  // it's measured from level ground, so it never brightens or darkens a field as a whole. The comic look takes it in steps.
  // ⚠ Only uniform branches here, for toonBands' derivative (toon.js); where there's no texture gt is 0 and it's all 1.
  if (uGTexK > 0.001) {
    vec3 key = uSunElev > 0.05 ? vec3(uSunDir, 1.5 - 1.05 * min(1.0, uSunElev)) : uMoonElev > 0.05 ? vec3(uMoonDir, 0.6) : vec3(-0.62, -0.62, 0.35);
    float lam = clamp(dot(gt.yz, key.xy) * key.z, -0.6, 0.6);
    if (uToon > 0.0) lam = mix(lam, toonBands(lam / 0.6, 2.0) * 0.6, uToon);
    base *= max(1.0 + gtc, 0.0);
    tex *= (1.0 + gt.x) * (1.0 + lam);
  }
  float mudW = 0.0;
  if (wearW > 0.004 && landK > 0.0) {
    vec2 fu = vec2(uR + wx, uR + wy);
    vec2 tcen = floor(fu + 0.5);
    vec4 uo = lut3At(int(tcen.x), int(tcen.y));
    float wOwn = uo.r * uWear;
    int bits = int(floor(uo.g * 255.0 / 16.0 + 0.5));
    ivec2 tw = ivec2(floor(tcen - uR + uWc + 0.5));   // the world tile, for hashes a neighbour shares
    float pathW = 0.0, rutW = 0.0, bermW = 0.0;
    if (bits != 0 && detail > 0.2) {
      vec2 lp = fu - tcen;
      // The meander is a warp pinned to the world, so a bend carries across the tile edge.
      vec2 mq = lp + vec2(vnoiseT(gwx * 2.1 + 1.7, gwy * 2.1 - 4.1) - 0.5,
                          vnoiseT(gwx * 2.1 - 6.2, gwy * 2.1 + 2.9) - 0.5) * 0.16;
      vec2 hub = (vec2(vn2h(tw.x * 3 + 11, tw.y * 5 + 7), vn2h(tw.x * 7 + 3, tw.y * 11 + 2)) - 0.5) * 0.24;
      // Where a path crosses an edge is hashed off the EDGE, so the tiles either side agree on it.
      vec2 eN = vec2((vn2h(tw.x * 2 + 1, tw.y * 2) - 0.5) * 0.3, -0.5);
      vec2 eS = vec2((vn2h(tw.x * 2 + 1, tw.y * 2 + 2) - 0.5) * 0.3, 0.5);
      vec2 eW = vec2(-0.5, (vn2h(tw.x * 2, tw.y * 2 + 1) - 0.5) * 0.3);
      vec2 eE = vec2(0.5, (vn2h(tw.x * 2 + 2, tw.y * 2 + 1) - 0.5) * 0.3);
      // A straight run goes straight through, its hub between the two crossings; a zigzag at every
      // tile reads as a row of kinks, not a lane.
      if (bits == 5) hub = vec2((eN.x + eS.x) * 0.5 + hub.x * 0.2, hub.y * 0.5);
      if (bits == 10) hub = vec2(hub.x * 0.5, (eW.y + eE.y) * 0.5 + hub.y * 0.2);
      float dp = 1e9;
      if ((bits & 1) != 0) dp = min(dp, pathArm(mq, hub, eN, vec2(0.0, -1.0)));
      if ((bits & 4) != 0) dp = min(dp, pathArm(mq, hub, eS, vec2(0.0, 1.0)));
      if ((bits & 8) != 0) dp = min(dp, pathArm(mq, hub, eW, vec2(-1.0, 0.0)));
      if ((bits & 2) != 0) dp = min(dp, pathArm(mq, hub, eE, vec2(1.0, 0.0)));
      float hw = (0.05 + 0.08 * wOwn) * (0.8 + 0.4 * vnoiseT(gwx * 3.7 - 2.0, gwy * 3.7 + 5.0));
      // Ink is conserved at range, the rule trackCut and roadCoverage follow: a path thinner than
      // its pixel is drawn faint rather than as a dotted line that crawls. The edge is soft, because
      // a trodden line fades into the ground beside it.
      float hwE = max(hw, fpx);
      pathW = (1.0 - smoothstep(hwE * 0.55 - fpx, hwE + fpx, dp)) * min(1.0, hw / max(fpx, 1e-5));
      // Two wheel ruts, on a lane worn enough to carry carts and nowhere else: not in a camp (the
      // litter byte marks one) and not in a building's yard (wear 0.7).
      float rk = smoothstep(0.75, 0.9, wOwn) * (1.0 - step(0.8, uo.b));
      if (rk > 0.0) {
        float rw = max(0.02, hw * 0.2), rwE = max(rw, fpx);
        float rx = abs(dp - hw * 0.5) / rwE, ink = min(1.0, rw / max(fpx, 1e-5)) * rk;
        rutW = exp(-rx * rx * 1.6) * ink;
        // The mud a wheel pushed aside, banked up either side of its rut and catching the light.
        bermW = exp(-(rx - 1.45) * (rx - 1.45) * 3.0) * ink;
      }
    }
    // Three octaves, the finest faded at its own wavelength, so the edge of the bare ground is
    // ragged near to rather than airbrushed.
    float trod = vnoiseT(gwx * 1.45 + 5.3, gwy * 1.45 - 2.2) * 0.5 + vnoiseT(gwx * 4.6 - 1.0, gwy * 4.6 + 3.0) * 0.3
               + (vnoiseT(gwx * 13.0 + 6.0, gwy * 13.0 - 4.0) - 0.5) * 0.25 * ldet(13.0, fpx, detail) + 0.1;
    float lvl = 1.02 - wearW * 1.1;
    float band = max(0.03, fpx * 2.5);
    mudW = max(smoothstep(lvl - band, lvl + band, trod), pathW * smoothstep(0.0, 0.2, wOwn)) * landK * (1.0 - 0.90 * plateK);
    // Wet in green country and dry in the desert; wetter along a track, in its ruts, and in rain.
    float damp = (0.30 + wearW * 0.35 + pathW * 0.18 + rutW * 0.25) * mix(0.45, 1.0, greenW) + uMud * 0.40;
    damp = clamp(damp + (vnoiseT(gwx * 2.7 + 8.0, gwy * 2.7 - 1.0) - 0.5) * 0.45, 0.0, 1.0);
    vec3 mudCol = mix(vec3(0.40, 0.33, 0.25), vec3(0.19, 0.15, 0.11), damp);
    // Ash ground stays grey and red clay stays red. The tint takes the SMOOTH blend of the four
    // tiles and only off bare ground: the sharpened one puts a tile-sized step in the mud, and turf
    // under it would green it.
    vec3 baseSm = s00.rgb * w00 + s10.rgb * w10 + s01.rgb * w01 + s11.rgb * w11;
    mudCol = mix(mudCol, baseSm * 0.85, 0.25 * (1.0 - grassW));
    // Churn: boot-prints and clods, each octave fading at its own wavelength. The hillshade and the
    // field drift stay, as they do under snow: mud buries the turf, not the landform.
    float ch = (vnoiseT(gwx * 9.0 + 4.0, gwy * 9.0 - 2.0) - 0.5) * 0.30 * ldet(9.0, fpx, detail)
             + (vnoiseT(gwx * 23.0, gwy * 23.0) - 0.5) * 0.18 * ldet(23.0, fpx, detail)
             + (vnoiseT(wx * 61.0 - 3.0, wy * 61.0 + 8.0) - 0.5) * 0.16 * ldet(61.0, fpx, 0.0)
             + (vnoiseT(wx * 157.0 + 5.0, wy * 157.0 - 1.0) - 0.5) * 0.14 * ldet(157.0, fpx, 0.0)
             + (vnoiseT(wx * 389.0 - 7.0, wy * 389.0 + 2.0) - 0.5) * 0.12 * ldet(389.0, fpx, 0.0);
    // ⚠ The three fine octaves above run on the WINDOW position, not the world one. At a world
    // coordinate near 900 a 32-bit float has no room left for a lattice of several hundred cells a
    // tile, so the grit would come out in steps. It's grain, so the hop when the window recentres
    // can't be seen.
    // Boot-prints along a path, near to: a heel-and-toe oval pressed in, its rim lit.
    if (pathW > 0.05 && fpx < 0.003) {
      vec2 bc = vec2(gwx, gwy) * 16.0;
      ivec2 bi = ivec2(floor(bc));
      if (vn2h(bi.x * 5 + 1, bi.y * 9 + 4) < 0.40 * pathW) {
        float ba = vn2h(bi.x - 13, bi.y + 21) * 6.2832;
        vec2 bq = fract(bc) - 0.5 - (vec2(vn2h(bi.x + 3, bi.y - 8), vn2h(bi.x - 6, bi.y + 2)) - 0.5) * 0.3;
        bq = vec2(bq.x * cos(ba) + bq.y * sin(ba), -bq.x * sin(ba) + bq.y * cos(ba));
        float be = length(bq / vec2(0.20, 0.085));
        float pressK = clamp((0.003 - fpx) / 0.0015, 0.0, 1.0);
        ch += (-0.12 * (1.0 - smoothstep(0.7, 1.0, be)) + 0.05 * smoothstep(0.85, 1.0, be) * (1.0 - smoothstep(1.0, 1.3, be))) * pressK;
      }
    }
    base = mix(base, mudCol * (1.0 - 0.45 * plateD), mudW);
    tex = mix(tex, shadeW * macro * (1.0 + ch - rutW * 0.18 + bermW * 0.09 - pathW * 0.05), mudW);
    // Standing water: a few puddles always, many more after rain, more often in a rut.
    if (mudW > 0.02 && wearW > 0.3) {
      float pf = vnoiseT(gwx * 3.1 + 9.1, gwy * 3.1 - 7.7) * 0.7 + vnoiseT(gwx * 7.9 - 3.0, gwy * 7.9 + 5.0) * 0.3;
      float plv = mix(0.80, 0.60, clamp(uMud, 0.0, 1.0)) - rutW * 0.09 - pathW * wOwn * 0.05;
      float pb = max(0.02, fpx * 3.0);
      float pud = smoothstep(plv - pb, plv + pb, pf) * mudW * smoothstep(0.3, 0.6, wearW);
      float rim = clamp(smoothstep(plv - 0.10, plv, pf) - pud, 0.0, 1.0) * mudW;
      tex *= 1.0 - rim * 0.25;
      if (pud > 0.001) {
        // Muddy water: a brown body that a grazing look turns into the sky.
        vec3 pc = mix(vec3(0.11, 0.09, 0.07), uHor * 0.85, 0.12 + 0.62 * fres);
        base = mix(base, pc, pud);
        tex = mix(tex, 1.0, pud);
      }
    }
    // An old fire pit on camp ground, one a tile at most: charcoal in a ring of grey ash.
    if (uo.b > 0.8 && detail > 0.3) {
      vec2 fc = (vec2(vn2h(tw.x * 5 + 2, tw.y * 3 + 9), vn2h(tw.x * 9 + 4, tw.y * 7 + 1)) - 0.5) * 0.6;
      float fr = 0.05 + 0.04 * vn2h(tw.x + 3, tw.y + 8);
      float fd = length(fu - tcen - fc) / fr + (vnoiseT(gwx * 13.0, gwy * 13.0) - 0.5) * 0.5;
      float burnt = 1.0 - smoothstep(0.45, 1.0, fd);
      float ashR = smoothstep(0.6, 1.0, fd) * (1.0 - smoothstep(1.0, 1.7, fd));
      base = mix(base, vec3(0.11, 0.10, 0.09), burnt * 0.75);
      base = mix(base, vec3(0.40, 0.39, 0.37), ashR * 0.40);
    }
  }
  // Rubbish: paper, cardboard, a bag, a can, a bottle. It drifts into heaps rather than lying evenly,
  // so the chance is shaped by a broad field. Near and middle distance only; past that a piece is
  // under a pixel and would only crawl.
  if (litW > 0.01) {
    float lk = clamp(1.8 - d * 0.5, 0.0, 1.0) * landK;
    vec2 lc = vec2(gwx, gwy) * 7.0;
    ivec2 li = ivec2(floor(lc));
    float heap = smoothstep(0.35, 0.75, vnoiseT(gwx * 1.6 + 2.0, gwy * 1.6 - 5.0));
    if (lk > 0.0 && vn2h(li.x * 13 + 5, li.y * 17 + 3) < litW * (0.04 + 0.30 * heap)) {
      float h2 = vn2h(li.x + 911, li.y - 377), h3 = vn2h(li.x - 53, li.y + 1201), h4 = vn2h(li.x * 3 - 7, li.y * 5 + 11);
      float an = h2 * 6.2832, ca = cos(an), sa = sin(an);
      vec2 q = fract(lc) - 0.5 - (vec2(h3, h4) - 0.5) * 0.3;
      q = vec2(q.x * ca + q.y * sa, -q.x * sa + q.y * ca);
      int pick = int(h4 * 6.0);
      vec2 sz = vec2(0.10 + 0.14 * h3, 0.05 + 0.07 * h2) * (pick == 1 ? 0.85 : pick == 3 || pick == 4 ? 0.34 : 0.55);
      // torn at the edges, folded once across, and trodden into whatever it's lying on
      float torn = vnoiseT(gwx * 90.0 + 3.0, gwy * 90.0 - 7.0) - 0.5;
      q += torn * 0.045;
      float px7 = fpx * 7.0;   // the pixel's footprint, in this lattice's cells
      float inside = (1.0 - smoothstep(sz.x - px7, sz.x + px7, abs(q.x))) * (1.0 - smoothstep(sz.y - px7, sz.y + px7, abs(q.y)));
      vec3 lcol = pick == 0 ? vec3(0.74, 0.72, 0.66)    // paper
                : pick == 1 ? vec3(0.52, 0.40, 0.26)    // cardboard
                : pick == 2 ? vec3(0.26, 0.36, 0.50)    // a faded blue bag
                : pick == 3 ? vec3(0.44, 0.24, 0.13)    // a rusted can
                : pick == 4 ? vec3(0.18, 0.34, 0.22)    // green glass
                : vec3(0.07, 0.07, 0.08);               // a black bag
      lcol *= q.x + q.y * (h3 - 0.5) * 3.0 > (h2 - 0.5) * 0.08 ? 1.06 : 0.80;
      lcol = mix(lcol, base, 0.22 + 0.45 * smoothstep(-0.05, 0.28, torn));
      base = mix(base, lcol, inside * lk);
      tex = mix(tex, shadeW, inside * lk * 0.6);
    }
  }

  // ── WATER AND SHORELINE ────────────────────────────────────────────────────
  // waterW rises 0 to 1 across the shore seam, so it doubles as a shoreline coordinate and ~0.5 is
  // the waterline. Everything below is placed against that number rather than against a distance,
  // which is what lets one expression serve a beach, a harbour wall and the open sea.
  float cr = 0.0, foam = 0.0, gln = 0.0, moon = 0.0, cap = 0.0;
  // The lit sea's own specular, declared out here with the rest so it reaches the composite below.
  float spc = 0.0;
  if (waterW > 0.002) {
    // Sky sheen: a grazing sea mirrors the horizon, a steep one keeps its body colour.
    // ⚠ HALF OF FRESNEL BY DAY, ALL OF IT AT NIGHT (uSheenK, gl/night-sky.js). Water reflects 0.58 of the
    // sky at 85° and 0.80 at 88°, so far out the sea and the sky meet at almost the same value; at half,
    // the night sea sat as a black band under a lit sky. The day was tuned at half, and keeps it.
    float sheen = fres * mix(0.5, 1.0, uSheenK) * waterW;
    base = base * (1.0 - sheen) + uHor * sheen;
    // A slow coherent swell — three crossing sine trains, phase-modulated by one shared
    // low-frequency sine so the crests wander instead of forming a corrugated diamond lattice. The
    // raster does it this way to avoid two noise lookups per water texel; kept identical here,
    // because a renderer that de-lattices differently disagrees about where every crest is.
    // ⚠ THE SWELL ITSELF LIVES IN gl/sea-glsl.js NOW, because water.js displaces the same surface
    // this shades and a mesh standing a few centimetres off the sea being painted under it is a
    // seam. One string, included by both, is the only arrangement in which they cannot disagree.
    // ⚠ THE SHORE NORMAL IS FREE HERE: the four corners of this tile have already been fetched for
    // the bilinear blend above, so the gradient of waterness across the cell costs two subtractions
    // rather than four more texel reads.
    vec2 gW = vec2((s10.a + s11.a) - (s00.a + s01.a), (s01.a + s11.a) - (s00.a + s10.a)) * 0.5;
    vec2 sw = seaShoal(vec2(wx, wy), waterW, gW, uShoal);
    // Into the sea's frame (gl/sea-glsl.js seaFrame): every swx/swy read below is the sea's own
    // texture, so the whole block rotates with it and only the slope has to come back out.
    sw = seaFrame(sw, uSeaRot);
    float swx = sw.x, swy = sw.y;
    float ph = seaPh(vec2(swx, swy), uT);
    float wv = seaChop(vec2(swx, swy), uT, ph);
    // ── THE LIT SURFACE ──────────────────────────────────────────────────────────────────────
    //
    // ⚠ THIS IS THE GLSL TWIN OF client/shared/sea-swell.js. A shader cannot import, so the
    // coefficients are stated in two places and 'scripts/shapes/sea.mjs' reads them out of both
    // and fails when they drift — the same arrangement 'landform.js' has with the relief noise and
    // 'coastwarp.mjs' guards for the coast.
    //
    // Water is the one surface in this renderer with no normal and no lighting at all: the
    // hillshade is bypassed above and 'wv' is spent as a brightness multiplier, which is a tint
    // rather than a surface. Every train here is a sine of an argument linear in swx/swy plus one
    // shared 'ph', so the chain rule closes and a true normal costs four more cosines and NO
    // texture taps. That is the only reason lighting the sea is affordable.
    //
    // ⚠ AND THE THREE TRAINS ARE CHOP, NOT SWELL. Their wavelengths are 1.09, 1.20 and 0.60 tiles
    // — wind waves, four to eight metres. Lighting them alone gives a sparkling sea and not a
    // rolling one, so 'uSeaRoll' adds one long 8.6-tile train whose amplitude is the sea state.
    float rollA = uSeaRoll * waterW;
    float lit = wv * 0.15;   // the shipped tint, kept verbatim as the uSeaLit 0 case
    if (uSeaLit > 0.001 && detail > 0.3) {
      // The slope comes from gl/sea-glsl.js, which water.js includes too — so the surface this
      // shades and the mesh that displaces it cannot disagree about where a crest is.
      vec2 dd = seaUnframe(seaSlope(vec2(swx, swy), uT, ph, uSeaAmp, rollA, uSeaWind * waterW, uSpread)
        + seaDetail(vec2(swx, swy), uT, uSeaAmp), uSeaRot);   // gl/sea-detail.js: the fine surface
      float du = dd.x, dv = dd.y;
      vec3 N = normalize(vec3(-du, -dv, 1.0));
      // The eye, in world tiles. 'l' is the lateral offset the projection already recovered above,
      // so the view ray is exact and costs no new uniform.
      vec3 Vw = normalize(vec3(-(d * uSinh + l * uCosh), d * uCosh - l * uSinh, uEH));
      // ⚠ sun.elev IS sin(elevation) and sun.dir a unit bearing (windshield.js), so the 3-D light
      // vector is free and exact — there is no third sun uniform to add and keep in step.
      float se = max(uSunElev, 0.0), me = max(uMoonElev, 0.0);
      float upS = step(0.02, se), upM = step(0.02, me) * clamp(uNight, 0.0, 1.0);
      vec3 L  = vec3(uSunDir  * sqrt(max(0.0, 1.0 - se * se)), se);
      vec3 Lm = vec3(uMoonDir * sqrt(max(0.0, 1.0 - me * me)), me);
      // ⚠ THE LOBE IS AS WIDE AS THE SEA IS ROUGH, AND THAT IS NOT A TUNING CHOICE. A near-level
      // eye can only mirror light arriving within about twice the steepest facet of the mirror
      // direction, so a tight lobe on a flat sea reflects the horizon and nothing else — a sun 60
      // degrees up then puts literally NOTHING on the water, which is what this shipped as. The
      // exponent is derived from the slope the amplitude actually produces (2/tan^2 of the steepest
      // facet), so roughening the sea widens its glitter path by arithmetic rather than by anybody
      // remembering to move a second number.
      float mxs = max(0.02, uSeaAmp * 5.9);
      float shin = clamp(2.0 / (mxs * mxs), 4.0, 400.0);
      float sunS = upS * pow(max(0.0, dot(N, normalize(L  + Vw))), shin) * (0.35 + 0.65 * se);
      // ⚠ THE MOON GETS THE SAME LOBE, or the term measures as no change for half the day and
      // reads exactly like a dead flag. Broader and far weaker: it is the night's only light here.
      float mnS = upM * pow(max(0.0, dot(N, normalize(Lm + Vw))), shin * 0.5) * 0.45;
      spc = (sunS + mnS) * waterW * uSeaLit;
      // ⚠ THE DIFFUSE COMES FROM WHICHEVER LIGHT IS UP, AND FROM NEITHER IN TRUE DARK. With the
      // sun below the horizon its vector goes flat, every facet reads dot ~= 0, and the term
      // collapses to a CONSTANT -0.15 — which is not shading at all, it is the whole sea uniformly
      // darker with no crests in it. Measured: 0% of a night frame moved, and every pixel that did
      // moved by the same amount.
      // ⚠ AND IT IS MEASURED AGAINST THE FLAT SEA, NOT AGAINST A CONSTANT. A flat surface gets
      // dot(up, L), which IS the light's elevation sine — so (lam - elev) is exactly how much this
      // FACET deviates from flat, and the term is zero-mean by construction at every hour. Written
      // against a literal 0.5 instead it carries the sun's height as a brightness offset: at a low
      // sun every facet reads dark, the whole sea drops about 9%, and what should have been crest
      // shading came out as the sea simply being darker in the evening.
      float flatL = upS > 0.5 ? se : me;
      float lam = upS > 0.5 ? dot(N, L) : dot(N, Lm);
      float key = max(upS, upM * 0.6);
      lit = mix(lit, (lam - flatL) * 0.45, uSeaLit * key);
    }
    tex = tex * (1.0 - waterW) + (1.0 + lit * detail) * waterW;
    float deep = clamp((waterW - 0.5) * 2.0, 0.0, 1.0);
    tex *= 1.0 - deep * 0.18;   // shallows near the line stay lighter; open water sits darker
    if (detail > 0.35) {
      float mott = vnoiseT(swx * 0.55 + 11.0, swy * 0.55 - 7.0) - 0.5;
      tex *= 1.0 + mott * 0.12 * detail * deep;   // wind lanes, so open water is not one flat blue
    }
    // Scatter the breaking crests. Foaming every crest above a threshold lands the whitecaps on
    // the swell's own regular spacing, which is a grid of bright dots; a noise mask breaks some
    // and not others, which is what real water does.
    float foamMask = wv > 0.75 ? clamp(vnoiseT(swx * 1.15 + 20.0, swy * 1.15 - 6.0) * 1.7 - 0.4, 0.0, 1.0) : 0.0;
    if (wv > 0.78) cr = (wv - 0.78) * 5.0 * waterW * foamMask;
    // ⚠ THE WHITECAP IS MONAHAN'S NOW, THE SAME LAW THE MESH FOLLOWS. uFoamFar is the quantile of
    // THIS field (seaChop, smooth) at the observed coverage for the wind, so the far sea breaks
    // over the fraction of itself its wind says. The noise mask is not applied to it: the mask
    // erodes coverage, and the inversion has already decided how much there is. Negative is the
    // fixed threshold as it shipped.
    // The groups go into the tested field here too (seaFoamGroup): the quantile was taken with them.
    float wvG = wv + seaFoamGroup(vec2(swx, swy), uT);
    if (uFoamFar >= 0.0) { if (wvG > uFoamFar) cap = min(1.0, (wvG - uFoamFar) * 9.0) * waterW; }
    else if (wv > 0.90) cap = (wv - 0.90) * 9.0 * waterW * foamMask;
    // Sun glitter: a broken specular path toward the real bearing of the sun, chopped by the swell
    // into a trail of gold flecks. Anchored on the sun, never on the drift.
    if (uSunElev > 0.05) {
      float along = ((wx - uA.x) * uSunDir.x + (wy - uA.y) * uSunDir.y) / max(0.6, d);
      if (along > 0.12) gln = clamp((along - 0.12) * 1.7, 0.0, 1.0) * (0.58 + 0.42 * max(0.0, wv)) * (0.4 + 0.6 * uSunElev) * waterW;
    }
    // Moonlight: the night twin of the glitter, and added after the night dim rather than through
    // it, because it IS the night's light.
    if (uMoonElev > 0.05 && uNight > 0.3) {
      float path = 0.0;
      float alongM = ((wx - uA.x) * uMoonDir.x + (wy - uA.y) * uMoonDir.y) / max(0.6, d);
      if (alongM > 0.1) path = clamp((alongM - 0.1) * 1.4, 0.0, 1.0) * (0.4 + 0.6 * max(0.0, wv));
      moon = uNight * uMoonElev * waterW * (0.12 + 0.24 * max(0.0, wv) + 0.95 * path);
    }
    // Surf: a bright band just on the water side of the line, pulsing with the swell and breaking
    // unevenly along the coast.
    if (uShoreWash > 0.0) { /* the wash, below, over the ground it wets */ }
    else if (uSurf > 0.0) {
      // ── SWASH ─────────────────────────────────────────────────────────────────────────────────
      // The surf band used to pulse on a clock of its own with nothing to do with the sea. It rides
      // the swell now: the same long train the mesh displaces, sampled at this point on the shore,
      // pushes the wash up the beach as a crest arrives and draws it back in the trough. A thin
      // bright leading edge marks how far the last one ran, and the sand it has just left is wet.
      // ⚠ seaRoll at unit amplitude, so it is a PHASE and does not scale with the sea state; the
      // reach does, off uSeaRoll, so a glass day barely laps and a gale runs well up the sand.
      float rn = clamp(seaRoll(vec2(swx, swy), uT, 1.0, uSpread), -1.2, 1.2) / 1.2;
      float reach = uSurf * (0.03 + clamp(uSeaRoll * 1.6, 0.0, 0.09)) * (1.0 + 0.6 * uBore);
      float edge = 0.56 - reach * (0.5 + 0.5 * rn);   // the swash's leading edge, in waterW
      // With the bore the white water behind the edge is a wide churned sheet, not a thin band.
      float bw = 0.14 * (1.0 + 0.8 * uBore);
      float band = clamp(1.0 - abs(waterW - (edge + bw * 0.5)) / bw, 0.0, 1.0);
      float lip = clamp(1.0 - abs(waterW - edge) / 0.018, 0.0, 1.0);
      float brk = 0.55 + 0.45 * vnoiseT(swx * 3.1 + uT * 0.2, swy * 3.1);
      foam = max(band * band * (0.45 + 0.35 * max(0.0, rn) + 0.2 * uBore), lip * 0.95) * brk;
      // The foam line: where the last runs reached, a torn strand of spent foam stays on the wet sand.
      if (uBore > 0.0) {
        float top = 0.56 - reach;
        float line = clamp(1.0 - abs(waterW - (top + 0.012)) / 0.02, 0.0, 1.0);
        float strand = smoothstep(0.45, 0.8, vnoiseT(swx * 7.3, swy * 7.3 + uT * 0.03));
        foam = max(foam, line * strand * 0.6 * uBore);
      }
      // Sand the wash has just run back off is darker and glossy for a moment.
      if (waterW < edge && waterW > edge - 0.10) tex *= 1.0 - (1.0 - (edge - waterW) / 0.10) * 0.16 * uSurf;
    } else {
      float band = clamp(1.0 - abs(waterW - 0.56) / 0.16, 0.0, 1.0);
      if (band > 0.0) foam = band * band * (0.55 + 0.45 * sin(uT * 1.6 + (wx + wy) * 2.7 + wv * 1.5));
    }
  }
  // Wet sand where the wash reaches, then a sunlit bank lip over a contact shadow in the shallows.
  // With no vertical displacement on a flat floor the coast lies flush with the sea and reads as a
  // pancake; the lip-over-shadow pair is what stands the land up out of the water.
  // uShoreWet: wet ground is darker (Jensen, Legakis & Dorsey 1999: water in the pores sends light on
  // into the grain instead of back out). Darkest at the water and drying up the beach to a ragged
  // edge; turf and paving show it less.
  //
  // With uShoreWash the wash runs up it (gl/shore-glsl.js): a thin sheet behind a bright front that
  // stalls and drains back, the sand shining where it's just gone and drying after, a torn line of
  // foam where it stopped, and above that the weed and stones the highest ones left.
  float washK = uShoreWash * shoreN * (1.0 - smoothstep(0.56, 0.64, waterW));
  if (washK > 0.0) {
    vec2 aw = vec2(wx, wy) + uWc;
    float n1 = vnoiseT(aw.x * 3.1, aw.y * 3.1) - 0.5, n2 = vnoiseT(aw.x * 11.7 + 2.0, aw.y * 11.7) - 0.5;
    float mud = 1.0 - smoothstep(0.05, 0.3, shoreK), rock = smoothstep(0.6, 0.9, shoreK);
    float R = shoreReach(uSeaRoll, m00.a * w00 + m10.a * w10 + m01.a * w01 + m11.a * w11, shoreK);
    float x = shoreX + R * (0.34 * n1 + 0.16 * n2);
    Wash ws = shoreWash(x, shorePhase(aw, uT), R);
    float net = seaFoamNet(aw, uT, gdx, gdy);
    // Wet ground is darker (Jensen, Legakis & Dorsey 1999: water in the pores sends light on into the
    // grain instead of back out), as far up as the biggest wave reaches and ragged past it.
    float damp = 1.0 - smoothstep(R * 0.85, R * 1.35 + 0.03, x + 0.03 * n2);
    tex *= 1.0 - 0.36 * damp * uShoreWet * washK * (1.0 - 0.5 * grassW);
    // The tide line: weed in clumps, and stones among it. None on mud, which has reeds, or on rock.
    float line = R * 1.12 + 0.035 + 0.05 * n1;
    float wrack = (1.0 - smoothstep(0.008, 0.028, abs(shoreX - line + 0.02 * n2))) * washK * (1.0 - mud) * (1.0 - rock);
    if (wrack > 0.0) {
      // Shreds a hand long, gathered in clumps with bare sand between.
      float clump = smoothstep(0.45, 0.75, vnoiseT(aw.x * 17.0, aw.y * 17.0) + 0.3 * n1);
      float shred = vnoiseT(aw.x * 230.0 + 6.0 * n2, aw.y * 97.0) * 0.55 + vnoiseT(aw.x * 83.0, aw.y * 260.0 + 6.0 * n1) * 0.45;
      float weed = clump * mix(smoothstep(0.52, 0.60, shred), 0.35, clamp(fpx * 90.0, 0.0, 1.0));
      base = mix(base, mix(vec3(0.15, 0.13, 0.06), vec3(0.27, 0.21, 0.12), vnoiseT(aw.x * 41.0, aw.y * 41.0)), wrack * weed * 0.8);
    }
    // The sheet: water a finger deep, so it only tints the ground and shines.
    base = mix(base, base * vec3(0.66, 0.80, 0.83) + vec3(0.0, 0.02, 0.025), ws.sheet * washK);
    float shine = washK * max(ws.sheet, 0.75 * ws.film) * clamp(0.05 + 1.25 * fres, 0.0, 0.85) * (1.0 - 0.5 * mud);
    base = mix(base, uHor, shine); tex = mix(tex, 1.0, shine);
    float white = max(ws.front * (0.55 + 0.45 * smoothstep(0.2, 0.55, net)), 0.8 * ws.lace * smoothstep(0.62, 0.92, net + 0.12 * ws.lace));
    white = max(white, 0.75 * ws.strand * smoothstep(0.35, 0.62, net)) * washK * (1.0 - 0.8 * mud);
    base = mix(base, vec3(0.86, 0.89, 0.90), white); tex = mix(tex, 1.0, white);
  } else if (uShoreWet > 0.0 && waterW > 0.08 && waterW < 0.62) {
    float rag = vnoiseT((wx + uWc.x) * 2.3, (wy + uWc.y) * 2.3) - 0.5 + 0.4 * (vnoiseT((wx + uWc.x) * 9.7, (wy + uWc.y) * 9.7) - 0.5);
    float wetK = smoothstep(0.12, 0.36, waterW + 0.13 * rag) * (1.0 - smoothstep(0.5, 0.62, waterW));
    tex *= 1.0 - 0.38 * wetK * uShoreWet * (1.0 - 0.6 * max(grassW, pavedW));
  } else if (waterW > 0.14 && waterW < 0.5) tex *= 1.0 - clamp(1.0 - abs(waterW - 0.32) / 0.18, 0.0, 1.0) * 0.14;
  if (washK > 0.0) {}
  else if (waterW > 0.38 && waterW < 0.5) tex *= 1.0 + clamp(1.0 - abs(waterW - 0.44) / 0.06, 0.0, 1.0) * 0.11;
  if (washK <= 0.0 && waterW >= 0.5 && waterW < 0.60) tex *= 1.0 - clamp(1.0 - abs(waterW - 0.53) / 0.05, 0.0, 1.0) * 0.17;

  // Near-camera grain. Forward resolution collapses as d approaches the eye height — the classic
  // Mode-7 near smear — so the closest rows sample a razor-thin slice of world, the mid-field
  // texture barely varies across them, and the foreground flattens into one dark colour that reads
  // as a hole in the floor. A finer grain whose strength rises as the ground nears carries real
  // world-space texture down to the bottom edge. On a cab frame this is most of the picture.
  float nearK = clamp((0.55 - d) / 0.55, 0.0, 1.0);
  // With glGrain the land's grit isn't held to the near rows: the GPU has no near smear to hide,
  // so it runs as far as the pixel can hold it. The water keeps its own ramp.
  float grit1 = max(nearK, uGrain * bandK(fpx * 14.7));
  float grit2 = max(nearK, uGrain * bandK(fpx * 31.0));
  if (nearK > 0.01 || (grit1 > 0.01 && waterW <= 0.002)) {
    if (waterW > 0.002) {
      float nwx = wx, nwy = wy;
      float nph = sin(nwx * 2.3 - nwy * 1.7 + uT * 0.4);
      float wv2 = 0.5 * sin(nwx * 22.0 + nwy * 15.0 - uT * 1.3 + nph * 0.9)
                + 0.5 * sin((nwx + nwy) * 17.0 + uT * 1.0 + nph * 0.7);
      tex *= 1.0 + (0.06 + wv2 * 0.11) * nearK * waterW;
      if (wv2 > 0.7) cr = max(cr, (wv2 - 0.7) * 2.6 * nearK * waterW);
      if (wv2 > 0.86) cap = max(cap, (wv2 - 0.86) * 6.0 * nearK * waterW);
    } else {
      // Fine dirt and gravel: two smooth octaves, never hashed squares (see the base material).
      if (gtK < 0.99) {
      float n1 = vnoiseT(wx * 14.7, wy * 14.7) - 0.5;
      float n2 = vnoiseT(wx * 31.0 + 7.0, wy * 31.0 - 4.0) - 0.5;
      tex *= 1.0 + (n1 * 0.16 * grit1 + n2 * 0.09 * grit2) * (1.0 - gtK);
      // And one finer, near to: at a walker's eye the coarser two are a hand's width across.
      if (uGrain > 0.001) tex *= 1.0 + (vnoiseT(wx * 83.0 + 1.0, wy * 83.0 - 3.0) - 0.5) * 0.12 * uGrain * (1.0 - gtK) * bandK(fpx * 83.0);
      }
    }
  }
  // Stones and clods underfoot: a few cells in a hundred hold one, pale or dark, more of them on
  // bare and trodden ground than in turf. Out to a couple of tiles, then gone before they alias.
  if (uGrain > 0.001 && landK > 0.0) {
    float sk = clamp(1.5 - d * 0.55, 0.0, 1.0) * (1.0 - pavedW);
    vec2 sc = vec2(gwx, gwy) * 15.0;
    ivec2 si = ivec2(floor(sc));
    float sh = vn2h(si.x * 7 + 3, si.y * 13 + 1);
    float dens = 0.05 + 0.06 * dryW + 0.05 * mudW;
    if (sk > 0.0 && sh < dens) {
      vec2 sf = fract(sc) - 0.5 - (vec2(vn2h(si.x + 77, si.y - 31), vn2h(si.x - 19, si.y + 53)) - 0.5) * 0.4;
      float rr = 0.05 + 0.09 * vn2h(si.x + 5, si.y + 9);
      float pxs = fpx * 15.0;
      float st = 1.0 - smoothstep(rr - pxs, rr + pxs, length(sf));
      // A dome, lit on the side toward the light (+lit, the hillshade's own key), with a shadow
      // thrown off the other side; a flat disc of colour reads as a spot, not a stone.
      vec2 ld = normalize(lit);
      float face = dot(sf / rr, ld);
      float thrown = (1.0 - smoothstep(rr * 0.9, rr * 1.6, length(sf + ld * rr * 0.5))) * (1.0 - st);
      float tone = sh < dens * 0.45 ? 0.08 : -0.16;
      tex *= 1.0 + (st * (tone + 0.32 * face) - thrown * 0.28) * sk * uGrain;
    }
  }
  // Grit between the stones: pebbles a third their size, at your feet only, in a spread of tones
  // (grey, ochre, a dark one), lit like the stones. Bare ground has a lot of them, a yard more again.
  if (uGrain > 0.001 && dryW > 0.02 && fpx < 0.006) {
    vec2 pc = vec2(wx, wy) * 40.0;
    ivec2 pi = worldCell(vec2(wx, wy), 40.0);
    float ph = vn2h(pi.x * 11 + 2, pi.y * 5 + 13);
    float pd = (0.06 + 0.10 * yardW) * dryW;
    if (ph < pd) {
      vec2 pf = fract(pc) - 0.5 - (vec2(vn2h(pi.x + 41, pi.y - 7), vn2h(pi.x - 29, pi.y + 3)) - 0.5) * 0.5;
      float pr = 0.07 + 0.12 * vn2h(pi.x + 9, pi.y + 17), pp = fpx * 40.0;
      float pa = vn2h(pi.x + 13, pi.y - 41) * 6.2832;
      pf = vec2(pf.x * cos(pa) + pf.y * sin(pa), (-pf.x * sin(pa) + pf.y * cos(pa)) * 1.4);
      pr *= 1.0 + 0.25 * sin(atan(pf.y, pf.x) * 2.0 + pa * 3.0);
      float pin = 1.0 - smoothstep(pr - pp, pr + pp, length(pf));
      vec2 ld = normalize(lit);
      float face = dot(pf / pr, ld);
      float near = clamp((0.006 - fpx) / 0.003, 0.0, 1.0) * uGrain;
      float pk = vn2h(pi.x - 3, pi.y + 23);
      vec3 pcol = pk < 0.4 ? vec3(0.52, 0.50, 0.47) : pk < 0.7 ? vec3(0.50, 0.40, 0.26) : vec3(0.16, 0.15, 0.14);
      base = mix(base, mix(base, pcol, 0.6), pin * 0.6 * near);
      tex *= 1.0 + pin * 0.22 * face * near;
    }
  }

  // Rotor downwash — a heli low over water beats a matted crater into the surface, ringed with
  // spray, with ripples running outward at a rate that follows the rotor's own rpm.
  if (uHeliDown > 0.002 && waterW > 0.002) {
    float rdx = wx - uDC.x, rdy = wy - uDC.y, rr = sqrt(rdx * rdx + rdy * rdy);
    if (rr < 1.8) {
      float dwv = uHeliDown * clamp(1.0 - rr / 1.8, 0.0, 1.0) * waterW;
      float ring = sin(rr * 9.0 - uT * (3.0 + 7.0 * uRotor));
      float core = exp(-rr * rr / 0.25);
      float rim = exp(-((rr - 0.55) * (rr - 0.55)) / 0.18);
      tex *= 1.0 + (ring * 0.09 - core * 0.1) * dwv * detail;
      foam = max(foam, rim * 0.9 * dwv);
      cap = max(cap, rim * (0.3 + 0.4 * max(0.0, ring)) * dwv);
    }
  }

  // ── SNOW, LYING ON ALL OF IT ───────────────────────────────────────────────────────────────
  //
  // Last of the material terms and after every one of them, because that is what snow IS: a layer
  // on top of whatever was there. Putting it earlier would have the arid ripple and the grass grain
  // modulating the snow instead of being buried by it.
  //
  // ⚠ IT BURIES THE MATERIAL AND KEEPS THE LANDFORM, which is one line and is the whole difference
  // between snow and a white tint. 'tex' at this point is the material multiplier with the
  // hillshade already folded into it, so mixing it toward 1.0 — the obvious way to write "cover it
  // up" — deletes the relief along with the texture and hands back a flat white sheet with no shape
  // in it at all. Mixed toward 'shadeW' instead, the cracked clay, the wind ripple, the concrete
  // mottle and the turf grain all go under, and the hills stay: on a real snowfield the shading IS
  // the only thing you can see.
  //
  // ⚠ AND IT DOES NOT LIE ON OPEN WATER. It melts. It does gather right up to the waterline, which
  // is why this is a ramp across the shore seam rather than a test — 'waterW' doubles as a shoreline
  // coordinate (see the block above), so the same number that places the surf places the snow's edge
  // and the two cannot disagree about where the water starts.
  //
  // ⚠ AND THE COVER IS A LEVEL AGAINST A DRIFT FIELD, NOT AN OPACITY. Faded in as a flat alpha,
  // early snow is a grey wash over the whole map; what actually happens is that the first of it
  // catches in the lee and the hollows and the exposed ground stays bare, and then the patches
  // spread and join. That is the identical question the puddle field answers one shader along — a
  // substance finding the low ground as its quantity rises — so it is the identical shape of
  // answer, and deliberately so.
  float snowW = 0.0;
  vec2 pm = vec2(0.0);   // a boot print here: packed, and its relief (printMark)
  if (uSnow > 0.001) {
    float land = 1.0 - clamp((waterW - 0.30) / 0.22, 0.0, 1.0);
    // Two octaves: a broad one that decides which side of a rise is bare, and a finer one that
    // gives the edge of a patch its ragged shoreline. ⚠ The fine octave is faded with 'detail' like
    // every other high-frequency term in this shader — left in at range it aliases into the same
    // checkerboard the arid ripple is guarded against.
    float drift = vnoiseT(wx * 0.55 + 31.0, wy * 0.55 - 17.0)
                + (vnoiseT(wx * 2.1 - 8.0, wy * 2.1 + 5.0) - 0.5) * 0.45 * detail;
    // ⚠ THE LEVEL RUNS PAST BOTH ENDS OF THE FIELD ON PURPOSE. 'drift' spans about 0..1, so a top
    // of 1.05 means a dusting covers genuinely nothing on the exposed ground, and a floor of -0.06
    // means a full fall leaves no bare patches at all. Stopping at 0 and 1 would make the first
    // flake and the last one both visible as a step.
    float level = mix(1.05, -0.06, uSnow);
    // Screen-widened, exactly as the puddle shoreline is and for the same reason: a hard threshold
    // on a world-space field crawls as the camera moves.
    float band = max(0.06, fwidth(drift) * 1.6);
    snowW = smoothstep(level, level + band, drift) * land;
    // ⚠ AND THE WHEELS CUT IT BACK. Here rather than at the colour, because everything below
    // reads snowW — the material burial, the dry sparkle, the surf and crest suppression — and
    // a track is an ABSENCE of cover rather than a mark painted on top of one.
    //
    // ⚠ AND IT CUTS ALL THE WAY. At 0.88 an eighth of the cover stayed in the rut, which reads as a
    // grey smear rather than as bare ground — and cutting it HERE is what makes the difference: at
    // zero the terrain comes back with its own colour and its own material, rather than with a
    // paler snow painted over the top of it.
    if (uNTrack > 0) {
      // Half this pixel's ground footprint, the same figure the far road dissolves against.
      float tfp = 0.5 * max(d * d / max(uEH * uDepth, 1e-4), d * uLAT / max(uHalfW, 1.0));
      snowW *= 1.0 - trackCut(vec2(wx, wy), tfp);
      // the sun while it is up, raking harder the lower it is; the moon at night; a faint fixed key
      // for the lamps under neither (ground.js printLight says the same in JS)
      vec3 plit = uSunElev > 0.05 ? vec3(uSunDir, 1.5 - 1.05 * min(1.0, uSunElev))
                : uMoonElev > 0.05 ? vec3(uMoonDir, 0.6) : vec3(-0.62, -0.62, 0.35);
      pm = printMark(vec2(wx, wy), tfp, plit);
    }
  }
  if (snowW > 0.001) {
    // ⚠ SNOW IS NOT WHITE, IT IS THE SKY. It is a near-perfect diffuse reflector of the whole
    // hemisphere above it, so what it hands back is what is up there — blue at noon, and the reason
    // a snowy dusk goes pink. 'uHor' is the horizon colour this shader already mixes its haze
    // toward, so the tint comes from the frame's own sky rather than from a constant somebody would
    // have to retune every time the palette moved.
    //
    // ⚠ AND THE NIGHT DIM BELOW IS LEFT TO DO ITS WORK. Snow at night is the brightest thing in the
    // frame and the temptation is to protect it from 'uNm'; it does not need protecting, because
    // 0.93 through a 0.58 dim is still three times the ground beside it. Exempting it would make a
    // snowfield glow in the dark.
    vec3 snowCol = mix(vec3(0.93, 0.95, 0.99), uHor, 0.22);
    // a boot print: packed snow is a shade greyer, and its walls catch or lose the light
    snowCol *= (1.0 - 0.13 * pm.x) * (1.0 + pm.y);
    base = mix(base, snowCol, snowW);
    tex = mix(tex, shadeW, snowW);
    // A dry sparkle, near field only, or a big even area of snow reads as paper: one cell in
    // fourteen holds a glint a centimetre across. ⚠ A DOT IN ITS CELL, NEVER THE CELL ITSELF. It
    // was whole cells at 19 a tile, sized for the raster's coarse rows, and on foot each was a
    // pale square a metre wide (scripts/shapes/groundblend.mjs holds it).
    vec2 q = vec2(gwx, gwy) * 96.0;
    if (vn2h(int(floor(q.x)), int(floor(q.y))) > 0.93) tex *= 1.0 + 0.4 * (1.0 - smoothstep(0.04, 0.06 + fpx * 96.0, length(fract(q) - 0.5))) * nearK * snowW;
    // Snow smothers the shoreline surf and the wet-sand band under it: both are specular adds that
    // belong to a wet beach, and a beach under snow is not one.
    foam *= 1.0 - snowW; cr *= 1.0 - snowW;
  }

  // The bright specular spikes fade out with distance too, exactly as the material does.
  cr *= detail; foam *= detail; gln *= detail; moon *= detail; cap *= detail;
  // ⚠ AND SO DOES THE LIT SEA'S LOBE, on the SAME ramp. The swell's amplitude is already faded by
  // 'detail', so a highlight that outlived it would sparkle on a horizon that has gone flat.
  spc *= detail;

  // The ramp to the weather's cap, eased over the whole near ground. It was clamp(1 - p * uHz, 0, cap), which in clear
  // weather went from none to all of it between 2.2 and 2.5 eye heights out: on foot, a line across every ground 4 m off.
  // This has the same middle, and the same cap at the horizon. The sea's own copies stay as they were: their p is a focal
  // length over a distance, past the near end of either ramp, so they draw no haze.
  float haze = uHazeMax * (1.0 - smoothstep(0.0, (2.0 - uHazeMax) / max(uHz, 0.05), p));
  float ih = 1.0 - haze;
  // The raster composes in 0-255 and this works in 0-1, so every constant below is its own over 255.
  // The lit sea's lobe rides in the same composite as the rest of the water's specular adds, in
  // sunlight's own colour rather than white, so a low sun lays a warm path and a high one a pale
  // one without a second table to keep in step.
  vec3 spec = vec3(cr * 55.0 + foam * 150.0 + gln * 150.0 + spc * 235.0,
                   cr * 70.0 + foam * 165.0 + gln * 132.0 + spc * 230.0,
                   cr * 90.0 + foam * 175.0 + gln * 66.0 + spc * 205.0) / 255.0;
  float capAdd = cap * 205.0 * ih * (0.45 + 0.55 * uNm) / 255.0;
  vec3 mAdd = moon * ih * vec3(120.0, 140.0, 185.0) / 255.0;
  // The land's own share of its day colour at night: the city's dark or the country's, and the lamps in it. The water,
  // the haze and the glints on it keep the sky's dim, which is what they show.
  float nightK = uNm;
  if (uLampK.w > 0.5) nightK = mix(lampGround(vec2(wx, wy), 0.0, 1.0), uNm, smoothstep(0.3, 0.7, waterW));
  float lk = nightK / max(uNm, 0.02);
  vec3 col = ((base * tex * lk + spec) * ih + uHor * haze) * uNm
           + mAdd + capAdd * vec3(1.0, 1.0, 1.06);
  // ── A CLIFF FACE (gl/ground-height.js) ──────────────────────────────────────────────────────
  // Steep ground is rock: the relief's height is the cliff, so the face is shaded here from the
  // height's own normal and given its beds, joints and scree by gl/cliff-rock.js.
  //
  // ── AND ITS SHADOW ──
  // The same height marched toward the sun, on the ground at its foot and on the face alike. Only
  // where a cliff stands within the longest shadow it could throw, so open country pays one read.
  float cliffSh = 1.0;
  vec3 cliffL = normalize(vec3(uSunDir, max(0.15, uSunElev)));
  if (uGZOn > 0.5 && uReliefOn > 0.5 && uCliffK.y > 0.0 && uSunElev > 0.05 && d < 70.0) {
    vec2 sp0 = vec2(wx, wy) + uWc;
    float run = max(length(cliffL.xy), 1e-3), rise = cliffL.z / run;
    float reach = min((uGZMax - hz) / max(rise, 1e-3), 12.0);
    if (reach > 0.05) {
      float st = 0.05, sr = pow(reach / st, 1.0 / 15.0);
      for (int i = 0; i < 17; i++) {
        vec2 ch = groundHD(sp0 + (i == 0 ? vec2(0.0) : cliffL.xy / run * st));
        if (i == 0) { if (ch.y >= reach) break; continue; }
        // The edge softens with how far the light has come past it.
        cliffSh = min(cliffSh, 0.5 + (hz + 0.012 + st * rise - ch.x) / (0.03 + st * 0.10));
        if (cliffSh <= 0.0) break;
        st *= sr;
      }
      cliffSh = smoothstep(0.0, 1.0, clamp(cliffSh, 0.0, 1.0));
      cliffSh = mix(1.0, cliffSh, uCliffK.y * smoothstep(0.05, 0.16, uSunElev) * (1.0 - smoothstep(50.0, 70.0, d)));
      col -= base * tex * lk * ih * uNm * 0.46 * (1.0 - cliffSh);
    }
  }
  // gl/mountain-light.js
  vec3 mtP = vec3(vec2(wx, wy) + uWc, hz);
  float mtS = mtSun(mtP);
  col += base * tex * ih * (mtS - 1.0) * cliffSh * lk * uNm * 0.46;
  cliffSh *= mtS;
  if (gzHit) {
    vec2 hp = vec2(wx, wy) + uWc;
    float cpx = d * uLAT / max(uHalfW, 1.0) / max(uDpr, 1.0);   // tiles a pixel, square to the eye
    float e = clamp(cpx * 1.5, 0.025, 0.12);
    vec3 hs = vec3(0.0);
    for (int i = 0; i < 3; i++) hs[i] = groundHeight(hp + (i == 1 ? vec2(e, 0.0) : i == 2 ? vec2(0.0, e) : vec2(0.0)));
    vec2 gr = (hs.yz - hs.x) / e;
    float steep = smoothstep(0.45, 0.95, length(gr));
    if (steep > 0.0) {
      vec3 nrm = normalize(vec3(-gr, 1.0));
      float lam = max(0.0, dot(nrm, cliffL)) * cliffSh;
      // The rock runs in a few thick formations, each its own red; the beds are cut inside them.
      float form = hz * 1.9 + fbm2(hp.x * 0.22, hp.y * 0.22, 2, 0.5) * 0.8;
      float fi = floor(form), ff = smoothstep(0.86, 1.0, form - fi);
      float fk = mix(vn2h(int(fi), 5), vn2h(int(fi) + 1, 5), ff);
      vec3 rock = mix(vec3(0.50, 0.245, 0.15), vec3(0.71, 0.42, 0.265), fk);
      // Scree is the same rock broken up and dusted over: greyer, and part of the ground it lies on.
      float scree = smoothstep(0.30, 0.60, nrm.z);
      rock = mix(rock, mix(vec3(0.60, 0.40, 0.29), base, 0.45), scree);
      // In ash land the rock is the volcano's, and the ash lies on it (gl/ash-cover.js).
      float ash = ashLand(hp);
      rock = mix(rock, ashRock(fk), ash);
      // A gully sees less of the sky than a buttress, and the wall's foot less than its top.
      float gul = clamp(-gzFlute(hp + gzWarp(hp)) * 7.0, 0.0, 1.0) * (1.0 - scree);
      float share = fract(hz / max(uGZK.z * uGZK.y, 1e-3));
      float sky = (0.40 + 0.12 * nrm.z) * (1.0 - 0.40 * gul) * mix(0.80, 1.0, smoothstep(0.18, 0.55, share));
      // The shade takes the sky's colour, and the sun its own.
      vec3 faceL = sky * mix(vec3(1.0), vec3(0.90, 0.98, 1.12), 0.6) + 0.86 * lam * vec3(1.05, 1.0, 0.93), face = rock * faceL;
      if (uCliffK.x > 0.0) face = cliffRock(face, vec3(hp, hz), nrm, lam > 0.02 ? cliffL : normalize(vec3(cliffL.xy * 0.4, 1.0)), cpx, uCliffK.x, 0.0);
      if (ash > 0.01) face = ashCover(face, dot(face, vec3(1.0)) / max(dot(rock * faceL, vec3(1.0)), 1e-3), faceL, vec3(hp, hz), nrm, cpx, ash, 0.0);
      col = mix(col, (face * lk * ih + uHor * haze) * uNm, steep);
    }
  }
  // Greyer as well as darker after dark, as the walls and roads are; the lights below add colour back.
  col = lampGrey(col, nightK) + base * tex * ih * mtFire(mtP, vec3(0.0, 0.0, 1.0));

  // Aerial perspective for the arid wildlands. Clear-weather haze is deliberately light, so a dry
  // plain would otherwise keep near-full saturation up to a high horizon and read as a looming
  // wall. Only bare dry land washes out: water has its own glint and turf has its own colour.
  //
  // ⚠ AND THE OPEN SEA PAST THE WINDOW WASHES OUT WITH IT, WHICH THE GATE ABOVE WOULD NOT DO. That
  // exemption is a NEAR-FIELD argument — glint and swell carry water, so washing it would flatten
  // them — and it does not survive to 60 tiles, where there is no swell left to read. It cost
  // nothing while the far field was desert everywhere, because there was no far sea for it to
  // exempt; the moment the bay ran on to the horizon it became the one visible term that treats the
  // two sides of a coastline differently, and a plain washed 60% toward the sky meeting an unwashed
  // sea IS the hard bright line down the middle of that picture. 'farSea' is zero inside the window,
  // so the bay off the end of a pier is exactly the water it has always been.
  float washW = max(dryW, farSea);
  if (washW > 0.02) {
    float lh = washW * clamp((d - 10.0) / 44.0, 0.0, 1.0) * 0.6;
    col = col * (1.0 - lh) + uHor * uNm * lh;
  }
  // The end of the display chain (see uLinIn). From here on col is light.
  if (uLinIn > 0.5) col = glassLin(col);
  // ── THE REFLECTIONS, BEFORE THE FOG ────────────────────────────────────────────────────────
  //
  // A reflection is part of the SURFACE, so it has to recede with it — put this after the fog and a
  // neon streak stays crisp on ground that has already dissolved into the horizon.
  //
  // ⚠ IT IS A SMEAR TOWARD THE VIEWER, NOT A MIRRORED IMAGE. A mirror reflection would be a second
  // copy of the light below the horizon, which is what a still puddle does; wet tarmac is a rough
  // surface, so what you actually see is the light drawn out along the line between its own ground
  // point and your eye, narrow across and long toward you. Two Gaussians in that frame, which is
  // three dot products and no square roots per light.
  //
  // ⚠ AND IT IS GATED ON pavedW, WHICH THE SHADER ALREADY HAD. Neon on wet road is the picture;
  // neon on wet grass is a bug. Nothing new is authored to get that — the LUT has carried a paved
  // weight since it was written.
  if (uWet > 0.001 && pavedW > 0.02 && uNWet > 0) {
    vec2 here = vec2(wx, wy);
    vec3 wetAdd = vec3(0.0);
    for (int i = 0; i < MAX_WET; i++) {
      if (i >= uNWet) break;
      vec2 gp = uWetP[i].xy;
      vec2 toEye = uA - gp;
      float el = length(toEye);
      if (el < 0.001) continue;
      toEye /= el;
      vec2 rel = here - gp;
      // Along the eye direction the streak is long and scales with how high the light is — a sign
      // three storeys up throws further than a kerb lamp. Across it, it is tight.
      float along = dot(rel, toEye);
      float lat = dot(rel, vec2(-toEye.y, toEye.x));
      float len = max(0.35, uWetP[i].z * 1.9);
      // Behind the light (away from the eye) there is a short stub, not nothing: a rough surface
      // scatters both ways. A quarter of the length reads right and costs one more multiply.
      float a = along >= 0.0 ? along / len : along / (len * 0.25);
      float t = lat / max(0.08, uWetR[i] * 0.10);
      float amp = exp(-a * a) * exp(-t * t);
      // And it fades with how far the light is from the patch at all, on the same reach the wall
      // wash uses, so a light that is not lighting anything does not lie on the road either.
      float reach = clamp(1.0 - el / max(0.001, uWetR[i] * 2.2), 0.0, 1.0);
      wetAdd += uWetC[i] * (amp * reach * reach);
    }
    // ⚠ SCALED BY THE NIGHT AS WELL AS BY THE WET. Signage is drawn by day too, and a pink streak
    // down a road at noon is not a reflection, it is a decal.
    col += wetAdd * (uWet * pavedW * 1.35 * clamp(uNight, 0.0, 1.0));
  }

  // ── AND THE SAME THING ON THE WATER, WHICH IS A DIFFERENT CALCULATION ───────────────────────
  //
  // ⚠ NOT THE LOOP ABOVE WITH 'pavedW' SWAPPED FOR 'waterW'. That one is two hand-fitted Gaussians
  // in the eye frame with a length somebody chose, which is a reasonable model of a rough opaque
  // surface. Water has a measured answer: how long and how wide a glitter path is IS the slope
  // distribution of the surface, and that is a function of the wind the sea is already integrating.
  // So the shape is derived and only the strength is a number here.
  if (uNeonGain > 0.001 && uNeonN > 0 && waterW > 0.02 && uNight > 0.01) {
    float wdeep = clamp((waterW - 0.5) * 2.0, 0.0, 1.0);
    vec3 neon = vec3(0.0);
    for (int i = 0; i < NEON_MAX; i++) {
      if (i >= uNeonN) break;
      vec4 L = uNeonP[i];
      float dl = length(L.xy - vec2(wx, wy)) / max(0.001, L.w);
      // Capped per light at the lamp's own colour, the mesh's rule (water.js), so the two agree.
      // A soft surface glow, as water.js draws it; no glitter streak.
      neon += uNeonC[i] * (0.18 * exp(-dl * dl * 4.0));
    }
    // ⚠ WEIGHED ON 'wdeep' AND NOT ON 'waterW', the same term the mesh uses. waterW rises across the
    // shore seam and doubles as a shoreline coordinate, so weighing on it lays neon along the wet
    // sand and into the surf band — which is a beach glowing pink rather than a harbour.
    col += neon * (wdeep * clamp(uNight, 0.0, 1.0));
  }

  // Before the fog, so a post's shadow recedes into the haze with the road it lies on.
  // the darker of the prop map and the people's fine map, never both (gl/figshadow.js)
  if (uPropOn > 0.0 || uFigOn > 0.0) {
    float shA = uPropOn > 0.0 ? propShadow(vec3(wx, wy, 0.0)) * uPropGround : 0.0;
    if (uFigOn > 0.0) shA = max(shA, figShadow(vec3(wx, wy, 0.0)) * uFigGround);
    col *= lf(1.0 - shA);
  }
  // N64 distance fog, last and uniformly over every material, so the far field recedes into the
  // sky. A squared ramp: a crisp foreground thickening into the far.
  // ⚠ ONE MIX FOR BOTH, because they are two things the light has to get through and what
  // multiplies is what gets THROUGH — see gl/fog.js. Applied separately they sum past 1 in thick
  // weather and the far field becomes a flat plate of fog colour.
  float ffd = clamp((d - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  float fw = 1.0 - (1.0 - ffd * ffd * uFogAmt) * (1.0 - heightFog(uEH, hz, d, uFogH, uFogHScale));
  // At level 2 the fog is a mix toward a colour like the haze: on display values, then decoded.
  if (fw > 0.001) col = uLinIn > 0.5 ? glassLin(glassSrgb(col) * (1.0 - fw) + uFogCol * fw) : col * (1.0 - fw) + uFogCol * fw;

  // ⚠ A SCREEN-FILLING TRIANGLE HAS ONE DEPTH, AND THE GROUND HAS A THOUSAND. Left alone this
  // would write a single constant z and the city would be entirely in front of the floor or
  // entirely behind it. 'd' here IS the camera-space forward distance — substitute wz = 0 into
  // the projection and sy - horizonY = depth * EH / f, so f = EH / p = d — which is exactly what
  // projMatrix divides by. So the real depth is recoverable, and this is that same mapping.
  // ⚠ AND IT'S THE DEPTH OF THE PIXEL'S FARTHEST SAMPLE, NOT ITS CENTRE. gl_FragDepth is one value for
  // every MSAA sample, while the road's depth is interpolated per sample, and on a ground plane a
  // sample up the pixel is farther off. Once the slope across 0.375 px passed SURF_EPS the upper samples
  // lost to the floor: past a screen row every carriageway took a green tint, and no polygon offset
  // the ground uses could reach it. Only the depth moves; everything above used the true row.
  float dz = fz;
  if (!gzHit) {
    float syD = sy - 0.5 / uDpr;
    if (uPitch != 0.0) {
      float uD = -(syD - uHorizonY) / uDepth * cos(uPitch) - sin(uPitch);
      if (uD < -1e-4) dz = uEH / -uD;
    } else if (syD > uHorizonY) dz = uEH / ((syD - uHorizonY) / uDepth);
  }
  // ⚠ THE SEA'S BED OF PAINT LIES UNDER ITS TROUGHS. The mesh (gl/water.js) dips below z = 0 in every
  // trough, and a floor at 0 there hid it, in flat patches nobody saw while both were one blue. So
  // open water's depth is the plane that much lower, seen down the same ray. It starts inside the
  // waterline's fade, where the mesh lies at 0 and would fight the floor for the pixel.
  if (uSeaRoll > 0.0001 && waterW > 0.15 && !gzHit)
    dz *= 1.0 + (1.4 * (uSeaRoll + uSeaWind + uSeaAmp) + 0.03) * clamp((waterW - 0.15) * 3.0, 0.0, 1.0) / max(uEH, 0.02);
  gl_FragDepth = clamp((uZA + uZB / max(dz, 1e-4) + 1.0) * 0.5, 0.0, 1.0);
  // The readouts are display values at every level, so at level 2 they're decoded here, which is
  // what glassOut does for them at level 1.
  if (uDebug >= 1 && uDebug <= 6) {
    vec3 dc = vec3(0.0);
    if (uDebug == 1) dc = base;
    if (uDebug == 2) dc = vec3(tex * 0.5);
    if (uDebug == 3) dc = vec3(haze * 4.0);
    if (uDebug == 4) dc = vec3(shadeW * 0.5);
    // 6 - the far field, as a map rather than as a picture: red is how far outside the window this
    // pixel sampled, green is the far-road coverage. The only way to tell "the branch never ran"
    // from "it ran and painted nothing", which are the same black screen in the finished frame.
    if (uDebug == 6) dc = vec3(clamp(fOut / 60.0, 0.0, 1.0), dbgRoad, 0.0);
    // 5 - a disc at each light's own ground point, in THIS shader's frame. The only honest way to
    // settle the frame conversion: if the discs do not sit under the lights, the conversion is wrong,
    // and every other symptom of that is a reflection sitting beside its sign, which reads as art.
    // uWetC arrives linear at level 2, so it's encoded back for the mark.
    if (uDebug == 5) {
      vec3 mark = vec3(0.04);
      for (int i = 0; i < MAX_WET; i++) {
        if (i >= uNWet) break;
        if (length(vec2(wx, wy) - uWetP[i].xy) < 0.18) mark = (uLinIn > 0.5 ? glassSrgb(uWetC[i]) : uWetC[i]) * 4.0 + vec3(0.2);
      }
      dc = clamp(mark, 0.0, 1.0);
    }
    outColor = vec4(uLinIn > 0.5 ? glassLin(dc) : dc, 1.0); return;
  }
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`, 'outColor');


// ⚠ THE SAME SIX AS THE SHADER'S `MAX_WET`, AND THEY HAVE TO AGREE. The GLSL one is inside a
// template literal and cannot be read from here, so this is the second copy — the shader would
// happily accept a longer array and silently ignore the tail, which is a reflection that is there
// on one machine and missing on another. Kept adjacent so a change to one is a visible diff on both.
const MAX_WET = 6;
// ⚠ THE SAME FORTY AS THE SHADER'S OWN MAX_TRACK, AND THEY HAVE TO AGREE — the rule MAX_WET
// above states for the same reason. The GLSL one is inside a template literal and cannot be read
// from here, so this is the second copy, kept adjacent so a change to one is a visible diff.
const MAX_TRACK_PTS = 40;
// ⚠ THE SAME SIX AS THE SHADER'S OWN 'NEON_MAX', the MAX_WET arrangement one block down.
const NEON_MAX = 6;
const NEON_P = new Float32Array(NEON_MAX * 4);
const NEON_C = new Float32Array(NEON_MAX * 3);
const EMPTY_NEON = [];
const WET_P = new Float32Array(MAX_WET * 3);
const WET_C = new Float32Array(MAX_WET * 3);
const WET_R = new Float32Array(MAX_WET);
const EMPTY_WET = [];
// Scratch for the far-road segment upload, allocated once: this is written every frame a road is
// in range, and a fresh Float32Array per frame is exactly the kind of garbage the LUT's own cache
// note exists to avoid.
const MAX_ROAD = 48;
const ROAD_SEG = new Float32Array(MAX_ROAD * 4);

// RENDER_TUNE.glNoiseTex 0: the old program, the grain's value noise as the inlined hash (VNOISE_MATH).
const FRAG_MATH = FRAG.replace('#version 300 es\n', '#version 300 es\n#define VNOISE_MATH\n');

const GROUND_TEX_UNIT = 12;   // nothing else in the floor's program is on it
const LAMP_UNIT = 5;          // nor on this
const MT_UNIT = 4;            // nor on this

export function createFloorLayer(gl, { noiseTex = true } = {}) {
  const prog = layerProgram(gl, VERT, noiseTex ? FRAG : FRAG_MATH, 'floor');
  const vnoiseLoc = noiseTex ? gl.getUniformLocation(prog, 'uVNoise') : null;

  const U = (n) => gl.getUniformLocation(prog, n);
  const PL = { propGround: U('uPropGround'), figGround: U('uFigGround') };
  for (const n of FIG_SHADOW_UNIFORMS) PL[n] = U(n);
  for (const n of PROP_SHADOW_UNIFORMS) PL[n] = U(n);
  for (const n of LAMP_GROUND_UNIFORMS) PL[n] = U(n);
  for (const n of MOUNTAIN_LIGHT_UNIFORMS) PL[n] = U(n);
  const loc = {
    EH: U('uEH'), pitch: U('uPitch'), horizonY: U('uHorizonY'), depth: U('uDepth'), cx: U('uCx'), halfW: U('uHalfW'),
    LAT: U('uLAT'), sinh: U('uSinh'), cosh: U('uCosh'), A: U('uA'), dpr: U('uDpr'), viewH: U('uViewH'), jitPx: U('uJitPx'),
    lut0: U('uLut0'), lut1: U('uLut1'), lut3: U('uLut3'), lut4: U('uLut4'), blend: U('uBlend'), gtex: U('uGTex'), gtexK: U('uGTexK'), stand: U('uStand'), mh: U('uMh'), R: U('uR'),
    wear: U('uWear'), grain: U('uGrain'), toon: U('uToon'), toonBands: U('uToonBands'), mud: U('uMud'),
    hor: U('uHor'), hz: U('uHz'), hazeMax: U('uHazeMax'), nm: U('uNm'), sheenK: U('uSheenK'),
    freq: U('uFreq'), cwarp: U('uCwarp'), shoreWet: U('uShoreWet'), shoreWash: U('uShoreWash'), shoreKinds: U('uShoreKinds'), shoreT: U('uShoreT'), landEase: U('uLandEase'), wc: U('uWc'), seamEB: U('uSeamEB'),
    hole: U('uHole'), holeN: U('uHoleN'), holeT: U('uHoleT'),
    farDirt: U('uFarDirt'), farRock: U('uFarRock'), farOn: U('uFarOn'),
    wild: U('uWild'), wildRect: U('uWildRect'), wildOn: U('uWildOn'),
    cliffK: U('uCliffK'), relief: U('uRelief'), reliefRect: U('uReliefRect'), reliefOn: U('uReliefOn'), gzOn: U('uGZOn'), gzMax: U('uGZMax'), gzFar: U('uGZFar'), gzFlat: U('uGZFlat'), gzTex: U('uGZTex'), gzRect: U('uGZRect'), gzK: U('uGZK'), gzN: U('uGZN'),
    nRoad: U('uNRoad'), roadSeg: U('uRoadSeg'), roadW: U('uRoadW'), roadNear: U('uRoadNear'), roadCol: U('uRoadCol'),
    fogAmt: U('uFogAmt'), fogNear: U('uFogNear'), fogFar: U('uFogFar'), fogCol: U('uFogCol'),
    fogH: U('uFogH'), fogHScale: U('uFogHScale'),
    t: U('uT'), seaLit: U('uSeaLit'), seaRoll: U('uSeaRoll'), seaWind: U('uSeaWind'), seaAmp: U('uSeaAmp'), foamFar: U('uFoamFar'), spread: U('uSpread'), shoal: U('uShoal'), seaRot: U('uSeaRot'), surf: U('uSurf'), bore: U('uBore'),
    sunDir: U('uSunDir'), sunElev: U('uSunElev'),
    moonDir: U('uMoonDir'), moonElev: U('uMoonElev'), night: U('uNight'),
    heliDown: U('uHeliDown'), rotor: U('uRotor'), dc: U('uDC'),
    zA: U('uZA'), zB: U('uZB'), debug: U('uDebug'),
    nWet: U('uNWet'), wetP: U('uWetP'), wetC: U('uWetC'), wetR: U('uWetR'), wet: U('uWet'),
    neonN: U('uNeonN'), neonP: U('uNeonP'), neonC: U('uNeonC'), neonGain: U('uNeonGain'),
    seaDetail: U('uSeaDetail'), seaDetailAmt: U('uSeaDetailAmt'),
   
    snow: U('uSnow'), linIn: U('uLinIn'),
    nTrack: U('uNTrack'), track: U('uTrack'), trackHalf: U('uTrackHalf'),
    trackW: U('uTrackW'), trackBox: U('uTrackBox'),
  };

  const vao = gl.createVertexArray();   // nothing bound: the triangle is synthesised from gl_VertexID
  let t0 = null, t1 = null, t2 = null, t3 = null, t4 = null, lutTag = null, lutN = 0, tW = null, wildTag = null, tR = null, reliefTag = null, tGZ = null, gzTag = null;

  function tex(unit) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  // ⚠ RE-UPLOADED ONLY WHEN THE LUT CHANGES. groundLUT already caches on (map, window centre, sun,
  // sky) and hands back the same object when nothing moved, so the tag is that object's own
  // identity plus its size — no hashing, and no texture upload on a frame that is standing still.
  function setLut(n, a0, a1, tag, a2, a3, a4) {
    if (tag != null && tag === lutTag && n === lutN) return;
    lutTag = tag; lutN = n;
    if (!t0) { t0 = tex(0); t1 = tex(1); t2 = tex(1); t3 = tex(2); t4 = tex(3); }
    // The blend plane. A caller with none has no natural ground in it, and draw() leaves uBlend at 0.
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, a4 || new Uint8Array(n * n * 4));
    // The footfall plane. A caller with none (a bench, a gate) gets bare ground, never last window's.
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t3);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, a3 || new Uint8Array(n * n * 4));
    // The seabed depth plane is the WATER layer's, not the floor's; the floor only owns it because
    // it owns the window's other two and they must be built on the same tag.
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, a2 || new Uint8Array(n * n * 4));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, a0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, a1);
  }

  function draw(s, near = NEAR) {
    if (!s || !s.lut0 || !s.n) return 0;
    // RENDER_TUNE.glLinear 2: the shader's output is already linear. Float target only (LIN.out).
    // `s.linear` is the level; world.js folds it into its copy of the floor state.
    const linIn = LIN.out > 0 && s.linear >= 2;
    gl.useProgram(prog); applyLinOut(gl, prog, linIn ? 0 : LIN.out);
    gl.uniform1f(loc.linIn, linIn ? 1 : 0);
    setLut(s.n, s.lut0, s.lut1, s.tag, s.lut2, s.lut3, s.lut4);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t3); gl.uniform1i(loc.lut3, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t4); gl.uniform1i(loc.lut4, 3);
    bindValueNoise(gl, vnoiseLoc);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t0); gl.uniform1i(loc.lut0, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t1); gl.uniform1i(loc.lut1, 1);
    // Written every frame, like every other switch here: a uniform keeps its last value.
    gl.uniform1f(loc.wear, s.wear == null ? 1 : s.wear);
    gl.uniform1f(loc.grain, s.grain == null ? 1 : s.grain);
    gl.uniform1f(loc.blend, s.lut4 && (s.blend == null || s.blend > 0) ? 1 : 0);
    // The grounds' own textures. ⚠ The unit is set whether or not they're drawn: an array sampler left on unit 0 beside
    // the LUT's 2-D one fails the draw (core/detail/detail.js). Until they're painted, the ground is as it was.
    const GT = s.gtex > 0 && s.lut4 ? groundTextures(gl) : null, gtOn = GT && GT.ready();
    gl.uniform1i(loc.gtex, GROUND_TEX_UNIT); gl.uniform1f(loc.gtexK, gtOn ? s.gtex : 0);
    gl.uniform1f(loc.stand, s.groundKit ? s.groundKit.stand : 0);
    if (gtOn) GT.bind(GROUND_TEX_UNIT);
    gl.uniform1f(loc.toon, s.toon > 0 ? Math.min(1, s.toon) : 0);
    gl.uniform1f(loc.toonBands, s.toonBands > 0 ? s.toonBands : 3);
    gl.uniform1f(loc.mud, s.mud > 0 ? Math.min(1, s.mud) : 0);
    gl.uniform1f(loc.EH, s.EH); gl.uniform1f(loc.pitch, s.pitch || 0); gl.uniform1f(loc.horizonY, s.horizonY); gl.uniform1f(loc.depth, s.depth);
    gl.uniform1f(loc.cx, s.cx); gl.uniform1f(loc.halfW, s.halfW); gl.uniform1f(loc.LAT, s.LAT);
    gl.uniform1f(loc.sinh, s.sinh); gl.uniform1f(loc.cosh, s.cosh);
    gl.uniform2f(loc.A, s.ax, s.ay);
    // RENDER_TUNE.glTaau: drawn smaller than the canvas, a device pixel of gl_FragCoord is that much more of the frame
    const sk = s.viewH > 0 ? gl.drawingBufferHeight / s.viewH : 1;
    gl.uniform1f(loc.dpr, (s.dpr || 1) * sk); gl.uniform1f(loc.viewH, s.viewH * sk);
    // NDC to device pixels over the drawing buffer, the size world.js's jitterFor was given.
    gl.uniform2f(loc.jitPx, JITTER.x * gl.drawingBufferWidth * 0.5, JITTER.y * gl.drawingBufferHeight * 0.5);
    gl.uniform1i(loc.mh, s.n); gl.uniform1f(loc.R, s.R);
    gl.uniform3f(loc.hor, s.hor[0], s.hor[1], s.hor[2]);
    gl.uniform1f(loc.hz, s.hz); gl.uniform1f(loc.hazeMax, s.hazeMax); gl.uniform1f(loc.nm, s.nm);
    gl.uniform1f(loc.sheenK, s.sheenK || 0);
    gl.uniform1f(loc.freq, s.freq); gl.uniform1f(loc.cwarp, s.cwarp); gl.uniform1f(loc.shoreWet, s.shoreWet || 0);
    // The depth plane, on unit 6 (the sea's own unit for it). With none built there's no kind of shore to draw.
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, t2); gl.uniform1i(loc.shoreT, 6); gl.uniform1f(loc.landEase, s.lut2 ? 1 : 0); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(loc.shoreWash, s.lut2 ? s.shoreWash || 0 : 0); gl.uniform1f(loc.shoreKinds, s.lut2 ? s.shoreKinds || 0 : 0);
    gl.uniform2f(loc.wc, s.wcx, s.wcy); gl.uniform1f(loc.seamEB, s.seamEB);
    // Written every frame, so a well that has closed isn't left cut out of the ground.
    const hold = s.ownHull && s.ownHull.hold, holes = hold ? [hold.box] : s.holes && s.holes.length ? s.holes.slice(0, 6) : null;   // MAX_HOLE: a lift well, or the rooms of the building you're in at street level
    gl.uniform1i(loc.holeN, holes ? holes.length : 0); gl.uniformMatrix2fv(loc.holeT, false, hold ? hold.turn : [1, 0, 0, 1]);
    if (holes) gl.uniform4fv(loc.hole, new Float32Array([].concat(...holes, ...Array.from({ length: 6 - holes.length }, () => [0, 0, 0, 0]))));
    const fd =s.farDirt || [150, 112, 72], fr = s.farRock || [150, 82, 54];
    gl.uniform3f(loc.farDirt, fd[0] / 255, fd[1] / 255, fd[2] / 255);
    gl.uniform3f(loc.farRock, fr[0] / 255, fr[1] / 255, fr[2] / 255);
    gl.uniform1f(loc.farOn, s.farOn == null ? 1 : s.farOn);
    // The wildlands texture: uploaded once (its identity is the tag), on unit 7, which nothing else
    // in this program uses. LINEAR, because it is a coarse colour field and a far pixel should not
    // show its 2-tile texels.
    const wd = s.wild;
    if (wd && wd !== wildTag) {
      wildTag = wd;
      if (!tW) tW = gl.createTexture();
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tW);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, wd.w, wd.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, wd.data);
    }
    gl.uniform1f(loc.wildOn, wd ? 1 : 0);
    if (wd) {
      gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tW); gl.uniform1i(loc.wild, 7);
      gl.uniform4f(loc.wildRect, wd.x0, wd.y0, (wd.w - 1) * wd.step, (wd.h - 1) * wd.step);
      gl.activeTexture(gl.TEXTURE0);
    }
    // The relief, the same way on unit 8: RGBA16F, which WebGL2 filters LINEAR without an extension,
    // so the shader's bilinear read is the JS planes' bilinear read and the window edge has no seam.
    const rd = s.relief;
    if (rd && rd !== reliefTag) {
      reliefTag = rd;
      if (!tR) tR = gl.createTexture();
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, tR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, rd.w, rd.h, 0, gl.RGBA, gl.FLOAT, rd.data);
    }
    gl.uniform1f(loc.reliefOn, rd ? 1 : 0);
    const hd = s.groundZ && rd ? s.height : null;
    gl.uniform1f(loc.gzOn, hd ? 1 : 0);
    // The height planes on unit 13 (gl/ground-height.js).
    if (hd && hd !== gzTag) { gzTag = hd; tGZ = uploadGroundHeight(gl, tGZ, hd, 13); }
    bindGroundHeight(gl, loc, 13, tGZ, hd, s.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniform1f(loc.gzMax, hd ? hd.rMax * (s.gzK ? s.gzK.cliff : 1) + Math.max(0, hd.gMax) * (s.gzK ? s.gzK.gentle : 1) + 0.01 : 0);
    gl.uniform1f(loc.gzFar, s.gzFar || 260);
    gl.uniform1f(loc.gzFlat, Number.isFinite(s.gzFlat) ? s.gzFlat : 0);
    gl.uniform1i(loc.gzN, s.gzSteps || 80);
    gl.uniform2f(loc.cliffK, s.rock ? s.rock.k : 0, s.rock ? s.rock.shadow : 0);
    if (rd) {
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, tR); gl.uniform1i(loc.relief, 8);
      gl.uniform4f(loc.reliefRect, rd.x0, rd.y0, (rd.w - 1) * rd.step, (rd.h - 1) * rd.step);
      gl.activeTexture(gl.TEXTURE0);
    }
    // ⚠ WRITTEN EVERY FRAME, INCLUDING THE FRAMES WITH NO ROAD — the same rule the wet-reflection
    // lights below follow. A uniform holds its last value, so a pass that only set these when it had
    // a road would leave the last highway painted across the desert after you flew off the end of it.
    const rs = s.roadSegs, nr = rs ? Math.min(MAX_ROAD, rs.length / 4) : 0;
    gl.uniform1i(loc.nRoad, nr);
    bindSeaDetail(gl, loc.seaDetail, loc.seaDetailAmt, s.seaDetail == null ? SEA_DETAIL_AMT : s.seaDetail);
    gl.uniform1f(loc.roadW, nr ? (s.roadW || 0) : 0); gl.uniform1f(loc.roadNear, nr ? (s.roadNear || 0) : 0);
    if (nr) {
      ROAD_SEG.set(rs.subarray ? rs.subarray(0, nr * 4) : rs.slice(0, nr * 4));
      gl.uniform4fv(loc.roadSeg, ROAD_SEG.subarray(0, nr * 4));
      const rc = s.roadCol || [111, 92, 56];
      gl.uniform3f(loc.roadCol, rc[0] / 255, rc[1] / 255, rc[2] / 255);
    }
    gl.uniform1f(loc.fogAmt, s.fogAmt || 0);
    gl.uniform1f(loc.fogH, s.fogH || 0);
    gl.uniform1f(loc.fogHScale, s.fogHScale > 0 ? s.fogHScale : 0.5);
    gl.uniform1f(loc.fogNear, s.fogNear == null ? 6 : s.fogNear);
    gl.uniform1f(loc.fogFar, s.fogFar == null ? 34 : s.fogFar);
    const fc = s.fogCol || [0, 0, 0];
    gl.uniform3f(loc.fogCol, fc[0], fc[1], fc[2]);
    gl.uniform1f(loc.t, s.t || 0);
    // ⚠ WRITTEN EVERY FRAME, INCLUDING THE FRAMES OVER DRY LAND — same rule as the road segments,
    // the snow and the wet lights below. A uniform holds its last value, so a sea state written
    // only when there is water in the window leaves the last gale on the sea for the session.
    gl.uniform1f(loc.seaLit, s.seaLit == null ? 0 : s.seaLit);
    gl.uniform1f(loc.seaRoll, s.seaRoll || 0);
    gl.uniform1f(loc.seaWind, s.seaWind || 0);
    gl.uniform1f(loc.seaAmp, s.seaAmp == null ? 0.02 : s.seaAmp);
    gl.uniform1f(loc.foamFar, s.seaFoamFar == null ? -1 : s.seaFoamFar);
    gl.uniform1f(loc.spread, s.seaSpread == null ? 0 : s.seaSpread);
    gl.uniform1f(loc.shoal, s.seaShoal == null ? 0 : s.seaShoal);
    const rot = s.seaRot || [1, 0];
    gl.uniform2f(loc.seaRot, rot[0], rot[1]);
    gl.uniform1f(loc.surf, s.seaSurf == null ? 0 : s.seaSurf);
    gl.uniform1f(loc.bore, s.seaBore || 0);
    const sd = s.sunDir || [0, 0], md = s.moonDir || [0, 0];
    gl.uniform2f(loc.sunDir, sd[0], sd[1]); gl.uniform1f(loc.sunElev, s.sunElev || 0);
    gl.uniform2f(loc.moonDir, md[0], md[1]); gl.uniform1f(loc.moonElev, s.moonElev || 0);
    gl.uniform1f(loc.night, s.night || 0);
    gl.uniform1f(loc.heliDown, s.heliDown || 0); gl.uniform1f(loc.rotor, s.rotor || 0);
    gl.uniform2f(loc.dc, s.dcx || 0, s.dcy || 0);
    gl.uniform1i(loc.debug, s.debug | 0);
    // ⚠ WRITTEN EVERY FRAME, INCLUDING THE FRAMES WITH NO SNOW — the rule the road segments and
    // the wet lights below both carry, and the one a new uniform is likeliest to be added without.
    // A uniform holds its last value, so a pass that only set this when it had snow would leave the
    // whole world white for the rest of the session after one blizzard thawed.
    gl.uniform1f(loc.snow, s.snow || 0);
    // ⚠ WRITTEN EVERY FRAME, INCLUDING THE FRAMES WITH NO TRACKS. A uniform holds its last value,
    // so a pass that set these only when it had a path would leave the last one carved into the
    // snow for the rest of the session — the rule the road segments and the wet lights carry.
    {
      const tk = s.tracks;
      const tn = tk && tk.pts ? Math.min(MAX_TRACK_PTS, tk.n | 0) : 0;
      gl.uniform1i(loc.nTrack, tn);
      if (tn > 0) {
        gl.uniform4fv(loc.track, tk.pts.subarray(0, tn * 4));
        gl.uniform1f(loc.trackHalf, tk.half); gl.uniform1f(loc.trackW, tk.w);
        gl.uniform4f(loc.trackBox, tk.box[0], tk.box[1], tk.box[2], tk.box[3]);
      }
    }
    // ⚠ WRITTEN EVERY FRAME, INCLUDING THE FRAMES WITH NO REFLECTION. A uniform holds its last
    // value, so a pass that only set these when it had lights would leave yesterday's streaks on
    // the road after the signs went out — the same rule the sun strength above it follows.
    const wl = (s.wet > 0 ? s.wetLights : null) || EMPTY_WET;
    const nw = Math.min(MAX_WET, wl.length);
    gl.uniform1f(loc.wet, nw ? (s.wet || 0) : 0);
    gl.uniform1i(loc.nWet, nw);
    if (nw) {
      for (let i = 0; i < nw; i++) {
        const L = wl[i];
        WET_P[i * 3] = L.p[0]; WET_P[i * 3 + 1] = L.p[1]; WET_P[i * 3 + 2] = L.p[2];
        // Light added to light, so linear at level 2, as the city decodes its own (context.js).
        const wc = linIn ? linRgb(L.rgb) : L.rgb;
        WET_C[i * 3] = wc[0]; WET_C[i * 3 + 1] = wc[1]; WET_C[i * 3 + 2] = wc[2];
        WET_R[i] = L.r;
      }
      gl.uniform3fv(loc.wetP, WET_P.subarray(0, nw * 3));
      gl.uniform3fv(loc.wetC, WET_C.subarray(0, nw * 3));
      gl.uniform1fv(loc.wetR, WET_R.subarray(0, nw));
    }
    // ── THE LIGHTS ON THE WATER ───────────────────────────────────────────────────────────────
    //
    // ⚠ 'seaLights', NOT 'wetLights'. world.js nulls the wet list for the floor on purpose — every
    // surface that term is gated to is repainted opaquely by GROUND_FULL a moment later — and none
    // of that is true of water, which nothing repaints.
    const nl = (s.seaNeon > 0 ? s.seaLights : null) || EMPTY_NEON;
    const nn = Math.min(NEON_MAX, nl.length);
    for (let i = 0; i < nn; i++) {
      const L = nl[i];
      NEON_P[i * 4] = L.p[0]; NEON_P[i * 4 + 1] = L.p[1]; NEON_P[i * 4 + 2] = L.p[2]; NEON_P[i * 4 + 3] = L.r;
      // ⚠ 'rgbRaw', NEVER 'rgb' — see the same ⚠ in water.js and in ground.js. 'rgb' is the colour
      // as a WALL WASH, scaled by that term's gain and by the night, and it is flatly zero whenever
      // the wash is off: a reflection reading it measures 0.000% at every gain.
      const c = linIn ? linRgb(L.rgbRaw || L.rgb) : (L.rgbRaw || L.rgb);
      NEON_C[i * 3] = c[0]; NEON_C[i * 3 + 1] = c[1]; NEON_C[i * 3 + 2] = c[2];
    }
    gl.uniform1i(loc.neonN, nn);
    if (nn > 0) { gl.uniform4fv(loc.neonP, NEON_P); gl.uniform3fv(loc.neonC, NEON_C); }
    gl.uniform1f(loc.neonGain, nn > 0 ? (s.seaNeon || 0) : 0);

    const zr = zRow(near);
    gl.uniform1f(loc.zA, zr[0]);
    gl.uniform1f(loc.zB, zr[1]);
    // ⚠ THE FLOOR IS DRAWN AFTER THE MASS AND IT WRITES DEPTH. Everything else in this pass — the
    // road, the scatter, the shadows — stands ON it, so a surface behind a building has to lose to
    // it. See the ordering note in world.js for why it cannot simply be drawn first.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    // Unit 9, clear of the LUTs (0-2) and the wild map (7). Every draw, on or off.
    bindPropShadow(gl, PL, 9, s.prop || null);
    gl.uniform1f(PL.propGround, s.prop ? s.prop.ground : 0);
    // Unit 10, past the prop map's 9. Every draw, on or off.
    bindFigShadow(gl, PL, 10, s.fig || null);
    if (PL.figGround) gl.uniform1f(PL.figGround, s.fig ? s.fig.ground : 0);
    bindLampGround(gl, PL, LAMP_UNIT, s.lampGround);
    bindMountainLight(gl, PL, MT_UNIT, s.volcano ? s.volcano.light : null);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    // Other programs use this unit for other things (the atlas's night page), so the array isn't left on it.
    if (gtOn) { gl.activeTexture(gl.TEXTURE0 + GROUND_TEX_UNIT); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); gl.activeTexture(gl.TEXTURE0); }
    gl.enable(gl.BLEND);
    return 1;
  }

  // ⚠ THE WATER MESH READS THE SAME LUT, RATHER THAN BEING HANDED A SECOND ONE. gl/water.js needs
  // waterness to know where the sea is and how far it has shoaled, and a second upload of the same
  // bytes is a second answer to 'where is the coast' that would drift the moment either changed.
  // It is exposed rather than passed because the floor owns the upload and the mesh draws after it.
  // ⚠ BOTH PLANES, because the water mesh needs the SHELTER in uLut1.a as well as the waterness in
  // uLut0.a — and a getter that hands over only the first is a mesh that samples shelter from the
  // tile COLOUR, which is a number between 0 and 1 that varies plausibly and is not shelter.
  return { draw, noiseTex, dispose() { gl.deleteProgram(prog); }, get lut() { return t0 ? { tex: t0, tex1: t1, tex2: t2, tex3: t3, tex4: t4, mh: lutN } : null; } };
}

declareProgram(VERT, FRAG);
