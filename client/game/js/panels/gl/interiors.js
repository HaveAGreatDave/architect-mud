// THE ROOMS INSIDE THE CITY. ROOM's rooms drawn in GLASS 2's own scene, on its depth buffer and through its
// camera, where the building stands (docs/proposals/one-world-interiors.md). A room isn't a second picture of the
// world any more: it's in the world, so a window looks at the real city and a doorway is just a doorway.
//
// Two levels, picked per room by glass/interiors-near.js from how far the eye is:
//   lod 0  the room's own mesh (gl/room-mesh.js batches), close up
//   lod 1  a lit box: floor, walls and ceiling in the room's tones, a lamp's glow at night. Cheap, for a room
//          a few tiles off that you'd only see as a lit window
// and past that nothing: the building's own model stands for it.
//
// ⚠ BUILT OFF THE FRAME, A FEW AT A TIME. A full room is thousands of triangles, so `sync` uploads at most
// `budget` new rooms a frame and keeps what's on the GPU until the room's been out of the list for KEEP_FRAMES.
// ⚠ THE ROOM'S FRAME IN, GLASS'S OUT. Vertices stay in the room renderer's metres (x, z across, y up); `M`
// (room-view.js roomToGlass) carries them to the building's tile in GLASS tiles, and the map window's origin is
// taken off here, as strokes.js does it, so precision holds far from the map's centre.
// ⚠ ONE LIGHTING MODEL, KEPT SMALL. The Room Stage lights per lamp and per pane; this is ambient, the frame's sun
// and a lamp term, enough for a room seen through glass or a door. The Stage's own renderer still draws a room
// you stand in until the one-world walk replaces it.
import { viewProjMatrix, mat4f, projectThrough } from './camera.js';
import { cpuMark, timerFor } from './core/timer.js';
import { makeVertexStream } from './stream.js';
import { layerProgram, layerProgramAsync, declareProgram } from './programs.js';
import { linearOut, applyLinOut, LIN, linRgb } from './colour.js';
import { multiply, invert } from './core/mat4.js';
import { texture2D, texture3D, pictureTexture, filterBound } from './core/texture.js';
import { anisoTop } from './core/texture-array.js';
import { liveScreen } from './room-screens.js';
import { STRIDE, createBatch } from './ballpark-mesh.js';
import { HALO_VS, HALO_FS } from './beast-light.js';
import { ROOM_LIGHT_GLSL } from './room-light.js';
// the material detail (docs/proposals/material-detail.md phase 4): the facades' own array and chunk, laid in the room's metres
import { DETAIL_GLSL_ONE_TAP } from './core/glsl/detail.js';
import { detailTextures, DETAIL_UNIT } from './core/detail/detail.js';
import { ROOM_SKY_GLSL } from './room-sky.js';
import { SHUTTER_GLSL, setShutterUniforms, shutterWinC } from './room-shutters.js';
// ROOM's fire (gl/room-sky.js fireAt: a fireplace's flame sheets, coals, glass and dial, material 43), cut out of the sky's
// chunk without its weather, whose uTint is this shader's own part tint. ⚠ Fails loudly if the chunk's order changes.
const FIRE_GLSL = (() => {
  const a = ROOM_SKY_GLSL.indexOf('float h21('), b = ROOM_SKY_GLSL.indexOf('vec3 fallOver(');
  if (a < 0 || b < a || ROOM_SKY_GLSL.indexOf('vec4 fireAt(') > b) throw new Error('interiors: room-sky.js no longer has its fire where it was');
  return ROOM_SKY_GLSL.slice(a, b);
})();
import { setRoomLight } from './room-light-uniforms.js';
import { FIG_LIGHT, lightPeople, createFigShadows } from './room-figlight.js';   // each person's key light and their shadow on the floor
import { ROOM_SUN, ROOM_SUN_GLSL, SUN_HEAD_GLSL, SUN_PANE_GLSL, SUN_MAPS_GLSL, SUN_MAP_UNIT, SUN_CITY_UNIT, createRoomSun } from './room-sun.js';   // the sun through its windows
import { sealRoom } from '../../../../shared/self-look.js';
import { comicOn, inkOf, worldLightOn, PROMPT_INK, promptInkNow } from './house-style.js';
import { INK_CUT_VS, INK_CUT_FS, INK_WARP_VS } from './ink.js';
import { WELL_GLSL, wellUniforms, wellUniformsIn, padWellCount } from './pad-well.js';
import { SLIDE_IN, SLIDE_VS, setSlide } from './slide-glsl.js';   // a chair drawn out from a table (panels/room-chairs.js)
import { WARP_VS, WARP_FS, setWarp } from './warp-glsl.js';   // furniture that changes while you're on something (panels/room-warp.js)
import { BANKNOTE_GLSL } from './banknote.js';   // the print on paper money, material 53
import { ROOM_CHUNK, chunkBatch, ownOf } from './room-chunk.js';   // a part cut into runs by a grid, sorted in the room mesh worker when it can be
import { measureProbe, measureMirrors, faceVP, reflectM, mirrorInView } from './interiors-probe.js';   // the soft shells round what glows, as gl/room-renderer.js adds them
import { showGain, clubHouseLevel, CLUB_DARK, showClock } from './club-show.js';
// how hard a room you're inside is pulled toward the eye in depth units, past the ground's -4 (drawRoom's pass); 0 = off
const INTERIOR_TUNE_PULL = -16, INTERIOR_TUNE_SLOPE = -2;   // units and slope factor; the floor is seen at a grazing angle, where units alone barely move it
// ⚠ ONLY THE FLOOR GETS THE SLOPE HALF (INTERIOR_LIGHT.floorPull, 2026-12-30). polygonOffset gave every face its own
// slope's worth, so a face seen nearly edge on, the end of a wall beside a window or a door, came through whatever stood
// in front of it as a hairline up to the ceiling. This is what it gave the floor, worked out once a room for the plane
// z = `zf` off the inverse view-projection `Vi`: the plane taken to clip space gives its depth's step a pixel, across and
// up a `w` x `h` view, and polygonOffset takes the bigger. In ndc, for the vertex shader (uFloorPull) to give what's laid
// on the floor and nothing else. Capped for an eye level with the floor, whose slope has no end.
export function floorPullOf(Vi, zf, w, h) {
  const l = (j) => Vi[4 * j + 2] - zf * Vi[4 * j + 3], l2 = Math.abs(l(2));
  const step = Math.max(Math.abs(l(0)) * 2 / w, Math.abs(l(1)) * 2 / h);
  return l2 > 0 && step < l2 * FLOOR_PULL_MAX ? -INTERIOR_TUNE_SLOPE * step / l2 : FLOOR_PULL_MAX;
}
const FLOOR_PULL_MAX = 0.02, FLOOR_LAID = 0.06;   // ndc; and how high off the floor a face still counts as laid on it, metres (a rug, a mat, a sill)

const ATTRS = [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 3, 32], [4, 1, 44]];
const KEEP_FRAMES = 240;
// A ROOM'S PROBE AND MIRRORS, KEPT ON ITS BATCHES (2026-12-12). measureProbe and measureMirrors read every vertex of a
// room, and they ran on every upload: a room dropped after KEEP_FRAMES and wanted again was measured again, from the
// same mesh (room-interiors.js keeps a room's built mesh, so its batches are the same objects). The answer is a pure
// function of those batches, so it's kept on the first and used while the list is the same objects. A batch is never
// written after it's built.
const MEASURES = new WeakMap();   // first solid batch → { list, probeAt, mirrors }
function measuresOf(solid) {
  const k = solid[0];
  if (k && INTERIOR_LIGHT.measureKeep !== 0) {
    // the room mesh worker measured it as it built it (room-mesh-worker.js `measure`), over these parts in this order
    const W = k.measure;
    if (W && W.n === solid.length) { const e = { list: solid.slice(), probeAt: W.probeAt, mirrors: W.mirrors }; MEASURES.set(k, e); k.measure = null; return e; }
    const e = MEASURES.get(k);
    if (e && e.list.length === solid.length && e.list.every((b, i) => b === solid[i])) return e;
    const n = { list: solid.slice(), probeAt: measureProbe(solid), mirrors: measureMirrors(solid) };
    MEASURES.set(k, n);
    return n;
  }
  return { probeAt: measureProbe(solid), mirrors: measureMirrors(solid) };
}
// Skip a room wholly out of view (draw). `__interiorCull = false` in the console, or `on` off, draws them all to compare.
export const INTERIOR_CULL = { on: true };
// True when a box [x0, y0, x1, y1, z0, z1] (the frame's tiles about the window's centre) is wholly outside one of the
// view's six clip planes, so nothing of it can be on screen. `vp` is column-major, as screenBox reads it.
export function boxOut(vp, b) {
  let l = 0, r = 0, d = 0, u = 0, n = 0, f = 0;
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? b[2] : b[0], y = i & 2 ? b[3] : b[1], z = i & 4 ? b[5] : b[4];
    const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12], cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
    const cz = vp[2] * x + vp[6] * y + vp[10] * z + vp[14], cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
    if (cx < -cw) l++; if (cx > cw) r++; if (cy < -cw) d++; if (cy > cw) u++; if (cz < -cw) n++; if (cz > cw) f++;
  }
  return l === 8 || r === 8 || d === 8 || u === 8 || n === 8 || f === 8;
}
// a room's parts in chunks (createInteriorLayer chunked): parts under `min` vertices stay whole; up to `cells` a side
export { ROOM_CHUNK };   // gl/room-chunk.js, where the cut is made
// `globalThis.__roomChunkStats`: triangles drawn and skipped by the chunk test since the page loaded
const ROOM_CHUNK_STATS = { drawn: 0, skipped: 0 };
globalThis.__roomChunkStats = ROOM_CHUNK_STATS;
// materials that light themselves (gl/room-renderer.js): a light's own face, a lamp on the dimmer, a fire
// LAVA in a split in the rock (gl/room-cave.js) is 54, and a fall of it 55. Its picture (gl/room-rock-paint.js roomLava) says how
// hot each point is in its red and which plate of crust it's on in its green, so every plate breathes at its own pace; vCol.r is
// how deep in the split it is, and the rim has gone cold. (Said here since the shader's size is measured with its comments in.)
const EMISSIVE = [40, 42, 43, 54];

// a room's depth alone, for the occlusion readback (drawDepth), cut at its ceiling as the room is (uTop)
const DEPTH_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uVP; uniform mat4 uModel;
out float vLy;
${SLIDE_IN}${SLIDE_VS}
out highp vec3 vWp;
void main() { vLy = aPos.y; vec3 P = aPos, N = vec3(0.0); if (uSlideN > 0) slideVertex(P, N); vec4 w = uModel * vec4(P, 1.0); vWp = w.xyz; gl_Position = uVP * w; }`;
const DEPTH_WARP_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
uniform mat4 uVP; uniform mat4 uModel;
out float vLy;
${WARP_VS}${SLIDE_VS}
out highp vec3 vWp;
void main() { vLy = aPos.y; vec3 P = aPos, N = aNor; if (uSlideN > 0) slideVertex(P, N); if (uWarpN > 0) warpVertex(P, N); vec4 w = uModel * vec4(P, 1.0); vWp = w.xyz; gl_Position = uVP * w; }`;
const DEPTH_FS = `#version 300 es
precision highp float;
in float vLy; in vec3 vWp;
uniform float uTopOn; uniform float uTop;
${WELL_GLSL}
void main() { if (uTopOn > 0.5 && vLy > uTop) discard; if (uWell[0].z > 0.0 && inWell(vWp)) discard; }`;

// the room light's own loop, each lamp's share of it left to uLampLive (0 for one that's in the bake, but for its glint).
// Changed here and not in gl/room-light.js, so nothing else that's lit by it (figures, cats) carries a word of it.
const ROOM_LIGHT_BAKED = ROOM_LIGHT_GLSL.replace('if (uLampK[i] <= 0.0) continue;', 'if (uLampK[i] <= 0.0 || (!wantSpec && uLampLive[i] <= 0.0)) continue;')
  .replace('diff += lc * lam * att;', 'diff += lc * lam * att * uLampLive[i];');
const VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aCol;
layout(location = 4) in float aMat;
uniform mat4 uVP;
uniform mat4 uModel;
uniform mat4 uStillVP;   // the still's own camera, in the room's frame (lobby-still.js)
uniform float uFloorPull; uniform float uFloorTop;   // the floor's pull toward the eye, ndc, and the height it stops at (floorPullOf)
out vec3 vCol; out vec3 vNor; flat out float vMat; out vec3 vW; out vec4 vStill; out vec2 vUv;
out float vLy;   // height in the room's own frame, for uTop
out vec3 vRP; out vec3 vRN;   // the point and its normal in the room's own frame (metres, y up), for ROOM's light
#ifdef WARP
flat out vec4 vWk; out vec3 vWq;   // the skin a piece has grown (gl/warp-glsl.js WARP_FS)
${WARP_VS}
#else
${SLIDE_IN}
#endif
${SLIDE_VS}
void main() {
  vec3 P = aPos, N = aNor;
  if (uSlideN > 0) slideVertex(P, N);
#ifdef WARP
  vWk = vec4(0.0); vWq = aPos;
  if (uWarpN > 0) { int r = warpVertex(P, N); if (r >= 0) { vWk = vec4(uWarpD[r].xyz, uWarpC[r].w); vWq = warpIn(uWarpA[r], aPos); } }
#endif
  vCol = aCol; vMat = aMat; vUv = aUv; vLy = aPos.y; vRP = P; vRN = N;
  vNor = normalize(mat3(uModel) * N);
  vec4 w = uModel * vec4(P, 1.0);
  vW = w.xyz;
  vStill = uStillVP * vec4(P, 1.0);
  gl_Position = uVP * w;
  if (uFloorPull > 0.0 && aNor.y > 0.9 && aPos.y < uFloorTop) gl_Position.z -= uFloorPull * gl_Position.w;
}`;

const FS = linearOut(`#version 300 es
precision highp float;
in vec3 vCol; in vec3 vNor; flat in float vMat; in vec3 vW; in vec4 vStill; in vec2 vUv;
in float vLy; in vec3 vRP; in vec3 vRN;
// a room is cut off at its own ceiling (uTop, its frame's height): what its mesh builds above it (a rink room's arena
// seating) would come up through the floor of the room over it, as Rinkside's did through the Stands' (2026-11-23)
${WELL_GLSL}
uniform float uTopOn; uniform float uTop;
// and a room over your head at its own floor (uUnder): the slab under its boards hung through the ceiling below it, which
// is the same plane, as black panels (the Embassy's flats over its lobby, 2026-12-28)
uniform float uUnder;
uniform vec3 uTint;      // a textured batch's mean colour, or white
// a textured batch's painted picture (INTERIOR_LIGHT.tex), sRGB so the sample is linear, in place of uTint when on. Its
// UV is the mesh's own, in repeats (gl/room-mesh.js ROOM_TEXTURES). On SCREEN_UNIT: every screen and decal binds its own.
uniform sampler2D uMatTex;
uniform float uMatTexOn;
uniform vec3 uDayAmb;    // the day through the windows
uniform vec3 uSun;       // the frame's sun direction (GLASS world, z up), and its strength in its length
uniform vec3 uLamp;      // the room's lamps, warm, all round (or, with uLampN, their colour)
uniform float uDayK;     // how much of the day gets into this room (flags.room.daylight), 1 for most
uniform int uGLampN;     // the room's own lamps, where they hang (GLASS tiles about the window, w their strength), up to 6
uniform vec4 uGLampP[6];
uniform highp sampler2D uAoTex;   // GLASS's occlusion this frame, the rooms' depth in it (context.js occRooms)
uniform float uAoK;      // its strength, 0 for none
uniform float uLift;     // ROOM's bloom threshold (gl/room-post.js, 0.78 display) carried over: what's past it goes past white, for GLASS's bloom
uniform samplerCube uProbe;   // the room seen from its chrome (interiors-probe.js), display values, box-projected on uProbeMin..Max
uniform float uProbeOn; uniform vec3 uProbeP; uniform vec3 uProbeMin; uniform vec3 uProbeMax;
uniform float uProbeBake;     // 1 while the probe's drawn: polish left out, since the probe stands inside the trophy
uniform sampler2D uMirror;    // the room again, reflected in the mirror most in view (uMirrorPl, room frame), at the picture's size
uniform float uMirrorOn; uniform vec4 uMirrorPl;
uniform vec4 uMirClip; uniform float uMirClipOn;   // the mirror pass: what's behind the glass (n.p < d, room frame) is left out
uniform float uT;   // the seconds, for the fire and the lava
${FIRE_GLSL}
uniform float uLampDim;  // how far down the dimmer has a lamp's own face (gl/room-renderer.js: 0.28 + 0.72 x the lamps' level)
uniform float uRoomLit;  // 1: the room is lit by ROOM's own light (gl/room-light.js), its lamps set by setRoomLight
// THE LIGHT BAKED INTO THE ROOM (gl/room-bake.js): uVolC what falls at each point of its air, uVolD which way most of it
// comes from (the plan's axes, its length how much of it does) and in alpha how much of the panes is seen from there. A
// lamp in the bake lights nothing from the loop but its glint (uLampLive 0); a fire and an en-suite's lamp stay live.
uniform float uLampLive[14];
uniform highp sampler3D uVolC, uVolD;
uniform float uVolOn, uVolK, uVolE;   // on; the dimmer and the mood's gain; how far off a face it's read, metres
uniform vec4 uVolAt, uVolR; uniform vec3 uVolS;   // the plan's origin, floor and half width; its axes; its size
${ROOM_LIGHT_BAKED}
vec3 bakedLight(vec3 pos, vec3 n, vec3 face, out float pane) {
  vec3 p = pos + face * uVolE;
  vec2 g = p.xz - uVolAt.xz;
  vec3 q = vec3(dot(g, uVolR.xy) + uVolAt.w, -dot(g, uVolR.zw), p.y - uVolAt.y), t = q / uVolS;
  // past its walls (a doorway's depth, a hall) it dies away, and an en-suite has a lamp of its own
  float here = exp(-2.5 * length(max(max(-q, q - uVolS), vec3(0.0))));
  if (uAnnex.y > uAnnex.x && pos.x > uAnnex.x && pos.x < uAnnex.y && pos.z > uAnnex.z && pos.z < uAnnex.w) here = 0.0;
  vec4 w = textureLod(uVolD, t, 0.0);
  pane = mix(1.0, w.a, here);
  vec3 d = w.xyz * 2.0 - 1.0, l = vec3(uVolR.x * d.x - uVolR.z * d.y, d.z, uVolR.y * d.x - uVolR.w * d.y);
  float one = length(l), nl = dot(n, l / max(one, 1e-3));
  float lam = uComic > 0.5 ? mix(0.3, 0.85 + 0.15 * max(nl, 0.0), comicStep(nl)) : max(nl, 0.0);
  // (light from all sides falls on every face alike; the more of it comes one way, the more a face turned off it is dark)
  return textureLod(uVolC, t, 0.0).rgb * (uVolK * here * mix(0.62, lam, smoothstep(0.1, 0.75, one)));
}
// THE SUN THROUGH THE ROOM'S OWN WINDOWS (gl/room-sun.js): how much of it falls at a point
${SUN_HEAD_GLSL}${SUN_PANE_GLSL}${SUN_MAPS_GLSL}${ROOM_SUN_GLSL}
// ROOM's shutters and blinds (gl/room-shutters.js shutterAt), on the room's own panes: its point and normal are the
// room's frame here, as they are on the Stage, and front and right are the room's own axes
uniform vec3 uFront; uniform vec3 uRight; uniform float uShutOn;
#define vPos vRP
#define vNor vRN
${SHUTTER_GLSL}
#undef vPos
#undef vNor
uniform float uLampM;    // GLASS tiles a metre, for the lamps' fall-off
uniform vec4 uClip;      // through a street door: only what's past the doorway (xy . n > w), when uClipOn
uniform float uClipOn;
uniform sampler2D uStill;
uniform float uStillOn;  // paint what the still saw where it saw it
uniform sampler2D uScreen;
uniform float uScreenOn; // a set that's on: its picture, unlit, as gl/room-renderer.js draws a screen (uMode 2); 2, the picture by where it lands on the screen; 3, by the way you're looking (the ice under a rink's opening, uIce)
uniform vec2 uViewPx;    // the viewport's size in pixels, for uScreenOn 2
vec2 viewUv() { return gl_FragCoord.xy / max(uViewPx, vec2(1.0)); }
float stipple() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }   // a pixel's own threshold
// the camera the ice's picture was drawn from, for uScreenOn 3, a column each: the way it looked, and its right and up over
// the tangent of half its lens, in the frame's tiles' axes. The picture is looked up by the way you're looking, so one drawn a frame or
// two ago (the street's worker gets it late) stays put on the ice as you turn.
uniform mat3 uIce;
uniform float uDecalOn;  // paint on a wall (a poster, a tag): uScreen's picture, cut out by its alpha, lit as the wall is;
                         // at 2, light off a wall ('glow': a screen, a seam, a glyph), added; at 3, foil lettering
uniform float uDecalK;   // the glow's or the foil's strength (setDecals 'glow', 'foil')
uniform float uFoilT;    // seconds, for the foil's shimmer
uniform int uVatN;       // a vat hall's lit columns (gl/room-vat.js lights), nearest first, up to 6: base xyz, radius w
uniform vec4 uVatP[6];
uniform vec4 uVatC[6];   // and each one's colour, its height in w
uniform float uVatT;     // seconds, for the caustics moving through their light
uniform float uGlassOn;  // a vat hall's glass, drawn after the fluid: see-through, more so face on, premultiplied
uniform vec3 uEyeW;      // the eye in the frame's tiles, for the glass
// THE GRAIN UP CLOSE (docs/proposals/material-detail.md phase 4): the facades' detail families over a part's painted
// picture, laid in the picture's own UVs so a board's grain runs along the board. uDetOn the frame's switch
// (RENDER_TUNE.glDetail and INTERIOR_LIGHT.detail), uDetStr its strength, uDetFade where it fades (metres from the eye,
// x to y); uDetP the part's, set by usePart (gl/room-mesh.js roomDetailOf): its layer (below 0 none), the layer's repeats
// over one of the picture's, and 1 where the picture's grain runs along u. One tap, without the facades' hex tiling.
uniform float uDetOn; uniform float uDetStr; uniform vec2 uDetFade; uniform vec4 uDetP;
// SOFT THINGS (docs/proposals/soft-materials.md): uDetP.w is a part's soft kind (gl/room-mesh.js ROOM_SOFT), 0 for a hard
// one. uSoft is how strong each part of the look is: x the fuzz at a glancing angle, y the lay of a pile, z how deep a
// pile is (metres), w its grain. All 0 is the picture without any of it.
uniform vec4 uSoft;
// THE PICTURE'S OWN RELIEF (gl/room-relief.js): how far its joints, grout and seams lean the surface along u and v, in the
// same UVs as uMatTex. uRelK its strength, 0 for a material with none. It shares uStill's unit, so never both at once.
uniform sampler2D uRelTex; uniform float uRelK;
${DETAIL_GLSL_ONE_TAP}
out vec4 outColor;
// a vat's caustics where a point is (gl/room-renderer.js vatCaustic, z up here and 'p' in metres): two layers of bent light, sharp
// where they cross. ONE CALL SITE, in the vats' loop.
// past ROOM's bloom threshold, pushed past white by how far over it is, so GLASS's bloom (threshold 1) takes what the Stage's would
// the probe by a reflected ray from a point, box-projected so a reflection stays on the wall it's of (gl/room-renderer.js)
vec3 probeEnv(vec3 p, vec3 rf, float lod, float hi) {
  vec3 sr = sign(rf) * max(abs(rf), vec3(1e-4));
  vec3 fa = max((uProbeMax - p) / sr, (uProbeMin - p) / sr);
  vec3 dir = p + rf * max(0.0, min(min(fa.x, fa.y), fa.z)) - uProbeP;
  return pow(clamp(textureLod(uProbe, dir, lod).rgb, 0.0, hi), vec3(2.2));
}
vec3 lifted(vec3 c) {
  float m = max(c.r, max(c.g, c.b)), over = smoothstep(0.78, 1.0, m);
  return c * (1.0 + uLift * over * over);
}
void put(vec3 c) { outColor = vec4(lifted(finish(c)), 1.0); }
// the occlusion where this pixel is, 1 open; sanitised with a comparison (context.js's rule: a NaN is a black room)
float aoHere() {
  if (uAoK <= 0.0) return 1.0;
  float a = texture(uAoTex, viewUv()).r;
  return a >= 0.0 && a <= 1.0 ? 1.0 - uAoK * (1.0 - a) : 1.0;
}
// SURFACE GRAIN (materials 50 and 51, the In Between's computer, room-podium.js): value noise tilting the normal.
// 50 textured plastic, a stipple of about a millimetre and a half from the room's own metres; 51 brushed metal, fine
// streaks along the face's u (its uv in metres). Faded out where a pixel covers more grain than it can show.
float grainHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float grainNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grainHash(i), grainHash(i + vec3(1, 0, 0)), f.x), mix(grainHash(i + vec3(0, 1, 0)), grainHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(grainHash(i + vec3(0, 0, 1)), grainHash(i + vec3(1, 0, 1)), f.x), mix(grainHash(i + vec3(0, 1, 1)), grainHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec3 grainNormal(vec3 n, vec3 q, float k) {
  float e = 0.35, g0 = grainNoise(q);
  vec3 gr = vec3(grainNoise(q + vec3(e, 0, 0)) - g0, grainNoise(q + vec3(0, e, 0)) - g0, grainNoise(q + vec3(0, 0, e)) - g0) / e;
  k *= 1.0 - smoothstep(0.5, 1.4, length(fwidth(q)));
  return normalize(n - (gr - dot(gr, n) * n) * k);
}
// WHICH WAY A PILE'S BRUSHED at a point of the floor (metres), as the plan's direction it leans: a carpet in lanes, one up and
// the next back as the hoover went, scuffed where people walk; a rug in soft patches. The edge between two is fairly
// sharp, as it is in a real one. ONE CALL SITE
vec2 pileLay(vec2 q, float kind) {
  float a = grainNoise(vec3(q * 0.9, 3.7)), b = grainNoise(vec3(q * 2.7, 9.1)), m = a * 0.65 + b * 0.35;
  if (kind > 3.0) return vec2(smoothstep(0.42, 0.58, m) * 2.0 - 1.0, 0.45);
  float s = sin((q.x + (a - 0.5) * 0.34) * 7.6), lane = (smoothstep(-0.28, 0.28, s) * 2.0 - 1.0) * (0.55 + 0.45 * b), worn = smoothstep(0.47, 0.60, m);
  return mix(vec2(0.0, lane), vec2(0.8, 0.35), worn);
}
${BANKNOTE_GLSL}
#ifdef WARP
${WARP_FS}
#define W_GLOW + wGlow
#else
#define W_GLOW
#endif
float vatCaustic(vec3 p, vec3 n, float t) {
  vec2 q = (abs(n.z) > 0.6 ? p.xy : (abs(n.x) > abs(n.y) ? p.yz : p.xz)) * 8.5;
  vec2 a = q + vec2(sin(q.y * 1.3 + t * 0.9), cos(q.x * 1.1 - t * 0.7));
  vec2 b = q * 1.6 + vec2(cos(q.y * 0.8 - t * 0.6), sin(q.x * 1.4 + t * 0.8)) * 1.4;
  float c = 1.0 - abs(sin(a.x) * sin(a.y)), d = 1.0 - abs(sin(b.x + 1.3) * sin(b.y));
  return pow(c, 14.0) + pow(d, 18.0) * 0.6;
}
void main() {
  // ⚠ THE PICTURE'S DERIVATIVES ARE TAKEN HERE, before any discard or return, and the picture is read with textureGrad
  // further down: a plain texture() after a fragment of the quad has left picks its mip from undefined derivatives.
  vec2 uvDx = dFdx(vUv), uvDy = dFdy(vUv);
  // (and the room's metres', for the detail's frame on the surface: gl/core/glsl/detail.js detailAt)
#ifdef WARP
  vec3 wqN = cross(dFdx(vWq), dFdy(vWq));   // which way a changed piece faces as it was built (warpSkin)
#endif
  vec3 rpDx = dFdx(vRP), rpDy = dFdy(vRP);
  if (uTopOn > 0.5 && vLy > uTop) discard;
  if (uUnder > 0.5 && vLy < 0.004) discard;
  if (uWell[0].z > 0.0 && inWell(vW)) discard;   // a pad's shaft standing open (gl/pad-well.js)
  if (uMirClipOn > 0.5 && dot(uMirClip.xyz, vRP) < uMirClip.w - 0.003) discard;
  if (uProbeBake > 0.5 && vMat == 49.0) discard;
  if (uClipOn > 0.5 && dot(vW.xy, uClip.xy) < uClip.w) discard;
  if (uStillOn > 0.5 && vStill.w > 1e-4) {
    vec2 s = vStill.xy / vStill.w;
    if (abs(s.x) < 0.995 && abs(s.y) < 0.995) {
      outColor = vec4(texture(uStill, vec2(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5)).rgb, 1.0);
      return;
    }
  }
  if (uScreenOn > 0.5) {
    vec2 q = vUv;
    if (uScreenOn > 1.5) {
      vec3 d = (vW - uEyeW) * uIce;
      q = uScreenOn > 2.5 ? 0.5 + 0.5 * d.yz / max(d.x, 1e-6) : viewUv();
      q.y = 1.0 - q.y;   // (past its edges the picture's own clamp holds the last of it)
    }
    outColor = vec4(texture(uScreen, q).rgb, 1.0); return;
  }
  // (a fall of lava, material 55, is its picture drawn out long and running down the rock)
  vec3 base = vCol * (uMatTexOn > 0.5 ? (vMat == 55.0 ? textureGrad(uMatTex, vec2(vUv.x, vUv.y * 0.36 + uT * 0.11), uvDx * vec2(1.0, 0.36), uvDy * vec2(1.0, 0.36)) : textureGrad(uMatTex, vUv, uvDx, uvDy)).rgb : uTint);
  // light off a wall: the canvas added over the picture, as strong as it's asked, lit by nothing in the room (gl/room-renderer.js mode 7)
  // a decal set 'oneSided' (code 4, as in gl/room-renderer.js) shows only from in front: a holosign's panel is laid twice,
  // once mirrored for its back, and without this the two printed over each other
  if (uDecalOn > 0.5 && vMat == 4.0 && dot(vNor, uEyeW - vW) < 0.0) discard;
  if (uDecalOn > 1.5 && uDecalOn < 2.5) { vec4 t = texture(uScreen, vUv); outColor = vec4(t.rgb * t.a * uDecalK, 0.0); return; }
  // a hologram's page (room-holo.js): its own light, laid over what's behind it, as strong as it's asked
  // (blended in linear light a pane nine parts solid let a bright wall through as if it were six, so its cover is
  // worked out as the eye sees it)
  if (uDecalOn > 3.5) {
    vec4 t = texture(uScreen, vUv, -0.6);
    float a = t.a * uDecalK;
    if (a < 0.02) discard;
    if (uDecalOn > 4.5) a = 1.0 - pow(1.0 - min(a, 1.0), 2.2);   // 5: the target is in linear light
    outColor = vec4(t.rgb * a, a); return;
  }
  // foil: lettering over a picture, lit by nothing, a bright band running across it as you move and as time goes, and
  // gone from far enough round to the side (gl/room-renderer.js mode 8, z up here and in metres)
  if (uDecalOn > 2.5) {
    vec4 t = texture(uScreen, vUv);
    if (t.a < 0.01) discard;
    vec3 fn = normalize(vNor), e = normalize(uEyeW - vW), rt = normalize(vec3(-fn.y, fn.x, 0.0) + vec3(1e-5, 0.0, 0.0));
    float side = dot(e, rt), off = abs(side) + 0.35 * max(0.0, abs(e.z) - 0.45), vis = 1.0 - smoothstep(0.5, 0.74, off);
    float pm = 1.0 / max(uLampM, 1e-5), along = dot(vW, rt) * pm;
    float band = pow(max(0.0, sin((along * 1.6 + vW.z * pm * 0.8) * 6.2831853 - side * 12.0 - uFoilT * 0.7)), 14.0);
    float glint = 0.94 + 0.06 * sin(uFoilT * 2.7 + along * 31.0);
    vec3 c = t.rgb * glint * (1.0 + band * 0.8) + vec3(1.0, 0.86, 0.55) * band * 0.3;
    float a = t.a * vis * clamp(uDecalK, 0.0, 1.0);
    outColor = vec4(c * a, a);
    return;
  }
  if (uDecalOn > 0.5) { vec4 t = texture(uScreen, vUv); if (t.a < 0.06) discard; if (vCol.r < 0.5 && t.a < stipple()) discard; base = pow(t.rgb, vec3(2.2)); }   // (a 'soft' one, a spill on the floor, is stippled by its alpha as the fire is below)
  // lava (the note over EMISSIVE)
  if (uRoomLit > 0.5 && (vMat == 54.0 || vMat == 55.0)) {
    float d = clamp(vCol.r, 0.0, 1.0), h = (vMat == 55.0 ? 1.14 : 1.0) * pow(max(base.r / max(d, 1e-4), 0.0), 0.45) * (0.84 + 0.16 * sin(uT * 0.55 + base.g / max(vCol.g, 1e-4) * 47.0)) * (0.35 + 0.65 * d) * smoothstep(0.0, 0.25, d);
    put(mix(mix(vec3(0.01, 0.004, 0.003), vec3(0.34, 0.022, 0.004), smoothstep(0.14, 0.42, h)), mix(vec3(1.1, 0.16, 0.012), vec3(1.5, 0.56, 0.07), smoothstep(0.7, 1.0, h)), smoothstep(0.4, 0.68, h)));
    return;
  }
  // the fire: its see-through edges stippled by a pixel's own threshold (the solid pass doesn't blend), so a flame thins
  // out at its rim as the Stage's does instead of stopping at a hard cut-out; GLASS's MSAA and TAA soften the grain
  if (uRoomLit > 0.5 && vMat == 43.0) {
    vec4 fc = fireAt(vUv);
    float th = stipple();
    if (fc.a < 0.04 || fc.a < th * 0.85) discard;
    outColor = vec4(lifted(fc.rgb), 1.0);
    return;
  }
  if (uRoomLit > 0.5 && vMat == 42.0) {
    // (in a baked room a shade or a bulb is the colour of its light, not white: a coloured one keeps its own)
    float mx = max(base.r, max(base.g, base.b)), sat = (mx - min(base.r, min(base.g, base.b))) / max(mx, 1e-4);
    put(base * uLampDim * (uVolOn > 0.5 ? mix(vec3(0.8, 0.56, 0.3), vec3(1.0), smoothstep(0.55, 0.85, sat)) : vec3(1.0)));
    return;
  }
  // frosted glass: the day through it and nothing else (gl/room-renderer.js material 41)
  if (uRoomLit > 0.5 && vMat == 41.0) { outColor = vec4(finish(base * (uDayAmb * uDayK * 0.3 + vec3(0.03))), 1.0); return; }
  if (vMat == 40.0 || vMat == 42.0 || vMat == 43.0 || vMat == 54.0 || vMat == 55.0) { outColor = vec4(uRoomLit > 0.5 ? lifted(finish(base)) : pow(base, vec3(1.0 / 2.2)), 1.0); return; }
  // ── THE GRAIN UP CLOSE (one call site) ──────────────────────────────────────────────────────
  // Read in the picture's UVs (turned a quarter where its grain runs along u), so the layer lies as the picture does.
  // Its normal comes back along the layer's u and against its v, and is leaned onto ROOM's own (rn, below) along the
  // directions those run across the surface, worked out from the derivatives (as gl/ballpark.js leans its lettering).
  // The multiplier goes on the picture here; roomLight doesn't change (it's shared with the figures). The all-round
  // light of a room without ROOM's takes the colour only.
  // The picture's own relief leans it first, along the same two directions. It needs no fade: its mips flatten it.
  vec3 det = vec3(1.0, 0.0, 0.0), dT = vec3(0.0), dB = vec3(0.0), rel = vec3(0.0);
  bool grain = uDetOn > 0.5 && uDetP.x >= 0.0 && (uDetP.w < 0.5 || uSoft.w > 0.0);
  float softK = uDetOn > 0.5 ? (uDetP.w > 0.5 ? uDetP.w : vMat == 1.0 ? 1.0 : 0.0) : 0.0;
  if ((grain || uRelK > 0.0) && uGlassOn < 0.5) {
    vec3 fn = normalize(vRN), q1 = cross(fn, rpDx), q2 = cross(rpDy, fn);
    vec3 gu = q2 * uvDx.x + q1 * uvDy.x, gv = q2 * uvDx.y + q1 * uvDy.y;   // which way u and v grow along the surface
    bool turn = uDetP.z > 0.5;
    vec2 t = turn ? vUv.yx : vUv, tx = turn ? uvDx.yx : uvDx, ty = turn ? uvDy.yx : uvDy;
    vec3 a = turn ? gv : gu, b = turn ? gu : gv;
    if (uRelK > 0.0 && dot(gu, gu) > 1e-12 && dot(gv, gv) > 1e-12) {
      vec2 l = (textureGrad(uRelTex, vUv, uvDx, uvDy).rg * 255.0 - 128.0) / 127.0 * uRelK;
      // (the sign: a mirror's picture and a face seen from behind turn the screen's two directions over)
      rel = (normalize(gu) * l.x + normalize(gv) * l.y) * sign(dot(rpDx, q2));
    }
    // a carpet or a rug is laid in the room's metres, along whichever two of its axes the face lies in
    bool metric = uDetP.w > 3.5 || (uDetP.w > 1.5 && uDetP.w < 2.5);
    if (metric) {
      vec3 an = abs(fn);
      a = an.y > 0.5 || an.z > an.x ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
      b = an.y > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
      t = vec2(dot(vRP, a), dot(vRP, b)); tx = vec2(dot(rpDx, a), dot(rpDx, b)); ty = vec2(dot(rpDy, a), dot(rpDy, b));
    }
    if (grain && dot(a, a) > 1e-12 && dot(b, b) > 1e-12) {
      dT = normalize(a); dB = -normalize(b);
      float dm = length(uEyeW - vW) / max(uLampM, 1e-5);
      // INTO THE PILE: down the line of sight from the tips until it meets a tuft, so near ones stand in front of far ones.
      // Only close to, where a tuft is more than a pixel or two across
      if (metric && uDetP.w < 4.5 && uSoft.z > 0.0 && dm < 4.0) {
        vec3 e = normalize(uEye - vRP);
        float up = max(dot(e, fn), 0.28), z = 1.0, last = 1.0, h = 1.0, lh = 1.0;
        vec2 go = vec2(dot(e, a), dot(e, b)) / up * uSoft.z * (1.0 - smoothstep(2.4, 4.0, dm));
        for (int i = 0; i < 9; i++) {
          h = detHeight((t - go * (1.0 - z)) * uDetP.y, uDetP.x, tx * uDetP.y, ty * uDetP.y);
          if (h >= z) break;
          last = z; lh = h; z -= 0.11;
        }
        float over = max(h - z, 0.0), under = max(last - lh, 0.0);
        z = mix(z, last, over / max(over + under, 1e-4));
        t -= go * (1.0 - z);
      }
      det = detailAt(vec3(t, 0.0), vec3(1.0, 0.0, 0.0), vec3(0.0, -1.0, 0.0), vec3(tx, 0.0), vec3(ty, 0.0), uDetP.x, uDetP.y,
        (uDetP.w > 0.5 ? uSoft.w * (uDetP.w == 4.0 ? 0.6 : 1.0) : uDetStr) * (1.0 - smoothstep(uDetFade.x, uDetFade.y, dm)));
      base *= det.x;
    }
  }
  if (vMat == 53.0) base = banknote(vCol, vUv, max(length(uvDx * vec2(156.0, 66.0)), length(uvDy * vec2(156.0, 66.0))));
#ifdef WARP
  vec3 wGlow = vec3(0.0);
  if (vWk.y > 0.0) base = warpSkin(base, wqN / max(length(wqN), 1e-12), wGlow);
#endif
  vec3 n = normalize(vNor);
  // the sun itself, through the room's windows, its lamps on or off. ONE CALL SITE. A room that has it keeps a third of the
  // flat sun below, which lights every floor in it whether or not the sun gets there
  // (nor on the back of a face: the hairline where a ceiling meets its wall shows the next room's floor from under it)
  vec3 beam = uShutOn > 0.5 || uSunTo.w < 0.5 || dot(vNor, uEyeW - vW) < 0.0 ? vec3(0.0) : uSunC * sunIn(vRP, normalize(vRN));
  float sun = max(dot(n, normalize(uSun + vec3(0.0, 0.0, 1e-4))), 0.0) * length(uSun) * (uSunTo.w > 0.5 ? 0.12 : 0.35) * uDayK;
  float up = 0.65 + 0.35 * n.z;
  // ONE LAMP AT A TIME, from where it hangs: a little of it all round still, so a corner isn't black, and the rest
  // falling off with the distance in metres and turned by the surface's facing, as a room's own lamps light it on the
  // Stage. With no lamps given (a box, a room still building), the old all-round tint.
  vec3 lamps = uRoomLit > 0.5 ? vec3(0.0) : uGLampN > 0 ? uLamp * 0.3 : uLamp;
  for (int i = 0; i < 6; i++) {
    if (uRoomLit > 0.5 || i >= uGLampN) break;
    vec3 dl = uGLampP[i].xyz - vW;
    float dm = length(dl) / max(uLampM, 1e-5);
    float face = 0.35 + 0.65 * max(dot(n, normalize(dl)), 0.0);
    lamps += uLamp * uGLampP[i].w * face / (1.0 + dm * dm * 0.22);
  }
  // the vats' own light, from the nearest point of each column's axis, falling off over a few metres (gl/room-renderer.js)
  float perM = 1.0 / max(uLampM, 1e-5);
  vec3 gspec = vec3(0.0), gE = normalize(uEyeW - vW);
  for (int k = 0; k < 6; k++) {
    if (k >= uVatN) break;
    vec4 P = uVatP[k], C = uVatC[k];
    vec3 L = vec3(P.x, P.y, clamp(vW.z, P.z, P.z + C.w)) - vW;
    float dm = max(length(L) * perM, 1e-3), fall = smoothstep(3.4, 0.3, dm) / (1.0 + 2.2 * dm * dm);
    if (fall <= 0.0) continue;
    // a glow (glowLight: a MORPHEX pod's ring, a stage's flame) is a plain point, its w below 0, with no caustic in it
    float cs = P.w < 0.0 ? 0.625 : vatCaustic(vW * perM, n, uVatT + float(k) * 3.7);
    lamps += C.rgb * C.rgb * fall * max(0.0, dot(n, normalize(L)) * 0.7 + 0.3) * (0.5 + 0.8 * cs);
    // and its highlight, as gl/room-renderer.js gives a stage glow one
    gspec += C.rgb * C.rgb * fall * pow(max(dot(n, normalize(normalize(L) + gE)), 0.0), 40.0) * 0.5;
  }
  // ROOM'S LIGHT (gl/room-light.js, one call site): the room's own lamps, tinted, with a highlight by material, the
  // comic bands and ACES, as the Stage lights it. The day comes in only as far as the room lets it (uDayK), and the
  // vats' and glows' light above rides on the diffuse.
  vec3 shDiff = vec3(0.0), shSpec = vec3(0.0); float shFres = 0.0;   // the light on a pane's shutters, for the one shutterAt below
  if (uRoomLit > 0.5) {
    vec3 rn = normalize(vRN), rv = normalize(uEye - vRP), diff, spec;
    if (det.y != 0.0 || det.z != 0.0) rn = normalize(rn + dT * det.y + dB * det.z);
    { float cn = length(fwidth(rn)), k = cn / max(length(fwidth(vRP)), 1e-5);  // a seam is no curve (room-renderer.js)
      gCurve = smoothstep(0.004, 0.03, cn) * (1.0 - smoothstep(0.12, 0.25, cn)) * (1.0 - smoothstep(60.0, 120.0, k)); }
    // (after gCurve: a joint's edge taken for a curve would put the comic look's hard glint down every seam)
    rn = normalize(rn + rel);
    float mL = vMat;
    if (vMat == 50.0) { rn = grainNormal(rn, vRP * 650.0, 0.22); mL = 5.0; }
    else if (vMat == 51.0) { vec3 q = vec3(vUv.x * 14.0, vUv.y * 2600.0, 0.0); rn = grainNormal(rn, q, 0.12); base *= 0.9 + 0.16 * grainNoise(q * vec3(1.0, 0.6, 1.0)); mL = 6.0; }
    else if (vMat == 53.0) mL = 13.0;   // paper: matte
    roomLight(vRP, rn, rv, mL, diff, spec);
    if (uVolOn > 0.5) { float pane; vec3 b = bakedLight(vRP, rn, normalize(vRN), pane); diff = diff * pane + b; }
    // grout isn't glazed: a glossy tile's joint that caught a lamp was one pixel past white, and the bloom made it a glowing dot
    if (vMat == 4.0) spec *= 1.0 - smoothstep(0.05, 0.3, length(rel));
    // the vats' and glows' light; the day comes in only through the panes and the bounce (roomDay), as on the Stage. The
    // street's day and sun here as well washed a sealed vat hall grey at noon (seen 2026-11-28).
    diff += lamps;
    spec += gspec;
    // the occlusion takes the bounce and half the lamps, as gl/room-post.js darkens the lit picture
    float ao = aoHere();
    diff *= mix(1.0, ao, 0.5); vec3 aAmb = uAmb * ao;
    // the sun after it: occlusion is what the all-round light can't reach, and the sun comes one way
    if (beam.r > 0.0) {
      vec2 sp = specOf(mL);
      diff += beam * max(dot(rn, uSunTo.xyz), 0.0);
      spec += beam * pow(max(dot(rn, normalize(uSunTo.xyz + rv)), 0.0), sp.x) * sp.y * 0.6;
    }
    // chrome (45) and a mirror (48) out of a probe: the room painted by the reflected ray, as gl/room-renderer.js draws it with none
    // a mirror this frame's pass was drawn for: that picture, tinted by the silvering
    if (vMat == 48.0 && uMirrorOn > 0.5 && abs(dot(uMirrorPl.xyz, vRP) - uMirrorPl.w) < 0.02 && dot(rn, uMirrorPl.xyz) > 0.95) {
      outColor = vec4(texture(uMirror, viewUv()).rgb * base, 1.0);
      return;
    }
    // polish (49): the room off the probe's sharpest mips, a dark face an engraving dulled and blurred (gl/room-renderer.js)
    if (vMat == 49.0 && uProbeOn > 0.5) {
      vec3 rf = reflect(-rv, rn);
      float lum = dot(base, vec3(0.3, 0.55, 0.15)), cut = 1.0 - smoothstep(0.05, 0.22, lum), fr = fresnelOf(rn, rv);
      vec3 env = probeEnv(vRP, rf, mix(0.7, 2.6, cut), 1.6) * 1.35;
      put(env * base * mix(0.85, 1.0, fr) + env * fr * 0.2 + (aAmb + diff) * base * mix(0.3, 0.12, cut) + spec * mix(2.2, 0.3, cut));
      return;
    }
    // chrome off the probe: steel, the room off the blurred mips, half its colour taken out by the metal's grey
    if (vMat == 45.0 && uProbeOn > 0.5) {
      vec3 rf = reflect(-rv, rn);
      vec3 envL = probeEnv(vRP, rf, 1.7, 1.4);
      envL = mix(vec3(dot(envL, vec3(0.333))), envL, 0.5);
      float fr = fresnelOf(rn, rv), grain = 0.94 + 0.06 * sin(dot(vRP, vec3(173.0, 61.0, 191.0)));
      put(envL * base * mix(0.48, 0.85, fr) * grain + envL * fr * 0.12 + (aAmb + diff) * base * 0.3 + spec * 1.1);
      return;
    }
    if (vMat == 48.0 && uProbeOn > 0.5) { put(probeEnv(vRP, reflect(-rv, rn), 0.6, 1.4) * base + spec * 0.6); return; }
    // carbon fibre (46): a 2x2 twill of 9 mm tows under lacquer on the face's own metres (vUv), the two sets of tows
    // catching the light out of step (gl/room-renderer.js)
    if (vMat == 46.0) {
      vec2 q = vUv * 110.0, c = fract(q);
      bool warp = mod(floor(q.x) + floor(q.y), 4.0) < 2.0;
      float tow = sin((warp ? c.y : c.x) * 3.14159), k = 1.0 - smoothstep(0.35, 1.0, length(fwidth(q)));
      float s = 0.5 + 0.5 * sin(dot(rv, vec3(3.1, 1.7, 2.3)) * 2.2 + (warp ? 1.7 : 0.0));
      float hh = mix(0.8, (0.45 + 0.55 * tow) * mix(0.55, 1.4, s), k), fr = fresnelOf(rn, rv);
      put(base * hh * (aAmb + diff) + spec * 1.4 + (aAmb + diff) * fr * 0.18);
      return;
    }
    if (vMat == 45.0 || vMat == 48.0 || vMat == 49.0) {   // (polish too, or with no probe it's plain bright paint)
      vec3 rf = reflect(-rv, rn);
      float ru = rf.y, fr = fresnelOf(rn, rv);
      vec3 env = mix(vec3(0.16, 0.12, 0.08), vec3(0.05, 0.05, 0.055), smoothstep(-0.25, -0.03, ru));
      env = mix(env, vec3(1.05, 1.08, 1.12), smoothstep(-0.03, 0.0, ru) * (1.0 - smoothstep(0.1, 0.2, ru)));
      env = mix(env, vec3(0.42, 0.43, 0.45), smoothstep(0.12, 0.22, ru));
      env += vec3(1.3, 1.32, 1.35) * smoothstep(0.7, 0.85, ru) * (1.0 - smoothstep(0.95, 1.0, ru));
      env *= 0.8 + 0.35 * smoothstep(0.2, 0.9, sin(dot(rf.xz, vec2(9.0, 7.0)) + vRP.y * 0.7));
      env += (aAmb + diff) * 0.12;
      if (vMat == 48.0) { put(env * base + spec * 0.6); return; }
      env = mix(vec3(0.36), env, 0.5);
      put(env * base * mix(0.6, 0.95, fr) + (aAmb + diff) * base * 0.25 + spec * 1.1);
      return;
    }
    // a pane under its shutters or blinds: the covering, or nothing where the glass is clear (the view through it stands)
    // (shutterAt is called once, below: a second copy of it is its scenes compiled twice over)
    if (uShutOn > 0.5) { shDiff = diff; shSpec = spec; shFres = fresnelOf(rn, rv); }
    else {
    if (uGlassOn > 0.5) {
      // a one-way pane (uv from 400, gl/room-renderer.js): silvered from the side its normal faces, smoked glass from behind
      if (vUv.x > 350.0) {
        float a = dot(normalize(vNor), normalize(uEyeW - vW)) > 0.0 ? 0.97 : 0.22;
        vec3 rf = reflect(-rv, rn), env = mix(vec3(0.14, 0.11, 0.1), vec3(0.6, 0.6, 0.63), smoothstep(-0.15, 0.45, rf.y));
        vec3 c = a > 0.5 ? finish(env * base * 0.7 + spec * 0.9) : finish(base * 0.05);
        outColor = vec4(c * a, a);
        return;
      }
      // a liquid (44): light through a drink, its colour deepening with depth, a clear one mostly seen through (gl/room-renderer.js)
      if (vMat == 44.0 && vUv.y > 50.0) {
        // the pipe's gel (panels/pipe-goo.js, uv.y 99): the vat fluid's look on a surface. It's thicker the more square
        // on you look through it (a blob's middle), lit from inside in its own colour, clear and pale at its rims;
        // vUv.x is how dense the layer is, so a core inside a skin stacks up into a jelly's depth
        float fr = fresnelOf(rn, rv), nv = abs(dot(rn, rv)), thick = mix(0.3, 1.0, nv * nv) * clamp(vUv.x, 0.0, 1.0);
        // light shining through it: the lamps behind a strand glow out of its thin rims, the jelly's own colour, brighter
        // than it is lit from the front, so a thread reads as lit through and a pile as a lump of lit jello
        vec3 thru = mix(base, vec3(1.0), 0.25) * (0.35 + 1.4 * dot(lamps, vec3(0.333))) * pow(1.0 - nv, 1.5);
        vec3 g = base * (0.4 + uAmb * 1.5 + diff * 0.55) * (0.6 + 0.9 * thick) + thru * 0.9 + mix(base, vec3(1.0), 0.55) * fr * 0.5;
        float a = clamp(0.38 + 0.5 * thick + 0.3 * fr, 0.0, 0.94);
        outColor = vec4(finish(g + spec * 1.8) * a, a);
        return;
      }
      if (vMat == 44.0) {
        float fr = fresnelOf(rn, rv), lum = dot(base, vec3(0.299, 0.587, 0.114));
        vec3 tr = pow(base, vec3(1.7));
        float a = clamp(mix(0.82, 0.14, smoothstep(0.55, 0.92, lum)) + 0.2 * fr, 0.0, 0.95);
        outColor = vec4(finish(tr * (uAmb * 1.6 + diff * 0.55) + tr * 0.22 + spec * 1.5) * a, a);
        return;
      }
      // steam (47, gl/room-plumbing.js): a soft puff, how thick in vUv.x, thinning to nothing at its rim (vUv.y)
      if (vMat == 47.0) {
        float rim = clamp(vUv.y, 0.0, 1.0), a = clamp(vUv.x, 0.0, 1.0) * (1.0 - rim) * (1.0 - rim);
        outColor = vec4(finish(base * (0.5 + uAmb * 0.9 + diff * 0.5)) * a, a);
        return;
      }
      if (vMat == 52.0) {
        vec3 rf = reflect(-rv, rn);
        float fr = fresnelOf(rn, rv), ru = rf.y;
        float soft = smoothstep(0.05, 0.4, ru) * (1.0 - smoothstep(0.7, 0.98, ru)), sharp = smoothstep(0.42, 0.52, ru) * (1.0 - smoothstep(0.6, 0.7, ru));
        float a = clamp(0.05 + 0.6 * fr + 0.16 * soft + 0.22 * sharp + min(0.4, dot(spec, vec3(0.333))), 0.0, 0.94);
        vec3 c = vec3(0.92, 0.97, 1.0) * (0.35 * soft + 0.6 * sharp + 0.25 * fr) + spec * 1.6 + uAmb * 0.15;
        outColor = vec4(finish(c) * a, a);
        return;
      }
      outColor = roomGlass(spec + lamps * 0.3, fresnelOf(rn, rv)); outColor.rgb *= outColor.a; return;
    }
    // cloth: the light its standing fibres catch where you look across them (gl/room-mesh.js ROOM_SOFT), and a pile's lay
    if (softK > 0.0 && uSoft.x + uSoft.y > 0.0) {
      vec3 fn = normalize(vRN);
      float nv = clamp(dot(normalize(mix(fn, rn, 0.5)), rv), 0.0, 1.0), g = 1.0 - nv, fz = g * g * g, vel = softK == 3.0 ? 1.0 : 0.0;
      if (fn.y > 0.5 && (softK == 2.0 || softK == 4.0)) {
        // looking against the lay you see down between the tufts, and with it their sides
        vec2 e = rv.xz / max(length(rv.xz), 1e-3) * sqrt(max(1.0 - rv.y * rv.y, 0.0));
        base *= 1.0 + uSoft.y * dot(pileLay(vRP.xz, softK), e);
      }
      base *= 1.0 - vel * 0.45 * uSoft.x * nv;
      base += mix(base, vec3(dot(base, vec3(0.333)) + 0.06), 0.35) * fz * uSoft.x * (1.0 + 1.6 * vel);
    }
    put(base * (aAmb + diff) W_GLOW + spec * (mL == 6.0 ? base * 1.6 + 0.2 : vec3(1.0)));
    return;
    }
  } else if (uShutOn > 0.5) shDiff = uDayAmb * uDayK * up + vec3(sun) + lamps;
  // a pane under its shutters or blinds in a room with its lamps off: the covering lit by the day and whatever lamps
  // reach it, since ROOM's light isn't set up for an unlit room
  if (uShutOn > 0.5) { vec4 sh = shutterAt(shDiff, shSpec, shFres); if (sh.a <= 0.0) discard; outColor = vec4(sh.rgb, 1.0); return; }
  vec3 lit = base * (uDayAmb * uDayK * up + vec3(sun) + lamps + beam * max(dot(normalize(vRN), uSunTo.xyz), 0.0));
  if (uGlassOn > 0.5) {
    float fr = pow(1. - abs(dot(n, normalize(uEyeW - vW))), 4.), a = vMat==44. && uVatN<1 ? .7 : clamp(.1 + .6 * fr, 0., .85);
    // (a drink with the lamps off keeps its colour; a vat's still fill has the fluid layer's)
    outColor = vec4(pow(lit * .5 + (uDayAmb + lamps) * fr * .6, vec3(1. / 2.2)) * a, a);
    return;
  }
  outColor = vec4(pow(lit, vec3(1. / 2.2)), 1.);
}`, 'outColor');

// A room as a lit box, for lod 1: its four walls, floor and ceiling, facing in, in the room renderer's frame.
// `L` is a roomLayout; `tone` the walls' colour (linear).
export function roomBox(L, tone = [0.42, 0.38, 0.33], floorTone = [0.22, 0.17, 0.13]) {
  const b = createBatch(64), w = L.w / 2, d = L.d, h = L.h;
  const quad = (pts, n, col) => {
    const P = pts.map(([u, v, y]) => L.world(u, v, y)), N = [L.r[0] * n[0] - L.f[0] * n[1], n[2], L.r[2] * n[0] - L.f[2] * n[1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const o = b.n * STRIDE, p = P[i];
      b.data.set([p[0], p[1], p[2], N[0], N[1], N[2], 0, 0, col[0], col[1], col[2], 0], o);
      b.n++;
    }
  };
  quad([[-w, 0, 0], [w, 0, 0], [w, d, 0], [-w, d, 0]], [0, 0, 1], floorTone);
  quad([[-w, 0, h], [-w, d, h], [w, d, h], [w, 0, h]], [0, 0, -1], tone.map((c) => c * 1.15));
  quad([[-w, d, 0], [w, d, 0], [w, d, h], [-w, d, h]], [0, -1, 0], tone);
  quad([[-w, 0, 0], [-w, d, 0], [-w, d, h], [-w, 0, h]], [1, 0, 0], tone.map((c) => c * 0.9));
  quad([[w, 0, 0], [w, 0, h], [w, d, h], [w, d, 0]], [-1, 0, 0], tone.map((c) => c * 0.9));
  // and the front: a room whose street door is in a side wall is seen across its front wall from that door. Through
  // a door the doorway's own wall is cut away (drawPortals' clip), so a closed box opens on the side you look in from
  quad([[-w, 0, 0], [-w, 0, h], [w, 0, h], [w, 0, 0]], [0, 1, 0], tone.map((c) => c * 0.95));
  return b;
}
// '#rrggbb' to linear [r, g, b], or null
export function linearHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2));
}

// THE PORTAL: a street door seen from the street. The building's model is solid, so its rooms, drawn on the scene's
// depth buffer, are hidden behind its walls (doors included). So the rooms behind a street door are drawn again into a
// target of their own, from the same camera, cut at the doorway's plane, and the doorway is filled with that picture:
// a quad on the scene's depth buffer, so a lamp post in front of the door still stands in front of it, and the
// leaves (glass/street-doors.js, decals, after this) stand in front of both. You see the lobby with true parallax as
// you walk past, whether it's the room's box (lod 1) or its whole mesh (lod 0).
// ⚠ PULLED ALONG THE LINE OF SIGHT, NOT SET OUT FROM THE WALL. What a model draws in its doorway is mesh lifted
// toward the eye (windshield.js DETAIL_LIFT, 0.02), and a portal stood a few millimetres off the wall lost to it.
// Moving each corner toward the eye leaves it where it is on the screen and only brings its depth forward, so the
// jambs still frame it and only the back of their reveal is covered.
const PVS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
uniform vec3 uEye;
uniform float uPull;
void main() {
  vec3 d = uEye - aPos;
  float l = length(d);
  gl_Position = uVP * vec4(aPos + d / max(l, 1e-5) * min(uPull, l * 0.5), 1.0);
}`;
const PORTAL_PULL = 0.03;
const PFS = linearOut(`#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uView;   // the viewport the scene is drawn in: x, y, w, h
uniform vec4 uFog;    // rgb, and a > 0 for a pane whose room isn't loaded: frosted glass instead of the room
out vec4 outColor;
void main() {
  if (uFog.a > 0.5) {
    // a soft lighter band down the pane, so it reads as glass and not a painted panel
    float s = 0.92 + 0.08 * sin(gl_FragCoord.x * 0.013 + gl_FragCoord.y * 0.004);
    outColor = vec4(uFog.rgb * s, 1.0); return;
  }
  outColor = vec4(texture(uTex, (gl_FragCoord.xy - uView.xy) / uView.zw).rgb, 1.0);
}`, 'outColor');
// the colour the target is cleared to: a room's dark, behind anything a room doesn't cover
const PORTAL_CLEAR = [0.07, 0.055, 0.05];

// The mean colour of a painted texture, so a textured batch reads as its material at a glance: the lit box's tone,
// and a part's colour until its picture is up (INTERIOR_LIGHT.tex) or with the pictures off.
export function meanColour(canvas) {
  try {
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(4, 4) : Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
    const x = c.getContext('2d'); x.drawImage(canvas, 0, 0, 4, 4);
    const px = x.getImageData(0, 0, 4, 4).data, s = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) s[k] += px[i + k];
    return s.map((v) => Math.pow(v / 16 / 255, 2.2));
  } catch { return [0.6, 0.6, 0.6]; }
}

// Declared for GLASS's prewarm (programs.js), so a street with rooms drawn in it doesn't compile this cold at its first draw.
// The plain one (room-shutters.js SHUT_PLAIN), which draws every room until one has a display's scene to show.
const FS_PLAIN = FS.replace('#version 300 es\n', '#version 300 es\n#define SHUT_PLAIN\n');
declareProgram(VS, FS_PLAIN);
// The room with its furniture changing (gl/warp-glsl.js). ⚠ A PROGRAM OF ITS OWN, not a branch: its skins were six seconds
// more of a cold compile (10 s to 16, 2026-12-26), and everybody would have paid that at login, on something or not.
const VS_WARP = VS.replace('#version 300 es\n', '#version 300 es\n#define WARP\n');
const FS_WARP = FS.replace('#version 300 es\n', '#version 300 es\n#define WARP\n');
const FS_PLAIN_WARP = FS_PLAIN.replace('#version 300 es\n', '#version 300 es\n#define WARP\n');

// ROOM's light in GLASS (docs/proposals/one-world-interiors.md): 'room' 0 puts back the old all-round light for an A/B
// (globalThis.__interiorLight = INTERIOR_LIGHT); 'lampK' is the room's lamps' strength as the figures in it take them
// (freelook-view.js owFigTick, 0.6), 'amb' the bounce round a lit room, as the Stage's at night.
// 'ink' the comic look's outline round a lit room's walls and furniture, as gl/room-renderer.js draws it first.
// 'ao' the occlusion's share in a room (ROOM_POST.ao), 'aoR' its reach in metres (ROOM_POST.aoRadius), 'lift' how far past
// white the brightest of a lit room goes for GLASS's bloom.
// 'probe' bakes a lit room's chrome a cube of it (at 'probeSize'); 'mirror' draws the mirror most in view in a room you're inside.
// 'tex' draws a textured material with its painted picture rather than its mean colour (docs/proposals/material-detail.md
// phase 1); 'texUp' is how many new pictures go up to the GPU a frame, about a millisecond each with their mips.
// 'floorPull' 0 pulls every face of the room you're in toward the eye by its own slope again (floorPullOf), and leaves the
// comic line at the depth of the edge it's round (gl/ink.js landed).
export const INTERIOR_LIGHT = { floorPull: 1, measureKeep: 1, staticUp: 1, spend: 1, keepMB: 128, upMB: 1, tex: 1, texUp: 2, room: 1, lampK: 0.6, amb: [0.05, 0.05, 0.055], ink: 1, ao: 1, aoR: 0.4, lift: 1.2, probe: 1, probeSize: 128, mirror: 1, dof: 0.6, probeEvery: 1500, wins: 0.4, winBounce: 0.1, winCap: 3, people: 1, annex: 1, flame: 0.7, shutters: 1, mirrorRes: 0.5, detail: 0.45, detailFade: [6, 14], relief: 2.5, soft: 1, fuzz: 0.7, lay: 0.14, pile: 0.014, nap: 1, bake: 1, bakeK: 0.17, bakeOff: 0.65 };
// 'bake' a room with a `mood` (flags.room.mood) lit by the light baked into it (gl/room-bake.js), 0 by its six lamps as
// every other room is; 'bakeK' how bright the middle of such a room is with its lamps full up, 'bakeOff' how many cells off a face it's read
// 'relief' how far a painted material's joints, grout and seams lean the light (gl/room-relief.js), 1 their true depth, 0
// the picture alone; off wherever RENDER_TUNE.glDetail is, so off on a phone. Pushed past true: at 1 a 2.5 mm grout line,
// two texels wide and lit from all over a room, didn't show from standing height
// 'detail' the strength of the facades' grain over a room's painted materials up close, times RENDER_TUNE.glDetail (so off
// on a phone as it is there), 0 the picture before it. Under the facades' 1: a room's picture is already sharp at arm's
// length, and at 1 the grain swamped it; 'detailFade' the metres from the eye over which it fades out
// (docs/proposals/material-detail.md phase 4, gl/room-mesh.js ROOM_DETAIL)
// 'measureKeep' a room's probe and mirror measures kept on its batches (measuresOf); 0 measures every upload
// 'staticUp' a room's part sent in one bufferData with its data (part); 0 sizes the buffer and then fills it
// 'keepMB' the GPU memory the rooms held may take before the longest unseen go (keepWithin); 0 drops after KEEP_FRAMES
// 'spend' lets a room's vertices in memory go once they're on the GPU (room-interiors.js); 0 keeps both copies
// 'upMB' the most of a room's mesh sent to the GPU a frame (pump), a bigger part going up in slices behind its box and
//   rooms walked toward sent ahead; 0 sends a room whole the frame it's wanted
// 'mirrorRes' the mirror's picture as a share of the frame's size (0.25 to 1)
// 'shutters' a room's shutters and blinds over its own panes (gl/room-shutters.js), as the Stage draws them
// 'flame' how a fireplace burns, 0 the pilot to 1 full, as the Stage's dial starts it (room-stage.js flame)
// 'annex' an en-suite lit by its own lamp inside its own box, as the Stage lights it
// 'people' you and whoever's in the room drawn into the mirror and the probe's sweep, as the Stage has them
// 'wins' the day through a lit room's panes, each an area light (gl/room-light.js): its strength, of the Stage's (0 off).
//   ⚠ NOT 1. Until 2026-12-24 a room built in the worker never sent its panes back (room-interiors.js MESH_FIELDS left
//   'windows' out), so the day had never lit a room in the game, only in the gates. Seen, the Stage's strength blew a
//   glass-walled flat out to white at noon: here a bright wall is pushed past white for GLASS's bloom ('lift'), where
//   the Stage only tone-mapped it. Tuned in the Room Lab at noon on a one-sash back room and a flat with three glass
//   walls (zone_hf_sitting_back, zone_hf_chainfree_u1).
// 'winBounce' the day's share of a windowed room's all-round light at noon (the Stage's 0.16)
// 'winCap' the most a room's panes count for together, in a pane's own 'k' (1 a sash, 3 a glass wall): past it more
//   glass spreads the day instead of adding to it (paneDay); 0 no cap
// 'dof' the lens's strength over the frame while you're inside (gl/glass-dof.js; Settings -> Depth of Field turns it off),
// 'probeEvery' ms between sweeps of the probe, one face a frame, so the lamps and the day keep up (0: baked once)
globalThis.__interiorLight = INTERIOR_LIGHT;
// (GLASS on foot is drawn in a worker, where the console can't reach: await __glassWorker.call('__interiorTune', { bake: 0 }))
globalThis.__interiorTune = (o = {}) => ({ ...Object.assign(INTERIOR_LIGHT, o) });
// the fire's dial: the Stage's own setting (room-stage.js keeps it as 'roomFlame'), read once and again when it changes
{
  const readFlame = () => { try { const v = localStorage.getItem('roomFlame'); if (v != null) INTERIOR_LIGHT.flame = Math.max(0, Math.min(1, Number(v) || 0)); } catch { /* private window */ } };
  readFlame();
  if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === 'roomFlame') readFlame(); });
}
// The layer's program, polled and never waited on (core/program.js layerProgramAsync). It's prewarmed with the context,
// but through Direct3D with a cold shader cache it took 61 s to link, and building the layer the moment a room came
// near asked LINK_STATUS at once: the page froze for that minute on a fresh login. Poll `ready()` each frame and build
// the layer with `p` once it's true; the rooms draw nothing until then.
export function interiorProgram(gl) {
  return layerProgramAsync(gl, VS, FS_PLAIN, 'interiors');
}
export function createInteriorLayer(gl, prebuilt = null) {
  // the rooms' parts on the GPU timer (gl/core/timer.js), each apart from 'rooms', the whole pass in context.js
  const timed = timerFor(gl);
  let prog = prebuilt || layerProgram(gl, VS, FS_PLAIN, 'interiors');
  let loc = {};
  const u = (n) => (n in loc ? loc[n] : (loc[n] = gl.getUniformLocation(prog, n)));
  const P = { u };
  const onceUniforms = () => { gl.useProgram(prog); gl.uniform1i(u('uProbe'), PROBE_UNIT); gl.uniform1i(u('uMirror'), MIRROR_UNIT); gl.uniform1f(u('uMirClipOn'), 0); gl.uniform1i(u('uSunMap'), SUN_MAP_UNIT); gl.uniform1i(u('uSunCity'), SUN_CITY_UNIT); };
  onceUniforms();
  // THE SHUTTERS' SCENES, only for a room that shows one. The first frame a room's display is lit asks for the full
  // program (scenesWanted), which compiles with nobody waiting on it; the display is its two colours till it's ready,
  // and then the full program draws every room, from the top of a frame. The vertex shader is the same and its
  // attributes have fixed locations, so the rooms' vertex arrays carry over.
  // The same for a room whose furniture is changing: asked for the first frame there's anything in your blood in a room
  // (warpWanted), with its ink and its depth, and till all three are in the furniture stays as it is.
  let wantScenes = false, wantWarp = false, hasScenes = false, hasWarp = false, next = null, inkW = null, depthW = null;
  const scenesWanted = (sh) => { if (sh && sh.kind > 0 && sh.drop > 0) wantScenes = true; };
  const warpWanted = (w) => { if (w) wantWarp = true; };
  const askVariant = () => {
    const s = wantScenes, w = wantWarp;
    const p = w ? (s ? layerProgramAsync(gl, VS_WARP, FS_WARP, 'interiors changing, with scenes') : layerProgramAsync(gl, VS_WARP, FS_PLAIN_WARP, 'interiors changing')) : layerProgramAsync(gl, VS, FS, 'interiors with scenes');
    if (w && !inkW) { inkW = layerProgramAsync(gl, INK_WARP_VS, INK_CUT_FS, 'interiors ink, changing'); depthW = layerProgramAsync(gl, DEPTH_WARP_VS, DEPTH_FS, 'interiors depth, changing'); }
    return { p, s, w };
  };
  const takeScenes = () => {
    if (wantScenes === hasScenes && wantWarp === hasWarp) return;
    if (!next || next.s !== wantScenes || next.w !== wantWarp) next = askVariant();
    if (!next.p.ready() || (next.w && !(inkW.ready() && depthW.ready()))) return;
    const was = prog;
    prog = next.p.p; loc = {}; hasScenes = next.s; hasWarp = next.w; next = null;
    onceUniforms(); gl.deleteProgram(was);
  };
  // a room's rows, once there's a program to draw them with
  const warpOf = (r) => (hasWarp && r.warp && r.warp.n > 0 ? r.warp : null);
  const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), faceM = new Float32Array(16), mirVP = new Float32Array(16);
  const probes = new Map();   // room key -> { t, fb, rb, size, p, min, max, baked }
  let chromeCube = null;      // the chrome figure's mirror (chromePass): { t, fb, rb, size, next, filled }
  let mir = null;             // the mirror pass's target { t, fb, rb, w, h }, and this frame's mirror { key, n, d } or null
  let mirNow = null;
  let inkP;   // the ink's program, made the first time a comic room is drawn (undefined: not yet; null: it failed)
  const inkVP = new Float32Array(16), inkCol = [0.05, 0.045, 0.06];
  let lastVpIn = null, aoK = 0, dayNow = 1;
  const sky = [1, 1, 1], winP = new Float32Array(9), winN = new Float32Array(9), winA = new Float32Array(9), winB = new Float32Array(9), winK = new Float32Array(3);
  const eyeW = new Float32Array(3), viewPx = [1, 1], roomEnv = { eye: null, lamps: null, amb: INTERIOR_LIGHT.amb };
  // A LIT ROOM'S LAMPS as the Stage gives them (gl/room-renderer.js setLight): each lamp's own tint, a club rig's strobes, sweeps
  // and beats played on the clock, and the en-suite's lamp last, which lights only inside its box (uLampHome, uAnnex).
  // Call setAnnex after setRoomLight, which leaves the en-suite out.
  function roomLamps(r) {
    // (on the wall clock, gl/club-show.js showClock: a club's show, and a sweep's place, are the same for everyone in the room)
    const t = showClock(), K = INTERIOR_LIGHT.lampK, out = [], lv = Math.max(0, Math.min(1, r.lampLevel ?? 1)), baked = bakeOf(r), bk = baked && lv > 0 ? volK(baked, lv) / (AT_LAMP * K * lv * lv) : 1;
    for (const l of r.lamps) {
      // a lamp by the square of how far up the dimmer is, a fire by how it's burning (gl/room-renderer.js setLight)
      let p = l.p, k = (l.k ?? 1) * K * (l.fire ? INTERIOR_LIGHT.flame : lv * lv);
      const fx = l.fx;
      if (fx && fx.show) k *= showGain(fx.show, t, fx.bpm);
      if (fx && fx.show && fx.kind !== 'sweep') { /* the show's gain is the whole effect */ }
      else if (fx && fx.kind === 'strobe') { const ph = (t + (fx.off || 0)) % (fx.every || 14); k *= ph < (fx.on || 3.5) && (t * (fx.rate || 9)) % 1 < 0.22 ? 1 : 0; }
      else if (fx && fx.kind === 'sweep' && fx.c) { const a = t * (fx.speed || 0.5) + (fx.off || 0), [rx, rz] = fx.r || [2, 2]; p = [fx.c[0] + Math.cos(a) * rx, fx.c[1], fx.c[2] + Math.sin(a * 1.37) * rz]; }
      else if (fx && fx.kind === 'beat') k *= 0.45 + 0.55 * Math.exp(-((t * (fx.bpm || 124) / 60) % 1) * 5);
      out.push({ p, k: bk !== 1 && !l.fire ? k * bk : k, c: l.tint || l.c, show: fx && fx.show, live: !baked || l.fire ? 1 : 0 });
    }
    const A = INTERIOR_LIGHT.annex && r.annex && r.annex.lamp && r.annex.box ? r.annex : null;
    if (A && out.length < 14) out.push({ p: A.lamp.p, k: (A.lamp.k ?? 1) * K * lv * lv * (baked ? 0.55 : 1), c: A.lamp.tint || A.lamp.c, live: 1 });
    return { lamps: out, annex: A };
  }
  // THE LIGHT BAKED INTO A ROOM (gl/room-bake.js), on the GPU: two 3-D textures a room, made the first time it's drawn and
  // dropped with its mesh. `bakeOf` is null for a room without one, and with INTERIOR_LIGHT.bake 0.
  const bakeOf = (r) => (INTERIOR_LIGHT.bake > 0 && r && r.bake && r.bake.light ? r.bake : null);
  // The bake's strength: the light half the room has, at full lamps (bakeK), by its own exposure, its `gain` and its dimmer.
  // (gentler than the lamps' square: at a lobby's 0.45 that left a fifth, and nothing in it made a pool)
  const AT_LAMP = 1 + 1.1 * 2.5 * 2.5;   // (setRoomLight's own: a lamp's strength is what it gives at two and a half metres)
  const volK = (B, lv) => INTERIOR_LIGHT.bakeK * (B.expo ?? 1) * (B.mood?.gain ?? 1) * Math.pow(lv, 0.8);
  const live14 = new Float32Array(14);
  let overCut = false;   // the room being drawn is over your head: cut at its floor (uUnder)
  function dropVol(h) { if (h && h.vol) { gl.deleteTexture(h.vol.c); gl.deleteTexture(h.vol.d); h.vol = null; } }
  function volOf(h, B) {
    if (h.vol && h.vol.src === B) return h.vol;
    dropVol(h);
    const [w, d, z] = B.n, make = (internal, format, type, data) => texture3D(gl, { w, h: d, d: z, internal, format, type, data });
    gl.activeTexture(gl.TEXTURE0 + VOL_UNIT);
    h.vol = { src: B, c: make(gl.RGB9_E5, gl.RGB, gl.UNSIGNED_INT_5_9_9_9_REV, B.light), d: make(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, B.way) };
    gl.bindTexture(gl.TEXTURE_3D, null); gl.activeTexture(gl.TEXTURE0);
    return h.vol;
  }
  // Call after setRoomLight with the lamps it was given: which of them light surfaces, and the bake where there's one
  function setBake(h, r, L, lv) {
    const B = h && bakeOf(r);
    live14.fill(1);
    if (B) L.lamps.forEach((l, i) => { if (i < 14) live14[i] = l.live ?? 1; });
    gl.uniform1fv(u('uLampLive'), live14); gl.uniform1f(u('uVolOn'), B ? 1 : 0);
    if (!B) return;
    const V = volOf(h, B), Q = B.plan;
    gl.activeTexture(gl.TEXTURE0 + VOL_UNIT); gl.bindTexture(gl.TEXTURE_3D, V.c);
    gl.activeTexture(gl.TEXTURE0 + VOL_UNIT + 1); gl.bindTexture(gl.TEXTURE_3D, V.d); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(u('uVolK'), volK(B, lv)); gl.uniform1f(u('uVolE'), B.cell * INTERIOR_LIGHT.bakeOff);
    gl.uniform4f(u('uVolAt'), Q.at[0], Q.floor, Q.at[2], Q.w / 2); gl.uniform4f(u('uVolR'), Q.r[0], Q.r[2], Q.f[0], Q.f[2]); gl.uniform3f(u('uVolS'), Q.w, Q.d, Q.h);
  }
  // What the air in a baked room is lit by (gl/room-air.js): its textures and strength, its dark, its panes and their day
  function airOf(r) {
    const B = bakeOf(r), h = B && held.get(r.key), sun = h && sunFor(r, ROOM_SUN.shaft, true);
    if (!h || (!r.lamp && !sun)) return null;   // (its lamps off, the sun still hangs in it)
    const lv = r.lamp ? Math.max(0, Math.min(1, r.lampLevel ?? 1)) : 0;
    dayOf(r, lv);
    const V = volOf(h, B);
    return { c: V.c, d: V.d, k: lv > 0 ? volK(B, lv) : 0, air: B.mood?.air ?? 0, amb: dayAmb, wins: r.wins, day: dayWins.c, sun, sunOff: () => sunL.release() };
  }
  // THE SUN THROUGH THE WINDOWS (gl/room-sun.js): each room's map of itself from the sun, made the first time any room has
  // the sun on a pane. `sunNow` is this frame's: the sun, the city's map of it, and the window's origin.
  let sunL = null;
  const sunNow = { sun: null, city: null, ox: 0, oy: 0 }, sunM = new Float32Array(16);
  // a room's solid parts, depth only, through `vp` from its own frame, cut at its ceiling and with its chairs where they are
  function sunCast({ r, h }, vp) {
    depthReady();
    gl.useProgram(depthProg);
    gl.uniformMatrix4fv(dLoc.vp, false, vp); gl.uniformMatrix4fv(dLoc.m, false, IDENT);
    wellUniforms(gl, dLoc.well, dLoc.wellZ, false);
    setSlide(gl, (n) => (n in dSlide ? dSlide[n] : (dSlide[n] = gl.getUniformLocation(depthProg, n))), r.slide);
    gl.uniform1f(dLoc.topOn, Number.isFinite(r.top) ? 1 : 0); if (Number.isFinite(r.top)) gl.uniform1f(dLoc.top, r.top);
    for (const p of h.parts) if (!p.glass && p.n) { gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.n); }
    gl.bindVertexArray(null);
  }
  // before the rooms are drawn: the ones in view nearest the eye, the one you're in first, and any map that's out of date
  function sunPrepare(ready, vp, ox, oy, light) {
    Object.assign(sunNow, { sun: light.sunIn || null, city: light.sunCity || null, ox, oy });
    if (!sunNow.sun) return;
    const Vi = invert(vp, new Float32Array(16)), ew = (Vi && Vi[11]) || 1e-9, E = Vi ? [Vi[8] / ew, Vi[9] / ew, Vi[10] / ew] : [0, 0, 0];
    const far = (b) => Math.hypot(Math.max(b[0] - E[0], 0, E[0] - b[2]), Math.max(b[1] - E[1], 0, E[1] - b[3]), Math.max(b[4] - E[2], 0, E[2] - b[5]));
    const list = ready.filter((e) => Array.isArray(e.r.wins) && (e.r.wins.length || e.r.sunDoor) && !e.r.voidNow)
      .map((e) => ({ e, d: e.r.box ? far(e.r.box) : 0 })).filter((q) => q.d <= 0 || !e0(q.e, vp)).sort((a, b) => a.d - b.d).map((q) => q.e);
    if (!list.length) return;
    sunL ||= createRoomSun(gl, sunCast);
    if (timed('rooms:sun', () => sunL.prepare(list, sunNow.sun, light.figShadow > 0 && light.figures && light.figures.depth || null))) restoreTarget(light);
  }
  const e0 = (e, vp) => !!e.r.box && boxOut(vp, e.r.box);
  // a room's sun, in whatever pass it's being drawn (its own matrix, never a mirror's reflection of it)
  function setSun(r, lit) {
    if (!sunL || !sunNow.sun) { gl.uniform4f(u('uSunTo'), 0, 0, 0, 0); return; }
    sunM.set(r.M); sunM[12] -= sunNow.ox; sunM[13] -= sunNow.oy;
    sunL.set(u, r, sunM, sunNow.sun, sunNow.city, lit);
  }
  // the same for another program drawn in the room, its people's or its air's, at `k` of the strength; null with no sun
  const sunK1 = { to: null, k: 0, c: null };
  function sunFor(r, k, lit) {
    if (!sunL || !sunNow.sun || !(k > 0)) return null;
    return (at) => {
      sunM.set(r.M); sunM[12] -= sunNow.ox; sunM[13] -= sunNow.oy;
      return sunL.set(at, r, sunM, Object.assign(sunK1, sunNow.sun, { k: sunNow.sun.k * k }), sunNow.city, lit, true);
    };
  }
  function setAnnex(L) {
    if (!L.annex) return;
    gl.uniform1i(u('uLampHome'), L.lamps.length);
    const b = L.annex.box;
    gl.uniform4f(u('uAnnex'), b[0], b[1], b[2], b[3]);
  }
  // ROOM's day in a lit room (gl/room-renderer.js setLight): the bounce off its walls from the day and its lamps, and its panes
  // (gl/room-mesh.js windows, the room's frame) each an area light of the sky's colour, as strong as the day lets in.
  // Call after setRoomLight, which leaves the panes off.
  // (the sums are dayOf's, apart from the uniforms, so the people in the room take the same day: peopleEnv)
  // The day as a room's panes give it, before the room's own strength: the Stage's 0.25 to 3.65 from night to noon,
  // shared out once the panes together pass 'winCap' (a pane's 'k' is 1 for a sash and up to 3 for a glass wall). A
  // flat walled in glass has nine times a one-window room's, and no one strength suited both: what lit the one
  // blew the other out to white. So past the cap more glass spreads the day; it doesn't add to it.
  const paneDay = (ws) => {
    let tot = 0;
    for (const w of ws) tot += w.k ?? 1;
    const cap = INTERIOR_LIGHT.winCap;
    return (0.25 + 3.4 * dayNow) * (cap > 0 && tot > cap ? cap / tot : 1);
  };
  const dayAmb = [0, 0, 0], dayWins = { n: 0, P: winP, N: winN, A: winA, B: winB, K: winK, c: [0, 0, 0] };
  function dayOf(r, lv) {
    // the day bounces round only a room it gets into: one with no panes (a vat hall, a cell) is its lamps' alone, or
    // the noon bounce lifted a sealed hall's floor to grey (seen 2026-11-28)
    const wn = Math.max(0, Number(INTERIOR_LIGHT.wins) || 0), wb = INTERIOR_LIGHT.winBounce;
    const dk = wn > 0 && Array.isArray(r.wins) && r.wins.length ? (r.dayK ?? 1) * dayNow : 0;
    // the black void (the Broadcast) has no bounce: near black, its pieces lit only by their own glow
    // a club's dark is its own (gl/club-show.js CLUB_DARK), a wine red where the rig doesn't reach, and its house lights lift it
    const club = !!r.lamps?.some((l) => l.fx?.show), hl = club ? clubHouseLevel() : 0;
    const amb = r.voidNow?.()?.kind === 'black' ? 0.012 : club ? CLUB_DARK.amb * (0.3 + 0.7 * lv) + wb * dk + 0.16 * hl : 0.035 + wb * dk + 0.1 * lv;
    const mood = !club && bakeOf(r);
    // a baked room's bounce is in the bake: what's left all round is the day's, and a little cold dark for the lamps to stand against
    if (mood) { const q = (0.011 + 0.012 * lv) * (mood.mood?.fill ?? 1), s = 0.75 * wb * dk; dayAmb[0] = q * 0.82 + s * (0.9 + 0.1 * sky[0]); dayAmb[1] = q * 0.94 + s * (0.92 + 0.08 * sky[1]); dayAmb[2] = q * 1.24 + s; }
    else if (club) { const T = CLUB_DARK.tint, k = 1 - hl; dayAmb[0] = amb * (T[0] * k + hl); dayAmb[1] = amb * (T[1] * k + hl); dayAmb[2] = amb * (T[2] * k + hl); }
    else { dayAmb[0] = amb * (0.9 + 0.1 * sky[0]); dayAmb[1] = amb * (0.92 + 0.08 * sky[1]); dayAmb[2] = amb; }
    const ws = wn > 0 && Array.isArray(r.wins) ? r.wins.slice(0, 3) : [];
    winP.fill(0); winN.fill(0); winA.fill(0); winB.fill(0); winK.fill(0);
    ws.forEach((w, i) => { winP.set(w.p, i * 3); winN.set(w.n, i * 3); winA.set(w.a, i * 3); winB.set(w.b, i * 3); winK[i] = w.k ?? 1; });
    const wk = wn * paneDay(ws) * (r.dayK ?? 1);
    const wc = [sky[0] * wk, sky[1] * wk, sky[2] * wk], sh = r.shutLive && Array.isArray(r.shutLive.glow) ? r.shutLive : null;
    const wc2 = sh ? shutterWinC(wc, sh) : wc;
    dayWins.n = ws.length; dayWins.c[0] = wc2[0]; dayWins.c[1] = wc2[1]; dayWins.c[2] = wc2[2];
    return club;
  }
  function roomDay(r, lv) {
    dayOf(r, lv);
    gl.uniform3f(u('uAmb'), dayAmb[0], dayAmb[1], dayAmb[2]);
    gl.uniform3fv(u('uWinP'), winP); gl.uniform3fv(u('uWinN'), winN); gl.uniform3fv(u('uWinA'), winA); gl.uniform3fv(u('uWinB'), winB);
    gl.uniform1fv(u('uWinK'), winK); gl.uniform1i(u('uWinCount'), dayWins.n);
    gl.uniform3f(u('uWinC'), dayWins.c[0], dayWins.c[1], dayWins.c[2]);
  }
  // THE PEOPLE'S LIGHT IS THE ROOM'S OWN (2026-12-24). They were lit from a plain copy of its lamps, where each hangs and
  // how strong: no colour, no dimmer, no sweep, no day through the panes, and an all-round light that never changed. In
  // a lit room they now take what the room takes (roomLamps, dayOf), its en-suite's lamp inside its own box included.
  // `own` is the room's figLive or catLive ({ lamps, amb }), `dim` the all-round light where it sends none.
  //   · a vat hall (a room with a `vatLive`) keeps its own list: its crowns are its light, and they aren't among the
  //     room's lamps;
  //   · a club keeps its own dark for its people (freelook-view.js owFigTick), which is a shade over the room's;
  //   · a room with its lamps off keeps what it was sent;
  //   · and in any of them the day comes through the panes onto the people (peopleDay), lamps on or off.
  // gl/room-figlight.js then works out each person's key light and shadow from the lamps and panes this returns.
  const pplEnv = { eye: null, lamps: null, amb: null, wins: null, annex: null, sun: null };
  // the day through the room's panes as the people take it: the panes where they are, at FIG_LIGHT.day of the strength
  // roomDay gives the room (which is far too strong to use whole: INTERIOR_LIGHT.wins), dimmed by its shutters
  const pplWins = { n: 0, P: new Float32Array(9), N: new Float32Array(9), A: new Float32Array(9), B: new Float32Array(9), K: new Float32Array(3), c: [0, 0, 0] };
  function peopleDay(r) {
    const W = pplWins, ws = (FIG_LIGHT.day > 0 || INTERIOR_LIGHT.wins > 0) && Array.isArray(r.wins) ? r.wins.slice(0, 3) : [];
    W.n = ws.length;
    if (!W.n) return null;
    W.P.fill(0); W.N.fill(0); W.A.fill(0); W.B.fill(0); W.K.fill(0);
    ws.forEach((w, i) => { W.P.set(w.p, i * 3); W.N.set(w.n, i * 3); W.A.set(w.a, i * 3); W.B.set(w.b, i * 3); W.K[i] = w.k ?? 1; });
    // (the room's own strength where its panes are on, so the people and the wall beside them take one day)
    const wn = Math.max(0, Number(INTERIOR_LIGHT.wins) || 0);
    const wk = (wn > 0 ? wn : FIG_LIGHT.day) * paneDay(ws) * (r.dayK ?? 1), wc = [sky[0] * wk, sky[1] * wk, sky[2] * wk];
    const sh = r.shutLive && Array.isArray(r.shutLive.glow) ? r.shutLive : null, c = sh ? shutterWinC(wc, sh) : wc;
    W.c[0] = c[0]; W.c[1] = c[1]; W.c[2] = c[2];
    return W;
  }
  function peopleEnv(e, own, eye, dim) {
    const r = e.r, E = pplEnv;
    E.eye = eye; E.lamps = own.lamps; E.amb = own.amb || dim; E.wins = null; E.annex = null; E.sun = sunFor(r, ROOM_SUN.fig, !!r.lamp);
    if (!FIG_LIGHT.on || r.vatLive) return E;
    const lit = INTERIOR_LIGHT.room && Array.isArray(r.lamps) && !!r.lamp, lv = Math.max(0, Math.min(1, r.lampLevel ?? 1));
    const club = dayOf(r, lit ? lv : 0);
    if (lit) {
      const RL = roomLamps(r);
      E.lamps = RL.lamps;
      // (roomLamps leaves the en-suite's lamp off a full list: only a list that ends with it is cut by its box)
      if (RL.annex && RL.lamps.length === r.lamps.length + 1) E.annex = RL.annex;
      if (!club || !own.amb) E.amb = dayAmb;
      // in a baked room the people take its strongest fittings as plain lamps, not the first six, and the bounce with the dark
      const B = bakeOf(r);
      if (B) {
        const kb = volK(B, lv), g = kb / AT_LAMP, fires = RL.lamps.filter((l, i) => l.live && i < r.lamps.length), an = E.annex ? RL.lamps[RL.lamps.length - 1] : null;
        E.lamps = [...B.lamps.slice(0, 13 - fires.length).map((l) => ({ p: l.p, k: l.k * g, c: l.c })), ...fires, ...(an ? [an] : [])];
        // (over what the walls get: a face has to read from across the room)
        const lift = 1.7 * kb;
        E.amb = [dayAmb[0] + B.mean[0] * lift, dayAmb[1] + B.mean[1] * lift, dayAmb[2] + B.mean[2] * lift];
      }
    }
    E.wins = peopleDay(r);
    return E;
  }
  // their shadows on the floor (gl/room-figlight.js), made the first time somebody casts one (null: it couldn't be)
  let figSh;
  const FLOOR_PULL = [INTERIOR_TUNE_SLOPE, INTERIOR_TUNE_PULL];
  // (`light.figShadow`: RENDER_TUNE.glFigShadow, the street's own people's shadows: off on a phone, and with Settings'
  // shadows)
  function peopleShadows(V, cast, F, light) {
    if (!cast.length || !F.depth || !(light.figShadow > 0)) return;
    if (figSh === undefined) { try { figSh = createFigShadows(gl); } catch (err) { figSh = null; console.warn('[interiors] no shadows for the people:', err && err.message); } }
    // (with the floor's own pull toward the eye, drawRoom's: inside, the floor is drawn nearer than it is, and a
    // shadow 2 cm over it lost to it and never showed)
    if (figSh) timed('rooms:figshadow', () => figSh.draw(V.vp, cast, F.depth, V.eye, light.target || null, FLOOR_PULL));
  }
  // the frame's eye (GLASS tiles) in a room's own frame, through the inverse of its matrix; null if it won't invert
  function roomEye(M) {
    const Mi = invert(new Float32Array(M), new Float32Array(16));
    if (!Mi) return null;
    const [x, y, z] = eyeW;
    return [Mi[0] * x + Mi[4] * y + Mi[8] * z + Mi[12], Mi[1] * x + Mi[5] * y + Mi[9] * z + Mi[13], Mi[2] * x + Mi[6] * y + Mi[10] * z + Mi[14]];
  }
  // key -> { parts: [{ vao, st, n, tint }], seen: frame }
  const held = new Map();
  // a room (its `rid`) -> the key of its whole copy last drawn, kept drawn while a new copy goes up (sync)
  const lastUp = new Map();
  let frame = 0;
  // the portals' own target, program and quad buffer, and each room's still on the GPU (made the first time needed)
  const stills = new Map();
  let tgt = null, pprog = null, pinfo = null, pbuf = null;

  // `det` is the part's detail (gl/room-mesh.js roomDetailOf: { layer, rep, turn }), or null
  const part = (batch, tint, screenPart = false, glass = false, cut = null, pic = null, det = null) => {
    const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, ATTRS);
    const IB = globalThis.__intBuild, tc = IB ? performance.now() : 0;
    // sorted in the worker already if it has its `runs` (gl/room-chunk.js), else sorted here; they stay on the batch, so a
    // room sent again isn't sorted again
    const pre = batch.runs ? { data: batch.data, ranges: batch.runs, own: ownOf(batch) } : null;
    const C = !glass && !screenPart && ROOM_CHUNK.on ? (pre || chunkBatch(batch)) : null;
    const tw = IB ? performance.now() : 0;
    // ⚠ ONE bufferData WITH THE DATA (INTERIOR_LIGHT.staticUp, 2026-12-12). A part is written once and never again, and
    // st.write made the buffer at its size (which WebGL zero-fills) and then sent the data with bufferSubData: two
    // passes over up to 10 MB (the Solenne's lobby), 37 to 226 ms in one frame. The stream's capacity isn't used after.
    // ⚠ A BIG PART GOES UP IN SLICES (INTERIOR_LIGHT.upMB): its buffer is made at its size here and `pend` holds what's
    // still to send, which sync's pump sends a slice a frame. The room isn't drawn till every part's in (its box is).
    const floats = batch.n * STRIDE, data = C ? C.data : batch.data, slice = INTERIOR_LIGHT.upMB > 0 ? INTERIOR_LIGHT.upMB * 262144 : 0;
    let pend = null;
    if (slice && floats > slice) {
      gl.bindBuffer(gl.ARRAY_BUFFER, st.buf);
      gl.bufferData(gl.ARRAY_BUFFER, floats * 4, gl.STATIC_DRAW);
      pend = { data, at: 0, end: floats };
    } else if (INTERIOR_LIGHT.staticUp !== 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, st.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW, 0, floats);
    } else st.write(data, floats);
    if (IB) { IB.chunk = (IB.chunk || 0) + tw - tc; IB.write = (IB.write || 0) + performance.now() - tw; if (C) { IB.cut = (IB.cut || 0) + 1; if (pre) IB.pre = (IB.pre || 0) + 1; } }
    // whose each vertex is (gl/room-chunk.js pieceNo), two bytes each, for a piece that's changing (gl/warp-glsl.js aOwn);
    // a part with no piece in it has no buffer, and reads as 0
    const own = C ? C.own : ownOf(batch);
    let ownBuf = null;
    if (own) {
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, ownBuf = gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, own, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.UNSIGNED_SHORT, false, 2, 0);
      gl.bindVertexArray(null);
    }
    return { vao, st, ownBuf, n: batch.n, pend, ranges: C ? C.ranges : null, tint: tint || [1, 1, 1], screen: !!screenPart, glass: !!glass, cut: cut && cut.length ? cut : null, pic: pic && pic.key ? pic : null, det: det && det.layer >= 0 ? det : null };
  };
  // Sends up to INTERIOR_LIGHT.upMB of the parts still going up, the rooms in `hs` in order; a room whose last slice
  // is in loses its `pend` and is drawn from the next sync. Returns the floats sent.
  const UP_STATS = { slices: 0, floats: 0, rooms: 0, ms: 0, worst: 0 };   // globalThis.__roomUp
  globalThis.__roomUp = UP_STATS;
  const isUp = (h) => { const f = h.up; h.up = null; if (f && INTERIOR_LIGHT.spend !== 0) f(); };
  function pump(hs) {
    let left = INTERIOR_LIGHT.upMB * 262144, sent = 0;
    const t0 = performance.now();
    for (const h of hs) {
      if (left <= 0) break;
      for (const p of h.parts) {
        const P = p.pend;
        if (!P) continue;
        const n = Math.min(P.end - P.at, left);
        if (n <= 0) break;
        gl.bindBuffer(gl.ARRAY_BUFFER, p.st.buf);
        gl.bufferSubData(gl.ARRAY_BUFFER, P.at * 4, P.data, P.at, n);
        P.at += n; left -= n; sent += n; UP_STATS.slices++;
        if (P.at >= P.end) p.pend = null;
      }
      if (!h.parts.some((p) => p.pend)) { h.pend = false; UP_STATS.rooms++; isUp(h); }
    }
    UP_STATS.floats += sent;
    const dt = performance.now() - t0;
    UP_STATS.ms += dt; if (dt > UP_STATS.worst) UP_STATS.worst = dt;
    return sent;
  }
  // A part cut into runs by a grid (gl/room-chunk.js); the main pass (drawRoom with 'cullVP') tests each run's box
  // through the room's matrix and draws the runs that pass, neighbours as one call. Glass and screens keep their order
  // and are drawn whole; so is every other pass (mirror, probe, portal, depth). `globalThis.__roomChunk = false` draws
  // every run, to compare.
  // a chunked part's runs in view through 'mvp' (the room's matrix into the view), neighbours as one call; returns triangles
  const MVP = new Float32Array(16);
  function drawRuns(p, mvp) {
    let a = -1, b = -1, tris = 0;
    for (const R of p.ranges) {
      if (R.box && boxOut(mvp, R.box)) { ROOM_CHUNK_STATS.skipped += R.n / 3; continue; }
      if (R.first === b) b += R.n; else { if (a >= 0) gl.drawArrays(gl.TRIANGLES, a, b - a); a = R.first; b = R.first + R.n; }
      tris += R.n / 3;
    }
    if (a >= 0) gl.drawArrays(gl.TRIANGLES, a, b - a);
    ROOM_CHUNK_STATS.drawn += tris;
    return tris;
  }
  // THE MATERIALS' PICTURES ON THE GPU (INTERIOR_LIGHT.tex): a texture each by the picture's key (room-interiors.js
  // picOf), shared by every room that wears it, made the first frame a part wants it and the picture's there, at most
  // INTERIOR_LIGHT.texUp a frame, and dropped once nothing's drawn with it for KEEP_FRAMES. Until then the part takes
  // its mean colour, as before.
  const matTex = new Map();   // picture key -> { tex, lean, seen }: `lean` its relief's texture, or null
  let relK = 0;   // the relief's strength this pass (begin)
  // the material detail's array (shared with the facades) and whether this pass draws it (begin)
  const detail = detailTextures(gl);
  let detOn = false;
  let texUpNow = 0;
  const liveTex = new Map();   // picture key -> { tex, ver }: a monitor somebody's using (room-screens.js setLiveScreen)
  function matTexture(pic) {
    const live = liveScreen(pic.key);
    if (live) {
      let l = liveTex.get(pic.key);
      if (!l) liveTex.set(pic.key, (l = { tex: null, ver: -1 }));
      if (l.ver !== live.ver) {
        gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT);
        if (!l.tex) l.tex = pictureTexture(gl, live.canvas, { repeat: false });
        else {
          gl.bindTexture(gl.TEXTURE_2D, l.tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, live.canvas); gl.generateMipmap(gl.TEXTURE_2D); } catch { /* keeps the last picture */ }
        }
        gl.activeTexture(gl.TEXTURE0);
        l.ver = live.ver;
      }
      if (l.tex) { live.drawn = (live.drawn || 0) + 1; return { tex: l.tex }; }
    }
    let t = matTex.get(pic.key);
    if (t) { t.seen = frame; return t; }
    if (texUpNow >= INTERIOR_LIGHT.texUp) return null;
    const src = pic.src();
    if (!src || !(src.width > 1)) return null;
    texUpNow++;
    gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT);
    const tex = pictureTexture(gl, src), ln = tex && pic.lean ? pic.lean() : null;
    const lean = ln ? pictureTexture(gl, ln, { rg: Math.sqrt(ln.length / 2) }) : null;
    gl.activeTexture(gl.TEXTURE0);
    if (!tex) { console.warn('[interiors] a material would not upload:', pic.key); return null; }
    matTex.set(pic.key, (t = { tex, lean, seen: frame }));
    return t;
  }
  // a part's material: its tint, and its picture on SCREEN_UNIT when it has one up. Call before drawing the part.
  // `still`: the still's picture is on STILL_UNIT for this room, so its materials go without their relief.
  function usePart(p, still = false) {
    gl.uniform3fv(u('uTint'), p.tint);
    const t = INTERIOR_LIGHT.tex && p.pic && !p.screen ? matTexture(p.pic) : null;
    if (t) { gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.activeTexture(gl.TEXTURE0); }
    gl.uniform1f(u('uMatTexOn'), t ? 1 : 0);
    const lean = relK > 0 && !still && t ? t.lean : null;
    if (lean) { gl.activeTexture(gl.TEXTURE0 + STILL_UNIT); gl.bindTexture(gl.TEXTURE_2D, lean); gl.activeTexture(gl.TEXTURE0); }
    gl.uniform1f(u('uRelK'), lean ? relK : 0);
    const d = detOn && !p.screen && !p.glass ? p.det : null;
    if (d) gl.uniform4f(u('uDetP'), d.layer, d.rep, d.turn, d.soft || 0); else gl.uniform4f(u('uDetP'), -1, 0, 0, 0);
  }
  // PAINT ON THE WALLS (one-world phase B): a room's decals as gl/room-renderer.js setDecals takes them ({ key, src, quad, n,
  // fresh?, glow?, foil? }, the quad's corners in the room's frame), a texture each, kept by key and uploaded again when
  // the canvas changes or says it's `fresh`, and the room's quads in one buffer, made again only when they move.
  const decalTex = new Map();   // key -> { tex, src, w, h, seen }
  const decalGeo = new Map();   // room key -> { vao, st, sig, runs: [{ key, first }], seen }
  function decalTexture(d) {
    // decals that share a `tex` (a holosign word's slices) share one texture
    const tk = d.tex || d.key;
    let t = decalTex.get(tk);
    // (`picVer`: repainted while the street's worker had the room, glass/room-carry.js decalsOut)
    const same = t && t.src === d.src && t.w === d.src.width && t.h === d.src.height && t.pv === (d.src.picVer || 0);
    if (same && !d.fresh) { t.seen = frame; return t; }
    // ⚠ ONE UPLOAD A PICTURE. A decal kept in a list between its owner's repaints stayed 'fresh' until the next one, so
    // the vat hall's eighteen monitors went up every frame for ten pictures a second.
    d.fresh = false;
    gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT);
    // (made linear and clamped once, by gl/core; each upload after keeps that)
    if (!t) decalTex.set(tk, (t = { tex: texture2D(gl, { w: 1, h: 1 }) }));
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, d.src); }
    catch (e) { console.warn('[interiors] a decal would not upload:', d.key, e?.message); gl.activeTexture(gl.TEXTURE0); return null; }
    // a page of small print is read from across a room: without smaller copies of it, its lines crawl
    if (d.holo != null) { gl.generateMipmap(gl.TEXTURE_2D); filterBound(gl, { mip: true }); if (anisoTop(gl) > 1) gl.texParameterf(gl.TEXTURE_2D, 0x84FE /* TEXTURE_MAX_ANISOTROPY_EXT */, Math.min(8, anisoTop(gl))); }
    gl.activeTexture(gl.TEXTURE0);
    Object.assign(t, { src: d.src, w: d.src.width, h: d.src.height, pv: d.src.picVer || 0, seen: frame });
    return t;
  }
  function decalBatch(key, list) {
    const sig = list.map((d) => d.key + (d.oneSided ? '!' : '') + ':' + d.quad.flat().join(',')).join('|');
    let g = decalGeo.get(key);
    if (g && g.sig === sig) { g.seen = frame; return g; }
    if (g) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); }
    const b = createBatch(list.length * 6 + 6), uv = [[0, 0], [1, 0], [1, 1], [0, 1]], runs = [];
    list.forEach((d, i) => {
      const n = d.n || [0, 0, 1];
      for (const c of [0, 1, 2, 0, 2, 3]) { const q = d.quad[c]; b.data.set([q[0], q[1], q[2], n[0], n[1], n[2], uv[c][0], uv[c][1], d.soft ? 0 : 1, 1, 1, d.oneSided ? 4 : 13], b.n * STRIDE); b.n++; }
      runs.push({ key: d.tex || d.key, first: i * 6 });
    });
    const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, ATTRS);
    st.write(b.data, b.n * STRIDE);
    decalGeo.set(key, (g = { vao, st, sig, runs, seen: frame }));
    return g;
  }
  // A ROOM'S LIVE PARTS (one-world phases B and F): batches that change while the room's drawn, a depot's vehicle on its
  // stand (room-hoist.js `into`) and a locked doorway's steel leaves (room-lock.js), as `extra` ([{ batch, ver }], or
  // one) on the room. Each uploaded again only when its `ver` moves.
  const extras = new Map();   // room key # index -> { vao, st, ver, n, seen }
  // `glass`: only the parts marked glass (a MORPHEX pod's visor), drawn last in the room as the vat hall's glass is;
  // without it, only the rest
  // THE PROMPT'S OUTLINE (panels/oneworld-prompt.js): an extra with `outline` and an `ink` batch (one piece alone,
  // gl/room-mesh.js pieceOutline) and no `batch`: the room already draws the piece, so only its line is drawn, the
  // ink's hull in house-style.js PROMPT_INK's colour, after the room so it's over the house line where both are.
  function drawOutlines(r, h, M, eye) {
    if (!eye) return 0;
    const xs = Array.isArray(r.extra) ? r.extra : [r.extra];
    let tris = 0;
    xs.forEach((x, i) => {
      if (!x?.outline || !x.ink?.n) return;
      const ik = r.key + '#' + i + '#outline';
      let gi = extras.get(ik);
      if (!gi || gi.ver !== x.ver || gi.src !== x.ink) {
        if (gi) { gl.deleteVertexArray(gi.vao); gl.deleteBuffer(gi.st.buf); }
        const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, ATTRS);
        st.write(x.ink.data, x.ink.n * STRIDE);
        extras.set(ik, (gi = { vao, st, ver: x.ver, src: x.ink, n: x.ink.n, lift: !!x.lift }));
      }
      gi.seen = frame;
      if (warpOf(r)) gl.vertexAttrib1f(5, x.ink.no || 0);   // whose it is, so it bends with the piece (gl/warp-glsl.js aOwn)
      const P = PROMPT_INK, col = promptInkNow(performance.now() / 1000), flat = x.outline === 'ring';
      // the dark rim first and wider, then the bright line over its inner part (house-style.js PROMPT_INK `under`)
      if (P.under) tris += drawInk(h, M, eye, [gi], 1, { ft: P.under.ft, px: P.under.px, col: LIN.out ? linRgb(P.under.col) : P.under.col, flat }, null, warpOf(r));
      tris += drawInk(h, M, eye, [gi], 1, { ft: P.ft, px: P.px, col: LIN.out ? linRgb(col) : col, flat }, null, warpOf(r));
      if (warpOf(r)) gl.vertexAttrib1f(5, 0);
    });
    if (tris) gl.uniform3fv(u('uTint'), [1, 1, 1]);
    return tris;
  }
  // `inkAt` { h, M, eye }: the comic look is on in a lit room, so an extra carrying an `ink` batch gets its outline
  function drawExtra(r, h, glass = false, inkAt = null) {
    const xs = Array.isArray(r.extra) ? r.extra : [r.extra];
    let tris = 0;
    gl.uniform3fv(u('uTint'), [1, 1, 1]);
    xs.forEach((x, i) => {
      if (!x || !x.batch || !x.batch.n || !!x.glass !== glass || (x.warp && !warpOf(r))) return;
      // chessmen for a bare board (`menOff`): the copy of the room that's up may still have its own on it
      if (x.menOff && !h.menOff) return;
      // its outline first, from its own batch (only what should carry a line, not its motes and light)
      // (the chessmen are part of the room, so they've a line when it has: not with its lamps off)
      if (inkAt && x.ink?.n && (!x.menOff || inkAt.lit)) {
        const ik = r.key + '#' + i + '#ink';
        let gi = extras.get(ik);
        if (!gi || gi.ver !== x.ver || gi.src !== x.ink) {
          if (gi) { gl.deleteVertexArray(gi.vao); gl.deleteBuffer(gi.st.buf); }
          const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, ATTRS);
          st.write(x.ink.data, x.ink.n * STRIDE);
          extras.set(ik, (gi = { vao, st, ver: x.ver, src: x.ink, n: x.ink.n, lift: !!x.lift }));
        }
        gi.seen = frame;
        tris += drawInk(inkAt.h, inkAt.M, inkAt.eye, [gi], x.inkW || 1, null, x.over ? null : r.top, x.warp ? warpOf(r) : null, 1);   // (`inkW`: a held hero prop's bolder line)
        gl.uniform3fv(u('uTint'), [1, 1, 1]);
      }
      // `over`: hung above the room's ceiling (the Architect's head), so drawn past its cut (uTop)
      // and over the room whatever its depth: it hangs over the room, so nothing in the room may cut it off (the walls
      // once took its chin). It writes its true depth, so the lens focuses on it; its batch is laid far to near
      // (architect-head.js), so its own wire still covers itself
      if (x.over) { gl.uniform1f(u('uTopOn'), 0); gl.depthFunc(gl.ALWAYS); }
      const key = r.key + '#' + i;
      let g = extras.get(key);
      if (!g || g.ver !== x.ver || g.src !== x.batch) {
        if (g) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); }
        const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, ATTRS);
        st.write(x.batch.data, x.batch.n * STRIDE);
        extras.set(key, (g = { vao, st, ver: x.ver, src: x.batch, n: x.batch.n }));
      }
      g.seen = frame;
      // the ice under a rink's openings (freelook-view.js owRinkTick): its picture, laid where it lands on the screen
      const under = x.under ? screenTexture(key + '#under', { canvas: x.under, ver: x.uver }) : null;
      const pic = !under && x.pic ? screenTexture(r.key + '#pic', { canvas: x.pic, ver: x.pver }) : null;
      if (pic) { gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT); gl.bindTexture(gl.TEXTURE_2D, pic.tex); gl.activeTexture(gl.TEXTURE0); gl.uniform1f(u('uScreenOn'), 1); }
      if (under) {
        const vw = gl.getParameter(gl.VIEWPORT);
        gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT); gl.bindTexture(gl.TEXTURE_2D, under.tex); gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(u('uViewPx'), vw[2], vw[3]); gl.uniform1f(u('uScreenOn'), x.uray ? 3 : 2);
        if (x.uray) gl.uniformMatrix3fv(u('uIce'), false, x.uray);
      }
      if (x.warp) setWarp(gl, u, r.warp, 1);
      // a pad's shaft goes through what's hung in the rooms under it too, a showroom's roof beams say: all but the lift
      if (padWellCount()) wellUniforms(gl, u('uWell'), u('uWellZ'), !x.lift);
      gl.bindVertexArray(g.vao);
      gl.drawArrays(gl.TRIANGLES, 0, g.n);
      if (x.warp) setWarp(gl, u, null);
      if (padWellCount()) wellUniforms(gl, u('uWell'), u('uWellZ'), false);
      if (under || pic) gl.uniform1f(u('uScreenOn'), 0);
      tris += g.n / 3;
      if (x.over) { gl.uniform1f(u('uTopOn'), Number.isFinite(r.top) ? 1 : 0); gl.depthFunc(gl.LEQUAL); }
    });
    return tris;
  }
  // THE CRAFT ON A HANGAR'S DISPLAY (panels/room-hangar-kiosk.js, `craftLive` on the room), turning on the glass by itself
  // (gl/kiosk-craft.js): fetched the first time a room has one, so a street without a dealer in it never asks for it.
  let craftMod = null, craftLayer = null;
  function drawCraft(r, M) {
    if (!craftMod) { craftMod = import('./kiosk-craft.js').then((m) => { craftMod = m; }, (err) => { craftMod = false; console.warn('[interiors] no kiosk craft:', err && err.message); }); return 0; }
    if (!craftMod.createKioskCraft) return 0;
    const n = (craftLayer ||= craftMod.createKioskCraft(gl)).draw(r.key, r.craftLive, lastVpIn, M, frame);
    if (n) gl.useProgram(prog);
    return n;
  }
  function drawDecals(r) {
    const list = (r.decals || []).filter((d) => d && d.key && d.src && d.src.width > 1 && Array.isArray(d.quad) && d.quad.length === 4);
    if (!list.length) return 0;
    const g = decalBatch(r.key, list);
    gl.uniform3fv(u('uTint'), [1, 1, 1]);
    gl.bindVertexArray(g.vao);
    gl.uniform1f(u('uFoilT'), (performance.now() / 1000) % 1000);
    // the paint first, then the foil over it (premultiplied over, writing no depth), then the light off them, added
    const kind = (d) => (d.holo != null ? 4 : d.glow != null ? 2 : d.foil != null ? 3 : 1);
    // ⚠ A HOLOGRAM WRITES ITS DEPTH, blended or not: the room's people are drawn after this, and one behind the card
    // would be painted over it
    for (const pass of [1, 3, 2, 4]) {
      if (pass === 4) { if (!list.some((d) => kind(d) === 4)) break; gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(true); }
      if (pass === 3) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false); }
      if (pass === 2) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); gl.depthMask(false); }
      gl.uniform1f(u('uDecalOn'), pass === 4 && LIN.out > 0 ? 5 : pass);
      // neighbours on one texture at one strength go as one draw (a holosign word's slices)
      let at = -1, cnt = 0, was = null;
      const flush = () => { if (cnt) gl.drawArrays(gl.TRIANGLES, at, cnt); cnt = 0; };
      list.forEach((d, i) => {
        if (kind(d) !== pass) { flush(); was = null; return; }
        const k = pass !== 1 ? Math.max(0, +(pass === 2 ? d.glow * (d.owGain || 1) : pass === 4 ? d.holo : d.foil) || 0) : 0, sig = g.runs[i].key + '#' + k;
        if (sig === was && at + cnt === g.runs[i].first) { decalTexture(d); cnt += 6; return; }
        flush();
        const t = decalTexture(d);
        if (!t) { was = null; return; }
        gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT); gl.bindTexture(gl.TEXTURE_2D, t.tex);
        if (pass !== 1) gl.uniform1f(u('uDecalK'), k);
        at = g.runs[i].first; cnt = 6; was = sig;
      });
      flush();
    }
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(u('uDecalOn'), 0);
    return list.length * 2;
  }
  // a set's picture on the GPU, by room: uploaded again only when its canvas has a new one (`ver`)
  const screens = new Map();   // key -> { tex, ver }
  // ⚠ A SET WITH NO PICTURE IS BLACK. The screen batch is built white (room-mesh.js, [1, 1, 1]) for the picture to
  // be laid on, and drawn lit with nothing up it showed as a white panel until the broadcast came (2026-12-07)
  let blackTex = null;
  const offScreen = () => blackTex || (blackTex = texture2D(gl, { w: 1, h: 1, data: new Uint8Array([0, 0, 0, 255]) }));
  const lampP = new Float32Array(24);
  function screenTexture(key, sc) {
    // a feed drawn on this context (world.js glAddFeed): its texture as it is, top row first, nothing to upload
    if (sc.tex) return { tex: sc.tex };
    let t = screens.get(key);
    if (t) t.seen = frame;
    if (t && t.ver === sc.ver) return t;
    gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT);
    if (!t) screens.set(key, (t = { tex: texture2D(gl, { w: 1, h: 1 }), ver: -1, seen: frame }));
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sc.canvas); }
    catch (e) { console.warn('[interiors] a screen would not upload:', key, e?.message); gl.activeTexture(gl.TEXTURE0); return null; }
    gl.activeTexture(gl.TEXTURE0);
    t.ver = sc.ver;
    return t;
  }
  // ⚠ ROOMS KEPT BY GPU MEMORY, NOT BY FRAMES (INTERIOR_LIGHT.keepMB, 2026-12-12). A room not wanted for KEEP_FRAMES was
  // dropped, and walking back past it sent it again: the Solenne's apartment A (132,000 vertices, 6 MB) went up three
  // times on one bench route, 80 to 101 ms each. Now one unseen for KEEP_FRAMES is dropped only while the rooms held
  // come to more than the budget, the longest unseen first. A room seen this frame is never dropped.
  const bytesOf = (h) => { let b = 0; for (const p of h.parts) b += p.n * STRIDE * 4; return b; };
  function keepWithin(cap) {
    let total = 0;
    const old = [];
    for (const [key, h] of held) { const b = h.bytes ?? (h.bytes = bytesOf(h)); total += b; if (frame - h.seen > KEEP_FRAMES) old.push([key, h, b]); }
    if (total <= cap || !old.length) return;
    old.sort((a, b) => a[1].seen - b[1].seen);
    for (const [key, , b] of old) { if (total <= cap) break; drop(key); total -= b; }
  }
  const drop = (key) => {
    const h = held.get(key);
    if (!h) return;
    for (const p of h.parts) { gl.deleteVertexArray(p.vao); gl.deleteBuffer(p.st.buf); if (p.ownBuf) gl.deleteBuffer(p.ownBuf); }
    dropProbe(key); dropVol(h);
    held.delete(key);
    h.gone?.();
  };

  // ⚠ STATE THE FUNCTIONS BELOW THE RETURN USE IS DECLARED HERE, ABOVE IT. Functions hoist past a return; a let or
  // const after it is never set, and the vat hall in GLASS threw on every frame and took the whole 3-D pass down.
  let vatMod = null, vatLayer, vatList = null;
  // gl/room-bent.js's layer (bentDraw, below). ⚠ DECLARED HERE, ABOVE THE `return`: below it the line never ran, and the
  // minified copy dropped it, so every frame threw `pe is not defined` and no room or city was drawn (2026-12-07).
  let bentMod = null, bentLayer, bentList = null;
  // a place's void (gl/room-void.js): the field behind its rooms and the floor where something stands, made the first
  // time a room with no shell is drawn whole
  let voidMod = null, voidLayer, voidSeen = -Infinity, voidHeld = null;
  // (voidDoors' state: up here, above the return, or it's never initialised)
  const VOID_CLOSE_MS = 1400, VOID_PAST_M = 1.0, voidDoorWas = new Map(), voidAt = new Map();
  const VOID_AWAY_MS = 5000;
  let pageAwayAt = 0;
  if (typeof document !== 'undefined') {
    const away = () => { pageAwayAt = performance.now(); };
    document.addEventListener('visibilitychange', away); window.addEventListener('blur', away); window.addEventListener('focus', away);
  }   // a place not drawn for this long arrives again when it's next drawn
  const vatP = new Float32Array(24), vatC = new Float32Array(24);
  const glowP = new Float32Array(24), glowC = new Float32Array(24);
  let haloProg = null, haloBuf = null;
  let depthProg = null, dLoc = null;
  function depthReady() {
    if (depthProg) return;
    depthProg = layerProgram(gl, DEPTH_VS, DEPTH_FS, 'interiors depth');
    dLoc = { vp: gl.getUniformLocation(depthProg, 'uVP'), m: gl.getUniformLocation(depthProg, 'uModel'),
      topOn: gl.getUniformLocation(depthProg, 'uTopOn'), top: gl.getUniformLocation(depthProg, 'uTop'), well: gl.getUniformLocation(depthProg, 'uWell'), wellZ: gl.getUniformLocation(depthProg, 'uWellZ') };
  }
  const dSlide = {};
  return {
    get held() { return held.size; },
    // the occlusion's reach in the rooms you're inside, in GLASS tiles (context.js ssaoPass): ROOM's 0.4 m through the room's scale
    // GLASS tiles a metre in the rooms you're inside (context.js: the lens's planes in metres)
    get tilesPerMetre() { const r = this.ready[0] && this.ready[0].r; return r && r.M ? Math.hypot(r.M[4], r.M[5], r.M[6]) : 0; },
    get aoRadius() { const r = this.ready[0] && this.ready[0].r; return r && r.M ? INTERIOR_LIGHT.aoR * Math.hypot(r.M[4], r.M[5], r.M[6]) : 0; },
    inside: false,   // set each frame by context.js drawInteriors: you're walking inside one of these buildings
    // a room's lamps as they're lit this frame ({ p, k, c, show } in its own frame), the strobe's flash and the wash's
    // wander included: for the haze in a club's air (gl/room-haze.js), so the air flashes with the walls
    lampsLive: (r) => (r && Array.isArray(r.lamps) ? roomLamps(r).lamps : []),
    // what lights the air of a room with its light baked (gl/room-air.js), null for any other
    airOf,
    // THE ROOMS INTO THE OCCLUSION DEPTH (context.js occRooms): every ready room's solid parts, depth only, into whatever
    // target is bound. Glass parts are left out, so a window doesn't hide the street through it.
    drawDepth(vp, ox, oy) {
      if (!this.ready.length) return;
      depthReady();
      gl.useProgram(depthProg);
      gl.uniformMatrix4fv(dLoc.vp, false, vp); wellUniforms(gl, dLoc.well, dLoc.wellZ);
      let bent = false;
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      const M = new Float32Array(16);
      for (const { r, h } of this.ready) {
        if (r.voidNow) continue;
        M.set(r.M); M[12] -= ox; M[13] -= oy;
        const w = warpOf(r);
        if (w) {
          const p = depthW.p, at = (n) => gl.getUniformLocation(p, n);
          gl.useProgram(p); bent = true; setWarp(gl, at, w); setSlide(gl, at, r.slide);
          gl.uniformMatrix4fv(at('uVP'), false, vp); gl.uniformMatrix4fv(at('uModel'), false, M);
          gl.uniform1f(at('uTopOn'), Number.isFinite(r.top) ? 1 : 0); gl.uniform1f(at('uTop'), Number.isFinite(r.top) ? r.top : 0);
          wellUniforms(gl, at('uWell'), at('uWellZ'));
          for (const q of h.parts) if (!q.glass && q.n) { gl.bindVertexArray(q.vao); gl.drawArrays(gl.TRIANGLES, 0, q.n); }
          continue;
        }
        if (bent) { gl.useProgram(depthProg); bent = false; }
        gl.uniformMatrix4fv(dLoc.m, false, M);
        setSlide(gl, (n) => (n in dSlide ? dSlide[n] : (dSlide[n] = gl.getUniformLocation(depthProg, n))), r.slide);
        gl.uniform1f(dLoc.topOn, Number.isFinite(r.top) ? 1 : 0); if (Number.isFinite(r.top)) gl.uniform1f(dLoc.top, r.top);
        for (const p of h.parts) if (!p.glass && p.n) { gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.n); }
      }
      gl.bindVertexArray(null);
    },
    // `list`: [{ key, M (16, room frame -> GLASS tiles about the map window's centre), parts: () => [{ batch, tint }] }]
    // Uploads up to `budget` rooms it hasn't got; returns the ones ready to draw.
    sync(list, budget = 1) {
      frame++; texUpNow = 0;
      const ready = [], now = [], soon = [], slices = INTERIOR_LIGHT.upMB > 0;
      // a room's parts on the GPU (or on their way, in slices), its probe and mirrors measured; `r` needs only key and parts
      const build = (r) => {
        let h;
        try {
          const IB = globalThis.__intBuild, tb = IB ? performance.now() : 0;
          const all = r.parts(), bs = all.filter((p) => p.batch && p.batch.n > 0), solid = bs.filter((p) => !p.screen && !p.glass).map((p) => p.batch);
          const t0 = IB ? performance.now() : 0;
          h = { parts: bs.map((p) => { const q = part(p.batch, p.tint, p.screen, p.glass, p.cut, p.pic, p.det); q.hung = !!p.hung; return q; }), seen: frame };
          const t1 = IB ? performance.now() : 0;
          const mm = measuresOf(solid);
          h.probeAt = mm.probeAt; h.mirrors = mm.mirrors;
          if (IB) {
            const t2 = performance.now(), vn = bs.reduce((a, p) => a + p.batch.n, 0);
            IB.n++; IB.build = (IB.build || 0) + t0 - tb; IB.part += t1 - t0; IB.measure += t2 - t1; IB.verts += vn; (IB.keys[r.key] = (IB.keys[r.key] || 0) + 1);
            (IB.each = IB.each || []).push([r.key, Math.round(t0 - tb), Math.round(t1 - t0), Math.round(t2 - t1), vn]);
          }
          h.menOff = !!r.menOff;
          h.pend = h.parts.some((p) => p.pend);
          h.up = all.up || null; h.gone = all.gone || null;   // (room-interiors.js spend: the mesh's own copy goes once it's all here)
          held.set(r.key, h);
          if (!h.pend) isUp(h);
        }
        catch (e) { console.warn('[interiors] a room would not build:', r.key, e?.message); held.set(r.key, h = { parts: [], seen: frame }); }
        return h;
      };
      for (const r of list || []) {
        let h = held.get(r.key);
        if (!h && budget > 0) { budget--; h = build(r); }
        if (h) h.seen = frame;
        if (h && !h.pend) { ready.push({ r, h }); if (r.rid) lastUp.set(r.rid, r.key); continue; }
        if (h) now.push(h);
        // ⚠ A ROOM BUILT AGAIN KEEPS ITS OLD COPY TILL THE NEW ONE IS UP (2026-12-22). A switched lamp, drawn drapes or a
        // piece lifted out is a new key, and the new copy goes up in slices; inside your own building there's no box to
        // stand in (interiors-near.js `asBox`), so the room you stood in went for a few frames and came back.
        const was = r.rid ? lastUp.get(r.rid) : null, hw = was && was !== r.key ? held.get(was) : null;
        if (hw && !hw.pend) { hw.seen = frame; ready.push({ r: { ...r, key: was }, h: hw }); continue; }
        // not up yet: its box meanwhile (interiors-near.js `asBox`), a few dozen vertices, outside the budget
        if (slices && r.asBox) {
          const b = r.asBox();
          const hb = held.get(b.key) || build(b);
          if (hb) { hb.seen = frame; if (!hb.pend) ready.push({ r: b, h: hb }); }
        }
      }
      // the rooms you're walking toward, sent early (interiors-near.js `ahead`), after the ones wanted now
      if (slices) for (const r of list || []) {
        if (!r.ahead) continue;
        let h = held.get(r.ahead.key);
        if (!h && budget > 0) { budget--; h = build(r.ahead); }
        if (h) { h.seen = frame; if (h.pend) soon.push(h); }
      }
      if (now.length || soon.length) cpuMark('rooms:up', () => pump(now.concat(soon)));
      if (INTERIOR_LIGHT.keepMB > 0) keepWithin(INTERIOR_LIGHT.keepMB * 1048576);
      else for (const [key, h] of held) if (frame - h.seen > KEEP_FRAMES) drop(key);
      for (const [key, g] of decalGeo) if (frame - g.seen > KEEP_FRAMES) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); decalGeo.delete(key); }
      for (const [key, g] of extras) if (frame - (g.seen || 0) > KEEP_FRAMES) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); extras.delete(key); }
      craftLayer?.sweep(frame, KEEP_FRAMES);
      for (const [key, t] of decalTex) if (frame - (t.seen || 0) > KEEP_FRAMES) { gl.deleteTexture(t.tex); decalTex.delete(key); }
      for (const [key, t] of matTex) if (frame - (t.seen || 0) > KEEP_FRAMES) { gl.deleteTexture(t.tex); if (t.lean) gl.deleteTexture(t.lean); matTex.delete(key); }
      // a set's picture and a lobby's still go as their room does: both stayed till the view shut (2026-11-25)
      for (const [key, t] of screens) if (frame - (t.seen || 0) > KEEP_FRAMES) { gl.deleteTexture(t.tex); screens.delete(key); }
      for (const [key, t] of stills) if (frame - (t.seen || 0) > KEEP_FRAMES) { gl.deleteTexture(t.tex); stills.delete(key); }
      this.ready = ready;
      return ready.length;
    },
    ready: [],
    // whether a vat hall's fluid and tubes can be drawn yet (vatPrep), true for a room with none and where they never will be
    vatsIn: (r) => !r.vatsNow?.()?.length || vatMod === false || (vatLayer !== undefined && !!(vatLayer === null || r.vatLive)),
    lastVp: null, lastO: null,
    // A point in the frame's tiles (the rooms' list: about the map window's centre, z up) as a share of the picture,
    // { x, y } from its top left, and `f` its distance ahead (0 or less behind the eye), by last frame's camera; null
    // before a frame's been drawn. For a page laid onto a room's glass (freelook-view.js, room-envctl.js `project`).
    project(x, y, z) {
      if (!this.lastVp) return null;
      const p = projectThrough(this.lastVp, x - this.lastO[0], y - this.lastO[1], z, 1, 1);
      return { x: p.sx, y: p.sy, f: p.f };
    },
    // `cam` is the map-window camera; ox, oy the window's origin in the same tiles M is in. `portals` (windshield.js
    // streetPortals) are street doors to draw these rooms through; a room behind one is drawn only through it.
    draw(cam, cssH, ox, oy, light = {}, portals = null) {
      const ready = this.ready;
      if (!ready.length) return 0;
      const vp = mat4f(viewProjMatrix(cam, cssH));
      // kept for `project`: where a point of a room is on the picture, by the matrix it was drawn with
      this.lastVp = vp; this.lastO = [ox, oy];
      const through = portals && portals.length ? new Set(portals.map((p) => p.tile)) : null;
      // a vat hall you're in, ready before its room is drawn, which its vats light
      // (nor one that's bigger than its building, `shut`: interiors-near.js sticksOut)
      const open = (e) => !e.r.shut && (!through || !through.has(e.r.tile));
      const vr = ready.find((e) => e.r.vatLive && open(e)), V = vr ? vatPrep(vr, vp, ox, oy) : null;
      // and the room whose close-up figures are up (the vat hall's own frame when it's that one)
      const fr = ready.find((e) => (e.r.figLive || e.r.catLive) && open(e)), FV = fr ? (V && V.e === fr ? V : roomFrame(fr, vp, ox, oy)) : V;
      // a place's void: its field first, behind every room, and nothing of the city was drawn under it (gl/world.js PLACE)
      const PV = voidPrep(ready.filter((e) => e.r.voidNow && open(e)), vp, ox, oy);
      // (its people held back while it arrives: liveDraw skips these rooms)
      // (and while the void itself is still loading, or its layer isn't up yet: before this, the place's first frames
      // drew its people, then the arrival started and hid them, then printed them in: a flash of him before he appeared)
      voidHeld = PV ? (PV.hideFigs ? PV.rooms : null) : (voidLayer === undefined && voidMod !== false ? new Set(ready.filter((e) => e.r.voidNow && open(e) && e.r.voidNow())) : null);
      if (voidHeld && !voidHeld.size) voidHeld = null;
      // (and its walls, as depth only: you see the next room through a doorway, not through a wall)
      if (PV) { voidLayer.field(PV.vp, PV.eye, PV.now, PV.o); voidLayer.veil(PV.vp, PV.o); voidLayer.occlude(PV.vp, PV.o, ready.some((e) => e.r.headExtra)); }   // (no ceiling under the Architect's head: architect-head.js)
      sunPrepare(ready, vp, ox, oy, light);
      begin(vp, light, LIN_ON);
      let tris = 0;
      // one probe baked a frame at most, for a lit room with chrome that hasn't one; and the mirror in view, inside
      if (INTERIOR_LIGHT.probe) {
        // (chrome that's hung on the room and not in its mesh, a showroom's cars: room-display.js says where)
        for (const e of ready) if (!e.h.probeAt && Array.isArray(e.r.extra)) e.h.probeAt = e.r.extra.find((x) => x?.probeAt)?.probeAt || null;
        const pb = ready.find((e) => e.h.probeAt && Array.isArray(e.r.lamps) && e.r.lamp && !probes.has(e.r.key));
        if (pb) { cpuMark('rooms:probe', () => bakeProbe(pb, light)); begin(vp, light, LIN_ON); }
        else if (this.inside && INTERIOR_LIGHT.probeEvery > 0) {
          const now = performance.now();
          const sw = ready.find((e) => { const p = probes.get(e.r.key); return p && p.baked && (p.next > 0 || now - p.at > INTERIOR_LIGHT.probeEvery); });
          if (sw) {
            const p = probes.get(sw.r.key), f = p.next;
            cpuMark('rooms:probe', () => bakeProbe(sw, light, [f]));
            p.next = (f + 1) % 6; if (!p.next) p.at = now;
            begin(vp, light, LIN_ON);
          }
        }
      }
      if (this.inside) { const mt = cpuMark('rooms:mirror', () => mirrorPass(ready.filter(open), vp, ox, oy, light, (e) => (V && V.e === e ? V.light : glowLight(e.r, ox, oy)))); if (mt) { tris += mt; begin(vp, light, LIN_ON); } }
      else mirNow = null;
      // a room whose box is wholly out of the view isn't drawn: inside a building every room of it is kept whole
      // (interiors-near.js HOME_NEAR), and the ones behind you or on other floors out of sight cost the full mesh
      const cull = INTERIOR_CULL.on && globalThis.__interiorCull !== false;
      let culled = 0;
      // ⚠ INSIDE, THE ROOM'S FLOOR BEATS THE STREET'S. The ground pass pulls itself toward the eye (ground.js groundBias,
      // -4), so a ground-floor room's floor, at the same height, lost to it and showed the street's paving in stripes.
      // Pulled harder here, inside only: from the street the city must still win over a room's box at its kerb.
      // ⚠ NOT A ROOM OVER YOUR HEAD. Its floor is your ceiling, and the slope half of the pull moves a steep face furthest,
      // so the sides of what stands up there came through it as dark lines, a bar and its stools drawn on the ceiling of
      // the Penthouse's floor 30 (2026-12-24). A floor above you never meets the street's, so it needs no pull.
      // Nor a cellar under you (`below`): its floor is far under the street's, and the tops of its walls came up through the
      // boards of the Layover's office as three dark lines (2026-12-30).
      const pull = this.inside && INTERIOR_TUNE_PULL !== 0;
      // (the slope half to the floor alone, floorPullOf; `floorPull` 0 gives it to every face, as it was)
      const Vf = pull && INTERIOR_LIGHT.floorPull ? invert(vp, new Float32Array(16)) : null, slope = Vf ? 0 : INTERIOR_TUNE_SLOPE;
      if (pull) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(slope, INTERIOR_TUNE_PULL); }
      for (const e of ready) {
        if (!open(e)) continue;
        if (cull && e.r.box && e !== vr && e !== fr && boxOut(vp, e.r.box)) { culled++; continue; }
        const over = pull && e.r.M[14] > eyeW[2], below = pull && e.r.M[14] < -0.05 && eyeW[2] > 0;
        if (over || below) gl.polygonOffset(0, 0);
        overCut = over;
        if (Vf) {
          const fy = e.r.floorY || 0, T = light.target;
          gl.uniform1f(u('uFloorTop'), fy + FLOOR_LAID);
          gl.uniform1f(u('uFloorPull'), over || below ? 0 : floorPullOf(Vf, e.r.M[14] + e.r.M[6] * fy, T ? T.w : gl.drawingBufferWidth, T ? T.h : gl.drawingBufferHeight));
        }
        tris += timed('rooms:shell', () => drawRoom(e, ox, oy, null, V && V.e === e ? V.light : glowLight(e.r, ox, oy), null, vp));
        overCut = false;
        if (over || below) gl.polygonOffset(slope, INTERIOR_TUNE_PULL);
      }
      if (Vf) gl.uniform1f(u('uFloorPull'), 0);
      if (pull) { gl.polygonOffset(0, 0); gl.disable(gl.POLYGON_OFFSET_FILL); }
      if (FV && FV.e.r.figLive && FV.e.r.figLive.chrome && this.inside) { cpuMark('rooms:chrome', () => chromePass(FV.e, light)); begin(vp, light, LIN_ON); }
      if (FV) tris += liveDraw(FV, light);
      // a balcony rail's panes, bending the picture drawn so far (gl/room-bent.js), after every room so they bend them too
      for (const e of ready) if (e.r.bentNow && !e.r.shut && !(cull && e.r.box && e !== vr && e !== fr && boxOut(vp, e.r.box))) bentDraw(e, vp, ox, oy);
      for (const e of ready) if (e.r.haloLive && e.r.haloLive.batch && e.r.haloLive.batch.n && open(e)) tris += haloDraw(e, vp, ox, oy);
      if (V && FV !== V) tris += liveDraw(V, light);
      if (through) tris += drawPortals(vp, ox, oy, light, portals, ready);
      // and its floor, only where something stands, over the rooms' pieces' feet
      if (PV) { voidLayer.floor(PV.vp, PV.eye, PV.now, PV.o); voidLayer.points(PV.vp, PV.eye, PV.now, PV.o); gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); }
      gl.bindVertexArray(null);
      if (sunL) sunL.release();
      // `globalThis.__interiorStats = {}` in the console fills it each frame: what was drawn and how
      if (globalThis.__interiorStats) Object.assign(globalThis.__interiorStats, { rooms: ready.length, culled, portals: portals ? portals.length : 0,
        behind: through ? ready.filter((e) => through.has(e.r.tile)).map((e) => e.r.key + (e.r.still ? ' (still)' : '')) : [], tris,
        // how each room is lit: by ROOM's light (its lamps known) or the old tint, and what feeds it
        lit: ready.map((e) => ({ key: e.r.key, lamp: !!e.r.lamp, lamps: Array.isArray(e.r.lamps) ? e.r.lamps.length : null, level: e.r.lampLevel, wins: e.r.wins ? e.r.wins.length : null, dayK: e.r.dayK, probe: probes.has(e.r.key), mirrors: e.h.mirrors ? e.h.mirrors.length : 0, vat: !!e.r.vatLive })), day: dayNow });
      return tris;
    },
    dispose() {
      if (sunL) { sunL.dispose(); sunL = null; }
      for (const k of [...probes.keys()]) dropProbe(k);
      if (mir) { gl.deleteTexture(mir.t); gl.deleteFramebuffer(mir.fb); gl.deleteRenderbuffer(mir.rb); mir = null; }
      for (const key of [...held.keys()]) drop(key);
      if (haloBuf) { gl.deleteVertexArray(haloBuf.vao); gl.deleteBuffer(haloBuf.st.buf); haloBuf = null; }
      for (const s of stills.values()) gl.deleteTexture(s.tex);
      for (const t of screens.values()) gl.deleteTexture(t.tex);
      screens.clear();
      for (const t of decalTex.values()) gl.deleteTexture(t.tex);
      for (const t of matTex.values()) { gl.deleteTexture(t.tex); if (t.lean) gl.deleteTexture(t.lean); }
      matTex.clear();
      for (const g of decalGeo.values()) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); }
      decalTex.clear(); decalGeo.clear();
      for (const g of extras.values()) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); }
      extras.clear();
      craftLayer?.dispose(); craftLayer = null;
      if (vatLayer) { try { vatLayer.dispose(); } catch { /* the context may be gone already */ } }
      vatLayer = undefined; vatList = null;
      if (bentLayer) { try { bentLayer.dispose(); } catch { /* the context may be gone already */ } }
      bentLayer = undefined; bentList = null;
      if (voidLayer) { try { voidLayer.dispose(); } catch { /* the context may be gone already */ } }
      voidLayer = undefined;
      stills.clear(); dropTarget();
      if (pbuf) { gl.deleteVertexArray(pbuf.vao); gl.deleteBuffer(pbuf.buf); }
      gl.deleteProgram(prog); for (const q of [next && next.p, inkW, depthW]) if (q && q.p) gl.deleteProgram(q.p); if (pprog) gl.deleteProgram(pprog); if (depthProg) gl.deleteProgram(depthProg);
    },
  };

  function begin(vp, light, lin) {
    takeScenes();
    gl.useProgram(prog); gl.uniform1f(u('uTopOn'), 0); applyLinOut(gl, prog, lin === LIN_ON ? undefined : lin);
    gl.uniformMatrix4fv(u('uVP'), false, vp); lastVpIn = vp;
    // the eye, for the foil and the glass: the point the view-projection sends to w = 0
    const Vi = invert(vp, new Float32Array(16));
    if (Vi) { const ew = Vi[11] || 1e-9; eyeW[0] = Vi[8] / ew; eyeW[1] = Vi[9] / ew; eyeW[2] = Vi[10] / ew; gl.uniform3fv(u('uEyeW'), eyeW); }
    viewPx[0] = gl.drawingBufferWidth; viewPx[1] = gl.drawingBufferHeight;
    gl.uniform3fv(u('uDayAmb'), light.amb || [0.5, 0.5, 0.5]); gl.uniform1f(u('uRoomLit'), 0);
    { const a = light.amb || [0.5, 0.5, 0.5]; dayNow = Math.max(0, Math.min(1, (a[0] - 0.08) / 0.5)); const m = Math.max(a[0], a[1], a[2], 1e-3); sky[0] = a[0] / m; sky[1] = a[1] / m; sky[2] = a[2] / m; }
    // the frame's occlusion (context.js roomAo), on a unit clear of GLASS's, and the lift for its bloom
    const ao = INTERIOR_LIGHT.ao > 0 && light.ao && light.ao.tex;
    if (ao) { gl.activeTexture(gl.TEXTURE0 + AO_UNIT); gl.bindTexture(gl.TEXTURE_2D, light.ao.tex); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u('uAoTex'), AO_UNIT); }
    else gl.uniform1i(u('uAoTex'), SCREEN_UNIT);
    aoK = ao ? Math.min(1, light.ao.k * 2) * INTERIOR_LIGHT.ao * 0.6 : 0; gl.uniform1f(u('uAoK'), aoK);
    gl.uniform1f(u('uLift'), LIN.out > 0 ? INTERIOR_LIGHT.lift : 0);
    const T = light.target; gl.uniform2f(u('uViewPx'), T ? T.w : gl.drawingBufferWidth, T ? T.h : gl.drawingBufferHeight);
    gl.uniform3fv(u('uSun'), light.sun || [0, 0, 0]); gl.uniform1f(u('uDayK'), 1);
    gl.uniform1i(u('uStill'), STILL_UNIT); gl.uniform1i(u('uScreen'), SCREEN_UNIT); gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uDecalOn'), 0);
    gl.uniform1i(u('uMatTex'), SCREEN_UNIT); gl.uniform1f(u('uMatTexOn'), 0);
    gl.uniform1i(u('uRelTex'), STILL_UNIT); gl.uniform1f(u('uRelK'), 0);
    relK = light.detail > 0 && INTERIOR_LIGHT.relief > 0 ? INTERIOR_LIGHT.relief : 0;
    // the detail's array on its own unit, bound every pass (to nothing until it's painted) and its sampler always set:
    // left on unit 0 it would share it with a 2-D sampler and fail the draw (gl/core/detail/detail.js)
    const ds = (light.detail > 0 ? light.detail : 0) * (INTERIOR_LIGHT.detail > 0 ? INTERIOR_LIGHT.detail : 0);
    detOn = ds > 0 && detail.ready();
    detail.bind(DETAIL_UNIT); gl.uniform1i(u('uDet'), DETAIL_UNIT);
    // (and the baked light's, for the same reason: always their own two units, whether or not a room has any)
    gl.uniform1i(u('uVolC'), VOL_UNIT); gl.uniform1i(u('uVolD'), VOL_UNIT + 1); gl.uniform1f(u('uVolOn'), 0);
    gl.uniform1f(u('uDetOn'), detOn ? 1 : 0); gl.uniform4f(u('uDetP'), -1, 0, 0, 0);
    // soft things (docs/proposals/soft-materials.md): 'soft' the whole look's strength, 0 the picture without it
    { const I = INTERIOR_LIGHT, k = I.soft > 0 ? I.soft : 0; gl.uniform4f(u('uSoft'), I.fuzz * k, I.lay * k, I.pile * k, I.nap * k); }
    if (detOn) { const f = INTERIOR_LIGHT.detailFade || [6, 14]; gl.uniform1f(u('uDetStr'), ds); gl.uniform2f(u('uDetFade'), f[0], f[1]); }
    gl.uniform4f(u('uSunTo'), 0, 0, 0, 0); gl.uniform1f(u('uClipOn'), 0); gl.uniform1f(u('uStillOn'), 0); gl.uniform1f(u('uGlassOn'), 0); gl.uniform1i(u('uVatN'), 0); gl.uniform1f(u('uShutOn'), 0); gl.uniform1f(u('uProbeOn'), 0); gl.uniform1f(u('uProbeBake'), 0); gl.uniform1f(u('uMirrorOn'), 0); gl.uniform1f(u('uMirClipOn'), 0);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  }

  // THE CLONE VATS (one-world phase F): a vat hall's fluid, its machines and its sleepers, by the Stage's own layer
  // (gl/room-vat.js) through the room's matrix, so the march, the copy of the picture behind each vat and the depth test
  // all run in the room's metres and land on GLASS's picture. Only the room whose entry carries 'vatLive' (freelook-view.js
  // owVatTick: the cycle's scene and levels, the sleepers posed in the room's frame, their capsules and their light).
  // ⚠ LOADED THE FIRST TIME A VAT HALL IS DRAWN, and made once a context; null for good if it won't build.
  // A ROOM'S GLOWS ('glowLive' on its entry: [{ p in the room's frame, c }], a MORPHEX pod's ring and visor), through the
  // vats' own six lights as plain points (w -1, no caustic), as gl/room-renderer.js setGlows lights what's round them
  // A ROOM'S HALOS ('haloLive' on its entry: { batch, ver } in the room's frame, a MORPHEX pod's steam and ring): the
  // beasts' halo shader (gl/beast-light.js), through the room's matrix, added over the picture and writing no depth, as
  // gl/room-renderer.js draws its stage halos. Its program is made the first time a room has any.
  function haloDraw(e, vp, ox, oy) {
    const x = e.r.haloLive, Fr = roomFrame(e, vp, ox, oy);
    if (!Fr) return 0;
    if (!haloProg) { try { haloProg = layerProgram(gl, HALO_VS, linearOut(HALO_FS), 'interior halos'); } catch (err) { haloProg = false; console.warn('[interiors] no halos:', err && err.message); } }
    if (!haloProg) return 0;
    if (!haloBuf || haloBuf.ver !== x.ver || haloBuf.src !== x.batch) {
      if (haloBuf) { gl.deleteVertexArray(haloBuf.vao); gl.deleteBuffer(haloBuf.st.buf); }
      const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, ATTRS);
      st.write(x.batch.data, x.batch.n * STRIDE);
      haloBuf = { vao, st, ver: x.ver, src: x.batch, n: x.batch.n };
    }
    gl.useProgram(haloProg); applyLinOut(gl, haloProg);
    const hu = (n) => gl.getUniformLocation(haloProg, n);
    gl.uniformMatrix4fv(hu('uVP'), false, Fr.vp);
    gl.uniform3fv(hu('uEye'), Fr.eye);
    gl.uniform1f(hu('uTime'), performance.now() / 1000 % 1000);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(haloBuf.vao);
    gl.drawArrays(gl.TRIANGLES, 0, haloBuf.n);
    gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
    gl.useProgram(prog); gl.uniform1f(u('uTopOn'), 0);
    return haloBuf.n / 3;
  }
  function glowLight(r, ox, oy) {
    const list = r.glowLive;
    if (!list || !list.length) return null;
    const M = r.M, n = Math.min(6, list.length);
    glowP.fill(0); glowC.fill(0);
    for (let i = 0; i < n; i++) {
      const p = list[i].p, c = list[i].c || [1, 1, 1];
      glowP.set([M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12] - ox, M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13] - oy, M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14], -1], i * 4);
      glowC.set([Math.sqrt(Math.max(0, c[0])), Math.sqrt(Math.max(0, c[1])), Math.sqrt(Math.max(0, c[2])), 0], i * 4);
    }
    return { n, P: glowP, C: glowC, t: 0 };
  }
  // a room's frame on this frame's picture: its matrix about the window, the view-projection through it, the eye in it
  function roomFrame(e, vp, ox, oy) {
    const M = e.r.M.slice(); M[12] -= ox; M[13] -= oy;
    const Mi = invert(M, new Float32Array(16)), Vi = invert(vp, new Float32Array(16));
    if (!Mi || !Vi) return null;
    // the eye: the one point the view-projection sends to w = 0 at the screen's middle
    const ew = Vi[11] || 1e-9, E = [Vi[8] / ew, Vi[9] / ew, Vi[10] / ew];
    const eye = [Mi[0] * E[0] + Mi[4] * E[1] + Mi[8] * E[2] + Mi[12], Mi[1] * E[0] + Mi[5] * E[1] + Mi[9] * E[2] + Mi[13], Mi[2] * E[0] + Mi[6] * E[1] + Mi[10] * E[2] + Mi[14]];
    return { e, M, eye, eyeW: E, vp: multiply(vp, M, new Float32Array(16)) };
  }
  // A PLACE'S VOID (docs/proposals/the-inbetween.md): drawn in the frame of the first of its rooms (by key, so it's the same
  // room every frame), with every room's pieces brought into that frame, and its look blended between the rooms' kinds by
  // how near you are to each, so walking north the white goes to the Lattice's blue, the Broadcast's black, the Collapse.
  // THE DOORS ONWARD AND BEHIND (docs/proposals/the-inbetween.md): the rooms stand in a line north. A room's way north
  // stays shut till its task is done (spec.door_until, room-interiors.js doorOpen) and the room beyond isn't drawn till
  // then (spec.hidden_until); as it opens, a ring of sparks runs up the doorway. Once you're a metre into the next room,
  // the doorway you came through shuts behind you with the same sparks, and the room behind is sealed (self-look.js
  // sealRoom: not drawn again on this page). Coming back to the place after a while shuts what's behind you at once.
  // Returns how open each closing door is (0 to 1) by entry, and pushes the sparks onto `prints`.
  function voidDoors(vs, into, eye, now, prints) {
    const out = new Map(), n0 = vs[0].v.north, nl = n0 ? Math.hypot(n0[0], n0[1]) : 0;
    if (!nl) return out;
    const n = [n0[0] / nl, n0[1] / nl], fresh = now - voidSeen > VOID_AWAY_MS;
    const rows = vs.map(({ e, v }) => {
      const c = into(e, v.centre[0], v.floor || 0, v.centre[2]), s = c[0] * n[0] + c[2] * n[1];
      const half = v.corners ? Math.max(...v.corners.map(([x, z]) => { const q = into(e, x, v.floor || 0, z); return q[0] * n[0] + q[2] * n[1] - s; })) : 6;
      const door = v.north ? into(e, v.centre[0] + v.north[0], v.floor || 0, v.centre[2] + v.north[1]) : null;
      return { e, v, s, half, door, key: e.r.vkey || e.r.key };
    }).sort((a, b) => a.s - b.s);
    const se = eye[0] * n[0] + eye[2] * n[1];
    const ci = rows.findIndex((r) => Math.abs(se - r.s) <= r.half);
    const spark = (door, t0, dur) => prints.push({ c: door, t0, dur, h: 2.4, r: 1.05 });
    rows.forEach((r, i) => {
      // opening: the first frame its door is open at all, after a frame it was shut
      const k = r.v.door ?? 1, was = voidDoorWas.get(r.key);
      if (was === 0 && k > 0) voidAt.set(r.key + '#open', now);
      voidDoorWas.set(r.key, k > 0 ? 1 : 0);
      const ot = voidAt.get(r.key + '#open');
      if (ot != null && r.door && now - ot < 4500) spark(r.door, ot, 1.6);
      // closing: a room behind the one you're in, once you're a metre past its doorway
      if (ci <= 0 || i >= ci || !r.door) return;
      if (!voidAt.has(r.key)) {
        if (i === ci - 1 && !fresh && se - (rows[ci].s - rows[ci].half) < VOID_PAST_M) return;
        voidAt.set(r.key, fresh || i < ci - 1 ? now - VOID_CLOSE_MS : now);
      }
      const age = now - voidAt.get(r.key);
      if (age >= VOID_CLOSE_MS) { sealRoom(r.key); out.set(r.e, 0); return; }
      out.set(r.e, 1 - age / VOID_CLOSE_MS);
      spark(r.door, voidAt.get(r.key), VOID_CLOSE_MS / 1000);
    });
    return out;
  }
  function voidPrep(list, vp, ox, oy) {
    const VOID_REACH = 9;   // metres: how far a room's look carries
    const vs = list.map((e) => ({ e, v: e.r.voidNow() })).filter((x) => x.v).sort((a, b) => (a.e.r.key < b.e.r.key ? -1 : 1));
    if (!vs.length) return null;
    if (!voidMod) { voidMod = import('./room-void.js').then((m) => { voidMod = m; }, (err) => { voidMod = false; console.warn('[interiors] no void:', err && err.message); }); return null; }
    if (voidMod instanceof Promise || voidMod === false) return null;
    if (voidLayer === undefined) { try { voidLayer = voidMod.createVoidLayer(gl, {}); } catch (err) { voidLayer = null; console.warn('[interiors] no void:', err && err.message); } }
    if (!voidLayer) return null;
    const F = roomFrame(vs[0].e, vp, ox, oy);
    if (!F) return null;
    const Fi = invert(F.M, new Float32Array(16));
    if (!Fi) return null;
    // a point of room i's frame into the first room's: through i's matrix about the window, then back through the first's
    const into = (e, x, y, z) => {
      const M = e.r.M, X = M[0] * x + M[4] * y + M[8] * z + M[12] - ox, Y = M[1] * x + M[5] * y + M[9] * z + M[13] - oy, Z = M[2] * x + M[6] * y + M[10] * z + M[14];
      return [Fi[0] * X + Fi[4] * Y + Fi[8] * Z + Fi[12], Fi[1] * X + Fi[5] * Y + Fi[9] * Z + Fi[13], Fi[2] * X + Fi[6] * Y + Fi[10] * Z + Fi[14]];
    };
    const now = performance.now(), eye = F.eye, pieces = [], prints = [], boxes = [], gaps = [], K = voidMod.KIND_LOOK, look = { dark: 0, blue: 0, rush: 0, wire: 0, dim: 0 };
    const shut = voidDoors(vs, into, eye, now, prints);
    let wsum = 0;
    for (const { e, v } of vs) {
      for (const [x, z, r] of v.pieces || []) { const p = into(e, x, v.floor || 0, z); pieces.push([p[0], p[2], r]); }
      // somebody printed into being here (freelook-view.js voidPrint: room-local, on the room), for the sparks and the light
      for (const p of e.r.voidPrints || []) prints.push({ ...p, c: into(e, p.at[0], p.at[1], p.at[2]) });
      // its outline for the wireframe (room-void.js points), and its way north, which the walls' lines leave open
      if (v.corners) { const cs = v.corners.map(([x, z]) => into(e, x, v.floor || 0, z)); boxes.push({ corners: cs.map((q) => [q[0], q[2]]), floor: cs[0][1], height: v.height }); }
      // (a shut door, v.door 0, is no way through yet; one opening is a smaller hole with its frame, room-void.js)
      // (and one shutting behind you, voidDoors)
      const dk = shut.has(e) ? shut.get(e) : v.door ?? 1;
      if (v.north && dk > 0) {
        const g = into(e, v.centre[0] + v.north[0], v.floor || 0, v.centre[2] + v.north[1]);
        // the room the way leads into, and how dark it is, so its dark shows in the doorway from the moment it opens
        // (room-void.js veil): the room whose floor holds a point a metre and a half past the wall
        const nl = Math.hypot(v.north[0], v.north[1]) || 1, ux = v.north[0] / nl, uz = v.north[1] / nl;
        const b = into(e, v.centre[0] + v.north[0] + ux * 1.5, v.floor || 0, v.centre[2] + v.north[1] + uz * 1.5);
        let past = -1;
        for (const o of vs) {
          if (o.e === e || !o.v.corners) continue;
          const cs = o.v.corners.map(([x, z]) => into(o.e, x, o.v.floor || 0, z));
          let inside = false;
          for (let i = 0, j = cs.length - 1; i < cs.length; j = i++) {
            const [xi, , zi] = cs[i], [xj, , zj] = cs[j];
            if ((zi > b[2]) !== (zj > b[2]) && b[0] < (xj - xi) * (b[2] - zi) / (zj - zi) + xi) inside = !inside;
          }
          // a 'wire' room (the Broadcast) is pure black, a whole step past 'dark', so the Lattice's near-black door
          // veils fully onto it rather than missing the veil's threshold by a hair
          if (inside) { const kl = K[o.v.kind] || K.white; past = (kl.dark || 0) + (kl.wire || 0); break; }
        }
        gaps.push([...g, dk, past, b[0] - g[0], b[2] - g[2]]);
      }
      // the room you're standing in has its look outright: the blend by distance alone left you in a grey half-white a
      // few steps into the Lattice, with the In Between's white still carrying (David, 2026-12-01: "make the room dark
      // when you enter it"). The others only carry a little, for the doorway.
      let inHere = false;
      if (v.corners) {
        const cs = v.corners.map(([x, z]) => into(e, x, v.floor || 0, z));
        for (let i = 0, j = cs.length - 1; i < cs.length; j = i++) {
          const [xi, , zi] = cs[i], [xj, , zj] = cs[j];
          if ((zi > eye[2]) !== (zj > eye[2]) && eye[0] < (xj - xi) * (eye[2] - zi) / (zj - zi) + xi) inHere = !inHere;
        }
      }
      const c = into(e, v.centre[0], v.centre[1], v.centre[2]), d = Math.hypot(eye[0] - c[0], eye[2] - c[2]), w = (inHere ? 400 : Math.exp(-((d / VOID_REACH) ** 2))) + 1e-6, k = K[v.kind] || K.white;
      look.dark += k.dark * w; look.blue += k.blue * w; look.rush += k.rush * w; look.dim += (k.dim || 0) * w; if (inHere && k.wire) look.noLight = 1; wsum += w;
    }
    look.dark /= wsum; look.blue /= wsum; look.rush /= wsum; look.dim /= wsum;
    voidLayer.step(now, eye);
    const v0 = vs[0].v;
    // THE ARRIVAL (gl/room-void.js): the first frame a place is drawn after it's been away a while starts it, and while it
    // runs, every room of the place is printed in from the floor up (its mesh cut at the sweep, interiors.js uTop) and its
    // people are held back
    // (a gap from the page being hidden or the window losing focus, an alt-tab, is not having been away: the room
    // carries on as it was, David 2026-11-30)
    // (the first draw always arrives: with voidSeen at -Infinity any focus or blur since load would count as away)
    if (now - voidSeen > VOID_AWAY_MS && !(voidSeen > -Infinity && pageAwayAt > voidSeen)) voidLayer.arrive(now, eye, F.vp, v0.floor || 0);
    voidSeen = now;
    const A = voidLayer.arrival(now);
    // (the frame's own cut kept aside, so a room object drawn again next frame gets it back when the print's done)
    for (const { e, v } of vs) {
      if (!('topBase' in e.r)) e.r.topBase = e.r.top;
      const base = Number.isFinite(e.r.topBase) ? e.r.topBase : Infinity;
      e.r.top = A && A.print < 1 ? Math.min(base, (v.floor || 0) + A.print * voidLayer.PRINT_H - 0.01) : e.r.topBase;
    }
    return { vp: F.vp, eye, now, hideFigs: !!(A && !A.people), rooms: new Set(vs.map((x) => x.e)), o: { kind: v0.kind, north: v0.north, floor: v0.floor || 0, pieces, prints, boxes, gaps, look } };
  }
  // GLASS THAT BENDS WHAT'S BEHIND IT (gl/room-bent.js), as the Stage draws it: one layer, its panes reloaded when the
  // room drawn changes. The module comes in the first time a room has panes; until then, and if it can't, none are drawn.
  function bentDraw(e, vp, ox, oy) {
    const list = e.r.bentNow();
    if (!list || !list.length) return;
    if (!bentMod) { bentMod = import('./room-bent.js').then((m) => { bentMod = m; }, (err) => { bentMod = false; console.warn('[interiors] no bent glass:', err && err.message); }); return; }
    if (bentMod instanceof Promise || bentMod === false) return;
    if (bentLayer === undefined) { try { bentLayer = bentMod.createBentLayer(gl); } catch (err) { bentLayer = null; console.warn('[interiors] no bent glass:', err && err.message); } }
    if (!bentLayer) return;
    if (bentList !== list) { bentList = list; bentLayer.setPanes(list); }
    const Fr = roomFrame(e, vp, ox, oy);
    if (!Fr) return;
    const view = gl.getParameter(gl.VIEWPORT);
    timed('rooms:bent', () => bentLayer.draw(Fr.vp, Fr.eye, view[2], view[3], 1));
    gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
  function vatPrep(e, vp, ox, oy) {
    const r = e.r, live = r.vatLive, list = live && r.vatsNow ? r.vatsNow() : null;
    if (!live || !list || !list.length) return null;
    if (!vatMod) { vatMod = import('./room-vat.js').then((m) => { vatMod = m; }, (err) => { vatMod = false; console.warn('[interiors] no fluid in the vats:', err && err.message); }); return null; }
    if (vatMod instanceof Promise || vatMod === false) return null;
    if (vatLayer === undefined) { try { vatLayer = vatMod.createVatLayer(gl, {}); } catch (err) { vatLayer = null; console.warn('[interiors] no fluid in the vats:', err && err.message); } }
    if (!vatLayer) return null;
    if (vatList !== list) { vatList = list; vatLayer.setVats(list); vatLayer.setGantries(r.gantriesNow ? r.gantriesNow() : []); }
    vatLayer.setScene(live.scene || null);
    for (const l of live.levels || []) vatLayer.setLevel(l.id, l.k);
    vatLayer.setBodies(live.bodies || []);
    const Fr = roomFrame(e, vp, ox, oy);
    if (!Fr) return null;
    const { M, eye } = Fr;
    // each lit column into the frame's tiles: its base through the matrix, its radius and height by the room's scale
    const sc = Math.hypot(M[4], M[5], M[6]) || 1, L = vatLayer.lights(eye, live.gain || 1);
    vatP.fill(0); vatC.fill(0);
    for (let i = 0; i < L.n; i++) {
      const p = [L.P[i * 4], L.P[i * 4 + 1], L.P[i * 4 + 2]];
      vatP.set([M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14], L.P[i * 4 + 3] * sc], i * 4);
      vatC.set([L.C[i * 4], L.C[i * 4 + 1], L.C[i * 4 + 2], L.C[i * 4 + 3] * sc], i * 4);
    }
    return { ...Fr, live, light: { n: L.n, P: vatP, C: vatC, t: (performance.now() / 1000) % 600 } };
  }
  // After the rooms, the room you're in comes alive: its close-up figures ('figLive', freelook-view.js owFigTick: whoever's
  // lying down, a vat's sleeper), then a vat hall's fluid and machines (it reads the picture drawn so far through the bent
  // ray) and its glass over them, then the censor's panels over the picture as it then stands. `V` is the vat hall's
  // frame (vatPrep), or the figures' room's own (roomFrame).
  // A ROOM'S PEOPLE AND CATS INTO ONE OF OUR OWN PASSES (the mirror, the probe), through 'vp' (the room's frame to clip)
  // from 'eye' (the room's frame). Those targets hold display values, so the figures' light goes out unencoded for the
  // draw; 'flip' when vp mirrors the picture, so a figure's front faces are still its front. Their censor's panels too.
  function figsInto(e, vp, eye, light, flip = false) {
    if (!INTERIOR_LIGHT.people || (voidHeld && voidHeld.has(e))) return;
    const fig = e.r.figLive, F = light.figures, recs = fig && fig.recs, cats = e.r.catLive;
    if (!F || !((recs && recs.length) || (cats && cats.cats && cats.cats.length))) return;
    const lin = LIN.out, dim = (light.amb || [0.3, 0.3, 0.3]).map((c) => c * 0.4);
    LIN.out = 0;
    if (flip) gl.frontFace(gl.CW);
    try {
      if (recs && recs.length) { const E = peopleEnv(e, fig, eye, dim); lightPeople(recs, E.lamps, E.wins, E.amb); timed('rooms:figures', () => F.draw(vp, recs, E)); }
      if (F.cats && cats && cats.cats.length) F.cats(vp, cats.cats, peopleEnv(e, cats, eye, dim));
      if (recs && recs.length && F.censor) F.censor(vp, recs, eye);
    } catch (err) { console.warn('[interiors] the people would not draw in the pass:', err && err.message); }
    finally {
      LIN.out = lin;
      if (flip) gl.frontFace(gl.CCW);
      gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(null);
    }
  }
  function liveDraw(V, light) {
    if (voidHeld && voidHeld.has(V.e)) return 0;
    const fig = V.e.r.figLive, F = light.figures, recs = fig && fig.recs;
    let tris = 0;
    const dim = (light.amb || [0.3, 0.3, 0.3]).map((c) => c * 0.4);
    if (F && recs && recs.length) {
      // their light, each one's key, and their shadows on the floor before they're drawn over it
      const E = peopleEnv(V.e, fig, V.eye, dim), cast = lightPeople(recs, E.lamps, E.wins, E.amb);
      try { peopleShadows(V, cast, F, light); } catch (err) { console.warn('[interiors] the people cast no shadow:', err && err.message); }
      timed('rooms:figures', () => F.draw(V.vp, recs, E));
    }
    // and its cats (freelook-view.js owCatTick, gl/cat-layer.js)
    const cats = V.e.r.catLive;
    if (F && F.cats && cats && cats.cats.length) F.cats(V.vp, cats.cats, peopleEnv(V.e, cats, V.eye, dim));
    if (V.live) tris += vatDraw(V);
    if (F && recs && recs.length && F.censor) F.censor(V.vp, recs, V.eye);
    gl.useProgram(prog); gl.uniform1f(u('uTopOn'), 0);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    return tris;
  }
  function vatDraw(V) {
    const view = gl.getParameter(gl.VIEWPORT), w = view[2], h = view[3], now = performance.now();
    let tris = 0;
    vatLayer.step(now, V.eye);
    const lk = 0.035 + 0.1 * (V.e.r.lamp ? 1 : 0.2), amb = LIN.out ? linRgb([lk, lk, lk]) : [lk, lk, lk];
    timed('rooms:vats', () => { vatLayer.draw(V.vp, V.eye, w, h, { now, amb, lin: LIN.out > 0 }); });
    // the glass, premultiplied over what's behind it, writing no depth; each vat's own still fill left out of it
    const glass = V.e.h.parts.filter((p) => p.glass);
    if (glass.length) {
      gl.useProgram(prog); gl.uniform1f(u('uTopOn'), 0); applyLinOut(gl, prog);
      gl.uniformMatrix4fv(u('uModel'), false, new Float32Array(V.M));
      gl.uniform3fv(u('uLamp'), V.e.r.lamp || [0, 0, 0]); gl.uniform1i(u('uGLampN'), 0); gl.uniform1f(u('uRoomLit'), 0);
      gl.uniform1i(u('uVatN'), V.light.n);
      if (V.light.n) { gl.uniform4fv(u('uVatP'), V.light.P); gl.uniform4fv(u('uVatC'), V.light.C); gl.uniform1f(u('uVatT'), V.light.t); }
      gl.uniform1f(u('uGlassOn'), 1); gl.uniform3fv(u('uEyeW'), V.eyeW); gl.uniform1f(u('uClipOn'), 0); gl.uniform1f(u('uStillOn'), 0); gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uDecalOn'), 0);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of glass) {
        gl.uniform3fv(u('uTint'), p.tint);
        gl.bindVertexArray(p.vao);
        if (!p.cut) { gl.drawArrays(gl.TRIANGLES, 0, p.n); tris += p.n / 3; continue; }
        const cut = p.cut.filter((g) => g[0] + g[1] <= p.n).sort((a, b) => a[0] - b[0]);
        let at = 0;
        for (const [a, n] of cut) { if (a > at) gl.drawArrays(gl.TRIANGLES, at, a - at); at = Math.max(at, a + n); }
        if (p.n > at) gl.drawArrays(gl.TRIANGLES, at, p.n - at);
        tris += p.n / 3;
      }
      gl.uniform1f(u('uGlassOn'), 0); gl.uniform1i(u('uVatN'), 0);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    return tris;
  }
  // one room's parts; `clip` is the portal's plane (about the same origin as M, after ox, oy come off)
  // THE PROBE (gl/room-renderer.js bakeProbe): a lit room with chrome or polish, seen six ways from where its chrome is, once
  // when it's ready, into a mipped cube its chrome reads back box-projected. Display values, as the Stage's.
  function dropProbe(key) {
    const p = probes.get(key);
    if (!p) return;
    gl.deleteTexture(p.t); gl.deleteFramebuffer(p.fb); gl.deleteRenderbuffer(p.rb); probes.delete(key);
  }
  function bakeProbe({ r, h }, light, faces = [0, 1, 2, 3, 4, 5]) {
    const old = probes.get(r.key);
    if (old && old.baked) return refreshProbe(old, { r, h }, light, faces);
    const at = h.probeAt, S = INTERIOR_LIGHT.probeSize;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.floor(Math.log2(S)) + 1, gl.RGBA8, S, S);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, a, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, S, S);
    const pr = { t, fb, rb, size: S, p: at.p, min: at.min, max: at.max, baked: false, at: performance.now(), next: 0 };
    probes.set(r.key, pr);
    refreshProbe(pr, { r, h }, light, faces);
  }
  // draws 'faces' of the probe's cube again from where it stands, and its mips once the last face is in
  function refreshProbe(pr, { r, h }, light, faces) {
    const at = h.probeAt, S = pr.size, t = pr.t, fb = pr.fb, rb = pr.rb;
    // nothing of ours bound where the bake reads while it writes: the cube off its unit, the mirror's off its own
    gl.activeTexture(gl.TEXTURE0 + PROBE_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    gl.activeTexture(gl.TEXTURE0 + MIRROR_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.viewport(0, 0, S, S);
    gl.useProgram(prog); applyLinOut(gl, prog, 0);
    gl.uniformMatrix4fv(u('uModel'), false, IDENT);
    gl.uniform1f(u('uLampM'), 1); gl.uniform1i(u('uVatN'), 0); gl.uniform1i(u('uGLampN'), 0);
    gl.uniform3f(u('uSun'), 0, 0, 0); gl.uniform1f(u('uDayK'), r.dayK ?? 1);
    gl.uniform1f(u('uTopOn'), Number.isFinite(r.top) ? 1 : 0); if (Number.isFinite(r.top)) gl.uniform1f(u('uTop'), r.top);
    gl.uniform1f(u('uClipOn'), 0); gl.uniform1f(u('uStillOn'), 0); gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uDecalOn'), 0); gl.uniform1f(u('uGlassOn'), 0);
    gl.uniform1f(u('uAoK'), 0); gl.uniform1f(u('uLift'), 0); gl.uniform1f(u('uProbeOn'), 0); gl.uniform1f(u('uProbeBake'), 1); gl.uniform1f(u('uMirrorOn'), 0);
    gl.uniform1f(u('uRoomLit'), 1); gl.uniform3fv(u('uEyeW'), at.p); gl.uniform2f(u('uViewPx'), S, S);
    const RL = roomLamps(r);
    roomEnv.eye = at.p; roomEnv.lamps = RL.lamps;
    setRoomLight(gl, P, roomEnv, 1e9, 1e9); setAnnex(RL); setBake(h, r, RL, Math.max(0, Math.min(1, r.lampLevel ?? 1)));
    roomDay(r, Math.max(0, Math.min(1, r.lampLevel ?? 1))); setSun(r, true);
    // the comic light only while the comic look shades the world (house-style.js worldLightOn); the ink is comicOn's
    gl.uniform1f(u('uComic'), worldLightOn() ? 1 : 0); gl.uniform1f(u('uStreet'), 1);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
    gl.clearColor(0.03, 0.03, 0.035, 1);
    for (const i of faces) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, t, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(u('uVP'), false, faceVP(at.p, i, faceM));
      for (const p of h.parts) { if (p.glass || p.screen) continue; usePart(p); gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.n); }
      gl.uniform1f(u('uMatTexOn'), 0); gl.uniform1f(u('uRelK'), 0); gl.uniform4f(u('uDetP'), -1, 0, 0, 0);
      // whoever's in the room, as the Stage's probe has them, from where the chrome is
      { figsInto({ r, h }, faceM, at.p, light); gl.uniformMatrix4fv(u('uModel'), false, IDENT); gl.uniform1f(u('uProbeBake'), 1); }
    }
    gl.clearColor(0, 0, 0, 0);
    if (faces.includes(5)) { gl.bindTexture(gl.TEXTURE_CUBE_MAP, t); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); }
    gl.uniform1f(u('uProbeBake'), 0);
    restoreTarget(light);
    pr.baked = true;
  }
  // THE CHROME FIGURE'S MIRROR (docs/proposals/the-inbetween.md): the room's people, you among them as you stood half a
  // second ago (freelook-view.js owChromeSelf), seen six ways from the chrome figure's chest into a small cube, cleared
  // see-through, so his shader lays your real figure over the void it works out itself. Two faces a frame; the chrome
  // figure itself is never in it (it's drawn from inside him), and the cube is never bound while it's drawn into.
  function chromePass(e, light) {
    const fig = e.r.figLive, X = fig.chrome, F = light.figures;
    if (!F || !X || !X.recs.length) return;
    const S = INTERIOR_LIGHT.chromeSize || 160;
    // isContextLost, never isTexture: that's a round trip to the GPU process every frame (figure-hd.js noCube)
    if (!chromeCube || chromeCube.size !== S || gl.isContextLost()) {
      if (chromeCube) { gl.deleteTexture(chromeCube.t); gl.deleteFramebuffer(chromeCube.fb); gl.deleteRenderbuffer(chromeCube.rb); }
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA8, S, S);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, a, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
      const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, S, S);
      chromeCube = { t, fb, rb, size: S, next: 0, filled: 0 };
    }
    const C = chromeCube;
    gl.activeTexture(gl.TEXTURE0 + CHROME_CUBE_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, C.fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, C.rb);
    gl.viewport(0, 0, S, S);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    const dim = (light.amb || [0.3, 0.3, 0.3]).map((c) => c * 0.4);
    // all six the first time, then two a frame
    const faces = C.filled < 6 ? [0, 1, 2, 3, 4, 5] : [C.next, (C.next + 1) % 6];
    // display values, as the probe holds them: linear light in 8 bits crushed you to black (his shader decodes them)
    const lin = LIN.out;
    LIN.out = 0;
    try {
      for (const i of faces) {
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, C.t, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        timed('rooms:mirrorFigures', () => F.draw(faceVP(X.p, i, faceM), X.recs, { eye: X.p, lamps: fig.lamps, amb: fig.amb || dim }));
      }
    } catch (err) { console.warn('[interiors] the chrome mirror would not draw:', err && err.message); }
    finally { LIN.out = lin; }
    C.filled = 6; C.next = (faces[faces.length - 1] + 1) % 6;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
    gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    restoreTarget(light);
    // and his records read it from here (gl/figure-hd.js uChromeCube)
    X.scene.cube = { tex: C.t, p: X.p };
  }
  // the frame's own target and viewport back, after a pass into one of ours
  function restoreTarget(light) {
    const T = light.target;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T ? T.fb : null);
    gl.viewport(0, 0, T ? T.w : gl.drawingBufferWidth, T ? T.h : gl.drawingBufferHeight);
  }
  // THE MIRROR (gl/room-renderer.js mirrorInView): in a room you're inside, the flat of mirror most in view, its room drawn again
  // through its reflection into a target at the picture's size, which the glass reads back where it is on the screen
  function mirrorTarget(w, h) {
    if (!mir) mir = { t: null, fb: gl.createFramebuffer(), rb: gl.createRenderbuffer(), w: 0, h: 0 };
    if (mir.w !== w || mir.h !== h) {
      if (mir.t) gl.deleteTexture(mir.t);
      mir.t = texture2D(gl, { w, h }); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, mir.rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, mir.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mir.t, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, mir.rb);
      mir.w = w; mir.h = h;
    }
    return mir;
  }
  // a room's vats' and glows' lights (GLASS tiles) as they stand in the mirror: through the room's frame, reflected, and
  // back out (M·R·M⁻¹), so the glass shows the vats lighting what's round them as the room does
  function reflectLights(L, M, R) {
    if (!L || !L.n) return null;
    const Mi = invert(new Float32Array(M), new Float32Array(16));
    if (!Mi) return null;
    const W = multiply(multiply(new Float32Array(M), R, new Float32Array(16)), Mi, new Float32Array(16)), P = new Float32Array(L.P);
    for (let i = 0; i < L.n; i++) {
      const x = L.P[i * 4], y = L.P[i * 4 + 1], z = L.P[i * 4 + 2];
      P[i * 4] = W[0] * x + W[4] * y + W[8] * z + W[12];
      P[i * 4 + 1] = W[1] * x + W[5] * y + W[9] * z + W[13];
      P[i * 4 + 2] = W[2] * x + W[6] * y + W[10] * z + W[14];
    }
    return { ...L, P };
  }
  function mirrorPass(ready, vp, ox, oy, light, lightsOf = () => null) {
    mirNow = null;
    if (!INTERIOR_LIGHT.mirror) return 0;
    for (const e of ready) {
      const { r, h } = e;
      if (!h.mirrors || !h.mirrors.length || !Array.isArray(r.lamps) || !r.lamp) continue;
      const M = r.M.slice(); M[12] -= ox; M[13] -= oy;
      const eye = roomEye(M);
      if (!eye) continue;
      const m = mirrorInView(h.mirrors, eye, multiply(vp, new Float32Array(M), mirVP));
      if (!m) continue;
      // at a share of the picture's size ('mirrorRes'): the glass reads it back by where it is on the screen, so any size
      // lines up, and the room drawn again a second time is the dearest thing in a frame with a mirror in it
      const T = light.target, k = Math.max(0.25, Math.min(1, INTERIOR_LIGHT.mirrorRes || 1));
      const W = Math.max(1, Math.round((T ? T.w : gl.drawingBufferWidth) * k)), H = Math.max(1, Math.round((T ? T.h : gl.drawingBufferHeight) * k));
      const tg = mirrorTarget(W, H);
      gl.activeTexture(gl.TEXTURE0 + MIRROR_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fb); gl.viewport(0, 0, W, H);
      gl.clearColor(0.03, 0.03, 0.035, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.clearColor(0, 0, 0, 0);
      gl.useProgram(prog); applyLinOut(gl, prog, 0);
      gl.uniform4f(u('uMirClip'), m.n[0], m.n[1], m.n[2], m.d); gl.uniform1f(u('uMirClipOn'), 1); gl.uniform1f(u('uLift'), 0);
      const R = reflectM(m.n, m.d);
      const tris = timed('rooms:mirror', () => drawRoom(e, ox, oy, null, reflectLights(lightsOf(e), M, R), R));
      gl.uniform1f(u('uMirClipOn'), 0);
      // and you and whoever's in the room, through the glass: their matrix the room's reflected, lit from the reflected eye
      { const re = [R[0] * eye[0] + R[4] * eye[1] + R[8] * eye[2] + R[12], R[1] * eye[0] + R[5] * eye[1] + R[9] * eye[2] + R[13], R[2] * eye[0] + R[6] * eye[1] + R[10] * eye[2] + R[14]];
        figsInto(e, multiply(mirVP, R, new Float32Array(16)), re, light, true); }
      restoreTarget(light);
      mirNow = { key: r.key, n: m.n, d: m.d };
      return tris;
    }
    return 0;
  }
  // `parts` defaults to the room's own; an extra's `ink` batch (the X-90's shell, freelook-view.js) passes its own
  // `ol` { ft, px, col, flat }: the prompt's outline (drawOutlines), its own line in its own colour, comic look or not.
  // `flat`: a doorway's ring (gl/room-lock.js doorRing), a line on the wall: not set behind itself, where the wall would
  // hide it, and pushed out whichever way its faces turn
  // `top`: where the room is cut off (uTop), for its line to stop there too, or null for no cut.
  // ⚠ WITHOUT IT THE ROOM BELOW CAME UP THROUGH THE FLOOR. The Bay under Golden Goose Gardens is drawn without its ceiling
  // while you're over it, and the slab on that ceiling still got its ink: half the Stands' floor was one flat dark sheet,
  // with the comic look on only (2026-12-26).
  // `warp`: the room's furniture as it's bent this frame (gl/warp-glsl.js), `ws` 1 for the stand-ins' own rows
  // `slide`: the chairs drawn out from their tables this frame (gl/slide-glsl.js), for the room's own parts
  function drawInk(h, M, eye, parts = h.parts, w = 1, ol = null, top = null, warp = null, ws = 0, slide = null) {
    if (inkP === undefined) { try { inkP = layerProgram(gl, INK_CUT_VS, INK_CUT_FS, 'interiors ink'); } catch (err) { inkP = null; console.warn('[interiors] no ink:', err && err.message); } }
    if (!inkP || !lastVpIn) return 0;
    const ip = warp ? inkW.p : inkP, iu = (n) => gl.getUniformLocation(ip, n);
    gl.useProgram(ip);
    if (warp) setWarp(gl, iu, warp, ws);
    setSlide(gl, iu, slide);
    multiply(lastVpIn, new Float32Array(M), inkVP);
    const k = viewPx[1] / 900, ink = ol || inkOf({ ft: 0.006 * w, px: [1.1 * w, 3.0 * w], col: inkCol });
    gl.uniformMatrix4fv(iu('uVP'), false, inkVP);
    gl.uniform2f(iu('uShake'), 0, 0); gl.uniform2f(iu('uRes'), viewPx[0], viewPx[1]);
    gl.uniform4f(iu('uInk'), ink.ft, ink.px[0] * k, ink.px[1] * k, ol?.flat ? 0 : 0.0004);
    gl.uniform2f(iu('uBack'), 0, 0);
    gl.uniform4f(iu('uInkEye'), eye[0], eye[1], eye[2], ol?.flat ? 0 : INTERIOR_LIGHT.floorPull && !ol ? 2 : 1);   // 2: gl/ink.js landed
    gl.uniform3fv(iu('uCol'), ink.col); gl.uniform3f(iu('uKey'), 0, -1, 0);
    gl.uniform2f(iu('uCut'), Number.isFinite(top) ? top : 0, Number.isFinite(top) ? 1 : 0);
    wellUniformsIn(gl, iu('uWell'), iu('uWellZ'), M, !parts[0]?.lift);   // (never round the lift that's down it)
    let n = 0;
    for (const p of parts) { if (p.glass || p.screen) continue; gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.n); n += p.n / 3; }
    gl.useProgram(prog);
    return n;
  }
  // 'mirR': the room drawn into the mirror pass, through its reflection (interiors-probe.js reflectM) in the room's frame,
  // so the eye roomEye finds is the reflected one and the room is lit from where you'd see it in the glass
  function drawRoom({ r, h }, ox, oy, clip, vat = null, mirR = null, cullVP = null) {
    let tris = 0;
    const M0 = r.M.slice(); M0[12] -= ox; M0[13] -= oy;
    const M = mirR ? Array.from(multiply(M0, mirR, new Float32Array(16))) : M0;
    const warp = warpOf(r);
    // (a room with its furniture changing is drawn whole: a run is kept or left out by where it was built, and a chair on
    // the ceiling isn't there any more)
    const slide = r.slide && r.slide.n > 0 ? r.slide : null;
    const mvp = cullVP && !warp && !slide && globalThis.__roomChunk !== false ? multiply(cullVP, M, MVP) : null;
    warpWanted(r.warp);
    if (hasWarp) setWarp(gl, u, warp);
    setSlide(gl, u, slide);
    gl.uniform1f(u('uLampM'), Math.hypot(M[4], M[5], M[6]) || 1);
    gl.uniform1i(u('uVatN'), vat ? vat.n : 0);
    if (vat && vat.n) { gl.uniform4fv(u('uVatP'), vat.P); gl.uniform4fv(u('uVatC'), vat.C); gl.uniform1f(u('uVatT'), vat.t); }
    gl.uniformMatrix4fv(u('uModel'), false, new Float32Array(M));
    gl.uniform3fv(u('uLamp'), r.lamp || [0, 0, 0]); gl.uniform1f(u('uDayK'), r.dayK ?? 1);
    // cut off at its own ceiling (uTop), if the frame says where that is (interiors-near.js interiorsFrame 'top')
    gl.uniform1f(u('uTopOn'), Number.isFinite(r.top) ? 1 : 0); if (Number.isFinite(r.top)) gl.uniform1f(u('uTop'), r.top);
    gl.uniform1f(u('uUnder'), overCut ? 1 : 0);
    // the room's lamps, through its matrix to the window's tiles, as its vertices go (uModel)
    const ls = r.lamp && r.lamps ? r.lamps.slice(0, 6) : [];
    lampP.fill(0);
    ls.forEach((l, i) => { const p = l.p; lampP.set([M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14], (l.k ?? 1) * 0.55], i * 4); });
    gl.uniform1i(u('uGLampN'), ls.length);
    if (ls.length) { gl.uniform4fv(u('uGLampP'), lampP); gl.uniform1f(u('uLampM'), Math.hypot(M[4], M[5], M[6]) || 1); }
    // ROOM's light on a whole room that knows its lamps (interiors-near.js 'lamps'): the eye taken into the room's frame
    const lit = INTERIOR_LIGHT.room && Array.isArray(r.lamps) && !!r.lamp && roomEye(M);
    gl.uniform1f(u('uRoomLit'), lit ? 1 : 0);
    let lv = 0;
    if (lit) { gl.uniform1f(u('uT'), (performance.now() / 1000) % 600); gl.uniform1f(u('uFlame'), INTERIOR_LIGHT.flame); }
    if (lit) { lv = Math.max(0, Math.min(1, r.lampLevel ?? 1)); gl.uniform1f(u('uLampDim'), 0.28 + 0.72 * lv); }
    // through a portal the room is drawn in a patch of its own target, where the frame's occlusion doesn't line up
    gl.uniform1f(u('uAoK'), clip || mirR ? 0 : aoK);
    // its chrome's probe, and the mirror this frame's pass was drawn for (not in the pass itself)
    const pr = lit && probes.get(r.key), mOn = !mirR && mirNow && mirNow.key === r.key;
    gl.uniform1f(u('uProbeOn'), pr && pr.baked ? 1 : 0);
    if (pr && pr.baked) {
      gl.activeTexture(gl.TEXTURE0 + PROBE_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, pr.t); gl.activeTexture(gl.TEXTURE0);
      gl.uniform3fv(u('uProbeP'), pr.p); gl.uniform3fv(u('uProbeMin'), pr.min); gl.uniform3fv(u('uProbeMax'), pr.max);
    }
    gl.uniform1f(u('uMirrorOn'), mOn ? 1 : 0);
    if (mOn) {
      gl.activeTexture(gl.TEXTURE0 + MIRROR_UNIT); gl.bindTexture(gl.TEXTURE_2D, mir.t); gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(u('uMirrorPl'), mirNow.n[0], mirNow.n[1], mirNow.n[2], mirNow.d);
    }
    if (lit) {
      const RL = roomLamps(r);
      roomEnv.eye = lit; roomEnv.lamps = RL.lamps;
      setRoomLight(gl, P, roomEnv, viewPx[0], viewPx[1]); setAnnex(RL); setBake(h, r, RL, lv); roomDay(r, lv);
      gl.uniform1f(u('uComic'), worldLightOn() ? 1 : 0); gl.uniform1f(u('uStreet'), 1);
      // the ink first, every part pushed out along its normal and set behind itself, so the lit room covers all of it
      // but the line round its edges. Not through a portal: the cut wall's line would stand in the doorway.
      // (in the mirror too: M has the reflection in it and 'lit' is the reflected eye, so the faces turned away are the right ones)
      if (INTERIOR_LIGHT.ink && comicOn() && !clip) tris += drawInk(h, M, lit, h.parts, 1, null, r.top, warpOf(r), 0, slide);
    }
    setSun(r, !!lit);
    if (clip) { gl.uniform4f(u('uClip'), clip[0], clip[1], 0, clip[2]); gl.uniform1f(u('uClipOn'), 1); }
    const s = clip && r.still ? cpuMark('room:still', () => stillTexture(r.key, r.still)) : null;
    if (s) { gl.activeTexture(gl.TEXTURE0 + STILL_UNIT); gl.bindTexture(gl.TEXTURE_2D, s.tex); gl.activeTexture(gl.TEXTURE0);
      gl.uniformMatrix4fv(u('uStillVP'), false, r.still.vp); }
    gl.uniform1f(u('uStillOn'), s ? 1 : 0);
    const sc = r.screen && (r.screen.canvas || r.screen.tex) ? screenTexture(r.key, r.screen) : null;
    wellUniforms(gl, u('uWell'), u('uWellZ'));
    for (const p of h.parts) {
      if (p.glass) continue;
      usePart(p, !!s);
      const lit = !!p.screen;
      if (lit) { gl.activeTexture(gl.TEXTURE0 + SCREEN_UNIT); gl.bindTexture(gl.TEXTURE_2D, sc ? sc.tex : offScreen()); gl.activeTexture(gl.TEXTURE0); }
      gl.uniform1f(u('uScreenOn'), lit ? 1 : 0);
      gl.bindVertexArray(p.vao);
      if (mvp && p.ranges) tris += drawRuns(p, mvp);
      else { gl.drawArrays(gl.TRIANGLES, 0, p.n); tris += p.n / 3; }
    }
    gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uMatTexOn'), 0); gl.uniform1f(u('uRelK'), 0); gl.uniform4f(u('uDetP'), -1, 0, 0, 0);
    if (slide) setSlide(gl, u, null);
    if (warp) setWarp(gl, u, null);   // what's hung on it is where it's hung, but for the stand-ins (drawExtra)
    wellUniforms(gl, u('uWell'), u('uWellZ'), false);   // the lift stands in its own shaft
    // (the outline on what's hung on it goes on in an unlit room too: the In Between has no lamps, and the X-90 in your
    // hand carries its line there as everywhere)
    if (r.extra) { const inkEye = INTERIOR_LIGHT.ink && comicOn() && !clip ? (lit || roomEye(M)) : null; tris += drawExtra(r, h, false, inkEye ? { h, M, eye: inkEye, lit: !!lit } : null); }
    // what F works on, outlined (an `outline` extra, freelook-view.js owPromptOutline): never through a portal or a mirror
    if (r.extra && !clip && !mirR) tris += drawOutlines(r, h, M, lit || roomEye(M));
    if (r.decals) { wellUniforms(gl, u('uWell'), u('uWellZ')); tris += drawDecals(r); wellUniforms(gl, u('uWell'), u('uWellZ'), false); }
    if (r.craftLive && !clip) tris += drawCraft(r, M);   // on the glass its page was just laid on
    // glass hung on the room, see-through over everything in it, writing no depth
    if (Array.isArray(r.extra) && r.extra.some((x) => x?.glass && x.batch?.n)) {
      gl.uniform1f(u('uGlassOn'), 1); gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uDecalOn'), 0);
      gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      tris += drawExtra(r, h, true);
      gl.uniform1f(u('uGlassOn'), 0); gl.depthMask(true); gl.disable(gl.BLEND);
    }
    // its furniture's own glass (room-interiors.js furnitureGlass): bottles and what's in them, a cabinet's door, a case's
    // lid. See-through over the room, bent with its piece, writing no depth
    if (h.parts.some((p) => p.hung)) {
      if (warp) setWarp(gl, u, warp);
      gl.uniform1f(u('uGlassOn'), 1); gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uDecalOn'), 0);
      gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of h.parts) { if (!p.hung) continue; gl.uniform3fv(u('uTint'), p.tint); gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.n); tris += p.n / 3; }
      gl.uniform1f(u('uGlassOn'), 0); gl.depthMask(true); gl.disable(gl.BLEND);
      if (warp) setWarp(gl, u, null);
    }
    // the shutters or blinds over its own panes, as the Stage draws them; through a street door too, where the portal's
    // clip (still on here) takes only what's on the street's side of the doorway, so the far walls' panes keep theirs
    // with the lamps off too: the shader's unlit path paints them, from the eye given here (setRoomLight sets it when lit)
    const shutEye = INTERIOR_LIGHT.shutters && r.shutLive ? (lit || roomEye(M)) : null;
    if (shutEye) {
      if (!lit) gl.uniform3fv(u('uEye'), shutEye);
      scenesWanted(r.shutLive);
      setShutterUniforms(gl, P, r.shutLive);
      gl.uniform1i(u('uShutOnly'), 0); gl.uniform3fv(u('uFront'), r.shutLive.front || [0, 0, 1]); gl.uniform3fv(u('uRight'), r.shutLive.right || [-1, 0, 0]);
      gl.uniform1f(u('uShutOn'), 1); gl.uniform1f(u('uScreenOn'), 0); gl.uniform1f(u('uDecalOn'), 0);
      for (const p of h.parts) { if (!p.glass || p.hung) continue; gl.uniform3fv(u('uTint'), p.tint); gl.bindVertexArray(p.vao); gl.drawArrays(gl.TRIANGLES, 0, p.n); tris += p.n / 3; }
      gl.uniform1f(u('uShutOn'), 0);
    }
    gl.uniform1f(u('uClipOn'), 0); gl.uniform1f(u('uStillOn'), 0); gl.uniform4f(u('uSunTo'), 0, 0, 0, 0);
    return tris;
  }

  // The rooms behind each portal (a street door, or a room's own pane) into a target of their own, then the opening
  // filled from it. ⚠ ONE PORTAL AT A TIME, IN ITS OWN PATCH OF THE TARGET. Each portal cuts its rooms by its own plane,
  // so a room drawn for a pane in its side wall keeps its front wall, and in a shared target that wall stood over the
  // lobby seen through the door. Each one is drawn scissored to its quad's box on the screen and filled at once.
  function drawPortals(vp, ox, oy, light, portals, ready) {
    // ⚠ TOLD, NOT ASKED (sixty-fps.md, the portals). Each getParameter here is a synchronous round trip to the GPU
    // process, and the three of them were 10.8 ms of a paint on Marrow on foot with one street door in view, the
    // dearest thing in the frame. The caller passes the frame's target (context.js frameTarget): the viewport is the
    // whole of it, the scissor is off, and the clear colour is left at 0, which every pass that clears sets first.
    // Only a caller that passes no target is asked about, as before.
    const T0 = globalThis.__portalAsk ? null : light.target;   // `__portalAsk = true`: ask the GL, as before (an A/B)
    const view = T0 ? [0, 0, T0.w, T0.h] : cpuMark('portal:query', () => gl.getParameter(gl.VIEWPORT)), w = view[2], h = view[3];
    if (!(w > 0 && h > 0)) return 0;
    const prevFb = T0 ? T0.fb : cpuMark('portal:query', () => gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING));
    const scissor = T0 ? false : gl.isEnabled(gl.SCISSOR_TEST);
    const clear = T0 ? [0, 0, 0, 0] : cpuMark('portal:query', () => gl.getParameter(gl.COLOR_CLEAR_VALUE));
    const prevBox = scissor ? gl.getParameter(gl.SCISSOR_BOX) : null;
    // `globalThis.__portalCheck = {}` asks anyway and counts where what it was told differs from the GL (a bench's check)
    const PC = globalThis.__portalCheck;
    if (PC && T0) {
      const v = gl.getParameter(gl.VIEWPORT), fb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), sc = gl.isEnabled(gl.SCISSOR_TEST);
      PC.n = (PC.n || 0) + 1;
      if (v[0] !== 0 || v[1] !== 0 || v[2] !== T0.w || v[3] !== T0.h) PC.view = (PC.view || 0) + 1;
      if (fb !== (T0.fb || null)) { PC.fb = (PC.fb || 0) + 1; (PC.fbAt || (PC.fbAt = [])).push({ at: PC.n, gl: fb ? 'fbo' : 'default', told: T0.fb ? 'fbo' : 'default' }); }
      if (sc) PC.scissor = (PC.scissor || 0) + 1;
    }
    const T = cpuMark('portal:target', () => target(w, h)), P = portalProg(), B = portalBuf(Math.max(1, ...portals.map((p) => (p.quads ? p.quads.length : 1)))), eye = portals.eye || [0, 0, 0];
    let tris = 0;
    for (const p of portals) {
      const quads = p.quads || [p.quad];
      // a pane whose room isn't loaded (not built yet, or only its box this far off) isn't drawn: the model's own
      // window stands there, as it does from further off. ⚠ Frosting it painted pale slabs over every window at mid
      // range that cleared a floor at a time as the rooms loaded (O'Toole's, 920,904).
      const fog = !!p.room && (p.fog || !ready.some((e) => e.r.key === p.room));
      if (fog && !globalThis.__paneFog) continue;
      // ⚠ A STREET DOOR WHOSE ROOM ISN'T UP YET IS THE LOBBY'S DIM, NEVER ITS BOX. A room's box is a flat grey slab just
      // behind the doorway, so an open door was a coloured panel you could walk through (2026-12-16). A box painted with
      // the lobby's picture (`still`) does show a room, and stays.
      const wait = !p.room && !ready.some((e) => e.r.tile === p.tile && (!e.r.lod || e.r.still));
      const box = screenBox(vp, quads.flat(), ox, oy, w, h);
      if (!box) continue;
      if (!fog && !wait) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.fb); gl.viewport(0, 0, w, h);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(box[0], box[1], box[2], box[3]);
      gl.clearColor(PORTAL_CLEAR[0], PORTAL_CLEAR[1], PORTAL_CLEAR[2], 1);
      cpuMark('portal:clear', () => gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT));
      // ⚠ GAMMA IN THE TARGET: the room's shader writes display colour when uGlassLinOut is off, and the quad that reads
      // the target back converts it as the scene wants, so a linear frame and a plain one both get the room right
      begin(vp, light, 0);
      // the plane moves with the origin: n . (x - o) > w  is  n . x > w + n . o
      const clip = [p.clip[0], p.clip[1], p.clip[2] - (p.clip[0] * ox + p.clip[1] * oy)];
      cpuMark('portal:rooms', () => { for (const e of ready) if (e.r.tile === p.tile && (p.room ? e.r.key === p.room : !e.r.lod || e.r.still)) tris += drawRoom(e, ox, oy, clip); });
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, prevFb); gl.viewport(view[0], view[1], w, h);
      if (scissor) gl.scissor(prevBox[0], prevBox[1], prevBox[2], prevBox[3]); else gl.disable(gl.SCISSOR_TEST);
      }
      // the opening, on the scene's depth, a touch in front of whatever the model drew in it
      let n = 0;
      for (const Q of quads) for (const i of [0, 1, 2, 0, 2, 3]) { const q = Q[i]; B.data.set([q[0] - ox, q[1] - oy, q[2]], n * 3); n++; }
      gl.bindBuffer(gl.ARRAY_BUFFER, B.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, B.data, 0, n * 3);
      gl.useProgram(P.prog); applyLinOut(gl, P.prog);
      gl.uniformMatrix4fv(P.vp, false, vp); gl.uniform4f(P.view, view[0], view[1], w, h); gl.uniform1i(P.tex, STILL_UNIT);
      gl.uniform3f(P.eye, eye[0] - ox, eye[1] - oy, eye[2]); gl.uniform1f(P.pull, portals.eye ? (p.pull ?? PORTAL_PULL) : 0);
      const amb = light.amb || [0.5, 0.5, 0.5];
      if (fog) gl.uniform4f(P.fog, Math.min(1, amb[0] * 0.7 + 0.1), Math.min(1, amb[1] * 0.72 + 0.11), Math.min(1, amb[2] * 0.75 + 0.13), 1);
      else if (wait) gl.uniform4f(P.fog, 0.1 + amb[0] * 0.16, 0.085 + amb[1] * 0.15, 0.07 + amb[2] * 0.14, 1);
      else gl.uniform4f(P.fog, 0, 0, 0, 0);
      gl.activeTexture(gl.TEXTURE0 + STILL_UNIT); gl.bindTexture(gl.TEXTURE_2D, T.tex); gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(B.vao);
      cpuMark('portal:fill', () => gl.drawArrays(gl.TRIANGLES, 0, n));
      // ⚠ the target off its unit before the next portal draws into it, or the room shader samples what it writes
      gl.activeTexture(gl.TEXTURE0 + STILL_UNIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      tris += n / 3;
    }
    gl.clearColor(clear[0], clear[1], clear[2], clear[3]);
    return tris;
  }
  // a quad's box on the target in pixels [x, y, w, h], the whole target when a corner is behind the eye, null off it
  function screenBox(vp, quad, ox, oy, w, h) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of quad) {
      const x = q[0] - ox, y = q[1] - oy, z = q[2];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (!(cw > 1e-6)) return [0, 0, w, h];
      const sx = ((vp[0] * x + vp[4] * y + vp[8] * z + vp[12]) / cw * 0.5 + 0.5) * w;
      const sy = ((vp[1] * x + vp[5] * y + vp[9] * z + vp[13]) / cw * 0.5 + 0.5) * h;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const a = Math.max(0, Math.floor(x0) - 2), b = Math.max(0, Math.floor(y0) - 2), c = Math.min(w, Math.ceil(x1) + 2), d = Math.min(h, Math.ceil(y1) + 2);
    return c > a && d > b ? [a, b, c - a, d - b] : null;
  }
  function target(w, h) {
    if (tgt && tgt.w === w && tgt.h === h) return tgt;
    dropTarget();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    const fb = gl.createFramebuffer(), was = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was);
    return (tgt = { fb, tex, depth, w, h });
  }
  function dropTarget() {
    if (!tgt) return;
    gl.deleteFramebuffer(tgt.fb); gl.deleteTexture(tgt.tex); gl.deleteRenderbuffer(tgt.depth);
    tgt = null;
  }
  function portalProg() {
    if (pprog) return pinfo;
    pprog = layerProgram(gl, PVS, PFS, 'interior-portals');
    const loc = (n) => gl.getUniformLocation(pprog, n);
    return (pinfo = { prog: pprog, vp: loc('uVP'), view: loc('uView'), tex: loc('uTex'), eye: loc('uEye'), pull: loc('uPull'), fog: loc('uFog') });
  }
  function portalBuf(count) {
    const need = count * 6 * 3;
    if (pbuf && pbuf.data.length >= need) return pbuf;
    if (pbuf) { gl.deleteVertexArray(pbuf.vao); gl.deleteBuffer(pbuf.buf); }
    const vao = gl.createVertexArray(), buf = gl.createBuffer(), data = new Float32Array(Math.max(need, 6 * 3 * 4));
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return (pbuf = { vao, buf, data });
  }
  // a still's picture on the GPU, by room, made again when the picture changes
  function stillTexture(key, still) {
    const img = still.img;
    if (!img) return null;
    let s = stills.get(key);
    if (s) s.seen = frame;
    if (s && s.img === img) return s;
    const tex = s ? s.tex : gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + STILL_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); }
    catch (e) { console.warn('[interiors] a still would not upload:', key, e?.message); gl.activeTexture(gl.TEXTURE0); return null; }
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.activeTexture(gl.TEXTURE0);
    s = { tex, img, seen: frame };
    stills.set(key, s);
    return s;
  }
}
// the unit the still and the portal's target are bound on, clear of unit 0 that the other layers bind as they go
const STILL_UNIT = 7;
const VOL_UNIT = 8;      // a room's baked light (uVolC) and the next its way (uVolD), 3-D: no 2-D sampler here may share them
const PROBE_UNIT = 28;   // a lit room's probe (uProbe), a cube: no 2-D sampler may share it
const MIRROR_UNIT = 31;  // the mirror pass's picture (uMirror)
const CHROME_CUBE_UNIT = 17;   // a chrome figure's cube (gl/figure-hd.js CHROME_CUBE_UNIT, kept equal; not imported, to keep that module lazy)
const AO_UNIT = 29;      // GLASS's occlusion, read by a lit room (uAoTex)
const SCREEN_UNIT = 30;   // a set's picture (screenTexture): clear of every unit GLASS binds (0 to 27), under WebGL2's 32
const LIN_ON = 'scene';

export { EMISSIVE as INTERIOR_EMISSIVE };
