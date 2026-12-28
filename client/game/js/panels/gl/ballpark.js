// GLASS 2 · THE BALLPARK. Deadball's park drawn by WebGL2 (the Grandstand, gameday-grandstand.js), in
// the Charles B. Hughson Coliseum as the map has it: the deco bowl and its roof (ballpark-mesh.js
// buildBowl). Six lights (lamp banks the venue reports working or not) are the only lights: the four
// corner towers and the rows under the two decks, the towers' crossing to the decks as the roof
// shuts (setRoof, roofLights). Linear light
// and GGX into hdr.js's multisampled float target, so lamps bloom; the last pass here applies the
// filmic curve and encodes. Parts: the park mesh (ballpark-mesh.js, pure, gated); the field painted
// in the shader with the infield canvas (diamond/dirt.js; markDirt re-uploads only touched texels,
// smoothDirt, setMats); the crowd (gl/crowd.js, instanced, setCrowd); the scoreboard from a 240×84
// mask (diamond/board.js); skinned players (gl/ballplayer-mesh.js buildBody, diamond/rig.js, built a
// few a frame so a cast never stalls, posed by gl/skin.js from diamond/cast.js or 'setPose'; faces
// from the atlas as in the Actor Lab); the bowl's limestone EXTERIOR and the name plates
// (paintPlates); the Hughson Dome, its shells on their rails; and the city set
// (client/shared/city-set.js via gl/cityscape.js, sodium pools, gl/curtain.js), reached by the
// towers through a narrower beam.
// Frame order (docs/proposals/deadball-glass2.md): 1. tower shadow maps (gl/spotshadow.js);
// 2. main pass: sky, park, city, crowd, glass, then pools, Curtain and spectacle (gl/spectacle.js)
// through height fog (fog.js), plus gl/weather.js (wet field in rain) and gl/citylights.js;
// 3. depth resolved to a texture; 4. half-size SSAO (ssao.js); 5. bloom (hdr.js), then lens,
// curve and grade (gl/broadcast.js).
// Nothing here decides anything; it draws through a shot (diamond/camera.js).
// 'createBallparkRenderer' returns null with no WebGL2, float target or shader, and the view falls
// back to the 2-D Gameday. ⚠ NO FACE CULLING, as in arena.js: builders don't keep one winding.

import { buildPark, buildDress, cupInto, CUP_VERTS, createBatch, vtx, dragMat, lin, STRIDE, CROWD_STRIDE, MAT, BAY, BAND_RUNS, BAND_STONE, BAND_UV, MAIN_PLATE, PLATE_ATLAS, roofLights, roofTrack, shellShift } from './ballpark-mesh.js';
import { insideOutline, ftUp } from '../diamond/geo.js';
import { WIN, WIN_OPEN, RAYS, SUN, rayReach } from '../glass/coliseum-window.js';
import { breathe } from '../diamond/anim.js';
import { ROOF_MS } from '../world-feed.js';
import { CROWD_VS, CARD_VS, CARD_QUAD, flashesAt, createRoarLag, nearCut } from './crowd.js';
import { fanBakeAsync, fanBakeReady } from './fan-vat.js';
import { uploadFan, dropFan, fanVao, bindFan } from './fan-gl.js';
import { paintInfield, paintMark, smoothPoly, DIRT_RECT } from '../diamond/dirt.js';
import { boardLamps, BOARD_W, BOARD_H } from '../diamond/board.js';
import { shotMatrices, shotOf, inv4 } from '../diamond/camera.js';
import { createHDRLayer } from './hdr.js';
import { HEIGHT_FOG_GLSL, LIGHT_SHAFT_GLSL } from './fog.js';
import { createSpotShadows, SPOT_SHADOW_GLSL } from './spotshadow.js';
import { createDepthSSAO, ssaoConstants } from './ssao.js';
import { createBroadcastPass } from './broadcast.js';
import { makeVertexStream } from './stream.js';
import { declareProgram, prewarmPrograms, prewarmDone, buildProgram, warmThrowaway } from './core/program.js';
import { createPlayerSet, buildBody, POSES, mirrorPose, lookOf, faceFor, kitCell, SKIN_STRIDE, PLAYER_LODS, rigBuildOf, hex as hexLin, batOf, batProfile } from './ballplayer-mesh.js';
import { gen1Of, GEN1_ORDERS } from '../../../../shared/deadball-gen1.js';
import { solvePose, boneFrames, bindFrames, skinRows, BONES, FRAME_FLOATS, scalePose } from '../diamond/rig.js';
import { BALL_R } from '../diamond/flight.js';
import { flexGloveRows, GLOVE_REST } from '../diamond/glove-flex.js';
import { ballGlowOn } from '../../../../shared/settings.js';
import { SKIN_GLSL, createBonePalette } from './skin.js';
import { CEL, CEL_TUNE, CEL_GLSL } from './cel-figure.js';
import { COMIC } from './comic-light.js';
import { parkFigureInkOf, figureLightOf, HOUSE, comicOn, parkInkOf } from './house-style.js';
import { createFaceAtlasFeed } from './face-atlas.js';
import { INK_FS } from './ink.js';
import { bodyKey } from '../diamond/cast.js';
// the view loads this module lazily and takes the cast from it, so the 2-D path never fetches it
export { castOf } from '../diamond/cast.js';
import { paintKitAtlas, paintLogos, paintLeather, paintWood, paintMask, kitsFor } from '../diamond/kits.js';
import { crestPicsIn } from '../club-crest.js';
import { FACE_ATLAS } from '../actor-faces.js';
import { FACE_PAINT_GLSL } from './face-paint.js';
import { HAIRLINE_GLSL } from '../actor-head.js';
import { buildCityscape, FACADE_GLSL, STREET_GLSL, LIGHT_STRIDE } from './cityscape.js';
import { CURTAIN_FRAG } from './curtain.js';
import { applyLinOut } from './colour.js';
import { createBallparkFigures, PARK_FIGURES } from './ballpark-figures.js';
import { createCrowdHD, CROWD_HD, crowdHdLine, parkDress, parkLook, parkHeard } from './crowd-hd.js';
import { HUD_FACES, loadHudFaces } from '../diamond/hud.js';
import { createSpectacle } from './spectacle.js';
import { lightsAt } from '../diamond/spectacle.js';
import { NIGHT, skyLook } from '../diamond/sky.js';
import { createWeather } from './weather.js';
import { createCloudVolume } from './cloudvol.js';
import { stepWeatherCells } from '../../../../shared/wx-cells.js';
import { mapAxes, SET_TILE } from '../../../../shared/city-set.js';
import { createCityLights, PLUME } from './citylights.js';
import { createStreetLife } from './streetlife.js';
import { createParkBirds } from './parkbirds.js';
import { venueSet, streetLife, streetShot } from '../diamond/streets.js';
import { PARK_TIERS, dealFans } from '../diamond/quality.js';
import { boothLayout, buildBooth, paintBoothTexture } from './booth-mesh.js';
import { timeMethods } from './core/timer.js';
import { ACES_GLSL, OETF_GLSL } from './core/glsl/tone.js';
import { watchLoss } from './core/lost.js';
import { anisoTop } from './core/texture-array.js';

const FACE = '"Arial Narrow", "Roboto Condensed", Arial, sans-serif';

// ── shaders ─────────────────────────────────────────────────────────────────
const LIT_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aCol;
layout(location = 4) in float aMat;
uniform mat4 uVP;
// where a batch is drawn from where it was built: a shell of the roof on its rails, nothing else
uniform vec3 uShift;
// vBind: where the vertex was built, for the comic look's hatching to ride on (CEL_GLSL celInk)
out vec3 vPos; out vec3 vNrm; out vec2 vUv; out vec3 vCol; flat out int vMat; out vec3 vBind;
void main() { vPos = aPos + uShift; vNrm = aNrm; vUv = aUv; vCol = aCol; vMat = int(aMat + 0.5); vBind = aPos; gl_Position = uVP * vec4(vPos, 1.0); }`;
// The players: the same, skinned by their bones (gl/skin.js). A folded bone's vertices have no
// normal, and draw nothing.
const SKIN_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aCol;
layout(location = 4) in float aMat;
${SKIN_GLSL}
uniform mat4 uVP;
// vBind: the man in his bind pose, so the comic look's hatching rides his body as he moves
out vec3 vPos; out vec3 vNrm; out vec2 vUv; out vec3 vCol; flat out int vMat; out vec3 vBind;
void main() {
  vec3 p = skinPos(aPos), n = skinDir(aNrm);
  vBind = aPos;
  vPos = p; vNrm = dot(n, n) > 1e-12 ? normalize(n) : vec3(0.0, 1.0, 0.0); vUv = aUv; vCol = aCol; vMat = int(aMat + 0.5);
  gl_Position = uVP * vec4(p, 1.0);
}`;
// The players into the towers' shadow maps, skinned the same way.
const SKIN_DEPTH_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
${SKIN_GLSL}
uniform mat4 uVP;
void main() { gl_Position = uVP * vec4(skinPos(aPos), 1.0); }`;
// The players' ink (gl/ink.js, the rink's line, at gl/cel-figure.js's numbers): each man skinned as
// SKIN_VS skins him, pushed out along his skinned normal by uInk.x ft, held between uInk.y and
// uInk.z px, and set uInk.w behind himself, so his lit body covers the inside and the line shows
// round his edge. It's ink.js's INK_VS with the skinning in front. A folded bone's vertex has no
// normal and gets no ink.
const SKIN_INK_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNrm;
layout(location = 4) in float aMat;
${SKIN_GLSL}
uniform mat4 uVP;
uniform vec2 uRes;
uniform vec4 uInk;
// the comic look's weighted line: on the side away from uKey (the way to the sun, or straight up
// under the floods) the line is up to uWeigh times as wide; 1 leaves it as it was
uniform vec3 uKey; uniform float uWeigh;
// how far behind him the line sits, as gl/ink.js uBack: [-P[14], feet], or y 0 for uInk.w in
// clip depth. In clip depth it grew with the square of the range, a foot behind at a broadcast
// camera, so an arm's line sat behind the chest it crossed and stopped at its edge, and the arm
// read as gone behind his back. uBack.y is the body's; a head's sits uHeadBack feet back.
uniform vec2 uBack; uniform float uHeadBack;
float backOf(float w, float ft) { return uBack.y > 0.0 ? uBack.x * ft / (w + ft) : uInk.w * w; }
void main() {
  vec3 p = skinPos(aPos), sn = skinDir(aNrm);
  float nl = dot(sn, sn);
  vec4 c = uVP * vec4(p, 1.0);
  // a sculpted face's nose and brow, and a helmet's dome, stand out further than the body's forms,
  // so their line sits further back, or the shell comes through beside the nose and in steps
  // across the crown
  bool head = abs(aMat - ${MAT.HEAD}.0) < 0.5 || abs(aMat - ${MAT.GLOSS}.0) < 0.5 || abs(aMat - ${MAT.MATTE}.0) < 0.5;
  float ft = head ? uHeadBack : uBack.y;
  // a vertex with no normal, or behind the eye, stays where it is unpushed: thrown off screen
  // alone, it dragged its triangle across the picture with it
  if (nl < 0.01 || c.w <= 0.0) { c.z += uBack.y > 0.0 ? backOf(max(c.w, 0.0), ft) : uInk.w * max(c.w, 0.0); gl_Position = c; return; }
  vec3 n = sn * inversesqrt(nl);
  vec4 cn = uVP * vec4(p + n * uInk.x, 1.0);
  vec2 d = (cn.xy / max(cn.w, 1e-3) - c.xy / c.w) * uRes * 0.5;
  float L = length(d);
  vec2 dir = L > 1e-4 ? d / L : vec2(0.0);
  float wk = mix(uWeigh, 1.0, smoothstep(-0.5, 0.7, dot(n, uKey)));
  c.xy += dir * clamp(L, uInk.y, uInk.z) * wk / (uRes * 0.5) * c.w;
  c.z += uBack.y > 0.0 ? backOf(c.w, ft) : uInk.w * c.w * (head ? 9.0 : 1.0);
  gl_Position = c;
}`;
const DEPTH_FS = `#version 300 es
precision mediump float;
void main() { }`;
// The park's own structure into the towers' maps (quality.stands): a shell of the roof drawn where it
// has rolled to, as the lit pass draws it.
const STATIC_DEPTH_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
uniform vec3 uShift;
void main() { gl_Position = uVP * vec4(aPos + uShift, 1.0); }`;

// how many rooms can be cut out of the park at once (inCut)
export const CUTS = 2;
// What every lit pass shares: the six towers, the sky's ambient, and the night air.
const LIGHTS_GLSL = `

// THE BOX'S CUT (setRoom): the park and its fans are left out of the room's own volume, or the
// stand it was built into shows through its floor and walls (a riser, a seated fan up to his chest).
// uCutA is the middle of the room's front wall on its floor and the sine of its yaw, uCutB its [w/2, d, h] and the cosine,
// with a width under none (-9) when there's no room; the room itself is drawn
// with it off. Two of them, since a room walked in GLASS with the park past its opening (api.cut,
// panels/room-rink.js) can have the next one standing in the bowl beside it; no more than two, for
// the lit shader's uniform limit.
uniform vec4 uCutA[${CUTS}]; uniform vec4 uCutB[${CUTS}];
bool inCut(vec3 p) {
  for (int i = 0; i < ${CUTS}; i++) {
    vec4 A = uCutA[i], B = uCutB[i];
    vec3 q = p - A.xyz; float v = -q.x * A.w - q.z * B.w;
    if (abs(q.z * A.w - q.x * B.w) < B.x + 0.3 && v > 0.05 && v < B.y + 0.3 && q.y > -2.0 && q.y < B.z + 0.3) return true;
  }
  return false;
}
const float PI = 3.14159265;
uniform vec3 uLPos[6]; uniform vec3 uLCol[6]; uniform vec3 uLDir[6];
uniform vec3 uEye; uniform vec3 uSkyUp; uniform vec3 uSkyDn; uniform float uWet;
uniform vec3 uFogCol; uniform float uFogDens; uniform float uFogH; uniform float uShaft; uniform float uShaftReach;
// a flood's cone: full inside 32° of its axis, falling to a spill at 63°
float spotOf(int i, vec3 L, float spill) { return mix(spill, 1.0, smoothstep(0.45, 0.85, dot(-L, uLDir[i]))); }
// The floods as floods (uFlood 1; 0 is the park as first tuned, every light as strong to 700 ft):
// each falls off with the square of the distance from where its axis meets the ground (uLGeo.x, so
// the field under it is as bright as it was), at most FLOOD_HOT times that near the lamps; a
// tower's bank of lamps has a size (uLGeo.y, its radius) its highlights take; a deck's row is a
// line of lamps (along uLAx, half uLGeo.z long) lit from its nearest point; and the grass throws
// the towers' light back up (uBounce), onto what stands on it, gone by about 45 ft up. The three
// numbers a lamp share one vec3 because the lit shader sits near a phone's uniform limit.
uniform vec3 uLGeo[6]; uniform vec3 uLAx[6];
uniform float uFlood; uniform vec3 uBounce;
const float FLOOD_HOT = 1.3;
float floodAtt(int i, float d) {
  return uFlood > 0.5 ? min(FLOOD_HOT, uLGeo[i].x * uLGeo[i].x / (d * d)) * exp(-max(d - 900.0, 0.0) / 300.0) : exp(-max(d - 700.0, 0.0) / 240.0);
}
vec3 lampVec(int i, vec3 P) {
  if (uFlood > 0.5 && uLGeo[i].z > 0.0) { float s = clamp(dot(P - uLPos[i], uLAx[i]), -uLGeo[i].z, uLGeo[i].z); return uLPos[i] + uLAx[i] * s - P; }
  return uLPos[i] - P;
}
// the light from below at P: the ground's own ambient and what the field throws back up
vec3 belowAt(vec3 P) { return uSkyDn + uBounce * exp(-max(P.y, 0.0) / 45.0); }
${HEIGHT_FOG_GLSL}
${LIGHT_SHAFT_GLSL}
// The air between the eye and P: the haze, thicker near the ground, and each tower's light
// scattered toward the eye. fog.js works with height on z, so the points go in as xzy.
vec3 airOf(vec3 c, vec3 P) {
  float f = heightFog(uEye.y, P.y, length(P - uEye), uFogDens, uFogH);
  vec3 sc = vec3(0.0);
  for (int i = 0; i < 6; i++) sc += uLCol[i] * lightShaft(uEye.xzy, P.xzy, uLPos[i].xzy, uShaftReach, uFogDens, uFogH);
  return mix(c, uFogCol, f) + sc * uShaft;
}
// How much of a light added over the frame the air between hides.
float hazeOf(vec3 P) { return heightFog(uEye.y, P.y, length(P - uEye), uFogDens, uFogH); }
`;

// A player's head, as the Actor Lab shades the street figure's (actor-head.js, actor-faces.js): in
// sRGB like the lab, then into linear for the park's light. vUv is the face's front projection, so
// it's the point's x and y on the head in metres; vCol is (its bind z, the rest normal's z or an
// ear's hollow, the player's slot into uHead*). A slot's four vec4s are (skin, layout), (hair,
// style), (iris, eye black) and (lip, seed).
const HEAD_GLSL = `
float h13(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
${FACE_PAINT_GLSL}
${HAIRLINE_GLSL}
vec3 hairAtP(vec3 r, float psi, vec3 hairC, int style, float seed) {
  float strand = style == 4 ? vn3(vec3(r.x * 320.0, r.y * 60.0 - r.z * 20.0, seed))
    : vn3(vec3(psi * 40.0, r.y * 14.0, seed)) * 0.6 + vn3(vec3(psi * 110.0, r.y * 30.0, seed + 7.0)) * 0.4;
  if (style == 3 && r.y < 1.62) strand = vn3(vec3(atan(r.x, -r.z) * 60.0, r.y * 6.0, seed));
  return hairC * (0.68 + 0.6 * strand);
}
// How shut his eyes are at world time t: one blink in each window of 2.8 to 5.2 s (his own, off his
// seed), starting somewhere in its first half, down and up again over 0.14 s.
float blinkAt(float t, float seed) {
  float period = 2.8 + 2.4 * fract(seed * 7.13 + 0.31);
  float ph = t / period + fract(seed * 3.7);
  float k = floor(ph);
  float u = (fract(ph) - 0.5 * fract(sin(k * 12.9898 + seed * 78.233) * 43758.5453)) * period;
  return u > 0.0 && u < 0.14 ? sin(u / 0.14 * PI) : 0.0;
}
// One fold, as the sculpted figure draws a form (gl/figure-hd.js form): an inked line that swells and tapers to
// nothing, with a flat cool shadow on one side. In feet, in the rig's bind pose.
void kitFold(vec2 p, vec2 a, vec2 b, float bow, float w, float sh, float k, inout vec3 alb) {
  vec2 ab = b - a; float L = length(ab); vec2 u = ab / L, n = vec2(-u.y, u.x);
  float t = dot(p - a, u) / L, tc = clamp(t, 0.0, 1.0);
  float off = dot(p - a, n) - bow * 4.0 * tc * (1.0 - tc), tp = pow(sin(3.14159 * tc), 0.75), aa = max(fwidth(off), 1e-4), on = step(0.0, t) * step(t, 1.0);
  float inS = on * step(off, 0.0) * (1.0 - smoothstep(sh * tp - aa, sh * tp + aa, -off));
  alb *= mix(vec3(1.0), vec3(0.7, 0.71, 0.78), k * inS);
  alb = mix(alb, alb * 0.28, k * on * (1.0 - smoothstep(w * tp, w * tp + aa, abs(off))));
}
// Where a uniform gathers and pulls. Gone once a fold is under a pixel or so: from the stands it's only noise.
void kitForms(vec3 b, inout vec3 alb) {
  if (fwidth(b.y) > 0.03) return;
  float ax = abs(b.x), lg = ax - 0.37, up = b.y;
  vec2 q = vec2(ax, up), p = vec2(lg, up);
  if (up > 3.62 && ax < 0.64) {
    if (b.z >= 0.0) {
      // pulled from the armpits, and bloused over the belt
      kitFold(q, vec2(0.56, 4.5), vec2(0.2, 4.16), 0.03, 0.006, 0.05, 1.0, alb);
      kitFold(q, vec2(0.58, 4.26), vec2(0.3, 3.98), 0.02, 0.005, 0.04, 0.9, alb);
      kitFold(q, vec2(0.54, 3.84), vec2(0.16, 3.74), 0.025, 0.005, 0.05, 1.0, alb);
      kitFold(q, vec2(0.14, 3.86), vec2(0.03, 3.74), 0.01, 0.004, 0.03, 0.8, alb);
    } else {
      kitFold(q, vec2(0.12, 4.62), vec2(0.5, 4.36), -0.03, 0.006, 0.05, 1.0, alb);
      kitFold(q, vec2(0.5, 3.84), vec2(0.1, 3.75), 0.025, 0.005, 0.05, 1.0, alb);
    }
  } else if (ax > 0.64 && up > 3.3) {
    // the arm: the sleeve's breaks at the shoulder, and the undershirt's at the elbow
    vec2 s = vec2(b.z, up);
    kitFold(s, vec2(-0.14, 4.44), vec2(0.14, 4.36), 0.02, 0.005, 0.04, 0.9, alb);
    kitFold(s, vec2(-0.2, 4.08), vec2(0.04, 3.96), 0.02, 0.005, 0.04, 1.0, alb);
    kitFold(s, vec2(-0.16, 3.94), vec2(0.06, 3.86), 0.015, 0.0045, 0.035, 0.9, alb);
  } else if (up < 3.3 && up > 0.5) {
    // the trousers: the crotch's pull, the knee's breaks, and the blouse over the socks
    if (b.z >= 0.0) {
      kitFold(p, vec2(-0.3, 3.08), vec2(-0.02, 2.72), 0.04, 0.006, 0.05, 1.0, alb);
      kitFold(p, vec2(0.16, 3.12), vec2(0.02, 2.82), -0.02, 0.005, 0.04, 0.8, alb);
      kitFold(p, vec2(-0.16, 1.96), vec2(0.16, 1.9), -0.02, 0.006, 0.05, 1.0, alb);
      kitFold(p, vec2(-0.14, 1.74), vec2(0.16, 1.66), 0.025, 0.006, 0.05, 1.0, alb);
    } else {
      kitFold(p, vec2(-0.15, 1.86), vec2(0.15, 1.8), 0.02, 0.006, 0.05, 1.0, alb);
      kitFold(q, vec2(0.04, 3.06), vec2(0.42, 2.96), -0.04, 0.006, 0.06, 1.0, alb);
    }
    kitFold(p, vec2(-0.17, 1.38), vec2(0.17, 1.32), -0.015, 0.006, 0.05, 1.0, alb);
    kitFold(p, vec2(-0.15, 1.24), vec2(0.15, 1.2), 0.015, 0.005, 0.04, 0.9, alb);
  }
}
void headShade(inout vec3 alb, inout float rough, inout float f0s, inout float wrap, inout float ao) {
  int pi = clamp(int(vCol.b + 0.5) + uHeadSlot, 0, 27);
  vec4 A = uHeadA[pi], Bh = uHeadB[pi], C = uHeadC[pi], D = uHeadD[pi];
  vec3 skin = A.rgb; float facial = A.a; vec3 hairC = Bh.rgb; int style = int(Bh.a + 0.5);
  vec3 iris = C.rgb; float eyeBlack = C.a; vec3 lip = D.rgb; float seed = D.a;
  vec3 r = vec3(mix(-0.1, 0.1, vUv.x), mix(1.515, 1.765, vUv.y), vCol.r);
  float psi = atan(abs(r.x), r.z + 0.006);
  vec3 col = skin; float wet = 0.0;
  rough = 0.5; f0s = 0.028; wrap = 0.45; ao = 1.0;
  if (vMat == ${MAT.HAIR}) {
    float hl = hairlineSculpt(r);
    col = hairAtP(r, psi, hairC, style, seed);
    if (style == 1) col *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.0012, abs(r.x - 0.024))) * smoothstep(1.7, 1.72, r.y) * smoothstep(-0.03, 0.02, r.z);
    ao = mix(0.85, 1.0, smoothstep(hl + 0.004, hl + 0.016, r.y));
    if (style == 4) { float cut = smoothstep(0.04, 0.05, abs(r.x)) * (1.0 - smoothstep(1.708, 1.722, r.y)); col = mix(col, mix(skin, hairC * 0.5, 0.5 + 0.3 * vn3(r * 900.0)), cut); }
    rough = 0.42; f0s = 0.035; wrap = 0.2;
  } else if (vMat == ${MAT.HEAD}) {
    float wt = smoothstep(0.1, 0.4, vCol.g);
    // the sculpted figure's face (gl/face-paint.js), and a blink: the lids down for about a seventh of a second,
    // every few seconds on his own beat
    // its numbers are the sculpted figure's, for linear colour, and this shader's head is in sRGB until the end
    col = pow(max(paintManFace(r, pow(skin, vec3(2.2)), pow(hairC, vec3(2.2)), pow(iris, vec3(2.2)), facial, blinkAt(uBlinkT, seed)), vec3(0.0)), vec3(1.0 / 2.2));
    // eye black: a greasy stripe along the top of the cheekbone, thin and well under the eye, or it reads as a second one
    float ax = abs(r.x);
    float ey = (r.y - 1.6165 - 0.1 * (ax - 0.036)) / 0.0036, ex = (ax - 0.036) / 0.019;
    float eb = (1.0 - smoothstep(0.55, 1.0, ey * ey + ex * ex * ex * ex)) * (0.85 + 0.15 * vn3(r * 2400.0)) * eyeBlack * wt;
    col = mix(col, vec3(0.045, 0.04, 0.038), eb);
    // the scalp under the hair, with a soft broken edge for a hairline
    float hl = hairlineSculpt(r);
    float jit = 0.0026 * (vn3(vec3(psi * 70.0, r.y * 400.0, seed)) - 0.5);
    float sc = smoothstep(hl - 0.0025, hl + 0.0025, r.y + jit);
    col = mix(col, hairAtP(r, psi, hairC, style, seed) * 0.95, sc);
    ao = mix(1.0, 0.88, sc);
    col *= 1.0 - 0.18 * smoothstep(1.534, 1.522, r.y);
    rough = mix(mix(0.52, 0.16, clamp(wet, 0.0, 1.0)), 0.3, eb); f0s = mix(0.028, 0.04, clamp(wet + eb, 0.0, 1.0));
  } else if (vMat == ${MAT.EAR}) {
    col = skin * vec3(1.03, 0.94, 0.92) * (1.0 - 0.3 * vCol.g); ao = 1.0 - 0.3 * vCol.g;
  } else {
    float under = smoothstep(1.49, 1.535, r.y) * smoothstep(-0.02, 0.025, r.z);
    col = skin * (1.0 - 0.3 * under); ao = 1.0 - 0.25 * under;
  }
  alb = pow(max(col, vec3(0.0)), vec3(2.2));
}
`;

// The bowl's wall between the fins (ballpark-mesh.js buildBowl), as the map's Coliseum has it:
// limestone in coursed ashlar, and in every bay between the fins a tall window onto the concourse in
// a bronze frame with its tracery (glass/coliseum-window.js), a bronze spandrel over it and a gilt
// chevron in the spandrel, the concourse lit behind every night with people against the light, and
// the floods at the wall's foot washing up the stone. Under the name band on Sorrel Way and the
// boulevard (BAND_UV) the window stops short of it, with no spandrel. vUv is (feet along from the
// first fin, feet up); vCol.r is a seed a side, 0 outside on Sorrel Way and 0.25 outside on the
// boulevard. The numbers are the map's at the broadcast's size. On the outfield faces the glass is a
// hole in this wall and the tracery is geometry (ballpark-mesh.js tracery), so this paints only the
// stone, the frame's rim round the hole and the spandrel there.
const g3 = (hex) => `vec3(${lin(hex).map((v) => v.toFixed(5)).join(', ')})`;
// A window painted, from its spec (glass/coliseum-window.js), as a GLSL function of the point in its
// bay (q, feet from the bay's middle along and from the foot up): how much of it is the frame, the
// glass, the bronze across the glass and the gilt sun. A tile along the face is KH feet and a tile
// up 226, so the sun is round. The bronze is the mullions and the transoms, a panel over each light
// outside the middle one from its step up, and the step the sun rises off.
function windowGlsl(name, W) {
  const KH = BAY / 0.245, f = (x) => x.toFixed(3), F = (t) => f(t * KH), Z = (z) => f(ftUp(z));
  const zPerT = KH / ftUp(1), R0 = SUN.hub * 1.3 * KH, bar = F(W.bar), barV = Z(W.bar), m0 = F(W.mulls[0]), s0 = Z(W.steps[0]);
  const L = [];
  L.push(`void ${name}(vec2 q, float banded, vec2 fw, out float frame, out float glass, out float bars, out float sun) {`);
  L.push(`  float bu = q.x, v = q.y, ab = abs(bu), bx = fw.x * 1.5, by = fw.y * 1.5, head = 1.0 - banded;`);
  L.push(`  frame = rectAA(q, vec2(-${F(W.frame)}, ${Z(W.frameZ[0])}), vec2(${F(W.frame)}, mix(${Z(W.frameZ[1])}, ${Z(W.bandFrame)}, banded)), fw);`);
  L.push(`  glass = rectAA(q, vec2(-${F(W.hw)}, ${Z(W.z0)}), vec2(${F(W.hw)}, mix(${Z(W.z1)}, ${Z(W.band)}, banded)), fw);`);
  L.push('  bars = 0.0;');
  for (const m of W.mulls) L.push(`  bars = max(bars, 1.0 - smoothstep(${bar}, ${bar} + bx, abs(ab - ${F(m)})));`);
  for (const t of W.transoms) L.push(`  bars = max(bars, 1.0 - smoothstep(${barV}, ${barV} + by, abs(v - ${Z(t)})));`);
  W.steps.forEach((s, i) => L.push(`  bars = max(bars, head * smoothstep(${F(W.mulls[i] - W.bar)} - bx, ${F(W.mulls[i] - W.bar)} + bx, ab) * smoothstep(${Z(s - W.bar)} - by, ${Z(s - W.bar)} + by, v));`));
  L.push(`  bars = max(bars, head * (1.0 - smoothstep(${barV}, ${barV} + by, abs(v - ${s0}))) * (1.0 - smoothstep(${m0} - bx, ${m0} + bx, ab)));`);
  L.push(`  vec2 sq = vec2(bu, v - ${Z(W.steps[0] + W.bar)});`);
  L.push(`  sun = 1.0 - smoothstep(${F(SUN.hub)} - bx, ${F(SUN.hub)} + bx, length(sq));`);
  // each ray a triangle from just off the hub to its reach, its half-width tapering to nothing
  for (const deg of RAYS) {
    const a = deg * Math.PI / 180, R = rayReach(deg, zPerT, W) * KH;
    L.push(`  { vec2 d = vec2(${f(Math.cos(a))}, ${f(Math.sin(a))}); float al = dot(sq, d), w = ${f(SUN.foot * KH)} * clamp(1.0 - (al - ${f(R0)}) / ${f(R - R0)}, 0.0, 1.0);`);
    L.push(`    sun = max(sun, step(${f(R0)}, al) * step(al, ${f(R)}) * (1.0 - smoothstep(w, w + bx, abs(dot(sq, vec2(-d.y, d.x)))))); }`);
  }
  L.push(`  sun *= head * step(0.0, sq.y) * step(ab, ${m0});`);
  L.push('}');
  return L.join('\n');
}
const EXTERIOR_GLSL = `
float wallHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rectAA(vec2 p, vec2 lo, vec2 hi, vec2 fw) { vec2 a = smoothstep(lo - fw, lo + fw, p) * (1.0 - smoothstep(hi - fw, hi + fw, p)); return a.x * a.y; }
${windowGlsl('winWall', WIN)}
${windowGlsl('winOpen', WIN_OPEN)}
const vec3 STONE = ${g3('#a48a66')}, BRONZE = ${g3('#604428')}, GILT_C = ${g3('#deb260')}, GLASS_C = ${g3('#1c262e')};
const vec3 FLOOD = vec3(1.0, 0.8, 0.58);
void exterior(out vec3 alb, out float rough, out float f0s, out vec3 emis, out float metal) {
  float u = vUv.x, v = vUv.y;
  vec2 fw = fwidth(vUv) + 1e-3;
  vec4 n1 = texture(uGrass, vUv / 9.0);
  const float BAY = ${BAY.toFixed(4)};
  float bu = (fract(u / BAY) - 0.5) * BAY, bayI = floor(u / BAY);
  vec2 q = vec2(bu, v);
  // the ashlar: courses of 2.6 ft, the joints staggered a course, fading out with distance
  float cv = v / 2.6, ju = u / 5.4 + 0.5 * mod(floor(cv), 2.0);
  float jw = max(fwidth(cv), fwidth(ju)), fade = 1.0 - smoothstep(0.08, 0.3, jw);
  float joint = max(1.0 - smoothstep(0.02, 0.02 + jw * 1.5, abs(fract(cv + 0.5) - 0.5)), 1.0 - smoothstep(0.01, 0.01 + jw * 1.5, abs(fract(ju + 0.5) - 0.5))) * fade;
  alb = STONE * (0.88 + 0.2 * n1.g) * (1.0 - 0.16 * joint);
  rough = 0.82; f0s = 0.03; metal = 0.0; emis = vec3(0.0);
  // the window, its frame and the spandrel over it; under the band, stopped short with no spandrel
  float bc = (bayI + 0.5) * BAY;
  vec2 br = vCol.r < 0.06 ? vec2(${BAND_UV.s.map((v) => v.toFixed(2)).join(', ')}) : abs(vCol.r - 0.25) < 0.06 ? vec2(${BAND_UV.n.map((v) => v.toFixed(2)).join(', ')}) : vec2(1e9, -1e9);
  float banded = step(br.x, bc) * step(bc, br.y);
  // the window (glass/coliseum-window.js): the outfield faces' bigger one where the wall's colour
  // says it's an open face (green), with no spandrel; where its glass is cut through, the paint
  // inside the frame is never drawn, and what's left is the frame's rim and a gate's shut bays
  float open = step(0.5, vCol.g), frame, glass, bars, sun;
  if (open > 0.5) winOpen(q, banded, fw, frame, glass, bars, sun);
  else winWall(q, banded, fw, frame, glass, bars, sun);
  float span = rectAA(q, vec2(-15.4, 66.9), vec2(15.4, 74.1), fw) * (1.0 - banded) * (1.0 - open);
  float bronze = max(frame, span);
  alb = mix(alb, BRONZE * (0.9 + 0.2 * n1.r), bronze); metal = bronze; rough = mix(rough, 0.34, bronze);
  float pane = glass * (1.0 - bars) * (1.0 - sun);
  alb = mix(alb, GILT_C, sun * glass); rough = mix(rough, 0.26, sun * glass);
  alb = mix(alb, GLASS_C, pane); metal *= 1.0 - pane; rough = mix(rough, 0.07, pane); f0s = mix(f0s, 0.06, pane);
  // the concourse behind it, lit every night but for a bay here and there, its people against the light
  float lit = step(0.16, wallHash(vec2(bayI, vCol.r * 17.0 + 3.0)));
  float crowd = step(v, 29.0) * smoothstep(0.35, 0.7, wallHash(vec2(floor(u / 1.8), 7.0)));
  emis += vec3(1.0, 0.80, 0.56) * pane * lit * (0.06 + 0.08 * smoothstep(22.6, 64.4, v)) * (1.0 - 0.8 * crowd);
  // the gilt chevron: an inverted V from the spandrel's lower corners up to its middle
  float ax = abs(bu), yl = 67.8 + (1.0 - ax / 7.1) * 4.3;
  float chev = step(ax, 7.1) * smoothstep(yl - fw.y, yl + fw.y, v) * (1.0 - smoothstep(yl + 1.36 - fw.y, yl + 1.36 + fw.y, v));
  alb = mix(alb, GILT_C, chev * span); rough = mix(rough, 0.26, chev * span);
  // the floods at the wall's foot, warm up the stone
  emis += alb * FLOOD * exp(-(v - 9.0) / 46.0) * 0.5 * (1.0 - pane);
}
`;

const LIT_FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNrm; in vec2 vUv; in vec3 vCol; flat in int vMat; in vec3 vBind;
uniform sampler2D uTex; uniform sampler2D uDirt; uniform sampler2D uGrass; uniform sampler2D uBoard;
uniform int uTextured; uniform float uAlphaTest; uniform float uAlpha; uniform float uEmis; uniform float uGlass; uniform float uScreen;
// a home run's light show on the lamps' own glow: added to 1 on each channel, so its white goes out (-out)
// and its colour comes up; 0, unchanged, on everything but the lamps (setLightShow)
uniform vec3 uShowLamp;
uniform vec3 uFence; uniform vec2 uBoardRes; uniform vec3 uBoardOn;
uniform float uCityLit; uniform float uPoolK;
// the roof: how shut it is (0 open, 1 shut), which keeps the rain off the field, and how much of the
// floods' light comes out through its glazing and the clerestory
uniform float uRoof; uniform float uDome;
uniform int uLSh[6]; uniform int uSpotN;
uniform sampler2D uFaceAtlas;
// a skinned player's slot: his face's place in the head arrays, and his jersey's cell in the kit
// atlas (gl/ballplayer-mesh.js KIT_REL); 0 and no cell for everything else
uniform int uHeadSlot; uniform vec4 uKitCell;
// the world's time, for the players' blinks; whether the kits' lettering stands off the cloth
uniform float uBlinkT; uniform float uTwill;
// how dirty this man's uniform is: low down, and up his front (gl/ballpark.js wear)
uniform vec2 uWear;
// the low sun: the way to it, its light (0 once it's down) and its shadow map's index (-1 none)
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform int uSunSh;
// the players' cel look (gl/cel-figure.js): CEL_TUNE.on on their draws, 0 on everything else; with
// the comic look (gl/house-style.js), its ink colour and the hatching's spacing in feet
uniform float uCel; uniform vec3 uCelInk; uniform float uCelGap;
// With no tower casting (the phone tier), a soft dark patch on the ground under each man and the
// ball instead: (x, z, radius, how dark) each, uBlobN of them.
uniform vec4 uBlob[16]; uniform int uBlobN;
float blobAt(vec3 P) {
  float k = 1.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uBlobN) break;
    k *= 1.0 - uBlob[i].w * (1.0 - smoothstep(0.0, uBlob[i].z, length(P.xz - uBlob[i].xy)));
  }
  return k;
}
uniform vec4 uHeadA[28];
uniform vec4 uHeadB[28];
uniform vec4 uHeadC[28];
uniform vec4 uHeadD[28];
out vec4 o;
${LIGHTS_GLSL}
${SPOT_SHADOW_GLSL}
${HEAD_GLSL}
${FACADE_GLSL}
${STREET_GLSL}
${EXTERIOR_GLSL}
${CEL_GLSL}
float ggxD(float NoH, float a) { float a2 = a * a; float d = NoH * NoH * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float visSG(float NoV, float NoL, float a) { float a2 = a * a; float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2); float gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2); return 0.5 / max(gv + gl, 1e-4); }
// The cel look's share of one light (uCel, in main): the brightest light so far into key,
// unshadowed; its diffuse in CEL.bands steps, shadowed (sh, already hard-stepped), into lit; and
// its highlight into hi, flat at half the GGX lobe's peak out to where the lobe falls below half,
// a hard-edged spot of the same size and about the same energy. Ls and aS are the lamp bank's
// highlight direction and widened roughness. Only behind the uniform branch.
float celLum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void celAdd(vec3 N, vec3 V, vec3 L, vec3 Ls, float a, float aS, float NoV, vec3 f0, vec3 rad, float sh, inout vec3 key, inout float keyD, inout vec3 lit, inout vec3 hi) {
  if (celLum(rad) > celLum(key)) { key = rad; keyD = dot(N, L); }
  // the comic look adds each light smoothly, a little wrapped, and steps once on the sum (in main):
  // stepped light by light, six banks round the park cut a face into a patchwork of terminators
  float b = uCelComic > 0.5 ? clamp((dot(N, L) + 0.3) / 1.3, 0.0, 1.0) : celLight(max(dot(N, L), 0.0), uCelBands);
  lit += rad * sh * b;
  vec3 H = normalize(Ls + V); float NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
  float pk = ggxD(1.0, aS);
  hi += 0.5 * pk * toonStep(0.5, ggxD(NoH, aS) / pk) * visSG(NoV, max(dot(N, Ls), 0.0), aS) * F * (a * a) / (aS * aS) * min(b * uCelBands, 1.0) * rad * sh;
}
// the fence's distance at a bearing from straight-away centre: the venue's line, centre and curve
float fenceAt(float th) { return uFence.y - (uFence.y - uFence.x) * pow(clamp(abs(th) / 0.7853982, 0.0, 1.0), uFence.z); }
void main() {
  // the roof's glass (GLAZE, uv.x 3) is see-through: left out of the solid pass (uGlass 0) and
  // drawn alone over everything after it (uGlass 1)
  if (inCut(vPos)) discard;
  bool roofGlass = vMat == ${MAT.GLAZE} && vUv.x > 2.5;
  if (roofGlass != (uGlass > 0.5)) discard;
  vec3 N = normalize(vNrm);
  vec3 V = normalize(uEye - vPos);
  vec4 tex = vec4(1.0);
  if (uTextured == 1) {
    vec2 uvT = (uKitCell.z > 0.0 && vUv.x >= 2.0) ? uKitCell.xy + (vUv - vec2(2.0, 0.0)) * uKitCell.zw : vUv;
    tex = texture(uTex, uvT); if (tex.a < uAlphaTest) discard;
    // a picture off the canvas (setRoom's screen) is already encoded: back to linear light
    if (uScreen > 0.5) tex.rgb = pow(tex.rgb, vec3(2.2));
    // The kit's lettering (the numbers, the wordmark, the name) stands off the cloth as tackle
    // twill does: the atlas's own brightness taken as height, its slope tilting the normal along a
    // frame worked out from the screen's derivatives, so the edges catch the floods in a close-up.
    // Gone once a texel's under a pixel or so, so it never shimmers at broadcast distance.
    if (uKitCell.z > 0.0 && uTwill > 0.5) {
      const vec3 LUM = vec3(0.299, 0.587, 0.114);
      vec2 e = vec2(1.5 / 2048.0, 0.0);
      float h0 = dot(tex.rgb, LUM), hx = dot(texture(uTex, uvT + e.xy).rgb, LUM), hy = dot(texture(uTex, uvT + e.yx).rgb, LUM);
      vec3 dp1 = dFdx(vPos), dp2 = dFdy(vPos); vec2 du1 = dFdx(uvT), du2 = dFdy(uvT);
      vec3 q2 = cross(dp2, N), q1 = cross(N, dp1);
      vec3 T = q2 * du1.x + q1 * du2.x, Bt = q2 * du1.y + q1 * du2.y;
      float im = inversesqrt(max(max(dot(T, T), dot(Bt, Bt)), 1e-20)); T *= im; Bt *= im;
      float tp = length(fwidth(uvT)) * 2048.0, k = (1.0 - smoothstep(0.7, 1.8, tp)) * step(2.0, vUv.x);
      // and the cloth's own weave, a thread every three texels each way, over and under; only
      // where a thread is two pixels or more, so it's a texture in a close-up and nothing further off
      vec2 wv = uvT * (2048.0 / 3.0) * 3.14159;
      float kw = (1.0 - smoothstep(0.25, 0.6, tp)) * float(vMat == ${MAT.CLOTH});
      vec2 weave = vec2(cos(wv.x) * (0.5 + 0.5 * sin(wv.y)), cos(wv.y) * (0.5 - 0.5 * sin(wv.x))) * 0.05 * kw;
      N = normalize(N - 2.2 * k * ((hx - h0) * T + (hy - h0) * Bt) - weave.x * T - weave.y * Bt);
    }
  }
  vec3 alb = vCol * tex.rgb;
  // the cloth's big forms, in the house manner, on the man in his bind pose so they go where he goes
  if (uCel > 0.5 && vMat == ${MAT.CLOTH}) kitForms(vBind, alb);
  // the game on his uniform (uWear): infield dirt ground into the cloth low down, his knees, shins
  // and seat, and up his front after a dive, in blotches fixed on the cloth (its uv) so they move
  // with him; a slide's worth is plain from the stands, a game's crouching shows on a catcher
  if (uKitCell.z > 0.0 && uWear.x + uWear.y > 0.0 && vMat == ${MAT.CLOTH}) {
    vec2 cu = vUv * vec2(9.0, 23.0);
    float blot = smoothstep(0.35, 0.75, vn3(vec3(cu, 1.7)) * 0.65 + vn3(vec3(cu * 3.1, 4.2)) * 0.35);
    float low = 1.0 - smoothstep(1.1, 2.9, vPos.y), up = smoothstep(2.6, 3.4, vPos.y) * (1.0 - smoothstep(4.4, 5.0, vPos.y));
    float d = clamp(uWear.x * low * (0.35 + 0.65 * blot) + uWear.y * up * blot, 0.0, 0.85);
    alb = mix(alb, vec3(0.16, 0.088, 0.048), d);
  }
  if (vMat == ${MAT.EMISSIVE}) { o = vec4(airOf(alb * uEmis * max(vec3(1.0) + uShowLamp, 0.0), vPos), uAlpha * tex.a); return; }
  if (vMat == ${MAT.POOL}) {
    // a pool of lamplight, added over the ground: the light under a lamp 26 ft up across a quad
    // 38 ft round (gl/cityscape.js), faded at its rim
    vec2 q = vUv * 2.0 - 1.0; float d2 = dot(q, q), h = 26.0 / 38.0;
    float E = pow(h * h / (d2 + h * h), 1.5) * (1.0 - smoothstep(0.6, 1.0, sqrt(d2)));
    o = vec4(vCol * E * uPoolK * (1.0 - hazeOf(vPos)), 1.0);
    return;
  }
  if (vMat == ${MAT.BOARD}) {
    // a face of lamps: each cell of the grid is one bulb, lit where the mask says. A lit bulb is
    // hottest at its filament; an unlit one is glass catching a little light up and to the left;
    // between them the black louvre takes a little of whatever burns either side. Seen from too
    // far for a bulb to be a few pixels, it's the bulbs' mean.
    vec2 g = vUv * uBoardRes, f = fract(g) - 0.5, cell = floor(g);
    float on = texture(uBoard, (cell + 0.5) / uBoardRes).r;
    float fw = max(fwidth(g.x), fwidth(g.y)), r = length(f);
    float bulb = 1.0 - smoothstep(0.32 - fw * 0.5, 0.4 + fw * 0.5, r), hot = 1.0 - smoothstep(0.0, 0.34, r);
    float nb = 0.25 * (texture(uBoard, (cell + vec2(1.5, 0.5)) / uBoardRes).r + texture(uBoard, (cell + vec2(-0.5, 0.5)) / uBoardRes).r
      + texture(uBoard, (cell + vec2(0.5, 1.5)) / uBoardRes).r + texture(uBoard, (cell + vec2(0.5, -0.5)) / uBoardRes).r);
    vec3 lit = uBoardOn * (0.55 + 0.9 * hot);
    vec3 dark = vec3(0.03, 0.022, 0.014) * (0.5 + 0.9 * (1.0 - smoothstep(0.0, 0.2, length(f - vec2(-0.1, 0.12)))));
    vec3 gap = vec3(0.003) + uBoardOn * 0.012 * max(on, nb);
    vec3 col = mix(gap, mix(dark, lit, on), bulb);
    col = mix(col, mix(vec3(0.02, 0.01, 0.004), uBoardOn, on) * 0.42 + vec3(0.002), smoothstep(0.6, 1.4, fw));
    o = vec4(airOf(col, vPos), 1.0);
    return;
  }
  float rough = 0.85, metal = 0.0, wrap = 0.0, f0s = 0.04, ao = 1.0;
  vec3 emis = vec3(0.0);
  // the city and the park's outside stand past where the floods are aimed (below)
  bool far = vMat == ${MAT.FACADE} || vMat == ${MAT.STREET} || vMat == ${MAT.EXTERIOR} || vMat == ${MAT.DECO} || vMat == ${MAT.GILT} || vMat == ${MAT.PLAQUE};
  if (vMat == ${MAT.FACADE}) { facade(alb, rough, f0s, emis, metal); ao = mix(0.62, 1.0, smoothstep(0.0, 1.6, vPos.y)); }
  else if (vMat == ${MAT.STREET}) { street(alb, rough, f0s); }
  else if (vMat == ${MAT.EXTERIOR}) {
    // from inside the park its back is plain
    if (dot(N, V) < 0.0) { alb = vec3(0.022, 0.021, 0.02); rough = 0.95; N = -N; }
    else exterior(alb, rough, f0s, emis, metal);
    ao = mix(0.62, 1.0, smoothstep(0.0, 1.6, vPos.y));
  } else if (vMat == ${MAT.DECO}) {
    // the bowl's stone, its towers and its gates: coursed, mottled, and washed by the floods at its foot.
    // A carved face (uv.x negative, the Guardians) is dressed stone with no coursing; the name band's
    // face takes its cut letters from the plates' atlas (alb, the texture under vCol).
    float cv = vPos.y / 2.6, jw = fwidth(cv);
    float joint = (1.0 - smoothstep(0.02, 0.02 + jw * 1.5, abs(fract(cv + 0.5) - 0.5))) * (1.0 - smoothstep(0.08, 0.3, jw)) * step(-0.5, vUv.x);
    vec4 nz = texture(uGrass, (vPos.xz + vPos.yy) / 9.0);
    alb = alb * (0.9 + 0.18 * nz.g) * (1.0 - 0.12 * joint);
    rough = 0.8; f0s = 0.03;
    emis = alb * vec3(1.0, 0.8, 0.58) * exp(-vPos.y / 50.0) * 0.5;
    ao = mix(0.62, 1.0, smoothstep(0.0, 1.6, vPos.y));
  } else if (vMat == ${MAT.GILT}) {
    // its bronze, its gilt and its rails: metal, and the floods' warm light on the low work
    rough = 0.3; metal = 1.0;
    emis = alb * vec3(1.0, 0.8, 0.58) * exp(-vPos.y / 60.0) * 0.35;
  } else if (vMat == ${MAT.PLAQUE}) {
    // a name plate, bronze and gilt as painted, floodlit from below after dark
    rough = 0.36; f0s = 0.08; metal = 0.25;
    emis = alb * vec3(1.0, 0.86, 0.66) * 0.9;
  } else if (vMat == ${MAT.GLAZE}) {
    // glass lit from inside after dark: the roof's glazing and the clerestory by how shut the roof
    // is (uv.x 0), the towers' slits, the lobby and the gates every night (uv.x 1)
    rough = 0.06; f0s = 0.06;
    emis = vUv.x > 2.5 ? vec3(1.0, 0.84, 0.62) * 0.16 * uDome : vUv.x > 1.5 ? vec3(0.0) : vUv.x > 0.5 ? vec3(1.0, 0.83, 0.6) * 0.14 : vec3(1.0, 0.84, 0.62) * 0.16 * uDome;
  } else if (vMat == ${MAT.GROUND}) {
    // the field, painted: grass and its mowing, the track, the lines, then the infield canvas
    vec2 xz = vPos.xz;
    vec2 duv = (xz - vec2(${DIRT_RECT.x0.toFixed(1)}, ${DIRT_RECT.z0.toFixed(1)})) / ${DIRT_RECT.size.toFixed(1)};
    bool inC = all(greaterThanEqual(duv, vec2(0.0))) && all(lessThanEqual(duv, vec2(1.0)));
    vec4 dirt = inC ? texture(uDirt, duv) : vec4(0.0);
    vec4 g1 = texture(uGrass, xz / 2.4), g2 = texture(uGrass, xz / 53.0), g3 = texture(uGrass, xz / 0.8);
    float th = atan(xz.x, xz.y), r = length(xz);
    float fair = step(abs(th), 0.7854) * step(0.0, xz.y);
    // the stripes: cut in two directions, each lighter or darker as the camera looks with or
    // against the grain, the way mown grass reads on television
    vec2 vd = normalize(V.xz + 1e-5);
    float s1 = smoothstep(-0.06, 0.06, sin((xz.x + xz.y) * PI / 15.0));
    float s2 = smoothstep(-0.06, 0.06, sin((xz.x - xz.y) * PI / 15.0));
    float mow = (0.20 * (s1 * 2.0 - 1.0) * dot(vd, vec2(0.7071, 0.7071)) + 0.15 * (s2 * 2.0 - 1.0) * dot(vd, vec2(-0.7071, 0.7071))) * mix(0.5, 1.0, fair);
    vec3 grass = vec3(0.036, 0.105, 0.024) * (0.74 + 0.36 * g1.r + 0.12 * g3.b) * (0.84 + 0.30 * g2.g) * (1.0 + mow);
    float wr = fenceAt(th);
    float trk = fair * smoothstep(wr - 15.6, wr - 14.9, r);
    alb = mix(grass, vec3(0.16, 0.082, 0.046) * (0.8 + 0.4 * g3.b), trk);
    if (!inC) {
      // the foul lines past the canvas, out to the wall
      float dl = min(abs(xz.x - xz.y), abs(xz.x + xz.y)) * 0.7071; float fw = fwidth(dl) + 0.01;
      alb = mix(alb, vec3(0.78), (1.0 - smoothstep(0.14 - fw, 0.14 + fw, dl)) * step(0.0, xz.y) * step(r, wr - 0.3));
    }
    // the canvas is premultiplied: where it's clear, the grass shows
    alb = alb * (1.0 - dirt.a) + dirt.rgb * (0.82 + 0.36 * g3.r) * (0.92 + 0.16 * g1.b);
    rough = mix(0.95, 0.96, max(dirt.a, trk)); f0s = 0.008;
    // wet: the dirt and the track darker with a dull sheen, and puddles lying flat in their low
    // spots that catch the floods; the grass a little darker. Under the roof it stays dry.
    float wetIn = uWet * (1.0 - uRoof);
    float wetD = wetIn * max(dirt.a, trk), wetG = wetIn * (1.0 - max(dirt.a, trk));
    float pud = wetD * smoothstep(0.54, 0.68, g1.b * 0.45 + g2.g * 0.55);
    alb *= 1.0 - 0.46 * wetD - 0.12 * wetG;
    rough = mix(mix(rough, 0.64, wetD * 0.8 + wetG * 0.1), 0.2, pud); f0s = mix(f0s, 0.03, wetD + wetG * 0.3);
    // outside the field, under the stands: concrete
    float d1 = (xz.x + xz.y) * 0.7071, d3 = (xz.y - xz.x) * 0.7071;
    bool field = (r < wr + 2.0 && xz.y > -30.0 && min(d1, d3) > -40.0) || r < 58.0;
    if (!field) { alb = vec3(0.060, 0.058, 0.055) * (0.85 + 0.3 * g2.g); dirt.a = 1.0; }
    N = normalize(vec3(((g1.r - 0.5) * 0.18 * (1.0 - dirt.a) + (g3.b - 0.5) * 0.12) * (1.0 - pud), 1.0, (g1.g - 0.5) * 0.12 * (1.0 - pud)));
  } else {
    if (vMat == ${MAT.CLOTH}) { rough = 0.9; wrap = 0.25; }
    else if (vMat == ${MAT.SKIN}) { rough = 0.48; wrap = 0.45; f0s = 0.028; }
    else if (vMat == ${MAT.LEATHER}) { rough = 0.42; f0s = 0.04; }
    else if (vMat == ${MAT.GLOSS}) { rough = 0.1; f0s = 0.05; }
    else if (vMat == ${MAT.SATIN}) { rough = 0.32; }
    else if (vMat == ${MAT.METAL}) { rough = 0.38; metal = 1.0; }
    else if (vMat == ${MAT.CONCRETE}) { rough = 0.9; }
    else if (vMat == ${MAT.PAD}) { rough = 0.62; }
    else if (vMat == ${MAT.PLATE}) { rough = 0.5; }
    else if (vMat == ${MAT.MATTE}) { rough = 0.92; }
    else if (vMat == ${MAT.BALL}) {
      // the ball's leather and its red stitched seam, on the curve a ball's two figure-eight
      // pieces meet along (a + b = 1 keeps it on the sphere), as far round as the ball has spun
      vec3 u = normalize(vCol); float dm = 4.0, tm = 0.0;
      for (int k = 0; k < 48; k++) {
        float t = float(k) * 0.1309;
        vec3 c = vec3(0.68 * cos(t) + 0.32 * cos(3.0 * t), 0.68 * sin(t) - 0.32 * sin(3.0 * t), 0.933 * sin(2.0 * t));
        float d2 = dot(u - c, u - c);
        if (d2 < dm) { dm = d2; tm = t; }
      }
      // then closer in round the nearest sample, so the seam is a line and not a row of beads
      float lo = tm - 0.1309, hi = tm + 0.1309;
      for (int k = 0; k < 10; k++) {
        float a = mix(lo, hi, 0.382), b = mix(lo, hi, 0.618);
        vec3 ca = vec3(0.68 * cos(a) + 0.32 * cos(3.0 * a), 0.68 * sin(a) - 0.32 * sin(3.0 * a), 0.933 * sin(2.0 * a));
        vec3 cb = vec3(0.68 * cos(b) + 0.32 * cos(3.0 * b), 0.68 * sin(b) - 0.32 * sin(3.0 * b), 0.933 * sin(2.0 * b));
        if (dot(u - ca, u - ca) < dot(u - cb, u - cb)) hi = b; else lo = a;
      }
      tm = 0.5 * (lo + hi);
      vec3 cm = vec3(0.68 * cos(tm) + 0.32 * cos(3.0 * tm), 0.68 * sin(tm) - 0.32 * sin(3.0 * tm), 0.933 * sin(2.0 * tm));
      dm = dot(u - cm, u - cm);
      // the seam's red stitches, in a chevron either side of the join, with the leather between
      float seam = 1.0 - smoothstep(0.0012, 0.0045, dm);
      float stitch = seam * (0.55 + 0.45 * smoothstep(0.25, 0.5, abs(fract(tm * 32.0 + sqrt(dm) * 12.0) - 0.5) * 2.0));
      alb = mix(vec3(0.86, 0.84, 0.78), vec3(0.62, 0.05, 0.04), stitch);
      rough = 0.55; f0s = 0.03;
    }
    // what's near the ground sees less of the sky
    float aoH = mix(0.62, 1.0, smoothstep(0.0, 1.6, vPos.y));
    if (vMat >= ${MAT.HEAD} && vMat <= ${MAT.NECK}) { headShade(alb, rough, f0s, wrap, ao); ao *= aoH; }
    else ao = aoH;
  }
  vec3 f0 = mix(vec3(f0s), alb, metal);
  vec3 dif = alb * (1.0 - metal);
  float a = max(rough * rough, 0.003);
  float NoV = max(dot(N, V), 1e-3);
  vec3 below = belowAt(vPos);
  vec3 amb = dif * mix(below, uSkyUp, N.y * 0.5 + 0.5) * ao, col = amb;
  vec3 R = reflect(-V, N);
  vec3 env = mix(below * 1.4, uSkyUp * 2.2, clamp(R.y * 0.6 + 0.5, 0.0, 1.0));
  vec3 Fv = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - NoV, 5.0);
  col += env * Fv * ao * (1.0 - rough * 0.6);
  // THE PLAYERS' CEL LOOK (uCel, gl/cel-figure.js), behind a uniform branch for toon.js's fwidth:
  // each light's diffuse in hard bands, its shadow hard-edged, a hard highlight (celAdd), no light
  // through the skin, the hemisphere's ambient in the shade tone where no light falls, and a rim
  // on the lit edge. There's no one key light here, so the dark side is the shade tone of the
  // brightest light reaching the point, shadowed or not, and the banded light lifts it from there.
  // Under one light alone that's exactly celTone(the lit colour, the banded light).
  if (uCel > 0.5) {
    vec3 key = vec3(0.0), lit = vec3(0.0), hi = vec3(0.0); float keyD = 1.0;
    for (int i = 0; i < 6; i++) {
      vec3 Lv = lampVec(i, vPos); float d = length(Lv); vec3 L = Lv / d;
      vec3 Ls = L; float aS = a;
      if (uFlood > 0.5 && uLGeo[i].y > 0.0) {
        vec3 c2r = dot(Lv, R) * R - Lv;
        Ls = normalize(Lv + c2r * clamp(uLGeo[i].y / max(length(c2r), 1e-4), 0.0, 1.0));
        aS = clamp(a + uLGeo[i].y / (2.0 * d), 0.003, 1.0);
      }
      // a bank's shadow, looked up further off the surface and stepped softly under the comic look: the
      // banks' maps are coarse at a close shot, and hard-stepped their acne cut a face into blocks. A face looks further
      // still, or its own shadow lands on the cheek as a ragged patch; a bill's shadow still reaches it
      float shOff = vMat >= ${MAT.HEAD} && vMat <= ${MAT.NECK} ? 0.3 : 0.12;
      float sh = (uLSh[i] >= 0 && uLSh[i] < uSpotN) ? (uCelComic > 0.5 ? smoothstep(0.25, 0.75, spotShadow(uLSh[i], vPos + N * shOff)) : toonStep(0.5, spotShadow(uLSh[i], vPos + N * 0.04))) : 1.0;
      celAdd(N, V, L, Ls, a, aS, NoV, f0, uLCol[i] * spotOf(i, L, 0.05) * floodAtt(i, d), mix(sh, 1.0, 0.08), key, keyD, lit, hi);
    }
    if (uSunCol.r + uSunCol.g + uSunCol.b > 0.0)
      celAdd(N, V, uSunDir, uSunDir, a, a, NoV, f0, uSunCol, uSunSh >= 0 ? (uCelComic > 0.5 ? smoothstep(0.25, 0.75, spotShadow(uSunSh, vPos + N * 0.45)) : toonStep(0.5, spotShadow(uSunSh, vPos + N * 0.3))) : 1.0, key, keyD, lit, hi);
    float litK = clamp(celLum(lit) / max(celLum(key), 1e-6), 0.0, 1.0);
    if (uCelComic > 0.5) {
      // THE COMIC LIGHT (gl/comic-light.js): where the brightest light doesn't reach, a value of it
      // rather than the shade tone alone (moved toward the painted shade, darkest in a core past the
      // terminator, lifted by the bounce beyond), a rim lifting the silhouette in shadow, and no line
      // or hatching inside the man. The ambient stays as it is, unbanded.
      // one terminator on the light as a whole: lit where it mostly reaches, the shadow tone where it
      // doesn't, so a face under the banks takes one clean shape (the brim's shadow among it)
      float t = comicStep(litK * 2.0 - 1.0);
      vec3 S = mix(vec3(1.0), uCelShade, ${COMIC.tint.toFixed(3)}) * ${(COMIC.shadow / COMIC.lit).toFixed(4)} * comicShadeK(keyD);
      // a face and bare skin go deeper into shadow than cloth, so a man's head is carved under the banks
      if ((vMat >= ${MAT.HEAD} && vMat <= ${MAT.NECK}) || vMat == ${MAT.SKIN}) S *= vec3(0.74, 0.65, 0.68);
      float rim = smoothstep(0.62, 0.86, 1.0 - NoV) * (1.0 - t);
      col += dif / PI * (key * S * (1.0 - t) + lit * t + key * ${COMIC.rim.toFixed(3)} * rim) + hi;
    } else {
      vec3 tone = celTone(vec3(1.0), 0.0);
      col += celTone(amb, litK) - amb + dif / PI * (key * tone + lit * (1.0 - tone)) + hi;
      col *= 1.0 + celRim(N, V, litK);
    }
  } else {
  for (int i = 0; i < 6; i++) {
    vec3 Lv = far ? uLPos[i] - vPos : lampVec(i, vPos); float d = length(Lv); vec3 L = Lv / d;
    float NoL = dot(N, L);
    float wd = max((NoL + wrap) / (1.0 + wrap), 0.0), nl = max(NoL, 0.0);
    // the highlight off a bank of lamps with a size: toward the point of the bank nearest the
    // reflected ray, the lobe widened to match and its energy kept
    vec3 Ls = L; float aS = a;
    if (uFlood > 0.5 && uLGeo[i].y > 0.0) {
      vec3 c2r = dot(Lv, R) * R - Lv;
      Ls = normalize(Lv + c2r * clamp(uLGeo[i].y / max(length(c2r), 1e-4), 0.0, 1.0));
      aS = clamp(a + uLGeo[i].y / (2.0 * d), 0.003, 1.0);
    }
    float nls = max(dot(N, Ls), 0.0);
    vec3 H = normalize(Ls + V); float NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
    vec3 F = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
    vec3 spec = ggxD(NoH, aS) * visSG(NoV, nls, aS) * F * (a * a) / (aS * aS);
    // the four towers that cast throw this point into shadow where a caster stands between
    float sh = (uLSh[i] >= 0 && uLSh[i] < uSpotN) ? spotShadow(uLSh[i], vPos + N * 0.04) : 1.0;
    vec3 rad = uLCol[i] * spotOf(i, L, far ? 0.012 : 0.05) * mix(sh, 1.0, 0.08) * (far ? exp(-max(d - 700.0, 0.0) / 240.0) : floodAtt(i, d));
    // past the field: a narrower beam and the inverse square, so the faces toward the park catch
    // some light and no more
    if (far) rad *= smoothstep(0.80, 0.97, dot(-L, uLDir[i])) * 0.9 + 0.12 * min(1.0, pow(260.0 / d, 2.0));
    col += (dif / PI * wd * (vMat == ${MAT.GROUND} ? 0.45 + 0.55 * ao : 1.0) + spec * nls) * rad;
    // light through skin: a warm wrap past the terminator
    if (vMat == ${MAT.SKIN} || vMat == ${MAT.HEAD} || vMat == ${MAT.EAR} || vMat == ${MAT.NECK}) col += alb * vec3(0.10, 0.025, 0.01) * max(wd - nl, 0.0) * rad;
  }
  // the low sun before it sets (diamond/sky.js sunLight), shadowed by the bowl, its roof and the
  // players through its own map over the whole park (uSunSh), or unshadowed with none
  if (uSunCol.r + uSunCol.g + uSunCol.b > 0.0) {
    vec3 L = uSunDir; float NoL = dot(N, L);
    float wd = max((NoL + wrap) / (1.0 + wrap), 0.0), nl = max(NoL, 0.0);
    vec3 H = normalize(L + V); float NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
    vec3 F = f0 + (1.0 - f0) * pow(1.0 - VoH, 5.0);
    float sh = uSunSh >= 0 ? spotShadow(uSunSh, vPos + N * 0.3) : 1.0;
    vec3 rad = uSunCol * sh;
    col += (dif / PI * wd + ggxD(NoH, a) * visSG(NoV, nl, a) * F * nl) * rad;
    if (vMat == ${MAT.SKIN} || vMat == ${MAT.HEAD} || vMat == ${MAT.EAR} || vMat == ${MAT.NECK}) col += alb * vec3(0.10, 0.025, 0.01) * max(wd - nl, 0.0) * rad;
  }
  }
  // cloth has a sheen at grazing angles
  if (vMat == ${MAT.CLOTH}) col += dif * pow(1.0 - NoV, 4.0) * 0.05 * uSkyUp;
  if (uBlobN > 0 && vMat == ${MAT.GROUND}) col *= blobAt(vPos);
  // what lights itself: windows, the concourse, the floods at the wall's foot, the glass of the roof
  col += emis * uCityLit;
  // the roof's glass mostly lets the sky and the towers through, more of a mirror at a glance
  float glassA = roofGlass ? 0.18 + 0.6 * pow(1.0 - NoV, 4.0) : 1.0;
  o = vec4(airOf(col, vPos), uAlpha * tex.a * glassA);
}`;

// The crowd's vertex shader is gl/crowd.js's: each fan sits, stands or cheers by how loud his side
// is. Its fragment shader lights him as the park is lit.
const CROWD_FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vN; in vec3 vAlb;
out vec4 o;
${LIGHTS_GLSL}
${SPOT_SHADOW_GLSL}
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform int uSunSh;
void main() {
  if (inCut(vPos)) discard;
  vec3 N = normalize(vN);
  vec3 col = vAlb * mix(belowAt(vPos), uSkyUp, N.y * 0.5 + 0.5) * 0.5;
  // the low sun on the stands it reaches, the rest in the bowl's shadow
  if (uSunCol.r + uSunCol.g + uSunCol.b > 0.0) {
    float sh = uSunSh >= 0 ? spotShadow(uSunSh, vPos + N * 0.3) : 1.0;
    col += vAlb / PI * max(dot(N, uSunDir) * 0.8 + 0.2, 0.0) * uSunCol * sh * 0.8;
  }
  for (int i = 0; i < 6; i++) {
    vec3 Lv = lampVec(i, vPos); float d = length(Lv); vec3 L = Lv / d;
    col += vAlb / PI * max(dot(N, L) * 0.8 + 0.2, 0.0) * uLCol[i] * spotOf(i, L, 0.04) * 0.55 * (uFlood > 0.5 ? floodAtt(i, d) : 1.0);
  }
  o = vec4(airOf(col, vPos), 1.0);
}`;

// A far fan as a card (gl/crowd.js CARD_VS): his outline drawn from the point on the card in
// feet (vQ, x across from his middle, y up from his seat's tread): his head with his hair or cap on
// top, his shoulders and body in his shirt, his trousers below, and his arms up when he cheers.
// Lit as the crowd is lit.
const CARD_FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vN; in vec2 vQ;
flat in vec3 vShirt; flat in vec3 vSkin; flat in vec3 vHair; flat in float vK; flat in float vH;
out vec4 o;
${LIGHTS_GLSL}
void main() {
  if (inCut(vPos)) discard;
  float x = abs(vQ.x), y = vQ.y, hc = vH - 0.33;
  vec3 alb;
  float dh = length(vec2(vQ.x, (y - hc) * 0.88));
  float sh = vH - 0.72, hip = vH - (vK < 0.5 ? mix(1.95, 2.25, vK * 2.0) : 2.25);
  float arm = vK > 0.5 ? (vK - 0.5) * 2.0 : 0.0;
  if (dh < 0.27) alb = y > hc + 0.06 ? vHair : vSkin;
  else if (y < sh && y > hip && x < mix(0.5, 0.36, smoothstep(sh - 0.3, hip, y))) alb = vShirt;
  else if (y <= hip && x < 0.36) alb = vec3(0.05, 0.05, 0.08);
  else if (arm > 0.0 && abs(x - 0.5) < 0.09 && y > sh - 0.1 && y < sh + 1.7 * arm) alb = y > sh + 1.7 * arm - 0.22 ? vSkin : vShirt;
  else discard;
  vec3 N = normalize(vN);
  vec3 col = alb * mix(belowAt(vPos), uSkyUp, N.y * 0.5 + 0.5) * 0.5;
  for (int i = 0; i < 6; i++) {
    vec3 Lv = lampVec(i, vPos); float d = length(Lv); vec3 L = Lv / d;
    col += alb / PI * max(dot(N, L) * 0.8 + 0.2, 0.0) * uLCol[i] * spotOf(i, L, 0.04) * 0.55 * (uFlood > 0.5 ? floodAtt(i, d) : 1.0);
  }
  o = vec4(airOf(col, vPos), 1.0);
}`;

// A full-screen triangle with no vertex buffer, as hdr.js draws its passes.
const FULL_VS = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
// The suite's screen's graphics (renderTv's overlay): a 2-D canvas laid over the picture, its
// colours already multiplied by its alpha (UNPACK_PREMULTIPLY_ALPHA) and blended ONE over.
const OVERLAY_FS = `#version 300 es
precision mediump float;
in vec2 vUV; out vec4 o;
uniform sampler2D uOver;
void main() { o = texture(uOver, vUV); }`;
// The sky: horizon to zenith, warmer toward where the sun went down, the city's glow low down, and
// the sun while it's up, stars once it's dark, and the moon where it is, lit on the side toward the sun.
const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform mat4 uInvVP; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uHorAway; uniform vec3 uSunDir; uniform vec3 uGlow; uniform float uStars;
uniform vec3 uMoonDir; uniform vec3 uMoonSun; uniform float uMoonA; uniform float uMoonCos;
uniform vec3 uSunDisc; uniform float uSunA;
${LIGHTS_GLSL}
void main() {
  vec4 p = uInvVP * vec4(vUV * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(p.xyz / p.w - uEye);
  float el = rd.y, fl = length(rd.xz);
  // the horizon toward where the sun went down, and away from it (the same at night)
  float f = fl > 1e-4 ? dot(rd.xz / fl, uSunDir.xz) * 0.5 + 0.5 : 0.5;
  vec3 col = mix(mix(uHorAway, uHor, f * f), uZen, smoothstep(-0.02, 0.55, el)) + uGlow * exp(-max(el, 0.0) * 12.0);
  // the sky is a long way off through the same air: the haze at the horizon, the towers' glow
  col = airOf(col, uEye + rd * 4000.0);
  // the stars and the moon over it, dimmed only where the haze is thick near the horizon
  float clear = smoothstep(0.02, 0.3, el);
  vec3 q = floor(rd * 520.0); float h = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  col += vec3(0.85, 0.9, 1.0) * step(0.9975, h) * (0.04 + 0.5 * pow((h - 0.9975) / 0.0025, 3.0)) * clear * uStars;
  if (uSunA > 0.0) {
    // the sun while it's up: a hot disc, redder the lower it is, and its glare round it
    float sc = dot(rd, uSunDisc), low = 1.0 - smoothstep(0.0, 0.5, uSunDisc.y);
    vec3 sunCol = mix(vec3(1.0, 0.92, 0.78), vec3(1.0, 0.5, 0.2), low) * smoothstep(-0.02, 0.02, el);
    col += sunCol * uSunA * (smoothstep(0.99985, 0.99992, sc) * 6.0 + pow(max(sc, 0.0), 400.0) * 0.25 + pow(max(sc, 0.0), 24.0) * 0.03);
  }
  if (uMoonA > 0.0) {
    // the disc: a little bigger than life so it reads, its terminator from the phase, and a halo
    const float R = 0.017;
    vec3 E = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))), U = cross(E, uMoonDir);
    vec3 st = uMoonSun - uMoonDir * dot(uMoonSun, uMoonDir); float sl = length(st);
    vec3 X = sl > 1e-4 ? st / sl : U, Y = cross(uMoonDir, X);
    vec2 d = vec2(dot(rd, X), dot(rd, Y)) / R; float r2 = dot(d, d);
    float mc = smoothstep(0.0, 0.25, el + 0.03);
    if (r2 < 1.0 && dot(rd, uMoonDir) > 0.0) {
      float xs = sqrt(1.0 - d.y * d.y);
      float lit = smoothstep(-0.06, 0.06, d.x - uMoonCos * xs);
      float spot = fract(sin(dot(floor(d * 5.0), vec2(41.3, 17.9))) * 9134.7);
      vec3 face = vec3(0.95, 0.93, 0.86) * (0.8 + 0.2 * spot);
      col = mix(col, face * 0.9 * lit + col * 0.6 * (1.0 - lit), uMoonA * mc * smoothstep(1.0, 0.92, r2));
    }
    float far = acos(clamp(dot(rd, uMoonDir), -1.0, 1.0)) / R;
    col += vec3(0.5, 0.55, 0.65) * 0.004 * exp(-far * 0.25) * uMoonA * mc * (1.0 - uMoonCos) * 0.5;
  }
  o = vec4(col, 1.0);
}`;
// The last pass: the bloom added in linear light, the filmic curve, and the encode.
const FINAL_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uScene; uniform sampler2D uB0; uniform sampler2D uB1;
uniform float uBloom; uniform float uExp;
${ACES_GLSL}${OETF_GLSL}
void main() {
  vec3 c = texture(uScene, vUV).rgb + (texture(uB0, vUV).rgb + texture(uB1, vUV).rgb) * uBloom;
  o = vec4(oetf(aces(max(c, 0.0) * uExp)), 1.0);
}`;

// The Curtain round the city, with gl/curtain.js's own look over the park's frame: pos3, uv2 (0..1
// along a panel, 0 at the crown to 1 at the ground), its strength and the lockdown's red.
const CURTAIN_VS = `#version 300 es
layout(location = 0) in vec3 aPos; layout(location = 1) in vec2 aUV; layout(location = 2) in float aAlpha; layout(location = 3) in float aRed;
uniform mat4 uVP;
out vec2 vUV; out float vAlpha; out float vRed; out vec3 vOpt; out vec3 vCol;
// the wall's own bands and rain, no strike rim, and the field rather than a flat quad (gl/curtain.js)
void main() { vUV = aUV; vAlpha = aAlpha; vRed = aRed; vOpt = vec3(10.0, 5.0, -1.0); vCol = vec3(-1.0); gl_Position = uVP * vec4(aPos, 1.0); }`;

for (const [vs, fs] of [[LIT_VS, LIT_FS], [SKIN_VS, LIT_FS], [SKIN_DEPTH_VS, DEPTH_FS], [STATIC_DEPTH_VS, DEPTH_FS], [CROWD_VS, CROWD_FS], [CARD_VS, CARD_FS], [FULL_VS, SKY_FS], [FULL_VS, FINAL_FS], [FULL_VS, OVERLAY_FS], [CURTAIN_VS, CURTAIN_FRAG], [SKIN_INK_VS, INK_FS]]) declareProgram(vs, fs, null, { scenes: ['park'] });

// The textures whose clear texels are holes: the wall's distances, the monograms, the masks' bars.
const ALPHA_TEST = new Set(['nums', 'logo', 'mask', 'finalLogo']);

// The night the park was tuned at, and the park's light at any hour (diamond/sky.js): the sky's
// colours, its ambient, how hard the towers burn, the air, the city's windows and lamps.


// ── textures, painted on canvases ───────────────────────────────────────────
// Value noise at several scales into the channels: fine blades in R, the macro mottle in G,
// pure grain in B. Tiled, so the field samples it at three scales without a seam.
function noiseCanvas(doc, n, seed, f) {
  const c = doc.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data;
  let s = seed >>> 0;
  const r = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const lattice = (k) => { const a = new Float32Array(k * k); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const sample = (a, k, u, v) => {
    const fx = u * k, fy = v * k, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const x0 = ix % k, x1 = (ix + 1) % k, y0 = (iy % k) * k, y1 = ((iy + 1) % k) * k;
    return (a[y0 + x0] * (1 - sx) + a[y0 + x1] * sx) * (1 - sy) + (a[y1 + x0] * (1 - sx) + a[y1 + x1] * sx) * sy;
  };
  const g8 = lattice(8), g16 = lattice(16), g32 = lattice(32), g64 = lattice(64);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n, fine = r();
    const blade = 0.55 * fine + 0.25 * sample(g64, 64, u, v) + 0.2 * sample(g32, 32, u, v);
    const macro = 0.5 * sample(g8, 8, u, v) + 0.3 * sample(g16, 16, u, v) + 0.2 * sample(g32, 32, u, v);
    const out = f ? f(fine, macro) : [blade, macro, fine], k = (y * n + x) * 4;
    d[k] = out[0] * 255; d[k + 1] = out[1] * 255; d[k + 2] = out[2] * 255; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
function canvasOf(doc, w, h, paint) { const c = doc.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'), w, h); return c; }
// The wall padding: dark green, a lighter top edge, a yellow line along the top.
const padCanvas = (doc) => canvasOf(doc, 512, 256, (g) => {
  g.fillStyle = '#163d2f'; g.fillRect(0, 0, 512, 256);
  const grd = g.createLinearGradient(0, 0, 0, 256); grd.addColorStop(0, 'rgba(255,255,255,0.06)'); grd.addColorStop(1, 'rgba(0,0,0,0.12)'); g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, 4, 256); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(4, 0, 2, 256);
  g.fillStyle = '#e8c73a'; g.fillRect(0, 0, 512, 10);
});
// Four seats to a tile, blue on grey.
const seatCanvas = (doc) => canvasOf(doc, 256, 64, (g) => {
  g.fillStyle = '#3d4650'; g.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 4; i++) { g.fillStyle = '#2d5f7d'; g.fillRect(i * 64 + 6, 8, 52, 40); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(i * 64 + 6, 44, 52, 6); }
});
// A final's logo, painted on the grass (ballpark-mesh.js buildDress): its name in gold on a navy
// roundel ringed in gold, and ONE GAME under it, on a clear ground.
const finalLogoCanvas = (doc, name) => canvasOf(doc, 1024, 512, (g) => {
  g.clearRect(0, 0, 1024, 512);
  g.fillStyle = '#16264a'; g.strokeStyle = '#e2b13c'; g.lineWidth = 26;
  g.beginPath(); g.ellipse(512, 256, 480, 220, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.lineWidth = 6; g.strokeStyle = '#f4efe0';
  g.beginPath(); g.ellipse(512, 256, 440, 186, 0, 0, Math.PI * 2); g.stroke();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const words = String(name || 'Final').toUpperCase();
  let px = 150;
  g.font = HUD_FACES.big(px);
  while (px > 40 && g.measureText(words).width > 780) { px -= 6; g.font = HUD_FACES.big(px); }
  g.lineWidth = 10; g.strokeStyle = '#0b1220'; g.strokeText(words, 512, 236);
  g.fillStyle = '#ffd75c'; g.fillText(words, 512, 236);
  g.font = HUD_FACES.label(54); g.fillStyle = '#f4efe0'; g.fillText('ONE GAME', 512, 352);
});
// The ads round the front of the lower bowl behind the plate, four to a repeat.
const adsCanvas = (doc, ads) => canvasOf(doc, 2048, 128, (g) => {
  const list = (ads && ads.length ? ads : ['', '', '', '']).slice(0, 4);
  while (list.length < 4) list.push(list[list.length % Math.max(1, ads?.length || 1)] || '');
  const inks = ['#f5d24a', '#ffffff', '#9fd8e0', '#f5d24a'];
  list.forEach((t, i) => {
    g.fillStyle = i % 2 ? '#22355e' : '#1b2a4b'; g.fillRect(i * 512, 0, 512, 128);
    if (!t) return;
    g.fillStyle = inks[i]; g.font = `italic bold 70px ${FACE}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(i * 512 + 256, 66); g.scale(0.9, 1); g.fillText(String(t).toUpperCase(), 0, 0, 470); g.restore();
  });
});
// The wall's distances, a cell each, white on clear.
const numsCanvas = (doc, texts) => canvasOf(doc, 1024, 128, (g) => {
  g.clearRect(0, 0, 1024, 128);
  g.font = `bold 104px ${FACE}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#f2f0e6';
  texts.forEach((t, i) => g.fillText(t, i * 256 + 128, 68, 240));
});

// ── the name plates ─────────────────────────────────────────────────────────
// The two plates over the Coliseum's gates and the name band beside them (ballpark-mesh.js
// PLATE_ATLAS), painted as the map makes them (glass/models/coliseum.js, sections 6 and 8). The main
// gate's plate is the Meridian's standard: dark bronze, a double gilt fillet and GRANDSTAND in raised
// gilt in the deco hand, every letter catching the light along its top and casting its shadow down
// and to the right onto the bronze. The bleacher gate's says BLEACHERS inside a single fillet. Every
// measure is the map's, in its tiles, across the plate's own width and height. The venue's name is
// cut into the band in one line, the reverse of the plates' gilt: the cut's upper wall in shadow up
// and left, its lower lip catching the light down and right, and the cut over both.
// ⚠ NOTHING IS EVER SQUEEZED. A line too long for its band is set smaller, never narrower: a
// squeezed name read as a different hand from the map's.
export const DECO_FACE = (px) => `${Math.round(px)}px Limelight, "Copperplate Gothic Bold", Copperplate, "Sitka Banner", Optima, "Palatino Linotype", serif`;
let decoP = null;
export function loadDecoFace(doc) {
  if (decoP) return decoP;
  if (!doc?.fonts || typeof FontFace === 'undefined') return (decoP = Promise.resolve(false));
  decoP = new FontFace('Limelight', 'url(' + new URL('../../../../shared/fonts/limelight.woff2', import.meta.url).href + ')').load()
    .then((f) => { doc.fonts.add(f); return true; }, () => false);
  return decoP;
}
// The line the venue's name is cut in: all of it, in capitals, as the map's band has it.
export function bandLine(name) {
  return (String(name || '').trim() || 'Charles B. Hughson Coliseum').toUpperCase().split(/\s+/).join(' ');
}
// The band's stone and its cut, over the stone's grey (BAND_STONE, ballpark-mesh.js): the shadowed
// wall, the cut's floor and the lit lip, paler than the stone round it.
const CUT = Object.freeze({ deep: 'rgb(46,46,46)', cut: 'rgb(112,112,112)', lip: 'rgb(255,255,255)' });
export function paintPlateCanvas(doc, name) {
  const A = PLATE_ATLAS;
  return canvasOf(doc, A.w, A.h, (g) => {
    g.clearRect(0, 0, A.w, A.h);
    // one plate into its cell: `pw`, `ph` its width and height in the map's tiles
    const plate = ([cx, cy, cw, ch], pw, ph, paint) => {
      const sx = cw / pw, sy = ch / ph;
      g.save(); g.translate(cx, cy);
      // the bronze, darker toward its edges, with a fine grain along it
      const grd = g.createLinearGradient(0, 0, 0, ch);
      grd.addColorStop(0, '#17110b'); grd.addColorStop(0.5, '#2a1f15'); grd.addColorStop(1, '#130e09');
      g.fillStyle = grd; g.fillRect(0, 0, cw, ch);
      g.globalAlpha = 0.06; g.fillStyle = '#d8b07a';
      for (let y = 3; y < ch; y += 7) g.fillRect(0, y, cw, 1);
      g.globalAlpha = 1;
      paint(sx, sy, cw, ch);
      g.restore();
    };
    // gilt: the light along its top, its face, and the shadow it casts down and right
    const giltFill = (y0, y1) => { const f = g.createLinearGradient(0, y0, 0, y1); f.addColorStop(0, '#fbe7ae'); f.addColorStop(0.45, '#ecc97e'); f.addColorStop(1, '#b4873c'); return f; };
    const giltRect = (x, y, w, h, d) => {
      g.fillStyle = 'rgba(10,6,2,0.85)'; g.fillRect(x + d, y + d, w, h);
      g.fillStyle = 'rgba(255,244,210,0.6)'; g.fillRect(x - d * 0.35, y - d * 0.35, w, h);
      g.fillStyle = giltFill(y, y + h); g.fillRect(x, y, w, h);
    };
    // the size a line is set at to fill x0..x1 by y0..y1, as large as it allows without squeezing
    const fit = (text, bw, bh, k) => {
      g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      let px = bh / 0.7;
      g.font = DECO_FACE(px);
      const m = g.measureText?.(text);
      const cap = m && m.actualBoundingBoxAscent > 0 ? m.actualBoundingBoxAscent / px : 0.7;
      px = Math.min(px, (bh * k) / cap);
      g.font = DECO_FACE(px);
      const w = g.measureText?.(text)?.width || 0;
      if (w > bw * 0.97) { px *= (bw * 0.97) / w; g.font = DECO_FACE(px); }
      return { px, cap };
    };
    // a line of raised gilt letters, centred in its band
    const letters = (text, x0, x1, y0, y1) => {
      const { px, cap } = fit(text, x1 - x0, y1 - y0, 0.84);
      const cx = (x0 + x1) / 2, base = (y0 + y1) / 2 + (cap * px) / 2, d = Math.max(2, px * 0.045);
      g.fillStyle = 'rgba(10,6,2,0.85)'; g.fillText(text, cx + d, base + d * 1.2);
      g.fillStyle = 'rgba(255,244,210,0.6)'; g.fillText(text, cx - d * 0.35, base - d * 0.35);
      g.fillStyle = giltFill(base - cap * px, base); g.fillText(text, cx, base);
    };

    // THE MAIN GATE: GRANDSTAND, where it lets you in. The plate is 0.33 by 0.09 tiles; its double
    // fillet a gilt border 0.0055 in and a fine line 0.0024 wide 0.012 in; the letters 0.141 either
    // side of the middle, from 0.004 inside the fine line at the foot to 0.004 inside it at the top.
    const MP = MAIN_PLATE;
    plate(A.main, 2 * MP.hw, MP.z1 - MP.z0, (sx, sy, cw, ch) => {
      const ft = 0.0055, inn = 0.012, lt = 0.0024, d = 3;
      giltRect(0, 0, cw, ft * sy, d); giltRect(0, ch - ft * sy, cw, ft * sy, d);
      giltRect(0, 0, ft * sx, ch, d); giltRect(cw - ft * sx, 0, ft * sx, ch, d);
      giltRect(inn * sx, inn * sy, cw - 2 * inn * sx, lt * sy, 2); giltRect(inn * sx, ch - inn * sy - lt * sy, cw - 2 * inn * sx, lt * sy, 2);
      giltRect(inn * sx, inn * sy, lt * sx, ch - 2 * inn * sy, 2); giltRect(cw - inn * sx - lt * sx, inn * sy, lt * sx, ch - 2 * inn * sy, 2);
      const Y = (z) => (MP.z1 - z) * sy, X = (du) => cw / 2 + du * sx, hw = MP.hw - 0.024;
      letters('GRANDSTAND', X(-hw), X(hw), Y(MP.z1 - inn - 0.004), Y(MP.z0 + inn + 0.004));
    });
    // THE BLEACHER GATE: BLEACHERS inside a single fillet, on a plate 0.30 by 0.085 tiles
    plate(A.bleach, 0.30, 0.085, (sx, sy, cw, ch) => {
      const ft = 0.005, d = 3;
      giltRect(0, 0, cw, ft * sy, d); giltRect(0, ch - ft * sy, cw, ft * sy, d);
      giltRect(0, 0, ft * sx, ch, d); giltRect(cw - ft * sx, 0, ft * sx, ch, d);
      letters('BLEACHERS', cw / 2 - 0.125 * sx, cw / 2 + 0.125 * sx, 0.016 * sy, ch - 0.016 * sy);
    });
    // THE NAME BAND on each face: the whole run in two cells, the reader's left first, the line set
    // once across both and each cell showing its half. As wide as the run allows inside 0.05 tiles at
    // each end, as the map's is, and its capitals never taller than 0.78 of the band.
    const line = bandLine(name);
    for (const k of ['s', 'n']) {
      const cells = A.band[k], cw = cells[0][2], ch = cells[0][3], W = 2 * cw, len = BAND_RUNS[k][1] - BAND_RUNS[k][0];
      const m = 0.05 * (W / len), { px, cap } = fit(line, W - 2 * m, ch, 0.78);
      const cx = W / 2, base = ch / 2 + (cap * px) / 2, d = Math.max(1.5, cap * px * 0.022);
      cells.forEach(([x, y], i) => {
        g.save(); g.beginPath(); g.rect(x, y, cw, ch); g.clip(); g.translate(x - i * cw, y);
        g.fillStyle = `rgb(${BAND_STONE},${BAND_STONE},${BAND_STONE})`; g.fillRect(i * cw, 0, cw, ch);
        g.fillStyle = CUT.deep; g.fillText(line, cx - d, base - d);
        g.fillStyle = CUT.lip; g.fillText(line, cx + d * 1.25, base + d * 1.2);
        g.fillStyle = CUT.cut; g.fillText(line, cx, base);
        g.restore();
      });
    }
  });
}

// The painted canvases are the same for every park and every mount: made once a document.
const _canvases = new WeakMap();
function sharedCanvases(doc) {
  let c = _canvases.get(doc);
  if (!c) {
    c = {
      grass: noiseCanvas(doc, 512, 3),
      concrete: noiseCanvas(doc, 256, 12, (fine, macro) => { const b = 0.46 + 0.10 * macro + 0.06 * fine; return [b, b * 0.98, b * 0.95]; }),
      dirt: paintInfield(doc), pad: padCanvas(doc), seat: seatCanvas(doc),
    };
    _canvases.set(doc, c);
  }
  return c;
}

// The park's geometry for a venue: built once a venue.
const _parks = new Map();
function parkFor(venue) {
  const key = JSON.stringify(venue || null);
  let p = _parks.get(key);
  if (!p) { p = buildPark(venue); _parks.set(key, p); if (_parks.size > 4) _parks.delete(_parks.keys().next().value); }
  return p;
}

// The park's context on a canvas: the same one every call, so the programs prepareBallpark starts are
// the ones createBallparkRenderer takes.
function contextOf(canvas, opts = {}) {
  try {
    return canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve }) || null;
  } catch { return null; }
}

// ⚠ NEVER BUILD THE PARK ON A COLD COMPILE. The lit shader (LIT_FS) is ~66k characters, and Chrome's
// ANGLE runs it through Direct3D's compiler: about 35 s with an empty shader cache, which the first
// LINK_STATUS query in build() waited out with the page frozen, the theme's tracker with it, at the
// end of Deadball's open. So the view calls this on its canvas first, which starts the park's programs
// compiling (programs.js, with KHR_parallel_shader_compile) and returns `done()`, polled until true,
// and only then createBallparkRenderer. True at once without the extension, as there's nothing to poll.
export function prepareBallpark(canvas, opts = {}) {
  const gl = opts.gl || contextOf(canvas, opts);
  if (!gl) return () => true;   // createBallparkRenderer finds none either, and the view draws in 2-D
  prewarmPrograms(gl, 'park');
  return () => prewarmDone(gl, 'park');
}

// THE WARM-UP: the park's programs compiled in a throwaway context while the game's open is still on
// (tv.js, off the title card's `warm` overlay), so the view's own context finds them in the browser's
// shader cache when the game starts, and the fans baked in a worker (gl/fan-vat.js fanBakeAsync).
// Once per page; nothing waits on it. Resolves true once the programs have compiled, false without
// the extension.
const WARM_POLL_MS = 500, WARM_GIVE_UP_MS = 5 * 60 * 1000;
let warming = null;
export function warmBallpark(doc = globalThis.document) {
  if (!warming) fanBakeAsync();
  return (warming ??= warmThrowaway(() => {
    const canvas = doc?.createElement?.('canvas');
    if (!canvas) return null;
    canvas.width = canvas.height = 1;
    return contextOf(canvas);
  }, 'park', { pollMs: WARM_POLL_MS, giveUpMs: WARM_GIVE_UP_MS }));
}

// ⚠ ON A CONTEXT IT'S HANDED (gl-core.md phase 6, the TV feed). `opts.gl` is another renderer's WebGL2 context (GLASS's):
// the park builds its programs and buffers on that and makes none of its own, and `canvas` may be null. `opts.out`, or
// `api.setOut(t)` later, is a core/target.js target the frame is drawn into instead of the canvas; its size is the
// frame's. With neither, it's the park on its own canvas, as it always was.
export function createBallparkRenderer(canvas, opts = {}) {
  const gl = opts.gl || contextOf(canvas, opts);
  const doc = opts.doc || canvas?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const host = canvas || gl?.canvas;
  let out = opts.out || null;
  const outFbo = () => (out ? out.fbo : null);
  const outW = () => (out ? out.w : canvas.width), outH = () => (out ? out.h : canvas.height);
  if (!gl) return null;
  try { return build(); } catch (err) { console.warn('[ballpark] GLASS 2 park unavailable, drawing in 2-D:', err && err.message); return null; }

  function build() {
    prewarmPrograms(gl, 'park');
    const hdr = createHDRLayer(gl);
    if (!hdr) return null;
    // ⚠ THE SHADOW MAPS ARE NOT OPTIONAL. The lit shader declares four shadow samplers, and WebGL2
    // refuses a draw whose shadow sampler reads a texture with no compare mode, or shares a unit
    // with an ordinary sampler. So the maps always exist (a 1×1 set if a full one won't allocate)
    // and are always bound, and `uSpotN` says how many hold anything this frame.
    const shadows = createSpotShadows(gl) || createSpotShadows(gl, { size: 1 });
    if (!shadows) return null;
    const ssao = createDepthSSAO(gl);
    const bc = createBroadcastPass(gl);
    const prog = (vs, fs) => {
      const p = buildProgram(gl, vs, fs, { shader: (t, log) => 'ballpark shader: ' + log, link: (log) => 'ballpark link: ' + log });
      const u = {};
      return { p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) };
    };
    const LIT = prog(LIT_VS, LIT_FS), CROWD = prog(CROWD_VS, CROWD_FS), CARD = prog(CARD_VS, CARD_FS), SKY = prog(FULL_VS, SKY_FS), FINAL = prog(FULL_VS, FINAL_FS);
    const CURT = prog(CURTAIN_VS, CURTAIN_FRAG), OVER = prog(FULL_VS, OVERLAY_FS);
    const SKLIT = prog(SKIN_VS, LIT_FS), SKD = prog(SKIN_DEPTH_VS, DEPTH_FS), STD = prog(STATIC_DEPTH_VS, DEPTH_FS);
    // the players' ink (SKIN_INK_VS): if it won't build, the players go without the line rather
    // than the park going to 2-D
    let SKINK = null;
    try { SKINK = prog(SKIN_INK_VS, INK_FS); } catch (e) { console.warn('ballpark: no ink on the players', e); }
    const spectacle = createSpectacle(gl, prog);
    const weather = createWeather(gl, prog);
    const cityLights = createCityLights(gl, prog);
    const streets = createStreetLife(gl, prog);
    const birds = createParkBirds(gl, prog);

    // ── textures ──────────────────────────────────────────────────────────────
    const T2 = gl.TEXTURE_2D;
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const maxAniso = aniso ? anisoTop(gl) : 1;
    // A colour texture is sRGB, so sampling it gives linear light; a data texture isn't.
    function texture(src, { srgb = true, repeat = true, premul = false, af = 8 } = {}) {
      const t = gl.createTexture();
      gl.bindTexture(T2, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
      gl.texImage2D(T2, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(T2);
      gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(T2, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(T2, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(T2, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(T2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(af, maxAniso));
      return t;
    }
    const park = parkFor(opts.venue);
    const shared = sharedCanvases(doc);
    const TEX = {
      grass: texture(shared.grass, { srgb: false }),
      dirt: texture(shared.dirt, { repeat: false, premul: true, af: 16 }),
      pad: texture(shared.pad), concrete: texture(shared.concrete), seat: texture(shared.seat),
      ads: texture(adsCanvas(doc, opts.ads)), nums: texture(numsCanvas(doc, park.numbers), { repeat: false }),
      leather: texture(paintLeather(doc)), wood: texture(paintWood(doc), { repeat: false }), mask: texture(paintMask(doc), { repeat: false }),
    };
    // The kit atlas and the monograms are the cast's, painted when it changes. ⚠ The atlas stops
    // its mips at 16 texels a slot, past which neighbouring jerseys would bleed into each other.
    let kits = null;
    TEX.kit = gl.createTexture();
    gl.bindTexture(T2, TEX.kit);
    gl.texStorage2D(T2, 6, gl.SRGB8_ALPHA8, 2048, 2048);
    gl.texParameteri(T2, gl.TEXTURE_MAX_LEVEL, 5);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T2, k, v);
    if (aniso) gl.texParameterf(T2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
    let logoKey = '';
    // The faces: the street figure's atlas of masks (actor-faces.js), plain or the comic look's
    // inked one, from a feed polled every frame (gl/face-atlas.js). Until one is here a neutral
    // texel stands in, plain skin with no features.
    TEX.faces = gl.createTexture();
    gl.bindTexture(T2, TEX.faces);
    gl.texImage2D(T2, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([170, 0, 0, 255]));
    gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(T2, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    // onReady asks the view for a frame (the grandstand's draw), which polls; never upload from it
    // the inked faces always, as every close-up person has them (docs/proposals/hd-figure.md)
    const faceFeed = createFaceAtlasFeed({ ink: true, Img: doc.defaultView && doc.defaultView.Image, onReady: () => { if (!lost) opts.onAsset?.(); } });
    const pollFaces = () => {
      const img = faceFeed.poll();
      if (img) {
        // on the faces' own unit (8), which the frame binds them to anyway
        gl.activeTexture(gl.TEXTURE8);
        gl.bindTexture(T2, TEX.faces);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(T2, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
        gl.texParameteri(T2, gl.TEXTURE_MAX_LEVEL, FACE_ATLAS.maxLevel);
        gl.generateMipmap(T2);
        gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(T2, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T2, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(T2, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
      }
    };
    pollFaces();
    // the scoreboard's lamps, one byte each
    const boardTex = gl.createTexture();
    gl.bindTexture(T2, boardTex);
    gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(T2, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(T2, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T2, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    function setBoard(state) {
      gl.bindTexture(T2, boardTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(T2, 0, gl.R8, BOARD_W, BOARD_H, 0, gl.RED, gl.UNSIGNED_BYTE, boardLamps(state));
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }
    setBoard({});

    // ── geometry, once ────────────────────────────────────────────────────────
    const LIT_ATTRS = [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 3, 32], [4, 1, 44]];
    const upload = (b) => {
      const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, STRIDE, LIT_ATTRS);
      st.write(b.data, b.n * STRIDE);
      return { vao, n: b.n, st };
    };
    const opaque = [...park.opaque].filter(([key]) => key !== 'jumbo').map(([key, b]) => ({ key, ...upload(b) }));
    // the videoboard: its own draw, a picture off a canvas (setJumbo), black until one comes
    const jumboBatch = park.opaque.get('jumbo');
    const jumboDraw = jumboBatch?.n ? { key: 'jumbo', emis: 1.8, ...upload(jumboBatch) } : null;
    TEX.jumbo = gl.createTexture();
    gl.bindTexture(T2, TEX.jumbo);
    gl.texImage2D(T2, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([2, 2, 3, 255]));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T2, k, v);
    // setJumbo(src): a canvas (diamond/jumbo.js JUMBO_W by JUMBO_H) onto the videoboard, mipmapped,
    // since from the plate it's 400 ft off and a few hundred pixels across at most
    function setJumbo(src) {
      if (lost || !src || !(src.width > 0)) return false;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T2, TEX.jumbo);
      gl.texImage2D(T2, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(T2);
      gl.texParameteri(T2, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      return true;
    }
    const translucent = [...park.translucent].map(([key, b]) => ({ key, ...upload(b) }));
    // what burns on its own (the towers' floods, the decks' rows, the beacons, the gates' lanterns and
    // the plates' halo), each at its own strength a frame; and the roof's shells, each drawn where
    // the roof has got to (ballpark-mesh.js shellShift)
    const lampDraws = Object.entries(park.lamps).filter(([, b]) => b.n).map(([kind, b]) => ({ key: 'lamp', kind, emis: 1, ...upload(b) }));
    const shells = park.roof.map((r) => ({ key: 'shell', i: r.i, fixed: r.fixed, ...upload(r.batch) }));
    // the crowd: gl/fan-vat.js's fan, his clips baked into a texture (gl/crowd.js FAN_GLSL poses him),
    // drawn once for the fans who rest sitting, once standing and once cheering, each getting up as
    // his side roars. Each kind's fans are dealt into a seeded order, so a tier that draws fewer (its
    // `crowd`) draws the first of them and thins every stand evenly, rather than emptying the back
    // rows. A final sells every seat and hands out rally towels (setFinal): the same build, from the
    // park built full, with uTowel on.
    // The bake comes from a worker (fanBakeAsync); until it's here every fan is a card.
    const dealt = Object.fromEntries(['sit', 'stand', 'cheer'].map((kind) => [kind, dealFans(park.crowd[kind] || new Float32Array(0), CROWD_STRIDE)]));
    const cardQuad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cardQuad); gl.bufferData(gl.ARRAY_BUFFER, CARD_QUAD, gl.STATIC_DRAW);
    const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    // the two levels on this context, once the bake is here
    const fanGpu = { far: null, near: null, asked: false };
    const fansReady = () => {
      if (fanGpu.far) return true;
      const far = fanBakeReady('far'), near = fanBakeReady('near');
      if (far && near) {
        fanGpu.far = uploadFan(gl, far); fanGpu.near = uploadFan(gl, near);
        for (const list of [homeCrowd, fullCrowd]) if (list) fanVaos(list);
        return true;
      }
      if (!fanGpu.asked) { fanGpu.asked = true; fanBakeAsync(); }
      return false;
    };
    const IS = CROWD_STRIDE * 4;
    // Each kind has three instance buffers the split fills (splitCrowd): the fans drawn at the far
    // level, those big enough on the screen for the near one, and those small enough to be cards.
    const crowdOf = (src, towels) => {
      const list = [];
      const deal = src === park.crowd ? dealt : Object.fromEntries(['sit', 'stand', 'cheer'].map((kind) => [kind, dealFans(src[kind] || new Float32Array(0), CROWD_STRIDE)]));
      for (const [base, kind] of ['sit', 'stand', 'cheer'].entries()) {
        const inst = deal[kind];
        if (!inst.length) continue;
        const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, inst, gl.DYNAMIC_DRAW);
        const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
        const cb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
        const cardVao = gl.createVertexArray();
        gl.bindVertexArray(cardVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, cardQuad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, cb);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, IS, 0); gl.vertexAttribDivisor(3, 1);
        gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, IS, 16); gl.vertexAttribDivisor(4, 1);
        gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 3, gl.FLOAT, false, IS, 32); gl.vertexAttribDivisor(5, 1);
        gl.bindVertexArray(null);
        list.push({ vao: null, nearVao: null, cardVao, base, count: inst.length / CROWD_STRIDE,
          src: inst, ib, nb, cb, figs: 0, near: 0, cards: 0, buffers: [ib, nb, cb] });
      }
      list.towels = towels;
      if (fanGpu.far) fanVaos(list);
      return list;
    };
    function fanVaos(list) {
      for (const d of list) if (!d.vao) { d.vao = fanVao(gl, fanGpu.far, d.ib, IS); d.nearVao = fanVao(gl, fanGpu.near, d.nb, IS); }
    }
    const dropCrowd = (list) => { for (const d of list) { if (d.vao) { gl.deleteVertexArray(d.vao); gl.deleteVertexArray(d.nearVao); } gl.deleteVertexArray(d.cardVao); for (const b of d.buffers) gl.deleteBuffer(b); } };
    // Who is drawn how, worked out again when the camera has moved enough (the split's key: where it
    // is and looks, rounded, its lens, the frame's height, the tier's share of the fans and what's
    // allowed) and at most every CARD_EVERY ms: a fan NEAR_PX device pixels tall or more at the near
    // level, one under CARD_PX as a card (quality.cards), the rest at the far level. Before the bake
    // is here, every fan is a card. A fan's height is FAN_H feet.
    const CARD_PX = 9, CARD_EVERY = 250, FAN_H = 5;
    let splitAt = -Infinity;
    function splitCrowd(list, M, h, share, cards, nearPx, ready) {
      const r = (v, k) => Math.round(v / k);
      const key = [r(M.eye[0], 4), r(M.eye[1], 4), r(M.eye[2], 4), r(M.at[0], 8), r(M.at[1], 8), r(M.at[2], 8), r(M.fov, 0.5), h, share, cards, nearPx, ready, crowdHD.poll(), CROWD_HD.on, CROWD_HD.share, CROWD_HD.max, fanKit.on, seatDrop[0], seatDrop[2], cutKey].join();
      if (list.splitKey === key) return;
      const now = clock();
      if (list.splitKey && list.splitReady === ready && now - splitAt < CARD_EVERY) return;
      splitAt = now; list.splitKey = key; list.splitReady = ready;
      const f = norm3([M.at[0] - M.eye[0], M.at[1] - M.eye[1], M.at[2] - M.eye[2]]), k0 = (h / 2) / Math.tan(M.fov * Math.PI / 360) * FAN_H;
      // every fan's height on the screen first, so the near level goes to the NEAR_MAX biggest
      const total = list.reduce((s, d) => s + d.count, 0);
      if (!list.px || list.px.length < total) list.px = new Float32Array(total);
      let at = 0;
      for (const d of list) {
        const n = Math.round(d.count * share);
        for (let i = 0; i < n; i++) {
          const o = i * CROWD_STRIDE, z = (d.src[o] - M.eye[0]) * f[0] + (d.src[o + 1] - M.eye[1]) * f[1] + (d.src[o + 2] - M.eye[2]) * f[2];
          list.px[at++] = z > 1 && !(cutBoxes.length && inCutBox(d.src[o], d.src[o + 1], d.src[o + 2])) ? k0 / z : 0;
        }
      }
      const cut = nearCut(list.px, at, nearPx);
      // the biggest few, a share of the picture tall or more (crowdHdLine), drawn as ROOM draws people (gl/crowd-hd.js) and left out here;
      // never the seat a viewer sits in (seatFor)
      const hdCands = [];
      if (ready) {
        at = 0;
        const S = CROWD_STRIDE, min = crowdHdLine(h) * CROWD_HD.off, v = M.viewProj, focal = 1 / Math.tan(M.fov * Math.PI / 360);
        for (const d of list) {
          const n = Math.round(d.count * share);
          for (let i = 0; i < n; i++) {
            const px = list.px[at++], o = i * S;
            if (px < min || Math.hypot(d.src[o] - seatDrop[0], d.src[o + 1] - seatDrop[1], d.src[o + 2] - seatDrop[2]) < seatDrop[3]) continue;
            // and some of him in the picture: his chest, give or take 3.5 ft (a man at your shoulder has his head in it)
            const X = d.src[o], Y = d.src[o + 1] + 3, Z = d.src[o + 2], cw = v[3] * X + v[7] * Y + v[11] * Z + v[15], mg = 1 + 3.5 * focal / Math.max(0.1, cw);
            if (!(cw > -3.5) || (cw > 0.1 && (Math.abs((v[0] * X + v[4] * Y + v[8] * Z + v[12]) / cw) > mg || Math.abs((v[1] * X + v[5] * Y + v[9] * Z + v[13]) / cw) > mg))) continue;
            hdCands.push({ src: d.src, o, px, base: d.base, d, i });
          }
        }
      }
      for (const d of list) d.hdMask = null;
      hdCtx.h = h;
      list.hd = crowdHD.pick(hdCands, hdCtx);
      for (const c of list.hd) (c.d.hdMask ??= new Uint8Array(c.d.count))[c.i] = 1;
      at = 0;
      for (const d of list) {
        const n = Math.round(d.count * share), S = CROWD_STRIDE;
        if (!d.figArr) { d.figArr = new Float32Array(d.src.length); d.nearArr = new Float32Array(d.src.length); d.cardArr = new Float32Array(d.src.length); }
        let nf = 0, nn = 0, nc = 0;
        for (let i = 0; i < n; i++) {
          const o = i * S, px = list.px[at++];
          if (d.hdMask && d.hdMask[i]) continue;
          const fan = d.src.subarray(o, o + S);
          if (!ready) { if (cards) d.cardArr.set(fan, nc++ * S); }
          else if (px >= cut) d.nearArr.set(fan, nn++ * S);
          else if (!cards || px >= CARD_PX) d.figArr.set(fan, nf++ * S);
          else d.cardArr.set(fan, nc++ * S);
        }
        if (nf) { gl.bindBuffer(gl.ARRAY_BUFFER, d.ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.figArr, 0, nf * S); }
        if (nn) { gl.bindBuffer(gl.ARRAY_BUFFER, d.nb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.nearArr, 0, nn * S); }
        if (nc) { gl.bindBuffer(gl.ARRAY_BUFFER, d.cb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.cardArr, 0, nc * S); }
        d.figs = nf; d.near = nn; d.cards = nc;
      }
    }
    // a fan this many device pixels tall or more is drawn at the near level: on the top tier
    // (quality.fans 2) anybody the lens brings up close, below it only the man beside you
    const nearPxOf = (q) => ((q.fans ?? 1) >= 2 ? 70 : 150);
    const homeCrowd = crowdOf(park.crowd, !!opts.towels);
    let crowd = homeCrowd, fullCrowd = null;
    // how loud each side's fans are (gl/crowd.js createRoar), the clock their bouncing keeps, and
    // whether they may bounce at all
    const roar = { home: 0, away: 0, t: 0, move: 1 }, roarLag = createRoarLag();
    // the two clubs' colours the fans wear (crowd.js), linear; none until setFanColours
    const fanKit = { home: [0, 0, 0], away: [0, 0, 0], on: 0 };
    // the room's cut (LIGHTS_GLSL inCut), on while a frame draws the room
    let cutOn = 0;
    // ...and the rooms the view is drawn from (`api.cut`): boxes in the field's feet, each { at: [x, y, z] the middle
    // of its front wall on the floor, yaw, w, d, h }, left out of every frame
    const cutA = new Float32Array(CUTS * 4), cutB = new Float32Array(CUTS * 4);
    let cutBoxes = [], cutKey = '';
    const setCut = (list) => {
      cutBoxes = (Array.isArray(list) ? list : []).filter((b) => b && Array.isArray(b.at) && [...b.at, b.yaw, b.w, b.d, b.h].every(Number.isFinite)).slice(0, CUTS);
      cutKey = JSON.stringify(cutBoxes);
    };
    const cutUniforms = (Prog, on = cutOn) => {
      const L = room?.L, boxes = cutBoxes.length ? cutBoxes : L && on ? [{ at: [L.at[0], L.floor, L.at[2]], yaw: L.yaw, w: L.w, d: L.d, h: L.h }] : [];
      cutA.fill(0); cutB.fill(-9);
      boxes.forEach((b, i) => { cutA.set([b.at[0], b.at[1], b.at[2], Math.sin(b.yaw)], i * 4); cutB.set([b.w / 2, b.d, b.h, Math.cos(b.yaw)], i * 4); });
      gl.uniform4fv(Prog.u('uCutA'), cutA); gl.uniform4fv(Prog.u('uCutB'), cutB);
    };
    // whether a point stands in one of `api.cut`'s boxes, as the shader has it: a fan close enough for the close-up
    // figure is drawn by another renderer, which doesn't cut
    const inCutBox = (x, y, z) => cutBoxes.some((b) => {
      const qx = x - b.at[0], qz = z - b.at[2], s = Math.sin(b.yaw), c = Math.cos(b.yaw), u = -qx * c + qz * s, v = -(qx * s + qz * c), h = y - b.at[1];
      return Math.abs(u) < b.w / 2 + 0.3 && v > 0.05 && v < b.d + 0.3 && h > -4 && h < b.h + 0.3;
    });
    const fanUniforms = (Prog) => { gl.uniform3fv(Prog.u('uFanHome'), fanKit.home); gl.uniform3fv(Prog.u('uFanAway'), fanKit.away); gl.uniform1f(Prog.u('uFanKit'), fanKit.on); };
    // Where the fans look (gl/crowd.js uLook): the ball while there is one, eased toward it over
    // about half a second so a throw turns the stands rather than snapping them, and the mound
    // with less hold on them when there isn't. Eased on the clock the crowd is drawn at; a jump in
    // it starts the look over.
    const crowdLook = { x: 0, z: 60, w: 0.35, t: null };
    function lookAtPlay(t) {
      const want = ballAt ? { x: ballAt[0], z: ballAt[2], w: 1 } : { x: 0, z: 60, w: 0.35 };
      const dt = crowdLook.t == null ? Infinity : t - crowdLook.t;
      const k = !(dt >= 0) || dt > 1 ? 1 : 1 - Math.exp(-dt * 4);
      crowdLook.x += (want.x - crowdLook.x) * k; crowdLook.z += (want.z - crowdLook.z) * k; crowdLook.w += (want.w - crowdLook.w) * k;
      crowdLook.t = t;
    }
    // where every fan sits, which way he faces and the pose he rests in (0 sit, 1 stand, 2 cheer),
    // for the camera flashes in the crowd at night (gl/crowd.js flashesAt): a small hard point of
    // light in front of his face, seated or up as the roar has him, never for a viewer who's asked
    // for less motion, and drawn with the city's lights
    const seats = (() => {
      const out = [];
      ['sit', 'stand', 'cheer'].forEach((kind, base) => { const a = dealt[kind]; for (let i = 0; i < a.length; i += CROWD_STRIDE) out.push(a[i], a[i + 1], a[i + 2], a[i + 3], base); });
      return new Float32Array(out);
    })();
    // the fans drawn at the tier's share, and the seat of the i-th of them. A final's a sell-out
    // on every tier (setFinal): the Curtain Call is the one night the house has to look full.
    const crowdShare = () => (final ? 1 : Math.max(0, Math.min(1, api.quality.crowd ?? 1)));
    const seatOf = (i, share) => {
      let first = 0;
      for (const d of crowd) {
        const n = Math.round(d.count * share);
        if (i < n) return first + i;
        i -= n; first += d.count;
      }
      return -1;
    };
    const FACE_Y = [3.8, 5.4];
    // A SEAT IN THE STANDS (stands.js): the viewer takes a fan's place. seatFor(eye) finds the fan
    // nearest the eye the ticket gave who has a fan either side of him in his row (the rows are
    // patchy), empties his seat, and hands back the eye where a seated man's face is (FACE_Y[0]
    // over the seat, a touch toward the field), so the two either side are at your shoulder;
    // seatFor(null) gives the seat back.
    let seatDrop = [0, -1e5, 0, 0];
    const seatFor = (eye) => {
      seatDrop = [0, -1e5, 0, 0];
      if (!eye) return null;
      const near = [];
      for (let o = 0; o < seats.length; o += 5) {
        const d = Math.hypot(seats[o] - eye[0], seats[o + 1] + FACE_Y[0] - eye[1], seats[o + 2] - eye[2]);
        if (d < 40) near.push([d, o]);
      }
      near.sort((p, q) => p[0] - q[0]);
      // a fan beside o in his row, on side sd of him (+1 or -1 across his facing)
      const beside = (o, sd) => {
        const rx = Math.cos(seats[o + 3]), rz = -Math.sin(seats[o + 3]);
        return near.some(([, p]) => {
          if (p === o || Math.abs(seats[p + 1] - seats[o + 1]) > 0.5) return false;
          const dx = seats[p] - seats[o], dz = seats[p + 2] - seats[o + 2], along = (dx * rx + dz * rz) * sd;
          // up to 3.6 ft: the Diamond Club's armchairs are 3.1 apart (ballpark-mesh.js CLUB_LOOK.pitch)
          return along > 1 && along < 3.6 && Math.abs(dx * rz - dz * rx) < 0.8;
        });
      };
      // the ticket's own row first (a seated face at the eye's height, within half a riser), so the
      // Diamond Club's front row stays the front row and never drifts back a row or into the bowl
      const inRow = ([, o]) => Math.abs(seats[o + 1] + FACE_Y[0] - eye[1]) < 0.5;
      const pick = near.find((n) => inRow(n) && beside(n[1], 1) && beside(n[1], -1)) || near.find(inRow)
        || near.find(([, o]) => beside(o, 1) && beside(o, -1)) || near[0];
      if (!pick) return eye;
      const o = pick[1], x = seats[o], y = seats[o + 1], z = seats[o + 2], face = seats[o + 3];
      seatDrop = [x, y, z, 0.5];
      return [x + Math.sin(face) * 0.25, y + FACE_Y[0], z + Math.cos(face) * 0.25];
    };
    const flashBuf = new Float32Array(LIGHT_STRIDE.pts * 4);
    function flashPoints() {
      if (empty || !roar.move || !(look.lights > 0.3) || api.quality.flashes === false) return 0;
      const loud = Math.max(roar.home, roar.away), up = Math.min(1, Math.max(0, (loud - 0.4) / 0.4)), share = crowdShare();
      const drawn = crowd.reduce((n, d) => n + Math.round(d.count * share), 0);
      let k = 0;
      for (const f of flashesAt(roar.t, loud, drawn)) {
        if (k >= 4) break;
        const s = seatOf(f.i, share);
        if (s < 0) continue;
        const o = s * 5, face = seats[o + 3], g = Math.exp(-f.age / 0.035), y = FACE_Y[0] + (FACE_Y[1] - FACE_Y[0]) * Math.max(Math.min(1, seats[o + 4]), up);
        flashBuf.set([seats[o] + Math.sin(face) * 0.7, seats[o + 1] + y, seats[o + 2] + Math.cos(face) * 0.7, 0.35, g, g, 1.1 * g, 1, 1, 0, 0, 0], k * LIGHT_STRIDE.pts);
        k++;
      }
      return k;
    }
    const emptyVao = gl.createVertexArray();

    // ── the players ───────────────────────────────────────────────────────────
    // A body per player, built once in the rig's bind pose (ballplayer-mesh.js buildBody) and
    // skinned on the GPU (gl/skin.js) into whatever pose the cast gives him. Bodies are keyed by who
    // a player is and what he wears (cast.js bodyKey), not where he stands, so a runner keeps his
    // body round the bases. Each one's pose goes into the palette's row for his kit slot, his
    // jersey's cell and face come from the same slot, and the heads' faces go into four uniform
    // arrays by slot. Bodies are built a few a frame (pump).
    const palette = createBonePalette(gl, 28);
    if (!palette) return null;
    const bodies = new Map();        // bodyKey → { batches: [{ key, vao, buf, n }] }
    let members = [];                // the cast now: [{ key, slot }]
    let empty = false;               // setEmpty(true): no game on, the park drawn without players or fans
    const roles = new Map();         // and each slot's role (cast.js), for whose knees a pitch dirties
    let queue = [];
    // the comic look's hi-def near level: whether the bodies are built with it, the last cast's bodies
    // by key, and the near levels waiting to be rebuilt after a flip (rebuildNear)
    let bodyHd = false, lastWant = null, hdQueue = [];
    const HA = new Float32Array(28 * 4), HB = new Float32Array(28 * 4), HC = new Float32Array(28 * 4), HD = new Float32Array(28 * 4);
    const SKIN_ATTRS = [...LIT_ATTRS];
    function uploadSkin(b) {
      const vao = gl.createVertexArray(), buf = gl.createBuffer(), S = SKIN_STRIDE * 4;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(b.data.buffer, 0, b.n * S), gl.STATIC_DRAW);
      for (const [l, n, off] of SKIN_ATTRS) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, S, off); }
      gl.enableVertexAttribArray(5); gl.vertexAttribIPointer(5, 4, gl.UNSIGNED_BYTE, S, STRIDE * 4);
      gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 4, gl.UNSIGNED_BYTE, true, S, STRIDE * 4 + 4);
      gl.bindVertexArray(null);
      return { vao, buf, n: b.n };
    }
    const dropBody = (body) => { for (const lv of [...(body.levels || [body.batches]), ...(body.gear || [])]) for (const b of lv) { gl.deleteVertexArray(b.vao); gl.deleteBuffer(b.buf); } };
    // the close-up figure for anyone whose figure is ready (ballpark-figures.js), behind PARK_FIGURES.on
    const figs = createBallparkFigures(gl);
    // the fans biggest in the picture as the close-up figure (gl/crowd-hd.js), on the players' figure layer:
    // what they wear, as CROWD_VS dresses them, for the split's pick
    const crowdHD = createCrowdHD('park', () => figs.layer());
    const hdCtx = { dress: parkDress(fanKit) };
    // the bind frames by height and build (diamond/cast.js buildOf), as each body was built in
    const binds = new Map();
    const bindOf = (scale, build) => {
      const k = `${scale}|${build?.sh ?? 1}|${build?.girth ?? 0}`;
      let b = binds.get(k);
      if (!b) binds.set(k, (b = bindFrames(scale, build)));
      return b;
    };
    const frames = new Float32Array(BONES.length * FRAME_FLOATS), skinBuf = new Float32Array(BONES.length * 12);
    // A pose into a slot's row of the palette: a pose table entry with `at`, `yaw` and `scale`,
    // solved in the build of whoever's in the slot (`builds`, from the cast), so his shoulders and
    // the hull his arms keep off are his body's. Its joints are kept by slot for a drag mat's ropes
    // (setMats).
    const joints = new Map(), builds = new Map(), gloves = new Map();
    function setPose(slot, pose) {
      const build = pose.build || builds.get(slot) || null;
      const sol = solvePose(build ? { ...pose, build } : pose);
      joints.set(slot, sol.J);
      const bind = bindOf(pose.scale || 1, build), rows = skinRows(boneFrames(sol, frames), bind, skinBuf), gs = gloves.get(slot);
      // his glove's top on the fist bone, turned open or shut (diamond/glove-flex.js), unless that hand is on a bat
      if (gs && !sol.J['grip' + gs]) flexGloveRows(rows, bind, gs, pose.glove ?? GLOVE_REST, pose.scale || 1);
      palette.write(slot, rows);
      figs.pose(slot, sol, frames, gs && pose.glove != null ? { ...(pose.hands || {}), gloveOpen: pose.glove } : pose.hands || null);
    }
    // where the cast stands each man, by slot, for `idle`
    const rests = new Map();
    // Everyone nobody's posed this frame (`posed`, a Set of slots) breathes where the cast stands
    // him (diamond/anim.js breathe), so a stretch of the call that describes nothing leaves nobody
    // frozen.
    function idle(t, posed) {
      for (const [slot, rest] of rests) if (!posed.has(slot)) setPose(slot, breathe(rest, t, slot));
    }
    // The kits for a cast into the atlas, and whatever changed up to the texture. Inked when the
    // comic look is on (diamond/kits.js); `kitCast` keeps the last cast so a flip of the look
    // repaints it (render).
    let kitCast = null, kitInk = false;
    function paintKits(cast, teams) {
      kitCast = { cast, teams }; kitInk = comicOn();
      const res = paintKitAtlas(doc, cast, teams, kits, { ink: kitInk });
      kits = res.canvas;
      gl.bindTexture(T2, TEX.kit);
      if (res.dirty.length) {
        for (const [x, y, w, h] of res.dirty) {
          const sub = doc.createElement('canvas'); sub.width = w; sub.height = h;
          sub.getContext('2d').drawImage(kits, x, y, w, h, 0, 0, w, h);
          gl.texSubImage2D(T2, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, sub);
        }
        gl.generateMipmap(T2);
      }
    }
    function setCast(cast, teams) {
      rests.clear();
      // the kits for whoever's new, and each side's monogram
      paintKits(cast, teams);
      // what each side wears (its club's kit, or the house kit): the caps' badges and the bodies'
      // colours follow it, so a club's kit arriving mid-game repaints and rebuilds its side
      const wear = kitsFor(teams);
      const lk = `${teams?.home}|${teams?.away}|${wear.home.sig}|${wear.away.sig}|${crestPicsIn()}`;
      if (lk !== logoKey) {
        logoKey = lk;
        if (TEX.logo) gl.deleteTexture(TEX.logo);
        TEX.logo = texture(paintLogos(doc, teams), { repeat: false });
      }
      const kitOf = (c) => (c.look.role === 'ump' || c.look.role === 'crew' ? null : wear[c.look.side === 'away' ? 'away' : 'home']);
      const keyOf = (c) => { const k = kitOf(c); return k ? `${bodyKey(c)}|${k.sig}` : bodyKey(c); };
      // who stays, who goes, who's to be built
      const want = new Map(cast.map((c) => [keyOf(c), { ...c, kit: kitOf(c) }]));
      // built hi-def at the near level while the comic look is on; a flip rebuilds that level (render)
      bodyHd = comicOn(); lastWant = want; hdQueue = [];
      figs.setCast([...want.values()]);
      for (const [k, body] of bodies) if (!want.has(k)) { dropBody(body); bodies.delete(k); }
      queue = [...want].filter(([k]) => !bodies.has(k));
      members = cast.map((c) => ({ key: keyOf(c), slot: c.look.slot }));
      roles.clear(); for (const c of cast) roles.set(c.look.slot, c.look.role);
      // the First Generation men on the field, for their lights (gen1Fx)
      gen1Slots = cast.filter((c) => c.look.role !== 'ump' && c.look.role !== 'crew' && gen1Of(c.look.id)).map((c) => ({ slot: c.look.slot, g: gen1Of(c.look.id) }));
      builds.clear(); for (const c of cast) builds.set(c.look.slot, rigBuildOf(c.look));
      HA.fill(0); HB.fill(0); HC.fill(0); HD.fill(0);
      for (const c of cast) {
        const look = lookOf({ ...c.look });
        gloves.set(c.look.slot, look.glove && !look.helmet ? look.glove : null);
        const f = faceFor(look), i = c.look.slot * 4;
        HA.set([...f.skin, f.facial], i); HB.set([...f.hair, f.style], i); HC.set([...f.iris, f.eyeBlack], i); HD.set([...f.lip, f.seed], i);
        // each where the cast stands him, until something moves him
        const rest = Object.assign(scalePose(c.mirror ? mirrorPose(POSES[c.pose]()) : POSES[c.pose](), c.scale), { at: c.at, yaw: c.yaw, scale: c.scale });
        rests.set(c.look.slot, rest);
        setPose(c.look.slot, rest);
      }
      refreshCasters();
      return queue.length;
    }
    // Builds queued bodies for up to `budget` ms. Returns how many are still to build. Each body is
    // built at every level of detail (ballplayer-mesh.js createPlayerSet `lod`), the coarsest
    // first, so a man is on the field as soon as his far level is up.
    // One level of one man's body, built and uploaded. The near level is hi-def while the comic
    // look is on (ballplayer-mesh.js createPlayerSet `hd`).
    // `part` 'gear' builds only what he wears over the close-up figure (ballpark-figures.js)
    function buildLevel(c, lod, part = null) {
      const look = lookOf({ ...c.look, scale: c.scale, ...(c.kit ? { kit: c.kit } : {}), ...(part ? { part } : {}) });
      const G = createPlayerSet({ skin: true, lod, hd: bodyHd });
      buildBody(G, look);
      return [...G.batches].map(([k, b]) => ({ key: k, ...uploadSkin(b) }));
    }
    function pump(budget = 12) {
      const t0 = performance.now();
      while (queue.length && performance.now() - t0 < budget) {
        const [key, c] = queue.shift();
        const levels = [], gear = [];
        for (let lod = PLAYER_LODS - 1; lod >= 0; lod--) levels[lod] = buildLevel(c, lod);
        // his gear alone, for when he's drawn as the close-up figure: built while the switch is on
        if (PARK_FIGURES.on) for (let lod = PLAYER_LODS - 1; lod >= 0; lod--) gear[lod] = buildLevel(c, lod, 'gear');
        bodies.set(key, { batches: levels[0], levels, gear: gear.length ? gear : null, c });
      }
      // the switch turned on since a body was built: its gear, a body or two a frame
      if (PARK_FIGURES.on) for (const [, body] of bodies) {
        if (body.gear || !body.c || performance.now() - t0 >= budget) continue;
        const gear = [];
        for (let lod = PLAYER_LODS - 1; lod >= 0; lod--) gear[lod] = buildLevel(body.c, lod, 'gear');
        body.gear = gear;
      }
      refreshCasters();
      return queue.length;
    }
    // The comic look flipped: the near level of every built body again, a few ms a frame inside
    // render rather than through pump, because the grandstand holds its picture while pump has
    // work. Each man keeps his old near level until his new one is up.
    function rebuildNear(budget) {
      const t0 = performance.now();
      while (hdQueue.length && performance.now() - t0 < budget) {
        const [key, c] = hdQueue.shift(), body = bodies.get(key);
        if (!body || !body.levels) continue;
        const old = body.levels[0];
        body.levels[0] = body.batches = buildLevel(c, 0);
        for (const b of old) { gl.deleteVertexArray(b.vao); gl.deleteBuffer(b.buf); }
      }
    }
    // what casts the towers' shadows: each player with his body, in his row of the palette, at his
    // middle level (a shadow's edge is soft; the full level's 14,000 triangles four times over were
    // most of the shadow pass)
    function refreshCasters() {
      api.casters = members.filter((m) => bodies.has(m.key)).map((m) => { const b = bodies.get(m.key); return { slot: m.slot, batches: b.levels?.[1] || b.batches, gear: b.gear?.[1] || null }; });
    }
    // Which level a man is drawn at this frame (quality.detail 2, or 1 for a level coarser
    // throughout): by how tall he stands on the screen, his pelvis and a point six feet over it
    // through the shot's matrix. Full detail from LOD_PX[0] pixels tall, the middle level from
    // LOD_PX[1].
    const LOD_PX = [110, 40];
    function lodOf(slot, VP, h, detail) {
      const J = joints.get(slot), p = J?.pelvis;
      if (!p) return 0;
      const y = (x, yy, z) => { const w = VP[3] * x + VP[7] * yy + VP[11] * z + VP[15]; return w > 1e-3 ? (VP[1] * x + VP[5] * yy + VP[9] * z + VP[13]) / w : null; };
      const a = y(p[0], p[1] - 3, p[2]), b = y(p[0], p[1] + 3, p[2]);
      if (a == null || b == null) return 0;
      const px = Math.abs(b - a) * h / 2;
      const lv = px >= LOD_PX[0] ? 0 : px >= LOD_PX[1] ? 1 : 2;
      return Math.min(PLAYER_LODS - 1, lv + (detail === 1 ? 1 : 0));
    }

    // ── the city round the park, and the park's name over its gate ─────────────
    // From the league's venue (venue.js): the content's site and art direction and the server's
    // skyline. The set is composed round this park's own outline (client/shared/city-set.js) and
    // built once (gl/cityscape.js), then each frame only draws it. A new venue replaces it.
    let city = null, cityVenue = null, streetCam = null;
    TEX.sign = null;
    function setVenue(v) {
      if (lost || !v || v === cityVenue) return city?.stats || null;
      cityVenue = v;
      relook();
      dropCity();
      if (v.site && v.skyline) {
        const art = v.city || null;
        // composed as diamond/streets.js has it, keeping tall things clear of the street camera
        const set = venueSet({ site: v.site, skyline: v.skyline, outline: park.outline, art });
        const c = buildCityscape(set, { art, outline: park.outline });
        city = {
          opaque: [...c.opaque].map(([key, b]) => ({ key, ...upload(b) })),
          glow: [...c.glow].map(([key, b]) => ({ key, ...upload(b) })),
          curtain: uploadCurtain(c.curtain, set.T),
          stats: { ...c.stats, placed: set.placed.length, unplaced: set.unplaced.length, bearing: set.bearing.median },
        };
        cityLights.set(c.lights);
        // the cars and the people on the streets round it, and the camera on the crossing outside
        // the main gate
        const life = streetLife(set, park.outline);
        streets.set(life);
        streetCam = streetShot(set);
        city.stats.streets = life.stats;
      }
      paintPlates(v.name);
      return city?.stats || null;
    }
    function dropCity() {
      if (!city) return;
      for (const d of [...city.opaque, ...city.glow]) { gl.deleteVertexArray(d.vao); gl.deleteBuffer(d.st.buf); }
      if (city.curtain) { gl.deleteVertexArray(city.curtain.vao); gl.deleteBuffer(city.curtain.st.buf); }
      cityLights.set(null);
      streets.set(null);
      streetCam = null;
      city = null;
    }
    // The Curtain's walls cut into panels a tile long, as the flight sim draws it a tile at a time,
    // so its rain streaks fall as densely.
    function uploadCurtain(walls, tile) {
      if (!walls.length) return null;
      const out = [];
      const put = (p, y, u, v) => out.push(p[0], y, p[2], u, v, NIGHT.curtain, 0);
      for (const { a, b, h } of walls) {
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(L / tile));
        for (let k = 0; k < n; k++) {
          const p = [a[0] + (b[0] - a[0]) * k / n, 0, a[2] + (b[2] - a[2]) * k / n], q = [a[0] + (b[0] - a[0]) * (k + 1) / n, 0, a[2] + (b[2] - a[2]) * (k + 1) / n];
          put(p, h, 0, 0); put(q, h, 1, 0); put(q, -0.35, 1, 1); put(p, h, 0, 0); put(q, -0.35, 1, 1); put(p, -0.35, 0, 1);
        }
      }
      const vao = gl.createVertexArray(), st = makeVertexStream(gl, vao, 7, [[0, 3, 0], [1, 2, 12], [2, 1, 20], [3, 1, 24]]);
      st.write(new Float32Array(out), out.length);
      return { vao, st, n: out.length / 7 };
    }
    // The name plates over the gates (paintPlateCanvas), in the deco hand once it has loaded.
    let plateAsk = 0;
    function paintPlates(name) {
      if (TEX.sign) { gl.deleteTexture(TEX.sign); TEX.sign = null; }
      TEX.sign = texture(paintPlateCanvas(doc, name), { repeat: false, af: 16 });
      const ask = ++plateAsk;
      loadDecoFace(doc).then((ok) => {
        if (!ok || lost || ask !== plateAsk || !TEX.sign) return;
        gl.deleteTexture(TEX.sign);
        TEX.sign = texture(paintPlateCanvas(doc, name), { repeat: false, af: 16 });
        opts.onAsset?.();
      });
    }
    const signDraw = { key: 'sign', ...upload(park.sign) };
    paintPlates(opts.venue?.name);

    // ── the ball ──────────────────────────────────────────────────────────────
    // Where the director's world has it (diamond/world.js), or nowhere. A sphere a little over its
    // real size, so a pitch reads on a 400-pixel screen, rewritten into one stream when it moves.
    // `back` is where it was a shutter's time before (the view's BALL_SHUTTER), so a ball going
    // fast is drawn drawn out along its way behind it, as a camera's shutter smears it.
    const BALL_DRAWN = BALL_R * 1.4;
    const ballBatch = createBatch(256), ballDraw = { key: 'ball', ...upload(createBatch(1)) };
    let ballAt = null;
    // The ball's spin: backspin about the way across its flight at BALL_SPIN turns a second of the
    // world's clock (so a slow replay turns it slowly), the axis held while it's still. Each vertex
    // carries, as its colour, where on the leather it is with the spin taken back out, and the
    // shader draws the seams there (LIT_FS, MAT.BALL); turning a few degrees a frame at 60 frames a
    // second, it reads as a turning ball rather than a flicker.
    const BALL_SPIN = 4;
    let spinAxis = [1, 0, 0];
    function ballSphere(b, centre, ax, r, ang) {
      const k = spinAxis, c = Math.cos(-ang), s = Math.sin(-ang);
      const unspin = (u) => {
        const d = k[0] * u[0] + k[1] * u[1] + k[2] * u[2], x = [k[1] * u[2] - k[2] * u[1], k[2] * u[0] - k[0] * u[2], k[0] * u[1] - k[1] * u[0]];
        return [0, 1, 2].map((i) => u[i] * c + x[i] * s + k[i] * d * (1 - c));
      };
      const rows = 10, cols = 16, P = (i, j) => { const th = i / (rows - 1) * Math.PI, ph = j / cols * Math.PI * 2; return [Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph)]; };
      const at = (u) => [0, 1, 2].map((i) => centre[i] + ax[0][i] * u[0] * r[0] + ax[1][i] * u[1] * r[1] + ax[2][i] * u[2] * r[2]);
      for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) {
        const q = [P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)];
        // the ball's own frame is the park's; the axes only stretch it along its flight
        const wv = q.map((u) => [0, 1, 2].map((i) => ax[0][i] * u[0] + ax[1][i] * u[1] + ax[2][i] * u[2]));
        const v = q.map((u, n) => ({ p: at(u), n: wv[n], c: unspin(wv[n]) }));
        for (const t of [[0, 1, 2], [0, 2, 3]]) for (const n of t) vtx(b, v[n].p, v[n].n, [0, 0], v[n].c, MAT.BALL);
      }
    }
    // Drawn a little over its real size only while it's small on the screen: BALL_DRAWN at BALL_PX[0]
    // pixels across or fewer, its true size from BALL_PX[1] up (the grip shot, a close-up in the Pose
    // Lab), where 1.4 times a ball stood out of a pitcher's fingers and through his glove. The renderer
    // sets the size each frame from its shot (`ballSize`) and rebuilds the ball when it changes.
    const BALL_PX = [8, 24];
    let ballBack = null, ballR = BALL_DRAWN;
    function ballSize(M, h) {
      if (!ballAt) return;
      const far = Math.hypot(ballAt[0] - M.eye[0], ballAt[1] - M.eye[1], ballAt[2] - M.eye[2]);
      const px = far > 1e-3 ? (2 * BALL_R) / (far * Math.tan(M.fov * Math.PI / 360)) * (h / 2) : Infinity;
      const k = Math.min(1, Math.max(0, (px - BALL_PX[0]) / (BALL_PX[1] - BALL_PX[0])));
      const r = BALL_DRAWN + (BALL_R - BALL_DRAWN) * k;
      if (Math.abs(r - ballR) > BALL_R * 0.01) { ballR = r; buildBall(); }
    }
    function setBall(p, back = null, grip = null) {
      ballAt = p && p.every(Number.isFinite) ? p.slice() : null;
      ballBack = back && back.every(Number.isFinite) ? back.slice() : null;
      figs.setBall(ballAt, grip);
      trailPush();
      buildBall();
    }
    function buildBall() {
      if (!ballAt) return;
      const back = ballBack, BALL_DRAWN = ballR;
      ballBatch.n = 0;
      const d = back ? [ballAt[0] - back[0], ballAt[1] - back[1], ballAt[2] - back[2]] : null, L = d ? Math.hypot(d[0], d[1], d[2]) : 0;
      if (L > 1e-4) {
        // backspin: about the way across its flight, level with the ground
        const ax = [d[2], 0, -d[0]], al = Math.hypot(ax[0], ax[2]);
        if (al > 1e-4) spinAxis = [ax[0] / al, 0, ax[2] / al];
      }
      const ang = worldT * BALL_SPIN * Math.PI * 2;
      if (L > BALL_DRAWN * 0.5 && L < 12) {
        // an ellipsoid from where it was to where it is, its long axis along the way
        const f = d.map((v) => v / L), up = Math.abs(f[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const a = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]], al = Math.hypot(a[0], a[1], a[2]);
        const s = a.map((v) => v / al), b = [f[1] * s[2] - f[2] * s[1], f[2] * s[0] - f[0] * s[2], f[0] * s[1] - f[1] * s[0]];
        const mid = [ballAt[0] - d[0] / 2, ballAt[1] - d[1] / 2, ballAt[2] - d[2] / 2];
        ballSphere(ballBatch, mid, [f, s, b], [BALL_DRAWN + L / 2, BALL_DRAWN, BALL_DRAWN], ang);
      } else ballSphere(ballBatch, ballAt, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [BALL_DRAWN, BALL_DRAWN, BALL_DRAWN], ang);
      ballDraw.st.write(ballBatch.data, ballBatch.n * STRIDE);
      ballDraw.n = ballBatch.n;
    }

    // The ball's tail and its glow, light added over the frame (MAT.EMISSIVE, the additive pass).
    // The tail is a ribbon turned to the camera through where the ball has been over the last
    // TAIL_S of the world's clock, thinning and fading toward its end, and lit only as fast as the
    // ball was going there, so a pitch, a throw and a hit all streak and a ball in a hand doesn't.
    // The glow is a soft disc round the ball for following it (Ball Glow, ballGlowOn), off with
    // the setting. A jump, a clock going backward or no ball starts the tail over.
    const TAIL_S = 0.22, TAIL_C = [0.95, 0.9, 0.75], TAIL_I = 0.55, TAIL_V = [35, 90];
    const GLOW_R = BALL_DRAWN * 4.5, GLOW_C = [1, 0.92, 0.72], GLOW_I = 0.28;
    const trail = [];
    const fxBatch = createBatch(256), fxDraw = { key: 'ballfx', ...upload(createBatch(1)) };
    function trailPush() {
      if (!ballAt) { trail.length = 0; return; }
      const last = trail[trail.length - 1];
      if (last && (worldT < last.t || Math.hypot(ballAt[0] - last.p[0], ballAt[1] - last.p[1], ballAt[2] - last.p[2]) > 40)) trail.length = 0;
      if (last && trail.length && worldT === last.t) last.p = ballAt.slice();
      else trail.push({ p: ballAt.slice(), t: worldT });
      while (trail.length > 2 && trail[1].t < worldT - TAIL_S) trail.shift();
    }
    const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
    function ballFx(eye, glow) {
      if (!ballAt) return null;
      fxBatch.n = 0;
      const N = [0, 1, 0], UV = [0, 0], E = MAT.EMISSIVE;
      // the tail: each point's width and light by its age and the ball's speed through it
      const pts = trail.map((s, i) => {
        const nx = trail[Math.min(i + 1, trail.length - 1)], pv = trail[Math.max(i - 1, 0)];
        const dt = nx.t - pv.t, v = dt > 1e-4 ? Math.hypot(...sub3(nx.p, pv.p)) / dt : 0;
        const age = Math.min(1, Math.max(0, (worldT - s.t) / TAIL_S)), fade = 1 - age;
        const fast = Math.min(1, Math.max(0, (v - TAIL_V[0]) / (TAIL_V[1] - TAIL_V[0])));
        const dir = unit3(sub3(nx.p, pv.p)), side = dir && unit3(cross3(dir, sub3(eye, s.p)));
        return { p: s.p, side, w: BALL_DRAWN * (0.15 + 0.85 * fade), k: TAIL_I * fade * fade * fast };
      });
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        if (!a.side || !b.side || a.k + b.k < 1e-3) continue;
        const ca = TAIL_C.map((c) => c * a.k), cb = TAIL_C.map((c) => c * b.k);
        const q = [
          [a.p.map((v, j) => v + a.side[j] * a.w), ca], [a.p.map((v, j) => v - a.side[j] * a.w), ca],
          [b.p.map((v, j) => v - b.side[j] * b.w), cb], [b.p.map((v, j) => v + b.side[j] * b.w), cb],
        ];
        for (const n of [0, 1, 2, 0, 2, 3]) vtx(fxBatch, q[n][0], N, UV, q[n][1], E);
      }
      // the glow: a disc facing the eye, bright at the ball and nothing at its rim
      const view = glow && unit3(sub3(ballAt, eye));
      if (view) {
        const r = unit3(cross3(view, Math.abs(view[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0])), u = cross3(r, view);
        const C = GLOW_C.map((c) => c * GLOW_I), O = [0, 0, 0], SEG = 16;
        const rim = (k) => { const a = k / SEG * Math.PI * 2, c = Math.cos(a) * GLOW_R, s = Math.sin(a) * GLOW_R; return ballAt.map((v, j) => v + r[j] * c + u[j] * s); };
        for (let k = 0; k < SEG; k++) { vtx(fxBatch, ballAt, N, UV, C, E); vtx(fxBatch, rim(k), N, UV, O, E); vtx(fxBatch, rim(k + 1), N, UV, O, E); }
      }
      if (!fxBatch.n) return null;
      fxDraw.st.write(fxBatch.data, fxBatch.n * STRIDE);
      fxDraw.n = fxBatch.n;
      return fxDraw;
    }

    // ── the First Generation's lights ─────────────────────────────────────────────
    // Light added over the frame round each First Generation man on the field (client/shared/
    // deadball-gen1.js), on his joints as the rig poses him this frame, in his order's glow:
    //   · Ascendant: a ring of motes turning round his head and a scan line sweeping down him;
    //   · Long Watch: amber motes drifting up off him and slow rings spreading on the ground at his feet;
    //   · Wildblood: embers flying up off his shoulders, and a red streak behind him when he runs flat out;
    //   · Null: grey-white shards that blink in and out round him a few times a second, and a scan line
    //     that jumps about his head.
    // Everything is a quad turned to the eye, lit by its colour (MAT.EMISSIVE in the additive pass),
    // and worked out from the world's clock and the man's slot, so a replay draws the same lights.
    let gen1Slots = [];
    const g1Batch = createBatch(1024), g1Draw = { key: 'gen1fx', ...upload(createBatch(1)) };
    const g1Glow = new Map(), g1Trail = new Map();
    const glowOf = (o) => { let c = g1Glow.get(o); if (!c) g1Glow.set(o, (c = hexLin(GEN1_ORDERS[o].glow))); return c; };
    const hash1 = (a, b) => { let h = Math.imul(a ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; return ((Math.imul(h, 0x27d4eb2f) ^ (h >>> 13)) >>> 0) / 4294967296; };
    function gen1Fx(eye) {
      if (!gen1Slots.length || empty) return null;
      g1Batch.n = 0;
      const N = [0, 1, 0], UV = [0, 0], E = MAT.EMISSIVE, t = worldT;
      // a quad at p, turned to the eye, w across and h tall (h along `up` if given)
      const quad = (p, w, h, col, up = null) => {
        const v = unit3(sub3(p, eye));
        if (!v) return;
        const r = unit3(cross3(v, up || [0, 1, 0])) || [1, 0, 0], u = up || cross3(r, v);
        // a long thin one (a shard, a scan line) is a bar; a mote is a diamond, which reads as a spark
        const bar = w > 2.5 * h || h > 2.5 * w;
        const q = (bar ? [[-1, -1], [1, -1], [1, 1], [-1, 1]] : [[0, -1], [1, 0], [0, 1], [-1, 0]]).map(([a, b]) => p.map((x, j) => x + r[j] * a * w + u[j] * b * h));
        for (const n of [0, 1, 2, 0, 2, 3]) vtx(g1Batch, q[n], N, UV, col, E);
      };
      // a flat ring on the ground round c, radius R, width w
      const groundRing = (c, R, w, col, seg = 28) => {
        for (let k = 0; k < seg; k++) {
          const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2;
          const P = (a, rr) => [c[0] + Math.cos(a) * rr, 0.06, c[2] + Math.sin(a) * rr];
          const q = [P(a0, R - w), P(a0, R + w), P(a1, R + w), P(a1, R - w)];
          for (const n of [0, 1, 2, 0, 2, 3]) vtx(g1Batch, q[n], N, UV, col, E);
        }
      };
      const ringAt = (c, R, col, seg = 22, w = 0.05) => {
        for (let k = 0; k < seg; k++) { const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2; const p0 = [c[0] + Math.cos(a0) * R, c[1], c[2] + Math.sin(a0) * R], p1 = [c[0] + Math.cos(a1) * R, c[1], c[2] + Math.sin(a1) * R]; const q = [[p0[0], p0[1] - w, p0[2]], [p0[0], p0[1] + w, p0[2]], [p1[0], p1[1] + w, p1[2]], [p1[0], p1[1] - w, p1[2]]]; for (const n of [0, 1, 2, 0, 2, 3]) vtx(g1Batch, q[n], N, UV, col, E); }
      };
      const k = (c, a) => c.map((x) => x * a);
      for (const { slot, g } of gen1Slots) {
        const J = joints.get(slot);
        if (!J?.head || !J.pelvis) continue;
        const C = glowOf(g.order), head = J.head, pel = J.pelvis, feet = [(J.anL[0] + J.anR[0]) / 2, 0, (J.anL[2] + J.anR[2]) / 2];
        const tall = Math.max(4, head[1] + 0.8);
        // every one: a faint ring on the ground under him, breathing
        groundRing(feet, 1.5, 0.05, k(C, 0.18 + 0.08 * Math.sin(t * 1.7 + slot)));
        if (g.order === 'asc') {
          for (let i = 0; i < 8; i++) { const a = t * 1.6 + i / 8 * Math.PI * 2; quad([head[0] + Math.cos(a) * 1.05, head[1] + 0.55 + 0.08 * Math.sin(a * 2), head[2] + Math.sin(a) * 1.05], 0.045, 0.06, k(C, 0.9)); }
          const ph = (t * 0.4 + slot * 0.13) % 1;
          if (ph < 0.6) ringAt([pel[0], tall - (ph / 0.6) * tall, pel[2]], 1.15, k(C, 0.3 * Math.sin(ph / 0.6 * Math.PI)));
        } else if (g.order === 'lw') {
          for (let i = 0; i < 10; i++) {
            const life = 4, ph = ((t + hash1(slot, i) * life) % life) / life, a = hash1(slot, i + 50) * Math.PI * 2, r = 0.7 + 0.6 * hash1(slot, i + 90);
            quad([pel[0] + Math.cos(a + ph) * r, 0.4 + ph * (tall + 0.6), pel[2] + Math.sin(a + ph) * r], 0.045, 0.045, k(C, 0.55 * Math.sin(ph * Math.PI)));
          }
          for (let i = 0; i < 2; i++) { const ph = ((t * 0.25 + i * 0.5) % 1); groundRing(feet, 0.8 + ph * 3.2, 0.04, k(C, 0.3 * (1 - ph))); }
        } else if (g.order === 'wb') {
          for (let i = 0; i < 12; i++) {
            const life = 1.3, ph = ((t + hash1(slot, i) * life) % life) / life, sh = i % 2 ? J.shL : J.shR, a = hash1(slot, i + 30) * Math.PI * 2;
            const p = [sh[0] + Math.cos(a) * 0.3 + (hash1(slot, i + 70) - 0.5) * ph * 1.2, sh[1] + ph * 2.6, sh[2] + Math.sin(a) * 0.3];
            quad(p, 0.04, 0.09, k(C, 0.9 * (1 - ph) * (0.6 + 0.4 * Math.sin(t * 23 + i))));
          }
          // the streak: where his pelvis has been over the last third of a second, lit by how fast
          let tr = g1Trail.get(slot);
          if (!tr) g1Trail.set(slot, (tr = []));
          const last = tr[tr.length - 1];
          if (last && (t < last.t || Math.hypot(pel[0] - last.p[0], pel[2] - last.p[2]) > 30)) tr.length = 0;
          if (!last || t > last.t) tr.push({ p: pel.slice(), t });
          while (tr.length > 2 && tr[1].t < t - 0.35) tr.shift();
          for (let i = 0; i + 1 < tr.length; i++) {
            const a = tr[i], b = tr[i + 1], dt = b.t - a.t, v = dt > 1e-4 ? Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) / dt : 0;
            const fast = Math.min(1, Math.max(0, (v - 14) / 10)), fade = 1 - (t - a.t) / 0.35;
            if (fast * fade < 0.02) continue;
            const d = unit3(sub3(b.p, a.p)), side = d && unit3(cross3(d, sub3(eye, a.p)));
            if (!side) continue;
            const w = 0.9 * fade, ca = k(C, 0.5 * fast * fade);
            const q = [a.p.map((x, j) => x + side[j] * w), a.p.map((x, j) => x - side[j] * w), b.p.map((x, j) => x - side[j] * w), b.p.map((x, j) => x + side[j] * w)];
            for (const n of [0, 1, 2, 0, 2, 3]) vtx(g1Batch, q[n], N, UV, ca, E);
          }
        } else if (g.order === 'nul') {
          const tick = Math.floor(t * 4 + slot * 0.37);
          for (let i = 0; i < 9; i++) {
            if (hash1(tick + slot * 97, i) < 0.45) continue;
            const a = hash1(tick, i + 11) * Math.PI * 2, y = 0.5 + hash1(tick, i + 23) * (tall - 0.3), r = 0.8 + 0.5 * hash1(tick, i + 31);
            quad([pel[0] + Math.cos(a) * r, y, pel[2] + Math.sin(a) * r], 0.04 + 0.16 * hash1(tick, i + 41), 0.025 + 0.04 * hash1(tick, i + 43), k(C, 0.45));
          }
          const sy = head[1] + 0.1 + (hash1(Math.floor(t * 3), slot) - 0.5) * 0.4;
          quad([head[0], sy, head[2]], 0.45, 0.012, k(C, 0.5));
        }
      }
      if (!g1Batch.n) return null;
      g1Draw.st.write(g1Batch.data, g1Batch.n * STRIDE);
      g1Draw.n = g1Batch.n;
      return g1Draw;
    }

    // ── the loose bats ───────────────────────────────────────────────────────────
    // A bat let go of (diamond/loose-bat.js): flying end over end, then lying in the dirt. The
    // player's own bat's turned profile (gl/ballplayer-mesh.js bat), in the wood, rewritten into one
    // stream each frame there's one. It's the bat he had in his hands (`id`, batOf): its wood, its
    // barrel, and its tape and pine tar painted on the handle's span, a band at a time.
    const BAT_PR = batProfile(null);
    const batBatch = createBatch(BAT_PR.length * 12 * 6 * 3), batDraw = { key: 'wood', ...upload(createBatch(1)) };
    function setBats(list) {
      batDraw.n = 0;
      if (!list?.length) return;
      batBatch.n = 0;
      const N = 12;
      for (const { knob: k, dir: d, id } of list) {
        const B = batOf(id), PR = batProfile(B), tape = B.tape ? hexLin(B.tape) : null;
        const R = (i) => PR[i][1] * (PR[i][0] > 1.3 ? 1 + (B.barrel - 1) * Math.min(1, (PR[i][0] - 1.3) / 0.7) : 1);
        // a band's colour: the tape over the handle (the band from 0.12 to 0.9 ft), the wood darkened by
        // his tar the rest of the way
        const colOf = (i) => {
          if (tape && i === 4) return tape;
          const s = (PR[i][0] + PR[i + 1][0]) / 2, tar = B.tar ? B.tar * Math.max(0, 1 - Math.abs(s - 0.75) / 0.6) : 0;
          return B.wood.map((c, q) => c * (1 - tar) + [0.22, 0.12, 0.06][q] * tar);
        };
        const ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const xa = [d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]], xl = Math.hypot(xa[0], xa[1], xa[2]);
        const x = xa.map((v) => v / xl), z = [x[1] * d[2] - x[2] * d[1], x[2] * d[0] - x[0] * d[2], x[0] * d[1] - x[1] * d[0]];
        const ring = (i, j) => { const s = PR[i][0], r = R(i), a = j / N * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), n = [0, 1, 2].map((q) => x[q] * sn + z[q] * c); return { p: [0, 1, 2].map((q) => k[q] + d[q] * s + n[q] * r), n }; };
        for (let i = 0; i < PR.length - 1; i++) {
          const col = colOf(i), mat = MAT.SATIN;
          for (let j = 0; j < N; j++) {
            const q = [ring(i, j), ring(i, j + 1), ring(i + 1, j + 1), ring(i + 1, j)], uv = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([a, b]) => [PR[a][0] / 2.8, b / N]);
            for (const t of [[0, 1, 2], [0, 2, 3]]) for (const m of t) vtx(batBatch, q[m].p, q[m].n, uv[m], col, mat);
          }
        }
      }
      batDraw.st.write(batBatch.data, batBatch.n * STRIDE);
      batDraw.n = batBatch.n;
    }

    // ── the Cup in a champion's hands ───────────────────────────────────────────
    // setCup({ base, up, yaw }) or null: the Memorial Cup off its table and where a man holds it
    // (diamond/ceremony.js cupAt), rewritten into one stream each frame it moves; the table's drawn
    // bare meanwhile. Null puts it back on the table.
    const cupBatch = createBatch(CUP_VERTS), cupDraw = { key: 'trophy', ...upload(createBatch(1)) };
    let cupHeld = null;
    function setCup(c) {
      const ok = c && Array.isArray(c.base) && c.base.every(Number.isFinite);
      if (!ok) { cupHeld = null; cupDraw.n = 0; return; }
      const key = `${c.base.map((v) => v.toFixed(3))}|${(c.up || []).map((v) => v.toFixed(3))}|${(c.yaw || 0).toFixed(3)}`;
      if (key === cupHeld && cupDraw.n) return;
      cupHeld = key;
      cupBatch.n = 0;
      cupInto(cupBatch, c.base, c.up || [0, 1, 0], c.yaw || 0);
      cupDraw.st.write(cupBatch.data, cupBatch.n * STRIDE);
      cupDraw.n = cupBatch.n;
    }

    // ── the infield's marks ───────────────────────────────────────────────────
    // The dirt keeps the game (diamond/marks.js, painted by dirt.js paintMark): this park's own
    // copy of the infield canvas, made at the first mark, and only the rects the marks touch go up
    // to the GPU again. A new game starts on the canvas as painted (resetDirt).
    const dirtStats = { marks: 0, smoothed: 0, uploads: 0, texels: 0 };
    let dirtLive = null;
    function uploadDirt(rects) {
      if (!rects.length) return;
      gl.bindTexture(T2, TEX.dirt);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      const src = dirtLive || shared.dirt;
      for (const [x, y, w, h] of rects) {
        let sub = src;
        if (w !== src.width || h !== src.height) {
          sub = doc.createElement('canvas'); sub.width = w; sub.height = h;
          sub.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h);
        }
        gl.texSubImage2D(T2, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, sub);
        dirtStats.uploads++; dirtStats.texels += w * h;
      }
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(T2);
    }
    // Rects that overlap or nearly touch, merged, so a run of strides in one hole goes up once.
    function mergeRects(list) {
      const out = [];
      for (const r of list) {
        let a = r;
        for (let i = 0; i < out.length; i++) {
          const b = out[i], x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0] + a[2], b[0] + b[2]), y1 = Math.max(a[1] + a[3], b[1] + b[3]);
          if ((x1 - x0) * (y1 - y0) <= (a[2] * a[3] + b[2] * b[3]) * 1.5) { a = [x0, y0, x1 - x0, y1 - y0]; out.splice(i, 1); i = -1; }
        }
        out.push(a);
      }
      return out;
    }
    // What the game puts on the men's uniforms (LIT_FS uWear): by body (bodies' keys, so a runner
    // keeps his from bag to bag), how dirty low down (the knees, the shins, the seat) and up the
    // front. A slide or a dive (a mark's `scar`) dirties the man who made it, and every pitch's
    // stride the catcher's knees a little, crouched in the dirt behind the plate. A new game starts
    // clean (resetDirt).
    const wear = new Map(), WEAR = { scar: [0.35, 0.18], crouch: [0.006, 0] };
    function wearOn(slot, add) {
      const m = members.find((x) => x.slot === slot);
      if (!m) return;
      const w = wear.get(m.key) || [0, 0];
      wear.set(m.key, [Math.min(1, w[0] + add[0]), Math.min(1, w[1] + add[1])]);
    }
    function markDirt(list) {
      if (lost || !list?.length) return;
      for (const m of list) {
        if (m.kind === 'scar' && m.slot != null) wearOn(m.slot, WEAR.scar);
        else if (m.kind === 'stride') for (const [slot, role] of roles) if (role === 'catcher') wearOn(slot, WEAR.crouch);
      }
      if (!dirtLive) {
        dirtLive = doc.createElement('canvas');
        dirtLive.width = shared.dirt.width; dirtLive.height = shared.dirt.height;
        dirtLive.getContext('2d').drawImage(shared.dirt, 0, 0);
      }
      const g = dirtLive.getContext('2d'), rects = [];
      for (const m of list) { const r = paintMark(g, m, dirtLive.width); if (r) { rects.push(r); dirtStats.marks++; } }
      uploadDirt(mergeRects(rects));
    }
    function resetDirt() {
      wear.clear();
      if (lost || !dirtLive) return;
      dirtLive = null;
      uploadDirt([[0, 0, shared.dirt.width, shared.dirt.height]]);
    }
    // The grounds crew's drag (diamond/crew.js sweptAlong): the dirt inside each polygon ([x, z]
    // corners) as it was painted, and those rects up again. Nothing to do before the first mark.
    function smoothDirt(polys) {
      if (lost || !dirtLive || !polys?.length) return;
      const g = dirtLive.getContext('2d'), rects = [];
      for (const q of polys) { const r = smoothPoly(g, shared.dirt, q, dirtLive.width); if (r) rects.push(r); }
      dirtStats.smoothed += rects.length;
      uploadDirt(mergeRects(rects));
    }

    // ── the grounds crew's mats ──────────────────────────────────────────────
    // This frame's (diamond/crew.js matAt), each rope up over the right shoulder of the man pulling
    // it to his hands, where setPose last had him.
    const matBatch = createBatch(1024), matDraw = { key: 'mats', ...upload(createBatch(1)) };
    function setMats(list) {
      matBatch.n = 0;
      for (const m of list || []) {
        const men = (m.men || []).map((man) => {
          const J = joints.get(man.slot);
          if (!J) return { side: man.side, hands: m.ropes[man.side > 0 ? 0 : 1] };
          return { side: man.side, shoulder: [J.shR[0], J.shR[1] + 0.24, J.shR[2]], hands: J.handL.map((v, i) => (v + J.handR[i]) / 2) };
        });
        dragMat(matBatch, m, men);
      }
      matDraw.st.write(matBatch.data, matBatch.n * STRIDE);
      matDraw.n = matBatch.n;
    }

    // ── the lights and the roof ───────────────────────────────────────────────
    // Each light burns in proportion to its working lamps, a deck's row a little less than a tower.
    // Where each one is depends on the roof (ballpark-mesh.js roofLights): open, the four towers and
    // the decks' rows; shut, the towers' light has gone over to the lamps under the decks.
    const LPos = new Float32Array(18), LCol = new Float32Array(18), LDir = new Float32Array(18);
    const lightsOf = park.field.towers.slice(0, 6);
    const lightK = lightsOf.map((T) => NIGHT.towers * (T.frac / 0.62) * (T.kind === 'deck' ? 0.85 : 1));
    // The floods as floods (LIGHTS_GLSL floodAtt, quality.light): each light's distance to where its
    // axis meets the ground, which its falloff is reckoned from; a tower's bank of lamps is
    // FLOOD.bank feet across, and a row under a deck (a deck's own, or a tower's gone under it with
    // the roof shut) FLOOD.row feet long, square to where it points.
    const LRef = new Float32Array(6), LRad = new Float32Array(6), LLen = new Float32Array(6), LAx = new Float32Array(18), LGeo = new Float32Array(18);
    const FLOOD = { bank: 32, row: 150 };
    // ⚠ THE ROOF IS MORE GLASS THAN COPPER. By day the shut roof lets the sky through, so the decks'
    // rows and the towers' lights under them, which are all that's left on the field, carry it: up to
    // SKY_IN more with the roof shut at noon, and nothing at night. 'day' is the sky's, 0 to 1.
    const SKY_IN = 0.9;
    // A home run's light show (diamond/spectacle.js planLights, set by setLightShow and read at
    // the frame's time with lightsAt): each light's white goes down by the show's `out` and its
    // colour comes up by its `flash`, SHOW.flash times as bright as the white it stands in for, and
    // by day with the roof open SHOW.day times more again, so the colour shows with the sun up.
    // Under the shut roof by day the sky through the glazing (the ambient) goes down by SHOW.amb of
    // the way too, or the park never went dark. The scoreboard, the videoboard and the signs keep
    // their own light.
    const SHOW = { flash: 1.4, day: 2, amb: 0.85 }, NO_COLOUR = [0, 0, 0];
    let showPlan = null, showT = 0, showNow = null;
    function placeLights(p, day = 0) {
      const sky = 1 + SKY_IN * p * day, s = showNow;
      const w = s ? 1 - s.out : 1, f = s ? s.flash * SHOW.flash * (1 + SHOW.day * day * (1 - p)) : 0, c = s ? s.colour : NO_COLOUR;
      roofLights(lightsOf, p).forEach((L, i) => {
        const k = lightK[i] * L.k * sky;
        LPos.set(L.lamp, i * 3); LCol.set([k * (w + f * c[0]), k * (0.965 * w + f * c[1]), k * (0.9 * w + f * c[2])], i * 3); LDir.set(L.dir, i * 3);
        LRef[i] = L.dir[1] < -0.05 ? Math.min(900, L.lamp[1] / -L.dir[1]) : 400;
        const row = lightsOf[i].kind === 'deck' || L.lamp !== lightsOf[i].lamp, hl = Math.hypot(L.dir[0], L.dir[2]) || 1;
        LRad[i] = row ? 4 : FLOOD.bank / 2; LLen[i] = row ? FLOOD.row / 2 : 0;
        LAx.set([-L.dir[2] / hl, 0, L.dir[0] / hl], i * 3);
        LGeo.set([LRef[i], LRad[i], LLen[i]], i * 3);
      });
      bounceFrom();
    }
    // What the field throws back up (uBounce): the towers' light on the grass at a few points across
    // it, as the shader reckons it, times the field's colour and BOUNCE of the way.
    const FIELD_ALB = [0.09, 0.12, 0.05], BOUNCE = 0.6, ZERO3 = new Float32Array(3), bounce = new Float32Array(3);
    const FIELD_PTS = [[0, 0, 60], [0, 0, 220], [-120, 0, 160], [120, 0, 160], [0, 0, 330]];
    function bounceFrom() {
      const E = [0, 0, 0];
      for (const p of FIELD_PTS) for (let i = 0; i < 6; i++) {
        let v = [LPos[i * 3] - p[0], LPos[i * 3 + 1] - p[1], LPos[i * 3 + 2] - p[2]];
        if (LLen[i] > 0) { const ax = [LAx[i * 3], 0, LAx[i * 3 + 2]], s = Math.max(-LLen[i], Math.min(LLen[i], -(v[0] * ax[0] + v[2] * ax[2]))); v = [v[0] + ax[0] * s, v[1], v[2] + ax[2] * s]; }
        const d = Math.hypot(v[0], v[1], v[2]), L = v.map((x) => x / d), nl = Math.max(0, L[1]);
        const c = -(L[0] * LDir[i * 3] + L[1] * LDir[i * 3 + 1] + L[2] * LDir[i * 3 + 2]), t = Math.min(1, Math.max(0, (c - 0.45) / 0.4));
        const spot = 0.05 + 0.95 * t * t * (3 - 2 * t), att = Math.min(2, (LRef[i] / d) ** 2) * Math.exp(-Math.max(d - 900, 0) / 300);
        for (let k = 0; k < 3; k++) E[k] += LCol[i * 3 + k] * nl * spot * att;
      }
      for (let k = 0; k < 3; k++) bounce[k] = FIELD_ALB[k] * (E[k] / FIELD_PTS.length) / Math.PI * BOUNCE;
    }
    // The roof's travel (roofTrack): a payload's `roof` says where it is going, and a change takes the
    // map's five minutes (world-feed.js ROOF_MS). Shut until a payload says otherwise, as the map's
    // static picture is.
    const roofT = roofTrack(ROOF_MS);
    const clock = () => (opts.now ? opts.now() : typeof performance !== 'undefined' ? performance.now() : Date.now());
    function setRoof(shut) {
      const now = clock();
      if (shut != null) roofT.set(!!+shut, now);
      return roofT.at(now);
    }
    let roofNow = roofT.at(clock());
    placeLights(roofNow);
    const fence = park.field.fence;
    // the towers cast, as many as there are maps, wherever their light is; the decks' rows don't
    const LSh = new Int32Array(6).fill(-1);
    { let k = 0; lightsOf.forEach((T, i) => { if (T.kind !== 'deck' && k < shadows.count) LSh[i] = k++; }); }
    const casting = lightsOf.map((T, i) => i).filter((i) => LSh[i] >= 0);
    // with the structure casting, each map's depth starts this share of the way from its lamp to the
    // play (spotshadow.js spotMatrix `near`): past the lamp's own housing and mast, short of the stands
    const SHADOW_NEAR = 0.15;
    // the low sun's map is fitted to the whole bowl, so its shadow has no edge in any shot; this
    // frame's sun (or null), its map's index, and each tower's map this frame (the last tower's
    // goes to the sun when every one is in use)
    const SUN_FIT = [[0, 0, 160], 640];
    // The towers' fit while the park's structure casts (quality.stands): one for every shot, over the
    // whole field and its foul ground. Fitted to each shot instead, a close-up's map covered a few
    // dozen feet and everything past it came out lit (spotshadow.js reads lit outside its map), so
    // the stands' shadow across the outfield went on and off with every cut.
    const PARK_FIT = [[0, 0, 170], 270];
    let sunNow = null, sunSh = -1, spotsNow = 0;
    // The exposure the frame is taken at. Under the floods as floods (quality.light) the white
    // jerseys and the faces near the lamps clipped at the park's first exposure, so it's taken
    // LIGHT_EXPOSURE of the way; the first lighting keeps its own.
    const LIGHT_EXPOSURE = 0.7;
    const exposureOf = (q) => q.exposure * (q.light !== 0 && q.light !== false ? LIGHT_EXPOSURE : 1);
    // the phone tier's contact patches under the men and the ball (LIT_FS blobAt)
    const blobs = new Float32Array(16 * 4);
    let blobN = 0;
    const LShF = new Int32Array(6);
    const lampOf = (i) => [LPos[i * 3], LPos[i * 3 + 1], LPos[i * 3 + 2]];

    // The depth the frame was drawn with, resolved into a texture the lens and the occlusion read.
    // A blit from the multisampled target costs no second pass over the park.
    let depth = null;
    function depthTarget(w, h) {
      if (depth && depth.w === w && depth.h === h) return depth;
      if (depth) { gl.deleteFramebuffer(depth.fbo); gl.deleteTexture(depth.tex); depth = null; }
      const tex = gl.createTexture();
      gl.bindTexture(T2, tex);
      gl.texStorage2D(T2, 1, gl.DEPTH_COMPONENT24, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T2, k, v);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, T2, tex, 0);
      gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
      return (depth = { tex, fbo, w, h });
    }

    // The park's light at the hour the payload aired (setHour, diamond/sky.js), against the venue's
    // bearing and its city's glow; night until a payload says otherwise.
    let hourNow = null, wxNow = null, moonNow = null, look = skyLook(null), worldT = 0;
    const relook = () => { look = skyLook(hourNow, { bearing: cityVenue?.site?.bearing, glow: cityVenue?.city?.glow, wx: wxNow, moon: moonNow }); };
    // tonight's moon (a payload's `moon`, the phase; shared/moon.js), full until one says otherwise
    function setMoon(ph) {
      const next = Number.isFinite(ph) ? ph : null;
      if (next === moonNow) return look;
      moonNow = next; relook();
      return look;
    }
    // The weather over the park (a payload's `wx`, diamond/weather.js): the look, what falls and the
    // lightning; and the world's time, which what falls and the bolts are drawn at.
    function setWeather(wx, o = {}) {
      wxNow = wx && typeof wx === 'object' ? wx : null;
      weather.set(wxNow, o);
      relook();
      return look;
    }
    // The day's weather cells (a seat's `field`, plugins/stands), the same ones the world's sky is
    // drawn from, moved along here between copies (client/shared/wx-cells.js) and marched overhead
    // (gl/cloudvol.js) round the venue's tile. Null draws no clouds.
    const sky = { field: null, cells: null, at: 0, vol: null };
    function setSkyField(field) {
      sky.field = field && Array.isArray(field.cells) && field.cells.length ? field : null;
      if (!sky.field) sky.cells = null;
    }
    // Feet a cloud unit is up: the deck's base sits at the weather's height in these, low enough
    // that a cloud reaches down the sky toward the stands' rim rather than only straight up.
    const CLOUD_ZS = 200;
    const CLOUD_BASE_FT = { clear: 3200, cloudy: 1600, overcast: 1400, rain: 1200, sleet: 1300, thunderstorm: 1800, storm: 1800, snow: 1500, blizzard: 1200, fog: 300, haze: 2600, ash: 900 };
    const CLOUD_CUM = { clear: 0.8, cloudy: 0.7, overcast: 0.2, rain: 0.3, sleet: 0.3, thunderstorm: 0.95, storm: 0.9, snow: 0.3, blizzard: 0.2, fog: 0.1, haze: 0.4, ash: 0.3 };
    // The cells round the venue in the volume's frame (tiles from the venue, x east, y south, z
    // up in CLOUD_ZS feet), and the matrix from that frame to the screen through the park's own
    // camera
    // column-major, as the camera builds them
    const mul4 = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let v = 0; for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = v; } return o; };
    function cloudsFor(M) {
      const site = cityVenue?.site;
      if (!sky.field || !site || !Number.isFinite(site.x) || !Number.isFinite(site.y)) return null;
      const now = clock(), dt = sky.at ? Math.min(1, (now - sky.at) / 1000) : 0;
      sky.at = now;
      stepWeatherCells(sky, sky.field, dt);
      const sx = +site.x, sy = +site.y, cells = [];
      for (const c of sky.cells || []) {
        if (c.intensity <= 0.02 || c.cap) continue;
        const x = c.x - sx, y = c.y - sy;
        if (Math.hypot(x, y) - c.r > 56) continue;
        cells.push({ x, y, r: c.r, i: c.intensity, storm: c.type === 'storm' || c.type === 'precip' });
      }
      if (!cells.length) return null;
      const word = wxNow?.word || 'cloudy', baseFt = CLOUD_BASE_FT[word] ?? 1600, cum = CLOUD_CUM[word] ?? 0.5;
      const { EX, EN } = mapAxes(site.bearing), T = SET_TILE, Z = CLOUD_ZS;
      // tiles east, tiles south and units up into the park's feet; home plate stands in for the tile
      const toPark = [EX[0] * T, EX[1] * T, EX[2] * T, 0, -EN[0] * T, -EN[1] * T, -EN[2] * T, 0, 0, Z, 0, 0, 0, 0, 0, 1];
      const vp = mul4(M.viewProj, toPark);
      // the sun's way into the same frame, raised off the ground
      const sd = look.sunLight?.dir || [look.sun[0] * 0.8, 0.6, look.sun[2] * 0.8];
      const sun = [sd[0] * EX[0] + sd[2] * EX[2], -(sd[0] * EN[0] + sd[2] * EN[2]), sd[1]];
      const sl = Math.hypot(sun[0], sun[1], sun[2]) || 1;
      const base = baseFt / Z;
      return {
        vp,
        vol: { cells, base, top: base + 3 + 4 * cum, cum, ox: sx, oy: sy, far: 56, sun: sun.map((v) => v / sl), sunStr: Math.max(0.1, 1 - look.night * 0.85), wind: [0.05, 0.02] },
      };
    }
    function setHour(h) {
      const next = Number.isFinite(h) ? ((h % 24) + 24) % 24 : null;
      if (next === hourNow) return look;
      hourNow = next;
      relook();
      return look;
    }

    // this frame's ambient from above and sky, with any bolt's flash in them
    let frameUp = look.up, frameDn = look.dn, frameZen = look.zen, frameHor = look.hor, frameAway = look.horAway;
    // the light on the streets: the sky's, and the sodium lamps' once they're on (gl/streetlife.js)
    const SODIUM_FILL = [1.0, 0.46, 0.13];
    const streetLook = (q) => ({
      up: frameUp, dn: look.dn, fill: SODIUM_FILL.map((v) => v * look.pool * 2.4), lamps: look.lights,
      fogDens: q.fog ? look.fogDens : 0, fogH: NIGHT.fogH, fogCol: look.fog,
    });
    // the birds (gl/parkbirds.js): the gulls lit from below by the share of the towers' light the
    // field throws back up, and the starlings out toward the sunset in the evening; both down out
    // of the rain, the snow and the lightning, and nowhere under a shut roof; the gulls are gone
    // once it's properly dark
    const BIRD_FLOOD = 0.12, BIRD_DARK = 0.6;
    const birdFlood = [0, 1, 2].map((c) => { let s = 0; for (let i = 0; i < 6; i++) s += LCol[i * 3 + c]; return (s / 6) * BIRD_FLOOD; });
    const birdLook = (q) => {
      const aloft = q.birds !== false && !weather.look.fall && !weather.look.bolts && roofNow < 0.5;
      return {
        up: frameUp, dn: look.dn, flood: birdFlood, night: look.night, sun: look.sun, evening: hourNow == null || hourNow >= 12,
        fogDens: q.fog ? look.fogDens : 0, fogH: NIGHT.fogH, fogCol: look.fog, gulls: aloft && look.night < BIRD_DARK, starlings: aloft,
      };
    };

    let lost = false;
    const loss = watchLoss(host, { name: 'ballpark', onLost: () => { lost = true; api.lost = true; } });   // core/lost.js
    const stats = { tris: 0, draws: 0, ms: 0 };

    function lights(P, eye) {
      gl.uniform3fv(P.u('uLPos'), LPos); gl.uniform3fv(P.u('uLCol'), LCol); gl.uniform3fv(P.u('uLDir'), LDir);
      gl.uniform3fv(P.u('uEye'), eye); gl.uniform3fv(P.u('uSkyUp'), frameUp); gl.uniform3fv(P.u('uSkyDn'), frameDn);
      const q = api.quality;
      gl.uniform3fv(P.u('uFogCol'), look.fog); gl.uniform1f(P.u('uFogDens'), q.fog ? look.fogDens : 0); gl.uniform1f(P.u('uFogH'), NIGHT.fogH);
      gl.uniform1f(P.u('uShaft'), q.fog ? NIGHT.shaft : 0); gl.uniform1f(P.u('uShaftReach'), NIGHT.shaftReach);
      const flood = q.light !== 0 && q.light !== false;
      gl.uniform1f(P.u('uFlood'), flood ? 1 : 0);
      gl.uniform3fv(P.u('uLGeo'), LGeo); gl.uniform3fv(P.u('uLAx'), LAx);
      gl.uniform3fv(P.u('uBounce'), flood ? bounce : ZERO3);
      gl.uniform3fv(P.u('uSunDir'), sunNow ? sunNow.dir : [0, 1, 0]); gl.uniform3fv(P.u('uSunCol'), sunNow ? sunNow.col : ZERO3);
      gl.uniform1i(P.u('uSunSh'), sunNow && sunSh >= 0 && sunSh < spotsNow ? sunSh : -1);
      gl.uniform1f(P.u('uWet'), look.wet || 0);
    }

    // ── a frame ───────────────────────────────────────────────────────────────
    function render(shot, ro = {}) {
      // an empty park (setEmpty): no game on, so nobody on the field and nobody in the seats
      const shown = empty ? [] : members;
      if (lost) return false;
      // the faces' atlas, if one has loaded or the comic look has flipped it, and the kits repainted
      // inked or plain if the look has flipped since they were painted
      pollFaces();
      if (kitCast && kitInk !== comicOn()) { gl.activeTexture(gl.TEXTURE0); paintKits(kitCast.cast, kitCast.teams); }
      if (lastWant && bodyHd !== comicOn()) { bodyHd = comicOn(); hdQueue = [...lastWant].filter(([k]) => bodies.has(k)); }
      if (hdQueue.length) { rebuildNear(3); gl.bindVertexArray(null); }
      const inRoom = !!room && ro.room !== false;
      cutOn = inRoom ? 1 : 0;
      const t0 = (typeof performance !== 'undefined' ? performance.now() : 0);
      const w = outW(), h = outH();
      if (!(w > 0 && h > 0)) return false;
      // ⚠ ON GLASS'S CONTEXT (a room's TV, gl-core.md phase 6) a scissor or stencil left on by its passes (world.js
      // interiorCut) would cut the park to a sliver of black: nothing here ever sets them, so they go off first.
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST); gl.colorMask(true, true, true, true);
      // the street camera stands on this venue's own crossing
      if (shot === 'street' && streetCam) shot = { ...streetCam, shadow: [[streetCam.at[0], 0, streetCam.at[2] - 30], 140] };
      const M = shotMatrices(shot, w / h), q = api.quality;
      ballSize(M, h);
      let tris = 0, draws = 0;
      // where the roof has got to, and the lights with it; under it, nothing falls on the camera
      roofNow = roofT.at(clock());
      showNow = lightsAt(showPlan, showT);
      const dayNow = 1 - Math.min(1, Math.max(0, +look.night || 0));
      placeLights(roofNow, dayNow);
      const underRoof = roofNow > 0.5 && insideOutline(park.outline, M.eye);
      for (const d of lampDraws) d.emis = d.kind === 'tower' ? Math.max(0, 1 - 2 * roofNow) : d.kind === 'deck' ? 1 : look.lights;
      // the lamps' own glow through the show (LIT_FS uShowLamp): white down, the colour up
      const showLamp = showNow ? showNow.colour.map((c) => c * showNow.flash * SHOW.flash - showNow.out) : null;
      const flash = weather.flashAt(), add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
      frameUp = flash ? add3(look.up, flash.up) : look.up;
      frameDn = look.dn;
      if (showNow && roofNow > 0) { const k = 1 - showNow.out * SHOW.amb * roofNow * dayNow; frameUp = frameUp.map((v) => v * k); frameDn = frameDn.map((v) => v * k); }
      frameZen = flash ? add3(look.zen, flash.sky) : look.zen; frameHor = flash ? add3(look.hor, flash.sky) : look.hor; frameAway = flash ? add3(look.horAway, flash.sky) : look.horAway;

      // the players' poses, sent once for the shadows and the picture both
      palette.upload();

      // 1. the towers' shadows, of whatever casts: the players, skinned; and where the tier has them
      // (quality.stands), the park's own structure and the roof's shells where they've rolled to, and
      // the ball, so a grandstand's shadow lies across the field and a fly ball's on the grass
      // who's drawn as the close-up figure this frame (ballpark-figures.js), for the shadows and the
      // picture both: only his gear from the park's own bodies, the figure itself after the players
      const asFig = figs.prepare(shown, M, h);
      let spotN = 0;
      spotsNow = 0;
      const casters = empty ? [] : api.casters, stands = q.stands !== false && q.stands !== 0;
      // as many of the casting towers as the tier has shadows for, the two by the infield first
      const nCast = q.shadows === true ? casting.length : Math.max(0, Math.min(casting.length, q.shadows | 0));
      // the low sun before it sets (diamond/sky.js sunLight): its own map over the whole park, the
      // bowl and its roof always in it, taking the last tower's map if every one is in use
      sunNow = q.sun !== false && roofNow < 0.999 ? look.sunLight : null;
      sunSh = -1;
      LShF.set(LSh);
      const list = (nCast && (casters.length || stands) ? casting.slice(0, nCast) : []).map((i) => {
        const [focus, radius] = stands ? PARK_FIT : M.shadow || [[0, 0, 60], 80];
        return { lamp: lampOf(i), focus, radius, near: stands ? SHADOW_NEAR : null };
      });
      if (sunNow) {
        if (list.length >= shadows.count) list.pop();
        sunSh = list.length;
        const d = sunNow.dir;
        list.push({ lamp: [SUN_FIT[0][0] + d[0] * 6000, SUN_FIT[0][1] + d[1] * 6000, SUN_FIT[0][2] + d[2] * 6000], focus: SUN_FIT[0], radius: SUN_FIT[1], near: 0.5, sun: true });
        for (let i = 0; i < 6; i++) if (LShF[i] >= sunSh) LShF[i] = -1;
      }
      if (list.length) {
        spotN = shadows.render(list, (vp, own, k) => {
          const struct = stands || k === sunSh;
          // the men drawn as the close-up figure cast it, and their gear; until its depth program has
          // linked, their old bodies
          const figCast = asFig.size > 0 && figs.depth(asFig, vp, worldT);
          gl.useProgram(SKD.p);
          gl.uniformMatrix4fv(SKD.u('uVP'), false, vp);
          palette.bind(9); gl.uniform1i(SKD.u('uBones'), 9);
          for (const c of casters) {
            gl.uniform1i(SKD.u('uBoneRow'), c.slot);
            for (const b of (figCast && c.gear && asFig.has(c.slot) ? c.gear : c.batches)) { gl.bindVertexArray(b.vao); gl.drawArrays(gl.TRIANGLES, 0, b.n); }
          }
          if (struct) {
            gl.useProgram(STD.p);
            gl.uniformMatrix4fv(STD.u('uVP'), false, vp);
            gl.uniform3f(STD.u('uShift'), 0, 0, 0);
            for (const d of opaque) { gl.bindVertexArray(d.vao); gl.drawArrays(gl.TRIANGLES, 0, d.n); }
            if (ballAt) { gl.bindVertexArray(ballDraw.vao); gl.drawArrays(gl.TRIANGLES, 0, ballDraw.n); }
            if (batDraw.n) { gl.bindVertexArray(batDraw.vao); gl.drawArrays(gl.TRIANGLES, 0, batDraw.n); }
            if (final && champ && cupDraw.n) { gl.bindVertexArray(cupDraw.vao); gl.drawArrays(gl.TRIANGLES, 0, cupDraw.n); }
            for (const d of shells) {
              const s = shellShift(d.i, roofNow);
              gl.uniform3f(STD.u('uShift'), s[0], s[1], s[2]);
              gl.bindVertexArray(d.vao); gl.drawArrays(gl.TRIANGLES, 0, d.n);
            }
          }
          gl.bindVertexArray(null);
          gl.useProgram(own);
        });
      }

      spotsNow = spotN;
      // no tower casting (the phone tier): each man and the ball get a soft patch on the ground
      blobN = 0;
      if (!spotN && q.light !== 0 && q.light !== false) {
        for (const m of shown) {
          const J = joints.get(m.slot);
          if (!J || !J.pelvis || blobN >= 15) continue;
          blobs.set([J.pelvis[0], J.pelvis[2], 1.7, 0.55 * Math.max(0, 1 - J.pelvis[1] / 9)], blobN++ * 4);
        }
        if (ballAt && ballAt[1] < 60) blobs.set([ballAt[0], ballAt[2], 0.45 + ballAt[1] / 40, 0.5 * (1 - ballAt[1] / 60)], blobN++ * 4);
      }
      if (!hdr.bind(w, h, q.msaa === false ? 0 : 4)) return false;
      gl.clearColor(0, 0, 0, 1); gl.clearDepth(1);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);

      // the sky, behind everything
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(SKY.p);
      lights(SKY, M.eye);
      gl.uniformMatrix4fv(SKY.u('uInvVP'), false, inv4(M.viewProj));
      gl.uniform3fv(SKY.u('uZen'), frameZen); gl.uniform3fv(SKY.u('uHor'), frameHor); gl.uniform3fv(SKY.u('uHorAway'), frameAway);
      gl.uniform3fv(SKY.u('uSunDir'), look.sun); gl.uniform3fv(SKY.u('uGlow'), look.glow); gl.uniform1f(SKY.u('uStars'), look.stars);
      const sunD = look.sunDisc;
      gl.uniform1f(SKY.u('uSunA'), sunD ? sunD.a : 0);
      if (sunD) gl.uniform3fv(SKY.u('uSunDisc'), sunD.dir);
      const moon = look.moon;
      gl.uniform1f(SKY.u('uMoonA'), moon ? moon.a : 0);
      if (moon) { gl.uniform3fv(SKY.u('uMoonDir'), moon.dir); gl.uniform3fv(SKY.u('uMoonSun'), moon.sun); gl.uniform1f(SKY.u('uMoonCos'), moon.cosPh); }
      gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); draws++;

      // the park, and then the players: the same lit shader, the players' skinned
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(T2, TEX.dirt);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(T2, TEX.grass);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(T2, boardTex);
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(T2, TEX.faces);
      palette.bind(9);
      const litSetup = (P) => {
        gl.useProgram(P.p);
        lights(P, M.eye);
        gl.uniformMatrix4fv(P.u('uVP'), false, M.viewProj);
        gl.uniform1i(P.u('uTex'), 0); gl.uniform1i(P.u('uDirt'), 1); gl.uniform1i(P.u('uGrass'), 2); gl.uniform1i(P.u('uBoard'), 3);
        gl.uniform3f(P.u('uFence'), fence.line, fence.centre, fence.curve);
        gl.uniform2f(P.u('uBoardRes'), BOARD_W, BOARD_H); gl.uniform3f(P.u('uBoardOn'), 6.0, 3.0, 0.7);
        gl.uniform1f(P.u('uCityLit'), look.cityLit); gl.uniform1f(P.u('uPoolK'), look.pool);
        gl.uniform1f(P.u('uRoof'), roofNow); gl.uniform1f(P.u('uDome'), roofNow); gl.uniform3f(P.u('uShift'), 0, 0, 0);
        shadows.bind(P.u, 4, q.light !== 0 && q.light !== false ? 1 : 0);
        gl.uniform1iv(P.u('uLSh'), LShF); gl.uniform1i(P.u('uSpotN'), spotN);
        gl.uniform4fv(P.u('uBlob'), blobs); gl.uniform1i(P.u('uBlobN'), blobN);
        gl.uniform1i(P.u('uHeadSlot'), 0); gl.uniform4f(P.u('uKitCell'), 0, 0, 0, 0);
        gl.uniform1f(P.u('uCel'), P === SKLIT && CEL_TUNE.on ? 1 : 0);
        // the cel look's bands and shade, and the comic look's lines (gl/house-style.js); off, the
        // park's own CEL numbers, so the players draw as they always have
        const fl = figureLightOf({ bands: CEL.bands, shade: CEL.shade });
        gl.uniform1f(P.u('uCelBands'), fl.bands); gl.uniform3fv(P.u('uCelShade'), fl.shade); gl.uniform1f(P.u('uCelComic'), fl.comic);
        gl.uniform3fv(P.u('uCelInk'), HOUSE.ink); gl.uniform1f(P.u('uCelGap'), HOUSE.hatchFt);
        cutUniforms(P);
      };
      const drawSet = (list, alpha, P = LIT) => {
        for (const d of list) {
          const t = TEX[d.key];
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T2, t || null);
          gl.uniform1i(P.u('uTextured'), t ? 1 : 0);
          gl.uniform1f(P.u('uAlphaTest'), ALPHA_TEST.has(d.key) ? 0.5 : -1);
          gl.uniform1f(P.u('uAlpha'), alpha);
          gl.uniform1f(P.u('uEmis'), d.key === 'sign' ? NIGHT.sign : d.emis ?? 1);
          gl.bindVertexArray(d.vao); gl.drawArrays(gl.TRIANGLES, 0, d.n);
          tris += d.n / 3; draws++;
        }
      };
      litSetup(LIT);
      drawSet(opaque, 1);
      if (jumboDraw) { gl.uniform1f(LIT.u('uScreen'), 1); drawSet([jumboDraw], 1); gl.uniform1f(LIT.u('uScreen'), 0); }
      if (showLamp) gl.uniform3fv(LIT.u('uShowLamp'), showLamp);
      drawSet(lampDraws, 1);
      if (showLamp) gl.uniform3f(LIT.u('uShowLamp'), 0, 0, 0);
      // the roof's shells, each where the roof has got to on its rails
      for (const d of shells) {
        const s = shellShift(d.i, roofNow);
        gl.uniform3f(LIT.u('uShift'), s[0], s[1], s[2]);
        drawSet([d], 1);
      }
      gl.uniform3f(LIT.u('uShift'), 0, 0, 0);
      if (final && dress) drawSet(dress.opaque, 1);
      if (final && champ && dress) drawSet(cupDraw.n ? [dress.table, cupDraw] : [dress.trophy], 1);
      if (TEX.sign) drawSet([signDraw], 1);
      if (ballAt) drawSet([ballDraw], 1);
      if (batDraw.n) drawSet([batDraw], 1);
      if (matDraw.n) drawSet([matDraw], 1);
      // the box round the seat (setRoom), and its big screen with the last picture renderTv took
      if (inRoom) {
        cutUniforms(LIT, 0);
        drawSet([room.solid], 1);
        drawSet(room.mats, 1);
        if (tvShot) { gl.uniform1f(LIT.u('uScreen'), 1); drawSet([room.screen], 1); gl.uniform1f(LIT.u('uScreen'), 0); }
        cutUniforms(LIT);
      }
      if (city) {
        drawSet(city.opaque, 1);
        // the cars and the people on the streets, lit by the sky and, once they're on, the lamps
        const sl = streets.draw(M, h, worldT, streetLook(q));
        tris += sl.tris; draws += sl.draws;
      }
      // the gulls wheeling over the outfield
      { const gb = birds.drawGulls(M, h, worldT, birdLook(q)); tris += gb.tris; draws += gb.draws; }
      // the weather's clouds overhead, over the sky and behind the park and the city (the composite
      // tests the park's depth), lit by the sky's own colours; off on a phone (quality.clouds)
      if (q.clouds !== false) {
        const cl = cloudsFor(M);
        if (cl) {
          if (!sky.vol) { try { sky.vol = createCloudVolume(gl); } catch (e) { console.warn('[ballpark] clouds unavailable:', e.message); sky.vol = false; } }
          if (sky.vol) {
            const L = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            const g = Math.max(0.002, (L(look.hor) + L(look.zen)) * 0.9), lit = look.hor.map((v) => v * 0.4 + g);
            sky.vol.draw(null, w, h, h, cl.vol, {
              vp: cl.vp, over: true, fb: hdr.drawFbo, linOut: 0, now: clock(), res: 0.25, steps: 40, temporal: 0.85,
              base: lit.map((v) => v * 0.55), lit, stormBase: lit.map((v) => v * 0.28), stormLit: lit.map((v) => v * 0.6),
            });
            // what the march left bound: the park's textures, its target and its depth test
            gl.viewport(0, 0, w, h);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(T2, TEX.dirt);
            gl.activeTexture(gl.TEXTURE2); gl.bindTexture(T2, TEX.grass);
            gl.activeTexture(gl.TEXTURE3); gl.bindTexture(T2, boardTex);
            gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
          }
        }
      }
      // the roof's glass, over the sky and the towers it lets through
      litSetup(LIT);
      gl.uniform1f(LIT.u('uGlass'), 1);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      for (const d of shells) {
        const s = shellShift(d.i, roofNow);
        gl.uniform3f(LIT.u('uShift'), s[0], s[1], s[2]);
        drawSet([d], 1);
      }
      gl.uniform3f(LIT.u('uShift'), 0, 0, 0); gl.uniform1f(LIT.u('uGlass'), 0);
      gl.disable(gl.BLEND); gl.depthMask(true);
      const detail = q.detail ?? 2;
      const levelsOf = (m, body) => (asFig.has(m.slot) && body.gear ? body.gear : body.levels || [body.batches]);
      const inkOn = !!(SKINK && CEL_TUNE.on && CEL_TUNE.ink && q.ink !== false);
      // the ink round the players (gl/cel-figure.js), first, so each man's lit body covers its
      // inside: at the level of detail he's lit at, and not the alpha-tested pieces (the catcher's
      // mask), whose holes the line would fill. Not on a tier without it (diamond/quality.js ink).
      if (inkOn) {
        const u = w / 900;
        gl.useProgram(SKINK.p);
        gl.uniformMatrix4fv(SKINK.u('uVP'), false, M.viewProj);
        gl.uniform1i(SKINK.u('uBones'), 9);
        gl.uniform2f(SKINK.u('uRes'), w, h);
        // the house style's line when the comic look is on (gl/house-style.js), else the park's own
        const own = { ft: CEL.inkFt, px: CEL.inkPx, col: CEL.ink }, ink = parkFigureInkOf(own);
        gl.uniform3fv(SKINK.u('uCol'), ink.col);
        gl.uniform3fv(SKINK.u('uKey'), sunNow ? sunNow.dir : [0, 1, 0]);
        gl.uniform1f(SKINK.u('uWeigh'), figureLightOf({ bands: CEL.bands, shade: CEL.shade }).weigh);
        const pass = (o, back) => {
          gl.uniform4f(SKINK.u('uInk'), o.ft, o.px[0] * u, o.px[1] * u, CEL.inkBias);
          gl.uniform2f(SKINK.u('uBack'), -M.proj[14], back);
          gl.uniform1f(SKINK.u('uHeadBack'), back * CEL.inkHeadBack);
          for (const m of shown) {
            const body = bodies.get(m.key);
            if (!body) continue;
            gl.uniform1i(SKINK.u('uBoneRow'), m.slot);
            const lv = levelsOf(m, body);
            for (const d of lv[lodOf(m.slot, M.viewProj, h, detail)] || lv[0]) {
              if (ALPHA_TEST.has(d.key)) continue;
              gl.bindVertexArray(d.vao); gl.drawArrays(gl.TRIANGLES, 0, d.n);
              tris += d.n / 3; draws++;
            }
          }
        };
        // The park's own line, CEL.inkBack ft behind him at any range, so an arm keeps its line
        // across his body (the rink's fix, gl/ink.js uBack). The comic look takes only its colour:
        // its wide line, drawn under this one, read as less detailed than this one alone.
        pass({ ...own, col: ink.col }, CEL.inkBack);
      }
      // the players: each one's bones from his row of the palette (unit 9), his face from the atlas
      // (unit 8) and the head arrays, his jersey from his slot's cell
      litSetup(SKLIT);
      gl.uniform1i(SKLIT.u('uFaceAtlas'), 8); gl.uniform1i(SKLIT.u('uBones'), 9); gl.uniform1f(SKLIT.u('uBlinkT'), worldT);
      gl.uniform1f(SKLIT.u('uTwill'), q.light !== 0 && q.light !== false ? 1 : 0);
      gl.uniform4fv(SKLIT.u('uHeadA'), HA); gl.uniform4fv(SKLIT.u('uHeadB'), HB); gl.uniform4fv(SKLIT.u('uHeadC'), HC); gl.uniform4fv(SKLIT.u('uHeadD'), HD);
      for (const m of shown) {
        const body = bodies.get(m.key);
        if (!body) continue;
        const cell = kitCell(m.slot);
        gl.uniform1i(SKLIT.u('uBoneRow'), m.slot); gl.uniform1i(SKLIT.u('uHeadSlot'), m.slot);
        gl.uniform4f(SKLIT.u('uKitCell'), cell[0], cell[1], cell[2], cell[3]);
        const wr = wear.get(m.key);
        gl.uniform2f(SKLIT.u('uWear'), wr ? wr[0] : 0, wr ? wr[1] : 0);
        const lv = levelsOf(m, body);
        drawSet(lv[lodOf(m.slot, M.viewProj, h, detail)] || lv[0], 1, SKLIT);
      }
      // and the close-up figures, in the park's light: the low sun, the towers, the sky (the stands' close-up fans
      // below are lit by it too)
      const figLight = () => {
        const towers = [];
        for (let i = 0; i < 6; i++) towers.push({ p: [LPos[i * 3], LPos[i * 3 + 1], LPos[i * 3 + 2]], col: [LCol[i * 3], LCol[i * 3 + 1], LCol[i * 3 + 2]] });
        // by day with no low sun to cast (look.sunLight), the sky's own sun as the figures' key, as the clouds take it
        const skySun = !sunNow && dayNow > 0.05 ? { dir: (() => { const d = [look.sun[0] * 0.8, 0.6, look.sun[2] * 0.8], l = Math.hypot(...d) || 1; return d.map((v) => v / l); })(), col: [dayNow, dayNow * 0.97, dayNow * 0.9] } : null;
        return { towers, sun: sunNow || skySun, up: frameUp, dn: frameDn, night: look.night, comic: comicOn(), centre: [0, 0, 60] };
      };
      if (asFig.size) {
        const n = figs.draw(asFig, M, w, h, figLight(), worldT, inkOn, TEX.kit, TEX.logo || null);
        draws += n;
      }

      // the crowd
      if (crowd.length && !empty) {
        const share = crowdShare(), ready = fansReady();
        const cards = q.cards !== false && q.cards !== 0;
        splitCrowd(crowd, M, h, share, cards, nearPxOf(q), ready);
        if (ready) {
          gl.useProgram(CROWD.p);
          lights(CROWD, M.eye);
          shadows.bind(CROWD.u, 4, q.light !== 0 && q.light !== false ? 1 : 0);
          gl.uniformMatrix4fv(CROWD.u('uVP'), false, M.viewProj); cutUniforms(CROWD);
          gl.uniform4fv(CROWD.u('uLagH'), roarLag.home); gl.uniform4fv(CROWD.u('uLagA'), roarLag.away); gl.uniform1f(CROWD.u('uT'), roar.t); gl.uniform1f(CROWD.u('uMove'), roar.move); fanUniforms(CROWD);
          lookAtPlay(roar.t);
          gl.uniform3f(CROWD.u('uLook'), crowdLook.x, crowdLook.z, crowdLook.w); gl.uniform4fv(CROWD.u('uNear'), seatDrop);
          gl.uniform3fv(CROWD.u('uEyeC'), M.eye);
          // the far level, then the near one
          for (const [lv, near] of [[fanGpu.far, false], [fanGpu.near, true]]) {
            if (!crowd.some((d) => (near ? d.near : d.figs))) continue;
            bindFan(gl, CROWD, lv, crowd.towels ? 1 : 0);
            for (const d of crowd) {
              const k = near ? d.near : d.figs;
              if (!k) continue;
              gl.uniform1f(CROWD.u('uBase'), d.base); gl.bindVertexArray(near ? d.nearVao : d.vao);
              gl.drawElementsInstanced(gl.TRIANGLES, lv.n, gl.UNSIGNED_SHORT, 0, k); tris += lv.tris * k; draws++;
            }
          }
        }
        // and the far ones as cards, two triangles each
        if (crowd.some((d) => d.cards)) {
          gl.useProgram(CARD.p);
          lights(CARD, M.eye);
          gl.uniformMatrix4fv(CARD.u('uVP'), false, M.viewProj); cutUniforms(CARD);
          gl.uniform2f(CARD.u('uRoar'), roar.home, roar.away); gl.uniform4fv(CARD.u('uLagH'), roarLag.home); gl.uniform4fv(CARD.u('uLagA'), roarLag.away); gl.uniform1f(CARD.u('uT'), roar.t); gl.uniform1f(CARD.u('uMove'), roar.move); fanUniforms(CARD);
          gl.uniform3fv(CARD.u('uEyeC'), M.eye); gl.uniform4fv(CARD.u('uNear'), seatDrop);
          for (const d of crowd) {
            if (!d.cards) continue;
            gl.uniform1f(CARD.u('uBase'), d.base); gl.bindVertexArray(d.cardVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, d.cards); tris += 2 * d.cards; draws++;
          }
        }
        // and the biggest few as the close-up figure (gl/crowd-hd.js), doing what the bake would have them doing
        if (ready && crowd.hd && crowd.hd.length) {
          const R = crowdHD.records({ t: roar.t, move: roar.move, towel: !!crowd.towels, base: (c) => c.base,
            look: parkLook(crowdLook, roar.t, roar.move), heard: parkHeard(roarLag) });
          draws += figs.drawRecs(R, M, w, h, { ...figLight(), expo: PARK_FIGURES.fans }, inkOn);
        }
      }

      // what is see-through (the bowl's glass), over the rest
      gl.useProgram(LIT.p);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      drawSet(translucent, 0.32);
      if (inRoom && ro.glass !== false) { cutUniforms(LIT, 0); drawSet([room.glass], 0.06); cutUniforms(LIT); }
      // light added over the frame: the lamps' pools on the streets, the Curtain, then the spectacle
      gl.blendFunc(gl.ONE, gl.ONE);
      { const bf = ballFx(M.eye, ballGlowOn()); if (bf) drawSet([bf], 1); }
      { const gf = gen1Fx(M.eye); if (gf) drawSet([gf], 1); }
      if (city) {
        drawSet(city.glow, 1);
        if (city.curtain) {
          gl.useProgram(CURT.p); applyLinOut(gl, CURT.p, 1);
          gl.uniformMatrix4fv(CURT.u('uVP'), false, M.viewProj);
          gl.uniform1f(CURT.u('uTime'), 0);
          gl.bindVertexArray(city.curtain.vao); gl.drawArrays(gl.TRIANGLES, 0, city.curtain.n);
          tris += city.curtain.n / 3; draws++;
        }
      }
      {
        // the buildings' own lights: all of them on the top tier, no smoke below it, and no
        // searchlights at the bottom; a plume lit from below by the city once its lights are on,
        // and by the sky; and the crowd's camera flashes, with a city round the park or without
        const tier = q.city ?? 2;
        const cl = cityLights.draw(M, h, worldT, {
          on: look.lights, fogDens: q.fog ? look.fogDens : 0, fogH: NIGHT.fogH,
          lit: look.up.map((v, i) => v * 3 + look.glow[i] * 4 + PLUME.lit * look.lights), beams: tier >= 1, steam: tier >= 2,
          extra: flashBuf, extraN: flashPoints(),
        });
        tris += cl.tris; draws += cl.draws;
        // the lamps of the cars going by
        const sl = streets.drawLamps(M, h, worldT, streetLook(q));
        tris += sl.tris; draws += sl.draws;
        // the starlings over the city at dusk, dark against the sky
        const sb = birds.drawStarlings(M, h, worldT, birdLook(q));
        tris += sb.tris; draws += sb.draws;
        gl.blendFunc(gl.ONE, gl.ONE);
      }
      const fx = spectacle.draw(M, h, { fx: q.fx });
      tris += fx.tris; draws += fx.draws;
      // what falls and the bolts (each sets its own blend); nothing falls under a shut roof
      const wd = weather.draw(M, w, h, { fall: !underRoof });
      tris += wd.tris; draws += wd.draws;
      gl.depthMask(true); gl.disable(gl.BLEND);
      gl.bindVertexArray(null);

      // 3. the depth, out of the multisampled target before it's resolved; the comic look's lines
      // need it too (parkInkOf, null without the look)
      const pInk = parkInkOf(w);
      const D = (q.ao || q.dof > 0 || pInk) ? depthTarget(w, h) : null;
      if (D) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, hdr.drawFbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, D.fbo);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      }

      // resolve, and gather the bloom off the lamps
      const res = hdr.resolve({ bloom: 1, threshold: 1.0, knee: 0.5, linear: 0 });
      if (!res) return false;

      // 4. the occlusion, at half size
      const aoDiv = q.ao === true ? 2 : Math.max(1, +q.ao || 2);
      const ao = D && q.ao && ssao ? ssao.render(D.tex, Math.max(1, Math.round(w / aoDiv)), Math.max(1, Math.round(h / aoDiv)), ssaoConstants(M.proj), { radius: 2.0, bias: 0.05, slope: 3 }) : null;

      // 4b. the comic look's lines off the same depth (gl/ssao.js ink): the park, the stands, the
      // crowd and its cards, and inside each player where one part steps in front of another
      const inkTex = D && pInk && ssao ? ssao.ink(D.tex, w, h, ssaoConstants(M.proj), { step: pInk.step }) : null;

      // 5. the lens, the curve and the grade onto the canvas
      if (bc && bc.render({
        scene: res.scene, bloom: res.bloom, depth: D ? D.tex : null, ao, w, h, near: M.near, far: M.far,
        focus: Math.hypot(M.at[0] - M.eye[0], M.at[1] - M.eye[1], M.at[2] - M.eye[2]), dof: M.dof || 0, taps: q.dof,
        exposure: exposureOf(q), bloomK: q.bloom, aoK: q.aoK ?? 0.75, grade: q.grade, tube: q.tube, seed: 3.7, look: q.light !== 0 && q.light !== false,
        ink: inkTex ? { tex: inkTex, fade: pInk.fade, col: pInk.col } : null, out: outFbo(),
      })) {
        stats.tris = Math.round(tris); stats.draws = draws + 2;
        stats.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
        return true;
      }
      // no broadcast pass: the plain curve
      gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo());
      gl.viewport(0, 0, w, h);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(FINAL.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T2, res.scene); gl.uniform1i(FINAL.u('uScene'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(T2, res.bloom ? res.bloom[0] : res.scene); gl.uniform1i(FINAL.u('uB0'), 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(T2, res.bloom ? res.bloom[1] : res.scene); gl.uniform1i(FINAL.u('uB1'), 2);
      gl.uniform1f(FINAL.u('uBloom'), res.bloom ? api.quality.bloom : 0);
      gl.uniform1f(FINAL.u('uExp'), exposureOf(api.quality));
      gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); draws++;
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0);
      gl.enable(gl.DEPTH_TEST);
      stats.tris = Math.round(tris); stats.draws = draws;
      stats.ms = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
      return true;
    }

    function dispose() {
      try {
        shadows.dispose(); ssao?.dispose(); bc?.dispose(); spectacle.dispose(); weather.dispose(); cityLights.dispose(); streets.dispose(); birds.dispose();
        if (depth) { gl.deleteFramebuffer(depth.fbo); gl.deleteTexture(depth.tex); depth = null; }
        for (const t of Object.values(TEX)) gl.deleteTexture(t);
        gl.deleteTexture(boardTex);
        for (const d of [...opaque, ...translucent, ...lampDraws, ...shells, signDraw, ballDraw, fxDraw, matDraw, ...(jumboDraw ? [jumboDraw] : [])]) { gl.deleteVertexArray(d.vao); gl.deleteBuffer(d.st.buf); }
        dropCity();
        dropCrowd(homeCrowd); if (fullCrowd) dropCrowd(fullCrowd);
        dropFan(gl, fanGpu.far); dropFan(gl, fanGpu.near);
        dropRoom(); if (tvFbo) gl.deleteFramebuffer(tvFbo); if (readFbo) gl.deleteFramebuffer(readFbo);
        if (dress) for (const d of [...dress.opaque, dress.trophy, dress.table]) { gl.deleteVertexArray(d.vao); gl.deleteBuffer(d.st.buf); }
        gl.deleteVertexArray(cupDraw.vao); gl.deleteBuffer(cupDraw.st.buf);
        for (const body of bodies.values()) dropBody(body);
        bodies.clear();
        palette.dispose();
        hdr.dispose();
        // ⚠ NEVER ON A CONTEXT IT WAS HANDED: losing it would take the host (GLASS) down with the park
        loss.dispose();
        if (!opts.gl) gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch { /* a lost context has nothing left to free */ }
      lost = true; api.lost = true;
    }

    // A final (setFinal({ name }) or null): the park dressed for it (ballpark-mesh.js buildDress), its
    // logo painted with the final's name, a full house waving towels; setChampion(true) puts the
    // trophy out once the last out's made. The dress is built the first time a final asks for it.
    let final = null, champ = false, dress = null;
    function setFinal(f) {
      const on = !!(f && f.name);
      if (!on) { final = null; champ = false; crowd = homeCrowd; return; }
      if (!dress) {
        const d = buildDress(opts.venue);
        dress = { opaque: [...d.opaque].map(([key, b]) => ({ key, ...upload(b) })), trophy: { key: 'trophy', ...upload(d.trophy) }, table: { key: 'trophy', ...upload(d.table) } };
      }
      if (!final || final.name !== f.name) {
        if (TEX.finalLogo) gl.deleteTexture(TEX.finalLogo);
        TEX.finalLogo = texture(finalLogoCanvas(doc, f.name), { repeat: false, premul: true });
        loadHudFaces(doc).then(() => {
          if (lost || !final || final.name !== f.name) return;
          gl.deleteTexture(TEX.finalLogo); TEX.finalLogo = texture(finalLogoCanvas(doc, f.name), { repeat: false, premul: true });
          opts.onAsset?.();
        });
      }
      if (!fullCrowd) fullCrowd = crowdOf(buildPark(opts.venue, { full: true }).crowd, true);
      crowd = fullCrowd;
      final = { name: f.name };
    }

    // A ROOM ROUND THE SEAT (gl/booth-mesh.js): a box's suite, `spec` its stands section's `room`,
    // drawn with the park unless a render says { room: false }. Its big screen shows whatever
    // renderTv last drew: the whole frame drawn from another shot, then shrunk off the canvas into
    // the screen's texture before the real frame overwrites it. The canvas has no multisampling
    // (antialias: false above), which is what lets the blit scale.
    let room = null, tvTex = null, tvFbo = null, tvShot = false, overTex = null;
    const TV_W = 640, TV_H = 360;
    function dropRoom() {
      if (!room) return;
      for (const d of [room.solid, room.screen, room.glass, ...room.mats]) { gl.deleteVertexArray(d.vao); gl.deleteBuffer(d.st.buf); }
      if (overTex) { gl.deleteTexture(overTex); overTex = null; }
      room = null; tvShot = false;
    }
    function setRoom(spec) {
      dropRoom();
      if (!spec || !Array.isArray(spec.at)) return null;
      const L = boothLayout(spec), m = buildBooth(L);
      // each material its own batch, so its painted texture can repeat (booth-mesh.js BOOTH_TEXTURES)
      for (const key of m.textured.keys()) if (!TEX[key]) TEX[key] = texture(paintBoothTexture(doc, key), { af: 8 });
      room = { L, mats: [...m.textured].map(([key, b]) => ({ key, ...upload(b) })), solid: { key: 'room', ...upload(m.solid) }, screen: { key: 'tvscreen', emis: 1, ...upload(m.screen) }, glass: { key: 'roomglass', ...upload(m.glass) } };
      setRoomDim(roomDim);
      if (!tvTex) {
        tvTex = gl.createTexture();
        gl.bindTexture(T2, tvTex);
        gl.texImage2D(T2, 0, gl.RGBA8, TV_W, TV_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T2, k, v);
        tvFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, tvFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T2, tvTex, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        TEX.tvscreen = tvTex;
      }
      return L;
    }
    // setRoomDim(k): the suite's lamps turned down to k of full (0.12 to 1). The room's light is
    // baked into its emissive colours, so this is their uEmis; the screen keeps its own.
    let roomDim = 1;
    function setRoomDim(k) {
      roomDim = Math.max(0.12, Math.min(1, Number(k) || 1));
      if (!room) return roomDim;
      room.solid.emis = roomDim;
      for (const d of room.mats) d.emis = roomDim;
      return roomDim;
    }
    // setTvImage(src): a picture from somewhere else on the suite's screen, a TV_W by TV_H canvas
    // (stands.js puts the hockey there when there's no ballgame), in place of renderTv's shot
    function setTvImage(src) {
      if (!room || lost || !tvTex || !src || src.width !== TV_W || src.height !== TV_H) return false;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T2, tvTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texSubImage2D(T2, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      tvShot = true;
      return true;
    }
    // the broadcast's graphics (a canvas) laid over the suite's screen; leaves the screen's framebuffer bound
    function overTv(overlay) {
      if (!(overlay && overlay.width > 1)) return;
      if (!overTex) {
        overTex = gl.createTexture();
        gl.bindTexture(T2, overTex);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(T2, k, v);
      }
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(T2, overTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(T2, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, overlay);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, tvFbo);
      gl.viewport(0, 0, TV_W, TV_H);
      gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(OVER.p); gl.uniform1i(OVER.u('uOver'), 0);
      gl.bindVertexArray(emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
    // setTvTexture(tex, w, h, overlay): a picture already on this context (another park drawing into a core/target.js
    // target on it, gl-core.md phase 6) blitted onto the suite's screen on the GPU, its graphics over it: the rerun on a
    // box's screen, with no copy through a 2-D canvas (stands.js rerunOnScreen). False when it can't.
    let readFbo = null;
    function setTvTexture(tex, w, h, overlay = null) {
      if (!room || lost || !tvFbo || !tex || !(w > 0 && h > 0)) return false;
      readFbo ??= gl.createFramebuffer();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFbo);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, T2, tex, 0);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tvFbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, TV_W, TV_H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      overTv(overlay);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      tvShot = true;
      return true;
    }
    // renderTv(shot, overlay): `overlay` a canvas of the broadcast's graphics (the score bug, the
    // intro), stretched over the picture on the screen
    function renderTv(shot, overlay = null) {
      if (!room || lost || !render(shot, { room: false })) return false;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, outFbo());
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, tvFbo);
      gl.blitFramebuffer(0, 0, outW(), outH(), 0, 0, TV_W, TV_H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      overTv(overlay);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      tvShot = true;
      return true;
    }

    const api = {
      kind: 'gl', lost: false, seatFor, gl,
      // the target the frame goes into (core/target.js), or null for the canvas
      setOut: (t) => { out = t || null; }, get out() { return out; }, setTvTexture,
      // grade: 'arcade', 'broadcast' or 'none'; tube: the tube glass; and the full tier's keys
      // (diamond/quality.js): dpr, msaa, shadows (how many towers cast), ao (the occlusion's size
      // against the frame's), dof (the lens's taps), crowd (the share of the fans drawn), city (the
      // city's own lights), fx (the spectacle), birds and flashes. The view's governor sets them.
      quality: { bloom: 0.18, exposure: 1.0, grade: opts.grade || 'arcade', tube: !!opts.tube, fog: true, ...PARK_TIERS.full },
      // what casts the towers' shadows: the players, [{ slot, batches }], skinned from the palette
      casters: [],
      // setPose(slot, pose): a player into a pose from the rig's pose language, with at, yaw, scale;
      // setBall(point or null, back, grip): the ball, in the park's feet, where it was a shutter ago, and the pitch type a
      // hand holding it grips it for (figure-rig.js gripOf); setBats([{ knob, dir, id }]): the bats
      // let go of (diamond/loose-bat.js); setSpectacle(effects, t): the
      // payload's spectacle (diamond/spectacle.js) and the world's time to draw it at;
      // markDirt(marks): the game's marks into the infield (diamond/marks.js), resetDirt() a fresh one;
      // setHour(h): the park's light at an in-game hour (diamond/sky.js), null for the night;
      // setWeather(wx, { flash }): the weather over the park (diamond/weather.js), with no lightning
      // flash for less motion; setTime(t): the world's time, which what falls, the bolts and the
      // city's moving lights are drawn at
      // setRoof(shut): where the venue's roof is going (a payload's `roof`, 1 shut, 0 open; null
      // keeps it), the first one heard taken as where it is; `roof` is { p, to, moving } now, and the
      // view keeps drawing while it moves
      setRoof, get roof() { const now = clock(); return { p: roofT.at(now), to: roofT.to, moving: roofT.moving(now) }; },
      render, setBoard, setJumbo, setCast, setPose, idle, setBall, setBats, setSpectacle: (fx, t) => spectacle.set(fx, t), pump, setVenue, dispose, stats,
      // for the sandbox: the First Generation men on the field, where each one's head and feet are now
      // for the Pose Lab and the shots: a slot's joints as last posed (the rig's J), or undefined
      jointsOf: (slot) => joints.get(slot),
      gen1: () => gen1Slots.map(({ slot, g }) => ({ slot, name: g.name, order: g.order, head: joints.get(slot)?.head, pelvis: joints.get(slot)?.pelvis })),
      markDirt, resetDirt, smoothDirt, setMats, dirtStats, setHour, setMoon, setWeather, setSkyField, get look() { return look; },
      setTime: (t) => { worldT = Number.isFinite(t) ? t : 0; weather.setTime(worldT); },
      get cityLights() { return cityLights.counts; },
      get streets() { return streets.counts; },
      // the street camera on this venue's own crossing (diamond/streets.js streetShot), or null with
      // no city: where the fly-in before a game comes down to (diamond/camera.js approachShot)
      get streetCam() { return streetCam; },
      setCut, setRoom, setRoomDim, get roomDim() { return roomDim; }, renderTv, setTvImage, get room() { return room ? room.L : null; },
      setFinal, setChampion: (on) => { champ = !!on; if (!champ) setCup(null); }, setCup,
      // setEmpty(on): no game on, so the park draws without its players or its crowd
      setEmpty: (on) => { empty = !!on; }, get empty() { return empty; }, get final() { return final ? { ...final, champion: champ } : null; },
      // setFanColours(home, away): the two clubs' colours as linear [r, g, b], which 30% and 10%
      // of the fans wear (gl/crowd.js); null takes them off
      setFanColours: (home, away) => { fanKit.on = home && away ? 1 : 0; if (fanKit.on) { fanKit.home = [...home]; fanKit.away = [...away]; } },
      // setLightShow(show, t): a home run's light show (diamond/spectacle.js planLights) and the live
      // world's time to draw it at; null, or a time outside it, leaves the lights alone. `show` is
      // what lightsAt makes of the last one at the last time given, for the gates.
      setLightShow: (s, t) => { showPlan = s || null; showT = +t || 0; },
      get show() { return lightsAt(showPlan, showT); },
      setCrowd: (levels, t, move = true) => { roar.home = +levels?.[0] || 0; roar.away = +levels?.[1] || 0; roar.t = +t || 0; roar.move = move ? 1 : 0; roarLag.push(roar.t, roar.home, roar.away); },
      // bodies to build, and while the close-up figure is on, the gear of any body built before it was
      pending: () => queue.length + (PARK_FIGURES.on ? [...bodies.values()].filter((b) => !b.gear && b.c).length : 0),
      get park() { return park; },
      // what the city came to: { buildings, filler, lamps, tris, placed, bearing, … }, or null
      get city() { return city?.stats || null; },
      get players() { return bodies.size; },
    };
    // a bench's GPU time per pass (gl/core/timer.js): the park's frame, and the TV's
    return timeMethods(gl, api, [['render', 'park'], ['renderTv', 'parktv']]);
  }
}
