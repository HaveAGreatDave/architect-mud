// PAVEMENT PEOPLE AS INSTANCED MESHES, THEIR CLIPS BAKED INTO A TEXTURE.
//
// The close-up half of the street-actor layer. windshield.js decides who is drawn this way (anybody
// big enough on screen, on GLASS 2, once the bake has finished) and hands each of them over as a
// record in the solids list with `actor: 1`; context.js splits those out to here. A record with
// `lod: 1` is somebody a few pixels tall and draws the far body (actor3d.js bk.far), a second mesh on
// the same clips; smaller than RENDER_TUNE.actorFarPx is still the billboard drawActorFigure bakes.
//
// It is gl/fauna.js's scheme with two changes. The mesh is one skinned body from actor3d.js, and its
// clips live in two RGBA16F textures (positions and normals), a column per vertex and a band of rows
// per frame. And an instance can blend two clips, so somebody who stops walking settles into standing
// over a few hundred milliseconds instead of snapping to it.
//
// The shading is the camp shelters' rule from windshield.js: a key-light dot against the frame's own
// light direction, brighter faces toward the sky, and the blob's night dimming, all times the outfit
// colour. Fog, blending and depth are fauna.js's, so a person and a goose on the same pavement fade
// into the haze the same way.
//
// THE HEAD is its own program (HEAD_VERT, HEAD_FRAG): the bake's near body has none, and actor-head.js's
// skull, ears, neck and hair ride the head and neck bones the bake writes (bk.bones), with a face from
// the baked atlas (actor-faces.js) tinted per person. A record's `hl` is its head level (headLevelFor);
// one instanced draw per level for the skulls and one per level and hair style for the hair, drawn
// from one instance buffer sorted that way. docs/proposals/street-figure-heads.md is the plan.
import { HOUSE, TURN_INK } from './house-style.js';
import { viewProjMatrix, viewMatrix } from './camera.js';
import { makeVertexStream } from './stream.js';
import { ACTOR_BAKE, actorBakeReady, actorBakeReset, actorBakeStep, actorSilhouette, actorOutfitReady, ACTOR_HEAD_BONES } from '../actor3d.js';
import { headMesh, hairMesh, HEAD_LEVELS, HAIR_STYLES, FACE, HAIRLINE_GLSL } from '../actor-head.js';
import { faceLeaned } from '../form-normals.js';
import { headMorphBuilder } from '../head-morph.js';
import { FACE_ATLAS, FACE_GLSL } from '../actor-faces.js';
import { createFaceAtlasFeed, HALF_ATLAS } from './face-atlas.js';
import { texture2D as coreTexture2D, filterBound } from './core/texture.js';
import { declareProgram, takeWarm } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { LIGHTGRID_GLSL, LIGHTGRID_UNIFORMS, bindNoLightGrid } from './lightgrid.js';
import { TOON_GLSL, TOON_INK_GLSL, TOON_INK_UNIFORMS, bindToonInk } from './toon.js';
import { createActorSmoke } from './actor-smoke.js';
// a clip only the close-up figure has, for the moment before that figure's ready: somebody falling lies out flat, not stood in the air
const STAND_IN = { skyFall: 'swim', skyTrack: 'swim', skyHead: 'swim' };
// and somebody getting on a bike or into a car (actor-rides.js) isn't drawn at all: laid out at the saddle, any clip the
// crowd has would stand them up through the machine
// A fall plays once and is held at its end. The bake blends each frame into the next and the last back into the first, so
// at 0.999 a fallen body was standing on guard again: its phase stops at the last frame baked.
const HELD = new Set(['die']);
export const phaseHeld = (clip, len, ph) => (HELD.has(clip) ? Math.min(ph || 0, (len - 1) / len) : ph || 0);
const sizeOf = (r, clips) => (/^(bikeOn|carIn)/.test(r.clip || '') && !clips[r.clip] ? 0 : r.s);

// Per instance: x, y, z, tiles per metre | clip A row0, frames, phase, heading | clip B row0, frames,
// phase, share of B | coat rgb | trousers rgb | skin rgb | hair rgb | shoes rgb | brightness, alpha |
// materials (coat + trousers·8 + shoes·64, ACTOR_MATERIAL codes) | body (actor3d.js bodyOf) | tumble
const STRIDE = 38;
// A person knocked flying (windshield.js streetRag) turns as a whole: `tumble` is a horizontal axis (x, y),
// an angle in radians and the height in tiles it turns about, over their feet. All zero is upright, so
// every record that doesn't set it is drawn as before. Body and head both read it, so the head stays on.
const TUMBLE_GLSL = `
in vec4 iTumble;
vec3 tumbleV(vec3 v) {
  if (iTumble.z == 0.0) return v;
  vec3 k = normalize(vec3(iTumble.xy, 0.0) + vec3(1e-6, 0.0, 0.0));
  float c = cos(iTumble.z), s = sin(iTumble.z);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}
vec3 tumbleP(vec3 o) { vec3 pv = vec3(0.0, 0.0, iTumble.w); return tumbleV(o - pv) + pv; }
`;
// Units no other layer binds: 0-5 are the world pass's, 7 is fauna.js's pose, 8-17 are the
// murmuration's simulation and its drawing.
const POS_UNIT = 20, NRM_UNIT = 21;
// The look: 1 is seams, grime and the fuller light (see FRAG), 0 the flat shading as first shipped.
// `mat` 1 lights each garment as what it's made of (satin, leather, vinyl, metal; see envAt), 0 lights
// everything as cloth. Flip either from the console to compare.
const ACTOR_LOOK = { on: 1, mat: 1 };
// A record's turn in a fight for the ink pass (OUTLINE_GLSL): 1 yours, 2 theirs, 0 the house line (at rest, or none)
const turnSel = (t) => (t === 'you' ? 1 : t === 'them' ? 2 : 0);
const INK_COLS = new Float32Array(9);

// THE OUTLINE (always on: every figure has the house line, whatever the comic setting). The figure is
// drawn twice, first in ink: each vertex set back along the eye's ray by uOut.w metres and pushed out
// along its normal by uOut.x metres on the screen, held between uOut.y and uOut.z pixels, so the line
// shows round the edge and the lit figure covers the inside. As gl/figure-hd.js does it for the
// close-up figure; uOut.x 0 is the lit pass.
// WHOSE TURN IN A FIGHT (docs/proposals/fight-timeline.md, house-style.js TURN_INK): a record's turn rides in spare bits
// of an attribute it already has (the body's iLit.z past the materials' nine, the head's iHead.w), and on the ink pass
// the vertex shader puts the line's colour in a colour varying the ink pass doesn't otherwise read (vColor, vSkin), so
// there's no new attribute (the program is at WebGL's sixteen) and no new varying. uTurnCol: the house ink, yours,
// theirs; the acting line is uTurnWide times as wide.
const OUTLINE_GLSL = `
uniform vec4 uOut;
uniform vec2 uOutRes;
uniform vec3 uTurnCol[3];
uniform float uTurnWide;
vec4 outlined(vec3 w, vec3 nw, vec3 toEye, float k, vec4 clip, int turn) {
  if (uOut.x <= 0.0) return clip;
  vec3 wb = w - normalize(toEye) * uOut.w * k;
  vec4 c = uViewProj * vec4(wb, 1.0), cn = uViewProj * vec4(wb + normalize(nw) * uOut.x * k, 1.0);
  if (c.w <= 0.0) return clip;
  vec2 d = (cn.xy / max(cn.w, 1e-3) - c.xy / c.w) * uOutRes * 0.5;
  float L = length(d);
  vec2 dir = L > 1e-4 ? d / L : vec2(0.0);
  c.xy += dir * clamp(L, uOut.y, uOut.z) * (turn > 0 ? uTurnWide : 1.0) / (uOutRes * 0.5) * c.w;
  return c;
}`;
const VERT = `#version 300 es
precision highp float;
precision highp int;
// x the material slot; on an outfit body y and z its two bones and w the first one's weight (a silhouette's
// buffer gives x alone). One attribute, not two: ANGLE counts gl_VertexID among the sixteen
in vec4 aMat;
in vec3 aRest;
in vec4 aBody;
in vec4 iBody;
in vec4 iPos;
in vec4 iClipA;
in vec4 iClipB;
in vec3 iCoat;
in vec3 iLegs;
in vec3 iSkin;
in vec3 iHair;
in vec3 iShoe;
// brightness, alpha, and the garments' materials (coat + trousers·8 + shoes·64), one attribute: the program is at
// WebGL's limit with the outfit bodies' normal (aNrm)
in vec3 iLit;
uniform highp sampler2D uPosT;
uniform highp sampler2D uNrmT;
uniform int uW;
uniform int uRows;
uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
// 1 in the main pass while gl/street-hd.js draws the nearest people close up: a record it draws comes with its
// brightness negative (iLit.x), and is put off the screen here, and out of the ink's depth prepass (drawDepth). The
// mirror keeps it.
uniform float uHideHD;
${OUTLINE_GLSL}
${TUMBLE_GLSL}
out vec3 vColor;
out vec3 vN;
out vec3 vNv;
out vec3 vRest;
flat out int vMat;
flat out int vMk;
out vec3 vNm;
out vec3 vW;
out vec3 vWT;
out vec3 vToEye;
out float vFog;
out float vAlpha;
out float vLum;
ivec2 texel(int f) { return ivec2(gl_VertexID % uW, f * uRows + gl_VertexID / uW); }
// uSkin 1: an outfit body (actor3d.js actorOutfitBody), its bind position on aRest with two bones a vertex, skinned here
// from the bake's bone matrices (bk.skel: a row a frame, three texels a bone), which are then on uPosT.
// uW is the bone count. 0: a silhouette's baked vertices, as before.
uniform int uSkin;
in vec3 aNrm;
vec3 boneP(int f, int b, vec4 q) {
  return vec3(dot(texelFetch(uPosT, ivec2(b * 3, f), 0), q), dot(texelFetch(uPosT, ivec2(b * 3 + 1, f), 0), q), dot(texelFetch(uPosT, ivec2(b * 3 + 2, f), 0), q));
}
void skinAt(int f, vec3 bp, out vec3 p, out vec3 n) {
  int b0 = int(aMat.y + 0.5), b1 = int(aMat.z + 0.5);
  float w = aMat.w;
  p = boneP(f, b0, vec4(bp, 1.0)) * w + boneP(f, b1, vec4(bp, 1.0)) * (1.0 - w);
  n = boneP(f, b0, vec4(aNrm, 0.0)) * w + boneP(f, b1, vec4(aNrm, 0.0)) * (1.0 - w);
}
// One clip at one phase: the two baked frames either side of it, blended.
void clipAt(vec4 c, out vec3 p, out vec3 n) {
  float fr = fract(c.z) * c.y;
  int f0 = int(fr);
  int f1 = f0 + 1;
  if (float(f1) >= c.y) f1 = 0;
  float t = fr - float(f0);
  int b = int(c.x + 0.5);
  if (uSkin == 1) {
    // their body type before the pose, along the bind normal (the baked path does it after)
    vec3 bp = aRest + aNrm * dot(aBody, iBody), p0, n0, p1, n1;
    skinAt(b + f0, bp, p0, n0);
    skinAt(b + f1, bp, p1, n1);
    p = mix(p0, p1, t);
    n = mix(n0, n1, t);
    return;
  }
  p = mix(texelFetch(uPosT, texel(b + f0), 0).xyz, texelFetch(uPosT, texel(b + f1), 0).xyz, t);
  n = mix(texelFetch(uNrmT, texel(b + f0), 0).xyz, texelFetch(uNrmT, texel(b + f1), 0).xyz, t);
}
void main() {
  if (iLit.x < 0.0 && uHideHD > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p;
  vec3 n;
  clipAt(iClipA, p, n);
  if (iClipB.w > 0.0) {
    vec3 pb;
    vec3 nb;
    clipAt(iClipB, pb, nb);
    p = mix(p, pb, iClipB.w);
    n = mix(n, nb, iClipB.w);
  }
  // their body type: the bake's one body moved along its normals, by how much of each type they are
  if (uSkin == 0) p += normalize(n) * dot(aBody, iBody);
  // The mesh faces +Z with its left hand on +X and Y up. Here forward is the heading on the ground
  // plane, up is world z, and left is forward turned the way the camera's own left is (see makeCam:
  // screen right for a forward of (sin h, -cos h) is (cos h, sin h)).
  vec3 F = vec3(cos(iClipA.w), sin(iClipA.w), 0.0);
  vec3 L = vec3(F.y, -F.x, 0.0);
  vec3 w = iPos.xyz + tumbleP((F * p.z + L * p.x + vec3(0.0, 0.0, p.y)) * iPos.w);
  vN = tumbleV(F * n.z + L * n.x + vec3(0.0, 0.0, n.y));
  // The normal in camera space, whose z is straight ahead, for the rim light.
  vNv = mat3(uView) * vN;
  vRest = aRest;
  int m = int(aMat.x + 0.5);
  vMat = m;
  // The garment's material, three bits apiece for coat, trousers and shoes. Skin and hair are 0.
  int pk = int(iLit.z + 0.5);
  vMk = m == 1 ? pk & 7 : m == 2 ? (pk >> 3) & 7 : m == 3 ? (pk >> 6) & 7 : 0;
  int turn = min((pk >> 9) & 3, 2);
  // For the reflections: the normal in the mesh's own frame (to pick a weave's plane), the position
  // in metres (the weave's bump is in metres), and the way back to the eye. The view matrix is a
  // rotation and a translation, so the eye is minus the translation turned back.
  vNm = n;
  vW = w / iPos.w;
  vWT = w;
  vToEye = -transpose(mat3(uView)) * uView[3].xyz - w;
  vColor = m == 0 ? iSkin : m == 1 ? iCoat : m == 2 ? iLegs : m == 3 ? iShoe
         : m == 4 ? iHair : m == 5 ? vec3(0.035) : iSkin * vec3(0.78, 0.55, 0.55);
  if (uOut.x > 0.0) vColor = uTurnCol[turn];   // the ink pass: the line's colour (OUTLINE_GLSL)
  vLum = abs(iLit.x);
  vAlpha = iLit.y;
  vec4 clip = uViewProj * vec4(w, 1.0);
  gl_Position = outlined(w, vN, vToEye, iPos.w, clip, turn);
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vColor;
in vec3 vN;
in vec3 vNv;
in vec3 vRest;
flat in int vMat;
flat in int vMk;
in vec3 vNm;
in vec3 vW;
in vec3 vWT;
in vec3 vToEye;
in float vFog;
in float vAlpha;
in float vLum;
uniform vec3 uFog;
uniform vec3 uKeyDir;
uniform float uLook;
uniform float uMat;
uniform float uTop;
// The city's lights (world.js pickLights), in the tile frame vWT is in. 0 lights: nothing added.
uniform int uWLN;
// The wall's night dim (world.js nightDim). The figure's own vLum floors at 0.62, the walls go to
// 1 - nightDark; this brings a figure in an unlit lot down to the wall beside them. 1 is off.
uniform float uDim;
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
// The cel look (RENDER_TUNE.glToon, glInk), the walls' (gl/toon.js). ⚠ toonBands only behind uToon.
${TOON_GLSL}
${TOON_INK_GLSL}
out vec4 outColor;
float h1(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h1(i), h1(i + vec3(1, 0, 0)), f.x), mix(h1(i + vec3(0, 1, 0)), h1(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h1(i + vec3(0, 0, 1)), h1(i + vec3(1, 0, 1)), f.x), mix(h1(i + vec3(0, 1, 1)), h1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float line(float x, float w) { return 1.0 - smoothstep(0.0, w, abs(x)); }
float sq(float x) { return x * x; }
// What a shiny garment sees, with no environment map: ground below, sky above (the colours the
// ambient light already uses), a bright band where they meet, the key as a soft box, and at night a
// band of the city's lights on the horizon. Rougher blurs the lot. World z is up.
vec3 envAt(vec3 R, float rough, vec3 keyC, float nightK) {
  float w = mix(0.05, 0.5, rough);
  vec3 sky = vec3(0.46, 0.5, 0.58), gnd = vec3(0.34, 0.29, 0.24);
  vec3 c = mix(gnd * 0.6, sky * 1.1, smoothstep(-w, w, R.z));
  c += mix(sky, keyC, 0.5) * 0.45 * exp(-sq(R.z / (w + 0.06)));
  c += mix(keyC, vec3(0.2, 0.3, 0.45), 0.5) * nightK * 0.9 * exp(-sq((R.z - 0.05) / (w + 0.12)));
  float kd = max(dot(R, uKeyDir), 0.0);
  return c + keyC * (pow(kd, mix(90.0, 5.0, rough)) * mix(5.0, 0.8, rough) + 0.8 * kd * kd);
}
// Distance to a diamond lattice s metres across, in 0..0.5 of a cell.
float diamond(vec2 p, float s) {
  vec2 g = abs(fract(vec2(p.x + p.y, p.x - p.y) / s) - 0.5);
  return min(g.x, g.y);
}
// Bump from a height field by screen derivatives. p and h are both in metres.
vec3 bump(vec3 n, vec3 p, float h) {
  vec3 dx = dFdx(p), dy = dFdy(p);
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * n - g);
}
uniform float uOutOn;
uniform vec3 uOutCol;
void main() {
  if (uOutOn > 0.5) { if (vAlpha <= 0.002) discard; outColor = vec4(mix(vColor, uFog, vFog) * vAlpha, vAlpha); return; }
  if (vAlpha <= 0.002) discard;
  vec3 n = normalize(vN);
  vec3 col = vColor;
  float lit = clamp(0.5 + dot(n, uKeyDir) * 0.5, 0.0, 1.0);
  if (uToon > 0.0) lit = mix(lit, toonBands(lit, uToonBands), uToon);
  float up = max(n.z, 0.0);
  float k = 0.52 + 0.48 * (lit * (1.0 - up) + 0.86 * up);
  vec3 c = col * k;
  if (uLook > 0.5) {
    // Detail hung on the rest shape (mesh space, y up), so it rides the cloth. The seed is the
    // outfit colour itself: the same person keeps the same pattern, and it says nothing new.
    vec3 r = vRest;
    int m = vMat;
    float seed = dot(vColor, vec3(91.7, 37.3, 13.1));
    float grime = vnoise(r * 18.0 + seed) * 0.6 + vnoise(r * 55.0 + seed) * 0.4;
    bool skinLike = m == 0 || m == 6;
    if (m == 1) {
      float front = step(0.0, r.z);
      col *= 1.0 - 0.45 * line(r.x, 0.006) * front;
      col *= 1.0 - 0.35 * line(r.y - 0.88, 0.004) * step(0.05, abs(r.x)) * step(abs(r.x), 0.15) * front;
      float btn = line(r.x - 0.02, 0.01) * line(fract(r.y * 9.0) - 0.5, 0.08) * front * step(0.9, r.y) * step(r.y, 1.35);
      col = mix(col, vec3(0.08), btn * 0.8);
      if (fract(seed * 3.1) > 0.82) col *= 0.9 + 0.1 * step(0.5, fract(r.y * 14.0)) + 0.06 * step(0.5, fract(r.x * 14.0));
      col = mix(col, col * vec3(0.62, 0.55, 0.45), (1.0 - smoothstep(0.55, 1.0, r.y)) * grime * 0.8);
    } else if (m == 2) {
      if (fract(seed * 7.3) > 0.8) col *= 0.88 + 0.12 * step(0.5, fract(r.y * 40.0));
      col = mix(col, col * 1.25 + 0.03, line(r.y - 0.5, 0.06) * step(0.0, r.z) * grime * 0.6);
      col = mix(col, vec3(0.2, 0.17, 0.13), (1.0 - smoothstep(0.03, 0.18, r.y)) * grime * 0.6);
    } else if (m == 3) {
      col = mix(col, vec3(0.1, 0.09, 0.08), 1.0 - smoothstep(0.018, 0.028, r.y));
    } else if (skinLike) {
      col *= 0.94 + 0.08 * vnoise(r * 90.0);
    }
    // The garment's material: 0 cloth, 1 satin, 2 leather, 3 vinyl, 4 metal (ACTOR_MATERIAL). Its
    // surface detail is a bump in metres, faded out before it's smaller than a pixel, where it
    // would only glitter.
    int mk = uMat > 0.5 ? vMk : 0;
    if (mk > 0) {
      float fw = length(fwidth(r));
      float h = 0.0;
      vec2 p2 = abs(vNm.x) > abs(vNm.z) ? vec2(r.z, r.y) : vec2(r.x, r.y);
      if (mk == 4) {
        // Lame: a quilted diamond lattice, sunk at the lines and puffed in the cells.
        float d = diamond(p2, 0.008);
        h = (0.00012 * smoothstep(0.0, 0.25, d) - 0.00014 * (1.0 - smoothstep(0.0, 0.06, d))) * (1.0 - smoothstep(0.00064, 0.002, fw));
      } else if (mk == 2) {
        // Leather: grain, and the odd crease where it bends.
        h = (0.0003 * vnoise(r * 700.0) * (1.0 - smoothstep(0.0005, 0.0015, fw))) + 0.0008 * smoothstep(0.7, 0.9, vnoise(r * 40.0 + seed));
      } else if (mk == 1) {
        h = 0.0002 * sin(p2.y * 900.0 + vnoise(r * 30.0) * 6.0) * (1.0 - smoothstep(0.0003, 0.001, fw));
      }
      n = bump(n, vW, h);
    }
    // Wrap key, sky over warm ground, fake occlusion, a rim off the camera and a little sheen on
    // skin. How dark the night is comes from the figure's own dimming, so the billboard still matches.
    float night = clamp(1.0 - vLum, 0.0, 1.0);
    float wrap = max(0.0, (dot(n, uKeyDir) + 0.35) / 1.35);
    // The cel look: the key in flat steps, and the shade side taken down as the walls' is.
    if (uToon > 0.0) { wrap = mix(wrap, toonBands(min(wrap, 0.999), uToonBands), uToon); col *= mix(1.0, mix(TOON_SHADE, 1.0, wrap), uToon); }
    vec3 amb = mix(vec3(0.34, 0.29, 0.24), vec3(0.46, 0.5, 0.58), n.z * 0.5 + 0.5);
    vec3 keyC = mix(vec3(0.62, 0.58, 0.52), vec3(0.6, 0.48, 0.34), night);
    float ao = mix(0.6, 1.0, smoothstep(0.0, 0.3, r.y));
    ao *= 1.0 - 0.3 * line(r.y - 0.93, 0.08) * (1.0 - smoothstep(0.03, 0.09, abs(r.x)));
    ao *= 1.0 - 0.25 * step(abs(r.x), 0.24) * step(0.18, abs(r.x)) * line(r.y - uTop * 0.75, 0.1);
    float rim = pow(1.0 - abs(normalize(vNv).z), 3.0);
    vec3 rimC = mix(vec3(0.12, 0.13, 0.15), vec3(0.2, 0.3, 0.45), night);
    c = col * (amb * ao + keyC * wrap) + rim * rimC;
    if (skinLike) c += keyC * pow(max(dot(n, normalize(uKeyDir + vec3(0.0, 0.0, 1.0))), 0.0), 24.0) * 0.1;
    if (mk > 0) {
      vec3 v = normalize(vToEye);
      float ndv = max(dot(n, v), 0.0);
      float fr = pow(1.0 - ndv, 5.0);
      float mr = mk == 1 ? 0.42 : mk == 2 ? 0.55 : mk == 3 ? 0.1 : 0.36;
      // vLum bottoms out at 0.62 at night, so night itself only reaches 0.38.
      vec3 E = envAt(reflect(-v, n), mr, keyC, clamp(night / 0.38, 0.0, 1.0)) * ao;
      if (mk == 4) {
        // Metal has next to no diffuse: its colour is the colour of what it reflects.
        c = col * amb * ao * 0.15 + mix(col, vec3(1.0), fr * 0.5) * E + rim * rimC * 0.3;
      } else {
        // Satin's sheen takes the fibre's colour and brightens where the cloth turns away;
        // leather and vinyl reflect white, vinyl hard.
        float kr = mk == 1 ? mix(0.06, 0.5, fr) + 0.12 * sq(1.0 - ndv) : mk == 2 ? mix(0.035, 0.3, fr) : mix(0.05, 0.8, fr);
        vec3 tint = mk == 1 ? mix(vec3(1.0), col / max(0.05, max(col.r, max(col.g, col.b))), 0.7) : vec3(1.0);
        c = c * (1.0 - kr) + tint * E * kr * (mk == 3 ? 1.6 : 1.0);
      }
    }
  }
  c *= vLum;
  c *= min(1.0, uDim / mix(1.0, 0.62, clamp((1.0 - vLum) / 0.38, 0.0, 1.0)));
  // ── THE STREETLIGHT ON THEM ──────────────────────────────────────────────
  // A figure under a lamp takes its colour on the side facing it, coloured by what they wear, so
  // somebody walking past a sign at night is lit by it and dark again beyond it.
  if (uLGOn == 1) {
    // Every light whose reach covers this cell (gl/lightgrid.js, the wall's grid), not the twelve.
    uvec2 hc = lgCell(vWT.xy);
    for (uint k = 0u; k < hc.y; k++) {
      int li = lgAt(hc.x + k);
      vec3 P = lgP(li).xyz, LC = lgY(li).yzw;
      float LR = (lgY(li).x > 0.0 ? lgY(li).x : lgX(li).w);
      vec3 d = P - vWT;
      float dist = length(d);
      float att = clamp(1.0 - dist / max(0.001, LR), 0.0, 1.0);
      if (att <= 0.0) continue;
      float diff = max(0.0, (dot(n, d / max(0.001, dist)) + 0.4) / 1.4);
      c += col * LC * (att * att * diff * 1.6);
    }
  } else {
    for (int i = 0; i < 12; i++) {
      if (i >= uWLN) break;
      vec3 d = uWLP[i] - vWT;
      float dist = length(d);
      float att = clamp(1.0 - dist / max(0.001, uWLR[i]), 0.0, 1.0);
      if (att <= 0.0) continue;
      float diff = max(0.0, (dot(n, d / max(0.001, dist)) + 0.4) / 1.4);
      c += col * uWLC[i] * (att * att * diff * 1.6);
    }
  }
  // A figure is paint, not light, and the bloom takes anything over 1 for an emitter (HDR_TUNE in
  // world.js), so an orange coat under a warm lamp glowed like a sign. Scaled down rather than
  // clamped per channel, so the coat stays orange instead of going yellow.
  c /= max(1.0, max(c.r, max(c.g, c.b)));
  c = inkMix(c, length(vToEye));
  c = mix(c, uFog, vFog);
  outColor = vec4(c * vAlpha, vAlpha);
}`, 'outColor');

// ── THE HEAD ────────────────────────────────────────────────────────────────────────────────────────
// Per instance: x, y, z, tiles per metre | clip A row0, frames, phase, heading | clip B row0, frames,
// phase, share of B | skin rgb | hair rgb | lips rgb | lipstick rgb | iris rgb | brightness, alpha,
// layout + 32 · hair style, makeup | tumble | sculpted head (-1 the plain one), weight (-1 none), own face's slot
// (-1 the layout's), unused. The clips are the body's, so the head is where the body has it.
const HSTRIDE = 39;
// Units nothing else binds: the body has 20 and 21, cloth 24 and 25.
// The head's sculpts (head-morph.js) share 26 with cloth's ink: each binds its own per draw.
// The own faces share 25 with cloth's tag texture, which cloth binds per draw too.
const BONE_UNIT = 22, FACE_UNIT = 23, INK_UNIT = 27, MORPH_UNIT = 26, OWN_UNIT = 25;
// The street's people's outline: `m` metres of a person wide on the screen, held between `px`
// pixels of a 900-tall picture, set `back` metres behind them. Always on: a figure reads by its line
// at every distance, the comic look or not (docs/proposals/hd-figure.md).
// The crowd's heads take each person's sculpted head (head-morph.js); `HEAD_MORPH.on = false` from the console draws
// everybody with the plain head again (a level already built keeps its table until the page reloads).
// People's own faces: the close-up figure's brows, mouth, facial hair and smile painted on the atlas's layout
// (face-worker.js) for heads at L0 and L1, in a texture of `cols` x `rows` half-size cells kept by last use.
// `OWN_FACES.on = false` from the console goes back to the layouts. Off on phones, which keep the half atlas.
export const OWN_FACES = { on: true, cols: 8, rows: 8, inFlight: 2, keep: 160, painted: 0, failed: 0 };
if (typeof globalThis !== 'undefined') globalThis.__ownFaces = OWN_FACES;
// The painted cells, kept for every layer by key (oldest out past `keep`), and the worker that paints them.
// The worker is ended once it's had nothing to paint for a while, and made again for the next face.
const ownFaces = { cells: new Map(), asked: new Set(), worker: null, rest: 0, broken: typeof Worker !== 'function' };
function askOwnFace(key, F, ink) {
  if (ownFaces.asked.has(key) || ownFaces.asked.size >= OWN_FACES.inFlight) return;
  if (!ownFaces.worker) {
    try {
      ownFaces.worker = new Worker(new URL('../face-worker.js', import.meta.url), { type: 'module' });
      ownFaces.worker.onerror = () => { ownFaces.broken = true; };
      ownFaces.worker.onmessage = (e) => {
        const { key: k, cell, error } = e.data || {};
        ownFaces.asked.delete(k);
        clearTimeout(ownFaces.rest);
        ownFaces.rest = setTimeout(() => { if (!ownFaces.asked.size && ownFaces.worker) { ownFaces.worker.terminate(); ownFaces.worker = null; } }, 20000);
        if (error || !cell) { OWN_FACES.failed++; return; }
        ownFaces.cells.set(k, cell);
        if (ownFaces.cells.size > OWN_FACES.keep) ownFaces.cells.delete(ownFaces.cells.keys().next().value);
        OWN_FACES.painted++;
      };
    } catch { ownFaces.broken = true; return; }
  }
  ownFaces.asked.add(key);
  ownFaces.worker.postMessage({ key, layout: F.layout | 0, own: F.own, ink });
}
export const HEAD_MORPH = { on: true, built: [] };   // `built[lv]` once a level's table is up
if (typeof globalThis !== 'undefined') globalThis.__headMorph = HEAD_MORPH;
export const OUTLINE = { on: true, m: 0.014, px: [1.2, 3.0], back: 0.03 };
const f4 = (v) => v.toFixed(4);

const HEAD_VERT = `#version 300 es
precision highp float;
precision highp int;
in vec3 aP;
in vec3 aN;
// The feature (7 skin, 8 ears, 9 hair, 12 neck), how much the vertex rides the head rather than the
// neck, and an ear's hollow.
in vec3 aFW;
in vec4 iPos;
in vec4 iClipA;
in vec4 iClipB;
in vec3 iSkin;
in vec3 iHair;
in vec3 iLip;
in vec3 iLipstick;
in vec3 iIris;
in vec4 iFace;
in vec4 iHead;
uniform highp sampler2D uBones;
// The sculpts' offsets (head-morph.js): a texel a vertex, two rows a head and weight. Off for the hair.
uniform highp sampler2D uMorph;
uniform float uMorphOn;
uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uHideHD;
${OUTLINE_GLSL}
${TUMBLE_GLSL}
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
out vec3 vN;
out vec3 vNv;
out vec3 vRest;
out vec3 vWT;
out vec3 vToEye;
flat out vec3 vSkin;
flat out vec3 vHair;
flat out vec3 vLip;
flat out vec3 vLipstick;
flat out vec3 vIris;
// The ear's hollow on an ear, how much of the face texture applies on the skull; the fog; the
// brightness; the alpha.
out vec4 vMisc;
// The layout, the makeup, the hair style and the feature.
flat out vec4 vFace;
// The own face's slot (-1 the layout's cell).
flat out float vOwn;
// A bone's matrix on one baked row: three texels, its rows [m00 m01 m02 tx] and so on.
mat4 boneOf(int row, int at) {
  vec4 r0 = texelFetch(uBones, ivec2(at, row), 0);
  vec4 r1 = texelFetch(uBones, ivec2(at + 1, row), 0);
  vec4 r2 = texelFetch(uBones, ivec2(at + 2, row), 0);
  return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
}
// The two frames either side of a clip's phase, blended: the body's clipAt, for a bone.
mat4 boneAt(vec4 c, int at) {
  float fr = fract(c.z) * c.y;
  int f0 = int(fr);
  int f1 = f0 + 1;
  if (float(f1) >= c.y) f1 = 0;
  float t = fr - float(f0);
  int b = int(c.x + 0.5);
  return boneOf(b + f0, at) * (1.0 - t) + boneOf(b + f1, at) * t;
}
void main() {
  if (iFace.x < 0.0 && uHideHD > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  mat4 MH = boneAt(iClipA, ${ACTOR_HEAD_BONES.head});
  mat4 MN = boneAt(iClipA, ${ACTOR_HEAD_BONES.neck});
  if (iClipB.w > 0.0) {
    MH = MH * (1.0 - iClipB.w) + boneAt(iClipB, ${ACTOR_HEAD_BONES.head}) * iClipB.w;
    MN = MN * (1.0 - iClipB.w) + boneAt(iClipB, ${ACTOR_HEAD_BONES.neck}) * iClipB.w;
  }
  // The person's own sculpted head at their weight: the offsets either side of it, blended.
  vec3 rp = aP, rn = aN;
  if (uMorphOn > 0.5 && iHead.x >= 0.0) {
    float wt = iHead.y;
    int a0 = 0, a1 = 0;
    float t = 0.0;
    if (wt >= 0.0) { if (wt < 0.5) { a0 = 1; a1 = 2; t = wt * 2.0; } else { a0 = 2; a1 = 3; t = (wt - 0.5) * 2.0; } }
    int r0 = (int(iHead.x + 0.5) * 4 + a0) * 2, r1 = (int(iHead.x + 0.5) * 4 + a1) * 2;
    rp += mix(texelFetch(uMorph, ivec2(gl_VertexID, r0), 0).xyz, texelFetch(uMorph, ivec2(gl_VertexID, r1), 0).xyz, t);
    rn = normalize(rn + mix(texelFetch(uMorph, ivec2(gl_VertexID, r0 + 1), 0).xyz, texelFetch(uMorph, ivec2(gl_VertexID, r1 + 1), 0).xyz, t));
  }
  vec3 p = mix((MN * vec4(rp, 1.0)).xyz, (MH * vec4(rp, 1.0)).xyz, aFW.y);
  vec3 n = normalize(mix(mat3(MN) * rn, mat3(MH) * rn, aFW.y));
  // Onto the ground plane exactly as the body's VERT does it.
  vec3 F = vec3(cos(iClipA.w), sin(iClipA.w), 0.0);
  vec3 L = vec3(F.y, -F.x, 0.0);
  vec3 w = iPos.xyz + tumbleP((F * p.z + L * p.x + vec3(0.0, 0.0, p.y)) * iPos.w);
  vN = tumbleV(F * n.z + L * n.x + vec3(0.0, 0.0, n.y));
  vNv = mat3(uView) * vN;
  vRest = rp;
  vWT = w;
  vToEye = -transpose(mat3(uView)) * uView[3].xyz - w;
  vSkin = iSkin; vHair = iHair; vLip = iLip; vLipstick = iLipstick; vIris = iIris;
  int f = int(aFW.x + 0.5);
  float sel = f == 8 ? aFW.z : f == 7 ? smoothstep(0.1, 0.4, rn.z) : 0.0;
  float code = iFace.z;
  vFace = vec4(mod(code, 32.0), iFace.w, floor(code / 32.0 + 0.001), aFW.x);
  vOwn = iHead.z;
  int turn = clamp(int(iHead.w + 0.5), 0, 2);
  if (uOut.x > 0.0) vSkin = uTurnCol[turn];   // the ink pass: the line's colour (OUTLINE_GLSL)
  vec4 clip = uViewProj * vec4(w, 1.0);
  gl_Position = outlined(w, vN, vToEye, iPos.w, clip, turn);
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vMisc = vec4(sel, ff * ff * uFogAmt, abs(iFace.x), iFace.y);
}`;

// The lab's head shading (tools/modelshop/actor-head.js HEAD_FRAG) on the atlas, lit the way the body
// is lit here so the head isn't pasted on: the same key, sky over ground, rim, night dim, city lights
// and fog. Strand and hairline detail fade out before it's under a pixel, where it would only crawl.
const HEAD_FRAG = linearOut(`#version 300 es
precision highp float;
precision highp int;
in vec3 vN;
in vec3 vNv;
in vec3 vRest;
in vec3 vWT;
in vec3 vToEye;
flat in vec3 vSkin;
flat in vec3 vHair;
flat in vec3 vLip;
flat in vec3 vLipstick;
flat in vec3 vIris;
in vec4 vMisc;
flat in vec4 vFace;
flat in float vOwn;
uniform sampler2D uAtlas;
// People's own faces (face-worker.js), OWN_FACES.cols x rows half-size cells, rows bottom up.
uniform sampler2D uOwn;
uniform vec3 uFog;
uniform vec3 uKeyDir;
uniform float uDim;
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
// The cel look (RENDER_TUNE.glToon, glInk), the walls' (gl/toon.js). ⚠ toonBands only behind uToon.
${TOON_GLSL}
${TOON_INK_GLSL}
out vec4 outColor;
float h1(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h1(i), h1(i + vec3(1, 0, 0)), f.x), mix(h1(i + vec3(0, 1, 0)), h1(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h1(i + vec3(0, 0, 1)), h1(i + vec3(1, 0, 1)), f.x), mix(h1(i + vec3(0, 1, 1)), h1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float sq(float x) { return x * x; }
${FACE_GLSL}
${HAIRLINE_GLSL}
// The hair's colour at a point, for the shell and the scalp under its edge alike. 'fine' is 1 up
// close and 0 once a strand is smaller than a pixel.
vec3 hairAt(vec3 r, float psi, int style, float seed, float fine) {
  float strand = style == 4
    ? vnoise(vec3(r.x * 320.0, r.y * 60.0 - r.z * 20.0, seed))
    : vnoise(vec3(psi * 40.0, r.y * 14.0, seed)) * 0.6 + vnoise(vec3(psi * 110.0, r.y * 30.0, seed + 7.0)) * 0.4;
  if (style == 3 && r.y < 1.62) strand = vnoise(vec3(atan(r.x, -r.z) * 60.0, r.y * 6.0, seed));
  return vHair * (0.68 + 0.6 * mix(0.5, strand, fine));
}
uniform float uOutOn;
uniform vec3 uOutCol;
void main() {
  if (uOutOn > 0.5) { float a = vMisc.w; if (a <= 0.002) discard; outColor = vec4(mix(vSkin, uFog, vMisc.y) * a, a); return; }
  float alpha = vMisc.w;
  if (alpha <= 0.002) discard;
  vec3 r = vRest;
  vec3 n = normalize(vN);
  vec3 v = normalize(vToEye);
  int f = int(vFace.w + 0.5), style = int(vFace.z + 0.5);
  bool hair = f == 9;
  // The long hair's sheet is one-sided: seen from inside, it faces the eye.
  if (hair && dot(n, v) < 0.0) n = -n;
  float seed = vFace.x * 7.31 + dot(vHair, vec3(91.7, 37.3, 13.1));
  float fine = 1.0 - smoothstep(0.0015, 0.005, length(fwidth(r)));
  float psi = atan(abs(r.x), r.z + 0.006);
  // The face's texel, fetched on every path so its mip level comes from smooth derivatives.
  float lay = vFace.x;
  vec4 cell = vec4(mod(lay, ${FACE_ATLAS.cols}.0) / ${FACE_ATLAS.cols}.0, (${FACE_ATLAS.rows - 1}.0 - floor(lay / ${FACE_ATLAS.cols}.0 + 0.001)) / ${FACE_ATLAS.rows}.0,
    1.0 / ${FACE_ATLAS.cols}.0, 1.0 / ${FACE_ATLAS.rows}.0);
  vec2 uv = clamp((r.xy - vec2(${f4(FACE.x0)}, ${f4(FACE.y0)})) / vec2(${f4(FACE.x1 - FACE.x0)}, ${f4(FACE.y1 - FACE.y0)}), 0.0, 1.0);
  vec4 m = texture(uAtlas, cell.xy + uv * cell.zw);
  vec4 mo = texture(uOwn, (vec2(mod(vOwn, ${OWN_FACES.cols}.0), floor(vOwn / ${OWN_FACES.cols}.0 + 0.001)) + uv) / vec2(${OWN_FACES.cols}.0, ${OWN_FACES.rows}.0));
  if (vOwn >= 0.0) m = mo;
  vec3 col = vSkin;
  float spec = 0.0, ao = 1.0;
  if (hair) {
    float hl = hairlineAt(r);
    col = hairAt(r, psi, style, seed, fine);
    if (style == 1) col *= 1.0 - 0.5 * fine * (1.0 - smoothstep(0.0, 0.0012, abs(r.x - 0.024))) * smoothstep(1.7, 1.72, r.y) * smoothstep(-0.03, 0.02, r.z);
    // Where the shell thins to its edge the scalp shows through; cut sides are mostly skin.
    ao = mix(0.85, 1.0, smoothstep(hl + 0.004, hl + 0.016, r.y));
    if (style == 4) {
      float cut = smoothstep(0.04, 0.05, abs(r.x)) * (1.0 - smoothstep(1.708, 1.722, r.y));
      col = mix(col, mix(vSkin, vHair * 0.5, 0.5 + 0.3 * mix(0.5, vnoise(r * 900.0), fine)), cut);
    }
  } else {
    float wt = vMisc.x;
    if (f == 7) {
      float wet;
      vec3 fc = faceColour(m, r, vSkin, vHair, vLip, vLipstick, vFace.y, vIris, wet);
      col = mix(vSkin, fc, wt);
      spec = wet * 2.0 * wt;
      // The scalp under the hair, with a soft broken edge for a hairline.
      float hl = hairlineAt(r);
      float jit = 0.0026 * fine * (vnoise(vec3(psi * 70.0, r.y * 400.0, seed)) - 0.5);
      float sc = smoothstep(hl - 0.0025, hl + 0.0025, r.y + jit);
      col = mix(col, hairAt(r, psi, style, seed, fine) * 0.95, sc);
      ao = mix(ao, 0.88, sc);
      col *= 1.0 - 0.18 * smoothstep(1.534, 1.522, r.y);
    } else if (f == 8) {
      col = vSkin * vec3(1.03, 0.94, 0.92) * (1.0 - 0.3 * vMisc.x);
      ao = 1.0 - 0.3 * vMisc.x;
    } else {
      // The neck, with the jaw's shadow on the throat.
      float under = smoothstep(1.49, 1.535, r.y) * smoothstep(-0.02, 0.025, r.z);
      col = vSkin * (1.0 - 0.3 * under);
      ao = 1.0 - 0.25 * under;
    }
  }
  // The body's light (FRAG): wrap key, sky over warm ground, a rim off the camera.
  float lum = vMisc.z;
  float night = clamp(1.0 - lum, 0.0, 1.0);
  float nk = dot(n, uKeyDir);
  float wrap = max(0.0, (nk + 0.35) / 1.35);
  // The cel look, as the body's (FRAG).
  if (uToon > 0.0) { wrap = mix(wrap, toonBands(min(wrap, 0.999), uToonBands), uToon); col *= mix(1.0, mix(TOON_SHADE, 1.0, wrap), uToon); }
  vec3 amb = mix(vec3(0.34, 0.29, 0.24), vec3(0.46, 0.5, 0.58), n.z * 0.5 + 0.5);
  vec3 keyC = mix(vec3(0.62, 0.58, 0.52), vec3(0.6, 0.48, 0.34), night);
  float rim = pow(1.0 - abs(normalize(vNv).z), 3.0);
  vec3 rimC = mix(vec3(0.12, 0.13, 0.15), vec3(0.2, 0.3, 0.45), night);
  vec3 c = col * (amb * ao + keyC * wrap) + rim * rimC;
  float nh = max(dot(n, normalize(uKeyDir + v)), 0.0);
  if (!hair) {
    // Light that gets under the skin warms the edge of the shadow; the eyes and lips are wet.
    c += col * vec3(0.3, 0.1, 0.06) * keyC * (smoothstep(-0.45, 0.1, nk) - smoothstep(0.1, 0.7, nk)) * 0.8;
    c += keyC * (pow(nh, 28.0) * 0.07 + pow(nh, 120.0) * spec * 1.2);
  } else {
    c += keyC * 0.12 * exp(-sq((nh - 0.72) / 0.12)) * (0.4 + dot(vHair, vec3(0.33))) * (style == 1 || style == 4 ? 1.8 : 1.0);
    c += keyC * pow(nh, 40.0) * 0.03;
  }
  c *= lum;
  c *= min(1.0, uDim / mix(1.0, 0.62, clamp((1.0 - lum) / 0.38, 0.0, 1.0)));
  if (uLGOn == 1) {
    // Every light whose reach covers this cell (gl/lightgrid.js, the wall's grid), not the twelve.
    uvec2 hc = lgCell(vWT.xy);
    for (uint k = 0u; k < hc.y; k++) {
      int li = lgAt(hc.x + k);
      vec3 P = lgP(li).xyz, LC = lgY(li).yzw;
      float LR = (lgY(li).x > 0.0 ? lgY(li).x : lgX(li).w);
      vec3 d = P - vWT;
      float dist = length(d);
      float att = clamp(1.0 - dist / max(0.001, LR), 0.0, 1.0);
      if (att <= 0.0) continue;
      float diff = max(0.0, (dot(n, d / max(0.001, dist)) + 0.4) / 1.4);
      c += col * LC * (att * att * diff * 1.6);
    }
  } else {
    for (int i = 0; i < 12; i++) {
      if (i >= uWLN) break;
      vec3 d = uWLP[i] - vWT;
      float dist = length(d);
      float att = clamp(1.0 - dist / max(0.001, uWLR[i]), 0.0, 1.0);
      if (att <= 0.0) continue;
      float diff = max(0.0, (dot(n, d / max(0.001, dist)) + 0.4) / 1.4);
      c += col * uWLC[i] * (att * att * diff * 1.6);
    }
  }
  // Paint, not light: see the same line in FRAG.
  c /= max(1.0, max(c.r, max(c.g, c.b)));
  c = inkMix(c, length(vToEye));
  c = mix(c, uFog, vMisc.y);
  outColor = vec4(c * alpha, alpha);
}`, 'outColor');

function compile(gl, type, src, label) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('actors ' + label + ': ' + gl.getShaderInfoLog(s));
  return s;
}

// The crowd draw's redundant GL calls left out (glass-120.md, the render worker): 0 sets every uniform, texture and
// pointer on every mesh and run, as before, for an A/B.
export const ACTOR_CALLS = { lean: 1 };
export function createActorLayer(gl) {
  // Prewarmed with the context when it can be (programs.js); built here otherwise.
  let prog = takeWarm(gl, VERT, FRAG);
  if (!prog) {
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT, 'vertex'));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG, 'fragment'));
    gl.linkProgram(prog);
  }
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('actors link: ' + gl.getProgramInfoLog(prog));
  const A = (n) => gl.getAttribLocation(prog, n);
  const loc = {
    mat: A('aMat'), bodyV: A('aBody'), bodyI: A('iBody'), pos: A('iPos'), clipA: A('iClipA'), clipB: A('iClipB'),
    coat: A('iCoat'), legs: A('iLegs'), skin: A('iSkin'), hair: A('iHair'), shoe: A('iShoe'), lit: A('iLit'), tumble: A('iTumble'),
    posT: gl.getUniformLocation(prog, 'uPosT'),
    nrmT: gl.getUniformLocation(prog, 'uNrmT'),
    w: gl.getUniformLocation(prog, 'uW'),
    rows: gl.getUniformLocation(prog, 'uRows'),
    viewProj: gl.getUniformLocation(prog, 'uViewProj'),
    fog: gl.getUniformLocation(prog, 'uFog'),
    fogNear: gl.getUniformLocation(prog, 'uFogNear'),
    fogFar: gl.getUniformLocation(prog, 'uFogFar'),
    fogAmt: gl.getUniformLocation(prog, 'uFogAmt'),
    keyDir: gl.getUniformLocation(prog, 'uKeyDir'),
    view: gl.getUniformLocation(prog, 'uView'),
    out: gl.getUniformLocation(prog, 'uOut'), outRes: gl.getUniformLocation(prog, 'uOutRes'), outOn: gl.getUniformLocation(prog, 'uOutOn'), outCol: gl.getUniformLocation(prog, 'uOutCol'),
    inkCol: gl.getUniformLocation(prog, 'uTurnCol'), inkWide: gl.getUniformLocation(prog, 'uTurnWide'),
    look: gl.getUniformLocation(prog, 'uLook'),
    hideHD: gl.getUniformLocation(prog, 'uHideHD'),
    matOn: gl.getUniformLocation(prog, 'uMat'),
    top: gl.getUniformLocation(prog, 'uTop'),
    rest: A('aRest'),
    nrm: A('aNrm'), skinOn: gl.getUniformLocation(prog, 'uSkin'),
    dim: gl.getUniformLocation(prog, 'uDim'),
    wlN: gl.getUniformLocation(prog, 'uWLN'), wlP: gl.getUniformLocation(prog, 'uWLP'),
    wlC: gl.getUniformLocation(prog, 'uWLC'), wlR: gl.getUniformLocation(prog, 'uWLR'),
  };
  const wlP = new Float32Array(36), wlC = new Float32Array(36), wlR = new Float32Array(12);
  const tiOf = (p) => Object.fromEntries(TOON_INK_UNIFORMS.map((u) => [u, gl.getUniformLocation(p, u)]));
  loc.ti = tiOf(prog);

  // ── The head's program, meshes and textures ─────────────────────────────────────────────────────
  let hprog = takeWarm(gl, HEAD_VERT, HEAD_FRAG);
  if (!hprog) {
    hprog = gl.createProgram();
    gl.attachShader(hprog, compile(gl, gl.VERTEX_SHADER, HEAD_VERT, 'head vertex'));
    gl.attachShader(hprog, compile(gl, gl.FRAGMENT_SHADER, HEAD_FRAG, 'head fragment'));
    gl.linkProgram(hprog);
  }
  if (!gl.getProgramParameter(hprog, gl.LINK_STATUS)) throw new Error('actors head link: ' + gl.getProgramInfoLog(hprog));
  const HA = (nm) => gl.getAttribLocation(hprog, nm), HU = (nm) => gl.getUniformLocation(hprog, nm);
  const hloc = {
    p: HA('aP'), n: HA('aN'), fw: HA('aFW'),
    bones: HU('uBones'), atlas: HU('uAtlas'), viewProj: HU('uViewProj'), view: HU('uView'),
    fog: HU('uFog'), fogNear: HU('uFogNear'), fogFar: HU('uFogFar'), fogAmt: HU('uFogAmt'),
    out: HU('uOut'), outRes: HU('uOutRes'), outOn: HU('uOutOn'), outCol: HU('uOutCol'), inkCol: HU('uTurnCol'), inkWide: HU('uTurnWide'),
    keyDir: HU('uKeyDir'), dim: HU('uDim'), hideHD: HU('uHideHD'), morph: HU('uMorph'), morphOn: HU('uMorphOn'), own: HU('uOwn'),
    wlN: HU('uWLN'), wlP: HU('uWLP'), wlC: HU('uWLC'), wlR: HU('uWLR'),
  };
  // The wall's light grid (RENDER_TUNE.glCluster), which context.js binds through opts.lightGrid.
  for (const n of LIGHTGRID_UNIFORMS) { loc[n] = gl.getUniformLocation(prog, n); hloc[n] = HU(n); }
  hloc.ti = tiOf(hprog);
  // Where each instance attribute sits in a record, in floats. Re-pointed per draw at the draw's
  // first instance, since WebGL2 has no base instance.
  const HINST = [
    [HA('iPos'), 4, 0], [HA('iClipA'), 4, 4], [HA('iClipB'), 4, 8], [HA('iSkin'), 3, 12], [HA('iHair'), 3, 15],
    [HA('iLip'), 3, 18], [HA('iLipstick'), 3, 21], [HA('iIris'), 3, 24], [HA('iFace'), 4, 27], [HA('iTumble'), 4, 31], [HA('iHead'), 4, 35],
  ].filter(([l]) => l >= 0);
  const hstream = makeVertexStream(gl, gl.createVertexArray(), HSTRIDE, [], HSTRIDE * 64);
  // A VAO per mesh: its own vertices and indices, and the instance attributes on the shared stream.
  function headVao(m) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = (data, l, k) => {
      if (l < 0) return;
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, k, gl.FLOAT, false, k * 4, 0);
    };
    const nv = m.P.length / 3, fw = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) { fw[i * 3] = m.F[i]; fw[i * 3 + 1] = m.W[i]; fw[i * 3 + 2] = m.X[i]; }
    buf(m.P, hloc.p, 3); buf(m.N, hloc.n, 3); buf(fw, hloc.fw, 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, hstream.buf);
    for (const [l] of HINST) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.I, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: m.I.length };
  }
  // Built the first time a level is drawn: a skull (skin, ears, neck) and a shell per hair style.
  const headMeshes = [];
  const meshesAt = (lv) => headMeshes[lv] || (headMeshes[lv] = {
    // the face's normals lean onto its designed planes (form-normals.js faceLeaned), as every close-up head's do
    skull: headVao({ ...headMesh(lv), N: faceLeaned(headMesh(lv)) }), hair: Array.from({ length: HAIR_STYLES }, (_, s) => headVao(hairMesh(s, lv))),
    morph: null, build: null,
  });
  // A level's sculpts (head-morph.js), built a head at a time between frames: the finest level is about 250 ms
  // whole. Until it's up the level draws everybody with the plain head, as before.
  function morphAt(lv, M) {
    if (!HEAD_MORPH.on) return null;
    if (M.morph) return M.morph;
    if (!M.build) {
      M.build = headMorphBuilder(lv);
      const tick = () => {
        if (!M.build.step()) { setTimeout(tick, 0); return; }
        const T = M.build.table, t = texture2D(MORPH_UNIT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, T.w, T.rows, 0, gl.RGBA, gl.FLOAT, T.data);
        filterBound(gl, { nearest: true });
        gl.bindTexture(gl.TEXTURE_2D, null);
        M.morph = t;
        HEAD_MORPH.built[lv] = true;
      };
      setTimeout(tick, 0);
    }
    return null;
  }
  // The bones, a row a baked frame (ACTOR_HEAD_BONES), and the atlas. Until the atlas has loaded the
  // face is a one-texel stand-in that reads as plain skin: shade 1 (R × 1.5), no hair, lips or eyes.
  // The feed hands over an atlas when one has loaded, and again when the comic look flips it.
  let boneT = null, faceT = null;
  // One feed a context, plain or the comic look's inked atlas. A phone's half-size copy has its cells on 32-texel
  // boundaries, so it stops a mip sooner.
  const faceFeed = createFaceAtlasFeed({ half: HALF_ATLAS });
  // ── People's own faces (OWN_FACES): the painted cells are the module's (ownCells), a layer's texture holds the
  // ones it's drawing ──
  const OCW = FACE_ATLAS.cellW / 2, OCH = FACE_ATLAS.cellH / 2, NSLOT = OWN_FACES.cols * OWN_FACES.rows;
  const ownSlot = new Map(), slotKey = new Array(NSLOT).fill(null), slotUsed = new Float64Array(NSLOT);
  let ownT = null, ownMips = false, ownFrame = 0, ownPut = 0;
  function ownTex() {
    if (ownT) return ownT;
    ownT = texture2D(OWN_UNIT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, OCW * OWN_FACES.cols, OCH * OWN_FACES.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    // cells on 32-texel boundaries (128 x 160), so mips 0 to 5 never mix two faces
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
    filterBound(gl, { mip: true });
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return ownT;
  }
  // A painted cell into the slot used longest ago (never one drawn this frame).
  function ownPlace(key, cell) {
    let s = -1, best = Infinity;
    for (let i = 0; i < NSLOT; i++) { if (!slotKey[i]) { s = i; break; } if (slotUsed[i] < best && slotUsed[i] < ownFrame) { best = slotUsed[i]; s = i; } }
    if (s < 0) return -1;
    if (slotKey[s]) ownSlot.delete(slotKey[s]);
    slotKey[s] = key; ownSlot.set(key, s); slotUsed[s] = ownFrame;
    const t = ownTex();
    gl.activeTexture(gl.TEXTURE0 + OWN_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, (s % OWN_FACES.cols) * OCW, Math.floor(s / OWN_FACES.cols) * OCH, OCW, OCH, gl.RGBA, gl.UNSIGNED_BYTE, cell);
    gl.bindTexture(gl.TEXTURE_2D, null);
    ownMips = true;
    return s;
  }
  // This face's slot, or -1: placed from the painted cells (a few a frame), or asked of the worker.
  function ownFaceSlot(F) {
    if (HALF_ATLAS || ownFaces.broken || !OWN_FACES.on || !F || !F.own) return -1;
    const key = F.ownKey + (faceFeed.ink ? '|i' : ''), s = ownSlot.get(key);
    if (s !== undefined) { slotUsed[s] = ownFrame; return s; }
    const cell = ownFaces.cells.get(key);
    if (cell) return ownPut++ < 4 ? ownPlace(key, cell) : -1;
    askOwnFace(key, F, !!faceFeed.ink);
    return -1;
  }
  function texture2D(unit) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function bonesFor(bk) {
    if (boneT && boneT.bk === bk) return boneT.t;
    if (boneT) gl.deleteTexture(boneT.t);
    boneT = { bk, t: null };
    boneT.t = texture2D(BONE_UNIT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, ACTOR_HEAD_BONES.texels, bk.frames, 0, gl.RGBA, gl.FLOAT, bk.bones);
    filterBound(gl, { nearest: true });
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return boneT.t;
  }
  function faceTex() {
    if (!faceT) {
      faceT = texture2D(FACE_UNIT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([170, 0, 0, 255]));
      filterBound(gl, { nearest: true });
    }
    let img = null;
    try { img = faceFeed.poll(); } catch { img = null; }
    if (img) {
      // ⚠ FLIPPED, NOT PREMULTIPLIED AND NOT COLOUR-CONVERTED: the four channels are masks, and
      // either of the last two would mix them (actor-faces.js). All three go back after.
      try {
        gl.activeTexture(gl.TEXTURE0 + FACE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, faceT);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, FACE_ATLAS.maxLevel - (HALF_ATLAS ? 1 : 0));
        gl.generateMipmap(gl.TEXTURE_2D);
        filterBound(gl, { mip: true });
      } catch { /* the stand-in stays */ }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return faceT;
  }
  // The cigarettes, their glow and their smoke (gl/actor-smoke.js), riding the same bones. A failed compile turns
  // them off for this context rather than taking the people with them.
  let smoke = null;
  const smokeLayer = () => {
    if (smoke === null) { try { smoke = createActorSmoke(gl); } catch (e) { smoke = false; console.warn('actor smoke off:', e && e.message); } }
    return smoke;
  };
  // This frame's heads, sorted by level then hair style; `hc` counts each (level, style) bucket.
  const NB = HEAD_LEVELS.length * HAIR_STYLES;
  const hc = new Int32Array(NB), hat = new Int32Array(NB + 1);
  let hdata = new Float32Array(HSTRIDE * 64), nh = 0;
  const hb = (r) => Math.max(0, Math.min(HEAD_LEVELS.length - 1, r.hl | 0)) * HAIR_STYLES + ((r.o.face && r.o.face.hairStyle) | 0);

  // Each body's mesh and textures go up once, the first time anybody is drawn with it: the close-up
  // body and the far one (actor3d.js bk.far) of each silhouette (bk.sils). All play through the one
  // program and use units 20 and 21, bound in turn at draw time. Kept by the bake's own object, and
  // thrown away when actor3d.js hands over a new bake (actorBakeReset).
  const meshes = new Map();
  let curBake = null, skelT = null;
  function dropMeshes() {
    for (const M of meshes.values()) { for (const b of M.bufs || []) gl.deleteBuffer(b); if (!M.skin) { gl.deleteTexture(M.posT); gl.deleteTexture(M.nrmT); } gl.deleteVertexArray(M.vao); }
    meshes.clear();
    if (skelT) { gl.deleteTexture(skelT); skelT = null; }
  }
  // The bake's bone matrices as a texture, for every outfit body: a row a frame, three texels a bone.
  function skelTex() {
    if (skelT || !curBake || !curBake.skel) return skelT;
    const nb = curBake.skel.length / 12 / curBake.frames;
    gl.activeTexture(gl.TEXTURE0 + POS_UNIT);
    skelT = coreTexture2D(gl, { w: nb * 3, h: curBake.frames, format: gl.RGBA32F, type: gl.FLOAT, base: gl.RGBA, filter: gl.NEAREST, data: curBake.skel });
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return skelT;
  }
  const attr = (bufs, l, data, k) => {
    if (l < 0) return;
    const b = gl.createBuffer(); bufs.push(b);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(l);
    gl.vertexAttribPointer(l, k, gl.FLOAT, false, k * 4, 0);
  };
  // An outfit body (actor3d.js actorOutfitBody): its bind mesh goes up once, and it plays the bake's clips
  // through skelTex. Kept by the body's own object, which actor3d.js keeps by the outfit's shape. A silhouette with no
  // baked frames (ACTOR_BAKE.skin) is the same mesh in the same layout, near or far: `own` is whether it's their outfit,
  // which wears its own colours.
  function outfitMeshFor(ob, own = true) {
    if (meshes.has(ob)) return meshes.get(ob);
    const vao = gl.createVertexArray(), bufs = [];
    gl.bindVertexArray(vao);
    attr(bufs, loc.mat, ob.mb, 4); attr(bufs, loc.bodyV, ob.body, 4); attr(bufs, loc.rest, ob.p, 3);
    attr(bufs, loc.nrm, ob.n, 3);
    const ib = gl.createBuffer(); bufs.push(ib);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ob.i, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const M = { ...instanced(vao), count: ob.i.length, skin: true, own, top: own ? 0 : ob.top, bk: curBake, ob, bufs };
    meshes.set(ob, M);
    return M;
  }
  // The per-instance stream on a body's VAO, one advance per instance.
  function instanced(vao) {
    const at = (l, n, off) => [l, n, off * 4];
    const stream = makeVertexStream(gl, vao, STRIDE, [
      at(loc.pos, 4, 0), at(loc.clipA, 4, 4), at(loc.clipB, 4, 8), at(loc.coat, 3, 12), at(loc.legs, 3, 15),
      at(loc.skin, 3, 18), at(loc.hair, 3, 21), at(loc.shoe, 3, 24), at(loc.lit, 3, 27), at(loc.bodyI, 4, 30), at(loc.tumble, 4, 34),
    ], STRIDE * 64);
    gl.bindVertexArray(vao);
    for (const l of [loc.pos, loc.clipA, loc.clipB, loc.coat, loc.legs, loc.skin, loc.hair, loc.shoe, loc.lit, loc.bodyI, loc.tumble]) if (l >= 0) gl.vertexAttribDivisor(l, 1);
    gl.bindVertexArray(null);
    return { vao, stream, data: new Float32Array(STRIDE * 64), n: 0 };
  }
  function meshFor(bk) {
    if (meshes.has(bk)) return meshes.get(bk);
    if (bk.skinned) return outfitMeshFor(bk, false);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const mb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mb);
    gl.bufferData(gl.ARRAY_BUFFER, bk.mat, gl.STATIC_DRAW);
    if (loc.mat >= 0) { gl.enableVertexAttribArray(loc.mat); gl.vertexAttribPointer(loc.mat, 1, gl.FLOAT, false, 4, 0); }
    const bb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bb);
    gl.bufferData(gl.ARRAY_BUFFER, bk.body || new Float32Array(bk.nv * 4), gl.STATIC_DRAW);
    if (loc.bodyV >= 0) { gl.enableVertexAttribArray(loc.bodyV); gl.vertexAttribPointer(loc.bodyV, 4, gl.FLOAT, false, 16, 0); }
    // The rest shape: the idle clip's first frame, a static coordinate the fragment shader hangs
    // seams and grime on. A body without a preview gets a constant, which leaves the detail inert.
    if (loc.rest >= 0) {
      const i0 = (bk.clips.idle.row0 - (bk.previewRow || 0)) * bk.nv * 3;
      if (bk.preview && bk.preview.length >= i0 + bk.nv * 3) {
        const rb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, rb);
        gl.bufferData(gl.ARRAY_BUFFER, bk.preview.slice(i0, i0 + bk.nv * 3), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc.rest);
        gl.vertexAttribPointer(loc.rest, 3, gl.FLOAT, false, 12, 0);
      } else {
        gl.disableVertexAttribArray(loc.rest);
        gl.vertexAttrib3f(loc.rest, 0, 1, 0);
      }
    }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, bk.idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const at = (l, n, off) => [l, n, off * 4];
    const stream = makeVertexStream(gl, vao, STRIDE, [
      at(loc.pos, 4, 0), at(loc.clipA, 4, 4), at(loc.clipB, 4, 8), at(loc.coat, 3, 12), at(loc.legs, 3, 15),
      at(loc.skin, 3, 18), at(loc.hair, 3, 21), at(loc.shoe, 3, 24), at(loc.lit, 3, 27), at(loc.bodyI, 4, 30), at(loc.tumble, 4, 34),
    ], STRIDE * 64);
    // One advance per instance, not per vertex. The divisor is VAO state, so it is set once, here.
    gl.bindVertexArray(vao);
    for (const l of [loc.pos, loc.clipA, loc.clipB, loc.coat, loc.legs, loc.skin, loc.hair, loc.shoe, loc.lit, loc.bodyI, loc.tumble]) if (l >= 0) gl.vertexAttribDivisor(l, 1);
    gl.bindVertexArray(null);
    const tex = (unit, data) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, bk.W, bk.H, 0, gl.RGBA, gl.HALF_FLOAT, data);
      filterBound(gl, { nearest: true });
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      return t;
    };
    const M = { vao, stream, count: bk.idx.length, posT: tex(POS_UNIT, bk.pos), nrmT: tex(NRM_UNIT, bk.nrm), bk,
      data: new Float32Array(STRIDE * 64), n: 0 };
    // on the GPU now, and nothing else on this thread reads them: 60 MB a body, 250 MB with everybody's in
    // (the bake itself is its first body over again, so it holds the same arrays)
    if (ACTOR_BAKE.release) for (const o of [bk, ...(curBake && curBake.sils && curBake.sils[0] === bk ? [curBake] : [])]) o.pos = o.nrm = o.preview = null;
    meshes.set(bk, M);
    return M;
  }

  let n = 0, mOf = [];
  let key = [-0.7, -0.7, 0.35];

  /**
   * Take this frame's records. Each is { x, y, z, s, hd, clip, ph, clip2, ph2, mix, o, lum, a, lx, ly }:
   * map-window tiles, tiles per metre, heading in radians on the ground plane, the clip and its phase
   * (and optionally a second clip being blended from), the outfit, brightness, alpha, and the frame's
   * key-light direction on the ground plane. `lod: 1` draws the far body.
   */
  function upload(recs) {
    n = 0; nh = 0;
    for (const M of meshes.values()) M.n = 0;
    let bake = actorBakeReady();
    // a fresh layer (its context was lost) over a bake whose frames were let go: baked again, and nobody till it's back
    if (ACTOR_BAKE.release && bake !== curBake && bake && !bake.skinned && (bake.sils || [bake]).some((S) => !S.pos || (S.far && !S.far.pos))) { actorBakeReset(); bake = null; }
    if (ACTOR_BAKE.release && !bake && recs && recs.length) bake = actorBakeStep(2);
    if (bake !== curBake) { dropMeshes(); curBake = bake; }
    if (smoke || (bake && recs && recs.length)) { const S = smokeLayer(); if (S) S.upload(bake && recs && recs.length ? recs : null, bake); }
    if (!bake || !recs || !recs.length) return 0;
    uploadHeads(recs, bake);
    // Which body draws a record: its silhouette's (actor3d.js actorSilhouette, off its cut), near or far.
    const sils = bake.sils || [bake];
    const bodyOf = (r) => { const S = sils[Math.min(sils.length - 1, actorSilhouette(r.o.cut))] || bake; return r.lod && S.far ? S.far : S; };
    // Near, their own outfit's body once it's built (actor3d.js actorOutfitReady), so the cut, the skirt or
    // shorts and the hat are already theirs when the close-up figure takes over; their silhouette till then.
    if (mOf.length < recs.length) mOf = new Array(recs.length * 2);
    recs.forEach((r, j) => {
      const ob = !r.lod && bake.skel && r.o.shape ? actorOutfitReady(r.o.shape) : null;
      (mOf[j] = ob ? outfitMeshFor(ob) : meshFor(bodyOf(r))).n++;
    });
    for (const M of meshes.values()) {
      if (!M.n) continue;
      if (M.data.length < M.n * STRIDE) M.data = new Float32Array(Math.max(M.n * STRIDE, M.data.length * 2));
      M.n = 0;
    }
    for (let j = 0; j < recs.length; j++) {
      const r = recs[j], M = mOf[j], bk = M.bk, data = M.data;
      const c = (o, rgb) => { data[o] = rgb[0] / 255; data[o + 1] = rgb[1] / 255; data[o + 2] = rgb[2] / 255; };
      const A = bk.clips[r.clip] || bk.clips[STAND_IN[r.clip]] || bk.clips.idle, Bc = r.clip2 ? bk.clips[r.clip2] : null;
      const o = M.n * STRIDE;
      data[o] = r.x; data[o + 1] = r.y; data[o + 2] = r.z || 0; data[o + 3] = sizeOf(r, bk.clips);
      data[o + 4] = A.row0; data[o + 5] = A.len; data[o + 6] = phaseHeld(r.clip, A.len, r.ph); data[o + 7] = r.hd || 0;
      data[o + 8] = Bc ? Bc.row0 : 0; data[o + 9] = Bc ? Bc.len : 1; data[o + 10] = Bc ? phaseHeld(r.clip2, Bc.len, r.ph2) : 0; data[o + 11] = Bc ? (r.mix || 0) : 0;
      c(o + 12, (M.own && r.o.coatOwn) || r.o.coat); c(o + 15, (M.own && r.o.legsOwn) || r.o.legs); c(o + 18, r.o.skin); c(o + 21, r.o.hair); c(o + 24, r.o.shoes);
      // drawn close up by gl/street-hd.js: the brightness goes negative, for uHideHD
      data[o + 27] = (r.lum == null ? 1 : r.lum) * (r.close ? -1 : 1); data[o + 28] = r.a == null ? 1 : r.a;
      const mt = r.o.mat;
      // the materials in nine bits, then whose turn it is in a fight (turnSel) in the next two (OUTLINE_GLSL)
      data[o + 29] = (mt ? (mt[0] & 7) + (mt[1] & 7) * 8 + (mt[2] & 7) * 64 : 0) + turnSel(r.turn) * 512;
      const bd = r.o.body;
      data[o + 30] = bd ? bd[0] : 0; data[o + 31] = bd ? bd[1] : 0; data[o + 32] = bd ? bd[2] : 0; data[o + 33] = bd ? bd[3] : 0;
      const tb = r.tumble;
      data[o + 34] = tb ? tb[0] : 0; data[o + 35] = tb ? tb[1] : 0; data[o + 36] = tb ? tb[2] : 0; data[o + 37] = tb ? tb[3] : 0;
      M.n++; n++;
    }
    const r0 = recs[0];
    const kl = Math.hypot(r0.lx || 0, r0.ly || 0, 0.35) || 1;
    key = [(r0.lx || 0) / kl, (r0.ly || 0) / kl, 0.35 / kl];
    for (const M of meshes.values()) if (M.n) M.stream.write(M.data, M.n * STRIDE);
    return n;
  }

  // The near body has no head of its own, so every near record gets one here: the same position,
  // clips and phases as its body, and the face its outfit carries.
  function uploadHeads(recs, bake) {
    ownFrame++; ownPut = 0;
    if (!bake.bones) return;
    hc.fill(0);
    for (const r of recs) if (!(r.lod && bake.far)) { hc[hb(r)]++; nh++; }
    if (!nh) return;
    hat[0] = 0;
    for (let i = 0; i < NB; i++) hat[i + 1] = hat[i] + hc[i];
    if (hdata.length < nh * HSTRIDE) hdata = new Float32Array(Math.max(nh * HSTRIDE, hdata.length * 2));
    hc.fill(0);
    const c = (o, rgb) => { hdata[o] = rgb[0] / 255; hdata[o + 1] = rgb[1] / 255; hdata[o + 2] = rgb[2] / 255; };
    for (const r of recs) {
      if (r.lod && bake.far) continue;
      const b = hb(r), o = (hat[b] + hc[b]++) * HSTRIDE, F = r.o.face;
      const A = bake.clips[r.clip] || bake.clips[STAND_IN[r.clip]] || bake.clips.idle, Bc = r.clip2 ? bake.clips[r.clip2] : null;
      hdata[o] = r.x; hdata[o + 1] = r.y; hdata[o + 2] = r.z || 0; hdata[o + 3] = sizeOf(r, bake.clips);
      hdata[o + 4] = A.row0; hdata[o + 5] = A.len; hdata[o + 6] = phaseHeld(r.clip, A.len, r.ph); hdata[o + 7] = r.hd || 0;
      hdata[o + 8] = Bc ? Bc.row0 : 0; hdata[o + 9] = Bc ? Bc.len : 1; hdata[o + 10] = Bc ? phaseHeld(r.clip2, Bc.len, r.ph2) : 0; hdata[o + 11] = Bc ? (r.mix || 0) : 0;
      c(o + 12, r.o.skin); c(o + 15, r.o.hair);
      c(o + 18, F ? F.lip : r.o.skin); c(o + 21, F ? F.lipstick : r.o.skin); c(o + 24, F ? F.iris : [60, 44, 32]);
      hdata[o + 27] = (r.lum == null ? 1 : r.lum) * (r.close ? -1 : 1); hdata[o + 28] = r.a == null ? 1 : r.a;
      hdata[o + 29] = (F ? F.layout : 0) + 32 * (b % HAIR_STYLES); hdata[o + 30] = F ? F.makeup : 0;
      const tb = r.tumble;
      hdata[o + 31] = tb ? tb[0] : 0; hdata[o + 32] = tb ? tb[1] : 0; hdata[o + 33] = tb ? tb[2] : 0; hdata[o + 34] = tb ? tb[3] : 0;
      const hw = r.o.weight;
      hdata[o + 35] = r.o.head >= 0 ? r.o.head : -1; hdata[o + 36] = hw === null || hw === undefined ? -1 : hw;
      hdata[o + 37] = (r.hl | 0) <= 1 ? ownFaceSlot(F) : -1; hdata[o + 38] = turnSel(r.turn);
    }
    hstream.write(hdata, nh * HSTRIDE);
  }

  function drawHeads(bk, uniforms) {
    if (!nh || !bk.bones) return 0;
    gl.useProgram(hprog); applyLinOut(gl, hprog);
    uniforms(hloc);
    // ⚠ BOTH FETCHED BEFORE EITHER IS BOUND: each can make or upload its texture, which changes the
    // active unit and leaves nothing bound on it. Called between an activeTexture and its bind, the
    // bones went to unit 0 and the heads collapsed to a point.
    const bt = bonesFor(bk), ft = faceTex(), ot = ownFaces.broken || !OWN_FACES.on ? null : ownTex();
    if (ot && ownMips) { gl.activeTexture(gl.TEXTURE0 + OWN_UNIT); gl.bindTexture(gl.TEXTURE_2D, ot); gl.generateMipmap(gl.TEXTURE_2D); ownMips = false; }
    gl.activeTexture(gl.TEXTURE0 + OWN_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, ot);
    gl.uniform1i(hloc.own, OWN_UNIT);
    gl.activeTexture(gl.TEXTURE0 + BONE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, bt);
    gl.activeTexture(gl.TEXTURE0 + FACE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, ft);
    gl.uniform1i(hloc.bones, BONE_UNIT);
    gl.uniform1i(hloc.atlas, FACE_UNIT);
    const S = HSTRIDE * 4;
    let tris = 0;
    const run = (m, first, count) => {
      gl.bindVertexArray(m.vao);
      // ⚠ THE VAO KEEPS ITS POINTERS (ACTOR_CALLS.lean): eleven instance attributes re-pointed on every run was about
      // 390 calls a pass, and between two uploads they point where they pointed. Again when the run's first instance or
      // the stream's buffer changes.
      if (!(ACTOR_CALLS.lean > 0) || m.pFirst !== first || m.pBuf !== hstream.buf) {
        gl.bindBuffer(gl.ARRAY_BUFFER, hstream.buf);
        for (const [l, k, off] of HINST) gl.vertexAttribPointer(l, k, gl.FLOAT, false, S, (first * HSTRIDE + off) * 4);
        m.pFirst = first; m.pBuf = hstream.buf;
      }
      gl.drawElementsInstanced(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0, count);
      tris += (m.count / 3) * count;
    };
    for (let lv = 0; lv < HEAD_LEVELS.length; lv++) {
      const a = hat[lv * HAIR_STYLES], z = hat[(lv + 1) * HAIR_STYLES];
      if (z <= a) continue;
      const M = meshesAt(lv), mt = morphAt(lv, M);
      gl.activeTexture(gl.TEXTURE0 + MORPH_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, mt);
      gl.uniform1i(hloc.morph, MORPH_UNIT);
      gl.uniform1f(hloc.morphOn, mt ? 1 : 0);
      run(M.skull, a, z - a);
      gl.uniform1f(hloc.morphOn, 0);
      for (let s = 0; s < HAIR_STYLES; s++) {
        const b = lv * HAIR_STYLES + s;
        if (hat[b + 1] > hat[b]) run(M.hair[s], hat[b], hat[b + 1] - hat[b]);
      }
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0 + BONE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + FACE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + MORPH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + OWN_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return tris;
  }

  function draw(cam, cssH, opts = {}) {
    if (!n) return 0;
    // Nobody walks on with a blank face: hold the people back until the atlas is up (or the
    // feed gives up waiting, gl/face-atlas.js FACE_WAIT_MS).
    faceTex();
    if (!faceFeed.settled) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    const VP = opts.vp || viewProjMatrix(cam, cssH, opts.near, opts.far), VM = viewMatrix(cam);
    const f = opts.fog;
    // Set on every draw, on or off: the mirror prepass draws people with no list.
    const WL = opts.lights || [], nW = Math.min(12, WL.length);
    for (let i = 0; i < nW; i++) { const L = WL[i]; wlP.set(L.p, i * 3); wlC.set(L.lamp || L.rgb, i * 3); wlR[i] = L.rl || (L.rw == null ? L.r : L.rw); }
    // What the body and the head share, into whichever program is in use.
    const uniforms = (U) => {
      gl.uniformMatrix4fv(U.viewProj, false, VP);
      gl.uniformMatrix4fv(U.view, false, VM);
      gl.uniform3f(U.fog, f ? f.col[0] : 0, f ? f.col[1] : 0, f ? f.col[2] : 0);
      gl.uniform1f(U.fogNear, f ? f.near : 1e9);
      gl.uniform1f(U.fogFar, f ? f.far : 1e9 + 1);
      gl.uniform1f(U.fogAmt, f ? f.amt : 0);
      gl.uniform3f(U.keyDir, key[0], key[1], key[2]);
      gl.uniform1i(U.wlN, nW);
      gl.uniform1f(U.dim, opts.nightDim > 0 ? opts.nightDim : 1);
      // the main pass and the ink's depth leave out whoever gl/street-hd.js draws close up; the mirror keeps them
      gl.uniform1f(U.hideHD, opts.hideHD ? 1 : 0);
      if (nW) { gl.uniform3fv(U.wlP, wlP); gl.uniform3fv(U.wlC, wlC); gl.uniform1fv(U.wlR, wlR); }
      // Bound on every draw, grid or not: the samplers need units of their own either way.
      if (opts.lightGrid) opts.lightGrid(U, 8); else bindNoLightGrid(gl, U, 8);
      // The cel look and the main pass's ink (gl/toon.js), on every draw, on or off.
      bindToonInk(gl, U.ti, INK_UNIT, opts, opts.depthOnly ? null : opts.ink);
      // the outline, on the ink pass only (drawing sets uOutOn)
      const hpx = gl.drawingBufferHeight / 900;
      gl.uniform4f(U.out, outlining ? OUTLINE.m : 0, OUTLINE.px[0] * hpx, OUTLINE.px[1] * hpx, OUTLINE.back);
      gl.uniform2f(U.outRes, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1f(U.outOn, outlining ? 1 : 0);
      gl.uniform3fv(U.outCol, HOUSE.ink);
      INK_COLS.set(HOUSE.ink, 0); INK_COLS.set(TURN_INK.you, 3); INK_COLS.set(TURN_INK.them, 6);
      gl.uniform3fv(U.inkCol, INK_COLS);
      gl.uniform1f(U.inkWide, TURN_INK.k);
    };
    let outlining = false;
    uniforms(loc);
    gl.uniform1f(loc.look, ACTOR_LOOK.on ? 1 : 0);
    gl.uniform1f(loc.matOn, ACTOR_LOOK.mat ? 1 : 0);
    gl.uniform1i(loc.posT, POS_UNIT);
    gl.uniform1i(loc.nrmT, NRM_UNIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (opts.depthOnly) { gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); }
    let tris = 0;
    const bodies = () => {
      // ⚠ A VALUE SET ONCE A PASS, NOT ONCE A MESH (ACTOR_CALLS.lean): the outfit bodies share a bake, so their four
      // uniforms and their skeleton texture are the same mesh after mesh, and every GL call from a worker is a
      // command-buffer entry. Set when it differs from the last one set in this pass; each pass starts unknown.
      const lean = ACTOR_CALLS.lean > 0;
      let uS = NaN, uW = NaN, uR = NaN, uT = NaN, tP, tN;
      for (const mesh of meshes.values()) {
        if (!mesh.n) continue;
        // (fetched before the bind: making it moves the active unit)
        const st = mesh.skin ? skelTex() : null;
        if (mesh.skin && !st) continue;
        const sk = mesh.skin ? 1 : 0, W = mesh.bk.W, R = mesh.bk.rows, T = mesh.top || mesh.bk.top || 1.7, P = mesh.skin ? st : mesh.posT;
        if (!lean || sk !== uS) { gl.uniform1i(loc.skinOn, sk); uS = sk; }
        if (!lean || W !== uW) { gl.uniform1i(loc.w, W); uW = W; }
        if (!lean || R !== uR) { gl.uniform1i(loc.rows, R); uR = R; }
        if (!lean || T !== uT) { gl.uniform1f(loc.top, T); uT = T; }
        if (!lean || P !== tP) { gl.activeTexture(gl.TEXTURE0 + POS_UNIT); gl.bindTexture(gl.TEXTURE_2D, P); tP = P; }
        if (!lean || mesh.nrmT !== tN) { gl.activeTexture(gl.TEXTURE0 + NRM_UNIT); gl.bindTexture(gl.TEXTURE_2D, mesh.nrmT); tN = mesh.nrmT; }
        gl.bindVertexArray(mesh.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0, mesh.n);
        tris += (mesh.count / 3) * mesh.n;
      }
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0 + NRM_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0 + POS_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
    };
    // the ink first, everybody and their heads, then the lit pass over it (none for the depth prepass,
    // which the city's own ink reads)
    if (!opts.depthOnly && OUTLINE.on) {
      outlining = true;
      uniforms(loc);
      bodies();
      if (curBake) drawHeads(curBake, uniforms);
      outlining = false;
      gl.useProgram(prog); applyLinOut(gl, prog);
      uniforms(loc);
    }
    bodies();
    if (curBake) tris += drawHeads(curBake, uniforms);
    // a cigarette in the hand, and its smoke, over everybody (the close-up figure's people too)
    if (!opts.depthOnly && curBake && curBake.bones && smoke && smoke.count) {
      smoke.draw(VP, VM, opts, (unit) => { const bt = bonesFor(curBake); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, bt); }, { key });
    }
    if (opts.depthOnly) gl.colorMask(true, true, true, true);
    return tris;
  }

  // Into the ink lines' depth prepass (gl/ssao.js), with that pass's matrix. `hideHD`: without whoever is drawn close up.
  // Their crowd body isn't in the picture, and its outline is laid on the ground behind them: lying down it's a
  // different pose, and there were loose black lines round her arms, hat and boots (2026-12-28). The close-up figure
  // draws its own line.
  const drawDepth = (vp, cam, hideHD = false) => draw(cam, 0, { vp, depthOnly: true, hideHD });
  return {
    upload, draw, drawDepth,
    get instances() { return n; },
    get heads() { return nh; },
    get smokers() { return smoke ? smoke.count : 0; },
  };
}

declareProgram(VERT, FRAG);
declareProgram(HEAD_VERT, HEAD_FRAG);
