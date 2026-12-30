// THE SOLIDS THE FRAME DRAWS ITSELF: THE VEHICLE YOU ARE IN, AND THE DEPOT SHED.
// A flat-shaded triangle soup that writes depth and isn't culled. The rig used to be drawn by
// 'model-raster.js' onto the 2-D canvas after the GL blit, so it showed through buildings and
// couldn't appear in a puddle (the reflection pass shows only what's in its buffer).
// ⚠ TWO CLIENTS, SO IT ISN'T CALLED 'ownship'. The depot shed is drawn at a fixed size by its own
// function, so it's in MASS_EXCEPT and was painted after compositing ('depot shows thru buildings').
// ⚠ THE SHED CAN'T GO IN THE MASS: its roller door opens as a truck approaches and its palette
// flips inside/outside with the eye. Both are per-frame, and the mass buffer is cached per map
// window. Here it's a few hundred triangles a frame, as for the rig.
// ⚠ IT PORTS NO GEOMETRY AND NO SHADING. Each face already carries 'wv' (world vertices) and 'rv'
// (the rasteriser's colour from baked 'sh', livery finish and sun); see the note over 'rv' in
// windshield.js. This layer only projects.
// ⚠ SHADING STAYS ON THE CPU: a shader here would be a second lighting model drifting from the
// canvas one (the failure the ⚠ over 'rv' names), for a few hundred faces.
// ⚠ NO FACE CULLING: a face with no 'cen' is a free sheet visible from both sides, and the mirror
// pass flips winding by reflecting about z.
// ⚠ UPLOAD ONCE, DRAW TWICE: the reflection pass runs before the main one (see the prepass note in
// world.js), so the buffer is filled before either. That's why upload and draw are separate calls.
import { REFL_REPROJ_GLSL, bindReflReproj } from './mirror.js';
import { viewProjMatrix, eyePos } from './camera.js';
const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
import { makeVertexStream, makePagedStream } from './stream.js';
import { makeStreamTape, playTape, handCaptureId, handCapture } from './stream-tape.js';
import { STALE_HIT, RETAIN_TUNE, retainNow, tooOld } from './retain.js';
import { declareProgram, layerProgram, layerProgramAsync, compileShader } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { LIGHTGRID_GLSL, LIGHTGRID_UNIFORMS, bindNoLightGrid } from './lightgrid.js';
import { LAMP_SPEC_GLSL } from './core/glsl/lampspec.js';
import { lampGlsl, bindLampGround } from './lamp-ground.js';
import { TOON_GLSL, TOON_INK_GLSL, TOON_INK_UNIFORMS, bindToonInk } from './toon.js';
import { COMIC, COMIC_LIGHT_GLSL } from './comic-light.js';
import { vehicleLightOf, cabinComicOf } from './house-style.js';

const INK_UNIT = 27;   // the ink lines' texture (gl/toon.js); clear of the cabin's 6 and 7 and the light grid's 8..10
const KIT_SUN_UNIT = 19, KIT_SUN_N_UNIT = 16;   // and its near cascade (uKSunNT) on 16, which no other layer uses   // the city's sun map for the marks (uKSunT); no other layer uses 19
const KIT_FIG_UNIT = 30;   // the people near you on their fine map (uFigMap, gl/figshadow.js); no other layer uses 30
const KIT_REFL_UNIT = 18;   // the street's reflection buffer, for the kit's puddles (uKitReflT); no other layer uses 18
const LAMP_UNIT = 13;   // the night on the ground (gl/lamp-ground.js), for the street kit
const ENV_UNIT = 20, PROBE_UNIT = 21;   // the sky cube (uEnvCube) and the own ship's street probe (uProbe): cube units of their own
const SHIP_LIGHT_DEFAULT = [0.55, 0.95, 0.45];   // windshield.js shipLightOf
const STRIDE = 15;
// `__solidsCull = false` in the console turns the retained groups' view cull off, to compare.
const RENDER_CULL = { get on() { return globalThis.__solidsCull !== false; } };
const RETAIN_COPY = { get on() { return globalThis.__retainCopy !== false; } };   // see retain's full rebuild
// `globalThis.__solidsTape = true` sends the solids' writes through a tape and plays it at once (gl/stream-tape.js,
// glass-120.md phase 5 step 5): the hand-over a build on another thread will make, checked on one thread.
const TAPE = { get on() { return globalThis.__solidsTape === true; } };
// `globalThis.__solidsTapeMs = { play: 0, floats: 0, n: 0 }` sums the time the tapes took to play (what the render thread
// will pay) and the floats they carried
function tapePlay(tape, stream) {
  const T = globalThis.__solidsTapeMs, t0 = T ? performance.now() : 0;
  playTape(tape.ops, stream);
  if (T) { T.play += performance.now() - t0; T.floats += tape.floats; T.n++; }
  // and into the bench's per-frame rows as `gl.tapePlay` (gl/world.js times its methods under window.__glPT)
  const PT = globalThis.window && globalThis.window.__glPT;
  if (PT && T) PT.tapePlay = (PT.tapePlay || 0) + performance.now() - t0;
}
const GROUP_ID = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);   // uGroupM for everything not placed   // pos3, colour3, alpha1, normal3, metal1, local3, tex1
// ── THE CABIN VARIANT ────────────────────────────────────────────────────────
// The interior layer is this layer with CABIN defined: 24 more floats a vertex, and the cockpit's
// light model run per pixel in the cab's own frame (vLocal, metres about the eye, y forward, z up).
// The per-face record is `q.cab`, built by pushInteriorShell (windshield.js cabGpuParams):
//   0-2  normal (cab frame)        3-6  k, emis, mat spec, mat pow
//   7-10 kind, spec, pow, coat     kind: -1 passthrough (glass, panes), 0 surface, 1 metal ramp, 2 lacquer
//   11-14 envK (-1 = no env), glint, hash, sun shine on    15-17 ramp dark  18-20 ramp bright  21-23 metal albedo
// The frame's light arrives as uniforms (`light` on upload), including a sun shadow map of the room.
const CAB = 24;
// Seven more a vertex, for the painted materials (RENDER_TUNE.cabDetail): where the point is with its part at rest, which
// is what the grain is laid on so it turns with a wheel rather than sliding over it, and on a box's face how far the
// point is from each of its four edges (metres), so an edge can be rounded, worn and stitched. NO_EDGE is no box.
const CABX = 7, NO_EDGE = 9;
const CAB_NONE = new Float32Array(CAB); CAB_NONE[7] = -1;
// One vertex into `d` at `o`; returns the next offset. `C` is the cabin record, or null on a layer
// without one. Module level, with the buffer passed in, so every write is to a local typed array.
// `PUT_X`, `PUT_Y` move the point as it's written: a retained group's window centre less the anchor
// (retainWorld, in `retain`). 0 everywhere else, and adding 0 is exact.
let PUT_X = 0, PUT_Y = 0;
// ⚠ THE QUAD'S COLOUR, ALPHA AND METAL CODE COME IN `PV`, NOT AS ARGUMENTS (2026-12-05). They're doubles, and a double
// handed to a call V8 doesn't inline is boxed: five heap numbers a vertex, the largest single allocation in the solids
// pass off a balcony. writeQuad sets them once per record.
const PV = new Float64Array(5), EDGE_WH = new Float64Array(2);
// A vehicle's face (`veh` on the record, drawAircraftModel) rides on its texture code, this much up: the shader peels it
// off into vVeh, so the comic look can leave a vehicle's shading alone (house-style.js HOUSE.vehicleShade). Marks' codes
// are negative and never carry it; every other code is under 64.
const VEH_TEX = 256;
// `n1`: this corner's own rounded normal in the cab's frame (windshield.js roundCabin); `R`, `E`: CABX's two.
function putVertex(d, o, v, nn, L, tx, C, n1, R, E, ei) {
  d[o] = v[0] + PUT_X; d[o + 1] = v[1] + PUT_Y; d[o + 2] = v[2];
  d[o + 3] = PV[0]; d[o + 4] = PV[1]; d[o + 5] = PV[2];
  d[o + 6] = PV[3];
  // A quad with no normal writes (0,0,0), which the shader reads as "not lit by the world": the cab,
  // the shed and every caller that never asked. `amb` (an aircraft's painted faces) asks.
  if (nn) { d[o + 7] = nn[0]; d[o + 8] = nn[1]; d[o + 9] = nn[2]; } else { d[o + 7] = 0; d[o + 8] = 0; d[o + 9] = 0; }
  d[o + 10] = PV[4];
  if (L) { d[o + 11] = L[0]; d[o + 12] = L[1]; d[o + 13] = L[2]; d[o + 14] = tx; }
  // A face with no local point has no texture to draw, so its code is 0, except a mark's: those codes
  // are negative and are what the shader shades it by (marksGPU), with nothing to sample.
  // ...and a vehicle's flag (VEH_TEX) is kept with no texture under it, so the shader still knows the face is one.
  else { d[o + 11] = 0; d[o + 12] = 0; d[o + 13] = 0; d[o + 14] = tx < 0 ? tx : tx >= VEH_TEX ? VEH_TEX : 0; }
  if (!C) return o + STRIDE;
  for (let i = 0; i < CAB; i++) d[o + STRIDE + i] = C[i];
  o += STRIDE;
  if (n1) { d[o] = n1[0]; d[o + 1] = n1[1]; d[o + 2] = n1[2]; }
  o += CAB;
  if (R) { d[o] = R[0]; d[o + 1] = R[1]; d[o + 2] = R[2]; } else { d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2]; }
  if (E) {
    // a rectangle's corners in order: along its first side by EDGE_W, up its second by EDGE_H
    const a = ei === 1 || ei === 2, b = ei > 1;
    d[o + 3] = a ? EDGE_WH[0] : 0; d[o + 4] = a ? 0 : EDGE_WH[0]; d[o + 5] = b ? EDGE_WH[1] : 0; d[o + 6] = b ? 0 : EDGE_WH[1];
  } else { d[o + 3] = NO_EDGE; d[o + 4] = NO_EDGE; d[o + 5] = NO_EDGE; d[o + 6] = NO_EDGE; }
  return o + CABX;
}
// ⚠ `local` IS THE COCKPIT'S OWN FRAME, IN METRES, and it is what the surface textures are drawn
// in. `aPos` is where the face is in the WORLD, which moves with the aircraft, so grain sampled
// off it would crawl across the dash every frame the aircraft moved. Only interior faces carry it;
// everything else passes 0 for `tex` and the texture block is skipped.

import { CABIN_MAT_GLSL, cabinMatTable } from './core/glsl/cabin-material.js';
import { cabinTextures } from './core/detail/cabin-textures.js';
import { detailTextures, DETAIL_UNIT } from './core/detail/detail.js';
import { STREET_GLSL } from './core/glsl/street.js';
import { STUFF_GLSL } from './core/glsl/stuff.js';
const CAB_DET_UNIT = 24;   // the cabin's own program only, bound every draw it reads it
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { FIG_SHADOW_GLSL, FIG_SHADOW_UNIFORMS, bindFigShadow } from './figshadow.js';
const VERT = `#version 300 es
in vec3 aPos;
in vec3 aColor;
in float aAlpha;
in vec3 aNormal;
in float aMetal;
in vec3 aLocal;
in float aTex;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uNScale;
// The own ship's layer: its model matrix scales height unevenly (CONTACT_VS), so its normals take
// the inverse-transpose rather than mat3(uModel). Every draw sets uNMatOn; see setShip.
uniform mat3 uNMat;
uniform float uNMatOn;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
uniform float uWaterZ;
uniform float uWaterT;
// The street kit's haze band (kitFade in upload): x, y the ground direction ahead, z the far edge less
// the eye's own distance along it, w the world blend. (0, 0, 1e9, 1) is off, and multiplies by exactly 1.
uniform vec4 uKitFade;
// The retained groups' shift into the window's frame: the anchor less this window's centre
// (retainWorld, in 'retain'). (0, 0) for the stream and for every layer but the world's.
uniform vec2 uRetShift;
// A retained group's own placement (bayGroup's 'xf'): a rigid part kept once at rest and moved here, in the window's
// frame, by a matrix the CPU works out from the clock. The identity for everything else.
uniform mat4 uGroupM;
// The ground's height (gl/ground-height.js, RENDER_TUNE.groundZ): a vehicle, a hoodoo or a boulder in the
// wildlands stands on it, each vertex lifted by the ground under it, so a rig on a slope pitches with it.
// Off (0) for the own ship, which windshield.js lifts by its centre, and for the cabin.
uniform vec2 uGzWc;
uniform float uGzOn;
${GROUND_HEIGHT_GLSL}
// ⚠ CENTROID, BECAUSE OF MSAA. With multisampling a pixel a triangle only partly covers is shaded
// ONCE, at the pixel centre, even when that centre lies outside the triangle, and every varying is
// EXTRAPOLATED to it. On a thin part at a low resolution-dial step (the Drake's minigun at 54%)
// the extrapolated normal and position went wild, and the metal reflection turned the gun into a
// square patch of sky. Centroid samples inside the covered part of the pixel instead.
centroid out vec3 vColor;
out float vFog;
centroid out float vAlpha;
centroid out vec3 vPos;
centroid out vec3 vN;
centroid out vec3 vNL;   // the normal as uploaded: in the own ship's frame, the frame vLocal is in
centroid out float vMetal;
centroid out vec3 vLocal;
flat out int vTex;
flat out float vVeh;
#ifdef CABIN
in vec3 aCN; in vec4 aCA; in vec4 aCB; in vec4 aCC; in vec3 aR0; in vec3 aR1; in vec3 aMA;
in vec3 aRP; in vec4 aED; centroid out vec3 vRP; centroid out vec4 vED;
centroid out vec3 vCN; flat out vec4 vCA; flat out vec4 vCB; flat out vec4 vCC; flat out vec3 vR0; flat out vec3 vR1; flat out vec3 vMA;
// The seat's attitude (seatAttitude in windshield.js), applied to the cab-local point before the
// model matrix: look yaw, the anisotropic roll and the screen shear on points ahead of the eye.
// x,y = cos/sin look yaw, z,w = cos/sin roll; B = D/FL, FL/D, shear r/f, shear u/f. Off = identity.
uniform vec4 uAttA; uniform vec4 uAttB; uniform float uAttOn;
vec3 seatAtt(vec3 q) {
  if (uAttOn < 0.5) return q;
  float cy = uAttA.x, sy = uAttA.y, cb = uAttA.z, sb = uAttA.w;
  float f = q.y * cy + q.x * sy, r = q.x * cy - q.y * sy, u = q.z;
  float r2 = r * cb + uAttB.x * u * sb, u2 = u * cb - uAttB.y * r * sb;
  if (f > 0.0) { r2 += uAttB.z * f; u2 -= uAttB.w * f; }
  return vec3(r2 * cy + f * sy, f * cy - r2 * sy, u2);
}
#else
vec3 seatAtt(vec3 q) { return q; }
#endif
void main() {
  // uModel is the identity for every layer but the cab interior (see upload), and multiplying by an
  // exact identity is exact, so the other layers compute what they always did.
  vec4 wp = uModel * vec4(seatAtt(aPos), 1.0);
  wp.xy += uRetShift;
  wp = uGroupM * wp;
  if (uGzOn > 0.5) wp.z += groundHeight(wp.xy + uGzWc);
  // Under the surface the outline wavers, as anything seen through moving water does. Only below
  // uWaterZ, which is far under the world unless a hull is afloat, so every other solid is untouched.
  float wdz = uWaterZ - wp.z;
  if (wdz > 0.0) {
    float k = min(1.0, wdz / 0.008) * 0.0016;
    wp.xy += k * vec2(sin(wp.z * 520.0 + wp.y * 90.0 + uWaterT * 2.4), cos(wp.z * 470.0 + wp.x * 80.0 + uWaterT * 2.0));
  }
  vec4 clip = uViewProj * wp;
  gl_Position = clip;
  vColor = aColor;
  vAlpha = aAlpha * clamp((uKitFade.z - dot(wp.xy, uKitFade.xy)) / 5.0, 0.0, 1.0) * uKitFade.w;
  vPos = wp.xyz; vN = mat3(uGroupM) * (uNMatOn > 0.5 ? uNMat * aNormal : mat3(uModel) * aNormal * uNScale); vMetal = aMetal;
  // floor, not a cast: a cast rounds toward zero, and the marks' codes are negative (see the marks in
  // the fragment shader). For every code of 0 or more the two are the same number.
  vLocal = aLocal; vNL = aNormal; vVeh = aTex > 255.5 ? 1.0 : 0.0; vTex = int(floor(aTex - 256.0 * vVeh + 0.5));
#ifdef CABIN
  vRP = aRP; vED = aED;
  vCN = aCN; vCA = aCA; vCB = aCB; vCC = aCC; vR0 = aR0; vR1 = aR1; vMA = aMA;
#endif
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;

// The fog is the only thing done here, and it is done because the rest of the frame does it: a rig
// seen from a long way off in a chase camera has to recede into the same haze wall the city does.
// At the distance an own ship is actually drawn from it is worth nothing, and it costs nothing.
// ⚠ THREE PROGRAMS OUT OF ONE SOURCE, each with only what its faces can carry (2026-12-22). It was one
// program for the world and every vehicle, 15 s to compile through Direct3D and nearly all of it blocks the face in
// hand never took: with them out it was under 1 s. So a block is compiled in only where a face can reach it:
//   WORLD     the marks (-2 to -7), copper (12): no surface textures, no hull, no show coats
//   VEHICLE   the surface textures and their relief, a boat's hull (11), the show coats (fin)
//   CABIN     the surface textures and the cockpit's glass (10)
// A face sent to the wrong one draws as plain paint and nothing says so: scripts/gl/solids-split.mjs checks what the
// world's and the vehicles' records carry against this.
const FRAG = linearOut(`#version 300 es
#if !defined(CABIN) && !defined(VEHICLE)
#define WORLD
#endif
precision highp float;
centroid in vec3 vColor;
in float vFog;
centroid in float vAlpha;
centroid in vec3 vPos;
centroid in vec3 vN;
centroid in vec3 vNL;
centroid in float vMetal;
centroid in vec3 vLocal;
flat in int vTex;
flat in float vVeh;
uniform vec3 uFog;
uniform vec3 uEye;
uniform vec3 uSkyHor;
uniform vec3 uSkyTop;
uniform float uNight;
uniform vec3 uSun;
uniform float uSunK;
uniform float uWaterZ;
uniform float uWaterT;
uniform float uUnder;   // 0..1, how far under the eye is: the cockpit seen from inside the sea
uniform float uUnderD;  // metres of water over the eye: caustics fade and blur with it
uniform vec3 uLmSun;    // the own ship's sun term (setShip); off on every other draw
uniform float uLmOn;
uniform float uLmK;
uniform vec3 uLmL;      // the ship's own light: shade-side floor, sun share, wrap (shipLightOf in windshield.js)
// The marks' frame (RENDER_TUNE.marksGPU, 'menv' on their faces): makeShade's light and statueShade's,
// night, wet, makeShade's sun share, whether the statue has a sun to glint; the statue's sky and ground.
uniform vec3 uMarkL; uniform vec3 uMarkL2; uniform vec4 uMarkP;
uniform vec3 uMarkHor; uniform vec3 uMarkTop; uniform vec3 uMarkG;
uniform vec2 uMarkN;      // the share of a mark's ambient the night leaves it, and its lamp pool's gain
// The street kit's wet look (RENDER_TUNE.kitWet): the map window's centre in world tiles, so a puddle
// stays on its bit of lane as the window recentres, and the gain (0 is the kit as it was).
uniform vec4 uMarkW;
// The street's reflection buffer for the kit's puddles (draw's 'kitRefl', the main pass only): xy the canvas in
// pixels, z its strength (0 is off, the puddles as they were), w how hard it's raining now (the rings); uKitT the
// frame's clock in seconds.
uniform sampler2D uKitReflT; uniform vec4 uKitRefl; uniform float uKitT;
${REFL_REPROJ_GLSL}
const float KIT_RAIN_CELL = 0.0224;   // tiles: about 40 cm of puddle to each drop (as gl/ground.js RAIN_CELL)
// The city's sun map for the marks (draw's 'kitSun': context.js worldSun, the walls' far cascade): the street kit's lane
// and walkways in the shadows of the buildings over them. The ground's shadow hulls are drawn under the kit and hidden
// by it, so until this a kit street had no building shadow on it at all. x on, y the map's texel, z its bias.
uniform highp sampler2D uKSunT; uniform mat4 uKSunVP; uniform vec3 uKSun;
// and the near cascade (context.js nearFrame), the tiles round the eye at a finer texel, taking over where it covers so
// the shadow on the walkway at your feet isn't the far map's blocks. x on, y texel, z bias, as uKSun.
uniform highp sampler2D uKSunNT; uniform mat4 uKSunNVP; uniform vec3 uKSunN;
// One bilinear percentage-closer tap: the 2 by 2 texels round 'uv' compared with 'r' and blended by where 'uv' falls
// between their centres ('t' the texel). 1 lit, 0 in shadow.
float kitPcf(highp sampler2D m, vec2 uv, float r, float t) {
  vec2 st = uv / t - 0.5, f = fract(st), b = (floor(st) + 0.5) * t;
  float a = step(r, textureLod(m, b, 0.0).r), c = step(r, textureLod(m, b + vec2(t, 0.0), 0.0).r);
  float d = step(r, textureLod(m, b + vec2(0.0, t), 0.0).r), e = step(r, textureLod(m, b + vec2(t, t), 0.0).r);
  return mix(mix(a, c, f.x), mix(d, e, f.x), f.y);
}
float kitSunMap(highp sampler2D m, mat4 vp, vec3 k, vec3 wp, out float cover) {
  vec3 p = (vp * vec4(wp, 1.0)).xyz * 0.5 + 0.5;
  // outside the map's box is lit, never shadowed (as context.js sunShadow); the taps stay unconditional
  float inside = (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) ? 0.0 : 1.0;
  vec2 e = min(p.xy, 1.0 - p.xy);
  cover = clamp(min(e.x, e.y) * 10.0, 0.0, 1.0) * inside;
  vec2 uv = clamp(p.xy, 0.0, 1.0);
  float r = clamp(p.z - k.z * 2.0, 0.0, 1.0), t = k.y;
  // ⚠ BILINEAR PCF, FOUR OF THEM OVER A TEXEL AND A HALF. The lane is seen nearly flat and close, so one texel of the
  // near map (about 10 cm) covers 20 to 40 pixels of walkway, and any sum of hard taps, four or eight, drew the shadow's
  // edge as a staircase of those texels. Each tap here compares the 2 by 2 texels round it and blends the four answers
  // by where it falls between them, so the edge is a ramp across a texel rather than a step.
  float s = kitPcf(m, uv + vec2(-0.75, -0.75) * t, r, t) + kitPcf(m, uv + vec2(0.75, -0.75) * t, r, t)
          + kitPcf(m, uv + vec2(-0.75, 0.75) * t, r, t) + kitPcf(m, uv + vec2(0.75, 0.75) * t, r, t);
  return 1.0 - (1.0 - s * 0.25) * inside;
}
// The people near you (gl/figshadow.js): their bodies' shadows on the lane and walkways, which the city's map can't hold.
uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn; uniform float uFigTexel; uniform float uFigBias;
${FIG_SHADOW_GLSL}
float kitSunVis(vec3 wp) {
  float fig = uFigOn > 0.0 ? 1.0 - figShadow(wp) : 1.0;
  if (uKSun.x < 0.5) return fig;
  float cf, cn;
  float far = kitSunMap(uKSunT, uKSunVP, uKSun, wp, cf);
  float near = kitSunMap(uKSunNT, uKSunNVP, uKSunN, wp, cn);
  return min(fig, uKSunN.x > 0.5 ? mix(far, near, cn) : far);
}
// The city's own lights, the same list the mass shader takes (world.js pickLights), and the night
// outside them. Off (0 lights, dim 1) on every draw that does not hand them over.
uniform int uWLN;
uniform vec3 uWLP[12];
uniform vec3 uWLC[12];
uniform float uWLR[12];
// The light grid (gl/lightgrid.js, RENDER_TUNE.glCluster), the wall's, bound by context.js on
// units 8 to 10. Declared here rather than in the chunk: glsl-smoke can't see into an imported one.
uniform highp sampler2D  uLGLight;
uniform highp usampler2D uLGCell;
uniform highp usampler2D uLGIdx;
uniform int   uLGOn;
uniform vec2  uLGOrigin;
uniform float uLGInv;
uniform ivec2 uLGDim;
${LIGHTGRID_GLSL}
${LAMP_SPEC_GLSL}
uniform float uWLDim;
uniform float uShine;   // lamps and signs as highlights on paint, metal and the chrome walkways (gl/core/glsl/lampspec.js)
uniform float uWLWrap;
uniform float uWLFocus;
// The cel look (RENDER_TUNE.glToon, glInk) on the vehicles, as on the walls: gl/toon.js.
// ⚠ toonBands only behind the uToon branch (toon.js).
${TOON_GLSL}
${TOON_INK_GLSL}
// The comic look on the vehicles (gl/house-style.js vehicleLightOf): two tones off the figures'
// terminator, the shadow tinted toward the painted shade and shaped by its core and bounce
// (gl/comic-light.js), and a hard glint. 0 unless the comic look and the toon switch are both on,
// so 'on' and off draw as they did. Bound on every draw (see draw), so the cabin and the mirror get 0.
uniform float uVComic;
uniform vec3 uVShade;
uniform float uVPlain;   // see draw
${COMIC_LIGHT_GLSL}
out vec4 outColor;
// ── THE CAUSTIC NET, AS REAL ONES BEHAVE ──────────────────────────────────────────────────────
// Bright lines where drifting ripples cross zero, anchored in the WORLD so on a moving hull they slide
// over her. Three things keep it from strobing, each from how real caustics and real renderers behave:
//   · SLOW: the surface that focuses them moves at a walking pace, so the net drifts, it does not race.
//   · TWO SCALES, WARPED: a big soft net under a finer one, the domain bent by a slow wave, so it never
//     reads as one repeating tile.
//   · SOFTENED BY DEPTH AND BY THE PIXEL: the line width grows with depth (they are only sharp just
//     under the surface), and with fwidth, so a cell near one pixel fades out instead of flickering.
float causNet(vec2 p, float t, float soft) {
  p += 0.35 * vec2(sin(p.y * 0.7 + t * 0.1), sin(p.x * 0.6 - t * 0.08));
  float n = abs(sin(p.x * 1.7 + t * 0.18) + sin(p.y * 1.9 - t * 0.15) + sin((p.x + p.y) * 1.3 + t * 0.11));
  float px = fwidth(p.x) + fwidth(p.y);
  float w = 0.4 + soft * 0.9 + px * 1.6;
  return smoothstep(w, 0.0, n) * clamp(1.6 - px * 1.2, 0.0, 1.0) * (0.45 / w);
}
float causAt(vec3 p, vec3 n, float t, float soft) {
  vec3 w = abs(n); w /= max(1e-4, w.x + w.y + w.z);
  float a = causNet(p.xy, t, soft) * w.z + causNet(p.xz * 1.1, t, soft) * w.y + causNet(p.yz * 1.1, t, soft) * w.x;
  vec3 q = p * 0.47 + 11.0;
  float b = causNet(q.xy, t * 0.7, soft) * w.z + causNet(q.xz, t * 0.7, soft) * w.y + causNet(q.yz, t * 0.7, soft) * w.x;
  return a * 0.55 + b * 0.6;
}
// ⚠ CARRIED WITH HER, MOSTLY. Pinned to the world, a sub at cruise sweeps a dozen cells a second through
// the cabin and it reads as strobing; pinned to the cabin it never moves at all. Sampled about the eye
// with 8% of her travel left in, it slides slowly past as she goes, which is what it looks like to ride
// in her. CAUS_CARRY is that share.
vec3 causP(vec3 p) { return (p - uEye * 0.92) * 45.0; }
// How strong the net is at this depth: sharp and bright in the first few metres, gone past ~25 m.
float causDepth() { return exp(-uUnderD / 7.0); }
float causSoft() { return clamp(uUnderD / 14.0, 0.0, 1.0); }
// THE WORLD A METAL MIRRORS: the frame's own sky above a hard bright horizon line, the ground below
// it. The same expression as envAt in windshield.js, which is the per-face answer for the 2-D path.
vec3 envAt(float rz) {
  vec3 sky = mix(uSkyHor, uSkyTop, clamp(rz * 1.8, 0.0, 1.0));
  vec3 gnd = mix(uSkyHor * vec3(0.5, 0.5, 0.48), vec3(40.0, 44.0, 36.0) / 255.0 * (1.0 - uNight * 0.8), clamp(-rz * 3.0, 0.0, 1.0));
  vec3 env = mix(gnd, sky, clamp(rz * 30.0 + 0.5, 0.0, 1.0));
  return mix(env, mix(uSkyHor, vec3(1.0, 0.98, 0.925), 1.0 - uNight), exp(-(rz * rz) / 0.0012) * 0.55);
}
// The same world with the horizon line blurred out, for a flat plate (see the metal block below).
vec3 envSoft(float rz) {
  vec3 sky = mix(uSkyHor, uSkyTop, clamp(rz * 1.2, 0.0, 1.0));
  vec3 gnd = mix(uSkyHor * vec3(0.5, 0.5, 0.48), vec3(40.0, 44.0, 36.0) / 255.0 * (1.0 - uNight * 0.8), clamp(-rz * 1.5, 0.0, 1.0));
  return mix(gnd, sky, smoothstep(-0.35, 0.35, rz));
}
// ── SURFACE TEXTURE, PER PIXEL, IN THE COCKPIT'S OWN FRAME ───────────────────
// The kinds are interior-kit.js TEX_KINDS, by index: 1 plastic, 2 fabric, 3 leather, 4 rubber,
// 5 brushed, 6 cast, 7 paint, 8 wood, 9 carpet, 15 tread. Each returns a brightness multiplier around 1 — a
// texture here is the VALUE of the surface varying, never a new colour, so a retrim still reaches
// it and a lamp is never tinted. ⚠ EVERY TERM FADES OUT WHERE ITS FEATURE IS SMALLER THAN A PIXEL
// (fade), because a procedural pattern sampled below its own frequency is not a finer texture, it
// is shimmer, and shimmer on a dashboard is the one thing worse than a flat one.
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// The four corners' h21 worked out side by side: h21's own sums, a third of the code where it's pasted in.
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec4 x = fract((i.x + vec4(0.0, 1.0, 0.0, 1.0)) * 123.34), y = fract((i.y + vec4(0.0, 0.0, 1.0, 1.0)) * 456.21);
  vec4 d = x * (x + 45.32) + y * (y + 45.32);
  vec4 h = fract((x + d) * (y + d));
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
// What a mirror sees. Chrome reads as chrome only by the contrast in what it reflects, and envAt's
// two gradients have none, so metal reflecting them read as grey paint. This adds a skyline of
// distant land along the horizon that rises and falls with bearing, and soft cloud banks above it.
// Bearing is taken from the unit vector, not atan, so there is no seam behind the eye. 'w' is the
// horizon's half-width: wide for a flat plate (see the metal block), a pixel's spread for a curve.
// 'sky' is the sky above the ridge (skyAt): the cube when there is one, so the clouds and the sun's glow
// in it are the sky's own.
vec3 envRich(vec3 R, float w, vec3 sky) {
  float rz = R.z;
  vec2 az = normalize(R.xy + vec2(1e-5));
  vec3 hot = mix(uSkyHor, vec3(1.0, 0.98, 0.925), 1.0 - uNight);
  float cl = smoothstep(0.45, 0.8, vnoise(az * 3.0 + vec2(rz * 7.0, 11.0))) * smoothstep(0.03, 0.15, rz) * (1.0 - smoothstep(0.45, 0.85, rz));
  sky = mix(sky, hot, cl * 0.45);
  vec3 gnd = mix(uSkyHor * vec3(0.5, 0.5, 0.48), vec3(40.0, 44.0, 36.0) / 255.0 * (1.0 - uNight * 0.8), clamp(-rz * 3.0, 0.0, 1.0));
  float ridge = 0.012 + 0.055 * vnoise(az * 2.5 + vec2(3.1, 7.7)) + 0.018 * vnoise(az * 9.0 + vec2(1.3));
  vec3 env = mix(gnd, sky, smoothstep(-w, w, rz));
  env = mix(env, hot, exp(-pow(rz - ridge, 2.0) / 0.0012) * 0.45);
  vec3 land = mix(gnd, uSkyHor, 0.3) * 0.62;
  return mix(env, land, smoothstep(w, -w, rz - ridge) * smoothstep(-w, w, rz));
}
// ── WHAT A COAT REFLECTS: THE SKY CUBE, AND YOUR OWN VEHICLE'S STREET PROBE ─────────────────────
// uEnvCube is the frame's sky as a cube (gl/envcube.js, RENDER_TUNE.glEnvCube), the one the city's glass
// reads, with uEnvMaxLod its coarsest level: a coat reads it at the level its roughness picks, as the
// walls do. uProbe is the near street round your own vehicle (gl/car-probe.js, RENDER_TUNE.glCarProbe):
// the city's mass, signs and lights drawn into a small cube one face a frame, premultiplied, clear where
// nothing was drawn. Only the own ship's draw turns it on (uProbeOn); every other vehicle keeps the sky.
// ⚠ BOTH ON UNITS OF THEIR OWN (20, 21), set once at link and bound on every draw to a cube or to null:
// a cube sampler left on unit 0 beside a 2-D one is a draw error, sampled or not.
uniform samplerCube uEnvCube; uniform float uEnvCubeOn; uniform float uEnvMaxLod;
uniform samplerCube uProbe; uniform float uProbeOn; uniform float uProbeMaxLod; uniform float uProbeGain;
// The sky along R at roughness a (0 a mirror, 1 matte), off the cube when there is one, else the gradient
// envRich always used.
vec3 skyAt(vec3 R, float a) {
  if (uEnvCubeOn > 0.5) return textureLod(uEnvCube, R, a * uEnvMaxLod).rgb;
  return mix(uSkyHor, uSkyTop, clamp(R.z * 1.8, 0.0, 1.0));
}
// The probe along R at roughness a, as light over the sky: rgb is what it holds, a how much of the sky it hides.
vec4 probeAt(vec3 R, float a) {
  if (uProbeOn < 0.5) return vec4(0.0);
  vec4 p = textureLod(uProbe, R, a * uProbeMaxLod);
  return vec4(p.rgb * uProbeGain, p.a);
}
// How much of a feature of freq cycles per metre survives at this pixel's footprint.
float fade(float freq, float px) { return clamp(1.6 - px * freq * 2.2, 0.0, 1.0); }
// A height field per material, 0..1, at uv (metres in the face's own plane). The value of the
// surface follows the height, and the RELIEF comes from the height's slope toward the light: the
// cockpit's light comes in through the glass, forward and above, so a pit is dark on its near
// side and a ridge bright on its far one. That slope is what reads as texture; brightness alone
// read as a faint tint and measured under two levels out of 255 on a dark panel.
//
// ⚠ ONE NOISE SITE. Direct3D pastes a function in at every call, and this one held 26 noise calls and was
// called nine times: the program came to 327 KB of code and took 14 s to compile on a quiet machine, 35 to 47
// with the rest of the city compiling beside it, which a first visit waited through. So every material names
// its two noises as scales (texScale), they're read in one place, and 'texHeight' itself is called from one
// loop (surfaceTex). scripts/gl/shader-inline.mjs holds the counts; measure with scripts/gl/compile-time.mjs.
vec4 texScale(int kind) {
  if (kind == 1) return vec4(420.0, 420.0, 90.0, 90.0);     // plastic
  if (kind == 2) return vec4(160.0);                        // fabric (the second unused)
  if (kind == 3) return vec4(180.0, 180.0, 40.0, 40.0);     // leather
  if (kind == 4) return vec4(600.0, 600.0, 120.0, 120.0);   // rubber
  if (kind == 5) return vec4(6.0, 900.0, 3.0, 140.0);       // brushed: long one way and fine the other
  if (kind == 6) return vec4(380.0, 380.0, 70.0, 70.0);     // cast
  if (kind == 7) return vec4(230.0, 230.0, 20.0, 120.0);    // paint
  if (kind == 9) return vec4(700.0, 700.0, 90.0, 90.0);     // carpet
  if (kind == 11) return vec4(160.0, 160.0, 3.0, 3.0);      // gelcoat
  if (kind == 13) return vec4(900.0);                       // carbon (the second unused)
  if (kind == 14) return vec4(1500.0, 1500.0, 230.0, 230.0);   // metal flake
  if (kind == 15) return vec4(24.0);                        // tread plate (the second unused)
  return vec4(1.0);
}
float texHeight(int kind, vec2 uv, float px) {
  // wood's warp comes from a noise of its own, and the other two follow it, so its loop runs twice
  bool wood = kind == 8;
  vec4 k = texScale(kind);
  vec2 a = wood ? vec2(uv.x * 1.1, uv.y * 5.0) : uv * k.xy, b = uv * k.zw;
  float n[4];
  n[0] = 0.5; n[1] = 0.5; n[2] = 0.5; n[3] = 0.5;
  float wy = 0.0;
  for (int i = 0; i < (wood ? 4 : 2); i++) {
    n[i] = vnoise(a);
    a = b;
    if (wood) {
      if (i == 0) wy = uv.y + (n[0] - 0.5) * 0.045 + sin(uv.x * 2.3 + uv.y * 7.0) * 0.005;
      a = i == 0 ? vec2(uv.x * 0.8, wy * 3.0) : i == 1 ? vec2(uv.x * 1.5, wy * 16.0) : vec2(uv.x * 30.0, wy * 700.0);
    }
  }
  float p = n[0], q = n[1];
  if (kind == 1) {        // moulded plastic: a fine stipple over a slow mottle
    return 0.5 + (p - 0.5) * fade(420.0, px) + (q - 0.5) * 0.25 * fade(90.0, px);
  } else if (kind == 2) { // fabric: warp and weft, and the pile between them
    float w = 0.5 + 0.5 * sin(uv.x * 1400.0) * sin(uv.y * 1400.0);
    return mix(0.5, w, fade(700.0, px)) + (p - 0.5) * 0.7 * fade(160.0, px);
  } else if (kind == 3) { // leather: pebbled grain
    float g = 1.0 - abs(p * 2.0 - 1.0);
    return 0.5 + (g - 0.5) * fade(180.0, px) + (q - 0.5) * 0.5 * fade(40.0, px);
  } else if (kind == 4) { // rubber: a fine grit
    return 0.5 + (p - 0.5) * fade(600.0, px) + (q - 0.5) * 0.4 * fade(120.0, px);
  } else if (kind == 5) { // brushed metal: streaks
    return 0.5 + (p - 0.5) * fade(900.0, px) + (q - 0.5) * 0.7 * fade(140.0, px);
  } else if (kind == 6) { // cast / bare metal: sand-cast pits and a blotchy oxide
    float pit = smoothstep(0.78, 0.9, p);
    return 0.6 - pit * 0.6 * fade(380.0, px) + (q - 0.5) * 0.35 * fade(70.0, px);
  } else if (kind == 7) { // painted metal: orange peel and brush marks under the coat
    return 0.5 + (p - 0.5) * 0.7 * fade(230.0, px) + (q - 0.5) * 0.15 * fade(120.0, px);
  } else if (wood) {      // wood: a PAINTED grain, like printed veneer — every feature runs ONE way
    // The old version crossed full-strength sine rings with noise stretched the other way and then
    // embossed both, which read as a woven tartan. Grain is long lines along uv.x that wander gently
    // across it: thin dark lines, broad lighter and darker bands, and pore streaks, all bent by one
    // warp so they stay parallel. No relief (texAmount), because paint is flat.
    float ln = abs(fract(wy * 48.0 + n[1] * 2.0) - 0.5) * 2.0;
    float line = smoothstep(0.0, 0.28, ln);                 // 0 on a grain line, 1 between
    // n[2]: broad light/dark stripes along the grain; n[3]: short dark streaks, long the grain way
    return 0.5 + (line - 0.5) * 0.55 * fade(48.0, px) + (n[2] - 0.5) * 0.9 * fade(16.0, px) + (n[3] - 0.5) * 0.35 * fade(700.0, px);
  } else if (kind == 11) { // gelcoat hull: orange peel, fairing ripples and faint laid-up panel seams
    float seam = smoothstep(0.02, 0.0, abs(fract(uv.x * 0.8) - 0.5) - 0.48);
    return 0.5 + (p - 0.5) * 0.5 * fade(160.0, px) + (q - 0.5) * 0.9 * fade(3.0, px)
         - seam * 0.5 * fade(40.0, px);
  } else if (kind == 9) { // carpet: a dense loop pile
    return 0.5 + (p - 0.5) * fade(700.0, px) + (q - 0.5) * 0.5 * fade(90.0, px);
  } else if (kind == 13) { // carbon: a 2x2 twill of 6 mm tows under lacquer, each tow rounded across
    vec2 t = uv * 170.0;
    float tw = mod(floor(t.x) + floor(t.y), 4.0) < 2.0 ? 1.0 : 0.0;
    vec2 c = fract(t);
    float across = tw > 0.5 ? c.y : c.x;
    float tow = sin(across * 3.14159);
    float h = 0.3 + 0.45 * tow + tw * 0.18 + (p - 0.5) * 0.08;
    return mix(0.5, h, fade(170.0, px));
  } else if (kind == 15) { // tread plate: raised lozenges, alternating, on 30 mm centres, over a dull oxide
    vec2 t = uv * 33.0;
    vec2 c = fract(t) - 0.5;
    c = mod(floor(t.x) + floor(t.y), 2.0) < 1.0 ? c : vec2(c.y, -c.x);
    float u = (c.x + c.y) * 0.7071, v = (c.x - c.y) * 0.7071;
    float lug = 1.0 - smoothstep(0.75, 1.1, length(vec2(u / 0.36, v / 0.11)));
    return 0.34 + mix(0.16, lug * 0.62, fade(33.0, px)) + (p - 0.5) * 0.3 * fade(24.0, px);
  } else if (kind == 14) { // metal flake: a candy coat over flakes that catch the light one by one
    float fl = smoothstep(0.8, 0.97, p) * fade(1500.0, px);
    float peel = (q - 0.5) * 0.4 * fade(230.0, px);
    return 0.45 + fl * 0.9 + peel;
  }
  return 0.5;
}
// How far each material's value follows its height, and how deep its relief reads.
vec2 texAmount(int kind) {
  if (kind == 1) return vec2(0.08, 0.35);   // plastic
  if (kind == 2) return vec2(0.14, 0.50);   // fabric
  if (kind == 3) return vec2(0.10, 0.45);   // leather
  if (kind == 4) return vec2(0.08, 0.30);   // rubber
  if (kind == 5) return vec2(0.18, 0.20);   // brushed
  if (kind == 6) return vec2(0.14, 0.45);   // cast
  if (kind == 7) return vec2(0.04, 0.18);   // paint
  if (kind == 8) return vec2(0.34, 0.0);    // wood: painted grain, value only, no relief
  if (kind == 9) return vec2(0.16, 0.45);   // carpet
  if (kind == 11) return vec2(0.24, 0.35);  // gelcoat
  if (kind == 13) return vec2(0.30, 0.25);  // carbon
  if (kind == 14) return vec2(0.07, 0.05);  // metal flake: the ground between the flakes, not spots (those are fin 2's)
  if (kind == 15) return vec2(0.26, 0.55);  // tread plate
  return vec2(0.0);
}
// How glossy a clear coat is, from its strength (VEHICLE_MATS in client/shared/vehicle-materials.js):
// nothing for rubber (-0.08) and satin (-0.1), most of the way at gloss (-0.22) and candy (-0.26), all
// of it from metallic (-0.3) on. It drives the coat's grazing sheen and its own sun highlight.
float coatGloss(float mtl) { return smoothstep(0.12, 0.3, -mtl); }
// Hue, saturation, value and back (Sam Hocevar's branchless form), for the chameleon's travel round the wheel.
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
// Returns a multiplier and an additive lift. ⚠ THE LIFT IS WHY A DARK SURFACE SHOWS ANYTHING: a
// multiplier on a near-black panel moves it by a level or two, so part of the relief is added
// rather than scaled — a textured black plastic is visibly textured in a real cockpit.
//
// Over 20 (a vehicle's skin: kind + 20, or kind + 40 with relief) the same surfaces are blended across three axis
// projections by the smoothed normal so they wrap a curve without a seam. The cockpit's flat projection takes
// its frame from each face, so on a turbine every facet had its own grain and the casing came out a patchwork.
//
// A SKIN'S RELIEF IS A REAL NORMAL, not a brightness: main() bends the normal by the slope of the same height
// (skinNormal). So the light, the sky in the coat and the sun's
// highlight all move over it together. Two sizes: the material's own grain (texHeight), and a slow wave
// (skinRelief z, w) for what a pressed panel or a casting does over a hand's width, which is all that's
// left of it from the chase camera.
//
// Everything here is three reads of texHeight, so they share the one loop: the height and a step either way along the
// light for a flat face, the three projections for a skin. ⚠ A SKIN'S SLOPE IS THE SCREEN'S STEP IN ITS HEIGHT (gSkinH,
// dFdx in main), not more reads: a step along each way of the face made it nine, and the program took 25 s to compile.
// Every feature is faded out before it's a pixel wide (fade), so the two-pixel blocks a derivative comes in don't show.
//
// skinRelief: x the grain's depth in metres, y the wave's scale (waves a metre), z the wave's depth in metres.
float gSkinH = 0.0;   // the skin's height, metres
vec3 skinRelief(int kind) {
  if (kind == 1) return vec3(0.00016, 0.0, 0.0);        // plastic
  if (kind == 2) return vec3(0.00030, 9.0, 0.0030);     // fabric: the weave, and the padding under it
  if (kind == 3) return vec3(0.00022, 13.0, 0.0050);    // leather: pebble and creases
  if (kind == 4) return vec3(0.00020, 0.0, 0.0);        // rubber
  if (kind == 5) return vec3(0.00006, 5.0, 0.0040);     // brushed
  if (kind == 6) return vec3(0.00045, 26.0, 0.0050);    // cast: pits over a lumpy skin
  if (kind == 7) return vec3(0.00010, 5.5, 0.0048);     // paint: orange peel over a pressed panel
  if (kind == 8) return vec3(0.00020, 0.0, 0.0);        // wood
  if (kind == 9) return vec3(0.00030, 0.0, 0.0);        // carpet
  if (kind == 11) return vec3(0.00010, 3.0, 0.0070);    // gelcoat
  if (kind == 13) return vec3(0.00050, 0.0, 0.0);       // carbon: the tows
  if (kind == 14) return vec3(0.00004, 5.5, 0.0040);    // metal flake: under a deep, flat clear coat
  if (kind == 15) return vec3(0.00300, 0.0, 0.0);       // tread plate
  return vec3(0.0);
}
vec2 surfaceTex(int tex, vec3 L, vec3 N) {
  bool rel = tex > 40, tri = tex > 20;
  int kind = rel ? tex - 40 : tri ? tex - 20 : tex;
  float px = max(length(fwidth(L)), 1e-5);
  vec3 w = max(pow(abs(N), vec3(4.0)) - 0.03, vec3(0.0));
  w /= max(w.x + w.y + w.z, 1e-5);
  vec3 n = normalize(cross(dFdx(L), dFdy(L)));
  vec3 t = normalize(cross(n, abs(n.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
  vec3 b = cross(n, t);
  vec2 uv = vec2(dot(L, t), dot(L, b));
  // The light direction projected into the face: forward and up, the glass.
  vec3 Ld = normalize(vec3(0.1, 0.62, 0.78));
  vec2 ld = vec2(dot(Ld, t), dot(Ld, b));
  float ll = length(ld); ld = ll > 1e-3 ? ld / ll : vec2(0.0, 1.0);
  float e = max(px * 1.5, 0.0006);
  vec3 h = vec3(0.5), r = skinRelief(kind);
  float wave = 0.0, mk = rel && r.y > 0.0 ? fade(r.y, px) : 0.0;
  for (int i = 0; i < (kind > 0 ? 3 : 0); i++) {
    vec2 at = tri ? (i == 0 ? L.yz : i == 1 ? L.xz : L.xy) : (i == 0 ? uv : i == 1 ? uv + ld * e : uv - ld * e);
    h[i] = texHeight(kind, at, px);
    if (mk > 0.0) wave += (i == 0 ? w.x : i == 1 ? w.y : w.z) * vnoise(at * r.y);
  }
  vec2 a = texAmount(kind);
  float hs = dot(w, h);
  if (rel) gSkinH = hs * r.x + wave * r.z * mk;
  float v = tri ? (hs - 0.5) * a.x : (h.x - 0.5) * a.x + (h.y - h.z) * a.y;
  return vec2(1.0 + v, v * 0.05);
}
// A normal bent by the skin's slope. The height is in the vehicle's own metres and the normal is in the world, so it
// goes across by the screen: how the height changes from one pixel to the next is the same number in both frames
// (Mikkelsen's surface gradient). Lx, Ly and Px, Py are the two frames' steps a pixel, dh the height's.
vec3 skinNormal(vec3 N, vec2 dh, vec3 Lx, vec3 Ly, vec3 Px, vec3 Py) {
  float k = (length(Px) + length(Py)) / max(length(Lx) + length(Ly), 1e-9);   // metres to tiles
  vec3 r1 = cross(Py, N), r2 = cross(N, Px);
  float det = dot(Px, r1);
  if (abs(det) < 1e-16) return N;
  vec3 s = (dh.x * r1 + dh.y * r2) * (k / det);
  float l = length(s);
  return normalize(N - s * (min(l, 0.45) / max(l, 1e-6)));   // never past about 24 degrees: an edge pixel's steps are noise
}
// ── COPPER (tex 12): THE FISHERMAN'S CASTING ─────────────────────────────────
// Its surface, in metres of the monument's own frame (drawStatue sends 'lp'): shallow chasing marks
// over sand-cast pits, both faded out before they are smaller than a pixel. The height only bends
// the normal the reflection uses (cuN) and moves the value a little; it never adds a colour.
float cuHeight(vec2 uv, float px) {
  return 0.5 + (vnoise(uv * 26.0) - 0.5) * 0.6 * fade(26.0, px) + (vnoise(uv * 90.0) - 0.5) * 0.4 * fade(90.0, px);
}
#ifdef CABIN
centroid in vec3 vRP; centroid in vec4 vED;
centroid in vec3 vCN; flat in vec4 vCA; flat in vec4 vCB; flat in vec4 vCC; flat in vec3 vR0; flat in vec3 vR1; flat in vec3 vMA;
uniform vec3 uKey;        // what comes in through the glass, 0..1
uniform vec3 uUp;         // the sky's direction in the cab frame
uniform float uOutK;      // how much of the outside reaches the room
uniform float uAmb;       // the room's overall light
uniform vec4 uBox;        // back, front, floor, roof (metres)
uniform float uNormalLit; // the profile lights by face direction
uniform vec3 uFloodRgb; uniform float uFloodK; uniform vec4 uFloods[8]; uniform int uFloodN;
uniform vec4 uGlows[6]; uniform vec3 uGlowC[6]; uniform int uGlowN;
uniform vec3 uSunC;       // the sun in the cab frame
uniform float uSunCOn;    // the sun is up and not roofed over
uniform float uSunCK;     // how strong the direct sun is
uniform vec3 uCabBack; uniform vec3 uCabLow; uniform vec3 uCabHigh; uniform float uCabEnvOn;
uniform highp sampler2D uShadow; uniform mat4 uLightMat; uniform float uShadowOn; uniform float uShadowTexel;
uniform highp sampler2D uWSun; uniform mat4 uWVP; uniform float uWOn; uniform float uWTexel; uniform float uWBias;
// THE COMIC COCKPIT (V5 of docs/proposals/vehicle-comic.md; gl/house-style.js cabinComicOf). Off is
// uCabComic 0 and every face shades exactly as before. Only faces with a material (vTex > 0) take
// any of it: lettering, gauge faces and lamps carry none, so the Drake bar's legibility is untouched.
uniform float uCabComic;
uniform vec4 uCabWear;    // grime, chips, hatching, how much of the photographic grain is kept
uniform vec3 uCabDirt;    // what the grime is made of (oil, dust, soot, salt)
uniform vec3 uCabShade;   // the painted shadow colour
uniform vec3 uCabInk;
// A face's own plane, in cab metres, and a pixel's footprint there.
vec2 cabUV(out float px) {
  vec3 L = vLocal;
  vec3 n = normalize(cross(dFdx(L), dFdy(L)));
  vec3 t = normalize(cross(n, abs(n.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  px = max(length(fwidth(L)), 1e-5);
  return vec2(dot(L, t), dot(L, cross(n, t)));
}
// The wear, painted into the surface's colour before it's lit: hard-edged grime with a darker line
// where it stops, heavier low in the room; chips of paint and plastic, each a lighter flake with an
// ink rim; worn, lighter patches on cloth, leather and carpet. Painted, not photographed: every edge
// is about a pixel wide, and nothing is finer than the pixel (fade).
vec3 cabWood(vec3 c);
vec3 cabWear(vec3 c, int kind) {
  if (kind == 8) c = cabWood(c);
  float px; vec2 uv = cabUV(px);
  vec3 n = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
  float zf = clamp((vLocal.z - uBox.z) / max(uBox.w - uBox.z, 1e-3), 0.0, 1.0);
  bool soft = kind == 2 || kind == 3 || kind == 9;
  float gn = vnoise(uv * 8.0 + 3.7) * 0.6 + vnoise(uv * 23.0 + 1.3) * 0.4 * fade(23.0, px);
  float gt = 1.0 - uCabWear.x * (0.12 + 0.22 * (1.0 - zf) + 0.08 * abs(n.z) * (1.0 - zf));
  float ga = max(fwidth(gn), 0.004);
  float g = smoothstep(gt - ga, gt + ga, gn);
  float gRim = g - smoothstep(gt + 0.035 - ga, gt + 0.035 + ga, gn);
  c = mix(c, uCabDirt * mix(0.75, 1.1, dot(c, vec3(0.333))), g * 0.55);
  c *= 1.0 - gRim * 0.3;
  if (kind == 15) return c;
  float fd = fade(60.0, px);
  float cluster = smoothstep(0.45, 0.9, vnoise(uv * 4.0 + 5.3));
  float cn = vnoise(uv * 60.0 + 7.1);
  float ct = 1.0 - 0.16 * uCabWear.y * cluster;
  float ca = max(fwidth(cn), 0.004);
  float ch = smoothstep(ct - ca, ct + ca, cn);
  if (soft) return mix(c, c * 1.22 + 0.02, ch * fd * 0.5);
  float ring = smoothstep(ct - 0.04 - ca, ct - 0.04 + ca, cn) - ch;
  bool metal = kind == 5 || kind == 6 || kind == 7;
  vec3 bare = metal ? mix(c, vec3(0.50, 0.51, 0.52), 0.65) : min(c * 1.25 + 0.04, vec3(1.0));
  c = mix(c, bare, ch * fd);
  return mix(c, uCabInk, ring * 0.75 * fd);
}
// WOOD, PAINTED: the photographic grain's fine dark lines read as black ink scribbled over every
// board. A comic board is two or three flat tones in broad bands along the grain, a few long wavy
// strokes in a darker shade of its own colour (never ink), and now and then a knot. Every stroke
// is wider than a pixel or gone.
vec3 cabWood(vec3 c) {
  float px; vec2 uv = cabUV(px);
  vec3 n = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
  // The grain runs along the face's longer world axis in its plane: across x unless it's upright.
  vec2 g = abs(n.z) > 0.7 ? uv : uv.yx;
  float wy = g.y + (vnoise(vec2(g.x * 1.2, g.y * 4.0)) - 0.5) * 0.05 + sin(g.x * 3.1 + g.y * 9.0) * 0.006;
  float band = vnoise(vec2(g.x * 0.9, wy * 11.0));
  float tone = band < 0.4 ? 0.9 : band < 0.68 ? 1.0 : 1.07;
  c *= mix(1.0, tone, fade(11.0, px));
  float ln = abs(fract(wy * 14.0 + vnoise(vec2(g.x * 0.7, wy * 2.0)) * 1.5) - 0.5) * 2.0;
  float keep = smoothstep(0.62, 0.74, vnoise(vec2(g.x * 2.2, floor(wy * 14.0) * 3.7)));
  float lw = max(fwidth(wy * 14.0) * 1.5, 0.1);
  float stroke = (1.0 - smoothstep(lw, lw * 1.8, ln)) * keep * fade(14.0, px);
  c = mix(c, c * vec3(0.8, 0.74, 0.68), stroke * 0.7);
  vec2 kc = floor(g * vec2(2.0, 9.0));
  vec2 kp = (fract(g * vec2(2.0, 9.0)) - 0.5) * vec2(1.0, 0.22 * 9.0 / 2.0);
  float knot = step(0.86, h21(kc + 3.1)) * (1.0 - smoothstep(0.1, 0.14, length(kp * vec2(1.0, 3.0))));
  return mix(c, c * vec3(0.55, 0.48, 0.42), knot * 0.8 * fade(9.0, px));
}
// The room's light in bands: the light a face gets, against its own colour, rounded to a band every
// 0.8 of a stop with an edge about a pixel wide; the bands under the room's plain light painted
// toward the house shade. 'band' comes back for the hatching (0 the plain light, -1 a band under).
vec3 cabComicBand(vec3 lit, vec3 base, out float band) {
  float lb = max(dot(base, vec3(0.299, 0.587, 0.114)), 0.004);
  float s = max(dot(lit, vec3(0.299, 0.587, 0.114)) / lb, 1e-4);
  float x = log2(s) / 0.8;
  float fl = floor(x), fr = x - fl, w = clamp(fwidth(x) * 0.75, 0.02, 0.5);
  band = fl + smoothstep(0.5 - w, 0.5 + w, fr);
  vec3 r = lit * (exp2(band * 0.8) / s);
  return r * mix(vec3(1.0), uCabShade, 0.55 * clamp(-band * 0.5, 0.0, 1.0));
}
// Pen hatching across a face in the bands under the plain light, crossed in the deepest: about 14 mm
// apart, the line a fifth of that, gone before it's finer than a pixel.
float cabHatch(float band) {
  float px; vec2 uv = cabUV(px);
  float k = uCabWear.z * clamp(-band / 2.0, 0.0, 1.0) * fade(70.0, px) * (0.45 + 0.55 * clamp(uOutK, 0.0, 1.0));
  float d1 = (uv.x + uv.y) * 0.7071 * 70.0, d2 = (uv.x - uv.y) * 0.7071 * 70.0;
  float a1 = abs(fract(d1) - 0.5), a2 = abs(fract(d2) - 0.5), f1 = fwidth(d1), f2 = fwidth(d2);
  float m = smoothstep(0.4 - f1, 0.4 + f1, a1);
  m = max(m, smoothstep(0.4 - f2, 0.4 + f2, a2) * step(band, -1.5));
  return m * k * 0.5;
}
// ⚠ THE SAME MODEL pushInteriorShell RAN PER FACE, now per pixel, plus the one thing it couldn't do:
// the direct sun, occluded by the room itself (a shadow map from the sun, drawn by this layer).
float cabShadow(vec3 P, vec3 n, float nd) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 q = uLightMat * vec4(P + n * 0.012, 1.0);
  vec3 sc = q.xyz * 0.5 + 0.5;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  float bias = 0.0008 + 0.0025 * (1.0 - nd);
  float v = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
    v += step(sc.z - bias, textureLod(uShadow, sc.xy + vec2(float(i), float(j)) * uShadowTexel * 1.25, 0.0).r);
  return v / 9.0;
}
// The city's own sun map at this pixel's world position: a building's shadow falls into the cab.
float worldSunVis(vec3 wp, vec3 n) {
  if (uWOn < 0.5) return 1.0;
  vec3 p = (uWVP * vec4(wp, 1.0)).xyz * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float r = clamp(p.z - uWBias * 2.0, 0.0, 1.0), t = uWTexel;
  float s = step(r, textureLod(uWSun, p.xy + vec2(-0.5, -0.5) * t, 0.0).r) + step(r, textureLod(uWSun, p.xy + vec2(0.5, -0.5) * t, 0.0).r)
          + step(r, textureLod(uWSun, p.xy + vec2(-0.5, 0.5) * t, 0.0).r) + step(r, textureLod(uWSun, p.xy + vec2(0.5, 0.5) * t, 0.0).r);
  return s * 0.25;
}
${CABIN_MAT_GLSL}
vec3 cabinShade(vec3 base) {
  vec3 P = vLocal;
  vec3 n = vCN; bool hasN = dot(n, n) > 0.01;
  n = hasN ? normalize(n) : vec3(0.0, -1.0, 0.0);
  // The painted material (RENDER_TUNE.cabDetail): its colour, its relief bent into the normal, its gloss.
  bool mat = uCMat > 0.5 && vTex > 0 && hasN && vCA.y <= 0.3;
  float gloss = 0.5; vec4 MB = vec4(0.6, 0.4, 0.0, 0.0);
  if (mat) { n = cabMaterial(n, base, gloss); MB = uCMb[vTex]; }
  vec3 vv = normalize(-P);
  if (hasN && dot(n, vv) < 0.0 && vCB.x > 0.5) n = -n;
  float k = vCA.x, day = clamp(uOutK, 0.0, 1.0);
  vec3 shaded;
  if (uNormalLit > 1.5 && hasN) {
    // ⚠ AN OPEN BOAT IS NOT A ROOM. The branch below is light through a windscreen, and an upward
    // face there runs past 1.2 and goes to the sky's colour: under an open sky every thwart and
    // gunwale read as one flat white. Here the sky is a dome (n against up), the sea gives a little
    // back from below, the hull shades its own low faces, and the sun comes in at the sun pass
    // below with its shadow map, so the colour itself is never pushed to white. A wall gets the bright
    // water beside it and the sole the sun lands on, which is what keeps her inside from going black.
    float up = dot(n, uUp);
    float dome = 0.5 + 0.5 * up;
    float zf0 = clamp((P.z - uBox.z) / (uBox.w - uBox.z), 0.0, 1.0);
    float occ = 0.62 + 0.38 * smoothstep(0.0, 0.85, zf0);
    float fac = (0.36 + 0.42 * dome * dome + 0.10 * max(0.0, -up) + 0.26 * (1.0 - abs(up))) * occ * (1.0 + 0.10 * k);
    fac *= 0.55 + 0.45 * uOutK;
    // The direct sun below adds up to base × 0.85 on a face that meets it; take the sky down by as
    // much so a lit thwart top lands under 1 and keeps its colour.
    fac *= 1.0 - 0.42 * uSunCK * uSunCOn;
    shaded = base * fac;
    if (vCA.z > 0.0) {
      vec3 hv = normalize(vv + uUp);
      shaded += uKey * vCA.z * 0.5 * pow(max(0.0, dot(n, hv)), max(vCA.w, 1.0)) * uOutK;
    }
  } else if (uNormalLit > 0.5 && hasN) {
    float lam = max(0.0, n.x * 0.10 + n.y * -0.62 + 0.78 * dot(n, uUp));
    float back = max(0.0, n.y * 0.9 + n.z * 0.3);
    float side = 0.5 * abs(n.x);
    float yf = clamp((P.y - uBox.x) / (uBox.y - uBox.x), 0.0, 1.0), zf0 = clamp((P.z - uBox.z) / (uBox.w - uBox.z), 0.0, 1.0);
    float zf = uUp.z >= 0.0 ? zf0 : zf0 + (1.0 - 2.0 * zf0) * -uUp.z;
    float fac = (0.70 + 0.85 * lam + 0.45 * back + 0.30 * side) * (0.74 + 0.26 * yf) * (0.76 + 0.24 * zf) * (1.0 + 0.18 * k);
    fac *= 0.55 + 0.45 * uOutK;
    if (mat) shaded = base * cabKnee(fac);
    else shaded = fac <= 1.0 ? base * fac : mix(min(base * fac, vec3(1.0)), uKey, clamp((fac - 1.2) * 0.4, 0.0, 0.35));
    if (vCA.z > 0.0 && !mat) {
      vec3 hv = normalize(vv + vec3(0.10, 0.62, 0.78));
      float sp = vCA.z * pow(max(0.0, dot(n, hv)), max(vCA.w, 1.0)) * uOutK;
      shaded = mix(shaded, uKey, clamp(sp, 0.0, 0.8));
    }
  } else shaded = k >= 0.0 ? mix(base, uKey, k * uOutK * 0.62) : mix(base, vec3(0.012, 0.016, 0.024), -k * 0.55);
  vec3 lit = shaded * uAmb;
  float emis = clamp(vCA.y, 0.0, 1.0);
  if (emis > 0.0) lit = mix(lit, base, emis);
  // Panel floods, per pixel: pools that fall off across the board instead of one value a face.
  if (uFloodK > 0.0 && hasN && emis <= 0.0) {
    float e = 0.0;
    for (int i = 0; i < 8; i++) {
      if (i >= uFloodN) break;
      vec3 d = uFloods[i].xyz - P; float dl = max(length(d), 1e-4), r = dl / uFloods[i].w;
      float ci = dot(n, d) / dl;
      if (ci > 0.0) e += ci / (1.0 + r * r * 4.0);
    }
    if (e > 0.002) lit = min(lit + base * uFloodRgb * clamp(e * uFloodK, 0.0, 1.2), vec3(1.0));
  }
  // Glows: the cabin's lit screens and rings, each spilling its own colour onto what's near it
  // (a profile's glows(live), scaled by the dark in windshield.js). Same falloff as a flood.
  if (uGlowN > 0 && hasN && emis <= 0.0) {
    vec3 gsum = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      if (i >= uGlowN) break;
      vec3 d = uGlows[i].xyz - P; float dl = max(length(d), 1e-4), r = dl / uGlows[i].w;
      float ci = dot(n, d) / dl;
      if (ci > 0.0) gsum += uGlowC[i] * (ci / (1.0 + r * r * 4.0));
    }
    lit = min(lit + base * min(gsum * 1.6, vec3(1.2)) + gsum * 0.06, vec3(1.0));
  }
  // THE DIRECT SUN, through the glass and stopped by the room: sun patches on the panel and the
  // seats, the pillars' and the frame's shadows across them, turning as the airframe banks.
  float sunVis = 0.0;
  if (uSunCOn > 0.5 && hasN) {
    float nd = dot(n, uSunC);
    sunVis = cabShadow(P, n, max(nd, 0.0)) * worldSunVis(vPos, n);
    if (nd > 0.0 && emis < 1.0) lit += base * vec3(1.0, 0.93, 0.80) * nd * uSunCK * sunVis * (1.0 - emis) * (uNormalLit > 1.5 ? 0.7 : 1.0) * (mat ? 0.6 : 1.0);
  }
  // THE COMIC LOOK: the light in bands, then the hatching. Worked out on every pixel and chosen
  // after, so the derivatives inside are taken in straight-line code.
  if (uCabComic > 0.5) {
    float band;
    vec3 banded = cabComicBand(lit, base, band);
    float hatch = cabHatch(band);
    if (vTex > 0 && emis <= 0.0) lit = banded * (1.0 - hatch);
  }
  float kind = vCB.x;
  if (kind > 0.5 && kind < 1.5 && hasN) {
    // A polished metal: a ramp by where it faces, then what it reflects, then the glint.
    vec3 hv = normalize(vv + vec3(0.10, 0.62, 0.78));
    float nd = max(0.0, dot(n, hv));
    vec3 g = mix(vR0, vR1, pow(nd, 1.4));
    float dn = dot(vv, n);
    if (vCC.x >= 0.0) {
      vec3 rr = normalize(2.0 * dn * n - vv);
      vec3 env;
      if (rr.y > -0.15) {
        float hz = rr.z;
        vec3 sky = mix(vec3(0.894, 0.910, 0.925), vec3(0.463, 0.620, 0.839), clamp(hz * 1.6, 0.0, 1.0));
        vec3 gnd = mix(vec3(0.588, 0.549, 0.463), vec3(0.227, 0.251, 0.196), clamp(-hz * 3.0, 0.0, 1.0));
        env = mix(gnd, sky, clamp(hz * 30.0 + 0.5, 0.0, 1.0));
        // A skyline out the glass, so cabin chrome has an edge to reflect (envRich).
        float ridge = 0.015 + 0.05 * vnoise(normalize(rr.xy + vec2(1e-5)) * 2.5 + vec2(3.1, 7.7));
        env = mix(env, vec3(1.0, 0.988, 0.941), exp(-pow(hz - ridge, 2.0) / 0.0009) * 0.6);
        env = mix(env, mix(gnd, sky, 0.3) * 0.62, smoothstep(0.012, -0.012, hz - ridge) * clamp(hz * 60.0, 0.0, 1.0));
        env = mix(env * 0.06, env, day);
        env = mix(uCabEnvOn > 0.5 ? uCabBack : vec3(0.180, 0.110, 0.063), env, clamp((rr.y + 0.15) * 4.0, 0.0, 1.0));
      } else {
        float up = clamp(rr.z * 0.6 + 0.5, 0.0, 1.0);
        env = uCabEnvOn > 0.5 ? mix(uCabLow, uCabHigh, up * up) : mix(vec3(0.275, 0.173, 0.094), vec3(0.839, 0.769, 0.659), up * up);
        env = mix(env, vec3(0.973, 0.957, 0.910), exp(-pow(rr.z - 0.55, 2.0) / 0.01) * 0.45);
        env = mix(env * 0.4, env, day);
      }
      float fres = pow(1.0 - clamp(abs(dn), 0.0, 1.0), 5.0);
      g = mix(g, mix(env * vMA, env, fres * 0.6), vCC.x);
    }
    g = mix(g * uAmb, g, 0.35);
    float h = vCC.z;
    vec3 nj = normalize(n + (vec3(h, fract(h * 97.13), fract(h * 311.7)) - 0.5) * 0.5);
    vec3 Lg = uSunCOn > 0.5 ? uSunC : vec3(0.10, 0.62, 0.78);
    float tw = pow(max(0.0, dot(nj, normalize(vv + Lg))), 90.0) * vCC.y * (uSunCOn > 0.5 ? 1.6 * sunVis : 0.8);
    lit = mix(g, vec3(1.0, 0.980, 0.894), clamp(pow(nd, vCB.z) * 0.7 + tw, 0.0, 0.85));
  }
  if (kind > 1.5 && hasN && uNormalLit > 0.5) {
    // A lacquer: its own colour under a thin clear coat that reflects the glass and the cabin.
    vec3 hv = normalize(vv + vec3(0.10, 0.62, 0.78));
    float nd = max(0.0, dot(n, hv));
    float sheen = vCB.y * pow(nd, max(6.0, vCB.z * 0.6)) * (0.35 + 0.65 * day);
    float dn = dot(vv, n);
    vec3 rr = 2.0 * dn * n - vv;
    vec3 env = rr.y > -0.1 ? mix(vec3(0.157, 0.173, 0.204), vec3(0.886, 0.910, 0.941), day) : mix(vec3(0.118, 0.078, 0.047), vec3(0.588, 0.471, 0.353), day);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(abs(dn), 0.0, 1.0), 5.0);
    lit = mix(lit, env, clamp(vCB.w * fres, 0.0, 0.45));
    if (sheen > 0.004) lit = mix(lit, vec3(1.0, 0.965, 0.894), clamp(sheen, 0.0, 0.7));
  }
  if (uSunCOn > 0.5 && vCC.w > 0.5 && hasN) {
    float sp = vCB.y * pow(max(0.0, dot(n, normalize(vv + uSunC))), vCB.z) * uOutK * sunVis;
    if (sp > 0.004) lit = mix(lit, vec3(1.0, 0.973, 0.886), clamp(sp, 0.0, 1.0));
  }
  if (mat) lit = kind == 1.0 ? cabTop(lit * mix(1.0, cdMul, 0.85) * 0.76) : cabGloss(lit, base, n, vv, gloss, MB, sunVis, day);
  return lit;
}
#elif defined(WORLD)
// The walls' detail layers, for the street kit's lane and panels (RENDER_TUNE.kitTex), and how strongly; 0 until painted.
uniform highp sampler2DArray uDet; uniform float uStreetK;
${STREET_GLSL}
${STUFF_GLSL}
uniform sampler2D uLampG; uniform vec4 uLampK; uniform vec4 uLampD;   // the night on the ground and the street lamps in it (gl/lamp-ground.js)
${lampGlsl('ground', 'moon', 'grey')}
#endif
#ifdef WORLD
uniform mat4 uGroupM;
// ── A SHIP'S OWN MATERIALS (glass/echelon.js SHIP_TEX): -8 lacquer, -9 smoked glass, -10 laid teak, -11 a lit strip ──
// vLocal is hers in metres: x to starboard, y forward, z up from still water. A pane (-9) carries the length of the room
// behind it as well, its aft end in the hundreds of y and its fore end in the hundreds of z, in quarter metres from -40,
// and the glass looks into that box (interior mapping): the far wall, the floor and the lamps in the ceiling.
vec3 shipSurface(int kind, vec3 c, vec3 n) {
  vec3 v = normalize(uEye - vPos);
  if (dot(n, v) < 0.0) n = -n;
  float night = uMarkP.x, wet = uMarkP.y, nv = max(0.0, dot(n, v)), seen = kitSunVis(vPos), sunK = uMarkP.z * seen;
  if (kind == -11) return c * mix(0.62, 1.15, night);
  vec3 R = reflect(-v, n);
  // what a polished side shows: the sky over the horizon and the sea under it, broken by the ripple
  vec3 sky = mix(uMarkHor, uMarkTop, clamp(R.z * 1.7, 0.0, 1.0)) * (1.0 - 0.78 * night);
  float px = length(fwidth(vLocal.xz)), rip = vnoise(vec2(vLocal.y * 0.55 + uWaterT * 0.35, vLocal.z * 3.4 - uWaterT * 0.55));
  vec3 sea = mix(vec3(0.012, 0.035, 0.046), uMarkHor * 0.62, smoothstep(0.42, 0.86, rip) * clamp(1.0 - px * 1.5, 0.0, 1.0) + 0.12) * (1.0 - 0.8 * night);
  vec3 env = mix(sea, sky, smoothstep(-0.06, 0.05, R.z));
  float nl = max(0.0, dot(n, uMarkL)), k = (0.34 + 0.20 * (0.5 + 0.5 * n.z)) * mix(1.0, uMarkN.x, night) + 0.62 * nl * sunK;
  float nb = night * 0.32;
  if (kind == -10) {
    // planks 11 cm wide laid fore and aft, the seams caulked black; each its own tone, gone before it's finer than a pixel
    float w = 0.11, u = vLocal.x / w, fu = fwidth(u), id = floor(u), run = floor(vLocal.y / 2.6 + fract(id * 0.37));
    float tone = fract(sin(id * 12.99 + run * 4.13) * 43758.5), near = clamp(1.4 - fu * 1.6, 0.0, 1.0);
    float grain = vnoise(vec2(vLocal.x * 46.0, vLocal.y * 2.2)) - 0.5;
    c *= 1.0 + near * ((tone - 0.5) * 0.16 + grain * 0.14);
    float seam = 1.0 - smoothstep(0.05, 0.05 + max(fu, 0.03), min(fract(u), 1.0 - fract(u)));
    c = mix(c, vec3(0.05, 0.045, 0.042), seam * near * 0.85 * step(0.6, abs(n.z)));
    c *= 1.0 - 0.28 * wet;
    c = c * k * (1.0 - nb) + vec3(0.118, 0.149, 0.227) * nb;
    return mix(c, env, (0.02 + 0.5 * wet) * pow(1.0 - nv, 4.0));
  }
  float glint = pow(max(0.0, dot(R, uMarkL)), 420.0) * 2.2 + pow(max(0.0, dot(R, uMarkL)), 36.0) * 0.14;
  if (kind == -8) {
    float mx = max(c.r, max(c.g, c.b)), F = 0.075 + 0.925 * pow(1.0 - nv, 4.0);
    vec3 b = c * k * (1.0 - nb) + vec3(0.118, 0.149, 0.227) * nb * 0.35;
    return clamp(b * (1.0 - 0.6 * F) + env * F * mix(0.95, 0.4, smoothstep(0.35, 0.8, mx)) + glint * sunK, 0.0, 1.0);
  }
  // ── the glass ──
  float qa = floor((vLocal.y + 50.0) / 100.0), qb = floor((vLocal.z + 50.0) / 100.0);
  vec3 p = vec3(vLocal.x, vLocal.y - 100.0 * qa, vLocal.z - 100.0 * qb);
  float A = qa * 0.25 - 40.0, B = qb * 0.25 - 40.0, f0 = floor((p.z - 5.53) / 3.0) * 3.0 + 5.53, half_ = max(abs(p.x), 3.6);
  vec3 d = transpose(mat3(uGroupM)) * -v; d.y = -d.y; d = normalize(d);
  vec3 lo = vec3(-half_, min(A, p.y), f0 + 0.02), hi = vec3(half_, max(B, p.y), f0 + 2.9);
  vec3 tt = mix((lo - p) / min(d, -1e-4), (hi - p) / max(d, 1e-4), step(0.0, d));
  tt = max(tt, vec3(0.0)) + vec3(step(tt.x, 0.02), step(tt.y, 0.02), step(tt.z, 0.02)) * 99.0;
  float t = min(tt.x, min(tt.y, tt.z));
  vec3 q = p + d * t; q.z -= f0;
  float fade = clamp(1.5 - length(fwidth(vLocal.xy - vec2(0.0, 100.0 * qa))) * 1.6, 0.0, 1.0);
  vec3 room;
  if (t == tt.z) {
    // the floor's carpet and the ceiling's two runs of lamps
    float lamps = (1.0 - smoothstep(0.05, 0.12, abs(abs(q.x) - 1.7))) * step(0.5, fract(q.y * 0.55));
    room = d.z < 0.0 ? vec3(0.30, 0.24, 0.19) * (0.85 + 0.3 * vnoise(q.xy * 1.3)) : vec3(0.62, 0.58, 0.52) + vec3(2.2) * lamps * fade * night;
  } else {
    // a wall: panels, a picture on some, and the backs of the furniture against it
    float s = t == tt.x ? q.y : q.x, id = floor(s / 1.7), h = fract(sin(id * 91.7 + A * 3.1 + f0) * 4375.85), e = abs(fract(s / 1.7) - 0.5);
    room = mix(vec3(0.46, 0.34, 0.24), vec3(0.58, 0.51, 0.43), h) * (1.0 - 0.3 * smoothstep(0.46, 0.49, e) * fade);
    if (h > 0.55 && e < 0.27 && q.z > 1.15 && q.z < 2.05) room = mix(room, mix(vec3(0.12, 0.22, 0.30), vec3(0.62, 0.30, 0.18), fract(h * 7.3)), fade);
    if (q.z < 0.85 && h < 0.7) room *= 0.42;
    room *= 0.7 + 0.45 * smoothstep(0.0, 2.6, q.z);
  }
  float far = exp(-t * 0.07);
  vec3 lit = room * (vec3(0.34) * k * (0.5 + 0.5 * far) * (1.0 - night) + c * c * 1.25 * night * (0.35 + 0.65 * far));
  float F = 0.17 + 0.83 * pow(1.0 - nv, 4.0);   // (coated glass: it gives back more than a plain pane)
  return clamp(lit * vec3(0.80, 0.86, 0.92) * (1.0 - F) + env * F * 0.92 + glint * sunK, 0.0, 1.0);
}
#endif
// One lamp's pool on a mark, ground.js's poolLum and poolLight: white lamps only, since neon shows on
// a road by reflection, and inverse square above a lamp head so a tower beacon doesn't light the street.
float markPool(vec3 P, vec3 C, vec3 at) {
  float mx = max(C.r, max(C.g, C.b)), mn = min(C.r, min(C.g, C.b));
  float sat = mx > 1e-5 ? (mx - mn) / mx : 0.0;
  float lum = dot(C, vec3(0.299, 0.587, 0.114)) * (1.0 - smoothstep(0.15, 0.35, sat));
  vec2 rel = at.xy - P.xy;
  float h = max(0.14, P.z - at.z);
  float r2 = dot(rel, rel) + h * h;
  return lum * min(1.0, (0.33 * 0.33) / (h * h)) * ((h * h * h) / (r2 * sqrt(r2)));
}
void main() {
  if (vAlpha <= 0.002) discard;
  vec3 c = vColor;
  // A packed flip colour (writeQuad's rgb2): the base is what's left under it.
  vec3 flipC = vec3(-1.0);
  if (c.r >= 1.99) { vec3 k = floor(c * 0.5); flipC = (k - 1.0) / 255.0; c -= 2.0 * k; }
  float alpha = vAlpha;
  // Up here, in uniform flow: the pixel's step in the vehicle's frame and in the world, for the relief and the flake.
  vec3 lpX = dFdx(vLocal), lpY = dFdy(vLocal), wpX = dFdx(vPos), wpY = dFdy(vPos);
  // A skin with relief is its kind + 40; the branches below know the two plain codes, a skin (over 20) and a hull (11).
  int tex = vTex == 51 ? 11 : vTex > 40 ? vTex - 20 : vTex;
  vec3 N0 = vN;     // the normal everything below is lit by: vN, bent by the skin's relief
  // Set by the copper branch only: the bump it puts on the reflected normal, and how much of the
  // metal survives the verdigris (patina is matte).
#ifdef WORLD
  bool cu = vTex == 12 || vTex == -7;
#else
  const bool cu = false;
#endif
  vec3 cuN = vec3(0.0);
  float cuMet = 1.0;
  vec3 cuF0 = vec3(0.0);
  // ── THE MARKS, SHADED HERE RATHER THAN ON THE CPU (RENDER_TUNE.marksGPU) ─────────────────────
  // The AA batteries and the media lot (-2 plain, -3 metal, -4 glass) take makeShade
  // (glass/aa-emplacement.js), the statue (-5, and -6 for a face that never gets wet) statueShade,
  // and the statue's copper (-7) statueDiffuse before the copper branch below (windshield.js). The
  // colour that arrives is the base, unshaded. ⚠ THE NORMAL IS TURNED TO THE EYE HERE, PER PIXEL,
  // which is what the CPU did per face. That is what lets the faces be sent once: nothing in them
  // depends on where the camera is. The night tint and the sun share are the CPU's numbers exactly.
  // None of them is tinted by the sky below or lifted by the lamps as a wall is; the lamps reach them
  // as the road's pools instead (see below). Their night floor is uMarkN.x, not the walls' dim.
#ifdef WORLD
  bool mk = vTex <= -2 && vTex != -7;
#else
  const bool mk = false;
#endif
  vec3 mkAlb = c;   // the face's own colour, for the lamp pool below
  float kitG = 0.0; vec3 kitN = vec3(0.0, 0.0, 1.0);   // how polished a chrome walkway panel is, and its normal
#ifdef WORLD
  if (vTex <= -8) c = shipSurface(vTex, c, normalize(dot(vN, vN) > 0.0 ? vN : vec3(0.0, 0.0, 1.0)));
  if (vTex <= -2 && vTex >= -7) {
    vec3 n = dot(vN, vN) > 0.0 ? normalize(vN) : vec3(0.0, 0.0, 1.0);
    vec3 v = normalize(uEye - vPos);
    if (dot(n, v) < 0.0) n = -n;
    float night = uMarkP.x, day = 1.0 - night;
    // ── A PARK FACE'S GRAIN ──
    // Park faces carry their own tile's metres in vLocal (parkRec's lp); nothing else on -2 does, so
    // a zero vLocal is the signal mast and takes none. Three octaves of noise projected on the face's
    // main axis break up the flat colour: weathering on stone, the light through a leaf mass, the
    // grain of a slat. Each octave fades out before it's finer than a pixel, or it shimmers.
    if (vTex == -2 && dot(vLocal, vLocal) > 0.0 && vLocal.z < 900.0) {
      vec3 an = abs(n);
      vec2 gp = an.z > max(an.x, an.y) ? vLocal.xy : (an.x > an.y ? vLocal.yz : vLocal.xz);
      float gpx = max(length(fwidth(vLocal)), 1e-4);
      float g = 0.0, gw = 0.0, gf = 2.3, ga = 0.5;
      for (int o = 0; o < 3; o++) {
        float keep = 1.0 - smoothstep(0.18, 0.45, gpx * gf);
        g += (vnoise(gp * gf + float(o) * 17.3) - 0.5) * ga * keep; gw += ga;
        gf *= 3.1; ga *= 0.62;
      }
      c *= 1.0 + 0.42 * g / gw;
    }
    vec3 st = vec3(1.0, 0.0, 0.0);
    if (uStreetK > 0.0 && vLocal.z > 3999.0) {
      stuffSurface(vLocal, vPos.xy + uMarkW.xy, vPos.z, wpX, wpY, lpX.xy, lpY.xy, uStreetK, c, n, st);
      mkAlb = c;
    } else if (uStreetK > 0.0 && vLocal.z > 900.0) {
      streetSurface(vLocal, vPos.xy, vPos.xy + uMarkW.xy, wpX.xy, wpY.xy, uStreetK, c, n, st);
      mkAlb = c;   // the lamps light the stones too
    }
    if (vTex >= -4) {
      float nl = max(0.0, dot(n, uMarkL)), sky = 0.5 + 0.5 * n.z;
      // the sun's strength here, through the city's shadow (kitSunVis): every sun term below, light, highlight and glint, takes it
      float seen = kitSunVis(vPos), sunK = uMarkP.z * seen;
      float k = (0.34 + 0.20 * sky) * mix(1.0, uLampK.w > 0.5 ? 1.0 : uMarkN.x, night) + 0.62 * nl * sunK;
      // ── ITS NIGHT IS THE GROUND'S (gl/lamp-ground.js) ──
      // The share of its day colour the lawn beside it keeps, lamps and all, over what a high sun would have shown of it.
      // The lamps hang at 6 m, so a bridge or a wall that stands over them takes only the dark.
      float gk = 1.0;
      if (uLampK.w > 0.5) {
        gk = lampGround(vPos.xy, 0.0, 1.0 - smoothstep(0.30, 0.60, vPos.z));
        // ...and the moon's shadow, which the grass and the road have from the sheet laid under this (gl/ground-sun.js)
        float moon = uLampD.w * (1.0 - seen) * lampMoon(vPos.xy, gk);
        k = mix(k, (0.57 + 0.20 * sky + 0.23 * n.z) * gk * (1.0 - moon), night);
      }
      if (vTex == -2) k *= 1.0 - 0.22 * uMarkP.y;
      if (vTex == -3) { kitG = st.x; kitN = n; }
      float spec = 0.0;
      if (vTex != -2) {
        float nh = max(0.0, dot(n, normalize(uMarkL + v)));
        spec = pow(nh, vTex == -4 ? 40.0 : 18.0) * (vTex == -4 ? 0.9 : 0.42 + 0.4 * uMarkP.y) * sunK * st.x;
      } else if (st.z > 0.0) spec = pow(max(0.0, dot(n, normalize(uMarkL + v))), 14.0) * 0.16 * st.z * sunK;
      float nb = uLampK.w > 0.5 ? 0.0 : night * 0.32;
      c = clamp(c * k * (1.0 - nb) + vec3(30.0, 38.0, 58.0) / 255.0 * nb + spec, 0.0, 1.0);
      if (uLampK.w > 0.5) c = lampGrey(c, gk);
      // ── THE STREET KIT IN THE RAIN (uMarkW.z) ──
      // Chrome mirrors the sky, more so wet; standing water collects on the low faces (the lane) in a
      // world-fixed field and mirrors the sky with a hard sun glint. Up-facing faces only.
      if (uMarkW.z > 0.0 && vTex != -4 && n.z > 0.8) {
        float wet = uMarkP.y, nv = max(0.0, dot(n, v));
        vec3 R = reflect(-v, n);
        vec3 env = mix(uMarkHor, uMarkTop, clamp(R.z * 1.6, 0.0, 1.0)) * (1.0 - 0.75 * night);
        float fres = pow(1.0 - nv, 4.0);
        if (vTex == -3) {
          float mx = max(max(c.r, c.g), max(c.b, 1.0 / 255.0));
          float r = clamp((0.30 + 0.45 * fres) * (1.0 + 0.9 * wet) * uMarkW.z * st.x, 0.0, 0.88);
          c = mix(c, env * (0.55 + 0.45 * c / mx), r);
          c += pow(max(0.0, dot(R, uMarkL)), 60.0 + 200.0 * wet) * (0.5 + 0.9 * wet) * sunK * st.x;
        } else c = mix(c, env, st.y * pow(1.0 - nv, 3.0));   // tar seen low shows a little of the sky
        if (wet > 0.02 && vPos.z < 0.006) {
          vec2 pw = (vPos.xy + uMarkW.xy) * 4.0;
          float f = vnoise(pw) * 0.62 + vnoise(pw * 2.7 + 17.0) * 0.38;
          float level = mix(0.80, 0.42, wet), band = max(0.03, fwidth(f) * 1.5);
          float pud = smoothstep(level, level + band, f) * min(1.0, uMarkW.z);
          float wr = clamp(0.10 + 0.85 * fres, 0.0, 0.9);
          // ── AND THE CITY IN IT (uKitRefl.z, the main pass only) ──
          // The puddle mirrors the street's own reflection buffer, the one the ground's puddles read (gl/ground.js):
          // the signs, windows and lamps over the lane, laid over the sky where nothing stands above. Without it a
          // wet lane at night held only the sky's gradient, which at night is next to black. While it rains, drops
          // land in it and rings bend what it shows, as on the ground (uKitRefl.w the rain, faded off with distance
          // because a ring under a pixel is noise; by distance rather than fwidth, as this is deep in branches).
          vec3 sky = env;
          if (uKitRefl.z > 0.0) {
            vec2 ruv = reflUV(gl_FragCoord.xy / uKitRefl.xy);   // a kept mirror read where it was drawn (gl/mirror.js)
            float near = 1.0 - smoothstep(0.5, 1.3, length(uEye - vPos));
            if (uKitRefl.w > 0.001 && pud > 0.01 && near > 0.001) {
              vec2 rp = (vPos.xy + uMarkW.xy) / KIT_RAIN_CELL, rd = vec2(0.0);
              float rate = 0.55 + 1.1 * uKitRefl.w;
              for (int k = 0; k < 2; k++) {
                vec2 q = rp + float(k) * vec2(0.37, 0.61);
                vec2 cc = floor(q), fq = fract(q) - 0.5;
                float h = fract(sin(dot(cc, vec2(127.1, 311.7)) + float(k) * 17.13) * 43758.5453);
                float age = fract(uKitT * rate + h);
                vec2 d = fq - (vec2(fract(h * 13.7), fract(h * 71.3)) - 0.5) * 0.5;
                float r = length(d), w = (r - age * 0.45) / 0.05;
                rd += (r > 1e-4 ? d / r : vec2(0.0)) * (exp(-w * w) * (1.0 - age));
              }
              ruv += rd * (3.0 * uKitRefl.w * pud * near / uKitRefl.y);
            }
            vec4 im = texture(uKitReflT, ruv);
            sky = im.rgb + env * (1.0 - im.a);
            wr = clamp(wr * (0.6 + 0.4 * uKitRefl.z), 0.0, 0.95);
          }
          vec3 water = mix(c * 0.45, sky, wr) + pow(max(0.0, dot(R, uMarkL)), 300.0) * 1.2 * sunK;
          c = mix(c * (1.0 - 0.25 * wet), water, pud);
        }
        c = clamp(c, vec3(0.0), vec3(1.0));
      }
    } else if (vTex >= -6) {
      float wet = vTex == -6 ? 0.0 : uMarkP.y;
      float nvd = dot(n, v), nv = max(0.0, nvd), nl = max(0.0, dot(n, uMarkL2));
      float rz = 2.0 * nvd * n.z - v.z, up = clamp(rz * 1.6, 0.0, 1.0);
      vec3 env = rz > 0.0 ? mix(uMarkHor, uMarkTop, up) : uMarkG;
      float g5 = pow(1.0 - nv, 5.0);
      float mMet = (0.26 + 0.55 * g5) * (0.15 + 0.85 * day);
      float mFilm = (0.04 + 0.96 * g5) * (0.08 + 0.86 * wet) * (0.55 + 0.45 * day);
      float sum = mMet + mFilm;
      if (sum > 0.92) { mMet *= 0.92 / sum; mFilm *= 0.92 / sum; }
      float mx = max(max(c.r, c.g), max(c.b, 1.0 / 255.0));
      float k = (0.34 + 0.66 * nl) * (1.0 - 0.3 * wet) * (1.0 - mMet - mFilm);
      float spec = 0.0;
      if (uMarkP.w > 0.5) spec = pow(max(0.0, dot(n, normalize(uMarkL2 + v))), 10.0 + 54.0 * wet) * (0.28 + 1.07 * wet) * day * 0.8235;
      c = clamp(c * k + env * (mMet * c / mx + mFilm) + spec, 0.0, 1.0);
    } else {
      c = clamp(c * (0.34 + 0.66 * max(0.0, dot(n, uMarkL2))) * (1.0 - 0.3 * uMarkP.y), 0.0, 1.0);
    }
  }
#endif
  // Every textured face reads its surface here, once (surfaceTex above says why); each branch below uses it its own way.
  vec2 skin = vec2(1.0, 0.0);
#ifdef CABIN
  cdPx = dFdx(vLocal); cdPy = dFdy(vLocal); cdMx = dFdx(vRP); cdMy = dFdy(vRP); cdEx = dFdx(vED); cdEy = dFdy(vED);
  if (uCMat < 0.5)
#endif
#ifndef WORLD
  if (vTex > 0 && vTex != 10) skin = surfaceTex(vTex, vLocal, dot(vNL, vNL) > 0.01 ? normalize(vNL) : vec3(0.0, 0.0, 1.0));
#endif
#ifdef VEHICLE
  vec2 skinD = vec2(dFdx(gSkinH), dFdy(gSkinH));   // out here, in uniform flow
  if (vTex > 40 && dot(vN, vN) > 0.01) {
    vec3 n0 = normalize(vN);
    N0 = skinNormal(n0, skinD, lpX, lpY, wpX, wpY);
    // A vehicle that isn't yours has its sun baked in the colour, so the relief's share of it is put on here.
    if (uLmOn < 0.5) c *= clamp(1.0 + (dot(N0 - n0, uSun) * uSunK + (N0.z - n0.z) * 0.35) * 0.6, 0.5, 1.6);
  }
#endif
#ifdef CABIN
  if (vTex == 10) {
    // ── COCKPIT GLASS ─────────────────────────────────────────────────────────
    // Glass you look through, so it is nearly nothing straight on: what makes a pane apparent is
    // what it REFLECTS, which grows toward grazing (Fresnel), plus the handling marks on it. The
    // eye is the origin of the cockpit's own frame, so the view ray is just the position. Drawn as
    // film (no depth write) after the room, over a world that is already on screen, so the pane can
    // tint the view but never hide it.
    vec3 n = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
    vec3 d = normalize(vLocal);
    float dn = dot(n, d);
    if (dn > 0.0) { n = -n; dn = -dn; }
    vec3 R = d - 2.0 * dn * n;
    float fres = pow(1.0 - clamp(-dn, 0.0, 1.0), 4.0);
    vec3 tt = normalize(cross(n, abs(n.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
    vec2 uv = vec2(dot(vLocal, tt), dot(vLocal, cross(n, tt)));
    // Smudges and a wiped arc: slow blotches, and faint streaks along one diagonal.
    float smudge = smoothstep(0.55, 0.85, vnoise(uv * 7.0)) * 0.6 + smoothstep(0.7, 0.95, vnoise(uv * 23.0)) * 0.4;
    float streak = smoothstep(0.6, 1.0, vnoise(vec2((uv.x + uv.y) * 40.0, (uv.x - uv.y) * 2.0)));
    vec3 env = envAt(R.z);
    float glint = pow(max(0.0, dot(R, uSun)), 60.0) * uSunK;
    float a = clamp(0.065 + fres * 0.45 + smudge * 0.11 + streak * 0.05 + glint * 0.6, 0.0, 0.75);
    c = mix(vColor, env, 0.7) + glint * vec3(1.0, 0.97, 0.9);
    c = mix(c, vec3(0.86, 0.88, 0.9), smudge * 0.3);
    if (uUnder > 0.001) {
      float cg = causAt(causP(vPos), n, uWaterT, causSoft()) * causDepth();
      c = mix(c, vec3(0.62, 0.9, 0.86), cg * 0.35 * uUnder);
      a = clamp(a + cg * 0.1 * uUnder, 0.0, 0.8);
    }
    alpha = a * vAlpha;
  } else
#endif
#ifdef VEHICLE
  if (tex == 11) {
    // ── A HULL THAT HAS BEEN IN THE SEA ──────────────────────────────────────
    // The gelcoat texture, then what the water does to it: a dark scum band and weed tint along the
    // waterline, runs of salt streaking down the topsides from the deck edge, and a wet sheen that
    // fades up the side from wherever the last wave reached.
    c = max(c * skin.x + skin.y, 0.0);
    float hz = vLocal.z;                                   // metres up her own side
    // ⚠ FEATURES THAT READ FROM THE CHASE CAMERA. The gelcoat's own detail is sized for a surface a
    // foot from the eye and fades out long before a hull fills a quarter of the screen, which left
    // every face one flat value. These are metre-scale and fade only when genuinely sub-pixel.
    {
      vec3 hn = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
      float hpx = max(length(fwidth(vLocal)), 1e-5);
      if (abs(hn.z) > 0.72) {
        // Deck: a moulded non-skid diamond field, with smooth margins where a gutter runs.
        vec2 g = abs(fract(vec2(vLocal.x + vLocal.y, vLocal.x - vLocal.y) * 9.0) - 0.5);
        float dia = smoothstep(0.30, 0.22, max(g.x, g.y));
        c *= 1.0 - dia * 0.10 * fade(9.0, hpx) - 0.05;
        c *= 0.93 + 0.07 * vnoise(vLocal.xy * 1.7);        // sun-faded patches
      } else {
        // Topsides: lighter up at the sheer, darker toward the chine, and the laid-up panel seams
        // along her length as fine dark lines.
        c *= mix(0.80, 1.08, clamp(hz / 1.1, 0.0, 1.0));
        float along = abs(hn.x) > abs(hn.y) ? vLocal.y : vLocal.x;
        float seam = 1.0 - smoothstep(0.0, 0.012, abs(fract(along / 1.35) - 0.5) - 0.488);
        c *= 1.0 - seam * 0.22 * fade(1.0 / 0.024, hpx);
        c *= 0.94 + 0.10 * vnoise(vec2(along * 0.9, hz * 3.0));
      }
    }
    float wl = uWaterZ > -1e8 ? (uWaterZ - vPos.z) : -1.0; // + below the line
    float scum = smoothstep(-0.03, 0.0, wl) * (1.0 - smoothstep(0.0, 0.02, wl));
    c = mix(c, c * vec3(0.55, 0.62, 0.5), scum * 0.8);
    float runs = smoothstep(0.62, 0.95, vnoise(vec2(vLocal.x * 9.0 + vLocal.y * 9.0, hz * 0.6)));
    float up = clamp(hz / 1.4, 0.0, 1.0);
    c = mix(c, c * 0.78 + vec3(0.05, 0.05, 0.045), runs * up * 0.35);
    float wet = uWaterZ > -1e8 ? (1.0 - smoothstep(0.0, 0.03, vPos.z - uWaterZ)) : 0.0;
    c *= 1.0 - wet * 0.18;
  } else
#endif
#ifdef WORLD
  if (cu) {
    // ── COPPER, CAST AND KEPT ───────────────────────────────────────────────
    // A civic copper is waxed, so it stays copper: salmon where it is rubbed, a deeper russet
    // where the weather has had it, in slow blotches. Verdigris only survives where the wax can't
    // reach, as runs down the walls and pools on the ledges, and it is matte, so it takes the
    // metal away as well as changing the hue.
    vec3 fn = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
    float px = max(length(fwidth(vLocal)), 1e-5);
    vec3 tt = normalize(cross(fn, abs(fn.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
    vec3 bb = cross(fn, tt);
    vec2 uv = vec2(dot(vLocal, tt), dot(vLocal, bb));
    float mott = vnoise(uv * 1.6 + vLocal.z * 0.9) * 0.65 + vnoise(uv * 5.0 + 3.7) * 0.35;
    c *= mix(vec3(0.80, 0.72, 0.70), vec3(1.10, 1.04, 0.98), mott);
    // ⚠ THE MIRROR'S TINT IS THE METAL'S, NOT THE LIT COLOUR'S. The colour that arrives is already
    // lit, so on the shaded side it is dark, and a reflection tinted by it lets the blue sky through
    // nearly untouched: the far side of the figure read as grey steel. Copper's reflectance is a
    // property of copper, the same in sun and shade.
    cuF0 = vec3(0.95, 0.64, 0.54) * mix(vec3(0.82, 0.74, 0.72), vec3(1.06, 1.02, 0.98), mott);
    // The cast surface, as a slope: what makes the sheen break up across a face instead of
    // sliding over it like a coat of lacquer.
    float e = max(px * 1.5, 0.004);
    float cuH[5];
    for (int i = 0; i < (cu ? 5 : 0); i++) cuH[i] = cuHeight(uv + (i == 1 ? vec2(e, 0.0) : i == 2 ? vec2(-e, 0.0) : i == 3 ? vec2(0.0, e) : i == 4 ? vec2(0.0, -e) : vec2(0.0)), px);
    float h = cuH[0], gx = (cuH[1] - cuH[2]) / (2.0 * e), gy = (cuH[3] - cuH[4]) / (2.0 * e);
    cuN = -(gx * tt + gy * bb) * 0.006;
    c *= 1.0 + (h - 0.5) * 0.10;
    // Runs on a wall (uv.x is horizontal there, so the streaks are long in z), pools on a ledge.
    float wall = 1.0 - smoothstep(0.35, 0.7, abs(fn.z));
    float runs = smoothstep(0.58, 0.88, vnoise(vec2(uv.x * 7.0, vLocal.z * 0.8 + vnoise(vec2(uv.x * 2.0, 1.7)) * 2.0)));
    float pools = smoothstep(0.55, 0.85, vnoise(uv * 2.4 + 9.1)) * smoothstep(0.5, 0.9, fn.z);
    float pat = mix(0.06, clamp(runs * wall * 0.75 + pools * 0.8, 0.0, 1.0), fade(7.0, px));
    vec3 verd = vec3(0.34, 0.60, 0.50) * clamp(dot(c, vec3(0.299, 0.587, 0.114)) / 0.42, 0.25, 1.6);
    c = mix(c, verd, pat * 0.85);
    cuMet = 1.0 - pat * 0.9;
  } else
#endif
  if (tex > 20) { c = max(c * skin.x + skin.y, 0.0); }
  else if (vTex > 0) {
    vec2 tx = skin;
#ifdef CABIN
    // Comic: wood is painted its own way (cabWear), so its photographic grain goes altogether.
    if (uCabComic > 0.5) tx = vTex == 8 ? vec2(1.0, 0.0) : mix(vec2(1.0, 0.0), tx, uCabWear.w);
#endif
    c = max(c * tx.x + tx.y, 0.0);
  }
#ifdef CABIN
  if (vCB.x > -0.5 && vTex != 10) {
    if (uCabComic > 0.5 && vTex > 0) c = cabWear(c, vTex);
    c = cabinShade(c);
  }
#endif
  // PER PIXEL: the view ray changes across every face and the normal is smoothed across the
  // facets (upload), so a hub or a barrel carries one continuous reflection rather than a band per
  // face. A metal (vMetal > 0) takes the reflection tinted by its own colour; a clear coat
  // (vMetal < 0) only a sheen toward grazing. The sun glints where the reflected ray finds it.
  // ── THE WORLD AROUND THE PAINT ───────────────────────────────────────────
  // A painted face's colour is baked on the CPU against one sun and nothing else, so an aircraft
  // standing in a neon city at night looked exactly as it did at noon on a field. Every face that
  // carries a normal takes the tint of the half of the world it faces — sky above, ground below —
  // and a belly facing the ground goes a shade darker. Hue from the environment, not brightness,
  // or the night sky would just black the model out.
  // THE OWN SHIP'S SUN TERM, moved here from drawAircraftModel so its faces stay the same from frame
  // to frame: 0.82 + 0.5 · max(0, n·sun) · strength, on the face's own normal, as the CPU baked it.
  // The light follows the sun's strength: hard sun drops the shade side to uLmL.x and wraps the lit
  // side round a curve; with no sun it is an even 0.82. See shipLightOf in windshield.js.
  bool vPlain = uVPlain > 0.5 && vVeh > 0.5;
  float vComic = vPlain ? 0.0 : uVComic, vToon = vPlain ? 0.0 : uToon;
  if (uLmOn > 0.5 && dot(N0, N0) > 0.01) {
    float nl = dot(normalize(N0), uLmSun), d = max(0.0, nl), wv = (nl * 0.5 + 0.5) * (nl * 0.5 + 0.5);
    float lmFloor = mix(0.82, uLmL.x, uLmK);
    if (vComic > 0.5) {
      // Comic: the lit side at the key's lit share, the shadow at the shade floor, tinted as far as
      // the sun is strong (no sun, no shadow to paint).
      vec3 sh = mix(vec3(1.0), uVShade, ${COMIC.tint.toFixed(2)} * uLmK) * lmFloor * comicShadeK(nl);
      c *= mix(sh, vec3(lmFloor + uLmL.y * uLmK * ${COMIC.lit.toFixed(2)}), comicStep(nl));
    } else {
      // The cel look bands the ship's key, both its hard-sun and its wrapped curve, as the walls band theirs.
      if (vToon > 0.0) { d = mix(d, toonBands(d, uToonBands), vToon); wv = mix(wv, toonBands(wv, uToonBands), vToon); }
      c *= lmFloor + uLmL.y * mix(d, wv, uLmL.z) * uLmK;
    }
  } else if (vToon > 0.0 && uSunK > 0.0 && dot(N0, N0) > 0.01 && vTex != 10 && !mk) {
    // Every other vehicle's light is baked on the CPU ('rv'), smooth. The cel look swaps that smooth
    // key for a banded one: the face is divided by the walls' shade ramp at its own n.sun and
    // multiplied by the same ramp at the banded value, so a lit side and a shade side read as two tones.
    vec3 na = normalize(N0);
    if (dot(na, uEye - vPos) < 0.0) na = -na;
    float nd = dot(na, uSun), d = max(0.0, nd);
    if (vComic > 0.5) {
      // Comic: the same division gives the paint back, and the comic light puts it in two tones.
      vec3 sh = mix(vec3(1.0), uVShade, ${COMIC.tint.toFixed(2)} * min(uSunK, 1.0)) * TOON_SHADE * comicShadeK(nd);
      c = c / mix(TOON_SHADE, 1.0, d) * mix(sh, vec3(1.0), comicStep(nd));
    } else {
      float ramp = mix(TOON_SHADE, 1.0, toonBands(d, uToonBands)) / mix(TOON_SHADE, 1.0, d);
      c *= mix(1.0, ramp, vToon);
    }
  }
  // ── THE COAT'S OWN LOOK (FINISH_CODE in client/shared/vehicle-materials.js) ─────────────────
  // writeQuad sends a show coat as its strength minus 8 per code, so the strength decodes as before.
  float metIn = vMetal;
  int fin = 0;
  if (metIn < -6.0) { fin = int(floor((-metIn + 4.0) / 8.0)); metIn += 8.0 * float(fin); }
  if (dot(N0, N0) > 0.01 && metIn <= 0.0 && !mk) {
    vec3 na = normalize(N0);
    // The lock's faces (-1, marksGPU) are sent facing out of the hall, not toward the eye.
    if (vTex == -1 && dot(na, uEye - vPos) < 0.0) na = -na;
    vec3 a = envAt(na.z * 0.5);
    float al = max(dot(a, vec3(0.3333)), 0.04);
    vec3 tint = mix(vec3(1.0), a / al, 0.45);
    c *= tint * (0.82 + 0.26 * clamp(na.z * 0.5 + 0.5, 0.0, 1.0));
  }
  bool flatPlate = abs(metIn) >= 1.5;          // FLAT_TAG in smooth(): a flat plate or pane, no glint
  float mtl = flatPlate ? metIn - sign(metIn) * 2.0 : metIn;
  // A show coat's flake is read off the face's own frame, so it rides with the car.
  vec3 finGlint = vec3(0.0);
#ifdef VEHICLE
  if (fin > 0 && abs(mtl) > 0.001) {
    vec3 n = normalize(N0);
    vec3 d = normalize(vPos - uEye);
    if (dot(n, d) > 0.0) n = -n;
    float ndv = clamp(-dot(d, n), 0.0, 1.0), edge = 1.0 - ndv;
    vec3 R0 = d + 2.0 * ndv * n;
    vec3 base = c;
    float mx = max(max(base.r, base.g), base.b);
    vec3 hue = base / max(mx, 0.02);
    // What the coat sees along the mirror ray, softened a little (the flakes and the mica scatter round
    // it): the street round you over the sky. Its brightness is what lights pearl and chameleon.
    vec4 pr0 = probeAt(R0, 0.3);
    float seenL = dot(pr0.rgb + skyAt(R0, 0.3) * (1.0 - pr0.a), vec3(0.3333));
    if (fin == 6) {
      // ── GLASS ── a tinted pane is mostly a mirror at the edge and dark glass face on (Schlick,
      // F0 4%), with the world in it as sharp as the curve allows. A faint smear breaks the
      // reflection up the way a real screen's film of dust and wiper arcs does, and the sun is a
      // small hard spot in it, as it is in a windscreen, even on a flat pane.
      float sm = vnoise(vLocal.xy * 3.1 + vLocal.z * 1.7) * 0.6 + vnoise(vLocal.yz * 11.0) * 0.4;
      float F = 0.04 + 0.96 * pow(edge, 5.0);
      vec3 env = envRich(R0, max(0.01, fwidth(R0.z) * 1.5), skyAt(R0, 0.0));
      vec4 prG = probeAt(R0, 0.0);
      env = prG.rgb + env * (1.0 - prG.a);
      vec3 deep = base * (0.55 + 0.25 * ndv) + vec3(0.004, 0.010, 0.014);
      c = mix(deep, env, clamp(F * (0.85 + 0.3 * sm) + 0.06, 0.0, 0.92));
      float sd = max(0.0, dot(R0, uSun));
      finGlint = vec3(1.0, 0.97, 0.9) * uSunK * (pow(sd, 900.0) * 3.0 + pow(sd, 60.0) * 0.35 + pow(sd, 12.0) * 0.08 * sm);
      mtl = 0.0;   // the pane is done: no second coat over it
    } else {
      // ── THE FLAKE ── aluminium flakes a fraction of a millimetre across, lying nearly flat in the coat.
      // Each has its own tilt and flashes only when it's lined up between the sun and you, so the sparkle
      // gathers round the highlight, thins away from it and changes as either of you moves.
      // ⚠ A FLAKE IS NEVER BIGGER THAN IT IS, OR SMALLER THAN A PIXEL. The grid's cell is the flake's own
      // size, or a pixel and a half where that's bigger, in steps of two with the two nearest blended. A
      // cell standing for many flakes shows their average (a wider lobe, less bright), which is what
      // turns glitter into plain metallic paint as you back away. A fixed grid of 14 mm cells drew confetti.
      float d0 = fin == 2 ? 0.0011 : 0.00045, sig = fin == 2 ? 0.30 : 0.20;
      float foot = 0.7 * (length(lpX) + length(lpY)) * 0.5 + 1e-6;
      float lod = log2(max(foot * 1.7, d0) / d0), l0 = floor(lod), lf = lod - l0;
      vec3 an = abs(vNL), lq = vLocal + 64.0;
      vec2 q = an.z >= max(an.x, an.y) ? lq.xy : an.x > an.y ? lq.yz : lq.xz;
      vec3 t1 = normalize(abs(n.z) < 0.95 ? cross(n, vec3(0.0, 0.0, 1.0)) : cross(n, vec3(1.0, 0.0, 0.0))), t2 = cross(n, t1);
      vec3 Hs = normalize(uSun - d);
      float hn = dot(Hs, n);
      vec2 hs = vec2(dot(Hs, t1), dot(Hs, t2)) / max(hn, 0.08);   // the tilt a flake needs to flash
      float spark = 0.0, warm = 0.0;
      vec2 tl = vec2(0.0);
      for (int k = 0; k < 2; k++) {
        float sz = exp2(l0 + float(k)), cell = d0 * sz, wk = k == 0 ? 1.0 - lf : lf;
        vec2 g = q / cell, id = floor(g);
        uvec3 u = uvec3(uint(int(id.x)), uint(int(id.y)), uint(int(l0) + k + 7)) * 1664525u + 1013904223u;
        u.x += u.y * u.z; u.y += u.z * u.x; u.z += u.x * u.y; u ^= u >> 16u;
        u.x += u.y * u.z; u.y += u.z * u.x; u.z += u.x * u.y;
        vec3 r = vec3(u) / 4294967295.0;
        vec2 tilt = sig * sqrt(-log(max(1.0 - r.x, 1e-4))) * vec2(cos(r.y * 6.2832), sin(r.y * 6.2832));
        float lw = min(0.045 * sz, sig * 0.7);
        vec2 dv = hs - tilt;
        float at = length(g - id - 0.5 - (vec2(r.z, fract(r.z * 57.0)) - 0.5) * 0.3);
        float disc = mix(1.0 - smoothstep(0.32, 0.5, at), 1.0, clamp(foot / cell * 1.6, 0.0, 1.0));
        spark += wk * disc * exp(-dot(dv, dv) / (lw * lw)) * pow(0.045 / lw, 0.75);
        tl += wk * tilt; warm += wk * (r.z - 0.5);
      }
      float far = 1.0 / (1.0 + 0.45 * lod);         // how much one flake still stands out from the rest
      spark *= step(0.0, hn) * uSunK * 1.5;
      // What a flake shows of the sky and the street, against what the coat round it does: the grain.
      vec3 fn = normalize(n + t1 * tl.x + t2 * tl.y), fr = d - 2.0 * dot(d, fn) * fn;
      // A cell of many flakes averages them, so its contrast falls with the cell's size, not slowly as a flash's does:
      // a flat dark panel seen from across the street was a mosaic of squares.
      float one = exp2(-lod);
      vec4 pf = probeAt(fr, 0.45);
      float skyF = dot(skyAt(fr, 0.45) * (1.0 - pf.a) + pf.rgb, vec3(0.3333));
      float grain = clamp(skyF / max(seenL, 0.03) - 1.0, -0.7, 1.4) * one;
      // The street's own lights in a few of them, in the light's colour, off the probe's display value.
      // ⚠ ONLY WHAT IS BRIGHT IN IT: every flake catching a dull front made the coat a field of grey squares.
      vec3 pfv = pf.rgb / max(uProbeGain, 0.01);
      vec3 neonSpark = pfv * smoothstep(0.5, 1.0, max(max(pfv.r, pfv.g), pfv.b)) * (one * (fin == 2 ? 0.6 : fin == 1 ? 0.35 : 0.12));
      vec3 flakeCol = vec3(1.0);
      if (fin == 1 || fin == 2) {
        // Metallic flop: lighter and brighter where the flake faces you, darker toward the edge.
        c *= mix(0.42, 1.28, pow(ndv, 1.6));
        // The flakes lie under tinted lacquer, so what comes back off them is the paint's colour, not white,
        // and the crowd of them too small to see is a broad soft sheen round the highlight.
        flakeCol = mix(vec3(1.0), hue, fin == 2 ? 0.72 : 0.5) * (vec3(1.0) + vec3(0.12, 0.0, -0.12) * warm);
        float sheen = exp(-dot(hs, hs) / (sig * sig * 1.6)) * step(0.0, hn) * uSunK;
        c *= 1.0 + grain * (fin == 2 ? 0.20 : 0.09);
        c += mix(vec3(1.0), hue, 0.8) * (sheen * (0.10 + 0.30 * mx));
        finGlint = flakeCol * spark * (fin == 2 ? 1.0 : 0.45);
      } else if (fin == 3) {
        // ── PEARL ── a solid base under a clear coat full of mica, each flake coated with a film a
        // fraction of a wavelength thick. The film reflects one colour (the pearl, picked in the
        // booth; white pearl if none) and lets its complement through to the base. So the pearl
        // colour shows round the highlight, where light glances off the flakes toward you, and in the
        // bright sky the coat mirrors; away from it you see the base. A dark base swallows what passes
        // through, so the pearl reads strong; a light base shows it faintly, with a hint of the
        // complement off the highlight.
        vec3 pc = flipC.r >= 0.0 ? flipC : vec3(0.93, 0.95, 1.0);
        float lum = dot(base, vec3(0.299, 0.587, 0.114));
        float k = mix(1.15, 0.45, clamp(lum * 1.4, 0.0, 1.0));
        vec3 lit = c / max(base, vec3(0.02));
        float hl = clamp(dot(normalize(uSun - d), n), 0.0, 1.0);
        // Mica scatters round the mirror direction rather than in it: a broad lobe and a tight one.
        float spec = (pow(hl, 8.0) * 0.8 + pow(hl, 40.0) * 0.6) * uSunK;
        float sky = seenL * (0.35 + 0.65 * edge);
        float on = clamp(spec + sky * 0.5, 0.0, 1.4);
        vec3 comp = vec3(1.0) - pc / max(max(max(pc.r, pc.g), pc.b), 0.02);
        comp = mix(vec3(1.0), 0.75 + 0.5 * comp, lum * 0.5);
        c = c * mix(comp, vec3(1.0), clamp(on, 0.0, 1.0)) * (1.0 - 0.3 * clamp(on, 0.0, 1.0));
        c += pc * on * k * 0.55 * mix(lit, vec3(1.0), 0.5);
        finGlint = pc * spark * 0.4;
      } else if (fin == 4) {
        // Candy: coloured lacquer over a silver ground. The light goes further through the colour
        // at the edge, so it deepens there, and the silver under it glows the colour where lit.
        float path = 1.0 / max(ndv, 0.18);
        vec3 tint = clamp(hue, 0.0, 1.0);
        c = base * pow(tint, vec3((path - 1.0) * 0.9)) * mix(0.6, 1.1, ndv);
        float sd = max(0.0, dot(R0, uSun));
        finGlint = tint * tint * uSunK * (pow(sd, 6.0) * 0.55 + pow(sd, 30.0) * 0.6) + tint * spark * 0.5;
      } else if (fin == 5) {
        // ── CHAMELEON ── colour-shift pigment: flakes built of several films, over a black ground, so
        // the colour is the pigment's and turns with the angle the light meets the flake. The booth's
        // two colours are the ends of its travel: base face on, the shift colour at the edge, the
        // hue going round the short way between them and a little past at the very edge. With no
        // shift colour it travels a third of the wheel on its own. What you see is light off the
        // flakes, so it's bright where they catch the sun or the sky and near black away from it.
        vec3 hb = rgb2hsv(clamp(hue, 0.0, 1.0));
        vec3 hf = flipC.r >= 0.0 ? rgb2hsv(clamp(flipC / max(max(max(flipC.r, flipC.g), flipC.b), 0.02), 0.0, 1.0)) : vec3(fract(hb.x + 0.33), hb.y, 1.0);
        float dh = hf.x - hb.x; dh -= floor(dh + 0.5);
        float t = smoothstep(0.08, 0.92, edge) * 1.15;
        vec3 pig = hsv2rgb(vec3(fract(hb.x + dh * t), max(mix(hb.y, hf.y, min(t, 1.0)), 0.55), 1.0));
        float hl = clamp(dot(normalize(uSun - d), n), 0.0, 1.0);
        float catchL = (pow(hl, 6.0) * 0.9 + pow(hl, 30.0) * 0.5) * uSunK + seenL * 0.55;
        vec3 lit = c / max(base, vec3(0.02));
        c = pig * (0.08 * lit + clamp(catchL, 0.0, 1.3) * 0.75) * mix(mx, 1.0, 0.5);
        finGlint = pig * spark * 0.7;
      }
      finGlint += neonSpark;
    }
    if (vComic > 0.5) finGlint *= 0.0;
  }
#endif
  if (abs(mtl) > 0.001) {
    vec3 n = normalize(N0);
    vec3 d = normalize(vPos - uEye);
    if (dot(n, d) > 0.0) n = -n;
    if (cu) n = normalize(n + cuN);
    float dn = dot(d, n);
    vec3 R = d - 2.0 * dn * n;
    // ⚠ A FLAT PLATE SEES A BLURRED WORLD. Its reflected ray barely changes across the face, so the
    // sharp horizon in envAt turns the whole plate into one colour at once (the square of sky beside
    // the minigun). envSoft has no horizon line, only a slow gradient, so the small change in R.z
    // across a plate reads as a sheen running over it rather than a switch.
    // ⚠ NOT envRich, NOT EVEN AT A WIDE HORIZON: its clouds and skyline are a picture, and a flat plate
    // shows that picture whole, a square of sky over the gun (476d794fc did this; reverted).
    // A curve gets the horizon as sharp as its pixels allow, no sharper (shimmer).
    // The sky above the ridge comes off the cube (skyAt) at the level the face's roughness picks: a mirror
    // metal or a gloss coat near the top, satin lower down. A flat plate reads it far down the chain, for the
    // same reason it took envSoft: the small change in R across it reads as a sheen, not a switch.
    float rough = mtl > 0.0 ? 0.12 : mix(0.4, 0.06, coatGloss(mtl));
    vec3 env = flatPlate ? (uEnvCubeOn > 0.5 ? skyAt(R, 0.55) : envSoft(R.z)) : envRich(R, max(0.012, fwidth(R.z) * 1.5), skyAt(R, rough));
    // And the street round your own vehicle (probeAt; nothing for anybody else's): the signs, lamps and
    // fronts, as sharp as the surface is. ⚠ SHARP ON A FLAT PLATE TOO: the blur above is for a sky
    // picture that is one colour across a plate; the street is not, and the eye's own perspective
    // sweeps a plate's ray across a good piece of it, which is the neon sliding down a door.
    // The street covers the sky it stands in front of (its alpha), so a front darkens the coat behind it.
    vec4 prR = probeAt(R, rough);
    env *= 1.0 - prR.a;
    float fres = pow(1.0 - clamp(abs(dn), 0.0, 1.0), 5.0);
    if (mtl > 0.0) env += prR.rgb;
    if (mtl > 0.0) {
      // Tinted by the metal, but never below a floor: dark gun metal still reflects a good share of
      // the world, it only darkens it. Multiplied straight by a near-black it reflected nothing.
      // The untinted share (0.25 + Fresnel) is what reads as polish: a mirror shows the world in
      // its own colours, most of all at a grazing angle.
      // ⚠ COPPER KEEPS ITS OWN COLOUR IN THE MIRROR. It is a coloured conductor (its reflectance
      // is about 0.95, 0.64, 0.54 square on), so only the Fresnel edge goes toward white; with the
      // untinted floor every other metal takes, it read as a chrome figure with a pink cast.
      // And a statue reflects a plaza and a skyline as much as a sky, so the sky it sees is half
      // greyed: a pure blue in a copper mirror comes out mauve, which reads as paint.
      if (cu) env = mix(env, vec3(dot(env, vec3(0.299, 0.587, 0.114))), 0.5);
      vec3 t = cu ? env * cuF0 : env * clamp(c * 1.275 + 0.35, 0.0, 1.0);
      float raw = cu ? 0.08 + fres * 0.55 : 0.25 + fres * 0.5;
      c = mix(c, mix(t, env, raw), clamp((mtl * 1.1 + fres * 0.25) * cuMet, 0.0, 0.97));
    } else {
      // A glossy coat (coatGloss) takes more of the world at a grazing angle, outside only: see the
      // ⚠ on the highlight below for why a cabin keeps what it had.
      float sheen = 0.0, sheenCap = 0.6;
#ifndef CABIN
      // On the square of the grazing term, not the metal's fifth power, which lit only the last sliver
      // of a curve.
      float f3 = 1.0 - clamp(abs(dn), 0.0, 1.0);
      sheen = coatGloss(mtl) * 0.45 * f3 * f3; sheenCap = 0.7;
#endif
      c = mix(c, env, clamp(-mtl * (0.25 + 0.75 * fres) + sheen, 0.0, sheenCap));
#ifndef CABIN
      // The clear coat as a mirror for the street, over everything under it: Schlick from a floor a
      // little above glass's 4%, so the street reads sharp at a grazing angle and the base and flake
      // show face on. Added, not mixed: a reflection is light on top of the paint.
      // ⚠ THE PROBE IS DISPLAY LIGHT, NOT HDR. A neon tube is stored at 1.0, the same as white paint,
      // and a few percent of that is lost on the coat (measured: a grey wash, no sign in it). So the
      // bright texels are expanded back toward what they stand for (an inverse tone curve, x7 at full
      // and next to nothing below half), which keeps the dark fronts out and puts the tubes, the
      // lamps and the lit windows in the paint.
      float pm = max(max(prR.r, prR.g), prR.b) / max(uProbeGain, 0.01);
      pm *= pm;
      c += prR.rgb * (1.0 + 6.0 * pm * pm) * coatGloss(mtl) * (0.08 + 0.92 * fres);
#endif
    }
    // The sun in it: a tight hot core and a broad soft lobe around it, which is what makes polished
    // metal look wet. A flat plate gets the soft lobe only — the core on a plane lights the whole
    // face at once, the same way the horizon did.
    // Copper's highlight is copper-coloured until the grazing edge, and it carries a wide warm sheen
    // under a tighter lobe: the bump above moves both across a face, so a flat facet still shows a
    // highlight travelling over it rather than lighting all at once.
    float sd = max(0.0, dot(R, uSun));
    float core = flatPlate ? 0.0 : pow(sd, 140.0);
    float lobe = cu ? pow(sd, 24.0) * 0.30 + pow(sd, 5.0) * 0.16 : pow(sd, 14.0) * 0.28;
    vec3 gc = cu ? mix(vec3(1.0, 0.76, 0.58), vec3(1.0, 0.95, 0.90), fres) : vec3(1.0, 0.98, 0.93);
    float glint = (core + lobe) * uSunK * max(0.3, abs(mtl)) * cuMet;
    // ⚠ A CLEAR COAT IS A MIRROR FOR THE SUN, however little of the sky it shows. Scaled by the coat's
    // strength like a metal, a gloss paint (-0.22) caught 30% of a chrome highlight and the candy on
    // a racer read as poster paint. A glossy coat takes a highlight of its own on top: a hot one a
    // little wider than the core, and a soft bloom round it so it runs along a curve. Not on a flat
    // plate (it would light the whole pane at once, the same as the core), and not in a cabin, whose
    // panes are seen from behind the glass.
#ifndef CABIN
    if (mtl < 0.0 && !flatPlate) glint += coatGloss(mtl) * uSunK * (pow(sd, 6.0) * 0.2 + pow(sd, 40.0) * 0.6 + core * 0.6);
#endif
    // Comic: a hard white shape where the highlight is bright, and nothing round it. A fixed edge,
    // not fwidth: this branch is per face (vMetal), not uniform.
    if (vComic > 0.5) glint = smoothstep(0.16, 0.2, glint);
    c = mix(c, gc, clamp(glint, 0.0, 0.95));
  }
  c += finGlint;
  // ── THE CITY'S LIGHTS ON A SOLID ───────────────────────────────────────────
  // A face with a normal is a surface; one without is a light line or a lamp and keeps its colour.
  // Dimmed first so the lamps stand out of a darker plate, then each light weighed as the mass weighs
  // it: wrapped lambert, the reach from world.js, the same falloff. Without this the lock, the depot
  // and the bastions stood beside their own lamps as if the lamps were painted on.
  // ⚠ THE LAMPS GIVE BACK WHAT THE NIGHT TOOK, AND NO MORE: the wall lift's rule (context.js). This
  // added each lamp's colour straight onto the plate, with no albedo and no ceiling. A lamp reaches
  // about three tiles and an aircraft is a tenth of one, so every lamp in range lights the whole
  // hull at once, and on an airfield half a dozen runway and taxiway lights sit within a tile and a
  // half. They summed past 1, the bloom took the rest, and a parked helicopter at Coldwater Regional
  // was a white blob after dark. Now the lamps decide how far the dimmed colour climbs back toward
  // the undimmed one, tinted by their colour and capped at 1, so a hull under lamps is never
  // brighter than it is without the night.
  if (dot(N0, N0) > 0.01 && vTex != 10 && !mk) {
    vec3 undimmed = c;
    c *= uWLDim;
    vec3 n = normalize(N0);
    if (dot(n, uEye - vPos) < 0.0) n = -n;
    vec3 lamp = vec3(0.0);
#ifndef CABIN
    // What polish there is: bare metal, or a clear coat (coatGloss). The car's own lamps sit on its skin, so a light
    // within half a metre is left to its glow. Your own car has the street in its paint already (probeAt).
    vec3 shine = vec3(0.0), shV = normalize(uEye - vPos);
    float shG = mtl > 0.0 ? min(1.0, mtl * 1.2) : coatGloss(mtl);
    float shA = mtl > 0.0 ? 0.2 : mix(0.4, 0.12, shG), shF = mtl > 0.0 ? 0.7 : 0.05;
#endif
    if (uLGOn == 1) {
      // Every light whose reach covers this cell (gl/lightgrid.js, the wall's grid), not the twelve.
      uvec2 hc = lgCell(vPos.xy);
      for (uint k = 0u; k < hc.y; k++) {
        int li = lgAt(hc.x + k);
        vec3 P = lgP(li).xyz, LC = lgY(li).yzw;
        float LR = (lgY(li).x > 0.0 ? lgY(li).x : lgX(li).w);
        vec3 d = P - vPos;
        float dist = length(d);
        float att = clamp(1.0 - dist / max(0.001, LR), 0.0, 1.0);
        if (att <= 0.0) continue;
        float diff = max(0.0, (dot(n, d / max(0.001, dist)) + uWLWrap) / (1.0 + uWLWrap));
        lamp += LC * (pow(att, uWLFocus) * diff);
#ifndef CABIN
        if (uShine > 0.0 && shG > 0.0) shine += LC * (att * att * smoothstep(0.02, 0.05, dist) * lampSpec(d / max(0.001, dist), dist, n, shV, shA, shF));
#endif
      }
    } else {
      for (int i = 0; i < 12; i++) {
        if (i >= uWLN) break;
        vec3 d = uWLP[i] - vPos;
        float dist = length(d);
        float att = clamp(1.0 - dist / max(0.001, uWLR[i]), 0.0, 1.0);
        if (att <= 0.0) continue;
        float diff = max(0.0, (dot(n, d / max(0.001, dist)) + uWLWrap) / (1.0 + uWLWrap));
        lamp += uWLC[i] * (pow(att, uWLFocus) * diff);
      }
    }
    c += max(vec3(0.0), undimmed - c) * min(vec3(1.0), lamp);
#ifndef CABIN
    if (uShine > 0.0) c += lampSpecSum(shine * (uShine * shG), 0.9, vComic) * (1.0 - 0.6 * uProbeOn);
#endif
  }
  // ── THE ROAD'S LAMP POOLS, ON WHAT COVERS THE ROAD ─────────────────────────
  // The street kit is a mark laid over the ground pass, so ground.js's pools landed under it and a
  // street with lamps on it read darker than the buildings beside it. A lift toward the day colour,
  // the wall's rule, can't do this: the lane's asphalt is darker by day than the night's blue leaves
  // it. So it's the road's own term, into the headroom, weighted by the face's colour so a belt stays
  // darker than the chrome beside it. Up-facing faces only, as a pool lies on the ground.
  if (vTex <= -2 && vTex >= -4 && (uMarkN.y > 0.0 || uShine * kitG > 0.0) && uMarkP.x > 0.01 && dot(N0, N0) > 0.01 && abs(normalize(N0).z) > 0.5) {
    float pool = 0.0;
    vec3 shine = vec3(0.0), shV = normalize(uEye - vPos);
    if (uLGOn == 1) {
      uvec2 hc = lgCell(vPos.xy);
      // A cell lists up to 81 lights and most are neon, so the position decides first: past a tile a
      // pool is about 3% of its peak. Without this the loop cost 30% of a street-level frame.
      for (uint k = 0u; k < hc.y; k++) {
        int li = lgAt(hc.x + k);
        vec3 P = lgP(li).xyz;
        vec2 rel = P.xy - vPos.xy;
        float r2 = dot(rel, rel);
        if (r2 >= 1.0) continue;
        if (uMarkN.y > 0.0) pool += markPool(P, lgC(li).rgb, vPos);
        // The walkways are steel, so a sign over one lies down it toward you.
        if (uShine * kitG > 0.0) {
          vec3 d = P - vPos;
          float dist = max(0.001, length(d)), far = 1.0 - sqrt(r2);
          shine += lgY(li).yzw * (far * 0.65 * lampSpec(d / dist, dist, kitN, shV, 0.2, 0.45));
        }
      }
    } else {
      for (int i = 0; i < 12; i++) { if (i >= uWLN) break; pool += markPool(uWLP[i], uWLC[i] * 0.45, vPos); }
    }
    float lit = 1.0 - exp(-pool * uMarkN.y * uMarkP.x);
    c += lit * 0.6 * (0.3 + 0.7 * max(mkAlb.r, max(mkAlb.g, mkAlb.b))) * max(vec3(0.0), 1.0 - c);
    c += lampSpecSum(shine * (uShine * kitG), 0.6, 0.0) * max(vec3(0.0), 1.0 - c);
  }
  if (uUnder > 0.001 && vTex != 10) {
    vec3 nn = dot(N0, N0) > 0.01 ? normalize(N0) : vec3(0.0, 0.0, 1.0);
    float up = clamp(nn.z * 0.75 + 0.25, 0.0, 1.0);          // lit from the surface overhead
    float cn = causAt(causP(vPos), nn, uWaterT, causSoft()) * causDepth();
    float lum = dot(c, vec3(0.3333));
    c *= mix(vec3(1.0), vec3(0.42, 0.76, 0.86), uUnder);
    c += vec3(0.5, 0.82, 0.78) * cn * up * uUnder * (0.18 + 0.5 * lum);
  }
  // ── THE WATERLINE ─────────────────────────────────────────────────────────
  // A hull sitting in the sea: what is under the surface is seen through water, which takes red first
  // and blue last, so it goes green-blue and dark with depth; and a bright wet band marks where the
  // surface crosses her, which is what says where the water is from the side. uWaterZ is far below
  // the world whenever nothing is afloat.
  {
    float dz = uWaterZ - vPos.z;
    if (dz > 0.0) {
      // Per tile (7 m): red is mostly gone a couple of metres down, blue still half there at four.
      // It was 70/28/18, which turned anything a metre under into a flat teal shape.
      vec3 ext = exp(-dz * vec3(4.0, 1.4, 0.9));
      // Seen through a moving surface: the light on her ripples in bands (caustics) that slide with
      // the water, and the colour wavers with them. Fades in over the first few centimetres of depth.
      float wob = sin(vPos.x * 420.0 + sin(vPos.y * 310.0 + uWaterT * 2.1) * 2.0 + uWaterT * 1.6)
                * sin(vPos.y * 380.0 - uWaterT * 1.3 + sin(vPos.z * 500.0 + uWaterT) * 1.5);
      float fin = smoothstep(0.0, 0.006, dz);
      c *= 1.0 + wob * 0.28 * fin;
      c = c * ext + vec3(0.04, 0.2, 0.24) * (1.0 - ext);
    }
    float band = 1.0 - smoothstep(0.0, 0.004, abs(dz));
    c = mix(c, vec3(0.9, 0.96, 1.0), band * 0.75);
  }
  // ── A PANE (-4 as film) ──
  // Glass you look through: nearly clear face on, the sky in it toward grazing (Fresnel), and the
  // reflection bent by a slow ripple fixed to the pane, so the city behind wavers in its sheen as
  // drawn glass does when you move. Without it an opening with a pane in it read as a hole.
  if (vTex == -4 && alpha < 0.999) {
    vec3 n = dot(N0, N0) > 0.0 ? normalize(N0) : vec3(0.0, 0.0, 1.0);
    vec3 v = normalize(uEye - vPos);
    if (dot(n, v) < 0.0) n = -n;
    vec3 t1 = normalize(abs(n.z) < 0.9 ? cross(n, vec3(0.0, 0.0, 1.0)) : cross(n, vec3(1.0, 0.0, 0.0))), t2 = cross(n, t1);
    vec2 q = vec2(dot(vPos, t1), vPos.z) * 200.0;   // tiles: a ripple every 20 cm or so
    vec2 wv = vec2(sin(q.x * 1.3 + sin(q.y * 0.7) * 1.6), sin(q.y * 1.1 + sin(q.x * 0.9) * 1.4));
    vec3 nb = normalize(n + (t1 * wv.x + t2 * wv.y) * 0.06);
    float nv = max(0.0, dot(nb, v)), fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
    vec3 R = reflect(-v, nb);
    float night = uMarkP.x;
    vec3 env = mix(uMarkHor, uMarkTop, clamp(R.z * 1.6, 0.0, 1.0)) * (1.0 - 0.75 * night);
    // The city in it: a skyline of roofs along the reflected horizon, rising and falling with
    // bearing (from the unit vector, so no seam), dark against the sky, with lit windows in it after
    // dark. Glass shows it has glass in it by what it mirrors, and a gradient alone mirrors nothing.
    vec2 az = normalize(R.xy + vec2(1e-5));
    float ridge = 0.02 + 0.07 * vnoise(az * 6.0 + vec2(3.1, 7.7)) + 0.03 * step(0.62, vnoise(az * 23.0));
    float city = smoothstep(0.004, -0.004, R.z - ridge) * smoothstep(-0.12, -0.02, R.z);
    vec3 roofs = uMarkHor * (0.42 - 0.28 * night);
    vec2 cw = floor(vec2(az.x * 900.0 + az.y * 700.0, R.z * 420.0));
    roofs += vec3(1.0, 0.78, 0.48) * step(0.83, h21(cw)) * night * 0.55;
    env = mix(env, roofs, city);
    // soft diagonal sheens across the pane, sliding as the eye moves
    float ph = dot(vPos, t1) * 40.0 + vPos.z * 60.0 - dot(v, t1) * 6.0;
    float sheen = pow(max(0.0, sin(ph)), 8.0) * 0.35 + pow(max(0.0, sin(ph * 2.7 + 1.1)), 24.0) * 0.25;
    // the sun in it: a hard white core, a bloom round it that goes gold as the sun goes down, and
    // a long streak where the ripple smears it, so a facade catching the sun flares pane by pane
    float sd = max(0.0, dot(R, uMarkL)), low = 1.0 - clamp(uMarkL.z * 3.0, 0.0, 1.0);
    vec3 sunC = mix(vec3(1.0, 0.97, 0.9), vec3(1.0, 0.62, 0.28), low);
    float glint = pow(sd, 120.0) * 1.4 * uMarkP.z;
    float bloom = (pow(sd, 14.0) * 0.45 + pow(sd, 3.0) * 0.12 * low) * uMarkP.z;
    float r = clamp(fres + sheen * (1.0 - night * 0.7), 0.0, 0.92);
    c = mix(c, env, r / max(r + alpha, 1e-3)) + (glint + bloom) * sunC;
    alpha = clamp(alpha + r * (1.0 - alpha) + (glint + bloom) * 0.5, 0.0, 1.0);
  }
  // The ink, before the fog, where the walls take it.
  c = inkMix(c, length(vPos - uEye));
  c = mix(c, uFog, vFog);
  outColor = vec4(c * alpha, alpha);   // premultiplied, like every other layer on this canvas
}`, 'outColor');

const withCabin = (src) => src.replace('#version 300 es\n', '#version 300 es\n#define CABIN\n');
const VERT_C = withCabin(VERT), FRAG_C = withCabin(FRAG);
const withVehicle = (src) => src.replace('#version 300 es\n', '#version 300 es\n#define VEHICLE\n');
const VERT_V = withVehicle(VERT), FRAG_V = withVehicle(FRAG);
// The room's depth from the sun. A kind of -1 (a pane) is thrown out of the clip volume: glass lets
// the sun through.
const SH_VERT = `#version 300 es
in vec3 aLocal;
in vec4 aCB;
uniform mat4 uLightMat;
void main() { gl_Position = aCB.x < -0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : uLightMat * vec4(aLocal, 1.0); }`;
const SH_FRAG = `#version 300 es
precision mediump float;
void main() {}`;
const SHADOW_SIZE = 1024;


// A Map whose keys are held weakly and which can still be walked: get/has/set/delete/clear/size and `for (const [k, v] of
// m)`, which drops an entry whose key has been collected as it goes. `size` counts those until a walk passes them.
// (the solids' retained groups, keyed by their records: see retain's ⚠ A GROUP IS KEPT BY ITS RECORDS ARRAY WEAKLY)
export function weakKeyMap() {
  let refs = new WeakMap();
  const m = new Map();
  return {
    get(k) { const r = refs.get(k); return r ? m.get(r) : undefined; },
    has(k) { const r = refs.get(k); return !!r && m.has(r); },
    set(k, v) { let r = refs.get(k); if (!r) refs.set(k, r = new WeakRef(k)); m.set(r, v); return this; },
    delete(k) { const r = refs.get(k); if (!r) return false; refs.delete(k); return m.delete(r); },
    clear() { m.clear(); refs = new WeakMap(); },
    get size() { return m.size; },
    *[Symbol.iterator]() { for (const [r, v] of m) { const k = r.deref(); if (k === undefined) { m.delete(r); continue; } yield [k, v]; } },
  };
}

// RENDER_TUNE.smoothSolo (windshield.js sets it each frame): the smoothing memo leaves `alone` records out (smooth).
let SMOOTH_SOLO = true;
export function setSmoothSolo(v) { SMOOTH_SOLO = !!v; }
let SMOOTH_SEQ = 0;   // see smooth(): the pass stamp every solids layer draws from

// ── SMOOTHED NORMALS FOR THE METALS ──────────────────────────────────────────
// A metal face carries its own flat normal (`n`). A corner shared with a neighbouring metal face
// that meets it at under 60° takes the average of the two, so a round part reflects as one curve;
// a sharper corner keeps its edge. Keyed on the vertex position, which the faces of one mesh share.
// At module level so a caller can smooth a set once and keep it (smoothMetalSet, windshield.js's kept marks).
const FLAT_METAL = 0.55;   // share of its reflection a flat plate keeps; it reflects a BLURRED world (envSoft), never the sharp one (see smooth)
const FLAT_TAG = 2.0;      // decoded in the fragment shader: vMetal >= 1.5 is a flat plate of strength vMetal - 2
// ⚠ THE SAME GROUPING AS A STRING KEY, WITHOUT BUILDING ONE PER VERTEX. Corners are shared when
// their positions quantise to the same 1/4096-tile cell — that rule is unchanged. What changed is
// the lookup: the three cell numbers hash to an integer bucket and each bucket is checked for an
// EXACT triple match, so two corners that collide in the hash are still kept apart. The string
// version allocated three concatenations per vertex, twice, every frame, for every solid.
const cellHash = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) | 0;
// ⚠ POOLED (2026-12-05). Off a balcony the set changes every frame of a turn, so this ran every frame, and its map,
// buckets, cells and lists were the largest allocation in the solids pass. They're kept between calls now: the map
// is cleared, and cells and buckets are taken from pools reset at the start of each call (smoothReset).
const SM_AT = new Map(), SM_CELLS = [], SM_BUCKETS = [];
let smCellN = 0, smBucketN = 0;
function smoothReset() { SM_AT.clear(); smCellN = 0; smBucketN = 0; }
function smoothCell(at, v, create) {
  const x = (v[0] * 4096) | 0, y = (v[1] * 4096) | 0, z = (v[2] * 4096) | 0, h = cellHash(x, y, z);
  let b = at.get(h);
  if (b) for (let i = 0; i < b.length; i++) { const e = b[i]; if (e.x === x && e.y === y && e.z === z) return e.l; }
  if (!create) return null;
  let e = SM_CELLS[smCellN];
  if (!e) e = SM_CELLS[smCellN] = { x: 0, y: 0, z: 0, l: [] };
  smCellN++;
  e.x = x; e.y = y; e.z = z; e.l.length = 0;
  if (!b) { b = SM_BUCKETS[smBucketN] || (SM_BUCKETS[smBucketN] = []); smBucketN++; b.length = 0; at.set(h, b); }
  b.push(e);
  return e.l;
}
const SM_NONE = [];
// Each metal record's vertex normals (`vn`) and its metal code (`m`, from `m0`), from the set it's smoothed among.
// Returns the last record's `env`, which the layer takes as the frame's sky.
function smoothNormals(metals) {
  let env = null;
  smoothReset();
  const at = SM_AT;
  // ⚠ `sg`, A SMOOTHING GROUP: a record that carries one shares a corner only with records carrying the same. A South
  // Lock tile's faces carry their tile's, so they smooth alike whether the tile runs live on the stream or is kept and
  // smoothed alone (smoothMetalSet): blended with the next tile at the seam, a kept tile's normals came out different.
  // A record marked `alone` was smoothed with its own set before it got here (drawStatue's copper) and brings its
  // normals as `bent`: it shares a corner with nothing on the stream, so it isn't put in the map at all.
  for (const q of metals) { if (q.alone && q.bent) continue; for (const v of (q.mp || q.p)) smoothCell(at, v, true).push(q); }
  for (const q of metals) {
    if (q.m0 === undefined) q.m0 = q.m;
    q.m = q.m0;
    if (q.env) env = q.env;
    // A face that brings its own vertex normals (`bent`, one per point) keeps them, and is curved
    // by definition: a flat wall bowed in its normals alone, as the South Lock's end walls are,
    // reflects in bands the way the barrel roof over it does.
    if (q.bent) { q.vn = q.bent; continue; }
    let curved = false;
    // the record's own arrays are written again where it has them from last time (a record that comes back each frame)
    // ⚠ only arrays this record was given here (`_vnOwn` is the record itself): a copy made with a spread shares its
    // original's `vn`, and writing into that would change a kept group's normals behind its back
    const pts = q.mp || q.p, mine = q._vnOwn === q && q.vn && q.vn.length === pts.length;
    const vn = mine ? q.vn : (q.vn = new Array(pts.length));
    if (!mine) q._vnOwn = q;
    for (let k = 0; k < pts.length; k++) {
      const v = pts[k];
      let x = 0, y = 0, z = 0;
      for (const r of smoothCell(at, v, false) || SM_NONE) {
        if (r.sg !== q.sg) continue;
        const m = r.n, d = m[0] * q.n[0] + m[1] * q.n[1] + m[2] * q.n[2];
        if (d > 0.5) { x += m[0]; y += m[1]; z += m[2]; }
        // Curved = any neighbour turning away by less than a right angle: a five-sided gun barrel
        // (72° between facets) is a tube, not five plates, so it keeps its chrome.
        if (d > 0.05 && d < 0.999) curved = true;
      }
      const l = Math.sqrt(x * x + y * y + z * z) || 1, o = vn[k];
      if (mine && o) { o[0] = x / l; o[1] = y / l; o[2] = z / l; } else vn[k] = [x / l, y / l, z / l];
    }
    // ⚠ A FLAT METAL PLATE IS NOT A MIRROR. With no curved neighbour every pixel of the face
    // reflects along nearly the same ray, so the whole plate takes ONE colour off `envAt` — and
    // that function has a hard horizon line in it, so the plate flips from ground-dark to
    // sky-bright all at once as the view turns. On the Drake that was the minigun's yoke cheeks
    // and clamp caps turning into a bright square over the gun. A curved part keeps its full
    // reflection, because there the band walks across it; a plate keeps a sheen.
    // ⚠ AND THE SUN GLINT IS WORSE: `pow(dot(R, uSun), 90)` on one constant ray lights the WHOLE
    // plate or none of it, so at one exact angle the plate flashed white. A flat plate is sent as
    // FLAT_TAG + strength and the shader gives it the reflection without the glint floor.
    // A flat pane of CLEAR COAT (glass, negative) is the same story at grazing angles: Fresnel takes
    // the whole pane to one pale sky colour at once, which is the square that sat beside the gun.
    if (!curved && q.m > 0) q.m = FLAT_TAG + q.m * FLAT_METAL;
    else if (!curved && q.m < 0) q.m = -FLAT_TAG + q.m * FLAT_METAL;
  }
  return env;
}
// A set of metal records smoothed among themselves, once, for a caller that then keeps it as a retained group: a
// retained group is written with the `vn` and `m` its records carry, and is never smoothed on the stream.
// ⚠ Smoothed apart from whatever streams beside it, so where a kept part meets a streamed one the corner isn't shared.
export function smoothMetalSet(metals) { smoothNormals(metals); }
// The metal code smooth() gives a FLAT plate of strength `m` (see the ⚠ in smoothNormals): for a caller that smooths
// a set once and sends its faces with their normals as `bent`, which the stream then leaves as they are.
export function flatMetalCode(m) { return m > 0 ? FLAT_TAG + m * FLAT_METAL : m < 0 ? -FLAT_TAG + m * FLAT_METAL : m; }

// The street layer's program, polled and never waited on (core/program.js layerProgramAsync). Building the layer the
// first frame anything solid was near asked LINK_STATUS at once, and with a cold Direct3D shader cache that froze the
// page 14 s on a login at the Clone Facility. Poll `ready()` and pass `p` to createSolidsLayer once it's true.
export function solidsProgram(gl, opt = {}) {
  return opt.cabin ? layerProgramAsync(gl, VERT_C, FRAG_C, 'solids') : opt.vehicle ? layerProgramAsync(gl, VERT_V, FRAG_V, 'vehicles') : layerProgramAsync(gl, VERT, FRAG, 'solids');
}
export function createSolidsLayer(gl, opt = {}, prebuilt = null) {
  const CAP = handCaptureId('solids', gl);
  const cabin = !!opt.cabin;
  const VS = cabin ? VERT_C : opt.vehicle ? VERT_V : VERT, FS = cabin ? FRAG_C : opt.vehicle ? FRAG_V : FRAG, ST = cabin ? STRIDE + CAB + CABX : STRIDE;
  const prog = prebuilt || layerProgram(gl, VS, FS, 'solids');
  let lgLoc = null, tiLoc = null;

  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'),
    color: gl.getAttribLocation(prog, 'aColor'),
    alpha: gl.getAttribLocation(prog, 'aAlpha'),
    viewProj: gl.getUniformLocation(prog, 'uViewProj'),
    model: gl.getUniformLocation(prog, 'uModel'), gzOn: gl.getUniformLocation(prog, 'uGzOn'), gzWc: gl.getUniformLocation(prog, 'uGzWc'), gzTex: gl.getUniformLocation(prog, 'uGZTex'), gzRect: gl.getUniformLocation(prog, 'uGZRect'), gzK: gl.getUniformLocation(prog, 'uGZK'),
    attA: gl.getUniformLocation(prog, 'uAttA'), attB: gl.getUniformLocation(prog, 'uAttB'), attOn: gl.getUniformLocation(prog, 'uAttOn'),
    nMat: gl.getUniformLocation(prog, 'uNMat'), nMatOn: gl.getUniformLocation(prog, 'uNMatOn'),
    lmSun: gl.getUniformLocation(prog, 'uLmSun'), lmOn: gl.getUniformLocation(prog, 'uLmOn'), lmK: gl.getUniformLocation(prog, 'uLmK'), lmL: gl.getUniformLocation(prog, 'uLmL'),
    nScale: gl.getUniformLocation(prog, 'uNScale'),
    fog: gl.getUniformLocation(prog, 'uFog'),
    fogNear: gl.getUniformLocation(prog, 'uFogNear'),
    fogFar: gl.getUniformLocation(prog, 'uFogFar'),
    fogAmt: gl.getUniformLocation(prog, 'uFogAmt'),
    normal: gl.getAttribLocation(prog, 'aNormal'),
    metal: gl.getAttribLocation(prog, 'aMetal'),
    local: gl.getAttribLocation(prog, 'aLocal'),
    tex: gl.getAttribLocation(prog, 'aTex'),
    eye: gl.getUniformLocation(prog, 'uEye'),
    skyHor: gl.getUniformLocation(prog, 'uSkyHor'),
    skyTop: gl.getUniformLocation(prog, 'uSkyTop'),
    night: gl.getUniformLocation(prog, 'uNight'),
    sun: gl.getUniformLocation(prog, 'uSun'),
    sunK: gl.getUniformLocation(prog, 'uSunK'),
    waterZ: gl.getUniformLocation(prog, 'uWaterZ'),
    waterT: gl.getUniformLocation(prog, 'uWaterT'),
    kitFade: gl.getUniformLocation(prog, 'uKitFade'), det: gl.getUniformLocation(prog, 'uDet'), streetK: gl.getUniformLocation(prog, 'uStreetK'),
    retShift: gl.getUniformLocation(prog, 'uRetShift'),
    groupM: gl.getUniformLocation(prog, 'uGroupM'),
    under: gl.getUniformLocation(prog, 'uUnder'),
    underD: gl.getUniformLocation(prog, 'uUnderD'),
    wlN: gl.getUniformLocation(prog, 'uWLN'), wlP: gl.getUniformLocation(prog, 'uWLP'),
    wlC: gl.getUniformLocation(prog, 'uWLC'), wlR: gl.getUniformLocation(prog, 'uWLR'),
    shine: gl.getUniformLocation(prog, 'uShine'), wlDim: gl.getUniformLocation(prog, 'uWLDim'), wlWrap: gl.getUniformLocation(prog, 'uWLWrap'),
    wlFocus: gl.getUniformLocation(prog, 'uWLFocus'),
    markL: gl.getUniformLocation(prog, 'uMarkL'), markL2: gl.getUniformLocation(prog, 'uMarkL2'), markP: gl.getUniformLocation(prog, 'uMarkP'),
    markHor: gl.getUniformLocation(prog, 'uMarkHor'), markTop: gl.getUniformLocation(prog, 'uMarkTop'), markG: gl.getUniformLocation(prog, 'uMarkG'),
    markN: gl.getUniformLocation(prog, 'uMarkN'),
    markW: gl.getUniformLocation(prog, 'uMarkW'),
    kSunT: gl.getUniformLocation(prog, 'uKSunT'), kSunVP: gl.getUniformLocation(prog, 'uKSunVP'), kSun: gl.getUniformLocation(prog, 'uKSun'),
    ...Object.fromEntries(FIG_SHADOW_UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])),
    kSunNT: gl.getUniformLocation(prog, 'uKSunNT'), kSunNVP: gl.getUniformLocation(prog, 'uKSunNVP'), kSunN: gl.getUniformLocation(prog, 'uKSunN'),
    uLampG: gl.getUniformLocation(prog, 'uLampG'), uLampK: gl.getUniformLocation(prog, 'uLampK'), uLampD: gl.getUniformLocation(prog, 'uLampD'),
    kitReflT: gl.getUniformLocation(prog, 'uKitReflT'), kitRefl: gl.getUniformLocation(prog, 'uKitRefl'), kitT: gl.getUniformLocation(prog, 'uKitT'),
    reflH: gl.getUniformLocation(prog, 'uReflH'), reflRe: gl.getUniformLocation(prog, 'uReflRe'),
    envCube: gl.getUniformLocation(prog, 'uEnvCube'), envCubeOn: gl.getUniformLocation(prog, 'uEnvCubeOn'), envMaxLod: gl.getUniformLocation(prog, 'uEnvMaxLod'),
    probe: gl.getUniformLocation(prog, 'uProbe'), probeOn: gl.getUniformLocation(prog, 'uProbeOn'), probeMaxLod: gl.getUniformLocation(prog, 'uProbeMaxLod'), probeGain: gl.getUniformLocation(prog, 'uProbeGain'),
  };
  const wlP = new Float32Array(36), wlC = new Float32Array(36), wlR = new Float32Array(12);

  const vao = gl.createVertexArray();
  // One stream, set up once: the attribute pointers are recorded into the VAO here and never
  // touched again, and the storage grows by doubling instead of being reallocated every frame.
  // See gl/stream.js.
  const attrs = [[loc.pos, 3, 0], [loc.color, 3, 12], [loc.alpha, 1, 24], [loc.normal, 3, 28], [loc.metal, 1, 40], [loc.local, 3, 44], [loc.tex, 1, 56]];
  const cl = {};
  if (cabin) {
    for (const [name, n, off] of [['aCN', 3, 0], ['aCA', 4, 3], ['aCB', 4, 7], ['aCC', 4, 11], ['aR0', 3, 15], ['aR1', 3, 18], ['aMA', 3, 21], ['aRP', 3, CAB], ['aED', 4, CAB + 3]])
      attrs.push([gl.getAttribLocation(prog, name), n, (STRIDE + off) * 4]);
    for (const u of ['uKey', 'uUp', 'uOutK', 'uAmb', 'uBox', 'uNormalLit', 'uFloodRgb', 'uFloodK', 'uFloods', 'uFloodN', 'uGlows', 'uGlowC', 'uGlowN', 'uSunC', 'uSunCOn', 'uSunCK',
      'uCabBack', 'uCabLow', 'uCabHigh', 'uCabEnvOn', 'uShadow', 'uLightMat', 'uShadowOn', 'uShadowTexel', 'uWSun', 'uWVP', 'uWOn', 'uWTexel', 'uWBias',
      'uCabComic', 'uCabWear', 'uCabDirt', 'uCabShade', 'uCabInk', 'uCMat', 'uCDet', 'uCMa', 'uCMb', 'uCMc']) cl[u] = gl.getUniformLocation(prog, u);
  }
  const stream = makeVertexStream(gl, vao, ST, attrs, 8192);
  let data = new Float32Array(1 << 13);
  let count = 0;

  // A fan, so a triangle, a quad and the occasional ring out of the mesh builders all go through
  // one loop — the same shape ground.js fills for the same reason.
  // `mp` first: a cab record solves `p` only when read. The same pass collects the metals for smooth(),
  // into a fresh array (smooth keeps last frame's to compare against).
  const tris = (list, metals) => {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      n += Math.max(0, (q.mp || q.p).length - 2) * 3;
      if (metals && q.m && q.n) metals.push(q);
    }
    return n;
  };
  // The marks' frame (marksGPU), on the list rather than on each face: read once (see draw).
  let menv = null;

  // ── FILM: THE TRANSLUCENT THINGS A SOLID CARRIES ─────────────────────────────
  // A quad marked `film` (a rotor blade, its blur disc) is tested against depth and writes none, and
  // it goes at the END of the buffer so the caller can draw it as a second range after the opaque
  // world. Written into depth like a solid it would punch its own shape out of the floor and the
  // ground, which are drawn after this layer. `filmAt` is where that range starts, in vertices.
  let filmAt = 0;
  // The metals' smoothing is smoothNormals, at module level. `env` is the frame's sky, off a metal record.
  let env = null;
  // ⚠ A RECORD CAN COME BACK NEXT FRAME (the own ship's do, see drawAircraftModel), so this must be
  // idempotent: the flat-plate tag is applied to the record's ORIGINAL metal value (`m0`), never to
  // a value it already tagged. Points are grouped in the record's own frame (`mp`) where it has one,
  // so the answer does not move with the model; and when every metal record is the same object as
  // last time, last time's normals are still right and the work is skipped.
  // ⚠ THE SAME SET, NOT THE SAME ORDER. The normals are a function of which records are smoothed
  // together, never of their order, and the order changes every frame the camera turns (the world
  // loop draws far to near). Compared in order, a yard of memoised gate locks re-smoothed ~1,100 metal
  // faces every frame of a turn: 7.8 ms of an aircraft frame over Marrow. Each record is stamped with
  // the pass that last smoothed it, so "every record carries last pass's stamp and the count matches"
  // is set equality.
  // The stamp comes off one module-wide sequence, so two layers can never share a value.
  let smoothedN = 0, smoothPass = -1;
  // ⚠ AN `alone` RECORD DOESN'T COUNT TOWARD "THE SAME SET" (SMOOTH_SOLO, 2026-12-12). It brings its own normals
  // (`bent`) and shares a corner with nothing, so nothing else's normals depend on it; but it's usually made fresh each
  // frame (the statue's copper, a bastion's turning turret), and a fresh record in the set made the memo miss and
  // smooth the gate locks' ~800 faces again every frame on Marrow on foot. It's left out of the test, and on a hit each
  // is given what smoothNormals gives it: its metal code as sent and its own normals.
  function smooth(metals) {
    const solo = SMOOTH_SOLO;
    let n = 0, same = true;
    for (let i = 0; i < metals.length; i++) {
      const q = metals[i];
      if (solo && q.alone && q.bent) continue;
      n++;
      if (q._smoothed !== smoothPass) same = false;
    }
    same = same && n === smoothedN && n > 0;
    smoothPass = ++SMOOTH_SEQ;
    for (let i = 0; i < metals.length; i++) { const q = metals[i]; if (!(solo && q.alone && q.bent)) q._smoothed = smoothPass; }
    smoothedN = n;
    if (same) {
      for (const q of metals) {
        if (solo && q.alone && q.bent) { if (q.m0 === undefined) q.m0 = q.m; q.m = q.m0; q.vn = q.bent; }
        if (q.env) env = q.env;
      }
      return;
    }
    const e = smoothNormals(metals);
    if (e) env = e;
  }
  // ── ⚠ INCREMENTAL MODE: ONLY WHAT CHANGED GOES TO THE GPU ──────────────────────────────────
  // `upload(quads, model)` with a model matrix takes each face's LOCAL points (`q.mp`) and draws them
  // through that matrix. The cab interior is the one caller: it is rebuilt every frame in the same
  // order, and in its own frame almost none of it moves — only the needles, the wheel and a lamp or
  // two. So a quad unchanged since last frame is skipped, every other one is written and compared
  // with what was there last frame, and only the spans that differ are sent. Measured at ~1.9 ms of a cab frame to send the whole
  // buffer every frame for a room that had barely changed. Anything that changes the LAYOUT (a
  // different vertex count, a regrown buffer) sends everything, exactly as before.
  let model = null, prevCount = -1, dirty = [];
  let light = null, shadowDirty = false;
  // Last frame's buffer, as sent, and both buffers' bits: a bitwise compare is exact and needs no
  // Math.fround. A quad that wrote anything is compared over its own range only.
  let prev = null, prevBits = null, dataBits = null;
  // ⚠ AND A QUAD THAT IS THE SAME OBJECT, IN THE SAME SLOT, AT THE SAME OFFSET, IS NOT WRITTEN AT ALL.
  // The cab hands back last frame's record for every face the part memo returned unchanged (see
  // cabFace in windshield.js), and in this mode a record's floats are all local or per-face, so they
  // are the floats already in `data`. That holds only while the caller never edits a record it
  // re-sends: one that does must send a new object. The offset check catches a quad ahead of it
  // changing its vertex count, which moves everything after it. (A posed cockpit part is the one that
  // edits in place, and says so with `mv`: see slotV.)
  // `slotV`: a record's `mv`, for a posed cockpit part (interior-memo.js memoPosed) whose points moved
  // in place. The same record at the same slot with the same `mv` is skipped.
  const slotQ = [], slotO = [], slotV = [];
  // ⚠ AND WITH A LIST OF WHAT CHANGED, NOTHING ELSE IS LOOKED AT (windshield.js cabRoomPush, `quads.room`). Going through
  // a room of 10,000 records to skip each was 1 to 2 ms a cockpit frame, most of it cache misses. The list is taken only
  // by a layer that took the frame before it (`seq`), and only while every face keeps its length: anything else
  // returns false and the whole room is gone through. The glass has to be the list's tail, so a slot is a place in it.
  let roomSeq = -1, roomTail = false;
  function roomOnly(quads, only) {
    const n = slotQ.length;
    for (let c = 0; c < only.length; c++) {
      const i = only[c], q = quads[i], end = i + 1 < n ? slotO[i + 1] : count * ST;
      if (!q.mp || (q.m && q.n) || !!q.film !== !!slotQ[i].film || Math.max(0, q.mp.length - 2) * 3 * ST !== end - slotO[i]) return false;
    }
    dirty.length = 0;
    for (let c = 0; c < only.length; c++) {
      const i = only[c], q = quads[i], a = slotO[i];
      if (slotQ[i] === q && slotV[i] === q.mv) continue;
      const b = writeQuad(data, a, q, q.mp, q.mp.length);
      slotQ[i] = q; slotV[i] = q.mv;
      markDirty(a, b);
    }
    return true;
  }
  function ensurePrev() {
    if (!prev || prev.length !== data.length) { prev = new Float32Array(data.length); prevBits = new Int32Array(prev.buffer); }
    if (!dataBits || dataBits.buffer !== data.buffer) dataBits = new Int32Array(data.buffer);
  }
  function markDirty(a, b) {
    let i = a;
    while (i < b && dataBits[i] === prevBits[i]) i++;
    if (i === b) return;
    prev.set(data.subarray(a, b), a);
    const last = dirty.length ? dirty[dirty.length - 1] : null;
    if (last && a - last[1] <= 3 * ST) last[1] = b; else dirty.push([a, b]);
  }
  // `att` is the seat's attitude for the cab (see seatAtt in the vertex shader), so a banked or
  // pitched seat still sends local points and stays incremental.
  let attP = null;
  // `ship` is the own ship's frame state when this layer carries it in model space: `nmat` the
  // normal matrix, `sun`/`k` the sun term the CPU used to bake into every face (see the fragment
  // shader). Only read while a model matrix is set.
  let shipP = null;
  // One record's fan into `d` at `w`, from its points `P` (`len` of them); returns the next offset.
  // ⚠ THE RECORD IS READ ONCE PER QUAD, NEVER PER VERTEX. Records come from a dozen producers in a
  // dozen shapes, so every property read here is a megamorphic lookup, and this used to make four
  // per vertex: 5.6 ms of a loaded cockpit frame's 8.6 ms in uploadSolids, against 0.17 ms for the
  // GPU write. Each vertex goes through `putVertex` with its own point, normal and local point,
  // fetched from arrays the quad read once.
  function writeQuad(d, w, q, P, len) {
    const c = q.rgb, qa = q.a == null ? 1 : q.a;
    let r = c ? c[0] / 255 : 0, g = c ? c[1] / 255 : 0, b = c ? c[2] / 255 : 0;
    // A two-colour coat (pearl, chameleon) packs its flip colour over the base: 2 × (1 + flip byte)
    // added to each channel, which the shader peels off (see flipC).
    const f2 = q.rgb2;
    if (f2) { r += 2 * (1 + (f2[0] | 0)); g += 2 * (1 + (f2[1] | 0)); b += 2 * (1 + (f2[2] | 0)); }
    // A show coat (FINISH_CODE) rides on the coat's strength, 8 per code down: see the shader's metIn.
    const mk = (q.m || 0) < 0 && q.fin ? q.m - 8 * q.fin : (q.m || 0), tx = q.veh && !((q.tex || 0) < 0) ? (q.tex || 0) + VEH_TEX : q.tex || 0;
    const VN = q.vn, N0 = VN ? null : (q.amb ? q.n : null), LP = q.lp, C = cabin ? (q.cab || CAB_NONE) : null;
    const v0 = P[0], n0 = VN ? VN[0] : N0, l0 = LP ? LP[0] : null;
    PV[0] = r; PV[1] = g; PV[2] = b; PV[3] = qa; PV[4] = mk;
    // A smooth part (windshield.js drawAircraftModel): `vc` is the lit colour at each corner, in place of the face's one.
    // The flip colour packed over the base (above) stays whole.
    const K = q.vc;
    if (K && !C && K.length === len) {
      const fr = f2 ? 2 * (1 + (f2[0] | 0)) : 0, fg = f2 ? 2 * (1 + (f2[1] | 0)) : 0, fb = f2 ? 2 * (1 + (f2[2] | 0)) : 0;
      for (let i = 1; i + 1 < len; i++) for (let j = 0; j < 3; j++) {
        const at = j ? i + j - 1 : 0, k = K[at];
        PV[0] = fr + Math.max(0, Math.min(1, k[0] / 255)); PV[1] = fg + Math.max(0, Math.min(1, k[1] / 255)); PV[2] = fb + Math.max(0, Math.min(1, k[2] / 255));
        w = putVertex(d, w, P[at], VN ? VN[at] : N0, LP ? LP[at] : null, tx, C, null, null, false, 0);
      }
      return w;
    }
    if (C) {
      const CN = q.cvn && q.cvn.length === len ? q.cvn : null, R = q.rp && q.rp.length === len ? q.rp : null, E = q.box === true;
      if (E) { const a = P[0], b = P[1], c4 = P[3]; EDGE_WH[0] = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); EDGE_WH[1] = Math.hypot(c4[0] - a[0], c4[1] - a[1], c4[2] - a[2]); }
      for (let i = 1; i + 1 < len; i++) {
        w = putVertex(d, w, v0, n0, l0, tx, C, CN ? CN[0] : null, R ? R[0] : null, E, 0);
        w = putVertex(d, w, P[i], VN ? VN[i] : N0, LP ? LP[i] : null, tx, C, CN ? CN[i] : null, R ? R[i] : null, E, i);
        w = putVertex(d, w, P[i + 1], VN ? VN[i + 1] : N0, LP ? LP[i + 1] : null, tx, C, CN ? CN[i + 1] : null, R ? R[i + 1] : null, E, i + 1);
      }
      return w;
    }
    for (let i = 1; i + 1 < len; i++) {
      w = putVertex(d, w, v0, n0, l0, tx, C, null, null, false, 0);
      w = putVertex(d, w, P[i], VN ? VN[i] : N0, LP ? LP[i] : null, tx, C, null, null, false, 0);
      w = putVertex(d, w, P[i + 1], VN ? VN[i + 1] : N0, LP ? LP[i + 1] : null, tx, C, null, null, false, 0);
    }
    return w;
  }
  // ── RETAINED GROUPS ───────────────────────────────────────────────────────────────────────────
  // An array of records the caller hands back unchanged frame after frame (bayGroup in
  // windshield.js: a depot's shell, a hoodoo tile) is written ONCE into a buffer of its own and drawn
  // from there for as long as the same array keeps arriving. Arrays are placed end to end; when the
  // buffer is full it is rebuilt from this frame's groups alone, which is also what drops the ones no
  // longer seen. Drawn before the per-frame records, in buffer order: that differs from the sink's
  // order only for two translucent faces of two different groups overlapping on screen.
  // ⚠ A GROUP CARRIES NO FILM AND NO METAL. Film is drawn as its own range after the world and a
  // metal's smoothed normals depend on its neighbours; neither is handled here (bayGroup's promise).
  // ⚠ A FULL BUFFER KEEPS THE WORKING SET, NOT JUST THIS FRAME'S. Rebuilt from this frame's groups
  // alone, a turn that brings a different set of tiles into view every frame rebuilt it every frame,
  // which is the old per-frame write with extra steps. So it keeps every group seen in the last
  // RETAIN_KEEP frames and grows to twice that when they don't fit.
  const RETAIN_KEEP = 120;
  // ⚠ IN WORLD TILES LESS AN ANCHOR, NOT THE WINDOW'S FRAME (retainWorld). A group's records are in the
  // window's frame, so a recentre moves every one of them. The street kit and a replayed arm shift
  // their points in place and hand back the same array; each group is written as its points plus the
  // window's centre at the time, less the anchor, and drawn with uRetShift, the anchor less this
  // window's centre, so a recentre writes nothing. The anchor is the centre at the last full rebuild,
  // and a window RETAIN_REANCHOR tiles from it rebuilds the buffer: float32 near the tiles.
  // ⚠ A HIT IS CHECKED AGAINST THE WORLD, not taken on trust: an entry keeps its first point as written
  // and the centre it was written in, and a group whose first point no longer sits at the same place in
  // the world (moved in place by anything but the recentre) is written again. With no centre (`wc`
  // null, retainWorld 0) the centre is 0 and this is the old buffer.
  const RETAIN_REANCHOR = 48;
  // ⚠ A GROUP IS KEPT BY ITS RECORDS ARRAY WEAKLY (2026-12-18). A group is only ever found again by that array, so once
  // whatever made it lets it go (a beat of the street kit, a hover car rebuilt, a park's water) it can't come back, and
  // held here by a Map's key it stayed for RETAIN_TUNE.ms with every record and point: 930 groups and 50 MB in the street's
  // build worker from Residence 24's balcony. Now it goes at the next collection, and its range is a hole the next time
  // the arena looks for room (room1). Read as a Map of [recs, entry]: a dead one is dropped as it's passed.
  const BOX_PAD = 0.05, BOX_PADZ = 3;   // tiles: a group's box margin in x, y and (for the ground's height) z
  let ret = null, retCX = 0, retCY = 0;
  // ── THE HAND-OVER (glass-120.md phase 5 step 5) ─────────────────────────────────────────────────────────────
  // A layer made on a packing GL (gl/stream-tape.js makePackGL) is the half a build on its own thread runs: its streams
  // record their writes (makePackStream), and `hand()` gives them with the draw's state. A layer handed them
  // (`take(h)`) plays them and takes the state: the half the render thread runs. Apart from that, `__solidsTape`
  // sends this layer's own writes through a tape played at once, on one thread (scripts/perf/hand-check.mjs).
  const PACKER = gl.__packer === true;
  const taped = () => TAPE.on && !PACKER;
  const tapeFor = (st) => makeStreamTape(st.capacity, st.floor);
  const tapeDone = (t, st) => tapePlay(t, st);
  const ensureRet = () => {
    if (ret) return ret;
    const rv = gl.createVertexArray();
    // paged (setPage), each page its own buffer and VAO, or one buffer
    const st = pageMB > 0 ? makePagedStream(gl, ST, attrs, Math.floor(pageMB * 262144 / ST), 1 << 16) : makeVertexStream(gl, rv, ST, attrs, 1 << 16);
    return (ret = { vao: rv, stream: st, stage: new Float32Array(1 << 16), room: 0, used: 0, open: null, holes: [], map: weakKeyMap(), runs: [], n: 0, frame: 0, ax: 0, ay: 0 });
  };
  // What the draw reads that the upload set, as plain data (a postMessage clones it), and the tapes since the last hand.
  const descOf = () => ({ count, filmAt, menv, env, kitFade, light, shadowDirty, attP, shipP, model, retCX, retCY,
    ret: ret && { runs: ret.runs, n: ret.n, ax: ret.ax, ay: ret.ay, spans: (ret.spans || []).map((e) => ({ at: e.at, n: e.n, bx: e.bx, fade: e.fade, ka: e.ka, gx: e.gx })) } });
  function hand() {
    return { tapes: { ret: ret ? ret.stream.drain() : null, main: stream.drain() }, desc: descOf() };
  }
  function take(h) {
    const D = h.desc;
    // in the upload's order: the arena (retain) first, then the stream
    // `globalThis.__takeLog = []` (a harness's): each taking's ms, the arena's ops and the loose stream's apart
    const TL = globalThis.__takeLog, t0 = TL ? performance.now() : 0, g0 = TL && ret ? ret.stream.grows : 0;
    if (h.tapes.ret) ensureRet().stream.play(h.tapes.ret);
    const t1 = TL ? performance.now() : 0;
    stream.play(h.tapes.main);
    if (TL && TL.length < 4000) {
      const sum = (ops) => { const o = {}; for (const q of ops || []) { const k = q[0], n = k === 'a' ? q[3] : k === 'v' ? q[1] : q[2]; o[k] = (o[k] || 0) + 1; o[k + 'KB'] = Math.round((o[k + 'KB'] || 0) + n * 4 / 1024); } return o; };
      TL.push({ at: Math.round(t0), ret: +(t1 - t0).toFixed(1), main: +(performance.now() - t1).toFixed(1), r: sum(h.tapes.ret), m: sum(h.tapes.main), made: ret ? ret.stream.grows - g0 : 0, pages: ret ? ret.stream.pages : 0 });
    }
    ({ count, filmAt, menv, env, kitFade, light, shadowDirty, attP, shipP, model, retCX, retCY } = D);
    if (D.ret) { const R = ensureRet(); R.runs = D.ret.runs; R.n = D.ret.n; R.ax = D.ret.ax; R.ay = D.ret.ay; R.spans = D.ret.spans; }
    else if (ret) { ret.runs = []; ret.n = 0; ret.spans = []; }
  }
  // The placed groups moved without a build (windshield.js RENDER_TUNE.splitCars): `fn` is given the `car` a build put on a
  // group's matrix and answers with where it is now, or null to leave it. Written in place, since the runs and the spans
  // share the one array.
  function moveGroups(fn) {
    let n = 0;
    if (ret && ret.spans) for (const s of ret.spans) {
      const M = s.gx && s.gx.car ? fn(s.gx.car) : null;
      if (M) { for (let i = 0; i < 16; i++) s.gx[i] = M[i]; n++; }
    }
    return n;
  }
  // The moved vehicles' fans (`film` records, in the window's frame): a small stream of their own, sent every frame and drawn
  // after the build's film. Made when there's first one to draw.
  let lv = null;
  function live(quads) {
    const n = quads && quads.length ? tris(quads) : 0;
    if (!n) { if (lv) lv.n = 0; return 0; }
    if (!lv) { const v = gl.createVertexArray(); lv = { vao: v, stream: makeVertexStream(gl, v, ST, attrs, 1 << 14), data: new Float32Array(1 << 14), n: 0 }; }
    if (lv.data.length < n * ST) lv.data = new Float32Array(Math.ceil(n * ST * 1.5));
    let o = 0;
    for (const q of quads) o = writeQuad(lv.data, o, q, q.p, q.p.length);
    lv.stream.write(lv.data, n * ST);
    return (lv.n = n);
  }
  // The first `nFade` groups are the street kit's tiles, which fade in the shader: their runs stay apart
  // from the rest, and carry a third entry.
  // `ga`: each group's alpha, drawn as uKitFade.w (windshield.js bayGroup's ka); null is 1 for all. A run never spans two.
  // `gx`: each group's placement matrix (16 numbers, column-major, in the window's frame) or null.
  // This frame's spans in buffer order as draws, neighbours merged; with `keep`, only the spans it passes.
  function mergeRuns(spans, keep) {
    const runs = [];
    for (const s of spans) {
      if (keep && !keep(s)) continue;
      const last = runs.length ? runs[runs.length - 1] : null;
      if (last && last[0] + last[1] === s.at && last[2] === s.fade && last[3] === s.ka && last[4] === s.gx) last[1] += s.n;
      else if (!last || s.at >= last[0] + last[1]) runs.push([s.at, s.n, s.fade, s.ka, s.gx]);
      // else the same array twice in one frame: drawn once
    }
    return runs;
  }
  // The retained groups whose box reaches the view of `m` (column-major, the window's frame), as runs. A box goes only
  // when all of it is past one clip plane, as context.js's viewRuns. Inside a room the caller crops `m` to the window's
  // box (cullBox), so the street behind your own walls isn't sent: 9.6 ms of the SSAO pass's depth and as much again
  // in the main draw from Residence 24 (2026-12-07).
  const CPL = new Float64Array(24);
  function cullRuns(m) {
    const R = ret;
    if (!R || !R.spans) return R ? R.runs : null;
    let j = 0;
    for (const [r, sg] of [[2, 1], [0, -1], [0, 1], [1, -1], [1, 1], [2, -1]]) {
      CPL[j] = m[3] + sg * m[r]; CPL[j + 1] = m[7] + sg * m[4 + r]; CPL[j + 2] = m[11] + sg * m[8 + r]; CPL[j + 3] = m[15] + sg * m[12 + r];
      j += 4;
    }
    const ox = retCX, oy = retCY;
    return mergeRuns(R.spans, (s) => {
      const B = s.bx;
      if (!B || s.gx) return true;
      const X0 = B[0] - ox, Y0 = B[1] - oy, X1 = B[3] - ox, Y1 = B[4] - oy;
      for (let k = 0; k < 24; k += 4) {
        const a = CPL[k], b = CPL[k + 1], c = CPL[k + 2];
        if (CPL[k + 3] + (a > 0 ? a * X1 : a * X0) + (b > 0 ? b * Y1 : b * Y0) + (c > 0 ? c * B[5] : c * B[2]) < -1e-3) return false;
      }
      return true;
    });
  }
  // ⚠ THE KEPT GROUPS' ARENA IN PAGES (RENDER_TUNE.glArenaPage, MB a page; 0 one buffer; glass-120.md "Paging the arena").
  // On ANGLE's D3D11 a buffer written since its last draw is sent again whole when drawn, so a frame that kept one new
  // group cost the GPU about 9 ms in this pass at 1080p; paged, it sends the pages written. A change of size drops the
  // arena, so every kept group is written again (a packing layer's too, so the drawing half's tape fills its own).
  let pageMB = 0;
  function setPage(mb) {
    mb = mb > 0 ? +mb : 0;
    if (mb === pageMB) return;
    pageMB = mb;
    if (!ret) return;
    if (ret.stream.dispose) ret.stream.dispose();
    ret = null;
  }
  // ── ROOM FOR A NEW GROUP IN A PAGED ARENA (RENDER_TUNE.retainReuse; glass-120.md "The kept store never moves") ──
  // ⚠ A FULL ARENA USED TO BE PACKED TIGHT: every kept group copied into pages made for it, in one frame. On Marrow in
  // the real game that was 75 to 99 MB and 49 new pages, 70 ms of the street worker and then 0.7 to 1 s with no frame
  // at all while the GPU took them (2026-12-15). A page is drawn by its runs, so a gap in it costs nothing, and the
  // gaps are used again instead: `R.open` is the gap being filled, and when a group doesn't fit, the biggest gap there
  // is, found by letting go of the groups gone stale and reading what's left between the others. Only with no gap does
  // the arena grow, by a page. `R.used` is its end, `top` that end while a build is placing.
  // A gap under an eighth of a page is left alone, or a build's few groups land in as many pages and each is sent again
  // whole; unless the arena is over three times what's kept in it.
  const reuseOn = () => pageMB > 0 && RETAIN_TUNE.reuse !== 0;
  function room1(R, top, n, now, clock, keepFor) {
    const PF = Math.max(3, Math.floor(Math.floor(pageMB * 262144 / ST) / 3) * 3) * ST;
    const take1 = () => { const g = R.open, at = g[0]; g[0] += n; g[1] -= n; return at; };
    if (R.open && R.open[1] >= n) return take1();
    const pick = (least) => { const g = R.holes[0]; if (!g || g[1] < Math.max(n, least)) return false; R.open = R.holes.shift(); return true; };
    if (pick(PF / 8)) return take1();
    let live = 0;
    const on = [];
    for (const [recs, e] of R.map) { if (now - e.seen >= keepFor || tooOld(clock, e.t)) R.map.delete(recs); else { on.push(e); live += e.n * ST; } }
    on.sort((a, b) => a.at - b.at);
    R.holes = [];
    let end = 0;
    for (const e of on) { const at = e.at * ST; if (at > end) R.holes.push([end, at - end]); end = Math.max(end, at + e.n * ST); }
    if (top.v > end) R.holes.push([end, top.v - end]);
    R.holes.sort((a, b) => b[1] - a[1]);
    if (pick(top.v > live * 3 + PF * 4 ? 0 : PF / 8)) return take1();
    const more = Math.max(n, PF);
    R.open = [top.v, more]; top.v += more;
    return take1();
  }
  // one page's draw of a run (makePagedStream's `each`)
  let pageVao = null;
  const drawPage = (vao, first, count) => { if (vao !== pageVao) { gl.bindVertexArray(vao); pageVao = vao; } gl.drawArrays(gl.TRIANGLES, first, count); };
  function retain(groups, nFade = 0, wc = null, ga = null, gx = null) {
    if (!groups || !groups.length) { if (ret) { ret.runs = []; ret.n = 0; } return 0; }
    ensureRet();
    const R = ret, now = ++R.frame, clock = retainNow();
    // the arena's writes, straight to its stream or through a tape (TAPE)
    const RS = taped() ? tapeFor(R.stream) : R.stream;
    const cx = wc ? wc[0] : 0, cy = wc ? wc[1] : 0;
    retCX = cx; retCY = cy;
    // Too far from the anchor for float32: every group is written again about this centre.
    const far = Math.max(Math.abs(cx - R.ax), Math.abs(cy - R.ay)) > RETAIN_REANCHOR;
    if (far) R.map.clear();
    // `ex`, `ey`: the centre the records' points are in. A group kept from an earlier frame is put back
    // in the frame it was last proved in (its world point less its first point now), so it still hits
    // if it comes back unmoved.
    // ⚠ NO CPU MIRROR (as gl/retain.js): placed into `S`, whose float 0 is the arena's float `base`, and uploaded.
    // A rebuild writes every kept group again from its records, so nothing already on the GPU is ever read back.
    let S = R.stage, base = 0;
    const place = (recs, seen = now, ex = cx, ey = cy, t = clock) => {
      if (R.map.has(recs)) return;
      const at = R.used;
      let w = at - base;
      PUT_X = ex - R.ax; PUT_Y = ey - R.ay;
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      try {
        for (let i = 0; i < recs.length; i++) {
          const q = recs[i], P = q.p; w = writeQuad(S, w, q, P, P.length);
          for (let j = 0; j < P.length; j++) { const v = P[j]; if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0]; if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1]; if (v[2] < z0) z0 = v[2]; if (v[2] > z1) z1 = v[2]; }
        }
      } finally { PUT_X = 0; PUT_Y = 0; }
      w += base;
      const p0 = recs.length ? recs[0].p[0] : null;
      // its box in the world (x, y) and in z, for the view cull in draw (cullRuns); the ground's height (uGzOn) and a
      // placement matrix move it in the shader, so z is padded and a placed group is never culled
      const bx = x0 <= x1 ? [x0 + ex - BOX_PAD, y0 + ey - BOX_PAD, z0 - BOX_PADZ, x1 + ex + BOX_PAD, y1 + ey + BOX_PAD, z1 + BOX_PADZ] : null;
      R.map.set(recs, { at: at / ST, n: (w - at) / ST, seen, t, p0, x: p0 ? p0[0] + ex : 0, y: p0 ? p0[1] + ey : 0, bx });
      R.used = w;
    };
    let add = 0, quads = 0, hits = 0, miss = 0;
    for (const recs of groups) {
      quads += recs.length;
      let e = R.map.get(recs);
      // Its first point is still the same point, at the same place in the world, or it's written again
      // (its old range is a hole until the next rebuild, as a group no longer seen is).
      const had = !!e;
      if (e && e.p0 && (e.p0 !== recs[0].p[0] || Math.abs(e.p0[0] + cx - e.x) > 1e-6 || Math.abs(e.p0[1] + cy - e.y) > 1e-6)) { R.map.delete(recs); e = null; }
      if (e) { e.seen = now; e.t = clock; hits++; } else {
        add += tris(recs) * ST; miss++;
        // (`__retainTally = { who: {} }`: the groups written again, by size, keys and whether the array was known)
        const W = globalThis.__retainTally?.who;
        if (W) { const k = (had ? 'moved ' : 'new ') + recs.length + ' ' + Object.keys(recs[0] || {}).sort().join(','); W[k] = (W[k] || 0) + 1; }
      }
    }
    // `globalThis.__retainTally = {}` in the console sums, per frame, the groups found here and the ones written again
    const RT = globalThis.__retainTally;
    if (RT) { RT.frames = (RT.frames || 0) + 1; RT.hits = (RT.hits || 0) + hits; RT.miss = (RT.miss || 0) + miss; RT.floats = (RT.floats || 0) + add; if (miss && (far || (R.used + add > R.room && !(reuseOn() && R.room)))) RT.rebuild = (RT.rebuild || 0) + 1; }
    if (miss) {
      if (reuseOn() && !far && R.room) {
        // the new groups packed one after another in the stage, each put where `room1` finds it; neighbours go as one write
        if (add > R.stage.length && add <= (1 << 20)) R.stage = new Float32Array(Math.max(add, R.stage.length * 2));
        S = add <= R.stage.length ? R.stage : new Float32Array(add);
        const keepFor = hits < groups.length * STALE_HIT && !RETAIN_TUNE.warm ? 1 : RETAIN_KEEP, top = { v: R.used }, puts = [];
        let src = 0;
        for (const recs of groups) {
          if (R.map.has(recs)) continue;
          const at = room1(R, top, tris(recs) * ST, now, clock, keepFor);
          R.used = at; base = at - src;
          place(recs);
          const n = R.used - at, last = puts.length ? puts[puts.length - 1] : null;
          if (last && last[1] + last[2] === at) last[2] += n; else if (n) puts.push([src, at, n]);
          src += n;
        }
        R.used = top.v;
        if (R.used > RS.capacity) RS.reserve(Math.max(R.used, RS.capacity * 2));
        for (const [s, d, n] of puts) RS.writeAt(S, s, d, n);
      } else if (far || R.used + add > R.room) {
        R.open = null; R.holes = [];
        const keep = [];
        let need = add;
        // ⚠ A RECENTRE USED TO RE-KEY EVERY GROUP (armReplay and the kit handed back a new array, and
        // still do with retainWorld 0), and the working set kept above is then all dead: rebuilt with it,
        // a cockpit's resend frame wrote every street tile twice. A frame that finds under a quarter of
        // its groups here keeps only its own. See STALE_HIT in gl/retain.js.
        const keepFor = hits < groups.length * STALE_HIT && !RETAIN_TUNE.warm ? 1 : RETAIN_KEEP;
        // (by the clock too, and the room comes back down with what's kept: see RETAIN_TUNE in gl/retain.js)
        for (const [recs, e] of R.map) if (now - e.seen < keepFor && !tooOld(clock, e.t)) { keep.push([recs, e]); need += e.n * ST; }
        if (RETAIN_TUNE.ms > 0) R.room = Math.max(need * 2, 1 << 16);
        else if (need * 2 > R.room) R.room = Math.max(need * 2, R.room * 2, 1 << 16);
        // ⚠ THE KEPT GROUPS MOVED ON THE GPU, NOT WRITTEN AGAIN (`__retainCopy = false` in the console turns it off, 2026-12-07). A full arena was
        // rebuilt by packing every group kept from the last RETAIN_KEEP frames again from its records: 50 to 114 ms
        // on the frame it filled, four times in 800 frames of turning on Marrow on foot. Unless the anchor moves (`far`,
        // which changes every point written), what's kept is already on the GPU at the right values, so it's copied
        // into a scratch buffer packed tight, the arena regrown, and copied back; only this frame's new groups are packed.
        if (!far && keep.length && RETAIN_COPY.on && R.stream.canCopy) {
          keep.sort((a, b) => a[1].at - b[1].at);
          // each kept group's move, in floats: from where it is to where it goes, packed tight from 0 (gl/stream.js compact)
          R.map.clear();
          const moves = [];
          let w = 0;
          for (const [recs, e] of keep) {
            moves.push([e.at * ST, w, e.n * ST]);
            e.at = w / ST; R.map.set(recs, e); w += e.n * ST;
          }
          RS.compact(moves, w, R.room);
          R.used = w;
          if (add > R.stage.length && add <= (1 << 20)) R.stage = new Float32Array(Math.max(add, R.stage.length * 2));
          S = add <= R.stage.length ? R.stage : new Float32Array(add); base = R.used;
          const at0 = R.used;
          for (const recs of groups) place(recs);
          RS.writeAt(S, 0, at0, R.used - at0);
        } else {
        S = new Float32Array(need); base = 0;
        R.map.clear(); R.used = 0;
        // A full rebuild is where the anchor moves: to this centre.
        R.ax = cx; R.ay = cy;
        for (const [recs, e] of keep) { if (e.p0) place(recs, e.seen, e.x - e.p0[0], e.y - e.p0[1], e.t); else place(recs, e.seen, cx, cy, e.t); }
        for (const recs of groups) place(recs);
        RS.reserve(R.room);
        RS.write(S, R.used);
        }
      } else {
        if (add > R.stage.length && add <= (1 << 20)) R.stage = new Float32Array(Math.max(add, R.stage.length * 2));
        S = add <= R.stage.length ? R.stage : new Float32Array(add); base = R.used;
        const at0 = R.used;
        for (const recs of groups) place(recs);
        RS.writeAt(S, 0, at0, R.used - at0);
      }
    }
    if (RS !== R.stream) tapeDone(RS, R.stream);
    // ⚠ A GROUP GONE STALE LETS GO OF ITS RECORDS NOW (2026-12-18). The map's key is the records array, so an entry kept
    // every face it was written from alive; and with a paged arena (retainReuse) the stale ones were only let go when a
    // new group found no gap (room1). On a walk down Windrow Lane on Full that was 2,400 entries and 121 MB of records in
    // the street's build worker. Every 30 frames what room1 would drop goes now; its range is a gap that room1 finds
    // when it next reads them.
    if (now % 30 === 0 && R.map.size > groups.length) {
      for (const [recs, e] of R.map) if (now - e.seen >= RETAIN_KEEP || tooOld(clock, e.t)) R.map.delete(recs);
    }
    // This frame's ranges in buffer order, neighbours merged into one draw.
    const spans = groups.map((recs, i) => { const e = R.map.get(recs); e.fade = i < nFade; e.ka = ga ? ga[i] : 1; e.gx = gx ? gx[i] : null; return e; }).sort((a, b) => a.at - b.at);
    R.spans = spans;
    const runs = mergeRuns(spans, null);
    let n = 0;
    for (const r of runs) n += r[1];
    R.runs = runs; R.n = n;
    return quads;
  }
  // `fade`: { n, v }, the street kit's first `n` groups and uKitFade's four numbers (BAY_SINK.kitFade).
  let kitFade = null;
  // `wc`: [x, y], the map window's centre in world tiles, for the retained groups (retainWorld); null is 0.
  function upload(quads, mdl = null, lt = null, att = null, ship = null, groups = null, fade = null, wc = null, ga = null, gx = null) {
    if (CAP) handCapture(CAP, 'upload', arguments);
    attP = att; shipP = ship;
    light = lt; shadowDirty = !!(lt && lt.lightMat);
    kitFade = fade;
    const kept = retain(groups, fade ? fade.n : 0, wc, ga, gx);
    const RM = mdl && quads ? quads.room || null : null;
    const only = RM && RM.changed && RM.seq === roomSeq + 1 && roomTail && count > 0 && prevCount === count && slotQ.length === quads.length ? RM.changed : null;
    roomSeq = RM ? RM.seq : -1;
    if (only && roomOnly(quads, only)) {
      menv = quads.menv || null; env = quads.metalEnv || null; model = mdl;
      sendDirty(false);
      return quads.length + kept;
    }
    const metals = [];
    menv = (quads && quads.menv) || null;
    count = quads && quads.length ? tris(quads, metals) : 0;
    filmAt = count;
    // the frame's sky for the metals: a streamed metal brings its own (smooth, below); a frame whose metals are all in
    // retained groups (windshield.js markMetalKeep) has it handed over on the list
    env = (quads && quads.metalEnv) || null;
    const incr = !!mdl;
    model = mdl;
    if (!count) { prevCount = -1; return kept; }
    smooth(metals);
    let fresh = false;
    if (data.length < count * ST) { data = new Float32Array(Math.max(count * ST, 1 << 13)); fresh = true; }
    const full = !incr || fresh || count !== prevCount;
    prevCount = incr ? count : -1;
    dirty.length = 0;
    if (incr) ensurePrev();
    let o = 0, qi = 0;
    // One vertex into the buffer. Incremental mode writes the same way and finds what changed
    // afterwards, in one pass over two typed arrays (see `diffSpans`). Comparing as it wrote, one
    // closure call and one Math.fround per float, cost ~7 ms a cab frame for a room where nothing
    // had changed and nothing was sent. The record itself is read once, in writeQuad.
    const put1 = (q) => {
      const slot = qi++, a0 = o;
      const P = incr ? q.mp : q.p, len = (q.mp || q.p).length;
      if (incr && !full && slotQ[slot] === q && slotO[slot] === a0 && slotV[slot] === q.mv) { o += Math.max(0, len - 2) * 3 * ST; return; }
      o = writeQuad(data, o, q, P, len);
      if (incr) { slotQ[slot] = q; slotO[slot] = a0; slotV[slot] = q.mv; if (!full) markDirty(a0, o); }
    };
    let film = 0;
    roomTail = true;
    for (const q of quads) { if (q.film) film++; else { if (film) roomTail = false; put1(q); } }
    filmAt = o / ST;
    if (film) for (const q of quads) if (q.film) put1(q);
    if (incr) { slotQ.length = qi; slotO.length = qi; slotV.length = qi; if (full) prev.set(data.subarray(0, count * ST)); }
    else { slotQ.length = 0; slotO.length = 0; slotV.length = 0; }
    sendDirty(full);
    return quads.length + kept;
  }
  // A handful of scattered spans is cheaper as spans; past that the driver is better off with fewer, so neighbours are
  // joined over the gap between them, a wider gap each time round, until there are 48. (Past 48 it used to send the whole
  // buffer: the Leviathan's dials are 60-odd spans, and it sent its 10,964 faces every frame to change 1,000.)
  function sendDirty(full) {
    const up = taped() ? tapeFor(stream) : stream;
    for (let gap = 12 * ST; !full && dirty.length > 48; gap *= 2) {
      let k = 0;
      for (let i = 1; i < dirty.length; i++) { if (dirty[i][0] - dirty[k][1] <= gap) dirty[k][1] = dirty[i][1]; else dirty[++k] = dirty[i]; }
      dirty.length = k + 1;
      if (gap > count * ST) full = true;   // (never reached with spans in order; it can't loop for ever if they aren't)
    }
    if (full) up.write(data, count * ST);
    else for (const [a, b] of dirty) up.writeRange(data, a, b - a);
    if (up !== stream) tapeDone(up, stream);
  }

  // `opts.film` draws the film range instead of the solid one; see above.
  // ── THE SUN'S VIEW OF THE ROOM ─────────────────────────────────────────────
  // Depth only, from the sun, over the room's own box (light.lightMat, built in cab metres), once a
  // frame before the room's first draw. Faces are drawn by their LOCAL points (aLocal), so the same
  // map serves the level and the banked cockpit alike: the sun is turned into the cab frame instead.
  let sh = null;
  // `T` ({ fb, w, h }) is the caller saying what is bound, so nothing is asked of GL: each getParameter
  // or isEnabled is a round trip that drains the command queue, and this ran four of them every frame
  // a cabin was in view. Both callers in context.js pass it, with scissor off (drawInteriorAlone
  // disables it, world.js turns its split off before the interior) and blend turned back on by draw()
  // straight after. Without it (a bench calling the layer directly) the state is read back as before.
  function shadowPass(T) {
    // ⚠ CAPTURED BEFORE THE MAP IS BUILT, NOT AFTER. Building it binds its own framebuffer, and with
    // these two lines below that, the first call saved THAT as "the caller's" and put it back: the
    // room's first draw then went into its own shadow map while sampling it on unit 7, a feedback
    // loop the driver rejects, so the cabin was missing on the frame each scene built its map.
    const prevFb = T ? T.fb : gl.getParameter(gl.FRAMEBUFFER_BINDING), vp = T ? [0, 0, T.w, T.h] : gl.getParameter(gl.VIEWPORT);
    if (!sh) {
      // And the active unit's texture goes back after the build binds the new one on it.
      const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D);
      const p = gl.createProgram();
      gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, SH_VERT, 'cabin shadow vertex'));
      gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, SH_FRAG, 'cabin shadow fragment'));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('cabin shadow link: ' + gl.getProgramInfoLog(p));
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // ⚠ A PLAIN DEPTH READ, NOT THE COMPARE SAMPLER: through ANGLE on D3D11 the compare came back
      // saturated for the city's map (see gl/shadow.js), so both maps compare by hand.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      const svao = gl.createVertexArray();
      gl.bindVertexArray(svao);
      gl.bindBuffer(gl.ARRAY_BUFFER, stream.buf);
      const lL = gl.getAttribLocation(p, 'aLocal'), lB = gl.getAttribLocation(p, 'aCB');
      if (lL >= 0) { gl.enableVertexAttribArray(lL); gl.vertexAttribPointer(lL, 3, gl.FLOAT, false, ST * 4, 44); }
      if (lB >= 0) { gl.enableVertexAttribArray(lB); gl.vertexAttribPointer(lB, 4, gl.FLOAT, false, ST * 4, (STRIDE + 7) * 4); }
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, prevTex);
      sh = { p, tex, fbo, svao, ok, mat: gl.getUniformLocation(p, 'uLightMat') };
    }
    if (!sh.ok) { gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb); return false; }
    const scis = T ? false : gl.isEnabled(gl.SCISSOR_TEST), blend = T ? true : gl.isEnabled(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sh.fbo);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(sh.p);
    gl.uniformMatrix4fv(sh.mat, false, light.lightMat);
    gl.bindVertexArray(sh.svao);
    gl.drawArrays(gl.TRIANGLES, 0, filmAt);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    if (scis) gl.enable(gl.SCISSOR_TEST);
    if (blend) gl.enable(gl.BLEND);
    return true;
  }
  function cabinUniforms(ws) {
    const L = light || {};
    const v3 = (u, a, d) => { const x = a || d; gl.uniform3f(cl[u], x[0], x[1], x[2]); };
    v3('uKey', L.key, [0.5, 0.5, 0.5]); v3('uUp', L.up, [0, 0, 1]);
    gl.uniform1f(cl.uOutK, L.outK ?? 1); gl.uniform1f(cl.uAmb, L.amb ?? 1);
    const B = L.box || [-1, 1, -1, 1]; gl.uniform4f(cl.uBox, B[0], B[1], B[2], B[3]);
    gl.uniform1f(cl.uNormalLit, L.normalLit === 2 ? 2 : L.normalLit ? 1 : 0);
    v3('uFloodRgb', L.floodRgb, [0, 0, 0]); gl.uniform1f(cl.uFloodK, L.floodRgb ? (L.floodK || 0) : 0);
    const fl = L.floods || [];
    if (fl.length) gl.uniform4fv(cl.uFloods, fl);
    gl.uniform1i(cl.uFloodN, Math.min(8, fl.length / 4));
    // ⚠ Set on every draw, so a seat with no glows after one with them draws none.
    const gw = L.glows || [], gc = L.glowRgb || [];
    if (gw.length) { gl.uniform4fv(cl.uGlows, gw); gl.uniform3fv(cl.uGlowC, gc); }
    gl.uniform1i(cl.uGlowN, Math.min(6, gw.length / 4));
    v3('uSunC', L.sunC, [0, 0, 1]); gl.uniform1f(cl.uSunCOn, L.sunC ? 1 : 0); gl.uniform1f(cl.uSunCK, L.sunK || 0);
    const E = L.cabEnv; gl.uniform1f(cl.uCabEnvOn, E ? 1 : 0);
    v3('uCabBack', E && E.back, [0, 0, 0]); v3('uCabLow', E && E.low, [0, 0, 0]); v3('uCabHigh', E && E.high, [0, 0, 0]);
    // The comic cockpit, by seat (gl/house-style.js). ⚠ Set on every draw, on or off.
    const K = cabinComicOf(L.cls, L.variant);
    gl.uniform1f(cl.uCabComic, K ? 1 : 0);
    if (K) {
      gl.uniform4f(cl.uCabWear, K.wear[0], K.wear[1], K.wear[2], K.wear[3]);
      v3('uCabDirt', K.dirt); v3('uCabShade', K.shade); v3('uCabInk', K.ink);
    }
    // The painted materials: on once their layers are painted and up; until then, and with the switch off, the old grain.
    // ⚠ The sampler keeps its own unit either way: left on 0 beside a 2-D one it's a draw error, sampled or not.
    const want = L.detail > 0 ? cabinTextures(gl, L.detail > 1 ? 512 : 256) : null, dOn = !!want && want.ready();
    gl.uniform1i(cl.uCDet, CAB_DET_UNIT);
    gl.uniform1f(cl.uCMat, dOn ? (L.detail > 1 ? 2 : 1) : 0);
    if (dOn) {
      want.bind(CAB_DET_UNIT);
      const M = cabinMatTable();
      gl.uniform4fv(cl.uCMa, M.a); gl.uniform4fv(cl.uCMb, M.b); gl.uniform4fv(cl.uCMc, M.c);
    }
    const shOn = !!(L.lightMat && sh && sh.ok);
    gl.uniform1f(cl.uShadowOn, shOn ? 1 : 0);
    gl.uniform1f(cl.uShadowTexel, 1 / SHADOW_SIZE);
    if (L.lightMat) gl.uniformMatrix4fv(cl.uLightMat, false, L.lightMat);
    // ⚠ A SHADOW SAMPLER MUST ALWAYS HAVE A DEPTH TEXTURE BOUND, even when it isn't read, or the
    // draw is invalid on some drivers. Unit 7, clear of the atlas on 0.
    if (sh) { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, sh.tex); gl.uniform1i(cl.uShadow, 7); }
    // The city's map on unit 6; with none, the room's own map stands in so the sampler is never empty.
    const wOn = !!(ws && ws.tex && ws.vp && L.sunC && L.worldSun !== false);
    gl.uniform1f(cl.uWOn, wOn ? 1 : 0);
    if (wOn) { gl.uniformMatrix4fv(cl.uWVP, false, ws.vp); gl.uniform1f(cl.uWTexel, ws.texel || 0); gl.uniform1f(cl.uWBias, ws.bias || 0); }
    const wt = wOn ? ws.tex : (sh && sh.tex);
    if (wt) { gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, wt); gl.uniform1i(cl.uWSun, 6); }
    gl.activeTexture(gl.TEXTURE0);
  }
  let gzTag = null, gzTex = null;   // the ground's height planes (gl/ground-height.js)
  function draw(cam, cssH, opts = {}) {
    if (CAP && !opts.depthOnly) handCapture(CAP, 'draw', arguments);
    const first = opts.film ? filmAt : 0, n = opts.film ? count - filmAt : filmAt, nl = opts.film && lv ? lv.n : 0;
    // `cull`: a matrix to drop the retained groups outside of (cullRuns); the draw's own matrix is untouched
    const runs = !opts.film && ret && ret.n ? (opts.cull && RENDER_CULL.on ? cullRuns(opts.cull) : ret.runs) : null;
    if (!n && !nl && !(runs && runs.length)) return 0;
    if (cabin && !opts.film && shadowDirty && light && filmAt > 0) { shadowPass(opts.target); shadowDirty = false; }
    if (cabin && !sh) {
      // Build the map once even on a frame with no sun, so the sampler always has its texture.
      const keep = light; light = { lightMat: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) };
      try { shadowPass(opts.target); } finally { light = keep; }
    }
    gl.useProgram(prog); applyLinOut(gl, prog);
    if (cabin) cabinUniforms(opts.worldSun);
    // ⚠ THE CLIP RANGE IS THE CALLER'S WHEN IT STATES ONE. Every world client leaves it out and
    // gets exactly the matrix it always got — `viewProjMatrix` defaults to NEAR/FAR — which is what
    // makes this safe under the rig, the shed and the fauna at once. The interior states one
    // because it is INSIDE the ordinary near plane: a cab is about a twentieth of a tile deep and
    // NEAR is 0.06, so every surface of it is nearer than the nearest thing the world camera can
    // draw, and the whole room clips away to nothing. See drawInterior.
    gl.uniformMatrix4fv(loc.viewProj, false, opts.vp || viewProjMatrix(cam, cssH, opts.near, opts.far));
    gl.uniformMatrix4fv(loc.model, false, model || IDENT);
    // The ground's height on unit 14, for the world's solids only (not the own ship, not the cabin).
    const gz = !model && !cabin ? opts.gz : null, gzT = gz && gz.height;
    if (loc.gzOn) {
      gl.uniform1f(loc.gzOn, gzT ? 1 : 0);
      if (gzT && gzT !== gzTag) { gzTag = gzT; gzTex = uploadGroundHeight(gl, gzTex, gzT, 14); }
      bindGroundHeight(gl, loc, 14, gzTex, gzT, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
      gl.uniform2f(loc.gzWc, gz ? gz.wcx || 0 : 0, gz ? gz.wcy || 0 : 0);
    }
    // ⚠ SET ON EVERY DRAW, ON or OFF. A prewarmed program can be shared by more than one layer, and a
    // uniform left on by the ship's draw would light the next layer's faces with the ship's sun.
    const S = model ? shipP : null;
    gl.uniform1f(loc.nMatOn, S && S.nmat ? 1 : 0);
    if (S && S.nmat) gl.uniformMatrix3fv(loc.nMat, false, S.nmat);
    gl.uniform1f(loc.lmOn, S && S.sun ? 1 : 0);
    if (S && S.sun) {
      gl.uniform3f(loc.lmSun, S.sun[0], S.sun[1], S.sun[2]); gl.uniform1f(loc.lmK, S.k || 0);
      const L = S.light || SHIP_LIGHT_DEFAULT;
      gl.uniform3f(loc.lmL, L[0], L[1], L[2]);
    }
    if (cabin) {
      const A = model ? attP : null;
      gl.uniform1f(loc.attOn, A ? 1 : 0);
      if (A) { gl.uniform4f(loc.attA, A.cy, A.sy, A.cb, A.sb); gl.uniform4f(loc.attB, A.kr, A.ku, A.hr, A.hu); }
    }
    gl.uniform1f(loc.nScale, model ? 1 / Math.hypot(model[0], model[1], model[2]) : 1);
    const f = opts.fog;
    gl.uniform3f(loc.fog, f ? f.col[0] : 0, f ? f.col[1] : 0, f ? f.col[2] : 0);
    gl.uniform1f(loc.fogNear, f ? f.near : 1e9);
    gl.uniform1f(loc.fogFar, f ? f.far : 1e9 + 1);
    gl.uniform1f(loc.fogAmt, f ? f.amt : 0);
    // What the metals reflect (the sky the frame drew, handed over on the quads) and the eye they are
    // seen from. A buffer with no metal in it leaves these at harmless values the shader never reads.
    const e = eyePos(cam), E = env || {};
    gl.uniform3f(loc.eye, e[0], e[1], e[2]);
    const hor = E.hor || [214, 222, 230], top = E.top || [92, 136, 196], sn = E.sun;
    gl.uniform3f(loc.skyHor, hor[0] / 255, hor[1] / 255, hor[2] / 255);
    gl.uniform3f(loc.skyTop, top[0] / 255, top[1] / 255, top[2] / 255);
    gl.uniform1f(loc.night, E.night || 0);
    gl.uniform3f(loc.sun, sn ? sn[0] : 0, sn ? sn[1] : 0, sn ? sn[2] : 1);
    gl.uniform1f(loc.sunK, sn ? (E.sunK || 0) : 0);
    // The marks' frame (marksGPU), off the faces that carry it. ⚠ SET ON EVERY DRAW, for the ship's
    // sun's reason; a layer with no mark face in it reads none of these.
    const M = menv;
    if (M) {
      gl.uniform3f(loc.markL, M.L[0], M.L[1], M.L[2]); gl.uniform3f(loc.markL2, M.L2[0], M.L2[1], M.L2[2]);
      gl.uniform4f(loc.markP, M.p[0], M.p[1], M.p[2], M.p[3]);
      gl.uniform2f(loc.markN, M.n[0], opts.lampGround && loc.uLampK ? 0 : M.n[1]);   // with the lamp map the lamps are in the mark's night already, so no pool of its own
      gl.uniform4f(loc.markW, M.w ? M.w[0] : 0, M.w ? M.w[1] : 0, M.w ? M.w[2] : 0, 0);
      gl.uniform3f(loc.markHor, M.hor[0], M.hor[1], M.hor[2]); gl.uniform3f(loc.markTop, M.top[0], M.top[1], M.top[2]); gl.uniform3f(loc.markG, M.g1[0], M.g1[1], M.g1[2]);
    } else {
      gl.uniform3f(loc.markL, 0, 0, 1); gl.uniform3f(loc.markL2, 0, 0, 1); gl.uniform4f(loc.markP, 0, 0, 0, 0); gl.uniform2f(loc.markN, 1, 0); gl.uniform4f(loc.markW, 0, 0, 0, 0);
      gl.uniform3f(loc.markHor, 0, 0, 0); gl.uniform3f(loc.markTop, 0, 0, 0); gl.uniform3f(loc.markG, 0, 0, 0);
    }
    // The street kit's surfaces (RENDER_TUNE.kitTex, on the marks' frame): the array the walls have on the same unit.
    // ⚠ THE UNIT IS SET ON OR OFF: two samplers of different types left on one unit fail the draw.
    if (loc.det) {
      const kt = M && M.w && M.w[3] > 0 ? M.w[3] : 0, D = kt ? detailTextures(gl) : null, dOn = !!D && D.ready();
      if (dOn) D.bind(DETAIL_UNIT);
      gl.uniform1i(loc.det, DETAIL_UNIT); gl.uniform1f(loc.streetK, dOn ? kt : 0);
    }
    bindLampGround(gl, loc, LAMP_UNIT, M ? opts.lampGround || null : null);
    // The kit's puddles read the street's reflection buffer (world.js 'kitRefl', the main pass only, so the mirror
    // pass never reads the buffer it's drawing into). ⚠ ITS OWN UNIT, BOUND TO NULL WHEN OFF: a sampler left on a
    // unit that holds the frame's own target is a feedback loop the draw refuses, sampled or not.
    const KR = M && M.w && M.w[2] > 0 && opts.kitRefl && opts.kitRefl.tex ? opts.kitRefl : null;
    if (loc.kitReflT) {
      gl.activeTexture(gl.TEXTURE0 + KIT_REFL_UNIT); gl.bindTexture(gl.TEXTURE_2D, KR ? KR.tex : null); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.kitReflT, KIT_REFL_UNIT);
    }
    gl.uniform4f(loc.kitRefl, KR ? KR.w || 1 : 1, KR ? KR.h || 1 : 1, KR ? Math.min(1, KR.gain || 0) : 0, KR ? Math.min(1, KR.rain || 0) : 0);
    gl.uniform1f(loc.kitT, KR ? KR.time || 0 : 0);
    bindReflReproj(gl, loc.reflH, loc.reflRe, KR ? KR.H || null : null);
    // the city's sun map for the marks (context.js worldSun, 'kitSun'): the kit's lane in the buildings' shadows. Its own
    // unit, bound to null when there's none, for the reason over KIT_REFL_UNIT.
    const KS = M && opts.kitSun && opts.kitSun.tex ? opts.kitSun : null;
    if (loc.kSunT) {
      gl.activeTexture(gl.TEXTURE0 + KIT_SUN_UNIT); gl.bindTexture(gl.TEXTURE_2D, KS ? KS.tex : null); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.kSunT, KIT_SUN_UNIT);
    }
    if (KS) gl.uniformMatrix4fv(loc.kSunVP, false, KS.vp);
    gl.uniform3f(loc.kSun, KS ? 1 : 0, KS ? KS.texel || 0 : 0, KS ? KS.bias || 0 : 0);
    const KN = KS && opts.kitSunN && opts.kitSunN.tex ? opts.kitSunN : null;
    if (loc.kSunNT) {
      gl.activeTexture(gl.TEXTURE0 + KIT_SUN_N_UNIT); gl.bindTexture(gl.TEXTURE_2D, KN ? KN.tex : null); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.kSunNT, KIT_SUN_N_UNIT);
    }
    if (KN) gl.uniformMatrix4fv(loc.kSunNVP, false, KN.vp);
    gl.uniform3f(loc.kSunN, KN ? 1 : 0, KN ? KN.texel || 0 : 0, KN ? KN.bias || 0 : 0);
    // the people's fine map, on its own unit and bound to null when there's none (M: the marks' pass only)
    bindFigShadow(gl, loc, KIT_FIG_UNIT, M && opts.kitFig && opts.kitFig.tex ? opts.kitFig : null);
    // The sky cube (context.js `skyCube`, the frame's envcube.js texture) for every coat and metal, and the street
    // probe (gl/car-probe.js) for the own ship's alone. ⚠ Both bound on every draw, to a cube or to null, on units
    // of their own, for the reason over KIT_REFL_UNIT; and never the probe while it's the target (car-probe.js
    // draws no solids into it).
    const EC = opts.envCube && opts.envCube.tex ? opts.envCube : null;
    const PR = model && !cabin && opts.probe && opts.probe.tex ? opts.probe : null;
    if (loc.envCube) {
      gl.activeTexture(gl.TEXTURE0 + ENV_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, EC ? EC.tex : null);
      gl.activeTexture(gl.TEXTURE0 + PROBE_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, PR ? PR.tex : null);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.envCube, ENV_UNIT); gl.uniform1i(loc.probe, PROBE_UNIT);
    }
    gl.uniform1f(loc.envCubeOn, EC ? 1 : 0);
    gl.uniform1f(loc.envMaxLod, EC ? EC.maxLod : 0);
    gl.uniform1f(loc.probeOn, PR ? 1 : 0);
    gl.uniform1f(loc.probeMaxLod, PR ? PR.maxLod : 0);
    gl.uniform1f(loc.probeGain, PR ? PR.gain : 0);
    gl.uniform1f(loc.waterZ, opts.water != null ? opts.water : -1e9);
    gl.uniform1f(loc.waterT, (performance.now() / 1000) % 1000);
    gl.uniform4f(loc.kitFade, 0, 0, 1e9, 1);
    gl.uniform2f(loc.retShift, 0, 0);
    gl.uniformMatrix4fv(loc.groupM, false, GROUP_ID);
    gl.uniform1f(loc.under, opts.under || 0);
    gl.uniform1f(loc.underD, opts.underD || 0);
    // ⚠ SET ON EVERY DRAW for the reason the ship's sun is: a shared program keeps the last value.
    // Positions arrive in the frame the vertices are in (world.js shifts them for the mass already).
    const WL = opts.lights || [], nW = Math.min(12, WL.length);
    for (let i = 0; i < nW; i++) {
      const L = WL[i];
      wlP.set(L.p, i * 3); wlC.set(L.lamp || L.rgb, i * 3); wlR[i] = L.rl || (L.rw == null ? L.r : L.rw);
    }
    gl.uniform1i(loc.wlN, nW);
    if (nW) { gl.uniform3fv(loc.wlP, wlP); gl.uniform3fv(loc.wlC, wlC); gl.uniform1fv(loc.wlR, wlR); }
    // The wall's light grid (RENDER_TUNE.glCluster), bound through opts.lightGrid from context.js.
    // Bound on every draw, grid or not: the samplers need units of their own either way.
    if (!lgLoc) { lgLoc = {}; for (const n of LIGHTGRID_UNIFORMS) lgLoc[n] = gl.getUniformLocation(prog, n); }
    if (opts.lightGrid) opts.lightGrid(lgLoc, 8); else bindNoLightGrid(gl, lgLoc, 8);
    gl.uniform1f(loc.wlDim, opts.nightDim == null ? 1 : opts.nightDim);
    gl.uniform1f(loc.shine, opts.shine > 0 ? opts.shine : 0);
    gl.uniform1f(loc.wlWrap, opts.lightWrap || 0);
    gl.uniform1f(loc.wlFocus, opts.lightFocus || 2);
    // The cel look and the main pass's ink (gl/toon.js), bound on every draw, on or off.
    if (!tiLoc) { tiLoc = {}; for (const u of [...TOON_INK_UNIFORMS, 'uVComic', 'uVShade', 'uVPlain']) tiLoc[u] = gl.getUniformLocation(prog, u); }
    bindToonInk(gl, tiLoc, INK_UNIT, opts, opts.depthOnly ? null : opts.ink);
    // The comic look rides on the toon switch, so a draw without it (the cabin, the mirror) gets none.
    const VL = vehicleLightOf();
    gl.uniform1f(tiLoc.uVComic, opts.toon > 0 && !opts.depthOnly ? VL.comic : 0);
    gl.uniform3f(tiLoc.uVShade, VL.shade[0], VL.shade[1], VL.shade[2]);
    // uVPlain: 1 while the comic look leaves a vehicle's own shading alone and only inks it (HOUSE.vehicleShade).
    // A vehicle's face (vVeh, from VEH_TEX) then takes neither the comic light nor the cel bands, its glint stays
    // soft and its flake still sparkles; the rest of this layer (alleys, the kit, marks) keeps the look.
    gl.uniform1f(tiLoc.uVPlain, VL.plain ? 1 : 0);
    // ⚠ DEPTH-WRITE ON. This is a solid object: it has to hide what is behind it and be hidden by
    // what is in front, which is the whole point of moving it here. Off for film, and put back.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(!opts.film);
    gl.disable(gl.CULL_FACE);   // see the ⚠ at the top — sheets, and a mirrored winding
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (opts.depthOnly) { gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); }
    if (runs) {
      const paged = !!ret.stream.each;
      if (!paged) gl.bindVertexArray(ret.vao);
      pageVao = null;
      gl.uniform2f(loc.retShift, ret.ax - retCX, ret.ay - retCY);
      // `on`: what uKitFade holds now: 0 nothing, 1 the kit's band, 2 + ka a group's alpha as (0, 0, 1e9, ka).
      let on = 0;
      let gm = null;
      for (const [a, k, f, ka, gx] of runs) {
        if ((gx || null) !== gm) { gm = gx || null; gl.uniformMatrix4fv(loc.groupM, false, gm || GROUP_ID); }
        const want = f && kitFade ? 1 : ka != null && ka !== 1 ? 2 + ka : 0;
        if (want !== on) {
          on = want;
          if (on === 1) gl.uniform4fv(loc.kitFade, kitFade.v); else gl.uniform4f(loc.kitFade, 0, 0, 1e9, on ? ka : 1);
        }
        if (paged) ret.stream.each(a, k, drawPage); else gl.drawArrays(gl.TRIANGLES, a, k);
      }
      if (on) gl.uniform4f(loc.kitFade, 0, 0, 1e9, 1);
      if (gm) gl.uniformMatrix4fv(loc.groupM, false, GROUP_ID);
      gl.uniform2f(loc.retShift, 0, 0);
    }
    if (n) { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, first, n); }
    if (nl) { gl.bindVertexArray(lv.vao); gl.drawArrays(gl.TRIANGLES, 0, nl); }
    gl.bindVertexArray(null);
    if (opts.film) gl.depthMask(true);
    if (opts.depthOnly) gl.colorMask(true, true, true, true);
    return (n + nl + (runs ? ret.n : 0)) / 3;
  }

  // Into the ink lines' depth prepass (gl/ssao.js), with that pass's matrix: the solid range only.
  const drawDepth = (vp, cam, cull) => { if (CAP) handCapture(CAP, 'drawDepth', [vp, cam, cull]); return draw(cam, 0, { vp, depthOnly: true, cull }); };
  return { upload, draw, drawDepth, hand, take, moveGroups, live, setPage, get faces() { return (count + (ret ? ret.n : 0)) / 3; } };
}

declareProgram(VERT, FRAG);
declareProgram(VERT_V, FRAG_V, null, { late: true });   // the vehicles': polled (context.js vehReady), so the loading screen needn't wait for its 3 s
declareProgram(VERT_C, FRAG_C, null, { late: true });   // only a seat's cabin draws with it: after the city's, and never waited for by the street
