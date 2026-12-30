// GLASS 2's WebGL2 context: the mass pass, its shaders, and the layers drawn on its depth buffer.
//
// ⚠ It owns no geometry and no palette. Vertices come from `captureModelMesh` and colours from the
// caller (`WALL_COL`); two definitions of what a building looks like is the failure to avoid.
import { handCaptureId, handCapture, handGives } from './stream-tape.js';
import { trackGl } from './core/track.js';
import { viewProjMatrix, mat4f } from './camera.js';
import { HEIGHT_FOG_GLSL, LIGHT_SHAFT_GLSL } from './fog.js';
import { TOON_GLSL } from './toon.js';
import { cityInkCol } from './house-style.js';
import { createSpriteLayer, SOFT_LIGHTS } from './sprites.js';
import { createCurtainLayer } from './curtain.js';
import { createRainLayer } from './rain.js';
import { createSnowLayer } from './snow.js';
import { createBoltLayer } from './bolts.js';
import { createFightFxLayer } from './fight-fx3d.js';
import { createSmokeLayer, smokeOf } from './smoke.js';
import { createFogVolLayer, FOG_LEAST } from './fog-vol.js';
import { createDustLayer } from './dust.js';
import { createRoomAirLayer } from './room-air.js';   // the air in a room with its light baked, lit by it
import { createRoomHazeLayer } from './room-haze.js';   // a club's air, its hazers' fog lit by its rig
import { CLUB_DARK, clubHouseLevel, showClock } from './club-show.js';
import { createDecalLayer } from './decals.js';
import { createStrokeLayer } from './strokes.js';
import { createInteriorLayer, interiorProgram, INTERIOR_LIGHT } from './interiors.js';
import { sunThrough } from './room-sun.js';
import { createGlassDof, photoLensOn } from './glass-dof.js';
import { roomDofOn } from './room-dof.js';
import { createPanoLayer } from './pano.js';
import { INTERIOR_TUNE } from '../glass/interiors-near.js';
import { createBillboardLayer } from './billboards.js';
import { createGroundLayer } from './ground.js';
import { createVolcanoLayer, volcanoPrograms } from './volcano.js';
import { createDriftLayer } from './drift.js';
import { createCloakLayer, cloakProgram } from './cloak.js';
import { createShoreKitLayer } from './shore-kit.js';
import { createGroundKitLayer } from './ground-kit.js';
import { createGroundSunLayer } from './ground-sun.js';
import { createSolidsLayer, solidsProgram } from './solids.js';
import { createVehicleInkLayer } from './vehicle-ink.js';
import { comicOn } from './house-style.js';
import { createFaunaLayer } from './fauna.js';
import { createActorLayer } from './actors.js';
import { createParkTreeLayer } from './park-trees.js';
import { createStreetHD } from './street-hd.js';
import { createStreetBeasts } from './street-beasts.js';
import { createLiveMovers, cloudAt, aheadFor } from './live-movers.js';
import { hopCarry, hopDraw } from '../jump-seen.js';
import { figureQueue } from './figure-queue.js';
import { createClothLayer } from './cloth.js';
import { createMurmurGPU } from './murmur-gpu.js';
// The interior's own clip range, in tiles (a cab is about 0.10 tile deep). See drawInterior.
const INTERIOR_NEAR = 0.004, INTERIOR_FAR = 1.0;
import { createFloorLayer } from './floor.js';
import { createWaterLayer } from './water.js';
import { createSeabedLayer } from './seabed.js';
import { createFishShadowLayer } from './fish-shadows.js';
import { createCloudLayer } from './clouds.js';
import { createCloudVolume } from './cloudvol.js';
import { createShadowLayer, SHADOW_BIAS_TILES } from './shadow.js';
import { createPropShadowLayer, PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { createFigShadowLayer, figBox, FIG_SHADOW_TUNE } from './figshadow.js';
import { createLampShadowLayer } from './lampshadow.js';
import { CLOUD_SHADOW_GLSL, CLOUD_SHADOW_UNIFORMS, bindCloudShadow } from './cloudshadow.js';
import { createSSAOLayer } from './ssao.js';
import { createOccReadback, occPublish } from './occ-readback.js';
import { createHDRLayer } from './hdr.js';
import { createMirrorLayer } from './mirror.js';
import { createSkylineStrip } from './skyline.js';
import { courseTable } from '../murmur.js';
// SSAO inverts depth back to tiles with the same clip constants the vertices went through.
import { NEAR, FAR, zRow } from './camera.js';
import { declareProgram, prewarmPrograms, prewarmDone, layerProgram } from './programs.js';
import { WELL_GLSL, wellUniforms } from './pad-well.js';
import { passTimer, passTimes, timerFor, timeMethods, cpuMark } from './core/timer.js';
import { linearOut, applyLinOut, LIN, linRgb, LIN_IN_GLSL } from './colour.js';
import { LAMP_SPEC_GLSL } from './core/glsl/lampspec.js';
import { LIGHTGRID_GLSL, LIGHTGRID_UNIFORMS, createLightGridTextures, bindNoLightGrid, makeGroundGrid, buildGroundGrid } from './lightgrid.js';
import { createEnvCube, ENV_MAX_LOD } from './envcube.js';
import { createCarProbe, PROBE_NEAR } from './car-probe.js';
import { DETAIL_GLSL } from './core/glsl/detail.js';
import { grimeGlsl } from './core/glsl/grime.js';
import { detailTextures, DETAIL_UNIT } from './core/detail/detail.js';
import { DETAIL_FAMILIES, GLASS_DETAIL, detailRepeats } from './core/detail/families.js';
import { TILE_M, STOREY_TILES } from '../../../../shared/world-scale.js';
import { curtainGlsl } from './core/glsl/curtain.js';
import { paneGlsl, PANE_F0 } from './core/glsl/pane.js';
import { TRIM_SOFT } from './trim-face.js';
// The pages as texture arrays (RENDER_TUNE.glAtlasArray; glass-modern.md item 5).
import { atlasArrayVert, atlasArrayFrag, LAYER_STEP } from './core/glsl/atlas-array.js';
import { layerArray, blitLayers, copyLayers, finishLayers, mipLayers, maxLayers, anisoTop } from './core/texture-array.js';
import { watchLoss } from './core/lost.js';
// The material detail's array (docs/proposals/material-detail.md, RENDER_TUNE.glDetail), on the one unit this program
// had left (0 to 7, the light grid's 8 to 10, the prop map's 11, the night page's 12, the near shadow's 13, the cloud
// shadow's 14). ⚠ IT'S ALSO THE SIXTEENTH SAMPLER, WHICH IS ALL WEBGL2 GUARANTEES A FRAGMENT SHADER: a new one here
// doesn't link until one of the others is folded into another. DETAIL_UNIT (15) is gl/core/detail/detail.js's, which
// the rooms walked in GLASS (gl/interiors.js) bind the same array on.

// Floats per vertex: position 3, normal 3, colour 3, atlas uv 2, wall ramp 1, alpha 1, flat 1,
// haze jitter 1, baked occlusion 1, material family 1, edge distances 4, night colour and blend 4.
// Floats per mass vertex. 25 (100 bytes) unpacked; 18 (72 bytes) with RENDER_TUNE.glPackVert, the same
// attributes in smaller types read through the same shader (docs/proposals/glass-modern.md item 8):
//   0 pos 3×f32 · 12 normal 4×i16n (w unused) · 20 colour 4×u8n (a is the alpha, read again on its own)
//   24 night colour 4×i16n · 32 uv 2×f32 · 40 edge 4×f32 · 56 ramp u16n · 58 baked AO u8n · 60 jit f32
//   64 flat f32 · 68 material f32
// ⚠ EVERY NARROW ATTRIBUTE IS ONE OR FOUR WIDE AND NORMALISED. D3D11 has no three-wide 8- or 16-bit
// vertex format and doesn't turn an unnormalised integer into a float, so ANGLE converts any such
// attribute on the CPU, again after every bufferSubData. The first cut (64 bytes, a three-wide normal and
// colour, integer flat and material) made full uploads three times faster and a cab's p95 half again worse.
// ⚠ THE EDGE STAYS FLOAT. curtain.js reads it as the face's true width and tests `edge.x < 1e5` for
// "no edge field"; a half or a normalised short would move the mullions.
// ⚠ STORAGE IS STILL A Float32Array, so every offset, fill, copy and bufferSubData below counts floats
// as it always did; the narrow fields are written through views on the same bytes (packViews).
const STRIDE_FULL = 25, STRIDE_PACKED = 18;
let STRIDE = STRIDE_FULL;

// the street doors' cuts, filled each draw (uDoorA)
const DOOR_A = new Float32Array(16), DOOR_B = new Float32Array(16), DOOR_C = new Float32Array(12);
// The material table's size (windshield.js's MAT_ORDER, with headroom).
// ⚠ An index past this is undefined behaviour in GLSL ES, never a clamp: see `wallMaterialId`.
export const MAX_MATERIALS = 24;

// The cel look's ink (RENDER_TUNE.glInk): near black, a little blue, so it sits in the city's palette.
// The comic look swaps in the house style's one ink (gl/house-style.js cityInkCol).
const INK_COL = [0.04, 0.04, 0.07];

const VERT = `#version 300 es
in vec3 aPos;
in vec3 aNormal;
in vec3 aColor;
in vec2 aUV;
in float aRamp;
in float aAlpha;
in float aFlat;
// Which material family this surface belongs to, as an index into the tables below. Resolved once
// per model in world.js from the palette key the face already carries — see the ⚠ there on why a
// face with no palette takes 0 rather than -1.
in float aMat;
in float aJit;
in float aBakedAo;
// How far this vertex is from each of its own face's four edges, in tiles, ordered (-T, +T, -B, +B)
// against the tangent frame the fragment shader rebuilds from the normal. Linear in position, so
// barycentric interpolation reproduces the true distance field exactly — see faceEdges in world.js.
in vec4 aEdge;
// The face's night colour, and in w its building's own dusk blend, or -1 for the city's (uNB). A
// building whose power has failed carries 0 and stays day-coloured. Packed with the CPU blend
// (RENDER_TUNE.glDuskGPU 0), it's aColor again with w 0, so the mix below is aColor.
in vec4 aColorN;
uniform mat4 uViewProj;
// The kept mass's frame to the window's (RENDER_TUNE.massKeep, see uploadKept): 0 when the buffer
// was built in the window's own frame.
uniform vec2 uMassShift;
// The dusk blend, 0 day to 1 night (glDuskGPU), so dusk is a uniform and never a rebuild.
uniform float uNB;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
out float vRamp;
out float vDepth;
out float vAlpha;
out float vFlat;
out float vJit;
out float vBakedAo;
out float vLitN;
// ⚠ FLAT, BECAUSE A MATERIAL INDEX IS NOT A QUANTITY. Interpolating it would put fragments in the
// middle of a triangle at fractional indices, and every vertex of a face carries the same value
// anyway — so this is both cheaper and the only spelling that cannot round to the wrong family.
flat out float vMat;
out vec3 vWorld;
out vec4 vEdge;
// This face's own dusk blend (a building whose power is off keeps 0), for curtain glass's lit offices.
out float vNbK;
// Its night colour whatever the hour, which for a pane is the lamp in the room behind it (gl/core/glsl/pane.js).
out vec3 vGlow;
void main() {
  vec3 P = aPos + vec3(uMassShift, 0.0);
  vec4 clip = uViewProj * vec4(P, 1.0);
  gl_Position = clip;
  vNormal = aNormal;
  float nbK = aColorN.w < 0.0 ? uNB : aColorN.w;
  vNbK = nbK;
  vGlow = aColorN.rgb;
  vColor = mix(aColor, aColorN.rgb, nbK);
  // A face whose night colour is brighter than its day colour has a light behind it (see litK).
  vLitN = smoothstep(0.03, 0.12, dot(aColorN.rgb - aColor, vec3(0.299, 0.587, 0.114))) * nbK;
  vUV = aUV;
  vRamp = aRamp;
  vAlpha = aAlpha;
  vFlat = aFlat;
  vJit = aJit;
  vBakedAo = aBakedAo;
  vMat = aMat;
  vEdge = aEdge;
  vWorld = P;                   // the city own lights need a position to fall off FROM
  vDepth = clip.w;              // the camera-forward distance, in tiles — the same f GLASS sorts on
}`;

// A pane's seed (gl/core/glsl/pane.js), 0 to 4095 over 4096: from its own middle in its building's frame and the tile the
// building stands on, so one shared model has different rooms on every tile and a window keeps its room as you move.
// ⚠ Finished like murmur3, or neighbouring panes, which differ in a last digit, come out alike.
function paneSeed(f, grp) {
  let x = 0, y = 0, z = 0;
  for (const p of f.p) { x += p[0]; y += p[1]; z += p[2]; }
  const k = 250 / f.p.length;
  let h = Math.imul(Math.round(x * k), 73856093) ^ Math.imul(Math.round(y * k), 19349663) ^ Math.imul(Math.round(z * k), 83492791)
    ^ Math.imul((grp.wx | 0) + 1, 374761393) ^ Math.imul((grp.wy | 0) + 1, 668265263);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h & 4095) / 4096;
}

// ⚠ The compiled light ceiling, not the working count ('RENDER_TUNE.glLightSlots'); raising this alone
// changes nothing. Cost is lights filled. The limit is uniforms: 3·MAX_LIGHTS + 1 + 2·MAX_MATERIALS + 6
// vectors against WebGL2's guaranteed 224, so past 56 a floor-spec device gets no GL pass ('glCapabilities').
export const MAX_LIGHTS = 32;   // uniform slots, and the per-fragment loop CEILING

const FRAG = linearOut(`#version 300 es
precision highp float;
// How dark a fully shadowed surface goes, before the strength knob. See the ⚠ beside its use: the
// strength itself is already folded into shK, so this is the shape and RENDER_TUNE.glShadow is the
// dial. 0.45 is what the flat-face term used before this covered both halves.
const float SHADOW_DARK = 0.45;
// How hard the chamfer's own key-term delta lands on the surface, before the width knob. Same shape
// as SHADOW_DARK and for the same reason — see the ⚠ beside its use, where a term that only steered
// 'lit' came out monotonic, correct and invisible. Signed, so a chamfer turned toward the light
// brightens by the same amount one turned away darkens.
const float BEVEL_SHADE = 0.9;
// Lit trim's own light: how bright the sky leaves a face that looks down and one that looks up, and what the sun adds
// to one it falls on square. TRIM_MAT is how much of its family's shine it takes: a bar a few pixels wide that hands
// back nothing but the street loses its own colour. TRIM_GLINT is what metal hands back whatever it's painted: the rest
// multiplies, so a black fire escape in full sun stayed black.
const float TRIM_DOWN = 0.78;
const float TRIM_UP = 1.24;
const float TRIM_SUN = 1.10;
const float TRIM_MAT = 0.60;
const float TRIM_GLINT = 1.40;
const float TRIM_GLINT_SUN = 0.15;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
in float vRamp;
in float vDepth;
in float vAlpha;
in float vFlat;
in float vJit;
in float vBakedAo;
in float vLitN;
flat in float vMat;
in vec3 vWorld;
in vec4 vEdge;
in float vNbK;
in vec3 vGlow;
// Ordinary windows drawn per pixel (RENDER_TUNE.glPane, gl/core/glsl/pane.js); 0 is their flat fill.
uniform float uPane;
// Lit trim (RENDER_TUNE.glTrim, glass/trim.js): 0 leaves a frame, a cornice or a pipe the flat fill it was.
uniform float uTrim;
// Curtain glass (RENDER_TUNE.glCurtain, gl/core/glsl/curtain.js): on, the window's origin in world
// tiles modulo 256 (so a pane's hash holds still as the window moves), the share of office zones lit,
// the city's dusk blend (for a building's power), how dark it is (for its offices), and the family the
// frame shades as.
uniform float uCurtain;
uniform vec2 uCurtO;
uniform float uCurtLit;
uniform float uCurtNB;
uniform float uCurtNight;
uniform int uFrameMat;
uniform sampler2D uAtlas;
uniform sampler2D uEnvStrip;   // one texel per bearing: rgb = the city there, a = how high it stands
uniform float uEnvCity;        // 0 = two flat colours, the environment as it shipped
uniform float uEnvDim;         // how far a reflected building is dimmed from its own palette
uniform float uTextured;
uniform vec3 uKeyDir;
uniform vec3 uKey;
uniform vec3 uShadow;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform float uVLight;
uniform float uNightDim;       // 1 - night * nightDark: the unlit city's share of the dark
uniform vec3 uSky;
uniform float uStr;
uniform float uFogAmt;
uniform float uHazeNear;
// The air at street level. See gl/fog.js — one function, three shaders, because the road and the
// wall standing on it must agree about how far you can see.
uniform float uFogH;
uniform float uFogHScale;
// How hard the air scatters a light back at you — see gl/fog.js. 0 is an exact off switch and it
// is 0 in clear weather by arithmetic, which is what makes the loop below free most of the time.
uniform float uScatter;
uniform float uHazeFar;
// Which part of the far dissolve this draw owns: 0 all of it (the mirror, a preview), 1 only what
// is fully opaque, 2 only what is dissolving. See drawFade.
uniform float uFadePass;
// A BALCONY ROOM'S OWN SPOT IN ITS BUILDING (room-view.js roomCut). The view out of a room with a balcony keeps
// the building it's in, less this box, so the facade stands beside, over and under the balcony and never round the
// eye. In the window's tiles: uCutA is the room's front wall middle [x, y], its bearing in radians and its half
// width; uCutB how far back from the front wall it runs, its floor and ceiling (z) and 1 when on; uCutTile the
// building's tile centre. It runs forward to the tile's edge, wherever the model's facade happens to stand.
uniform vec4 uCutA;
uniform vec4 uCutB;
uniform vec3 uCutTile;   // .z: how far the building reaches from its tile's middle at this floor (roomCut reach)
// a street door's doorway, out of the model (street-doors.js streetDoorCuts)
uniform vec4 uDoorA[4];
uniform vec4 uDoorB[4];
uniform vec3 uDoorC[4];
${WELL_GLSL}
// The ground-to-air crossfade. The 2-D pass multiplies every world object by it and drops the
// object entirely below 0.02, which is how the Mode-7 city gives way to the flat airport scene
// as you settle onto the deck. The mass had no idea it existed and drew the real city at full
// opacity straight over the airport, on every landing.
uniform float uWorldBlend;
// ── THE CITY LIGHTS ITS OWN WALLS ───────────────────────────────────────────
//
// Every light in GLASS is already collected as a world point, a colour and an alpha — that is what
// the sprite layer draws. Up to now they were purely EMISSIVE: a neon sign was a bright shape in
// front of a wall that had no idea it was there, lit only by one key direction for the whole city.
// Feeding the same list in here costs no new authoring and no new content, and it is the difference
// between a sign hanging in front of a building and a sign bolted to one.
//
// ⚠ DIFFUSE ONLY, AND DELIBERATELY WEAK. This must read as a wash on the wall nearest the sign, not
// as a second sun: GLASS is a flat, chunky renderer and a specular highlight would look like a
// different game. The falloff is linear in distance rather than inverse-square for the same reason —
// inverse-square is physically right and blows out everything within a metre of a light.
// ⚠ AND IT NEVER DARKENS. The term is added after the key shading, so a scene with no lights is
// bit-identical to what shipped before — which is what makes this safe to leave on by default.
uniform int uNLight;
uniform vec3 uLightP[GLASS_MAX_LIGHTS];
uniform vec3 uLightC[GLASS_MAX_LIGHTS];
// The same lights with the wall wash own night weighting NOT folded in — see pickLights, where
// rgb carries it and rgbRaw does not. The wet specular has to read this one: with the wash reverted
// to gain 0 every entry of uLightC is literally [0,0,0], so a term multiplying it is multiplying by
// zero however correct it is. This is the wall reading the light the way the wet ROAD already does.
uniform vec3 uLightRaw[GLASS_MAX_LIGHTS];
uniform float uLightR[GLASS_MAX_LIGHTS];
uniform float uLightWrap;
// The lamp's share of the night: how far each light gives back what the night took away
// (uLightLR, its reach in tiles) and how strongly (uLampLift, 0 off). See the loop below.
uniform float uLightLR[GLASS_MAX_LIGHTS];
uniform float uLampLift;
// A sign's own light on its own wall (LIGHT_TUNE.sign; grid path only, see the grid loop below).
uniform float uSignLift;
// How strongly lamps and signs show as highlights on a wall, by what it's made of (gl/core/glsl/lampspec.js); 0 off.
uniform float uShine;
// The falloff exponent over the reach. 2.0 is the broad wash this pass shipped with; above it the
// same energy moves in toward the source — a hot core, a fast edge, a faint tail. See LIGHT_TUNE.
uniform float uLightFocus;
uniform float uAo;      // contact-occlusion strength; 0 makes the term exactly 1.0
uniform float uAoFall;    // how fast it lets go with height, in inverse tiles
uniform float uBakedAo;   // strength of the PER-VERTEX bake; 0 makes that term exactly 1.0 too
// ── THE SUN'S OWN DEPTH BUFFER ──────────────────────────────────────────────
//
// See gl/shadow.js. 'uShadowStr' is the strength AND the off switch: at 0 the function below is
// never called, the key term is left exactly as it was, and the frame is the one that shipped.
// The note on RENDER_TUNE.glShadow in windshield.js has the measurements.
uniform highp sampler2D uShadowMap;
uniform mat4 uLightVP;
uniform float uShadowStr;
uniform float uShadowTexel;
uniform float uShadowBias;
// The near cascade (RENDER_TUNE.glShadowNear): the same sun over the tiles round the eye, unit 13.
// uShadowNearOn 0 is off, and the whole-window map above answers alone, as it did before.
uniform highp sampler2D uShadowMapN;
uniform mat4 uLightVPN;
uniform float uShadowNearOn;
uniform float uShadowTexelN;
uniform float uShadowBiasN;
uniform vec3 uSunDir;
// What stands in the street, on its own near map (gl/propshadow.js, RENDER_TUNE.glPropShadow).
// uPropWall is its strength on a wall; uPropOn 0 skips the read and is the frame that shipped.
uniform highp sampler2D uPropMap;
uniform mat4 uPropVP;
uniform float uPropOn;
uniform float uPropTexel;
uniform float uPropBias;
uniform float uPropWall;
// The weather's shadow (gl/cloudshadow.js, RENDER_TUNE.glCloudShadow). uCloudOn 0 skips the read.
uniform sampler2D uCloudMap;
uniform vec4 uCloudBox;
uniform vec2 uCloudSlope;
uniform float uCloudBase;
uniform float uCloudOn;
uniform float uShaftOn;
// ── WHAT THE SURFACE IS MADE OF ─────────────────────────────────────────────
//
// Until this existed every surface in the city answered the light identically: one half-lambert key
// and two overlay tints, for brick, sheet copper, curtain glass and weathered board alike. Which is
// why none of them has ever looked like the substance it is drawn as — a texture can say what a
// material LOOKS like and cannot say how it BEHAVES, and behaviour is most of what the eye reads
// "metal" from. Metal is view-dependence: a highlight that travels as you drive past, a reflection
// carrying the metal's own hue. Wood is the absence of it. Frost is it with the sharpness removed.
//
// 'uMat' is (gloss, metal, fres, bump) per family and 'uSheen' the fifth column, both authored in
// windshield.js beside the painters they belong to and handed over whole. 'uMatStr' is the master
// strength and the off switch: at 0 the entire block below is skipped on a UNIFORM branch, and the
// frame is bit-for-bit the one that shipped.
//
// ⚠ 'uEye' IS IN THE VERTEX FRAME, WHICH IS MAP-WINDOW TILES AND NOT WORLD TILES. world.js takes it
// off the SHIFTED camera for exactly that reason; see the ⚠ there.
uniform vec3 uEye;
// ── HOW DEEP THE SNOW LIES ─────────────────────────────────────────────────
//
// The third surface it reaches, after the terrain and the streets, and the one that puts it in
// the skyline rather than only underfoot. 0 makes every branch below unreachable on a uniform.
uniform float uSnow;
// How wet the city is: the same integrated 'WET_NOW' both ground layers read, times the feature's
// own strength, so 0 is provably the shader that shipped. See the wet block in main().
uniform float uWet;
// ⚠ TWO CONSTANTS RATHER THAN TWO UNIFORMS, because there is only ever one thing to turn: the
// STRENGTH rides on uWet itself (world.js multiplies it in, exactly as 'snow' does), and a second
// knob here would multiply into the first to make a number that means neither — the argument
// already recorded beside the bloom threshold.
// ⚠ AND THE DARKENING IS THE BIG ONE. A first cut at 0.15 darkening beside a large reflectivity
// gain read as a city dipped in varnish: what says WET from a cab is that the brick went a stop
// down, and the sheen is what says it afterwards, at a grazing angle, on the surfaces facing the
// light.
const float WET_DARKEN = 0.38;   // how far a saturated surface falls toward black
const float WET_REFL = 0.45;     // the reflectivity it gains on top of its own row
// How hard the city's own lights come back off a wet wall. See the note in the light loop: this is
// the night half of the feature, and the only one there is, because after dark the albedo is a
// small part of the pixel and the sky has nothing in it to reflect.
const float WET_NEON = 6.0;
// How tight that reflection is. 48 is polished glass and reads as a pinpoint on one building in
// the frame; most of this city is painted brick, render and plate, where standing water gives a
// broader sheen than a mirror does.
const float WET_LOBE = 28.0;
uniform float uMatStr;
uniform float uBumpStr;
uniform float uMetalRefl;
// How wide the shading bevel is, in tiles. 0 makes the whole term unreachable — the branch is on
// this uniform, so at 0 not one of the four comparisons below is evaluated.
uniform float uBevel;
// And how far the normal leans over across that width. Separate from the width because they say
// different things: the width is how big the chamfer is, this is how sharply it turns.
uniform float uBevelTilt;
// The screen-space occlusion resolved before this pass ran, and how hard it lands. 0 makes the
// lookup unreachable — the guard is on the strength, which is a uniform, so every fragment takes
// the same side of it and the term is provably absent rather than multiplying by a white texture.
uniform highp sampler2D uSsao;
uniform float uSsaoStr;
uniform vec2 uViewport;
// The cel look (RENDER_TUNE.glToon): the key light in uToonBands flat steps, the sun's shadow and
// the occlusion with hard edges, one tone per face. 0 skips every branch it guards.
uniform float uToon;
uniform float uToonBands;
// The cel look's ink lines (RENDER_TUNE.glInk), resolved in gl/ssao.js off the same depth prepass
// as the occlusion: r is detail, g is outline. 0 makes the lookup unreachable, as uSsaoStr does.
// uInkFade is where each fades, in tiles ahead: detail over x..y, outlines over z..w.
uniform highp sampler2D uInk;
uniform float uInkStr;
uniform vec4 uInkFade;
uniform vec3 uInkCol;
uniform vec4 uMat[GLASS_MAX_MAT];
// The rest of a family's row: x its sheen, y its specular strength, z its detail layer + 1 (0 none), w the detail's
// repeats a tile. ⚠ ONE vec4 ARRAY, NOT FOUR FLOAT ONES: a float array takes a whole vector slot an element, and the
// fragment budget WebGL2 guarantees is 224 vectors. Sheen and spec were two float arrays before the detail came.
uniform vec4 uMatX[GLASS_MAX_MAT];
// The material detail (RENDER_TUNE.glDetail): on, its strength, where it fades (in tiles ahead, x to y), and the window's
// origin in world tiles modulo 256, so the grain is laid in the world and holds still as the window moves.
uniform float uDetOn;
uniform float uDetStr;
uniform vec2 uDetFade;
uniform vec2 uDetO;
${DETAIL_GLSL}
// Grime in world space (RENDER_TUNE.glGrime, gl/core/glsl/grime.js): its strength, 0 off. No sampler.
uniform float uGrime;
${grimeGlsl(TILE_M)}
uniform float uSpecStr;
// The two ends of the sky, for a reflection to land on. GLASS's sky IS a vertical gradient, so two
// colours and the reflected ray's elevation reproduce it without a cube map or a probe.
uniform vec3 uEnvUp;
// The sky's light as nine spherical harmonics (gl/envcube.js projectSH, RENDER_TUNE.glSkySH), linear.
uniform vec3 uSH[9];
uniform float uSkySH;
uniform vec3 uEnvDn;
// One texel of the atlas page, for the relief taps. The page is repacked whenever the set of
// surfaces changes, so this is written from setAtlas rather than assumed.
uniform vec2 uAtlasTexel;
// The material page (RENDER_TUNE.glMatPage): the atlas's twin, same rects, so vUV reads both. r is
// glass coverage, g is lit coverage, b is 1 + the wall's family index, and b = 0 is "the page says
// nothing about this texel", where every term below falls back to what it did before the page.
uniform highp sampler2D uMatPage;
uniform float uMatPageOn;
uniform int uGlassMat;
// The night page (RENDER_TUNE.glDuskGPU): the atlas's night bakes at the same rects, the atlas then
// holding the day bakes. uNBTex is the dusk step (wallTexMixed's q / 64), and the page's lit
// coverage (g) scales by it too (paintWallMat), so dusk never re-bakes a page. With the page off,
// uAtlas is already the blended bake and uNBMat is 1.
uniform sampler2D uAtlasN;
uniform float uAtlasNOn;
uniform float uNBTex;
uniform float uNBMat;
vec4 atlasAt(vec2 uv) {
  vec4 d = textureLod(uAtlas, uv, 0.0);
  return uAtlasNOn > 0.5 ? mix(d, textureLod(uAtlasN, uv, 0.0), uNBTex) : d;
}
// uLinIn and lf (gl/colour.js): 1 when this layer shades in linear light (RENDER_TUNE.glLinear 2,
// stage 2 step 2). The albedo, the vertex colour, the snow and the skyline strip are decoded here,
// the uniform colours were decoded before upload, and every darkening multiplier below goes through
// lf so B keeps A's contrast.
${LIN_IN_GLSL}
// Stage 3 (docs/proposals/glass-materials.md). uEnvCube is the sky as a cube (gl/envcube.js), sampled
// along the reflected ray at a level picked by roughness; uGGX swaps the Phong highlight for a GGX
// lobe. Both 0 is the reflection and highlight as shipped.
// Stage 4: the surface page (height in r, a roughness scale in g, b = 255 where it speaks), and the
// gain from height to the relief's units.
uniform highp sampler2D uSurfPage;
uniform float uSurfPageOn;
uniform float uHeightGain;
uniform float uSurfBevel;
uniform samplerCube uEnvCube;
uniform float uEnvCubeOn;
uniform float uEnvMaxLod;
// The cube is GGX-prefiltered (RENDER_TUNE.glEnvPrefilter), so the reflection's amount takes the
// split sum's second term too (envAB below). 0 is the Schlick it always was.
uniform float uEnvPre;
uniform float uGGX;
out vec4 outColor;
${curtainGlsl(TILE_M, STOREY_TILES)}
${paneGlsl(TILE_M)}

// Perceptual-ish luminance. The relief term reads the albedo as a height field, and a green mortar
// joint and a red one are the same depth of joint.
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// ── CEL STEPS ───────────────────────────────────────────────────────────────
// toonBands and toonStep, from gl/toon.js. ⚠ Only call these behind a uniform branch (uToon), for
// the derivative reason sunShadow gives.
${TOON_GLSL}
// Where the occlusion turns into the cel look's one step of shade, and how dark that step is.
const float TOON_AO_CUT = 0.85;
const float TOON_AO_DARK = 0.72;
// How dark the cel look's shade side is, on a face turned fully from the key.
const float TOON_SHADE = 0.7;

// 1.0 where the sun cannot see this point, 0.0 where it can.
//
// ⚠ NO PER-FRAGMENT BRANCH AROUND THE SAMPLES, AND NO IMPLICIT LOD. This function was first written
// the obvious way — an early return for a point outside the light's box, then four plain texture()
// calls — and that is UNDEFINED BEHAVIOUR, not a style question. A plain texture() picks its mip
// from screen-space derivatives, which are computed across a quad of four fragments; put one behind
// a test that some of those four fail and the derivative is taken over fragments that never ran.
// On this driver it came back NaN, and a NaN here is not a missing shadow: it poisons the key term,
// then the whole colour, and the building is painted BLACK at full alpha with the right silhouette.
//
// ⚠ THAT BUG IS FIXED AND THE SYMPTOM OUTLIVED IT, WHICH IS WHY THE KNOB STILL DEFAULTS TO 0. The
// picture is bit-identical at strength 0.35 and at 1.0 while getUniform reads both values back out
// of the live program — a term that does not respond to its own strength is not a shading value,
// it is a mask, and a mask over 93% of the city is a black city. See the note on RENDER_TUNE
// .glShadow in windshield.js for the full list of what has been ruled out. The two cheap checks
// worth keeping from it: a result that ignores its strength is arithmetic, not tuning, and a
// symptom that survives skipping the pass that produces the input is not about that pass.
//
// So: the samples are unconditional, the LOD is stated (there is one level; there is nothing to
// choose), and being outside the box multiplies the ANSWER by zero instead of skipping the work.
float sunShadow(vec3 wp, vec3 n) {
  vec4 ls = uLightVP * vec4(wp, 1.0);
  vec3 p = ls.xyz * 0.5 + 0.5;              // ortho, so w is 1 and there is no divide
  // ⚠ OUTSIDE THE BOX IS LIT, NEVER SHADOWED. The ortho box is fitted to the mesh, so every CASTER
  // is inside it — but a fragment being SHADED can sit outside, and answering anything other than
  // lit there is a hard-edged rectangle of darkness around the city with nothing casting it.
  float inside = (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) ? 0.0 : 1.0;
  // Slope-scaled: a surface nearly edge-on to the light crosses many texels' worth of depth inside
  // one texel of the map, which is where acne comes from and where a flat bias cannot reach.
  float ndl = clamp(dot(n, uSunDir), 0.0, 1.0);
  float slope = 1.0 + 3.0 * (1.0 - ndl);
  float r = clamp(p.z - uShadowBias * slope, 0.0, 1.0);
  vec2 uv = clamp(p.xy, 0.0, 1.0);
  float t = uShadowTexel;
  // Four taps averaged by hand — percentage-closer filtering without the hardware compare sampler.
  // 'step(r, d)' is 1 where the stored depth is at or beyond this fragment, which is to say lit.
  float s = step(r, textureLod(uShadowMap, uv + vec2(-0.5, -0.5) * t, 0.0).r)
          + step(r, textureLod(uShadowMap, uv + vec2( 0.5, -0.5) * t, 0.0).r)
          + step(r, textureLod(uShadowMap, uv + vec2(-0.5,  0.5) * t, 0.0).r)
          + step(r, textureLod(uShadowMap, uv + vec2( 0.5,  0.5) * t, 0.0).r);
  float far = (1.0 - s * 0.25) * inside;
  // The near cascade, where it covers. A uniform branch, so off costs nothing; inside it the taps are
  // unconditional, for the reason at the top of this function. It takes over from the far map across
  // the outer tenth of its box, so its edge is a blend and not a line where the shadow sharpens.
  if (uShadowNearOn > 0.5) {
    vec3 q = (uLightVPN * vec4(wp, 1.0)).xyz * 0.5 + 0.5;
    vec2 e = min(q.xy, 1.0 - q.xy);
    float w = clamp(min(e.x, e.y) * 10.0, 0.0, 1.0) * (q.z > 1.0 || q.z < 0.0 ? 0.0 : 1.0);
    float rn = clamp(q.z - uShadowBiasN * slope, 0.0, 1.0);
    vec2 un = clamp(q.xy, 0.0, 1.0);
    float tn = uShadowTexelN;
    float sn = step(rn, textureLod(uShadowMapN, un + vec2(-0.5, -0.5) * tn, 0.0).r)
             + step(rn, textureLod(uShadowMapN, un + vec2( 0.5, -0.5) * tn, 0.0).r)
             + step(rn, textureLod(uShadowMapN, un + vec2(-0.5,  0.5) * tn, 0.0).r)
             + step(rn, textureLod(uShadowMapN, un + vec2( 0.5,  0.5) * tn, 0.0).r);
    far = mix(far, 1.0 - sn * 0.25, w);
  }
  // A face turned away from the light is in its own shadow, whatever the map says. A thin slab (an
  // awning, a sign board) is thinner than the bias, so its underside tested against its own top and
  // flashed as the sun drifted and the map was redrawn. Eased over a few degrees so a wall turning
  // past the terminator doesn't step.
  float away = 1.0 - smoothstep(-0.02, 0.06, dot(n, uSunDir));
  far = max(far, away * inside);
  return far * uShadowStr;
}
${PROP_SHADOW_GLSL}
${CLOUD_SHADOW_GLSL}
${HEIGHT_FOG_GLSL}
${LIGHT_SHAFT_GLSL}
// The light grid (gl/lightgrid.js, RENDER_TUNE.glCluster). Declared here rather than in the chunk,
// because glsl-smoke can't see into an imported snippet. Units 8 to 10.
uniform highp sampler2D  uLGLight;
uniform highp usampler2D uLGCell;
uniform highp usampler2D uLGIdx;
uniform int   uLGOn;
uniform vec2  uLGOrigin;
uniform float uLGInv;
uniform ivec2 uLGDim;
${LIGHTGRID_GLSL}
${LAMP_SPEC_GLSL}
// ⚠ PROTOTYPES, because linearOut (gl/colour.js) splices the colour helpers in just before main(),
// which is after this function: without them the program doesn't compile and the city falls back
// to 2-D on every machine.
vec3 glassLin(vec3 c);
vec3 glassSrgb(vec3 c);
// One light on a wall: the lamp lift, the wash and the wet lobe. The body is the loop body this used
// to be, with uLightP[i], uLightRaw[i], uLightC[i], uLightR[i], uLightLR[i] as P, raw, C, R, LR.
// Its reach is the larger of R and LR, which is the disc gl/lightgrid.js bins it by (mass mode).
// rawD is raw as a display colour: the grid path has it as stored, so it isn't decoded and encoded again.
void massLight(vec3 P, vec3 raw, vec3 rawD, vec3 C, float R, float LR, vec3 n, vec3 Vw, float wetW, inout vec3 lamp, inout vec3 base) {
  vec3 d = P - vWorld;
  float dist = length(d);
  float la = clamp(1.0 - dist / max(0.001, LR), 0.0, 1.0);
  // The lift's weight was tuned on display colours, so it reads them back at level 2.
  // White lift: a neon sign colours its own glass, not the wall round it.
  if (la > 0.0) lamp += vec3(dot(rawD, vec3(0.299, 0.587, 0.114))) * (la * la * max(0.0, (dot(n, d / max(0.001, dist)) + 0.5) / 1.5));
  float att = clamp(1.0 - dist / max(0.001, R), 0.0, 1.0);
  if (att <= 0.0) return;
  // ⚠ WRAPPED, AND MEASURED INTO IT RATHER THAN CHOSEN. Straight lambert is the obvious term and
  // it lights almost nothing here: the commonest light in GLASS is a sign mounted FLUSH on the
  // wall behind it, so the direction from that wall to the light is nearly perpendicular to its
  // own normal and the cosine is ~0. Measured, a pure cosine moved 0.5% of the wall pixels in a
  // dense night frame — a feature that draws nothing and looks like restraint. 'uLightWrap' is
  // how far round the light reaches; 0 is exactly lambert, so the term the shader shipped with
  // is still expressible and still in the file.
  float diff = max(0.0, (dot(n, d / max(0.001, dist)) + uLightWrap) / (1.0 + uLightWrap));
  // ⚠ SHAPED, AND THE SHAPE IS MOST OF WHAT SEPARATES A BLOOM FROM A TINT. Linear-clamped and
  // squared is a broad soft field: half way out it still carries a quarter of the peak, which
  // over the reach this pass used to be given was a quarter of the light seven storeys up a
  // facade. At uLightFocus 2.0 this line is exactly the term that shipped.
  // ⚠ ONE FALLOFF, SPENT TWICE. 'pow(att, uLightFocus)' is the same number for this term and for
  // the wet lobe below, and it was evaluated once for each — a second pow per light per fragment,
  // over up to GLASS_MAX_LIGHTS lights, on every pixel of every wall in the city. The arithmetic
  // is unchanged; it is the same value read twice instead of computed twice.
  float fall = pow(att, uLightFocus);
  base += C * (fall * diff);
  // ── AND THE SAME LIGHT AGAIN, IN THE WATER ON THE WALL ────────────────────
  //
  // The albedo darkening above is most of what says WET by day and almost nothing at night, and
  // the measurement is blunt about it: 7.68% of a daylight frame moves and 0.09% of a night one.
  // The reason is not the wall wash being off (tested — turning it back on moves this number by
  // nothing). It is that after dark the wall's own albedo is a small part of the final pixel:
  // most of what you see is the neon ADDED on top, and darkening what is underneath an addition
  // does not change it. What a wet wall does at night is REFLECT that neon, and reflection is the
  // one thing water adds to a surface.
  //
  // ⚠ MULTIPLIED BY wetW, NEVER BRANCHED ON IT. wetW is per fragment, and a per-fragment branch
  // here is exactly the undefined behaviour the note at the top of the material block is written
  // around. Dry, this whole term is zero by arithmetic.
  //
  // ⚠ AND THE "A LOBE ON A FLAT BOX IS NOT A HIGHLIGHT" OBJECTION DOES NOT APPLY TO THESE LIGHTS,
  // which is the whole reason it is worth having. That objection is about the SUN: one direction
  // for the entire city, so a lobe evaluated across a planar face has one value and simply paints
  // the wall lighter. A sign is a metre from the bricks it is bolted to, so the direction to it
  // swings hard across the face and the lobe lands as a hot spot beside the sign — which is what
  // a wet wall under neon actually looks like.
  //
  // ⚠ IT IS NOT THE WALL WASH COMING BACK. That was reverted five times for flattening a facade,
  // and it flattened because it was DIFFUSE — a broad field over the whole wall. This is a tight
  // lobe gated on standing water, so it cannot reach a dry frame at all.
  // ⚠ A UNIFORM BRANCH, NOT A PER-FRAGMENT ONE — which is the distinction the note above is
  // drawing rather than a rule against branching here at all. What it forbids is branching on
  // 'wetW', which varies per fragment; 'uWet' is a uniform, so this is the same shape as the
  // 'uScatter' gate a few lines down and a dry frame simply does not run the lobe. Dry, the term
  // was already zero BY ARITHMETIC — it was paying a normalize, a dot and a pow per light per
  // fragment to arrive at that zero, on every pixel of every wall, which in a district of tall
  // towers is most of the frame. The wet frame is unchanged to the bit.
  if (uWet > 0.001) {
    vec3 Hl = normalize(d / max(0.001, dist) + Vw);
    base += raw * (pow(max(0.0, dot(n, Hl)), WET_LOBE) * WET_NEON * wetW * fall);
  }
}
void main() {
  // ⚠ THE DETAIL'S DERIVATIVES, TAKEN BEFORE THE FIRST DISCARD (see detailAt in gl/core/glsl/detail.js).
  vec3 wDx = dFdx(vWorld), wDy = dFdy(vWorld);
  if (uCutB.w > 0.5) {
    vec2 q = vWorld.xy - uCutA.xy, t = abs(vWorld.xy - uCutTile.xy);
    float s = sin(uCutA.z), c = cos(uCutA.z), u = c * q.x + s * q.y, v = c * q.y - s * q.x;
    if (abs(u) < uCutA.w && v < uCutB.x && vWorld.z > uCutB.y && vWorld.z < uCutB.z && t.x < uCutTile.z && t.y < uCutTile.z) discard;
  }
  for (int i = 0; i < 4; i++) {
    if (uDoorC[i].z < 0.5) break;
    vec2 q = vWorld.xy - uDoorA[i].xy, E = uDoorA[i].zw;
    float o = dot(q, E);
    if (abs(q.x*E.y - q.y*E.x - uDoorB[i].x) < uDoorB[i].y && o > uDoorB[i].z && o < uDoorB[i].w && vWorld.z > uDoorC[i].x && vWorld.z < uDoorC[i].y) discard;
  }
  if (uWell[0].z > 0.0 && inWell(vWorld)) discard;   // a pad's roof standing open (gl/pad-well.js)
  // ⚠ THE FAR DISSOLVE IS SPLIT ACROSS TWO DRAWS, because the floor and the roads are drawn AFTER
  // this pass and test against its depth. A building at 20% opacity in the haze band still wrote
  // its whole silhouette into the depth buffer, so the ground behind it was rejected and what
  // showed through the other 80% was the bare canvas under the GL buffer: a dark green cut-out of
  // every block at the edge of the draw distance. Pass 1 leaves the band out of the buffer; pass 2
  // draws it after the ground, blended over what is really there. Same expression as 'a' below.
  if (uFadePass > 0.5) {
    float hz = 1.0 - smoothstep(uHazeNear - vJit, uHazeFar - vJit, vDepth);
    if (uFadePass < 1.5 ? hz < 0.999 : (hz >= 0.999 || hz < 0.004)) discard;
  }
  // ⚠ TWO NORMALS, AND THE DIFFERENCE IS LOAD-BEARING. 'n0' is the geometric one the face was built
  // with; 'n' is that with the relief below folded into it. Everything that shades takes 'n'. The
  // shadow bias takes 'n0', because a slope-scaled bias is a statement about the real surface's
  // angle to the light and a bumped normal would jitter it into acne.
  vec3 n0 = normalize(vNormal);
  vec3 n = n0;
  // 1 for a wall, 0 for the flat adornment layer — hoisted, because the relief needs it too.
  // A pane (3 and up, the kinds in pane.js plus 2) is lit like a wall with its own albedo when uPane is on, and the flat
  // fill it always was when it's off or lying down. paneK is its kind for paneAt, 0 for anything else.
  float paneK = vFlat > 2.5 && uPane > 0.0 && abs(n0.z) < 0.5 ? floor(vFlat + 0.5) - 2.0 : 0.0;
  // Lit trim: a flat fill with a gain in its UV and -1 below it (packGroup; a drum's flat skin has a real UV) is lit like
  // a wall too. Its fill had a painter's light in it, which the gain takes out; over TRIM_SOFT nobody knows how much, so
  // it takes half the light below instead.
  float trimK = uTrim > 0.0 && vFlat > 0.5 && vFlat < 1.5 && vUV.y < -0.5 ? 1.0 : 0.0;
  float trimSoft = step(${TRIM_SOFT}.0, vUV.x) * trimK;
  float trimGain = mix(1.0, vUV.x - ${TRIM_SOFT}.0 * trimSoft, trimK);
  // ⚠ TRIM FACES WHOEVER IS LOOKING. Its quads were only ever fills, so their corners run either way round and half of
  // them had their normal pointing into the wall. The edge distances were measured in the other frame, so they swap.
  vec4 edgeD = vEdge;
  if (trimK > 0.5 && dot(n0, uEye - vWorld) < 0.0) {
    edgeD = abs(n0.z) > 0.999 ? vEdge.xywz : vEdge.yxzw;
    n0 = -n0; n = n0;
  }
  float flatK = paneK > 0.5 || trimK > 0.5 ? 2.0 : vFlat > 2.5 ? 1.0 : vFlat;
  float solid = 1.0 - clamp(flatK, 0.0, 1.0);
  // ── A THIRD ANSWER: ITS OWN COLOUR, LIT LIKE A WALL (aFlat 2) ─────────────────
  //
  // A flat face (1) is its own colour and nothing else; a solid one (0) is the atlas, lit. A drum
  // needs neither: its colour is the arm's (a hand-picked ramp carrying the tile's Halcyon cast)
  // and it has no texture a curve can wear, but it does want the sun, the shadow, the environment
  // reflection and its material row. So a face marked 2 is SOLID to every lighting term and takes
  // vColor as its albedo. 'texW' is the one thing that differs, and every read of the atlas takes it.
  float litOwn = step(1.5, flatK);
  solid = max(solid, litOwn);
  float texW = clamp(uTextured, 0.0, 1.0) * solid * (1.0 - litOwn);
  // ── AND WHAT IS LYING ON IT ─────────────────────────────────────────────────
  //
  // ⚠ n0, NEVER n. Snow is placed by GRAVITY against the real surface, and n is that surface with
  // the albedo-recovered relief and the shading bevel folded into it — so taken off n, a brick
  // wall collects snow in its mortar joints and every chamfered corner in the city grows a white
  // line down it. This is the same distinction, for the same reason, that the shadow bias one
  // block up is written around.
  //
  // ⚠ AND THE PITCH IT WILL HOLD RISES WITH THE DEPTH, which is one expression and is most of
  // what makes this read as weather rather than as white paint: a dusting sits only on what is
  // dead flat, and it takes a real fall before a pitched roof, a canted parapet or a sloped canopy
  // holds any. Written as a fixed threshold instead, every roof in Coldwater turns white together
  // at the same moment, which is the one thing snow visibly does not do.
  // ── HOW WET THIS SURFACE IS ─────────────────────────────────────────────────
  //
  // ⚠ n0, NEVER n — the same rule snow is written around one block down, and for the same physical
  // reason: rain arrives by gravity against the REAL surface, and n carries the albedo-recovered
  // relief, so taken off it a brick wall would run wet in its mortar joints alone.
  //
  // ⚠ AND A SOFFIT STAYS DRY, which is the whole of what makes this read as rain rather than as a
  // filter over the city. Rain falls DOWN: a flat roof, a sill, a coping and a parapet hold water,
  // a wall takes a share of it, and the underside of a canopy, an awning, a balcony or an arch is
  // sheltered and stays the colour it was. That is one expression, and it is the cheapest
  // believable thing in the whole term — a dry soffit over a wet pavement is what a photograph of
  // a rained-on street actually looks like.
  //
  // ⚠ AND IT IS solid, so the flat adornment layer is left alone. Those quads are painted by the
  // 2-D renderer as one fill with no texture and no light ramp; wetting them would be improving on
  // GLASS rather than reproducing it, which is the rule the whole material block opens with.
  float wetW = uWet > 0.001 ? uWet * clamp(0.55 + 0.60 * n0.z, 0.0, 1.0) * solid : 0.0;
  // The eye, needed by the material block AND by the wet specular down in the light loop.
  vec3 Vw = normalize(uEye - vWorld);
  float snowW = 0.0;
  if (uSnow > 0.001) {
    float lo = mix(0.97, 0.18, uSnow), hi = mix(1.02, 0.46, uSnow);
    snowW = smoothstep(lo, hi, n0.z);
    // A coarse world-phased break so a long parapet is not one even ribbon. Deliberately weak:
    // wind scours a roof unevenly, it does not dapple it.
    float g = sin(vWorld.x * 3.1 + 1.7) * sin(vWorld.y * 2.7 - 0.9);
    snowW = clamp(snowW * (0.88 + 0.12 * g) , 0.0, 1.0);
  }
  // ── RELIEF, RECOVERED FROM THE ALBEDO'S OWN GRADIENT ────────────────────────
  //
  // The painters bake their own light: matPlate draws a dark line under every lap and a bright one
  // above it, matStone shadows each joint, matConcrete rules its board lines. All of that is correct
  // for ONE sun angle and frozen at it — the joints on a wall do not move as the day goes round, and
  // at dusk they are lit from a direction the sky no longer is.
  //
  // A height field would fix it properly and there is no height field. What there is, is a texture
  // whose bright parts are mostly the parts that stick out and whose dark parts are mostly the parts
  // that are recessed — so the luminance gradient is a usable normal map, for free, with no second
  // atlas page and no change to any painter.
  //
  // ⚠ IT IS A LIE ON ANY SURFACE WHOSE COLOUR IS NOT ITS SHAPE, which is why the strength is a
  // per-family column rather than a constant: soot on brick, rust bleeding from under a rivet lap,
  // the near-black openings of a lattice truss. The lattice row is 0.20 for exactly that reason.
  //
  // ⚠ AND IT HAS TO HAPPEN BEFORE THE KEY TERM, WHICH IS THE WHOLE POINT AND WAS GOT WRONG FIRST.
  // It was written inside the material block below, where it perturbed a normal 'lit' had already
  // been computed from — so it reached the reflection and the specular and NOT the diffuse shading,
  // which is the only place a mortar joint or a plate lap actually shows. It measured as 25.2% of
  // wall pixels moved without it and 24.1% with it: a term that is correct, tunable, wired at both
  // ends, and inside the noise. __glMaterials() sweeps it separately for that reason.
  //
  // ⚠ AND textureLod, NEVER texture. This is inside a branch, and a plain texture() picks its mip
  // from screen-space derivatives taken across a quad of fragments — put one behind a test that some
  // of that quad fails and the result is undefined. The atlas has exactly one level, so stating it
  // costs nothing and removes the whole class. See sunShadow for what a NaN here is worth.
  // ⚠ THE TANGENT FRAME IS HOISTED BECAUSE TWO TERMS NEED IT AND THEY MUST AGREE. The relief below
  // reads the atlas along T and B; the bevel under it leans the normal along T and B; and
  // 'faceEdges' in world.js measured the edge distances in this same frame. Three copies of one
  // convention, and the one that can go wrong silently is the bevel — a frame that disagreed with
  // the JS would put the near edge on one axis and the lean on the other, which does not read as a
  // broken bevel, it reads as walls lit from a direction the sun is not.
  vec3 up = vec3(0.0, 0.0, 1.0);
  vec3 T = cross(up, n0);
  float tl = length(T);
  // A horizontal face — a roof, a canopy — has no horizon to take a tangent from, so it takes a
  // fixed one. Which axis hardly matters; what it must not be is the zero vector.
  T = tl > 0.001 ? T / tl : vec3(1.0, 0.0, 0.0);
  vec3 B = cross(n0, T);
  // ── WHAT THE TEXEL IS MADE OF (RENDER_TUNE.glMatPage) ──────────────────────
  //
  // Read once, here, because three terms below want it: the relief, the material row and the night
  // dim. ⚠ textureLod in a uniform branch, for the relief taps' reason. With the page off, 'mpg' is
  // zero, so 'pageK' is zero, 'wallMat' is vMat and every term reduces to the line it replaced.
  vec4 mpg = vec4(0.0);
  if (uMatPageOn > 0.5) mpg = textureLod(uMatPage, vUV, 0.0);
  // A texel the page speaks for: b is 1 + the family, so anything under half a step is silence.
  // Times texW, because a flat face samples an atlas entry it doesn't use.
  float pageK = step(0.5, mpg.b * 255.0) * step(0.5, texW);
  // ⚠ CLAMPED, because an index past the table is undefined behaviour, not a clamp (see uMat).
  int wallMat = pageK > 0.5 ? clamp(int(mpg.b * 255.0 + 0.5) - 1, 0, GLASS_MAX_MAT - 1) : int(vMat + 0.5);
  float glassK = mpg.r * pageK;
  // ── CURTAIN GLASS (RENDER_TUNE.glCurtain, gl/core/glsl/curtain.js) ─────────────────────────────
  //
  // A solid upright face of the glass family (a box in a GLASS_WALL palette, or a glazed drum) is
  // drawn per pixel: its pane grid, each pane's tilt, tint and reflectance, and the office behind it.
  // It takes the place of the atlas tile, whose grid was a few texels a storey and whose reflection
  // was painted in. The frame shades as metal and the glass as glass, through the same rows below.
  // ⚠ THE ONE CALL OF curtainAt. A per-fragment branch, so the function takes no derivatives: the
  // world position's are the ones taken at the top of main().
  float curtK = 0.0, cwGlass = 0.0, cwSpand = 0.0, cwRefl = 1.0, cwLod = 1.0, cwTrans = 1.0;
  vec3 cwAlb = vec3(0.0), cwTilt = vec3(0.0), cwEmit = vec3(0.0);
  float cwF0 = 0.40;
  if (uCurtain > 0.0 && paneK < 0.5 && abs(vMat - float(uGlassMat)) < 0.5 && solid > 0.5 && abs(n0.z) < 0.5) {
    curtK = 1.0;
    // A building whose power is off kept its day colours (its own blend is 0), so its offices are dark.
    float cwPow = uCurtNB > 0.02 ? clamp(vNbK / uCurtNB, 0.0, 1.0) : 1.0;
    curtainAt(vWorld, vWorld + vec3(uCurtO, 0.0), n0, T, B, Vw, vEdge, wDx, wDy, vColor, uCurtNight, uCurtLit, cwPow,
      cwGlass, cwSpand, cwAlb, cwTilt, cwEmit, cwRefl, cwLod);
    glassK = cwGlass;
    wallMat = uFrameMat;
  }
  // ── ORDINARY WINDOWS (RENDER_TUNE.glPane, gl/core/glsl/pane.js) ── the same road as curtain glass from here down: its
  // own albedo, a reflection by its own reflectance, and the room behind added after the night dim.
  // ⚠ THE ONE CALL OF paneAt, for curtainAt's reason.
  if (paneK > 0.5) {
    curtK = 1.0;
    float pnPow = uCurtNB > 0.02 ? clamp(vNbK / uCurtNB, 0.0, 1.0) : 1.0;
    paneAt(paneK, vUV.x, n0, T, B, Vw, vEdge, wDx, wDy, vGlow, uCurtNight, pnPow, cwAlb, cwTilt, cwEmit, cwRefl, cwLod);
    cwF0 = ${PANE_F0};
    glassK = 1.0;
    wallMat = uGlassMat;
  }
  // The surface page, read once for the relief and the roughness. 0 where it says nothing.
  vec4 spg = vec4(0.0);
  vec2 rlfW = fwidth(vUV);
  if (uSurfPageOn > 0.5) spg = textureLod(uSurfPage, vUV, 0.0);
  float surfK = step(0.5, spg.b) * step(0.5, texW);
  if (uMatStr > 0.0 && uBumpStr > 0.0) {
    // ⚠ AND THE SNOW BURIES IT. The relief is recovered from the ALBEDO, and under snow the albedo
    // is snow — so leaving this standing embosses the brickwork of the wall underneath onto the
    // drift lying on the ledge. Same argument as the floor mixing its material toward the hillshade
    // rather than toward flat white: what goes is the texture, not the shape.
    // And the cel look has none: its faces are flat by definition.
    float k = uMat[wallMat].w * uBumpStr * texW * (1.0 - snowW) * (1.0 - uToon) * (1.0 - curtK);
    // ⚠ NO RELIEF WHERE ANY OF THE THREE TAPS IS GLASS. A pane is the biggest step in value on a
    // facade, and the relief reads value as height, so a wall texel beside a lit window embossed a
    // ridge round it. That is why 'window grid' bump had to stay at 0.18; with the page on, the
    // wall takes its own family's bump and the panes take none.
    if (uMatPageOn > 0.5) {
      float gu = textureLod(uMatPage, vUV + vec2(uAtlasTexel.x, 0.0), 0.0).r;
      float gv = textureLod(uMatPage, vUV + vec2(0.0, uAtlasTexel.y), 0.0).r;
      k *= 1.0 - max(mpg.r, max(gu, gv)) * pageK;
    }
    float l0 = lum(atlasAt(vUV).rgb);
    float lu = lum(atlasAt(vUV + vec2(uAtlasTexel.x, 0.0)).rgb);
    float lv = lum(atlasAt(vUV + vec2(0.0, uAtlasTexel.y)).rgb);
    // ⚠ WHERE THE SURFACE PAGE SPEAKS, THE RELIEF READS HEIGHT, NOT BRIGHTNESS. Brightness is the
    // day-night blend of a painting, so the joints moved with the hour and a stain read as a bump;
    // height is the painter's own geometry and holds still. Same three taps, on the other page.
    if (uSurfPageOn > 0.5) {
      float hu = textureLod(uSurfPage, vUV + vec2(uAtlasTexel.x, 0.0), 0.0).r;
      float hv = textureLod(uSurfPage, vUV + vec2(0.0, uAtlasTexel.y), 0.0).r;
      // ⚠ THE JOINT'S EDGE, NOT A RAMP A TEXEL WIDE (RENDER_TUNE.glSurfBevel). The albedo is read at texel centres, so a
      // joint is a hard band, but the page magnifies bilinearly and every step in height became a slope across a whole
      // texel: a soft groove beside a sharp one. Here each texel's own height and its four neighbours' are read at their
      // centres, and the step to a neighbour is a bevel uSurfBevel of a texel wide either side of their shared edge,
      // steepest at the edge, so the groove lies exactly where the albedo draws it. Never narrower than a pixel and a
      // half, so far off it widens back to the ramp instead of shimmering. In the same per-texel units as hu and hv.
      if (uSurfBevel > 0.0) {
        vec2 sf = vUV / uAtlasTexel, se = fract(sf) - 0.5, sc = (floor(sf) + 0.5) * uAtlasTexel;
        vec2 sw = clamp(max(vec2(uSurfBevel), 1.5 * rlfW / uAtlasTexel), vec2(0.01), vec2(0.5));
        float h0 = textureLod(uSurfPage, sc, 0.0).r;
        float hR = textureLod(uSurfPage, sc + vec2(uAtlasTexel.x, 0.0), 0.0).r;
        float hL = textureLod(uSurfPage, sc - vec2(uAtlasTexel.x, 0.0), 0.0).r;
        float hD = textureLod(uSurfPage, sc + vec2(0.0, uAtlasTexel.y), 0.0).r;
        float hU = textureLod(uSurfPage, sc - vec2(0.0, uAtlasTexel.y), 0.0).r;
        vec2 sa = max(vec2(0.0), 1.0 - (0.5 - se) / sw), sb = max(vec2(0.0), 1.0 - (0.5 + se) / sw);
        hu = spg.r + ((hR - h0) * sa.x + (h0 - hL) * sb.x) / sw.x;
        hv = spg.r + ((hD - h0) * sa.y + (h0 - hU) * sb.y) / sw.y;
      }
      l0 = mix(l0, spg.r * uHeightGain, surfK);
      lu = mix(lu, hu * uHeightGain, surfK);
      lv = mix(lv, hv * uHeightGain, surfK);
    }
    // Bright is proud, so the normal tilts AWAY from the brighter neighbour. v runs down the face in
    // this atlas, which is why the B term is subtracted rather than added.
    n = normalize(n0 - (T * (lu - l0) - B * (lv - l0)) * (k * 6.0));
  }
  // ── THE GRAIN UP CLOSE (RENDER_TUNE.glDetail, docs/proposals/material-detail.md) ─────────────
  //
  // The atlas stretches one small tile over a whole face, so a wall you stand beside is a few texels a storey. This is
  // the grain the tile can't hold: a tiling layer per family laid in world tiles off the face's own frame (the T and B
  // above, the relief's), its normal leaned onto n and its multiplier on the albedo below, faded out by uDetFade.
  // ⚠ None on glass, snow or the cel look, for the relief's reasons; none on a flat adornment (texW).
  vec3 det = vec3(1.0, 0.0, 0.0);
  if (uDetOn > 0.5) {
    vec4 mx = uMatX[wallMat];
    float detK = uDetStr * step(0.5, mx.z) * max(texW, 0.7 * trimK) * (1.0 - snowW) * (1.0 - uToon) * (1.0 - glassK) * (1.0 - curtK)
      * (1.0 - smoothstep(uDetFade.x, uDetFade.y, vDepth));
    det = detailAt(vWorld + vec3(uDetO, 0.0), T, B, wDx, wDy, mx.z - 1.0, mx.w, detK);
    n = normalize(n + T * det.y + B * det.z);
  }
  // Each pane's own lean and bow, so the reflection breaks up sheet by sheet. Zero on the frame.
  if (curtK > 0.5) n = normalize(n + cwTilt);
  // ── THE CHAMFER ON EVERY EDGE IN THE CITY ───────────────────────────────────
  //
  // Nothing here is built with an arris. Every box meets its neighbour at a hard 90°, so there is
  // no surface anywhere on a building turned part-way toward the light — which is why the specular
  // note above had to conclude that a highlight on a flat box is not a highlight. A real building
  // has a few centimetres of chamfer on every corner, and that chamfer is the bright line running
  // down the edge of every masonry corner ever photographed.
  //
  // ⚠ NORMALS ONLY. Not one vertex moves, so the mesh still agrees face-for-face with the shape the
  // building COLLIDES as ('gl:mesh'), the occluder hull is untouched, and the face budget does not
  // move at all. A real inset chamfer costs about five times the faces and breaks that agreement.
  //
  // ⚠ AND IT IS BRANCHLESS INSIDE THE UNIFORM GUARD. 't' is 0 for every fragment further from an
  // edge than the bevel is wide, so the added term is the zero vector and 'n' comes back untouched
  // — which is the same arithmetic off-switch the two occlusion terms use, rather than a per
  // fragment jump. At uBevel 0 the guard is a uniform and nothing inside is reached at all.
  float bevelK = 0.0, bevelUp = 0.0;
  if (uBevel > 0.0 && paneK < 0.5) {   // (a pane's edge is its frame's, not an arris)
    float d = min(min(edgeD.x, edgeD.y), min(edgeD.z, edgeD.w));
    // a bar or a sill is thinner than the chamfer, so its own can't be more than a third of it
    float bw = mix(uBevel, min(uBevel, 0.3 * min(edgeD.x + edgeD.y, edgeD.z + edgeD.w)), trimK);
    // Squared, so the lean eases in rather than creasing at the inner limit of the chamfer.
    float t = clamp(1.0 - d / bw, 0.0, 1.0);
    // Which edge is nearest decides which way the surface turns. ⚠ Selected by comparison rather
    // than by a chain of ifs, which also handles a CORNER correctly for free: where two distances
    // tie, both terms fire and the normal leans diagonally, which is what a real corner does.
    vec3 dir = (-T) * step(edgeD.x, d) + T * step(edgeD.y, d)
             + (-B) * step(edgeD.z, d) + B * step(edgeD.w, d);
    // Trim's is a cut edge, one flat tone with a line where it starts, softened over the pixel and gone where it's finer
    // than one. The eased lean on a thing this small reads as an airbrushed bar.
    float ts = clamp(max(length(wDx), length(wDy)) / bw, 0.05, 2.0);
    float lean = mix(t * t, 0.75 * smoothstep(0.45 - 0.5 * ts, 0.45 + 0.5 * ts, t) * (1.0 - smoothstep(0.7, 2.0, ts)), trimK);
    vec3 nb = normalize(n + dir * (lean * uBevelTilt));
    // ⚠ AND THE CHAMFER HAS TO DARKEN AND BRIGHTEN THE SURFACE, NOT ONLY STEER THE KEY TERM. This
    // is the trap already written up on uShadowStr, one term along, and it caught this one too:
    // everything a normal does here reaches a wall through 'lit', whose only consumers are two
    // OVERLAY ALPHAS running 0.06-0.20 and 0.30-0.52. Measured end to end that way, a full 45°
    // chamfer moved 1.1% of a cab frame's wall pixels by a mean of 3 of 255 — correct, monotonic,
    // free, and very nearly invisible, which is word for word what the sun's shadow did.
    //
    // So the key-term DELTA the chamfer causes is applied to 'base' directly, the way the shadow
    // and both occlusion terms already are. ⚠ Signed, unlike those three: an edge turned toward the
    // light gets brighter and one turned away gets darker, and a chamfer that could only darken
    // would read as a dirty line down every corner rather than as a cut one.
    bevelK = (dot(nb, normalize(uKeyDir)) - dot(n, normalize(uKeyDir))) * 0.5;
    bevelUp = max(0.0, nb.z - n.z);
    n = nb;
  }
  float lit = clamp(0.5 + dot(n, normalize(uKeyDir)) * 0.5, 0.0, 1.0);
  // ⚠ THE SHADOW LANDS ON the KEY TERM, AND THAT IS THE FAITHFUL PLACE FOR IT. lit is the half-lambert
  // of the key, and it is the only thing the warm top overlay, the cool base overlay and their two
  // alphas are built from — so a surface the sun cannot see is one whose key term is 0, which is
  // the deep shadow side of GLASS's own palette rather than a new colour invented here. It also
  // makes the off switch exact: at strength 0 this line is lit = mix(lit, 0.0, 0.0).
  // ⚠ THE GUARD IS ON A UNIFORM, WHICH IS THE ONE KIND OF BRANCH THAT IS SAFE HERE. Every fragment
  // in the quad takes the same side of it, so nothing inside is evaluated on a lane that did not
  // run. It is also what makes the off switch free rather than merely exact: at strength 0 the four
  // samples are not taken at all.
  float shKraw = uShadowStr > 0.0 ? sunShadow(vWorld, n0) : 0.0;
  // ⚠ AND THE ANSWER IS SANITISED WITH A COMPARISON, NOT WITH clamp. Every comparison against NaN
  // is false by definition, so '> 0.0' rejects one where clamp — which is min(max(x,0),1) — is
  // left to whatever the driver does with NaN, and on this one it leaks. A NaN reaching the key
  // term does not make a dark building, it makes a BLACK one at full alpha: the shadow value is
  // the single most dangerous number in this shader, and it is cheaper to make it impossible than
  // to prove the four things upstream of it can never produce one.
  float shK = shKraw > 0.0 ? min(shKraw, 1.0) : 0.0;
  // A post or a person between the sun and the wall: the darker of the two maps, never the sum, so
  // a post standing in a building's shadow adds nothing to it. propShadow sanitises as shK does.
  if (uPropOn > 0.0) shK = max(shK, propShadow(vWorld) * uPropWall);
  // A cloud between the sun and the wall: the same key term a building's shadow takes away, so a
  // wall in a building's shadow under a cloud is no darker than either. uCloudOn carries the strength.
  if (uCloudOn > 0.0) shK = max(shK, cloudShadow(vWorld));
  // ── THE CEL LOOK'S LIGHT (RENDER_TUNE.glToon) ───────────────────────────────
  // The key term in a few flat steps, and the sun's shadow with a hard edge at half coverage (the
  // map's four taps give five levels; see sunShadow). shK carries uShadowStr, so it's divided out
  // for the step and put back.
  if (uToon > 0.0) {
    lit = mix(lit, toonBands(lit, uToonBands), uToon);
    if (uShadowStr > 0.0) shK = mix(shK, toonStep(0.5, shK / uShadowStr) * uShadowStr, uToon);
  }
  lit = mix(lit, 0.0, shK);
  // The palette colour is what a flat-shaded face gets; the atlas is what a textured one gets.
  // Mixed rather than branched because a branch here is a branch per fragment, and the untextured
  // path exists only for the silhouette comparison.
  // ⚠ A FLAT FACE IS ITS OWN COLOUR AND NOTHING ELSE. The panels, bands, louvres and coping the
  // adornments are made of are painted by the 2-D renderer as ONE fill — no wall texture, no light
  // ramp — so a shader that helpfully textured and shaded them would not be reproducing GLASS, it
  // would be improving on it, which is the one thing a port must not do.
  // ── ⚠ AND A HOLE IN THE ATLAS IS A HOLE IN THE CITY ────────────────────────
  // Every other surface in the page is opaque, so this alpha is 1 everywhere except on a cut
  // lattice, where 'matLattice' leaves the openings unfilled. Discarding there is what makes a
  // truss see-through, and it is an ALPHA TEST rather than a blend on purpose: a discarded
  // fragment writes no depth, so the sun-shadow and SSAO prepasses — which run this same program,
  // the only one in this file — inherit the holes for free and no sorting changes.
  // ⚠ IT IS GATED ON 'solid' AND ON THE TEXTURE MIX, or a flat-shaded adornment sampling an atlas
  // entry it does not use would discard on somebody else's alpha.
  vec4 atl = atlasAt(vUV);   // level 0 either way: the page has no mipmaps
  if (texW > 0.5 && atl.a < 0.5) discard;
  // Decoded before the mix, because the mix is the start of the lighting (see uLinIn).
  vec3 ownC = min(vColor * trimGain, vec3(1.0));
  vec3 surf = uLinIn > 0.5 ? mix(glassLin(ownC), glassLin(atl.rgb), texW) : mix(ownC, atl.rgb, texW);
  // Curtain glass brings its own albedo: the glass's dark body and the frame's metal.
  if (curtK > 0.5) surf = uLinIn > 0.5 ? glassLin(cwAlb) : cwAlb;
  // ⚠ HERE, AND NOT AFTER THE SHADING, WHICH IS THE WHOLE REASON THIS IS THREE LINES INSTEAD OF
  // THIRTY. Everything below composes a lit surface out of surf — the two overlays, the sun
  // shadow, the chamfer, both occlusion terms, the screen-space pass and then the point lights.
  // Substituting the albedo before any of that runs means snow is darker in shadow, darker down an
  // alley, darker under a canopy and lit by the neon bolted above it, with not one of those terms
  // knowing it exists. Mixed in at the end it would be a flat white decal over all of them.
  surf = mix(surf, uLinIn > 0.5 ? glassLin(vec3(0.90, 0.93, 0.98)) : vec3(0.90, 0.93, 0.98), snowW);
  // ── AND WHAT IS RUNNING DOWN IT ─────────────────────────────────────────────
  //
  // The city has had wet ground since the tarmac pass and nothing above the kerb has ever got wet:
  // it rains on Coldwater and the buildings stay the colour they are in July. WET_NOW is already
  // integrated, already classified and already handed to both ground layers — this is the same
  // scalar reaching the third one, which is exactly how uSnow got here.
  //
  // ⚠ DARKER IS THE EFFECT. Water fills a surface's own microstructure and traps the light that
  // scatters back out of it, so a wet brick wall is most of a stop down on a dry one. That is the
  // term you can see from a cab; the gloss below is the second-order one, and a first cut that led
  // with the gloss read as a city dipped in varnish.
  //
  // ⚠ AND IT IS SUBSTITUTED IN THE ALBEDO FOR THE REASON THE LINE ABOVE IS. Everything below
  // composes a lit surface out of surf, so a wet wall is darker in shadow, darker down an alley
  // and still lit by the sign bolted to it, with no term here knowing any of that exists.
  surf *= lf(mix(1.0, 1.0 - WET_DARKEN, wetW));
  // the detail's multiplier (1 where it's off or faded out), on the albedo for the wet line's reason
  surf *= lf(det.x);
  // grime (RENDER_TUNE.glGrime): darker and greyer where dirt collects, on the albedo for the wet line's reason. The
  // uniform guard skips it all at 0, so off is the old picture to the bit. None on glass, curtain glass or snow.
  if (uGrime > 0.0) {
    float gk = uGrime * solid * (1.0 - glassK) * (1.0 - curtK) * (1.0 - snowW) * (1.0 - 0.5 * uToon);
    float g = grimeAt(vWorld + vec3(uDetO, 0.0), n0, T, vBakedAo, edgeD, wDx, wDy, gk);
    float gy = dot(surf, vec3(0.2126, 0.7152, 0.0722));
    surf = mix(surf, vec3(gy) * vec3(1.0, 0.96, 0.88), 0.45 * g);
    surf *= lf(1.0 - 0.38 * g);
  }
  // wallLit's own two overlays, per fragment instead of as a canvas gradient: a warm top tinted
  // between sky and key by the light dot, and a darker base, both at alphas that depend on that
  // same dot. A flat tint is what this looked like before, and a flat tint reads as a wall painted
  // a lighter colour rather than a wall standing in light.
  // ⚠ AT LEVEL 2 THE OVERLAYS RUN ON DISPLAY VALUES AND THE RESULT IS DECODED. A mix toward a
  // colour has no exact linear twin: the same alpha in linear light weighs a dark target less, and
  // every wall came out lighter and flatter. Encoding, mixing as A does and decoding gives exactly
  // A's base, and the light added after it (lamps, highlights, reflection) still adds as light.
  vec3 surfD = uLinIn > 0.5 ? glassSrgb(surf) : surf;
  vec3 shadowSH = vec3(0.0); float shadowShOn = 0.0;
  vec3 skyD = uLinIn > 0.5 ? glassSrgb(uSky) : uSky;
  // The sky's light from the side a face turns to: the cube's own colours in place of the one sky
  // colour, held to that colour's brightness so the tuning above still means what it did. A wall
  // facing the sunset takes its warm side, a roof the zenith's blue, an overhang's underside the street.
  if (uSkySH > 0.0) {
    vec3 n = n0;
    vec3 e = uSH[0] * 0.886227 + (uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x) * 1.023328
      + (uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[7] * n.x * n.z) * 0.858086
      + uSH[6] * (0.743125 * n.z * n.z - 0.247708) + uSH[8] * 0.429043 * (n.x * n.x - n.y * n.y);
    e = max(e, vec3(0.0));
    vec3 skyL = uLinIn > 0.5 ? uSky : glassLin(uSky);
    float mean = max(dot(uSH[0] * 0.886227, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
    vec3 shSky = e * (dot(skyL, vec3(0.2126, 0.7152, 0.0722)) / mean);
    skyD = mix(skyD, glassSrgb(shSky), clamp(uSkySH, 0.0, 1.0));
    // The shade side is lit by the sky alone, so it takes the same turn: the shadow colour times how
    // much more (or less) sky this face sees than the average, per channel, clamped so a face
    // turned straight at the sunset doesn't glow.
    vec3 turn = clamp(shSky / max(skyL, vec3(1e-3)), vec3(0.4), vec3(2.0));
    vec3 shL = uLinIn > 0.5 ? uShadow : glassLin(uShadow);
    shadowSH = mix(vec3(1.0), turn, clamp(uSkySH, 0.0, 1.0));
    shadowSH = glassSrgb(shL * shadowSH);
    shadowShOn = 1.0;
  }
  vec3 keyD = uLinIn > 0.5 ? glassSrgb(uKey) : uKey;
  vec3 shadowD = uLinIn > 0.5 ? glassSrgb(uShadow) : uShadow;
  if (shadowShOn > 0.5) shadowD = shadowSH;
  vec3 topCol = mix(skyD, keyD, lit);
  float aTop = uStr * (0.06 + 0.14 * lit);
  float aBot = uStr * (0.30 + 0.22 * (1.0 - lit));
  // A cel face is one tone, so the ramp goes to its middle on a wall and to its top on a roof, where
  // a horizontal face's ramp already sits.
  // ...and a piece of trim is too small to carry a ramp of its own, so it takes one value, as a sculpture does.
  float ramp = mix(clamp(vRamp, 0.0, 1.0), 0.3, trimK);
  if (uToon > 0.0) ramp = mix(ramp, 0.5 * (1.0 - abs(n0.z)), uToon);
  vec3 shaded = mix(mix(surfD, topCol, aTop), mix(surfD, shadowD, aBot), ramp);
  vec3 base = mix(surfD, shaded, clamp(uVLight, 0.0, 1.0) * solid * (1.0 - 0.6 * trimK));   // trim has a light of its own, below
  float sunOn = max(0.0, dot(n, normalize(uKeyDir))) * max(0.0, uShadowStr - shK);   // how square the sun falls, as hard as its shadow is today
  // Metal trim's highlight: the sun on its face and the sky on its top edge, over the paint rather than through it.
  float glint = trimK * min(uMat[wallMat].y, 0.4) * TRIM_GLINT;
  // The sun's share goes with the daylight: moonlight through the same sum turned a brass plinth cream.
  if (uMatStr > 0.0) base += glint * (keyD * TRIM_GLINT_SUN * uNightDim * uNightDim * sunOn + skyD * bevelUp);
  if (uLinIn > 0.5) base = glassLin(base);
  // ⚠ THE SHADOW HAS TO DARKEN THE SURFACE, NOT ONLY STEER THE KEY TERM — and for solid faces it
  // only did the latter, which made the whole feature nearly invisible once its wiring was fixed.
  //
  // Everything above reaches a wall through 'lit', and the only consumers of 'lit' are two OVERLAY
  // ALPHAS: 'aTop' runs 0.06 to 0.20 and 'aBot' 0.30 to 0.52. So a fully shadowed wall differed
  // from a fully lit one by a shift in how strongly a gradient is laid over it — measured end to
  // end, strength 0 against strength 1.0 moved a cab frame by a mean of 0.72 of 255. The picture
  // was correct, tunable, monotonic, free, and not visible.
  //
  // The line this replaces darkened only FLAT faces ('1.0 - solid'), which is backwards: trim is
  // the half that was already getting a real shadow and the walls were the half that was not. One
  // multiply now covers both, with the flat case keeping the same 0.45 it had.
  //
  // ⚠ 'shK' ALREADY CARRIES 'uShadowStr' — sunShadow multiplies by it before returning — so the
  // constant is the shape of the falloff and RENDER_TUNE.glShadow is the knob. Two knobs here would
  // multiply into a strength slider that does not mean what it says.
  base *= lf(1.0 - SHADOW_DARK * shK);
  // Lit trim takes the light straight, since the overlays above move a surface a few percent and its shape is all it has
  // to show: the sky by how far it looks up, and the sun by how square it falls.
  float trimL = mix(TRIM_DOWN, TRIM_UP, 0.5 + 0.5 * n.z) + TRIM_SUN * sunOn;
  base *= lf(mix(1.0, trimL, trimK * (1.0 - 0.5 * trimSoft)));
  // The chamfer's own contribution, on the surface rather than on an overlay alpha — see the ⚠ in
  // the bevel block. Exactly 1.0 when the width is 0, because bevelK is initialised to 0 and the
  // block that writes it is guarded by that same uniform.
  // Trim takes it twice as hard: the bright edge is most of what says a thin bar has a front and a side.
  base *= lf(1.0 + BEVEL_SHADE * (1.0 + trimK) * bevelK);
  // The cel look's shade side: a flat multiply off the banded key term, so a face turned from the
  // light is a whole step darker. The overlays above move a wall only a few percent between its lit
  // and its shaded side, and banding that still reads as one tone. Every face takes it, flat ones
  // too, as the sun's shadow above does, or a sill would stand out bright on a shaded wall.
  if (uToon > 0.0) base *= lf(mix(1.0, mix(TOON_SHADE, 1.0, lit), uToon));
  // ── CONTACT OCCLUSION ───────────────────────────────────────────────────────
  //
  // Ambient occlusion is a CONTACT effect — the ground robs a surface of sky the closer that
  // surface is to it — so the quantity it wants is height above the ground, which this shader
  // already has for free in vWorld.z. No second pass, no depth readback, no extra attribute: at
  // uAo 0 the multiply is by exactly 1.0 and the frame is what shipped.
  //
  // ⚠ IT IS NOT THE WALL RAMP AND MUST NOT REPLACE IT. vRamp is the Gouraud fake — a per-FACE
  // gradient that lands the warm sky catch at a wall's top edge — and it is most of what stops a
  // flat-shaded box reading as a flat-shaded box. This is a separate, absolute term underneath it,
  // which is why it multiplies rather than joining that lerp.
  //
  // ⚠ AND IT GOES BEFORE THE LIGHTS, DELIBERATELY. A neon sign in a dark corner should still light
  // that corner; occlusion is a statement about the SKY, not about every photon in the scene.
  // Putting it after would let a shaded plinth swallow the wash off a sign bolted to it.
  // ⚠ COLLECTED INTO A SCALAR RATHER THAN MULTIPLIED STRAIGHT IN, because the material terms below
  // need the same answer. A reflection is a statement about how much sky a surface can see, exactly
  // as these two are, so an environment term that ignored them would light the inside of a recessed
  // doorway with the open sky it cannot reach — which is how a shiny surface gets a bright corner
  // where the matte version of it has a dark one.
  float occ = 1.0 - uAo * exp(-max(0.0, vWorld.z) * uAoFall);
  base *= lf(occ);
  // ── AND THE CONCAVE HALF, WHICH IS THE ONE THE HEIGHT TERM ABOVE CANNOT SEE ────────────────
  // vBakedAo is 1 where the vertex sees open sky and falls toward 0 in a corner, sampled against
  // the building's own solid volume at mesh-capture time (gl/world.js). Interpolating it across the
  // face is the whole reason it is a vertex attribute rather than a uniform: the gradient IS the
  // effect, and a per-face value would just be a differently-lit flat quad.
  // ⚠ SAME PLACEMENT ARGUMENT AS THE TERM ABOVE — before the lights. Occlusion is a statement about
  // the SKY, and a neon sign in a recessed doorway must still light the doorway.
  occ *= 1.0 - uBakedAo * (1.0 - clamp(vBakedAo, 0.0, 1.0));
  base *= lf(1.0 - uBakedAo * (1.0 - clamp(vBakedAo, 0.0, 1.0)));
  // ── AND THE HALF NEITHER OF THOSE CAN SEE: THE BUILDING NEXT DOOR ──────────
  //
  // Both terms above are LOCAL by construction. 'uAo' is a height above the ground and 'vBakedAo'
  // is sampled against THE MODEL'S OWN solid at capture time, so a narrow gap between two different
  // buildings, a canopy over a neighbour's frontage and an alley are all invisible to them — and a
  // city is largely made of those. The baked pass could not answer it either: the neighbours change
  // with the camera, so it could not live in the per-model memo that makes it affordable.
  //
  // ⚠ SAME PLACEMENT ARGUMENT AS THE TWO ABOVE, AND IT MATTERS MORE HERE. Occlusion is a statement
  // about the SKY, so it goes before the lights: a neon sign in an alley must still light the alley.
  // It also multiplies 'occ', because the environment reflection is the same statement about how
  // much sky a surface can see — a shiny wall in a gap must not reflect the open sky it cannot see.
  if (uSsaoStr > 0.0) {
    float ss = texture(uSsao, gl_FragCoord.xy / uViewport).r;
    // ⚠ SANITISED WITH A COMPARISON, NOT A CLAMP — the rule established beside sunShadow. A NaN or
    // an unbound sampler reaching an occlusion multiply is not a missing shadow, it is a BLACK
    // CITY, and every comparison against NaN is false by definition so this rejects one.
    float k = ss >= 0.0 && ss <= 1.0 ? 1.0 - uSsaoStr * (1.0 - ss) : 1.0;
    occ *= k;
    base *= lf(k);
  }
  // The cel look's occlusion: one flat step of shade where the three terms above take more than
  // TOON_AO_CUT off, in place of their gradient. base already carries occ, so it's divided back
  // out; occ is at least 0.2 with all three at full strength, and the floor covers uAo past 1.
  if (uToon > 0.0) {
    float occM = mix(occ, mix(TOON_AO_DARK, 1.0, toonStep(TOON_AO_CUT, occ)), uToon);
    base *= lf(occM / max(occ, 1e-3));
    occ = occM;
  }
  // The occlusion also scales the light terms added below (reflection, highlight, sheen), which A
  // added as display values, so at level 2 it is a linear factor like the ones above.
  occ = lf(occ);
  // ── AND WHAT THE SURFACE IS MADE OF ─────────────────────────────────────────
  //
  // ⚠ THE BRANCH IS ON A UNIFORM AND NOTHING ELSE, which is the one kind that is safe here: every
  // fragment in a quad takes the same side, so the two texture taps inside are never evaluated on a
  // lane that did not run. A branch on 'solid' would be per fragment and is exactly the undefined
  // behaviour sunShadow is written around — so 'solid' MULTIPLIES instead, and the adornment layer
  // is left flat-shaded by arithmetic rather than by a jump.
  if (uMatStr > 0.0) {
    // ⚠ ROUNDED, NOT TRUNCATED. The attribute travels as a float and comes back through a flat
    // varying, so 6.0 can arrive as 5.999999 and int() would take it to 5 — a building silently
    // wearing the family next to its own. ('wallMat' does that rounding, or reads the page.)
    int mi = wallMat;
    // A pane is glass whatever the wall round it is made of. glassK is 0 off the page, and mix(a, b,
    // 0.0) is a, so without the page these are the three reads they always were.
    vec4 M = mix(uMat[mi], uMat[uGlassMat], glassK);
    float sheen = mix(uMatX[mi].x, uMatX[uGlassMat].x, glassK);
    // ⚠ SNOW IS MATTE, AND THE MATERIAL TABLE UNDERNEATH IT IS NOT. A copper roof, a glazed
    // atrium and a steel canopy are the surfaces most likely to be horizontal enough to hold snow,
    // and they are exactly the rows with the strongest environment and specular response — so
    // without this the drift on a verdigris roof reflects the sky like the metal it is covering.
    float mk = uMatStr * solid * (1.0 - snowW) * mix(1.0, TRIM_MAT, trimK);
    // Hoisted out of this block, because the wet specular in the light loop needs it too.
    vec3 V = Vw;

    // ── THE ENVIRONMENT ───────────────────────────────────────────────────────
    //
    // ⚠ OFF THE REFLECTED RAY, NEVER OFF THE NORMAL. Every facade in this city is vertical, so every
    // wall normal has the same elevation — zero — and a sky/ground blend taken off n is one flat
    // colour on every building, which reads as a tint somebody added. The reflection swings: stand
    // under a glass tower and its lower floors hand you the sky while its upper floors hand you the
    // ground, and the line between them moves as you drive. That gradient IS what glass looks like.
    vec3 R = reflect(-V, n);
    vec3 env = mix(uEnvDn, uEnvUp, smoothstep(-0.35, 0.55, R.z));
    // The roughness the table's exponent stands for: Blinn-Phong n is about a GGX alpha of
    // sqrt(2 / (n + 2)), so curtain glass (90) is 0.15 and weathered render (8) is 0.45. Read by the
    // cube's level and the GGX lobe below, so the two agree about how blurred a surface is.
    // The surface page's roughness scale: 0.5 is the family's own, each step of 0.5 doubles or halves it.
    float alphaR = sqrt(2.0 / (max(1.0, M.x) + 2.0)) * mix(1.0, exp2((spg.g - 0.5) * 2.0), surfK);
    if (uEnvCubeOn > 0.5) {
      // ⚠ textureLod, in a uniform branch, for the relief taps' reason. The level is alpha times the
      // chain's depth: a mirror reads the 32-texel top, a matte wall the 4-texel level.
      vec3 ec = textureLod(uEnvCube, R, alphaR * uEnvMaxLod).rgb;
      env = uLinIn > 0.5 ? glassLin(ec) : ec;
    }
    // ── AND THE CITY IN IT ────────────────────────────────────────────────────
    //
    // Two flat colours make a tower reflect the WEATHER. What every photograph of a curtain wall is
    // mostly made of is other BUILDINGS — the skyline across the middle, the street below, sky only
    // at the top. 'uEnvStrip' is one texel per bearing: rgb is the mass in that direction and alpha
    // is how high it stands, as a bounded slope. See gl/skyline.js for why this is a probe rather
    // than a planar mirror or a screen-space trace (both fail on a vertical wall, differently).
    if (uEnvCity > 0.001) {
      // ⚠ THE AZIMUTH IS THE RAY'S, AND THE TEXTURE WRAPS. atan is (-π,π]; mapping it to 0..1 puts
      // the join at due west, and a CLAMPed strip would blend that bin into its opposite — a seam
      // in the glass at one fixed compass bearing that does not move when you do.
      float az = atan(R.y, R.x) * 0.1591549431 + 0.5;
      vec4 sl = texture(uEnvStrip, vec2(az, 0.5));
      float t = (sl.a - 0.5) * 2.0;
      float skySlope = t / max(1e-3, 1.0 - abs(t));
      // ⚠ SLOPE AGAINST SLOPE, NEVER HEIGHT AGAINST HEIGHT. A reflected ray has a direction and no
      // distance, so the only comparable quantity is angular — which is also why a near low shed
      // can stand higher in a reflection than a far tower.
      float raySlope = R.z / max(1e-3, length(R.xy));
      // Below the skyline is mass; below the ground horizon is ground, which 'env' already has.
      float city = (1.0 - smoothstep(skySlope - 0.09, skySlope + 0.09, raySlope))
                 * smoothstep(-0.03, 0.07, raySlope);
      vec3 cityC = (uLinIn > 0.5 ? glassLin(sl.rgb) : sl.rgb) * uEnvDim;
      // Curtain glass reflects BUILDINGS, not one colour per bearing: a reflected block is lighter or
      // darker than the next by its bearing, it stands in the same daylight the glass does (the strip is
      // its palette, dimmed), and after dark it's lit from inside. Binned by the ray's bearing, so it
      // moves across the glass as the eye does. ⚠ NOT A WINDOW SPECKLE: binned finer than this, a
      // reflected window grid is a different cell at every pixel and reads as static on the glass.
      if (curtK > 0.5) {
        float hb = cwHash(vec3(floor(az * 540.0), 3.0, 11.0));
        cityC = mix(cityC * (0.78 + 0.5 * hb), env, 0.22 * (1.0 - uCurtNight));
        cityC += vec3(1.0, 0.84, 0.62) * (0.07 * uCurtNight * hb);
      }
      env = mix(env, cityC, clamp(city * uEnvCity, 0.0, 1.0));
    }
    float ndv = clamp(dot(n, V), 0.0, 1.0);
    // Schlick. Near zero face-on, one at grazing, and the fifth power is what makes it hug the
    // silhouette instead of washing the whole wall.
    float fres = pow(1.0 - ndv, 5.0);
    // ⚠ A CONDUCTOR REFLECTS ITS OWN COLOUR AND A DIELECTRIC REFLECTS THE LIGHT'S. This single line
    // is most of what separates sheet copper from plaster painted the same brown: verdigris hands
    // back a green sky, render hands back a white one.
    // (trim keeps more of its hue: the lift was tuned on pale siding, and it greyed a dark brass frame)
    vec3 spc = mix(vec3(1.0), surf * (1.6 + 0.8 * trimK) + 0.12 - 0.08 * trimK, M.y);
    // ⚠ WET RAISES THE REFLECTIVITY AND DELIBERATELY NOT THE SUN'S LOBE. Water lying on a surface
    // makes it a better mirror, and the term that carries that here is the Fresnel-weighted
    // environment — which hugs the grazing angles and the silhouette, so it varies across a wall as
    // the wall recedes. The lobe does not: the note under the highlight below says why, and every
    // face in this city is planar, so a sharper lobe would simply paint a whole wall lighter.
    float refl = mix(M.z, min(1.0, M.z + WET_REFL), wetW);
    // ⚠ A METAL REFLECTS FACE-ON AND A DIELECTRIC DOES NOT, and for a long time this line said
    // otherwise. Schlick is F = F0 + (1 - F0)·fres, where F0 is the surface's OWN reflectance at
    // normal incidence: about 0.045 for glass, brick or render, and 0.8-0.95 for polished metal.
    // Written as refl·(0.045 + 0.955·fres) every family got the dielectric's F0 and only reached
    // its own value at a grazing angle — so chrome, whose entire identity is that it hands you the
    // world, reflected 3.6% of it when you looked straight at it and was light grey paint with a
    // rim on it. That is exactly the 'chrome does not look reflective' report.
    //
    // ⚠ AND IT IS SCALED BY 'metal' RATHER THAN APPLIED TO EVERYTHING, which is what keeps it from
    // being a change to the whole city: at M.y = 0 the expression reduces to the old one TERM FOR
    // TERM, so every brick, stone, stucco, timber, concrete and glass wall in Coldwater is
    // bit-identical. Only the six metal rows move, and they move toward what they already claim to
    // be. 'uMetalRefl' 0 is the picture that shipped.
    float f0 = refl * mix(0.045, 1.0, M.y * uMetalRefl);
    // The split sum's second term (Karis 2013, the analytic fit for mobile, so no LUT and no
    // sampler): how much of the prefiltered light a rough lobe actually hands back, as F0 * A + F90 * B.
    // It dims a rough wall's grazing rim, which Schlick alone leaves at full mirror. Mixed by a
    // uniform, and mix(a, b, 0.0) is a, so at uEnvPre 0 envAmt is the old Schlick to the bit.
    vec4 ebr = sqrt(alphaR) * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
    float ea = min(ebr.x * ebr.x, exp2(-9.28 * ndv)) * ebr.x + ebr.y;
    vec2 envAB = vec2(-1.04, 1.04) * ea + ebr.zw;
    float envAmt = clamp(mix(f0 + (refl - f0) * fres, f0 * envAB.x + refl * envAB.y, uEnvPre) * mk, 0.0, 1.0);
    // Curtain glass: each pane's own reflectance, and what's left of the light through it for the
    // office behind (added after the night dim, below).
    // ⚠ NOT THE GLASS ROW'S OWN F0. That row was tuned over an atlas that painted the sky into the
    // albedo; here the albedo is the dark body of the glass, so the reflection has to carry the pane
    // as it does on a real tower: coated glass is about a quarter mirror face-on and all mirror at
    // grazing, and its reflection takes a little of the coating's hue, never the dark body's.
    if (curtK > 0.5) {
      float f0c = cwF0 * cwRefl;
      envAmt = mix(envAmt, clamp(mix(f0c + (1.0 - f0c) * fres, f0c * envAB.x + envAB.y, uEnvPre) * mk, 0.0, 1.0), glassK);
      vec3 hueC = vColor / max(max(vColor.r, max(vColor.g, vColor.b)), 0.05);
      spc = mix(spc, mix(vec3(1.0), uLinIn > 0.5 ? glassLin(hueC) : hueC, 0.22), glassK);
    }
    cwTrans = 1.0 - envAmt;
    // ⚠ AND THE DIFFUSE GOES DOWN AS THE METAL GOES UP, before the mix and not after. A conductor
    // has almost no diffuse — what you see IS the reflection — and leaving the diffuse standing is
    // what makes every attempt at chrome come out as light grey paint with a highlight on it.
    vec3 diff = base * lf(1.0 - 0.55 * M.y * mk);
    base = mix(diff, env * spc * occ, envAmt);

    // ── THE SUN'S OWN HIGHLIGHT ───────────────────────────────────────────────
    //
    // ⚠ AGAINST uKeyDir AND NOT uSunDir. uSunDir is written only on the frames the shadow pass
    // actually runs, so a term reading it would hold whatever direction it was handed last — the
    // city carrying yesterday afternoon's highlight all night, which is the trap already recorded
    // beside uShadowStr. uKeyDir is written every frame, and it is the direction the rest of this
    // shader is already shading against, so the highlight lands where the lit side is.
    vec3 Hv = normalize(normalize(uKeyDir) + V);
    float sp = pow(max(0.0, dot(n, Hv)), max(1.0, M.x));
    if (uGGX > 0.5) {
      // ⚠ A GGX LOBE WITH ITS PEAK HELD AT 1, so the first frame compares with the Phong it replaces:
      // the same exponent gives the same peak, and what changes is the SHAPE (GGX's long tail, which
      // is what reads as polish) and the grazing behaviour (Smith shadowing and a Schlick term).
      // D / D(peak) for GGX is alpha^4 / (nh^2 (alpha^2 - 1) + 1)^2.
      float a2 = alphaR * alphaR;
      vec3 Lk = normalize(uKeyDir);
      float nh = max(0.0, dot(n, Hv)), nl = max(0.0, dot(n, Lk)), nv = max(1e-3, dot(n, V));
      float dd = nh * nh * (a2 - 1.0) + 1.0;
      float shape = a2 * a2 / max(1e-6, dd * dd);
      // Smith G1 for each of light and view: 1 for a smooth surface face-on, falling at grazing.
      float gL = 2.0 * nl / (nl + sqrt(a2 + (1.0 - a2) * nl * nl));
      float gV = 2.0 * nv / (nv + sqrt(a2 + (1.0 - a2) * nv * nv));
      // Schlick against the surface's own F0, as a gain on the face-on value and capped, so a grazing
      // sun brightens the rim without turning every dielectric edge white.
      float f0 = mix(0.04, 1.0, M.y);
      float fr = f0 + (1.0 - f0) * pow(1.0 - max(0.0, dot(V, Hv)), 5.0);
      sp = shape * gL * gV * nl * min(fr / f0, 4.0);
    }
    // ⚠ SCALED BY THE REFLECTIVITY COLUMN, or a matte surface gets a full-strength highlight that
    // merely happens to be wide: pow(x, 8.0) still peaks at exactly 1.0. Stucco's 0.10 is what
    // makes a rendered wall look damp rather than polished.
    // ⚠ AND KILLED IN SHADOW. shK already carries uShadowStr, so at glShadow 0 this is unchanged.
    // ⚠ AND IT IS DELIBERATELY SMALL, BECAUSE A HIGHLIGHT ON A FLAT BOX IS NOT A HIGHLIGHT. Every
    // face in this city is planar, so a lobe evaluated across one has a single normal and therefore
    // a single value: it does not read as a glint travelling over a surface, it reads as that whole
    // wall being painted a lighter colour. First measured at (0.35 + 0.65·metal) — The Forge came
    // back uniformly brighter, which is precisely what "the wall got lighter" looks like. What
    // actually carries a material here is the RELIEF, which varies per texel; this is the small
    // second term that tells you the relief is wet rather than dry.
    // ⚠ PER FAMILY NOW, AND 'uSpecStr' 0 IS EXACTLY THE EXPRESSION THAT SHIPPED. The note above
    // is a fact about FLAT faces and it still governs every masonry row, all of which carry
    // their old value in the table. What it was wrong about is the polished families: they live
    // on drums and curtain walls, where the surface really does curve away from the light and a
    // lobe really does travel across it.
    float specK = mix(0.15 + 0.30 * M.y, mix(uMatX[mi].y, uMatX[uGlassMat].y, glassK), uSpecStr);
    base += uKey * (sp * M.z * specK * mk * (1.0 - shK) * occ);
    // ── SHEEN ─────────────────────────────────────────────────────────────────
    //
    // A broad view-facing lift with no lobe at all. It is what a surface does when it is so rough
    // that the highlight stops being a highlight and the whole thing simply brightens as it turns
    // away from you: straw, render, cloth — and frosted glass, which is the entire trick behind the
    // frost row. There is nothing to see through and nothing to refract (every glazed surface in
    // this city is an opaque skin over a building), so what frost needs is a reflection that has
    // lost its lobe and gained an even glow, which is a wide exponent beside a big number here.
    base += mix(uEnvUp, vec3(1.0), 0.25) * (sheen * fres * mk * occ);
  }
  // The night outside its lights. Dimmed BEFORE the lights are added, so a lamp or a sign stands
  // out of a darker wall rather than dimming with it. A texel already bright here is a lit window
  // baked into the night atlas, which is a light source too, so it keeps its brightness.
  vec3 undimmed = base;
  // ⚠ WHERE THE PAGE SPEAKS, IT SAYS WHICH TEXELS ARE LIT, and the brightness guess stands down.
  // The guess runs on the LIT colour, so a bright reflection escaped the dim and a lit window in
  // shadow fell under it; the page's g is the pane loop's own answer. Elsewhere it's the guess.
  // The guess's thresholds are display values, so a linear base is encoded before it is asked.
  // ⚠ The guess starts at 0.55, not 0.28: a tan or whitewashed wall sits near 0.45 and was taken
  // for a lit window, so whole buildings kept most of their daylight tone at midnight. 0.55 → 0.68 for
  // the same reason: pale trim at about 0.65 stayed bright on a dimmed wall, a white frame round a dark box.
  float litK = mix(smoothstep(0.68, 0.88, dot(uLinIn > 0.5 ? glassSrgb(base) : base, vec3(0.299, 0.587, 0.114))), mpg.g * uNBMat, pageK);
  // A face the arm lit after dark says so by its own night colour, whatever its brightness, so a mint
  // pane keeps its light while the guess leaves pale trim to the dim. Faces that take their colour
  // from the atlas are the page's to answer. A sign's fill has the same colour day and night, so a flat
  // face also counts as lit when it's strongly coloured, which pale trim never is. That's on the peak
  // channel, not luma: a blue or magenta sign is well under the guess's 0.68.
  vec3 litD = uLinIn > 0.5 ? glassSrgb(base) : base;
  float litMx = max(litD.r, max(litD.g, litD.b)), litSat = (litMx - min(litD.r, min(litD.g, litD.b))) / max(litMx, 0.001);
  litK = max(litK, max(vLitN * (1.0 - texW), (1.0 - solid) * smoothstep(0.45, 0.65, litSat) * smoothstep(0.55, 0.75, litMx)));
  // ⚠ SNOW IS NEVER A LIT WINDOW. Its 0.9 albedo sits well over the guess's 0.55, so every snowy
  // roof, sill and awning was taken for a light source and kept its daylight white at midnight.
  // snowW is 0 on anything that isn't facing up, so a wall's lit windows are untouched.
  litK *= 1.0 - snowW;
  // Curtain glass's light is its offices, added after the dim; the reflection dims like any wall.
  // And trim is never a light (trimIsLight leaves those out): a white pilaster was bright enough for the guess to keep.
  litK *= (1.0 - curtK) * (1.0 - trimK);
  // ⚠ THE DIM WAS TUNED AS A FACTOR ON DISPLAY VALUES. Halving linear light only takes about a
  // quarter off what the eye sees, so at level 2 the night came out washed grey. A display factor k
  // is roughly k^2.2 in linear light, which keeps the night as dark as it was tuned.
  float nightK = lf(uNightDim);
  base *= mix(nightK, 1.0, litK);
  // And greyer: the dark loses its colour with its light (scotopic). Keyed off the same dim, so a
  // day frame is untouched; a lit texel keeps its colour, and the lamp lift below mixes toward the
  // undimmed colour, so the colour comes back only where a light reaches.
  base = mix(base, vec3(dot(base, vec3(0.299, 0.587, 0.114))), clamp((1.0 - uNightDim) * 1.1, 0.0, 0.85) * (1.0 - litK));
  // The office behind the glass, seen through what the glass doesn't reflect. A light source, so after
  // the dim; and before the lamps, which add to it as they add to any wall.
  if (curtK > 0.5) base += (uLinIn > 0.5 ? glassLin(cwEmit) : cwEmit) * cwTrans;
  // The lamps give back what the night took, and no more. Each light lifts the dimmed wall toward
  // its own undimmed colour, tinted by the lamp, capped at 1 per channel, so a wall under a lamp is
  // never brighter than it is by day. The cap is what the additive wash below lacked (it drowned the
  // signage and was switched off); this term cannot.
  vec3 lamp = vec3(0.0);
  vec3 sign = vec3(0.0);
  vec3 shine = vec3(0.0);
  vec4 shM = mix(uMat[wallMat], uMat[uGlassMat], glassK);
  float shA = sqrt(2.0 / (max(1.0, shM.x) + 2.0));
  // Brick, stone, render and board (gloss 16 and under) take none, and don't pay for it.
  float shOn = uShine * solid * smoothstep(16.0, 24.0, shM.x);
  // The city own lights, added on top of the key shading.
  if (uLGOn == 1) {
    // Every light whose reach covers this cell (gl/lightgrid.js, mass mode), in place of the slots.
    // The table holds display colours; the uniform path is handed them already linear at level 2.
    uvec2 hc = lgCell(vWorld.xy);
    for (uint k = 0u; k < hc.y; k++) {
      int li = lgAt(hc.x + k);
      vec4 P = lgP(li), X = lgX(li), Y = lgY(li);
      vec4 LC = lgC(li);
      // A cell lists every light whose reach touches it, but most miss this pixel. Out of reach of
      // the lift, the wash and the sign's patch, the light adds nothing, so skip it before the
      // colour decodes (six pows a light): the grid loop was most of the wall's cost at night.
      float far2 = max(max(X.w, Y.x), LC.w);
      vec3 dl = P.xyz - vWorld;
      if (dot(dl, dl) >= far2 * far2) continue;
      vec3 raw = LC.rgb, C = X.rgb;
      if (uLinIn > 0.5) { raw = glassLin(raw); C = glassLin(C); }
      massLight(P.xyz, raw, LC.rgb, C, X.w, Y.x, n, Vw, wetW, lamp, base);
      if (shOn > 0.0) {
        float hd = max(0.001, length(dl)), ha = max(0.0, 1.0 - hd / max(0.001, Y.x));
        shine += Y.yzw * (ha * ha * lampSpec(dl / hd, hd, n, Vw, shA, mix(0.04, 0.9, shM.y)));
      }
      // ── A SIGN'S OWN LIGHT ON ITS OWN WALL (LIGHT_TUNE.sign, stage A2) ──────────────────────
      //
      // Not the wall wash: that was a broad field over the whole facade and was cut six times for
      // drowning the lettering. This reaches only the sign's own patch of wall (lgC.w is the
      // light's 'sr', a share of its reach, and 0 for an area wash), and is capped below at the
      // wall's undimmed colour, so a sign can tint the bricks it hangs on and never light them past
      // daylight. Grid path only: the slot path would need another uniform array, and the uniform
      // budget is what caps the slots at all (see MAX_LIGHTS).
      float SR = LC.w;
      if (uSignLift > 0.0 && SR > 0.0) {
        vec3 sd = P.xyz - vWorld;
        float sdist = length(sd);
        float sa = clamp(1.0 - sdist / SR, 0.0, 1.0);
        sign += Y.yzw * (sa * sa * max(0.0, (dot(n, sd / max(0.001, sdist)) + 0.6) / 1.6));
      }
    }
  } else {
    for (int i = 0; i < GLASS_MAX_LIGHTS; i++) {
      if (i >= uNLight) break;
      massLight(uLightP[i], uLightRaw[i], uLinIn > 0.5 ? glassSrgb(uLightRaw[i]) : uLightRaw[i], uLightC[i], uLightR[i], uLightLR[i], n, Vw, wetW, lamp, base);
    }
  }
  // A lift toward the undimmed wall is a mix, so at level 2 it runs on display values (see the overlays).
  vec3 liftW = min(vec3(1.0), lamp * uLampLift);
  if (uLinIn > 0.5) { vec3 bD = glassSrgb(base); base = glassLin(bD + max(vec3(0.0), glassSrgb(undimmed) - bD) * liftW); }
  else base += max(vec3(0.0), undimmed - base) * liftW;
  // (a little past the wall's daylight colour, or a tube on black paint lights nothing: at two metres it can't be the wash)
  // Brought under the cap whole, not a channel at a time, or a strong green sign turns the wall grey.
  if (uSignLift > 0.0) {
    vec3 sg = sign * uSignLift * (0.35 + 0.65 * sqrt(undimmed)) * (1.0 - litK);
    float cap = 0.12 + 1.4 * max(undimmed.r, max(undimmed.g, undimmed.b));
    base += min(sg * cap / (cap + max(sg.r, max(sg.g, sg.b))), max(vec3(0.0), undimmed * 1.4 + 0.12 - base));
  }
  // The lamps and signs in the wall itself. A metal's highlight takes its own colour, as its reflection does.
  if (shOn > 0.0) {
    vec3 hue = uLinIn > 0.5 ? glassSrgb(surf) : surf;
    hue = mix(vec3(1.0), hue / max(max(hue.r, max(hue.g, hue.b)), 0.05), 0.7 * shM.y);
    vec3 s = lampSpecSum(shine * hue * shOn * mix(1.0, 0.4, glassK), 0.9, uToon * (1.0 - glassK)) * ((1.0 - snowW) * clamp(uMatStr, 0.0, 1.0));
    base += uLinIn > 0.5 ? glassLin(s) : s;
  }
  // ⚠ AND THERE IS NO EMISSION TERM HERE, WHICH WAS MEASURED RATHER THAN ASSUMED. One sat on this
  // line and moved 0.0% of wall pixels at every seat: everything above IS light arriving at a wall,
  // and every emissive surface in the city is a FLAT face, which 'solid' has already excused from
  // all of it. The account is beside faceEdges in world.js.
  // ── THE INK LINES (RENDER_TUNE.glInk) ───────────────────────────────────────
  // After the lights, so a line under a lamp stays a line; before the fog, so the haze takes it with
  // the wall. Detail goes first with distance and the outline last (see gl/ssao.js for the split).
  // ⚠ SANITISED WITH A COMPARISON, for the SSAO lookup's reason above.
  if (uInkStr > 0.0) {
    vec2 e = textureLod(uInk, gl_FragCoord.xy / uViewport, 0.0).rg;
    e = (e.x >= 0.0 && e.x <= 1.0 && e.y >= 0.0 && e.y <= 1.0) ? e : vec2(0.0);
    float ink = max(e.x * (1.0 - smoothstep(uInkFade.x, uInkFade.y, vDepth)),
                    e.y * (1.0 - smoothstep(uInkFade.z, uInkFade.w, vDepth))) * uInkStr;
    base = mix(base, uInkCol, ink);
  }
  // GLASS's own fog curve, squared, scaled by the same amount its slider sets — see fogWeight.
  float ff = clamp((vDepth - uFogNear) / max(0.001, uFogFar - uFogNear), 0.0, 1.0);
  float fog = ff * ff * uFogAmt;
  // ── AND THE AIR NEAR THE GROUND ─────────────────────────────────────────────
  //
  // The band above is a function of DISTANCE alone, so a tower recedes as one piece. This is the
  // axis it cannot express: the fragments low down have more air in front of them than the ones at
  // the parapet, so a block in mist stands out of it rather than fading evenly.
  //
  // ⚠ COMBINED AS TRANSMITTANCE, NEVER ADDED. Two fogs are two things the light has to get through,
  // so what multiplies is what gets THROUGH — added, a thick band plus a thick layer sums past 1
  // and the far field turns into a flat plate of fog colour.
  float hf = heightFog(uEye.z, vWorld.z, vDepth, uFogH, uFogHScale);
  fog = 1.0 - (1.0 - fog) * (1.0 - hf);
  // ⚠ AND THE FAR EDGE DISSOLVES RATHER THAN ENDING. The 2-D pass fades a building out over the
  // last few tiles of its draw distance, so distant blocks ghost up out of the horizon instead of
  // popping in — and this buffer is composited onto that same frame, so a mass that stayed opaque
  // to its last tile would paint a hard edge over the haze the rest of the picture dissolves into.
  // Premultiplied, because the canvas is.
  // ⚠ EACH TILE DISSOLVES AT ITS OWN MOMENT, which is what the 2-D pass does and what stops a row
  // of buildings giving up its opacity in unison — a wall of haze moving toward you rather than
  // distance. The number is the tile's own, handed over rather than recomputed.
  float a = (1.0 - smoothstep(uHazeNear - vJit, uHazeFar - vJit, vDepth)) * clamp(vAlpha, 0.0, 1.0) * uWorldBlend;
  // ── AND THE LIGHT IN THAT AIR ───────────────────────────────────────────────
  //
  // ⚠ A UNIFORM BRANCH, so in clear weather this loop is not a code path. uScatter is the tune
  // times how much the sky is hazing above a floor, and clear and cloudy are both under it — the
  // atans below are real work and a city has no business paying for them on a bright afternoon.
  //
  // ⚠ AND IT READS uLightRaw, NOT uLightC. The wall wash folds its own (currently zero) gain into
  // the colour, so a term multiplying uLightC multiplies by black — the bug that made the wet
  // specular measure nothing, two phases running. What scatters in the air is the light the lamp
  // actually puts out.
  vec3 scat = vec3(0.0);
  if (uScatter > 0.001) {
    for (int i = 0; i < GLASS_MAX_LIGHTS; i++) {
      if (i >= uNLight) break;
    // ⚠ uScatter IS PASSED AS THE DENSITY, AND THE WEATHER IS NOT COUNTED TWICE. The obvious
    // wiring hands the integral the fog's own uFogH and then scales the result by the weather gate
    // as well — which is physically defensible and measures as a QUADRATIC response, because both
    // terms track the same haze. A rainy night came back at 0.14% of the frame against a foggy
    // one's 11.05%, so the weather this whole layer exists for got almost none of it. The gate
    // carries the weather once; the height profile inside still shapes it.
      scat += uLightRaw[i] * lightShaft(uEye, vWorld, uLightP[i], uLightR[i], uScatter, uFogHScale);
    }
  }
  // ⚠ ADDED AFTER THE FOG AND BEFORE THE PREMULTIPLY. It is light arriving from the side rather
  // than part of the surface, so it is not something the fog should be mixing away — but it does
  // belong to this fragment's own coverage, or a shaft would draw at full strength across the
  // dissolving far edge of the city.
  // Fog is a mix toward a colour as well: display values at level 2, then decoded.
  // Sun shafts: the haze in a cloud's shadow is darker (gl/cloudshadow.js). Skipped where there's no haze.
  vec3 fogCol = uFog;
  if (uShaftOn > 0.0 && fog > 0.01) fogCol *= 1.0 - airShadow(uEye, vWorld);
  vec3 fogged = uLinIn > 0.5 ? glassLin(mix(glassSrgb(base), glassSrgb(fogCol), fog)) : mix(base, fogCol, fog);
  outColor = vec4((fogged + scat) * a, a);
}`, 'outColor');

// One number stamps both the loop limit and the array sizes, so they can't drift apart.
const withLights = (src) => src.split("GLASS_MAX_LIGHTS").join(String(MAX_LIGHTS))
  .split("GLASS_MAX_MAT").join(String(MAX_MATERIALS));


// ⚠ MSAA (`opts.msaa`) is a creation attribute: changing it means a new view, as a resize does in
// `sceneGL`, so it's never a per-frame dial.
// Lights, wires and decals are drawn in the map window's frame (the layer adds ox, oy as it writes),
// so a record kept on the GPU doesn't depend on where the camera sits in its tile.
//
// Per-pass GPU time: see docs/reference/glass-notes.md#per-pass-gpu-time-__glpassms. The collector
// is gl/core/timer.js, shared with ROOM, the ballpark and the rink; these names stay for the benches.
export { passTimer as glPassTimer, passTimes as glPassTimes };
// Splits a sink's retained groups (`list.groups`) out of its records. A group whose records aren't
// where it says (a sink truncated after a throw) is dropped and its records go as usual.
function splitGroups(list, ox, oy) {
  const G = list && list.groups;
  if (!G || !G.length) return { rest: list, groups: null };
  const rest = [], groups = [];
  if (list.deep) rest.deep = list.deep;
  if (list.now != null) rest.now = list.now;
  if (list.atlas != null) rest.atlas = list.atlas;   // the decals' RENDER_TUNE.glDecalAtlas
  let gi = 0;
  for (let i = 0; i < list.length; i++) {
    while (gi < G.length && G[gi].at < i) gi++;
    if (gi < G.length && G[gi].at === i) {
      const g = G[gi++], recs = g.recs, n = recs.length;
      if (n && i + n <= list.length && list[i] === recs[0] && list[i + n - 1] === recs[n - 1]) {
        // `w` is the map window the group was sent in (armReplay): the layers re-send a group when it moves.
        groups.push({ recs, ox: g.ox == null ? ox : g.ox, oy: g.oy == null ? oy : g.oy, w: g.w });
        i += n - 1; continue;
      }
    }
    rest.push(list[i]);
  }
  return { rest, groups };
}
function windowFrame(cam) {
  const ox = (cam && cam.ox) || 0, oy = (cam && cam.oy) || 0;
  return { ox, oy, cam: ox || oy ? { ...cam, fx: (cam.fx || 0) + ox, fy: (cam.fy || 0) + oy } : cam };
}
// `opts.shared` (gl-core.md phase 6 step 2): the canvas's context is shared with other scenes (world.js), so what this
// view makes is recorded (core/track.js) and `dispose()` frees exactly that; the context is never lost from here.
export function createGLView(canvas, opts = {}) {
  const raw = canvas.getContext('webgl2', { antialias: opts.msaa !== 0, alpha: true, depth: true });
  if (!raw) return null;
  const tracked = opts.shared ? trackGl(raw) : null;
  const gl = tracked ? tracked.gl : raw;
  // a view on a packing GL is the build's half of the world pass (viewHand); scripts/perf/hand-check.mjs records the walk's mass calls
  const PACKV = gl.__packer === true, CAPV = handCaptureId('view', gl);
  // ⚠ EVERY LAYER WITH A STREAM THAT `viewHand` LEAVES OUT IS MADE THROUGH THIS. On the build's thread its writes would be
  // recorded for a drawing half that never takes them, and pile up till the tab dies (gl/stream-tape.js __packQuiet).
  const unhanded = (make) => { if (PACKV) gl.__packQuiet(true); try { return make(); } finally { if (PACKV) gl.__packQuiet(false); } };
  // On a packing view, the setters a build calls with whole pages (the atlas's) are logged for the hand and called
  // again by the drawing view's take, with the same arguments: a page is an image, which goes beside the hand.
  let VLOG = PACKV ? [] : null;
  // ── THE SIZE THE SCENE DRAWS AT (RENDER_TUNE.glTaau, glass-120.md "Temporal upscaling") ──
  // RS is { w, h } while the scene draws smaller than the canvas, from the float target's bind to the TAA split, and
  // null otherwise. VW/VH are the size every pass of this view draws at; the canvas's own is the output's.
  // ⚠ THE CONTEXT REPORTS IT TOO. Dozens of layers size their outlines, pixel lines and their own viewports off
  // gl.drawingBufferWidth/Height, so while RS is set this context's own getters answer RS, shadowing the prototype's.
  // Nothing outside this view reads this context, and the GL implementation doesn't read the JS property.
  let RS = null;
  // the size the world pass drew at this frame (null at the canvas's): the cloud passes bind the target again after it,
  // to test against the city's depth, and take the same size (they're soft; they scale up plainly in the composite)
  let RSframe = null;
  const VW = () => (RS ? RS.w : canvas.width), VH = () => (RS ? RS.h : canvas.height);
  if (!PACKV && typeof WebGL2RenderingContext !== 'undefined') {
    try {
      const P = WebGL2RenderingContext.prototype, dw = Object.getOwnPropertyDescriptor(P, 'drawingBufferWidth'), dh = Object.getOwnPropertyDescriptor(P, 'drawingBufferHeight');
      if (dw && dw.get && dh && dh.get) {
        Object.defineProperty(gl, 'drawingBufferWidth', { configurable: true, get() { return RS ? RS.w : dw.get.call(raw); } });
        Object.defineProperty(gl, 'drawingBufferHeight', { configurable: true, get() { return RS ? RS.h : dh.get.call(raw); } });
      }
    } catch { /* a context that won't take it: the layers read the canvas's size, and the view never draws smaller */ }
  }
  // ⚠ A lost context is silent, and without preventDefault it's permanent. The pass checks `lost()`
  // each frame; see docs/reference/glass-notes.md#a-pass-that-didnt-draw.
  // ⚠ STICKY. After preventDefault the browser RESTORES the context, isContextLost() reads false
  // again, and every buffer and program this view made belongs to the dead one ("object does not
  // belong to this context"): a green field with nothing on it. Once lost, the view stays lost, so
  // world.js disposes the scene and builds a fresh one.
  let wasLost = false;
  // What the view was doing when the GPU went: the last passes it ran, how long its frames took,
  // and whether the prewarmed shaders had finished compiling. Logged once per loss and kept on
  // `window.__glLosses`, because a reset gives no reason of its own.
  const born = performance.now(), trail = [];
  const probe = { frames: 0, lastFrameAt: 0, worstGap: 0, warmDoneAt: null };
  // one listener per canvas, shared with any other view on this context (core/lost.js)
  const loss = watchLoss(canvas, { name: 'glass', gl, onLost: () => { wasLost = true; }, describe: () => {
    const now = performance.now();
    return { msSinceCreate: Math.round(now - born), frames: probe.frames,
      msSinceLastFrame: probe.lastFrameAt ? Math.round(now - probe.lastFrameAt) : null, worstFrameGap: Math.round(probe.worstGap),
      shadersWarmAt: probe.warmDoneAt == null ? 'still compiling' : Math.round(probe.warmDoneAt - born),
      lastPasses: trail.map(([n, t, ms]) => `${n}@${Math.round(t - born)}+${ms.toFixed(1)}ms`) };
  } });
  const timed = timerFor(gl);   // the passes inside `draw` (shadow, ssao, ...), timed apart from it
  // the anisotropy limit, asked while nothing is queued (core/texture-array.js anisoTop): later it waits behind a frame
  anisoTop(gl);
  // Every declared layer program starts compiling now, side by side, before anything asks for one; the city's own in
  // the form this view draws it (atlasArray), or the other was compiled for nothing and the real one cold, waited on.
  prewarmPrograms(gl);
  if (!(opts.atlasArray > 0)) prewarmPrograms(gl, 'glass-flat');

  // RENDER_TUNE.glAtlasArray: fixed for the view's life (world.js makes a new view when it changes),
  // since the pages' sampler types are in the program's source.
  const ARR = opts.atlasArray > 0;
  const prog = ARR ? layerProgram(gl, atlasArrayVert(withLights(VERT)), atlasArrayFrag(withLights(FRAG)), 'context-arr')
    : layerProgram(gl, withLights(VERT), withLights(FRAG), 'context');

  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'),
    normal: gl.getAttribLocation(prog, 'aNormal'),
    color: gl.getAttribLocation(prog, 'aColor'),
    uv: gl.getAttribLocation(prog, 'aUV'),
    ramp: gl.getAttribLocation(prog, 'aRamp'),
    jit: gl.getAttribLocation(prog, 'aJit'),
    alpha: gl.getAttribLocation(prog, 'aAlpha'),
    flat: gl.getAttribLocation(prog, 'aFlat'),
    bao: gl.getAttribLocation(prog, 'aBakedAo'),
    mat: gl.getAttribLocation(prog, 'aMat'),
    edge: gl.getAttribLocation(prog, 'aEdge'),
    colorN: gl.getAttribLocation(prog, 'aColorN'),
    viewProj: gl.getUniformLocation(prog, 'uViewProj'),
    massShift: gl.getUniformLocation(prog, 'uMassShift'),
    cutA: gl.getUniformLocation(prog, 'uCutA'),
    cutB: gl.getUniformLocation(prog, 'uCutB'),
    cutTile: gl.getUniformLocation(prog, 'uCutTile'),
    doorA: gl.getUniformLocation(prog, 'uDoorA'),
    doorB: gl.getUniformLocation(prog, 'uDoorB'),
    doorC: gl.getUniformLocation(prog, 'uDoorC'),
    well: gl.getUniformLocation(prog, 'uWell'), wellZ: gl.getUniformLocation(prog, 'uWellZ'),
    nb: gl.getUniformLocation(prog, 'uNB'),
    atlasN: gl.getUniformLocation(prog, 'uAtlasN'),
    atlasNOn: gl.getUniformLocation(prog, 'uAtlasNOn'),
    nbTex: gl.getUniformLocation(prog, 'uNBTex'),
    nbMat: gl.getUniformLocation(prog, 'uNBMat'),
    keyDir: gl.getUniformLocation(prog, 'uKeyDir'),
    key: gl.getUniformLocation(prog, 'uKey'),
    shadow: gl.getUniformLocation(prog, 'uShadow'),
    fog: gl.getUniformLocation(prog, 'uFog'),
    fogNear: gl.getUniformLocation(prog, 'uFogNear'),
    fogFar: gl.getUniformLocation(prog, 'uFogFar'),
    fogAmt: gl.getUniformLocation(prog, 'uFogAmt'),
    worldBlend: gl.getUniformLocation(prog, 'uWorldBlend'),
    hazeNear: gl.getUniformLocation(prog, 'uHazeNear'),
    hazeFar: gl.getUniformLocation(prog, 'uHazeFar'),
    fadePass: gl.getUniformLocation(prog, 'uFadePass'),
    vlight: gl.getUniformLocation(prog, 'uVLight'),
    nightDim: gl.getUniformLocation(prog, 'uNightDim'),
    atlas: gl.getUniformLocation(prog, 'uAtlas'),
    textured: gl.getUniformLocation(prog, 'uTextured'),
    sky: gl.getUniformLocation(prog, 'uSky'),
    str: gl.getUniformLocation(prog, 'uStr'),
    // ⚠ Arrays are asked for without a subscript, so the name is one a shader declares (gl:glsl checks).
    nLight: gl.getUniformLocation(prog, 'uNLight'),
    lightP: gl.getUniformLocation(prog, 'uLightP'),
    lightC: gl.getUniformLocation(prog, 'uLightC'),
    lightRaw: gl.getUniformLocation(prog, 'uLightRaw'),
    lightR: gl.getUniformLocation(prog, 'uLightR'),
    lightLR: gl.getUniformLocation(prog, 'uLightLR'),
    lampLift: gl.getUniformLocation(prog, 'uLampLift'),
    signLift: gl.getUniformLocation(prog, 'uSignLift'),
    shine: gl.getUniformLocation(prog, 'uShine'),
    lightWrap: gl.getUniformLocation(prog, 'uLightWrap'),
    lightFocus: gl.getUniformLocation(prog, 'uLightFocus'),
    ao: gl.getUniformLocation(prog, 'uAo'),
    aoFall: gl.getUniformLocation(prog, 'uAoFall'),
    bakedAo: gl.getUniformLocation(prog, 'uBakedAo'),
    shadowMap: gl.getUniformLocation(prog, 'uShadowMap'),
    lightVP: gl.getUniformLocation(prog, 'uLightVP'),
    shadowMapN: gl.getUniformLocation(prog, 'uShadowMapN'),
    lightVPN: gl.getUniformLocation(prog, 'uLightVPN'),
    shadowNearOn: gl.getUniformLocation(prog, 'uShadowNearOn'),
    shadowTexelN: gl.getUniformLocation(prog, 'uShadowTexelN'),
    shadowBiasN: gl.getUniformLocation(prog, 'uShadowBiasN'),
    shadowStr: gl.getUniformLocation(prog, 'uShadowStr'),
    shadowTexel: gl.getUniformLocation(prog, 'uShadowTexel'),
    shadowBias: gl.getUniformLocation(prog, 'uShadowBias'),
    sunDir: gl.getUniformLocation(prog, 'uSunDir'),
    eye: gl.getUniformLocation(prog, 'uEye'),
    matStr: gl.getUniformLocation(prog, 'uMatStr'),
    snow: gl.getUniformLocation(prog, 'uSnow'),
    wet: gl.getUniformLocation(prog, 'uWet'),
    fogH: gl.getUniformLocation(prog, 'uFogH'),
    fogHScale: gl.getUniformLocation(prog, 'uFogHScale'),
    scatter: gl.getUniformLocation(prog, 'uScatter'),
    bumpStr: gl.getUniformLocation(prog, 'uBumpStr'),
    metalRefl: gl.getUniformLocation(prog, 'uMetalRefl'),
    bevel: gl.getUniformLocation(prog, 'uBevel'),
    bevelTilt: gl.getUniformLocation(prog, 'uBevelTilt'),
    ssao: gl.getUniformLocation(prog, 'uSsao'),
    ssaoStr: gl.getUniformLocation(prog, 'uSsaoStr'),
    viewport: gl.getUniformLocation(prog, 'uViewport'),
    toon: gl.getUniformLocation(prog, 'uToon'),
    toonBands: gl.getUniformLocation(prog, 'uToonBands'),
    ink: gl.getUniformLocation(prog, 'uInk'),
    inkStr: gl.getUniformLocation(prog, 'uInkStr'),
    inkFade: gl.getUniformLocation(prog, 'uInkFade'),
    inkCol: gl.getUniformLocation(prog, 'uInkCol'),
    // No subscript, as for the light arrays above.
    matTab: gl.getUniformLocation(prog, 'uMat'),
    matX: gl.getUniformLocation(prog, 'uMatX'),
    detOn: gl.getUniformLocation(prog, 'uDetOn'),
    detStr: gl.getUniformLocation(prog, 'uDetStr'),
    detFade: gl.getUniformLocation(prog, 'uDetFade'),
    detO: gl.getUniformLocation(prog, 'uDetO'),
    grime: gl.getUniformLocation(prog, 'uGrime'),
    detHex: gl.getUniformLocation(prog, 'uDetHex'),
    det: gl.getUniformLocation(prog, 'uDet'),
    specStr: gl.getUniformLocation(prog, 'uSpecStr'),
    envUp: gl.getUniformLocation(prog, 'uEnvUp'),
    envDn: gl.getUniformLocation(prog, 'uEnvDn'),
    envStrip: gl.getUniformLocation(prog, 'uEnvStrip'),
    envCity: gl.getUniformLocation(prog, 'uEnvCity'),
    envDim: gl.getUniformLocation(prog, 'uEnvDim'),
    atlasTexel: gl.getUniformLocation(prog, 'uAtlasTexel'),
    matPage: gl.getUniformLocation(prog, 'uMatPage'),
    matPageOn: gl.getUniformLocation(prog, 'uMatPageOn'),
    glassMat: gl.getUniformLocation(prog, 'uGlassMat'),
    curtain: gl.getUniformLocation(prog, 'uCurtain'), pane: gl.getUniformLocation(prog, 'uPane'), trim: gl.getUniformLocation(prog, 'uTrim'),
    curtO: gl.getUniformLocation(prog, 'uCurtO'),
    curtLit: gl.getUniformLocation(prog, 'uCurtLit'),
    curtNB: gl.getUniformLocation(prog, 'uCurtNB'),
    curtNight: gl.getUniformLocation(prog, 'uCurtNight'),
    frameMat: gl.getUniformLocation(prog, 'uFrameMat'),
    linIn: gl.getUniformLocation(prog, 'uLinIn'),
    envCube: gl.getUniformLocation(prog, 'uEnvCube'),
    envCubeOn: gl.getUniformLocation(prog, 'uEnvCubeOn'),
    sh: gl.getUniformLocation(prog, 'uSH'), skySH: gl.getUniformLocation(prog, 'uSkySH'),
    envMaxLod: gl.getUniformLocation(prog, 'uEnvMaxLod'), envPre: gl.getUniformLocation(prog, 'uEnvPre'),
    ggx: gl.getUniformLocation(prog, 'uGGX'),
    surfPage: gl.getUniformLocation(prog, 'uSurfPage'),
    surfPageOn: gl.getUniformLocation(prog, 'uSurfPageOn'),
    heightGain: gl.getUniformLocation(prog, 'uHeightGain'),
    surfBevel: gl.getUniformLocation(prog, 'uSurfBevel'),
  };
  // The light grid for the wall (RENDER_TUNE.glCluster; gl/lightgrid.js in mass mode).
  for (const n of LIGHTGRID_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  for (const n of PROP_SHADOW_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  loc.propWall = gl.getUniformLocation(prog, 'uPropWall');
  for (const n of CLOUD_SHADOW_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  const lgTex = createLightGridTextures(gl);
  const lgGrid = makeGroundGrid();
  let massGrid = null, wallGridNow = null;
  // Built once a frame by world.js after pickLights, so the mirror and main pass read the same grid.
  // The wall, people, solids and cloth bind it through `bindWallGrid` on units 8 to 10. null clears.
  function setLightGrid(list) {
    wallGridNow = null;
    if (lgTex && list && list.length) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < list.length; i++) {
        const p = list[i].p;
        if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
      }
      const wg = buildGroundGrid(lgGrid, list, [x0 - 4, y0 - 4, x1 + 4, y1 + 4], { x: 0, y: 0, h: 0 }, { mass: true });
      if (wg.n) { lgTex.upload(wg); wallGridNow = wg; }
    }
    massGrid = wallGridNow ? { lights: wallGridNow.n, binned: wallGridNow.binned, cells: wallGridNow.nx * wallGridNow.ny, size: wallGridNow.size, entries: wallGridNow.entries, maxCell: wallGridNow.maxCell, cut: wallGridNow.cut } : null;
  }
  function bindWallGrid(L, unit) {
    if (lgTex) lgTex.bind(L, unit, wallGridNow); else bindNoLightGrid(gl, L, unit);
  }

  // Scratch, filled per frame and never reallocated.
  const lightP = new Float32Array(MAX_LIGHTS * 3), lightC = new Float32Array(MAX_LIGHTS * 3);
const lightRaw = new Float32Array(MAX_LIGHTS * 3);
  const lightR = new Float32Array(MAX_LIGHTS);
  const lightLR = new Float32Array(MAX_LIGHTS);
  // The material table, re-flattened only when the caller hands over a different one.
  // matX is the rest of each row (uMatX): sheen, spec, detail layer + 1, detail repeats a tile.
  const matTab = new Float32Array(MAX_MATERIALS * 4), matX = new Float32Array(MAX_MATERIALS * 4);
  const detail = detailTextures(gl);
  let matSrc = null;
  // ⚠ An unfilled row must stay harmless: gloss 0 is pow(x, 0.0) = 1.0, a full mirror.
  for (let i = 0; i < MAX_MATERIALS; i++) matTab[i * 4] = 1;

  const vao = gl.createVertexArray();
  let buf = gl.createBuffer(), massBytes = 0;   // (massGrow swaps the buffer; massBytes is what it holds, on the drawing side)
  let count = 0;
  // ⚠ With the pages as arrays, a 2-D sampler left at its default unit 0 sits on the atlas's unit with
  // another type, and the draw fails. The ones draw() sets only sometimes are given their units here.
  if (ARR) {
    gl.useProgram(prog);
    gl.uniform1i(loc.envStrip, 3); gl.uniform1i(loc.shadowMap, 1); gl.uniform1i(loc.ssao, 2);
    gl.useProgram(null);
  }
  let atlasTex = null, hasAtlas = false;
  // The page's texel size, for the relief taps. ⚠ The page repacks when its surfaces change, so
  // never cache this anywhere else.
  let atlasW = 0, atlasH = 0;
  // The mesh's box, taken from the buffer itself so the shadow projection contains every caster.
  let bounds = null;
  // Each upload group's vertex range and box (in the buffer's frame) with its haze jitter, so the
  // fade pass can draw only the tiles that reach the band. See fadeRuns.
  let ranges = [];
  let meshBuild = 0;   // bumped by every uploadGroups, so a kept shadow map knows its mesh changed
  // ⚠ One fixed-size shadow map per view, never rebuilt; the projection tightens, not the texture.
  let shadow = null, shadowTried = false;
  let ssao = null, ssaoTried = false;
  // the matrix and eye the SSAO prepass drew its depth with this frame, for the fog in the air (drawFog); null without one
  let fogFrame = null;
  let hdr = null, hdrTried = false;
  // Whether the last `beginTarget` bound the float buffer. ⚠ `opts.hdr` is only the ask; a driver
  // can refuse the format. See `hdrLive`.
  let targetLive = false;
  let warnedShadowShape = false;   // once per view — see the ⚠ on `opts.shadow` in draw()

  // One texture for the whole city (gl/atlas.js), so the skyline is one draw call.
  function setAtlas(canvas) {
    if (VLOG) VLOG.push(['setAtlas', [canvas]]);
    if (!canvas) { hasAtlas = false; atlasW = atlasH = 0; return; }
    atlasW = canvas.width; atlasH = canvas.height;
    if (!atlasTex) atlasTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    // ⚠ No mipmaps (they blend across atlas tiles) and clamp to edge.
    // ⚠ Magnify with NEAREST, as the 2-D renderer does; LINEAR washes near facades to soft grey.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    hasAtlas = true;
  }

  // The material page: the atlas's twin, same rects. ⚠ NEAREST, or a pane edge blurs into the wall.
  let matPageTex = null, hasMatPage = false;
  function setMatPage(canvas) {
    if (VLOG) VLOG.push(['setMatPage', [canvas]]);
    if (!canvas) { hasMatPage = false; return; }
    if (!matPageTex) matPageTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, matPageTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    hasMatPage = true;
  }
  // The night page (RENDER_TUNE.glDuskGPU): the night bakes at the atlas's rects, sampled exactly as
  // the atlas is (LINEAR down, NEAREST up), so the shader's blend is the canvas's blend.
  let nightTex = null, hasNightPage = false;
  function setNightPage(canvas) {
    if (VLOG) VLOG.push(['setNightPage', [canvas]]);
    if (!canvas) { hasNightPage = false; return; }
    if (!nightTex) nightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, nightTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    hasNightPage = true;
  }
  // The table row a pane takes, found by name when the table arrives. 0 until then, never -1.
  let glassRow = 0;
  // …and the row a curtain wall's frame takes (anodised metal), found the same way.
  let frameRow = 0;
  // The sky as a cube for reflections (RENDER_TUNE.glEnvCube; gl/envcube.js), built on first use.
  let envCube = null;
  // The cube the frame's main pass reflected, kept for the vehicles' coats (drawSolids); null with glEnvCube off.
  let skyCube = null;
  // The street round your own vehicle (RENDER_TUNE.glCarProbe; gl/car-probe.js), made the first time it's drawn.
  let carProbe = null, probeOn = false;
  // The surface page: height and roughness (RENDER_TUNE.glSurfPage), uploaded like the material page.
  // ⚠ LINEAR, unlike the other two pages: NEAREST turns every joint into a one-texel cliff.
  let surfPageTex = null, hasSurfPage = false;
  function setSurfPage(canvas) {
    if (VLOG) VLOG.push(['setSurfPage', [canvas]]);
    if (!canvas) { hasSurfPage = false; return; }
    if (!surfPageTex) surfPageTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, surfPageTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    hasSurfPage = true;
  }

  // The pages as texture arrays (RENDER_TUNE.glAtlasArray): `st` is gl/atlas-array.js's layers, and
  // layers from `from` on are new. Each is copied on the GPU out of `atlas`'s page, which world.js has
  // just uploaded through setAtlas and the other setters, so no canvas is read twice. One array per
  // page that exists, on the page's own unit.
  // ⚠ An array can't grow (texStorage3D), so it's made with headroom, and when it's full a new one is
  // made and the old one's layers copied over on the GPU (copyLayers).
  // ⚠ AN APPEND'S `atlas` HOLDS ONLY THE NEW SURFACES (world.js), so it's never asked for a layer before `from`, and a
  // page it hasn't got means the new layers say nothing on that page, not that the page is off. Returns false when the device can't hold the layers, and the
  // city goes to flat colours as it does when the atlas doesn't fit.
  let arrs = null;
  const arrStats = { builds: 0, refills: 0, ms: 0, bytes: 0, layers: 0, cap: 0, size: [0, 0] };
  // `to` (glBakeBudget's spread, world.js): fill layers from..to only, with their own mips (mipLayers). The arrays
  // are made on the first call and kept by the next, as an append is.
  function setAtlasLayers(st, from = 0, atlas = null, to = Infinity) {
    // (what the drawing half reads of them: a tile's own canvases aren't, and each one sent was a bitmap made for nothing,
    // about 1,200 for a new page of walls)
    if (VLOG) VLOG.push(['setAtlasLayers', [st && { w: st.w, h: st.h, sizes: st.sizes, tiles: st.tiles.map((t) => ({ key: t.key })) }, from,
      atlas && { size: atlas.size, rect: atlas.rect, canvas: !!atlas.canvas, nightCanvas: !!atlas.nightCanvas, matCanvas: !!atlas.matCanvas, surfCanvas: !!atlas.surfCanvas }, to]]);
    if (!ARR) return false;
    if (!st || !atlas) { hasAtlas = hasMatPage = hasNightPage = hasSurfPage = false; atlasW = atlasH = 0; return !st; }
    const t0 = performance.now();
    const n = st.tiles.length, top = maxLayers(gl);
    if (n > top) return false;
    const [W, H] = atlas.size;
    const rects = st.tiles.map((t) => { const r = atlas.rect.get(t.key); return r ? [r[0] * W, r[1] * H, r[2] * W, r[3] * H] : null; });
    const pages = {
      day: { tex: atlasTex, on: !!atlas.canvas },
      night: { tex: nightTex, on: !!atlas.nightCanvas },
      mat: { tex: matPageTex, on: !!atlas.matCanvas, mips: false },
      // The surface page magnifies LINEAR, as its 2-D page did: NEAREST makes every joint a cliff.
      surf: { tex: surfPageTex, on: !!atlas.surfCanvas, mag: gl.LINEAR },
    };
    if (!arrs) arrs = {};
    let bytes = 0;
    for (const k in pages) {
      const pg = pages[k];
      let a = arrs[k];
      const has = pg.on && !!pg.tex;
      if (!has && !(a && from > 0)) { if (a) { gl.deleteTexture(a.tex); arrs[k] = null; } continue; }
      let first = from, whole = to === Infinity;
      if (!a || a.w !== st.w || a.h !== st.h || n > a.cap) {
        const was = a;
        if (was) arrStats.refills++;
        // A quarter again plus 32 for what the window meets next, within the device.
        a = arrs[k] = layerArray(gl, { w: st.w, h: st.h, layers: Math.min(top, Math.ceil(n * 1.25) + 32), mips: pg.mips !== false, mag: pg.mag });
        const keep = a && was && from > 0 && was.w === st.w && was.h === st.h;
        if (keep) { copyLayers(gl, was, a, from); whole = true; }
        if (was) gl.deleteTexture(was.tex);
        if (!a || (from > 0 && !keep)) return false;   // nothing to copy the earlier layers from: the caller builds it all again
      }
      blitLayers(gl, a, has ? pg.tex : null, W, H, has ? rects : rects.map(() => null), first, Math.min(n, to));
      // a chunk makes its own layers' mips; a whole fill makes every layer's at once
      if (whole) finishLayers(gl, a); else mipLayers(gl, a, first, Math.min(n, to));
      bytes += a.bytes;
    }
    // The last layer is filled, so the 2-D pages have done their job: nothing draws from them with the arrays on
    // (bindPage), and they were 16 MB each for a street of sharp walls (RENDER_TUNE.wallSharp). ⚠ Every caller uploads
    // the pages again before it adds a layer (world.js), and the setters make a texture where there's none.
    if (n <= to) {
      for (const k in pages) if (pages[k].tex) gl.deleteTexture(pages[k].tex);
      atlasTex = nightTex = matPageTex = surfPageTex = null;
    }
    hasAtlas = !!arrs.day; hasNightPage = !!arrs.night; hasMatPage = !!arrs.mat; hasSurfPage = !!arrs.surf;
    atlasW = st.w; atlasH = st.h;
    arrStats.builds++; arrStats.ms = performance.now() - t0; arrStats.bytes = bytes;
    arrStats.layers = n; arrStats.cap = arrs.day ? arrs.day.cap : 0; arrStats.size = [st.w, st.h]; arrStats.sizes = st.sizes;
    return true;
  }
  // The page on `unit` for this draw: the array when the view has them, else the 2-D page.
  // ⚠ Both targets are set every draw, one to nothing, for unit 4's reason (see draw).
  function bindPage(unit, on, tex2d, arrKey) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    if (ARR) { gl.bindTexture(gl.TEXTURE_2D_ARRAY, on && arrs && arrs[arrKey] ? arrs[arrKey].tex : null); gl.bindTexture(gl.TEXTURE_2D, null); }
    else gl.bindTexture(gl.TEXTURE_2D, on ? tex2d : null);
  }

  // ⚠ Faces are fanned (every face is convex; a drum cap is an N-gon). Group offsets are added on the
  // way in, straight into a typed array.
  // `nb` is the dusk blend: a face carries day and night colours (identical geometry, asserted in
  // gl:mesh). With `NB` null (RENDER_TUNE.glDuskGPU) both go in and the vertex shader blends them by
  // uNB, so dusk needs no rebuild. With a number they're blended here, which is free only because
  // 'texEpoch' quantises dusk into 64 steps: every step rebuilds the whole buffer.
  // One group's vertices into `data` from float `o`, its box left in GB; returns the next offset.
  // Shared by uploadGroups and uploadKept.
  const GB = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 };
  // RENDER_TUNE.glPackVert: the layout is chosen per view, and changing it drops the kept buffer.
  let packed = false;
  function setVertPack(on) {
    if (CAPV) handCapture(CAPV, 'setVertPack', arguments);
    on = !!on;
    if (on === packed) return false;
    packed = on; STRIDE = on ? STRIDE_PACKED : STRIDE_FULL; kept = null;
    return true;
  }
  const VIEWS = new WeakMap();
  function packViews(data) {
    let v = VIEWS.get(data);
    if (!v) { v = { i16: new Int16Array(data.buffer), u16: new Uint16Array(data.buffer), u8: new Uint8Array(data.buffer) }; VIEWS.set(data, v); }
    return v;
  }
  const sn16 = (x) => Math.round((x < -1 ? -1 : x > 1 ? 1 : x) * 32767);
  const un8 = (x) => Math.round((x < 0 ? 0 : x > 1 ? 1 : x) * 255);
  function packGroup(data, o, grp, rectOf, NB) {
    const PV = packed ? packViews(data) : null;
    const ox = grp.ox || 0, oy = grp.oy || 0;
    let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity, gz0 = Infinity, gz1 = -Infinity;
    // A group's own blend (a building whose power has failed stays day-coloured). Faces are shared
    // per model, so the blend is the only per-tile handle. ⚠ null isn't 0: `grp.nb || NB` breaks it.
    const own = grp.nb == null ? null : (grp.nb > 0 ? (grp.nb < 1 ? grp.nb : 1) : 0);
    const gpu = NB == null;
    const GNB = own == null ? NB : own;
    // The blend the shader is told to use: the group's own, or -1 for the city's (aColorN.w).
    const wN = gpu ? (own == null ? -1 : own) : 0;
    for (const f of grp.faces) {
      // A face with no `rgbN` keeps one colour (a textured wall's night lives in the atlas).
      const cD = f.rgb || [128, 128, 128], cN = f.rgbN;
      const r = cN && !gpu ? cD[0] + (cN[0] - cD[0]) * GNB : cD[0];
      const g = cN && !gpu ? cD[1] + (cN[1] - cD[1]) * GNB : cD[1];
      const b = cN && !gpu ? cD[2] + (cN[2] - cD[2]) * GNB : cD[2];
      const nr = gpu && cN ? cN[0] / 255 : r / 255, ng = gpu && cN ? cN[1] / 255 : g / 255, nbl = gpu && cN ? cN[2] / 255 : b / 255;
      // ⚠ Degenerate faces carry a [0, 0, 0] normal (truthy), and normalize() of it is NaN, which
      // paints the surface black. Catch zero length, not just a missing normal.
      const nn = f.n;
      const n0 = (nn && (nn[0] || nn[1] || nn[2])) ? nn : [0, 0, 1], vn = f.vn || null;   // vn: a sculpted face's own normal a vertex (glass/sculpture.js)
      // The face's UV mapped into its atlas rect (untextured: one texel). ⚠ The rect is per tile, so
      // the group goes with it: a blacked-out block and a lit one share face objects.
      const uv = f.uv || null, rc = (rectOf ? rectOf(f, grp) : f.rect) || [0, 0, 0, 0];
      const glass = f.flat >= 3;
      // Trim has no texture either, so its UV carries its gain (glass/trim.js), with a v no texture has.
      const trim = f.trim > 0, own = glass || trim;
      const u0 = glass ? paneSeed(f, grp) : trim ? f.trim : rc[0], v0 = trim ? -1 : glass ? 0 : rc[1], du = own ? 0 : rc[2] - rc[0], dv = own ? 0 : rc[3] - rc[1];
      const cr = r / 255, cg = g / 255, cb = b / 255;
      const fa = f.alpha == null ? 1 : f.alpha;
      // ⚠ `flat` is a lighting answer, not a kind (a barrel roof is mass that shades itself).
      // `flat: 2` is its own colour lit as a wall (litOwn); checked first, since `!!2` is true.
      // 3 and up are glass (gl/core/glsl/pane.js), which has no texture, so its UV carries its seed.
      const flat = f.flat >= 2 ? f.flat : (f.flat != null ? !!f.flat : f.kind === 'flat') ? 1 : 0;
      // Resolved per model in world.js. None (a preview, the bench) is 0, the default facade.
      const mat = f.mat ? f.mat : 0;
      const jit = grp.jit || 0;
      // The ramp: the vertex's height within its own face, 0 at the top, for the 2-D renderer's
      // gradient down each wall.
      let z0 = Infinity, z1 = -Infinity;
      for (const p of f.p) { if (p[2] < z0) z0 = p[2]; if (p[2] > z1) z1 = p[2]; }
      const dz = (z1 - z0) || 1;
      for (let i = 1; i + 1 < f.p.length; i++) {
        for (let e = 0; e < 3; e++) {
          const k = e === 0 ? 0 : i + e - 1;
          const p = f.p[k], t = uv ? uv[k] : null, n = vn ? vn[k] : n0;
          const wx = p[0] + ox, wy = p[1] + oy, wz = p[2];
          if (wx < gx0) gx0 = wx; if (wx > gx1) gx1 = wx;
          if (wy < gy0) gy0 = wy; if (wy > gy1) gy1 = wy;
          if (wz < gz0) gz0 = wz; if (wz > gz1) gz1 = wz;
          if (PV) {
            const b = o * 4, h = o * 2, ed = f.edge;
            data[o] = wx; data[o + 1] = wy; data[o + 2] = wz;
            PV.i16[h + 6] = sn16(n[0]); PV.i16[h + 7] = sn16(n[1]); PV.i16[h + 8] = sn16(n[2]); PV.i16[h + 9] = 0;
            PV.u8[b + 20] = un8(cr); PV.u8[b + 21] = un8(cg); PV.u8[b + 22] = un8(cb); PV.u8[b + 23] = un8(fa);
            PV.i16[h + 12] = sn16(nr); PV.i16[h + 13] = sn16(ng); PV.i16[h + 14] = sn16(nbl); PV.i16[h + 15] = sn16(wN);
            data[o + 8] = u0 + du * (t ? t[0] : 0); data[o + 9] = v0 + dv * (t ? t[1] : 0);
            data[o + 10] = ed ? ed[k * 4] : 1e6; data[o + 11] = ed ? ed[k * 4 + 1] : 1e6;
            data[o + 12] = ed ? ed[k * 4 + 2] : 1e6; data[o + 13] = ed ? ed[k * 4 + 3] : 1e6;
            const rmp = vn ? 0.3 : (z1 - p[2]) / dz;   // a sculpture takes one value: the ramp would shade every triangle by itself
            PV.u16[h + 28] = Math.round((rmp < 0 ? 0 : rmp > 1 ? 1 : rmp) * 65535);
            PV.u8[b + 58] = un8(f.ao ? f.ao[k] : 1); PV.u8[b + 59] = 0;
            // ⚠ The atlas array's layer rides in the material, as in the float layout below; without it every packed wall
            // read layer 0 (brick drew blue-grey with glAtlasArray on, 2026-12-06).
            data[o + 15] = jit; data[o + 16] = flat; data[o + 17] = rc.length > 4 ? mat + LAYER_STEP * rc[4] : mat;
            o += STRIDE;
            continue;
          }
          data[o] = wx; data[o + 1] = wy; data[o + 2] = wz;
          data[o + 3] = n[0]; data[o + 4] = n[1]; data[o + 5] = n[2];
          data[o + 6] = cr; data[o + 7] = cg; data[o + 8] = cb;
          data[o + 9] = u0 + du * (t ? t[0] : 0); data[o + 10] = v0 + dv * (t ? t[1] : 0);
          data[o + 11] = vn ? 0.3 : (z1 - p[2]) / dz;
          data[o + 12] = fa;
          data[o + 13] = flat;
          data[o + 14] = jit;
          // ⚠ Baked occlusion: no bake is 1.0 (open sky), never 0, or unbaked faces go black.
          data[o + 15] = f.ao ? f.ao[k] : 1;
          data[o + 16] = rc.length > 4 ? mat + LAYER_STEP * rc[4] : mat;
          // ⚠ No edge field is a distance no bevel reaches; zero means "on the edge" everywhere.
          const ed = f.edge;
          data[o + 17] = ed ? ed[k * 4] : 1e6; data[o + 18] = ed ? ed[k * 4 + 1] : 1e6;
          data[o + 19] = ed ? ed[k * 4 + 2] : 1e6; data[o + 20] = ed ? ed[k * 4 + 3] : 1e6;
          data[o + 21] = nr; data[o + 22] = ng; data[o + 23] = nbl; data[o + 24] = wN;
          o += STRIDE;
        }
      }
    }
    GB.x0 = gx0; GB.x1 = gx1; GB.y0 = gy0; GB.y1 = gy1; GB.z0 = gz0; GB.z1 = gz1;
    return o;
  }
  const vertsOf = (grp) => { let n = 0; for (const f of grp.faces) n += (f.p.length - 2) * 3; return n; };
  // The buffer, its layout and the attribute pointers, from `data`.
  function massLayout(data, usage) {
    // A packing view (glass-120.md phase 5 step 5) records the write for massHand; the drawing view plays it here.
    // (the array goes as it is when nothing here keeps it: a packing view's kept mass has no copy, see uploadKept)
    if (PACKV) { const own = kept && kept.data === data ? data.slice() : data; massOps.push(['L', own === dbgData ? own : handGives(own), usage === gl.STATIC_DRAW ? 0 : 1]); return; }
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, massStatic ? gl.STATIC_DRAW : usage);
    massBytes = data.byteLength;
    massAttribs();
  }
  // A bigger buffer with what the old one held copied over on the GPU, for a packing view's grown kept mass (uploadKept's
  // 'G'): it keeps no copy of the mass to send whole. With `runs` (keptClose's) only those are copied, to where they go.
  function massGrow(bytes, usage, runs = null) {
    const nb = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, nb);
    gl.bufferData(gl.COPY_WRITE_BUFFER, bytes, massStatic ? gl.STATIC_DRAW : usage);
    if (massBytes > 0) {
      gl.bindBuffer(gl.COPY_READ_BUFFER, buf);
      const S = STRIDE * 4;
      if (runs) for (let i = 0; i < runs.length; i += 3) gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, runs[i] * S, runs[i + 1] * S, runs[i + 2] * S);
      else gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, Math.min(massBytes, bytes));
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    }
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
    gl.deleteBuffer(buf);
    buf = nb; massBytes = bytes;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    massAttribs();
  }
  // The attribute pointers on the bound buffer, into the VAO, which is left unbound.
  function massAttribs() {
    const S = STRIDE * 4;
    if (packed) {
      gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, S, 0);
      gl.enableVertexAttribArray(loc.normal); gl.vertexAttribPointer(loc.normal, 4, gl.SHORT, true, S, 12);
      gl.enableVertexAttribArray(loc.color); gl.vertexAttribPointer(loc.color, 4, gl.UNSIGNED_BYTE, true, S, 20);
      if (loc.uv >= 0) { gl.enableVertexAttribArray(loc.uv); gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, S, 32); }
      if (loc.ramp >= 0) { gl.enableVertexAttribArray(loc.ramp); gl.vertexAttribPointer(loc.ramp, 1, gl.UNSIGNED_SHORT, true, S, 56); }
      if (loc.alpha >= 0) { gl.enableVertexAttribArray(loc.alpha); gl.vertexAttribPointer(loc.alpha, 1, gl.UNSIGNED_BYTE, true, S, 23); }
      if (loc.flat >= 0) { gl.enableVertexAttribArray(loc.flat); gl.vertexAttribPointer(loc.flat, 1, gl.FLOAT, false, S, 64); }
      if (loc.jit >= 0) { gl.enableVertexAttribArray(loc.jit); gl.vertexAttribPointer(loc.jit, 1, gl.FLOAT, false, S, 60); }
      if (loc.bao >= 0) { gl.enableVertexAttribArray(loc.bao); gl.vertexAttribPointer(loc.bao, 1, gl.UNSIGNED_BYTE, true, S, 58); }
      if (loc.mat >= 0) { gl.enableVertexAttribArray(loc.mat); gl.vertexAttribPointer(loc.mat, 1, gl.FLOAT, false, S, 68); }
      if (loc.edge >= 0) { gl.enableVertexAttribArray(loc.edge); gl.vertexAttribPointer(loc.edge, 4, gl.FLOAT, false, S, 40); }
      if (loc.colorN >= 0) { gl.enableVertexAttribArray(loc.colorN); gl.vertexAttribPointer(loc.colorN, 4, gl.SHORT, true, S, 24); }
      gl.bindVertexArray(null);
      return;
    }
    gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(loc.normal); gl.vertexAttribPointer(loc.normal, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(loc.color); gl.vertexAttribPointer(loc.color, 3, gl.FLOAT, false, S, 24);
    if (loc.uv >= 0) { gl.enableVertexAttribArray(loc.uv); gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, S, 36); }
    if (loc.ramp >= 0) { gl.enableVertexAttribArray(loc.ramp); gl.vertexAttribPointer(loc.ramp, 1, gl.FLOAT, false, S, 44); }
    if (loc.alpha >= 0) { gl.enableVertexAttribArray(loc.alpha); gl.vertexAttribPointer(loc.alpha, 1, gl.FLOAT, false, S, 48); }
    if (loc.flat >= 0) { gl.enableVertexAttribArray(loc.flat); gl.vertexAttribPointer(loc.flat, 1, gl.FLOAT, false, S, 52); }
    if (loc.jit >= 0) { gl.enableVertexAttribArray(loc.jit); gl.vertexAttribPointer(loc.jit, 1, gl.FLOAT, false, S, 56); }
    if (loc.bao >= 0) { gl.enableVertexAttribArray(loc.bao); gl.vertexAttribPointer(loc.bao, 1, gl.FLOAT, false, S, 60); }
    if (loc.mat >= 0) { gl.enableVertexAttribArray(loc.mat); gl.vertexAttribPointer(loc.mat, 1, gl.FLOAT, false, S, 64); }
    if (loc.edge >= 0) { gl.enableVertexAttribArray(loc.edge); gl.vertexAttribPointer(loc.edge, 4, gl.FLOAT, false, S, 68); }
    if (loc.colorN >= 0) { gl.enableVertexAttribArray(loc.colorN); gl.vertexAttribPointer(loc.colorN, 4, gl.FLOAT, false, S, 84); }
    gl.bindVertexArray(null);
  }
  function uploadGroups(groups, rectOf, nb) {
    if (CAPV) handCapture(CAPV, 'uploadGroups', arguments);
    kept = null;
    const NB = nb == null ? null : nb > 0 ? (nb < 1 ? nb : 1) : 0;   // null: the shader blends (glDuskGPU)
    let verts = 0;
    for (const g of groups) verts += vertsOf(g);
    const data = new Float32Array(verts * STRIDE);
    let o = 0;
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    const rs = [];
    for (const grp of groups) {
      const at = o / STRIDE;
      o = packGroup(data, o, grp, rectOf, NB);
      if (GB.x0 < bx0) bx0 = GB.x0; if (GB.x1 > bx1) bx1 = GB.x1;
      if (GB.y0 < by0) by0 = GB.y0; if (GB.y1 > by1) by1 = GB.y1;
      if (GB.z0 < bz0) bz0 = GB.z0; if (GB.z1 > bz1) bz1 = GB.z1;
      if (o / STRIDE > at) rs.push({ at, n: o / STRIDE - at, x0: GB.x0, x1: GB.x1, y0: GB.y0, y1: GB.y1, z0: GB.z0, z1: GB.z1, jit: grp.jit || 0 });
    }
    ranges = rs;
    dbgData = globalThis.__massDebug ? data : null;   // massDebug's, only for a harness that asks
    // ⚠ No axis swap: camera.js's matrix takes GLASS's own coordinates (z up) and swaps itself.
    count = verts;
    meshBuild++;
    // ⚠ The box always reaches z = 0, or a shadow box fitted to raised plates misses the ground.
    bounds = verts ? { x0: bx0, x1: bx1, y0: by0, y1: by1, z0: Math.min(0, bz0), z1: bz1 } : null;
    massLayout(data, gl.STATIC_DRAW);
    return count;
  }

  // The mass kept tile by tile across a recentre (RENDER_TUNE.massKeep). Each group has a `key` and
  // positions in a frame fixed between full builds (world.js's anchor); the shader adds `massShift`.
  // A new window keeps shared groups in place, writes new ones into holes (zeroed: degenerate
  // triangles draw nothing) or on the end, and uploads only those ranges. `full`, an overflow, or
  // holes over FRAG_MAX repack from scratch.
  // ⚠ Draw order is slot order, not cell order; only coplanar faces and the faded band can tell.
  let kept = null;
  // ⚠ THE KEPT MASS AS A STATIC BUFFER (RENDER_TUNE.glMassStatic, glass-120.md "The mass buffer's hint"). The kept mass
  // is laid out once and patched by range, and was made DYNAMIC_DRAW for that. ANGLE on D3D11 keeps a dynamic buffer
  // where the GPU reads it slowly: every pass that drew the mass (the main view, the reflection, SSAO's depth, the sun's)
  // paid for it, about 10 ms of a 28 ms frame at 1080p. A static buffer takes the same range writes. 0 is the old hint.
  let massStatic = 0;
  function setMassHint(on) {
    on = on > 0 ? 1 : 0;
    if (on === massStatic) return;
    massStatic = on;
    if (kept && !PACKV) { if (kept.data) massLayout(kept.data, gl.DYNAMIC_DRAW); else if (massBytes > 0) massGrow(massBytes, gl.DYNAMIC_DRAW); }
  }
  const FRAG_MAX = 0.35, KEPT_ROOM = 1.25;
  // ⚠ A BUILDING THAT ONLY CHANGED DETAIL WAITS ITS TURN (RENDER_TUNE.massStep, vertices a frame; 0 is all at once).
  // The window holds the whole city, so what a recentre packs is the buildings the detail rings moved over (liteLod,
  // farLod): 20 to 60 of them, 40,000 to 70,000 vertices, all in the frame the window landed on. Each now keeps its old
  // slot, still drawn, until a frame packs the new one, nearest first. Only a group whose `same` (world.js: its key less
  // the rings) is the slot's own waits. A building that's new or changed goes in at once, so none is missing or stale.
  function uploadKept(groups, rectOf, nb, full, step = 0, close = 0) {
    if (CAPV) handCapture(CAPV, 'uploadKept', arguments);
    const NB = nb == null ? null : nb > 0 ? (nb < 1 ? nb : 1) : 0;   // null: the shader blends (glDuskGPU)
    const K = kept;
    if (full || !K || K.nb !== NB) return keptFresh(groups, rectOf, NB);   // full when the atlas moved (world.js)
    const seen = new Set();
    for (const g of groups) seen.add(g.key);
    let swap = null;   // the groups with no slot yet, by what stands on their tile
    if (step > 0) for (const g of groups) if (g.same != null && !K.slots.has(g.key)) (swap ||= new Map()).set(g.same, g);
    const W = { dirty: [], zero: [], put: [], grown: false }, wait = new Map();
    for (const [key, sl] of K.slots) {
      if (seen.has(key)) continue;
      const g = swap && sl.same != null ? swap.get(sl.same) : null;
      if (g) { swap.delete(sl.same); wait.set(g, key); } else keptDrop(K, key, sl, W);
    }
    keptMerge(K);
    K.pend = null;
    for (const g of groups) if (!K.slots.has(g.key) && !wait.has(g)) keptPut(K, g, rectOf, W);
    if (wait.size) {
      const list = [];
      for (const g of groups) if (wait.has(g)) list.push(g);   // far to near, as world.js sends them: the nearest is popped first
      K.pend = { list, old: wait, groups, rectOf };
      keptSwap(K, step, W);
    }
    return keptSend(K, W, groups, rectOf, close, true);
  }
  // The next of the swaps uploadKept left waiting: `step` vertices of them, and always one. True while it had any to do.
  function massStep(step, close = 0) {
    if (CAPV) handCapture(CAPV, 'massStep', arguments);
    const K = kept, P = K && K.pend;
    if (!P) return false;
    const W = { dirty: [], zero: [], put: [], grown: false };
    keptSwap(K, step > 0 ? step : Infinity, W);
    // the shadow maps are drawn again for the last swap, not for each: until then they hold the other detail's shadow
    keptSend(K, W, P.groups, P.rectOf, close, !K.pend);
    return true;
  }
  function keptSwap(K, step, W) {
    const P = K.pend;
    for (let v = 0; P.list.length;) {
      const g = P.list[P.list.length - 1], n = vertsOf(g);
      if (v > 0 && v + n > step) return;
      v += n;
      P.list.pop();
      const key = P.old.get(g), sl = K.slots.get(key);
      if (sl) { keptDrop(K, key, sl, W); keptMerge(K); }
      if (!K.slots.has(g.key)) keptPut(K, g, P.rectOf, W);
    }
    K.pend = null;
  }
  // ⚠ THE KEPT MASS HAS NO COPY ON THE CPU (K.data null, 2026-12-18). It was a Float32Array of every vertex in the
  // window, 54 MB on Full in the street's build worker, kept so a grown buffer could go up whole and a range be read
  // from it. Now a freed range is zeroed on the GPU ('Z'), a new group packed on its own ('S'), and a grown buffer
  // copied over on the GPU ('G', massGrow), sent at once or, on a packing view, played by the drawing one (massTake),
  // so both make the same calls (scripts/perf/hand-check.mjs). Only a harness's `__massDebug` keeps the copy.
  function keptDrop(K, key, sl, W) {
    if (K.data) { K.data.fill(0, sl.at * STRIDE, (sl.at + sl.n) * STRIDE); W.dirty.push(sl.at, sl.n); } else W.zero.push(sl.at, sl.n);
    K.free.push([sl.at, sl.n]);
    K.slots.delete(key);
  }
  function keptPut(K, g, rectOf, W) {
    const M = !!K.data, n = vertsOf(g), capV = M ? K.data.length / STRIDE : K.cap;
    let at = -1;
    for (let i = 0; i < K.free.length; i++) {
      const fb = K.free[i];
      if (fb[1] < n) continue;
      at = fb[0];
      if (fb[1] === n) K.free.splice(i, 1); else { fb[0] += n; fb[1] -= n; }
      break;
    }
    if (at < 0) {
      // ⚠ A FULL BUFFER IS COPIED INTO A BIGGER ONE, NOT PACKED AGAIN. A cab's window is small and a
      // recentre brings in more new tiles than KEPT_ROOM's headroom; repacking every group for it was
      // 30-50 ms of the frame. The copy keeps every slot where it is, and the whole buffer goes up once.
      if (K.end + n > capV) {
        const cap2 = Math.ceil(Math.max(capV * 2, (K.end + n) * KEPT_ROOM));
        if (M) { const d2 = new Float32Array(cap2 * STRIDE); d2.set(K.data); K.data = d2; }
        K.cap = cap2; W.grown = true;
      }
      at = K.end; K.end += n;
    }
    if (M) { packGroup(K.data, at * STRIDE, g, rectOf, K.nb); W.dirty.push(at, n); }
    else { const one = new Float32Array(n * STRIDE); packGroup(one, 0, g, rectOf, K.nb); W.put.push([at, one]); }
    K.slots.set(g.key, { at, n, same: g.same, x0: GB.x0, x1: GB.x1, y0: GB.y0, y1: GB.y1, z0: GB.z0, z1: GB.z1, jit: g.jit || 0 });
  }
  // What keptDrop and keptPut changed, sent. Holes over FRAG_MAX are closed up first.
  function keptSend(K, W, groups, rectOf, close, bump) {
    keptMerge(K);
    let holes = 0;
    for (const fb of K.free) holes += fb[1];
    const shut = holes > FRAG_MAX * K.end;
    // ⚠ THE HOLES ARE CLOSED BY THE GPU (RENDER_TUNE.massClose), the live runs copied up in a buffer of the same data.
    // Packing the whole city again for it (0) was 60 to 100 ms in one frame, every couple of dozen recentres.
    if (shut && !(close > 0)) return keptFresh(groups, rectOf, K.nb);
    if (!K.data) {
      const op = PACKV ? (o) => massOps.push(o) : massOp;
      if (W.grown) op(['G', K.cap * STRIDE * 4, 1]);
      if (W.zero.length || W.put.length) {
        op(['B']);
        if (!shut) for (let i = 0; i < W.zero.length; i += 2) if (W.zero[i + 1] > 0) op(['Z', W.zero[i], W.zero[i + 1]]);
        for (const [at, one] of W.put) if (one.length) op(['S', at, one]);
      }
      if (shut) { const runs = keptClose(K); op(['C', K.cap * STRIDE * 4, runs]); }
      keptFinish(K, bump);
      return count;
    }
    if (shut) {
      const was = K.data, runs = keptClose(K);
      K.data = new Float32Array(K.cap * STRIDE);
      for (let i = 0; i < runs.length; i += 3) K.data.set(was.subarray(runs[i] * STRIDE, (runs[i] + runs[i + 2]) * STRIDE), runs[i + 1] * STRIDE);
    }
    if (W.grown || shut) { massLayout(K.data, gl.DYNAMIC_DRAW); keptFinish(K, bump); return count; }
    if (!W.dirty.length) return count;
    if (PACKV) {
      massOps.push(['B']);
      for (let i = 0; i < W.dirty.length; i += 2) if (W.dirty[i + 1] > 0) massOps.push(['S', W.dirty[i], K.data.slice(W.dirty[i] * STRIDE, (W.dirty[i] + W.dirty[i + 1]) * STRIDE)]);
    } else {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let i = 0; i < W.dirty.length; i += 2) {
        if (W.dirty[i + 1] > 0) gl.bufferSubData(gl.ARRAY_BUFFER, W.dirty[i] * STRIDE * 4, K.data, W.dirty[i] * STRIDE, W.dirty[i + 1] * STRIDE);
      }
    }
    keptFinish(K, bump);
    return count;
  }
  // The slots closed up in the order they stand, so the draw order holds. Gives the copies as flat [from, to, vertices].
  function keptClose(K) {
    const runs = [];
    let o = 0;
    for (const sl of [...K.slots.values()].sort((a, b) => a.at - b.at)) {
      const L = runs.length;
      if (!sl.n) { sl.at = o; continue; }
      if (L && runs[L - 3] + runs[L - 1] === sl.at) runs[L - 1] += sl.n; else runs.push(sl.at, o, sl.n);
      sl.at = o; o += sl.n;
    }
    K.free = []; K.end = o; K.cap = Math.ceil(o * KEPT_ROOM + 1024);
    return runs;
  }
  // Free runs sorted and joined, and a run that ends at the end of the buffer given back to it.
  function keptMerge(K) {
    K.free.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const fb of K.free) {
      const last = out[out.length - 1];
      if (last && last[0] + last[1] === fb[0]) last[1] += fb[1]; else out.push(fb.slice());
    }
    while (out.length && out[out.length - 1][0] + out[out.length - 1][1] === K.end) K.end = out.pop()[0];
    K.free = out;
  }
  function keptFresh(groups, rectOf, NB) {
    let verts = 0;
    for (const g of groups) verts += vertsOf(g);
    const data = new Float32Array(Math.ceil(verts * KEPT_ROOM + 1024) * STRIDE);
    const K = { data: !PACKV && globalThis.__massDebug ? data : null, cap: data.length / STRIDE, slots: new Map(), free: [], end: 0, nb: NB, pend: null };
    let o = 0;
    for (const g of groups) {
      const at = o / STRIDE;
      o = packGroup(data, o, g, rectOf, NB);
      // A key seen twice in one window is one tile drawn twice; the second keeps its own slot.
      K.slots.set(K.slots.has(g.key) ? g.key + '#' + at : g.key, { at, n: o / STRIDE - at, same: g.same, x0: GB.x0, x1: GB.x1, y0: GB.y0, y1: GB.y1, z0: GB.z0, z1: GB.z1, jit: g.jit || 0 });
    }
    K.end = o / STRIDE;
    kept = K;
    massLayout(data, gl.DYNAMIC_DRAW);
    keptFinish(K);
    return count;
  }
  // ranges, bounds, count and meshBuild from the slots, as uploadGroups leaves them.
  function keptFinish(K, bump = true) {
    const rs = [];
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (const sl of K.slots.values()) {
      if (!sl.n) continue;
      rs.push({ at: sl.at, n: sl.n, x0: sl.x0, x1: sl.x1, y0: sl.y0, y1: sl.y1, z0: sl.z0, z1: sl.z1, jit: sl.jit });
      if (sl.x0 < bx0) bx0 = sl.x0; if (sl.x1 > bx1) bx1 = sl.x1;
      if (sl.y0 < by0) by0 = sl.y0; if (sl.y1 > by1) by1 = sl.y1;
      if (sl.z0 < bz0) bz0 = sl.z0; if (sl.z1 > bz1) bz1 = sl.z1;
    }
    rs.sort((a, b) => a.at - b.at);
    ranges = rs;
    count = K.end;
    if (bump) meshBuild++;
    bounds = rs.length ? { x0: bx0, x1: bx1, y0: by0, y1: by1, z0: Math.min(0, bz0), z1: bz1 } : null;
  }
  // The mass's hand-over (glass-120.md phase 5 step 5). On a packing GL (gl/stream-tape.js makePackGL) massLayout and
  // uploadKept's ranges are recorded, not sent; `massHand` gives them with what the draw and the shadow maps read,
  // and the drawing view's `massTake` sends them (the vertex layout follows `packed`, which both views are told).
  let massOps = [], massZero = null;
  // One of uploadKept's range ops, sent: 'G' grow, 'C' close the holes up, 'B' bind, 'Z' zero a range, 'S' write one.
  function massOp(op) {
    if (op[0] === 'G') massGrow(op[1], op[2] ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    else if (op[0] === 'C') massGrow(op[1], gl.DYNAMIC_DRAW, op[2]);
    else if (op[0] === 'B') gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    else if (op[0] === 'Z') {
      const n = op[2] * STRIDE;
      if (!massZero || massZero.length < n) massZero = new Float32Array(Math.max(n, massZero ? massZero.length * 2 : 1 << 16));
      gl.bufferSubData(gl.ARRAY_BUFFER, op[1] * STRIDE * 4, massZero, 0, n);
    } else gl.bufferSubData(gl.ARRAY_BUFFER, op[1] * STRIDE * 4, op[2], 0, op[2].length);
  }
  function massHand() {
    const ops = massOps; massOps = [];
    return { ops, ranges, count, bounds, meshBuild, packed };
  }
  function massTake(h) {
    // a harness's tally (`globalThis.__tapeStat`, gl/stream-tape.js): the mass's layouts ('mL#') and range writes ('mS#', 'mS' floats)
    const TS = globalThis.__tapeStat;
    if (TS) for (const op of h.ops) { if (op[0] === 'L') TS['mL#'] = (TS['mL#'] || 0) + 1; else if (op[0] === 'S') { TS['mS#'] = (TS['mS#'] || 0) + 1; TS.mS = (TS.mS || 0) + op[2].length; } }
    for (const op of h.ops) {
      if (op[0] === 'L') { if (packed !== h.packed) setVertPack(h.packed); massLayout(op[1], op[2] ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); }
      else massOp(op);
    }
    ({ ranges, count, bounds, meshBuild } = h);
  }
  // The kept buffer's frame to the window's, set by world.js every frame (0 for uploadGroups).
  let massShift = [0, 0];
  function setMassShift(x, y) { if (x !== massShift[0] || y !== massShift[1]) massShift = [x, y]; }
  // A column-major view-projection that takes the buffer's frame, from one that takes the window's.
  // m (column-major) with the NDC box [x0, x1, y0, y1] stretched to the whole of clip space: its frustum is the box's
  function cropVP(m, box) {
    if (!box) return m;
    const sx = 2 / (box[1] - box[0]), tx = -(box[1] + box[0]) / (box[1] - box[0]);
    const sy = 2 / (box[3] - box[2]), ty = -(box[3] + box[2]) / (box[3] - box[2]);
    const r = Array.from(m);
    for (let c = 0; c < 4; c++) { r[c * 4] = sx * m[c * 4] + tx * m[c * 4 + 3]; r[c * 4 + 1] = sy * m[c * 4 + 1] + ty * m[c * 4 + 3]; }
    return r;
  }
  function shiftVP(m, sh) {
    const sx = sh[0], sy = sh[1];
    if (!sx && !sy) return m;
    const r = Array.from(m);
    for (let i = 0; i < 4; i++) r[12 + i] = m[12 + i] + sx * m[i] + sy * m[4 + i];
    return r;
  }
  let boundsW = null, boundsWOf = null, boundsWS = null;
  function boundsInWindow() {
    if (!bounds || (!massShift[0] && !massShift[1])) return bounds;
    if (boundsWOf !== bounds || boundsWS !== massShift) {
      const [sx, sy] = massShift;
      boundsW = { x0: bounds.x0 + sx, x1: bounds.x1 + sx, y0: bounds.y0 + sy, y1: bounds.y1 + sy, z0: bounds.z0, z1: bounds.z1 };
      boundsWOf = bounds; boundsWS = massShift;
    }
    return boundsW;
  }
  // What the buffer holds now, for scripts/perf/recentre-exact.mjs: the live ranges' floats and the shift.
  let dbgData = null;
  function massDebug() { const data = kept ? kept.data : dbgData; return data ? { data, ranges, shift: massShift.slice(), count, kept: !!kept } : null; }

  // One mesh at the origin, the way the model preview and the bench hand it over.
  function upload(faces) { return uploadGroups([{ faces }], null, 0); }   // day colours, blended here

  // The sun pass, run from inside `draw`. ⚠ It binds its own framebuffer, so it must run before the
  // clear and the canvas viewport and restore both. Returns the shader's uniforms, or null (off).
  function sunPass(opts) {
    const s = opts.sunShadow;
    if (!s || !(s.str > 0) || !s.lightVP || !count) return null;
    if (!shadow && !shadowTried) {
      shadowTried = true;                     // one attempt per view; a driver that refused once will refuse again
      try { shadow = createShadowLayer(gl, loc.pos); } catch { shadow = null; }
    }
    if (!shadow) return null;
    const vp = s.lightVP;
    // Drawn through the shifted matrix (massShift), and again when the shift moves.
    if (!(sunKept && sunKept.build === meshBuild && sunKept.count === count && vpClose(sunKept.vp, vp)
        && sunKept.sx === massShift[0] && sunKept.sy === massShift[1])) {
      timed('shadow', () => shadow.render(vao, count, shiftVP(vp, massShift)));
      sunKept = { build: meshBuild, count, vp: Array.from(vp), sx: massShift[0], sy: massShift[1] };
    }
    nearPass(s, opts);
    return shadow;
  }
  // The near cascade (RENDER_TUNE.glShadowNear, world.js nearShadowBox): a second map over the tiles
  // round the eye. Kept like the far one, so it's redrawn when the eye crosses a tile, the sun moves
  // or the mesh changes, and then only the runs inside its own box are sent. `nearFrame` is what the
  // draw binds this frame, or null.
  let nearMap = null, nearTried = false, nearKept = null, nearFrame = null;
  function nearPass(s, opts) {
    nearFrame = null;
    const N = s.near;
    if (!N || !N.lightVP) return;
    if (!nearMap && !nearTried) {
      nearTried = true;
      try { nearMap = createShadowLayer(gl, loc.pos); } catch { nearMap = null; }
    }
    if (!nearMap) return;
    if (!(nearKept && nearKept.build === meshBuild && nearKept.count === count && vpClose(nearKept.vp, N.lightVP)
        && nearKept.sx === massShift[0] && nearKept.sy === massShift[1])) {
      const m = shiftVP(N.lightVP, massShift);
      const cull = opts.massCull > 0 && ranges && ranges.length;
      timed('shadownear', () => nearMap.render(vao, count, m, cull ? () => drawRuns(viewRuns(m)) : null));
      nearKept = { build: meshBuild, count, vp: Array.from(N.lightVP), sx: massShift[0], sy: massShift[1] };
    }
    nearFrame = { tex: nearMap.tex, texel: nearMap.texel, vp: nearKept.vp, bias: N.bias };
  }
  // The sun's map is redrawn only when the mesh or the light matrix changes ("same" is within 2e-4 of
  // its largest entry, about a third of a texel). ⚠ Lookups use the matrix it was drawn with (`sunVP`).
  let sunKept = null;
  function vpClose(a, b) {
    let m = 0, d = 0;
    for (let i = 0; i < 16; i++) { const x = Math.abs(a[i]), e = Math.abs(a[i] - b[i]); if (x > m) m = x; if (e > d) d = e; }
    return d <= m * 2e-4;
  }
  const sunVP = (opts) => (sunKept ? sunKept.vp : opts.sunShadow.lightVP);

  // ── AND WHAT STANDS IN THE STREET, ON A MAP OF ITS OWN ──────────────────────
  // gl/propshadow.js. Run beside sunPass for sunPass's reasons (its own framebuffer, so before the
  // clear), but EVERY frame it is asked for: what it holds moves. `propFrame` is this frame's answer,
  // kept for the ground, which draws later and reads the same map (drawGround). null is off.
  let propLayer = null, propTried = false, propFrame = null, propLast = null;
  function propPass(opts) {
    const P = opts.propShadow;
    // `reuse` (world.js propReuse, RENDER_TUNE.glPropEvery): last frame's map, read through its own matrix.
    if (P && P.reuse) { propFrame = propLast; return propFrame; }
    propFrame = null;
    if (!P || !P.sun) return null;
    if (!propLayer && !propTried) {
      propTried = true;
      try { propLayer = unhanded(() => createPropShadowLayer(gl)); } catch { propLayer = null; }
    }
    if (!propLayer) return null;
    // the close-up people cast with their own bodies (gl/figshadow.js), here and on the fine map figPass draws
    const C = figCast;
    const r = timed('propshadow', () => propLayer.render(P.sun, P.eye, P.fwd, C ? { ...P.casters, figs: C } : P.casters));
    propFrame = r ? { ...r, wall: P.wall, ground: P.ground } : null;
    propLast = propFrame;
    return propFrame;
  }

  // ── AND THE PEOPLE NEAR YOU, ON A FINE MAP OF THEIR OWN ─────────────────────
  // gl/figshadow.js, RENDER_TUNE.glFigShadow. `figCast` is this frame's casters (street-hd.js shadowCasters:
  // last frame's close-up poses), asked for before propPass so the prop map draws the same bodies in place of
  // their slabs. `figFrame` is what the ground, the floor and the street kit read; null is off.
  let figLayer = null, figTried = false, figFrame = null, figCast = null;
  function figCasters(opts) {
    figCast = null;
    const F = opts.figShadow;
    if (!F || !F.sun || !shd) return null;
    const C = shd.shadowCasters(F.eye, FIG_SHADOW_TUNE);
    if (C) C.box = figBox(C.pts, C.s);
    figCast = C && C.box ? C : null;
    return figCast;
  }
  function figPass(opts) {
    figFrame = null;
    const F = opts.figShadow;
    if (!F || !figCast) return null;
    if (!figLayer && !figTried) {
      figTried = true;
      try { figLayer = createFigShadowLayer(gl); } catch { figLayer = null; }
    }
    if (!figLayer) return null;
    const r = timed('figshadow', () => figLayer.render(F.sun, figCast));
    figFrame = r ? { ...r, ground: F.ground } : null;
    return figFrame;
  }

  // ── AND UNDER THE STREET LAMPS ──────────────────────────────────────────────
  // gl/lampshadow.js, beside propPass for the same reasons. Only the road reads it (drawGround).
  let lampLayer = null, lampTried = false, lampFrame = null, lampLast = null;
  function lampPass(opts) {
    const P = opts.lampShadow;
    // `reuse` (world.js lampReuse, RENDER_TUNE.glLampEvery): last frame's maps, lamps and matrices. The layer's
    // arrays are only written by a render, so what it handed back last frame still holds.
    if (P && P.reuse) { lampFrame = lampLast; return lampFrame; }
    lampFrame = null;
    lampLast = null;
    if (!P || !P.lamps || !P.lamps.length) return null;
    if (!lampLayer && !lampTried) {
      lampTried = true;
      try { lampLayer = unhanded(() => createLampShadowLayer(gl)); } catch { lampLayer = null; }
    }
    if (!lampLayer) return null;
    lampFrame = timed('lampshadow', () => lampLayer.render(P.lamps, P.casters, P.k));
    lampLast = lampFrame;
    return lampFrame;
  }

  // Screen-space occlusion, before the clear for sunPass's reason.
  // ⚠ Takes the camera's frame height (CSS px), never the canvas's; the error is zero at dpr 1, so
  // headless tests can't see it. See docs/reference/glass-notes.md#projection-matrix-units.
  // The ink lines (RENDER_TUNE.glInk) come out of the same pass. Returns { ao, ink } or null.
  let occRB = null;
  function ssaoPass(cam, opts, W, H) {
    fogFrame = null;   // set again below when this frame draws a depth; never last frame's
    const wantAo = opts.ssao > 0, wantInk = opts.ink > 0;
    // (`cityHeld`: inside on the painted faces the city's mass is kept and not drawn, world.js, so there's no depth to take;
    // until it was kept the mass was empty there, and `count` said so)
    if (!(wantAo || wantInk) || !count || !cam || opts.cityHeld) return null;
    if (!ssao && !ssaoTried) {
      ssaoTried = true;                       // one attempt per view; a driver that refused once will refuse again
      try { ssao = createSSAOLayer(gl, loc.pos); } catch { ssao = null; }
    }
    if (!ssao) return null;
    const camH = opts.cssH || cam.H || H;
    const vp = viewProjMatrix({ ...cam, H: camH }, camH);
    // ⚠ The same z row the matrix was built from, or the occlusion radius means something else.
    const [A, B] = zRow((cam && cam.near) || NEAR);
    try {
      // At a fraction of the frame (`glSsaoRes`); contact shadow is low frequency.
      const rs = opts.ssaoRes > 0 && opts.ssaoRes < 1 ? opts.ssaoRes : 1;
      const aoWH = wantAo ? [Math.max(1, Math.round(W * rs)), Math.max(1, Math.round(H * rs))] : null;
      // The lines at the full backing store, never at the occlusion's fraction: a line is a pixel wide.
      const inkWH = wantInk ? [W, H] : null;
      const mvp = shiftVP(vp, massShift);
      // RENDER_TUNE.gpuOcc: the mass's depth reduced and read back late (gl/occ-readback.js), nothing skipped yet
      const occOn = opts.gpuOcc > 0;
      if (occOn && !occRB) occRB = createOccReadback(gl);
      // with the eye it was taken from (the window's frame: x, y, then sinh, cosh, EH), so a caller can tell how far the
      // camera has gone since and stop trusting it
      const eye = [(cam.fx || 0) - (cam.back || 0) * (cam.sinh || 0), (cam.fy || 0) + (cam.back || 0) * (cam.cosh || 0), cam.sinh || 0, cam.cosh || 0, cam.EH || 0, cam.pitch || 0];
      const onMassDepth = occOn ? (tex, DW, DH) => occRB.request(tex, DW, DH, vp, { wc: opts.occWc || [0, 0], id: opts.occId, eye }) : null;
      // Inside a building your storey is cut out of the mass (roomCut), so the room's own walls stand in for it in the
      // depth the readback takes, or it sees the whole street through them. Last frame's rooms (they're synced in the
      // main pass, after this one); their glass writes no depth, so a window still shows what's behind it.
      const occRooms = rooms && rooms.inside && rooms.ready.length ? () => {
        const w = windowFrame(cam);
        rooms.drawDepth(mat4f(viewProjMatrix({ ...w.cam, H: camH }, camH)), w.ox, w.oy);
      } : null;
      fogFrame = { vp: new Float32Array(vp), eye: [eye[0], eye[1], cam.EH || 0] };
      return timed('ssao', () => ssao.pass(vao, count, new Float32Array(vp), { ...cam, H: camH }, aoWH, inkWH,
        { A, B, onMassDepth, occRooms,
          // the kernel's rotation from the shared blue noise (RENDER_TUNE.glBlueNoise, world.js); null keeps the hash
          blue: opts.blue || null,
          // inside, the room's own reach (ROOM_POST.aoRadius, 0.4 m) in place of the street's, which blacked a room's corners out
          radius: occRooms && rooms.aoRadius > 0 ? rooms.aoRadius : opts.ssaoRadius > 0 ? opts.ssaoRadius : 0.5, bias: opts.ssaoBias > 0 ? opts.ssaoBias : 0.02,
          // The mass's depth through the kept buffer's frame (massShift); the tents' stays on `vp`.
          massVP: massShift[0] || massShift[1] ? new Float32Array(mvp) : null,
          // RENDER_TUNE.glMassCull, as the main pass: the tiles in view, with the VAO already bound.
          // ⚠ Cropped to the window's box inside a room (cullBox), as the main pass is: the whole street went into this
          // depth from a 24th-floor flat, 7.6 ms of GPU for tiles the mass pass then didn't draw (2026-12-07).
          // and none of it with no way out in view (gl/world.js BLIND): the rooms' own depth is all there is to see
          massDraw: opts.blind ? () => {} : opts.massCull > 0 ? () => drawRuns(viewRuns(opts.cullBox ? cropVP(mvp, opts.cullBox) : mvp)) : null,
          inkStep: opts.inkStep, inkCrease: opts.inkCrease, inkSteep: opts.inkSteep,
          // The tents, the vehicles and the people take the lines too: their depth goes in with the
          // mass's (gl/cloth.js, solids.js, actors.js), uploaded before this pass (world.js).
          extraDepth: wantInk && (clothInst || solidQuads || vehQuads || ownQuads || actorInst) ? (vp) => {
            if (clothInst && !opts.blind) clothLayer().drawDepth(vp, cam);
            if (solidQuads && !opts.blind) solidsLayer().drawDepth(vp, cam, opts.massCull > 0 ? cropVP(vp, opts.cullBox) : null);
            if (vehQuads && !opts.blind) vehLayer().drawDepth(vp, cam, opts.massCull > 0 ? cropVP(vp, opts.cullBox) : null);
            if (ownQuads) ownLayer().drawDepth(vp, cam);
            if (actorInst) actorLayer().drawDepth(vp, cam, hidHD);
          } : null }));
    } catch { return null; }
  }

  // The float target, or the canvas. ⚠ Bound here and nowhere earlier: the prepasses unbind to null.
  // Returns whether the float path is live (a composite is owed).
  function beginTarget(opts) {
    targetLive = false;
    LIN.out = 0;
    if (!(opts.hdr > 0)) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); return false; }
    if (!hdr && !hdrTried) {
      hdrTried = true;                        // one attempt per view; a driver that refused once will refuse again
      try { hdr = createHDRLayer(gl); } catch { hdr = null; }
    }
    if (!RS && RSframe) RS = RSframe;   // a pass after the world's, on its depth (see RSframe)
    if (!hdr || !hdr.bind(canvas.width, canvas.height, 4, RS ? [RS.w, RS.h] : null)) { RS = null; gl.bindFramebuffer(gl.FRAMEBUFFER, null); return false; }
    targetLive = true;
    // Linear light only ever lives in the float target (RENDER_TUNE.glLinear; see colour.js).
    LIN.out = opts.linear > 0 ? 1 : 0;
    return true;
  }

  // Whether this frame draws into the float buffer; emissive gains read this, never `opts.hdr`.
  function hdrLive() { return targetLive; }

  // The TAA split (RENDER_TUNE.glTaa): see `split` in hdr.js. False, with the frame left as it was,
  // when the float target isn't live or the resolve can't run.
  function taaSplit(o) { const ok = !!(hdr && targetLive && hdr.split && hdr.split(o)); if (ok) RS = null; return ok; }

  // A no-op when the float path isn't live, so callers can call it unconditionally.
  function composite(opts = {}) {
    RS = null;   // the frame's drawing is done; anything after draws at the canvas's size
    // A linear target is encoded back to display values at the end of the composite.
    // inside a room, ROOM's lens over the frame (gl/glass-dof.js), its planes in metres through the room's scale
    const inRoom = rooms && rooms.inside && rooms.ready.length;
    // photo mode's lens works on the street too, where a tile is TILE_M metres
    const tpm = photoLensOn() ? (inRoom ? rooms.tilesPerMetre : 1 / TILE_M)
      : inRoom && INTERIOR_LIGHT.dof && roomDofOn() ? rooms.tilesPerMetre : 0;
    if (tpm > 0 && glassDof === undefined) glassDof = createGlassDof(gl);
    const near = inRoom ? roomNear : NEAR;
    const dof = tpm > 0 && glassDof ? { apply: (s, d, w, h) => glassDof.apply(s, d, w, h, { near: near / tpm, far: FAR / tpm, strength: INTERIOR_LIGHT.dof || 1 }) } : null;
    return hdr ? hdr.composite({ ...opts, linear: targetLive ? LIN.out : 0, dof }) : null;
  }

  // The peak in the float target, for a bench (null with no float path; see hdr.js).
  function hdrPeak() { return hdr && hdr.peak ? hdr.peak() : null; }
  // The scene's depth kept past the composite, for the drug pass over the finished frame (gl/altered.js): copied while the
  // target's still bound, and read back as whichever copy this context made last, which is always this scene's.
  function keepDepth() { return hdr && targetLive && hdr.depthCopy ? hdr.depthCopy() : null; }
  const keptDepth = () => (hdr && hdr.softDepth) || null;

  // What this frame's main `draw` handed the fade pass: its env cube, sun map and SSAO, or null
  // when it did not split the band off.
  let fadeKept = null;
  function draw(cam, opts = {}) {
    // ⚠ The mirror pass re-enters here with `intoTarget` = [w, h]: a framebuffer already bound and
    // cleared. The target isn't rebound or cleared, and the sun and SSAO passes must not run (they'd
    // unbind it, and they describe the unreflected view).
    // ⚠ The fade pass (drawFade) re-enters too, reusing this frame's prepasses as they are.
    const fade = opts.fadePass === 2;
    if (fade && !fadeKept) return 0;
    // The reflection cube, refreshed when the sky changes; before the target is bound (it binds its own).
    let envTex = fade ? fadeKept.envTex : null;
    if (!fade && opts.envCube > 0 && opts.envSky) {
      if (!envCube) envCube = createEnvCube(gl);
      envTex = envCube.update(opts.envSky, opts.envDn || null, opts.envPrefilter);
    }
    const into = opts.intoTarget || null;
    const sun = fade ? fadeKept.sun : (into || opts.skipMass) ? null : sunPass(opts);
    // The city's sun map, kept for the cabin: a cockpit parked in a building's shadow is in it too.
    // ⚠ A COPY OF THE MATRIX, never mat4f's: that one is a shared scratch the next draw overwrites.
    if (!into && !fade) worldSun = sun ? { tex: sun.tex, vp: new Float32Array(sunVP(opts)), texel: sun.texel, bias: opts.sunShadow.bias } : null;
    // Not skipped with the mass: the road reads it too. The mirror draws without it.
    if (!fade && !into) figCasters(opts);
    const prop = fade ? fadeKept.prop : into ? null : propPass(opts);
    if (!fade && !into) figPass(opts);
    // The weather's shadow; the mirror draws without it, as without the prop map.
    const cloudSh = fade ? fadeKept.cloudSh : into ? null : (opts.cloudShadow || null);
    if (!fade && !into) lampPass(opts);
    // the newest occlusion answer whose readback has landed, for the windshield to ask next frame (never waits)
    if (!fade && !into && occRB) occPublish(opts.occId, occRB.poll());
    // RENDER_TUNE.glTaau: the frame's own pass draws at `opts.taauIn` until the TAA split (RS above); the mirror and the
    // fade pass take what's set
    if (!into && !fade) RSframe = RS = opts.taauIn && opts.hdr > 0 && opts.taauIn[0] < canvas.width ? { w: opts.taauIn[0] | 0, h: opts.taauIn[1] | 0 } : null;
    const W = into ? into[0] : VW(), H = into ? into[1] : VH();
    const occl = fade ? fadeKept.occl : into ? null : ssaoPass(cam, opts, W, H);
    const ssaoTex = occl ? occl.ao : null, inkTex = occl ? occl.ink : null;
    // the rooms read the same occlusion (gl/interiors.js uAoTex), the frame's own pass only
    if (!fade && !into) roomAo = ssaoTex ? { tex: ssaoTex, k: opts.ssao > 1 ? 1 : opts.ssao } : null;
    if (!fade && !into) inkFrame = null;   // set again below when this pass has lines; the cloth reads it
    if (!into && !fade) beginTarget(opts);
    if (!into) gl.viewport(0, 0, W, H);
    // Split only on the screen and only with a band (the mirror has no floor drawn after it).
    const split = !into && !fade && !!opts.fadeSplit && opts.hazeNear != null && !opts.skipMass && count > 0;
    if (!fade) fadeKept = split ? { envTex, sun, occl, prop, cloudSh } : null;
    if (!fade && !into) skyCube = envTex;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    // ⚠ No backface cull: buildings aren't closed (soffits, canopy undersides).
    gl.disable(gl.CULL_FACE);
    const sky = opts.sky || [0.09, 0.11, 0.14];
    // ⚠ Premultiplied, as the canvas is: a transparent clear must carry no colour.
    const ca = opts.clearAlpha == null ? 1 : opts.clearAlpha;
    // ⚠ Never clear somebody else's target: the mirror clears itself transparent.
    if (!into && !fade) {
      gl.clearColor(sky[0] * ca, sky[1] * ca, sky[2] * ca, ca);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // `scissorBox` (gl/world.js interiorCut): inside a room, the mass is drawn only where its ways out are on screen.
    // After the clear, which must reach every pixel, and off again before this returns: nothing else may inherit it.
    // (Not `cut`, which is the storey cut below.)
    const sbox = !into && opts.scissorBox;
    if (sbox) { gl.enable(gl.SCISSOR_TEST); gl.scissor(sbox[0], sbox[1], sbox[2], sbox[3]); }
    if (!count) { if (sbox) gl.disable(gl.SCISSOR_TEST); return 0; }

    // RENDER_TUNE.glLinear 2: output is already linear. Float target only (LIN.out; colour.js).
    const linIn = LIN.out > 0 && opts.linear >= 2;
    const cIn = linIn ? linRgb : (c) => c;
    gl.useProgram(prog); applyLinOut(gl, prog, linIn ? 0 : LIN.out);
    gl.uniform1f(loc.linIn, linIn ? 1 : 0);
    // The camera's frame height (CSS px), never the canvas's (device px). Falls back to H.
    const vpA = viewProjMatrix(cam, opts.cssH || H);
    gl.uniformMatrix4fv(loc.viewProj, false, mat4f(vpA));
    gl.uniform2f(loc.massShift, massShift[0], massShift[1]);
    // a balcony room's spot in its own building (uCutA): `cut` is room-view.js roomCut's, null for every other view
    const cut = opts.cut;
    gl.uniform4f(loc.cutA, cut ? cut.x : 0, cut ? cut.y : 0, cut ? cut.rad : 0, cut ? cut.half : 0);
    gl.uniform4f(loc.cutB, cut ? cut.back : 0, cut ? cut.z0 : 0, cut ? cut.z1 : 0, cut ? 1 : 0);
    gl.uniform3f(loc.cutTile, cut ? cut.tx : 0, cut ? cut.ty : 0, cut ? (cut.reach || 0.5) : 0.5);
    // the model's own door where a street door stands (uDoorA): a fixed 4, the unused ones off
    { const dc = opts.doorCuts || [], A = DOOR_A, B = DOOR_B, C = DOOR_C;
      A.fill(0); B.fill(0); C.fill(0);
      for (let i = 0; i < Math.min(4, dc.length); i++) { A.set(dc[i].a, i * 4); B.set(dc[i].b, i * 4); C.set([dc[i].c[0], dc[i].c[1], 1], i * 3); }
      if (loc.doorA) { gl.uniform4fv(loc.doorA, A); gl.uniform4fv(loc.doorB, B); gl.uniform3fv(loc.doorC, C); } }
    wellUniforms(gl, loc.well, loc.wellZ);
    const k = opts.keyDir || [-0.7, 0.35, -0.7];
    gl.uniform3f(loc.keyDir, k[0], k[1], k[2]);
    // ⚠ `shadow` is the vertex-light base colour and `sunShadow` is the sun. An object in `shadow`
    // makes `sh[0]` undefined, which uniform3f turns into NaN silently (a black city), so its shape
    // is checked.
    const key = opts.key || [0.78, 0.59, 0.33];
    let sh = opts.shadow;
    if (sh && !Array.isArray(sh)) { if (!warnedShadowShape) { warnedShadowShape = true; console.warn('GLASS 2: draw({shadow}) wants an [r,g,b]; got', sh, '— the sun descriptor belongs in sunShadow'); } sh = null; }
    sh = cIn(sh || [0.13, 0.16, 0.21]);
    const skyC = cIn(opts.skyTint || [0.59, 0.62, 0.59]);
    const keyC = cIn(key);
    gl.uniform3f(loc.key, keyC[0], keyC[1], keyC[2]);
    gl.uniform3f(loc.shadow, sh[0], sh[1], sh[2]);
    gl.uniform3f(loc.sky, skyC[0], skyC[1], skyC[2]);
    gl.uniform1f(loc.str, opts.str == null ? 1 : opts.str);
    gl.uniform1f(loc.worldBlend, opts.worldBlend == null ? 1 : opts.worldBlend);
    const fogC = cIn(opts.fog || sky);
    gl.uniform3f(loc.fog, fogC[0], fogC[1], fogC[2]);
    gl.uniform1f(loc.fogNear, opts.fogNear == null ? 6 : opts.fogNear);
    gl.uniform1f(loc.fogFar, opts.fogFar == null ? 34 : opts.fogFar);
    gl.uniform1f(loc.fogAmt, opts.fogAmt == null ? 0 : opts.fogAmt);
    // No haze band means none (the preview and the bench); a world pass always gives one.
    gl.uniform1f(loc.hazeNear, opts.hazeNear == null ? 1e6 : opts.hazeNear);
    gl.uniform1f(loc.hazeFar, opts.hazeFar == null ? 1e6 + 1 : opts.hazeFar);
    gl.uniform1f(loc.fadePass, fade ? 2 : split ? 1 : 0);
    gl.uniform1f(loc.vlight, opts.vlight == null ? 1 : opts.vlight);
    gl.uniform1f(loc.nightDim, opts.nightDim == null ? 1 : opts.nightDim);
    // Contact occlusion. Absent means OFF and the shader multiplies by exactly 1.0.
    gl.uniform1f(loc.ao, opts.ao == null ? 0 : opts.ao);
    gl.uniform1f(loc.bakedAo, opts.bakedAo == null ? 0 : opts.bakedAo);
    gl.uniform1f(loc.aoFall, opts.aoFall == null ? 1.6 : opts.aoFall);
    // `opts.lights`: { p, rgb, r } in the vertices' frame, already the strongest few (world.js).
    const lights = opts.lights || [];
    // ⚠ Capped here too: a longer list would write past the end of the uniform arrays.
    const nL = Math.min(lights.length, MAX_LIGHTS);
    for (let i = 0; i < nL; i++) {
      const L = lights[i];
      lightP[i * 3] = L.p[0]; lightP[i * 3 + 1] = L.p[1]; lightP[i * 3 + 2] = L.p[2];
      // A light's colour arrives scaled by its strength, so at level 2 the product is decoded as one.
      const lc = linIn ? linRgb(L.rgb) : L.rgb;
      lightC[i * 3] = lc[0]; lightC[i * 3 + 1] = lc[1]; lightC[i * 3 + 2] = lc[2];
      // Falls back to the weighted colour, so the array never keeps a previous frame's numbers.
      const raw = linIn ? linRgb(L.rgbRaw || L.rgb) : (L.rgbRaw || L.rgb);
      lightRaw[i * 3] = raw[0]; lightRaw[i * 3 + 1] = raw[1]; lightRaw[i * 3 + 2] = raw[2];
      // ⚠ `rw` is the wall's reach; `r` is the wet road's.
      lightR[i] = L.rw == null ? L.r : L.rw;
      // The lamp's reach for the lift: the road's reach, or 0 for a caller that sets no lift.
      lightLR[i] = L.rl || 0;
    }
    gl.uniform1i(loc.nLight, nL);
    gl.uniform1f(loc.lampLift, opts.lampLift > 0 ? opts.lampLift : 0);
    gl.uniform1f(loc.signLift, opts.signLift > 0 ? opts.signLift : 0);
    gl.uniform1f(loc.shine, opts.shine > 0 ? opts.shine : 0);
    // With the grid, the lift, wash and wet lobe walk the cell's lights instead of the slots; the
    // slots still go up for the light shaft. Walked only when one of those terms is live (`gridWall`).
    bindWallGrid(loc, 8);
    if (!(opts.gridWall && wallGridNow)) gl.uniform1i(loc.uLGOn, 0);
    if (nL) {
      gl.uniform3fv(loc.lightP, lightP); gl.uniform3fv(loc.lightC, lightC); gl.uniform3fv(loc.lightRaw, lightRaw); gl.uniform1fv(loc.lightR, lightR); gl.uniform1fv(loc.lightLR, lightLR);
      gl.uniform1f(loc.lightWrap, opts.lightWrap == null ? 0 : opts.lightWrap);
      // ⚠ Defaults to 2; 0 would be pow(att, 0.0) = 1.0, a light with no falloff.
      gl.uniform1f(loc.lightFocus, opts.lightFocus > 0 ? opts.lightFocus : 2);
    }
    // ⚠ Every strength and weather uniform below is written every frame, never conditionally: a
    // uniform keeps its last value. See docs/reference/glass-notes.md#uniforms-are-written-every-frame.
    const matStr = opts.mat && opts.mat.length ? (opts.matStr == null ? 1 : opts.matStr) : 0;
    gl.uniform1f(loc.matStr, matStr);
    // ⚠ Every frame, snow or not.
    gl.uniform1f(loc.snow, opts.snow || 0);
    // ⚠ Every frame, rain or not (the trap `gl:snow` catches).
    gl.uniform1f(loc.wet, opts.wet || 0);
    // Every frame, fog or not.
    gl.uniform1f(loc.fogH, opts.fogH || 0);
    gl.uniform1f(loc.fogHScale, opts.fogHScale > 0 ? opts.fogHScale : 0.5);
    gl.uniform1f(loc.scatter, opts.scatter || 0);
    // ⚠ Every frame, unconditionally.
    gl.uniform1f(loc.bevel, opts.bevel > 0 ? opts.bevel : 0);
    gl.uniform1f(loc.bevelTilt, opts.bevelTilt == null ? 1 : opts.bevelTilt);
    if (matStr > 0) {
      gl.uniform1f(loc.bumpStr, opts.bumpStr == null ? 1 : opts.bumpStr);
      gl.uniform1f(loc.metalRefl, opts.metalRefl == null ? 1 : opts.metalRefl);
      if (opts.mat !== matSrc) {
        matSrc = opts.mat;
        glassRow = Math.max(0, Math.min(MAX_MATERIALS - 1, opts.mat.findIndex((r) => r && r.name === 'glass')));
        frameRow = Math.max(0, Math.min(MAX_MATERIALS - 1, opts.mat.findIndex((r) => r && r.name === 'metal')));
        for (let i = 0; i < MAX_MATERIALS; i++) {
          const r = opts.mat[i];
          // ⚠ A row past the table keeps the harmless default (gloss 0 is a mirror).
          matTab[i * 4] = r ? r.gloss : 1;
          matTab[i * 4 + 1] = r ? r.metal : 0;
          matTab[i * 4 + 2] = r ? r.fres : 0;
          matTab[i * 4 + 3] = r ? r.bump : 0;
          matX[i * 4] = r ? r.sheen : 0;
          // ⚠ A row past the end takes the old expression, never 0 (no sun at all).
          matX[i * 4 + 1] = r ? r.spec : 0.15;
          // the family's detail (gl/core/detail/families.js GLASS_DETAIL): its layer + 1, 0 for none
          const fam = r ? GLASS_DETAIL[r.name] : null, li = fam ? DETAIL_FAMILIES.indexOf(fam) : -1;
          matX[i * 4 + 2] = li + 1;
          matX[i * 4 + 3] = li >= 0 ? detailRepeats(fam, TILE_M) : 1;
        }
      }
      gl.uniform4fv(loc.matTab, matTab);
      gl.uniform4fv(loc.matX, matX);
      gl.uniform1f(loc.specStr, opts.specStr == null ? 1 : opts.specStr);
      const eye = opts.eye || [0, 0, 0];
      gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]);
      const eu = opts.envUp ? cIn(opts.envUp) : skyC, ed = opts.envDn ? cIn(opts.envDn) : sh;
      gl.uniform3f(loc.envUp, eu[0], eu[1], eu[2]);
      gl.uniform3f(loc.envDn, ed[0], ed[1], ed[2]);
      // Zero with no page, which makes the relief gradient exactly 0.
      gl.uniform2f(loc.atlasTexel, atlasW ? 1 / atlasW : 0, atlasH ? 1 / atlasH : 0);
    }
    // The skyline the reflection samples. ⚠ Outside the `opts.mat !== matSrc` guard, which runs once.
    // Unit 3 (0 atlas, 1 sun depth, 2 SSAO).
    const strip = skyline ? skyline.tex : null;
    gl.uniform1f(loc.envCity, strip ? (opts.envCity == null ? 1 : opts.envCity) : 0);
    gl.uniform1f(loc.envDim, opts.envDim == null ? 0.62 : opts.envDim);
    if (strip) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, strip); gl.uniform1i(loc.envStrip, 3); }
    const textured = hasAtlas && opts.textured !== false;
    gl.uniform1f(loc.textured, textured ? 1 : 0);
    if (textured) { bindPage(0, true, atlasTex, 'day'); gl.uniform1i(loc.atlas, 0); }
    // ⚠ Unit 4 is bound every draw, to the page or to nothing, or a stale render target there is a
    // feedback loop and the draw is dropped (docs/reference/glass-notes.md#a-pass-that-didnt-draw).
    const pageOn = textured && hasMatPage && opts.matPage > 0;
    gl.uniform1f(loc.matPageOn, pageOn ? 1 : 0);
    gl.uniform1i(loc.glassMat, glassRow);
    // Curtain glass (gl/core/glsl/curtain.js). ⚠ Every frame, on or not: it needs the material block, which
    // needs the table, so it's 0 without one.
    const curt = matStr > 0 && opts.curtain > 0 ? opts.curtain : 0;
    gl.uniform1f(loc.curtain, curt);
    gl.uniform1f(loc.pane, matStr > 0 && opts.pane > 0 ? 1 : 0);
    gl.uniform1f(loc.trim, matStr > 0 && opts.trim > 0 ? 1 : 0);
    gl.uniform1i(loc.frameMat, frameRow);
    {
      const o = opts.detailO || [0, 0], nbC = opts.nb > 0 ? Math.min(1, opts.nb) : 0;
      const nC = opts.curtainNight > 0 ? Math.min(1, opts.curtainNight) : 0;
      gl.uniform2f(loc.curtO, ((o[0] % 256) + 256) % 256, ((o[1] % 256) + 256) % 256);
      gl.uniform1f(loc.curtNB, nbC);
      gl.uniform1f(loc.curtNight, nC);
      // The share of office zones lit: about half by day, about seven in ten at dusk while people finish, under half at night.
      gl.uniform1f(loc.curtLit, opts.curtainLit != null ? opts.curtainLit : 0.50 + 0.22 * Math.sin(Math.PI * nC) - 0.04 * nC);
    }
    bindPage(4, pageOn, matPageTex, 'mat'); gl.uniform1i(loc.matPage, 4);
    // The dusk blend (RENDER_TUNE.glDuskGPU): the vertex colours take `nb` whatever the atlas is
    // doing, and the night page is unit 12, clear of the prop map's 11. Bound every draw, to the
    // page or to nothing, for unit 4's reason. With no night page the atlas is already blended.
    const nightOn = textured && hasNightPage;
    gl.uniform1f(loc.nb, opts.nb > 0 ? Math.min(1, opts.nb) : 0);
    gl.uniform1f(loc.atlasNOn, nightOn ? 1 : 0);
    gl.uniform1f(loc.nbTex, nightOn ? opts.nbTex || 0 : 0);
    gl.uniform1f(loc.nbMat, nightOn ? opts.nbTex || 0 : 1);
    bindPage(12, nightOn, nightTex, 'night'); gl.uniform1i(loc.atlasN, 12);
    // ⚠ Unit 5 is the cube, bound every draw for unit 4's reason; no 2-D sampler may use it.
    gl.uniform1f(loc.envCubeOn, envTex ? 1 : 0);
    const shOn = envTex && opts.skySH > 0 && envCube && envCube.sh;
    gl.uniform1f(loc.skySH, shOn ? opts.skySH : 0);
    if (shOn) gl.uniform3fv(loc.sh, envCube.sh);
    gl.uniform1f(loc.envMaxLod, ENV_MAX_LOD);
    gl.uniform1f(loc.envPre, envTex && opts.envPrefilter > 0 ? 1 : 0);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_CUBE_MAP, envTex); gl.uniform1i(loc.envCube, 5);
    gl.uniform1f(loc.ggx, opts.ggx > 0 ? 1 : 0);
    // Unit 6: the surface page, bound on every draw to the page or to nothing, for unit 4's reason.
    const surfOn = textured && hasSurfPage && opts.surfPage > 0;
    gl.uniform1f(loc.surfPageOn, surfOn ? 1 : 0);
    gl.uniform1f(loc.heightGain, opts.heightGain > 0 ? opts.heightGain : 0.33);
    gl.uniform1f(loc.surfBevel, surfOn && opts.surfBevel > 0 ? opts.surfBevel : 0);
    bindPage(6, surfOn, surfPageTex, 'surf'); gl.uniform1i(loc.surfPage, 6);
    // Unit 15: the material detail, bound every draw (to nothing until it's painted) and its sampler always set, or it
    // sits on unit 0 with the atlas and the draw fails on two sampler types sharing a unit.
    const detOn = textured && matStr > 0 && opts.detail > 0 && detail.ready();
    detail.bind(DETAIL_UNIT);
    gl.uniform1i(loc.det, DETAIL_UNIT);
    gl.uniform1f(loc.detOn, detOn ? 1 : 0);
    gl.uniform1f(loc.detHex, detOn && opts.detailHex > 0 ? 1 : 0);
    // Grime: it needs the window's origin, so uDetO is written whenever either is on.
    const grimeOn = opts.grime > 0;
    gl.uniform1f(loc.grime, grimeOn ? opts.grime : 0);
    if (grimeOn && !detOn) { const o = opts.detailO || [0, 0]; gl.uniform2f(loc.detO, ((o[0] % 256) + 256) % 256, ((o[1] % 256) + 256) % 256); }
    if (detOn) {
      gl.uniform1f(loc.detStr, opts.detail);
      const f = opts.detailFade || [0.8, 2.4], o = opts.detailO || [0, 0];
      gl.uniform2f(loc.detFade, f[0], f[1]);
      gl.uniform2f(loc.detO, ((o[0] % 256) + 256) % 256, ((o[1] % 256) + 256) % 256);
    }
    // ⚠ Every frame, sun or not.
    gl.uniform1f(loc.shadowStr, sun ? opts.sunShadow.str : 0);
    if (sun) {
      gl.uniformMatrix4fv(loc.lightVP, false, mat4f(sunVP(opts)));
      gl.uniform1f(loc.shadowTexel, sun.texel);
      gl.uniform1f(loc.shadowBias, opts.sunShadow.bias);
      const d = opts.sunShadow.sunDir;
      gl.uniform3f(loc.sunDir, d[0], d[1], d[2]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, sun.tex);
      gl.uniform1i(loc.shadowMap, 1);
    }
    // Unit 13: the near cascade, bound on every draw to its map or to nothing, and its switch with it.
    const nearOn = !!(sun && nearFrame);
    gl.uniform1f(loc.shadowNearOn, nearOn ? 1 : 0);
    gl.activeTexture(gl.TEXTURE13);
    gl.bindTexture(gl.TEXTURE_2D, nearOn ? nearFrame.tex : null);
    gl.uniform1i(loc.shadowMapN, 13);
    if (nearOn) {
      gl.uniformMatrix4fv(loc.lightVPN, false, mat4f(nearFrame.vp));
      gl.uniform1f(loc.shadowTexelN, nearFrame.texel);
      gl.uniform1f(loc.shadowBiasN, nearFrame.bias);
    }
    // Unit 11, clear of the light grid's 8 to 10. Written every draw, on or off, for the reason the
    // strength above is; the mirror passes null and so reflects no prop shadow.
    bindPropShadow(gl, loc, 11, prop);
    gl.uniform1f(loc.propWall, prop ? prop.wall : 0);
    // Unit 14, the one the wall had free (0-13 are taken: see the binds above).
    bindCloudShadow(gl, loc, 14, cloudSh, 'wall');
    // ⚠ Every frame, including when the SSAO pass declined; zero is the exact off switch.
    gl.uniform1f(loc.ssaoStr, ssaoTex ? (opts.ssao > 1 ? 1 : opts.ssao) : 0);
    if (ssaoTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, ssaoTex);
      gl.uniform1i(loc.ssao, 2);
      // The backing-store size (device px), since it divides gl_FragCoord.
      gl.uniform2f(loc.viewport, W, H);
    }
    // The cel look (RENDER_TUNE.glToon, glInk), every frame. ⚠ Unit 7, bound every draw (unit 4's reason).
    gl.uniform1f(loc.toon, opts.toon > 0 ? Math.min(1, opts.toon) : 0);
    gl.uniform1f(loc.toonBands, opts.toonBands > 0 ? opts.toonBands : 3);
    gl.uniform1f(loc.inkStr, inkTex ? Math.min(1, opts.ink) : 0);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, inkTex); gl.uniform1i(loc.ink, 7);
    if (inkTex) {
      // Outlines hold to `far`; detail is gone by under half of it.
      const far = opts.inkFar > 0 ? opts.inkFar : 24;
      gl.uniform4f(loc.inkFade, far * 0.15, far * 0.45, far * 0.35, far);
      const ic = cIn(opts.inkCol || cityInkCol(INK_COL));
      gl.uniform3f(loc.inkCol, ic[0], ic[1], ic[2]);
      gl.uniform2f(loc.viewport, W, H);
      if (!into) inkFrame = { tex: inkTex, str: Math.min(1, opts.ink), fade: [far * 0.15, far * 0.45, far * 0.35, far], col: ic, W, H };
    }
    mdOn = opts.multiDraw === 0 ? 0 : 1;
    gl.bindVertexArray(vao);
    // skipMass (plugins/submersible): the eye is under the sea. The clear still runs.
    if (fade) {
      // Depth first, or a dissolving block's back walls show through (no backface cull).
      const runs = fadeRuns(shiftVP(vpA, massShift), opts.hazeNear, opts.hazeFar, opts.massCull > 0);   // the ranges are in the buffer's frame
      gl.colorMask(false, false, false, false);
      drawRuns(runs);
      gl.colorMask(true, true, true, true);
      gl.depthMask(false);
      drawRuns(runs);
      gl.depthMask(true);
    } else if (!opts.skipMass) {
      // RENDER_TUNE.glMassCull: only the tiles whose box reaches the view. See viewRuns.
      // `cullBox` (gl/world.js interiorCut, NDC [x0, x1, y0, y1]): inside a room, the cull's frustum is narrowed to the
      // window's box, so a tile seen only past the walls isn't sent. The draw's own matrix is untouched.
      // `cullFar` (the mirror's reach): the tiles past it ahead of the eye aren't sent
      const cullM = opts.cullFar > 0 ? viewProjMatrix(cam, opts.cssH || H, undefined, opts.cullFar) : vpA;
      const runs = opts.massCull > 0 || opts.cullFar > 0 ? viewRuns(cropVP(shiftVP(cullM, massShift), opts.cullBox)) : null;
      const drawn = runs ? drawRuns(runs) : (gl.drawArrays(gl.TRIANGLES, 0, count), count);
      if (!into) massDrawn = drawn;
    }
    gl.bindVertexArray(null);
    if (sbox) gl.disable(gl.SCISSOR_TEST);
    return count;
  }

  // viewRuns: only the ranges whose box reaches the view of `m` (the buffer's frame), as flat
  // [first, count] pairs, neighbours merged, in a reused array. A box goes only when all of it is
  // past one clip plane, so every triangle in it would have been clipped whole and no pixel changes.
  // The six planes are w ± x, w ± y, w ± z of the column-major matrix, each tested at the box corner
  // furthest along it. The margin is in clip units, so a float32 vertex on a plane is never dropped.
  // ⚠ Never for the sun pass: a caster off the screen still throws a shadow onto it.
  // Near plane first (w + z): from a cockpit most of the window is behind the eye.
  const PLANE_ORDER = [[2, 1], [0, -1], [0, 1], [1, -1], [1, 1], [2, -1]];
  const viewBuf = [], PL = new Float64Array(24);
  function setPlanes(m) {
    let j = 0;
    for (const [r, s] of PLANE_ORDER) {
      PL[j] = m[3] + s * m[r]; PL[j + 1] = m[7] + s * m[4 + r]; PL[j + 2] = m[11] + s * m[8 + r]; PL[j + 3] = m[15] + s * m[12 + r];
      j += 4;
    }
  }
  function boxOff(R) {
    for (let j = 0; j < 24; j += 4) {
      const a = PL[j], b = PL[j + 1], c = PL[j + 2];
      if (PL[j + 3] + (a > 0 ? a * R.x1 : a * R.x0) + (b > 0 ? b * R.y1 : b * R.y0) + (c > 0 ? c * R.z1 : c * R.z0) < -1e-3) return true;
    }
    return false;
  }
  // The ranges' boxes as typed arrays, rebuilt when `ranges` is replaced (every upload replaces it).
  let boxOf = null, BX = null, BA = null, BN = null;
  // The last cull's matrix: the depth prepass and the main pass usually share one, so the second
  // call hands back the first's runs.
  const lastM = new Float64Array(16);
  let lastOf = null;
  function viewRuns(m) {
    const out = viewBuf;
    if (boxOf !== ranges) {
      const n = ranges.length;
      BX = new Float64Array(n * 6); BA = new Int32Array(n); BN = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const R = ranges[i], o = i * 6;
        BX[o] = R.x0; BX[o + 1] = R.x1; BX[o + 2] = R.y0; BX[o + 3] = R.y1; BX[o + 4] = R.z0; BX[o + 5] = R.z1;
        BA[i] = R.at; BN[i] = R.n;
      }
      boxOf = ranges; lastOf = null;
    }
    if (lastOf === ranges) {
      let same = true;
      for (let i = 0; i < 16; i++) if (lastM[i] !== m[i]) { same = false; break; }
      if (same) return out;
    }
    for (let i = 0; i < 16; i++) lastM[i] = m[i];
    lastOf = ranges;
    out.length = 0;
    setPlanes(m);
    const n = BA.length;
    for (let i = 0, o = 0; i < n; i++, o += 6) {
      let off = false;
      for (let j = 0; j < 24; j += 4) {
        const a = PL[j], b = PL[j + 1], c = PL[j + 2];
        if (PL[j + 3] + a * BX[a > 0 ? o + 1 : o] + b * BX[b > 0 ? o + 3 : o + 2] + c * BX[c > 0 ? o + 5 : o + 4] < -1e-3) { off = true; break; }
      }
      if (off) continue;
      const k = out.length, at = BA[i];
      if (k && out[k - 2] + out[k - 1] === at) out[k - 1] += BN[i];
      else out.push(at, BN[i]);
    }
    return out;
  }
  // Draws a run list with the mass VAO bound: one WEBGL_multi_draw call, or a loop without it.
  // Returns the vertices drawn.
  // `mdOn` is RENDER_TUNE.glMultiDraw, set by each draw that takes opts (drawMass).
  let multiDraw, mdOn = 1, mdFirst = null, mdCount = null, massDrawn = 0;
  function drawRuns(runs) {
    const n = runs.length >> 1;
    if (!n) return 0;
    if (multiDraw === undefined) multiDraw = gl.getExtension('WEBGL_multi_draw') || null;
    let v = 0;
    if (multiDraw && mdOn && n > 1) {
      if (!mdFirst || mdFirst.length < n) {
        const cap = Math.max(64, mdFirst ? mdFirst.length * 2 : 0, n);
        mdFirst = new Int32Array(cap); mdCount = new Int32Array(cap);
      }
      for (let i = 0; i < n; i++) { mdFirst[i] = runs[2 * i]; mdCount[i] = runs[2 * i + 1]; v += mdCount[i]; }
      multiDraw.multiDrawArraysWEBGL(gl.TRIANGLES, mdFirst, 0, mdCount, 0, n);
    } else for (let i = 0; i < runs.length; i += 2) { gl.drawArrays(gl.TRIANGLES, runs[i], runs[i + 1]); v += runs[i + 1]; }
    return v;
  }

  // The buildings dissolving at the draw limit (uFadePass), drawn after the floor, sea and roads
  // with `draw`'s camera and options. See docs/reference/glass-notes.md#the-far-dissolve-over-the-ground-render_tuneglhazesplit.
  // fadeRuns: only tiles whose box reaches the band (clip.w is linear, so the corners are exact), as
  // flat [first, count] pairs, neighbours merged, in a reused array. `cull` (glMassCull) also drops
  // the band's tiles outside the view, as viewRuns does.
  const fadeBuf = [];
  function fadeRuns(m, near, far, cull) {
    const out = fadeBuf;
    out.length = 0;
    const a = m[3], b = m[7], c = m[11], d = m[15];
    if (cull) setPlanes(m);
    for (const R of ranges) {
      if (cull && boxOff(R)) continue;
      const ax0 = a * R.x0, ax1 = a * R.x1, by0 = b * R.y0, by1 = b * R.y1, cz0 = c * R.z0, cz1 = c * R.z1;
      const lo = d + (ax0 < ax1 ? ax0 : ax1) + (by0 < by1 ? by0 : by1) + (cz0 < cz1 ? cz0 : cz1);
      const hi = d + (ax0 > ax1 ? ax0 : ax1) + (by0 > by1 ? by0 : by1) + (cz0 > cz1 ? cz0 : cz1);
      if (hi < near - R.jit - 1e-3 || lo > far - R.jit + 1e-3) continue;
      const k = out.length;
      if (k && out[k - 2] + out[k - 1] === R.at) out[k - 1] += R.n;
      else out.push(R.at, R.n);
    }
    return out;
  }
  function drawFade(cam, opts = {}) { return draw(cam, { ...opts, fadePass: 2 }); }

  // The lights, on the same depth buffer. Lazy, like the layers below.
  let sprites = null;
  const spriteLayer = () => (sprites || (sprites = createSpriteLayer(gl)));
  // ⚠ Two heights: the matrix takes the camera's (CSS px), the viewport the canvas's (device px).
  function drawSprites(cam, list, cssH, intensity) {
    // the smoke's sources ride in the lights (gl/smoke.js): the build's are kept, in the window's frame, and drawn by drawSmoke
    if (!REDRAW) smokeRecs = smokeOf(list, (cam && cam.ox) || 0, (cam && cam.oy) || 0);
    if ((!list || !list.length) && !sprites) return 0;
    const L = spriteLayer(), w = windowFrame(cam);
    if (!(REDRAW && upKeep.sprites) && !upThisFrame('sprites', list)) { const sp = splitGroups(list || [], w.ox, w.oy); L.upload(sp.rest, w.ox, w.oy, sp.groups); }
    upKeep.sprites = true;
    // The scene's depth for the lights' soft edge (sprites.js). Null off the float target, and they draw hard-edged.
    const depth = hdr && targetLive && hdr.depthCopy && SOFT_LIGHTS.on ? hdr.depthCopy() : null;
    return L.draw(w.cam, VW(), VH(), cssH, intensity, depth);
  }

  // The chimneys', stacks' and vents' smoke (gl/smoke.js), after the city's signs, which write no depth and would
  // otherwise show through it. Made once, as the fight's effects are.
  let smokeRecs = [], smokeL = null, smokeTried = false, smokeLast = null;   // smokeLast: this frame's draw, for the clouds
  function drawSmoke(cam, cssH, o = {}) {
    smokeLast = null;
    if (!smokeRecs.length || PACKV) return 0;
    if (!smokeL && !smokeTried) {
      smokeTried = true;
      try { smokeL = unhanded(() => createSmokeLayer(gl)); } catch (e) { smokeL = null; console.warn('smoke off:', e && e.message); }
    }
    if (!smokeL) return 0;
    smokeLast = { cam: windowFrame(cam).cam, cssH: cssH || VH(), o };
    return smokeL.draw(smokeLast.cam, smokeLast.cssH, smokeRecs, { ...o, depth: hdr && targetLive && hdr.depthCopy ? hdr.depthCopy() : null });
  }

  // The cloud deck, a second pass over the same depth buffer (gl/clouds.js).
  let clouds = null;
  const cloudLayer = () => (clouds || (clouds = unhanded(() => createCloudLayer(gl))));
  function drawCloudDeck(cam, cards, cssH, opts = {}) {
    if (!cards || !cards.length) return 0;
    const L = cloudLayer();
    if (opts.noise) L.setNoise(opts.noise);
    gl.viewport(0, 0, VW(), VH());
    // ⚠ Colour only: clearing depth puts every cloud in front of every tower.
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    L.upload(cards);
    return L.draw(cam, VW(), VH(), cssH, opts);
  }

  // The deck as a raymarched volume (RENDER_TUNE.glCloudVol; gl/cloudvol.js), replacing the cards.
  let cloudVol = null;
  function drawCloudVolume(cam, vol, cssH, opts = {}) {
    if (!vol || !vol.cells || !vol.cells.length) return 0;
    if (!cloudVol) cloudVol = createCloudVolume(gl);
    const n = cloudVol.draw(cam, VW(), VH(), cssH, vol, { ...opts, fb: hdr ? hdr.drawFbo : null });
    // ⚠ AND THE SMOKE CUT BACK OUT OF IT. The deck goes over the finished picture by the city's depth, and smoke writes
    // none, so on any cloudy day a works' stacks smoked behind the clouds (2026-12-27). Only from under the deck.
    if (n && smokeLast && smokeL && smokeLast.cam.EH < vol.base) {
      if (hdr) gl.bindFramebuffer(gl.FRAMEBUFFER, hdr.drawFbo);
      gl.viewport(0, 0, VW(), VH());
      smokeL.draw(smokeLast.cam, smokeLast.cssH, smokeRecs, { ...smokeLast.o, depth: null, cut: true });
    }
    return n;
  }

  // The Curtain. Lazy.
  let curtain = null;
  const curtainLayer = () => (curtain || (curtain = createCurtainLayer(gl)));
  function drawCurtain(cam, list, cssH, now) {
    lens.curtain = list ? list.length : 0;
    if (!lens.curtain && !(REDRAW && handLens && handLens.curtain)) return 0;
    const L = curtainLayer();
    if (!(REDRAW && upKeep.curtain)) L.upload(list);
    upKeep.curtain = true;
    return L.draw(cam, cssH || VH(), now);
  }

  // The rain in the air in front of you (gl/rain.js), on the same depth buffer and after the city, so the city hides
  // it. Lazy like the others, and never made on a dry day.
  let rain = null;
  function drawRain(cam, cssH, o) {
    if (!(o && o.rate > 0.01) && !rain) return 0;
    return (rain || (rain = createRainLayer(gl))).draw(cam, cssH || VH(), o || {});
  }

  // The snow in the air (gl/snow.js), rain's twin for flakes. Lazy, never made on a day it doesn't snow.
  let snowL = null;
  function drawSnow(cam, cssH, o) {
    if (!(o && o.rate > 0.01) && !snowL) return 0;
    return (snowL || (snowL = createSnowLayer(gl))).draw(cam, VW() / Math.max(1, VH()), cssH || VH(), o || {});
  }

  // The lightning (gl/bolts.js), in the world on the same depth buffer, so the city hides the channel behind it.
  let boltL = null;
  function drawBolts(cam, cssH, list) {
    if (!list || !list.length) return 0;
    return (boltL || (boltL = unhanded(() => createBoltLayer(gl)))).draw(cam, cssH || VH(), list);
  }

  // A fight's blood, smoke, sparks and flashes (gl/fight-fx3d.js), on the same depth buffer, so what's in front hides them.
  // Made once: a layer that fails to build stays off, or every frame of a fight would compile it again.
  let fightFxL = null, fightFxTried = false;
  function drawFightFx(cam, cssH, list, o) {
    if (!list || !list.length) return 0;
    if (!fightFxL && !fightFxTried) {
      fightFxTried = true;
      try { fightFxL = unhanded(() => createFightFxLayer(gl)); } catch (e) { fightFxL = null; console.warn('fight fx off:', e && e.message); }
    }
    return fightFxL ? fightFxL.draw(cam, cssH || VH(), list, o) : 0;
  }

  // The fog in the air, lit by the street (gl/fog-vol.js, RENDER_TUNE.glVolFog): marched against the scene's depth, with
  // the matrix the SSAO prepass kept, so it needs that pass to have run. Lazy, and never made while it's off.
  let fogVol = null, fogTried = false;
  function drawFog(o) {
    if (!(o && o.density > FOG_LEAST) || !fogFrame) return 0;
    // the whole scene's depth where the frame is on the float target (people, cars, the rooms you're in), else the mass's
    const tex = hdr && targetLive && hdr.depthCopy ? hdr.depthCopy() : null;
    const depth = tex ? { tex } : ssao && ssao.depth;
    if (!depth) return 0;
    if (!fogVol && !fogTried) { fogTried = true; try { fogVol = createFogVolLayer(gl); } catch (e) { fogVol = null; console.warn('volumetric fog off:', e && e.message); } }
    if (!fogVol) return 0;
    return fogVol.draw({ ...o, depth, vp: fogFrame.vp, eye: fogFrame.eye });
  }
  // Dust on the wind (gl/dust.js, RENDER_TUNE.dust), marched against the same depth. Lazy: a calm day never builds it.
  let dustL = null, dustTried = false;
  function drawDust(cam, d, cssH, o) {
    const tex = hdr && targetLive && hdr.depthCopy ? hdr.depthCopy() : null, depth = tex ? { tex } : fogFrame && ssao ? ssao.depth : null;
    if (!d || !depth) return 0;
    if (!dustL && !dustTried) { dustTried = true; try { dustL = createDustLayer(gl); } catch (e) { dustL = null; console.warn('dust off:', e && e.message); } }
    return dustL ? dustL.draw(cam, d, cssH || VH(), { ...o, depth }) : 0;
  }
  // The air of the room you're in, where it has a `mood` (gl/room-air.js): lit by the light baked into it. Only from inside
  let airL = null, airTried = false;
  function drawRoomAir() {
    if (!rooms.inside) return 0;
    const rs = rooms.ready.filter((x) => x.r.bake && x.r.bake.mood?.air > 0).map((x) => x.r);
    if (!rs.length) return 0;
    const depth = hdr && targetLive && hdr.depthCopy ? hdr.depthCopy() : null;
    if (!depth) return 0;
    if (!airL && !airTried) { airTried = true; try { airL = createRoomAirLayer(gl); } catch (err) { airL = null; console.warn('room air off:', err && err.message); } }
    return airL ? timerFor(gl)('room:air', () => airL.draw({ depth, vp: rooms.lastVp, o: rooms.lastO, rooms: rs, volOf: rooms.airOf, t: performance.now() / 1000 })) : 0;
  }
  // The haze in a club's air (gl/room-haze.js): the nearest ready room with hazers, marched in its own plan against the
  // whole frame's depth and lit by its lamps as lit this frame. Needs the float target's depth (the rooms are in it); the
  // mass's depth from the occlusion pass hasn't the rooms, so there's no haze without it. Lazy, as the street's fog is.
  let hazeL = null, hazeTried = false;
  function drawRoomHaze(o = {}) {
    if (!rooms || !rooms.ready.length || !rooms.lastVp) return 0;
    let e = null, best = Infinity;
    for (const x of rooms.ready) {
      if (!x.r.haze || !x.r.M) continue;
      // nearest by the room's middle to the window's origin the eye is about (x.r.box: about the window's centre)
      const b = x.r.box, d = b ? Math.hypot((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) : 0;
      if (d < best) { best = d; e = x; }
    }
    if (!e) return o.air > 0 ? drawRoomAir() : 0;
    const tex = hdr && targetLive && hdr.depthCopy ? hdr.depthCopy() : null;
    if (!tex) return 0;
    if (!hazeL && !hazeTried) { hazeTried = true; try { hazeL = createRoomHazeLayer(gl); } catch (err) { hazeL = null; console.warn('room haze off:', err && err.message); } }
    if (!hazeL) return 0;
    const hl = clubHouseLevel(), T = CLUB_DARK.tint, a = CLUB_DARK.amb * 0.3;
    const amb = [a * T[0] * (1 - hl) + 0.12 * hl, a * T[1] * (1 - hl) + 0.12 * hl, a * T[2] * (1 - hl) + 0.12 * hl];
    return hazeL.draw({ depth: { tex }, vp: rooms.lastVp, o: rooms.lastO, room: e.r, lamps: rooms.lampsLive(e.r), amb, t: showClock(), ...o });
  }

  // Signage, on the same depth buffer. Lazy like the others.
  let decals = null;
  const decalLayer = () => (decals || (decals = createDecalLayer(gl)));
  function drawDecals(cam, list, cssH, emitGain = 0, neon = null, lit = null) {
    if ((!list || !list.length) && !decals) return 0;
    const L = decalLayer(), w = windowFrame(cam);
    if (!(REDRAW && upKeep.decals) && !upThisFrame('decals', list)) { const sp = splitGroups(list || [], w.ox, w.oy); L.upload(sp.rest, w.ox, w.oy, sp.groups); }
    upKeep.decals = true;
    const n = L.draw(w.cam, cssH || VH(), emitGain, neon, lit);
    return n + (carShadows ? carDecals.draw(w.cam, cssH || VH(), 0) : 0);
  }
  // ── THE CARS BETWEEN HANDS (RENDER_TUNE.splitCars, glass-120.md "Moving between hands") ──
  // A vehicle's faces are the build's, placed by a matrix; its lamps, its fans (film and strokes) and the shadow under it are
  // this frame's own, so they stay together. `C` is { carAt, lamps, film, strokes, shadows } on a redraw of a posted hand,
  // else null. The shadows have a small decal layer of their own (a texture each, no pages), because the main one holds the
  // build's and goes by its numbers.
  let carDecals = null, carShadows = 0, carFilm = 0;
  function liveCars(C, ox = 0, oy = 0) {
    if (C && C.carAt) { if (shp) shp.moveGroups(C.carAt); if (vsl) vsl.moveGroups(C.carAt); }   // (a rider goes in the world's, their bike in the vehicles')
    const lamps = C && C.lamps, sh = C && C.shadows;
    if (sprites || (lamps && lamps.length)) spriteLayer().live(lamps, ox, oy);
    const film = C && C.film, rings = C && C.strokes;
    carFilm = shp || (film && film.length && solidsReady()) ? solidsLayer().live(film) : 0;
    if (strokes || (rings && rings.length)) strokeLayer().live(rings, ox, oy);
    carShadows = sh ? sh.length : 0;
    if (carShadows) (carDecals || (carDecals = unhanded(() => createDecalLayer(gl, { pages: false })))).upload(sh, ox, oy);
  }
  // What that cost in BINDS, which is the figure that tracks the clock — see the ⚠ in decals.js.
  const decalCost = () => (decals ? { batches: decals.batches, textures: decals.textures, minted: decals.minted } : { batches: 0, textures: 0, minted: 0 });

  // The wires. Lazy.
  let strokes = null;
  const strokeLayer = () => (strokes || (strokes = createStrokeLayer(gl)));
  function drawStrokes(cam, list, cssH, cut = null) {
    if ((!list || !list.length) && !strokes) return 0;
    const L = strokeLayer(), w = windowFrame(cam);
    if (!(REDRAW && upKeep.strokes)) { const sp = splitGroups(list || [], w.ox, w.oy); L.upload(sp.rest, w.ox, w.oy, sp.groups); }
    upKeep.strokes = true;
    return L.draw(w.cam, VW(), VH(), cssH, cut);
  }

  // The rooms inside the buildings near the eye (gl/interiors.js), lazy like the others. `light` is the frame's
  // night (0 day, 1 night) and sun; a room's own lamps arrive on each entry.
  let rooms = null, roomsProg = null, roomAo = null, roomNear = NEAR, glassDof;
  function drawInteriors(cam, list, cssH, light = {}) {
    if ((!list || !list.length) && !rooms) return 0;
    // the layer waits for its program to finish compiling (interiors.js interiorProgram), never the page
    if (!rooms) { roomsProg ||= interiorProgram(gl); if (!roomsProg.ready()) return 0; rooms = unhanded(() => createInteriorLayer(gl, roomsProg.p)); }
    const L = rooms, w = windowFrame(cam);
    roomNear = (cam && cam.near) || NEAR;
    cpuMark('rooms:sync', () => L.sync(list, INTERIOR_TUNE.budget));
    L.inside = !!(list && list.inside);
    const day = 1 - Math.max(0, Math.min(1, light.night || 0)), sd = light.sun && light.sun.dir;
    const el = (light.sun && light.sun.elev) || 0.5, sun = sd ? [sd[0] * day, sd[1] * day, Math.max(0, el) * day] : [0, 0, day];   // dir is flat [x, y]; elev lifts it
    // `target`: the frame's framebuffer and size, so the portals ask the GL for none of it (interiors.js drawPortals)
    return cpuMark('rooms:draw', () => L.draw(w.cam, cssH, w.ox, w.oy, { target: frameTarget(), amb: [0.08 + 0.5 * day, 0.08 + 0.52 * day, 0.1 + 0.55 * day], sun, sunIn: light.roomSun > 0 ? sunThrough(light.sun, light.night) : null, sunCity: [nearFrame, worldSun], figures: roomFigures, ao: roomAo, detail: light.detail || 0, figShadow: light.figShadow || 0 }, list && list.portals));
  }
  // The city past the glass from the worker's six faces (gl/pano.js), lazy. 'room' the room you're in ({ M, front,
  // right }), 'ground' metres down to the street, 'over' true to draw it over whatever the frame drew, its depth
  // cleared (a test of the faces: the world hidden, the rooms then drawn over them).
  let panoL = null;
  const panoLayer = () => panoL || (panoL = createPanoLayer(gl));
  function setPanoFace(i, src, lens, eye) { panoLayer().setFace(i, src, lens, eye); }
  function drawPano(cam, cssH, room, ground = 0, over = false) {
    if (!panoL || !panoL.ready()) return false;
    const w = windowFrame(cam), vp = mat4f(viewProjMatrix(w.cam, cssH));
    if (over) gl.clear(gl.DEPTH_BUFFER_BIT);
    return cpuMark('pano', () => panoL.draw(vp, w.ox, w.oy, room, ground));
  }
  // somebody posed in a room's own frame, drawn in that room by the street's close-up figure (the vat hall's sleepers,
  // gl/interiors.js vatDraw): its layer, its light, its censor's panels (gl/street-hd.js drawRoom)
  const roomFigures = {
    draw: (VP, R, env) => streetHD().drawRoom(VP, R, env),
    censor: (VP, R, eye) => streetHD().censorRoom(VP, R, eye),
    depth: (VP, R) => streetHD().depthRoom(VP, R),
    cats: (VP, list, env) => (catl ? catl.draw(VP, list, env) : false),
  };
  // A cat in a room walked in GLASS (gl/cat-layer.js), made the first time one's asked for and loaded then, not with
  // GLASS: freelook-view.js hands it to the Stage's catDrawer, which uploads the cat's meshes into it.
  let catl = null, catLoading = null;
  const roomCats = () => catl || (catLoading ??= import('./cat-layer.js').then((m) => { catl = m.createCatLayer(gl); }, (e) => { console.warn('[glass] no cats:', e && e.message); }), null);

  // Ground scatter, on the same depth buffer. Lazy like the others.
  let bbs = null;
  const bbLayer = () => (bbs || (bbs = createBillboardLayer(gl)));
  // How many billboard textures the cache holds (an overfull cache looks like corrupted artwork).
  const billboardTextures = () => (bbs ? bbs.textures : 0);
  function drawBillboards(cam, list, cssH, fog, snow, lights, wind) {
    lens.billboards = list ? list.length : 0;
    if (!lens.billboards && !(REDRAW && handLens && handLens.billboards)) return 0;
    const L = bbLayer();
    if (!(REDRAW && upKeep.billboards)) L.upload(list);
    upKeep.billboards = true;
    return L.draw(cam, VW(), VH(), cssH, fog, snow, lights, wind);
  }

  // The puddle reflection, a prepass: binds its own framebuffer and restores null, before `beginTarget`.
  // ⚠ It re-uploads the sprite and decal buffers on purpose, so the main pass never depends on it.
  let mirror = null;
  const mirrorLayer = () => (mirror || (mirror = createMirrorLayer(gl)));
  // The city in the glass. Lazy.
  let skyline = null;
  const skylineLayer = () => (skyline || (skyline = createSkylineStrip(gl)));
  // ⚠ THE MIRROR IS AN EIGHT-BIT BUFFER OF DISPLAY VALUES, whatever the frame's own target is, so
  // every layer drawn into it is told so (colour.js) and told back afterwards.
  function drawMirror(cam, opts = {}) {
    const was = LIN.out;
    LIN.out = 0;
    try { return drawMirrorInto(cam, opts); } finally { LIN.out = was; }
  }
  function drawMirrorInto(cam, opts = {}) {
    const sp = opts.sprites, dc = opts.decals, cl = opts.clouds;
    const split = opts.split !== 0;
    const keepD = REDRAW && upKeep.decals && split && !!decals, keepS = REDRAW && upKeep.sprites && split && !!sprites;
    // ⚠ The rig and the cloud deck count as something to reflect, not only lights and signs.
    if (!(sp && sp.length) && !(dc && dc.length) && !(cl && cl.length) && !solidQuads && !vehQuads && !keepD && !keepS) return null;
    let M;
    try { M = mirrorLayer(); } catch { return null; }
    if (!M.bind(canvas.width, canvas.height, opts.scale)) return null;
    // The water's plane: z = 0 in every frame.
    const mcam = { ...cam, mirrorZ: opts.plane || 0 };
    // ⚠ The mesh is in map-window tiles, so it needs its own mirrored camera (the shifted `camAt`);
    // the plain one slides the reflection by the window offset. Both land on the same pixels.
    const mMassCam = opts.massCam ? { ...opts.massCam, mirrorZ: opts.plane || 0 } : mcam;
    const cssH = opts.cssH || VH();
    try {
      // ⚠ The mass goes first: it writes the depth signs and glows test against.
      // Optional (`glMirrorMass 0`), as the one costly part of this pass.
      const size = M.size;
      if (opts.mass !== 0 && count) {
        timed('mirror:mass', () => draw(mMassCam, { ...(opts.massOpts || {}), intoTarget: size, cssH,
          // ⚠ No shadows, SSAO or bloom in the water: all three describe the unreflected view.
          sunShadow: null, ssao: 0, hdr: 0, cullFar: opts.reach > 0 ? opts.reach : 0 }));
      }
      // The rig, solid, with the mass. ⚠ It takes the mass camera (map-window tiles, like the mesh).
      if (solidQuads || vehQuads || faunaInst || actorInst || clothInst || cloudList.length) timed('mirror:solids', () => drawSolids(mMassCam, cssH, { fog: opts.fog || null, actors: true, noInk: true,
        massCull: opts.cull > 0 || opts.reach > 0 ? 1 : 0, cullFar: opts.reach > 0 ? opts.reach : 0 }));
      // The cloud deck, so the puddle shows sky. ⚠ Plain mirrored camera (the cards are in `cam`'s
      // frame), after the mass, and the canvas's viewport: sizes become NDC offsets, so the half-size
      // buffer's own viewport would double every cloud.
      if (cl && cl.length) {
        const L = cloudLayer(), cs = opts.cloudState || {};
        if (cs.noise) L.setNoise(cs.noise);
        timed('mirror:clouds', () => { L.upload(cl); L.draw(mcam, VW(), VH(), cssH, cs); });
      }
      // Signage, then lights over it, as in the frame.
      // ⚠ SPLIT AS THE MAIN PASS SPLITS THEM (sixty-fps.md, the mirror). Uploaded whole, every kept group of
      // decals and sprites was packed and sent again as stream on every mirror frame, and then the main pass sent
      // its own split: the mirror was the costliest pass on the CPU on Marrow on foot. Handed the same groups,
      // each layer finds them already on the GPU, and only the loose records go up twice. `mirrorSplit` 0 is the old way.
      if (keepD) { const w = windowFrame(mcam); decalLayer().draw(w.cam, cssH); }
      else if (dc && dc.length) {
        const L = decalLayer();
        upKeep.decals = false;
        if (split) { const w = windowFrame(mcam), s = splitGroups(dc, w.ox, w.oy); L.upload(s.rest, w.ox, w.oy, s.groups); L.draw(w.cam, cssH); upNow.decals = { list: dc }; }
        else { L.upload(dc); L.draw(mcam, cssH); }
      }
      // ⚠ Intensity 1, not the emissive gain: this buffer is eight bits and the gain clips to white.
      // ⚠ The canvas's viewport, for the clouds' reason (2·R/viewport is an NDC offset).
      if (keepS) { const w = windowFrame(mcam); spriteLayer().draw(w.cam, VW(), VH(), cssH, 1); }
      else if (sp && sp.length) {
        const L = spriteLayer();
        upKeep.sprites = false;
        if (split) { const w = windowFrame(mcam), s = splitGroups(sp, w.ox, w.oy); L.upload(s.rest, w.ox, w.oy, s.groups); L.draw(w.cam, VW(), VH(), cssH, 1); upNow.sprites = { list: sp }; }
        else { L.upload(sp); L.draw(mcam, VW(), VH(), cssH, 1); }
      }
    } catch (e) {
      // ⚠ Warn once: a throw here looks exactly like a machine that can't do the pass.
      if (!drawMirror._warned) { drawMirror._warned = true; console.warn('[gl] the reflection pass threw — falling back to a road with no image in it', e); }
      M.release(); return null;
    }
    M.release();
    return M.texture;
  }

  // What the reflection buffer holds, for a bench (see peak() in mirror.js).
  const mirrorPeak = (step) => (mirror && mirror.peak ? mirror.peak(step) : null);

  // The road surface. Lazy like the others; a view over open water never compiles it.
  let grd = null;
  const groundLayer = () => (grd || (grd = createGroundLayer(gl)));

  // ── THE VIEW'S HAND-OVER (glass-120.md phase 5 step 5) ──────────────────────────────────────────────────────
  // A view made on a packing GL (gl/stream-tape.js makePackGL) runs the build's half of the world pass: what it
  // uploads is recorded, layer by layer. `hand()` gives all of it as plain data and float arrays (a postMessage
  // clones it and can transfer the arrays); a drawing view's `take(h)` plays it, and then draws as if it had uploaded,
  // as a frame that only redraws does (splitFrame). Layers the build never made are null and left alone.
  function viewHand() {
    const calls = VLOG; if (VLOG) VLOG = [];
    return { calls, mass: massHand(), solidQuads, solids: shp ? shp.hand() : null, vehQuads, vehicles: vsl ? vsl.hand() : null, sprites: sprites ? sprites.hand() : null,
      strokes: strokes ? strokes.hand() : null, ground: grd ? grd.hand() : null, curtain: curtain ? curtain.hand() : null,
      decals: decals ? decals.hand() : null, billboards: bbs ? bbs.hand() : null,
      fauna: fnl ? fnl.hand() : null, faunaInst, cloth: cll ? cll.hand() : null, clothInst, trees: trl ? trl.hand() : null, treeInst,
      // what the drawing side uploads itself, from the build's records (glass-120.md phase 5 step 5): the people, whose
      // bodies and looks are built where they're drawn, the beasts, and the starlings, stepped on the GPU every frame
      actors: actorRecs.slice(), beasts: beastRecs.slice(), insts: instRecs.slice(), smoke: smokeRecs, clouds: solidsClouds && solidsClouds.map(cloudPlain), obst: takeObst(), lens: { ...lens } };
  }
  // the skyline goes as its baked strip, the bytes the build sent its texture
  // A starling cloud as data: its course sampled into a table (murmur.js courseTable), and each bird's wingbeat offset
  // and landing spot (functions over the flock) as arrays, made once per flock and size
  const birdArrs = new Map();
  // ⚠ AND WHERE EACH STANDS ON A LEDGE OR WIRE (`perch.parts`, on a flock down or leaving), seven numbers a bird, once per
  // landing. Posted as the function it was, handPlain refused the whole hand, so while a flock sat on a roost near you no
  // build reached the street's worker at all (2026-12-16).
  const perchArrs = new Map();
  function perchPlain(G, n) {
    const p = G && G.perch;
    if (!p || typeof p.parts !== 'function') return G;
    const k = p.key + ':' + n;
    let a = perchArrs.get(k);
    if (!a) {
      if (perchArrs.size > 64) perchArrs.clear();
      a = new Float32Array(n * 7);
      for (let i = 0; i < n; i++) { const q = p.parts(i); for (let j = 0; j < 7; j++) a[i * 7 + j] = q[j]; }
      perchArrs.set(k, a);
    }
    return { ...G, perch: { ...p, parts: a } };
  }
  // The flocks' height map (rec.obst, about 320 KB) changes only when the map window moves: a hand carries it the
  // first time it's seen (`obst`, by number) and the drawing side keeps it, so the sim's identity test still holds.
  const obstNo = new WeakMap();
  let obstN = 0, obstOut = null;
  const obstKept = new Map();
  function cloudPlain(r) {
    const o = { ...r };
    if (r.obst) {
      let k = obstNo.get(r.obst);
      if (k == null) { obstNo.set(r.obst, k = ++obstN); (obstOut || (obstOut = {}))[k] = r.obst; }
      o.obst = { __obst: k };
    }
    if (typeof r.course === 'function') o.course = courseTable(r.course, r.now);
    if (r.ground) o.ground = perchPlain(r.ground, r.n);
    if (r.hold) o.hold = perchPlain(r.hold, r.n);
    const k = r.key + ':' + r.n;
    let A = birdArrs.get(k);
    if (!A) {
      if (birdArrs.size > 64) birdArrs.clear();
      const beat = new Float32Array(r.n), ground = new Float32Array(r.n * 7).fill(NaN);
      for (let i = 0; i < r.n; i++) {
        if (typeof r.beatOff === 'function') beat[i] = r.beatOff(i);
        const g = typeof r.groundParts === 'function' ? r.groundParts(i) : null;
        if (g) ground.set([g.c, g.sn, g.q, g.s, g.jx, g.jy, g.s2], i * 7);
      }
      birdArrs.set(k, A = { beat: r.beatOff ? beat : null, ground: r.groundParts ? ground : null });
    }
    o.beatOff = A.beat; o.groundParts = A.ground;
    return o;
  }
  function pickActors() {
    if (actorRecs.length || shd) streetHD().pick(actorRecs);
    const crowdRecs = actorRecs.some((r) => r.self && r.o?.hd?.outline) ? actorRecs.filter((r) => !(r.self && r.o?.hd?.outline)) : actorRecs;
    actorInst = (crowdRecs.length || acl) ? actorLayer().upload(crowdRecs) : 0;
  }
  // ── THE PEOPLE BETWEEN HANDS (RENDER_TUNE.splitLive, glass-120.md "Moving between hands") ──
  // A hand's people stand where they were when its build began, and it's drawn for as many frames as the next one takes,
  // so they moved in steps of the build's rate, 10 to 30 a second, in a street drawn at 60 or more; and the camera
  // walked out of your own body. Here each person is carried on from their last two hands: the way and the rate they
  // were going, their step's phase and their turn with it, for LIVE.ahead ms at the most. Where a new hand puts them a
  // little off from that, the difference is eased away instead of jumped. Your own body is this frame's, whole.
  // Somebody seen once, or who has gone further in one hand than anybody walks, stands where the hand says.
  // The close-up figure's legs stride by `walked` and its idles play by `hdPh`, so those go on too (2026-12-26): a
  // SPECTER officer slid along a beat with their legs stepping at the build's rate.
  // ⚠ A view whose builds are held while the eye is still (RENDER_TUNE.footStillMs) sends `ahead` longer by the hold: its
  // newest hand is up to 300 ms old as the next lands, and at 180 the walkers stood still for a few frames in 1 in 25.
  const LIVE = { ahead: 180, ease: 70, jump: 0.35 };
  const liveWas = new Map();   // look id -> their last hand: where, when, and how fast
  let tookActors = false, liveAt = 0, liveWc = null;
  const wrapPi = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI, wrap1 = (p) => p - Math.round(p);
  function liveActors({ self, at, now, wc = null, ahead = LIVE.ahead }) {
    if (tookActors && at && at !== liveAt) {
      const seen = new Set();
      // the window they're placed in may have moved on since their last hand
      const wx = wc && liveWc ? wc[0] - liveWc[0] : 0, wy = wc && liveWc ? wc[1] - liveWc[1] : 0;
      liveWc = wc;
      if (wx || wy) for (const w of liveWas.values()) { w.x -= wx; w.y -= wy; if (w.sx !== undefined) { w.sx -= wx; w.sy -= wy; } }
      for (const r of actorRecs) {
        const id = !r.self && !r.rag && !r.limb && r.o?.hd?.id;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const w = liveWas.get(id), q = { r, at, x: r.x, y: r.y, z: r.z || 0, hd: r.hd || 0, ph: r.ph || 0, clip: r.clip, vx: 0, vy: 0, vz: 0, vhd: 0, vph: 0, ex: 0, ey: 0, ez: 0, ehd: 0,
          // the close-up figure's own: how far they've walked, which its legs stride by, and its clip's phase
          wk: r.walked, hdc: r.hdClip || null, hdp: r.hdPh || 0, vwk: 0, vhp: 0, ewk: 0, cap: ahead };
        q.hop = hopCarry(w?.hop, r, now);
        const dt = w ? at - w.at : 0;
        if (dt > 4 && dt < 600) {
          q.cap = aheadFor(ahead, dt);   // builds this far apart: the next hand may be this late
          const dx = q.x - w.x, dy = q.y - w.y;
          if (Math.hypot(dx, dy) < LIVE.jump) {
            q.vx = dx / dt; q.vy = dy / dt; q.vz = q.hop || w.hop ? 0 : (q.z - w.z) / dt; q.vhd = wrapPi(q.hd - w.hd) / dt;
            // (a clip that plays once is never wound back, and holds at its end below)
            if (q.clip === w.clip) q.vph = r.once ? Math.max(0, q.ph - w.ph) / dt : wrap1(q.ph - w.ph) / dt;
            if (q.hdc && q.hdc === w.hdc) q.vhp = wrap1(q.hdp - w.hdp) / dt;
            if (q.wk != null && w.wk != null && q.wk >= w.wk) q.vwk = (q.wk - w.wk) / dt;
            // what was on screen for them last frame, against where this hand would put them now
            const a = Math.min(q.cap, Math.max(0, now - at));
            if (w.sx !== undefined) { q.ex = w.sx - (q.x + q.vx * a); q.ey = w.sy - (q.y + q.vy * a); q.ez = w.sz - (q.z + q.vz * a); q.ehd = wrapPi(w.shd - (q.hd + q.vhd * a)); }
            if (w.swk !== undefined) q.ewk = w.swk - (q.wk + q.vwk * a);
            if (Math.hypot(q.ex, q.ey) > 0.1) q.ex = q.ey = q.ez = q.ehd = q.ewk = 0;
          }
        }
        q.t0 = now;
        liveWas.set(id, q);
      }
      for (const id of liveWas.keys()) if (!seen.has(id)) liveWas.delete(id);
      liveAt = at;
    }
    tookActors = false;
    for (const q of liveWas.values()) {
      const r = q.r, a = Math.min(q.cap, Math.max(0, now - q.at)), e = Math.exp(-Math.max(0, now - q.t0) / LIVE.ease);
      r.x = q.sx = q.x + q.vx * a + q.ex * e; r.y = q.sy = q.y + q.vy * a + q.ey * e; r.z = q.sz = q.z + q.vz * a + q.ez * e;
      r.hd = q.shd = q.hd + q.vhd * a + q.ehd * e;
      const ph = q.ph + q.vph * a; r.ph = r.once ? Math.min(0.999, ph) : ph - Math.floor(ph);
      if (q.wk != null) r.walked = q.swk = q.wk + q.vwk * a + q.ewk * e;
      // (somebody going down or getting up once: held at its end like the crowd's, or they stood up for a frame)
      if (q.hdc) { const hp = q.hdp + q.vhp * a; r.hdPh = r.once ? Math.min(0.999, Math.max(0, hp)) : hp - Math.floor(hp); }
      // ⚠ a jump is never carried on in a straight line: it's worked out for this frame
      if (q.hop) { q.hop.done = hopDraw(r, now, q.hop.h, q.clip, q.hdc); q.sz = r.z; }
    }
    if (self !== undefined) {
      const i = actorRecs.findIndex((r) => r.self), was = actorRecs[i];
      if (!self) { if (i >= 0) actorRecs.splice(i, 1); }
      // (the light on you is the build's, and so is a blow of yours, aimed at where it drew who you hit)
      else if (was) actorRecs[i] = { ...self, lum: was.lum, nl: was.nl, lx: was.lx, ly: was.ly, ...(was.strike && !self.strike ? { strike: was.strike } : {}) };
      else actorRecs.push(self);
    }
    if (actorRecs.length || shd) pickActors();
  }
  // ── AND EVERYTHING ELSE THAT MOVES (gl/live-movers.js): birds, hounds, enemies that are beasts or machines, the
  // WARDEN cameras, and the starlings' clocks for stepClouds. The same `people` the page gives liveActors.
  let movers = null, tookMovers = false, moversAt = 0, moversGap = 0, cloudLive = null, liveLast = 0;
  function liveMovers({ at, now, wc, ahead = LIVE.ahead }) {
    const fresh = tookMovers && at && at !== moversAt;
    if (fresh) { moversGap = moversAt ? at - moversAt : 0; moversAt = at; }
    tookMovers = false;
    if (!moversAt) return;
    const n = instRecs.length;
    if (n || beastRecs.length || movers) (movers ||= createLiveMovers()).step({ insts: instRecs, beasts: beastRecs, fresh, at: moversAt, now, wc, ahead });
    if (n) faunaInst = cpuMark('live:fauna', () => faunaLayer().upload(instRecs));
    cloudLive = { ms: (r) => Math.min(aheadFor(ahead, moversGap), Math.max(0, now - (r.at || moversAt))), dt: liveLast ? now - liveLast : 16 };
    liveLast = now;
    if (trace) {
      const put = (k, id, r) => trace.out.push([trace.n, now, k, id, +r.x.toFixed(5) + wc[0], +r.y.toFixed(5) + wc[1], fresh ? 1 : 0, r.walked ?? r.hd?.a?.u ?? null]);
      for (const r of instRecs) put('bird', r.id, r);
      for (const r of beastRecs) put('beast', r.who, r);
      for (const r of actorRecs) if (!r.self) put('person', r.o?.hd?.id, r);
      for (const r of solidsClouds || []) { const c = cloudAt(r, cloudLive.ms(r), cloudLive.dt); put('flock', r.key, { x: c.cx, y: c.cy, walked: c.now }); }
      if (--trace.n <= 0) { trace.res(trace.out); trace = null; }
    }
  }
  // Where everything that moves was drawn over the next `n` frames, from the console of a street on foot:
  // `await __glassWorker.call('__liveTrace', 120)`, rows of [frames left, ms, kind, id, x, y, first frame of a hand, stride].
  let trace = null;
  if (typeof globalThis !== 'undefined') globalThis.__liveTrace = (n = 120) => new Promise((res) => { trace = { n, out: [], res }; });
  function takeObst() { const o = obstOut; obstOut = null; return o; }
  const VCALL = { setAtlas, setMatPage, setNightPage, setSurfPage, setAtlasLayers, skyBytes: (b) => skylineLayer().put(b) };
  function viewTake(h) {
    // each piece under its own name, so a bench (core/callcount.js) can say what a hand uploads by layer
    if (h.calls) cpuMark('take:calls', () => { for (const [k, a] of h.calls) VCALL[k](...a); });
    cpuMark('take:mass', () => massTake(h.mass));
    if (h.solids) cpuMark('take:solids', () => solidsLayer().take(h.solids));
    if (h.vehicles) cpuMark('take:vehicles', () => vehLayer().take(h.vehicles));
    if (h.sprites) cpuMark('take:sprites', () => spriteLayer().take(h.sprites));
    smokeRecs = h.smoke || [];
    if (h.strokes) cpuMark('take:strokes', () => strokeLayer().take(h.strokes));
    if (h.ground) cpuMark('take:ground', () => groundLayer().take(h.ground));
    if (h.curtain) cpuMark('take:curtain', () => curtainLayer().take(h.curtain));
    // decals first: the build's texture work is one log on its GL, and the first hand to drain it carries it all
    if (h.decals) cpuMark('take:decals', () => decalLayer().take(h.decals));
    if (h.billboards) cpuMark('take:billboards', () => bbLayer().take(h.billboards));
    solidQuads = h.solidQuads;
    vehQuads = h.vehicles ? h.vehQuads || 0 : 0;
    if (h.fauna) cpuMark('take:fauna', () => faunaLayer().take(h.fauna));
    faunaInst = h.faunaInst || 0;
    if (h.cloth) cpuMark('take:cloth', () => clothLayer().take(h.cloth));
    clothInst = h.clothInst || 0;
    if (h.trees && !treeDead) cpuMark('take:trees', () => treeLayer().take(h.trees));
    treeInst = treeDead ? 0 : h.treeInst || 0;
    if (h.actors) {
      actorRecs.length = 0; for (const r of h.actors) actorRecs.push(r);
      beastRecs.length = 0; for (const r of h.beasts) beastRecs.push(r);
      instRecs.length = 0; for (const r of h.insts || []) instRecs.push(r);
      pickActors();
      tookActors = tookMovers = true;
    }
    if (h.obst) for (const k in h.obst) { obstKept.set(+k, h.obst[k]); if (obstKept.size > 4) obstKept.delete(obstKept.keys().next().value); }
    if (h.clouds) for (const c of h.clouds) if (c.obst && c.obst.__obst != null) c.obst = obstKept.get(c.obst.__obst) || null;
    if (h.clouds !== undefined) solidsClouds = h.clouds;
    // the hand is the build's main upload, so the redraws after it keep it as they keep a build's own
    for (const k in upKeep) upKeep[k] = true;
    handLens = h.lens || null;
  }
  // The frame's painted sky as a 256x128 texture (`captureSkyStrip`), re-uploaded every frame.
  // ⚠ Set flip off explicitly: UNPACK_FLIP_Y_WEBGL is context-global, and a flipped sky still looks
  // like a smooth gradient. ⚠ CLAMP_TO_EDGE: grazing pixels sample at v = 1.0 exactly.
  let skyStripTex = null, skyStripSrc = null, skyStripVer = -1;
  function uploadSkyStrip(src) {
    if (!src) return null;
    if (typeof WebGLTexture === 'function' && src instanceof WebGLTexture) return src;   // already on the GPU: taken from a sky held in GL (gl/sky-strip.js)
    if (!skyStripTex) {
      skyStripTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, skyStripTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    // the same strip as last time (windshield.js keeps it while the view holds still, `ver`): not sent again
    if (src === skyStripSrc && src.ver != null && src.ver === skyStripVer) return skyStripTex;
    try {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, skyStripTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      skyStripSrc = src; skyStripVer = src.ver ?? -1;
    } catch { return null; }   // a tainted or zero-sized source is a road with a gradient in it, not a dead frame
    return skyStripTex;
  }
  // Mount Cinder up close (gl/volcano.js): the cone, its lava, its column and the cloaked camp.
  let vlc = null, vlcProg = null;
  function drawVolcano(cam, v, cssH, opts) {
    if (!v) return 0;
    if (!vlc) { if (!(vlcProg ||= volcanoPrograms(gl)).ready()) return 0; vlc = createVolcanoLayer(gl, vlcProg); }
    return vlc.draw(cam, v, cssH || VH(), opts);
  }
  // The shell over a cloaked camp (gl/cloak.js). Late, like the mountain: nothing waits for it.
  let clk = null, clkProg = null;
  function drawCloak(cam, f, cssH) {
    if (!f) return 0;
    if (!clk) { if (!(clkProg ||= cloakProgram(gl)).ready()) return 0; clk = createCloakLayer(gl, clkProg.p); }
    return clk.draw(cam, cssH || VH(), f);
  }
  // What stands at the water's edge (gl/shore-kit.js): coping and fenders, reeds, boulders.
  let shk = null;
  function drawShoreKit(cam, d, cssH, opts) { return d ? (shk || (shk = createShoreKitLayer(gl))).draw(cam, d, cssH || VH(), opts) : 0; }
  // What grows and lies on open ground near the eye (gl/ground-kit.js). It reads the floor's tables and the city's sun maps.
  let gkt = null;
  function drawGroundKit(cam, s, cssH, opts) {
    return s && s.groundKit ? (gkt || (gkt = createGroundKitLayer(gl))).draw(cam, s.groundKit, s, cssH || VH(), { ...opts, lut: flr && flr.lut, prop: propFrame, fig: figFrame, sun: worldSun, sunN: nearFrame }) : 0;
  }
  // What the wind moves (gl/drift.js): tumbleweeds, dust sheets, dust devils.
  let dft = null;
  function drawDrift(cam, d, cssH, opts) { return d && d.n ? (dft || (dft = createDriftLayer(gl))).draw(cam, d, cssH || VH(), opts) : 0; }
  // The buildings' shadows on the ground off the city's sun maps (gl/ground-sun.js), over the road and its paint. While it
  // draws, drawGround leaves out the hulls it stands in for.
  let gsn = null;
  const sunOnGround = (k) => !!(k > 0 && worldSun && worldSun.tex && flr && flr.lut);
  function drawGroundSun(cam, s, cssH, opts) {
    return s && sunOnGround(s.sunGround) ? (gsn || (gsn = createGroundSunLayer(gl))).draw(cam, s.sunGround, s, cssH || VH(), { ...opts, lut: flr.lut, prop: propFrame, fig: figFrame, sun: worldSun, sunN: nearFrame, box: boundsInWindow() }) : 0;
  }
  function drawGround(cam, quads, cssH, opts) {
    lens.ground = quads ? quads.length : 0;
    if (!lens.ground && !(REDRAW && handLens && handLens.ground)) return 0;
    const L = groundLayer();
    // a frame that only redraws (splitFrame) draws the build's upload
    if (!(REDRAW && upKeep.ground)) L.upload(quads);
    upKeep.ground = true;
    if (opts) { opts.skyTex = uploadSkyStrip(opts.skyStrip); opts.prop = propFrame; opts.fig = figFrame; opts.lamp = lampFrame; opts.noHulls = sunOnGround(opts.sunGround); }
    return L.draw(cam, cssH || VH(), opts);
  }

  // The vehicle you're in. ⚠ Uploaded once before the mirror prepass, drawn twice.
  let shp = null, shpProg = null;
  let arenaPage = 0;
  const solidsLayer = () => { if (!shp) { shp = createSolidsLayer(gl); shp.setPage(arenaPage); } return shp; };
  // the solids' kept-group arena in pages of this many MB (RENDER_TUNE.glArenaPage; gl/solids.js setPage), 0 one buffer
  function setArenaPage(mb) { arenaPage = mb > 0 ? +mb : 0; if (shp) shp.setPage(arenaPage); if (vsl) vsl.setPage(arenaPage); }
  // true once the layer exists; until its program has compiled (solids.js solidsProgram) the street's solids draw nothing
  const solidsReady = () => !!(shp || ((shpProg ||= solidsProgram(gl)).ready() && (shp = createSolidsLayer(gl, {}, shpProg.p))));
  // asked for and still compiling, so what it draws is missing from this frame (cockpit.js seatDrawn); asks nothing itself
  const layersComing = () => !!((shpProg && !shp) || (vslProg && !vsl));
  let solidQuads = 0;
  // ── EVERY OTHER VEHICLE, IN THE VEHICLES' PROGRAM ── the world's has no paint finishes and no surface textures (solids.js,
  // the three programs), so a record marked `veh` goes here: a contact's kept group whole (its matrix with it, liveCars),
  // and what's streamed one by one. Same class of layer, so the hand-over, the ink's depth and the cull are the same calls.
  let vsl = null, vslProg = null, vehQuads = 0;
  const vehLayer = () => { if (!vsl) { vsl = createSolidsLayer(gl, { vehicle: true }); vsl.setPage(arenaPage); } return vsl; };
  const vehReady = () => { if (vsl) return true; if (!(vslProg ||= solidsProgram(gl, { vehicle: true })).ready()) return false; vsl = createSolidsLayer(gl, { vehicle: true }, vslProg.p); vsl.setPage(arenaPage); return true; };
  // A kept group is a vehicle's when any record in it is. Looked through once per array.
  const vehGroup = new WeakMap();
  const isVehGroup = (recs) => { let v = vehGroup.get(recs); if (v === undefined) { v = recs.some((r) => r.veh === 1); vehGroup.set(recs, v); } return v; };
  // Rig and shed share one buffer; the counts come back separately so a diagnostic can tell them apart.
  // Birds may arrive in the same list as instance records (`.inst`, gl/fauna.js), split out here.
  let fnl = null;
  const faunaLayer = () => (fnl || (fnl = createFaunaLayer(gl)));
  let faunaInst = 0;
  const instRecs = [];
  // People the same way (`.actor`, gl/actors.js).
  let acl = null;
  const actorLayer = () => (acl || (acl = unhanded(() => createActorLayer(gl))));
  let actorInst = 0;
  const actorRecs = [];
  // The park trees near the eye (gl/park-trees.js): records with 'tree' set, split out of the bay list here.
  let trl = null, treeInst = 0, treeDead = false;
  const treeLayer = () => (trl || (trl = createParkTreeLayer(gl)));
  const treeRecs = [];
  // The nearest of them drawn close up, as the Room Stage draws people (gl/street-hd.js).
  let shd = null;
  const streetHD = () => (shd || (shd = createStreetHD(gl)));
  // Enemies that are beasts or machines (`.beast`, windshield.js drawStreetFoes), drawn beside the people (gl/street-beasts.js).
  let sbl = null;
  const streetBeasts = () => (sbl || (sbl = createStreetBeasts(gl)));
  const beastRecs = [];
  // Cloth the same way (`.cloth`, gl/cloth.js).
  let cll = null;
  const clothLayer = () => (cll || (cll = createClothLayer(gl)));
  let clothInst = 0;
  // The main pass's ink lines, for the cloth to draw on itself as the walls do (null: none).
  let inkFrame = null;
  const clothRecs = [];
  // ⚠ A murmuration is one record (`.cloud`), stepped here because this call precedes both passes.
  let mg = null;
  const murmurGPU = () => (mg || (mg = createMurmurGPU(gl)));
  const cloudList = [];
  // A frame that only redraws (RENDER_TUNE.splitFrame, glass-120.md phase 5 step 3) is handed the lists the build
  // before it sent, untouched, so each layer keeps what it has on the GPU. `upKeep` says a layer's last upload was
  // the frame's own main one: the mirror sends its own decals and sprites through the same layers and clears it.
  // The starling clouds still step every frame: they're stepped on the GPU from the clock.
  let REDRAW = false, solidsClouds = null;
  const upKeep = { sprites: false, decals: false, strokes: false, ground: false, curtain: false, billboards: false };
  // How long the lists were that the three layers drawing nothing from an empty list were last handed (`lens`), and
  // on a scene drawn from hands, how long the build's were (`handLens`): its own lists may be empty while the layer
  // draws the build's upload (glass-120.md phase 5 step 5).
  const lens = { ground: 0, curtain: 0, billboards: 0 };
  let handLens = null;
  function splitFrame(kind) { REDRAW = kind === 'redraw'; if (kind === undefined) upNow.sprites = upNow.decals = null; }
  // The mirror sends the frame's decals and sprites with the main pass's own window frame, so what it sent is what
  // the main pass would send: the main pass doesn't send the same list again in the same frame (`upNow`). And on a
  // redraw the mirror draws what the layer kept, as the main pass does, rather than send the build's list again.
  // (cleared at each end and start of a pass with no frame kind, so it never outlives the pass that set it)
  const upNow = { sprites: null, decals: null };
  const upThisFrame = (k, list) => !!(upNow[k] && upNow[k].list === list);
  function stepClouds(clouds) {
    cloudList.length = 0;
    if (clouds.length) {
      const done = murmurGPU().stepAll(clouds, { w: VW(), h: VH() });
      for (let i = 0; i < clouds.length; i++) {
        const st = done[i] && mg.state(clouds[i].key);
        if (st) cloudList.push({ rec: clouds[i], st });
      }
    }
    if (mg && clouds.length) mg.sweep(clouds[0].now);
  }
  function uploadSolids(lists) {
    if (REDRAW && solidsClouds) { const c = cloudLive; cloudLive = null; stepClouds(c ? solidsClouds.map((r) => cloudAt(r, c.ms(r), c.dt)) : solidsClouds); return solidQuads; }
    const all = [], veh = [], vGroups = [], vGroupA = [], vGroupX = [];
    let carEnv = null;
    instRecs.length = 0;
    actorRecs.length = 0;
    treeRecs.length = 0;
    beastRecs.length = 0;
    clothRecs.length = 0;
    cloudList.length = 0;
    const clouds = [], groups = [], groupA = [], groupX = [];   // groupX: each group's placement matrix (bayGroup's xf) or null   // groupA: each group's alpha (bayGroup's ka), 1 for most
    let kitFade = null, wc = null, treeWind = null;
    // Whole arrays that never went through the list: the street kit's tiles (BAY_SINK.sets), and the
    // copies of the ones in the haze band (.fades), whose alpha changes and so go down the stream.
    for (const l of lists) if (l && (l.sets || l.fades)) {
      if (l.menv) all.menv = l.menv;
      if (l.metalEnv) all.metalEnv = l.metalEnv;   // the sky for metals kept in groups (windshield.js markMetalKeep)
      if (l.wc) wc = l.wc;
      if (l.sets) for (const s of l.sets) { groups.push(s); groupA.push(1); groupX.push(null); }
      if (l.kitFade) kitFade = { n: groups.length, v: l.kitFade };
      if (l.fades) for (let i = 0; i < l.fades.length; i++) all.push(l.fades[i]);
    }
    // (a list with groups and no loose record is a ship on open sea with nothing else in view, and still has to be drawn)
    for (const l of lists) if (l && (l.length || l.groups?.length)) {
      // The marks' frame (marksGPU) rides on the list, once, for the solids layer's uniforms.
      if (l.menv) all.menv = l.menv;
      if (l.metalEnv) all.metalEnv = l.metalEnv;
      if (l.treeWind) treeWind = l.treeWind;
      // And the window's centre the retained groups are kept about (retainWorld).
      if (l.wc) wc = l.wc;
      // A retained group (bayGroup) goes over whole; see splitGroups.
      const G = l.groups;
      let gi = 0;
      // ⚠ A GROUP MARKED `out` HAS NO RECORDS IN THE LIST (windshield.js bayGroup): it stands before l[at], and
      // `at` can be l.length, so the walk goes one past the end for them. An inline group is found by its records.
      for (let i = 0; i <= l.length; i++) {
        while (G && gi < G.length && G[gi].at < i) gi++;
        let took = false;
        while (G && gi < G.length && G[gi].at === i) {
          const g = G[gi++], recs = g.recs, n = recs.length;
          const V = n && isVehGroup(recs), GR = V ? vGroups : groups, GA = V ? vGroupA : groupA, GX = V ? vGroupX : groupX;
          if (g.out) { if (n) { GR.push(recs); GA.push(g.ka ?? 1); GX.push(g.xf || null); } continue; }
          if (n && i + n <= l.length && l[i] === recs[0] && l[i + n - 1] === recs[n - 1]) { GR.push(recs); GA.push(g.ka ?? 1); GX.push(g.xf || null); i += n - 1; took = true; break; }
        }
        if (took || i === l.length) continue;
        const q = l[i];
        if (q.cloud) clouds.push(q);
        else if (q.beast) beastRecs.push(q);
        else if (q.actor) actorRecs.push(q);
        else if (q.tree) treeRecs.push(q);
        else if (q.cloth) clothRecs.push(q);
        else if (q.veh === 1) { veh.push(q); if (q.env && q.m) carEnv = q.env; }
        else (q.inst ? instRecs : all).push(q);      }
    }
    // every cloud of the frame stepped under one save of the GL state, not one each
    stepClouds(clouds);
    solidsClouds = clouds;
    // `globalThis.__solidsTally = {}` in the console sums what each frame hands the layers, to find which grows
    const T = globalThis.__solidsTally;
    if (T) {
      T.frames = (T.frames || 0) + 1; T.loose = (T.loose || 0) + all.length; T.groups = (T.groups || 0) + groups.length;
      let gr = 0; for (const g of groups) gr += g.length || 0; T.groupRecs = (T.groupRecs || 0) + gr;
      T.inst = (T.inst || 0) + instRecs.length; T.actors = (T.actors || 0) + actorRecs.length; T.cloth = (T.cloth || 0) + clothRecs.length;
      // `__solidsTally = { sig: {} }`: the loose records by their keys, which says which drawer made them
      if (T.sig) for (const q of all) { const k = Object.keys(q).sort().join(','); T.sig[k] = (T.sig[k] || 0) + 1; }
      // `__solidsTally = { who: {} }` with `globalThis.__whoOrigin`, a WeakMap a harness fills with where each record was
      // first pushed: the loose records by their maker
      if (T.who && globalThis.__whoOrigin) for (const q of all) { const k = globalThis.__whoOrigin.get(q) || '?'; T.who[k] = (T.who[k] || 0) + 1; }
      // `__solidsTally = { lists: {} }`: the loose records by which list they came from (its index, `o` when its groups
      // stand out of line), and each list's inline groups that weren't found where they say they stand (`miss`)
      if (T.lists) {
        const S = new Set(all);
        lists.forEach((l, li) => {
          if (!l || !l.length) return;
          let c = 0; for (const q of l) if (S.has(q)) c++;
          const k = li + (l.out ? 'o' : '') + (l.groups ? 'g' : '');
          T.lists[k] = (T.lists[k] || 0) + c;
          if (l.groups) for (const g of l.groups) if (!g.out && g.recs.length && !(l[g.at] === g.recs[0] && l[g.at + g.recs.length - 1] === g.recs[g.recs.length - 1])) { T.lists['miss' + li] = (T.lists['miss' + li] || 0) + g.recs.length; }
        });
      }
      // `__solidsTally = { dist: {} }`: the loose records by how far their first point is from the window's centre, in tiles
      if (T.dist) for (const q of all) { const p = q.p && q.p[0]; if (!p) continue; const d = Math.floor(Math.hypot(p[0], p[1]) / 4) * 4; const k = (q.film ? 'film ' : q.m0 !== undefined ? 'metal ' : 'other ') + d; T.dist[k] = (T.dist[k] || 0) + 1; }
    }
    // ⚠ ONE SKY FOR BOTH. A layer takes its sun and sky from the metals it streams, and the cel bands on everything else read
    // that sun, so each list carries the other's: a street whose only metal was a truck went flat when the truck left it.
    veh.metalEnv = all.metalEnv || carEnv;
    if (!all.metalEnv) all.metalEnv = carEnv;
    if (!veh.metalEnv) for (const q of all) if (q.env && q.m) { veh.metalEnv = q.env; break; }
    vehQuads = (veh.length || vGroups.length || vsl) && vehReady() ? cpuMark('solids:vehicles', () => vehLayer().upload(veh, null, null, null, null, vGroups, null, wc, vGroupA, vGroupX)) : 0;
    solidQuads = (all.length || groups.length || shp) && solidsReady() ? cpuMark('solids:solids', () => solidsLayer().upload(all, null, null, null, null, groups, kitFade, wc, groupA, groupX)) : 0;
    faunaInst = (instRecs.length || fnl) ? cpuMark('solids:fauna', () => faunaLayer().upload(instRecs)) : 0;
    // who's drawn close up is marked (r.hd) before the crowd uploads, so it can leave them out
    // ⚠ NOT ON A PACKING GL: the hand carries the records and the drawing side picks and uploads them itself (viewTake).
    // Doing it here too built every passer-by's figure and outfit a second time on the build worker, for nobody
    if (PACKV) actorInst = 0;
    else {
    for (const r of actorRecs) if (r.hop) hopDraw(r, (performance.timeOrigin || 0) + performance.now());
    if (actorRecs.length || shd) cpuMark('solids:hd', () => streetHD().pick(actorRecs));
    // you as a wireframe (a room's self_look 'outline', the In Between) are never the crowd's body: it can't draw the
    // wire, and stood in for you textured while the close-up figure's shader compiled (David, 2026-12-01)
    const crowdRecs = actorRecs.some((r) => r.self && r.o?.hd?.outline) ? actorRecs.filter((r) => !(r.self && r.o?.hd?.outline)) : actorRecs;
    actorInst = (crowdRecs.length || acl) ? cpuMark('solids:actors', () => actorLayer().upload(crowdRecs)) : 0;
    }
    clothInst = (clothRecs.length || cll) ? cpuMark('solids:cloth', () => clothLayer().upload(clothRecs)) : 0;
    // ⚠ A failed compile turns the trees off for this context, as the ship's ink does; windshield.js then
    // never hears of it, so the tiles near you show no tree. Said once, in the console.
    if (!treeDead && (treeRecs.length || trl)) {
      try { treeInst = cpuMark('solids:trees', () => treeLayer().upload(treeRecs, treeWind)); }
      catch (e) { treeDead = true; treeInst = 0; console.warn('park trees off:', e.message); }
    }
    return solidQuads + vehQuads;
  }
  // The own ship, in its own frame: local points (`mp`) plus one placement matrix, so only moved
  // faces re-upload. `ship` is the normal matrix and sun term (solids.js).
  let shpOwn = null, ownQuads = 0;
  // On the other vehicles' program (every uniform is set on each draw), so the same sources aren't compiled twice side by side.
  const ownLayer = () => (shpOwn || (shpOwn = unhanded(() => createSolidsLayer(gl, { vehicle: true }, (vslProg ||= solidsProgram(gl, { vehicle: true })).p || null))));
  // The comic look's lines on the own ship (gl/vehicle-ink.js), only while it's on. ⚠ A failed
  // compile turns the lines off for this context rather than taking GLASS 2 down with it.
  let shpInk = null, inkDead = false, ownModelM = null;
  function uploadShip(list, model, ship) {
    ownQuads = list && list.length && model ? ownLayer().upload(list, model, null, null, ship) : 0;
    ownModelM = ownQuads ? model : null;
    if (!inkDead && comicOn()) {
      try { (shpInk || (shpInk = unhanded(() => createVehicleInkLayer(gl)))).upload(ownQuads ? list : null, model, ship); }
      catch (e) { inkDead = true; console.warn('vehicle ink off:', e.message); }
    }
    return ownQuads;
  }
  // This frame's (world.js, off the floor's state), before anything draws: the mirror's pass shows the street too.
  let lampGround = null;
  function setLampGround(L) { lampGround = L || null; }
  function drawSolids(cam, cssH, opts) {
    let n = 0;
    opts = opts || {};
    // inside with no way out in view (gl/world.js BLIND) there's no street to draw
    if (opts.blind && !ownQuads) return 0;
    opts.lightGrid = bindWallGrid;
    // the city's sun map, for the street kit and the marks (gl/solids.js kitSunVis); null when the sun pass didn't run
    if (opts.kitSun === undefined) opts.kitSun = worldSun;
    // the night on the ground and the street lamps in it (gl/lamp-ground.js), for the kit's lane and walkways
    if (opts.lampGround === undefined) opts.lampGround = lampGround;
    // and the people near you on their fine map (gl/figshadow.js), on the kit's lane and walkways
    if (opts.kitFig === undefined) opts.kitFig = figFrame;
    // and the near cascade, where it ran this frame, so the shadow at your feet is the fine map's (kitSunMap)
    if (opts.kitSunN === undefined) opts.kitSunN = worldSun && nearFrame ? { tex: nearFrame.tex, vp: new Float32Array(nearFrame.vp), texel: nearFrame.texel, bias: nearFrame.bias } : null;
    // What the coats and metals reflect: the sky cube the main pass read, and for your own vehicle alone the street
    // probe, once a face of it has been drawn (`carProbe` is world.js's gain, 0 off; solids.js probeAt).
    opts.envCube = skyCube ? { tex: skyCube, maxLod: ENV_MAX_LOD } : null;
    opts.probe = opts.carProbe > 0 && carProbe && carProbe.texture ? { tex: carProbe.texture, maxLod: carProbe.maxLod, gain: opts.carProbe } : null;
    // The translucent range alone (`film` in solids.js); birds are drawn by the solid call.
    if (opts && opts.film) return (solidQuads || carFilm ? solidsLayer().draw(cam, cssH || VH(), opts) : 0)
      + (vehQuads ? vehLayer().draw(cam, cssH || VH(), opts) : 0)
      + (ownQuads ? ownLayer().draw(cam, cssH || VH(), opts) : 0);
    // The main pass's ink lines, which the vehicles' and people's depth went into (ssaoPass).
    opts.ink = opts.noInk ? null : inkFrame;
    // the retained groups culled to the view, and inside a room to the window's box (solids.js cullRuns)
    // `cullFar` (the mirror's reach): groups past it ahead of the eye are culled too
    if ((solidQuads || vehQuads) && opts.massCull > 0 && !opts.vp) opts.cull = cropVP(viewProjMatrix(cam, cssH || VH(), undefined, opts.cullFar > 0 ? opts.cullFar : undefined), opts.cullBox);
    if (solidQuads) n += solidsLayer().draw(cam, cssH || VH(), opts || {});
    if (vehQuads) n += vehLayer().draw(cam, cssH || VH(), opts || {});
    if (ownQuads) n += ownLayer().draw(cam, cssH || VH(), opts || {});
    // Its lines after it, in the main pass only (the mirror passes noInk), while the comic look is on. Not on the
    // city's toon: Traditional shadows and HOUSE.worldShade both turn that off and keep the ink.
    if (ownQuads && shpInk && !inkDead && !opts.noInk && comicOn()) shpInk.draw(cam, cssH || VH(), opts);
    if (faunaInst) faunaLayer().draw(cam, cssH || VH(), opts || {});
    if (treeInst) treeLayer().draw(cam, cssH || VH(), { ...opts, prop: propFrame, comic: comicOn(), res: [VW(), VH()] });
    if (clothInst) clothLayer().draw(cam, cssH || VH(), { ...opts, ink: opts.noInk ? null : inkFrame });
    // People only for the mirror; the main pass draws them after the ground (drawActors).
    if (actorInst && opts && opts.actors) actorLayer().draw(cam, cssH || VH(), opts);
    if (cloudList.length) faunaLayer().drawClouds(cam, cssH || VH(), VW(), VH(), opts || {}, cloudList);
    return n;
  }

  // ── ONE FACE OF THE STREET ROUND YOUR OWN VEHICLE (RENDER_TUNE.glCarProbe; gl/car-probe.js) ─────────────────
  // Called after the frame's lights and signs, so their layers still hold this frame's upload: each is drawn again
  // through the face's matrix, as the puddle draws them (gl/mirror.js), with nothing sent twice. The mass first, with
  // `o.mass` the main pass's options (null leaves the buildings out), so a sign behind a tower is behind it here.
  // `o.res` texels a face; `o.spriteV` the sprites' viewport (world.js: the main canvas's width through its own lens,
  // so a lamp is as big in the cube as it is on the screen); `o.neon` the decals' tube and flicker, as the main draw's.
  // Off (and the coat back on the sky) with no own vehicle drawn. Returns the face drawn, or -1.
  function drawCarProbe(o = {}) {
    probeOn = false;
    if (!ownQuads || !ownModelM) return -1;
    let P;
    try { P = carProbe || (carProbe = createCarProbe(gl)); } catch { return -1; }
    const M = ownModelM;
    // The vehicle's origin in the frame the buffers are in (the window's, as the ship's matrix is), a metre up so a
    // car whose origin is on the road sees the street from its flanks, not its tyres.
    const c = [M[12], M[13], M[14] + 1 / TILE_M];
    const was = LIN.out;
    LIN.out = 0;   // ⚠ eight bits of display values, as the mirror is (see drawMirror)
    const tgt = frameTarget();
    let F = null;
    try {
      F = P.face(o.res || 64, c);
      if (!F) return -1;
      // A camera that's only the face's matrix (camera.js fixedVP), with the eye at the probe for the layers that
      // ask eyePos, and the mirror-image winding said (car-probe.js).
      const pcam = { fixedVP: F.vp, fx: c[0], fy: c[1], EH: c[2], back: 0, sinh: 0, cosh: 1, near: PROBE_NEAR, flipWinding: true };
      if (o.mass && count) {
        draw(pcam, { ...o.mass, intoTarget: [F.size, F.size], cssH: F.size, eye: c,
          sunShadow: null, ssao: 0, hdr: 0, scissorBox: null, cullBox: null, gpuOcc: 0, ink: 0 });
      }
      const V = o.spriteV || canvas.width;
      if (decals) decals.draw(pcam, F.size, 0, o.neon || null, null);
      if (sprites) sprites.draw(pcam, V, V, F.size, 1, null);
      probeOn = true;
    } catch (e) {
      if (!drawCarProbe._warned) { drawCarProbe._warned = true; console.warn('[glass] the street probe threw; paint reflects the sky', e); }
    } finally {
      if (F) P.done(tgt.fb, tgt.w, tgt.h);
      gl.depthMask(true);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      LIN.out = was;
    }
    return F ? F.f : -1;
  }
  // What the probe holds, for a bench (car-probe.js peak; a readPixels stall, so only on ask).
  const carProbePeak = (raw) => (carProbe ? carProbe.peak(raw) : null);

  // Whether the last main pass drew its close-up people, so the next frame's ink leaves their crowd bodies out (ssaoPass)
  let hidHD = false;
  function drawActors(cam, cssH, opts) {
    opts = opts || {};
    opts.lightGrid = bindWallGrid;
    opts.ink = opts.noInk ? null : inkFrame;
    // the close-up level first; once it has drawn, the crowd leaves those people out of this pass
    opts.hideHD = hidHD = shd && shd.count ? shd.draw(cam, cssH || VH(), opts) : false;
    // and anybody posed in a frame of their own this frame (gl/figure-queue.js: the angler on the skiff)
    if (figureQueue.list.length || (figureQueue.want && !figureQueue.ready)) streetHD().drawQueued(cam, cssH || VH(), opts);
    if (beastRecs.length) streetBeasts().draw(beastRecs, cam, cssH || VH(), opts);
    return actorInst ? actorLayer().draw(cam, cssH || VH(), opts || {}) : 0;
  }

  // The interior, a viewmodel pass: the cab sits inside the world's near plane, so it gets its own
  // clip range and a cleared depth buffer (nothing in the world can be inside the cab). ⚠ It's a
  // second instance of the solids layer, never a copy. See
  // docs/reference/glass-notes.md#the-interior-as-a-viewmodel-pass.
  let intQuads = 0, intl = null, worldSun = null;
  const interiorLayer = () => (intl || (intl = unhanded(() => createSolidsLayer(gl, { cabin: true }))));
  // `model`, when the interior sends one, is its local-to-world matrix: the faces arrive in the cab's own
  // frame and only the parts that moved are re-sent (see the incremental mode in solids.js).
  // `light` is the frame's cabin light (pushInteriorShell): the room is shaded per pixel from it.
  // The cockpit's comic lines (gl/vehicle-ink.js, cabin mode), only while the comic look is on.
  // ⚠ A failed compile turns them off for this context, as the ship's do.
  let intInk = null, intInkDead = false, intInkOn = false;
  function uploadInterior(list, model = null, light = null, att = null) {
    const local = model && list && (list.room || list.every((q) => q.mp)) ? model : null;   // (`room`: cabRoomPush's, all local)
    intQuads = list && list.length ? interiorLayer().upload(list, local, light, att) : 0;
    intInkOn = false;
    if (!intInkDead && comicOn() && intQuads && local) {
      try { intInkOn = (intInk || (intInk = unhanded(() => createVehicleInkLayer(gl, { cabin: true })))).upload(list, local, null, att) > 0; }
      catch (e) { intInkDead = true; console.warn('cockpit ink off:', e.message); }
    }
    return intQuads;
  }
  // Drawn after the room and before the glass, so the panes lie over the lines as over the room.
  const drawInteriorInk = (cam, cssH) => { if (intInkOn && comicOn()) intInk.draw(cam, cssH, { near: INTERIOR_NEAR, far: INTERIOR_FAR }); };
  // What the main pass draws into (float target or canvas), so a pass can restore it without a getParameter.
  const frameTarget = () => ({ fb: targetLive && hdr ? hdr.drawFbo : null, w: VW(), h: VH() });
  function drawInterior(cam, cssH, opts) {
    if (!intQuads) return 0;
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const n = interiorLayer().draw(cam, cssH || VH(), { ...(opts || {}), near: INTERIOR_NEAR, far: INTERIOR_FAR, worldSun, target: frameTarget() });
    drawInteriorInk(cam, cssH || VH());
    // THE GLASS, after the room: see-through, tested against the room and writing no depth (film).
    interiorLayer().draw(cam, cssH || VH(), { ...(opts || {}), near: INTERIOR_NEAR, far: INTERIOR_FAR, film: true });
    return n;
  }
  // The room drawn after the world is blitted under the bank rotation, so it isn't rotated with it.
  // ⚠ Cleared transparent, straight to the default framebuffer (multisampled).
  function drawInteriorAlone(cam, cssH, aloneUnder = 0, aloneUnderD = 0) {
    if (!intQuads) return 0;
    LIN.out = 0;   // straight onto the canvas, which holds display values (colour.js)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, VW(), VH());
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const n = interiorLayer().draw(cam, cssH || VH(), { near: INTERIOR_NEAR, far: INTERIOR_FAR, under: aloneUnder, underD: aloneUnderD, worldSun, target: { fb: null, w: VW(), h: VH() } });
    drawInteriorInk(cam, cssH || VH());
    interiorLayer().draw(cam, cssH || VH(), { near: INTERIOR_NEAR, far: INTERIOR_FAR, film: true, under: aloneUnder, underD: aloneUnderD });
    return n;
  }

  // The ground itself. Lazy, and only ever built when RENDER_TUNE.glFloor asks for it.
  let flr = null;
  // RENDER_TUNE.glNoiseTex picks the build (floor.js FRAG_MATH); changing it builds the other one once.
  const floorLayer = (noiseTex = true) => {
    if (flr && flr.noiseTex !== noiseTex) { flr.dispose(); flr = null; }
    return flr || (flr = createFloorLayer(gl, { noiseTex }));
  };
  function drawFloor(state, near) { if (state) { state.prop = propFrame; state.fig = figFrame; } return state ? floorLayer(state.noiseTex !== false).draw(state, near) : 0; }

  // The displaced sea. Lazy. ⚠ It reads the floor's LUT (one answer for the coast), so it's drawn
  // after the floor.
  let wtr = null;
  const waterLayer = () => (wtr || (wtr = createWaterLayer(gl)));
  function drawWater(cam, state, cssH, refl) {
    if (!state || !(state.seaRoll > 0) || !(state.swell > 0)) return 0;
    const lut = flr && flr.lut;
    if (!lut) return 0;   // the floor has not uploaded yet; there is nothing to agree with
    // The sky arrives as a canvas (windshield.js may not import gl/); one cached texture serves sea and road.
    const r = refl ? { ...refl, sky: refl.sky ? uploadSkyStrip(refl.sky) : null } : null;
    return waterLayer().draw(cam, state, cssH, lut, r);
  }

  // The underwater half (plugins/submersible; gl/seabed.js). Lazy.
  let sbd = null;
  const seabedLayer = () => (sbd || (sbd = unhanded(() => createSeabedLayer(gl))));
  const drawSeabed = (cam, s, cssH, dpr, eye, t) => (s ? seabedLayer().drawBottom(cam, s, cssH, dpr, eye, t) : 0);
  const drawSeabedPoints = (cam, s, cssH, dpr) => (s ? seabedLayer().drawPoints(cam, s, cssH, dpr) : 0);
  // The fish under a stopped boat (gl/fish-shadows.js). Lazy: a seat that never stops never builds it.
  let fsh = null;
  const drawFishShadows = (cam, s, cssH) => (s && s.n > 0 ? (fsh || (fsh = unhanded(() => createFishShadowLayer(gl)))).draw(cam, s, cssH) : 0);
  // The window's cells and the eye in the mesh frame (gl/skyline.js). Called before draw, which reads it.
  function setSkyline(cells, eye, facesOf) { try { const b = skylineLayer().update(cells, eye, facesOf); if (VLOG && b) VLOG.push(['skyBytes', [b.slice()]]); } catch { /* no strip is the flat environment, which is the picture that shipped */ } }
  const api = { murmurGPU: () => mg, gl: raw, shared: !!tracked,
    // a shared context's scene going (world.js releaseScene): what this view made, and nothing else
    // ⚠ AND THE MASS'S OWN COPY, 61 MB on foot: a closure somewhere outlives the view (a bench's global, a layer's draw),
    // so letting go of the view never let go of this
    dispose() { try { api.unwatch?.(); } catch { /* */ } kept = null; dbgData = null; massOps = []; tracked?.dispose(); },
    massDrawn: () => [massDrawn, count], layersComing, setMassHint, setArenaPage, splitFrame, hand: viewHand, take: viewTake, setNightPage, setSkyline, upload, uploadGroups, uploadKept, massStep, setVertPack, setMassShift, liveActors, liveMovers, liveCars, massDebug, draw, drawFade, beginTarget, hdrLive, composite, hdrPeak, keepDepth, keptDepth, setMatPage, setSurfPage, drawSeabed, drawSeabedPoints, drawFishShadows, drawSprites, drawCurtain, drawRain, drawSnow, drawBolts, drawFightFx, drawCloak, drawSmoke, drawFog, drawRoomHaze, drawCarProbe, carProbePeak, drawDecals, decalCost, drawStrokes, drawInteriors, setPanoFace, drawPano, panoReady: () => !!(panoL && panoL.ready()), interiorProject: (x, y, z) => (rooms ? rooms.project(x, y, z) : null), interiorVP: () => (rooms && rooms.lastVp ? { vp: rooms.lastVp, o: rooms.lastO } : null), interiorUp: (key) => !!rooms && rooms.ready.some((e) => e.r.key.startsWith(key + '|') && e.r.key.endsWith('#mesh') && rooms.vatsIn(e.r)), roomCats, roomFiguresReady: () => !!streetHD().roomReady(), drawBillboards, billboardTextures, drawGround, drawVolcano, drawDrift, drawDust, drawShoreKit, drawGroundKit, drawGroundSun, groundGrid: () => (grd ? grd.grid : null), wallGrid: () => massGrid, setLightGrid, taaSplit, drawFloor, drawWater, drawCloudDeck, drawCloudVolume, cloudShadowFrame: () => (cloudVol ? cloudVol.shadowFrame() : null), drawMirror, mirrorPeak, uploadSolids, uploadShip, setLampGround, drawSolids, drawActors, treeCount: () => treeInst, uploadInterior, drawInterior, drawInteriorAlone, setAtlas, setAtlasLayers, atlasArrayStats: () => (ARR ? { ...arrStats } : null), lost: () => wasLost || gl.isContextLost(), unwatch: () => loss.dispose(),
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), get triangles() { return count / 3; },
    // The mesh's box in the window's frame (for the light projection) and the shadow map size (0: refused).
    get bounds() { return boundsInWindow(); }, get shadowSize() { return shadow ? shadow.size : 0; },
    // This frame's prop map (gl/propshadow.js): size, triangles, and what went in. null when off.
    get propShadow() { return propFrame ? { size: propFrame.size, tris: propFrame.tris, ...(propLayer && propLayer.last) } : null; },
    get lampShadow() { return lampFrame ? { size: lampFrame.size, tris: lampFrame.tris, w: Array.from(lampFrame.W.subarray(0, lampFrame.n)), ...(lampLayer && lampLayer.last) } : null; } };
  // Each pass leaves its name on the loss log's trail (the last 16), and `draw` counts frames.
  for (const [k] of TIMED_PASSES) {
    const fn = api[k]; if (typeof fn !== 'function') continue;
    api[k] = function (...a) {
      const t0 = performance.now();
      if (k === 'draw') {
        if (probe.lastFrameAt) probe.worstGap = Math.max(probe.worstGap, t0 - probe.lastFrameAt);
        probe.lastFrameAt = t0; probe.frames++;
        if (probe.warmDoneAt == null && !wasLost && prewarmDone(gl)) probe.warmDoneAt = t0;
      }
      try { return fn.apply(this, a); } finally {
        trail.push([k, t0, performance.now() - t0]); if (trail.length > 16) trail.shift();
      }
    };
  }
  return timeMethods(gl, api, TIMED_PASSES);
}
// The view methods `glPassTimer` reports, by the name it reports them under. `draw` is the city's
// main pass less the shadow and SSAO passes it runs inside itself.
const TIMED_PASSES = [['draw', 'mass'], ['drawFade', 'fade'], ['drawMirror', 'mirror'], ['drawCarProbe', 'probe'], ['composite', 'hdr'],
  ['drawCloudVolume', 'cloudvol'], ['drawCloudDeck', 'clouds'], ['drawFloor', 'floor'], ['drawWater', 'water'],
  ['drawDecals', 'decals'], ['drawSprites', 'sprites'], ['drawStrokes', 'strokes'], ['drawBillboards', 'billboards'],
  ['drawGround', 'ground'], ['drawSolids', 'solids'], ['drawActors', 'actors'], ['drawInterior', 'interior'], ['drawInteriors', 'rooms'], ['drawCurtain', 'curtain'],
  // what was left under 'rest' (glass-120.md "Naming the GPU passes"): the target's clear, the TAA split's resolve, the
  // weather and the smaller layers
  ['beginTarget', 'target'], ['taaSplit', 'taasplit'], ['drawRain', 'rain'], ['drawSnow', 'snow'], ['drawFog', 'fog'], ['drawRoomHaze', 'haze'], ['drawPano', 'pano'],
  ['drawDrift', 'drift'], ['drawDust', 'dust'], ['drawShoreKit', 'shorekit'], ['drawGroundKit', 'groundkit'], ['drawGroundSun', 'groundsun'], ['drawBolts', 'bolts'], ['drawFightFx', 'fightfx'], ['drawCloak', 'cloak'], ['drawSmoke', 'smoke'], ['drawSeabed', 'seabed'], ['drawSeabedPoints', 'seabed'], ['drawFishShadows', 'fish'],
  ['drawVolcano', 'volcano'], ['drawInteriorAlone', 'interior']];

declareProgram(atlasArrayVert(withLights(VERT)), atlasArrayFrag(withLights(FRAG)));
declareProgram(withLights(VERT), withLights(FRAG), null, { scenes: ['glass-flat'] });   // RENDER_TUNE.glAtlasArray 0 (phones)
